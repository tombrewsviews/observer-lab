#!/usr/bin/env node

import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createLogger } from './util/logger.js'
import { loadSession, discoverSessions } from './ingest/sessionLoader.js'
import { GraphStore } from './graph/graphStore.js'
import { GraphBuilder } from './graph/graphBuilder.js'
import { GraphQuery } from './graph/graphQuery.js'
import { TrainingSetGenerator } from './training/trainingSetGenerator.js'
import { exportDataset } from './training/datasetExporter.js'
import { LoraTrainer } from './lora/loraTrainer.js'
import { BenchmarkRunner } from './benchmark/benchmarkRunner.js'
import { DatasetPublisher } from './publish/datasetPublisher.js'
import type { ModelType, TrainingConfig, ExportConfig } from './types/training.js'
import type { BenchmarkConfig } from './types/scoring.js'

const log = createLogger('cli')

const program = new Command()

program
  .name('observer-engine')
  .description('Observer Labs processing engine — graph, training, benchmarks')
  .version('0.1.0')

// ─── Ingest Command ───

program
  .command('ingest')
  .description('Ingest session catalogs into the knowledge graph')
  .option('--session <path>', 'Path to a single session directory')
  .option('--batch <path>', 'Path to a date folder or output directory (ingest all sessions)')
  .option('--db <path>', 'Graph database path', './observer-graph.db')
  .action(async (opts) => {
    const store = new GraphStore(opts.db)
    await store.init()
    const builder = new GraphBuilder(store)

    const sessionPaths: string[] = []
    if (opts.session) {
      sessionPaths.push(opts.session)
    } else if (opts.batch) {
      sessionPaths.push(...discoverSessions(opts.batch))
    } else {
      console.error('Provide --session or --batch')
      process.exit(1)
    }

    console.log(`Found ${sessionPaths.length} session(s) to ingest`)

    for (const sp of sessionPaths) {
      try {
        const session = loadSession(sp)
        const report = await builder.ingestSession(session)
        console.log(
          `✓ ${report.sessionDate}/${report.domain}: ` +
          `${sum(report.nodesCreated)} nodes, ${sum(report.edgesCreated)} edges ` +
          `(${report.durationMs}ms)`
        )
        if (report.warnings.length > 0) {
          for (const w of report.warnings) {
            console.log(`  ⚠ ${w}`)
          }
        }
      } catch (err) {
        console.error(`✗ Failed to ingest ${sp}: ${err}`)
      }
    }

    // Print stats
    const query = new GraphQuery(store)
    const stats = await query.getSessionStats()
    console.log('\nGraph statistics:')
    for (const [key, value] of Object.entries(stats)) {
      console.log(`  ${key}: ${value}`)
    }

    await store.close()
  })

// ─── Generate Dataset Command ───

program
  .command('generate-dataset')
  .description('Generate training datasets from the knowledge graph')
  .requiredOption('--output <dir>', 'Output directory for JSONL files')
  .option('--model <type>', 'Model type: pattern-coder, intent-interpreter, compositor, all', 'all')
  .option('--db <path>', 'Graph database path', './observer-graph.db')
  .option('--min-oq <score>', 'Minimum OQ score threshold', '40')
  .option('--split-ratio <ratio>', 'Train/eval split ratio', '0.8')
  .action(async (opts) => {
    const store = new GraphStore(opts.db)
    await store.init()
    const query = new GraphQuery(store)
    const generator = new TrainingSetGenerator(query)

    const models: ModelType[] =
      opts.model === 'all'
        ? ['pattern-coder', 'intent-interpreter', 'compositor']
        : [opts.model as ModelType]

    for (const model of models) {
      console.log(`Generating ${model} training pairs...`)
      const pairs = await generator.generate(model, Number(opts.minOq))

      if (pairs.length === 0) {
        console.log(`  No pairs generated for ${model}`)
        continue
      }

      const exportConfig: ExportConfig = {
        outputDir: opts.output,
        model,
        trainSplitRatio: Number(opts.splitRatio),
        minOqScore: Number(opts.minOq),
        stratifyBy: ['artMovement'],
      }

      const result = exportDataset(pairs, exportConfig)
      console.log(
        `  ✓ ${model}: ${result.trainCount} train, ${result.evalCount} eval ` +
        `(avg OQ: ${result.avgOqScore}, filtered: ${result.filteredCount})`
      )
    }

    await store.close()
  })

// ─── Train Command ───

program
  .command('train')
  .description('Run LoRA fine-tuning on generated datasets')
  .option('--config <path>', 'Training config JSON file')
  .option('--model <name>', 'Model type to train')
  .option('--dataset <path>', 'Path to train.jsonl')
  .option('--base-model <path>', 'Base model path', 'mlx-community/Qwen2.5-7B-Instruct-4bit')
  .option('--output <dir>', 'Output directory for adapter weights', './adapters')
  .option('--epochs <n>', 'Number of training epochs', '3')
  .option('--lr <rate>', 'Learning rate', '2e-4')
  .action(async (opts) => {
    let config: TrainingConfig

    if (opts.config) {
      config = JSON.parse(fs.readFileSync(opts.config, 'utf-8'))
    } else if (opts.dataset) {
      config = {
        baseModel: opts.baseModel,
        datasetPath: opts.dataset,
        outputDir: path.join(opts.output, opts.model ?? 'default'),
        loraR: 16,
        loraAlpha: 32,
        epochs: Number(opts.epochs),
        batchSize: 2,
        learningRate: Number(opts.lr),
        format: opts.model === 'pattern-coder' ? 'alpaca' : 'sharegpt',
      }
    } else {
      console.error('Provide --config or --dataset')
      process.exit(1)
    }

    console.log(`Starting LoRA training: ${config.baseModel}`)
    console.log(`Dataset: ${config.datasetPath}`)
    console.log(`Output: ${config.outputDir}`)

    const trainer = new LoraTrainer()
    await trainer.start()

    try {
      const result = await trainer.train(config, (status) => {
        if (status.epoch != null) {
          console.log(
            `  Epoch ${status.epoch}/${config.epochs} | ` +
            `Step ${status.step}/${status.totalSteps} | ` +
            `Loss: ${status.loss?.toFixed(4)}`
          )
        }
      })

      if (result.status === 'complete') {
        console.log(`✓ Training complete: ${result.outputDir}`)
        console.log(`  Duration: ${result.durationSeconds}s`)
      } else {
        console.error(`✗ Training failed: ${result.error}`)
      }
    } finally {
      await trainer.shutdown()
    }
  })

// ─── Benchmark Command ───

program
  .command('benchmark')
  .description('Run benchmark evaluation on trained models')
  .requiredOption('--model <name>', 'Model name (e.g., intent-interpreter-v1)')
  .requiredOption('--eval <path>', 'Path to eval.jsonl')
  .option('--base <path>', 'Base model path')
  .option('--lora <path>', 'LoRA adapter path')
  .option('--type <benchmark>', 'Benchmark type', 'intent-interpretation')
  .option('--output <path>', 'Output path for benchmark report')
  .action(async (opts) => {
    const config: BenchmarkConfig = {
      model: opts.model,
      evalSetPath: opts.eval,
      baseModelPath: opts.base,
      loraAdapterPath: opts.lora,
      benchmarkType: opts.type,
    }

    console.log(`Running benchmark: ${config.benchmarkType}`)
    console.log(`Eval set: ${config.evalSetPath}`)

    const runner = new BenchmarkRunner()
    await runner.start()

    try {
      const report = await runner.runBenchmark(config)

      console.log('\nBenchmark Results:')
      console.log(JSON.stringify(report, null, 2))

      if (opts.output) {
        fs.writeFileSync(opts.output, JSON.stringify(report, null, 2))
        console.log(`\nReport saved to: ${opts.output}`)
      }

      console.log(
        `\nThreshold: ${report.passesThreshold ? '✓ PASSED' : '✗ FAILED'}`
      )
    } finally {
      await runner.shutdown()
    }
  })

// ─── Publish Command ───

program
  .command('publish')
  .description('Publish datasets to HuggingFace Hub')
  .requiredOption('--huggingface <repo>', 'HuggingFace repo ID (e.g., observer-lab/aesthetic-intent-v1)')
  .option('--private', 'Make the dataset private')
  .option('--data <dir>', 'Dataset directory', './training')
  .option('--benchmark <path>', 'Benchmark report JSON to include')
  .action(async (opts) => {
    const token = process.env.HF_TOKEN
    if (!token) {
      console.error('Set HF_TOKEN environment variable')
      process.exit(1)
    }

    // Discover dataset results in the data directory
    const dataDir = opts.data
    const models: ModelType[] = ['pattern-coder', 'intent-interpreter', 'compositor']
    const datasetResults = []

    for (const model of models) {
      const trainPath = path.join(dataDir, model, 'train.jsonl')
      const evalPath = path.join(dataDir, model, 'eval.jsonl')
      if (fs.existsSync(trainPath)) {
        const trainLines = fs.readFileSync(trainPath, 'utf-8').trim().split('\n').length
        const evalLines = fs.existsSync(evalPath)
          ? fs.readFileSync(evalPath, 'utf-8').trim().split('\n').length
          : 0
        datasetResults.push({
          model,
          trainCount: trainLines,
          evalCount: evalLines,
          trainPath,
          evalPath,
          stratificationStats: {},
          filteredCount: 0,
          avgOqScore: 0,
        })
      }
    }

    if (datasetResults.length === 0) {
      console.error('No dataset files found in', dataDir)
      process.exit(1)
    }

    let benchmarkReport
    if (opts.benchmark && fs.existsSync(opts.benchmark)) {
      benchmarkReport = JSON.parse(fs.readFileSync(opts.benchmark, 'utf-8'))
    }

    const publisher = new DatasetPublisher()
    const url = await publisher.publish({
      repoId: opts.huggingface,
      isPrivate: opts.private ?? false,
      token,
      datasetResults,
      benchmarkReport,
    })

    console.log(`✓ Published to: ${url}`)
  })

// ─── Knowledge Base Command ───

program
  .command('kb')
  .description('Manage the knowledge base — load ontology, index, search')
  .option('--ontology <dir>', 'Path to ontology YAML directory')
  .option('--chroma <url>', 'ChromaDB URL', 'http://localhost:8000')
  .option('--index', 'Index ontology entries into ChromaDB')
  .option('--search <query>', 'Search the knowledge base')
  .option('--contrasts <conceptId>', 'Find contrasts for a concept')
  .option('--list', 'List all loaded ontology entries')
  .action(async (opts) => {
    const { ConceptRegistry } = await import('./knowledgeBase/registry.js')
    const ontologyDir = opts.ontology || path.join(
      path.dirname(new URL(import.meta.url).pathname),
      'knowledgeBase', 'ontology'
    )

    const registry = new ConceptRegistry(ontologyDir)
    await registry.loadOntology()
    console.log(`Loaded ${registry.ontologySize} ontology entries from ${ontologyDir}`)

    if (opts.list) {
      const entries = registry.getAllConcepts()
      for (const c of entries) {
        console.log(`  [${c.category}] ${c.id}: ${c.name}`)
      }
      return
    }

    if (opts.contrasts) {
      const contrasts = registry.getContrasts(opts.contrasts)
      const neverDoes = registry.getNeverDoes(opts.contrasts)
      console.log(`\nContrasts for "${opts.contrasts}":`)
      for (const c of contrasts) {
        console.log(`  vs ${c.conceptId}: ${c.dimension}`)
      }
      if (neverDoes.length > 0) {
        console.log(`\nNever does:`)
        for (const n of neverDoes) {
          console.log(`  - ${n}`)
        }
      }
      return
    }

    if (opts.index || opts.search) {
      const { KnowledgeIndexer } = await import('./knowledgeBase/indexer.js')
      const { KnowledgeRetriever } = await import('./knowledgeBase/retriever.js')

      if (opts.index) {
        const indexer = new KnowledgeIndexer(registry, opts.chroma)
        await indexer.init()
        const count = await indexer.indexOntology()
        console.log(`Indexed ${count} entries into ChromaDB`)
      }

      if (opts.search) {
        const retriever = new KnowledgeRetriever(registry, opts.chroma)
        await retriever.init()
        const results = await retriever.findRelatedConcepts(opts.search, { limit: 5 })
        console.log(`\nSearch results for "${opts.search}":`)
        for (const r of results) {
          console.log(`  [${r.relevanceScore.toFixed(3)}] ${r.conceptId} (${r.source})`)
          console.log(`    ${r.content.substring(0, 120)}...`)
        }
      }
    }
  })

// ─── Stats Command ───

program
  .command('stats')
  .description('Show graph statistics')
  .option('--db <path>', 'Graph database path', './observer-graph.db')
  .action(async (opts) => {
    const store = new GraphStore(opts.db)
    await store.init()
    const query = new GraphQuery(store)
    const stats = await query.getSessionStats()

    console.log('Graph Statistics:')
    for (const [key, value] of Object.entries(stats)) {
      console.log(`  ${key}: ${value}`)
    }

    await store.close()
  })

// ─── Run ───

program.parse()

function sum(obj: Record<string, number>): number {
  return Object.values(obj).reduce((a, b) => a + b, 0)
}
