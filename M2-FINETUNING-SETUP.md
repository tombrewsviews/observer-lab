# Fine-Tuning Setup Guide — M2 (94GB RAM)

**Machine:** M2 with 94GB unified memory (training machine)
**Date:** 2026-04-02
**Purpose:** Set up the three-phase training pipeline (continued pretraining, SFT LoRA, DPO) from spec-v6

---

## Prerequisites

- npm symlink was broken on M4 — fixed by reinstalling node via nvm:
  ```bash
  source ~/.nvm/nvm.sh
  nvm uninstall v22.14.0
  nvm install v22.14.0
  ```
- Scraper build succeeded with GPU cascade fixes compiled into `out/main/index.js` (211KB)

---

## Step 1: Clone the repo

```bash
git clone <your-repo-url> ~/Apps/ObserverLabs
cd ~/Apps/ObserverLabs
```

## Step 2: Set up Python environment

```bash
# Create a venv for training (keeps deps isolated)
python3 -m venv ~/observer-train-env
source ~/observer-train-env/bin/activate

# Core deps — the lora_trainer.py imports these:
pip install unsloth          # 2-4x faster LoRA (preferred backend)
pip install mlx-lm           # Apple Silicon fallback via MLX
pip install trl              # HuggingFace TRL (SFTTrainer, DPOTrainer)
pip install transformers     # HuggingFace transformers
pip install datasets         # HuggingFace datasets (load_dataset)
pip install torch            # PyTorch (unsloth dependency)
```

## Step 3: Download the base model

```bash
# Start with 3B for proof of concept (spec Phase 6A)
pip install huggingface-cli
huggingface-cli download meta-llama/Llama-3.2-3B --local-dir ~/models/llama-3.2-3b

# Or use unsloth's optimized version:
# The trainer will download automatically when you pass the model name
```

## Step 4: Set up the engine CLI (for dataset export + orchestration)

```bash
# Install nvm + node on the M2 if not already there
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.nvm/nvm.sh
nvm install v22.14.0

cd ~/Apps/ObserverLabs/engine
npm install
npm run build
```

## Step 5: Transfer pipeline data from M4

```bash
# On the M4, export the training datasets:
cd ~/Apps/ObserverLabs/engine
npm run dev -- export --format all --output ~/training-export/

# Transfer to M2 (pick one):
rsync -avz ~/training-export/ m2-hostname:~/training-data/
# OR: scp, AirDrop, external drive, whatever works
```

The export creates:

```
training-export/
  ├── pretraining/corpus.jsonl          # Format A (Phase A: continued pretraining)
  ├── sft/alpaca_patterns.jsonl         # Format B (Phase B: SFT - Pattern Coder)
  ├── sft/sharegpt_intent.jsonl         # Format B (Phase B: SFT - Intent Interpreter)
  ├── dpo/preferences.jsonl             # Format C (Phase C: DPO pairs)
  └── eval/held_out_*.jsonl             # Eval holdout set
```

## Step 6: Smoke-test the trainer

```bash
# Verify lora_trainer.py starts and responds
cd ~/Apps/ObserverLabs/engine/scripts
echo '{"id":1,"method":"ping"}' | python3 lora_trainer.py
# Should print: {"id":1,"result":"pong"}
```

## Step 7: Run a test training (Phase B: SFT)

```bash
# Small test to verify everything works end-to-end
echo '{"id":1,"method":"train","params":{"config":{
  "base_model": "unsloth/Llama-3.2-3B-bnb-4bit",
  "dataset_path": "~/training-data/sft/alpaca_patterns.jsonl",
  "output_dir": "~/training-output/sft-test",
  "lora_r": 16,
  "lora_alpha": 32,
  "epochs": 1,
  "batch_size": 2,
  "learning_rate": 2e-4,
  "format": "alpaca",
  "max_seq_length": 2048
}}}' | python3 lora_trainer.py
```

## Step 8: Run the three-phase pipeline (the real deal)

Once the test works, the full spec Phase 6 sequence is:

```
Phase A: pretrain method  → corpus.jsonl        → ~/training-output/pretrained/
Phase B: train method     → alpaca + sharegpt   → ~/training-output/sft/
Phase C: dpo method       → preferences.jsonl   → ~/training-output/dpo/
```

Each phase feeds the previous phase's output as the base model for the next.

## Step 9: Autoresearch (overnight optimization)

The autoresearch scripts are in `engine/src/training/autoresearch/`:

- `prepare.py` — defines eval metric
- `train.py` — the agent-modifiable training script
- `program.md` — research directions

This runs ~100 experiments overnight, each a compressed 3-phase pipeline with varied hyperparameters. Start small, let it find the winning config, then apply to 7B+.

---

## Success Criteria (go/no-go for larger models)

| Metric | Weight | Minimum for "go" | Strong signal |
|--------|--------|-------------------|---------------|
| Classification accuracy | 0.20 | +10% over base | +20% |
| Perceptual depth | 0.20 | +15% over base | +30% |
| Contrastive discrimination | 0.25 | >65% accuracy | >75% |
| Design coherence (LLM judge) | 0.20 | +0.5 over base | +1.0 |
| Human preference (blind A/B) | 0.15 | >60% prefer fine-tuned | >70% |

**Go if:** composite score ≥15% better than base, OR contrastive discrimination >65%, OR human preference >60%

**Don't go if:** contrastive discrimination ≤55% (data needs work, not more params) or classification accuracy is flat/negative (catastrophic forgetting)

---

## Scaling Path (after 3B validates)

```
Step 1: Llama 3.2 3B              ← validation (current)
Step 2: Qwen3-Coder-30B-A3B       ← first real model (MoE, 3B active, ~17GB)
Step 3: DeepSeek-Coder 33B        ← if dense model works better (~20GB)
Step 4: Qwen3-Coder-Next 80B-A3B  ← push quality ceiling (~45GB, tight for DPO)
```

---

## Bottom Line

Steps 1-6 get you set up. Step 7 proves it works. Steps 8-9 are the actual training runs. The M2's 94GB gives you room to scale up from 3B to larger models once the pipeline is validated.
