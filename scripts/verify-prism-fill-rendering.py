#!/usr/bin/env python3
"""Compare Graphitix SVG tiles with independent native PDF vectors in Chromium.

Both renderings use the same engine and viewport. This isolates geometry from
PDF/browser rasterizer differences. Originals and receipts stay outside the repo.
"""
import argparse
import gzip
import hashlib
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import sync_playwright


def native_path(items):
    parts, last = [], None
    for item in items:
        if item[0] != 'l':
            raise ValueError(f'Unmapped native hatch primitive: {item[0]}')
        a, b = item[1:3]
        if a != last:
            parts.append(f'M{a[0]*4/3} {a[1]*4/3}')
        parts.append(f'L{b[0]*4/3} {b[1]*4/3}')
        last = b
    return ' '.join(parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--chromium-path', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    report = json.loads((args.input / 'pdf-geometry.json').read_text())
    observations = {item['name']: item for item in report['observations']}
    results = []
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        launch = {'headless': True}
        if args.chromium_path:
            launch['executable_path'] = str(args.chromium_path)
        browser = playwright.chromium.launch(**launch)
        try:
            page = browser.new_page(viewport={'width': 400, 'height': 500}, device_scale_factor=6.25)
            for code in range(1, 20):
                observation = observations[f'reference-{code}']
                with gzip.open(args.input / observation['fullGeometry'], 'rt') as file:
                    groups = json.load(file)[:observation['hatchPaths']]
                bounds = observation['paths'][observation['hatchPaths']]['rect']
                x, y = (bounds[0] + 4) * 4/3, (bounds[1] + 4) * 4/3
                width = (bounds[2] - bounds[0] - 8) * 4/3
                height = (bounds[3] - bounds[1] - 8) * 4/3
                paths = []
                for group in groups:
                    fill = 'black' if group.get('fill') is not None else 'none'
                    stroke = 'black' if group.get('color') is not None else 'none'
                    stroke_width = (group.get('width') or 0) * 4/3
                    paths.append(f'<path d="{native_path(group["items"])}" fill="{fill}" '
                                 f'stroke="{stroke}" stroke-width="{stroke_width}"/>')
                page.set_content(f'<style>body{{margin:0;background:white}}</style>'
                    f'<svg id="test" xmlns="http://www.w3.org/2000/svg" width="{width}" '
                    f'height="{height}" viewBox="{x} {y} {width} {height}">{"".join(paths)}</svg>')
                clip = {'x': 0, 'y': 0, 'width': math.ceil(width), 'height': math.ceil(height)}
                reference = page.screenshot(clip=clip)
                page.add_script_tag(content=(root / 'js/shared/fillPatterns.js').read_text())
                page.evaluate('''({code,x,y,width,height}) => {
                  const svg = document.getElementById('test');
                  svg.replaceChildren();
                  const rect = document.createElementNS(svg.namespaceURI, 'rect');
                  for (const [key,value] of Object.entries({x,y,width,height,fill:'white'}))
                    rect.setAttribute(key,value);
                  svg.append(rect);
                  Shared.fillPatterns.apply(svg,rect,`prism-${String(code).padStart(2,'0')}`,{color:'#000000'});
                }''', {'code':code,'x':x,'y':y,'width':width,'height':height})
                rendered = page.screenshot(clip=clip)
                before = Image.open(io.BytesIO(reference)).convert('L')
                after = Image.open(io.BytesIO(rendered)).convert('L')
                # A screenshot rounds the fractional CSS viewport to device
                # pixels. Compare only its interior, away from that crop edge.
                interior = (8, 8, before.width - 8, before.height - 8)
                before, after = before.crop(interior), after.crop(interior)
                before_mask, after_mask = [image.point(lambda value: 255 if value < 128 else 0)
                                            for image in (before, after)]
                difference = ImageChops.difference(before_mask, after_mask)
                mismatch = sum(difference.histogram()[1:]) / (difference.width * difference.height)
                missing = ImageChops.subtract(before_mask, after_mask.filter(ImageFilter.MaxFilter(3)))
                extra = ImageChops.subtract(after_mask, before_mask.filter(ImageFilter.MaxFilter(3)))
                geometric_mismatch = sum(ImageChops.lighter(missing, extra).histogram()[1:]) / (difference.width * difference.height)
                results.append({'nativeCode':code,'maskMismatchFraction':mismatch,
                                'geometryMismatchBeyondOnePixel':geometric_mismatch,
                                'matchedWithinRasterTolerance':geometric_mismatch <= 0.0001})
                if geometric_mismatch > 0.0001:
                    (args.output.parent / f'native-{code}.png').write_bytes(reference)
                    (args.output.parent / f'graphitix-{code}.png').write_bytes(rendered)
                    difference.save(args.output.parent / f'difference-{code}.png')
        finally:
            browser.close()
    receipt = {'scope':'Native PDF vector geometry versus Graphitix SVG in Chromium at 600dpi; interior only',
               'sourceSha256':hashlib.sha256((root / 'js/shared/fillPatterns.js').read_bytes()).hexdigest(),
               'nativeGeometryReportSha256':hashlib.sha256((args.input / 'pdf-geometry.json').read_bytes()).hexdigest(),
               'tolerance':'One device pixel at 600dpi (0.12 PDF point), maximum unmatched fraction 0.0001',
               'observations':results}
    args.output.write_text(json.dumps(receipt, indent=2))
    print(json.dumps(results))
    if not all(item['matchedWithinRasterTolerance'] for item in results):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
