// src/main/alignmentEngine.ts
import log from 'electron-log'
import { TimelineWindow, FrameAnalysis, AlignmentRecord, NarrationMode } from './types'
import { VlmAnalyzer } from './vlmAnalyzer'
import { buildClaimPrompt, buildBatchClaimPrompt } from './vlmPrompts'

export class AlignmentEngine {
  private vlm: VlmAnalyzer

  constructor(vlm: VlmAnalyzer) {
    this.vlm = vlm
  }

  async align(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): Promise<AlignmentRecord[]> {
    const records: AlignmentRecord[] = []

    // Only process windows that have narration
    const narratedWindows = windows.filter((w) => w.narration?.text)
    if (narratedWindows.length === 0) {
      log.info('No narrated windows — skipping alignment')
      return records
    }

    log.info(`Aligning ${narratedWindows.length} narrated windows`)

    // ── Batch claim extraction ──
    // Instead of one VLM call per window, batch narrations into groups
    // and extract claims from each group in a single call.
    const BATCH_SIZE = 10 // Process 10 narrations per VLM call
    const claimResults = new Map<string, { detectedMode: string; keyClaims: string[] }>()

    for (let i = 0; i < narratedWindows.length; i += BATCH_SIZE) {
      const batch = narratedWindows.slice(i, i + BATCH_SIZE)

      if (batch.length === 1) {
        // Single item — use direct claim extraction
        try {
          const result = await this.extractClaims(batch[0].narration!.text)
          claimResults.set(batch[0].windowId, result)
        } catch (err) {
          log.error(`Claim extraction failed for ${batch[0].windowId}:`, err)
          claimResults.set(batch[0].windowId, { detectedMode: 'pattern_description', keyClaims: [] })
        }
      } else {
        // Batch extraction — single VLM call for multiple narrations
        try {
          const segments = batch.map((w) => ({
            id: w.windowId,
            narration: w.narration!.text,
          }))

          const batchPrompt = buildBatchClaimPrompt(segments)
          const batchResult = await this.vlm.analyzeTextOnly(batchPrompt)

          // Parse batch result — expect array of { id, detectedMode, keyClaims }
          const resultArray = Array.isArray(batchResult) ? batchResult : batchResult.results || []

          for (const entry of resultArray) {
            if (entry.id) {
              claimResults.set(entry.id, {
                detectedMode: entry.detectedMode || 'pattern_description',
                keyClaims: entry.keyClaims || [],
              })
            }
          }

          // Fill in any missing from the batch
          for (const w of batch) {
            if (!claimResults.has(w.windowId)) {
              claimResults.set(w.windowId, { detectedMode: 'pattern_description', keyClaims: [] })
            }
          }
        } catch (err) {
          log.error('Batch claim extraction failed, falling back to individual:', err)
          // Fallback: process individually
          for (const w of batch) {
            try {
              const result = await this.extractClaims(w.narration!.text)
              claimResults.set(w.windowId, result)
            } catch (innerErr) {
              claimResults.set(w.windowId, { detectedMode: 'pattern_description', keyClaims: [] })
            }
          }
        }
      }
    }

    // ── Build alignment records ──
    // Track last unique claims for narration dedup inheritance
    let lastUniqueClaims: { detectedMode: string; keyClaims: string[] } | null = null
    const modeCounts = new Map<string, number>()

    for (const window of narratedWindows) {
      const vlmResult = vlmResults.get(window.windowId)
      if (!vlmResult) continue

      let claimResult = claimResults.get(window.windowId) || {
        detectedMode: 'pattern_description',
        keyClaims: [],
      }

      // For non-unique narration segments, inherit claims from previous unique segment
      if (window.narration?.isUniqueSegment === false && lastUniqueClaims) {
        claimResult = lastUniqueClaims
      } else if (window.narration?.isUniqueSegment !== false) {
        // Fallback: derive claims from VLM output when extraction returns empty
        if (claimResult.keyClaims.length === 0) {
          claimResult.keyClaims = this.deriveFallbackClaims(vlmResult)
        }
        lastUniqueClaims = claimResult
      }

      // Track mode distribution
      modeCounts.set(claimResult.detectedMode, (modeCounts.get(claimResult.detectedMode) || 0) + 1)

      // Update the window's narration mode
      if (window.narration) {
        window.narration.mode = claimResult.detectedMode as NarrationMode
      }

      // Compare human claims to VLM analysis
      const { alignment, perceptualAlignment } = this.compareSignals(
        claimResult,
        vlmResult
      )

      // Note repeated narration in style alignment
      if (window.narration?.isUniqueSegment === false && alignment.styleNote) {
        alignment.styleNote += ' (inherited from prior unique segment)'
      }

      records.push({
        windowId: window.windowId,
        human: {
          narration: window.narration!.text,
          detectedMode: claimResult.detectedMode,
          keyClaims: claimResult.keyClaims,
        },
        vlmPattern: {
          patternFactual: vlmResult.patternFactual,
          patternPoetic: vlmResult.patternPoetic,
        },
        vlmStyle: {
          styleFactual: vlmResult.styleFactual,
          stylePoetic: vlmResult.stylePoetic,
        },
        alignment,
        perceptualAlignment,
      })
    }

    // Log detectedMode diversity
    const modeEntries = [...modeCounts.entries()].map(([m, c]) => `${m}: ${c}`).join(', ')
    log.info(`Alignment mode distribution: ${modeEntries}`)
    if (modeCounts.size === 1) {
      log.warn('All alignment records have the same detectedMode — classifier may not be distinguishing narration types')
    }

    return records
  }

  private async extractClaims(
    narration: string
  ): Promise<{ detectedMode: string; keyClaims: string[] }> {
    const prompt = buildClaimPrompt(narration)

    try {
      const parsed = await this.vlm.analyzeTextOnly(prompt)
      return {
        detectedMode: parsed.detectedMode || 'pattern_description',
        keyClaims: parsed.keyClaims || [],
      }
    } catch (err) {
      log.error('Claim extraction failed:', err)
      return { detectedMode: 'pattern_description', keyClaims: [] }
    }
  }

  /**
   * Derive claims from VLM output when narration-based extraction fails.
   * Provides a baseline so alignment matching isn't trivially empty.
   */
  private deriveFallbackClaims(vlmResult: FrameAnalysis): string[] {
    const claims: string[] = []
    const transitions = vlmResult.patternFactual?.activeTransitions || []

    if (transitions.length > 0) {
      const props = transitions.slice(0, 3).map((t: any) => t.property || 'unknown')
      claims.push(`pattern: ${transitions.length} transition(s) — ${props.join(', ')}`)
      for (const t of transitions.slice(0, 2)) {
        if (t.easing) claims.push(`technique: ${t.easing} easing`)
      }
    }

    const sf = vlmResult.styleFactual
    if (sf) {
      if (sf.primaryMovement && sf.primaryMovement !== 'unknown') {
        claims.push(`art_ref: ${sf.primaryMovement}`)
      }
      if (sf.colorProfile?.mood && sf.colorProfile.mood !== 'neutral') {
        claims.push(`mood: ${sf.colorProfile.mood}`)
      }
      if (sf.colorProfile?.temperature && sf.colorProfile.temperature !== 'neutral') {
        claims.push(`color: ${sf.colorProfile.temperature} palette`)
      }
    }

    if (vlmResult.perceptualProfile?.dominantPrinciple) {
      claims.push(`perceptual: ${vlmResult.perceptualProfile.dominantPrinciple}`)
    }

    return claims
  }

  private compareSignals(
    humanClaims: { detectedMode: string; keyClaims: string[] },
    vlmResult: FrameAnalysis
  ): { alignment: AlignmentRecord['alignment']; perceptualAlignment?: AlignmentRecord['perceptualAlignment'] } {
    const patternClaims = humanClaims.keyClaims.filter((c) =>
      c.startsWith('pattern:')
    )
    const activeTransitions = vlmResult.patternFactual?.activeTransitions
    const hasPatternMatch =
      patternClaims.length > 0 &&
      Array.isArray(activeTransitions) &&
      activeTransitions.length > 0

    const artClaims = humanClaims.keyClaims.filter((c) =>
      c.startsWith('art_ref:')
    )
    const styleClaims = humanClaims.keyClaims.filter(
      (c) => c.startsWith('color:') || c.startsWith('mood:')
    )

    // ── Style matching: compare human claims against VLM style analysis ──
    let styleMatch: 'full' | 'partial' | 'mismatch' = 'partial'
    let styleNote: string | undefined

    if (artClaims.length === 0 && styleClaims.length === 0) {
      // No style claims from human — can't evaluate
      styleMatch = 'partial'
    } else {
      const sf = vlmResult.styleFactual
      if (sf) {
        let matchCount = 0
        let mismatchCount = 0
        const notes: string[] = []

        // Check art movement references
        for (const claim of artClaims) {
          const ref = claim.replace('art_ref:', '').trim().toLowerCase()
          const vlmMovements = [
            sf.primaryMovement.toLowerCase(),
            ...sf.secondaryInfluences.map((s) => s.toLowerCase()),
            ...(sf.artReference?.closestMovements?.map((m) => m.toLowerCase()) || []),
          ]
          if (vlmMovements.some((m) => m.includes(ref) || ref.includes(m))) {
            matchCount++
            notes.push(`art_ref "${ref}" confirmed by VLM`)
          } else {
            mismatchCount++
            notes.push(`art_ref "${ref}" not found in VLM analysis (VLM: ${sf.primaryMovement})`)
          }
        }

        // Check color claims
        for (const claim of styleClaims.filter((c) => c.startsWith('color:'))) {
          const colorDesc = claim.replace('color:', '').trim().toLowerCase()
          const vlmColor = [
            sf.colorProfile.temperature,
            sf.colorProfile.mood,
            sf.colorProfile.dominantTone,
            sf.colorProfile.saturation,
          ].map((v) => v.toLowerCase())
          if (vlmColor.some((v) => v.includes(colorDesc) || colorDesc.includes(v))) {
            matchCount++
          } else {
            mismatchCount++
            notes.push(`color "${colorDesc}" diverges from VLM (${sf.colorProfile.mood}, ${sf.colorProfile.temperature})`)
          }
        }

        // Check mood claims
        for (const claim of styleClaims.filter((c) => c.startsWith('mood:'))) {
          const moodDesc = claim.replace('mood:', '').trim().toLowerCase()
          const vlmMood = [
            sf.colorProfile.mood,
            sf.motionStyle.character,
          ].map((v) => v.toLowerCase())
          if (vlmMood.some((v) => v.includes(moodDesc) || moodDesc.includes(v))) {
            matchCount++
          } else {
            mismatchCount++
            notes.push(`mood "${moodDesc}" diverges from VLM (${sf.colorProfile.mood})`)
          }
        }

        const total = matchCount + mismatchCount
        if (total > 0) {
          const matchRatio = matchCount / total
          if (matchRatio >= 0.7) styleMatch = 'full'
          else if (matchRatio >= 0.3) styleMatch = 'partial'
          else styleMatch = 'mismatch'
        }
        if (notes.length > 0) styleNote = notes.join('; ')
      }
    }

    // ── Unique human signal: subjective judgments not in VLM ──
    const uniqueHumanSignal = humanClaims.keyClaims
      .filter((c) => c.startsWith('quality:') || c.startsWith('art_ref:'))
      .map((c) => c + ' — subjective human judgment')

    // Extract contrastive statements from comparison-mode narrations
    if (humanClaims.detectedMode === 'comparison') {
      for (const claim of humanClaims.keyClaims) {
        const text = claim.toLowerCase()
        // Look for contrastive language patterns
        if (text.includes('not ') || text.includes('unlike') || text.includes('avoids') ||
            text.includes('but ') || text.includes('despite') || text.includes('without')) {
          uniqueHumanSignal.push(`contrastive: ${claim}`)
        }
      }
    }

    // ── Unique VLM signal: data only the VLM provides ──
    const uniqueVlmSignal: string[] = []
    if (vlmResult.devtoolsDetectedInFrame) {
      uniqueVlmSignal.push('Technique classification from code inspection')
    }
    if (vlmResult.styleFactual?.motionStyle?.sophisticationScore) {
      uniqueVlmSignal.push(
        `Numerical sophistication score: ${vlmResult.styleFactual.motionStyle.sophisticationScore}`
      )
    }
    if (vlmResult.styleFactual?.motionStyle?.playfulnessScore) {
      uniqueVlmSignal.push(
        `Playfulness score: ${vlmResult.styleFactual.motionStyle.playfulnessScore}`
      )
    }

    // Vocabulary profile insights
    const vocab = vlmResult.vocabularyProfile
    if (vocab) {
      if (vocab.slopScore > 0) {
        uniqueVlmSignal.push(`Slop score: ${vocab.slopScore.toFixed(2)} (${vocab.antiPatternFlags.length} anti-patterns)`)
      }
      if (vocab.aestheticDirection) {
        uniqueVlmSignal.push(
          `Aesthetic direction: ${vocab.aestheticDirection.primary} (${vocab.aestheticDirection.intentionality})`
        )
      }
      if (vocab.motionSystem?.personality) {
        uniqueVlmSignal.push(`Motion personality: ${vocab.motionSystem.personality}`)
      }
      if (vocab.colorSystem?.tintedNeutrals) {
        uniqueVlmSignal.push('Tinted neutrals detected — intentional color system')
      }
    }

    // ── Perceptual alignment ──
    const perceptualClaims = humanClaims.keyClaims.filter((c) =>
      c.startsWith('perceptual:')
    )

    const principleMap: Record<string, string> = {
      isolation: 'isolation',
      accent: 'peak_shift',
      peak_shift: 'peak_shift',
      grouping: 'grouping',
      framing: 'problem_solving',
      problem_solving: 'problem_solving',
      contrast: 'contrast',
      symmetry: 'symmetry',
      metaphor: 'metaphor',
    }

    let perceptualAlignment: AlignmentRecord['perceptualAlignment'] | undefined
    const vlmDominant = vlmResult.perceptualProfile?.dominantPrinciple ?? null

    if (perceptualClaims.length > 0 || vlmDominant) {
      const humanPrinciples = perceptualClaims.map((c) => {
        const value = c.replace('perceptual:', '').trim().toLowerCase()
        return principleMap[value] || value
      })
      const humanPrinciple = humanPrinciples.length > 0 ? humanPrinciples[0] : null

      // Generate bridge explanation when principles differ
      let bridgeExplanation: string | undefined
      if (humanPrinciple && vlmDominant && humanPrinciple !== vlmDominant) {
        bridgeExplanation = `Human perceives ${humanPrinciple} as dominant; VLM detects ${vlmDominant}. ` +
          `This divergence suggests the ${humanPrinciple} effect is experiential while ${vlmDominant} is visually dominant.`
      }

      perceptualAlignment = {
        humanPrinciple,
        vlmPrinciple: vlmDominant,
        match: humanPrinciple !== null && vlmDominant !== null && humanPrinciple === vlmDominant,
        bridgeExplanation,
      }
    }

    return {
      alignment: {
        patternMatch: hasPatternMatch,
        styleMatch,
        styleNote,
        uniqueHumanSignal,
        uniqueVlmSignal,
      },
      perceptualAlignment,
    }
  }
}
