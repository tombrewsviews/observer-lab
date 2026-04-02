import { z } from 'zod'

// Zod schemas for catalog JSON validation.
// Uses .passthrough() for forward compatibility — new fields from scraper are ignored,
// missing required fields fail with descriptive errors.

// ─── Supporting Schemas ───

const styleFactualSchema = z
  .object({
    primaryMovement: z.string(),
    secondaryInfluences: z.array(z.string()).default([]),
    eraFeel: z.string(),
    confidence: z.number(),
    colorProfile: z
      .object({
        temperature: z.string(),
        saturation: z.string(),
        paletteType: z.string(),
        dominantTone: z.string(),
        contrastLevel: z.string(),
        gradientUsage: z.string(),
        mood: z.string(),
      })
      .passthrough(),
    typographyProfile: z
      .object({
        headingClass: z.string(),
        bodyClass: z.string(),
        hierarchyStrength: z.string(),
        weightUsage: z.string(),
        spacingCharacter: z.string(),
        decorativeText: z.string(),
      })
      .passthrough(),
    compositionProfile: z
      .object({
        gridType: z.string(),
        symmetry: z.string(),
        density: z.string(),
        whitespaceRatio: z.string(),
        rhythm: z.string(),
        focalStrategy: z.string(),
        depthCues: z.string(),
      })
      .passthrough(),
    shapeLanguage: z
      .object({
        corners: z.string(),
        lineWeight: z.string(),
        organicVsGeometric: z.string(),
        decorativeElements: z.string(),
        iconStyle: z.string(),
      })
      .passthrough(),
    motionStyle: z
      .object({
        overallPace: z.string(),
        character: z.string(),
        easingPreference: z.string(),
        animationDensity: z.string(),
        playfulnessScore: z.number(),
        sophisticationScore: z.number(),
        recommendedDurationRangeMs: z.tuple([z.number(), z.number()]),
        recommendedEasing: z.string(),
        avoid: z.array(z.string()),
      })
      .passthrough(),
    artReference: z
      .object({
        closestMovements: z.array(z.string()),
        referenceFigures: z.array(z.string()),
        reasoning: z.string(),
      })
      .passthrough(),
  })
  .passthrough()

const perceptualProfileSchema = z
  .object({
    dominantPrinciple: z.enum([
      'peak_shift',
      'grouping',
      'isolation',
      'problem_solving',
      'contrast',
      'symmetry',
      'generic_viewpoint',
      'metaphor',
    ]),
    peakShift: z
      .object({
        target: z.string().nullable(),
        intensity: z.enum(['subtle', 'moderate', 'extreme']),
      })
      .passthrough(),
    grouping: z
      .object({
        type: z.enum(['stagger', 'grid', 'cluster', 'radial', 'none']),
        rhythm: z.enum(['fixed_interval', 'accelerating', 'decelerating', 'random']),
        count: z.number(),
      })
      .passthrough(),
    isolation: z
      .object({
        level: z.enum(['high', 'medium', 'low']),
        isolatedVariable: z.string(),
      })
      .passthrough(),
    problemSolving: z
      .object({
        framingPresent: z.boolean(),
        technique: z.string().nullable(),
      })
      .passthrough(),
    contrast: z
      .object({
        primaryAxis: z.enum(['luminance', 'scale', 'motion', 'density', 'type', 'temporal']),
        intensity: z.enum(['subtle', 'moderate', 'dramatic']),
      })
      .passthrough(),
    symmetry: z
      .object({
        type: z.enum(['bilateral', 'radial', 'translational', 'none']),
        breaks: z.array(z.string()),
      })
      .passthrough(),
    coincidenceRisk: z.enum(['clean', 'minor_near_misses', 'suspicious_alignments']),
    metaphors: z.array(z.string()),
  })
  .passthrough()

const antiPatternFlagSchema = z
  .object({
    pattern: z.string(),
    category: z.enum(['typography', 'color', 'layout', 'motion', 'interaction']),
    severity: z.enum(['minor', 'moderate', 'critical']),
    evidence: z.string(),
    recommendation: z.string(),
  })
  .passthrough()

const vocabularyProfileSchema = z
  .object({
    aestheticDirection: z
      .object({
        primary: z.string(),
        secondary: z.string().optional(),
        intentionality: z.enum(['committed', 'moderate', 'uncommitted']),
      })
      .passthrough(),
    slopScore: z.number(),
    antiPatternFlags: z.array(antiPatternFlagSchema),
    typographySystem: z
      .object({
        classification: z.string(),
        scaleRatio: z.number().nullable(),
        hierarchyStrength: z.enum(['strong', 'moderate', 'weak', 'flat']),
        advancedFeatures: z.array(z.string()),
      })
      .passthrough(),
    colorSystem: z
      .object({
        tintedNeutrals: z.boolean(),
        paletteStrategy: z.string(),
        darkModeQuality: z.enum(['redesigned', 'inverted', 'none']),
      })
      .passthrough(),
    motionSystem: z
      .object({
        personality: z.string(),
        orchestration: z.string(),
        reducedMotionCompliant: z.boolean(),
      })
      .passthrough(),
    spacingSystem: z
      .object({
        gridBase: z.number().nullable(),
        densityClass: z.string(),
        breathingRoom: z.enum(['generous', 'adequate', 'tight', 'cramped']),
      })
      .passthrough(),
  })
  .passthrough()

// ─── Catalog Entry Schemas ───

export const patternCatalogEntrySchema = z
  .object({
    patternId: z.string(),
    classification: z.object({
      primaryCategory: z.string(),
      subcategory: z.string(),
      tags: z.array(z.string()),
    }),
    behavior: z.record(z.unknown()).default({}),
    compositionRole: z.record(z.unknown()).default({}),
    implementationMap: z.record(z.unknown()).default({}),
    qualityMarkers: z.record(z.unknown()).default({}),
    techniqueAnalysis: z.record(z.unknown()).default({}),
    sourceObservation: z.record(z.unknown()).default({}),
  })
  .passthrough()

export const styleCatalogEntrySchema = z
  .object({
    windowId: z.string(),
    styleFactual: styleFactualSchema,
    stylePoetic: z.record(z.unknown()).default({}),
    perceptualProfile: perceptualProfileSchema.optional(),
    vocabularyProfile: vocabularyProfileSchema.optional(),
    humanNarration: z.string().optional(),
    alignmentNote: z.string().optional(),
  })
  .passthrough()

export const qualityCatalogEntrySchema = z
  .object({
    windowId: z.string(),
    performanceData: z.object({
      fps: z.number(),
      droppedFrames: z.number(),
      longTaskMs: z.number(),
    }),
    humanQualityJudgment: z.string().optional(),
    cohesionAssessment: z.string().optional(),
    slopScore: z.number().optional(),
  })
  .passthrough()

export const eventCatalogEntrySchema = z
  .object({
    windowId: z.string(),
    cursorElementAssociations: z.array(z.record(z.unknown())).default([]),
    scrollAnimationCorrelations: z.array(z.record(z.unknown())).default([]),
    interactionResponseTimings: z.array(z.record(z.unknown())).default([]),
    networkLoadingPatterns: z.array(z.record(z.unknown())).default([]),
  })
  .passthrough()

// ─── Alignment Schema ───

export const alignmentRecordSchema = z
  .object({
    windowId: z.string(),
    human: z.object({
      narration: z.string(),
      detectedMode: z.string(),
      keyClaims: z.array(z.string()),
    }),
    vlmPattern: z.record(z.unknown()).default({}),
    vlmStyle: z.record(z.unknown()).default({}),
    alignment: z.object({
      patternMatch: z.boolean(),
      styleMatch: z.enum(['full', 'partial', 'mismatch']),
      styleNote: z.string().optional(),
      uniqueHumanSignal: z.array(z.string()),
      uniqueVlmSignal: z.array(z.string()),
    }),
    perceptualAlignment: z
      .object({
        humanPrinciple: z.string().nullable(),
        vlmPrinciple: z.string().nullable(),
        match: z.boolean(),
        bridgeExplanation: z.string().optional(),
      })
      .optional(),
  })
  .passthrough()

// ─── Session Metadata Schema ───

export const sessionMetadataSchema = z
  .object({
    scraperVersion: z.string(),
    catalogSchemaVersion: z.string(),
    sessionDate: z.string(),
    domain: z.string(),
    capturedAt: z.string(),
    durationS: z.number(),
    windowCount: z.number(),
    pipelineSteps: z.record(z.enum(['complete', 'error', 'skipped'])),
    counts: z.object({
      patterns: z.number(),
      styles: z.number(),
      quality: z.number(),
      events: z.number(),
      alignments: z.number(),
    }),
  })
  .passthrough()

// ─── Full Catalog Validation ───

export const sessionCatalogsSchema = z.object({
  patterns: z.array(patternCatalogEntrySchema),
  styles: z.array(styleCatalogEntrySchema),
  quality: z.array(qualityCatalogEntrySchema),
  events: z.array(eventCatalogEntrySchema),
})

export type ValidatedPatternEntry = z.infer<typeof patternCatalogEntrySchema>
export type ValidatedStyleEntry = z.infer<typeof styleCatalogEntrySchema>
export type ValidatedQualityEntry = z.infer<typeof qualityCatalogEntrySchema>
export type ValidatedEventEntry = z.infer<typeof eventCatalogEntrySchema>
export type ValidatedAlignmentRecord = z.infer<typeof alignmentRecordSchema>
