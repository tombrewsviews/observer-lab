# System Architecture — Web Curator (ObserverLabs Scraper)

**Date:** 2026-03-30
**Version:** Post Training Data Compiler implementation
**Status:** Core pipeline operational, training compiler operational, extension aligned with pipeline data requirements

---

## 1. System Purpose

Web Curator is a data collection and processing system for building LoRA fine-tuning datasets that teach vision-language models to generate website designs with implemented animations and graphics. It captures **what websites look like** (screenshots), **what they do** (browser events, animations, transitions), and **what a human expert observes** (spoken narration), then produces structured training records that force models to attend to both visual and temporal/interactive signals.

The core thesis: a screenshot alone cannot teach animation timing, scroll-triggered behaviors, or interaction quality. By pairing screenshots with structured observation data containing signals **invisible in the image** (easing curves, stagger timing, trigger mechanisms), the training data prevents the model from relying solely on visual features.

---

## 2. System Components

### 2.1 Electron Desktop App (Main Process)

**Responsibility:** Orchestrates capture, runs the analysis pipeline, manages sessions.

| Module                | File                               | Role                                                                                                                                          |
| --------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| App Entry             | `src/main/index.ts`                | Window management, IPC handlers, permission management, lifecycle                                                                             |
| Screen Recorder       | `src/main/screenRecorder.ts`       | ~5fps JPEG frame capture via Electron `desktopCapturer`                                                                                       |
| Audio Manager         | `src/main/audioManager.ts`         | Mic recording to 16kHz mono WAV via `sox/rec`                                                                                                 |
| File Manager          | `src/main/fileManager.ts`          | Session directory creation (`{date}/{domain}/`), settings persistence                                                                         |
| Native Messaging      | `src/main/nativeMessaging.ts`      | HTTP server (port 8765/8766) bridging Chrome extension to Electron                                                                            |
| Shortcut Manager      | `src/main/shortcutManager.ts`      | Global keyboard shortcut (Cmd+Shift+S) for recording toggle                                                                                   |
| Pipeline Runner       | `src/main/pipelineRunner.ts`       | 5-step pipeline orchestration with per-step resumability                                                                                      |
| Narration Transcriber | `src/main/narrationTranscriber.ts` | Whisper transcription with hallucination filtering                                                                                            |
| Timeline Assembler    | `src/main/timelineAssembler.ts`    | Merges frames, events, transcript into fixed-duration windows                                                                                 |
| VLM Analyzer          | `src/main/vlmAnalyzer.ts`          | Persistent VLM server connection, batch frame analysis                                                                                        |
| VLM Prompts           | `src/main/vlmPrompts.ts`           | All prompt engineering (unified analysis, claim extraction, perceptual profiling, implementation reasoning, comparison, contrastive negation) |
| Schema Normalizer     | `src/main/schemaNormalizer.ts`     | Defensive normalization of VLM JSON output with typed defaults                                                                                |
| Alignment Engine      | `src/main/alignmentEngine.ts`      | Human narration claim extraction, signal comparison, perceptual alignment                                                                     |
| Catalog Compiler      | `src/main/catalogCompiler.ts`      | Assembles pattern/style/quality/event catalogs with source modality tagging and implementation reasoning                                      |
| Anti-Pattern Detector | `src/main/antiPatternDetector.ts`  | 17 heuristic checks, slop scoring, aesthetic direction classification, vocabulary profiling                                                   |
| Type Definitions      | `src/main/types.ts`                | All shared interfaces (StyleFactual, PatternFactual, FrameAnalysis, TimelineWindow, catalog entries, alignment records, etc.)                 |
| Preload               | `src/main/preload.ts`              | Electron context bridge exposing IPC to renderer                                                                                              |

### 2.2 Python VLM Server

**File:** `resources/vlm_server.py`
**Responsibility:** Loads an MLX-VLM model once and serves analysis requests over stdin/stdout JSON-RPC.

- Default model: `Qwen2.5-VL-32B-Instruct-4bit` (~18GB on Apple Silicon)
- Protocol: JSON-RPC (newline-delimited JSON on stdin/stdout)
- Methods: `analyze` (image+text), `ping`, `stats`, `shutdown`
- Performance: ~50ms overhead per request (vs 2-5s for model load per call)

### 2.3 Chrome Extension

**Responsibility:** Captures rich browser interaction data from the page being observed.

| Component      | File                                | Context            | Captures                                                                                                                                                 |
| -------------- | ----------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content Script | `extension/content-script.js`       | Isolated world     | Clicks, hovers, scrolls (with velocity), DOM mutations, style change diffs, cursor tracking (200ms), causal chains, visible element styles, section tree |
| Main World     | `extension/main-world.js`           | Page JS context    | IntersectionObserver firings (all targets), console.warn/error                                                                                           |
| Popup          | `extension/popup.html` + `popup.js` | Extension UI       | Recording controls, live stats, interaction coverage checklist                                                                                           |
| Background     | `extension/background.js`           | Service worker     | Message relay, app connectivity check                                                                                                                    |
| Offscreen      | `extension/offscreen.js`            | Offscreen document | Disabled — audio handled by Electron                                                                                                                     |

**Event Flow:**

```
Content Script                          Main World
├── User interactions (click/hover/scroll)  ├── IntersectionObserver interception
├── DOM mutation observer                    ├── console.warn/error capture
├── Style change tracking                    │
├── Cursor target sampling (200ms)           │
├── Animation/transition events              │
│   with metadata (trigger, duration,        │
│   easing, stagger, fill_mode)              │
├── Scroll events with velocity              │
├── Performance markers (FPS, drops, tasks)  │
│                                            │
└──── pushEvent() ────────────────────────── └──── postMessage() ──→ content script
      │                                                                    │
      └──── HTTP POST every 500ms ──→ nativeMessaging.ts ──→ browser_events.json
```

### 2.4 React Renderer

**File:** `src/renderer/App.tsx`
**Responsibility:** Session management UI, recording controls, pipeline status display, session detail view.

### 2.5 Training Data Compiler

**Responsibility:** Reads accumulated session data across multiple recordings, clusters observations, classifies against a pattern taxonomy, and exports training-ready datasets.

| Module            | File                                          | Role                                                                                   |
| ----------------- | --------------------------------------------- | -------------------------------------------------------------------------------------- |
| Orchestrator      | `src/training/index.ts`                       | Loads sessions, coordinates all compiler steps                                         |
| Types             | `src/training/types.ts`                       | TaxonomyPattern, FeatureVector, TrainingRecord, export format types                    |
| Taxonomy Loader   | `src/training/taxonomy/index.ts`              | Loads seed + learned patterns, trait-based matching                                    |
| Seed Patterns     | `src/training/taxonomy/seed/*.json`           | 41 canonical patterns (20 animation, 11 interaction, 10 layout)                        |
| Learned Patterns  | `src/training/taxonomy/learned/clusters.json` | Organically discovered patterns from clustering                                        |
| Taxonomy Resolver | `src/training/taxonomyResolver.ts`            | Trait extraction from pipeline data + pattern classification                           |
| Clustering        | `src/training/clustering.ts`                  | Categorical feature encoding, cosine similarity clustering, contrastive set generation |
| Record Assembler  | `src/training/recordAssembler.ts`             | Training record construction with quality tiering                                      |
| Exporter          | `src/training/exporter.ts`                    | JSONL serialization for SFT, DPO, contrastive formats                                  |

---

## 3. Data Flow

### 3.1 Capture Phase

```
Human browses website
       │
       ├──→ Chrome Extension ──→ HTTP POST ──→ NativeMessagingHost
       │    (interactions, animations,          (saves to session dir)
       │     scroll, cursor, DOM, styles)
       │
       ├──→ ScreenRecorder ──→ raw_frames/ (~5fps JPEG)
       │
       └──→ AudioManager ──→ narration.wav (16kHz mono)
```

**Two capture paths exist:**

- **Extension-triggered** (via popup): Starts BOTH screen/audio capture AND browser event collection. **This is the correct path for training data.**
- **In-app shortcut** (Cmd+Shift+S): Starts ONLY screen/audio. No browser events. Useful for quick visual capture but insufficient for the training pipeline.

### 3.2 Analysis Pipeline (Per-Session)

```
Step 1: Transcribe + Extract Frames (parallel)
  narration.wav ──→ Whisper ──→ transcript.json (hallucination-filtered)
  raw_frames/   ──→ sample at interval ──→ frames/

Step 2: Timeline Assembly
  frames/ + browser_events.json + transcript.json
  ──→ TimelineAssembler ──→ windows.json (2s fixed windows)
  Each window: representative frame, narration text, cursor state,
               scroll state, active animations, performance metrics

Step 3: VLM Analysis (~115s/frame)
  For each window's representative frame:
  ──→ VlmAnalyzer (persistent Python server, Qwen2.5-VL-32B)
  ──→ Unified prompt extracts pattern + style in one pass
  ──→ SchemaNormalizer fills defaults for VLM-omitted fields
  ──→ AntiPatternDetector enriches with slop score + aesthetic direction
  ──→ analysis/pattern/w_XXXX.json, analysis/style/w_XXXX.json
  Near-duplicate frames (2% file size threshold) share analysis

Step 4: Narration Alignment
  Human narration ──→ VLM claim extraction (batch: 10 per call)
  ──→ Compare human claims vs VLM pattern/style observations
  ──→ Identify matches, mismatches, unique signals from each source
  ──→ Perceptual alignment (Ramachandran principles)
  ──→ alignment.json

Step 5: Catalog Compilation
  windows + vlmResults + alignments ──→ CatalogCompiler
  ──→ patterns.json (classified, with sourceModality + implementationReasoning)
  ──→ styles.json (profiles + vocabularyProfile + sourceModality)
  ──→ quality.json (performance + cohesion + slop)
  ──→ events.json (cursor/scroll/network correlations)
  ──→ metadata.json (session summary)
  ──→ enrichment/manifest.json (interface to engine repo)
```

### 3.3 Training Compilation (Cross-Session)

```
Step A: Load session data
  For each session path: load catalogs/*.json + alignment.json

Step B: Taxonomy resolution
  Extract observable traits from patternFactual + styleFactual
  ──→ Match against 41 seed patterns (required/optional/excluding traits)
  ──→ Classify as: classified (>0.6), tentative (0.3-0.6), unclassified (<0.3)

Step C: Cross-session clustering
  Level 1: Visual clustering (cosine similarity on encoded style features)
  Level 2: Behavioral variation within each visual cluster
  ──→ ContrastiveSets (same visual, different animation/easing/trigger)

Step D: Training record assembly
  For each observation:
  ──→ Build input (screenshot + structured observation + contrastive context)
  ──→ Build output (taxonomy pattern implementation + adaptation notes)
  ──→ Compute quality tier (gold/silver/bronze)
  ──→ Tag source modality breakdown (fromScreenshot vs fromStructuredText)

Step E: Export
  ──→ training_sft.jsonl (instruction/input/output)
  ──→ training_dpo.jsonl (chosen/rejected pairs)
  ──→ training_contrastive.jsonl (anchor/positive/negative triplets)
  ──→ training_records_full.json (all records)
  ──→ unclassified_pool.json (candidates for taxonomy growth)
```

---

## 4. Key Type Interfaces

### Pipeline Types (src/main/types.ts)

```
TimelineWindow
├── windowId, timeRangeS
├── representativeFrame (path)
├── narration? { text, mode, wordTimestamps }
├── cursor? { x, y, element, dimensions }
├── scroll? { y, velocity, direction }
├── activeAnimations: BrowserEvent[]
├── network: NetworkEvent[]
├── performance: { fps, droppedFrames, longTaskMs }
└── devtoolsVisible, devtoolsPanel

FrameAnalysis
├── frameId
├── patternFactual: PatternFactual
├── patternPoetic
├── styleFactual: StyleFactual
├── stylePoetic
├── devtoolsDetectedInFrame
├── processingTimeMs
├── perceptualProfile?: PerceptualProfile
└── vocabularyProfile?: VocabularyProfile

StyleFactual
├── primaryMovement, secondaryInfluences, eraFeel, confidence
├── colorProfile { temperature, saturation, paletteType, dominantTone, contrastLevel, gradientUsage, mood }
├── typographyProfile { headingClass, bodyClass, hierarchyStrength, weightUsage, spacingCharacter, decorativeText }
├── compositionProfile { gridType, symmetry, density, whitespaceRatio, rhythm, focalStrategy, depthCues }
├── shapeLanguage { corners, lineWeight, organicVsGeometric, decorativeElements, iconStyle }
├── motionStyle { overallPace, character, easingPreference, animationDensity, playfulnessScore, sophisticationScore, recommendedDurationRangeMs, recommendedEasing, avoid }
└── artReference { closestMovements, referenceFigures, reasoning }

AlignmentRecord
├── windowId
├── human { narration, detectedMode, keyClaims }
├── vlmPattern, vlmStyle
├── alignment { patternMatch, styleMatch, styleNote, uniqueHumanSignal, uniqueVlmSignal }
└── perceptualAlignment? { humanPrinciple, vlmPrinciple, match, bridgeExplanation }
```

### Training Types (src/training/types.ts)

```
TaxonomyPattern
├── patternId, name, category, subcategory
├── signatures { requiredTraits, optionalTraits, excludingTraits }
├── openSourceImplementations[] { library, technique, codeTemplate }
└── variations[] { name, differentiator }

TrainingRecord
├── input
│   ├── referenceScreenshot
│   ├── structuredObservation
│   │   ├── styleProfile (full StyleFactual — redundant with image for cross-reference)
│   │   ├── motionProfile (temporal-only — NOT in image)
│   │   ├── interactionProfile (interaction-only — NOT in image)
│   │   ├── patternClassification { taxonomyPatternId, confidence, status }
│   │   └── qualitySignals { slopScore, antiPatterns, aestheticDirection, intentionality }
│   └── contrastiveContext? { clusterId, otherObservations, behavioralAxis }
├── output
│   ├── patternImplementation { taxonomyPatternId, library, technique, codeTemplate }
│   ├── adaptationNotes
│   └── sourceModalityBreakdown { fromScreenshot, fromStructuredText }
└── meta { sessionId, windowId, sourceModalities, qualityTier }
```

---

## 5. Browser Event Format Contract

The extension sends events via `pushEvent()` which batches them every 500ms and POSTs to `localhost:8765/api/command`. The pipeline reads from `events/browser_events.json`.

### Required Event Types

| Type                                  | Required Fields                                                                                             | Source                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `animation_start`                     | `t`, `trigger`, `elements`, `properties[]`, `duration_ms`, `easing`, `stagger_ms`, `fill_mode`              | content-script animationstart/transitionstart |
| `animation_end`                       | `t`, `properties[]`, `total_sequence_ms`                                                                    | content-script animationend/transitionend     |
| `cursor`                              | `t`, `x`, `y`, `element_selector`, `element_tag`, `element_dimensions`                                      | content-script cursor sampling (200ms)        |
| `scroll`                              | `t`, `scroll_y`, `scroll_velocity_px_s`, `direction`, `scroll_max_y`, `viewport_progress`                   | content-script scroll handler                 |
| `performance_marker`                  | `t`, `fps`, `dropped_frames`, `long_task_ms`                                                                | content-script rAF loop + PerformanceObserver |
| `intersection_fire`                   | `t`, `observer_id`, `targets_entering`, `target_selector`, `target_selectors[]`, `root_margin`, `threshold` | main-world IntersectionObserver intercept     |
| `devtools_opened` / `devtools_closed` | `t`                                                                                                         | content-script width heuristic                |

---

## 6. External Interfaces

### Engine Repository (downstream)

The scraper produces session data that the [engine](../engine) repo consumes. Interface:

- `catalogs/*.json` — read by engine's `catalogValidator.ts`
- `alignment/alignment.json` — ingested into KuzuDB graph
- `enrichment/manifest.json` — signals which enrichment outputs the engine should produce
- `metadata.json` — session-level summary

### VLM Server (sidecar)

JSON-RPC over stdin/stdout. Spawned by `VlmAnalyzer`, kept alive for session duration.

### Whisper (external tool)

Invoked as a subprocess. Three tool options detected in order: `whisper-cli`, `whisper`, `mlx_whisper`.

---

## 7. Known Issues and Technical Debt

### Critical

1. **No test coverage.** Zero test files. The schema normalizer, anti-pattern detector, taxonomy resolver, and alignment engine all use string heuristics that are regression-prone.

2. **Training compiler has no UI integration.** `compileTrainingData()` exists but has no IPC handler, no UI trigger, and no CLI entry point in the app. Can only be invoked via the test script or programmatic import.

### Important

3. **Single-session test only.** The training compiler has been tested against one session (good-fella.com). That session had no active animations, so pattern classification, DPO, and contrastive export paths are untested with real animated content.

4. **Clustering is order-dependent.** `clusterByVisualSimilarity` uses single-pass greedy assignment (compare to first cluster member only). Results change with input order. Centroid-based or average-linkage clustering would be more stable.

5. **Synchronous file I/O.** All JSON reads/writes use `readFileSync`/`writeFileSync`, blocking the Electron main process event loop.

6. **Taxonomy `__dirname` resolution.** After TypeScript compilation, `__dirname` points to the output directory. The `PatternTaxonomy` constructor accepts a `taxonomyDir` param to work around this, but callers must pass the correct path explicitly.

### Suggestions

8. **DPO pairing is context-unaware.** Bronze records are cycled against gold/silver without matching by visual similarity or pattern type. Context-matched pairing would produce stronger training signal.

9. **VLM output parsing has greedy regex fallback.** The `/{[\s\S]*}/` match could capture malformed content if the VLM outputs multiple JSON blocks.

10. **Frame-to-window matching in compiler is heuristic.** Screenshots are matched to windows by timestamp substring. A direct mapping from `windows.json` (which stores `representativeFrame`) would be more reliable.

---

## 8. Architecture Decisions Log

| Decision                                      | Rationale                                                                                       | Trade-off                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Local VLM (MLX-VLM) over cloud API            | No API costs, no latency, data stays local                                                      | Requires Apple Silicon + ~20GB RAM, limits user base                                |
| Persistent VLM server (JSON-RPC)              | Amortize 2-5s model load across all frames                                                      | Long-lived subprocess to manage                                                     |
| JPEG frames at ~5fps over video               | Instant frame access, no decode step                                                            | Higher disk I/O and storage                                                         |
| Chrome extension over Playwright/Puppeteer    | Works with any user browsing session, no automation artifacts                                   | Requires manual extension install, connectivity management                          |
| HTTP bridge (localhost) over native messaging | Simpler to implement and debug                                                                  | Any local process could inject events                                               |
| Fixed 2s time windows                         | Consistent-sized units, simple assembly                                                         | May split animations across windows or leave idle windows                           |
| Human-in-the-loop narration                   | Captures design intent and experiential quality neither VLM nor code can provide                | Requires human effort, narration quality varies                                     |
| Two-phase architecture (pipeline + compiler)  | Pipeline is per-session, compiler is cross-session — can re-run compiler without re-running VLM | More moving parts, compiler not yet integrated into app                             |
| Pattern taxonomy (seed + learned)             | Classifies observations into known patterns rather than copying implementations                 | Trait matching is fragile, depends on VLM vocabulary alignment with taxonomy traits |
| Source modality tagging                       | Forces model to attend to structured text (temporal/interaction signals) not just screenshots   | Adds complexity to catalog entries and training record assembly                     |

---

## 9. Future Work

### Near-term

- Integrate training compiler into Electron app UI (IPC handler + compile button)
- Add test coverage for schema normalizer, anti-pattern detector, taxonomy resolver

### Medium-term

- Improve clustering algorithm (centroid-based, handle input order sensitivity)
- Context-aware DPO pairing (match by visual similarity)
- Taxonomy growth automation (promote stable unclassified clusters)
- Direct frame-to-window mapping in compiler (use representativeFrame from windows.json)

### Long-term

- LoRA fine-tuning pipeline integration (produce model artifacts, not just datasets)
- Active learning loop (model evaluates its own output, requests human review on low-confidence cases)
