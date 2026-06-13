#!/usr/bin/env python3
"""Generate short videos via Veo (Gemini API) - for sprite-sheet pipelines.

Probe access (free API calls, no generation):
  uv run python generate_video.py --probe

Generate (PAID - prints cost estimate):
  uv run python generate_video.py "PROMPT" output.mp4 \
      [--image ref.png] [--model veo-3.1-fast-generate-preview] \
      [--duration 4] [--resolution 720p] [--aspect 16:9] \
      [--negative "text, watermark"] [--seed 7]
"""

import argparse
import os
import sys
import time

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

CANDIDATE_VIDEO_MODELS = [
    "veo-3.1-fast-generate-preview",
    "veo-3.1-generate-preview",
    "veo-3.0-fast-generate-001",
    "veo-3.0-generate-001",
    "veo-2.0-generate-001",
]
CANDIDATE_IMAGE_MODELS = [
    "gemini-3-pro-image-preview",
    "gemini-2.5-flash-image",
]
# rough public pricing, $/second of generated video (video-only, 720p)
COST_PER_SEC = {"fast": 0.15, "standard": 0.40}


def get_client():
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        sys.exit("Error: GEMINI_API_KEY not found. Add it to your .env file.")
    return genai.Client(api_key=api_key)


def probe():
    client = get_client()
    print("Listing models visible to this key (matching veo/image)...")
    visible = []
    try:
        for m in client.models.list():
            name = m.name.removeprefix("models/")
            if "veo" in name or "image" in name or "imagen" in name:
                visible.append(name)
    except Exception as e:
        print(f"  models.list failed: {e}")
    for name in sorted(visible):
        print(f"  visible: {name}")

    print("\nChecking candidate models with models.get:")
    found_video = None
    for mid in CANDIDATE_VIDEO_MODELS + CANDIDATE_IMAGE_MODELS:
        try:
            client.models.get(model=mid)
            print(f"  FOUND: {mid}")
            if mid in CANDIDATE_VIDEO_MODELS and not found_video:
                found_video = mid
        except Exception:
            print(f"  not available: {mid}")

    print("\nNote: visibility does not guarantee billing-tier access.")
    print("The first real generate call is the true paid-tier probe;")
    print("a rejected call costs nothing.")
    if found_video:
        print(f"Suggested video model: {found_video}")
    else:
        print("No Veo model visible - use the fallback path:")
        print("  generate_image.py grid spritesheet + make_spritesheet.py grid mode")


def generate(args):
    client = get_client()
    source_kwargs = {"prompt": args.prompt}
    if args.image:
        source_kwargs["image"] = types.Image.from_file(location=args.image)

    # seed and generate_audio are rejected by the Gemini API surface
    # (Vertex-only) - include only what's set and supported
    config_kwargs = dict(
        number_of_videos=1,
        duration_seconds=args.duration,
        aspect_ratio=args.aspect,
        resolution=args.resolution,
    )
    if args.negative:
        config_kwargs["negative_prompt"] = args.negative
    config = types.GenerateVideosConfig(**config_kwargs)

    rate = COST_PER_SEC["fast" if "fast" in args.model else "standard"]
    print(f"Model: {args.model}  duration: {args.duration}s  "
          f"estimated cost: ~${args.duration * rate:.2f}")

    try:
        op = client.models.generate_videos(
            model=args.model,
            source=types.GenerateVideosSource(**source_kwargs),
            config=config,
        )
    except Exception as e:
        die_with_hint(e)

    deadline = time.time() + 600
    while not op.done:
        if time.time() > deadline:
            sys.exit("Timed out waiting for video generation (10 min).")
        print("  ...generating...")
        time.sleep(10)
        op = client.operations.get(op)

    if op.error:
        die_with_hint(RuntimeError(str(op.error)))

    video = op.result.generated_videos[0].video
    data = client.files.download(file=video)
    if not data and video.video_bytes:
        data = video.video_bytes
    with open(args.output, "wb") as f:
        f.write(data)
    print(f"Video saved to {args.output} ({len(data) / 1e6:.1f} MB)")


def die_with_hint(e):
    msg = str(e)
    if any(s in msg.upper() for s in ("PERMISSION", "RESOURCE_EXHAUSTED", "BILLING", "QUOTA", "429", "403")):
        print(f"Veo error: {msg}", file=sys.stderr)
        sys.exit(
            "Veo appears unavailable on this key tier.\n"
            "Fallback: generate a grid spritesheet instead:\n"
            "  uv run python generate_image.py \"8-frame run cycle sprite sheet...\" "
            "sheet-raw.png --ref master.png --aspect 16:9 --size 4K\n"
            "  uv run python make_spritesheet.py grid sheet-raw.png out.png --cols 8 --rows 1"
        )
    sys.exit(f"Veo error: {msg}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate video via Veo")
    parser.add_argument("prompt", nargs="?")
    parser.add_argument("output", nargs="?", default="output.mp4")
    parser.add_argument("--image", default=None, help="Input image for image-to-video")
    parser.add_argument("--model", default="veo-3.1-fast-generate-preview")
    parser.add_argument("--duration", type=int, default=4, help="Seconds (Veo 3.x: 4/6/8)")
    parser.add_argument("--resolution", default="720p", choices=["720p", "1080p"])
    parser.add_argument("--aspect", default="16:9", choices=["16:9", "9:16"])
    parser.add_argument("--negative", default=None)
    parser.add_argument("--seed", type=int, default=None)
    parser.add_argument("--probe", action="store_true", help="Check model access (free)")
    args = parser.parse_args()

    if args.probe:
        probe()
    elif args.prompt:
        generate(args)
    else:
        parser.print_help()
