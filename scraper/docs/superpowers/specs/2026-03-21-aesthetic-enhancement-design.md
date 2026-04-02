# Aesthetic Pipeline Enhancement — Design Spec

## Purpose

Incorporate Ramachandran's neuroaesthetic framework and Impeccable's design vocabulary into the VLM analysis pipeline, adding perceptual classification, anti-pattern detection, and slop scoring to produce higher-value training data.

## Source Research

`docs/aesthetic-pipeline-insights.md` — Ramachandran's 8 laws of aesthetics + Impeccable's design vocabulary system + cross-framework integration.

## Approach

- **VLM prompts:** Enhanced with perceptual vocabulary (Ramachandran) and design vocabulary (Impeccable) for richer classification
- **Anti-pattern detection:** Computed post-hoc from structured VLM output — deterministic, no extra inference
- **Slop scoring:** Composite metric from anti-pattern co-occurrence

---

## 1. Types — Additions to `src/main/types.ts`

### AntiPatternFlag

```typescript
export interface AntiPatternFlag {
  pattern: string
  category: 'typography' | 'color' | 'layout' | 'motion' | 'interaction'
  severity: 'minor' | 'moderate' | 'critical'
  evidence: string
  recommendation: string
}
```

### PerceptualProfile (VLM-classified)

```typescript
export interface PerceptualProfile {
  dominantPrinciple: 'peak_shift' | 'grouping' | 'isolation' | 'problem_solving' | 'contrast' | 'symmetry' | 'generic_viewpoint' | 'metaphor'
  peakShift: {
    target: string | null       // e.g., "typography_scale", "whitespace", "animation_duration"
    intensity: 'subtle' | 'moderate' | 'extreme'
  }
  grouping: {
    type: 'stagger' | 'grid' | 'cluster' | 'radial' | 'none'
    rhythm: 'fixed_interval' | 'accelerating' | 'decelerating' | 'random'
    count: number
  }
  isolation: {
    level: 'high' | 'medium' | 'low'
    isolatedVariable: string    // "color" | "form" | "motion" | "typography"
  }
  problemSolving: {
    framingPresent: boolean
    technique: string | null    // "scroll_reveal" | "clip_mask" | "overflow_hidden" | "blur_to_sharp" | "opacity_fade"
  }
  contrast: {
    primaryAxis: 'luminance' | 'scale' | 'motion' | 'density' | 'type' | 'temporal'
    intensity: 'subtle' | 'moderate' | 'dramatic'
  }
  symmetry: {
    type: 'bilateral' | 'radial' | 'translational' | 'none'
    breaks: string[]
  }
  coincidenceRisk: 'clean' | 'minor_near_misses' | 'suspicious_alignments'
  metaphors: string[]
}
```

### VocabularyProfile (partially VLM, partially computed)

**Data flow:** The sub-fields (`typographySystem`, `colorSystem`, `motionSystem`, `spacingSystem`) are populated from a combination of sources:
- `typographySystem.classification` → mapped from existing `StyleFactual.typographyProfile.headingClass` using the enhanced vocabulary terms. The VLM already classifies heading/body class — the enhanced prompt vocabulary just makes the classification more precise (e.g., "geometric_sans" instead of "sans-serif").
- `typographySystem.scaleRatio` → VLM-classified in Pass B (the enhanced prompt asks for type scale detection).
- `typographySystem.hierarchyStrength` → already exists in `StyleFactual.typographyProfile.hierarchyStrength`.
- `colorSystem` fields → mapped from existing `StyleFactual.colorProfile`. `tintedNeutrals` is computed by checking if the VLM reports zero-saturation grays. `paletteStrategy` → mapped from `StyleFactual.colorProfile.paletteType`.
- `motionSystem` fields → mapped from existing `StyleFactual.motionStyle`. `personality` = `motionStyle.character`, `orchestration` = derived from animation density + stagger detection.
- `spacingSystem` fields → mapped from existing `StyleFactual.compositionProfile`. `densityClass` = `compositionProfile.density`, `breathingRoom` = `compositionProfile.whitespaceRatio`.
- `aestheticDirection` → computed by `classifyAestheticDirection()` in the anti-pattern detector from the aggregate of all style fields.
- `slopScore` + `antiPatternFlags` → computed by anti-pattern detector post-hoc.

The `enrichFrameAnalysis()` function in the anti-pattern detector constructs the full `VocabularyProfile` by reading from `FrameAnalysis.styleFactual` (existing fields) + `FrameAnalysis.patternFactual` (for motion/animation data) and computing the derived fields.

```typescript
export interface VocabularyProfile {
  aestheticDirection: {
    primary: string             // from Impeccable's 11 directions
    secondary?: string
    intentionality: 'committed' | 'moderate' | 'uncommitted'
  }
  slopScore: number             // 0-1, composite of anti-pattern co-occurrence
  antiPatternFlags: AntiPatternFlag[]
  typographySystem: {
    classification: string      // "geometric_sans" | "humanist_sans" | etc. — mapped from StyleFactual.typographyProfile.headingClass
    scaleRatio: number | null   // VLM-classified in enhanced Pass B
    hierarchyStrength: 'strong' | 'moderate' | 'weak' | 'flat'  // from StyleFactual
    advancedFeatures: string[]  // VLM-classified in enhanced Pass B
  }
  colorSystem: {
    tintedNeutrals: boolean     // computed: are grays at saturation 0?
    paletteStrategy: string     // mapped from StyleFactual.colorProfile.paletteType
    darkModeQuality: 'redesigned' | 'inverted' | 'none'  // VLM-classified
  }
  motionSystem: {
    personality: string         // mapped from StyleFactual.motionStyle.character
    orchestration: string       // derived from animation density + stagger detection
    reducedMotionCompliant: boolean  // VLM-classified
  }
  spacingSystem: {
    gridBase: number | null     // VLM-classified
    densityClass: string        // mapped from StyleFactual.compositionProfile.density
    breathingRoom: 'generous' | 'adequate' | 'tight' | 'cramped'  // mapped from whitespaceRatio
  }
}
```

### FrameAnalysis extension

Add optional fields to existing `FrameAnalysis`:
```typescript
perceptualProfile?: PerceptualProfile
vocabularyProfile?: VocabularyProfile
```

### AlignmentRecord extension

Add optional field to existing `AlignmentRecord`:
```typescript
perceptualAlignment?: {
  humanPrinciple: string | null    // Ramachandran principle detected in narration
  vlmPrinciple: string | null      // dominant principle from VLM's perceptualProfile
  match: boolean
  bridgeExplanation?: string       // e.g., "Human 'feels calm' maps to isolation:high"
}
```

### PatternFactual extension

Add optional grouping/framing fields:
```typescript
grouping?: {
  type: 'stagger' | 'grid' | 'cluster' | 'radial' | 'none'
  rhythm: 'fixed_interval' | 'accelerating' | 'decelerating' | 'random'
  staggerMs?: number
  count: number
  confirmationSignal: boolean   // do elements share visual properties?
}
framing?: {
  technique: string | null
  completeness: number          // 0-100, % visible before interaction
  trigger: string | null        // "scroll" | "hover" | "click" | "time" | "intersection"
  progressive: boolean          // all-at-once vs staged reveal
}
```

---

## 2. VLM Prompt Enhancements — `src/main/vlmPrompts.ts`

### Pass B (style analysis) — append after existing prompt

```
PERCEPTUAL ANALYSIS — Classify the following:

Which Ramachandran principle is MOST active in this composition?
- Peak Shift: Is one property clearly exaggerated beyond functional necessity?
- Grouping: Are repeated elements creating pattern-completion pleasure?
- Isolation: Has the designer stripped away variables to focus attention?
- Problem Solving: Is something partially hidden, inviting completion?
- Contrast: Are strong boundaries (light/dark, big/small, moving/still) creating focal points?
- Symmetry: Is the layout balanced? Where is balance broken?
- Generic Viewpoint: Are alignments precise, or are there suspicious near-misses?
- Metaphor: Does any element reference a physical-world process or material?

Output as "perceptualProfile" in the factual response.

DESIGN VOCABULARY — Use these terms:

Typography: geometric sans | humanist sans | neo-grotesque | transitional serif | modern serif | slab serif | display | monospace | variable
Type scale: minor second (1.067) | major second (1.125) | minor third (1.2) | major third (1.25) | perfect fourth (1.333) | golden ratio (1.618)
Color strategy: monochromatic | analogous | complementary | split-complementary | triadic
Motion personality: mechanical | organic | elastic | fluid | snappy
Density: sparse | balanced | dense | packed
Easing: ease-in (arriving) | ease-out (departing) | ease-in-out (morphing) | spring | linear | steps

Aesthetic direction (classify the site's commitment):
brutally minimal | maximalist chaos | retro-futuristic | organic/natural | luxury/refined | playful/toy-like | editorial/magazine | brutalist/raw | art deco/geometric | soft/pastel | industrial/utilitarian

Rate intentionality: committed (far from center) | moderate | uncommitted (generic defaults)

ANTI-PATTERN CHECK — Flag if detected (include in factual output as "antiPatternFlags"):
- AI Palette (cyan-on-dark, purple-to-blue gradient, neon accents)
- Generic font (Inter, Roboto, Arial, Open Sans with no design justification)
- Untinted neutrals (pure #000, #fff, or zero-saturation grays)
- Nested containers (cards in cards, borders on borders)
- Flat hierarchy (all buttons primary, uniform font weight, no type scale)
- Bounce easing on multiple elements
- Simultaneous animation (no stagger, no hierarchy)
```

### Pass A (pattern analysis) — append to factual section

```
GROUPING ANALYSIS ("grouping" in factual output):
If repeated elements are visible, classify:
- grouping_type: stagger | grid | cluster | radial | none
- grouping_rhythm: fixed_interval | accelerating | decelerating | random
- stagger_ms: estimated delay between sequential appearances
- grouping_count: number of elements in the group
- confirmation_signal: do elements share visual properties (size, color, shape)?

FRAMING ANALYSIS ("framing" in factual output):
If content is partially hidden or progressively revealed:
- framing_technique: scroll_reveal | clip_mask | overflow_hidden | blur_to_sharp | opacity_fade | text_truncation | none
- framing_completeness: 0-100, percentage visible before interaction
- framing_trigger: scroll | hover | click | time | intersection
- progressive: is the reveal staged or all-at-once?
```

### Claim extraction prompt — append

```
PERCEPTUAL LENS — If the narration references any of these, tag the claim:
- Isolation: "stripped away", "minimal", "focused", "restrained"
- Accent/Peak Shift: "exaggerated", "bold", "dramatic", "pushed"
- Grouping: "rhythm", "stagger", "cascade", "sequence"
- Framing: "reveal", "hidden", "peek", "anticipation"
- Contrast: "stark", "boundary", "focal point", "dramatic"
- Symmetry: "balanced", "centered", "broken", "off-center"
- Metaphor: "feels like", "reminds me of", "physical", "material"

Prefix perceptual claims with "perceptual:" (e.g., "perceptual:isolation — single animation on still page")
```

---

## 3. Anti-Pattern Detector — New module `src/main/antiPatternDetector.ts`

Pure function module. No VLM calls, no subprocess. Takes structured VLM output, returns enrichment.

### Public API

```typescript
export function detectAntiPatterns(style: StyleFactual, pattern: PatternFactual): AntiPatternFlag[]
export function computeSlopScore(flags: AntiPatternFlag[]): number
export function classifyAestheticDirection(style: StyleFactual): VocabularyProfile['aestheticDirection']
export function enrichFrameAnalysis(analysis: FrameAnalysis): FrameAnalysis
```

### Anti-Pattern Detection Rules

17 rules derived from research doc §3.4:

**Typography (4):**
- `generic_font_default` — VLM reports common default fonts → minor
- `lazy_monospace` — monospace outside code context → minor
- `template_icon_heading` — repeated icon+heading pattern → minor
- `flat_type_hierarchy` — hierarchyStrength === 'flat' or 'weak' → moderate

**Color (5):**
- `washed_out_text` — gray text on chromatic background → moderate
- `untinted_neutrals` — pure black/white detected → minor
- `ai_default_palette` — cyan + purple + neon on dark → critical
- `tailwind_default_primary` — specific indigo hex → minor
- `untinted_grays` — zero-saturation grays → minor

**Layout (4):**
- `over_nested_containers` — cards inside cards → moderate
- `template_three_column` — 3 equal columns with uniform children → minor
- `flat_button_hierarchy` — all buttons same style → moderate
- `redundant_content` — heading restates first paragraph → minor

**Motion (4):**
- `gratuitous_bounce` — bounce easing on >2 elements → moderate
- `simultaneous_animation_flood` — all animations start within 100ms → moderate
- `decorative_motion` — animation on elements with no state change or scroll correlation → moderate
- `flat_timing` — all durations within 50ms of each other → minor

### Slop Score Computation

Weighted composite:
- Each `critical` flag: +0.3
- Each `moderate` flag: +0.15
- Each `minor` flag: +0.05
- Cap at 1.0
- 3+ flags of any severity from different categories: +0.1 bonus (cluster penalty)

### Aesthetic Direction Classification

Map from VLM's style analysis to Impeccable's 11 directions:
- Check motionStyle, colorProfile, typographyProfile, compositionProfile, shapeLanguage
- If multiple signals point to one direction (e.g., sparse + muted + serif → luxury/refined), classify with `committed`
- If signals are mixed or generic, classify with `uncommitted`

---

## 4. Pipeline Integration

### VLM Analyzer changes

In `vlmAnalyzer.ts`, after parsing VLM output:
1. Extract `perceptualProfile` from Pass B response (VLM-classified)
2. Call `enrichFrameAnalysis()` from anti-pattern detector to compute `vocabularyProfile` (including slop score and flags)
3. Store both on the `FrameAnalysis` object

### Catalog Compiler changes

In `catalogCompiler.ts`:
- `StyleCatalogEntry` now includes `perceptualProfile` and `vocabularyProfile`
- `compilePatterns()` extracts grouping/framing data from `patternFactual`
- `compileQuality()` includes `slopScore` as a quality metric

### Alignment Engine changes

In `alignmentEngine.ts`:
- Add `perceptual:` to the claim prefix filter list (alongside `pattern:`, `art_ref:`, `color:`, `mood:`, `quality:`)
- In `compareSignals()`, extract `perceptual:` claims and map them to Ramachandran principles
- Compare human's perceptual principle against VLM's `perceptualProfile.dominantPrinciple`
- Populate `perceptualAlignment` on the `AlignmentRecord` (type added in Section 1)
- Use the subjective→perceptual mapping table from research doc §4.3:
  - "feels calm" → isolation:high
  - "something feels off" → coincidence violations
  - "this is beautiful" → check dominant principle
  - "feels cheap" → slop score > 0.7
  - "bold" → peak shift:extreme
  - "draws me in" → problem solving:framing active

---

## 5. What's NOT Included

- No model fine-tuning or dataset downloads
- No OCR for text content analysis (Domain 7 from research doc)
- No golden ratio detection (too noisy for VLM, better as future computed pass)
- No OKLCH vs sRGB detection (requires computed style extraction, not visual analysis)
- No `fluidSizing` detection (clamp() detection requires computed style extraction)

## 6. Cleanup (included in this work)

- Remove `compileDataset()` method from `fileManager.ts` — leftover v1 code that reads from `analysis/pattern/` expecting a `caption` field
