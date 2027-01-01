(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const plot3d = Shared.plot3d = Shared.plot3d || {};
  // Cached geometry must match the graph frame and annotation spacing.
  plot3d.FRAME_LAYOUT_VERSION = 3;
  const svgGeometry = Shared.svgGeometry = Shared.svgGeometry || {};

  function debugLog(){
    if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
      return;
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      console.debug.apply(console, arguments);
    }
  }

  if(typeof svgGeometry.buildCompoundLinePath !== 'function' && typeof require === 'function'){
    try{
      require('./svgGeometry.js');
    }catch(err){
      debugLog('Debug: plot3d svgGeometry helper require failed', { message: err?.message || String(err) });
    }
  }

  const TAU = Math.PI * 2;
  const NS = 'http://www.w3.org/2000/svg';
  function resolveAxisTitleGap(fontSize, requestedGap){
    if(Number.isFinite(requestedGap)){ return Math.max(0, requestedGap); }
    return Shared.chartStyle?.createAxisMetrics?.(fontSize)?.axisTitleGap
      ?? Math.max(2, Math.round(fontSize * 0.175));
  }
  const activeRotationControls = new Set();
  const rotationKeyboardShortcuts = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';
  const rotationKeyboardDescription = 'Hold Shift and use the arrow keys to rotate the 3D graph.';
  const rotationKeyboardRootAttributes = new WeakMap();

  function resolveAxisTickDecimalDigits(values){
    const ticks = Array.isArray(values)
      ? Array.from(new Set(values.filter(Number.isFinite))).sort((a, b) => a - b)
      : [];
    let minStep = Infinity;
    for(let index = 1; index < ticks.length; index += 1){
      const step = ticks[index] - ticks[index - 1];
      if(step > 0){ minStep = Math.min(minStep, step); }
    }
    if(!Number.isFinite(minStep) || minStep <= 0){ return 2; }
    return Math.max(2, Math.min(8, Math.ceil(-Math.log10(minStep)) + 1));
  }
  plot3d.resolveAxisTickDecimalDigits = resolveAxisTickDecimalDigits;

  function cloneRotationState(rotation){
    const source = rotation || {};
    const quaternion = source.quaternion || null;
    return {
      x: Number.isFinite(source.x) ? source.x : 0,
      y: Number.isFinite(source.y) ? source.y : 0,
      z: Number.isFinite(source.z) ? source.z : 0,
      quaternion: quaternion && [quaternion.w, quaternion.x, quaternion.y, quaternion.z].every(Number.isFinite)
        ? { w: quaternion.w, x: quaternion.x, y: quaternion.y, z: quaternion.z }
        : null
    };
  }

  function restoreRotationState(target, snapshot){
    if(!target || !snapshot){
      return false;
    }
    target.x = snapshot.x;
    target.y = snapshot.y;
    target.z = snapshot.z;
    target.quaternion = snapshot.quaternion
      ? { ...snapshot.quaternion }
      : createQuaternion(snapshot.x, snapshot.y, snapshot.z);
    return true;
  }

  function getRotationGestureOwner(control){
    return {
      tabId: String(control?.ownerSession?.tabId || control?.ownerSession?.id || '').trim() || null,
      componentKey: String(control?.componentKey || control?.ownerSession?.componentKey || '').trim() || null
    };
  }

  function dispatchRotationGestureEvent(control, phase, details = {}){
    if(typeof global.dispatchEvent !== 'function' || typeof global.CustomEvent !== 'function'){
      return;
    }
    const owner = getRotationGestureOwner(control);
    try{
      global.dispatchEvent(new global.CustomEvent('graphitix:plot3d-rotation-gesture', {
        detail: {
          phase,
          activeCount: activeRotationControls.size,
          tabId: owner.tabId,
          componentKey: owner.componentKey,
          ...details
        }
      }));
    }catch(err){
      debugLog('Debug: plot3d rotation gesture event dispatch failed', {
        phase,
        message: err?.message || String(err)
      });
    }
  }

  function registerActiveRotationControl(control){
    if(!control){
      return;
    }
    reconcileActiveRotationControls();
    if(activeRotationControls.has(control)){
      return;
    }
    activeRotationControls.add(control);
    dispatchRotationGestureEvent(control, 'start');
  }

  function unregisterActiveRotationControl(control, details = {}){
    if(!control || !activeRotationControls.delete(control)){
      return;
    }
    dispatchRotationGestureEvent(control, 'end', details);
  }

  let rotationRegistryReconcileDepth = 0;

  function reconcileActiveRotationControls(){
    if(rotationRegistryReconcileDepth > 0){
      return;
    }
    rotationRegistryReconcileDepth += 1;
    try{
      Array.from(activeRotationControls).forEach(control => {
        if(control?.endingGesture === true){
          return;
        }
        if(control?.pointerState?.active !== true){
          unregisterActiveRotationControl(control, {
            reason: 'registry-inactive',
            didMove: false,
            canceled: true,
            rolledBack: false
          });
          return;
        }
        const svg = control.svg || null;
        if(svg && svg.isConnected === false && typeof control.cancelActiveGesture === 'function'){
          control.cancelActiveGesture('owner-detached');
        }
      });
    }finally{
      rotationRegistryReconcileDepth -= 1;
    }
  }

  plot3d.cancelRotationGesturesForTab = function(tabId, reason){
    for(const control of activeRotationControls){
      if(getRotationGestureOwner(control).tabId === tabId) control.cancelActiveGesture(reason);
    }
  };

  plot3d.getActiveRotationGestureCount = function(){
    reconcileActiveRotationControls();
    return activeRotationControls.size;
  };

  plot3d.hasActiveRotationGesture = function(){
    return plot3d.getActiveRotationGestureCount() > 0;
  };

  plot3d.isRotationGestureActiveForTab = function(tabId, componentKey){
    const expectedTabId = String(tabId || '').trim();
    const expectedComponentKey = String(componentKey || '').trim();
    if(!expectedTabId){
      return false;
    }
    reconcileActiveRotationControls();
    return Array.from(activeRotationControls).some(control => {
      const owner = getRotationGestureOwner(control);
      return owner.tabId === expectedTabId
        && (!expectedComponentKey || owner.componentKey === expectedComponentKey);
    });
  };

  function wrapAngle(angle){
    if(!Number.isFinite(angle)){ return 0; }
    let wrapped = angle;
    while(wrapped <= -Math.PI){ wrapped += TAU; }
    while(wrapped > Math.PI){ wrapped -= TAU; }
    return Math.abs(wrapped) < 1e-12 ? 0 : wrapped;
  }

  function clamp(value, min, max){
    return Math.min(max, Math.max(min, value));
  }

  function createQuaternion(x, y, z){
    const qx = axisAngleQuaternion(1, 0, 0, x || 0);
    const qy = axisAngleQuaternion(0, 1, 0, y || 0);
    const qz = axisAngleQuaternion(0, 0, 1, z || 0);
    return normalizeQuaternion(multiplyQuaternions(qz, multiplyQuaternions(qx, qy)));
  }

  function axisAngleQuaternion(ax, ay, az, angle){
    const half = (angle || 0) / 2;
    const sinHalf = Math.sin(half);
    const length = Math.hypot(ax, ay, az) || 1;
    const normX = ax / length;
    const normY = ay / length;
    const normZ = az / length;
    return {
      w: Math.cos(half),
      x: normX * sinHalf,
      y: normY * sinHalf,
      z: normZ * sinHalf
    };
  }

  function multiplyQuaternions(a, b){
    return {
      w: (a.w * b.w) - (a.x * b.x) - (a.y * b.y) - (a.z * b.z),
      x: (a.w * b.x) + (a.x * b.w) + (a.y * b.z) - (a.z * b.y),
      y: (a.w * b.y) - (a.x * b.z) + (a.y * b.w) + (a.z * b.x),
      z: (a.w * b.z) + (a.x * b.y) - (a.y * b.x) + (a.z * b.w)
    };
  }

  function normalizeQuaternion(quat){
    if(!quat){ return { w: 1, x: 0, y: 0, z: 0 }; }
    const mag = Math.hypot(quat.w, quat.x, quat.y, quat.z) || 1;
    if(Math.abs(mag - 1) < 1e-9){ return quat; }
    quat.w /= mag;
    quat.x /= mag;
    quat.y /= mag;
    quat.z /= mag;
    return quat;
  }

  function quaternionRotateVector(quat, point){
    const q = normalizeQuaternion(quat);
    const px = point?.x || 0;
    const py = point?.y || 0;
    const pz = point?.z || 0;
    const xx = q.x * q.x;
    const yy = q.y * q.y;
    const zz = q.z * q.z;
    const xy = q.x * q.y;
    const xz = q.x * q.z;
    const yz = q.y * q.z;
    const wx = q.w * q.x;
    const wy = q.w * q.y;
    const wz = q.w * q.z;
    return {
      x: (1 - 2 * (yy + zz)) * px + 2 * (xy - wz) * py + 2 * (xz + wy) * pz,
      y: 2 * (xy + wz) * px + (1 - 2 * (xx + zz)) * py + 2 * (yz - wx) * pz,
      z: 2 * (xz - wy) * px + 2 * (yz + wx) * py + (1 - 2 * (xx + yy)) * pz
    };
  }

  function ensureQuaternion(rotation){
    if(!rotation){ return { w: 1, x: 0, y: 0, z: 0 }; }
    if(rotation.quaternion){
      return normalizeQuaternion(rotation.quaternion);
    }
    const q = createQuaternion(rotation.x || 0, rotation.y || 0, rotation.z || 0);
    rotation.quaternion = q;
    return q;
  }

  function updateEulerFromQuaternion(rotation){
    const quat = ensureQuaternion(rotation);
    const xx = quat.x * quat.x;
    const yy = quat.y * quat.y;
    const zz = quat.z * quat.z;
    const xy = quat.x * quat.y;
    const xz = quat.x * quat.z;
    const yz = quat.y * quat.z;
    const wx = quat.w * quat.x;
    const wy = quat.w * quat.y;
    const wz = quat.w * quat.z;

    const m00 = 1 - 2 * (yy + zz);
    const m01 = 2 * (xy - wz);

    const m10 = 2 * (xy + wz);
    const m11 = 1 - 2 * (xx + zz);

    const m20 = 2 * (xz - wy);
    const m21 = 2 * (yz + wx);
    const m22 = 1 - 2 * (xx + yy);

    const xAngle = Math.asin(clamp(m21, -1, 1));
    const cosX = Math.cos(xAngle);
    let yAngle;
    let zAngle;
    if(Math.abs(cosX) < 1e-6){
      // Gimbal lock: derive from alternate rows
      yAngle = 0;
      zAngle = Math.atan2(-m10, m00);
    } else {
      const sinY = -m20 / cosX;
      const cosY = m22 / cosX;
      yAngle = Math.atan2(sinY, cosY);
      const sinZ = -m01 / cosX;
      const cosZ = m11 / cosX;
      zAngle = Math.atan2(sinZ, cosZ);
    }
    rotation.x = wrapAngle(xAngle);
    rotation.y = wrapAngle(yAngle);
    rotation.z = wrapAngle(zAngle);
  }

  plot3d.createRotationState = function(defaults){
    const state = {
      x: Number.isFinite(defaults?.x) ? defaults.x : 0,
      y: Number.isFinite(defaults?.y) ? defaults.y : 0,
      z: Number.isFinite(defaults?.z) ? defaults.z : 0,
      quaternion: null
    };
    if(defaults && defaults.quaternion){
      const q = defaults.quaternion;
      if([q.w, q.x, q.y, q.z].every((val) => Number.isFinite(val))){
        state.quaternion = normalizeQuaternion({ w: q.w, x: q.x, y: q.y, z: q.z });
      }
    }
    if(!state.quaternion){
      state.quaternion = createQuaternion(state.x, state.y, state.z);
    }
    plot3d.normalizeRotation(state);
    return state;
  };

  plot3d.rotatePoint = function(point, rotation){
    if(!point){ return { x: 0, y: 0, z: 0 }; }
    const quat = ensureQuaternion(rotation);
    return quaternionRotateVector(quat, point);
  };

  plot3d.normalizeRotation = function(rotation){
    if(!rotation){ return; }
    ensureQuaternion(rotation);
    updateEulerFromQuaternion(rotation);
  };

  const DEFAULT_ROTATION_LIMITS = Object.freeze({
    x: Object.freeze({ min: -Math.PI, max: Math.PI }),
    y: Object.freeze({ min: -Math.PI, max: Math.PI }),
    z: Object.freeze({ min: -Math.PI, max: Math.PI })
  });
  plot3d.DEFAULT_ROTATION_LIMITS = DEFAULT_ROTATION_LIMITS;

  function resolveRotationLimits(input){
    const source = input || {};
    const read = (axis, aliases) => {
      const value = source[axis] || aliases.map(key => source[key]).find(Boolean) || {};
      const min = Number(value.min);
      const max = Number(value.max);
      return {
        min: Number.isFinite(min) ? min : DEFAULT_ROTATION_LIMITS[axis].min,
        max: Number.isFinite(max) && max >= (Number.isFinite(min) ? min : DEFAULT_ROTATION_LIMITS[axis].min)
          ? max
          : DEFAULT_ROTATION_LIMITS[axis].max
      };
    };
    return {
      x: read('x', ['pitch']),
      y: read('y', ['yaw']),
      z: read('z', ['roll'])
    };
  }

  plot3d.resolveRotationLimits = resolveRotationLimits;

  /**
   * Resolve the largest logical SVG frame available to a 3D component.
   * When both dimensions are known, preserve the drawable rectangle exactly;
   * the projector itself keeps the data geometry uniform. The fallback aspect
   * is used only when the layout has not supplied one of the dimensions yet.
   */
  plot3d.resolveFrameDimensions = function(options){
    const opts = options || {};
    const positiveFloor = value => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 0;
    };
    const availableWidth = positiveFloor(opts.availableWidth);
    const availableHeight = positiveFloor(opts.availableHeight);
    const fallbackWidth = Math.max(1, positiveFloor(opts.fallbackWidth) || 1);
    const fallbackHeight = Math.max(1, positiveFloor(opts.fallbackHeight) || fallbackWidth);
    const fallbackAspect = fallbackWidth / fallbackHeight;
    const width = availableWidth || Math.max(1, Math.round(
      availableHeight ? availableHeight * fallbackAspect : fallbackWidth
    ));
    const height = availableHeight || Math.max(1, Math.round(width / fallbackAspect));
    return {
      width: Math.max(1, width),
      height: Math.max(1, height),
      usedAvailableWidth: availableWidth > 0,
      usedAvailableHeight: availableHeight > 0
    };
  };

  /**
   * Return the common default anchor for a 3D graph title. The title sits in
   * the outer title band, above the projected frame, rather than being tied to
   * the current rotation or to one component's local margin formula.
   */
  plot3d.resolveDefaultTitlePosition = function(options){
    const opts = options || {};
    const margin = opts.margin || {};
    const left = Number.isFinite(Number(margin.left)) ? Number(margin.left) : 0;
    const top = Math.max(0, Number(margin.top) || 0);
    const width = Math.max(0, Number(opts.plotWidth ?? opts.width) || 0);
    const fontSize = Math.max(1, Number(opts.fontSize) || 12);
    return {
      x: left + (width / 2),
      y: Math.max(top * 0.4, fontSize * 1.6)
    };
  };

  plot3d.resolveTitleBlockExtensions = function(options = {}){
    const fallbackLineHeight = Math.max(1, Number(options.fontSize) || 12);
    const blocks = options.titleBlocks && typeof options.titleBlocks === 'object'
      ? options.titleBlocks
      : {};
    const extent = block => {
      const text = String(block?.text ?? '').replace(/\r\n?/g, '\n');
      if(!text.trim()) return 0;
      const lineCount = text.split('\n').length;
      const lineHeight = Math.max(1, Number(block?.lineHeight) || Number(block?.fontSize) || fallbackLineHeight);
      return Math.max(0, lineCount - 1) * lineHeight;
    };
    const graphTitle = extent(blocks.graphTitle);
    const axisTitles = {
      x: extent(blocks.xTitle),
      y: extent(blocks.yTitle),
      z: extent(blocks.zTitle)
    };
    return {
      graphTitle,
      axisTitles,
      right: axisTitles.y,
      bottom: graphTitle + axisTitles.x + axisTitles.z
    };
  };

  plot3d.resolveTitleFrame = function(options = {}){
    const width = Math.max(1, Number(options.width) || 1);
    const height = Math.max(1, Number(options.height) || 1);
    const sourceMargin = options.margin && typeof options.margin === 'object' ? options.margin : {};
    const readMargin = key => Math.max(0, Number(sourceMargin[key]) || 0);
    const titleExtensions = plot3d.resolveTitleBlockExtensions(options);
    const margin = {
      top: readMargin('top') + titleExtensions.graphTitle,
      right: readMargin('right'),
      bottom: readMargin('bottom') + titleExtensions.axisTitles.x + titleExtensions.axisTitles.z,
      left: readMargin('left') + titleExtensions.axisTitles.y
    };
    return {
      baseWidth: width,
      baseHeight: height,
      width: width + titleExtensions.right,
      height: height + titleExtensions.bottom,
      margin,
      plotWidth: Math.max(1, width + titleExtensions.right - margin.left - margin.right),
      plotHeight: Math.max(1, height + titleExtensions.bottom - margin.top - margin.bottom),
      titleExtensions
    };
  };

  /**
   * Return a fixed envelope for a 3D graph. The projector keeps the cube in
   * its canonical frame; this envelope reserves space around that frame for
   * the longest tick/title text at every permitted rotation. It is therefore
   * independent of the current angle and safe to restore from cache.
   */
  plot3d.resolveRotationSafeViewport = function(options){
    const opts = options || {};
    const chartStyle = opts.chartStyle || Shared.chartStyle || {};
    const canonicalWidth = Math.max(1, Number(opts.width ?? opts.baseWidth) || 1);
    const canonicalHeight = Math.max(1, Number(opts.height ?? opts.baseHeight) || 1);
    const fontSize = Math.max(1, Number(opts.fontSize) || 12);
    const tickFontSize = Math.max(1, Number(opts.tickFontSize) || fontSize);
    const axisStrokeWidth = Math.max(0, Number(opts.axisStrokeWidth) || 1);
    const tickLength = Number.isFinite(Number(opts.tickLength))
      ? Math.max(0, Number(opts.tickLength))
      : Math.max(4, Math.round(fontSize * 0.5));
    const tickLabelGap = Number.isFinite(Number(opts.tickLabelGap))
      ? Math.max(0, Number(opts.tickLabelGap))
      : (typeof chartStyle.resolveTickLabelGap === 'function'
        ? Math.max(0, Number(chartStyle.resolveTickLabelGap(fontSize, axisStrokeWidth)) || 0)
        : Math.max(2, Math.round(fontSize * 0.2)));
    const axisTitleGap = resolveAxisTitleGap(fontSize, opts.axisTitleGap);
    const textHeight = size => Math.max(1, size * 1.2);
    const measure = (value, size) => {
      const text = value == null ? '' : String(value);
      const font = typeof chartStyle.makeFont === 'function'
        ? chartStyle.makeFont(size)
        : `${size}px Arial, Helvetica, sans-serif`;
      let width = NaN;
      if(typeof chartStyle.measureText === 'function'){
        try{ width = Number(chartStyle.measureText(text, font)); }catch(_err){ width = NaN; }
      }
      if(!Number.isFinite(width) || width < 0){
        width = text.length * size * 0.6;
      }
      return { width, height: textHeight(size) };
    };
    const ticks = opts.axisTicks || {};
    const fallbackAxisTickFormatters = {};
    ['x', 'y', 'z'].forEach(axis => {
      if(typeof chartStyle.createAxisTickFormatter === 'function'){
        fallbackAxisTickFormatters[axis] = chartStyle.createAxisTickFormatter(
          Array.isArray(ticks[axis]) ? ticks[axis] : [],
          {
            notation: 'auto',
            maxDecimals: 2,
            decimalDigits: resolveAxisTickDecimalDigits(ticks[axis])
          }
        );
      }
    });
    const formatTick = (axis, value) => {
      const formatter = opts.axisTickFormatters?.[axis];
      if(typeof formatter === 'function'){
        try{ return formatter(value); }catch(_err){ /* fallback below */ }
      }
      if(typeof fallbackAxisTickFormatters[axis] === 'function'){
        return fallbackAxisTickFormatters[axis](value);
      }
      if(typeof chartStyle.formatAxisValue === 'function'){
        try{ return chartStyle.formatAxisValue(value, { axisValues: ticks[axis], maxDecimals: 2 }); }catch(_err){ /* fallback below */ }
      }
      return Number.isFinite(value) ? String(value) : '';
    };
    const labels = opts.axisLabels || {};
    const titleExtensions = plot3d.resolveTitleBlockExtensions({
      titleBlocks: opts.titleBlocks,
      fontSize
    });
    const axisDiagnostics = {};
    let maxReserve = 0;
    ['x', 'y', 'z'].forEach(axis => {
      const titleBlock = opts.titleBlocks?.[`${axis}Title`] || null;
      const baselineTitle = String(titleBlock?.text ?? labels[axis] ?? axis.toUpperCase())
        .replace(/\r\n?/g, '\n')
        .split('\n')[0];
      const titleFontSize = Math.max(1, Number(titleBlock?.fontSize) || fontSize);
      const title = measure(baselineTitle, titleFontSize);
      let maxTick = { width: 0, height: textHeight(tickFontSize), text: '' };
      const values = Array.isArray(ticks[axis]) ? ticks[axis] : [];
      values.forEach(value => {
        const text = formatTick(axis, value);
        const measured = measure(text, tickFontSize);
        if(measured.width > maxTick.width){
          maxTick = { ...measured, text };
        }
      });
      // Tick labels face perpendicular to their axis, so their complete width
      // extends outward from the tick clearance. Axis titles follow the axis;
      // their width runs along the axis and must not become radial margin.
      // Using title width here made short 3D frames reserve a large margin on
      // every side and left the cube in a much smaller inner box.
      const tickCenterOffset = tickLength + tickLabelGap;
      const tickNormalExtent = tickCenterOffset + maxTick.width;
      const tickRadius = Math.hypot(tickNormalExtent, maxTick.height / 2);
      const titleNormalExtent = tickNormalExtent + axisTitleGap + title.height;
      const titleRadius = titleNormalExtent;
      // Keep a small shared edge buffer for antialiased, rotated glyphs.
      const reserve = Math.max(
        tickRadius,
        titleRadius
      ) + (axisStrokeWidth / 2) + 4;
      maxReserve = Math.max(maxReserve, reserve);
      axisDiagnostics[axis] = {
        title: title.width,
        maxTick: maxTick.width,
        reserve
      };
    });
    const reserve = Math.ceil(Math.max(fontSize, maxReserve));
    const rotationLimits = resolveRotationLimits(opts.rotationLimits);
    const viewport = {
      baseWidth: canonicalWidth,
      baseHeight: canonicalHeight,
      minX: -reserve,
      minY: -reserve,
      maxX: canonicalWidth + reserve,
      maxY: canonicalHeight + reserve,
      width: canonicalWidth + reserve * 2,
      height: canonicalHeight + reserve * 2,
      left: reserve,
      right: reserve,
      top: reserve,
      bottom: reserve,
      reserve,
      requiredMargin: reserve,
      titleExtensions,
      rotationLimits,
      diagnostics: {
        axis: axisDiagnostics,
        reserve,
        canonicalWidth,
        canonicalHeight
      }
    };
    debugLog('Debug: plot3d rotation-safe viewport resolved', {
      width: viewport.width,
      height: viewport.height,
      reserve,
      rotationLimits
    });
    return viewport;
  };

  /**
   * Apply the rotation-safe envelope inside the canonical SVG viewport. The
   * SVG must remain the user's fixed drawing frame; only the projected plot
   * frame moves inward to make room for labels at every permitted rotation.
   */
  plot3d.resolveRotationSafeMargin = function(options){
    const opts = options || {};
    const source = opts.margin || {};
    const safe = opts.safeViewport || opts.viewport || opts;
    const reserve = Number(safe.requiredMargin ?? safe.reserve ?? safe.diagnostics?.reserve);
    // resolveRotationSafeViewport already includes stroke expansion and a
    // small edge clearance. Do not add another clearance here: it shrinks the
    // projected cube twice and was the source of avoidable 3D whitespace.
    const required = Number.isFinite(reserve) && reserve > 0 ? reserve : 0;
    const read = key => {
      const value = Number(source[key]);
      return Number.isFinite(value) && value >= 0 ? value : 0;
    };
    const margin = {
      top: Math.max(read('top'), required),
      right: Math.max(read('right'), required),
      bottom: Math.max(read('bottom'), required),
      left: Math.max(read('left'), required)
    };
    return margin;
  };

  plot3d.isLegendPointerTarget = function(target){
    if(!target){ return false; }
    if(target.dataset && target.dataset.legendKey){
      return true;
    }
    if(typeof target.closest === 'function'){
      const interactive = target.closest('[data-legend-key]');
      if(interactive){
        return true;
      }
    }
    return false;
  };

  plot3d.isInteractivePointerTarget = function(target){
    if(!target){ return false; }
    if(plot3d.isLegendPointerTarget(target)){
      debugLog('Debug: plot3d pointer target bypass', { reason: 'legend', tag: target.tagName || null });
      return true;
    }
    const dataset = target.dataset || {};
    if(dataset.fontEditable === '1'){
      debugLog('Debug: plot3d pointer target bypass', { reason: 'font-editable', tag: target.tagName || null });
      return true;
    }
    if(dataset.inlineEditable === '1'){
      debugLog('Debug: plot3d pointer target bypass', { reason: 'inline-editable', tag: target.tagName || null });
      return true;
    }
    const hasContentEditable = typeof target.getAttribute === 'function' && String(target.getAttribute('contenteditable') || '').toLowerCase() === 'true';
    if(hasContentEditable){
      debugLog('Debug: plot3d pointer target bypass', { reason: 'contenteditable', tag: target.tagName || null });
      return true;
    }
    const classList = target.classList || null;
    if(classList && (classList.contains('inline-edit-overlay') || classList.contains('inline-edit-input') || classList.contains('inline-edit-measure'))){
      debugLog('Debug: plot3d pointer target bypass', { reason: 'inline-editor-class', tag: target.tagName || null });
      return true;
    }
    if(typeof target.closest === 'function'){
      const selectors = [
        '[data-font-editable="1"]',
        '[data-inline-editable="1"]',
        '.inline-edit-overlay',
        '.inline-edit-input',
        '.inline-edit-measure',
        '[contenteditable="true"]'
      ];
      for(let i = 0; i < selectors.length; i += 1){
        const sel = selectors[i];
        if(target.closest(sel)){
          debugLog('Debug: plot3d pointer target bypass', { reason: sel, tag: target.tagName || null });
          return true;
        }
      }
    }
    return false;
  };

  function clearManagedRotationClickSuppression(control){
    if(!control){
      return;
    }
    control.suppressClickGeneration = (Number(control.suppressClickGeneration) || 0) + 1;
    control.suppressNextClick = false;
  }

  function armManagedRotationClickSuppression(control){
    if(!control){
      return;
    }
    const generation = (Number(control.suppressClickGeneration) || 0) + 1;
    control.suppressClickGeneration = generation;
    control.suppressNextClick = true;
    const clear = () => {
      if(control.suppressClickGeneration === generation){
        control.suppressNextClick = false;
      }
    };
    if(typeof global.requestAnimationFrame === 'function'){
      global.requestAnimationFrame(clear);
    }else{
      global.setTimeout(clear, 16);
    }
  }

  function resolveManagedRotationControl(target){
    if(!target || typeof target.closest !== 'function'){
      return null;
    }
    const svg = target.closest('svg[data-rotation-controls-attached="true"]');
    const control = svg?.__plot3dRotationControl || null;
    if(!control || control.managesGraphEditGesture !== true){
      return null;
    }
    if(control.ownerSession && control.componentKey
      && typeof plot3d.isRotationOwnerActive === 'function'
      && !plot3d.isRotationOwnerActive(control.ownerSession, control.componentKey, svg)){
      return null;
    }
    if(typeof control.shouldIgnorePointer === 'function'){
      try{
        if(control.shouldIgnorePointer({ target })){
          return null;
        }
      }catch(err){
        debugLog('Debug: plot3d managed gesture target check failed', {
          label: control.label || null,
          message: err?.message || String(err)
        });
        return null;
      }
    }
    return { svg, control };
  }

  plot3d.isManagedRotationGestureTarget = function(target){
    return !!resolveManagedRotationControl(target);
  };

  plot3d.consumeManagedRotationClick = function(target){
    const resolved = resolveManagedRotationControl(target);
    if(!resolved || resolved.control.suppressNextClick !== true){
      return false;
    }
    clearManagedRotationClickSuppression(resolved.control);
    return true;
  };

  plot3d.isRotationOwnerTabActive = function(ownerSession, componentKey){
    const tabId = String(ownerSession?.tabId || ownerSession?.id || '').trim();
    const key = String(componentKey || ownerSession?.componentKey || '').trim();
    if(!tabId || !key){
      return false;
    }
    const ownerComponentKey = String(ownerSession?.componentKey || '').trim();
    if(ownerComponentKey && ownerComponentKey !== key){
      return false;
    }
    const workspaceState = global.Main?.session?.workspaceState || null;
    if(!workspaceState || typeof workspaceState !== 'object'){
      // Unit/non-workspace hosts have no workspace owner registry. Exact DOM
      // ownership is still enforced by isRotationOwnerActive when an SVG exists.
      return true;
    }
    const activeTabId = String(workspaceState.activeTabId || '').trim();
    if(!activeTabId || activeTabId !== tabId){
      return false;
    }
    if(Array.isArray(workspaceState.tabs)){
      const activeTab = workspaceState.tabs.find(tab => String(tab?.id || '').trim() === activeTabId) || null;
      const activeType = String(activeTab?.type || '').trim();
      if(!activeTab || activeType !== key){
        return false;
      }
    }
    return true;
  };

  /**
   * Return true only when a rotation callback still owns the currently active
   * workspace projection and the supplied SVG is the DOM node mounted for that
   * exact tab. Rotation callbacks are asynchronous, so component-level
   * "active" mirrors are not a sufficient ownership guard after a tab switch.
   */
  plot3d.isRotationOwnerActive = function(ownerSession, componentKey, svgEl){
    const tabId = String(ownerSession?.tabId || ownerSession?.id || '').trim();
    const key = String(componentKey || ownerSession?.componentKey || '').trim();
    if(!plot3d.isRotationOwnerTabActive(ownerSession, key)
      || !svgEl
      || svgEl.isConnected !== true){
      return false;
    }

    const stampedTabId = String(svgEl.dataset?.workspaceTabId || svgEl.dataset?.tabId || '').trim();
    if(stampedTabId && stampedTabId !== tabId){
      return false;
    }
    const ownerSvg = ownerSession?.refs?.rotationSvg || ownerSession?.refs?.svg || null;
    if(ownerSvg && ownerSvg !== svgEl){
      return false;
    }

    const getMountedRoot = Shared.workspaceTabs?.getMountedRoot;
    const mountedRoot = typeof getMountedRoot === 'function'
      ? getMountedRoot(tabId, key)
      : (ownerSession?.refs?.root || ownerSession?.root || null);
    if(!mountedRoot || mountedRoot.isConnected === false){
      return false;
    }
    if(typeof mountedRoot.contains !== 'function' || !mountedRoot.contains(svgEl)){
      return false;
    }
    return true;
  };

  function resolveSvgViewportLength(svgEl, attrName, fallback){
    const baseDatasetKey = attrName === 'width' ? 'plot3dBaseWidth' : 'plot3dBaseHeight';
    const baseLength = Number(svgEl?.dataset?.[baseDatasetKey]);
    if(Number.isFinite(baseLength) && baseLength > 0){ return baseLength; }
    const rawAttr = Number(svgEl && typeof svgEl.getAttribute === 'function' ? svgEl.getAttribute(attrName) : NaN);
    if(Number.isFinite(rawAttr) && rawAttr > 0){ return rawAttr; }
    const box = svgEl?.viewBox?.baseVal || null;
    const boxValue = attrName === 'width' ? box?.width : box?.height;
    if(Number.isFinite(boxValue) && boxValue > 0){ return boxValue; }
    const bboxValue = attrName === 'width' ? svgEl?.clientWidth : svgEl?.clientHeight;
    if(Number.isFinite(bboxValue) && bboxValue > 0){ return bboxValue; }
    const fallbackValue = Number(fallback);
    return Number.isFinite(fallbackValue) && fallbackValue > 0 ? fallbackValue : 1;
  }

  plot3d.ensureRotationHitSurface = function(svgEl, options){
    if(!svgEl || typeof svgEl.querySelector !== 'function'){
      return null;
    }
    const opts = options || {};
    const width = resolveSvgViewportLength(svgEl, 'width', opts.width);
    const height = resolveSvgViewportLength(svgEl, 'height', opts.height);
    let surface = svgEl.querySelector('[data-plot3d-rotation-hit-surface="1"]');
    if(!surface){
      surface = (svgEl.ownerDocument || global.document).createElementNS(NS, 'rect');
      surface.setAttribute('data-plot3d-rotation-hit-surface', '1');
      surface.setAttribute('aria-hidden', 'true');
    }
    surface.setAttribute('x', '0');
    surface.setAttribute('y', '0');
    surface.setAttribute('width', String(width));
    surface.setAttribute('height', String(height));
    surface.setAttribute('fill', 'transparent');
    surface.setAttribute('stroke', 'none');
    surface.setAttribute('pointer-events', 'all');
    if(surface.style){
      surface.style.pointerEvents = 'all';
      surface.style.cursor = 'inherit';
    }
    if(surface.parentNode !== svgEl){
      svgEl.insertBefore(surface, svgEl.firstChild || null);
    }else if(svgEl.firstChild !== surface){
      svgEl.insertBefore(surface, svgEl.firstChild || null);
    }
    debugLog('Debug: plot3d rotation hit surface ensured', {
      label: opts.debugLabel || opts.label || 'plot3d-rotation',
      width,
      height
    });
    return surface;
  };

  plot3d.applyLegendPointerGuards = function(element, options){
    if(!element){ return; }
    const label = options && options.label ? options.label : null;
    element.addEventListener('pointerdown', function(evt){
      if(evt){ evt.stopPropagation(); }
      debugLog('Debug: plot3d legend pointerdown intercepted', { label });
    });
  };

  plot3d.attachRotationControls = function(svgEl, options){
    if(!svgEl){ return; }
    const opts = options || {};
    const resolveRotationScale = (value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? numeric : 0.01;
    };
    const resolveIgnorePointer = (fn) => {
      if(typeof fn === 'function'){
        return fn;
      }
      return function(event){
        return plot3d.isInteractivePointerTarget(event && event.target);
      };
    };
    const existingControl = svgEl.__plot3dRotationControl || null;
    if(svgEl.dataset.rotationControlsAttached === 'true'){
      if(existingControl){
        const nextState = opts.state || existingControl.state || plot3d.createRotationState();
        const nextOwnerSession = opts.ownerSession || null;
        const nextComponentKey = String(opts.componentKey || '').trim();
        const ownerBindingChanged = existingControl.state !== nextState
          || existingControl.ownerSession !== nextOwnerSession
          || existingControl.componentKey !== nextComponentKey;
        if(ownerBindingChanged && typeof existingControl.cancelActiveGesture === 'function'){
          existingControl.cancelActiveGesture('rebind');
        }
        if(ownerBindingChanged){
          existingControl.bindingGeneration = (Number(existingControl.bindingGeneration) || 0) + 1;
        }
        existingControl.state = nextState;
        existingControl.shouldIgnorePointer = resolveIgnorePointer(opts.shouldIgnorePointer);
        existingControl.label = opts.debugLabel || existingControl.label || 'plot3d-rotation';
        existingControl.onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
        existingControl.onStart = typeof opts.onStart === 'function' ? opts.onStart : null;
        existingControl.onEnd = typeof opts.onEnd === 'function' ? opts.onEnd : null;
        existingControl.rotationScale = resolveRotationScale(opts.rotationScale);
        existingControl.managesGraphEditGesture = opts.managesGraphEditGesture === true;
        existingControl.ownerSession = nextOwnerSession;
        existingControl.componentKey = nextComponentKey;
        existingControl.keyboardFocusTarget = opts.keyboardFocusTarget === true;
        existingControl.keyboardLabel = String(opts.keyboardLabel || '3D graph');
        plot3d.syncRotationKeyboardSemantics(svgEl, {
          focusTarget: existingControl.keyboardFocusTarget,
          label: existingControl.keyboardLabel
        });
        if(!existingControl.pointerState?.active){
          clearManagedRotationClickSuppression(existingControl);
        }
        svgEl.style.cursor = existingControl.pointerState?.startingRotation ? 'grabbing' : 'grab';
        svgEl.style.touchAction = 'none';
        svgEl.style.userSelect = 'none';
        svgEl.style.webkitUserSelect = 'none';
        debugLog('Debug: plot3d rotation controls rebound', { label: existingControl.label });
        return;
      }
      delete svgEl.dataset.rotationControlsAttached;
    }
    const control = {
      state: opts.state || plot3d.createRotationState(),
      shouldIgnorePointer: resolveIgnorePointer(opts.shouldIgnorePointer),
      label: opts.debugLabel || 'plot3d-rotation',
      onChange: typeof opts.onChange === 'function' ? opts.onChange : null,
      onStart: typeof opts.onStart === 'function' ? opts.onStart : null,
      onEnd: typeof opts.onEnd === 'function' ? opts.onEnd : null,
      rotationScale: resolveRotationScale(opts.rotationScale),
      managesGraphEditGesture: opts.managesGraphEditGesture === true,
      ownerSession: opts.ownerSession || null,
      componentKey: String(opts.componentKey || '').trim(),
      keyboardFocusTarget: opts.keyboardFocusTarget === true,
      keyboardLabel: String(opts.keyboardLabel || '3D graph'),
      suppressNextClick: false,
      suppressClickGeneration: 0,
      bindingGeneration: 1,
      pointerState: null,
      cancelActiveGesture: null,
      svg: svgEl,
      endingGesture: false
    };
    svgEl.__plot3dRotationControl = control;
    svgEl.dataset.rotationControlsAttached = 'true';
    plot3d.syncRotationKeyboardSemantics(svgEl, {
      focusTarget: control.keyboardFocusTarget,
      label: control.keyboardLabel
    });
    svgEl.style.cursor = 'grab';
    svgEl.style.touchAction = 'none';
    svgEl.style.userSelect = 'none';
    svgEl.style.webkitUserSelect = 'none';
    const pointerState = {
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
      captured: false,
      moved: false,
      binding: null,
      startingRotation: null
    };
    control.pointerState = pointerState;
    const selectionGuards = { applied: false, previous: null };
    const disableSelection = () => {
      if(selectionGuards.applied){ return; }
      const doc = svgEl.ownerDocument || global.document;
      const body = doc && doc.body;
      if(!body){ return; }
      selectionGuards.previous = {
        userSelect: body.style.userSelect,
        webkitUserSelect: body.style.webkitUserSelect
      };
      body.style.userSelect = 'none';
      body.style.webkitUserSelect = 'none';
      selectionGuards.applied = true;
      debugLog('Debug: plot3d selection disabled', { label: control.label });
    };
    const restoreSelection = () => {
      if(!selectionGuards.applied){ return; }
      const doc = svgEl.ownerDocument || global.document;
      const body = doc && doc.body;
      if(body){
        body.style.userSelect = selectionGuards.previous ? selectionGuards.previous.userSelect : '';
        body.style.webkitUserSelect = selectionGuards.previous ? selectionGuards.previous.webkitUserSelect : '';
      }
      selectionGuards.applied = false;
      selectionGuards.previous = null;
      debugLog('Debug: plot3d selection restored', { label: control.label });
    };
    const isBindingOwnerActive = binding => {
      if(!binding?.ownerSession || !binding?.componentKey){
        return true;
      }
      return plot3d.isRotationOwnerActive(binding.ownerSession, binding.componentKey, svgEl);
    };
    const captureBinding = () => ({
      generation: Number(control.bindingGeneration) || 0,
      state: control.state || (control.state = plot3d.createRotationState()),
      shouldIgnorePointer: control.shouldIgnorePointer,
      label: control.label,
      onChange: control.onChange,
      onStart: control.onStart,
      onEnd: control.onEnd,
      rotationScale: control.rotationScale,
      managesGraphEditGesture: control.managesGraphEditGesture === true,
      ownerSession: control.ownerSession || null,
      componentKey: control.componentKey || ''
    });
    control.rotateByKeyboard = event => {
      const key = String(event?.key || '');
      if(!event || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
        || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)
        || pointerState.active || control.endingGesture){
        return false;
      }
      const binding = captureBinding();
      if(!isBindingOwnerActive(binding)){
        return false;
      }
      const step = 12;
      const dx = key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0;
      const dy = key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0;
      const scale = binding.rotationScale || 0.01;
      event.preventDefault?.();
      invokeBindingCallback(binding, 'onStart', [event, binding.state]);
      const state = binding.state;
      const yawQuat = axisAngleQuaternion(0, 1, 0, dx * scale);
      const pitchQuat = axisAngleQuaternion(1, 0, 0, dy * scale);
      const deltaQuat = normalizeQuaternion(multiplyQuaternions(yawQuat, pitchQuat));
      const currentQuat = ensureQuaternion(state);
      state.quaternion = normalizeQuaternion(multiplyQuaternions(deltaQuat, currentQuat));
      plot3d.normalizeRotation(state);
      invokeBindingCallback(binding, 'onChange', [event, state, { reason: 'keyboard', key }]);
      invokeBindingCallback(binding, 'onEnd', [event, state, {
        reason: 'keyboard',
        didMove: true,
        canceled: false,
        rolledBack: false
      }]);
      return true;
    };
    const invokeBindingCallback = (binding, callbackName, args) => {
      const callback = binding?.[callbackName];
      if(typeof callback !== 'function'){
        return;
      }
      try {
        callback(...args);
      } catch(err){
        debugLog(`Debug: plot3d rotation ${callbackName} callback error`, {
          label: binding?.label || control.label,
          message: err && err.message
        });
      }
    };
    const recordRotation = (binding, from, to) => {
      const { ownerSession, componentKey } = binding;
      const tabId = ownerSession?.tabId;
      const manager = Shared.undoManager;
      if(!binding.managesGraphEditGesture || !tabId || !componentKey || !manager?.recordStateChange) return;
      manager.recordStateChange({
        label: `${componentKey}:rotation`, tabId, from, to,
        equals: (a,b) => JSON.stringify(a) === JSON.stringify(b),
        apply(value){
          // Tab restoration may replace the SVG and its live callbacks.
          const svg = ownerSession.refs?.rotationSvg || ownerSession.refs?.svg;
          const live = svg?.__plot3dRotationControl;
          if(!live || live.ownerSession !== ownerSession || live.componentKey !== componentKey
            || live.pointerState?.active || !plot3d.isRotationOwnerActive(ownerSession,componentKey,svg)) return manager.BLOCKED;
          restoreRotationState(live.state,value);
          invokeBindingCallback(live,'onChange',[null,live.state,{reason:'history'}]);
          invokeBindingCallback(live,'onEnd',[null,live.state,{reason:'history',didMove:true,canceled:false}]);
          return true;
        }
      });
    };
    const stopDrag = (event, reason, options = {}) => {
      if(!pointerState.active){ return false; }
      if(event && event.pointerId !== pointerState.pointerId){ return false; }
      const binding = pointerState.binding || captureBinding();
      control.endingGesture = true;
      pointerState.active = false;
      const startingRotation = pointerState.startingRotation;
      const started = startingRotation !== null;
      const didMove = pointerState.moved === true;
      const canceled = options.canceled === true || !isBindingOwnerActive(binding);
      let rolledBack = false;
      if(canceled && didMove && pointerState.startingRotation){
        rolledBack = restoreRotationState(binding.state, pointerState.startingRotation);
        if(rolledBack && isBindingOwnerActive(binding)){
          invokeBindingCallback(binding, 'onChange', [event, binding.state, {
            reason: reason || 'canceled',
            rollback: true
          }]);
        }
      }
      pointerState.moved = false;
      const capturedPointerId = pointerState.pointerId;
      const hadCapture = pointerState.captured;
      pointerState.pointerId = null;
      pointerState.captured = false;
      pointerState.binding = null;
      pointerState.startingRotation = null;
      svgEl.style.cursor = 'grab';
      try {
        if(hadCapture && typeof svgEl.releasePointerCapture === 'function'){
          svgEl.releasePointerCapture(capturedPointerId);
        }
      } catch(err){
        debugLog('Debug: plot3d rotation pointer capture release error', {
          label: binding.label,
          message: err && err.message
        });
      }
      restoreSelection();
      const finalReason = reason || 'unknown';
      if(!canceled && didMove && finalReason === 'pointerup' && binding.managesGraphEditGesture === true){
        // Browser click follows pointerup in the same interaction turn. Keep the
        // exemption alive for only that turn so a later ordinary click cannot be
        // mistaken for part of the rotation gesture.
        armManagedRotationClickSuppression(control);
      }else if(options.preserveClickSuppression !== true){
        clearManagedRotationClickSuppression(control);
      }
      debugLog('Debug: plot3d rotation drag end', {
        label: binding.label,
        reason: finalReason,
        didMove,
        rotation: { x: binding.state.x, y: binding.state.y, z: binding.state.z }
      });
      try{
        if(started) invokeBindingCallback(binding, 'onEnd', [event, binding.state, {
          reason: finalReason,
          didMove,
          canceled,
          rolledBack
        }]);
        if(!canceled && didMove) recordRotation(binding,startingRotation,cloneRotationState(binding.state));
      }finally{
        control.endingGesture = false;
        unregisterActiveRotationControl(control, {
          reason: finalReason,
          didMove,
          canceled,
          rolledBack
        });
      }
      return true;
    };
    control.cancelActiveGesture = reason => stopDrag(null, reason || 'canceled', { canceled: true });
    const pressRotation = (event) => {
      if(!event || event.button !== 0 || event.isPrimary === false){ return; }
      if(pointerState.active){
        return;
      }
      const binding = captureBinding();
      const ignorePointer = typeof binding.shouldIgnorePointer === 'function'
        ? binding.shouldIgnorePointer
        : resolveIgnorePointer(null);
      if(ignorePointer(event)){
        debugLog('Debug: plot3d rotation pointerdown ignored', {
          label: binding.label,
          tag: event.target && event.target.tagName
        });
        return;
      }
      if(!isBindingOwnerActive(binding)){
        debugLog('Debug: plot3d rotation pointerdown rejected for stale owner', { label: binding.label });
        return;
      }
      pointerState.active = true;
      pointerState.pointerId = event.pointerId;
      pointerState.lastX = event.clientX;
      pointerState.lastY = event.clientY;
      pointerState.captured = false;
      pointerState.moved = false;
      pointerState.binding = binding;
      clearManagedRotationClickSuppression(control);
    };
    const startDrag = (event, binding) => {
      pointerState.startingRotation = cloneRotationState(binding.state);
      if(typeof svgEl.setPointerCapture === 'function'){
        try {
          svgEl.setPointerCapture(event.pointerId);
          pointerState.captured = true;
        } catch(err){
          debugLog('Debug: plot3d rotation pointer capture skipped', {
            label: binding.label,
            message: err && err.message
          });
        }
      }
      svgEl.style.cursor = 'grabbing';
      disableSelection();
      registerActiveRotationControl(control);
      debugLog('Debug: plot3d rotation drag start', { label: binding.label, pointerId: event.pointerId });
      invokeBindingCallback(binding, 'onStart', [event, binding.state]);
    };
    const moveDrag = (event) => {
      if(!pointerState.active || !event){ return; }
      if(event.pointerId !== pointerState.pointerId){ return; }
      const binding = pointerState.binding;
      if(!binding
        || binding.generation !== (Number(control.bindingGeneration) || 0)
        || !isBindingOwnerActive(binding)){
        stopDrag(event, 'owner-inactive', { canceled: true });
        return;
      }
      const dx = event.clientX - pointerState.lastX;
      const dy = event.clientY - pointerState.lastY;
      if(!pointerState.startingRotation){
        // Keep the native click target until movement establishes drag intent.
        if(dx * dx + dy * dy < 16) return;
        startDrag(event, binding);
        if(!pointerState.active || pointerState.binding !== binding) return;
      }
      pointerState.lastX = event.clientX;
      pointerState.lastY = event.clientY;
      const scale = binding.rotationScale || 0.01;
      const yawAngle = dx * scale;
      const pitchAngle = dy * scale;
      if(yawAngle === 0 && pitchAngle === 0){
        return;
      }
      pointerState.moved = true;
      const state = binding.state;
      const yawQuat = axisAngleQuaternion(0, 1, 0, yawAngle);
      const pitchQuat = axisAngleQuaternion(1, 0, 0, pitchAngle);
      const deltaQuat = normalizeQuaternion(multiplyQuaternions(yawQuat, pitchQuat));
      const currentQuat = ensureQuaternion(state);
      state.quaternion = normalizeQuaternion(multiplyQuaternions(deltaQuat, currentQuat));
      plot3d.normalizeRotation(state);
      debugLog('Debug: plot3d rotation updated', {
        label: binding.label,
        rotation: { x: state.x, y: state.y, z: state.z }
      });
      invokeBindingCallback(binding, 'onChange', [event, state]);
    };
    svgEl.addEventListener('pointerdown', pressRotation);
    svgEl.addEventListener('pointermove', moveDrag);
    svgEl.addEventListener('pointerup', function(evt){ stopDrag(evt, 'pointerup'); });
    svgEl.addEventListener('pointercancel', function(evt){ stopDrag(evt, 'pointercancel', { canceled: true }); });
    svgEl.addEventListener('pointerleave', function(evt){
      if(pointerState.active && pointerState.captured){
        return;
      }
      stopDrag(evt, 'pointerleave', { canceled: true });
    });
    svgEl.addEventListener('lostpointercapture', function(evt){
      // Touch transfers implicit capture from the pressed child to this SVG.
      if(evt.target === svgEl) stopDrag(evt, 'lostpointercapture', { canceled: true });
    });
    svgEl.addEventListener('keydown', function(evt){
      if(evt?.target === svgEl){
        control.rotateByKeyboard?.(evt);
      }
    });
  };

  plot3d.rotateByKeyboard = function(svgEl, event){
    return svgEl?.__plot3dRotationControl?.rotateByKeyboard?.(event) === true;
  };

  plot3d.syncRotationKeyboardSemantics = function(svgEl, options = {}){
    if(!svgEl || typeof svgEl.setAttribute !== 'function'){
      return false;
    }
    const root = svgEl.closest?.('.chart-point-navigation-root') || null;
    const shortcuts = rotationKeyboardShortcuts;
    if(root){
      if(!rotationKeyboardRootAttributes.has(root)){
        rotationKeyboardRootAttributes.set(root, {
          ariaKeyshortcuts: root.getAttribute('aria-keyshortcuts'),
          ariaDescription: root.getAttribute('aria-description')
        });
      }
      const original = rotationKeyboardRootAttributes.get(root);
      const originalShortcuts = original.ariaKeyshortcuts || '';
      root.setAttribute('aria-keyshortcuts', [originalShortcuts, shortcuts].filter(Boolean).join(' '));
      const originalDescription = original.ariaDescription || '';
      root.setAttribute('aria-description', [originalDescription, rotationKeyboardDescription].filter(Boolean).join(' '));
      root.dataset.plot3dKeyboardRotation = 'true';
      if(svgEl.dataset.plot3dKeyboardTabstop === 'true'){
        svgEl.removeAttribute('tabindex');
        delete svgEl.dataset.plot3dKeyboardTabstop;
      }
      return true;
    }
    if(options.focusTarget !== true){
      return false;
    }
    if(!svgEl.__plot3dKeyboardOriginalAttributes){
      svgEl.__plot3dKeyboardOriginalAttributes = {
        tabindex: svgEl.getAttribute('tabindex'),
        ariaKeyshortcuts: svgEl.getAttribute('aria-keyshortcuts'),
        ariaDescription: svgEl.getAttribute('aria-description'),
        ariaLabel: svgEl.getAttribute('aria-label')
      };
    }
    if(!svgEl.hasAttribute('tabindex')){
      svgEl.setAttribute('tabindex', '0');
      svgEl.dataset.plot3dKeyboardTabstop = 'true';
    }
    const original = svgEl.__plot3dKeyboardOriginalAttributes;
    svgEl.setAttribute('aria-keyshortcuts', [original.ariaKeyshortcuts, shortcuts].filter(Boolean).join(' '));
    svgEl.setAttribute('aria-description', [original.ariaDescription, rotationKeyboardDescription].filter(Boolean).join(' '));
    if(!original.ariaLabel && !svgEl.querySelector?.('title')){
      svgEl.setAttribute('aria-label', `${String(options.label || '3D graph').trim()}. ${rotationKeyboardDescription}`);
    }
    return true;
  };

  plot3d.clearRotationKeyboardSemantics = function(root){
    if(!root || !rotationKeyboardRootAttributes.has(root)){
      return false;
    }
    const original = rotationKeyboardRootAttributes.get(root);
    [['aria-keyshortcuts', original.ariaKeyshortcuts], ['aria-description', original.ariaDescription]].forEach(([name, value]) => {
      if(value == null){
        root.removeAttribute(name);
      }else{
        root.setAttribute(name, value);
      }
    });
    delete root.dataset.plot3dKeyboardRotation;
    rotationKeyboardRootAttributes.delete(root);
    return true;
  };

  plot3d.createProjector = function(options){
    const opts = options || {};
    const rotatedPoints = Array.isArray(opts.rotatedPoints) ? opts.rotatedPoints : [];
    const rotatedCorners = Array.isArray(opts.rotatedCorners) ? opts.rotatedCorners : [];
    const margin = opts.margin || { top: 0, right: 0, bottom: 0, left: 0 };
    const width = Math.max(1, Math.floor(opts.width || 1));
    const height = Math.max(1, Math.floor(opts.height || 1));
    const plotWidth = Math.max(1, width - (margin.left || 0) - (margin.right || 0));
    const plotHeight = Math.max(1, height - (margin.top || 0) - (margin.bottom || 0));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const updateBounds = (pt) => {
      if(!pt){ return; }
      const x = Number.isFinite(pt.x) ? pt.x : 0;
      const y = Number.isFinite(pt.y) ? pt.y : 0;
      if(x < minX){ minX = x; }
      if(x > maxX){ maxX = x; }
      if(y < minY){ minY = y; }
      if(y > maxY){ maxY = y; }
    };
    for(let i=0;i<rotatedPoints.length;i+=1){ updateBounds(rotatedPoints[i]); }
    for(let j=0;j<rotatedCorners.length;j+=1){ updateBounds(rotatedCorners[j]); }
    if(!Number.isFinite(minX)){ minX = -1; }
    if(!Number.isFinite(maxX)){ maxX = 1; }
    if(!Number.isFinite(minY)){ minY = -1; }
    if(!Number.isFinite(maxY)){ maxY = 1; }
    if(minX === maxX){ maxX = minX + 1; }
    if(minY === maxY){ maxY = minY + 1; }
    const rangeX = maxX - minX;
    const rangeY = maxY - minY;
    const uniformScale = Math.min(plotWidth / rangeX, plotHeight / rangeY);
    const scaledWidth = rangeX * uniformScale;
    const scaledHeight = rangeY * uniformScale;
    const horizontalSlack = Math.max(0, (plotWidth - scaledWidth) / 2);
    // A requested legend offset can use spare space, never the axis margins.
    const shiftX = clamp(Number.isFinite(opts.shiftX) ? opts.shiftX : 0, -horizontalSlack, horizontalSlack);
    const offsetX = (margin.left || 0) + horizontalSlack + shiftX;
    const offsetY = (margin.top || 0) + (plotHeight - scaledHeight) / 2;
    const project = (pt) => {
      const x = Number.isFinite(pt?.x) ? pt.x : 0;
      const y = Number.isFinite(pt?.y) ? pt.y : 0;
      const depth = Number.isFinite(pt?.z) ? pt.z : 0;
      return {
        x: offsetX + (x - minX) * uniformScale,
        y: offsetY + scaledHeight - (y - minY) * uniformScale,
        depth
      };
    };
    debugLog('Debug: plot3d projector created', {
      bounds: { minX, maxX, minY, maxY },
      width,
      height,
      margin,
      shiftX
    });
    return {
      project,
      bounds: { minX, maxX, minY, maxY },
      scale: uniformScale,
      offsets: { x: offsetX, y: offsetY },
      plotSize: { width: scaledWidth, height: scaledHeight }
    };
  };

  plot3d.renderAxesAndGrid = function(config){
    const cfg = config || {};
    const svg = cfg.svg;
    if(!svg){ return null; }
    const project = cfg.project;
    const rotatePointFn = cfg.rotatePoint;
    const axisRanges = cfg.axisRanges || {};
    const axisTicks = cfg.axisTicks || {};
    const axisLabels = cfg.axisLabels || {};
    let axisDefs = [];
    const fontSize = Number.isFinite(cfg.fontSize) ? cfg.fontSize : 12;
    const axisStrokeWidth = Number.isFinite(cfg.axisStrokeWidth) ? cfg.axisStrokeWidth : 1;
    const chartStyle = cfg.chartStyle || {};
    const showGrid = cfg.showGrid !== false;
    const showFrame = cfg.showFrame !== false;
    const showPanes = cfg.showPanes !== false;
    const axisColor = cfg.axisColor || chartStyle.AXIS_COLOR || chartStyle.TEXT_COLOR || '#333';
    const paneFill = cfg.paneFill || 'rgba(0,0,0,0.008)';
    const paneOpacityRange = cfg.paneOpacityRange || { min: 0.004, max: 0.012 };
    const gridColor = cfg.gridColor || 'rgba(0,0,0,0.12)';
    const normalizeDashValue = value => {
      const numeric = Number(value);
      if(!Number.isFinite(numeric) || numeric <= 0){
        return null;
      }
      return numeric;
    };
    const normalizeDashArray = value => {
      if(Array.isArray(value)){
        const parts = [];
        for(let i = 0; i < value.length; i += 1){
          const normalized = normalizeDashValue(value[i]);
          if(normalized !== null){
            parts.push(normalized);
          }
        }
        return parts.length ? parts.join(' ') : null;
      }
      if(typeof value === 'string'){
        const trimmed = value.trim();
        if(!trimmed){
          return null;
        }
        if(trimmed.indexOf(',') !== -1){
          const tokens = trimmed.split(',');
          const parts = [];
          for(let i = 0; i < tokens.length; i += 1){
            const normalized = normalizeDashValue(tokens[i].trim());
            if(normalized !== null){
              parts.push(normalized);
            }
          }
          return parts.length ? parts.join(' ') : null;
        }
        return trimmed;
      }
      return null;
    };
    const gridDashAttr = normalizeDashArray(cfg.gridDash);
    const gridStrokeWidth = Number.isFinite(Number(cfg.gridStrokeWidth))
      ? Math.max(0, Number(cfg.gridStrokeWidth))
      : Math.max(0, axisStrokeWidth * 0.6);
    const gridOpacity = Number.isFinite(Number(cfg.gridOpacity))
      ? Math.max(0, Math.min(1, Number(cfg.gridOpacity)))
      : null;
    const gridOutlineWidth = Number.isFinite(Number(cfg.gridOutlineWidth))
      ? Math.max(0, Number(cfg.gridOutlineWidth))
      : gridStrokeWidth;
    const gridOutlineColors = cfg.gridOutlineColors || { primary: 'rgba(0,0,0,0.1)', secondary: 'rgba(0,0,0,0.08)' };
    const frameColor = cfg.frameColor || '#000000';
    const onAxisLabel = typeof cfg.onAxisLabel === 'function' ? cfg.onAxisLabel : null;
    const onAxisTickLabel = typeof cfg.onAxisTickLabel === 'function' ? cfg.onAxisTickLabel : null;
    const debugLabel = cfg.debugLabel || 'plot3d';
    const paneTarget = cfg.paneTarget || svg;
    const gridTarget = cfg.gridTarget || svg;
    const axisTarget = cfg.axisTarget || svg;
    const backFrameTarget = cfg.backFrameTarget || null;
    const backAxisTarget = cfg.backAxisTarget || backFrameTarget || null;
    const frontFrameTarget = cfg.frontFrameTarget || null;
    const labelTarget = cfg.labelTarget || axisTarget || svg;
    const createElement = cfg.createElement || function(tag, attrs, text, target){
      const el = (svg.ownerDocument || global.document).createElementNS(NS, tag);
      if(attrs){
        for(const key in attrs){
          if(Object.prototype.hasOwnProperty.call(attrs, key)){
            el.setAttribute(key, String(attrs[key]));
          }
        }
      }
      if(text){
        if(tag === 'text' && typeof chartStyle.setSvgMathText === 'function'){
          chartStyle.setSvgMathText(el, text);
        }else{
          el.textContent = text;
        }
      }
      (target || labelTarget || svg).appendChild(el);
      return el;
    };
    const axisTickFormatters = cfg.axisTickFormatters || {};
    const tickFontSize = Number.isFinite(cfg.tickFontSize) ? cfg.tickFontSize : fontSize;
    const tickLength = Number.isFinite(cfg.tickLength) ? cfg.tickLength : Math.max(4, Math.round(fontSize * 0.5));
    const tickLabelGap = Number.isFinite(cfg.tickLabelGap)
      ? cfg.tickLabelGap
      : (typeof chartStyle.resolveTickLabelGap === 'function'
        ? chartStyle.resolveTickLabelGap(fontSize, axisStrokeWidth)
        : Math.max(2, Math.round(fontSize * 0.2)));
    const axisTitleGap = resolveAxisTitleGap(fontSize, cfg.axisTitleGap);
    const tickTextColor = cfg.tickTextColor || chartStyle.TEXT_COLOR || '#333';
    const axisLabelColor = cfg.axisLabelColor || tickTextColor || chartStyle.TEXT_COLOR || '#333';
    const axisTickLabelRegistry = {
      x: { entries: [] },
      y: { entries: [] },
      z: { entries: [] }
    };
    const axisLabelRegistry = { x: null, y: null, z: null };
    const fallbackAxisTickFormatters = {};
    ['x', 'y', 'z'].forEach(axis => {
      if(typeof chartStyle.createAxisTickFormatter === 'function'){
        fallbackAxisTickFormatters[axis] = chartStyle.createAxisTickFormatter(
          Array.isArray(axisTicks[axis]) ? axisTicks[axis] : [],
          {
            notation: 'auto',
            maxDecimals: 2,
            decimalDigits: resolveAxisTickDecimalDigits(axisTicks[axis])
          }
        );
      }
    });
    const formatTickLabel = (axisKey, value) => {
      const formatter = axisTickFormatters && axisTickFormatters[axisKey];
      if(typeof formatter === 'function'){
        try {
          return formatter(value);
        } catch(err){
          debugLog('Debug: plot3d tick formatter error', { label: debugLabel, axis: axisKey, message: err && err.message });
        }
      }
      if(typeof fallbackAxisTickFormatters[axisKey] === 'function'){
        return fallbackAxisTickFormatters[axisKey](value);
      }
      if(typeof chartStyle.formatAxisValue === 'function'){
        return chartStyle.formatAxisValue(value, { axisValues: axisTicks[axisKey], maxDecimals: 2 });
      }
      if(typeof chartStyle.formatScientific === 'function'){
        return chartStyle.formatScientific(value, { maxDecimals: 2 });
      }
      if(!Number.isFinite(value)){
        return '';
      }
      return String(value);
    };
    const rotatePoint = rotatePointFn || function(pt){ return plot3d.rotatePoint(pt, cfg.rotation); };
    const axisCenters = {
      x: (axisRanges.x?.min + axisRanges.x?.max) / 2 || 0,
      y: (axisRanges.y?.min + axisRanges.y?.max) / 2 || 0,
      z: (axisRanges.z?.min + axisRanges.z?.max) / 2 || 0
    };
    const allCorners = [
      { x: axisRanges.x?.min, y: axisRanges.y?.min, z: axisRanges.z?.min },
      { x: axisRanges.x?.max, y: axisRanges.y?.min, z: axisRanges.z?.min },
      { x: axisRanges.x?.min, y: axisRanges.y?.max, z: axisRanges.z?.min },
      { x: axisRanges.x?.max, y: axisRanges.y?.max, z: axisRanges.z?.min },
      { x: axisRanges.x?.min, y: axisRanges.y?.min, z: axisRanges.z?.max },
      { x: axisRanges.x?.max, y: axisRanges.y?.min, z: axisRanges.z?.max },
      { x: axisRanges.x?.min, y: axisRanges.y?.max, z: axisRanges.z?.max },
      { x: axisRanges.x?.max, y: axisRanges.y?.max, z: axisRanges.z?.max }
    ];
    const cubeCenter = { x: axisCenters.x, y: axisCenters.y, z: axisCenters.z };
    const cubeCenter2D = project(rotatePoint(cubeCenter));
    const doc = svg.ownerDocument || global.document;
    const rotatedCornerCache = new Array(allCorners.length);
    const projectedCornerCache = new Array(allCorners.length);
    if(typeof project === 'function'){
      for(let idx = 0; idx < allCorners.length; idx += 1){
        const corner = allCorners[idx];
        const rotated = rotatePoint(corner);
        rotatedCornerCache[idx] = rotated;
        projectedCornerCache[idx] = project(rotated);
      }
    }
    const hullEdgeKeys = new Set();
    if(projectedCornerCache.length){
      const points2d = [];
      for(let idx = 0; idx < projectedCornerCache.length; idx += 1){
        const pt = projectedCornerCache[idx];
        if(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)){
          points2d.push({ x: pt.x, y: pt.y, index: idx });
        }
      }
      if(points2d.length >= 2){
        const sorted = points2d.slice().sort((a, b) => {
          if(a.x === b.x){ return a.y - b.y; }
          return a.x - b.x;
        });
        const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
        const lower = [];
        for(let i = 0; i < sorted.length; i += 1){
          const p = sorted[i];
          while(lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0){
            lower.pop();
          }
          lower.push(p);
        }
        const upper = [];
        for(let i = sorted.length - 1; i >= 0; i -= 1){
          const p = sorted[i];
          while(upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0){
            upper.pop();
          }
          upper.push(p);
        }
        if(lower.length){ lower.pop(); }
        if(upper.length){ upper.pop(); }
        const hullPoints = lower.concat(upper);
        for(let i = 0; i < hullPoints.length; i += 1){
          const a = hullPoints[i];
          const b = hullPoints[(i + 1) % hullPoints.length];
          if(!a || !b || a.index === b.index){ continue; }
          const key = a.index < b.index ? `${a.index}-${b.index}` : `${b.index}-${a.index}`;
          hullEdgeKeys.add(key);
        }
        debugLog('Debug: plot3d silhouette edges computed', { label: debugLabel, hullEdgeCount: hullEdgeKeys.size });
      }
    }
    const centerDepth = rotatePoint(cubeCenter).z || 0;
    const edgeDefs = [
      { key: 'x', startIdx: 0, endIdx: 1 },
      { key: 'x', startIdx: 2, endIdx: 3 },
      { key: 'x', startIdx: 4, endIdx: 5 },
      { key: 'x', startIdx: 6, endIdx: 7 },
      { key: 'y', startIdx: 0, endIdx: 2 },
      { key: 'y', startIdx: 1, endIdx: 3 },
      { key: 'y', startIdx: 4, endIdx: 6 },
      { key: 'y', startIdx: 5, endIdx: 7 },
      { key: 'z', startIdx: 0, endIdx: 4 },
      { key: 'z', startIdx: 1, endIdx: 5 },
      { key: 'z', startIdx: 2, endIdx: 6 },
      { key: 'z', startIdx: 3, endIdx: 7 }
    ];
    const edgeMeta = edgeDefs.map((def) => {
      const startRot = rotatedCornerCache[def.startIdx] || rotatePoint(allCorners[def.startIdx]);
      const endRot = rotatedCornerCache[def.endIdx] || rotatePoint(allCorners[def.endIdx]);
      const depthAvg = ((startRot?.z || 0) + (endRot?.z || 0)) / 2;
      const edgeKey = def.startIdx < def.endIdx
        ? `${def.startIdx}-${def.endIdx}`
        : `${def.endIdx}-${def.startIdx}`;
      const isSilhouette = hullEdgeKeys.has(edgeKey);
      const isOccluded = depthAvg < centerDepth && !isSilhouette;
      const startProj = project(startRot);
      const endProj = project(endRot);
      const midRot = {
        x: ((startRot?.x || 0) + (endRot?.x || 0)) / 2,
        y: ((startRot?.y || 0) + (endRot?.y || 0)) / 2,
        z: ((startRot?.z || 0) + (endRot?.z || 0)) / 2
      };
      const midProj = project(midRot);
      return Object.assign({}, def, {
        startRot,
        endRot,
        depthAvg,
        edgeKey,
        isSilhouette,
        isOccluded,
        startProj,
        endProj,
        midProj
      });
    });
    const edgesByAxis = { x: [], y: [], z: [] };
    for(let i=0;i<edgeMeta.length;i+=1){
      const em = edgeMeta[i];
      edgesByAxis[em.key].push(em);
    }
    const sharesVertex = (a, b) => {
      if(!a || !b){ return false; }
      return a.startIdx === b.startIdx
        || a.startIdx === b.endIdx
        || a.endIdx === b.startIdx
        || a.endIdx === b.endIdx;
    };
    const tripleConnected = (edges) => {
      if(!edges || edges.length !== 3){ return false; }
      const visitedEdges = new Set();
      const visitedVertices = new Set([edges[0].startIdx, edges[0].endIdx]);
      visitedEdges.add(0);
      let grew = true;
      while(grew){
        grew = false;
        for(let i=1;i<edges.length;i+=1){
          if(visitedEdges.has(i)){ continue; }
          const e = edges[i];
          if(visitedVertices.has(e.startIdx) || visitedVertices.has(e.endIdx)){
            visitedEdges.add(i);
            visitedVertices.add(e.startIdx);
            visitedVertices.add(e.endIdx);
            grew = true;
          }
        }
      }
      return visitedEdges.size === edges.length;
    };
    // Choose one edge per axis that forms a connected triple; prioritize visible, lower-on-screen edges
    const combos = [];
    for(let xi=0;xi<edgesByAxis.x.length;xi+=1){
      const ex = edgesByAxis.x[xi];
      for(let yi=0;yi<edgesByAxis.y.length;yi+=1){
        const ey = edgesByAxis.y[yi];
        for(let zi=0;zi<edgesByAxis.z.length;zi+=1){
        const ez = edgesByAxis.z[zi];
        const edgeSet = [ex, ey, ez];
        if(!tripleConnected(edgeSet)){
          continue;
        }
        const occludedCount = edgeSet.reduce((acc, e) => acc + (e.isOccluded ? 1 : 0), 0);
        const allShareSameVertex = sharesVertex(ex, ey) && sharesVertex(ey, ez) && sharesVertex(ex, ez);
        const avgLabelY = (ex.midProj.y + ey.midProj.y + ez.midProj.y) / 3;
        const avgLabelX = (ex.midProj.x + ey.midProj.x + ez.midProj.x) / 3;
        const minLabelX = Math.min(
          ex.startProj.x, ex.endProj.x, ey.startProj.x, ey.endProj.x, ez.startProj.x, ez.endProj.x
        );
        const depthSum = ex.depthAvg + ey.depthAvg + ez.depthAvg;
        const silhouetteCount = edgeSet.reduce((acc, e) => acc + (e.isSilhouette ? 1 : 0), 0);
        combos.push({
          edgeSet,
          occludedCount,
          allShareSameVertex,
          avgLabelY,
          avgLabelX,
          minLabelX,
          depthSum,
          silhouetteCount
        });
      }
    }
    }
    combos.sort((a, b) => {
      if(a.occludedCount !== b.occludedCount){ return a.occludedCount - b.occludedCount; }
      if(a.allShareSameVertex !== b.allShareSameVertex){ return a.allShareSameVertex ? 1 : -1; }
      if(a.avgLabelY !== b.avgLabelY){ return b.avgLabelY - a.avgLabelY; } // prefer lower on screen (larger y)
      if(a.minLabelX !== b.minLabelX){ return a.minLabelX - b.minLabelX; } // push labels leftward when possible
      if(a.avgLabelX !== b.avgLabelX){ return a.avgLabelX - b.avgLabelX; } // prefer left-most when ties remain
      if(a.depthSum !== b.depthSum){ return b.depthSum - a.depthSum; }
      if(a.silhouetteCount !== b.silhouetteCount){ return b.silhouetteCount - a.silhouetteCount; }
      return 0;
    });
    const fallbackAxisEdges = [
      edgeDefs[0],
      edgeDefs[4],
      edgeDefs[8]
    ];
    const selectedEdges = (combos[0] && combos[0].edgeSet) || fallbackAxisEdges;
    axisDefs = selectedEdges.map((edge) => ({
      key: edge.key,
      color: axisColor,
      label: axisLabels[edge.key] || edge.key.toUpperCase(),
      start: allCorners[edge.startIdx],
      end: allCorners[edge.endIdx],
      ticks: axisTicks[edge.key] || []
    }));
    debugLog('Debug: plot3d axis edges selected', {
      label: debugLabel,
      occludedCount: combos[0] ? combos[0].occludedCount : null,
      allShareSameVertex: combos[0] ? combos[0].allShareSameVertex : null,
      avgLabelY: combos[0] ? combos[0].avgLabelY : null,
      avgLabelX: combos[0] ? combos[0].avgLabelX : null,
      minLabelX: combos[0] ? combos[0].minLabelX : null,
      depthSum: combos[0] ? combos[0].depthSum : null
    });
    const frameEdgeLines = new Map();
    const frontWidth = Number.isFinite(cfg.frameFrontWidth) ? cfg.frameFrontWidth : axisStrokeWidth;
    const backWidth = Number.isFinite(cfg.frameBackWidth) ? cfg.frameBackWidth : axisStrokeWidth * 0.85;
    const frontOpacity = Number.isFinite(cfg.frameFrontOpacity) ? cfg.frameFrontOpacity : 1;
    const backOpacity = Number.isFinite(cfg.frameBackOpacity) ? cfg.frameBackOpacity : 0.32;
    const backDash = Array.isArray(cfg.frameBackDash) ? cfg.frameBackDash : [6, 4];
    const paneGroup = showPanes && doc ? doc.createElementNS(NS, 'g') : null;
    if(paneGroup){
      paneGroup.setAttribute('data-plot3d-panes', '1');
      paneGroup.setAttribute('fill', paneFill);
      paneGroup.setAttribute('stroke', 'none');
      (paneTarget || svg).appendChild(paneGroup);
    }
    const gridGroup = (showGrid || showFrame) && doc ? doc.createElementNS(NS, 'g') : null;
    if(gridGroup){
      gridGroup.setAttribute('fill', 'none');
      gridGroup.setAttribute('stroke', gridColor);
      if(gridDashAttr){
        gridGroup.setAttribute('stroke-dasharray', gridDashAttr);
      }
      gridGroup.setAttribute('stroke-width', gridStrokeWidth);
      if(gridOpacity !== null && gridOpacity < 1){
        gridGroup.setAttribute('stroke-opacity', gridOpacity);
      }
      (gridTarget || svg).appendChild(gridGroup);
    }
    const appendLine = (startRot, endRot, attrs, target) => {
      const start = project(startRot);
      const end = project(endRot);
      const line = doc.createElementNS(NS, 'line');
      line.setAttribute('x1', String(start.x));
      line.setAttribute('y1', String(start.y));
      line.setAttribute('x2', String(end.x));
      line.setAttribute('y2', String(end.y));
      if(attrs){
        for(const key in attrs){
          if(Object.prototype.hasOwnProperty.call(attrs, key)){
            line.setAttribute(key, String(attrs[key]));
          }
        }
      }
      const targetNode = target || axisTarget || svg;
      if(targetNode === gridGroup || (targetNode && typeof targetNode.getAttribute === 'function' && targetNode.getAttribute('data-grid-control') === '1')){
        line.setAttribute('data-grid-control', '1');
      }
      targetNode.appendChild(line);
      return line;
    };
    const appendCompoundLinePath = (segments, attrs, target) => {
      if(!Array.isArray(segments) || !segments.length){
        return null;
      }
      const projectedSegments = segments.map(segment => {
        const start = project(segment.start);
        const end = project(segment.end);
        return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
      });
      const d = svgGeometry.buildCompoundLinePath?.(projectedSegments) || '';
      if(!d){
        return null;
      }
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      if(attrs){
        for(const key in attrs){
          if(Object.prototype.hasOwnProperty.call(attrs, key)){
            path.setAttribute(key, String(attrs[key]));
          }
        }
      }
      const targetNode = target || axisTarget || svg;
      if(targetNode === gridGroup || (targetNode && typeof targetNode.getAttribute === 'function' && targetNode.getAttribute('data-grid-control') === '1')){
        path.setAttribute('data-grid-control', '1');
      }
      path.setAttribute('data-plot3d-compound-segment-count', String(projectedSegments.length));
      targetNode.appendChild(path);
      return path;
    };
    if(paneGroup && showPanes){
      const paneDefs = [
        { corners: [0, 1, 3, 2] },
        { corners: [4, 5, 7, 6] },
        { corners: [0, 1, 5, 4] },
        { corners: [2, 3, 7, 6] },
        { corners: [0, 2, 6, 4] },
        { corners: [1, 3, 7, 5] }
      ];
      const panePolys = [];
      for(let i=0;i<paneDefs.length;i+=1){
        const def = paneDefs[i];
        const rotatedPane = [];
        for(let j=0;j<def.corners.length;j+=1){
          rotatedPane.push(rotatePoint(allCorners[def.corners[j]]));
        }
        let depthSum = 0;
        const projectedPane = new Array(rotatedPane.length);
        for(let j=0;j<rotatedPane.length;j+=1){
          const rot = rotatedPane[j];
          depthSum += rot.z;
          projectedPane[j] = project(rot);
        }
        panePolys.push({ projectedPane, avgDepth: depthSum / rotatedPane.length });
      }
      panePolys.sort((a, b) => a.avgDepth - b.avgDepth);
      const minDepth = panePolys.length ? panePolys[0].avgDepth : 0;
      const maxDepth = panePolys.length ? panePolys[panePolys.length - 1].avgDepth : 1;
      const depthRange = maxDepth - minDepth || 1;
      const minOpacity = Number.isFinite(paneOpacityRange.min) ? paneOpacityRange.min : 0.004;
      const maxOpacity = Number.isFinite(paneOpacityRange.max) ? paneOpacityRange.max : 0.012;
      for(let i=0;i<panePolys.length;i+=1){
        const pane = panePolys[i];
        const polygon = doc.createElementNS(NS, 'polygon');
        const pointsAttr = pane.projectedPane.map(pt => `${pt.x},${pt.y}`).join(' ');
        const depthRatio = (pane.avgDepth - minDepth) / depthRange;
        const opacity = minOpacity + (1 - depthRatio) * (maxOpacity - minOpacity);
        polygon.setAttribute('points', pointsAttr);
        polygon.setAttribute('fill', paneFill);
        polygon.setAttribute('fill-opacity', String(Math.max(0, Math.min(1, opacity))));
        polygon.setAttribute('stroke', 'none');
        paneGroup.appendChild(polygon);
      }
      debugLog('Debug: plot3d panes rendered', { label: debugLabel, count: panePolys.length });
    }
    if(showGrid){
      const interior = (ticks, min, max) => {
        const result = [];
        if(!Array.isArray(ticks)){ return result; }
        for(let i=0;i<ticks.length;i+=1){
          const val = ticks[i];
          if(val > min + 1e-9 && val < max - 1e-9){
            result.push(val);
          }
        }
        return result;
      };
      const axisInterior = {
        x: interior(axisDefs[0].ticks, axisRanges.x?.min, axisRanges.x?.max),
        y: interior(axisDefs[1].ticks, axisRanges.y?.min, axisRanges.y?.max),
        z: interior(axisDefs[2].ticks, axisRanges.z?.min, axisRanges.z?.max)
      };
      const basePoint = { x: axisRanges.x?.min, y: axisRanges.y?.min, z: axisRanges.z?.min };
      const makePoint = (overrides) => Object.assign({}, basePoint, overrides || {});
      const planeConfigs = [
        { axisA: 'x', axisB: 'y', fixed: { key: 'z', value: axisRanges.z?.min } },
        { axisA: 'x', axisB: 'y', fixed: { key: 'z', value: axisRanges.z?.max } },
        { axisA: 'x', axisB: 'z', fixed: { key: 'y', value: axisRanges.y?.min } },
        { axisA: 'x', axisB: 'z', fixed: { key: 'y', value: axisRanges.y?.max } },
        { axisA: 'y', axisB: 'z', fixed: { key: 'x', value: axisRanges.x?.min } },
        { axisA: 'y', axisB: 'z', fixed: { key: 'x', value: axisRanges.x?.max } }
      ];
      for(let i=0;i<planeConfigs.length;i+=1){
        const plane = planeConfigs[i];
        const axisA = plane.axisA;
        const axisB = plane.axisB;
        const fixedKey = plane.fixed.key;
        const fixedValue = plane.fixed.value;
        const startMin = makePoint({ [axisA]: axisRanges[axisA]?.min, [axisB]: axisRanges[axisB]?.min, [fixedKey]: fixedValue });
        const endMax = makePoint({ [axisA]: axisRanges[axisA]?.max, [axisB]: axisRanges[axisB]?.max, [fixedKey]: fixedValue });
        const primaryOutlineSegments = [
          {
            start: rotatePoint(startMin),
            end: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.max, [axisB]: axisRanges[axisB]?.min, [fixedKey]: fixedValue }))
          },
          {
            start: rotatePoint(startMin),
            end: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.min, [axisB]: axisRanges[axisB]?.max, [fixedKey]: fixedValue }))
          }
        ];
        const secondaryOutlineSegments = [
          {
            start: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.max, [axisB]: axisRanges[axisB]?.min, [fixedKey]: fixedValue })),
            end: rotatePoint(endMax)
          },
          {
            start: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.min, [axisB]: axisRanges[axisB]?.max, [fixedKey]: fixedValue })),
            end: rotatePoint(endMax)
          }
        ];
        appendCompoundLinePath(primaryOutlineSegments, {
          stroke: gridOutlineColors.primary,
          'stroke-width': gridOutlineWidth,
          'data-plot3d-grid-role': 'outline-primary',
          'data-plot3d-grid-plane': String(i)
        }, gridGroup);
        appendCompoundLinePath(secondaryOutlineSegments, {
          stroke: gridOutlineColors.secondary,
          'stroke-width': gridOutlineWidth,
          'data-plot3d-grid-role': 'outline-secondary',
          'data-plot3d-grid-plane': String(i)
        }, gridGroup);
        const ticksA = axisInterior[axisA];
        const ticksB = axisInterior[axisB];
        const interiorSegments = [];
        for(let j=0;j<ticksA.length;j+=1){
          const aVal = ticksA[j];
          interiorSegments.push({
            start: rotatePoint(makePoint({ [axisA]: aVal, [axisB]: axisRanges[axisB]?.min, [fixedKey]: fixedValue })),
            end: rotatePoint(makePoint({ [axisA]: aVal, [axisB]: axisRanges[axisB]?.max, [fixedKey]: fixedValue }))
          });
        }
        for(let k=0;k<ticksB.length;k+=1){
          const bVal = ticksB[k];
          interiorSegments.push({
            start: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.min, [axisB]: bVal, [fixedKey]: fixedValue })),
            end: rotatePoint(makePoint({ [axisA]: axisRanges[axisA]?.max, [axisB]: bVal, [fixedKey]: fixedValue }))
          });
        }
        if(interiorSegments.length){
          appendCompoundLinePath(interiorSegments, {
            'data-plot3d-grid-role': 'interior',
            'data-plot3d-grid-plane': String(i)
          }, gridGroup);
        }
      }
      debugLog('Debug: plot3d grid rendered', { label: debugLabel });
    }
    if(showFrame){
      const edges = [
        [0, 1], [0, 2], [1, 3], [2, 3],
        [4, 5], [4, 6], [5, 7], [6, 7],
        [0, 4], [1, 5], [2, 6], [3, 7]
      ];
      let frontCount = 0;
      let occludedCount = 0;
      let silhouetteCount = 0;
      for(let i=0;i<edges.length;i+=1){
        const pair = edges[i];
        const startRot = rotatedCornerCache[pair[0]] || rotatePoint(allCorners[pair[0]]);
        const endRot = rotatedCornerCache[pair[1]] || rotatePoint(allCorners[pair[1]]);
        const depthAvg = ((startRot.z || 0) + (endRot.z || 0)) / 2;
        const edgeKey = pair[0] < pair[1] ? `${pair[0]}-${pair[1]}` : `${pair[1]}-${pair[0]}`;
        const isSilhouetteEdge = hullEdgeKeys.has(edgeKey);
        const isOccludedEdge = depthAvg < centerDepth && !isSilhouetteEdge;
        const isFrontEdge = !isOccludedEdge;
        const attrs = {
          stroke: frameColor,
          'stroke-width': isFrontEdge ? frontWidth : backWidth,
          'data-frame-edge': isFrontEdge ? 'front' : 'back'
        };
        if(isFrontEdge){
          if(Number.isFinite(frontOpacity) && frontOpacity < 1){
            attrs['stroke-opacity'] = frontOpacity;
          }
        } else {
          if(Number.isFinite(backOpacity)){
            attrs['stroke-opacity'] = backOpacity;
          }
          if(backDash && backDash.length){
            attrs['stroke-dasharray'] = backDash.join(' ');
          }
          occludedCount += 1;
        }
        if(isSilhouetteEdge){
          silhouetteCount += 1;
        }
        if(isFrontEdge){
          frontCount += 1;
        }
        const frameTarget = isFrontEdge
          ? (frontFrameTarget || axisTarget || gridGroup || svg)
          : (backFrameTarget || axisTarget || gridGroup || svg);
        const line = appendLine(startRot, endRot, attrs, frameTarget);
        frameEdgeLines.set(edgeKey, line);
      }
      debugLog('Debug: plot3d frame rendered', {
        label: debugLabel,
        edgeCount: edges.length,
        frontEdges: frontCount,
        occludedEdges: occludedCount,
        silhouetteEdges: silhouetteCount,
        centerDepth
      });
    }
    const matchCornerIndex = (point) => {
      if(!point){ return null; }
      const EPS = 1e-6;
      for(let idx = 0; idx < allCorners.length; idx += 1){
        const corner = allCorners[idx];
        if(Math.abs((corner.x || 0) - (point.x || 0)) <= EPS
          && Math.abs((corner.y || 0) - (point.y || 0)) <= EPS
          && Math.abs((corner.z || 0) - (point.z || 0)) <= EPS){
          return idx;
        }
      }
      return null;
    };
    for(let i=0;i<axisDefs.length;i+=1){
      const def = axisDefs[i];
      const startRot = rotatePoint(def.start);
      const endRot = rotatePoint(def.end);
      const startPos = project(startRot);
      const endPos = project(endRot);
      const startIdx = matchCornerIndex(def.start);
      const endIdx = matchCornerIndex(def.end);
      const edgeKey = (startIdx != null && endIdx != null)
        ? (startIdx < endIdx ? `${startIdx}-${endIdx}` : `${endIdx}-${startIdx}`)
        : null;
      const isSilhouetteAxis = edgeKey ? hullEdgeKeys.has(edgeKey) : false;
      const depthAvg = ((startRot.z || 0) + (endRot.z || 0)) / 2;
      const isOccludedAxis = depthAvg < centerDepth && !isSilhouetteAxis;
      const axisStroke = showFrame ? frameColor : def.color;
      const axisFrontWidth = showFrame ? frontWidth : axisStrokeWidth * 0.9;
      const axisBackWidth = showFrame ? backWidth : axisStrokeWidth * 0.9;
      const axisAttrs = {
        stroke: axisStroke,
        'stroke-width': isOccludedAxis ? axisBackWidth : axisFrontWidth
      };
      if(isOccludedAxis){
        if(backDash && backDash.length){
          axisAttrs['stroke-dasharray'] = backDash.join(' ');
        }
        if(Number.isFinite(backOpacity)){
          axisAttrs['stroke-opacity'] = backOpacity;
        }
      } else if(showFrame && Number.isFinite(frontOpacity) && frontOpacity < 1){
        axisAttrs['stroke-opacity'] = frontOpacity;
      }
      const axisLineTarget = (isOccludedAxis && backAxisTarget) ? backAxisTarget : axisTarget;
      const axisLine = (showFrame && frameEdgeLines.get(edgeKey)) || appendLine(startRot, endRot, axisAttrs, axisLineTarget);
      axisLine.setAttribute('data-axis-line', '1');
      axisLine.setAttribute('data-axis-key', def.key);
      axisLine.setAttribute('stroke-linecap', 'square');
      const axisVector = {
        x: def.end.x - def.start.x,
        y: def.end.y - def.start.y,
        z: def.end.z - def.start.z
      };
      const labelPointRaw = {
        x: def.start.x + axisVector.x * 0.5,
        y: def.start.y + axisVector.y * 0.5,
        z: def.start.z + axisVector.z * 0.5
      };
      const labelRot = rotatePoint(labelPointRaw);
      const labelBasePos = project(labelRot);
      const axisVec2d = { x: endPos.x - startPos.x, y: endPos.y - startPos.y };
      const axisVecLength = Math.hypot(axisVec2d.x, axisVec2d.y);
      // An edge-on axis has no screen direction or room for annotations.
      // Keep its geometry, but do not invent a direction for its labels.
      if(axisVecLength <= 1e-6){ continue; }
      const unitAxis2d = { x: axisVec2d.x / axisVecLength, y: axisVec2d.y / axisVecLength };
      const perp2d = { x: -unitAxis2d.y, y: unitAxis2d.x };
      const axisMid3d = {
        x: (def.start.x + def.end.x) / 2,
        y: (def.start.y + def.end.y) / 2,
        z: (def.start.z + def.end.z) / 2
      };
      const axisMidPos = project(rotatePoint(axisMid3d));
      const toCenter = { x: cubeCenter2D.x - axisMidPos.x, y: cubeCenter2D.y - axisMidPos.y };
      const perpDot = perp2d.x * toCenter.x + perp2d.y * toCenter.y;
      const outwardPerp = perpDot > 0 ? { x: -perp2d.x, y: -perp2d.y } : perp2d;
      const angleDeg = Math.atan2(axisVec2d.y, axisVec2d.x) * (180 / Math.PI);
      let readableAngle = angleDeg;
      if(readableAngle > 90 || readableAngle < -90){
        readableAngle += readableAngle > 0 ? -180 : 180;
      }
      let tickLabelAngle = readableAngle + 90;
      if(tickLabelAngle > 90 || tickLabelAngle < -90){
        tickLabelAngle += tickLabelAngle > 0 ? -180 : 180;
      }
      const axisTickMeta = axisTickLabelRegistry[def.key];
      if(axisTickMeta){
        axisTickMeta.outwardPerp = outwardPerp;
        axisTickMeta.length = axisVecLength;
      }
      const tickValues = Array.isArray(def.ticks) ? def.ticks : [];
      const startAxisValue = Number(def.start[def.key]);
      const endAxisValue = Number(def.end[def.key]);
      const axisSpan = endAxisValue - startAxisValue;
      const tickLabelOffset = tickLength + tickLabelGap;
      let tickCount = 0;
      if(Number.isFinite(axisSpan) && Math.abs(axisSpan) > 0 && tickValues.length){
        const tickPaint = {};
        for(const name of ['stroke', 'stroke-width', 'stroke-linecap', 'stroke-opacity', 'stroke-dasharray']){
          if(axisLine.hasAttribute(name)) tickPaint[name] = axisLine.getAttribute(name);
        }
        const seen = new Set();
        for(let tIdx = 0; tIdx < tickValues.length; tIdx += 1){
          const tickValue = tickValues[tIdx];
          if(!Number.isFinite(tickValue)){ continue; }
          const dedupeKey = String(tickValue);
          if(seen.has(dedupeKey)){ continue; }
          seen.add(dedupeKey);
          const t = (tickValue - startAxisValue) / axisSpan;
          if(!Number.isFinite(t) || t < -0.001 || t > 1.001){ continue; }
          const tickPoint = {
            x: def.start.x + axisVector.x * t,
            y: def.start.y + axisVector.y * t,
            z: def.start.z + axisVector.z * t
          };
          const tickPos = project(rotatePoint(tickPoint));
          const tickEnd = {
            x: tickPos.x + outwardPerp.x * tickLength,
            y: tickPos.y + outwardPerp.y * tickLength
          };
          const tickLineAttrs = {
            ...tickPaint,
            x1: tickPos.x,
            y1: tickPos.y,
            x2: tickEnd.x,
            y2: tickEnd.y,
            'data-axis-tick': '1',
            'data-axis-key': def.key
          };
          createElement('line', tickLineAttrs, null, axisLine.parentNode);
          const labelText = formatTickLabel(def.key, tickValue);
          if(labelText !== '' && labelText != null){
            const labelX = tickPos.x + outwardPerp.x * tickLabelOffset;
            const labelY = tickPos.y + outwardPerp.y * tickLabelOffset;
            const labelAttrs = {
              x: labelX,
              y: labelY,
              'font-size': tickFontSize,
              'text-anchor': 'middle',
              'dominant-baseline': 'middle',
              fill: tickTextColor,
              transform: `rotate(${tickLabelAngle} ${labelX} ${labelY})`,
              'data-axis-tick-label': '1',
              'data-axis-key': def.key
            };
            if(isOccludedAxis && Number.isFinite(backOpacity)){
              labelAttrs['fill-opacity'] = backOpacity;
            }
            const tickLabelEl = createElement('text', labelAttrs, labelText, labelTarget);
            if(onAxisTickLabel && tickLabelEl){
              try {
                onAxisTickLabel(tickLabelEl, def.key, labelText, tickValue);
              } catch(err){
                debugLog('Debug: plot3d axis tick label callback error', { label: debugLabel, axis: def.key, message: err && err.message });
              }
            }
            if(axisTickMeta && tickLabelEl){
              axisTickMeta.entries.push({
                el: tickLabelEl,
                angle: tickLabelAngle,
                tickPos: { x: tickPos.x, y: tickPos.y },
                x: labelX,
                y: labelY
              });
            }
          }
          tickCount += 1;
        }
      }
      if(tickCount){
        debugLog('Debug: plot3d ticks rendered', { label: debugLabel, axis: def.key, count: tickCount });
      }
      // The final position below uses the painted tick and title edges.
      const offsetMagnitude = tickLabelOffset + axisTitleGap;
      const labelPos = {
        x: labelBasePos.x + outwardPerp.x * offsetMagnitude,
        y: labelBasePos.y + outwardPerp.y * offsetMagnitude
      };
      const axisLabelAttrs = {
        x: labelPos.x,
        y: labelPos.y,
        'font-size': fontSize,
        'text-anchor': 'middle',
        'dominant-baseline': 'middle',
        fill: axisLabelColor,
        transform: `rotate(${readableAngle} ${labelPos.x} ${labelPos.y})`,
        'data-axis-label': '1',
        'data-axis-key': def.key,
        'data-axis-angle': String(readableAngle)
      };
      if(readableAngle !== angleDeg){
        axisLabelAttrs['data-axis-flipped'] = '1';
      }
      const axisLabelEl = createElement('text', axisLabelAttrs, def.label, labelTarget);
      debugLog('Debug: plot3d axis label orientation', {
        label: debugLabel,
        axis: def.key,
        rawAngle: angleDeg,
        appliedAngle: readableAngle,
        flipped: readableAngle !== angleDeg
      });
      axisLabelRegistry[def.key] = {
        el: axisLabelEl,
        basePos: axisMidPos,
        outwardPerp,
        baseAngle: readableAngle
      };
      if(onAxisLabel){
        try {
          onAxisLabel(axisLabelEl, def.key, def.label);
        } catch(err){
          debugLog('Debug: plot3d axis label callback error', { label: debugLabel, axis: def.key, message: err && err.message });
        }
      }
    }
    const tickLabelClearance = Number.isFinite(cfg.tickLabelTickClearance)
      ? cfg.tickLabelTickClearance
      : tickLabelGap;
    const axisKeys = ['x', 'y', 'z'];
    // getBBox() is local to the text, before its rotation. Clearance must use
    // the same projected corners as the rendered glyphs.
    const readTextCorners = entry => {
      const box = entry.el.getBBox();
      const angle = entry.angle * Math.PI / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      return [
        { x: box.x, y: box.y },
        { x: box.x + box.width, y: box.y },
        { x: box.x + box.width, y: box.y + box.height },
        { x: box.x, y: box.y + box.height }
      ].map(corner => {
        const dx = corner.x - entry.x;
        const dy = corner.y - entry.y;
        return { x: entry.x + dx * cos - dy * sin, y: entry.y + dx * sin + dy * cos };
      });
    };
    for(let k = 0; k < axisKeys.length; k += 1){
      const axisKey = axisKeys[k];
      const meta = axisTickLabelRegistry[axisKey];
      const entries = meta && Array.isArray(meta.entries) ? meta.entries : [];
      const outwardPerp = meta?.outwardPerp;
      if(!entries.length || !outwardPerp){ continue; }
      const desiredMin = tickLength + tickLabelClearance;
      let alignedCount = 0;
      for(let j = 0; j < entries.length; j += 1){
        const entry = entries[j];
        const el = entry && entry.el;
        const tickPos = entry && entry.tickPos;
        if(!el || !tickPos || typeof el.getBBox !== 'function'){ continue; }
        const corners = readTextCorners(entry);
        let minProjection = Infinity;
        for(let c = 0; c < corners.length; c += 1){
          const corner = corners[c];
          const dx = corner.x - tickPos.x;
          const dy = corner.y - tickPos.y;
          const projection = (dx * outwardPerp.x) + (dy * outwardPerp.y);
          if(projection < minProjection){
            minProjection = projection;
          }
        }
        if(!Number.isFinite(minProjection)){ continue; }
        const shift = desiredMin - minProjection;
        if(Math.abs(shift) <= 0.05){ continue; }
        const x = entry.x + outwardPerp.x * shift;
        const y = entry.y + outwardPerp.y * shift;
        entry.x = x;
        entry.y = y;
        el.setAttribute('x', String(x));
        el.setAttribute('y', String(y));
        el.setAttribute('transform', `rotate(${entry.angle} ${x} ${y})`);
        alignedCount += 1;
      }
      if(alignedCount){
        debugLog('Debug: plot3d tick label offset updated', {
          label: debugLabel,
          axis: axisKey,
          desiredMin,
          alignedCount
        });
      }
    }
    for(let k = 0; k < axisKeys.length; k += 1){
      const axisKey = axisKeys[k];
      const labelMeta = axisLabelRegistry[axisKey];
      if(!labelMeta || !labelMeta.el || !labelMeta.basePos || !labelMeta.outwardPerp){ continue; }
      const tickEntries = axisTickLabelRegistry[axisKey]?.entries || [];
      if(!tickEntries.length){ continue; }
      let maxProjection = 0;
      for(let j = 0; j < tickEntries.length; j += 1){
        const entry = tickEntries[j];
        const el = entry && entry.el;
        if(!el || typeof el.getBBox !== 'function'){ continue; }
        const corners = readTextCorners(entry);
        for(let c = 0; c < corners.length; c += 1){
          const corner = corners[c];
          const dx = corner.x - labelMeta.basePos.x;
          const dy = corner.y - labelMeta.basePos.y;
          const projection = (dx * labelMeta.outwardPerp.x) + (dy * labelMeta.outwardPerp.y);
          if(projection > maxProjection){
            maxProjection = projection;
          }
        }
      }
      const titleX = Number(labelMeta.el.getAttribute('x'));
      const titleY = Number(labelMeta.el.getAttribute('y'));
      const titleCorners = readTextCorners({ el: labelMeta.el, angle: labelMeta.baseAngle, x: titleX, y: titleY });
      const titleInnerExtent = Math.min(...titleCorners.map(corner =>
        (corner.x - titleX) * labelMeta.outwardPerp.x + (corner.y - titleY) * labelMeta.outwardPerp.y));
      const minOffset = maxProjection + axisTitleGap - titleInnerExtent;
      const labelPos = {
        x: labelMeta.basePos.x + labelMeta.outwardPerp.x * minOffset,
        y: labelMeta.basePos.y + labelMeta.outwardPerp.y * minOffset
      };
      Shared.textBlock.setPosition(labelMeta.el, { ...labelPos, angle: labelMeta.baseAngle });
      debugLog('Debug: plot3d axis label offset updated', {
        label: debugLabel,
        axis: axisKey,
        appliedOffset: minOffset,
        maxProjection
      });
    }
    // Publish a legible annotation set for this projection. Titles take
    // precedence; endpoint values take precedence over interior ticks.
    // Measurements include the actual font and multiline title formatting.
    const spacing = Math.max(2, tickFontSize * 0.15);
    const overlaps = (a, b) => {
      for(const polygon of [a, b]){
        for(let i = 0; i < polygon.length; i += 1){
          const next = polygon[(i + 1) % polygon.length];
          const edge = { x: next.x - polygon[i].x, y: next.y - polygon[i].y };
          const length = Math.hypot(edge.x, edge.y);
          if(!length){ continue; }
          const normal = { x: -edge.y / length, y: edge.x / length };
          const projectCorners = corners => corners.map(point => point.x * normal.x + point.y * normal.y);
          const pa = projectCorners(a);
          const pb = projectCorners(b);
          if(Math.max(...pa) + spacing <= Math.min(...pb) || Math.max(...pb) + spacing <= Math.min(...pa)){
            return false;
          }
        }
      }
      return true;
    };
    const selected = [];
    const selectLabel = entry => {
      const corners = readTextCorners(entry);
      const visible = !selected.some(existing => overlaps(corners, existing));
      if(visible){ selected.push(corners); }
      else { entry.el.setAttribute('display', 'none'); }
      return visible;
    };
    const orderedAxes = axisKeys.slice().sort((a, b) =>
      (axisTickLabelRegistry[b].length || 0) - (axisTickLabelRegistry[a].length || 0));
    const visibleAxes = orderedAxes.filter(key => {
      const title = axisLabelRegistry[key];
      if(!title){ return false; }
      return selectLabel({
        el: title.el,
        angle: title.baseAngle,
        x: Number(title.el.getAttribute('x')),
        y: Number(title.el.getAttribute('y'))
      });
    });
    for(const key of orderedAxes){
      const entries = axisTickLabelRegistry[key].entries;
      const candidates = entries.length > 1
        ? [entries[0], entries[entries.length - 1], ...entries.slice(1, -1)]
        : entries;
      for(const entry of candidates){
        if(visibleAxes.includes(key)){ selectLabel(entry); }
        else { entry.el.setAttribute('display', 'none'); }
      }
    }
    debugLog('Debug: plot3d axes rendered', { label: debugLabel });
    return {
      cubeCenter2D,
      axisDefs
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
