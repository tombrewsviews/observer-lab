// src/main/schemaNormalizer.ts
import { StyleFactual, PatternFactual } from './types'

export function normalizeStyleFactual(raw: Record<string, any>): StyleFactual {
  const color = raw.colorProfile || {}
  const typo = raw.typographyProfile || {}
  const comp = raw.compositionProfile || {}
  const shape = raw.shapeLanguage || {}
  const motion = raw.motionStyle || {}
  const art = raw.artReference || {}

  return {
    primaryMovement: raw.primaryMovement || 'unknown',
    secondaryInfluences: raw.secondaryInfluences || [],
    eraFeel: raw.eraFeel || 'contemporary',
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.5,
    colorProfile: {
      temperature: color.temperature || 'neutral',
      saturation: color.saturation || 'medium',
      paletteType: color.paletteType || 'unknown',
      dominantTone: color.dominantTone || 'unknown',
      contrastLevel: color.contrastLevel || 'medium',
      gradientUsage: color.gradientUsage || 'none',
      mood: color.mood || 'neutral',
    },
    typographyProfile: {
      headingClass: typo.headingClass || 'sans-serif',
      bodyClass: typo.bodyClass || 'sans-serif',
      hierarchyStrength: typo.hierarchyStrength || 'moderate',
      weightUsage: typo.weightUsage || 'standard',
      spacingCharacter: typo.spacingCharacter || 'standard',
      decorativeText: typo.decorativeText || 'none',
    },
    compositionProfile: {
      gridType: comp.gridType || 'unknown',
      symmetry: comp.symmetry || 'unknown',
      density: comp.density || 'medium',
      whitespaceRatio: comp.whitespaceRatio || 'balanced',
      rhythm: comp.rhythm || 'unknown',
      focalStrategy: comp.focalStrategy || 'center',
      depthCues: comp.depthCues || 'none',
    },
    shapeLanguage: {
      corners: shape.corners || 'rounded',
      lineWeight: shape.lineWeight || 'medium',
      organicVsGeometric: shape.organicVsGeometric || 'geometric',
      decorativeElements: shape.decorativeElements || 'none',
      iconStyle: shape.iconStyle || 'outlined',
    },
    motionStyle: {
      overallPace: motion.overallPace || 'moderate',
      character: motion.character || 'smooth',
      easingPreference: motion.easingPreference || 'ease-out',
      animationDensity: motion.animationDensity || 'sparse',
      playfulnessScore: typeof motion.playfulnessScore === 'number' ? motion.playfulnessScore : 5,
      sophisticationScore: typeof motion.sophisticationScore === 'number' ? motion.sophisticationScore : 5,
      recommendedDurationRangeMs: Array.isArray(motion.recommendedDurationRangeMs) && motion.recommendedDurationRangeMs.length === 2
        ? motion.recommendedDurationRangeMs as [number, number]
        : [200, 600],
      recommendedEasing: motion.recommendedEasing || 'ease-out',
      avoid: Array.isArray(motion.avoid) ? motion.avoid : [],
    },
    artReference: {
      closestMovements: art.closestMovements || [],
      referenceFigures: art.referenceFigures || [],
      reasoning: art.reasoning || '',
    },
  }
}

export function normalizePatternFactual(raw: Record<string, any>): PatternFactual {
  // Normalize transitions — ensure each has safe string fields
  const transitions = Array.isArray(raw.activeTransitions)
    ? raw.activeTransitions.map((t: any) => ({
        ...t,
        property: t.property || '',
        element: t.element || '',
        engine: t.engine || '',
      }))
    : []

  // Remap grouping fields — handles old schema (grouping_type) and new (type)
  const rawGrouping = raw.grouping
  const grouping = rawGrouping ? {
    type: rawGrouping.type || rawGrouping.grouping_type || 'none',
    rhythm: rawGrouping.rhythm || rawGrouping.grouping_rhythm || 'fixed_interval',
    staggerMs: rawGrouping.staggerMs ?? rawGrouping.stagger_ms,
    count: rawGrouping.count ?? rawGrouping.grouping_count ?? 0,
    confirmationSignal: rawGrouping.confirmationSignal ?? rawGrouping.confirmation_signal ?? false,
  } : undefined

  // Remap framing fields — handles old schema (framing_technique) and new (technique)
  const rawFraming = raw.framing
  const framing = rawFraming ? {
    technique: rawFraming.technique || rawFraming.framing_technique || null,
    completeness: rawFraming.completeness ?? rawFraming.framing_completeness ?? 0,
    trigger: rawFraming.trigger || rawFraming.framing_trigger || null,
    progressive: rawFraming.progressive ?? false,
  } : undefined

  return {
    elementsPresent: Array.isArray(raw.elementsPresent) ? raw.elementsPresent : [],
    elementsAbsent: Array.isArray(raw.elementsAbsent) ? raw.elementsAbsent : [],
    activeTransitions: transitions,
    colorState: raw.colorState || {},
    cursor: raw.cursor || {},
    deltaFromPreviousFrame: Array.isArray(raw.deltaFromPreviousFrame) ? raw.deltaFromPreviousFrame : [],
    grouping,
    framing,
  }
}
