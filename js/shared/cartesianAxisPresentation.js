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
  const normalizeAnchor = value => value && Number.isFinite(value.xPx) && Number.isFinite(value.yPx)
    ? {xPx:value.xPx,yPx:value.yPx} : null;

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
    const manualPosition = normalizeAnchor(source.scaleBars?.position);
    const automaticPosition = normalizeAnchor(source.scaleBars?.automaticPosition);
    const bars = {};
    for(const axis of ['x', 'y']){
      const bar = source.scaleBars?.bars?.[axis];
      if(!bar || typeof bar !== 'object') continue;
      const anchor = normalizeAnchor(bar.anchor);
      const length = Number.isFinite(bar.length) && bar.length > 0 ? bar.length : null;
      if(anchor || length !== null) bars[axis] = {...(anchor ? {anchor} : {}),...(length !== null ? {length} : {})};
    }
    return {
      version: VERSION,
      frameStyle,
      axisVisibility,
      offset: { mode: gapPx === null ? 'auto' : 'manual', gapPx },
      scaleBars: {
        enabled: source.scaleBars?.enabled === true,
        ...(axisVisibility === 'neither' && source.scaleBars?.enabled === true
          && ['x', 'y'].includes(source.scaleBars.axes) ? { axes: source.scaleBars.axes } : {}),
        ...(source.scaleBars?.endCaps === false ? { endCaps: false } : {}),
        ...(automaticPosition ? { automaticPosition } : {}),
        ...(manualPosition ? { position: manualPosition } : {}),
        ...(Object.keys(bars).length ? {bars} : {})
      }
    };
  }

  // The automatic layout can have a common lower-left corner; an explicitly
  // positioned bar remains independent of this default and of the other bar.
  function defaultScaleBarAnchor(scaleBars, axis){
    return scaleBars?.position ?? scaleBars?.automaticPosition
      ?? (axis === 'x' ? {xPx:12,yPx:15} : {xPx:-15,yPx:-12});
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

  // Physical placement is independent of the plot's changing dimensions.
  // The distance refers to the text box, not the baseline or a saved rectangle.
  function isTitleDistance(value){
    return value?.mode === 'distance' && ['center', 'outer-edge'].includes(value.reference)
      && Number.isFinite(value.distancePx);
  }

  // cssPxPerUnit maps CSS-pixel distances and font-box metrics into the
  // node's local coordinate units for components that draw in a scaled scene.
  function positionTitle(node, role, position, plotRect, strokeWidth, options = {}){
    if(!isTitleDistance(position)) return false;
    if(role === 'yLabel' && node.getAttribute?.('dominant-baseline')) node.removeAttribute('dominant-baseline');
    const rect = normalizeRect(plotRect);
    if(!rect || !node?.getBBox) return false;
    const box = node.getBBox();
    const baseline = Number(node.getAttribute('y'));
    const style = global.getComputedStyle?.(node);
    const font = style && `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const fontBox = font && !node.querySelector('tspan')
      ? Shared.chartStyle?.measureFontBox?.(font) : null;
    const requestedScale = Number(options?.cssPxPerUnit);
    const unitScale = Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : 1;
    const ascent = fontBox?.ascent ?? (baseline - box.y) * unitScale;
    const descent = fontBox?.descent ?? (box.y + box.height - baseline) * unitScale;
    if(![ascent, descent].every(Number.isFinite) || box.height <= 0) return false;
    const edge = (position.reference === 'outer-edge' ? Math.max(0, strokeWidth || 0) / 2 : 0) / unitScale;
    const distance = position.distancePx / unitScale;
    let x = rect.x + rect.width / 2;
    let y = rect.y - distance - descent / unitScale;
    if(role === 'xLabel') y = rect.bottom + edge + distance + ascent / unitScale;
    if(role === 'yLabel'){
      x = rect.x - edge - distance - descent / unitScale;
      y = rect.y + rect.height / 2;
    }
    Shared.textBlock.setPosition(node, { x, y, angle: role === 'yLabel' ? -90 : undefined });
    return true;
  }

  function linearIntervalPixels(scale, length){
    const span = scale?.max - scale?.min;
    return Number.isFinite(scale?.step) && scale.step > 0 && Number.isFinite(span) && span > 0 && Number.isFinite(length) && length > 0
      ? length * scale.step / span : null;
  }

  // An explicit scale-bar length is an interval in the displayed linear
  // data domain, not a stored pixel width or a number of visible ticks.
  function linearUnitPixels(scale, length){
    const span = scale?.max - scale?.min;
    return Number.isFinite(span) && span > 0 && Number.isFinite(length) && length > 0
      ? length / span : null;
  }

  // Numeric Cartesian plots allocate the offset inside the nominal frame.
  // The shortened rectangle is the common coordinate space for marks,
  // grids, axes and density; role translation only places the axis rails.
  function resolveInsetGeometry(value, nominalRect){
    const presentation = normalize(value);
    const rect = normalizeRect(nominalRect);
    if(!rect) return null;
    const requestedPx = presentation.frameStyle === 'offset' ? resolveOffsetGapPx(presentation) : 0;
    const gapPx = clamp(requestedPx, 0, Math.min(rect.width / 4, rect.height / 4));
    return {
      requestedPx, gapPx,
      plotRect: { x: rect.x + gapPx, y: rect.y, width: rect.width - gapPx, height: rect.height - gapPx }
    };
  }

  /** Pure layout policy. No DOM, scale mutation, or hidden tab access. */
  function plan(value, options = {}){
    const presentation = normalize(value);
    const rect = normalizeRect(options.plotRect);
    if(!rect) return null;
    const visible = visibleAxes(presentation);
    const frame = presentation.frameStyle;
    const gap = frame === 'offset'
      ? (Number.isFinite(options.insetGapPx) ? options.insetGapPx : resolveInsetGeometry(presentation, rect).gapPx)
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
    const barAxes = presentation.scaleBars.axes;
    const barLength = (axis, fallback) => {
      const length = presentation.scaleBars.bars?.[axis]?.length;
      if(length == null) return fallback;
      const unit = options[axis+'UnitPx'];
      // Do not silently misrepresent an absolute interval on a nonlinear,
      // broken or unqualified scale as a major-tick interval.
      return Number.isFinite(unit) && unit > 0 ? length * unit : null;
    };
    const lengths = {}, status = {}, units = {};
    for(const axis of ['x','y']){
      const requested = scaleBarEnabled && !visible[axis] && barAxes !== (axis === 'x' ? 'y' : 'x');
      const numeric = options[axis === 'x' ? 'numericX' : 'numericY'] !== false;
      const fallback = options[axis+'IntervalPx'] ?? difference(axis === 'x' ? majorX : majorY);
      const length = requested && numeric ? barLength(axis, fallback) : null;
      lengths[axis] = length;
      status[axis] = !requested ? 'not-requested' : !numeric ? 'non-numeric'
        : length == null && presentation.scaleBars.bars?.[axis]?.length != null ? 'unrepresentable-length'
        : !(length > 0) ? 'no-interval'
        : length > (axis === 'x' ? rect.width : rect.height) ? 'exceeds-plot' : 'rendered';
      const unit=options[axis+'UnitPx'];
      units[axis]=status[axis]==='rendered'&&Number.isFinite(unit)&&unit>0
        ? length/unit : null;
    }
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
      scaleBars: Object.freeze(lengths),
      scaleBarUnits: Object.freeze(units),
      scaleBarStatus: Object.freeze(status)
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
    const createRole = (axis, transform) => {
      const role = createSvgElement(parent.ownerDocument, 'g', {
        'data-axis-presentation-role': axis,
        ...(transform ? { transform } : {})
      });
      const geometry = createSvgElement(parent.ownerDocument, 'g', {
        'data-axis-presentation-layer': 'geometry', 'stroke-linecap': 'square',
        ...(!visible[axis] ? { display: 'none', 'pointer-events': 'none' } : {})
      });
      const title = createSvgElement(parent.ownerDocument, 'g', {
        'data-axis-presentation-layer': 'title'
      });
      role.appendChild(geometry);
      role.appendChild(title);
      scope.appendChild(role);
      return { geometry, title };
    };
    const x = createRole('x', presentation.frameStyle === 'offset' ? `translate(0 ${gap})` : null);
    const y = createRole('y', presentation.frameStyle === 'offset' ? `translate(${-gap} 0)` : null);
    parent.appendChild(scope);
    return {
      scope,
      x: x.geometry,
      y: y.geometry,
      xTitle: x.title,
      yTitle: y.title,
      visible
    };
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
    const segment = (x1, y1, x2, y2, kind, side, style = null) => {
      if(![x1, y1, x2, y2].every(Number.isFinite)) return;
      group.appendChild(createSvgElement(doc, 'line', {
        x1, y1, x2, y2, 'stroke-linecap': style?.strokeLinecap || 'square',
        ...(style ? { 'stroke-width': style.strokeWidth, opacity: style.opacity } : {}),
        'data-presentation-part': kind, ...(side ? { 'data-frame-edge': side } : {})
      }));
    };
    const { rect } = plan;
    for(const axis of ['x','y']) {
      parent.setAttribute(`data-scale-bar-render-status-${axis}`, plan.scaleBarStatus[axis]);
      const attr=`data-scale-bar-effective-units-${axis}`;
      if(Number.isFinite(plan.scaleBarUnits?.[axis])) parent.setAttribute(attr,String(plan.scaleBarUnits[axis]));
      else parent.removeAttribute(attr);
    }
    if(plan.frameSides.includes('top')) segment(rect.x, rect.y, rect.right, rect.y, 'frame', 'top');
    if(plan.frameSides.includes('right')) segment(rect.right, rect.y, rect.right, rect.bottom, 'frame', 'right');
    if(plan.mirroredDirection){
      const direction = plan.mirroredDirection;
      const majorXStyle = options.majorTickStyles?.x;
      const majorYStyle = options.majorTickStyles?.y;
      plan.majorX.forEach(x => segment(x, rect.y, x, rect.y + direction * (majorXStyle?.length ?? plan.xTickLength), 'mirror-tick', 'top', majorXStyle));
      plan.majorY.forEach(y => segment(rect.right, y, rect.right - direction * (majorYStyle?.length ?? plan.yTickLength), y, 'mirror-tick', 'right', majorYStyle));
      const minorXStyle = options.minorTickStyles?.x;
      const minorYStyle = options.minorTickStyles?.y;
      plan.minorX.forEach(x => segment(x, rect.y, x, rect.y + direction * (minorXStyle?.length ?? plan.xMinorTickLength), 'mirror-minor-tick', 'top', minorXStyle));
      plan.minorY.forEach(y => segment(rect.right, y, rect.right - direction * (minorYStyle?.length ?? plan.yMinorTickLength), y, 'mirror-minor-tick', 'right', minorYStyle));
    }
    // Automatic bars represent one major tick interval. Explicit lengths
    // and independent origins use the same rendered coordinate contract.
    const xLength = plan.scaleBars.x;
    const yLength = plan.scaleBars.y;
    const caps = plan.presentation.scaleBars.endCaps !== false;
    const barStyle = caps ? null : { strokeLinecap: 'butt' };
    const scaleBars = plan.presentation.scaleBars;
    const xAnchor = scaleBars.bars?.x?.anchor ?? defaultScaleBarAnchor(scaleBars,'x');
    const yAnchor = scaleBars.bars?.y?.anchor ?? defaultScaleBarAnchor(scaleBars,'y');
    const x0 = rect.x + xAnchor.xPx;
    const y0 = rect.bottom + xAnchor.yPx;
    if(xLength > 0 && xLength <= rect.width){
      segment(x0, y0, x0 + xLength, y0, 'scale-bar', 'x', barStyle);
      if(caps){
        segment(x0, y0 - 3, x0, y0 + 3, 'scale-bar-cap', 'x');
        segment(x0 + xLength, y0 - 3, x0 + xLength, y0 + 3, 'scale-bar-cap', 'x');
      }
    }
    if(yLength > 0 && yLength <= rect.height){
      const x = rect.x + yAnchor.xPx;
      const bottom = rect.bottom + yAnchor.yPx;
      segment(x, bottom, x, bottom - yLength, 'scale-bar', 'y', barStyle);
      if(caps){
        segment(x - 3, bottom, x + 3, bottom, 'scale-bar-cap', 'y');
        segment(x - 3, bottom - yLength, x + 3, bottom - yLength, 'scale-bar-cap', 'y');
      }
    }
    if(group.childNodes.length) parent.appendChild(group);
    return group;
  }

  Object.assign(api, {
    VERSION, FRAME_STYLES, AXIS_VISIBILITIES, defaultScaleBarAnchor,
    normalize, resolveOffsetGapPx, resolveInsetGeometry, fromControls, toLegacyShowFrame, visibleAxes, plan,
    createRoleGroups, paint, isTitleDistance, positionTitle, linearIntervalPixels, linearUnitPixels
  });
})(typeof window !== 'undefined' ? window : globalThis);
