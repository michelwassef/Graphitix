// SVG client rectangles include strokes in Firefox but not Chromium.
// Measure geometric bounds in screen coordinates; paint and containment
// assertions should continue to use their own border/visible-bound contracts.
async function readSvgGeometryBounds(page, selectors) {
  return page.evaluate(groups => {
    const bounds = node => {
      const box = node.getBBox();
      const matrix = node.getScreenCTM();
      const corners = [
        [box.x, box.y],
        [box.x + box.width, box.y],
        [box.x, box.y + box.height],
        [box.x + box.width, box.y + box.height]
      ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
      const left = Math.min(...corners.map(point => point.x));
      const right = Math.max(...corners.map(point => point.x));
      const top = Math.min(...corners.map(point => point.y));
      const bottom = Math.max(...corners.map(point => point.y));
      return { left, right, top, bottom, width: right - left, height: bottom - top };
    };
    return Object.fromEntries(Object.entries(groups).map(([key, selector]) => [
      key, Array.from(document.querySelectorAll(selector), bounds)
    ]));
  }, selectors);
}

// A line-only swatch can have a zero-height geometric box, and the
// centre of an SVG text or clipped shape is not necessarily a painted hit.
// Find an actual pointer target rather than dispatching a synthetic click.
async function clickPaintedSvgTarget(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const point = await locator.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const minX = Math.max(0, Math.floor(rect.left) - 2);
    const minY = Math.max(0, Math.floor(rect.top) - 2);
    const maxX = Math.min(innerWidth - 1, Math.ceil(rect.right) + 2);
    const maxY = Math.min(innerHeight - 1, Math.ceil(rect.bottom) + 2);
    const hit = (x, y) => {
      const target = document.elementFromPoint(x, y);
      return target && (target === node || node.contains(target));
    };
    const cx = Math.round((rect.left + rect.right) / 2);
    const cy = Math.round((rect.top + rect.bottom) / 2);
    if (hit(cx, cy)) return { x: cx, y: cy };
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (hit(x, y)) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error(`No painted pointer target for ${locator}`);
  await page.mouse.click(point.x, point.y);
}

module.exports = { readSvgGeometryBounds, clickPaintedSvgTarget };
