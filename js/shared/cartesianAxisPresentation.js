(function initCartesianAxisPresentation(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.cartesianAxisPresentation = Shared.cartesianAxisPresentation || {};
  const FRAME_STYLES = Object.freeze(['none', 'offset', 'plain', 'mirrored', 'inward']);
  const AXIS_VISIBILITIES = Object.freeze(['both', 'x', 'y', 'neither']);
  const DEFAULT_OFFSET_PX = 10;
  const MAX_OFFSET_PX = 48;
  const VERSION = 1;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  /** Canonical, serializable owner setting. A legacy showFrame flag is read only at this boundary. */
  function normalize(value, options = {}){
    const source = value && typeof value === 'object' ? value : {};
    const defaultFrame = options.showFrame === true ? 'plain' : 'none';
    const frameStyle = FRAME_STYLES.includes(source.frameStyle) ? source.frameStyle : defaultFrame;
    const axisVisibility = AXIS_VISIBILITIES.includes(source.axisVisibility) ? source.axisVisibility : 'both';
    const offsetSource = source.offset && typeof source.offset === 'object' ? source.offset : {};
    const offsetMode = offsetSource.mode === 'manual' ? 'manual' : 'auto';
    const rawGap = Number(offsetSource.gapPx);
    const gapPx = offsetMode === 'manual' && Number.isFinite(rawGap) && rawGap >= 0
      ? clamp(rawGap, 0, MAX_OFFSET_PX)
      : null;
    return {
      version: VERSION,
      frameStyle,
      axisVisibility,
      offset: { mode: gapPx === null ? 'auto' : 'manual', gapPx },
      scaleBars: { enabled: source.scaleBars?.enabled === true }
    };
  }

  function resolveOffsetGapPx(value){
    const presentation = normalize(value);
    return presentation.offset.gapPx ?? DEFAULT_OFFSET_PX;
  }

  function fromControls(controls){
    const source = controls && typeof controls === 'object' ? controls : {};
    return normalize(source.axisPresentation2d, { showFrame: source.showFrame === true });
  }

  /** Retains the old boolean solely for existing 3D/Prism/preset adapters. */
  function toLegacyShowFrame(presentation){
    return ['plain', 'mirrored', 'inward'].includes(normalize(presentation).frameStyle);
  }

  function visibleAxes(presentation){
    const value = normalize(presentation).axisVisibility;
    return Object.freeze({ x: value === 'both' || value === 'x', y: value === 'both' || value === 'y' });
  }

  function normalizeRect(value){
    if(!value || typeof value !== 'object') return null;
    const x = finite(value.x ?? value.left, NaN);
    const y = finite(value.y ?? value.top, NaN);
    const width = finite(value.width, NaN);
    const height = finite(value.height, NaN);
    if(![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
    return { x, y, width, height, right: x + width, bottom: y + height };
  }

  /** Pure layout policy. No DOM, scale mutation, or hidden tab access. */
  function plan(value, options = {}){
    const presentation = normalize(value);
    const rect = normalizeRect(options.plotRect);
    if(!rect) return null;
    const visible = visibleAxes(presentation);
    const frame = presentation.frameStyle;
    const gap = frame === 'offset'
      ? clamp(resolveOffsetGapPx(presentation), 0, Math.min(MAX_OFFSET_PX, rect.width / 4, rect.height / 4))
      : 0;
    const xTicks = Array.isArray(options.xTicks) ? options.xTicks.filter(Number.isFinite) : [];
    const yTicks = Array.isArray(options.yTicks) ? options.yTicks.filter(Number.isFinite) : [];
    const pointIn = (n, lo, hi) => n >= lo - 0.0001 && n <= hi + 0.0001;
    const majorX = xTicks.filter(value => pointIn(value, rect.x, rect.right));
    const majorY = yTicks.filter(value => pointIn(value, rect.y, rect.bottom));
    const minorX = (Array.isArray(options.xMinorTicks) ? options.xMinorTicks : [])
      .filter(Number.isFinite).filter(value => pointIn(value, rect.x, rect.right));
    const minorY = (Array.isArray(options.yMinorTicks) ? options.yMinorTicks : [])
      .filter(Number.isFinite).filter(value => pointIn(value, rect.y, rect.bottom));
    const difference = values => {
      const sorted = [...new Set(values)].sort((a, b) => a - b);
      const deltas = sorted.slice(1).map((n, index) => n - sorted[index]).filter(n => n > 1e-6);
      return deltas.length ? Math.min(...deltas) : null;
    };
    const xTickLength = clamp(finite(options.xTickLength, 6), 0, 32);
    const yTickLength = clamp(finite(options.yTickLength, 6), 0, 32);
    const xMinorTickLength = clamp(finite(options.xMinorTickLength, xTickLength / 2), 0, 32);
    const yMinorTickLength = clamp(finite(options.yMinorTickLength, yTickLength / 2), 0, 32);
    const scaleBarEnabled = presentation.scaleBars.enabled && (!visible.x || !visible.y);
    return Object.freeze({
      presentation,
      rect,
      visible,
      offsets: Object.freeze({ x: gap, y: -gap }),
      frameSides: frame === 'plain' || frame === 'mirrored' || frame === 'inward' ? Object.freeze(['top', 'right']) : Object.freeze([]),
      mirroredDirection: frame === 'mirrored' ? -1 : frame === 'inward' ? 1 : 0,
      majorX: Object.freeze(majorX),
      majorY: Object.freeze(majorY),
      minorX: Object.freeze(minorX),
      minorY: Object.freeze(minorY),
      xTickLength,
      yTickLength,
      xMinorTickLength,
      yMinorTickLength,
      scaleBars: Object.freeze({
        x: scaleBarEnabled && !visible.x && options.numericX !== false ? difference(majorX) : null,
        y: scaleBarEnabled && !visible.y && options.numericY !== false ? difference(majorY) : null
      })
    });
  }

  function createSvgElement(doc, tag, attributes = {}){
    const node = doc.createElementNS(SVG_NS, tag);
    Object.entries(attributes).forEach(([name, value]) => {
      if(value != null) node.setAttribute(name, String(value));
    });
    return node;
  }

  /** Axis-role layers are owned by the individual render call, never a global SVG registry. */
  function createRoleGroups(parent, value, options = {}){
    if(!parent?.ownerDocument) return null;
    const presentation = normalize(value);
    const visible = visibleAxes(presentation);
    const gap = finite(options.gap, resolveOffsetGapPx(presentation));
    const scope = createSvgElement(parent.ownerDocument, 'g', { 'data-presentation-part': 'axis-roles' });
    const x = createSvgElement(parent.ownerDocument, 'g', {
      'data-axis-presentation-role': 'x',
      ...(presentation.frameStyle === 'offset' ? { transform: `translate(0 ${gap})` } : {}),
      ...(!visible.x ? { display: 'none', 'pointer-events': 'none' } : {})
    });
    const y = createSvgElement(parent.ownerDocument, 'g', {
      'data-axis-presentation-role': 'y',
      ...(presentation.frameStyle === 'offset' ? { transform: `translate(${-gap} 0)` } : {}),
      ...(!visible.y ? { display: 'none', 'pointer-events': 'none' } : {})
    });
    scope.appendChild(x);
    scope.appendChild(y);
    parent.appendChild(scope);
    return { scope, x, y, visible };
  }

  /** Extra edges, mirrored/inward ticks and optional scale bars; no primary axes duplicated. */
  function paint(planValue, options = {}){
    const plan = planValue;
    const parent = options.parent;
    if(!plan || !parent?.ownerDocument) return null;
    const doc = parent.ownerDocument;
    const group = createSvgElement(doc, 'g', {
      'data-presentation-part': 'frame-extras', fill: 'none',
      stroke: options.stroke || '#000',
      'stroke-width': clamp(finite(options.strokeWidth, 1), 0.1, 20)
    });
    const segment = (x1, y1, x2, y2, kind, side) => {
      if(![x1, y1, x2, y2].every(Number.isFinite)) return;
      group.appendChild(createSvgElement(doc, 'line', {
        x1, y1, x2, y2, 'stroke-linecap': 'square',
        'data-presentation-part': kind, ...(side ? { 'data-frame-edge': side } : {})
      }));
    };
    const { rect } = plan;
    if(plan.frameSides.includes('top')) segment(rect.x, rect.y, rect.right, rect.y, 'frame', 'top');
    if(plan.frameSides.includes('right')) segment(rect.right, rect.y, rect.right, rect.bottom, 'frame', 'right');
    if(plan.mirroredDirection){
      const direction = plan.mirroredDirection;
      plan.majorX.forEach(x => segment(x, rect.y, x, rect.y + direction * plan.xTickLength, 'mirror-tick', 'top'));
      plan.majorY.forEach(y => segment(rect.right, y, rect.right - direction * plan.yTickLength, y, 'mirror-tick', 'right'));
      plan.minorX.forEach(x => segment(x, rect.y, x, rect.y + direction * plan.xMinorTickLength, 'mirror-minor-tick', 'top'));
      plan.minorY.forEach(y => segment(rect.right, y, rect.right - direction * plan.yMinorTickLength, y, 'mirror-minor-tick', 'right'));
    }
    // Prism scale bars represent one major tick interval, without numbers.
    const xLength = plan.scaleBars.x;
    const yLength = plan.scaleBars.y;
    const x0 = rect.x + 12;
    const y0 = rect.bottom + 15;
    if(xLength > 0 && xLength <= rect.width){
      segment(x0, y0, x0 + xLength, y0, 'scale-bar', 'x');
      segment(x0, y0 - 3, x0, y0 + 3, 'scale-bar-cap', 'x');
      segment(x0 + xLength, y0 - 3, x0 + xLength, y0 + 3, 'scale-bar-cap', 'x');
    }
    if(yLength > 0 && yLength <= rect.height){
      const x = rect.x - 15;
      const bottom = rect.bottom - 12;
      segment(x, bottom, x, bottom - yLength, 'scale-bar', 'y');
      segment(x - 3, bottom, x + 3, bottom, 'scale-bar-cap', 'y');
      segment(x - 3, bottom - yLength, x + 3, bottom - yLength, 'scale-bar-cap', 'y');
    }
    if(group.childNodes.length) parent.appendChild(group);
    return group;
  }

  Object.assign(api, {
    VERSION, FRAME_STYLES, AXIS_VISIBILITIES,
    normalize, resolveOffsetGapPx, fromControls, toLegacyShowFrame, visibleAxes, plan,
    createRoleGroups, paint
  });
})(typeof window !== 'undefined' ? window : globalThis);
