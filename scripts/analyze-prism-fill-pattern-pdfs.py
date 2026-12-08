"""Measure native PDF vector geometry; retain full paths outside the repository."""
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path
import sys

import numpy as np
import pymupdf
from PIL import Image, ImageDraw


def plain(value):
    if isinstance(value, (list, tuple)):
        return [plain(x) for x in value]
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, (pymupdf.Point, pymupdf.Rect, pymupdf.Quad)):
        return plain(list(value))
    if isinstance(value, float):
        return round(value, 6)
    return value


def isolate(page, paths):
    """Replay measured hatch paths on white, excluding the dithered bar fill."""
    doc = pymupdf.open()
    target = doc.new_page(width=page.rect.width, height=page.rect.height)
    for path in paths:
        shape = target.new_shape()
        for item in path['items']:
            if item[0] == 'l':
                shape.draw_line(item[1], item[2])
            elif item[0] == 'c':
                shape.draw_bezier(*item[1:])
            elif item[0] == 're':
                shape.draw_rect(item[1])
            elif item[0] == 'qu':
                shape.draw_quad(item[1])
            else:
                raise ValueError('Unrecognized native PDF primitive')
        shape.finish(width=path.get('width') or 1, color=path.get('color'), fill=path.get('fill'),
                     closePath=path.get('closePath', False), even_odd=path.get('even_odd', False))
        shape.commit()
    pix = target.get_pixmap(matrix=pymupdf.Matrix(600 / 72, 600 / 72), colorspace=pymupdf.csGRAY)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width) < 128


def period(mask, axis):
    # Require at least three repeats. Constant slices cannot establish a period.
    if not mask.any() or mask.all():
        return None
    for n in range(1, min(256, mask.shape[axis] // 3) + 1):
        a, b = (mask[:, n:], mask[:, :-n]) if axis == 1 else (mask[n:, :], mask[:-n, :])
        if np.mean(a == b) >= 0.999:
            return n
    return None


def analyze(directory):
    report = json.loads((directory / 'report.json').read_text(encoding='utf-8'))
    geo = directory / 'geometry'
    geo.mkdir(exist_ok=True)
    observations, tiles = [], []
    for row in report['observations']:
        file = directory / (row['name'] + '-opened.pdf')
        doc = pymupdf.open(file)
        page = doc[0]
        paths = page.get_drawings()
        # The controlled bar has one five-edge border. Every preceding path
        # paints its hatch, including presets made of hundreds of one-line
        # paths. An item-count threshold wrongly omitted those presets.
        bar = next((i for i, p in enumerate(paths) if p['type'] == 's' and len(p['items']) == 5
                    and (p.get('width') or 0) > 2 and p['rect'].height > 50 and p['rect'].width > 20), None)
        controlled = row['request']['kind'] in ['native-reference', 'writer', 'authority', 'color']
        hatch = paths[:bar] if controlled and bar is not None else []
        raw = json.dumps(plain(paths), separators=(',', ':')).encode()
        with gzip.open(geo / (row['name'] + '.json.gz'), 'wb') as handle:
            handle.write(raw)
        summary = []
        for path in paths:
            summary.append({k: plain(path.get(k)) for k in
                            ['type', 'color', 'fill', 'width', 'fill_opacity', 'stroke_opacity', 'rect', 'dashes']}
                           | {'items': len(path['items']), 'primitives': dict(collections.Counter(x[0] for x in path['items']))})
        item = {'name': row['name'], 'request': row['request'], 'page': plain(page.rect), 'paths': summary,
                'hatchPaths': len(hatch), 'hatchSelection': 'paths before the measured single-bar border' if controlled else 'not classified',
                'geometrySha256': hashlib.sha256(raw).hexdigest(),
                'fullGeometry': 'geometry/' + row['name'] + '.json.gz'}
        if row['request']['kind'] == 'native-reference' and hatch:
            mask = isolate(page, hatch)
            # get_drawings() exposes pre-clip geometry, which may extend well
            # beyond the bar. Sample strictly inside its independently drawn
            # border; zero-height line rectangles also cannot be unioned.
            bounds = pymupdf.Rect(paths[bar]['rect'])
            scale = 600 / 72
            margin = 1.44
            x0, x1 = math.ceil((bounds.x0 + margin) * scale), math.floor((bounds.x1 - margin) * scale)
            y0, y1 = math.ceil((bounds.y0 + margin) * scale), math.floor((bounds.y1 - margin) * scale)
            interior = mask[y0:y1, x0:x1]
            px, py = period(interior, 1), period(interior, 0)
            item['period600dpi'] = {'x': px, 'y': py}
            if px and py:
                tile = interior[:py, :px]
                rebuilt = np.tile(tile, (math.ceil(interior.shape[0] / py), math.ceil(interior.shape[1] / px)))[:interior.shape[0], :interior.shape[1]]
                agreement = float(np.mean(rebuilt == interior))
                item['tileAgreement'] = agreement
                item['exactTiledMaskVerified'] = agreement == 1.0
                item['tileMaskRows'] = [''.join('1' if x else '0' for x in line) for line in tile]
                item['periodPoints'] = {'x': px * 72 / 600, 'y': py * 72 / 600}
                item['phasePoints'] = {'x': x0 / scale, 'y': y0 / scale}
                tiles.append((row['request']['code'], tile))
        observations.append(item)
        doc.close()
    result = {'scope': 'Measured native PDF paths. Periodic masks are sampled at 600 dpi, not universal brush definitions; phase and edge antialiasing are separate.',
              'observations': observations}
    (directory / 'pdf-geometry.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    sheet = Image.new('RGB', (600, 120 * math.ceil(len(tiles) / 5)), 'white')
    draw = ImageDraw.Draw(sheet)
    for i, (code, tile) in enumerate(sorted(tiles)):
        repeated = np.tile(tile, (math.ceil(96 / tile.shape[0]), math.ceil(96 / tile.shape[1])))[:96, :96]
        image = Image.fromarray(np.where(repeated, 0, 255).astype(np.uint8)).convert('RGB')
        x, y = i % 5 * 120, i // 5 * 120
        sheet.paste(image, (x, y + 20))
        draw.text((x + 40, y), str(code), fill='black')
    if tiles:
        sheet.save(directory / 'native-pattern-tiles.png')
    print(json.dumps({'pdfCases': len(observations), 'periodicMasks': len(tiles), 'output': str(directory / 'pdf-geometry.json')}))


if __name__ == '__main__':
    analyze(Path(sys.argv[1]))
