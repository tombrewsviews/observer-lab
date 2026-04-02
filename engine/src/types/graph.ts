// Graph node and relationship type definitions for KuzuDB schema.

// ─── Node Types ───

export interface PatternNode {
  id: string
  patternId: string
  primaryCategory: string
  subcategory: string
  tags: string[]
  behaviorSummary: string
  sessionDate: string
  domain: string
}

export interface StyleNode {
  id: string
  styleId: string
  primaryMovement: string
  secondaryInfluences: string[]
  eraFeel: string
  confidence: number
  colorTemperature: string
  colorSaturation: string
  colorMood: string
  gridType: string
  density: string
  whitespaceRatio: string
  motionPace: string
  sophisticationScore: number
  playfulnessScore: number
  sessionDate: string
  domain: string
}

export interface TechniqueNode {
  id: string
  techniqueId: string
  name: string
  category: string
  engine: string
  triggerMechanism: string
  easingFamily: string
  propertyStrategy: string
  gpuAccelerated: boolean
  performanceTier: string
}

export interface PrincipleNode {
  id: string
  principleId: string
  name: string
}

export const RAMACHANDRAN_PRINCIPLES = [
  'peak_shift',
  'grouping',
  'isolation',
  'problem_solving',
  'contrast',
  'symmetry',
  'generic_viewpoint',
  'metaphor',
] as const

export interface ArtMovementNode {
  id: string
  movementId: string
  name: string
  era: string
}

export interface QualityNode {
  id: string
  qualityId: string
  fps: number
  droppedFrames: number
  longTaskMs: number
  slopScore: number
  oqScore: number
  sessionDate: string
  domain: string
}

export interface ObservationNode {
  id: string
  observationId: string
  sessionDate: string
  domain: string
  windowId: string
  humanNarration: string
  narrationMode: string
  keyClaims: string[]
}

export interface DescriptionVersionNode {
  id: string
  versionId: string
  observationId: string
  version: number
  text: string
  fidelityScore: number
}

// ─── Relationship Types ───

export interface UseTechniqueRel {
  confidence: number
}

export interface EvokesStyleRel {
  strength: number
}

export interface TriggersPrincipleRel {
  evidence: string
}

export interface ReferencesMovementRel {
  isPrimary: boolean
}

export interface CoOccursWithRel {
  frequency: number
  sessionId: string
}

export interface SimilarToRel {
  similarity: number
  sharedDimension: string
}

export interface ContrastsWithRel {
  contrastAxis: string
}

export interface AlignedOnRel {
  patternMatch: boolean
  styleMatch: string
}

export interface HumanObservedRel {
  claim: string
}

export interface VlmDetectedRel {
  confidence: number
}

// ─── Schema Constants ───

export const NODE_TABLES = [
  'Pattern',
  'Style',
  'Technique',
  'Principle',
  'ArtMovement',
  'Quality',
  'Observation',
  'DescriptionVersion',
] as const

export const REL_TABLES = [
  'USES_TECHNIQUE',
  'EVOKES_STYLE',
  'TRIGGERS_PRINCIPLE',
  'REFERENCES_MOVEMENT',
  'CO_OCCURS_WITH',
  'SIMILAR_TO',
  'CONTRASTS_WITH',
  'HAS_QUALITY',
  'CONTAINS_PATTERN',
  'CONTAINS_STYLE',
  'HUMAN_OBSERVED',
  'VLM_DETECTED',
  'ALIGNED_ON',
  'REFINED_FROM',
] as const

// ─── Ingest Report ───

export interface IngestReport {
  sessionDate: string
  domain: string
  nodesCreated: Record<string, number>
  edgesCreated: Record<string, number>
  warnings: string[]
  durationMs: number
}
