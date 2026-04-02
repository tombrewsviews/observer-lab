// src/main/pipelineRunner.ts
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { BrowserWindow } from 'electron'
import {
  PipelineStatus,
  BatchPipelineStatus,
  TimelineWindow,
  FrameAnalysis,
  TranscriptSegment,
  TimestampedFrame,
  BrowserEvent,
  SessionEventStream,
  AppSettings,
} from './types'
import { NarrationTranscriber } from './narrationTranscriber'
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
  private batchStatus: BatchPipelineStatus = {
    state: 'idle',
    totalSessions: 0,
    completedSessions: 0,
    failedSessions: 0,
    currentSessionPath: null,
    currentSession: null,
    currentPipelineStatus: null,
    results: [],
  }
  private batchCancelRequested = false

  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window
  }

  getStatus(): PipelineStatus {
    return { ...this.status }
  }

  getBatchStatus(): BatchPipelineStatus {
    return {
      ...this.batchStatus,
      currentPipelineStatus: this.batchStatus.state === 'running' ? this.getStatus() : null,
      results: [...this.batchStatus.results],
    }
  }

  cancel(): void {
    if (this.vlmAnalyzer) {
      this.vlmAnalyzer.cancelBatch()
    }
    this.status.state = 'cancelled'
    this.batchCancelRequested = true
    this.emitStatus()
    if (this.batchStatus.state === 'running') {
      this.batchStatus.state = 'cancelled'
      this.emitBatchStatus()
    }
  }

  /**
   * Run pipeline on multiple sessions sequentially.
   * VLM server stays loaded across sessions for efficiency.
   */
  async runBatch(sessionPaths: string[], settings: AppSettings): Promise<void> {
    this.batchCancelRequested = false
    this.batchStatus = {
      state: 'running',
      totalSessions: sessionPaths.length,
      completedSessions: 0,
      failedSessions: 0,
      currentSessionPath: null,
      currentSession: null,
      currentPipelineStatus: null,
      results: [],
    }
    this.emitBatchStatus()

    log.info(`Batch pipeline starting: ${sessionPaths.length} sessions`)

    for (const sessionPath of sessionPaths) {
      if (this.batchCancelRequested) {
        log.info('Batch pipeline cancelled')
        this.batchStatus.state = 'cancelled'
        this.emitBatchStatus()
        return
      }

      const domain = path.basename(sessionPath)
      this.batchStatus.currentSessionPath = sessionPath
      this.batchStatus.currentSession = domain
      this.emitBatchStatus()

      try {
        await this.run(sessionPath, settings)
        this.batchStatus.completedSessions++
        this.batchStatus.results.push({ sessionPath, domain, status: 'complete' })
        log.info(`Batch: completed ${domain} (${this.batchStatus.completedSessions}/${this.batchStatus.totalSessions})`)
      } catch (err) {
        this.batchStatus.failedSessions++
        this.batchStatus.results.push({ sessionPath, domain, status: 'error', error: String(err) })
        log.error(`Batch: failed ${domain}:`, err)
      }

      this.emitBatchStatus()
    }

    this.batchStatus.state = 'complete'
    this.batchStatus.currentSessionPath = null
    this.batchStatus.currentSession = null
    this.emitBatchStatus()
    log.info(`Batch pipeline complete: ${this.batchStatus.completedSessions} succeeded, ${this.batchStatus.failedSessions} failed`)
  }

  async run(sessionPath: string, settings: AppSettings): Promise<void> {
    // Reset status for fresh run
    this.status = {
      state: 'running',
      sessionPath,
      currentStep: null,
      startedAt: Date.now(),
      stepProgress: {
        step1: 'pending',
        step2: 'pending',
        step3: 'pending',
        step4: 'pending',
        step5: 'pending',
      },
    }
    this.vlmAnalyzer = null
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

      // Step 6: Prepare enrichment directory for engine consumption
      this.prepareEnrichmentDirectory(sessionPath)

      this.status.state = 'complete'
      this.status.completedAt = Date.now()
    } catch (err) {
      log.error('Pipeline error:', err)
      this.status.state = 'error'
      this.status.error = String(err)
      this.status.completedAt = Date.now()
    } finally {
      // Shut down VLM server to free memory
      if (this.vlmAnalyzer) {
        await this.vlmAnalyzer.shutdown().catch((e) => log.warn('VLM shutdown error:', e))
      }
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

    // Frame sampling — pick frames at configured interval from raw_frames
    const framesDir = path.join(sessionPath, 'frames')
    if (!fs.existsSync(framesDir) || fs.readdirSync(framesDir).length === 0) {
      tasks.push(
        (async () => {
          const rawFramesDir = path.join(sessionPath, 'recording', 'raw_frames')
          if (!fs.existsSync(rawFramesDir)) return

          const rawFiles = fs.readdirSync(rawFramesDir)
            .filter(f => f.endsWith('.png') || f.endsWith('.jpg'))
            .sort()
          if (rawFiles.length === 0) return

          log.info(`Sampling ${rawFiles.length} raw frames at ${settings.frameInterval}s interval`)
          if (!fs.existsSync(framesDir)) {
            fs.mkdirSync(framesDir, { recursive: true })
          }

          // Load timestamps to calculate real intervals
          const tsPath = path.join(sessionPath, 'recording', 'frame-timestamps.json')
          let timestamps: { frame: number; timestamp: number }[] = []
          if (fs.existsSync(tsPath)) {
            try { timestamps = JSON.parse(fs.readFileSync(tsPath, 'utf-8')) } catch {}
          }

          const intervalMs = settings.frameInterval * 1000
          let lastPickedMs = -Infinity
          let picked = 0

          for (let i = 0; i < rawFiles.length; i++) {
            const ts = timestamps[i]?.timestamp || 0
            const relativeMs = timestamps.length > 0
              ? ts - (timestamps[0]?.timestamp || 0)
              : i * 200 // estimate at 5fps if no timestamps

            if (relativeMs - lastPickedMs >= intervalMs || i === 0) {
              const ext = rawFiles[i].endsWith('.jpg') ? '.jpg' : '.png'
              const destName = `frame_${relativeMs}${ext}`
              fs.copyFileSync(
                path.join(rawFramesDir, rawFiles[i]),
                path.join(framesDir, destName)
              )
              lastPickedMs = relativeMs
              picked++
            }
          }
          log.info(`Sampled ${picked} frames from ${rawFiles.length} raw frames`)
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
      const windows: TimelineWindow[] = JSON.parse(fs.readFileSync(windowsPath, 'utf-8'))
      // Validate for absolute paths from a different machine
      if (windows.length > 0 && windows[0].representativeFrame) {
        const firstPath = windows[0].representativeFrame
        if (path.isAbsolute(firstPath) && !fs.existsSync(firstPath)) {
          log.warn(
            'Frame paths appear to be absolute and from a different machine. ' +
            'Run path migration or re-run Step 2. Attempting auto-migration...'
          )
          this.migrateAbsolutePaths(sessionPath, windows)
          fs.writeFileSync(windowsPath, JSON.stringify(windows, null, 2))
        }
      }
      return windows
    }

    this.status.currentStep = 2
    this.status.stepProgress.step2 = 'running'
    this.emitStatus()

    // Load inputs
    const frames = this.loadFrames(sessionPath)
    const events = this.loadEvents(sessionPath)
    const transcript = this.loadTranscript(sessionPath)

    // Assemble (pass sessionPath so frame paths are stored as relative)
    const assembler = new TimelineAssembler(settings.windowDurationS)
    const windows = assembler.assemble(frames, events, transcript, sessionPath)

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

    // Prepare batch — resolve relative paths to absolute for VLM processing
    const resolveFramePath = (p: string): string =>
      path.isAbsolute(p) ? p : path.join(sessionPath, p)

    const batch = windows
      .filter((w) => w.representativeFrame && !w.skippable)
      .map((w) => ({
        framePath: resolveFramePath(w.representativeFrame),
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

    // Track analyzable vs skipped window counts
    const skippedFrames = windows.length - batch.length

    // Run batch (sequential, writes to disk incrementally)
    await this.vlmAnalyzer.analyzeBatch(batch, sessionPath, (status) => {
      this.status.vlmStatus = {
        ...status,
        analyzableFrames: batch.length,
        skippedFrames,
      }
      this.emitStatus()
    })

    // Collect window errors from VLM processing
    const windowErrors = this.vlmAnalyzer.getWindowErrors()
    if (windowErrors.length > 0) {
      this.status.windowErrors = [
        ...(this.status.windowErrors || []),
        ...windowErrors,
      ]
    }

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
    if (this.vlmAnalyzer) {
      compiler.setVlmAnalyzer(this.vlmAnalyzer)
    }
    const catalogs = await compiler.compile(windows, vlmResults, alignments)
    compiler.saveCatalogs(catalogs, sessionPath)

    // Mark complete before writing metadata so the status is accurate
    this.status.stepProgress.step5 = 'complete'

    // Write session metadata for engine consumption
    this.writeSessionMetadata(sessionPath, windows, catalogs, alignments)

    this.emitStatus()
  }

  private writeSessionMetadata(
    sessionPath: string,
    windows: TimelineWindow[],
    catalogs: import('./types').SessionCatalogs,
    alignments: import('./types').AlignmentRecord[]
  ): void {
    const parts = sessionPath.replace(/\/$/, '').split(path.sep)
    const datePattern = /^\d{4}-\d{2}-\d{2}$/
    let sessionDate = 'unknown'
    let domain = 'unknown'
    for (let i = parts.length - 1; i >= 0; i--) {
      if (datePattern.test(parts[i])) {
        sessionDate = parts[i]
        if (i + 1 < parts.length) domain = parts[i + 1]
        break
      }
    }

    const durationS = this.status.completedAt && this.status.startedAt
      ? Math.round((this.status.completedAt - this.status.startedAt) / 1000)
      : 0

    // Compute quality tier counts
    const gold = catalogs.quality.filter((q) => q.qualityTier === 'gold').length
    const silver = catalogs.quality.filter((q) => q.qualityTier === 'silver').length
    const bronze = catalogs.quality.filter((q) => q.qualityTier === 'bronze').length

    // Compute slop score distribution
    const slopScores = catalogs.quality
      .filter((q) => q.slopScore != null)
      .map((q) => q.slopScore!)
    const slopDistribution = slopScores.length > 0 ? {
      min: Math.min(...slopScores),
      max: Math.max(...slopScores),
      mean: slopScores.reduce((a, b) => a + b, 0) / slopScores.length,
      uniqueCount: new Set(slopScores).size,
      nullCount: catalogs.quality.filter((q) => q.slopScore == null).length,
    } : undefined

    const analyzableWindows = windows.filter((w) => !w.skippable)
    const analyzableWindowCount = analyzableWindows.length

    // Determine which windows were actually analyzed by checking for output files
    const patternDir = path.join(sessionPath, 'analysis', 'pattern')
    const analyzedWindowIds = new Set<string>()
    if (fs.existsSync(patternDir)) {
      for (const f of fs.readdirSync(patternDir)) {
        if (f.endsWith('.json')) analyzedWindowIds.add(f.replace('.json', ''))
      }
    }
    const skippedWindows = analyzableWindows
      .filter((w) => !analyzedWindowIds.has(w.windowId))
      .map((w) => w.windowId)

    // Mark vlmAnalysis as 'partial' when analyzable windows were skipped
    const vlmAnalysisState = skippedWindows.length > 0 && this.status.stepProgress.step3 === 'complete'
      ? 'partial' as const
      : this.status.stepProgress.step3 as 'complete' | 'partial' | 'error' | 'skipped'

    const metadata: import('./types').SessionMetadata = {
      scraperVersion: '1.0.0',
      catalogSchemaVersion: '2.0.0',
      sessionDate,
      domain,
      capturedAt: new Date().toISOString(),
      durationS,
      windowCount: windows.length,
      analyzableWindowCount,
      pipelineSteps: {
        transcription: this.status.stepProgress.step1 as 'complete' | 'partial' | 'error' | 'skipped',
        frameExtraction: this.status.stepProgress.step1 as 'complete' | 'partial' | 'error' | 'skipped',
        vlmAnalysis: vlmAnalysisState,
        alignment: this.status.stepProgress.step4 as 'complete' | 'partial' | 'error' | 'skipped',
        catalogCompilation: this.status.stepProgress.step5 as 'complete' | 'partial' | 'error' | 'skipped',
        enrichmentPrep: 'complete',
      },
      skippedWindows: skippedWindows.length > 0
        ? (skippedWindows.length <= 50 ? skippedWindows : [...skippedWindows.slice(0, 50), `...and ${skippedWindows.length - 50} more`])
        : undefined,
      counts: {
        patterns: catalogs.patterns.length,
        styles: catalogs.styles.length,
        quality: catalogs.quality.length,
        events: catalogs.events.length,
        alignments: alignments.length,
      },
      qualityTierCounts: { gold, silver, bronze },
      slopDistribution,
    }

    fs.writeFileSync(
      path.join(sessionPath, 'metadata.json'),
      JSON.stringify(metadata, null, 2)
    )
  }

  /**
   * Prepare the enrichment directory structure for engine-side processing.
   * The engine's enrichment engines (comparison, implementation, contrastive)
   * will populate these files during Phase 2 processing.
   */
  private prepareEnrichmentDirectory(sessionPath: string): void {
    const enrichmentDir = path.join(sessionPath, 'enrichment')
    fs.mkdirSync(enrichmentDir, { recursive: true })

    // Write a manifest that tells the engine what's available for enrichment
    const manifest = {
      version: '1.0.0',
      preparedAt: new Date().toISOString(),
      scraperPipelineComplete: true,
      availableInputs: {
        catalogs: fs.existsSync(path.join(sessionPath, 'catalogs', 'patterns.json')),
        alignment: fs.existsSync(path.join(sessionPath, 'alignment', 'alignment.json')),
        timeline: fs.existsSync(path.join(sessionPath, 'timeline', 'windows.json')),
        analysis: fs.existsSync(path.join(sessionPath, 'analysis', 'pattern')),
      },
      enrichmentStatus: {
        comparisons: 'pending',  // engine fills: comparisons.json
        implementations: 'pending', // engine fills: implementations.json
        contrasts: 'pending',    // engine fills: contrasts.json
        hardNegatives: 'pending', // engine fills: hardNegatives.json
        narrative: 'pending',    // engine fills: ../narrative.json
      },
    }

    fs.writeFileSync(
      path.join(enrichmentDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2)
    )

    log.info(`Enrichment directory prepared at ${enrichmentDir}`)
  }

  // ─── Helpers ───

  /**
   * Migrate absolute frame paths in windows to relative paths.
   * Handles sessions copied from another machine where absolute paths no longer resolve.
   */
  private migrateAbsolutePaths(sessionPath: string, windows: TimelineWindow[]): void {
    let migratedCount = 0
    for (const w of windows) {
      if (w.representativeFrame && path.isAbsolute(w.representativeFrame)) {
        // Try to find the frame file relative to session path
        const basename = path.basename(w.representativeFrame)
        const parentDir = path.basename(path.dirname(w.representativeFrame))
        const relativePath = path.join(parentDir, basename)
        if (fs.existsSync(path.join(sessionPath, relativePath))) {
          w.representativeFrame = relativePath
          migratedCount++
        } else {
          w.representativeFrame = ''
        }
      }
      w.frameFiles = w.frameFiles.map((fp) => {
        if (path.isAbsolute(fp)) {
          const basename = path.basename(fp)
          const parentDir = path.basename(path.dirname(fp))
          const relativePath = path.join(parentDir, basename)
          return fs.existsSync(path.join(sessionPath, relativePath)) ? relativePath : ''
        }
        return fp
      }).filter(Boolean)
    }
    log.info(`Migrated ${migratedCount} absolute paths to relative`)
  }

  private isStepComplete(sessionPath: string, step: number): boolean {
    switch (step) {
      case 1:
        // Frames are required; transcript is optional (no audio → no transcript)
        return (
          fs.existsSync(path.join(sessionPath, 'frames')) &&
          fs.readdirSync(path.join(sessionPath, 'frames')).length > 0
        )
      case 2: {
        const windowsFile = path.join(sessionPath, 'timeline', 'windows.json')
        if (!fs.existsSync(windowsFile)) return false
        // Re-assemble if transcript exists but windows lack narration
        const hasTranscript = ['transcript/transcript.json', 'narration/transcript.json']
          .some(p => fs.existsSync(path.join(sessionPath, p)))
        if (hasTranscript) {
          try {
            const wins = JSON.parse(fs.readFileSync(windowsFile, 'utf-8'))
            const anyNarration = wins.some((w: any) => w.narration?.text)
            if (!anyNarration) return false // Force re-assembly to pick up transcript
          } catch { return false }
        }
        return true
      }
      case 3: {
        const patternDir = path.join(sessionPath, 'analysis', 'pattern')
        const windowsPath = path.join(sessionPath, 'timeline', 'windows.json')
        if (!fs.existsSync(patternDir) || !fs.existsSync(windowsPath)) return false
        try {
          const windows = JSON.parse(fs.readFileSync(windowsPath, 'utf-8'))
          // Count windows that have representative frames (empty frames = no analysis needed)
          const analyzableCount = windows.filter((w: any) => w.representativeFrame).length
          const patternCount = fs.readdirSync(patternDir).filter((f: string) => f.endsWith('.json')).length
          return patternCount >= analyzableCount
        } catch {
          return false
        }
      }
      case 4: {
        const alignFile = path.join(sessionPath, 'alignment', 'alignment.json')
        if (!fs.existsSync(alignFile)) return false
        // Re-run alignment if file exists but is empty and windows have narration
        try {
          const alignData = JSON.parse(fs.readFileSync(alignFile, 'utf-8'))
          if (Array.isArray(alignData) && alignData.length === 0) {
            const wPath = path.join(sessionPath, 'timeline', 'windows.json')
            if (fs.existsSync(wPath)) {
              const wins = JSON.parse(fs.readFileSync(wPath, 'utf-8'))
              const hasNarration = wins.some((w: any) => w.narration?.text)
              if (hasNarration) return false // Force re-run with narrated windows
            }
          }
        } catch { return false }
        return true
      }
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

    // Try to load v1 frame timestamps
    let v1Timestamps: Record<string, number> | null = null
    const tsPath = path.join(sessionPath, 'recording', 'frame-timestamps.json')
    if (fs.existsSync(tsPath)) {
      try {
        v1Timestamps = JSON.parse(fs.readFileSync(tsPath, 'utf-8'))
      } catch {
        v1Timestamps = null
      }
    }

    const files = fs.readdirSync(framesDir)
      .filter((f) => (f.endsWith('.png') || f.endsWith('.jpg'))
        // Exclude auxiliary files (downscaled copies, thumbnails) that may have been
        // created by operators or data-fix scripts — only original recording frames
        && !f.includes('_small') && !f.includes('_thumb') && !f.includes('_resized'))
      .sort()

    return files
      .map((f, index) => {
        // Try v2 timestamp naming: frame_2000.png/jpg or frame_3100_evt.png/jpg
        const v2Match = f.match(/frame_(\d+)(_evt)?\.(png|jpg)/)
        if (v2Match) {
          return {
            path: path.join(framesDir, f),
            timestampMs: parseInt(v2Match[1], 10),
            isEventBoundary: f.includes('_evt'),
          }
        }

        // Fall back to v1 sequential naming: 00001.png
        // Use frame-timestamps.json if available, otherwise estimate from index
        const timestampMs =
          v1Timestamps && v1Timestamps[f] != null
            ? v1Timestamps[f]
            : index * 1000
        return {
          path: path.join(framesDir, f),
          timestampMs,
          isEventBoundary: false,
        }
      })
      .sort((a, b) => a.timestampMs - b.timestampMs)
  }

  private loadEvents(sessionPath: string): BrowserEvent[] {
    // Try v2 browser_events.json first
    const v2Path = path.join(sessionPath, 'events', 'browser_events.json')
    if (fs.existsSync(v2Path)) {
      const data = JSON.parse(fs.readFileSync(v2Path, 'utf-8'))
      const events = data.events || data
      if (Array.isArray(events) && events.length > 0) {
        return events
      }
    }

    // Fall back to v1 interaction data
    log.info('No v2 browser events found, falling back to v1 interaction data')
    const events: BrowserEvent[] = []

    const eventsPath = path.join(sessionPath, 'interactions', 'events.json')
    if (fs.existsSync(eventsPath)) {
      const v1Events = JSON.parse(fs.readFileSync(eventsPath, 'utf-8'))
      if (Array.isArray(v1Events)) {
        for (const e of v1Events) {
          events.push({
            t: (e.elapsed_ms || e.elapsedMs || 0) / 1000,
            type: e.type || 'interaction',
            ...e,
          })
        }
      }
    }

    // Also load visibility events as intersection proxies
    const visPath = path.join(sessionPath, 'interactions', 'visibility-events.json')
    if (fs.existsSync(visPath)) {
      const vis = JSON.parse(fs.readFileSync(visPath, 'utf-8'))
      if (Array.isArray(vis)) {
        for (const v of vis) {
          events.push({
            t: (v.elapsed_ms || v.elapsedMs || 0) / 1000,
            type: v.entering ? 'intersection_fire' : 'intersection_leave',
            target_selector: v.selector || v.element,
            ...v,
          })
        }
      }
    }

    return events.sort((a, b) => a.t - b.t)
  }

  private loadTranscript(sessionPath: string): TranscriptSegment[] {
    for (const p of ['transcript/transcript.json', 'narration/transcript.json']) {
      const fullPath = path.join(sessionPath, p)
      if (fs.existsSync(fullPath)) {
        const data = JSON.parse(fs.readFileSync(fullPath, 'utf-8'))
        // Handle array format
        if (Array.isArray(data)) return data
        // Handle {segments: [...]} format (mlx_whisper / openai-whisper)
        if (data.segments?.length) return data.segments
        // Handle whisper-cli (whisper.cpp) format: {transcription: [{offsets: {from, to}, text}]}
        if (data.transcription?.length) {
          return data.transcription.map((entry: any, i: number) => ({
            id: i,
            start: (entry.offsets?.from ?? 0) / 1000,
            end: (entry.offsets?.to ?? 0) / 1000,
            text: (entry.text || '').trim(),
            words: entry.tokens?.map((tok: any) => ({
              word: tok.text || '',
              start: (tok.offsets?.from ?? 0) / 1000,
              end: (tok.offsets?.to ?? 0) / 1000,
              probability: tok.p ?? undefined,
            })) || [],
          }))
        }
        return []
      }
    }
    return []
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

        // Skip permanently unanalyzable windows (content failures).
        // Deferred windows (_vlmDeferred) are infra failures that should be retried.
        if (pattern._vlmUnanalyzable && !pattern._vlmDeferred) {
          log.info(`Skipping unanalyzable window ${window.windowId} (reason: ${pattern.reason})`)
          continue
        }
        if (pattern._vlmDeferred) {
          log.info(`Skipping deferred window ${window.windowId} — will retry in VLM step (reason: ${pattern.reason})`)
          continue
        }

        const style = JSON.parse(fs.readFileSync(styleFile, 'utf-8'))

        results.set(window.windowId, {
          frameId: window.windowId,
          patternFactual: pattern.patternFactual || {},
          patternPoetic: pattern.patternPoetic || {},
          styleFactual: style.styleFactual || {},
          stylePoetic: style.stylePoetic || {},
          devtoolsDetectedInFrame: pattern.devtoolsDetectedInFrame || false,
          processingTimeMs: 0,
          vocabularyProfile: style.vocabularyProfile,
          perceptualProfile: style.perceptualProfile,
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

  private emitBatchStatus(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('batch-pipeline-status-update', this.getBatchStatus())
    }
  }
}
