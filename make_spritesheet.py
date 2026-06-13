#!/usr/bin/env python3
"""Build game spritesheets from AI-generated video clips or grid images.

Video mode (Veo clip -> horizontal strip + JSON sidecar + gif preview):
  uv run python make_spritesheet.py video clip.mp4 out.png --frames 8 \
      [--window 0.5 0.5] [--extract-fps 24] [--period 0.55] [--select 3,7,11] \
      [--size 384] [--crop union|perframe] [--center-x] [--despill] [--gif]

Grid mode (AI grid sheet -> normalized strip):
  uv run python make_spritesheet.py grid sheet.png out.png --cols 8 --rows 1 \
      [--size 384] [--despill] [--gif]
"""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from rembg import remove, new_session


# ----------------------------------------------------------
# frame extraction + cycle detection (video mode)
# ----------------------------------------------------------

def video_duration(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", path],
        capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def extract_frames(video, tmpdir, fps, t0, t1):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", str(t0), "-to", str(t1), "-i", video,
         "-vf", f"fps={fps}", f"{tmpdir}/f_%04d.png"],
        check=True)
    return sorted(Path(tmpdir).glob("f_*.png"))


def detect_period(frames, fps, min_period_s=0.25):
    """Find the loop period: first strong local minimum of
    mean-abs-diff between frame 0 and each later frame."""
    def small_gray(p):
        img = Image.open(p).convert("L").resize((64, 36))
        return np.asarray(img, dtype=np.float32)

    base = small_gray(frames[0])
    diffs = [np.abs(small_gray(f) - base).mean() for f in frames]
    start = max(2, int(min_period_s * fps))
    best_i, best_v = None, None
    for i in range(start, len(diffs) - 1):
        if diffs[i] < diffs[i - 1] and diffs[i] <= diffs[i + 1]:
            if best_v is None or diffs[i] < best_v:
                best_i, best_v = i, diffs[i]
    if best_i is None:
        best_i = len(diffs) // 2
    return best_i / fps


# ----------------------------------------------------------
# alpha processing
# ----------------------------------------------------------

def despill_green(img):
    """Clamp green channel on semi-transparent edges (green-screen fringe)."""
    arr = np.asarray(img).astype(np.int16)
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    cap = np.maximum(r, b)
    edge = a < 250
    g = np.where(edge & (g > cap), cap, g)
    arr[..., 1] = g
    return Image.fromarray(arr.astype(np.uint8))


def alpha_bbox(img, threshold=16):
    a = np.asarray(img)[..., 3]
    ys, xs = np.where(a > threshold)
    if len(xs) == 0:
        return None
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


# ----------------------------------------------------------
# packing
# ----------------------------------------------------------

def pack_strip(images, out_path, size, crop_mode, center_x, write_gif):
    """Crop, normalize, and pack RGBA frames into a horizontal strip."""
    bboxes = [alpha_bbox(im) for im in images]
    if any(b is None for b in bboxes):
        sys.exit("A frame has no visible content after background removal.")

    if crop_mode == "union":
        ux0 = min(b[0] for b in bboxes)
        uy0 = min(b[1] for b in bboxes)
        ux1 = max(b[2] for b in bboxes)
        uy1 = max(b[3] for b in bboxes)
        if center_x:
            # union height (feet stay anchored), per-frame horizontal
            # centering compensates treadmill drift
            w = max(b[2] - b[0] for b in bboxes)
            crops = []
            for im, b in zip(images, bboxes):
                cx = (b[0] + b[2]) // 2
                x0 = max(0, cx - w // 2)
                crops.append(im.crop((x0, uy0, x0 + w, uy1)))
        else:
            crops = [im.crop((ux0, uy0, ux1, uy1)) for im in images]
    else:  # perframe
        crops = [im.crop(b) for im, b in zip(images, bboxes)]

    pad = 4
    cell_h = size
    scale = (cell_h - 2 * pad) / max(c.height for c in crops)
    scaled = [c.resize((max(1, round(c.width * scale)),
                        max(1, round(c.height * scale))), Image.LANCZOS)
              for c in crops]
    cell_w = max(s.width for s in scaled) + 2 * pad

    sheet = Image.new("RGBA", (cell_w * len(scaled), cell_h), (0, 0, 0, 0))
    for i, s in enumerate(scaled):
        x = i * cell_w + (cell_w - s.width) // 2
        y = cell_h - pad - s.height  # bottom-aligned: stable foot line
        sheet.paste(s, (x, y))

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)

    meta = {
        "image": out_path.name,
        "frameWidth": cell_w,
        "frameHeight": cell_h,
        "frameCount": len(scaled),
    }
    json_path = out_path.with_suffix(".json")
    json_path.write_text(json.dumps(meta, indent=2))
    print(f"Sheet: {out_path}  ({cell_w}x{cell_h} x {len(scaled)} frames)")
    print(f"Meta:  {json_path}")

    if write_gif:
        gif_path = out_path.with_name(out_path.stem + "-preview.gif")
        bg = Image.new("RGBA", (cell_w, cell_h), (40, 44, 52, 255))
        gif_frames = []
        for i in range(len(scaled)):
            f = bg.copy()
            cell = sheet.crop((i * cell_w, 0, (i + 1) * cell_w, cell_h))
            f.alpha_composite(cell)
            gif_frames.append(f.convert("P", palette=Image.ADAPTIVE))
        gif_frames[0].save(gif_path, save_all=True, append_images=gif_frames[1:],
                           duration=83, loop=0, disposal=2)
        print(f"Preview: {gif_path}")


def remove_backgrounds(paths_or_images, despill):
    session = new_session()
    out = []
    for item in paths_or_images:
        img = Image.open(item).convert("RGBA") if not isinstance(item, Image.Image) else item
        result = remove(img, session=session)
        if despill:
            result = despill_green(result)
        out.append(result)
        print(f"  bg removed ({len(out)}/{len(paths_or_images)})")
    return out


# ----------------------------------------------------------
# modes
# ----------------------------------------------------------

def video_mode(args):
    dur = video_duration(args.input)
    t0, t1 = args.window[0], dur - args.window[1]
    if t1 - t0 < 0.5:
        sys.exit(f"Clip too short after trimming window ({t0:.2f}..{t1:.2f}s)")

    with tempfile.TemporaryDirectory() as tmp:
        frames = extract_frames(args.input, tmp, args.extract_fps, t0, t1)
        print(f"Extracted {len(frames)} frames @ {args.extract_fps}fps from {t0:.2f}-{t1:.2f}s")
        if not frames:
            sys.exit("No frames extracted.")

        if args.select:
            indices = [int(i) for i in args.select.split(",")]
        else:
            period = args.period or detect_period(frames, args.extract_fps)
            n_in_cycle = max(args.frames, round(period * args.extract_fps))
            print(f"Cycle period: {period:.3f}s ({n_in_cycle} frames)")
            indices = [round(i * n_in_cycle / args.frames) for i in range(args.frames)]
            indices = [min(i, len(frames) - 1) for i in indices]
        print(f"Selected frame indices: {indices}")

        chosen = [frames[i] for i in indices]
        images = remove_backgrounds(chosen, args.despill)
        pack_strip(images, args.output, args.size, args.crop, args.center_x, args.gif)


def grid_mode(args):
    sheet = Image.open(args.input).convert("RGBA")
    cw, ch = sheet.width // args.cols, sheet.height // args.rows
    cells = []
    for r in range(args.rows):
        for c in range(args.cols):
            cells.append(sheet.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)))
    print(f"Sliced {len(cells)} cells of {cw}x{ch}")
    images = remove_backgrounds(cells, args.despill)
    pack_strip(images, args.output, args.size, "union", True, args.gif)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Video/grid -> spritesheet")
    sub = parser.add_subparsers(dest="mode", required=True)

    pv = sub.add_parser("video")
    pv.add_argument("input")
    pv.add_argument("output")
    pv.add_argument("--frames", type=int, default=8)
    pv.add_argument("--window", type=float, nargs=2, default=[0.5, 0.5],
                    help="Seconds to trim from start/end (Veo eases in/out)")
    pv.add_argument("--extract-fps", type=int, default=24)
    pv.add_argument("--period", type=float, default=None,
                    help="Manual cycle period in seconds (overrides auto-detect)")
    pv.add_argument("--select", default=None,
                    help="Explicit comma-separated frame indices (overrides cycle pick)")
    pv.add_argument("--size", type=int, default=384, help="Cell height px")
    pv.add_argument("--crop", choices=["union", "perframe"], default="union")
    pv.add_argument("--center-x", action="store_true",
                    help="Per-frame horizontal centering (treadmill drift fix)")
    pv.add_argument("--despill", action="store_true")
    pv.add_argument("--gif", action="store_true", help="Write animated preview gif")

    pg = sub.add_parser("grid")
    pg.add_argument("input")
    pg.add_argument("output")
    pg.add_argument("--cols", type=int, required=True)
    pg.add_argument("--rows", type=int, default=1)
    pg.add_argument("--size", type=int, default=384)
    pg.add_argument("--despill", action="store_true")
    pg.add_argument("--gif", action="store_true")

    args = parser.parse_args()
    if args.mode == "video":
        video_mode(args)
    else:
        grid_mode(args)
