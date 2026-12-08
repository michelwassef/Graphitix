#!/usr/bin/env python3
"""Offline, stdlib-only comparison of Prism XY source observations.

This intentionally does NOT claim that Graphitix decodes the `.pzfx`
Template's binary statistical settings; only source-data equivalence is tested.
"""
from pathlib import Path
import base64
import csv
import io
import json
import xml.etree.ElementTree as ET
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1] / '__tests__/fixtures/prism-binary/v10/controlled'
PRISM = ROOT / 'linear-replicates-individual-1715.prism'
PZFX = ROOT / 'linear-replicates-individual-1715.pzfx'

with zipfile.ZipFile(PRISM) as z:
    source_sheet_id = json.loads(z.read('document.json'))['sheets']['data'][0]
    sheet = json.loads(z.read(f'data/sheets/{source_sheet_id}/sheet.json'))
    assert sheet['table']['dataFormat'] == 'y_replicates'
    source_rows = list(csv.reader(io.StringIO(z.read(
        f"data/tables/{sheet['table']['uid']}/data.csv").decode('utf-8-sig'))))
    expected = [[float(v) for v in row] for row in source_rows]

root = ET.parse(PZFX).getroot()
namespace = {'p': 'http://graphpad.com/prism/Prism.htm'}
tables = root.findall('p:Table', namespace)
assert len(tables) == 1
assert tables[0].get('TableType') == 'XY'
assert tables[0].get('YFormat') == 'replicates'
assert tables[0].get('Replicates') == '2'

x = [[float(d.text) for d in col.findall('p:d', namespace)]
     for col in tables[0].findall('p:XColumn/p:Subcolumn', namespace)]
y = [[float(d.text) for d in col.findall('p:d', namespace)]
     for col in tables[0].findall('p:YColumn/p:Subcolumn', namespace)]
assert len(x) == 1 and len(y) == 2
actual = [[x[0][i], y[0][i], y[1][i]] for i in range(len(x[0]))]
assert actual == expected == [[1.0, 23.0, 28.0],
                              [2.0, 35.0, 41.0],
                              [3.0, 51.0, 61.0]]

source_template = root.find('p:Template', namespace)
assert source_template is not None
binary = zlib.decompress(base64.b64decode(''.join(source_template.itertext())))
assert binary.startswith(b'PCFFGRA4'), 'PZFX native template missing/invalid'

print('PASS 1715 .prism/.pzfx source observations agree exactly: '
      '3 X values, 2 Y replicates, binary Prism template retained; '
      'PZFX analysis parameters NOT YET decoded')
