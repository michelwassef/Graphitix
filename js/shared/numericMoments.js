/* DOM-free centered numerical primitives. Accumulators belong to one computation. */
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  // Analysis inputs may contain numeric strings, but absent cells and
  // non-numeric types are not observations. Accumulators themselves remain
  // strictly numerical and do not coerce values.
  function observation(value){
    if(typeof value !== 'number' && typeof value !== 'string') return NaN;
    if(typeof value === 'string' && !value.trim()) return NaN;
    const number = Number(value);
    return Number.isFinite(number) ? number : NaN;
  }
  function create(){
    return { count: 0, origin: 0, center: 0, M2: 0, min: Infinity, max: -Infinity };
  }
  function add(m, value){
    if(!Number.isFinite(value)) return;
    if(m.count === 0) m.origin = value;
    const shifted = value - m.origin;
    const delta = shifted - m.center;
    m.count += 1;
    m.center += delta / m.count;
    m.M2 += delta * (shifted - m.center);
    if(value < m.min) m.min = value;
    if(value > m.max) m.max = value;
  }
  function collect(values, map = value => value){
    const m = create();
    for(let i = 0; i < values.length; i++) add(m, map(values[i], i));
    return m;
  }
  const mean = m => m.count ? m.origin + m.center : NaN;
  const centered = (m, value) => (value - m.origin) - m.center;
  const variance = (m, ddof = 1) => m.count > ddof ? Math.max(0, m.M2 / (m.count - ddof)) : NaN;

  // Use dimensionless central moments for shape statistics to avoid powers
  // of the original units. The sample mean is represented as origin + center.
  function shape(values, m = collect(values)){
    const scale = Math.max(Math.abs(centered(m, m.min)), Math.abs(centered(m, m.max)));
    if(!Number.isFinite(scale) || scale === 0 || !m.count) return null;
    let s2 = 0, s3 = 0, s4 = 0;
    for(const value of values){
      if(!Number.isFinite(value)) continue;
      const d = centered(m, value) / scale;
      const square = d * d;
      s2 += square;
      s3 += square * d;
      s4 += square * square;
    }
    const second = s2 / m.count;
    return second > 0 ? {
      skewness: (s3 / m.count) / Math.pow(second, 1.5),
      kurtosis: (s4 / m.count) / (second * second)
    } : null;
  }

  function createPair(){
    return { count: 0, weight: 0, originX: 0, originY: 0, centerX: 0, centerY: 0, M2X: 0, M2Y: 0, C: 0 };
  }
  function addPair(m, x, y, weight = 1){
    if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(weight) || weight <= 0) return;
    if(!m.count){ m.originX = x; m.originY = y; }
    const sx = x - m.originX, sy = y - m.originY;
    const dx = sx - m.centerX, dy = sy - m.centerY;
    m.count += 1;
    m.weight += weight;
    const fraction = weight / m.weight;
    m.centerX += fraction * dx;
    m.centerY += fraction * dy;
    m.M2X += weight * dx * (sx - m.centerX);
    m.M2Y += weight * dy * (sy - m.centerY);
    m.C += weight * dx * (sy - m.centerY);
  }
  // Parallel central-moment combination; also supports leave-one-out
  // estimates without subtracting nearly equal covariance matrices.
  function mergePairs(a,b){
    if(!a.count) return {...b};
    if(!b.count) return {...a};
    const weight=a.weight+b.weight;
    const dx=(b.originX-a.originX)+(b.centerX-a.centerX);
    const dy=(b.originY-a.originY)+(b.centerY-a.centerY);
    const fraction=b.weight/weight, cross=a.weight*fraction;
    return {count:a.count+b.count,weight,originX:a.originX,originY:a.originY,
      centerX:a.centerX+fraction*dx,centerY:a.centerY+fraction*dy,
      M2X:a.M2X+b.M2X+cross*dx*dx,M2Y:a.M2Y+b.M2Y+cross*dy*dy,C:a.C+b.C+cross*dx*dy};
  }
  function collectPairs(xs, ys){
    const m = createPair();
    for(let i = 0; i < Math.min(xs.length, ys.length); i++) addPair(m, xs[i], ys[i]);
    return m;
  }
  function correlation(m){
    if(!(m.M2X > 0 && m.M2Y > 0)) return NaN;
    const r = (m.C / Math.sqrt(m.M2X)) / Math.sqrt(m.M2Y);
    return Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : NaN;
  }
  function predictLinear(m, x){
    if(!(m.M2X > 0)) return NaN;
    return m.originY + (m.centerY + (m.C / m.M2X) * ((x - m.originX) - m.centerX));
  }

  // Subtract in local coordinates, without rounding the center back to
  // the precision of the original observations.
  function centerVector(length, read, write, mode){
    const m = create();
    const values = mode === 'median' ? [] : null;
    for(let i = 0; i < length; i++){
      const value = read(i);
      if(!Number.isFinite(value)) continue;
      add(m, value);
      if(values) values.push(value);
    }
    if(!m.count) return 0;
    if(values){
      values.sort((a, b) => a - b);
      const mid = Math.floor(values.length / 2);
      m.origin = values[mid];
      m.center = values.length % 2 ? 0 : (values[mid - 1] - m.origin) / 2;
    }
    if(!Number.isFinite(m.center) || m.center === -m.origin) return 0;
    for(let i = 0; i < length; i++){
      const value = read(i);
      if(Number.isFinite(value)) write(i, centered(m, value));
    }
    return m.count;
  }

  // Work in dimensionless local coordinates. A finite SD may be
  // representable even when its square is not. Keep the scale outside
  // the sum of squares; use scaled original coordinates only if a
  // subtraction itself overflows (opposite-sign extreme observations).
  function scaledVector(length, read, center = true){
    let origin=0, count=0, scale=0, maxAbs=0;
    for(let i=0;i<length;i++){
      const value=read(i);
      if(!Number.isFinite(value)) continue;
      if(center&&count===0) origin=value;
      count++;
      scale=Math.max(scale,Math.abs(value-origin));
      maxAbs=Math.max(maxAbs,Math.abs(value));
    }
    const overflow=!Number.isFinite(scale);
    if(overflow) scale=maxAbs;
    if(scale===0) scale=1;
    const coordinate=value=>overflow?value/scale-origin/scale:(value-origin)/scale;
    const moments=create();
    let squares=0;
    for(let i=0;i<length;i++){
      const value=read(i);
      if(!Number.isFinite(value)) continue;
      const z=coordinate(value);
      if(center) add(moments,z);
      else squares+=z*z;
    }
    const deviation=value=>center?centered(moments,coordinate(value)):coordinate(value);
    return {count,scale,deviation,squares:center?moments.M2:squares};
  }

  function standardDeviation(length,read,ddof=1){
    const vector=scaledVector(length,read);
    return vector.count>ddof?vector.scale*Math.sqrt(Math.max(0,vector.squares/(vector.count-ddof))):NaN;
  }

  // Row/column z-scores and unit vectors share exactly the same geometry.
  function normalize(length, read, write){
    const vector=scaledVector(length,read);
    const sd=vector.count>1?Math.sqrt(vector.squares/(vector.count-1)):NaN;
    if(!(sd>0)||!Number.isFinite(sd)) return {normalized:0,skipped:true};
    for(let i=0;i<length;i++){
      const value=read(i);
      if(Number.isFinite(value)) write(i,vector.deviation(value)/sd);
    }
    return {normalized:vector.count,skipped:false};
  }

  function unitVector(length,read,write){
    const vector=scaledVector(length,read);
    const norm=Math.sqrt(vector.squares);
    // Fewer than two observed coordinates cannot correlate with any
    // other vector. Their zero representation is exact under the
    // clustering convention of distance 1 for undefined correlation.
    if(vector.count<2) return true;
    if(vector.count!==length) return false;
    if(norm>0&&Number.isFinite(norm)){
      for(let i=0;i<length;i++) write(i,vector.deviation(read(i))/norm);
    }
    // Constant complete vectors have no correlation; the optimized
    // average-linkage representation deliberately leaves them at zero.
    return true;
  }

  function pairedGeometry(xs,ys,center=true){
    const length=Math.min(xs.length,ys.length);
    const complete=i=>Number.isFinite(xs[i])&&Number.isFinite(ys[i]);
    const a=scaledVector(length,i=>complete(i)?xs[i]:NaN,center);
    const b=scaledVector(length,i=>complete(i)?ys[i]:NaN,center);
    const count=a.count;
    const normA=Math.sqrt(a.squares),normB=Math.sqrt(b.squares);
    if(!(normA>0&&normB>0)) return {count,r:NaN,sine:NaN};
    let dot=0,diff=0,sum=0;
    for(let i=0;i<length;i++){
      if(!complete(i)) continue;
      const u=a.deviation(xs[i])/normA,v=b.deviation(ys[i])/normB;
      dot+=u*v;diff+=(u-v)**2;sum+=(u+v)**2;
    }
    const r=diff===0?1:sum===0?-1:Math.max(-1,Math.min(1,dot));
    return {count,r,sine:Math.sqrt(diff)*Math.sqrt(sum)/2};
  }

  // Average ranks of finite values. Missingness is resolved by the caller
  // before ranking, especially for pairwise-complete Spearman analyses.
  function rankValues(values){
    const ordered=values.map((value,index)=>({value,index})).sort((a,b)=>a.value-b.value||a.index-b.index);
    const ranks=new Array(values.length);
    for(let start=0;start<ordered.length;){
      let end=start+1;
      while(end<ordered.length&&ordered[end].value===ordered[start].value) end++;
      const averageRank=(start+1+end)/2;
      for(let i=start;i<end;i++) ranks[ordered[i].index]=averageRank;
      start=end;
    }
    return ranks;
  }
  const api = Shared.numericMoments = Object.freeze({observation, create, add, collect, mean, centered, variance, shape,
    createPair, addPair, mergePairs, collectPairs, correlation, predictLinear, centerVector, normalize,
    standardDeviation,unitVector,pairedGeometry,rankValues});
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
