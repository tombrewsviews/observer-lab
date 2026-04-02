// src/narrative/types.ts

/**
 * Session-level narrative — captures the temporal story of perception evolution.
 */
export interface SessionNarrative {
  sessionId: string
  domain: string

  /** The observer's journey through phases of attention */
  attentionArc: {
    phase: 'first_impression' | 'exploration' | 'deepening' | 'tension' | 'resolution' | 'final_impression'
    windowRange: [number, number]
    summary: string
    keyMoment: string
  }[]

  /** What was noticed first vs last — attention ordering as signal */
  attentionSequence: {
    windowId: string
    whatWasNoticed: string
    whyItMattered: string
  }[]

  /** Session-level synthesis */
  overallImpression: string
  designIntent: string
  dominantTension: string | null
  contrastiveIdentity: string

  /** How understanding changed from start to finish */
  perceptionEvolution: string
}

/**
 * Input for narrative synthesis — one window's worth of data.
 */
export interface NarrativeWindowInput {
  windowId: string
  windowIndex: number
  timeRangeS: [number, number]
  narration?: string
  narrationMode?: string
  styleFactual: {
    primaryMovement: string
    colorProfile?: { mood: string }
    motionStyle?: { character: string }
  }
  patternSummary: string
  comparisonSummary?: string
  contrastiveStatements?: string[]
}
