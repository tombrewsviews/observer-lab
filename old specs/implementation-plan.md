# Observer Lab — Implementation Plan for Spec Gaps

**Purpose:** Plan for closing the six gaps between spec v2.0 and the live codebase.
**Date:** March 2026
**Source:** Codebase analysis of `website-scraper` (Electron app) against spec claims.

---

## Current Architecture Summary

The existing pipeline runs five steps in `PipelineRunner.run()`:

1. **Step 1** — Transcription (Whisper) + Frame extraction (FFmpeg) + Event parsing, in parallel
2. **Step 2** — Timeline assembly into 2-second `TimelineWindow` records merging frames, events, narration
3. **Step 3** — VLM analysis via MLX-VLM (Qwen2.5-VL-32B), producing `FrameAnalysis` per window with pattern factual/poetic + style factual/poetic + perceptual profile + vocabulary profile + anti-pattern flags
4. **Step 4** — Alignment engine comparing human narration claims against VLM output
5. **Step 5** — Catalog compilation producing four JSON files: patterns.json, styles.json, quality.json, events.json

Each session outputs to `~/ScraperOutput/{date}/{domain}/catalogs/`. The catalogs are flat JSON arrays with no cross-session connections.

---

## GAP 1: GraphRAG Knowledge Graph

**Complexity: LARGE**
**Dependencies: None (foundation for everything else)**

### What Needs to Be Built

| Module | Purpose |
|---|---|
| `src/main/graphBuilder.ts` | Entity/relationship extractor — reads session catalogs, produces graph triples |
| `src/main/graphStore.ts` | Abstraction layer over embedded graph database |
| `src/main/graphQuery.ts` | Query interface for retrieving connected observations across sessions |

### Data Flow

```
catalogs/{patterns,styles,quality,events}.json
         │
         ▼
   graphBuilder.ts  →  Entity Extraction
         │                - Pattern entities (scroll-reveal, hover-tilt, etc.)
         │                - Style entities (Swiss Modernism, Bauhaus, etc.)
         │                - Technique entities (CSS transition, IntersectionObserver, etc.)
         │                - Quality entities (slop score ranges, anti-pattern clusters)
         │                - Perceptual entities (Ramachandran principles)
         │                - Site observation entities (anonymous session fingerprints)
         ▼
   graphStore.ts  →  Persist to embedded graph DB
         │
         ▼
   Six perceptual layer nodes per observation:
     L1: Factual (elements present/absent, transitions, color state)
     L2: Structural (grid type, composition, hierarchy)
     L3: Comparative (alignment records — human vs VLM, cross-session similarity)
     L4: Metaphorical (poetic descriptions, art movement references)
     L5: Emotional (mood, sophistication score, playfulness score)
     L6: Poetic (scene metaphors, synesthetic descriptions)
     L7: Relational (edges connecting all the above across sessions)
```

### Entity Schema

```typescript
interface GraphEntity {
  id: string
  type: 'pattern' | 'style' | 'technique' | 'principle' | 'quality' | 'observation'
  properties: Record<string, unknown>
  sessionId: string
  layerAssignment: 1 | 2 | 3 | 4 | 5 | 6
}

interface GraphRelationship {
  from: string
  to: string
  type: 'USES_TECHNIQUE' | 'EVOKES_STYLE' | 'TRIGGERS_PRINCIPLE'
       | 'SIMILAR_TO' | 'CONTRASTS_WITH' | 'CO_OCCURS_WITH'
       | 'HUMAN_OBSERVED' | 'VLM_DETECTED' | 'ALIGNED_ON'
  weight: number  // 0-1 confidence
  evidence: string
}
```

### Key Decision: KuzuDB over Neo4j

**Recommendation: KuzuDB (embedded, MIT license)**

- Embedded graph database (like SQLite for graphs) — no separate server process
- Ships as native Node.js addon via `kuzu` npm package
- The Electron app already manages subprocesses (VLM, FFmpeg, sox); adding Neo4j server would be operationally heavy
- Supports Cypher queries — migration to Neo4j later is straightforward
- Data volumes are modest (hundreds to low thousands of sessions)

Trade-off: Lacks Neo4j's visualization tools. For development, export periodically or use a lightweight Cypher visualizer.

### Entity Extraction Strategy

| Source | Entities Extracted | Edge Types |
|---|---|---|
| `PatternCatalogEntry` | Pattern type, technique analysis, composition role | USES_TECHNIQUE, CO_OCCURS_WITH |
| `StyleCatalogEntry` | Art movements, color profile, typography profile | EVOKES_STYLE |
| `PerceptualProfile` | Dominant Ramachandran principle | TRIGGERS_PRINCIPLE |
| `AlignmentRecord` | Human-unique signals, VLM-unique signals | ALIGNED_ON, HUMAN_OBSERVED, VLM_DETECTED |
| `VocabularyProfile` | Aesthetic direction, anti-pattern flags | Quality relationships |
| Cross-session | Similarity queries after ingestion | SIMILAR_TO, CONTRASTS_WITH |

### Integration with Pipeline

Add as **Step 6** in `pipelineRunner.ts`. After catalog compilation (Step 5), run graph ingestion. Non-destructive — catalogs remain as flat JSON, graph adds relational structure on top.

Graph database lives at `~/ScraperOutput/observer.kuzu/` (shared across all sessions).

### Implementation Steps

1. Define TypeScript interfaces for graph entities and relationships in `types.ts`
2. Implement `graphStore.ts` with KuzuDB schema creation and CRUD
3. Implement `graphBuilder.ts` entity extraction from each catalog type
4. Implement cross-session similarity edge creation
5. Add Step 6 to pipeline runner
6. Implement `graphQuery.ts` for downstream consumers

---

## GAP 2: Training Set Generation

**Complexity: MEDIUM**
**Dependencies: GAP 1 (GraphRAG)**

### What Needs to Be Built

| Module | Purpose |
|---|---|
| `src/main/trainingSetGenerator.ts` | Converts graph-connected observations into instruction-response pairs |
| `output/training/` directory | Contains generated datasets in standard formats |

### Three Instruction Pair Types

**Model 1 — Pattern Coder (Alpaca format):**
```json
{
  "instruction": "Implement a scroll-triggered staggered card reveal using Motion (React). Cards should fade in from below with 150ms stagger, decelerating easing.",
  "input": "6 cards in a grid, triggered by IntersectionObserver at -100px rootMargin",
  "output": "// Implementation code..."
}
```
Source: `PatternCatalogEntry.behavior` + `techniqueAnalysis` + event catalog data.

**Model 2 — Intent Interpreter (ShareGPT format):**
```json
{
  "conversations": [
    {"from": "human", "value": "Describe the design intent behind this page's animation choices: sparse scroll reveals, decelerating easing, high whitespace ratio, Swiss Modernism influence."},
    {"from": "gpt", "value": "The animation strategy embodies deliberate restraint..."}
  ]
}
```
Source: `StyleCatalogEntry.styleFactual` (human turn) + `stylePoetic` + alignment records (gpt turn).

**Model 3 — Compositor (ShareGPT format):**
```json
{
  "conversations": [
    {"from": "human", "value": "Given a SaaS landing page with these patterns: [list], this style profile: [style], and target mood: 'professional calm' — assess the cohesion."},
    {"from": "gpt", "value": "The pattern selection is coherent because..."}
  ]
}
```
Source: Cross-session graph edges — patterns that CO_OCCUR_WITH compatible styles, quality judgments, human comparison narrations.

### Graph Enhancement Value

The graph adds over flat catalogs:
- **Cross-references**: "This stagger pattern is similar to [linked pattern] but uses spring easing instead of cubic-bezier"
- **Negative examples**: Patterns linked by CONTRASTS_WITH edges become "do this, not that" pairs
- **Perceptual layer connections**: "This triggers Grouping (L1: 6 cards, 150ms stagger) which creates satisfaction through sequential confirmation (L5: each card confirms the pattern the brain is building)"

### Output

```
training/
  ├── alpaca_patterns.jsonl      (Model 1 pairs)
  ├── sharegpt_styles.jsonl      (Model 2 pairs)
  ├── sharegpt_compositor.jsonl  (Model 3 pairs)
  └── metadata.json              (dataset stats, split info)
```

### Integration

Exposed as IPC command: `generateTrainingSet(options)`. Not part of the per-session pipeline — runs on demand across the accumulated graph.

### Implementation Steps

1. Define instruction pair TypeScript interfaces for each format
2. Implement pattern-to-Alpaca conversion (Model 1)
3. Implement style-to-ShareGPT conversion (Model 2)
4. Implement compositor pair generation using graph queries (Model 3)
5. Add graph-enhanced cross-reference injection
6. Implement JSONL export with train/val split (stratified by art movement + technique type)
7. Add IPC handler and UI trigger

---

## GAP 3: LoRA Fine-tuning Pipeline

**Complexity: LARGE**
**Dependencies: GAP 2 (Training Sets)**

### What Needs to Be Built

| Module | Purpose |
|---|---|
| `resources/lora_trainer.py` | Unsloth-based training script with JSON-RPC progress |
| `src/main/loraTrainer.ts` | TypeScript wrapper spawning Python training process |
| `output/models/` directory | LoRA adapter output |

### Architecture

Follows the same subprocess pattern as `vlmAnalyzer.ts` + `resources/vlm_server.py`:

```
loraTrainer.ts (TypeScript, Electron main process)
     │
     │ spawn python3 resources/lora_trainer.py --config training_config.json
     ▼
lora_trainer.py (Python, Unsloth)
     │ Reads: training/*.jsonl
     │ Outputs: models/{name}/adapter_config.json + adapter_model.safetensors
     │ Reports: progress via stdout JSON-RPC
     ▼
LoRA adapter files
```

### Key Decisions

**Base models:**
- Model 1 (Pattern Coder): Qwen2.5-Coder-7B — optimized for code generation
- Model 2 (Intent Interpreter): Qwen2.5-7B or Llama-3.1-8B — optimized for descriptive text
- Model 3 (Compositor): Same base as Model 2, different training data

**Unsloth rationale:**
- Supports Apple Silicon via MLX backend (matches existing VLM setup)
- 2-4x faster than standard PEFT/LoRA on consumer hardware
- Handles 4-bit quantized training efficiently

**Default training config:**
```json
{
  "baseModel": "unsloth/Qwen2.5-7B-bnb-4bit",
  "dataset": "training/sharegpt_styles.jsonl",
  "format": "sharegpt",
  "loraR": 16,
  "loraAlpha": 32,
  "epochs": 3,
  "batchSize": 2,
  "gradientAccumulation": 4,
  "learningRate": 2e-4,
  "outputDir": "models/intent-interpreter-v1"
}
```

### Integration

IPC commands: `startTraining(config)`, `getTrainingStatus()`, `cancelTraining()`. Progress via `BrowserWindow.webContents.send()` — same pattern as pipeline status.

### Implementation Steps

1. Create `resources/lora_trainer.py` with Unsloth + JSON-RPC progress protocol
2. Create `src/main/loraTrainer.ts` subprocess manager (follow VlmServer pattern)
3. Define training config schema in `types.ts`
4. Add IPC handlers in `index.ts`
5. Add training UI panel in renderer
6. Test with small dataset first (10-50 pairs)

---

## GAP 4: Benchmarks

**Complexity: MEDIUM**
**Dependencies: GAP 3 (LoRA Pipeline)**

### What Needs to Be Built

| Module | Purpose |
|---|---|
| `src/main/benchmarkRunner.ts` | Evaluation framework — base vs LoRA comparison |
| `resources/benchmark_eval.py` | Runs inference on eval sets, computes metrics |
| `output/benchmarks/` directory | Evaluation results |

### Evaluation Dimensions

**Model 1 (Pattern Coder):**
- Code correctness (AST parse, no runtime errors)
- Pattern fidelity (does animation match described behavior?)
- Technique accuracy (uses specified technique?)

**Model 2 (Intent Interpreter) — FIRST PRIORITY:**
- Style classification accuracy (correct art movement, color profile?)
- Poetic-factual coherence (does poetic description align with factual classification?)
- Human alignment (does model agree with human narration on held-out alignment records?)

**Model 3 (Compositor):**
- Cohesion scoring (correct pattern + style compatibility assessment?)
- Quality discrimination (distinguishes low slop from high anti-pattern count?)

### Metrics

```
Base model inference on eval set  →  base_results.json
LoRA model inference on eval set  →  lora_results.json
Compare:
  - ROUGE/BLEU for descriptive text quality
  - Classification accuracy for categorical fields (art movement, technique type)
  - Rank correlation for numerical scores (slop, sophistication, playfulness)
  - Human preference (A/B blind evaluation — manual)
```

### Implementation Steps

1. Define eval split mechanism in training set generator (stratified)
2. Create `resources/benchmark_eval.py` inference script
3. Create `src/main/benchmarkRunner.ts` with metric computation
4. Implement comparison output format
5. Add benchmark results UI panel
6. First run: Model 2 base vs LoRA on style description quality

---

## GAP 5: Contributor System (Observer Collective)

**Complexity: MEDIUM**
**Dependencies: GAP 1 (GraphRAG) for quality scoring**

### Architecture Decision: Separate Web Service

The contributor system is multi-user and does NOT belong inside the Electron app. It requires authentication, server-side quality scoring, cross-contributor deduplication, and reputation tracking.

### Electron-Side Component

**New module: `src/main/contributorExporter.ts`** — packages session data for submission:

```json
{
  "contributorId": "anonymous-hash",
  "sessionCatalogs": { /* patterns, styles, quality, events */ },
  "graphTriples": [ /* entities + relationships from this session */ ],
  "alignmentRecords": [ /* human-machine alignment data */ ],
  "qualityMetadata": {
    "slopScoreAvg": 0.23,
    "antiPatternCount": 4,
    "narrationCoverage": 0.65,
    "windowsAnalyzed": 42
  }
}
```

### Web Service Components

| Component | Purpose |
|---|---|
| Submission API | Receives packaged observations |
| Quality scoring engine | Scores human annotations (see below) |
| Contributor profile store | Tracks reputation and history |
| Observation deduplication | Prevents duplicate submissions |

**Recommended stack:** Node.js/Express or Next.js API routes + SQLite for profiles + shared KuzuDB for collective graph.

### Quality Scoring Dimensions

| Dimension | What It Measures | Signal |
|---|---|---|
| Narration density | Fraction of timeline windows with human narration | Higher = more data |
| Mode coverage | Uses all three modes (pattern, intent, comparison)? | Breadth of observation |
| Alignment agreement rate | How often narration aligns with VLM? | Systematic disagreement = low quality, but unique signals = high value |
| Anti-pattern detection | Human caught issues VLM missed? | Human > VLM = high score |
| Perceptual depth | References Ramachandran principles, art movements? | Beyond surface-level description |

Composite OQ (Observation Quality) score: weighted combination of the above.

### Implementation Steps

1. Define export package format in `types.ts`
2. Implement `contributorExporter.ts` in Electron app
3. Create web API skeleton (separate repo or `server/` directory)
4. Implement quality scoring algorithm
5. Implement contributor profile + tracking
6. Add submission endpoint + deduplication
7. Add contributor dashboard UI (web)

---

## GAP 6: Enrollment Flow (Cohort 01)

**Complexity: SMALL**
**Dependencies: None (can ship in parallel with everything)**

### What Needs to Be Built

A standalone web page — the registration form for Cohort 01 interest. Entirely separate from the Electron app.

### Registration Form Fields

- Name
- Email
- Role (dropdown: designer / developer / researcher / hybrid / other)
- Observation sample (textarea: "Describe a website animation you find compelling and why")
- Optional: Portfolio/GitHub link

### Live OQ Preview

As the user types their observation sample, a client-side preview scores their OQ in real time:

| Signal | Points |
|---|---|
| Word count > 50 | +1 |
| Art movement reference (regex match) | +2 |
| Technique reference (CSS, transition, easing, etc.) | +2 |
| Emotional/perceptual language (feels, mood, rhythm, etc.) | +2 |
| Comparison language ("compared to", "unlike", "more than") | +1 |
| Generic/slop language | -1 |

Display as gauge: 0-3 "Observer" · 4-6 "Keen Observer" · 7-9 "Pattern Spotter" · 10+ "Aesthetic Analyst"

### Tech Stack

- Static site (Next.js, Astro, or plain HTML)
- Serverless function for form submission (Vercel, Cloudflare Workers)
- Simple database (Supabase, or Google Sheet for Cohort 01)
- Confirmation email via Resend

### Implementation Steps

1. Design landing page (use spec section 08 visual direction: dark void-black, Fragment Mono + Playfair Display, gold + cyan)
2. Implement registration form with validation
3. Implement client-side OQ preview
4. Set up serverless backend for form submission
5. Confirmation email flow
6. Deploy

---

## Recommended Implementation Sequence

```
Phase 1 — Foundation (parallel tracks):
  Track A: GAP 1 (GraphRAG) → GAP 2 (Training Sets)
  Track B: GAP 6 (Enrollment) — ships quickly, gauges interest

Phase 2 — Training Loop:
  GAP 3 (LoRA Pipeline) → GAP 4 (Benchmarks)

Phase 3 — Community:
  GAP 5 (Contributor System) — needs graph + quality scoring from Phase 1
```

Phase 1 Track A and Track B have no dependencies on each other.

### Critical Files for Implementation

| File | Relevance |
|---|---|
| `src/main/types.ts` | All new types (GraphEntity, TrainingPair, BenchmarkResult, ContributorPackage) defined here |
| `src/main/pipelineRunner.ts` | Extend with Step 6 (graph ingestion); follow existing step pattern |
| `src/main/catalogCompiler.ts` | Entity extraction logic will mirror this structure |
| `resources/vlm_server.py` | JSON-RPC subprocess pattern to replicate for lora_trainer.py and benchmark_eval.py |
| `src/main/alignmentEngine.ts` | Alignment records are primary input for cross-layer graph edges and Model 2 training |

---

*OBSERVER.LAB · Implementation Plan · March 2026*
