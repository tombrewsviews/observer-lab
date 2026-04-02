#!/usr/bin/env python3
"""
Persistent VLM server for Web Curator.

Loads the model ONCE and serves analysis requests over stdin/stdout JSON-RPC.
This eliminates the 2-5 second model load overhead per frame that occurs
when spawning a new python3 process for each VLM call.

Protocol: newline-delimited JSON over stdin/stdout.
  Request:  {"id": 1, "method": "analyze", "params": {"image": "path.png", "prompt": "..."}}
  Response: {"id": 1, "result": {...}} or {"id": 1, "error": "..."}

Special methods:
  "ping"     -> {"id": N, "result": "pong"}
  "shutdown" -> graceful exit
  "stats"    -> {"id": N, "result": {"requests": N, "avg_ms": N, "model": "..."}}
"""

import json
import sys
import time
import os
import signal
import traceback

# Prevent mlx from printing to stdout
os.environ.setdefault("MLX_NO_COMPILE", "1")

def main():
    model_path = None
    model = None
    processor = None
    request_count = 0
    total_time_ms = 0

    # Read model path from first line
    try:
        init_line = sys.stdin.readline().strip()
        init_msg = json.loads(init_line)
        model_path = init_msg.get("model", "")

        if not model_path:
            send_response(0, error="No model path provided")
            sys.exit(1)

        # Load model once
        sys.stderr.write(f"Loading model: {model_path}\n")
        sys.stderr.flush()

        from mlx_vlm import load, generate
        from mlx_vlm.utils import load_config

        model, processor = load(model_path)

        send_response(0, result={"status": "ready", "model": model_path})
        sys.stderr.write(f"Model loaded and ready\n")
        sys.stderr.flush()

    except Exception as e:
        send_response(0, error=f"Failed to load model: {str(e)}")
        sys.stderr.write(f"Fatal: {traceback.format_exc()}\n")
        sys.stderr.flush()
        sys.exit(1)

    # Import generate here so it's available in the loop
    from mlx_vlm import generate

    # Main request loop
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

            elif method == "stats":
                avg_ms = total_time_ms / request_count if request_count > 0 else 0
                send_response(req_id, result={
                    "requests": request_count,
                    "avg_ms": round(avg_ms, 1),
                    "model": model_path,
                })

            elif method == "analyze":
                start = time.time()

                image_path = params.get("image")
                prompt = params.get("prompt", "")
                max_tokens = params.get("max_tokens", 4096)

                if image_path and os.path.exists(image_path):
                    output = generate(
                        model, processor, prompt,
                        image=[image_path],
                        max_tokens=max_tokens,
                        verbose=False,
                    )
                else:
                    # Text-only analysis (no image)
                    output = generate(
                        model, processor, prompt,
                        max_tokens=max_tokens,
                        verbose=False,
                    )

                elapsed_ms = (time.time() - start) * 1000
                request_count += 1
                total_time_ms += elapsed_ms

                # mlx_vlm.generate may return a GenerationResult object or a string
                # depending on version — extract the text content
                if hasattr(output, 'text'):
                    output_text = output.text
                elif isinstance(output, str):
                    output_text = output
                else:
                    output_text = str(output)

                send_response(req_id, result={
                    "output": output_text,
                    "elapsed_ms": round(elapsed_ms, 1),
                })

            else:
                send_response(req_id, error=f"Unknown method: {method}")

        except Exception as e:
            sys.stderr.write(f"Error processing request {req_id}: {traceback.format_exc()}\n")
            sys.stderr.flush()
            send_response(req_id, error=str(e))


def send_response(req_id, result=None, error=None):
    resp = {"id": req_id}
    if error is not None:
        resp["error"] = error
    else:
        resp["result"] = result
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    # Handle SIGTERM gracefully
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    main()
