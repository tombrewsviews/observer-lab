---
name: observer-pipeline
description: "Validate, analyze, and work with Observer/Web Curator pipeline data and training datasets. Use when working with ScraperOutput directories, pipeline validation, training data compilation, or fine-tuning from Observer data — even without project source code."
trigger: "observer, web curator, scraper output, pipeline data, training data, validate pipeline, VLM analysis, pattern catalog, style catalog, alignment, design patterns, fine-tune, fine-tuning, dataset, DPO, SFT, contrastive"
---

# Observer / Web Curator Pipeline Skill

You are working with data from the **Observer** (aka Web Curator) system — an Electron app that records web browsing sessions, analyzes UI design patterns using a Vision Language Model (VLM), and compiles structured training datasets for fine-tuning.

**You do NOT need access to the project source code to use this skill.** Everything operates on the output data directory.

---

## Quick Reference: Session Directory Layout

All data lives under `~/ScraperOutput/{YYYY-MM-DD}/{domain}/`:

```
{date}/{domain}/
├── recording/
│   ├── raw_frames/          # ~5fps JPEGs from screen capture
│   ├── narration.wav        # 16kHz mono audio (human narration)
│   └── frame-timestamps.json
├── frames/                  # Sampled frames (frame_{ms}.jpg/png)
├── transcript/
│   └── transcript.json      # Whisper segments [{id, start, end, text}]
├── timeline/
│   └── windows.json         # TimelineWindow[] (2s windows with merged state)
├── analysis/
│   ├── pattern/w_XXXX.json  # Pattern analysis per window
│   └── style/w_XXXX.json    # Style analysis per window
├── alignment/
│   └── alignment.json       # Human narration <-> VLM comparison
├── catalogs/
│   ├── patterns.json        # Compiled pattern catalog
│   ├── styles.json          # Compiled style catalog
│   ├── quality.json         # Performance & quality metrics
│   └── events.json          # Interaction event catalog
├── enrichment/
│   └── manifest.json        # Engine enrichment interface
├── metadata.json            # Session metadata & pipeline status
├── events/                  # Browser events (v2 format)
├── interactions/            # v1 interaction data
├── code/                    # HTML snapshots, inline scripts/styles
├── effects/                 # CSS animations, hover effects, frameworks
└── narration/               # Cursor targets, audio metadata
```

---

## Pipeline Steps (5 sequential, resumable)

| Step | Name | Input | Output | Check Complete |
|------|------|-------|--------|----------------|
| 1 | Transcription + Frame Sampling | recording/, interactions/ | transcript/, frames/ | frames/ has files |
| 2 | Timeline Assembly | frames/, events/, transcript/ | timeline/windows.json | windows.json exists AND has narration if transcript exists |
| 3 | VLM Analysis | timeline/windows.json, frames/ | analysis/pattern/, analysis/style/ | pattern count >= analyzable window count |
| 4 | Narration Alignment | windows.json, analysis/, transcript | alignment/alignment.json | alignment.json exists AND non-empty if narrated windows exist |
| 5 | Catalog Compilation | windows, VLM results, alignments | catalogs/, metadata.json, enrichment/ | all 4 catalog files exist |

---

## How to Validate a Session

Run these checks on any session directory to assess completeness:

### 1. Check metadata
```bash
cat ~/ScraperOutput/{date}/{domain}/metadata.json | python3 -m json.tool
```
Look for: `pipelineSteps` all showing "complete", `counts` with non-zero values.

### 2. Check frame coverage
```bash
# Total frames vs analyzed
FRAMES=$(ls ~/ScraperOutput/{date}/{domain}/frames/*.{jpg,png} 2>/dev/null | wc -l)
ANALYZED=$(ls ~/ScraperOutput/{date}/{domain}/analysis/pattern/*.json 2>/dev/null | wc -l)
echo "Frames: $FRAMES, Analyzed: $ANALYZED"
```

### 3. Check transcript exists and is parsed
```bash
cat ~/ScraperOutput/{date}/{domain}/transcript/transcript.json | python3 -c "
import json, sys
d = json.load(sys.stdin)
if isinstance(d, list): segs = d
elif d.get('segments'): segs = d['segments']
elif d.get('transcription'): segs = d['transcription']
else: segs = []
print(f'Segments: {len(segs)}')
if segs:
    first = segs[0]
    start = first.get('start', first.get('offsets', {}).get('from', 0))
    if isinstance(start, (int, float)) and start > 100: start /= 1000  # ms to s
    print(f'First segment: {start:.1f}s')
"
```

### 4. Check narration merged into windows
```bash
cat ~/ScraperOutput/{date}/{domain}/timeline/windows.json | python3 -c "
import json, sys
w = json.load(sys.stdin)
narrated = sum(1 for x in w if x.get('narration', {}).get('text') if x.get('narration'))
print(f'Windows: {len(w)}, With narration: {narrated}')
"
```
**If narrated=0 but transcript exists**: Step 2 needs re-run (windows.json was written before transcript was available).

### 5. Check alignment
```bash
cat ~/ScraperOutput/{date}/{domain}/alignment/alignment.json | python3 -c "
import json, sys
d = json.load(sys.stdin)
print(f'Alignment records: {len(d)}')
if d:
    modes = {}
    for r in d:
        m = r.get('human', {}).get('detectedMode', 'unknown')
        modes[m] = modes.get(m, 0) + 1
    print(f'Narration modes: {modes}')
    matches = sum(1 for r in d if r.get('alignment', {}).get('styleMatch') == 'full')
    print(f'Full style matches: {matches}/{len(d)}')
"
```
**If 0 records but narrated windows exist**: Alignment engine failed or didn't run.

### 6. Check catalog quality
```bash
for f in patterns styles quality events; do
  COUNT=$(cat ~/ScraperOutput/{date}/{domain}/catalogs/$f.json | python3 -c "import json,sys; print(len(json.load(sys.stdin)))")
  echo "$f: $COUNT entries"
done
```

### 7. Check VLM process (if pipeline is running)
```bash
ps aux | grep "[v]lm_server" | awk '{print "PID:", $2, "CPU:", $3"%", "MEM:", $4"%"}'
```

### 8. Check style diversity
```bash
cat ~/ScraperOutput/{date}/{domain}/catalogs/styles.json | python3 -c "
import json, sys
d = json.load(sys.stdin)
movements = {}
for s in d:
    sf = s.get('styleFactual', {})
    m = sf.get('primaryMovement', 'unknown')
    movements[m] = movements.get(m, 0) + 1
print(f'Style entries: {len(d)}')
for m, c in sorted(movements.items(), key=lambda x: -x[1]):
    print(f'  {m}: {c}')
"
```

---

## Key Data Schemas

### Pattern Analysis (analysis/pattern/w_XXXX.json)
```json
{
  "patternFactual": {
    "elementsPresent": [{"type": "...", "state": "static|animating|transitioning"}],
    "elementsAbsent": [{"type": "...", "reason": "...", "designSignal": "..."}],
    "activeTransitions": [{"element": "...", "property": "opacity|transform|...", "from": "...", "current": "...", "to": "...", "progressPercent": 45, "engine": "css|js", "easing": "..."}],
    "colorState": {},
    "cursor": {"position": "...", "element": "...", "hover state": false},
    "deltaFromPreviousFrame": ["list of changes"],
    "grouping": {"grouping_type": "stagger|grid|cluster|none", "grouping_rhythm": "fixed|accelerating|none", "stagger_ms": 100, "grouping_count": 5},
    "framing": {"framing_technique": "...", "framing_completeness": "partial|complete|none", "framing_trigger": "scroll|load|none"},
    "devtoolsDetectedInFrame": false
  },
  "patternPoetic": {
    "sceneMetaphor": "...",
    "rhythmDescription": "...",
    "motionCharacter": "...",
    "whatIsAbsentAndWhyItMatters": "...",
    "colorPoetry": "...",
    "culturalParallel": "..."
  }
}
```

### Style Analysis (analysis/style/w_XXXX.json)
```json
{
  "styleFactual": {
    "primaryMovement": "Minimalism|Brutalism|Bauhaus|...",
    "secondaryInfluences": [],
    "eraFeel": "Modern|Contemporary|...",
    "confidence": 0.85,
    "colorProfile": {"temperature": "warm|cool|neutral", "saturation": "low|medium|high", "paletteType": "monochromatic|complementary|...", "dominantTone": "...", "contrastLevel": "low|medium|high", "gradientUsage": "none|subtle|...", "mood": "calm|energetic|..."},
    "typographyProfile": {"headingClass": "geometric sans|...", "bodyClass": "...", "hierarchyStrength": "strong|moderate|weak|flat", "weightUsage": "...", "spacingCharacter": "tight|standard|loose", "decorativeText": "none|..."},
    "compositionProfile": {"gridType": "...", "symmetry": "...", "density": "sparse|balanced|dense", "whitespaceRatio": "high|balanced|low", "rhythm": "...", "focalStrategy": "...", "depthCues": "none|shadow|..."},
    "shapeLanguage": {"corners": "sharp|rounded", "lineWeight": "thin|medium|thick", "organicVsGeometric": "geometric|organic|mixed", "decorativeElements": "none|...", "iconStyle": "..."},
    "motionStyle": {"overallPace": "...", "character": "smooth|mechanical|organic", "easingPreference": "ease-out|...", "animationDensity": "sparse|moderate|dense", "playfulnessScore": 5, "sophisticationScore": 7, "recommendedDurationRangeMs": [200, 600], "recommendedEasing": "ease-out", "avoid": []},
    "artReference": {"closestMovements": [], "referenceFigures": [], "reasoning": ""}
  },
  "stylePoetic": {"personality": "...", "musicAnalogy": "...", "emotionPriority": "...", "culturalParallel": "..."}
}
```

### Alignment Record (alignment/alignment.json)
```json
[{
  "windowId": "w_0005",
  "human": {
    "narration": "This website uses a very fun animated approach...",
    "detectedMode": "pattern_description|intent_judgment|comparison",
    "keyClaims": ["pattern: animated elements on scroll", "mood: playful", "art_ref: kinetic typography"]
  },
  "vlmPattern": {"patternFactual": {}, "patternPoetic": {}},
  "vlmStyle": {"styleFactual": {}, "stylePoetic": {}},
  "alignment": {
    "patternMatch": true,
    "styleMatch": "full|partial|mismatch",
    "styleNote": "art_ref 'kinetic typography' confirmed by VLM",
    "uniqueHumanSignal": ["quality: feels premium -- subjective human judgment"],
    "uniqueVlmSignal": ["Numerical sophistication score: 8", "Aesthetic direction: luxury_refined (committed)"]
  },
  "perceptualAlignment": {
    "humanPrinciple": "peak_shift",
    "vlmPrinciple": "grouping",
    "match": false,
    "bridgeExplanation": "Human perceives peak_shift as dominant; VLM detects grouping..."
  }
}]
```

### Training Record Format (from compiler)
```json
{
  "recordId": "uuid",
  "input": {
    "referenceScreenshot": "path/to/frame.jpg",
    "structuredObservation": {
      "styleProfile": {},
      "motionProfile": {"overallPace": "...", "character": "...", "playfulnessScore": 5, "sophisticationScore": 7},
      "interactionProfile": {"triggerMechanism": "scroll", "cursorBehavior": "tracked|none", "scrollBehavior": "scroll-linked|none"},
      "patternClassification": {"taxonomyPatternId": "stagger-reveal", "confidence": 0.85, "matchedTraits": [], "missingTraits": []},
      "qualitySignals": {"slopScore": 0.1, "antiPatterns": [], "aestheticDirection": "luxury_refined", "intentionality": "committed"}
    }
  },
  "output": {
    "patternImplementation": {"taxonomyPatternId": "stagger-reveal", "library": "framer-motion", "technique": "AnimatePresence + staggerChildren", "codeTemplate": "..."},
    "adaptationNotes": "Use ease-out easing. Duration: 200-600ms. Aesthetic: luxury_refined. Mood: sophisticated."
  },
  "meta": {
    "sessionId": "2026-03-30/champions4good.club",
    "windowId": "w_0005",
    "sourceModalities": ["hybrid"],
    "qualityTier": "gold|silver|bronze"
  }
}
```

### Quality Tiers
| Tier | Criteria |
|------|----------|
| Gold | Full alignment match AND slopScore < 0.2 AND classification confidence > 0.8 AND has narration |
| Silver | (Full OR partial alignment OR no narration) AND slopScore < 0.5 AND confidence > 0.6 |
| Bronze | Everything else passing minimum bar |

---

## Training Data Export Formats

### SFT (Supervised Fine-Tuning)
```json
{"instruction": "Generate a CSS animation matching this design observation", "input": "screenshot + structured observation", "output": "pattern + implementation + adaptation notes"}
```

### DPO (Direct Preference Optimization)
```json
{"prompt": "screenshot + observation", "chosen": "gold/silver implementation", "rejected": "bronze implementation"}
```

### Contrastive
```json
{"anchor": "gold observation", "positive": "same visual cluster, different trigger", "negative": "different movement, similar trigger"}
```

---

## 41 Seed Pattern Taxonomy

**Animation (20):** fade-in, slide-in, stagger-reveal, scroll-reveal, parallax, scale-in, morph, typewriter, flip, spring-bounce, hover-lift, color-shift, counter, marquee, accordion, skeleton-loading, page-transition, cursor-follow, progress-bar, drawer-slide

**Interaction (11):** hover-reveal, drag-reorder, swipe-dismiss, tooltip, scroll-snap, modal-dialog, tab-switch, infinite-scroll, toast-notification, search-autocomplete, form-validation

**Layout (10):** hero-section, card-grid, masonry, sticky-nav, sidebar, split-screen, bento-grid, footer-sitemap, pricing-table, testimonial-carousel

---

## 11 Aesthetic Directions
1. brutally_minimal, 2. maximalist_chaos, 3. retro_futuristic, 4. organic_natural, 5. luxury_refined, 6. playful_toylike, 7. editorial_magazine, 8. brutalist_raw, 9. art_deco_geometric, 10. soft_pastel, 11. industrial_utilitarian

Each scored as: committed (4/4 checks), moderate (2-3), uncommitted (0-1)

---

## 17 Anti-Pattern Checks (Slop Detection)

**Typography:** generic_font_default, lazy_monospace, template_icon_heading, flat_type_hierarchy
**Color:** washed_out_text, untinted_neutrals, ai_default_palette, tailwind_default_primary, untinted_grays
**Layout:** over_nested_containers, template_three_column, flat_button_hierarchy
**Motion:** gratuitous_bounce, simultaneous_animation_flood, decorative_motion, flat_timing

Slop score: 0 (pristine) to 1.0 (sloppy). Critical=+0.3, moderate=+0.15, minor=+0.05. 3+ categories = +0.1 cluster penalty.

---

## 8 Ramachandran Neuroaesthetic Principles
peak_shift, grouping, isolation, problem_solving, contrast, symmetry, generic_viewpoint, metaphor

---

## 14 Absence Signals
No animations (restraint vs limitation), No hover states (mobile-first vs brutalist), No gradients (flat commitment), No border-radius (geometric choice), No shadows (flat/minimalist), No images (typography-first), No color/monochrome (editorial gravitas), No custom cursor (conventional UX), No scroll animations (performance priority), No loading animation (fast enough vs oversight), No footer (SPA/infinite scroll), No navigation (immersive experience), No decorative elements (Swiss/modernist), No idle movement (calm design)

---

## Source Modality Classification
- **hybrid**: motion data + interaction data
- **temporal_only**: motion data, no interaction
- **interaction_only**: interaction data, no motion
- **visual_only**: static composition only

---

## VLM Server Details
- Model: `mlx-community/Qwen2.5-VL-32B-Instruct-4bit` (default, ~18GB)
- Protocol: JSON-RPC over stdin/stdout (newline-delimited)
- GPU flush: Server restarts every 40 requests to prevent Metal command buffer exhaustion
- Timeouts: 300s startup, 180s per request
- Crash resilience: Up to 5 restarts per batch, 3 retries per frame, 5s GPU cooldown between restarts

---

## Common Issues & Fixes

| Issue | Cause | Fix |
|-------|-------|-----|
| 0 alignment records | No narration in windows.json | Delete windows.json, re-run pipeline (Step 2 will re-merge transcript) |
| All styles = "unknown" | VLM parsing failures | Check analysis/style/*.json for empty objects; re-run Step 3 |
| VLM timeout | Large frame + slow GPU | Increase timeout or use smaller model |
| Metal crash (SIGABRT) | GPU command buffer exhaustion | GPU flush every 40 frames handles this automatically |
| Transcript but no narration in windows | loadTranscript format mismatch | Ensure transcript.json has `segments` or `transcription` key |
| Empty catalogs | Step 3 incomplete | Check analysis/pattern/ count vs window count |

---

## Working with Data (No Source Code Needed)

### Validate entire output directory
```bash
for session in ~/ScraperOutput/*/*/; do
  domain=$(basename "$session")
  date=$(basename "$(dirname "$session")")
  frames=$(ls "$session/frames/"*.{jpg,png} 2>/dev/null | wc -l)
  analyzed=$(ls "$session/analysis/pattern/"*.json 2>/dev/null | wc -l)
  alignment=$(python3 -c "import json; print(len(json.load(open('$session/alignment/alignment.json'))))" 2>/dev/null || echo 0)
  catalogs=$(ls "$session/catalogs/"*.json 2>/dev/null | wc -l)
  echo "$date/$domain: frames=$frames analyzed=$analyzed alignment=$alignment catalogs=$catalogs/4"
done
```

### Export catalog data for fine-tuning
```python
import json, os, glob

sessions = glob.glob(os.path.expanduser('~/ScraperOutput/*/*/'))
all_patterns = []
all_styles = []

for session in sessions:
    for catalog in ['patterns', 'styles']:
        path = os.path.join(session, 'catalogs', f'{catalog}.json')
        if os.path.exists(path):
            data = json.load(open(path))
            if catalog == 'patterns': all_patterns.extend(data)
            else: all_styles.extend(data)

print(f'Total patterns: {len(all_patterns)}, styles: {len(all_styles)}')
```

### Build SFT pairs from catalogs
```python
import json, glob, os

sft_pairs = []
for session in glob.glob(os.path.expanduser('~/ScraperOutput/*/*/')):
    patterns_path = os.path.join(session, 'catalogs', 'patterns.json')
    styles_path = os.path.join(session, 'catalogs', 'styles.json')
    if not os.path.exists(patterns_path): continue

    patterns = json.load(open(patterns_path))
    styles = {s['windowId']: s for s in json.load(open(styles_path))} if os.path.exists(styles_path) else {}

    for p in patterns:
        wid = p.get('patternId', '').replace('pattern_', '')
        style = styles.get(wid, {}).get('styleFactual', {})

        sft_pairs.append({
            'instruction': f"Describe the UI design pattern observed in this screenshot.",
            'input': json.dumps({
                'classification': p.get('classification', {}),
                'behavior': p.get('behavior', {}),
                'style': {
                    'movement': style.get('primaryMovement', 'unknown'),
                    'mood': style.get('colorProfile', {}).get('mood', 'unknown'),
                    'density': style.get('compositionProfile', {}).get('density', 'unknown'),
                }
            }),
            'output': json.dumps({
                'pattern': p.get('classification', {}),
                'implementation': p.get('implementationReasoning', p.get('implementationMap', {})),
                'quality': p.get('qualityMarkers', {}),
            })
        })

print(f'Generated {len(sft_pairs)} SFT pairs')
json.dump(sft_pairs, open('sft_training.json', 'w'), indent=2)
```

---

## App Setup Requirements (for new machine)

1. **Python 3.14+**: `brew install python@3.14`
2. **MLX-VLM**: `pip3 install --break-system-packages mlx-vlm`
3. **PyTorch**: `pip3 install --break-system-packages torch`
4. **Transformers**: `pip3 install --break-system-packages transformers`
5. **Whisper**: `brew install whisper-cpp`
6. **Whisper model**: `whisper-cli -m download ggml-large-v3`
7. **VLM model** (auto-downloads or pre-fetch): `python3 -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/Qwen2.5-VL-32B-Instruct-4bit')"`
8. **Screen recording permission**: System Settings > Privacy & Security > Screen Recording
9. **Output directory**: Created automatically at `~/ScraperOutput`

### Copy from existing machine
- App: `release/mac-arm64/Web Curator.app`
- Data: `~/ScraperOutput/` (strip xattrs first: `xattr -rc ~/ScraperOutput`)
- VLM model cache: `~/.cache/huggingface/hub/models--mlx-community--Qwen2.5-VL-32B-Instruct-4bit/`
- Python packages (if version mismatch): match exact versions with `pip3 install --break-system-packages mlx-vlm==X.Y.Z transformers==X.Y.Z mlx==X.Y.Z torch==X.Y.Z`
