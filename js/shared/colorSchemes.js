(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const namespace = Shared.colorSchemes = Shared.colorSchemes || {};
  if(!Shared.datasetPresentation && typeof require === 'function'){
    require('./datasetPresentation.js');
  }

  const catalog = Shared.themeCatalog;
  const {
    defaultSchemeId: DEFAULT_SCHEME_ID,
    schemeIdentity,
    isDarkScheme,
    composeSchemeId,
    getScientificDefaults,
    resolveCategoricalPalette
  } = catalog;
  const CUSTOM_SCHEME_ID = 'custom';
  const COLOR_SCHEME_DATA_KEY_SCAN_ROW_LIMIT = 5000;

  const TYPE_TO_PAGE = Object.freeze({
    venn: { pageId: 'vennPage', panelSelector: '.config-panel' },
    box: { pageId: 'boxPage', panelSelector: '.config-panel' },
    scatter: { pageId: 'scatterPage', panelSelector: '.config-panel' },
    pca: { pageId: 'pcaPage', panelSelector: '.config-panel' },
    line: { pageId: 'linePage', panelSelector: '.config-panel' },
    heatmap: { pageId: 'heatmapPage', panelSelector: '.config-panel' },
    surface: { pageId: 'surfacePage', panelSelector: '.config-panel' },
    roc: { pageId: 'rocPage', panelSelector: '.config-panel' },
    survival: { pageId: 'survivalPage', panelSelector: '.config-panel' },
    hist: { pageId: 'histPage', panelSelector: '.config-panel' },
    pie: { pageId: 'piePage', panelSelector: '.config-panel' }
  });

  const state = {
    initialized: false,
    activeTabObserver: null,
    lastActiveSignature: null,
    pendingVisualSync: null,
    lifecycleSyncAttached: false,
    controlListenersBound: false,
    darkTextObservers: new WeakMap()
  };
  let openPaletteMenu = null;
  let openPaletteMenuOwnerTabId = null;
  let pendingPaletteChoice = null;

  function getDefaultSchemeIdForType(type){
    const schemeId = catalog.getTypeDefault(type);
    return catalog.getScheme(schemeId)?.id || DEFAULT_SCHEME_ID;
  }

  const colorSchemeAsyncOwners = {};

  function getColorSchemeAsyncOwner(type){
    const key = String(type || 'colorSchemes').trim() || 'colorSchemes';
    colorSchemeAsyncOwners[key] = colorSchemeAsyncOwners[key] || { __componentKey: key };
    return colorSchemeAsyncOwners[key];
  }

  function scheduleColorSchemeTimeout(type, tabId, reason, fn, delay = 0){
    if(typeof fn !== 'function'){
      return null;
    }
    return Shared.componentLifecycle?.scheduleComponentTimeout?.(getColorSchemeAsyncOwner(type), type || 'colorSchemes', {
      tabId,
      reason: reason || 'color-scheme-timeout'
    }, fn, delay) || null;
  }

  function scheduleColorSchemeFrame(type, tabId, reason, fn){
    if(typeof fn !== 'function'){
      return null;
    }
    return Shared.componentLifecycle?.scheduleComponentFrame?.(getColorSchemeAsyncOwner(type), type || 'colorSchemes', {
      tabId,
      reason: reason || 'color-scheme-frame'
    }, fn) || null;
  }

  function isDebugEnabled(){
    try{
      return typeof Shared.isDebugEnabled !== 'function' || Shared.isDebugEnabled();
    }catch(err){
      return true;
    }
  }

  function debugLog(message, payload){
    if(!isDebugEnabled()) return;
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      console.debug(message, payload || {});
    }
  }

  function cloneValue(value){
    if(value === null || value === undefined) return value;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      return value;
    }
  }

  function cloneThemePayload(payload, type){
    const source = payload && typeof payload === 'object' ? payload : {};
    const next = {
      ...source,
      type: source.type || type,
      config: cloneValue(source.config || {}) || {}
    };
    if(source.style && typeof source.style === 'object'){
      next.style = cloneValue(source.style) || {};
    }
    return next;
  }

  function clampHexChannel(numeric){
    const value = Number.isFinite(numeric) ? numeric : 0;
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function hexToRgb(hex){
    if(typeof hex !== 'string') return null;
    const cleaned = hex.trim().replace(/^#/, '');
    if(!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16)
    };
  }

  function rgbToHex(rgb){
    if(!rgb) return '#000000';
    const r = clampHexChannel(rgb.r).toString(16).padStart(2, '0');
    const g = clampHexChannel(rgb.g).toString(16).padStart(2, '0');
    const b = clampHexChannel(rgb.b).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
  }

  function darken(hex, factor){
    const rgb = hexToRgb(hex);
    if(!rgb) return '#000000';
    const f = Number.isFinite(factor) ? factor : 0.22;
    return rgbToHex({
      r: rgb.r * (1 - f),
      g: rgb.g * (1 - f),
      b: rgb.b * (1 - f)
    });
  }



  function relativeLuminance(hex){
    const rgb = hexToRgb(hex);
    if(!rgb) return null;
    const linearize = channel => {
      const srgb = Math.max(0, Math.min(1, channel / 255));
      return srgb <= 0.04045 ? (srgb / 12.92) : Math.pow((srgb + 0.055) / 1.055, 2.4);
    };
    const r = linearize(rgb.r);
    const g = linearize(rgb.g);
    const b = linearize(rgb.b);
    return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
  }



  function deriveDarkerBorderColor(fill, fallback){
    const source = typeof fill === 'string' ? fill : null;
    const luminance = relativeLuminance(source);
    if(luminance === null){
      return typeof fallback === 'string' && fallback ? fallback : '#111111';
    }
    if(luminance > 0.78){
      return darken(source, 0.46);
    }
    return darken(source, 0.34);
  }

  function buildBoxPalette(scheme, categorical, fallback){
    const palette = ensureArray(categorical).slice();
    if(!palette.length){
      if(fallback){
        return [fallback];
      }
      return [];
    }
    return palette;
  }

  function getScheme(id){
    return catalog.getScheme(typeof id === 'string' ? id : '', DEFAULT_SCHEME_ID);
  }

  function isKnownSchemeId(id){
    return typeof id === 'string' && !!catalog.getScheme(id);
  }

  function normalizePresetSchemeId(id, type){
    const normalized = typeof id === 'string' ? id.trim().toLowerCase() : '';
    if(normalized === 'highcontrast' || normalized === 'high-contrast' || normalized === 'high_contrast'){
      return 'scientific';
    }
    if(isKnownSchemeId(id)){
      return String(id).trim().toLowerCase();
    }
    return getDefaultSchemeIdForType(type);
  }

  function normalizeSurfaceSchemeId(id){
    const normalized = normalizePresetSchemeId(id, 'surface');
    return catalog.getTypeOptions('surface').includes(schemeIdentity(normalized).paletteId) ? normalized : 'surface-viridis';
  }

  function isScientificScheme(scheme){
    return schemeIdentity(scheme?.id).paletteId === 'scientific';
  }

  function resolveCategoricalPaletteForType(type, options = {}){
    const resolvedType = String(type || '').trim();
    if(!resolvedType){
      return [];
    }
    const payload = options && typeof options.payload === 'object'
      ? options.payload
      : null;
    const payloadScheme = resolvedType === 'venn'
      ? payload?.style?.colorScheme
      : payload?.config?.colorScheme;
    const rawScheme = options.schemeId || payloadScheme || getDefaultSchemeIdForType(resolvedType);
    const normalizedSchemeId = resolvedType === 'surface'
      ? normalizeSurfaceSchemeId(rawScheme)
      : normalizePresetSchemeId(rawScheme, resolvedType);
    const scheme = getScheme(normalizedSchemeId);
    return ensureArray(resolveCategoricalPalette(resolvedType, scheme)).slice();
  }

  function ensureMap(input){
    return input && typeof input === 'object' ? input : {};
  }

  function ensureArray(input){
    return Array.isArray(input) ? input : [];
  }

  function ensureObject(input){
    return input && typeof input === 'object' ? input : {};
  }

  const isQuantitative = type => type === 'heatmap' || type === 'surface';

  function quantitativeStyle(type){
    const tab = getActiveTab();
    if(tab?.type !== type) return null;
    return global.Components?.[type]?.getQuantitativeStyle?.(tab.id) || null;
  }

  function quantitativeSelection(type, options){
    const style = quantitativeStyle(type);
    if(type === 'surface'){
      const tab = getActiveTab();
      const ramp = tab?.type === type ? tab.payload?.config?.settings?.colorRamp : null;
      const palette = style?.palette ?? ramp?.palette ?? ramp ?? 'viridis';
      return Array.isArray(palette) ? CUSTOM_SCHEME_ID : 'surface-' + palette;
    }
    const payload = style ? null : getComparisonPayload(type, options);
    const colors = payload?.config?.colors;
    const palette = style?.palette ?? colors?.palette ?? (payload?.config?.view === 'values' && colors?.valueRamp);
    if(typeof palette === 'string') return 'surface-' + palette;
    if(Array.isArray(palette) && !style?.legacy) return CUSTOM_SCHEME_ID;

    // Historical files store their named triple and its editable stops.
    // Only the recorded preset can supply a name, never a nearest match.
    const schemeId = readActiveSchemeForType(type);
    const scheme = getScheme(schemeId);
    const triple = isScientificScheme(scheme) ? getScientificDefaults(type)?.diverging : scheme.diverging;
    const matches = stopKeys.every((key, index) => {
      const color = style?.palette[index] ?? colors?.[key];
      return !color || normalizeHexColor(color) === normalizeHexColor(triple?.[key]);
    });
    return matches ? schemeId : CUSTOM_SCHEME_ID;
  }

  function customStops(palette){
    if(Array.isArray(palette)) return palette;
    const stops = Shared.quantitativeRamp.getPresetRamp(palette).stops;
    return [stops[0].color, stops[Math.floor(stops.length / 2)].color, stops.at(-1).color];
  }

  // The format toolbar and the preset picker are two projections of the
  // same owner. Opening a quantitative editor must keep its preset action
  // reachable even when the configuration pane is longer than the viewport.
  namespace.revealQuantitativePreset = function(type){
    const active = getActiveTab();
    const root = resolveTabScopedRoot(type, active, {allowPageFallback:!Shared.workspaceTabs});
    const picker = root?.querySelector('[data-color-scheme-toggle="1"]');
    if(resolveActiveControlOwner(picker,type)) picker.scrollIntoView({block:'nearest',inline:'nearest'});
  };

  function showQuantitativeControls(type){
    if(type === 'heatmap'){
      global.Components.heatmap.showQuantitativeControls();
      return;
    }
    const toolbar = Shared.getWorkspaceToolbarApi();
    const host = toolbar.resolveHost(type);
    if(!host) return;
    Shared.hideAllFormatControls({ force: true });
    const { panel, row } = toolbar.createSubPanel({
      title: 'Surface colors',
      panelClass: 'quantitative-colors-panel',
      rowClass: 'workspace-toolbar__form workspace-toolbar__form--single additional-line-controls-panel__row'
    });
    namespace.createQuantitativeFields(type, row);
    toolbar.mountPanels(host, [panel]);
    toolbar.showHost(host);
    namespace.syncQuantitativeFields(type, host);
    namespace.revealQuantitativePreset(type);
  }

  const stopKeys = ['negative', 'zero', 'positive'];
  const stopLabels = ['Low', 'Middle', 'High'];

  // The number displayed during a keyboard/wheel gesture is an editor draft,
  // not a second style model. A render notification may update effective
  // placeholders without erasing that draft. Admission still requires the
  // same semantic authority the editor originally projected.
  const quantitativeNumericProjections = new WeakMap();
  function quantitativeNumericAuthority(style, key){
    const { palette, scale, correlation } = style;
    return JSON.stringify(key === 'stopCount'
      ? [!!correlation, palette, scale.interpolation ?? 'nearest']
      : [!!correlation, scale.mode, scale.min ?? null, scale.max ?? null, scale.center ?? null]);
  }

  function projectQuantitativeNumber(input, style, value){
    const authority = quantitativeNumericAuthority(style, input.dataset.quantitativeField);
    const previous = quantitativeNumericProjections.get(input);
    const wheel = Shared.workspaceToolbar?.getNumericWheelPhase?.(input) === 'active';
    if(previous?.authority === authority && (previous.editing || wheel)) return;
    const text = String(value ?? '');
    quantitativeNumericProjections.set(input, { authority, value: text, editing: false });
    if(input.value !== text || input.validity.badInput) input.value = text;
  }

  function bindQuantitativeNumber(input, current, commit, sync){
    input.dataset.preparedNumericDraft = '1';
    input.addEventListener('input', () => {
      const projection = quantitativeNumericProjections.get(input);
      if(projection) projection.editing = true;
    });
    const cancel = () => {
      const projection = quantitativeNumericProjections.get(input);
      if(projection) projection.editing = false;
      sync();
    };
    input.addEventListener('change', () => {
      const projection = quantitativeNumericProjections.get(input);
      const style = current();
      if(projection) projection.editing = false;
      const changed = projection && (input.value !== projection.value || input.validity.badInput);
      if(style && !input.disabled && changed && projection.authority ===
        quantitativeNumericAuthority(style, input.dataset.quantitativeField)) commit(style);
      sync();
    });
    input.addEventListener('keydown', event => { if(event.key === 'Escape') cancel(); });
    input.addEventListener('blur', () => {
      if(quantitativeNumericProjections.get(input)?.editing && !Shared.workspaceToolbar?.getNumericWheelPhase?.(input)) cancel();
    });
    const wheelEnd = Shared.workspaceToolbar?.numericWheelEndEventName;
    if(wheelEnd) input.addEventListener(wheelEnd, event => { if(event.detail?.committed !== true) cancel(); });
  }

  namespace.createQuantitativeFields = function createQuantitativeFields(type, form){
    const doc = form.ownerDocument;
    const tabId = getActiveTab()?.id;
    const component = global.Components[type];
    const current = () => form.isConnected && tabId && getActiveTab()?.id === tabId && quantitativeStyle(type);
    const sync = () => { if(form.parentElement) namespace.syncQuantitativeFields(type, form.parentElement); };
    form.dataset.quantitativeOwner = tabId;
    form.dataset.quantitativeType = type;
    const field = (key, label, inputType) => {
      const wrapper = doc.createElement('label');
      wrapper.className = 'additional-line-controls-panel__field';
      const caption = doc.createElement('span');
      caption.className = 'additional-line-controls-panel__field-label';
      caption.textContent = label;
      const select = inputType === 'select';
      const input = doc.createElement(select ? 'select' : 'input');
      if(!select) input.type = inputType;
      input.dataset.undoIgnore = '1';
      // Only the owner command records accepted changes.
      input.dataset.sessionIgnoreDirty = '1';
      input.dataset.quantitativeField = key;
      if(inputType !== 'color'){
        input.className = 'additional-line-controls-panel__input';
        if(select) input.classList.add('additional-line-controls-panel__input--select');
      }
      wrapper.append(caption, input);
      form.appendChild(wrapper);
      return input;
    };
    stopKeys.forEach((key, index) => {
      const input = field(key, stopLabels[index], 'color');
      if(type === 'heatmap') input.dataset.heatmapPaletteKey = key;
      const commit = color => {
        const style = current();
        if(!Array.isArray(style?.palette) || input.disabled) return;
        const accepted = component.changeQuantitativeStyle(tabId, {
          stop: { index: index === 2 ? style.palette.length - 1 : index, color }
        });
        if(!accepted) namespace.syncQuantitativeFields(type, form.parentElement);
      };
      Shared.attachColorPickerNear(input, () => current()
        ? { ownerTabId: tabId, target: { onOverlayChange: commit } } : null);
      input.addEventListener('change', () => commit(input.value));
    });
    const count = field('stopCount', 'Color stops', 'number');
    count.min = '2';
    count.max = String(Shared.quantitativeRamp.MAX_PALETTE_STOPS);
    count.step = '1';
    count.title = 'Changing the number of stops resamples the current palette';
    bindQuantitativeNumber(count, current, style => {
      if(!Array.isArray(style.palette)) return;
      try{
        const palette = Shared.quantitativeRamp.resamplePalette(style.palette, count.valueAsNumber, style.scale.interpolation);
        if(palette.length !== style.palette.length){
          component.changeQuantitativeStyle(tabId, { palette });
        }
      }catch(error){
        if(!(error instanceof RangeError)) throw error;
        count.setCustomValidity(error.message);
        count.reportValidity();
        count.setCustomValidity('');
      }
    }, sync);
    const stopIndex = field('stopIndex', 'Stop', 'select');
    const selectedColor = field('stopColor', 'Stop color', 'color');
    const commitSelectedColor = (index, length, color) => {
      const style = current();
      if(!Array.isArray(style?.palette) || selectedColor.disabled
        || style.palette.length !== length || Number(stopIndex.value) !== index) return;
      if(!component.changeQuantitativeStyle(tabId, { stop: { index, color } })){
        namespace.syncQuantitativeFields(type, form.parentElement);
      }
    };
    stopIndex.addEventListener('change', () => namespace.syncQuantitativeFields(type, form.parentElement));
    selectedColor.addEventListener('change', () => {
      const style = current();
      if(Array.isArray(style?.palette)) commitSelectedColor(Number(stopIndex.value), style.palette.length, selectedColor.value);
    });
    Shared.attachColorPickerNear(selectedColor, () => {
      const style = current();
      if(!Array.isArray(style?.palette) || selectedColor.disabled) return null;
      const index = Number(stopIndex.value), length = style.palette.length;
      return { ownerTabId: tabId, target: { onOverlayChange: color => commitSelectedColor(index, length, color) } };
    });
    const mode = field('mode', 'Scale', 'select');
    for(const [value, label] of [['signed','Automatic (signed)'], ['linear','Linear'], ['centered','Centered']]){
      if(value === 'signed' && type !== 'heatmap') continue;
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      mode.appendChild(option);
    }
    const commitScale = input => {
      if(!current() || input.disabled) return;
      const key = input.dataset.quantitativeField;
      const value = input === mode ? input.value
        : input.value === '' && key !== 'center' && !input.validity.badInput ? null : input.valueAsNumber;
      try{
        component.changeQuantitativeStyle(tabId, { scale: { [key]: value } });
      }catch(error){
        if(!(error instanceof RangeError)) throw error;
        input.setCustomValidity(error.message);
        input.reportValidity();
        input.setCustomValidity('');
      }
    };
    mode.addEventListener('change', () => { commitScale(mode); sync(); });
    const interpolation = field('interpolation', 'Color interpolation', 'select');
    for(const [value, label] of [['nearest', 'Nearest RGB'], ['toward-next', 'Toward next stop']]){
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      interpolation.appendChild(option);
    }
    interpolation.addEventListener('change', () => {
      if(!current() || interpolation.disabled) return;
      component.changeQuantitativeStyle(tabId, { scale: { interpolation: interpolation.value } });
      namespace.syncQuantitativeFields(type, form.parentElement);
    });
    if(type === 'heatmap'){
      const outOfRange = field('outOfRange', 'Outside color range', 'select');
      for(const [value, label] of [['clip', 'Use endpoint colors'], ['missing', 'Use missing-value color']]){
        const option = doc.createElement('option');
        option.value = value;
        option.textContent = label;
        outOfRange.appendChild(option);
      }
      outOfRange.addEventListener('change', () => {
        if(!current() || outOfRange.disabled) return;
        component.changeQuantitativeStyle(tabId, { scale: { outOfRange: outOfRange.value } });
        namespace.syncQuantitativeFields(type, form.parentElement);
      });
      const missing = field('missingColor', 'Missing values', 'color');
      const commit = color => {
        if(!current() || missing.disabled) return;
        component.changeQuantitativeStyle(tabId, { missingColor: color });
        namespace.syncQuantitativeFields(type, form.parentElement);
      };
      Shared.attachColorPickerNear(missing, () => current()
        ? { ownerTabId: tabId, target: { onOverlayChange: commit } } : null);
      missing.addEventListener('change', () => commit(missing.value));
    }
    for(const [key, label] of [['min','Min'], ['center','Center'], ['max','Max']]){
      const input = field(key, label, 'number');
      input.step = 'any';
      if(type === 'heatmap' && key !== 'center'){
        input.parentElement.dataset.heatmapValueScaleField = '1';
        input.dataset.heatmapValueScaleBound = key;
        input.setAttribute('aria-label', 'Heatmap ' + key + ' scale bound');
      }
      bindQuantitativeNumber(input, current, () => commitScale(input), sync);
    }
  };

  namespace.syncQuantitativeFields = function syncQuantitativeFields(type, root){
    const forms = root.querySelectorAll('[data-quantitative-type="' + type + '"]');
    if(!forms.length) return;
    const style = quantitativeStyle(type);
    if(!style) return;
    const { palette, scale, correlation, stats } = style;
    forms.forEach(form => {
      const active = form.dataset.quantitativeOwner === getActiveTab()?.id;
      const custom = Array.isArray(palette);
      const multiple = custom && palette.length > 3;
      form.querySelectorAll('[data-quantitative-field]').forEach(input => {
        const key = input.dataset.quantitativeField;
        const index = stopKeys.indexOf(key);
        const wrapper = input.parentElement;
        const visible = active && (index >= 0
          ? custom && !multiple && (index !== 1 || palette.length === 3)
          : key === 'stopCount' ? custom
          : key === 'stopIndex' || key === 'stopColor' ? multiple
          : key === 'interpolation' || key === 'missingColor' || (!correlation && (key !== 'center' || scale.mode === 'centered')));
        if(!visible) quantitativeNumericProjections.delete(input);
        wrapper.hidden = !visible;
        input.disabled = !visible;
        if(!visible) return;
        if(key === 'missingColor'){
          input.value = style.missingColor ?? '#d0d0d0';
        }else if(key === 'stopCount'){
          projectQuantitativeNumber(input, style, palette.length);
        }else if(key === 'stopIndex'){
          if(input.options.length !== palette.length){
            const previous = Number(input.value);
            input.replaceChildren(...palette.map((_, i) => {
              const option = form.ownerDocument.createElement('option');
              option.value = String(i);
              option.textContent = `${i + 1} (${Number((100 * i / (palette.length - 1)).toFixed(2))}%)`;
              return option;
            }));
            input.value = String(Math.min(previous, palette.length - 1));
          }
        }else if(key === 'stopColor'){
          const index = Number(form.querySelector('[data-quantitative-field="stopIndex"]').value);
          input.value = palette[index];
        }else if(index >= 0){
          const label = style.legacy ? ['Negative','Neutral','Positive'][index] : stopLabels[index];
          wrapper.firstElementChild.textContent = label;
          input.setAttribute('aria-label', label + ' ' + type + ' color');
          input.value = palette[index === 2 ? palette.length - 1 : index];
        }else{
          if(key === 'interpolation'){
            input.value = scale.interpolation ?? 'nearest';
            return;
          }
          if(key === 'outOfRange'){
            input.value = scale.outOfRange ?? 'clip';
            return;
          }
          if(key === 'mode'){
            input.title = 'Automatic (signed) uses a symmetric range for mixed signs and the corresponding half of the palette for single-sign data. Linear uses the full palette; Centered uses an explicit midpoint.';
          }else{
            const domain = Shared.quantitativeRamp.resolveDomain(stats, scale, { persisted: true });
            const resolved = key === 'center' ? scale.center : domain?.[key === 'min' ? 'domainMin' : 'domainMax'];
            const automatic = Number.isFinite(resolved) ? Number(resolved.toPrecision(5)) : null;
            input.placeholder = automatic == null ? 'Auto' : String(automatic);
            input.title = key === 'center' ? 'Value at the midpoint of the palette'
              : scale.mode === 'centered' ? 'Leave blank for a symmetric extent around the center'
                : scale.mode === 'signed' ? 'Leave blank for automatic signed bounds' : 'Leave blank to use the data ' + key;
          }
          if(input.type === 'number') projectQuantitativeNumber(input, style, scale[key]);
          else input.value = scale[key] ?? '';
        }
      });
    });
  };

  function renderSchemeSwatches(doc, schemeId, options){
    const opts = options || {};
    const limit = Number.isFinite(opts.limit) ? Math.max(1, Math.floor(opts.limit)) : 5;
    const swatches = doc.createElement('span');
    swatches.className = 'color-scheme-picker__swatches';
    if(isQuantitative(opts.type)){
      const custom = schemeId === CUSTOM_SCHEME_ID;
      const palette = custom ? quantitativeStyle(opts.type)?.palette : catalog.getScheme(schemeId)?.surfaceRamp;
      if(palette){
        const stops = custom ? customStops(palette) : Shared.quantitativeRamp.getPresetRamp(palette).stops.map(stop => stop.color);
        swatches.classList.add('color-scheme-picker__gradient');
        swatches.style.setProperty('--palette-gradient', 'linear-gradient(to right,' + stops.join(',') + ')');
        return swatches;
      }
    }
    if(schemeId === CUSTOM_SCHEME_ID){
      swatches.classList.add('color-scheme-picker__swatches--custom');
      return swatches;
    }
    const scheme = getScheme(schemeId);
    const colors = ensureArray(scheme?.categorical).slice(0, limit);
    colors.forEach(color => {
      const chip = doc.createElement('span');
      chip.className = 'color-scheme-picker__swatch';
      chip.style.background = color;
      chip.title = color;
      swatches.appendChild(chip);
    });
    return swatches;
  }

  function closePaletteMenu(options = {}){
    if(!openPaletteMenu) return;
    const menu = openPaletteMenu;
    openPaletteMenu = null;
    openPaletteMenuOwnerTabId = null;
    const owner = menu.closest('.color-scheme-picker');
    const button = owner?.querySelector('.color-scheme-picker__button') || null;
    global.Shared?.toolbarOverflow?.clearPopup?.(menu);
    menu.hidden = true;
    if(owner){
      owner.classList.remove('is-open');
      if(button){
        button.setAttribute('aria-expanded', 'false');
      }
    }
    if(options.restoreFocus && resolveActiveControlOwner(button, button?.dataset.componentType)){
      button.focus();
    }
  }

  function createPaletteChoice(doc){
    const choice = doc.createElement('div');
    choice.className = 'color-scheme-picker__choice';
    choice.dataset.colorSchemeChoice = '1';
    choice.setAttribute('popover', 'manual');
    choice.setAttribute('role', 'dialog');
    choice.setAttribute('aria-label', 'Apply color scheme');
    choice.hidden = true;

    const choiceTitle = doc.createElement('div');
    choiceTitle.className = 'color-scheme-picker__choice-title';
    choiceTitle.textContent = 'Custom colors detected';

    const choiceDescription = doc.createElement('div');
    choiceDescription.className = 'color-scheme-picker__choice-description';

    const matchButton = doc.createElement('button');
    matchButton.type = 'button';
    matchButton.className = 'color-scheme-picker__choice-button color-scheme-picker__choice-button--primary';
    matchButton.dataset.colorSchemeChoiceAction = 'match';
    matchButton.textContent = 'Match closest colors';
    const recommended = doc.createElement('span');
    recommended.className = 'color-scheme-picker__choice-recommended';
    recommended.textContent = 'Recommended';
    matchButton.appendChild(recommended);

    const replaceButton = doc.createElement('button');
    replaceButton.type = 'button';
    replaceButton.className = 'color-scheme-picker__choice-button';
    replaceButton.dataset.colorSchemeChoiceAction = 'replace';
    replaceButton.textContent = 'Replace all colors';

    const cancelButton = doc.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'color-scheme-picker__choice-cancel';
    cancelButton.dataset.colorSchemeChoiceAction = 'cancel';
    cancelButton.textContent = 'Cancel';

    choice.appendChild(choiceTitle);
    choice.appendChild(choiceDescription);
    choice.appendChild(matchButton);
    choice.appendChild(replaceButton);
    choice.appendChild(cancelButton);
    return choice;
  }

  function createSchemeOption(doc, type, id, label, disabled = false){
    const option = doc.createElement('button');
    option.type = 'button';
    option.className = 'color-scheme-picker__option';
    option.setAttribute('role', 'option');
    option.setAttribute('tabindex', '-1');
    option.dataset.schemeId = id;
    option.dataset.componentType = type;
    option.disabled = disabled;
    option.appendChild(renderSchemeSwatches(doc, id, { limit: 4, type }));
    const text = doc.createElement('span');
    text.className = 'color-scheme-picker__option-label';
    const scheme = catalog.getScheme(id);
    text.textContent = scheme?.group ? label + ' (' + scheme.categorical.length + ')' : label;
    if(scheme?.group){
      const classification = scheme.group === 'colorblind-friendly' ? 'Colorblind-friendly' : 'Editorial';
      option.title = classification + ' ? ' + scheme.categorical.length + ' distinct colors. Colors repeat beyond this capacity; use distinct symbols or line styles.';
    }
    option.appendChild(text);
    const selection = doc.createElement('span');
    selection.className = 'color-scheme-picker__selection';
    selection.setAttribute('aria-hidden', 'true');
    selection.textContent = '\u2713';
    option.appendChild(selection);
    return option;
  }

  function syncPickerElement(select, displayedSchemeId){
    if(!select || typeof select.closest !== 'function'){
      return;
    }
    const type = String(select.dataset?.componentType || '').trim();
    if(!type){
      return;
    }
    const quantitative = isQuantitative(type);
    const safeDisplayed = String(displayedSchemeId || select.value || '').trim();
    const value = safeDisplayed === CUSTOM_SCHEME_ID ? CUSTOM_SCHEME_ID : getScheme(safeDisplayed).id;
    const legacy = type === 'heatmap' && value !== CUSTOM_SCHEME_ID && !value.startsWith('surface-');
    const actualId = quantitative || value === CUSTOM_SCHEME_ID ? readActiveSchemeForType(type) : value;
    const identity = schemeIdentity(actualId);
    const picker = select.closest('.config-panel__label')?.querySelector?.('.color-scheme-picker')
      || select.parentElement?.querySelector?.('.color-scheme-picker')
      || null;
    if(!picker){
      return;
    }
    const buttonLabel = picker.querySelector('.color-scheme-picker__label');
    const buttonSwatches = picker.querySelector('.color-scheme-picker__current-swatches');
    const menu = picker.querySelector('.color-scheme-picker__menu');
    const scheme = value === CUSTOM_SCHEME_ID ? null : catalog.getScheme(value);
    if(buttonLabel){
      buttonLabel.textContent = value === CUSTOM_SCHEME_ID ? 'Custom' : (scheme?.label || 'Color');
    }
    const button = picker.querySelector('.color-scheme-picker__button');
    if(button){
      button.setAttribute('aria-label', `Palette: ${value === CUSTOM_SCHEME_ID ? 'Custom' : (scheme?.label || 'Color')}`);
    }
    if(buttonSwatches && buttonSwatches.ownerDocument){
      buttonSwatches.className = 'color-scheme-picker__current-swatches';
      buttonSwatches.replaceChildren(renderSchemeSwatches(buttonSwatches.ownerDocument, legacy ? CUSTOM_SCHEME_ID : value, { limit: 4, type }));
    }
    if(menu){
      const selectedId = legacy || value === CUSTOM_SCHEME_ID ? CUSTOM_SCHEME_ID
        : quantitative ? value : identity.paletteId;
      menu.querySelectorAll('.color-scheme-picker__option').forEach(node => {
        const selected = node.dataset?.schemeId === selectedId;
        if(node.dataset?.schemeId === 'colorblind'){
          node.hidden = identity.paletteId !== 'colorblind';
        }
        const swatches = node.querySelector('.color-scheme-picker__swatches');
        if(swatches && quantitative && node.dataset.schemeId === CUSTOM_SCHEME_ID){
          swatches.replaceWith(renderSchemeSwatches(node.ownerDocument, CUSTOM_SCHEME_ID, { type }));
        }else if(swatches && !quantitative && node.dataset.schemeId !== CUSTOM_SCHEME_ID){
          swatches.replaceWith(renderSchemeSwatches(node.ownerDocument,
            composeSchemeId(node.dataset.schemeId, identity.appearance), { limit: 4 }));
        }
        if(selected){
          node.setAttribute('aria-selected', 'true');
          node.classList.add('is-selected');
        }else{
          node.setAttribute('aria-selected', 'false');
          node.classList.remove('is-selected');
        }
      });
    }
    const fieldset = select.closest('[data-color-scheme-fieldset="1"]');
    const appearanceSelect = fieldset?.querySelector('[data-color-appearance-select="1"]');
    if(appearanceSelect) appearanceSelect.value = identity.appearance;
  }

  function getPaletteOptions(menu){
    return Array.from(menu?.querySelectorAll?.('.color-scheme-picker__option') || [])
      .filter(option => !option.hidden && !option.disabled && option.getAttribute('aria-disabled') !== 'true');
  }

  function focusPaletteOption(menu, index){
    const options = getPaletteOptions(menu);
    if(!options.length) return false;
    const boundedIndex = Math.max(0, Math.min(index, options.length - 1));
    options.forEach(option => { option.tabIndex = -1; });
    options[boundedIndex].focus();
    return true;
  }

  function resolveActiveControlOwner(control, type){
    const active = getActiveTab();
    if(!control?.isConnected || !active || active.isWelcome || active.type !== type) return null;
    const ownerId = Shared.componentLifecycle?.resolveTabIdFromTarget?.(control)
      || control.closest('[data-workspace-tab-id]')?.dataset.workspaceTabId;
    if(ownerId && ownerId !== String(active.id)) return null;
    const root = resolveTabScopedRoot(type, active, { allowPageFallback: !Shared.workspaceTabs });
    return root?.contains(control) ? active : null;
  }

  function openPickerMenu(menu, options = {}){
    const picker = menu?.closest('.color-scheme-picker');
    const trigger = picker?.querySelector('[data-color-scheme-toggle="1"]');
    const active = resolveActiveControlOwner(trigger, trigger?.dataset.componentType);
    if(!active) return;
    closePaletteChoice();
    if(openPaletteMenu && openPaletteMenu !== menu){
      closePaletteMenu();
    }
    openPaletteMenu = menu;
    openPaletteMenuOwnerTabId = String(active.id);
    picker.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    Shared.toolbarOverflow?.positionPopup?.(menu, trigger, {
      align: 'start',
      offset: 2,
      matchAnchorWidth: true,
      maxHeight: 260
    });
    if(options.focusSelected){
      const paletteOptions = getPaletteOptions(menu);
      const selectedIndex = paletteOptions.findIndex(option => option.getAttribute('aria-selected') === 'true');
      const targetIndex = selectedIndex >= 0 ? selectedIndex : (options.focusEnd ? paletteOptions.length - 1 : 0);
      focusPaletteOption(menu, targetIndex);
    }
  }

  function togglePickerMenu(button){
    const picker = button?.closest?.('.color-scheme-picker');
    const menu = picker?.querySelector?.('.color-scheme-picker__menu') || null;
    if(!menu || !resolveActiveControlOwner(button, button.dataset.componentType)) return;
    if(menu === openPaletteMenu){
      closePaletteMenu();
    }else{
      openPickerMenu(menu);
    }
  }

  function closePaletteChoice(options){
    const pending = pendingPaletteChoice;
    if(!pending){
      return;
    }
    pendingPaletteChoice = null;
    global.Shared?.toolbarOverflow?.clearPopup?.(pending.popover);
    pending.popover.hidden = true;
    const active = resolveActiveControlOwner(pending.select, pending.type);
    if(options?.restore !== false && active?.id === pending.tabId){
      const displayed = resolveDisplayedSchemeIdForType(pending.type, { captureLive: true });
      pending.select.value = displayed;
      syncPickerElement(pending.select, displayed);
    }
    if(options?.focus === true && active?.id === pending.tabId){
      pending.picker.querySelector('.color-scheme-picker__button')?.focus();
    }
  }

  function openPaletteChoice(type, schemeId, select){
    const picker = select?.parentElement?.querySelector?.('.color-scheme-picker') || null;
    const popover = picker?.querySelector?.('[data-color-scheme-choice="1"]') || null;
    const active = resolveActiveControlOwner(select, type);
    if(!active || !picker || !popover) return false;
    closePaletteChoice();
    const scheme = getScheme(schemeId);
    const description = popover.querySelector('.color-scheme-picker__choice-description');
    if(description){
      description.textContent = `Apply “${scheme.label}” by:`;
    }
    pendingPaletteChoice = {
      type,
      schemeId: scheme.id,
      select,
      picker,
      popover,
      tabId: active.id
    };
    const displayed = resolveDisplayedSchemeIdForType(type, { captureLive: true });
    select.value = displayed;
    syncPickerElement(select, displayed);
    popover.hidden = false;
    global.Shared?.toolbarOverflow?.positionPopup?.(popover, picker.querySelector('.color-scheme-picker__button'), {
      align: 'start', offset: 2
    });
    popover.querySelector('[data-color-scheme-choice-action="match"]')?.focus();
    return true;
  }

  function completePaletteChoice(mode){
    const pending = pendingPaletteChoice;
    if(!pending){
      return false;
    }
    const active = resolveActiveControlOwner(pending.select, pending.type);
    if(!active || active.id !== pending.tabId){
      closePaletteChoice();
      return false;
    }
    closePaletteChoice({ restore: false });
    const applied = applySchemeToActiveTab(pending.type, pending.schemeId, {
      recordUndo: true,
      colorMode: mode
    });
    const displayed = applied
      ? resolveDisplayedSchemeIdForType(pending.type, { captureLive: true })
      : resolveDisplayedSchemeIdForType(pending.type);
    pending.select.value = displayed;
    syncPickerElement(pending.select, displayed);
    return applied;
  }

  function requestPaletteSelection(type, schemeId, select){
    const tab = resolveActiveControlOwner(select, type);
    if(!tab) return false;
    if(isQuantitative(type)){
      const style = quantitativeStyle(type);
      if(!style) return false;
      const custom = schemeId === CUSTOM_SCHEME_ID;
      const palette = custom ? customStops(style.palette) : catalog.getScheme(schemeId)?.surfaceRamp;
      if(!palette) return false;
      if(JSON.stringify(style.palette) !== JSON.stringify(palette) || style.legacy){
        if(!global.Components[type].changeQuantitativeStyle(tab.id, { palette })){
          const displayed = resolveDisplayedSchemeIdForType(type);
          select.value = displayed;
          syncPickerElement(select, displayed);
          return false;
        }
      }
      if(custom) showQuantitativeControls(type);
      return true;
    }
    // Palette changes start from the active owner's current session. The tab
    // payload can lag a just-committed style edit until the normal persistence
    // boundary runs, which would incorrectly hide the custom-color choice.
    const sourcePayload = getComparisonPayload(type, { captureLive: true });
    const sourceSchemeId = sourcePayload
      ? getPayloadColorSchemeId(type, sourcePayload)
      : readActiveSchemeForType(type);
    const appearance = schemeIdentity(sourceSchemeId).appearance;
    const scheme = getScheme(composeSchemeId(schemeId, appearance));
    const hasCustomDatasetColors = sourcePayload
      ? collectCustomDatasetColorSlots(type, sourcePayload).length > 0
      : false;
    if(hasCustomDatasetColors){
      return openPaletteChoice(type, scheme.id, select);
    }
    const applied = applySchemeToActiveTab(type, scheme.id, {
      recordUndo: true,
      colorMode: 'replace'
    });
    const displayed = resolveDisplayedSchemeIdForType(type, { captureLive: true });
    select.value = displayed;
    syncPickerElement(select, displayed);
    return applied;
  }

  function attachColorSchemeControlListeners(){
    if(state.controlListenersBound){
      return;
    }
    const doc = global.document;
    if(!doc){
      return;
    }
    doc.addEventListener('click', evt => {
      const target = evt.target instanceof global.Element ? evt.target : null;
      if(!target){
        closePaletteMenu();
        closePaletteChoice();
        return;
      }
      const choiceAction = target.closest('[data-color-scheme-choice-action]');
      if(choiceAction){
        if(!pendingPaletteChoice?.popover.contains(choiceAction)) return;
        const action = String(choiceAction.dataset?.colorSchemeChoiceAction || '');
        if(action === 'cancel'){
          closePaletteChoice({ focus: true });
        }else if(action === 'match' || action === 'replace'){
          completePaletteChoice(action);
        }
        return;
      }
      const optionButton = target.closest('.color-scheme-picker__option');
      if(optionButton){
        const menu = optionButton.closest('.color-scheme-picker__menu');
        if(!menu || menu !== openPaletteMenu || menu.hidden || String(getActiveTab()?.id) !== openPaletteMenuOwnerTabId) return;
        if(optionButton.disabled){
          closePaletteMenu();
          return;
        }
        const nextScheme = String(optionButton.dataset?.schemeId || '').trim();
        if(!nextScheme){
          closePaletteMenu();
          return;
        }
        const owner = menu?.closest?.('.color-scheme-picker') || null;
        const select = owner?.parentElement?.querySelector?.('select[data-color-scheme-select="1"]') || null;
        if(select){
          requestPaletteSelection(String(select.dataset?.componentType || ''), nextScheme, select);
        }
        closePaletteMenu();
        return;
      }
      const edit = target.closest('.color-scheme-picker__edit');
      if(edit){
        const type = edit.dataset.componentType;
        closePaletteMenu();
        if(resolveActiveControlOwner(edit, type)) showQuantitativeControls(type);
        return;
      }
      const toggleButton = target.closest('[data-color-scheme-toggle="1"]');
      if(toggleButton){
        togglePickerMenu(toggleButton);
        return;
      }
      if(openPaletteMenu && !openPaletteMenu.closest('.color-scheme-picker')?.contains(target)){
        closePaletteMenu();
      }
      if(pendingPaletteChoice && !pendingPaletteChoice.popover.contains(target)){
        closePaletteChoice();
      }
    });

    doc.addEventListener('keydown', evt => {
      if(evt.key === 'Escape'){
        if(pendingPaletteChoice){
          closePaletteChoice({ focus: true });
        }else if(openPaletteMenu){
          evt.preventDefault();
          closePaletteMenu({ restoreFocus: true });
        }
        return;
      }

      const target = evt.target instanceof global.Element ? evt.target : null;
      const toggleButton = target?.closest?.('[data-color-scheme-toggle="1"]') || null;
      if(toggleButton && (evt.key === 'ArrowDown' || evt.key === 'ArrowUp')){
        const picker = toggleButton.closest('.color-scheme-picker');
        const menu = picker?.querySelector('.color-scheme-picker__menu') || null;
        if(menu){
          evt.preventDefault();
          openPickerMenu(menu, { focusSelected: true, focusEnd: evt.key === 'ArrowUp' });
        }
        return;
      }

      const optionButton = target?.closest?.('.color-scheme-picker__option') || null;
      const menu = optionButton?.closest?.('.color-scheme-picker__menu') || null;
      if(!optionButton || menu !== openPaletteMenu){
        if(evt.key === 'Tab' && openPaletteMenu){
          closePaletteMenu();
        }
        return;
      }
      const options = getPaletteOptions(menu);
      const index = options.indexOf(optionButton);
      if(index < 0) return;
      if(evt.key === 'ArrowDown' || evt.key === 'ArrowUp'){
        evt.preventDefault();
        const direction = evt.key === 'ArrowDown' ? 1 : -1;
        focusPaletteOption(menu, (index + direction + options.length) % options.length);
      }else if(evt.key === 'Home'){
        evt.preventDefault();
        focusPaletteOption(menu, 0);
      }else if(evt.key === 'End'){
        evt.preventDefault();
        focusPaletteOption(menu, options.length - 1);
      }else if(evt.key === 'Tab'){
        closePaletteMenu();
      }
    });

    doc.addEventListener('change', evt => {
      const select = evt.target instanceof global.Element
        ? evt.target.closest('select[data-color-scheme-select="1"],select[data-color-appearance-select="1"]')
        : null;
      if(!select){
        return;
      }
      const type = String(select.dataset?.componentType || '').trim();
      if(!type){
        return;
      }
      if(!resolveActiveControlOwner(select, type)) return;
      if(select.dataset.colorAppearanceSelect === '1'){
        closePaletteMenu();
        closePaletteChoice();
        const nextId = composeSchemeId(readActiveSchemeForType(type), select.value);
        applySchemeToActiveTab(type, nextId, { appearanceOnly: true, recordUndo: true });
        syncActiveTabVisuals('color-appearance-change');
        return;
      }
      if(isQuantitative(type)){
        requestPaletteSelection(type, select.value, select);
        return;
      }
      if(select.value === CUSTOM_SCHEME_ID){
        const displayed = resolveDisplayedSchemeIdForType(type);
        select.value = displayed;
        syncPickerElement(select, displayed);
        return;
      }
      const selected = getScheme(select.value).id;
      requestPaletteSelection(type, selected, select);
    });

    state.controlListenersBound = true;
  }

  Shared.closeColorSchemePopupsForTab = function closeColorSchemePopupsForTab(tabLike){
    const tabId = String(tabLike?.id || tabLike?.tabId || tabLike || '').trim();
    if(!tabId){
      return false;
    }
    let closed = false;
    if(openPaletteMenu && openPaletteMenuOwnerTabId === tabId){
      closePaletteMenu();
      closed = true;
    }
    if(pendingPaletteChoice && String(pendingPaletteChoice.tabId || '') === tabId){
      closePaletteChoice({ restore: false });
      closed = true;
    }
    return closed;
  };

  function uniqueStrings(values){
    const out = [];
    const seen = new Set();
    ensureArray(values).forEach(value => {
      if(value === null || value === undefined) return;
      const key = String(value).trim();
      if(!key || seen.has(key)) return;
      seen.add(key);
      out.push(key);
    });
    return out;
  }

  function getMatrixRowCount(matrix){
    return Array.isArray(matrix) ? matrix.length : 0;
  }

  function shouldScanMatrixColorKeys(matrix, options){
    const opts = options || {};
    const rowLimit = Number.isFinite(Number(opts.rowLimit))
      ? Math.max(0, Number(opts.rowLimit))
      : COLOR_SCHEME_DATA_KEY_SCAN_ROW_LIMIT;
    return rowLimit <= 0 || getMatrixRowCount(matrix) <= rowLimit;
  }

  function collectUniqueColumnValues(matrix, colIndex, options){
    const rows = ensureArray(matrix);
    const opts = options || {};
    if(!shouldScanMatrixColorKeys(rows, opts)){
      debugLog('Debug: colorSchemes skipped large matrix key scan', {
        rowCount: rows.length,
        colIndex,
        rowLimit: Number.isFinite(Number(opts.rowLimit)) ? Number(opts.rowLimit) : COLOR_SCHEME_DATA_KEY_SCAN_ROW_LIMIT
      });
      return [];
    }
    const start = Number.isFinite(opts.startRow) ? opts.startRow : 1;
    const out = [];
    const seen = new Set();
    for(let i = start; i < rows.length; i += 1){
      const row = rows[i];
      if(!Array.isArray(row)) continue;
      const raw = row[colIndex];
      if(raw === null || raw === undefined) continue;
      const value = String(raw).trim();
      if(!value) continue;
      if(seen.has(value)) continue;
      seen.add(value);
      out.push(value);
    }
    return out;
  }

  function buildColorMap(keys, palette, previousMap, currentKeys = keys){
    const list = uniqueStrings(keys);
    // Named keys preserve assignment order independently of their paint.
    // Integer-like keys lose insertion order in a JSON object; use source
    // order for those maps until physical category identities are persisted.
    const known = new Set(list);
    const previousKeys = Object.keys(ensureMap(previousMap)).filter(key => known.has(key));
    const current = new Set(uniqueStrings(currentKeys));
    const retainOrder = !previousKeys.some(key => /^(?:0|[1-9]\d*)$/.test(key))
      && (!current.size || previousKeys.some(key => current.has(key)));
    const ordered = retainOrder ? uniqueStrings(previousKeys.concat(list)) : list;
    const colors = ensureArray(palette);
    if(!colors.length) return {};
    return Object.fromEntries(ordered.map((key, index) => [key, colors[index % colors.length]]));
  }

  // Rendering resolves inherited category paint without authoring it.
  // Explicit palette operations still use buildColorMap and its stable
  // assignments; passive drawing must never retire dormant overrides.
  namespace.projectCategoryColors = function projectCategoryColors(keys,palette,overrides){
    const colors=ensureArray(palette);
    const authored=ensureMap(overrides);
    return Object.fromEntries(uniqueStrings(keys).flatMap((key,index)=>{
      const color=(Object.hasOwn(authored,key) && authored[key]) || (colors.length ? colors[index%colors.length] : undefined);
      return color ? [[key,color]] : [];
    }));
  };

  function inferLineSeriesLabels(matrix, config, count){
    const rows = ensureArray(matrix);
    const cfg = ensureObject(config);
    const header = Array.isArray(rows[0]) ? rows[0] : [];
    const is3d = cfg.viewMode === '3d';
    const span = is3d ? 3 : Math.max(1, Number(cfg.replicates) || 1);
    const prefix = is3d ? 0 : 1;
    return Array.from({ length: Math.max(0, count) }, (_entry, index) => {
      const raw = cfg.groupLabels?.[index] ?? header[prefix + index * span];
      const label = raw == null ? '' : String(raw).trim();
      return label || `Series ${index + 1}`;
    });
  }

  // Resolve existing owner addresses before assigning palette positions.
  // Titles and the fallback label-color map are not additional datasets.
  // Ordinary categorical Scatter retains category semantics when no physical
  // XY series contract is present.
  function resolveXYPaletteTargets(type, payload){
    const cfg = ensureObject(payload.config);
    const presentation = Shared.datasetPresentation;
    const records = presentation?.normalize(cfg.prismDatasetPresentation) || [];
    const summary = cfg.inputData;
    if(!summary && !records.some(record => record.plotObjectId != null)) return null;
    const header = ensureArray(payload.data?.[0]);
    const recordAt = index => presentation.resolve(records, {
      sourceId: cfg.prismDatasetIds?.[index] || null, index
    });
    let names;
    if(summary){
      const reader = Shared.summaryData.createSourceReader(summary);
      if(!Shared.summaryData.supportsSummaryLayout(type, reader.schema)) return null;
      names = reader.blocks.map(block => Shared.summaryData.xyDatasetTitle(block.dataset, header[block.firstColumn]).trim());
    }else{
      const indices = records.map(record => record.order).sort((a,b) => a-b);
      if(indices.some((index,i) => index !== i || recordAt(i)?.plotObjectId == null)) return null;
      const is3d = cfg.viewMode === '3d';
      const span = is3d ? 3 : Math.max(1, Number(cfg.replicates) || 1);
      const prefix = is3d ? 0 : 1;
      names = indices.map(index => String(cfg.groupLabels?.[index]
        || (type === 'line' ? header[prefix + index * span] : '') || '').trim());
    }
    const nameCounts = new Map();
    names.forEach(name => nameCounts.set(name, (nameCounts.get(name) || 0) + 1));
    return names.map((name,index) => {
      // Both typed XY renderers project physical summary-block slots;
      // native plot identity remains provenance, not a second style address.
      const styleKey = summary ? presentation.groupKey(index) : undefined;
      const key = presentation.xySeriesStyleKey({
        styleKey, datasetIndex:index, plotObjectId:recordAt(index)?.plotObjectId
      });
      return {key,name,uniqueName:!!name && nameCounts.get(name) === 1};
    });
  }

  function applyXYSeriesPalette(type, payload, categorical, tokens){
    const targets = resolveXYPaletteTargets(type,payload);
    if(!targets) return false;
    const cfg = payload.config;
    const field = type === 'line' ? 'seriesStyles' : 'labelStyles';
    const presentation = Shared.datasetPresentation;
    const records = presentation?.normalize(cfg.prismDatasetPresentation) || [];
    const storedStyles = ensureMap(cfg[field]);
    const storedColors = ensureMap(cfg.labelColors);
    const migratedStyles = presentation?.migratePlotSeriesStyles(storedStyles, records);
    const migratedColors = presentation?.migratePlotSeriesStyles(storedColors, records);
    if(migratedStyles === null || migratedColors === null) return false;
    const styles = ensureMap(migratedStyles);
    const labelColors = ensureMap(migratedColors);
    const nextStyles = new Map(Object.entries(styles));
    const nextColors = new Map(Object.entries(labelColors));
    const colorOptions = type === 'line'
      ? {force:true,fillFields:['fill','markerFill','color','lineStroke'],strokeFields:['markerStroke','borderColor','stroke']}
      : {fillFields:['color','fill','markerFill'],strokeFields:['borderColor','stroke','markerStroke']};
    const colorFor = (style,fill) => patchStyleColorFields(style,{
      ...colorOptions,fill,stroke:tokens.borderColor || null
    });
    targets.forEach(({key,name,uniqueName},index) => {
      const color = categorical[index % categorical.length];
      // Existing title-based legacy styles can supply inherited properties;
      // never invent a second title style for a projected series.
      const inherited = uniqueName ? styles[name] : null;
      const style = colorFor(styles[key] || inherited,color);
      if(type === 'scatter') style.fill = color;
      nextStyles.set(key,style);
      if(uniqueName && name !== key && Object.hasOwn(styles,name)){
        nextStyles.set(name,colorFor(styles[name],color));
      }
      if(Object.hasOwn(labelColors,key) || (type === 'line' && cfg.inputData)){
        nextColors.set(key,color);
      }
      if(uniqueName && Object.hasOwn(labelColors,name)){
        nextColors.set(name,color);
      }
    });
    // Retain independently authored category/observation entries. They do
    // not consume a series palette position or acquire synthetic aliases.
    cfg[field] = Object.fromEntries(nextStyles);
    cfg.labelColors = Object.fromEntries(nextColors);
    return true;
  }

  function inferRocSeriesNames(matrix){
    const rows = ensureArray(matrix);
    if(!rows.length || !Array.isArray(rows[0])) return [];
    return uniqueStrings(rows[0].slice(1));
  }

  function inferPcaSampleLabelKeys(matrix, config){
    const rows = ensureArray(matrix);
    const cfg = ensureObject(config);
    const configuredKeys = Object.keys(ensureMap(cfg.labelColors));
    if(!rows.length){
      return uniqueStrings(configuredKeys);
    }
    const grouped = String(cfg.tableFormat || '').trim().toLowerCase() === 'grouped';
    if(grouped){
      return uniqueStrings(configuredKeys);
    }
    const headerNames = ['variable', 'sample'];
    let header = null;
    const searchLimit = Math.min(rows.length, 3);
    for(let rowIndex = 0; rowIndex < searchLimit; rowIndex += 1){
      const row = rows[rowIndex];
      if(!Array.isArray(row)){
        continue;
      }
      const firstCell = String(row[0] == null ? '' : row[0]).trim().toLowerCase();
      if(headerNames.includes(firstCell)){
        header = row;
        break;
      }
    }
    if(!header){
      const fallbackIndex = rows[0]?.[0] && String(rows[0][0]).trim().toLowerCase() === 'label point' ? 1 : 0;
      header = Array.isArray(rows[fallbackIndex]) ? rows[fallbackIndex] : null;
    }
    if(!header){
      return uniqueStrings(configuredKeys);
    }
    const inferredKeys = uniqueStrings(header.slice(1));
    return inferredKeys.length ? inferredKeys : uniqueStrings(configuredKeys);
  }

  function inferHistogramSeriesKeys(matrix){
    const rows = ensureArray(matrix);
    if(!rows.length){
      return [];
    }
    let columnCount = 0;
    rows.forEach(row => {
      if(Array.isArray(row) && row.length > columnCount){
        columnCount = row.length;
      }
    });
    const keys = [];
    for(let colIndex = 0; colIndex < columnCount; colIndex += 1){
      let hasNumeric = false;
      for(let rowIndex = 1; rowIndex < rows.length; rowIndex += 1){
        const row = rows[rowIndex];
        if(!Array.isArray(row)) continue;
        const numeric = Shared.dataTransforms?.toFiniteNumber?.(row[colIndex]);
        if(Number.isFinite(numeric)){
          hasNumeric = true;
          break;
        }
      }
      if(hasNumeric){
        keys.push(`col-${colIndex}`);
      }
    }
    return keys;
  }

  function inferBoxSeriesCountFromHeader(matrix){
    const rows = ensureArray(matrix);
    if(!rows.length || !Array.isArray(rows[0])) return 0;
    const width = rows[0].length;
    return Number.isFinite(width) ? width : 0;
  }

  function patchStyleColorFields(style, options){
    const source = ensureObject(style);
    const opts = ensureObject(options);
    const fillColor = typeof opts.fill === 'string' && opts.fill ? opts.fill : null;
    const strokeColor = typeof opts.stroke === 'string' && opts.stroke ? opts.stroke : null;
    const textColor = typeof opts.text === 'string' && opts.text ? opts.text : null;
    const fillFields = uniqueStrings(opts.fillFields || ['fill', 'color', 'markerFill', 'lineColor']);
    const strokeFields = uniqueStrings(opts.strokeFields || ['stroke', 'borderColor', 'markerStroke', 'lineStroke']);
    const textFields = uniqueStrings(opts.textFields || ['textColor', 'labelColor']);
    const force = opts.force === true;
    const out = { ...source };
    if(fillColor){
      fillFields.forEach(field => {
        if(force || Object.prototype.hasOwnProperty.call(out, field)){
          out[field] = fillColor;
        }
      });
    }
    if(strokeColor){
      strokeFields.forEach(field => {
        if(force || Object.prototype.hasOwnProperty.call(out, field)){
          out[field] = strokeColor;
        }
      });
    }
    if(textColor){
      textFields.forEach(field => {
        if(force || Object.prototype.hasOwnProperty.call(out, field)){
          out[field] = textColor;
        }
      });
    }
    return out;
  }

  function clearStyleColorFields(style, options){
    const source = ensureObject(style);
    const opts = ensureObject(options);
    const fillFields = uniqueStrings(opts.fillFields || ['fill', 'color', 'markerFill', 'lineColor']);
    const strokeFields = uniqueStrings(opts.strokeFields || ['stroke', 'borderColor', 'markerStroke', 'lineStroke']);
    const textFields = uniqueStrings(opts.textFields || ['textColor', 'labelColor']);
    const out = { ...source };
    fillFields.forEach(field => {
      if(Object.prototype.hasOwnProperty.call(out, field)){
        delete out[field];
      }
    });
    strokeFields.forEach(field => {
      if(Object.prototype.hasOwnProperty.call(out, field)){
        delete out[field];
      }
    });
    textFields.forEach(field => {
      if(Object.prototype.hasOwnProperty.call(out, field)){
        delete out[field];
      }
    });
    return out;
  }

  function clearStyleMapColorFields(styleMap, options){
    const map = ensureObject(styleMap);
    const out = {};
    Object.keys(map).forEach(key => {
      const style = clearStyleColorFields(map[key], options);
      if(Object.keys(style).length){
        out[key] = style;
      }
    });
    return out;
  }

  function recolorStyleMap(styleMap, keys, palette, options, assignedColors = {}){
    const map = ensureObject(styleMap);
    const keyList = uniqueStrings(keys);
    const colors = ensureArray(palette);
    const out = {};
    if(!keyList.length || !colors.length){
      keyList.forEach(key => {
        out[key] = { ...ensureObject(map[key]) };
      });
      return out;
    }
    keyList.forEach((key, index) => {
      const fillColor = Object.hasOwn(assignedColors, key) ? assignedColors[key] : colors[index % colors.length];
      out[key] = patchStyleColorFields(map[key], { ...options, fill: fillColor });
    });
    return out;
  }

  function recolorIndexedStyleMap(styleMap, palette, options){
    const map = ensureObject(styleMap);
    const keys = Object.keys(map);
    if(!keys.length) return map;
    const colors = ensureArray(palette);
    if(!colors.length) return map;
    const out = {};
    keys.forEach((key, position) => {
      const numericKey = Number(key);
      const paletteIndex = Number.isInteger(numericKey) && numericKey >= 0
        ? numericKey
        : position;
      out[key] = patchStyleColorFields(map[key], {
        ...options,
        fill: colors[paletteIndex % colors.length]
      });
    });
    return out;
  }

  function pickSequentialColor(scheme, index, fallback){
    const seq = ensureArray(scheme?.sequential);
    if(seq.length){
      return seq[index % seq.length];
    }
    return fallback;
  }

  // A categorical palette supplies historical Scatter defaults, not authored
  // regression paint. Legacy unlinked colors are independent; distinguish
  // linked dormant custom colors from the old scheme and original defaults.
  function scatterIntervalPaletteColor(role, scheme, fallback){
    const categorical=resolveCategoricalPalette('scatter',scheme);
    const defaults=isScientificScheme(scheme)?getScientificDefaults('scatter'):null;
    const confidence=role==='confidence';
    return (confidence?defaults?.overlayConfidence:defaults?.overlayPrediction)
      || pickSequentialColor(scheme,confidence?2:4,categorical[confidence?1:2]||fallback);
  }

  function applyScatterIntervalPalette(style, role, previous, scheme){
    const next=ensureObject(style);
    const color=normalizeColorSignatureLeaf(next.color);
    if(color){
      const inheritedDefault=normalizeColorSignatureLeaf(scatterIntervalPaletteColor(role,previous));
      const independent=next.colorIntent==='explicit'||next.linkColorToTrend===false
        || (color!==inheritedDefault && color!=='#d62728');
      if(independent) return {...next,colorIntent:'explicit'};
    }
    return {...next,color:scatterIntervalPaletteColor(role,scheme,next.color)};
  }

  function applyHistogramDistributionPalette(cfg, scheme, categorical){
    const palette = ensureArray(categorical).length ? ensureArray(categorical) : ['#444444'];
    const scientificMode = isScientificScheme(scheme);
    cfg.distributions = ensureObject(cfg.distributions);
    const existingOptions = ensureArray(cfg.distributions.options);
    const optionByKey = {};
    existingOptions.forEach(entry => {
      if(!entry || typeof entry !== 'object') return;
      const key = String(entry.key || '').trim();
      if(!key) return;
      optionByKey[key] = { ...entry };
    });
    const selectedKeys = uniqueStrings(
      Object.keys(ensureObject(cfg.distributions.selections))
        .concat(Object.keys(optionByKey))
    );
    const keys = selectedKeys.length ? selectedKeys : ['normal', 'lognormal', 'exponential'];
    cfg.distributions.options = keys.map((key, index) => {
      const previous = optionByKey[key] || {};
      return {
        ...previous,
        key,
        label: previous.label || key,
        color: palette[index % palette.length]
      };
    });

    cfg.overlayStyles = ensureObject(cfg.overlayStyles);
    const trendBase = ensureObject(cfg.overlayStyles.trend);
    const confidenceBase = ensureObject(cfg.overlayStyles.confidence);
    const predictionBase = ensureObject(cfg.overlayStyles.prediction);
    cfg.overlayStyles.trend = {
      ...trendBase,
      color: palette[0] || trendBase.color
    };
    cfg.overlayStyles.confidence = {
      ...confidenceBase,
      color: scientificMode
        ? (palette[1] || confidenceBase.color)
        : pickSequentialColor(scheme, 2, palette[1] || confidenceBase.color)
    };
    cfg.overlayStyles.prediction = {
      ...predictionBase,
      color: scientificMode
        ? (palette[2] || predictionBase.color)
        : pickSequentialColor(scheme, 4, palette[2] || predictionBase.color)
    };
  }

  function applyAxisTokens(config, scheme){
    const cfg = config && typeof config === 'object' ? config : {};
    const tokens = scheme.tokens || {};
    cfg.axis = cfg.axis && typeof cfg.axis === 'object' ? cfg.axis : {};
    if(tokens.axisColor){
      cfg.axis.color = tokens.axisColor;
    }
    if(cfg.gridStyle && typeof cfg.gridStyle === 'object' && tokens.gridColor){
      cfg.gridStyle.color = tokens.gridColor;
    }
    if(tokens.background){
      cfg.backgroundColor = tokens.background;
    }
    if(tokens.textColor){
      cfg.textColor = tokens.textColor;
    }
    return cfg;
  }

  function removeNode(node){
    if(node && node.parentNode){
      try{ node.parentNode.removeChild(node); }catch(err){}
    }
  }







  const NO_PREVIOUS_FILL = '__none__';

  function applyDarkTextNodeFallback(node, color){
    if(node.getAttribute('data-color-scheme-text-themed') === '1'){
      const previouslyApplied = node.getAttribute('data-color-scheme-applied-fill');
      if(previouslyApplied && node.getAttribute('fill') !== previouslyApplied){
        node.removeAttribute('data-color-scheme-prev-fill');
        node.removeAttribute('data-color-scheme-text-themed');
        node.removeAttribute('data-color-scheme-applied-fill');
        return;
      }
      node.setAttribute('fill', color);
      node.setAttribute('data-color-scheme-applied-fill', color);
      return;
    }
    const fill = (node.getAttribute('fill') || '').trim().toLowerCase();
    if(fill && !['black', '#000', '#000000', '#111', '#111111', '#333', '#333333',
      'rgb(0,0,0)', 'rgb(0, 0, 0)'].includes(fill)) return;
    node.setAttribute('data-color-scheme-prev-fill', node.hasAttribute('fill')
      ? node.getAttribute('fill') : NO_PREVIOUS_FILL);
    node.setAttribute('data-color-scheme-text-themed', '1');
    node.setAttribute('data-color-scheme-applied-fill', color);
    node.setAttribute('fill', color);
  }

  function applyDarkTextTheme(svg, color){
    svg.querySelectorAll('text,tspan').forEach(node => applyDarkTextNodeFallback(node, color));
  }

  function disconnectDarkTextObserver(svg){
    if(!svg || !state.darkTextObservers) return;
    const entry = state.darkTextObservers.get(svg);
    if(!entry) return;
    try{
      entry.observer?.disconnect?.();
    }catch(_err){ /* no-op */ }
    state.darkTextObservers.delete(svg);
  }

  function ensureDarkTextObserver(svg, color){
    if(!svg || typeof svg.querySelectorAll !== 'function' || typeof global.MutationObserver !== 'function'){
      return;
    }
    const existing = state.darkTextObservers.get(svg);
    if(existing && existing.observer){
      existing.color = color;
      return;
    }
    const observerState = { color };
    const observer = new global.MutationObserver(mutations => {
      const nextColor = observerState.color || color;
      for(let i = 0; i < mutations.length; i += 1){
        const mutation = mutations[i];
        if(mutation.type === 'childList'){
          mutation.addedNodes.forEach(node => {
            if(!node || node.nodeType !== 1){ return; }
            const tag = String(node.nodeName || '').toLowerCase();
            if(tag === 'text' || tag === 'tspan') applyDarkTextNodeFallback(node, nextColor);
            if(typeof node.querySelectorAll === 'function'){
              node.querySelectorAll('text,tspan').forEach(textNode => applyDarkTextNodeFallback(textNode, nextColor));
            }
          });
        }
      }
    });
    observer.observe(svg, {
      subtree: true,
      childList: true
    });
    observerState.observer = observer;
    state.darkTextObservers.set(svg, observerState);
  }

  function restoreTextTheme(svg){
    const nodes = svg.querySelectorAll('text[data-color-scheme-text-themed="1"],tspan[data-color-scheme-text-themed="1"]');
    nodes.forEach(node => {
      const previous = node.getAttribute('data-color-scheme-prev-fill');
      if(previous === NO_PREVIOUS_FILL || previous === null){
        node.removeAttribute('fill');
      }else{
        node.setAttribute('fill', previous);
      }
      node.removeAttribute('data-color-scheme-prev-fill');
      node.removeAttribute('data-color-scheme-text-themed');
      node.removeAttribute('data-color-scheme-applied-fill');
    });
  }



  function applySvgVisualTheme(svg, scheme, componentType){
    if(!svg || typeof svg.querySelector !== 'function') return;
    const is3dView = String(svg.dataset?.viewMode || '').toLowerCase() === '3d';
    if(svg.style){
      svg.style.removeProperty('color');
      svg.style.removeProperty('background-color');
    }

    if(typeof Shared.themeRuntime?.applySvgTheme === 'function'){
      Shared.themeRuntime.applySvgTheme(svg, scheme, { componentType, preserveBackground: is3dView });
    }else{
      const tokens = scheme.tokens || {};
      const isDark = isDarkScheme(scheme.id);
      const background = tokens.background || '#ffffff';
      svg.setAttribute('data-color-scheme', scheme.id);
      if(!is3dView) removeNode(svg.querySelector('[data-color-scheme-background="1"]'));
      if(isDark){
        if(!is3dView){
          svg.setAttribute('data-color-scheme-bg-color', background);
          if(svg.style) svg.style.backgroundColor = background;
        }
        const textColor = tokens.textColor || '#f2f2f2';
        applyDarkTextTheme(svg, textColor);
        ensureDarkTextObserver(svg, textColor);
      }else{
        disconnectDarkTextObserver(svg);
        restoreTextTheme(svg);
      }
      if(is3dView || !isDark) svg.removeAttribute('data-color-scheme-bg-color');
    }

    removeNode(svg.querySelector('[data-color-scheme-style="1"]'));
  }

  function resolveTabScopedRoot(type, tabLike, options){
    const opts = options && typeof options === 'object' ? options : {};
    const allowPageFallback = opts.allowPageFallback === true;
    const helper = Shared.workspaceTabs || null;
    const resolvedType = String(type || '').trim();
    if(helper && typeof helper.resolveTabScopedRoot === 'function'){
      const helperRoot = helper.resolveTabScopedRoot(resolvedType, tabLike, {
        allowPageFallback,
        pageId: TYPE_TO_PAGE[resolvedType]?.pageId || null
      });
      if(helperRoot){
        return helperRoot;
      }
    }
    let tab = tabLike && typeof tabLike === 'object' ? tabLike : null;
    if(!tab && helper && typeof helper.resolveTab === 'function'){
      tab = helper.resolveTab(tabLike || null) || null;
    }
    if(!tab && (!tabLike || tabLike === null || tabLike === undefined)){
      tab = getActiveTab();
    }
    if(helper){
      const mounted = typeof helper.getMountedRoot === 'function'
        ? helper.getMountedRoot(tab || tabLike || null, resolvedType)
        : null;
      if(mounted){
        return mounted;
      }
      const sessionRoot = typeof helper.getSessionRecord === 'function'
        ? helper.getSessionRecord(tab || tabLike || null, resolvedType)?.dom?.root
        : null;
      if(sessionRoot){
        return sessionRoot;
      }
      if((tab || tabLike) && !allowPageFallback){
        return null;
      }
    }
    const descriptor = TYPE_TO_PAGE[resolvedType];
    if(!descriptor){
      return null;
    }
    if(!allowPageFallback && (tab || tabLike)){
      return null;
    }
    return global.document?.getElementById(descriptor.pageId) || null;
  }

  function getPrimarySvgBoxes(root){
    if(!root || typeof root.querySelectorAll !== 'function') return [];
    return Array.from(root.querySelectorAll('.svgbox'));
  }

  function applyRenderedTheme(type, schemeId, options){
    const opts = options || {};
    const descriptor = TYPE_TO_PAGE[type];
    if(!descriptor) return false;
    const root = opts.root || resolveTabScopedRoot(type, opts.tab || opts.tabId || null, { allowPageFallback: false });
    if(!root) return false;
    const scheme = getScheme(schemeId);
    const tokens = scheme.tokens || {};
    const boxes = getPrimarySvgBoxes(root);
    boxes.forEach(box => {
      if(!box || !box.style) return;
      box.setAttribute('data-color-scheme', scheme.id);
      if(isDarkScheme(scheme.id)){
        box.style.backgroundColor = tokens.background || '#000000';
      }else{
        box.style.removeProperty('background-color');
      }
      box.style.removeProperty('color');
      Shared.resizer?.syncGraphFramePresentation?.(box);
      const svgs = box.querySelectorAll ? Array.from(box.querySelectorAll('svg')) : [];
      svgs.forEach(svg => applySvgVisualTheme(svg, scheme, type));
    });
    return boxes.length > 0;
  }

  function applyRenderedThemeForTab(type, schemeId, tabId, reason){
    const active = getActiveTab();
    if(!active || active.type !== type || String(active.id || '') !== String(tabId || '')){
      debugLog('Debug: colorSchemes rendered theme skipped', {
        reason: reason || 'tab-mismatch',
        type,
        tabId: tabId || null,
        activeTabId: active?.id || null,
        activeType: active?.type || null,
        scheme: schemeId
      });
      return false;
    }
    const activeScheme = readActiveSchemeForType(type) || getDefaultSchemeIdForType(type);
    if(normalizePresetSchemeId(activeScheme, type) !== normalizePresetSchemeId(schemeId, type)){
      debugLog('Debug: colorSchemes rendered theme skipped', {
        reason: reason || 'scheme-mismatch',
        type,
        tabId: tabId || null,
        activeScheme,
        scheme: schemeId
      });
      return false;
    }
    applyRenderedTheme(type, schemeId, { tabId, tab: active });
    return true;
  }

  // Line palettes address ordinary series by physical group slots. Legacy
  // payloads key labelColors and seriesStyles by label, so palette replacement
  // and match mode both need the payload in that same key space.
  function lineGroupMigration(payload){
    const cfg = ensureObject(payload?.config);
    const prefix = cfg.viewMode === '3d' ? 0 : 1;
    const span = cfg.viewMode === '3d' ? 3 : Math.max(1, Number(cfg.replicates) || 1);
    const width = Math.max(0, (payload?.data?.[0]?.length || 0) - prefix);
    const groupCount = cfg.inputData
      ? (cfg.groupLabels?.length || Object.keys(ensureMap(cfg.labelColors)).length)
      : Math.min(cfg.groupLabels?.length ?? Infinity, Math.ceil(width / span));
    const presentation = Shared.datasetPresentation;
    if(!presentation || typeof presentation.migrateLineGroupStyles !== 'function'){
      return { groupCount, config: null };
    }
    const labels = inferLineSeriesLabels(payload?.data, cfg, groupCount);
    const migrated = presentation.migrateLineGroupStyles({ ...cfg, linePresentationIdentity: 0 }, labels);
    return {
      groupCount,
      config: migrated && typeof migrated === 'object' ? {
        linePresentationIdentity: migrated.linePresentationIdentity,
        labelColors: migrated.labelColors,
        seriesStyles: migrated.seriesStyles
      } : null
    };
  }

  function legacyApplySchemeToPayload(type, payload, scheme, options){
    const next = cloneThemePayload(payload, type);
    const cfg = next.config = next.config && typeof next.config === 'object' ? next.config : {};
    const opts = ensureObject(options);
    const forceColors = opts.forceColors === true;
    const hasPreviousScheme = isKnownSchemeId(cfg.colorScheme);
    const categorical = resolveCategoricalPalette(type, scheme);
    const tokens = scheme.tokens || {};
    const scientificDefaults = isScientificScheme(scheme) ? getScientificDefaults(type) : null;

    if(type === 'venn'){
      const style = next.style = next.style && typeof next.style === 'object' ? next.style : {};
      if(scientificDefaults){
        style.colorA = scientificDefaults.colorA || style.colorA;
        style.colorB = scientificDefaults.colorB || style.colorB;
        style.colorC = scientificDefaults.colorC || style.colorC;
        style.borderColor = scientificDefaults.borderColor || style.borderColor;
      }else{
        style.colorA = categorical[0] || style.colorA;
        style.colorB = categorical[1] || style.colorB;
        style.colorC = categorical[2] || style.colorC;
        if(tokens.borderColor){ style.borderColor = tokens.borderColor; }
      }
      style.colorScheme = scheme.id;
      if(style.upset && typeof style.upset === 'object'){
        if(scientificDefaults && scientificDefaults.upset){
          style.upset.barColor = scientificDefaults.upset.barColor || style.upset.barColor;
          style.upset.setBarColor = scientificDefaults.upset.setBarColor || style.upset.setBarColor;
          style.upset.dotColor = scientificDefaults.upset.dotColor || style.upset.dotColor;
          style.upset.inactiveDotColor = scientificDefaults.upset.inactiveDotColor || style.upset.inactiveDotColor;
          style.upset.gridColor = scientificDefaults.upset.gridColor || style.upset.gridColor;
          style.upset.axisColor = scientificDefaults.upset.axisColor || style.upset.axisColor;
        }else{
          style.upset.barColor = categorical[0] || style.upset.barColor;
          style.upset.setBarColor = categorical[1] || style.upset.setBarColor;
          style.upset.dotColor = scheme.membership?.dotColor || categorical[2] || style.upset.dotColor;
          style.upset.inactiveDotColor = scheme.membership?.inactiveDotColor || '#8a8a8a';
          if(tokens.gridColor){ style.upset.gridColor = tokens.gridColor; }
          if(tokens.axisColor){ style.upset.axisColor = tokens.axisColor; }
        }
      }
      return next;
    }

    cfg.colorScheme = scheme.id;

    if(type === 'scatter'){
      cfg.fill = (scientificDefaults && scientificDefaults.fill) || categorical[0] || cfg.fill;
      cfg.border = (scientificDefaults && scientificDefaults.border) || tokens.borderColor || cfg.border;
      if(!opts.preserveCategoryOverrides && !applyXYSeriesPalette(type,next,categorical,tokens)){
        const scatterDataLabelKeys = collectUniqueColumnValues(next.data, 0, { startRow: 1 });
        const scatterConfiguredLabelKeys = Object.keys(ensureMap(cfg.labelColors));
        const scatterLabelKeys = uniqueStrings(scatterDataLabelKeys.concat(scatterConfiguredLabelKeys));
        cfg.labelColors = buildColorMap(scatterLabelKeys, categorical, hasPreviousScheme && cfg.labelColors, scatterDataLabelKeys);
        const scatterStyleKeys = uniqueStrings(
          Object.keys(cfg.labelColors).concat(Object.keys(ensureObject(cfg.labelStyles)))
        );
        cfg.labelStyles = recolorStyleMap(
          cfg.labelStyles,
          scatterStyleKeys,
          categorical,
          {
            fillFields: ['color', 'fill', 'markerFill'],
            stroke: tokens.borderColor || null,
            strokeFields: ['borderColor', 'stroke', 'markerStroke']
          },
          cfg.labelColors
        );
      }
      cfg.overlayStyles = ensureObject(cfg.overlayStyles);
      const trend = ensureObject(cfg.overlayStyles.trend);
      // An explicit overlay edit is independent of dataset palette assignment.
      cfg.overlayStyles.trend = trend.colorIntent === 'explicit' ? { ...trend } : {
        ...trend,
        color: (scientificDefaults && scientificDefaults.overlayTrend)
          || categorical[0]
          || trend.color
      };
      const previous=getScheme(getPayloadColorSchemeId(type,payload));
      for(const role of ['confidence','prediction']){
        cfg.overlayStyles[role]=applyScatterIntervalPalette(cfg.overlayStyles[role],role,previous,scheme);
      }
      // Density is an independent quantitative scale, not a category palette.
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'pca'){
      cfg.fill = (scientificDefaults && scientificDefaults.fill) || categorical[0] || cfg.fill;
      cfg.border = (scientificDefaults && scientificDefaults.border) || tokens.borderColor || cfg.border;
      const pcaLabelKeys = inferPcaSampleLabelKeys(next.data, cfg);
      cfg.labelColors = buildColorMap(pcaLabelKeys, categorical, hasPreviousScheme && cfg.labelColors);
      cfg.labelPointStyles = recolorStyleMap(
        cfg.labelPointStyles,
        Object.keys(cfg.labelColors),
        categorical,
        {
          force: false,
          fillFields: ['color', 'fill', 'markerFill'],
          stroke: tokens.borderColor || null,
          strokeFields: ['borderColor', 'stroke', 'markerStroke']
        },
        cfg.labelColors
      );
      if(cfg.grouped && typeof cfg.grouped === 'object'){
        const groupCount = Math.max(
          ensureArray(cfg.grouped.groups).length,
          ensureArray(cfg.grouped.colors).length
        );
        if(groupCount > 0){
          cfg.grouped.colors = Array.from({ length: groupCount }, (_, i) => categorical[i % categorical.length]);
        }
      }
      if(cfg.pointStyleScopes && typeof cfg.pointStyleScopes === 'object'){
        const scopes = cfg.pointStyleScopes;
        scopes.global = {
          ...ensureObject(scopes.global),
          fill: cfg.fill,
          borderColor: cfg.border
        };
        const groupStyles = ensureObject(scopes.groups);
        const groupKeys = Object.keys(groupStyles);
        scopes.groups = recolorStyleMap(groupStyles, groupKeys, categorical, {
          force: !opts.appearanceOnly,
          fillFields: ['fill', 'color'],
          stroke: tokens.borderColor || null,
          strokeFields: ['borderColor', 'stroke']
        });
        const pointStyles = ensureObject(scopes.points);
        const pointKeys = Object.keys(pointStyles);
        scopes.points = recolorStyleMap(pointStyles, pointKeys, categorical, {
          force: !opts.appearanceOnly,
          fillFields: ['fill', 'color'],
          stroke: tokens.borderColor || null,
          strokeFields: ['borderColor', 'stroke']
        });
        Object.entries(scopes.points).forEach(([key, style]) => {
          if(!String(key).startsWith('label:')) return;
          const label = String(key).slice('label:'.length);
          const color = cfg.labelColors?.[label];
          if(color) style.fill = color;
        });
      }
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'line'){
      cfg.border = (scientificDefaults && scientificDefaults.border) || tokens.borderColor || cfg.border;
      if(!applyXYSeriesPalette(type,next,categorical,tokens)){
        const migration = lineGroupMigration(next);
        if(migration.config){
          cfg.linePresentationIdentity = migration.config.linePresentationIdentity;
          cfg.labelColors = migration.config.labelColors;
          cfg.seriesStyles = migration.config.seriesStyles;
        }
        const lineKeys = Array.from({ length: migration.groupCount }, (_entry, index) => Shared.datasetPresentation.groupKey(index));
        cfg.labelColors = buildColorMap(lineKeys, categorical, hasPreviousScheme && cfg.labelColors, lineKeys);
        const existingSeriesStyles = ensureObject(cfg.seriesStyles);
        const seriesStyleKeys = uniqueStrings(Object.keys(existingSeriesStyles).concat(lineKeys));
        const nextSeriesStyles = {};
        seriesStyleKeys.forEach((key, index) => {
          const fillColor = cfg.labelColors[key] || categorical[index % categorical.length];
          nextSeriesStyles[key] = patchStyleColorFields(existingSeriesStyles[key], {
            fill: fillColor,
            stroke: tokens.borderColor || null,
            force: true,
            fillFields: ['fill', 'markerFill', 'color', 'lineStroke'],
            strokeFields: ['markerStroke', 'borderColor', 'stroke']
          });
        });
        cfg.seriesStyles = nextSeriesStyles;
      }
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'box'){
      const grayscaleMode = schemeIdentity(scheme.id).paletteId === 'grayscale';
      const boxScientificPalette = scientificDefaults ? ensureArray(scientificDefaults.categorical).slice() : [];
      const boxPalette = grayscaleMode
        ? categorical.slice()
        : (boxScientificPalette.length
          ? boxScientificPalette
          : buildBoxPalette(scheme, categorical, cfg.fill));
      const primaryFill = grayscaleMode
        ? boxPalette[0]
        : ((scientificDefaults && scientificDefaults.fill) || boxPalette[0] || categorical[0] || cfg.fill);
      const resolvedBoxPalette = boxPalette.length
        ? boxPalette
        : (categorical.length ? categorical : [primaryFill || '#666666']);
      const unifiedBorder = grayscaleMode
        ? '#000000'
        : deriveDarkerBorderColor(primaryFill, tokens.borderColor || cfg.border);
      cfg.fill = primaryFill || cfg.fill;
      cfg.border = unifiedBorder || cfg.border;
      const currentLen = Math.max(
        ensureArray(cfg.colors).length,
        ensureArray(cfg.borderColors).length,
        inferBoxSeriesCountFromHeader(next.data),
        1
      );
      cfg.colors = Array.from({ length: currentLen }, (_, i) => resolvedBoxPalette[i % resolvedBoxPalette.length]);
      cfg.borderColors = cfg.colors.map(color => (
        grayscaleMode ? '#000000'
          : deriveDarkerBorderColor(color, tokens.borderColor || darken(color, 0.22))
      ));
      cfg.shapeGlobalStyle = forceColors
        ? clearStyleColorFields(cfg.shapeGlobalStyle, {
          fillFields: ['fill', 'color'],
          strokeFields: ['stroke', 'borderColor', 'border']
        })
        : patchStyleColorFields(cfg.shapeGlobalStyle, {
          fill: primaryFill || null,
          stroke: unifiedBorder || tokens.borderColor || null,
          force: false,
          fillFields: ['fill', 'color'],
          strokeFields: ['stroke', 'borderColor', 'border']
        });
      cfg.shapeStyles = forceColors
        ? clearStyleMapColorFields(cfg.shapeStyles, {
          fillFields: ['fill', 'color'],
          strokeFields: ['stroke', 'borderColor', 'border']
        })
        : recolorIndexedStyleMap(cfg.shapeStyles, resolvedBoxPalette, {
          fillFields: ['fill', 'color'],
          stroke: unifiedBorder || tokens.borderColor || null,
          strokeFields: ['stroke', 'borderColor', 'border']
        });
      cfg.pointGlobalStyle = forceColors
        ? clearStyleColorFields(cfg.pointGlobalStyle, {
          fillFields: ['fill', 'color', 'markerFill'],
          strokeFields: ['stroke', 'borderColor', 'markerStroke', 'border']
        })
        : patchStyleColorFields(cfg.pointGlobalStyle, {
          fill: primaryFill || null,
          stroke: unifiedBorder || tokens.borderColor || null,
          force: false,
          fillFields: ['fill', 'color', 'markerFill'],
          strokeFields: ['stroke', 'borderColor', 'markerStroke', 'border']
        });
      cfg.pointStyles = forceColors
        ? clearStyleMapColorFields(cfg.pointStyles, {
          fillFields: ['fill', 'color', 'markerFill'],
          strokeFields: ['stroke', 'borderColor', 'markerStroke', 'border']
        })
        : recolorIndexedStyleMap(cfg.pointStyles, resolvedBoxPalette, {
          fillFields: ['fill', 'color', 'markerFill'],
          stroke: unifiedBorder || tokens.borderColor || null,
          strokeFields: ['stroke', 'borderColor', 'markerStroke', 'border']
        });
      cfg.summaryGlobalStyle = forceColors
        ? clearStyleColorFields(cfg.summaryGlobalStyle, {
          fillFields: ['color']
        })
        : patchStyleColorFields(cfg.summaryGlobalStyle, {
          fill: grayscaleMode
            ? '#000000'
            : ((scientificDefaults && scientificDefaults.summaryColor)
              || resolvedBoxPalette[1]
              || resolvedBoxPalette[0]
              || null),
          force: false,
          fillFields: ['color']
        });
      cfg.summaryStyles = forceColors
        ? clearStyleMapColorFields(cfg.summaryStyles, { fillFields: ['color'] })
        : recolorIndexedStyleMap(cfg.summaryStyles, grayscaleMode ? ['#000000'] : resolvedBoxPalette, {
          force: false,
          fillFields: ['color']
        });
      applyAxisTokens(cfg, scheme);
      // Box renders theme surface/text from the scheme itself. These fields are
      // not Box parameters and were previously reintroduced as dead payload state.
      delete cfg.backgroundColor;
      delete cfg.textColor;
      return next;
    }

    if(type === 'hist'){
      cfg.fill = (scientificDefaults && scientificDefaults.fill) || categorical[0] || cfg.fill;
      cfg.border = (scientificDefaults && scientificDefaults.border) || tokens.borderColor || cfg.border;
      const currentSeriesKeys = inferHistogramSeriesKeys(next.data);
      const histSeriesKeys = uniqueStrings(currentSeriesKeys.concat(Object.keys(ensureMap(cfg.seriesColors))));
      cfg.seriesColors = buildColorMap(histSeriesKeys, categorical, hasPreviousScheme && cfg.seriesColors, currentSeriesKeys);
      const histDistributionPalette = (scientificDefaults && scientificDefaults.distributionColors) || categorical;
      applyHistogramDistributionPalette(cfg, scheme, histDistributionPalette);
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'pie'){
      cfg.borderColor = (scientificDefaults && scientificDefaults.borderColor) || tokens.borderColor || cfg.borderColor;
      const currentKeys = collectUniqueColumnValues(next.data, 0, { startRow: 1 });
      const keys = currentKeys.concat(Object.keys(ensureMap(cfg.colors)));
      cfg.colors = buildColorMap(keys, categorical, hasPreviousScheme && cfg.colors, currentKeys);
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'roc' || type === 'survival'){
      const currentSeriesKeys = type === 'roc'
        ? inferRocSeriesNames(next.data)
        : collectUniqueColumnValues(next.data, 0, { startRow: 1 });
      const keys = currentSeriesKeys.concat(Object.keys(ensureMap(cfg.labelColors)));
      cfg.labelColors = buildColorMap(keys, categorical, hasPreviousScheme && cfg.labelColors, currentSeriesKeys);
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'heatmap'){
      if(opts.resetQuantitative){
        cfg.colors = {};
        cfg.valueScale = { min: null, max: null };
      }
      cfg.colors = cfg.colors && typeof cfg.colors === 'object' ? cfg.colors : {};
      const heatmapDiverging = (scientificDefaults && scientificDefaults.diverging) || scheme.diverging || {};
      if(cfg.colors.version !== 1){
        cfg.colors.negative = heatmapDiverging.negative || cfg.colors.negative;
        cfg.colors.zero = heatmapDiverging.zero || cfg.colors.zero;
        cfg.colors.positive = heatmapDiverging.positive || cfg.colors.positive;
      }
      cfg.dendrogram = ensureObject(cfg.dendrogram);
      if(scientificDefaults && scientificDefaults.dendrogramColor){
        cfg.dendrogram.color = scientificDefaults.dendrogramColor;
      }else if(tokens.axisColor){
        cfg.dendrogram.color = tokens.axisColor;
      }
      applyAxisTokens(cfg, scheme);
      return next;
    }

    if(type === 'surface'){
      const requestedId = normalizeSurfaceSchemeId(scheme?.id);
      const surfaceScheme = catalog.getScheme(requestedId, 'dark') || scheme;
      const scientificSurface = getScientificDefaults('surface') || {};
      const surfaceTokens = surfaceScheme?.tokens || {};
      cfg.settings = cfg.settings && typeof cfg.settings === 'object' ? cfg.settings : {};
      if(opts.resetQuantitative || cfg.settings.colorRamp?.version !== 1){
        cfg.settings.colorRamp = surfaceScheme?.surfaceRamp || scientificDefaults?.surfaceRamp || cfg.settings.colorRamp;
      }
      if(surfaceTokens.axisColor){
        cfg.settings.axisColor = surfaceTokens.axisColor;
      }else if(surfaceTokens.borderColor){
        cfg.settings.axisColor = surfaceTokens.borderColor;
      }else if(scientificSurface.axisColor){
        cfg.settings.axisColor = scientificSurface.axisColor;
      }
      if(surfaceTokens.textColor){
        cfg.settings.textColor = surfaceTokens.textColor;
      }else if(scientificSurface.textColor){
        cfg.settings.textColor = scientificSurface.textColor;
      }
      if(surfaceTokens.background){
        cfg.settings.backgroundColor = surfaceTokens.background;
      }else if(scientificSurface.backgroundColor){
        cfg.settings.backgroundColor = scientificSurface.backgroundColor;
      }
      cfg.settings.colorScheme = surfaceScheme.id;
      cfg.colorScheme = surfaceScheme.id;
      if(surfaceTokens.textColor){
        cfg.textColor = surfaceTokens.textColor;
      }else if(scientificSurface.textColor){
        cfg.textColor = scientificSurface.textColor;
      }
      if(surfaceTokens.background){
        cfg.backgroundColor = surfaceTokens.background;
      }else if(scientificSurface.backgroundColor){
        cfg.backgroundColor = scientificSurface.backgroundColor;
      }
      if(cfg.gridStyle && typeof cfg.gridStyle === 'object' && surfaceTokens.gridColor){
        cfg.gridStyle.color = surfaceTokens.gridColor;
      }else if(cfg.gridStyle && typeof cfg.gridStyle === 'object'){
        cfg.gridStyle.color = catalog.getScheme('surface-viridis').tokens.gridColor;
      }
      return next;
    }

    return next;
  }

  // Appearance is a view property, not a palette operation. Recompiling the
  // legacy palette adapter here would overwrite every component's data colors,
  // including explicit user overrides and Box's unified/individual colors.
  // Only migrate presentation tokens that still carry the previous preset value.
  function applyAppearanceOnlyToPayload(type, payload, scheme){
    const next = cloneThemePayload(payload, type);
    const previous = getScheme(getPayloadColorSchemeId(type, payload));
    const oldTokens = ensureObject(previous.tokens);
    const newTokens = ensureObject(scheme.tokens);
    const replaceToken = (owner, key, tokenKey) => {
      if(!owner || typeof owner !== 'object') return;
      const current = owner[key];
      const oldValue = oldTokens[tokenKey];
      const newValue = newTokens[tokenKey];
      // An absent or custom value is not owned by the appearance preset.
      if(typeof current === 'string' && typeof oldValue === 'string'
        && typeof newValue === 'string' && current.toLowerCase() === oldValue.toLowerCase()){
        owner[key] = newValue;
      }
    };
    if(type === 'venn'){
      const style = next.style = ensureObject(next.style);
      style.colorScheme = scheme.id;
      replaceToken(style.upset, 'gridColor', 'gridColor');
      replaceToken(style.upset, 'axisColor', 'axisColor');
      if(style.upset && previous.membership && scheme.membership){
        for(const key of Object.keys(scheme.membership)){
          if(normalizeHexColor(style.upset[key]) === normalizeHexColor(previous.membership[key])){
            style.upset[key] = scheme.membership[key];
          }
        }
      }
      return next;
    }
    const cfg = next.config = ensureObject(next.config);
    cfg.colorScheme = scheme.id;
    replaceToken(cfg.axis, 'color', 'axisColor');
    replaceToken(cfg.gridStyle, 'color', 'gridColor');
    replaceToken(cfg, 'backgroundColor', 'background');
    replaceToken(cfg, 'textColor', 'textColor');
    if(type === 'heatmap'){
      replaceToken(cfg.dendrogram, 'color', 'axisColor');
    }
    if(type === 'surface'){
      const settings = cfg.settings = ensureObject(cfg.settings);
      settings.colorScheme = scheme.id;
      replaceToken(settings, 'axisColor', 'axisColor');
      replaceToken(settings, 'textColor', 'textColor');
      replaceToken(settings, 'backgroundColor', 'background');
      // settings.colorRamp remains invariant, even for non-default ramps.
    }
    return next;
  }

  function applySchemeToPayload(type, payload, scheme, options){
    if(scheme.group && ['heatmap', 'surface'].includes(type)) return cloneThemePayload(payload, type);
    if(options?.appearanceOnly === true){
      return applyAppearanceOnlyToPayload(type, payload, scheme);
    }
    const compiler = Shared.themeCompiler;
    let next;
    if(compiler && typeof compiler.compilePayload === 'function' && compiler.hasAdapter && compiler.hasAdapter(type)){
      next = compiler.compilePayload(type, payload, scheme, {
        options: ensureObject(options),
        legacyApply: legacyApplySchemeToPayload,
        type
      });
    }
    if(!next || typeof next !== 'object'){
      next = legacyApplySchemeToPayload(type, payload, scheme, options);
    }
    return next;
  }

  const DATASET_STYLE_COLOR_FIELDS = Object.freeze([
    'fill', 'color', 'markerFill', 'lineColor', 'lineStroke',
    'stroke', 'borderColor', 'markerStroke', 'border'
  ]);

  function normalizeHexColor(value){
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    const shortMatch = raw.match(/^#([0-9a-f]{3})$/i);
    if(shortMatch){
      return `#${shortMatch[1].split('').map(char => char + char).join('')}`;
    }
    return /^#[0-9a-f]{6}$/i.test(raw) ? raw : null;
  }

  function addDatasetColorSlot(slots, id, owner, key, paletteKind = 'categorical'){
    if(!owner || typeof owner !== 'object' || !Object.prototype.hasOwnProperty.call(owner, key)){
      return;
    }
    const color = normalizeHexColor(owner[key]);
    if(!color){
      return;
    }
    slots.push({
      id,
      color,
      paletteKind,
      setColor(nextColor){
        owner[key] = nextColor;
      }
    });
  }

  function addDatasetColorMap(slots, prefix, map, paletteKind){
    Object.keys(ensureObject(map)).sort().forEach(key => {
      addDatasetColorSlot(slots, `${prefix}.${key}`, map, key, paletteKind);
    });
  }

  function addDatasetColorArray(slots, prefix, values, paletteKind){
    ensureArray(values).forEach((_value, index) => {
      addDatasetColorSlot(slots, `${prefix}.${index}`, values, index, paletteKind);
    });
  }

  function addDatasetStyleSlots(slots, prefix, style, paletteKind){
    const source = ensureObject(style);
    DATASET_STYLE_COLOR_FIELDS.forEach(field => {
      addDatasetColorSlot(slots, `${prefix}.${field}`, source, field, paletteKind);
    });
  }

  function addDatasetStyleMap(slots, prefix, map, paletteKind){
    Object.keys(ensureObject(map)).sort().forEach(key => {
      addDatasetStyleSlots(slots, `${prefix}.${key}`, map[key], paletteKind);
    });
  }

  function collectDatasetColorSlots(type, payload, options){
    const slots = [];
    if(type === 'venn'){
      const style = ensureObject(payload?.style);
      ['colorA', 'colorB', 'colorC'].forEach(key => {
        addDatasetColorSlot(slots, `style.${key}`, style, key, 'categorical');
      });
      if(options?.includeScopes){
        ['barColor', 'setBarColor', 'dotColor'].forEach(key => {
          addDatasetColorSlot(slots, `style.upset.${key}`, style.upset, key);
        });
      }
      return slots;
    }

    const cfg = ensureObject(payload?.config);
    if(type === 'scatter'){
      addDatasetColorSlot(slots, 'config.fill', cfg, 'fill');
      addDatasetColorMap(slots, 'config.labelColors', cfg.labelColors);
      addDatasetStyleMap(slots, 'config.labelStyles', cfg.labelStyles);
    }else if(type === 'pca'){
      addDatasetColorSlot(slots, 'config.fill', cfg, 'fill');
      addDatasetColorMap(slots, 'config.labelColors', cfg.labelColors);
      addDatasetStyleMap(slots, 'config.labelPointStyles', cfg.labelPointStyles);
      addDatasetColorArray(slots, 'config.grouped.colors', cfg.grouped?.colors);
      const individualPointStyles = Object.fromEntries(
        Object.entries(ensureObject(cfg.pointStyleScopes?.points))
          .filter(([key]) => options?.includeScopes || String(key).startsWith('column:'))
      );
      addDatasetStyleMap(slots, 'config.pointStyleScopes.points', individualPointStyles);
      if(options?.includeScopes){
        addDatasetStyleSlots(slots, 'config.pointStyleScopes.global', cfg.pointStyleScopes?.global);
        addDatasetStyleMap(slots, 'config.pointStyleScopes.groups', cfg.pointStyleScopes?.groups);
      }
    }else if(type === 'line'){
      addDatasetColorMap(slots, 'config.labelColors', cfg.labelColors);
      addDatasetStyleMap(slots, 'config.seriesStyles', cfg.seriesStyles);
    }else if(type === 'box'){
      addDatasetColorSlot(slots, 'config.fill', cfg, 'fill');
      addDatasetColorArray(slots, 'config.colors', cfg.colors);
      addDatasetColorArray(slots, 'config.borderColors', cfg.borderColors);
      addDatasetStyleSlots(slots, 'config.shapeGlobalStyle', cfg.shapeGlobalStyle);
      addDatasetStyleMap(slots, 'config.shapeStyles', cfg.shapeStyles);
      addDatasetStyleSlots(slots, 'config.pointGlobalStyle', cfg.pointGlobalStyle);
      addDatasetStyleMap(slots, 'config.pointStyles', cfg.pointStyles);
      addDatasetStyleSlots(slots, 'config.summaryGlobalStyle', cfg.summaryGlobalStyle);
      addDatasetStyleMap(slots, 'config.summaryStyles', cfg.summaryStyles);
    }else if(type === 'hist'){
      addDatasetColorSlot(slots, 'config.fill', cfg, 'fill');
      addDatasetColorMap(slots, 'config.seriesColors', cfg.seriesColors);
      ensureArray(cfg.distributions?.options).forEach(entry => {
        const key = String(entry?.key || '').trim();
        if(key){
          addDatasetColorSlot(slots, `config.distributions.${key}`, entry, 'color', 'categorical');
        }
      });
    }else if(type === 'pie'){
      addDatasetColorMap(slots, 'config.colors', cfg.colors);
    }else if(type === 'roc' || type === 'survival'){
      addDatasetColorMap(slots, 'config.labelColors', cfg.labelColors);
    }else if(type === 'heatmap'){
      ['negative', 'zero', 'positive'].forEach(key => {
        addDatasetColorSlot(slots, `config.colors.${key}`, cfg.colors, key, 'diverging');
      });
    }
    return slots;
  }

  function rgbToLab(hex){
    const normalized = normalizeHexColor(hex);
    if(!normalized){
      return null;
    }
    const channel = offset => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    const linear = value => value <= 0.04045
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
    const r = linear(channel(1));
    const g = linear(channel(3));
    const b = linear(channel(5));
    const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
    const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
    const transform = value => value > 0.008856
      ? Math.cbrt(value)
      : (7.787 * value) + (16 / 116);
    const fx = transform(x);
    const fy = transform(y);
    const fz = transform(z);
    return {
      l: (116 * fy) - 16,
      a: 500 * (fx - fy),
      b: 200 * (fy - fz)
    };
  }

  function perceptualColorDistance(first, second){
    const a = rgbToLab(first);
    const b = rgbToLab(second);
    if(!a || !b){
      return Number.POSITIVE_INFINITY;
    }
    return Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b);
  }

  function assignDistinctNearestColors(sourceColors, targetColors){
    const sources = uniqueStrings(sourceColors.map(normalizeHexColor).filter(Boolean));
    const targets = uniqueStrings(targetColors.map(normalizeHexColor).filter(Boolean));
    const assignments = new Map();
    if(!sources.length || !targets.length){
      return assignments;
    }
    if(sources.length > targets.length){
      sources.forEach(source => {
        let best = targets[0];
        let bestDistance = perceptualColorDistance(source, best);
        targets.slice(1).forEach(target => {
          const distance = perceptualColorDistance(source, target);
          if(distance < bestDistance){
            best = target;
            bestDistance = distance;
          }
        });
        assignments.set(source, best);
      });
      return assignments;
    }

    let states = new Map([[0, { cost: 0, colors: [] }]]);
    sources.forEach(source => {
      const nextStates = new Map();
      states.forEach((stateValue, mask) => {
        targets.forEach((target, targetIndex) => {
          const bit = 1 << targetIndex;
          if(mask & bit){
            return;
          }
          const nextMask = mask | bit;
          const nextCost = stateValue.cost + perceptualColorDistance(source, target);
          const existing = nextStates.get(nextMask);
          if(!existing || nextCost < existing.cost){
            nextStates.set(nextMask, {
              cost: nextCost,
              colors: stateValue.colors.concat(target)
            });
          }
        });
      });
      states = nextStates;
    });
    let best = null;
    states.forEach(value => {
      if(!best || value.cost < best.cost){
        best = value;
      }
    });
    sources.forEach((source, index) => assignments.set(source, best.colors[index]));
    return assignments;
  }

  function getSchemePaletteForKind(type, scheme, paletteKind){
    if(paletteKind === 'diverging'){
      const diverging = ensureObject(scheme?.diverging);
      return uniqueStrings([diverging.negative, diverging.zero, diverging.positive]);
    }
    return resolveCategoricalPalette(type, scheme);
  }

  function collectCustomDatasetColorSlots(type, payload){
    const source = cloneThemePayload(payload, type);
    // Palette replacement migrates legacy Line series keys to physical group
    // slots. Match mode reads the source in that same key space so slot ids
    // agree with the baseline and the target payload.
    if(type === 'line' && !resolveXYPaletteTargets(type, source)){
      const migration = lineGroupMigration(source);
      if(migration.config){
        source.config = { ...source.config, ...migration.config };
      }
    }
    const sourceScheme = getScheme(getPayloadColorSchemeId(type, source));
    const baseline = applySchemeToPayload(type, source, sourceScheme, { forceColors: true });
    const baselineById = new Map(
      collectDatasetColorSlots(type, baseline).map(slot => [slot.id, slot])
    );
    const sourceSlots = collectDatasetColorSlots(type, source);
    const customColorsByKind = new Map();
    sourceSlots.forEach(slot => {
      const baselineSlot = baselineById.get(slot.id);
      if(!baselineSlot || baselineSlot.color !== slot.color){
        if(!customColorsByKind.has(slot.paletteKind)){
          customColorsByKind.set(slot.paletteKind, new Set());
        }
        customColorsByKind.get(slot.paletteKind).add(slot.color);
      }
    });
    return sourceSlots.filter(slot => customColorsByKind.get(slot.paletteKind)?.has(slot.color));
  }

  function applyMatchedDatasetColors(type, sourcePayload, targetPayload, scheme){
    const customSlots = collectCustomDatasetColorSlots(type, sourcePayload);
    if(!customSlots.length){
      return targetPayload;
    }
    const targetSlots = collectDatasetColorSlots(type, targetPayload);
    const targetById = new Map(targetSlots.map(slot => [slot.id, slot]));
    const assignmentsByKind = new Map();
    uniqueStrings(customSlots.map(slot => slot.paletteKind)).forEach(paletteKind => {
      const sourceColors = customSlots
        .filter(slot => slot.paletteKind === paletteKind)
        .map(slot => slot.color);
      assignmentsByKind.set(
        paletteKind,
        assignDistinctNearestColors(sourceColors, getSchemePaletteForKind(type, scheme, paletteKind))
      );
    });
    customSlots.forEach(slot => {
      const targetSlot = targetById.get(slot.id);
      const nextColor = assignmentsByKind.get(slot.paletteKind)?.get(slot.color);
      if(targetSlot && nextColor){
        targetSlot.setColor(nextColor);
      }
    });
    return targetPayload;
  }

  function getActiveTab(){
    const session = global.Main?.session;
    if(!session || typeof session.getActiveTab !== 'function') return null;
    return session.getActiveTab();
  }

  function normalizeColorSignatureLeaf(value){
    if(value === null || value === undefined) return null;
    if(typeof value === 'string'){
      return value.trim().toLowerCase();
    }
    if(typeof value === 'number'){
      return Number.isFinite(value) ? value : null;
    }
    if(typeof value === 'boolean'){
      return value;
    }
    return String(value).trim().toLowerCase();
  }

  function readProjectedMapKeys(value, reference){
    const source = ensureObject(value);
    const template = ensureObject(reference);
    const hasReference = reference !== null && reference !== undefined;
    const keys = hasReference ? Object.keys(template) : Object.keys(source);
    return uniqueStrings(keys).sort();
  }

  function extractColorArray(values, referenceValues){
    const source = ensureArray(values);
    const ref = Array.isArray(referenceValues) ? referenceValues : source;
    if(!ref.length && !source.length){
      return null;
    }
    return ref.map((_, index) => normalizeColorSignatureLeaf(source[index]));
  }

  function extractColorMap(values, referenceValues){
    const source = ensureObject(values);
    const keys = readProjectedMapKeys(source, referenceValues);
    if(!keys.length){
      return null;
    }
    const out = {};
    keys.forEach(key => {
      out[key] = normalizeColorSignatureLeaf(source[key]);
    });
    return out;
  }

  function extractStyleColorFields(style){
    const source = ensureObject(style);
    const out = {};
    ['fill', 'color', 'markerFill', 'lineColor', 'stroke', 'borderColor', 'markerStroke', 'lineStroke', 'textColor', 'labelColor', 'backgroundColor']
      .forEach(key => {
        if(Object.prototype.hasOwnProperty.call(source, key)){
          out[key] = normalizeColorSignatureLeaf(source[key]);
        }
      });
    return Object.keys(out).length ? out : null;
  }

  function extractStyleMapColorFields(styleMap, referenceMap){
    const source = ensureObject(styleMap);
    const keys = readProjectedMapKeys(source, referenceMap);
    if(!keys.length){
      return null;
    }
    const out = {};
    keys.forEach(key => {
      const extracted = extractStyleColorFields(source[key]);
      if(extracted){
        out[key] = extracted;
      }
    });
    return Object.keys(out).length ? out : null;
  }

  function hasOwnPropertyValue(source, key){
    return !!(source && typeof source === 'object' && Object.prototype.hasOwnProperty.call(source, key));
  }

  function projectColorScalar(source, key, reference){
    const sourceObj = ensureObject(source);
    const referenceObj = reference && typeof reference === 'object' ? reference : null;
    const shouldInclude = referenceObj ? hasOwnPropertyValue(referenceObj, key) : hasOwnPropertyValue(sourceObj, key);
    if(!shouldInclude){
      return null;
    }
    return normalizeColorSignatureLeaf(sourceObj[key]);
  }

  function extractAxisTokenState(config, referenceConfig){
    const cfg = ensureObject(config);
    const refCfg = referenceConfig && typeof referenceConfig === 'object' ? referenceConfig : null;
    const out = {};
    const axisReference = refCfg
      ? (refCfg.axis && typeof refCfg.axis === 'object' ? refCfg.axis : {})
      : null;
    const gridReference = refCfg
      ? (refCfg.gridStyle && typeof refCfg.gridStyle === 'object' ? refCfg.gridStyle : {})
      : null;
    const axisColor = projectColorScalar(cfg.axis, 'color', axisReference);
    if(axisColor !== null){
      out.axis = { color: axisColor };
    }
    const gridColor = projectColorScalar(cfg.gridStyle, 'color', gridReference);
    if(gridColor !== null){
      out.gridStyle = { color: gridColor };
    }
    const backgroundColor = projectColorScalar(cfg, 'backgroundColor', refCfg);
    if(backgroundColor !== null){
      out.backgroundColor = backgroundColor;
    }
    const textColor = projectColorScalar(cfg, 'textColor', refCfg);
    if(textColor !== null){
      out.textColor = textColor;
    }
    return out;
  }

  function assignIfPresent(target, key, value){
    if(value === null || value === undefined){
      return;
    }
    if(typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length){
      return;
    }
    target[key] = value;
  }

  function buildPayloadColorState(type, payload, referencePayload){
    if(type === 'venn'){
      const style = ensureObject(payload?.style);
      const referenceStyle = ensureObject(referencePayload?.style);
      const vennState = {
        colorA: normalizeColorSignatureLeaf(style.colorA),
        colorB: normalizeColorSignatureLeaf(style.colorB),
        colorC: normalizeColorSignatureLeaf(style.colorC),
        borderColor: normalizeColorSignatureLeaf(style.borderColor)
      };
      const upset = {};
      ['barColor', 'setBarColor', 'dotColor', 'inactiveDotColor', 'gridColor', 'axisColor'].forEach(key => {
        if(Object.prototype.hasOwnProperty.call(style.upset || {}, key) || Object.prototype.hasOwnProperty.call(referenceStyle.upset || {}, key)){
          upset[key] = normalizeColorSignatureLeaf(style.upset?.[key]);
        }
      });
      assignIfPresent(vennState, 'upset', Object.keys(upset).length ? upset : null);
      return vennState;
    }

    const cfg = ensureObject(payload?.config);
    const refCfg = ensureObject(referencePayload?.config);
    const out = extractAxisTokenState(cfg, refCfg);

    switch(type){
      case 'scatter':
        assignIfPresent(out, 'fill', projectColorScalar(cfg, 'fill', refCfg));
        assignIfPresent(out, 'border', projectColorScalar(cfg, 'border', refCfg));
        assignIfPresent(out, 'densityPalette', projectColorScalar(cfg, 'densityPalette', refCfg));
        assignIfPresent(out, 'labelColors', extractColorMap(cfg.labelColors, refCfg.labelColors));
        assignIfPresent(out, 'labelStyles', extractStyleMapColorFields(cfg.labelStyles, refCfg.labelStyles));
        // Regression paint has its own controls and is not dataset palette identity.
        break;
      case 'pca':
        assignIfPresent(out, 'fill', projectColorScalar(cfg, 'fill', refCfg));
        assignIfPresent(out, 'border', projectColorScalar(cfg, 'border', refCfg));
        assignIfPresent(out, 'labelColors', extractColorMap(cfg.labelColors, refCfg.labelColors));
        assignIfPresent(out, 'labelPointStyles', extractStyleMapColorFields(cfg.labelPointStyles, refCfg.labelPointStyles));
        if(cfg.pointStyleScopes?.points || refCfg.pointStyleScopes?.points){
          const scopedPoints = Object.fromEntries(
            Object.entries(ensureObject(cfg.pointStyleScopes?.points))
              .filter(([key]) => String(key).startsWith('column:'))
          );
          const referencePoints = Object.fromEntries(
            Object.entries(ensureObject(refCfg.pointStyleScopes?.points))
              .filter(([key]) => String(key).startsWith('column:'))
          );
          assignIfPresent(out, 'pointStyleScopes', {
            points: extractStyleMapColorFields(scopedPoints, referencePoints)
          });
        }
        if(cfg.grouped || refCfg.grouped){
          assignIfPresent(out, 'groupedColors', extractColorArray(cfg.grouped?.colors, refCfg.grouped?.colors));
        }
        break;
      case 'line':
        assignIfPresent(out, 'border', projectColorScalar(cfg, 'border', refCfg));
        assignIfPresent(out, 'labelColors', extractColorMap(cfg.labelColors, refCfg.labelColors));
        assignIfPresent(out, 'seriesStyles', extractStyleMapColorFields(cfg.seriesStyles, refCfg.seriesStyles));
        break;
      case 'box':
        assignIfPresent(out, 'fill', projectColorScalar(cfg, 'fill', refCfg));
        assignIfPresent(out, 'colors', extractColorArray(cfg.colors, refCfg.colors));
        assignIfPresent(out, 'borderColors', extractColorArray(cfg.borderColors, refCfg.borderColors));
        assignIfPresent(out, 'shapeGlobalStyle', extractStyleColorFields(cfg.shapeGlobalStyle));
        assignIfPresent(out, 'shapeStyles', extractStyleMapColorFields(cfg.shapeStyles, refCfg.shapeStyles));
        assignIfPresent(out, 'pointGlobalStyle', extractStyleColorFields(cfg.pointGlobalStyle));
        assignIfPresent(out, 'pointStyles', extractStyleMapColorFields(cfg.pointStyles, refCfg.pointStyles));
        assignIfPresent(out, 'summaryGlobalStyle', extractStyleColorFields(cfg.summaryGlobalStyle));
        assignIfPresent(out, 'summaryStyles', extractStyleMapColorFields(cfg.summaryStyles, refCfg.summaryStyles));
        break;
      case 'hist': {
        assignIfPresent(out, 'fill', projectColorScalar(cfg, 'fill', refCfg));
        assignIfPresent(out, 'border', projectColorScalar(cfg, 'border', refCfg));
        assignIfPresent(out, 'seriesColors', extractColorMap(cfg.seriesColors, refCfg.seriesColors));
        const sourceOptions = ensureArray(cfg.distributions?.options);
        const referenceOptions = ensureArray(refCfg.distributions?.options);
        const templateOptions = referenceOptions.length ? referenceOptions : sourceOptions;
        const distributionColors = {};
        templateOptions.forEach(entry => {
          const key = String(entry?.key || '').trim();
          if(!key) return;
          const match = sourceOptions.find(option => String(option?.key || '').trim() === key) || {};
          distributionColors[key] = normalizeColorSignatureLeaf(match.color);
        });
        assignIfPresent(out, 'distributions', Object.keys(distributionColors).length ? distributionColors : null);
        break;
      }
      case 'pie':
        assignIfPresent(out, 'borderColor', projectColorScalar(cfg, 'borderColor', refCfg));
        assignIfPresent(out, 'colors', extractColorMap(cfg.colors, refCfg.colors));
        break;
      case 'roc':
      case 'survival':
        assignIfPresent(out, 'labelColors', extractColorMap(cfg.labelColors, refCfg.labelColors));
        break;
      case 'heatmap':
        assignIfPresent(out, 'colors', {
          negative: normalizeColorSignatureLeaf(cfg.colors?.negative),
          zero: normalizeColorSignatureLeaf(cfg.colors?.zero),
          positive: normalizeColorSignatureLeaf(cfg.colors?.positive)
        });
        if(cfg.dendrogram || refCfg.dendrogram){
          assignIfPresent(out, 'dendrogram', { color: normalizeColorSignatureLeaf(cfg.dendrogram?.color) });
        }
        break;
      case 'surface':
        assignIfPresent(out, 'settings', {
          colorRamp: projectColorScalar(cfg.settings, 'colorRamp', refCfg.settings),
          axisColor: projectColorScalar(cfg.settings, 'axisColor', refCfg.settings),
          textColor: projectColorScalar(cfg.settings, 'textColor', refCfg.settings),
          backgroundColor: projectColorScalar(cfg.settings, 'backgroundColor', refCfg.settings)
        });
        assignIfPresent(out, 'textColor', projectColorScalar(cfg, 'textColor', refCfg));
        assignIfPresent(out, 'backgroundColor', projectColorScalar(cfg, 'backgroundColor', refCfg));
        break;
      default:
        break;
    }

    return out;
  }

  function buildPayloadColorSignature(type, payload, referencePayload){
    return JSON.stringify(buildPayloadColorState(type, payload, referencePayload) || {});
  }

  function createColorComparisonPayload(type, payload){
    if(!payload || typeof payload !== 'object'){
      return null;
    }
    const out = {
      type: payload.type || type,
      config: cloneValue(payload.config || {})
    };
    if(payload.style && typeof payload.style === 'object'){
      out.style = cloneValue(payload.style);
    }
    const data = Array.isArray(payload.data) ? payload.data : null;
    if(data){
      if(shouldScanMatrixColorKeys(data)){
        out.data = data;
      }else{
        out.data = Array.isArray(data[0]) ? [data[0].slice()] : [];
      }
    }
    return out;
  }

  function getComparisonPayload(type, options){
    const active = getActiveTab();
    if(!active || active.type !== type){
      return null;
    }
    const captureLive = options?.captureLive === true || options?.preferWorkspace === true;
    const workspace = captureLive
      ? global.Main?.components?.get?.(type)
      : null;
    const captureOptions = {
      tabId: active.id,
      type,
      reason: 'color-scheme-owner-payload'
    };
    // Palette checks need only an owner-checked color snapshot; full payload
    // capture can also serialize tables and data views.
    const livePayload = typeof workspace?.getColorSchemePayload === 'function'
      ? workspace.getColorSchemePayload(captureOptions)
      : (typeof workspace?.getPayload === 'function'
        ? workspace.getPayload(captureOptions)
        : null);
    return createColorComparisonPayload(type, livePayload || active.payload);
  }

  function payloadMatchesPreset(type, payload, schemeId){
    if(!payload) return true;
    const actualSchemeId = normalizePresetSchemeId(schemeId, type);
    const scheme = getScheme(actualSchemeId);
    const identity = schemeIdentity(actualSchemeId);
    const paletteScheme = getScheme(composeSchemeId(identity.paletteId, 'light'));
    const paletteSource = cloneThemePayload(payload, type);
    if(type === 'venn'){
      paletteSource.style = ensureObject(paletteSource.style);
      paletteSource.style.colorScheme = paletteScheme.id;
    }else{
      paletteSource.config = ensureObject(paletteSource.config);
      paletteSource.config.colorScheme = paletteScheme.id;
    }
    const paletteExpected = applySchemeToPayload(type, paletteSource, paletteScheme, { forceColors: true });
    const expected = identity.appearance === 'dark'
      ? applyAppearanceOnlyToPayload(type, paletteExpected, scheme)
      : paletteExpected;
    if(buildPayloadColorSignature(type, payload, payload) === buildPayloadColorSignature(type, expected, payload)){
      return true;
    }
    const normalized = cloneThemePayload(payload, type);
    const normalizedSlots = collectDatasetColorSlots(type, normalized);
    const expectedById = new Map(
      collectDatasetColorSlots(type, expected).map(slot => [slot.id, slot])
    );
    const paletteByKind = new Map();
    for(const slot of normalizedSlots){
      const expectedSlot = expectedById.get(slot.id);
      if(!expectedSlot || slot.color === expectedSlot.color){
        continue;
      }
      if(!paletteByKind.has(slot.paletteKind)){
        paletteByKind.set(
          slot.paletteKind,
          new Set(getSchemePaletteForKind(type, scheme, slot.paletteKind).map(normalizeHexColor).filter(Boolean))
        );
      }
      if(!paletteByKind.get(slot.paletteKind).has(slot.color)){
        return false;
      }
      slot.setColor(expectedSlot.color);
    }
    return buildPayloadColorSignature(type, normalized, normalized)
      === buildPayloadColorSignature(type, expected, normalized);
  }

  function resolveColorSchemeOwnerTab(tabId, type){
    const expectedId = String(tabId || '').trim();
    const active = getActiveTab();
    if(active && String(active.id || '') === expectedId && active.type === type){
      return active;
    }
    const resolved = Shared.workspaceTabs?.resolveTab?.(expectedId) || null;
    if(resolved && resolved.type === type){
      return resolved;
    }
    const tabs = global.Main?.session?.workspaceState?.tabs;
    return Array.isArray(tabs)
      ? (tabs.find(tab => String(tab?.id || '') === expectedId && tab?.type === type) || null)
      : null;
  }

  function getPayloadColorSchemeId(type, payload){
    return type === 'venn'
      ? normalizePresetSchemeId(payload?.style?.colorScheme, type)
      : (type === 'surface'
        ? normalizeSurfaceSchemeId(payload?.config?.colorScheme)
        : normalizePresetSchemeId(payload?.config?.colorScheme, type));
  }

  function commitAndProjectColorSchemePayload(type, tabId, payload, options){
    const opts = ensureObject(options);
    const main = global.Main || {};
    const session = main.session;
    const tab = resolveColorSchemeOwnerTab(tabId, type);
    if(!session || !tab || !payload){
      return false;
    }
    const nextPayload = cloneThemePayload(payload, type);
    const reason = opts.reason || `color-scheme-${type}`;
    if(typeof session.commitTabPayload === 'function'){
      if(session.commitTabPayload(tab, nextPayload, { reason, origin: 'user',installAcceptedOwner:opts.installAcceptedOwner }) === false) return false;
    }else if(typeof session.updateTabPayload === 'function'){
      session.updateTabPayload(tab, () => cloneThemePayload(nextPayload, type), { reason, origin: 'user' });
    }else if(typeof session.assignTabPayload === 'function'){
      session.assignTabPayload(tab, cloneThemePayload(nextPayload, type), { reason });
    }else{
      tab.payload = cloneThemePayload(nextPayload, type);
    }

    const active = getActiveTab();
    if(!active || String(active.id || '') !== String(tab.id || '')){
      return true;
    }
    const workspace = typeof main.components?.get === 'function' ? main.components.get(type) : null;
    if(!workspace){
      return false;
    }
    const projectionMeta = {
      reason,
      source: opts.source || 'color-scheme',
      colorSchemeOnly: true,
      styleOnly: true,
      skipDataLoad: true,
      skipPayloadSizing: true,
      viewOnly: true,
      tabId: tab.id,
      type
    };
    try{
      let projected = false;
      if(typeof workspace.applyColorSchemePayload === 'function'){
        projected = workspace.applyColorSchemePayload(cloneThemePayload(nextPayload, type), projectionMeta) !== false;
      }
      if(!projected && typeof workspace.loadFromPayload === 'function'){
        projected = workspace.loadFromPayload(cloneThemePayload(nextPayload, type), projectionMeta) !== false;
      }
      if(!projected){
        return false;
      }
    }catch(err){
      console.error('colorSchemes style-only projection error', { type, reason, err });
      return false;
    }

    if(typeof session.updateTabPayload !== 'function' && typeof session.markSessionDirty === 'function'){
      session.markSessionDirty(reason, { type, tabId: tab.id, origin: 'user' });
    }
    const appliedSchemeId = getPayloadColorSchemeId(type, nextPayload) || getDefaultSchemeIdForType(type);
    applyRenderedThemeForTab(type, appliedSchemeId, tab.id, `${reason}-immediate`);
    scheduleColorSchemeTimeout(type, tab.id, `${reason}-delayed-40`, () => {
      applyRenderedThemeForTab(type, appliedSchemeId, tab.id, `${reason}-delayed-40`);
    }, 40);
    scheduleColorSchemeTimeout(type, tab.id, `${reason}-delayed-180`, () => {
      if(!applyRenderedThemeForTab(type, appliedSchemeId, tab.id, `${reason}-delayed-180`)) return;
      // Capture the appearance only after the owning chart has been projected
      // and themed. An earlier preview may contain the pre-change paint.
      const config = global.Main?.components?.registry?.[type];
      if(config && global.Main?.previews?.updateTabPreviewFromWorkspace){
        global.Main.previews.updateTabPreviewFromWorkspace(tab, config, {
          reason: 'color-appearance-settled', forceCapture: true
        });
      }
    }, 180);
    syncActiveTabVisuals(reason);
    return true;
  }

  function applySchemeToActiveTab(type, schemeId, options){
    const opts = ensureObject(options);
    const scheme = getScheme(schemeId);
    if(scheme.group && ['heatmap', 'surface'].includes(type)) return false;
    const main = global.Main || {};
    const session = main.session;
    const components = main.components;
    if(!session || !components){
      debugLog('Debug: colorSchemes apply skipped', { reason: 'missing-main-modules', type });
      return false;
    }
    const tab = getActiveTab();
    if(!tab || tab.type !== type){
      debugLog('Debug: colorSchemes apply skipped', { reason: 'inactive-type-mismatch', type, activeType: tab?.type || null });
      return false;
    }

    const workspace = typeof components.get === 'function' ? components.get(type) : null;
    if(!workspace){
      debugLog('Debug: colorSchemes apply skipped', { reason: 'missing-workspace', type });
      return false;
    }

    const undoManager = Shared.undoManager || null;
    if(typeof session.persistActiveTabState === 'function'){
      session.persistActiveTabState(tab, {
        reason: `color-scheme-${type}-source`,
        origin: 'user',
        captureRenderCache: false,
        snapshotIntent: {
          captureLivePayload: true,
          allowSkipLivePayloadCapture: false,
          lifecycleSnapshot: false,
          reasonSkippable: false
        }
      });
    }
    let payloadBeforeScheme = tab.payload || null;
    if(!payloadBeforeScheme && typeof workspace.getPayload === 'function'){
      payloadBeforeScheme = workspace.getPayload({
        tabId: tab.id,
        type,
        reason: `color-scheme-${type}-source`
      });
    }
    if(!payloadBeforeScheme){
      payloadBeforeScheme = typeof workspace.createEmptyPayload === 'function'
        ? workspace.createEmptyPayload()
        : { type, config: {} };
    }
    const sourcePayload = cloneThemePayload(payloadBeforeScheme, type);
    const shouldRecordUndo = opts.recordUndo === true
      && typeof undoManager?.presentation?.record === 'function';
    const colorContext = typeof workspace.getColorSchemeContext === 'function'
      ? workspace.getColorSchemeContext({ tabId: tab.id, type, reason: `color-scheme-context-${type}` })
      : null;
    if(Array.isArray(colorContext?.labelKeys) && colorContext.labelKeys.length){
      const labelColors = ensureObject(sourcePayload.config?.labelColors);
      colorContext.labelKeys.forEach(label => {
        const key = String(label || '').trim();
        if(key && !Object.prototype.hasOwnProperty.call(labelColors, key)){
          labelColors[key] = '';
        }
      });
      sourcePayload.config.labelColors = labelColors;
    }

    let nextPayload = applySchemeToPayload(type, sourcePayload, scheme, {
      forceColors: !opts.appearanceOnly && opts.colorMode !== 'match',
      appearanceOnly: opts.appearanceOnly === true,
      resetQuantitative: opts.resetQuantitative === true
    });
    if(opts.colorMode === 'match'){
      nextPayload = applyMatchedDatasetColors(type, sourcePayload, nextPayload, scheme);
    }
    if(type === 'scatter') nextPayload.config.colorSchemeUserOverride = true;
    if(!commitAndProjectColorSchemePayload(type, tab.id, nextPayload, {
      reason: `color-scheme-${type}`,
      source: 'color-scheme'
    })){
      return false;
    }

    if(shouldRecordUndo){
      undoManager.presentation.record({
        tab,
        label: `color-scheme:${scheme.id}`,
        beforePayload:payloadBeforeScheme,afterPayload:nextPayload,
        undoReason:`undo-color-scheme-${type}`,redoReason:`redo-color-scheme-${type}`,
        apply: (payload,_layout,options) => commitAndProjectColorSchemePayload(type,tab.id,payload,
          {...options,source:'color-scheme-history'})
      });
    }

    debugLog('Debug: colorSchemes applied to active tab', { type, tabId: tab.id, scheme: scheme.id });
    return true;
  }

  function findSchemeFieldset(panel){
    if(!panel || typeof panel.querySelector !== 'function') return null;
    return panel.querySelector('[data-color-scheme-fieldset="1"]');
  }

  function findGraphSelectionFieldset(panel){
    if(!panel || !panel.children) return null;
    const children = Array.from(panel.children);
    for(let i = 0; i < children.length; i += 1){
      const fieldset = children[i];
      if(!fieldset || fieldset.tagName !== 'FIELDSET') continue;
      if(fieldset.dataset?.graphSelectionFieldset === '1'){
        return fieldset;
      }
      if(typeof fieldset.querySelector !== 'function'){
        continue;
      }
      if(fieldset.querySelector('select[id$="GraphType"],select[id$="PlotType"],select[id$="ChartType"]')){
        return fieldset;
      }
      if(fieldset.querySelector('#lineDisplayMode,#lineViewMode,#pcaMethod,#pcaViewMode,#heatmapView')){
        return fieldset;
      }
    }
    return null;
  }

  function readActiveSchemeForType(type){
    const active = getActiveTab();
    if(!active || active.type !== type || !active.payload) return getDefaultSchemeIdForType(type);
    if(type === 'venn'){
      return normalizePresetSchemeId(active.payload.style?.colorScheme, type);
    }
    if(type === 'surface'){
      return normalizeSurfaceSchemeId(active.payload.config?.colorScheme);
    }
    return normalizePresetSchemeId(active.payload.config?.colorScheme, type);
  }

  function resolveDisplayedSchemeStateForType(type, options){
    if(isQuantitative(type)){
      return { schemeId: readActiveSchemeForType(type), displayedSchemeId: quantitativeSelection(type, options), payload: null };
    }
    const payload = getComparisonPayload(type, options);
    const schemeId = payload
      ? getPayloadColorSchemeId(type, payload)
      : readActiveSchemeForType(type);
    if(!payload){
      return { schemeId, displayedSchemeId: schemeId, payload: null };
    }
    return {
      schemeId,
      displayedSchemeId: payloadMatchesPreset(type, payload, schemeId) ? schemeId : CUSTOM_SCHEME_ID,
      payload
    };
  }

  function resolveDisplayedSchemeIdForType(type, options){
    return resolveDisplayedSchemeStateForType(type, options).displayedSchemeId;
  }

  function getActiveSignature(){
    const tab = getActiveTab();
    if(!tab || !tab.type || tab.isWelcome) return null;
    // Tab-list mutations announce selection, not completion of owner hydration.
    // The canonical payload is authoritative until activate-complete publishes
    // the mounted owner. Never request a scientific payload from a cold editor.
    const schemeState = resolveDisplayedSchemeStateForType(tab.type);
    const schemeId = schemeState.schemeId || DEFAULT_SCHEME_ID;
    const displayedSchemeId = schemeState.displayedSchemeId || schemeId;
    return `${tab.id}::${tab.type}::${schemeId}::${displayedSchemeId}`;
  }

  function scheduleActiveVisualSync(reason, options){
    const previous = state.pendingVisualSync;
    if(previous){
      Shared.componentLifecycle?.clearComponentTimeout?.(getColorSchemeAsyncOwner(previous.type), previous.timer);
    }
    const tab = getActiveTab();
    state.pendingVisualSync = null;
    if(!tab?.id || !tab.type || tab.isWelcome) return;
    const pending = { type: tab.type, timer: null };
    pending.timer = scheduleColorSchemeTimeout(tab.type, tab.id, reason || 'color-scheme-active-visual-sync', () => {
      if(state.pendingVisualSync !== pending) return;
      state.pendingVisualSync = null;
      if(getActiveTab() === tab) syncActiveTabVisuals(reason, options);
    }, 60);
    if(pending.timer != null) state.pendingVisualSync = pending;
  }

  function isManualColorEditTarget(target){
    if(!(target instanceof global.Element)){
      return false;
    }
    if(target.closest('[data-color-scheme-fieldset="1"]')){
      return false;
    }
    if(String(target.getAttribute?.('type') || '').toLowerCase() === 'color'){
      return true;
    }
    const fragments = [
      target.id || '',
      target.getAttribute?.('name') || '',
      typeof target.className === 'string' ? target.className : '',
      target.getAttribute?.('aria-label') || '',
      target.getAttribute?.('data-field') || '',
      target.getAttribute?.('data-style-field') || '',
      target.getAttribute?.('data-color-target') || ''
    ];
    return /color|fill|stroke|border|palette|ramp|background|negative|positive|zero/i.test(fragments.join(' '));
  }

  function attachManualColorListeners(){
    const doc = global.document;
    if(!doc) return;
    const handlePotentialColorEdit = evt => {
      if(!isManualColorEditTarget(evt?.target)){
        return;
      }
      scheduleActiveVisualSync('manual-color-edit', { captureLive: true });
    };
    doc.addEventListener('input', handlePotentialColorEdit, true);
    doc.addEventListener('change', handlePotentialColorEdit, true);
  }

  function syncActiveTabVisuals(reason, options){
    const tab = getActiveTab();
    if(!tab || !tab.type || tab.isWelcome) return;
    const schemeState = resolveDisplayedSchemeStateForType(tab.type, options);
    const schemeId = schemeState.schemeId || DEFAULT_SCHEME_ID;
    const displayedSchemeId = schemeState.displayedSchemeId || schemeId;
    const scopedRoot = resolveTabScopedRoot(tab.type, tab, { allowPageFallback: !Shared.workspaceTabs });
    const controls = scopedRoot && typeof scopedRoot.querySelectorAll === 'function'
      ? Array.from(scopedRoot.querySelectorAll(`select[data-color-scheme-select="1"][data-component-type="${tab.type}"]`))
      : [];
    controls.forEach(control => {
      if(control.value !== displayedSchemeId){
        control.value = displayedSchemeId;
      }
      syncPickerElement(control, displayedSchemeId);
    });
    if(isQuantitative(tab.type)) namespace.syncQuantitativeFields(tab.type, global.document);
    applyRenderedThemeForTab(tab.type, schemeId, tab.id, reason || 'sync-active-visuals');
    debugLog('Debug: colorSchemes visuals synced', { reason, tabId: tab.id, type: tab.type, scheme: schemeId, displayedScheme: displayedSchemeId });
  }

  function startActiveTabObserver(){
    if(state.activeTabObserver || !global.MutationObserver){
      return;
    }
    const tabList = global.document?.getElementById?.('workspaceTabsList');
    if(!tabList){
      return;
    }
    const syncForActiveTabChange = () => {
      const signature = getActiveSignature();
      if(signature === state.lastActiveSignature){
        return;
      }
      state.lastActiveSignature = signature;
      if(!signature){
        return;
      }
      syncActiveTabVisuals('tab-change');
    };
    state.activeTabObserver = new global.MutationObserver(syncForActiveTabChange);
    state.activeTabObserver.observe(tabList, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-tab-id']
    });
    state.lastActiveSignature = getActiveSignature();
  }


  function attachLifecycleVisualSync(){
    if(state.lifecycleSyncAttached){
      return;
    }
    const shouldSyncAction = action => {
      const normalized = String(action || '').trim().toLowerCase();
      if(!normalized){
        return false;
      }
      return normalized === 'activate-complete'
        || normalized === 'runtime-render-cache-restored'
        || normalized === 'saved-render-cache-restored'
        || normalized === 'draw-executed';
    };
    const handleLifecycleEvent = evt => {
      const detail = evt?.detail || evt || null;
      if(!detail || !shouldSyncAction(detail.action)){
        return;
      }
      const active = getActiveTab();
      if(!active || !active.type || active.isWelcome){
        return;
      }
      if(detail.tabId && String(detail.tabId) !== String(active.id)){
        return;
      }
      if(detail.componentKey && String(detail.componentKey) !== String(active.type)){
        return;
      }
      if(detail.action === 'activate-complete'){
        syncActiveTabVisuals('lifecycle-activate-complete', { captureLive: true });
        return;
      }
      const expectedTabId = String(active.id);
      const expectedType = String(active.type);
      const runSync = phase => {
        const current = getActiveTab();
        if(!current || current.isWelcome){
          return;
        }
        if(String(current.id) !== expectedTabId || String(current.type || '') !== expectedType){
          return;
        }
        syncActiveTabVisuals(`lifecycle-${detail.action}-${phase}`, { captureLive: true });
      };
      scheduleActiveVisualSync(`lifecycle-${detail.action}-queued`, { captureLive: true });
      scheduleColorSchemeFrame(expectedType, expectedTabId, 'color-scheme-lifecycle-sync-raf', () => runSync('raf'));
      scheduleColorSchemeTimeout(expectedType, expectedTabId, 'color-scheme-lifecycle-sync-delay-90', () => runSync('delay-90'), 90);
      scheduleColorSchemeTimeout(expectedType, expectedTabId, 'color-scheme-lifecycle-sync-delay-220', () => runSync('delay-220'), 220);
    };
    if(Shared.componentLifecycle && typeof Shared.componentLifecycle.onLifecycleEvent === 'function'){
      Shared.componentLifecycle.onLifecycleEvent(handleLifecycleEvent);
      state.lifecycleSyncAttached = true;
      return;
    }
    global.addEventListener?.('graphitix:lifecycle-event', handleLifecycleEvent);
    state.lifecycleSyncAttached = true;
  }

  function renderControlForType(type, descriptor){
    const doc = global.document;
    const page = doc.getElementById(descriptor.pageId);
    if(!page) return;
    const panel = page.querySelector(descriptor.panelSelector);
    if(!panel) return;
    if(findSchemeFieldset(panel)) return;

    const fieldset = doc.createElement('fieldset');
    fieldset.className = 'config-panel__fieldset';
    fieldset.setAttribute('data-color-scheme-fieldset', '1');

    const legend = doc.createElement('legend');
    legend.textContent = 'Color scheme';
    fieldset.appendChild(legend);

    const row = doc.createElement('div');
    row.className = 'control config-panel__line color-scheme-picker__row';

    const label = doc.createElement('span');
    label.className = 'config-panel__label color-scheme-picker__title';
    label.textContent = 'Palette';

    const select = doc.createElement('select');
    select.id = `${type}ColorSchemeSelect`;
    select.dataset.colorSchemeSelect = '1';
    select.dataset.componentType = type;
    select.setAttribute('data-undo-ignore', '1');
    const quantitative = isQuantitative(type);
    const schemeIds = quantitative
      ? Shared.quantitativeRamp.listPresetRampIds().map(id => 'surface-' + id)
      : catalog.getTypeOptions(type);
    const persistedIds = quantitative
      ? schemeIds.concat(type === 'heatmap' ? catalog.list().filter(s => !s.group && !s.id.startsWith('surface-')).map(s => s.id) : [])
      : schemeIds.flatMap(base => catalog.list().map(scheme => scheme.id)
      .filter(id => schemeIdentity(id).paletteId === base));
    if(!quantitative){
      ['colorblind', 'colorblind-dark'].forEach(id => {
        if(!persistedIds.includes(id)) persistedIds.push(id);
      });
    }
    persistedIds.forEach(id => {
      const option = doc.createElement('option');
      option.value = id;
      option.textContent = catalog.getScheme(id).label;
      select.appendChild(option);
    });
    const customOption = doc.createElement('option');
    customOption.value = CUSTOM_SCHEME_ID;
    customOption.textContent = 'Custom';
    customOption.disabled = !quantitative;
    select.appendChild(customOption);

    const initialDisplayedSchemeId = resolveDisplayedSchemeIdForType(type);
    select.value = initialDisplayedSchemeId;
    select.classList.add('visually-hidden');
    select.setAttribute('aria-hidden', 'true');
    select.tabIndex = -1;

    const picker = doc.createElement('div');
    if(quantitative) picker.dataset.sessionIgnoreDirty = '1';
    picker.className = 'color-scheme-picker';

    const pickerButton = doc.createElement('button');
    pickerButton.type = 'button';
    pickerButton.className = 'color-scheme-picker__button';
    pickerButton.dataset.colorSchemeToggle = '1';
    pickerButton.dataset.componentType = type;
    pickerButton.setAttribute('aria-haspopup', 'listbox');
    pickerButton.setAttribute('aria-expanded', 'false');
    pickerButton.setAttribute('aria-label', `Palette: ${catalog.getScheme(initialDisplayedSchemeId)?.label || 'Color'}`);

    const pickerButtonLabel = doc.createElement('span');
    pickerButtonLabel.className = 'color-scheme-picker__label';

    const pickerButtonSwatches = doc.createElement('span');
    pickerButtonSwatches.className = 'color-scheme-picker__current-swatches';

    const pickerButtonCaret = doc.createElement('span');
    pickerButtonCaret.className = 'color-scheme-picker__caret';
    pickerButtonCaret.setAttribute('aria-hidden', 'true');

    pickerButton.appendChild(pickerButtonSwatches);
    pickerButton.appendChild(pickerButtonLabel);
    pickerButton.appendChild(pickerButtonCaret);

    const pickerMenu = doc.createElement('div');
    pickerMenu.id = `${select.id}Menu`;
    pickerMenu.className = 'color-scheme-picker__menu';
    pickerMenu.setAttribute('popover', 'manual');
    pickerMenu.setAttribute('role', 'listbox');
    pickerMenu.setAttribute('aria-label', 'Color schemes');
    pickerMenu.dataset.colorSchemeMenu = '1';
    pickerMenu.dataset.componentType = type;
    pickerMenu.hidden = true;
    pickerButton.setAttribute('aria-controls', pickerMenu.id);

    const menuSchemeIds = quantitative ? schemeIds : [...schemeIds, 'colorblind'];
    menuSchemeIds.forEach(id => {
      const label = id === 'colorblind' ? 'Colorblind-friendly (saved)' : catalog.getScheme(id).label;
      const option = createSchemeOption(doc, type, id, label);
      option.hidden = id === 'colorblind';
      pickerMenu.appendChild(option);
    });
    pickerMenu.appendChild(createSchemeOption(doc, type, CUSTOM_SCHEME_ID, 'Custom', !quantitative));

    picker.appendChild(pickerButton);
    picker.appendChild(pickerMenu);
    if(!quantitative) picker.appendChild(createPaletteChoice(doc));

    row.appendChild(label);
    row.appendChild(select);
    row.appendChild(picker);

    const appearanceSelect = doc.createElement('select');
    appearanceSelect.id = `${type}ColorAppearanceSelect`;
    appearanceSelect.dataset.colorAppearanceSelect = '1';
    appearanceSelect.dataset.componentType = type;
    appearanceSelect.className = 'color-scheme-picker__appearance';
    appearanceSelect.setAttribute('aria-label', 'Color appearance');
    appearanceSelect.setAttribute('data-undo-ignore', '1');
    ['light', 'dark'].forEach(value => {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = value === 'light' ? 'Light' : 'Dark';
      appearanceSelect.appendChild(option);
    });
    appearanceSelect.value = schemeIdentity(readActiveSchemeForType(type)).appearance;
    row.appendChild(appearanceSelect);
    fieldset.appendChild(row);
    if(quantitative){
      const edit = doc.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit colors and scale';
      edit.className = 'color-scheme-picker__edit';
      edit.dataset.componentType = type;
      edit.dataset.sessionIgnoreDirty = '1';
      fieldset.appendChild(edit);
    }
    syncPickerElement(select, initialDisplayedSchemeId);

    if(type === 'box'){
      const modeRow = doc.createElement('div');
      modeRow.className = 'control config-panel__line';

      const modeLabel = doc.createElement('span');
      modeLabel.className = 'config-panel__label';
      modeLabel.textContent = 'Colors';
      modeRow.appendChild(modeLabel);

      const modeWrap = doc.createElement('span');
      modeWrap.className = 'box-colors__mode';

      const unifiedLabel = doc.createElement('label');
      const unifiedInput = doc.createElement('input');
      unifiedInput.type = 'radio';
      unifiedInput.name = 'boxColorMode';
      unifiedInput.id = 'boxColorUnified';
      unifiedInput.value = 'unified';
      unifiedInput.checked = true;
      unifiedLabel.appendChild(unifiedInput);
      unifiedLabel.appendChild(doc.createTextNode(' Unified'));

      const individualLabel = doc.createElement('label');
      const individualInput = doc.createElement('input');
      individualInput.type = 'radio';
      individualInput.name = 'boxColorMode';
      individualInput.id = 'boxColorIndividual';
      individualInput.value = 'individual';
      individualLabel.appendChild(individualInput);
      individualLabel.appendChild(doc.createTextNode(' Individual'));

      modeWrap.appendChild(unifiedLabel);
      modeWrap.appendChild(individualLabel);
      modeRow.appendChild(modeWrap);
      fieldset.appendChild(modeRow);
    }
    if(type === 'scatter'){
      const colorModeRow = panel.querySelector('#scatterColorModeRow');
      const colorModeLine = colorModeRow
        ? (colorModeRow.closest('.config-panel__line') || colorModeRow.parentElement)
        : null;
      if(colorModeLine && colorModeLine.parentNode !== fieldset){
        fieldset.appendChild(colorModeLine);
        debugLog('Debug: colorSchemes attached scatter color mode row', { type });
      }
    }

    const graphFieldset = findGraphSelectionFieldset(panel);
    if(graphFieldset && graphFieldset.parentNode === panel){
      let insertionAnchor = graphFieldset;
      if(type === 'heatmap'){
        const clusteringFieldset = panel.querySelector('.heatmap-clustering-panel');
        if(clusteringFieldset && clusteringFieldset.parentNode === panel){
          insertionAnchor = clusteringFieldset;
        }
      }else if(type === 'roc'){
        const classificationFieldset = panel.querySelector('[data-roc-classification-fieldset="1"]');
        if(classificationFieldset && classificationFieldset.parentNode === panel){
          insertionAnchor = classificationFieldset;
        }
      }
      if(insertionAnchor.nextSibling){
        panel.insertBefore(fieldset, insertionAnchor.nextSibling);
      }else{
        panel.appendChild(fieldset);
      }
      debugLog('Debug: colorSchemes inserted after graph selector', { type });
    }else{
      panel.insertBefore(fieldset, panel.firstChild || null);
      debugLog('Debug: colorSchemes inserted at panel start', { type });
    }

    if(Shared.formControls && typeof Shared.formControls.autoSizeSelect === 'function'){
      Shared.formControls.autoSizeSelect(select);
    }

    debugLog('Debug: colorSchemes control mounted', { type, pageId: descriptor.pageId });
  }

  namespace.getSchemes = function getSchemes(){
    return Object.fromEntries(catalog.list().map(scheme => [scheme.id, cloneValue(scheme)]));
  };

  namespace.getDefaultSchemeId = function getDefaultSchemeId(type){
    return getDefaultSchemeIdForType(type);
  };

  namespace.getSelectedSchemeId = function getSelectedSchemeId(type){
    return readActiveSchemeForType(type) || getDefaultSchemeIdForType(type);
  };

  namespace.isDarkScheme = isDarkScheme;
  namespace.getSchemeIdentity = schemeIdentity;
  namespace.applyAppearanceToPayload = function applyAppearanceToPayload(type, payload, appearance){
    const id = composeSchemeId(getPayloadColorSchemeId(type, payload), appearance);
    return applySchemeToPayload(type, payload, getScheme(id), { appearanceOnly: true });
  };

  namespace.resolveDisplayedSchemeIdForType = function resolveDisplayedSchemeIdForTypeExport(type, options){
    return resolveDisplayedSchemeIdForType(type, options);
  };

  namespace.resolveCategoricalPaletteForType = function resolveCategoricalPaletteForTypeExport(type, options){
    return resolveCategoricalPaletteForType(type, options);
  };

  namespace.resolveThemeState = function resolveThemeState(type, payload){
    const safeType = String(type || '').trim();
    const source = payload && typeof payload === 'object' ? payload : null;
    const rawScheme = safeType === 'venn'
      ? source?.style?.colorScheme
      : source?.config?.colorScheme;
    const fallbackScheme = source ? getDefaultSchemeIdForType(safeType) : readActiveSchemeForType(safeType);
    const schemeId = safeType === 'surface'
      ? normalizeSurfaceSchemeId(rawScheme || fallbackScheme)
      : normalizePresetSchemeId(rawScheme || fallbackScheme, safeType);
    const scheme = getScheme(schemeId);
    const tokens = ensureObject(scheme?.tokens);
    return {
      type: safeType || null,
      schemeId,
      isDark: isDarkScheme(schemeId),
      textColor: String(tokens.textColor || '#000000'),
      background: String(tokens.background || '#ffffff'),
      axisColor: String(tokens.axisColor || '#000000'),
      gridColor: String(tokens.gridColor || '#dddddd'),
      borderColor: String(tokens.borderColor || '#000000')
    };
  };

  namespace.applyToSvg = function applyToSvg(type, svg, options){
    const safeType = String(type || '').trim();
    if(!safeType || !TYPE_TO_PAGE[safeType] || !svg){
      return false;
    }
    const opts = ensureObject(options);
    const requestedScheme = opts.schemeId || opts.colorScheme || readActiveSchemeForType(safeType) || getDefaultSchemeIdForType(safeType);
    const schemeId = safeType === 'surface'
      ? normalizeSurfaceSchemeId(requestedScheme)
      : normalizePresetSchemeId(requestedScheme, safeType);
    applySvgVisualTheme(svg, getScheme(schemeId), safeType);
    return true;
  };

  namespace.applyToActiveTab = function applyToActiveTab(type, schemeId, options){
    return applySchemeToActiveTab(type, schemeId, options);
  };

  namespace.refreshActiveTabVisuals = function refreshActiveTabVisuals(reason, options){
    syncActiveTabVisuals(reason || 'color-scheme-external-state-change', options);
  };

  // Apply a scheme to an arbitrary payload without mutating global defaults.
  // This is used by higher-level features (e.g. publication styles) that want
  // to recolor the current graph while keeping new-tab defaults immutable.
  namespace.applyToPayload = function applyToPayload(type, payload, schemeId, options = {}){
    const scheme = getScheme(schemeId);
    // Owner transactions can retain their admitted source and view snapshots.
    // The theme compiler clones presentation fields, not source matrices.
    const src = (options.preserveSource === true ? cloneThemePayload(payload, type) : cloneValue(payload))
      || { type, config: {} };
    const srcType = type || src.type || null;
    if(!srcType){
      debugLog('Debug: colorSchemes.applyToPayload skipped', { reason: 'missing-type' });
      return src;
    }
    try{
      return applySchemeToPayload(srcType, src, scheme, options);
    }catch(err){
      console.error('colorSchemes.applyToPayload error', { type: srcType, scheme: scheme?.id || null, err });
      return src;
    }
  };

  namespace.applyDefaultToPayload = function applyDefaultToPayload(type, payload){
    const src = cloneValue(payload) || { type, config: {} };
    const srcType = type || src.type || null;
    if(!srcType){
      debugLog('Debug: colorSchemes.applyDefaultToPayload skipped', { reason: 'missing-type' });
      return src;
    }
    const scheme = getScheme(getDefaultSchemeIdForType(srcType));
    try{
      return applySchemeToPayload(srcType, src, scheme, { forceColors: true });
    }catch(err){
      console.error('colorSchemes.applyDefaultToPayload error', { type: srcType, scheme: scheme?.id || null, err });
      return src;
    }
  };

  namespace.init = function init(){
    if(state.initialized){
      debugLog('Debug: colorSchemes.init skipped - already initialized');
      return namespace;
    }
    try{
      if(Shared.themeAdapters && typeof Shared.themeAdapters.installDefaultAdapters === 'function'){
        Shared.themeAdapters.installDefaultAdapters();
      }
    }catch(err){
      console.error('colorSchemes theme module init error', err);
    }
    Object.keys(TYPE_TO_PAGE).forEach(type => {
      renderControlForType(type, TYPE_TO_PAGE[type]);
    });
    attachColorSchemeControlListeners();
    attachManualColorListeners();
    attachLifecycleVisualSync();
    startActiveTabObserver();
    syncActiveTabVisuals('init');
    state.initialized = true;
    debugLog('Debug: colorSchemes.init complete', {
      types: Object.keys(TYPE_TO_PAGE),
      defaultScheme: DEFAULT_SCHEME_ID
    });
    return namespace;
  };
})(window);
