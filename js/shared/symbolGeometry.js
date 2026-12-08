(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const symbolGeometry = Shared.symbolGeometry = Shared.symbolGeometry || {};
  symbolGeometry.RENDER_GEOMETRY_VERSION = 3;
  // Explicit paint channels override legacy coupled transparency. No migration
  // of old payloads is needed, and zero is a valid explicit channel.
  function normalizeAlpha(value){
    if(value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(1,Math.max(0,n)) : null;
  }
  symbolGeometry.normalizeAlpha = normalizeAlpha;
  symbolGeometry.resolvePaint = function resolvePaint(style, defaults, legacyAlpha, legacyKey = 'alpha'){
    const coupled = normalizeAlpha(style?.[legacyKey]) ?? normalizeAlpha(style?.alpha);
    const resolve = key => normalizeAlpha(style?.[key]) ?? coupled
      ?? normalizeAlpha(defaults?.[key]) ?? normalizeAlpha(legacyAlpha) ?? 0;
    return { fillOpacity:1-resolve('markerFillAlpha'), strokeOpacity:1-resolve('markerOutlineAlpha') };
  };

  // Box's historical opacity field is fill-only. Use the same resolver for
  // native projection and ordinary rendering; a missing outline remains opaque.
  symbolGeometry.resolveBoxPointPaint = function resolveBoxPointPaint(style){
    return symbolGeometry.resolvePaint({
      markerFillAlpha: normalizeAlpha(style?.markerFillAlpha) ?? (1 - (normalizeAlpha(style?.opacity) ?? 1)),
      markerOutlineAlpha: normalizeAlpha(style?.markerOutlineAlpha) ?? 0
    });
  };

  symbolGeometry.resolveEqualAreaHalfExtent = function resolveEqualAreaHalfExtent(shape, halfExtent){
    const extent = Number(halfExtent);
    if(!Number.isFinite(extent) || extent < 0){
      return 0;
    }
    return String(shape || '').toLowerCase() === 'diamond'
      ? extent * Math.SQRT2
      : extent;
  };

  // Eight flat-ended arms, as in the native Prism asterisk. A single
  // non-self-intersecting outline preserves independent fill/outline paint
  // and is identical in SVG, canvas and batched vector exports.
  function asteriskVertices(x, y, radius){
    const r = Math.max(0, Number(radius) || 0);
    const halfArm = r * 0.20;
    const tip = Math.sqrt(r * r - halfArm * halfArm);
    const step = Math.PI / 4;
    const valley = halfArm / Math.sin(step / 2);
    const vertices = [];
    for(let i = 0; i < 8; i++){
      const a = i * step;
      const ux = Math.cos(a), uy = Math.sin(a);
      vertices.push([x + tip * ux + halfArm * uy, y + tip * uy - halfArm * ux],
        [x + tip * ux - halfArm * uy, y + tip * uy + halfArm * ux],
        [x + valley * Math.cos(a + step / 2), y + valley * Math.sin(a + step / 2)]);
    }
    return vertices;
  }
  symbolGeometry.asteriskPath = function asteriskPath(x, y, radius){
    return asteriskVertices(x,y,radius).map(([px,py],i) => `${i ? 'L' : 'M'} ${px} ${py}`).join(' ') + ' Z';
  };
  symbolGeometry.appendAsteriskPath = function appendAsteriskPath(ctx,x,y,radius){
    asteriskVertices(x,y,radius).forEach(([px,py],i) => {
      if(i) ctx.lineTo(px,py);
      else ctx.moveTo(px,py);
    });
    ctx.closePath();
  };

  symbolGeometry.isRenderCacheCurrent = function isRenderCacheCurrent(cache){
    return Number(cache?.__graphitixRenderCache?.symbolGeometryVersion)
      === symbolGeometry.RENDER_GEOMETRY_VERSION;
  };

  if(typeof module !== 'undefined' && module.exports){
    module.exports = symbolGeometry;
  }
})(typeof window !== 'undefined' ? window : globalThis);
