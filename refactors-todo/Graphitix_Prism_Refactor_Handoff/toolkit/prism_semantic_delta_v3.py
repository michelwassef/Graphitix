#!/usr/bin/env python3
"""Generate a field-level semantic delta atlas from controlled GraphPad Prism fixtures.

Usage:
  python prism_semantic_delta_v3.py <controlled-directory> -o atlas.json

Requires sibling prism_diff.py. No files in the corpus are modified. A/B observations
indicate candidate semantic relations, not native writer authority.
"""
import argparse
import json
from pathlib import Path
from prism_diff import analyze

PAIR_SPECIFICATIONS = [
    ('treated-red', 'treated-blue', 'marker red→blue'),
    ('treated-red-25pct', 'treated-red-50pct', 'opacity 25→50'),
    ('treated-size-2', 'treated-size-6', 'marker size 2→6'),
    ('treated-triangle-up', 'treated-triangle-down', 'triangle up→down'),
    ('axis-thickness-2pt', 'axis-thickness-3pt', 'axis 2→3 pt'),
    ('individual-baseline', 'individual-baseline-xaxis-labels-fontsize-14', 'X labels size→14'),
    ('individual-baseline', 'individual-baseline-yaxis-labels-fontsize-14', 'Y labels size→14'),
    ('individual-baseline', 'individual-baseline-yaxis-ticklength-short', 'Y tick length short'),
    ('individual-baseline', 'individual-baseline-xaxis-labels-nonbold', 'X labels nonbold'),
    ('individual-baseline', 'individual-baseline-yaxis-labels-nonbold', 'Y labels nonbold'),
    ('individual-baseline', 'individual-baseline-xaxis-invisible', 'X axis invisible'),
    ('individual-baseline', 'individual-baseline-axis-invisible', 'axes invisible'),
    ('individual-baseline', 'individual-baseline-frame-only-20261026', 'frame'),
    ('individual-baseline', 'individual-baseline-grid-only-20261026', 'grid'),
    ('individual-baseline', 'individual-baseline-frame-grid-20261026', 'frame+grid'),
    ('individual-baseline', 'individual-baseline-yaxis-ticks-right-20261026', 'Y ticks right'),
    ('individual-baseline-boxplot-log10-yaxis-20261027', 'individual-baseline-boxplot-log2-yaxis-20261027', 'log10→log2'),
    ('individual-baseline-boxplot-log2-yaxis-20261027', 'individual-baseline-boxplot-log2-yaxis-scientific-20261027', 'log2 scientific'),
    ('individual-baseline', 'individual-baseline-flipped', 'flip'),
    ('individual-baseline-bar', 'individual-baseline-bar-no-border', 'bar border off'),
    ('pie-outer-border-off', 'pie-outer-border-1pt', 'pie off→1pt'),
    ('pie-outer-border-1pt', 'pie-outer-border-3pt', 'pie 1→3pt'),
    ('pie-outer-border-3pt', 'pie-outer-border-6pt', 'pie 3→6pt'),
    ('line-graph-mean-reaction-time-line-1pt-thickness', 'line-graph-mean-reaction-time-line-4pt-thickness', 'line 1→4pt'),
    ('axis-width-4cm', 'axis-height-6cm', 'non-isolated axis geometry'),
    ('individual-baseline-boxplot-treated-border-red-20261027', 'individual-baseline-boxplot-1px-border', 'non-isolated border'),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('controlled', type=Path, help='Graphitix fixtures /v10/controlled folder')
    parser.add_argument('-o', '--output', type=Path, default=Path('native_controlled_deltas.json'))
    args = parser.parse_args()
    if not args.controlled.is_dir():
        parser.error(f'No such fixture directory: {args.controlled}')
    output = []
    missing = []
    for before, after, label in PAIR_SPECIFICATIONS:
        first, second = args.controlled / f'{before}.prism', args.controlled / f'{after}.prism'
        if not first.is_file() or not second.is_file():
            missing.append(label)
            continue
        difference = analyze(first, second, limit=1000)
        difference['interventionLabel'] = label
        difference['causalityWarning'] = 'Native authored pair; non-targeted changes or inserted records can contribute.'
        output.append(difference)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({'comparisons': output, 'missing': missing}, indent=2), encoding='utf-8')
    print(f'Saved {len(output)} comparisons; missing {len(missing)}: {args.output}')
    return 0 if not missing else 2


if __name__ == '__main__':
    raise SystemExit(main())
