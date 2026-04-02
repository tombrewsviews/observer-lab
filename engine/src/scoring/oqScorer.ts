import type { SessionData } from '../types/catalog.js'
import type { OQScore } from '../types/scoring.js'

/**
 * v4 Observation Quality (OQ) score — 5 dimensions × 20 points each.
 *
 * Score breakdown (0-100):
 *   layerCoverage (0-20):      proportion of 6 data layers with non-empty data
 *   specificity (0-20):        inverse slop score + technique analysis + absence observations
 *   humanDepth (0-20):         narration coverage + mode diversity + claim count + contrastive statements
 *   perceptualRichness (0-20): principle quality + movement diversity + metaphors
 *   enrichmentQuality (0-20):  NEW — knowledge base grounding, implementation reasoning, hard negative viability
 */
export function computeOQScore(
  session: SessionData,
  windowId: string,
  enrichment?: {
    hasComparison: boolean
    hasImplementation: boolean
    hardNegativeCount: number
    contrastiveStatementCount: number
  }
): OQScore {
  const style = session.catalogs.styles.find((s) => s.windowId === windowId)
  const quality = session.catalogs.quality.find((q) => q.windowId === windowId)
  const alignment = session.alignments.find((a) => a.windowId === windowId)
  const pattern = session.catalogs.patterns[0]

  // ─── Layer Coverage (0-20) ───
  let layersPresent = 0
  if (style?.styleFactual) layersPresent++
  if (style?.perceptualProfile) layersPresent++
  if (style?.vocabularyProfile) layersPresent++
  if (style?.humanNarration) layersPresent++
  if (pattern?.techniqueAnalysis && Object.keys(pattern.techniqueAnalysis).length > 0)
    layersPresent++
  if (pattern?.behavior && Object.keys(pattern.behavior).length > 0) layersPresent++
  const layerCoverage = (layersPresent / 6) * 20

  // ─── Specificity (0-20) ───
  const slopScore = quality?.slopScore ?? style?.vocabularyProfile?.slopScore ?? 0.5
  const inverseSlopComponent = Math.min((1 / Math.max(slopScore, 0.01)) * 10, 10)
  const techniqueComponent =
    pattern?.techniqueAnalysis && Object.keys(pattern.techniqueAnalysis).length > 0
      ? 5
      : 0
  const absenceCount = countAbsences(style)
  const absenceComponent = absenceCount > 3 ? 5 : 0
  const specificity = Math.min(inverseSlopComponent + techniqueComponent + absenceComponent, 20)

  // ─── Human Depth (0-20) ───
  let humanDepth = 0
  if (alignment) {
    const totalWindows = session.catalogs.styles.length || 1
    const narrationWindows = session.alignments.length
    const narrationCoverage = Math.min(narrationWindows / totalWindows, 1)
    humanDepth += narrationCoverage * 8

    const modes = new Set(session.alignments.map((a) => a.human.detectedMode))
    const modeCount = modes.size
    humanDepth += modeCount >= 3 ? 6 : (modeCount / 3) * 6

    humanDepth += Math.min(alignment.human.keyClaims.length, 4)

    // v4: contrastive statements from narration
    const contrastiveCount = enrichment?.contrastiveStatementCount ?? 0
    humanDepth += contrastiveCount >= 3 ? 2 : (contrastiveCount / 3) * 2
  }
  humanDepth = Math.min(humanDepth, 20)

  // ─── Perceptual Richness (0-20) ───
  let perceptualRichness = 0
  if (style?.perceptualProfile) {
    if (style.perceptualProfile.dominantPrinciple !== 'generic_viewpoint') {
      perceptualRichness += 8
    }

    const movements = style.styleFactual.artReference?.closestMovements ?? []
    perceptualRichness += movements.length >= 2 ? 7 : movements.length * 3.5

    const metaphors = style.perceptualProfile.metaphors ?? []
    perceptualRichness += metaphors.length >= 1 ? 5 : 0
  }
  perceptualRichness = Math.min(perceptualRichness, 20)

  // ─── Enrichment Quality (0-20) ── v4 NEW ───
  let enrichmentQuality = 0
  if (enrichment) {
    // Knowledge base grounding via comparison engine
    if (enrichment.hasComparison) enrichmentQuality += 8

    // Implementation reasoning present
    if (enrichment.hasImplementation) enrichmentQuality += 6

    // Hard negatives generated (for DPO training viability)
    enrichmentQuality += Math.min(enrichment.hardNegativeCount * 2, 6)
  }
  enrichmentQuality = Math.min(enrichmentQuality, 20)

  const total = Math.round(layerCoverage + specificity + humanDepth + perceptualRichness + enrichmentQuality)

  return {
    total: Math.min(total, 100),
    breakdown: {
      layerCoverage: round2(layerCoverage),
      specificity: round2(specificity),
      humanDepth: round2(humanDepth),
      perceptualRichness: round2(perceptualRichness),
      enrichmentQuality: round2(enrichmentQuality),
    },
  }
}

function countAbsences(
  style: SessionData['catalogs']['styles'][0] | undefined
): number {
  if (!style) return 0
  return style.vocabularyProfile?.antiPatternFlags?.length ?? 0
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
