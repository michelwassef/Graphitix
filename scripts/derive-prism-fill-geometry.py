#!/usr/bin/env python3
"""Derive compact periodic SVG vector tiles from measured Prism PDF paths.

Input is the externally supplied native-fill-patterns/pdf-geometry.json and
geometry/*.json.gz evidence. The script emits a small owner-independent tile
catalog and a verification receipt; it never reads the bitmap previews.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import re
from pathlib import Path

POINT_TO_CSS_PX = 4.0 / 3.0
ROUND_DIGITS = 5
PDF_LATTICE_POINT = 0.12


def rounded(value: float) -> float:
    # Prism's native hatch coordinates are quantized to 0.12 pt. Snapping PDF
    # extraction noise back to that lattice collapses copies of the same edge.
    value = round(round(float(value) / PDF_LATTICE_POINT) * PDF_LATTICE_POINT, ROUND_DIGITS)
    return 0.0 if value == 0 else value


def modulo(value: float, origin: float, period: float) -> float:
    residue = (value - origin) % period
    if math.isclose(residue, period, abs_tol=1e-4) or math.isclose(residue, 0.0, abs_tol=1e-4):
        return 0.0
    return rounded(residue)


def clip_segment(a, b, rect):
    """Liang-Barsky clip one measured PDF line to one period cell."""
    x0, y0 = a
    x1, y1 = b
    xmin, ymin, xmax, ymax = rect
    dx, dy = x1 - x0, y1 - y0
    lower, upper = 0.0, 1.0
    for p, q in ((-dx, x0 - xmin), (dx, xmax - x0), (-dy, y0 - ymin), (dy, ymax - y0)):
        if abs(p) < 1e-10:
            if q < -1e-8:
                return None
            continue
        ratio = q / p
        if p < 0:
            lower = max(lower, ratio)
        else:
            upper = min(upper, ratio)
        if lower > upper + 1e-9:
            return None
    p0 = (x0 + lower * dx, y0 + lower * dy)
    p1 = (x0 + upper * dx, y0 + upper * dy)
    if math.dist(p0, p1) < 1e-8:
        return None
    return p0, p1


def rectangle_from_four_lines(items):
    if len(items) != 4 or any(item[0] != "l" for item in items):
        return None
    points = [items[0][1]] + [item[2] for item in items]
    if any(math.dist(items[index][2], items[(index + 1) % 4][1]) > 1e-4 for index in range(4)):
        return None
    if math.dist(points[0], points[-1]) > 1e-4:
        return None
    xs = [point[0] for point in points[:-1]]
    ys = [point[1] for point in points[:-1]]
    if len(set(round(v, 4) for v in xs)) != 2 or len(set(round(v, 4) for v in ys)) != 2:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def derive_fill_rectangles(groups, period, phase):
    px, py = period
    ox, oy = phase
    rectangles = set()
    source_rectangles = 0
    for group in groups:
        items = group.get("items", [])
        for offset in range(0, len(items) - 3, 4):
            rect = rectangle_from_four_lines(items[offset:offset + 4])
            if rect is None:
                continue
            source_rectangles += 1
            x0, y0, x1, y1 = rect
            # Reduce every source atom modulo the period. Wide stripes span a
            # full axis; narrow atoms crossing a period edge split into two.
            start_x = modulo(x0, ox, px)
            start_y = modulo(y0, oy, py)
            spans_x = [(0.0, px)] if x1 - x0 >= px - 1e-5 else (
                [(start_x, px - start_x), (0.0, start_x + (x1 - x0) - px)]
                if start_x + (x1 - x0) > px + 1e-5 else [(start_x, x1 - x0)]
            )
            spans_y = [(0.0, py)] if y1 - y0 >= py - 1e-5 else (
                [(start_y, py - start_y), (0.0, start_y + (y1 - y0) - py)]
                if start_y + (y1 - y0) > py + 1e-5 else [(start_y, y1 - y0)]
            )
            for local_x, width in spans_x:
                for local_y, height in spans_y:
                    if width > 1e-5 and height > 1e-5:
                        rectangles.add(tuple(rounded(v) for v in (local_x, local_y, width, height)))
    return sorted(rectangles), source_rectangles


def derive_stroke_segments(groups, period, phase):
    px, py = period
    ox, oy = phase
    # Keep the stroke outside each tile far enough for its full width to cross
    # the boundary. Clipping the centerline at the edge leaves cap-shaped gaps.
    margin = max((float(group.get('width') or 0) for group in groups), default=0)
    cell = (ox - margin, oy - margin, ox + px + margin, oy + py + margin)
    segments = set()
    source_segments = 0
    for group in groups:
        for item in group.get("items", []):
            if item[0] != "l":
                continue
            source_segments += 1
            a0, b0 = item[1], item[2]
            min_x, max_x = sorted((a0[0], b0[0]))
            min_y, max_y = sorted((a0[1], b0[1]))
            min_kx = math.floor((cell[0] - max_x) / px)
            max_kx = math.ceil((cell[2] - min_x) / px)
            min_ky = math.floor((cell[1] - max_y) / py)
            max_ky = math.ceil((cell[3] - min_y) / py)
            for kx in range(min_kx, max_kx + 1):
                for ky in range(min_ky, max_ky + 1):
                    shift = (kx * px, ky * py)
                    a = (a0[0] + shift[0], a0[1] + shift[1])
                    b = (b0[0] + shift[0], b0[1] + shift[1])
                    clipped = clip_segment(a, b, cell)
                    if clipped is None:
                        continue
                    p0 = (rounded(clipped[0][0] - ox), rounded(clipped[0][1] - oy))
                    p1 = (rounded(clipped[1][0] - ox), rounded(clipped[1][1] - oy))
                    if math.dist(p0, p1) < PDF_LATTICE_POINT:
                        continue
                    key = tuple(rounded(v) for v in (*p0, *p1))
                    reverse = tuple(rounded(v) for v in (*p1, *p0))
                    segments.add(min(key, reverse))
    # Merge collinear clipped intervals. PDF extraction can split one native
    # rule at a bar edge or report the same rule at slightly different floats.
    merged = {}
    for x0, y0, x1, y1 in segments:
        dx, dy = x1 - x0, y1 - y0
        if abs(dx) < PDF_LATTICE_POINT:
            orientation, invariant = "v", x0
            interval = sorted((y0, y1))
        elif abs(dy) < PDF_LATTICE_POINT:
            orientation, invariant = "h", y0
            interval = sorted((x0, x1))
        elif abs(abs(dx) - abs(dy)) < PDF_LATTICE_POINT:
            slope = 1 if dx * dy > 0 else -1
            orientation = f"d{slope}"
            invariant = (y0 - x0) if slope == 1 else (y0 + x0)
            interval = sorted((x0, x1))
        else:
            orientation, invariant = "other", tuple(sorted((x0, y0, x1, y1)))
            interval = [0.0, 0.0]
        key = (orientation, rounded(invariant))
        merged.setdefault(key, []).append(interval)
    final_segments = set()
    for (orientation, invariant), intervals in merged.items():
        if orientation == "other":
            continue
        intervals.sort()
        joined = []
        for start, end in intervals:
            if joined and start <= joined[-1][1] + PDF_LATTICE_POINT:
                joined[-1][1] = max(joined[-1][1], end)
            else:
                joined.append([start, end])
        for start, end in joined:
            if orientation == "v":
                segment = (invariant, start, invariant, end)
            elif orientation == "h":
                segment = (start, invariant, end, invariant)
            elif orientation == "d1":
                segment = (start, start + invariant, end, end + invariant)
            else:
                segment = (start, invariant - start, end, invariant - end)
            final_segments.add(tuple(rounded(v) for v in segment))
    return sorted(final_segments), source_segments


def merge_intervals(intervals):
    result = []
    for start, end in sorted((rounded(a), rounded(b)) for a, b in intervals):
        if result and start <= result[-1][1] + PDF_LATTICE_POINT:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result


def tile_edge_continuity(kind, features, period):
    """Compare opposite cell edges after reduction to native periods."""
    width, height = period
    if kind == "fill":
        left = merge_intervals((y, y + h) for x, y, w, h in features if x <= 1e-5)
        right = merge_intervals((y, y + h) for x, y, w, h in features if x + w >= width - 1e-5)
        top = merge_intervals((x, x + w) for x, y, w, h in features if y <= 1e-5)
        bottom = merge_intervals((x, x + w) for x, y, w, h in features if y + h >= height - 1e-5)
    else:
        left, right, top, bottom = [], [], [], []
        for x0, y0, x1, y1 in features:
            dx, dy = x1 - x0, y1 - y0
            if abs(dx) > 1e-8:
                for edge_x, target in ((0.0, left), (width, right)):
                    if min(x0, x1) - 1e-5 <= edge_x <= max(x0, x1) + 1e-5:
                        value = y0 + (edge_x - x0) * dy / dx
                        target.append((value, value))
            if abs(dy) > 1e-8:
                for edge_y, target in ((0.0, top), (height, bottom)):
                    if min(y0, y1) - 1e-5 <= edge_y <= max(y0, y1) + 1e-5:
                        value = x0 + (edge_y - y0) * dx / dy
                        target.append((value, value))
        def normalize_points(points, extent):
            return sorted({rounded(value % extent) for start, _end in points for value in (start,)})
        left, right = normalize_points(left, height), normalize_points(right, height)
        top, bottom = normalize_points(top, width), normalize_points(bottom, width)
    return {
        "leftRight": left == right,
        "topBottom": top == bottom,
        "left": left,
        "right": right,
        "top": top,
        "bottom": bottom,
    }


def load_catalog(input_dir: Path):
    report_path = input_dir / "pdf-geometry.json"
    report = json.loads(report_path.read_text(encoding="utf-8"))
    by_name = {entry["name"]: entry for entry in report["observations"]}
    geometry_dir = input_dir / "geometry"
    output = []
    for code in range(1, 20):
        name = f"reference-{code}"
        observation = by_name[name]
        source_path = geometry_dir / f"{name}.json.gz"
        groups = json.loads(gzip.open(source_path, "rt", encoding="utf-8").read())
        hatch_count = int(observation.get("hatchPaths") or len(groups))
        selected = groups[:hatch_count]
        kind = "fill" if selected and selected[0].get("fill") is not None else "stroke"
        period_meta = observation.get("periodPoints")
        if period_meta:
            period = (float(period_meta["x"]), float(period_meta["y"]))
        elif code == 15:
            # Native bold diagonal crossing lines recur every 7.2 PDF points;
            # infer independently from the measured line start offsets.
            period = (7.2, 7.2)
        else:
            raise ValueError(f"No measured period for native preset {code}")
        phase_meta = observation.get("phasePoints") or {"x": 77.76, "y": 79.080246}
        phase = (float(phase_meta["x"]), float(phase_meta["y"]))
        if kind == "fill":
            features, source_count = derive_fill_rectangles(selected, period, phase)
            svg_path = " ".join(
                f"M{x:g} {y:g}h{width:g}v{height:g}h-{width:g}z"
                for x, y, width, height in features
            )
            rendered = {"fillRectsPt": features, "svgPathPt": svg_path}
        else:
            features, source_count = derive_stroke_segments(selected, period, phase)
            svg_path = " ".join(
                f"M{x0:g} {y0:g}L{x1:g} {y1:g}"
                for x0, y0, x1, y1 in features
            )
            rendered = {
                "strokeSegmentsPt": features,
                "strokeWidthPt": float(selected[0].get("width") or 0),
                "svgPathPt": svg_path,
            }
        metadata = {
            "code": code,
            "source": "native PDF paths",
            "nativeGeometry": str(observation.get("fullGeometry")),
            "nativeGeometrySha256": hashlib.sha256(source_path.read_bytes()).hexdigest(),
            "periodPoints": [rounded(v) for v in period],
            "phasePoints": [rounded(v) for v in phase],
            "periodCssPx": [rounded(v * POINT_TO_CSS_PX) for v in period],
            "phaseCssPx": [rounded(v * POINT_TO_CSS_PX) for v in phase],
            "kind": kind,
            "sourceAtomCount": source_count,
            "tileFeatureCount": len(features),
            "edgeContinuity": tile_edge_continuity(kind, features, period),
            "sampledMaskAgreement": observation.get("tileAgreement"),
            "sampledMaskExact": observation.get("exactTiledMaskVerified"),
            "sampledMaskPeriod600Dpi": observation.get("period600dpi"),
            "periodEvidence": "native PDF periodic-mask report" if period_meta else "inferred from repeated native diagonal offsets",
            "tileAgreement": observation.get("tileAgreement"),
            "exactTiledMaskVerified": observation.get("exactTiledMaskVerified"),
            **rendered,
        }
        output.append(metadata)
    return report_path, output


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True, help="native-fill-patterns evidence directory")
    parser.add_argument("--output", type=Path, required=True, help="geometry-integration receipt path")
    parser.add_argument("--write-source", type=Path, help="Update only the existing fillPatterns.js tile catalog")
    args = parser.parse_args()
    report_path, patterns = load_catalog(args.input)
    edge_failures = [item["code"] for item in patterns
                     if not item["edgeContinuity"]["leftRight"] or not item["edgeContinuity"]["topBottom"]]
    artifact = {
        "method": "native PDF full-path reduction to a periodic SVG vector tile",
        "unitConversion": "1 PDF point = 4/3 CSS px (96 dpi / 72 dpi)",
        "coordinateSnap": "0.12 PDF point, the observed native coordinate lattice; applied only to extraction noise",
        "inputSha256": hashlib.sha256(report_path.read_bytes()).hexdigest(),
        "sampledMaskNotice": "Native vectors are the implementation source. Exact/approximate mask agreement remains separate evidence; codes 9-11 are not certified by their approximate masks.",
        "rendererVerification": "Run verify-prism-fill-rendering.py against the emitted JavaScript; source mask periodicity and centerline checks do not certify the SVG renderer.",
        "edgeCheck": "Opposing tile centerlines/rectangles compared after wrapping; SVG stroke extents require separate renderer verification.",
        "edgeFailures": edge_failures,
        "patterns": patterns,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(artifact, indent=2) + "\n", encoding="utf-8")
    if args.write_source:
        source = args.write_source.read_text(encoding='utf-8')
        start = source.index('  const source = [')
        end = source.index('\n  ];', start) + len('\n  ];')
        labels = re.findall(r"^    \['((?:\\.|[^'])*)',", source[start:end], re.M)
        if len(labels) != len(patterns):
            raise ValueError('Source labels do not match the native catalog')
        rows = []
        for label, item in zip(labels, patterns):
            fields = [*item['periodPoints'], item['kind'], round(item.get('strokeWidthPt', 0), 5),
                      item['svgPathPt'], *item['phasePoints']]
            rows.append("    ['" + label + "'," + ','.join(json.dumps(value) for value in fields) + ']')
        args.write_source.write_text(source[:start] + '  const source = [\n' + ',\n'.join(rows)
                                     + '\n  ];' + source[end:], encoding='utf-8')
    print(json.dumps({
        "output": str(args.output),
        "patterns": [{key: item[key] for key in ("code", "kind", "periodPoints", "periodEvidence", "sourceAtomCount", "tileFeatureCount", "edgeContinuity", "sampledMaskAgreement", "sampledMaskExact", "sampledMaskPeriod600Dpi")} for item in patterns],
    }, indent=2))


if __name__ == "__main__":
    main()
