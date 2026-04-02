# Narrated Annotation Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add voice narration capture synced with screen recording, Whisper transcription, frame-group alignment, and LLM-powered categorization with clarification questions for ambiguous segments.

**Architecture:** Chrome extension captures mic audio in 30s chunks via MediaRecorder API, posts binary chunks to Electron's HTTP bridge. Post-recording pipeline: ffmpeg concatenation → Whisper transcription → anchor-point alignment to frame groups → LLM annotation with clarification generation. All narration data lives under `{sitePath}/audio/` and `{sitePath}/narration/`.

**Tech Stack:** Chrome MediaRecorder API, Node.js HTTP (binary), ffmpeg, mlx-whisper/whisper.cpp, llama-cpp, Electron IPC

**Spec:** `docs/superpowers/specs/2026-03-21-narrated-annotation-pipeline-design.md`

---

## File Map

### New Files
| File | Responsibility |
|------|---------------|
| `src/main/audioManager.ts` | Receive audio chunks over HTTP, write to disk, concatenate via ffmpeg, track status |
| `src/main/narrationTranscriber.ts` | Run Whisper CLI, normalize output, filter hallucinations |
| `src/main/narrationAligner.ts` | Map transcript segments to frame groups + DOM elements via anchor detection + confidence scoring |
| `src/main/narrationAnnotator.ts` | Send segments to local LLM for categorization, generate clarification questions |

### Modified Files
| File | What Changes |
|------|-------------|
| `extension/content-script.js` | Add AudioRecorder (MediaRecorder + chunk POST), CursorTargetTracker (elementFromPoint @ 200ms), micStatus state, paginated cursorTargets retrieval |
| `src/main/nativeMessaging.ts` | Add AudioManager constructor param, `/api/audio-chunk` (binary), `/api/audio-complete` routes, CORS headers, wire narration pipeline into `compileAnnotations` |
| `src/main/index.ts` | Initialize AudioManager, pass to NativeMessagingHost, add narration IPC handlers, ffmpeg check |
| `src/main/preload.ts` | Expose `getNarrationStatus`, `getClarifications`, `submitClarificationAnswer`, `onAudioChunkReceived`, `onNarrationStatusUpdate` |
| `src/main/annotationCompiler.ts` | Load `narration-segments.json`, merge narration annotations into training pairs |

---

## Task 1: AudioManager — receive and store audio chunks

**Files:**
- Create: `src/main/audioManager.ts`

- [ ] **Step 1: Create AudioManager class with session management**

```typescript
// src/main/audioManager.ts
import { existsSync, mkdirSync, writeFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { spawn } from 'child_process';
import log from 'electron-log';

export class AudioManager {
  private sitePath: string | null = null;
  private audioDir: string | null = null;
  private chunkTimestamps: { chunk: number; startTime: number; endTime: number }[] = [];
  private chunkCount = 0;
  private isAudioActive = false;
  private lastChunkTime = 0;
  private totalDuration = 0;

  // No onChunkReceived callback — notification is handled by NativeMessagingHost
  // to avoid duplicate events

  startSession(sitePath: string): void {
    this.sitePath = sitePath;
    this.audioDir = join(sitePath, 'audio');
    if (!existsSync(this.audioDir)) {
      mkdirSync(this.audioDir, { recursive: true });
    }
    this.chunkTimestamps = [];
    this.chunkCount = 0;
    this.isAudioActive = false;
    this.lastChunkTime = 0;
    this.totalDuration = 0;
    log.info('AudioManager session started:', this.audioDir);
  }

  handleChunk(chunkData: Buffer, index: number, timestamp: number): void {
    if (!this.audioDir) {
      log.warn('AudioManager: no active session, ignoring chunk');
      return;
    }

    const filename = `chunk-${String(index).padStart(3, '0')}.webm`;
    writeFileSync(join(this.audioDir, filename), chunkData);

    this.chunkTimestamps.push({
      chunk: index,
      startTime: timestamp,
      endTime: Date.now()
    });

    this.chunkCount = Math.max(this.chunkCount, index);
    this.lastChunkTime = Date.now();
    this.isAudioActive = true;

    log.info(`Audio chunk ${index} saved (${chunkData.length} bytes)`);
  }

  handleComplete(metadata: {
    totalChunks: number;
    droppedChunks: number[];
    duration: number;
    sampleRate: number;
    mimeType: string;
  }): void {
    if (!this.audioDir) return;

    // Detect gaps
    const receivedIndices = this.chunkTimestamps.map(c => c.chunk).sort((a, b) => a - b);
    const gaps: number[] = [];
    for (let i = 1; i <= metadata.totalChunks; i++) {
      if (!receivedIndices.includes(i)) gaps.push(i);
    }

    if (gaps.length > 0) {
      log.warn('Audio chunks missing:', gaps);
    }

    this.totalDuration = metadata.duration || 0;

    const audioMetadata = {
      ...metadata,
      gaps,
      receivedChunks: receivedIndices.length,
      timestamps: this.chunkTimestamps
    };

    writeFileSync(
      join(this.audioDir, 'audio-metadata.json'),
      JSON.stringify(audioMetadata, null, 2)
    );
    writeFileSync(
      join(this.audioDir, 'audio-timestamps.json'),
      JSON.stringify(this.chunkTimestamps, null, 2)
    );

    log.info(`Audio complete: ${receivedIndices.length}/${metadata.totalChunks} chunks, ${gaps.length} gaps`);
  }

  async concatenateChunks(): Promise<boolean> {
    if (!this.audioDir) return false;

    const chunkFiles = readdirSync(this.audioDir)
      .filter(f => f.startsWith('chunk-') && f.endsWith('.webm'))
      .sort();

    if (chunkFiles.length === 0) {
      log.info('No audio chunks to concatenate');
      return false;
    }

    // Build concat file list sorted by filename (which is by index)
    const listContent = chunkFiles
      .map(f => `file '${join(this.audioDir!, f)}'`)
      .join('\n');
    const listPath = join(this.audioDir, 'concat-list.txt');
    writeFileSync(listPath, listContent);

    const outputPath = join(this.audioDir, 'narration.webm');

    return new Promise((resolve) => {
      const proc = spawn('ffmpeg', [
        '-f', 'concat', '-safe', '0',
        '-i', listPath,
        '-c', 'copy',
        outputPath, '-y'
      ]);

      let stderr = '';
      proc.stderr.on('data', (data) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        if (code === 0) {
          log.info('Audio concatenated:', outputPath);
          resolve(true);
        } else {
          log.error('ffmpeg concat failed:', stderr);
          resolve(false);
        }
      });

      proc.on('error', (err) => {
        log.error('ffmpeg not found or failed:', err.message);
        resolve(false);
      });
    });
  }

  getStatus(): { isAudioActive: boolean; chunkCount: number; lastChunkTime: number; totalDuration: number } {
    return {
      isAudioActive: this.isAudioActive,
      chunkCount: this.chunkCount,
      lastChunkTime: this.lastChunkTime,
      totalDuration: this.totalDuration
    };
  }

  getSitePath(): string | null {
    return this.sitePath;
  }

  reset(): void {
    this.sitePath = null;
    this.audioDir = null;
    this.chunkTimestamps = [];
    this.chunkCount = 0;
    this.isAudioActive = false;
    this.lastChunkTime = 0;
    this.totalDuration = 0;
  }
}
```

- [ ] **Step 2: Verify file compiles**

Run: `cd /Users/parandykt/Apps/website-scraper && npx tsc --noEmit src/main/audioManager.ts`
Expected: No errors (or only import-related which is fine for standalone check)

- [ ] **Step 3: Commit**

```bash
git add src/main/audioManager.ts
git commit -m "feat: add AudioManager for receiving and storing audio chunks"
```

---

## Task 2: Wire AudioManager into NativeMessagingHost

**Files:**
- Modify: `src/main/nativeMessaging.ts`

- [ ] **Step 1: Add AudioManager import and constructor parameter**

In `src/main/nativeMessaging.ts`, add import and update constructor:

```typescript
// Line 6, add import:
import { AudioManager } from './audioManager';

// Line 20-33, update class fields and constructor:
export class NativeMessagingHost {
  private server: Server | null = null;
  private port = 8765;
  private fileManager: FileManager;
  private screenRecorder: ScreenRecorder;
  private audioManager: AudioManager;
  private onFrameExtracted: ((count: number) => void) | null = null;
  private onCaptionsGenerated: ((count: number) => void) | null = null;
  private onProcessingComplete: ((sessionPath: string) => void) | null = null;
  private onAudioChunkReceived: (() => void) | null = null;
  private onNarrationStatusUpdate: ((status: any) => void) | null = null;
  private currentSession: RecordingSession | null = null;

  constructor(fileManager: FileManager, screenRecorder: ScreenRecorder, audioManager: AudioManager) {
    this.fileManager = fileManager;
    this.screenRecorder = screenRecorder;
    this.audioManager = audioManager;
  }
```

- [ ] **Step 2: Add setNarrationCallbacks method**

After the existing `setCallbacks` method (line 35-43), add:

```typescript
  setNarrationCallbacks(
    onAudioChunkReceived: () => void,
    onNarrationStatusUpdate: (status: any) => void
  ) {
    this.onAudioChunkReceived = onAudioChunkReceived;
    this.onNarrationStatusUpdate = onNarrationStatusUpdate;
  }
```

- [ ] **Step 3: Update CORS headers and add audio routes**

In the `start()` method, update the CORS header (line 49):

```typescript
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Chunk-Index, X-Chunk-Timestamp');
```

Then replace the else block at line 96-99 with route handling for audio endpoints:

```typescript
      } else if (req.method === 'POST' && req.url === '/api/audio-chunk') {
        // Binary body — collect as Buffer, not string
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks);
            const index = parseInt(req.headers['x-chunk-index'] as string || '0', 10);
            const timestamp = parseInt(req.headers['x-chunk-timestamp'] as string || '0', 10);

            this.audioManager.handleChunk(body, index, timestamp);
            this.onAudioChunkReceived?.();

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'chunk_received', index }));
          } catch (error) {
            log.error('Error handling audio chunk:', error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'error', message: (error as Error).message }));
          }
        });
      } else if (req.method === 'POST' && req.url === '/api/audio-complete') {
        let body = '';
        req.on('data', (chunk: string) => body += chunk);
        req.on('end', async () => {
          try {
            const metadata = JSON.parse(body);
            log.info('Audio complete:', metadata);
            this.audioManager.handleComplete(metadata);

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'audio_complete' }));
          } catch (error) {
            log.error('Error handling audio complete:', error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'error', message: (error as Error).message }));
          }
        });
      } else {
        res.writeHead(404);
        res.end('Not Found');
      }
```

- [ ] **Step 4: Call audioManager.startSession in handleStartRecording**

In `handleStartRecording` (after line 161 where sitePath dir is created), add:

```typescript
      // Initialize audio session
      this.audioManager.startSession(sitePath);
```

- [ ] **Step 5: Add cursorTargets saving in handleStopRecording**

The cursor targets flow from the extension via the existing chunked data retrieval pattern: the popup/background script calls `getStopData` with `chunk: 'cursorTargets'` (paginated), assembles all pages, and includes the full array in the `stop_recording` POST body.

In `handleStopRecording`, add `cursorTargets` to the data type (line 259-270): add `cursorTargets?: any[];` to the type. Then after saving causal chains (line 330), add:

```typescript
      // Save cursor targets for narration alignment
      if (data.cursorTargets?.length) {
        const narrationPath = join(sitePath, 'narration');
        if (!existsSync(narrationPath)) mkdirSync(narrationPath, { recursive: true });
        writeFileSync(join(narrationPath, 'cursor-targets.json'), JSON.stringify(data.cursorTargets, null, 2));
        log.info('Saved', data.cursorTargets.length, 'cursor targets');
      }
```

**Note:** The popup.js/background.js must be updated to fetch all `cursorTargets` pages after `stopCapture` and include them in the `stop_recording` command body, following the same pattern used for interactions/domMutations/etc. The paginated retrieval in content-script.js (Task 5, Step 5) supports this.

- [ ] **Step 6: Update compileAnnotations to run narration pipeline**

Replace the `compileAnnotations` method (line 385-395) with:

```typescript
  private async compileAnnotations(sitePath: string, frameCount: number): Promise<void> {
    try {
      // Step 1: Concatenate audio chunks
      this.onNarrationStatusUpdate?.({ step: 'audio-concat', status: 'running' });
      const audioReady = await this.audioManager.concatenateChunks();

      if (audioReady) {
        // Step 2: Transcribe with Whisper
        this.onNarrationStatusUpdate?.({ step: 'transcription', status: 'running' });
        const { NarrationTranscriber } = await import('./narrationTranscriber');
        const transcriber = new NarrationTranscriber();
        const transcribeResult = await transcriber.transcribe(sitePath);
        this.onNarrationStatusUpdate?.({ step: 'transcription', status: transcribeResult });

        if (transcribeResult === 'complete') {
          // Step 3: Align narration to frames
          this.onNarrationStatusUpdate?.({ step: 'alignment', status: 'running' });
          const { NarrationAligner } = await import('./narrationAligner');
          const aligner = new NarrationAligner();
          await aligner.align(sitePath);
          this.onNarrationStatusUpdate?.({ step: 'alignment', status: 'complete' });

          // Step 4: Annotate with LLM
          this.onNarrationStatusUpdate?.({ step: 'annotation', status: 'running' });
          const { NarrationAnnotator } = await import('./narrationAnnotator');
          const annotator = new NarrationAnnotator();
          await annotator.annotate(sitePath);
          this.onNarrationStatusUpdate?.({ step: 'annotation', status: 'complete' });
        }
      }

      // Step 5: Compile annotations (existing, extended)
      const { AnnotationCompiler } = await import('./annotationCompiler');
      const compiler = new AnnotationCompiler();
      await compiler.compile(sitePath);
      log.info('Annotations compiled for:', sitePath);
      this.onProcessingComplete?.(sitePath);
    } catch (error) {
      log.error('Annotation compilation error:', error);
      this.onNarrationStatusUpdate?.({ step: 'error', status: 'failed', error: (error as Error).message });
    }
  }
```

- [ ] **Step 7: Add audioStatus to get_status response**

In the `get_status` case (line 76-83), add audio status:

```typescript
              case 'get_status':
                const status = this.screenRecorder.getStatus();
                const audioStatus = this.audioManager.getStatus();
                response = {
                  type: 'status',
                  isRecording: status.isRecording,
                  frameCount: status.frameCount,
                  audioStatus
                };
                break;
```

- [ ] **Step 8: Commit**

```bash
git add src/main/nativeMessaging.ts
git commit -m "feat: wire AudioManager into NativeMessagingHost with audio routes and narration pipeline"
```

---

## Task 3: Update index.ts — initialize AudioManager and add IPC

**Files:**
- Modify: `src/main/index.ts`

- [ ] **Step 1: Add AudioManager import and initialization**

Add import at line 5 (after ScreenRecorder import):

```typescript
import { AudioManager } from './audioManager';
```

Add variable declaration at line 23 (after nativeMessaging):

```typescript
let audioManager: AudioManager;
```

In `initializeManagers()` (line 68-111), add AudioManager initialization before NativeMessagingHost:

```typescript
  audioManager = new AudioManager();
  nativeMessaging = new NativeMessagingHost(fileManager, screenRecorder, audioManager);
```

(Replace the existing line 73: `nativeMessaging = new NativeMessagingHost(fileManager, screenRecorder);`)

- [ ] **Step 2: Add narration callbacks**

After the existing `setCallbacks` call (line 77-81), add:

```typescript
  // Set up narration callbacks (single notification path — NativeMessagingHost only)
  nativeMessaging.setNarrationCallbacks(
    () => mainWindow?.webContents.send('audio-chunk-received'),
    (status) => mainWindow?.webContents.send('narration-status-update', status)
  );
```

- [ ] **Step 3: Add narration IPC handlers**

In `setupIPC()` (after the existing handlers, before the closing brace), add:

```typescript
  ipcMain.handle('get-narration-status', () => {
    return audioManager.getStatus();
  });

  ipcMain.handle('get-clarifications', async (_, sitePath: string) => {
    const { existsSync, readFileSync } = await import('fs');
    const { join } = await import('path');
    const clarPath = join(sitePath, 'narration', 'clarifications.json');
    if (existsSync(clarPath)) {
      return JSON.parse(readFileSync(clarPath, 'utf-8'));
    }
    return [];
  });

  // Mutex for re-annotation — prevents concurrent re-annotations from rapid clarification answers
  let reannotationInProgress = false;
  const reannotationQueue: { sitePath: string; segmentId: number; answer: string; resolve: (v: any) => void }[] = [];

  async function processReannotation(data: { sitePath: string; segmentId: number; answer: string }): Promise<void> {
    const { NarrationAnnotator } = await import('./narrationAnnotator');
    const annotator = new NarrationAnnotator();
    await annotator.reannotateSegment(data.sitePath, data.segmentId, data.answer);

    const { AnnotationCompiler } = await import('./annotationCompiler');
    const compiler = new AnnotationCompiler();
    await compiler.compile(data.sitePath);
  }

  ipcMain.handle('submit-clarification-answer', async (_, data: { sitePath: string; segmentId: number; answer: string }) => {
    if (reannotationInProgress) {
      // Queue it
      return new Promise((resolve) => {
        reannotationQueue.push({ ...data, resolve });
      });
    }

    reannotationInProgress = true;
    try {
      await processReannotation(data);

      // Process queue
      while (reannotationQueue.length > 0) {
        const next = reannotationQueue.shift()!;
        await processReannotation(next);
        next.resolve({ success: true });
      }

      return { success: true };
    } finally {
      reannotationInProgress = false;
    }
  });
```

- [ ] **Step 4: Add ffmpeg availability check**

At the end of `initializeManagers()`, before the closing log:

```typescript
  // Check ffmpeg availability
  import('child_process').then(({ exec }) => {
    exec('which ffmpeg', (err) => {
      if (err) {
        log.warn('ffmpeg not found — audio concatenation and transcription will be unavailable');
      } else {
        log.info('ffmpeg found');
      }
    });
  });
```

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts
git commit -m "feat: initialize AudioManager, add narration IPC handlers and ffmpeg check"
```

---

## Task 4: Update preload.ts — expose narration APIs

**Files:**
- Modify: `src/main/preload.ts`

- [ ] **Step 1: Add narration methods to ElectronAPI interface**

After `onFrameCountUpdate` in the interface (line 49), add:

```typescript
  getNarrationStatus: () => Promise<{ isAudioActive: boolean; chunkCount: number; lastChunkTime: number; totalDuration: number }>;
  getClarifications: (sitePath: string) => Promise<any[]>;
  submitClarificationAnswer: (data: { sitePath: string; segmentId: number; answer: string }) => Promise<{ success: boolean }>;
  onAudioChunkReceived: (callback: () => void) => void;
  onNarrationStatusUpdate: (callback: (data: { step: string; status: string; error?: string }) => void) => void;
```

- [ ] **Step 2: Add implementations to the api object**

After `onFrameCountUpdate` in the api object (line 92-94), add:

```typescript
  getNarrationStatus: () => ipcRenderer.invoke('get-narration-status'),
  getClarifications: (sitePath: string) => ipcRenderer.invoke('get-clarifications', sitePath),
  submitClarificationAnswer: (data: { sitePath: string; segmentId: number; answer: string }) =>
    ipcRenderer.invoke('submit-clarification-answer', data),
  onAudioChunkReceived: (callback) => {
    ipcRenderer.on('audio-chunk-received', () => callback());
  },
  onNarrationStatusUpdate: (callback) => {
    ipcRenderer.on('narration-status-update', (_, data) => callback(data));
  }
```

- [ ] **Step 3: Commit**

```bash
git add src/main/preload.ts
git commit -m "feat: expose narration status and clarification APIs via preload bridge"
```

---

## Task 5: Chrome Extension — AudioRecorder

**Files:**
- Modify: `extension/content-script.js`

- [ ] **Step 1: Add audio and cursor state fields**

In the `state` object (line 9-23), add these new fields after `activeChains`:

```javascript
    // Audio narration
    micStatus: 'inactive', // 'inactive' | 'requesting' | 'active' | 'denied' | 'error'
    mediaRecorder: null,
    audioStream: null,
    audioChunkIndex: 0,
    droppedAudioChunks: [],
    audioStartTime: 0,
    // Cursor target tracking
    cursorX: 0,
    cursorY: 0,
    cursorTargets: [],
    cursorTrackingObstructed: false,
    lastCursorSelector: null,
    lastCursorLogTime: 0,
    cursorInterval: null,
```

- [ ] **Step 2: Add AudioRecorder start/stop functions**

After the `stopTracking()` function (line 339-353), add:

```javascript
  // === AUDIO NARRATION ===
  async function startAudioRecording() {
    state.micStatus = 'requesting';
    try {
      state.audioStream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1 },
        video: false
      });

      // Check codec support
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';

      state.mediaRecorder = new MediaRecorder(state.audioStream, {
        mimeType,
        audioBitsPerSecond: 64000
      });

      state.audioChunkIndex = 0;
      state.droppedAudioChunks = [];
      state.audioStartTime = Date.now();

      state.mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size === 0) return;
        state.audioChunkIndex++;
        const index = state.audioChunkIndex;
        const timestamp = Date.now();

        try {
          const arrayBuffer = await event.data.arrayBuffer();
          const response = await fetch('http://localhost:8765/api/audio-chunk', {
            method: 'POST',
            headers: {
              'X-Chunk-Index': String(index),
              'X-Chunk-Timestamp': String(timestamp)
            },
            body: arrayBuffer
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (err) {
          // Retry once after 500ms
          setTimeout(async () => {
            try {
              const arrayBuffer = await event.data.arrayBuffer();
              await fetch('http://localhost:8765/api/audio-chunk', {
                method: 'POST',
                headers: {
                  'X-Chunk-Index': String(index),
                  'X-Chunk-Timestamp': String(timestamp)
                },
                body: arrayBuffer
              });
            } catch (retryErr) {
              console.warn('[Web Curator] Audio chunk', index, 'dropped after retry');
              state.droppedAudioChunks.push(index);
            }
          }, 500);
        }
      };

      state.mediaRecorder.start(30000); // 30-second chunks
      state.micStatus = 'active';
      console.log('[Web Curator] Audio recording started (', mimeType, ')');
    } catch (err) {
      console.warn('[Web Curator] Mic access denied or error:', err.message);
      state.micStatus = err.name === 'NotAllowedError' ? 'denied' : 'error';
      // Continue recording without audio — this is non-fatal
    }
  }

  async function stopAudioRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      state.mediaRecorder.stop();
    }
    if (state.audioStream) {
      state.audioStream.getTracks().forEach(track => track.stop());
      state.audioStream = null;
    }

    // Send completion metadata
    if (state.micStatus === 'active') {
      const duration = Date.now() - state.audioStartTime;
      try {
        await fetch('http://localhost:8765/api/audio-complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            totalChunks: state.audioChunkIndex,
            droppedChunks: state.droppedAudioChunks,
            duration,
            sampleRate: 16000,
            mimeType: state.mediaRecorder?.mimeType || 'audio/webm'
          })
        });
      } catch (err) {
        console.warn('[Web Curator] Failed to send audio complete:', err.message);
      }
    }

    state.mediaRecorder = null;
    state.micStatus = 'inactive';
    console.log('[Web Curator] Audio recording stopped, chunks:', state.audioChunkIndex);
  }
```

- [ ] **Step 3: Add CursorTargetTracker**

After the audio functions, add:

```javascript
  // === CURSOR TARGET TRACKING ===
  function startCursorTracking() {
    // Track mouse position
    const mouseMoveHandler = (e) => {
      state.cursorX = e.clientX;
      state.cursorY = e.clientY;
    };
    document.addEventListener('mousemove', mouseMoveHandler, { passive: true });
    state.eventListeners.push({ event: 'mousemove', handler: mouseMoveHandler, el: document, capture: false });

    // Sample element under cursor every 200ms
    state.cursorInterval = setInterval(() => {
      if (!state.isRecording) return;
      if (state.cursorTargets.length >= 5000) {
        // Cap reached — only keep element-change entries, thin same-element entries
        if (state.lastCursorSelector && getCSSSelector(document.elementFromPoint(state.cursorX, state.cursorY)) === state.lastCursorSelector) {
          return; // Skip same-element when at cap
        }
      }

      const el = document.elementFromPoint(state.cursorX, state.cursorY);
      if (!el || !el.tagName) return;

      const selector = getCSSSelector(el);
      const now = Date.now();

      if (selector === state.lastCursorSelector) {
        // Same element — only log every 500ms for dwell tracking
        if (now - state.lastCursorLogTime < 500) return;

        state.cursorTargets.push({
          timestamp: now,
          elapsed_ms: elapsed(),
          estimated_frame: estimatedFrame(),
          cursor: { x: state.cursorX, y: state.cursorY },
          same: true,
          selector
        });
        state.lastCursorLogTime = now;
        return;
      }

      // Element changed — full capture
      state.lastCursorSelector = selector;
      state.lastCursorLogTime = now;

      let rect = { x: 0, y: 0, width: 0, height: 0 };
      try { rect = el.getBoundingClientRect(); } catch(e) {}

      let computedTransition = null;
      try {
        const cs = window.getComputedStyle(el);
        if (cs.transition !== 'all 0s ease 0s' && cs.transition !== 'none') {
          computedTransition = cs.transition;
        }
      } catch(e) {}

      state.cursorTargets.push({
        timestamp: now,
        elapsed_ms: elapsed(),
        estimated_frame: estimatedFrame(),
        cursor: { x: state.cursorX, y: state.cursorY },
        element: {
          selector,
          tag: el.tagName.toLowerCase(),
          classes: Array.from(el.classList || []).slice(0, 5),
          text: (el.textContent || '').slice(0, 60).trim() || null,
          bbox: normalizeRect(rect),
          has_transitions: !!computedTransition,
          computed_transition: computedTransition
        }
      });
    }, 200);
    state.eventListeners.push({ event: '_interval', handler: state.cursorInterval, el: null, capture: false });
  }

  function stopCursorTracking() {
    if (state.cursorInterval) {
      clearInterval(state.cursorInterval);
      state.cursorInterval = null;
    }

    // Check for obstruction — same element for >80% of entries
    if (state.cursorTargets.length > 10) {
      const selectorCounts = {};
      for (const entry of state.cursorTargets) {
        const sel = entry.selector || entry.element?.selector;
        if (sel) selectorCounts[sel] = (selectorCounts[sel] || 0) + 1;
      }
      const maxCount = Math.max(...Object.values(selectorCounts));
      if (maxCount / state.cursorTargets.length > 0.8) {
        state.cursorTrackingObstructed = true;
        console.warn('[Web Curator] Cursor tracking likely obstructed by overlay element');
      }
    }
  }
```

- [ ] **Step 4: Wire into startCapture/stopCapture**

In the `startCapture` message handler (line 632-648), add after `startTracking()` (line 645):

```javascript
        startCursorTracking();
        startAudioRecording(); // async, don't await — non-blocking
```

In the `stopCapture` handler (line 651-696), add after `stopTracking()` (line 653):

```javascript
        stopCursorTracking();
        await stopAudioRecording();
```

Note: The `stopCapture` handler needs `async` — change line 651 from:
```javascript
      if (msg.action === 'stopCapture') {
```
The handler is already inside an async-safe `addListener`, and `sendResponse` is called after, so just add `await` to `stopAudioRecording()`. Actually, since Chrome message handlers need synchronous `sendResponse` or `return true`, we should fire-and-forget:

```javascript
        stopCursorTracking();
        stopAudioRecording(); // fire-and-forget, sends audio-complete in background
```

- [ ] **Step 5: Add cursorTargets to pendingStopData and getStopData**

In the `stopCapture` handler, add `cursorTargets` to `_pendingStopData` (line 677-684):

```javascript
        state._pendingStopData = {
          interactions: state.interactions,
          domMutations: state.domMutations,
          styleChanges: state.styleChanges,
          visibilityEvents: state.visibilityEvents,
          causalChains: getCompletedChains(),
          sectionTree: buildSectionTree(),
          cursorTargets: state.cursorTargets
        };
```

Update the `getStopData` handler (line 700-705) to support paginated cursor targets:

```javascript
      if (msg.action === 'getStopData') {
        const chunk = msg.chunk;
        const page = msg.page || 0;

        if (chunk === 'cursorTargets') {
          const allTargets = state._pendingStopData?.cursorTargets || [];
          const pageSize = 1000;
          const start = page * pageSize;
          const data = allTargets.slice(start, start + pageSize);
          sendResponse({ data, hasMore: start + pageSize < allTargets.length, total: allTargets.length });
          return true;
        }

        const data = state._pendingStopData?.[chunk] || [];
        sendResponse({ data });
        return true;
      }
```

- [ ] **Step 6: Add micStatus to getInteractionCount response**

In the `getInteractionCount` handler (line 713-722), add:

```javascript
          micStatus: state.micStatus,
          cursorTargetCount: state.cursorTargets.length,
          cursorTrackingObstructed: state.cursorTrackingObstructed
```

- [ ] **Step 7: Clear new state on startCapture**

In `startCapture` handler, add resets (after line 643):

```javascript
        state.micStatus = 'inactive';
        state.cursorTargets = [];
        state.cursorTrackingObstructed = false;
        state.lastCursorSelector = null;
        state.lastCursorLogTime = 0;
        state.audioChunkIndex = 0;
        state.droppedAudioChunks = [];
```

- [ ] **Step 8: Commit**

```bash
git add extension/content-script.js
git commit -m "feat: add AudioRecorder and CursorTargetTracker to Chrome extension"
```

---

## Task 6: NarrationTranscriber — Whisper transcription

**Files:**
- Create: `src/main/narrationTranscriber.ts`

- [ ] **Step 1: Create NarrationTranscriber class**

```typescript
// src/main/narrationTranscriber.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import log from 'electron-log';

const execAsync = promisify(exec);

interface WhisperSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words?: { word: string; start: number; end: number; probability: number }[];
}

interface TranscriptOutput {
  model: string;
  language: string;
  duration_s: number;
  segments: WhisperSegment[];
  filtered_count: number;
}

export class NarrationTranscriber {
  async transcribe(sitePath: string): Promise<'complete' | 'skipped' | 'failed'> {
    const audioPath = join(sitePath, 'audio', 'narration.webm');
    const narrationDir = join(sitePath, 'narration');

    if (!existsSync(audioPath)) {
      log.info('No narration audio found, skipping transcription');
      return 'skipped';
    }

    if (!existsSync(narrationDir)) {
      mkdirSync(narrationDir, { recursive: true });
    }

    // Detect available Whisper implementation
    const whisperTool = await this.detectWhisperTool();
    if (!whisperTool) {
      log.error('No Whisper tool found (tried mlx_whisper, whisper-cpp)');
      return 'failed';
    }

    log.info('Transcribing with:', whisperTool);

    try {
      let rawTranscript: any;

      if (whisperTool === 'mlx_whisper') {
        rawTranscript = await this.runMlxWhisper(audioPath, narrationDir);
      } else {
        rawTranscript = await this.runWhisperCpp(audioPath, narrationDir);
      }

      if (!rawTranscript || !rawTranscript.segments) {
        log.error('Whisper produced no output');
        return 'failed';
      }

      // Save raw transcript
      writeFileSync(
        join(narrationDir, 'transcript-raw.json'),
        JSON.stringify(rawTranscript, null, 2)
      );

      // Filter hallucinations and noise
      const filtered = this.filterTranscript(rawTranscript);

      // Write final transcript
      writeFileSync(
        join(narrationDir, 'transcript.json'),
        JSON.stringify(filtered, null, 2)
      );

      log.info(`Transcription complete: ${filtered.segments.length} segments (${filtered.filtered_count} filtered out)`);
      return 'complete';
    } catch (error) {
      log.error('Transcription failed:', error);
      return 'failed';
    }
  }

  private async detectWhisperTool(): Promise<'mlx_whisper' | 'whisper-cpp' | null> {
    try {
      await execAsync('which mlx_whisper');
      return 'mlx_whisper';
    } catch {
      try {
        await execAsync('which whisper-cpp');
        return 'whisper-cpp';
      } catch {
        // Also check common install locations
        try {
          await execAsync('which whisper');
          return 'mlx_whisper'; // `whisper` command from mlx-whisper pip package
        } catch {
          return null;
        }
      }
    }
  }

  private async runMlxWhisper(audioPath: string, outputDir: string): Promise<any> {
    const cmd = [
      'mlx_whisper',
      '--model', 'mlx-community/whisper-large-v3-mlx',
      '--language', 'en',
      '--output-format', 'json',
      '--word_timestamps', 'True',
      '--output_dir', outputDir,
      audioPath
    ].join(' ');

    log.info('Running:', cmd);
    const { stdout, stderr } = await execAsync(cmd, {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 600000 // 10 minute timeout
    });

    if (stderr) log.info('Whisper stderr:', stderr.slice(0, 500));

    // mlx_whisper writes output to {outputDir}/{inputFilename}.json
    const outputPath = join(outputDir, 'narration.json');
    if (existsSync(outputPath)) {
      return JSON.parse(readFileSync(outputPath, 'utf-8'));
    }

    // Try parsing stdout as fallback
    try {
      return JSON.parse(stdout);
    } catch {
      log.error('Could not find Whisper output at', outputPath);
      return null;
    }
  }

  private async runWhisperCpp(audioPath: string, outputDir: string): Promise<any> {
    // Convert webm to wav first
    const wavPath = join(outputDir, 'narration.wav');
    await execAsync(`ffmpeg -i "${audioPath}" -ar 16000 -ac 1 "${wavPath}" -y`);

    // Find model file — check common locations
    const modelPaths = [
      '/Users/parandykt/LLM Models/ggml-large-v3.bin',
      join(process.env.HOME || '', '.cache', 'whisper', 'ggml-large-v3.bin'),
      '/usr/local/share/whisper/ggml-large-v3.bin'
    ];
    let modelArg = '';
    for (const mp of modelPaths) {
      if (existsSync(mp)) { modelArg = `-m "${mp}"`; break; }
    }

    const cmd = [
      'whisper-cpp',
      modelArg,
      '-f', wavPath,
      '--output-json',
      '--print-timestamps',
      '-of', join(outputDir, 'transcript')
    ].filter(Boolean).join(' ');

    log.info('Running:', cmd);
    await execAsync(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 600000 });

    const outputPath = join(outputDir, 'transcript.json');
    if (existsSync(outputPath)) {
      return JSON.parse(readFileSync(outputPath, 'utf-8'));
    }

    return null;
  }

  private filterTranscript(raw: any): TranscriptOutput {
    const segments: WhisperSegment[] = raw.segments || [];
    let filteredCount = 0;

    const FILLER_PATTERN = /^[\s,.]*(um+|uh+|hmm+|ah+|oh+|er+|like|you know|so|well|okay)[\s,.]*$/i;

    const filtered = segments.filter((seg) => {
      const text = (seg.text || '').trim();

      // Remove empty segments
      if (!text) {
        filteredCount++;
        return false;
      }

      // Remove pure filler
      if (FILLER_PATTERN.test(text)) {
        filteredCount++;
        return false;
      }

      // Remove low-probability segments (hallucination filter)
      if (seg.words && seg.words.length > 0) {
        const avgProb = seg.words.reduce((sum, w) => sum + (w.probability || 0), 0) / seg.words.length;
        if (avgProb < 0.4) {
          filteredCount++;
          return false;
        }
      }

      // Remove duplicate consecutive segments
      return true;
    });

    // Dedup consecutive identical text
    const deduped: WhisperSegment[] = [];
    for (const seg of filtered) {
      const prev = deduped[deduped.length - 1];
      if (prev && prev.text.trim() === seg.text.trim()) {
        filteredCount++;
        continue;
      }
      deduped.push(seg);
    }

    return {
      model: raw.model || 'whisper-large-v3',
      language: raw.language || 'en',
      duration_s: raw.duration || deduped[deduped.length - 1]?.end || 0,
      segments: deduped.map((seg, i) => ({ ...seg, id: i })),
      filtered_count: filteredCount
    };
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/main/narrationTranscriber.ts
git commit -m "feat: add NarrationTranscriber with mlx-whisper/whisper-cpp support and hallucination filtering"
```

---

## Task 7: NarrationAligner — frame group mapping and anchor detection

**Files:**
- Create: `src/main/narrationAligner.ts`

- [ ] **Step 1: Create NarrationAligner class**

```typescript
// src/main/narrationAligner.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import log from 'electron-log';

interface CursorTarget {
  timestamp: number;
  elapsed_ms: number;
  estimated_frame: number;
  cursor: { x: number; y: number };
  same?: boolean;
  selector?: string;
  element?: {
    selector: string;
    tag: string;
    classes: string[];
    text: string | null;
    bbox: any;
    has_transitions: boolean;
    computed_transition: string | null;
  };
}

interface NarrationSegment {
  segment_id: number;
  text: string;
  time_range: { start_ms: number; end_ms: number };
  frame_range: { start: number; end: number };
  frame_count: number;
  primary_target: any | null;
  secondary_targets: any[];
  concurrent_events: {
    style_changes: any[];
    dom_mutations: any[];
    visibility_events: any[];
  };
  confidence: number;
}

export class NarrationAligner {
  async align(sitePath: string): Promise<void> {
    const narrationDir = join(sitePath, 'narration');
    const transcriptPath = join(narrationDir, 'transcript.json');

    if (!existsSync(transcriptPath)) {
      log.info('No transcript found, skipping alignment');
      return;
    }

    const transcript = JSON.parse(readFileSync(transcriptPath, 'utf-8'));
    const frameTimestamps: { frame: number; timestamp: number }[] =
      this.loadJSON(join(sitePath, 'frame-timestamps.json')) || [];
    const cursorTargets: CursorTarget[] =
      this.loadJSON(join(narrationDir, 'cursor-targets.json')) || [];
    const metadata = this.loadJSON(join(sitePath, 'metadata.json')) || {};
    const recordingStartTime = metadata.startTime || 0;

    // Load interaction data for concurrent event collection
    const interactionsDir = join(sitePath, 'interactions');
    const styleChanges = this.loadJSON(join(interactionsDir, 'style-changes.json')) || [];
    const domMutations = this.loadJSON(join(interactionsDir, 'dom-mutations.json')) || [];
    const visibilityEvents = this.loadJSON(join(interactionsDir, 'visibility-events.json')) || [];

    // Check obstruction flag
    const isObstructed = cursorTargets.length > 10 &&
      this.checkObstruction(cursorTargets);

    const segments: NarrationSegment[] = [];

    for (const seg of transcript.segments) {
      const startMs = seg.start * 1000;
      const endMs = seg.end * 1000;

      // Step 1: Map to frame group using actual timestamps
      const frameRange = this.mapToFrames(startMs, endMs, frameTimestamps, recordingStartTime);

      // Step 2: Anchor-point detection
      let primaryTarget: any = null;
      let secondaryTargets: any[] = [];
      let baseConfidence = 0.1;

      if (!isObstructed) {
        const anchorResult = this.detectAnchors(startMs, endMs, cursorTargets, recordingStartTime);
        primaryTarget = anchorResult.primary;
        secondaryTargets = anchorResult.secondary;
        baseConfidence = anchorResult.confidence;
      }

      // Step 3: Concurrent events
      const concurrent = this.collectConcurrentEvents(
        startMs, endMs, recordingStartTime,
        styleChanges, domMutations, visibilityEvents
      );

      // Confidence adjustments
      let confidence = baseConfidence;

      // Boost: matching style changes on primary target
      if (primaryTarget) {
        const matchingChanges = concurrent.style_changes.filter(
          (sc: any) => sc.selector === primaryTarget.selector
        );
        confidence += Math.min(matchingChanges.length * 0.05, 0.1);
      }

      // Reduce: long segment
      if ((endMs - startMs) > 10000) confidence -= 0.1;

      // Reduce: many elements crossed
      if (secondaryTargets.length > 5) confidence -= 0.15;

      confidence = Math.max(0, Math.min(1, confidence));

      segments.push({
        segment_id: segments.length + 1,
        text: seg.text.trim(),
        time_range: { start_ms: startMs, end_ms: endMs },
        frame_range: frameRange,
        frame_count: frameRange.end - frameRange.start + 1,
        primary_target: primaryTarget,
        secondary_targets: secondaryTargets,
        concurrent_events: concurrent,
        confidence
      });
    }

    if (!existsSync(narrationDir)) mkdirSync(narrationDir, { recursive: true });
    writeFileSync(
      join(narrationDir, 'narration-segments.json'),
      JSON.stringify(segments, null, 2)
    );

    log.info(`Aligned ${segments.length} narration segments to frames`);
  }

  private mapToFrames(
    startMs: number,
    endMs: number,
    frameTimestamps: { frame: number; timestamp: number }[],
    recordingStartTime: number
  ): { start: number; end: number } {
    let startFrame = -1;
    let endFrame = -1;

    for (const ft of frameTimestamps) {
      const elapsed = ft.timestamp - recordingStartTime;
      if (elapsed >= startMs && startFrame === -1) {
        startFrame = ft.frame;
      }
      if (elapsed <= endMs) {
        endFrame = ft.frame;
      }
      if (elapsed > endMs) break;
    }

    // Fallback if no exact match
    if (startFrame === -1) startFrame = 1;
    if (endFrame === -1) endFrame = frameTimestamps.length > 0 ? frameTimestamps[frameTimestamps.length - 1].frame : 1;

    return { start: startFrame, end: endFrame };
  }

  private detectAnchors(
    startMs: number,
    endMs: number,
    cursorTargets: CursorTarget[],
    recordingStartTime: number
  ): { primary: any | null; secondary: any[]; confidence: number } {
    // Filter cursor targets to this segment's time window
    // Use elapsed_ms directly from the cursor target (set by the extension)
    // rather than recomputing from timestamp - recordingStartTime,
    // since the extension's recordingStartTime differs slightly from metadata.startTime
    // due to HTTP round-trip delay
    const relevant = cursorTargets.filter(ct => {
      return ct.elapsed_ms >= startMs && ct.elapsed_ms <= endMs;
    });

    if (relevant.length === 0) {
      return { primary: null, secondary: [], confidence: 0.1 };
    }

    // Count dwell time per selector
    const dwellMap = new Map<string, { dwell_ms: number; element: any; entries: number }>();

    for (let i = 0; i < relevant.length; i++) {
      const ct = relevant[i];
      const selector = ct.selector || ct.element?.selector;
      if (!selector) continue;

      const nextTime = i + 1 < relevant.length ? relevant[i + 1].timestamp : ct.timestamp + 200;
      const dwell = nextTime - ct.timestamp;

      const existing = dwellMap.get(selector);
      if (existing) {
        existing.dwell_ms += dwell;
        existing.entries++;
      } else {
        dwellMap.set(selector, {
          dwell_ms: dwell,
          element: ct.element || { selector, tag: 'unknown', classes: [], text: null, bbox: null, has_transitions: false, computed_transition: null },
          entries: 1
        });
      }
    }

    // Sort by dwell time
    const sorted = Array.from(dwellMap.entries())
      .sort((a, b) => b[1].dwell_ms - a[1].dwell_ms);

    if (sorted.length === 0) {
      return { primary: null, secondary: [], confidence: 0.1 };
    }

    const totalDwell = sorted.reduce((sum, [_, v]) => sum + v.dwell_ms, 0);
    const [topSelector, topData] = sorted[0];
    const topRatio = topData.dwell_ms / totalDwell;

    const primary = {
      ...topData.element,
      dwell_ms: topData.dwell_ms
    };

    const secondary = sorted.slice(1, 5).map(([sel, data]) => ({
      ...data.element,
      dwell_ms: data.dwell_ms
    }));

    // Confidence based on dwell dominance
    let confidence: number;
    if (topRatio > 0.5) {
      confidence = 0.9 + (topRatio - 0.5) * 0.2; // 0.9-1.0
    } else if (topRatio > 0.3) {
      confidence = 0.7 + (topRatio - 0.3) * 1.0; // 0.7-0.9
    } else {
      confidence = 0.3 + topRatio; // 0.3-0.6
    }

    return { primary, secondary, confidence: Math.min(confidence, 1.0) };
  }

  private collectConcurrentEvents(
    startMs: number,
    endMs: number,
    recordingStartTime: number,
    styleChanges: any[],
    domMutations: any[],
    visibilityEvents: any[]
  ): { style_changes: any[]; dom_mutations: any[]; visibility_events: any[] } {
    const inWindow = (event: any) => {
      const elapsed = (event.timestamp || 0) - recordingStartTime;
      return elapsed >= startMs && elapsed <= endMs;
    };

    return {
      style_changes: styleChanges.filter(inWindow).slice(0, 20),
      dom_mutations: domMutations.filter(inWindow).slice(0, 20),
      visibility_events: visibilityEvents.filter(inWindow).slice(0, 10)
    };
  }

  private checkObstruction(cursorTargets: CursorTarget[]): boolean {
    const selectorCounts: Record<string, number> = {};
    for (const ct of cursorTargets) {
      const sel = ct.selector || ct.element?.selector;
      if (sel) selectorCounts[sel] = (selectorCounts[sel] || 0) + 1;
    }
    const maxCount = Math.max(...Object.values(selectorCounts));
    return maxCount / cursorTargets.length > 0.8;
  }

  private loadJSON(path: string): any {
    try {
      if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf-8'));
    } catch (e) {
      log.warn('Failed to load:', path);
    }
    return null;
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/main/narrationAligner.ts
git commit -m "feat: add NarrationAligner with frame-group mapping, anchor detection, and confidence scoring"
```

---

## Task 8: NarrationAnnotator — LLM categorization and clarifications

**Files:**
- Create: `src/main/narrationAnnotator.ts`

- [ ] **Step 1: Create NarrationAnnotator class**

```typescript
// src/main/narrationAnnotator.ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import log from 'electron-log';

const execAsync = promisify(exec);

const SYSTEM_PROMPT = `You are a UI interaction annotator for web design training datasets.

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

Output ONLY valid JSON, no markdown fences, no explanation.`;

interface AnnotationResult {
  type: 'annotation';
  segment_id: number;
  category: string;
  subcategory: string;
  technique: string;
  description: string;
  css_properties: string[];
  confidence: number;
}

interface ClarificationResult {
  type: 'clarification';
  segment_id: number;
  question: string;
  candidates: { selector: string; description: string }[];
}

interface ErrorResult {
  type: 'error';
  segment_id: number;
  error: string;
}

type SegmentResult = AnnotationResult | ClarificationResult | ErrorResult;

export class NarrationAnnotator {
  private modelPath: string;

  constructor(modelPath?: string) {
    // Configurable model path — follows same pattern as CaptionGenerator
    this.modelPath = modelPath || process.env.LLM_MODELS_PATH || '/Users/parandykt/LLM Models';
  }

  async annotate(sitePath: string): Promise<void> {
    const narrationDir = join(sitePath, 'narration');
    const segmentsPath = join(narrationDir, 'narration-segments.json');

    if (!existsSync(segmentsPath)) {
      log.info('No narration segments found, skipping annotation');
      return;
    }

    const segments = JSON.parse(readFileSync(segmentsPath, 'utf-8'));
    const annotations: SegmentResult[] = [];
    const clarifications: ClarificationResult[] = [];

    log.info(`Annotating ${segments.length} narration segments...`);

    // Process sequentially — avoids LLM process contention
    for (const segment of segments) {
      try {
        const result = await this.annotateSegment(segment);
        annotations.push(result);

        if (result.type === 'clarification') {
          clarifications.push(result as ClarificationResult);
        }

        log.info(`Segment ${segment.segment_id}: ${result.type} — ${result.type === 'annotation' ? (result as AnnotationResult).category : 'needs clarification'}`);
      } catch (error) {
        const errResult: ErrorResult = {
          type: 'error',
          segment_id: segment.segment_id,
          error: (error as Error).message
        };
        annotations.push(errResult);
        log.warn(`Segment ${segment.segment_id} annotation failed:`, error);
        // Continue with next segment — don't abort batch
      }
    }

    // Update segments with annotations
    const annotatedSegments = segments.map((seg: any) => {
      const annotation = annotations.find(a => a.segment_id === seg.segment_id);
      return { ...seg, annotation: annotation || null };
    });

    writeFileSync(segmentsPath, JSON.stringify(annotatedSegments, null, 2));
    writeFileSync(
      join(narrationDir, 'clarifications.json'),
      JSON.stringify(clarifications, null, 2)
    );

    log.info(`Annotation complete: ${annotations.filter(a => a.type === 'annotation').length} annotated, ${clarifications.length} clarifications needed`);
  }

  async reannotateSegment(sitePath: string, segmentId: number, userAnswer: string): Promise<void> {
    const narrationDir = join(sitePath, 'narration');
    const segmentsPath = join(narrationDir, 'narration-segments.json');
    const clarificationsPath = join(narrationDir, 'clarifications.json');

    if (!existsSync(segmentsPath)) return;

    const segments = JSON.parse(readFileSync(segmentsPath, 'utf-8'));
    const segment = segments.find((s: any) => s.segment_id === segmentId);
    if (!segment) return;

    // Re-annotate with user's answer appended
    const result = await this.annotateSegment(segment, userAnswer);

    // Update segment
    segment.annotation = result;

    writeFileSync(segmentsPath, JSON.stringify(segments, null, 2));

    // Remove from clarifications
    if (existsSync(clarificationsPath)) {
      const clarifications = JSON.parse(readFileSync(clarificationsPath, 'utf-8'));
      const filtered = clarifications.filter((c: any) => c.segment_id !== segmentId);
      writeFileSync(clarificationsPath, JSON.stringify(filtered, null, 2));
    }

    log.info(`Re-annotated segment ${segmentId} with user answer`);
  }

  private async annotateSegment(segment: any, userAnswer?: string): Promise<SegmentResult> {
    const prompt = this.buildPrompt(segment, userAnswer);

    try {
      const response = await this.callLLM(prompt);
      const parsed = this.parseResponse(response, segment.segment_id);
      return parsed;
    } catch (error) {
      return {
        type: 'error',
        segment_id: segment.segment_id,
        error: (error as Error).message
      };
    }
  }

  private buildPrompt(segment: any, userAnswer?: string): string {
    const parts = [
      `Segment #${segment.segment_id}:`,
      `Narration: "${segment.text}"`,
      `Confidence: ${segment.confidence}`,
      ''
    ];

    if (segment.primary_target) {
      const t = segment.primary_target;
      parts.push('Primary target:');
      parts.push(`  Selector: ${t.selector}`);
      parts.push(`  Tag: ${t.tag}, Classes: ${(t.classes || []).join(', ')}`);
      parts.push(`  Has transitions: ${t.has_transitions}`);
      if (t.computed_transition) parts.push(`  Computed transition: ${t.computed_transition}`);
      parts.push(`  Dwell time: ${t.dwell_ms}ms`);
      parts.push('');
    }

    if (segment.secondary_targets?.length > 0) {
      parts.push('Secondary targets:');
      for (const t of segment.secondary_targets) {
        parts.push(`  - ${t.selector} (${t.tag}, dwell: ${t.dwell_ms}ms)`);
      }
      parts.push('');
    }

    const ce = segment.concurrent_events || {};
    if (ce.style_changes?.length > 0) {
      parts.push('Concurrent style changes:');
      for (const sc of ce.style_changes.slice(0, 5)) {
        const changes = (sc.changes || []).map((c: any) => `${c.property}: ${c.from} → ${c.to}`).join(', ');
        parts.push(`  ${sc.selector}: ${changes}`);
      }
      parts.push('');
    }

    if (ce.dom_mutations?.length > 0) {
      parts.push('Concurrent DOM mutations:');
      for (const dm of ce.dom_mutations.slice(0, 5)) {
        parts.push(`  ${dm.type} on ${dm.selector}`);
      }
      parts.push('');
    }

    if (userAnswer) {
      parts.push(`User clarification: "${userAnswer}"`);
      parts.push('');
    }

    parts.push('Output valid JSON (annotation or clarification):');

    return parts.join('\n');
  }

  private async callLLM(prompt: string): Promise<string> {
    // Escape prompt for shell
    const escapedSystem = SYSTEM_PROMPT.replace(/'/g, "'\\''");
    const escapedPrompt = prompt.replace(/'/g, "'\\''");

    // Try to find a suitable model
    const modelPaths = [
      join(this.modelPath, 'llama-3-70b-q4'),
      join(this.modelPath, 'qwen2-72b-q4'),
      join(this.modelPath, 'llama-3-8b-q4'),
      join(this.modelPath, 'Meta-Llama-3-8B-Instruct'),
    ];

    let modelPath = '';
    for (const mp of modelPaths) {
      if (existsSync(mp)) {
        modelPath = mp;
        break;
      }
    }

    if (!modelPath) {
      // Fallback: try llama-cpp with default model
      log.warn('No model found in expected paths, trying llama-cli default');
    }

    const cmd = modelPath
      ? `llama-cli -m "${modelPath}" -p '${escapedSystem}\n\n${escapedPrompt}' -n 512 --no-display-prompt`
      : `echo '{"type":"annotation","segment_id":0,"category":"other","subcategory":"unknown","technique":"unknown","description":"No LLM model available for annotation","css_properties":[],"confidence":0.1}'`;

    try {
      const { stdout } = await execAsync(cmd, {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 60000 // 60s per segment
      });
      return stdout.trim();
    } catch (error) {
      log.warn('LLM call failed:', (error as Error).message);
      throw error;
    }
  }

  private parseResponse(response: string, segmentId: number): SegmentResult {
    // Try to extract JSON from response
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        type: 'error',
        segment_id: segmentId,
        error: 'No JSON found in LLM response'
      };
    }

    try {
      const parsed = JSON.parse(jsonMatch[0]);
      parsed.segment_id = segmentId;

      if (parsed.type === 'clarification') {
        return parsed as ClarificationResult;
      }

      // Default to annotation
      return {
        type: 'annotation',
        segment_id: segmentId,
        category: parsed.category || 'other',
        subcategory: parsed.subcategory || 'unknown',
        technique: parsed.technique || 'unknown',
        description: parsed.description || '',
        css_properties: parsed.css_properties || [],
        confidence: parsed.confidence || 0.5
      };
    } catch {
      return {
        type: 'error',
        segment_id: segmentId,
        error: 'Failed to parse LLM JSON response'
      };
    }
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/main/narrationAnnotator.ts
git commit -m "feat: add NarrationAnnotator with LLM categorization and clarification generation"
```

---

## Task 9: Update AnnotationCompiler to merge narration data

**Files:**
- Modify: `src/main/annotationCompiler.ts`

- [ ] **Step 1: Load narration segments in compile()**

In the `compile` method, after loading `sectionTree` (line 28), add:

```typescript
    const narrationDir = join(sitePath, 'narration');
    const narrationSegments = this.loadJSON(join(narrationDir, 'narration-segments.json')) || [];
```

- [ ] **Step 2: Build narration lookup map**

After loading narration segments, build a map for quick frame lookup:

```typescript
    // Build narration lookup: frame number → narration segment
    const narrationByFrame = new Map<number, any>();
    for (const seg of narrationSegments) {
      if (seg.frame_range) {
        for (let f = seg.frame_range.start; f <= seg.frame_range.end; f++) {
          narrationByFrame.set(f, seg);
        }
      }
    }
```

- [ ] **Step 3: Add narration to training pairs**

In the `trainingPairs` mapping (line 132-178), add narration data to each pair. After the `active_chains` field (line 176), add:

```typescript
        // Narration annotation (if this frame is within a narrated segment)
        narration: (() => {
          const seg = narrationByFrame.get(frame.frame_index);
          if (!seg) return null;
          const annotation = seg.annotation;
          if (!annotation || annotation.type === 'error') return null;
          return {
            text: seg.text,
            category: annotation.type === 'annotation' ? annotation.category : null,
            subcategory: annotation.type === 'annotation' ? annotation.subcategory : null,
            technique: annotation.type === 'annotation' ? annotation.technique : null,
            target_selector: seg.primary_target?.selector || null,
            frame_group: seg.frame_range,
            confidence: seg.confidence
          };
        })()
```

- [ ] **Step 4: Add narration stats to manifest**

In the `stats` object of the manifest (line 194-203), add:

```typescript
        total_narration_segments: narrationSegments.length,
        narration_annotated: narrationSegments.filter((s: any) => s.annotation?.type === 'annotation').length,
        narration_clarifications: narrationSegments.filter((s: any) => s.annotation?.type === 'clarification').length,
```

- [ ] **Step 5: Commit**

```bash
git add src/main/annotationCompiler.ts
git commit -m "feat: merge narration annotations into dataset output"
```

---

## Task 10: Integration verification

- [ ] **Step 1: Verify TypeScript compilation**

Run: `cd /Users/parandykt/Apps/website-scraper && npx electron-vite build`
Expected: Build succeeds with no errors

- [ ] **Step 2: Fix any type errors**

Address any compilation errors from the build.

- [ ] **Step 3: Verify dev server starts**

Run: `cd /Users/parandykt/Apps/website-scraper && npx electron-vite dev`
Expected: App window opens, log shows "Managers initialized", "ffmpeg found" (or warning if not installed)

- [ ] **Step 4: Verify HTTP server accepts audio routes**

Run (in a separate terminal):
```bash
curl -X OPTIONS http://localhost:8765/api/audio-chunk -v
```
Expected: 200 response with `Access-Control-Allow-Headers` containing `X-Chunk-Index, X-Chunk-Timestamp`

```bash
curl -X POST http://localhost:8765/api/audio-chunk \
  -H "X-Chunk-Index: 1" \
  -H "X-Chunk-Timestamp: 1234567890" \
  --data-binary @/dev/null
```
Expected: JSON response `{"type":"chunk_received","index":1}` or error about no session (which is correct — no recording active)

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat: narrated annotation pipeline — complete integration"
```
