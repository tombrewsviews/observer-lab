# Observer Labs Engine

Processing engine for Observer Labs. Reads session catalogs from the [scraper](../scraper) and builds a knowledge graph, generates training datasets, runs LoRA fine-tuning, and benchmarks the results.

## Setup

```bash
# Install dependencies
npm install

# Verify installation
npx tsx tests/smoke-test.ts
```

**Requirements:**
- Node.js 20+
- Python 3.10+ (for training and benchmarks)
- Apple Silicon Mac recommended (for MLX-based training)

**Python dependencies** (only needed for `train` and `benchmark` commands):
```bash
pip install unsloth     # preferred — 2-4x faster LoRA training
# or
pip install mlx-lm      # Apple Silicon fallback
```

## Usage

The engine is a CLI tool. Run commands with `npx tsx src/cli.ts` during development, or `observer-engine` after building.

### 1. Ingest sessions into the graph

Takes session directories produced by the scraper (containing `catalogs/*.json` + `alignment/alignment.json`) and loads them into a KuzuDB knowledge graph.

```bash
# Single session
npx tsx src/cli.ts ingest --session ~/ScraperOutput/2026-03-24/example.com/

# All sessions in a date folder
npx tsx src/cli.ts ingest --batch ~/ScraperOutput/2026-03-24/

# All sessions in the output directory
npx tsx src/cli.ts ingest --batch ~/ScraperOutput/

# Custom database path (default: ./observer-graph.db)
npx tsx src/cli.ts ingest --session ~/ScraperOutput/2026-03-24/example.com/ --db ./my-graph.db
```

Output:
```
Found 3 session(s) to ingest
✓ 2026-03-24/example.com: 16 nodes, 17 edges (354ms)
✓ 2026-03-24/another.com: 12 nodes, 14 edges (280ms)
✓ 2026-03-23/design.co: 8 nodes, 9 edges (190ms)

Graph statistics:
  Pattern: 6
  Style: 8
  Technique: 4
  Observation: 7
  avgOQScore: 72
```

### 2. Check graph statistics

```bash
npx tsx src/cli.ts stats
npx tsx src/cli.ts stats --db ./my-graph.db
```

### 3. Generate training datasets

Queries the graph to produce instruction-response pairs for LoRA fine-tuning. Three model types:

| Model | Format | Purpose |
|-------|--------|---------|
| `pattern-coder` | Alpaca | Teach code models to implement UI patterns from descriptions |
| `intent-interpreter` | ShareGPT | Teach models to describe design intent (core experiment) |
| `compositor` | ShareGPT | Teach models to assess pattern-style cohesion |

```bash
# Generate all three datasets
npx tsx src/cli.ts generate-dataset --output ./training/ --model all

# Generate a specific model's dataset
npx tsx src/cli.ts generate-dataset --output ./training/ --model intent-interpreter

# Custom OQ threshold (default: 40) and split ratio (default: 0.8)
npx tsx src/cli.ts generate-dataset --output ./training/ --model all --min-oq 60 --split-ratio 0.75
```

Output:
```
Generating pattern-coder training pairs...
  ✓ pattern-coder: 45 train, 11 eval (avg OQ: 68, filtered: 3)
Generating intent-interpreter training pairs...
  ✓ intent-interpreter: 72 train, 18 eval (avg OQ: 74, filtered: 8)
Generating compositor training pairs...
  ✓ compositor: 28 train, 7 eval (avg OQ: 71, filtered: 2)
```

Produces JSONL files in `./training/{model}/train.jsonl` and `./training/{model}/eval.jsonl`.

### 4. Run LoRA training

Spawns a Python subprocess for fine-tuning. Requires `unsloth` or `mlx-lm`.

```bash
# Train with a config file
npx tsx src/cli.ts train --config training-config.json

# Train with inline options
npx tsx src/cli.ts train \
  --model intent-interpreter \
  --dataset ./training/intent-interpreter/train.jsonl \
  --base-model mlx-community/Qwen2.5-7B-Instruct-4bit \
  --output ./adapters \
  --epochs 3 \
  --lr 2e-4
```

Training config JSON format:
```json
{
  "baseModel": "mlx-community/Qwen2.5-7B-Instruct-4bit",
  "datasetPath": "./training/intent-interpreter/train.jsonl",
  "outputDir": "./adapters/intent-interpreter-v1",
  "loraR": 16,
  "loraAlpha": 32,
  "epochs": 3,
  "batchSize": 2,
  "learningRate": 2e-4,
  "format": "sharegpt"
}
```

### 5. Run benchmarks

Evaluates a trained LoRA adapter against the base model on the eval set.

```bash
npx tsx src/cli.ts benchmark \
  --model intent-interpreter-v1 \
  --eval ./training/intent-interpreter/eval.jsonl \
  --base mlx-community/Qwen2.5-7B-Instruct-4bit \
  --lora ./adapters/intent-interpreter-v1 \
  --type intent-interpretation \
  --output ./benchmark-report.json
```

Benchmark types: `intent-interpretation`, `pattern-implementation`, `composition-cohesion`.

Success criteria: LoRA must outperform base model on at least 3 of 4 metrics.

### 6. Publish to HuggingFace

```bash
export HF_TOKEN=hf_your_token_here

npx tsx src/cli.ts publish \
  --huggingface observer-lab/aesthetic-intent-v1 \
  --data ./training/ \
  --benchmark ./benchmark-report.json

# Private dataset
npx tsx src/cli.ts publish \
  --huggingface observer-lab/aesthetic-intent-v1 \
  --private
```

## Typical Workflow

```bash
# 1. Record sessions with the scraper app (produces catalogs)

# 2. Ingest all sessions
npx tsx src/cli.ts ingest --batch ~/ScraperOutput/

# 3. Check what you have
npx tsx src/cli.ts stats

# 4. Generate training data (need 30-50 quality sessions for meaningful results)
npx tsx src/cli.ts generate-dataset --output ./training/ --model all

# 5. Train the intent interpreter (core experiment)
npx tsx src/cli.ts train \
  --model intent-interpreter \
  --dataset ./training/intent-interpreter/train.jsonl

# 6. Evaluate
npx tsx src/cli.ts benchmark \
  --model intent-interpreter-v1 \
  --eval ./training/intent-interpreter/eval.jsonl \
  --lora ./adapters/intent-interpreter \
  --type intent-interpretation

# 7. Publish (once benchmarks pass)
npx tsx src/cli.ts publish --huggingface observer-lab/aesthetic-intent-v1
```

## Architecture

```
Scraper (Electron app)                    Engine (CLI)
┌─────────────────────┐                  ┌─────────────────────────┐
│ Recording           │                  │ ingest/                 │
│ Frame extraction    │                  │   sessionLoader.ts      │
│ VLM analysis        │   catalogs/*.json│   catalogValidator.ts   │
│ Alignment           │ ───────────────> │                         │
│ Catalog compilation │                  │ graph/                  │
└─────────────────────┘                  │   graphStore.ts (KuzuDB)│
                                         │   graphBuilder.ts       │
                                         │   graphQuery.ts         │
                                         │                         │
                                         │ scoring/                │
                                         │   oqScorer.ts           │
                                         │                         │
                                         │ training/               │
                                         │   trainingSetGenerator  │
                                         │   datasetExporter       │
                                         │                         │
                                         │ lora/ + scripts/        │
                                         │   loraTrainer.ts        │
                                         │   lora_trainer.py       │
                                         │                         │
                                         │ benchmark/ + scripts/   │
                                         │   benchmarkRunner.ts    │
                                         │   benchmark_eval.py     │
                                         │                         │
                                         │ publish/                │
                                         │   datasetPublisher.ts   │
                                         └─────────────────────────┘
```

The interface between repos is the **catalog format**: `catalogs/{patterns,styles,quality,events}.json` + `alignment/alignment.json`. No code coupling.

## Graph Schema

**8 node tables:** Pattern, Style, Technique, Principle, ArtMovement, Quality, Observation, DescriptionVersion

**14 relationship types:** USES_TECHNIQUE, EVOKES_STYLE, TRIGGERS_PRINCIPLE, REFERENCES_MOVEMENT, CO_OCCURS_WITH, SIMILAR_TO, CONTRASTS_WITH, HAS_QUALITY, CONTAINS_PATTERN, CONTAINS_STYLE, HUMAN_OBSERVED, VLM_DETECTED, ALIGNED_ON, REFINED_FROM

## OQ Score

Each observation window gets an Observation Quality score (0-100):

| Component | Weight | Measures |
|-----------|--------|----------|
| Layer Coverage | 0-25 | How many of the 6 data layers have content |
| Specificity | 0-25 | Inverse slop score + technique analysis + absence observations |
| Human Depth | 0-25 | Narration coverage + mode diversity + claim count |
| Perceptual Richness | 0-25 | Non-generic principle + movement diversity + metaphors |

Observations scoring below 40 are filtered from training sets by default.

## Development

```bash
# Run in dev mode
npx tsx src/cli.ts <command>

# Build for production
npm run build

# Run tests
npm test

# Run smoke test (validates full pipeline against fixtures)
npx tsx tests/smoke-test.ts
```
