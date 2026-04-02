import { spawn, type ChildProcess } from 'node:child_process'
import * as path from 'node:path'
import * as readline from 'node:readline'
import { createLogger } from '../util/logger.js'
import type { BenchmarkConfig, BenchmarkReport, BenchmarkMetrics } from '../types/scoring.js'

const log = createLogger('benchmarkRunner')

/**
 * Orchestrates benchmark evaluation by spawning the Python benchmark script.
 */
export class BenchmarkRunner {
  private process: ChildProcess | null = null
  private requestId = 0
  private pendingRequests = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >()
  private rl: readline.Interface | null = null

  /**
   * Start the Python benchmark subprocess.
   */
  async start(): Promise<void> {
    const scriptPath = path.resolve(
      import.meta.dirname ?? __dirname,
      '../../scripts/benchmark_eval.py'
    )

    this.process = spawn('python3', [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    })

    this.process.stderr?.on('data', (data: Buffer) => {
      log.info({ stderr: data.toString().trim() }, 'Python benchmark')
    })

    this.process.on('exit', (code) => {
      log.info({ code }, 'Benchmark subprocess exited')
      this.process = null
    })

    this.rl = readline.createInterface({ input: this.process.stdout! })
    this.rl.on('line', (line: string) => {
      this.handleResponse(line)
    })

    const ready = await this.send('ping')
    if (ready !== 'pong') {
      throw new Error('Benchmark subprocess failed to start')
    }

    log.info('Benchmark subprocess started')
  }

  /**
   * Run a benchmark evaluation.
   */
  async runBenchmark(config: BenchmarkConfig): Promise<BenchmarkReport> {
    if (!this.process) throw new Error('Benchmark runner not started')

    const result = (await this.send('evaluate', {
      eval_set_path: config.evalSetPath,
      base_model: config.baseModelPath,
      lora_adapter: config.loraAdapterPath,
      benchmark_type: config.benchmarkType,
    })) as Record<string, unknown>

    const metrics = result.metrics as BenchmarkMetrics
    const passesThreshold = checkThreshold(metrics, config.benchmarkType)

    return {
      benchmark: `${config.benchmarkType}-v1`,
      date: new Date().toISOString().split('T')[0],
      baseModel: config.baseModelPath ?? config.model,
      loraAdapter: config.loraAdapterPath ?? '',
      trainingPairs: Number(result.training_pairs ?? 0),
      evalPairs: Number(result.eval_pairs ?? 0),
      results: metrics,
      passesThreshold,
    }
  }

  /**
   * Run a comparison between base model and LoRA model.
   */
  async compare(config: BenchmarkConfig): Promise<BenchmarkReport> {
    if (!this.process) throw new Error('Benchmark runner not started')

    const result = (await this.send('compare', {
      eval_set_path: config.evalSetPath,
      base_model: config.baseModelPath,
      lora_adapter: config.loraAdapterPath,
      benchmark_type: config.benchmarkType,
    })) as Record<string, unknown>

    const metrics = result.metrics as BenchmarkMetrics
    const passesThreshold = checkThreshold(metrics, config.benchmarkType)

    return {
      benchmark: `${config.benchmarkType}-v1`,
      date: new Date().toISOString().split('T')[0],
      baseModel: config.baseModelPath ?? config.model,
      loraAdapter: config.loraAdapterPath ?? '',
      trainingPairs: Number(result.training_pairs ?? 0),
      evalPairs: Number(result.eval_pairs ?? 0),
      results: metrics,
      passesThreshold,
    }
  }

  /**
   * Shut down the benchmark subprocess.
   */
  async shutdown(): Promise<void> {
    if (!this.process) return
    try {
      await this.send('shutdown')
    } catch {
      // Process may have already exited
    }
    setTimeout(() => {
      if (this.process) {
        this.process.kill('SIGKILL')
        this.process = null
      }
    }, 5000)
  }

  // ─── JSON-RPC Protocol ───

  private send(
    method: string,
    params?: Record<string, unknown>
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.process?.stdin) {
        reject(new Error('No subprocess stdin'))
        return
      }
      const id = ++this.requestId
      const msg = JSON.stringify({ id, method, params: params ?? {} })
      this.pendingRequests.set(id, { resolve, reject })
      this.process.stdin.write(msg + '\n')
    })
  }

  private handleResponse(line: string): void {
    try {
      const msg = JSON.parse(line)
      const pending = this.pendingRequests.get(msg.id)
      if (pending) {
        this.pendingRequests.delete(msg.id)
        if (msg.error) {
          pending.reject(new Error(msg.error))
        } else {
          pending.resolve(msg.result)
        }
      }
    } catch {
      log.warn({ line }, 'Failed to parse benchmark response')
    }
  }
}

/**
 * Check if LoRA outperforms base on >= 3 of 4 metrics.
 */
function checkThreshold(
  metrics: BenchmarkMetrics,
  benchmarkType: string
): boolean {
  let wins = 0
  let total = 0

  const metricEntries = Object.values(metrics)
  for (const metric of metricEntries) {
    if (metric && typeof metric === 'object') {
      total++
      if ('delta' in metric && (metric as Record<string, number>).delta > 0) {
        wins++
      }
      if ('loraWinRate' in metric && (metric as Record<string, number>).loraWinRate > 0.5) {
        wins++
      }
    }
  }

  return total >= 3 && wins >= 3
}
