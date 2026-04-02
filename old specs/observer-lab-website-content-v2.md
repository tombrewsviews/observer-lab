# OBSERVER.LAB — Website Content Document

**Purpose:** Base content for the observer.lab production website.
**Version:** v2.0 — March 2026
**Source:** Spec v2.0 + live implementation review. This version integrates implementation capabilities the spec undersold — anti-pattern detection, neuroaesthetic scoring, aesthetic classification, absence taxonomy, timeline architecture, and browser event capture. Content is aligned with what actually ships.

---

## 1. What Observer Lab Is

Observer Lab is an open AI lab built on a single experimental hypothesis: that teaching AI models to observe the world — through layered human descriptions — produces better fine-tuned models than raw data scraping.

Not a product. Not a company. A working lab and an open experiment.

**Core tagline:**
> Clean data. Better models. No copyright crisis.

**Sub-tagline:**
> Teaching a model to see the world. Not copy it.

**Status:** v0.1.0-alpha · Cohort 01 interest registrations open · LoRA training started

---

## 2. The Problem We're Addressing

The AI industry has a data problem that sits at the intersection of legality, quality, and capability.

**The copyright crisis.** Models are trained on scraped content without consent. Lawsuits are piling up. The industry needs a path forward that doesn't depend on hoping the courts rule in its favor.

**The quality gap.** Raw scraped data is noisy. A million lines of copied code contain less learning signal than a thousand careful descriptions of what that code does, how it's structured, and what it resembles.

**The perception gap.** Current models are strong at recall — weak at genuine perception. They can retrieve facts but struggle to observe the way a skilled human does: noticing structure, feeling tension, drawing comparisons, finding metaphor.

**The taste gap.** AI-generated design has a sameness problem. Models trained on raw pixels reproduce patterns without understanding why those patterns work — or don't. The result is technically correct but aesthetically hollow. The industry calls it slop.

---

## 3. The Value Proposition

Three arguments. Two solid, one speculative. We're honest about which is which.

### Value 01 — Legal Clarity (solid, demonstrable today)

Observer Lab's data is provably clean by construction. It consists entirely of human-authored descriptions. No scraped code, no copied text, no screenshots, no extracted content.

No one can claim ownership of a description someone else wrote. The data lineage is transparent and auditable from the first submission.

This costs more to produce than scraping. That is the point.

### Value 02 — Potentially Better Signal (testing now)

A description of code — what it does, how it feels, what it resembles — may carry more learning signal per token than the code itself. A description of a visual design captures intention, tension, and cultural reference that no pixel array contains.

We don't know yet if this consistently outperforms raw data. The benchmarks will tell us. First LoRA comparisons versus base models are publishing soon.

### Value 03 — A Missing Capability (speculative bet)

Teaching a model to observe the way a skilled human does — across six perceptual layers simultaneously — might be the difference between a model that knows things and one that understands them.

This is the speculative bet. The other two values hold regardless of whether this pans out.

---

## 4. How It Works — Observe, Then Describe

The model does observe the real world — websites, code, visual work, creative artifacts. What it never trains on is the raw extraction.

No scraped code. No screenshots. No copied text. No pixel data. No graphical assets.

Instead: a capture system observes and produces structured description seeds. A human narrates while AI analyzes in parallel. The layered descriptions — and the alignment between human and machine perception — become training data.

**The model trains on the distance between descriptions. That gap is the signal.**

### What "description not extraction" means concretely

| What the system sees | Does NOT output | DOES output |
|---|---|---|
| A website | The HTML source code | Structural description: layout, patterns, relationships |
| A piece of code | The code itself | What it does, how it feels, what it resembles |
| A visual design | Screenshot or image file | Form, color, tension, emotion, metaphor |
| A film frame | Any pixel or frame data | Composition, mood, what it evokes |
| A creative work | Any reproduction of it | Human-authored observation across all six layers |

### The Capture Pipeline

The system works through a multi-stage capture and analysis pipeline. Human and machine observe simultaneously. The richest signal comes from where they agree — and where they don't.

**Stage 1 — Recording.**
The observer browses a website or examines a subject. The system captures three streams simultaneously:

- **Visual frames** — screen capture at ~10fps, producing a continuous visual record
- **Audio narration** — the observer speaks what they notice, what stands out, what feels off
- **Browser events** — a Chrome extension captures what's happening inside the page in real time: animations firing, elements entering the viewport, scroll velocity, cursor position, performance metrics, network activity

These three streams run in parallel. The observer doesn't need to do anything special — just browse and talk.

**Stage 2 — Frame Extraction.**
The recording is decomposed into representative frames. Frames are selected at fixed intervals (every two seconds) and at interaction boundaries — the exact moments when animations fire, scroll positions change, or elements appear. This produces a curated set of snapshots that capture the subject's behavior over time, not just its static appearance.

**Stage 3 — Timeline Assembly.**
Frames, narration transcripts, and browser events are merged into time-aligned windows — each window representing roughly two seconds of observation. Every window contains:

- A representative frame (prioritizing event-boundary moments over arbitrary intervals)
- The observer's spoken narration for that moment
- Cursor and scroll state (where they're looking, how fast they're moving)
- Active animations and transitions
- Performance data (frame rate, dropped frames, long tasks)
- Network activity (resource loading, API calls)

This is the fundamental unit of observation: a two-second window where everything the human sees, says, and does is captured alongside everything the page is doing.

**Stage 4 — AI Analysis.**
A vision-language model analyzes each time window through two passes:

**Pass A — Pattern Analysis:**
- **Factual** — what elements are present, what's absent (and whether absence is intentional restraint or oversight), what transitions are active, how elements are grouped (stagger, grid, cluster), what framing techniques are used (scroll-reveal, clip-mask, opacity-fade, parallax, sticky)
- **Poetic** — what physical space the scene evokes, what the rhythm resembles (music, breathing, nature), whether the motion feels confident or tentative, playful or serious

**Pass B — Style Analysis:**
- **Factual** — primary art movement (Swiss Modernism, Brutalism, Glassmorphism, Vaporwave, and 50+ others), color profile (temperature, saturation, palette type, contrast, mood), typography system (heading/body classification, hierarchy strength, weight usage), composition structure (grid type, symmetry, density, whitespace ratio), motion style (pace, easing preference, animation density, playfulness)
- **Poetic** — if this design were a person, who would it be? If it were music, what genre and tempo? What emotion does it prioritize — trust, excitement, calm, authority, playfulness, intimacy?

Each pass produces both measurable classifications and evocative descriptions. The factual gives structure. The poetic gives depth.

**Stage 5 — Human-Machine Alignment.**
Where human narration exists, the system performs the most valuable step: comparing what the human observed against what the AI detected.

The alignment engine extracts claims from the human's narration (pattern observations, quality judgments, art references, color notes, mood descriptions, technique identifications), classifies the narration mode (pattern description, intent judgment, or comparison), and scores alignment:

- Where do human and machine agree?
- What did the human catch that the machine missed?
- What did the machine detect that the human didn't mention?
- Which perceptual principles bridge the two perspectives?

This human-machine gap is the richest training signal the system produces. It captures not just what's there, but what a skilled observer notices — and what even a skilled observer overlooks.

**Stage 6 — Catalog Compilation.**
All analysis is compiled into four structured catalogs:

- **Pattern catalog** — animation and interaction patterns with classification, technique analysis, and composition role
- **Style catalog** — aesthetic vocabularies with perceptual profiles and human-machine alignment notes
- **Quality catalog** — performance data, design quality scores, anti-pattern flags
- **Event catalog** — interaction correlations, cursor-element associations, scroll-animation relationships

---

## 5. The Six Observation Layers

Every observation is structured across six perceptual layers. Each captures a different dimension of human understanding. A model trained across all six builds depth — the way a person does, not a search engine.

| # | Layer | What It Captures | Role |
|---|---|---|---|
| 01 | **Factual** | What the thing is. Measurable, verifiable, objective. | Foundation |
| 02 | **Structural** | How it is organized. Patterns, hierarchy, relationships. | Architecture |
| 03 | **Comparative** | What it resembles. Calibration through contrast. | Reference |
| 04 | **Metaphorical** | What it stands for. The conceptual frame. | Abstraction |
| 05 | **Emotional** | How it feels. The affective human response. | Resonance |
| 06 | **Poetic** | What it evokes. Language beyond description. | Transcendence |

The system doesn't process these as six separate steps. It captures all six simultaneously through its dual-pass analysis — factual passes cover layers 01-02, poetic passes cover layers 04-06, and comparative context (layer 03) is woven through both. The distinction matters conceptually, not procedurally.

### Example: Three Passes on a Ceramic Bowl

**Pass 01 — Factual + Structural (OQ: 72/100)**
"A ceramic bowl, 18cm diameter, unglazed interior, wheel-thrown. The walls thin progressively from base to rim. Three indentations near the foot ring."

**Pass 02 — Emotional + Metaphorical (OQ: 88/100)**
"It holds like a question posed with both hands. The weight is exactly the weight of something unfinished — not fragile, but careful."

**Pass 03 — Comparative + Poetic (OQ: 96/100)**
"Less like pottery, more like a decision. The bowl does not close. It waits."

*The model trains on the distance between these three descriptions. That gap is the signal.*

---

## 6. The Neuroaesthetic Framework

The system's analysis isn't arbitrary. It's grounded in Ramachandran's eight neuroaesthetic principles — a neuroscience framework for how humans perceive beauty and meaning in visual form.

| Principle | What It Detects | Why It Matters for Training |
|---|---|---|
| **Peak Shift** | Exaggeration of distinctive features | The model learns what makes something *more itself* |
| **Grouping** | Pattern recognition through similarity | The model learns how humans organize visual information |
| **Isolation** | Attention through selective reduction | The model learns what minimalism actually does — and when it's just empty |
| **Problem-Solving** | Engagement through revelation | The model learns why progressive disclosure works |
| **Contrast** | Meaning through opposition | The model learns that hierarchy is created by difference, not decoration |
| **Symmetry** | Order through balance | The model learns when symmetry creates calm and when it creates monotony |
| **Generic Viewpoint** | Preference for canonical perspectives | The model learns which viewing angles humans find natural |
| **Metaphor** | Understanding through analogy | The model learns that a login page can feel like a door or a wall |

Every analysis window is scored against these principles. The dominant principle becomes part of the training signal — teaching the model not just what it sees, but *how humans perceive what they see*.

---

## 7. The Absence Taxonomy

Most AI training data focuses on what's present. Observer Lab also catalogs what's missing.

The system tracks 14 element categories as "present or absent" in every observation window. When something is absent, the system distinguishes between intentional restraint and oversight:

- A website with no animations might be practicing intentional restraint — or it might be a technical limitation.
- A design with no visible navigation might be a bold compositional choice — or a usability failure.
- A layout with no whitespace might be maximalist by design — or simply unfinished.

This absence data is training signal. A model that understands what's *not there* — and why — develops better aesthetic judgment than one that only catalogs what exists.

---

## 8. Design Quality Intelligence

The system includes a 17-rule anti-pattern detector that identifies common design failures across five categories:

**Typography** — orphan titles, font-size proliferation, weight soup, line-length violations
**Color** — gray-on-gray contrast, neon overload, accessibility failures
**Layout** — padding collapse, alignment drift, density overload
**Motion** — animation stutter, duration abuse, scroll hijacking
**Interaction** — invisible affordance, click-target violations

### The Slop Score

Each observation window receives a slop score — a 0-to-100 design quality metric.

Low slop means clean, intentional design. High slop means the kind of generic, unthinking output that gives AI-generated work its sameness problem.

This isn't just quality control. It's training signal. The model learns what good design looks like by learning what bad design looks like too. A dataset that only contains polished work produces models with no concept of failure modes.

### Aesthetic Direction Classification

Every observation is classified into one of ten aesthetic directions:

Brutally minimal · Maximalist chaos · Retro-futuristic · Organic · Luxury · Playful · Editorial · Art deco · Soft · Industrial

Combined with art movement tagging (Swiss Modernism, Brutalism, Glassmorphism, Vaporwave, and 50+ others), this gives each observation a precise position in aesthetic space — not just "this looks nice" but "this is editorial design influenced by Swiss Modernism with a high-contrast color strategy and restrained motion."

---

## 9. The Knowledge Graph Layer

Observations don't exist in isolation. GraphRAG — a pipeline that extracts entities and relationships from documents and builds a structured knowledge graph — connects observations across all six layers into a unified training source.

Instead of treating each annotation as a standalone data point, the graph asks: what entities appear across multiple observations? What connects a factual description of one object to a metaphorical description of another?

Those cross-layer connections are a richer training signal than any single annotation pass produces.

The observation layers become graph nodes. Their relationships become edges. The training set is synthesized from the graph. This is the seventh layer: the relational structure that ties everything together.

### The Five-Stage Training Pipeline

| Step | Stage | What Happens | Output |
|---|---|---|---|
| 01 | Seed Extraction | Capture system generates structured description seeds | Description seeds per subject |
| 02 | Graph Build | Entity extractor builds knowledge graph | Nodes, edges, relationships |
| 03 | Cross-layer Synthesis | GraphRAG connects entities across layers and subjects | Cross-domain signal paths |
| 04 | Training Set Generation | Graph-connected observations synthesized into instruction pairs | Alpaca / ShareGPT format |
| 05 | LoRA Fine-tuning | Graph-connected dataset trains open-weight models | Fine-tuned LoRA adapters |

---

## 10. What the System Actually Produces

The capture pipeline generates rich, structured data at every level:

**Per observation session:**
- Extracted visual frames at temporal intervals and interaction boundaries
- Transcribed human narration with word-level timestamps
- Browser interaction event streams (animations, scroll, cursor, performance, network)
- Time-aligned analysis windows merging all data sources

**Per analysis window (every ~2 seconds of observation):**
- Factual pattern detection — elements present/absent, transitions, grouping, framing techniques
- Poetic pattern interpretation — scene metaphor, rhythm, motion character, cultural parallels
- Factual style classification — art movement, color profile, typography, composition, motion style
- Poetic style interpretation — personality, music analogy, emotion priority
- Neuroaesthetic scoring — dominant perceptual principle, per-principle intensity
- Design quality assessment — slop score, anti-pattern flags, aesthetic direction
- Human-machine alignment — claim extraction, match scoring, unique signals from each side

**Per session catalog:**
- **Pattern catalog** — animation and interaction patterns with classification and technique analysis
- **Style catalog** — aesthetic vocabularies with perceptual profiles and human-machine alignment
- **Quality catalog** — performance data, design quality metrics, anti-pattern flags, slop distribution
- **Event catalog** — interaction correlations, cursor-element associations, scroll-animation relationships

---

## 11. The Browser Event Layer

The Chrome extension captures what's happening inside the page in real time — not just what's visible on screen.

**Animation events** — CSS transitions, Web Animations API calls, intersection observer triggers. The system knows exactly when an element begins moving, what property is changing, and how long it takes.

**Scroll telemetry** — position, velocity, direction, viewport progress. The system knows not just where the observer scrolled, but how they scrolled — fast scanning versus slow reading.

**Cursor tracking** — position, element under cursor, bounding box of target. The system knows what the observer is paying attention to.

**Performance data** — frame rate, dropped frames, long tasks. The system knows when the page is struggling and can correlate performance problems with specific design patterns.

**Network activity** — resource loads, API calls, timing. The system knows what's loading and when, correlating content appearance with data availability.

This event stream is synchronized with screen capture and audio narration to sub-second precision. The result is a complete behavioral record of the observation — what the page did, what the observer did, and what they said about it, all time-aligned.

---

## 12. The Observer Collective

You observe something and describe it. Your description becomes training data. Contributors earn a stake in what is being built.

Quality matters more than quantity. Early contributors are most rewarded. The exact terms are still being designed and will be shared with Cohort 01 first.

**Cohort 01 — Register Your Interest**
No commitment required. We will be in touch with full details.

---

## 13. Open Source

The scraper is open. MIT license.

Everything else — annotation schema, quality scorer, training pipeline, datasets, LoRA adapters, benchmarks — will be open-sourced as built and tested.

More as it's ready.

---

## 14. Key Phrases (Canonical)

| Concept | Phrase |
|---|---|
| Core value | Provably clean training data by construction. Not filtered after the fact. |
| Core mechanism | The model observes. The human describes. The description trains. |
| The gap | The model trains on the distance between descriptions. That gap is the signal. |
| The bet | Learning to observe may be a missing capability — not just a compliance workaround. |
| Cost honesty | This costs more to produce than scraping. That is the point. |
| Collective | Your observation becomes signal. Quality matters more than quantity. |
| OSS | The scraper is open. More as it's ready. |
| Rain test | Can a model learn what rain smells like without downloading a weather report? |
| Enrollment | Register your interest. Hold your place. |
| Taste | The model learns what good design looks like by learning what bad design looks like too. |
| Alignment | The richest signal comes from where human and machine perception agree — and where they don't. |
| Absence | A model that understands what's not there develops better judgment than one that only catalogs what exists. |

---

## 15. Technical Summary (Non-Technical Framing)

The Observer Lab system is a desktop application that runs on macOS. When an observer browses a website or examines a subject, the system captures three streams simultaneously: what's on screen, what the observer says, and what the browser is doing internally.

After capture, an AI vision model analyzes every two-second window of the recording through two lenses: patterns (what's there, what's missing, how things move and relate) and style (what aesthetic tradition it belongs to, what cultural references it carries, what emotion it prioritizes). Each analysis has a factual dimension and a poetic dimension — the factual classifies, the poetic interprets.

Where human narration exists, the system performs its most valuable step: comparing what the human noticed against what the AI detected. The agreements confirm. The disagreements reveal. The blind spots on both sides become the richest training signal.

The result is a structured dataset where every subject has been observed through six perceptual lenses, scored against eight neuroaesthetic principles, classified by aesthetic movement, rated for design quality, checked against 17 anti-pattern rules, and annotated with both human insight and machine analysis.

This dataset feeds into a knowledge graph that connects observations across subjects and layers, producing training data with a depth and richness that no scraping pipeline can match.

The entire pipeline runs locally. No data leaves the observer's machine unless they choose to submit it.

---

## 16. What's Changed from v1 → v2

This version integrates capabilities that were built but underrepresented in the original content spec:

| Capability | v1 Coverage | v2 Coverage |
|---|---|---|
| Neuroaesthetic framework (Ramachandran) | Not mentioned | Full section with principle-by-principle training value |
| Anti-pattern detection (17 rules) | Not mentioned | Full section with category breakdown |
| Slop scoring | Not mentioned | Integrated into design quality section |
| Aesthetic direction classification | Not mentioned | 10-direction taxonomy with art movement cross-reference |
| Absence taxonomy | Not mentioned | Full section — what's missing is training signal too |
| Browser event capture | Generic "scraper" reference | Full section on animation, scroll, cursor, performance, network streams |
| Timeline windowing | Not described | Integrated into pipeline description as the fundamental unit of observation |
| Dual-pass VLM analysis | Implied by six layers | Explicitly described as two passes covering all six dimensions |
| Human-machine alignment detail | Brief mention | Expanded with claim extraction, mode detection, alignment scoring |
| "The taste gap" as fourth problem | Not mentioned | Added to problem statement |
| Alignment + Absence key phrases | Not present | Added to canonical phrases |

---

*OBSERVER.LAB · March 2026*
*Clean data. Better models. No copyright crisis.*
