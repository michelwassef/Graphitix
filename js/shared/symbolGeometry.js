(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const symbolGeometry = Shared.symbolGeometry = Shared.symbolGeometry || {};
  const ASTERISK_ARM_RATIO = 0.20;
  symbolGeometry.RENDER_GEOMETRY_VERSION = 4;
  symbolGeometry.centeredShapes = Object.freeze([
    Object.freeze({ value: 'circle-dot', label: 'Circle with dot' }),
    Object.freeze({ value: 'square-dot', label: 'Square with dot' }),
    Object.freeze({ value: 'circle-cross', label: 'Circle with cross' })
  ]);
  symbolGeometry.isCenteredShape = shape => symbolGeometry.centeredShapes.some(option => option.value === shape);

  // The center mark uses the same stroke as the perimeter. Keep it in the
  // same path for picking, independent fill opacity and vector export.
  symbolGeometry.appendCenteredShape = function(ctx, shape, x, y, r){
    if(shape === 'square-dot'){
      ctx.rect(x-r, y-r, 2*r, 2*r);
    }else{
      ctx.moveTo(x+r, y);
      ctx.arc(x, y, r, 0, 2*Math.PI);
      ctx.closePath();
    }
    if(shape === 'circle-cross'){
      const d = r / Math.SQRT2;
      ctx.moveTo(x-d,y-d);
      ctx.lineTo(x+d,y+d);
      ctx.moveTo(x-d,y+d);
      ctx.lineTo(x+d,y-d);
    }else{
      ctx.moveTo(x+r/6,y);
      ctx.arc(x,y,r/6,0,2*Math.PI);
      ctx.closePath();
    }
  };
  symbolGeometry.centeredPath = function(shape,x,y,r){
    const parts = [];
    symbolGeometry.appendCenteredShape({
      rect: (a,b,w,h) => parts.push(`M${a} ${b}h${w}v${h}h${-w}Z`),
      moveTo: (a,b) => parts.push(`M${a} ${b}`),
      lineTo: (a,b) => parts.push(`L${a} ${b}`),
      arc: (a,b,s) => parts.push(`A${s} ${s} 0 1 1 ${a-s} ${b}A${s} ${s} 0 1 1 ${a+s} ${b}`),
      closePath: () => parts.push('Z')
    },shape,x,y,r);
    return parts.join(' ');
  };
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

  // An absent policy preserves the historical radius/resize convention.
  // Fixed sizes are ordinary CSS-pixel half-dimensions, excluding stroke.
  // Adaptation to the observation count is independent of this policy.
  symbolGeometry.normalizeSizePolicy = value => value === 'fixed' ? 'fixed' : null;

  symbolGeometry.resolveXYRadius = function resolveXYRadius(value, fallback){
    if(value == null || value === '') return fallback;
    const radius = Number(value);
    return Number.isFinite(radius) && radius >= 0 ? radius : fallback;
  };

  const fixedStarRadius = radius => radius / Math.sin(2*Math.PI/5);
  symbolGeometry.fixedMarkerHalfExtent = function fixedMarkerHalfExtent(shape,radius){
    return shape === 'star' ? fixedStarRadius(radius) : radius;
  };

  // One geometric primitive for the SVG, canvas, vector export and matched
  // legend paths. Legacy profiles retain their historical minimum sizes and
  // equal-area diamond convention. Fixed geometry uses the requested maximum
  // unstroked width/height, including non-square stars, at every radius.
  function xyMarkerGeometry(shape, radius, {fixed = false, profile = 'svg'} = {}){
    const r = Math.max(0, Number(radius) || 0);
    const base = !fixed && profile === 'canvas' ? Math.max(0.2,r) : r;
    if(shape === 'circle' || !shape) return {kind:'circle', radius:base, halfExtent:base};
    const squareRadius = fixed || profile === 'canvas' ? base : Math.max(base,1);
    if(shape === 'square') return {kind:'rect',radius:squareRadius,halfExtent:squareRadius};
    let points;
    if(shape === 'triangle' || shape === 'triangle-up' || shape === 'triangle-down'){
      const direction = shape === 'triangle-down' ? -1 : 1;
      points = [[0,-direction*squareRadius],[squareRadius,direction*squareRadius],[-squareRadius,direction*squareRadius]];
    }else if(shape === 'diamond'){
      const half = fixed ? r : symbolGeometry.resolveEqualAreaHalfExtent(shape,squareRadius);
      points = [[0,-half],[half,0],[0,half],[-half,0]];
    }else if(shape === 'cross' || shape === 'plus'){
      const half = fixed ? base : Math.max(base,1);
      const bar = fixed ? half/3 : Math.max(half/3,1);
      points = shape === 'cross'
        ? [[-half,-half+bar],[-half+bar,-half],[0,-bar],[half-bar,-half],[half,-half+bar],[bar,0],
          [half,half-bar],[half-bar,half],[0,bar],[-half+bar,half],[-half,half-bar],[-bar,0]]
        : [[-bar,-half],[bar,-half],[bar,-bar],[half,-bar],[half,bar],[bar,bar],
          [bar,half],[-bar,half],[-bar,bar],[-half,bar],[-half,-bar],[-bar,-bar]];
    }else if(shape === 'asterisk'){
      const outer = fixed ? base / Math.sqrt(1-ASTERISK_ARM_RATIO**2) : base;
      points = asteriskVertices(0,0,outer);
    }else if(shape === 'star'){
      const outer = fixed ? fixedStarRadius(base) : profile === 'canvas' ? base : Math.max(base,1);
      const inner = fixed ? outer*0.45 : Math.max(outer*0.45,1);
      points = Array.from({length:10},(_,i) => {
        const angle = i*Math.PI/5-Math.PI/2, length = i%2 ? inner : outer;
        return [Math.cos(angle)*length,Math.sin(angle)*length];
      });
    }else{
      return {kind:'circle',radius:base,halfExtent:base};
    }
    return {kind:'polygon',points};
  }
  symbolGeometry.xyMarkerGeometry = xyMarkerGeometry;

  symbolGeometry.createXYMarkerNode = function createXYMarkerNode(doc,shape,x,y,radius,options){
    const geometry = xyMarkerGeometry(shape,radius,options);
    const node = doc.createElementNS('http://www.w3.org/2000/svg',geometry.kind === 'polygon' ? 'path' : geometry.kind);
    const r = geometry.radius;
    const attributes = geometry.kind === 'circle' ? {cx:x,cy:y,r}
      : geometry.kind === 'rect' ? {x:x-r,y:y-r,width:2*r,height:2*r}
      : {d:geometry.points.map(([dx,dy],i)=>`${i?'L':'M'} ${x+dx} ${y+dy}`).join(' ')+' Z'};
    for(const [key,value] of Object.entries(attributes)) node.setAttribute(key,String(value));
    return node;
  };

  symbolGeometry.appendXYMarkerPath = function appendXYMarkerPath(ctx,shape,x,y,radius,options){
    const geometry = xyMarkerGeometry(shape,radius,options);
    const r = geometry.radius;
    if(geometry.kind === 'circle'){
      ctx.moveTo(x+r,y);
      ctx.arc(x,y,r,0,2*Math.PI);
    }else if(geometry.kind === 'rect'){
      ctx.rect(x-r,y-r,2*r,2*r);
    }else{
      geometry.points.forEach(([dx,dy],i)=>i ? ctx.lineTo(x+dx,y+dy) : ctx.moveTo(x+dx,y+dy));
      ctx.closePath();
    }
  };

  // Eight flat-ended arms, as in the native Prism asterisk. A single
  // non-self-intersecting outline preserves independent fill/outline paint
  // and is identical in SVG, canvas and batched vector exports.
  function asteriskVertices(x, y, radius){
    const r = Math.max(0, Number(radius) || 0);
    const halfArm = r * ASTERISK_ARM_RATIO;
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
