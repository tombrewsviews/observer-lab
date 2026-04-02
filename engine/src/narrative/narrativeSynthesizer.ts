// src/narrative/narrativeSynthesizer.ts
//
// Runs after all windows have been analyzed and enriched.
// Reads the full session timeline and produces a session-level narrative
// capturing how the observer's perception evolved.

import { createLogger } from '../util/logger.js'
import type { SessionNarrative, NarrativeWindowInput } from './types.js'

const log = createLogger('narrative')

export class NarrativeSynthesizer {
  /**
   * Synthesize a session narrative from all windows.
   * This is a single-pass analysis over the full session timeline.
   */
  synthesize(
    sessionId: string,
    domain: string,
    windows: NarrativeWindowInput[]
  ): SessionNarrative {
    if (windows.length === 0) {
      return this.emptyNarrative(sessionId, domain)
    }

    const sorted = [...windows].sort((a, b) => a.windowIndex - b.windowIndex)

    const attentionArc = this.buildAttentionArc(sorted)
    const attentionSequence = this.buildAttentionSequence(sorted)
    const overallImpression = this.synthesizeImpression(sorted)
    const designIntent = this.inferDesignIntent(sorted)
    const dominantTension = this.findDominantTension(sorted)
    const contrastiveIdentity = this.buildContrastiveIdentity(sorted)
    const perceptionEvolution = this.tracePerceptionEvolution(sorted)

    log.info(`Narrative synthesized for ${sessionId}: ${attentionArc.length} phases, ${attentionSequence.length} moments`)

    return {
      sessionId,
      domain,
      attentionArc,
      attentionSequence,
      overallImpression,
      designIntent,
      dominantTension,
      contrastiveIdentity,
      perceptionEvolution,
    }
  }

  /**
   * Build the attention arc — how the observer's focus shifted through phases.
   */
  private buildAttentionArc(windows: NarrativeWindowInput[]): SessionNarrative['attentionArc'] {
    const totalWindows = windows.length
    const arc: SessionNarrative['attentionArc'] = []

    // Phase boundaries (approximate)
    const phases: Array<{
      phase: SessionNarrative['attentionArc'][0]['phase']
      startRatio: number
      endRatio: number
    }> = [
      { phase: 'first_impression', startRatio: 0, endRatio: 0.1 },
      { phase: 'exploration', startRatio: 0.1, endRatio: 0.35 },
      { phase: 'deepening', startRatio: 0.35, endRatio: 0.6 },
      { phase: 'tension', startRatio: 0.6, endRatio: 0.8 },
      { phase: 'resolution', startRatio: 0.8, endRatio: 0.95 },
      { phase: 'final_impression', startRatio: 0.95, endRatio: 1.0 },
    ]

    for (const { phase, startRatio, endRatio } of phases) {
      const startIdx = Math.floor(startRatio * totalWindows)
      const endIdx = Math.min(Math.ceil(endRatio * totalWindows), totalWindows - 1)

      if (startIdx > endIdx || startIdx >= totalWindows) continue

      const phaseWindows = windows.slice(startIdx, endIdx + 1)
      if (phaseWindows.length === 0) continue

      // Find the key moment — window with the most narration or richest data
      const keyWindow = this.findKeyMoment(phaseWindows)
      const summary = this.summarizePhase(phase, phaseWindows)

      arc.push({
        phase,
        windowRange: [startIdx, endIdx],
        summary,
        keyMoment: keyWindow.narration || keyWindow.patternSummary,
      })
    }

    return arc
  }

  /**
   * Build attention sequence — what was noticed in each narrated window.
   */
  private buildAttentionSequence(
    windows: NarrativeWindowInput[]
  ): SessionNarrative['attentionSequence'] {
    return windows
      .filter((w) => w.narration)
      .map((w) => ({
        windowId: w.windowId,
        whatWasNoticed: w.narration!,
        whyItMattered: this.inferWhyItMattered(w),
      }))
  }

  /**
   * Synthesize overall impression from movement consistency and style.
   */
  private synthesizeImpression(windows: NarrativeWindowInput[]): string {
    const movements = windows.map((w) => w.styleFactual.primaryMovement)
    const movementCounts = new Map<string, number>()
    for (const m of movements) {
      movementCounts.set(m, (movementCounts.get(m) || 0) + 1)
    }

    const sorted = Array.from(movementCounts.entries()).sort((a, b) => b[1] - a[1])
    const dominant = sorted[0]
    const consistency = dominant[1] / movements.length

    const moods = windows
      .map((w) => w.styleFactual.colorProfile?.mood)
      .filter(Boolean) as string[]
    const dominantMood = this.mostCommon(moods) || 'undefined'

    if (consistency >= 0.8) {
      return `Consistently ${dominant[0]} in approach. The site maintains a ${dominantMood} mood throughout, with strong stylistic coherence.`
    } else if (consistency >= 0.5) {
      const secondary = sorted[1]?.[0] || 'varied'
      return `Primarily ${dominant[0]} with ${secondary} undertones. The ${dominantMood} mood carries through most sections, with some tonal variation.`
    } else {
      return `Stylistically diverse — no single movement dominates. The site shifts between ${sorted.slice(0, 3).map((s) => s[0]).join(', ')}, creating an eclectic impression.`
    }
  }

  /**
   * Infer the design intent from patterns and narration.
   */
  private inferDesignIntent(windows: NarrativeWindowInput[]): string {
    const narrations = windows.map((w) => w.narration).filter(Boolean) as string[]
    const movements = windows.map((w) => w.styleFactual.primaryMovement)
    const motions = windows
      .map((w) => w.styleFactual.motionStyle?.character)
      .filter(Boolean) as string[]

    const dominant = this.mostCommon(movements) || 'unclear'
    const motionChar = this.mostCommon(motions) || 'static'

    // Check for intent keywords in narration
    const intentKeywords = {
      trust: ['trust', 'reliable', 'professional', 'clean'],
      excitement: ['exciting', 'dynamic', 'energy', 'bold'],
      calm: ['calm', 'peaceful', 'serene', 'quiet', 'restful'],
      authority: ['authority', 'confident', 'strong', 'powerful'],
      playfulness: ['playful', 'fun', 'whimsical', 'joy'],
      intimacy: ['intimate', 'personal', 'warm', 'cozy'],
    }

    const allNarration = narrations.join(' ').toLowerCase()
    let bestIntent = 'unclear'
    let bestScore = 0

    for (const [intent, keywords] of Object.entries(intentKeywords)) {
      const score = keywords.reduce((s, k) => s + (allNarration.includes(k) ? 1 : 0), 0)
      if (score > bestScore) { bestIntent = intent; bestScore = score }
    }

    return `The site aims for ${bestIntent} through a ${dominant} aesthetic with ${motionChar} motion character.`
  }

  /**
   * Find the dominant tension — unresolved conflict in the design.
   */
  private findDominantTension(windows: NarrativeWindowInput[]): string | null {
    // Look for narration mentioning tension, conflict, contradiction
    const tensionPatterns = [
      /but\s+(.*?)(?:\.|$)/gi,
      /however\s+(.*?)(?:\.|$)/gi,
      /despite\s+(.*?)(?:\.|$)/gi,
      /conflicts?\s+with\s+(.*?)(?:\.|$)/gi,
      /tension\s+between\s+(.*?)(?:\.|$)/gi,
    ]

    for (const w of windows) {
      if (!w.narration) continue
      for (const pattern of tensionPatterns) {
        pattern.lastIndex = 0
        const match = pattern.exec(w.narration)
        if (match) {
          return match[1].trim()
        }
      }
    }

    // Check for style inconsistency as implicit tension
    const movements = windows.map((w) => w.styleFactual.primaryMovement)
    const unique = [...new Set(movements)]
    if (unique.length >= 3) {
      return `Stylistic inconsistency — the design shifts between ${unique.slice(0, 3).join(', ')}, creating unresolved identity tension.`
    }

    return null
  }

  /**
   * Build the contrastive identity — accumulated "what this is NOT".
   */
  private buildContrastiveIdentity(windows: NarrativeWindowInput[]): string {
    const negations: string[] = []

    for (const w of windows) {
      if (w.contrastiveStatements) {
        negations.push(...w.contrastiveStatements)
      }
    }

    if (negations.length === 0) {
      return 'No explicit contrastive identity established by the observer.'
    }

    // Deduplicate and combine
    const unique = [...new Set(negations)]
    if (unique.length <= 3) {
      return `This site is ${unique.join(', and ')}.`
    }

    return `This site is ${unique.slice(0, 3).join(', ')}, and ${unique.length - 3} more distinctions.`
  }

  /**
   * Trace how perception evolved from first to last window.
   */
  private tracePerceptionEvolution(windows: NarrativeWindowInput[]): string {
    if (windows.length < 3) return 'Session too short for meaningful evolution analysis.'

    const first = windows[0]
    const mid = windows[Math.floor(windows.length / 2)]
    const last = windows[windows.length - 1]

    const firstMovement = first.styleFactual.primaryMovement
    const lastMovement = last.styleFactual.primaryMovement

    if (firstMovement === lastMovement) {
      return `Perception remained consistent throughout — ${firstMovement} was recognized from the start and confirmed through deeper exploration.`
    }

    return `Initial impression was ${firstMovement}, which shifted to ${mid.styleFactual.primaryMovement} during exploration, and resolved as ${lastMovement} by the end. This evolution suggests the design's surface identity differs from its deeper structural character.`
  }

  private findKeyMoment(windows: NarrativeWindowInput[]): NarrativeWindowInput {
    // Prefer windows with narration, then with contrastive statements
    const narrated = windows.filter((w) => w.narration)
    if (narrated.length > 0) {
      return narrated.reduce((best, w) =>
        (w.narration?.length || 0) > (best.narration?.length || 0) ? w : best
      )
    }
    return windows[0]
  }

  private summarizePhase(
    phase: string,
    windows: NarrativeWindowInput[]
  ): string {
    const narrations = windows.map((w) => w.narration).filter(Boolean) as string[]
    const movements = windows.map((w) => w.styleFactual.primaryMovement)
    const dominant = this.mostCommon(movements) || 'varied'

    switch (phase) {
      case 'first_impression':
        return narrations[0]
          ? `First impression: "${narrations[0].substring(0, 100)}..." Style registers as ${dominant}.`
          : `Opening visual: ${dominant} aesthetic detected.`
      case 'exploration':
        return `Exploring the site's structure. ${dominant} style ${movements.every((m) => m === dominant) ? 'remains consistent' : 'begins to show variation'}.`
      case 'deepening':
        return `Deeper engagement with design details. ${narrations.length > 0 ? `${narrations.length} observations recorded.` : 'Visual analysis deepens.'}`
      case 'tension':
        return narrations.some((n) => /but|however|despite/i.test(n))
          ? `Tension emerges in the design — contradictions or complications noticed.`
          : `Mid-to-late session — patterns becoming familiar.`
      case 'resolution':
        return `Design's identity crystallizing. Understanding of intent solidifies.`
      case 'final_impression':
        return narrations[narrations.length - 1]
          ? `Final impression: "${narrations[narrations.length - 1]?.substring(0, 100)}..."`
          : `Session concludes. Dominant impression: ${dominant}.`
      default:
        return `Phase: ${phase}`
    }
  }

  private inferWhyItMattered(window: NarrativeWindowInput): string {
    if (window.narrationMode === 'comparison') {
      return 'Observer made a comparative judgment — this element triggered cross-reference thinking.'
    }
    if (window.narrationMode === 'intent_judgment') {
      return 'Observer assessed design quality or intent — evaluative engagement.'
    }
    return 'Observer described a pattern — attentive to structural detail.'
  }

  private mostCommon(arr: string[]): string | undefined {
    if (arr.length === 0) return undefined
    const counts = new Map<string, number>()
    for (const v of arr) counts.set(v, (counts.get(v) || 0) + 1)
    let best = arr[0]
    let bestCount = 0
    for (const [k, c] of counts) {
      if (c > bestCount) { best = k; bestCount = c }
    }
    return best
  }

  private emptyNarrative(sessionId: string, domain: string): SessionNarrative {
    return {
      sessionId,
      domain,
      attentionArc: [],
      attentionSequence: [],
      overallImpression: 'No window data available for narrative synthesis.',
      designIntent: 'Unknown',
      dominantTension: null,
      contrastiveIdentity: 'No contrastive data available.',
      perceptionEvolution: 'No data.',
    }
  }
}
