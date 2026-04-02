// Catalog types consumed by the engine.
// Source of truth: scraper/src/main/types.ts (lines 309-423)
// These describe the JSON shapes on disk — update when the scraper catalog format changes.

// ─── Supporting Types ───

export interface ElementObservation {
  type: string
  count?: number
  state: string
  position?: string
  [key: string]: unknown
}

export interface AbsenceObservation {
  type: string
  reason: string
  designSignal?: string
}

export interface TransitionObservation {
  element: string
  property: string
  from: string | number
  current: string | number
  to: string | number
  progressPercent: number
  engine: string
  [key: string]: unknown
}

export interface PatternFactual {
  elementsPresent: ElementObservation[]
  elementsAbsent: AbsenceObservation[]
  activeTransitions: TransitionObservation[]
  colorState: Record<string, unknown>
  cursor: Record<string, unknown>
  deltaFromPreviousFrame: string[]
  grouping?: {
    type: 'stagger' | 'grid' | 'cluster' | 'radial' | 'none'
    rhythm: 'fixed_interval' | 'accelerating' | 'decelerating' | 'random'
    staggerMs?: number
    count: number
    confirmationSignal: boolean
  }
  framing?: {
    technique: string | null
    completeness: number
    trigger: string | null
    progressive: boolean
  }
}

export interface StyleFactual {
  primaryMovement: string
  secondaryInfluences: string[]
  eraFeel: string
  confidence: number
  colorProfile: {
    temperature: string
    saturation: string
    paletteType: string
    dominantTone: string
    contrastLevel: string
    gradientUsage: string
    mood: string
  }
  typographyProfile: {
    headingClass: string
    bodyClass: string
    hierarchyStrength: string
    weightUsage: string
    spacingCharacter: string
    decorativeText: string
  }
  compositionProfile: {
    gridType: string
    symmetry: string
    density: string
    whitespaceRatio: string
    rhythm: string
    focalStrategy: string
    depthCues: string
  }
  shapeLanguage: {
    corners: string
    lineWeight: string
    organicVsGeometric: string
    decorativeElements: string
    iconStyle: string
  }
  motionStyle: {
    overallPace: string
    character: string
    easingPreference: string
    animationDensity: string
    playfulnessScore: number
    sophisticationScore: number
    recommendedDurationRangeMs: [number, number]
    recommendedEasing: string
    avoid: string[]
  }
  artReference: {
    closestMovements: string[]
    referenceFigures: string[]
    reasoning: string
  }
}

export interface AntiPatternFlag {
  pattern: string
  category: 'typography' | 'color' | 'layout' | 'motion' | 'interaction'
  severity: 'minor' | 'moderate' | 'critical'
  evidence: string
  recommendation: string
}

export interface PerceptualProfile {
  dominantPrinciple:
    | 'peak_shift'
    | 'grouping'
    | 'isolation'
    | 'problem_solving'
    | 'contrast'
    | 'symmetry'
    | 'generic_viewpoint'
    | 'metaphor'
  peakShift: {
    target: string | null
    intensity: 'subtle' | 'moderate' | 'extreme'
  }
  grouping: {
    type: 'stagger' | 'grid' | 'cluster' | 'radial' | 'none'
    rhythm: 'fixed_interval' | 'accelerating' | 'decelerating' | 'random'
    count: number
  }
  isolation: {
    level: 'high' | 'medium' | 'low'
    isolatedVariable: string
  }
  problemSolving: {
    framingPresent: boolean
    technique: string | null
  }
  contrast: {
    primaryAxis: 'luminance' | 'scale' | 'motion' | 'density' | 'type' | 'temporal'
    intensity: 'subtle' | 'moderate' | 'dramatic'
  }
  symmetry: {
    type: 'bilateral' | 'radial' | 'translational' | 'none'
    breaks: string[]
  }
  coincidenceRisk: 'clean' | 'minor_near_misses' | 'suspicious_alignments'
  metaphors: string[]
}

export interface VocabularyProfile {
  aestheticDirection: {
    primary: string
    secondary?: string
    intentionality: 'committed' | 'moderate' | 'uncommitted'
  }
  slopScore: number
  antiPatternFlags: AntiPatternFlag[]
  typographySystem: {
    classification: string
    scaleRatio: number | null
    hierarchyStrength: 'strong' | 'moderate' | 'weak' | 'flat'
    advancedFeatures: string[]
  }
  colorSystem: {
    tintedNeutrals: boolean
    paletteStrategy: string
    darkModeQuality: 'redesigned' | 'inverted' | 'none'
  }
  motionSystem: {
    personality: string
    orchestration: string
    reducedMotionCompliant: boolean
  }
  spacingSystem: {
    gridBase: number | null
    densityClass: string
    breathingRoom: 'generous' | 'adequate' | 'tight' | 'cramped'
  }
}

// ─── Catalog Entry Types ───

export interface PatternCatalogEntry {
  patternId: string
  classification: { primaryCategory: string; subcategory: string; tags: string[] }
  behavior: Record<string, unknown>
  compositionRole: Record<string, unknown>
  implementationMap: Record<string, unknown>
  qualityMarkers: Record<string, unknown>
  techniqueAnalysis: Record<string, unknown>
  sourceObservation: Record<string, unknown>
}

export interface StyleCatalogEntry {
  windowId: string
  styleFactual: StyleFactual
  stylePoetic: Record<string, unknown>
  perceptualProfile?: PerceptualProfile
  vocabularyProfile?: VocabularyProfile
  humanNarration?: string
  alignmentNote?: string
}

export interface QualityCatalogEntry {
  windowId: string
  performanceData: { fps: number; droppedFrames: number; longTaskMs: number }
  humanQualityJudgment?: string
  cohesionAssessment?: string
  slopScore?: number
}

export interface EventCatalogEntry {
  windowId: string
  cursorElementAssociations: Record<string, unknown>[]
  scrollAnimationCorrelations: Record<string, unknown>[]
  interactionResponseTimings: Record<string, unknown>[]
  networkLoadingPatterns: Record<string, unknown>[]
}

export interface SessionCatalogs {
  patterns: PatternCatalogEntry[]
  styles: StyleCatalogEntry[]
  quality: QualityCatalogEntry[]
  events: EventCatalogEntry[]
}

// ─── Alignment Types ───

export type NarrationMode = 'pattern_description' | 'intent_judgment' | 'comparison' | null

export interface AlignmentRecord {
  windowId: string
  human: {
    narration: string
    detectedMode: string
    keyClaims: string[]
  }
  vlmPattern: Record<string, unknown>
  vlmStyle: Record<string, unknown>
  alignment: {
    patternMatch: boolean
    styleMatch: 'full' | 'partial' | 'mismatch'
    styleNote?: string
    uniqueHumanSignal: string[]
    uniqueVlmSignal: string[]
  }
  perceptualAlignment?: {
    humanPrinciple: string | null
    vlmPrinciple: string | null
    match: boolean
    bridgeExplanation?: string
  }
}

// ─── Session Metadata ───

export interface SessionMetadata {
  scraperVersion: string
  catalogSchemaVersion: string
  sessionDate: string
  domain: string
  capturedAt: string
  durationS: number
  windowCount: number
  pipelineSteps: Record<string, 'complete' | 'error' | 'skipped'>
  counts: {
    patterns: number
    styles: number
    quality: number
    events: number
    alignments: number
  }
}

// ─── Session Data (loaded by engine) ───

export interface SessionData {
  sessionDate: string
  domain: string
  sessionPath: string
  metadata?: SessionMetadata
  catalogs: SessionCatalogs
  alignments: AlignmentRecord[]
}
