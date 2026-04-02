// src/main/vlmPrompts.ts

export interface AbsenceSignal {
  absent: string
  designSignal: string
}

export interface VlmPromptSet {
  version: string
  unifiedAnalysis: string
  claimExtraction: string
  batchClaimExtraction: string
  devtoolsCodeReading: string
  absenceTaxonomy: AbsenceSignal[]
}

export const ABSENCE_TAXONOMY: AbsenceSignal[] = [
  { absent: 'No animations at all', designSignal: 'Intentional restraint OR technical limitation' },
  { absent: 'No hover states', designSignal: 'Mobile-first design OR brutalist aesthetic' },
  { absent: 'No gradients', designSignal: 'Flat design commitment OR production efficiency' },
  { absent: 'No border-radius', designSignal: 'Geometric/sharp aesthetic choice' },
  { absent: 'No shadows', designSignal: 'Flat design OR minimalist intent' },
  { absent: 'No images', designSignal: 'Typography-first OR loading state' },
  { absent: 'No color (monochrome)', designSignal: 'Editorial gravitas OR accessibility focus' },
  { absent: 'No custom cursor', designSignal: 'Conventional UX OR intentional invisibility' },
  { absent: 'No scroll animations', designSignal: 'Performance priority OR static content design' },
  { absent: 'No loading animation', designSignal: 'Fast enough to not need one OR oversight' },
  { absent: 'No footer', designSignal: 'Single-page app OR infinite scroll' },
  { absent: 'No navigation', designSignal: 'Immersive experience OR single-purpose page' },
  { absent: 'No decorative elements', designSignal: 'Swiss/modernist influence — function over form' },
  { absent: 'No movement during idle', designSignal: 'Calm, trusting design vs attention-seeking' },
]

const ABSENCE_TABLE = ABSENCE_TAXONOMY
  .map(s => `- ${s.absent} → ${s.designSignal}`)
  .join('\n')

const STYLE_VOCABULARY = `Art movements: Swiss Modernism | Bauhaus | Art Deco | Art Nouveau | De Stijl | Constructivism | Minimalism | Maximalism | Mid-Century Modern | Wabi-sabi | Pop Art
Digital: Brutalism | Glassmorphism | Neomorphism | Flat Design | Material Design | Skeuomorphism | Vaporwave | Cyberpunk | Organic Modernism
Typography: geometric sans | humanist sans | neo-grotesque | transitional serif | modern serif | slab serif | display | monospace | variable
Color: monochromatic | analogous | complementary | split-complementary | triadic
Motion: mechanical | organic | elastic | fluid | snappy
Density: sparse | balanced | dense | packed
Easing: ease-in | ease-out | ease-in-out | spring | linear | steps
Aesthetic direction: brutally minimal | maximalist chaos | retro-futuristic | organic/natural | luxury/refined | playful/toy-like | editorial/magazine | brutalist/raw | art deco/geometric | soft/pastel | industrial/utilitarian`

/**
 * UNIFIED PROMPT — merges pattern + style analysis into a single VLM pass.
 * This halves inference time per frame.
 *
 * Output structure: { "pattern": { "factual": {...}, "poetic": {...} }, "style": { "factual": {...}, "poetic": {...} } }
 */
export const PROMPTS: VlmPromptSet = {
  version: '3.0.0',

  unifiedAnalysis: `Analyze this screenshot. Return a single JSON with two top-level keys: "pattern" and "style".

Context: cursor={{cursor}} | scroll={{scroll}} | animations={{animations}} | devtools={{devtools}}

═══ PATTERN ANALYSIS (key: "pattern") ═══

"pattern.factual":
- "elementsPresent": array of objects, each: { "type": element type (button/nav/hero/card/text/image/icon/form/modal/loader/divider/background), "count": number, "state": "static"|"animating"|"transitioning", "position": description }. Do NOT use freeform strings — every entry MUST be a typed object.
- "elementsAbsent": what is NOT present. You MUST list 3+ absences. Reference:
${ABSENCE_TABLE}
- "activeTransitions": for each animation — from/current/to values, progress %, easing behavior
- "colorState": classify current color state (no hex values)
- "cursor": position, element, cursor style, hover state
- "deltaFromPreviousFrame": what changed
- "grouping": { "grouping_type": stagger|grid|cluster|radial|none, "grouping_rhythm": fixed_interval|accelerating|decelerating|random, "stagger_ms": number|null, "grouping_count": number, "confirmation_signal": boolean } — IMPORTANT: use the EXACT field names shown (grouping_type, NOT type)
- "framing": { "framing_technique": string|null, "framing_completeness": 0-1, "framing_trigger": string|null, "progressive": boolean } — IMPORTANT: use the EXACT field names shown (framing_technique, NOT technique)
- "devtoolsDetectedInFrame": boolean

"pattern.poetic":
- "sceneMetaphor": what physical space or experience this evokes
- "rhythmDescription": timing compared to music/breathing/nature
- "motionCharacter": movement quality — confident/tentative, playful/serious
- "whatIsAbsentAndWhyItMatters": what silence communicates
- "colorPoetry": quality of light
- "culturalParallel": art movement/designer/architect/musician reference

═══ STYLE ANALYSIS (key: "style") ═══

"style.factual":
- "primaryMovement": closest art movement from: ${STYLE_VOCABULARY} — NEVER return "unknown". If the design movement is unclear, return the CLOSEST PLAUSIBLE movement with confidence below 0.5. Even minimal or dark frames have a movement (e.g. Minimalism, Brutalism, Flat Design).
- "secondaryInfluences": array
- "eraFeel": what era
- "confidence": 0-1
- "colorProfile": { temperature, saturation, paletteType, dominantTone, contrastLevel, mood }
- "typographyProfile": { headingClass, bodyClass, hierarchyStrength, weightUsage, spacingCharacter }
- "compositionProfile": { gridType, symmetry, density, whitespaceRatio, rhythm, focalStrategy, depthCues }
- "shapeLanguage": { corners, lineWeight, organicVsGeometric, iconStyle }
- "motionStyle": { overallPace, character, easingPreference, animationDensity, playfulnessScore(1-10), sophisticationScore(1-10) }
- "artReference": { closestMovements, referenceFigures, reasoning }
- "perceptualProfile": which Ramachandran principle is most active — Peak Shift | Grouping | Isolation | Problem Solving | Contrast | Symmetry | Generic Viewpoint | Metaphor
- "antiPatternFlags": flag if detected — AI Palette, Generic font, Untinted neutrals, Nested containers, Flat hierarchy, Bounce easing everywhere, Simultaneous animation, Decorative-only animation

"style.poetic":
- "personality": if this were a person/room
- "musicAnalogy": genre and tempo
- "emotionPriority": trust/excitement/calm/authority/playfulness/intimacy
- "culturalParallel": art movement mapping

No hex colors, font names, or brand identifiers. Respond ONLY with valid JSON.`,

  claimExtraction: `Extract structured claims from this narration transcript about a website's UI/UX.

Each claim MUST be prefixed with its type. Valid prefixes: pattern:, quality:, art_ref:, color:, mood:, technique:, perceptual:

## Examples

Transcript: "This hero section uses a staggered fade-in with spring easing, very playful"
Answer: {"detectedMode": "pattern_description", "keyClaims": ["pattern: staggered fade-in", "technique: spring easing", "mood: playful"]}

Transcript: "The colors here are really muted and elegant, reminds me of a Dieter Rams product page"
Answer: {"detectedMode": "intent_judgment", "keyClaims": ["color: muted palette", "mood: elegant", "art_ref: Dieter Rams minimalism"]}

Transcript: "Unlike the previous site this one actually has scroll-triggered animations and the typography hierarchy is much stronger"
Answer: {"detectedMode": "comparison", "keyClaims": ["pattern: scroll-triggered animations", "quality: strong typography hierarchy", "technique: scroll trigger"]}

Now extract claims from:
Transcript: "{{narration}}"

Respond with JSON: {"detectedMode": "pattern_description"|"intent_judgment"|"comparison", "keyClaims": [...]}
IMPORTANT: Always extract at least one claim if the narration mentions ANY visual, motion, color, or design aspect. Respond ONLY with valid JSON.`,

  batchClaimExtraction: `Extract structured claims from each narration segment about website UI/UX. Each claim must be prefixed: pattern:, quality:, art_ref:, color:, mood:, technique:, perceptual:

Example input: [w_0010]: "The animation has a nice bounce effect with a purple gradient background"
Example output: [{"id": "w_0010", "detectedMode": "pattern_description", "keyClaims": ["pattern: bounce animation", "color: purple gradient", "technique: bounce easing"]}]

IMPORTANT: Always extract at least one claim per segment if the narration mentions ANY visual, motion, color, or design aspect.

Segments:
{{segments}}

Respond with a JSON array. Each entry: {"id": "segment_id", "detectedMode": "pattern_description"|"intent_judgment"|"comparison", "keyClaims": [...]}
Respond ONLY with valid JSON array.`,

  devtoolsCodeReading: `
[DEVTOOLS VISIBLE]: Read the styles/code shown. Classify:
- Animation engine: CSS transition | CSS @keyframes | Web Animations API | requestAnimationFrame | JS library
- Trigger: IntersectionObserver | scroll listener | CSS pseudo-class | MutationObserver | user event
- Easing: linear | cubic-bezier | step | spring | lerp
- Property strategy: transform-only GPU | opacity+transform | layout properties | clip-path | filter
- Performance tier: compositor-only | main thread | layout thrashing
- Coordination: single | stagger | scroll-linked | cursor-linked

Add "devtoolsTechniqueAnalysis" key to pattern.factual.`,

  absenceTaxonomy: ABSENCE_TAXONOMY,
}

/**
 * Build unified analysis prompt (single pass for both pattern + style).
 */
export function buildUnifiedPrompt(context: {
  cursor?: string
  scroll?: string
  animations?: string
  devtools?: boolean
}): string {
  let prompt = PROMPTS.unifiedAnalysis
    .replace('{{cursor}}', context.cursor || 'not tracked')
    .replace('{{scroll}}', context.scroll || 'not tracked')
    .replace('{{animations}}', context.animations || 'none detected')
    .replace('{{devtools}}', String(context.devtools || false))

  if (context.devtools) {
    prompt += PROMPTS.devtoolsCodeReading
  }

  return prompt
}

// Keep backward compat for any code still using old functions
export function buildPatternPrompt(context: {
  cursor?: string
  scroll?: string
  animations?: string
  devtools?: boolean
}): string {
  return buildUnifiedPrompt(context)
}

export function buildStylePrompt(): string {
  return PROMPTS.unifiedAnalysis // Fallback
}

/**
 * Build a claim extraction prompt with narration substituted.
 */
export function buildClaimPrompt(narration: string): string {
  return PROMPTS.claimExtraction.replace('{{narration}}', narration)
}

/**
 * Build a batch claim extraction prompt for multiple narration segments.
 */
export function buildBatchClaimPrompt(
  segments: Array<{ id: string; narration: string }>
): string {
  const segmentText = segments
    .map((s) => `[${s.id}]: "${s.narration}"`)
    .join('\n')
  return PROMPTS.batchClaimExtraction.replace('{{segments}}', segmentText)
}

// ─── v4 Enrichment Prompts ───

/**
 * Perceptual profile extraction — dedicated prompt for Ramachandran principles.
 * Used when the unified analysis doesn't capture enough perceptual detail.
 */
export const PERCEPTUAL_PROFILE_PROMPT = `Analyze the perceptual experience of this screenshot using Ramachandran's neuroaesthetic principles.

For each principle, assess its presence and strength:

1. **Peak Shift** — Is any visual property exaggerated beyond functional need? (oversized type, extreme whitespace, saturated accent)
2. **Grouping** — How are elements clustered? What rhythm does the grouping create? (stagger, grid, cluster, radial)
3. **Isolation** — Is attention directed by isolating a single variable? (one color in monochrome, one moving element in stillness)
4. **Problem Solving** — Does the design create visual puzzles? (progressive disclosure, hidden navigation, reveal-on-scroll)
5. **Contrast** — What is the primary contrast axis? (luminance, scale, motion, density, temporal)
6. **Symmetry** — Is symmetry used or deliberately broken? What do the breaks communicate?
7. **Generic Viewpoint** — Does the composition avoid ambiguous arrangements? Or deliberately create them?
8. **Metaphor** — What non-digital experience does this evoke? (architecture, nature, music, craft)

Return JSON:
{
  "dominantPrinciple": "peak_shift|grouping|isolation|problem_solving|contrast|symmetry|generic_viewpoint|metaphor",
  "peakShift": { "target": string|null, "intensity": "subtle|moderate|extreme" },
  "grouping": { "type": "stagger|grid|cluster|radial|none", "rhythm": "fixed_interval|accelerating|decelerating|random", "count": number },
  "isolation": { "level": "high|medium|low", "isolatedVariable": string },
  "problemSolving": { "framingPresent": boolean, "technique": string|null },
  "contrast": { "primaryAxis": "luminance|scale|motion|density|type|temporal", "intensity": "subtle|moderate|dramatic" },
  "symmetry": { "type": "bilateral|radial|translational|none", "breaks": [string] },
  "coincidenceRisk": "clean|minor_near_misses|suspicious_alignments",
  "metaphors": [string]
}

Respond ONLY with valid JSON.`

/**
 * Implementation reasoning prompt — asks VLM to analyze HOW to build what it observes.
 * Used in enrichment step to map observations to code implementation approaches.
 */
export function buildImplementationReasoningPrompt(context: {
  patternDescription: string
  detectedFramework?: string
  techniqueAnalysis?: string
}): string {
  return `Given this observed UI pattern, reason about implementation approaches.

Observed pattern: ${context.patternDescription}
${context.detectedFramework ? `Detected framework: ${context.detectedFramework}` : ''}
${context.techniqueAnalysis ? `Technique analysis: ${context.techniqueAnalysis}` : ''}

For this pattern, provide:
1. The most likely implementation approach (what framework/API/technique)
2. Two alternative approaches with different tradeoffs
3. For each approach: what aesthetic qualities it preserves or sacrifices

Return JSON:
{
  "detectedApproach": {
    "framework": string,
    "technique": string,
    "evidence": string
  },
  "alternativeApproaches": [
    {
      "framework": string,
      "technique": string,
      "tradeoff": string,
      "aestheticFit": string
    }
  ],
  "recommendedApproach": {
    "framework": string,
    "rationale": string
  }
}

Respond ONLY with valid JSON.`
}

/**
 * Comparison prompt — generates grounded comparisons against known design movements/patterns.
 * Used when knowledge base context is available (engine-side enrichment).
 */
export function buildComparisonPrompt(context: {
  windowAnalysis: string
  knowledgeBaseContext: string
  previousSessions?: string
}): string {
  return `Compare this observation against the provided design knowledge context.

Current observation:
${context.windowAnalysis}

Knowledge base context (movements, patterns, vocabulary):
${context.knowledgeBaseContext}

${context.previousSessions ? `Previously observed sessions:\n${context.previousSessions}` : ''}

Produce a grounded comparison:
1. Which movements from the knowledge base does this relate to? How strongly? What evidence?
2. Which structural patterns match? Are they variants, inversions, or direct matches?
3. If previous sessions are provided: what is shared and what diverges?

Return JSON:
{
  "relatedMovements": [
    { "movement": string, "relationship": "primary|secondary|trace", "evidence": string, "firstPrinciple": string }
  ],
  "patternParallels": [
    { "patternId": string, "relationship": "similar_to|variant_of|inverts", "explanation": string }
  ],
  "crossSessionLinks": [
    { "sessionId": string, "similarity": string, "divergence": string }
  ]
}

Respond ONLY with valid JSON.`
}

/**
 * Contrastive negation prompt — generates "what this is NOT" from observation + ontology.
 * Used for DPO hard negative generation in the engine.
 */
export function buildContrastiveNegationPrompt(context: {
  observation: string
  ontologyContrasts: string
}): string {
  return `Given this design observation and the ontology's contrast relationships, generate explicit negation statements.

Observation:
${context.observation}

Ontology contrasts (what this movement/pattern is NOT):
${context.ontologyContrasts}

For each contrast, generate:
1. A natural-language negation statement ("This is X, not Y, because...")
2. A plausible-but-wrong description that someone might confuse with the observation

Return JSON:
{
  "negations": [
    {
      "observedConcept": string,
      "negatedConcept": string,
      "contrastDimension": string,
      "negationStatement": string
    }
  ],
  "hardNegatives": [
    {
      "correctDescription": string,
      "plausibleWrongDescription": string,
      "errorType": "wrong_movement|wrong_intent|wrong_technique|wrong_emotion",
      "errorExplanation": string
    }
  ]
}

Respond ONLY with valid JSON.`
}
