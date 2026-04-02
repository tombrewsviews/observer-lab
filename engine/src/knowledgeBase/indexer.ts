// src/knowledgeBase/indexer.ts
//
// Indexes ontology entries and external documents into ChromaDB
// for semantic retrieval. Tier 1 (ontology) is always indexed.
// Tier 2 (external) is indexed on demand.

import { ChromaClient, Collection } from 'chromadb'
import { createLogger } from '../util/logger.js'
import type { OntologyEntry, IndexedDocument } from './types.js'
import { ConceptRegistry } from './registry.js'

const log = createLogger('indexer')

const COLLECTION_NAME = 'observer_kb'

export class KnowledgeIndexer {
  private client: ChromaClient
  private collection: Collection | null = null
  private registry: ConceptRegistry

  constructor(registry: ConceptRegistry, chromaUrl?: string) {
    this.client = new ChromaClient({
      path: chromaUrl || 'http://localhost:8000',
    })
    this.registry = registry
  }

  /**
   * Initialize the ChromaDB collection, creating it if needed.
   */
  async init(): Promise<void> {
    try {
      this.collection = await this.client.getOrCreateCollection({
        name: COLLECTION_NAME,
        metadata: { description: 'Observer Lab knowledge base' },
      })
      log.info(`ChromaDB collection "${COLLECTION_NAME}" ready`)
    } catch (err) {
      log.error(`Failed to connect to ChromaDB: ${err}`)
      throw new Error(`ChromaDB connection failed. Ensure ChromaDB is running. Error: ${err}`)
    }
  }

  /**
   * Index all ontology entries from the registry into ChromaDB.
   */
  async indexOntology(): Promise<number> {
    if (!this.collection) throw new Error('Indexer not initialized — call init() first')

    const entries = this.registry.getAllOntologyEntries()
    if (entries.length === 0) {
      log.warn('No ontology entries to index')
      return 0
    }

    const ids: string[] = []
    const documents: string[] = []
    const metadatas: Record<string, string>[] = []

    for (const entry of entries) {
      const doc = this.ontologyEntryToDocument(entry)
      ids.push(doc.id)
      documents.push(doc.content)
      metadatas.push(doc.metadata)
    }

    await this.collection.upsert({ ids, documents, metadatas })
    log.info(`Indexed ${entries.length} ontology entries`)
    return entries.length
  }

  /**
   * Index a batch of external documents (Tier 2: MDN, framework docs, etc.).
   */
  async indexDocuments(docs: IndexedDocument[]): Promise<number> {
    if (!this.collection) throw new Error('Indexer not initialized — call init() first')
    if (docs.length === 0) return 0

    // Process in batches of 100
    const BATCH_SIZE = 100
    let indexed = 0

    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
      const batch = docs.slice(i, i + BATCH_SIZE)
      await this.collection.upsert({
        ids: batch.map((d) => d.id),
        documents: batch.map((d) => d.content),
        metadatas: batch.map((d) => d.metadata),
      })
      indexed += batch.length
    }

    log.info(`Indexed ${indexed} external documents`)

    // Register concepts for external docs
    for (const doc of docs) {
      this.registry.registerIndexed({
        id: doc.id,
        name: doc.metadata.topic || doc.id,
        tier: 'indexed',
        category: doc.metadata.category,
        source: doc.metadata.source,
        license: doc.metadata.license,
      })
    }

    return indexed
  }

  /**
   * Get collection statistics.
   */
  async stats(): Promise<{ count: number }> {
    if (!this.collection) return { count: 0 }
    const count = await this.collection.count()
    return { count }
  }

  /**
   * Convert an ontology entry to an indexable document.
   * Packs all entry fields into a single searchable text document.
   */
  private ontologyEntryToDocument(entry: OntologyEntry): IndexedDocument {
    const sections: string[] = []

    sections.push(`${entry.name} (${entry.category})`)
    if (entry.description) sections.push(entry.description)
    if (entry.era) sections.push(`Era: ${entry.era}`)

    if (entry.firstPrinciples?.length) {
      sections.push('First principles: ' + entry.firstPrinciples.join('. '))
    }
    if (entry.visualSignals?.length) {
      sections.push('Visual signals: ' + entry.visualSignals.join('. '))
    }
    if (entry.neverDoes?.length) {
      sections.push('Never does: ' + entry.neverDoes.join('. '))
    }
    if (entry.designRationale) {
      sections.push('Design rationale: ' + entry.designRationale)
    }
    if (entry.distinction) {
      sections.push(
        `Distinction: ${entry.distinction.positive} vs ${entry.distinction.negative}. ${entry.distinction.why}`
      )
    }
    if (entry.principle) {
      sections.push('Principle: ' + entry.principle)
    }
    if (entry.technicalImplications?.length) {
      sections.push('Technical implications: ' + entry.technicalImplications.join('. '))
    }
    if (entry.contrasts) {
      const contrastLines = Object.entries(entry.contrasts)
        .map(([id, dim]) => `vs ${id}: ${dim}`)
      sections.push('Contrasts: ' + contrastLines.join('. '))
    }
    if (entry.tags?.length) {
      sections.push('Tags: ' + entry.tags.join(', '))
    }

    return {
      id: `ontology:${entry.id}`,
      content: sections.join('\n'),
      metadata: {
        source: 'ontology',
        license: 'CC-BY-4.0',
        domain: 'design',
        topic: entry.name,
        category: entry.category,
        conceptId: entry.id,
      },
    }
  }
}
