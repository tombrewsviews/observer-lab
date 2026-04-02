#!/usr/bin/env python3
"""
LoRA fine-tuning server for Observer Labs engine.

Protocol: JSON-RPC over stdin/stdout (same as vlm_server.py).
  Request:  {"id": 1, "method": "train", "params": {"config": {...}}}
  Response: {"id": 1, "result": {"status": "complete", ...}}

Methods:
  "ping"     -> "pong"
  "train"    -> run LoRA training with config
  "status"   -> current training status
  "cancel"   -> cancel training
  "shutdown" -> graceful exit
"""

import json
import sys
import os
import signal
import traceback
import threading

# Training state
training_thread = None
training_status = {"status": "idle"}
cancel_requested = False


def main():
    global training_thread, training_status, cancel_requested

    # Respond to initial ping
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

            elif method == "status":
                send_response(req_id, result=training_status)

            elif method == "cancel":
                cancel_requested = True
                send_response(req_id, result={"status": "cancelling"})

            elif method == "train":
                config = params.get("config", {})
                if not config:
                    send_response(req_id, error="No training config provided")
                    continue
                result = run_training(config, req_id)
                send_response(req_id, result=result)

            elif method == "pretrain":
                # v4: Continued pretraining phase
                config = params.get("config", {})
                if not config:
                    send_response(req_id, error="No config provided")
                    continue
                result = run_pretraining(config, req_id)
                send_response(req_id, result=result)

            elif method == "dpo":
                # v4: DPO preference optimization phase
                config = params.get("config", {})
                if not config:
                    send_response(req_id, error="No config provided")
                    continue
                result = run_dpo(config, req_id)
                send_response(req_id, result=result)

            else:
                send_response(req_id, error=f"Unknown method: {method}")

        except Exception as e:
            sys.stderr.write(f"Error: {traceback.format_exc()}\n")
            sys.stderr.flush()
            send_response(req_id, error=str(e))


def run_training(config, req_id):
    """Run LoRA fine-tuning with the given configuration."""
    global training_status, cancel_requested
    cancel_requested = False

    base_model = config.get("base_model", "")
    dataset_path = config.get("dataset_path", "")
    output_dir = config.get("output_dir", "./output")
    lora_r = config.get("lora_r", 16)
    lora_alpha = config.get("lora_alpha", 32)
    epochs = config.get("epochs", 3)
    batch_size = config.get("batch_size", 2)
    learning_rate = config.get("learning_rate", 2e-4)
    data_format = config.get("format", "alpaca")
    max_seq_length = config.get("max_seq_length", 2048)

    sys.stderr.write(f"Starting LoRA training: {base_model}\n")
    sys.stderr.write(f"Dataset: {dataset_path}\n")
    sys.stderr.write(f"Config: r={lora_r}, alpha={lora_alpha}, epochs={epochs}, lr={learning_rate}\n")
    sys.stderr.flush()

    training_status = {"status": "starting"}

    try:
        # Try Unsloth first (faster on supported hardware)
        try:
            from unsloth import FastLanguageModel
            return _train_unsloth(
                base_model, dataset_path, output_dir,
                lora_r, lora_alpha, epochs, batch_size,
                learning_rate, data_format, max_seq_length
            )
        except ImportError:
            sys.stderr.write("Unsloth not available, trying mlx_lm.lora\n")
            sys.stderr.flush()

        # Fallback to MLX-LM LoRA (Apple Silicon native)
        try:
            import mlx_lm
            return _train_mlx_lm(
                base_model, dataset_path, output_dir,
                lora_r, lora_alpha, epochs, batch_size,
                learning_rate, data_format, max_seq_length
            )
        except ImportError:
            return {
                "status": "error",
                "error": "Neither unsloth nor mlx_lm available. Install one: pip install unsloth OR pip install mlx-lm"
            }

    except Exception as e:
        training_status = {"status": "error", "error": str(e)}
        return training_status


def _train_unsloth(base_model, dataset_path, output_dir,
                   lora_r, lora_alpha, epochs, batch_size,
                   learning_rate, data_format, max_seq_length):
    """Train using Unsloth (2-4x faster than standard PEFT)."""
    global training_status, cancel_requested
    import time

    from unsloth import FastLanguageModel
    from datasets import load_dataset
    from trl import SFTTrainer
    from transformers import TrainingArguments

    start_time = time.time()

    # Load model with LoRA
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=base_model,
        max_seq_length=max_seq_length,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=lora_r,
        lora_alpha=lora_alpha,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                        "gate_proj", "up_proj", "down_proj"],
        lora_dropout=0,
        bias="none",
        use_gradient_checkpointing="unsloth",
    )

    # Load dataset
    dataset = load_dataset("json", data_files=dataset_path, split="train")

    # Format based on type
    if data_format == "alpaca":
        def format_alpaca(example):
            text = f"### Instruction:\n{example['instruction']}\n\n"
            if example.get('input'):
                text += f"### Input:\n{example['input']}\n\n"
            text += f"### Response:\n{example['output']}"
            return {"text": text}
        dataset = dataset.map(format_alpaca)
    elif data_format == "sharegpt":
        def format_sharegpt(example):
            convos = example.get("conversations", [])
            text = ""
            for msg in convos:
                role = "User" if msg["from"] == "human" else "Assistant"
                text += f"### {role}:\n{msg['value']}\n\n"
            return {"text": text}
        dataset = dataset.map(format_sharegpt)

    os.makedirs(output_dir, exist_ok=True)

    # Training
    trainer = SFTTrainer(
        model=model,
        train_dataset=dataset,
        dataset_text_field="text",
        max_seq_length=max_seq_length,
        args=TrainingArguments(
            output_dir=output_dir,
            per_device_train_batch_size=batch_size,
            num_train_epochs=epochs,
            learning_rate=learning_rate,
            fp16=False,
            bf16=True,
            logging_steps=1,
            save_strategy="epoch",
            warmup_steps=5,
            weight_decay=0.01,
            lr_scheduler_type="linear",
        ),
    )

    training_status = {"status": "training", "epoch": 0}
    trainer.train()

    # Save adapter
    model.save_pretrained(output_dir)
    tokenizer.save_pretrained(output_dir)

    duration = time.time() - start_time
    training_status = {
        "status": "complete",
        "output_dir": output_dir,
        "duration_seconds": round(duration),
    }
    return training_status


def _train_mlx_lm(base_model, dataset_path, output_dir,
                  lora_r, lora_alpha, epochs, batch_size,
                  learning_rate, data_format, max_seq_length):
    """Train using MLX-LM LoRA (Apple Silicon native)."""
    global training_status
    import time
    import subprocess

    start_time = time.time()
    training_status = {"status": "training", "epoch": 0}

    os.makedirs(output_dir, exist_ok=True)

    # MLX-LM LoRA uses CLI
    cmd = [
        "python3", "-m", "mlx_lm.lora",
        "--model", base_model,
        "--data", os.path.dirname(dataset_path),
        "--adapter-path", output_dir,
        "--train",
        "--iters", str(epochs * 100),  # approximate
        "--batch-size", str(batch_size),
        "--learning-rate", str(learning_rate),
        "--lora-layers", "16",
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)

    if result.returncode != 0:
        training_status = {"status": "error", "error": result.stderr}
        return training_status

    duration = time.time() - start_time
    training_status = {
        "status": "complete",
        "output_dir": output_dir,
        "duration_seconds": round(duration),
    }
    return training_status


def run_pretraining(config, req_id):
    """v4 Phase A: Continued pretraining on observation corpus."""
    global training_status
    import time

    corpus_path = config.get("corpus_path", "")
    base_model = config.get("base_model", "")
    output_dir = config.get("output_dir", "./pretrained")
    learning_rate = config.get("learning_rate", 2e-5)
    epochs = config.get("epochs", 1)
    max_seq_length = config.get("max_seq_length", 4096)

    sys.stderr.write(f"Starting continued pretraining: {base_model}\n")
    sys.stderr.write(f"Corpus: {corpus_path}\n")
    sys.stderr.flush()

    training_status = {"status": "starting", "phase": "pretrain"}
    start_time = time.time()

    try:
        from unsloth import FastLanguageModel
        from datasets import load_dataset
        from trl import SFTTrainer
        from transformers import TrainingArguments

        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=base_model,
            max_seq_length=max_seq_length,
            load_in_4bit=True,
        )

        # For pretraining, we use full fine-tuning or very high LoRA rank
        model = FastLanguageModel.get_peft_model(
            model,
            r=64,  # High rank for pretraining
            lora_alpha=128,
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                            "gate_proj", "up_proj", "down_proj"],
            lora_dropout=0,
            bias="none",
            use_gradient_checkpointing="unsloth",
        )

        dataset = load_dataset("json", data_files=corpus_path, split="train")
        dataset = dataset.map(lambda x: {"text": x.get("text", "")})

        os.makedirs(output_dir, exist_ok=True)

        trainer = SFTTrainer(
            model=model,
            train_dataset=dataset,
            dataset_text_field="text",
            max_seq_length=max_seq_length,
            args=TrainingArguments(
                output_dir=output_dir,
                per_device_train_batch_size=1,
                num_train_epochs=epochs,
                learning_rate=learning_rate,
                fp16=False,
                bf16=True,
                logging_steps=1,
                save_strategy="epoch",
                warmup_steps=10,
                weight_decay=0.01,
                lr_scheduler_type="cosine",
            ),
        )

        training_status = {"status": "training", "phase": "pretrain"}
        trainer.train()

        model.save_pretrained(output_dir)
        tokenizer.save_pretrained(output_dir)

        duration = time.time() - start_time
        training_status = {
            "status": "complete",
            "phase": "pretrain",
            "output_dir": output_dir,
            "duration_seconds": round(duration),
        }
        return training_status

    except ImportError:
        return {"status": "error", "error": "Unsloth required for pretraining. Install: pip install unsloth"}
    except Exception as e:
        training_status = {"status": "error", "phase": "pretrain", "error": str(e)}
        return training_status


def run_dpo(config, req_id):
    """v4 Phase C: DPO preference optimization with hard negatives."""
    global training_status
    import time

    preferences_path = config.get("preferences_path", "")
    base_model = config.get("base_model", "")  # Should be SFT output
    output_dir = config.get("output_dir", "./dpo-output")
    beta = config.get("beta", 0.1)
    learning_rate = config.get("learning_rate", 5e-5)
    epochs = config.get("epochs", 1)
    max_seq_length = config.get("max_seq_length", 2048)

    sys.stderr.write(f"Starting DPO training: {base_model}\n")
    sys.stderr.write(f"Preferences: {preferences_path}, beta={beta}\n")
    sys.stderr.flush()

    training_status = {"status": "starting", "phase": "dpo"}
    start_time = time.time()

    try:
        from unsloth import FastLanguageModel
        from datasets import load_dataset
        from trl import DPOTrainer, DPOConfig

        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=base_model,
            max_seq_length=max_seq_length,
            load_in_4bit=True,
        )

        model = FastLanguageModel.get_peft_model(
            model,
            r=16,
            lora_alpha=32,
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                            "gate_proj", "up_proj", "down_proj"],
            lora_dropout=0,
            bias="none",
            use_gradient_checkpointing="unsloth",
        )

        # DPO dataset: {prompt, chosen, rejected}
        dataset = load_dataset("json", data_files=preferences_path, split="train")

        os.makedirs(output_dir, exist_ok=True)

        dpo_config = DPOConfig(
            output_dir=output_dir,
            per_device_train_batch_size=1,
            num_train_epochs=epochs,
            learning_rate=learning_rate,
            beta=beta,
            fp16=False,
            bf16=True,
            logging_steps=1,
            save_strategy="epoch",
            warmup_steps=5,
        )

        trainer = DPOTrainer(
            model=model,
            ref_model=None,  # Use implicit reference model
            train_dataset=dataset,
            tokenizer=tokenizer,
            args=dpo_config,
        )

        training_status = {"status": "training", "phase": "dpo"}
        trainer.train()

        model.save_pretrained(output_dir)
        tokenizer.save_pretrained(output_dir)

        duration = time.time() - start_time
        training_status = {
            "status": "complete",
            "phase": "dpo",
            "output_dir": output_dir,
            "duration_seconds": round(duration),
        }
        return training_status

    except ImportError:
        return {"status": "error", "error": "Unsloth + TRL required for DPO. Install: pip install unsloth trl"}
    except Exception as e:
        training_status = {"status": "error", "phase": "dpo", "error": str(e)}
        return training_status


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
