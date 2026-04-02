# Pipeline Optimization + Training Data Compiler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the observation pipeline so Style nodes ingest into KuzuDB, then build a Training Data Compiler that produces SFT/DPO/contrastive datasets for VLM LoRA fine-tuning.

**Architecture:** Two-phase system. Phase 1 fixes the existing per-session observation pipeline (schema normalization, modality tagging, implementation reasoning). Phase 2 adds a new cross-session Training Data Compiler that reads from KuzuDB, clusters observations, resolves patterns against a taxonomy, and exports training records.

**Tech Stack:** TypeScript, Electron, electron-log, existing VLM analyzer (MLX-VLM Python server), KuzuDB graph database

---

## File Structure

### Phase 1 — Pipeline Fixes (modify existing + 1 new file)

| File | Action | Responsibility |
|------|--------|---------------|
| `src/main/schemaNormalizer.ts` | **Create** | Normalizes raw VLM JSON to match TypeScript interfaces, fills defaults for optional fields |
| `src/main/types.ts` | **Modify** | Add `SourceModality` type, add optional fields to `StyleFactual.motionStyle`, add `sourceModality` and `implementationReasoning` to catalog entry types |
| `src/main/vlmAnalyzer.ts` | **Modify** | Call `normalizeStyleFactual()` after parsing VLM output |
| `src/main/catalogCompiler.ts` | **Modify** | Compute `sourceModality` per entry, call implementation reasoning for patterns |
| `src/main/pipelineRunner.ts` | **Modify** | Pass VLM analyzer to catalog compiler for implementation reasoning calls |

### Phase 2 — Training Data Compiler (all new files)

| File | Action | Responsibility |
|------|--------|---------------|
| `src/training/types.ts` | **Create** | All training-specific type definitions (TaxonomyPattern, TrainingRecord, VisualCluster, ContrastiveSet, export formats) |
| `src/training/taxonomy/seed/animation-patterns.json` | **Create** | ~40 canonical animation patterns with signatures and open-source implementations |
| `src/training/taxonomy/seed/interaction-patterns.json` | **Create** | ~30 interaction patterns |
| `src/training/taxonomy/seed/layout-patterns.json` | **Create** | ~30 layout patterns |
| `src/training/taxonomy/index.ts` | **Create** | Loads seed + learned patterns, provides `matchPattern()` scoring |
| `src/training/clustering.ts` | **Create** | Cross-session visual clustering + behavioral variation analysis |
| `src/training/taxonomyResolver.ts` | **Create** | Classifies observations against taxonomy, manages unclassified pool |
| `src/training/recordAssembler.ts` | **Create** | Builds TrainingRecord from graph data + clusters + classifications |
| `src/training/exporter.ts` | **Create** | Serializes to SFT/DPO/contrastive triplet formats |
| `src/training/index.ts` | **Create** | Compiler entry point, orchestrates all steps |

---

## Task 1: Schema Normalizer

**Files:**
- Create: `src/main/schemaNormalizer.ts`

- [ ] **Step 1: Create the normalizer module**

```typescript
// src/main/schemaNormalizer.ts
import { StyleFactual, PatternFactual } from './types'

/**
 * Normalizes raw VLM JSON output to match TypeScript interfaces.
 * Fills sensible defaults for fields the VLM sometimes omits.
 * Called after JSON parse, before FrameAnalysis construction.
 */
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
  return {
    elementsPresent: Array.isArray(raw.elementsPresent) ? raw.elementsPresent : [],
    elementsAbsent: Array.isArray(raw.elementsAbsent) ? raw.elementsAbsent : [],
    activeTransitions: Array.isArray(raw.activeTransitions) ? raw.activeTransitions : [],
    colorState: raw.colorState || {},
    cursor: raw.cursor || {},
    deltaFromPreviousFrame: Array.isArray(raw.deltaFromPreviousFrame) ? raw.deltaFromPreviousFrame : [],
    grouping: raw.grouping || undefined,
    framing: raw.framing || undefined,
    devtoolsDetectedInFrame: raw.devtoolsDetectedInFrame || false,
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/main/schemaNormalizer.ts
git commit -m "feat: add schema normalizer for VLM output"
```

---

## Task 2: Wire Normalizer into VLM Analyzer

**Files:**
- Modify: `src/main/vlmAnalyzer.ts:6,292-302`

- [ ] **Step 1: Add import**

At `src/main/vlmAnalyzer.ts:8`, after the `enrichFrameAnalysis` import, add:

```typescript
import { normalizeStyleFactual, normalizePatternFactual } from './schemaNormalizer'
```

- [ ] **Step 2: Use normalizer in FrameAnalysis construction**

Replace the FrameAnalysis construction block at `src/main/vlmAnalyzer.ts:292-302`:

```typescript
    // OLD:
    const analysis: FrameAnalysis = {
      frameId,
      patternFactual: parsed.pattern?.factual || parsed.factual || {},
      patternPoetic: parsed.pattern?.poetic || parsed.poetic || {},
      styleFactual: parsed.style?.factual || {},
      stylePoetic: parsed.style?.poetic || {},
      devtoolsDetectedInFrame:
        patternFactual.devtoolsDetectedInFrame || false,
      processingTimeMs: Date.now() - startTime,
      perceptualProfile: this.normalizePerceptualProfile(parsed.style?.factual?.perceptualProfile),
    }
```

Replace with:

```typescript
    const analysis: FrameAnalysis = {
      frameId,
      patternFactual: normalizePatternFactual(parsed.pattern?.factual || parsed.factual || {}),
      patternPoetic: parsed.pattern?.poetic || parsed.poetic || {},
      styleFactual: normalizeStyleFactual(parsed.style?.factual || {}),
      stylePoetic: parsed.style?.poetic || {},
      devtoolsDetectedInFrame:
        patternFactual.devtoolsDetectedInFrame || false,
      processingTimeMs: Date.now() - startTime,
      perceptualProfile: this.normalizePerceptualProfile(parsed.style?.factual?.perceptualProfile),
    }
```

- [ ] **Step 3: Commit**

```bash
git add src/main/vlmAnalyzer.ts
git commit -m "feat: wire schema normalizer into VLM analyzer output"
```

---

## Task 3: Add SourceModality Type and Update Catalog Entry Types

**Files:**
- Modify: `src/main/types.ts:307-328`

- [ ] **Step 1: Add SourceModality type**

After line 305 in `src/main/types.ts` (after the `AlignmentRecord` closing brace), before the `// ─── Catalog Types ───` comment, add:

```typescript
// ─── Modality Types ───

export type SourceModality = 'visual_only' | 'temporal_only' | 'interaction_only' | 'hybrid'
```

- [ ] **Step 2: Add fields to PatternCatalogEntry**

Replace the `PatternCatalogEntry` interface at `src/main/types.ts:309-318`:

```typescript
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
```

- [ ] **Step 3: Add sourceModality to StyleCatalogEntry**

Replace the `StyleCatalogEntry` interface at `src/main/types.ts:320-328`:

```typescript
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
```

- [ ] **Step 4: Commit**

```bash
git add src/main/types.ts
git commit -m "feat: add SourceModality type and extend catalog entry interfaces"
```

---

## Task 4: Add Source Modality Computation and Implementation Reasoning to Catalog Compiler

**Files:**
- Modify: `src/main/catalogCompiler.ts:1-17,58-76,279-287`

- [ ] **Step 1: Update imports and add VLM analyzer dependency**

Replace imports at `src/main/catalogCompiler.ts:1-17`:

```typescript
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
```

- [ ] **Step 2: Add VLM analyzer to compile method and private field**

Replace the class declaration and compile method at `src/main/catalogCompiler.ts:19-33`:

```typescript
export class CatalogCompiler {
  private vlmAnalyzer: { analyzeTextOnly(prompt: string): Promise<string> } | null = null

  setVlmAnalyzer(analyzer: { analyzeTextOnly(prompt: string): Promise<string> }): void {
    this.vlmAnalyzer = analyzer
  }

  async compile(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: AlignmentRecord[]
  ): Promise<SessionCatalogs> {
    const alignmentMap = new Map(alignments.map((a) => [a.windowId, a]))

    const patterns = await this.compilePatterns(windows, vlmResults)
    return {
      patterns,
      styles: this.compileStyles(windows, vlmResults, alignmentMap),
      quality: this.compileQuality(windows, vlmResults),
      events: this.compileEvents(windows),
    }
  }
```

- [ ] **Step 3: Add sourceModality computation helper**

After the `compile()` method, before `compilePatterns()`, add:

```typescript
  /**
   * Determines the primary source modality for a pattern entry.
   * - If it has active transitions with easing/duration → temporal_only
   * - If it has cursor/scroll interaction data → interaction_only
   * - If it has both temporal and interaction → hybrid
   * - Otherwise → visual_only
   */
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

  /**
   * Determines source modality for style entries.
   * Style data with motion profiles → hybrid (visual + temporal).
   * Pure visual style → visual_only.
   */
  private computeStyleModality(vlm: FrameAnalysis): SourceModality {
    const hasMotion = vlm.styleFactual?.motionStyle &&
      vlm.styleFactual.motionStyle.overallPace !== 'none' &&
      vlm.styleFactual.motionStyle.animationDensity !== 'none'
    return hasMotion ? 'hybrid' : 'visual_only'
  }
```

- [ ] **Step 4: Update compilePatterns to be async with modality and reasoning**

Replace `compilePatterns` method signature and the `entries.push()` block at `src/main/catalogCompiler.ts:35-80`:

```typescript
  private async compilePatterns(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): Promise<PatternCatalogEntry[]> {
    const entries: PatternCatalogEntry[] = []

    for (const window of windows) {
      const vlm = vlmResults.get(window.windowId)
      if (!vlm) continue

      // Only create pattern entries for windows with active transitions
      if (
        !vlm.patternFactual.activeTransitions ||
        vlm.patternFactual.activeTransitions.length === 0
      ) {
        continue
      }

      const patternId = `pattern_${window.windowId}`
      const transitions = vlm.patternFactual.activeTransitions
      const grouping = vlm.patternFactual.grouping
      const framing = vlm.patternFactual.framing

      // Compute implementation reasoning if VLM analyzer is available
      let implementationReasoning: PatternCatalogEntry['implementationReasoning']
      if (this.vlmAnalyzer) {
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
          implementationReasoning = JSON.parse(result)
        } catch (err) {
          log.warn(`Implementation reasoning failed for ${patternId}:`, err)
        }
      }

      entries.push({
        patternId,
        classification: this.classifyPattern(transitions, grouping, framing, window),
        behavior: {
          ...(vlm.patternFactual as unknown as Record<string, unknown>),
          grouping,
          framing,
        },
        compositionRole: this.inferCompositionRole(transitions, window, vlm),
        implementationMap: this.buildImplementationMap(transitions, vlm),
        qualityMarkers: this.extractQualityMarkers(window, vlm),
        techniqueAnalysis: vlm.devtoolsDetectedInFrame
          ? (vlm.patternFactual as any).devtoolsTechniqueAnalysis || {}
          : {},
        sourceObservation: {
          observationDate: new Date().toISOString().split('T')[0],
          note: 'Automated observation via VLM pipeline',
        },
        sourceModality: this.computePatternModality(vlm, window),
        implementationReasoning,
      })
    }

    return entries
  }
```

- [ ] **Step 5: Update compileStyles to add sourceModality**

Replace the `entries.push()` block inside `compileStyles` at `src/main/catalogCompiler.ts:279-287`:

```typescript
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
```

- [ ] **Step 6: Commit**

```bash
git add src/main/catalogCompiler.ts
git commit -m "feat: add source modality tagging and implementation reasoning to catalog compiler"
```

---

## Task 5: Update Pipeline Runner for Async Compile and VLM Analyzer Passthrough

**Files:**
- Modify: `src/main/pipelineRunner.ts:300-324`

- [ ] **Step 1: Update runStep5 to pass VLM analyzer and await compile**

Replace `runStep5` at `src/main/pipelineRunner.ts:300-324`:

```typescript
  private async runStep5(
    sessionPath: string,
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: import('./types').AlignmentRecord[],
    vlmAnalyzer?: import('./vlmAnalyzer').default
  ): Promise<void> {
    if (this.isStepComplete(sessionPath, 5)) {
      this.status.stepProgress.step5 = 'complete'
      return
    }

    this.status.currentStep = 5
    this.status.stepProgress.step5 = 'running'
    this.emitStatus()

    const compiler = new CatalogCompiler()
    if (vlmAnalyzer) {
      compiler.setVlmAnalyzer(vlmAnalyzer)
    }
    const catalogs = await compiler.compile(windows, vlmResults, alignments)
    compiler.saveCatalogs(catalogs, sessionPath)

    // Write session metadata for engine consumption
    this.writeSessionMetadata(sessionPath, windows, catalogs, alignments)

    this.status.stepProgress.step5 = 'complete'
    this.emitStatus()
  }
```

- [ ] **Step 2: Update the call site in run() to pass vlmAnalyzer**

Find where `runStep5` is called in the `run()` method and add the `vlmAnalyzer` argument. The call should look like:

```typescript
    await this.runStep5(sessionPath, windows, vlmResults, alignments, this.vlmAnalyzer)
```

Where `this.vlmAnalyzer` is the VlmAnalyzer instance created in step 3. You'll need to store it as a class field when it's created in `runStep3`.

- [ ] **Step 3: Commit**

```bash
git add src/main/pipelineRunner.ts
git commit -m "feat: pass VLM analyzer to catalog compiler for implementation reasoning"
```

---

## Task 6: Training Data Types

**Files:**
- Create: `src/training/types.ts`

- [ ] **Step 1: Create training type definitions**

```typescript
// src/training/types.ts
import {
  StyleFactual,
  PatternFactual,
  SourceModality,
  VocabularyProfile,
  PerceptualProfile,
  AntiPatternFlag,
} from '../main/types'

// ─── Taxonomy Types ───

export interface TaxonomyPattern {
  patternId: string
  name: string
  category: 'animation' | 'interaction' | 'layout'
  subcategory: string
  signatures: {
    requiredTraits: string[]
    optionalTraits: string[]
    excludingTraits: string[]
  }
  openSourceImplementations: {
    library: string
    technique: string
    codeTemplate: string
  }[]
  variations: {
    name: string
    differentiator: string
  }[]
}

export interface PatternMatch {
  taxonomyPatternId: string
  confidence: number
  matchedTraits: string[]
  missingTraits: string[]
  variationId?: string
  status: 'classified' | 'tentative' | 'unclassified'
}

// ─── Clustering Types ───

export interface FeatureVector {
  observationId: string
  sessionId: string
  windowId: string
  screenshotPath: string
  // Visual features (normalized 0-1 or categorical encoded)
  visual: {
    gridType: string
    symmetry: string
    density: string
    whitespaceRatio: string
    temperature: string
    saturation: string
    paletteType: string
    contrastLevel: string
    hierarchyStrength: string
    weightUsage: string
  }
  // Behavioral features
  behavioral: {
    animationType: string
    easingPreference: string
    motionCharacter: string
    triggerMechanism: string
    animationDensity: string
    overallPace: string
  }
}

export interface VisualCluster {
  clusterId: string
  label: string
  memberIds: string[]
  centroid: FeatureVector['visual']
  size: number
}

export interface ContrastiveSet {
  clusterId: string
  visualCluster: VisualCluster
  behavioralVariations: {
    axis: string
    groups: {
      label: string
      memberIds: string[]
    }[]
  }[]
}

// ─── Training Record Types ───

export interface TrainingRecord {
  recordId: string
  input: {
    referenceScreenshot: string
    structuredObservation: {
      styleProfile: StyleFactual
      motionProfile: {
        overallPace: string
        character: string
        easingPreference: string
        animationDensity: string
        playfulnessScore: number
        sophisticationScore: number
        recommendedDurationRangeMs: [number, number]
        recommendedEasing: string
      }
      interactionProfile: {
        triggerMechanism: string
        cursorBehavior: string
        scrollBehavior: string
      }
      patternClassification: PatternMatch
      qualitySignals: {
        slopScore: number
        antiPatterns: string[]
        aestheticDirection: string
        intentionality: string
      }
    }
    contrastiveContext?: {
      clusterId: string
      otherObservationsInCluster: string[]
      behavioralAxisOfVariation: string
    }
  }
  output: {
    patternImplementation: {
      taxonomyPatternId: string
      library: string
      technique: string
      codeTemplate: string
    }
    adaptationNotes: string
    sourceModalityBreakdown: {
      fromScreenshot: string[]
      fromStructuredText: string[]
    }
  }
  meta: {
    sessionId: string
    windowId: string
    sourceModalities: SourceModality[]
    qualityTier: 'gold' | 'silver' | 'bronze'
  }
}

// ─── Export Format Types ───

export interface SftRecord {
  instruction: string
  input: string
  output: string
}

export interface DpoRecord {
  prompt: string
  chosen: string
  rejected: string
}

export interface ContrastiveTriplet {
  anchor: string
  positive: string
  negative: string
}

export type ExportFormat = 'sft' | 'dpo' | 'contrastive'

// ─── Compiler Config ───

export interface CompilerConfig {
  sessionPaths: string[]
  taxonomyDir: string
  outputDir: string
  formats: ExportFormat[]
  clusteringThreshold: number
  classificationThreshold: number
  minClusterSize: number
}
```

- [ ] **Step 2: Commit**

```bash
mkdir -p src/training
git add src/training/types.ts
git commit -m "feat: add training data type definitions"
```

---

## Task 7: Seed Pattern Taxonomy — Animation Patterns

**Files:**
- Create: `src/training/taxonomy/seed/animation-patterns.json`

- [ ] **Step 1: Create animation patterns seed file**

```json
[
  {
    "patternId": "anim:fade-in",
    "name": "Fade In",
    "category": "animation",
    "subcategory": "entrance",
    "signatures": {
      "requiredTraits": ["opacity", "0-to-1", "entrance"],
      "optionalTraits": ["ease-out", "ease-in-out"],
      "excludingTraits": ["scale", "translate", "rotate"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "@keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }",
        "codeTemplate": ".element { animation: fadeIn 0.3s ease-out forwards; }\n@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }"
      },
      {
        "library": "framer-motion",
        "technique": "initial={{ opacity: 0 }} animate={{ opacity: 1 }}",
        "codeTemplate": "<motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} />"
      },
      {
        "library": "gsap",
        "technique": "gsap.from(el, { opacity: 0 })",
        "codeTemplate": "gsap.from(element, { opacity: 0, duration: 0.3, ease: 'power2.out' });"
      }
    ],
    "variations": [
      { "name": "Fade In Up", "differentiator": "Combined with translateY upward" },
      { "name": "Fade In Scale", "differentiator": "Combined with scale from smaller" },
      { "name": "Fade In Blur", "differentiator": "Combined with blur filter removal" }
    ]
  },
  {
    "patternId": "anim:slide-in",
    "name": "Slide In",
    "category": "animation",
    "subcategory": "entrance",
    "signatures": {
      "requiredTraits": ["translate", "entrance", "position-shift"],
      "optionalTraits": ["opacity", "ease-out", "spring"],
      "excludingTraits": ["rotate", "scale-only"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "@keyframes slideIn with transform: translateX/Y",
        "codeTemplate": ".element { animation: slideIn 0.4s ease-out forwards; }\n@keyframes slideIn { from { transform: translateX(-100%); } to { transform: translateX(0); } }"
      },
      {
        "library": "framer-motion",
        "technique": "initial={{ x: -100 }} animate={{ x: 0 }}",
        "codeTemplate": "<motion.div initial={{ x: -100 }} animate={{ x: 0 }} transition={{ type: 'spring', stiffness: 300 }} />"
      },
      {
        "library": "gsap",
        "technique": "gsap.from(el, { x: -100 })",
        "codeTemplate": "gsap.from(element, { x: -100, duration: 0.4, ease: 'power2.out' });"
      }
    ],
    "variations": [
      { "name": "Slide In Left", "differentiator": "Enters from left edge" },
      { "name": "Slide In Right", "differentiator": "Enters from right edge" },
      { "name": "Slide In Up", "differentiator": "Enters from bottom" },
      { "name": "Slide In Down", "differentiator": "Enters from top" }
    ]
  },
  {
    "patternId": "anim:stagger-reveal",
    "name": "Stagger Reveal",
    "category": "animation",
    "subcategory": "entrance",
    "signatures": {
      "requiredTraits": ["stagger", "sequential", "group", "delay-increment"],
      "optionalTraits": ["opacity", "translate", "scale", "spring"],
      "excludingTraits": ["simultaneous", "single-element"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "staggerChildren in transition",
        "codeTemplate": "<motion.ul variants={{ visible: { transition: { staggerChildren: 0.1 } } }} initial=\"hidden\" animate=\"visible\">\n  <motion.li variants={{ hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }} />\n</motion.ul>"
      },
      {
        "library": "gsap",
        "technique": "gsap.from with stagger option",
        "codeTemplate": "gsap.from('.items', { opacity: 0, y: 20, stagger: 0.1, duration: 0.4, ease: 'power2.out' });"
      },
      {
        "library": "css-native",
        "technique": "animation-delay with nth-child",
        "codeTemplate": ".item { animation: fadeInUp 0.4s ease-out forwards; opacity: 0; }\n.item:nth-child(1) { animation-delay: 0s; }\n.item:nth-child(2) { animation-delay: 0.1s; }\n.item:nth-child(3) { animation-delay: 0.2s; }"
      }
    ],
    "variations": [
      { "name": "Stagger Fade Up", "differentiator": "Items fade in while moving upward" },
      { "name": "Stagger Scale", "differentiator": "Items scale in from zero" },
      { "name": "Cascade", "differentiator": "Accelerating stagger delay" }
    ]
  },
  {
    "patternId": "anim:scroll-reveal",
    "name": "Scroll Reveal",
    "category": "animation",
    "subcategory": "scroll-driven",
    "signatures": {
      "requiredTraits": ["scroll-triggered", "intersection-observer", "viewport-entry"],
      "optionalTraits": ["opacity", "translate", "threshold", "once"],
      "excludingTraits": ["hover", "click", "load"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "whileInView prop",
        "codeTemplate": "<motion.div initial={{ opacity: 0, y: 50 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-100px' }} transition={{ duration: 0.6 }} />"
      },
      {
        "library": "gsap",
        "technique": "ScrollTrigger plugin",
        "codeTemplate": "gsap.from(element, { opacity: 0, y: 50, scrollTrigger: { trigger: element, start: 'top 80%', toggleActions: 'play none none none' } });"
      },
      {
        "library": "css-native",
        "technique": "IntersectionObserver + class toggle",
        "codeTemplate": "const observer = new IntersectionObserver((entries) => {\n  entries.forEach(e => e.isIntersecting && e.target.classList.add('visible'));\n}, { threshold: 0.1 });\ndocument.querySelectorAll('.reveal').forEach(el => observer.observe(el));"
      }
    ],
    "variations": [
      { "name": "Scroll Reveal Once", "differentiator": "Triggers only first time element enters viewport" },
      { "name": "Scroll Reveal Repeat", "differentiator": "Reverses when leaving, replays when re-entering" },
      { "name": "Scroll Progress", "differentiator": "Animation progress tied to scroll position" }
    ]
  },
  {
    "patternId": "anim:parallax",
    "name": "Parallax",
    "category": "animation",
    "subcategory": "scroll-driven",
    "signatures": {
      "requiredTraits": ["scroll-linked", "differential-speed", "depth", "translate"],
      "optionalTraits": ["scale", "opacity", "3d-transform"],
      "excludingTraits": ["click", "hover", "stagger"]
    },
    "openSourceImplementations": [
      {
        "library": "gsap",
        "technique": "ScrollTrigger with scrub",
        "codeTemplate": "gsap.to('.bg', { yPercent: -30, scrollTrigger: { trigger: '.section', scrub: true } });\ngsap.to('.fg', { yPercent: -10, scrollTrigger: { trigger: '.section', scrub: true } });"
      },
      {
        "library": "framer-motion",
        "technique": "useScroll + useTransform",
        "codeTemplate": "const { scrollYProgress } = useScroll({ target: ref });\nconst y = useTransform(scrollYProgress, [0, 1], [0, -100]);\n<motion.div style={{ y }} />"
      },
      {
        "library": "css-native",
        "technique": "perspective + translateZ",
        "codeTemplate": ".parallax-container { perspective: 1px; overflow-y: auto; }\n.layer-back { transform: translateZ(-1px) scale(2); }\n.layer-front { transform: translateZ(0); }"
      }
    ],
    "variations": [
      { "name": "Vertical Parallax", "differentiator": "Layers move at different Y speeds" },
      { "name": "Horizontal Parallax", "differentiator": "Layers move at different X speeds" },
      { "name": "Depth Parallax", "differentiator": "Uses 3D perspective for depth" }
    ]
  },
  {
    "patternId": "anim:scale-in",
    "name": "Scale In",
    "category": "animation",
    "subcategory": "entrance",
    "signatures": {
      "requiredTraits": ["scale", "entrance", "size-change"],
      "optionalTraits": ["opacity", "ease-out", "spring", "bounce"],
      "excludingTraits": ["translate-only", "rotate-only"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "@keyframes scaleIn with transform: scale()",
        "codeTemplate": ".element { animation: scaleIn 0.3s ease-out forwards; }\n@keyframes scaleIn { from { transform: scale(0); opacity: 0; } to { transform: scale(1); opacity: 1; } }"
      },
      {
        "library": "framer-motion",
        "technique": "initial={{ scale: 0 }} animate={{ scale: 1 }}",
        "codeTemplate": "<motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }} />"
      },
      {
        "library": "gsap",
        "technique": "gsap.from with scale",
        "codeTemplate": "gsap.from(element, { scale: 0, opacity: 0, duration: 0.3, ease: 'back.out(1.7)' });"
      }
    ],
    "variations": [
      { "name": "Pop In", "differentiator": "Overshoots to >1 then settles (spring/back easing)" },
      { "name": "Grow In", "differentiator": "Linear scale from small to full size" },
      { "name": "Zoom In", "differentiator": "Scales from large (>1) down to normal" }
    ]
  },
  {
    "patternId": "anim:morph",
    "name": "Shape Morph",
    "category": "animation",
    "subcategory": "transition",
    "signatures": {
      "requiredTraits": ["shape-change", "path-interpolation", "svg-or-clip-path"],
      "optionalTraits": ["color-change", "smooth", "ease-in-out"],
      "excludingTraits": ["opacity-only", "translate-only"]
    },
    "openSourceImplementations": [
      {
        "library": "gsap",
        "technique": "MorphSVG plugin",
        "codeTemplate": "gsap.to('#shape1', { morphSVG: '#shape2', duration: 1, ease: 'power2.inOut' });"
      },
      {
        "library": "css-native",
        "technique": "clip-path transition",
        "codeTemplate": ".element { clip-path: circle(0% at 50% 50%); transition: clip-path 0.6s ease-in-out; }\n.element.active { clip-path: circle(100% at 50% 50%); }"
      },
      {
        "library": "framer-motion",
        "technique": "layout animation with borderRadius",
        "codeTemplate": "<motion.div layout style={{ borderRadius: isCircle ? '50%' : '0%' }} transition={{ duration: 0.6 }} />"
      }
    ],
    "variations": [
      { "name": "SVG Path Morph", "differentiator": "Interpolates between SVG path data" },
      { "name": "Clip Path Morph", "differentiator": "Uses CSS clip-path for shape masking" },
      { "name": "Layout Morph", "differentiator": "Animates layout properties (border-radius, dimensions)" }
    ]
  },
  {
    "patternId": "anim:typewriter",
    "name": "Typewriter",
    "category": "animation",
    "subcategory": "text",
    "signatures": {
      "requiredTraits": ["text-reveal", "character-by-character", "sequential"],
      "optionalTraits": ["cursor-blink", "delay", "variable-speed"],
      "excludingTraits": ["fade", "scale", "image"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "steps() animation on width + overflow hidden",
        "codeTemplate": ".typewriter { overflow: hidden; white-space: nowrap; border-right: 2px solid; animation: typing 3.5s steps(40) 1s forwards, blink 0.75s step-end infinite; }\n@keyframes typing { from { width: 0; } to { width: 100%; } }\n@keyframes blink { 50% { border-color: transparent; } }"
      },
      {
        "library": "gsap",
        "technique": "SplitText + stagger",
        "codeTemplate": "const split = new SplitText('.text', { type: 'chars' });\ngsap.from(split.chars, { opacity: 0, stagger: 0.03, duration: 0.01 });"
      },
      {
        "library": "framer-motion",
        "technique": "staggerChildren on split characters",
        "codeTemplate": "const chars = text.split('');\n<motion.span variants={{ visible: { transition: { staggerChildren: 0.03 } } }}>\n  {chars.map(c => <motion.span variants={{ hidden: { opacity: 0 }, visible: { opacity: 1 } }}>{c}</motion.span>)}\n</motion.span>"
      }
    ],
    "variations": [
      { "name": "Typewriter with Cursor", "differentiator": "Blinking cursor follows text reveal" },
      { "name": "Word by Word", "differentiator": "Reveals whole words instead of characters" },
      { "name": "Scramble Reveal", "differentiator": "Characters cycle through random letters before settling" }
    ]
  },
  {
    "patternId": "anim:flip",
    "name": "Flip",
    "category": "animation",
    "subcategory": "transition",
    "signatures": {
      "requiredTraits": ["3d-rotation", "perspective", "backface-hidden"],
      "optionalTraits": ["rotateY", "rotateX", "ease-in-out"],
      "excludingTraits": ["2d-only", "opacity-only"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "transform: rotateY with perspective",
        "codeTemplate": ".card { perspective: 1000px; }\n.card-inner { transition: transform 0.6s; transform-style: preserve-3d; }\n.card:hover .card-inner { transform: rotateY(180deg); }\n.card-front, .card-back { backface-visibility: hidden; }\n.card-back { transform: rotateY(180deg); }"
      },
      {
        "library": "framer-motion",
        "technique": "rotateY with AnimatePresence",
        "codeTemplate": "<motion.div animate={{ rotateY: isFlipped ? 180 : 0 }} transition={{ duration: 0.6 }} style={{ perspective: 1000 }} />"
      },
      {
        "library": "gsap",
        "technique": "gsap.to with rotationY",
        "codeTemplate": "gsap.to(card, { rotationY: 180, duration: 0.6, ease: 'power2.inOut' });"
      }
    ],
    "variations": [
      { "name": "Card Flip", "differentiator": "Two-sided card with front/back content" },
      { "name": "Page Turn", "differentiator": "Flips along one edge like a book page" }
    ]
  },
  {
    "patternId": "anim:spring-bounce",
    "name": "Spring Bounce",
    "category": "animation",
    "subcategory": "easing",
    "signatures": {
      "requiredTraits": ["spring", "overshoot", "settle"],
      "optionalTraits": ["damping", "stiffness", "mass", "velocity"],
      "excludingTraits": ["linear", "step", "cubic-bezier-only"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "type: 'spring' transition",
        "codeTemplate": "<motion.div animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} />"
      },
      {
        "library": "gsap",
        "technique": "elastic ease",
        "codeTemplate": "gsap.to(element, { y: 0, duration: 1, ease: 'elastic.out(1, 0.3)' });"
      },
      {
        "library": "css-native",
        "technique": "cubic-bezier approximation",
        "codeTemplate": ".element { transition: transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1); }"
      }
    ],
    "variations": [
      { "name": "Gentle Spring", "differentiator": "High damping, minimal overshoot" },
      { "name": "Bouncy Spring", "differentiator": "Low damping, multiple oscillations" },
      { "name": "Snappy Spring", "differentiator": "High stiffness, quick settle" }
    ]
  },
  {
    "patternId": "anim:hover-lift",
    "name": "Hover Lift",
    "category": "animation",
    "subcategory": "hover",
    "signatures": {
      "requiredTraits": ["hover-triggered", "translateY", "shadow-increase"],
      "optionalTraits": ["scale", "transition", "ease-out"],
      "excludingTraits": ["click", "scroll", "load"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": ":hover with transform and box-shadow",
        "codeTemplate": ".card { transition: transform 0.2s ease-out, box-shadow 0.2s ease-out; }\n.card:hover { transform: translateY(-4px); box-shadow: 0 12px 24px rgba(0,0,0,0.1); }"
      },
      {
        "library": "framer-motion",
        "technique": "whileHover prop",
        "codeTemplate": "<motion.div whileHover={{ y: -4, boxShadow: '0 12px 24px rgba(0,0,0,0.1)' }} transition={{ duration: 0.2 }} />"
      },
      {
        "library": "gsap",
        "technique": "mouseenter/mouseleave handlers",
        "codeTemplate": "card.addEventListener('mouseenter', () => gsap.to(card, { y: -4, boxShadow: '0 12px 24px rgba(0,0,0,0.1)', duration: 0.2 }));\ncard.addEventListener('mouseleave', () => gsap.to(card, { y: 0, boxShadow: 'none', duration: 0.2 }));"
      }
    ],
    "variations": [
      { "name": "Subtle Lift", "differentiator": "Small translateY (-2px to -4px)" },
      { "name": "Float", "differentiator": "Larger translateY (-8px+) with prominent shadow" }
    ]
  },
  {
    "patternId": "anim:color-shift",
    "name": "Color Shift",
    "category": "animation",
    "subcategory": "transition",
    "signatures": {
      "requiredTraits": ["color-change", "background-color-or-fill", "smooth"],
      "optionalTraits": ["gradient", "hue-rotate", "ease-in-out"],
      "excludingTraits": ["transform", "opacity-only"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "transition on background-color or color",
        "codeTemplate": ".element { transition: background-color 0.3s ease; }\n.element:hover { background-color: var(--accent); }"
      },
      {
        "library": "framer-motion",
        "technique": "animate={{ backgroundColor }}",
        "codeTemplate": "<motion.div animate={{ backgroundColor: isActive ? '#3b82f6' : '#e5e7eb' }} transition={{ duration: 0.3 }} />"
      },
      {
        "library": "gsap",
        "technique": "gsap.to with color properties",
        "codeTemplate": "gsap.to(element, { backgroundColor: '#3b82f6', color: '#ffffff', duration: 0.3 });"
      }
    ],
    "variations": [
      { "name": "Theme Toggle", "differentiator": "Light/dark mode transition" },
      { "name": "Gradient Shift", "differentiator": "Animating gradient stops or direction" },
      { "name": "Hue Rotate", "differentiator": "CSS filter hue-rotate for rainbow effects" }
    ]
  },
  {
    "patternId": "anim:counter",
    "name": "Number Counter",
    "category": "animation",
    "subcategory": "text",
    "signatures": {
      "requiredTraits": ["number-increment", "counting", "text-content-change"],
      "optionalTraits": ["ease-out", "scroll-triggered", "formatted"],
      "excludingTraits": ["opacity-only", "transform-only"]
    },
    "openSourceImplementations": [
      {
        "library": "gsap",
        "technique": "gsap.to with snap and textContent",
        "codeTemplate": "const obj = { val: 0 };\ngsap.to(obj, { val: 1000, duration: 2, ease: 'power2.out', snap: { val: 1 }, onUpdate: () => { el.textContent = obj.val.toLocaleString(); } });"
      },
      {
        "library": "framer-motion",
        "technique": "useMotionValue + useTransform",
        "codeTemplate": "const count = useMotionValue(0);\nconst rounded = useTransform(count, Math.round);\nuseEffect(() => { animate(count, 1000, { duration: 2 }); }, []);\n<motion.span>{rounded}</motion.span>"
      },
      {
        "library": "css-native",
        "technique": "CSS @property counter",
        "codeTemplate": "@property --num { syntax: '<integer>'; initial-value: 0; inherits: false; }\n.counter { transition: --num 2s; counter-reset: num var(--num); }\n.counter::after { content: counter(num); }\n.counter.visible { --num: 1000; }"
      }
    ],
    "variations": [
      { "name": "Count Up", "differentiator": "Increments from 0 to target" },
      { "name": "Count Down", "differentiator": "Decrements from target to 0" }
    ]
  },
  {
    "patternId": "anim:marquee",
    "name": "Marquee / Infinite Scroll",
    "category": "animation",
    "subcategory": "continuous",
    "signatures": {
      "requiredTraits": ["infinite", "linear", "translate", "looping"],
      "optionalTraits": ["horizontal", "vertical", "pausable"],
      "excludingTraits": ["once", "spring", "bounce"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "@keyframes with translateX and infinite",
        "codeTemplate": ".marquee { overflow: hidden; }\n.marquee-inner { display: flex; animation: scroll 20s linear infinite; }\n@keyframes scroll { to { transform: translateX(-50%); } }"
      },
      {
        "library": "gsap",
        "technique": "gsap.to with repeat: -1",
        "codeTemplate": "gsap.to('.marquee-inner', { xPercent: -50, duration: 20, ease: 'none', repeat: -1 });"
      },
      {
        "library": "framer-motion",
        "technique": "animate with repeat: Infinity",
        "codeTemplate": "<motion.div animate={{ x: [0, '-50%'] }} transition={{ duration: 20, ease: 'linear', repeat: Infinity }} />"
      }
    ],
    "variations": [
      { "name": "Logo Ticker", "differentiator": "Horizontal scrolling logos" },
      { "name": "News Ticker", "differentiator": "Scrolling text content" },
      { "name": "Vertical Marquee", "differentiator": "Content scrolls vertically" }
    ]
  },
  {
    "patternId": "anim:accordion",
    "name": "Accordion Expand",
    "category": "animation",
    "subcategory": "toggle",
    "signatures": {
      "requiredTraits": ["height-change", "expand-collapse", "content-reveal"],
      "optionalTraits": ["overflow-hidden", "ease-out", "opacity"],
      "excludingTraits": ["horizontal", "rotate-only"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "max-height transition or grid-template-rows",
        "codeTemplate": ".content { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.3s ease-out; }\n.content.open { grid-template-rows: 1fr; }\n.content > div { overflow: hidden; }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + height auto",
        "codeTemplate": "<AnimatePresence>\n  {isOpen && <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={{ duration: 0.3 }} style={{ overflow: 'hidden' }} />}\n</AnimatePresence>"
      },
      {
        "library": "gsap",
        "technique": "gsap.to with height auto",
        "codeTemplate": "gsap.to(content, { height: 'auto', duration: 0.3, ease: 'power2.out' });"
      }
    ],
    "variations": [
      { "name": "Single Open", "differentiator": "Only one section open at a time" },
      { "name": "Multi Open", "differentiator": "Multiple sections can be open" }
    ]
  },
  {
    "patternId": "anim:skeleton-loading",
    "name": "Skeleton Loading",
    "category": "animation",
    "subcategory": "loading",
    "signatures": {
      "requiredTraits": ["placeholder", "shimmer", "pulse", "loading-state"],
      "optionalTraits": ["gradient", "infinite", "linear"],
      "excludingTraits": ["content-visible", "interactive"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "linear-gradient animation on background-position",
        "codeTemplate": ".skeleton { background: linear-gradient(90deg, #e0e0e0 25%, #f0f0f0 50%, #e0e0e0 75%); background-size: 200% 100%; animation: shimmer 1.5s infinite; }\n@keyframes shimmer { to { background-position: -200% 0; } }"
      },
      {
        "library": "framer-motion",
        "technique": "animate opacity pulse",
        "codeTemplate": "<motion.div animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.5, repeat: Infinity }} className=\"skeleton\" />"
      }
    ],
    "variations": [
      { "name": "Shimmer", "differentiator": "Gradient sweep across placeholder" },
      { "name": "Pulse", "differentiator": "Opacity pulsing placeholder" }
    ]
  },
  {
    "patternId": "anim:page-transition",
    "name": "Page Transition",
    "category": "animation",
    "subcategory": "navigation",
    "signatures": {
      "requiredTraits": ["route-change", "page-exit", "page-enter", "orchestrated"],
      "optionalTraits": ["shared-element", "crossfade", "slide"],
      "excludingTraits": ["single-element", "hover", "scroll"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + layout",
        "codeTemplate": "<AnimatePresence mode=\"wait\">\n  <motion.div key={pathname} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.3 }} />\n</AnimatePresence>"
      },
      {
        "library": "gsap",
        "technique": "Barba.js + GSAP transitions",
        "codeTemplate": "barba.init({ transitions: [{ leave: ({ current }) => gsap.to(current.container, { opacity: 0, duration: 0.3 }), enter: ({ next }) => gsap.from(next.container, { opacity: 0, duration: 0.3 }) }] });"
      },
      {
        "library": "css-native",
        "technique": "View Transitions API",
        "codeTemplate": "document.startViewTransition(() => { /* update DOM */ });\n::view-transition-old(root) { animation: fade-out 0.3s ease-out; }\n::view-transition-new(root) { animation: fade-in 0.3s ease-in; }"
      }
    ],
    "variations": [
      { "name": "Crossfade", "differentiator": "Old and new pages overlap with opacity" },
      { "name": "Slide", "differentiator": "Pages slide in/out horizontally" },
      { "name": "Shared Element", "differentiator": "Common element morphs between pages" }
    ]
  },
  {
    "patternId": "anim:cursor-follow",
    "name": "Cursor Follow",
    "category": "animation",
    "subcategory": "interaction",
    "signatures": {
      "requiredTraits": ["mouse-tracking", "position-follow", "pointer"],
      "optionalTraits": ["lerp", "delay", "spring", "custom-cursor"],
      "excludingTraits": ["scroll", "click-only", "keyboard"]
    },
    "openSourceImplementations": [
      {
        "library": "gsap",
        "technique": "gsap.quickTo for smooth following",
        "codeTemplate": "const xTo = gsap.quickTo(cursor, 'x', { duration: 0.3, ease: 'power2.out' });\nconst yTo = gsap.quickTo(cursor, 'y', { duration: 0.3, ease: 'power2.out' });\nwindow.addEventListener('mousemove', (e) => { xTo(e.clientX); yTo(e.clientY); });"
      },
      {
        "library": "framer-motion",
        "technique": "useMotionValue + useSpring",
        "codeTemplate": "const mouseX = useMotionValue(0);\nconst mouseY = useMotionValue(0);\nconst springX = useSpring(mouseX, { stiffness: 300, damping: 30 });\nconst springY = useSpring(mouseY, { stiffness: 300, damping: 30 });\n<motion.div style={{ x: springX, y: springY }} />"
      },
      {
        "library": "css-native",
        "technique": "CSS custom properties from JS",
        "codeTemplate": "document.addEventListener('mousemove', (e) => {\n  document.documentElement.style.setProperty('--mx', e.clientX + 'px');\n  document.documentElement.style.setProperty('--my', e.clientY + 'px');\n});\n.cursor { left: var(--mx); top: var(--my); transition: 0.1s ease-out; }"
      }
    ],
    "variations": [
      { "name": "Custom Cursor", "differentiator": "Replaces default cursor with styled element" },
      { "name": "Magnetic", "differentiator": "Elements attract toward cursor proximity" },
      { "name": "Spotlight", "differentiator": "Radial gradient follows cursor" }
    ]
  },
  {
    "patternId": "anim:progress-bar",
    "name": "Progress Bar",
    "category": "animation",
    "subcategory": "feedback",
    "signatures": {
      "requiredTraits": ["width-change", "progress-indication", "linear-fill"],
      "optionalTraits": ["color-change", "animated-stripe", "percentage"],
      "excludingTraits": ["circular", "3d"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "width transition on inner bar",
        "codeTemplate": ".progress-bar { width: 100%; background: #e5e7eb; border-radius: 999px; overflow: hidden; }\n.progress-fill { height: 8px; background: #3b82f6; transition: width 0.3s ease-out; }"
      },
      {
        "library": "framer-motion",
        "technique": "animate width",
        "codeTemplate": "<motion.div animate={{ width: `${progress}%` }} transition={{ duration: 0.3, ease: 'easeOut' }} className=\"progress-fill\" />"
      },
      {
        "library": "gsap",
        "technique": "gsap.to width",
        "codeTemplate": "gsap.to(fill, { width: `${progress}%`, duration: 0.3, ease: 'power2.out' });"
      }
    ],
    "variations": [
      { "name": "Determinate", "differentiator": "Shows specific percentage" },
      { "name": "Indeterminate", "differentiator": "Looping animation for unknown duration" },
      { "name": "Circular", "differentiator": "SVG circle stroke-dashoffset animation" }
    ]
  },
  {
    "patternId": "anim:drawer-slide",
    "name": "Drawer / Slide Panel",
    "category": "animation",
    "subcategory": "navigation",
    "signatures": {
      "requiredTraits": ["off-screen", "slide", "overlay", "toggle"],
      "optionalTraits": ["backdrop", "spring", "edge-anchored"],
      "excludingTraits": ["center-modal", "accordion", "inline"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "transform: translateX with transition",
        "codeTemplate": ".drawer { position: fixed; top: 0; right: 0; height: 100vh; transform: translateX(100%); transition: transform 0.3s ease-out; }\n.drawer.open { transform: translateX(0); }\n.backdrop { opacity: 0; transition: opacity 0.3s; }\n.backdrop.visible { opacity: 1; }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + slide",
        "codeTemplate": "<AnimatePresence>\n  {isOpen && <>\n    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 0.5 }} exit={{ opacity: 0 }} className=\"backdrop\" />\n    <motion.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 30 }} className=\"drawer\" />\n  </>}\n</AnimatePresence>"
      }
    ],
    "variations": [
      { "name": "Right Drawer", "differentiator": "Slides in from right edge" },
      { "name": "Left Drawer", "differentiator": "Slides in from left edge (mobile nav)" },
      { "name": "Bottom Sheet", "differentiator": "Slides up from bottom" }
    ]
  }
]
```

- [ ] **Step 2: Commit**

```bash
mkdir -p src/training/taxonomy/seed
git add src/training/taxonomy/seed/animation-patterns.json
git commit -m "feat: add seed animation patterns taxonomy (20 canonical patterns)"
```

---

## Task 8: Seed Pattern Taxonomy — Interaction + Layout Patterns

**Files:**
- Create: `src/training/taxonomy/seed/interaction-patterns.json`
- Create: `src/training/taxonomy/seed/layout-patterns.json`

- [ ] **Step 1: Create interaction patterns seed file**

```json
[
  {
    "patternId": "int:hover-reveal",
    "name": "Hover Reveal",
    "category": "interaction",
    "subcategory": "hover",
    "signatures": {
      "requiredTraits": ["hover-triggered", "content-reveal", "hidden-default"],
      "optionalTraits": ["opacity", "translate", "overlay"],
      "excludingTraits": ["click", "scroll", "always-visible"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": ":hover + opacity/transform transition",
        "codeTemplate": ".card .overlay { opacity: 0; transition: opacity 0.3s ease; }\n.card:hover .overlay { opacity: 1; }"
      },
      {
        "library": "framer-motion",
        "technique": "whileHover variants",
        "codeTemplate": "<motion.div whileHover=\"hovered\">\n  <motion.div variants={{ hovered: { opacity: 1, y: 0 } }} initial={{ opacity: 0, y: 10 }} />\n</motion.div>"
      }
    ],
    "variations": [
      { "name": "Overlay Reveal", "differentiator": "Full overlay appears on hover" },
      { "name": "Caption Slide Up", "differentiator": "Text slides up from bottom on hover" },
      { "name": "Icon Reveal", "differentiator": "Action icons appear on hover" }
    ]
  },
  {
    "patternId": "int:drag-reorder",
    "name": "Drag to Reorder",
    "category": "interaction",
    "subcategory": "drag",
    "signatures": {
      "requiredTraits": ["drag", "reorder", "list", "position-swap"],
      "optionalTraits": ["spring", "placeholder", "drop-zone"],
      "excludingTraits": ["click-only", "scroll", "hover-only"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "Reorder.Group + Reorder.Item",
        "codeTemplate": "<Reorder.Group values={items} onReorder={setItems}>\n  {items.map(item => <Reorder.Item key={item} value={item}>{item}</Reorder.Item>)}\n</Reorder.Group>"
      },
      {
        "library": "dnd-kit",
        "technique": "DndContext + SortableContext",
        "codeTemplate": "<DndContext onDragEnd={handleDragEnd}>\n  <SortableContext items={items}>\n    {items.map(id => <SortableItem key={id} id={id} />)}\n  </SortableContext>\n</DndContext>"
      }
    ],
    "variations": [
      { "name": "Vertical List Reorder", "differentiator": "Vertical drag between list items" },
      { "name": "Grid Reorder", "differentiator": "2D grid drag reordering" },
      { "name": "Kanban", "differentiator": "Cross-column drag between lists" }
    ]
  },
  {
    "patternId": "int:swipe-dismiss",
    "name": "Swipe to Dismiss",
    "category": "interaction",
    "subcategory": "gesture",
    "signatures": {
      "requiredTraits": ["swipe", "dismiss", "horizontal-drag", "threshold"],
      "optionalTraits": ["velocity", "spring", "opacity-fade"],
      "excludingTraits": ["click", "scroll-vertical", "hover"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "drag='x' with onDragEnd threshold",
        "codeTemplate": "<motion.div drag=\"x\" dragConstraints={{ left: 0, right: 0 }} onDragEnd={(_, info) => { if (Math.abs(info.offset.x) > 100) dismiss(); }} />"
      },
      {
        "library": "gsap",
        "technique": "Draggable with onDragEnd",
        "codeTemplate": "Draggable.create(element, { type: 'x', onDragEnd() { if (Math.abs(this.endX) > 100) gsap.to(element, { x: this.endX > 0 ? 300 : -300, opacity: 0, onComplete: dismiss }); else gsap.to(element, { x: 0 }); } });"
      }
    ],
    "variations": [
      { "name": "Notification Dismiss", "differentiator": "Toast/notification swipe away" },
      { "name": "Card Dismiss", "differentiator": "Card swipe like Tinder" }
    ]
  },
  {
    "patternId": "int:tooltip",
    "name": "Tooltip",
    "category": "interaction",
    "subcategory": "hover",
    "signatures": {
      "requiredTraits": ["hover-triggered", "floating-content", "positioned", "delay"],
      "optionalTraits": ["arrow", "fade", "scale", "dismissable"],
      "excludingTraits": ["click-triggered", "always-visible", "modal"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": ":hover + positioned pseudo-element or sibling",
        "codeTemplate": ".trigger { position: relative; }\n.tooltip { position: absolute; bottom: 100%; opacity: 0; transition: opacity 0.2s; pointer-events: none; }\n.trigger:hover .tooltip { opacity: 1; }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + positioned div",
        "codeTemplate": "<div onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>\n  <AnimatePresence>\n    {show && <motion.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className=\"tooltip\" />}\n  </AnimatePresence>\n</div>"
      }
    ],
    "variations": [
      { "name": "Simple Tooltip", "differentiator": "Text-only floating label" },
      { "name": "Rich Tooltip", "differentiator": "Contains formatted content or images" },
      { "name": "Popover", "differentiator": "Click-triggered, stays open, dismissable" }
    ]
  },
  {
    "patternId": "int:scroll-snap",
    "name": "Scroll Snap",
    "category": "interaction",
    "subcategory": "scroll",
    "signatures": {
      "requiredTraits": ["scroll-snap", "section-lock", "snap-points"],
      "optionalTraits": ["mandatory", "proximity", "horizontal"],
      "excludingTraits": ["free-scroll", "drag", "click-navigation"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "scroll-snap-type + scroll-snap-align",
        "codeTemplate": ".container { scroll-snap-type: y mandatory; overflow-y: scroll; height: 100vh; }\n.section { scroll-snap-align: start; height: 100vh; }"
      },
      {
        "library": "gsap",
        "technique": "ScrollTrigger snap",
        "codeTemplate": "ScrollTrigger.create({ snap: 1 / (sections.length - 1), duration: 0.3, ease: 'power2.inOut' });"
      }
    ],
    "variations": [
      { "name": "Full Page Snap", "differentiator": "Snaps to full viewport sections" },
      { "name": "Carousel Snap", "differentiator": "Horizontal snap to card widths" },
      { "name": "Proximity Snap", "differentiator": "Only snaps when close to a snap point" }
    ]
  },
  {
    "patternId": "int:modal-dialog",
    "name": "Modal Dialog",
    "category": "interaction",
    "subcategory": "overlay",
    "signatures": {
      "requiredTraits": ["overlay", "centered", "backdrop", "focus-trap"],
      "optionalTraits": ["scale", "fade", "spring", "close-on-backdrop"],
      "excludingTraits": ["inline", "drawer", "toast"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "<dialog> element with ::backdrop",
        "codeTemplate": "dialog.showModal();\n\ndialog { border: none; border-radius: 12px; padding: 24px; }\ndialog::backdrop { background: rgba(0,0,0,0.5); }\ndialog[open] { animation: scaleIn 0.2s ease-out; }\n@keyframes scaleIn { from { transform: scale(0.95); opacity: 0; } }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + motion.div",
        "codeTemplate": "<AnimatePresence>\n  {isOpen && <>\n    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 0.5 }} exit={{ opacity: 0 }} className=\"backdrop\" onClick={close} />\n    <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className=\"modal\" />\n  </>}\n</AnimatePresence>"
      }
    ],
    "variations": [
      { "name": "Alert Dialog", "differentiator": "Requires user action, no backdrop close" },
      { "name": "Confirmation Dialog", "differentiator": "Yes/No with destructive action warning" },
      { "name": "Full Screen Modal", "differentiator": "Takes over entire viewport" }
    ]
  },
  {
    "patternId": "int:tab-switch",
    "name": "Tab Switch",
    "category": "interaction",
    "subcategory": "navigation",
    "signatures": {
      "requiredTraits": ["tab-selection", "content-switch", "indicator"],
      "optionalTraits": ["animated-indicator", "crossfade", "slide"],
      "excludingTraits": ["accordion", "carousel", "modal"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "Active class toggle + sliding indicator",
        "codeTemplate": ".tabs { display: flex; position: relative; }\n.indicator { position: absolute; bottom: 0; height: 2px; background: #3b82f6; transition: left 0.3s ease, width 0.3s ease; }"
      },
      {
        "library": "framer-motion",
        "technique": "layoutId for shared indicator",
        "codeTemplate": "{tabs.map(tab => (\n  <button key={tab} onClick={() => setActive(tab)}>\n    {tab}\n    {active === tab && <motion.div layoutId=\"indicator\" className=\"indicator\" />}\n  </button>\n))}"
      }
    ],
    "variations": [
      { "name": "Underline Tabs", "differentiator": "Sliding underline indicator" },
      { "name": "Pill Tabs", "differentiator": "Background pill slides between tabs" },
      { "name": "Content Slide", "differentiator": "Tab content slides horizontally on switch" }
    ]
  },
  {
    "patternId": "int:infinite-scroll",
    "name": "Infinite Scroll",
    "category": "interaction",
    "subcategory": "loading",
    "signatures": {
      "requiredTraits": ["scroll-bottom-detection", "load-more", "append-content"],
      "optionalTraits": ["intersection-observer", "loading-spinner", "threshold"],
      "excludingTraits": ["pagination", "load-all", "static"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "IntersectionObserver on sentinel element",
        "codeTemplate": "const sentinel = document.querySelector('.sentinel');\nconst observer = new IntersectionObserver((entries) => {\n  if (entries[0].isIntersecting) loadMore();\n}, { rootMargin: '200px' });\nobserver.observe(sentinel);"
      },
      {
        "library": "react-query",
        "technique": "useInfiniteQuery + IntersectionObserver",
        "codeTemplate": "const { data, fetchNextPage, hasNextPage } = useInfiniteQuery({ queryKey: ['items'], queryFn: fetchPage, getNextPageParam: (last) => last.nextCursor });\nconst ref = useRef();\nuseEffect(() => { const obs = new IntersectionObserver(([e]) => e.isIntersecting && fetchNextPage()); obs.observe(ref.current); }, []);"
      }
    ],
    "variations": [
      { "name": "Sentinel Based", "differentiator": "Hidden element at bottom triggers load" },
      { "name": "Scroll Position Based", "differentiator": "Triggers when scroll nears bottom" }
    ]
  },
  {
    "patternId": "int:toast-notification",
    "name": "Toast Notification",
    "category": "interaction",
    "subcategory": "feedback",
    "signatures": {
      "requiredTraits": ["temporary", "non-blocking", "auto-dismiss", "positioned"],
      "optionalTraits": ["slide-in", "fade", "stacking", "action-button"],
      "excludingTraits": ["modal", "blocking", "permanent"]
    },
    "openSourceImplementations": [
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + auto-dismiss timer",
        "codeTemplate": "<AnimatePresence>\n  {toasts.map(toast => (\n    <motion.div key={toast.id} initial={{ opacity: 0, y: 50 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 100 }} />\n  ))}\n</AnimatePresence>"
      },
      {
        "library": "css-native",
        "technique": "Keyframe animation with setTimeout removal",
        "codeTemplate": ".toast { animation: slideIn 0.3s ease-out, fadeOut 0.3s ease-in 2.7s forwards; }\n@keyframes slideIn { from { transform: translateY(100%); } }\n@keyframes fadeOut { to { opacity: 0; transform: translateX(100%); } }"
      }
    ],
    "variations": [
      { "name": "Success Toast", "differentiator": "Green confirmation with checkmark" },
      { "name": "Error Toast", "differentiator": "Red error with retry action" },
      { "name": "Stacking Toasts", "differentiator": "Multiple toasts stack with offset" }
    ]
  },
  {
    "patternId": "int:search-autocomplete",
    "name": "Search Autocomplete",
    "category": "interaction",
    "subcategory": "input",
    "signatures": {
      "requiredTraits": ["text-input", "suggestion-dropdown", "dynamic-results", "keyboard-navigation"],
      "optionalTraits": ["debounce", "highlight-match", "recent-searches"],
      "excludingTraits": ["static-list", "no-input", "modal"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "Input + positioned dropdown with JS filtering",
        "codeTemplate": ".search-wrapper { position: relative; }\n.suggestions { position: absolute; top: 100%; width: 100%; max-height: 300px; overflow-y: auto; opacity: 0; transition: opacity 0.2s; }\n.suggestions.visible { opacity: 1; }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence + dynamic list",
        "codeTemplate": "<AnimatePresence>\n  {suggestions.length > 0 && <motion.ul initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>\n    {suggestions.map(s => <motion.li key={s} layout>{s}</motion.li>)}\n  </motion.ul>}\n</AnimatePresence>"
      }
    ],
    "variations": [
      { "name": "Inline Autocomplete", "differentiator": "Ghost text completion in input" },
      { "name": "Dropdown Autocomplete", "differentiator": "Dropdown list below input" },
      { "name": "Command Palette", "differentiator": "Centered overlay with search (Cmd+K)" }
    ]
  }
]
```

- [ ] **Step 2: Create layout patterns seed file**

```json
[
  {
    "patternId": "layout:hero-section",
    "name": "Hero Section",
    "category": "layout",
    "subcategory": "header",
    "signatures": {
      "requiredTraits": ["full-width", "prominent-heading", "above-fold", "call-to-action"],
      "optionalTraits": ["background-image", "gradient", "centered", "video-background"],
      "excludingTraits": ["card", "sidebar", "footer"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "Full viewport section with flexbox centering",
        "codeTemplate": ".hero { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 2rem; }\n.hero h1 { font-size: clamp(2.5rem, 5vw, 4.5rem); }\n.hero .cta { margin-top: 2rem; }"
      }
    ],
    "variations": [
      { "name": "Centered Hero", "differentiator": "All content centered vertically and horizontally" },
      { "name": "Split Hero", "differentiator": "Text on one side, image/graphic on the other" },
      { "name": "Video Hero", "differentiator": "Background video with text overlay" },
      { "name": "Animated Hero", "differentiator": "Hero with animated elements or particles" }
    ]
  },
  {
    "patternId": "layout:card-grid",
    "name": "Card Grid",
    "category": "layout",
    "subcategory": "content",
    "signatures": {
      "requiredTraits": ["grid", "cards", "uniform-items", "responsive"],
      "optionalTraits": ["gap", "auto-fill", "hover-effect"],
      "excludingTraits": ["single-column", "masonry", "list"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS Grid with auto-fill/auto-fit",
        "codeTemplate": ".card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1.5rem; }\n.card { border-radius: 12px; overflow: hidden; background: white; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }"
      }
    ],
    "variations": [
      { "name": "Equal Height Cards", "differentiator": "All cards same height via grid stretch" },
      { "name": "Featured Card", "differentiator": "First card spans multiple columns" },
      { "name": "Responsive Columns", "differentiator": "Column count adapts to viewport" }
    ]
  },
  {
    "patternId": "layout:masonry",
    "name": "Masonry Layout",
    "category": "layout",
    "subcategory": "content",
    "signatures": {
      "requiredTraits": ["variable-height", "column-fill", "no-row-alignment"],
      "optionalTraits": ["responsive-columns", "gap", "lazy-load"],
      "excludingTraits": ["uniform-height", "single-column", "table"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS columns or grid with masonry (experimental)",
        "codeTemplate": ".masonry { columns: 3; column-gap: 1.5rem; }\n.masonry-item { break-inside: avoid; margin-bottom: 1.5rem; }"
      }
    ],
    "variations": [
      { "name": "Pinterest Style", "differentiator": "Image-heavy with variable aspect ratios" },
      { "name": "Blog Masonry", "differentiator": "Text cards with varying content length" }
    ]
  },
  {
    "patternId": "layout:sticky-nav",
    "name": "Sticky Navigation",
    "category": "layout",
    "subcategory": "navigation",
    "signatures": {
      "requiredTraits": ["position-sticky", "top-anchored", "always-visible"],
      "optionalTraits": ["blur-backdrop", "shrink-on-scroll", "shadow-on-scroll"],
      "excludingTraits": ["static", "hidden-on-scroll", "bottom"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "position: sticky with backdrop-filter",
        "codeTemplate": ".nav { position: sticky; top: 0; z-index: 50; backdrop-filter: blur(12px); background: rgba(255,255,255,0.8); transition: box-shadow 0.3s; }\n.nav.scrolled { box-shadow: 0 1px 3px rgba(0,0,0,0.1); }"
      }
    ],
    "variations": [
      { "name": "Glass Nav", "differentiator": "Frosted glass effect with backdrop-filter" },
      { "name": "Shrinking Nav", "differentiator": "Reduces height/padding after scroll" },
      { "name": "Hide on Scroll Down", "differentiator": "Hides when scrolling down, shows on scroll up" }
    ]
  },
  {
    "patternId": "layout:sidebar",
    "name": "Sidebar Layout",
    "category": "layout",
    "subcategory": "navigation",
    "signatures": {
      "requiredTraits": ["fixed-width-aside", "main-content-area", "vertical-nav"],
      "optionalTraits": ["collapsible", "responsive-drawer", "nested-nav"],
      "excludingTraits": ["full-width", "centered", "no-nav"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS Grid with fixed sidebar column",
        "codeTemplate": ".layout { display: grid; grid-template-columns: 260px 1fr; min-height: 100vh; }\n.sidebar { position: sticky; top: 0; height: 100vh; overflow-y: auto; border-right: 1px solid #e5e7eb; }\n@media (max-width: 768px) { .layout { grid-template-columns: 1fr; } .sidebar { display: none; } }"
      }
    ],
    "variations": [
      { "name": "Fixed Sidebar", "differentiator": "Sidebar stays fixed while content scrolls" },
      { "name": "Collapsible Sidebar", "differentiator": "Can be toggled between expanded/collapsed (icon-only)" },
      { "name": "Responsive Sidebar", "differentiator": "Becomes off-screen drawer on mobile" }
    ]
  },
  {
    "patternId": "layout:split-screen",
    "name": "Split Screen",
    "category": "layout",
    "subcategory": "content",
    "signatures": {
      "requiredTraits": ["two-columns", "equal-or-proportional", "full-height"],
      "optionalTraits": ["image-text-split", "asymmetric", "scroll-independent"],
      "excludingTraits": ["single-column", "grid", "cards"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS Grid 50/50 or flexbox",
        "codeTemplate": ".split { display: grid; grid-template-columns: 1fr 1fr; min-height: 100vh; }\n.split-left { display: flex; align-items: center; padding: 4rem; }\n.split-right { background-size: cover; }\n@media (max-width: 768px) { .split { grid-template-columns: 1fr; } }"
      }
    ],
    "variations": [
      { "name": "Image + Text", "differentiator": "One side image, other side text content" },
      { "name": "Asymmetric Split", "differentiator": "Unequal proportions (e.g., 40/60)" },
      { "name": "Scrolling Split", "differentiator": "One side fixed, other scrolls" }
    ]
  },
  {
    "patternId": "layout:bento-grid",
    "name": "Bento Grid",
    "category": "layout",
    "subcategory": "content",
    "signatures": {
      "requiredTraits": ["asymmetric-grid", "variable-span", "mixed-sizes"],
      "optionalTraits": ["featured-large", "rounded-corners", "gap"],
      "excludingTraits": ["uniform-grid", "single-column", "masonry"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS Grid with explicit span rules",
        "codeTemplate": ".bento { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 200px; gap: 1rem; }\n.bento-item:nth-child(1) { grid-column: span 2; grid-row: span 2; }\n.bento-item { border-radius: 16px; overflow: hidden; }"
      }
    ],
    "variations": [
      { "name": "Apple Bento", "differentiator": "Feature showcase with varying tile sizes" },
      { "name": "Dashboard Bento", "differentiator": "Metrics and charts in varied tiles" }
    ]
  },
  {
    "patternId": "layout:footer-sitemap",
    "name": "Footer with Sitemap",
    "category": "layout",
    "subcategory": "footer",
    "signatures": {
      "requiredTraits": ["bottom-section", "link-columns", "multi-column"],
      "optionalTraits": ["newsletter", "social-links", "logo", "copyright"],
      "excludingTraits": ["minimal", "single-line", "header"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "CSS Grid columns with link lists",
        "codeTemplate": ".footer { background: #111; color: #999; padding: 4rem 2rem 2rem; }\n.footer-grid { display: grid; grid-template-columns: 2fr repeat(3, 1fr); gap: 2rem; margin-bottom: 3rem; }\n.footer-col h4 { color: white; margin-bottom: 1rem; }\n.footer-col a { display: block; padding: 0.25rem 0; color: #999; text-decoration: none; }"
      }
    ],
    "variations": [
      { "name": "Mega Footer", "differentiator": "Multiple columns with comprehensive links" },
      { "name": "Minimal Footer", "differentiator": "Single line with copyright and key links" },
      { "name": "CTA Footer", "differentiator": "Newsletter signup or CTA above link columns" }
    ]
  },
  {
    "patternId": "layout:pricing-table",
    "name": "Pricing Table",
    "category": "layout",
    "subcategory": "content",
    "signatures": {
      "requiredTraits": ["comparison-columns", "tier-cards", "price-display", "feature-list"],
      "optionalTraits": ["highlighted-tier", "toggle-annual-monthly", "responsive"],
      "excludingTraits": ["single-product", "table-only", "list"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "Flex/grid cards with highlighted center card",
        "codeTemplate": ".pricing { display: flex; gap: 1.5rem; justify-content: center; align-items: stretch; }\n.pricing-card { flex: 1; max-width: 360px; padding: 2rem; border-radius: 16px; border: 1px solid #e5e7eb; }\n.pricing-card.featured { border-color: #3b82f6; box-shadow: 0 8px 30px rgba(59,130,246,0.15); transform: scale(1.05); }"
      }
    ],
    "variations": [
      { "name": "Three Tier", "differentiator": "Free/Pro/Enterprise with center highlighted" },
      { "name": "Two Tier", "differentiator": "Simple free vs paid comparison" },
      { "name": "Feature Comparison", "differentiator": "Detailed feature matrix below cards" }
    ]
  },
  {
    "patternId": "layout:testimonial-carousel",
    "name": "Testimonial Carousel",
    "category": "layout",
    "subcategory": "social-proof",
    "signatures": {
      "requiredTraits": ["carousel", "quotes", "navigation-controls", "auto-or-manual"],
      "optionalTraits": ["avatar", "company-logo", "dots-indicator", "swipe"],
      "excludingTraits": ["static-grid", "single-testimonial", "list"]
    },
    "openSourceImplementations": [
      {
        "library": "css-native",
        "technique": "Scroll snap horizontal carousel",
        "codeTemplate": ".carousel { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; gap: 1.5rem; scrollbar-width: none; }\n.carousel::-webkit-scrollbar { display: none; }\n.testimonial { flex: 0 0 100%; scroll-snap-align: center; padding: 2rem; }"
      },
      {
        "library": "framer-motion",
        "technique": "AnimatePresence with direction-aware slide",
        "codeTemplate": "<AnimatePresence mode=\"wait\" custom={direction}>\n  <motion.div key={current} custom={direction} initial={{ x: direction * 300, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: direction * -300, opacity: 0 }} />\n</AnimatePresence>"
      }
    ],
    "variations": [
      { "name": "Single Slide", "differentiator": "One testimonial visible at a time" },
      { "name": "Multi Slide", "differentiator": "Multiple testimonials visible, one scrolls in" },
      { "name": "Auto Rotate", "differentiator": "Automatically advances with pause on hover" }
    ]
  }
]
```

- [ ] **Step 3: Commit**

```bash
git add src/training/taxonomy/seed/interaction-patterns.json src/training/taxonomy/seed/layout-patterns.json
git commit -m "feat: add seed interaction and layout pattern taxonomies"
```

---

## Task 9: Taxonomy Loader and Pattern Matcher

**Files:**
- Create: `src/training/taxonomy/index.ts`
- Create: `src/training/taxonomy/learned/clusters.json`

- [ ] **Step 1: Create empty learned clusters file**

```json
[]
```

- [ ] **Step 2: Create taxonomy loader and matcher**

```typescript
// src/training/taxonomy/index.ts
import * as fs from 'fs'
import * as path from 'path'
import { TaxonomyPattern, PatternMatch } from '../types'

const SEED_DIR = path.join(__dirname, 'seed')
const LEARNED_PATH = path.join(__dirname, 'learned', 'clusters.json')

export class PatternTaxonomy {
  private patterns: TaxonomyPattern[] = []

  load(): void {
    this.patterns = []

    // Load seed patterns
    for (const file of ['animation-patterns.json', 'interaction-patterns.json', 'layout-patterns.json']) {
      const filePath = path.join(SEED_DIR, file)
      if (fs.existsSync(filePath)) {
        const data: TaxonomyPattern[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
        this.patterns.push(...data)
      }
    }

    // Load learned patterns
    if (fs.existsSync(LEARNED_PATH)) {
      const learned: TaxonomyPattern[] = JSON.parse(fs.readFileSync(LEARNED_PATH, 'utf-8'))
      this.patterns.push(...learned)
    }
  }

  getAll(): TaxonomyPattern[] {
    return this.patterns
  }

  getById(patternId: string): TaxonomyPattern | undefined {
    return this.patterns.find((p) => p.patternId === patternId)
  }

  /**
   * Match observed traits against all taxonomy patterns.
   * Returns the best match with confidence score.
   */
  matchPattern(observedTraits: string[]): PatternMatch {
    const normalized = observedTraits.map((t) => t.toLowerCase().trim())
    let bestMatch: PatternMatch = {
      taxonomyPatternId: 'unclassified',
      confidence: 0,
      matchedTraits: [],
      missingTraits: [],
      status: 'unclassified',
    }

    for (const pattern of this.patterns) {
      const required = pattern.signatures.requiredTraits.map((t) => t.toLowerCase())
      const optional = pattern.signatures.optionalTraits.map((t) => t.toLowerCase())
      const excluding = pattern.signatures.excludingTraits.map((t) => t.toLowerCase())

      // Check for excluding traits — if any match, skip this pattern
      const hasExcluding = excluding.some((ex) =>
        normalized.some((obs) => obs.includes(ex) || ex.includes(obs))
      )
      if (hasExcluding) continue

      // Score required traits
      const matchedRequired: string[] = []
      const missingRequired: string[] = []
      for (const req of required) {
        const found = normalized.some((obs) => obs.includes(req) || req.includes(obs))
        if (found) matchedRequired.push(req)
        else missingRequired.push(req)
      }

      // Score optional traits
      const matchedOptional: string[] = []
      for (const opt of optional) {
        const found = normalized.some((obs) => obs.includes(opt) || opt.includes(obs))
        if (found) matchedOptional.push(opt)
      }

      // Calculate confidence
      const requiredScore = required.length > 0 ? matchedRequired.length / required.length : 0
      const optionalBonus = optional.length > 0 ? (matchedOptional.length / optional.length) * 0.2 : 0
      const confidence = requiredScore * 0.8 + optionalBonus

      if (confidence > bestMatch.confidence) {
        bestMatch = {
          taxonomyPatternId: pattern.patternId,
          confidence,
          matchedTraits: [...matchedRequired, ...matchedOptional],
          missingTraits: missingRequired,
          status: confidence > 0.6 ? 'classified' : confidence > 0.3 ? 'tentative' : 'unclassified',
        }
      }
    }

    return bestMatch
  }

  /**
   * Add a learned pattern from clustering.
   * Persists to learned/clusters.json.
   */
  addLearnedPattern(pattern: TaxonomyPattern): void {
    this.patterns.push(pattern)

    const learned: TaxonomyPattern[] = fs.existsSync(LEARNED_PATH)
      ? JSON.parse(fs.readFileSync(LEARNED_PATH, 'utf-8'))
      : []
    learned.push(pattern)
    fs.writeFileSync(LEARNED_PATH, JSON.stringify(learned, null, 2))
  }
}
```

- [ ] **Step 3: Commit**

```bash
mkdir -p src/training/taxonomy/learned
git add src/training/taxonomy/index.ts src/training/taxonomy/learned/clusters.json
git commit -m "feat: add taxonomy loader with pattern matching and learned pattern persistence"
```

---

## Task 10: Cross-Session Clustering

**Files:**
- Create: `src/training/clustering.ts`

- [ ] **Step 1: Create clustering module**

```typescript
// src/training/clustering.ts
import log from 'electron-log'
import {
  FeatureVector,
  VisualCluster,
  ContrastiveSet,
} from './types'

/**
 * Encodes categorical string values to numeric for similarity comparison.
 * Uses a simple hash-based approach — not ML embeddings, but sufficient
 * for structured data where categories are known.
 */
const CATEGORICAL_MAP: Record<string, Record<string, number>> = {
  gridType: { unknown: 0, 'single-column': 1, '2-column': 2, '3-column': 3, grid: 4, flex: 5, masonry: 6 },
  symmetry: { unknown: 0, none: 1, bilateral: 2, radial: 3, translational: 4 },
  density: { sparse: 0, low: 1, medium: 2, high: 3, dense: 4 },
  whitespaceRatio: { cramped: 0, tight: 1, balanced: 2, generous: 3, expansive: 4 },
  temperature: { cold: 0, cool: 1, neutral: 2, warm: 3, hot: 4 },
  saturation: { desaturated: 0, low: 1, medium: 2, high: 3, vivid: 4 },
  paletteType: { monochromatic: 0, analogous: 1, complementary: 2, triadic: 3, split: 4, neutral: 5 },
  contrastLevel: { low: 0, medium: 1, high: 2, extreme: 3 },
  hierarchyStrength: { flat: 0, weak: 1, moderate: 2, strong: 3 },
  weightUsage: { light: 0, standard: 1, heavy: 2, mixed: 3 },
  // Behavioral
  animationDensity: { none: 0, sparse: 1, moderate: 2, dense: 3 },
  overallPace: { none: 0, slow: 1, moderate: 2, fast: 3 },
  motionCharacter: { none: 0, smooth: 1, snappy: 2, bouncy: 3, elastic: 4, mechanical: 5 },
}

function encodeValue(category: string, value: string): number {
  const map = CATEGORICAL_MAP[category]
  if (!map) return 0
  const normalized = (value || 'unknown').toLowerCase().trim()
  return map[normalized] ?? 0
}

function normalizeVector(values: number[]): number[] {
  const magnitude = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0))
  if (magnitude === 0) return values.map(() => 0)
  return values.map((v) => v / magnitude)
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let magA = 0
  let magB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    magA += a[i] * a[i]
    magB += b[i] * b[i]
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB)
  return denom === 0 ? 0 : dot / denom
}

/**
 * Encode a FeatureVector's visual properties into a numeric array.
 */
function encodeVisual(fv: FeatureVector): number[] {
  return normalizeVector([
    encodeValue('gridType', fv.visual.gridType),
    encodeValue('symmetry', fv.visual.symmetry),
    encodeValue('density', fv.visual.density),
    encodeValue('whitespaceRatio', fv.visual.whitespaceRatio),
    encodeValue('temperature', fv.visual.temperature),
    encodeValue('saturation', fv.visual.saturation),
    encodeValue('paletteType', fv.visual.paletteType),
    encodeValue('contrastLevel', fv.visual.contrastLevel),
    encodeValue('hierarchyStrength', fv.visual.hierarchyStrength),
    encodeValue('weightUsage', fv.visual.weightUsage),
  ])
}

/**
 * Encode a FeatureVector's behavioral properties into a numeric array.
 */
function encodeBehavioral(fv: FeatureVector): number[] {
  return normalizeVector([
    encodeValue('animationDensity', fv.behavioral.animationDensity),
    encodeValue('overallPace', fv.behavioral.overallPace),
    encodeValue('motionCharacter', fv.behavioral.motionCharacter),
  ])
}

/**
 * Build FeatureVectors from graph data (catalog entries).
 */
export function buildFeatureVectors(
  observations: Array<{
    observationId: string
    sessionId: string
    windowId: string
    screenshotPath: string
    styleFactual: any
    patternFactual: any
  }>
): FeatureVector[] {
  return observations.map((obs) => ({
    observationId: obs.observationId,
    sessionId: obs.sessionId,
    windowId: obs.windowId,
    screenshotPath: obs.screenshotPath,
    visual: {
      gridType: obs.styleFactual?.compositionProfile?.gridType || 'unknown',
      symmetry: obs.styleFactual?.compositionProfile?.symmetry || 'unknown',
      density: obs.styleFactual?.compositionProfile?.density || 'medium',
      whitespaceRatio: obs.styleFactual?.compositionProfile?.whitespaceRatio || 'balanced',
      temperature: obs.styleFactual?.colorProfile?.temperature || 'neutral',
      saturation: obs.styleFactual?.colorProfile?.saturation || 'medium',
      paletteType: obs.styleFactual?.colorProfile?.paletteType || 'unknown',
      contrastLevel: obs.styleFactual?.colorProfile?.contrastLevel || 'medium',
      hierarchyStrength: obs.styleFactual?.typographyProfile?.hierarchyStrength || 'moderate',
      weightUsage: obs.styleFactual?.typographyProfile?.weightUsage || 'standard',
    },
    behavioral: {
      animationType: obs.patternFactual?.activeTransitions?.[0]?.property || 'none',
      easingPreference: obs.styleFactual?.motionStyle?.easingPreference || 'ease-out',
      motionCharacter: obs.styleFactual?.motionStyle?.character || 'none',
      triggerMechanism: obs.patternFactual?.framing?.trigger || 'load',
      animationDensity: obs.styleFactual?.motionStyle?.animationDensity || 'none',
      overallPace: obs.styleFactual?.motionStyle?.overallPace || 'none',
    },
  }))
}

/**
 * Cluster feature vectors by visual similarity.
 * Simple agglomerative clustering with cosine similarity threshold.
 */
export function clusterByVisualSimilarity(
  vectors: FeatureVector[],
  threshold: number = 0.75
): VisualCluster[] {
  const clusters: VisualCluster[] = []
  const assigned = new Set<string>()

  const encoded = vectors.map((v) => ({ id: v.observationId, vec: encodeVisual(v), fv: v }))

  for (let i = 0; i < encoded.length; i++) {
    if (assigned.has(encoded[i].id)) continue

    const cluster: typeof encoded = [encoded[i]]
    assigned.add(encoded[i].id)

    for (let j = i + 1; j < encoded.length; j++) {
      if (assigned.has(encoded[j].id)) continue
      const sim = cosineSimilarity(encoded[i].vec, encoded[j].vec)
      if (sim >= threshold) {
        cluster.push(encoded[j])
        assigned.add(encoded[j].id)
      }
    }

    if (cluster.length >= 2) {
      clusters.push({
        clusterId: `cluster_${clusters.length}`,
        label: generateClusterLabel(cluster.map((c) => c.fv)),
        memberIds: cluster.map((c) => c.id),
        centroid: cluster[0].fv.visual, // Use first member as representative
        size: cluster.length,
      })
    }
  }

  log.info(`Visual clustering: ${vectors.length} observations → ${clusters.length} clusters`)
  return clusters
}

/**
 * Generate a human-readable label for a visual cluster.
 */
function generateClusterLabel(members: FeatureVector[]): string {
  const first = members[0].visual
  const parts: string[] = []

  if (first.temperature !== 'neutral') parts.push(first.temperature)
  if (first.density !== 'medium') parts.push(first.density)
  parts.push(first.gridType !== 'unknown' ? first.gridType : 'layout')

  return parts.join(' ') + ` (${members.length} members)`
}

/**
 * Within each visual cluster, identify behavioral variations
 * to form contrastive sets.
 */
export function buildContrastiveSets(
  clusters: VisualCluster[],
  vectors: FeatureVector[]
): ContrastiveSet[] {
  const vectorMap = new Map(vectors.map((v) => [v.observationId, v]))

  return clusters.map((cluster) => {
    const members = cluster.memberIds
      .map((id) => vectorMap.get(id))
      .filter((v): v is FeatureVector => v !== undefined)

    // Find behavioral axes where members differ
    const axes: ContrastiveSet['behavioralVariations'] = []

    // Group by animation type
    const byAnimType = groupBy(members, (m) => m.behavioral.animationType)
    if (Object.keys(byAnimType).length > 1) {
      axes.push({
        axis: 'animationType',
        groups: Object.entries(byAnimType).map(([label, items]) => ({
          label,
          memberIds: items.map((i) => i.observationId),
        })),
      })
    }

    // Group by easing
    const byEasing = groupBy(members, (m) => m.behavioral.easingPreference)
    if (Object.keys(byEasing).length > 1) {
      axes.push({
        axis: 'easingPreference',
        groups: Object.entries(byEasing).map(([label, items]) => ({
          label,
          memberIds: items.map((i) => i.observationId),
        })),
      })
    }

    // Group by motion character
    const byCharacter = groupBy(members, (m) => m.behavioral.motionCharacter)
    if (Object.keys(byCharacter).length > 1) {
      axes.push({
        axis: 'motionCharacter',
        groups: Object.entries(byCharacter).map(([label, items]) => ({
          label,
          memberIds: items.map((i) => i.observationId),
        })),
      })
    }

    // Group by trigger mechanism
    const byTrigger = groupBy(members, (m) => m.behavioral.triggerMechanism)
    if (Object.keys(byTrigger).length > 1) {
      axes.push({
        axis: 'triggerMechanism',
        groups: Object.entries(byTrigger).map(([label, items]) => ({
          label,
          memberIds: items.map((i) => i.observationId),
        })),
      })
    }

    return {
      clusterId: cluster.clusterId,
      visualCluster: cluster,
      behavioralVariations: axes,
    }
  })
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Record<string, T[]> {
  const groups: Record<string, T[]> = {}
  for (const item of items) {
    const key = keyFn(item)
    if (!groups[key]) groups[key] = []
    groups[key].push(item)
  }
  return groups
}
```

- [ ] **Step 2: Commit**

```bash
git add src/training/clustering.ts
git commit -m "feat: add cross-session visual clustering and contrastive set builder"
```

---

## Task 11: Taxonomy Resolver

**Files:**
- Create: `src/training/taxonomyResolver.ts`

- [ ] **Step 1: Create taxonomy resolver**

```typescript
// src/training/taxonomyResolver.ts
import log from 'electron-log'
import { PatternTaxonomy } from './taxonomy'
import { PatternMatch } from './types'

interface ObservationData {
  observationId: string
  patternFactual: any
  styleFactual: any
  vocabularyProfile: any
}

/**
 * Extracts observable traits from pipeline data for taxonomy matching.
 */
function extractTraits(obs: ObservationData): string[] {
  const traits: string[] = []
  const pf = obs.patternFactual || {}
  const sf = obs.styleFactual || {}
  const motion = sf.motionStyle || {}

  // From active transitions
  if (pf.activeTransitions) {
    for (const t of pf.activeTransitions) {
      if (t.property) traits.push(t.property)
      if (t.easing) traits.push(t.easing)
      if (t.from !== undefined && t.to !== undefined) {
        // Detect opacity transitions
        if (t.property?.includes('opacity')) traits.push('opacity', '0-to-1', 'entrance')
        // Detect translate transitions
        if (t.property?.includes('translate') || t.property?.includes('transform')) traits.push('translate', 'position-shift')
        // Detect scale transitions
        if (t.property?.includes('scale')) traits.push('scale', 'size-change')
      }
    }
  }

  // From grouping
  if (pf.grouping) {
    traits.push('group')
    if (pf.grouping.type === 'stagger') traits.push('stagger', 'sequential', 'delay-increment')
    if (pf.grouping.count > 1) traits.push('multiple-elements')
  }

  // From framing
  if (pf.framing) {
    if (pf.framing.trigger === 'scroll') traits.push('scroll-triggered', 'viewport-entry')
    if (pf.framing.trigger === 'intersection') traits.push('intersection-observer', 'scroll-triggered', 'viewport-entry')
    if (pf.framing.trigger === 'hover') traits.push('hover-triggered')
    if (pf.framing.trigger === 'click') traits.push('click')
    if (pf.framing.progressive) traits.push('progressive-reveal')
  }

  // From motion style
  if (motion.easingPreference) {
    traits.push(motion.easingPreference)
    if (motion.easingPreference.includes('spring')) traits.push('spring', 'overshoot', 'settle')
    if (motion.easingPreference.includes('bounce')) traits.push('bounce')
  }
  if (motion.character) traits.push(motion.character)
  if (motion.overallPace) traits.push(motion.overallPace)

  // From elements present/absent
  if (pf.elementsPresent) {
    for (const el of pf.elementsPresent) {
      if (el.state === 'animating') traits.push('entrance')
      if (el.state === 'transitioning') traits.push('transition')
    }
  }

  return [...new Set(traits)] // deduplicate
}

/**
 * Resolves pattern classifications for a batch of observations
 * against the loaded taxonomy.
 */
export function resolvePatterns(
  taxonomy: PatternTaxonomy,
  observations: ObservationData[]
): Map<string, PatternMatch> {
  const results = new Map<string, PatternMatch>()
  let classified = 0
  let tentative = 0
  let unclassified = 0

  for (const obs of observations) {
    const traits = extractTraits(obs)
    const match = taxonomy.matchPattern(traits)
    results.set(obs.observationId, match)

    if (match.status === 'classified') classified++
    else if (match.status === 'tentative') tentative++
    else unclassified++
  }

  log.info(
    `Taxonomy resolution: ${classified} classified, ${tentative} tentative, ${unclassified} unclassified out of ${observations.length}`
  )

  return results
}

/**
 * Returns observations that couldn't be classified,
 * for potential promotion to learned patterns.
 */
export function getUnclassifiedPool(
  results: Map<string, PatternMatch>
): string[] {
  return [...results.entries()]
    .filter(([_, match]) => match.status === 'unclassified')
    .map(([id]) => id)
}
```

- [ ] **Step 2: Commit**

```bash
git add src/training/taxonomyResolver.ts
git commit -m "feat: add taxonomy resolver with trait extraction and pattern matching"
```

---

## Task 12: Training Record Assembler

**Files:**
- Create: `src/training/recordAssembler.ts`

- [ ] **Step 1: Create record assembler**

```typescript
// src/training/recordAssembler.ts
import log from 'electron-log'
import { v4 as uuid } from 'uuid'
import { PatternTaxonomy } from './taxonomy'
import {
  TrainingRecord,
  PatternMatch,
  VisualCluster,
  ContrastiveSet,
  FeatureVector,
} from './types'
import { SourceModality, StyleFactual, AlignmentRecord } from '../main/types'

interface ObservationInput {
  observationId: string
  sessionId: string
  windowId: string
  screenshotPath: string
  styleFactual: StyleFactual
  patternFactual: any
  vocabularyProfile: any
  alignment?: AlignmentRecord
  sourceModality: SourceModality
}

/**
 * Determines quality tier based on alignment confidence, slop score,
 * and classification confidence.
 */
function computeQualityTier(
  alignment: AlignmentRecord | undefined,
  slopScore: number,
  classificationConfidence: number,
  hasNarration: boolean
): 'gold' | 'silver' | 'bronze' {
  const fullAlignment = alignment?.alignment.styleMatch === 'full'
  const partialAlignment = alignment?.alignment.styleMatch === 'partial'

  if (fullAlignment && slopScore < 0.2 && classificationConfidence > 0.8 && hasNarration) {
    return 'gold'
  }
  if ((fullAlignment || partialAlignment || !hasNarration) && slopScore < 0.5 && classificationConfidence > 0.6) {
    return 'silver'
  }
  return 'bronze'
}

/**
 * Assembles TrainingRecords from graph data, classification results,
 * and contrastive sets.
 */
export function assembleRecords(
  observations: ObservationInput[],
  classifications: Map<string, PatternMatch>,
  contrastiveSets: ContrastiveSet[],
  taxonomy: PatternTaxonomy
): TrainingRecord[] {
  const records: TrainingRecord[] = []

  // Build lookup: observationId → contrastive set
  const contrastiveLookup = new Map<string, ContrastiveSet>()
  for (const set of contrastiveSets) {
    for (const memberId of set.visualCluster.memberIds) {
      contrastiveLookup.set(memberId, set)
    }
  }

  for (const obs of observations) {
    const classification = classifications.get(obs.observationId)
    if (!classification) continue

    const taxonomyPattern = taxonomy.getById(classification.taxonomyPatternId)
    const slopScore = obs.vocabularyProfile?.slopScore ?? 1
    const contrastiveSet = contrastiveLookup.get(obs.observationId)

    // Pick the best implementation from taxonomy
    const implementation = taxonomyPattern?.openSourceImplementations?.[0]

    const qualityTier = computeQualityTier(
      obs.alignment,
      slopScore,
      classification.confidence,
      !!obs.alignment?.human.narration
    )

    // Build the adaptation notes from alignment + vocabulary data
    const adaptationParts: string[] = []
    if (obs.styleFactual.motionStyle?.easingPreference) {
      adaptationParts.push(`Use ${obs.styleFactual.motionStyle.easingPreference} easing`)
    }
    if (obs.styleFactual.motionStyle?.recommendedDurationRangeMs) {
      const [min, max] = obs.styleFactual.motionStyle.recommendedDurationRangeMs
      adaptationParts.push(`Duration: ${min}-${max}ms`)
    }
    if (obs.vocabularyProfile?.aestheticDirection?.primary) {
      adaptationParts.push(`Aesthetic: ${obs.vocabularyProfile.aestheticDirection.primary}`)
    }
    if (obs.styleFactual.colorProfile?.mood) {
      adaptationParts.push(`Mood: ${obs.styleFactual.colorProfile.mood}`)
    }

    const record: TrainingRecord = {
      recordId: uuid(),
      input: {
        referenceScreenshot: obs.screenshotPath,
        structuredObservation: {
          styleProfile: obs.styleFactual,
          motionProfile: {
            overallPace: obs.styleFactual.motionStyle?.overallPace || 'moderate',
            character: obs.styleFactual.motionStyle?.character || 'smooth',
            easingPreference: obs.styleFactual.motionStyle?.easingPreference || 'ease-out',
            animationDensity: obs.styleFactual.motionStyle?.animationDensity || 'sparse',
            playfulnessScore: obs.styleFactual.motionStyle?.playfulnessScore ?? 5,
            sophisticationScore: obs.styleFactual.motionStyle?.sophisticationScore ?? 5,
            recommendedDurationRangeMs: obs.styleFactual.motionStyle?.recommendedDurationRangeMs || [200, 600],
            recommendedEasing: obs.styleFactual.motionStyle?.recommendedEasing || 'ease-out',
          },
          interactionProfile: {
            triggerMechanism: obs.patternFactual?.framing?.trigger || 'load',
            cursorBehavior: obs.patternFactual?.cursor ? 'tracked' : 'none',
            scrollBehavior: obs.patternFactual?.framing?.trigger === 'scroll' ? 'scroll-linked' : 'none',
          },
          patternClassification: classification,
          qualitySignals: {
            slopScore,
            antiPatterns: (obs.vocabularyProfile?.antiPatternFlags || []).map((f: any) => f.pattern),
            aestheticDirection: obs.vocabularyProfile?.aestheticDirection?.primary || 'unknown',
            intentionality: obs.vocabularyProfile?.aestheticDirection?.intentionality || 'uncommitted',
          },
        },
        contrastiveContext: contrastiveSet
          ? {
              clusterId: contrastiveSet.clusterId,
              otherObservationsInCluster: contrastiveSet.visualCluster.memberIds.filter(
                (id) => id !== obs.observationId
              ),
              behavioralAxisOfVariation: contrastiveSet.behavioralVariations
                .map((v) => v.axis)
                .join(', '),
            }
          : undefined,
      },
      output: {
        patternImplementation: {
          taxonomyPatternId: classification.taxonomyPatternId,
          library: implementation?.library || 'css-native',
          technique: implementation?.technique || 'unknown',
          codeTemplate: implementation?.codeTemplate || '',
        },
        adaptationNotes: adaptationParts.join('. ') || 'Use canonical pattern as-is.',
        sourceModalityBreakdown: {
          fromScreenshot: ['layout', 'colorPalette', 'typography', 'composition'],
          fromStructuredText: [
            'easingPreference',
            'animationDuration',
            'triggerMechanism',
            'staggerTiming',
            'interactionBehavior',
          ],
        },
      },
      meta: {
        sessionId: obs.sessionId,
        windowId: obs.windowId,
        sourceModalities: [obs.sourceModality],
        qualityTier,
      },
    }

    records.push(record)
  }

  log.info(
    `Assembled ${records.length} training records: ${records.filter((r) => r.meta.qualityTier === 'gold').length} gold, ${records.filter((r) => r.meta.qualityTier === 'silver').length} silver, ${records.filter((r) => r.meta.qualityTier === 'bronze').length} bronze`
  )

  return records
}
```

- [ ] **Step 2: Commit**

```bash
git add src/training/recordAssembler.ts
git commit -m "feat: add training record assembler with quality tiering"
```

---

## Task 13: Export Formats

**Files:**
- Create: `src/training/exporter.ts`

- [ ] **Step 1: Create exporter module**

```typescript
// src/training/exporter.ts
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { TrainingRecord, SftRecord, DpoRecord, ContrastiveTriplet, ExportFormat } from './types'

/**
 * Export training records to SFT format (instruction/input/output).
 */
function toSft(records: TrainingRecord[]): SftRecord[] {
  return records.map((r) => ({
    instruction: 'Generate a website component matching the reference design. Use the structured observation to guide animation, interaction, and style implementation. The motion profile and interaction profile contain signals not visible in the screenshot — you must use them.',
    input: JSON.stringify({
      screenshot: r.input.referenceScreenshot,
      observation: r.input.structuredObservation,
      contrastiveContext: r.input.contrastiveContext,
    }),
    output: JSON.stringify({
      implementation: r.output.patternImplementation,
      adaptation: r.output.adaptationNotes,
      modalityBreakdown: r.output.sourceModalityBreakdown,
    }),
  }))
}

/**
 * Export training records to DPO format (prompt/chosen/rejected).
 * Pairs gold/silver records (chosen) with bronze records (rejected)
 * from the same or similar visual context.
 */
function toDpo(records: TrainingRecord[]): DpoRecord[] {
  const pairs: DpoRecord[] = []

  const gold = records.filter((r) => r.meta.qualityTier === 'gold')
  const silver = records.filter((r) => r.meta.qualityTier === 'silver')
  const bronze = records.filter((r) => r.meta.qualityTier === 'bronze')

  const chosen = [...gold, ...silver]
  if (chosen.length === 0 || bronze.length === 0) return pairs

  // Pair each chosen with a bronze record
  for (let i = 0; i < chosen.length; i++) {
    const chosenRecord = chosen[i]
    const rejectedRecord = bronze[i % bronze.length]

    const prompt = JSON.stringify({
      screenshot: chosenRecord.input.referenceScreenshot,
      observation: chosenRecord.input.structuredObservation,
    })

    pairs.push({
      prompt,
      chosen: JSON.stringify({
        implementation: chosenRecord.output.patternImplementation,
        adaptation: chosenRecord.output.adaptationNotes,
      }),
      rejected: JSON.stringify({
        implementation: rejectedRecord.output.patternImplementation,
        adaptation: rejectedRecord.output.adaptationNotes,
      }),
    })
  }

  return pairs
}

/**
 * Export training records to contrastive triplet format.
 * Uses contrastive context to pair anchor with positive (same behavior)
 * and negative (different behavior from same visual cluster).
 */
function toContrastive(records: TrainingRecord[]): ContrastiveTriplet[] {
  const triplets: ContrastiveTriplet[] = []
  const recordMap = new Map(records.map((r) => [r.meta.windowId, r]))

  for (const record of records) {
    if (!record.input.contrastiveContext) continue

    const anchor = JSON.stringify({
      screenshot: record.input.referenceScreenshot,
      observation: record.input.structuredObservation,
    })

    const positive = JSON.stringify({
      implementation: record.output.patternImplementation,
      adaptation: record.output.adaptationNotes,
    })

    // Find a negative from the same visual cluster but different behavior
    const otherIds = record.input.contrastiveContext.otherObservationsInCluster
    for (const otherId of otherIds) {
      const other = recordMap.get(otherId)
      if (!other) continue

      // Only use as negative if the classification differs
      if (other.input.structuredObservation.patternClassification.taxonomyPatternId !==
          record.input.structuredObservation.patternClassification.taxonomyPatternId) {
        triplets.push({
          anchor,
          positive,
          negative: JSON.stringify({
            implementation: other.output.patternImplementation,
            adaptation: other.output.adaptationNotes,
          }),
        })
        break // One negative per anchor
      }
    }
  }

  return triplets
}

/**
 * Export training records to the specified formats and write to disk.
 */
export function exportRecords(
  records: TrainingRecord[],
  outputDir: string,
  formats: ExportFormat[]
): void {
  fs.mkdirSync(outputDir, { recursive: true })

  for (const format of formats) {
    let data: unknown
    let filename: string

    switch (format) {
      case 'sft': {
        data = toSft(records)
        filename = 'training_sft.jsonl'
        break
      }
      case 'dpo': {
        data = toDpo(records)
        filename = 'training_dpo.jsonl'
        break
      }
      case 'contrastive': {
        data = toContrastive(records)
        filename = 'training_contrastive.jsonl'
        break
      }
    }

    const filePath = path.join(outputDir, filename)
    const lines = (data as any[]).map((item: any) => JSON.stringify(item))
    fs.writeFileSync(filePath, lines.join('\n'))

    log.info(`Exported ${(data as any[]).length} ${format} records to ${filePath}`)
  }

  // Also write the full records for reference
  fs.writeFileSync(
    path.join(outputDir, 'training_records_full.json'),
    JSON.stringify(records, null, 2)
  )
  log.info(`Full records written to ${path.join(outputDir, 'training_records_full.json')}`)
}
```

- [ ] **Step 2: Commit**

```bash
git add src/training/exporter.ts
git commit -m "feat: add training data exporter for SFT, DPO, and contrastive formats"
```

---

## Task 14: Training Data Compiler Entry Point

**Files:**
- Create: `src/training/index.ts`

- [ ] **Step 1: Create compiler entry point**

```typescript
// src/training/index.ts
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { PatternTaxonomy } from './taxonomy'
import { resolvePatterns, getUnclassifiedPool } from './taxonomyResolver'
import { buildFeatureVectors, clusterByVisualSimilarity, buildContrastiveSets } from './clustering'
import { assembleRecords } from './recordAssembler'
import { exportRecords } from './exporter'
import { CompilerConfig, ExportFormat } from './types'
import {
  StyleCatalogEntry,
  PatternCatalogEntry,
  AlignmentRecord,
  SessionCatalogs,
} from '../main/types'

interface SessionData {
  sessionId: string
  sessionPath: string
  catalogs: SessionCatalogs
  alignments: AlignmentRecord[]
  frameDir: string
}

/**
 * Loads session data from a session directory.
 */
function loadSession(sessionPath: string): SessionData | null {
  const catalogDir = path.join(sessionPath, 'catalogs')

  const patternsPath = path.join(catalogDir, 'patterns.json')
  const stylesPath = path.join(catalogDir, 'styles.json')
  const qualityPath = path.join(catalogDir, 'quality.json')
  const eventsPath = path.join(catalogDir, 'events.json')
  const alignmentPath = path.join(sessionPath, 'alignment', 'alignment.json')

  if (!fs.existsSync(patternsPath) || !fs.existsSync(stylesPath)) {
    log.warn(`Skipping session ${sessionPath}: missing catalog files`)
    return null
  }

  const catalogs: SessionCatalogs = {
    patterns: JSON.parse(fs.readFileSync(patternsPath, 'utf-8')),
    styles: JSON.parse(fs.readFileSync(stylesPath, 'utf-8')),
    quality: fs.existsSync(qualityPath) ? JSON.parse(fs.readFileSync(qualityPath, 'utf-8')) : [],
    events: fs.existsSync(eventsPath) ? JSON.parse(fs.readFileSync(eventsPath, 'utf-8')) : [],
  }

  const alignments: AlignmentRecord[] = fs.existsSync(alignmentPath)
    ? JSON.parse(fs.readFileSync(alignmentPath, 'utf-8'))
    : []

  return {
    sessionId: path.basename(sessionPath),
    sessionPath,
    catalogs,
    alignments,
    frameDir: path.join(sessionPath, 'frames'),
  }
}

/**
 * Training Data Compiler — reads from accumulated session data,
 * clusters observations, resolves against taxonomy, and exports
 * training-ready records.
 */
export async function compileTrainingData(config: CompilerConfig): Promise<void> {
  log.info('=== Training Data Compiler starting ===')
  log.info(`Sessions: ${config.sessionPaths.length}, Formats: ${config.formats.join(', ')}`)

  // Step A: Load all session data
  log.info('Step A: Loading session data...')
  const sessions: SessionData[] = []
  for (const sessionPath of config.sessionPaths) {
    const session = loadSession(sessionPath)
    if (session) sessions.push(session)
  }

  if (sessions.length === 0) {
    log.error('No valid sessions found. Aborting.')
    return
  }
  log.info(`Loaded ${sessions.length} sessions`)

  // Flatten all observations across sessions
  const allObservations: Array<{
    observationId: string
    sessionId: string
    windowId: string
    screenshotPath: string
    styleFactual: any
    patternFactual: any
    vocabularyProfile: any
    alignment?: AlignmentRecord
    sourceModality: any
  }> = []

  for (const session of sessions) {
    const alignmentMap = new Map(session.alignments.map((a) => [a.windowId, a]))

    for (const style of session.catalogs.styles) {
      const pattern = session.catalogs.patterns.find(
        (p) => p.patternId === `pattern_${style.windowId}`
      )

      // Find the representative frame for this window
      const frameFiles = fs.existsSync(session.frameDir)
        ? fs.readdirSync(session.frameDir).filter((f) => f.endsWith('.png') || f.endsWith('.jpg'))
        : []
      const screenshotPath = frameFiles.length > 0
        ? path.join(session.frameDir, frameFiles[0])
        : ''

      allObservations.push({
        observationId: `${session.sessionId}_${style.windowId}`,
        sessionId: session.sessionId,
        windowId: style.windowId,
        screenshotPath,
        styleFactual: style.styleFactual,
        patternFactual: pattern?.behavior || {},
        vocabularyProfile: style.vocabularyProfile,
        alignment: alignmentMap.get(style.windowId),
        sourceModality: (style as any).sourceModality || 'visual_only',
      })
    }
  }

  log.info(`Total observations: ${allObservations.length}`)

  // Step B: Load taxonomy and resolve patterns
  log.info('Step B: Loading taxonomy and resolving patterns...')
  const taxonomy = new PatternTaxonomy()
  taxonomy.load()
  log.info(`Taxonomy loaded: ${taxonomy.getAll().length} patterns`)

  const classifications = resolvePatterns(taxonomy, allObservations)

  // Step C: Cross-session clustering
  log.info('Step C: Building feature vectors and clustering...')
  const vectors = buildFeatureVectors(allObservations)
  const clusters = clusterByVisualSimilarity(vectors, config.clusteringThreshold)
  const contrastiveSets = buildContrastiveSets(clusters, vectors)
  log.info(`Contrastive sets: ${contrastiveSets.length}`)

  // Step D: Assemble training records
  log.info('Step D: Assembling training records...')
  const records = assembleRecords(
    allObservations.map((obs) => ({
      ...obs,
      sourceModality: obs.sourceModality,
    })),
    classifications,
    contrastiveSets,
    taxonomy
  )

  // Step E: Export
  log.info('Step E: Exporting training data...')
  exportRecords(records, config.outputDir, config.formats)

  // Log unclassified pool for future taxonomy growth
  const unclassified = getUnclassifiedPool(classifications)
  if (unclassified.length > 0) {
    log.info(`${unclassified.length} observations unclassified — candidates for taxonomy growth`)
    fs.writeFileSync(
      path.join(config.outputDir, 'unclassified_pool.json'),
      JSON.stringify(unclassified, null, 2)
    )
  }

  log.info('=== Training Data Compiler complete ===')
}
```

- [ ] **Step 2: Commit**

```bash
git add src/training/index.ts
git commit -m "feat: add training data compiler entry point orchestrating full pipeline"
```
