// src/knowledgeBase/retriever.ts
//
// Semantic retrieval across both tiers of the knowledge base.
// Serves all downstream components: comparison engine, implementation
// reasoning, contrastive generation.

import { ChromaClient, Collection } from 'chromadb'
import { createLogger } from '../util/logger.js'
import type { RetrievalResult } from './types.js'
import { ConceptRegistry } from './registry.js'

const log = createLogger('retriever')

const COLLECTION_NAME = 'observer_kb'

export class KnowledgeRetriever {
  private client: ChromaClient
  private collection: Collection | null = null
  private registry: ConceptRegistry

  constructor(registry: ConceptRegistry, chromaUrl?: string) {
    this.client = new ChromaClient({
      path: chromaUrl || 'http://localhost:8000',
    })
    this.registry = registry
  }

  async init(): Promise<void> {
    try {
      this.collection = await this.client.getCollection({ name: COLLECTION_NAME })
      log.info('Retriever connected to ChromaDB')
    } catch (err) {
      log.error(`Retriever init failed: ${err}`)
      throw err
    }
  }

  /**
   * Find concepts related to an observation or text query.
   */
  async findRelatedConcepts(
    query: string,
    options: { limit?: number; sourceFilter?: string; categoryFilter?: string } = {}
  ): Promise<RetrievalResult[]> {
    if (!this.collection) throw new Error('Retriever not initialized')

    const whereConditions: Record<string, string>[] = []
    if (options.sourceFilter) whereConditions.push({ source: options.sourceFilter })
    if (options.categoryFilter) whereConditions.push({ category: options.categoryFilter })

    const queryOpts: any = {
      queryTexts: [query],
      nResults: options.limit || 10,
    }
    if (whereConditions.length === 1) {
      queryOpts.where = whereConditions[0]
    } else if (whereConditions.length > 1) {
      queryOpts.where = { $and: whereConditions }
    }

    const results = await this.collection.query(queryOpts)

    return this.formatResults(results)
  }

  /**
   * Find contrasting concepts for a given concept ID.
   * Combines ontology-defined contrasts with semantic similarity search.
   */
  async findContrasts(conceptId: string, limit = 5): Promise<RetrievalResult[]> {
    const results: RetrievalResult[] = []

    // 1. Direct ontology contrasts
    const directContrasts = this.registry.getContrasts(conceptId)
    for (const { conceptId: contrastId, dimension } of directContrasts) {
      const entry = this.registry.getOntologyEntry(contrastId)
      if (entry) {
        results.push({
          conceptId: contrastId,
          source: 'ontology',
          license: 'CC-BY-4.0',
          content: `${entry.name}: ${entry.description || ''}. Contrast dimension: ${dimension}`,
          relevanceScore: 1.0,
          metadata: { contrastDimension: dimension, category: entry.category },
        })
      }
    }

    // 2. Reverse contrasts (concepts that list this one as a contrast)
    const reverseContrasts = this.registry.getContrastingConcepts(conceptId)
    for (const { conceptId: contrastId, dimension } of reverseContrasts) {
      if (results.some((r) => r.conceptId === contrastId)) continue // skip dupes
      const entry = this.registry.getOntologyEntry(contrastId)
      if (entry) {
        results.push({
          conceptId: contrastId,
          source: 'ontology',
          license: 'CC-BY-4.0',
          content: `${entry.name}: ${entry.description || ''}. Contrast dimension: ${dimension}`,
          relevanceScore: 0.9,
          metadata: { contrastDimension: dimension, category: entry.category },
        })
      }
    }

    // 3. If we still need more, use semantic search for nearby concepts
    if (results.length < limit && this.collection) {
      const sourceEntry = this.registry.getOntologyEntry(conceptId)
      if (sourceEntry) {
        const neverDoes = sourceEntry.neverDoes?.join('. ') || ''
        const query = `Design movement that ${neverDoes}`
        const semantic = await this.findRelatedConcepts(query, {
          limit: limit - results.length,
          categoryFilter: sourceEntry.category,
        })
        // Filter out the source concept itself
        for (const r of semantic) {
          if (r.conceptId !== conceptId && !results.some((e) => e.conceptId === r.conceptId)) {
            results.push(r)
          }
        }
      }
    }

    return results.slice(0, limit)
  }

  /**
   * Find implementation approaches for a detected pattern.
   */
  async findImplementations(
    patternDescription: string,
    framework?: string,
    limit = 5
  ): Promise<RetrievalResult[]> {
    const query = framework
      ? `${patternDescription} implementation using ${framework}`
      : `${patternDescription} implementation approach technique`

    return this.findRelatedConcepts(query, {
      limit,
      sourceFilter: undefined, // search all sources including framework docs
    })
  }

  /**
   * Find poetic/literary parallels for metaphor generation.
   */
  async findPoeticParallels(
    emotionalDescription: string,
    limit = 5
  ): Promise<RetrievalResult[]> {
    return this.findRelatedConcepts(emotionalDescription, {
      limit,
      sourceFilter: undefined,
    })
  }

  /**
   * Retrieve by exact concept IDs (batch lookup).
   */
  async getByIds(conceptIds: string[]): Promise<RetrievalResult[]> {
    if (!this.collection || conceptIds.length === 0) return []

    const chromaIds = conceptIds.map((id) =>
      id.startsWith('ontology:') ? id : `ontology:${id}`
    )

    const results = await this.collection.get({ ids: chromaIds })
    return this.formatGetResults(results)
  }

  private formatResults(raw: any): RetrievalResult[] {
    if (!raw.ids?.[0]) return []

    return raw.ids[0].map((id: string, i: number) => {
      const meta = raw.metadatas?.[0]?.[i] || {}
      const distance = raw.distances?.[0]?.[i] ?? 1
      // ChromaDB returns distance — convert to relevance (1 = perfect match)
      const relevanceScore = Math.max(0, 1 - distance)

      return {
        conceptId: meta.conceptId || id.replace('ontology:', ''),
        source: (meta.source || 'unknown') as RetrievalResult['source'],
        license: meta.license || 'unknown',
        content: raw.documents?.[0]?.[i] || '',
        relevanceScore,
        metadata: meta,
      }
    })
  }

  private formatGetResults(raw: any): RetrievalResult[] {
    if (!raw.ids) return []

    return raw.ids.map((id: string, i: number) => {
      const meta = raw.metadatas?.[i] || {}
      return {
        conceptId: meta.conceptId || id.replace('ontology:', ''),
        source: (meta.source || 'unknown') as RetrievalResult['source'],
        license: meta.license || 'unknown',
        content: raw.documents?.[i] || '',
        relevanceScore: 1.0,
        metadata: meta,
      }
    })
  }
}
