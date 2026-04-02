# Pipeline Optimization + Training Data Compiler Design

**Date:** 2026-03-30
**Goal:** Fix the observation pipeline for full schema alignment, then build a Training Data Compiler that produces fine-tuning datasets for a VLM with LoRA that generates website designs with implemented animations and graphics.

**Target model architecture:** Vision-language model (hybrid approach C) — model receives reference screenshots + structured observation data → generates open-source pattern-classified implementation code. Structured text contains temporal/interaction signals invisible in screenshots, forcing the model to attend to both modalities.

---

## Phase 1: Observation Pipeline Fixes

### 1a. Schema Alignment Fix

**Problem:** Style nodes fail KuzuDB ingestion because the engine's Zod schema requires fields the VLM sometimes omits.

**Six problematic fields:**
- `colorProfile.gradientUsage` (string) — sometimes missing
- `typographyProfile.decorativeText` (string) — sometimes missing
- `shapeLanguage.decorativeElements` (string) — sometimes missing
- `motionStyle.recommendedDurationRangeMs` (`[number, number]`) — often omitted
- `motionStyle.recommendedEasing` (string) — often omitted
- `motionStyle.avoid` (`string[]`) — often omitted

**Solution:** Add a normalization layer between VLM output and graph ingestion in `alignmentEngine.ts`. Make these 6 fields optional in the Zod schema with defaults applied during normalization:

| Field | Default |
|---|---|
| `gradientUsage` | `"none"` |
| `decorativeText` | `"none"` |
| `decorativeElements` | `"none"` |
| `recommendedDurationRangeMs` | `[200, 600]` |
| `recommendedEasing` | `"ease-out"` |
| `avoid` | `[]` |

**Where:** New function `normalizeStyleFactual(raw: Partial<StyleFactual>): StyleFactual` in a new file `src/main/schemaNormalizer.ts`. Called in `vlmAnalyzer.ts` after JSON parse, before returning `FrameAnalysis`.

### 1b. Source Modality Tagging

**Problem:** For hybrid VLM training, the model needs to know which signals require reading the structured text (invisible in screenshot) vs which are redundant with the image.

**Solution:** Add `sourceModality` metadata to catalog entries. Four categories:

- `visual_only` — layout composition, color palette, typography style, shape language (inferable from screenshot)
- `temporal_only` — easing curves, animation duration, stagger timing, scroll trigger thresholds, recommended duration/easing (requires time-series observation)
- `interaction_only` — hover states, click responses, keyboard behavior, cursor tracking
- `hybrid` — animation trajectory, transition progress (partially visible across frame sequence, fully described in text)

**Where:** New type `SourceModality = 'visual_only' | 'temporal_only' | 'interaction_only' | 'hybrid'`. Added as a field to `PatternCatalogEntry` and `StyleCatalogEntry`. Computed in `catalogCompiler.ts` based on which data sources contributed to each field.

### 1c. Implementation Reasoning Integration

**Problem:** `buildImplementationReasoningPrompt()` exists in `vlmPrompts.ts` but isn't called in the standard pipeline. This mapping from observation → technique category is needed for training data.

**Solution:** Wire implementation reasoning into Step 5 (catalog compilation). For each pattern catalog entry, run the implementation reasoning prompt to produce a record mapping observations to technique categories (CSS transition, GSAP timeline, Framer Motion variant, intersection observer, etc.).

**Where:** Called in `catalogCompiler.ts` during pattern catalog assembly. Results stored as `implementationReasoning` field on `PatternCatalogEntry`. Uses the existing VLM text-only analysis path (no image needed, fast).

**Trade-off:** This adds VLM calls to Step 5, but they're text-only (fast, ~2-5s each) and can be batched. Worth it for training data quality.

---

## Phase 2: Training Data Compiler

A new top-level module that reads from accumulated KuzuDB graph data across sessions and produces training-ready records. Runs independently of the per-session observation pipeline.

### 2a. Pattern Taxonomy

**Seed catalog** of known open-source animation/interaction/layout patterns, stored as JSON:

```
src/training/taxonomy/
  seed/
    animation-patterns.json    # ~40 canonical patterns
    interaction-patterns.json  # ~30 patterns
    layout-patterns.json       # ~30 patterns
  learned/
    clusters.json              # organically discovered patterns
  index.ts                     # taxonomy loader + matcher
```

**Seed pattern schema:**
```typescript
interface TaxonomyPattern {
  patternId: string                    // e.g., "anim:stagger-reveal"
  name: string                         // e.g., "Stagger Reveal"
  category: 'animation' | 'interaction' | 'layout'
  subcategory: string                  // e.g., "entrance", "scroll-driven", "hover"
  signatures: {
    requiredTraits: string[]           // observable characteristics that identify this pattern
    optionalTraits: string[]           // common but not required
    excludingTraits: string[]          // traits that disqualify this pattern
  }
  openSourceImplementations: {
    library: string                    // e.g., "framer-motion", "gsap", "css-native"
    technique: string                  // e.g., "whileInView + staggerChildren"
    codeTemplate: string               // canonical implementation skeleton
  }[]
  variations: {
    name: string
    differentiator: string             // what makes this variant distinct
  }[]
}
```

**Taxonomy growth:** Unclassified observations accumulate. When a cluster of 5+ unclassified observations share similar signatures, the compiler promotes the cluster to `learned/clusters.json` with a generated pattern definition. Manual review can then promote learned patterns to seed.

### 2b. Cross-Session Similarity Clustering

**Two-level clustering from graph data:**

**Level 1 — Visual Clustering:**
- Query all Observation + Style nodes from KuzuDB
- Build feature vectors from structured data: composition profile (gridType, symmetry, density, whitespaceRatio), color profile (temperature, saturation, paletteType, contrastLevel), typography profile (hierarchyStrength, weightUsage)
- Cluster using cosine similarity on normalized feature vectors
- Threshold: similarity > 0.75 = same visual cluster
- Output: `VisualCluster[]` — groups like "dark hero sections with centered text", "card grids with image headers"

**Level 2 — Behavioral Variation:**
- Within each visual cluster, compare temporal/interaction signals: animation type, easing preference, motion character, trigger mechanism, animation density
- Identify the behavioral axes of variation within each cluster
- Output: `ContrastiveSet[]` — each set is a visual cluster annotated with its behavioral variations

**Where:** `src/training/clustering.ts`

### 2c. Pattern Taxonomy Resolution

For each observation node in the graph:

1. Extract signature traits from PatternFactual + StyleFactual + VocabularyProfile
2. Score against all taxonomy patterns using signature matching
3. If best match confidence > 0.6 → classify as that pattern
4. If 0.3-0.6 → flag as "tentative" with top-3 candidates
5. If < 0.3 → add to unclassified pool

**Where:** `src/training/taxonomyResolver.ts`

### 2d. Training Record Assembly

Each training record for the VLM fine-tuning:

```typescript
interface TrainingRecord {
  // Unique ID
  recordId: string

  // Input: what the model receives
  input: {
    referenceScreenshot: string              // path to frame image
    structuredObservation: {
      styleProfile: StyleFactual             // visual description (redundant with image — model should cross-reference)
      motionProfile: {                       // temporal-only signals (NOT in image)
        overallPace: string
        character: string
        easingPreference: string
        animationDensity: string
        playfulnessScore: number
        sophisticationScore: number
        recommendedDurationRangeMs: [number, number]
        recommendedEasing: string
      }
      interactionProfile: {                  // interaction-only signals (NOT in image)
        triggerMechanism: string
        cursorBehavior: string
        scrollBehavior: string
      }
      patternClassification: {
        taxonomyPatternId: string
        confidence: number
        variationId?: string
      }
      qualitySignals: {
        slopScore: number
        antiPatterns: string[]
        aestheticDirection: string
        intentionality: string
      }
    }
    contrastiveContext?: {
      clusterId: string
      otherObservationsInCluster: string[]   // IDs of similar-looking observations with different behavior
      behavioralAxisOfVariation: string      // what differs within this cluster
    }
  }

  // Output: what the model should generate
  output: {
    patternImplementation: {
      taxonomyPatternId: string
      library: string                        // which open-source library
      technique: string                      // which technique from that library
      codeTemplate: string                   // canonical pattern code
    }
    adaptationNotes: string                  // how to adapt canonical pattern to match this specific observation
    sourceModalityBreakdown: {
      fromScreenshot: string[]               // which aspects came from visual reference
      fromStructuredText: string[]           // which aspects required the structured observation
    }
  }

  // Metadata
  meta: {
    sessionId: string
    windowId: string
    sourceModalities: SourceModality[]
    qualityTier: 'gold' | 'silver' | 'bronze'   // based on alignment confidence + slop score
  }
}
```

**Quality tiering:**
- **Gold:** Full alignment match, slop score < 0.2, high pattern classification confidence (> 0.8), has narration
- **Silver:** Partial alignment or missing narration, slop score < 0.5, classification confidence > 0.6
- **Bronze:** Everything else that passes minimum quality bar

### 2e. Export Formats

Three formats for different training objectives:

**SFT (Supervised Fine-Tuning):**
```json
{
  "instruction": "Generate a website component matching the reference design.",
  "input": "<image> + structured observation JSON",
  "output": "pattern implementation + adaptation notes"
}
```

**DPO (Direct Preference Optimization):**
```json
{
  "prompt": "<image> + structured observation JSON",
  "chosen": "gold-tier implementation (low slop, high confidence)",
  "rejected": "bronze-tier or anti-pattern-heavy implementation"
}
```

**Contrastive Triplets:**
```json
{
  "anchor": "<image> + structured observation",
  "positive": "correct pattern implementation for THIS observation",
  "negative": "pattern implementation for a visually similar but behaviorally different observation from same cluster"
}
```

**Where:** `src/training/exporter.ts` with format-specific serializers.

---

## File Structure

```
src/
  main/
    schemaNormalizer.ts          # NEW — normalizes VLM output to match Zod schemas
    catalogCompiler.ts           # MODIFIED — adds sourceModality + implementation reasoning
    vlmAnalyzer.ts               # MODIFIED — calls normalizer after JSON parse
    alignmentEngine.ts           # MODIFIED — optional fields in Zod schemas
    types.ts                     # MODIFIED — SourceModality type, optional schema fields
  training/
    index.ts                     # Training Data Compiler entry point
    taxonomy/
      seed/
        animation-patterns.json
        interaction-patterns.json
        layout-patterns.json
      learned/
        clusters.json
      index.ts                   # Taxonomy loader + pattern matcher
    taxonomyResolver.ts          # Classifies observations against taxonomy
    clustering.ts                # Cross-session visual + behavioral clustering
    recordAssembler.ts           # Builds TrainingRecord from graph data
    exporter.ts                  # SFT / DPO / Contrastive format export
    types.ts                     # Training-specific type definitions
```

---

## Execution Order

1. **Phase 1a** — Schema normalization (unblocks Style node ingestion)
2. **Phase 1b** — Source modality tagging (metadata addition to catalogs)
3. **Phase 1c** — Implementation reasoning wiring (adds VLM calls to Step 5)
4. **Phase 2a** — Seed pattern taxonomy (JSON files + loader)
5. **Phase 2b** — Cross-session clustering (requires multiple sessions in graph)
6. **Phase 2c** — Taxonomy resolution (classifies observations)
7. **Phase 2d** — Training record assembly
8. **Phase 2e** — Export formats (SFT / DPO / Contrastive)

Steps 1a-1c can be done in parallel. Steps 2a-2e are sequential (each depends on the previous).
