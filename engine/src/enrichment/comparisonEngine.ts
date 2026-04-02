// src/enrichment/comparisonEngine.ts
//
// Takes per-window VLM output + scraper data and produces grounded
// comparisons using the knowledge base.

import { createLogger } from '../util/logger.js'
import type { KnowledgeRetriever } from '../knowledgeBase/retriever.js'
import type { ConceptRegistry } from '../knowledgeBase/registry.js'
import type { ComparisonLayer } from './types.js'

const log = createLogger('comparison-engine')

interface WindowInput {
  windowId: string
  styleFactual: {
    primaryMovement: string
    secondaryInfluences: string[]
    artReference?: { closestMovements: string[]; reasoning: string }
    [key: string]: unknown
  }
  patternFactual: Record<string, unknown>
  perceptualProfile?: Record<string, unknown>
}

export class ComparisonEngine {
  private retriever: KnowledgeRetriever
  private registry: ConceptRegistry

  constructor(retriever: KnowledgeRetriever, registry: ConceptRegistry) {
    this.retriever = retriever
    this.registry = registry
  }

  /**
   * Generate comparison layers for all windows in a session.
   */
  async enrichSession(
    windows: WindowInput[],
    sessionId: string,
    existingSessionIds?: string[]
  ): Promise<ComparisonLayer[]> {
    const results: ComparisonLayer[] = []

    for (const window of windows) {
      try {
        const comparison = await this.enrichWindow(window, sessionId, existingSessionIds)
        results.push(comparison)
      } catch (err) {
        log.error(`Comparison enrichment failed for ${window.windowId}: ${err}`)
        results.push({
          windowId: window.windowId,
          relatedMovements: [],
          crossSessionLinks: [],
          patternParallels: [],
        })
      }
    }

    log.info(`Generated ${results.length} comparison layers for session ${sessionId}`)
    return results
  }

  private async enrichWindow(
    window: WindowInput,
    sessionId: string,
    existingSessionIds?: string[]
  ): Promise<ComparisonLayer> {
    const relatedMovements = await this.findRelatedMovements(window)
    const patternParallels = await this.findPatternParallels(window)

    // Cross-session links would require graph queries — placeholder for now
    const crossSessionLinks: ComparisonLayer['crossSessionLinks'] = []

    return {
      windowId: window.windowId,
      relatedMovements,
      crossSessionLinks,
      patternParallels,
    }
  }

  /**
   * Find related movements from the knowledge base for this window's style.
   */
  private async findRelatedMovements(
    window: WindowInput
  ): Promise<ComparisonLayer['relatedMovements']> {
    const results: ComparisonLayer['relatedMovements'] = []

    // Check primary movement against ontology
    const primaryId = this.normalizeMovementId(window.styleFactual.primaryMovement)
    const primaryEntry = this.registry.getOntologyEntry(primaryId)

    if (primaryEntry) {
      const principles = primaryEntry.firstPrinciples || []
      results.push({
        movement: primaryId,
        relationship: 'primary',
        evidence: `VLM classified primary movement as "${window.styleFactual.primaryMovement}"`,
        firstPrinciple: principles[0] || 'No first principle documented',
      })
    }

    // Secondary influences
    for (const influence of window.styleFactual.secondaryInfluences || []) {
      const id = this.normalizeMovementId(influence)
      const entry = this.registry.getOntologyEntry(id)
      if (entry) {
        results.push({
          movement: id,
          relationship: 'secondary',
          evidence: `Listed as secondary influence: "${influence}"`,
          firstPrinciple: entry.firstPrinciples?.[0] || '',
        })
      }
    }

    // Semantic search for additional matches
    const query = [
      window.styleFactual.primaryMovement,
      ...(window.styleFactual.secondaryInfluences || []),
      window.styleFactual.artReference?.reasoning || '',
    ].join(' ')

    try {
      const semanticResults = await this.retriever.findRelatedConcepts(query, {
        limit: 3,
        categoryFilter: 'movement',
      })

      for (const r of semanticResults) {
        if (r.relevanceScore > 0.5 && !results.some((e) => e.movement === r.conceptId)) {
          const entry = this.registry.getOntologyEntry(r.conceptId)
          results.push({
            movement: r.conceptId,
            relationship: 'trace',
            evidence: `Semantic similarity (${r.relevanceScore.toFixed(2)})`,
            firstPrinciple: entry?.firstPrinciples?.[0] || '',
          })
        }
      }
    } catch (err) {
      log.warn(`Semantic search failed: ${err}`)
    }

    return results
  }

  /**
   * Find parallel patterns from the knowledge base.
   */
  private async findPatternParallels(
    window: WindowInput
  ): Promise<ComparisonLayer['patternParallels']> {
    const results: ComparisonLayer['patternParallels'] = []
    const patternDesc = JSON.stringify(window.patternFactual).substring(0, 500)

    try {
      const semanticResults = await this.retriever.findRelatedConcepts(patternDesc, {
        limit: 3,
        categoryFilter: 'pattern',
      })

      for (const r of semanticResults) {
        if (r.relevanceScore > 0.3) {
          results.push({
            patternId: r.conceptId,
            relationship: r.relevanceScore > 0.7 ? 'similar_to' : 'variant_of',
            explanation: r.content.substring(0, 200),
          })
        }
      }
    } catch (err) {
      log.warn(`Pattern parallel search failed: ${err}`)
    }

    return results
  }

  /**
   * Normalize a movement name to a kebab-case ontology ID.
   */
  private normalizeMovementId(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim()
  }
}
