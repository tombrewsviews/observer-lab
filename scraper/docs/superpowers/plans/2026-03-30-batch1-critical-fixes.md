# Batch 1: Critical Pipeline Fixes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix four critical issues that prevent the training pipeline from working on newly captured sessions: broken frame-to-window matching, greedy VLM JSON regex, stale test script, and missing training compiler UI integration.

**Architecture:** Each fix is isolated — different files, no cross-dependencies. The frame matching fix changes `src/training/index.ts` to use `representativeFrame` from `windows.json` instead of heuristic timestamp matching. The VLM regex fix changes `src/main/vlmAnalyzer.ts` to use a balanced-brace JSON extractor. The IPC + UI integration adds a handler in `src/main/index.ts`, a preload method in `src/main/preload.ts`, and a button in `src/renderer/App.tsx`.

**Tech Stack:** TypeScript, Electron IPC, React

---

### Task 1: Fix frame-to-window matching in training compiler

**Problem:** `src/training/index.ts:107-113` matches frames to windows by stripping windowId to digits and searching frame filenames. Window IDs are `w_0001`, frames are named `frame_{ms}.jpg` — these never match. The `windows.json` already stores `representativeFrame` per window which is the correct mapping.

**Files:**
- Modify: `src/training/index.ts:29-61` (loadSession function)

- [ ] **Step 1: Modify `loadSession` to load `windows.json` and use `representativeFrame`**

Replace the current `loadSession` function that only loads catalogs with one that also loads `windows.json` to get the `representativeFrame` mapping:

```typescript
function loadSession(sessionPath: string): SessionData | null {
  const catalogDir = path.join(sessionPath, 'catalogs')

  const patternsPath = path.join(catalogDir, 'patterns.json')
  const stylesPath = path.join(catalogDir, 'styles.json')
  const qualityPath = path.join(catalogDir, 'quality.json')
  const eventsPath = path.join(catalogDir, 'events.json')
  const alignmentPath = path.join(sessionPath, 'alignment', 'alignment.json')
  const windowsPath = path.join(sessionPath, 'timeline', 'windows.json')

  if (!fs.existsSync(patternsPath) || !fs.existsSync(stylesPath)) {
    log.warn(`Skipping session ${sessionPath}: missing catalog files`)
    return null
  }

  const catalogs: SessionCatalogs = {
    patterns: JSON.parse(fs.readFileSync(patternsPath, 'utf-8')),
    styles: JSON.parse(fs.readFileSync(stylesPath, 'utf-8')),
    quality: fs.existsSync(qualityPath) ? JSON.parse(fs.readFileSync(qualityPath, 'utf-8')) : [],
    events: fs.existsSync(eventsPath) ? JSON.parse(fs.readFileSync(eventsPath, 'utf-8')) : [],
  }

  const alignments: AlignmentRecord[] = fs.existsSync(alignmentPath)
    ? JSON.parse(fs.readFileSync(alignmentPath, 'utf-8'))
    : []

  // Load timeline windows for representativeFrame mapping
  const windows: Array<{ windowId: string; representativeFrame: string }> = fs.existsSync(windowsPath)
    ? JSON.parse(fs.readFileSync(windowsPath, 'utf-8'))
    : []
  const frameMap = new Map(windows.map((w) => [w.windowId, w.representativeFrame]))

  return {
    sessionId: path.basename(sessionPath),
    sessionPath,
    catalogs,
    alignments,
    frameDir: path.join(sessionPath, 'frames'),
    frameMap,
  }
}
```

- [ ] **Step 2: Update `SessionData` interface to include `frameMap`**

In the same file, add `frameMap` to the interface:

```typescript
interface SessionData {
  sessionId: string
  sessionPath: string
  catalogs: SessionCatalogs
  alignments: AlignmentRecord[]
  frameDir: string
  frameMap: Map<string, string>
}
```

- [ ] **Step 3: Update `compileTrainingData` to use `frameMap` instead of heuristic matching**

Replace the observation-flattening loop (lines 99-129) to use `session.frameMap` for screenshot paths:

```typescript
  for (const session of sessions) {
    const alignmentMap = new Map(session.alignments.map((a) => [a.windowId, a]))

    for (const style of session.catalogs.styles) {
      const pattern = session.catalogs.patterns.find(
        (p) => p.patternId === `pattern_${style.windowId}`
      )

      // Use direct mapping from windows.json representativeFrame
      const screenshotPath = session.frameMap.get(style.windowId) || ''

      allObservations.push({
        observationId: `${session.sessionId}_${style.windowId}`,
        sessionId: session.sessionId,
        windowId: style.windowId,
        screenshotPath,
        styleFactual: style.styleFactual,
        patternFactual: pattern?.behavior || {},
        vocabularyProfile: style.vocabularyProfile,
        alignment: alignmentMap.get(style.windowId),
        sourceModality: (style as any).sourceModality || 'visual_only',
      })
    }
  }
```

- [ ] **Step 4: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: No errors related to `src/training/index.ts`

- [ ] **Step 5: Commit**

```bash
git add src/training/index.ts
git commit -m "fix: use representativeFrame from windows.json for frame-to-window matching

The training compiler was matching frames to windows by stripping windowId
to digits and searching filenames. Window IDs (w_0001) never matched frame
names (frame_{ms}.jpg). Now uses the direct representativeFrame mapping
from timeline/windows.json."
```

---

### Task 2: Fix VLM output parsing greedy regex

**Problem:** `src/main/vlmAnalyzer.ts:557` uses `/\{[\s\S]*\}/` which greedily matches from the first `{` to the last `}` in the entire output. If the VLM returns text like `Here is the JSON: {...} and some more {...}`, the regex captures everything from the first `{` to the last `}`, including garbage between the two JSON blocks.

**Files:**
- Modify: `src/main/vlmAnalyzer.ts:540-566` (parseVlmOutput method)

- [ ] **Step 1: Replace greedy regex with balanced-brace JSON extractor**

Replace the `parseVlmOutput` method:

```typescript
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
      // Find the first complete JSON object using balanced braces
      const jsonStr = this.extractFirstJsonObject(cleaned)
      if (jsonStr) {
        try {
          return JSON.parse(jsonStr)
        } catch {}
      }
      log.error('Failed to parse VLM output:', cleaned.slice(0, 500))
      return {}
    }
  }

  /**
   * Extract the first balanced JSON object from a string.
   * Tracks brace depth to avoid greedy matching across multiple JSON blocks.
   */
  private extractFirstJsonObject(text: string): string | null {
    const start = text.indexOf('{')
    if (start === -1) return null

    let depth = 0
    let inString = false
    let escape = false

    for (let i = start; i < text.length; i++) {
      const ch = text[i]

      if (escape) {
        escape = false
        continue
      }

      if (ch === '\\' && inString) {
        escape = true
        continue
      }

      if (ch === '"') {
        inString = !inString
        continue
      }

      if (inString) continue

      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) {
          return text.slice(start, i + 1)
        }
      }
    }

    return null
  }
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: No errors related to `src/main/vlmAnalyzer.ts`

- [ ] **Step 3: Commit**

```bash
git add src/main/vlmAnalyzer.ts
git commit -m "fix: replace greedy regex with balanced-brace JSON extractor in VLM parser

The /{[\\s\\S]*}/ regex greedily matched from first { to last } in the
entire output, capturing malformed content when VLM outputs multiple
JSON blocks. New extractor tracks brace depth and string context to
extract only the first complete JSON object."
```

---

### Task 3: Update test script to point at new sessions

**Problem:** `scripts/test-training-compiler.ts` hardcodes `/Users/parandykt/ScraperOutput/2026-03-28/good-fella.com` which no longer exists. New sessions are at `2026-03-30`. Also update to test multiple sessions.

**Files:**
- Modify: `scripts/test-training-compiler.ts`

- [ ] **Step 1: Update test script to use new sessions and support multi-session**

```typescript
/**
 * Quick integration test for the Training Data Compiler.
 * Run with: npx tsx scripts/test-training-compiler.ts
 */
import * as path from 'path'
import * as fs from 'fs'
import { compileTrainingData } from '../src/training'

const SESSION_BASE = '/Users/parandykt/ScraperOutput/2026-03-30'
const OUTPUT_DIR = '/tmp/training-compiler-test'
const TAXONOMY_DIR = path.join(__dirname, '..', 'src', 'training', 'taxonomy')

async function main() {
  console.log('=== Training Data Compiler Integration Test ===\n')

  // Discover all sessions that have completed pipeline (have catalogs)
  const sessionDirs = fs.readdirSync(SESSION_BASE)
    .map((name) => path.join(SESSION_BASE, name))
    .filter((dir) => {
      try {
        return fs.statSync(dir).isDirectory() &&
          fs.existsSync(path.join(dir, 'catalogs', 'patterns.json'))
      } catch { return false }
    })

  if (sessionDirs.length === 0) {
    console.error('No sessions with completed pipeline found at', SESSION_BASE)
    console.error('Run the pipeline on captured sessions first.')
    process.exit(1)
  }

  console.log(`Found ${sessionDirs.length} session(s):`)
  for (const dir of sessionDirs) {
    console.log(`  - ${path.basename(dir)}`)
  }
  console.log(`Output: ${OUTPUT_DIR}`)
  console.log(`Taxonomy: ${TAXONOMY_DIR}\n`)

  try {
    await compileTrainingData({
      sessionPaths: sessionDirs,
      taxonomyDir: TAXONOMY_DIR,
      outputDir: OUTPUT_DIR,
      formats: ['sft', 'dpo', 'contrastive'],
      clusteringThreshold: 0.75,
      classificationThreshold: 0.6,
      minClusterSize: 2,
    })

    console.log('\n=== Checking output files ===')
    const files = fs.readdirSync(OUTPUT_DIR)
    for (const file of files) {
      const stat = fs.statSync(path.join(OUTPUT_DIR, file))
      const content = fs.readFileSync(path.join(OUTPUT_DIR, file), 'utf-8')
      const lines = content.trim().split('\n').filter(Boolean)
      console.log(`  ${file}: ${stat.size} bytes, ${lines.length} records`)
    }

    console.log('\n=== TEST PASSED ===')
  } catch (err) {
    console.error('\n=== TEST FAILED ===')
    console.error(err)
    process.exit(1)
  }
}

main()
```

- [ ] **Step 2: Commit**

```bash
git add scripts/test-training-compiler.ts
git commit -m "fix: update test script to discover sessions from 2026-03-30 with pipeline check

Points at correct date, auto-discovers sessions that have completed
pipeline (have catalogs), and supports multi-session compilation."
```

---

### Task 4: Add training compiler IPC handler + preload bridge

**Problem:** `compileTrainingData()` exists but has no IPC handler — it can't be invoked from the UI. Need to wire it through the standard Electron IPC pattern.

**Files:**
- Modify: `src/main/index.ts` (add IPC handler)
- Modify: `src/main/preload.ts` (add preload bridge method)

- [ ] **Step 1: Add IPC handler in `src/main/index.ts`**

Add after the `get-session-details` handler (after line 573), inside `setupIPC()`:

```typescript
  ipcMain.handle('compile-training-data', async (_, sessionPaths: string[]) => {
    const { compileTrainingData } = await import('../training')
    const settings = fileManager.getSettings()
    const taxonomyDir = join(__dirname, '..', '..', 'src', 'training', 'taxonomy')
    const outputDir = join(settings.outputDirectory, 'training-output')

    // Also try packaged-app taxonomy path
    const taxonomyCandidates = [
      taxonomyDir,
      join(process.resourcesPath || '', 'resources', 'taxonomy'),
      join(__dirname, '../../resources/taxonomy'),
    ]
    const resolvedTaxonomy = taxonomyCandidates.find(p => {
      try { return require('fs').existsSync(p) } catch { return false }
    }) || taxonomyDir

    try {
      await compileTrainingData({
        sessionPaths,
        taxonomyDir: resolvedTaxonomy,
        outputDir,
        formats: ['sft', 'dpo', 'contrastive'],
        clusteringThreshold: 0.75,
        classificationThreshold: 0.6,
        minClusterSize: 2,
      })
      return { success: true, outputDir }
    } catch (err) {
      log.error('Training compilation failed:', err)
      return { success: false, error: String(err) }
    }
  })
```

- [ ] **Step 2: Add preload bridge method in `src/main/preload.ts`**

Add to the `ElectronAPI` interface:

```typescript
  compileTrainingData: (sessionPaths: string[]) => Promise<{ success: boolean; outputDir?: string; error?: string }>;
```

Add to the `api` object:

```typescript
  compileTrainingData: (sessionPaths: string[]) => ipcRenderer.invoke('compile-training-data', sessionPaths),
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add src/main/index.ts src/main/preload.ts
git commit -m "feat: add IPC handler and preload bridge for training data compiler

Wires compileTrainingData through Electron IPC so the renderer can
trigger compilation. Resolves taxonomy directory for both dev and
packaged app contexts. Output goes to {outputDirectory}/training-output/."
```

---

### Task 5: Add compile training data button in UI

**Problem:** No UI trigger exists for the training compiler. Add a "Compile Training Data" button in the session details panel, next to the existing "Run Pipeline" button.

**Files:**
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Add compile state and handler**

Find the state declarations near line 123 and add:

```typescript
  const [compileStatus, setCompileStatus] = useState<'idle' | 'running' | 'complete' | 'error'>('idle');
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compileOutputDir, setCompileOutputDir] = useState<string | null>(null);
```

Add the handler function near the other handlers:

```typescript
  const handleCompileTraining = async () => {
    if (!selectedSession) return
    setCompileStatus('running')
    setCompileError(null)
    setCompileOutputDir(null)
    try {
      const result = await window.electronAPI.compileTrainingData([selectedSession.path])
      if (result.success) {
        setCompileStatus('complete')
        setCompileOutputDir(result.outputDir || null)
      } else {
        setCompileStatus('error')
        setCompileError(result.error || 'Unknown error')
      }
    } catch (err: any) {
      setCompileStatus('error')
      setCompileError(err.message || String(err))
    }
  }
```

- [ ] **Step 2: Add the compile button in the session detail panel**

Find the "Run Pipeline" button section (around line 673) and add the compile button immediately after the pipeline error div (after line 694):

```tsx
            {/* Training Compiler */}
            {sessionDetails?.pipeline?.patternsFound > 0 && (
              <div className="compile-section">
                {compileStatus === 'idle' || compileStatus === 'complete' || compileStatus === 'error' ? (
                  <button className="action-button compile-button" onClick={handleCompileTraining}>
                    {compileStatus === 'error' ? 'Retry Compile' : compileStatus === 'complete' ? 'Re-compile' : 'Compile Training Data'}
                  </button>
                ) : (
                  <button className="action-button compile-button" disabled>
                    Compiling...
                  </button>
                )}
                {compileStatus === 'error' && compileError && (
                  <div className="pipeline-error">Compile failed: {compileError}</div>
                )}
                {compileStatus === 'complete' && compileOutputDir && (
                  <div className="compile-success">
                    Training data compiled.{' '}
                    <button className="link-button" onClick={() => window.electronAPI.openFolder(compileOutputDir)}>
                      Open output
                    </button>
                  </div>
                )}
              </div>
            )}
```

- [ ] **Step 3: Add minimal styles for the compile button**

In `src/renderer/styles.css`, add at the end:

```css
.compile-section {
  margin-top: 8px;
}

.compile-button {
  background: var(--accent-secondary, #6366f1) !important;
}

.compile-success {
  color: var(--text-success, #22c55e);
  font-size: 12px;
  margin-top: 4px;
}

.compile-success .link-button {
  background: none;
  border: none;
  color: var(--accent-primary, #818cf8);
  cursor: pointer;
  text-decoration: underline;
  font-size: 12px;
  padding: 0;
}
```

- [ ] **Step 4: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/renderer/App.tsx src/renderer/styles.css
git commit -m "feat: add Compile Training Data button to session detail panel

Shows only when pipeline has completed (patterns found > 0). Handles
running/complete/error states with retry support and a link to open
the output directory."
```
