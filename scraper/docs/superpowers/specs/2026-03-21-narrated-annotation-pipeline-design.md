# Narrated Annotation Pipeline — Design Spec

## Overview

Add a narration layer to the existing Web Curator recording pipeline. Users narrate what they see while browsing ("this is a hover effect", "parallax scroll transition") and the system captures audio time-synced with frames and cursor position. Post-recording, Whisper transcribes the audio, an aligner maps narration segments to frame groups and DOM elements, and a categorization model annotates and classifies each segment — or asks clarifying questions when ambiguous.

## Architecture

The recording flow is owned by the **HTTP bridge** (Chrome extension → NativeMessagingHost on port 8765). This is the existing entry point — the extension calls `start_recording`/`stop_recording` which creates the session at `{sessionPath}/{domain}/`. All new audio and narration data uses the same `sitePath` (`{sessionPath}/{domain}`) as existing data.

```
Recording Phase:
  Chrome Extension
    ├── Existing: interaction tracking, DOM mutations, style changes
    ├── NEW: AudioRecorder (MediaRecorder API, 30s chunks via HTTP bridge)
    └── NEW: CursorTargetTracker (elementFromPoint every 200ms)
       ↓ HTTP POST /api/audio-chunk, /api/audio-complete
  Electron Main Process (NativeMessagingHost, port 8765)
    ├── Existing: ScreenRecorder (frames at 10fps)
    └── NEW: AudioManager (receives chunks, writes to {sitePath}/audio/, tracks status)

Post-Processing Phase (sequential, in NativeMessagingHost.compileAnnotations):
  1. Audio concatenation (ffmpeg concat chunks → narration.webm)
  2. Whisper transcription (mlx-whisper large-v3, word timestamps)
  3. Narration alignment (map segments → frame groups + DOM elements)
  4. Categorization & annotation (LLM classifies, or asks clarifying questions)
  5. Annotation compilation (existing, extended with narration data)
```

## Section 1: Audio Capture (Chrome Extension)

### AudioRecorder in content-script.js

- On `startCapture`: request `navigator.mediaDevices.getUserMedia({ audio: true, video: false })` with constraints `{ sampleRate: 16000, channelCount: 1 }`
- **Codec check:** Before creating MediaRecorder, check `MediaRecorder.isTypeSupported('audio/webm;codecs=opus')`. If false, fall back to `'audio/webm'` without codec specification. Store the actual mimeType used.
- Feed stream into `MediaRecorder` with `timeslice: 30000` (30-second chunks)
- `ondataavailable`: POST each chunk as binary to `http://localhost:8765/api/audio-chunk` with headers `X-Chunk-Index` (sequential int) and `X-Chunk-Timestamp` (Date.now())
- **Retry on failure:** If POST fails (network error, non-200 response), retry once after 500ms. If retry fails, buffer the chunk in memory and attempt to send it with the next chunk (piggyback). Log dropped chunks to `state.droppedAudioChunks[]`.
- `onstop`: send final chunk + POST `http://localhost:8765/api/audio-complete` with JSON metadata `{ totalChunks, droppedChunks, duration, sampleRate, mimeType }`
- If `getUserMedia` throws (permission denied): set `state.micStatus = 'denied'`, continue recording without audio. No error shown — recording proceeds normally.
- `state.micStatus`: `'inactive' | 'requesting' | 'active' | 'denied' | 'error'`
- Mic status included in `getInteractionCount` response so popup/Electron can display it

### CursorTargetTracker in content-script.js

- On recording start, begin interval at **200ms** (not 100ms — reduces jank, and the 500ms same-element dedup makes 100ms redundant for dwell tracking)
- Track last `mousemove` event coordinates (`state.cursorX`, `state.cursorY`) via a passive mousemove listener
- Each tick: `document.elementFromPoint(state.cursorX, state.cursorY)`
- **Lightweight capture:** Only call `getBoundingClientRect()` and capture full element metadata when the element *changes* (different selector than previous). For same-element ticks, just log `{ timestamp, elapsed_ms, estimated_frame, same: true }` to track dwell time without style computation cost.
- Log to `state.cursorTargets[]`:
  ```json
  {
    "timestamp": 1234567890,
    "elapsed_ms": 5200,
    "estimated_frame": 52,
    "cursor": { "x": 450, "y": 320 },
    "element": {
      "selector": "nav > ul > li.menu-item:nth-child(2)",
      "tag": "li",
      "classes": ["menu-item", "active"],
      "text": "Products",
      "bbox": { "x_pct": 35, "y_pct": 2, "w_pct": 8, "h_pct": 4 },
      "has_transitions": true,
      "computed_transition": "color 0.3s ease, background-color 0.3s ease"
    }
  }
  ```
- Deduplicate: only log full element data when element changes (different selector than previous) or every 500ms if same element (to track dwell time)
- **Obstruction detection:** If the same selector appears for >80% of all entries at the end of recording, mark `state.cursorTrackingObstructed = true`. This signals the aligner to rely on semantic matching (Strategy C) instead of anchor points.
- **Size management:** Cap `cursorTargets` at 5000 entries. At 200ms interval, that's ~16 minutes of recording. For longer sessions, start dropping every other same-element entry (keep change entries always).
- On `stopCapture`: include `cursorTargets` in the chunked data retrieval (`getStopData` action, new chunk type `'cursorTargets'`). Since cursor target data can be large, the extension splits it into sub-chunks of 1000 entries each, retrievable via `getStopData` with `{ chunk: 'cursorTargets', page: 0|1|2|... }`.

## Section 2: Audio Storage & Status (Electron Main Process)

### AudioManager class (`src/main/audioManager.ts`)

- Constructor: no args
- `startSession(sitePath: string)`: creates `{sitePath}/audio/` dir, resets state. Note: `sitePath` is the domain-qualified path (e.g., `{sessionPath}/example.com/`), matching the existing convention in `NativeMessagingHost`.
- `handleChunk(chunkData: Buffer, index: number, timestamp: number)`: writes `chunk-{index padded to 3}.webm`, appends to internal `chunkTimestamps[]` array
- `handleComplete(metadata: { totalChunks, droppedChunks, duration, sampleRate, mimeType })`: writes `audio-metadata.json`, writes `audio-timestamps.json` from accumulated `chunkTimestamps[]`
- **Chunk ordering:** On `handleComplete`, before concatenation, sort chunks by index. Detect gaps (missing indices between 1 and totalChunks). If gaps exist, log warning and note gap positions in `audio-metadata.json` under `gaps: [3, 7]`. Proceed with concatenation of available chunks — Whisper handles discontinuities better than no audio at all.
- `concatenateChunks()`: builds `list.txt` sorted by chunk index, runs `ffmpeg -f concat -safe 0 -i list.txt -c copy narration.webm`. Returns success/failure.
- `getStatus()`: returns `{ isAudioActive, chunkCount, lastChunkTime, totalDuration }`
- `reset()`: clears state

### Wiring into NativeMessagingHost

`AudioManager` is passed as a third constructor parameter to `NativeMessagingHost`:
```typescript
constructor(fileManager: FileManager, screenRecorder: ScreenRecorder, audioManager: AudioManager)
```
In `handleStartRecording`, call `this.audioManager.startSession(sitePath)`.

### HTTP endpoints on NativeMessagingHost (port 8765)

New routes added to the request handler alongside existing `POST /api/command`:

- `POST /api/audio-chunk`: receives **binary body** (Buffer, not string — must collect chunks as Buffer, not string concatenation), headers `X-Chunk-Index` and `X-Chunk-Timestamp`, delegates to `AudioManager.handleChunk()`
- `POST /api/audio-complete`: receives JSON body, delegates to `AudioManager.handleComplete()` then `AudioManager.concatenateChunks()`

**CORS update:** Add custom headers to allowed headers:
```typescript
res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Chunk-Index, X-Chunk-Timestamp');
```

**Binary body parsing:** The `/api/audio-chunk` endpoint collects request data as Buffer:
```typescript
const chunks: Buffer[] = [];
req.on('data', (chunk: Buffer) => chunks.push(chunk));
req.on('end', () => {
  const body = Buffer.concat(chunks);
  // ... handle
});
```

### IPC additions

- `get-recording-status` extended: returns `{ isRecording, sessionPath, audioStatus: { isActive, chunkCount } }`
- New event: `audio-chunk-received` sent to renderer (for mic indicator)
- New IPC: `get-narration-status` → `{ transcription: status, alignment: status, annotation: status }`

### Renderer: mic indicator

- Small dot next to frame counter: green when `audioStatus.isActive`, gray otherwise
- Pulses on each `audio-chunk-received` event
- No other UI for audio during recording

### ffmpeg availability

On app startup (in `initializeManagers`), check for ffmpeg: `which ffmpeg`. If missing, log a warning. Audio pipeline steps that need ffmpeg will skip gracefully with logged errors rather than crashing.

### Session output structure

```
{sitePath}/                         (e.g., {sessionPath}/example.com/)
├── frames/                         (existing)
├── audio/
│   ├── chunk-001.webm
│   ├── chunk-002.webm
│   ├── narration.webm              (concatenated)
│   ├── audio-timestamps.json
│   └── audio-metadata.json
├── narration/
│   ├── transcript.json             (Whisper output)
│   ├── cursor-targets.json         (element-under-cursor log from extension)
│   ├── narration-segments.json     (aligned segments)
│   └── clarifications.json         (model questions)
├── interactions/                   (existing)
├── effects/                        (existing)
├── code/                           (existing)
├── captions/                       (existing)
├── metadata.json                   (existing)
└── dataset.json                    (existing, extended)
```

## Section 3: Whisper Transcription (Post-Processing)

### NarrationTranscriber class (`src/main/narrationTranscriber.ts`)

- `transcribe(sitePath: string)`: main entry point
- Checks for `{sitePath}/audio/narration.webm` — if missing, returns `'skipped'`
- Preferred: `mlx_whisper` (Apple Silicon native, fast)
  - Command: `mlx_whisper --model mlx-community/whisper-large-v3-mlx --language en --output-format json --word_timestamps True --output-dir {sitePath}/narration/ {sitePath}/audio/narration.webm`
- Fallback: `whisper-cpp`
  - Convert first: `ffmpeg -i narration.webm -ar 16000 -ac 1 narration.wav`
  - Command: `whisper-cpp -m /path/to/ggml-large-v3.bin -f narration.wav --output-json --print-timestamps -of transcript`
- Detection: try `which mlx_whisper` first, then `which whisper-cpp`. If neither found, return `'failed'` with error message.
- Output: writes `{sitePath}/narration/transcript.json`

### Whisper output post-processing

After Whisper completes, run a filtering step:
- **Hallucination filter:** Remove segments where average word probability < 0.4 (Whisper's hallucination on silence produces fluent but low-probability text)
- **Noise filter:** Remove segments that are just filler words ("um", "uh", "hmm") with no substantive content
- **Dedup filter:** Remove consecutive duplicate segments (Whisper sometimes repeats itself)
- Write filtered output as `transcript.json`, keep raw output as `transcript-raw.json`

### Job status tracking

- Status enum: `'idle' | 'running' | 'complete' | 'failed' | 'skipped'`
- Exposed via IPC `get-narration-status` → includes `{ transcription: { status, error? } }`
- Renderer event: `narration-status-update` with status changes
- Runs as spawned child process, non-blocking

### transcript.json format (normalized from Whisper output)

```json
{
  "model": "whisper-large-v3",
  "language": "en",
  "duration_s": 125.4,
  "segments": [
    {
      "id": 0,
      "start": 12.4,
      "end": 15.1,
      "text": "this is a hover effect on the navigation",
      "words": [
        { "word": "this", "start": 12.4, "end": 12.6, "probability": 0.98 },
        { "word": "is", "start": 12.6, "end": 12.8, "probability": 0.99 }
      ]
    }
  ],
  "filtered_count": 3
}
```

## Section 4: Narration Alignment & Frame Grouping

### NarrationAligner class (`src/main/narrationAligner.ts`)

- `align(sitePath: string)`: main entry point
- Loads: `transcript.json`, `frame-timestamps.json`, `cursor-targets.json`, interaction events from `interactions/`

### Step 1: Frame group mapping

- For each Whisper segment `{ start, end }` (in seconds):
  - Convert to recording elapsed ms: `startMs = start * 1000`, `endMs = end * 1000`
  - **Use actual timestamp lookup, not arithmetic.** Load `frame-timestamps.json` (which stores `{ frame: N, timestamp: epochMs }`). Load `recordingStartTime` from `metadata.json`. For each frame, compute `elapsed = frame.timestamp - recordingStartTime`. Find all frames where `elapsed` falls in `[startMs, endMs]`.
  - Frame numbers are **1-based** (frame 1 is the first captured frame at ~100ms elapsed). The aligner must not assume `frame = elapsed / 100`.
- Output: `frame_range: { start: N, end: M }` where N and M are actual frame numbers from `frame-timestamps.json`

### Step 2: Anchor-point detection (Strategy B)

- Within each segment's time window, scan `cursor-targets.json`
- Identify micro-pauses: consecutive entries (200ms+) where `selector` is unchanged
- Rank elements by total dwell time within the segment
- Primary target: element with longest dwell (if dwell > 200ms)
- Secondary targets: other elements touched, ordered by dwell time
- If no clear pause (cursor always moving): all elements get equal low confidence
- **If `cursorTrackingObstructed` flag is set:** skip anchor detection entirely, set confidence to 0.1 for all segments, rely on semantic matching in Step 3

### Step 3: Concurrent event collection (feeds Strategy C)

- From interaction events, DOM mutations, style changes, visibility events:
  - Filter to those within the segment's time window (using elapsed_ms)
  - Attach to the segment as `concurrent_events`
- These feed into the categorization model for semantic matching

### Confidence scoring

- Base confidence from anchor detection:
  - Single element with >50% dwell time in segment → 0.9+
  - One dominant element (>30% dwell) + few secondary → 0.7–0.9
  - Many elements, no clear dominant → 0.3–0.5
  - No cursor data for time window → 0.1
- Boosted by: concurrent style changes matching the primary target's selector (+0.05 per matching change, max +0.1)
- Reduced by: long segment duration (>10s → -0.1), many elements crossed (>5 → -0.15)
- Clamped to [0.0, 1.0]

### Output: `narration-segments.json`

```json
[
  {
    "segment_id": 1,
    "text": "this is a hover effect on the navigation",
    "time_range": { "start_ms": 12400, "end_ms": 15100 },
    "frame_range": { "start": 124, "end": 151 },
    "frame_count": 28,
    "primary_target": {
      "selector": "nav > ul > li.menu-item:nth-child(2)",
      "tag": "li",
      "classes": ["menu-item"],
      "bbox": { "x_pct": 35, "y_pct": 2, "w_pct": 8, "h_pct": 4 },
      "dwell_ms": 1800,
      "has_transitions": true,
      "computed_transition": "color 0.3s ease"
    },
    "secondary_targets": [],
    "concurrent_events": {
      "style_changes": [],
      "dom_mutations": [],
      "visibility_events": []
    },
    "confidence": 0.92
  }
]
```

## Section 5: Categorization, Annotation & Clarification

### NarrationAnnotator class (`src/main/narrationAnnotator.ts`)

- `annotate(sitePath: string)`: main entry point
- Loads `narration-segments.json`
- Processes segments **sequentially** (simpler, avoids LLM process contention). For 20 segments at ~5s each, total is ~100s — acceptable for post-processing.
- **Crash recovery:** If LLM process crashes on a segment, log the error, mark that segment as `{ type: "error", segment_id: N, error: "..." }`, continue with next segment. Don't abort the entire batch.

### LLM infrastructure

- Uses `llama-cpp` CLI (same pattern as existing captionGenerator)
- Model: Llama 3 70B Q4 or Qwen 72B Q4 (~40GB, fits in 94GB)
- Text-only task — no vision model needed (structured DOM/style data is sufficient)
- Falls back to smaller model (Llama 3 8B) if large model not available
- Model path configurable via settings (same pattern as existing `captionGenerator.modelPath`)

### System prompt

```
You are a UI interaction annotator for web design training datasets.

You receive narration segments from a human who was browsing a website and describing what they see. Each segment includes:
1. The transcribed narration text
2. The DOM element(s) the cursor was pointing at (with CSS selectors, classes, bounding boxes)
3. CSS style changes and DOM mutations that occurred during the narration
4. Confidence score of cursor-to-element alignment

Your tasks:
1. CATEGORIZE the interaction into one of: hover-effect, scroll-transition, menu-reveal, parallax, loading-animation, micro-interaction, layout-shift, page-transition, sticky-element, modal-popup, accordion, tab-switch, carousel, tooltip, form-interaction, video-embed, custom-cursor, background-effect, text-animation, svg-animation, other
2. IDENTIFY the specific CSS/JS technique: css-transition, css-animation, gsap-scrolltrigger, aos-reveal, intersection-observer, css-sticky, transform-3d, clip-path, backdrop-filter, etc.
3. WRITE a structured annotation linking the narration to the visual effect

IMPORTANT: If the narration is ambiguous — you cannot confidently determine which element or effect the human is describing — output a clarification question instead. This happens when:
- The confidence score is below 0.5
- Multiple candidate elements could match the description
- The narration is vague ("this is nice") without clear technical reference
- The cursor was moving across unrelated elements during the narration

For clarifications, suggest the most likely candidates so the human can pick.
```

### Per-segment prompt

```
Segment #{id}:
Narration: "{text}"
Confidence: {confidence}

Primary target:
  Selector: {selector}
  Tag: {tag}, Classes: {classes}
  Has transitions: {has_transitions}
  Computed transition: {computed_transition}

Secondary targets: [{...}]

Concurrent events during narration:
  Style changes: [{property}: {from} → {to} on {selector}]
  DOM mutations: [{type} on {selector}]
  Visibility: [{type} on {selector}]

Output valid JSON:
```

### Output handling

**Annotation result:**
```json
{
  "type": "annotation",
  "segment_id": 1,
  "category": "hover-effect",
  "subcategory": "css-transition",
  "technique": "color transition on :hover pseudo-class",
  "description": "Navigation menu item changes color on hover using a 0.3s ease CSS transition",
  "css_properties": ["color", "transition"],
  "confidence": 0.95
}
```

**Clarification result:**
```json
{
  "type": "clarification",
  "segment_id": 3,
  "question": "You said 'this transition is nice' while the cursor moved between a fade-in hero section and a sliding navigation menu. Which element were you describing?",
  "candidates": [
    { "selector": ".hero-section", "description": "Hero section with opacity fade-in on scroll" },
    { "selector": "nav.main-nav", "description": "Navigation with slide-down reveal animation" }
  ]
}
```

### Clarification display in Electron

- `clarifications.json` loaded by renderer on session detail view
- Each clarification renders as a list item:
  - Narration text (quoted)
  - Frame range (thumbnail preview of first frame in range)
  - Model's question
  - Candidate elements as selectable options
  - Text input for free-form answer
- **Re-annotation flow:** Answering a clarification calls IPC `submit-clarification-answer` which: (1) re-runs `NarrationAnnotator` for just that segment with the user's answer appended to the prompt, (2) updates `narration-segments.json` in place, (3) re-runs `AnnotationCompiler.compile()` to regenerate `dataset.json`. A mutex prevents concurrent re-annotations — if user answers multiple clarifications rapidly, they queue.
- IPC: `get-clarifications`, `submit-clarification-answer`

### Dataset integration

Annotated segments merge into existing `dataset.json` and `training-pairs.jsonl`:

```json
{
  "image": "frames/00124.png",
  "prompt": "Website: example.com. Scroll: 45%. Hovering nav > ul > li.menu-item",
  "narration": {
    "text": "this is a hover effect on the navigation",
    "category": "hover-effect",
    "subcategory": "css-transition",
    "technique": "color transition on :hover",
    "target_selector": "nav > ul > li.menu-item",
    "frame_group": { "start": 124, "end": 151 },
    "confidence": 0.95
  },
  "prev_frame": "frames/00123.png",
  "next_frame": "frames/00125.png",
  "events": { "..." : "..." }
}
```

All frames in a narration group share the same `narration` object — they are annotated as a group.

## New Files

| File | Purpose |
|------|---------|
| `src/main/audioManager.ts` | Receive/store audio chunks, concatenate, track status |
| `src/main/narrationTranscriber.ts` | Whisper transcription (mlx-whisper or whisper.cpp) with hallucination filtering |
| `src/main/narrationAligner.ts` | Map segments → frame groups + DOM elements via anchor detection + confidence scoring |
| `src/main/narrationAnnotator.ts` | LLM categorization + clarification generation, sequential with crash recovery |

## Modified Files

| File | Changes |
|------|---------|
| `extension/content-script.js` | Add AudioRecorder, CursorTargetTracker (200ms), micStatus, codec check, retry logic, obstruction detection |
| `src/main/nativeMessaging.ts` | Add `/api/audio-chunk` (binary body), `/api/audio-complete` endpoints, CORS headers, AudioManager constructor param |
| `src/main/index.ts` | Initialize AudioManager, pass to NativeMessagingHost, add narration IPC handlers, ffmpeg check |
| `src/main/preload.ts` | Expose audio/transcription/narration status + clarification APIs |
| `src/main/annotationCompiler.ts` | Load narration-segments.json, merge narration annotations into dataset output |

## Pipeline Order

Recording is orchestrated by `NativeMessagingHost` (HTTP bridge), not the Electron IPC flow in `index.ts`:

```
Extension calls POST /api/command { type: 'start_recording' } →
  NativeMessagingHost.handleStartRecording():
    FileManager.createSession()           → sessionPath
    sitePath = {sessionPath}/{domain}
    AudioManager.startSession(sitePath)   → audio/ dir created
    ScreenRecorder.start()                → frames at 10fps
    Response to extension                 → extension starts interaction tracking + audio + cursor

Extension calls POST /api/command { type: 'stop_recording' } →
  NativeMessagingHost.handleStopRecording():
    ScreenRecorder.stop()                 → frames saved
    Save interaction data                 → (existing)
    Save cursor-targets.json              → {sitePath}/narration/cursor-targets.json

  NativeMessagingHost.compileAnnotations(sitePath) (async, background):
    1. AudioManager.concatenateChunks()     → narration.webm (sort by index, detect gaps)
    2. NarrationTranscriber.transcribe()    → transcript.json (+ hallucination filter)
    3. NarrationAligner.align()             → narration-segments.json
    4. NarrationAnnotator.annotate()        → annotations + clarifications.json
    5. AnnotationCompiler.compile()         → dataset.json (extended with narration)
```

Audio chunks arrive independently via `POST /api/audio-chunk` during recording — they don't go through the command router. `POST /api/audio-complete` arrives after `stop_recording`.
