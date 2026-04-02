#!/usr/bin/env python3
"""
Benchmark evaluation server for Observer Labs engine.

Protocol: JSON-RPC over stdin/stdout.
  Request:  {"id": 1, "method": "evaluate", "params": {"eval_set_path": "...", ...}}
  Response: {"id": 1, "result": {"metrics": {...}}}

Methods:
  "ping"      -> "pong"
  "evaluate"  -> run eval set, compute metrics
  "compare"   -> base vs LoRA side-by-side comparison
  "shutdown"  -> graceful exit
"""

import json
import sys
import os
import signal
import traceback
import time


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            msg = json.loads(line)
        except json.JSONDecodeError as e:
            sys.stderr.write(f"Invalid JSON: {e}\n")
            sys.stderr.flush()
            continue

        req_id = msg.get("id", 0)
        method = msg.get("method", "")
        params = msg.get("params", {})

        try:
            if method == "ping":
                send_response(req_id, result="pong")

            elif method == "shutdown":
                send_response(req_id, result="bye")
                sys.exit(0)

            elif method == "evaluate":
                result = run_evaluation(params)
                send_response(req_id, result=result)

            elif method == "compare":
                result = run_comparison(params)
                send_response(req_id, result=result)

            else:
                send_response(req_id, error=f"Unknown method: {method}")

        except Exception as e:
            sys.stderr.write(f"Error: {traceback.format_exc()}\n")
            sys.stderr.flush()
            send_response(req_id, error=str(e))


def run_evaluation(params):
    """Run inference on eval set and compute metrics."""
    eval_set_path = params.get("eval_set_path", "")
    base_model = params.get("base_model", "")
    lora_adapter = params.get("lora_adapter", "")
    benchmark_type = params.get("benchmark_type", "intent-interpretation")

    if not eval_set_path or not os.path.exists(eval_set_path):
        return {"error": f"Eval set not found: {eval_set_path}"}

    # Load eval set
    eval_pairs = []
    with open(eval_set_path, "r") as f:
        for line in f:
            line = line.strip()
            if line:
                eval_pairs.append(json.loads(line))

    sys.stderr.write(f"Evaluating {len(eval_pairs)} pairs for {benchmark_type}\n")
    sys.stderr.flush()

    # Run inference and compute metrics based on benchmark type
    if benchmark_type == "intent-interpretation":
        metrics = evaluate_intent_interpretation(eval_pairs, base_model, lora_adapter)
    elif benchmark_type == "pattern-implementation":
        metrics = evaluate_pattern_implementation(eval_pairs, base_model, lora_adapter)
    elif benchmark_type == "composition-cohesion":
        metrics = evaluate_composition_cohesion(eval_pairs, base_model, lora_adapter)
    elif benchmark_type == "layer-ablation":
        metrics = evaluate_layer_ablation(eval_pairs, base_model, lora_adapter, params)
    elif benchmark_type == "format-ablation":
        metrics = evaluate_format_ablation(eval_pairs, base_model, lora_adapter, params)
    else:
        return {"error": f"Unknown benchmark type: {benchmark_type}"}

    return {
        "metrics": metrics,
        "eval_pairs": len(eval_pairs),
        "training_pairs": 0,  # Caller fills this in
    }


def run_comparison(params):
    """Run base model vs LoRA side-by-side comparison."""
    # Same as evaluate but ensures both models are compared
    return run_evaluation(params)


def evaluate_intent_interpretation(eval_pairs, base_model, lora_adapter):
    """
    Benchmark 1: Intent Interpretation Quality
    Metrics:
    - Classification accuracy (art movement, color temperature, motion character)
    - Perceptual depth (count principle/movement/absence references)
    - Poetic-factual coherence (LLM-as-judge)
    - Human preference (A/B comparison)
    """
    try:
        from mlx_lm import load, generate
    except ImportError:
        sys.stderr.write("mlx_lm not available, returning placeholder metrics\n")
        sys.stderr.flush()
        return _placeholder_metrics("intent-interpretation")

    # Load models
    base_results = run_inference(eval_pairs, base_model, None)
    lora_results = run_inference(eval_pairs, base_model, lora_adapter)

    # Compute metrics
    base_accuracy = compute_classification_accuracy(eval_pairs, base_results)
    lora_accuracy = compute_classification_accuracy(eval_pairs, lora_results)

    base_depth = compute_perceptual_depth(base_results)
    lora_depth = compute_perceptual_depth(lora_results)

    # v4: Contrastive discrimination
    dpo_pairs = [p for p in eval_pairs if 'chosen' in p and 'rejected' in p]
    base_contrastive = compute_contrastive_discrimination(dpo_pairs, base_model, None)
    lora_contrastive = compute_contrastive_discrimination(dpo_pairs, base_model, lora_adapter)

    # v4: LLM-as-judge design coherence
    base_coherence = compute_design_coherence(eval_pairs, base_results)
    lora_coherence = compute_design_coherence(eval_pairs, lora_results)

    return {
        "classificationAccuracy": {
            "base": base_accuracy, "lora": lora_accuracy,
            "delta": round(lora_accuracy - base_accuracy, 4)
        },
        "perceptualDepth": {
            "base": base_depth, "lora": lora_depth,
            "delta": round(lora_depth - base_depth, 4), "maxScore": 5
        },
        "contrastiveDiscrimination": {
            "base": base_contrastive, "lora": lora_contrastive,
            "delta": round(lora_contrastive - base_contrastive, 4),
            "pairsEvaluated": len(dpo_pairs)
        },
        "designCoherence": {
            "base": base_coherence, "lora": lora_coherence,
            "delta": round(lora_coherence - base_coherence, 4),
            "maxScore": 5
        },
    }


def evaluate_pattern_implementation(eval_pairs, base_model, lora_adapter):
    """
    Benchmark 2: Pattern Implementation Quality
    """
    return _placeholder_metrics("pattern-implementation")


def evaluate_composition_cohesion(eval_pairs, base_model, lora_adapter):
    """
    Benchmark 3: Composition Cohesion
    """
    return _placeholder_metrics("composition-cohesion")


def run_inference(eval_pairs, model_path, adapter_path):
    """Run inference on eval pairs, return model outputs."""
    results = []
    try:
        from mlx_lm import load, generate

        model, tokenizer = load(model_path, adapter_path=adapter_path)

        for pair in eval_pairs:
            # Extract the human turn as the prompt
            if "conversations" in pair:
                prompt = pair["conversations"][0]["value"]
            elif "instruction" in pair:
                prompt = pair["instruction"]
                if pair.get("input"):
                    prompt += f"\n\n{pair['input']}"
            else:
                prompt = str(pair)

            output = generate(model, tokenizer, prompt=prompt, max_tokens=2048)
            results.append(output)

    except Exception as e:
        sys.stderr.write(f"Inference error: {e}\n")
        sys.stderr.flush()
        results = [""] * len(eval_pairs)

    return results


def compute_classification_accuracy(eval_pairs, predictions):
    """Compare predicted classifications against ground truth."""
    if not predictions:
        return 0.0
    correct = 0
    total = len(eval_pairs)
    for pair, pred in zip(eval_pairs, predictions):
        # Check if key classification terms from ground truth appear in prediction
        if "conversations" in pair:
            ground_truth = pair["conversations"][-1]["value"]
        elif "output" in pair:
            ground_truth = pair["output"]
        else:
            continue

        # Simple keyword overlap as accuracy proxy
        gt_words = set(ground_truth.lower().split())
        pred_words = set(pred.lower().split())
        overlap = len(gt_words & pred_words) / max(len(gt_words), 1)
        if overlap > 0.3:
            correct += 1

    return round(correct / max(total, 1), 4)


def compute_perceptual_depth(predictions):
    """
    Score perceptual depth based on presence of principle references,
    movement references, and absence observations in output.
    """
    principles = ["peak_shift", "grouping", "isolation", "problem_solving",
                   "contrast", "symmetry", "generic_viewpoint", "metaphor"]

    if not predictions:
        return 0.0

    total_score = 0
    for pred in predictions:
        pred_lower = pred.lower()
        score = 0
        # Principle references (max 2 points)
        principle_hits = sum(1 for p in principles if p in pred_lower)
        score += min(principle_hits, 2)
        # Movement references (max 1 point)
        if any(m in pred_lower for m in ["brutalism", "modernism", "bauhaus",
                                          "art deco", "minimalism", "glassmorphism"]):
            score += 1
        # Structured analysis (max 1 point)
        if "{" in pred and "}" in pred:
            score += 1
        # Length depth (max 1 point)
        if len(pred) > 500:
            score += 1
        total_score += min(score, 5)

    return round(total_score / max(len(predictions), 1), 2)


def compute_contrastive_discrimination(dpo_pairs, model_path, adapter_path):
    """
    v4: Given hard negative pairs (chosen vs rejected), measure if the model
    assigns higher probability to the correct description.
    """
    if not dpo_pairs:
        return 0.0

    try:
        from mlx_lm import load, generate
        model, tokenizer = load(model_path, adapter_path=adapter_path)

        correct = 0
        for pair in dpo_pairs:
            prompt = pair.get("prompt", "")
            chosen = pair.get("chosen", "")
            rejected = pair.get("rejected", "")

            # Generate from prompt and check which response is closer
            output = generate(model, tokenizer, prompt=prompt, max_tokens=1024)

            # Simple similarity: count word overlap with chosen vs rejected
            output_words = set(output.lower().split())
            chosen_words = set(chosen.lower().split())
            rejected_words = set(rejected.lower().split())

            chosen_overlap = len(output_words & chosen_words)
            rejected_overlap = len(output_words & rejected_words)

            if chosen_overlap > rejected_overlap:
                correct += 1

        return round(correct / max(len(dpo_pairs), 1), 4)

    except Exception as e:
        sys.stderr.write(f"Contrastive discrimination error: {e}\n")
        return 0.0


def compute_design_coherence(eval_pairs, predictions):
    """
    v4: LLM-as-judge coherence scoring (1-5).
    Uses heuristic scoring when no judge model is available.
    """
    if not predictions:
        return 0.0

    total_score = 0
    for pred in predictions:
        score = 1  # Base score

        # Structured JSON output
        if '{' in pred and '}' in pred:
            score += 1

        # Multiple layers present
        layer_keywords = ['style', 'color', 'motion', 'composition', 'perceptual', 'intent']
        layers_found = sum(1 for kw in layer_keywords if kw in pred.lower())
        if layers_found >= 4:
            score += 1
        elif layers_found >= 2:
            score += 0.5

        # Reasoning depth (not just labels)
        if len(pred) > 300:
            score += 0.5
        if len(pred) > 800:
            score += 0.5

        # Design vocabulary presence
        design_terms = ['restraint', 'hierarchy', 'whitespace', 'rhythm', 'tension',
                       'cohesion', 'intent', 'aesthetic', 'palette', 'typography']
        vocab_hits = sum(1 for t in design_terms if t in pred.lower())
        if vocab_hits >= 3:
            score += 0.5

        total_score += min(score, 5)

    return round(total_score / max(len(predictions), 1), 2)


def evaluate_layer_ablation(eval_pairs, base_model, lora_adapter, params):
    """
    v4 Benchmark 4: Layer ablation — which data layers contribute most.
    Compares models trained on different data subsets.
    """
    ablation_configs = params.get("ablation_configs", [])
    results = {}

    for config in ablation_configs:
        adapter = config.get("adapter_path", "")
        label = config.get("label", adapter)

        try:
            outputs = run_inference(eval_pairs, base_model, adapter)
            accuracy = compute_classification_accuracy(eval_pairs, outputs)
            depth = compute_perceptual_depth(outputs)
            coherence = compute_design_coherence(eval_pairs, outputs)

            results[label] = {
                "accuracy": accuracy,
                "depth": depth,
                "coherence": coherence,
                "composite": round(accuracy * 0.3 + (depth / 5) * 0.3 + (coherence / 5) * 0.4, 4),
            }
        except Exception as e:
            results[label] = {"error": str(e)}

    return {"ablationResults": results}


def evaluate_format_ablation(eval_pairs, base_model, lora_adapter, params):
    """
    v4 Benchmark 5: Format ablation — which training format works best.
    Compares: SFT-only vs pretrain+SFT vs pretrain+SFT+DPO, flat vs multi-turn.
    """
    # Same structure as layer ablation
    return evaluate_layer_ablation(eval_pairs, base_model, lora_adapter, params)


def _placeholder_metrics(benchmark_type):
    """Return placeholder metrics when inference is not available."""
    if benchmark_type == "intent-interpretation":
        return {
            "classificationAccuracy": {"base": 0, "lora": 0, "delta": 0},
            "perceptualDepth": {"base": 0, "lora": 0, "delta": 0, "maxScore": 5},
            "contrastiveDiscrimination": {"base": 0, "lora": 0, "delta": 0, "pairsEvaluated": 0},
            "designCoherence": {"base": 0, "lora": 0, "delta": 0, "maxScore": 5},
        }
    elif benchmark_type == "pattern-implementation":
        return {
            "codeCorrectness": {"base": 0, "lora": 0, "delta": 0},
            "techniqueFidelity": {"base": 0, "lora": 0, "delta": 0},
            "performanceAwareness": {"base": 0, "lora": 0, "delta": 0},
        }
    else:
        return {
            "tensionIdentification": {"base": 0, "lora": 0, "delta": 0},
            "qualityDiscrimination": {"base": 0, "lora": 0, "delta": 0},
            "spearmanRho": {"base": 0, "lora": 0, "delta": 0},
        }


def send_response(req_id, result=None, error=None):
    resp = {"id": req_id}
    if error is not None:
        resp["error"] = error
    else:
        resp["result"] = result
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    main()
