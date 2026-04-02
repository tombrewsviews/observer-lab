// src/enrichment/implementationEngine.ts
//
// For each detected pattern, generates reasoned implementation paths
// with tradeoffs, grounded in knowledge base framework documentation.

import { createLogger } from '../util/logger.js'
import type { KnowledgeRetriever } from '../knowledgeBase/retriever.js'
import type { ImplementationLayer } from './types.js'

const log = createLogger('implementation-engine')

interface WindowInput {
  windowId: string
  patternFactual: {
    activeTransitions?: Array<{
      element: string
      property: string
      engine: string
      [key: string]: unknown
    }>
    [key: string]: unknown
  }
  styleFactual: {
    primaryMovement: string
    motionStyle?: {
      character: string
      easingPreference: string
      sophisticationScore: number
      [key: string]: unknown
    }
    [key: string]: unknown
  }
  devtoolsDetectedInFrame?: boolean
  techniqueAnalysis?: Record<string, unknown>
}

/**
 * Known framework mapping — maps engine names to framework + technique pairs.
 */
const FRAMEWORK_MAP: Record<string, { framework: string; technique: string }> = {
  'css transition': { framework: 'CSS', technique: 'CSS Transitions' },
  'css @keyframes': { framework: 'CSS', technique: 'CSS @keyframes Animations' },
  'web animations api': { framework: 'Web Animations API', technique: 'WAAPI' },
  'requestanimationframe': { framework: 'Vanilla JS', technique: 'requestAnimationFrame' },
  'gsap': { framework: 'GSAP', technique: 'GSAP ScrollTrigger / Timeline' },
  'framer motion': { framework: 'Framer Motion', technique: 'React Motion' },
  'anime.js': { framework: 'anime.js', technique: 'Lightweight JS animation' },
  'motion one': { framework: 'Motion One', technique: 'WAAPI wrapper' },
  'lottie': { framework: 'Lottie', technique: 'After Effects → JSON animation' },
  'three.js': { framework: 'Three.js', technique: 'WebGL 3D animation' },
}

/**
 * Alternative approach templates by aesthetic context.
 */
const ALTERNATIVES: Record<string, Array<{ framework: string; technique: string; tradeoff: string; bestFor: string }>> = {
  'restraint': [
    { framework: 'CSS', technique: 'CSS Transitions', tradeoff: 'Minimal control but zero dependencies', bestFor: 'Simple fades, slides, opacity changes' },
    { framework: 'Web Animations API', technique: 'WAAPI', tradeoff: 'Native browser API, good performance, limited orchestration', bestFor: 'Single-element animations with precise timing' },
  ],
  'playful': [
    { framework: 'GSAP', technique: 'GSAP with spring physics', tradeoff: 'Heavyweight dependency but unmatched easing control', bestFor: 'Complex sequences, physics-based motion' },
    { framework: 'Framer Motion', technique: 'React layout animations', tradeoff: 'React-only, adds bundle size', bestFor: 'React apps with layout animations and gestures' },
  ],
  'performance': [
    { framework: 'CSS', technique: 'compositor-only properties (transform, opacity)', tradeoff: 'Limited to GPU properties but 60fps guaranteed', bestFor: 'Performance-critical animations' },
    { framework: 'Motion One', technique: 'WAAPI with automatic fallback', tradeoff: 'Small bundle, modern API', bestFor: 'Progressive enhancement' },
  ],
}

export class ImplementationEngine {
  private retriever: KnowledgeRetriever

  constructor(retriever: KnowledgeRetriever) {
    this.retriever = retriever
  }

  /**
   * Generate implementation reasoning for all windows in a session.
   */
  async enrichSession(windows: WindowInput[]): Promise<ImplementationLayer[]> {
    const results: ImplementationLayer[] = []

    for (const window of windows) {
      try {
        const impl = await this.enrichWindow(window)
        if (impl) results.push(impl)
      } catch (err) {
        log.error(`Implementation enrichment failed for ${window.windowId}: ${err}`)
      }
    }

    log.info(`Generated ${results.length} implementation layers`)
    return results
  }

  private async enrichWindow(window: WindowInput): Promise<ImplementationLayer | null> {
    const transitions = window.patternFactual.activeTransitions
    if (!transitions || transitions.length === 0) return null

    // Detect the approach used
    const detectedApproach = this.detectApproach(window)

    // Generate alternatives based on aesthetic context
    const alternativeApproaches = this.generateAlternatives(window, detectedApproach)

    // Recommend best approach
    const recommendedApproach = this.recommend(window, detectedApproach, alternativeApproaches)

    return {
      windowId: window.windowId,
      detectedApproach,
      alternativeApproaches,
      recommendedApproach,
    }
  }

  private detectApproach(window: WindowInput): ImplementationLayer['detectedApproach'] {
    const transitions = window.patternFactual.activeTransitions || []
    const technique = window.techniqueAnalysis

    // Use devtools-detected technique if available
    if (technique) {
      const engine = String(technique['animationEngine'] || '').toLowerCase()
      const mapped = FRAMEWORK_MAP[engine]
      if (mapped) {
        return {
          framework: mapped.framework,
          technique: mapped.technique,
          evidence: `DevTools code inspection detected ${engine}`,
        }
      }
    }

    // Infer from transition properties
    const engines = transitions.map((t) => (t.engine || '').toLowerCase()).filter(Boolean)
    const primaryEngine = this.mostCommon(engines)

    if (primaryEngine) {
      const mapped = FRAMEWORK_MAP[primaryEngine]
      if (mapped) {
        return {
          framework: mapped.framework,
          technique: mapped.technique,
          evidence: `VLM detected engine: ${primaryEngine} across ${transitions.length} transitions`,
        }
      }
    }

    // Fallback: infer from properties
    const props = transitions.map((t) => t.property.toLowerCase())
    const isCompositorOnly = props.every((p) => p.includes('transform') || p.includes('opacity'))

    return {
      framework: isCompositorOnly ? 'CSS' : 'Unknown',
      technique: isCompositorOnly ? 'CSS Transitions (compositor-only)' : 'Unknown animation technique',
      evidence: `Inferred from animated properties: ${[...new Set(props)].join(', ')}`,
    }
  }

  private generateAlternatives(
    window: WindowInput,
    detected: ImplementationLayer['detectedApproach']
  ): ImplementationLayer['alternativeApproaches'] {
    const movement = window.styleFactual.primaryMovement.toLowerCase()
    const motion = window.styleFactual.motionStyle

    // Determine aesthetic context
    let context = 'performance'
    if (motion) {
      if (motion.sophisticationScore >= 7) context = 'restraint'
      else if (motion.character.toLowerCase().includes('playful')) context = 'playful'
    }
    if (movement.includes('brutali') || movement.includes('minimal') || movement.includes('swiss')) {
      context = 'restraint'
    }
    if (movement.includes('maximal') || movement.includes('playful')) {
      context = 'playful'
    }

    const alternatives = ALTERNATIVES[context] || ALTERNATIVES['performance']

    return alternatives
      .filter((a) => a.framework !== detected.framework)
      .map((a) => ({
        framework: a.framework,
        technique: a.technique,
        tradeoff: a.tradeoff,
        aestheticFit: `${a.bestFor}. ${context === 'restraint' ? 'Matches restraint vocabulary.' : context === 'playful' ? 'Supports expressive motion.' : 'Optimized for performance.'}`,
      }))
  }

  private recommend(
    window: WindowInput,
    detected: ImplementationLayer['detectedApproach'],
    alternatives: ImplementationLayer['alternativeApproaches']
  ): ImplementationLayer['recommendedApproach'] {
    const motion = window.styleFactual.motionStyle
    const movement = window.styleFactual.primaryMovement.toLowerCase()

    // If detected approach is CSS and aesthetic is restrained, it's likely the right choice
    if (
      detected.framework === 'CSS' &&
      (movement.includes('swiss') || movement.includes('minimal') || movement.includes('flat'))
    ) {
      return {
        framework: 'CSS',
        rationale: `CSS transitions align with ${window.styleFactual.primaryMovement} restraint vocabulary — zero dependencies, compositor-only performance, and the simplicity itself expresses the design philosophy.`,
      }
    }

    // If GSAP detected in a playful context, recommend it
    if (detected.framework === 'GSAP' && motion && motion.sophisticationScore < 6) {
      return {
        framework: 'GSAP',
        rationale: `GSAP provides the orchestration control needed for this site's motion character (${motion.character}). The dependency weight is justified by the animation complexity.`,
      }
    }

    // Default: recommend the detected approach with reasoning
    return {
      framework: detected.framework,
      rationale: `Detected approach (${detected.technique}) appears appropriate for the observed aesthetic. ${alternatives.length > 0 ? `Alternative: ${alternatives[0].framework} (${alternatives[0].tradeoff}).` : ''}`,
    }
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
}
