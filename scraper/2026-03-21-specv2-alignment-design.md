# Web Curator v2 — Pattern Recognition Scraper Alignment

## Purpose

Refactor the existing Web Curator Electron app to align with spec v2: a pattern recognition scraper that extracts abstract animation/interaction pattern definitions from websites, producing structured catalogs of behavioral descriptions, technique classifications, and art style analyses mapped to MIT-licensed implementation paths.

## Decisions Made

- **Approach:** Refactor in place — keep Electron shell, Chrome extension, screencapture/sox recording
- **Vision model:** Replace LLaVA/llama-cli with MLX-VLM (Qwen2.5-VL) via Python subprocess
- **Recording:** Keep screencapture (PNG frames at ~10fps) + sox. FFmpeg assembles PNGs into MKV post-recording.
- **Extension:** Extend existing extension with all spec v2 event types
- **Output:** Per-session catalogs (no global merge in this phase)

---

## Modules: What Changes

### Removed

| Module | Reason |
|--------|--------|
| `captionGenerator.ts` | LLaVA via llama-cli replaced by MLX-VLM |
| `narrationAnnotator.ts` | LLM annotation via llama-cli replaced by VLM pipeline |
| `narrationAligner.ts` | Replaced by timeline assembler |
| `annotationCompiler.ts` | Replaced by catalog compiler |

### Modified

| Module | Changes |
|--------|---------|
| `frameExtractor.ts` | Extract at event boundaries + fixed 2s intervals; timestamp-named output (frame_{timestamp_ms}.png) |
| `fileManager.ts` | New output directory structure per spec v2 |
| `screenRecorder.ts` | Keep screencapture PNG capture; add post-recording step to assemble PNGs into MKV via FFmpeg |
| `audioManager.ts` | Update output path from `{sitePath}/audio/` to `{sessionPath}/recording/` |
| `narrationTranscriber.ts` | Update output path from `{sitePath}/narration/` to `{sessionPath}/transcript/` |
| `index.ts` | Wire up new modules, update IPC handlers for new pipeline |

### Added

| Module | Responsibility |
|--------|----------------|
| `vlmAnalyzer.ts` | MLX-VLM combined-pass analysis (pattern + style, factual + poetic) |
| `vlmPrompts.ts` | Versioned VLM prompt templates for all analysis passes |
| `timelineAssembler.ts` | Merge frames + events + narration into 2-second window records |
| `alignmentEngine.ts` | Compare human narration to VLM outputs, produce alignment records |
| `catalogCompiler.ts` | Produce 4 catalogs per session (Pattern, Style, Quality, Event) |

### Kept Unchanged

| Module | Why |
|--------|-----|
| `shortcutManager.ts` | Global hotkey still needed |
| `nativeMessaging.ts` | HTTP bridge to extension stays (extended with new event endpoints + `pushEvents` command handler) |

---

## Output Structure

```
~/ScraperOutput/{YYYY-MM-DD}/{domain}/
├── recording/
│   ├── raw_frames/          # screencapture PNGs during recording (~10fps)
│   ├── session.mkv          # assembled from raw_frames via FFmpeg post-recording
│   └── narration.wav        # sox audio
├── frames/                  # extracted frames for VLM analysis
│   ├── frame_0000.png       # named by timestamp_ms
│   ├── frame_2000.png
│   ├── frame_3100.png       # event-boundary frame
│   └── ...
├── events/
│   └── browser_events.json  # full event stream from extension
├── transcript/
│   └── transcript.json      # Whisper word-level timestamps
├── timeline/
│   └── windows.json         # 2-second merged timeline windows
├── analysis/
│   ├── pattern/
│   │   ├── w_0000.json      # Pass A1 (factual) + A2 (poetic) per window
│   │   └── ...
│   └── style/
│       ├── w_0000.json      # Pass B (factual + poetic) per window
│       └── ...
├── alignment/
│   └── alignment.json       # human-machine alignment records
├── catalogs/
│   ├── patterns.json
│   ├── styles.json
│   ├── quality.json
│   └── events.json
└── metadata.json
```

**Recording flow:** During capture, `screencapture` produces individual PNGs in `recording/raw_frames/`. After recording stops, FFmpeg assembles them into `session.mkv`. Then frame extraction (Step 1) pulls selected frames into `frames/` at 2-second intervals and event boundaries.

**Frame-to-window mapping:** Each 2-second timeline window selects a single **representative frame** — the frame closest to the window's midpoint. If multiple frames exist within the window (from event boundaries), the representative is chosen by: (1) prefer event-boundary frames over interval frames, (2) prefer frames closest to the midpoint. The window's `frameFiles` array lists ALL frames in the window for reference, but VLM analysis runs on the representative frame only.

---

## Processing Pipeline

### Recording Phase (real-time)

All three run simultaneously during a browsing session:

1. **screencapture** → captures screen at ~10fps as PNG frames
2. **sox/rec** → captures microphone narration as WAV (16kHz mono)
3. **Browser extension** → captures event stream (JSON) sent to Electron via HTTP

### Post-Processing Phase (async, can run overnight)

```
Step 1 (parallel):
  ├── Audio → Whisper transcription (word-level timestamps)
  ├── Frames → FFmpeg extraction at event boundaries + 2s intervals
  └── Events → Parse extension JSON, index by timestamp

Step 2: Timeline Assembly
  → Merge frames + events + transcript into 2-second window records

Step 3: VLM Dual-Pass Analysis (MLX-VLM, per window, ~10-16s each)
  ├── Pass A: Combined pattern analysis (factual + poetic in one inference)
  └── Pass B: Combined style analysis (factual + poetic in one inference)
  Note: 1-hour session (1,800 windows) → ~5-8 hours processing (overnight batch)

Step 4: Human-Machine Alignment
  → For windows with narration, compare human claims to VLM outputs

Step 5: Catalog Compilation
  → Produce 4 catalogs: Pattern, Style, Quality, Event
```

---

## New Module Specifications

### vlmPrompts.ts

Dedicated module for versioned VLM prompt templates. Prompts are the most critical part of the pipeline — they directly determine output quality. This module owns all prompt text, keeping it out of the analyzer logic.

**Structure:**
```typescript
interface VlmPromptSet {
  version: string                    // e.g., "1.0.0" — increment on any prompt change
  patternAnalysis: string            // Combined Pass A: factual + poetic pattern analysis
  styleAnalysis: string              // Pass B: factual + poetic style analysis
  claimExtraction: string            // Text-only pass for alignment engine
  devtoolsCodeReading: string        // Conditional suffix when DevTools visible
  absenceTaxonomy: AbsenceSignal[]   // Lookup table baked into prompts
}

interface AbsenceSignal {
  absent: string           // e.g., "No animations at all"
  designSignal: string     // e.g., "Intentional restraint OR technical limitation"
}
```

**Pass consolidation:** The spec defines three separate passes (A1 factual, A2 poetic, B style). To reduce processing time, we consolidate into **two passes** instead of three:

- **Pass A (combined pattern):** A single prompt requests both factual AND poetic pattern analysis in one inference. The prompt structures the output as `{"factual": {...}, "poetic": {...}}`. This is feasible because the VLM processes the same image for both — the dual output adds ~20% to inference time vs. a single pass, far better than 2x for separate passes.
- **Pass B (style):** Requests both factual classification and poetic personality in one inference. Same consolidation rationale.

**DevTools conditional prompt:** When `devtoolsVisible` is true (from extension event OR detected by VLM in a previous frame), the pattern analysis prompt appends the code-reading suffix: "Read the styles panel. Classify: animation engine, easing family, property strategy, performance tier. Do NOT reproduce code." The VLM also reports `devtoolsDetectedInFrame: boolean` in its output, providing a backup signal for the extension's ~80% accurate heuristic.

**Absence taxonomy:** The 14-row absence-to-signal mapping table from specv2.md (lines 1456-1471) is embedded in the pattern analysis prompt as reference context, ensuring the VLM consistently catalogs absent elements. It is also exported for use by `catalogCompiler.ts` during enrichment.

```typescript
const ABSENCE_TAXONOMY: AbsenceSignal[] = [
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
```

**Prompt source:** The exact prompt text comes from specv2.md lines 1482-1558 (Pass A1+A2 combined, Pass B). The prompts are long and nuanced — they live ONLY in `vlmPrompts.ts`, never as inline strings elsewhere.

### vlmAnalyzer.ts

Calls MLX-VLM via Python subprocess (`python -m mlx_vlm.generate`). Uses prompts from `vlmPrompts.ts`.

**Public API:**
```typescript
interface VlmAnalyzer {
  analyzeFrame(framePath: string, context: FrameContext): Promise<FrameAnalysis>
  analyzeBatch(frames: FrameJob[]): Promise<FrameAnalysis[]>
  getStatus(): VlmStatus
}

interface FrameContext {
  cursor?: { x: number; y: number; element?: string }
  scroll?: { y: number; velocity: number; direction: string }
  activeAnimations?: AnimationEvent[]
  devtoolsVisible: boolean
  devtoolsPanel?: string
  eventWindow: BrowserEvent[]
}

interface FrameAnalysis {
  frameId: string
  patternFactual: PatternFactual   // Pass A factual output
  patternPoetic: object            // Pass A poetic output
  styleFactual: StyleFactual       // Pass B factual output
  stylePoetic: object              // Pass B poetic output
  devtoolsDetectedInFrame: boolean // VLM visual detection of DevTools (backup signal)
  processingTimeMs: number
}

// Typed factual output with explicit absence tracking
interface PatternFactual {
  elementsPresent: ElementObservation[]
  elementsAbsent: AbsenceObservation[]   // REQUIRED — validated post-parse
  activeTransitions: TransitionObservation[]
  colorState: object
  cursor: object
  deltaFromPreviousFrame: string[]
}

interface AbsenceObservation {
  type: string                  // e.g., "hover_states", "gradients", "ambient_motion"
  reason: string                // e.g., "design_choice_no_ambient_motion"
  designSignal?: string         // enriched from absence taxonomy
}

// Typed style factual output matching specv2 schema (lines 952-1016)
interface StyleFactual {
  primaryMovement: string
  secondaryInfluences: string[]
  eraFeel: string
  confidence: number
  colorProfile: {
    temperature: string
    saturation: string
    paletteType: string
    dominantTone: string
    contrastLevel: string
    gradientUsage: string
    mood: string
  }
  typographyProfile: {
    headingClass: string
    bodyClass: string
    hierarchyStrength: string
    weightUsage: string
    spacingCharacter: string
    decorativeText: string
  }
  compositionProfile: {
    gridType: string
    symmetry: string
    density: string
    whitespaceRatio: string
    rhythm: string
    focalStrategy: string
    depthCues: string
  }
  shapeLanguage: {
    corners: string
    lineWeight: string
    organicVsGeometric: string
    decorativeElements: string
    iconStyle: string
  }
  motionStyle: {
    overallPace: string
    character: string
    easingPreference: string
    animationDensity: string
    playfulnessScore: number     // 1-10
    sophisticationScore: number  // 1-10
    recommendedDurationRangeMs: [number, number]
    recommendedEasing: string
    avoid: string[]
  }
  artReference: {
    closestMovements: string[]
    referenceFigures: string[]
    reasoning: string
  }
}

interface VlmStatus {
  state: 'idle' | 'processing' | 'error'
  currentFrame?: string
  framesProcessed: number
  framesTotal: number
  estimatedRemainingMs?: number
  lastError?: string
}
```

**Pass count and processing time:** Two passes per frame (combined pattern A, style B). At ~5-8 seconds per pass on the 32B model, that's **10-16 seconds per frame**. For a 1-hour session with 1,800 windows: ~5-8 hours of VLM processing. This is an overnight batch job. The 72B model on a Mac Studio with more memory would be faster per-pass but the throughput difference is modest — the bottleneck is sequential processing, not model speed.

**Model selection:** Detect available model by hardware. Default to Qwen2.5-VL-32B-4bit. Configurable in settings.

**Batch processing:** Frames are processed **sequentially** (one at a time) due to memory constraints (~18-24GB per inference). The `analyzeBatch` method queues frames and processes them in order, updating `VlmStatus` after each. If the Python subprocess crashes, the batch resumes from the last unprocessed frame (completed results are persisted to disk incrementally).

**Python environment:** Uses the system Python (`python3`). On first run, checks for `mlx_vlm` package and reports an error with install instructions if missing. The model is downloaded automatically by `mlx_vlm` on first use.

**Output parsing:** VLM output is requested as JSON via the prompt. The module strips markdown fences (```json ... ```) if present, then parses. On parse failure, retries the frame once with a more explicit "respond with valid JSON only" suffix.

**Absence validation:** After parsing each frame's `patternFactual`, the analyzer validates that `elementsAbsent` is non-empty. If the VLM produced no absence observations, the frame is flagged for re-analysis with an explicit "You MUST catalog what is NOT present" prompt suffix. This ensures the spec's emphasis on absence-as-signal is enforced programmatically, not just via prompt text.

### timelineAssembler.ts

Merges all data streams into unified 2-second window records.

**Public API:**
```typescript
interface TimelineAssembler {
  assemble(
    frames: TimestampedFrame[],
    events: BrowserEvent[],
    transcript: TranscriptSegment[]
  ): TimelineWindow[]
}

interface TimelineWindow {
  windowId: string              // "w_0042"
  timeRangeS: [number, number]  // [84.0, 86.0]
  representativeFrame: string   // single frame for VLM analysis (see selection logic above)
  frameFiles: string[]          // all frames within this window
  narration?: {
    text: string
    mode: 'pattern_description' | 'intent_judgment' | 'comparison' | null
    // mode is null at assembly time; populated by alignmentEngine during Step 4
    wordTimestamps: WordTimestamp[]
  }
  cursor?: CursorState
  scroll?: ScrollState
  activeAnimations: AnimationEvent[]
  network: NetworkEvent[]
  performance: PerformanceMetrics
  devtoolsVisible: boolean
  devtoolsPanel: string | null
}
```

### alignmentEngine.ts

Compares human narration to VLM outputs for windows where narration exists.

**Claim extraction:** Uses the VLM itself (an additional pass) to extract key claims and detect narration mode from transcript text. The prompt asks the VLM to parse narration into structured claims (pattern references, quality judgments, art references, color/mood observations) and classify the narration mode (pattern_description, intent_judgment, comparison). This is a text-only VLM call (no image), so it's fast (~1s per window).

**Public API:**
```typescript
interface AlignmentEngine {
  align(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): AlignmentRecord[]
}

interface AlignmentRecord {
  windowId: string
  human: {
    narration: string
    detectedMode: string
    keyClaims: string[]
  }
  vlmPattern: object
  vlmStyle: object
  alignment: {
    patternMatch: boolean
    styleMatch: 'full' | 'partial' | 'mismatch'
    styleNote?: string
    uniqueHumanSignal: string[]
    uniqueVlmSignal: string[]
  }
}
```

### catalogCompiler.ts

Produces 4 catalogs per session from aligned data.

**Public API:**
```typescript
interface CatalogCompiler {
  compile(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: AlignmentRecord[]
  ): SessionCatalogs
}

interface SessionCatalogs {
  patterns: PatternCatalogEntry[]
  styles: StyleCatalogEntry[]
  quality: QualityCatalogEntry[]
  events: EventCatalogEntry[]
}

// Follows specv2.md output schema (lines 271-414)
interface PatternCatalogEntry {
  patternId: string
  classification: { primaryCategory: string; subcategory: string; tags: string[] }
  behavior: object           // description, trigger, timing, spatial, repetition
  compositionRole: object    // where_used, purpose, importance
  implementationMap: object  // primary + alternative MIT libraries
  qualityMarkers: object     // what_makes_it_good, common_mistakes
  techniqueAnalysis: object  // animation_engine, trigger, easing, property_strategy, performance
  sourceObservation: object  // site_type, context, date (no URLs or site names)
}

// Uses the fully typed StyleFactual interface defined in vlmAnalyzer section
interface StyleCatalogEntry {
  windowId: string
  styleFactual: StyleFactual   // fully typed — color/typography/composition/shape/motion profiles + art reference
  stylePoetic: object          // poetic personality, cultural references, mood
  humanNarration?: string      // original narration text if available
  alignmentNote?: string       // where human and VLM diverge
}

interface QualityCatalogEntry {
  windowId: string
  performanceData: { fps: number; droppedFrames: number; longTaskMs: number }
  humanQualityJudgment?: string   // from narration comparison mode
  cohesionAssessment?: string     // from narration overall assessment
}

interface EventCatalogEntry {
  windowId: string
  cursorElementAssociations: object[]   // cursor position → element mapping
  scrollAnimationCorrelations: object[] // scroll events → animation triggers
  interactionResponseTimings: object[]  // click/hover → visual response latency
  networkLoadingPatterns: object[]      // resource loads and their triggers
}
```

---

## Browser Extension Changes

### New Event Types

Add to content-script.js:

| Event Type | What It Captures | How |
|------------|-----------------|-----|
| `animation_start` | CSS animation/transition start: properties, duration, easing, stagger, elements | `animationstart` event + `transitionstart` event + MutationObserver for class-triggered animations |
| `animation_end` | Animation completion: total sequence duration | `animationend` + `transitionend` events |
| `intersection_fire` | IntersectionObserver triggers: targets entering, root margin, threshold | Monkey-patch `IntersectionObserver` constructor to intercept callbacks |
| `performance_marker` | FPS, dropped frames, long tasks | `PerformanceObserver` for long tasks + `requestAnimationFrame` loop for FPS |
| `fonts_loaded` | Font count, display strategy, FOUT duration | `document.fonts.ready` + `FontFaceSet` events |
| `devtools_opened` / `devtools_closed` / `devtools_panel_switch` | DevTools state | `window.outerWidth - window.innerWidth` heuristic + debugger detection |
| `resource_load` | Image/script/font loads: type, size, format, trigger | `PerformanceObserver` for resource timing entries |
| `console_event` | Warnings, errors, custom events | Inject into MAIN world via `chrome.scripting.executeScript` to override `console.warn`/`console.error`; listen for `CustomEvent` |

### Event Schema Update

All events follow spec v2 format:
```json
{
  "t": 2.340,
  "type": "animation_start",
  "trigger": "intersection_fire",
  "elements": 6,
  "properties": ["transform", "opacity"],
  "duration_ms": 500,
  "easing": "cubic-bezier(0.25, 0.1, 0.25, 1)",
  "stagger_ms": 150,
  "fill_mode": "forwards"
}
```

Session header includes:
```json
{
  "session_id": "session_2026-03-21_001",
  "clock_sync": {"recording_start_epoch_ms": 1711036800000},
  "events": [...]
}
```

### Clock Synchronization

When Electron sends the `startCapture` command to the extension, the response includes `recording_start_epoch_ms` (the Electron-side `Date.now()` when recording began). The extension stores this and computes all event timestamps as `(Date.now() - recording_start_epoch_ms) / 1000` to produce seconds relative to recording start. This ensures all event timestamps are in the same timebase as the frame timestamps from screencapture.

### Extension Data Flow

Events are batched (every 500ms) and sent to Electron's HTTP server (port 8765) via existing `POST /api/command` endpoint. New command type: `pushEvents` with the event batch payload. Events are buffered in memory on the Electron side and written incrementally to `browser_events.json` every 5 seconds to prevent data loss. On session end, the final flush writes the complete event stream.

### Extension Implementation Notes

- **IntersectionObserver interception:** Must be injected into MAIN world via `chrome.scripting.executeScript` since content scripts run in ISOLATED world and cannot monkey-patch page globals.
- **Console capture:** Similarly requires MAIN world injection to override `console.warn`/`console.error` on the page.
- **DevTools detection:** The `window.outerWidth - window.innerWidth` heuristic is unreliable (false positives with sidebars, fails when undocked). Accept ~80% accuracy — DevTools state is a VLM hint, not a critical signal. The VLM can visually detect DevTools panels in the frame regardless.

---

## Interaction State Capture Protocol

The spec defines 11 interaction states that should be observed per page visit. During recording, the UI displays a **capture checklist** showing which states have been captured, encouraging complete coverage.

| State | Detection Method | Checklist Label |
|-------|-----------------|-----------------|
| Initial load | `page_load` event | Page loaded |
| Idle (above fold) | 5+ seconds with no scroll/click after load | Idle observed |
| First scroll | First `scroll` event after load | First scroll |
| Deep scroll | Scroll past 50% of page height | Deep scroll |
| Hover (button) | `hover_start` on element with `role=button` or `<button>` tag | Button hover |
| Hover (card/link) | `hover_start` on `<a>`, `<article>`, or card-like element | Card/link hover |
| Click | Any `click` event | Click captured |
| Page transition | Navigation event or SPA route change | Page transition |
| Scroll to bottom | Scroll reaches >90% of page height | Bottom reached |
| Return to top | Scroll position decreases by >50% of page height | Return to top |
| Wait (5+ seconds) | 5+ seconds idle mid-page (not at top) | Idle wait |

The extension tracks these states and reports completion via the `pushEvents` stream. The Electron UI renders checked/unchecked states in real-time. States like "return to top" and "wait 5+ seconds" are commonly missed — the checklist makes this visible so the user can deliberately perform them before ending the session.

---

## Renderer UI Updates

### Pipeline Controls

Add a "Processing" section to the main UI:
- **Run Pipeline** button: triggers the full post-processing pipeline
- **Step indicators**: show which step is running (1-5) with progress
- **VLM Progress**: frame count processed / total, estimated time remaining
- **Catalog Stats**: patterns found, styles classified, alignment records

### Recording View Updates

- **Interaction state checklist**: shows which of the 11 states have been captured (see above)
- **Live event count**: total events captured by the extension

### Session View Updates

Update session info to show spec v2 outputs:
- Timeline windows count
- VLM analysis status (pending / in-progress / complete)
- Catalog entry counts per type

---

## Settings Additions

| Setting | Default | Description |
|---------|---------|-------------|
| `vlmModel` | `mlx-community/Qwen2.5-VL-32B-Instruct-4bit` | MLX-VLM model to use |
| `frameInterval` | `2` | Seconds between fixed-interval frame extraction |
| `extractAtEventBoundaries` | `true` | Also extract frames at animation/interaction events |
| `windowDurationS` | `2` | Timeline window duration in seconds |
| `autoRunPipeline` | `false` | Auto-start post-processing when recording stops |
| `deleteFramesAfterAnalysis` | `false` | Delete frame PNGs after VLM processing |

---

## Pipeline Resumability

Each pipeline step writes its output to disk on completion. If the app is closed mid-pipeline, on next launch the pipeline can resume from the last incomplete step by checking for the existence of output files:
- Step 1 complete: `transcript/transcript.json` + `frames/` directory exists
- Step 2 complete: `timeline/windows.json` exists
- Step 3 complete: `analysis/pattern/` and `analysis/style/` directories are fully populated (count matches window count)
- Step 4 complete: `alignment/alignment.json` exists
- Step 5 complete: `catalogs/` directory contains all 4 files

For Step 3 (VLM), progress is tracked per-frame. The module writes each frame's analysis JSON immediately after processing, so a crash at frame 50/200 resumes at frame 51.

---

## IPC Handler Cleanup

Remove from `index.ts`:
- `get-clarifications` handler (was for narrationAnnotator)
- `submit-clarification-answer` handler (was for narrationAnnotator)
- All references to `NarrationAnnotator`, `NarrationAligner`, `AnnotationCompiler`, `CaptionGenerator`

Add to `index.ts`:
- `run-pipeline` handler — triggers full post-processing pipeline
- `get-pipeline-status` handler — returns current step + progress
- `cancel-pipeline` handler — stops VLM processing gracefully

---

## Downstream Compatibility: Catalog → Training Data

The spec's final section (specv2.md lines 1591-1615) describes a 4-step pipeline from catalogs to training pairs for Models 1, 2, and 3. That pipeline is out of scope for this refactor, but our catalog output format is designed for compatibility:

- **Pattern catalog → Model 1 (Pattern Coder):** `PatternCatalogEntry` contains `behavior` + `techniqueAnalysis` + `implementationMap` — these map directly to the (description + technique → working code) training pairs.
- **Style catalog → Model 2 (Intent Interpreter):** `StyleCatalogEntry` contains `styleFactual` (VLM classification) + `stylePoetic` (mood/personality) + `humanNarration` — these map to (visual description + narration → structured style definition) pairs.
- **Quality catalog → Model 3 (Compositor):** `QualityCatalogEntry` contains performance data + human quality judgments — these feed the quality assessment model.
- **Event catalog → All Models:** `EventCatalogEntry` provides ground truth interaction data for validation.

No changes are needed to support downstream consumption — the interfaces already produce the right shape.

---

## Art Style Reference Datasets

The spec references 6 datasets (WikiArt, ArtBench-10, SemArt, BAM, Pandora 18K, CLIP-Art) for style classification. For this refactor:

- **Initial approach:** Rely on Qwen2.5-VL's base knowledge of art movements. The web-adapted style vocabulary from specv2.md (lines 925-949) is embedded in the Pass B prompt, giving the VLM the complete vocabulary to classify against without fine-tuning.
- **Future iteration:** SemArt's image+text pairs are the highest-value dataset for improving style classification. A fine-tuning pass on the VLM using SemArt could be done later. CLIP-Art could provide numerical style similarity scoring as an optional enrichment step.
- **No dataset download or fine-tuning is included in this refactor.** The prompt-based approach is the pragmatic starting point.

---

## Migration Notes

- Existing session data is not migrated; old sessions remain readable but won't have v2 catalogs
- The `capturekit` npm dependency can be removed from package.json
- `nativeMessaging.ts` endpoints for deprecated features (old audio chunk, old interaction format) are removed
- Old narration pipeline modules are deleted, not refactored
