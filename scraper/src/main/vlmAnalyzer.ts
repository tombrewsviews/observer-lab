// src/main/vlmAnalyzer.ts
import { spawn, ChildProcessWithoutNullStreams } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'
import { FrameAnalysis, FrameContext, VlmStatus, PatternFactual, WindowError } from './types'
import { buildUnifiedPrompt, ABSENCE_TAXONOMY } from './vlmPrompts'
import { enrichFrameAnalysis } from './antiPatternDetector'
import { normalizeStyleFactual, normalizePatternFactual } from './schemaNormalizer'

/**
 * Persistent VLM server connection.
 *
 * Instead of spawning python3 per-call (which loads 32B model each time),
 * we start ONE server process that keeps the model in memory and serves
 * requests over stdin/stdout JSON-RPC.
 *
 * Performance: eliminates 2-5s model load per call → ~50ms overhead instead.
 */
class VlmServer {
  private process: ChildProcessWithoutNullStreams | null = null
  private model: string
  private nextId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private buffer = ''
  private ready = false
  private requestsSinceRestart = 0

  /** Restart the server every N requests to flush GPU state and prevent Metal crashes */
  static readonly GPU_FLUSH_INTERVAL = 40

  constructor(model: string) {
    this.model = model
  }

  async start(): Promise<void> {
    if (this.ready) return

    // In packaged app: extraResources copies to Contents/Resources/resources/
    // In dev: resources/ is in the project root
    const candidates = [
      path.join(process.resourcesPath || '', 'resources', 'vlm_server.py'),
      path.join(__dirname, '../../resources/vlm_server.py'),
      path.join(process.cwd(), 'resources', 'vlm_server.py'),
    ]
    const scriptPath = candidates.find(p => fs.existsSync(p))

    if (!scriptPath) {
      throw new Error(`VLM server script not found. Tried:\n${candidates.join('\n')}`)
    }

    return new Promise((resolve, reject) => {
      this.process = spawn('python3', ['-u', scriptPath], {
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      })

      // Handle stderr for logging
      this.process.stderr?.on('data', (data: Buffer) => {
        const msg = data.toString().trim()
        if (msg) log.info(`[VLM Server] ${msg}`)
      })

      // Handle stdout for JSON-RPC responses
      this.process.stdout?.on('data', (data: Buffer) => {
        this.buffer += data.toString()
        this.processBuffer()
      })

      let settled = false

      this.process.on('error', (err) => {
        log.error('VLM server process error:', err)
        this.ready = false
        if (!settled) { settled = true; reject(err) }
      })

      this.process.on('exit', (code) => {
        log.info(`VLM server exited with code ${code}`)
        this.ready = false
        // Reject all pending requests
        for (const [, pending] of this.pending) {
          pending.reject(new Error(`VLM server exited with code ${code}`))
        }
        this.pending.clear()
        if (!settled) { settled = true; reject(new Error(`VLM server exited during startup (code ${code})`)) }
      })

      // Send init message with model path
      const initMsg = JSON.stringify({ model: this.model }) + '\n'
      this.process.stdin?.write(initMsg)

      // Wait for ready response (id: 0)
      const timeout = setTimeout(() => {
        reject(new Error('VLM server startup timed out (5min)'))
        this.shutdown()
      }, 300000)

      this.pending.set(0, {
        resolve: (result) => {
          clearTimeout(timeout)
          if (settled) return
          settled = true
          if (result.status === 'ready') {
            this.ready = true
            log.info('VLM server ready:', result.model)
            resolve()
          } else {
            reject(new Error('VLM server failed to initialize'))
          }
        },
        reject: (err) => {
          clearTimeout(timeout)
          if (settled) return
          settled = true
          reject(err)
        },
      })
    })
  }

  private processBuffer(): void {
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() || '' // Keep incomplete line in buffer

    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const msg = JSON.parse(line)
        const pending = this.pending.get(msg.id)
        if (pending) {
          this.pending.delete(msg.id)
          if (msg.error) {
            pending.reject(new Error(msg.error))
          } else {
            pending.resolve(msg.result)
          }
        }
      } catch (err) {
        log.error('Failed to parse VLM server response:', line.slice(0, 200))
      }
    }
  }

  async request(method: string, params: Record<string, any> = {}): Promise<any> {
    if (!this.ready || !this.process) {
      throw new Error('VLM server not running')
    }

    this.requestsSinceRestart++

    const id = this.nextId++
    const msg = JSON.stringify({ id, method, params }) + '\n'

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`VLM request ${id} timed out (180s)`))
      }, 180000) // 3 minute timeout per request

      this.pending.set(id, {
        resolve: (result) => {
          clearTimeout(timeout)
          resolve(result)
        },
        reject: (err) => {
          clearTimeout(timeout)
          reject(err)
        },
      })

      this.process!.stdin?.write(msg)
    })
  }

  needsGpuFlush(): boolean {
    return this.requestsSinceRestart >= VlmServer.GPU_FLUSH_INTERVAL
  }

  /**
   * Gracefully restart the server to flush GPU/Metal state.
   * Prevents Metal command buffer exhaustion on sustained workloads.
   * Includes 10s cooldown to allow GPU resources to fully release.
   */
  async restart(): Promise<void> {
    log.info(`VLM server GPU flush: restarting after ${this.requestsSinceRestart} requests`)
    await this.shutdown()
    this.requestsSinceRestart = 0
    // Wait for GPU memory to release before restarting (prevents post-flush cluster crashes)
    await new Promise((r) => setTimeout(r, 10000))
    await this.start()
  }

  async shutdown(): Promise<void> {
    if (!this.process) return
    try {
      if (this.ready) {
        this.process.stdin?.write(JSON.stringify({ id: -1, method: 'shutdown' }) + '\n')
      }
    } catch {}
    // Give it 2 seconds to exit gracefully, then force kill
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.process?.kill('SIGKILL')
        resolve()
      }, 2000)
      this.process?.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    this.process = null
    this.ready = false
  }

  isReady(): boolean {
    return this.ready
  }
}

export class VlmAnalyzer {
  private model: string
  private server: VlmServer | null = null
  private status: VlmStatus = {
    state: 'idle',
    framesProcessed: 0,
    framesTotal: 0,
  }
  private cancelRequested = false
  private _windowErrors: WindowError[] = []

  constructor(model: string) {
    this.model = model
  }

  getStatus(): VlmStatus {
    return { ...this.status }
  }

  getWindowErrors(): WindowError[] {
    return [...this._windowErrors]
  }

  cancelBatch(): void {
    this.cancelRequested = true
  }

  async checkAvailability(): Promise<{ available: boolean; error?: string }> {
    const SPAWN_ENV = {
      ...process.env,
      PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
    }
    try {
      const { execFile } = require('child_process')
      const { promisify } = require('util')
      const execFileAsync = promisify(execFile)
      await execFileAsync('python3', ['-c', 'import mlx_vlm; print("ok")'], { env: SPAWN_ENV })
      return { available: true }
    } catch {
      return {
        available: false,
        error: 'mlx_vlm not installed. Run: pip install mlx-vlm',
      }
    }
  }

  private async ensureServer(): Promise<VlmServer> {
    if (this.server?.isReady()) return this.server
    // Old server is dead or doesn't exist — clean up and create fresh
    if (this.server) {
      await this.server.shutdown().catch(() => {})
      this.server = null
    }
    this.server = new VlmServer(this.model)
    await this.server.start()
    return this.server
  }

  async analyzeFrame(
    framePath: string,
    context: FrameContext,
    outputDir: string
  ): Promise<FrameAnalysis> {
    const startTime = Date.now()
    const frameId = path.basename(framePath, '.png')
    const server = await this.ensureServer()

    // Single unified prompt — pattern + style in one pass
    const prompt = buildUnifiedPrompt({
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

    const result = await server.request('analyze', {
      image: framePath,
      prompt,
      max_tokens: 4096,
    })

    const parsed = this.parseVlmOutput(result.output)

    // Detect parse failures — throw so retry loop can handle and log raw response
    if (parsed._parseError) {
      const err = new Error('VLM parse failure: ' + (parsed._rawResponse || '').slice(0, 200))
      ;(err as any).rawResponse = parsed._rawResponse || ''
      throw err
    }

    // Enrich absence observations with taxonomy signals
    const patternFactual = (parsed.pattern?.factual || parsed.factual || {}) as PatternFactual
    if (patternFactual.elementsAbsent) {
      for (const obs of patternFactual.elementsAbsent) {
        const match = ABSENCE_TAXONOMY.find((t) =>
          obs.type?.toLowerCase().includes(t.absent.toLowerCase().replace('no ', ''))
        )
        if (match) {
          obs.designSignal = match.designSignal
        }
      }
    }

    const analysis: FrameAnalysis = {
      frameId,
      patternFactual: normalizePatternFactual(parsed.pattern?.factual || parsed.factual || {}),
      patternPoetic: parsed.pattern?.poetic || parsed.poetic || {},
      styleFactual: normalizeStyleFactual(parsed.style?.factual || {}),
      stylePoetic: parsed.style?.poetic || {},
      devtoolsDetectedInFrame:
        (parsed.pattern?.factual || parsed.factual || {}).devtoolsDetectedInFrame || false,
      processingTimeMs: Date.now() - startTime,
      perceptualProfile: this.normalizePerceptualProfile(parsed.style?.factual?.perceptualProfile),
    }

    return enrichFrameAnalysis(analysis)
  }

  async analyzeBatch(
    frames: Array<{ framePath: string; context: FrameContext; windowId: string }>,
    outputDir: string,
    onProgress?: (status: VlmStatus) => void
  ): Promise<void> {
    this.cancelRequested = false
    this._windowErrors = []
    this.status = {
      state: 'processing',
      framesProcessed: 0,
      framesTotal: frames.length,
    }

    const patternDir = path.join(outputDir, 'analysis', 'pattern')
    const styleDir = path.join(outputDir, 'analysis', 'style')
    fs.mkdirSync(patternDir, { recursive: true })
    fs.mkdirSync(styleDir, { recursive: true })

    // Start the server (model loads once)
    try {
      await this.ensureServer()
    } catch (err) {
      this.status.state = 'idle'
      this.status.lastError = String(err)
      throw err
    }

    // Filter already-processed and deduplicate near-identical frames
    const toProcess: typeof frames = []
    const dupeMap: Array<{ frame: typeof frames[0]; copyFrom: string }> = []
    let skippedDupe = 0

    // Simple perceptual dedup: skip if frame file size is within 2% of previous
    // (consecutive screenshots of static content produce near-identical PNGs)
    let prevSize = 0
    let prevWindowId = ''

    for (const frame of frames) {
      if (this.cancelRequested) break

      // Skip already processed — but retry deferred infra failures
      const patternFile = path.join(patternDir, `${frame.windowId}.json`)
      if (fs.existsSync(patternFile)) {
        try {
          const existing = JSON.parse(fs.readFileSync(patternFile, 'utf-8'))
          if (existing._vlmDeferred) {
            log.info(`Retrying deferred window ${frame.windowId} (was: ${existing.reason})`)
            // Remove the deferred stub so it gets a fresh attempt
            fs.unlinkSync(patternFile)
          } else {
            this.status.framesProcessed++
            prevWindowId = frame.windowId
            continue
          }
        } catch {
          this.status.framesProcessed++
          prevWindowId = frame.windowId
          continue
        }
      }

      // Dedup by file size (fast, no image decoding needed)
      try {
        const stat = fs.statSync(frame.framePath)
        const sizeDiff = prevSize > 0 ? Math.abs(stat.size - prevSize) / prevSize : 1
        if (sizeDiff < 0.02 && prevSize > 0 && prevWindowId) {
          // Near-duplicate — record for copying analysis from previous frame
          skippedDupe++
          dupeMap.push({ frame, copyFrom: prevWindowId })
          this.status.framesProcessed++
          prevSize = stat.size
          // Don't update prevWindowId — keep referencing the last actually analyzed frame
          continue
        }
        prevSize = stat.size
      } catch {
        // If stat fails, process anyway
      }

      toProcess.push(frame)
      prevWindowId = frame.windowId
    }

    if (skippedDupe > 0) {
      log.info(`Skipped ${skippedDupe} near-duplicate frames (will copy analysis)`)
    }

    // Process frames sequentially with crash-resilient retry and periodic GPU flush
    const maxServerRestarts = 5
    const maxRetriesPerFrame = 3
    const rollingTimes: number[] = []
    let serverRestarts = 0
    const permanentlyFailed: string[] = []

    for (let i = 0; i < toProcess.length; i++) {
      if (this.cancelRequested) {
        this.status.state = 'idle'
        return
      }

      const frame = toProcess[i]

      // Periodic GPU flush — restart server to prevent Metal command buffer exhaustion
      if (this.server?.needsGpuFlush()) {
        try {
          await this.server.restart()
        } catch (err) {
          log.warn('GPU flush restart failed, will retry on next request:', err)
          this.server = null
        }
      }

      let succeeded = false
      let lastRawResponse = ''
      let lastErrMsg = ''

      for (let attempt = 1; attempt <= maxRetriesPerFrame; attempt++) {
        try {
          const analysis = await this.analyzeFrame(frame.framePath, frame.context, outputDir)

          // Validate response is not empty (VLM sometimes returns structurally valid but content-free JSON)
          const pf = analysis.patternFactual
          const isEmpty = (
            (!pf.elementsPresent || pf.elementsPresent.length === 0) &&
            (!pf.activeTransitions || pf.activeTransitions.length === 0) &&
            (!pf.elementsAbsent || pf.elementsAbsent.length === 0)
          )
          if (isEmpty) {
            log.warn(`VLM returned empty analysis for ${frame.windowId} (attempt ${attempt}/${maxRetriesPerFrame}) — treating as failure`)
            lastErrMsg = 'VLM returned structurally valid JSON but with zero content (all arrays empty)'
            // Brief backoff then retry
            await new Promise((r) => setTimeout(r, 2000 * attempt))
            continue
          }

          // Write results immediately (crash recovery)
          fs.writeFileSync(
            path.join(patternDir, `${frame.windowId}.json`),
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
                vocabularyProfile: analysis.vocabularyProfile,
                perceptualProfile: analysis.perceptualProfile,
              },
              null,
              2
            )
          )

          rollingTimes.push(analysis.processingTimeMs)
          if (rollingTimes.length > 10) rollingTimes.shift()
          succeeded = true
          break
        } catch (err) {
          const errMsg = String(err)
          lastErrMsg = errMsg
          // Capture raw VLM response if available (from parse failures)
          if ((err as any)?.rawResponse) {
            lastRawResponse = (err as any).rawResponse
          }
          log.error(`VLM analysis failed for ${frame.windowId} (attempt ${attempt}/${maxRetriesPerFrame}):`, errMsg)
          this.status.lastError = errMsg

          // Server crashed — restart it before retrying
          if (errMsg.includes('exited') || errMsg.includes('not running') || errMsg.includes('timed out')) {
            if (serverRestarts >= maxServerRestarts) {
              log.error(`VLM server has restarted ${serverRestarts} times — aborting remaining frames`)
              this.status.state = 'idle'
              this.status.lastError = `VLM server crashed ${serverRestarts} times, aborting batch`
              return
            }

            serverRestarts++
            // Longer cooldown after timeout — Metal GPU buffers need ~30s to fully
            // drain after a 180s stuck request. 15s is enough for a clean flush but
            // not for crash recovery (caused w_0085–w_0114 cascade).
            const isTimeout = errMsg.includes('timed out')
            const cooldownMs = isTimeout ? 30000 : 15000
            log.info(`VLM server crashed — restarting (restart ${serverRestarts}/${maxServerRestarts}), waiting ${cooldownMs / 1000}s for GPU cooldown...`)

            // Clean up dead server
            if (this.server) {
              await this.server.shutdown().catch(() => {})
              this.server = null
            }

            // Wait for GPU resources to be released
            await new Promise((r) => setTimeout(r, cooldownMs))

            try {
              await this.ensureServer()

              // Stabilization check — confirm the server is genuinely ready
              const srv = this.server as VlmServer | null
              if (srv?.isReady()) {
                log.info('VLM server restarted and ready, resuming batch')
              } else {
                log.warn('VLM server not ready after restart, waiting 5s more...')
                await new Promise((r) => setTimeout(r, 5000))
                const srv2 = this.server as VlmServer | null
                if (!srv2?.isReady()) {
                  log.error('VLM server still not ready after extended wait — will attempt frame anyway')
                } else {
                  log.info('VLM server stabilized after extended wait')
                }
              }
            } catch (restartErr) {
              log.error('VLM server failed to restart:', restartErr)
            }
          } else {
            // Non-crash error (parse failure, etc) — brief backoff
            const delayMs = 2000 * attempt
            await new Promise((r) => setTimeout(r, delayMs))
          }
        }
      }

      if (!succeeded) {
        permanentlyFailed.push(frame.windowId)
        log.error(`All retries exhausted for ${frame.windowId} — writing stub file`)

        // Classify the error
        const lastErr = lastErrMsg || this.status.lastError || ''
        let errorType: WindowError['errorType'] = 'unknown'
        let message = `Analysis failed after ${maxRetriesPerFrame} attempts`
        if (lastErr.includes('exited') || lastErr.includes('not running')) {
          errorType = 'vlm_crash'
          message = 'VLM server crashed during analysis'
        } else if (lastErr.includes('timed out')) {
          errorType = 'vlm_timeout'
          message = 'VLM timed out — frame content may be too complex for model'
        } else if (lastErr.includes('parse') || lastErr.includes('JSON') || lastErr.includes('SyntaxError')) {
          errorType = 'vlm_parse'
          message = 'VLM returned unparseable output'
        } else if (lastErr.includes('zero content') || lastErr.includes('all arrays empty')) {
          errorType = 'vlm_parse'
          message = 'VLM returned empty analysis (all-empty arrays)'
        } else if (lastErr.includes('Unexpected token') || lastErr.includes('position 0') ||
                   lastErr.includes('Traceback') || lastErr.includes('EPIPE') ||
                   lastErr.includes('write EPIPE')) {
          errorType = 'vlm_buffer_corrupt'
          message = 'VLM stdout corrupted after crash — infrastructure failure, not content'
        } else if (!fs.existsSync(frame.framePath)) {
          errorType = 'frame_missing'
          message = `Frame file not found: ${path.basename(frame.framePath)}`
        }

        const windowError: WindowError = {
          windowId: frame.windowId,
          step: 'vlm',
          errorType,
          message,
          recoverable: errorType !== 'frame_missing',
        }
        this._windowErrors.push(windowError)

        // Infrastructure failures (GPU crash cascade, corrupted stdout) CAN succeed
        // on a clean retry. Only content failures (timeout on same frame repeatedly,
        // parse errors from model output) are truly unanalyzable.
        const isInfraFailure = errorType === 'vlm_buffer_corrupt' ||
          errorType === 'unknown' ||
          (errorType === 'vlm_crash' && serverRestarts >= maxServerRestarts)

        fs.writeFileSync(
          path.join(patternDir, `${frame.windowId}.json`),
          JSON.stringify({
            _vlmUnanalyzable: !isInfraFailure,  // content failures = permanent skip
            _vlmDeferred: isInfraFailure,        // infra failures = retry on next run
            reason: errorType,
            attempts: maxRetriesPerFrame,
            timestamp: new Date().toISOString(),
          }, null, 2)
        )

        // Write detailed error to analysis/errors/ for post-mortem
        const errorsDir = path.join(outputDir, 'analysis', 'errors')
        fs.mkdirSync(errorsDir, { recursive: true })
        fs.writeFileSync(
          path.join(errorsDir, `${frame.windowId}.json`),
          JSON.stringify({
            ...windowError,
            attempts: maxRetriesPerFrame,
            lastError: lastErr,
            lastRawResponse: lastRawResponse || null,
            timestamp: new Date().toISOString(),
            framePath: frame.framePath,
            frameExists: fs.existsSync(frame.framePath),
            frameSize: fs.existsSync(frame.framePath)
              ? fs.statSync(frame.framePath).size
              : null,
          }, null, 2)
        )
      }

      this.status.framesProcessed++

      // Compute ETA from rolling average
      if (rollingTimes.length > 0) {
        const avgMs = rollingTimes.reduce((a, b) => a + b, 0) / rollingTimes.length
        const remaining = this.status.framesTotal - this.status.framesProcessed
        this.status.estimatedRemainingMs = Math.round(avgMs * remaining)
        this.status.avgFrameMs = Math.round(avgMs)
      }

      if (onProgress) onProgress(this.getStatus())
    }

    if (permanentlyFailed.length > 0) {
      log.warn(`Batch complete with ${permanentlyFailed.length} permanently failed frames: ${permanentlyFailed.join(', ')}`)
    }
    if (serverRestarts > 0) {
      log.info(`VLM server was restarted ${serverRestarts} times during batch processing`)
    }

    // Copy analysis files for deduped frames
    for (const { frame, copyFrom } of dupeMap) {
      try {
        const srcPattern = path.join(patternDir, `${copyFrom}.json`)
        const srcStyle = path.join(styleDir, `${copyFrom}.json`)
        if (fs.existsSync(srcPattern)) {
          fs.copyFileSync(srcPattern, path.join(patternDir, `${frame.windowId}.json`))
        }
        if (fs.existsSync(srcStyle)) {
          fs.copyFileSync(srcStyle, path.join(styleDir, `${frame.windowId}.json`))
        }
      } catch (err) {
        log.warn(`Failed to copy analysis for deduped frame ${frame.windowId}:`, err)
      }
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
    const server = await this.ensureServer()
    const result = await server.request('analyze', {
      prompt,
      max_tokens: 2048,
    })
    return this.parseVlmOutput(result.output)
  }

  /**
   * Batch text-only analysis — process multiple prompts efficiently.
   */
  async analyzeTextBatch(
    items: Array<{ id: string; prompt: string }>
  ): Promise<Map<string, Record<string, any>>> {
    const server = await this.ensureServer()
    const results = new Map<string, Record<string, any>>()

    for (const item of items) {
      try {
        const result = await server.request('analyze', {
          prompt: item.prompt,
          max_tokens: 2048,
        })
        results.set(item.id, this.parseVlmOutput(result.output))
      } catch (err) {
        log.error(`Text analysis failed for ${item.id}:`, err)
        results.set(item.id, {})
      }
    }

    return results
  }

  /**
   * Shut down the VLM server. Call when pipeline is done.
   */
  async shutdown(): Promise<void> {
    if (this.server) {
      await this.server.shutdown()
      this.server = null
    }
  }

  /**
   * Normalize perceptual profile — VLM may return a string or an object.
   */
  private normalizePerceptualProfile(raw: any): any {
    if (!raw) return undefined
    if (typeof raw === 'string') {
      // VLM returned just the dominant principle name as a string
      return { dominantPrinciple: raw.toLowerCase().replace(/\s+/g, '_') }
    }
    if (typeof raw === 'object' && raw.dominantPrinciple) {
      return raw
    }
    // Try to extract a dominant principle from any object shape
    if (typeof raw === 'object') {
      // Find the key with the highest score, or just return as-is
      return { dominantPrinciple: null, ...raw }
    }
    return undefined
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
      const jsonStr = this.extractFirstJsonObject(cleaned)
      if (jsonStr) {
        try {
          return JSON.parse(jsonStr)
        } catch {}
      }
      log.error('Failed to parse VLM output:', cleaned.slice(0, 500))
      // Return empty object with _parseError flag so callers can detect and handle
      return { _parseError: true, _rawResponse: cleaned }
    }
  }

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
}
