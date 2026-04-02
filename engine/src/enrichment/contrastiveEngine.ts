// src/enrichment/contrastiveEngine.ts
//
// Generates explicit "what this is not" descriptions for every positive observation.
// Three sources: narration extraction, ontology negation, hard negatives for DPO.

import { createLogger } from '../util/logger.js'
import type { ConceptRegistry } from '../knowledgeBase/registry.js'
import type {
  NarrationContrast,
  OntologyContrast,
  HardNegative,
  ContrastiveLayer,
} from './types.js'

const log = createLogger('contrastive-engine')

/**
 * Regex patterns for detecting contrastive language in narration.
 */
const CONTRASTIVE_PATTERNS = [
  // Explicit negation
  /(?:^|\.\s+)([^.]*?)\bnot\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\bbut\s+not\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\bwithout\s+being\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\bwithout\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  // Comparative negation
  /(?:^|\.\s+)([^.]*?)\bunlike\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\bavoids?\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\brefuses?\s+to\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  // Implicit contrast
  /(?:^|\.\s+)([^.]*?)\bdespite\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  /(?:^|\.\s+)([^.]*?)\beven\s+though\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
  // Distinction pattern: "X, not Y"
  /(\w[\w\s]*?),\s*not\s+(\w[\w\s]*?)(?:\.|,|$)/gi,
]

interface NarrationInput {
  windowId: string
  text: string
  timestamp?: number
}

interface StyleInput {
  windowId: string
  primaryMovement: string
  secondaryInfluences: string[]
  description?: string // pre-compiled description for hard negative generation
}

export class ContrastiveEngine {
  private registry: ConceptRegistry

  constructor(registry: ConceptRegistry) {
    this.registry = registry
  }

  /**
   * Generate the full contrastive layer for a session.
   */
  async enrichSession(
    narrations: NarrationInput[],
    styles: StyleInput[]
  ): Promise<ContrastiveLayer> {
    const narrationContrasts = this.extractFromNarration(narrations)
    const ontologyContrasts = this.generateFromOntology(styles)
    const hardNegatives = this.generateHardNegatives(styles)

    log.info(
      `Contrastive layer: ${narrationContrasts.length} from narration, ` +
      `${ontologyContrasts.length} from ontology, ` +
      `${hardNegatives.length} hard negatives`
    )

    return { narrationContrasts, ontologyContrasts, hardNegatives }
  }

  /**
   * Source 1: Extract contrastive statements from human narration.
   */
  private extractFromNarration(narrations: NarrationInput[]): NarrationContrast[] {
    const results: NarrationContrast[] = []

    for (const narration of narrations) {
      for (const pattern of CONTRASTIVE_PATTERNS) {
        // Reset regex state
        pattern.lastIndex = 0
        let match: RegExpExecArray | null

        while ((match = pattern.exec(narration.text)) !== null) {
          const fullContext = match[0].trim()
          const positive = match[1]?.trim() || ''
          const negation = match[2]?.trim() || ''

          if (positive.length < 3 || negation.length < 3) continue

          // Determine if explicit or implicit
          const isExplicit = /\bnot\b|\bunlike\b|\bavoids?\b|\brefuses?\b|\bwithout\b/i.test(fullContext)

          results.push({
            windowId: narration.windowId,
            timestamp: narration.timestamp,
            positiveAssertion: positive,
            negation,
            contrastType: isExplicit ? 'explicit' : 'implicit',
            rawUtterance: fullContext,
          })
        }
      }
    }

    return results
  }

  /**
   * Source 2: Generate negations from knowledge base ontology.
   */
  private generateFromOntology(styles: StyleInput[]): OntologyContrast[] {
    const results: OntologyContrast[] = []

    for (const style of styles) {
      const movementId = this.normalizeMovementId(style.primaryMovement)
      const entry = this.registry.getOntologyEntry(movementId)
      if (!entry) continue

      // From contrasts field
      const contrasts = this.registry.getContrasts(movementId)
      for (const { conceptId, dimension } of contrasts) {
        const contrastEntry = this.registry.getOntologyEntry(conceptId)
        if (!contrastEntry) continue

        results.push({
          windowId: style.windowId,
          observedConcept: movementId,
          negatedConcept: conceptId,
          contrastDimension: dimension,
          negationStatement:
            `This design expresses ${entry.name}, not ${contrastEntry.name}. ` +
            `The distinction lies in ${dimension}. ` +
            `${entry.name} values ${entry.firstPrinciples?.[0] || 'its core principles'}, ` +
            `while ${contrastEntry.name} prioritizes ${contrastEntry.firstPrinciples?.[0] || 'different principles'}.`,
        })
      }

      // From neverDoes field
      const neverDoes = this.registry.getNeverDoes(movementId)
      for (const nd of neverDoes) {
        results.push({
          windowId: style.windowId,
          observedConcept: movementId,
          negatedConcept: `anti:${movementId}`,
          contrastDimension: 'neverDoes',
          negationStatement:
            `${entry.name} would never: ${nd}. This is a principled constraint, not a limitation.`,
        })
      }
    }

    return results
  }

  /**
   * Source 3: Generate hard negatives for DPO training.
   * Creates plausible-but-wrong descriptions.
   */
  private generateHardNegatives(styles: StyleInput[]): HardNegative[] {
    const results: HardNegative[] = []

    for (const style of styles) {
      if (!style.description) continue

      const movementId = this.normalizeMovementId(style.primaryMovement)
      const entry = this.registry.getOntologyEntry(movementId)
      if (!entry) continue

      // Wrong movement: replace with nearest conceptual neighbor
      const contrasts = this.registry.getContrasts(movementId)
      for (const { conceptId, dimension } of contrasts.slice(0, 2)) {
        const neighbor = this.registry.getOntologyEntry(conceptId)
        if (!neighbor) continue

        results.push({
          windowId: style.windowId,
          correctDescription: style.description,
          plausibleWrongDescription: style.description
            .replace(new RegExp(entry.name, 'gi'), neighbor.name)
            .replace(new RegExp(movementId, 'gi'), conceptId),
          errorType: 'wrong_movement',
          errorExplanation:
            `Confused ${entry.name} with ${neighbor.name}. ` +
            `They share similarities but differ on ${dimension}.`,
        })
      }

      // Wrong intent: misread aesthetic restraint as limitation
      if (entry.firstPrinciples?.some((p) => p.toLowerCase().includes('restraint') || p.toLowerCase().includes('minimal'))) {
        results.push({
          windowId: style.windowId,
          correctDescription: style.description,
          plausibleWrongDescription: style.description
            .replace(/restrain/gi, 'limit')
            .replace(/intentional/gi, 'default')
            .replace(/confident/gi, 'empty')
            .replace(/deliberate/gi, 'lazy'),
          errorType: 'wrong_intent',
          errorExplanation:
            `Misreads intentional restraint as limitation. ` +
            `${entry.name} chooses minimalism from confidence, not from inability.`,
        })
      }

      // Wrong emotion: misread the emotional register
      const emotionSwaps: Record<string, string> = {
        'calm': 'cold',
        'confident': 'arrogant',
        'playful': 'chaotic',
        'elegant': 'pretentious',
        'honest': 'crude',
        'warm': 'saccharine',
        'restrained': 'boring',
        'bold': 'aggressive',
      }

      for (const [correct, wrong] of Object.entries(emotionSwaps)) {
        if (style.description.toLowerCase().includes(correct)) {
          results.push({
            windowId: style.windowId,
            correctDescription: style.description,
            plausibleWrongDescription: style.description.replace(
              new RegExp(correct, 'gi'),
              wrong
            ),
            errorType: 'wrong_emotion',
            errorExplanation:
              `Misreads "${correct}" as "${wrong}". ` +
              `The design's ${correct} quality is an intentional choice, not a flaw.`,
          })
          break // One emotion swap per style
        }
      }
    }

    return results
  }

  private normalizeMovementId(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim()
  }
}
