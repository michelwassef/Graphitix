(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const exporter = Shared.exporter = Shared.exporter || {};
  const doc = global.document;

  const logDebug = (label, payload) => {
    try {
      console.debug(`Debug: exporter ${label}` , payload || {}); // Debug: exporter trace
    } catch (err) {
      // Ignore logging errors to avoid crashing export flows.
    }
  };

  const warn = (label, payload) => {
    try {
      console.warn(`exporter ${label}`, payload || {});
    } catch (err) {
      // Ignore warnings that fail to serialize.
    }
  };

  const parseDimension = value => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) {
        return null;
      }
      if (trimmed.endsWith('%')) {
        return null;
      }
      const num = Number.parseFloat(trimmed);
      return Number.isFinite(num) ? num : null;
    }
    return Number.isFinite(value) ? value : null;
  };

  const DEFAULT_FONT_STACK = 'Arial, Helvetica, sans-serif';
  const NUMERIC_VALUE_RE = /^[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i;
  const SVG_MIME_TYPE = 'image/svg+xml';
  const EMF_MIME_TYPE = 'image/emf';
  const EMF_MIME_FALLBACK = 'image/x-emf';
  const PDF_MIME_TYPE = 'application/pdf';
  const TIFF_MIME_TYPE = 'image/tiff';
  const EMR_HEADER = 0x00000001;
  const EMR_STRETCHDIBITS = 0x00000051;
  const EMR_EOF = 0x0000000E;
  const EMR_SETBKMODE = 0x00000012;
  const EMR_SETPOLYFILLMODE = 0x00000013;
  const EMR_SELECTOBJECT = 0x00000025;
  const EMR_CREATEPEN = 0x00000026;
  const EMR_CREATEBRUSHINDIRECT = 0x00000027;
  const EMR_DELETEOBJECT = 0x00000028;
  const EMR_RECTANGLE = 0x0000002B;
  const EMR_POLYPOLYLINE = 0x00000007;
  const EMR_POLYPOLYGON = 0x00000008;
  const EMR_EXTCREATEFONTINDIRECTW = 0x00000052;
  const EMR_EXTTEXTOUTW = 0x00000054;
  const EMR_SAVEDC = 33;
  const EMR_RESTOREDC = 34;
  const EMR_BEGINPATH = 59;
  const EMR_ENDPATH = 60;
  const EMR_SELECTCLIPPATH = 67;
  const EMR_SETTEXTCOLOR = 0x00000018;
  const SRCCOPY = 0x00CC0020;
  const DIB_RGB_COLORS = 0x00000000;

  const TRANSPARENT_VALUES = new Set(['transparent', 'rgba(0, 0, 0, 0)', 'rgba(0,0,0,0)']);
  const DEG_TO_RAD = Math.PI / 180;
  const IDENTITY_MATRIX = [1, 0, 0, 1, 0, 0];
  const GEOMETRY_EPSILON = 1e-6;
  const NULL_BRUSH_HANDLE = 0x80000005;
  const NULL_PEN_HANDLE = 0x80000008;
  const SETPOLYFILLMODE_ALTERNATE = 1;
  const SETPOLYFILLMODE_WINDING = 2;

  const CSS_EXPORT_DPI = 96;
  const DEFAULT_PNG_DPI = 300;
  const DEFAULT_PNG_SCALE = DEFAULT_PNG_DPI / CSS_EXPORT_DPI;
  const DEFAULT_RASTER_SCALE = 2;
  // Raster-only clipboard consumers discard PNG density metadata, so the
  // fallback uses one pixel per CSS pixel to preserve physical paste size.
  const CLIPBOARD_PNG_FALLBACK_SCALE = 1;
  const DEFAULT_EXPORT_VIEWBOX_PADDING = 4;
  const EMF_VECTOR_COORDINATE_SCALE = 12;
  const EXPORT_VIEWBOX_EPSILON = 0.01;

  function isDebugEnabled() {
    try {
      return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    } catch (err) {
      return false;
    }
  }

  function debugLog(label, payload) {
    if (!isDebugEnabled()) return;
    try {
      console.debug(`Debug: exporter ${label}`, payload || {});
    } catch (err) {
      // Guard against logging serialization issues.
    }
  }

  function multiplyMatrices(a, b) {
    if (!a) return b || IDENTITY_MATRIX;
    if (!b) return a || IDENTITY_MATRIX;
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5]
    ];
  }

  function applyMatrixToPoint(matrix, x, y) {
    if (!matrix) {
      return { x, y };
    }
    return {
      x: matrix[0] * x + matrix[2] * y + matrix[4],
      y: matrix[1] * x + matrix[3] * y + matrix[5]
    };
  }

  function parseSvgNumber(value, fallback = null) {
    if (value === null || value === undefined) return fallback;
    const num = Number.parseFloat(String(value));
    return Number.isFinite(num) ? num : fallback;
  }

  const PRESENTATION_LENGTH_PATTERN = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(em|rem|ex|ch|px|pt|pc|in|cm|mm|%)?$/i;

  function parsePresentationLengthSpec(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const raw = String(rawValue).trim();
    if (!raw || raw === 'inherit') return null;
    const match = raw.match(PRESENTATION_LENGTH_PATTERN);
    if (!match) return null;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount)) return null;
    return { amount, unit: (match[2] || '').toLowerCase() };
  }

  function resolvePresentationLengthPx(amount, unit, basePx, percentAllowed = true) {
    switch (unit) {
      case 'em': return amount * basePx;
      case 'rem': return amount * 16;
      case 'ex':
      case 'ch': return amount * basePx * 0.5;
      case 'pt': return amount * 96 / 72;
      case 'pc': return amount * 16;
      case 'in': return amount * 96;
      case 'cm': return amount * 96 / 2.54;
      case 'mm': return amount * 96 / 25.4;
      case '%': return percentAllowed ? amount / 100 * basePx : null;
      case 'px':
      case '': return amount;
      default: return amount;
    }
  }

  function parseSvgLength(value, fontSize, fallback = null) {
    if (value === null || value === undefined) return fallback;
    const raw = String(value).trim();
    if (!raw) return fallback;
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return fallback;
    if (/pt$/i.test(raw)) return num * (CSS_EXPORT_DPI / 72);
    if (/pc$/i.test(raw)) return num * (CSS_EXPORT_DPI / 6);
    if (/in$/i.test(raw)) return num * CSS_EXPORT_DPI;
    if (/cm$/i.test(raw)) return num * (CSS_EXPORT_DPI / 2.54);
    if (/mm$/i.test(raw)) return num * (CSS_EXPORT_DPI / 25.4);
    if (/q$/i.test(raw)) return num * (CSS_EXPORT_DPI / 101.6);
    if (/em$/i.test(raw)) {
      const base = Number.isFinite(fontSize) ? fontSize : 12;
      return num * base;
    }
    if (/ex$/i.test(raw)) {
      const base = Number.isFinite(fontSize) ? fontSize : 12;
      return num * base * 0.5;
    }
    return num;
  }

  function parseOpacity(value, fallback = 1) {
    const num = parseSvgNumber(value, fallback);
    if (num === null || num === undefined) return fallback;
    if (!Number.isFinite(num)) return fallback;
    if (num <= 0) return 0;
    if (num >= 1) return 1;
    return num;
  }

  function parseDashArray(value, fontSize) {
    if (!value) return null;
    if (typeof value !== 'string') return null;
    if (value === 'none') return null;
    const parts = value.split(/[\s,]+/g)
      .map(part => parseSvgLength(part, fontSize, null))
      .filter(num => num !== null && Number.isFinite(num));
    return parts.length ? parts : null;
  }

  function isTransparentColor(value) {
    if (!value) return true;
    const normalized = String(value).trim().toLowerCase();
    if (!normalized) return true;
    if (TRANSPARENT_VALUES.has(normalized)) return true;
    if (normalized === 'none' || normalized === 'initial') return true;
    return false;
  }

  function removeAxisInteractionHandles(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll('[data-axis-control="1"]');
    let removed = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node || typeof node.tagName !== 'string') {
        continue;
      }
      const tag = node.tagName.toLowerCase();
      const pointerEvents = (node.getAttribute('pointer-events') || '').toLowerCase();
      const stroke = node.getAttribute('stroke') || (node.style ? node.style.stroke : null);
      let isOverlay = false;
      if (tag === 'rect') {
        const fillAttr = node.getAttribute('fill');
        const styleFill = node.style ? node.style.fill : null;
        const opacityRaw = node.getAttribute('opacity');
        const styleOpacity = node.style ? node.style.opacity : null;
        const opacitySource = styleOpacity != null && styleOpacity !== '' ? styleOpacity : opacityRaw;
        const hasOpacity = opacitySource != null && opacitySource !== '';
        const opacityValue = hasOpacity ? Number.parseFloat(opacitySource) : null;
        const transparent = isTransparentColor(styleFill || fillAttr)
          && (!hasOpacity || (Number.isFinite(opacityValue) ? opacityValue <= 0 : true));
        const pointerMatch = pointerEvents === 'fill' || pointerEvents === 'all' || pointerEvents === 'visiblefill' || pointerEvents === 'visiblepainted';
        isOverlay = pointerMatch && (!stroke || isTransparentColor(stroke)) && transparent;
      } else if (tag === 'line') {
        const pointerMatch = pointerEvents === 'stroke' || pointerEvents === 'all' || pointerEvents === 'visiblestroke' || pointerEvents === 'visiblepainted';
        isOverlay = pointerMatch && isTransparentColor(stroke);
      }
      if (!isOverlay) {
        continue;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        removed += 1;
      }
    }
    return removed;
  }

  function removeDendrogramControlOverlays(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll('[data-dendrogram-control="1"]');
    let removed = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node || typeof node.tagName !== 'string') {
        continue;
      }
      const tag = node.tagName.toLowerCase();
      if (tag !== 'rect') {
        continue;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        removed += 1;
      }
    }
    return removed;
  }

  function removeSignificanceControlOverlays(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll('[data-significance-hit-overlay="1"], [data-significance-control="1"]');
    let removed = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node || typeof node.tagName !== 'string') {
        continue;
      }
      const isHitOverlay = node.getAttribute && node.getAttribute('data-significance-hit-overlay') === '1';
      const tag = node.tagName.toLowerCase();
      if (!isHitOverlay && tag !== 'rect') {
        continue;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        removed += 1;
      }
    }
    return removed;
  }

  function removeAdditionalLineControlOverlays(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll('[data-additional-line-overlay="1"], rect[data-additional-line-control="1"]');
    let removed = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node || typeof node.tagName !== 'string') {
        continue;
      }
      const tag = node.tagName.toLowerCase();
      if (tag !== 'rect') {
        continue;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        removed += 1;
      }
    }
    return removed;
  }

  function removeGridControlOverlays(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll('[data-grid-hit-layer="1"], [data-grid-hit-overlay="1"]');
    let removed = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node || typeof node.tagName !== 'string') {
        continue;
      }
      const isLayer = node.getAttribute && node.getAttribute('data-grid-hit-layer') === '1';
      const isOverlay = node.getAttribute && node.getAttribute('data-grid-hit-overlay') === '1';
      if (!isLayer && !isOverlay) {
        continue;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        removed += 1;
      }
    }
    return removed;
  }

  function removeEditHighlightArtifacts(svgNode) {
    if (!svgNode || !svgNode.querySelectorAll) {
      return 0;
    }
    const candidates = svgNode.querySelectorAll(
      '.graph-edit-highlight--text, .graph-edit-highlight--axis, .graph-edit-highlight--axis-overlay, .graph-edit-highlight--dendrogram, .graph-edit-highlight--dendrogram-overlay'
    );
    let cleaned = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!node) continue;
      if (node.classList) {
        node.classList.remove(
          'graph-edit-highlight--text',
          'graph-edit-highlight--axis',
          'graph-edit-highlight--axis-overlay',
          'graph-edit-highlight--dendrogram',
          'graph-edit-highlight--dendrogram-overlay'
        );
      }
      if (node.style && typeof node.style.filter === 'string' && /drop-shadow\(/i.test(node.style.filter)) {
        node.style.filter = '';
      }
      cleaned += 1;
    }
    return cleaned;
  }

  function removeExportIgnoredNodes(svgNode) {
    if (!svgNode?.querySelectorAll) {
      return 0;
    }
    const nodes = Array.from(svgNode.querySelectorAll('[data-export-ignore="1"]'));
    for (const node of nodes) {
      node.remove();
    }
    return nodes.length;
  }

  function isFullyTransparentSvgPaint(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized) {
      return false;
    }
    if (TRANSPARENT_VALUES.has(normalized)) {
      return true;
    }
    const rgba = normalized.match(/^rgba\([^,]+,\s*[^,]+,\s*[^,]+,\s*([^)]+)\)$/);
    if (rgba) {
      return Number.parseFloat(rgba[1]) === 0;
    }
    return (/^#[0-9a-f]{4}$/i.test(normalized) && normalized.endsWith('0'))
      || (/^#[0-9a-f]{8}$/i.test(normalized) && normalized.endsWith('00'));
  }

  function normalizeTransparentPaintsForExport(svgNode) {
    if (!svgNode?.querySelectorAll) {
      return 0;
    }
    const nodes = [svgNode, ...Array.from(svgNode.querySelectorAll('*'))];
    let normalized = 0;
    for (const node of nodes) {
      for (const paint of ['fill', 'stroke']) {
        const attribute = node.getAttribute?.(paint);
        if (isFullyTransparentSvgPaint(attribute)) {
          node.setAttribute(paint, 'none');
          normalized += 1;
        }
        const style = node.style;
        const styleValue = style?.getPropertyValue?.(paint);
        if (isFullyTransparentSvgPaint(styleValue)) {
          style.setProperty(paint, 'none', style.getPropertyPriority(paint));
          normalized += 1;
        }
      }
    }
    return normalized;
  }

  /**
   * Threshold for triggering scatter point optimization.
   * When a scatter layer has more points than this, optimization is applied.
   */
  const SCATTER_OPTIMIZATION_THRESHOLD = 500;

  /**
   * Coordinate precision for optimized SVG export (number of decimal places).
   * Lower precision reduces file size significantly for large datasets.
   * 0 = integer coordinates (most compact, suitable for typical chart sizes)
   * 1 = one decimal place (good balance of precision and size)
   */
  const OPTIMIZED_COORDINATE_PRECISION = 0;

  /**
   * Rounds a numeric value to the specified number of decimal places.
   * @param {number} value - The value to round
   * @param {number} decimals - Number of decimal places (default: 0)
   * @returns {string} - Rounded value as a string
   */
  function roundCoord(value, decimals = OPTIMIZED_COORDINATE_PRECISION) {
    if (!Number.isFinite(value)) return '0';
    if (decimals <= 0) {
      return String(Math.round(value));
    }
    const multiplier = Math.pow(10, decimals);
    const rounded = Math.round(value * multiplier) / multiplier;
    // Avoid trailing zeros: 10.0 -> 10, 10.50 -> 10.5
    return String(rounded);
  }

  const OPTIMIZED_CIRCLE_GEOMETRY_ATTRIBUTES = new Set(['cx', 'cy', 'r', 'transform']);
  const OPTIMIZED_CIRCLE_IGNORED_ATTRIBUTES = new Set([
    'id',
    'role',
    'tabindex',
    'focusable',
    'aria-label',
    'aria-labelledby',
    'aria-describedby'
  ]);

  function isIgnoredCircleAttribute(name) {
    const normalized = String(name || '').toLowerCase();
    return OPTIMIZED_CIRCLE_IGNORED_ATTRIBUTES.has(normalized)
      || normalized.startsWith('data-')
      || normalized.startsWith('aria-')
      || normalized.startsWith('on');
  }

  function collectCirclePresentationAttributes(circle) {
    if (!circle?.attributes) {
      return [];
    }
    return Array.from(circle.attributes)
      .filter(attribute => {
        const name = String(attribute?.name || '').toLowerCase();
        return name
          && !OPTIMIZED_CIRCLE_GEOMETRY_ATTRIBUTES.has(name)
          && !isIgnoredCircleAttribute(name);
      })
      .map(attribute => ({
        name: attribute.name,
        namespaceURI: attribute.namespaceURI || null,
        value: attribute.value
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  function getCircleGroupDescriptor(circle) {
    if (!circle || typeof circle.getAttribute !== 'function') {
      return null;
    }
    const radius = Number.parseFloat(circle.getAttribute('r') || '3');
    const attributes = collectCirclePresentationAttributes(circle);
    const key = `${roundCoord(radius, 6)}|${attributes
      .map(attribute => `${attribute.namespaceURI || ''}:${attribute.name}=${attribute.value}`)
      .join('|')}`;
    return { radius, attributes, key };
  }

  function copyCirclePresentationAttributes(attributes, target) {
    attributes.forEach(attribute => {
      if (attribute.namespaceURI) {
        target.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
      } else {
        target.setAttribute(attribute.name, attribute.value);
      }
    });
  }

  function readInlineStyleProperty(node, propertyName) {
    const direct = node?.style?.getPropertyValue?.(propertyName);
    if (direct) {
      return String(direct).trim();
    }
    const style = String(node?.getAttribute?.('style') || '');
    const escaped = String(propertyName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = style.match(new RegExp(`(?:^|;)\\s*${escaped}\\s*:\\s*([^;]+)`, 'i'));
    return match ? String(match[1]).trim() : '';
  }

  function hasNonOpaqueMarkerAlpha(circle) {
    const alphaAttributes = ['opacity', 'fill-opacity', 'stroke-opacity'];
    for (const name of alphaAttributes) {
      const raw = readInlineStyleProperty(circle, name) || circle.getAttribute(name);
      if (raw !== null && raw !== '') {
        const value = Number.parseFloat(raw);
        if (!Number.isFinite(value) || value < 1) {
          return true;
        }
      }
    }
    const paintValues = ['fill', 'stroke']
      .map(name => readInlineStyleProperty(circle, name) || circle.getAttribute(name))
      .filter(Boolean)
      .map(value => String(value).trim());
    return paintValues.some(value => {
      const rgba = value.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)$/i);
      if (rgba) {
        const alpha = Number.parseFloat(rgba[1]);
        return !Number.isFinite(alpha) || alpha < 1;
      }
      return /^#[0-9a-f]{8}$/i.test(value) && value.slice(7, 9).toLowerCase() !== 'ff';
    });
  }

  function hasVisibleMarkerStroke(circle) {
    const stroke = String(
      readInlineStyleProperty(circle, 'stroke') || circle.getAttribute('stroke') || ''
    ).trim().toLowerCase();
    if (!stroke || stroke === 'none' || stroke === 'transparent') {
      return false;
    }
    const rawStrokeWidth = readInlineStyleProperty(circle, 'stroke-width')
      || circle.getAttribute('stroke-width')
      || '1';
    const strokeWidth = Number.parseFloat(rawStrokeWidth);
    return !Number.isFinite(strokeWidth) || strokeWidth > 0;
  }

  function hasComplexMarkerFill(circle) {
    const fill = String(
      readInlineStyleProperty(circle, 'fill') || circle.getAttribute('fill') || ''
    ).trim().toLowerCase();
    if (fill.startsWith('url(') || fill.startsWith('context-')) {
      return true;
    }
    const fillRule = String(
      readInlineStyleProperty(circle, 'fill-rule') || circle.getAttribute('fill-rule') || ''
    ).trim().toLowerCase();
    return !!fillRule && fillRule !== 'nonzero';
  }

  function hasMarkerEffects(circle) {
    const disabledValues = new Set(['', 'none', 'normal']);
    return ['filter', 'mask', 'clip-path', 'mix-blend-mode'].some(name => {
      const value = String(
        readInlineStyleProperty(circle, name) || circle.getAttribute(name) || ''
      ).trim().toLowerCase();
      return !disabledValues.has(value);
    });
  }

  function estimateSerializedNodeLength(node) {
    try {
      const Serializer = global.XMLSerializer;
      if (typeof Serializer === 'function') {
        return new Serializer().serializeToString(node).length;
      }
    } catch (_) {}
    return typeof node?.outerHTML === 'string' ? node.outerHTML.length : 0;
  }

  /**
   * Converts a circle to a compact SVG path data string.
   * Uses two arc commands to draw a complete circle.
   * The format is optimized for minimal character count while maintaining valid SVG.
   * @param {number} cx - Center x coordinate
   * @param {number} cy - Center y coordinate
   * @param {number} r - Radius
   * @returns {string} - Path data for the circle
   */
  function circleToPathData(cx, cy, r) {
    // Draw circle using two arcs: move to left edge, arc to right, arc back to left
    // Format: M(cx-r) cy a r r 0 1 0 2r 0 a r r 0 1 0 -2r 0
    const left = roundCoord(cx - r);
    const diameter = roundCoord(r * 2);
    const negDiameter = roundCoord(-r * 2);
    const rStr = roundCoord(r);
    const cyStr = roundCoord(cy);
    // Compact format: spaces between numbers where needed for parsing
    return `M${left} ${cyStr}a${rStr} ${rStr} 0 1 0 ${diameter} 0a${rStr} ${rStr} 0 1 0 ${negDiameter} 0`;
  }

  /**
   * Sanitize an SVG DOM for static export by removing interactive metadata and
   * optional numeric rounding. Returns statistics about items removed and
   * example removals.
   */
  function sanitizeSvgForStaticExport(svgNode, opts = {}) {
    if (!svgNode || !svgNode.querySelectorAll) return null;
    const precision = Number.isInteger(opts.precision) ? opts.precision : 3;
    const stats = {
      removedDataAttrs: 0,
      removedChartPointKeyboardAttrs: 0,
      removedChartPointNavigationAttrs: 0,
      removedCursorStyles: 0,
      removedCursorAttrs: 0,
      removedFillOpacityOnes: 0,
      removedStrokeOpacityOnes: 0,
      removedOpacityOnes: 0,
      removedEmptyGroups: 0,
      removedXlinkNamespace: 0,
      removedRootColor: 0,
      removedDominantBaseline: 0,
      replacedDominantBaselineWithDy: 0,
      replacedDominantBaselineWithY: 0,
      convertedRgbaFills: 0,
      convertedRgbaStrokes: 0,
      flattenedAttributeFreeGroups: 0,
      roundedNumberCount: 0,
      roundingMaxDelta: 0,
      examples: {
        dataAttrs: [],
        cursorStyles: [],
        fillOpacity: [],
        emptyGroups: [],
        roundedExamples: [],
        dominantBaseline: [],
        flattenedGroups: []
      }
    };



    // Helper to record example snippets (max 3)
    const recordExample = (arr, node) => {
      if (!arr || !node) return;
      if (arr.length >= 3) return;
      try { arr.push(node.outerHTML); } catch (e) { arr.push(node.tagName || 'node'); }
    };

    // Remove dominant-baseline first. Summary rows use nested tspans, so fold
    // their top-edge offset into y rather than relying on a parent-level dy.
    try {
      const dbNodes = svgNode.querySelectorAll('[dominant-baseline]');
      for (let i = 0; i < dbNodes.length; i += 1) {
        const n = dbNodes[i];
        try {
          const val = n.getAttribute && n.getAttribute('dominant-baseline');
          const baseline = String(val || '').trim().toLowerCase();
          // Detect tick labels heuristically via role or id/class containing 'tick'
          const role = n.getAttribute && n.getAttribute('role');
          const cls = (n.getAttribute && n.getAttribute('class')) || '';
          const id = (n.getAttribute && n.getAttribute('id')) || '';
          const isTick = role === 'xTick'
            || role === 'yTick'
            || /\btick\b/i.test(cls)
            || /tick/i.test(id)
            || (n.getAttribute && n.getAttribute('data-axis-tick-label') === '1');
          const isAxisLabel = n.getAttribute && n.getAttribute('data-axis-label') === '1';
          const summaryRole = n.getAttribute && n.getAttribute('data-stats-summary-role');
          const isSummaryHanging = baseline === 'hanging' && !!summaryRole;
          const needsCenter = baseline === 'middle' || baseline === 'central' || baseline === 'mathematical';
          const hasDy = n.getAttribute && n.getAttribute('dy');
          const edgeOffsetEm = baseline === 'text-before-edge' || baseline === 'hanging'
            ? 0.8
            : baseline === 'text-after-edge'
              ? -0.2
              : null;
          if (edgeOffsetEm !== null && !isSummaryHanging) {
            const fontSize = resolveComputedFontSizePx(n, 16);
            const y = Number.parseFloat(n.getAttribute('y') || '');
            const dyText = hasDy ? String(n.getAttribute('dy') || '').trim() : '';
            const parsedDy = hasDy && dyText !== '' ? parsePresentationLength(dyText, n, 'dy') : 0;
            const dy = Number.isFinite(parsedDy) ? parsedDy : 0;
            const canFoldIntoY = Number.isFinite(y) && (!hasDy || Number.isFinite(parsedDy));
            if (canFoldIntoY) {
              n.setAttribute('y', formatExportNumber(y + dy + fontSize * edgeOffsetEm));
              if (hasDy) n.removeAttribute('dy');
              stats.replacedDominantBaselineWithY += 1;
            } else if (!hasDy) {
              n.setAttribute('dy', `${formatExportNumber(edgeOffsetEm)}em`);
              stats.replacedDominantBaselineWithDy += 1;
            } else {
              // Keep the baseline when its position cannot be represented without
              // changing an existing non-numeric offset.
              continue;
            }
          }
          // remove attribute
          n.removeAttribute('dominant-baseline');
          stats.removedDominantBaseline += 1;
          recordExample(stats.examples.dominantBaseline, n);
          if (isSummaryHanging) {
            // Static SVG text defaults to an alphabetic baseline. An explicit
            // y is honored consistently by browsers and vector importers,
            // including when the text contains multiple tspans.
            try {
              const fontSize = resolveComputedFontSizePx(n, 16);
              const y = Number.parseFloat(n.getAttribute('y') || '');
              const dyRaw = n.getAttribute('dy');
              const parsedDy = dyRaw != null && String(dyRaw).trim() !== ''
                ? parsePresentationLength(dyRaw, n, 'dy')
                : 0;
              const dy = Number.isFinite(parsedDy) ? parsedDy : 0;
              if (Number.isFinite(y)) {
                n.setAttribute('y', formatExportNumber(y + dy + fontSize * 0.8));
                n.removeAttribute('dy');
                stats.replacedDominantBaselineWithY += 1;
              } else if (!hasDy) {
                n.setAttribute('dy', formatExportNumber(fontSize * 0.8));
                stats.replacedDominantBaselineWithDy += 1;
              }
            } catch (e) {}
          } else if (!hasDy && (isTick || isAxisLabel || needsCenter)) {
            // set dy to approximate vertical centering
            try { n.setAttribute('dy', '0.35em'); stats.replacedDominantBaselineWithDy += 1; } catch (e) {}
          }
        } catch (e) {}
      }
    } catch (e) {}

    // Remove data-* attributes
    const all = svgNode.querySelectorAll('*');
    const chartPointKeyboardNodes = svgNode.querySelectorAll('[data-chart-point-keyboard="true"]');
    for(let i = 0; i < chartPointKeyboardNodes.length; i += 1){
      const node = chartPointKeyboardNodes[i];
      ['tabindex', 'role', 'aria-label'].forEach(name => {
        if(node.hasAttribute(name)){
          node.removeAttribute(name);
          stats.removedChartPointKeyboardAttrs += 1;
        }
      });
    }
    const chartPointNavigationRoots = Array.from(svgNode.querySelectorAll('.chart-point-navigation-root'));
    if(svgNode.matches?.('.chart-point-navigation-root')){
      chartPointNavigationRoots.unshift(svgNode);
    }
    for(let i = 0; i < chartPointNavigationRoots.length; i += 1){
      const node = chartPointNavigationRoots[i];
      const isHeatmapHitLayer = node.getAttribute?.('data-heatmap-cell-hit-layer') === '1';
      Array.from(node.attributes || []).forEach(attribute => {
        const name = String(attribute?.name || '').toLowerCase();
        const isKeyboardOnly = name === 'tabindex'
          || name === 'aria-description'
          || name === 'aria-keyshortcuts';
        const isHitLayerSemantics = isHeatmapHitLayer
          && (name === 'role' || name.startsWith('aria-'));
        if(!isKeyboardOnly && !isHitLayerSemantics){
          return;
        }
        node.removeAttribute(attribute.name);
        stats.removedChartPointNavigationAttrs += 1;
      });
    }
    for (let i = 0; i < all.length; i += 1) {
      const node = all[i];
      if (!node || !node.getAttribute) continue;
      const attrs = Array.from(node.attributes || []);
      for (let j = 0; j < attrs.length; j += 1) {
        const a = attrs[j];
        if (!a || !a.name) continue;
        const name = a.name;
        const val = a.value;
        if (name === 'fill' || name === 'stroke') {
          const raw = typeof val === 'string' ? val.trim() : '';
          if (raw && raw !== 'none' && raw !== 'currentColor') {
            const parsed = parseCssColor(raw);
            if (parsed && Number.isFinite(parsed.a) && parsed.a < 255) {
              const opacityName = name === 'fill' ? 'fill-opacity' : 'stroke-opacity';
              const existingOpacityRaw = node.getAttribute(opacityName);
              const existingOpacity = Number.parseFloat(existingOpacityRaw);
              const alpha = Math.max(0, Math.min(1, parsed.a / 255));
              const combined = Number.isFinite(existingOpacity)
                ? Math.max(0, Math.min(1, existingOpacity * alpha))
                : alpha;
              try {
                node.setAttribute(name, `rgb(${parsed.r},${parsed.g},${parsed.b})`);
                node.setAttribute(opacityName, String(Number(combined.toFixed(3))));
                if (name === 'fill') {
                  stats.convertedRgbaFills += 1;
                } else {
                  stats.convertedRgbaStrokes += 1;
                }
              } catch (e) {}
            }
          }
        }
        // data-* attributes
        if (name.startsWith('data-')) {
          try { node.removeAttribute(name); stats.removedDataAttrs += 1; recordExample(stats.examples.dataAttrs, node); } catch (e) {}
          continue;
        }
        // raw cursor attribute
        if (name === 'cursor') {
          try { node.removeAttribute('cursor'); stats.removedCursorAttrs += 1; recordExample(stats.examples.cursorStyles, node); } catch (e) {}
          continue;
        }
        // fill-opacity="1"
        if (name === 'fill-opacity') {
          const nv = ('' + val).trim();
          if (nv === '1' || nv === '1.0') {
            try { node.removeAttribute('fill-opacity'); stats.removedFillOpacityOnes += 1; recordExample(stats.examples.fillOpacity, node); } catch (e) {}
          }
        }
        // stroke-opacity="1"
        if (name === 'stroke-opacity') {
          const nv = ('' + val).trim();
          if (nv === '1' || nv === '1.0') {
            try { node.removeAttribute('stroke-opacity'); stats.removedStrokeOpacityOnes += 1; } catch (e) {}
          }
        }
        // opacity="1"
        if (name === 'opacity') {
          const nv = ('' + val).trim();
          if (nv === '1' || nv === '1.0') {
            try { node.removeAttribute('opacity'); stats.removedOpacityOnes += 1; } catch (e) {}
          }
        }
      }

      // Inline style: remove cursor declarations like "cursor: move;"
      const style = node.getAttribute && node.getAttribute('style');
      if (style && typeof style === 'string' && /cursor\s*:\s*[^;]+/i.test(style)) {
        const newStyle = style.replace(/(?:^|;)\s*cursor\s*:\s*[^;]+;?/ig, ';').replace(/;;+/g, ';').trim();
        const trimmed = newStyle.replace(/(^;|;+$)/g, '');
        try {
          if (trimmed) node.setAttribute('style', trimmed); else node.removeAttribute('style');
          stats.removedCursorStyles += 1; recordExample(stats.examples.cursorStyles, node);
        } catch (e) {}
      }
    }

    // Remove empty groups (<g> with no children and no rendering attributes)
    const groups = svgNode.querySelectorAll('g');
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      const g = groups[i];
      try {
        const hasChildren = g.children && g.children.length > 0;
        const hasRenderableAttrs = Array.from(g.attributes || []).some(a => {
          const n = a.name;
          if (!n) return false;
          // Attributes that might influence rendering: id,class,transform,style,fill,stroke,opacity,clip-path,mask
          return ['id','class','transform','style','fill','stroke','opacity','clip-path','mask','filter','marker-start','marker-end','marker-mid'].indexOf(n) >= 0;
        });
        if (!hasChildren && !hasRenderableAttrs) {
          recordExample(stats.examples.emptyGroups, g);
          g.remove();
          stats.removedEmptyGroups += 1;
        }
      } catch (e) {
        // ignore
      }
    }

    // Flatten groups that have no attributes (attribute-free wrapper groups)
    try {
      for (let i = groups.length - 1; i >= 0; i -= 1) {
        const g = groups[i];
        try {
          const attrsLen = (g.attributes && g.attributes.length) || 0;
          const hasChildren = g.children && g.children.length > 0;
          if (attrsLen === 0 && hasChildren) {
            // move children out to parent
            const parent = g.parentNode;
            if (parent) {
              recordExample(stats.examples.flattenedGroups, g);
              while (g.firstChild) parent.insertBefore(g.firstChild, g);
              parent.removeChild(g);
              stats.flattenedAttributeFreeGroups += 1;
            }
          }
        } catch (e) {}
      }
    } catch (e) {}

    // Round numeric attribute values (x,y,cx,cy,r,width,height,viewBox numbers, points, d)
    // We operate conservatively: only replace numeric tokens inside attribute values.
    const numericAttrNames = ['x','y','cx','cy','r','width','height','x1','y1','x2','y2','rx','ry','stroke-width'];
    const numberRe = /([+-]?\d*\.?\d+(?:e[+-]?\d+)?)/ig;
    for (let i = 0; i < all.length; i += 1) {
      const node = all[i];
      if (!node || !node.attributes) continue;
      const attrs = Array.from(node.attributes || []);
      for (let j = 0; j < attrs.length; j += 1) {
        const a = attrs[j];
        if (!a || !a.name) continue;
        const name = a.name;
        const val = a.value;
        // Skip attributes that must remain precise or are non-numeric
        if (!val || typeof val !== 'string') continue;
        if (name === 'viewBox') {
          // viewBox: four numbers
          const parts = val.trim().split(/[,\s]+/).map(s => parseFloat(s));
          if (parts.length === 4 && parts.every(Number.isFinite)) {
            const rounded = parts.map(n => Number(n.toFixed(precision)));
            const deltas = parts.map((n,i)=>Math.abs(n-rounded[i]));
            const maxDelta = Math.max(...deltas);
            if (maxDelta > 0) stats.roundingMaxDelta = Math.max(stats.roundingMaxDelta, maxDelta);
            node.setAttribute('viewBox', rounded.join(' '));
            stats.roundedNumberCount += parts.length;
            if (stats.examples.roundedExamples.length < 3) recordExample(stats.examples.roundedExamples, node);
          }
          continue;
        }
        if (numericAttrNames.indexOf(name) >= 0) {
          // round all numbers in the value
          let replaced = false;
          const newVal = val.replace(numberRe, (m) => {
            const num = Number(m);
            if (!Number.isFinite(num)) return m;
            const r = Number(Number(num).toFixed(precision));
            const delta = Math.abs(num - r);
            if (delta > 0) {
              stats.roundingMaxDelta = Math.max(stats.roundingMaxDelta, delta);
            }
            stats.roundedNumberCount += 1;
            replaced = true;
            return String(r);
          });
          if (replaced) {
            try { node.setAttribute(name, newVal); if (stats.examples.roundedExamples.length < 3) recordExample(stats.examples.roundedExamples, node); } catch (e) {}
          }
        } else if (name === 'd' || name === 'points') {
          // For path data and polyline points, round numeric tokens conservatively
          let replaced = false;
          const newVal = val.replace(numberRe, (m) => {
            const num = Number(m);
            if (!Number.isFinite(num)) return m;
            const r = Number(Number(num).toFixed(precision));
            const delta = Math.abs(num - r);
            if (delta > 0) stats.roundingMaxDelta = Math.max(stats.roundingMaxDelta, delta);
            stats.roundedNumberCount += 1;
            replaced = true;
            return String(r);
          });
          if (replaced) {
            try { node.setAttribute(name, newVal); if (stats.examples.roundedExamples.length < 3) recordExample(stats.examples.roundedExamples, node); } catch (e) {}
          }
        }
      }
    }

    // Remove root color="#000000" if present (not needed for static exports unless using currentColor)
    try {
      if (svgNode.getAttribute) {
        const colorVal = svgNode.getAttribute('color');
        if (colorVal && (colorVal === '#000000' || colorVal === '#000')) {
          svgNode.removeAttribute('color');
          stats.removedRootColor = 1;
        }
      }
    } catch (e) {}

    // Remove xmlns:xlink if not used
    try {
      let xlinkUsed = false;
      const allAttrs = svgNode.querySelectorAll ? svgNode.querySelectorAll('*') : [];
      for (let i = 0; i < allAttrs.length && !xlinkUsed; i += 1) {
        const attrs = Array.from(allAttrs[i].attributes || []);
        for (let j = 0; j < attrs.length; j += 1) {
          if (attrs[j].name && attrs[j].name.indexOf('xlink:') === 0) { xlinkUsed = true; break; }
        }
      }
      if (!xlinkUsed && svgNode.getAttribute && svgNode.getAttribute('xmlns:xlink')) {
        svgNode.removeAttribute('xmlns:xlink');
        stats.removedXlinkNamespace = 1;
      }
    } catch (e) {}

    // Minify: remove repeated whitespace in text nodes and attributes where safe
    try {
      const walker = svgNode.createTreeWalker(svgNode, NodeFilter.SHOW_TEXT, null, false);
      const textNodes = [];
      while (walker.nextNode()) textNodes.push(walker.currentNode);
      for (let i = 0; i < textNodes.length; i += 1) {
        const tn = textNodes[i];
        if (!tn || !tn.nodeValue) continue;
        const v = tn.nodeValue.replace(/\s+/g, ' ');
        tn.nodeValue = v;
      }
    } catch (e) {}

    // Final debug log
    debugLog('sanitizeSvgForStaticExport', stats);
    return stats;
  }

  /**
   * Optimizes scatter point elements in an SVG for export.
   * Combines circles with the same style into single path elements.
   *
   * Strategy:
   * 1. Optimize only direct, opaque, fill-only circles whose geometry has no transform
   * 2. Consolidate contiguous runs with matching presentation attributes into paths
   * 3. Keep the original layer and paint order intact
   * 4. Skip the rewrite unless the serialized representation is actually smaller
   *
   * @param {SVGElement} svgNode - The root SVG element (will be modified)
   * @param {Object} options - Optimization options
   * @param {string} options.layerSelector - CSS selector for the scatter points layer
   * @param {string} options.contextLabel - Label for debug logging
   * @returns {Object} - Statistics about the optimization
   */
  function optimizeScatterPoints(svgNode, options = {}) {
    const selector = options.layerSelector || '[data-export-layer="scatter-points"]';
    const contextLabel = options.contextLabel || 'scatter-optimize';
    const stats = {
      optimized: false,
      originalCount: 0,
      optimizedCount: 0,
      groupsCreated: 0,
      estimatedSavingsPercent: 0,
      skippedReason: null,
      orderPreserved: true
    };

    const skip = (reason, details = {}) => {
      stats.skippedReason = reason;
      debugLog('optimizeScatterPoints skipped', { contextLabel, reason, ...details });
      return stats;
    };

    if (!svgNode || typeof svgNode.querySelector !== 'function') {
      return skip('invalid node');
    }

    const layer = svgNode.querySelector(selector);
    if (!layer) {
      return skip('layer not found', { selector });
    }

    const allCircles = Array.from(layer.querySelectorAll('circle'));
    stats.originalCount = allCircles.length;

    if (allCircles.length < SCATTER_OPTIMIZATION_THRESHOLD) {
      return skip('below threshold', {
        count: allCircles.length,
        threshold: SCATTER_OPTIMIZATION_THRESHOLD
      });
    }

    const elementChildren = Array.from(layer.children || []);
    const directCircles = elementChildren.filter(child => child.tagName?.toLowerCase() === 'circle');
    if (directCircles.length !== allCircles.length || directCircles.length !== elementChildren.length) {
      return skip('mixed or nested marker geometry', {
        circleCount: allCircles.length,
        directCircleCount: directCircles.length,
        elementChildCount: elementChildren.length
      });
    }

    const transformedMarker = directCircles.find(circle => String(circle.getAttribute('transform') || '').trim());
    if (transformedMarker) {
      return skip('transformed markers', {
        renderMode: layer.getAttribute('data-render-mode') || null
      });
    }

    if (directCircles.some(circle => circle.hasAttribute('class'))) {
      return skip('class-styled markers');
    }

    if (directCircles.some(circle => hasNonOpaqueMarkerAlpha(circle))) {
      return skip('non-opaque markers');
    }

    if (hasVisibleMarkerStroke(layer) || directCircles.some(circle => hasVisibleMarkerStroke(circle))) {
      return skip('stroked markers');
    }

    if (directCircles.some(circle => hasComplexMarkerFill(circle))) {
      return skip('complex marker fills');
    }

    if (directCircles.some(circle => hasMarkerEffects(circle))) {
      return skip('effect-bearing markers');
    }

    const ownerDoc = svgNode.ownerDocument || doc;
    if (!ownerDoc) {
      return skip('no owner document');
    }

    const NS = 'http://www.w3.org/2000/svg';
    const orderedGroups = [];
    let activeGroup = null;

    for (const circle of directCircles) {
      const descriptor = getCircleGroupDescriptor(circle);
      const cx = Number.parseFloat(circle.getAttribute('cx') || '0');
      const cy = Number.parseFloat(circle.getAttribute('cy') || '0');
      if (!descriptor
        || !Number.isFinite(descriptor.radius)
        || descriptor.radius <= 0
        || !Number.isFinite(cx)
        || !Number.isFinite(cy)) {
        return skip('invalid circle geometry');
      }

      if (!activeGroup || activeGroup.key !== descriptor.key) {
        activeGroup = {
          key: descriptor.key,
          radius: descriptor.radius,
          attributes: descriptor.attributes,
          points: []
        };
        orderedGroups.push(activeGroup);
      }
      activeGroup.points.push({ cx, cy });
    }

    const optimizedPaths = orderedGroups.map(group => {
      const path = ownerDoc.createElementNS(NS, 'path');
      path.setAttribute('d', group.points
        .map(point => circleToPathData(point.cx, point.cy, group.radius))
        .join(''));
      copyCirclePresentationAttributes(group.attributes, path);
      return path;
    });

    const originalLength = directCircles.reduce(
      (total, circle) => total + estimateSerializedNodeLength(circle),
      0
    );
    const optimizedLength = optimizedPaths.reduce(
      (total, path) => total + estimateSerializedNodeLength(path),
      0
    );
    if (originalLength > 0 && optimizedLength >= originalLength) {
      return skip('no size reduction', { originalLength, optimizedLength });
    }

    while (layer.firstChild) {
      layer.removeChild(layer.firstChild);
    }
    optimizedPaths.forEach(path => layer.appendChild(path));
    layer.setAttribute('data-optimized', 'true');

    stats.optimizedCount = optimizedPaths.length;
    stats.groupsCreated = optimizedPaths.length;
    stats.optimized = true;
    if (originalLength > 0) {
      stats.estimatedSavingsPercent = Math.max(
        0,
        Math.round((1 - (optimizedLength / originalLength)) * 100)
      );
    }

    debugLog('optimizeScatterPoints complete', {
      contextLabel,
      originalCount: stats.originalCount,
      pathElements: stats.optimizedCount,
      groupsCreated: stats.groupsCreated,
      estimatedSavingsPercent: stats.estimatedSavingsPercent,
      orderPreserved: stats.orderPreserved
    });

    return stats;
  }

  function applyStyleString(target, styleString) {
    if (!styleString || typeof styleString !== 'string') {
      return;
    }
    styleString.split(';').forEach(chunk => {
      const idx = chunk.indexOf(':');
      if (idx <= 0) return;
      const key = chunk.slice(0, idx).trim().toLowerCase();
      const value = chunk.slice(idx + 1).trim();
      if (!key) return;
      target[key] = value;
    });
  }

  function tokenizePathData(d) {
    const tokens = [];
    if (!d || typeof d !== 'string') {
      return tokens;
    }
    const regex = /([a-zA-Z])|([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)/g;
    let match;
    while ((match = regex.exec(d)) !== null) {
      if (match[1]) {
        tokens.push({ type: 'command', value: match[1] });
      } else if (match[2]) {
        tokens.push({ type: 'number', value: Number.parseFloat(match[2]) });
      }
    }
    return tokens;
  }

  function parsePathData(d) {
    const tokens = tokenizePathData(d);
    const commands = [];
    let index = 0;
    let current = null;
    const isCommandToken = token => token?.type === 'command';
    const readNumber = () => {
      if (index >= tokens.length) return null;
      const token = tokens[index];
      if (token.type === 'command') {
        return null;
      }
      index++;
      return token.value;
    };
    while (index < tokens.length) {
      if (isCommandToken(tokens[index])) {
        current = tokens[index++].value;
      }
      if (!current) {
        index++;
        continue;
      }
      const absolute = current === current.toUpperCase();
      const cmd = current.toUpperCase();
      switch (cmd) {
        case 'M': {
          const x = readNumber();
          const y = readNumber();
          if (x === null || y === null) {
            return commands;
          }
          commands.push({ cmd: absolute ? 'M' : 'm', x, y });
          current = absolute ? 'L' : 'l';
          while (index < tokens.length && !isCommandToken(tokens[index])) {
            const lx = readNumber();
            const ly = readNumber();
            if (lx === null || ly === null) break;
            commands.push({ cmd: absolute ? 'L' : 'l', x: lx, y: ly });
          }
          break;
        }
        case 'L':
        case 'T': {
          while (index < tokens.length) {
            const x = readNumber();
            const y = readNumber();
            if (x === null || y === null) break;
            commands.push({ cmd: absolute ? cmd : cmd.toLowerCase(), x, y });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'H':
        case 'V': {
          while (index < tokens.length) {
            const value = readNumber();
            if (value === null) break;
            commands.push({ cmd: absolute ? cmd : cmd.toLowerCase(), value });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'C': {
          while (index < tokens.length) {
            const x1 = readNumber();
            const y1 = readNumber();
            const x2 = readNumber();
            const y2 = readNumber();
            const x = readNumber();
            const y = readNumber();
            if ([x1, y1, x2, y2, x, y].some(v => v === null)) break;
            commands.push({ cmd: absolute ? 'C' : 'c', x1, y1, x2, y2, x, y });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'S': {
          while (index < tokens.length) {
            const x2 = readNumber();
            const y2 = readNumber();
            const x = readNumber();
            const y = readNumber();
            if ([x2, y2, x, y].some(v => v === null)) break;
            commands.push({ cmd: absolute ? 'S' : 's', x2, y2, x, y });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'Q': {
          while (index < tokens.length) {
            const x1 = readNumber();
            const y1 = readNumber();
            const x = readNumber();
            const y = readNumber();
            if ([x1, y1, x, y].some(v => v === null)) break;
            commands.push({ cmd: absolute ? 'Q' : 'q', x1, y1, x, y });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'A': {
          while (index < tokens.length) {
            const rx = readNumber();
            const ry = readNumber();
            const angle = readNumber();
            const largeArc = readNumber();
            const sweep = readNumber();
            const x = readNumber();
            const y = readNumber();
            if ([rx, ry, angle, largeArc, sweep, x, y].some(v => v === null)) break;
            commands.push({ cmd: absolute ? 'A' : 'a', rx, ry, angle, largeArc: largeArc ? 1 : 0, sweep: sweep ? 1 : 0, x, y });
            if (isCommandToken(tokens[index])) break;
          }
          break;
        }
        case 'Z':
          commands.push({ cmd: absolute ? 'Z' : 'z' });
          break;
        default:
          break;
      }
    }
    return commands;
  }

  function distanceBetween(p0, p1) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function approximateCubic(p0, p1, p2, p3) {
    const total = distanceBetween(p0, p1) + distanceBetween(p1, p2) + distanceBetween(p2, p3);
    const segments = Math.max(4, Math.ceil(total / 8));
    const points = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const x = mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x;
      const y = mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y;
      points.push({ x, y });
    }
    return points;
  }

  function approximateQuadratic(p0, p1, p2) {
    const total = distanceBetween(p0, p1) + distanceBetween(p1, p2);
    const segments = Math.max(3, Math.ceil(total / 8));
    const points = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const mt = 1 - t;
      const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
      const y = mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y;
      points.push({ x, y });
    }
    return points;
  }

  function angleBetween(uX, uY, vX, vY) {
    const dot = uX * vX + uY * vY;
    const mag = Math.sqrt((uX * uX + uY * uY) * (vX * vX + vY * vY));
    if (mag === 0) return 0;
    let cos = dot / mag;
    cos = Math.min(1, Math.max(-1, cos));
    const sign = uX * vY - uY * vX < 0 ? -1 : 1;
    return Math.acos(cos) * sign;
  }

  function approximateArc(p0, rx, ry, angle, largeArc, sweep, p1) {
    if (rx === 0 || ry === 0) {
      return [p0, p1];
    }
    const rad = angle * DEG_TO_RAD;
    const cosAngle = Math.cos(rad);
    const sinAngle = Math.sin(rad);
    const dx2 = (p0.x - p1.x) / 2;
    const dy2 = (p0.y - p1.y) / 2;
    const x1p = cosAngle * dx2 + sinAngle * dy2;
    const y1p = -sinAngle * dx2 + cosAngle * dy2;
    let rxSq = rx * rx;
    let rySq = ry * ry;
    let lambda = (x1p * x1p) / rxSq + (y1p * y1p) / rySq;
    if (lambda > 1) {
      const scale = Math.sqrt(lambda);
      rx *= scale;
      ry *= scale;
      rxSq = rx * rx;
      rySq = ry * ry;
    }
    const sign = largeArc === sweep ? -1 : 1;
    const numerator = rxSq * rySq - rxSq * y1p * y1p - rySq * x1p * x1p;
    const denom = rxSq * y1p * y1p + rySq * x1p * x1p;
    const factor = denom === 0 ? 0 : sign * Math.sqrt(Math.max(0, numerator / denom));
    const cxp = factor * (rx * y1p) / ry;
    const cyp = factor * -(ry * x1p) / rx;
    const cx = cosAngle * cxp - sinAngle * cyp + (p0.x + p1.x) / 2;
    const cy = sinAngle * cxp + cosAngle * cyp + (p0.y + p1.y) / 2;
    const ux = (x1p - cxp) / rx;
    const uy = (y1p - cyp) / ry;
    const vx = (-x1p - cxp) / rx;
    const vy = (-y1p - cyp) / ry;
    let startAngle = angleBetween(1, 0, ux, uy);
    let deltaAngle = angleBetween(ux, uy, vx, vy);
    if (!sweep && deltaAngle > 0) {
      deltaAngle -= Math.PI * 2;
    } else if (sweep && deltaAngle < 0) {
      deltaAngle += Math.PI * 2;
    }
    const segments = Math.max(1, Math.ceil(Math.abs(deltaAngle) / (Math.PI / 2)));
    const step = deltaAngle / segments;
    const points = [p0];
    for (let i = 1; i <= segments; i++) {
      const theta = startAngle + step * i;
      const cosTheta = Math.cos(theta);
      const sinTheta = Math.sin(theta);
      const x = cosAngle * rx * cosTheta - sinAngle * ry * sinTheta + cx;
      const y = sinAngle * rx * cosTheta + cosAngle * ry * sinTheta + cy;
      points.push({ x, y });
    }
    return points;
  }

  function flattenPath(commands) {
    const subpaths = [];
    let currentPoint = { x: 0, y: 0 };
    let startPoint = { x: 0, y: 0 };
    let prevCubicControl = null;
    let prevQuadraticControl = null;
    let currentSubpath = null;

    const ensureSubpath = () => {
      if (!currentSubpath) {
        currentSubpath = { points: [], closed: false };
        subpaths.push(currentSubpath);
      }
      return currentSubpath;
    };

    const addPoint = point => {
      const subpath = ensureSubpath();
      const last = subpath.points[subpath.points.length - 1];
      if (!last || last.x !== point.x || last.y !== point.y) {
        subpath.points.push({ x: point.x, y: point.y });
      }
    };

    const closeSubpath = () => {
      if (currentSubpath) {
        currentSubpath.closed = true;
        if (currentSubpath.points.length && (currentSubpath.points[0].x !== currentPoint.x || currentSubpath.points[0].y !== currentPoint.y)) {
          currentSubpath.points.push({ x: currentSubpath.points[0].x, y: currentSubpath.points[0].y });
        }
      }
    };

    for (let i = 0; i < commands.length; i++) {
      const command = commands[i];
      const code = command.cmd;
      const absolute = code === code.toUpperCase();
      switch (code) {
        case 'M':
        case 'm': {
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          currentPoint = { x, y };
          startPoint = { x, y };
          currentSubpath = { points: [{ x, y }], closed: false };
          subpaths.push(currentSubpath);
          prevCubicControl = null;
          prevQuadraticControl = null;
          break;
        }
        case 'L':
        case 'l': {
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          currentPoint = { x, y };
          addPoint(currentPoint);
          prevCubicControl = null;
          prevQuadraticControl = null;
          break;
        }
        case 'H':
        case 'h': {
          const x = absolute ? command.value : currentPoint.x + command.value;
          currentPoint = { x, y: currentPoint.y };
          addPoint(currentPoint);
          prevCubicControl = null;
          prevQuadraticControl = null;
          break;
        }
        case 'V':
        case 'v': {
          const y = absolute ? command.value : currentPoint.y + command.value;
          currentPoint = { x: currentPoint.x, y };
          addPoint(currentPoint);
          prevCubicControl = null;
          prevQuadraticControl = null;
          break;
        }
        case 'C':
        case 'c': {
          const x1 = absolute ? command.x1 : currentPoint.x + command.x1;
          const y1 = absolute ? command.y1 : currentPoint.y + command.y1;
          const x2 = absolute ? command.x2 : currentPoint.x + command.x2;
          const y2 = absolute ? command.y2 : currentPoint.y + command.y2;
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          const points = approximateCubic(currentPoint, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y });
          for (let p = 1; p < points.length; p++) {
            addPoint(points[p]);
          }
          currentPoint = { x, y };
          prevCubicControl = { x: x2, y: y2 };
          prevQuadraticControl = null;
          break;
        }
        case 'S':
        case 's': {
          const reflected = prevCubicControl
            ? { x: 2 * currentPoint.x - prevCubicControl.x, y: 2 * currentPoint.y - prevCubicControl.y }
            : { x: currentPoint.x, y: currentPoint.y };
          const x2 = absolute ? command.x2 : currentPoint.x + command.x2;
          const y2 = absolute ? command.y2 : currentPoint.y + command.y2;
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          const points = approximateCubic(currentPoint, reflected, { x: x2, y: y2 }, { x, y });
          for (let p = 1; p < points.length; p++) {
            addPoint(points[p]);
          }
          currentPoint = { x, y };
          prevCubicControl = { x: x2, y: y2 };
          prevQuadraticControl = null;
          break;
        }
        case 'Q':
        case 'q': {
          const x1 = absolute ? command.x1 : currentPoint.x + command.x1;
          const y1 = absolute ? command.y1 : currentPoint.y + command.y1;
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          const points = approximateQuadratic(currentPoint, { x: x1, y: y1 }, { x, y });
          for (let p = 1; p < points.length; p++) {
            addPoint(points[p]);
          }
          currentPoint = { x, y };
          prevQuadraticControl = { x: x1, y: y1 };
          prevCubicControl = null;
          break;
        }
        case 'T':
        case 't': {
          const control = prevQuadraticControl
            ? { x: 2 * currentPoint.x - prevQuadraticControl.x, y: 2 * currentPoint.y - prevQuadraticControl.y }
            : { x: currentPoint.x, y: currentPoint.y };
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          const points = approximateQuadratic(currentPoint, control, { x, y });
          for (let p = 1; p < points.length; p++) {
            addPoint(points[p]);
          }
          currentPoint = { x, y };
          prevQuadraticControl = control;
          prevCubicControl = null;
          break;
        }
        case 'A':
        case 'a': {
          const rx = command.rx;
          const ry = command.ry;
          const angle = command.angle;
          const largeArc = command.largeArc;
          const sweep = command.sweep;
          const x = absolute ? command.x : currentPoint.x + command.x;
          const y = absolute ? command.y : currentPoint.y + command.y;
          const points = approximateArc(currentPoint, rx, ry, angle, largeArc, sweep, { x, y });
          for (let p = 1; p < points.length; p++) {
            addPoint(points[p]);
          }
          currentPoint = { x, y };
          prevCubicControl = null;
          prevQuadraticControl = null;
          break;
        }
        case 'Z':
        case 'z': {
          closeSubpath();
          currentPoint = { x: startPoint.x, y: startPoint.y };
          prevCubicControl = null;
          prevQuadraticControl = null;
          currentSubpath = null;
          break;
        }
        default:
          break;
      }
    }
    return subpaths.filter(sp => sp && sp.points.length >= 2);
  }

  function parsePointsAttribute(value) {
    if (!value || typeof value !== 'string') {
      return [];
    }
    const parts = value.trim().split(/[\s,]+/g);
    const points = [];
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const x = Number.parseFloat(parts[i]);
      const y = Number.parseFloat(parts[i + 1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        points.push({ x, y });
      }
    }
    return points;
  }

  function transformSubpaths(subpaths, matrix) {
    if (!matrix || matrix === IDENTITY_MATRIX) {
      return subpaths;
    }
    return subpaths.map(subpath => ({
      closed: subpath.closed,
      points: subpath.points.map(pt => applyMatrixToPoint(matrix, pt.x, pt.y))
    }));
  }



  function resolveClipPathReference(value) {
    if (!value || typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed === 'none') {
      return null;
    }
    const match = trimmed.match(/^url\((['"]?)#([^'"\)]+)\1\)$/);
    if (!match) {
      return null;
    }
    return match[2] ? match[2].trim() : null;
  }

  function computeScaleFromMatrix(matrix) {
    if (!matrix) return 1;
    const sx = Math.sqrt(matrix[0] * matrix[0] + matrix[1] * matrix[1]);
    const sy = Math.sqrt(matrix[2] * matrix[2] + matrix[3] * matrix[3]);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
      return 1;
    }
    if (sx === 0 && sy === 0) return 1;
    if (sx === 0) return sy;
    if (sy === 0) return sx;
    return (sx + sy) / 2;
  }

  function transformStrokeWidth(matrix, width) {
    if (!matrix || matrix === IDENTITY_MATRIX) {
      return width;
    }
    const scale = computeScaleFromMatrix(matrix);
    return width * scale;
  }

  function parseViewBox(value) {
    if (!value || typeof value !== 'string') {
      return null;
    }
    const parts = value.trim().split(/[\s,]+/g);
    if (parts.length !== 4) {
      return null;
    }
    const numbers = parts.map(part => Number.parseFloat(part));
    if (numbers.some(num => !Number.isFinite(num))) {
      return null;
    }
    return { minX: numbers[0], minY: numbers[1], width: numbers[2], height: numbers[3] };
  }

  function resolveExportViewBoxPadding() {
    const candidate = Shared?.exporter?.EXPORT_VIEWBOX_PADDING;
    const numeric = Number(candidate);
    if (Number.isFinite(numeric)) {
      return Math.max(0, numeric);
    }
    return DEFAULT_EXPORT_VIEWBOX_PADDING;
  }

  function shouldExpandExportViewBox(svgEl) {
    if (!svgEl) return false;
    if (Shared?.exporter?.EXPORT_VIEWBOX_ENABLED === false) return false;
    const attr = svgEl.getAttribute?.('data-export-viewbox');
    if (typeof attr === 'string' && attr.trim().toLowerCase() === 'off') return false;
    return true;
  }

  function resolveExportBBoxTarget(svgEl) {
    if (!svgEl) return svgEl;
    const exportGroup = typeof svgEl.querySelector === 'function' ? svgEl.querySelector('#export-group') : null;
    if (exportGroup && typeof exportGroup.getBBox === 'function') {
      return exportGroup;
    }
    const children = Array.from(svgEl.children || []);
    const nonMeta = children.filter(n => !/^(defs|title|desc)$/i.test(n.tagName || ''));
    if (nonMeta.length === 1 && nonMeta[0].tagName && nonMeta[0].tagName.toLowerCase() === 'g' && typeof nonMeta[0].getBBox === 'function') {
      return nonMeta[0];
    }
    return svgEl;
  }

  function resolveCurrentViewBox(svgEl) {
    if (!svgEl) return null;
    const base = svgEl.viewBox?.baseVal;
    if (base && Number.isFinite(base.width) && base.width > 0 && Number.isFinite(base.height) && base.height > 0) {
      return { minX: Number.isFinite(base.x) ? base.x : 0, minY: Number.isFinite(base.y) ? base.y : 0, width: base.width, height: base.height };
    }
    const parsed = parseViewBox(svgEl.getAttribute?.('viewBox'));
    if (parsed && Number.isFinite(parsed.width) && parsed.width > 0 && Number.isFinite(parsed.height) && parsed.height > 0) {
      return { minX: parsed.minX, minY: parsed.minY, width: parsed.width, height: parsed.height };
    }
    const fallbackWidth = parseDimension(svgEl.getAttribute?.('width')) || svgEl.clientWidth;
    const fallbackHeight = parseDimension(svgEl.getAttribute?.('height')) || svgEl.clientHeight;
    if (Number.isFinite(fallbackWidth) && fallbackWidth > 0 && Number.isFinite(fallbackHeight) && fallbackHeight > 0) {
      return { minX: 0, minY: 0, width: fallbackWidth, height: fallbackHeight };
    }
    return null;
  }

  function expandViewBoxFromBounds(bounds, current, padding = 0) {
    if (!bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y) || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) {
      return null;
    }
    const pad = Number.isFinite(padding) ? Math.max(0, padding) : 0;
    const bboxMinX = bounds.x - pad;
    const bboxMinY = bounds.y - pad;
    const bboxMaxX = bounds.x + bounds.width + pad;
    const bboxMaxY = bounds.y + bounds.height + pad;
    let minX = bboxMinX;
    let minY = bboxMinY;
    let maxX = bboxMaxX;
    let maxY = bboxMaxY;
    if (current) {
      minX = Math.min(current.minX, bboxMinX);
      minY = Math.min(current.minY, bboxMinY);
      maxX = Math.max(current.minX + current.width, bboxMaxX);
      maxY = Math.max(current.minY + current.height, bboxMaxY);
    }
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    if (current) {
      const unchanged = Math.abs(minX - current.minX) <= EXPORT_VIEWBOX_EPSILON
        && Math.abs(minY - current.minY) <= EXPORT_VIEWBOX_EPSILON
        && Math.abs(width - current.width) <= EXPORT_VIEWBOX_EPSILON
        && Math.abs(height - current.height) <= EXPORT_VIEWBOX_EPSILON;
      if (unchanged) {
        return null;
      }
    }
    return { minX, minY, width, height, padding: pad, current };
  }

  function computeExportViewBox(svgEl, options = {}) {
    if (!svgEl) {
      return null;
    }
    const bboxTarget = options.bboxTarget && typeof options.bboxTarget.getBBox === 'function'
      ? options.bboxTarget
      : svgEl;
    const padding = Number.isFinite(options.padding) ? Math.max(0, options.padding) : 0;
    let bbox = null;
    try {
      if (typeof bboxTarget.getBBox === 'function') {
        bbox = bboxTarget.getBBox();
      }
    } catch (err) {
      debugLog('computeExportViewBox getBBox error', { contextLabel: options.contextLabel, error: err?.message });
    }
    if ((!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)) && bboxTarget !== svgEl && typeof svgEl.getBBox === 'function') {
      try {
        bbox = svgEl.getBBox();
      } catch (err) {
        debugLog('computeExportViewBox fallback getBBox error', { contextLabel: options.contextLabel, error: err?.message });
      }
    }
    if (!bbox || !Number.isFinite(bbox.x) || !Number.isFinite(bbox.y) || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)) {
      return null;
    }
    const current = resolveCurrentViewBox(svgEl);
    return expandViewBoxFromBounds({ x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height }, current, padding);
  }

  function computeExportViewBoxFromScreen(svgEl, options = {}) {
    if (!svgEl || typeof svgEl.getScreenCTM !== 'function') {
      return null;
    }
    const target = options.bboxTarget || resolveExportBBoxTarget(svgEl);
    if (!target || typeof target.getBoundingClientRect !== 'function') {
      return null;
    }
    const rect = target.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    let inv = null;
    try {
      const ctm = svgEl.getScreenCTM();
      inv = ctm && typeof ctm.inverse === 'function' ? ctm.inverse() : null;
    } catch (err) {
      debugLog('computeExportViewBoxFromScreen inverse error', { contextLabel: options.contextLabel, error: err?.message });
    }
    if (!inv) {
      return null;
    }
    const matrix = [inv.a, inv.b, inv.c, inv.d, inv.e, inv.f];
    const corners = [
      applyMatrixToPoint(matrix, rect.left, rect.top),
      applyMatrixToPoint(matrix, rect.right, rect.top),
      applyMatrixToPoint(matrix, rect.right, rect.bottom),
      applyMatrixToPoint(matrix, rect.left, rect.bottom)
    ];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    corners.forEach(pt => {
      if (!pt) return;
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    });
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return null;
    }
    const bounds = { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
    const current = resolveCurrentViewBox(svgEl);
    return expandViewBoxFromBounds(bounds, current, options.padding);
  }

  function measureExportViewBox(svgEl, options = {}) {
    if (!svgEl) return null;
    const padding = Number.isFinite(options.padding) ? Math.max(0, options.padding) : 0;
    const bboxTarget = options.bboxTarget || resolveExportBBoxTarget(svgEl);
    const payload = { ...options, padding, bboxTarget };
    if (svgEl.isConnected) {
      return computeExportViewBoxFromScreen(svgEl, payload) || computeExportViewBox(svgEl, payload);
    }
    const ownerDoc = svgEl.ownerDocument || doc;
    const body = ownerDoc?.body;
    if (!body || typeof body.appendChild !== 'function') {
      return computeExportViewBoxFromScreen(svgEl, payload) || computeExportViewBox(svgEl, payload);
    }
    const host = ownerDoc.createElement('div');
    const current = resolveCurrentViewBox(svgEl);
    const hostWidth = Number.isFinite(current?.width) && current.width > 0 ? Math.ceil(current.width) : 800;
    const hostHeight = Number.isFinite(current?.height) && current.height > 0 ? Math.ceil(current.height) : 400;
    host.style.cssText = `position:absolute;left:-10000px;top:-10000px;width:${hostWidth}px;height:${hostHeight}px;overflow:visible;visibility:hidden;pointer-events:none;`;
    let result = null;
    let prevOverflowAttr = null;
    let prevOverflowStyle = null;
    try {
      body.appendChild(host);
      host.appendChild(svgEl);
      prevOverflowAttr = svgEl.getAttribute?.('overflow');
      prevOverflowStyle = svgEl.style ? svgEl.style.overflow : null;
      if (svgEl.setAttribute) {
        svgEl.setAttribute('overflow', 'visible');
      }
      if (svgEl.style) {
        svgEl.style.overflow = 'visible';
      }
      result = computeExportViewBoxFromScreen(svgEl, payload) || computeExportViewBox(svgEl, payload);
    } catch (err) {
      debugLog('measureExportViewBox error', { contextLabel: options.contextLabel, error: err?.message });
    } finally {
      try {
        if (svgEl.setAttribute) {
          if (prevOverflowAttr == null) {
            svgEl.removeAttribute('overflow');
          } else {
            svgEl.setAttribute('overflow', prevOverflowAttr);
          }
        }
        if (svgEl.style) {
          if (prevOverflowStyle == null) {
            svgEl.style.removeProperty('overflow');
          } else {
            svgEl.style.overflow = prevOverflowStyle;
          }
        }
      } catch (err) {}
      try {
        if (svgEl.parentNode === host) {
          host.removeChild(svgEl);
        }
      } catch (err) {}
      try {
        if (host.parentNode === body) {
          body.removeChild(host);
        }
      } catch (err) {}
    }
    return result;
  }

  function computeViewBoxMatrix(svgElement, width, height, viewBox) {
    if (!viewBox || !width || !height) {
      return IDENTITY_MATRIX;
    }
    const preserve = (svgElement.getAttribute('preserveAspectRatio') || 'xMidYMid meet').trim();
    if (!preserve || preserve === 'none') {
      const sx = width / viewBox.width;
      const sy = height / viewBox.height;
      const tx = -viewBox.minX * sx;
      const ty = -viewBox.minY * sy;
      return [sx, 0, 0, sy, tx, ty];
    }
    const parts = preserve.split(/\s+/);
    const align = parts[0] || 'xMidYMid';
    const meetOrSlice = parts[1] || 'meet';
    const scaleX = width / viewBox.width;
    const scaleY = height / viewBox.height;
    let scale = meetOrSlice === 'slice' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
    if (!Number.isFinite(scale) || scale === 0) {
      scale = 1;
    }
    const viewWidth = viewBox.width * scale;
    const viewHeight = viewBox.height * scale;
    let tx = -viewBox.minX * scale;
    let ty = -viewBox.minY * scale;
    if (align.includes('xMid')) {
      tx += (width - viewWidth) / 2;
    } else if (align.includes('xMax')) {
      tx += width - viewWidth;
    }
    if (align.includes('YMid')) {
      ty += (height - viewHeight) / 2;
    } else if (align.includes('YMax')) {
      ty += height - viewHeight;
    }
    return [scale, 0, 0, scale, tx, ty];
  }

  function resolveSvgDimensions(svgElement, options) {
    let width = parseDimension(svgElement.getAttribute('width'));
    let height = parseDimension(svgElement.getAttribute('height'));
    const viewBox = parseViewBox(svgElement.getAttribute('viewBox'));
    if ((!width || !height) && viewBox) {
      width = width || viewBox.width;
      height = height || viewBox.height;
    }
    if (!width && options?.width) {
      width = parseDimension(options.width);
    }
    if (!height && options?.height) {
      height = parseDimension(options.height);
    }
    if (!width || !height) {
      return null;
    }
    return { width, height, viewBox };
  }

  function parseSvgDocument(xml) {
    if (!xml || typeof xml !== 'string') {
      return null;
    }
    if (typeof global.DOMParser !== 'function') {
      return null;
    }
    let svgDoc;
    try {
      const parser = new global.DOMParser();
      svgDoc = parser.parseFromString(xml, 'image/svg+xml');
    } catch (err) {
      warn('parseSvgDocument parse error', { message: err?.message });
      return null;
    }
    if (!svgDoc || !svgDoc.documentElement) {
      return null;
    }
    const errorNode = svgDoc.getElementsByTagName('parsererror')[0];
    if (errorNode) {
      warn('parseSvgDocument parser error node', { text: errorNode.textContent });
      return null;
    }
    const svgElement = svgDoc.documentElement;
    if (!svgElement || svgElement.tagName?.toLowerCase() !== 'svg') {
      return null;
    }
    return svgElement;
  }

  function normalizeSvgStringProjection(xml, options = {}) {
    if (!xml || typeof xml !== 'string') {
      return { xml: xml || '', width: NaN, height: NaN, projection: null };
    }
    const svgElement = parseSvgDocument(xml);
    if (!svgElement) {
      return { xml, width: NaN, height: NaN, projection: null };
    }
    const markedWidth = Number(svgElement.getAttribute('data-export-physical-width-px'));
    const markedHeight = Number(svgElement.getAttribute('data-export-physical-height-px'));
    if (markedWidth > 0 && markedHeight > 0) {
      return { xml, width: markedWidth, height: markedHeight, projection: null };
    }
    const projectionApi = Shared.exportProjection;
    if (typeof projectionApi?.resolve !== 'function' || typeof projectionApi?.applyToSvg !== 'function') {
      const dims = resolveSvgDimensions(svgElement, options) || {};
      return { xml, width: dims.width, height: dims.height, projection: null };
    }
    const requestedWidth = Number(options.width);
    const requestedHeight = Number(options.height);
    const ownerFrame = requestedWidth > 0 && requestedHeight > 0
      ? { width: requestedWidth, height: requestedHeight, authority: 'svg-string-options' }
      : options.ownerFrame;
    const projection = projectionApi.resolve(svgElement, {
      ...options,
      ownerFrame,
      contextLabel: options.contextLabel || 'svg-string-projection'
    });
    if (!projection) {
      const dims = resolveSvgDimensions(svgElement, options) || {};
      return { xml, width: dims.width, height: dims.height, projection: null };
    }
    const applied = projectionApi.applyToSvg(svgElement, projection, {
      viewBox: projectionApi.resolveViewBox?.(svgElement) || projection.logicalViewBox
    });
    if (!applied) {
      return { xml, width: projection.physical.width, height: projection.physical.height, projection };
    }
    const Serializer = global.XMLSerializer || (typeof XMLSerializer !== 'undefined' ? XMLSerializer : null);
    if (!Serializer) {
      return { xml, width: applied.physical.width, height: applied.physical.height, projection: applied };
    }
    const serialized = new Serializer().serializeToString(svgElement);
    return {
      xml: serialized,
      width: applied.physical.width,
      height: applied.physical.height,
      projection: applied
    };
  }

  function collectClipPaths(svgElement) {
    const clipMap = new Map();
    let unsupported = false;
    if (!svgElement || typeof svgElement.getElementsByTagName !== 'function') {
      return { map: clipMap, unsupported: false };
    }
    const nodes = svgElement.getElementsByTagName('clipPath');
    for (let i = 0; i < nodes.length; i++) {
      const clipPath = nodes[i];
      const id = clipPath.getAttribute('id');
      if (!id) {
        continue;
      }
      const units = (clipPath.getAttribute('clipPathUnits') || 'userSpaceOnUse').trim();
      if (units && units !== 'userSpaceOnUse') {
        unsupported = true;
        clipMap.set(id, { unsupported: true });
        continue;
      }
      const clipTransform = parseTransformAttribute(clipPath.getAttribute('transform'));
      const subpaths = [];
      let fillRule = null;
      let valid = true;
      for(let child = clipPath.firstElementChild; child; child = child.nextElementSibling){
        const tag = child.tagName.toLowerCase();
        let paths;
        if(tag === 'path'){
          paths = flattenPath(parsePathData(child.getAttribute('d') || ''));
        }else if(tag === 'rect'){
          const x = parseSvgNumber(child.getAttribute('x'), 0);
          const y = parseSvgNumber(child.getAttribute('y'), 0);
          const w = parseSvgNumber(child.getAttribute('width'), 0);
          const h = parseSvgNumber(child.getAttribute('height'), 0);
          let rx = Math.max(0, parseSvgNumber(child.getAttribute('rx'), 0));
          let ry = Math.max(0, parseSvgNumber(child.getAttribute('ry'), 0));
          if(rx && !ry) ry = rx;
          if(ry && !rx) rx = ry;
          rx = Math.min(rx, w / 2);
          ry = Math.min(ry, h / 2);
          if(!(w > 0 && h > 0)){ valid = false; break; }
          const d = rx && ry
            ? `M ${x+rx} ${y} H ${x+w-rx} A ${rx} ${ry} 0 0 1 ${x+w} ${y+ry} V ${y+h-ry} A ${rx} ${ry} 0 0 1 ${x+w-rx} ${y+h} H ${x+rx} A ${rx} ${ry} 0 0 1 ${x} ${y+h-ry} V ${y+ry} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`
            : `M ${x} ${y} H ${x+w} V ${y+h} H ${x} Z`;
          paths = flattenPath(parsePathData(d));
        }else{
          valid = false;
          break;
        }
        const rule = child.getAttribute('clip-rule') || clipPath.getAttribute('clip-rule') || 'nonzero';
        // A clip is the union of its children. Separate children can overlap;
        // keep their union semantics rather than applying an even-odd XOR.
        if(fillRule !== null){ valid = false; break; }
        fillRule = rule;
        const matrix = multiplyMatrices(clipTransform || IDENTITY_MATRIX, parseTransformAttribute(child.getAttribute('transform')) || IDENTITY_MATRIX);
        subpaths.push(...transformSubpaths(paths.map(path => ({ ...path, closed: true })), matrix));
      }
      if(!valid || !subpaths.length){
        unsupported = true;
        clipMap.set(id, { unsupported: true });
      }else{
        clipMap.set(id, { subpaths, fillRule });
      }
    }
    return { map: clipMap, unsupported };
  }

  function resolvePaintServerReference(value) {
    if (!value || typeof value !== 'string') return null;
    const match = value.match(/url\(\s*['"]?#([^'")]+)['"]?\s*\)/i);
    return match ? match[1] : null;
  }

  function parseGradientStopOffset(raw, fallback) {
    if (raw === null || raw === undefined) return fallback;
    const trimmed = String(raw).trim();
    if (!trimmed) return fallback;
    const isPercent = /%$/.test(trimmed);
    const num = Number.parseFloat(trimmed);
    if (!Number.isFinite(num)) return fallback;
    const value = isPercent ? num / 100 : num;
    if (!Number.isFinite(value)) return fallback;
    return Math.max(0, Math.min(1, value));
  }

  function collectLinearGradients(svgElement) {
    const gradients = new Map();
    if (!svgElement || typeof svgElement.getElementsByTagName !== 'function') {
      return gradients;
    }
    const nodes = svgElement.getElementsByTagName('linearGradient');
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const id = node.getAttribute('id');
      if (!id) continue;
      const stops = [];
      for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
        if (!child.tagName || child.tagName.toLowerCase() !== 'stop') continue;
        const style = {};
        applyStyleString(style, child.getAttribute('style'));
        const colorRaw = child.getAttribute('stop-color') || style['stop-color'];
        const parsedColor = parseCssColor(colorRaw);
        if (!parsedColor) continue;
        const stopOpacityRaw = child.getAttribute('stop-opacity') || style['stop-opacity'];
        const stopOpacity = parseOpacity(stopOpacityRaw, 1);
        const alpha = Math.max(0, Math.min(1, ((parsedColor.a ?? 255) / 255) * stopOpacity));
        const offsetRaw = child.getAttribute('offset');
        const offset = parseGradientStopOffset(offsetRaw, null);
        stops.push({
          offset,
          color: { r: parsedColor.r, g: parsedColor.g, b: parsedColor.b, alpha }
        });
      }
      gradients.set(id, {
        id,
        units: (node.getAttribute('gradientUnits') || 'objectBoundingBox').trim(),
        x1: node.getAttribute('x1'),
        y1: node.getAttribute('y1'),
        x2: node.getAttribute('x2'),
        y2: node.getAttribute('y2'),
        href: node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
        stops
      });
    }
    gradients.forEach(def => {
      if (!def.href || !def.href.startsWith('#')) return;
      const ref = gradients.get(def.href.slice(1));
      if (!ref) return;
      if (!def.x1 && ref.x1) def.x1 = ref.x1;
      if (!def.y1 && ref.y1) def.y1 = ref.y1;
      if (!def.x2 && ref.x2) def.x2 = ref.x2;
      if (!def.y2 && ref.y2) def.y2 = ref.y2;
      if ((!def.stops || !def.stops.length) && ref.stops?.length) {
        def.stops = ref.stops.slice();
      }
      if (!def.units) def.units = ref.units;
    });
    return gradients;
  }

  function normalizeGradientStops(stops) {
    if (!Array.isArray(stops) || !stops.length) return [];
    const filtered = stops
      .map((stop, index) => {
        const offset = Number.isFinite(stop.offset) ? stop.offset : (stops.length > 1 ? index / (stops.length - 1) : 0);
        return { offset, color: stop.color };
      })
      .filter(stop => stop?.color && Number.isFinite(stop.offset))
      .sort((a, b) => a.offset - b.offset);
    if (!filtered.length) return [];
    if (filtered[0].offset > 0) {
      filtered.unshift({ offset: 0, color: filtered[0].color });
    }
    if (filtered[filtered.length - 1].offset < 1) {
      filtered.push({ offset: 1, color: filtered[filtered.length - 1].color });
    }
    return filtered;
  }

  function resolveGradientCoord(raw, axis, units, bounds, dims) {
    const trimmed = raw != null ? String(raw).trim() : '';
    if (!trimmed) return null;
    const isPercent = /%$/.test(trimmed);
    const num = Number.parseFloat(trimmed);
    if (!Number.isFinite(num)) return null;
    if (units === 'userSpaceOnUse') {
      if (isPercent) {
        const basis = axis === 'x' ? dims.width : dims.height;
        return (num / 100) * basis;
      }
      return num;
    }
    if (!bounds) return null;
    const ratio = isPercent ? num / 100 : num;
    const span = axis === 'x' ? bounds.width : bounds.height;
    const origin = axis === 'x' ? bounds.minX : bounds.minY;
    return origin + ratio * span;
  }

  function resolveLinearGradient(def, bounds, dims) {
    if (!def || !bounds || !dims) return null;
    const units = def.units || 'objectBoundingBox';
    const x1 = resolveGradientCoord(def.x1 ?? '0%', 'x', units, bounds, dims);
    const y1 = resolveGradientCoord(def.y1 ?? '0%', 'y', units, bounds, dims);
    const x2 = resolveGradientCoord(def.x2 ?? '100%', 'x', units, bounds, dims);
    const y2 = resolveGradientCoord(def.y2 ?? '0%', 'y', units, bounds, dims);
    if (![x1, y1, x2, y2].every(Number.isFinite)) {
      return null;
    }
    const stops = normalizeGradientStops(def.stops || []);
    if (stops.length < 2) {
      return null;
    }
    return {
      type: 'linear-gradient',
      id: def.id,
      coords: { x1, y1, x2, y2 },
      stops
    };
  }

  function computeSubpathsBounds(subpaths) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const sub of subpaths || []) {
      const pts = sub.points || [];
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i];
        if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) continue;
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return null;
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY)
    };
  }

  function buildVectorSceneFromSvg(xml, options = {}) {
    const svgElement = parseSvgDocument(xml);
    if (!svgElement) {
      return null;
    }
    const dims = resolveSvgDimensions(svgElement, options);
    if (!dims) {
      warn('buildVectorSceneFromSvg missing dimensions');
      return null;
    }
    const rootMatrix = computeViewBoxMatrix(svgElement, dims.width, dims.height, dims.viewBox);
    const shapes = [];
    const visited = new Set();
    const clipRegistry = collectClipPaths(svgElement);
    const clipPaths = clipRegistry.map;
    let vectorUnsupported = clipRegistry.unsupported;
    let vectorUnsupportedReason = clipRegistry.unsupported ? 'unsupported-clip-path' : null;
    const gradientDefs = collectLinearGradients(svgElement);

    const resolveClip = (value, matrix) => {
      const ref = resolveClipPathReference(value);
      const def = ref && clipPaths.get(ref);
      if(!def || def.unsupported){
        vectorUnsupported = true;
        return null;
      }
      return { subpaths: transformSubpaths(def.subpaths, matrix), fillRule: def.fillRule };
    };

    const traverse = (node, matrix, style, inheritedClips = []) => {
      if (!node || node.nodeType !== 1) {
        return;
      }
      const tag = node.tagName?.toLowerCase();
      if (!tag) return;
      if (tag === 'defs' || tag === 'clipPath' || tag === 'mask' || tag === 'pattern' || tag === 'metadata' || tag === 'title' || tag === 'desc' || tag === 'script' || tag === 'style') {
        return;
      }
      const nextStyle = deriveElementStyle(node, style);
      if (!nextStyle) {
        return;
      }
      if (nextStyle.display === 'none' || nextStyle.visibility === 'hidden' || nextStyle.opacity <= 0) {
        return;
      }
      const transformAttr = node.getAttribute('transform');
      const combinedMatrix = transformAttr ? multiplyMatrices(matrix, parseTransformAttribute(transformAttr)) : matrix;
      const localClip = node.getAttribute('clip-path') || node.style?.clipPath;
      const clip = localClip && localClip !== 'none' ? resolveClip(localClip, combinedMatrix) : null;
      const clips = clip ? inheritedClips.concat(clip) : inheritedClips;


      if (tag === 'g' || tag === 'svg' || tag === 'symbol' || tag === 'a') {
        for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
          traverse(child, combinedMatrix, nextStyle, clips);
        }
        return;
      }

      if (tag === 'use') {
        const href = node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (href && href.startsWith('#')) {
          const id = href.slice(1);
          const referenced = svgElement.getElementById(id);
          if (referenced && !visited.has(referenced)) {
            visited.add(referenced);
            const tx = parseSvgNumber(node.getAttribute('x'), 0);
            const ty = parseSvgNumber(node.getAttribute('y'), 0);
            const useMatrix = tx || ty ? multiplyMatrices(combinedMatrix, [1, 0, 0, 1, tx, ty]) : combinedMatrix;
            traverse(referenced, useMatrix, nextStyle, clips);
            visited.delete(referenced);
          }
        }
        return;
      }

      const pushPathShape = subpaths => {
        if (!subpaths || !subpaths.length) return;
        const transformed = transformSubpaths(subpaths, combinedMatrix);
        if (!transformed.length) {
          return;
        }
        const bounds = computeSubpathsBounds(transformed);
        let fill = nextStyle.fill;
        const paintRef = resolvePaintServerReference(fill);
        if (paintRef && gradientDefs.size && bounds) {
          const grad = gradientDefs.get(paintRef);
          const resolved = resolveLinearGradient(grad, bounds, dims);
          if (resolved) {
            fill = resolved;
          }
        }
        const scale = computeScaleFromMatrix(combinedMatrix);
        const nonScalingStroke = String(nextStyle.vectorEffect || '').trim().toLowerCase() === 'non-scaling-stroke';
        const strokeScale = nonScalingStroke ? 1 : scale;
        const strokeWidth = nonScalingStroke
          ? (nextStyle.strokeWidth || 0)
          : transformStrokeWidth(combinedMatrix, nextStyle.strokeWidth || 0);
        const dashArray = nextStyle.strokeDasharray ? nextStyle.strokeDasharray.map(value => value * strokeScale) : null;
        const dashOffset = nextStyle.strokeDashoffset ? nextStyle.strokeDashoffset * strokeScale : 0;
        shapes.push({
          type: 'path',
          clips,
          subpaths: transformed,
          fill,
          fillOpacity: nextStyle.fillOpacity,
          stroke: nextStyle.stroke,
          strokeOpacity: nextStyle.strokeOpacity,
          strokeWidth,
          strokeLinecap: nextStyle.strokeLinecap,
          strokeLinejoin: nextStyle.strokeLinejoin,
          strokeMiterlimit: nextStyle.strokeMiterlimit,
          strokeDasharray: dashArray,
          strokeDashoffset: dashOffset,
          fillRule: nextStyle.fillRule || 'nonzero',
          opacity: nextStyle.opacity,
          color: nextStyle.color,
          bounds
        });
      };

      switch (tag) {
        case 'path': {
          const d = node.getAttribute('d');
          if (!d) return;
          const commands = parsePathData(d);
          const subpaths = flattenPath(commands);
          pushPathShape(subpaths);
          break;
        }
        case 'rect': {
          const x = parseSvgNumber(node.getAttribute('x'), 0);
          const y = parseSvgNumber(node.getAttribute('y'), 0);
          const width = parseSvgNumber(node.getAttribute('width'), 0);
          const height = parseSvgNumber(node.getAttribute('height'), 0);
          if (!width || !height) return;
          let rx = parseSvgNumber(node.getAttribute('rx'), 0) || 0;
          let ry = parseSvgNumber(node.getAttribute('ry'), 0) || 0;
          if (rx && !ry) ry = rx;
          if (ry && !rx) rx = ry;
          rx = Math.min(rx, width / 2);
          ry = Math.min(ry, height / 2);
          if (rx <= 0 && ry <= 0) {
            const subpaths = [{
              closed: true,
              points: [
                { x, y },
                { x: x + width, y },
                { x: x + width, y: y + height },
                { x, y: y + height },
                { x, y }
              ]
            }];
            pushPathShape(subpaths);
          } else {
            const subpaths = flattenPath([
              { cmd: 'M', x: x + rx, y },
              { cmd: 'L', x: x + width - rx, y },
              { cmd: 'A', rx, ry, angle: 0, largeArc: 0, sweep: 1, x: x + width, y: y + ry },
              { cmd: 'L', x: x + width, y: y + height - ry },
              { cmd: 'A', rx, ry, angle: 0, largeArc: 0, sweep: 1, x: x + width - rx, y: y + height },
              { cmd: 'L', x: x + rx, y: y + height },
              { cmd: 'A', rx, ry, angle: 0, largeArc: 0, sweep: 1, x, y: y + height - ry },
              { cmd: 'L', x, y: y + ry },
              { cmd: 'A', rx, ry, angle: 0, largeArc: 0, sweep: 1, x: x + rx, y },
              { cmd: 'Z' }
            ]);
            pushPathShape(subpaths);
          }
          break;
        }
        case 'circle':
        case 'ellipse': {
          const cx = parseSvgNumber(node.getAttribute('cx'), 0);
          const cy = parseSvgNumber(node.getAttribute('cy'), 0);
          const rx = tag === 'ellipse' ? parseSvgNumber(node.getAttribute('rx'), 0) : parseSvgNumber(node.getAttribute('r'), 0);
          const ry = tag === 'ellipse' ? parseSvgNumber(node.getAttribute('ry'), 0) : parseSvgNumber(node.getAttribute('r'), 0);
          if (!rx || !ry) return;
          const steps = 16;
          const points = [];
          for (let i = 0; i <= steps; i++) {
            const angle = (2 * Math.PI * i) / steps;
            points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
          }
          const subpaths = [{ closed: true, points }];
          pushPathShape(subpaths);
          break;
        }
        case 'line': {
          const x1 = parseSvgNumber(node.getAttribute('x1'), 0);
          const y1 = parseSvgNumber(node.getAttribute('y1'), 0);
          const x2 = parseSvgNumber(node.getAttribute('x2'), 0);
          const y2 = parseSvgNumber(node.getAttribute('y2'), 0);
          const subpaths = [{ closed: false, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] }];
          pushPathShape(subpaths);
          break;
        }
        case 'polyline':
        case 'polygon': {
          const pts = parsePointsAttribute(node.getAttribute('points'));
          if (pts.length < 2) return;
          if (tag === 'polygon' && (pts[0].x !== pts[pts.length - 1].x || pts[0].y !== pts[pts.length - 1].y)) {
            pts.push({ x: pts[0].x, y: pts[0].y });
          }
          const subpaths = [{ closed: tag === 'polygon', points: pts }];
          pushPathShape(subpaths);
          break;
        }
        case 'text': {
          const positionedLineCount = Array.from(node.children || []).filter(child =>
            child.tagName?.toLowerCase() === 'tspan' && child.hasAttribute('x') && child.hasAttribute('y')
          ).length;
          if (positionedLineCount > 1) {
            // The vector text adapter models one baseline per <text> node. Keep
            // explicit line positions, rich spans, and anchors exact by sending
            // this SVG through the existing raster-backed PDF/EMF path.
            vectorUnsupported = true;
            vectorUnsupportedReason = 'positioned-multiline-text';
            return;
          }
          const hasRichTextRuns = Array.from(node.querySelectorAll?.('tspan') || []).some(span => {
            if (readInlinePresentationValue(span, 'font-size') != null
              || readInlinePresentationValue(span, 'baseline-shift') != null
              || readInlinePresentationValue(span, 'dominant-baseline') != null
              || readInlinePresentationValue(span, 'font-weight') != null
              || readInlinePresentationValue(span, 'font-style') != null
              || readInlinePresentationValue(span, 'font-family') != null
              || readInlinePresentationValue(span, 'fill') != null
              || readInlinePresentationValue(span, 'opacity') != null
              || readInlinePresentationValue(span, 'fill-opacity') != null) {
              return true;
            }
            const dyRaw = readInlinePresentationValue(span, 'dy');
            if (dyRaw == null) return false;
            const parts = String(dyRaw).trim().split(/[\s,]+/).filter(Boolean);
            return parts.some(part => {
              const parsed = parsePresentationLength(part, span, 'dy');
              return parsed === null || Math.abs(parsed) > 1e-6;
            });
          });
          if (hasRichTextRuns) {
            // Raised exponent runs, mixed styling, and line offsets cannot be
            // represented by the single-run vector text adapter.
            vectorUnsupported = true;
            vectorUnsupportedReason = 'rich-text-runs';
            return;
          }
          const raw = node.textContent;
          if (!raw) return;
          const text = raw.replace(/\s+/g, ' ').trim();
          if (!text) return;
          const fontSize = Number.isFinite(nextStyle.fontSize) ? nextStyle.fontSize : 12;
          const dx = parseSvgLength(node.getAttribute('dx'), fontSize, 0);
          const dy = parseSvgLength(node.getAttribute('dy'), fontSize, 0);
          const x = parseSvgNumber(node.getAttribute('x'), 0) + dx;
          const y = parseSvgNumber(node.getAttribute('y'), 0) + dy;
          const font = buildFontString(nextStyle);
          const width = measureTextWidth(text, font) || fontSize * text.length * 0.6;
          let anchorOffset = 0;
          if (nextStyle.textAnchor === 'middle') anchorOffset = width / 2;
          else if (nextStyle.textAnchor === 'end') anchorOffset = width;
          const anchorX = x - anchorOffset;
          const position = applyMatrixToPoint(combinedMatrix, anchorX, y);
          const scaleX = Math.sqrt(combinedMatrix[0] * combinedMatrix[0] + combinedMatrix[1] * combinedMatrix[1]) || 1;
          const scaleY = Math.sqrt(combinedMatrix[2] * combinedMatrix[2] + combinedMatrix[3] * combinedMatrix[3]) || 1;
          const shear = combinedMatrix[0] * combinedMatrix[2] + combinedMatrix[1] * combinedMatrix[3];
          if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || Math.abs(shear) > 1e-3) {
            warn('buildVectorSceneFromSvg text skipped due to shear', { shear });
            return;
          }
          const rotation = Math.atan2(combinedMatrix[1], combinedMatrix[0]);
          const ascent = fontSize * 0.8;
          const descent = fontSize * 0.2;
          shapes.push({
            type: 'text',
            clips,
            text,
            position,
            scaleX,
            scaleY,
            rotation,
            fontFamily: nextStyle.fontFamily || getDefaultFontFamily(),
            fontSize,
            fontWeight: nextStyle.fontWeight || '400',
            fontStyle: nextStyle.fontStyle || 'normal',
            fill: nextStyle.fill,
            fillOpacity: nextStyle.fillOpacity,
            opacity: nextStyle.opacity,
            color: nextStyle.color,
            width,
            ascent,
            descent
          });
          break;
        }
        default:
          break;
      }
    };

    const baseStyle = createInitialSvgStyle();
    traverse(svgElement, rootMatrix, baseStyle);

    if (vectorUnsupported) {
      debugLog('buildVectorSceneFromSvg fallback', { reason: vectorUnsupportedReason || 'unsupported-svg-feature' });
      return null;
    }

    return { width: dims.width, height: dims.height, shapes };
  }

  function clampByte(value) {
    const num = Math.round(value);
    if (num < 0) return 0;
    if (num > 255) return 255;
    return num;
  }

  function parseBackgroundColor(colorValue) {
    const parsed = parseCssColor(colorValue);
    if (!parsed) {
      return { r: 255, g: 255, b: 255 };
    }
    return { r: parsed.r, g: parsed.g, b: parsed.b };
  }

  function resolvePaintColor(value, componentOpacity, overallOpacity, currentColor, background) {
    if (!value || value === 'none' || value === 'transparent') {
      return null;
    }
    const resolvedValue = value === 'currentColor' ? currentColor : value;
    if (!resolvedValue || resolvedValue === 'none') {
      return null;
    }
    const parsed = parseCssColor(resolvedValue);
    if (!parsed) {
      return null;
    }
    const alpha = ((parsed.a ?? 255) / 255) * (componentOpacity ?? 1) * (overallOpacity ?? 1);
    if (alpha <= 0) {
      return null;
    }
    if (alpha >= 0.999) {
      return { r: parsed.r, g: parsed.g, b: parsed.b };
    }
    const bg = background || { r: 255, g: 255, b: 255 };
    const blend = 1 - alpha;
    return {
      r: clampByte(parsed.r * alpha + bg.r * blend),
      g: clampByte(parsed.g * alpha + bg.g * blend),
      b: clampByte(parsed.b * alpha + bg.b * blend)
    };
  }

  function resolvePdfPaintColor(value, componentOpacity, overallOpacity, currentColor) {
    if (!value || value === 'none' || value === 'transparent') {
      return null;
    }
    const resolvedValue = value === 'currentColor' ? currentColor : value;
    if (!resolvedValue || resolvedValue === 'none') {
      return null;
    }
    const parsed = parseCssColor(resolvedValue);
    if (!parsed) {
      return null;
    }
    const alpha = ((parsed.a ?? 255) / 255) * (componentOpacity ?? 1) * (overallOpacity ?? 1);
    if (alpha <= 0) {
      return null;
    }
    return { r: parsed.r, g: parsed.g, b: parsed.b, alpha };
  }

  function encodeColorRef(color) {
    return (color.b << 16) | (color.g << 8) | color.r;
  }

  function createEmfWriter(width, height, dpiX, dpiY) {
    const state = {
      width,
      height,
      dpiX,
      dpiY,
      records: [],
      recordCount: 0,
      totalSize: 0,
      nextHandle: 1,
      maxHandle: 0,
      brushCache: new Map(),
      penCache: new Map(),
      fontCache: new Map(),
      createdHandles: [],
      currentBrush: null,
      currentPen: null,
      currentFont: null,
      currentPolyFill: SETPOLYFILLMODE_WINDING
    };

    const headerBuffer = new ArrayBuffer(108);
    const headerView = new DataView(headerBuffer);
    headerView.setUint32(0, EMR_HEADER, true);
    headerView.setUint32(4, 108, true);
    state.records.push(new Uint8Array(headerBuffer));
    state.recordCount = 1;
    state.totalSize = 108;

    const addRecord = (type, size, writer) => {
      const buffer = new ArrayBuffer(size);
      const view = new DataView(buffer);
      view.setUint32(0, type, true);
      view.setUint32(4, size, true);
      if (typeof writer === 'function') {
        writer(view, 8);
      }
      state.records.push(new Uint8Array(buffer));
      state.recordCount += 1;
      state.totalSize += size;
    };

    const ensureBrush = colorRef => {
      if (colorRef === null || colorRef === undefined) {
        return NULL_BRUSH_HANDLE;
      }
      const key = `b${colorRef}`;
      if (state.brushCache.has(key)) {
        return state.brushCache.get(key);
      }
      const handle = state.nextHandle++;
      state.maxHandle = Math.max(state.maxHandle, handle);
      addRecord(EMR_CREATEBRUSHINDIRECT, 24, (view, offset) => {
        view.setUint32(offset, handle, true); // ihBrush
        offset += 4;
        view.setUint32(offset, 0, true); // BS_SOLID
        offset += 4;
        view.setUint32(offset, colorRef >>> 0, true); // COLORREF
        offset += 4;
        view.setUint32(offset, 0, true); // lbHatch
      });
      state.createdHandles.push(handle);
      state.brushCache.set(key, handle);
      return handle;
    };

    const ensurePen = (colorRef, width) => {
      const effectiveWidth = Math.max(1, Math.round(width || 1));
      const key = `p${colorRef}_${effectiveWidth}`;
      if (state.penCache.has(key)) {
        return state.penCache.get(key);
      }
      const handle = state.nextHandle++;
      state.maxHandle = Math.max(state.maxHandle, handle);
      addRecord(EMR_CREATEPEN, 28, (view, offset) => {
        view.setUint32(offset, handle, true); // ihPen
        offset += 4;
        view.setUint32(offset, 0, true); // PS_SOLID
        offset += 4;
        view.setInt32(offset, effectiveWidth, true); // width.x
        offset += 4;
        view.setInt32(offset, 0, true); // width.y
        offset += 4;
        view.setUint32(offset, colorRef >>> 0, true); // COLORREF
      });
      state.createdHandles.push(handle);
      state.penCache.set(key, handle);
      return handle;
    };

    const ensureFont = descriptor => {
      const key = `${descriptor.fontFamily}|${descriptor.fontSize}|${descriptor.fontWeight}|${descriptor.fontStyle}|${descriptor.escapement}`;
      if (state.fontCache.has(key)) {
        return state.fontCache.get(key);
      }
      const handle = state.nextHandle++;
      state.maxHandle = Math.max(state.maxHandle, handle);
      addRecord(EMR_EXTCREATEFONTINDIRECTW, 108, (view, offset) => {
        view.setUint32(offset, handle, true);
        offset += 4;
        view.setInt32(offset, -Math.max(1, Math.round(descriptor.fontSize)), true); // lfHeight
        offset += 4;
        view.setInt32(offset, 0, true); // lfWidth
        offset += 4;
        view.setInt32(offset, descriptor.escapement, true); // lfEscapement
        offset += 4;
        view.setInt32(offset, descriptor.escapement, true); // lfOrientation
        offset += 4;
        view.setInt32(offset, descriptor.fontWeight, true); // lfWeight
        offset += 4;
        view.setUint8(offset, descriptor.fontStyle === 'italic' ? 1 : 0); // lfItalic
        offset += 1;
        view.setUint8(offset, 0); // lfUnderline
        offset += 1;
        view.setUint8(offset, 0); // lfStrikeOut
        offset += 1;
        view.setUint8(offset, 1); // lfCharSet DEFAULT
        offset += 1;
        view.setUint8(offset, 0); // lfOutPrecision
        offset += 1;
        view.setUint8(offset, 0); // lfClipPrecision
        offset += 1;
        view.setUint8(offset, 4); // lfQuality CLEARTYPE
        offset += 1;
        view.setUint8(offset, 0); // lfPitchAndFamily
        offset += 1;
        const face = (descriptor.fontFamily || '').slice(0, 31);
        for (let i = 0; i < 32; i++) {
          const code = i < face.length ? face.charCodeAt(i) : 0;
          view.setUint16(offset, code, true);
          offset += 2;
        }
      });
      state.createdHandles.push(handle);
      state.fontCache.set(key, handle);
      return handle;
    };

    const selectObject = handle => {
      if (handle === null || handle === undefined) return;
      addRecord(EMR_SELECTOBJECT, 12, (view, offset) => {
        view.setUint32(offset, handle >>> 0, true);
      });
    };

    const setPolyFillMode = mode => {
      if (state.currentPolyFill === mode) {
        return;
      }
      addRecord(EMR_SETPOLYFILLMODE, 12, (view, offset) => {
        view.setUint32(offset, mode >>> 0, true);
      });
      state.currentPolyFill = mode;
    };

    const setBkMode = mode => {
      addRecord(EMR_SETBKMODE, 12, (view, offset) => {
        view.setUint32(offset, mode >>> 0, true);
      });
    };

    const drawRectangle = (brushHandle, left, top, right, bottom) => {
      selectObject(NULL_PEN_HANDLE);
      selectObject(brushHandle);
      addRecord(EMR_RECTANGLE, 24, (view, offset) => {
        view.setInt32(offset, Math.round(left), true); offset += 4;
        view.setInt32(offset, Math.round(top), true); offset += 4;
        view.setInt32(offset, Math.round(right), true); offset += 4;
        view.setInt32(offset, Math.round(bottom), true);
      });
    };

    const emitPolyPolygon = (subpaths, brushHandle, fillMode) => {
      if (!subpaths || !subpaths.length) return;
      setPolyFillMode(fillMode);
      selectObject(NULL_PEN_HANDLE);
      selectObject(brushHandle);
      const polygons = subpaths.filter(sp => sp.closed && sp.points.length >= 3);
      if (!polygons.length) return;
      let totalPoints = 0;
      polygons.forEach(sp => { totalPoints += sp.points.length; });
      const size = 8 + 16 + 4 + 4 + 4 * polygons.length + 8 * totalPoints;
      addRecord(EMR_POLYPOLYGON, size, (view, offset) => {
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        polygons.forEach(sp => {
          sp.points.forEach(pt => {
            if (pt.x < left) left = pt.x;
            if (pt.y < top) top = pt.y;
            if (pt.x > right) right = pt.x;
            if (pt.y > bottom) bottom = pt.y;
          });
        });
        view.setInt32(offset, Math.floor(left), true); offset += 4;
        view.setInt32(offset, Math.floor(top), true); offset += 4;
        view.setInt32(offset, Math.ceil(right), true); offset += 4;
        view.setInt32(offset, Math.ceil(bottom), true); offset += 4;
        view.setUint32(offset, polygons.length, true); offset += 4;
        view.setUint32(offset, totalPoints, true); offset += 4;
        polygons.forEach(sp => {
          view.setUint32(offset, sp.points.length, true);
          offset += 4;
        });
        polygons.forEach(sp => {
          sp.points.forEach(pt => {
            view.setInt32(offset, Math.round(pt.x), true); offset += 4;
            view.setInt32(offset, Math.round(pt.y), true); offset += 4;
          });
        });
      });
    };

    const emitPolyPolyline = (subpaths, penHandle) => {
      const polylines = subpaths.filter(sp => sp.points.length >= 2);
      if (!polylines.length) return;
      selectObject(penHandle);
      selectObject(NULL_BRUSH_HANDLE);
      let totalPoints = 0;
      polylines.forEach(sp => { totalPoints += sp.points.length; });
      const size = 8 + 16 + 4 + 4 + 4 * polylines.length + 8 * totalPoints;
      addRecord(EMR_POLYPOLYLINE, size, (view, offset) => {
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        polylines.forEach(sp => {
          sp.points.forEach(pt => {
            if (pt.x < left) left = pt.x;
            if (pt.y < top) top = pt.y;
            if (pt.x > right) right = pt.x;
            if (pt.y > bottom) bottom = pt.y;
          });
        });
        view.setInt32(offset, Math.floor(left), true); offset += 4;
        view.setInt32(offset, Math.floor(top), true); offset += 4;
        view.setInt32(offset, Math.ceil(right), true); offset += 4;
        view.setInt32(offset, Math.ceil(bottom), true); offset += 4;
        view.setUint32(offset, polylines.length, true); offset += 4;
        view.setUint32(offset, totalPoints, true); offset += 4;
        polylines.forEach(sp => {
          view.setUint32(offset, sp.points.length, true);
          offset += 4;
        });
        polylines.forEach(sp => {
          sp.points.forEach(pt => {
            view.setInt32(offset, Math.round(pt.x), true); offset += 4;
            view.setInt32(offset, Math.round(pt.y), true); offset += 4;
          });
        });
      });
    };

    const pushClips = clips => {
      if(!clips?.length) return false;
      addRecord(EMR_SAVEDC, 8); // EMR_SAVEDC
      for(const clip of clips){
        addRecord(EMR_BEGINPATH, 8); // EMR_BEGINPATH
        emitPolyPolygon(clip.subpaths, NULL_BRUSH_HANDLE, clip.fillRule === 'evenodd' ? SETPOLYFILLMODE_ALTERNATE : SETPOLYFILLMODE_WINDING);
        addRecord(EMR_ENDPATH, 8); // EMR_ENDPATH
        addRecord(EMR_SELECTCLIPPATH, 12, (view, offset) => view.setUint32(offset, 1, true)); // EMR_SELECTCLIPPATH / RGN_AND
      }
      return true;
    };
    const popClips = () => addRecord(EMR_RESTOREDC, 12, (view, offset) => view.setInt32(offset, -1, true)); // EMR_RESTOREDC

    const emitText = (descriptor, fontHandle, colorRef) => {
      addRecord(EMR_SETTEXTCOLOR, 12, (view, offset) => {
        view.setUint32(offset, colorRef >>> 0, true);
      });
      selectObject(NULL_BRUSH_HANDLE);
      selectObject(fontHandle);
      selectObject(NULL_PEN_HANDLE);
      const text = descriptor.text;
      const length = text.length;
      const textBytes = new Uint16Array(length);
      for (let i = 0; i < length; i++) {
        textBytes[i] = text.charCodeAt(i);
      }
      const stringSize = textBytes.byteLength;
      const alignedStringSize = (stringSize + 3) & ~3;
      const recordSize = 8 + 16 + 4 + 4 + 4 + 40 + alignedStringSize;
      addRecord(EMR_EXTTEXTOUTW, recordSize, (view, offset) => {
        const width = Math.max(0, descriptor.width);
        const ascent = Math.max(0, descriptor.ascent);
        const descent = Math.max(0, descriptor.descent);
        const rotation = -(descriptor.rotation || 0);
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const originX = descriptor.position.x;
        const originY = descriptor.position.y;
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        const updateBounds = (x, y) => {
          if (x < left) left = x;
          if (y < top) top = y;
          if (x > right) right = x;
          if (y > bottom) bottom = y;
        };
        const corners = [
          { x: 0, y: -ascent },
          { x: width, y: -ascent },
          { x: width, y: descent },
          { x: 0, y: descent }
        ];
        for (const corner of corners) {
          const px = originX + corner.x * cos - corner.y * sin;
          const py = originY + corner.x * sin + corner.y * cos;
          updateBounds(px, py);
        }
        if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(right) || !Number.isFinite(bottom)) {
          left = originX;
          top = originY - ascent;
          right = originX + width;
          bottom = originY + descent;
        }
        left = Math.floor(left);
        top = Math.floor(top);
        right = Math.ceil(right);
        bottom = Math.ceil(bottom);
        view.setInt32(offset, left, true); offset += 4;
        view.setInt32(offset, top, true); offset += 4;
        view.setInt32(offset, right, true); offset += 4;
        view.setInt32(offset, bottom, true); offset += 4;
        view.setUint32(offset, 1, true); offset += 4; // GM_COMPATIBLE
        view.setFloat32(offset, 1, true); offset += 4;
        view.setFloat32(offset, 1, true); offset += 4;
        view.setInt32(offset, Math.round(descriptor.position.x), true); offset += 4;
        view.setInt32(offset, Math.round(descriptor.position.y), true); offset += 4;
        view.setUint32(offset, length, true); offset += 4;
        const stringOffset = 8 + 16 + 4 + 4 + 4 + 40;
        view.setUint32(offset, stringOffset, true); offset += 4;
        view.setUint32(offset, 0, true); offset += 4; // fOptions
        view.setInt32(offset, left, true); offset += 4;
        view.setInt32(offset, top, true); offset += 4;
        view.setInt32(offset, right, true); offset += 4;
        view.setInt32(offset, bottom, true); offset += 4;
        view.setUint32(offset, 0, true); offset += 4; // offDx
        const bytes = new Uint8Array(view.buffer, view.byteOffset + stringOffset, alignedStringSize);
        bytes.fill(0);
        bytes.set(new Uint8Array(textBytes.buffer));
      });
    };

    const deleteHandles = () => {
      for (let i = state.createdHandles.length - 1; i >= 0; i--) {
        const handle = state.createdHandles[i];
        addRecord(EMR_DELETEOBJECT, 12, (view, offset) => {
          view.setUint32(offset, handle >>> 0, true);
        });
      }
    };

    const finalize = () => {
      deleteHandles();
      addRecord(EMR_EOF, 20, (view, offset) => {
        view.setUint32(offset, 0, true); offset += 4;
        view.setUint32(offset, 0, true); offset += 4;
        view.setUint32(offset, 20, true);
      });
      const dpiX = state.dpiX;
      const dpiY = state.dpiY;
      const frameWidth = Math.round((state.width * 2540) / dpiX);
      const frameHeight = Math.round((state.height * 2540) / dpiY);
      const mmWidth = Math.round((state.width * 25.4) / dpiX);
      const mmHeight = Math.round((state.height * 25.4) / dpiY);
      const microWidth = Math.round((state.width * 25400) / dpiX);
      const microHeight = Math.round((state.height * 25400) / dpiY);
      headerView.setInt32(8, 0, true);
      headerView.setInt32(12, 0, true);
      headerView.setInt32(16, Math.round(state.width), true);
      headerView.setInt32(20, Math.round(state.height), true);
      headerView.setInt32(24, 0, true);
      headerView.setInt32(28, 0, true);
      headerView.setInt32(32, frameWidth, true);
      headerView.setInt32(36, frameHeight, true);
      headerView.setUint32(40, 0x464D4520, true);
      headerView.setUint32(44, 0x00010000, true);
      headerView.setUint32(48, state.totalSize, true);
      headerView.setUint32(52, state.recordCount, true);
      headerView.setUint16(56, Math.max(1, state.maxHandle + 1), true);
      headerView.setUint16(58, 0, true);
      headerView.setUint32(60, 0, true);
      headerView.setUint32(64, 0, true);
      headerView.setUint32(68, 0, true);
      headerView.setInt32(72, Math.round(state.width), true);
      headerView.setInt32(76, Math.round(state.height), true);
      headerView.setInt32(80, mmWidth, true);
      headerView.setInt32(84, mmHeight, true);
      headerView.setUint32(88, 0, true);
      headerView.setUint32(92, 0, true);
      headerView.setUint32(96, 0, true);
      headerView.setInt32(100, microWidth, true);
      headerView.setInt32(104, microHeight, true);
    };

    return {
      state,
      addRecord,
      ensureBrush,
      ensurePen,
      ensureFont,
      selectObject,
      setBkMode,
      emitPolyPolygon,
      emitPolyPolyline,
      drawRectangle,
      emitText,
      pushClips,
      popClips,
      finalize
    };
  }

  function normalizeFontWeight(value) {
    if (typeof value === 'number') {
      const rounded = Math.round(value);
      return Number.isFinite(rounded) ? Math.max(100, Math.min(900, rounded)) : 400;
    }
    if (typeof value === 'string') {
      const lower = value.trim().toLowerCase();
      if (!lower) return 400;
      if (lower === 'bold') return 700;
      if (lower === 'normal') return 400;
      const parsed = Number.parseInt(lower, 10);
      if (Number.isFinite(parsed)) {
        return Math.max(100, Math.min(900, parsed));
      }
    }
    return 400;
  }

  function vectorSceneToEmfBlob(scene, options = {}) {
    if (!scene || !Array.isArray(scene.shapes)) {
      return null;
    }
    const dpiX = CSS_EXPORT_DPI;
    const dpiY = CSS_EXPORT_DPI;
    const coordinateScale = EMF_VECTOR_COORDINATE_SCALE;
    const background = parseBackgroundColor(options.backgroundColor || '#ffffff');
    const scaleSubpathsForEmf = subpaths => (subpaths || []).map(subpath => ({
      ...subpath,
      points: (subpath.points || []).map(point => ({
        x: point.x * coordinateScale,
        y: point.y * coordinateScale
      }))
    }));
    // EMF geometry is integer-based. Use a higher logical device resolution and
    // scale its DPI metadata by the same factor so sub-pixel SVG geometry and
    // point-sized strokes retain precision without changing physical dimensions.
    const writer = createEmfWriter(
      scene.width * coordinateScale,
      scene.height * coordinateScale,
      dpiX * coordinateScale,
      dpiY * coordinateScale
    );
    writer.setBkMode(1);
    const backgroundBrush = writer.ensureBrush(encodeColorRef(background));
    writer.drawRectangle(backgroundBrush, 0, 0, scene.width * coordinateScale, scene.height * coordinateScale);

    for (const shape of scene.shapes) {
      const clipped = writer.pushClips((shape.clips || []).map(clip => ({ ...clip, subpaths: scaleSubpathsForEmf(clip.subpaths) })));
      try {
        if (shape.type === 'path') {
          const fillColor = resolvePaintColor(shape.fill, shape.fillOpacity, shape.opacity, shape.color, background);
          const strokeColor = resolvePaintColor(shape.stroke, shape.strokeOpacity, shape.opacity, shape.color, background);
          if (fillColor) {
            const brushHandle = writer.ensureBrush(encodeColorRef(fillColor));
            const fillMode = shape.fillRule === 'evenodd' ? SETPOLYFILLMODE_ALTERNATE : SETPOLYFILLMODE_WINDING;
            writer.emitPolyPolygon(scaleSubpathsForEmf(shape.subpaths), brushHandle, fillMode);
          }
          if (strokeColor && shape.strokeWidth > 0) {
            const penHandle = writer.ensurePen(encodeColorRef(strokeColor), shape.strokeWidth * coordinateScale);
            writer.emitPolyPolyline(scaleSubpathsForEmf(shape.subpaths), penHandle);
          }
        } else if (shape.type === 'text') {
          const fillColor = resolvePaintColor(shape.fill, shape.fillOpacity, shape.opacity, shape.color, background);
          if (!fillColor) {
            continue;
          }
          const scaleX = Math.abs(shape.scaleX || 1);
          const scaleY = Math.abs(shape.scaleY || 1);
          const rawFontScale = scaleY > GEOMETRY_EPSILON ? scaleY : scaleX;
          const fontScale = rawFontScale > GEOMETRY_EPSILON ? rawFontScale : 1;
          const fontHandle = writer.ensureFont({
            fontFamily: shape.fontFamily,
            fontSize: shape.fontSize * (fontScale || 1) * coordinateScale,
            fontWeight: normalizeFontWeight(shape.fontWeight),
            fontStyle: shape.fontStyle,
            escapement: Math.round((-shape.rotation * 1800) / Math.PI)
          });
          writer.emitText({
            text: shape.text,
            position: {
              x: (shape.position?.x || 0) * coordinateScale,
              y: (shape.position?.y || 0) * coordinateScale
            },
            rotation: shape.rotation,
            width: shape.width * scaleX * coordinateScale,
            ascent: shape.ascent * fontScale * coordinateScale,
            descent: shape.descent * fontScale * coordinateScale
          }, fontHandle, encodeColorRef(fillColor));
        }
      } finally {
        if(clipped) writer.popClips();
      }
    }

    writer.finalize();
    try {
      return new Blob(writer.state.records, { type: EMF_MIME_TYPE });
    } catch (err) {
      console.error('exporter vectorSceneToEmfBlob blob error', err);
      return null;
    }
  }

  function parseTransformAttribute(value) {
    if (!value || typeof value !== 'string') {
      return IDENTITY_MATRIX;
    }
    let index = 0;
    const length = value.length;
    let matrix = IDENTITY_MATRIX;
    const numberPattern = /[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/g;
    while (index < length) {
      while (index < length && /[\s,]/.test(value[index])) index++;
      if (index >= length) break;
      const start = index;
      while (index < length && /[a-zA-Z]/.test(value[index])) index++;
      const fn = value.slice(start, index).toLowerCase();
      while (index < length && value[index] !== '(') index++;
      if (index >= length) break;
      index++;
      numberPattern.lastIndex = index;
      const args = [];
      let match;
      while ((match = numberPattern.exec(value)) && match.index < length) {
        args.push(Number.parseFloat(match[0]));
        index = numberPattern.lastIndex;
        if (value[index - 1] === ')') break;
      }
      while (index < length && value[index] !== ')') index++;
      if (index < length && value[index] === ')') index++;
      let local = IDENTITY_MATRIX;
      switch (fn) {
        case 'matrix':
          if (args.length === 6) {
            local = [args[0], args[1], args[2], args[3], args[4], args[5]];
          }
          break;
        case 'translate':
          if (args.length >= 1) {
            const tx = args[0];
            const ty = args.length >= 2 ? args[1] : 0;
            local = [1, 0, 0, 1, tx, ty];
          }
          break;
        case 'scale':
          if (args.length >= 1) {
            const sx = args[0];
            const sy = args.length >= 2 ? args[1] : sx;
            local = [sx, 0, 0, sy, 0, 0];
          }
          break;
        case 'rotate':
          if (args.length >= 1) {
            const angle = args[0] * DEG_TO_RAD;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            if (args.length >= 3) {
              const cx = args[1];
              const cy = args[2];
              local = multiplyMatrices([1, 0, 0, 1, cx, cy], multiplyMatrices([cos, sin, -sin, cos, 0, 0], [1, 0, 0, 1, -cx, -cy]));
            } else {
              local = [cos, sin, -sin, cos, 0, 0];
            }
          }
          break;
        case 'skewx':
          if (args.length >= 1) {
            const tan = Math.tan(args[0] * DEG_TO_RAD);
            local = [1, 0, tan, 1, 0, 0];
          }
          break;
        case 'skewy':
          if (args.length >= 1) {
            const tanY = Math.tan(args[0] * DEG_TO_RAD);
            local = [1, tanY, 0, 1, 0, 0];
          }
          break;
        default:
          break;
      }
      matrix = multiplyMatrices(matrix, local);
    }
    return matrix;
  }

  const parseCssColor = (() => {
    let ctx = null;
    return color => {
      if (!color || typeof color !== 'string') {
        return null;
      }
      if (!ctx) {
        if (!doc?.createElement) return null;
        const canvas = doc.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        ctx = canvas.getContext('2d');
        if (!ctx) return null;
      }
      try {
        ctx.fillStyle = '#000';
        ctx.fillStyle = color;
      } catch (err) {
        warn('parseCssColor invalid color', { color, error: err?.message });
        return null;
      }
      const computed = ctx.fillStyle;
      if (!computed || TRANSPARENT_VALUES.has(computed)) {
        return null;
      }
      if (computed.startsWith('#')) {
        const hex = computed.slice(1);
        if (hex.length === 6 || hex.length === 8) {
          const r = Number.parseInt(hex.slice(0, 2), 16);
          const g = Number.parseInt(hex.slice(2, 4), 16);
          const b = Number.parseInt(hex.slice(4, 6), 16);
          const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255;
          return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)
            ? null
            : { css: computed, r, g, b, a };
        }
      }
      const match = computed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)$/i);
      if (match) {
        const r = Number.parseInt(match[1], 10);
        const g = Number.parseInt(match[2], 10);
        const b = Number.parseInt(match[3], 10);
        const alpha = match[4] !== undefined ? Math.max(0, Math.min(1, Number.parseFloat(match[4]))) : 1;
        if ([r, g, b].some(v => !Number.isFinite(v))) {
          return null;
        }
        const a = Math.round(alpha * 255);
        if (a <= 0) {
          return null;
        }
        return { css: computed, r, g, b, a };
      }
      return null;
    };
  })();

  let textMeasureCtx = null;

  function measureTextWidth(text, font) {
    if (!text || !font) {
      return 0;
    }
    if (!doc?.createElement) {
      return 0;
    }
    if (!textMeasureCtx) {
      const canvas = doc.createElement('canvas');
      textMeasureCtx = canvas.getContext('2d');
    }
    if (!textMeasureCtx) {
      return 0;
    }
    textMeasureCtx.font = font;
    try {
      const metrics = textMeasureCtx.measureText(text);
      return Number.isFinite(metrics?.width) ? metrics.width : 0;
    } catch (err) {
      warn('measureTextWidth error', { message: err?.message });
      return 0;
    }
  }

  function buildFontString(style) {
    const weight = typeof style.fontWeight === 'string' ? style.fontWeight : String(style.fontWeight || '400');
    const fontSize = Number.isFinite(style.fontSize) ? style.fontSize : 12;
    const family = style.fontFamily || getDefaultFontFamily();
    const fontStyle = style.fontStyle || 'normal';
    return `${fontStyle} ${weight} ${fontSize}px ${family}`;
  }

  function isFirefoxBrowser() {
    const ua = String(global.navigator?.userAgent || '');
    return /\bFirefox\//i.test(ua);
  }

  const clipboardTypeSupports = type => {
    if (!type || typeof type !== 'string') return false;
    if (typeof global.ClipboardItem?.supports === 'function') {
      try {
        return global.ClipboardItem.supports(type);
      } catch (err) {
        warn('clipboardTypeSupports error', { type, error: err?.message });
      }
    }
    const normalized = type.toLowerCase();
    return normalized === 'text/plain'
      || normalized === 'text/html'
      || normalized === SVG_MIME_TYPE
      || normalized === 'image/png'
      || normalized === PDF_MIME_TYPE
      || normalized === TIFF_MIME_TYPE;
  };

  function resolveBackgroundColor(explicitColor, element) {
    if (explicitColor) {
      return explicitColor;
    }
    if (!element || typeof global.getComputedStyle !== 'function') {
      return null;
    }
    try {
      const computed = global.getComputedStyle(element);
      if (computed?.backgroundColor && !TRANSPARENT_VALUES.has(computed.backgroundColor)) {
        return computed.backgroundColor;
      }
    } catch (err) {
      warn('resolveBackgroundColor error', { error: err?.message });
    }
    return null;
  }

  const getDefaultFontFamily = () => {
    const sharedFont = Shared?.chartStyle?.FONT_FAMILY;
    const chosen = typeof sharedFont === 'string' && sharedFont.trim() ? sharedFont.trim() : DEFAULT_FONT_STACK;
    console.debug('Debug: exporter.resolveFontFamily', { chosen, sharedFont }); // Debug: font family resolution trace
    return chosen;
  };

  function createInitialSvgStyle() {
    return {
      fill: '#000000',
      fillOpacity: 1,
      stroke: 'none',
      strokeOpacity: 1,
      strokeWidth: 1,
      strokeLinecap: 'butt',
      strokeLinejoin: 'miter',
      strokeMiterlimit: 4,
      strokeDasharray: null,
      strokeDashoffset: 0,
      fillRule: 'nonzero',
      opacity: 1,
      visibility: 'visible',
      display: 'inline',
      fontFamily: getDefaultFontFamily(),
      fontSize: 12,
      fontWeight: '400',
      fontStyle: 'normal',
      textAnchor: 'start',
      color: '#000000',
      clipPath: null,
      vectorEffect: 'none'
    };
  }

  const normalizeFontString = value => {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().toLowerCase() : '';
  };

  const ensurePxValue = value => {
    if (value === undefined || value === null) return null;
    let trimmed = String(value).trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    let important = '';
    if (lower.endsWith('!important')) {
      important = ' !important';
      trimmed = trimmed.slice(0, lower.lastIndexOf('!important')).trim();
    }
    if (/px$/i.test(trimmed)) {
      return `${trimmed}${important}`;
    }
    if (NUMERIC_VALUE_RE.test(trimmed)) {
      if (trimmed === '0' || trimmed === '+0' || trimmed === '-0') {
        return `0px${important}`;
      }
      return `${trimmed}px${important}`;
    }
    return null;
  };

  function deriveElementStyle(element, parentStyle) {
    const style = parentStyle ? { ...parentStyle } : null;
    const overrides = {};
    applyStyleString(overrides, element.getAttribute('style'));
    const getValue = key => {
      if (Object.prototype.hasOwnProperty.call(overrides, key)) {
        return overrides[key];
      }
      const attrValue = element.getAttribute(key);
      return attrValue !== null ? attrValue : null;
    };
    const ensureStyleObject = () => {
      if (style) return style;
      return createInitialSvgStyle();
    };

    const assignString = (key, attrName) => {
      const value = getValue(attrName);
      if (value === null || value === undefined || value === '' || value === 'inherit') {
        return;
      }
      const target = ensureStyleObject();
      target[key] = value;
    };

    const assignOpacity = (key, attrName) => {
      const value = getValue(attrName);
      if (value === null || value === undefined || value === 'inherit') {
        return;
      }
      const target = ensureStyleObject();
      target[key] = parseOpacity(value, target[key]);
    };

    const assignNumber = (key, attrName) => {
      const value = getValue(attrName);
      if (value === null || value === undefined || value === 'inherit') {
        return;
      }
      const target = ensureStyleObject();
      const parsed = parseSvgNumber(value, target[key]);
      if (parsed !== null && Number.isFinite(parsed)) {
        target[key] = parsed;
      }
    };

    const assignLength = (key, attrName) => {
      const value = getValue(attrName);
      if (value === null || value === undefined || value === 'inherit') {
        return;
      }
      const target = ensureStyleObject();
      const parsed = parseSvgLength(value, target.fontSize, target[key]);
      if (parsed !== null && Number.isFinite(parsed)) {
        target[key] = parsed;
      }
    };

    const assignDashArray = attrName => {
      const value = getValue(attrName);
      if (value === null || value === undefined || value === 'inherit') {
        return;
      }
      const target = ensureStyleObject();
      target.strokeDasharray = parseDashArray(value, target.fontSize);
    };

    assignString('fill', 'fill');
    assignOpacity('fillOpacity', 'fill-opacity');
    assignString('stroke', 'stroke');
    assignOpacity('strokeOpacity', 'stroke-opacity');
    assignLength('strokeWidth', 'stroke-width');
    assignString('strokeLinecap', 'stroke-linecap');
    assignString('strokeLinejoin', 'stroke-linejoin');
    assignNumber('strokeMiterlimit', 'stroke-miterlimit');
    assignDashArray('stroke-dasharray');
    assignLength('strokeDashoffset', 'stroke-dashoffset');
    assignString('fillRule', 'fill-rule');
    assignOpacity('opacity', 'opacity');
    assignString('display', 'display');
    assignString('visibility', 'visibility');
    assignString('fontFamily', 'font-family');
    assignLength('fontSize', 'font-size');
    assignString('fontWeight', 'font-weight');
    assignString('fontStyle', 'font-style');
    assignString('textAnchor', 'text-anchor');
    assignString('color', 'color');
    assignString('clipPath', 'clip-path');
    assignString('vectorEffect', 'vector-effect');

    return style || createInitialSvgStyle();
  }

  function applyNumericAttrWithPx(node, attr, counters, counterKey) {
    if (!node?.getAttribute || !node?.setAttribute) return false;
    const raw = node.getAttribute(attr);
    if (raw === null || raw === undefined) return false;
    const normalized = ensurePxValue(raw);
    if (!normalized || normalized === raw) return false;
    node.setAttribute(attr, normalized);
    if (counters && counterKey) {
      counters[counterKey] = (counters[counterKey] || 0) + 1;
    }
    return true;
  }

  function applyExportViewportSize(svgNode, options, counters) {
    if (!svgNode?.getAttribute || !svgNode?.setAttribute) return false;
    const dims = options?.displayDimensions;
    const width = Number(dims?.width);
    const height = Number(dims?.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return false;
    }
    const widthAttr = svgNode.getAttribute('width');
    const heightAttr = svgNode.getAttribute('height');
    const needsWidth = !widthAttr || /%$/.test(String(widthAttr).trim());
    const needsHeight = !heightAttr || /%$/.test(String(heightAttr).trim());
    if (!needsWidth && !needsHeight) {
      return false;
    }
    const roundedWidth = Math.max(1, Math.round(width));
    const roundedHeight = Math.max(1, Math.round(height));
    if (needsWidth) {
      svgNode.setAttribute('width', String(roundedWidth));
    }
    if (needsHeight) {
      svgNode.setAttribute('height', String(roundedHeight));
    }
    if (counters) {
      counters.exportViewportApplied = (counters.exportViewportApplied || 0) + 1;
    }
    return true;
  }

  function hasExplicitFontFamily(node) {
    if (!node || typeof node.getAttribute !== 'function') {
      return false;
    }
    const attr = node.getAttribute('font-family');
    if (attr && attr.trim()) {
      return true;
    }
    const styleAttr = node.getAttribute('style') || '';
    if (styleAttr) {
      const match = styleAttr.match(/font-family\s*:\s*([^;]+)/i);
      if (match && match[1] && match[1].trim()) {
        return true;
      }
    }
    if (node.style && node.style.fontFamily && node.style.fontFamily.trim()) {
      return true;
    }
    return false;
  }

  function applyFontFamilyAttr(node, fontFamily, counters, counterKey) {
    if (!node?.setAttribute || !fontFamily) return false;
    if (hasExplicitFontFamily(node)) {
      logDebug('applyFontFamilyAttr preserved explicit font', {
        tag: node.tagName || null,
        fontFamily: node.getAttribute('font-family') || node.style?.fontFamily || null
      });
      return false;
    }
    const current = node.getAttribute('font-family');
    if (normalizeFontString(current) === normalizeFontString(fontFamily)) {
      return false;
    }
    node.setAttribute('font-family', fontFamily);
    if (counters && counterKey) {
      counters[counterKey] = (counters[counterKey] || 0) + 1;
    }
    return true;
  }

  function parseExportViewport(svgNode) {
    if (!svgNode || typeof svgNode.getAttribute !== 'function') {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const viewBox = parseViewBox(svgNode.getAttribute('viewBox'));
    if (viewBox && Number.isFinite(viewBox.width) && viewBox.width > 0 && Number.isFinite(viewBox.height) && viewBox.height > 0) {
      return {
        x: Number.isFinite(viewBox.minX) ? viewBox.minX : 0,
        y: Number.isFinite(viewBox.minY) ? viewBox.minY : 0,
        width: viewBox.width,
        height: viewBox.height
      };
    }
    const fallback = computeSvgDimensions(svgNode, 0, 0);
    return {
      x: 0,
      y: 0,
      width: Number.isFinite(fallback.width) ? fallback.width : 0,
      height: Number.isFinite(fallback.height) ? fallback.height : 0
    };
  }

  function applySvgStringBackground(xml, options) {
    const svg = parseSvgDocument(xml);
    if (!svg) return xml;
    applyExportBackground(svg, { ...options, transparentBackground: options.transparentBackground === true });
    groupNodeForPaste(svg);
    return new global.XMLSerializer().serializeToString(svg);
  }

  function applyExportBackground(svg, options) {
    svg.querySelectorAll('[data-color-scheme-background="1"], [data-export-injected-background="1"]').forEach(node => node.remove());
    svg.style.removeProperty('background');
    svg.style.removeProperty('background-color');
    if (options.transparentBackground) return;
    const viewport = parseExportViewport(svg);
    const rect = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('data-export-injected-background', '1');
    rect.setAttribute('x', String(viewport.x));
    rect.setAttribute('y', String(viewport.y));
    rect.setAttribute('width', String(viewport.width));
    rect.setAttribute('height', String(viewport.height));
    rect.setAttribute('fill', options.backgroundColor || svg.getAttribute('data-color-scheme-bg-color')
      || (svg.getAttribute('data-color-scheme') === 'dark' ? '#000000' : '#ffffff'));
    svg.insertBefore(rect, svg.firstChild);
  }

  function formatExportNumber(value, precision = 6) {
    if (!Number.isFinite(value)) return '0';
    const rounded = Number(value.toFixed(precision));
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function readInlinePresentationValue(node, propertyName) {
    if (!node?.getAttribute) return null;
    const styleValues = {};
    applyStyleString(styleValues, node.getAttribute('style'));
    if (Object.prototype.hasOwnProperty.call(styleValues, propertyName)) {
      return styleValues[propertyName];
    }
    return node.getAttribute(propertyName);
  }

  function getPresentationParent(node) {
    if (!node) return null;
    if (node.parentElement) return node.parentElement;
    const parent = node.parentNode;
    return parent && typeof parent.getAttribute === 'function' ? parent : null;
  }

  function resolveComputedFontSizePx(node, fallback = 16) {
    const chain = [];
    const seen = new Set();
    let current = node;
    while (current && typeof current.getAttribute === 'function' && !seen.has(current)) {
      seen.add(current);
      chain.unshift(current);
      current = getPresentationParent(current);
    }
    let size = 16;
    chain.forEach(element => {
      const parsed = parsePresentationLengthSpec(readInlinePresentationValue(element, 'font-size'));
      if (!parsed || parsed.amount <= 0) return;
      const next = resolvePresentationLengthPx(parsed.amount, parsed.unit, size, true);
      if (Number.isFinite(next) && next > 0) size = next;
    });
    return Number.isFinite(size) && size > 0 ? size : fallback;
  }

  function parsePresentationLength(rawValue, node, propertyName = '') {
    const parsed = parsePresentationLengthSpec(rawValue);
    if (!parsed) return null;
    const fontSize = propertyName === 'font-size' ? 16 : resolveComputedFontSizePx(node, 16);
    const resolved = resolvePresentationLengthPx(
      parsed.amount,
      parsed.unit,
      fontSize,
      propertyName !== 'font-size'
    );
    return resolved !== null && Number.isFinite(resolved) ? resolved : null;
  }

  function resolveInheritedNumericPresentationValue(node, propertyName, fallback) {
    if (propertyName === 'font-size') {
      return resolveComputedFontSizePx(node, fallback);
    }
    let current = node;
    while (current && typeof current.getAttribute === 'function') {
      const raw = readInlinePresentationValue(current, propertyName);
      if (raw !== null && raw !== undefined && String(raw).trim() && String(raw).trim() !== 'inherit') {
        const parsed = parsePresentationLength(raw, current, propertyName);
        if (parsed !== null && Number.isFinite(parsed)) return parsed;
      }
      current = getPresentationParent(current);
    }
    return fallback;
  }

  function normalizeRelativeTextOffsetsForExport(svgNode) {
    const stats = { normalizedDy: 0 };
    if (!svgNode?.querySelectorAll) return stats;
    svgNode.querySelectorAll('text, tspan, textPath').forEach(node => {
      const rawDy = node.getAttribute('dy');
      if (!rawDy || !/em\b/i.test(rawDy)) return;
      const fontSize = resolveComputedFontSizePx(node, 16);
      const parts = rawDy.trim().split(/[\s,]+/g);
      const normalized = parts.map(part => {
        const match = part.match(/^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)em$/i);
        if (!match) return part;
        const value = Number.parseFloat(match[1]);
        return Number.isFinite(value) ? formatExportNumber(value * fontSize, 6) : part;
      });
      if (normalized.some((value, index) => value !== parts[index])) {
        node.setAttribute('dy', normalized.join(' '));
        stats.normalizedDy += 1;
      }
    });
    return stats;
  }

  function parseSimpleDashArray(rawValue) {
    if (!rawValue || String(rawValue).trim().toLowerCase() === 'none') return null;
    const values = String(rawValue).trim().split(/[\s,]+/g).map(Number.parseFloat);
    return values.length === 2 && values.every(Number.isFinite) ? values : null;
  }

  function replaceRoundCapZeroDashLinesForExport(svgNode) {
    const stats = { replacedLines: 0, emittedDots: 0 };
    if (!svgNode?.querySelectorAll) return stats;
    Array.from(svgNode.querySelectorAll('line')).forEach(line => {
      const dashArray = parseSimpleDashArray(readInlinePresentationValue(line, 'stroke-dasharray'));
      const lineCap = String(readInlinePresentationValue(line, 'stroke-linecap') || '').trim().toLowerCase();
      const dashOffset = Number.parseFloat(readInlinePresentationValue(line, 'stroke-dashoffset') || '0');
      if (!dashArray || Math.abs(dashArray[0]) > 1e-9 || dashArray[1] <= 0 || lineCap !== 'round') return;
      if (Number.isFinite(dashOffset) && Math.abs(dashOffset) > 1e-9) return;

      const x1 = Number.parseFloat(line.getAttribute('x1') || '0');
      const y1 = Number.parseFloat(line.getAttribute('y1') || '0');
      const x2 = Number.parseFloat(line.getAttribute('x2') || '0');
      const y2 = Number.parseFloat(line.getAttribute('y2') || '0');
      if (![x1, y1, x2, y2].every(Number.isFinite)) return;
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (!(length > 0)) return;

      const strokeWidth = resolveInheritedNumericPresentationValue(line, 'stroke-width', 1);
      const stroke = readInlinePresentationValue(line, 'stroke') || '#000000';
      const step = dashArray[1];
      const dotCount = Math.floor(length / step) + 1;
      const group = svgNode.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('data-export-dotted-line', 'true');
      group.setAttribute('data-export-object', 'dotted-line');
      ['id', 'transform', 'opacity', 'display', 'visibility', 'clip-path', 'mask', 'filter'].forEach(attr => {
        const value = line.getAttribute(attr);
        if (value !== null) group.setAttribute(attr, value);
      });
      const sourceClasses = String(line.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean);
      group.setAttribute('class', Array.from(new Set([...sourceClasses, 'graphitix-dotted-line'])).join(' '));

      const fillOpacity = readInlinePresentationValue(line, 'stroke-opacity');
      for (let index = 0; index < dotCount; index += 1) {
        const distance = Math.min(index * step, length);
        const ratio = distance / length;
        const circle = svgNode.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', formatExportNumber(x1 + ((x2 - x1) * ratio), 6));
        circle.setAttribute('cy', formatExportNumber(y1 + ((y2 - y1) * ratio), 6));
        circle.setAttribute('r', formatExportNumber(strokeWidth / 2, 6));
        circle.setAttribute('fill', stroke);
        if (fillOpacity !== null && fillOpacity !== undefined) circle.setAttribute('fill-opacity', fillOpacity);
        group.appendChild(circle);
      }
      line.parentNode?.replaceChild(group, line);
      stats.replacedLines += 1;
      stats.emittedDots += dotCount;
    });
    return stats;
  }

  function removeHiddenBoundaryLabelsForExport(svgNode) {
    if (!svgNode?.querySelectorAll) return 0;
    const roles = new Set(['graphTitle', 'xTitle', 'yTitle', 'zTitle']);
    let removed = 0;
    svgNode.querySelectorAll('text[data-font-role]').forEach(node => {
      const role = node.getAttribute('data-font-role');
      if (!roles.has(role)) return;
      const visibility = String(readInlinePresentationValue(node, 'visibility') || '').trim().toLowerCase();
      const display = String(readInlinePresentationValue(node, 'display') || '').trim().toLowerCase();
      const hidden = node.dataset?.fontHidden === 'true'
        || node.hasAttribute?.('hidden')
        || visibility === 'hidden'
        || display === 'none';
      if (hidden) {
        node.remove();
        removed += 1;
      }
    });
    return removed;
  }

  // Keep the live hit targets and labels independent. In static artwork each
  // axis is a compound stroke, scoped to its own panel, transform and paint.
  function combineAxisStrokes(svg) {
    const layers = new Map();
    const selector = [
      '[data-axis-presentation-layer="geometry"] > line',
      '[data-presentation-part="frame-extras"] > line:is([data-frame-edge="top"], [data-frame-edge="right"])',
      'line[data-upset-axis]', 'line[data-upset-axis-tick]',
      'line[data-axis-key][data-axis-line]', 'line[data-axis-key][data-axis-tick]'
    ].join(',');
    const paint = ['stroke', 'stroke-width', 'stroke-opacity', 'opacity', 'stroke-dasharray',
      'stroke-dashoffset', 'stroke-linecap', 'vector-effect', 'transform', 'clip-path', 'visibility', 'display'];
    for (const line of svg.querySelectorAll(selector)) {
      const parent = line.parentNode;
      // Cartesian rails carry an interaction key that their ticks don't need.
      const axis = parent.hasAttribute('data-axis-presentation-layer') ? null
        : line.getAttribute('data-axis-key') || line.getAttribute('data-frame-edge')
          || line.getAttribute('data-upset-axis') || line.getAttribute('data-upset-axis-tick');
      const style = {};
      for (const name of paint) {
        const value = line.style.getPropertyValue(name) || line.getAttribute(name);
        if (value) style[name] = value;
      }
      if (style.stroke === 'transparent' || style.stroke === 'none') continue;
      style['stroke-linecap'] ||= parent.getAttribute('stroke-linecap') || 'butt';
      if (!layers.has(parent)) layers.set(parent, new Map());
      const groups = layers.get(parent);
      const key = JSON.stringify([axis, ...paint.map(name => style[name])]);
      if (!groups.has(key)) groups.set(key, { style, lines: [] });
      groups.get(key).lines.push(line);
    }
    for (const groups of layers.values()) {
      for (const { style, lines } of groups.values()) {
        if (lines.length < 2) continue;
        const first = lines[0];
        const path = svg.ownerDocument.createElementNS(first.namespaceURI, 'path');
        path.setAttribute('fill', 'none');
        for (const [name, value] of Object.entries(style)) path.setAttribute(name, value);
        path.setAttribute('d', lines.map(line => {
          const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(name => line.getAttribute(name) || '0');
          return 'M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2;
        }).join(''));
        first.before(path);
        lines.forEach(line => line.remove());
      }
    }
  }

  function prepareSvgForExport(svgNode, contextLabel, options = {}) {
    if (!svgNode) {
      logDebug('prepareSvgForExport skipped', { contextLabel, reason: 'no svg node' });
      return null;
    }
    const counters = {
      namespaceAdded: 0,
      rootFontApplied: false,
      textFontApplied: 0,
      widthAttrNormalized: 0,
      heightAttrNormalized: 0,
      exportViewportApplied: 0,
      axisHandlesRemoved: 0,
      dendrogramOverlaysRemoved: 0,
      significanceOverlaysRemoved: 0,
      additionalLineOverlaysRemoved: 0,
      relativeTextOffsets: null,
      dottedLines: null,
      gridOverlaysRemoved: 0,
      editHighlightsRemoved: 0,
      exportIgnoredNodesRemoved: 0,
      transparentPaintsNormalized: 0,
      hiddenBoundaryLabelsRemoved: 0,
      scatterOptimization: null
    };
    try {
      const defaultFont = getDefaultFontFamily();
      if (svgNode.setAttribute) {
        // SVG nodes created with createElementNS already serialize with xmlns.
        // Only inject xmlns when the node is not in the SVG namespace.
        const hasSvgNamespace = svgNode.namespaceURI === 'http://www.w3.org/2000/svg';
        if (!hasSvgNamespace && !svgNode.getAttribute('xmlns')) {
          svgNode.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          counters.namespaceAdded += 1;
        }
        if (!svgNode.getAttribute('xmlns:xlink')) {
          svgNode.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
          counters.namespaceAdded += 1;
        }
        if (defaultFont && applyFontFamilyAttr(svgNode, defaultFont)) {
          counters.rootFontApplied = true;
        }
      }

      applyExportViewportSize(svgNode, options, counters);
      applyNumericAttrWithPx(svgNode, 'width', counters, 'widthAttrNormalized');
      applyNumericAttrWithPx(svgNode, 'height', counters, 'heightAttrNormalized');

      const textNodes = svgNode.querySelectorAll ? svgNode.querySelectorAll('text, tspan, textPath') : [];
      if (defaultFont) {
        textNodes.forEach(node => {
          applyFontFamilyAttr(node, defaultFont, counters, 'textFontApplied');
        });
      }

      // Rotation needs a viewport-sized pointer target only in the live scene.
      // Inkscape paints its transparent fill black when importing the SVG.
      svgNode.querySelectorAll('[data-plot3d-rotation-hit-surface="1"]').forEach(surface => surface.remove());
      counters.axisHandlesRemoved = removeAxisInteractionHandles(svgNode);
      counters.dendrogramOverlaysRemoved = removeDendrogramControlOverlays(svgNode);
      counters.significanceOverlaysRemoved = removeSignificanceControlOverlays(svgNode);
      counters.additionalLineOverlaysRemoved = removeAdditionalLineControlOverlays(svgNode);
      counters.relativeTextOffsets = normalizeRelativeTextOffsetsForExport(svgNode);
      counters.dottedLines = replaceRoundCapZeroDashLinesForExport(svgNode);
      counters.gridOverlaysRemoved = removeGridControlOverlays(svgNode);
      counters.editHighlightsRemoved = removeEditHighlightArtifacts(svgNode);
      counters.exportIgnoredNodesRemoved = removeExportIgnoredNodes(svgNode);
      counters.transparentPaintsNormalized = normalizeTransparentPaintsForExport(svgNode);
      combineAxisStrokes(svgNode);
      counters.hiddenBoundaryLabelsRemoved = removeHiddenBoundaryLabelsForExport(svgNode);
      if (typeof options.transparentBackground === 'boolean') {
        applyExportBackground(svgNode, { transparentBackground: true });
      } else if (svgNode.getAttribute('data-color-scheme') === 'dark') {
        applyExportBackground(svgNode, { transparentBackground: false });
      }

      // Apply scatter point optimization for large datasets
      counters.scatterOptimization = optimizeScatterPoints(svgNode, { contextLabel });

      // Sanitize SVG for static export: strip interactive metadata and optionally round numeric values
      try {
        const sanitizeStats = sanitizeSvgForStaticExport(svgNode, { precision: 3 });
        counters.sanitize = sanitizeStats || null;
      } catch (e) {
        console.error('exporter sanitizeSvgForStaticExport error', e);
      }

      logDebug('prepareSvgForExport applied', {
        contextLabel,
        defaultFont,
        textNodeCount: textNodes.length,
        counters
      });
    } catch (err) {
      console.error('exporter prepareSvgForExport error', err);
    }
    return counters;
  }

  function resolveElement(ref) {
    if (!ref || !doc) return null;
    if (typeof ref === 'string') {
      const trimmed = ref.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('#') && doc.getElementById) {
        const byId = doc.getElementById(trimmed.slice(1));
        if (byId) return byId;
      }
      try {
        return doc.querySelector(trimmed);
      } catch (err) {
        warn('resolveElement selector error', { selector: trimmed, error: err?.message });
        return null;
      }
    }
    return ref || null;
  }

  function computeSvgDimensions(svgEl, fallbackWidth = 800, fallbackHeight = 400) {
    if (!svgEl) {
      return { width: fallbackWidth, height: fallbackHeight };
    }
    const safeSvgLengthValue = length => {
      try {
        const value = Number(length?.baseVal?.value);
        return Number.isFinite(value) && value > 0 ? value : null;
      } catch (err) {
        return null;
      }
    };
    const viewBox = svgEl.viewBox?.baseVal;
    const widthAttr = svgEl.getAttribute?.('width');
    const heightAttr = svgEl.getAttribute?.('height');
    const widthFromAttr = parseDimension(widthAttr);
    const heightFromAttr = parseDimension(heightAttr);
    const rect = typeof svgEl.getBoundingClientRect === 'function' ? svgEl.getBoundingClientRect() : null;
    const rectWidth = rect?.width;
    const rectHeight = rect?.height;
    const widthCandidates = [
      rectWidth,
      widthFromAttr,
      svgEl.clientWidth,
      safeSvgLengthValue(svgEl.width),
      viewBox?.width,
      fallbackWidth
    ];
    const heightCandidates = [
      rectHeight,
      heightFromAttr,
      svgEl.clientHeight,
      safeSvgLengthValue(svgEl.height),
      viewBox?.height,
      fallbackHeight
    ];
    const width = widthCandidates.find(v => Number.isFinite(v) && v > 0) || fallbackWidth;
    const height = heightCandidates.find(v => Number.isFinite(v) && v > 0) || fallbackHeight;
    logDebug('computeSvgDimensions', {
      width,
      height,
      viewBoxWidth: viewBox?.width,
      viewBoxHeight: viewBox?.height,
      nodeId: svgEl.id || svgEl.getAttribute?.('data-name') || svgEl.tagName
    });
    return { width, height };
  }

  function resolveRasterDimensions(svgEl, xml, options = {}) {
    const fallbackDims = computeSvgDimensions(svgEl, options.fallbackWidth, options.fallbackHeight);
    const svgElement = parseSvgDocument(xml);
    const xmlDims = svgElement ? resolveSvgDimensions(svgElement, fallbackDims) : null;
    const width = Number(xmlDims?.width);
    const height = Number(xmlDims?.height);
    const resolvedWidth = Number.isFinite(width) && width > 0 ? width : fallbackDims.width;
    const resolvedHeight = Number.isFinite(height) && height > 0 ? height : fallbackDims.height;
    if (isDebugEnabled()) {
      const deltaWidth = Math.abs(resolvedWidth - fallbackDims.width);
      const deltaHeight = Math.abs(resolvedHeight - fallbackDims.height);
      if (deltaWidth > 0.5 || deltaHeight > 0.5) {
        console.debug('Debug: exporter raster dimensions adjusted', {
          contextLabel: options.contextLabel || null,
          width: resolvedWidth,
          height: resolvedHeight,
          fallbackWidth: fallbackDims.width,
          fallbackHeight: fallbackDims.height
        });
      }
    }
    return { width: resolvedWidth, height: resolvedHeight };
  }

  function blobToDataUrl(blob) {
    const Reader = global.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
    if (!Reader) {
      warn('blobToDataUrl missing FileReader', {});
      return Promise.resolve(null);
    }
    return new Promise((resolve, reject) => {
      const reader = new Reader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = err => reject(err);
      reader.readAsDataURL(blob);
    });
  }

  function computeCombinedBBox(nodes) {
    if (!Array.isArray(nodes) || nodes.length === 0) return null;
    let bounds = null;
    nodes.forEach(node => {
      let box = null;
      try {
        box = typeof node?.getBBox === 'function' ? node.getBBox() : null;
      } catch (err) {
        debugLog('combineBBox getBBox error', { error: err?.message });
      }
      if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y) || !Number.isFinite(box.width) || !Number.isFinite(box.height)) {
        return;
      }
      if (!bounds) {
        bounds = { x: box.x, y: box.y, width: box.width, height: box.height };
        return;
      }
      const minX = Math.min(bounds.x, box.x);
      const minY = Math.min(bounds.y, box.y);
      const maxX = Math.max(bounds.x + bounds.width, box.x + box.width);
      const maxY = Math.max(bounds.y + bounds.height, box.y + box.height);
      bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    });
    return bounds;
  }

  function inflateBox(box, padding = 0) {
    const pad = Number.isFinite(padding) ? Math.max(0, padding) : 0;
    const width = Math.max(1, (box?.width ?? 0) + pad * 2);
    const height = Math.max(1, (box?.height ?? 0) + pad * 2);
    return {
      x: (box?.x ?? 0) - pad,
      y: (box?.y ?? 0) - pad,
      width,
      height
    };
  }

  function collectDefs(svgEl) {
    if (!svgEl || typeof svgEl.querySelectorAll !== 'function') return [];
    const defs = svgEl.querySelectorAll('defs');
    return Array.from(defs || []);
  }

  function collectCanvasNodes(node) {
    if (!node) return [];
    const nodes = [];
    const tag = String(node.tagName || '').toLowerCase();
    if (tag === 'canvas') {
      nodes.push(node);
    }
    if (typeof node.querySelectorAll === 'function') {
      nodes.push(...Array.from(node.querySelectorAll('canvas')));
    }
    return nodes;
  }

  function hydrateCanvasBitmapsInClone(sourceNode, cloneNode) {
    if (!sourceNode || !cloneNode) return;
    const sourceCanvases = collectCanvasNodes(sourceNode);
    if (!sourceCanvases.length) return;
    const cloneCanvases = collectCanvasNodes(cloneNode);
    const count = Math.min(sourceCanvases.length, cloneCanvases.length);
    for (let i = 0; i < count; i += 1) {
      const sourceCanvas = sourceCanvases[i];
      const cloneCanvas = cloneCanvases[i];
      if (!sourceCanvas || !cloneCanvas || typeof sourceCanvas.toDataURL !== 'function') {
        continue;
      }
      let dataUrl = '';
      try {
        dataUrl = sourceCanvas.toDataURL('image/png');
      } catch (err) {
        debugLog('buildHybridSvg canvas bitmap copy skipped', { error: err?.message });
        continue;
      }
      if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        continue;
      }
      const ownerDoc = cloneCanvas.ownerDocument || doc;
      const img = ownerDoc?.createElement ? ownerDoc.createElement('img') : null;
      if (!img || !cloneCanvas.parentNode) {
        continue;
      }
      img.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
      img.setAttribute('src', dataUrl);
      img.setAttribute('width', cloneCanvas.getAttribute('width') || String(sourceCanvas.width || 1));
      img.setAttribute('height', cloneCanvas.getAttribute('height') || String(sourceCanvas.height || 1));
      const style = cloneCanvas.getAttribute('style');
      if (style) {
        img.setAttribute('style', style);
      }
      img.style.display = cloneCanvas.style?.display || 'block';
      img.style.width = cloneCanvas.style?.width || `${sourceCanvas.width || 1}px`;
      img.style.height = cloneCanvas.style?.height || `${sourceCanvas.height || 1}px`;
      img.style.background = cloneCanvas.style?.background || 'transparent';
      img.style.pointerEvents = 'none';
      cloneCanvas.parentNode.replaceChild(img, cloneCanvas);
    }
  }

  async function buildHybridSvg(svgEl, options = {}) {
    if (!svgEl) {
      logDebug('buildHybridSvg skipped', { contextLabel: options.contextLabel, reason: 'no element' });
      return null;
    }
    const layers = Array.isArray(options.layers) ? options.layers : [];
    if (!layers.length) {
      logDebug('buildHybridSvg skipped', { contextLabel: options.contextLabel, reason: 'no layers' });
      return null;
    }
    const baseDoc = svgEl.ownerDocument || doc;
    const NS = 'http://www.w3.org/2000/svg';
    const defsTemplates = collectDefs(svgEl);
    const paddingDefault = Number.isFinite(options.padding) ? Math.max(0, options.padding) : 0;
    const scaleDefault = Number.isFinite(options.rasterScale) && options.rasterScale > 0 ? options.rasterScale : 1;
    // Use pngScale for higher resolution raster output in hybrid SVG
    const pngScaleDefault = Number.isFinite(options.pngScale) && options.pngScale > 0 ? options.pngScale : DEFAULT_PNG_SCALE;
    const hybridSvg = typeof svgEl.cloneNode === 'function' ? svgEl.cloneNode(true) : null;
    if (hybridSvg && typeof Shared.exportProjection?.attachSource === 'function') {
      Shared.exportProjection.attachSource(hybridSvg, svgEl);
    }
    if (!hybridSvg) {
      warn('buildHybridSvg clone failed', { contextLabel: options.contextLabel });
      return null;
    }
    const layerSummaries = [];
    for (const layer of layers) {
      const selector = typeof layer?.selector === 'string' ? layer.selector : '';
      if (!selector) {
        warn('buildHybridSvg layer missing selector', { contextLabel: options.contextLabel });
        continue;
      }
      let targets = [];
      try {
        targets = Array.from(svgEl.querySelectorAll(selector));
      } catch (err) {
        warn('buildHybridSvg selector error', { contextLabel: options.contextLabel, selector, error: err?.message });
        continue;
      }
      if (!targets.length) {
        debugLog('buildHybridSvg layer empty', { contextLabel: options.contextLabel, selector });
        continue;
      }
      const bbox = computeCombinedBBox(targets);
      if (!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height) || bbox.width <= 0 || bbox.height <= 0) {
        warn('buildHybridSvg invalid bbox', { contextLabel: options.contextLabel, selector });
        continue;
      }
      const padding = Number.isFinite(layer.padding) ? Math.max(0, layer.padding) : paddingDefault;
      const scale = Number.isFinite(layer.scale) && layer.scale > 0 ? layer.scale : scaleDefault;
      const layerPngScale = Number.isFinite(layer.pngScale) && layer.pngScale > 0 ? layer.pngScale : pngScaleDefault;
      const padded = inflateBox(bbox, padding);
      const rasterSvg = baseDoc?.createElementNS ? baseDoc.createElementNS(NS, 'svg') : null;
      if (!rasterSvg) {
        warn('buildHybridSvg raster svg unavailable', { contextLabel: options.contextLabel });
        break;
      }
      rasterSvg.setAttribute('xmlns', NS);
      rasterSvg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
      rasterSvg.setAttribute('viewBox', `${padded.x} ${padded.y} ${padded.width} ${padded.height}`);
      rasterSvg.setAttribute('width', String(Math.max(1, padded.width * scale)));
      rasterSvg.setAttribute('height', String(Math.max(1, padded.height * scale)));
      defsTemplates.forEach(def => {
        try {
          rasterSvg.appendChild(def.cloneNode(true));
        } catch (err) {
          debugLog('buildHybridSvg defs clone error', { error: err?.message });
        }
      });
      const layerGroup = baseDoc.createElementNS(NS, 'g');
      const label = layer?.label || selector;
      layerGroup.setAttribute('data-export-raster-source', label);
      targets.forEach(node => {
        try {
          const clone = node.cloneNode(true);
          hydrateCanvasBitmapsInClone(node, clone);
          layerGroup.appendChild(clone);
        } catch (err) {
          debugLog('buildHybridSvg node clone error', { error: err?.message });
        }
      });
      rasterSvg.appendChild(layerGroup);
      const pngBlob = await svgElementToPngBlob(rasterSvg, {
        fallbackWidth: padded.width * scale,
        fallbackHeight: padded.height * scale,
        contextLabel: `${options.contextLabel || 'hybrid-svg'}-${label}`,
        dpi: options.dpi,
        dpiX: options.dpiX,
        dpiY: options.dpiY,
        pngScale: layerPngScale
      });
      if (!pngBlob) {
        warn('buildHybridSvg raster blob missing', { contextLabel: options.contextLabel, label });
        continue;
      }
      const dataUrl = await blobToDataUrl(pngBlob).catch(err => {
        warn('buildHybridSvg dataurl error', { contextLabel: options.contextLabel, error: err?.message });
        return null;
      });
      if (!dataUrl) {
        continue;
      }
      const imageNode = baseDoc.createElementNS(NS, 'image');
      imageNode.setAttribute('x', String(padded.x));
      imageNode.setAttribute('y', String(padded.y));
      imageNode.setAttribute('width', String(padded.width));
      imageNode.setAttribute('height', String(padded.height));
      imageNode.setAttribute('preserveAspectRatio', 'none');
      imageNode.setAttribute('data-export-raster', label);
      imageNode.setAttributeNS('http://www.w3.org/1999/xlink', 'href', dataUrl);
      imageNode.setAttribute('href', dataUrl);
      const cloneTargets = Array.from(hybridSvg.querySelectorAll(selector));
      const parent = cloneTargets[0]?.parentNode || hybridSvg;
      parent.insertBefore(imageNode, cloneTargets[0] || null);
      cloneTargets.forEach(node => {
        if (node?.parentNode) {
          node.parentNode.removeChild(node);
        }
      });
      layerSummaries.push({
        label,
        selector,
        nodeCount: targets.length,
        bbox,
        paddedBBox: padded,
        scale,
        pngScale: layerPngScale,
        pngBytes: pngBlob.size
      });
    }
    if (!layerSummaries.length) {
      warn('buildHybridSvg no layers rasterized', { contextLabel: options.contextLabel });
      return null;
    }
    debugLog('buildHybridSvg complete', { contextLabel: options.contextLabel, layers: layerSummaries });
    return { svg: hybridSvg, layers: layerSummaries };
  }

  async function buildHybridSvgExportPayload(svgEl, options = {}) {
    const hybrid = await buildHybridSvg(svgEl, options);
    if (!hybrid?.svg) {
      return null;
    }
    const contextLabel = options.contextLabel || 'hybrid-svg';
    const baseName = options.fileName || `${options.baseFileName || 'chart'}${options.fileNameSuffix || '-hybrid'}`;
    const xml = svgToXml(hybrid.svg, `${contextLabel}-xml`, options);
    if (!xml) {
      return null;
    }
    const payload = buildSvgExportPayload(xml, {
      fileName: baseName,
      contextLabel: `${contextLabel}-payload`,
      includeHtmlPreview: options.includeHtmlPreview !== false
    });
    if (payload) {
      payload.layers = hybrid.layers;
    }
    return payload;
  }

  function getSerializeFn() {
    if (typeof Shared.serializeCleanSVG === 'function') {
      return Shared.serializeCleanSVG;
    }
    if (typeof global.serializeCleanSVG === 'function') {
      return global.serializeCleanSVG;
    }
    const Serializer = global.XMLSerializer || (typeof XMLSerializer !== 'undefined' ? XMLSerializer : null);
    const serializer = Serializer ? new Serializer() : null;
    return svgEl => serializer ? serializer.serializeToString(svgEl) : '';
  }

  // Groups all drawable children into a single <g> so paste into Inkscape keeps them together.
  // Keeps <defs>, <title>, <desc> at the top level, and wraps everything else.
  // Keeps the grouping lightweight so stroke widths render identically between preview and export.
  function groupNodeForPaste(svgEl, opts = {}) {
    if (!svgEl || typeof svgEl.querySelectorAll !== 'function') return { grouped: false, moved: 0, group: null };
    // Opt-out flag if you ever want to disable this quickly.
    const enabled = opts.enabled ?? (Shared?.exporter?.GROUP_FOR_PASTE ?? true);
    if (!enabled) return { grouped: false, moved: 0, group: null };

    // Reuse only the canonical wrapper. A pre-existing graph group may carry its
    // own identity/transform and therefore still needs an outer paste wrapper.
    const topGroups = Array.from(svgEl.children).filter(n => n.tagName && n.tagName.toLowerCase() === 'g');
    const nonMeta = Array.from(svgEl.children).filter(n => !/^(defs|title|desc)$/i.test(n.tagName || ''));
    if (topGroups.length === 1
      && nonMeta.length === 1
      && topGroups[0] === nonMeta[0]
      && topGroups[0].getAttribute('id') === 'export-group') {
      logDebug('groupNodeForPaste skipped existing top-level group', { moved: 0 });
      return { grouped: false, moved: 0, group: topGroups[0] };
    }

    nonMeta.filter(node => node.getAttribute('id') === 'export-group').forEach(node => node.removeAttribute('id'));
    const g = svgEl.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', 'export-group');

    let moved = 0;
    // Move every child except defs/title/desc into the group, preserving order
    const toMove = Array.from(svgEl.childNodes).filter(n => {
      const t = (n.tagName || '').toLowerCase();
      return !(t === 'defs' || t === 'title' || t === 'desc');
    });
    toMove.forEach(n => {
      g.appendChild(n); // this removes from svgEl
      moved += 1;
    });

    // Insert group at end so defs stay first
    svgEl.appendChild(g);

    logDebug('groupNodeForPaste complete', { moved, hasDefs: !!svgEl.querySelector('defs') });
    return { grouped: true, moved, group: g };
  }

  function materializePhysicalProjectionForPaste(svgEl, exportGroup, appliedProjection, logicalViewBox) {
    const physicalWidth = Number(appliedProjection?.physical?.width);
    const physicalHeight = Number(appliedProjection?.physical?.height);
    if (!svgEl?.setAttribute
      || !exportGroup?.setAttribute
      || !logicalViewBox
      || !(physicalWidth > 0)
      || !(physicalHeight > 0)) {
      return null;
    }

    const matrix = computeViewBoxMatrix(svgEl, physicalWidth, physicalHeight, logicalViewBox);
    const matrixText = `matrix(${matrix.map(value => roundCoord(value, 6)).join(' ')})`;
    const existingTransform = String(exportGroup.getAttribute('transform') || '').trim();
    exportGroup.setAttribute('transform', existingTransform ? `${matrixText} ${existingTransform}` : matrixText);
    exportGroup.setAttribute('data-export-physical-projection', 'materialized');

    svgEl.setAttribute('viewBox', `0 0 ${roundCoord(physicalWidth, 6)} ${roundCoord(physicalHeight, 6)}`);
    svgEl.setAttribute('data-export-logical-view-box', [
      logicalViewBox.minX,
      logicalViewBox.minY,
      logicalViewBox.width,
      logicalViewBox.height
    ].map(value => roundCoord(value, 6)).join(' '));

    return { matrix, physicalWidth, physicalHeight };
  }


  function svgToXml(svgEl, contextLabel, options = {}) {
    if (!svgEl) {
      logDebug('svgToXml skipped', { contextLabel, reason: 'no element' });
      return '';
    }
    try {
      const serialize = getSerializeFn();
      const canUseOptions = serialize === Shared.serializeCleanSVG || serialize === global.serializeCleanSVG;
      const projectionApi = Shared.exportProjection;
      const projection = typeof projectionApi?.resolve === 'function'
        ? projectionApi.resolve(svgEl, {
            ...options,
            contextLabel
          })
        : null;
      let xml = '';
      let prepStats = null;

      const displayDimensions = projection?.physical || (() => {
        if (!svgEl || typeof svgEl.getBoundingClientRect !== 'function') {
          return null;
        }
        const rect = svgEl.getBoundingClientRect();
        if (!Number.isFinite(rect?.width) || !Number.isFinite(rect?.height)) {
          return null;
        }
        if (rect.width <= 0 || rect.height <= 0) {
          return null;
        }
        return { width: rect.width, height: rect.height };
      })();

      const runPrepare = node => {
        try {
          hydrateCanvasBitmapsInClone(svgEl, node);
          prepStats = prepareSvgForExport(node, contextLabel, { ...options, displayDimensions }) || null;
          const grp = groupNodeForPaste(node, { enabled: Shared?.exporter?.GROUP_FOR_PASTE ?? true });
          let exportViewBox = null;
          if (shouldExpandExportViewBox(node)) {
            const bboxTarget = resolveExportBBoxTarget(node);
            exportViewBox = measureExportViewBox(node, { padding: resolveExportViewBoxPadding(), contextLabel, bboxTarget });
            if (exportViewBox && node?.setAttribute) {
              node.setAttribute('viewBox', `${exportViewBox.minX} ${exportViewBox.minY} ${exportViewBox.width} ${exportViewBox.height}`);
              debugLog('svgToXml export viewBox applied', { contextLabel, viewBox: exportViewBox });
            }
          }
          if (projection && typeof projectionApi?.applyToSvg === 'function') {
            const targetViewBox = exportViewBox || projectionApi.resolveViewBox?.(node) || projection.logicalViewBox;
            const applied = projectionApi.applyToSvg(node, projection, {
              viewBox: targetViewBox
            });
            if (applied) {
              materializePhysicalProjectionForPaste(node, grp.group, applied, targetViewBox);
              debugLog('svgToXml physical projection applied', {
                contextLabel,
                width: applied.physical?.width,
                height: applied.physical?.height,
                authority: applied.ownerFrame?.authority || null
              });
            }
          }
          if (typeof options.transparentBackground === 'boolean') {
            applyExportBackground(node, options);
            // Include the viewport background without inheriting inner projection transforms.
            groupNodeForPaste(node);
          }
          logDebug('svgToXml group-for-paste', { contextLabel, grouped: grp.grouped, moved: grp.moved });
        } catch (prepErr) {
          console.error('exporter svgToXml prepare error', prepErr);
        }
      };

      if (canUseOptions) {
        xml = serialize(svgEl, { beforeSanitize: runPrepare });
      } else {
        const clone = typeof svgEl.cloneNode === 'function' ? svgEl.cloneNode(true) : svgEl;
        if (clone === svgEl) {
          logDebug('svgToXml using original element clone fallback', { contextLabel });
        }
        runPrepare(clone);
        xml = serialize(clone);
      }
      logDebug('svgToXml complete', { contextLabel, length: xml?.length || 0, prepareStats: prepStats });
      return xml;
    } catch (err) {
      console.error('exporter svgToXml error', err);
      return '';
    }
  }

  function ensureSvgFileName(name) {
    const base = typeof name === 'string' ? name.trim() : '';
    if (!base) {
      console.debug('Debug: exporter ensureSvgFileName fallback', { provided: name }); // Debug: filename fallback trace
      return 'chart.svg';
    }
    const lower = base.toLowerCase();
    if (lower.endsWith('.svg')) {
      return base;
    }
    return `${base}.svg`;
  }

  function escapeHtmlAttr(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function buildSvgExportPayload(xml, options = {}) {
    if (!xml) {
      logDebug('buildSvgExportPayload skipped', { contextLabel: options.contextLabel, reason: 'no xml' });
      return null;
    }
    const { fileName = 'chart.svg', contextLabel = 'svg-export', includeHtmlPreview = true } = options;
    const safeName = ensureSvgFileName(fileName);
    const mime = `${SVG_MIME_TYPE};charset=utf-8`;
    const FileCtor = global.File || (typeof File !== 'undefined' ? File : null);
    const BlobCtor = global.Blob || (typeof Blob !== 'undefined' ? Blob : null);
    let svgBlob = null;
    if (FileCtor) {
      try {
        svgBlob = new FileCtor([xml], safeName, { type: mime });
        console.debug('Debug: exporter buildSvgExportPayload file created', { contextLabel, name: safeName, size: svgBlob.size }); // Debug: svg file payload trace
      } catch (err) {
        console.debug('Debug: exporter buildSvgExportPayload file fallback', { contextLabel, error: err?.message }); // Debug: svg file fallback trace
      }
    }
    if (!svgBlob && BlobCtor) {
      svgBlob = new BlobCtor([xml], { type: mime });
      console.debug('Debug: exporter buildSvgExportPayload blob created', { contextLabel, size: svgBlob?.size || 0 }); // Debug: svg blob payload trace
    }
    if (!svgBlob) {
      warn('buildSvgExportPayload blob unavailable', { contextLabel });
      return null;
    }
    const clipboardMap = { [SVG_MIME_TYPE]: svgBlob };
    if (BlobCtor) {
      try {
        clipboardMap['text/plain'] = new BlobCtor([xml], { type: 'text/plain' });
      } catch (err) {
        warn('buildSvgExportPayload text blob error', { contextLabel, error: err?.message });
      }
    } else {
      warn('buildSvgExportPayload text blob skipped', { contextLabel });
    }
    if (includeHtmlPreview && BlobCtor) {
      try {
        const encoded = encodeURIComponent(xml);
        const alt = escapeHtmlAttr(safeName);
        const html = `<img src="data:${SVG_MIME_TYPE};charset=utf-8,${encoded}" alt="${alt}">`;
        clipboardMap['text/html'] = new BlobCtor([html], { type: 'text/html' });
      } catch (err) {
        warn('buildSvgExportPayload html blob error', { contextLabel, error: err?.message });
      }
    }
    logDebug('buildSvgExportPayload ready', {
      contextLabel,
      fileName: safeName,
      includeHtmlPreview,
      xmlLength: xml.length,
      mapTypes: Object.keys(clipboardMap)
    });
    return { fileName: safeName, svgBlob, clipboardMap };
  }

  function buildRasterClipboardWrapperXml(dataUrl, width, height) {
    const physicalWidth = Number(width);
    const physicalHeight = Number(height);
    if (!dataUrl || !(physicalWidth > 0) || !(physicalHeight > 0)) return '';
    const widthText = roundCoord(physicalWidth, 6);
    const heightText = roundCoord(physicalHeight, 6);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthText}" height="${heightText}" viewBox="0 0 ${widthText} ${heightText}" preserveAspectRatio="none" data-export-physical-width-px="${widthText}" data-export-physical-height-px="${heightText}" data-export-css-dpi="${CSS_EXPORT_DPI}" data-clipboard-raster-wrapper="1"><g id="export-group"><image x="0" y="0" width="${widthText}" height="${heightText}" preserveAspectRatio="none" href="${escapeHtmlAttr(dataUrl)}" /></g></svg>`;
  }

  function buildRasterClipboardHtml(dataUrl, width, height) {
    const physicalWidth = Number(width);
    const physicalHeight = Number(height);
    if (!dataUrl || !(physicalWidth > 0) || !(physicalHeight > 0)) return '';
    const widthText = roundCoord(physicalWidth, 6);
    const heightText = roundCoord(physicalHeight, 6);
    return `<img src="${escapeHtmlAttr(dataUrl)}" width="${widthText}" height="${heightText}" style="width:${widthText}px;height:${heightText}px">`;
  }

  async function buildPngClipboardPayloadFromSvgString(xml, options = {}) {
    const projected = normalizeSvgStringProjection(xml, options);
    const projectedXml = projected.xml || xml;
    const width = projected.width > 0 ? projected.width : Number(options.width);
    const height = projected.height > 0 ? projected.height : Number(options.height);
    if (!projectedXml || !(width > 0) || !(height > 0)) return null;

    const highResolutionScale = Number.isFinite(options.pngScale) && options.pngScale > 0
      ? options.pngScale
      : DEFAULT_PNG_SCALE;
    const rasterOptions = {
      ...options,
      width,
      height,
      fallbackWidth: width,
      fallbackHeight: height
    };
    const highResolutionPngPromise = svgStringToPngBlob(projectedXml, {
      ...rasterOptions,
      pngScale: highResolutionScale,
      contextLabel: `${options.contextLabel || 'png-copy'}-high-resolution`
    });
    if (isFirefoxBrowser()) {
      const highResolutionPng = await highResolutionPngPromise;
      if (!highResolutionPng) return null;
      const dataUrl = await blobToDataUrl(highResolutionPng);
      const clipboardHtml = buildRasterClipboardHtml(dataUrl, width, height);
      if (!clipboardHtml) return null;
      return {
        clipboardMap: {
          'image/png': highResolutionPng,
          'text/html': new Blob([clipboardHtml], { type: 'text/html' })
        },
        highResolutionPng,
        width,
        height
      };
    }

    const [highResolutionPng, fallbackPng] = await Promise.all([
      highResolutionPngPromise,
      svgStringToPngBlob(projectedXml, {
        ...rasterOptions,
        pngScale: CLIPBOARD_PNG_FALLBACK_SCALE,
        contextLabel: `${options.contextLabel || 'png-copy'}-fallback`
      })
    ]);
    if (!highResolutionPng || !fallbackPng) return null;

    const dataUrl = await blobToDataUrl(highResolutionPng);
    const wrapperXml = buildRasterClipboardWrapperXml(dataUrl, width, height);
    if (!wrapperXml) return null;
    const wrapperPayload = buildSvgExportPayload(wrapperXml, {
      fileName: `${options.fileName || 'chart'}-clipboard.png.svg`,
      contextLabel: `${options.contextLabel || 'png-copy'}-wrapper`,
      includeHtmlPreview: true
    });
    if (!wrapperPayload) return null;
    return {
      ...wrapperPayload,
      clipboardMap: {
        [SVG_MIME_TYPE]: wrapperPayload.svgBlob,
        'image/png': fallbackPng,
        'text/plain': wrapperPayload.clipboardMap['text/plain'],
        'text/html': wrapperPayload.clipboardMap['text/html']
      },
      highResolutionPng,
      fallbackPng,
      width,
      height
    };
  }

  async function renderSvgStringToCanvas(xml, options = {}) {
    const { width, height, fallbackWidth = 800, fallbackHeight = 400, contextLabel } = options;
    // Apply the format-selected raster scale.
    const pngScale = Number.isFinite(options.pngScale) && options.pngScale > 0 ? options.pngScale : DEFAULT_RASTER_SCALE;
    if (!xml) {
      logDebug('renderSvgStringToCanvas skipped', { contextLabel, reason: 'empty xml' });
      return null;
    }
    if (!global.Image || !doc?.createElement) {
      warn('renderSvgStringToCanvas unsupported', { contextLabel });
      return null;
    }
    const img = new Image();
    const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    const loadPromise = new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = err => reject(err || new Error('image decode error'));
    });
    img.src = svgUrl;
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch (err) {
        console.error('exporter renderSvg decode error', err);
        try {
          await loadPromise;
        } catch (loadErr) {
          console.error('exporter renderSvg image load error', loadErr);
          return null;
        }
      }
    } else {
      try {
        await loadPromise;
      } catch (err) {
        console.error('exporter renderSvg image load error', err);
        return null;
      }
    }
    const resolvedWidth = Number.isFinite(width) && width > 0 ? width : (img.width || fallbackWidth);
    const resolvedHeight = Number.isFinite(height) && height > 0 ? height : (img.height || fallbackHeight);
    // Scale the canvas for higher resolution output
    const scaledWidth = Math.round(resolvedWidth * pngScale);
    const scaledHeight = Math.round(resolvedHeight * pngScale);
    const canvas = doc.createElement('canvas');
    canvas.width = scaledWidth;
    canvas.height = scaledHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      warn('renderSvgStringToCanvas missing context', { contextLabel });
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    // Apply scale transform for drawing
    ctx.scale(pngScale, pngScale);
    if (options.backgroundColor) {
      const parsed = parseCssColor(options.backgroundColor);
      if (parsed?.css) {
        ctx.save();
        ctx.fillStyle = parsed.css;
        ctx.fillRect(0, 0, resolvedWidth, resolvedHeight);
        ctx.restore();
      }
    }
    ctx.drawImage(img, 0, 0, resolvedWidth, resolvedHeight);
    if (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
      console.debug('Debug: exporter renderSvgStringToCanvas ready', {
        contextLabel,
        width: resolvedWidth,
        height: resolvedHeight,
        scaledWidth,
        scaledHeight,
        pngScale
      });
    }
    const release = () => {
      canvas.width = 0;
      canvas.height = 0;
    };
    return { canvas, width: scaledWidth, height: scaledHeight, logicalWidth: resolvedWidth, logicalHeight: resolvedHeight, pngScale, release };
  }

  function resolveDpiValue(value) {
    const numeric = Number.parseFloat(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 96;
  }

  function toPixelsPerMeter(dpi) {
    const resolved = resolveDpiValue(dpi);
    return Math.max(1, Math.round(resolved / 0.0254));
  }

  function resolveRenderedRasterDpi(rendered) {
    const logicalWidth = Number(rendered?.logicalWidth);
    const logicalHeight = Number(rendered?.logicalHeight);
    const width = Number(rendered?.width);
    const height = Number(rendered?.height);
    return {
      x: logicalWidth > 0 && width > 0 ? (width / logicalWidth) * CSS_EXPORT_DPI : CSS_EXPORT_DPI,
      y: logicalHeight > 0 && height > 0 ? (height / logicalHeight) * CSS_EXPORT_DPI : CSS_EXPORT_DPI
    };
  }

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit += 1) {
        const mask = -(crc & 1);
        crc = (crc >>> 1) ^ (0xEDB88320 & mask);
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function buildPngResolutionChunk(dpiX, dpiY) {
    const dataLength = 9;
    const chunk = new Uint8Array(4 + 4 + dataLength + 4);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, dataLength, false);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
    view.setUint32(8, toPixelsPerMeter(dpiX), false);
    view.setUint32(12, toPixelsPerMeter(dpiY), false);
    chunk[16] = 1; // pixels per metre
    view.setUint32(17, crc32(chunk.subarray(4, 17)), false);
    return chunk;
  }

  async function readBlobArrayBuffer(blob) {
    if (!blob) return null;
    if (typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer();
    }
    const Reader = global.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
    if (!Reader) return null;
    return new Promise((resolve, reject) => {
      const reader = new Reader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Failed to read Blob'));
      reader.readAsArrayBuffer(blob);
    });
  }

  async function rewritePngResolution(blob, dpiX, dpiY) {
    if (!blob || typeof Blob !== 'function') {
      return blob || null;
    }
    let bytes;
    try {
      const buffer = await readBlobArrayBuffer(blob);
      if (!buffer) return blob;
      bytes = new Uint8Array(buffer);
    } catch (err) {
      warn('rewritePngResolution read failed', { error: err?.message });
      return blob;
    }
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || signature.some((value, index) => bytes[index] !== value)) {
      return blob;
    }
    const replacement = buildPngResolutionChunk(dpiX, dpiY);
    const chunks = [bytes.subarray(0, 8)];
    let offset = 8;
    let inserted = false;
    while (offset + 12 <= bytes.length) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.byteLength - offset);
      const length = view.getUint32(0, false);
      const chunkEnd = offset + 12 + length;
      if (chunkEnd > bytes.length) {
        return blob;
      }
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      if (type === 'pHYs') {
        if (!inserted) {
          chunks.push(replacement);
          inserted = true;
        }
      } else {
        chunks.push(bytes.subarray(offset, chunkEnd));
        if (type === 'IHDR' && !inserted) {
          chunks.push(replacement);
          inserted = true;
        }
      }
      offset = chunkEnd;
    }
    if (!inserted || offset !== bytes.length) {
      return blob;
    }
    try {
      return new Blob(chunks, { type: 'image/png' });
    } catch (err) {
      warn('rewritePngResolution blob failed', { error: err?.message });
      return blob;
    }
  }

  function createDibFromCanvas(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    const width = canvas.width | 0;
    const height = canvas.height | 0;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, width, height);
    } catch (err) {
      console.error('exporter createDibFromCanvas imageData error', err);
      return null;
    }
    const src = imageData.data;
    const rowStride = width * 4;
    const dest = new Uint8Array(rowStride * height);
    const bg = options.backgroundColor ? parseCssColor(options.backgroundColor) : null;
    const bgR = bg?.r ?? 255;
    const bgG = bg?.g ?? 255;
    const bgB = bg?.b ?? 255;
    const applyBackground = !!bg && bg.a > 0;
    for (let y = 0; y < height; y += 1) {
      const srcOffset = y * rowStride;
      const destOffset = (height - 1 - y) * rowStride;
      for (let x = 0; x < rowStride; x += 4) {
        const sIndex = srcOffset + x;
        const dIndex = destOffset + x;
        if (applyBackground) {
          const alpha = src[sIndex + 3] / 255;
          const inv = 1 - alpha;
          const r = Math.round(src[sIndex] * alpha + bgR * inv);
          const g = Math.round(src[sIndex + 1] * alpha + bgG * inv);
          const b = Math.round(src[sIndex + 2] * alpha + bgB * inv);
          dest[dIndex] = b;
          dest[dIndex + 1] = g;
          dest[dIndex + 2] = r;
          dest[dIndex + 3] = 255;
        } else {
          dest[dIndex] = src[sIndex + 2];
          dest[dIndex + 1] = src[sIndex + 1];
          dest[dIndex + 2] = src[sIndex];
          dest[dIndex + 3] = src[sIndex + 3];
        }
      }
    }
    const headerBuffer = new ArrayBuffer(40);
    const header = new DataView(headerBuffer);
    header.setUint32(0, 40, true);
    header.setInt32(4, width, true);
    header.setInt32(8, height, true);
    header.setUint16(12, 1, true);
    header.setUint16(14, 32, true);
    header.setUint32(16, 0, true);
    header.setUint32(20, dest.byteLength, true);
    const ppmX = toPixelsPerMeter(options.dpiX || options.dpi);
    const ppmY = toPixelsPerMeter(options.dpiY || options.dpi);
    header.setInt32(24, ppmX, true);
    header.setInt32(28, ppmY, true);
    header.setUint32(32, 0, true);
    header.setUint32(36, 0, true);
    if (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
      console.debug('Debug: exporter createDibFromCanvas', { width, height, ppmX, ppmY });
    }
    return {
      width,
      height,
      headerBytes: new Uint8Array(headerBuffer),
      pixelBytes: dest
    };
  }

  function canvasToEmfBlob(canvas, options = {}) {
    if (!canvas || typeof Blob !== 'function') {
      return null;
    }
    const dib = createDibFromCanvas(canvas, options);
    if (!dib) {
      return null;
    }
    const { width, height, headerBytes, pixelBytes } = dib;
    const dibHeaderSize = headerBytes.byteLength;
    const dibBitsSize = pixelBytes.byteLength;
    const stretchRecordSize = 80 + dibHeaderSize + dibBitsSize;
    const eofRecordSize = 20;
    const headerSize = 108;
    const totalSize = headerSize + stretchRecordSize + eofRecordSize;
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    let offset = 0;
    const dpiX = resolveDpiValue(options.dpiX || options.dpi);
    const dpiY = resolveDpiValue(options.dpiY || options.dpi);
    const frameWidth = Math.round((width * 2540) / dpiX);
    const frameHeight = Math.round((height * 2540) / dpiY);
    const mmWidth = Math.round((width * 25.4) / dpiX);
    const mmHeight = Math.round((height * 25.4) / dpiY);
    const microWidth = Math.round((width * 25400) / dpiX);
    const microHeight = Math.round((height * 25400) / dpiY);
    const writeUint32 = value => {
      view.setUint32(offset, value >>> 0, true);
      offset += 4;
    };
    const writeInt32 = value => {
      view.setInt32(offset, value | 0, true);
      offset += 4;
    };
    const writeUint16 = value => {
      view.setUint16(offset, value & 0xFFFF, true);
      offset += 2;
    };
    writeUint32(EMR_HEADER);
    writeUint32(headerSize);
    writeInt32(0);
    writeInt32(0);
    writeInt32(width);
    writeInt32(height);
    writeInt32(0);
    writeInt32(0);
    writeInt32(frameWidth);
    writeInt32(frameHeight);
    writeUint32(0x464D4520);
    writeUint32(0x00010000);
    writeUint32(totalSize);
    writeUint32(3);
    writeUint16(1);
    writeUint16(0);
    writeUint32(0);
    writeUint32(0);
    writeUint32(0);
    writeInt32(width);
    writeInt32(height);
    writeInt32(mmWidth);
    writeInt32(mmHeight);
    writeUint32(0);
    writeUint32(0);
    writeUint32(0);
    writeInt32(microWidth);
    writeInt32(microHeight);
    const stretchOffset = offset;
    writeUint32(EMR_STRETCHDIBITS);
    writeUint32(stretchRecordSize);
    writeInt32(0);
    writeInt32(0);
    writeInt32(width);
    writeInt32(height);
    writeInt32(0);
    writeInt32(0);
    writeInt32(0);
    writeInt32(0);
    writeInt32(width);
    writeInt32(height);
    writeUint32(80);
    writeUint32(dibHeaderSize);
    const bitsOffset = 80 + dibHeaderSize;
    writeUint32(bitsOffset);
    writeUint32(dibBitsSize);
    writeUint32(DIB_RGB_COLORS);
    writeUint32(SRCCOPY);
    writeInt32(width);
    writeInt32(height);
    new Uint8Array(buffer, stretchOffset + 80, dibHeaderSize).set(headerBytes);
    new Uint8Array(buffer, stretchOffset + bitsOffset, dibBitsSize).set(pixelBytes);
    offset = stretchOffset + stretchRecordSize;
    writeUint32(EMR_EOF);
    writeUint32(eofRecordSize);
    writeUint32(0);
    writeUint32(0);
    writeUint32(eofRecordSize);
    if (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
      console.debug('Debug: exporter canvasToEmfBlob complete', { width, height, totalSize });
    }
    try {
      return new Blob([buffer], { type: EMF_MIME_TYPE });
    } catch (err) {
      console.error('exporter canvasToEmfBlob blob error', err);
      return null;
    }
  }

  function formatPdfNumber(value) {
    if (!Number.isFinite(value)) return '0';
    const rounded = Math.round(value * 1000) / 1000;
    return String(rounded);
  }

  function concatUint8Arrays(chunks) {
    const total = chunks.reduce((sum, chunk) => sum + (chunk?.length || 0), 0);
    const out = new Uint8Array(total);
    let offset = 0;
    chunks.forEach(chunk => {
      if (!chunk || !chunk.length) return;
      out.set(chunk, offset);
      offset += chunk.length;
    });
    return out;
  }

  function buildPdfBlobFromJpeg(jpegBytes, options = {}) {
    if (!jpegBytes || typeof Blob !== 'function') {
      return null;
    }
    const imageWidth = Number.isFinite(options.imageWidth) ? options.imageWidth : 0;
    const imageHeight = Number.isFinite(options.imageHeight) ? options.imageHeight : 0;
    const pageWidth = Number.isFinite(options.pageWidth) ? options.pageWidth : imageWidth;
    const pageHeight = Number.isFinite(options.pageHeight) ? options.pageHeight : imageHeight;
    if (imageWidth <= 0 || imageHeight <= 0 || pageWidth <= 0 || pageHeight <= 0) {
      warn('buildPdfBlobFromJpeg invalid size', { imageWidth, imageHeight, pageWidth, pageHeight });
      return null;
    }
    const dpiX = resolveDpiValue(options.dpiX || options.dpi);
    const dpiY = resolveDpiValue(options.dpiY || options.dpi);
    const widthPt = (pageWidth / dpiX) * 72;
    const heightPt = (pageHeight / dpiY) * 72;
    const encoder = typeof global.TextEncoder === 'function' ? new global.TextEncoder() : null;
    const encode = text => encoder
      ? encoder.encode(text)
      : new Uint8Array(Array.from(text, ch => ch.charCodeAt(0) & 0xFF));
    const parts = [];
    const offsets = [0];
    let offset = 0;
    const pushText = text => {
      const bytes = encode(text);
      parts.push(bytes);
      offset += bytes.length;
    };
    const pushBytes = bytes => {
      parts.push(bytes);
      offset += bytes.length;
    };
    const startObj = id => {
      offsets[id] = offset;
      pushText(`${id} 0 obj\n`);
    };
    const endObj = () => pushText('\nendobj\n');

    pushText('%PDF-1.4\n');

    startObj(1);
    pushText('<< /Type /Catalog /Pages 2 0 R >>');
    endObj();

    startObj(2);
    pushText('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    endObj();

    startObj(3);
    pushText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatPdfNumber(widthPt)} ${formatPdfNumber(heightPt)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    endObj();

    startObj(4);
    pushText(`<< /Type /XObject /Subtype /Image /Width ${Math.round(imageWidth)} /Height ${Math.round(imageHeight)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    pushBytes(jpegBytes);
    pushText('\nendstream');
    endObj();

    const content = `q ${formatPdfNumber(widthPt)} 0 0 ${formatPdfNumber(heightPt)} 0 0 cm /Im0 Do Q`;
    const contentBytes = encode(content);
    startObj(5);
    pushText(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText('\nendstream');
    endObj();

    const xrefOffset = offset;
    pushText('xref\n0 6\n');
    pushText('0000000000 65535 f \n');
    for (let i = 1; i <= 5; i += 1) {
      const off = String(offsets[i] || 0).padStart(10, '0');
      pushText(`${off} 00000 n \n`);
    }
    pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    const pdfBytes = concatUint8Arrays(parts);
    try {
      return new Blob([pdfBytes], { type: PDF_MIME_TYPE });
    } catch (err) {
      console.error('exporter buildPdfBlobFromJpeg blob error', err);
      return null;
    }
  }

  function escapePdfString(text) {
    return String(text ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  function normalizePdfFontKey(weight, style) {
    const weightValue = normalizeFontWeight(weight);
    const isBold = weightValue >= 600;
    const isItalic = String(style || '').toLowerCase() === 'italic' || String(style || '').toLowerCase() === 'oblique';
    if (isBold && isItalic) return 'F4';
    if (isBold) return 'F2';
    if (isItalic) return 'F3';
    return 'F1';
  }

  function toPdfColor(color) {
    if (!color) return null;
    return `${formatPdfNumber((color.r || 0) / 255)} ${formatPdfNumber((color.g || 0) / 255)} ${formatPdfNumber((color.b || 0) / 255)}`;
  }

  function vectorSceneToPdfBlob(scene, options = {}) {
    if (!scene || !Array.isArray(scene.shapes) || !scene.width || !scene.height) {
      return null;
    }
    const dpiX = CSS_EXPORT_DPI;
    const dpiY = CSS_EXPORT_DPI;
    const scaleX = 72 / dpiX;
    const scaleY = 72 / dpiY;
    const pageWidthPt = scene.width * scaleX;
    const pageHeightPt = scene.height * scaleY;
    const gStateMap = new Map();
    const registerGState = (fillAlpha, strokeAlpha) => {
      const fa = Number.isFinite(fillAlpha) ? Math.max(0, Math.min(1, fillAlpha)) : 1;
      const sa = Number.isFinite(strokeAlpha) ? Math.max(0, Math.min(1, strokeAlpha)) : 1;
      if (fa >= 0.999 && sa >= 0.999) {
        return null;
      }
      const key = `${fa.toFixed(3)}|${sa.toFixed(3)}`;
      if (!gStateMap.has(key)) {
        const name = `GS${gStateMap.size + 1}`;
        gStateMap.set(key, { fillAlpha: fa, strokeAlpha: sa, name });
      }
      return gStateMap.get(key).name;
    };
    const shadingList = [];
    const shadingCache = new Map();
    const registerShading = gradient => {
      if (!gradient || gradient.type !== 'linear-gradient') return null;
      if (!gradient.coords || !Array.isArray(gradient.stops) || gradient.stops.length < 2) {
        return null;
      }
      const coords = gradient.coords || {};
      const stops = gradient.stops || [];
      const keyParts = [
        coords.x1, coords.y1, coords.x2, coords.y2,
        stops.map(stop => {
          const c = stop.color || {};
          return `${stop.offset}|${c.r}|${c.g}|${c.b}|${c.alpha}`;
        }).join(',')
      ];
      const key = keyParts.join('|');
      if (shadingCache.has(key)) {
        return shadingCache.get(key);
      }
      const name = `Sh${shadingList.length + 1}`;
      shadingList.push({ name, gradient });
      shadingCache.set(key, name);
      return name;
    };
    const encoder = typeof global.TextEncoder === 'function' ? new global.TextEncoder() : null;
    const encode = text => encoder
      ? encoder.encode(text)
      : new Uint8Array(Array.from(text, ch => ch.charCodeAt(0) & 0xFF));
    const content = [];
    const push = line => { content.push(line); };
    const convertX = x => x * scaleX;
    const convertY = y => (scene.height - y) * scaleY;
    const strokeScale = (scaleX + scaleY) / 2;
    const backgroundColor = (() => {
      const parsed = options.backgroundColor ? parseCssColor(options.backgroundColor) : null;
      return parsed
        ? { r: parsed.r, g: parsed.g, b: parsed.b }
        : { r: 255, g: 255, b: 255 };
    })();
    const blendRgb = (fg, bg, alpha) => {
      const a = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
      return {
        r: clampByte((fg?.r || 0) * a + (bg?.r || 0) * (1 - a)),
        g: clampByte((fg?.g || 0) * a + (bg?.g || 0) * (1 - a)),
        b: clampByte((fg?.b || 0) * a + (bg?.b || 0) * (1 - a))
      };
    };
    const formatPdfColorArray = color => ([
      formatPdfNumber((color.r || 0) / 255),
      formatPdfNumber((color.g || 0) / 255),
      formatPdfNumber((color.b || 0) / 255)
    ].join(' '));
    const buildGradientFunction = stops => {
      if (!Array.isArray(stops) || stops.length < 2) {
        return null;
      }
      const segs = [];
      for (let i = 0; i < stops.length - 1; i += 1) {
        const c0 = formatPdfColorArray(stops[i].color || {});
        const c1 = formatPdfColorArray(stops[i + 1].color || {});
        segs.push(`<< /FunctionType 2 /Domain [0 1] /C0 [${c0}] /C1 [${c1}] /N 1 >>`);
      }
      if (segs.length === 1) {
        return segs[0];
      }
      const bounds = stops.slice(1, -1).map(stop => formatPdfNumber(stop.offset));
      const encodeEntries = segs.map(() => '0 1').join(' ');
      return `<< /FunctionType 3 /Domain [0 1] /Functions [${segs.join(' ')}] /Bounds [${bounds.join(' ')}] /Encode [${encodeEntries}] >>`;
    };
    const buildShadingDict = gradient => {
      if (!gradient?.coords || !Array.isArray(gradient.stops) || gradient.stops.length < 2) {
        return null;
      }
      const { x1, y1, x2, y2 } = gradient.coords;
      const coords = [
        formatPdfNumber(convertX(x1)),
        formatPdfNumber(convertY(y1)),
        formatPdfNumber(convertX(x2)),
        formatPdfNumber(convertY(y2))
      ].join(' ');
      const fn = buildGradientFunction(gradient.stops);
      if (!fn) return null;
      return `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [${coords}] /Function ${fn} /Extend [true true] >>`;
    };
    const emitPath = subpaths => {
      for (const sub of subpaths || []) {
        const pts = sub.points || [];
        if (pts.length < 2) continue;
        const first = pts[0];
        push(`${formatPdfNumber(convertX(first.x))} ${formatPdfNumber(convertY(first.y))} m`);
        for (let i = 1; i < pts.length; i += 1) {
          const p = pts[i];
          push(`${formatPdfNumber(convertX(p.x))} ${formatPdfNumber(convertY(p.y))} l`);
        }
        if (sub.closed) {
          push('h');
        }
      }
    };

    const emitClips = clips => {
      for(const clip of clips || []){
        emitPath(clip.subpaths);
        push(clip.fillRule === 'evenodd' ? 'W*' : 'W');
        push('n');
      }
    };

    for (const shape of scene.shapes) {
      if (shape.type === 'path') {
        const isGradientFill = !!(shape.fill && typeof shape.fill === 'object' && shape.fill.type === 'linear-gradient');
        const fillPaint = isGradientFill ? null : resolvePdfPaintColor(shape.fill, shape.fillOpacity, shape.opacity, shape.color);
        let strokePaint = resolvePdfPaintColor(shape.stroke, shape.strokeOpacity, shape.opacity, shape.color);
        const canFlattenStroke = !isGradientFill && !!fillPaint && !!strokePaint && (strokePaint.alpha ?? 1) < 0.999;
        if (canFlattenStroke) {
          const fillBase = blendRgb(fillPaint, backgroundColor, fillPaint.alpha ?? 1);
          const blendedStroke = blendRgb(strokePaint, fillBase, strokePaint.alpha ?? 1);
          strokePaint = { ...blendedStroke, alpha: 1 };
        }
        const hasFill = isGradientFill || !!fillPaint;
        const hasStroke = !!strokePaint && shape.strokeWidth > 0;
        if (!hasFill && !hasStroke) {
          continue;
        }
        const fillAlpha = isGradientFill
          ? (shape.fillOpacity ?? 1) * (shape.opacity ?? 1)
          : (fillPaint?.alpha ?? 1);
        const gKey = registerGState(fillAlpha, strokePaint?.alpha ?? 1);
        push('q');
        emitClips(shape.clips);
        if (gKey) {
          push(`/${gKey} gs`);
        }
        if (!isGradientFill && hasFill) {
          const fillColor = toPdfColor(fillPaint);
          if (fillColor) push(`${fillColor} rg`);
        }
        if (hasStroke) {
          const strokeColor = toPdfColor(strokePaint);
          if (strokeColor) push(`${strokeColor} RG`);
          const width = Math.max(0.001, shape.strokeWidth * strokeScale);
          push(`${formatPdfNumber(width)} w`);
          if (shape.strokeLinecap) {
            const cap = shape.strokeLinecap === 'round' ? 1 : (shape.strokeLinecap === 'square' ? 2 : 0);
            push(`${cap} J`);
          }
          if (shape.strokeLinejoin) {
            const join = shape.strokeLinejoin === 'round' ? 1 : (shape.strokeLinejoin === 'bevel' ? 2 : 0);
            push(`${join} j`);
          }
          if (Number.isFinite(shape.strokeMiterlimit)) {
            push(`${formatPdfNumber(shape.strokeMiterlimit)} M`);
          }
          if (shape.strokeDasharray && shape.strokeDasharray.length) {
            const dash = shape.strokeDasharray.map(v => formatPdfNumber(v * strokeScale)).join(' ');
            const dashOffset = Number.isFinite(shape.strokeDashoffset) ? shape.strokeDashoffset * strokeScale : 0;
            push(`[${dash}] ${formatPdfNumber(dashOffset)} d`);
          }
        }
        if (isGradientFill) {
          push('q');
          emitPath(shape.subpaths);
          push(shape.fillRule === 'evenodd' ? 'W*' : 'W');
          push('n');
          const shadingName = registerShading(shape.fill);
          if (shadingName) {
            push(`/${shadingName} sh`);
          }
          push('Q');
          if (hasStroke) {
            emitPath(shape.subpaths);
            push('S');
          }
        } else {
          emitPath(shape.subpaths);
          if (hasFill && hasStroke) {
            push('B');
          } else if (hasFill) {
            push(shape.fillRule === 'evenodd' ? 'f*' : 'f');
          } else if (hasStroke) {
            push('S');
          }
        }
        push('Q');
      } else if (shape.type === 'text') {
        const fillPaint = resolvePdfPaintColor(shape.fill, shape.fillOpacity, shape.opacity, shape.color);
        if (!fillPaint) {
          continue;
        }
        const gKey = registerGState(fillPaint.alpha ?? 1, 1);
        const fontKey = normalizePdfFontKey(shape.fontWeight, shape.fontStyle);
        const fontScale = Math.abs(shape.scaleY || shape.scaleX || 1);
        const fontSizePt = Math.max(1, shape.fontSize * fontScale * scaleY);
        const angle = -(shape.rotation || 0);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const posX = convertX(shape.position?.x || 0);
        const posY = convertY(shape.position?.y || 0);
        push('q');
        emitClips(shape.clips);
        if (gKey) {
          push(`/${gKey} gs`);
        }
        const fillColor = toPdfColor(fillPaint);
        if (fillColor) push(`${fillColor} rg`);
        push('BT');
        push(`/${fontKey} ${formatPdfNumber(fontSizePt)} Tf`);
        push(`${formatPdfNumber(cos)} ${formatPdfNumber(sin)} ${formatPdfNumber(-sin)} ${formatPdfNumber(cos)} ${formatPdfNumber(posX)} ${formatPdfNumber(posY)} Tm`);
        push(`(${escapePdfString(shape.text)}) Tj`);
        push('ET');
        push('Q');
      }
    }

    const contentString = content.join('\n');
    const contentBytes = encode(contentString);
    const parts = [];
    const offsets = [0];
    let offset = 0;
    const pushText = text => {
      const bytes = encode(text);
      parts.push(bytes);
      offset += bytes.length;
    };
    const pushBytes = bytes => {
      parts.push(bytes);
      offset += bytes.length;
    };
    const startObj = id => {
      offsets[id] = offset;
      pushText(`${id} 0 obj\n`);
    };
    const endObj = () => pushText('\nendobj\n');

    pushText('%PDF-1.4\n');

    startObj(1);
    pushText('<< /Type /Catalog /Pages 2 0 R >>');
    endObj();

    startObj(2);
    pushText('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    endObj();

    const fontObjects = [
      { key: 'F1', base: 'Helvetica' },
      { key: 'F2', base: 'Helvetica-Bold' },
      { key: 'F3', base: 'Helvetica-Oblique' },
      { key: 'F4', base: 'Helvetica-BoldOblique' }
    ];
    const fontIds = {};
    let nextId = 5;
    fontObjects.forEach(font => {
      const id = nextId;
      fontIds[font.key] = id;
      startObj(id);
      pushText(`<< /Type /Font /Subtype /Type1 /BaseFont /${font.base} >>`);
      endObj();
      nextId += 1;
    });

    const gStateIds = {};
    const gStateKeys = Array.from(gStateMap.keys());
    gStateKeys.forEach(key => {
      const id = nextId;
      const entry = gStateMap.get(key);
      gStateIds[entry.name] = id;
      startObj(id);
      pushText(`<< /Type /ExtGState /CA ${formatPdfNumber(entry.strokeAlpha)} /ca ${formatPdfNumber(entry.fillAlpha)} >>`);
      endObj();
      nextId += 1;
    });

    const shadingIds = {};
    shadingList.forEach(entry => {
      const dict = buildShadingDict(entry.gradient);
      if (!dict) {
        return;
      }
      const id = nextId;
      shadingIds[entry.name] = id;
      startObj(id);
      pushText(dict);
      endObj();
      nextId += 1;
    });

    const resourceLines = [];
    resourceLines.push('<< /Font <<');
    fontObjects.forEach(font => {
      resourceLines.push(`/${font.key} ${fontIds[font.key]} 0 R`);
    });
    resourceLines.push('>>');
    if (gStateKeys.length) {
      resourceLines.push('/ExtGState <<');
      gStateKeys.forEach(key => {
        const entry = gStateMap.get(key);
        resourceLines.push(`/${entry.name} ${gStateIds[entry.name]} 0 R`);
      });
      resourceLines.push('>>');
    }
    const shadingNames = Object.keys(shadingIds);
    if (shadingNames.length) {
      resourceLines.push('/Shading <<');
      shadingNames.forEach(name => {
        resourceLines.push(`/${name} ${shadingIds[name]} 0 R`);
      });
      resourceLines.push('>>');
    }
    resourceLines.push('>>');

    startObj(3);
    pushText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatPdfNumber(pageWidthPt)} ${formatPdfNumber(pageHeightPt)}] /Resources ${resourceLines.join(' ')} /Contents 4 0 R >>`);
    endObj();

    startObj(4);
    pushText(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText('\nendstream');
    endObj();

    const xrefOffset = offset;
    pushText(`xref\n0 ${nextId}\n`);
    pushText('0000000000 65535 f \n');
    for (let i = 1; i < nextId; i += 1) {
      const off = String(offsets[i] || 0).padStart(10, '0');
      pushText(`${off} 00000 n \n`);
    }
    pushText(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    const pdfBytes = concatUint8Arrays(parts);
    try {
      return new Blob([pdfBytes], { type: PDF_MIME_TYPE });
    } catch (err) {
      console.error('exporter vectorSceneToPdfBlob blob error', err);
      return null;
    }
  }

  async function canvasToJpegBlob(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    if (!doc?.createElement) {
      return null;
    }
    const quality = Number.isFinite(options.quality) ? Math.min(1, Math.max(0, options.quality)) : 0.92;
    const output = doc.createElement('canvas');
    output.width = canvas.width;
    output.height = canvas.height;
    const ctx = output.getContext('2d');
    if (!ctx) {
      return null;
    }
    const parsed = options.backgroundColor ? parseCssColor(options.backgroundColor) : null;
    if (parsed?.css) {
      ctx.save();
      ctx.fillStyle = parsed.css;
      ctx.fillRect(0, 0, output.width, output.height);
      ctx.restore();
    }
    ctx.drawImage(canvas, 0, 0);
    return new Promise(resolve => {
      try {
        output.toBlob(blob => resolve(blob || null), 'image/jpeg', quality);
      } catch (err) {
        console.error('exporter canvasToJpegBlob error', err);
        resolve(null);
      }
    });
  }

  async function canvasToPdfBlob(canvas, options = {}) {
    if (!canvas || typeof Blob !== 'function') {
      return null;
    }
    const backgroundColor = options.backgroundColor || '#ffffff';
    const jpegBlob = await canvasToJpegBlob(canvas, {
      backgroundColor,
      quality: options.jpegQuality
    });
    if (!jpegBlob) {
      return null;
    }
    let jpegBytes;
    try {
      jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    } catch (err) {
      console.error('exporter canvasToPdfBlob arrayBuffer error', err);
      return null;
    }
    const pageWidth = Number.isFinite(options.logicalWidth) ? options.logicalWidth : canvas.width;
    const pageHeight = Number.isFinite(options.logicalHeight) ? options.logicalHeight : canvas.height;
    const pdfBlob = buildPdfBlobFromJpeg(jpegBytes, {
      imageWidth: canvas.width,
      imageHeight: canvas.height,
      pageWidth,
      pageHeight,
      dpi: options.dpi,
      dpiX: options.dpiX,
      dpiY: options.dpiY
    });
    if (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
      console.debug('Debug: exporter canvasToPdfBlob complete', {
        pageWidth,
        pageHeight,
        imageWidth: canvas.width,
        imageHeight: canvas.height,
        dpiX: resolveDpiValue(options.dpiX || options.dpi),
        dpiY: resolveDpiValue(options.dpiY || options.dpi),
        hasBlob: !!pdfBlob
      });
    }
    return pdfBlob;
  }

  function canvasToTiffBlob(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function' || typeof Blob !== 'function') {
      return null;
    }
    const width = canvas.width | 0;
    const height = canvas.height | 0;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, width, height);
    } catch (err) {
      console.error('exporter canvasToTiffBlob imageData error', err);
      return null;
    }
    const src = imageData.data;
    const rgb = new Uint8Array(width * height * 3);
    const bg = options.backgroundColor ? parseCssColor(options.backgroundColor) : null;
    const bgR = bg?.r ?? 255;
    const bgG = bg?.g ?? 255;
    const bgB = bg?.b ?? 255;
    const applyBackground = !!bg && bg.a > 0;
    for (let i = 0, j = 0; i < src.length; i += 4, j += 3) {
      if (applyBackground) {
        const alpha = src[i + 3] / 255;
        const inv = 1 - alpha;
        rgb[j] = Math.round(src[i] * alpha + bgR * inv);
        rgb[j + 1] = Math.round(src[i + 1] * alpha + bgG * inv);
        rgb[j + 2] = Math.round(src[i + 2] * alpha + bgB * inv);
      } else {
        rgb[j] = src[i];
        rgb[j + 1] = src[i + 1];
        rgb[j + 2] = src[i + 2];
      }
    }

    const entryCount = 13;
    const headerSize = 8;
    const imageDataOffset = headerSize;
    const imageDataSize = rgb.length;
    const ifdOffset = imageDataOffset + imageDataSize;
    const ifdSize = 2 + entryCount * 12 + 4;
    const extraOffset = ifdOffset + ifdSize;
    const bitsPerSampleOffset = extraOffset;
    const xResOffset = bitsPerSampleOffset + 6;
    const yResOffset = xResOffset + 8;
    const totalSize = yResOffset + 8;
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let offset = 0;

    const writeUint16 = value => { view.setUint16(offset, value, true); offset += 2; };
    const writeUint32 = value => { view.setUint32(offset, value >>> 0, true); offset += 4; };

    // Header
    bytes[offset++] = 0x49;
    bytes[offset++] = 0x49;
    writeUint16(42);
    writeUint32(ifdOffset);

    // Image data
    bytes.set(rgb, imageDataOffset);

    // IFD
    offset = ifdOffset;
    writeUint16(entryCount);
    const writeEntry = (tag, type, count, value) => {
      writeUint16(tag);
      writeUint16(type);
      writeUint32(count);
      if (type === 3 && count === 1) {
        writeUint16(value);
        writeUint16(0);
      } else {
        writeUint32(value);
      }
    };
    writeEntry(256, 4, 1, width);
    writeEntry(257, 4, 1, height);
    writeEntry(258, 3, 3, bitsPerSampleOffset);
    writeEntry(259, 3, 1, 1);
    writeEntry(262, 3, 1, 2);
    writeEntry(273, 4, 1, imageDataOffset);
    writeEntry(277, 3, 1, 3);
    writeEntry(278, 4, 1, height);
    writeEntry(279, 4, 1, imageDataSize);
    writeEntry(282, 5, 1, xResOffset);
    writeEntry(283, 5, 1, yResOffset);
    writeEntry(296, 3, 1, 2);
    writeEntry(284, 3, 1, 1);
    writeUint32(0);

    offset = bitsPerSampleOffset;
    writeUint16(8);
    writeUint16(8);
    writeUint16(8);

    const dpiX = Math.round(resolveDpiValue(options.dpiX || options.dpi));
    const dpiY = Math.round(resolveDpiValue(options.dpiY || options.dpi));
    offset = xResOffset;
    writeUint32(dpiX);
    writeUint32(1);
    offset = yResOffset;
    writeUint32(dpiY);
    writeUint32(1);

    try {
      return new Blob([buffer], { type: TIFF_MIME_TYPE });
    } catch (err) {
      console.error('exporter canvasToTiffBlob blob error', err);
      return null;
    }
  }

  async function svgStringToEmfBlob(xml, options = {}) {
    const projected = normalizeSvgStringProjection(xml, options);
    const projectedOptions = {
      ...options,
      width: projected.width > 0 ? projected.width : options.width,
      height: projected.height > 0 ? projected.height : options.height
    };
    const projectedXml = projected.xml || xml;
    const scene = buildVectorSceneFromSvg(projectedXml, projectedOptions);
    if (scene) {
      const vectorBlob = vectorSceneToEmfBlob(scene, projectedOptions);
      if (vectorBlob) {
        debugLog('svgStringToEmfBlob vector', { width: scene.width, height: scene.height });
        return vectorBlob;
      }
      debugLog('svgStringToEmfBlob vector fallback', { reason: 'vector blob unavailable' });
    }
    const rendered = await renderSvgStringToCanvas(projectedXml, projectedOptions);
    if (!rendered) {
      return null;
    }
    try {
      const rasterDpi = resolveRenderedRasterDpi(rendered);
      return canvasToEmfBlob(rendered.canvas, {
        ...projectedOptions,
        dpiX: rasterDpi.x,
        dpiY: rasterDpi.y
      });
    } finally {
      rendered.release();
    }
  }

  async function svgStringToPngBlob(xml, options = {}) {
    const projected = normalizeSvgStringProjection(xml, options);
    const projectedOptions = {
      ...options,
      width: projected.width > 0 ? projected.width : options.width,
      height: projected.height > 0 ? projected.height : options.height,
      pngScale: Number.isFinite(options.pngScale) && options.pngScale > 0
        ? options.pngScale
        : DEFAULT_PNG_SCALE
    };
    const rendered = await renderSvgStringToCanvas(projected.xml || xml, projectedOptions);
    if (!rendered) {
      return null;
    }
    let blob = null;
    try {
      blob = await new Promise((resolve, reject) => {
        rendered.canvas.toBlob(b => {
          if (b) resolve(b);
          else reject(new Error('canvas toBlob produced empty blob'));
        }, 'image/png');
      });
      const rasterDpi = resolveRenderedRasterDpi(rendered);
      blob = await rewritePngResolution(blob, rasterDpi.x, rasterDpi.y);
    } catch (err) {
      console.error('exporter canvas toBlob error', err);
      blob = null;
    } finally {
      rendered.release();
    }
    logDebug('svgStringToPngBlob complete', {
      contextLabel: options.contextLabel,
      width: rendered?.width,
      height: rendered?.height,
      logicalWidth: rendered?.logicalWidth,
      logicalHeight: rendered?.logicalHeight,
      pngScale: rendered?.pngScale,
      hasBlob: !!blob
    });
    return blob;
  }

  async function svgStringToPdfBlob(xml, options = {}) {
    const projected = normalizeSvgStringProjection(xml, options);
    const projectedOptions = {
      ...options,
      width: projected.width > 0 ? projected.width : options.width,
      height: projected.height > 0 ? projected.height : options.height
    };
    const projectedXml = projected.xml || xml;
    const scene = buildVectorSceneFromSvg(projectedXml, projectedOptions);
    if (scene) {
      const vectorBlob = vectorSceneToPdfBlob(scene, projectedOptions);
      if (vectorBlob) {
        debugLog('svgStringToPdfBlob vector', { width: scene.width, height: scene.height });
        return vectorBlob;
      }
      debugLog('svgStringToPdfBlob vector fallback', { reason: 'vector blob unavailable' });
    }
    const rendered = await renderSvgStringToCanvas(projectedXml, projectedOptions);
    if (!rendered) {
      return null;
    }
    try {
      return await canvasToPdfBlob(rendered.canvas, {
        ...projectedOptions,
        dpiX: CSS_EXPORT_DPI,
        dpiY: CSS_EXPORT_DPI,
        logicalWidth: rendered.logicalWidth,
        logicalHeight: rendered.logicalHeight
      });
    } finally {
      rendered.release();
    }
  }

  async function svgStringToTiffBlob(xml, options = {}) {
    const projected = normalizeSvgStringProjection(xml, options);
    const projectedOptions = {
      ...options,
      width: projected.width > 0 ? projected.width : options.width,
      height: projected.height > 0 ? projected.height : options.height
    };
    const rendered = await renderSvgStringToCanvas(projected.xml || xml, projectedOptions);
    if (!rendered) {
      return null;
    }
    try {
      const rasterDpi = resolveRenderedRasterDpi(rendered);
      return canvasToTiffBlob(rendered.canvas, {
        ...projectedOptions,
        dpiX: rasterDpi.x,
        dpiY: rasterDpi.y
      });
    } finally {
      rendered.release();
    }
  }

  async function svgElementToPngBlob(svgEl, options = {}) {
    if (!svgEl) {
      logDebug('svgElementToPngBlob skipped', { contextLabel: options.contextLabel, reason: 'no element' });
      return null;
    }
    let xml = svgToXml(svgEl, options.contextLabel, options);
    if (!xml) return null;
    const requestedWidth = Number(options.width);
    const requestedHeight = Number(options.height);
    if (requestedWidth > 0 && requestedHeight > 0) {
      const rasterSvg = parseSvgDocument(xml);
      if (rasterSvg) {
        rasterSvg.setAttribute('width', String(requestedWidth));
        rasterSvg.setAttribute('height', String(requestedHeight));
        rasterSvg.setAttribute('preserveAspectRatio', options.preserveAspectRatio || 'xMidYMid meet');
        xml = new XMLSerializer().serializeToString(rasterSvg);
      }
    }
    const dims = requestedWidth > 0 && requestedHeight > 0
      ? { width: requestedWidth, height: requestedHeight }
      : resolveRasterDimensions(svgEl, xml, {
      contextLabel: options.contextLabel,
      fallbackWidth: options.fallbackWidth,
      fallbackHeight: options.fallbackHeight
    });
    return svgStringToPngBlob(xml, {
      width: dims.width,
      height: dims.height,
      fallbackWidth: dims.width,
      fallbackHeight: dims.height,
      contextLabel: options.contextLabel,
      dpi: options.dpi,
      dpiX: options.dpiX,
      dpiY: options.dpiY,
      pngScale: options.pngScale,
      backgroundColor: options.backgroundColor
    });
  }

  async function svgElementToEmfBlob(svgEl, options = {}) {
    if (!svgEl) {
      logDebug('svgElementToEmfBlob skipped', { contextLabel: options.contextLabel, reason: 'no element' });
      return null;
    }
    const xml = svgToXml(svgEl, options.contextLabel, options);
    if (!xml) return null;
    const dims = resolveRasterDimensions(svgEl, xml, {
      contextLabel: options.contextLabel,
      fallbackWidth: options.fallbackWidth,
      fallbackHeight: options.fallbackHeight
    });
    let backgroundColor = resolveBackgroundColor(options.backgroundColor, svgEl);
    if (!backgroundColor) {
      backgroundColor = '#ffffff';
    }
    return svgStringToEmfBlob(xml, {
      width: dims.width,
      height: dims.height,
      fallbackWidth: dims.width,
      fallbackHeight: dims.height,
      contextLabel: options.contextLabel,
      dpi: options.dpi,
      dpiX: options.dpiX,
      dpiY: options.dpiY,
      backgroundColor
    });
  }

  async function svgElementToPdfBlob(svgEl, options = {}) {
    if (!svgEl) {
      logDebug('svgElementToPdfBlob skipped', { contextLabel: options.contextLabel, reason: 'no element' });
      return null;
    }
    const xml = svgToXml(svgEl, options.contextLabel, options);
    if (!xml) return null;
    const dims = resolveRasterDimensions(svgEl, xml, {
      contextLabel: options.contextLabel,
      fallbackWidth: options.fallbackWidth,
      fallbackHeight: options.fallbackHeight
    });
    let backgroundColor = resolveBackgroundColor(options.backgroundColor, svgEl);
    if (!backgroundColor) {
      backgroundColor = '#ffffff';
    }
    return svgStringToPdfBlob(xml, {
      width: dims.width,
      height: dims.height,
      fallbackWidth: dims.width,
      fallbackHeight: dims.height,
      contextLabel: options.contextLabel,
      dpi: options.dpi,
      dpiX: options.dpiX,
      dpiY: options.dpiY,
      backgroundColor,
      pngScale: options.pngScale
    });
  }

  async function svgElementToTiffBlob(svgEl, options = {}) {
    if (!svgEl) {
      logDebug('svgElementToTiffBlob skipped', { contextLabel: options.contextLabel, reason: 'no element' });
      return null;
    }
    const xml = svgToXml(svgEl, options.contextLabel, options);
    if (!xml) return null;
    const dims = resolveRasterDimensions(svgEl, xml, {
      contextLabel: options.contextLabel,
      fallbackWidth: options.fallbackWidth,
      fallbackHeight: options.fallbackHeight
    });
    let backgroundColor = resolveBackgroundColor(options.backgroundColor, svgEl);
    if (!backgroundColor) {
      backgroundColor = '#ffffff';
    }
    return svgStringToTiffBlob(xml, {
      width: dims.width,
      height: dims.height,
      fallbackWidth: dims.width,
      fallbackHeight: dims.height,
      contextLabel: options.contextLabel,
      dpi: options.dpi,
      dpiX: options.dpiX,
      dpiY: options.dpiY,
      backgroundColor,
      pngScale: options.pngScale
    });
  }

  const DOWNLOAD_FORMATS = Object.freeze({
    png: { description: 'PNG image', mimeType: 'image/png', extension: '.png' },
    svg: { description: 'SVG image', mimeType: SVG_MIME_TYPE, extension: '.svg' },
    'svg-hybrid': { description: 'SVG image', mimeType: SVG_MIME_TYPE, extension: '.svg' },
    emf: { description: 'EMF image', mimeType: EMF_MIME_TYPE, extension: '.emf' },
    pdf: { description: 'PDF document', mimeType: PDF_MIME_TYPE, extension: '.pdf' },
    tiff: { description: 'TIFF image', mimeType: TIFF_MIME_TYPE, extension: '.tiff' }
  });

  function resolveDownloadFileName(baseFileName, format) {
    const extension = DOWNLOAD_FORMATS[format]?.extension || '';
    const base = String(baseFileName || 'chart');
    return extension && !base.toLowerCase().endsWith(extension) ? `${base}${extension}` : base;
  }

  async function requestDownloadTarget(baseFileName, format, contextLabel) {
    const details = DOWNLOAD_FORMATS[format];
    const fileName = resolveDownloadFileName(baseFileName, format);
    const desktop = global.desktop;
    if (desktop && typeof desktop.showSaveDialog === 'function' && typeof desktop.writeFile === 'function') {
      const result = await desktop.showSaveDialog({
        title: 'Save exported image',
        defaultPath: fileName,
        filters: details ? [{ name: details.description, extensions: [details.extension.slice(1)] }] : undefined
      });
      return result?.canceled || !result?.filePath
        ? { cancelled: true, fileName }
        : { kind: 'desktop', filePath: result.filePath, fileName };
    }
    if (typeof global.showSaveFilePicker === 'function' && details) {
      try {
        const handle = await global.showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: details.description, accept: { [details.mimeType]: [details.extension] } }]
        });
        return { kind: 'picker', handle, fileName };
      } catch (err) {
        if (err?.name === 'AbortError') return { cancelled: true, fileName };
        warn('save picker unavailable', { contextLabel, message: err?.message });
      }
    }
    return { kind: 'download', fileName };
  }

  async function saveBlobToTarget(blob, target, contextLabel) {
    if (!blob || !target || target.cancelled) return false;
    if (target.kind === 'desktop') {
      await global.desktop.writeFile({
        filePath: target.filePath,
        dataBase64: await blobToBase64(blob)
      });
      return true;
    }
    if (target.kind === 'picker') {
      const writable = await target.handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    }
    downloadBlob(blob, target.fileName, contextLabel);
    return true;
  }

  function downloadBlob(blob, fileName, contextLabel) {
    if (!blob) {
      logDebug('downloadBlob skipped', { contextLabel, reason: 'no blob' });
      return;
    }
    if (!doc?.createElement || !doc.body) {
      warn('downloadBlob unavailable', { contextLabel });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName || 'download';
    doc.body.appendChild(link);
    link.click();
    link.remove();
    global.setTimeout?.(() => URL.revokeObjectURL(url), 4000);
    logDebug('downloadBlob triggered', { contextLabel, fileName });
  }

  async function blobToBase64(blob) {
    if (!blob || typeof blob.arrayBuffer !== 'function') {
      return '';
    }
    try {
      const buffer = await blob.arrayBuffer();
      if (!buffer || !buffer.byteLength) {
        return '';
      }
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      if (typeof global.btoa === 'function') {
        return global.btoa(binary);
      }
      return '';
    } catch (err) {
      warn('blobToBase64 error', { message: err?.message });
      return '';
    }
  }

  async function readBlobAsText(blob) {
    const resolvedBlob = blob && typeof blob.then === 'function' ? await blob : blob;
    if (!resolvedBlob || typeof resolvedBlob.text !== 'function') {
      return '';
    }
    try {
      const value = await resolvedBlob.text();
      return typeof value === 'string' ? value : '';
    } catch (err) {
      warn('readBlobAsText error', { message: err?.message });
      return '';
    }
  }

  async function copyBlobMapViaDesktopBridge(blobMap, contextLabel) {
    const desktopApi = global.desktop;
    if (!desktopApi || typeof desktopApi.writeClipboard !== 'function') {
      return false;
    }
    const payload = { text: '', html: '', formats: {} };
    let svgText = '';
    for (const [type, blob] of Object.entries(blobMap || {})) {
      if (!type || !blob) {
        continue;
      }
      const normalized = String(type).toLowerCase();
      if (normalized === 'text/plain') {
        if (!payload.text) {
          payload.text = await readBlobAsText(blob);
        }
        continue;
      }
      if (normalized === 'text/html') {
        if (!payload.html) {
          payload.html = await readBlobAsText(blob);
        }
        continue;
      }
      if (normalized === SVG_MIME_TYPE && !svgText) {
        svgText = await readBlobAsText(blob);
        continue;
      }
      const resolvedBlob = blob && typeof blob.then === 'function' ? await blob : blob;
      const base64 = await blobToBase64(resolvedBlob);
      if (base64) {
        payload.formats[type] = base64;
      }
    }
    if (!payload.text && svgText) {
      payload.text = svgText;
    }
    const formatCount = Object.keys(payload.formats).length;
    if (!payload.text && !payload.html && !formatCount) {
      warn('copyBlobMap desktop payload empty', { contextLabel });
      return false;
    }
    try {
      debugLog('copyBlobMap desktop fallback attempt', {
        contextLabel,
        hasText: !!payload.text,
        hasHtml: !!payload.html,
        formats: Object.keys(payload.formats)
      });
      const result = await desktopApi.writeClipboard(payload);
      const success = !!(result && result.ok);
      if (!success) {
        warn('copyBlobMap desktop fallback failed', { contextLabel, result });
      }
      return success;
    } catch (err) {
      warn('copyBlobMap desktop fallback error', { contextLabel, error: err?.message });
      return false;
    }
  }

  async function copyTextFallbackFromBlobMap(blobMap, contextLabel) {
    const textBlob = blobMap?.['text/plain'] || blobMap?.[SVG_MIME_TYPE] || null;
    const text = await readBlobAsText(textBlob);
    if (!text) {
      return false;
    }
    const nav = global.navigator;
    if (typeof nav?.clipboard?.writeText === 'function') {
      try {
        await nav.clipboard.writeText(text);
        logDebug('copyBlobMap text fallback success via navigator.writeText', { contextLabel, length: text.length });
        return true;
      } catch (err) {
        warn('copyBlobMap text fallback navigator.writeText error', { contextLabel, error: err?.message });
      }
    }
    const desktopApi = global.desktop;
    if (desktopApi && typeof desktopApi.writeClipboard === 'function') {
      try {
        const result = await desktopApi.writeClipboard({ text, html: '', formats: {} });
        if (result && result.ok) {
          logDebug('copyBlobMap text fallback success via desktop bridge', { contextLabel, length: text.length });
          return true;
        }
      } catch (err) {
        warn('copyBlobMap text fallback desktop bridge error', { contextLabel, error: err?.message });
      }
    }
    return false;
  }

  function svgClipboardDebug(label, payload) {
    if (!isDebugEnabled()) return;
    try {
      console.debug(`Debug: SVG clipboard ${label}`, payload || {});
    } catch (_err) {
      // Ignore debug logging errors.
    }
  }

  function normalizeSvgStringForClipboard(svgText) {
    if (typeof svgText !== 'string') {
      throw new Error('SVG text must be a string.');
    }
    let normalized = svgText.trim();
    if (!normalized.startsWith('<svg')) {
      throw new Error('SVG content is invalid: does not start with <svg');
    }
    if (!/\sxmlns\s*=/.test(normalized)) {
      normalized = normalized.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
      svgClipboardDebug('added missing xmlns attribute');
    }
    return normalized;
  }

  async function copySvgBlobMapWithAsyncClipboard(blobMap, contextLabel) {
    const svgBlobLike = blobMap?.[SVG_MIME_TYPE];
    svgClipboardDebug('starting copy attempt', { contextLabel, hasSvgBlob: !!svgBlobLike });
    if (!svgBlobLike) {
      throw new Error('SVG blob is unavailable.');
    }
    const rawSvgText = await readBlobAsText(svgBlobLike);
    svgClipboardDebug('retrieved SVG text', { contextLabel, length: rawSvgText ? rawSvgText.length : 0 });
    const svgText = normalizeSvgStringForClipboard(rawSvgText);

    if (!global.isSecureContext) {
      svgClipboardDebug('failed insecure context', { contextLabel });
      throw new Error('Clipboard.write requires a secure context.');
    }
    const nav = global.navigator;
    if (!nav?.clipboard || typeof nav.clipboard.write !== 'function') {
      svgClipboardDebug('failed navigator.clipboard.write unavailable', { contextLabel });
      throw new Error('navigator.clipboard.write is not available.');
    }
    if (typeof global.ClipboardItem !== 'function') {
      svgClipboardDebug('failed ClipboardItem unavailable', { contextLabel });
      throw new Error('ClipboardItem is not available.');
    }
    if (typeof global.ClipboardItem.supports === 'function' && !global.ClipboardItem.supports(SVG_MIME_TYPE)) {
      svgClipboardDebug('failed ClipboardItem does not support image/svg+xml', { contextLabel });
      throw new Error('ClipboardItem does not support image/svg+xml in this environment.');
    }

    const BlobCtor = global.Blob || (typeof Blob !== 'undefined' ? Blob : null);
    if (!BlobCtor) {
      svgClipboardDebug('failed Blob unavailable', { contextLabel });
      throw new Error('Blob is not available.');
    }
    const svgBlob = new BlobCtor([svgText], { type: SVG_MIME_TYPE });
    svgClipboardDebug('blob created', { contextLabel, size: svgBlob.size, type: svgBlob.type });
    const item = new global.ClipboardItem({ [SVG_MIME_TYPE]: svgBlob });
    await nav.clipboard.write([item]);
    svgClipboardDebug('success', { contextLabel, mode: 'svg-async-clipboard' });
    return true;
  }

  async function copyBlobMap(blobMap, contextLabel) {
    if (!blobMap || !Object.keys(blobMap).length) {
      logDebug('copyBlobMap skipped', { contextLabel, reason: 'empty map' });
      return false;
    }
    const hasSvgPayload = Object.prototype.hasOwnProperty.call(blobMap, SVG_MIME_TYPE);
    const svgBlobLike = hasSvgPayload ? blobMap[SVG_MIME_TYPE] : null;
    const hasDeferredSvgPayload = !!(svgBlobLike && typeof svgBlobLike.then === 'function');
    if (hasSvgPayload && !hasDeferredSvgPayload) {
      try {
        const svgSuccess = await copySvgBlobMapWithAsyncClipboard(blobMap, contextLabel);
        if (svgSuccess) {
          svgClipboardDebug('primary path complete', { contextLabel, mode: 'svg' });
          return true;
        }
      } catch (err) {
        console.error('Debug: SVG clipboard primary SVG copy failed', { contextLabel, error: err?.message || String(err) });
        svgClipboardDebug('falling back to existing clipboard paths', { contextLabel });
      }
    }
    const nav = global.navigator;
    let success = false;
    const canUseNavigatorClipboard = !!(nav?.clipboard?.write && typeof global.ClipboardItem === 'function');
    if (canUseNavigatorClipboard) {
      const supportedEntries = Object.entries(blobMap).filter(([type]) => clipboardTypeSupports(type));
      if (!supportedEntries.length) {
        warn('copyBlobMap no supported browser types', { contextLabel, requestedTypes: Object.keys(blobMap) });
      } else {
        const filteredMap = Object.fromEntries(supportedEntries);
        try {
          const item = new global.ClipboardItem(filteredMap);
          await nav.clipboard.write([item]);
          success = true;
        } catch (err) {
          console.error('exporter clipboard write error', err);
          success = false;
        }
        if (success) {
          logDebug('copyBlobMap success', { contextLabel, types: Object.keys(filteredMap) });
        }
      }
    } else {
      warn('copyBlobMap browser clipboard unavailable', { contextLabel });
    }
    if (!success) {
      success = await copyBlobMapViaDesktopBridge(blobMap, contextLabel);
      if (success) {
        logDebug('copyBlobMap success via desktop bridge', { contextLabel, types: Object.keys(blobMap) });
      }
    }
    if (!success) {
      success = await copyTextFallbackFromBlobMap(blobMap, contextLabel);
      if (success && hasSvgPayload) {
        svgClipboardDebug('text fallback success', { contextLabel, mode: 'text-fallback' });
      }
    }
    return success;
  }

  function createDeferredClipboardBlobMap(payloadPromise) {
    const resolveBlob = type => Promise.resolve(payloadPromise)
      .then(payload => payload?.clipboardMap?.[type] || payload?.svgBlob || null)
      .then(blob => {
        if (!blob) {
          throw new Error(`Missing clipboard blob for ${type}`);
        }
        return blob;
      });
    return {
      [SVG_MIME_TYPE]: resolveBlob(SVG_MIME_TYPE),
      'text/plain': resolveBlob('text/plain'),
      'text/html': resolveBlob('text/html')
    };
  }

  function createDeferredPngClipboardBlobMap(payloadPromise) {
    const resolveBlob = type => Promise.resolve(payloadPromise)
      .then(payload => payload?.clipboardMap?.[type] || null)
      .then(blob => {
        if (!blob) {
          throw new Error(`Missing clipboard blob for ${type}`);
        }
        return blob;
      });
    const pngBlob = resolveBlob('image/png');
    if (isFirefoxBrowser()) {
      return {
        'image/png': pngBlob,
        'text/html': resolveBlob('text/html')
      };
    }
    return {
      [SVG_MIME_TYPE]: resolveBlob(SVG_MIME_TYPE),
      'image/png': pngBlob,
      'text/plain': resolveBlob('text/plain'),
      'text/html': resolveBlob('text/html')
    };
  }

  function getSvgCopyDisabledReason(action, format) {
    if (!isFirefoxBrowser()) {
      return '';
    }
    if (action?.key !== 'copy') {
      return '';
    }
    const key = String(format?.key || '');
    if (key !== 'svg' && key !== 'svg-hybrid') {
      return '';
    }
    return 'SVG copy is not supported in Firefox. Use Download > SVG, or copy in Chrome.';
  }

  // The workspace owns this shared export preference; controls are projections.
  function resolveExportTab(host) {
    const tab = global.Main?.session?.getActiveTab?.();
    const root = host?.closest('[data-workspace-tab-id], [data-tab-id]');
    const owner = root?.getAttribute('data-workspace-tab-id') || root?.getAttribute('data-tab-id');
    return tab && !tab.isWelcome && (!owner || owner === String(tab.id)) ? tab : null;
  }

  function createExportMenu(container, action, contextLabel, backgroundOptions) {
    const wrapper = doc.createElement('div');
    wrapper.className = 'export-select-wrapper';
    wrapper.dataset.actionKey = action.key;
    // Export actions do not edit the graph; the preference setter tracks its own change.
    wrapper.dataset.sessionIgnoreDirty = '1';
    wrapper.dataset.contextLabel = contextLabel || '';
    const trigger = doc.createElement('button');
    trigger.type = 'button';
    trigger.className = `export-select export-select--compact-${action.key}`;
    trigger.textContent = action.label;
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    const menu = doc.createElement('div');
    menu.className = 'export-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', action.label);
    menu.setAttribute('popover', 'auto');
    menu.hidden = true;
    const close = () => keyboard.close({ restoreFocus: true });
    const keyboard = Shared.menuKeyboard.attach(menu, {
      onClose: () => menu.hidePopover?.()
    });
    let ownerTab = null;
    action.formats.forEach(format => {
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'export-menu__item';
      item.setAttribute('role', 'menuitem');
      item.dataset.format = format.key;
      item.textContent = format.label;
      const reason = getSvgCopyDisabledReason(action, format) || format.disabledReason;
      item.disabled = !!format.disabled || !!reason;
      if (reason) item.title = reason;
      item.addEventListener('click', async () => {
        if (ownerTab && resolveExportTab(container) !== ownerTab) { close(); return; }
        // Capture before any picker/clipboard await, never read another tab's choice.
        const transparentBackground = ownerTab?.uiState?.export?.transparentBackground === true;
        const tabId = ownerTab?.id || null;
        close();
        try {
          await format.handler({ transparentBackground, tabId });
        } catch (err) {
          console.error('exporter option handler error', err);
        }
      });
      menu.appendChild(item);
    });
    let checkbox = null;
    if (backgroundOptions) {
      const separator = doc.createElement('div');
      separator.className = 'export-menu__separator';
      separator.setAttribute('role', 'separator');
      checkbox = doc.createElement('button');
      checkbox.type = 'button';
      checkbox.className = 'export-menu__item export-menu__background';
      checkbox.setAttribute('role', 'menuitemcheckbox');
      checkbox.setAttribute('aria-checked', 'false');
      checkbox.title = 'Applies to PNG and SVG exports.';
      const mark = doc.createElement('span');
      mark.className = 'export-menu__check';
      mark.setAttribute('aria-hidden', 'true');
      checkbox.append(mark, doc.createTextNode('Transparent background'));
      checkbox.addEventListener('click', () => {
        if (!ownerTab || resolveExportTab(container) !== ownerTab) return;
        const checked = ownerTab.uiState?.export?.transparentBackground !== true;
        global.Main.session.setExportOptions(ownerTab.id, { transparentBackground: checked });
        checkbox.setAttribute('aria-checked', String(checked));
      });
      menu.append(separator, checkbox);
    }
    trigger.addEventListener('click', () => {
      if (!menu.hidden) { close(); return; }
      ownerTab = resolveExportTab(container);
      menu.dataset.exportOwnerTabId = ownerTab?.id || '';
      if (checkbox) checkbox.setAttribute('aria-checked', String(ownerTab?.uiState?.export?.transparentBackground === true));
      menu.hidden = false;
      menu.showPopover?.();
      keyboard.open(trigger);
      const rect = trigger.getBoundingClientRect();
      const height = menu.getBoundingClientRect().height;
      const top = rect.bottom + height + 4 > global.innerHeight && rect.top >= height + 4
        ? rect.top - height - 4
        : rect.bottom + 4;
      Shared.menuPosition.placeAtPagePoint(menu, rect.left, top);
    });
    trigger.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      if (menu.hidden) trigger.click();
      keyboard.open(trigger, { focus: event.key === 'ArrowUp' ? 'last' : 'first' });
    });
    menu.addEventListener('toggle', event => {
      if (event.newState === 'closed') keyboard.close();
    });
    wrapper.append(trigger, menu);
    container.appendChild(wrapper);
  }

  exporter.closeMenusForTab = function closeMenusForTab(tabId) {
    doc.querySelectorAll('.export-menu[data-export-owner-tab-id]').forEach(menu => {
      if (menu.dataset.exportOwnerTabId === String(tabId)) Shared.menuKeyboard.attach(menu).close();
    });
  };

  function mountControls({ container, actions, contextLabel, backgroundOptions = false }) {
    const host = resolveElement(container);
    if (!host) return;
    host.replaceChildren();
    host.classList.add('export-control-host');
    actions.forEach(action => createExportMenu(host, action, contextLabel, backgroundOptions));
  }

  function isExportOwnerActive(options) {
    return !options.tabId || global.Main?.session?.getActiveTab?.()?.id === options.tabId;
  }

  function createSvgActions(config) {
    const {
      getSvg,
      getHybridSvg,
      fileName = 'chart',
      contextLabel = 'svg-export',
      fallbackWidth,
      fallbackHeight,
      dpi,
      dpiX,
      dpiY,
      pngScale,
      hybridOptions
    } = config;
    const projectionOptions = {
      getOwnerFrame: typeof config.getOwnerFrame === 'function' ? config.getOwnerFrame : undefined,
      ownerFrame: config.ownerFrame,
      ownerElement: config.ownerElement,
      ownerPlot: config.ownerPlot,
      svgBox: config.svgBox,
      componentName: config.componentName
    };
    const resolveBackground = () => {
      if (config.backgroundColor) {
        return config.backgroundColor;
      }
      if (typeof config.getBackgroundColor === 'function') {
        try {
          return config.getBackgroundColor();
        } catch (err) {
          console.error('exporter svgActions getBackgroundColor error', err);
        }
      }
      return null;
    };
    const hybridConfig = hybridOptions && Array.isArray(hybridOptions.layers) && hybridOptions.layers.length
      ? hybridOptions
      : null;
    const resolveSvg = () => {
      try {
        return typeof getSvg === 'function' ? getSvg() : null;
      } catch (err) {
        console.error('exporter getSvg error', err);
        return null;
      }
    };
    const resolveHybridSvg = () => {
      try {
        return typeof getHybridSvg === 'function' ? (getHybridSvg() || resolveSvg()) : resolveSvg();
      } catch (err) {
        console.error('exporter getHybridSvg error', err);
        return resolveSvg();
      }
    };
    async function handle(mode, format, exportOptions = {}, preparedTarget) {
      const imageProjectionOptions = { ...projectionOptions, transparentBackground: exportOptions.transparentBackground === true, backgroundColor: resolveBackground() };
      const downloadTarget = mode === 'download'
        ? (preparedTarget || await requestDownloadTarget(fileName, format, `${contextLabel}-${format}`))
        : null;
      if (downloadTarget?.cancelled) return;
      const resolveRequiredSvg = resolver => {
        if (!isExportOwnerActive(exportOptions)) return null;
        const svgEl = resolver();
        if (!svgEl) {
          logDebug('svgActions missing element', { contextLabel, format, mode });
          return null;
        }
        return svgEl;
      };
      if (format === 'png') {
        const backgroundColor = exportOptions.transparentBackground ? 'transparent' : resolveBackground();
        const pngOptions = {
          ...imageProjectionOptions,
          contextLabel: `${contextLabel}-png`,
          fallbackWidth,
          fallbackHeight,
          dpi,
          dpiX,
          dpiY,
          pngScale,
          backgroundColor
        };
        if (mode === 'download') {
          const svgEl = resolveRequiredSvg(resolveSvg);
          if (!svgEl) return;
          const blob = await svgElementToPngBlob(svgEl, pngOptions);
          if (!blob) return;
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-png`);
        } else {
          const payloadPromise = Promise.resolve().then(async () => {
            const svgEl = resolveRequiredSvg(resolveSvg);
            if (!svgEl) {
              throw new Error('SVG element is unavailable.');
            }
            const xml = svgToXml(svgEl, `${contextLabel}-png`, imageProjectionOptions);
            if (!xml) {
              throw new Error('PNG export produced no SVG source.');
            }
            return buildPngClipboardPayloadFromSvgString(xml, {
              ...pngOptions,
              fileName
            });
          });
          const copied = await copyBlobMap(createDeferredPngClipboardBlobMap(payloadPromise), `${contextLabel}-png`);
          if (!copied) {
            warn('svgActions png copy unavailable', { contextLabel: `${contextLabel}-png` });
          }
        }
      } else if (format === 'svg') {
        const buildPayload = () => {
          const svgEl = resolveRequiredSvg(resolveSvg);
          if (!svgEl) return null;
          const xml = svgToXml(svgEl, `${contextLabel}-svg`, imageProjectionOptions);
          if (!xml) return null;
          const payload = buildSvgExportPayload(xml, {
            fileName: `${fileName}.svg`,
            contextLabel: `${contextLabel}-svg`,
            includeHtmlPreview: true
          });
          if (!payload) return null;
          console.debug('Debug: exporter svg action payload ready', {
            contextLabel: `${contextLabel}-svg`,
            mode,
            name: payload.fileName,
            clipboardTypes: Object.keys(payload.clipboardMap || {})
          }); // Debug: svg action payload trace
          return payload;
        };
        if (mode === 'download') {
          const payload = buildPayload();
          if (!payload) return;
          await saveBlobToTarget(payload.svgBlob, downloadTarget, `${contextLabel}-svg`);
        } else {
          const payloadPromise = Promise.resolve().then(buildPayload);
          const copied = await copyBlobMap(createDeferredClipboardBlobMap(payloadPromise), `${contextLabel}-svg`);
          if (!copied) {
            warn('svgActions svg copy unavailable', { contextLabel: `${contextLabel}-svg` });
          }
        }
      } else if (format === 'svg-hybrid') {
        if (!hybridConfig) {
          warn('svgActions hybrid missing config', { contextLabel });
          return;
        }
        const payloadPromise = Promise.resolve().then(() => {
          const svgEl = resolveRequiredSvg(resolveHybridSvg);
          if (!svgEl) return null;
          return buildHybridSvgExportPayload(svgEl, {
            ...imageProjectionOptions,
            ...hybridConfig,
            baseFileName: hybridConfig.baseFileName || fileName,
            contextLabel: `${contextLabel}-hybrid`
          });
        });
        if (mode === 'copy') {
          const copied = await copyBlobMap(createDeferredClipboardBlobMap(payloadPromise), `${contextLabel}-hybrid`);
          if (!copied) {
            warn('svgActions hybrid copy unavailable', { contextLabel: `${contextLabel}-hybrid` });
          }
          return;
        }
        const payload = await payloadPromise;
        if (!payload) {
          warn('svgActions hybrid payload missing', { contextLabel });
          return handle(mode, 'svg', exportOptions, downloadTarget);
        }
        if (mode === 'download') {
          await saveBlobToTarget(payload.svgBlob, downloadTarget, `${contextLabel}-hybrid`);
        }
      } else if (format === 'emf') {
        const svgEl = resolveRequiredSvg(resolveSvg);
        if (!svgEl) return;
        const backgroundColor = resolveBackground();
        const blob = await svgElementToEmfBlob(svgEl, {
          ...projectionOptions,
          contextLabel: `${contextLabel}-emf`,
          fallbackWidth,
          fallbackHeight,
          dpi,
          dpiX,
          dpiY,
          backgroundColor
        });
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-emf`);
        } else {
          const map = { [EMF_MIME_TYPE]: blob, [EMF_MIME_FALLBACK]: blob };
          const copied = await copyBlobMap(map, `${contextLabel}-emf`);
          if (!copied) {
            warn('svgActions emf copy unsupported', { contextLabel: `${contextLabel}-emf` });
            downloadBlob(blob, `${fileName}.emf`, `${contextLabel}-emf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying EMF images to the clipboard is not supported in this browser. The EMF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'pdf') {
        const svgEl = resolveRequiredSvg(resolveSvg);
        if (!svgEl) return;
        const backgroundColor = resolveBackground();
        const blob = await svgElementToPdfBlob(svgEl, {
          ...projectionOptions,
          contextLabel: `${contextLabel}-pdf`,
          fallbackWidth,
          fallbackHeight,
          dpi,
          dpiX,
          dpiY,
          pngScale,
          backgroundColor
        });
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-pdf`);
        } else {
          const copied = await copyBlobMap({ [PDF_MIME_TYPE]: blob }, `${contextLabel}-pdf`);
          if (!copied) {
            warn('svgActions pdf copy unsupported', { contextLabel: `${contextLabel}-pdf` });
            downloadBlob(blob, `${fileName}.pdf`, `${contextLabel}-pdf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying PDF images to the clipboard is not supported in this browser. The PDF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'tiff') {
        const svgEl = resolveRequiredSvg(resolveSvg);
        if (!svgEl) return;
        const backgroundColor = resolveBackground();
        const blob = await svgElementToTiffBlob(svgEl, {
          ...projectionOptions,
          contextLabel: `${contextLabel}-tiff`,
          fallbackWidth,
          fallbackHeight,
          dpi,
          dpiX,
          dpiY,
          pngScale,
          backgroundColor
        });
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-tiff`);
        } else {
          const copied = await copyBlobMap({ [TIFF_MIME_TYPE]: blob }, `${contextLabel}-tiff`);
          if (!copied) {
            warn('svgActions tiff copy unsupported', { contextLabel: `${contextLabel}-tiff` });
            downloadBlob(blob, `${fileName}.tiff`, `${contextLabel}-tiff`);
            if (typeof global.alert === 'function') {
              global.alert('Copying TIFF images to the clipboard is not supported in this browser. The TIFF file was downloaded instead.');
            }
          }
        }
      }
    }

    const hybridLabel = hybridConfig?.label || 'SVG (rasterized)';
    return [
      {
        key: 'download',
        label: 'Download',
        formats: [
          { key: 'png', label: 'PNG', handler: options => handle('download', 'png', options) },
          { key: 'svg', label: 'SVG', handler: options => handle('download', 'svg', options) },
          ...(hybridConfig ? [{ key: 'svg-hybrid', label: hybridLabel, handler: options => handle('download', 'svg-hybrid', options) }] : []),
          { key: 'emf', label: 'EMF', handler: options => handle('download', 'emf', options) },
          { key: 'pdf', label: 'PDF', handler: options => handle('download', 'pdf', options) },
          { key: 'tiff', label: 'TIFF', handler: options => handle('download', 'tiff', options) }
        ]
      },
      {
        key: 'copy',
        label: 'Copy',
        formats: [
          { key: 'png', label: 'PNG', handler: options => handle('copy', 'png', options) },
          { key: 'svg', label: 'SVG', handler: options => handle('copy', 'svg', options) },
          ...(hybridConfig ? [{ key: 'svg-hybrid', label: hybridLabel, handler: options => handle('copy', 'svg-hybrid', options) }] : [])
        ]
      }
    ];
  }

  function createCanvasActions(config) {
    const { getCanvas, getSvgString, fileName = 'chart', contextLabel = 'canvas-export', dpi, dpiX, dpiY } = config;
    const resolveCanvas = () => {
      try {
        return typeof getCanvas === 'function' ? getCanvas() : null;
      } catch (err) {
        console.error('exporter getCanvas error', err);
        return null;
      }
    };
    const resolveSvgString = async () => {
      if (typeof getSvgString !== 'function') {
        warn('canvasActions missing getSvgString', { contextLabel });
        return '';
      }
      try {
        return await Promise.resolve(getSvgString());
      } catch (err) {
        console.error('exporter canvas getSvgString error', err);
        return '';
      }
    };
    async function getPngBlob() {
      const canvas = resolveCanvas();
      if (!canvas) {
        logDebug('canvasActions missing canvas', { contextLabel });
        return null;
      }
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => {
          if (b) resolve(b);
          else reject(new Error('canvas toBlob produced empty blob'));
        }, 'image/png');
      }).catch(err => {
        console.error('exporter canvas toBlob error', err);
        return null;
      });
      if (blob) logDebug('canvasActions png ready', { contextLabel });
      return blob;
    }
    async function getEmfBlob() {
      const canvas = resolveCanvas();
      if (!canvas) {
        logDebug('canvasActions missing canvas', { contextLabel, format: 'emf' });
        return null;
      }
      let backgroundSource = config.backgroundColor;
      if (!backgroundSource && typeof config.getBackgroundColor === 'function') {
        backgroundSource = config.getBackgroundColor();
      }
      let backgroundColor = resolveBackgroundColor(backgroundSource, canvas);
      if (!backgroundColor) {
        backgroundColor = '#ffffff';
      }
      const blob = canvasToEmfBlob(canvas, { dpi, dpiX, dpiY, backgroundColor });
      if (blob && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
        console.debug('Debug: exporter canvasActions emf ready', { contextLabel });
      }
      return blob;
    }
    function resolveCanvasBackground(canvas) {
      let backgroundSource = config.backgroundColor;
      if (!backgroundSource && typeof config.getBackgroundColor === 'function') {
        backgroundSource = config.getBackgroundColor();
      }
      let backgroundColor = resolveBackgroundColor(backgroundSource, canvas);
      if (!backgroundColor) {
        backgroundColor = '#ffffff';
      }
      return backgroundColor;
    }

    async function handle(mode, format) {
      const downloadTarget = mode === 'download'
        ? await requestDownloadTarget(fileName, format, `${contextLabel}-${format}`)
        : null;
      if (downloadTarget?.cancelled) return;
      if (format === 'png') {
        const blob = await getPngBlob();
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-png`);
        } else {
          const copied = await copyBlobMap({ 'image/png': blob }, `${contextLabel}-png`);
          if (!copied) {
            warn('canvasActions png copy unavailable', { contextLabel: `${contextLabel}-png` });
          }
        }
      } else if (format === 'svg') {
        const xml = await resolveSvgString();
        if (!xml) return;
        const payload = buildSvgExportPayload(xml, {
          fileName: `${fileName}.svg`,
          contextLabel: `${contextLabel}-svg`,
          includeHtmlPreview: true
        });
        if (!payload) return;
        console.debug('Debug: exporter canvas svg payload ready', {
          contextLabel: `${contextLabel}-svg`,
          mode,
          name: payload.fileName,
          clipboardTypes: Object.keys(payload.clipboardMap || {})
        }); // Debug: canvas svg payload trace
        if (mode === 'download') {
          await saveBlobToTarget(payload.svgBlob, downloadTarget, `${contextLabel}-svg`);
        } else {
          const copied = await copyBlobMap(payload.clipboardMap, `${contextLabel}-svg`);
          if (!copied) {
            warn('canvasActions svg copy unavailable', { contextLabel: `${contextLabel}-svg` });
          }
        }
      } else if (format === 'emf') {
        const blob = await getEmfBlob();
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-emf`);
        } else {
          const map = { [EMF_MIME_TYPE]: blob, [EMF_MIME_FALLBACK]: blob };
          const copied = await copyBlobMap(map, `${contextLabel}-emf`);
          if (!copied) {
            warn('canvasActions emf copy unsupported', { contextLabel: `${contextLabel}-emf` });
            downloadBlob(blob, `${fileName}.emf`, `${contextLabel}-emf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying EMF images to the clipboard is not supported in this browser. The EMF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'pdf') {
        const canvas = resolveCanvas();
        if (!canvas) {
          logDebug('canvasActions missing canvas', { contextLabel, format: 'pdf' });
          return;
        }
        const backgroundColor = resolveCanvasBackground(canvas);
        const blob = await canvasToPdfBlob(canvas, { dpi, dpiX, dpiY, backgroundColor });
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-pdf`);
        } else {
          const copied = await copyBlobMap({ [PDF_MIME_TYPE]: blob }, `${contextLabel}-pdf`);
          if (!copied) {
            warn('canvasActions pdf copy unsupported', { contextLabel: `${contextLabel}-pdf` });
            downloadBlob(blob, `${fileName}.pdf`, `${contextLabel}-pdf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying PDF images to the clipboard is not supported in this browser. The PDF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'tiff') {
        const canvas = resolveCanvas();
        if (!canvas) {
          logDebug('canvasActions missing canvas', { contextLabel, format: 'tiff' });
          return;
        }
        const backgroundColor = resolveCanvasBackground(canvas);
        const blob = canvasToTiffBlob(canvas, { dpi, dpiX, dpiY, backgroundColor });
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-tiff`);
        } else {
          const copied = await copyBlobMap({ [TIFF_MIME_TYPE]: blob }, `${contextLabel}-tiff`);
          if (!copied) {
            warn('canvasActions tiff copy unsupported', { contextLabel: `${contextLabel}-tiff` });
            downloadBlob(blob, `${fileName}.tiff`, `${contextLabel}-tiff`);
            if (typeof global.alert === 'function') {
              global.alert('Copying TIFF images to the clipboard is not supported in this browser. The TIFF file was downloaded instead.');
            }
          }
        }
      }
    }
    return [
      {
        key: 'download',
        label: 'Download',
        formats: [
          { key: 'png', label: 'PNG', handler: () => handle('download', 'png') },
          { key: 'svg', label: 'SVG', handler: () => handle('download', 'svg') },
          { key: 'emf', label: 'EMF', handler: () => handle('download', 'emf') },
          { key: 'pdf', label: 'PDF', handler: () => handle('download', 'pdf') },
          { key: 'tiff', label: 'TIFF', handler: () => handle('download', 'tiff') }
        ]
      },
      {
        key: 'copy',
        label: 'Copy',
        formats: [
          { key: 'png', label: 'PNG', handler: () => handle('copy', 'png') },
          { key: 'svg', label: 'SVG', handler: () => handle('copy', 'svg') }
        ]
      }
    ];
  }

  function createSvgStringActions(config) {
    const { getSvgString, getDimensions, getSourceSvg, fileName = 'chart', contextLabel = 'svg-string', dpi, dpiX, dpiY, pngScale } = config;
    const resolveBackground = () => {
      if (config.backgroundColor) {
        return config.backgroundColor;
      }
      if (typeof config.getBackgroundColor === 'function') {
        try {
          return config.getBackgroundColor();
        } catch (err) {
          console.error('exporter svgString getBackgroundColor error', err);
        }
      }
      return null;
    };
    const resolveRawSvgString = async () => {
      if (typeof getSvgString !== 'function') {
        warn('svgStringActions missing getSvgString', { contextLabel });
        return '';
      }
      try {
        return await Promise.resolve(getSvgString());
      } catch (err) {
        console.error('exporter svgString getSvgString error', err);
        return '';
      }
    };
    const resolveDims = async () => {
      if (typeof getDimensions !== 'function') return {};
      try {
        const dims = await Promise.resolve(getDimensions());
        return dims || {};
      } catch (err) {
        console.error('exporter svgString getDimensions error', err);
        return {};
      }
    };
    const resolveOwnerFrame = async () => {
      if (typeof config.getOwnerFrame !== 'function') {
        return config.ownerFrame || null;
      }
      try {
        return await Promise.resolve(config.getOwnerFrame());
      } catch (err) {
        console.error('exporter svgString getOwnerFrame error', err);
        return null;
      }
    };
    const resolveSourceSvg = async () => {
      if (typeof getSourceSvg !== 'function') {
        return null;
      }
      try {
        return await Promise.resolve(getSourceSvg());
      } catch (err) {
        console.error('exporter svgString getSourceSvg error', err);
        return null;
      }
    };
    const resolveProjectedSvg = async (exportOptions = {}) => {
      if (!isExportOwnerActive(exportOptions)) return null;
      const raw = await resolveRawSvgString();
      if (!raw || !isExportOwnerActive(exportOptions)) return null;
      const [dims, ownerFrame, sourceSvg] = await Promise.all([
        resolveDims(),
        resolveOwnerFrame(),
        resolveSourceSvg()
      ]);
      const sourceFrame = !ownerFrame && sourceSvg && typeof Shared.exportProjection?.resolveOwnerFrame === 'function'
        ? Shared.exportProjection.resolveOwnerFrame(sourceSvg, {
            componentName: config.componentName || null,
            contextLabel
          })
        : null;
      const explicitOwner = ownerFrame || sourceFrame || (Number(dims.width) > 0 && Number(dims.height) > 0
        ? { width: Number(dims.width), height: Number(dims.height), authority: 'svg-string-dimensions' }
        : null);
      const projected = normalizeSvgStringProjection(raw, {
        contextLabel,
        ownerFrame: explicitOwner,
        sourceSvg: sourceSvg || undefined,
        componentName: config.componentName || null
      });
      return {
        xml: typeof exportOptions.transparentBackground === 'boolean'
          ? applySvgStringBackground(projected.xml || raw, { ...exportOptions, backgroundColor: resolveBackground() })
          : projected.xml || raw,
        width: projected.width > 0 ? projected.width : Number(dims.width),
        height: projected.height > 0 ? projected.height : Number(dims.height),
        ownerFrame: explicitOwner
      };
    };
    const buildFormatOptions = (projected, suffix) => ({
      width: projected.width,
      height: projected.height,
      fallbackWidth: projected.width,
      fallbackHeight: projected.height,
      ownerFrame: projected.ownerFrame,
      contextLabel: `${contextLabel}-${suffix}`,
      dpi,
      dpiX,
      dpiY,
      pngScale,
      backgroundColor: suffix === 'png' ? 'transparent' : resolveBackground() || '#ffffff'
    });

    async function handle(mode, format, exportOptions = {}) {
      const downloadTarget = mode === 'download'
        ? await requestDownloadTarget(fileName, format, `${contextLabel}-${format}`)
        : null;
      if (downloadTarget?.cancelled) return;
      if (format === 'png' && mode === 'copy') {
        const payloadPromise = resolveProjectedSvg(exportOptions).then(projected => {
          if (!projected?.xml) return null;
          return buildPngClipboardPayloadFromSvgString(projected.xml, {
            ...buildFormatOptions(projected, 'png'),
            fileName
          });
        });
        const copied = await copyBlobMap(createDeferredPngClipboardBlobMap(payloadPromise), `${contextLabel}-png`);
        if (!copied) {
          warn('svgStringActions png copy unavailable', { contextLabel: `${contextLabel}-png` });
        }
        return;
      }

      const projected = await resolveProjectedSvg(format === 'png' || format === 'svg' ? exportOptions : {});
      if (!projected?.xml) return;
      if (format === 'png') {
        const pngOptions = buildFormatOptions(projected, 'png');
        const blob = await svgStringToPngBlob(projected.xml, pngOptions);
        if (!blob) return;
        await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-png`);
      } else if (format === 'svg') {
        const payload = buildSvgExportPayload(projected.xml, {
          fileName: `${fileName}.svg`,
          contextLabel: `${contextLabel}-svg`,
          includeHtmlPreview: true
        });
        if (!payload) return;
        console.debug('Debug: exporter svgString svg payload ready', {
          contextLabel: `${contextLabel}-svg`,
          mode,
          name: payload.fileName,
          clipboardTypes: Object.keys(payload.clipboardMap || {})
        }); // Debug: svg string payload trace
        if (mode === 'download') {
          await saveBlobToTarget(payload.svgBlob, downloadTarget, `${contextLabel}-svg`);
        } else {
          const copied = await copyBlobMap(payload.clipboardMap, `${contextLabel}-svg`);
          if (!copied) {
            warn('svgStringActions svg copy unavailable', { contextLabel: `${contextLabel}-svg` });
          }
        }
      } else if (format === 'emf') {
        const blob = await svgStringToEmfBlob(projected.xml, buildFormatOptions(projected, 'emf'));
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-emf`);
        } else {
          const map = { [EMF_MIME_TYPE]: blob, [EMF_MIME_FALLBACK]: blob };
          const copied = await copyBlobMap(map, `${contextLabel}-emf`);
          if (!copied) {
            warn('svgStringActions emf copy unsupported', { contextLabel: `${contextLabel}-emf` });
            downloadBlob(blob, `${fileName}.emf`, `${contextLabel}-emf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying EMF images to the clipboard is not supported in this browser. The EMF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'pdf') {
        const blob = await svgStringToPdfBlob(projected.xml, buildFormatOptions(projected, 'pdf'));
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-pdf`);
        } else {
          const copied = await copyBlobMap({ [PDF_MIME_TYPE]: blob }, `${contextLabel}-pdf`);
          if (!copied) {
            warn('svgStringActions pdf copy unsupported', { contextLabel: `${contextLabel}-pdf` });
            downloadBlob(blob, `${fileName}.pdf`, `${contextLabel}-pdf`);
            if (typeof global.alert === 'function') {
              global.alert('Copying PDF images to the clipboard is not supported in this browser. The PDF file was downloaded instead.');
            }
          }
        }
      } else if (format === 'tiff') {
        const blob = await svgStringToTiffBlob(projected.xml, buildFormatOptions(projected, 'tiff'));
        if (!blob) return;
        if (mode === 'download') {
          await saveBlobToTarget(blob, downloadTarget, `${contextLabel}-tiff`);
        } else {
          const copied = await copyBlobMap({ [TIFF_MIME_TYPE]: blob }, `${contextLabel}-tiff`);
          if (!copied) {
            warn('svgStringActions tiff copy unsupported', { contextLabel: `${contextLabel}-tiff` });
            downloadBlob(blob, `${fileName}.tiff`, `${contextLabel}-tiff`);
            if (typeof global.alert === 'function') {
              global.alert('Copying TIFF images to the clipboard is not supported in this browser. The TIFF file was downloaded instead.');
            }
          }
        }
      }
    }
    return [
      {
        key: 'download',
        label: 'Download',
        formats: [
          { key: 'png', label: 'PNG', handler: options => handle('download', 'png', options) },
          { key: 'svg', label: 'SVG', handler: options => handle('download', 'svg', options) },
          { key: 'emf', label: 'EMF', handler: options => handle('download', 'emf', options) },
          { key: 'pdf', label: 'PDF', handler: options => handle('download', 'pdf', options) },
          { key: 'tiff', label: 'TIFF', handler: options => handle('download', 'tiff', options) }
        ]
      },
      {
        key: 'copy',
        label: 'Copy',
        formats: [
          { key: 'png', label: 'PNG', handler: options => handle('copy', 'png', options) },
          { key: 'svg', label: 'SVG', handler: options => handle('copy', 'svg', options) }
        ]
      }
    ];
  }

  exporter.mountSvgControls = function mountSvgControls(config) {
    const actions = createSvgActions({
      getSvg: typeof config.getSvg === 'function' ? config.getSvg : () => resolveElement(config.svgSelector),
      getHybridSvg: typeof config.getHybridSvg === 'function' ? config.getHybridSvg : null,
      fileName: config.fileName,
      contextLabel: config.contextLabel,
      fallbackWidth: config.fallbackWidth,
      fallbackHeight: config.fallbackHeight,
      dpi: config.dpi,
      dpiX: config.dpiX,
      dpiY: config.dpiY,
      pngScale: config.pngScale,
      hybridOptions: config.hybridOptions,
      backgroundColor: config.backgroundColor,
      getBackgroundColor: config.getBackgroundColor,
      getOwnerFrame: config.getOwnerFrame,
      ownerFrame: config.ownerFrame,
      ownerElement: config.ownerElement,
      ownerPlot: config.ownerPlot,
      svgBox: config.svgBox,
      componentName: config.componentName
    });
    mountControls({ container: config.container, actions, backgroundOptions: true, contextLabel: config.contextLabel || config.fileName || 'svg-export' });
  };

  exporter.mountCanvasControls = function mountCanvasControls(config) {
    const actions = createCanvasActions({
      getCanvas: typeof config.getCanvas === 'function' ? config.getCanvas : () => resolveElement(config.canvasSelector),
      getSvgString: config.getSvgString,
      fileName: config.fileName,
      contextLabel: config.contextLabel || config.fileName || 'canvas-export',
      dpi: config.dpi,
      dpiX: config.dpiX,
      dpiY: config.dpiY,
      pngScale: config.pngScale
    });
    mountControls({ container: config.container, actions, contextLabel: config.contextLabel || config.fileName || 'canvas-export' });
  };

  exporter.mountSvgStringControls = function mountSvgStringControls(config) {
    const actions = createSvgStringActions({
      getSvgString: config.getSvgString,
      getDimensions: config.getDimensions,
      getSourceSvg: config.getSourceSvg,
      fileName: config.fileName,
      contextLabel: config.contextLabel || config.fileName || 'svg-string',
      dpi: config.dpi,
      dpiX: config.dpiX,
      dpiY: config.dpiY,
      pngScale: config.pngScale,
      backgroundColor: config.backgroundColor,
      getBackgroundColor: config.getBackgroundColor,
      getOwnerFrame: config.getOwnerFrame,
      ownerFrame: config.ownerFrame,
      componentName: config.componentName
    });
    if (Array.isArray(config.extraActions) && config.extraActions.length) {
      config.extraActions.forEach(extra => {
        if (!extra || !extra.key) {
          return;
        }
        const match = actions.find(action => action.key === extra.key);
        if (match && Array.isArray(match.formats) && Array.isArray(extra.formats)) {
          match.formats.push(...extra.formats);
        } else {
          actions.push(extra);
        }
      });
    }
    mountControls({ container: config.container, actions, backgroundOptions: true, contextLabel: config.contextLabel || config.fileName || 'svg-string' });
  };

  // Expose the default PNG scale constant for external configuration
  exporter.DEFAULT_PNG_SCALE = DEFAULT_PNG_SCALE;
  exporter.DEFAULT_PNG_DPI = DEFAULT_PNG_DPI;
  exporter.CLIPBOARD_PNG_FALLBACK_SCALE = CLIPBOARD_PNG_FALLBACK_SCALE;

  // Expose scatter optimization constants and function for testing/configuration
  exporter.SCATTER_OPTIMIZATION_THRESHOLD = SCATTER_OPTIMIZATION_THRESHOLD;
  exporter.OPTIMIZED_COORDINATE_PRECISION = OPTIMIZED_COORDINATE_PRECISION;
  exporter.optimizeScatterPoints = optimizeScatterPoints;

  exporter.svgElementToPngBlob = svgElementToPngBlob;
  exporter.svgElementToEmfBlob = svgElementToEmfBlob;
  exporter.svgElementToPdfBlob = svgElementToPdfBlob;
  exporter.svgElementToTiffBlob = svgElementToTiffBlob;
  exporter.svgElementToXml = svgToXml;
  exporter.svgStringToPngBlob = svgStringToPngBlob;
  exporter.svgStringToEmfBlob = svgStringToEmfBlob;
  exporter.svgStringToPdfBlob = svgStringToPdfBlob;
  exporter.svgStringToTiffBlob = svgStringToTiffBlob;
  exporter.blobToDataUrl = blobToDataUrl;
  exporter.canvasToEmfBlob = canvasToEmfBlob;
  exporter.canvasToPdfBlob = canvasToPdfBlob;
  exporter.canvasToTiffBlob = canvasToTiffBlob;
  exporter.rewritePngResolution = rewritePngResolution;
  exporter.downloadBlob = downloadBlob;
  exporter.requestDownloadTarget = requestDownloadTarget;
  exporter.saveBlobToTarget = saveBlobToTarget;
  exporter.copyBlobMap = copyBlobMap;
  exporter.buildHybridSvg = buildHybridSvg;
  exporter.buildHybridSvgExportPayload = buildHybridSvgExportPayload;

  logDebug('module ready', {
    hasClipboardWrite: !!(global.navigator?.clipboard?.write),
    hasSerialize: typeof (Shared.serializeCleanSVG || global.serializeCleanSVG) === 'function'
  });
})(typeof window !== 'undefined' ? window : globalThis);
