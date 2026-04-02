# Web Curator — ObserverLabs Scraper

Human-in-the-loop desktop application for building LoRA training datasets from real-world website observations. Captures screen, voice narration, and browser interaction events while a human expert browses websites, then runs a multi-step analysis pipeline using a local Vision Language Model to produce structured design catalogs. A separate Training Data Compiler aggregates data across sessions into fine-tuning datasets (SFT/DPO/contrastive) for VLMs that generate website designs with animations and graphics.

## Setup

### Prerequisites

- macOS with Apple Silicon (M1/M2/M3/M4) — ~20GB RAM for 32B VLM
- Node.js 20+
- Python 3.10+ with [MLX-VLM](https://github.com/Blaizzy/mlx-vlm)
- Whisper — `whisper-cli` via homebrew (fastest), or `mlx_whisper`, or `openai-whisper`
- FFmpeg and sox — `brew install ffmpeg sox`

### Install

```bash
npm install
pip install mlx-vlm

# Verify VLM
python3 -c "from mlx_vlm import load; print('OK')"
```

### Chrome Extension

The extension captures browser events (animations, transitions, scroll, cursor, DOM mutations, style changes) during recording.

1. Open `chrome://extensions/`
2. Enable Developer Mode
3. Click "Load unpacked" and select the `extension/` directory
4. The extension communicates with the Electron app over HTTP (localhost:8765)

### Development

```bash
npm run dev          # Start dev mode
npm run build        # Build only
npm run package      # Build + package as .app
npm run package:dir  # Build + package as directory
```

## Recording a Session

1. Launch the app (`npm run dev`)
2. Open a website in Chrome (with the extension active)
3. Click the Web Curator extension icon and hit **Start Recording**
4. Browse the website — interact with animations, scroll, hover over elements
5. Narrate what you observe about the design into your mic
6. Click **Stop Recording** in the extension popup

**Important:** Always start recording from the extension popup, not the in-app shortcut. The extension-triggered path captures both screen/audio AND browser events. The in-app shortcut (Cmd+Shift+S) only captures screen and audio — no interaction data, no animation events, no style changes.

### What Gets Captured

| Source | Data |
|--------|------|
| Screen Recorder | JPEG frames at ~5fps via Electron desktopCapturer |
| Audio Manager | Mic narration at 16kHz mono WAV via sox |
| Extension Content Script | Clicks, hovers, scrolls with computed style diffs, DOM mutations, cursor tracking (200ms sampling), causal chains |
| Extension Main World | IntersectionObserver firings, console events |
| Extension Event Batch | Animation start/end with metadata (trigger, duration, easing, stagger), scroll with velocity, performance markers (FPS, dropped frames, long tasks), devtools detection |

## Pipeline

After recording, the 5-step pipeline runs automatically (or manually from the UI):

| Step | What | Output |
|------|------|--------|
| 1 | Whisper transcription + frame sampling | `transcript/`, `frames/` |
| 2 | Timeline assembly (merges frames + events + narration into 2s windows) | `timeline/windows.json` |
| 3 | VLM analysis — pattern + style per frame (~115s/frame, Qwen2.5-VL-32B) | `analysis/pattern/`, `analysis/style/` |
| 4 | Narration alignment — human claims vs VLM observations | `alignment/alignment.json` |
| 5 | Catalog compilation — patterns, styles, quality, events + implementation reasoning | `catalogs/*.json` |

Each step checks for existing output and skips if already complete (resumable).

### VLM Analysis

The VLM server (`resources/vlm_server.py`) loads a model once and serves requests over stdin/stdout JSON-RPC. Eliminates the 2-5s model load per frame.

```
Request:  {"id": 1, "method": "analyze", "params": {"image": "path.png", "prompt": "..."}}
Response: {"id": 1, "result": {"output": "...", "elapsed_ms": 1234}}
```

**Pattern Analysis** — elements present/absent, active transitions (progress %), grouping patterns (stagger/grid), framing techniques, cursor state, scroll context.

**Style Analysis** — art movement classification, color/typography/composition/shape/motion profiles, art references, perceptual profile (Ramachandran principles).

**Anti-Pattern Detection** — 17 heuristic checks across typography, color, motion, layout. Produces a slop score (0-1) and aesthetic direction classification.

**Source Modality Tagging** — each catalog entry tagged as `visual_only`, `temporal_only`, `interaction_only`, or `hybrid` based on which data sources contributed.

## Training Data Compiler

A second-phase system that reads accumulated session data across multiple recordings and produces fine-tuning datasets.

```bash
npx tsx scripts/test-training-compiler.ts
```

Or programmatically:

```typescript
import { compileTrainingData } from './src/training'

await compileTrainingData({
  sessionPaths: ['/path/to/session1', '/path/to/session2'],
  taxonomyDir: 'src/training/taxonomy',
  outputDir: '/path/to/output',
  formats: ['sft', 'dpo', 'contrastive'],
  clusteringThreshold: 0.75,
  classificationThreshold: 0.6,
  minClusterSize: 2,
})
```

### Compiler Steps

| Step | What | Output |
|------|------|--------|
| A | Load all session catalogs + alignments | In-memory session data |
| B | Resolve observations against pattern taxonomy (41 seed patterns) | Classification map |
| C | Cross-session visual clustering + behavioral variation analysis | Contrastive sets |
| D | Assemble training records with quality tiering (gold/silver/bronze) | TrainingRecord[] |
| E | Export to JSONL formats | `training_sft.jsonl`, `training_dpo.jsonl`, `training_contrastive.jsonl` |

### Pattern Taxonomy

41 seed patterns across 3 categories with open-source implementation templates:

- **Animation** (20) — fade-in, slide-in, stagger-reveal, scroll-reveal, parallax, scale-in, morph, typewriter, flip, spring-bounce, hover-lift, color-shift, counter, marquee, accordion, skeleton-loading, page-transition, cursor-follow, progress-bar, drawer-slide
- **Interaction** (11) — hover-reveal, drag-reorder, swipe-dismiss, tooltip, scroll-snap, modal-dialog, tab-switch, infinite-scroll, toast-notification, search-autocomplete, form-validation
- **Layout** (10) — hero-section, card-grid, masonry, sticky-nav, sidebar, split-screen, bento-grid, footer-sitemap, pricing-table, testimonial-carousel

Each pattern includes signatures (required/optional/excluding traits), open-source implementations (CSS, Framer Motion, GSAP), and named variations.

### Export Formats

- **SFT** — instruction/input/output triples. Input = screenshot + structured observation. Output = pattern implementation + adaptation notes.
- **DPO** — chosen (gold/silver tier) vs rejected (bronze tier) pairs for preference optimization.
- **Contrastive** — anchor/positive/negative triplets from visual clusters with behavioral variation.

### Quality Tiering

| Tier | Criteria |
|------|----------|
| Gold | Full alignment match, slop < 0.2, classification confidence > 0.8, has narration |
| Silver | Partial alignment or no narration, slop < 0.5, confidence > 0.6 |
| Bronze | Everything else passing minimum quality bar |

## Session Data Structure

```
{date}/{domain}/
  metadata.json
  recording/
    raw_frames/              # ~5fps JPEG frames
    narration.wav            # 16kHz mono
    frame-timestamps.json
  frames/                    # Sampled at configured interval
  transcript/
    transcript.json          # Filtered Whisper output
  timeline/
    windows.json             # 2s time windows
  analysis/
    pattern/                 # Per-window VLM pattern analysis
    style/                   # Per-window VLM style analysis
  alignment/
    alignment.json           # Human-VLM alignment records
  catalogs/
    patterns.json            # Classified patterns with sourceModality + implementationReasoning
    styles.json              # Style profiles with perceptual + vocabulary profiles
    quality.json             # Performance + cohesion + slop scores
    events.json              # Cursor/scroll/network correlations
  interactions/              # Raw browser event data from extension
  events/                    # Batched browser events
  effects/                   # CSS animations, hover effects, scroll effects
  code/                      # HTML snapshots
  enrichment/
    manifest.json            # Interface to engine repo
```

## Architecture

See `docs/system-architecture-2026-03-30.md` for the full system architecture document.

```
┌──────────────────────────────────────────────────────────────┐
│ Electron App                                                  │
│                                                               │
│  Main Process                     Renderer (React)            │
│  ├── Capture                      └── Session management      │
│  │   ├── screenRecorder.ts            Pipeline status          │
│  │   ├── audioManager.ts              Session detail view      │
│  │   └── nativeMessaging.ts                                   │
│  │                                                            │
│  ├── Pipeline (5 steps)           Python Sidecar              │
│  │   ├── narrationTranscriber     └── vlm_server.py           │
│  │   ├── timelineAssembler            Persistent Qwen2.5-VL   │
│  │   ├── vlmAnalyzer                  JSON-RPC over stdin     │
│  │   ├── alignmentEngine                                      │
│  │   └── catalogCompiler                                      │
│  │       ├── schemaNormalizer                                 │
│  │       └── antiPatternDetector                              │
│  │                                                            │
│  └── Training Compiler                                        │
│      ├── taxonomy (41 patterns)                               │
│      ├── clustering                                           │
│      ├── taxonomyResolver                                     │
│      ├── recordAssembler                                      │
│      └── exporter (SFT/DPO/contrastive)                      │
└──────────────────────────────────────────────────────────────┘

┌─────────────────────────┐
│ Chrome Extension (MV3)  │
│ ├── content-script.js   │ Interactions, DOM mutations, styles,
│ ├── main-world.js       │ IntersectionObserver, console
│ ├── popup.js            │ Recording controls
│ └── background.js       │ Message relay
└─────────────────────────┘
```

## Catalog Contract

The catalogs are the interface to the [engine](../engine). Types defined in `src/main/types.ts`:

- `PatternCatalogEntry` — classification, behavior, technique, sourceModality, implementationReasoning
- `StyleCatalogEntry` — styleFactual, perceptual profile, vocabulary profile, sourceModality
- `QualityCatalogEntry` — performance, slop score, cohesion assessment
- `EventCatalogEntry` — cursor associations, scroll correlations, interaction timings
- `AlignmentRecord` — human narration claims vs VLM analysis, match assessment

Changes to these types should be coordinated with the engine's `src/ingest/catalogValidator.ts`.

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Output Directory | — | Where sessions are saved |
| Frame Interval | 2s | Seconds between extracted frames |
| VLM Model | `Qwen2.5-VL-32B-Instruct-4bit` | MLX-VLM model for analysis |
| Extract at Event Boundaries | true | Extract extra frames at animation/interaction events |
| Window Duration | 2s | Timeline window size |
| Auto-run Pipeline | false | Run pipeline automatically after recording stops |
