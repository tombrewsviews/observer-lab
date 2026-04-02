import * as fs from 'node:fs'
import * as path from 'node:path'
import { createLogger } from '../util/logger.js'
import type { DatasetExportResult } from '../types/training.js'
import type { BenchmarkReport } from '../types/scoring.js'

const log = createLogger('datasetPublisher')

const HF_API_BASE = 'https://huggingface.co/api'

interface PublishConfig {
  repoId: string // e.g., "observer-lab/aesthetic-intent-v1"
  isPrivate?: boolean
  token: string // HuggingFace API token
  datasetResults: DatasetExportResult[]
  benchmarkReport?: BenchmarkReport
}

/**
 * Publish datasets to HuggingFace Hub using the REST API.
 * Pure TypeScript — no Python huggingface_hub dependency.
 */
export class DatasetPublisher {
  /**
   * Publish a dataset to HuggingFace Hub.
   */
  async publish(config: PublishConfig): Promise<string> {
    const { repoId, isPrivate = false, token, datasetResults, benchmarkReport } = config

    // 1. Create or verify the dataset repository
    await this.createRepo(repoId, isPrivate, token)

    // 2. Upload dataset files
    for (const result of datasetResults) {
      if (fs.existsSync(result.trainPath)) {
        await this.uploadFile(
          repoId,
          `data/${result.model}/train.jsonl`,
          result.trainPath,
          token
        )
      }
      if (fs.existsSync(result.evalPath)) {
        await this.uploadFile(
          repoId,
          `data/${result.model}/eval.jsonl`,
          result.evalPath,
          token
        )
      }
    }

    // 3. Generate and upload dataset card (README.md)
    const readme = this.generateDatasetCard(datasetResults, benchmarkReport)
    const readmePath = path.join(
      path.dirname(datasetResults[0]?.trainPath ?? '.'),
      'README.md'
    )
    fs.writeFileSync(readmePath, readme)
    await this.uploadFile(repoId, 'README.md', readmePath, token)

    const url = `https://huggingface.co/datasets/${repoId}`
    log.info({ url }, 'Dataset published')
    return url
  }

  private async createRepo(
    repoId: string,
    isPrivate: boolean,
    token: string
  ): Promise<void> {
    const [org, name] = repoId.split('/')
    const response = await fetch(`${HF_API_BASE}/repos/create`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        organization: org,
        type: 'dataset',
        private: isPrivate,
      }),
    })

    if (response.ok) {
      log.info({ repoId }, 'Repository created')
    } else if (response.status === 409) {
      log.info({ repoId }, 'Repository already exists')
    } else {
      const body = await response.text()
      throw new Error(`Failed to create repo: ${response.status} ${body}`)
    }
  }

  private async uploadFile(
    repoId: string,
    remotePath: string,
    localPath: string,
    token: string
  ): Promise<void> {
    const content = fs.readFileSync(localPath)
    const encodedPath = remotePath
      .split('/')
      .map(encodeURIComponent)
      .join('/')

    const response = await fetch(
      `${HF_API_BASE}/datasets/${repoId}/upload/main/${encodedPath}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: content,
      }
    )

    if (!response.ok) {
      const body = await response.text()
      throw new Error(`Upload failed for ${remotePath}: ${response.status} ${body}`)
    }

    log.info({ remotePath }, 'File uploaded')
  }

  private generateDatasetCard(
    results: DatasetExportResult[],
    benchmark?: BenchmarkReport
  ): string {
    const lines: string[] = [
      '---',
      'license: mit',
      'task_categories:',
      '  - text-generation',
      'tags:',
      '  - aesthetic-design',
      '  - ui-patterns',
      '  - web-design',
      '  - observer-labs',
      '  - knowledge-grounded',
      '  - contrastive-learning',
      '  - dpo',
      '---',
      '',
      '# Observer Labs Aesthetic Design Dataset (v4)',
      '',
      'Training data for aesthetic perception models, generated from human-AI observation sessions',
      'with knowledge base grounding, contrastive negation, and implementation reasoning.',
      '',
      '## Training Formats',
      '',
      '- **Format A (pretraining/)**: Continued pretraining corpus — graph-packed observation documents',
      '- **Format B (sft/)**: Instruction fine-tuning — Alpaca (Pattern Coder) + ShareGPT multi-turn (Intent Interpreter)',
      '- **Format C (dpo/)**: DPO preference pairs with hard negatives from contrastive engine',
      '- **Format D (sft/)**: Compositor pairs — pattern-style cohesion assessment',
      '',
      '## Dataset Statistics',
      '',
    ]

    for (const r of results) {
      lines.push(`### ${r.model}`)
      lines.push(`- Train: ${r.trainCount} pairs`)
      lines.push(`- Eval: ${r.evalCount} pairs`)
      lines.push(`- Average OQ Score: ${r.avgOqScore}`)
      lines.push(`- Filtered (below threshold): ${r.filteredCount}`)
      lines.push('')
    }

    if (benchmark) {
      lines.push('## Benchmark Results')
      lines.push('')
      lines.push(`Benchmark: ${benchmark.benchmark}`)
      lines.push(`Date: ${benchmark.date}`)
      lines.push(`Base model: ${benchmark.baseModel}`)
      lines.push(`Passes threshold: ${benchmark.passesThreshold ? 'Yes' : 'No'}`)
      lines.push('')
      lines.push('```json')
      lines.push(JSON.stringify(benchmark.results, null, 2))
      lines.push('```')
    }

    return lines.join('\n')
  }
}
