(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(!Shared.editableCombobox && typeof require === 'function'){
    try{ require('./editableCombobox.js'); }catch(err){}
  }
  if(!Shared.styleUndo && typeof require === 'function'){
    try{ require('./styleUndo.js'); }catch(err){}
  }
  if(!Shared.textBlock && typeof require === 'function'){
    try{ require('./textBlock.js'); }catch(err){}
  }
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const DEFAULT_FONTS = [
    'Inter',
    'Segoe UI',
    'Segoe UI Variable',
    'Segoe UI Emoji',
    'Segoe UI Symbol',
    'Arial',
    'Helvetica',
    'Times New Roman',
    'Georgia',
    'Cambria',
    'Garamond',
    'Palatino',
    'Courier New',
    'Fira Sans',
    'IBM Plex Sans',
    'Verdana',
    'Tahoma',
    'Trebuchet MS',
    'Franklin Gothic Medium',
    'Franklin Gothic',
    'Gill Sans',
    'Gill Sans MT',
    'Calibri',
    'Candara',
    'Corbel',
    'Optima',
    'Avenir',
    'Avenir Next',
    'Avenir Next Condensed',
    'SF Pro Text',
    'SF Pro Display',
    'San Francisco',
    'Helvetica Neue',
    'Charter',
    'Chicago',
    'Roboto',
    'Noto Sans',
    'Noto Serif',
    'Noto Sans Display',
    'Noto Serif Display',
    'Noto Sans JP',
    'Noto Sans KR',
    'Noto Sans SC',
    'Noto Sans TC',
    'Noto Sans Arabic',
    'Noto Sans Hebrew',
    'Noto Sans Devanagari',
    'Noto Sans Thai',
    'Noto Sans Tamil',
    'Noto Sans Bengali',
    'Noto Sans Armenian',
    'Noto Sans Georgian',
    'Noto Sans Ethiopic',
    'Noto Sans Symbols',
    'Noto Emoji',
    'Open Sans',
    'Lato',
    'Montserrat',
    'Source Sans Pro',
    'Source Serif Pro',
    'Source Code Pro',
    'PT Sans',
    'PT Serif',
    'PT Sans Caption',
    'PT Mono',
    'Fira Code',
    'Fira Mono',
    'JetBrains Mono',
    'Inconsolata',
    'Menlo',
    'Consolas',
    'Lucida Grande',
    'Lucida Sans',
    'Lucida Sans Unicode',
    'Lucida Console',
    'Monaco',
    'Ubuntu',
    'Ubuntu Mono',
    'Droid Sans',
    'Droid Serif',
    'Droid Sans Mono',
    'Century Gothic',
    'Century Schoolbook',
    'Book Antiqua',
    'Goudy Old Style',
    'Baskerville',
    'Hoefler Text',
    'Palatino Linotype',
    'Didot',
    'Bodoni MT',
    'Rockwell',
    'Avenir Book',
    'Poppins',
    'Mulish',
    'Work Sans',
    'Raleway',
    'IBM Plex Serif',
    'IBM Plex Mono',
    'IBM Plex Sans Condensed',
    'Space Grotesk',
    'Space Mono',
    'Manrope',
    'Assistant',
    'Asap',
    'Barlow',
    'Barlow Condensed',
    'Barlow Semi Condensed',
    'Cabin',
    'Cairo',
    'Catamaran',
    'Chivo',
    'Exo 2',
    'Hind',
    'Karla',
    'Libre Franklin',
    'Merriweather',
    'Merriweather Sans',
    'Playfair Display',
    'Poppins SemiBold',
    'Quicksand',
    'Rubik',
    'Spectral',
    'Titillium Web',
    'Varela Round',
    'Symbol'
  ];
  const CORE_FONTS = [
    'Arial',
    'Helvetica',
    'Times New Roman',
    'Georgia',
    'Cambria',
    'Verdana',
    'Tahoma',
    'Trebuchet MS',
    'Courier New',
    'Consolas',
    'Segoe UI',
    'Segoe UI Emoji',
    'Segoe UI Symbol',
    'Lucida Sans',
    'Lucida Sans Unicode',
    'Lucida Grande',
    'Palatino',
    'Palatino Linotype',
    'Gill Sans',
    'Calibri',
    'Optima',
    'Menlo',
    'Monaco',
    'Ubuntu',
    'Ubuntu Mono',
    'DejaVu Sans',
    'DejaVu Serif',
    'DejaVu Sans Mono',
    'Symbol'
  ];
  const SHARED_FONTS = [
    'Arial',
    'Helvetica',
    'Times New Roman',
    'Georgia',
    'Verdana',
    'Tahoma',
    'Trebuchet MS',
    'Courier New',
    'Symbol'
  ];
  const WINDOWS_FONTS = [
    'Segoe UI',
    'Segoe UI Emoji',
    'Segoe UI Symbol',
    'Calibri',
    'Cambria',
    'Candara',
    'Corbel',
    'Consolas',
    'Franklin Gothic Medium',
    'Gill Sans',
    'Gill Sans MT',
    'Book Antiqua',
    'Century Gothic',
    'Rockwell',
    'Palatino Linotype',
    'Lucida Sans',
    'Lucida Sans Unicode',
    'Lucida Console'
  ];
  const MAC_FONTS = [
    'San Francisco',
    'SF Pro Text',
    'SF Pro Display',
    'Helvetica Neue',
    'Avenir',
    'Avenir Next',
    'Avenir Next Condensed',
    'Optima',
    'Gill Sans',
    'Lucida Grande',
    'Menlo',
    'Monaco',
    'Charter',
    'Hoefler Text',
    'Didot',
    'Baskerville'
  ];
  const LINUX_FONTS = [
    'Ubuntu',
    'Ubuntu Mono',
    'DejaVu Sans',
    'DejaVu Serif',
    'DejaVu Sans Mono',
    'Droid Sans',
    'Droid Serif',
    'Droid Sans Mono',
    'Noto Sans',
    'Noto Serif',
    'Noto Sans Symbols',
    'Noto Emoji'
  ];

  const PRESET_FONT_SIZES = [
    5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72
  ];

  const FONT_SCOPE_SELECTION = 'selection';
  const FONT_SCOPE_LABELS = 'labels';
  const FONT_SCOPE_LEGEND = 'legend';
  const FONT_SCOPE_SCALE = 'scale';
  const FONT_SCOPE_COLLECTION = 'collection';
  const FONT_SCOPE_GRAPH = 'graph';
  const GRAPH_SCOPE_TOKEN = '__graph__';
  const LABELS_SCOPE_TOKEN = '__labels__';
  const LEGEND_SCOPE_TOKEN = '__legend__';
  const SCALE_SCOPE_TOKEN = '__scale__';
  const COLLECTION_SCOPE_TOKEN_PREFIX = '__collection__:';
  const LEGEND_FRAME_TOKEN = '__legendFrame__';
  const LEGEND_FRAME_DEFAULTS = Object.freeze({
    legendBorderWidth: 0,
    legendBorderColor: '#1f2937',
    legendBorderPattern: 'solid',
    legendBorderTransparency: 0
  });
  const LEGEND_FRAME_STYLE_KEYS = Object.freeze([
    'legendBorderWidth',
    'legendBorderColor',
    'legendBorderPattern',
    'legendBorderTransparency'
  ]);
  const LEGEND_FRAME_PADDING_MIN = 4;
  const LEGEND_FRAME_PADDING_SCALE = 0.35;
  const TAB_SCOPE_TOKEN_PREFIX = '@tab:';
  const FONT_CONTROLS_STATE_KEY = 'fontControls';
  const FONT_CONTROLS_DEFAULT_SCOPE = '__global__';
  const fontControlsGlobalFallbackState = { scopeModes: Object.create(null), styles: Object.create(null) };
  const fontControlsStateFallbackByTab = new Map();

  const svgRegistry = new WeakSet();
  const svgScopeMap = new WeakMap();
  const supportsWeakRef = typeof global.WeakRef === 'function';
  const deferredTextNodes = typeof global.WeakSet === 'function' ? new global.WeakSet() : new Set();
  // DOM-only registries. Persistent/tab-specific font state is stored in workspaceTabs shared control state.
  const nodeGroupStore = new Map();
  const nodeRegistrationScopes = new WeakMap();
  const legendFrameGroupStore = new Map();
  const legendFrameGroupStoreKeyMap = typeof global.WeakMap === 'function' ? new global.WeakMap() : new Map();
  const toolbarHostMap = new Map();
  const undoManager = Shared.undoManager || null;
  let activeHost = null;

  let panelEl = null;
  let fontComboWrapper = null;
  let fontInput = null;
  let fontDatalist = null;
  let fontMenuToggle = null;
  let fontMenuPopup = null;
  let fontMenuEmptyState = null;
  let fontMenuVisible = false;
  let fontMenuCloseHandler = null;
  let sizeComboWrapper = null;
  let sizeMenuToggle = null;
  let sizeMenuPopup = null;
  let sizeMenuVisible = false;
  let sizeMenuCloseHandler = null;
  let comboMenuViewportHandler = null;
  let comboMenuViewportRaf = null;
  let formatButtonsRow = null;
  let comboMeasureEl = null;
  let widthSyncPending = false;
  let lastKnownFormatWidth = 0;
  let lastKnownComboWidth = 0;
  let colorInput = null;
  let colorControlEl = null;
  let legendBorderFieldEl = null;
  let legendBorderChipEl = null;
  let legendBorderChipPreviewEl = null;
  let legendBorderChipValueEl = null;
  let legendBorderColorInput = null;
  let legendBorderWidthInput = null;
  let legendBorderPatternFieldEl = null;
  let legendBorderPatternSelect = null;
  let legendBorderTransparencyFieldEl = null;
  let legendBorderTransparencyInput = null;
  let legendBorderTransparencyValueEl = null;
  let legendBorderPickerCleanup = null;
  let legendBorderWidthInteraction = null;
  let legendBorderColorInteraction = null;
  let legendBorderTransparencyInteraction = null;
  let legendBorderDragState = null;
  let legendBorderDragCleanup = null;
  let suppressLegendBorderChipClick = false;
  let currentLegendFrameGroup = null;
  let boldToggle = null;
  let italicToggle = null;
  let underlineToggle = null;
  let subscriptToggle = null;
  let superscriptToggle = null;
  let alignmentButtons = Object.create(null);
  let alignmentHelpEl = null;
  let alignmentFieldEl = null;
  let sizeInput = null;
  let previewTextEl = null;
  let targetLabelEl = null;
  let scopeFieldEl = null;
  let scopeSelectEl = null;
  let scopeLabelsOptionEl = null;
  let scopeLegendOptionEl = null;
  let scopeScaleOptionEl = null;
  let scopeCollectionOptionEl = null;
  let footerEl = null;
  let currentTarget = null;
  let currentScope = null;
  let currentKey = null;
  let savedContentSelection = null;
  let contentSelectionTrackingDoc = null;
  let contentSelectionTrackingHandler = null;
  let activeScopeMode = FONT_SCOPE_SELECTION;
  let placementMonitoringAttached = false;
  let hideAllSuppressedUntil = 0;
  let hideAllSuppressedReason = null;
  let openerClickEventRef = null;
  let openerClickEventStamp = null;

  let appendFontOption = null;
  let hydrateLocalFonts = null;
  let localFontsHydrating = false;
  let fontAvailabilityCache = null;
  let fontMeasureProbe = null;
  let fontBaselineWidths = null;
  let fontMeasureCanvas = null;
  let fontMeasureCtx = null;
  const isFirefox = (() => {
    if(typeof navigator === 'undefined'){ return false; }
    const ua = navigator.userAgent || '';
    if(/firefox|gecko/i.test(ua)){ return true; }
    const brands = navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)
      ? navigator.userAgentData.brands
      : [];
    return brands.some(entry => /firefox/i.test(entry.brand || ''));
  })();
  const isWindows = typeof navigator !== 'undefined' && /windows|win32|win64/i.test(navigator.userAgent || '');
  const isMac = typeof navigator !== 'undefined' && /macintosh|mac os x|mac_powerpc|darwin/i.test(navigator.userAgent || '');
  const isLinux = typeof navigator !== 'undefined' && /linux|x11|ubuntu|debian|fedora|redhat|suse|arch/i.test(navigator.userAgent || '');
  const sharedFontSet = new Set(SHARED_FONTS.map(f => f.toLowerCase()));
  const windowsFontSet = new Set(WINDOWS_FONTS.map(f => f.toLowerCase()));
  const macFontSet = new Set(MAC_FONTS.map(f => f.toLowerCase()));
  const linuxFontSet = new Set(LINUX_FONTS.map(f => f.toLowerCase()));
  const fontSuggestionList = [];
  const fontSuggestionSet = new Set();

  function isLikelyFontForPlatform(name){
    if(!name){ return false; }
    const key = String(name).trim().toLowerCase();
    if(!key){ return false; }
    if(!(isWindows || isMac || isLinux)){
      return true; // Unknown platform: keep full list.
    }
    if(sharedFontSet.has(key)){ return true; }
    if(isWindows && windowsFontSet.has(key)){ return true; }
    if(isMac && macFontSet.has(key)){ return true; }
    if(isLinux && linuxFontSet.has(key)){ return true; }
    return false;
  }

  function ensureFontProbe(doc){
    if(fontMeasureProbe && fontMeasureProbe.ownerDocument === doc){ return fontMeasureProbe; }
    const probe = doc.createElement('span');
    probe.textContent = 'abcdefghijklmnopqrstuvwxyz0123456789';
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.fontSize = '32px';
    probe.style.left = '-9999px';
    probe.style.top = '-9999px';
    if(doc.body){ doc.body.appendChild(probe); }
    fontMeasureProbe = probe;
    fontBaselineWidths = null;
    return probe;
  }

  function registerFontSuggestion(name){
    if(!name){ return; }
    const key = String(name).trim().toLowerCase();
    if(!key || fontSuggestionSet.has(key)){ return; }
    fontSuggestionSet.add(key);
    fontSuggestionList.push(name);
  }

  function suggestFontCompletion(prefix){
    const normalized = String(prefix || '').trim().toLowerCase();
    if(!normalized){ return null; }
    for(let i = 0; i < fontSuggestionList.length; i += 1){
      const candidate = fontSuggestionList[i];
      if(candidate && candidate.toLowerCase().startsWith(normalized)){
        return candidate;
      }
    }
    return null;
  }

  function applyInlineFontAutocomplete(rawValue, meta){
    if(!fontInput){ return; }
    const reason = (meta && meta.reason) || '';
    if(typeof reason === 'string' && /delete|backspace/i.test(reason)){
      return; // do not re-suggest while user is deleting
    }
    const selectionStart = fontInput.selectionStart;
    const selectionEnd = fontInput.selectionEnd;
    // Only autocomplete when caret is at end and there is no selection.
    if(selectionStart !== selectionEnd || selectionEnd !== fontInput.value.length){ return; }
    const query = (rawValue || '').trim();
    if(!query){ return; }
    const suggestion = suggestFontCompletion(query);
    if(suggestion && suggestion.toLowerCase() !== query.toLowerCase() && suggestion.length > query.length){
      fontInput.value = suggestion;
      try {
        fontInput.setSelectionRange(query.length, suggestion.length);
      } catch(rangeErr){
        logDebug('autocomplete selection failed', { error: rangeErr?.message || String(rangeErr), meta });
      }
    }
  }

  function measureFontWidth(family, doc){
    const referenceDoc = doc || global.document;
    if(!referenceDoc){ return 0; }
    const probe = ensureFontProbe(referenceDoc);
    probe.style.fontFamily = family;
    const rect = probe.getBoundingClientRect();
    return rect.width || 0;
  }

  function measureFontWidthCanvas(family){
    if(!fontMeasureCanvas){
      fontMeasureCanvas = global.document ? global.document.createElement('canvas') : null;
    }
    if(!fontMeasureCanvas){ return 0; }
    if(!fontMeasureCtx){
      fontMeasureCtx = fontMeasureCanvas.getContext('2d');
    }
    if(!fontMeasureCtx){ return 0; }
    fontMeasureCtx.font = `32px ${family}`;
    return fontMeasureCtx.measureText('abcdefghijklmnopqrstuvwxyz0123456789').width || 0;
  }

  function isFontAvailable(name){
    if(!name){ return false; }
    const key = String(name).toLowerCase();
    if(!fontAvailabilityCache){ fontAvailabilityCache = new Map(); }
    if(fontAvailabilityCache.has(key)){ return fontAvailabilityCache.get(key); }
    const doc = global.document;
    if(!doc){
      fontAvailabilityCache.set(key, true);
      return true;
    }
    if(doc.fonts && typeof doc.fonts.check === 'function'){
      const available = doc.fonts.check(`12px "${name}"`) || doc.fonts.check(`12px ${name}`);
      fontAvailabilityCache.set(key, available);
      return available;
    }
    const probe = ensureFontProbe(doc);
    if(!fontBaselineWidths){
      fontBaselineWidths = {
        serif: measureFontWidth('serif', doc),
        sans: measureFontWidth('sans-serif', doc),
        mono: measureFontWidth('monospace', doc)
      };
    }
    const testFamilies = [`"${name}", serif`, `"${name}", sans-serif`, `"${name}", monospace`];
    const testStrings = ['mmmmmmmmmm', 'iiiiiiiiii', 'abcdefghijklmnopqrstuvwxyz', '0123456789'];
    let available = false;
    testStrings.some(str => {
      const widths = testFamilies.map(fam => {
        probe.style.fontFamily = fam;
        probe.textContent = str;
        const rect = probe.getBoundingClientRect();
        const spanWidth = rect.width || 0;
        const canvasWidth = measureFontWidthCanvas(fam) || spanWidth;
        return Math.max(spanWidth, canvasWidth);
      });
      const baseline = [
        fontBaselineWidths.serif || 0,
        fontBaselineWidths.sans || 0,
        fontBaselineWidths.mono || 0
      ];
      const diffs = widths.map((w, idx) => Math.abs(w - baseline[idx]));
      // Require noticeable difference from all baselines to treat as installed.
      const allFar = diffs.every(delta => delta > 2);
      if(allFar){
        available = true;
        return true;
      }
      return false;
    });
    fontAvailabilityCache.set(key, available);
    return available;
  }

  function safeIsFontAvailable(name, options){
    try {
      return isFontAvailable(name);
    } catch(err){
      console.warn('fontControls availability check failed', { font: name, error: err?.message || err });
      if(options && options.fallback === 'assume-available'){ return true; }
      return false;
    }
  }

  const STYLE_KEYS = ['fontFamily', 'fontWeight', 'fontStyle', 'fontSize', 'fill', 'textDecoration', 'baselineShift'];
  const STYLE_META_KEYS = ['fontSizeResizeReference', 'fontSizeDisplayScaleReference', 'hidden', 'textAlign'].concat(LEGEND_FRAME_STYLE_KEYS);
  const STYLE_STATE_KEYS = STYLE_KEYS.concat(STYLE_META_KEYS);
  const STYLE_ATTR_MAP = {
    fontFamily: 'font-family',
    fontWeight: 'font-weight',
    fontStyle: 'font-style',
    fontSize: 'font-size',
    fill: 'fill',
    textDecoration: 'text-decoration',
    baselineShift: 'baseline-shift'
  };
  const SCRIPT_SCALE = 0.75;
  const SCRIPT_FALLBACK_SHIFT_EM = 0.35;
  let cachedSvgBaselineShiftSupport = null;

  function supportsSvgBaselineShift(){
    if(cachedSvgBaselineShiftSupport !== null){
      return cachedSvgBaselineShiftSupport;
    }
    try {
      const doc = global?.document;
      if(!doc || !doc.body || typeof doc.createElementNS !== 'function'){
        cachedSvgBaselineShiftSupport = true;
        return cachedSvgBaselineShiftSupport;
      }
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '200');
      svg.setAttribute('height', '80');
      svg.style.position = 'absolute';
      svg.style.left = '-9999px';
      svg.style.top = '-9999px';
      svg.style.opacity = '0';
      svg.style.pointerEvents = 'none';

      const shiftedText = doc.createElementNS(SVG_NS, 'text');
      shiftedText.setAttribute('x', '10');
      shiftedText.setAttribute('y', '50');
      shiftedText.setAttribute('font-size', '40');
      shiftedText.textContent = 'A';
      const shiftedSpan = doc.createElementNS(SVG_NS, 'tspan');
      shiftedSpan.textContent = '2';
      shiftedSpan.setAttribute('baseline-shift', 'super');
      shiftedText.appendChild(shiftedSpan);

      const controlText = doc.createElementNS(SVG_NS, 'text');
      controlText.setAttribute('x', '80');
      controlText.setAttribute('y', '50');
      controlText.setAttribute('font-size', '40');
      controlText.textContent = 'A2';

      svg.appendChild(shiftedText);
      svg.appendChild(controlText);
      doc.body.appendChild(svg);

      const shiftedBox = shiftedSpan.getBBox();
      const controlBox = controlText.getBBox();
      const delta = Math.abs((shiftedBox?.y || 0) - (controlBox?.y || 0));
      cachedSvgBaselineShiftSupport = Number.isFinite(delta) && delta > 1;
      svg.remove();
    } catch (err) {
      cachedSvgBaselineShiftSupport = true;
    }
    return cachedSvgBaselineShiftSupport;
  }

  function parseFontSizeValue(value){
    if(value === undefined || value === null){ return null; }
    const raw = String(value).trim();
    if(!raw){ return null; }
    const match = raw.match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
    if(!match){ return null; }
    const numeric = Number.parseFloat(match[1]);
    if(!Number.isFinite(numeric)){ return null; }
    return { numeric, unit: (match[2] || '').toLowerCase() };
  }

  function fontSizeValueToPx(value){
    const parsed = parseFontSizeValue(value);
    if(!parsed){ return null; }
    if(!parsed.unit || parsed.unit === 'px'){ return parsed.numeric; }
    if(parsed.unit === 'em' || parsed.unit === 'rem'){ return parsed.numeric * 16; }
    if(parsed.unit === 'pt'){ return parsed.numeric * (96 / 72); }
    return parsed.numeric;
  }

  function formatFontSizePx(px){
    const numeric = Number(px);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return `${numeric}px`;
  }

  function parsePositiveNumber(value){
    const numeric = Number.parseFloat(String(value ?? '').replace(/px$/i, ''));
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function resolveTextSvgBox(node){
    if(!node){ return null; }
    if(typeof node.closest === 'function'){
      const directBox = node.closest('.svgbox');
      if(directBox){ return directBox; }
      const directSvg = node.closest('svg');
      if(directSvg){
        const ownerBox = directSvg.closest?.('.svgbox');
        return ownerBox || directSvg;
      }
    }
    const ownerSvg = node.ownerSVGElement || null;
    if(ownerSvg){
      return ownerSvg.closest?.('.svgbox') || ownerSvg;
    }
    return null;
  }

  function readDimensionFromElement(el, names){
    if(!el){ return null; }
    const dataset = el.dataset || {};
    for(const name of names){
      const value = dataset[name];
      const numeric = parsePositiveNumber(value);
      if(numeric){ return numeric; }
    }
    if(el.style){
      for(const name of names){
        const styleName = name.toLowerCase().includes('height') ? 'height' : 'width';
        const numeric = parsePositiveNumber(el.style[styleName]);
        if(numeric){ return numeric; }
      }
    }
    if(typeof el.getBoundingClientRect === 'function'){
      try {
        const rect = el.getBoundingClientRect();
        const wantsHeight = names.some(name => String(name).toLowerCase().includes('height'));
        const numeric = wantsHeight ? rect?.height : rect?.width;
        if(Number.isFinite(numeric) && numeric > 0){ return numeric; }
      } catch(rectErr){
        logDebug('resize dimension rect read failed', { error: rectErr?.message || String(rectErr) });
      }
    }
    return null;
  }

  function resolveFontResizeContext(node, options = {}){
    const chartStyleApi = Shared.chartStyle || global.Shared?.chartStyle || null;
    const svgBox = options.svgBox || resolveTextSvgBox(node);
    const scene = node?.closest?.('svg') || (svgBox?.matches?.('svg') ? svgBox : svgBox?.querySelector?.('svg'));
    if(scene?.dataset?.graphContentPhysicalUnit === 'css-px'){
      // The physical scene owns its font units, just as it owns mark geometry.
      // Fitting the viewport must not resize the authored font a second time.
      return {enabled:false,scale:1,svgBox};
    }
    const dataset = svgBox?.dataset || {};
    const width = readDimensionFromElement(svgBox, ['graphWidthPx', 'svgWidth', 'resizerWidth', 'width']);
    const height = readDimensionFromElement(svgBox, ['graphHeightPx', 'svgHeight', 'resizerHeight', 'height']);
    const defaultWidth = readDimensionFromElement(svgBox, ['graphDefaultWidth', 'defaultWidth', 'resizerDefaultWidth']) || width || undefined;
    const defaultHeight = readDimensionFromElement(svgBox, ['graphDefaultHeight', 'defaultHeight', 'resizerDefaultHeight']) || height || undefined;
    let scale = 1;
    if(chartStyleApi && typeof chartStyleApi.computeResizeScale === 'function'){
      try {
        const resizeInfo = chartStyleApi.computeResizeScale({
          width,
          height,
          defaultWidth,
          defaultHeight,
          svgBox
        });
        const candidate = Number(resizeInfo?.fontResizeScale);
        if(Number.isFinite(candidate) && candidate > 0){
          scale = candidate;
        }
      } catch(scaleErr){
        logDebug('resolveFontResizeContext scale failed', { error: scaleErr?.message || String(scaleErr) });
      }
    }
    let enabled;
    if(typeof options.enabledOverride === 'boolean'){
      enabled = options.enabledOverride;
    }else if(typeof dataset.resizerProportionalFontResize === 'string'){
      enabled = dataset.resizerProportionalFontResize === 'true';
    }else if(chartStyleApi && typeof chartStyleApi.isProportionalFontResizeEnabled === 'function'){
      try {
        enabled = !!chartStyleApi.isProportionalFontResizeEnabled({ svgBox, scopeId: dataset.resizerProportionalFontResizeScope || null });
      } catch(enabledErr){
        logDebug('resolveFontResizeContext enabled failed', { error: enabledErr?.message || String(enabledErr) });
      }
    }
    return {
      enabled: enabled === true,
      scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      svgBox
    };
  }

  function projectStoredFontSize(fontSize, reference, context, displayScaleReference, currentDisplayScale){
    const basePx = fontSizeValueToPx(fontSize);
    if(!Number.isFinite(basePx) || basePx <= 0){
      return fontSize || null;
    }
    const referenceScale = Number(reference);
    const safeReference = Number.isFinite(referenceScale) && referenceScale > 0 ? referenceScale : context.scale;
    let scaledPx = context.enabled ? basePx * (context.scale / safeReference) : basePx;
    const displayReference = Number(displayScaleReference);
    const displayScale = Number(currentDisplayScale);
    if(Number.isFinite(displayReference) && displayReference > 0
      && Number.isFinite(displayScale) && displayScale > 0){
      scaledPx *= displayReference / displayScale;
    }
    return scaledPx === basePx ? fontSize : formatFontSizePx(scaledPx) || fontSize;
  }

  function resolveStoredFontSizeForNode(fontSize, reference, node, options = {}){
    return projectStoredFontSize(fontSize, reference, resolveFontResizeContext(node, options),
      options.displayScaleReference, node?.dataset?.fontSizeDisplayScale);
  }

  // Measure stored owner styles in the same graph-frame coordinate system
  // as SVG text projection, not the smaller drawable plot area.
  function resolveMeasureStyle(styles, { role, collection, svgBox, displayScale } = {}){
    const collectionToken = fontCollectionStoreToken(collection);
    const style = mergeStyleSnapshots(mergeStyleSnapshots(styles?.[GRAPH_SCOPE_TOKEN],
      collectionToken ? styles?.[collectionToken] : null), role ? styles?.[role] : null);
    if(!style?.fontSize || !svgBox) return style;
    const context = resolveFontResizeContext(null, { svgBox });
    return { ...style, fontSize: projectStoredFontSize(style.fontSize, style.fontSizeResizeReference,
      context, style.fontSizeDisplayScaleReference, displayScale) };
  }

  function currentFontResizeReference(node){
    return resolveFontResizeContext(node).scale;
  }

  function resolveActiveFontSizeDisplayScale(node){
    if((activeScopeMode !== FONT_SCOPE_SELECTION && activeScopeMode !== FONT_SCOPE_COLLECTION) || !node){
      return 1;
    }
    const raw = node.dataset?.fontSizeDisplayScale;
    const scale = Number(raw);
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  function sanitizeInlineStyleEntry(entry){
    if(!entry || typeof entry !== 'object'){ return null; }
    const sanitized = {};
    let hasValue = false;
    STYLE_KEYS.forEach(key => {
      const value = entry[key];
      if(value !== undefined && value !== null && value !== ''){
        sanitized[key] = value;
        hasValue = true;
      }
    });
    return hasValue ? sanitized : null;
  }

  function normalizeInlineSegments(segments){
    if(!Array.isArray(segments) || !segments.length){ return []; }
    const normalized = [];
    for(let i = 0; i < segments.length; i += 1){
      const seg = segments[i];
      if(!seg || typeof seg !== 'object'){ continue; }
      const startRaw = Number(seg.start);
      const endRaw = Number(seg.end);
      const start = Number.isFinite(startRaw) && startRaw > 0 ? Math.floor(startRaw) : 0;
      const endCandidate = Number.isFinite(endRaw) && endRaw > start ? Math.floor(endRaw) : start;
      const styleSource = seg.style && typeof seg.style === 'object' ? seg.style : seg;
      const style = sanitizeInlineStyleEntry(styleSource);
      if(endCandidate > start && style){
        normalized.push({ start, end: endCandidate, style });
      }
    }
    normalized.sort((a, b) => {
      if(a.start !== b.start){ return a.start - b.start; }
      return a.end - b.end;
    });
    return normalized;
  }

  // Both measurement and SVG paint consume the same canonical source
  // offsets. A visual line can omit wrapping whitespace without changing
  // the ranges of its authored rich-text runs.
  function resolveInlineTextRuns(text, segments, sourceOffset = 0){
    const value = String(text ?? '');
    const end = sourceOffset + value.length;
    const ranges = normalizeInlineSegments(segments).filter(seg=>seg.end > sourceOffset && seg.start < end);
    const boundaries = [...new Set([sourceOffset,end,...ranges.flatMap(seg=>[
      Math.max(sourceOffset,seg.start),Math.min(end,seg.end)
    ])])].sort((a,b)=>a-b);
    return boundaries.slice(0,-1).map((start,index)=>{
      const stop = boundaries[index+1];
      // The title style-map uses the last matching authored segment.
      const style = ranges.findLast(seg=>seg.start <= start && seg.end >= stop)?.style || null;
      return {text:value.slice(start-sourceOffset,stop-sourceOffset),style};
    });
  }

  function resolveInlineRunFontSize(style, basePx){
    const size = style?.fontSize;
    const relative = typeof size === 'string' && /^([\d.]+)\s*(em|%)$/i.exec(size.trim());
    if(relative){
      const factor = Number(relative[1]) / (relative[2] === '%' ? 100 : 1);
      if(Number.isFinite(factor) && factor > 0) return basePx*factor;
    }
    return fontSizeValueToPx(size) || (!supportsSvgBaselineShift()
      && ['sub','super'].includes(style?.baselineShift) ? basePx*SCRIPT_SCALE : basePx);
  }

  function inlineSegmentsEqual(a, b){
    const normA = normalizeInlineSegments(a);
    const normB = normalizeInlineSegments(b);
    if(normA.length !== normB.length){ return false; }
    for(let i = 0; i < normA.length; i += 1){
      const segA = normA[i];
      const segB = normB[i];
      if(segA.start !== segB.start || segA.end !== segB.end){ return false; }
      for(let j = 0; j < STYLE_KEYS.length; j += 1){
        const key = STYLE_KEYS[j];
        const valA = segA.style?.[key] || null;
        const valB = segB.style?.[key] || null;
        if(valA !== valB){ return false; }
      }
    }
    return true;
  }

  function styleHasInlineSegments(style){
    if(!style || typeof style !== 'object'){ return false; }
    return normalizeInlineSegments(style.inlineSegments || []).length > 0;
  }

  function resetInlineSegments(node){
    if(!node){ return; }
    if(!isSvgTextTarget(node)){ return; }
    const titleText = Shared.textBlock?.isTitleRole(node.dataset?.fontRole)
      ? node.dataset?.titleBlockText
      : null;
    if(typeof titleText === 'string' && titleText.includes('\n')){
      Shared.textBlock.renderLines(node, titleText, (row, line) => { row.textContent = line.text; });
      return;
    }
    const structureParts = node.dataset?.fontPreserveStructure === 'children'
      ? Array.from(node.children || []).filter(child => child?.dataset?.fontStructurePart)
      : [];
    if(structureParts.length){
      if(node.dataset?.fontInlineSegmentsApplied === '1'){
        structureParts.forEach(part => {
          part.textContent = part.dataset?.fontStructureText ?? part.textContent ?? '';
        });
        delete node.dataset.fontInlineSegmentsApplied;
      }
      return;
    }
    if(!node.firstChild){ return; }
    const textValue = (Shared.textBlock?.isTitleRole(node.dataset?.fontRole)
      && typeof node.dataset?.titleBlockText === 'string'
      ? node.dataset.titleBlockText
      : node.dataset?.fontStructureSource ?? node.textContent) || '';
    node.textContent = textValue;
    logDebug('resetInlineSegments', { textLength: textValue.length });
  }

  function applyInlineSegmentsToNode(node, segments){
    if(!node){ return; }
    if(!isSvgTextTarget(node)){ return; }
    const sanitized = normalizeInlineSegments(segments);
    if(!sanitized.length){
      resetInlineSegments(node);
      return;
    }
    const textValue = (Shared.textBlock?.isTitleRole(node.dataset?.fontRole)
      && typeof node.dataset?.titleBlockText === 'string'
      ? node.dataset.titleBlockText
      : node.dataset?.fontStructureSource ?? node.textContent) || '';
    if(!textValue){
      resetInlineSegments(node);
      return;
    }
    const doc = node.ownerDocument || global.document;
    if(!doc){ return; }
    const ns = node.namespaceURI || 'http://www.w3.org/2000/svg';
    const useFirefoxScriptFallback = !supportsSvgBaselineShift();
    let computedFontSize = null;
    try {
      computedFontSize = global?.getComputedStyle ? global.getComputedStyle(node)?.fontSize : null;
    } catch (styleErr) {
      computedFontSize = null;
    }
    const baseFontSizeSource = node.getAttribute?.('font-size') || computedFontSize || null;
    const renderRuns = (target, value, offset=0)=>{
      const frag = doc.createDocumentFragment();
      resolveInlineTextRuns(value,sanitized,offset).forEach(run=>{
        if(!run.style){ frag.appendChild(doc.createTextNode(run.text)); return; }
        const styled = doc.createElementNS(ns,'tspan');
        styled.textContent = run.text;
        STYLE_KEYS.forEach(key=>{
          const attr = STYLE_ATTR_MAP[key];
          const value = run.style[key];
          if(attr && value !== undefined && value !== null && value !== '') styled.setAttribute(attr,value);
        });
        if(useFirefoxScriptFallback && ['sub','super'].includes(run.style.baselineShift)){
          const translate = run.style.baselineShift === 'sub' ? SCRIPT_FALLBACK_SHIFT_EM : -SCRIPT_FALLBACK_SHIFT_EM;
          const basePx = fontSizeValueToPx(baseFontSizeSource) || 16;
          const segmentPx = run.style.fontSize ? resolveInlineRunFontSize(run.style,basePx) : basePx;
          const translatePx = Math.round(segmentPx*translate*1000)/1000;
          if(!run.style.fontSize) styled.setAttribute('font-size',`${SCRIPT_SCALE}em`);
          styled.setAttribute('transform',`translate(0 ${translatePx})`);
          if(styled.style){
            styled.style.transformBox = 'fill-box';
            styled.style.transformOrigin = 'center';
            styled.style.transform = `translate(0px, ${translatePx}px)`;
          }
        }
        frag.appendChild(styled);
      });
      while(target.firstChild) target.removeChild(target.firstChild);
      target.appendChild(frag);
    };
    const structureParts = node.dataset?.fontPreserveStructure === 'children'
      ? Array.from(node.children || []).filter(child => child?.dataset?.fontStructurePart)
      : [];
    if(structureParts.length){
      let structureOffset = 0;
      structureParts.forEach(part => {
        const partText = part.dataset?.fontStructureText ?? part.textContent ?? '';
        // Visual word wrapping omits break whitespace. Source offsets keep
        // authored inline styles attached to the original label on reflow.
        if(part.dataset?.fontStructureStart != null){
          structureOffset = Number(part.dataset.fontStructureStart);
        }
        const partEnd = structureOffset + partText.length;
        renderRuns(part,partText,structureOffset);
        structureOffset = partEnd;
      });
      node.dataset.fontInlineSegmentsApplied = '1';
      return;
    }
    if(Shared.textBlock?.isTitleRole(node.dataset?.fontRole) && textValue.includes('\n')){
      const styleMap = new Array(textValue.length).fill(null);
      sanitized.forEach(segment => {
        for(let index = segment.start; index < Math.min(segment.end, styleMap.length); index += 1){
          styleMap[index] = segment.style;
        }
      });
      return Shared.textBlock.renderLines(node, textValue, (row, line) => {
        renderRuns(row,line.text,line.start);
      }, { styleMap });
    }
    renderRuns(node,textValue);
    logDebug('applyInlineSegmentsToNode', {
      textLength: textValue.length,
      segmentCount: sanitized.length
    });
  }

  // Script shifts depend on the face and the browser's SVG text engine.
  // Measure the actual projected runs at a common baseline, using the same
  // canonical offsets and fallback as the visible text. Only scripted blocks
  // need this layout measurement; ordinary wrapping remains canvas-based.
  function measureInlineLineBounds(lines, profile){
    const doc = global.document;
    if(!doc?.body || !profile?.inlineSegments?.length) return null;
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '1');
    svg.setAttribute('height', '1');
    svg.style.cssText = 'position:absolute;left:-10000px;top:-10000px;visibility:hidden;overflow:visible;pointer-events:none';
    const nodes = lines.map(line => {
      const text = doc.createElementNS(SVG_NS, 'text');
      text.setAttribute('font-family', profile.fontFamily);
      text.setAttribute('font-size', `${profile.fontSizePx}px`);
      text.setAttribute('font-style', profile.fontStyle);
      text.setAttribute('font-weight', profile.fontWeight);
      text.setAttribute('dominant-baseline', 'middle');
      text.dataset.fontPreserveStructure = 'children';
      const span = doc.createElementNS(SVG_NS, 'tspan');
      span.dataset.fontStructurePart = 'line';
      span.dataset.fontStructureText = line.text;
      span.dataset.fontStructureStart = String(line.start);
      span.textContent = line.text;
      text.appendChild(span);
      svg.appendChild(text);
      return text;
    });
    doc.body.appendChild(svg);
    try{
      if(nodes.some(node=>typeof node.getBBox !== 'function')) return null;
      nodes.forEach(node=>applyInlineSegmentsToNode(node, profile.inlineSegments));
      const bounds = nodes.map(node=>{
        const box = node.getBBox();
        return { top: box.y, bottom: box.y + box.height };
      });
      return bounds.every(box=>Number.isFinite(box.top) && Number.isFinite(box.bottom)) ? bounds : null;
    }finally{
      svg.remove();
    }
  }

  function inlineStylesEqual(a, b){
    if(!a && !b){ return true; }
    if(!a || !b){ return false; }
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if(keysA.length !== keysB.length){ return false; }
    for(let i = 0; i < keysA.length; i += 1){
      const key = keysA[i];
      if(a[key] !== b[key]){ return false; }
    }
    return true;
  }

  function extractInlineSegmentsFromState(state){
    if(!state || !Array.isArray(state.styleMap) || !state.styleMap.length){ return []; }
    const textValue = typeof state.inlineText === 'string' ? state.inlineText : '';
    if(textValue.length === 0){ return []; }
    const sanitizedMap = state.styleMap.map(entry => sanitizeInlineStyleEntry(entry));
    const limit = Math.min(textValue.length, sanitizedMap.length);
    const segments = [];
    let index = 0;
    while(index < limit){
      const entry = sanitizedMap[index];
      let end = index + 1;
      while(end < limit && inlineStylesEqual(entry, sanitizedMap[end])){
        end += 1;
      }
      if(entry){
        segments.push({ start: index, end, style: { ...entry } });
      }
      index = end;
    }
    return segments;
  }

  function captureInlineStateForNode(target, inlineState, meta){
    if(!target || !inlineState){ return; }
    const context = resolveStoreContext(target, { mode: FONT_SCOPE_SELECTION });
    const previous = getStoredStyle(context.storeKey, { tabId: context.tabId });
    // The inline renderer includes inherited styles and defaults. Persist only
    // formatting explicitly applied to the text and its updated span ranges.
    const baseSnapshot = { ...previous };
    for(const [key, value] of Object.entries(meta?.baseStylePatch || {})){
      if(value == null || value === '') delete baseSnapshot[key];
      else baseSnapshot[key] = value;
    }
    const segments = inlineState.usingInlineSegments ? extractInlineSegmentsFromState(inlineState) : [];
    if(segments.length){
      baseSnapshot.inlineSegments = segments;
    } else {
      delete baseSnapshot.inlineSegments;
    }
    if(meta?.titleOwner){
      // Character offsets and text are one owner-local value. Typing only
      // updates the editor draft; a checkpoint or format action admits both.
      if(meta.reason==='inline-text-change'||meta.reason==='empty-title-restore') return true;
      return commitInlineTitle(target,context,meta.titleOwner,inlineState.inlineText,baseSnapshot,
        ['inlineSegments',...Object.keys(meta.baseStylePatch||{})]);
    }
    if(stylesAreEqual(previous, baseSnapshot)) return true;
    if(meta?.reason === 'inline-style-patch'){
      const patchKeys = ['inlineSegments', ...Object.keys(meta.baseStylePatch || {})];
      if(!commitDirectFontStyle(target,baseSnapshot,context,patchKeys)) return false;
      const accepted = getStoredStyle(context.storeKey,{tabId:context.tabId});
      recordStyleUndo(target,previous,accepted,{
        storeContext:context,prevStoreStyle:previous,nextStoreStyle:accepted,patchKeys
      });
      return true;
    }
    storeStyleForNode(target, baseSnapshot, {
      ...context,
      suppressStyleChangedEvent: true
    });
    logDebug('captureInlineStateForNode', {
      scope: context.scopeId,
      key: context.key,
      segments: segments.length,
      reason: meta?.reason || 'inline-change'
    });
    return true;
  }

  function isSvgTextTarget(node){
    if(!node){ return false; }
    const tag = node.tagName?.toLowerCase?.() || '';
    if(node.namespaceURI === SVG_NS){ return true; }
    return tag === 'text' || tag === 'tspan';
  }

  function isContentEditableTarget(node){
    if(!node || node.nodeType !== 1){ return false; }
    const raw = String(node.getAttribute?.('contenteditable') || '').toLowerCase();
    return !!(node.isContentEditable || raw === 'true' || raw === 'plaintext-only');
  }

  function getSelectionObject(doc){
    if(doc && typeof doc.getSelection === 'function'){
      return doc.getSelection();
    }
    if(typeof global.getSelection === 'function'){
      return global.getSelection();
    }
    return null;
  }

  function isRangeInsideTarget(range, target){
    if(!range || !target || typeof target.contains !== 'function'){
      return false;
    }
    const startNode = range.startContainer || null;
    const endNode = range.endContainer || null;
    const common = range.commonAncestorContainer || null;
    if(!startNode || !endNode || !common){
      return false;
    }
    return target.contains(startNode) && target.contains(endNode) && target.contains(common);
  }

  function cloneRangeSafe(range){
    if(!range || typeof range.cloneRange !== 'function'){
      return null;
    }
    try{
      return range.cloneRange();
    }catch(err){
      logDebug('cloneRangeSafe failed', { error: err?.message || String(err) });
      return null;
    }
  }

  function cacheContentEditableSelection(target, reason){
    if(!isContentEditableTarget(target)){
      return false;
    }
    const doc = target.ownerDocument || global.document;
    const selection = getSelectionObject(doc);
    if(!selection || selection.rangeCount < 1){
      return false;
    }
    const range = selection.getRangeAt(0);
    if(!range || range.collapsed){
      return false;
    }
    if(!isRangeInsideTarget(range, target)){
      return false;
    }
    const cloned = cloneRangeSafe(range);
    if(!cloned){
      return false;
    }
    savedContentSelection = { target, range: cloned };
    logDebug('contenteditable selection cached', { reason: reason || 'unknown' });
    return true;
  }

  function restoreContentEditableSelection(target, reason){
    if(!isContentEditableTarget(target)){
      return false;
    }
    if(!savedContentSelection || savedContentSelection.target !== target || !savedContentSelection.range){
      return false;
    }
    const doc = target.ownerDocument || global.document;
    const selection = getSelectionObject(doc);
    const cloned = cloneRangeSafe(savedContentSelection.range);
    if(!selection || !cloned){
      return false;
    }
    try{
      selection.removeAllRanges();
      selection.addRange(cloned);
      logDebug('contenteditable selection restored', { reason: reason || 'unknown' });
      return true;
    }catch(err){
      logDebug('contenteditable selection restore failed', {
        reason: reason || 'unknown',
        error: err?.message || String(err)
      });
      return false;
    }
  }

  function clearContentEditableSelectionCache(target){
    if(!savedContentSelection){
      return;
    }
    if(!target || savedContentSelection.target === target){
      savedContentSelection = null;
    }
  }

  function resolveContentEditableSelectionRange(target){
    if(!isContentEditableTarget(target)){
      return null;
    }
    const doc = target.ownerDocument || global.document;
    const selection = getSelectionObject(doc);
    if(selection && selection.rangeCount > 0){
      const range = selection.getRangeAt(0);
      if(range && !range.collapsed && isRangeInsideTarget(range, target)){
        cacheContentEditableSelection(target, 'active-range');
        return { doc, selection, range };
      }
    }
    if(restoreContentEditableSelection(target, 'restore-fallback')){
      const restoredSelection = getSelectionObject(doc);
      if(restoredSelection && restoredSelection.rangeCount > 0){
        const restoredRange = restoredSelection.getRangeAt(0);
        if(restoredRange && !restoredRange.collapsed && isRangeInsideTarget(restoredRange, target)){
          return { doc, selection: restoredSelection, range: restoredRange };
        }
      }
    }
    return null;
  }

  function isFullSelectionForTarget(range, target){
    if(!range || !target){ return false; }
    const doc = target.ownerDocument || global.document;
    if(!doc || typeof doc.createRange !== 'function'){
      return false;
    }
    const view = doc.defaultView || global;
    const RangeCtor = view && view.Range ? view.Range : null;
    if(!RangeCtor){
      return false;
    }
    const fullRange = doc.createRange();
    try{
      fullRange.selectNodeContents(target);
      return range.compareBoundaryPoints(RangeCtor.START_TO_START, fullRange) === 0
        && range.compareBoundaryPoints(RangeCtor.END_TO_END, fullRange) === 0;
    }catch(err){
      logDebug('full selection check failed', { error: err?.message || String(err) });
      return false;
    }finally{
      try{ fullRange.detach?.(); }catch(e){}
    }
  }

  function buildContentEditableStylePatch(patch){
    const source = patch && typeof patch === 'object' ? patch : {};
    const css = {};
    let hasAny = false;
    if(Object.prototype.hasOwnProperty.call(source, 'fontFamily')){
      css.fontFamily = source.fontFamily ? String(source.fontFamily) : 'inherit';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'fontWeight')){
      css.fontWeight = source.fontWeight ? String(source.fontWeight) : 'normal';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'fontStyle')){
      css.fontStyle = source.fontStyle ? String(source.fontStyle) : 'normal';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'fontSize')){
      css.fontSize = source.fontSize ? String(source.fontSize) : 'inherit';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'fill')){
      css.color = source.fill ? String(source.fill) : 'inherit';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'textDecoration')){
      css.textDecoration = source.textDecoration ? String(source.textDecoration) : 'none';
      hasAny = true;
    }
    if(Object.prototype.hasOwnProperty.call(source, 'baselineShift')){
      const baseline = source.baselineShift;
      css.verticalAlign = (baseline === 'sub' || baseline === 'super') ? baseline : 'baseline';
      hasAny = true;
    }
    return { css, hasAny };
  }

  function applyCssPatchToStyle(styleDecl, patch){
    if(!styleDecl || !patch){ return; }
    Object.keys(patch).forEach(key => {
      const value = patch[key];
      if(value === undefined || value === null || value === ''){
        try{ styleDecl.removeProperty(key.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)); }catch(e){}
        try{ styleDecl[key] = ''; }catch(e){}
      }else{
        try{ styleDecl[key] = String(value); }catch(e){}
      }
    });
  }

  function applyContentEditableSelectionPatch(target, patch, meta){
    if(!isContentEditableTarget(target)){
      return { handled: false };
    }
    const resolved = resolveContentEditableSelectionRange(target);
    if(!resolved || !resolved.range){
      return { handled: false };
    }
    const patchInfo = buildContentEditableStylePatch(patch);
    if(!patchInfo.hasAny){
      return { handled: false };
    }
    const { doc, selection, range } = resolved;
    const isFull = isFullSelectionForTarget(range, target);
    try{
      const fragment = range.extractContents();
      const wrapper = doc.createElement('span');
      wrapper.dataset.fontInlinePatch = '1';
      applyCssPatchToStyle(wrapper.style, patchInfo.css);
      wrapper.appendChild(fragment);
      range.insertNode(wrapper);
      const nextRange = doc.createRange();
      nextRange.selectNodeContents(wrapper);
      selection.removeAllRanges();
      selection.addRange(nextRange);
      cacheContentEditableSelection(target, 'patch-applied');
      logDebug('contenteditable selection patch applied', {
        meta,
        patchKeys: Object.keys(patch || {}),
        entire: isFull
      });
      return { handled: true, partial: !isFull, entire: isFull };
    }catch(err){
      logDebug('contenteditable selection patch failed', {
        meta,
        error: err?.message || String(err)
      });
      return { handled: false };
    }
  }

  function resolveSelectionStyleNode(target){
    if(!isContentEditableTarget(target)){
      return null;
    }
    const doc = target.ownerDocument || global.document;
    const selection = getSelectionObject(doc);
    if(!selection || selection.rangeCount < 1){
      return null;
    }
    const range = selection.getRangeAt(0);
    if(!range || range.collapsed || !isRangeInsideTarget(range, target)){
      return null;
    }
    if(!range){ return null; }
    let node = range.startContainer;
    if(node && node.nodeType === 3){
      node = node.parentElement || node.parentNode;
    }
    return (node && node.nodeType === 1) ? node : null;
  }

  function applyDirectStyleToken(node, attrName, value){
    if(!node){ return; }
    const useSvgAttr = isSvgTextTarget(node);
    if(useSvgAttr){
      if(value === undefined || value === null || value === ''){
        node.removeAttribute(attrName);
      }else{
        node.setAttribute(attrName, value);
      }
      return;
    }
    if(!node.style){ return; }
    const nextValue = value === undefined || value === null ? '' : String(value);
    if(attrName === 'font-family'){
      node.style.fontFamily = nextValue;
      return;
    }
    if(attrName === 'font-weight'){
      node.style.fontWeight = nextValue;
      return;
    }
    if(attrName === 'font-style'){
      node.style.fontStyle = nextValue;
      return;
    }
    if(attrName === 'font-size'){
      node.style.fontSize = nextValue;
      return;
    }
    if(attrName === 'fill'){
      node.style.color = nextValue;
      return;
    }
    if(attrName === 'text-decoration'){
      node.style.textDecoration = nextValue;
      return;
    }
    if(attrName === 'baseline-shift'){
      node.style.verticalAlign = nextValue;
    }
  }

  function captureStyleSnapshot(node){
    if(!node){ return null; }
    const isSvgNode = isSvgTextTarget(node);
    const readToken = (attrName, cssProp) => {
      if(isSvgNode){
        return node.getAttribute(attrName) || null;
      }
      const styleValue = node.style && cssProp ? (node.style[cssProp] || '') : '';
      if(styleValue){
        return styleValue;
      }
      if(attrName === 'fill'){
        const colorValue = node.style ? (node.style.color || '') : '';
        return colorValue || null;
      }
      if(attrName === 'baseline-shift'){
        const baseline = node.style ? (node.style.verticalAlign || '') : '';
        return baseline || null;
      }
      return node.getAttribute(attrName) || null;
    };
    const snapshot = {
      fontFamily: readToken('font-family', 'fontFamily'),
      fontWeight: readToken('font-weight', 'fontWeight'),
      fontStyle: readToken('font-style', 'fontStyle'),
      fontSize: readToken('font-size', 'fontSize'),
      fill: readToken('fill', 'color'),
      textDecoration: readToken('text-decoration', 'textDecoration'),
      baselineShift: readToken('baseline-shift', 'verticalAlign'),
      ...(Shared.textBlock?.isTitleRole(node.dataset?.fontRole)
        ? { textAlign: node.dataset?.titleTextAlign || null }
        : {}),
    };
    return snapshot;
  }

  function cloneStyleSnapshot(style){
    if(!style){ return null; }
    const clone = {};
    let hasValue = false;
    STYLE_KEYS.forEach(key => {
      const value = style[key];
      if(value !== undefined && value !== null && value !== ''){
        clone[key] = value;
        hasValue = true;
      }
    });
    const reference = Number(style.fontSizeResizeReference);
    if(Number.isFinite(reference) && reference > 0 && clone.fontSize){
      clone.fontSizeResizeReference = reference;
    }
    const displayScaleReference = Number(style.fontSizeDisplayScaleReference);
    if(Number.isFinite(displayScaleReference) && displayScaleReference > 0 && clone.fontSize){
      clone.fontSizeDisplayScaleReference = displayScaleReference;
    }
    if(style.hidden === true){
      clone.hidden = true;
      hasValue = true;
    }
    LEGEND_FRAME_STYLE_KEYS.forEach(key => {
      if(!Object.prototype.hasOwnProperty.call(style, key)){ return; }
      const value = style[key];
      if(value === undefined || value === null || value === ''){ return; }
      clone[key] = value;
      hasValue = true;
    });
    if(['left', 'center', 'right'].includes(style.textAlign)){
      clone.textAlign = style.textAlign;
      hasValue = true;
    }
    const segments = normalizeInlineSegments(style.inlineSegments || []);
    if(segments.length){
      clone.inlineSegments = segments.map(segment => ({
        start: segment.start,
        end: segment.end,
        style: { ...segment.style }
      }));
      hasValue = true;
    }
    return hasValue ? clone : null;
  }

  function cloneScopeStylesSnapshot(styles){
    if(!styles || typeof styles !== 'object'){ return null; }
    try{
      if(typeof global.structuredClone === 'function'){
        return global.structuredClone(styles);
      }
    }catch(err){}
    try{
      return JSON.parse(JSON.stringify(styles));
    }catch(err){
      const clone = {};
      Object.keys(styles).forEach(key => {
        clone[key] = cloneStyleSnapshot(styles[key]);
      });
      return clone;
    }
  }

  function mergeStyleSnapshots(baseStyle, overrideStyle){
    const merged = {};
    let hasValue = false;
    [baseStyle, overrideStyle].forEach(style => {
      const snapshot = cloneStyleSnapshot(style);
      if(!snapshot){ return; }
      STYLE_KEYS.forEach(key => {
        const value = snapshot[key];
        if(value !== undefined && value !== null && value !== ''){
          merged[key] = value;
          hasValue = true;
        }
      });
      if(snapshot.fontSize && !Number.isFinite(Number(snapshot.fontSizeResizeReference))){
        delete merged.fontSizeResizeReference;
      }
      if(snapshot.fontSize && !Number.isFinite(Number(snapshot.fontSizeDisplayScaleReference))){
        delete merged.fontSizeDisplayScaleReference;
      }
      STYLE_META_KEYS.forEach(key => {
        const value = snapshot[key];
        if(value !== undefined && value !== null && value !== ''){
          merged[key] = value;
          hasValue = true;
        }
      });
      if(Array.isArray(snapshot.inlineSegments) && snapshot.inlineSegments.length){
        merged.inlineSegments = snapshot.inlineSegments.map(segment => ({
          start: segment.start,
          end: segment.end,
          style: { ...segment.style }
        }));
        hasValue = true;
      }
    });
    return hasValue ? merged : null;
  }

  function normalizeStylePatchKeys(patch){
    if(!patch || typeof patch !== 'object'){ return []; }
    return STYLE_STATE_KEYS.filter(key => Object.prototype.hasOwnProperty.call(patch, key));
  }

  function applyStylePatchToSnapshot(style, patch){
    const merged = cloneStyleSnapshot(style) || {};
    const patchKeys = normalizeStylePatchKeys(patch);
    patchKeys.forEach(key => {
      const value = patch[key];
      if(value === undefined){ return; }
      if(value === null || value === ''){
        delete merged[key];
        if(key === 'fontSize'){
          delete merged.fontSizeResizeReference;
          delete merged.fontSizeDisplayScaleReference;
        }
        return;
      }
      merged[key] = value;
    });
    if(!merged.fontSize){
      delete merged.fontSizeResizeReference;
      delete merged.fontSizeDisplayScaleReference;
    }
    return cloneStyleSnapshot(merged);
  }

  function removeStyleProperties(style, keys){
    const keySet = new Set(Array.isArray(keys) ? keys.filter(Boolean) : []);
    if(!style || !keySet.size){ return cloneStyleSnapshot(style); }
    const clone = cloneStyleSnapshot(style) || {};
    keySet.forEach(key => {
      delete clone[key];
      if(key === 'fontSize'){
        delete clone.fontSizeResizeReference;
        delete clone.fontSizeDisplayScaleReference;
      }
    });
    if(Array.isArray(clone.inlineSegments)){
      const segments = normalizeInlineSegments(clone.inlineSegments).map(segment => {
        const nextStyle = { ...segment.style };
        keySet.forEach(key => {
          delete nextStyle[key];
        });
        return { start: segment.start, end: segment.end, style: nextStyle };
      }).filter(segment => sanitizeInlineStyleEntry(segment.style));
      if(segments.length){
        clone.inlineSegments = segments;
      }else{
        delete clone.inlineSegments;
      }
    }
    return cloneStyleSnapshot(clone);
  }

  function stylesAreEqual(a, b){
    if(a === b){ return true; }
    const refA = a || {};
    const refB = b || {};
    const baseEqual = STYLE_STATE_KEYS.every(key => {
      const valA = refA[key] ?? null;
      const valB = refB[key] ?? null;
      return valA === valB;
    });
    if(!baseEqual){ return false; }
    return inlineSegmentsEqual(refA.inlineSegments, refB.inlineSegments);
  }

  function inferUndoScopeForNode(node){
    if(!node || typeof node.closest !== 'function'){ return null; }
    const panel = node.closest('.panel');
    if(panel && panel.id){ return panel.id; }
    const svgbox = node.closest('.svgbox');
    if(svgbox && svgbox.id){ return svgbox.id; }
    return null;
  }

  function describeUndoTarget(node, meta){
    if(meta && meta.label){ return meta.label; }
    if(!node){ return 'font:text'; }
    const data = node.dataset || {};
    if(data.fontRole){ return `font:${data.fontRole}`; }
    if(data.fontKey){ return `font:${data.fontKey}`; }
    if(node.id){ return `font:#${node.id}`; }
    const snippet = (node.textContent || '').trim().slice(0, 32);
    if(snippet){ return `font:"${snippet}"`; }
    return `font:${node.tagName || 'text'}`;
  }

  function applyStyleSnapshot(node, snapshot, options){
    if(!node){ return; }
    const storeContext = options?.storeContext || resolveStoreContext(node, {
      scopeId: options?.scopeId,
      key: options?.key,
      mode: options?.mode
    });
    const hasStoreSnapshot = Object.prototype.hasOwnProperty.call(options || {}, 'storeSnapshot');
    const storeSnapshot = hasStoreSnapshot ? cloneStyleSnapshot(options.storeSnapshot) : cloneStyleSnapshot(snapshot);
    storeStyleForNode(node, storeSnapshot, {
      ...storeContext,
      patchKeys: options?.patchKeys || STYLE_KEYS
    });
    applyEffectiveStyleForNode(node, {
      storeKey: storeContext.storeKey,
      style: storeSnapshot,
      patchKeys: options?.patchKeys || STYLE_KEYS,
      clearWhenEmpty: true
    });
    if(node === currentTarget){
      syncPanelStateFromTarget();
      updatePreviewFromInputs();
    }
  }

  function resolveXYFontOwner(context){
    const owner = global.Main?.session?.workspaceState?.tabs?.find(tab => tab.id === context.tabId);
    return owner && owner.type === context.scopeId
      && (owner.type === 'line' || owner.type === 'scatter') ? owner : null;
  }

  function resolveCanonicalFontOwner(context){
    const xy=resolveXYFontOwner(context);
    if(xy) return xy;
    const owner=global.Main?.session?.workspaceState?.tabs?.find(tab=>tab.id===context.tabId);
    return context.scopeId==='heatmap' && owner?.type==='heatmap'
      && (owner.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction'
        || owner.payload?.config?.matrixInputRoles==='labelled') ? owner : null;
  }

  function admitsOwnerFontKeys(owner, keys, {retainExisting=false}={}){
    const api=Shared.linkedDatasets;
    const physical=keys.filter(key=>api?.isGroupedRoleFontKey?.(key));
    if(!physical.length) return true;
    const record=owner?.datasetId?global.Main.session.linkedDatasetStore.get(owner.datasetId):null;
    const roles=api.heatmapRoleIdentity(owner,record);
    if(!roles) return false;
    const active=new Set(api.groupedRoleFontKeys(roles));
    // Retired independent axis IDs remain dormant so structural history can
    // restore their appearance. Only a live role can acquire a new style.
    return physical.every(key=>active.has(key)||(retainExisting
      && owner.payload.config.matrixInputRoles==='labelled'
      && Object.hasOwn(owner.payload.config.fontStyles||{},key)));
  }

  function commitInlineTitle(node,context,adapter,text,style,patchKeys){
    const tab=resolveXYFontOwner(context);
    if(!tab||tab.id!==adapter.tabId||!adapter.isLive()) return false;
    const token=resolveTokenFromStoreKey(context.storeKey);
    if(!token) return false;
    const read=()=>({title:adapter.read(),style:cloneStyleSnapshot(getStoredStyle(context.storeKey,{tabId:tab.id}))});
    const current=read();
    const next={title:String(text??''),style:prepareScopeStylePatch(node,style,context,patchKeys).get(context.storeKey)};
    if(current.title===next.title&&stylesAreEqual(current.style,next.style)) return true;
    const selectConfig=config=>({...(Object.hasOwn(config,'title')?{title:config.title}:{}),
      ...(Object.hasOwn(config.fontStyles||{},token)?{fontStyles:{[token]:config.fontStyles[token]}}:{})});
    const reason=tab.type+'-inline-title';
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive:adapter.isLive,label:tab.type+':title',scope:inferUndoScopeForNode(node),reason,read,next,
      selectConfig,configChange:{title:next.title,...(next.style?{fontStyles:{[token]:next.style}}:{})},
      captureInitialPayload:adapter.captureInitialPayload,
      project(value){
        adapter.project(value.title);
        Shared.workspaceTabs.projectAcceptedFontStyles(tab,tab.payload.config.fontStyles||null,{patchKeys});
      },
      afterCommit(phase){
        adapter.refresh(phase);
        dispatchStyleChanged({scopeId:context.scopeId,tabId:tab.id,key:context.key,
          storeKey:context.storeKey,patchKeys,reason,canonicalCommitted:true});
      }
    });
  }

  // The occurrence list edits the very same owner font leaf as the SVG
  // toolbar. In particular, it does not depend on a painted text node.
  function readLegendOccurrenceTypography(styles, id, svgBox){
    const key = Shared.datasetPresentation.legendOccurrences.fontKey(id);
    const own = styles?.[key];
    const effective = resolveMeasureStyle(styles,{role:key,collection:'legend',svgBox});
    const size = fontSizeValueToPx(effective?.fontSize);
    return {fontSize:own?.fontSize && size>0 ? pxToPt(size) : '',
      fontWeight:own?.fontWeight || '',fontStyle:own?.fontStyle || '',
      inheritedSize:!own?.fontSize && size>0 ? pxToPt(size) : null};
  }

  function commitLegendOccurrenceTypography({tab,id,field,value,svgBox,isLive,canEdit,captureInitialPayload,project,afterCommit}){
    const model = Shared.datasetPresentation.legendOccurrences;
    const key = model.fontKey(id);
    if(!key || !canEdit() || model.hasUnboundXYFonts(tab.payload)) return false;
    let patch;
    if(field==='fontSize'){
      if(value!==null && (!svgBox || !Number.isFinite(value) || value<=0 || !Number.isFinite(ptToPx(value)))) return false;
      patch={fontSize:value===null?null:`${value}pt`,fontSizeResizeReference:value===null?null:resolveFontResizeContext(null,{svgBox}).scale,
        fontSizeDisplayScaleReference:null};
    }else if(field==='fontWeight' && [null,'normal','bold'].includes(value)) patch={fontWeight:value};
    else if(field==='fontStyle' && [null,'normal','italic'].includes(value)) patch={fontStyle:value};
    else return false;
    const read=()=>tab.payload?.config?.fontStyles?.[key] || null;
    const next=applyStylePatchToSnapshot(read(),patch);
    const selectConfig=config=>Object.hasOwn(config.fontStyles||{},key)?{fontStyles:{[key]:config.fontStyles[key]}}:{};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,label:tab.type+':legend typography',scope:tab.type+'GraphPanel',reason:'legend-occurrence-typography',
      read,next,selectConfig,configChange:next?{fontStyles:{[key]:next}}:{},
      captureInitialPayload,sourceHistory:true,rebaseLinkedAppearance:true,
      project(){
        Shared.workspaceTabs.projectAcceptedFontStyles(tab,tab.payload.config.fontStyles||null,{patchKeys:[field]});
        project();
      },afterCommit
    });
  }

  function scopeStylesEqual(first,second){
    const left = first || {}, right = second || {};
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every(key => Object.hasOwn(right,key) && stylesAreEqual(left[key],right[key]));
  }

  // Both ordinary authoring and history publish through the same owner
  // acceptance boundary. All font-store projection and SVG notifications
  // follow acceptance; neither an obsolete node nor an inactive peer is an
  // authority for the payload.
  function commitOwnerFontStyles(receipt,context,styles,patchKeys,reason){
    const presentation = Shared.undoManager?.presentation;
    if(!presentation?.current(receipt) || !receipt.payload?.config) return false;
    const owner = receipt.tab, session = receipt.session;
    if(!admitsOwnerFontKeys(owner,Object.keys(styles||{}),{retainExisting:true})) return false;
    if(scopeStylesEqual(receipt.payload.config.fontStyles,styles)) return true;
    const config = {...receipt.payload.config};
    if(styles && Object.keys(styles).length) config.fontStyles = styles;
    else delete config.fontStyles;
    const projectAcceptedOwner = () => {
      Shared.workspaceTabs.projectAcceptedFontStyles(owner,config.fontStyles || null,{patchKeys});
      if(session.workspaceState.activeTabId === owner.id){
        Shared.workspaceTabs.captureRuntimeState(owner,owner.type,global.Main.components.registry[owner.type],{
          reason,source:'owner-session-write-through'
        });
      }
    };
    if(!session.commitTabPayload(owner,{...receipt.payload,config},{reason,origin:'user',projectAcceptedOwner})) return false;
    dispatchStyleChanged({scopeId:context.scopeId,tabId:owner.id,key:context.key,
      storeKey:context.storeKey,patchKeys:patchKeys.slice(),reason,canonicalCommitted:true});
    return true;
  }

  function recordStyleUndo(node, prevSnapshot, nextSnapshot, meta){
    if(!node){ return; }
    const manager = Shared.undoManager || undoManager;
    if(!manager || typeof manager.record !== 'function'){ return; }
    const storeContext = meta?.storeContext || resolveStoreContext(node);
    const scope = inferUndoScopeForNode(node);
    const label = `font-controls:${describeUndoTarget(node, meta)}`;
    const prevClone = prevSnapshot ? { ...prevSnapshot } : null;
    const nextClone = nextSnapshot ? { ...nextSnapshot } : null;
    const hasPrevStoreStyle = Object.prototype.hasOwnProperty.call(meta || {}, 'prevStoreStyle');
    const hasNextStoreStyle = Object.prototype.hasOwnProperty.call(meta || {}, 'nextStoreStyle');
    const prevStoreClone = hasPrevStoreStyle ? cloneStyleSnapshot(meta.prevStoreStyle) : prevClone;
    const nextStoreClone = hasNextStoreStyle ? cloneStyleSnapshot(meta.nextStoreStyle) : nextClone;
    const patchKeys = Array.isArray(meta?.patchKeys) && meta.patchKeys.length ? meta.patchKeys.slice() : STYLE_KEYS;
    const isBulkScopeUndo = isBulkStoreKey(storeContext.storeKey);
    const isWholeScopeUndo = isBulkScopeUndo || meta?.captureWholeScope === true;
    const prevScopeStyles = isWholeScopeUndo ? cloneScopeStylesSnapshot(meta?.prevScopeStyles) : null;
    const nextScopeStyles = isWholeScopeUndo ? cloneScopeStylesSnapshot(meta?.nextScopeStyles) : null;
    if(isWholeScopeUndo ? JSON.stringify(prevScopeStyles) === JSON.stringify(nextScopeStyles)
      : stylesAreEqual(prevStoreClone,nextStoreClone)) return;
    const occurrenceModel = Shared.datasetPresentation?.legendOccurrences;
    const isSourceFont=key=>!!occurrenceModel?.parseFontKey(key)||!!Shared.linkedDatasets?.isGroupedRoleFontKey?.(key);
    const sourceHistory = isWholeScopeUndo
      ? [...new Set([...Object.keys(prevScopeStyles || {}), ...Object.keys(nextScopeStyles || {})])]
        .some(key=>isSourceFont(key) && JSON.stringify(prevScopeStyles?.[key]) !== JSON.stringify(nextScopeStyles?.[key]))
      : isSourceFont(resolveTokenFromStoreKey(storeContext.storeKey));
    if(Shared.textBlock?.isTitleRole(node.dataset?.fontRole) === true){
      const editTabId = storeContext.tabId || normalizeTabId(node.dataset?.fontTabId);
      Shared.checkpointInlineTitleEditForTab?.(editTabId, 'font-command');
    }
    // XY graph font history owns the canonical font map, not a detached SVG
    // node or a subsequent component-specific dirty capture. Replay only the
    // recorded leaves on the current accepted owner, then project its store.
    const session = global.Main?.session;
    const owner = resolveCanonicalFontOwner(storeContext);
    const token = resolveTokenFromStoreKey(storeContext.storeKey);
    const selectionEndpoint = style => style ? {[token]:style} : undefined;
    const from = isWholeScopeUndo ? prevScopeStyles || undefined : selectionEndpoint(prevStoreClone);
    const to = isWholeScopeUndo ? nextScopeStyles || undefined : selectionEndpoint(nextStoreClone);
    const replayOwnerFonts = (before,after) => {
      const presentation = manager.presentation;
      const receipt = presentation.captureOwner(owner);
      if(receipt?.session !== session || !presentation.current(receipt) || !receipt.payload?.config) return manager.BLOCKED;
      const changedKeys=[...new Set([...Object.keys(before||{}),...Object.keys(after||{})])]
        .filter(key=>JSON.stringify(before?.[key])!==JSON.stringify(after?.[key]));
      if(!admitsOwnerFontKeys(owner,changedKeys)) return manager.BLOCKED;
      const styles = Shared.styleUndo.replayOwnedStyleSnapshot(receipt.payload.config.fontStyles,before,after);
      if(!commitOwnerFontStyles(receipt,storeContext,styles,patchKeys,'font-style-history')) return manager.BLOCKED;
      if(node === currentTarget){ syncPanelStateFromTarget(); updatePreviewFromInputs(); }
      return true;
    };
    const applyScopeStyles = (before, after) => {
      if(!isWholeScopeUndo || !storeContext.scopeId){
        return false;
      }
      const current = exportScopeStyles(storeContext.scopeId, {tabId:storeContext.tabId || null});
      const styles = Shared.styleUndo.replayOwnedStyleSnapshot(current || undefined,before || undefined,after || undefined);
      importScopeStyles(storeContext.scopeId, styles || null, {
        tabId: storeContext.tabId || null,
        prune: true,
        broadcast: true,
        patchKeys
      });
      dispatchStyleChanged({
        scopeId: storeContext.scopeId,
        tabId: storeContext.tabId || null,
        key: storeContext.key || null,
        storeKey: storeContext.storeKey || null,
        patchKeys: patchKeys.slice(),
        reason: 'font-style-history'
      });
      if(node === currentTarget){
        syncPanelStateFromTarget();
        updatePreviewFromInputs();
      }
      return true;
    };
    Shared.styleUndo.recordCommand({
      manager,
      label,
      scope,
      tabId:storeContext.tabId,
      sourceHistory,
      undo: () => {
        if(owner) return replayOwnerFonts(to,from);
        if(!applyScopeStyles(nextScopeStyles,prevScopeStyles)){
          applyStyleSnapshot(node, prevClone, { storeContext, storeSnapshot: prevStoreClone, patchKeys });
        }
        logDebug('undo applied for style change', { label, scope });
      },
      redo: () => {
        if(owner) return replayOwnerFonts(from,to);
        if(!applyScopeStyles(prevScopeStyles,nextScopeStyles)){
          applyStyleSnapshot(node, nextClone, { storeContext, storeSnapshot: nextStoreClone, patchKeys });
        }
        logDebug('redo applied for style change', { label, scope });
      }
    });
    logDebug('undo entry recorded', { label, scope });
  }

  function getInlineState(target){
    if(!target){ return null; }
    try {
      return target.__inlineEditState || null;
    } catch(err){
      console.warn('fontControls inline state access error', err);
      return null;
    }
  }

  function isInlineEditingActive(target){
    const inlineState = getInlineState(target);
    if(!inlineState){ return false; }
    const overlayAttached = inlineState.overlay && inlineState.overlay.isConnected;
    const inputActive = inlineState.input && inlineState.input.isConnected;
    const hasSelectionApi = typeof inlineState.describeSelection === 'function';
    const active = !!(overlayAttached || inputActive || hasSelectionApi);
    if(active){
      logDebug('inline editing detected for close guard', {
        overlayAttached,
        inputActive,
        hasSelectionApi
      });
    }
    return active;
  }

  function scopePreferenceKey(scopeId){
    return scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
  }

  function normalizeTabId(raw){
    if(raw == null){ return null; }
    const trimmed = String(raw).trim();
    return trimmed ? trimmed : null;
  }

  function resolveActiveWorkspaceTabId(){
    try{
      const hot = Shared.hot || global.Shared?.hot;
      if(hot && typeof hot.resolveActiveTabId === 'function'){
        const fromHot = normalizeTabId(hot.resolveActiveTabId());
        if(fromHot){ return fromHot; }
      }
    }catch(err){
      logDebug('resolveActiveWorkspaceTabId hot resolver failed', { error: err?.message || String(err) });
    }
    try{
      const mainSession = global.Main?.session || null;
      if(mainSession && typeof mainSession.getActiveTab === 'function'){
        const active = mainSession.getActiveTab();
        const fromSession = normalizeTabId(active?.id);
        if(fromSession){ return fromSession; }
      }
    }catch(err){
      logDebug('resolveActiveWorkspaceTabId session resolver failed', { error: err?.message || String(err) });
    }
    try{
      const doc = global.document;
      if(doc && typeof doc.querySelector === 'function'){
        const activeBtn = doc.querySelector('.workspace-tab.is-active[data-tab-id]');
        const fromDom = normalizeTabId(activeBtn?.dataset?.tabId);
        if(fromDom){ return fromDom; }
      }
    }catch(err){
      logDebug('resolveActiveWorkspaceTabId dom resolver failed', { error: err?.message || String(err) });
    }
    return null;
  }

  function sanitizeTabToken(tabId){
    if(!tabId){ return null; }
    return sanitizeStoreToken(tabId);
  }

  function ensureFontControlBuckets(state){
    if(!state || typeof state !== 'object'){
      return null;
    }
    if(!state.scopeModes || typeof state.scopeModes !== 'object'){
      state.scopeModes = Object.create(null);
    }
    if(!state.styles || typeof state.styles !== 'object'){
      state.styles = Object.create(null);
    }
    return state;
  }

  function getFontControlStateByTabToken(tabToken, options = {}){
    const token = sanitizeTabToken(tabToken);
    if(!token){
      return ensureFontControlBuckets(fontControlsGlobalFallbackState);
    }
    const workspaceTabs = Shared.workspaceTabs || null;
    if(workspaceTabs){
      const state = options.create === false
        ? workspaceTabs.getSharedControlState?.(token, FONT_CONTROLS_STATE_KEY, {
            tabId: token,
            controlKey: FONT_CONTROLS_STATE_KEY,
            reason: options.reason || 'font-controls-read-state',
            strictTabOwnership: true
          })
        : workspaceTabs.ensureSharedControlState?.(token, FONT_CONTROLS_STATE_KEY, {
            tabId: token,
            controlKey: FONT_CONTROLS_STATE_KEY,
            reason: options.reason || 'font-controls-ensure-state',
            strictTabOwnership: true
          });
      return ensureFontControlBuckets(state);
    }
    if(options.create === false){
      return ensureFontControlBuckets(fontControlsStateFallbackByTab.get(token) || null);
    }
    let fallbackState = fontControlsStateFallbackByTab.get(token) || null;
    if(!fallbackState || typeof fallbackState !== 'object'){
      fallbackState = {};
      fontControlsStateFallbackByTab.set(token, fallbackState);
    }
    return ensureFontControlBuckets(fallbackState);
  }

  function resolveTabTokenFromStoreKey(storeKey){
    const text = String(storeKey || '');
    const marker = `::${TAB_SCOPE_TOKEN_PREFIX}`;
    const start = text.indexOf(marker);
    if(start < 0){ return null; }
    const rest = text.slice(start + marker.length);
    const end = rest.indexOf('::');
    return sanitizeTabToken(end >= 0 ? rest.slice(0, end) : rest);
  }

  function getFontControlStateForStoreKey(storeKey, options = {}){
    const tabToken = resolveTabTokenFromStoreKey(storeKey) || sanitizeTabToken(options.tabId || options.workspaceTabId || null);
    return getFontControlStateByTabToken(tabToken, options);
  }

  function getStoredStyle(storeKey, options = {}){
    const state = getFontControlStateForStoreKey(storeKey, { ...options, create: false, reason: options.reason || 'font-style-read' });
    return state?.styles?.[storeKey] || null;
  }



  function setStoredStyle(storeKey, style, options = {}){
    const state = getFontControlStateForStoreKey(storeKey, { ...options, create: true, reason: options.reason || 'font-style-write' });
    if(!state){ return false; }
    const snapshot = cloneStyleSnapshot(style);
    if(snapshot){
      state.styles[storeKey] = snapshot;
    }else{
      delete state.styles[storeKey];
    }
    return true;
  }

  function deleteStoredStyle(storeKey, options = {}){
    const state = getFontControlStateForStoreKey(storeKey, { ...options, create: false, reason: options.reason || 'font-style-delete' });
    if(!state?.styles){ return false; }
    if(Object.prototype.hasOwnProperty.call(state.styles, storeKey)){
      delete state.styles[storeKey];
      return true;
    }
    return false;
  }

  function forEachStoredStyle(tabToken, callback, options = {}){
    const state = getFontControlStateByTabToken(tabToken, { create: false, reason: options.reason || 'font-style-iterate' });
    const styles = state?.styles || null;
    if(!styles || typeof callback !== 'function'){ return; }
    Object.keys(styles).forEach(storeKey => callback(styles[storeKey], storeKey));
  }

  function resolveStoreTabToken(options){
    const opts = options || {};
    const node = opts.node || opts.target || null;
    const datasetTab = normalizeTabId(node?.dataset?.fontTabId || node?.dataset?.tabId || null);
    const explicitTab = normalizeTabId(opts.tabId || opts.workspaceTabId || null);
    const activeTab = resolveActiveWorkspaceTabId();
    return sanitizeTabToken(explicitTab || datasetTab || activeTab || null);
  }

  function getScopeMode(scopeId, options){
    const key = scopePreferenceKey(scopeId || currentScope);
    const tabToken = resolveStoreTabToken(options || { target: currentTarget || activeHost || panelEl || null });
    const state = getFontControlStateByTabToken(tabToken, { create: false, reason: 'font-scope-mode-read' });
    return state?.scopeModes?.[key] || FONT_SCOPE_SELECTION;
  }

  function setScopeMode(scopeId, mode, options){
    const normalized = mode === FONT_SCOPE_GRAPH
      ? FONT_SCOPE_GRAPH
      : (mode === FONT_SCOPE_LABELS
          ? FONT_SCOPE_LABELS
          : (mode === FONT_SCOPE_LEGEND
              ? FONT_SCOPE_LEGEND
              : (mode === FONT_SCOPE_SCALE
                  ? FONT_SCOPE_SCALE
                  : (mode === FONT_SCOPE_COLLECTION ? FONT_SCOPE_COLLECTION : FONT_SCOPE_SELECTION))));
    activeScopeMode = normalized;
    const key = scopePreferenceKey(scopeId || currentScope);
    const tabToken = resolveStoreTabToken(options || { target: currentTarget || activeHost || panelEl || null });
    const state = getFontControlStateByTabToken(tabToken, { create: true, reason: 'font-scope-mode-write' });
    if(state){
      state.scopeModes[key] = normalized;
    }
    logDebug('fontControls scope mode stored', { scopeId: scopeId || currentScope || null, key, tabToken: tabToken || null, mode: normalized });
    if(scopeSelectEl && scopeSelectEl.value !== normalized){
      scopeSelectEl.value = normalized;
    }
    if(panelEl){
      panelEl.dataset.scopeMode = normalized;
    }
    refreshScopeFooter();
    updatePanelContext();
  }

  function syncScopeModeForCurrentTarget(requestedMode){
    const targetCollection = normalizeFontCollection(
      currentTarget?.dataset?.fontCollection,
      currentTarget?.dataset?.fontRole
    );
    const supportsLabelsScope = targetCollection === 'labels';
    const supportsLegendScope = targetCollection === 'legend';
    const supportsScaleScope = targetCollection === 'scale';
    const customCollection = targetCollection
      && !supportsLabelsScope
      && !supportsLegendScope
      && !supportsScaleScope
      ? targetCollection
      : null;
    if(scopeLabelsOptionEl){
      scopeLabelsOptionEl.disabled = !supportsLabelsScope;
      scopeLabelsOptionEl.hidden = !supportsLabelsScope;
    }
    if(scopeLegendOptionEl){
      scopeLegendOptionEl.disabled = !supportsLegendScope;
      scopeLegendOptionEl.hidden = !supportsLegendScope;
    }
    if(scopeScaleOptionEl){
      scopeScaleOptionEl.disabled = !supportsScaleScope;
      scopeScaleOptionEl.hidden = !supportsScaleScope;
    }
    if(scopeCollectionOptionEl){
      scopeCollectionOptionEl.disabled = !customCollection;
      scopeCollectionOptionEl.hidden = !customCollection;
      scopeCollectionOptionEl.textContent = customCollection
        ? (currentTarget?.dataset?.fontCollectionLabel || humanizeToken(customCollection) || 'Collection')
        : 'Collection';
    }
    const storedMode = getScopeMode(currentScope, { target: currentTarget || activeHost || panelEl || null });
    const requested = requestedMode === FONT_SCOPE_GRAPH
      || requestedMode === FONT_SCOPE_LABELS
      || requestedMode === FONT_SCOPE_LEGEND
      || requestedMode === FONT_SCOPE_SCALE
      || requestedMode === FONT_SCOPE_COLLECTION
      || requestedMode === FONT_SCOPE_SELECTION
      ? requestedMode
      : null;
    const requestedIsSupported = requested === FONT_SCOPE_COLLECTION
      ? !!customCollection
      : requested === FONT_SCOPE_LABELS
        ? supportsLabelsScope
        : requested === FONT_SCOPE_LEGEND
          ? supportsLegendScope
          : requested === FONT_SCOPE_SCALE
            ? supportsScaleScope
            : !!requested;
    const mode = requested && requestedIsSupported
      ? requested
      : (supportsLegendScope || supportsScaleScope
      ? (supportsLegendScope ? FONT_SCOPE_LEGEND : FONT_SCOPE_SCALE)
      : ((storedMode === FONT_SCOPE_LABELS && !supportsLabelsScope)
          || (storedMode === FONT_SCOPE_LEGEND && !supportsLegendScope)
          || (storedMode === FONT_SCOPE_SCALE && !supportsScaleScope)
          || (storedMode === FONT_SCOPE_COLLECTION && !customCollection)
        ? FONT_SCOPE_SELECTION
        : storedMode));
    activeScopeMode = mode;
    if(scopeSelectEl){
      scopeSelectEl.value = mode;
    }
    if(panelEl){
      panelEl.dataset.scopeMode = mode;
    }
    refreshScopeFooter();
    return mode;
  }

  function isGraphScopeMode(){
    return activeScopeMode === FONT_SCOPE_GRAPH;
  }

  function isLabelsScopeMode(){
    return activeScopeMode === FONT_SCOPE_LABELS;
  }

  function isLegendScopeMode(){
    return activeScopeMode === FONT_SCOPE_LEGEND;
  }

  function isScaleScopeMode(){
    return activeScopeMode === FONT_SCOPE_SCALE;
  }

  function isCollectionScopeMode(){
    return activeScopeMode === FONT_SCOPE_COLLECTION;
  }

  function resolveStoreContext(target, options){
    const dataset = target?.dataset || {};
    const scopeId = options?.scopeId ?? dataset.fontScope ?? currentScope ?? null;
    const key = options?.key ?? dataset.fontKey ?? currentKey ?? null;
    const mode = options?.mode || (
      target === currentTarget && scopeId === currentScope
        ? activeScopeMode
        : getScopeMode(scopeId, { target })
    );
    const tabId = options?.tabId ?? dataset.fontTabId ?? null;
    if(mode === FONT_SCOPE_GRAPH){
      return {
        scopeId,
        key: GRAPH_SCOPE_TOKEN,
        tabId,
        mode,
        storeKey: buildStoreKey(scopeId, GRAPH_SCOPE_TOKEN, { target, tabId })
      };
    }
    if(mode === FONT_SCOPE_LABELS){
      return {
        scopeId,
        key: LABELS_SCOPE_TOKEN,
        tabId,
        mode,
        storeKey: buildStoreKey(scopeId, LABELS_SCOPE_TOKEN, { target, tabId })
      };
    }
    if(mode === FONT_SCOPE_LEGEND){
      return {
        scopeId,
        key: LEGEND_SCOPE_TOKEN,
        tabId,
        mode,
        storeKey: buildStoreKey(scopeId, LEGEND_SCOPE_TOKEN, { target, tabId })
      };
    }
    if(mode === FONT_SCOPE_SCALE){
      return {
        scopeId,
        key: SCALE_SCOPE_TOKEN,
        tabId,
        mode,
        storeKey: buildStoreKey(scopeId, SCALE_SCOPE_TOKEN, { target, tabId })
      };
    }
    if(mode === FONT_SCOPE_COLLECTION){
      const collection = normalizeFontCollection(dataset.fontCollection, dataset.fontRole);
      const collectionToken = fontCollectionStoreToken(collection);
      if(collectionToken && ![LABELS_SCOPE_TOKEN, LEGEND_SCOPE_TOKEN, SCALE_SCOPE_TOKEN].includes(collectionToken)){
        return {
          scopeId,
          key: collectionToken,
          collection,
          tabId,
          mode,
          storeKey: buildStoreKey(scopeId, collectionToken, { target, tabId })
        };
      }
    }
    return {
      scopeId,
      key,
      tabId,
      mode: FONT_SCOPE_SELECTION,
      storeKey: buildStoreKey(scopeId, key, { target, tabId })
    };
  }

  function handleInlineSelectionPatch(patch, meta){
    if(!currentTarget){ return { handled: false }; }
    if(isGraphScopeMode() || isLabelsScopeMode() || isLegendScopeMode() || isScaleScopeMode() || isCollectionScopeMode()){
      logDebug('inline selection patch skipped (bulk scope active)', {
        meta,
        patchKeys: Object.keys(patch || {})
      });
      return { handled: false };
    }
    if(isContentEditableTarget(currentTarget)){
      const contentEditableResult = applyContentEditableSelectionPatch(currentTarget, patch || {}, meta);
      if(contentEditableResult.handled){
        return contentEditableResult;
      }
    }
    const inlineState = getInlineState(currentTarget);
    if(!inlineState){ return { handled: false }; }
    if(typeof inlineState.describeSelection === 'function'){
      const selectionInfo = inlineState.describeSelection();
      if(!selectionInfo?.hasSelection){
        return { handled: false };
      }
      if(selectionInfo.isFullRange){
        logDebug('inline selection full range detected', {
          meta,
          length: selectionInfo.length
        });
      }
    }
    if(typeof inlineState.applyStylePatchToSelection === 'function'){
      const result = inlineState.applyStylePatchToSelection(patch || {});
      if(result?.handled){
        logDebug('inline selection patch applied', {
          meta,
          patchKeys: Object.keys(patch || {})
        });
        return {
          handled: true,
          partial: !!result.partial,
          entire: !!result.entire
        };
      }
      if(result?.entire){
        return { handled: false, entire: true };
      }
    }
    return { handled: false };
  }

  function logDebug(label, payload){
    if(typeof Shared.isDebugEnabled !== 'function' || !Shared.isDebugEnabled()){
      return;
    }
    const message = `Debug: fontControls ${label}`;
    if(typeof Shared.debug === 'function'){
      Shared.debug(message, payload);
      return;
    }
    try {
      console.debug(message, payload); // Debug: font control trace
    } catch(_err) {
      // Logging failures should never break execution.
    }
  }

  function ensureComboMeasureElement(doc){
    const referenceDoc = doc || global.document;
    if(!referenceDoc){ return null; }
    if(comboMeasureEl && comboMeasureEl.ownerDocument !== referenceDoc){
      if(comboMeasureEl.remove){ comboMeasureEl.remove(); }
      comboMeasureEl = null;
    }
    if(comboMeasureEl && comboMeasureEl.isConnected){ return comboMeasureEl; }
    comboMeasureEl = referenceDoc.createElement('span');
    comboMeasureEl.className = 'font-controls-panel__combo-measure';
    comboMeasureEl.setAttribute('aria-hidden', 'true');
    if(referenceDoc.body){ referenceDoc.body.appendChild(comboMeasureEl); }
    logDebug('combo measure ready', {});
    return comboMeasureEl;
  }

  function computeComboFieldWidth(){
    if(!fontInput){ return lastKnownComboWidth || 0; }
    const doc = fontInput.ownerDocument || global.document;
    if(!doc){ return lastKnownComboWidth || 0; }
    const measure = ensureComboMeasureElement(doc);
    if(!measure){ return lastKnownComboWidth || 0; }
    if(!measure.isConnected && doc.body){
      doc.body.appendChild(measure);
    }
    const view = doc.defaultView || global;
    const computed = typeof view.getComputedStyle === 'function' ? view.getComputedStyle(fontInput) : null;
    if(!computed){ return lastKnownComboWidth || 0; }
    measure.style.fontFamily = computed.fontFamily;
    measure.style.fontSize = computed.fontSize;
    measure.style.fontWeight = computed.fontWeight;
    measure.style.fontStyle = computed.fontStyle;
    measure.style.letterSpacing = computed.letterSpacing;
    measure.style.fontVariant = computed.fontVariant;
    measure.style.textTransform = computed.textTransform;
    let maxTextWidth = 0;
    const seen = new Set();
    const recordLabel = (raw) => {
      const label = (raw || '').trim();
      if(!label || seen.has(label)){ return; }
      seen.add(label);
      measure.textContent = label;
      const rect = measure.getBoundingClientRect();
      if(rect.width > maxTextWidth){
        maxTextWidth = rect.width;
      }
    };
    if(fontMenuPopup){
      const buttons = fontMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
      buttons.forEach(btn => recordLabel(btn.dataset?.label || btn.textContent || ''));
    }
    if(fontDatalist){
      const options = fontDatalist.querySelectorAll('option');
      options.forEach(opt => recordLabel(opt.label || opt.value || ''));
    }
    if(!seen.size){
      recordLabel(fontInput.placeholder || '');
    }
    measure.textContent = '';
    const paddingLeft = parseFloat(computed.paddingLeft) || 0;
    const paddingRight = parseFloat(computed.paddingRight) || 0;
    const borderLeft = parseFloat(computed.borderLeftWidth) || 0;
    const borderRight = parseFloat(computed.borderRightWidth) || 0;
    const total = maxTextWidth + paddingLeft + paddingRight + borderLeft + borderRight;
    if(total > 0){
      lastKnownComboWidth = Math.ceil(total);
    }
    logDebug('combo width measured', {
      width: lastKnownComboWidth,
      candidates: seen.size
    });
    return lastKnownComboWidth;
  }

  function resolveFormatRowWidth(){
    if(!formatButtonsRow){ return lastKnownFormatWidth || 0; }
    const rect = formatButtonsRow.getBoundingClientRect();
    if(rect.width > 0){
      lastKnownFormatWidth = Math.ceil(rect.width);
      logDebug('format row width measured', { width: lastKnownFormatWidth });
      return lastKnownFormatWidth;
    }
    const doc = formatButtonsRow.ownerDocument || global.document;
    if(!doc){ return lastKnownFormatWidth || 0; }
    const view = doc.defaultView || global;
    const computed = typeof view.getComputedStyle === 'function' ? view.getComputedStyle(formatButtonsRow) : null;
    const gap = computed ? (parseFloat(computed.gap) || 0) : 0;
    const child = formatButtonsRow.querySelector('.font-controls-panel__format-button');
    let buttonWidth = 0;
    if(child){
      const buttonRect = child.getBoundingClientRect();
      if(buttonRect.width > 0){
        buttonWidth = buttonRect.width;
      } else if(computed && typeof view.getComputedStyle === 'function'){
        const childStyle = view.getComputedStyle(child);
        buttonWidth = parseFloat(childStyle.width) || 34;
      } else {
        buttonWidth = 34;
      }
    }
    const count = formatButtonsRow.children ? formatButtonsRow.children.length : 0;
    if(count && buttonWidth){
      const computedWidth = (buttonWidth * count) + Math.max(0, count - 1) * gap;
      lastKnownFormatWidth = Math.ceil(computedWidth);
      logDebug('format row fallback width', {
        width: lastKnownFormatWidth,
        count,
        gap,
        buttonWidth
      });
    }
    return lastKnownFormatWidth || 0;
  }

  function applyFontToolbarWidth(reason){
    const comboWidth = computeComboFieldWidth();
    const formatWidth = resolveFormatRowWidth();
    const fieldWidth = Math.max(comboWidth || 0, formatWidth || 0);
    if(fieldWidth && fontComboWrapper && fontInput){
      const px = `${fieldWidth}px`;
      fontComboWrapper.style.minWidth = px;
      fontComboWrapper.style.maxWidth = px;
      fontComboWrapper.style.width = px;
    }
    logDebug('toolbar width sync applied', {
      reason,
      panelOpen: panelEl ? panelEl.dataset.open : '0',
      fieldWidth
    });
  }

  function scheduleFontToolbarWidthSync(reason){
    if(widthSyncPending){ return; }
    widthSyncPending = true;
    const scheduler = typeof global.requestAnimationFrame === 'function'
      ? global.requestAnimationFrame.bind(global)
      : (cb) => { return global.setTimeout(cb, 16); };
    scheduler(() => {
      widthSyncPending = false;
      applyFontToolbarWidth(reason);
    });
    logDebug('toolbar width sync scheduled', { reason });
  }

  function ensurePlacementMonitoring(){
    if(placementMonitoringAttached){ return; }
    placementMonitoringAttached = true;
    logDebug('viewport monitoring skipped; toolbar anchored', { anchored: true });
  }

  function updateFloatingState(trigger){
    if(!panelEl || panelEl.dataset.open !== '1'){ return; }
    const hostScope = activeHost?.dataset?.fontToolbarScope || null;
    logDebug('anchored toolbar check', { trigger, hostScope });
  }

  function exitFloatingMode(meta){
    if(!panelEl){ return; }
    panelEl.style.removeProperty('transform');
    panelEl.style.removeProperty('left');
    panelEl.style.removeProperty('top');
    logDebug('floating mode exited', {
      trigger: meta?.trigger || 'close',
      anchored: !!activeHost
    });
  }

  function clampFontSizeDuringInput(value){
    if(value === null || typeof value === 'undefined'){ return ''; }
    const raw = String(value);
    const sanitized = raw.replace(/[^0-9.]/g, '');
    const segments = sanitized.split('.');
    const integerPart = segments.shift() || '';
    const decimalPart = segments.join('');
    const hadDot = sanitized.includes('.');
    const endsWithDot = sanitized.endsWith('.');
    let result = integerPart;
    if(decimalPart){
      result += `.${decimalPart}`;
    } else if(hadDot && endsWithDot && integerPart){
      result += '.';
    }
    if(result !== raw){
      logDebug('font size input clamped', { raw, result });
    }
    return result;
  }

  function formatFontSizeToken(value){
    if(value === null || typeof value === 'undefined'){ return ''; }
    const trimmed = String(value).trim();
    if(!trimmed){ return ''; }
    const numeric = parseFloat(trimmed);
    if(!Number.isFinite(numeric)){ return trimmed; }
    return String(numeric);
  }

  function pxToPt(px){
    const n = Number(px);
    if(!Number.isFinite(n)) return null;
    return n * 0.75; // 1px = 0.75pt (96px == 72pt)
  }

  function ptToPx(pt){
    const n = Number(pt);
    if(!Number.isFinite(n)) return null;
    return n * (96/72); // 1pt = 1.333333...px
  }

  function normalizeFontSizeValue(value, meta){
    const raw = String(value ?? '').trim();
    const numeric = Number(raw);
    const fixed = raw && Number.isFinite(numeric) ? String(numeric) : '';
    if(!fixed){ return ''; }
    logDebug('font size normalized', {
      raw: value,
      rounded: fixed,
      source: meta?.source || 'normalize'
    });
    return fixed;
  }

  function resolveToolbarHost(scopeId){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.resolveHost === 'function'){
      const sharedHost = toolbarApi.resolveHost(scopeId);
      if(sharedHost){
        toolbarHostMap.set(scopeId || FONT_CONTROLS_DEFAULT_SCOPE, sharedHost);
        return sharedHost;
      }
    }
    if(!global.document){ return null; }
    const doc = global.document;
    const key = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    if(toolbarHostMap.has(key)){
      return toolbarHostMap.get(key);
    }
    const preferredAnchorId = scopeId ? `${scopeId}FontHost` : null;
    let button = null;
    if(preferredAnchorId){
      const preferredAnchor = doc.getElementById(preferredAnchorId);
      if(preferredAnchor){
        button = preferredAnchor;
        logDebug('resolveToolbarHost preferred anchor match', { scopeId: key, anchorId: preferredAnchorId });
      }
    }
    const buttonId = !button && scopeId ? `${scopeId}LoadExample` : null;
    if(!button && buttonId){
      button = doc.getElementById(buttonId);
    }
    if(!button && scopeId){
      const fallbackIds = [];
      if(scopeId === 'venn'){ fallbackIds.push('sample'); }
      fallbackIds.push(`${scopeId}Example`, `${scopeId}Sample`, `${scopeId}FontHost`);
      for(let i = 0; i < fallbackIds.length && !button; i += 1){
        const candidateId = fallbackIds[i];
        if(!candidateId){ continue; }
        const candidate = doc.getElementById(candidateId);
        if(candidate){
          button = candidate;
          logDebug('resolveToolbarHost fallback match', { scopeId: key, candidateId });
        }
      }
    }
    if(!button && scopeId){
      const dataHost = doc.querySelector(`[data-font-toolbar-scope="${key}"]`);
      if(dataHost){
        button = dataHost;
        logDebug('resolveToolbarHost data attribute host match', { scopeId: key });
      }
    }
    if(!button){
      logDebug('resolveToolbarHost missing button', { scopeId: key, buttonId });
      return null;
    }
    const host = doc.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = key;
    host.style.display = 'none';
    button.insertAdjacentElement('afterend', host);
    toolbarHostMap.set(key, host);
    logDebug('toolbar host created', { scopeId: key, buttonId });
    return host;
  }

  function updateDockActiveState(host, shouldActivate){
    if(!host || !host.parentElement){ return; }
    const dock = host.parentElement;
    if(!dock.classList || !dock.classList.contains('workspace-toolbar__dock')){ return; }
    if(shouldActivate){
      dock.classList.add('workspace-toolbar__dock--active');
      return;
    }
    const hasVisibleHost = dock.querySelector('.font-toolbar-host.font-toolbar-host--visible');
    if(!hasVisibleHost){
      dock.classList.remove('workspace-toolbar__dock--active');
    }
  }

  function showToolbarHost(host){
    if(!host){ return; }
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host);
      logDebug('toolbar host shown', { scopeId: host.dataset?.fontToolbarScope || null, via: 'workspaceToolbar' });
      return;
    }
    try{
      Array.from(host.classList || []).forEach(cls => {
        if(typeof cls === 'string' && cls.indexOf('font-toolbar-host--') === 0 && cls !== 'font-toolbar-host--visible'){
          host.classList.remove(cls);
        }
      });
      host.style.removeProperty('grid-auto-flow');
      host.style.removeProperty('grid-auto-columns');
      host.style.removeProperty('column-gap');
      host.style.removeProperty('row-gap');
      host.style.removeProperty('align-items');
      host.style.removeProperty('justify-content');
      host.style.removeProperty('overflow-x');
      host.style.removeProperty('overflow-y');
    }catch(e){}
    host.style.display = 'block';
    host.classList.add('font-toolbar-host--visible');
    updateDockActiveState(host, true);
    logDebug('toolbar host shown', { scopeId: host.dataset?.fontToolbarScope || null });
  }

  function hideToolbarHost(host){
    if(!host){ return; }
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.hideHost === 'function'){
      toolbarApi.hideHost(host);
      logDebug('toolbar host hidden', { scopeId: host.dataset?.fontToolbarScope || null, via: 'workspaceToolbar' });
      return;
    }
    try{
      Array.from(host.classList || []).forEach(cls => {
        if(typeof cls === 'string' && cls.indexOf('font-toolbar-host--') === 0){
          host.classList.remove(cls);
        }
      });
    }catch(e){
      host.classList.remove('font-toolbar-host--visible');
    }
    host.style.display = 'none';
    host.style.removeProperty('grid-auto-flow');
    host.style.removeProperty('grid-auto-columns');
    host.style.removeProperty('column-gap');
    host.style.removeProperty('row-gap');
    host.style.removeProperty('align-items');
    host.style.removeProperty('justify-content');
    host.style.removeProperty('overflow-x');
    host.style.removeProperty('overflow-y');
    host.style.removeProperty('min-width');
    host.style.removeProperty('max-width');
    host.style.removeProperty('width');
    const dock = host.closest('.workspace-toolbar__dock');
    if(dock){
      dock.style.removeProperty('min-width');
      dock.style.removeProperty('max-width');
      dock.style.removeProperty('width');
    }
    updateDockActiveState(host, false);
    logDebug('toolbar host hidden', { scopeId: host.dataset?.fontToolbarScope || null });
  }

  // Hide all component-created toolbar hosts (do not close the singleton font panel)
  function hideComponentHosts(){
    if(!global.document) return;
    try{
      const doc = global.document;
      const hosts = Array.from(doc.querySelectorAll('.font-toolbar-host'));
      hosts.forEach(h => {
        try{
          // attempt to remove any attached doc click handlers stored on the host
          for(const k in h){
            try{
              if(k && typeof k === 'string' && (k.toLowerCase().includes('docclick') || k.toLowerCase().includes('docclickhandler'))){
                const fn = h[k];
                if(typeof fn === 'function'){
                  document.removeEventListener('click', fn);
                }
                try{ h[k] = null; }catch(e){}
              }
            }catch(e){}
          }
        }catch(e){}
        try{ hideToolbarHost(h); }catch(e){}
      });
    }catch(err){
      logDebug('hideComponentHosts error', { err: String(err) });
    }
  }

  function suppressGenericHideAll(windowMs, reason){
    const duration = Number(windowMs);
    const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
    if(safeDuration <= 0){
      hideAllSuppressedUntil = 0;
      hideAllSuppressedReason = null;
      return;
    }
    hideAllSuppressedUntil = Date.now() + safeDuration;
    hideAllSuppressedReason = reason || 'unspecified';
  }

  function rememberOpenerClickEvent(evt){
    if(!evt || typeof evt !== 'object'){
      openerClickEventRef = null;
      openerClickEventStamp = null;
      return;
    }
    openerClickEventRef = evt;
    const rawStamp = Number(evt.timeStamp);
    openerClickEventStamp = Number.isFinite(rawStamp) ? rawStamp : null;
  }

  function isOpenerClickEvent(evt){
    if(!evt || typeof evt !== 'object'){
      return false;
    }
    if(openerClickEventRef && evt === openerClickEventRef){
      openerClickEventRef = null;
      openerClickEventStamp = null;
      logDebug('panel click ignored (opener event)', {});
      return true;
    }
    const rawStamp = Number(evt.timeStamp);
    if(openerClickEventStamp !== null && Number.isFinite(rawStamp) && Math.abs(rawStamp - openerClickEventStamp) < 0.001){
      openerClickEventRef = null;
      openerClickEventStamp = null;
      logDebug('panel click ignored (opener timestamp)', { timeStamp: rawStamp });
      return true;
    }
    return false;
  }

  // Close the singleton font panel and hide component hosts
  function hideAllFormatControls(options){
    const opts = (options && typeof options === 'object') ? options : {};
    const force = options === true || opts.force === true;
    const now = Date.now();
    if(!force && panelEl?.dataset?.open === '1' && hideAllSuppressedUntil > now){
      logDebug('hideAllFormatControls suppressed', {
        remainingMs: hideAllSuppressedUntil - now,
        reason: hideAllSuppressedReason || null
      });
      return;
    }
    if(hideAllSuppressedUntil <= now){
      hideAllSuppressedUntil = 0;
      hideAllSuppressedReason = null;
    }
    try{
      // close the font controls panel
      try{ closePanel('hideAll'); }catch(e){}
      // hide any per-component toolbar hosts
      hideComponentHosts();
      // also close axis controls if present to avoid mixed toolbar UI
      try{
        const axisControls = Shared?.axisControls || (global && global.Shared && global.Shared.axisControls);
        if(axisControls && typeof axisControls.close === 'function'){
          try{ axisControls.close('hideAllFromFont'); }catch(e){}
        }
      }catch(e){}
      try{
        const significanceControls = Shared?.significanceControls || (global && global.Shared && global.Shared.significanceControls);
        if(significanceControls && typeof significanceControls.close === 'function'){
          try{ significanceControls.close('hideAllFromFont'); }catch(e){}
        }
      }catch(e){}
      try{
        const additionalLineControls = Shared?.additionalLineControls || (global && global.Shared && global.Shared.additionalLineControls);
        if(additionalLineControls && typeof additionalLineControls.close === 'function'){
          try{ additionalLineControls.close('hideAllFromFont'); }catch(e){}
        }
      }catch(e){}
      try{
        const gridControls = Shared?.gridControls || (global && global.Shared && global.Shared.gridControls);
        if(gridControls && typeof gridControls.close === 'function'){
          try{ gridControls.close('hideAllFromFont'); }catch(e){}
        }
      }catch(e){}
    }catch(err){
      logDebug('hideAllFormatControls error', { err: String(err) });
    }
  }

  function syncFontInputValue(rawValue, meta){
    if(!fontInput){ return; }
    const sanitized = (rawValue || '').replace(/"/g, '').trim();
    if(fontInput.value !== sanitized){
      fontInput.value = sanitized;
    }
    if(fontInput.hasAttribute('title')){
      fontInput.removeAttribute('title');
    }
    highlightFontMenuSelection(sanitized);
    logDebug('font input sync', {
      value: sanitized || null,
      source: meta?.source || 'sync'
    });
  }

  function getVisibleFontMenuOptions(){
    return Shared.editableCombobox?.getOptions(fontMenuPopup, '.font-controls-panel__combo-option') || [];
  }

  function getActiveFontMenuOption(){
    if(!fontMenuPopup){ return null; }
    const active = fontMenuPopup.querySelector('.font-controls-panel__combo-option--active');
    if(active && active.dataset.hidden !== '1' && !active.hidden){
      return active;
    }
    return null;
  }

  function setActiveFontMenuOption(target){
    if(!fontMenuPopup){ return; }
    const options = fontMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
    Shared.editableCombobox.setActive(fontInput, options, target, {
      expanded: fontMenuVisible,
      activeClass: 'font-controls-panel__combo-option--active'
    });
  }

  function moveFontMenuActive(delta){
    const next = Shared.editableCombobox.moveActive(
      getVisibleFontMenuOptions(),
      getActiveFontMenuOption(),
      delta
    );
    if(next){ setActiveFontMenuOption(next); }
  }

  function setFontMenuActiveEdge(edge){
    const active = Shared.editableCombobox.getEdge(getVisibleFontMenuOptions(), edge);
    if(active){ setActiveFontMenuOption(active); }
  }

  function highlightFontMenuSelection(value){
    if(!fontMenuPopup){ return; }
    const normalized = (value || '').trim().toLowerCase();
    const active = getVisibleFontMenuOptions().find(option => {
      const optionValue = (option.dataset.value || '').trim().toLowerCase();
      return optionValue === normalized && (option.dataset.value || '') === (value || '');
    });
    setActiveFontMenuOption(active || null);
  }

  function filterFontMenuOptions(query){
    if(!fontMenuPopup){ return; }
    const normalized = (query || '').trim().toLowerCase();
    const options = fontMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
    let matches = 0;
    options.forEach(option => {
      const valueText = (option.dataset.value || '').toLowerCase();
      const labelText = (option.dataset.label || '').toLowerCase();
      const keep = !normalized || option.dataset.value === '' || valueText.includes(normalized) || labelText.includes(normalized);
      option.hidden = !keep;
      option.dataset.hidden = keep ? '0' : '1';
      if(keep){
        matches += 1;
      }
    });
    if(fontMenuEmptyState){
      fontMenuEmptyState.hidden = matches > 0;
    }
    logDebug('font menu filtered', {
      query: normalized || null,
      matches
    });
  }

  function detachFontMenuDismissWatcher(){
    if(!fontMenuCloseHandler || !global.document){ return; }
    global.document.removeEventListener('pointerdown', fontMenuCloseHandler, true);
    fontMenuCloseHandler = null;
  }

  function attachFontMenuDismissWatcher(){
    if(fontMenuCloseHandler || !global.document){ return; }
    const doc = global.document;
    fontMenuCloseHandler = (evt) => {
      if(!fontMenuVisible){ return; }
      if(!fontComboWrapper){ return; }
      const target = evt.target;
      if(fontComboWrapper.contains(target)){ return; }
      closeFontMenu('outside');
    };
    doc.addEventListener('pointerdown', fontMenuCloseHandler, true);
  }

  function openFontMenu(trigger, meta){
    if(!fontMenuPopup || fontMenuVisible){ return; }
    fontMenuPopup.hidden = false;
    fontMenuPopup.classList.add('font-controls-panel__combo-menu--open');
    fontMenuVisible = true;
    if(fontMenuToggle){
      fontMenuToggle.setAttribute('aria-expanded', 'true');
    }
    if(fontInput){
      fontInput.setAttribute('aria-expanded', 'true');
    }
    // The current value can be a full CSS fallback stack, not a search query.
    // Show the complete list on open; typing still filters it through the input handler.
    filterFontMenuOptions('');
    highlightFontMenuSelection(fontInput?.value || '');
    attachFontMenuDismissWatcher();
    refreshOpenComboMenuPlacement('font-open');
    attachComboMenuViewportWatcher();
    const focusMode = meta?.focusOption || null;
    if(focusMode && fontInput){
      try {
        fontInput.focus({ preventScroll: true });
      } catch(focusErr){
        fontInput.focus();
      }
    }
    if(focusMode === 'first'){
      setFontMenuActiveEdge('first');
    } else if(focusMode === 'last'){
      setFontMenuActiveEdge('last');
    } else if(focusMode === 'active' && !getActiveFontMenuOption()){
      setFontMenuActiveEdge('first');
    }
    // Defer any local font hydration to avoid blocking menu open.
    if(typeof hydrateLocalFonts === 'function' && !meta?.skipHydrate){
      setTimeout(() => {
        try{
          hydrateLocalFonts(trigger || 'menu-open').catch(() => {});
        }catch(e){}
      }, 0);
    }
    logDebug('font menu opened', {
      trigger: trigger || 'unknown',
      focusMode
    });
  }

  function closeFontMenu(reason){
    if(!fontMenuPopup || !fontMenuVisible){ return; }
    fontMenuPopup.hidden = true;
    fontMenuPopup.classList.remove('font-controls-panel__combo-menu--open');
    fontMenuVisible = false;
    if(fontMenuToggle){
      fontMenuToggle.setAttribute('aria-expanded', 'false');
    }
    if(fontInput){
      fontInput.setAttribute('aria-expanded', 'false');
    }
    detachFontMenuDismissWatcher();
    clearComboMenuFloating(fontMenuPopup);
    if(!sizeMenuVisible){
      detachComboMenuViewportWatcher();
    }
    if(reason !== 'button-toggle'){ // keep input focus for toggle interactions
      highlightFontMenuSelection(fontInput?.value || '');
    }
    logDebug('font menu closed', {
      reason: reason || 'unknown'
    });
  }

  function toggleFontMenu(trigger, meta){
    if(fontMenuVisible){
      closeFontMenu(trigger || 'toggle');
    } else {
      openFontMenu(trigger || 'toggle', meta);
    }
  }

  function hostUsesDualToolbarLayout(){
    if(!activeHost || !activeHost.classList){ return false; }
    return Array.from(activeHost.classList).some(cls => typeof cls === 'string' && /^font-toolbar-host--.+-dual$/.test(cls));
  }

  function comboMenuRequiresFloating(anchor){
    if(hostUsesDualToolbarLayout()){
      return true;
    }
    return Shared.toolbarOverflow?.isOverflowViewport?.(anchor) === true;
  }

  function clearComboMenuFloating(popup){
    if(!popup){ return; }
    Shared.toolbarOverflow?.clearPopup?.(popup);
    popup.classList.remove('font-controls-panel__combo-menu--floating');
    if(popup.dataset && popup.dataset.fontControlsOverlay === '1'){
      delete popup.dataset.fontControlsOverlay;
    }
  }

  function applyComboMenuFloating(popup, anchor){
    if(!popup || !anchor || !comboMenuRequiresFloating(anchor)){
      clearComboMenuFloating(popup);
      return;
    }
    const isFontFamilyMenu = popup === fontMenuPopup;
    const anchorWidth = Math.ceil(anchor.getBoundingClientRect?.().width || 0);
    const positioned = Shared.toolbarOverflow?.positionPopup?.(popup, anchor, {
      align: 'start',
      offset: -1,
      minWidth: isFontFamilyMenu ? Math.max(260, anchorWidth + 40) : 80,
      matchAnchorWidth: !isFontFamilyMenu,
      maxHeight: 220,
      zIndex: 12050
    }) === true;
    if(!positioned){
      clearComboMenuFloating(popup);
      return;
    }
    popup.classList.add('font-controls-panel__combo-menu--floating');
    popup.dataset.fontControlsOverlay = '1';
  }

  function refreshOpenComboMenuPlacement(reason){
    if(fontMenuVisible){
      applyComboMenuFloating(fontMenuPopup, fontComboWrapper);
    }else{
      clearComboMenuFloating(fontMenuPopup);
    }
    if(sizeMenuVisible){
      applyComboMenuFloating(sizeMenuPopup, sizeComboWrapper);
    }else{
      clearComboMenuFloating(sizeMenuPopup);
    }
    logDebug('combo menu placement refreshed', {
      reason: reason || 'unknown',
      dualHost: hostUsesDualToolbarLayout(),
      fontOpen: fontMenuVisible,
      sizeOpen: sizeMenuVisible
    });
  }

  function detachComboMenuViewportWatcher(){
    if(!comboMenuViewportHandler || !global.removeEventListener){ return; }
    try{ global.removeEventListener('resize', comboMenuViewportHandler, true); }catch(e){}
    try{ global.removeEventListener('scroll', comboMenuViewportHandler, true); }catch(e){}
    comboMenuViewportHandler = null;
    comboMenuViewportRaf = null;
  }

  function attachComboMenuViewportWatcher(){
    if(comboMenuViewportHandler || !global.addEventListener){ return; }
    const scheduleRefresh = () => {
      if(comboMenuViewportRaf != null){ return; }
      const run = () => {
        comboMenuViewportRaf = null;
        if(!fontMenuVisible && !sizeMenuVisible){
          detachComboMenuViewportWatcher();
          return;
        }
        refreshOpenComboMenuPlacement('viewport');
      };
      if(typeof global.requestAnimationFrame === 'function'){
        comboMenuViewportRaf = global.requestAnimationFrame(run);
      }else{
        comboMenuViewportRaf = global.setTimeout(run, 16);
      }
    };
    comboMenuViewportHandler = scheduleRefresh;
    try{ global.addEventListener('resize', comboMenuViewportHandler, true); }catch(e){}
    try{ global.addEventListener('scroll', comboMenuViewportHandler, true); }catch(e){}
  }

  function detachSizeMenuDismissWatcher(){
    if(!sizeMenuCloseHandler || !global.document){ return; }
    global.document.removeEventListener('pointerdown', sizeMenuCloseHandler, true);
    sizeMenuCloseHandler = null;
  }

  function attachSizeMenuDismissWatcher(){
    if(sizeMenuCloseHandler || !global.document || !sizeComboWrapper){ return; }
    const doc = global.document;
    sizeMenuCloseHandler = (evt) => {
      if(!sizeMenuVisible){ return; }
      const target = evt.target;
      if(sizeComboWrapper.contains(target)){ return; }
      closeSizeMenu('outside');
    };
    doc.addEventListener('pointerdown', sizeMenuCloseHandler, true);
  }

  function getVisibleSizeOptions(){
    return Shared.editableCombobox?.getOptions(sizeMenuPopup, '.font-controls-panel__combo-option') || [];
  }

  function setActiveSizeMenuOption(target){
    if(!sizeMenuPopup){ return; }
    const options = sizeMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
    Shared.editableCombobox.setActive(sizeInput, options, target, {
      expanded: sizeMenuVisible,
      activeClass: 'font-controls-panel__combo-option--active'
    });
  }

  function getActiveSizeMenuOption(){
    if(!sizeMenuPopup){ return null; }
    const active = sizeMenuPopup.querySelector('.font-controls-panel__combo-option--active');
    return active && active.dataset.hidden !== '1' && !active.hidden ? active : null;
  }

  function moveSizeMenuActive(delta){
    const next = Shared.editableCombobox.moveActive(
      getVisibleSizeOptions(),
      getActiveSizeMenuOption(),
      delta
    );
    if(next){ setActiveSizeMenuOption(next); }
  }

  function setSizeMenuActiveEdge(edge){
    const active = Shared.editableCombobox.getEdge(getVisibleSizeOptions(), edge);
    if(active){ setActiveSizeMenuOption(active); }
  }

  function highlightSizeMenuSelection(value){
    if(!sizeMenuPopup){ return; }
    const normalized = formatFontSizeToken(value);
    const active = getVisibleSizeOptions().find(option => {
      const optionValue = option.dataset.value || '';
      return normalized && optionValue && formatFontSizeToken(optionValue) === normalized;
    });
    setActiveSizeMenuOption(active || null);
  }

  function openSizeMenu(trigger, meta){
    if(!sizeMenuPopup || sizeMenuVisible){ return; }
    sizeMenuPopup.hidden = false;
    sizeMenuPopup.classList.add('font-controls-panel__combo-menu--open');
    sizeMenuVisible = true;
    if(sizeMenuToggle){
      sizeMenuToggle.setAttribute('aria-expanded', 'true');
    }
    if(sizeInput){
      sizeInput.setAttribute('aria-expanded', 'true');
    }
    highlightSizeMenuSelection(sizeInput?.value || '');
    attachSizeMenuDismissWatcher();
    refreshOpenComboMenuPlacement('size-open');
    attachComboMenuViewportWatcher();
    const focusMode = meta?.focusOption || null;
    if(focusMode && sizeInput){
      try {
        sizeInput.focus({ preventScroll: true });
      } catch(focusErr){
        sizeInput.focus();
      }
    }
    if(focusMode === 'first'){
      setSizeMenuActiveEdge('first');
    } else if(focusMode === 'last'){
      setSizeMenuActiveEdge('last');
    } else if(focusMode === 'active' && !getActiveSizeMenuOption()){
      setSizeMenuActiveEdge('first');
    }
    logDebug('size menu opened', {
      trigger: trigger || 'unknown',
      focusMode
    });
  }

  function closeSizeMenu(reason){
    if(!sizeMenuPopup || !sizeMenuVisible){ return; }
    sizeMenuPopup.hidden = true;
    sizeMenuPopup.classList.remove('font-controls-panel__combo-menu--open');
    sizeMenuVisible = false;
    if(sizeMenuToggle){
      sizeMenuToggle.setAttribute('aria-expanded', 'false');
    }
    if(sizeInput){
      sizeInput.setAttribute('aria-expanded', 'false');
    }
    detachSizeMenuDismissWatcher();
    clearComboMenuFloating(sizeMenuPopup);
    if(!fontMenuVisible){
      detachComboMenuViewportWatcher();
    }
    if(reason !== 'button-toggle'){
      highlightSizeMenuSelection(sizeInput?.value || '');
    }
    logDebug('size menu closed', {
      reason: reason || 'unknown'
    });
  }

  function toggleSizeMenu(trigger, meta){
    if(sizeMenuVisible){
      closeSizeMenu(trigger || 'toggle');
    } else {
      openSizeMenu(trigger || 'toggle', meta);
    }
  }

  function humanizeToken(token){
    if(!token){ return null; }
    const cleaned = String(token)
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if(!cleaned){ return null; }
    return cleaned.replace(/\b\w/g, (char) => char.toUpperCase());
  }

  function updatePanelContext(){
    if(!targetLabelEl){ return; }
    const parts = [];
    const scopeModeLabel = isGraphScopeMode()
      ? 'Graph scope'
      : (isLabelsScopeMode()
          ? 'Labels scope'
          : (isLegendScopeMode()
              ? 'Legend scope'
              : (isScaleScopeMode()
                  ? 'Scale scope'
                  : (isCollectionScopeMode()
                      ? `${currentTarget?.dataset?.fontCollectionLabel || humanizeToken(currentTarget?.dataset?.fontCollection) || 'Collection'} scope`
                      : 'Selection scope'))));
    parts.push(scopeModeLabel);
    if(currentTarget){
      const role = humanizeToken(currentTarget.dataset?.fontRole || currentTarget.dataset?.fontKey);
      const scope = humanizeToken(currentTarget.dataset?.fontScope);
      const rawText = (currentTarget.textContent || '').trim();
      if(role){ parts.push(role); }
      if(scope && scope !== role){ parts.push(scope); }
      if(rawText){
        const snippet = rawText.length > 26 ? `${rawText.slice(0, 26)}…` : rawText;
        parts.push(`“${snippet}”`);
      }
    }
    const description = parts.length ? parts.join(' • ') : 'Select text to edit';
    targetLabelEl.textContent = description;
    logDebug('panel context refreshed', { description });
  }

  function refreshScopeFooter(){
    if(!footerEl){ return; }
    footerEl.textContent = isGraphScopeMode()
      ? 'Changes apply to all fonts in this graph.'
      : (isLabelsScopeMode()
          ? 'Changes apply to all point labels in this graph.'
          : (isLegendScopeMode()
              ? 'Changes apply to all legend text in this graph.'
              : (isScaleScopeMode()
                  ? 'Changes apply to all numeric scale text in this graph.'
                  : (isCollectionScopeMode()
                      ? `Changes apply to all ${String(currentTarget?.dataset?.fontCollectionLabel || humanizeToken(currentTarget?.dataset?.fontCollection) || 'collection').toLowerCase()} in this graph.`
                      : 'Changes apply only to the selected text.'))));
  }

  function updatePreviewText(){
    if(!previewTextEl){ return; }
    const content = (currentTarget?.textContent || '').trim();
    previewTextEl.textContent = content || 'AaBbCc 123';
    logDebug('preview text refreshed', { sample: previewTextEl.textContent });
  }

  function updatePreviewFromInputs(){
    if(!previewTextEl){ return; }
    const fontFamilyRaw = fontInput?.value?.trim() || '';
    const weightActive = boldToggle?.dataset?.active === '1';
    const italicActive = italicToggle?.dataset?.active === '1';
    const underlineActive = underlineToggle?.dataset?.active === '1';
    const subscriptActive = subscriptToggle?.dataset?.active === '1';
    const superscriptActive = superscriptToggle?.dataset?.active === '1';
    const sizeValue = sizeInput?.value?.trim();
    const colorValue = colorInput?.value || '#0f172a';
    let explicitSize = null;
    if(sizeValue){
      const numericSize = parseFloat(sizeValue);
      if(Number.isFinite(numericSize)){
        explicitSize = numericSize;
      }
    }
    let basePreviewSize = null;
    if(Number.isFinite(explicitSize)){
      const pxFromPt = ptToPx(explicitSize);
      basePreviewSize = Number.isFinite(pxFromPt) ? pxFromPt : explicitSize;
    }
    if(!Number.isFinite(basePreviewSize)){
      const computedPreview = parseFloat(global.getComputedStyle(previewTextEl).fontSize || '');
      basePreviewSize = Number.isFinite(computedPreview) ? computedPreview : 14;
    }
    const baselineMode = subscriptActive ? 'sub' : (superscriptActive ? 'super' : 'baseline');
    let appliedSize = basePreviewSize;
    if(baselineMode !== 'baseline'){
      appliedSize = Math.max(1, Math.round(basePreviewSize * SCRIPT_SCALE * 100) / 100);
    }
    previewTextEl.style.fontFamily = fontFamilyRaw || '';
    previewTextEl.style.fontWeight = weightActive ? '700' : '400';
    previewTextEl.style.fontStyle = italicActive ? 'italic' : 'normal';
    previewTextEl.style.fontSize = `${appliedSize}px`;
    previewTextEl.style.color = colorValue;
    previewTextEl.style.textDecoration = underlineActive ? 'underline' : 'none';
    previewTextEl.style.fontVariantPosition = baselineMode === 'baseline' ? 'normal' : baselineMode;
    previewTextEl.style.position = baselineMode === 'baseline' ? 'static' : 'relative';
    if(baselineMode === 'sub'){
      previewTextEl.style.top = '0.25em';
    } else if(baselineMode === 'super'){
      previewTextEl.style.top = '-0.25em';
    } else {
      previewTextEl.style.top = '0';
    }
    if(baselineMode === 'baseline'){
      previewTextEl.removeAttribute('data-baseline-shift');
    } else {
      previewTextEl.setAttribute('data-baseline-shift', baselineMode);
    }
    logDebug('preview style refreshed', {
      fontFamily: fontFamilyRaw || null,
      weightActive,
      italicActive,
      underlineActive,
      baselineMode,
      size: `${appliedSize}px`,
      color: colorValue
    });
  }

  function setToggleState(btn, active){
    if(!btn){ return; }
    const isActive = !!active;
    btn.dataset.active = isActive ? '1' : '0';
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    btn.classList.toggle('font-controls-panel__toggle--active', isActive);
  }

  function buildStoreKey(scopeId, key, options){
    const scope = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    const token = key || '__default__';
    const tabToken = resolveStoreTabToken(options);
    if(tabToken){
      return `${scope}::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}::${token}`;
    }
    return `${scope}::${token}`;
  }

  function sanitizeStoreToken(token){
    if(!token){ return '__default__'; }
    const normalized = String(token);
    return normalized.includes('::') ? normalized.replace(/::/g, '__') : normalized;
  }

  function parseColorToHex(color){
    if(!color){ return '#000000'; }
    const trimmed = String(color).trim();
    if(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)){
      if(trimmed.length === 4){
        return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
      }
      return trimmed.toLowerCase();
    }
    const normalizeRgbChannel = token => {
      if(token === undefined || token === null){ return null; }
      const raw = String(token).trim();
      if(!raw){ return null; }
      if(raw.endsWith('%')){
        const percent = Number.parseFloat(raw.slice(0, -1));
        if(!Number.isFinite(percent)){ return null; }
        return Math.max(0, Math.min(255, Math.round((percent / 100) * 255)));
      }
      const numeric = Number.parseFloat(raw);
      if(!Number.isFinite(numeric)){ return null; }
      return Math.max(0, Math.min(255, Math.round(numeric)));
    };
    const functionMatch = trimmed.match(/^rgba?\((.*)\)$/i);
    if(functionMatch){
      const body = String(functionMatch[1] || '')
        .replace(/\s*\/\s*[^,]+$/i, '')
        .trim();
      const parts = body.includes(',')
        ? body.split(',').map(part => part.trim())
        : body.split(/\s+/).map(part => part.trim());
      if(parts.length >= 3){
        const r = normalizeRgbChannel(parts[0]);
        const g = normalizeRgbChannel(parts[1]);
        const b = normalizeRgbChannel(parts[2]);
        if(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)){
          const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
          const hex = [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
          return `#${hex}`;
        }
      }
    }
    const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if(rgbMatch){
      const r = Number(rgbMatch[1]);
      const g = Number(rgbMatch[2]);
      const b = Number(rgbMatch[3]);
      const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
      const hex = [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
      return `#${hex}`;
    }
    // Fallback: attempt to resolve via a temporary element.
    try {
      const doc = global.document;
      if(!doc) return '#000000';
      const helper = doc.createElement('span');
      helper.style.color = trimmed;
      doc.body.appendChild(helper);
      const computed = String(global.getComputedStyle(helper).color || '').trim();
      doc.body.removeChild(helper);
      if(!computed || computed.toLowerCase() === trimmed.toLowerCase()){
        return '#000000';
      }
      return parseColorToHex(computed);
    } catch(resolveErr){
      logDebug('parseColor fallback error', { color, resolveErr });
      return '#000000';
    }
  }

  function syncFontColorIndicator(){
    if(colorInput && colorControlEl){
      colorControlEl.style.setProperty('--font-color-value', parseColorToHex(colorInput.value));
    }
  }

  function sanitizeLegendBorderWidth(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){ return LEGEND_FRAME_DEFAULTS.legendBorderWidth; }
    return Math.max(0, Math.min(10, Math.round(numeric * 100) / 100));
  }

  function sanitizeLegendBorderPattern(value){
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === 'dashed' || normalized === 'dotted' ? normalized : 'solid';
  }

  function sanitizeLegendBorderTransparency(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){ return LEGEND_FRAME_DEFAULTS.legendBorderTransparency; }
    return Math.max(0, Math.min(100, Math.round(numeric)));
  }

  function sanitizeLegendBorderColor(value){
    const raw = String(value || '').trim();
    if(!raw){ return LEGEND_FRAME_DEFAULTS.legendBorderColor; }
    return parseColorToHex(raw);
  }

  function normalizeLegendFrameStyle(style){
    const source = style && typeof style === 'object' ? style : {};
    return {
      legendBorderWidth: sanitizeLegendBorderWidth(source.legendBorderWidth),
      legendBorderColor: sanitizeLegendBorderColor(source.legendBorderColor || LEGEND_FRAME_DEFAULTS.legendBorderColor),
      legendBorderPattern: sanitizeLegendBorderPattern(source.legendBorderPattern),
      legendBorderTransparency: sanitizeLegendBorderTransparency(source.legendBorderTransparency)
    };
  }

  function legendFrameStylesEqual(a, b){
    const left = normalizeLegendFrameStyle(a);
    const right = normalizeLegendFrameStyle(b);
    return left.legendBorderWidth === right.legendBorderWidth
      && left.legendBorderColor === right.legendBorderColor
      && left.legendBorderPattern === right.legendBorderPattern
      && left.legendBorderTransparency === right.legendBorderTransparency;
  }

  function resolveLegendFrameGroupFromTarget(target){
    if(!target){ return null; }
    const targetCollection = normalizeFontCollection(
      target.dataset?.fontCollection,
      target.dataset?.fontRole || resolveInheritedFontDataset(target, 'fontRole')
    );
    if(targetCollection === 'scale'){ return null; }
    if(target.matches?.('[data-font-legend="1"]')){ return target; }
    const registered = target.closest?.('[data-font-legend="1"]') || null;
    if(registered){ return registered; }
    const role = target.dataset?.fontRole || resolveInheritedFontDataset(target, 'fontRole') || null;
    if(role === 'legend'){
      return target.closest?.('[data-legend-viewport-content="true"]') || null;
    }
    return null;
  }

  function resolveLegendFrameContext(group, options = {}){
    if(!group){ return null; }
    const firstText = group.querySelector?.('text[data-font-scope], text[data-font-key], text') || null;
    const scopeId = options.scopeId
      || group.dataset?.fontScope
      || firstText?.dataset?.fontScope
      || resolveInheritedFontDataset(firstText, 'fontScope')
      || null;
    if(!scopeId){ return null; }
    const explicitTabId = sanitizeTabToken(options.tabId || options.workspaceTabId || null);
    const tabId = explicitTabId || resolveStoreTabToken({
      node: firstText || group,
      tabId: group.dataset?.fontTabId
        || firstText?.dataset?.fontTabId
        || resolveInheritedFontDataset(firstText, 'fontTabId')
        || null
    });
    if(group.dataset){
      group.dataset.fontLegend = '1';
      group.dataset.fontScope = String(scopeId);
      if(tabId){ group.dataset.fontTabId = String(tabId); }
    }
    return {
      scopeId,
      tabId: tabId || null,
      storeKey: buildStoreKey(scopeId, LEGEND_FRAME_TOKEN, { target: group, tabId })
    };
  }

  function getLegendFrameStyle(context){
    if(!context?.storeKey){ return normalizeLegendFrameStyle(null); }
    const stored = getStoredStyle(context.storeKey, {
      tabId: context.tabId || null,
      reason: 'legend-frame-read'
    });
    return normalizeLegendFrameStyle(stored);
  }

  function unregisterLegendFrameGroupFromStore(group, storeKey){
    if(!group || !storeKey){ return; }
    const entry = legendFrameGroupStore.get(storeKey);
    if(!entry){ return; }
    if(supportsWeakRef){
      entry.refs = entry.refs.filter(ref => {
        const candidate = ref?.deref?.();
        return !!candidate && candidate !== group;
      });
      if(!entry.refs.length){ legendFrameGroupStore.delete(storeKey); }
    }else{
      entry.nodes.delete(group);
      if(!entry.nodes.size){ legendFrameGroupStore.delete(storeKey); }
    }
  }

  function registerLegendFrameGroupForStore(group, storeKey){
    if(!group || !storeKey){ return; }
    const previousStoreKey = legendFrameGroupStoreKeyMap.get(group) || null;
    if(previousStoreKey === storeKey){ return; }
    if(previousStoreKey){ unregisterLegendFrameGroupFromStore(group, previousStoreKey); }
    legendFrameGroupStoreKeyMap.set(group, storeKey);
    let entry = legendFrameGroupStore.get(storeKey);
    if(!entry){
      entry = supportsWeakRef ? { refs: [], cleanupCounter: 0 } : { nodes: new Set() };
      legendFrameGroupStore.set(storeKey, entry);
    }
    if(supportsWeakRef){
      entry.refs.push(new global.WeakRef(group));
      entry.cleanupCounter = (entry.cleanupCounter || 0) + 1;
      if(entry.cleanupCounter >= 20){
        cleanupWeakRefs(entry);
        entry.cleanupCounter = 0;
      }
    }else{
      entry.nodes.add(group);
    }
  }

  function readLegendFallbackBounds(group){
    const dataset = group?.dataset || {};
    const x = Number(dataset.legendContentX);
    const y = Number(dataset.legendContentY);
    const width = Number(dataset.legendContentWidth);
    const height = Number(dataset.legendContentHeight);
    if(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && width >= 0
      && Number.isFinite(height) && height >= 0){
      return { x, y, width, height };
    }
    return null;
  }

  function findLegendFrame(group){
    return Array.from(group?.children || []).find(node => node?.dataset?.fontLegendFrame === '1') || null;
  }

  function measureLegendContentBounds(group){
    if(!group){ return null; }
    const frame = findLegendFrame(group);
    const previousDisplay = frame?.getAttribute?.('display');
    if(frame){ frame.setAttribute('display', 'none'); }
    try{
      if(typeof group.getBBox === 'function'){
        const bounds = group.getBBox();
        if(bounds && Number.isFinite(Number(bounds.x)) && Number.isFinite(Number(bounds.y))
          && Number.isFinite(Number(bounds.width)) && Number(bounds.width) >= 0
          && Number.isFinite(Number(bounds.height)) && Number(bounds.height) >= 0){
          return {
            x: Number(bounds.x),
            y: Number(bounds.y),
            width: Number(bounds.width),
            height: Number(bounds.height)
          };
        }
      }
    }catch(err){
      logDebug('legend frame bounds unavailable', { error: err?.message || String(err) });
    }finally{
      if(frame){
        if(previousDisplay === null || previousDisplay === undefined){
          frame.removeAttribute('display');
        }else{
          frame.setAttribute('display', previousDisplay);
        }
      }
    }
    return readLegendFallbackBounds(group);
  }

  function resolveLegendFramePadding(group){
    const datasetFontSize = Number(group?.dataset?.legendContentFontSize);
    const firstText = group?.querySelector?.('text') || null;
    const textFontSize = Number.parseFloat(firstText?.getAttribute?.('font-size') || '');
    const fontSize = Number.isFinite(datasetFontSize) && datasetFontSize > 0
      ? datasetFontSize
      : (Number.isFinite(textFontSize) && textFontSize > 0 ? textFontSize : 12);
    return Math.max(LEGEND_FRAME_PADDING_MIN, fontSize * LEGEND_FRAME_PADDING_SCALE);
  }

  function legendBorderDasharray(pattern, width){
    const gridPattern = Shared.gridControls?.patternToDasharray;
    if(typeof gridPattern === 'function'){
      return gridPattern(pattern, width);
    }
    const normalized = sanitizeLegendBorderPattern(pattern);
    const strokeWidth = Math.max(0.1, sanitizeLegendBorderWidth(width));
    if(normalized === 'dashed'){
      return `${Math.max(2, Math.round(strokeWidth * 3))},${Math.max(2, Math.round(strokeWidth * 2))}`;
    }
    if(normalized === 'dotted'){
      return `${Math.max(1, Math.round(strokeWidth))},${Math.max(2, Math.round(strokeWidth * 2.2))}`;
    }
    return null;
  }

  function applyLegendFrameToGroup(group, styleOverride){
    if(!group){ return false; }
    const context = resolveLegendFrameContext(group);
    if(!context){ return false; }
    const style = normalizeLegendFrameStyle(styleOverride || getLegendFrameStyle(context));
    const existing = findLegendFrame(group);
    if(style.legendBorderWidth <= 0){
      existing?.remove?.();
      if(group.dataset){ delete group.dataset.legendBorderVisible; }
      return true;
    }
    const bounds = measureLegendContentBounds(group);
    if(!bounds || bounds.width < 0 || bounds.height < 0){ return false; }
    const doc = group.ownerDocument || global.document;
    if(!doc){ return false; }
    const frame = existing || doc.createElementNS(SVG_NS, 'rect');
    const padding = resolveLegendFramePadding(group);
    const roundGeometry = value => Math.round(Number(value) * 1000) / 1000;
    frame.setAttribute('x', String(roundGeometry(bounds.x - padding)));
    frame.setAttribute('y', String(roundGeometry(bounds.y - padding)));
    frame.setAttribute('width', String(roundGeometry(Math.max(0, bounds.width + (padding * 2)))));
    frame.setAttribute('height', String(roundGeometry(Math.max(0, bounds.height + (padding * 2)))));
    frame.setAttribute('fill', 'none');
    frame.setAttribute('stroke', style.legendBorderColor);
    frame.setAttribute('stroke-width', String(style.legendBorderWidth));
    frame.setAttribute('stroke-opacity', String(Math.max(0, Math.min(1, 1 - (style.legendBorderTransparency / 100)))));
    const dasharray = legendBorderDasharray(style.legendBorderPattern, style.legendBorderWidth);
    if(dasharray){ frame.setAttribute('stroke-dasharray', dasharray); }
    else{ frame.removeAttribute('stroke-dasharray'); }
    frame.setAttribute('data-font-legend-frame', '1');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('pointer-events', 'stroke');
    if(frame.style){ frame.style.cursor = 'pointer'; }
    if(!existing){
      group.insertBefore(frame, group.firstChild || null);
    }
    if(group.dataset){ group.dataset.legendBorderVisible = '1'; }
    return true;
  }

  function broadcastLegendFrame(storeKey, style){
    if(!storeKey){ return; }
    const entry = legendFrameGroupStore.get(storeKey);
    if(!entry){ return; }
    if(supportsWeakRef){
      entry.refs = entry.refs.filter(ref => {
        const group = ref?.deref?.();
        if(!group || group.isConnected === false){ return false; }
        applyLegendFrameToGroup(group, style);
        return true;
      });
    }else{
      const stale = [];
      entry.nodes.forEach(group => {
        if(!group || group.isConnected === false){
          stale.push(group);
          return;
        }
        applyLegendFrameToGroup(group, style);
      });
      stale.forEach(group => entry.nodes.delete(group));
    }
  }

  function registerLegendFrameGroup(group, options = {}){
    if(!group){ return null; }
    const semanticTexts = Array.from(
      group.querySelectorAll?.('text[data-font-role], text[data-font-collection]') || []
    );
    const isContinuousScale = semanticTexts.length > 0 && semanticTexts.every(node => (
      normalizeFontCollection(node.dataset?.fontCollection, node.dataset?.fontRole) === 'scale'
    ));
    if(isContinuousScale){
      const previousStoreKey = legendFrameGroupStoreKeyMap.get(group) || null;
      if(previousStoreKey){ unregisterLegendFrameGroupFromStore(group, previousStoreKey); }
      legendFrameGroupStoreKeyMap.delete(group);
      findLegendFrame(group)?.remove?.();
      if(group.dataset){ delete group.dataset.fontLegend; }
      return null;
    }
    if(options.bounds && typeof options.bounds === 'object' && group.dataset){
      const bounds = options.bounds;
      ['x', 'y', 'width', 'height'].forEach(name => {
        const numeric = Number(bounds[name]);
        if(Number.isFinite(numeric)){
          const suffix = name.charAt(0).toUpperCase() + name.slice(1);
          group.dataset[`legendContent${suffix}`] = String(numeric);
        }
      });
    }
    if(Number.isFinite(Number(options.fontSize)) && Number(options.fontSize) > 0 && group.dataset){
      group.dataset.legendContentFontSize = String(Number(options.fontSize));
    }
    const context = resolveLegendFrameContext(group, options);
    if(!context){ return null; }
    if(context.tabId && options.tabId && group.querySelectorAll){
      group.querySelectorAll('[data-font-scope], [data-font-key], [data-font-role]').forEach(node => {
        if(node?.dataset){ node.dataset.fontTabId = context.tabId; }
      });
    }
    group.querySelectorAll?.('text[data-font-role], text[data-font-key], text[data-font-collection]').forEach(node => {
      if(!node?.dataset){ return; }
      const role = node.dataset.fontRole || null;
      const collection = normalizeFontCollection(node.dataset.fontCollection, role);
      if(!collection){ return; }
      if(!node.dataset.fontCollection){ node.dataset.fontCollection = collection; }
      if(!node.dataset.fontScope){ node.dataset.fontScope = context.scopeId; }
      if(context.tabId){ node.dataset.fontTabId = context.tabId; }
      if(!node.dataset.fontKey){ return; }
      const selectionStoreKey = buildStoreKey(context.scopeId, node.dataset.fontKey, {
        node,
        tabId: context.tabId
      });
      const collectionToken = fontCollectionStoreToken(collection);
      const collectionStoreKey = buildStoreKey(context.scopeId, collectionToken, {
        node,
        tabId: context.tabId
      });
      const graphStoreKey = buildStoreKey(context.scopeId, GRAPH_SCOPE_TOKEN, {
        node,
        tabId: context.tabId
      });
      registerNodeForKey(node, selectionStoreKey);
      registerNodeForKey(node, collectionStoreKey);
      registerNodeForKey(node, graphStoreKey);
      applyEffectiveStyleForNode(node, { storeKey: collectionStoreKey, clearWhenEmpty: false });
    });
    registerLegendFrameGroupForStore(group, context.storeKey);
    applyLegendFrameToGroup(group, getLegendFrameStyle(context));
    return group;
  }

  function writeLegendFrameStyle(context, style, options = {}){
    if(!context?.storeKey){ return false; }
    const normalized = normalizeLegendFrameStyle(style);
    const stored = setStoredStyle(context.storeKey, normalized, {
      tabId: context.tabId || null,
      reason: options.reason || 'legend-frame-write'
    });
    if(!stored){ return false; }
    broadcastLegendFrame(context.storeKey, normalized);
    if(options.dispatch !== false){
      dispatchStyleChanged({
        scopeId: context.scopeId || null,
        tabId: context.tabId || null,
        key: LEGEND_FRAME_TOKEN,
        storeKey: context.storeKey,
        style: cloneStyleSnapshot(normalized),
        legendFrame: normalized
      });
    }
    const activeContext = currentLegendFrameGroup ? resolveLegendFrameContext(currentLegendFrameGroup) : null;
    if(activeContext?.storeKey === context.storeKey){
      syncLegendFrameControlsFromTarget();
    }
    return true;
  }

  function recordLegendFrameUndo(context, previousStyle, nextStyle, label){
    if(!context?.storeKey || legendFrameStylesEqual(previousStyle, nextStyle)){ return false; }
    return Shared.styleUndo?.recordStateChange?.({
      manager: Shared.undoManager || undoManager,
      label: `font-controls:legend-border-${label || 'style'}`,
      scope: inferUndoScopeForNode(currentTarget),
      tabId: context.tabId || undefined,
      from: normalizeLegendFrameStyle(previousStyle),
      to: normalizeLegendFrameStyle(nextStyle),
      equals: legendFrameStylesEqual,
      apply(value){
        writeLegendFrameStyle(context, value, { reason: 'legend-frame-history' });
      }
    }) === true;
  }

  function currentLegendFrameContext(){
    const group = currentLegendFrameGroup || resolveLegendFrameGroupFromTarget(currentTarget);
    if(!group){ return null; }
    currentLegendFrameGroup = registerLegendFrameGroup(group, {
      scopeId: currentScope || null,
      tabId: group.dataset?.fontTabId || currentTarget?.dataset?.fontTabId || null
    }) || group;
    return resolveLegendFrameContext(currentLegendFrameGroup);
  }

  function formatLegendBorderWidth(value){
    const numeric = sanitizeLegendBorderWidth(value);
    const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar || null;
    const step = legendBorderWidthInput?.step || 0.25;
    const formatted = toolbarApi?.formatPxDisplayValue?.(numeric, step)
      || toolbarApi?.formatNumericValue?.(numeric, step, { maxPrecision: 2 })
      || String(Math.round(numeric * 100) / 100);
    return `${formatted}px`;
  }

  function setLegendFrameControlsVisible(visible){
    const show = visible === true;
    [legendBorderFieldEl, legendBorderPatternFieldEl, legendBorderTransparencyFieldEl].forEach(field => {
      if(field){ field.hidden = !show; }
    });
  }

  // Legend frame controls stay in this module because the frame's style,
  // color picker, drag, and undo transaction share the legend typography
  // owner. The Legend presentation panel beside the Font panel owns their
  // visual placement, ahead of its own layout controls.
  function mountLegendAppearanceControls(){
    if(!panelEl){ return; }
    Shared.graphPresentationToolbar?.mountLegendAppearance?.(panelEl,
      [legendBorderFieldEl, legendBorderPatternFieldEl, legendBorderTransparencyFieldEl]);
  }

  function syncLegendFrameControlsFromTarget(){
    if(!panelEl){ return; }
    const group = resolveLegendFrameGroupFromTarget(currentTarget) || currentLegendFrameGroup;
    if(!group){
      currentLegendFrameGroup = null;
      setLegendFrameControlsVisible(false);
      return;
    }
    currentLegendFrameGroup = registerLegendFrameGroup(group, {
      scopeId: currentScope || currentTarget?.dataset?.fontScope || null,
      tabId: group.dataset?.fontTabId || currentTarget?.dataset?.fontTabId || null
    }) || group;
    const context = resolveLegendFrameContext(currentLegendFrameGroup);
    if(!context){
      setLegendFrameControlsVisible(false);
      return;
    }
    const style = getLegendFrameStyle(context);
    setLegendFrameControlsVisible(true);
    if(legendBorderWidthInput){ legendBorderWidthInput.value = String(style.legendBorderWidth); }
    if(legendBorderColorInput){ legendBorderColorInput.value = style.legendBorderColor; }
    if(legendBorderPatternSelect){ legendBorderPatternSelect.value = style.legendBorderPattern; }
    if(legendBorderTransparencyInput){ legendBorderTransparencyInput.value = String(style.legendBorderTransparency); }
    if(legendBorderTransparencyValueEl){ legendBorderTransparencyValueEl.textContent = `${style.legendBorderTransparency}%`; }
    if(legendBorderChipPreviewEl){
      legendBorderChipPreviewEl.style.background = style.legendBorderColor;
      legendBorderChipPreviewEl.style.opacity = String(Math.max(0.15, 1 - (style.legendBorderTransparency / 100)));
    }
    if(legendBorderChipValueEl){ legendBorderChipValueEl.textContent = formatLegendBorderWidth(style.legendBorderWidth); }
  }

  function projectTextVisibility(node, hidden){
    if(!node.style) return;
    // Keep hidden titles in SVG layout. The inline editor temporarily owns the
    // presentation of its exact target, independently of the stored style.
    node.style.display = '';
    node.style.visibility = hidden || Shared.isInlineTitleTargetSuppressed?.(node) ? 'hidden' : '';
  }

  function applyStyleToNode(node, style, options = {}){
    if(!node || !style){ return; }
    const resolvedStyle = cloneStyleSnapshot(style) || {};
    const requestedPatchKeys = Array.isArray(options.patchKeys) && options.patchKeys.length
      ? new Set(options.patchKeys)
      : null;
    const shouldApply = key => !requestedPatchKeys || requestedPatchKeys.has(key);
    if(resolvedStyle.fontSize){
      resolvedStyle.fontSize = resolveStoredFontSizeForNode(
        resolvedStyle.fontSize,
        resolvedStyle.fontSizeResizeReference,
        node,
        { displayScaleReference: resolvedStyle.fontSizeDisplayScaleReference }
      );
    }
    const isSvgNode = isSvgTextTarget(node);
    const applyToken = (styleKey, attrName, cssProp) => {
      if(!shouldApply(styleKey)){
        return;
      }
      const hasValue = Object.prototype.hasOwnProperty.call(resolvedStyle, styleKey);
      if(!hasValue && !requestedPatchKeys){
        return;
      }
      const value = hasValue ? resolvedStyle[styleKey] : null;
      if(isSvgNode){
        if(value){ node.setAttribute(attrName, value); } else { node.removeAttribute(attrName); }
        return;
      }
      if(!node.style){ return; }
      if(cssProp === 'color'){
        node.style.color = value || '';
        return;
      }
      if(cssProp === 'verticalAlign'){
        node.style.verticalAlign = value || '';
        return;
      }
      node.style[cssProp] = value || '';
    };
    applyToken('fontFamily', 'font-family', 'fontFamily');
    applyToken('fontWeight', 'font-weight', 'fontWeight');
    applyToken('fontStyle', 'font-style', 'fontStyle');
    applyToken('fontSize', 'font-size', 'fontSize');
    applyToken('fill', 'fill', 'color');
    applyToken('textDecoration', 'text-decoration', 'textDecoration');
    applyToken('baselineShift', 'baseline-shift', 'verticalAlign');
    if(node.style && (!requestedPatchKeys || requestedPatchKeys.has('hidden'))){
      projectTextVisibility(node, resolvedStyle.hidden === true);
    }
    if(node.dataset){
      if(!requestedPatchKeys
        || requestedPatchKeys.has('fontSize')
        || requestedPatchKeys.has('fontSizeDisplayScaleReference')){
        if(Number.isFinite(Number(style.fontSizeDisplayScaleReference)) && Number(style.fontSizeDisplayScaleReference) > 0){
          node.dataset.fontSizeDisplayScaleReference = String(Number(style.fontSizeDisplayScaleReference));
        }else{
          delete node.dataset.fontSizeDisplayScaleReference;
        }
      }
      if(!requestedPatchKeys || requestedPatchKeys.has('hidden')){
        if(resolvedStyle.hidden === true){
          node.dataset.fontHidden = 'true';
        }else{
          delete node.dataset.fontHidden;
        }
      }
    }
    if(!requestedPatchKeys || requestedPatchKeys.has('inlineSegments')){
      if(styleHasInlineSegments(resolvedStyle)){
        applyInlineSegmentsToNode(node, resolvedStyle.inlineSegments);
      } else {
        resetInlineSegments(node);
      }
    }
    if(Shared.textBlock?.isTitleRole(node.dataset?.fontRole)
      && (!requestedPatchKeys || requestedPatchKeys.has('textAlign'))){
      const currentAnchor = node.getAttribute?.('text-anchor');
      const alignment = ['left', 'center', 'right'].includes(resolvedStyle.textAlign)
        ? resolvedStyle.textAlign
        : Shared.textBlock.normalizeAlignment(
          node.dataset.titleDefaultAlign || node.dataset.titleTextAlign || currentAnchor,
          'center'
        );
      node.dataset.titleTextAlign = alignment;
      Shared.textBlock.applyAlignment?.(node, alignment);
    }
    logDebug('applyStyleToNode', {
      text: node?.textContent,
      scope: node?.dataset?.fontScope || null,
      key: node?.dataset?.fontKey || null,
      hasInlineSegments: styleHasInlineSegments(resolvedStyle),
      style: resolvedStyle,
      storedStyle: style
    });
  }

  function clearStylePatchFromNode(node, patchKeys){
    const keys = Array.isArray(patchKeys)
      ? patchKeys.filter(key => STYLE_KEYS.includes(key) || key === 'fontSizeDisplayScaleReference' || key === 'hidden' || key === 'inlineSegments' || key === 'textAlign')
      : [];
    if(!node || !keys.length){ return false; }
    const patch = {};
    keys.forEach(key => { patch[key] = null; });
    applyStyleToNode(node, patch, { patchKeys: keys });
    return true;
  }

  function isStyleEmpty(style){
    if(!style){ return true; }
    const baseEmpty = STYLE_STATE_KEYS.every(key => {
      const value = style[key];
      return value === undefined || value === null || value === '';
    });
    if(!baseEmpty || style.hidden === true){ return false; }
    return !styleHasInlineSegments(style);
  }

  function clearStyleFromNode(node){
    if(!node){ return; }
    const isSvgNode = isSvgTextTarget(node);
    if(isSvgNode){
      node.removeAttribute('font-family');
      node.removeAttribute('font-weight');
      node.removeAttribute('font-style');
      node.removeAttribute('font-size');
      node.removeAttribute('fill');
      node.removeAttribute('text-decoration');
      node.removeAttribute('baseline-shift');
    }else if(node.style){
      node.style.fontFamily = '';
      node.style.fontWeight = '';
      node.style.fontStyle = '';
      node.style.fontSize = '';
      node.style.color = '';
      node.style.textDecoration = '';
      node.style.verticalAlign = '';
    }
    projectTextVisibility(node, false);
    if(node.dataset){
      delete node.dataset.fontHidden;
      delete node.dataset.titleTextAlign;
    }
    resetInlineSegments(node);
    logDebug('clearStyleFromNode', {
      text: node?.textContent,
      scope: node?.dataset?.fontScope || null,
      key: node?.dataset?.fontKey || null
    });
  }

  function cleanupWeakRefs(entry){
    if(!entry || !Array.isArray(entry.refs)){ return; }
    entry.refs = entry.refs.filter(ref => {
      const node = ref?.deref?.();
      return !!node;
    });
  }

  function resolveTokenFromStoreKey(storeKey){
    if(!storeKey){ return null; }
    const segments = String(storeKey).split('::').filter(Boolean);
    return segments.length ? segments[segments.length - 1] : null;
  }

  function resolveScopeFromStoreKey(storeKey){
    if(!storeKey){ return null; }
    const text = String(storeKey);
    const idx = text.indexOf('::');
    return idx >= 0 ? text.slice(0, idx) : null;
  }

  function isGraphStoreKey(storeKey){
    return resolveTokenFromStoreKey(storeKey) === GRAPH_SCOPE_TOKEN;
  }

  function isLabelsStoreKey(storeKey){
    return resolveTokenFromStoreKey(storeKey) === LABELS_SCOPE_TOKEN;
  }

  function isLegendStoreKey(storeKey){
    return resolveTokenFromStoreKey(storeKey) === LEGEND_SCOPE_TOKEN;
  }

  function isScaleStoreKey(storeKey){
    return resolveTokenFromStoreKey(storeKey) === SCALE_SCOPE_TOKEN;
  }

  function isCollectionStoreKey(storeKey){
    return String(resolveTokenFromStoreKey(storeKey) || '').startsWith(COLLECTION_SCOPE_TOKEN_PREFIX);
  }

  function isBulkStoreKey(storeKey){
    return isGraphStoreKey(storeKey)
      || isLabelsStoreKey(storeKey)
      || isLegendStoreKey(storeKey)
      || isScaleStoreKey(storeKey)
      || isCollectionStoreKey(storeKey);
  }

  function normalizeFontCollection(collection, role){
    const requested = String(collection || '').trim();
    if(requested === 'labels' || requested === 'legend' || requested === 'scale'){
      return requested;
    }
    if(requested){ return sanitizeStoreToken(requested); }
    if(role === 'legend'){ return 'legend'; }
    if(role === 'scaleTick' || role === 'scaleTitle'){ return 'scale'; }
    return null;
  }

  function fontCollectionStoreToken(collection){
    if(collection === 'labels'){ return LABELS_SCOPE_TOKEN; }
    if(collection === 'legend'){ return LEGEND_SCOPE_TOKEN; }
    if(collection === 'scale'){ return SCALE_SCOPE_TOKEN; }
    return collection ? `${COLLECTION_SCOPE_TOKEN_PREFIX}${sanitizeStoreToken(collection)}` : null;
  }

  function fontCollectionFromStoreKey(storeKey){
    const token = resolveTokenFromStoreKey(storeKey);
    if(token === LABELS_SCOPE_TOKEN){ return 'labels'; }
    if(token === LEGEND_SCOPE_TOKEN){ return 'legend'; }
    if(token === SCALE_SCOPE_TOKEN){ return 'scale'; }
    return String(token || '').startsWith(COLLECTION_SCOPE_TOKEN_PREFIX)
      ? String(token).slice(COLLECTION_SCOPE_TOKEN_PREFIX.length)
      : null;
  }

  function resolveNodeFontOwnership(node){
    const dataset = node?.dataset || {};
    const owner = typeof node?.closest === 'function'
      ? node.closest('[data-font-scope], [data-font-tab-id]')
      : null;
    return {
      scope: dataset.fontScope || owner?.dataset?.fontScope || null,
      tabId: dataset.fontTabId || owner?.dataset?.fontTabId || null
    };
  }

  function isStoreKeyInScope(storeKey, scope, tabToken){
    if(!storeKey || !scope){ return false; }
    if(tabToken){
      return storeKey.startsWith(`${scope}::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}::`);
    }
    return storeKey.startsWith(`${scope}::`) && !isTabbedStoreKey(storeKey, scope);
  }

  function resolveEffectiveStyleForNode(node, options = {}){
    if(!node){ return { style: null, hasStoredStyle: false }; }
    const dataset = node.dataset || {};
    const changedStoreKey = options.storeKey || null;
    const hasChangedStyle = Object.prototype.hasOwnProperty.call(options, 'style');
    const changedStyle = options.style || null;
    const ownership = resolveNodeFontOwnership(node);
    const scope = ownership.scope || resolveScopeFromStoreKey(changedStoreKey) || null;
    const key = dataset.fontKey || resolveTokenFromStoreKey(changedStoreKey) || null;
    const collection = normalizeFontCollection(dataset.fontCollection, dataset.fontRole);
    const tabId = ownership.tabId || resolveTabTokenFromStoreKey(changedStoreKey) || null;
    const graphStoreKey = buildStoreKey(scope, GRAPH_SCOPE_TOKEN, { node, tabId });
    const nodeStoreKey = key && key !== GRAPH_SCOPE_TOKEN
      ? buildStoreKey(scope, key, { node, tabId })
      : null;
    const collectionToken = fontCollectionStoreToken(collection);
    const collectionStoreKey = collectionToken
      ? buildStoreKey(scope, collectionToken, { node, tabId })
      : null;
    const graphStyle = hasChangedStyle && changedStoreKey === graphStoreKey
      ? changedStyle
      : getStoredStyle(graphStoreKey, { tabId, reason: 'effective-style-graph' });
    const nodeStyle = nodeStoreKey
      ? (hasChangedStyle && changedStoreKey === nodeStoreKey
          ? changedStyle
          : getStoredStyle(nodeStoreKey, { tabId, reason: 'effective-style-node' }))
      : null;
    const collectionStyle = collectionStoreKey
      ? (hasChangedStyle && changedStoreKey === collectionStoreKey
          ? changedStyle
          : getStoredStyle(collectionStoreKey, { tabId, reason: 'effective-style-collection' }))
      : null;
    const hasStoredStyle = !!(cloneStyleSnapshot(graphStyle)
      || cloneStyleSnapshot(collectionStyle)
      || cloneStyleSnapshot(nodeStyle));
    return {
      style: mergeStyleSnapshots(mergeStyleSnapshots(graphStyle, collectionStyle), nodeStyle),
      hasStoredStyle
    };
  }

  function applyEffectiveStyleForNode(node, options = {}){
    const resolved = resolveEffectiveStyleForNode(node, options);
    if(resolved.style && !isStyleEmpty(resolved.style)){
      applyStyleToNode(node, resolved.style, options);
      return true;
    }
    if(options.clearWhenEmpty && resolved.hasStoredStyle === false){
      if(Array.isArray(options.patchKeys) && options.patchKeys.length){
        return clearStylePatchFromNode(node, options.patchKeys);
      }
      clearStyleFromNode(node);
      return true;
    }
    return false;
  }

  function registerNodeForKey(node, storeKey){
    if(!node || !storeKey){ return; }
    // A cached SVG can be adopted by a different owner. Transfer its
    // registrations at adoption, rather than broadcasting to its old owner.
    const scope = resolveScopeFromStoreKey(storeKey);
    const tab = resolveTabTokenFromStoreKey(storeKey);
    let registration = nodeRegistrationScopes.get(node);
    if(registration && (registration.scope !== scope || registration.tab !== tab)){
      for(const key of registration.keys){
        const previous = nodeGroupStore.get(key);
        if(!previous) continue;
        if(supportsWeakRef){
          const ref = previous.members.get(node);
          previous.members.delete(node);
          if(ref) previous.refs = previous.refs.filter(candidate => candidate !== ref);
        }else previous.nodes.delete(node);
      }
      registration = null;
    }
    if(!registration){
      registration = {scope,tab,keys:new Set()};
      nodeRegistrationScopes.set(node,registration);
    }
    registration.keys.add(storeKey);
    let entry = nodeGroupStore.get(storeKey);
    if(!entry){
      entry = supportsWeakRef ? { refs: [], members: new WeakMap(), cleanupCounter: 0 } : { nodes: new Set() };
      nodeGroupStore.set(storeKey, entry);
    }
    if(supportsWeakRef){
      if(entry.members.has(node)) return;
      const ref = new global.WeakRef(node);
      entry.members.set(node,ref);
      entry.refs.push(ref);
      entry.cleanupCounter = (entry.cleanupCounter || 0) + 1;
      if(entry.cleanupCounter >= 20){
        cleanupWeakRefs(entry);
        entry.cleanupCounter = 0;
        logDebug('registerNodeForKey cleanup', { storeKey, remaining: entry.refs.length });
      }
    } else {
      entry.nodes.add(node);
    }
  }

  function prepareScopeStylePatch(node,style,context,patchKeys){
    const scope = context?.scopeId || resolveScopeFromStoreKey(context?.storeKey) || null;
    const targetKey = context?.storeKey || null;
    const tabToken = resolveTabTokenFromStoreKey(targetKey)
      || sanitizeTabToken(context?.tabId || null);
    const keys = Array.isArray(patchKeys) ? patchKeys.filter(Boolean) : STYLE_KEYS;
    const graph = isGraphStoreKey(targetKey);
    const collection = fontCollectionFromStoreKey(targetKey);
    const changes = new Map();
    if(scope && targetKey && keys.length && (graph || collection)){
      forEachStoredStyle(tabToken,(stored,storeKey)=>{
        if(!isStoreKeyInScope(storeKey,scope,tabToken) || storeKey === targetKey) return;
        if(graph ? isGraphStoreKey(storeKey) : isBulkStoreKey(storeKey)) return;
        if(!graph && !belongsToFontCollection(storeKey,collection)) return;
        changes.set(storeKey,removeStyleProperties(stored,keys));
      },{reason:'prepare-scope-style-patch'});
    }
    const normalized = cloneStyleSnapshot(style);
    if(normalized?.fontSize && !Number.isFinite(Number(normalized.fontSizeResizeReference))){
      normalized.fontSizeResizeReference = currentFontResizeReference(node);
    }
    changes.set(targetKey,normalized);
    return changes;
  }

  function belongsToFontCollection(storeKey,collection){
    const token = resolveTokenFromStoreKey(storeKey);
    if(collection === 'labels' && String(token || '').startsWith('pointLabel:')) return true;
    if(collection === 'legend' && Shared.datasetPresentation?.legendOccurrences.parseFontKey(token)) return true;
    if(Shared.linkedDatasets?.isGroupedRoleFontKey?.(token)){
      return Shared.linkedDatasets.groupedRoleFontCollection(token)===collection;
    }
    const registered = nodeGroupStore.get(storeKey);
    return supportsWeakRef
      ? !!registered?.refs?.some(ref=>ref?.deref?.()?.dataset?.fontCollection === collection)
      : !!registered?.nodes && Array.from(registered.nodes).some(node=>node?.dataset?.fontCollection === collection);
  }

  function commitDirectFontStyle(node,style,context,patchKeys,projectLegacy){
    const owner = resolveCanonicalFontOwner(context);
    if(!owner){
      projectLegacy?.();
      storeStyleForNode(node,style,{...context,patchKeys});
      return true;
    }
    const presentation = Shared.undoManager?.presentation;
    const receipt = presentation?.captureOwner(owner);
    if(!presentation?.current(receipt) || receipt.session.workspaceState.activeTabId !== owner.id
      || !receipt.payload?.config) return false;
    const current = receipt.payload.config.fontStyles;
    if(!admitsOwnerFontKeys(owner,[resolveTokenFromStoreKey(context.storeKey)])) return false;
    const runtime = exportScopeStyles(context.scopeId,{tabId:owner.id,allowLegacyFallback:false});
    if(!scopeStylesEqual(current,runtime)) return false;
    const next = new Map(Object.entries(current || {}));
    for(const [key,value] of prepareScopeStylePatch(node,style,context,patchKeys)){
      const token = resolveTokenFromStoreKey(key);
      if(!token) return false;
      if(value) next.set(token,value);
      else next.delete(token);
    }
    return commitOwnerFontStyles(receipt,context,Object.fromEntries(next),patchKeys,'font-style-change');
  }

  function broadcastStyle(storeKey, style, sourceNode, options = {}){
    if(!storeKey){ return; }
    if(storeKey.endsWith(`::${LEGEND_FRAME_TOKEN}`)){
      broadcastLegendFrame(storeKey, style);
      return;
    }
    const entry = nodeGroupStore.get(storeKey);
    if(!entry){ return; }
    // Visit each mounted node once and refresh each affected frame once,
    // after traversal. Registering a frame also registers its text nodes.
    const frames = new Set();
    if(supportsWeakRef){
      const seen = new Set();
      entry.refs = entry.refs.filter(ref => {
        const node = ref?.deref?.();
        if(!node) return false;
        if(node.isConnected === false){
          entry.members.delete(node);
          return false;
        }
        if(seen.has(node)) return false;
        seen.add(node);
        if(node !== sourceNode){
          applyEffectiveStyleForNode(node, {
            storeKey,
            style,
            patchKeys: options.patchKeys,
            clearWhenEmpty: true
          });
        }
        const frameGroup = resolveLegendFrameGroupFromTarget(node);
        if(frameGroup){ frames.add(frameGroup); }
        return true;
      });
    } else {
      const stale = [];
      entry.nodes.forEach(node => {
        if(!node || !node.isConnected){
          stale.push(node);
          return;
        }
        if(node !== sourceNode){
          applyEffectiveStyleForNode(node, {
            storeKey,
            style,
            patchKeys: options.patchKeys,
            clearWhenEmpty: true
          });
        }
        const frameGroup = resolveLegendFrameGroupFromTarget(node);
        if(frameGroup){ frames.add(frameGroup); }
      });
      stale.forEach(node => entry.nodes.delete(node));
    }
    frames.forEach(group => registerLegendFrameGroup(group));
    logDebug('broadcastStyle', { storeKey, hasStyle: !isStyleEmpty(style || null) });
  }

  function storeStyleForNode(node, style, options){
    if(!node){ return; }
    const dataset = node.dataset || {};
    const scope = options?.scopeId ?? dataset.fontScope ?? null;
    const key = options?.key ?? dataset.fontKey ?? null;
    const tabId = options?.tabId ?? dataset.fontTabId ?? null;
    const storeKey = options?.storeKey || buildStoreKey(scope, key, { node, tabId });
    const explicitEditable = dataset.fontEditable === '1';
    if(!explicitEditable && !scope && !key){
      logDebug('storeStyleForNode skipped (no scope/key for implicit node)', {
        text: node.textContent,
        hasDataset: !!dataset,
      });
      return;
    }
    const changes = prepareScopeStylePatch(node,style,{scopeId:scope,tabId,storeKey},options?.patchKeys);
    for(const [changedKey,snapshot] of changes){
      if(snapshot) setStoredStyle(changedKey,snapshot,{tabId,reason:'store-style-for-node-save'});
      else deleteStoredStyle(changedKey,{tabId,reason:'store-style-for-node-clear'});
    }
    const normalized = changes.get(storeKey);
    broadcastStyle(storeKey,normalized,node,{patchKeys:options?.patchKeys});
    const frameGroup = resolveLegendFrameGroupFromTarget(node);
    if(frameGroup) registerLegendFrameGroup(frameGroup);
    if(options?.suppressStyleChangedEvent === true){
      logDebug('storeStyleForNode styleChanged dispatch suppressed', {
        scope: scope || null,
        key: key || null,
        storeKey
      });
      return;
    }
    try{
      if(global.document && typeof global.document.dispatchEvent === 'function'){
        const detail = {
          scopeId: scope || null,
          tabId: tabId || null,
          key: key || null,
          storeKey,
          style: normalized || null,
          patchKeys: Array.isArray(options?.patchKeys) ? options.patchKeys.slice() : null
        };
        let evt;
        if(typeof global.CustomEvent === 'function'){
          evt = new global.CustomEvent('fontControls:styleChanged', { detail });
        }else if(typeof global.document.createEvent === 'function'){
          evt = global.document.createEvent('Event');
          evt.initEvent('fontControls:styleChanged', false, false);
          evt.detail = detail;
        }
        if(evt){
          global.document.dispatchEvent(evt);
        }
      }
    }catch(dispatchErr){
      logDebug('storeStyleForNode dispatch error', { error: dispatchErr?.message || String(dispatchErr) });
    }
  }

  function extractStoreTokenFromKey(storeKey, prefix){
    if(!storeKey || !prefix || !storeKey.startsWith(prefix)){ return null; }
    return storeKey.slice(prefix.length) || '__default__';
  }

  function isTabbedStoreKey(storeKey, scope){
    if(!storeKey){ return false; }
    const prefix = `${scope}::${TAB_SCOPE_TOKEN_PREFIX}`;
    return storeKey.startsWith(prefix);
  }

  function exportScopeStyles(scopeId, options){
    const scope = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    const opts = options || {};
    const tabToken = resolveStoreTabToken(opts);
    const tabPrefix = tabToken ? `${scope}::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}::` : null;
    const legacyPrefix = `${scope}::`;
    const payload = {};
    let count = 0;
    const collect = (style, storeKey, allowTabbedKeys) => {
      let token = null;
      if(tabPrefix && storeKey.startsWith(tabPrefix)){
        token = extractStoreTokenFromKey(storeKey, tabPrefix);
      }else if(!allowTabbedKeys && isTabbedStoreKey(storeKey, scope)){
        return;
      }else{
        token = extractStoreTokenFromKey(storeKey, legacyPrefix);
      }
      if(!token){ return; }
      const snapshot = cloneStyleSnapshot(style);
      if(!snapshot){ return; }
      payload[token] = snapshot;
      count += 1;
    };
    forEachStoredStyle(tabToken, (style, storeKey) => collect(style, storeKey, true), { reason: 'export-scope-styles' });
    if(!count && tabToken && opts.allowLegacyFallback !== false){
      forEachStoredStyle(null, (style, storeKey) => collect(style, storeKey, false), { reason: 'export-scope-styles-legacy-fallback' });
    }
    if(!count){
      logDebug('exportScopeStyles skipped (empty)', { scope, tabToken: tabToken || null });
      return null;
    }
    logDebug('exportScopeStyles captured', { scope, tabToken: tabToken || null, count });
    return payload;
  }

  function importScopeStyles(scopeId, styles, options){
    const scope = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    const opts = options || {};
    const tabToken = resolveStoreTabToken(opts);
    const prefix = tabToken ? `${scope}::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}::` : `${scope}::`;
    const legacyPrefix = `${scope}::`;
    const incoming = (styles && typeof styles === 'object') ? styles : null;
    const keep = new Set();
    const broadcasts = new Map();
    if(incoming){
      Object.keys(incoming).forEach(key => {
        const token = sanitizeStoreToken(key);
        const storeKey = `${prefix}${token}`;
        const snapshot = cloneStyleSnapshot(incoming[key]);
        keep.add(storeKey);
        if(snapshot){
          setStoredStyle(storeKey, snapshot, { tabId: tabToken, reason: 'import-scope-styles-set' });
          if(opts.broadcast !== false){
            broadcasts.set(storeKey,snapshot);
          }
          logDebug('importScopeStyles applied', { scope, token, tabToken: tabToken || null });
        } else {
          deleteStoredStyle(storeKey, { tabId: tabToken, reason: 'import-scope-styles-clear' });
          if(opts.broadcast !== false){
            broadcasts.set(storeKey,null);
          }
          logDebug('importScopeStyles cleared empty style', { scope, token, tabToken: tabToken || null });
        }
      });
    }
    if(opts.prune !== false){
      const stale = [];
      forEachStoredStyle(tabToken, (_, storeKey) => {
        if(!storeKey || keep.has(storeKey)){
          return;
        }
        if(tabToken){
          if(storeKey.startsWith(prefix)){
            stale.push(storeKey);
          }
          return;
        }
        if(storeKey.startsWith(prefix) && !isTabbedStoreKey(storeKey, scope)){
          stale.push(storeKey);
        }
      }, { reason: 'import-scope-styles-prune-current' });
      if(tabToken && opts.pruneLegacy !== false){
        forEachStoredStyle(null, (_, storeKey) => {
          if(storeKey && storeKey.startsWith(legacyPrefix) && !isTabbedStoreKey(storeKey, scope)){
            stale.push(storeKey);
          }
        }, { reason: 'import-scope-styles-prune-legacy' });
      }
      stale.forEach(storeKey => {
        deleteStoredStyle(storeKey, { tabId: resolveTabTokenFromStoreKey(storeKey), reason: 'import-scope-styles-prune' });
        if(opts.broadcast !== false){
          broadcasts.set(storeKey,null);
        }
        logDebug('importScopeStyles pruned stale style', { scope, storeKey });
      });
    }
    // Install every scope entry before projecting effective styles. A bulk
    // edit must never paint against a half-imported override hierarchy.
    for(const [storeKey,snapshot] of broadcasts){
      broadcastStyle(storeKey,snapshot,null,{patchKeys:opts.patchKeys});
    }
    logDebug('importScopeStyles complete', {
      scope,
      tabToken: tabToken || null,
      imported: incoming ? Object.keys(incoming).length : 0,
      pruned: opts.prune === false ? 0 : undefined
    });
  }

  function dispatchStyleChanged(detail){
    try{
      if(!global.document || typeof global.document.dispatchEvent !== 'function'){
        return;
      }
      const event = typeof global.CustomEvent === 'function'
        ? new global.CustomEvent('fontControls:styleChanged', { detail })
        : null;
      if(event){
        global.document.dispatchEvent(event);
      }
    }catch(err){
      logDebug('dispatchStyleChanged error', { error: err?.message || String(err) });
    }
  }

  function setRoleVisibility(scopeId, roles, visible, options){
    const scope = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    const opts = options || {};
    const tabToken = resolveStoreTabToken(opts);
    const normalizedRoles = Array.from(new Set(
      (Array.isArray(roles) ? roles : [roles])
        .map(role => sanitizeStoreToken(role))
        .filter(Boolean)
    ));
    if(!normalizedRoles.length){
      return false;
    }
    const previousVisibility = Object.fromEntries(normalizedRoles.map(role => [role,
      areRolesVisible(scope, role, { tabId: tabToken })]));
    let changed = false;
    normalizedRoles.forEach(role => {
      const storeKey = buildStoreKey(scope, role, { tabId: tabToken });
      const previous = cloneStyleSnapshot(getStoredStyle(storeKey, { reason: 'role-visibility-read' })) || {};
      const wasVisible = previous.hidden !== true;
      if(wasVisible === !!visible){
        return;
      }
      const next = { ...previous };
      if(visible){
        delete next.hidden;
      }else{
        next.hidden = true;
      }
      const normalized = cloneStyleSnapshot(next);
      if(normalized){
        setStoredStyle(storeKey, normalized, { tabId: tabToken, reason: 'role-visibility-set' });
      }else{
        deleteStoredStyle(storeKey, { tabId: tabToken, reason: 'role-visibility-clear' });
      }
      broadcastStyle(storeKey, normalized, null);
      changed = true;
    });
    if(changed){
      dispatchStyleChanged({
        scopeId: scope,
        tabId: tabToken || null,
        roles: normalizedRoles,
        titleVisibility: !!visible
      });
      if(opts.recordUndo === true && typeof Shared.styleUndo?.recordStateChange === 'function'){
        Shared.styleUndo.recordStateChange({
          label: opts.undoLabel || 'title-visibility',
          scope: opts.undoScope || scope,
          from: normalizedRoles.length === 1 ? previousVisibility[normalizedRoles[0]] : previousVisibility,
          to: normalizedRoles.length === 1 ? !!visible : Object.fromEntries(normalizedRoles.map(role => [role, !!visible])),
          apply: values => {
            normalizedRoles.forEach(role => setRoleVisibility(scope, role,
              typeof values === 'boolean' ? values : values[role], {
              tabId: tabToken, recordUndo: false
            }));
          }
        });
      }
    }
    return changed;
  }

  function areRolesVisible(scopeId, roles, options){
    const scope = scopeId || FONT_CONTROLS_DEFAULT_SCOPE;
    const tabToken = resolveStoreTabToken(options || {});
    const normalizedRoles = (Array.isArray(roles) ? roles : [roles])
      .map(role => sanitizeStoreToken(role))
      .filter(Boolean);
    if(!normalizedRoles.length){
      return true;
    }
    return normalizedRoles.every(role => {
      const storeKey = buildStoreKey(scope, role, { tabId: tabToken });
      return getStoredStyle(storeKey, { reason: 'role-visibility-read' })?.hidden !== true;
    });
  }

  function resolveSupportedTitleTargets(target = currentTarget){
    const svg = target?.ownerSVGElement || target?.closest?.('svg') || null;
    if(!svg?.querySelectorAll) return [];
    const scopeId = String(currentScope || target?.dataset?.fontScope || '');
    const targetTabId = normalizeTabId(target?.dataset?.fontTabId || null);
    return Array.from(svg.querySelectorAll('text[data-font-role]')).filter(node => {
      if(!Shared.textBlock?.isTitleRole(node.dataset?.fontRole)) return false;
      if(scopeId && node.dataset?.fontScope && node.dataset.fontScope !== scopeId) return false;
      const nodeTabId = normalizeTabId(node.dataset?.fontTabId || null);
      return !targetTabId || !nodeTabId || nodeTabId === targetTabId;
    });
  }

  function syncPanelStateFromTarget(){
    if(!panelEl || !currentTarget){ return; }
    const styleNode = resolveSelectionStyleNode(currentTarget) || currentTarget;
    const computed = global.getComputedStyle(styleNode);
    const snapshot = captureStyleSnapshot(styleNode) || captureStyleSnapshot(currentTarget) || {};
    const attrFamily = snapshot.fontFamily || computed.fontFamily || '';
    const attrWeight = snapshot.fontWeight || computed.fontWeight || '';
    const attrStyle = snapshot.fontStyle || computed.fontStyle || '';
    const attrSize = snapshot.fontSize || computed.fontSize || '';
    const attrFill = snapshot.fill || computed.color || computed.fill || '#000000';
    const attrDecoration = snapshot.textDecoration || computed.textDecoration || '';
    const attrBaseline = snapshot.baselineShift || computed.verticalAlign || computed.baselineShift || '';
    const titleTarget = Shared.textBlock?.isTitleRole(currentTarget.dataset?.fontRole) === true
      && currentTarget.namespaceURI === SVG_NS;
    const graphScope = activeScopeMode === FONT_SCOPE_GRAPH;
    const graphTitleTargets = graphScope ? resolveSupportedTitleTargets(currentTarget) : [];
    const graphAlignments = graphTitleTargets.map(node => {
      const style = resolveEffectiveStyleForNode(node).style || {};
      return Shared.textBlock.normalizeAlignment(
        style.textAlign || node.dataset?.titleTextAlign || node.getAttribute?.('text-anchor'),
        'center'
      );
    });
    const graphAlignmentSet = new Set(graphAlignments);
    const graphMixed = graphAlignmentSet.size > 1;
    const currentAlignment = Shared.textBlock.normalizeAlignment(
      graphScope
        ? (graphMixed ? null : graphAlignments[0])
        : (snapshot.textAlign || currentTarget.dataset?.titleTextAlign || 'center'),
      'center'
    );
    const alignmentEnabled = graphScope ? graphTitleTargets.length > 0 : titleTarget;
    if(alignmentFieldEl){
      alignmentFieldEl.dataset.mixed = graphMixed ? 'true' : 'false';
    }
    if(alignmentHelpEl){
      alignmentHelpEl.textContent = graphScope
        ? (graphTitleTargets.length === 0
          ? 'Graph alignment is available when this graph has a graph or axis title.'
          : (graphMixed
            ? 'Graph titles use mixed alignment. Choose one to align all supported titles.'
            : 'Choose an alignment for all supported graph and axis titles.'))
        : (titleTarget
          ? 'Alignment applies to the whole selected title block.'
          : 'Select a graph or axis title, or choose Graph scope to align all supported titles.');
    }
    Object.entries(alignmentButtons).forEach(([alignment, button]) => {
      button.disabled = !alignmentEnabled;
      button.setAttribute('aria-disabled', alignmentEnabled ? 'false' : 'true');
      button.setAttribute('aria-pressed', alignmentEnabled && !graphMixed && currentAlignment === alignment ? 'true' : 'false');
      if(graphMixed){ button.dataset.mixed = 'true'; }
      else{ delete button.dataset.mixed; }
      setToggleState(button, alignmentEnabled && !graphMixed && currentAlignment === alignment);
    });
    const sanitizedFamily = attrFamily.replace(/"/g, '').trim();
    syncFontInputValue(sanitizedFamily, { source: 'target-sync' });
    if(colorInput){
      colorInput.value = parseColorToHex(attrFill);
      syncFontColorIndicator();
    }
    if(sizeInput){
      let displayVal = '';
      const raw = String(attrSize || '').trim();
      const m = raw.match(/^(-?\d*\.?\d+)\s*(px|pt)?$/i);
      if(m){
        const num = parseFloat(m[1]);
        const unit = (m[2] || '').toLowerCase();
        const ptVal = (unit === 'pt' ? num : pxToPt(num)) * resolveActiveFontSizeDisplayScale(styleNode);
        displayVal = Number.isFinite(ptVal) ? normalizeFontSizeValue(ptVal, { source: 'target-sync' }) : '';
      }
      sizeInput.value = displayVal;
      highlightSizeMenuSelection(sizeInput.value || '');
    }
    const boldActive = /bold|700|800|900/.test(String(attrWeight));
    setToggleState(boldToggle, boldActive);
    const italicActive = /italic|oblique/.test(String(attrStyle));
    setToggleState(italicToggle, italicActive);
    const underlineActive = /underline/.test(String(attrDecoration));
    setToggleState(underlineToggle, underlineActive);
    const baselineToken = String(attrBaseline).toLowerCase();
    const subActive = baselineToken.includes('sub');
    const superActive = baselineToken.includes('super') && !subActive;
    setToggleState(subscriptToggle, subActive);
    setToggleState(superscriptToggle, superActive);
    updatePanelContext();
    updatePreviewText();
    updatePreviewFromInputs();
    syncLegendFrameControlsFromTarget();
    Shared.graphPresentationToolbar?.sync?.({
      target: currentTarget,
      scopeId: currentScope || currentTarget?.dataset?.fontScope || null,
      legendSelected: !!currentLegendFrameGroup
    });
    logDebug('syncPanelStateFromTarget', {
      text: currentTarget.textContent,
      fontFamily: fontInput?.value || null,
      fill: colorInput?.value || null,
      bold: boldToggle?.dataset?.active === '1',
      italic: italicToggle?.dataset?.active === '1',
      underline: underlineToggle?.dataset?.active === '1',
      baselineShift: subscriptToggle?.dataset?.active === '1' ? 'sub' : (superscriptToggle?.dataset?.active === '1' ? 'super' : 'baseline')
    });
  }

  function ensurePanel(){
    if(panelEl || !global.document){ return panelEl; }
    const doc = global.document;
    if(!contentSelectionTrackingHandler){
      contentSelectionTrackingHandler = () => {
        if(!currentTarget || !isContentEditableTarget(currentTarget)){ return; }
        cacheContentEditableSelection(currentTarget, 'selectionchange');
      };
    }
    if(contentSelectionTrackingDoc !== doc && contentSelectionTrackingHandler){
      try{
        if(contentSelectionTrackingDoc){
          contentSelectionTrackingDoc.removeEventListener('selectionchange', contentSelectionTrackingHandler, true);
        }
      }catch(e){}
      try{
        doc.addEventListener('selectionchange', contentSelectionTrackingHandler, true);
        contentSelectionTrackingDoc = doc;
      }catch(err){
        logDebug('selectionchange tracking attach failed', { error: err?.message || String(err) });
      }
    }
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    const panelParts = toolbarApi.createSubPanel({
      panelClass: 'workspace-toolbar__panel--font font-controls-panel',
      role: 'toolbar',
      ariaLabel: 'Font controls',
      title: 'Font',
      rowClass: 'font-controls-panel__controls additional-line-controls-panel__row'
    });
    panelEl = panelParts.panel;
    panelEl.style.display = 'none';
    panelEl.dataset.open = '0';
    panelEl.setAttribute('aria-hidden', 'true');
    panelEl.hidden = true;
    if(panelEl.dataset.scope){
      delete panelEl.dataset.scope;
    }
    const controlsRow = panelParts.row;

    scopeFieldEl = doc.createElement('label');
    scopeFieldEl.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--scope';
    const scopeLabelEl = doc.createElement('span');
    scopeLabelEl.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    scopeLabelEl.textContent = 'Scope';
    const scopeWrapper = doc.createElement('div');
    scopeWrapper.className = 'font-controls-panel__select-wrapper';
    const scopeList = doc.createElement('div');
    scopeList.className = 'font-controls-panel__select-menu';
    scopeList.hidden = true;
    scopeSelectEl = doc.createElement('select');
    scopeSelectEl.className = 'font-controls-panel__select additional-line-controls-panel__input additional-line-controls-panel__input--select';
    const scopeSelectionOpt = doc.createElement('option');
    scopeSelectionOpt.value = FONT_SCOPE_SELECTION;
    scopeSelectionOpt.textContent = 'Selection';
    const scopeGraphOpt = doc.createElement('option');
    scopeGraphOpt.value = FONT_SCOPE_GRAPH;
    scopeGraphOpt.textContent = 'Graph';
    scopeSelectEl.appendChild(scopeSelectionOpt);
    scopeLabelsOptionEl = doc.createElement('option');
    scopeLabelsOptionEl.value = FONT_SCOPE_LABELS;
    scopeLabelsOptionEl.textContent = 'Labels';
    scopeSelectEl.appendChild(scopeLabelsOptionEl);
    scopeLegendOptionEl = doc.createElement('option');
    scopeLegendOptionEl.value = FONT_SCOPE_LEGEND;
    scopeLegendOptionEl.textContent = 'Legend';
    scopeSelectEl.appendChild(scopeLegendOptionEl);
    scopeScaleOptionEl = doc.createElement('option');
    scopeScaleOptionEl.value = FONT_SCOPE_SCALE;
    scopeScaleOptionEl.textContent = 'Scale';
    scopeSelectEl.appendChild(scopeScaleOptionEl);
    scopeCollectionOptionEl = doc.createElement('option');
    scopeCollectionOptionEl.value = FONT_SCOPE_COLLECTION;
    scopeCollectionOptionEl.textContent = 'Collection';
    scopeSelectEl.appendChild(scopeCollectionOptionEl);
    scopeSelectEl.appendChild(scopeGraphOpt);
    scopeWrapper.appendChild(scopeSelectEl);
    scopeWrapper.appendChild(scopeList);
    scopeFieldEl.appendChild(scopeLabelEl);
    scopeFieldEl.appendChild(scopeWrapper);
    controlsRow.appendChild(scopeFieldEl);
    scopeSelectEl.value = getScopeMode(currentScope);
    scopeSelectEl.addEventListener('change', () => {
      setScopeMode(currentScope, scopeSelectEl.value, { target: currentTarget || activeHost || panelEl || null });
      syncPanelStateFromTarget();
      // Scope switching must be non-destructive. Do not persist the current node style
      // into the newly selected scope just by changing the dropdown.
    });

    const fontField = doc.createElement('label');
    fontField.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--font';
    const fontFieldLabel = doc.createElement('span');
    fontFieldLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    fontFieldLabel.textContent = 'Font';
    fontField.appendChild(fontFieldLabel);

    fontComboWrapper = doc.createElement('div');
    fontComboWrapper.className = 'font-controls-panel__combo';
    const comboRow = doc.createElement('div');
    comboRow.className = 'font-controls-panel__combo-row';
    fontInput = doc.createElement('input');
    fontInput.type = 'text';
    fontInput.className = 'font-controls-panel__input font-controls-panel__input--combo';
    fontInput.placeholder = 'Match chart default or type a font';
    fontInput.setAttribute('aria-label', 'Font family');
    fontInput.setAttribute('role', 'combobox');
    fontInput.setAttribute('aria-autocomplete', 'list');
    const datalistId = 'font-controls-defaults';
    const menuId = 'font-controls-font-menu';
    // Intentionally omit the native datalist to avoid the default suggestion bubble;
    // we drive autocompletion ourselves so the hint stays inside the input.
    fontInput.setAttribute('aria-haspopup', 'listbox');
    fontInput.setAttribute('aria-expanded', 'false');
    fontInput.setAttribute('aria-controls', menuId);
    fontMenuToggle = doc.createElement('button');
    fontMenuToggle.type = 'button';
    fontMenuToggle.className = 'font-controls-panel__combo-toggle';
    fontMenuToggle.setAttribute('aria-label', 'Show available fonts');
    fontMenuToggle.setAttribute('aria-haspopup', 'listbox');
    fontMenuToggle.setAttribute('aria-expanded', 'false');
    fontMenuToggle.setAttribute('aria-controls', menuId);
    const menuIcon = doc.createElement('span');
    menuIcon.className = 'font-controls-panel__combo-toggle-icon';
    menuIcon.textContent = '▾';
    menuIcon.setAttribute('aria-hidden', 'true');
    fontMenuToggle.appendChild(menuIcon);
    comboRow.appendChild(fontInput);
    comboRow.appendChild(fontMenuToggle);
    fontComboWrapper.appendChild(comboRow);
    fontDatalist = doc.createElement('datalist');
    fontDatalist.id = datalistId;
    const defaultOption = doc.createElement('option');
    defaultOption.value = '';
    defaultOption.label = 'Match chart default';
    fontDatalist.appendChild(defaultOption);
    registerFontSuggestion('');
    const knownFontNames = new Set();
    const sourceFonts = (isFirefox ? CORE_FONTS : DEFAULT_FONTS).filter(isLikelyFontForPlatform);
    const uniqueFonts = Array.from(new Set(sourceFonts));
    const normalizeFontName = (name) => {
      if(!name){ return null; }
      const trimmed = String(name).trim();
      if(!trimmed){ return null; }
      const key = trimmed.toLowerCase();
      if(knownFontNames.has(key)){ return null; }
      knownFontNames.add(key);
      return trimmed;
    };
    fontComboWrapper.appendChild(fontDatalist);
    // Keep an offscreen menu container so legacy code paths remain safe,
    // but rely on inline autocompletion for suggestions.
    fontMenuPopup = doc.createElement('div');
    fontMenuPopup.id = menuId;
    fontMenuPopup.className = 'font-controls-panel__combo-menu font-controls-panel__combo-menu--font-family';
    fontMenuPopup.setAttribute('role', 'listbox');
    fontMenuPopup.setAttribute('aria-label', 'Common fonts');
    fontMenuPopup.hidden = true;
    fontComboWrapper.appendChild(fontMenuPopup);
    fontMenuEmptyState = doc.createElement('div');
    fontMenuEmptyState.className = 'font-controls-panel__combo-empty';
    fontMenuEmptyState.textContent = 'No matching fonts';
    fontMenuEmptyState.hidden = true;
    fontMenuPopup.appendChild(fontMenuEmptyState);

    let fontMenuOptionSequence = 0;
    appendFontOption = (fontName, opts) => {
      const normalized = normalizeFontName(fontName);
      if(!normalized || !fontDatalist || !fontMenuPopup){ return false; }
      if(!isLikelyFontForPlatform(normalized)){
        return false;
      }
      const skipAvailability = opts && opts.skipAvailability === true;
      if(!skipAvailability && !safeIsFontAvailable(normalized, { fallback: 'assume-available' })){
        logDebug('font skipped (unavailable)', { font: normalized });
        return false;
      }
      const option = doc.createElement('option');
      option.value = normalized;
      option.textContent = normalized;
      fontDatalist.appendChild(option);
      const optionBtn = createFontMenuOption(normalized, normalized);
      fontMenuPopup.insertBefore(optionBtn, fontMenuEmptyState);
      registerFontSuggestion(normalized);
      return true;
    };
    let appendedCount = 0;
    uniqueFonts.forEach(fontName => {
      if(appendFontOption(fontName)){ appendedCount += 1; }
    });
    if(appendedCount === 0){
      const fallbackFonts = CORE_FONTS.filter(isLikelyFontForPlatform);
      fallbackFonts.forEach(fontName => appendFontOption(fontName, { skipAvailability: true }));
    }
    hydrateLocalFonts = async (reason) => {
      if(isFirefox){
        logDebug('local font query skipped', { reason: reason || 'init', detail: 'firefox-fallback' });
        return;
      }
      if(localFontsHydrating || typeof global.queryLocalFonts !== 'function'){ return; }
      localFontsHydrating = true;
      let localFonts = [];
      try {
        localFonts = await global.queryLocalFonts();
      } catch(err){
        logDebug('local font query failed', { reason: reason || 'init', error: err?.name || err?.message || String(err) });
        localFontsHydrating = false;
        return;
      }
      if(!Array.isArray(localFonts) || !localFonts.length){
        logDebug('local font query empty', { reason: reason || 'init' });
        localFontsHydrating = false;
        return;
      }
      let added = 0;
      localFonts.forEach(entry => {
        const name = entry?.fullName || entry?.postscriptName || entry?.family || null;
        if(name && appendFontOption(name)){
          added += 1;
        }
      });
      fontMenuEmptyState.hidden = true;
      if(added){
        computeComboFieldWidth();
      }
      localFontsHydrating = false;
      logDebug('local font query complete', { reason: reason || 'init', discovered: localFonts.length, added, totalKnown: knownFontNames.size });
    };
    hydrateLocalFonts('init');
    fontField.appendChild(fontComboWrapper);

    const formatField = doc.createElement('div');
    formatField.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--format';
    const formatLabel = doc.createElement('span');
    formatLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    formatLabel.textContent = 'Format';
    formatField.setAttribute('role', 'group');
    formatField.setAttribute('aria-label', 'Text formatting');
    formatButtonsRow = doc.createElement('div');
    formatButtonsRow.className = 'font-controls-panel__format-buttons';

    const createFormatButton = (symbol, ariaLabel, title) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'font-controls-panel__format-button font-controls-panel__toggle';
      btn.dataset.active = '0';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', ariaLabel);
      btn.setAttribute('title', title);
      btn.textContent = symbol;
      return btn;
    };

    boldToggle = createFormatButton('B', 'Toggle bold', 'Toggle bold');
    italicToggle = createFormatButton('I', 'Toggle italic', 'Toggle italic');
    italicToggle.classList.add('font-controls-panel__format-button--italic');
    underlineToggle = createFormatButton('U', 'Toggle underline', 'Toggle underline');
    underlineToggle.classList.add('font-controls-panel__format-button--underline');
    subscriptToggle = createFormatButton('x₂', 'Toggle subscript', 'Toggle subscript');
    subscriptToggle.classList.add('font-controls-panel__format-button--script');
    superscriptToggle = createFormatButton('x²', 'Toggle superscript', 'Toggle superscript');
    superscriptToggle.classList.add('font-controls-panel__format-button--script');

    formatButtonsRow.appendChild(boldToggle);
    formatButtonsRow.appendChild(italicToggle);
    formatButtonsRow.appendChild(underlineToggle);
    formatButtonsRow.appendChild(subscriptToggle);
    formatButtonsRow.appendChild(superscriptToggle);
    formatField.appendChild(formatLabel);
    formatField.appendChild(formatButtonsRow);
    logDebug('font datalist initialized', { count: uniqueFonts.length });
    controlsRow.appendChild(fontField);

    function createFontMenuOption(value, label){
      const optionBtn = doc.createElement('button');
      optionBtn.type = 'button';
      optionBtn.className = 'font-controls-panel__combo-option';
      optionBtn.id = `${menuId}-option-${fontMenuOptionSequence++}`;
      optionBtn.dataset.value = value || '';
      optionBtn.dataset.label = label || '';
      optionBtn.dataset.hidden = '0';
      optionBtn.textContent = label || 'Match chart default';
      optionBtn.setAttribute('role', 'option');
      optionBtn.setAttribute('tabindex', '-1');
      optionBtn.setAttribute('aria-selected', 'false');
      optionBtn.addEventListener('mousedown', (evt) => {
        evt.preventDefault();
      });
      optionBtn.addEventListener('click', () => {
        closeFontMenu('menu-select');
        syncFontInputValue(value || '', { source: 'menu-select' });
        commitFontFamily(value || '', { source: 'menu-select' });
        if(fontInput){
          try {
            fontInput.focus({ preventScroll: true });
          } catch(focusErr){
            fontInput.focus();
          }
        }
      });
      if(value){
        optionBtn.style.fontFamily = `'${value}', 'Inter', 'Segoe UI', Arial, sans-serif`;
      }
      return optionBtn;
    }

    const defaultMenuButton = createFontMenuOption('', 'Match chart default');
    if(defaultMenuButton && fontMenuPopup && fontMenuEmptyState){
      fontMenuPopup.insertBefore(defaultMenuButton, fontMenuEmptyState);
      fontMenuEmptyState.hidden = true;
      highlightFontMenuSelection('');
    }
    computeComboFieldWidth();
    logDebug('font menu options created', {
      count: fontMenuPopup ? fontMenuPopup.querySelectorAll('.font-controls-panel__combo-option').length : 0
    });

    fontMenuToggle.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
    });

    fontMenuToggle.addEventListener('click', () => {
      const wasOpen = fontMenuVisible;
      toggleFontMenu('button-toggle', { focusOption: 'active' });
      if(!wasOpen){
        try {
          fontInput.focus({ preventScroll: true });
        } catch(focusErr){
          fontInput.focus();
        }
      } else if(fontInput){
        try {
          fontInput.focus({ preventScroll: true });
        } catch(focusErr){
          fontInput.focus();
        }
      }
    });

    fontMenuToggle.addEventListener('keydown', (evt) => {
      if(evt.key === 'ArrowDown'){
        evt.preventDefault();
        openFontMenu('button-arrow', { focusOption: 'first' });
      } else if(evt.key === 'ArrowUp'){
        evt.preventDefault();
        openFontMenu('button-arrow', { focusOption: 'last' });
      } else if(evt.key === 'Escape'){
        if(fontMenuVisible){
          evt.preventDefault();
          closeFontMenu('button-escape');
        }
      }
    });

    const sizeField = doc.createElement('label');
    sizeField.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--size';
    const sizeLabel = doc.createElement('span');
    sizeLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    sizeLabel.textContent = 'Size';

    sizeComboWrapper = doc.createElement('div');
    sizeComboWrapper.className = 'font-controls-panel__combo font-controls-panel__combo--size';
    const sizeComboRow = doc.createElement('div');
    sizeComboRow.className = 'font-controls-panel__combo-row';

    sizeInput = doc.createElement('input');
    sizeInput.type = 'text';
    sizeInput.min = '5';
    sizeInput.max = '96';
    sizeInput.step = '0.5';
    sizeInput.placeholder = '14';
    sizeInput.setAttribute('inputmode', 'decimal');
    sizeInput.setAttribute('autocomplete', 'off');
    sizeInput.className = 'font-controls-panel__input font-controls-panel__input--combo font-controls-panel__input--number font-controls-panel__input--size';
    sizeInput.setAttribute('aria-label', 'Font size');
    sizeInput.setAttribute('role', 'combobox');
    sizeInput.setAttribute('aria-autocomplete', 'list');
    sizeInput.setAttribute('aria-haspopup', 'listbox');
    sizeInput.setAttribute('aria-expanded', 'false');
    const sizeMenuId = 'font-controls-size-menu';
    sizeInput.setAttribute('aria-controls', sizeMenuId);

    sizeComboRow.appendChild(sizeInput);

    sizeMenuToggle = doc.createElement('button');
    sizeMenuToggle.type = 'button';
    sizeMenuToggle.className = 'font-controls-panel__combo-toggle';
    sizeMenuToggle.setAttribute('aria-label', 'Show preset font sizes');
    sizeMenuToggle.setAttribute('aria-haspopup', 'listbox');
    sizeMenuToggle.setAttribute('aria-expanded', 'false');
    sizeMenuToggle.setAttribute('aria-controls', sizeMenuId);
    const sizeMenuIcon = doc.createElement('span');
    sizeMenuIcon.className = 'font-controls-panel__combo-toggle-icon';
    sizeMenuIcon.textContent = '▾';
    sizeMenuIcon.setAttribute('aria-hidden', 'true');
    sizeMenuToggle.appendChild(sizeMenuIcon);
    sizeComboRow.appendChild(sizeMenuToggle);

    sizeComboWrapper.appendChild(sizeComboRow);

    sizeMenuPopup = doc.createElement('div');
    sizeMenuPopup.id = sizeMenuId;
    sizeMenuPopup.className = 'font-controls-panel__combo-menu';
    sizeMenuPopup.setAttribute('role', 'listbox');
    sizeMenuPopup.setAttribute('aria-label', 'Common font sizes');
    sizeMenuPopup.hidden = true;
    sizeComboWrapper.appendChild(sizeMenuPopup);

    let sizeMenuOptionSequence = 0;
    function createSizeMenuOption(value){
      const normalizedValue = formatFontSizeToken(value);
      const optionBtn = doc.createElement('button');
      optionBtn.type = 'button';
      optionBtn.className = 'font-controls-panel__combo-option';
      optionBtn.id = `${sizeMenuId}-option-${sizeMenuOptionSequence++}`;
      optionBtn.dataset.value = normalizedValue;
      optionBtn.dataset.label = normalizedValue;
      optionBtn.textContent = normalizedValue;
      optionBtn.setAttribute('role', 'option');
      optionBtn.setAttribute('tabindex', '-1');
      optionBtn.setAttribute('aria-selected', 'false');
      optionBtn.addEventListener('mousedown', (evt) => {
        evt.preventDefault();
      });
      optionBtn.addEventListener('click', () => {
        if(!sizeInput){ return; }
        sizeInput.value = normalizedValue;
        applySizeValueChange({ source: 'menu-select' });
        closeSizeMenu('menu-select');
        try {
          sizeInput.focus({ preventScroll: true });
        } catch(focusErr){
          sizeInput.focus();
        }
      });
      return optionBtn;
    }

    PRESET_FONT_SIZES.forEach(sizeValue => {
      const optionBtn = createSizeMenuOption(sizeValue);
      sizeMenuPopup.appendChild(optionBtn);
    });
    sizeField.appendChild(sizeLabel);
    sizeField.appendChild(sizeComboWrapper);
    controlsRow.appendChild(sizeField);
    controlsRow.appendChild(formatField);

    sizeMenuToggle.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
    });

    sizeMenuToggle.addEventListener('click', () => {
      const wasOpen = sizeMenuVisible;
      toggleSizeMenu('button-toggle', { focusOption: 'active' });
      if(!wasOpen){
        if(sizeInput){
          try {
            sizeInput.focus({ preventScroll: true });
          } catch(focusErr){
            sizeInput.focus();
          }
        }
      } else if(sizeInput){
        try {
          sizeInput.focus({ preventScroll: true });
        } catch(focusErr){
          sizeInput.focus();
        }
      }
    });

    sizeMenuToggle.addEventListener('keydown', (evt) => {
      if(evt.key === 'ArrowDown'){
        evt.preventDefault();
        openSizeMenu('button-arrow', { focusOption: 'first' });
      } else if(evt.key === 'ArrowUp'){
        evt.preventDefault();
        openSizeMenu('button-arrow', { focusOption: 'last' });
      } else if(evt.key === 'Escape'){
        if(sizeMenuVisible){
          evt.preventDefault();
          closeSizeMenu('button-escape');
        }
      }
    });

    const colorField = doc.createElement('label');
    colorField.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--color';
    const colorLabel = doc.createElement('span');
    colorLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    colorLabel.textContent = 'Color';
    colorInput = doc.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'font-controls-panel__color-input';
    colorInput.setAttribute('aria-label', 'Font color');
    colorInput.setAttribute('aria-describedby', 'font-controls-color-help');
    colorControlEl = doc.createElement('span');
    colorControlEl.className = 'font-controls-panel__color-control';
    const colorIndicator = doc.createElement('span');
    colorIndicator.className = 'font-controls-panel__color-indicator';
    colorIndicator.setAttribute('aria-hidden', 'true');
    colorIndicator.textContent = 'A';
    colorControlEl.append(colorInput, colorIndicator);
    const colorHelp = doc.createElement('span');
    colorHelp.id = 'font-controls-color-help';
    colorHelp.className = 'visually-hidden';
    colorHelp.textContent = 'Opens the font color picker.';
    colorField.appendChild(colorLabel);
    colorField.appendChild(colorControlEl);
    colorField.appendChild(colorHelp);
    controlsRow.appendChild(colorField);
    syncFontColorIndicator();

    const alignmentField = doc.createElement('div');
    alignmentFieldEl = alignmentField;
    alignmentField.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--alignment';
    alignmentField.setAttribute('role', 'group');
    alignmentField.setAttribute('aria-label', 'Text alignment');
    const alignmentLabel = doc.createElement('span');
    alignmentLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    alignmentLabel.textContent = 'Alignment';
    const alignmentRow = doc.createElement('div');
    alignmentRow.className = 'font-controls-panel__alignment-buttons';
    alignmentButtons = Object.create(null);
    [
      ['left', 'Align left', 'M3 3h9M3 8h13M3 13h9'],
      ['center', 'Align center', 'M3 3h9M1 8h13M3 13h9'],
      ['right', 'Align right', 'M4 3h9M1 8h13M4 13h9']
    ].forEach(([alignment, label, pathData]) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'font-controls-panel__format-button font-controls-panel__alignment-button';
      button.dataset.textAlign = alignment;
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
      button.setAttribute('aria-describedby', 'font-controls-alignment-help');
      button.setAttribute('aria-pressed', 'false');
      button.disabled = true;
      const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('aria-hidden', 'true');
      const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', pathData);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linecap', 'round');
      icon.appendChild(path);
      button.appendChild(icon);
      alignmentButtons[alignment] = button;
      alignmentRow.appendChild(button);
    });
    alignmentField.appendChild(alignmentLabel);
    alignmentField.appendChild(alignmentRow);
    alignmentHelpEl = doc.createElement('span');
    alignmentHelpEl.id = 'font-controls-alignment-help';
    alignmentHelpEl.className = 'visually-hidden';
    alignmentHelpEl.textContent = 'Alignment applies to the whole selected title block.';
    alignmentField.appendChild(alignmentHelpEl);
    controlsRow.appendChild(alignmentField);

    legendBorderFieldEl = doc.createElement('label');
    legendBorderFieldEl.className = 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--legend-border';
    legendBorderFieldEl.hidden = true;
    const legendBorderLabel = doc.createElement('span');
    legendBorderLabel.className = 'font-controls-panel__field-label additional-line-controls-panel__field-label';
    legendBorderLabel.textContent = 'Legend border';
    const legendBorderParts = toolbarApi.createBorderStyleControl({
      chipTitle: 'Click to edit legend border color. Wheel or Alt+drag to adjust border width.',
      chipAriaLabel: 'Legend border color and width',
      includeThicknessInput: true,
      thicknessInputClass: 'font-controls-panel__input additional-line-controls-panel__input additional-line-controls-panel__input--small',
      thicknessInputAttrs: {
        min: '0',
        max: '10',
        step: '0.25',
        placeholder: '0',
        'aria-label': 'Legend border width',
        'data-undo-ignore': '1'
      },
      colorInputClass: 'shared-border-style-input font-controls-panel__color-input',
      colorInputAttrs: {
        'aria-label': 'Legend border color',
        'data-undo-ignore': '1'
      }
    });
    legendBorderWidthInput = legendBorderParts.thicknessInput;
    legendBorderColorInput = legendBorderParts.colorInput;
    legendBorderChipEl = legendBorderParts.chip;
    legendBorderChipPreviewEl = legendBorderParts.preview;
    legendBorderChipValueEl = legendBorderParts.value;
    legendBorderFieldEl.appendChild(legendBorderLabel);
    legendBorderFieldEl.appendChild(legendBorderWidthInput);
    legendBorderFieldEl.appendChild(legendBorderParts.control);

    const legendPatternParts = toolbarApi.createLinePatternField({
      label: 'Pattern',
      fieldClass: 'font-controls-panel__field additional-line-controls-panel__field font-controls-panel__field--legend-pattern',
      labelClass: 'font-controls-panel__field-label additional-line-controls-panel__field-label',
      selectClass: 'font-controls-panel__input additional-line-controls-panel__input additional-line-controls-panel__input--select',
      selectAttrs: { 'aria-label': 'Legend border style' },
      options: [
        { value: 'solid', label: 'Solid' },
        { value: 'dashed', label: 'Dashed' },
        { value: 'dotted', label: 'Dotted' }
      ]
    });
    legendBorderPatternFieldEl = legendPatternParts?.field || null;
    legendBorderPatternSelect = legendPatternParts?.select || null;
    if(legendBorderPatternFieldEl){
      legendBorderPatternFieldEl.hidden = true;
    }

    const legendTransparencyParts = toolbarApi.createTransparencyControl({
      wrapClass: 'additional-line-controls-panel__range font-controls-panel__legend-transparency-range',
      inputClass: 'additional-line-controls-panel__transparency-input',
      inputAttrs: {
        min: '0',
        max: '100',
        step: '1',
        value: '0',
        'aria-label': 'Legend border transparency',
        'data-undo-ignore': '1'
      },
      valueClass: 'additional-line-controls-panel__range-value',
      valueText: '0%'
    });
    const legendTransparencyFieldParts = toolbarApi.createLabeledField({
      fieldClass: 'font-controls-panel__field additional-line-controls-panel__field additional-line-controls-panel__field--transparency font-controls-panel__field--legend-transparency',
      label: 'Transparency',
      labelClass: 'font-controls-panel__field-label additional-line-controls-panel__field-label',
      control: legendTransparencyParts?.wrap || null
    });
    legendBorderTransparencyFieldEl = legendTransparencyFieldParts?.field || null;
    legendBorderTransparencyInput = legendTransparencyParts?.input || null;
    legendBorderTransparencyValueEl = legendTransparencyParts?.value || null;
    if(legendBorderTransparencyFieldEl){
      legendBorderTransparencyFieldEl.hidden = true;
    }

    const ensureLegendWidthInteraction = () => {
      const context = currentLegendFrameContext();
      if(!context){ return null; }
      if(!legendBorderWidthInteraction || legendBorderWidthInteraction.context.storeKey !== context.storeKey){
        legendBorderWidthInteraction = { context, before: getLegendFrameStyle(context) };
      }
      return legendBorderWidthInteraction;
    };
    const ensureLegendColorInteraction = () => {
      const context = currentLegendFrameContext();
      if(!context){ return null; }
      if(!legendBorderColorInteraction || legendBorderColorInteraction.context.storeKey !== context.storeKey){
        legendBorderColorInteraction = { context, before: getLegendFrameStyle(context) };
      }
      return legendBorderColorInteraction;
    };
    const ensureLegendTransparencyInteraction = () => {
      const context = currentLegendFrameContext();
      if(!context){ return null; }
      if(!legendBorderTransparencyInteraction || legendBorderTransparencyInteraction.context.storeKey !== context.storeKey){
        legendBorderTransparencyInteraction = { context, before: getLegendFrameStyle(context) };
      }
      return legendBorderTransparencyInteraction;
    };
    const applyLegendPatch = (interaction, patch, reason, options = {}) => {
      if(!interaction?.context){ return null; }
      const current = getLegendFrameStyle(interaction.context);
      const next = normalizeLegendFrameStyle({ ...current, ...(patch || {}) });
      writeLegendFrameStyle(interaction.context, next, {
        reason: reason || 'legend-frame-input',
        dispatch: options.dispatch !== false
      });
      return next;
    };

    legendBorderWidthInput?.addEventListener('input', () => {
      const interaction = ensureLegendWidthInteraction();
      if(!interaction){ return; }
      applyLegendPatch(interaction, {
        legendBorderWidth: sanitizeLegendBorderWidth(legendBorderWidthInput.value)
      }, 'legend-border-width-live', { dispatch: false });
    });
    legendBorderWidthInput?.addEventListener('change', () => {
      const interaction = ensureLegendWidthInteraction();
      if(!interaction){ return; }
      const next = applyLegendPatch(interaction, {
        legendBorderWidth: sanitizeLegendBorderWidth(legendBorderWidthInput.value)
      }, 'legend-border-width-commit');
      if(next){ recordLegendFrameUndo(interaction.context, interaction.before, next, 'width'); }
      legendBorderWidthInteraction = null;
    });
    toolbarApi.bindNumericWheelEnd?.(legendBorderWidthInput, detail => {
      if(detail.committed !== true){ legendBorderWidthInteraction = null; }
    });
    toolbarApi.bindNumericWheelProxy?.(legendBorderChipEl, legendBorderWidthInput);

    const onLegendBorderDragMove = evt => {
      if(!legendBorderDragState || !legendBorderWidthInput){ return; }
      const deltaX = evt.clientX - legendBorderDragState.startX;
      const steps = Math.round(deltaX / 8);
      const step = toolbarApi.getNumericWheelStep?.(legendBorderWidthInput) || Number(legendBorderWidthInput.step) || 0.25;
      legendBorderWidthInput.value = String(legendBorderDragState.startValue + (steps * step));
      legendBorderWidthInput.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const cleanupLegendBorderDrag = () => {
      global.removeEventListener('mousemove', onLegendBorderDragMove);
      global.removeEventListener('mouseup', onLegendBorderDragEnd);
      legendBorderDragCleanup = null;
    };
    const onLegendBorderDragEnd = () => {
      const shouldCommit = !!legendBorderDragState && !!legendBorderWidthInput;
      legendBorderDragState = null;
      if(shouldCommit){
        legendBorderWidthInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      cleanupLegendBorderDrag();
    };
    legendBorderChipEl?.addEventListener('mousedown', evt => {
      if(!evt.altKey || evt.button !== 0 || !legendBorderWidthInput){ return; }
      evt.preventDefault();
      suppressLegendBorderChipClick = true;
      if(typeof legendBorderDragCleanup === 'function'){
        legendBorderDragCleanup();
      }
      legendBorderDragState = {
        startX: evt.clientX,
        startValue: sanitizeLegendBorderWidth(legendBorderWidthInput.value)
      };
      legendBorderDragCleanup = cleanupLegendBorderDrag;
      global.addEventListener('mousemove', onLegendBorderDragMove);
      global.addEventListener('mouseup', onLegendBorderDragEnd);
    });

    legendBorderColorInput?.addEventListener('input', () => {
      const interaction = ensureLegendColorInteraction();
      if(!interaction){ return; }
      applyLegendPatch(interaction, {
        legendBorderColor: sanitizeLegendBorderColor(legendBorderColorInput.value)
      }, 'legend-border-color-live', { dispatch: false });
    });
    legendBorderColorInput?.addEventListener('change', () => {
      const interaction = ensureLegendColorInteraction();
      if(!interaction){ return; }
      const next = applyLegendPatch(interaction, {
        legendBorderColor: sanitizeLegendBorderColor(legendBorderColorInput.value)
      }, 'legend-border-color-commit');
      if(next){ recordLegendFrameUndo(interaction.context, interaction.before, next, 'color'); }
      legendBorderColorInteraction = null;
    });

    if(typeof Shared.openColorPicker === 'function'){
      legendBorderChipEl?.addEventListener('click', evt => {
        if(suppressLegendBorderChipClick){
          suppressLegendBorderChipClick = false;
          evt.preventDefault();
          evt.stopPropagation();
          return;
        }
        evt.preventDefault();
        evt.stopPropagation();
        const overlayEl = Shared.openColorPicker({
          anchor: legendBorderChipEl,
          color: legendBorderColorInput?.value || LEGEND_FRAME_DEFAULTS.legendBorderColor,
          element: legendBorderColorInput,
          onInput(value){
            if(!legendBorderColorInput){ return; }
            legendBorderColorInput.value = sanitizeLegendBorderColor(value);
            legendBorderColorInput.dispatchEvent(new Event('input', { bubbles: true }));
          },
          onChange(value){
            if(!legendBorderColorInput){ return; }
            legendBorderColorInput.value = sanitizeLegendBorderColor(value);
            legendBorderColorInput.dispatchEvent(new Event('change', { bubbles: true }));
          },
          onClose(){
            if(typeof legendBorderPickerCleanup === 'function'){
              legendBorderPickerCleanup();
              legendBorderPickerCleanup = null;
            }
            legendBorderColorInteraction = null;
            legendBorderWidthInteraction = null;
          }
        });
        if(typeof legendBorderPickerCleanup === 'function'){
          legendBorderPickerCleanup();
          legendBorderPickerCleanup = null;
        }
        legendBorderPickerCleanup = toolbarApi.attachColorPickerNumericSection?.(overlayEl, {
          canonicalInput: legendBorderWidthInput,
          title: 'Border width',
          ariaLabel: 'Legend border width',
          sectionClass: 'shared-color-picker__section--legend-border'
        }) || null;
      });
    }else if(typeof Shared.attachColorPickerNear === 'function'){
      Shared.attachColorPickerNear(legendBorderColorInput);
      legendBorderChipEl?.addEventListener('click', evt => {
        if(suppressLegendBorderChipClick){
          suppressLegendBorderChipClick = false;
          evt.preventDefault();
          evt.stopPropagation();
          return;
        }
        evt.preventDefault();
        legendBorderColorInput?.click?.();
      });
    }

    legendBorderPatternSelect?.addEventListener('change', () => {
      const context = currentLegendFrameContext();
      if(!context){ return; }
      const before = getLegendFrameStyle(context);
      const next = normalizeLegendFrameStyle({
        ...before,
        legendBorderPattern: sanitizeLegendBorderPattern(legendBorderPatternSelect.value)
      });
      writeLegendFrameStyle(context, next, { reason: 'legend-border-pattern' });
      recordLegendFrameUndo(context, before, next, 'style');
    });

    legendBorderTransparencyInput?.addEventListener('input', () => {
      const interaction = ensureLegendTransparencyInteraction();
      if(!interaction){ return; }
      applyLegendPatch(interaction, {
        legendBorderTransparency: sanitizeLegendBorderTransparency(legendBorderTransparencyInput.value)
      }, 'legend-border-transparency-live', { dispatch: false });
    });
    legendBorderTransparencyInput?.addEventListener('change', () => {
      const interaction = ensureLegendTransparencyInteraction();
      if(!interaction){ return; }
      const next = applyLegendPatch(interaction, {
        legendBorderTransparency: sanitizeLegendBorderTransparency(legendBorderTransparencyInput.value)
      }, 'legend-border-transparency-commit');
      if(next){ recordLegendFrameUndo(interaction.context, interaction.before, next, 'transparency'); }
      legendBorderTransparencyInteraction = null;
    });

    logDebug('format toggles initialized', { toggleCount: formatButtonsRow.children.length });
    resolveFormatRowWidth();

    Shared.graphPresentationToolbar?.ensure?.(panelEl);
    mountLegendAppearanceControls();

    footerEl = doc.createElement('div');
    footerEl.className = 'font-controls-panel__footer';
    panelEl.appendChild(footerEl);
    refreshScopeFooter();

    updatePanelContext();
    console.debug('Debug: font controls layout refreshed', { sections: controlsRow.children.length, closeButton: false }); // Debug: layout ready

    updatePreviewText();
    updatePreviewFromInputs();

    if(typeof Shared.attachColorPickerNear === 'function'){
      Shared.attachColorPickerNear(colorInput);
    }

    function resolveStorePayloadForPatch(storeContext, patch){
      const normalizedPatch = (patch && typeof patch === 'object') ? patch : {};
      const existingSnapshot = cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, { reason: 'font-scope-patch-read' })) || {};
      return applyStylePatchToSnapshot(existingSnapshot, normalizedPatch);
    }

    function captureScopeStylesForUndo(storeContext, options = {}){
      const captureWholeScope = options.captureWholeScope === true || isBulkStoreKey(storeContext?.storeKey);
      if(!storeContext || !captureWholeScope || !storeContext.scopeId){
        return null;
      }
      return cloneScopeStylesSnapshot(exportScopeStyles(storeContext.scopeId, {
        tabId: storeContext.tabId || null
      }));
    }

    function commitFontFamily(rawValue, meta){
      if(!currentTarget){ return; }
      const storeContext = resolveStoreContext(currentTarget, { scopeId: currentScope, key: currentKey });
      const value = (rawValue || '').trim();
      const inlineResult = handleInlineSelectionPatch({ fontFamily: value || null }, {
        source: meta?.source || 'unknown',
        action: 'font-family'
      });
      if(inlineResult.handled){
        updatePreviewFromInputs();
        return;
      }
      if(Shared.checkpointInlineTitleEditForTab?.(storeContext.tabId,'before-font-command') === false) return;
      const prevStyle = captureStyleSnapshot(currentTarget);
      const prevStoreStyle = cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, { reason: 'font-family-prev-store' }));
      const prevScopeStyles = captureScopeStylesForUndo(storeContext);
      const storePayload = resolveStorePayloadForPatch(
        storeContext,
        { fontFamily: value || null }
      );
      const patchKeys = ['fontFamily'];
      if(!commitDirectFontStyle(currentTarget,storePayload,storeContext,patchKeys,
        ()=>applyDirectStyleToken(currentTarget,'font-family',value || null))){
        syncPanelStateFromTarget();updatePreviewFromInputs();return;
      }
      const nextStyle = captureStyleSnapshot(currentTarget);
      const nextScopeStyles = captureScopeStylesForUndo(storeContext);
      if(inlineResult.entire){
        const inlineState = getInlineState(currentTarget);
        if(inlineState && inlineState.baseStyle){
          inlineState.baseStyle.fontFamily = value || null;
        }
      }
      updatePreviewFromInputs();
      recordStyleUndo(currentTarget, prevStyle, nextStyle, {
        label: 'font-family',
        storeContext,
        prevStoreStyle,
        nextStoreStyle: storePayload,
        prevScopeStyles,
        nextScopeStyles,
        patchKeys
      });
      logDebug('font family committed', {
        value: value || null,
        source: meta?.source || 'unknown',
        text: currentTarget.textContent
      });
    }

    fontInput.addEventListener('change', () => {
      if(!currentTarget){ return; }
      const value = fontInput.value.trim();
      commitFontFamily(value, { source: 'input-change' });
      syncFontInputValue(value, { source: 'input-change' });
    });

    fontInput.addEventListener('input', (evt) => {
      const rawValue = fontInput.value;
      applyInlineFontAutocomplete(rawValue, { reason: evt?.inputType || 'input' });
      updatePreviewFromInputs();
      if(fontMenuVisible){
        filterFontMenuOptions(fontInput.value);
        highlightFontMenuSelection(fontInput.value);
      }
      logDebug('fontInput input preview', { value: fontInput.value });
    });

    fontInput.addEventListener('focus', () => {
      highlightFontMenuSelection(fontInput.value);
    });

    fontInput.addEventListener('keydown', (evt) => {
      if(evt.key === 'ArrowDown'){
        evt.preventDefault();
        if(fontMenuVisible){
          moveFontMenuActive(1);
        }else{
          openFontMenu('input-arrow', { focusOption: 'active' });
        }
      } else if(evt.key === 'ArrowUp'){
        evt.preventDefault();
        if(fontMenuVisible){
          moveFontMenuActive(-1);
        }else{
          openFontMenu('input-arrow', { focusOption: 'last' });
        }
      } else if(evt.key === 'Home' && fontMenuVisible){
        evt.preventDefault();
        setFontMenuActiveEdge('first');
      } else if(evt.key === 'End' && fontMenuVisible){
        evt.preventDefault();
        setFontMenuActiveEdge('last');
      } else if(evt.key === 'Escape' && fontMenuVisible){
        evt.preventDefault();
        closeFontMenu('input-escape');
      } else if(evt.key === 'Enter' && fontMenuVisible){
        const activeOption = getActiveFontMenuOption();
        if(activeOption){
          evt.preventDefault();
          activeOption.click();
        }
      } else if(evt.key === 'Tab' && fontMenuVisible){
        closeFontMenu('input-tab');
      }
    });

    colorInput.addEventListener('input', () => {
      syncFontColorIndicator();
      if(!currentTarget) return;
      const storeContext = resolveStoreContext(currentTarget, { scopeId: currentScope, key: currentKey });
      const val = colorInput.value;
      const inlineResult = handleInlineSelectionPatch({ fill: val }, {
        source: 'color-input',
        action: 'fill'
      });
      if(inlineResult.handled){
        updatePreviewFromInputs();
        return;
      }
      if(Shared.checkpointInlineTitleEditForTab?.(storeContext.tabId,'before-font-command') === false) return;
      const prevStyle = captureStyleSnapshot(currentTarget);
      const prevStoreStyle = cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, { reason: 'fill-prev-store' }));
      const prevScopeStyles = captureScopeStylesForUndo(storeContext);
      const storePayload = resolveStorePayloadForPatch(
        storeContext,
        { fill: val }
      );
      const patchKeys = ['fill'];
      if(!commitDirectFontStyle(currentTarget,storePayload,storeContext,patchKeys,
        ()=>applyDirectStyleToken(currentTarget,'fill',val))){
        syncPanelStateFromTarget();updatePreviewFromInputs();return;
      }
      const nextStyle = captureStyleSnapshot(currentTarget);
      const nextScopeStyles = captureScopeStylesForUndo(storeContext);
      if(inlineResult.entire){
        const inlineState = getInlineState(currentTarget);
        if(inlineState && inlineState.baseStyle){
          inlineState.baseStyle.fill = val;
        }
      }
      updatePreviewFromInputs();
      recordStyleUndo(currentTarget, prevStyle, nextStyle, {
        label: 'fill',
        storeContext,
        prevStoreStyle,
        nextStoreStyle: storePayload,
        prevScopeStyles,
        nextScopeStyles,
        patchKeys
      });
      logDebug('colorInput input', { value: val, text: currentTarget.textContent });
    });

    let sizeWheelInteraction = null;
    const hasActiveInlineSelectionForSize = () => {
      if(!currentTarget){ return false; }
      if(isContentEditableTarget(currentTarget)){
        const resolved = resolveContentEditableSelectionRange(currentTarget);
        return !!(resolved?.range && !resolved.range.collapsed);
      }
      const inlineState = getInlineState(currentTarget);
      if(!inlineState || typeof inlineState.describeSelection !== 'function'){
        return false;
      }
      try{
        return inlineState.describeSelection()?.hasSelection === true;
      }catch(_err){
        return false;
      }
    };
    const captureSizeUndoBaseline = () => {
      if(!currentTarget){ return null; }
      const storeContext = resolveStoreContext(currentTarget, { scopeId: currentScope, key: currentKey });
      if(!hasActiveInlineSelectionForSize()
        && Shared.checkpointInlineTitleEditForTab?.(storeContext.tabId,'before-font-command') === false) return null;
      return {
        target: currentTarget,
        prevStyle: captureStyleSnapshot(currentTarget),
        storeContext,
        prevStoreStyle: cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, { reason: 'font-size-prev-store' })),
        prevScopeStyles: captureScopeStylesForUndo(storeContext)
      };
    };

    function applySizeValueChange(meta = {}){
      if(!currentTarget || !sizeInput){ return; }
      const baseline = meta.undoBaseline && meta.undoBaseline.target === currentTarget
        ? meta.undoBaseline
        : captureSizeUndoBaseline();
      if(!baseline){ return; }
      const shouldRecordUndo = meta.recordUndo !== false;
      const { prevStyle, storeContext, prevStoreStyle, prevScopeStyles } = baseline;
      const normalized = normalizeFontSizeValue(sizeInput.value, { source: meta.source || 'change' });
      sizeInput.value = normalized;
      highlightSizeMenuSelection(normalized);
      const raw = normalized.trim();
      let val = null;
      const displayScale = resolveActiveFontSizeDisplayScale(currentTarget);
      if(raw){
        const numeric = parseFloat(raw);
        if(Number.isFinite(numeric)){
          val = `${numeric / displayScale}pt`;
        }
      }
      const inlineResult = handleInlineSelectionPatch({ fontSize: val }, {
        source: meta.source || 'size-change',
        action: 'font-size'
      });
      if(inlineResult.handled){
        updatePreviewFromInputs();
        return;
      }
      const resizeReference = currentFontResizeReference(currentTarget);
      const storePayload = resolveStorePayloadForPatch(
        storeContext,
        {
          fontSize: val || null,
          fontSizeResizeReference: val ? resizeReference : null,
          fontSizeDisplayScaleReference: val && displayScale !== 1 ? displayScale : null
        }
      );
      const patchKeys = ['fontSize'];
      if(!commitDirectFontStyle(currentTarget,storePayload,storeContext,patchKeys,()=>{
        applyDirectStyleToken(currentTarget,'font-size',val || null);
        if(currentTarget.dataset){
          if(val && displayScale !== 1) currentTarget.dataset.fontSizeDisplayScaleReference = String(displayScale);
          else delete currentTarget.dataset.fontSizeDisplayScaleReference;
        }
      })){
        syncPanelStateFromTarget();updatePreviewFromInputs();return;
      }
      const nextStyle = captureStyleSnapshot(currentTarget);
      const nextScopeStyles = captureScopeStylesForUndo(storeContext);
      if(inlineResult.entire){
        const inlineState = getInlineState(currentTarget);
        if(inlineState && inlineState.baseStyle){
          inlineState.baseStyle.fontSize = val;
        }
      }
      updatePreviewFromInputs();
      if(shouldRecordUndo){
        recordStyleUndo(currentTarget, prevStyle, nextStyle, {
          label: 'font-size',
          storeContext,
          prevStoreStyle,
          nextStoreStyle: storePayload,
          prevScopeStyles,
          nextScopeStyles,
          patchKeys
        });
      }
      logDebug('sizeInput change', {
        value: raw,
        applied: nextStyle?.fontSize || null,
        text: currentTarget.textContent,
        phase: shouldRecordUndo ? 'commit' : 'live'
      });
    }

    sizeInput.addEventListener('change', () => {
      const wheelCommit = toolbarApi.getNumericWheelPhase?.(sizeInput) === 'commit';
      const baseline = wheelCommit ? sizeWheelInteraction : null;
      sizeWheelInteraction = null;
      applySizeValueChange({
        source: wheelCommit ? 'wheel-commit' : 'change',
        undoBaseline: baseline || undefined
      });
    });

    toolbarApi?.bindNumericWheelEnd?.(sizeInput, detail => {
      if(detail.committed !== true){
        sizeWheelInteraction = null;
      }
    });

    sizeInput.addEventListener('input', () => {
      const currentValue = sizeInput.value;
      const clamped = clampFontSizeDuringInput(currentValue);
      if(clamped !== currentValue){
        sizeInput.value = clamped;
      }
      highlightSizeMenuSelection(sizeInput.value);
      updatePreviewFromInputs();
      const wheelLive = toolbarApi.getNumericWheelPhase?.(sizeInput) === 'live';
      if(wheelLive && currentTarget && !hasActiveInlineSelectionForSize()){
        if(!sizeWheelInteraction || sizeWheelInteraction.target !== currentTarget){
          sizeWheelInteraction = captureSizeUndoBaseline();
        }
        applySizeValueChange({
          source: 'wheel-live',
          recordUndo: false,
          undoBaseline: sizeWheelInteraction || undefined
        });
      }
      logDebug('sizeInput input preview', { value: sizeInput.value, wheelLive });
    });

    sizeInput.addEventListener('keydown', (evt) => {
      if(evt.key === 'ArrowDown'){
        evt.preventDefault();
        if(sizeMenuVisible){
          moveSizeMenuActive(1);
        }else{
          openSizeMenu('input-arrow', { focusOption: 'active' });
        }
      } else if(evt.key === 'ArrowUp'){
        evt.preventDefault();
        if(sizeMenuVisible){
          moveSizeMenuActive(-1);
        }else{
          openSizeMenu('input-arrow', { focusOption: 'last' });
        }
      } else if(evt.key === 'Home' && sizeMenuVisible){
        evt.preventDefault();
        setSizeMenuActiveEdge('first');
      } else if(evt.key === 'End' && sizeMenuVisible){
        evt.preventDefault();
        setSizeMenuActiveEdge('last');
      } else if(evt.key === 'Escape' && sizeMenuVisible){
        evt.preventDefault();
        closeSizeMenu('input-escape');
      } else if(evt.key === 'Enter' && sizeMenuVisible){
        const activeOption = getActiveSizeMenuOption();
        if(activeOption){
          evt.preventDefault();
          activeOption.click();
        }
      } else if(evt.key === 'Tab' && sizeMenuVisible){
        closeSizeMenu('input-tab');
      }
    });

    const toggleHandler = (btn, attr, activeValue, propKey, options) => {
      if(!btn){ return; }
      const config = options || {};
      btn.addEventListener('click', () => {
        if(!currentTarget) return;
        const storeContext = resolveStoreContext(currentTarget, { scopeId: currentScope, key: currentKey });
        const isActive = btn.dataset.active === '1';
        const nextActive = !isActive;
        setToggleState(btn, nextActive);
        const patch = {};
        if(propKey){
          patch[propKey] = nextActive ? activeValue : null;
        }
        if(typeof config.onTogglePrepare === 'function'){
          config.onTogglePrepare({ nextActive, patch, attr, activeValue, propKey });
        }
        const inlineResult = handleInlineSelectionPatch(patch, {
          source: `${attr}-toggle`,
          action: attr,
          active: nextActive
        });
        if(inlineResult.handled){
          updatePreviewFromInputs();
          return;
        }
        if(Shared.checkpointInlineTitleEditForTab?.(storeContext.tabId,'before-font-command') === false){
          syncPanelStateFromTarget();updatePreviewFromInputs();return;
        }
        const prevStyle = captureStyleSnapshot(currentTarget);
        const prevStoreStyle = cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, { reason: `${attr}-prev-store` }));
        const prevScopeStyles = captureScopeStylesForUndo(storeContext);
        const storePayload = resolveStorePayloadForPatch(
          storeContext,
          patch
        );
        const patchKeys = normalizeStylePatchKeys(patch);
        if(!commitDirectFontStyle(currentTarget,storePayload,storeContext,patchKeys,
          ()=>applyDirectStyleToken(currentTarget,attr,nextActive ? activeValue : null))){
          syncPanelStateFromTarget();updatePreviewFromInputs();return;
        }
        const nextStyle = captureStyleSnapshot(currentTarget);
        const nextScopeStyles = captureScopeStylesForUndo(storeContext);
        if(inlineResult.entire && propKey){
          const inlineState = getInlineState(currentTarget);
          if(inlineState && inlineState.baseStyle){
            inlineState.baseStyle[propKey] = nextActive ? activeValue : null;
          }
        }
        updatePreviewFromInputs();
        recordStyleUndo(currentTarget, prevStyle, nextStyle, {
          label: attr,
          storeContext,
          prevStoreStyle,
          nextStoreStyle: storePayload,
          prevScopeStyles,
          nextScopeStyles,
          patchKeys
        });
        logDebug('toggle change', { attr, active: nextActive, text: currentTarget.textContent });
        if(typeof config.onToggleApplied === 'function'){
          config.onToggleApplied({ nextActive });
        }
      });
    };

    toggleHandler(boldToggle, 'font-weight', 'bold', 'fontWeight');
    toggleHandler(italicToggle, 'font-style', 'italic', 'fontStyle');
    toggleHandler(underlineToggle, 'text-decoration', 'underline', 'textDecoration');
    toggleHandler(subscriptToggle, 'baseline-shift', 'sub', 'baselineShift', {
      onTogglePrepare({ nextActive }){
        if(nextActive){
          setToggleState(superscriptToggle, false);
        }
      }
    });
    toggleHandler(superscriptToggle, 'baseline-shift', 'super', 'baselineShift', {
      onTogglePrepare({ nextActive }){
        if(nextActive){
          setToggleState(subscriptToggle, false);
        }
      }
    });

    Object.entries(alignmentButtons).forEach(([alignment, button]) => {
      button.addEventListener('click', () => {
        const target = currentTarget;
        if(!target) return;
        const scopeMode = activeScopeMode || FONT_SCOPE_SELECTION;
        if(![FONT_SCOPE_SELECTION, FONT_SCOPE_GRAPH].includes(scopeMode)) return;
        const titleTarget = Shared.textBlock?.isTitleRole(target.dataset?.fontRole) === true
          && target.namespaceURI === SVG_NS;
        const graphTitleTargets = scopeMode === FONT_SCOPE_GRAPH
          ? resolveSupportedTitleTargets(target)
          : [];
        if(scopeMode === FONT_SCOPE_SELECTION && !titleTarget) return;
        if(scopeMode === FONT_SCOPE_GRAPH && graphTitleTargets.length === 0) return;
        const storeContext = resolveStoreContext(target, {
          scopeId: currentScope,
          key: currentKey,
          mode: scopeMode
        });
        if(Shared.checkpointInlineTitleEditForTab?.(storeContext.tabId,'before-font-command') === false) return;
        const beforeEffective = resolveEffectiveStyleForNode(target).style || captureStyleSnapshot(target) || {};
        const beforeAlignment = beforeEffective.textAlign || target.dataset?.titleTextAlign || 'center';
        const prevStoreStyle = cloneStyleSnapshot(getStoredStyle(storeContext.storeKey, {
          reason: 'text-alignment-prev-store'
        }));
        if(scopeMode === FONT_SCOPE_SELECTION && beforeAlignment === alignment) return;
        if(scopeMode === FONT_SCOPE_GRAPH){
          const alreadyUniform = graphTitleTargets.every(node => {
            const style = resolveEffectiveStyleForNode(node).style || {};
            return Shared.textBlock.normalizeAlignment(
              style.textAlign || node.dataset?.titleTextAlign || node.getAttribute?.('text-anchor'),
              'center'
            ) === alignment;
          });
          if(alreadyUniform && prevStoreStyle?.textAlign === alignment) return;
        }
        const captureWholeScope = scopeMode === FONT_SCOPE_GRAPH;
        const prevScopeStyles = captureScopeStylesForUndo(storeContext, { captureWholeScope });
        const patch = { textAlign: alignment };
        const nextStoreStyle = resolveStorePayloadForPatch(storeContext, patch);
        const patchKeys = ['textAlign'];
        if(!commitDirectFontStyle(target,nextStoreStyle,storeContext,patchKeys)){
          syncPanelStateFromTarget();updatePreviewFromInputs();return;
        }
        const nextEffective = resolveEffectiveStyleForNode(target).style || {};
        applyStyleToNode(target, nextEffective, { patchKeys });
        const nextScopeStyles = captureScopeStylesForUndo(storeContext, { captureWholeScope });
        if(target === currentTarget) syncPanelStateFromTarget();
        recordStyleUndo(target, beforeEffective, nextEffective, {
          label: `text-align-${alignment}`,
          storeContext,
          prevStoreStyle,
          nextStoreStyle,
          prevScopeStyles,
          nextScopeStyles,
          patchKeys,
          captureWholeScope
        });
      });
    });

    doc.addEventListener('keydown', (evt) => {
      if(evt.key === 'Escape' && !evt.defaultPrevented){ closePanel('escape'); }
    });

    doc.addEventListener('click', (evt) => {
      if(!panelEl || panelEl.dataset.open !== '1'){ return; }
      if(isOpenerClickEvent(evt)){ return; }
      const target = evt.target;
      if(panelEl.contains(target)){ return; }
      if(activeHost && target && typeof activeHost.contains === 'function' && activeHost.contains(target)){
        logDebug('panel click ignored (within shared host)', {
          hostScope: activeHost.dataset?.fontToolbarScope || null
        });
        return;
      }
      if(currentTarget && target === currentTarget){ return; }
      if(currentTarget && target && typeof currentTarget.contains === 'function' && currentTarget.contains(target)){ return; }
      if(target?.closest?.('[data-font-editable="1"], [data-font-key]')){
        logDebug('panel click ignored (font editable target)', {});
        return;
      }
      if(target?.closest?.('.inline-edit-overlay')){
        logDebug('panel click ignored (inline edit overlay)', {});
        return;
      }
      if(typeof Shared.isColorPickerOpenFor === 'function' && (Shared.isColorPickerOpenFor(panelEl) || Shared.isColorPickerOpenFor(activeHost))){
        logDebug('panel click ignored (owned color picker open)', {});
        return;
      }
      if(target?.closest?.('.shared-color-picker') || target?.closest?.('[data-font-controls-overlay="1"]')){
        logDebug('panel click ignored (color overlay focus)', {});
        return;
      }
      closePanel('outside');
    });

    logDebug('panel initialized', { fonts: DEFAULT_FONTS.length });
    return panelEl;
  }

  function closePanel(reason){
    if(!panelEl){ return; }
    if(currentTarget && isInlineEditingActive(currentTarget) && reason !== 'escape'){
      logDebug('panel close deferred during inline edit', { reason });
      return;
    }
    closeFontMenu('panel-close');
    closeSizeMenu('panel-close');
    panelEl.style.display = 'none';
    panelEl.dataset.open = '0';
    panelEl.setAttribute('aria-hidden', 'true');
    panelEl.hidden = true;
    try{ Shared.graphPresentationToolbar?.hide?.(); }catch(_err){}
    exitFloatingMode({ trigger: reason || 'close' });
    if(activeHost && panelEl.parentElement === activeHost){
      const significancePanel = activeHost.querySelector('.significance-controls-panel');
      const significanceOpen = !!(significancePanel && significancePanel.dataset?.open === '1');
      if(significanceOpen){
        activeHost.classList.remove('font-toolbar-host--significance-dual');
        activeHost.style.removeProperty('display');
        activeHost.style.removeProperty('grid-auto-flow');
        activeHost.style.removeProperty('grid-auto-columns');
        activeHost.style.removeProperty('column-gap');
        activeHost.style.removeProperty('align-items');
        activeHost.style.removeProperty('justify-content');
        activeHost.style.removeProperty('min-width');
        activeHost.style.removeProperty('max-width');
        activeHost.style.removeProperty('width');
        const dock = activeHost.closest('.workspace-toolbar__dock');
        if(dock){
          dock.style.removeProperty('min-width');
          dock.style.removeProperty('max-width');
          dock.style.removeProperty('width');
        }
      }else{
        hideToolbarHost(activeHost);
        activeHost = null;
      }
    }
    if(typeof legendBorderPickerCleanup === 'function'){
      try{ legendBorderPickerCleanup(); }catch(_err){}
      legendBorderPickerCleanup = null;
    }
    legendBorderWidthInteraction = null;
    legendBorderColorInteraction = null;
    legendBorderTransparencyInteraction = null;
    if(typeof legendBorderDragCleanup === 'function'){
      legendBorderDragCleanup();
    }
    legendBorderDragState = null;
    suppressLegendBorderChipClick = false;
    setLegendFrameControlsVisible(false);
    try {
      const editHighlight = Shared.editHighlight;
      if(editHighlight && typeof editHighlight.clearText === 'function'){
        editHighlight.clearText(reason || 'close');
        logDebug('text highlight cleared via close', { reason });
      }
    } catch(highlightErr){
      console.error('fontControls.closePanel highlight error', highlightErr);
    }
    clearContentEditableSelectionCache(currentTarget);
    currentTarget = null;
    currentScope = null;
    currentKey = null;
    currentLegendFrameGroup = null;
    openerClickEventRef = null;
    openerClickEventStamp = null;
    logDebug('panel closed', { reason });
  }

  function openPanelForTarget(target, options){
    if(!target){ return; }
    ensurePanel();
    Shared.graphPresentationToolbar?.ensure?.(panelEl);
    mountLegendAppearanceControls();
    let coexistWithComponent = options?.coexistWithComponent === true;
    let coexistComponentClass = typeof options?.coexistComponentClass === 'string' ? options.coexistComponentClass.trim() : '';
    // Ensure axis controls are closed when opening the font (FORMAT) panel.
    // Prevent mixed UI (axis + font + per-component hosts) by closing axisControls.
    currentTarget = target;
    currentScope = options?.scopeId || target.dataset?.fontScope || null;
    currentKey = options?.key || target.dataset?.fontKey || null;
    currentLegendFrameGroup = resolveLegendFrameGroupFromTarget(target);
    if(currentLegendFrameGroup){
      registerLegendFrameGroup(currentLegendFrameGroup, {
        scopeId: currentScope || null,
        tabId: options?.tabId || target.dataset?.fontTabId || null
      });
    }
    rememberOpenerClickEvent(options?.triggerEvent || null);
    if(isContentEditableTarget(currentTarget)){
      cacheContentEditableSelection(currentTarget, 'panel-open');
    }
    const requestedMode = options?.mode
      || resolveInheritedFontDataset(target, 'fontScopeMode')
      || null;
    syncScopeModeForCurrentTarget(requestedMode);
    try {
      const editHighlight = Shared.editHighlight;
      if(editHighlight){
        if(isSvgTextTarget(target) && typeof editHighlight.highlightText === 'function'){
          editHighlight.highlightText(target);
          logDebug('text highlight requested', { scope: currentScope, key: currentKey });
        }else if(typeof editHighlight.clearText === 'function'){
          editHighlight.clearText('non-svg-target');
        }
      }
    } catch(highlightErr){
      console.error('fontControls.openPanelForTarget highlight error', highlightErr);
    }
    if(!panelEl){ return; }
    // Block generic hideAll calls triggered in the same click cycle.
    suppressGenericHideAll(300, options?.reason || 'font-panel-open');
    // ensure any per-component toolbar hosts are hidden before opening the font panel
    if(!coexistWithComponent){
      try{ hideComponentHosts(); }catch(e){}
    }
    // also close axis/grid controls so the font panel is the only active FORMAT UI
    try{
      const axisControls = Shared?.axisControls || (global && global.Shared && global.Shared.axisControls);
      if(axisControls && typeof axisControls.close === 'function'){
        try{ axisControls.close('font-open'); }catch(e){}
      }
    }catch(e){}
    try{
      const gridControls = Shared?.gridControls || (global && global.Shared && global.Shared.gridControls);
      if(gridControls && typeof gridControls.close === 'function'){
        try{ gridControls.close('font-open'); }catch(e){}
      }
    }catch(e){}
    const providedHost = options?.host && options.host.nodeType === 1 ? options.host : null;
    const host = providedHost || resolveToolbarHost(currentScope);
    if(host){
      const existingHeatmapPalette = currentScope === 'heatmap'
        ? host.querySelector('.heatmap-palette-controls-panel')
        : null;
      if(existingHeatmapPalette){
        coexistWithComponent = true;
        if(!coexistComponentClass){
          coexistComponentClass = 'font-toolbar-host--heatmap-dual';
        }
      }
      if(activeHost && activeHost !== host){
        hideToolbarHost(activeHost);
      }
      const companionPanels = coexistWithComponent
        ? Array.from(host.children).filter(child => child.matches('.significance-controls-panel, .heatmap-palette-controls-panel'))
        : [];
      const presentationPanels = Shared.graphPresentationToolbar?.panels?.(panelEl) || [];
      Shared.getWorkspaceToolbarApi().mountPanels(host, [...companionPanels, panelEl, ...presentationPanels]);
      activeHost = host;
      showToolbarHost(host);
      if(coexistWithComponent){
        if(coexistComponentClass){
          host.classList.add(coexistComponentClass);
        }
        if(coexistComponentClass.indexOf('significance') !== -1){
          host.classList.add('font-toolbar-host--significance');
        }
      }
      // Remove any inline alignment overrides so CSS controls centering
      try{
        host.style.removeProperty('align-items');
        host.style.removeProperty('justify-content');
      }catch(e){}
    } else {
      if(activeHost){
        hideToolbarHost(activeHost);
      }
      activeHost = null;
      logDebug('panel host unavailable', { scope: currentScope, key: currentKey });
    }

    panelEl.style.display = 'flex';
    panelEl.hidden = false;
    panelEl.setAttribute('aria-hidden', 'false');
    panelEl.dataset.open = '1';
    panelEl.style.left = '';
    panelEl.style.top = '';
    if(currentScope){
      panelEl.dataset.scope = currentScope;
    } else {
      delete panelEl.dataset.scope;
    }

    syncPanelStateFromTarget();
    ensurePlacementMonitoring();
    updateFloatingState('open');
    scheduleFontToolbarWidthSync('panel-open');
    logDebug('panel opened', {
      scope: currentScope,
      key: currentKey,
      text: target.textContent,
      hostScope: activeHost?.dataset?.fontToolbarScope || null
    });
  }

  function resolveInheritedFontDataset(node, key){
    if(!node){ return null; }
    const direct = node.dataset?.[key];
    if(direct !== undefined && direct !== null && direct !== ''){
      return direct;
    }
    const attr = `data-${String(key || '').replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;
    const owner = typeof node.closest === 'function' ? node.closest(`[${attr}]`) : null;
    return owner?.dataset?.[key] || null;
  }

  function ensureDeferredTextRegistration(node, options = {}){
    if(!node || !deferredTextNodes.has(node)){
      return false;
    }
    const svg = options.svg || node.ownerSVGElement || null;
    const scopeId = resolveInheritedFontDataset(node, 'fontScope') || svgScopeMap.get(svg) || null;
    const key = node.dataset?.fontKey || null;
    const collection = node.dataset?.fontCollection || null;
    const tabToken = resolveStoreTabToken({
      node,
      tabId: resolveInheritedFontDataset(node, 'fontTabId') || svg?.dataset?.fontTabId || null
    });
    const storeKey = buildStoreKey(scopeId, key, { node, tabId: tabToken });
    const graphStoreKey = buildStoreKey(scopeId, GRAPH_SCOPE_TOKEN, { node, tabId: tabToken });
    const collectionToken = fontCollectionStoreToken(normalizeFontCollection(collection, node.dataset?.fontRole));
    const collectionStoreKey = collectionToken
      ? buildStoreKey(scopeId, collectionToken, { node, tabId: tabToken })
      : null;
    registerNodeForKey(node, storeKey);
    if(collectionStoreKey){ registerNodeForKey(node, collectionStoreKey); }
    if(graphStoreKey !== storeKey){
      registerNodeForKey(node, graphStoreKey);
    }
    deferredTextNodes.delete(node);
    applyEffectiveStyleForNode(node, { storeKey, clearWhenEmpty: false });
    return true;
  }

  function handleSvgClick(evt){
    let target = evt.target;
    if(!target){ return; }
    let frameGroup = resolveLegendFrameGroupFromTarget(target);
    if(target.tagName?.toLowerCase() !== 'text'){
      const isLegendFrame = target.matches?.('[data-font-legend-frame="1"]') === true;
      if(isLegendFrame && frameGroup){
        target = frameGroup.querySelector?.('text[data-font-key], text') || target;
      }else if(typeof target.closest === 'function'){
        const ownerText = target.closest('text');
        if(ownerText){ target = ownerText; }
      }
    }
    if(!target || target.tagName?.toLowerCase() !== 'text'){ return; }
    // Significance labels open their combined comparison/font controls at the target.
    if(target.dataset?.significanceControl === '1'){ return; }
    frameGroup = frameGroup || resolveLegendFrameGroupFromTarget(target);
    const isFrameText = !!frameGroup;
    const editableFlag = target.dataset?.fontEditable
      ?? resolveInheritedFontDataset(target, 'fontEditable');
    if(editableFlag === '0' && !isFrameText){ return; }
    const isEditable = isFrameText
      || editableFlag === '1'
      || editableFlag === null
      || typeof editableFlag === 'undefined';
    if(!isEditable){ return; }
    const svg = evt.currentTarget;
    ensureDeferredTextRegistration(target, { svg });
    const scope = target.dataset?.fontScope
      || resolveInheritedFontDataset(target, 'fontScope')
      || frameGroup?.dataset?.fontScope
      || svgScopeMap.get(svg)
      || null;
    const key = target.dataset?.fontKey || null;
    const tabId = (frameGroup?.dataset?.fontTabId || null)
      || target.dataset?.fontTabId
      || resolveInheritedFontDataset(target, 'fontTabId')
      || svg?.dataset?.fontTabId
      || null;
    if(frameGroup){
      registerLegendFrameGroup(frameGroup, { scopeId: scope, tabId });
    }
    const mode = resolveInheritedFontDataset(target, 'fontScopeMode') || null;
    openPanelForTarget(target, { scopeId: scope, key, tabId, mode, triggerEvent: evt });
    // Ensure editable text/legend selection is handled by font controls only.
    try{ evt.stopPropagation(); }catch(e){}
  }

  function enableForSvg(svg, options){
    if(!svg){
      logDebug('enableForSvg skipped', { reason: 'no-svg' });
      return;
    }
    const scopeId = options?.scopeId || svg.dataset?.fontScope || svg.id || null;
    const tabToken = resolveStoreTabToken({ target: svg, tabId: options?.tabId || null });
    if(svg.dataset && tabToken){
      svg.dataset.fontTabId = tabToken;
    }
    svgScopeMap.set(svg, scopeId);
    // Re-adopt serialized legend ownership before handling input. Cached/reopened
    // SVG nodes may carry an old workspace tab id; the current owner supplied by
    // the component interaction binder is authoritative for this SVG instance.
    svg.querySelectorAll?.('[data-font-legend="1"], [data-legend-viewport-content="true"]').forEach(group => {
      registerLegendFrameGroup(group, { scopeId, tabId: tabToken || null });
    });
    if(svgRegistry.has(svg)){ return; }
    svg.addEventListener('click', handleSvgClick, true);
    svgRegistry.add(svg);
    logDebug('enableForSvg attached', {
      scopeId,
      tabToken: tabToken || null,
      hasDatasetScope: !!svg.dataset?.fontScope,
      nodeName: svg.nodeName
    });
  }

  function markText(node, options){
    if(!node){ return; }
    const scopeId = options?.scopeId || node.dataset?.fontScope || null;
    const role = options?.role || null;
    const key = options?.key || role || null;
    const collection = normalizeFontCollection(options?.collection, role);
    const tabToken = resolveStoreTabToken({ node, tabId: options?.tabId || null });
    const compactContext = options?.compactContext === true;
    const deferRegistration = options?.deferRegistration === true;
    const frameGroup = role === 'legend'
      ? (node.closest?.('[data-legend-viewport-content="true"]') || resolveLegendFrameGroupFromTarget(node))
      : resolveLegendFrameGroupFromTarget(node);
    if(node.dataset){
      node.dataset.fontEditable = '1';
      if(scopeId && !compactContext){ node.dataset.fontScope = scopeId; }
      if(tabToken && !compactContext){ node.dataset.fontTabId = tabToken; }
      if(role){ node.dataset.fontRole = role; }
      if(key){ node.dataset.fontKey = key; }
      if(collection){ node.dataset.fontCollection = collection; }
      if(collection && options?.collectionLabel){ node.dataset.fontCollectionLabel = String(options.collectionLabel); }
      if(deferRegistration){ deferredTextNodes.add(node); }
    }
    if(Shared.textBlock?.isTitleRole(role || node.dataset?.fontRole)){
      if(!node.dataset.titleTextAlign){
        node.dataset.titleTextAlign = Shared.textBlock.normalizeAlignment(node.getAttribute?.('text-anchor'));
      }
      if(!node.dataset.titleDefaultAlign){
        node.dataset.titleDefaultAlign = node.dataset.titleTextAlign;
      }
      const canonicalText = Shared.textBlock.normalizeText(
        typeof node.dataset?.titleBlockText === 'string' ? node.dataset.titleBlockText : node.textContent
      );
      if(canonicalText.includes('\n')){
        node.dataset.titleBlockText = canonicalText;
        if(!Array.from(node.children || []).some(child => child.matches?.('tspan[data-title-line="1"]'))){
          Shared.textBlock.renderLines(node, canonicalText, (row, line) => { row.textContent = line.text; });
        }
      }
    }
    const storeKey = buildStoreKey(scopeId, key, { node, tabId: tabToken });
    const graphStoreKey = buildStoreKey(scopeId, GRAPH_SCOPE_TOKEN, { node, tabId: tabToken });
    const collectionToken = fontCollectionStoreToken(collection);
    const collectionStoreKey = collectionToken
      ? buildStoreKey(scopeId, collectionToken, { node, tabId: tabToken })
      : null;
    if(deferRegistration){
      const selectionStyle = key && key !== GRAPH_SCOPE_TOKEN
        ? getStoredStyle(storeKey, { tabId: tabToken, reason: 'deferred-text-selection-style' })
        : null;
      const collectionStyle = collectionStoreKey
        ? getStoredStyle(collectionStoreKey, { tabId: tabToken, reason: 'deferred-text-collection-style' })
        : null;
      const graphStyle = graphStoreKey
        ? getStoredStyle(graphStoreKey, { tabId: tabToken, reason: 'deferred-text-graph-style' })
        : null;
      if([selectionStyle, collectionStyle, graphStyle].some(style => style && !isStyleEmpty(style))){
        registerNodeForKey(node, storeKey);
        if(collectionStoreKey){ registerNodeForKey(node, collectionStoreKey); }
        if(graphStoreKey !== storeKey){
          registerNodeForKey(node, graphStoreKey);
        }
        deferredTextNodes.delete(node);
        applyEffectiveStyleForNode(node, { storeKey, clearWhenEmpty: false });
      }
      if(frameGroup){ registerLegendFrameGroup(frameGroup, { scopeId, tabId: tabToken }); }
      return;
    }
    registerNodeForKey(node, storeKey);
    if(collectionStoreKey){ registerNodeForKey(node, collectionStoreKey); }
    if(graphStoreKey !== storeKey){
      registerNodeForKey(node, graphStoreKey);
    }
    applyEffectiveStyleForNode(node, { storeKey, clearWhenEmpty: false });
    if(frameGroup){ registerLegendFrameGroup(frameGroup, { scopeId, tabId: tabToken }); }
    logDebug('markText applied', { scopeId, tabToken: tabToken || null, role, key, text: node?.textContent });
  }

  function applySavedStyle(node){
    if(!node){ return; }
    const ownership = resolveNodeFontOwnership(node);
    const scopeId = ownership.scope;
    const key = node.dataset?.fontKey || null;
    const tabToken = resolveStoreTabToken({ node, tabId: ownership.tabId });
    const storeKey = buildStoreKey(scopeId, key, { node, tabId: tabToken });
    applyEffectiveStyleForNode(node, { storeKey, clearWhenEmpty: false });
  }

  function setTitleText(node, value){
    if(!node || !Shared.textBlock?.isTitleRole(node.dataset?.fontRole)) return false;
    const text = Shared.textBlock.normalizeText(value);
    const hasLineStructure = Array.from(node.children || []).some(child => child.matches?.('tspan[data-title-line="1"]'));
    if(node.dataset.titleBlockText === text
      && (text.includes('\n') ? hasLineStructure : (!hasLineStructure && node.textContent === text))){
      return true;
    }
    node.dataset.titleBlockText = text;
    const ownership = resolveNodeFontOwnership(node);
    const storeKey = buildStoreKey(ownership.scope, node.dataset?.fontKey || null, {
      node,
      tabId: resolveStoreTabToken({ node, tabId: ownership.tabId })
    });
    const applied = applyEffectiveStyleForNode(node, { storeKey, clearWhenEmpty: false });
    if(!applied){
      if(text.includes('\n')){
        Shared.textBlock.renderLines(node, text, (row, line) => { row.textContent = line.text; });
      }else{
        node.textContent = text;
        Shared.textBlock.clearRenderedLines(node);
      }
      Shared.textBlock.applyAlignment(node, node.dataset.titleTextAlign || 'center');
    }
    return true;
  }

  function isStoreKeyOwnedByTab(storeKey, tabToken){
    if(!storeKey || !tabToken){ return false; }
    return String(storeKey).includes(`::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}::`);
  }

  function disposeTab(tabLike, meta = {}){
    const tabToken = sanitizeTabToken(meta?.tabId || tabLike?.id || tabLike);
    if(!tabToken){ return false; }
    Array.from(nodeGroupStore.keys()).forEach(storeKey => {
      if(isStoreKeyOwnedByTab(storeKey, tabToken)){
        nodeGroupStore.delete(storeKey);
      }
    });
    Array.from(legendFrameGroupStore.keys()).forEach(storeKey => {
      if(isStoreKeyOwnedByTab(storeKey, tabToken)){
        legendFrameGroupStore.delete(storeKey);
      }
    });
    Array.from(toolbarHostMap.entries()).forEach(([key, host]) => {
      if(!host || host.isConnected === false){
        toolbarHostMap.delete(key);
      }
    });
    const activeTabToken = sanitizeTabToken(currentTarget?.dataset?.fontTabId || activeHost?.dataset?.workspaceTabId || panelEl?.dataset?.workspaceTabId || null);
    if(activeTabToken === tabToken){
      closePanel('dispose-tab');
    }
    logDebug('disposeTab complete', { tabToken });
    return true;
  }

  function deactivateTab(tabLike, meta = {}){
    const tabToken = sanitizeTabToken(meta?.tabId || tabLike?.id || tabLike);
    if(!tabToken){ return false; }
    const activeTabToken = sanitizeTabToken(
      currentTarget?.dataset?.fontTabId
      || activeHost?.dataset?.workspaceTabId
      || panelEl?.dataset?.workspaceTabId
      || null
    );
    if(activeTabToken !== tabToken){ return false; }
    closePanel(meta?.reason || 'owner-deactivation');
    logDebug('deactivateTab complete', { tabToken, reason: meta?.reason || 'owner-deactivation' });
    return true;
  }

  fontControls.disposeTab = disposeTab;
  fontControls.deactivateTab = deactivateTab;
  try{
    Shared.workspaceTabs?.registerSharedControlDisposer?.(FONT_CONTROLS_STATE_KEY, disposeTab);
  }catch(_err){}

  fontControls.ensurePanel = ensurePanel;
  fontControls.enableForSvg = enableForSvg;
  fontControls.markText = markText;
  fontControls.isTextRegistrationDeferred = node => !!node && deferredTextNodes.has(node);
  fontControls.openForElement = openPanelForTarget;
  fontControls.applySavedStyle = applySavedStyle;
  fontControls.resolveMeasureStyle = resolveMeasureStyle;
  fontControls.readLegendOccurrenceTypography = readLegendOccurrenceTypography;
  fontControls.commitLegendOccurrenceTypography = commitLegendOccurrenceTypography;
  fontControls.resolveInlineTextRuns = resolveInlineTextRuns;
  fontControls.resolveInlineRunFontSize = resolveInlineRunFontSize;
  fontControls.measureInlineLineBounds = measureInlineLineBounds;
  fontControls.setTitleText = setTitleText;
  fontControls.getCollectionStyleToken = fontCollectionStoreToken;
  fontControls.captureInlineState = captureInlineStateForNode;
  fontControls.exportScopeStyles = exportScopeStyles;
  fontControls.importScopeStyles = importScopeStyles;
  fontControls.setRoleVisibility = setRoleVisibility;
  fontControls.areRolesVisible = areRolesVisible;
  fontControls.close = closePanel;
  fontControls.hideComponentHosts = hideComponentHosts;
  fontControls.hideAllFormatControls = hideAllFormatControls;
  // also expose as Shared helpers for components to call
  try{ Shared.hideComponentHosts = hideComponentHosts; Shared.hideAllFormatControls = hideAllFormatControls; }catch(e){}

  ensurePanel();
})(typeof window !== 'undefined' ? window : globalThis);
