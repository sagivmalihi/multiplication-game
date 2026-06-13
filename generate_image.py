#!/usr/bin/env python3
"""Generate images via the Gemini API.

Defaults to Gemini 3 Pro Image (Nano Banana Pro) with fallback to
Gemini 2.5 Flash Image. Supports reference images for character
consistency, aspect ratio, and output size.

Usage:
  uv run python generate_image.py "PROMPT" output.png \
      [--model gemini-3-pro-image-preview] [--ref ref.png]... \
      [--aspect 1:1] [--size 2K]
"""

import argparse
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

DEFAULT_MODEL = "gemini-3-pro-image-preview"
FALLBACK_MODEL = "gemini-2.5-flash-image"


def build_contents(prompt: str, refs: list[str]):
    parts = []
    for ref in refs:
        data = Path(ref).read_bytes()
        suffix = Path(ref).suffix.lower().lstrip(".")
        mime = f"image/{'jpeg' if suffix in ('jpg', 'jpeg') else suffix}"
        parts.append(types.Part.from_bytes(data=data, mime_type=mime))
    parts.append(prompt)
    return parts


def generate_image(prompt: str, output_path: str, model: str,
                   refs: list[str], aspect: str | None, size: str | None):
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        sys.exit("Error: GEMINI_API_KEY not found. Add it to your .env file.")

    client = genai.Client(api_key=api_key)

    config_kwargs = {"response_modalities": ["IMAGE", "TEXT"]}
    if aspect or size:
        image_config = {}
        if aspect:
            image_config["aspect_ratio"] = aspect
        if size:
            image_config["image_size"] = size
        config_kwargs["image_config"] = types.ImageConfig(**image_config)

    models_to_try = [model] if model != DEFAULT_MODEL else [DEFAULT_MODEL, FALLBACK_MODEL]
    response = None
    last_err = None
    for m in models_to_try:
        try:
            response = client.models.generate_content(
                model=m,
                contents=build_contents(prompt, refs),
                config=types.GenerateContentConfig(**config_kwargs),
            )
            print(f"Model: {m}")
            break
        except Exception as e:
            last_err = e
            print(f"Model {m} failed ({e}); trying fallback..." if m != models_to_try[-1] else "")
    if response is None:
        sys.exit(f"All models failed. Last error: {last_err}")

    for part in response.candidates[0].content.parts:
        if part.inline_data is not None and part.inline_data.mime_type.startswith("image/"):
            # inline_data.data is raw bytes, not base64
            Path(output_path).parent.mkdir(parents=True, exist_ok=True)
            with open(output_path, "wb") as f:
                f.write(part.inline_data.data)
            print(f"Image saved to {output_path} ({part.inline_data.mime_type})")
            return

    print("No image generated. Response text:", getattr(response, "text", None))
    sys.exit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate images via Gemini")
    parser.add_argument("prompt")
    parser.add_argument("output", nargs="?", default="output.png")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--ref", action="append", default=[],
                        help="Reference image for character/style consistency (repeatable)")
    parser.add_argument("--aspect", default=None, help="e.g. 1:1, 16:9, 3:4")
    parser.add_argument("--size", default=None, choices=["1K", "2K", "4K"],
                        help="Output resolution")
    args = parser.parse_args()
    generate_image(args.prompt, args.output, args.model, args.ref, args.aspect, args.size)
