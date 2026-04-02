# Spec v2 Alignment — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor Web Curator from a raw website recording tool into a pattern recognition scraper that produces structured catalogs of animation/interaction patterns with art style analysis.

**Architecture:** Keep the Electron shell, screencapture/sox recording, and Chrome extension HTTP bridge. Replace the LLaVA/llama-cli processing pipeline with an MLX-VLM dual-pass analysis pipeline (factual + poetic). Add timeline assembly, human-machine alignment, and four-catalog compilation. Extend the Chrome extension with animation, intersection, performance, and DevTools event capture.

**Tech Stack:** Electron 33, React 19, TypeScript 5, MLX-VLM (Python subprocess), FFmpeg, Whisper, sox/rec

**Spec:** `docs/superpowers/specs/2026-03-21-specv2-alignment-design.md`

---

## File Map

### New Files (create)
- `src/main/types.ts` — Shared TypeScript interfaces for all pipeline modules
- `src/main/vlmPrompts.ts` — Versioned VLM prompt templates and absence taxonomy
- `src/main/vlmAnalyzer.ts` — MLX-VLM subprocess runner, batch processor
- `src/main/timelineAssembler.ts` — Merges frames + events + transcript into 2s windows
- `src/main/alignmentEngine.ts` — Human-machine alignment (narration vs VLM)
- `src/main/catalogCompiler.ts` — Produces 4 per-session catalogs
- `src/main/pipelineRunner.ts` — Orchestrates the 5-step post-processing pipeline
- `extension/main-world.js` — MAIN world injection script for IntersectionObserver + console capture

### Modified Files
- `src/main/index.ts` (389 lines) — Remove old handlers, add pipeline IPC
- `src/main/preload.ts` (113 lines) — Add pipeline + interaction state IPC methods
- `src/main/fileManager.ts` (336 lines) — New v2 output directory structure
- `src/main/screenRecorder.ts` (146 lines) — Add MKV assembly step via FFmpeg
- `src/main/frameExtractor.ts` (69 lines) — Event-boundary + interval extraction, timestamp naming
- `src/main/audioManager.ts` (177 lines) — Update output path to `recording/`
- `src/main/narrationTranscriber.ts` (257 lines) — Update output path to `transcript/`
- `src/main/nativeMessaging.ts` (547 lines) — Add `pushEvents` handler, remove deprecated endpoints
- `src/renderer/App.tsx` (576 lines) — Pipeline controls, interaction checklist, session view
- `src/renderer/styles.css` (375 lines) — Pipeline + checklist styles
- `extension/content-script.js` (1008 lines) — New event types, interaction state tracking, clock sync
- `extension/manifest.json` (30 lines) — Add main-world.js
- `extension/popup.js` (884 lines) — Interaction state checklist display
- `extension/popup.html` — Interaction state checklist UI

### Deleted Files
- `src/main/captionGenerator.ts` (139 lines)
- `src/main/narrationAnnotator.ts` (301 lines)
- `src/main/narrationAligner.ts` (280 lines)
- `src/main/annotationCompiler.ts` (401 lines)

---

## Task 1: Shared Types Module

Create the types module that all pipeline modules import from. This establishes all interfaces upfront so downstream tasks have a stable contract.

**Files:**
- Create: `src/main/types.ts`

- [ ] **Step 1: Create types file with all shared interfaces**

```typescript
// src/main/types.ts

// ─── Browser Event Types ───

export interface BrowserEvent {
  t: number // seconds relative to recording start
  type: string
  [key: string]: unknown
}

export interface AnimationEvent extends BrowserEvent {
  type: 'animation_start' | 'animation_end'
  trigger?: string
  elements?: number
  properties?: string[]
  duration_ms?: number
  easing?: string
  stagger_ms?: number
  fill_mode?: string
  total_sequence_ms?: number
}

export interface IntersectionEvent extends BrowserEvent {
  type: 'intersection_fire'
  observer_id: string
  targets_entering: number
  target_selector: string
  root_margin: string
  threshold: number
}

export interface PerformanceEvent extends BrowserEvent {
  type: 'performance_marker'
  fps: number
  dropped_frames: number
  long_task_ms: number
  during?: string
}

export interface ResourceEvent extends BrowserEvent {
  type: 'resource_load'
  resource_type: string
  trigger: string
  size_kb: number
  format: string
  load_time_ms: number
}

export interface SessionEventStream {
  session_id: string
  clock_sync: { recording_start_epoch_ms: number }
  events: BrowserEvent[]
}

// ─── Interaction State Protocol ───

export interface InteractionStateChecklist {
  pageLoaded: boolean
  idleObserved: boolean
  firstScroll: boolean
  deepScroll: boolean
  buttonHover: boolean
  cardLinkHover: boolean
  clickCaptured: boolean
  pageTransition: boolean
  bottomReached: boolean
  returnToTop: boolean
  idleWait: boolean
}

// ─── Timeline Types ───

export interface TimestampedFrame {
  path: string
  timestampMs: number
  isEventBoundary: boolean
}

export interface WordTimestamp {
  word: string
  start: number
  end: number
  probability?: number
}

export interface TranscriptSegment {
  id: number
  start: number
  end: number
  text: string
  words?: WordTimestamp[]
}

export interface CursorState {
  x: number
  y: number
  element?: string
  elementType?: string
  boundingBox?: { x: number; y: number; w: number; h: number }
}

export interface ScrollState {
  y: number
  velocity: number
  direction: string
  maxY?: number
  viewportProgress?: number
}

export interface PerformanceMetrics {
  fps: number
  droppedFrames: number
  longTaskMs: number
}

export interface NetworkEvent {
  type: string
  sizeKb?: number
  format?: string
  trigger?: string
  loadTimeMs?: number
}

export type NarrationMode = 'pattern_description' | 'intent_judgment' | 'comparison' | null

export interface TimelineWindow {
  windowId: string
  timeRangeS: [number, number]
  representativeFrame: string
  frameFiles: string[]
  narration?: {
    text: string
    mode: NarrationMode
    wordTimestamps: WordTimestamp[]
  }
  cursor?: CursorState
  scroll?: ScrollState
  activeAnimations: BrowserEvent[]
  network: NetworkEvent[]
  performance: PerformanceMetrics
  devtoolsVisible: boolean
  devtoolsPanel: string | null
}

// ─── VLM Analysis Types ───

export interface FrameContext {
  cursor?: { x: number; y: number; element?: string }
  scroll?: { y: number; velocity: number; direction: string }
  activeAnimations?: BrowserEvent[]
  devtoolsVisible: boolean
  devtoolsPanel?: string
  eventWindow: BrowserEvent[]
}

export interface ElementObservation {
  type: string
  count?: number
  state: string
  position?: string
  [key: string]: unknown
}

export interface AbsenceObservation {
  type: string
  reason: string
  designSignal?: string
}

export interface TransitionObservation {
  element: string
  property: string
  from: string | number
  current: string | number
  to: string | number
  progressPercent: number
  engine: string
  [key: string]: unknown
}

export interface PatternFactual {
  elementsPresent: ElementObservation[]
  elementsAbsent: AbsenceObservation[]
  activeTransitions: TransitionObservation[]
  colorState: Record<string, unknown>
  cursor: Record<string, unknown>
  deltaFromPreviousFrame: string[]
}

export interface StyleFactual {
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
    playfulnessScore: number
    sophisticationScore: number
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

export interface FrameAnalysis {
  frameId: string
  patternFactual: PatternFactual
  patternPoetic: Record<string, unknown>
  styleFactual: StyleFactual
  stylePoetic: Record<string, unknown>
  devtoolsDetectedInFrame: boolean
  processingTimeMs: number
}

export interface VlmStatus {
  state: 'idle' | 'processing' | 'error'
  currentFrame?: string
  framesProcessed: number
  framesTotal: number
  estimatedRemainingMs?: number
  lastError?: string
}

// ─── Alignment Types ───

export interface AlignmentRecord {
  windowId: string
  human: {
    narration: string
    detectedMode: string
    keyClaims: string[]
  }
  vlmPattern: Record<string, unknown>
  vlmStyle: Record<string, unknown>
  alignment: {
    patternMatch: boolean
    styleMatch: 'full' | 'partial' | 'mismatch'
    styleNote?: string
    uniqueHumanSignal: string[]
    uniqueVlmSignal: string[]
  }
}

// ─── Catalog Types ───

export interface PatternCatalogEntry {
  patternId: string
  classification: { primaryCategory: string; subcategory: string; tags: string[] }
  behavior: Record<string, unknown>
  compositionRole: Record<string, unknown>
  implementationMap: Record<string, unknown>
  qualityMarkers: Record<string, unknown>
  techniqueAnalysis: Record<string, unknown>
  sourceObservation: Record<string, unknown>
}

export interface StyleCatalogEntry {
  windowId: string
  styleFactual: StyleFactual
  stylePoetic: Record<string, unknown>
  humanNarration?: string
  alignmentNote?: string
}

export interface QualityCatalogEntry {
  windowId: string
  performanceData: { fps: number; droppedFrames: number; longTaskMs: number }
  humanQualityJudgment?: string
  cohesionAssessment?: string
}

export interface EventCatalogEntry {
  windowId: string
  cursorElementAssociations: Record<string, unknown>[]
  scrollAnimationCorrelations: Record<string, unknown>[]
  interactionResponseTimings: Record<string, unknown>[]
  networkLoadingPatterns: Record<string, unknown>[]
}

export interface SessionCatalogs {
  patterns: PatternCatalogEntry[]
  styles: StyleCatalogEntry[]
  quality: QualityCatalogEntry[]
  events: EventCatalogEntry[]
}

// ─── Pipeline Types ───

export type PipelineStep = 1 | 2 | 3 | 4 | 5

export interface PipelineStatus {
  state: 'idle' | 'running' | 'complete' | 'error' | 'cancelled'
  currentStep: PipelineStep | null
  stepProgress: {
    step1: 'pending' | 'running' | 'complete' | 'error'
    step2: 'pending' | 'running' | 'complete' | 'error'
    step3: 'pending' | 'running' | 'complete' | 'error'
    step4: 'pending' | 'running' | 'complete' | 'error'
    step5: 'pending' | 'running' | 'complete' | 'error'
  }
  vlmStatus?: VlmStatus
  error?: string
}

// ─── Settings ───

export interface AppSettings {
  outputDirectory: string
  frameInterval: number
  vlmModel: string
  extractAtEventBoundaries: boolean
  windowDurationS: number
  autoRunPipeline: boolean
  deleteFramesAfterAnalysis: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  outputDirectory: '',
  frameInterval: 2,
  vlmModel: 'mlx-community/Qwen2.5-VL-32B-Instruct-4bit',
  extractAtEventBoundaries: true,
  windowDurationS: 2,
  autoRunPipeline: false,
  deleteFramesAfterAnalysis: false,
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/parandykt/Apps/website-scraper && npx tsc --noEmit src/main/types.ts`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/main/types.ts
git commit -m "feat: add shared types module for specv2 pipeline"
```

---

## Task 2: Delete Obsolete Modules

Remove the 4 modules being replaced. Clean up imports in `index.ts` and `nativeMessaging.ts`.

**Files:**
- Delete: `src/main/captionGenerator.ts`
- Delete: `src/main/narrationAnnotator.ts`
- Delete: `src/main/narrationAligner.ts`
- Delete: `src/main/annotationCompiler.ts`
- Modify: `src/main/index.ts` — remove imports and references
- Modify: `src/main/nativeMessaging.ts` — remove annotation pipeline calls

- [ ] **Step 1: Delete the 4 obsolete module files**

```bash
rm src/main/captionGenerator.ts
rm src/main/narrationAnnotator.ts
rm src/main/narrationAligner.ts
rm src/main/annotationCompiler.ts
```

- [ ] **Step 2: Remove imports and references from index.ts**

In `src/main/index.ts`, remove:
- Import of `CaptionGenerator` (around line 6-10)
- Instantiation of `captionGenerator` (around line 100-110)
- All IPC handlers referencing removed modules:
  - `get-clarifications` handler
  - `submit-clarification-answer` handler
- References in `processRecording()` to `captionGenerator.generateCaptions()`
- The `captions-generated` event emission
- Any `narrationAnnotator`, `narrationAligner`, `annotationCompiler` references

Keep the basic structure of `processRecording()` — it will be replaced by `pipelineRunner` in Task 8.

- [ ] **Step 3: Remove annotation pipeline from nativeMessaging.ts**

In `src/main/nativeMessaging.ts`, remove:
- The `compileAnnotations()` method and its call in `handleStopRecording()`
- Imports of `NarrationAligner`, `NarrationAnnotator`, `AnnotationCompiler` (keep `NarrationTranscriber` — still used by pipeline)
- The `POST /api/audio-chunk` and `POST /api/audio-complete` endpoint handlers (legacy)
- Narration callback setters that reference removed modules

Keep: `handleStartRecording()`, `handleStopRecording()` (minus annotation calls), `handleCaptureRequest()`, server setup

- [ ] **Step 4: Remove obsolete preload methods**

In `src/main/preload.ts`, remove:
- `getClarifications` method
- `submitClarificationAnswer` method
- `onNarrationStatusUpdate` listener
- `getNarrationStatus` method

- [ ] **Step 5: Verify the app still compiles**

Run: `cd /Users/parandykt/Apps/website-scraper && npx tsc --noEmit`
Expected: No errors (or only pre-existing errors unrelated to these changes)

- [ ] **Step 6: Verify the app still starts**

Run: `cd /Users/parandykt/Apps/website-scraper && npm run dev`
Expected: Window opens, no crash. Recording button should still work (screen capture + audio are untouched).

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor: remove obsolete captionGenerator, narrationAnnotator, narrationAligner, annotationCompiler"
```

---

## Task 3: Update FileManager — v2 Output Directory Structure

Update `fileManager.ts` to create the new directory structure and import shared types.

**Files:**
- Modify: `src/main/fileManager.ts`

- [ ] **Step 1: Update createSession to produce v2 directory structure**

In `src/main/fileManager.ts`, modify `createSession()` to create:
```
{outputDir}/{YYYY-MM-DD}/{domain}/
├── recording/
│   └── raw_frames/
├── frames/
├── events/
├── transcript/
├── timeline/
├── analysis/
│   ├── pattern/
│   └── style/
├── alignment/
└── catalogs/
```

Replace the old subdirectory creation (video/, frames/, code/, captions/, effects/, interactions/, audio/, narration/) with the new structure.

Also write `metadata.json` at the session root with recording metadata (url, domain, timestamp, viewport, settings used). This file is created at session start and updated at session end with duration and frame count.

- [ ] **Step 2: Update getSessions and getSessionInfo for v2 structure**

Update `getSessionInfo()` to check for v2 output files:
- `timeline/windows.json` → windowCount
- `analysis/pattern/` → vlmAnalysisCount
- `catalogs/patterns.json` → catalogStatus
- Keep backward compat: still check old directories if v2 dirs don't exist

- [ ] **Step 3: Add new settings defaults from types.ts**

Import `DEFAULT_SETTINGS` from `./types` and use it as the settings defaults instead of hardcoded values. Add the new settings fields (vlmModel, extractAtEventBoundaries, windowDurationS, autoRunPipeline, deleteFramesAfterAnalysis).

- [ ] **Step 4: Verify compile**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/main/fileManager.ts
git commit -m "feat: update fileManager for specv2 output directory structure"
```

---

## Task 4: Update ScreenRecorder — MKV Assembly

Add FFmpeg MKV assembly step after recording stops.

**Files:**
- Modify: `src/main/screenRecorder.ts`

- [ ] **Step 1: Add assembleMkv method**

Add a method to `ScreenRecorder`:

```typescript
async assembleMkv(rawFramesDir: string, outputPath: string): Promise<void> {
  // Use ffmpeg to assemble PNGs from rawFramesDir into session.mkv
  // Command: ffmpeg -framerate 10 -pattern_type glob -i '{rawFramesDir}/*.png' -c:v libx264 -pix_fmt yuv420p {outputPath}
  // This runs after recording stops
}
```

- [ ] **Step 2: Update output paths**

Change the frame output directory from `{sitePath}/frames/` to `{sitePath}/recording/raw_frames/`. The `frames/` directory is now for extracted analysis frames (Task 5).

- [ ] **Step 3: Call assembleMkv after stop**

In the `stop()` method, after frame capture stops, call `assembleMkv()` to produce `recording/session.mkv`. This is a post-recording step — the UI should show "Assembling video..." during this phase.

- [ ] **Step 4: Verify compile and test**

Run: `npx tsc --noEmit`
Then run the app, start a short recording, stop it. Verify:
- PNGs are in `recording/raw_frames/`
- `recording/session.mkv` is created
- `frame-timestamps.json` is still written

- [ ] **Step 5: Commit**

```bash
git add src/main/screenRecorder.ts
git commit -m "feat: add MKV assembly from raw frames via FFmpeg"
```

---

## Task 5: Update FrameExtractor — Event Boundaries + Timestamp Naming

Rework frame extraction to support event-boundary extraction and timestamp-based naming.

**Files:**
- Modify: `src/main/frameExtractor.ts`

- [ ] **Step 1: Add event-boundary extraction mode**

Rename the existing `extract()` method to `extractFrames()` and replace the simple ffmpeg-fps approach with a dual extraction strategy. Also update any remaining call sites in `index.ts` that reference `frameExtractor.extract()`.

```typescript
async extractFrames(
  videoPath: string,
  outputDir: string,
  intervalS: number,
  eventTimestampsMs?: number[]
): Promise<TimestampedFrame[]>
```

- Fixed interval: extract at every `intervalS` seconds (default 2)
- Event boundaries: extract at specific timestamps from `eventTimestampsMs`
- Output naming: `frame_{timestampMs}.png` for interval frames, `frame_{timestampMs}_evt.png` for event-boundary frames (e.g., `frame_0000.png`, `frame_2000.png`, `frame_3100_evt.png`)
- Deduplicate: if an event boundary is within 200ms of an interval frame, skip the interval frame
- Return array of `TimestampedFrame` (imported from `./types`)

- [ ] **Step 2: Implement extraction using ffmpeg -ss for specific timestamps**

For event-boundary frames, use `ffmpeg -ss {seconds} -i {video} -frames:v 1 -q:v 1 {output}` per timestamp. For interval frames, use the existing fps filter approach but rename output files.

- [ ] **Step 3: Verify compile**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add src/main/frameExtractor.ts
git commit -m "feat: add event-boundary extraction and timestamp naming to frameExtractor"
```

---

## Task 6: Update AudioManager + NarrationTranscriber — Path Changes

Simple path updates for both modules.

**Files:**
- Modify: `src/main/audioManager.ts`
- Modify: `src/main/narrationTranscriber.ts`

- [ ] **Step 1: Update audioManager output path**

In `audioManager.ts`, change the audio output directory from `{sitePath}/audio/` to `{sitePath}/recording/`. The output file stays `narration.wav`. Update `startSession()` to create the `recording/` subdirectory and write audio-metadata.json there.

- [ ] **Step 2: Update narrationTranscriber output path**

In `narrationTranscriber.ts`, change the output directory from `{sitePath}/narration/` to `{sitePath}/transcript/`. Output file stays `transcript.json`. Update `transcribe()` to:
- Read audio from `{sitePath}/recording/narration.wav` (new location)
- Write output to `{sitePath}/transcript/transcript.json`

- [ ] **Step 3: Verify compile**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add src/main/audioManager.ts src/main/narrationTranscriber.ts
git commit -m "feat: update audio and transcriber output paths for specv2 structure"
```

---

## Task 7: VLM Prompts Module

Create the versioned prompt templates module.

**Files:**
- Create: `src/main/vlmPrompts.ts`

- [ ] **Step 1: Create vlmPrompts.ts with all prompts and taxonomy**

```typescript
// src/main/vlmPrompts.ts

export interface AbsenceSignal {
  absent: string
  designSignal: string
}

export interface VlmPromptSet {
  version: string
  patternAnalysis: string
  styleAnalysis: string
  claimExtraction: string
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

// Web-adapted style vocabulary from specv2.md lines 925-949
const STYLE_VOCABULARY = `
Historical art movements (mapped to web equivalents):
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

Digital-native styles:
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
`.trim()

export const PROMPTS: VlmPromptSet = {
  version: '1.0.0',

  patternAnalysis: `Analyze this screenshot with both clinical precision and poetic sensitivity. Respond with a JSON object containing two top-level keys: "factual" and "poetic".

Context provided:
- Cursor position: {{cursor}}
- Scroll state: {{scroll}}
- Active animations: {{animations}}
- DevTools visible: {{devtools}}

FACTUAL ANALYSIS (key: "factual"):

ELEMENTS PRESENT ("elementsPresent"): List every visible UI element, its state (static/animating/transitioning), its position, its opacity, its transform state. For animating elements, note the progress percentage and what changed from the previous frame.

ELEMENTS ABSENT ("elementsAbsent"): List notable elements that are NOT present — missing hover states, absent animations, lack of decorative elements, no gradients, no shadows, etc. Note whether absence appears intentional (design choice) or incidental. Reference this absence-to-signal mapping:
${ABSENCE_TABLE}

You MUST produce at least 3 absence observations. Absence is design signal.

ACTIVE TRANSITIONS ("activeTransitions"): For each animation in progress, describe the from/current/to values, the progress percentage, the easing behavior at this point in the curve.

COLOR STATE ("colorState"): Classify the current color state without using specific hex values.

CURSOR ("cursor"): Position, what it's over, cursor style, hover state.

DELTA ("deltaFromPreviousFrame"): What changed from the previous frame in this sequence?

Also include "devtoolsDetectedInFrame": boolean — report whether you can see a DevTools panel in the screenshot.

POETIC ANALYSIS (key: "poetic"):

SCENE ("sceneMetaphor"): What does this moment feel like? What physical space or experience does it evoke?

RHYTHM ("rhythmDescription"): How does the timing feel? Compare to music, breathing, walking, natural phenomena.

MOTION CHARACTER ("motionCharacter"): How does the movement (or stillness) feel? Confident or tentative? Playful or serious? Compare to human gestures or natural movements.

ABSENCE ("whatIsAbsentAndWhyItMatters"): What is NOT happening, and what does that silence communicate? Compare to art, music, architecture, nature.

COLOR FEELING ("colorPoetry"): What quality of light does this palette evoke?

CULTURAL PARALLEL ("culturalParallel"): What art movement, designer, architect, musician, or cultural concept does this most remind you of? Why specifically?

Respond ONLY with valid JSON. No markdown fences, no explanation outside the JSON.`,

  styleAnalysis: `Analyze the visual design style of this screenshot. Respond with a JSON object containing two top-level keys: "factual" and "poetic".

FACTUAL CLASSIFICATION (key: "factual"):

Classify precisely across these dimensions:

- "primaryMovement": closest art movement from the vocabulary below
- "secondaryInfluences": array of secondary movement influences
- "eraFeel": what era this design evokes
- "confidence": 0-1

- "colorProfile": { temperature, saturation, paletteType, dominantTone, contrastLevel, gradientUsage, mood }
- "typographyProfile": { headingClass, bodyClass, hierarchyStrength, weightUsage, spacingCharacter, decorativeText }
- "compositionProfile": { gridType, symmetry, density, whitespaceRatio, rhythm, focalStrategy, depthCues }
- "shapeLanguage": { corners, lineWeight, organicVsGeometric, decorativeElements, iconStyle }
- "motionStyle": { overallPace, character, easingPreference, animationDensity, playfulnessScore (1-10), sophisticationScore (1-10), recommendedDurationRangeMs [min, max], recommendedEasing, avoid (array) }
- "artReference": { closestMovements (array), referenceFigures (array), reasoning }

Style vocabulary to classify against:
${STYLE_VOCABULARY}

Do NOT record specific hex colors, font names, or brand identifiers.

POETIC PERSONALITY (key: "poetic"):

- "personality": If this website were a person, how would they dress? If it were a room, what furniture?
- "musicAnalogy": If it were music, what genre and tempo?
- "emotionPriority": What emotion does it prioritize — trust, excitement, calm, authority, playfulness, intimacy?
- "culturalParallel": Map to art movements with a poetic explanation of why.

Respond ONLY with valid JSON. No markdown fences, no explanation outside the JSON.`,

  claimExtraction: `Analyze this narration transcript from a web design observation session. Extract structured claims and classify the narration mode.

Transcript: "{{narration}}"

Respond with JSON:
{
  "detectedMode": "pattern_description" | "intent_judgment" | "comparison",
  "keyClaims": [
    "pattern: ...",
    "quality: ...",
    "art_ref: ...",
    "color: ...",
    "mood: ...",
    "technique: ..."
  ]
}

Mode definitions:
- pattern_description: Describes what an animation/interaction does technically
- intent_judgment: Judges design quality, mood, or artistic intent
- comparison: Compares this site/pattern to another previously observed

Each claim should be prefixed with its type (pattern, quality, art_ref, color, mood, technique, comparison).

Respond ONLY with valid JSON.`,

  devtoolsCodeReading: `

[DEVTOOLS VISIBLE]: The DevTools panel is visible in this screenshot. Read the styles/code shown. Classify the technique:
- Animation engine: CSS transition | CSS @keyframes | Web Animations API | requestAnimationFrame | JS library category
- Trigger mechanism: IntersectionObserver | scroll listener | CSS pseudo-class | MutationObserver | user event
- Easing family: linear | cubic-bezier subfamily | step | spring physics | lerp interpolation
- Property strategy: transform-only GPU | opacity+transform | layout properties | clip-path | filter
- Performance tier: compositor-only | main thread | layout thrashing
- Coordination model: single | stagger | scroll-linked | cursor-linked

Do NOT reproduce any code. Only output abstract classifications.

Add a "devtoolsTechniqueAnalysis" key to the factual output with these classifications.`,

  absenceTaxonomy: ABSENCE_TAXONOMY,
}

/**
 * Build a pattern analysis prompt with context substituted.
 */
export function buildPatternPrompt(context: {
  cursor?: string
  scroll?: string
  animations?: string
  devtools?: boolean
}): string {
  let prompt = PROMPTS.patternAnalysis
    .replace('{{cursor}}', context.cursor || 'not tracked')
    .replace('{{scroll}}', context.scroll || 'not tracked')
    .replace('{{animations}}', context.animations || 'none detected')
    .replace('{{devtools}}', String(context.devtools || false))

  if (context.devtools) {
    prompt += PROMPTS.devtoolsCodeReading
  }

  return prompt
}

/**
 * Build a style analysis prompt (no variable substitution needed).
 */
export function buildStylePrompt(): string {
  return PROMPTS.styleAnalysis
}

/**
 * Build a claim extraction prompt with narration substituted.
 */
export function buildClaimPrompt(narration: string): string {
  return PROMPTS.claimExtraction.replace('{{narration}}', narration)
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/main/vlmPrompts.ts
git commit -m "feat: add versioned VLM prompt templates with absence taxonomy"
```

---

## Task 8: VLM Analyzer Module

Create the MLX-VLM subprocess runner.

**Files:**
- Create: `src/main/vlmAnalyzer.ts`

- [ ] **Step 1: Create vlmAnalyzer.ts**

```typescript
// src/main/vlmAnalyzer.ts
import { execFile } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { FrameAnalysis, FrameContext, VlmStatus, PatternFactual } from './types'
import { buildPatternPrompt, buildStylePrompt, ABSENCE_TAXONOMY } from './vlmPrompts'

const execFileAsync = promisify(execFile)

export class VlmAnalyzer {
  private model: string
  private status: VlmStatus = {
    state: 'idle',
    framesProcessed: 0,
    framesTotal: 0,
  }
  private cancelRequested = false

  constructor(model: string) {
    this.model = model
  }

  getStatus(): VlmStatus {
    return { ...this.status }
  }

  cancelBatch(): void {
    this.cancelRequested = true
  }

  async checkAvailability(): Promise<{ available: boolean; error?: string }> {
    try {
      await execFileAsync('python3', ['-c', 'import mlx_vlm; print("ok")'])
      return { available: true }
    } catch {
      return {
        available: false,
        error: 'mlx_vlm not installed. Run: pip install mlx-vlm',
      }
    }
  }

  async analyzeFrame(
    framePath: string,
    context: FrameContext,
    outputDir: string
  ): Promise<FrameAnalysis> {
    const startTime = Date.now()
    const frameId = path.basename(framePath, '.png')

    // Pass A: Pattern analysis (factual + poetic)
    const patternPrompt = buildPatternPrompt({
      cursor: context.cursor
        ? `(${context.cursor.x}, ${context.cursor.y}) over ${context.cursor.element || 'unknown'}`
        : undefined,
      scroll: context.scroll
        ? `${context.scroll.y}px, ${context.scroll.velocity}px/s ${context.scroll.direction}`
        : undefined,
      animations: context.activeAnimations?.length
        ? JSON.stringify(context.activeAnimations.slice(0, 5))
        : undefined,
      devtools: context.devtoolsVisible,
    })

    const patternResult = await this.callVlm(framePath, patternPrompt)

    // Pass B: Style analysis (factual + poetic)
    const stylePrompt = buildStylePrompt()
    const styleResult = await this.callVlm(framePath, stylePrompt)

    // Validate absence observations
    const patternFactual = patternResult.factual as PatternFactual
    if (
      !patternFactual.elementsAbsent ||
      patternFactual.elementsAbsent.length === 0
    ) {
      log.warn(`Frame ${frameId}: no absence observations, re-analyzing`)
      const retryPrompt =
        patternPrompt +
        '\n\nCRITICAL: You MUST catalog what is NOT present. List at least 3 absent elements.'
      const retryResult = await this.callVlm(framePath, retryPrompt)
      if (retryResult.factual?.elementsAbsent?.length > 0) {
        patternResult.factual = retryResult.factual
      }
    }

    // Enrich absence observations with taxonomy signals
    if (patternFactual.elementsAbsent) {
      for (const obs of patternFactual.elementsAbsent) {
        const match = ABSENCE_TAXONOMY.find((t) =>
          obs.type.toLowerCase().includes(t.absent.toLowerCase().replace('no ', ''))
        )
        if (match) {
          obs.designSignal = match.designSignal
        }
      }
    }

    const analysis: FrameAnalysis = {
      frameId,
      patternFactual: patternResult.factual || {},
      patternPoetic: patternResult.poetic || {},
      styleFactual: styleResult.factual || {},
      stylePoetic: styleResult.poetic || {},
      devtoolsDetectedInFrame:
        patternResult.factual?.devtoolsDetectedInFrame || false,
      processingTimeMs: Date.now() - startTime,
    }

    return analysis
  }

  async analyzeBatch(
    frames: Array<{ framePath: string; context: FrameContext; windowId: string }>,
    outputDir: string,
    onProgress?: (status: VlmStatus) => void
  ): Promise<void> {
    this.cancelRequested = false
    this.status = {
      state: 'processing',
      framesProcessed: 0,
      framesTotal: frames.length,
    }

    const patternDir = path.join(outputDir, 'analysis', 'pattern')
    const styleDir = path.join(outputDir, 'analysis', 'style')
    fs.mkdirSync(patternDir, { recursive: true })
    fs.mkdirSync(styleDir, { recursive: true })

    for (const frame of frames) {
      if (this.cancelRequested) {
        this.status.state = 'idle'
        return
      }

      // Check if already processed (resumability)
      const patternFile = path.join(patternDir, `${frame.windowId}.json`)
      if (fs.existsSync(patternFile)) {
        this.status.framesProcessed++
        continue
      }

      try {
        this.status.currentFrame = frame.framePath
        const analysis = await this.analyzeFrame(
          frame.framePath,
          frame.context,
          outputDir
        )

        // Write results immediately (crash recovery)
        fs.writeFileSync(
          patternFile,
          JSON.stringify(
            {
              patternFactual: analysis.patternFactual,
              patternPoetic: analysis.patternPoetic,
              devtoolsDetectedInFrame: analysis.devtoolsDetectedInFrame,
            },
            null,
            2
          )
        )
        fs.writeFileSync(
          path.join(styleDir, `${frame.windowId}.json`),
          JSON.stringify(
            {
              styleFactual: analysis.styleFactual,
              stylePoetic: analysis.stylePoetic,
            },
            null,
            2
          )
        )

        this.status.framesProcessed++
        const elapsed = analysis.processingTimeMs
        const remaining = frames.length - this.status.framesProcessed
        this.status.estimatedRemainingMs = elapsed * remaining
      } catch (err) {
        log.error(`VLM analysis failed for ${frame.framePath}:`, err)
        this.status.lastError = String(err)
        // Continue to next frame rather than aborting batch
      }

      if (onProgress) onProgress(this.getStatus())
    }

    this.status.state = 'idle'
    this.status.currentFrame = undefined
  }

  getModel(): string {
    return this.model
  }

  /**
   * Text-only analysis (no image). Used by AlignmentEngine for claim extraction.
   */
  async analyzeTextOnly(prompt: string): Promise<Record<string, any>> {
    return this.callVlm(null, prompt)
  }

  private async callVlm(
    imagePath: string | null,
    prompt: string
  ): Promise<Record<string, any>> {
    // Write prompt to temp file to avoid shell escaping issues
    const tmpDir = require('os').tmpdir()
    const promptFile = path.join(tmpDir, `vlm_prompt_${Date.now()}.txt`)
    fs.writeFileSync(promptFile, prompt)

    const imageArg = imagePath
      ? `image=["${imagePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"],`
      : ''

    // Build Python script to call mlx_vlm
    const script = `
import json, sys
from mlx_vlm import load, generate
from mlx_vlm.utils import load_config

model_path = "${this.model}"
model, processor = load(model_path)

with open("${promptFile.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}") as f:
    prompt_text = f.read()

output = generate(
    model, processor, prompt_text,
    ${imageArg}
    max_tokens=4096,
    verbose=False,
)
print(output)
`

    try {
      const { stdout } = await execFileAsync(
        'python3',
        ['-c', script],
        {
          timeout: 120000, // 2 minute timeout per pass
          maxBuffer: 10 * 1024 * 1024,
          env: { ...process.env, PYTHONUNBUFFERED: '1' },
        }
      )

      return this.parseVlmOutput(stdout.trim())
    } catch (err) {
      log.error('VLM subprocess error:', err)
      throw err
    } finally {
      try { fs.unlinkSync(promptFile) } catch {}
    }
  }

  private parseVlmOutput(output: string): Record<string, any> {
    // Strip markdown fences if present
    let cleaned = output
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.slice(7)
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.slice(3)
    }
    if (cleaned.endsWith('```')) {
      cleaned = cleaned.slice(0, -3)
    }
    cleaned = cleaned.trim()

    try {
      return JSON.parse(cleaned)
    } catch {
      // Try to find JSON object in the output
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0])
      }
      log.error('Failed to parse VLM output:', cleaned.slice(0, 500))
      return {}
    }
  }
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/main/vlmAnalyzer.ts
git commit -m "feat: add VLM analyzer with MLX-VLM subprocess, batch processing, absence validation"
```

---

## Task 9: Timeline Assembler Module

**Files:**
- Create: `src/main/timelineAssembler.ts`

- [ ] **Step 1: Create timelineAssembler.ts**

```typescript
// src/main/timelineAssembler.ts
import * as path from 'path'
import log from 'electron-log'
import {
  TimestampedFrame,
  BrowserEvent,
  TranscriptSegment,
  TimelineWindow,
  CursorState,
  ScrollState,
  PerformanceMetrics,
  NetworkEvent,
} from './types'

export class TimelineAssembler {
  private windowDurationS: number

  constructor(windowDurationS = 2) {
    this.windowDurationS = windowDurationS
  }

  assemble(
    frames: TimestampedFrame[],
    events: BrowserEvent[],
    transcript: TranscriptSegment[]
  ): TimelineWindow[] {
    if (frames.length === 0) {
      log.warn('No frames to assemble into timeline')
      return []
    }

    // Determine total duration from last frame or last event
    const lastFrameTime = Math.max(...frames.map((f) => f.timestampMs)) / 1000
    const lastEventTime = events.length > 0 ? Math.max(...events.map((e) => e.t)) : 0
    const totalDurationS = Math.max(lastFrameTime, lastEventTime)

    const windows: TimelineWindow[] = []
    const windowCount = Math.ceil(totalDurationS / this.windowDurationS)

    for (let i = 0; i < windowCount; i++) {
      const startS = i * this.windowDurationS
      const endS = startS + this.windowDurationS
      const windowId = `w_${String(i).padStart(4, '0')}`

      // Find frames in this window
      const windowFrames = frames.filter((f) => {
        const tS = f.timestampMs / 1000
        return tS >= startS && tS < endS
      })

      // Select representative frame
      const midpointS = startS + this.windowDurationS / 2
      const representative = this.selectRepresentativeFrame(windowFrames, midpointS)

      // Find events in this window
      const windowEvents = events.filter((e) => e.t >= startS && e.t < endS)

      // Find narration in this window
      const windowNarration = this.findNarration(transcript, startS, endS)

      // Extract cursor state (last cursor event in window)
      const cursor = this.extractCursorState(windowEvents)

      // Extract scroll state
      const scroll = this.extractScrollState(windowEvents)

      // Extract active animations
      const activeAnimations = windowEvents.filter(
        (e) => e.type === 'animation_start' || e.type === 'animation_end'
      )

      // Extract network events
      const network = this.extractNetworkEvents(windowEvents)

      // Extract performance metrics
      const performance = this.extractPerformance(windowEvents)

      // DevTools state
      const devtoolsEvent = [...windowEvents]
        .reverse()
        .find(
          (e) =>
            e.type === 'devtools_opened' ||
            e.type === 'devtools_closed'
        )
      const devtoolsVisible = devtoolsEvent?.type === 'devtools_opened'
      const devtoolsPanel =
        devtoolsEvent?.type === 'devtools_opened'
          ? (devtoolsEvent as any).panel || null
          : null

      windows.push({
        windowId,
        timeRangeS: [startS, endS],
        representativeFrame: representative?.path || '',
        frameFiles: windowFrames.map((f) => f.path),
        narration: windowNarration,
        cursor,
        scroll,
        activeAnimations,
        network,
        performance,
        devtoolsVisible,
        devtoolsPanel,
      })
    }

    return windows
  }

  private selectRepresentativeFrame(
    frames: TimestampedFrame[],
    midpointS: number
  ): TimestampedFrame | undefined {
    if (frames.length === 0) return undefined
    if (frames.length === 1) return frames[0]

    // Prefer event-boundary frames
    const eventFrames = frames.filter((f) => f.isEventBoundary)
    if (eventFrames.length === 1) return eventFrames[0]

    // Among candidates, pick closest to midpoint
    const candidates = eventFrames.length > 0 ? eventFrames : frames
    return candidates.reduce((closest, frame) => {
      const closestDist = Math.abs(closest.timestampMs / 1000 - midpointS)
      const frameDist = Math.abs(frame.timestampMs / 1000 - midpointS)
      return frameDist < closestDist ? frame : closest
    })
  }

  private findNarration(
    transcript: TranscriptSegment[],
    startS: number,
    endS: number
  ): TimelineWindow['narration'] | undefined {
    const overlapping = transcript.filter(
      (seg) => seg.end > startS && seg.start < endS
    )
    if (overlapping.length === 0) return undefined

    const text = overlapping.map((s) => s.text).join(' ')
    const wordTimestamps = overlapping.flatMap((s) => s.words || [])

    return {
      text,
      mode: null, // populated by alignment engine in Step 4
      wordTimestamps,
    }
  }

  private extractCursorState(events: BrowserEvent[]): CursorState | undefined {
    const cursorEvents = events.filter((e) => e.type === 'cursor')
    if (cursorEvents.length === 0) return undefined
    const last = cursorEvents[cursorEvents.length - 1] as any
    return {
      x: last.x,
      y: last.y,
      element: last.element_selector,
      elementType: last.element_tag,
      boundingBox: last.element_dimensions,
    }
  }

  private extractScrollState(events: BrowserEvent[]): ScrollState | undefined {
    const scrollEvents = events.filter((e) => e.type === 'scroll')
    if (scrollEvents.length === 0) return undefined
    const last = scrollEvents[scrollEvents.length - 1] as any
    return {
      y: last.scroll_y,
      velocity: last.scroll_velocity_px_s || 0,
      direction: last.direction || 'down',
      maxY: last.scroll_max_y,
      viewportProgress: last.viewport_progress,
    }
  }

  private extractNetworkEvents(events: BrowserEvent[]): NetworkEvent[] {
    return events
      .filter((e) => e.type === 'resource_load')
      .map((e: any) => ({
        type: e.resource_type,
        sizeKb: e.size_kb,
        format: e.format,
        trigger: e.trigger,
        loadTimeMs: e.load_time_ms,
      }))
  }

  private extractPerformance(events: BrowserEvent[]): PerformanceMetrics {
    const perfEvents = events.filter((e) => e.type === 'performance_marker')
    if (perfEvents.length === 0) {
      return { fps: 60, droppedFrames: 0, longTaskMs: 0 }
    }
    const last = perfEvents[perfEvents.length - 1] as any
    return {
      fps: last.fps || 60,
      droppedFrames: last.dropped_frames || 0,
      longTaskMs: last.long_task_ms || 0,
    }
  }
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Commit**

```bash
git add src/main/timelineAssembler.ts
git commit -m "feat: add timeline assembler for 2-second window records"
```

---

## Task 10: Alignment Engine Module

**Files:**
- Create: `src/main/alignmentEngine.ts`

- [ ] **Step 1: Create alignmentEngine.ts**

```typescript
// src/main/alignmentEngine.ts
import log from 'electron-log'
import { TimelineWindow, FrameAnalysis, AlignmentRecord } from './types'
import { VlmAnalyzer } from './vlmAnalyzer'
import { buildClaimPrompt } from './vlmPrompts'

export class AlignmentEngine {
  private vlm: VlmAnalyzer

  constructor(vlm: VlmAnalyzer) {
    this.vlm = vlm
  }

  async align(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): Promise<AlignmentRecord[]> {
    const records: AlignmentRecord[] = []

    // Only process windows that have narration
    const narratedWindows = windows.filter((w) => w.narration?.text)

    for (const window of narratedWindows) {
      const vlmResult = vlmResults.get(window.windowId)
      if (!vlmResult) continue

      try {
        // Extract claims from narration using VLM (text-only, fast)
        const claimResult = await this.extractClaims(window.narration!.text)

        // Update the window's narration mode
        if (window.narration) {
          window.narration.mode = claimResult.detectedMode
        }

        // Compare human claims to VLM analysis
        const alignment = this.compareSignals(
          claimResult,
          vlmResult
        )

        records.push({
          windowId: window.windowId,
          human: {
            narration: window.narration!.text,
            detectedMode: claimResult.detectedMode,
            keyClaims: claimResult.keyClaims,
          },
          vlmPattern: {
            patternFactual: vlmResult.patternFactual,
            patternPoetic: vlmResult.patternPoetic,
          },
          vlmStyle: {
            styleFactual: vlmResult.styleFactual,
            stylePoetic: vlmResult.stylePoetic,
          },
          alignment,
        })
      } catch (err) {
        log.error(`Alignment failed for window ${window.windowId}:`, err)
      }
    }

    return records
  }

  private async extractClaims(
    narration: string
  ): Promise<{ detectedMode: string; keyClaims: string[] }> {
    const prompt = buildClaimPrompt(narration)

    try {
      const parsed = await this.vlm.analyzeTextOnly(prompt)
      return {
        detectedMode: parsed.detectedMode || 'pattern_description',
        keyClaims: parsed.keyClaims || [],
      }
    } catch (err) {
      log.error('Claim extraction failed:', err)
      return { detectedMode: 'pattern_description', keyClaims: [] }
    }
  }

  private compareSignals(
    humanClaims: { detectedMode: string; keyClaims: string[] },
    vlmResult: FrameAnalysis
  ): AlignmentRecord['alignment'] {
    // Check if human pattern claims match VLM pattern observations
    const patternClaims = humanClaims.keyClaims.filter((c) =>
      c.startsWith('pattern:')
    )
    const hasPatternMatch =
      patternClaims.length > 0 &&
      vlmResult.patternFactual.activeTransitions.length > 0

    // Check style alignment
    const artClaims = humanClaims.keyClaims.filter((c) =>
      c.startsWith('art_ref:')
    )
    const styleClaims = humanClaims.keyClaims.filter(
      (c) => c.startsWith('color:') || c.startsWith('mood:')
    )

    let styleMatch: 'full' | 'partial' | 'mismatch' = 'partial'
    if (artClaims.length === 0 && styleClaims.length === 0) {
      styleMatch = 'partial' // no human style claims to compare
    }

    // Identify unique signals from each source
    const uniqueHumanSignal = humanClaims.keyClaims
      .filter((c) => c.startsWith('quality:') || c.startsWith('art_ref:'))
      .map((c) => c + ' — subjective human judgment')

    const uniqueVlmSignal: string[] = []
    if (vlmResult.devtoolsDetectedInFrame) {
      uniqueVlmSignal.push('Technique classification from code inspection')
    }
    if (vlmResult.styleFactual?.motionStyle?.sophisticationScore) {
      uniqueVlmSignal.push(
        `Numerical sophistication score: ${vlmResult.styleFactual.motionStyle.sophisticationScore}`
      )
    }

    return {
      patternMatch: hasPatternMatch,
      styleMatch,
      uniqueHumanSignal,
      uniqueVlmSignal,
    }
  }
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Commit**

```bash
git add src/main/alignmentEngine.ts
git commit -m "feat: add alignment engine for human-machine narration comparison"
```

---

## Task 11: Catalog Compiler Module

**Files:**
- Create: `src/main/catalogCompiler.ts`

- [ ] **Step 1: Create catalogCompiler.ts**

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
} from './types'

export class CatalogCompiler {
  compile(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: AlignmentRecord[]
  ): SessionCatalogs {
    const alignmentMap = new Map(alignments.map((a) => [a.windowId, a]))

    return {
      patterns: this.compilePatterns(windows, vlmResults),
      styles: this.compileStyles(windows, vlmResults, alignmentMap),
      quality: this.compileQuality(windows, vlmResults),
      events: this.compileEvents(windows),
    }
  }

  private compilePatterns(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): PatternCatalogEntry[] {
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
      entries.push({
        patternId,
        classification: {
          primaryCategory: 'unclassified', // VLM should classify in output
          subcategory: 'unclassified',
          tags: [],
        },
        behavior: vlm.patternFactual,
        compositionRole: {},
        implementationMap: {},
        qualityMarkers: {},
        techniqueAnalysis: vlm.devtoolsDetectedInFrame
          ? (vlm.patternFactual as any).devtoolsTechniqueAnalysis || {}
          : {},
        sourceObservation: {
          observationDate: new Date().toISOString().split('T')[0],
          note: 'Automated observation via VLM pipeline',
        },
      })
    }

    return entries
  }

  private compileStyles(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignmentMap: Map<string, AlignmentRecord>
  ): StyleCatalogEntry[] {
    const entries: StyleCatalogEntry[] = []

    for (const window of windows) {
      const vlm = vlmResults.get(window.windowId)
      if (!vlm?.styleFactual) continue

      const alignment = alignmentMap.get(window.windowId)

      entries.push({
        windowId: window.windowId,
        styleFactual: vlm.styleFactual,
        stylePoetic: vlm.stylePoetic,
        humanNarration: alignment?.human.narration,
        alignmentNote: alignment?.alignment.styleNote,
      })
    }

    return entries
  }

  private compileQuality(
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>
  ): QualityCatalogEntry[] {
    return windows.map((window) => {
      const qualityNarration = window.narration?.mode === 'comparison'
        ? window.narration.text
        : undefined

      return {
        windowId: window.windowId,
        performanceData: window.performance,
        humanQualityJudgment: qualityNarration,
        cohesionAssessment: undefined,
      }
    })
  }

  private compileEvents(windows: TimelineWindow[]): EventCatalogEntry[] {
    return windows.map((window) => {
      const cursorAssociations = window.cursor
        ? [{ position: window.cursor, timeRange: window.timeRangeS }]
        : []

      const scrollCorrelations = window.scroll
        ? window.activeAnimations.map((anim) => ({
            scrollState: window.scroll,
            animation: anim,
            timeRange: window.timeRangeS,
          }))
        : []

      return {
        windowId: window.windowId,
        cursorElementAssociations: cursorAssociations,
        scrollAnimationCorrelations: scrollCorrelations,
        interactionResponseTimings: [],
        networkLoadingPatterns: window.network.map((n) => ({
          ...n,
          timeRange: window.timeRangeS,
        })),
      }
    })
  }

  saveCatalogs(catalogs: SessionCatalogs, outputDir: string): void {
    const catalogDir = path.join(outputDir, 'catalogs')
    fs.mkdirSync(catalogDir, { recursive: true })

    fs.writeFileSync(
      path.join(catalogDir, 'patterns.json'),
      JSON.stringify(catalogs.patterns, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'styles.json'),
      JSON.stringify(catalogs.styles, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'quality.json'),
      JSON.stringify(catalogs.quality, null, 2)
    )
    fs.writeFileSync(
      path.join(catalogDir, 'events.json'),
      JSON.stringify(catalogs.events, null, 2)
    )

    log.info(
      `Catalogs saved: ${catalogs.patterns.length} patterns, ${catalogs.styles.length} styles, ${catalogs.quality.length} quality, ${catalogs.events.length} events`
    )
  }
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Commit**

```bash
git add src/main/catalogCompiler.ts
git commit -m "feat: add catalog compiler for 4 per-session catalogs"
```

---

## Task 12: Pipeline Runner — Orchestration

Orchestrates the 5-step post-processing pipeline with resumability.

**Files:**
- Create: `src/main/pipelineRunner.ts`

- [ ] **Step 1: Create pipelineRunner.ts**

```typescript
// src/main/pipelineRunner.ts
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { BrowserWindow } from 'electron'
import {
  PipelineStatus,
  TimelineWindow,
  FrameAnalysis,
  TranscriptSegment,
  TimestampedFrame,
  BrowserEvent,
  SessionEventStream,
  AppSettings,
} from './types'
import { NarrationTranscriber } from './narrationTranscriber'
import { FrameExtractor } from './frameExtractor'
import { TimelineAssembler } from './timelineAssembler'
import { VlmAnalyzer } from './vlmAnalyzer'
import { AlignmentEngine } from './alignmentEngine'
import { CatalogCompiler } from './catalogCompiler'

export class PipelineRunner {
  private status: PipelineStatus = {
    state: 'idle',
    currentStep: null,
    stepProgress: {
      step1: 'pending',
      step2: 'pending',
      step3: 'pending',
      step4: 'pending',
      step5: 'pending',
    },
  }
  private vlmAnalyzer: VlmAnalyzer | null = null
  private mainWindow: BrowserWindow | null = null

  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window
  }

  getStatus(): PipelineStatus {
    return { ...this.status }
  }

  cancel(): void {
    if (this.vlmAnalyzer) {
      this.vlmAnalyzer.cancelBatch()
    }
    this.status.state = 'cancelled'
  }

  async run(sessionPath: string, settings: AppSettings): Promise<void> {
    this.status.state = 'running'
    this.emitStatus()

    try {
      // Step 1: Transcription + Frame extraction + Event parsing (parallel)
      await this.runStep1(sessionPath, settings)

      // Step 2: Timeline assembly
      const windows = await this.runStep2(sessionPath, settings)

      // Step 3: VLM analysis
      const vlmResults = await this.runStep3(sessionPath, windows, settings)

      // Step 4: Alignment
      const alignments = await this.runStep4(sessionPath, windows, vlmResults, settings)

      // Step 5: Catalog compilation
      await this.runStep5(sessionPath, windows, vlmResults, alignments)

      this.status.state = 'complete'
    } catch (err) {
      log.error('Pipeline error:', err)
      this.status.state = 'error'
      this.status.error = String(err)
    }

    this.emitStatus()
  }

  private async runStep1(
    sessionPath: string,
    settings: AppSettings
  ): Promise<void> {
    if (this.isStepComplete(sessionPath, 1)) {
      this.status.stepProgress.step1 = 'complete'
      return
    }

    this.status.currentStep = 1
    this.status.stepProgress.step1 = 'running'
    this.emitStatus()

    const tasks: Promise<void>[] = []

    // Transcription
    const transcriptPath = path.join(sessionPath, 'transcript', 'transcript.json')
    if (!fs.existsSync(transcriptPath)) {
      tasks.push(
        (async () => {
          const transcriber = new NarrationTranscriber()
          const result = await transcriber.transcribe(sessionPath)
          if (result === 'failed') {
            log.error('Transcription failed — pipeline will continue without transcript')
          } else if (result === 'skipped') {
            log.info('Transcription skipped — no audio file found')
          }
        })()
      )
    }

    // Frame extraction
    const framesDir = path.join(sessionPath, 'frames')
    if (!fs.existsSync(framesDir) || fs.readdirSync(framesDir).length === 0) {
      tasks.push(
        (async () => {
          const extractor = new FrameExtractor()
          const videoPath = path.join(sessionPath, 'recording', 'session.mkv')
          if (fs.existsSync(videoPath)) {
            // Load event timestamps for boundary extraction
            let eventTimestamps: number[] | undefined
            if (settings.extractAtEventBoundaries) {
              eventTimestamps = this.loadEventBoundaryTimestamps(sessionPath)
            }
            await extractor.extractFrames(
              videoPath,
              framesDir,
              settings.frameInterval,
              eventTimestamps
            )
          }
        })()
      )
    }

    await Promise.all(tasks)
    this.status.stepProgress.step1 = 'complete'
    this.emitStatus()
  }

  private async runStep2(
    sessionPath: string,
    settings: AppSettings
  ): Promise<TimelineWindow[]> {
    const windowsPath = path.join(sessionPath, 'timeline', 'windows.json')
    if (this.isStepComplete(sessionPath, 2)) {
      this.status.stepProgress.step2 = 'complete'
      return JSON.parse(fs.readFileSync(windowsPath, 'utf-8'))
    }

    this.status.currentStep = 2
    this.status.stepProgress.step2 = 'running'
    this.emitStatus()

    // Load inputs
    const frames = this.loadFrames(sessionPath)
    const events = this.loadEvents(sessionPath)
    const transcript = this.loadTranscript(sessionPath)

    // Assemble
    const assembler = new TimelineAssembler(settings.windowDurationS)
    const windows = assembler.assemble(frames, events, transcript)

    // Save
    fs.mkdirSync(path.join(sessionPath, 'timeline'), { recursive: true })
    fs.writeFileSync(windowsPath, JSON.stringify(windows, null, 2))

    this.status.stepProgress.step2 = 'complete'
    this.emitStatus()
    return windows
  }

  private async runStep3(
    sessionPath: string,
    windows: TimelineWindow[],
    settings: AppSettings
  ): Promise<Map<string, FrameAnalysis>> {
    this.status.currentStep = 3
    this.status.stepProgress.step3 = 'running'
    this.emitStatus()

    this.vlmAnalyzer = new VlmAnalyzer(settings.vlmModel)

    // Check availability
    const { available, error } = await this.vlmAnalyzer.checkAvailability()
    if (!available) {
      log.error('VLM not available:', error)
      this.status.stepProgress.step3 = 'error'
      this.status.error = error
      return new Map()
    }

    // Prepare batch
    const batch = windows
      .filter((w) => w.representativeFrame)
      .map((w) => ({
        framePath: w.representativeFrame,
        context: {
          cursor: w.cursor ? { x: w.cursor.x, y: w.cursor.y, element: w.cursor.element } : undefined,
          scroll: w.scroll ? { y: w.scroll.y, velocity: w.scroll.velocity, direction: w.scroll.direction } : undefined,
          activeAnimations: w.activeAnimations,
          devtoolsVisible: w.devtoolsVisible,
          devtoolsPanel: w.devtoolsPanel || undefined,
          eventWindow: w.activeAnimations,
        },
        windowId: w.windowId,
      }))

    // Run batch (sequential, writes to disk incrementally)
    await this.vlmAnalyzer.analyzeBatch(batch, sessionPath, (status) => {
      this.status.vlmStatus = status
      this.emitStatus()
    })

    // Load results from disk
    const results = this.loadVlmResults(sessionPath, windows)
    this.status.stepProgress.step3 = 'complete'
    this.emitStatus()
    return results
  }

  private async runStep4(
    sessionPath: string,
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    settings: AppSettings
  ): Promise<import('./types').AlignmentRecord[]> {
    const alignmentPath = path.join(sessionPath, 'alignment', 'alignment.json')
    if (this.isStepComplete(sessionPath, 4)) {
      this.status.stepProgress.step4 = 'complete'
      return JSON.parse(fs.readFileSync(alignmentPath, 'utf-8'))
    }

    this.status.currentStep = 4
    this.status.stepProgress.step4 = 'running'
    this.emitStatus()

    const engine = new AlignmentEngine(this.vlmAnalyzer!)
    const alignments = await engine.align(windows, vlmResults)

    fs.mkdirSync(path.join(sessionPath, 'alignment'), { recursive: true })
    fs.writeFileSync(alignmentPath, JSON.stringify(alignments, null, 2))

    this.status.stepProgress.step4 = 'complete'
    this.emitStatus()
    return alignments
  }

  private async runStep5(
    sessionPath: string,
    windows: TimelineWindow[],
    vlmResults: Map<string, FrameAnalysis>,
    alignments: import('./types').AlignmentRecord[]
  ): Promise<void> {
    if (this.isStepComplete(sessionPath, 5)) {
      this.status.stepProgress.step5 = 'complete'
      return
    }

    this.status.currentStep = 5
    this.status.stepProgress.step5 = 'running'
    this.emitStatus()

    const compiler = new CatalogCompiler()
    const catalogs = compiler.compile(windows, vlmResults, alignments)
    compiler.saveCatalogs(catalogs, sessionPath)

    this.status.stepProgress.step5 = 'complete'
    this.emitStatus()
  }

  // ─── Helpers ───

  private isStepComplete(sessionPath: string, step: number): boolean {
    switch (step) {
      case 1:
        return (
          fs.existsSync(path.join(sessionPath, 'transcript', 'transcript.json')) &&
          fs.existsSync(path.join(sessionPath, 'frames')) &&
          fs.readdirSync(path.join(sessionPath, 'frames')).length > 0
        )
      case 2:
        return fs.existsSync(path.join(sessionPath, 'timeline', 'windows.json'))
      case 3: {
        const patternDir = path.join(sessionPath, 'analysis', 'pattern')
        const windowsPath = path.join(sessionPath, 'timeline', 'windows.json')
        if (!fs.existsSync(patternDir) || !fs.existsSync(windowsPath)) return false
        const windowCount = JSON.parse(
          fs.readFileSync(windowsPath, 'utf-8')
        ).length
        return fs.readdirSync(patternDir).length >= windowCount
      }
      case 4:
        return fs.existsSync(
          path.join(sessionPath, 'alignment', 'alignment.json')
        )
      case 5:
        return (
          fs.existsSync(path.join(sessionPath, 'catalogs', 'patterns.json')) &&
          fs.existsSync(path.join(sessionPath, 'catalogs', 'styles.json')) &&
          fs.existsSync(path.join(sessionPath, 'catalogs', 'quality.json')) &&
          fs.existsSync(path.join(sessionPath, 'catalogs', 'events.json'))
        )
      default:
        return false
    }
  }

  private loadFrames(sessionPath: string): TimestampedFrame[] {
    const framesDir = path.join(sessionPath, 'frames')
    if (!fs.existsSync(framesDir)) return []
    return fs
      .readdirSync(framesDir)
      .filter((f) => f.endsWith('.png'))
      .map((f) => {
        const match = f.match(/frame_(\d+)(_evt)?\.png/)
        const timestampMs = match ? parseInt(match[1], 10) : 0
        const isEventBoundary = f.includes('_evt')
        return {
          path: path.join(framesDir, f),
          timestampMs,
          isEventBoundary,
        }
      })
      .sort((a, b) => a.timestampMs - b.timestampMs)
  }

  private loadEvents(sessionPath: string): BrowserEvent[] {
    const eventsPath = path.join(sessionPath, 'events', 'browser_events.json')
    if (!fs.existsSync(eventsPath)) return []
    const data: SessionEventStream = JSON.parse(
      fs.readFileSync(eventsPath, 'utf-8')
    )
    return data.events || []
  }

  private loadTranscript(sessionPath: string): TranscriptSegment[] {
    const transcriptPath = path.join(sessionPath, 'transcript', 'transcript.json')
    if (!fs.existsSync(transcriptPath)) return []
    return JSON.parse(fs.readFileSync(transcriptPath, 'utf-8'))
  }

  private loadEventBoundaryTimestamps(sessionPath: string): number[] {
    const events = this.loadEvents(sessionPath)
    return events
      .filter(
        (e) =>
          e.type === 'animation_start' ||
          e.type === 'intersection_fire' ||
          e.type === 'click'
      )
      .map((e) => Math.round(e.t * 1000))
  }

  private loadVlmResults(
    sessionPath: string,
    windows: TimelineWindow[]
  ): Map<string, FrameAnalysis> {
    const results = new Map<string, FrameAnalysis>()
    const patternDir = path.join(sessionPath, 'analysis', 'pattern')
    const styleDir = path.join(sessionPath, 'analysis', 'style')

    for (const window of windows) {
      const patternFile = path.join(patternDir, `${window.windowId}.json`)
      const styleFile = path.join(styleDir, `${window.windowId}.json`)

      if (fs.existsSync(patternFile) && fs.existsSync(styleFile)) {
        const pattern = JSON.parse(fs.readFileSync(patternFile, 'utf-8'))
        const style = JSON.parse(fs.readFileSync(styleFile, 'utf-8'))

        results.set(window.windowId, {
          frameId: window.windowId,
          patternFactual: pattern.patternFactual || {},
          patternPoetic: pattern.patternPoetic || {},
          styleFactual: style.styleFactual || {},
          stylePoetic: style.stylePoetic || {},
          devtoolsDetectedInFrame: pattern.devtoolsDetectedInFrame || false,
          processingTimeMs: 0,
        })
      }
    }

    return results
  }

  private emitStatus(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('pipeline-status-update', this.status)
    }
  }
}
```

- [ ] **Step 2: Verify compile**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Commit**

```bash
git add src/main/pipelineRunner.ts
git commit -m "feat: add pipeline runner with 5-step orchestration and resumability"
```

---

## Task 13: Wire Up Main Process — IPC + Pipeline Integration

Update `index.ts`, `preload.ts`, and `nativeMessaging.ts` to wire in the new pipeline.

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/main/preload.ts`
- Modify: `src/main/nativeMessaging.ts`

- [ ] **Step 1: Add pipeline IPC handlers to index.ts**

In `src/main/index.ts`:
- Import `PipelineRunner` from `./pipelineRunner`
- Instantiate `pipelineRunner` in `initializeManagers()`
- Call `pipelineRunner.setMainWindow(mainWindow)` after window creation
- Add IPC handlers:
  - `ipcMain.handle('run-pipeline', async (_, sessionPath) => pipelineRunner.run(sessionPath, fileManager.getSettings()))`
  - `ipcMain.handle('get-pipeline-status', () => pipelineRunner.getStatus())`
  - `ipcMain.handle('cancel-pipeline', () => pipelineRunner.cancel())`
- Remove old `processRecording()` function and replace with pipeline trigger

- [ ] **Step 2: Add pipeline methods to preload.ts**

In `src/main/preload.ts`, add to the `electronAPI`:
```typescript
runPipeline: (sessionPath: string) => ipcRenderer.invoke('run-pipeline', sessionPath),
getPipelineStatus: () => ipcRenderer.invoke('get-pipeline-status'),
cancelPipeline: () => ipcRenderer.invoke('cancel-pipeline'),
onPipelineStatusUpdate: (callback: (status: any) => void) =>
  ipcRenderer.on('pipeline-status-update', (_, status) => callback(status)),
onInteractionStateUpdate: (callback: (states: any) => void) =>
  ipcRenderer.on('interaction-state-update', (_, states) => callback(states)),
```

- [ ] **Step 3: Add pushEvents handler to nativeMessaging.ts**

In `src/main/nativeMessaging.ts`, add handling for the `pushEvents` command type:
- Buffer incoming events in memory
- Write incrementally to `{sessionPath}/events/browser_events.json` every 5 seconds
- On `stop_recording`, flush remaining events
- Handle interaction state updates: forward to main window via IPC

- [ ] **Step 4: Verify compile and test**

Run: `npx tsc --noEmit`
Then run the app to verify it starts and the pipeline IPC is wired correctly.

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/main/preload.ts src/main/nativeMessaging.ts
git commit -m "feat: wire pipeline runner into main process IPC and native messaging"
```

---

## Task 14: Chrome Extension — Main World Injection Script

Create the script that runs in MAIN world for IntersectionObserver and console capture.

**Files:**
- Create: `extension/main-world.js`
- Modify: `extension/manifest.json`
- Modify: `extension/background.js`

- [ ] **Step 1: Create main-world.js**

```javascript
// extension/main-world.js
// Injected into MAIN world to intercept page-level APIs

(function () {
  'use strict'

  const events = []

  function getTimestamp() {
    return (Date.now() - (window.__webcurator_recording_start || Date.now())) / 1000
  }

  function postEvent(event) {
    window.postMessage({ type: 'webcurator-main-world-event', event }, '*')
  }

  // ─── IntersectionObserver Interception ───

  const OriginalIntersectionObserver = window.IntersectionObserver
  let observerCounter = 0

  window.IntersectionObserver = function (callback, options) {
    const observerId = `obs_${++observerCounter}`
    const wrappedCallback = (entries, observer) => {
      const entering = entries.filter((e) => e.isIntersecting)
      if (entering.length > 0) {
        postEvent({
          t: getTimestamp(),
          type: 'intersection_fire',
          observer_id: observerId,
          targets_entering: entering.length,
          target_selector: entering[0].target?.className
            ? `.${entering[0].target.className.split(' ')[0]}`
            : entering[0].target?.tagName?.toLowerCase() || 'unknown',
          root_margin: options?.rootMargin || '0px',
          threshold: Array.isArray(options?.threshold)
            ? options.threshold[0]
            : options?.threshold || 0,
        })
      }
      callback(entries, observer)
    }
    return new OriginalIntersectionObserver(wrappedCallback, options)
  }
  window.IntersectionObserver.prototype = OriginalIntersectionObserver.prototype

  // ─── Console Capture ───

  const originalWarn = console.warn
  const originalError = console.error

  console.warn = function (...args) {
    postEvent({
      t: getTimestamp(),
      type: 'console_event',
      level: 'warn',
      message: args.map(String).join(' ').slice(0, 500),
    })
    originalWarn.apply(console, args)
  }

  console.error = function (...args) {
    postEvent({
      t: getTimestamp(),
      type: 'console_event',
      level: 'error',
      message: args.map(String).join(' ').slice(0, 500),
    })
    originalError.apply(console, args)
  }

  // ─── Custom Event Listener ───

  window.addEventListener('customevent', (e) => {
    postEvent({
      t: getTimestamp(),
      type: 'console_event',
      level: 'custom',
      message: e.detail ? JSON.stringify(e.detail).slice(0, 500) : '',
    })
  })
})()
```

- [ ] **Step 2: Update manifest.json to include main-world.js**

Add to manifest.json's content_scripts array a second entry for MAIN world:
```json
{
  "matches": ["<all_urls>"],
  "js": ["main-world.js"],
  "world": "MAIN",
  "run_at": "document_start"
}
```

- [ ] **Step 3: Add message relay in background.js**

No changes needed — the main-world script posts messages via `window.postMessage`, and the content-script (ISOLATED world) listens for them via `window.addEventListener('message', ...)` and relays to the HTTP API.

- [ ] **Step 4: Commit**

```bash
git add extension/main-world.js extension/manifest.json
git commit -m "feat: add main-world injection for IntersectionObserver and console capture"
```

---

## Task 15: Chrome Extension — New Event Types in Content Script

Add animation, performance, font, DevTools, and resource event capture.

**Files:**
- Modify: `extension/content-script.js`

- [ ] **Step 1: Add clock sync — use recording_start_epoch_ms from Electron**

At the top of the content script state, add:
```javascript
recordingStartEpochMs: null, // set from Electron's startCapture response
```

Update `getTimestamp()` to use this:
```javascript
function getTimestamp() {
  return state.recordingStartEpochMs
    ? (Date.now() - state.recordingStartEpochMs) / 1000
    : state.elapsedMs / 1000
}
```

When the content script receives the `startCapture` message, store the epoch from the response.

- [ ] **Step 2: Add animation event listeners**

```javascript
// Animation start/end tracking
document.addEventListener('animationstart', (e) => {
  if (!state.isRecording) return
  const computed = getComputedStyle(e.target)
  pushEvent({
    t: getTimestamp(),
    type: 'animation_start',
    trigger: 'css_animation',
    target_selector: getSelector(e.target),
    properties: [e.animationName],
    duration_ms: parseFloat(computed.animationDuration) * 1000,
    easing: computed.animationTimingFunction,
    fill_mode: computed.animationFillMode,
  })
}, true)

document.addEventListener('animationend', (e) => {
  if (!state.isRecording) return
  pushEvent({
    t: getTimestamp(),
    type: 'animation_end',
    target_selector: getSelector(e.target),
    animation_name: e.animationName,
  })
}, true)

document.addEventListener('transitionstart', (e) => {
  if (!state.isRecording) return
  pushEvent({
    t: getTimestamp(),
    type: 'animation_start',
    trigger: 'css_transition',
    target_selector: getSelector(e.target),
    properties: [e.propertyName],
  })
}, true)

document.addEventListener('transitionend', (e) => {
  if (!state.isRecording) return
  pushEvent({
    t: getTimestamp(),
    type: 'animation_end',
    target_selector: getSelector(e.target),
    property: e.propertyName,
  })
}, true)
```

- [ ] **Step 3: Add performance monitoring**

```javascript
// FPS tracking via requestAnimationFrame
let lastFrameTime = performance.now()
let frameCount = 0
let droppedFrames = 0

function trackFps() {
  if (!state.isRecording) return
  const now = performance.now()
  frameCount++

  if (now - lastFrameTime >= 1000) {
    const fps = Math.round((frameCount * 1000) / (now - lastFrameTime))
    const expected = 60
    droppedFrames = Math.max(0, expected - fps)

    pushEvent({
      t: getTimestamp(),
      type: 'performance_marker',
      fps,
      dropped_frames: droppedFrames,
      long_task_ms: 0,
    })

    frameCount = 0
    lastFrameTime = now
  }
  requestAnimationFrame(trackFps)
}

// Long task observer
if (typeof PerformanceObserver !== 'undefined') {
  try {
    const longTaskObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        pushEvent({
          t: getTimestamp(),
          type: 'performance_marker',
          fps: -1,
          dropped_frames: 0,
          long_task_ms: Math.round(entry.duration),
          during: 'long_task',
        })
      }
    })
    longTaskObserver.observe({ entryTypes: ['longtask'] })
  } catch (e) { /* longtask not supported */ }
}
```

- [ ] **Step 4: Add font loading, resource loading, and DevTools detection**

```javascript
// Font loading
document.fonts.ready.then(() => {
  if (!state.isRecording) return
  pushEvent({
    t: getTimestamp(),
    type: 'fonts_loaded',
    font_count: document.fonts.size,
    strategy: 'font-display-detected',
  })
})

// Resource loading via PerformanceObserver
if (typeof PerformanceObserver !== 'undefined') {
  try {
    const resourceObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!state.isRecording) continue
        pushEvent({
          t: getTimestamp(),
          type: 'resource_load',
          resource_type: entry.initiatorType,
          trigger: 'browser',
          size_kb: Math.round(entry.transferSize / 1024),
          format: entry.name.split('.').pop()?.split('?')[0] || 'unknown',
          load_time_ms: Math.round(entry.duration),
        })
      }
    })
    resourceObserver.observe({ entryTypes: ['resource'] })
  } catch (e) { /* resource timing not supported */ }
}

// DevTools detection (heuristic)
let devtoolsOpen = false
setInterval(() => {
  if (!state.isRecording) return
  const widthDiff = window.outerWidth - window.innerWidth > 160
  const heightDiff = window.outerHeight - window.innerHeight > 160
  const nowOpen = widthDiff || heightDiff

  if (nowOpen !== devtoolsOpen) {
    devtoolsOpen = nowOpen
    pushEvent({
      t: getTimestamp(),
      type: devtoolsOpen ? 'devtools_opened' : 'devtools_closed',
    })
  }
}, 1000)
```

- [ ] **Step 5: Add main-world event relay**

```javascript
// Relay events from main-world.js
window.addEventListener('message', (event) => {
  if (event.data?.type === 'webcurator-main-world-event' && state.isRecording) {
    pushEvent(event.data.event)
  }
})
```

- [ ] **Step 6: Add interaction state tracking**

```javascript
// Interaction state checklist
const interactionStates = {
  pageLoaded: false,
  idleObserved: false,
  firstScroll: false,
  deepScroll: false,
  buttonHover: false,
  cardLinkHover: false,
  clickCaptured: false,
  pageTransition: false,
  bottomReached: false,
  returnToTop: false,
  idleWait: false,
}

let lastActivityTime = Date.now()
let previousScrollY = 0
let maxScrollY = 0

// Update states based on events
function updateInteractionState(eventType, detail) {
  let changed = false

  if (eventType === 'page_load' && !interactionStates.pageLoaded) {
    interactionStates.pageLoaded = true; changed = true
  }
  if (eventType === 'scroll') {
    if (!interactionStates.firstScroll) {
      interactionStates.firstScroll = true; changed = true
    }
    const scrollY = detail?.scroll_y || 0
    const maxY = detail?.scroll_max_y || document.documentElement.scrollHeight
    if (scrollY / maxY > 0.5 && !interactionStates.deepScroll) {
      interactionStates.deepScroll = true; changed = true
    }
    if (scrollY / maxY > 0.9 && !interactionStates.bottomReached) {
      interactionStates.bottomReached = true; changed = true
    }
    if (previousScrollY - scrollY > maxY * 0.5 && !interactionStates.returnToTop) {
      interactionStates.returnToTop = true; changed = true
    }
    previousScrollY = scrollY
    maxScrollY = Math.max(maxScrollY, scrollY)
    lastActivityTime = Date.now()
  }
  if (eventType === 'click') {
    interactionStates.clickCaptured = true; changed = true
    lastActivityTime = Date.now()
  }
  if (eventType === 'hover_start') {
    const tag = detail?.target_tag?.toLowerCase()
    if ((tag === 'button' || detail?.target_role === 'button') && !interactionStates.buttonHover) {
      interactionStates.buttonHover = true; changed = true
    }
    if ((tag === 'a' || tag === 'article') && !interactionStates.cardLinkHover) {
      interactionStates.cardLinkHover = true; changed = true
    }
    lastActivityTime = Date.now()
  }

  if (changed) {
    // Report to popup
    chrome.runtime.sendMessage({ target: 'popup', type: 'interaction-states', states: interactionStates })
  }
}

// Page transition detection (SPA route changes)
let lastUrl = location.href
const originalPushState = history.pushState
const originalReplaceState = history.replaceState
// Note: pushState/replaceState override only works in MAIN world.
// In ISOLATED world, detect via polling:
setInterval(() => {
  if (!state.isRecording) return
  if (location.href !== lastUrl) {
    lastUrl = location.href
    if (!interactionStates.pageTransition) {
      interactionStates.pageTransition = true
      chrome.runtime.sendMessage({ target: 'popup', type: 'interaction-states', states: interactionStates })
    }
    pushEvent({ t: getTimestamp(), type: 'page_transition', url_changed: true })
  }
}, 500)

window.addEventListener('popstate', () => {
  if (!state.isRecording) return
  if (!interactionStates.pageTransition) {
    interactionStates.pageTransition = true
    chrome.runtime.sendMessage({ target: 'popup', type: 'interaction-states', states: interactionStates })
  }
})

// Idle detection
setInterval(() => {
  if (!state.isRecording) return
  const idleDuration = Date.now() - lastActivityTime
  if (idleDuration > 5000) {
    if (window.scrollY < 100 && !interactionStates.idleObserved) {
      interactionStates.idleObserved = true
      chrome.runtime.sendMessage({ target: 'popup', type: 'interaction-states', states: interactionStates })
    }
    if (window.scrollY > 100 && !interactionStates.idleWait) {
      interactionStates.idleWait = true
      chrome.runtime.sendMessage({ target: 'popup', type: 'interaction-states', states: interactionStates })
    }
  }
}, 1000)
```

- [ ] **Step 7: Add pushEvent batching**

```javascript
const eventBatch = []
let batchTimer = null

function pushEvent(event) {
  eventBatch.push(event)

  if (!batchTimer) {
    batchTimer = setTimeout(async () => {
      const batch = eventBatch.splice(0)
      batchTimer = null

      if (batch.length > 0) {
        try {
          await fetch(`http://localhost:${API_PORT}/api/command`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command: 'pushEvents', events: batch }),
          })
        } catch (e) {
          // Events lost — acceptable for non-critical telemetry
        }
      }
    }, 500)
  }
}
```

- [ ] **Step 8: Commit**

```bash
git add extension/content-script.js
git commit -m "feat: add animation, performance, font, DevTools, resource events + interaction state tracking"
```

---

## Task 16: Extension Popup — Interaction State Checklist

**Files:**
- Modify: `extension/popup.html`
- Modify: `extension/popup.js`

- [ ] **Step 1: Add interaction state checklist HTML to popup.html**

Add after the existing capture checklist:

```html
<div id="interaction-states" class="section" style="display:none;">
  <h3>Interaction Coverage</h3>
  <div class="checklist">
    <label><input type="checkbox" disabled id="state-pageLoaded"> Page loaded</label>
    <label><input type="checkbox" disabled id="state-idleObserved"> Idle observed</label>
    <label><input type="checkbox" disabled id="state-firstScroll"> First scroll</label>
    <label><input type="checkbox" disabled id="state-deepScroll"> Deep scroll</label>
    <label><input type="checkbox" disabled id="state-buttonHover"> Button hover</label>
    <label><input type="checkbox" disabled id="state-cardLinkHover"> Card/link hover</label>
    <label><input type="checkbox" disabled id="state-clickCaptured"> Click captured</label>
    <label><input type="checkbox" disabled id="state-pageTransition"> Page transition</label>
    <label><input type="checkbox" disabled id="state-bottomReached"> Bottom reached</label>
    <label><input type="checkbox" disabled id="state-returnToTop"> Return to top</label>
    <label><input type="checkbox" disabled id="state-idleWait"> Idle wait (5s)</label>
  </div>
</div>
```

- [ ] **Step 2: Add interaction state listener to popup.js**

```javascript
// Listen for interaction state updates from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'interaction-states') {
    updateInteractionChecklist(msg.states)
  }
})

function updateInteractionChecklist(states) {
  const container = document.getElementById('interaction-states')
  if (container) container.style.display = 'block'

  for (const [key, value] of Object.entries(states)) {
    const checkbox = document.getElementById(`state-${key}`)
    if (checkbox) checkbox.checked = value
  }
}
```

Show the checklist section when recording starts, hide when stopped.

- [ ] **Step 3: Commit**

```bash
git add extension/popup.html extension/popup.js
git commit -m "feat: add interaction state checklist to extension popup"
```

---

## Task 17: Renderer UI — Pipeline Controls + Session Updates

**Files:**
- Modify: `src/renderer/App.tsx`
- Modify: `src/renderer/styles.css`

- [ ] **Step 1: Add pipeline state and controls to App.tsx**

Add state:
```typescript
const [pipelineStatus, setPipelineStatus] = useState<PipelineStatus | null>(null)
const [interactionStates, setInteractionStates] = useState<InteractionStateChecklist | null>(null)
```

Add IPC listeners:
```typescript
window.electronAPI.onPipelineStatusUpdate((status) => setPipelineStatus(status))
window.electronAPI.onInteractionStateUpdate((states) => setInteractionStates(states))
```

Add pipeline control section (visible when a session is selected and not recording):
```tsx
{state === 'idle' && selectedSession && (
  <div className="pipeline-section">
    <h3>Processing Pipeline</h3>
    {!pipelineStatus || pipelineStatus.state === 'idle' ? (
      <button onClick={() => window.electronAPI.runPipeline(selectedSession.path)}>
        Run Pipeline
      </button>
    ) : pipelineStatus.state === 'running' ? (
      <div>
        <div className="pipeline-steps">
          {[1, 2, 3, 4, 5].map((step) => (
            <div key={step} className={`pipeline-step ${pipelineStatus.stepProgress[`step${step}`]}`}>
              Step {step}: {pipelineStatus.stepProgress[`step${step}`]}
            </div>
          ))}
        </div>
        {pipelineStatus.vlmStatus && (
          <div className="vlm-progress">
            VLM: {pipelineStatus.vlmStatus.framesProcessed} / {pipelineStatus.vlmStatus.framesTotal}
          </div>
        )}
        <button onClick={() => window.electronAPI.cancelPipeline()}>Cancel</button>
      </div>
    ) : (
      <div>Pipeline: {pipelineStatus.state}</div>
    )}
  </div>
)}
```

- [ ] **Step 2: Add interaction state checklist display during recording**

```tsx
{state === 'recording' && interactionStates && (
  <div className="interaction-checklist">
    <h3>Capture Coverage</h3>
    {Object.entries(interactionStates).map(([key, value]) => (
      <div key={key} className={`checklist-item ${value ? 'done' : ''}`}>
        {value ? '✓' : '○'} {key.replace(/([A-Z])/g, ' $1').toLowerCase()}
      </div>
    ))}
  </div>
)}
```

- [ ] **Step 3: Update session info display for v2 outputs**

In the session list, update each session card to show v2 metadata (timeline windows, VLM status, catalog counts) when available.

- [ ] **Step 4: Add pipeline and checklist styles to styles.css**

```css
.pipeline-section {
  padding: 16px;
  background: var(--surface, #2E2E34);
  border-radius: 12px;
  margin: 12px 0;
}

.pipeline-steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pipeline-step {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
}

.pipeline-step.running {
  background: rgba(245, 158, 11, 0.15);
  color: #F59E0B;
}

.pipeline-step.complete {
  background: rgba(16, 185, 129, 0.15);
  color: #10B981;
}

.pipeline-step.pending {
  opacity: 0.5;
}

.pipeline-step.error {
  background: rgba(239, 68, 68, 0.15);
  color: #EF4444;
}

.vlm-progress {
  font-size: 12px;
  color: var(--text-secondary, #8E8E96);
  margin-top: 8px;
}

.interaction-checklist {
  padding: 12px 16px;
  background: var(--surface, #2E2E34);
  border-radius: 12px;
  margin: 12px 0;
}

.checklist-item {
  font-size: 13px;
  padding: 4px 0;
  color: var(--text-secondary, #8E8E96);
}

.checklist-item.done {
  color: #10B981;
}
```

- [ ] **Step 5: Verify compile and test**

Run: `npx tsc --noEmit && npm run dev`
Expected: App starts, pipeline section visible for completed sessions, interaction checklist visible during recording.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/App.tsx src/renderer/styles.css
git commit -m "feat: add pipeline controls, VLM progress, interaction state checklist to UI"
```

---

## Task 18: Remove capturekit Dependency + Final Cleanup

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Remove capturekit from dependencies**

```bash
npm uninstall capturekit
```

- [ ] **Step 2: Verify no remaining references to capturekit**

```bash
grep -r "capturekit" src/ extension/
```
Expected: No results. If any, remove the references.

- [ ] **Step 3: Full build test**

Run: `npm run build`
Expected: Build completes without errors.

- [ ] **Step 4: Manual smoke test**

Run: `npm run dev`
Test:
1. App starts without crash
2. Click Start Recording → screencapture + sox start
3. Browse a page briefly
4. Click Stop → recording stops, MKV assembled
5. Click Run Pipeline → pipeline starts (will likely fail at VLM step without mlx_vlm installed, but steps 1-2 should work)

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: remove capturekit dependency, final cleanup"
```

---

## Summary

| Task | Description | Creates | Modifies |
|------|-------------|---------|----------|
| 1 | Shared types module | `types.ts` | — |
| 2 | Delete obsolete modules | — | `index.ts`, `nativeMessaging.ts`, `preload.ts` |
| 3 | FileManager v2 dirs | — | `fileManager.ts` |
| 4 | ScreenRecorder MKV | — | `screenRecorder.ts` |
| 5 | FrameExtractor events | — | `frameExtractor.ts` |
| 6 | Audio + Transcriber paths | — | `audioManager.ts`, `narrationTranscriber.ts` |
| 7 | VLM prompts | `vlmPrompts.ts` | — |
| 8 | VLM analyzer | `vlmAnalyzer.ts` | — |
| 9 | Timeline assembler | `timelineAssembler.ts` | — |
| 10 | Alignment engine | `alignmentEngine.ts` | — |
| 11 | Catalog compiler | `catalogCompiler.ts` | — |
| 12 | Pipeline runner | `pipelineRunner.ts` | — |
| 13 | Main process wiring | — | `index.ts`, `preload.ts`, `nativeMessaging.ts` |
| 14 | Extension main world | `main-world.js` | `manifest.json` |
| 15 | Extension new events | — | `content-script.js` |
| 16 | Extension popup checklist | — | `popup.html`, `popup.js` |
| 17 | Renderer UI | — | `App.tsx`, `styles.css` |
| 18 | Cleanup | — | `package.json` |
