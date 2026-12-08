#!/usr/bin/env python3
"""Independent, read-only PCFF semantic invariant verifier for Graphitix fixtures.

Usage: python prism_semantics_verify_v3.py <fixture-directory> [-o evidence.json]
Requires Python >= 3.10 and sibling prism_diff.py (from toolkit).

No source files are modified. The report deliberately distinguishes exact structural
invariants from hypotheses about the visual meaning/authority of fields.
"""
import argparse
import base64
from collections import Counter, defaultdict
import json
from pathlib import Path
import struct
import sys
import zipfile
import zlib
from xml.etree import ElementTree

from prism_diff import pcff_records


def graph_blobs(root):
    for source in sorted(root.rglob('*')):
        if not source.is_file():
            continue
        suffix = source.suffix.lower()
        if suffix == '.prism':
            with zipfile.ZipFile(source) as archive:
                for name in sorted(archive.namelist()):
                    if name.startswith('graphs/') and name.endswith('/data.bin'):
                        yield str(source.relative_to(root)), name, archive.read(name)
        elif suffix == '.pzfx':
            xml = ElementTree.parse(source).getroot()
            index = 0
            for node in xml.iter():
                if node.tag.rsplit('}', 1)[-1] != 'Template':
                    continue
                payload = ''.join(node.itertext())
                if not payload.strip():
                    continue
                compressed = base64.b64decode(''.join(payload.split()), validate=True)
                yield str(source.relative_to(root)), f'Template[{index}]', zlib.decompress(compressed)
                index += 1


def u16(raw, offset):
    return struct.unpack_from('<H', raw, offset)[0]


def u32(raw, offset):
    return struct.unpack_from('<I', raw, offset)[0]


def verify(root):
    observations = Counter()
    types = Counter()
    object_lengths = Counter()
    graph_kind_counts = Counter()
    mistakes = []
    graph_type_examples = {}
    axis_modes = Counter()
    axis_disagreements = []
    samples = set()
    for source, member, raw in graph_blobs(root):
        records = pcff_records(raw)
        if not records:
            raise ValueError(f'{source} / {member}: empty PCFF stream')
        observations['pcff_streams'] += 1
        recbyparent = defaultdict(list)
        for record in records:
            recbyparent[record['path'].rsplit('/', 1)[0]].append(record)
        graphs = [r for r in records if r['type'] == '8012']
        observations['graphs'] += len(graphs)
        for r in records:
            if r['type'] != '8020':
                continue
            observations['drawing_objects'] += 1
            p = r['payload']
            kind = u16(p, 0) if len(p) >= 2 else -1
            types[kind] += 1
            children = [x for x in recbyparent[r['path']] if x['type'] == '00DB']
            object_lengths[(len(p), tuple(len(ch['payload']) for ch in children))] += 1
            if len(children) != 1:
                mistakes.append({'src': source, 'member': member, 'object': r['path'], 'reason': '00DB cardinality'})
                continue
            q = children[0]['payload']
            if len(p) != 30 or len(q) < 210:
                observations['legacy_or_short_object'] += 1
                continue
            a = struct.unpack_from('<12h', p, 2)
            b = struct.unpack_from('<12i', q, 162)
            observations['objects_with_expanded_mirror'] += 1
            if a == b:
                observations['exact_coordinate_mirrors'] += 1
            else:
                mistakes.append({'src': source, 'member': member, 'object': r['path'], 'reason': 'coordinate mirror mismatch'})
            if u16(p, 28) == u16(q, 36):
                observations['exact_state_mirrors'] += 1
            else:
                mistakes.append({'src': source, 'member': member, 'object': r['path'], 'reason': 'state mirror mismatch'})
        for graph in graphs:
            under = [r for r in records if r['path'].startswith(graph['path'] + '/')]
            header = [r for r in under if r['type'] == '0013']
            axes = [r for r in under if r['type'] == '0017']
            scales = [r for r in under if r['type'] == '00A5']
            pies = [r for r in under if r['type'] == '80D6']
            segments = [r for r in under if r['type'] == '8025']
            drawn_axes = [r for r in under if r['type'] == '8020' and len(r['payload']) >= 2
                          and u16(r['payload'], 0) == 8]
            if len(segments) == 9 and len(axes) == 3 and len(drawn_axes) == 2:
                segment_ids = [u16(r['payload'], 0) for r in segments]
                axis_refs = [item for axis in axes for item in struct.unpack_from('<3H', axis['payload'], 54)]
                object_refs = []
                for axis_object in drawn_axes:
                    children = [c for c in recbyparent[axis_object['path']] if c['type'] == '002A']
                    object_refs.append(u16(children[0]['payload'], 0) if len(children) == 1 else None)
                observations['axis_reference_graphs_checked'] += 1
                observations['segment_reference_vectors_match'] += int(segment_ids == axis_refs)
                for axis_index, summary in enumerate(axes):
                    segment = segments[3 * axis_index]
                    if len(segment['payload']) < 18 or len(summary['payload']) < 32:
                        mistakes.append({'src':source,'member':member,'reason':'axis bound record too short'})
                        continue
                    summary_low = struct.unpack_from('<d', summary['payload'], 16)[0]
                    summary_high = struct.unpack_from('<d', summary['payload'], 24)[0]
                    segment_low = struct.unpack_from('<d', segment['payload'], 2)[0]
                    segment_high = struct.unpack_from('<d', segment['payload'], 10)[0]
                    observations['axis_segment_lower_bound_matches'] += (summary_low == segment_low)
                    observations['axis_segment_upper_bound_matches'] += (summary_high == segment_high)
                    if summary_low != segment_low:
                        observations['axis_segment_lower_bound_diff_half'] += (segment_low - summary_low == 0.5)
                observations['drawn_axis_references_match'] += int(
                    sorted(object_refs) == sorted([segment_ids[0], segment_ids[3]]))
                observations['segment_ids_contiguous_zero_to_eight'] += int(segment_ids == list(range(9)))
                if segment_ids != axis_refs or sorted(object_refs) != sorted([segment_ids[0], segment_ids[3]]):
                    mistakes.append({'src':source,'member':member,'graph':graph['path'],
                                     'reason':'axis segment references disagreement',
                                     'segments':segment_ids,'summary':axis_refs,'drawingAxes':object_refs})
            else:
                mistakes.append({'src':source,'member':member,'graph':graph['path'],
                                 'reason':'unexpected segment/drawn-axis cardinality',
                                 'segments':len(segments),'drawingAxes':len(drawn_axes)})
            if len(header) != 1 or len(axes) != 3:
                mistakes.append({'src': source, 'member': member, 'graph': graph['path'], 'reason': 'header/axis cardinality'})
                continue
            p = header[0]['payload']
            code = u16(p, 14)
            graph_kind_counts[code] += 1
            graph_type_examples.setdefault(str(code), {'source': source, 'member': member})
            observations['header_count'] += 1
            observations['header_code_equals_plus38'] += int(code == u16(p, 38))
            observations['header_code_equals_plus40'] += int(code == u16(p, 40))
            observations['pie_marker_present'] += bool(pies)
            observations['header_29_pie_bit'] += bool(p[29] & 0x08)
            observations['pie_marker_and_header_bit'] += bool(pies and (p[29] & 0x08))
            observations['nonpie_and_header_bit'] += bool((not pies) and (p[29] & 0x08))
            observations['graph_axis_summaries'] += len(axes)
            for index, axis in enumerate(axes):
                q = axis['payload']
                if len(q) != 60:
                    mistakes.append({'src': source, 'member': member, 'graph': graph['path'], 'reason': 'axis summary length', 'length': len(q)})
                    continue
                summary_log = u16(q, 46)
                scale_log = u16(scales[index]['payload'], 64) if index < len(scales) and len(scales[index]['payload']) >= 66 else None
                axis_modes[(str(summary_log), str(scale_log))] += 1
                if scale_log is not None and summary_log != scale_log:
                    axis_disagreements.append({'src': source, 'member': member, 'graph': graph['path'], 'axis_index': index, 'summary_0017_offset46': summary_log, 'scale_00a5_offset64': scale_log})
                observations['axis_data_min_matches_drawn_min'] += struct.unpack_from('<d', q, 0)[0] == struct.unpack_from('<d', q, 16)[0]
                observations['axis_data_max_matches_drawn_max'] += struct.unpack_from('<d', q, 8)[0] == struct.unpack_from('<d', q, 24)[0]
        samples.add(source)
    return {
        'corpus': {'unique_files_with_graphs': len(samples), 'files': len(list(root.rglob('*.prism'))) + len(list(root.rglob('*.pzfx')))},
        'observations': dict(observations),
        'object_kinds': {str(k): v for k,v in sorted(types.items())},
        'object_layouts': [{'parent_bytes':k[0], 'children_00db_bytes':list(k[1]), 'count':v} for k,v in object_lengths.items()],
        'graph_kind_header_values': {str(k):v for k,v in sorted(graph_kind_counts.items())},
        'graph_kind_examples': graph_type_examples,
        'axis_summary_vs_scale_mode': [{'0017_offset46':a,'00a5_offset64':b,'count':n} for (a,b),n in axis_modes.items()],
        'axis_summary_scale_disagreements':axis_disagreements,
        'errors':mistakes
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures',type=Path,help='__tests__/fixtures/prism-binary directory')
    parser.add_argument('-o','--output',type=Path,default=Path('semantic_invariants_v3.json'))
    args=parser.parse_args()
    if not args.fixtures.is_dir():
        parser.error(f'Fixture folder not found: {args.fixtures}')
    result=verify(args.fixtures)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2), encoding='utf-8')
    print('Corpus',result['corpus'])
    print('Counts',json.dumps(result['observations'],indent=2))
    print('Object kinds',result['object_kinds'])
    print('Axes disagreements',len(result['axis_summary_scale_disagreements']))
    print('Structural errors',len(result['errors']))
    print('Report',args.output)
    if result['errors']:
        return 1
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
