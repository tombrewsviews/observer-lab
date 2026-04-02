# Observer Lab — v3 Implementation Plan

**Purpose:** Complete implementation roadmap to achieve the framework's core goal: produce the highest-quality ethical fine-tuning dataset possible.
**Spec version:** v3.0 (March 2026)
**Codebase:** `website-scraper` Electron app on `observer` branch
**Date:** March 2026

---

## Strategic Assessment

### What the framework is trying to achieve

The entire system exists for one outcome: **produce LoRA-tuned models that outperform base models on aesthetic perception tasks, trained exclusively on copyright-clean human-authored description data.** Every component — the scraper, the VLM, the alignment engine, the graph, the collective — is infrastructure serving that outcome.

The v3 spec sharpens this with a second question: **Is the observation-description approach a missing capability, or just a more expensive way to get the same result?** This means benchmarks aren't optional polish — they're the experiment itself.

### What exists today (codebase reality)

The Electron app has a working 5-step pipeline:
1. Parallel: Whisper transcription + FFmpeg frame extraction + Chrome extension event parsing
2. Timeline assembly into 2-second windows (cursor-based O(n+m) merge)
3. VLM analysis via persistent MLX-VLM subprocess (Qwen2.5-VL-32B-4bit), producing pattern factual/poetic + style factual/poetic + perceptual profile + vocabulary profile
4. Alignment engine cross-referencing human narration claims against VLM output
5. Catalog compilation into 4 JSON files (patterns, styles, quality, events)

Additionally implemented but not in the v3 spec:
- 17-rule anti-pattern detector with slop scoring (0-1)
- Ramachandran neuroaesthetic framework (8 principles mapped per observation)
- 11-class aesthetic direction classifier
- 14-entry absence taxonomy
- Chrome extension browser event architecture (animation, intersection, performance, resource events)
- Event-boundary frame extraction (not just interval-based)
- Frame deduplication by file size similarity
- Crash-recoverable batch processing with incremental disk writes

### What does NOT exist yet

| Gap | Importance to Dataset Goal | Complexity |
|-----|---------------------------|------------|
| GraphRAG knowledge graph | CRITICAL — connects flat observations into relational training signal | Large |
| Training set generation | CRITICAL — no dataset = no fine-tuning = no experiment results | Medium |
| LoRA fine-tuning pipeline | CRITICAL — the actual model training | Large |
| Benchmarks | CRITICAL — this IS the experiment | Medium |
| Self-improvement loop | FRONTIER — not for now, but architecture should not block it | N/A |
| Contributor system | IMPORTANT — scales data beyond solo collection | Medium |
| Enrollment flow | SMALL — gauges interest, ships fast | Small |
| Quality scoring (OQ) | IMPORTANT — filters training data quality | Medium |
| HuggingFace dataset publishing | IMPORTANT — makes experiment reproducible | Small |
| Public GitHub repo | IMPORTANT — OSS credibility | Small |

---

## Architecture: The Dataset Factory

Everything feeds into one pipeline. Here is the complete data flow from observation to trained model:

```
CAPTURE LAYER
  Human observes website + narrates (voice)
  Chrome extension captures browser events (animation, intersection, scroll, cursor)
  Screen recorder captures video (MKV)
  Audio recorder captures narration (WAV)
       │
       ▼
EXTRACTION LAYER (Pipeline Steps 1-2)
  Whisper → transcript with word timestamps
  FFmpeg → frames at 2s intervals + event boundary frames
  Event parser → typed BrowserEvent stream with clock sync
  Timeline assembler → 2-second TimelineWindow records
       │
       ▼
ANALYSIS LAYER (Pipeline Steps 3-4)
  VLM (Qwen2.5-VL-32B) → per-window FrameAnalysis
    ├── patternFactual (elements, absences, transitions, grouping, framing)
    ├── patternPoetic (scene metaphor, rhythm, motion character)
    ├── styleFactual (art movement, color/typo/composition/shape/motion profiles)
    ├── stylePoetic (personality, music analogy, emotion priority)
    ├── perceptualProfile (Ramachandran 8-principle mapping)
    └── vocabularyProfile (aesthetic direction, slop score, anti-pattern flags)
  Alignment engine → AlignmentRecord per narrated window
    ├── human key claims (pattern/quality/art_ref/color/mood/technique/perceptual)
    ├── VLM findings
    ├── match assessment (full/partial/mismatch)
    └── unique signals from each side
       │
       ▼
CATALOG LAYER (Pipeline Step 5)
  4 JSON catalogs: patterns, styles, quality, events
       │
       ▼
GRAPH LAYER (NEW — Pipeline Step 6)
  Entity extraction → GraphEntity nodes per catalog entry
  Relationship extraction → GraphRelationship edges
  Cross-session similarity → SIMILAR_TO, CONTRASTS_WITH edges
  Six perceptual layers mapped to graph structure
       │
       ▼
DATASET LAYER (NEW — on demand)
  Graph queries → instruction-response pairs
  3 formats: Alpaca (code), ShareGPT (style), ShareGPT (composition)
  Quality filtering by OQ score + slop score
  Train/val/test split (stratified by art movement + technique)
       │
       ▼
TRAINING LAYER (NEW — on demand)
  Unsloth + LoRA → fine-tuned adapters
  Base models: Qwen2.5-Coder-7B, Qwen2.5-7B, Llama-3.1-8B
       │
       ▼
EVALUATION LAYER (NEW — on demand)
  Base vs LoRA comparison
  Held-out eval set
  Published results (including null/negative)
       │
       ▼
PUBLICATION LAYER (NEW)
  HuggingFace Hub → datasets + adapters
  GitHub → scraper source
  Website → benchmark results
```

---

## Phase 1: Graph Layer (Foundation)

**Goal:** Transform flat per-session catalogs into a connected knowledge graph that enables cross-session, cross-layer training set synthesis.

**Why this is first:** Everything downstream (training sets, benchmarks, contributor quality scoring) requires the graph. Without it, observations are isolated data points — you can fine-tune on them, but you lose the relational signal that makes the six-layer model meaningful.

### 1A. Graph Store

**New file: `src/main/graphStore.ts`**

**Database: KuzuDB** (embedded, MIT license, Cypher-compatible, Node.js native addon)

Rationale over Neo4j: The Electron app already manages VLM server, FFmpeg, sox subprocesses. Adding a Neo4j server is operationally heavy for a single-user desktop tool. KuzuDB embeds like SQLite. Migration path to Neo4j exists via Cypher compatibility if the collective needs a shared server later.

**Schema:**

```cypher
-- Node tables
CREATE NODE TABLE Pattern(
  id STRING PRIMARY KEY, sessionId STRING, windowId STRING,
  classification STRING, behavior STRING, compositionRole STRING,
  technique STRING, engine STRING, triggerType STRING
)
CREATE NODE TABLE Style(
  id STRING PRIMARY KEY, sessionId STRING, windowId STRING,
  primaryMovement STRING, eraFeel STRING, confidence DOUBLE,
  temperature STRING, saturation STRING, paletteType STRING,
  gridType STRING, density STRING, whitespaceRatio STRING,
  motionPace STRING, sophisticationScore INT64, playfulnessScore INT64
)
CREATE NODE TABLE Technique(
  id STRING PRIMARY KEY, name STRING, category STRING,
  engine STRING, performanceTier STRING
)
CREATE NODE TABLE Principle(
  id STRING PRIMARY KEY, name STRING, -- Ramachandran 8
  description STRING
)
CREATE NODE TABLE ArtMovement(
  id STRING PRIMARY KEY, name STRING, era STRING
)
CREATE NODE TABLE Quality(
  id STRING PRIMARY KEY, sessionId STRING, windowId STRING,
  slopScore DOUBLE, antiPatternCount INT64,
  aestheticDirection STRING, intentionality STRING
)
CREATE NODE TABLE Observation(
  id STRING PRIMARY KEY, sessionId STRING, domain STRING,
  timestamp STRING, windowCount INT64, narrationCoverage DOUBLE
)

-- Relationship tables
CREATE REL TABLE USES_TECHNIQUE(FROM Pattern TO Technique, weight DOUBLE, evidence STRING)
CREATE REL TABLE EVOKES_STYLE(FROM Pattern TO Style, weight DOUBLE)
CREATE REL TABLE TRIGGERS_PRINCIPLE(FROM Style TO Principle, weight DOUBLE, evidence STRING)
CREATE REL TABLE REFERENCES_MOVEMENT(FROM Style TO ArtMovement, confidence DOUBLE)
CREATE REL TABLE CO_OCCURS_WITH(FROM Pattern TO Pattern, sessionId STRING)
CREATE REL TABLE SIMILAR_TO(FROM Pattern TO Pattern, similarity DOUBLE, sharedTechnique STRING)
CREATE REL TABLE CONTRASTS_WITH(FROM Pattern TO Pattern, contrastDimension STRING)
CREATE REL TABLE HAS_QUALITY(FROM Observation TO Quality)
CREATE REL TABLE CONTAINS_PATTERN(FROM Observation TO Pattern)
CREATE REL TABLE CONTAINS_STYLE(FROM Observation TO Style)
CREATE REL TABLE HUMAN_OBSERVED(FROM Observation TO Pattern, claim STRING)
CREATE REL TABLE VLM_DETECTED(FROM Observation TO Pattern, confidence DOUBLE)
CREATE REL TABLE ALIGNED_ON(FROM Pattern TO Style, humanMatch BOOLEAN, vlmMatch BOOLEAN)
```

**Implementation:**
- `GraphStore` class wrapping KuzuDB connection
- `initialize()` — creates schema if not exists
- `ingestSession(catalogs: SessionCatalogs, alignments: AlignmentRecord[])` — full session ingestion
- `query(cypher: string)` — raw Cypher access for training set generator
- Database location: `~/ScraperOutput/observer.kuzu/`

### 1B. Graph Builder

**New file: `src/main/graphBuilder.ts`**

Entity extraction logic per catalog type:

**From PatternCatalogEntry:**
- Create `Pattern` node with classification, behavior, composition role
- Create `Technique` node (or link to existing) from `techniqueAnalysis`
- Create `USES_TECHNIQUE` edge
- Create `CO_OCCURS_WITH` edges between patterns in same session

**From StyleCatalogEntry:**
- Create `Style` node with all sub-profile values flattened
- Create `ArtMovement` nodes (or link to existing) from `closestMovements`
- Create `REFERENCES_MOVEMENT` edges with confidence
- Create `Principle` nodes (or link to existing) from `perceptualProfile.dominantPrinciple`
- Create `TRIGGERS_PRINCIPLE` edge

**From QualityCatalogEntry:**
- Create `Quality` node with slop score, anti-pattern count, aesthetic direction

**From AlignmentRecord:**
- Create `HUMAN_OBSERVED` edges for claims the human made
- Create `VLM_DETECTED` edges for signals the VLM found
- Create `ALIGNED_ON` edges where both agree

**Cross-session edges (post-ingestion):**
- After ingesting a new session, query existing patterns with same classification or technique
- Compute similarity (shared technique + similar motion style + same art movement = high similarity)
- Create `SIMILAR_TO` edges where similarity > 0.6
- Create `CONTRASTS_WITH` edges where same classification but different technique or art movement

### 1C. Pipeline Integration

Add **Step 6** to `pipelineRunner.ts`:

```typescript
// After Step 5 (catalog compilation)
if (!this.isStepComplete(6)) {
  this.updateProgress(6, 'running')
  const graphStore = new GraphStore(graphDbPath)
  await graphStore.initialize()
  const graphBuilder = new GraphBuilder(graphStore)
  await graphBuilder.ingestSession(catalogs, alignments, sessionMetadata)
  await graphBuilder.buildCrossSessionEdges(sessionId)
  this.updateProgress(6, 'complete')
}
```

**Completion check:** Query graph for Observation node with this sessionId.

### Implementation Steps

1. `npm install kuzu` — add KuzuDB dependency
2. Define graph entity interfaces in `types.ts` (extend existing type system)
3. Implement `graphStore.ts` with schema creation + CRUD + Cypher query
4. Implement `graphBuilder.ts` entity extraction from each catalog type
5. Implement cross-session similarity edge creation
6. Add Step 6 to `pipelineRunner.ts` (extend `PipelineStep` to `1|2|3|4|5|6`)
7. Test with existing session data from `~/ScraperOutput/`

---

## Phase 2: Dataset Layer

**Goal:** Generate instruction-response pairs from the graph that are suitable for LoRA fine-tuning. This is where flat observations become training data.

### 2A. Training Set Generator

**New file: `src/main/trainingSetGenerator.ts`**

Three model targets, each producing a different dataset:

#### Model 1 — Pattern Coder (Alpaca format)

**Purpose:** Teach a code model to implement UI patterns from perceptual descriptions.

**Instruction source:** Pattern node properties + technique + browser events
**Input source:** Context from co-occurring patterns, scroll/cursor state
**Output source:** Initially empty (Phase 2 limitation — code output requires implementation agents or manual coding). For v1, use technique description as a structured pseudo-code output.

```json
{
  "instruction": "Implement a scroll-triggered staggered card reveal. Cards fade in from below with 150ms stagger between each. Use IntersectionObserver for triggering. Easing: cubic-bezier(0.25, 0.1, 0.25, 1.0). Compositor-only properties (transform, opacity).",
  "input": "Context: 6 cards in a CSS grid layout. Observer triggered at rootMargin -100px. Art movement context: Swiss Modernism — animation should express deliberate restraint. Sophistication score: 8/10.",
  "output": "Technical specification:\n- Engine: CSS transitions via IntersectionObserver\n- Properties: opacity (0→1), transform translateY(20px→0)\n- Duration: 400ms per card\n- Stagger: 150ms\n- Easing: cubic-bezier(0.25, 0.1, 0.25, 1.0)\n- Performance: compositor-only, will-change applied on intersection\n- Reduced motion: respects prefers-reduced-motion"
}
```

**Graph enhancement:** Query `SIMILAR_TO` patterns to add "Similar implementations use..." context. Query `CONTRASTS_WITH` to add "Avoid: spring easing here would conflict with the Swiss Modernism restraint."

#### Model 2 — Intent Interpreter (ShareGPT format)

**Purpose:** Teach a model to describe design intent the way a skilled human observer does. This is the core experiment — does training on layered human description improve aesthetic perception?

**Human turn source:** `styleFactual` fields flattened into natural language query
**GPT turn source:** `stylePoetic` + human narration from alignment records + perceptual profile explanation

```json
{
  "conversations": [
    {
      "from": "human",
      "value": "Analyze the design intent of this page: sparse scroll reveals with decelerating easing, high whitespace ratio (>40%), Swiss Modernism primary influence with Bauhaus secondary, cool-neutral color temperature, strong typographic hierarchy using geometric sans headings over humanist body text, sophistication 8/10, playfulness 3/10."
    },
    {
      "from": "gpt",
      "value": "This page practices deliberate restraint. The sparse animation density — scroll reveals only, no ambient motion — signals that every movement is earned. The decelerating easing (not linear, not spring) creates a sense of deceleration, like a thought completing itself rather than bouncing into place.\n\nThe high whitespace ratio is not emptiness but negative space as compositional element — a Swiss Modernism signature. Combined with the cool-neutral palette and geometric/humanist type pairing, the intent is: authoritative but approachable. Technical credibility through typography, warmth through the humanist body text.\n\nThe dominant Ramachandran principle here is Isolation — the single animated element per viewport creates a spotlight effect, forcing attention onto each reveal. The absence of hover micro-interactions is intentional: this design does not reward fidgeting. It rewards reading.\n\nCultural parallel: a Dieter Rams product photograph — one object, white space, nothing competing for attention."
    }
  ]
}
```

**This is the highest-value training pair type.** It encodes the kind of design judgment that base models struggle with. The quality of these pairs determines whether the experiment succeeds.

**Quality gates for inclusion:**
- Human narration must exist (alignment record present)
- Slop score < 0.5 (skip generic/template-looking sites)
- At least 3 of 6 style sub-profiles must be non-generic
- Anti-pattern count < 5 (training on broken designs teaches broken perception)

#### Model 3 — Compositor (ShareGPT format)

**Purpose:** Teach a model to assess whether patterns, styles, and techniques cohere as a whole.

**Human turn source:** Cross-session graph queries — assemble pattern sets + style profiles from one session, ask about cohesion
**GPT turn source:** Quality catalog assessments + cross-session similarity data

```json
{
  "conversations": [
    {
      "from": "human",
      "value": "Assess cohesion: A SaaS landing page uses these patterns: [scroll-reveal with stagger, parallax hero, hover-scale cards, sticky navigation]. Style: Swiss Modernism primary, Industrial Utilitarian secondary. Motion: sophisticated (8/10), sparse density, decelerating easing. Target mood: professional calm."
    },
    {
      "from": "gpt",
      "value": "High cohesion with one tension point.\n\nCohesive: Scroll-reveal with stagger + sparse density + decelerating easing forms a consistent motion language. Each animation earns its place. Sticky navigation is neutral — a UX convention that doesn't conflict.\n\nTension: Hover-scale cards introduce a playful interaction that conflicts with the 'professional calm' target at sophistication 8/10. Scale transforms are inherently energetic — they suggest invitation and exploration. In a Swiss Modernism context, opacity transitions on hover (subtle reveal, not scale) would maintain the restraint vocabulary.\n\nParallax hero: Acceptable if depth is subtle (<10% offset). Aggressive parallax would conflict with the flat, grid-based composition that Swiss Modernism demands. Recommendation: parallax only on background elements, never on text or primary content.\n\nOverall: Replace hover-scale with hover-opacity. Constrain parallax depth. Everything else coheres."
    }
  ]
}
```

**Graph queries needed:**
- `MATCH (p:Pattern)-[:CO_OCCURS_WITH]-(p2:Pattern) WHERE p.sessionId = $id RETURN p, p2` — find pattern sets
- `MATCH (s:Style)-[:REFERENCES_MOVEMENT]->(m:ArtMovement) WHERE s.sessionId = $id RETURN s, m` — find style context
- `MATCH (q:Quality) WHERE q.sessionId = $id RETURN q` — quality assessment

### 2B. Quality Filtering — OQ Score Implementation

The v3 spec defines OQ Score (0-100) measuring depth, specificity, originality, and coverage.

**Implementation approach:** Compute OQ from existing pipeline data, not as a separate scoring pass.

```typescript
interface OQScore {
  total: number  // 0-100
  breakdown: {
    layerCoverage: number     // 0-25: how many of 6 layers have data?
    specificity: number       // 0-25: anti-pattern flags, technique analysis detail
    humanDepth: number        // 0-25: narration density, mode coverage, claim count
    perceptualRichness: number // 0-25: Ramachandran principle engagement, art movement refs
  }
}
```

**Computation:**
- `layerCoverage`: (layers with non-empty data / 6) * 25. Factual = patternFactual exists. Structural = compositionProfile exists. Comparative = alignmentRecord with uniqueHumanSignal exists. Metaphorical = artReference exists. Emotional = motionStyle.playfulnessScore + sophisticationScore exist. Poetic = patternPoetic + stylePoetic exist.
- `specificity`: inverse of slop score * 12.5 + (techniqueAnalysis exists ? 6.25 : 0) + (absence observations > 3 ? 6.25 : 0)
- `humanDepth`: narrationCoverage * 10 + (all 3 modes used ? 10 : modes/3 * 10) + (keyClaims.length > 5 ? 5 : keyClaims.length)
- `perceptualRichness`: (dominantPrinciple != generic_viewpoint ? 10 : 0) + (closestMovements.length >= 2 ? 10 : closestMovements.length * 5) + (metaphors.length >= 1 ? 5 : 0)

**Threshold:** OQ < 40 excluded from training sets. OQ > 80 tagged as high-signal.

### 2C. Dataset Export

**New file: `src/main/datasetExporter.ts`**

```
output/training/
  ├── alpaca_patterns.jsonl         Model 1
  ├── sharegpt_intent.jsonl         Model 2
  ├── sharegpt_compositor.jsonl     Model 3
  ├── eval/
  │   ├── alpaca_patterns_eval.jsonl
  │   ├── sharegpt_intent_eval.jsonl
  │   └── sharegpt_compositor_eval.jsonl
  └── metadata.json
      {
        "generated": "2026-03-24T...",
        "sessionsIncluded": 42,
        "sessionsExcluded": 8,
        "exclusionReasons": { "lowOQ": 5, "highSlop": 3 },
        "pairCounts": { "patterns": 156, "intent": 89, "compositor": 34 },
        "splitRatio": { "train": 0.8, "eval": 0.2 },
        "stratification": ["artMovement", "techniqueType"],
        "oqDistribution": { "min": 41, "max": 97, "mean": 68, "median": 72 }
      }
```

**Split strategy:** 80/20 train/eval, stratified by art movement + technique type to ensure eval coverage across aesthetic styles.

### Implementation Steps

1. Define training pair interfaces in `types.ts` (AlpacaPair, ShareGPTPair, OQScore)
2. Implement OQ score computation from existing catalog + alignment data
3. Implement `trainingSetGenerator.ts` with graph-query-based pair generation
4. Implement quality filtering (OQ threshold, slop threshold, anti-pattern cap)
5. Implement `datasetExporter.ts` with JSONL export + stratified split
6. Add IPC handler: `generateTrainingSet(options)` — runs on demand, not per-session
7. Add UI trigger in renderer (button + progress + stats display)

---

## Phase 3: Training Layer

**Goal:** Fine-tune open-weight models on the generated dataset using parameter-efficient methods that run on Apple Silicon.

### 3A. LoRA Trainer (Python)

**New file: `resources/lora_trainer.py`**

Follows the exact subprocess pattern of `resources/vlm_server.py`:
- Stdin/stdout JSON-RPC communication
- Newline-delimited JSON messages
- Progress reporting via structured status messages
- Stderr for logging only

```python
# Startup protocol (matches vlm_server.py)
# Read config from stdin: { "config": { ... } }
# Send ready: { "id": 0, "result": { "status": "ready" } }

# Training progress messages:
# { "id": N, "result": { "status": "training", "epoch": 1, "step": 50, "total_steps": 200, "loss": 0.43, "eta_seconds": 120 } }

# Completion:
# { "id": N, "result": { "status": "complete", "output_dir": "...", "final_loss": 0.21, "duration_seconds": 3600 } }
```

**Training configs per model:**

| Model | Base | Format | LoRA r | LoRA alpha | Epochs | Batch | LR |
|-------|------|--------|--------|-----------|--------|-------|-----|
| Pattern Coder | Qwen2.5-Coder-7B-4bit | Alpaca | 16 | 32 | 3 | 2 | 2e-4 |
| Intent Interpreter | Qwen2.5-7B-4bit | ShareGPT | 16 | 32 | 3 | 2 | 2e-4 |
| Compositor | Qwen2.5-7B-4bit | ShareGPT | 16 | 32 | 5 | 2 | 1e-4 |

**Why Unsloth:** Apple Silicon MLX support (matches existing VLM setup), 2-4x faster than standard PEFT, 4-bit quantized training. The entire training pipeline stays on-device — no GPU cloud dependency for initial experiments.

### 3B. LoRA Trainer (TypeScript wrapper)

**New file: `src/main/loraTrainer.ts`**

Mirrors `VlmAnalyzer` class structure:
- `checkAvailability()` — verifies `unsloth` Python package installed
- `startTraining(config: TrainingConfig)` — spawns `lora_trainer.py` subprocess
- `getStatus()` — returns current training status
- `cancelTraining()` — sends shutdown message, then SIGKILL after 2s

Progress relayed to renderer via `webContents.send('training-status', status)`.

### 3C. Model Output Structure

```
output/models/
  ├── pattern-coder-v1/
  │   ├── adapter_config.json
  │   ├── adapter_model.safetensors
  │   └── training_log.json
  ├── intent-interpreter-v1/
  │   └── ...
  └── compositor-v1/
      └── ...
```

### Implementation Steps

1. Create `resources/lora_trainer.py` with Unsloth training + JSON-RPC progress
2. Create `src/main/loraTrainer.ts` subprocess manager
3. Define `TrainingConfig` and `TrainingStatus` in `types.ts`
4. Add IPC handlers: `start-training`, `get-training-status`, `cancel-training`
5. Add training panel in renderer UI
6. Test with 10-50 pairs first (smoke test before full dataset)

---

## Phase 4: Evaluation Layer

**Goal:** Answer the core experimental question — does training on layered human description data improve aesthetic perception compared to base models?

This phase IS the experiment. Not optional polish. The v3 spec commits to publishing results including null/negative outcomes.

### 4A. Benchmark Runner

**New file: `resources/benchmark_eval.py`**

Runs inference on held-out eval set with both base model and LoRA-tuned model. Same subprocess pattern.

**New file: `src/main/benchmarkRunner.ts`**

Orchestrates evaluation and computes comparison metrics.

### 4B. Evaluation Protocol

**Priority order (test the core hypothesis first):**

#### Benchmark 1: Intent Interpretation Quality (Model 2 — THE core experiment)

Given a style factual description as input, does the LoRA model produce better design intent analysis than the base model?

**Metrics:**
- **Classification accuracy:** Does the model identify the correct art movement, color temperature, motion character? (Compared against held-out VLM + human labels)
- **Perceptual depth:** Does the response reference Ramachandran principles, absence-as-design-signal, or art historical context? (Rule-based scoring: count principle references, movement references, absence observations)
- **Poetic-factual coherence:** When the model generates poetic description, does it align with its own factual classification? (LLM-as-judge: ask Qwen2.5-32B to rate coherence 1-5)
- **Human preference:** Blind A/B comparison — base model response vs LoRA response, human picks which is better design analysis. (Manual, small scale — 20-50 pairs)

**Success criteria:** LoRA model must outperform base on at least 3 of 4 metrics. If it doesn't, the training data or pair generation needs revision before claiming the approach works.

#### Benchmark 2: Pattern Implementation Quality (Model 1)

**Metrics:**
- Code correctness: AST parse success, no syntax errors
- Technique fidelity: Does generated code use the specified animation technique?
- Performance awareness: Does code respect compositor-only properties, reduced motion?

#### Benchmark 3: Composition Cohesion (Model 3)

**Metrics:**
- Does the model correctly identify tension points in pattern-style combinations?
- Quality discrimination: Given high-quality and low-quality observations, can the model rank them correctly?
- Rank correlation: LoRA model's quality ranking vs human ranking on same set (Spearman's rho)

### 4C. Benchmark Output

```
output/benchmarks/
  ├── intent-v1/
  │   ├── base_results.json
  │   ├── lora_results.json
  │   ├── comparison.json
  │   └── summary.md
  ├── patterns-v1/
  │   └── ...
  └── compositor-v1/
      └── ...
```

**comparison.json:**
```json
{
  "benchmark": "intent-interpretation-v1",
  "date": "2026-04-XX",
  "baseModel": "Qwen2.5-7B-4bit",
  "loraAdapter": "intent-interpreter-v1",
  "trainingPairs": 89,
  "evalPairs": 22,
  "results": {
    "classificationAccuracy": { "base": 0.45, "lora": 0.72, "delta": "+0.27" },
    "perceptualDepth": { "base": 1.2, "lora": 3.8, "delta": "+2.6", "maxScore": 5 },
    "poeticFactualCoherence": { "base": 2.1, "lora": 3.9, "delta": "+1.8", "maxScore": 5 },
    "humanPreference": { "base": 8, "lora": 34, "tie": 8, "loraWinRate": 0.68 }
  },
  "conclusion": "LoRA model outperforms base on 4/4 metrics. Effect strongest on perceptual depth (+217%)."
}
```

**If results are null/negative:** Publish them anyway. The spec commits to this. Analyze why — was the training data too small? Were the pairs poorly constructed? Did the quality filtering remove too much signal?

### Implementation Steps

1. Define eval split mechanism in dataset exporter (stratified 80/20)
2. Create `resources/benchmark_eval.py` — inference script for base + LoRA models
3. Create `src/main/benchmarkRunner.ts` with metric computation
4. Implement classification accuracy, perceptual depth scoring, coherence judging
5. Add benchmark UI panel showing comparison results
6. Run Model 2 benchmark first (core experiment)
7. Publish results to website benchmark section

---

## Phase 5: Publication Layer

**Goal:** Make the experiment reproducible and the tools accessible.

### 5A. HuggingFace Dataset Publishing

**New file: `src/main/datasetPublisher.ts`**

Packages training data for HuggingFace Hub upload:
- Dataset card (auto-generated from metadata.json)
- JSONL files for each model target
- License: human-authored descriptions under CC-BY-4.0
- Provenance: link each pair back to session ID (but not raw recordings)

**Dataset card includes:**
- Generation methodology
- OQ score distribution
- Quality filtering criteria
- Benchmark results (if available)
- Known limitations

### 5B. GitHub Repository

Set up `github.com/observer-lab/scraper` with:
- Source code (MIT license)
- Installation guide (macOS, Apple Silicon requirement)
- Documentation of the 6-step pipeline
- Contributing guide

### 5C. Website Integration

Update benchmark section from "TBD" to actual results:
- Comparison tables
- Key metrics highlighted
- Honest assessment of what worked and what didn't

### Implementation Steps

1. Create HuggingFace dataset card template
2. Implement `datasetPublisher.ts` with HF Hub upload (via `huggingface_hub` Python package)
3. Set up GitHub repo, write README documenting the pipeline
4. Update website benchmark section with results

---

## Phase 6: Collective + Enrollment

**Goal:** Scale data collection beyond solo observation. Build the contributor infrastructure.

### 6A. Enrollment Flow (ships first — small, independent)

A standalone web page for Cohort 01 interest registration.

**Form fields:**
- Name, Email, Role (designer/developer/researcher/hybrid/other)
- "Describe a website animation you find compelling and why" (textarea)
- Optional: portfolio/GitHub link

**Live OQ Preview:** As the user types, client-side scoring shows their observation quality:
- Word count > 50: +1
- Art movement reference: +2
- Technique reference: +2
- Emotional/perceptual language: +2
- Comparison language: +1
- Generic/slop language: -1
- Display: 0-3 "Observer" / 4-6 "Keen Observer" / 7-9 "Pattern Spotter" / 10+ "Aesthetic Analyst"

**Stack:** Static site + serverless function (Vercel) + Supabase or Google Sheet + Resend for confirmation email.

**Visual direction:** Void-black, Fragment Mono + Playfair Display, gold accent #E9C84A, cyan + violet secondary.

### 6B. Contributor System

**Separate web service** (not in Electron app — multi-user system requiring auth, server-side scoring, dedup).

**Electron-side: `src/main/contributorExporter.ts`**

"Export for Collective" button packages:
```json
{
  "contributorId": "anonymous-hash",
  "sessionCatalogs": { ... },
  "graphTriples": [ ... ],
  "alignmentRecords": [ ... ],
  "qualityMetadata": {
    "oqScore": 72,
    "slopScoreAvg": 0.23,
    "antiPatternCount": 4,
    "narrationCoverage": 0.65,
    "windowsAnalyzed": 42
  }
}
```

**Web service components:**
- Submission API (receives packages)
- OQ-based quality gate (reject < 40)
- Contributor profile + reputation tracking
- Observation deduplication (same domain + similar art movement + similar patterns = potential dupe)
- Leaderboard by OQ contribution score

### Implementation Steps

1. Design + deploy enrollment landing page
2. Implement registration form with OQ preview
3. Set up serverless backend + database
4. Implement contributor exporter in Electron
5. Build web API for submission + quality scoring
6. Contributor dashboard

---

## Phase 7: Self-Improvement Loop (Frontier — Architecture Only)

The v3 spec is explicit: "STATUS: FRONTIER CONCEPT — NOT BEING BUILT NOW."

But the architecture should not block it. The reconstruction loop requires:
1. **Describe** — model generates 6-layer description (already implemented in VLM analysis)
2. **Reconstruct** — second model pass regenerates the original from description alone (NOT implemented)
3. **Compare** — reconstruction vs original, compute fidelity delta (NOT implemented)
4. **Refine** — iterate description until fidelity converges (NOT implemented)

**What to do now:** Nothing. But ensure:
- The graph schema can store description versions (v1, v2, ... vN) per observation
- The training set generator can filter to "converged" descriptions when they exist
- The benchmark framework can measure reconstruction fidelity when that metric is defined

**Schema preparation** (add to graph but leave unused):
```cypher
CREATE NODE TABLE DescriptionVersion(
  id STRING PRIMARY KEY, observationId STRING, version INT64,
  description STRING, fidelityScore DOUBLE
)
CREATE REL TABLE REFINED_FROM(FROM DescriptionVersion TO DescriptionVersion)
```

---

## Implementation Sequence

```
Phase 1 — Graph Layer                    [2-3 weeks]
  ├── 1A. GraphStore (KuzuDB)            [3-4 days]
  ├── 1B. GraphBuilder (entity extraction) [3-4 days]
  └── 1C. Pipeline Step 6 integration    [1-2 days]

Phase 2 — Dataset Layer                  [2-3 weeks]
  ├── 2A. Training set generator         [4-5 days]
  ├── 2B. OQ score implementation        [2 days]
  └── 2C. Dataset export + splitting     [2-3 days]

Phase 3 — Training Layer                 [1-2 weeks]
  ├── 3A. lora_trainer.py                [3-4 days]
  ├── 3B. loraTrainer.ts wrapper         [2 days]
  └── 3C. Smoke test with small dataset  [1 day]

Phase 4 — Evaluation Layer               [1-2 weeks]
  ├── 4A. benchmark_eval.py              [2-3 days]
  ├── 4B. Metric computation             [2-3 days]
  └── 4C. First benchmark run            [1-2 days]

Phase 5 — Publication                    [1 week]
  ├── 5A. HuggingFace publishing         [2 days]
  ├── 5B. GitHub repo setup              [1 day]
  └── 5C. Website benchmark update       [2 days]

Phase 6 — Collective                     [parallel with 1-4]
  ├── 6A. Enrollment page                [2-3 days]  ← can ship immediately
  └── 6B. Contributor system             [1-2 weeks] ← after Phase 1
```

**Parallel tracks:**
- Track A: Phases 1 → 2 → 3 → 4 → 5 (the dataset-to-benchmark pipeline — sequential, each depends on previous)
- Track B: Phase 6A (enrollment) — ships independently, gauges interest while pipeline is built
- Track C: Phase 6B (contributor system) — starts after Phase 1 completes

---

## Critical Dependencies

| Component | Required By | Notes |
|-----------|------------|-------|
| `kuzu` npm package | Phase 1 | Embedded graph DB, native addon |
| `unsloth` Python package | Phase 3 | LoRA training, Apple Silicon |
| Existing session data | Phase 1 | Need 20+ sessions to build meaningful graph |
| `lm-evaluation-harness` | Phase 4 | EleutherAI eval framework (spec calls this out) |
| HuggingFace account | Phase 5 | For dataset + model publishing |

## Risk: Data Volume

The biggest risk to the experiment is **not enough training data.** With the current single-user Electron app, data collection is bottlenecked by one person's observation sessions. Each session produces ~20-50 timeline windows. For meaningful LoRA fine-tuning:

- **Minimum viable:** 100-200 high-quality instruction pairs (achievable with ~30-50 sessions above OQ 40)
- **Solid dataset:** 500-1000 pairs (requires ~100+ sessions or contributor system)
- **Strong results:** 2000+ pairs (requires active collective)

**Mitigation:** Start benchmarking early with small datasets. Even 50 pairs may show signal. Publish early results (even if modest) to attract contributors.

---

## v3 Spec Sections → Implementation Mapping

| Spec Section | Status | Implementation Phase |
|---|---|---|
| 01: Project Overview | Website copy | N/A (content only) |
| 02: Value Proposition | Benchmark results validate/invalidate | Phase 4 |
| 03: Observe Then Describe | BUILT — VLM + alignment pipeline | Existing |
| 04: Six Observation Layers | BUILT in VLM analysis — Graph maps to nodes | Phase 1 |
| 05: Self-Improvement Loop | FRONTIER — architecture prep only | Phase 7 |
| 06: GraphRAG | NOT BUILT | Phase 1 |
| 07: Observer Collective | NOT BUILT | Phase 6 |
| 08: Landscape / Prior Art | Website copy | N/A (content only) |
| 09: Open Source | Partial — scraper exists, rest TBD | Phase 5 |
| 10: Website Section Map | Website implementation | N/A |
| 11: Voice & Copy Rules | Website implementation | N/A |
| 12: Tech Stack | Partially implemented | Phases 1-4 fill gaps |
| 13: Funding Targets | Action items | N/A |
| 14: Pending Items | This plan addresses most | All phases |

---

## Success Criteria

The experiment succeeds if:

1. **Benchmark 1 passes:** LoRA Intent Interpreter outperforms Qwen2.5-7B base on ≥3 of 4 aesthetic perception metrics
2. **Dataset published:** Training data on HuggingFace with full provenance, CC-BY-4.0 license
3. **Results published:** Including null/negative outcomes, with analysis of what worked and what didn't
4. **Reproducible:** Anyone with Apple Silicon + the scraper can collect data, generate training sets, and fine-tune

The experiment provides valuable information even if it fails — demonstrating that layered description data does NOT improve perception would be a publishable and useful negative result.

---

*OBSERVER.LAB · v3 Implementation Plan · March 2026*
