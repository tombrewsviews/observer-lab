import { spawn, type ChildProcess } from 'node:child_process'
import * as path from 'node:path'
import * as readline from 'node:readline'
import { createLogger } from '../util/logger.js'
import type { TrainingConfig, TrainingStatus } from '../types/training.js'

const log = createLogger('loraTrainer')

/**
 * TypeScript wrapper for the Python LoRA training subprocess.
 * Uses JSON-RPC over stdin/stdout (same protocol as vlm_server.py).
 */
export class LoraTrainer {
  private process: ChildProcess | null = null
  private requestId = 0
  private pendingRequests = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >()
  private rl: readline.Interface | null = null

  /**
   * Start the Python training subprocess.
   */
  async start(): Promise<void> {
    const scriptPath = path.resolve(
      import.meta.dirname ?? __dirname,
      '../../scripts/lora_trainer.py'
    )

    this.process = spawn('python3', [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    })

    this.process.stderr?.on('data', (data: Buffer) => {
      log.info({ stderr: data.toString().trim() }, 'Python trainer')
    })

    this.process.on('exit', (code) => {
      log.info({ code }, 'Training subprocess exited')
      this.process = null
    })

    // Set up stdout line reader for JSON-RPC responses
    this.rl = readline.createInterface({ input: this.process.stdout! })
    this.rl.on('line', (line: string) => {
      this.handleResponse(line)
    })

    // Wait for ready response
    const ready = await this.send('ping')
    if (ready !== 'pong') {
      throw new Error('Training subprocess failed to start')
    }

    log.info('Training subprocess started')
  }

  /**
   * Start a training run with the given configuration.
   * Returns immediately — use onProgress callback for status updates.
   */
  async train(
    config: TrainingConfig,
    onProgress?: (status: TrainingStatus) => void
  ): Promise<TrainingStatus> {
    if (!this.process) throw new Error('Trainer not started')

    // The Python script handles the full training loop
    // and sends progress updates as intermediate responses
    const result = (await this.send('train', {
      config: {
        base_model: config.baseModel,
        dataset_path: config.datasetPath,
        output_dir: config.outputDir,
        lora_r: config.loraR,
        lora_alpha: config.loraAlpha,
        epochs: config.epochs,
        batch_size: config.batchSize,
        learning_rate: config.learningRate,
        format: config.format,
        max_seq_length: config.maxSeqLength ?? 2048,
      },
    })) as TrainingStatus

    return result
  }

  /**
   * Get current training status.
   */
  async getStatus(): Promise<TrainingStatus> {
    if (!this.process) return { status: 'error', error: 'Trainer not running' }
    return (await this.send('status')) as TrainingStatus
  }

  /**
   * Cancel the current training run.
   */
  async cancel(): Promise<void> {
    if (!this.process) return
    await this.send('cancel')
  }

  /**
   * Shut down the training subprocess.
   */
  async shutdown(): Promise<void> {
    if (!this.process) return

    try {
      await this.send('shutdown')
    } catch {
      // Process may have already exited
    }

    // Force kill after 5s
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
      const id = msg.id
      const pending = this.pendingRequests.get(id)

      if (pending) {
        this.pendingRequests.delete(id)
        if (msg.error) {
          pending.reject(new Error(msg.error))
        } else {
          pending.resolve(msg.result)
        }
      }
    } catch (err) {
      log.warn({ line }, 'Failed to parse trainer response')
    }
  }
}
