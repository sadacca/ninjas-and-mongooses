#!/usr/bin/env python3
"""Ingests an irregular, artist/reference-style sprite sheet into a clean
uniform-grid PNG that assets/sprites/manifest.json can address directly
(see assets/sprites/README.md's "Ingesting a reference-style sheet"
section for the full writeup this implements).

Real-world reference sheets (hand-drawn mockups, AI-generated "sprite
sheet" images, etc.) commonly have three problems a manifest-ready sheet
can't have:
  1. No real alpha transparency — the background is a baked-in checkerboard
     pattern instead.
  2. Non-uniform cell sizes/spacing per animation row, rather than one
     consistent grid.
  3. Frame content at an arbitrary native resolution that doesn't match
     any particular entity's hitbox-derived cell size.

This script crops named regions out of a source sheet, removes the
checkerboard via a border-flood-fill (only pixels connected to the crop's
edge through other background-colored pixels are cleared, so a character's
own low-saturation pixels — dark outlines, light highlights — never get
eaten unless they're actually part of the background), drops any small
disconnected blob left over (stray frame-number labels, fx fragments cut
off at a crop boundary), then nearest-neighbor-scales every requested frame
by one shared scale factor (so character size stays visually consistent
across animations instead of each frame being fit independently) and
bottom-center-anchors each onto the target cell size — matching the
anchor convention in assets/sprites/README.md.

Usage — a --row is one animation: "name:y0,y1:<x-bounds>" (y0/y1 is the
row's pixel span in the source image). <x-bounds> has two forms:
  - "x0,x1,x2,...,xN" — N+1 boundaries delimiting N *contiguous* frames
    (each xi to xi+1), for poses drawn as one adjacent strip with no gap
    between them, like a walk cycle.
  - "x0-x1,x2-x3,..." — one explicit "start-end" pair per frame, for
    sheets where each pose has its own margin/gap around it rather than
    sitting flush against its neighbor (common on a labeled-cell mockup
    sheet) — treating that as one contiguous strip would read across the
    gap into the wrong frame or an empty margin.
Multiple --row args stack top-to-bottom in the output grid, in the order
given.

  python3 tools/ingest-reference-sheet.py \\
    --source assets/sprites/reference/kage-ninja-reference-sheet.png \\
    --out assets/sprites/kage.png \\
    --cell 54x78 \\
    --row "idle:99,195:15,176,344,511" \\
    --row "walk:222,316:15,93,176,259,344,426,511"

  python3 tools/ingest-reference-sheet.py \\
    --source assets/sprites/reference/viper-grunt-reference-sheet.jpg \\
    --out assets/sprites/viperGrunt.png \\
    --cell 66x90 --independent-rows \\
    --row "idle:10,175:15-150,155-305" \\
    --row "walk:190,390:35-130,168-260,297-385,418-510"

Finding the boundary numbers for a new sheet: run --scan-row to find a
row's top/bottom y, and --scan-cols to find x dividers within a known y
range — both use the same "narrow, low-variance dark line = a border;
wide/high-variance dark region = character silhouette" heuristic, printing
candidates for you to sanity-check against the actual image rather than
trusting blindly. Only works for sheets with a drawn border/divider line
between cells; for a gapped, borderless sheet (label + character on plain
checkerboard, no box lines), estimate each frame's "x0-x1" pair visually
instead — the flood-fill + largest-component cleanup in this script
tolerates a generously-oversized crop, so err wide rather than tight.

  python3 tools/ingest-reference-sheet.py --source <sheet> --scan-row 195,330
  python3 tools/ingest-reference-sheet.py --source <sheet> --scan-cols 222,316

Requires Pillow (`pip install pillow`) — an art-authoring-time dependency
only. Nothing the game ships or runs depends on Python; this script's only
job is producing the plain PNG + manifest.json entries the existing
zero-dependency runtime (src/assets.js, src/gfx.js) already knows how to
load.
"""

import argparse
import statistics
import sys
from collections import deque

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: pip install pillow")


def is_bg(rgb):
    r, g, b = rgb
    sat = max(r, g, b) - min(r, g, b)
    v = (r + g + b) / 3
    # Tuned against a fairly typical light/dark gray checkerboard. If a
    # sheet uses a differently-colored checker (or a solid matte color),
    # adjust the saturation/brightness bounds here to match it.
    return sat <= 10 and 85 <= v <= 215


def remove_background(crop):
    rgba = crop.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    seen = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not seen[y][x]:
                seen[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not seen[y][x]:
                seen[y][x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        r, g, b, a = px[x, y]
        if not is_bg((r, g, b)):
            continue
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx]:
                seen[ny][nx] = True
                q.append((nx, ny))
    return rgba


def largest_component_only(rgba):
    w, h = rgba.size
    px = rgba.load()
    labels = [[0] * w for _ in range(h)]
    comp_id = 0
    comp_pixels = {}
    for sy in range(h):
        for sx in range(w):
            if labels[sy][sx] != 0 or px[sx, sy][3] == 0:
                continue
            comp_id += 1
            q = deque([(sx, sy)])
            labels[sy][sx] = comp_id
            pixels = []
            while q:
                x, y = q.popleft()
                pixels.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and labels[ny][nx] == 0 and px[nx, ny][3] != 0:
                        labels[ny][nx] = comp_id
                        q.append((nx, ny))
            comp_pixels[comp_id] = pixels
    if not comp_pixels:
        return rgba
    biggest = max(comp_pixels, key=lambda cid: len(comp_pixels[cid]))
    for cid, pixels in comp_pixels.items():
        if cid == biggest:
            continue
        for x, y in pixels:
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 0)
    return rgba


def clean_frame(im, rect):
    crop = im.crop(rect)
    rgba = remove_background(crop)
    return largest_component_only(rgba)


def parse_row(spec):
    """Returns (name, (y0, y1), [(x0, x1), (x2, x3), ...]) — one (x0, x1)
    pair per frame. Two x-boundary syntaxes are accepted:
      - "x0,x1,x2,...,xN": N contiguous frames, each xi to xi+1 — for
        adjacent poses with no gap between them (a walk cycle drawn as one
        continuous strip).
      - "x0-x1,x2-x3,...": explicit per-frame ranges, one "start-end" pair
        per frame, each independent — for sheets where each pose has its
        own gap around it and isn't safe to treat as one contiguous strip
        (a contiguous read across the gap could span into the neighboring
        pose or an empty margin instead of stopping at this frame's edge).
    """
    name, y_range, x_bounds = spec.split(":")
    y0, y1 = (int(v) for v in y_range.split(","))
    if "-" in x_bounds:
        pairs = []
        for part in x_bounds.split(","):
            a, b = part.split("-")
            pairs.append((int(a), int(b)))
    else:
        xs = [int(v) for v in x_bounds.split(",")]
        if len(xs) < 2:
            raise ValueError(f"--row {spec!r} needs at least 2 x boundaries (1 frame)")
        pairs = list(zip(xs, xs[1:]))
    return name, (y0, y1), pairs


def scan_row(im, y_range):
    y0, y1 = y_range
    print(f"Scanning for a horizontal border between y={y0} and y={y1} "
          f"(row top/bottom) — look for a sharp dip in average brightness:")
    for y in range(y0, y1):
        vals = [sum(im.getpixel((x, y))[:3]) / 3 for x in range(20, min(im.width, 500), 3)]
        avg = sum(vals) / len(vals)
        if avg < 110:
            print(f"  y={y}  avg_brightness={avg:.1f}")


def scan_cols(im, y_range):
    y0, y1 = y_range
    print(f"Scanning y=[{y0},{y1}] for vertical dividers "
          f"(narrow + low-variance dark columns = a border line; "
          f"wide/high-variance dark regions are the character, not a divider):")
    for x in range(im.width):
        vals = [sum(im.getpixel((x, y))[:3]) / 3 for y in range(y0, y1)]
        avg = sum(vals) / len(vals)
        sd = statistics.pstdev(vals)
        if avg < 100 and sd < 20:
            print(f"  x={x}  avg={avg:.1f}  stdev={sd:.1f}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--source", required=True, help="path to the raw reference sheet")
    p.add_argument("--out", help="output PNG path for the normalized grid sheet")
    p.add_argument("--cell", help="target cell size, e.g. 54x78 (must match the entity's hitbox — see assets/sprites/README.md)")
    p.add_argument("--row", action="append", default=[],
                    help='one animation row: "name:y0,y1:x0,x1,...,xN" for N contiguous adjacent frames, or '
                         '"name:y0,y1:x0-x1,x2-x3,..." for frames with gaps between them (a labeled-cell sheet '
                         "where each pose has its own margin, not a continuous strip) — see the module docstring. Repeatable.")
    p.add_argument("--scale-rows", help="comma-separated row names to compute the shared scale factor from (default: all rows in this invocation). "
                                         "Use this when adding rows to an already-shipped sheet, e.g. --scale-rows idle,walk, so new poses "
                                         "(which may have a much larger/smaller trimmed bounding box, e.g. a stretched jump or lunging attack) "
                                         "don't shift the established character scale and silently resize animations already in production.")
    p.add_argument("--scale", type=float, help="use this exact scale factor instead of computing one. Needed instead of --scale-rows when the new "
                                                 "poses come from a *different* source image than the character's already-shipped idle/walk sheet "
                                                 "(so there's no single invocation whose --scale-rows could span both) — pass the scale factor an "
                                                 "earlier run against that original sheet already printed, to keep this new sheet's character size "
                                                 "consistent with it. Only sensible when the new sheet was drawn at the same native resolution as the "
                                                 "original — if it wasn't (a different image-gen session can render the same character noticeably "
                                                 "larger/smaller without any pose actually changing), every frame ends up capped down uniformly and "
                                                 "looks smaller than it should; --independent-rows is usually the better fit for a same-session batch "
                                                 "of new single-pose animations in that case.")
    p.add_argument("--independent-rows", action="store_true",
                    help="fit each row's own scale independently from just its own frames, instead of one scale shared across the whole invocation "
                         "(the default, and always right for a multi-frame cycle like idle/walk — those frames must stay the same size as each other "
                         "frame-to-frame or the character visibly pulses). Use this for a batch of single-pose animations (dash, hurt, knockdown, "
                         "...) that are never shown blended together, especially from a reference sheet generated in a different session than the "
                         "character's existing art — one oversized outlier pose (a wide sword-swing trail, say) would otherwise force every other "
                         "pose in the same invocation down to its scale too. Mutually exclusive with --scale/--scale-rows.")
    p.add_argument("--scan-row", help="y0,y1 — print candidate row top/bottom borders in that range and exit")
    p.add_argument("--scan-cols", help="y0,y1 — print candidate x dividers within that row's y range and exit")
    args = p.parse_args()

    im = Image.open(args.source).convert("RGB")

    if args.scan_row:
        y0, y1 = (int(v) for v in args.scan_row.split(","))
        scan_row(im, (y0, y1))
        return
    if args.scan_cols:
        y0, y1 = (int(v) for v in args.scan_cols.split(","))
        scan_cols(im, (y0, y1))
        return

    if not (args.out and args.cell and args.row):
        p.error("--out, --cell, and at least one --row are required unless using --scan-row/--scan-cols")

    cell_w, cell_h = (int(v) for v in args.cell.split("x"))
    rows = [parse_row(spec) for spec in args.row]

    all_frames = []
    frame_row_name = []
    row_frame_counts = []
    for name, y_range, x_pairs in rows:
        frames = [clean_frame(im, (x0, y_range[0], x1, y_range[1])) for x0, x1 in x_pairs]
        all_frames.extend(frames)
        frame_row_name.extend([name] * len(frames))
        row_frame_counts.append((name, len(frames)))

    bboxes = [f.getbbox() for f in all_frames]
    if any(b is None for b in bboxes):
        sys.exit("A cropped frame ended up fully transparent — check your --row boundaries against the source image.")
    trimmed = [f.crop(b) for f, b in zip(all_frames, bboxes)]

    if args.independent_rows and (args.scale is not None or args.scale_rows):
        p.error("--independent-rows is mutually exclusive with --scale/--scale-rows")

    if args.independent_rows:
        scale_for_row = {}
        for name, y_range, x_pairs in rows:
            pool = [t for t, n in zip(trimmed, frame_row_name) if n == name]
            max_w = max(t.width for t in pool)
            max_h = max(t.height for t in pool)
            scale_for_row[name] = min(cell_w / max_w, cell_h / max_h)
    elif args.scale is not None:
        scale_for_row = {name: args.scale for name, _, _ in rows}
    else:
        scale_row_names = set(args.scale_rows.split(",")) if args.scale_rows else None
        scale_pool = [t for t, name in zip(trimmed, frame_row_name) if scale_row_names is None or name in scale_row_names]
        if not scale_pool:
            sys.exit(f"--scale-rows {args.scale_rows!r} matched none of the --row names given")
        max_w = max(t.width for t in scale_pool)
        max_h = max(t.height for t in scale_pool)
        shared_scale = min(cell_w / max_w, cell_h / max_h)
        scale_for_row = {name: shared_scale for name, _, _ in rows}

    def place(t, name):
        # scale_for_row[name] is a cap, not a mandate: a wide/tall dynamic
        # pose (a full-stretch dash, a horizontal knockdown) can have a
        # trimmed bounding box the standing-pose-derived cell size was never
        # sized for, since cell size is locked to the entity's hitbox (see
        # assets/sprites/README.md's cell-size table) — upscaling it would
        # mean widening every draw call site's centering logic across the
        # whole engine. Shrinking just this one frame a bit further to fit
        # is the low-risk trade: a handful of fast action poses render
        # slightly smaller than the row's established scale instead of
        # clipping at the cell edge (paste() would otherwise silently crop
        # symmetrically). With --independent-rows this rarely engages,
        # since the row's own scale was already fit to its own frames.
        row_scale = scale_for_row[name]
        frame_scale = min(row_scale, cell_w / t.width, cell_h / t.height)
        if frame_scale < row_scale:
            print(f"[ingest] {name!r}: capped scale {row_scale:.3f} -> {frame_scale:.3f} to fit "
                  f"{t.width}x{t.height} into {cell_w}x{cell_h} without clipping", file=sys.stderr)
        new_w = max(1, round(t.width * frame_scale))
        new_h = max(1, round(t.height * frame_scale))
        resized = t.resize((new_w, new_h), Image.NEAREST)
        canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        canvas.paste(resized, ((cell_w - new_w) // 2, cell_h - new_h), resized)
        return canvas

    placed = [place(t, name) for t, name in zip(trimmed, frame_row_name)]

    cols = max(count for _, count in row_frame_counts)
    sheet = Image.new("RGBA", (cols * cell_w, len(rows) * cell_h), (0, 0, 0, 0))
    i = 0
    manifest_snippet = {}
    for row_idx, (name, count) in enumerate(row_frame_counts):
        frame_coords = []
        for col in range(count):
            sheet.paste(placed[i], (col * cell_w, row_idx * cell_h), placed[i])
            frame_coords.append({"col": col, "row": row_idx})
            i += 1
        manifest_snippet[name] = {
            "sheet": args.out,
            "cell": {"w": cell_w, "h": cell_h},
            "frames": frame_coords,
        }

    sheet.save(args.out)
    scale_summary = ", ".join(f"{name}={s:.3f}" for name, s in scale_for_row.items())
    print(f"Saved {args.out} ({sheet.width}x{sheet.height}), scale factor(s): {scale_summary}")
    print("\nAdd/merge these entries into assets/sprites/manifest.json")
    print('(prefix each key with the entity name, e.g. "kage.idle"):\n')
    import json
    print(json.dumps(manifest_snippet, indent=2))


if __name__ == "__main__":
    main()
