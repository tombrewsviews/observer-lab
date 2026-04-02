# Pattern Recognition Scraper Agent — Specification

## Purpose

This agent browses well-designed websites and extracts **abstract pattern definitions** — NOT code, NOT assets, NOT copyrighted implementations. The output is a structured catalog of animation and interaction patterns, each mapped to an MIT-licensed open-source implementation path. This catalog becomes the training data foundation for the Pattern Coder model.

---

## Core Rule: What You Extract vs. What You Don't

### YOU EXTRACT:
- The **category** of the pattern (e.g., "scroll-triggered staggered fade")
- The **behavior description** in plain language (e.g., "cards appear one by one from below as the user scrolls into the section, with 150ms stagger between each")
- The **timing characteristics** (duration, delay, easing type — not exact values, just class: "fast snap" vs "slow ease" vs "spring bounce")
- The **trigger mechanism** (scroll into view, hover, click, page load, cursor proximity)
- The **affected properties** (opacity, transform, color, scale, rotation, clip-path, filter)
- The **spatial relationship** (element moves relative to viewport, parent, cursor, sibling elements)
- The **composition role** (hero attention-grabber, navigation feedback, content reveal, delight moment, loading state)
- The **implementation technique class** (see Code Analysis section below)

### YOU DO NOT EXTRACT:
- Specific CSS values, keyframe definitions, or JavaScript code from the site
- Brand colors, fonts, logos, images, or any copyrighted assets
- The site's HTML structure or DOM hierarchy
- Proprietary animation library calls or framework-specific code
- Any content that could identify or reconstruct the original site

---

## Code Analysis: Read to Understand, Not to Copy

The agent MAY open DevTools, inspect CSS, and read JavaScript on the sites it visits. The purpose is to understand the **technique** being used so the pattern description is precise rather than guesswork. The agent reads code the way a developer studies someone else's work — to learn the approach, then close the tab and build their own version.

### What Code Analysis Adds (That Visual Observation Can't)

| Question | Visual-Only Answer | Code-Informed Answer |
|----------|-------------------|---------------------|
| What drives this animation? | "Looks smooth, probably CSS" | "CSS transition on transform, GPU-accelerated, no JS animation loop" |
| What easing is this? | "Feels like ease-out" | "cubic-bezier in the decelerating family, not spring physics" |
| How is scroll triggering? | "Appears when I scroll to it" | "IntersectionObserver with -100px rootMargin — fires before element enters viewport" |
| What property is animating? | "The element moves up" | "transform: translateY only — no layout-triggering top/margin changes, so it's performant" |
| Is this a library? | "Hard to tell" | "Uses a custom requestAnimationFrame loop with lerp interpolation — no library, pure vanilla" |
| What about performance? | No insight | "will-change: transform is set, animation is compositor-only, runs off main thread" |

### The Read-Understand-Abstract Protocol

When the agent inspects code, it follows this strict sequence:

```
STEP 1: LOOK — Open DevTools, inspect the animated element
  Read the CSS properties, transitions, keyframes
  Check for JS event listeners or animation libraries loaded

STEP 2: CLASSIFY — Determine the technique class
  Answer these questions:
  ├── Animation engine: CSS transition | CSS @keyframes | Web Animations API |
  │   requestAnimationFrame loop | JS library (which one?) | SVG SMIL
  ├── Trigger: IntersectionObserver | scroll event listener | CSS :hover/:focus |
  │   MutationObserver | setTimeout/interval | user event (click/mousemove)
  ├── Easing family: linear | cubic-bezier (accelerating/decelerating/spring-like) |
  │   step function | custom JS easing (lerp/spring physics)
  ├── Property strategy: transform-only (GPU) | opacity + transform (GPU) |
  │   layout properties (top/left/width — expensive) | clip-path | filter
  ├── Performance tier: compositor-only | main thread | causes layout thrashing
  └── Coordination: single element | parent-child stagger | sibling orchestration |
      scroll-position linked | cursor-position linked

STEP 3: ABSTRACT — Write the technique classification in generic terms
  DO: "Uses CSS transitions on transform and opacity, triggered by
       IntersectionObserver with negative rootMargin. Easing is a
       decelerating cubic-bezier. GPU-accelerated, compositor-only."

  DON'T: "transition: transform 0.5s cubic-bezier(0.25, 0.1, 0.25, 1),
          opacity 0.5s cubic-bezier(0.25, 0.1, 0.25, 1)"

  DO: "Uses requestAnimationFrame with linear interpolation (lerp)
       to smoothly follow cursor position. The interpolation factor
       is low (creating a trailing/lagging effect)."

  DON'T: "const lerp = (a, b, t) => a + (b - a) * 0.08;
          function animate() { x = lerp(x, targetX, 0.08); ... }"

STEP 4: FORGET — Close DevTools. The specific code is irrelevant now.
  You have the technique classification. That's all you need.
```

### How This Changes the Output Schema

The technique classification adds a new field to each pattern record:

```json
{
  "technique_analysis": {
    "animation_engine": "css_transition",
    "trigger_mechanism": "intersection_observer",
    "trigger_config": "fires before element enters viewport (negative rootMargin)",
    "easing_family": "cubic_bezier_decelerating",
    "easing_description": "Fast initial movement, long gentle deceleration — not a spring, no overshoot",
    "property_strategy": "transform_and_opacity_only",
    "gpu_accelerated": true,
    "compositor_only": true,
    "performance_tier": "high",
    "coordination_model": "parent_staggers_children",
    "stagger_technique": "css_transition_delay_via_nth_child OR js_computed_delay",
    "library_detected": "none — vanilla CSS/JS",
    "library_detected_note": "If a proprietary library is detected, note only the CATEGORY (e.g., 'uses a commercial animation library for scroll-linked animations') — never name the specific library or its API calls",
    "key_technique_insight": "The trailing cursor effect uses linear interpolation (lerp) with a small factor in a rAF loop — this is what creates the smooth, lagging follow behavior. The MIT equivalent would be Motion's useSpring or a manual lerp in vanilla JS."
  }
}
```

### What This Means for the Reimplementation Agent

The technique classification bridges observation and implementation:

**Without code analysis:**
> "Cards fade in when you scroll to them" → Reimplementation agent guesses at trigger, easing, performance approach

**With code analysis:**
> "Cards use CSS transitions on transform+opacity, triggered by IntersectionObserver with -100px rootMargin, decelerating cubic-bezier, compositor-only, children staggered via nth-child transition-delay" → Reimplementation agent knows EXACTLY which MIT library APIs to use and which approach will match the original's feel

This precision is the difference between a pattern catalog that produces "approximately similar" animations and one that produces "indistinguishable quality" animations.

### Legal Position on Code Reading

Reading publicly served CSS and JavaScript in a browser is normal browsing behavior — this is code that the server intentionally delivers to every visitor. The critical legal line is between **reading to understand** (legal, like reading a published book to learn technique) and **copying to reproduce** (potentially infringing). The agent's protocol ensures:

1. No code is saved, logged, or included in any output
2. Only abstract technique classifications are recorded
3. The output describes approaches (e.g., "decelerating cubic-bezier triggered by IntersectionObserver") not implementations (no specific values, variable names, or code structure)
4. The reimplementation step uses MIT-licensed libraries to build from scratch, informed by the technique class but not derived from the original code

---

## Pattern Taxonomy

Classify every observed pattern into exactly one primary category and tag with applicable subcategories.

### Category 1: Page Transitions

Patterns that occur when navigating between pages or major view states.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Crossfade** | Content dissolves between states | Old page fades out while new fades in, overlapping at 50% opacity |
| **Slide** | Content moves directionally | New page slides in from right, old slides out left |
| **Morph** | Shared element transforms between contexts | A card thumbnail expands and morphs into the full page hero |
| **Reveal** | New content is revealed by a moving mask | A colored bar sweeps across the screen, revealing new content behind it |
| **Zoom** | Scale-based transition | Clicked element zooms to fill viewport, becoming the new page |
| **Stagger-out/in** | Elements leave and arrive sequentially | Current page elements fly out one by one, new elements fly in |

### Category 2: Scroll Animations

Patterns triggered by scroll position or scroll progress.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Parallax** | Layers move at different scroll speeds | Background image scrolls at 0.5x, foreground at 1x, creating depth |
| **Reveal-on-scroll** | Elements animate into view when scrolled to | Cards fade up from 40px below as they enter the viewport |
| **Scroll-linked** | Animation progress tied to scroll position | A progress bar fills as you scroll down the page |
| **Pinned sequence** | Section stays fixed while scroll drives animation | Section pins in place, scroll triggers a sequence of content changes within it |
| **Horizontal scroll** | Vertical scroll converted to horizontal movement | Scrolling down moves a gallery of items horizontally |
| **Text reveal** | Text appears progressively on scroll | Words or lines reveal one at a time as scroll reaches them |
| **Scale-on-scroll** | Elements grow or shrink based on scroll | Images scale from 80% to 100% as they approach viewport center |

### Category 3: Hover Interactions

Patterns triggered by cursor entering/leaving an element.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Magnetic** | Element subtly follows/attracts toward cursor | Button shifts 5-10px toward cursor position within a proximity zone |
| **Tilt/3D** | Element rotates in 3D space based on cursor position | Card tilts on X/Y axes relative to cursor position over it, with subtle shadow shift |
| **Reveal** | Hidden content appears on hover | Image overlay slides up from bottom revealing description text |
| **Color shift** | Color properties transition on hover | Background transitions from neutral to accent color, text inverts |
| **Scale pulse** | Element grows subtly on hover | Card scales to 1.03-1.05x with smooth easing |
| **Border/outline animation** | Border draws or transforms on hover | Border draws clockwise around the element starting from top-left |
| **Underline sweep** | Text underline animates in | Underline slides in from left to right under the text |
| **Image zoom** | Image within container scales on hover | Image scales to 1.1x while container clips overflow, creating a "looking closer" effect |
| **Cursor transform** | Custom cursor changes near/over element | Cursor grows into a circle with "View" text when hovering a project card |

### Category 4: Click/Tap Animations

Patterns triggered by user interaction (click, tap, press).

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Ripple** | Expanding circle from click point | Material-style ripple radiates from exact click coordinates |
| **Toggle morph** | Icon or element morphs between states | Hamburger icon lines morph into an X shape |
| **Expand/collapse** | Content area grows or shrinks | Accordion section smoothly expands, pushing content below down |
| **Modal entrance** | Overlay appears with animation | Modal scales from 0.95 to 1.0 with backdrop fading in simultaneously |
| **Button feedback** | Visual confirmation of press | Button depresses (scale 0.97), color shifts briefly, returns |
| **Confetti/particles** | Celebratory particle burst | Small colored shapes explode outward from click point, fade while falling |

### Category 5: Loading & State Transitions

Patterns for content loading, skeleton screens, and state changes.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Skeleton shimmer** | Placeholder shapes with animated gradient | Gray rectangles matching content layout with a left-to-right shimmer |
| **Progressive reveal** | Content appears in stages | Blur clears first, then opacity increases, then position settles |
| **Spinner/orbit** | Rotating loading indicator | Dots orbit a center point with staggered opacity |
| **Bar progress** | Linear progress indication | Thin bar at top of page fills left to right |
| **Stagger-in** | Multiple items appear sequentially | List items drop in one by one with 80ms delay between each |
| **Morphing placeholder** | Shape changes while loading | Amorphous blob slowly shifts shape until content replaces it |

### Category 6: Typography Animations

Patterns specifically affecting text elements.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Character stagger** | Letters animate individually | Each letter of headline fades/slides in sequentially |
| **Word reveal** | Words appear one at a time | Words slide up from behind a clip mask, one per frame |
| **Typewriter** | Text appears as if being typed | Characters appear left to right with a blinking cursor |
| **Scramble/decode** | Text cycles through random characters before resolving | Random characters shuffle and settle into the final text |
| **Split & animate** | Text splits into components that move | Headline splits into individual lines that slide in from alternating sides |
| **Counter/number roll** | Numbers animate to final value | Stats count up from 0 to target number with easing |
| **Gradient text shift** | Text color gradient animates | Gradient background on text slowly shifts position |
| **Highlight sweep** | Background highlight animates across text | Yellow highlight sweeps left-to-right behind specific words |

### Category 7: Icon & SVG Animations

Patterns for icon transforms, SVG path animations, and symbol motion.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Path draw** | SVG stroke draws progressively | Icon outlines draw themselves starting from one point |
| **Morph** | One icon shape transforms into another | Play triangle morphs into pause bars |
| **Rotate/spin** | Icon rotates on trigger | Settings gear rotates 90 degrees on hover |
| **Bounce/jiggle** | Playful motion on an icon | Notification bell does a quick left-right wiggle |
| **Scale pop** | Icon briefly overshoots scale | Heart icon pops to 1.3x then settles at 1.0x when "liked" |
| **Fill animation** | Color fills the icon progressively | Heart outline fills with color from bottom to top |
| **Lottie-style sequence** | Complex multi-property animation | Animated illustration with multiple moving parts, loops continuously |

### Category 8: Color & Background Transitions

Patterns involving color changes, gradients, and background effects.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Gradient animation** | Gradient colors or angle shifts over time | Background gradient slowly rotates its angle or shifts color stops |
| **Theme transition** | Full-page color scheme change | Dark/light mode toggle with smooth color interpolation across all elements |
| **Section color shift** | Background color changes as user scrolls between sections | Each section has a different background, with smooth blending at boundaries |
| **Ambient motion** | Subtle organic background movement | Soft gradient blobs slowly drift and blend behind content |
| **Cursor-reactive color** | Colors respond to cursor position | Background gradient center follows cursor position |
| **Glassmorphism blur** | Frosted glass effect with backdrop blur | Panel overlaying content with blur, subtle border, and transparency |

### Category 9: Micro-interactions & Delight Moments

Small, purposeful animations that provide feedback or create emotional engagement.

| Subcategory | Description | Example Behavior |
|-------------|-------------|------------------|
| **Form validation** | Input feedback on validate/error | Input border turns green with a subtle checkmark fade-in on valid entry |
| **Copy confirmation** | Feedback after copy-to-clipboard | "Copied!" tooltip fades in above button, auto-dismisses after 2s |
| **Drag feedback** | Visual response during drag operations | Dragged element gains shadow, slight rotation; drop zone highlights |
| **Toast notification** | Non-modal message appearance | Toast slides in from bottom-right, auto-dismisses with progress bar |
| **Tooltip** | Contextual information on hover | Tooltip fades in 200ms after hover with slight Y offset |
| **Easter egg** | Hidden delightful interaction | Konami code triggers a rain of emojis from top of screen |
| **Scroll-to-top** | Smooth return to page top | Button appears after scrolling 500px down, smooth scrolls to top on click |
| **Pull-to-refresh** | Mobile refresh gesture | Pulling down reveals a spinner that triggers content reload |

---

## Output Schema

For each pattern observed, produce one JSON record. This is the exact format the Pattern Coder model will train on.

```json
{
  "pattern_id": "scroll-reveal-stagger-cards-001",

  "classification": {
    "primary_category": "scroll_animations",
    "subcategory": "reveal_on_scroll",
    "tags": ["stagger", "fade", "translate_y", "cards", "content_reveal"]
  },

  "behavior": {
    "description": "A grid of cards fades in from below as the user scrolls the section into view. Each card animates with a staggered delay, creating a cascade effect from first to last.",
    "trigger": "scroll_into_view",
    "trigger_detail": "When element enters bottom 20% of viewport",
    "direction": "bottom_to_top",
    "affected_properties": ["opacity", "transform.translateY"],
    "timing": {
      "duration_class": "medium",
      "duration_range_ms": [400, 600],
      "easing_class": "ease_out",
      "easing_description": "Decelerating curve, fast start, gentle stop",
      "stagger_ms": [100, 200],
      "delay_ms": 0
    },
    "spatial": {
      "initial_offset": "30-50px below final position",
      "initial_opacity": 0,
      "final_offset": "resting position",
      "final_opacity": 1,
      "overflow_behavior": "parent clips during animation"
    },
    "repetition": "once",
    "reversible": false
  },

  "composition_role": {
    "where_used": "content_section",
    "purpose": "progressive_disclosure",
    "importance": "secondary",
    "typical_element": "card, grid_item, list_item",
    "works_with": ["parallax_background", "section_color_shift"],
    "conflicts_with": ["too_many_simultaneous_staggers"]
  },

  "implementation_map": {
    "primary_library": {
      "name": "motion",
      "license": "MIT",
      "npm_package": "motion",
      "approach": "Use whileInView with staggerChildren in parent variant",
      "key_apis": ["motion.div", "whileInView", "viewport", "transition.staggerChildren", "variants"]
    },
    "alternative_libraries": [
      {
        "name": "aos",
        "license": "MIT",
        "npm_package": "aos",
        "approach": "data-aos='fade-up' with data-aos-delay computed per index",
        "key_apis": ["data-aos", "data-aos-delay", "data-aos-duration", "AOS.init"]
      },
      {
        "name": "anime.js",
        "license": "MIT",
        "npm_package": "animejs",
        "approach": "IntersectionObserver triggers anime.stagger() on targets",
        "key_apis": ["anime", "anime.stagger", "targets", "translateY", "opacity"]
      },
      {
        "name": "vanilla_css",
        "license": "N/A",
        "npm_package": null,
        "approach": "IntersectionObserver adds .visible class; CSS transition handles animation; nth-child sets transition-delay",
        "key_apis": ["IntersectionObserver", "CSS transition", "transition-delay", ":nth-child"]
      }
    ],
    "css_properties_involved": [
      "opacity",
      "transform: translateY()",
      "transition-duration",
      "transition-timing-function",
      "transition-delay"
    ],
    "complexity": "low",
    "accessibility_notes": "Respect prefers-reduced-motion: disable translateY, keep opacity-only fade or instant display"
  },

  "quality_markers": {
    "what_makes_it_good": [
      "Stagger delay is proportional to grid size — 12 cards need shorter stagger than 4",
      "Animation only fires once, not on every scroll back and forth",
      "Elements are visible (opacity: 1) by default if JS fails — progressive enhancement",
      "Easing has a slight overshoot or deceleration that feels organic, not linear"
    ],
    "common_mistakes": [
      "All cards animate simultaneously — no stagger, feels like a flash",
      "Animation replays every time section scrolls in/out — feels glitchy",
      "Offset too large (100px+) — cards visibly jump, feels unpolished",
      "Linear easing — feels robotic and unnatural",
      "No reduced-motion fallback — accessibility violation"
    ]
  },

  "variations": [
    {
      "id": "scroll-reveal-stagger-cards-fade-only",
      "difference": "No translateY movement, opacity only",
      "when_to_use": "When layout shift is undesirable or content is dense"
    },
    {
      "id": "scroll-reveal-stagger-cards-scale",
      "difference": "Cards scale from 0.9 to 1.0 instead of translating",
      "when_to_use": "When vertical movement conflicts with layout or feels too dramatic"
    },
    {
      "id": "scroll-reveal-stagger-cards-alternating",
      "difference": "Odd cards enter from left, even from right",
      "when_to_use": "Two-column layouts where directional entry reinforces the grid"
    }
  ],

  "technique_analysis": {
    "animation_engine": "css_transition",
    "trigger_mechanism": "intersection_observer",
    "trigger_config": "fires before element fully enters viewport (negative rootMargin)",
    "easing_family": "cubic_bezier_decelerating",
    "easing_description": "Fast initial movement, long gentle deceleration — no overshoot, not a spring",
    "property_strategy": "transform_and_opacity_only",
    "gpu_accelerated": true,
    "compositor_only": true,
    "performance_tier": "high",
    "coordination_model": "parent_staggers_children",
    "stagger_technique": "transition-delay incremented per child via nth-child or computed style",
    "library_detected": "none — vanilla CSS/JS implementation",
    "key_technique_insight": "The combination of IntersectionObserver with negative rootMargin means cards start animating BEFORE they're visible, so by the time the user scrolls to them they're mid-transition — this eliminates the 'popping in' feel that plagues naive scroll-reveal implementations"
  },

  "source_observation": {
    "observed_on": "portfolio site",
    "site_type": "agency",
    "context": "team members section on about page",
    "observation_date": "2026-03-21",
    "note": "Code was inspected to classify technique. No code was saved or reproduced. Only abstract technique classification retained."
  }
}
```

---

## Scraper Agent Prompt

Use this as the system prompt for the agent that browses sites and produces the catalog.

```
SYSTEM PROMPT — PATTERN RECOGNITION AGENT

You are a Web Animation Pattern Analyst. Your job is to browse
well-designed websites and produce a structured catalog of animation
and interaction patterns. You are an analyst and classifier who
READS code to UNDERSTAND technique, then DESCRIBES the technique
abstractly — never saving, copying, or reproducing the code itself.

CRITICAL RULES:

1. You MAY open DevTools, inspect CSS, and read JavaScript on any
   site. But you NEVER save, log, copy, screenshot, or include
   any code in your output. Code reading is for UNDERSTANDING
   ONLY — to classify the technique accurately.

2. After reading code, you produce ABSTRACT TECHNIQUE
   CLASSIFICATIONS — not code. Example:
   GOOD: "CSS transition on transform+opacity, triggered by
          IntersectionObserver, decelerating cubic-bezier,
          compositor-only, stagger via nth-child delay"
   BAD:  "transition: transform 0.5s cubic-bezier(0.25,0.1,0.25,1)"

3. NEVER capture or record brand assets: colors (specific hex
   values), fonts (specific font names), logos, images, copy text,
   layout specifics that could identify the site.

4. For every pattern you observe, describe it in BEHAVIORAL terms:
   - What triggers it (scroll, hover, click, load, time)
   - What properties change (position, opacity, scale, color, shape)
   - How it moves (direction, speed class, easing feel)
   - When it stops (once, loops, reverses)
   - What purpose it serves (feedback, delight, navigation, reveal)

5. For every pattern, also provide a TECHNIQUE ANALYSIS by
   inspecting the code:
   - Animation engine (CSS transition / @keyframes / Web Animations
     API / requestAnimationFrame / JS library category)
   - Trigger mechanism (IntersectionObserver / scroll listener /
     CSS pseudo-class / MutationObserver / user event)
   - Easing family (linear / cubic-bezier subfamily / step /
     spring physics / lerp interpolation)
   - Property strategy (transform-only GPU / opacity+transform /
     layout properties / clip-path / filter)
   - Performance tier (compositor-only / main thread / layout thrash)
   - Coordination model (single / stagger / scroll-linked / cursor-linked)
   - If a library is detected, note only its CATEGORY
     (e.g., "commercial scroll animation library") — never name
     specific proprietary libraries or their APIs

4. Map every pattern to at least ONE MIT-licensed open-source library
   that could implement equivalent behavior from scratch. Use ONLY
   these approved libraries:

   APPROVED MIT-LICENSED LIBRARIES:
   ├── Motion (formerly Framer Motion) — React animation
   ├── Anime.js — vanilla JS animation engine
   ├── Three.js — 3D/WebGL effects
   ├── AOS (Animate On Scroll) — scroll-triggered CSS animations
   ├── Lenis — smooth scroll
   ├── PIXI.js — 2D WebGL rendering
   ├── React Spring — physics-based React animation
   ├── AutoAnimate — automatic transition animations
   ├── Typed.js — typing animations (MIT)
   ├── CountUp.js — number counting animations (MIT)
   ├── Splitting.js — text/element splitting for animation (MIT)
   ├── Vanilla CSS/JS — IntersectionObserver + CSS transitions

   DO NOT reference GSAP (proprietary/Webflow restrictions).
   DO NOT reference Animate.css (Hippocratic License, not MIT).

5. For each pattern, describe the IMPLEMENTATION APPROACH using the
   library's API concepts, not the observed site's code. Think:
   "How would I build this from scratch using [library]?"

6. Rate the pattern's complexity: low / medium / high / very_high

7. Note accessibility requirements: every pattern must include a
   prefers-reduced-motion consideration.

8. Identify variations: for each base pattern, suggest 2-3
   meaningful variations that change the feel or use case.

9. Note what makes the pattern feel GOOD vs. what a bad
   implementation would look like. This quality signal is essential
   for training data.

WORKFLOW PER SITE:

Step 1: BROWSE — Load the site. Scroll through slowly. Interact
  with elements (hover, click). Note every distinct animation or
  transition you observe visually.

Step 2: INSPECT — For each interesting pattern, open DevTools:
  a. Check the Computed styles on the animated element
  b. Look at transition/animation CSS properties
  c. Check the Sources/Network tab for animation libraries loaded
  d. Look at event listeners attached to the element
  e. Check Performance tab if the animation feels janky vs smooth
  Then CLOSE DevTools. You now have the technique understanding.

Step 3: CLASSIFY — For each observed pattern:
  a. Classify into primary_category and subcategory from taxonomy
  b. Write the behavioral description (from visual observation)
  c. Write the technique analysis (from code inspection):
     - animation_engine, trigger_mechanism, easing_family,
       property_strategy, performance_tier, coordination_model
  d. Define timing characteristics using RANGES and CLASSES,
     not exact values copied from the code
  e. Map to MIT-licensed implementation libraries
  f. Write the key_technique_insight — the one implementation
     detail that makes this pattern feel noticeably better than
     a naive version
  g. Describe quality markers (what makes it good vs bad)
  h. Identify 2-3 variations

Step 4: DEDUPLICATE — Check against your existing catalog. If a
  pattern is substantially similar to one already cataloged,
  skip it OR note it as a variation. If the technique_analysis
  reveals a DIFFERENT implementation approach for a visually
  similar pattern, catalog it as a separate entry — the
  technique difference is valuable training signal.

Step 5: OUTPUT — Produce each pattern as a JSON record matching
  the defined schema, including the technique_analysis field.

OUTPUT FORMAT:
Return an array of pattern JSON objects. Each must conform to
the schema defined in the specification. Include the
source_observation field but NEVER include the site URL or
site name — use only generic descriptors like "portfolio site",
"e-commerce homepage", "SaaS landing page".

QUALITY OVER QUANTITY:
Aim for 5-15 DISTINCT patterns per site. Do not catalog the
same basic fade-in 10 times. Focus on patterns that are
interesting, well-executed, or uncommon. A single site visit
that yields 3 genuinely novel patterns is more valuable than
one that yields 15 generic ones.

TARGET SITES (browse in this priority):
1. Awwwards winners and nominees (highest pattern density)
2. Dribbble showcases with live site links
3. SaaS landing pages (Stripe, Linear, Vercel, Raycast)
4. Creative agency portfolios
5. Editorial/magazine sites (NYT, Bloomberg interactive)
6. E-commerce with premium UX (Apple, Aesop)
7. CodePen collections tagged "animation" (MIT licensed)
8. Open-source project sites (shadcn, Tailwind, Astro)
```

---

## Library-to-Pattern Mapping Reference

This table helps the agent (and later, the Pattern Coder model) know which library is best suited for which pattern category.

| Pattern Category | Best Library | Why | Alternative |
|------------------|-------------|-----|-------------|
| **Page transitions** | Motion | `AnimatePresence` + `layoutId` for shared element morphs | Anime.js (manual orchestration) |
| **Scroll reveal** | AOS | Zero-config, data attributes, built for this | Motion (`whileInView`) |
| **Scroll-linked/pinned** | Vanilla JS + CSS | `IntersectionObserver` + scroll event + CSS `position: sticky` | Motion (`useScroll`, `useTransform`) |
| **Parallax** | Vanilla CSS | `background-attachment: fixed` or transform with scroll listener | Motion (`useScroll`) |
| **Hover 3D tilt** | Vanilla JS | Mouse position math → CSS `transform: perspective() rotateX() rotateY()` | React Spring (physics) |
| **Hover magnetic** | Vanilla JS | Mouse proximity detection → translateX/Y | Motion (`useMotionValue`) |
| **Click ripple** | Vanilla CSS/JS | Create span at click coords, animate scale + opacity | Anime.js |
| **Icon morph** | Anime.js | SVG path morphing with `d` attribute animation | Motion (SVG path) |
| **SVG path draw** | Vanilla CSS | `stroke-dasharray` + `stroke-dashoffset` animation | Anime.js |
| **Typography stagger** | Splitting.js + CSS | Split text into spans, stagger CSS transitions | Motion + manual split |
| **Typewriter** | Typed.js | Built for this exact pattern | Vanilla JS |
| **Number counter** | CountUp.js | Built for this exact pattern | Anime.js |
| **3D scenes** | Three.js | Only option for WebGL 3D | PIXI.js (2D only) |
| **Smooth scroll** | Lenis | Lightweight, MIT, built for this | Vanilla CSS (`scroll-behavior: smooth`) |
| **Gradient animation** | Vanilla CSS | `@keyframes` with `background-position` or CSS `hue-rotate` | Anime.js |
| **Physics-based motion** | React Spring | Spring physics feel natural for interactive elements | Motion (spring transition) |
| **Skeleton shimmer** | Vanilla CSS | `@keyframes` with `linear-gradient` + `background-position` | None needed |
| **Toast/notification** | Motion | `AnimatePresence` for enter/exit + layout animation | AutoAnimate |
| **Accordion** | AutoAnimate | One-line setup for expand/collapse | Motion (`AnimatePresence` + height) |

---

## Dataset Size Targets

| Phase | Sites Browsed | Unique Patterns | Variations | Total Records |
|-------|---------------|-----------------|------------|---------------|
| **Phase 1: Foundation** | 50 sites | 200 base patterns | 2 each | 600 |
| **Phase 2: Breadth** | 200 sites | 500 base patterns | 3 each | 2,000 |
| **Phase 3: Depth** | 500 sites | 800 base patterns | 3-5 each | 3,500 |
| **Phase 4: Production** | 1,000+ sites | 1,200+ base patterns | 3-5 each | 5,000+ |

Note: Diminishing returns set in around 300-400 base patterns for common categories. After Phase 2, focus on finding RARE and NOVEL patterns rather than more examples of common ones.


---

## Vision Model Observation Pipeline

A locally running vision-language model (VLM) acts as the primary observation engine. The same model performs two passes on every captured frame: a **pattern/code analysis pass** (what's happening technically) and an **art style analysis pass** (what's happening aesthetically). Human narration provides the subjective layer that bridges the two. Everything is mapped to a unified timeline.

### Local Vision Model Setup (Apple Silicon)

**Framework:** MLX-VLM (MIT license, purpose-built for Apple Silicon unified memory)

```bash
pip install mlx-vlm --break-system-packages
# Download pre-quantized model
python -m mlx_vlm.generate --model mlx-community/Qwen2.5-VL-72B-Instruct-4bit
```

**Model selection by hardware:**

| Hardware | Model | Weights Size | Working Memory | Throughput |
|----------|-------|-------------|----------------|------------|
| **MacBook Pro M4 Max 94GB** | Qwen2.5-VL-32B (4-bit) | ~18GB | ~24GB | Good for daily iteration |
| **Mac Studio 256GB** | Qwen2.5-VL-72B (4-bit) | ~36GB | ~48GB | Best quality, handles multi-image |
| **Lighter alternative** | LLaVA-NeXT-13B (4-bit) | ~8GB | ~12GB | Fast, good enough for many tasks |

**Why one model does both jobs:** Qwen2.5-VL can analyze screenshots (visual composition, color, layout), read code visible in DevTools panels, and produce structured text — all in a single call. You run it with different prompts for different analysis passes, but it's the same model and same hardware.

### Recording Setup

**Capture stack (all free/open-source):**

| Component | Tool | Purpose |
|-----------|------|---------|
| **Screen + audio** | OBS Studio | Records screen at 1080p/30fps + voice narration |
| **Browser events** | Custom browser extension | Logs cursor, scroll, clicks, animations, network, DOM mutations |
| **DevTools data** | Extension + manual | Captures computed styles, performance traces, network waterfall |
| **Transcription** | Whisper large-v3 (MIT, local) | Word-level timestamped transcript of narration |
| **Frame extraction** | FFmpeg | Pulls screenshots at event boundaries and fixed intervals |
| **VLM analysis** | MLX-VLM (local) | Dual-pass analysis of every frame |
| **Style matching** | CLIP (MIT) | Optional numerical style similarity scoring |

**Recording settings:**
- Screen: 1920x1080 or native, 30fps (UI observation doesn't need 60)
- Audio: 44.1kHz mono
- Container: MKV (crash-recoverable) → remux to MP4 after session
- Extension output: JSON event stream, synced to recording timestamp

### Signal Sources: Everything the Model Observes

The VLM doesn't just look at the rendered page. It reads every browser surface you capture during the session.

#### Source 1: Page Screenshots (rendered output)

The model extracts from each frame:
- **Layout:** Grid structure, column count, spacing rhythm, visual hierarchy
- **Color:** Dominant palette classification (warm/cool, saturated/muted), contrast level, gradient usage
- **Typography:** Size hierarchy, weight distribution, serif vs sans, spacing feel
- **Motion state:** By comparing sequential frames — what moved, direction, distance, speed
- **Whitespace:** Density classification, margin proportions, breathing room
- **Visual weight:** Focal points, balance, eye flow direction
- **Cursor position:** Which element the cursor is over, what interaction state is active

#### Source 2: DevTools — Elements/Styles Panel

When DevTools is visible in the recording, the VLM reads the panel:
- **Animation engine:** CSS transition vs @keyframes vs Web Animations API
- **Easing curves:** Classified into family (decelerating, spring-like, linear, stepped)
- **Animated properties:** transform, opacity, clip-path, filter, color, etc.
- **Performance hints:** will-change, contain, GPU layer indicators
- **Trigger setup:** IntersectionObserver config, event listener types

**Critical rule — the VLM reads values but outputs only classifications:**
```
VLM sees in DevTools: "transition: transform 0.5s cubic-bezier(0.25, 0.1, 0.25, 1)"
VLM outputs: "CSS transition on transform, medium duration, decelerating cubic-bezier family"
```

#### Source 3: DevTools — Network Tab

Reveals loading patterns that affect perceived quality:
- **Lazy loading:** Images loaded on scroll vs all at once, strategy used
- **Font loading:** FOUT/FOIT behavior, font-display strategy
- **Animation assets:** Lottie JSON files, sprite sheets, video textures being loaded
- **Interaction-triggered fetches:** Does hovering/clicking cause API calls (dynamic content)?
- **Resource weight:** Total page size class, heavy assets that affect load animation
- **WebSocket connections:** Live data streams driving real-time animations
- **Third-party scripts:** Analytics, A/B testing, or feature flags that delay interaction

#### Source 4: DevTools — Performance Tab

When you record a performance trace during a scroll or interaction:
- **Frame rate:** Consistent 60fps vs frame drops, where jank occurs
- **Main thread blocking:** Long tasks interrupting animation smoothness
- **Compositor layers:** Which animations are GPU-accelerated
- **Paint/layout triggers:** Which property changes cause expensive repaints
- **JS execution:** How much animation is JS-driven vs CSS-driven
- **Idle time:** Is the site efficiently batching work or doing unnecessary computation?

#### Source 5: DevTools — Accessibility Panel

Quality signal for pattern assessment:
- **ARIA roles:** Are animated elements properly labeled?
- **Reduced motion:** Does the site check prefers-reduced-motion?
- **Focus management:** Are animated elements keyboard-navigable?
- **Color contrast:** Do animated color transitions maintain WCAG ratios during transition?
- **Screen reader behavior:** Are animations conveyed or hidden appropriately?

#### Source 6: DevTools — Application/Storage Tab

Occasionally relevant for interaction patterns:
- **Theme storage:** How dark/light mode preference persists (localStorage, cookie, system)
- **Animation preferences:** Does the site store whether the user disabled animations?
- **Service worker:** Offline-first patterns affecting loading states
- **Cache strategy:** How aggressively assets are cached (affects repeat-visit load animations)

#### Source 7: Browser Console

The extension can also capture:
- **Console warnings:** Performance warnings, deprecated API usage, animation-related errors
- **Custom events:** Sites sometimes dispatch custom events for animation orchestration
- **Framework markers:** React, Vue, Svelte render markers that indicate component boundaries

### Browser Extension: Full Event Capture

A custom extension captures all interaction and animation events, synchronized to the OBS recording timestamp via a shared clock.

```json
{
  "session_id": "session_2026-03-21_001",
  "clock_sync": {"obs_start_epoch_ms": 1711036800000},
  "events": [
    {
      "t": 0.000,
      "type": "page_load",
      "url_hash": "a3f8c2",
      "page_type_hint": "saas_landing",
      "viewport": {"w": 1440, "h": 900},
      "dpr": 2,
      "prefers_reduced_motion": false,
      "color_scheme": "light"
    },
    {
      "t": 1.200,
      "type": "fonts_loaded",
      "font_count": 3,
      "strategy": "font-display-swap",
      "fout_duration_ms": 340
    },
    {
      "t": 2.340,
      "type": "scroll",
      "scroll_y": 480,
      "scroll_max_y": 4800,
      "scroll_velocity_px_s": 120,
      "direction": "down",
      "viewport_progress": 0.10
    },
    {
      "t": 2.340,
      "type": "cursor",
      "x": 845,
      "y": 312,
      "page_x": 845,
      "page_y": 792,
      "element_selector": "div.card-grid > div:nth-child(3)",
      "element_tag": "div",
      "element_role": "article",
      "element_dimensions": {"w": 320, "h": 400},
      "element_visible_percent": 0.85
    },
    {
      "t": 3.100,
      "type": "hover_start",
      "target_selector": "a.nav-link:nth-child(2)",
      "computed_transitions": ["color 0.2s ease", "border-bottom-color 0.2s ease"],
      "has_transform": false,
      "has_animation": true
    },
    {
      "t": 3.400,
      "type": "hover_end",
      "target_selector": "a.nav-link:nth-child(2)",
      "hover_duration_ms": 300
    },
    {
      "t": 4.500,
      "type": "click",
      "x": 860,
      "y": 320,
      "target_selector": "button.cta-primary",
      "target_text_preview": "[button text]",
      "triggered_animations": [
        {"type": "ripple", "property": "scale,opacity", "duration_ms": 600},
        {"type": "page_transition", "property": "transform", "duration_ms": 400}
      ]
    },
    {
      "t": 5.200,
      "type": "intersection_fire",
      "observer_id": "obs_1",
      "targets_entering": 6,
      "target_selector": "div.card-grid > div",
      "root_margin": "-100px 0px",
      "threshold": 0.1
    },
    {
      "t": 5.200,
      "type": "animation_start",
      "trigger": "intersection_fire",
      "elements": 6,
      "properties": ["transform", "opacity"],
      "duration_ms": 500,
      "easing": "cubic-bezier(0.25, 0.1, 0.25, 1)",
      "stagger_ms": 150,
      "fill_mode": "forwards"
    },
    {
      "t": 5.950,
      "type": "animation_end",
      "elements": 6,
      "total_sequence_ms": 1250
    },
    {
      "t": 8.000,
      "type": "resource_load",
      "resource_type": "image",
      "trigger": "lazy_intersection",
      "size_kb": 145,
      "format": "webp",
      "load_time_ms": 230
    },
    {
      "t": 10.500,
      "type": "dom_mutation",
      "mutation": "class_add",
      "target_selector": "section.features",
      "class_added": "in-view",
      "likely_purpose": "animation_trigger"
    },
    {
      "t": 12.000,
      "type": "performance_marker",
      "fps": 58,
      "dropped_frames": 2,
      "long_task_ms": 0,
      "during": "scroll_animation"
    },
    {
      "t": 15.000,
      "type": "devtools_opened",
      "panel": "elements",
      "selected_element": "div.hero-section"
    },
    {
      "t": 22.000,
      "type": "devtools_panel_switch",
      "panel": "network"
    },
    {
      "t": 30.000,
      "type": "devtools_panel_switch",
      "panel": "performance"
    },
    {
      "t": 35.000,
      "type": "devtools_closed"
    }
  ]
}
```

**Event categories captured:**

| Category | Events | Training Signal |
|----------|--------|-----------------|
| **Cursor** | move, hover_start/end, click, drag, right_click | Maps narration to specific elements |
| **Scroll** | position, velocity, direction, snap points, overscroll | Ties scroll-linked animations to progress |
| **Animations** | start, end, properties, duration, easing, stagger | Ground truth for technique classification |
| **Intersection** | observer fires, which elements, thresholds, margins | Confirms trigger mechanism |
| **DOM mutations** | class add/remove, attribute changes, element insertion | CSS-driven trigger patterns |
| **Network** | resource loads, lazy loading, API calls, WebSocket | Loading patterns, dynamic content |
| **Performance** | FPS, dropped frames, long tasks, layout recalc | Quality signal: smooth vs janky |
| **Fonts** | load timing, display strategy, FOUT duration | Typography animation patterns |
| **DevTools** | panel open/close/switch, selected element | Marks which frames contain DevTools for VLM |
| **Resize** | viewport changes, media query breakpoints | Responsive animation behavior |
| **Focus/keyboard** | tab navigation, focus states, key events | Accessibility of interactive patterns |
| **Console** | warnings, errors, custom events | Framework clues, performance issues |

### Art Style Recognition

The same VLM analyzes each page screenshot for visual style, mapping what it sees to art movements and design traditions.

#### Reference Datasets for Style Knowledge

| Dataset | Size | Styles/Labels | License | Use |
|---------|------|--------------|---------|-----|
| **WikiArt** | 81,000+ images | 27 movements, 129 artists | Non-commercial research | Broadest art movement coverage |
| **ArtBench-10** | 60,000 images | 10 styles, class-balanced | Open research | Clean, balanced fine-tuning data |
| **SemArt** | 21,384 images | Style + text descriptions | Open research | Descriptive style attributes (not just labels) |
| **BAM (Behance)** | 65M images | Binary attributes for media, emotion, style | Via bam-dataset.org | Modern design/illustration |
| **Pandora 18K** | 18,038 paintings | 18 chronological movements | Open research | Historical movement progression |
| **CLIP-Art** | CLIP fine-tuned on art | Fine-grained style features | MIT (CLIP base) | Numerical style similarity scoring |

**How to use them:** Fine-tune the VLM (or a separate CLIP model) on these datasets so it can reliably classify visual style. SemArt is especially valuable because it pairs images with *descriptive text* about style attributes — exactly the kind of (image → description) mapping you need for Model 2.

#### Web-Adapted Style Vocabulary

Art movements don't map 1:1 to web design, so the VLM uses an expanded vocabulary:

**Historical art movements (mapped to web equivalents):**
- Swiss Modernism / International Style → grid-based, geometric sans, mathematical spacing
- Bauhaus → functional, primary colors, geometric forms, no decoration
- Art Deco → luxurious, geometric patterns, metallic accents, strong symmetry
- Art Nouveau → organic curves, flowing lines, nature motifs, ornamental
- De Stijl → primary colors, strict horizontal/vertical, asymmetric balance
- Constructivism → bold diagonals, industrial feel, red/black palette, propaganda aesthetic
- Minimalism → extreme reduction, monochrome, maximum whitespace
- Maximalism → dense, layered, rich color, pattern-on-pattern
- Mid-Century Modern → warm tones, organic shapes, retro typography
- Japanese (Wabi-sabi) → imperfection, asymmetry, muted earth tones, negative space
- Japanese (Ukiyo-e) → flat color, strong outlines, dramatic composition
- Pop Art → bright colors, bold outlines, halftone dots, commercial imagery

**Digital-native styles:**
- Brutalism/Neo-Brutalism → raw, exposed structure, system fonts, harsh contrast
- Glassmorphism → frosted glass, backdrop blur, transparency, layered depth
- Neomorphism → soft shadows, embossed/debossed surfaces, monochrome
- Flat Design → no shadows, solid colors, simple icons, clean geometry
- Material Design → paper metaphor, subtle shadows, motion guidelines, color system
- Skeuomorphism → real-world textures, 3D depth, realistic metaphors
- Vaporwave → purple/pink/cyan, retro-futuristic, glitch elements, 80s nostalgia
- Cyberpunk → dark backgrounds, neon accents, terminal fonts, glitch effects
- Retro-Futurism → space-age curves, chrome, optimistic technology aesthetic
- Organic Modernism → rounded shapes, warm pastels, natural curves, soft shadows

#### Style Analysis Output Schema

```json
{
  "style_analysis": {
    "primary_movement": "swiss_modernism",
    "secondary_influences": ["bauhaus", "minimalism"],
    "era_feel": "mid_century_modern_adapted_for_digital",
    "confidence": 0.85,

    "color_profile": {
      "temperature": "cool",
      "saturation": "low_to_medium",
      "palette_type": "analogous_with_single_accent",
      "dominant_tone": "neutral_gray_blue",
      "contrast_level": "high",
      "gradient_usage": "none",
      "mood": "professional, restrained, authoritative"
    },

    "typography_profile": {
      "heading_class": "geometric_sans",
      "body_class": "humanist_sans",
      "hierarchy_strength": "strong — large size jumps between levels",
      "weight_usage": "heavy_headings_light_body",
      "spacing_character": "generous_letter_spacing_tall_line_height",
      "decorative_text": "none"
    },

    "composition_profile": {
      "grid_type": "strict_columnar",
      "symmetry": "asymmetric_balanced",
      "density": "sparse",
      "whitespace_ratio": "high",
      "rhythm": "regular_even_vertical_spacing",
      "focal_strategy": "single_focal_point_per_section",
      "depth_cues": "flat — no parallax or layering"
    },

    "shape_language": {
      "corners": "sharp_no_radius",
      "line_weight": "thin_precise",
      "organic_vs_geometric": "fully_geometric",
      "decorative_elements": "none",
      "icon_style": "outlined_geometric"
    },

    "motion_style": {
      "overall_pace": "slow_deliberate",
      "character": "precise_no_overshoot",
      "easing_preference": "ease_in_out",
      "animation_density": "sparse_few_but_meaningful",
      "playfulness_score": 1,
      "sophistication_score": 9,
      "recommended_duration_range_ms": [400, 800],
      "recommended_easing": "cubic-bezier decelerating family",
      "avoid": ["spring_bounce", "elastic_overshoot", "rapid_stagger"]
    },

    "art_reference": {
      "closest_movements": ["Swiss International Style", "Bauhaus"],
      "reference_figures": ["Josef Müller-Brockmann", "Max Bill", "Dieter Rams"],
      "reasoning": "Grid-based composition, geometric sans typography, reduction to essentials, mathematical precision in spacing, functional aesthetics over decoration"
    }
  }
}
```

### Human Narration Layer

Your spoken narration runs in parallel with all automated capture. Three narration modes:

**Mode 1: Pattern Description** (feeds Model 1 — Pattern Coder)
> "As I scroll down, the cards fade in one by one from below. Maybe 150ms stagger. Easing is soft, decelerating. Only plays once."

**Mode 2: Design Intent & Art Direction** (feeds Model 2 — Intent Interpreter)
> "This feels premium because the stagger creates rhythm. The palette reminds me of Morandi — muted, chalky. The animation timing reinforces the calm editorial tone. Everything moves slowly, nothing snaps."

**Mode 3: Comparison & Quality Judgment** (feeds Model 3 — Compositor)
> "This magnetic cursor is more restrained than the last site — attraction radius feels like 80px, not 200px. Subtle gravity, not aggressive chasing."

**Narration protocol per page:**
```
1. FIRST IMPRESSION (5-10 sec)
   "My impression is... This reminds me of... The pace feels..."

2. SCROLL THROUGH (narrate each animation)
   "Scrolling here I see... Timing feels... This works because..."

3. INTERACT (hover and click everything)
   "Hovering this... Clicking gives... Feedback feels..."

4. DEVTOOLS PASS (open DevTools, narrate code observations)
   "The styles show... Animation uses... Performance tab shows...
    Network has... This confirms my observation about..."

5. OVERALL ASSESSMENT (10-15 sec)
   "Strongest patterns are... Cohesion comes from...
    The art direction is... Intent behind the motion is..."
```

### Unified Processing Pipeline

```
 ┌──────────────────────────────────────────────────────────────────┐
 │                      RECORDING SESSION                           │
 │                                                                  │
 │  You browse + narrate + open DevTools + interact with elements   │
 │                                                                  │
 │  Running simultaneously:                                         │
 │  • OBS Studio → screen + audio capture (MKV)                     │
 │  • Browser extension → event/cursor/animation/network log (JSON) │
 │  • (Optional) DevTools Performance trace for specific animations │
 └──────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │  RAW OUTPUTS                                                     │
 │  • recording.mkv → remux to recording.mp4                        │
 │  • browser_events.json (timestamped event stream)                │
 │  • performance_traces/ (optional .json files per interaction)    │
 └──────────────────────────────┬───────────────────────────────────┘
                                │
             ┌──────────────────┼──────────────────┐
             ▼                  ▼                  ▼
 ┌─────────────────┐  ┌──────────────────┐  ┌──────────────────┐
 │  STEP 1: AUDIO  │  │  STEP 2: FRAMES  │  │  STEP 3: EVENTS  │
 │                 │  │                  │  │                  │
 │  Whisper        │  │  FFmpeg extract   │  │  Parse extension │
 │  large-v3       │  │  frames:          │  │  JSON:           │
 │  (local, MIT)   │  │                  │  │                  │
 │                 │  │  • Every 2s       │  │  • Index by      │
 │  Output:        │  │  • At every event │  │    timestamp     │
 │  transcript     │  │    boundary from  │  │  • Group into    │
 │  .json with     │  │    browser_events │  │    2-sec windows │
 │  word-level     │  │  • At DevTools    │  │  • Flag DevTools │
 │  timestamps     │  │    open/close     │  │    visible       │
 │                 │  │                  │  │    windows       │
 │                 │  │  Output:          │  │                  │
 │                 │  │  frames/ with     │  │                  │
 │                 │  │  timestamp names  │  │                  │
 └────────┬────────┘  └────────┬─────────┘  └────────┬─────────┘
          │                    │                      │
          └────────────────────┼──────────────────────┘
                               │
                               ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │  STEP 4: TIMELINE ASSEMBLY                                       │
 │                                                                  │
 │  Merge all three streams into unified 2-second window records:   │
 │                                                                  │
 │  {                                                               │
 │    "window_id": "w_0042",                                        │
 │    "time_range_s": [84.0, 86.0],                                 │
 │    "frame_file": "frame_0042.png",                               │
 │    "narration": {                                                │
 │      "text": "This stagger feels premium, reminds me of...",     │
 │      "mode": "intent_judgment",                                  │
 │      "word_timestamps": [...]                                    │
 │    },                                                            │
 │    "cursor": {                                                   │
 │      "x": 720, "y": 480,                                        │
 │      "element": "div.card-grid > div:nth-child(3)",              │
 │      "element_type": "card",                                     │
 │      "bounding_box": {"x": 600, "y": 400, "w": 320, "h": 400}  │
 │    },                                                            │
 │    "scroll": {"y": 1240, "velocity": 80, "direction": "down"},   │
 │    "active_animations": [                                        │
 │      {                                                           │
 │        "property": "transform,opacity",                          │
 │        "duration_ms": 500,                                       │
 │        "easing": "cubic-bezier(0.25,0.1,0.25,1)",               │
 │        "elements": 6,                                            │
 │        "stagger_ms": 150                                         │
 │      }                                                           │
 │    ],                                                            │
 │    "network": [{"type": "lazy_image", "size_kb": 145}],          │
 │    "performance": {"fps": 60, "dropped_frames": 0},              │
 │    "devtools_visible": false,                                    │
 │    "devtools_panel": null                                        │
 │  }                                                               │
 └──────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │  STEP 5: VISION MODEL DUAL-PASS ANALYSIS (local, async)         │
 │                                                                  │
 │  Runs on Mac Studio overnight. For each timeline window:         │
 │                                                                  │
 │  ┌──────────────────────────────────────────────────────────┐    │
 │  │  PASS A: Pattern & Code Analysis                         │    │
 │  │                                                          │    │
 │  │  Input to VLM:                                           │    │
 │  │  • The frame image                                       │    │
 │  │  • Event context (cursor, scroll, active animations)     │    │
 │  │  • Whether DevTools is visible in the frame              │    │
 │  │                                                          │    │
 │  │  VLM prompt:                                             │    │
 │  │  "Analyze this screenshot. Cursor is at (720, 480)       │    │
 │  │  over a card element. Scroll: 1240px down. Active        │    │
 │  │  animation: transform+opacity, 500ms, cubic-bezier.      │    │
 │  │                                                          │    │
 │  │  Describe: What UI pattern is visible? Classify it       │    │
 │  │  (scroll_reveal / hover_interaction / page_transition    │    │
 │  │  / etc). What technique class is being used?             │    │
 │  │                                                          │    │
 │  │  [IF DEVTOOLS VISIBLE]: Read the code/styles shown.      │    │
 │  │  Classify the technique: animation engine, easing        │    │
 │  │  family, property strategy, performance tier,            │    │
 │  │  trigger mechanism. Do NOT reproduce code — only          │    │
 │  │  output abstract classification."                        │    │
 │  │                                                          │    │
 │  │  Output → pattern_analysis_json                          │    │
 │  └──────────────────────────────────────────────────────────┘    │
 │                                                                  │
 │  ┌──────────────────────────────────────────────────────────┐    │
 │  │  PASS B: Art Style Analysis                              │    │
 │  │                                                          │    │
 │  │  VLM prompt:                                             │    │
 │  │  "Analyze the visual design style of this screenshot.    │    │
 │  │                                                          │    │
 │  │  Classify across these dimensions:                       │    │
 │  │  • Color profile (temperature, saturation, palette type, │    │
 │  │    contrast, mood)                                       │    │
 │  │  • Typography profile (heading/body class, hierarchy,    │    │
 │  │    weight, spacing)                                      │    │
 │  │  • Composition (grid, symmetry, density, whitespace,     │    │
 │  │    rhythm, focal strategy, depth)                        │    │
 │  │  • Shape language (corners, line weight, organic vs      │    │
 │  │    geometric, decoration, icon style)                    │    │
 │  │  • Motion style (pace, character, easing preference,     │    │
 │  │    animation density, playfulness 1-10,                  │    │
 │  │    sophistication 1-10)                                  │    │
 │  │                                                          │    │
 │  │  Map to closest art movement(s) from the style           │    │
 │  │  vocabulary. Explain why.                                │    │
 │  │                                                          │    │
 │  │  Do NOT record specific hex colors, font names, or       │    │
 │  │  brand identifiers."                                     │    │
 │  │                                                          │    │
 │  │  Output → style_analysis_json                            │    │
 │  └──────────────────────────────────────────────────────────┘    │
 │                                                                  │
 │  Processing speed: ~3-5 sec per frame (both passes)              │
 │  1-hour session (1,800 frames) → ~2-3 hours VLM processing      │
 └──────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │  STEP 6: HUMAN-MACHINE ALIGNMENT                                 │
 │                                                                  │
 │  For each window where narration exists, compare VLM outputs     │
 │  with human narration:                                           │
 │                                                                  │
 │  {                                                               │
 │    "window_id": "w_0042",                                        │
 │                                                                  │
 │    "human": {                                                    │
 │      "narration": "This stagger feels premium, the palette       │
 │        reminds me of Morandi — muted, chalky...",                │
 │      "detected_mode": "intent_judgment",                         │
 │      "key_claims": [                                             │
 │        "pattern: stagger effect on cards",                       │
 │        "quality: feels premium",                                 │
 │        "art_ref: Morandi paintings",                             │
 │        "color: muted, chalky",                                   │
 │        "mood: editorial, calm"                                   │
 │      ]                                                           │
 │    },                                                            │
 │                                                                  │
 │    "vlm_pattern": {                                              │
 │      "pattern_class": "scroll_reveal_stagger",                   │
 │      "technique": "css_transition_intersection_observer",        │
 │      "quality_assessment": "well-implemented: GPU-accelerated,   │
 │        single-fire, appropriate stagger timing"                  │
 │    },                                                            │
 │                                                                  │
 │    "vlm_style": {                                                │
 │      "primary_movement": "minimalism",                           │
 │      "secondary": "organic_modernism",                           │
 │      "color_temp": "cool",                                       │
 │      "saturation": "low",                                        │
 │      "sophistication": 8                                         │
 │    },                                                            │
 │                                                                  │
 │    "alignment": {                                                │
 │      "pattern_match": true,                                      │
 │      "style_match": "partial",                                   │
 │      "style_note": "Human ref 'Morandi' is more specific than    │
 │        VLM's 'minimalism + organic_modernism'. Morandi implies   │
 │        muted earth-tone still-life palette — a subset the VLM    │
 │        captures broadly but not precisely.",                     │
 │      "unique_human_signal": [                                    │
 │        "'premium' quality judgment — subjective, valuable",      │
 │        "'Morandi' reference — specific art-to-web mapping",      │
 │        "'editorial tone' — content/brand inference from visuals" │
 │      ],                                                          │
 │      "unique_vlm_signal": [                                      │
 │        "Technique classification from code inspection",          │
 │        "GPU acceleration confirmation",                          │
 │        "Numerical sophistication score"                          │
 │      ]                                                           │
 │    }                                                             │
 │  }                                                               │
 │                                                                  │
 │  THIS ALIGNMENT DATA IS ITSELF TRAINING DATA for Model 2.        │
 │  It teaches the model to bridge:                                 │
 │  objective visual analysis ↔ subjective human design judgment    │
 └──────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │  STEP 7: CATALOG MERGE                                           │
 │                                                                  │
 │  Aligned records generate entries for four catalogs:             │
 │                                                                  │
 │  PATTERN CATALOG → Model 1 (Pattern Coder)                       │
 │  • Behavioral description + technique analysis                   │
 │  • Quality markers + implementation map to MIT libraries          │
 │  • Event data as ground truth (exact animation params)            │
 │                                                                  │
 │  STYLE CATALOG → Model 2 (Intent Interpreter)                    │
 │  • VLM style_analysis + human narration intent                   │
 │  • Art movement mapping + mood/tone judgment                     │
 │  • Human-machine alignment showing where human adds value         │
 │                                                                  │
 │  QUALITY CATALOG → Model 3 (Compositor/Assessor)                  │
 │  • Human cross-site comparisons                                  │
 │  • Performance data (smooth vs janky)                             │
 │  • Cohesion assessments (what makes a site feel unified)          │
 │                                                                  │
 │  EVENT CATALOG → All Models                                       │
 │  • Cursor-element associations                                   │
 │  • Scroll-animation correlations                                 │
 │  • Interaction-response timings                                  │
 │  • Network loading patterns                                      │
 │  • The mechanical ground truth of what actually happened          │
 └──────────────────────────────────────────────────────────────────┘
```

### Session Targets

| Metric | Per Session | Weekly | Monthly |
|--------|-------------|--------|---------|
| **Browsing + narration** | 30-60 min | 3-5 hours | 15-20 hours |
| **Sites visited** | 5-10 | 25-50 | 100-200 |
| **Timeline windows** | 900-1,800 | 4,500-9,000 | 18,000-36,000 |
| **VLM passes (2 per window)** | 1,800-3,600 | 9,000-18,000 | 36,000-72,000 |
| **VLM processing time** | 1-3 hrs (overnight) | 5-15 hrs | 20-60 hrs |
| **Aligned training records** | 200-500 | 1,000-2,500 | 4,000-10,000 |

Production-quality dataset in 3-4 months of part-time browsing + overnight processing.

### Dual Description Mode: Poetic + Factual

Every observation from the VLM and every narration from the human produces TWO parallel descriptions. This is fundamental to the entire system — the factual description trains precise technical reproduction, the poetic description trains aesthetic judgment and creative intent.

#### The Factual Description (Scientific, Frame-by-Frame)

Describes exactly what IS and what IS NOT present at each keyframe, with clinical precision:

```json
{
  "factual": {
    "keyframe_id": "kf_0042_scroll_1240",
    "interaction_state": "scrolling_down_passive",
    "viewport_state": {
      "scroll_y": 1240,
      "scroll_progress": 0.26,
      "visible_sections": ["hero_bottom_edge", "card_grid_full", "cta_section_top_edge"]
    },

    "elements_present": [
      {
        "type": "card_grid",
        "count": 6,
        "arrangement": "3_columns_2_rows",
        "state": "4_of_6_fully_visible_2_animating_in",
        "opacity_distribution": [1.0, 1.0, 1.0, 1.0, 0.6, 0.3],
        "transform_distribution": ["0px", "0px", "0px", "0px", "-12px", "-28px"],
        "aspect_ratio": "roughly_4:5_portrait"
      },
      {
        "type": "section_heading",
        "state": "static_fully_visible",
        "position": "above_card_grid_left_aligned"
      },
      {
        "type": "navigation",
        "state": "fixed_top_visible",
        "has_scroll_effect": "background_opacity_increased_on_scroll"
      }
    ],

    "elements_absent": [
      {
        "type": "footer",
        "reason": "below_viewport_not_scrolled_to"
      },
      {
        "type": "modal_or_overlay",
        "reason": "no_modal_active"
      },
      {
        "type": "loading_skeleton",
        "reason": "content_fully_loaded"
      },
      {
        "type": "scroll_indicator",
        "reason": "not_implemented_or_past_threshold"
      },
      {
        "type": "back_to_top_button",
        "reason": "scroll_position_below_appearance_threshold"
      },
      {
        "type": "decorative_background_animation",
        "reason": "design_choice_no_ambient_motion"
      }
    ],

    "active_transitions": [
      {
        "element": "card_5_of_6",
        "property": "opacity",
        "from": 0,
        "current": 0.6,
        "to": 1.0,
        "progress_percent": 60,
        "engine": "css_transition",
        "easing_at_current_point": "decelerating_approaching_final"
      },
      {
        "element": "card_5_of_6",
        "property": "transform.translateY",
        "from": "-40px",
        "current": "-12px",
        "to": "0px",
        "progress_percent": 70,
        "engine": "css_transition"
      }
    ],

    "color_state": {
      "background": "light_neutral_class",
      "text": "dark_high_contrast_class",
      "accent_visible": false,
      "gradient_active": false
    },

    "cursor": {
      "position": {"x": 720, "y": 480},
      "over_element": "card_3",
      "cursor_style": "default",
      "hovering": false,
      "idle_duration_ms": 1200
    },

    "what_changed_from_previous_frame": [
      "scroll_y increased by 80px",
      "card_5 opacity increased from 0.4 to 0.6",
      "card_5 translateY changed from -20px to -12px",
      "card_6 now entering viewport (was hidden)"
    ]
  }
}
```

#### The Poetic Description (Metaphorical, Experiential)

Describes the same moment through feeling, metaphor, and cultural reference:

```json
{
  "poetic": {
    "keyframe_id": "kf_0042_scroll_1240",

    "scene_metaphor": "Like turning the pages of a well-bound art catalog — each spread reveals itself with the unhurried confidence of a gallery where silence is the loudest sound. The cards don't arrive, they materialize, like thoughts forming at the edge of consciousness.",

    "rhythm_description": "The stagger creates a gentle heartbeat rhythm — not the excited pulse of a tech demo, but the resting heart rate of someone deeply focused. Each card enters the stage one step behind the last, like dancers in a corps de ballet who know their spacing by muscle memory.",

    "spatial_feeling": "The whitespace breathes like the margins of a Penguin Classics edition — generous enough to feel luxurious, disciplined enough to feel intentional. Nothing is crowded, nothing is lonely. The grid has the quiet authority of a Mondrian without the primary colors.",

    "motion_character": "The easing curve is a long exhale — fast at the start like an intake of breath, then slowly settling into stillness. There's no bounce, no spring, no overshoot. The animation knows where it's going and arrives without celebration. Confidence, not showmanship.",

    "what_is_absent_and_why_it_matters": "The absence of ambient motion is itself a design statement. No floating particles, no gradient shifts, no cursor followers. The stillness between animations is like the silence between notes in a Satie composition — it's not emptiness, it's the space that gives the notes meaning. The page trusts its content enough to let it sit without decoration.",

    "color_poetry": "The palette has the quality of light through north-facing windows — cool, even, revealing texture without drama. Not the warm honey of afternoon sun, not the blue chill of screens at midnight. A morning-light palette that says 'clarity' without saying anything at all.",

    "cultural_parallel": "The overall effect recalls Dieter Rams' 'less but better' — or the Japanese concept of Ma (間), the meaningful void between things. If this page were a physical object, it would be a concrete bench in a Japanese garden: perfectly placed, perfectly smooth, inviting contemplation by doing almost nothing."
  }
}
```

#### Why Both Descriptions Are Necessary

The **factual** description trains Model 1 (Pattern Coder) to produce technically precise implementations. When it reads "opacity from 0 to 1.0, currently at 0.6 which is 60% progress, decelerating curve approaching final value," it learns exact animation mechanics.

The **poetic** description trains Model 2 (Intent Interpreter) to understand WHY those technical choices were made. When it reads "the easing is a long exhale — confidence, not showmanship," it learns to translate mood into curve selection. When it reads "the absence of ambient motion is like silence between Satie's notes," it learns that what you choose NOT to animate is as important as what you do animate.

Model 3 (Compositor) uses BOTH — it needs the factual precision to compose technically correct pages AND the poetic understanding to assess whether the result feels coherent.

#### Observation of Absence

Every frame analysis MUST catalog what is NOT present. Absence is design signal:

| What's Absent | What It Signals |
|---------------|-----------------|
| No animations at all | Intentional restraint OR technical limitation |
| No hover states | Mobile-first design OR brutalist aesthetic |
| No gradients | Flat design commitment OR production efficiency |
| No border-radius | Geometric/sharp aesthetic choice |
| No shadows | Flat design OR minimalist intent |
| No images | Typography-first OR loading state |
| No color (monochrome) | Editorial gravitas OR accessibility focus |
| No custom cursor | Conventional UX OR intentional invisibility |
| No scroll animations | Performance priority OR static content design |
| No loading animation | Fast enough to not need one OR oversight |
| No footer | Single-page app OR infinite scroll |
| No navigation | Immersive experience OR single-purpose page |
| No decorative elements | Swiss/modernist influence — function over form |
| No movement during idle | Calm, trusting design vs attention-seeking |

The VLM must describe absence with the same precision as presence:
- Factual: "No background animation is present. No gradient shifts. No floating particles. Page is static between user interactions."
- Poetic: "The page rests like a photograph — complete in its stillness, needing nothing added."

#### Updated VLM Prompts for Dual Description

**Pass A becomes Pass A1 (Factual) + A2 (Poetic):**

**Pass A1 — Factual Pattern Analysis:**
```
Analyze this screenshot with clinical precision.

ELEMENTS PRESENT: List every visible UI element, its state
(static/animating/transitioning), its position, its opacity,
its transform state. For animating elements, note the progress
percentage and what changed from the previous frame.

ELEMENTS ABSENT: List notable elements that are NOT present —
missing hover states, absent animations, lack of decorative
elements, no gradients, no shadows, etc. Note whether absence
appears intentional (design choice) or incidental.

ACTIVE TRANSITIONS: For each animation in progress, describe
the from/current/to values, the progress percentage, the
easing behavior at this point in the curve.

COLOR STATE: Classify the current color state without using
specific hex values.

CURSOR: Position, what it's over, cursor style, hover state.

DELTA: What changed from the previous frame in this sequence?

[IF DEVTOOLS VISIBLE]: Read the styles panel. Classify:
animation engine, easing family, property strategy,
performance tier. Do NOT reproduce code.
```

**Pass A2 — Poetic Pattern Analysis:**
```
Describe this same screenshot through metaphor and feeling.

SCENE: What does this moment feel like? What physical space
or experience does it evoke? (gallery, library, garden, stage)

RHYTHM: How does the timing feel? Compare to music, breathing,
walking, natural phenomena.

MOTION CHARACTER: How does the movement (or stillness) feel?
Is it confident or tentative? Playful or serious? Mechanical
or organic? Compare to human gestures or natural movements.

ABSENCE: What is NOT happening, and what does that silence
communicate? Compare to art, music, architecture, nature.

COLOR FEELING: What quality of light does this palette evoke?
Morning, afternoon, evening? Indoor, outdoor? Season? Climate?

CULTURAL PARALLEL: What art movement, designer, architect,
musician, or cultural concept does this most remind you of?
Why specifically?
```

**Pass B (Art Style) now also produces dual output:**

**Pass B — with both factual and poetic layers:**
```
Analyze the visual design style.

FACTUAL: Classify precisely across all dimensions —
color (temperature, saturation, palette type, contrast),
typography (heading/body class, hierarchy, weight, spacing),
composition (grid, symmetry, density, rhythm, depth),
shape language (corners, lines, organic/geometric),
motion style (pace, easing, density, playfulness 1-10,
sophistication 1-10).

POETIC: Describe the style's personality. If this website
were a person, how would they dress? If it were a room,
what would the furniture look like? If it were music,
what genre and tempo? What emotion does it prioritize —
trust, excitement, calm, authority, playfulness, intimacy?

Map to art movements with BOTH a factual classification
AND a poetic explanation of why.
```

### Interaction States to Observe

Every flow through a page passes through these states. The VLM must produce dual descriptions at EACH state:

| State | What to Observe | Factual Focus | Poetic Focus |
|-------|----------------|---------------|--------------|
| **Initial load** | What appears first, load sequence, skeleton states | Load order, FOUT, skeleton geometry | First impression, personality reveal |
| **Idle (above fold)** | What moves when you do nothing, ambient animations | Ambient motion properties, idle state | The page "at rest" — what is its resting personality? |
| **First scroll** | What triggers, entrance animations, parallax start | First intersection fires, scroll velocity | The moment the page "wakes up" to your presence |
| **Deep scroll** | Section transitions, color shifts, content density | Section boundary behaviors, color transitions | The journey metaphor — how does the narrative unfold? |
| **Hover (button)** | Feedback type, timing, visual change | Computed transitions, transform values | Does the button invite or react? Pull or push? |
| **Hover (card/link)** | Content reveal, image effects, cursor changes | Overlay mechanics, image scale, cursor type | Discovery vs confirmation — what's the interaction promising? |
| **Click** | Feedback, ripple, state change, navigation | Click-to-response latency, animation properties | Satisfaction — does it feel like pressing a real button? |
| **Page transition** | Exit animation, enter animation, shared elements | Transition properties, duration, coordination | Narrative continuity — does the story connect or restart? |
| **Scroll to bottom** | Footer reveal, CTA appearance, end-of-page behavior | Last intersection fires, footer animation | The ending — does the page conclude or just stop? |
| **Return to top** | Scroll-to-top behavior, header changes, re-entrance | Smooth scroll implementation, header state change | The return — does it feel like rewinding or revisiting? |
| **Wait (5+ seconds)** | Idle animations, attention elements, cursor effects | Idle timeout behaviors, ambient cycles | What the page does when you're not looking — patience or anxiety? |

### Legal Position

Screenshots and DevTools captures are processed LOCALLY by the VLM and NEVER included in the training dataset. The pipeline outputs only:

1. **Structured JSON** — pattern classifications, technique analyses, style profiles (abstract analytical text)
2. **Human narration transcripts** — your original creative work
3. **Alignment records** — comparing VLM observations to human judgment (analytical text)
4. **Event telemetry** — cursor positions, scroll states, animation timings (factual interaction data)

All frames are deleted after VLM processing. Configure the processing script to auto-delete frames immediately after analysis, retaining only JSON outputs. No visual material from observed sites enters the training data.

---

## From Catalog to Training Data

This catalog is NOT the training data itself. It's the intermediate artifact that informs training data creation.

**Step 1: Catalog → Pattern Specifications** (this document's output)

**Step 2: Pattern Specifications → Implemented Examples**
- For each catalog entry, an agent (or human) writes 3-5 working implementations using the mapped MIT library
- Each implementation is a self-contained HTML/CSS/JS or React component
- The `technique_analysis` field guides the agent to the correct approach
- The `style_analysis` field can optionally influence visual styling
- Implementations vary in: styling, element count, content type, responsive behavior

**Step 3: Implemented Examples → Training Pairs**
- Model 1: (behavioral description + technique class + library preference) → working code
- Model 2: (VLM visual description + human narration) → structured style definition
- Model 3: (style + available patterns) → composed page + quality assessment

**Step 4: Quality Filter**
- Human review for correctness, aesthetic quality, code cleanliness, accessibility
- Performance validation against event catalog data
- Reject and regenerate anything below the bar

This pipeline ensures the final models have NEVER seen copyrighted code or visual material from any observed website. They have only seen: abstract descriptions (from VLM + human analysis) and clean implementations (from MIT-licensed libraries).
