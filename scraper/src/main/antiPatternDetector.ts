// src/main/antiPatternDetector.ts

import type {
  StyleFactual,
  PatternFactual,
  AntiPatternFlag,
  VocabularyProfile,
  FrameAnalysis
} from './types'

// ─── detectAntiPatterns ───

export function detectAntiPatterns(
  style: StyleFactual,
  _pattern: PatternFactual
): AntiPatternFlag[] {
  const flags: AntiPatternFlag[] = []

  // Guard against incomplete VLM output — return empty flags if critical profiles are missing
  if (!style.typographyProfile || !style.colorProfile || !style.compositionProfile || !style.motionStyle) {
    return flags
  }

  const typo = style.typographyProfile
  const color = style.colorProfile
  const comp = style.compositionProfile
  const motion = style.motionStyle

  // ── Typography (4) ──

  // generic_font_default
  const genericFonts = ['inter', 'roboto', 'arial', 'open sans']
  const headingLower = typo.headingClass.toLowerCase()
  const bodyLower = typo.bodyClass.toLowerCase()
  if (genericFonts.some((f) => headingLower.includes(f) || bodyLower.includes(f))) {
    flags.push({
      pattern: 'generic_font_default',
      category: 'typography',
      severity: 'minor',
      evidence: `Font classes: heading="${typo.headingClass}", body="${typo.bodyClass}"`,
      recommendation: "Choose a typeface that reflects the brand's personality"
    })
  }

  // lazy_monospace
  const isBrutalist =
    style.primaryMovement.toLowerCase().includes('brutalist') ||
    style.secondaryInfluences.some((s) => s.toLowerCase().includes('brutalist')) ||
    style.primaryMovement.toLowerCase().includes('raw')
  if (
    (headingLower === 'monospace' || bodyLower === 'monospace') &&
    !isBrutalist
  ) {
    flags.push({
      pattern: 'lazy_monospace',
      category: 'typography',
      severity: 'minor',
      evidence: `Monospace used without brutalist/raw context`,
      recommendation:
        'Reserve monospace for code or intentional brutalist aesthetics'
    })
  }

  // template_icon_heading
  if (typo.decorativeText !== 'none') {
    flags.push({
      pattern: 'template_icon_heading',
      category: 'typography',
      severity: 'minor',
      evidence: `Decorative text detected: "${typo.decorativeText}"`,
      recommendation:
        'Ensure decorative elements serve the content hierarchy rather than filling space'
    })
  }

  // flat_type_hierarchy
  if (typo.hierarchyStrength === 'flat' || typo.hierarchyStrength === 'weak') {
    flags.push({
      pattern: 'flat_type_hierarchy',
      category: 'typography',
      severity: 'moderate',
      evidence: `Type hierarchy strength: "${typo.hierarchyStrength}"`,
      recommendation:
        'Establish clear visual hierarchy through size, weight, and spacing variation'
    })
  }

  // ── Color (5) ──

  // washed_out_text
  const moodLower = color.mood.toLowerCase()
  if (
    moodLower.includes('washed') ||
    (color.saturation.toLowerCase() === 'low' &&
      color.contrastLevel.toLowerCase() === 'low')
  ) {
    flags.push({
      pattern: 'washed_out_text',
      category: 'color',
      severity: 'moderate',
      evidence: `Mood: "${color.mood}", saturation: "${color.saturation}", contrast: "${color.contrastLevel}"`,
      recommendation:
        'Increase text contrast to meet accessibility standards and improve readability'
    })
  }

  // untinted_neutrals
  const toneLower = color.dominantTone.toLowerCase()
  if (
    toneLower.includes('pure') ||
    toneLower.includes('black') ||
    toneLower.includes('white')
  ) {
    flags.push({
      pattern: 'untinted_neutrals',
      category: 'color',
      severity: 'minor',
      evidence: `Dominant tone: "${color.dominantTone}"`,
      recommendation:
        'Tint neutrals with a subtle hue to add warmth and visual personality'
    })
  }

  // ai_default_palette
  const tempLower = color.temperature.toLowerCase()
  const darkTerms = ['dark', 'moody', 'midnight', 'deep', 'noir', 'shadowy']
  if (
    tempLower === 'cool' &&
    (toneLower.includes('cyan') ||
      toneLower.includes('purple') ||
      toneLower.includes('neon')) &&
    darkTerms.some((t) => moodLower.includes(t))
  ) {
    flags.push({
      pattern: 'ai_default_palette',
      category: 'color',
      severity: 'critical',
      evidence: `Temperature: "${color.temperature}", tone: "${color.dominantTone}", mood: "${color.mood}"`,
      recommendation:
        'Develop a unique color palette rather than relying on default AI-generated dark/neon aesthetics'
    })
  }

  // tailwind_default_primary
  if (toneLower.includes('indigo')) {
    flags.push({
      pattern: 'tailwind_default_primary',
      category: 'color',
      severity: 'minor',
      evidence: `Dominant tone: "${color.dominantTone}"`,
      recommendation:
        'Customize the primary color beyond framework defaults to establish brand identity'
    })
  }

  // untinted_grays
  if (
    toneLower.includes('gray') &&
    (color.saturation.toLowerCase() === 'low' ||
      color.saturation.toLowerCase() === 'none')
  ) {
    flags.push({
      pattern: 'untinted_grays',
      category: 'color',
      severity: 'minor',
      evidence: `Dominant tone: "${color.dominantTone}", saturation: "${color.saturation}"`,
      recommendation:
        'Add subtle color tinting to grays for a more refined and intentional palette'
    })
  }

  // ── Layout (4) ──

  // over_nested_containers
  const depthLower = comp.depthCues.toLowerCase()
  if (depthLower.includes('layered') || depthLower.includes('nested')) {
    flags.push({
      pattern: 'over_nested_containers',
      category: 'layout',
      severity: 'moderate',
      evidence: `Depth cues: "${comp.depthCues}"`,
      recommendation:
        'Flatten container nesting to reduce visual noise and improve content clarity'
    })
  }

  // template_three_column
  const gridLower = comp.gridType.toLowerCase()
  const rhythmLower = comp.rhythm.toLowerCase()
  if (
    (gridLower.includes('3') || gridLower.includes('three')) &&
    (rhythmLower === 'regular' || rhythmLower === 'uniform')
  ) {
    flags.push({
      pattern: 'template_three_column',
      category: 'layout',
      severity: 'minor',
      evidence: `Grid type: "${comp.gridType}", rhythm: "${comp.rhythm}"`,
      recommendation:
        'Break the uniform three-column template with varied column widths or asymmetric layouts'
    })
  }

  // flat_button_hierarchy (proxy via motion density)
  const densityLower = motion.animationDensity.toLowerCase()
  if (
    densityLower === 'none' ||
    (motion.character.toLowerCase().includes('uniform') &&
      densityLower !== 'sparse')
  ) {
    flags.push({
      pattern: 'flat_button_hierarchy',
      category: 'layout',
      severity: 'moderate',
      evidence: `Animation density: "${motion.animationDensity}", character: "${motion.character}"`,
      recommendation:
        'Differentiate primary, secondary, and tertiary actions through visual weight and interaction feedback'
    })
  }

  // redundant_content — requires OCR, skip

  // ── Motion (4) ──

  // gratuitous_bounce
  const easingLower = motion.easingPreference.toLowerCase()
  if (
    (easingLower.includes('spring') || easingLower.includes('bounce')) &&
    densityLower !== 'sparse'
  ) {
    flags.push({
      pattern: 'gratuitous_bounce',
      category: 'motion',
      severity: 'moderate',
      evidence: `Easing: "${motion.easingPreference}", density: "${motion.animationDensity}"`,
      recommendation:
        'Reserve bounce/spring easing for intentional moments of delight rather than applying globally'
    })
  }

  // simultaneous_animation_flood
  const charLower = motion.character.toLowerCase()
  if (
    charLower.includes('simultaneous') ||
    charLower.includes('orchestrat')
  ) {
    flags.push({
      pattern: 'simultaneous_animation_flood',
      category: 'motion',
      severity: 'moderate',
      evidence: `Motion character: "${motion.character}"`,
      recommendation:
        'Stagger animations sequentially to create visual hierarchy and reduce cognitive load'
    })
  }

  // decorative_motion
  const paceLower = motion.overallPace.toLowerCase()
  if (densityLower === 'dense' && paceLower !== 'slow') {
    flags.push({
      pattern: 'decorative_motion',
      category: 'motion',
      severity: 'moderate',
      evidence: `Animation density: "${motion.animationDensity}", pace: "${motion.overallPace}"`,
      recommendation:
        'Reduce animation density or slow the pace so motion supports rather than distracts from content'
    })
  }

  // flat_timing
  if (
    (charLower.includes('uniform') || charLower.includes('mechanical')) &&
    densityLower !== 'sparse'
  ) {
    flags.push({
      pattern: 'flat_timing',
      category: 'motion',
      severity: 'minor',
      evidence: `Motion character: "${motion.character}", density: "${motion.animationDensity}"`,
      recommendation:
        'Vary animation timing and easing to create a more natural, less robotic feel'
    })
  }

  return flags
}

// ─── computeSlopScore ───

export function computeSlopScore(flags: AntiPatternFlag[]): number {
  let score = 0
  for (const flag of flags) {
    if (flag.severity === 'critical') score += 0.3
    else if (flag.severity === 'moderate') score += 0.15
    else score += 0.05
  }
  // Cluster penalty: 3+ flags from different categories
  const categories = new Set(flags.map((f) => f.category))
  if (categories.size >= 3) score += 0.1
  return Math.min(1.0, score)
}

// ─── classifyAestheticDirection ───

type AestheticDirectionPrimary =
  | 'brutally_minimal'
  | 'maximalist_chaos'
  | 'retro_futuristic'
  | 'organic_natural'
  | 'luxury_refined'
  | 'playful_toylike'
  | 'editorial_magazine'
  | 'brutalist_raw'
  | 'art_deco_geometric'
  | 'soft_pastel'
  | 'industrial_utilitarian'

interface DirectionSignals {
  direction: AestheticDirectionPrimary
  checks: ((style: StyleFactual) => boolean)[]
}

const directionSignalMap: DirectionSignals[] = [
  {
    direction: 'brutally_minimal',
    checks: [
      (s) => s.compositionProfile.density.toLowerCase().includes('sparse'),
      (s) => s.compositionProfile.whitespaceRatio.toLowerCase().includes('high'),
      (s) => s.shapeLanguage.decorativeElements.toLowerCase() === 'none',
      (s) => s.motionStyle.animationDensity.toLowerCase() === 'sparse'
    ]
  },
  {
    direction: 'maximalist_chaos',
    checks: [
      (s) => s.compositionProfile.density.toLowerCase().includes('dense'),
      (s) => s.colorProfile.saturation.toLowerCase() === 'high',
      (s) => s.motionStyle.animationDensity.toLowerCase() === 'dense',
      (s) => s.shapeLanguage.decorativeElements.toLowerCase() !== 'none'
    ]
  },
  {
    direction: 'retro_futuristic',
    checks: [
      (s) => s.eraFeel.toLowerCase().includes('retro') || s.eraFeel.toLowerCase().includes('future'),
      (s) => s.colorProfile.gradientUsage.toLowerCase() !== 'none',
      (s) => s.shapeLanguage.organicVsGeometric.toLowerCase().includes('geometric'),
      (s) => s.typographyProfile.headingClass.toLowerCase().includes('mono') || s.typographyProfile.headingClass.toLowerCase().includes('display')
    ]
  },
  {
    direction: 'organic_natural',
    checks: [
      (s) => s.shapeLanguage.organicVsGeometric.toLowerCase().includes('organic'),
      (s) => s.shapeLanguage.corners.toLowerCase().includes('round'),
      (s) => s.colorProfile.temperature.toLowerCase() === 'warm',
      (s) => s.colorProfile.mood.toLowerCase().includes('natural') || s.colorProfile.mood.toLowerCase().includes('earth')
    ]
  },
  {
    direction: 'luxury_refined',
    checks: [
      (s) => s.typographyProfile.headingClass.toLowerCase().includes('serif'),
      (s) => s.compositionProfile.whitespaceRatio.toLowerCase().includes('high') || s.compositionProfile.whitespaceRatio.toLowerCase().includes('generous'),
      (s) => s.motionStyle.sophisticationScore > 7,
      (s) => s.colorProfile.contrastLevel.toLowerCase() === 'high'
    ]
  },
  {
    direction: 'playful_toylike',
    checks: [
      (s) => s.motionStyle.playfulnessScore > 7,
      (s) => s.shapeLanguage.corners.toLowerCase().includes('round'),
      (s) => s.colorProfile.saturation.toLowerCase() === 'high',
      (s) => s.motionStyle.easingPreference.toLowerCase().includes('spring') || s.motionStyle.easingPreference.toLowerCase().includes('bounce')
    ]
  },
  {
    direction: 'editorial_magazine',
    checks: [
      (s) => s.typographyProfile.hierarchyStrength.toLowerCase() === 'strong',
      (s) => s.compositionProfile.gridType.toLowerCase().includes('asymmetric') || s.compositionProfile.gridType.toLowerCase().includes('editorial'),
      (s) => s.typographyProfile.headingClass.toLowerCase().includes('serif'),
      (s) => s.compositionProfile.rhythm.toLowerCase().includes('varied') || s.compositionProfile.rhythm.toLowerCase().includes('dynamic')
    ]
  },
  {
    direction: 'brutalist_raw',
    checks: [
      (s) => s.primaryMovement.toLowerCase().includes('brutalist') || s.primaryMovement.toLowerCase().includes('raw'),
      (s) => s.shapeLanguage.corners.toLowerCase().includes('sharp') || s.shapeLanguage.corners.toLowerCase().includes('square'),
      (s) => s.typographyProfile.headingClass.toLowerCase().includes('mono'),
      (s) => s.colorProfile.contrastLevel.toLowerCase() === 'high'
    ]
  },
  {
    direction: 'art_deco_geometric',
    checks: [
      (s) => s.shapeLanguage.organicVsGeometric.toLowerCase().includes('geometric'),
      (s) => s.shapeLanguage.decorativeElements.toLowerCase() !== 'none',
      (s) => s.compositionProfile.symmetry.toLowerCase().includes('symmetric') || s.compositionProfile.symmetry.toLowerCase().includes('bilateral'),
      (s) => s.colorProfile.gradientUsage.toLowerCase() !== 'none'
    ]
  },
  {
    direction: 'soft_pastel',
    checks: [
      (s) => s.colorProfile.saturation.toLowerCase() === 'low' || s.colorProfile.saturation.toLowerCase() === 'medium',
      (s) => s.colorProfile.temperature.toLowerCase() === 'warm' || s.colorProfile.temperature.toLowerCase() === 'neutral',
      (s) => s.shapeLanguage.corners.toLowerCase().includes('round'),
      (s) => s.colorProfile.mood.toLowerCase().includes('soft') || s.colorProfile.mood.toLowerCase().includes('pastel') || s.colorProfile.mood.toLowerCase().includes('gentle')
    ]
  },
  {
    direction: 'industrial_utilitarian',
    checks: [
      (s) => s.compositionProfile.density.toLowerCase().includes('dense') || s.compositionProfile.density.toLowerCase().includes('compact'),
      (s) => s.shapeLanguage.corners.toLowerCase().includes('sharp') || s.shapeLanguage.corners.toLowerCase().includes('square'),
      (s) => s.motionStyle.animationDensity.toLowerCase() === 'sparse' || s.motionStyle.animationDensity.toLowerCase() === 'none',
      (s) => s.colorProfile.saturation.toLowerCase() === 'low'
    ]
  }
]

export function classifyAestheticDirection(
  style: StyleFactual
): VocabularyProfile['aestheticDirection'] {
  let bestDirection: AestheticDirectionPrimary = 'brutally_minimal'
  let bestScore = -1
  let secondBest: AestheticDirectionPrimary | undefined
  let secondScore = -1

  // Guard against incomplete VLM output
  if (!style.typographyProfile || !style.colorProfile || !style.compositionProfile || !style.motionStyle || !style.shapeLanguage) {
    return { primary: 'brutally_minimal' as AestheticDirectionPrimary, secondary: undefined, confidence: 0 }
  }

  for (const { direction, checks } of directionSignalMap) {
    const score = checks.filter((check) => {
      try {
        return check(style)
      } catch {
        return false
      }
    }).length

    if (score > bestScore) {
      secondBest = bestDirection
      secondScore = bestScore
      bestDirection = direction
      bestScore = score
    } else if (score > secondScore) {
      secondBest = direction
      secondScore = score
    }
  }

  let intentionality: 'committed' | 'moderate' | 'uncommitted'
  if (bestScore > 3) intentionality = 'committed'
  else if (bestScore >= 2) intentionality = 'moderate'
  else intentionality = 'uncommitted'

  const result: VocabularyProfile['aestheticDirection'] = {
    primary: bestDirection,
    intentionality
  }
  if (secondBest && secondScore >= 2) {
    result.secondary = secondBest
  }

  return result
}

// ─── enrichFrameAnalysis ───

export function enrichFrameAnalysis(analysis: FrameAnalysis): FrameAnalysis {
  // 1. Detect anti-patterns and merge with VLM-provided flags
  const detectedFlags = detectAntiPatterns(
    analysis.styleFactual,
    analysis.patternFactual
  )

  const existingFlags = analysis.vocabularyProfile?.antiPatternFlags ?? []

  // Merge and deduplicate by pattern name (VLM flags take precedence)
  const flagMap = new Map<string, AntiPatternFlag>()
  for (const flag of detectedFlags) {
    flagMap.set(flag.pattern, flag)
  }
  for (const flag of existingFlags) {
    flagMap.set(flag.pattern, flag) // VLM overrides heuristic
  }
  const mergedFlags = Array.from(flagMap.values())

  // 2. Compute slop score
  const slopScore = computeSlopScore(mergedFlags)

  // 3. Classify aesthetic direction
  const aestheticDirection = classifyAestheticDirection(analysis.styleFactual)

  // 4. Map existing StyleFactual fields to vocabulary subsystems
  const sf = analysis.styleFactual
  const typo = sf?.typographyProfile
  const color = sf?.colorProfile
  const motion = sf?.motionStyle
  const comp = sf?.compositionProfile

  const typographySystem: VocabularyProfile['typographySystem'] = {
    classification: typo?.headingClass || 'unknown',
    scaleRatio: null,
    hierarchyStrength: normalizeHierarchyStrength(typo?.hierarchyStrength || 'moderate'),
    advancedFeatures: typo?.decorativeText && typo.decorativeText !== 'none' ? [typo.decorativeText] : []
  }

  const colorSystem: VocabularyProfile['colorSystem'] = {
    tintedNeutrals: color ? (!color.dominantTone?.toLowerCase().includes('pure') &&
      !color.dominantTone?.toLowerCase().includes('gray')) : false,
    paletteStrategy: color?.paletteType || 'unknown',
    darkModeQuality: 'none'
  }

  const motionSystem: VocabularyProfile['motionSystem'] = {
    personality: motion?.character || 'unknown',
    orchestration: motion?.overallPace || 'unknown',
    reducedMotionCompliant: motion ? (motion.animationDensity?.toLowerCase() === 'sparse' ||
      motion.animationDensity?.toLowerCase() === 'none') : false
  }

  const spacingSystem: VocabularyProfile['spacingSystem'] = {
    gridBase: null,
    densityClass: comp?.density || 'unknown',
    breathingRoom: mapBreathingRoom(comp?.whitespaceRatio || 'moderate')
  }

  // 5. Assemble the vocabulary profile
  const vocabularyProfile: VocabularyProfile = {
    aestheticDirection,
    slopScore,
    antiPatternFlags: mergedFlags,
    typographySystem,
    colorSystem,
    motionSystem,
    spacingSystem
  }

  // 6. Set and return
  return {
    ...analysis,
    vocabularyProfile
  }
}

// ─── Helpers ───

function normalizeHierarchyStrength(
  value: string
): 'strong' | 'moderate' | 'weak' | 'flat' {
  const lower = value.toLowerCase()
  if (lower === 'strong') return 'strong'
  if (lower === 'moderate') return 'moderate'
  if (lower === 'weak') return 'weak'
  if (lower === 'flat') return 'flat'
  // Best-effort fallback
  if (lower.includes('strong')) return 'strong'
  if (lower.includes('weak')) return 'weak'
  if (lower.includes('flat')) return 'flat'
  return 'moderate'
}

function mapBreathingRoom(
  whitespaceRatio: string
): 'generous' | 'adequate' | 'tight' | 'cramped' {
  const lower = whitespaceRatio.toLowerCase()
  if (lower.includes('high') || lower.includes('generous') || lower.includes('spacious'))
    return 'generous'
  if (lower.includes('medium') || lower.includes('moderate') || lower.includes('balanced'))
    return 'adequate'
  if (lower.includes('low') || lower.includes('tight') || lower.includes('compact'))
    return 'tight'
  if (lower.includes('minimal') || lower.includes('cramped') || lower.includes('none'))
    return 'cramped'
  return 'adequate'
}
