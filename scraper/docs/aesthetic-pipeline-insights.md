# Aesthetic Pipeline Insights — Living Research Document

> **Purpose:** Research insights for model fine-tuning vocabulary, VLM prompt engineering, and pattern classification guidelines. These two frameworks — Ramachandran's neuroaesthetics and Impeccable's design vocabulary — serve as enhancement layers for the scraper's analysis pipeline.
>
> **Last updated:** 2026-03-21
> **Patch target:** specv2-alignment-design

---

## 1. The Two Enhancement Layers

The scraper's VLM analysis pipeline currently classifies patterns by art movement (Swiss Modernism, Bauhaus, etc.) and design properties (color temperature, typography class, shape language). Two external frameworks fill critical gaps:

**Ramachandran provides the WHY** — neuroscience explains why certain visual patterns trigger aesthetic responses. This gives the pipeline a perceptual classification layer that bridges objective observation ("low animation density") and subjective human narration ("this feels calm"). Without a why-layer, the alignment engine (Step 4) can only match surface descriptions, not perceptual intent.

**Impeccable provides the WHAT TO SAY** — a curated design vocabulary that unlocks AI capability already present but unreachable through generic prompts. Impeccable proved that vocabulary injection alone produces 59% quality improvement in design output (Tessl benchmarks, 0.82/1.00 aggregate, 1.59x over baseline). The same principle applies to VLM prompts: better vocabulary in Pass B = better style classification without model fine-tuning.

---

## 2. Ramachandran's Neuroaesthetic Framework

### 2.1 Origin and Scientific Basis

V.S. Ramachandran (UCSD) and William Hirstein published "The Science of Art: A Neurological Theory of Aesthetic Experience" (1999), expanded in *The Tell-Tale Brain* (2010). Their central claim: aesthetic experience is not subjective preference — it's rooted in how the brain's visual processing system rewards certain patterns. The visual cortex evolved pattern-detection heuristics for survival (defeating camouflage, identifying threats, recognizing kin). Art and design exploit these same neural circuits.

Ramachandran proposed that artists — consciously or unconsciously — deploy heuristics that "optimally titillate the visual areas of the brain." Each law has a neurological basis tied to specific visual processing mechanisms.

### 2.2 The Eight Original Laws + Practitioner Extensions

#### Law 1: Peak Shift (The Accent)

**Neural mechanism:** If a rat is rewarded for discriminating a rectangle from a square, it responds *even more vigorously* to a rectangle that is longer and skinnier than the prototype. The brain doesn't just learn to recognize — it learns to prefer exaggerated versions of the distinguishing feature. A caricature triggers a stronger neural response than a photograph because it amplifies what makes a face *that face* — the difference signal is maximized.

**Design application:** If a brand's personality is "calm authority," pushing whitespace and slow easing *further than feels necessary* is what makes it register. The exaggeration IS the signal. In web animation: a scale transform of 1.05 is invisible, 1.2 is noticed, 1.5+ is the accent. The peak shift is where the design becomes memorable rather than merely competent.

**Pipeline integration — Pass B prompt vocabulary:**
- `accent_target`: What single property is exaggerated? (typography_scale, whitespace, color_saturation, animation_duration, border_radius, shadow_depth)
- `accent_intensity`: subtle (1.1-1.3x normal), moderate (1.3-2x), extreme (2x+)
- `accent_consistency`: Does the exaggeration carry across the whole page or appear only in hero sections?

**Detection signals:**
- CSS property values that are statistical outliers for their category (font-size > 72px for body text, padding > 120px, animation-duration > 2s for UI transitions)
- Single dominant visual variable that deviates from all others
- Caricature effect: the gap between this site's treatment and the "average" treatment of that element type

#### Law 2: Perceptual Grouping and Binding

**Neural mechanism:** The brain evolved to defeat camouflage by clustering similar elements — the "lion hidden behind foliage" problem. Grouping disparate yellow splotches into a single lion shape has obvious survival value. The visual system finds *pleasure* in successfully grouping, because the reward circuit reinforces the behavior that keeps you alive. This is why staggered card reveals feel satisfying — each new card confirms the pattern the brain is already building, and each confirmation is a small dopamine hit.

**Design application:** Card grids, list animations, gallery reveals, and any repeated-element pattern exploit grouping. The stagger timing is not an animation detail — it IS the design. The brain's grouping reflex means that elements appearing in sequence are perceived as more intentional, more designed, than elements appearing simultaneously.

**Pipeline integration — Pass A pattern detection:**
- `grouping_type`: stagger | grid | cluster | radial | none
- `grouping_rhythm`: fixed_interval | accelerating | decelerating | random
- `stagger_ms`: measured delay between sequential element appearances
- `grouping_count`: number of elements participating in the group
- `grouping_confirmation`: does each element share visual properties (size, color, shape) confirming group membership?

**Detection signals:**
- Multiple `animation_start` events with sequential timing (stagger_ms > 0)
- `intersection_fire` events with consistent spacing
- Repeated DOM elements with matching class patterns
- CSS Grid/Flexbox with uniform children

#### Law 3: Isolation of a Single Visual Cue

**Neural mechanism:** When the artist emphasizes a single source of information — color, form, or motion — and deliberately plays down or deletes other sources, the brain can allocate all its limited attentional resources to that one modality. An outline drawing is more aesthetically striking than a detailed photograph because form is isolated from texture, color, shading, and context. The isolation allows the brain's form-processing module to operate without competition.

**Design application:** This directly validates the "observation of absence" concept in the spec. A single animation on a still page is more powerful than twelve things moving at once — the stillness CREATES the accent. Every absence in the spec's 14-row taxonomy is an Isolation choice: no shadows = full commitment to the 2D plane; no color = forces accent through typography weight alone; no ambient motion = calm, trusting presence.

**Pipeline integration — absence-as-isolation reframing:**

| Absence Signal | Isolation Reading | What's Being Isolated |
|---|---|---|
| No animations at all | Maximum isolation | Static composition: typography, color, spatial rhythm |
| No hover states | Interaction isolation | Content over interactivity; reading over exploring |
| No gradients | Depth isolation | Shape and edge; flat plane commitment |
| No border-radius | Geometry isolation | Sharp angles; mathematical precision over organic warmth |
| No shadows | Complete 2D isolation | Pure surface; eliminates all depth cues |
| No images | Typography isolation | Words as the sole visual material |
| No color (monochrome) | Tonal isolation | Forces accent through weight, size, spacing only |
| No custom cursor | Input isolation | Conventional UX; tool over toy |
| No scroll animations | Temporal isolation | All information simultaneously present; no choreography |
| No loading animation | Confidence isolation | Speed as design signal; no need to entertain during wait |
| No footer | Spatial isolation | Contained experience; no escape hatch |
| No navigation | Journey isolation | Single-purpose immersion |
| No decorative elements | Content isolation | Swiss/modernist: function IS form |
| No ambient motion | Stillness isolation | Calm, trusting; no attention competition |

**Detection signals:**
- `elementsAbsent` array length (more absences = higher isolation)
- Single-animation-on-page detection (isolation + accent combo)
- Whitespace ratio analysis (high whitespace = spatial isolation)
- Animation density scoring (animations per viewport area)

#### Law 4: Perceptual Problem Solving (Framing)

**Neural mechanism:** Discovering a signal in noise is rewarding in itself — the visual system continually inputs to the limbic system, producing a continuous reward during the "solving" process. A nude behind a veil is more appealing than full visibility because the brain must imagine the rest, and that imagination process is pleasurable. Completion, extrapolation, and search are not cognitive work the brain resents — they are intrinsically rewarding activities the brain seeks out.

**Design application:** Partially hiding something is more compelling than fully revealing it. This is why peek-reveal scroll animations, masked content reveals, clip-path transitions, and overflow:hidden with controlled scrolling feel engaging — they exploit the brain's completion reflex. The moment of reveal is the dopamine peak, but the *anticipation* (the problem-solving) is where engagement lives.

**Pipeline integration — Pass A pattern classification:**
- `framing_technique`: scroll_reveal | clip_mask | overflow_hidden | parallax_depth | blur_to_sharp | opacity_fade | text_truncation | none
- `framing_completeness`: What percentage of the element is visible before interaction? (0-100)
- `framing_trigger`: scroll | hover | click | time | intersection
- `reveal_sequence`: Does the reveal happen all at once or progressively?

**Detection signals:**
- `intersection_fire` events with partial thresholds (not 0/1 but 0.25, 0.5, 0.75)
- CSS `clip-path` or `overflow: hidden` with scroll-linked transforms
- Elements with `opacity: 0` that transition on scroll
- Content that changes state based on scroll position

#### Law 5: Contrast Extraction

**Neural mechanism:** Cells in the earliest stages of visual processing respond most strongly to edges — regions of change, not homogeneous areas. Information in the Shannon sense exists mainly at boundaries. What cells find "interesting" is also what the organism finds interesting. Contrast is inherently attention-grabbing and, by extension, rewarding.

**Design application:** High contrast isn't just about accessibility (WCAG ratios). It's about neurological salience. A dark background with a single bright element creates an irresistible focal point because the contrast boundary itself generates neural activity. This applies to contrast in every dimension: light/dark, large/small, static/animated, sparse/dense, geometric/organic.

**Pipeline integration — multi-dimensional contrast analysis:**
- `luminance_contrast`: Measured (background vs. foreground, header vs. body)
- `scale_contrast`: Largest element vs. smallest element ratio
- `motion_contrast`: Animated elements vs. static elements (count ratio)
- `density_contrast`: Sparse regions vs. dense regions (spatial distribution)
- `type_contrast`: Heading weight vs. body weight, serif vs. sans-serif pairing
- `temporal_contrast`: Fast animations adjacent to slow animations, or animation vs. stillness

**Detection signals:**
- Color profile analysis: `contrastLevel` field already exists in spec
- Font weight delta between heading and body
- Animation duration variance across page sections
- Whitespace distribution analysis (uniform vs. contrasting regions)

#### Law 6: Symmetry

**Neural mechanism:** Bilateral symmetry is a powerful biological signal — it indicates health, genetic fitness, and developmental stability in potential mates and food sources. The visual system has dedicated circuits for detecting symmetry, and symmetric patterns are processed faster and rated as more attractive across cultures. However, Ramachandran notes that perfect symmetry can feel static — it's the interplay between symmetry and subtle asymmetry that creates visual interest.

**Design application:** Grid systems, centered layouts, and mirrored navigation create baseline symmetry. The interesting design question is where symmetry is *broken* — an asymmetric hero image on a symmetric grid, an off-center logo on a balanced layout. These breaks are perceived as intentional (and therefore interesting) only when the underlying symmetry is clear enough to make the break visible.

**Pipeline integration — symmetry analysis:**
- `symmetry_type`: bilateral | radial | translational | none
- `symmetry_breaks`: Intentional asymmetries detected (and their location)
- `grid_adherence`: How closely elements follow the detected grid
- `layout_balance`: Visual weight distribution (left-heavy, right-heavy, centered, distributed)

#### Law 7: Generic Viewpoint (Abhorrence of Coincidences)

**Neural mechanism:** The visual system is a Bayesian deduction machine. Suspicious coincidences are suspicious because they are statistically unlikely from most viewpoints. When a palm tree's trunk perfectly aligns with a pyramid edge, the brain rejects it as a coincidence — you could only see that alignment from one specific vantage point, making it feel artificial. Offset arrangements feel natural because they're viewable from many positions.

**Design application:** This is why accidental alignment is worse than no alignment at all. Elements that *almost* line up — off by 2-3 pixels — trigger the coincidence detector. Either align precisely (confirming the grid) or offset deliberately (making the break clearly intentional). This principle also explains why "random" or "organic" layouts must be carefully randomized — true randomness often produces suspicious coincidences (two elements almost touching, three items forming an almost-line).

**Pipeline integration — coincidence detection:**
- `alignment_precision`: Do elements snap to a clear grid, or are there near-misses?
- `spacing_consistency`: Are gaps between elements uniform, or do near-equal gaps create ambiguity?
- `overlap_intentionality`: Do overlapping elements clearly overlap (intentional) or barely overlap (accidental)?

**Detection signals:**
- Layout dimension analysis for near-miss alignments
- Spacing variance analysis (very low variance = grid; moderate variance = suspicious; high variance = intentional chaos)

#### Law 8: Metaphor (Visual Puns)

**Neural mechanism:** The brain finds pleasure in discovering hidden connections between seemingly unrelated things. Visual metaphors activate multiple brain regions simultaneously — the recognition of the literal image AND the recognition of its referent — and the "aha" moment of connection is rewarding. This is the same reward circuit as joke comprehension.

**Design application:** In web design, visual metaphors include: skeuomorphic elements (paper textures on document apps), spatial metaphors (depth for hierarchy, forward for progress), material metaphors (glass, fabric, liquid physics), and conceptual animations (trash can "eating" deleted items, progress bars "filling up"). The metaphor creates meaning without explanation.

**Pipeline integration — metaphor detection:**
- `visual_metaphors`: Detected metaphorical references (material, spatial, organic, mechanical)
- `skeuomorphic_elements`: Physical-world references in UI elements
- `animation_metaphor`: Does the motion reference a physical process? (gravity, elasticity, friction, fluid)

### 2.3 Practitioner Extensions (Beyond Ramachandran's Original Eight)

The design-practitioner remix adds three principles not in the original neuroscience framework:

#### Golden Ratio (~1.618:1)

Mathematical proportion found throughout nature (nautilus shells, sunflower seeds, hurricane spirals). Creates compositions that feel "right" without the viewer knowing why. Applies to spacing proportions, typography scale steps, layout column ratios, and aspect ratios. Not every golden ratio claim is rigorous, but approximate phi-proportions do appear in cross-cultural aesthetic preferences.

**Pipeline integration:** `golden_ratio_detected: boolean` — check major layout dimensions, type scale steps, and spacing ratios for ~1.618 approximations (within 5% tolerance).

#### Movement (Eye Path)

Not literal animation but the path the eye takes through the composition. Visual flow created through weight, contrast, and spatial relationships. Common patterns: F-pattern (content-heavy pages), Z-pattern (marketing pages), spiral (editorial/art), top-down waterfall (single-column), center-out (hero-centric).

**Pipeline integration:**
- `movement_path`: f_pattern | z_pattern | spiral | top_down | center_out | left_right | none
- `movement_anchors`: The dominant visual elements that create the path (in order of encounter)
- `scroll_as_movement`: How scroll choreography shapes the eye path over time

#### Diptych (Meaning Through Pairing)

Two panels that create meaning through their relationship — contrast, comparison, or temporal sequence. Before/after, problem/solution, question/answer. The relationship between halves is the aesthetic signal, not either half alone.

**Pipeline integration:**
- `diptych_present: boolean`
- `diptych_type`: contrast | comparison | sequence | complementary
- `diptych_axis`: horizontal | vertical | temporal (scroll-based)

---

## 3. Impeccable's Design Vocabulary System

### 3.1 Core Philosophy

"Choose a clear conceptual direction and execute it with precision. Bold maximalism and refined minimalism both work — the key is intentionality, not intensity."

The fundamental insight: telling AI what NOT to do is as important as telling it what to do. Anti-patterns work because LLMs have strong statistical biases toward the most common patterns in training data. These defaults aren't bad because they're technically wrong — they're bad because they signal "no design decision was made."

### 3.2 The AI Slop Test

Impeccable's critical quality check: "If you showed this interface to someone and said 'AI made this,' would they believe you immediately?" If yes, the design is slop — it's the statistical median of all training data, not an intentional aesthetic choice.

**Pipeline application:** This test should be encoded as a quality flag in the catalog. When the VLM detects a cluster of default patterns (Inter font + purple gradient + rounded-lg cards + shadow-md), the `quality_flag` should read `ai_slop_detected` with a confidence score based on how many defaults co-occur.

### 3.3 Aesthetic Direction Vocabulary

Impeccable provides a vocabulary of aesthetic extremes. Instead of defaulting to the statistical center, designs should commit to a direction:

| Direction | Character | Pipeline Detection Signals |
|---|---|---|
| **Brutally minimal** | Maximum restraint, function-only, no decoration | High isolation score, zero decorative elements, monochrome or near-monochrome, system fonts |
| **Maximalist chaos** | Dense, layered, overwhelming-by-design, rich texture | Low isolation, high animation density, multiple competing accents, gradient-heavy |
| **Retro-futuristic** | Nostalgic tech aesthetics, CRT references, pixel art, synthwave color | Neon palette on dark, monospace or bitmap fonts, scan-line effects, grid-heavy |
| **Organic/natural** | Soft curves, earth tones, asymmetric flow, nature references | Low border-radius uniformity (varied curves), warm palette, organic shapes, blob SVGs |
| **Luxury/refined** | Restrained elegance, premium materials, serif typography | Serif headings, high whitespace, muted palette, subtle animations, gold/cream accents |
| **Playful/toy-like** | Bright colors, rounded shapes, bouncy animation, friendly | High border-radius, saturated palette, spring/bounce easing, large icons |
| **Editorial/magazine** | Typography-first, column grids, dramatic type scale, content-heavy | Strong type hierarchy (3+ weight levels), multi-column layouts, minimal decoration |
| **Brutalist/raw** | Visible structure, no polish, exposed grid, stark contrast | System/monospace fonts, high contrast (black/white), visible borders, no shadows, no border-radius |
| **Art deco/geometric** | Geometric patterns, metallic accents, symmetric layouts, ornamental | Strong symmetry, geometric decorative elements, gold/brass palette, angular shapes |
| **Soft/pastel** | Gentle colors, rounded edges, light shadows, approachable | Low contrast, pastel palette, soft shadows, high border-radius, light font weights |
| **Industrial/utilitarian** | Functional, tool-like, dense information, no wasted space | Low whitespace, dense layouts, small type, tabular data, minimal animation |

**Pipeline application:** The VLM's Pass B should classify the site against this vocabulary (or detect that it falls in the uncommitted center). Add to `StyleFactual`:

```typescript
aestheticDirection: {
  primary: string           // from vocabulary above
  secondary?: string        // optional blend
  intentionality: 'committed' | 'moderate' | 'uncommitted'  // how far from center
  slop_risk: number         // 0-1, higher = closer to AI default center
}
```

### 3.4 Anti-Pattern Catalog (Negative Training Signals)

These are Impeccable's most actionable contribution — pre-validated negative examples for training data:

#### Typography Anti-Patterns

| Anti-Pattern | Why It's Slop | Detection Method | Quality Flag |
|---|---|---|---|
| Inter/Roboto/Arial/Open Sans as default | These are the statistical median of AI training data. Using them signals "no font decision was made." | Font-family detection in computed styles or VLM text recognition | `generic_font_default` |
| Monospace as lazy "technical" signifier | Monospace for non-code content is a shortcut that replaces actual technical aesthetic work | Context analysis: monospace used outside `<code>` or `<pre>` elements | `lazy_monospace` |
| Large rounded icons above every heading | Template pattern. Adds visual noise without information | Repeated icon + heading pattern detection | `template_icon_heading` |
| Uniform font weight (everything medium/regular) | No hierarchy signal. The eye has no path. | Weight variance analysis across heading/body/caption levels | `flat_type_hierarchy` |

**Positive vocabulary (what to do instead):**
- Fluid typography using CSS `clamp()` for responsive sizing
- Modular type scales (e.g., 1.25 major third, 1.333 perfect fourth, 1.618 golden ratio)
- Vertical rhythm: consistent spacing relationships tied to line-height multiples
- OpenType feature activation (ligatures, contextual alternates, tabular figures)
- Font pairing with intentional contrast: serif heading + sans body, or weight contrast within a single family

#### Color Anti-Patterns

| Anti-Pattern | Why It's Slop | Detection Method | Quality Flag |
|---|---|---|---|
| Gray text on colored backgrounds | Looks washed out. Gray is a neutral — it doesn't belong on chromatic backgrounds. Use a shade of the background color instead. | Color analysis: `hsl(0, 0%, *)` text on `hsl(H, S>10%, *)` background | `washed_out_text` |
| Pure black (#000) or pure white (#fff) | Never appears in nature. Always tint. Even a 2% hue shift creates warmth. | Hex value detection in dominant colors | `untinted_neutrals` |
| The AI Palette: cyan-on-dark, purple-to-blue gradients, neon accents on dark | This is the single most common AI-generated color scheme. It signals "a model picked this." | Dominant hue analysis: cyan (180-200°) + purple (260-280°) on dark (<20% lightness) | `ai_default_palette` |
| Tailwind's Indigo-500 as primary | The documented default. Using it verbatim signals template origin. | Specific hex/oklch value matching | `tailwind_default_primary` |
| Pure gray neutrals without brand tinting | Missed opportunity for subconscious cohesion. Neutrals should carry a hint of the brand hue. | Neutral analysis: are grays at saturation 0 or do they carry hue? | `untinted_grays` |

**Positive vocabulary (what to do instead):**
- OKLCH color space for perceptually uniform palettes: `oklch(L C H)` where L=lightness, C=chroma, H=hue
- Tinted neutrals: neutrals that carry a subtle hint of the brand hue (even 2-5% saturation creates cohesion)
- `color-mix()` in CSS for dynamic palette generation
- `light-dark()` function for automatic dark mode adaptation
- Palette generation from a single seed hue, expanding through OKLCH chroma/lightness variations

#### Layout Anti-Patterns

| Anti-Pattern | Why It's Slop | Detection Method | Quality Flag |
|---|---|---|---|
| Cards nested inside cards | Visual noise. Violates Isolation — too many containers competing for border/shadow attention. | DOM depth analysis: card-like elements (border + border-radius + shadow) inside other card-like elements | `over_nested_containers` |
| Generic three-column card grid | The most common AI layout. Same width, same height, same spacing, same border-radius. | Grid detection: 3 equal columns with uniform children | `template_three_column` |
| Every button styled as primary | No hierarchy. If everything is primary, nothing is. | Button style analysis: are there distinct primary/secondary/ghost/text styles? | `flat_button_hierarchy` |
| Redundant headers that restate the heading | Information repetition signals content generation, not content design. | Text similarity analysis between section headings and first paragraph | `redundant_content` |

**Positive vocabulary (what to do instead):**
- Intentional spacing systems: 4px or 8px base grid with consistent multipliers
- Breathing room: whitespace as a structural element, not a leftover
- Visual hierarchy through spatial differentiation (not just size/weight)
- Button hierarchy: primary (one per viewport), secondary, ghost, text link — each with distinct visual treatment

#### Motion Anti-Patterns

| Anti-Pattern | Why It's Slop | Detection Method | Quality Flag |
|---|---|---|---|
| Bounce easing on everything | AI models love `ease-in-out` with overshoot. It's playful for one element; it's noise for twenty. | Easing curve analysis: bounce/spring on more than 2 elements per viewport | `gratuitous_bounce` |
| Everything animates simultaneously | Violates both Isolation and Grouping. No hierarchy, no path, no accent. | Animation start time variance: if all `animation_start` events cluster within 100ms, there's no stagger | `simultaneous_animation_flood` |
| Decorative animation with no functional purpose | Motion should reveal, guide, or confirm — not just move. | Animation on elements with no state change or scroll correlation | `decorative_motion` |
| Uniform duration for all animations | Different elements have different informational weight — their timing should reflect that. | Duration variance analysis: if all `duration_ms` values are within 50ms of each other | `flat_timing` |

**Positive vocabulary (what to do instead):**
- Purpose-driven easing: ease-out for entrances (arriving), ease-in for exits (departing), ease-in-out for state changes (morphing)
- Stagger as design: deliberate delay sequences that create grouping rhythm
- `prefers-reduced-motion` compliance: always provide a reduced-motion alternative
- One well-orchestrated page load with staggered reveals over a 12-element salvo

### 3.5 The Seven Reference Domains — Expanded VLM Vocabulary

Each of Impeccable's reference domains maps to vocabulary that should be injected into VLM prompts:

#### Domain 1: Typography

**VLM prompt vocabulary injection:**
- Type system classification: geometric sans (Helvetica, Futura) | humanist sans (Gill Sans, Frutiger) | neo-grotesque (Akkurat, Aktiv Grotesk) | transitional serif (Times, Georgia) | modern serif (Didot, Bodoni) | slab serif (Rockwell, Clarendon) | display/decorative | monospace | variable
- Scale classification: minor second (1.067) | major second (1.125) | minor third (1.2) | major third (1.25) | perfect fourth (1.333) | augmented fourth (1.414) | perfect fifth (1.5) | golden ratio (1.618)
- Hierarchy signals: weight contrast (light/bold pairing), size contrast (> 2x between heading and body), case contrast (uppercase headings), tracking contrast (tight headings, relaxed body)
- Advanced features to detect: ligatures enabled, tabular figures for data, small caps for labels, oldstyle figures for body text

#### Domain 2: Color & Contrast

**VLM prompt vocabulary injection:**
- Color space awareness: Is the palette likely generated in sRGB (flat, predictable) or OKLCH (perceptually uniform, richer gradients)?
- Tinted neutral detection: Do the grays carry hue? Measure the saturation of neutral elements. Even S > 3% indicates intentional tinting.
- Dark mode implementation: Is it inverted (lazy) or re-designed (intentional)? Look for different hierarchy treatments, adjusted contrast ratios, and de-saturated accent colors.
- Palette strategy: monochromatic (one hue, varied lightness) | analogous (adjacent hues) | complementary (opposite hues) | split-complementary | triadic | custom
- Gradient quality: linear (basic), radial (common), conic (advanced), mesh (cutting-edge). Gradient direction and number of stops as sophistication signals.

#### Domain 3: Spatial Design

**VLM prompt vocabulary injection:**
- Spacing system: 4px grid | 8px grid | custom modular | fibonacci-based | apparently random
- Density classification: sparse (< 30% content area) | balanced (30-60%) | dense (60-80%) | packed (> 80%)
- Breathing room metric: ratio of whitespace to content in the most important viewport (above-fold)
- Grid sophistication: no grid (freeform) | single-column | 2-column | multi-column (3+) | asymmetric grid | overlapping grid | masonry
- Spatial rhythm: uniform (even spacing throughout) | progressive (spacing increases/decreases) | alternating (tight-loose-tight pattern) | clustered (groups with gaps between)

#### Domain 4: Motion Design

**VLM prompt vocabulary injection:**
- Easing vocabulary: linear | ease-in (accelerating) | ease-out (decelerating) | ease-in-out (both) | cubic-bezier custom | spring physics (tension + friction parameters) | steps (discrete frames)
- Timing vocabulary: instant (< 100ms) | fast (100-200ms) | normal (200-400ms) | deliberate (400-800ms) | dramatic (800ms+)
- Choreography patterns: cascade (top-to-bottom) | reveal (center-out) | wave (directional sweep) | pop (scale from 0) | slide (translate from edge) | morph (shape change) | dissolve (opacity)
- Orchestration: simultaneous (no stagger) | staggered (fixed delay) | orchestrated (varied delay per element importance) | sequential (one at a time)
- Motion personality: mechanical (linear, precise) | organic (variable, imperfect) | elastic (overshoot + settle) | fluid (smooth, continuous) | snappy (fast + ease-out)
- Reduced motion strategy: remove-all | reduce-to-fade | reduce-to-instant | no-reduced-motion (accessibility gap)

#### Domain 5: Interaction Design

**VLM prompt vocabulary injection:**
- Focus state quality: none (accessibility failure) | browser-default (lazy) | custom-outline | custom-ring | custom-background | custom-animation
- Loading pattern: none (fast enough) | skeleton-screen | spinner | progress-bar | content-placeholder | blur-up (progressive image loading)
- Error state design: inline-validation | toast-notification | modal-alert | field-highlight | shake-animation
- Hover state richness: none | opacity-change | color-change | scale-transform | shadow-elevation | content-reveal | complex-animation
- Click feedback: none | ripple | scale-press | color-flash | state-change

#### Domain 6: Responsive Design

**VLM prompt vocabulary injection:**
- Strategy: mobile-first | desktop-first | fluid-only (no breakpoints) | adaptive (discrete layouts)
- Breakpoint sophistication: none (fixed width) | standard (sm/md/lg/xl) | content-driven (breakpoints where content breaks, not at device widths) | container-query-based
- Image handling: none | srcset (resolution switching) | art-direction (different crops) | lazy-loaded | blur-up progressive
- Layout transformation: stack (columns collapse to rows) | hide (elements removed) | reorganize (different layout) | scale-only (same layout, smaller)

#### Domain 7: UX Writing (Future — OCR-dependent)

Relevant when the pipeline gains OCR capability for text content analysis:
- Microcopy quality: button labels (generic "Submit" vs specific "Send Message"), error messages (technical vs human), empty states (helpful vs blank)
- Tone detection: formal | casual | playful | technical | minimal
- Content hierarchy: does the text structure match the visual hierarchy?

---

## 4. Cross-Framework Integration

### 4.1 Ramachandran × Impeccable: Principle-to-Vocabulary Mapping

Each Ramachandran principle has corresponding Impeccable vocabulary that the VLM should use when classifying:

| Ramachandran Principle | What It Explains | Impeccable Vocabulary to Detect It |
|---|---|---|
| **Peak Shift** | Why exaggeration works | Accent target, aesthetic extreme commitment, intentionality score |
| **Grouping** | Why stagger feels good | Stagger timing, cascade patterns, orchestration type |
| **Isolation** | Why minimalism is powerful | Absence taxonomy, breathing room, density classification |
| **Problem Solving** | Why reveals engage | Framing technique, scroll-reveal choreography, progressive disclosure |
| **Contrast** | Why edges attract attention | Luminance contrast, scale contrast, type weight delta, motion contrast |
| **Symmetry** | Why grids feel stable | Grid type, layout balance, symmetry breaks |
| **Generic Viewpoint** | Why near-misses feel wrong | Alignment precision, spacing consistency, grid adherence |
| **Metaphor** | Why skeuomorphism connects | Animation metaphor (physics references), material metaphors |

### 4.2 Combined Classification Schema

Proposed addition to `StyleFactual` that merges both frameworks:

```typescript
interface EnhancedStyleAnalysis {
  // Ramachandran perceptual layer
  perceptualProfile: {
    dominantPrinciple: string        // Which of the 8 laws is most active?
    peakShift: {
      target: string | null          // What's exaggerated?
      intensity: 'subtle' | 'moderate' | 'extreme'
    }
    grouping: {
      type: 'stagger' | 'grid' | 'cluster' | 'radial' | 'none'
      rhythm: 'fixed' | 'accelerating' | 'decelerating' | 'random'
    }
    isolation: {
      level: 'high' | 'medium' | 'low'
      isolatedVariable: string       // What's left after stripping? (color, form, motion, type)
    }
    problemSolving: {
      framingPresent: boolean
      technique: string | null
    }
    contrast: {
      primaryAxis: 'luminance' | 'scale' | 'motion' | 'density' | 'type' | 'temporal'
      intensity: 'subtle' | 'moderate' | 'dramatic'
    }
    symmetry: {
      type: 'bilateral' | 'radial' | 'translational' | 'none'
      breaks: string[]               // Intentional asymmetries
    }
    coincidenceRisk: 'clean' | 'minor_near_misses' | 'suspicious_alignments'
    metaphors: string[]               // Detected visual metaphors
  }

  // Impeccable vocabulary layer
  vocabularyProfile: {
    aestheticDirection: {
      primary: string
      secondary?: string
      intentionality: 'committed' | 'moderate' | 'uncommitted'
    }
    slopScore: number                  // 0-1, composite of anti-pattern detections
    antiPatternFlags: AntiPatternFlag[]
    typographySystem: {
      classification: string           // geometric sans, humanist sans, etc.
      scaleRatio: number | null        // detected modular scale
      hierarchyStrength: 'strong' | 'moderate' | 'weak' | 'flat'
      fluidSizing: boolean             // clamp() detected?
      advancedFeatures: string[]       // ligatures, tabular figures, etc.
    }
    colorSystem: {
      spaceDetected: 'oklch' | 'hsl' | 'hex' | 'rgb'
      tintedNeutrals: boolean
      paletteStrategy: string
      darkModeQuality: 'redesigned' | 'inverted' | 'none'
    }
    motionSystem: {
      personality: string              // mechanical, organic, elastic, fluid, snappy
      orchestration: string            // simultaneous, staggered, orchestrated, sequential
      reducedMotionCompliant: boolean
    }
    spacingSystem: {
      gridBase: number | null          // 4, 8, or null
      densityClass: string
      breathingRoom: 'generous' | 'adequate' | 'tight' | 'cramped'
    }
  }
}

interface AntiPatternFlag {
  pattern: string
  category: 'typography' | 'color' | 'layout' | 'motion' | 'interaction'
  severity: 'minor' | 'moderate' | 'critical'
  evidence: string
  recommendation: string
}
```

### 4.3 Alignment Engine Enhancement

For the alignment engine (Step 4), the combined framework provides a disambiguation layer when human narration and VLM output diverge:

**Subjective → Perceptual mapping:**

| Human Says | VLM Reports | Ramachandran Bridge | Resolution |
|---|---|---|---|
| "This feels calm" | Low animation density | Isolation (high) + Tension (absent) | Full alignment — both describe the same perceptual state |
| "Something feels off" | Normal metrics | Check for Coincidence violations (near-miss alignments) or broken Grouping (stagger inconsistency) | Perceptual mismatch — VLM needs coincidence detection |
| "This is beautiful" | Multiple positive metrics | Identify which principle is dominant — is the beauty from Isolation (restraint) or Grouping (pattern completion)? | Requires principle hierarchy analysis |
| "This feels cheap" | AI default palette detected | Slop score > 0.7 — multiple anti-patterns co-occurring | Anti-pattern flag confirms human judgment |
| "Wow, that's bold" | High contrast + large scale | Peak Shift (extreme accent) + Contrast (high) | The "wow" maps to accent intensity |
| "It draws me in" | Scroll-reveal animation | Problem Solving (framing active) + Movement (directional path) | Engagement maps to reveal choreography |

**Disagreement resolution protocol:**
When human and VLM disagree on style classification (e.g., "Swiss Modernism" vs. "Minimalism"), check if they agree on the perceptual profile. Both might map to `isolation: high, accent: typography, shadows: flat, contrast: type-weight`. The perceptual layer becomes the common ground for alignment even when aesthetic labels diverge.

---

## 5. VLM Prompt Enhancement Templates

### 5.1 Pass B Vocabulary Injection (Style Analysis)

Add to the existing Pass B prompt, after the art-movement vocabulary and before the output schema:

```
PERCEPTUAL ANALYSIS — For each frame, classify the following:

Which Ramachandran principle is MOST active in this composition?
- Peak Shift: Is one property clearly exaggerated beyond functional necessity?
- Grouping: Are repeated elements creating pattern-completion pleasure?
- Isolation: Has the designer stripped away variables to focus attention?
- Problem Solving: Is something partially hidden, inviting completion?
- Contrast: Are strong boundaries (light/dark, big/small, moving/still) creating focal points?
- Symmetry: Is the layout balanced? Where is balance broken?
- Generic Viewpoint: Are alignments precise, or are there suspicious near-misses?
- Metaphor: Does any element reference a physical-world process or material?

DESIGN VOCABULARY — Use these terms in your classification:

Typography: geometric sans | humanist sans | neo-grotesque | transitional serif | modern serif | slab serif | display | monospace | variable
Type scale: minor second (1.067) | major second (1.125) | minor third (1.2) | major third (1.25) | perfect fourth (1.333) | golden ratio (1.618)
Color strategy: monochromatic | analogous | complementary | split-complementary | triadic
Motion personality: mechanical | organic | elastic | fluid | snappy
Density: sparse | balanced | dense | packed
Easing: ease-in (arriving) | ease-out (departing) | ease-in-out (morphing) | spring | linear | steps

ANTI-PATTERN CHECK — Flag if present:
- AI Palette (cyan-on-dark, purple-to-blue gradient, neon accents)
- Generic font (Inter, Roboto, Arial, Open Sans with no design justification)
- Untinted neutrals (pure #000, #fff, or zero-saturation grays)
- Nested containers (cards in cards, borders on borders)
- Flat hierarchy (all buttons primary, uniform font weight, no type scale)
- Bounce easing on multiple elements
- Simultaneous animation (no stagger, no hierarchy)
```

### 5.2 Narration Scoring Rubric

Structured rubric for human narration during recording, replacing free-association:

```
For each page/state, run through these nine lenses:

1. ISOLATION — What's been stripped away? What's the ONE thing left to focus on?
2. ACCENT — What's exaggerated beyond necessity? How far past "normal"?
3. GROUPING — How are repeated elements organized? What's the rhythm?
4. FRAMING — What's partially hidden? What does the brain want to complete?
5. CONTRAST — Where are the strongest boundaries? What dimension? (light/dark, big/small, still/moving)
6. SYMMETRY — Is it balanced? Where is balance broken? Is the break intentional?
7. MOVEMENT — Where does the eye go first? Second? What creates the path?
8. TENSION — What feels unresolved? What imbalance holds attention?
9. SHADOWS — What does the depth treatment signal? (dramatic, soft, flat, none)
```

---

## 6. Training Data Guidelines

### 6.1 Positive Training Pairs

High-quality training data for Model 2 (Intent Interpreter) should exhibit clear, classifiable principles:

**Strong Isolation + Clear Accent:** Sites where one design variable dominates. The clearest training signal — both human and VLM should agree on what the accent is. Examples: Apple product pages (isolation of product image + accent on scale), Stripe's docs (isolation of content + accent on code typography), Linear's landing page (isolation of motion + accent on velocity).

**Intentional Grouping with Stagger:** Card grids, list animations, gallery reveals where elements appear in deliberate sequence. The stagger timing IS the design. Training pairs should capture both the temporal pattern (stagger_ms, rhythm) and the perceptual effect (pattern-completion satisfaction).

**Tension Through Asymmetry:** Layouts where visual weight is deliberately off-center. Critical for teaching the VLM to distinguish "broken layout" from "intentional tension." Training data needs human narration that explicitly calls out the intent.

**Problem Solving Through Framing:** Scroll-reveal sequences, masked transitions, progressive disclosure patterns. Training pairs should capture the before-state (hidden), trigger (scroll/hover/click), and after-state (revealed), plus human narration about the anticipation and satisfaction of the reveal.

**Multi-Dimensional Contrast:** Pages that use contrast across multiple axes simultaneously — luminance contrast for focal point, scale contrast for hierarchy, motion contrast for attention. Rich training pairs that capture all active contrast dimensions.

### 6.2 Negative Training Pairs (Anti-Pattern Flagging)

From Impeccable's codified anti-patterns, used as training negatives:

- **The "AI Palette" cluster:** When cyan-on-dark + purple gradient + neon accents co-occur, flag as `slop_score > 0.8`. Training data should include human narration: "This looks AI-generated because..."
- **The Tailwind Default cluster:** Indigo-500 primary + rounded-lg uniform + shadow-md everywhere + Inter font. Training data should flag the difference between "uses Tailwind well" and "uses Tailwind defaults."
- **Over-nesting:** Cards inside cards, borders on borders. Violates Isolation. Training data should contrast nested (bad) with flat (good) treatments of the same content.
- **Gratuitous Animation:** When everything moves, nothing has Accent. Training data should include animation-density scores and human judgments about whether motion is purposeful or noise.
- **Flat Hierarchy:** All buttons primary, uniform font weight, no scale difference between headings. Training data should contrast flat (everything same) with hierarchical (clear levels) treatments.

### 6.3 Alignment Calibration Guidelines

For consistency in Step 4 (Human-Machine Alignment):

**Always annotate the dominant Ramachandran principle.** When narrating, the human should identify which of the eight laws is most active. This gives the alignment engine a ground truth to compare against VLM classification.

**Use Impeccable's vocabulary, not synonyms.** Say "tinted neutrals" not "warm grays." Say "orchestrated stagger" not "elements appear one by one." The vocabulary precision is what makes alignment computable.

**Flag anti-patterns explicitly.** When the human sees AI slop, narrate it: "This is the cyan-on-dark AI palette" rather than "the colors feel generic." Specificity in negative signals is as important as in positive ones.

**Note perceptual disagreements.** When the site feels good/bad but the human can't articulate why, that's the most valuable training signal. These cases likely involve Generic Viewpoint violations (near-miss alignments) or subtle Contrast failures that the VLM might also miss.

---

## 7. Research Log

### 2026-03-21 — Initial Research Session

**Sources consulted:**
- Ramachandran & Hirstein, "The Science of Art" (1999) — [PhilArchive](https://philarchive.org/rec/RAMTSO-5)
- Ramachandran, *The Tell-Tale Brain* (2010) — [Schneider Art Blog](https://www.schneiderart.com/blog/181140/the-tell-tale-brain-neuroscience-and-art)
- Cognitive Science of Art: Ramachandran's Principles — [ScienceBlogs](https://scienceblogs.com/mixingmemory/2006/07/17/the-cognitive-science-of-art-r)
- Neuroaesthetics for Product Design — [Gerrit McGowan](https://gerritmcgowan.com/neuroaesthetics-and-ramachandrans-eight-laws-for-product-design/)
- pbakaus/impeccable — [GitHub](https://github.com/pbakaus/impeccable)
- Impeccable SKILL.md — [source/skills/frontend-design/SKILL.md](https://github.com/pbakaus/impeccable/blob/main/source/skills/frontend-design/SKILL.md)
- Impeccable Tessl benchmarks (0.82/1.00, 1.59x improvement)
- Design-practitioner adaptation (9-principle remix from user's aesthetic framework research)

**Key discoveries:**
1. Ramachandran's eight laws compress what Model 2 needs to learn into a neuroscience-grounded vocabulary — the missing layer between objective observation and subjective narration.
2. Impeccable proves vocabulary injection alone produces 59% quality improvement — the same principle applies to VLM prompts without model fine-tuning.
3. The absence taxonomy is a direct implementation of Ramachandran's Isolation principle. Every absence is an Isolation choice. This reframing makes absence-cataloging systematic rather than arbitrary.
4. Impeccable's anti-patterns are immediately usable as negative training signals — pre-validated and practitioner-tested.
5. The Generic Viewpoint principle (abhorrence of coincidences) explains why near-miss alignments feel "off" — this is detectable by the VLM but needs to be explicitly prompted for.
6. The AI Slop Test is a useful meta-metric: composite anti-pattern score as a single quality number.
7. Impeccable's aesthetic-extreme vocabulary gives the VLM a classification axis beyond art movements — intentionality vs. default.

**Open questions for next session:**
- Should `perceptualProfile` be VLM-classified (risk: hallucination) or computed post-hoc from existing fields (safer but less nuanced)?
- Can Impeccable's 20 steering commands map to catalog enrichment passes? (e.g., running `/critique` logic on each pattern entry)
- What's the minimum viable prompt addition to Pass B for principle detection without ballooning inference time?
- How to weight the slop_score composite — are some anti-patterns more diagnostic than others?
- Can we detect OKLCH vs sRGB palette origin from visual analysis alone, or does this require computed style extraction?
- Explore whether Impeccable's skill file can be installed directly as a reference document for the VLM's context window.

---

*This document is updated incrementally. Each research session appends to §7 and may modify §2-6 as understanding deepens.*
