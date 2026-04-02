// src/main/types.ts

// ─── Browser Event Types ───

export interface BrowserEvent {
  t: number // seconds relative to recording start
  type: string
  [key: string]: unknown
}

export interface AnimationEvent extends BrowserEvent {
  type: 'animation_start' | 'animation_end'
  trigger?: string
  elements?: number
  properties?: string[]
  duration_ms?: number
  easing?: string
  stagger_ms?: number
  fill_mode?: string
  total_sequence_ms?: number
}

export interface IntersectionEvent extends BrowserEvent {
  type: 'intersection_fire'
  observer_id: string
  targets_entering: number
  target_selector: string
  root_margin: string
  threshold: number
}

export interface PerformanceEvent extends BrowserEvent {
  type: 'performance_marker'
  fps: number
  dropped_frames: number
  long_task_ms: number
  during?: string
}

export interface ResourceEvent extends BrowserEvent {
  type: 'resource_load'
  resource_type: string
  trigger: string
  size_kb: number
  format: string
  load_time_ms: number
}

export interface SessionEventStream {
  session_id: string
  clock_sync: { recording_start_epoch_ms: number }
  events: BrowserEvent[]
}

// ─── Interaction State Protocol ───

export interface InteractionStateChecklist {
  pageLoaded: boolean
  idleObserved: boolean
  firstScroll: boolean
  deepScroll: boolean
  buttonHover: boolean
  cardLinkHover: boolean
  clickCaptured: boolean
  pageTransition: boolean
  bottomReached: boolean
  returnToTop: boolean
  idleWait: boolean
}

// ─── Timeline Types ───

export interface TimestampedFrame {
  path: string
  timestampMs: number
  isEventBoundary: boolean
}

export interface WordTimestamp {
  word: string
  start: number
  end: number
  probability?: number
}

export interface TranscriptSegment {
  id: number
  start: number
  end: number
  text: string
  words?: WordTimestamp[]
}

export interface CursorState {
  x: number
  y: number
  element?: string
  elementType?: string
  boundingBox?: { x: number; y: number; w: number; h: number }
}

export interface ScrollState {
  y: number
  velocity: number
  direction: string
  maxY?: number
  viewportProgress?: number
}

export interface PerformanceMetrics {
  fps: number
  droppedFrames: number
  longTaskMs: number
}

export interface NetworkEvent {
  type: string
  sizeKb?: number
  format?: string
  trigger?: string
  loadTimeMs?: number
}

export type NarrationMode = 'pattern_description' | 'intent_judgment' | 'comparison' | null

export interface TimelineWindow {
  windowId: string
  timeRangeS: [number, number]
  representativeFrame: string
  frameFiles: string[]
  narration?: {
    text: string
    mode: NarrationMode
    wordTimestamps: WordTimestamp[]
    isUniqueSegment?: boolean
  }
  cursor?: CursorState
  scroll?: ScrollState
  activeAnimations: BrowserEvent[]
  network: NetworkEvent[]
  performance: PerformanceMetrics
  devtoolsVisible: boolean
  devtoolsPanel: string | null
  skippable?: boolean
}

// ─── VLM Analysis Types ───

export interface FrameContext {
  cursor?: { x: number; y: number; element?: string }
  scroll?: { y: number; velocity: number; direction: string }
  activeAnimations?: BrowserEvent[]
  devtoolsVisible: boolean
  devtoolsPanel?: string
  eventWindow: BrowserEvent[]
}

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

export interface FrameAnalysis {
  frameId: string
  patternFactual: PatternFactual
  patternPoetic: Record<string, unknown>
  styleFactual: StyleFactual
  stylePoetic: Record<string, unknown>
  devtoolsDetectedInFrame: boolean
  processingTimeMs: number
  perceptualProfile?: PerceptualProfile
  vocabularyProfile?: VocabularyProfile
}

export interface VlmStatus {
  state: 'idle' | 'processing' | 'error'
  currentFrame?: string
  framesProcessed: number
  framesTotal: number
  analyzableFrames?: number
  skippedFrames?: number
  estimatedRemainingMs?: number
  avgFrameMs?: number
  lastError?: string
}

export interface WindowError {
  windowId: string
  step: 'vlm' | 'alignment' | 'catalog'
  errorType: 'frame_missing' | 'vlm_timeout' | 'vlm_parse' | 'vlm_crash' | 'vlm_buffer_corrupt' | 'schema_error' | 'unknown'
  message: string
  recoverable: boolean
}

// ─── Alignment Types ───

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

// ─── Modality Types ───

export type SourceModality = 'visual_only' | 'temporal_only' | 'interaction_only' | 'hybrid'

// ─── Catalog Types ───

export interface PatternCatalogEntry {
  patternId: string
  classification: { primaryCategory: string; subcategory: string; tags: string[] }
  behavior: Record<string, unknown>
  compositionRole: Record<string, unknown>
  implementationMap: Record<string, unknown>
  qualityMarkers: Record<string, unknown>
  techniqueAnalysis: Record<string, unknown>
  sourceObservation: Record<string, unknown>
  sourceModality: SourceModality
  implementationReasoning?: {
    detectedApproach: { framework: string; technique: string; evidence: string }
    alternativeApproaches: Array<{ framework: string; technique: string; tradeoff: string; aestheticFit: string }>
    recommendedApproach: { framework: string; rationale: string }
  }
}

export interface StyleCatalogEntry {
  windowId: string
  styleFactual: StyleFactual
  stylePoetic: Record<string, unknown>
  perceptualProfile?: PerceptualProfile
  vocabularyProfile?: VocabularyProfile
  humanNarration?: string
  alignmentNote?: string
  sourceModality: SourceModality
}

export interface QualityCatalogEntry {
  windowId: string
  performanceData: { fps: number; droppedFrames: number; longTaskMs: number }
  humanQualityJudgment?: string
  cohesionAssessment?: string
  slopScore?: number
  qualityTier?: 'gold' | 'silver' | 'bronze'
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

// ─── Aesthetic Analysis Types ───

export interface AntiPatternFlag {
  pattern: string
  category: 'typography' | 'color' | 'layout' | 'motion' | 'interaction'
  severity: 'minor' | 'moderate' | 'critical'
  evidence: string
  recommendation: string
}

export interface PerceptualProfile {
  dominantPrinciple: 'peak_shift' | 'grouping' | 'isolation' | 'problem_solving' | 'contrast' | 'symmetry' | 'generic_viewpoint' | 'metaphor'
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

// ─── Pipeline Types ───

export type PipelineStep = 1 | 2 | 3 | 4 | 5

export interface PipelineStatus {
  state: 'idle' | 'running' | 'complete' | 'error' | 'cancelled'
  sessionPath?: string
  currentStep: PipelineStep | null
  startedAt?: number
  completedAt?: number
  stepProgress: {
    step1: 'pending' | 'running' | 'complete' | 'error'
    step2: 'pending' | 'running' | 'complete' | 'error'
    step3: 'pending' | 'running' | 'complete' | 'error'
    step4: 'pending' | 'running' | 'complete' | 'error'
    step5: 'pending' | 'running' | 'complete' | 'error'
  }
  vlmStatus?: VlmStatus
  error?: string
  windowErrors?: WindowError[]
}

export interface BatchPipelineStatus {
  state: 'idle' | 'running' | 'complete' | 'cancelled'
  totalSessions: number
  completedSessions: number
  failedSessions: number
  currentSessionPath: string | null
  currentSession: string | null
  currentPipelineStatus: PipelineStatus | null
  results: Array<{ sessionPath: string; domain: string; status: 'complete' | 'error'; error?: string }>
}

// ─── Session Metadata (consumed by engine repo) ───

export interface SessionMetadata {
  scraperVersion: string
  catalogSchemaVersion: string
  sessionDate: string
  domain: string
  capturedAt: string
  durationS: number
  windowCount: number
  analyzableWindowCount?: number
  pipelineSteps: Record<string, 'complete' | 'partial' | 'error' | 'skipped'>
  skippedWindows?: string[]
  counts: {
    patterns: number
    styles: number
    quality: number
    events: number
    alignments: number
  }
  qualityTierCounts?: { gold: number; silver: number; bronze: number }
  slopDistribution?: {
    min: number
    max: number
    mean: number
    uniqueCount: number
    nullCount: number
  }
}

// ─── Settings ───

export interface AppSettings {
  outputDirectory: string
  frameInterval: number
  vlmModel: string
  extractAtEventBoundaries: boolean
  windowDurationS: number
  autoRunPipeline: boolean
  deleteFramesAfterAnalysis: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  outputDirectory: '',
  frameInterval: 2,
  vlmModel: 'mlx-community/Qwen2.5-VL-32B-Instruct-4bit',
  extractAtEventBoundaries: true,
  windowDurationS: 2,
  autoRunPipeline: false,
  deleteFramesAfterAnalysis: false,
}
