// src/enrichment/types.ts
//
// Types for the three enrichment engines: comparison, implementation, contrastive.

/**
 * Comparison layer — knowledge-grounded comparisons per window.
 */
export interface ComparisonLayer {
  windowId: string
  relatedMovements: {
    movement: string      // ontology concept ID
    relationship: 'primary' | 'secondary' | 'trace'
    evidence: string      // what in the observation supports this
    firstPrinciple: string // why, from the ontology entry
  }[]
  crossSessionLinks: {
    sessionId: string
    similarity: string    // what's shared
    divergence: string    // what's different
  }[]
  patternParallels: {
    patternId: string     // from knowledge base
    relationship: 'similar_to' | 'variant_of' | 'inverts'
    explanation: string
  }[]
}

/**
 * Implementation reasoning layer — per window.
 */
export interface ImplementationLayer {
  windowId: string
  detectedApproach: {
    framework: string
    technique: string
    evidence: string
  }
  alternativeApproaches: {
    framework: string
    technique: string
    tradeoff: string
    aestheticFit: string
  }[]
  recommendedApproach: {
    framework: string
    rationale: string
  }
}

/**
 * Contrastive negation — extracted from narration.
 */
export interface NarrationContrast {
  windowId: string
  timestamp?: number
  positiveAssertion: string
  negation: string
  contrastType: 'explicit' | 'implicit'
  rawUtterance: string
}

/**
 * Contrastive negation — generated from ontology.
 */
export interface OntologyContrast {
  windowId: string
  observedConcept: string
  negatedConcept: string
  contrastDimension: string
  negationStatement: string
}

/**
 * Hard negative for DPO training.
 */
export interface HardNegative {
  windowId: string
  correctDescription: string
  plausibleWrongDescription: string
  errorType: 'wrong_movement' | 'wrong_intent' | 'wrong_technique' | 'wrong_emotion'
  errorExplanation: string
}

/**
 * Full contrastive layer output.
 */
export interface ContrastiveLayer {
  narrationContrasts: NarrationContrast[]
  ontologyContrasts: OntologyContrast[]
  hardNegatives: HardNegative[]
}

/**
 * Complete enrichment output for a session.
 */
export interface SessionEnrichment {
  sessionId: string
  enrichedAt: string
  comparisons: ComparisonLayer[]
  implementations: ImplementationLayer[]
  contrastive: ContrastiveLayer
}
