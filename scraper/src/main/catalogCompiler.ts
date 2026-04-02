// src/main/catalogCompiler.ts
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import {
  TimelineWindow,
  FrameAnalysis,
  AlignmentRecord,
  SessionCatalogs,
  PatternCatalogEntry,
  StyleCatalogEntry,
  QualityCatalogEntry,
  EventCatalogEntry,
  BrowserEvent,
  TransitionObservation,
  StyleFactual,
  SourceModality,
} from './types'
import { buildImplementationReasoningPrompt } from './vlmPrompts'

export class CatalogCompiler {
  private vlmAnalyzer: { analyzeTextOnly(prompt: string): Promise<Record<string, any>> } | null = null

  setVlmAnalyzer(analyzer: { analyzeTextOnly(prompt: string): Promise<Record<string, any>> }): void {
    this.vlmAnalyzer = analyzer
  }

  async compile(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: AlignmentRecord[]
  ): Promise<SessionCatalogs> {
    const alignmentMap = new Map(alignments.map((a) => [a.windowId, a]))

    return {
      patterns: await this.compilePatterns(windows, vlmResults),
      styles: this.compileStyles(windows, vlmResults, alignmentMap),
      quality: this.compileQuality(windows, vlmResults, alignmentMap),
      events: this.compileEvents(windows),
    }
  }

  private computePatternModality(
    vlm: FrameAnalysis,
    window: TimelineWindow
  ): SourceModality {
    const hasMotionData = vlm.patternFactual.activeTransitions?.some(
      (t: any) => t.easing || t.progress !== undefined
    )
    const hasInteraction = window.cursor || window.scroll || window.activeAnimations.length > 0

    if (hasMotionData && hasInteraction) return 'hybrid'
    if (hasMotionData) return 'temporal_only'
    if (hasInteraction) return 'interaction_only'
    return 'visual_only'
  }

  private computeStyleModality(vlm: FrameAnalysis): SourceModality {
    const hasMotion = vlm.styleFactual?.motionStyle &&
      vlm.styleFactual.motionStyle.overallPace !== 'none' &&
      vlm.styleFactual.motionStyle.animationDensity !== 'none'
    return hasMotion ? 'hybrid' : 'visual_only'
  }

  private async compilePatterns(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): Promise<PatternCatalogEntry[]> {
    const entries: PatternCatalogEntry[] = []

    for (const window of windows) {
      const vlm = vlmResults.get(window.windowId)
      if (!vlm) continue

      const transitions = vlm.patternFactual.activeTransitions || []
      const grouping = vlm.patternFactual.grouping
      const framing = vlm.patternFactual.framing
      const absences = (vlm.patternFactual as any).elementsAbsent

      const hasTransitions = transitions.length > 0
      const hasStaticComposition =
        (grouping && grouping.type && grouping.type !== 'none') ||
        (framing && framing.technique) ||
        (absences && absences.length > 0)

      // Skip windows with neither transitions nor static composition patterns
      if (!hasTransitions && !hasStaticComposition) continue

      const patternId = `pattern_${window.windowId}`

      let implementationReasoning: PatternCatalogEntry['implementationReasoning']
      if (this.vlmAnalyzer && hasTransitions) {
        try {
          const patternDesc = transitions
            .map((t: any) => `${t.property || 'unknown'}: ${t.from} → ${t.to} (${t.easing || 'linear'})`)
            .join('; ')
          const prompt = buildImplementationReasoningPrompt({
            patternDescription: patternDesc,
            detectedFramework: (vlm.patternFactual as any).devtoolsTechniqueAnalysis?.animationEngine,
            techniqueAnalysis: JSON.stringify(vlm.devtoolsDetectedInFrame
              ? (vlm.patternFactual as any).devtoolsTechniqueAnalysis || {}
              : {}),
          })
          const result = await this.vlmAnalyzer.analyzeTextOnly(prompt)
          implementationReasoning = result as PatternCatalogEntry['implementationReasoning']
        } catch (err) {
          log.warn(`Implementation reasoning failed for ${patternId}:`, err)
        }
      }

      const classification = hasTransitions
        ? this.classifyPattern(transitions, grouping, framing, window)
        : this.classifyStaticPattern(grouping, framing, absences, window)

      entries.push({
        patternId,
        classification,
        behavior: {
          ...(vlm.patternFactual as unknown as Record<string, unknown>),
          grouping,
          framing,
        },
        compositionRole: hasTransitions
          ? this.inferCompositionRole(transitions, window, vlm)
          : this.inferStaticCompositionRole(grouping, framing, absences, window),
        implementationMap: hasTransitions
          ? this.buildImplementationMap(transitions, vlm)
          : { detectedTechniques: [], devtoolsAnalysis: null, animationEngine: 'none', triggerMechanism: 'static', performanceTier: 'static' },
        qualityMarkers: this.extractQualityMarkers(window, vlm),
        techniqueAnalysis: vlm.devtoolsDetectedInFrame
          ? (vlm.patternFactual as any).devtoolsTechniqueAnalysis || {}
          : {},
        sourceObservation: {
          observationDate: new Date().toISOString().split('T')[0],
          note: hasTransitions
            ? 'Automated observation via VLM pipeline'
            : 'Static composition pattern detected via VLM pipeline',
        },
        sourceModality: this.computePatternModality(vlm, window),
        implementationReasoning,
      })
    }

    return entries
  }

  /**
   * Classify pattern based on transition properties, grouping, and framing.
   */
  private classifyPattern(
    transitions: TransitionObservation[],
    grouping: FrameAnalysis['patternFactual']['grouping'],
    framing: FrameAnalysis['patternFactual']['framing'],
    window: TimelineWindow
  ): PatternCatalogEntry['classification'] {
    const properties = transitions.map((t) => (t.property || '').toLowerCase())
    const engines = transitions.map((t) => (t.engine || '').toLowerCase())
    const tags: string[] = []

    // Primary category from dominant transition type
    let primaryCategory = 'transition'
    if (properties.some((p) => p.includes('opacity'))) tags.push('fade')
    if (properties.some((p) => p.includes('transform') || p.includes('translate'))) tags.push('motion')
    if (properties.some((p) => p.includes('scale'))) tags.push('scale')
    if (properties.some((p) => p.includes('clip') || p.includes('mask'))) tags.push('reveal')
    if (properties.some((p) => p.includes('color') || p.includes('background'))) tags.push('color-shift')
    if (properties.some((p) => p.includes('filter') || p.includes('blur'))) tags.push('filter')

    // Subcategory from grouping/framing behavior
    let subcategory = 'single'
    if (grouping) {
      if (grouping.type === 'stagger') {
        primaryCategory = 'stagger-reveal'
        subcategory = grouping.rhythm
        tags.push(`stagger-${grouping.type}`, `count-${grouping.count}`)
        if (grouping.staggerMs) tags.push(`delay-${grouping.staggerMs}ms`)
      } else if (grouping.type !== 'none') {
        primaryCategory = `group-${grouping.type}`
        subcategory = grouping.rhythm
      }
    }

    if (framing?.technique) {
      primaryCategory = framing.progressive ? 'progressive-reveal' : 'framed-reveal'
      subcategory = framing.technique
      tags.push(`completeness-${Math.round((framing.completeness || 0) * 100)}%`)
    }

    // Refine by trigger
    if (window.scroll && window.scroll.velocity > 0) {
      tags.push('scroll-triggered')
    }
    if (window.activeAnimations.some((a) => a.type === 'intersection_fire')) {
      tags.push('intersection-triggered')
    }

    // Engine tags
    for (const engine of engines) {
      if (engine && engine !== 'unknown') tags.push(`engine:${engine}`)
    }

    return { primaryCategory, subcategory, tags: [...new Set(tags)] }
  }

  /**
   * Classify static composition patterns (no active transitions).
   */
  private classifyStaticPattern(
    grouping: FrameAnalysis['patternFactual']['grouping'],
    framing: FrameAnalysis['patternFactual']['framing'],
    absences: any[] | undefined,
    window: TimelineWindow
  ): PatternCatalogEntry['classification'] {
    const tags: string[] = ['static']
    let primaryCategory = 'static-composition'
    let subcategory = 'layout'

    if (grouping && grouping.type && grouping.type !== 'none') {
      primaryCategory = `static-${grouping.type}`
      subcategory = grouping.rhythm || 'uniform'
      tags.push(`grouping:${grouping.type}`)
      if (grouping.count) tags.push(`count-${grouping.count}`)
    }

    if (framing?.technique) {
      primaryCategory = 'static-framing'
      subcategory = framing.technique
      tags.push(`framing:${framing.technique}`)
      if (framing.completeness !== undefined) {
        tags.push(`completeness-${Math.round((framing.completeness || 0) * 100)}%`)
      }
    }

    if (absences && absences.length > 0) {
      if (!grouping?.type || grouping.type === 'none') {
        primaryCategory = 'absence-pattern'
      }
      for (const a of absences) {
        if (a.type) tags.push(`absence:${a.type}`)
        if (a.designSignal) tags.push(`signal:${a.designSignal}`)
      }
    }

    return { primaryCategory, subcategory, tags: [...new Set(tags)] }
  }

  /**
   * Infer composition role for static patterns.
   */
  private inferStaticCompositionRole(
    grouping: FrameAnalysis['patternFactual']['grouping'],
    framing: FrameAnalysis['patternFactual']['framing'],
    absences: any[] | undefined,
    window: TimelineWindow
  ): Record<string, unknown> {
    const isEarly = window.timeRangeS[0] < 4

    let role = 'layout'
    let confidence = 0.5

    if (isEarly) {
      role = 'hero-composition'
      confidence = 0.6
    }

    if (framing?.technique) {
      role = 'visual-framing'
      confidence = 0.7
    }

    if (grouping?.type === 'grid' || grouping?.type === 'cluster') {
      role = 'content-organization'
      confidence = 0.8
    }

    if (absences?.some((a: any) => a.designSignal === 'intentional')) {
      role = 'negative-space'
      confidence = 0.7
    }

    return { role, confidence, inferredFrom: 'static-analysis' }
  }

  /**
   * Infer the composition role from pattern context.
   */
  private inferCompositionRole(
    transitions: TransitionObservation[],
    window: TimelineWindow,
    vlm: FrameAnalysis
  ): Record<string, unknown> {
    const isEarly = window.timeRangeS[0] < 4 // First 4 seconds = hero/loading
    const isScrollTriggered = window.scroll && window.scroll.velocity > 0
    const hasIntersection = window.activeAnimations.some((a) => a.type === 'intersection_fire')
    const elements = transitions.map((t) => (t.element || '').toLowerCase())
    const hasNav = elements.some((e) => e.includes('nav') || e.includes('menu') || e.includes('header'))
    const hasHero = elements.some((e) => e.includes('hero') || e.includes('banner') || e.includes('splash'))
    const hasCTA = elements.some((e) => e.includes('button') || e.includes('cta') || e.includes('action'))

    let role = 'delight' // default: decorative/experiential animation
    let confidence = 0.5

    if (hasNav) {
      role = 'navigation'
      confidence = 0.8
    } else if (hasHero || (isEarly && !isScrollTriggered)) {
      role = 'hero'
      confidence = isEarly ? 0.7 : 0.5
    } else if (hasCTA) {
      role = 'call-to-action'
      confidence = 0.7
    } else if (hasIntersection || isScrollTriggered) {
      role = 'scroll-reveal'
      confidence = 0.8
    } else if (window.cursor) {
      role = 'interaction-feedback'
      confidence = 0.6
    }

    return { role, confidence, inferredFrom: isEarly ? 'timing' : isScrollTriggered ? 'scroll' : 'element-context' }
  }

  /**
   * Build implementation map from detected techniques.
   */
  private buildImplementationMap(
    transitions: TransitionObservation[],
    vlm: FrameAnalysis
  ): Record<string, unknown> {
    const techniques: Record<string, unknown>[] = []

    for (const t of transitions) {
      const entry: Record<string, unknown> = {
        property: t.property,
        engine: t.engine || 'unknown',
      }
      if (t.progressPercent !== undefined) entry.progressAtCapture = t.progressPercent
      techniques.push(entry)
    }

    const devtools = vlm.devtoolsDetectedInFrame
      ? (vlm.patternFactual as any).devtoolsTechniqueAnalysis
      : null

    return {
      detectedTechniques: techniques,
      devtoolsAnalysis: devtools || null,
      animationEngine: devtools?.animationEngine || this.inferEngine(transitions),
      triggerMechanism: devtools?.trigger || this.inferTrigger(transitions),
      performanceTier: devtools?.performanceTier || this.inferPerformanceTier(transitions),
    }
  }

  private inferEngine(transitions: TransitionObservation[]): string {
    const engines = transitions.map((t) => (t.engine || '').toLowerCase()).filter(Boolean)
    if (engines.length === 0) return 'unknown'
    // Most common engine
    const counts = new Map<string, number>()
    for (const e of engines) counts.set(e, (counts.get(e) || 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }

  private inferTrigger(transitions: TransitionObservation[]): string {
    // Check for common trigger patterns in element/property names
    for (const t of transitions) {
      const elem = ((t as any).element || '').toLowerCase()
      if (elem.includes('hover') || elem.includes(':hover')) return 'hover'
      if (elem.includes('scroll') || elem.includes('parallax')) return 'scroll'
      if (elem.includes('click') || elem.includes('active')) return 'click'
    }
    return 'unknown'
  }

  private inferPerformanceTier(transitions: TransitionObservation[]): string {
    const props = transitions.map((t) => (t.property || '').toLowerCase())
    const compositorOnly = props.every(
      (p) => p.includes('transform') || p.includes('opacity')
    )
    if (compositorOnly) return 'compositor-only'
    if (props.some((p) => p.includes('width') || p.includes('height') || p.includes('top') || p.includes('left'))) {
      return 'layout-thrashing'
    }
    return 'main-thread'
  }

  /**
   * Extract quality markers from performance data + vocabulary profile.
   */
  private extractQualityMarkers(
    window: TimelineWindow,
    vlm: FrameAnalysis
  ): Record<string, unknown> {
    const perf = window.performance
    const vocab = vlm.vocabularyProfile

    return {
      fps: perf.fps,
      droppedFrames: perf.droppedFrames,
      longTaskMs: perf.longTaskMs,
      performanceGrade: perf.fps >= 55 && perf.droppedFrames <= 2 ? 'smooth'
        : perf.fps >= 30 ? 'acceptable'
        : 'janky',
      slopScore: vocab?.slopScore ?? null,
      antiPatternCount: vocab?.antiPatternFlags?.length ?? 0,
      motionSophistication: vlm.styleFactual?.motionStyle?.sophisticationScore ?? null,
      motionPlayfulness: vlm.styleFactual?.motionStyle?.playfulnessScore ?? null,
    }
  }

  private compileStyles(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignmentMap: Map<string, AlignmentRecord>
  ): StyleCatalogEntry[] {
    const entries: StyleCatalogEntry[] = []

    for (const window of windows) {
      const vlm = vlmResults.get(window.windowId)
      if (!vlm?.styleFactual) continue

      const alignment = alignmentMap.get(window.windowId)

      entries.push({
        windowId: window.windowId,
        styleFactual: vlm.styleFactual,
        stylePoetic: vlm.stylePoetic,
        perceptualProfile: vlm.perceptualProfile,
        vocabularyProfile: vlm.vocabularyProfile,
        humanNarration: alignment?.human.narration,
        alignmentNote: alignment?.alignment.styleNote,
        sourceModality: this.computeStyleModality(vlm),
      })
    }

    return entries
  }

  private compileQuality(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignmentMap: Map<string, AlignmentRecord>
  ): QualityCatalogEntry[] {
    // Collect all style entries for cohesion assessment
    const allStyles: StyleFactual[] = []
    for (const w of windows) {
      const vlm = vlmResults.get(w.windowId)
      if (vlm?.styleFactual) allStyles.push(vlm.styleFactual)
    }

    const entries = windows.map((window) => {
      const qualityNarration = window.narration?.mode === 'comparison'
        ? window.narration.text
        : undefined
      const vlm = vlmResults.get(window.windowId)
      const alignment = alignmentMap.get(window.windowId)
      const slopScore = vlm?.vocabularyProfile?.slopScore ?? null

      // Compute quality tier
      // Cap at Bronze if the style's primaryMovement was inferred (not VLM-confirmed)
      const hasInferredMovement = (vlm?.styleFactual as any)?._inferredMovement === true
      let qualityTier = this.computeQualityTier(
        alignment,
        slopScore ?? 1,
        !!window.narration?.text
      )
      if (hasInferredMovement && qualityTier !== 'bronze') {
        qualityTier = 'bronze'
      }

      return {
        windowId: window.windowId,
        performanceData: window.performance,
        humanQualityJudgment: qualityNarration,
        cohesionAssessment: vlm?.styleFactual
          ? this.assessCohesion(vlm.styleFactual, allStyles)
          : undefined,
        slopScore: slopScore ?? undefined,
        qualityTier,
      }
    })

    // Log tier distribution
    const gold = entries.filter((e) => e.qualityTier === 'gold').length
    const silver = entries.filter((e) => e.qualityTier === 'silver').length
    const bronze = entries.filter((e) => e.qualityTier === 'bronze').length
    log.info(`Quality tiers: ${gold} gold, ${silver} silver, ${bronze} bronze`)

    // Log slop score distribution
    const scores = entries.filter((e) => e.slopScore != null).map((e) => e.slopScore!)
    if (scores.length > 0) {
      const unique = new Set(scores)
      if (unique.size === 1) {
        log.info(`Slop score: all ${scores.length} entries at ${scores[0]} (stable-page consistent)`)
      } else {
        log.info(
          `Slop score distribution: min=${Math.min(...scores).toFixed(2)}, max=${Math.max(...scores).toFixed(2)}, ` +
          `mean=${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)}, unique=${unique.size}`
        )
      }
    }

    return entries
  }

  /**
   * Compute quality tier from alignment, slop score, and narration presence.
   */
  private computeQualityTier(
    alignment: AlignmentRecord | undefined,
    slopScore: number,
    hasNarration: boolean
  ): 'gold' | 'silver' | 'bronze' {
    const fullAlignment = alignment?.alignment.styleMatch === 'full'
    const partialAlignment = alignment?.alignment.styleMatch === 'partial'

    if (fullAlignment && slopScore < 0.2 && hasNarration) return 'gold'
    if ((fullAlignment || partialAlignment || !hasNarration) && slopScore < 0.5) return 'silver'
    return 'bronze'
  }

  /**
   * Assess pattern-to-style cohesion by comparing this window's style
   * to the session's dominant style direction.
   */
  private assessCohesion(
    windowStyle: StyleFactual,
    allStyles: StyleFactual[]
  ): string | undefined {
    if (allStyles.length < 2) return undefined

    // Find dominant movement across session
    const movementCounts = new Map<string, number>()
    for (const s of allStyles) {
      const m = (s.primaryMovement || 'unknown').toLowerCase()
      movementCounts.set(m, (movementCounts.get(m) || 0) + 1)
    }
    const dominant = [...movementCounts.entries()].sort((a, b) => b[1] - a[1])[0]
    if (!dominant) return undefined
    const dominantMovement = dominant[0]
    const dominantRatio = dominant[1] / allStyles.length

    const thisMovement = (windowStyle.primaryMovement || 'unknown').toLowerCase()

    if (thisMovement === dominantMovement) {
      return dominantRatio >= 0.8
        ? 'consistent — matches session dominant style'
        : 'aligned — matches majority style direction'
    }

    // Check if it's a known secondary influence
    const isSecondary = allStyles.some((s) =>
      (s.secondaryInfluences || []).some((i) => (i || '').toLowerCase() === thisMovement)
    )
    if (isSecondary) {
      return `secondary variation — ${thisMovement} vs dominant ${dominantMovement}`
    }

    return `divergent — ${thisMovement} departs from session dominant ${dominantMovement}`
  }

  private compileEvents(windows: TimelineWindow[]): EventCatalogEntry[] {
    return windows.map((window) => {
      const cursorAssociations = window.cursor
        ? [{ position: window.cursor, timeRange: window.timeRangeS }]
        : []

      const scrollCorrelations = window.scroll
        ? window.activeAnimations.map((anim) => ({
            scrollState: window.scroll,
            animation: anim,
            timeRange: window.timeRangeS,
          }))
        : []

      return {
        windowId: window.windowId,
        cursorElementAssociations: cursorAssociations,
        scrollAnimationCorrelations: scrollCorrelations,
        interactionResponseTimings: [],
        networkLoadingPatterns: window.network.map((n) => ({
          ...n,
          timeRange: window.timeRangeS,
        })),
      }
    })
  }

  saveCatalogs(catalogs: SessionCatalogs, outputDir: string): void {
    const catalogDir = path.join(outputDir, 'catalogs')
    fs.mkdirSync(catalogDir, { recursive: true })

    fs.writeFileSync(
      path.join(catalogDir, 'patterns.json'),
      JSON.stringify(catalogs.patterns, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'styles.json'),
      JSON.stringify(catalogs.styles, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'quality.json'),
      JSON.stringify(catalogs.quality, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'events.json'),
      JSON.stringify(catalogs.events, null, 2)
    )

    log.info(
      `Catalogs saved: ${catalogs.patterns.length} patterns, ${catalogs.styles.length} styles, ${catalogs.quality.length} quality, ${catalogs.events.length} events`
    )
  }
}
