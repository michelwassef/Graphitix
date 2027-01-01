(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const workspaceToolbar = Shared.workspaceToolbar = Shared.workspaceToolbar || {};
  if(!Shared.linkedDatasets && typeof require === 'function'){
    require('./linkedDatasets.js');
  }
  const doc = global.document;
  const FALLBACK_TABLE_IMPORT_TOOLTIP = 'Import CSV, TSV, TXT, XLS, XLSX, ODS, PRISM, or PZFX files';

  function getTableImportTooltip(){
    return Shared.tableImport?.getImportTooltip?.('table') || FALLBACK_TABLE_IMPORT_TOOLTIP;
  }

  function ribbonStrokeIcon(d, fill = 'none'){
    return {
      viewBox: '0 0 24 24',
      elements: [{
        tag: 'path',
        attrs: {
          d,
          fill,
          'fill-opacity': '0.2',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }
      }]
    };
  }

  const ICON_PATHS = Object.freeze({
    help: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'circle',
          attrs: { cx: '12', cy: '12', r: '9', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }
        },
        {
          tag: 'path',
          attrs: {
            d: 'M9.8 9a2.25 2.25 0 1 1 3.82 1.61c-.86.83-1.62 1.2-1.62 2.64M12 16.8h.01',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-width': '2'
          }
        }
      ]
    },
    open: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'currentColor',
            d: 'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8z'
          }
        }
      ]
    },
    import: 'M5 4a2 2 0 0 0-2 2v3h2V6h14v4h2V6a2 2 0 0 0-2-2H5Zm7 4.75a.75.75 0 0 0-.75.75v4.19l-1.47-1.47-1.06 1.06 3 3a.75.75 0 0 0 1.06 0l3-3-1.06-1.06-1.47 1.47V9.5a.75.75 0 0 0-.75-.75ZM4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1h-2v1H6v-1H4Z',
    save: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'currentColor',
            d: 'M17 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V7zm2 16H5V5h11.17L19 7.83zm-7-7c-1.66 0-3 1.34-3 3s1.34 3 3 3s3-1.34 3-3s-1.34-3-3-3M6 6h9v4H6z'
          }
        }
      ]
    },
    saveAs: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'currentColor',
            d: 'M21 12.4V7l-4-4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7.4l2-2H5V5h11.17L19 7.83v6.57zM15 15c0 1.66-1.34 3-3 3s-3-1.34-3-3s1.34-3 3-3s3 1.34 3 3M6 6h9v4H6zm13.99 10.25l1.77 1.77L16.77 23H15v-1.77zm3.26.26l-.85.85l-1.77-1.77l.85-.85c.2-.2.51-.2.71 0l1.06 1.06c.2.2.2.52 0 .71'
          }
        }
      ]
    },
    example: {
      viewBox: '0 0 32 32',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2',
            d: 'M16 22V5'
          }
        },
        {
          tag: 'path',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2',
            d: 'M9 16l7 7l7-7'
          }
        },
        {
          tag: 'path',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2',
            d: 'M9 27h14'
          }
        }
      ]
    },
    undo: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'g',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2'
          },
          children: [
            { tag: 'path', attrs: { d: 'M9 14L4 9l5-5' } },
            {
              tag: 'path',
              attrs: {
                d: 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'
              }
            }
          ]
        }
      ]
    },
    redo: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'g',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2'
          },
          children: [
            { tag: 'path', attrs: { d: 'm15 14l5-5l-5-5' } },
            {
              tag: 'path',
              attrs: {
                d: 'M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13'
              }
            }
          ]
        }
      ]
    },
    graph: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2',
            d: 'M4 19V5M4 19h16M8 16v-5M12 16V8M16 16v-3'
          }
        }
      ]
    },
    statistics: {
      viewBox: '0 0 24 24',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'none',
            stroke: 'currentColor',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-width': '2',
            d: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5'
          }
        }
      ]
    },
    ribbonSymbol: ribbonStrokeIcon('M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM14 4h6v6h-6zM7 14l3.5 6h-7zM17 13.5l3.5 3.5-3.5 3.5-3.5-3.5z'),
    ribbonAxisMajor: ribbonStrokeIcon('M3 16h18M4 16V7m8 9V7m8 9V7'),
    ribbonAxisMinor: ribbonStrokeIcon('M3 16h18M4 16V7m4 9v-4m4 4v-4m4 4v-4m4 4V7'),
    ribbonSize: ribbonStrokeIcon('M4 13v7h7M13 4h7v7M4 20 20 4'),
    ribbonData: ribbonStrokeIcon('M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 9h18M3 14.5h18M10 9v11'),
    ribbonReplicates: ribbonStrokeIcon('M10 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM4 15V5a2 2 0 0 1 2-2h10'),
    ribbonReduce: ribbonStrokeIcon('M4 3v3l8 6 8-6V3M12 3v18m-4-4 4 4 4-4'),
    ribbonText: ribbonStrokeIcon('M4 8V5h16v3M12 5v14M8 19h8'),
    ribbonTitle: ribbonStrokeIcon('M4 4h16v5H4zM4 14h16M4 19h10'),
    ribbonSpacing: ribbonStrokeIcon('M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3'),
    ribbonSamples: ribbonStrokeIcon('M3 7h3m5 0h10M3 17h3m5 0h10M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM6 14.5h5v5H6z'),
    ribbonFrame: ribbonStrokeIcon('M3 5h18v14H3zM7 9h10M7 13h6'),
    ribbonScale: ribbonStrokeIcon('M3 12h18M4 6v12M20 6v12M8 12V9m4 3V7m4 5V9'),
    ribbonPalette: ribbonStrokeIcon('M12 3a9 9 0 1 0 0 18c2 0 2.6-1.6 1.6-3.1S13.4 15 15 15h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8ZM7 12h.3M9 8h.3M13 7h.3M17 10h.3'),
    ribbonLayers: ribbonStrokeIcon('M12 3 21 8l-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'),
    ribbonLine: ribbonStrokeIcon('M3 18 9 10l5 4 7-9'),
    ribbonOutline: ribbonStrokeIcon('M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 3v18M15 7v10M18 10v4'),
    ribbonCurve: ribbonStrokeIcon('M3 4v16h18M6 16C16 16 8 6 20 6'),
    ribbonOverlay: ribbonStrokeIcon('M7 15H4V4h11v3M9 9h11v11H9z'),
    ribbonLabel: ribbonStrokeIcon('M3 5a2 2 0 0 1 2-2h7l9 9-9 9-9-9zM8 8h.3'),
    ribbonControls: ribbonStrokeIcon('M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z'),
    ribbonUncertainty: ribbonStrokeIcon('M8 3h8M8 21h8M12 3v6m0 6v6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'),
    ribbonArea: ribbonStrokeIcon('M3 19 9 8l5 5 7-9v15z', 'currentColor'),
    ribbonSignificance: ribbonStrokeIcon('M3 18v-5h18v5M12 3v6M9 4.5l6 3m-6 0 6-3'),
    matchStyles: {
      viewBox: '0 0 32 32',
      elements: [
        {
          tag: 'path',
          attrs: {
            fill: 'currentColor',
            d: 'M27.87 4.423c.131.284.352.508.644.635l1.215.527a.453.453 0 0 1 0 .83l-1.205.527a1.22 1.22 0 0 0-.643.635l-.954 2.167c-.17.341-.683.341-.854 0l-.954-2.167a1.26 1.26 0 0 0-.643-.635l-1.205-.527a.453.453 0 0 1 0-.83l1.205-.527a1.22 1.22 0 0 0 .643-.635l.954-2.167c.17-.341.683-.341.854 0zm-11.887.742a.9.9 0 0 0 .458.438l.864.36c.26.117.26.457 0 .574l-.864.36a.85.85 0 0 0-.458.438l-.676 1.49c-.125.233-.49.233-.614 0l-.676-1.49a.9.9 0 0 0-.458-.438l-.864-.36a.309.309 0 0 1 0-.574l.864-.36a.85.85 0 0 0 .458-.438l.676-1.49c.125-.233.49-.233.614 0zM4 26l-1.662 1.627a1.146 1.146 0 0 0 0 1.625l.41.41c.44.452 1.17.452 1.61-.01L6 28.007l-.003-.003L20 14l1.674-1.667c.435-.445.435-1.24 0-1.675l-.33-.331C20.9 9.89 20 10 19.5 10.5zm21.95-9.702a.95.95 0 0 1-.46-.48l-.685-1.622c-.128-.261-.492-.261-.61 0l-.685 1.623a.95.95 0 0 1-.46.479l-.857.392c-.257.13-.257.5 0 .62l.856.392a.95.95 0 0 1 .46.48l.686 1.622c.128.261.492.261.61 0l.685-1.622a.95.95 0 0 1 .46-.48l.857-.392c.257-.13.257-.5 0-.62zM12 14a1 1 0 1 0 0-2a1 1 0 0 0 0 2m18-1a1 1 0 1 1-2 0a1 1 0 0 1 2 0M19 4a1 1 0 1 0 0-2a1 1 0 0 0 0 2m1 17a1 1 0 1 1-2 0a1 1 0 0 1 2 0'
          }
        }
      ]
    },
    transform: ribbonStrokeIcon('M3 20c3 1 4-.8 4.5-4l1.8-9C10 3.7 11.5 3 14 4M5 9h7m1 2 7 8m0-8-7 8')
  });

  const DEFAULT_HINT = 'Select any element of the graph to configure.';
  const WORKSPACE_TOOLBAR_DEFAULT_SCOPE = '__global__';
  const NS = 'http://www.w3.org/2000/svg';
  // Application-wide toolbar definitions. These are immutable configuration records, not tab state.
  const toolbarConfigs = new Map();
  const WORKSPACE_TOOLBAR_STATE_KEY = 'workspaceToolbar';
  const UNDO_BUTTON_SELECTOR = 'button[data-undo-command="undo"]';
  const REDO_BUTTON_SELECTOR = 'button[data-undo-command="redo"]';
  const MENU_WRAPPER_SELECTOR = '.workspace-toolbar__menu';
  const MENU_TRIGGER_SELECTOR = '.workspace-toolbar__button[data-menu-id]';
  const MENU_OPEN_CLASS = 'workspace-toolbar__menu--open';
  const TRANSFORM_SECTION_SELECTOR = '.workspace-toolbar__section[data-transform-section="1"]';
  const TRANSFORM_MODE_TOGGLE_SELECTOR = 'input[data-transform-multi-toggle="1"]';
  const TRANSFORM_OPTION_SELECTOR = '.workspace-toolbar__button[data-transform-option]';
  const TRANSFORM_APPLY_SELECTOR = '.workspace-toolbar__button[data-transform-apply="1"]';
  const TRANSFORM_CLEAR_SELECTOR = '.workspace-toolbar__button[data-transform-clear="1"]';
  const TRANSFORM_CUSTOM_TRIGGER_SELECTOR = `${TRANSFORM_OPTION_SELECTOR}[data-transform-option="custom"]`;
  const TRANSFORM_CUSTOM_DROPDOWN_SELECTOR = '.workspace-toolbar__transform-custom-dropdown[data-transform-custom-dropdown="1"]';
  const TRANSFORM_CUSTOM_INPUT_SELECTOR = 'input[data-transform-custom-input="1"]';
  const TRANSFORM_CUSTOM_APPLY_SELECTOR = '.workspace-toolbar__button[data-transform-custom-apply="1"]';
  const TRANSFORM_CUSTOM_CLOSE_SELECTOR = '.workspace-toolbar__button[data-transform-custom-close="1"]';
  // One catalog supplies the toolbar presentation and the ordinary execution
  // recipe. A component supplies its input layout, not its own preset list.
  const TRANSFORM_OPTIONS = Object.freeze({
    cpm: { suffix: 'Cpm', label: 'CPM', tooltip: 'Create a CPM-normalized data tab',
      spec: { type: 'cpm', orientation: 'column' } },
    log2p1: { suffix: 'Log2p1', label: 'Log2+1', tooltip: 'Create a log2(x+1) transformed data tab',
      spec: { type: 'log', base: 2, pseudoCount: 1 }, title: 'log2(x+1)' },
    log10: { suffix: 'Log10', label: 'Log10', tooltip: 'Apply log10(x); zero and negative values become missing',
      spec: { type: 'log', base: 10, pseudoCount: 0, invalidNumeric: 'missing' }, title: 'log10(x)' },
    centerRowsMean: { suffix: 'CenterRowsMean', label: 'Center rows (mean)', tooltip: 'Center rows by subtracting row mean',
      spec: { type: 'centerRows', method: 'mean' } },
    centerRowsMedian: { suffix: 'CenterRowsMedian', label: 'Center rows (median)', tooltip: 'Center rows by subtracting row median',
      spec: { type: 'centerRows', method: 'median' } },
    centerColsMean: { suffix: 'CenterColsMean', label: 'Center cols (mean)', tooltip: 'Center columns by subtracting column mean',
      spec: { type: 'centerColumns', method: 'mean' } },
    centerColsMedian: { suffix: 'CenterColsMedian', label: 'Center cols (median)', tooltip: 'Center columns by subtracting column median',
      spec: { type: 'centerColumns', method: 'median' } },
    normalizeRows: { suffix: 'NormalizeRows', label: 'Normalize rows (z)', tooltip: 'Normalize rows to z-score',
      spec: { type: 'normalizeRows' } },
    normalizeCols: { suffix: 'NormalizeCols', label: 'Normalize cols (z)', tooltip: 'Normalize columns to z-score',
      spec: { type: 'normalizeColumns' } },
    custom: { suffix: 'Custom', label: 'Custom', tooltip: 'Create a transformed data tab from a custom expression' }
  });

  function resolveTransformOption(optionKey, customExpression){
    const key = String(optionKey || '').trim();
    if(!Object.hasOwn(TRANSFORM_OPTIONS, key)) return null;
    if(key === 'custom'){
      const expression = String(customExpression || '').trim();
      if(!expression) return null;
      return {
        spec: { type: 'custom', expression },
        title: `Custom: ${expression.slice(0, 24)}${expression.length > 24 ? '...' : ''}`
      };
    }
    const option = TRANSFORM_OPTIONS[key];
    return { spec: { ...option.spec }, title: option.title || option.label };
  }

  let undoSubscriptionCleanup = null;
  let menuHandlersBound = false;
  let transformHandlersBound = false;
  let replicateHandlersBound = false;
  let sectionTabHandlersBound = false;
  let generalFallbackHandlersBound = false;
  let numericWheelHandlersBound = false;
  let activeNumericWheelGesture = null;
  let activeTabOwnedNumericDragFinish = null;
  const numericInputMirrorTargets = new WeakMap();
  const contextObservers = new WeakMap();
  const TOOLBAR_HOST_VARIANT_PREFIX = 'font-toolbar-host--';
  const TOOLBAR_NUMERIC_WHEEL_INPUT_SELECTOR = 'input[type="number"], input[inputmode="decimal"], input[inputmode="numeric"]';
  const TOOLBAR_NUMERIC_WHEEL_COMMIT_DELAY_MS = 120;
  const TOOLBAR_NUMERIC_WHEEL_END_EVENT = 'workspaceToolbar:numericWheelEnd';
  const TOOLBAR_NUMERIC_WHEEL_SURFACE_SELECTOR = [
    '.workspace-toolbar',
    '.font-toolbar-host',
    '.workspace-toolbar__panel',
    '.workspace-toolbar__menu-list',
    '.workspace-toolbar__transform-custom-dropdown',
    '.shared-color-picker',
    '.resizer-control-tray',
    '.resizer-options',
    '.resizer-options-menu',
    '[data-toolbar-numeric-wheel-surface="1"]'
  ].join(', ');
  const GENERAL_FALLBACK_IGNORE_SELECTOR = [
    '.workspace-toolbar',
    '.font-toolbar-host',
    '.workspace-toolbar__panel',
    '.workspace-toolbar__transform-custom-dropdown',
    '.workspace-toolbar__menu-list',
    '.ag-root-wrapper',
    '.ag-theme-balham',
    '.ag-theme-alpine',
    '.shared-color-picker',
    '.scatter-point-context-menu',
    '.axis-controls-panel',
    '.grid-controls-panel',
    '.additional-line-controls-panel',
    '.significance-controls-panel',
    '.resizer-control-tray',
    '.resizer-options',
    '.resizer-options-menu',
    '[data-grid-control="1"]',
    '[data-axis-control="1"]',
    '[data-additional-line-control="1"]',
    '[data-significance-control="1"]',
    '[data-dendrogram-control="1"]',
    '[data-point-controls="1"]',
    '[data-font-editable="1"]',
    '[data-font-key]',
    '.inline-edit-overlay',
    'input',
    'select',
    'textarea',
    'button',
    'summary',
    'a[href]',
    '[contenteditable="true"]'
  ].join(', ');

  function logDebug(message, payload){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug('Debug: workspaceToolbar ' + message, payload || {});
    }
  }

  function decimalPlaces(value){
    const text = String(value == null ? '' : value).trim().toLowerCase();
    if(!text){ return 0; }
    const match = text.match(/^[-+]?(?:\d+)(?:\.(\d*))?(?:e([-+]?\d+))?$/);
    if(!match){ return 0; }
    const fractionDigits = (match[1] || '').length;
    const exponent = Number(match[2] || 0);
    return Math.max(0, fractionDigits - exponent);
  }

  function formatNumericValue(value, step, options = {}){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return '';
    }
    const requestedMaxPrecision = Number(options.maxPrecision);
    const maxPrecision = Number.isFinite(requestedMaxPrecision)
      ? Math.max(0, Math.min(12, Math.floor(requestedMaxPrecision)))
      : 6;
    const stepPrecision = step === 'any' ? decimalPlaces(value) : decimalPlaces(step);
    const valuePrecision = decimalPlaces(value);
    const precision = Math.min(maxPrecision, Math.max(stepPrecision, Math.min(valuePrecision, maxPrecision)));
    return precision > 0
      ? String(Number(numeric.toFixed(precision)))
      : String(Math.round(numeric));
  }

  function formatPxDisplayValue(value, step){
    return formatNumericValue(value, step, { maxPrecision: step === 'any' ? 6 : 2 });
  }

  function fallbackNumericWheelStep(input){
    const explicit = Number(input?.dataset?.wheelStep);
    if(Number.isFinite(explicit) && explicit > 0){
      return explicit;
    }
    const declaredStep = Number(input?.step);
    if(Number.isFinite(declaredStep) && declaredStep > 0){
      return declaredStep;
    }
    const currentText = String(input?.value || '').trim();
    if(currentText){
      const places = decimalPlaces(currentText);
      return places > 0 ? Math.pow(10, -places) : 1;
    }
    const min = Number(input?.min);
    if(Number.isFinite(min) && min !== 0){
      const places = decimalPlaces(input.min);
      return places > 0 ? Math.pow(10, -places) : 1;
    }
    return 1;
  }

  function setNumericInputFallbackValue(input, direction){
    const current = input.dataset.figureDimension
      ? Shared.chartStyle.dimensionField.stepBase(input) ?? NaN : Number(input.value);
    const min = input.min === '' ? null : Number(input.min);
    const max = input.max === '' ? null : Number(input.max);
    const step = fallbackNumericWheelStep(input);
    if(input.dataset.figureDimension&&!Number.isFinite(current)) return;
    let next;
    if(Number.isFinite(current)){
      next = current + (direction * step);
    }else if(direction > 0 && Number.isFinite(min)){
      next = min;
    }else if(direction < 0 && Number.isFinite(max)){
      next = max;
    }else{
      next = direction * step;
    }
    if(Number.isFinite(min)){
      next = Math.max(min, next);
    }
    if(Number.isFinite(max)){
      next = Math.min(max, next);
    }
    const precision = Math.min(12, Math.max(decimalPlaces(Number.isFinite(current)?String(current):input.value), decimalPlaces(step)));
    input.value = precision > 0 ? String(Number(next.toFixed(precision))) : String(next);
  }

  function stepToolbarNumericInputValue(input, direction){
    if(!input || !direction){ return false; }
    const previousValue = input.value;
    if(input.dataset.figureDimension){
      setNumericInputFallbackValue(input,direction);
      if(!input.value || !Shared.chartStyle.dimensionField.read(input).valid) input.value=previousValue;
      return input.value!==previousValue;
    }
    try{
      if(input.step === 'any'){
        setNumericInputFallbackValue(input, direction);
      }else if(direction > 0){
        input.stepUp();
      }else{
        input.stepDown();
      }
    }catch(_err){
      setNumericInputFallbackValue(input, direction);
    }
    return input.value !== previousValue;
  }

  function resolveNumericWheelOwnerTabId(input){
    const pickerRoot = input?.closest?.('.shared-color-picker') || null;
    if(pickerRoot && typeof Shared.getColorPickerAnchor === 'function'){
      const pickerAnchor = Shared.getColorPickerAnchor();
      if(pickerAnchor && pickerAnchor !== input && !pickerRoot.contains?.(pickerAnchor)){
        const pickerOwnerTabId = resolveNumericWheelOwnerTabId(pickerAnchor);
        if(pickerOwnerTabId){
          return pickerOwnerTabId;
        }
      }
    }
    let cursor = input || null;
    while(cursor && cursor !== doc){
      const dataset = cursor.dataset || null;
      const candidate = String(
        dataset?.workspaceTabId
        || dataset?.tabId
        || dataset?.fontTabId
        || dataset?.axisTabId
        || dataset?.gridTabId
        || ''
      ).trim();
      if(candidate){
        return candidate;
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    try{
      return String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
    }catch(_err){
      return null;
    }
  }

  function numericWheelOwnerStillCurrent(gesture){
    if(!gesture){ return false; }
    if(gesture.input?.isConnected === false){
      return false;
    }
    const ownerTabId = gesture.ownerTabId || null;
    if(!ownerTabId){
      return false;
    }
    try{
      const activeTabId = String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
      return !!activeTabId && activeTabId === ownerTabId;
    }catch(_err){
      return false;
    }
  }

  function cancelNumericWheelFrame(gesture){
    if(!gesture || gesture.frameHandle == null){ return; }
    try{
      if(typeof global.cancelAnimationFrame === 'function'){
        global.cancelAnimationFrame(gesture.frameHandle);
      }else{
        global.clearTimeout?.(gesture.frameHandle);
      }
    }catch(_err){}
    gesture.frameHandle = null;
  }

  function cancelNumericWheelCommitTimer(gesture){
    if(!gesture || gesture.commitTimer == null){ return; }
    try{ global.clearTimeout?.(gesture.commitTimer); }catch(_err){}
    gesture.commitTimer = null;
  }

  function dispatchNumericWheelEvent(input, type){
    if(!input){ return false; }
    const EventCtor = input.ownerDocument?.defaultView?.Event || global.Event;
    if(typeof EventCtor !== 'function'){ return false; }
    input.dispatchEvent(new EventCtor(type, { bubbles: true }));
    return true;
  }

  function dispatchNumericWheelEnd(gesture, detail = {}){
    const input = gesture?.input;
    if(!input){ return false; }
    const CustomEventCtor = input.ownerDocument?.defaultView?.CustomEvent || global.CustomEvent;
    if(typeof CustomEventCtor !== 'function'){ return false; }
    input.dispatchEvent(new CustomEventCtor(TOOLBAR_NUMERIC_WHEEL_END_EVENT, {
      bubbles: false,
      detail: {
        committed: detail.committed === true,
        changed: gesture.changed === true,
        ownerTabId: gesture.ownerTabId || null,
        reason: detail.reason || 'finished'
      }
    }));
    return true;
  }

  function flushNumericWheelInput(gesture, options = {}){
    if(!gesture || activeNumericWheelGesture !== gesture || !gesture.pendingInput){
      return false;
    }
    cancelNumericWheelFrame(gesture);
    gesture.pendingInput = false;
    const ownerCurrent = numericWheelOwnerStillCurrent(gesture);
    let dispatched = false;
    if(ownerCurrent){
      gesture.phase = 'live';
      dispatched = dispatchNumericWheelEvent(gesture.input, 'input');
      if(dispatched){
        gesture.inputDispatched = true;
      }
    }
    // Input handlers are allowed to close/rebind a toolbar. Never resurrect a
    // gesture that was synchronously finished while its live event was running.
    if(activeNumericWheelGesture !== gesture){
      return dispatched;
    }
    gesture.phase = 'active';
    // The idle window starts only after the live projection has completed.
    // Starting it from the raw wheel event lets an expensive redraw consume the
    // whole debounce interval and can launch commit/refinement work mid-burst.
    if(options.armCommit !== false){
      scheduleNumericWheelCommit(gesture);
    }
    return dispatched;
  }

  function scheduleNumericWheelInput(gesture){
    if(!gesture || activeNumericWheelGesture !== gesture || gesture.frameHandle != null){
      return;
    }
    const callback = () => {
      gesture.frameHandle = null;
      flushNumericWheelInput(gesture);
    };
    if(typeof global.requestAnimationFrame === 'function'){
      gesture.frameHandle = global.requestAnimationFrame(callback);
    }else{
      gesture.frameHandle = global.setTimeout?.(callback, 0);
    }
  }

  function finishNumericWheelGesture(options = {}){
    const gesture = activeNumericWheelGesture;
    if(!gesture){ return false; }
    if(options.ownerTabId && String(gesture.ownerTabId || '') !== String(options.ownerTabId)) return false;
    cancelNumericWheelCommitTimer(gesture);
    flushNumericWheelInput(gesture, { armCommit: false });
    if(activeNumericWheelGesture !== gesture){
      return false;
    }
    const shouldCommit = options.commit !== false && gesture.changed === true;
    const ownerCurrent = numericWheelOwnerStillCurrent(gesture);
    let committed = false;
    if(shouldCommit && ownerCurrent){
      gesture.phase = 'commit';
      committed = dispatchNumericWheelEvent(gesture.input, 'change');
    }else if(shouldCommit && !ownerCurrent){
      logDebug('numeric wheel commit dropped for stale owner', {
        ownerTabId: gesture.ownerTabId || null,
        currentTabId: resolveNumericWheelOwnerTabId(gesture.input),
        reason: options.reason || 'stale-owner'
      });
    }
    gesture.phase = 'finished';
    cancelNumericWheelFrame(gesture);
    dispatchNumericWheelEnd(gesture, {
      committed,
      reason: options.reason || (shouldCommit ? 'commit' : 'cancel')
    });
    if(activeNumericWheelGesture === gesture){
      activeNumericWheelGesture = null;
      Shared.notifyOwnerInteractionSettled?.(gesture.ownerTabId);
    }
    return committed;
  }

  function scheduleNumericWheelCommit(gesture){
    if(!gesture || activeNumericWheelGesture !== gesture){ return; }
    cancelNumericWheelCommitTimer(gesture);
    gesture.commitTimer = global.setTimeout?.(() => {
      if(activeNumericWheelGesture !== gesture){ return; }
      finishNumericWheelGesture({ reason: 'idle' });
    }, TOOLBAR_NUMERIC_WHEEL_COMMIT_DELAY_MS);
  }

  function ensureNumericWheelGesture(input, ownerTabId){
    if(activeNumericWheelGesture?.input === input
      && activeNumericWheelGesture.ownerTabId === ownerTabId){
      return activeNumericWheelGesture;
    }
    if(activeNumericWheelGesture){
      finishNumericWheelGesture({
        commit: activeNumericWheelGesture.input !== input,
        reason: activeNumericWheelGesture.input === input ? 'stale-owner' : 'control-switch'
      });
    }
    activeNumericWheelGesture = {
      input,
      ownerTabId,
      phase: 'active',
      changed: false,
      pendingInput: false,
      inputDispatched: false,
      frameHandle: null,
      commitTimer: null
    };
    return activeNumericWheelGesture;
  }

  function isNumericWheelEventEligible(event, input){
    return !!(
      event
      && input
      && !input.disabled
      && !input.readOnly
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && !event.shiftKey
      && Number(event.deltaY) !== 0
    );
  }

  function handleNumericWheelEvent(event, input){
    if(!isNumericWheelEventEligible(event, input)){ return false; }
    const ownerTabId = resolveNumericWheelOwnerTabId(input);
    if(!ownerTabId || !numericWheelOwnerStillCurrent({ input, ownerTabId })){ return false; }
    event.preventDefault?.();
    advanceNumericGesture(input,ownerTabId,event.deltaY<0?1:-1);
    return true;
  }

  function advanceNumericGesture(input,ownerTabId,direction,immediate=false){
    const gesture = ensureNumericWheelGesture(input, ownerTabId);
    // Any new wheel activity invalidates the previous idle deadline. A changed
    // value arms the next deadline only after its RAF-coalesced live projection
    // has finished, so redraw cost cannot split one physical wheel burst.
    cancelNumericWheelCommitTimer(gesture);
    const changed = stepToolbarNumericInputValue(input,direction);
    if(changed){
      gesture.changed = true;
      gesture.pendingInput = true;
      if(!immediate) scheduleNumericWheelInput(gesture);
    }
    if(immediate){
      finishNumericWheelGesture({reason:'keyboard-step'});
    }else if(!changed && !gesture.pendingInput && gesture.frameHandle == null){
      // Reaching min/max still belongs to the current gesture. No live frame is
      // needed, but the gesture must eventually terminate after wheel idle.
      scheduleNumericWheelCommit(gesture);
    }
  }

  function bindNumericWheelProxy(surface, input){
    if(!surface || !input || typeof surface.addEventListener !== 'function'){
      return () => {};
    }
    const onWheel = event => {
      handleNumericWheelEvent(event, input);
    };
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      surface.removeEventListener('wheel', onWheel, { passive: false });
    };
  }

  function bindTabOwnedNumericDrag(surface, input, options = {}){
    const resolveOwner = typeof options.resolveOwner === 'function'
      ? options.resolveOwner
      : () => null;
    const calculateValue = typeof options.calculateValue === 'function'
      ? options.calculateValue
      : null;
    if(!surface || !input || typeof surface.addEventListener !== 'function' || !calculateValue){
      return () => false;
    }
    let gesture = null;

    const readOwner = () => {
      const owner = resolveOwner();
      const tabId = String(owner?.tabId || '').trim();
      return tabId && owner?.token ? { tabId, token: owner.token } : null;
    };
    const ownerIsCurrent = current => {
      if(!current || input.isConnected === false){ return false; }
      const owner = readOwner();
      const activeTabId = String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
      return owner?.tabId === current.ownerTabId
        && owner.token === current.ownerToken
        && activeTabId === current.ownerTabId;
    };
    const detachPointerListeners = () => {
      global.removeEventListener('mousemove', onMove);
      global.removeEventListener('mouseup', onUp);
    };
    const finish = (finishOptions = {}) => {
      const current = gesture;
      if(!current){ return false; }
      const requestedOwner = String(finishOptions.ownerTabId || '').trim();
      if(requestedOwner && requestedOwner !== current.ownerTabId){ return false; }
      const mayCommit = finishOptions.commit !== false && ownerIsCurrent(current);
      gesture = null;
      detachPointerListeners();
      const committed = mayCommit && current.changed
        ? dispatchNumericWheelEvent(input, 'change')
        : false;
      dispatchNumericWheelEnd({ input, ownerTabId: current.ownerTabId, changed: current.changed }, {
        committed,
        reason: finishOptions.reason || (committed ? 'pointer-up' : 'cancelled')
      });
      if(activeTabOwnedNumericDragFinish === finish){
        activeTabOwnedNumericDragFinish = null;
        Shared.notifyOwnerInteractionSettled?.(current.ownerTabId);
      }
      return committed;
    };
    const onMove = event => {
      const current = gesture;
      if(!current){ return; }
      if(!ownerIsCurrent(current)){
        finish({ commit: false, reason: 'stale-owner' });
        return;
      }
      if(!calculateValue){ return; }
      const nextValue = Number(calculateValue({
        input,
        startValue: current.startValue,
        deltaX: Number(event.clientX) - current.startX,
        step: fallbackNumericWheelStep(input)
      }));
      if(!Number.isFinite(nextValue)){ return; }
      const nextText = String(nextValue);
      if(input.value === nextText){ return; }
      input.value = nextText;
      current.changed = true;
      dispatchNumericWheelEvent(input, 'input');
      if(gesture === current && !ownerIsCurrent(current)){
        finish({ commit: false, reason: 'stale-owner' });
      }
    };
    const onUp = () => finish({ commit: true, reason: 'pointer-up' });
    const onDown = event => {
      if(!event?.altKey || event.button !== 0){ return; }
      const owner = readOwner();
      const activeTabId = String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
      if(!owner || owner.tabId !== activeTabId || input.isConnected === false){ return; }
      activeTabOwnedNumericDragFinish?.({ commit: true, reason: 'replaced' });
      event.preventDefault?.();
      gesture = {
        ownerTabId: owner.tabId,
        ownerToken: owner.token,
        startX: Number(event.clientX) || 0,
        startValue: input.dataset.figureDimension
          ? Shared.chartStyle.dimensionField.stepBase(input) : Number(input.value) || 0,
        changed: false
      };
      if(gesture.startValue==null){gesture=null;return;}
      options.onStart?.(event, owner);
      activeTabOwnedNumericDragFinish = finish;
      global.addEventListener('mousemove', onMove);
      global.addEventListener('mouseup', onUp);
    };
    surface.addEventListener('mousedown', onDown);
    return finish;
  }

  function bindNumericWheelEnd(input, callback){
    if(!input || typeof input.addEventListener !== 'function' || typeof callback !== 'function'){
      return () => {};
    }
    const handler = event => callback(event?.detail || {});
    input.addEventListener(TOOLBAR_NUMERIC_WHEEL_END_EVENT, handler);
    return () => input.removeEventListener(TOOLBAR_NUMERIC_WHEEL_END_EVENT, handler);
  }

  function bindNumericInputMirror(mirrorInput, canonicalInput){
    if(
      !mirrorInput
      || !canonicalInput
      || typeof mirrorInput.addEventListener !== 'function'
      || typeof canonicalInput.dispatchEvent !== 'function'
    ){
      return () => {};
    }
    numericInputMirrorTargets.set(mirrorInput, canonicalInput);
    // An explicitly history-owned canonical control must not acquire a second DOM edit through its mirror.
    if(canonicalInput.hasAttribute('data-undo-ignore')){
      mirrorInput.setAttribute('data-undo-ignore', '1');
    }
    const syncConstraints = () => {
      ['min', 'max', 'step'].forEach(attribute => {
        if(canonicalInput.hasAttribute?.(attribute)){
          mirrorInput.setAttribute(attribute, canonicalInput.getAttribute(attribute));
        }
      });
      const wheelStep = canonicalInput.dataset?.wheelStep;
      if(wheelStep){
        mirrorInput.dataset.wheelStep = wheelStep;
      }
      mirrorInput.title = canonicalInput.title || '';
      if(mirrorInput.dataset.figureDimension){
        const draft=mirrorInput.value;
        Shared.chartStyle.dimensionField.mirror(mirrorInput,canonicalInput);
        mirrorInput.value=draft;
      }
    };
    let admittedPreview = false;
    const forwardValue = type => {
      if(mirrorInput.dataset.figureDimension && !Shared.chartStyle.dimensionField.read(mirrorInput).valid){
        if(type==='change'){
          // Finish an admitted preview, if any, rather than forwarding an
          // invalid draft as zero or a new automatic preference.
          mirrorInput.value=canonicalInput.value;
          if(admittedPreview) dispatchNumericWheelEvent(canonicalInput,'change');
          admittedPreview=false;
          syncConstraints();
        }
        return;
      }
      canonicalInput.value = mirrorInput.value;
      dispatchNumericWheelEvent(canonicalInput, type);
      admittedPreview=type==='input';
      if (type === 'change' && mirrorInput.value !== canonicalInput.value) {
        mirrorInput.value = canonicalInput.value;
      }
      syncConstraints();
      const invalid = canonicalInput.getAttribute('aria-invalid') === 'true';
      mirrorInput.setCustomValidity(invalid ? (canonicalInput.validationMessage || canonicalInput.title || '') : '');
      if (invalid) {
        mirrorInput.setAttribute('aria-invalid', 'true');
      } else {
        mirrorInput.removeAttribute('aria-invalid');
      }
    };
    syncConstraints();
    const onInput = () => forwardValue('input');
    const onChange = () => forwardValue('change');
    const onWheelEnd = event => {
      const CustomEventCtor = canonicalInput.ownerDocument?.defaultView?.CustomEvent || global.CustomEvent;
      if(typeof CustomEventCtor !== 'function'){ return; }
      canonicalInput.dispatchEvent(new CustomEventCtor(TOOLBAR_NUMERIC_WHEEL_END_EVENT, {
        bubbles: false,
        detail: { ...(event?.detail || {}) }
      }));
    };
    mirrorInput.addEventListener('input', onInput);
    mirrorInput.addEventListener('change', onChange);
    mirrorInput.addEventListener(TOOLBAR_NUMERIC_WHEEL_END_EVENT, onWheelEnd);
    return () => {
      mirrorInput.removeEventListener('input', onInput);
      mirrorInput.removeEventListener('change', onChange);
      mirrorInput.removeEventListener(TOOLBAR_NUMERIC_WHEEL_END_EVENT, onWheelEnd);
      if(numericInputMirrorTargets.get(mirrorInput) === canonicalInput){
        numericInputMirrorTargets.delete(mirrorInput);
      }
    };
  }

  function getNumericWheelPhase(input){
    const gesture = activeNumericWheelGesture;
    if(!gesture || !input){ return null; }
    if(gesture.input === input){
      return gesture.phase;
    }
    return numericInputMirrorTargets.get(gesture.input) === input
      ? gesture.phase
      : null;
  }

  function numericWheelGestureBelongsToHost(gesture, host){
    if(!gesture || !host){ return false; }
    if(host.contains?.(gesture.input)){
      return true;
    }
    if(gesture.input?.closest?.('.shared-color-picker') && typeof Shared.getColorPickerAnchor === 'function'){
      const pickerAnchor = Shared.getColorPickerAnchor();
      return !!(pickerAnchor && host.contains?.(pickerAnchor));
    }
    return false;
  }

  function ensureNumericWheelHandlers(){
    if(numericWheelHandlersBound || !doc){ return; }
    doc.addEventListener('wheel', event => {
      const target = event.target;
      if(!target || target.nodeType !== 1 || !target.matches?.(TOOLBAR_NUMERIC_WHEEL_INPUT_SELECTOR)){ return; }
      if(!target.closest?.(TOOLBAR_NUMERIC_WHEEL_SURFACE_SELECTOR)
        && !(target.dataset.figureDimension && doc.activeElement===target)){ return; }
      handleNumericWheelEvent(event, target);
    }, { passive: false });
    // A wheel burst is one edit transaction. Commit before any pointer/keyboard
    // interaction can rebind a shared toolbar to another target or tab.
    doc.addEventListener('pointerdown', () => {
      if(activeNumericWheelGesture){
        finishNumericWheelGesture({ reason: 'pointerdown' });
      }
    }, true);
    doc.addEventListener('beforeinput', event => {
      if(activeNumericWheelGesture?.input === event.target){
        finishNumericWheelGesture({ reason: 'beforeinput' });
      }
    }, true);
    doc.addEventListener('keydown', event => {
      if(activeNumericWheelGesture?.input === event.target){
        const cancel = event.key === 'Escape' && event.target.dataset.preparedNumericDraft === '1';
        finishNumericWheelGesture({ reason: 'keydown', commit: !cancel });
      }
      const input=event.target;
      if(!input?.matches?.('input[data-figure-dimension]')
        || !['ArrowUp','ArrowDown'].includes(event.key)
        || input.disabled || input.readOnly || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      // The browser starts a blank number input at its minimum, not at the
      // owner-published effective dimension. Use the same transaction as wheel.
      event.preventDefault();
      const ownerTabId=resolveNumericWheelOwnerTabId(input);
      if(!numericWheelOwnerStillCurrent({input,ownerTabId})) return;
      advanceNumericGesture(input,ownerTabId,event.key==='ArrowUp'?1:-1,true);
    }, true);
    doc.addEventListener('visibilitychange', () => {
      if(doc.hidden && activeNumericWheelGesture){
        finishNumericWheelGesture({ reason: 'visibility-hidden' });
      }
    });
    if(typeof global.addEventListener === 'function'){
      global.addEventListener('blur', () => {
        if(activeNumericWheelGesture){
          finishNumericWheelGesture({ reason: 'window-blur' });
        }
      });
    }
    numericWheelHandlersBound = true;
  }

  function getOverflowApi(){
    if(!Shared.toolbarOverflow && typeof require === 'function'){
      try{
        require('./toolbarOverflow.js');
      }catch(_err){}
    }
    return Shared.toolbarOverflow || null;
  }

  // A tray stays under its panel so delegated edits still resolve the live owner.
  // Only presentation is transient. Providers retain their own hidden/disabled flags.
  const ribbonLayouts = new WeakMap();
  const pendingRibbonBlur = new WeakSet();
  const trayIds = new WeakMap();
  let nextTrayId = 0;
  let openTray = null;

  const RIBBON_ICON_BY_LABEL = Object.freeze({
    'minor ticks': 'ribbonAxisMinor',
    'major ticks': 'ribbonAxisMajor',
    'size & style': 'ribbonSize',
    transform: 'transform',
    input: 'ribbonData',
    replicates: 'ribbonReplicates',
    'x values': 'ribbonScale',
    line: 'ribbonLine',
    curve: 'ribbonCurve',
    'distribution fit': 'ribbonCurve',
    'grouped reduction': 'ribbonReduce',
    'linked reduction recipe': 'ribbonReduce',
    'title position': 'ribbonTitle',
    'text style': 'ribbonText',
    text: 'ribbonText',
    spacing: 'ribbonSpacing',
    samples: 'ribbonSamples',
    frame: 'ribbonFrame',
    'scale & range': 'ribbonScale',
    palette: 'ribbonPalette',
    'uncertainty style': 'ribbonUncertainty',
    'area fill': 'ribbonArea',
    'outline & opacity': 'ribbonOutline',
    'curve range': 'ribbonCurve',
    overlay: 'ribbonOverlay',
    'label format': 'ribbonLabel',
    layers: 'ribbonLayers'
  });

  function getRibbonIconKey(label, panel){
    const mapped = RIBBON_ICON_BY_LABEL[String(label).trim().toLowerCase()];
    if(mapped) return mapped;
    if(panel.matches('.workspace-toolbar__panel--symbol')) return 'ribbonSymbol';
    if(panel.matches('.workspace-toolbar__panel--additional-line')) return 'ribbonSamples';
    if(panel.matches('.significance-controls-panel')) return 'ribbonSignificance';
    return 'ribbonControls';
  }

  function closeRibbonTray(returnFocus = false){
    if(!openTray) return;
    const { button, tray, events } = openTray;
    openTray = null;
    events.abort();
    if(tray.querySelector('[data-transform-custom-dropdown][data-open="1"]')){
      setTransformCustomDropdownOpen(getTransformSection(tray), false);
    }
    getOverflowApi().clearPopup(tray);
    tray.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if(returnFocus && button.isConnected) button.focus();
    refreshToolbarOverflow(button);
  }

  function showRibbonTray(button, tray, focus = true){
    const same = openTray?.button === button;
    closeRibbonTray();
    if(same || !button.isConnected) return;
    const section = button.closest('.workspace-toolbar__section');
    getOverflowApi().revealElement(button);
    const events = new AbortController();
    const { signal } = events;
    openTray = { button, tray, section, events, owner: resolveToolbarTabIdFromNode(section) };
    button.setAttribute('aria-expanded', 'true');
    tray.hidden = false;
    const position = () => {
      const rect = section.getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      const viewport = section.querySelector('[data-toolbar-overflow-viewport]').getBoundingClientRect();
      if(!bounds.width || bounds.right <= viewport.left || bounds.left >= viewport.right){
        closeRibbonTray();
        return;
      }
      const tabs = doc.getElementById('workspaceTabsDock')?.getBoundingClientRect();
      const bottom = tabs?.height && tabs.top > rect.bottom ? tabs.top : global.innerHeight;
      getOverflowApi().positionPopup(tray, button, {
        placement: 'bottom', offset: 1, margin: 8,
        viewportBottom: Math.min(bottom, global.visualViewport?.height || global.innerHeight)
      });
    };
    position();
    if(signal.aborted) return;
    const outside = event => {
      if(button.contains(event.target) || tray.contains(event.target)) return;
      if(event.target.closest?.('[data-toolbar-floating-overlay], dialog[open], [role="dialog"], [popover]:popover-open')) return;
      closeRibbonTray();
    };
    doc.addEventListener('pointerdown', outside, { capture: true, signal });
    doc.addEventListener('focusin', outside, { signal });
    section.addEventListener('keydown', event => {
      if(event.key === 'Escape' && !event.defaultPrevented && !event.isComposing){
        if(tray.querySelector('[aria-expanded="true"], [data-open="1"]')) return;
        event.preventDefault();
        event.stopPropagation();
        closeRibbonTray(true);
      }
    }, { signal });
    global.addEventListener('resize', position, { signal });
    global.visualViewport?.addEventListener('resize', position, { signal });
    // The document status can wrap or disappear without a viewport resize.
    // Its height moves the trigger even when the popup's own size is unchanged.
    const toolbar = section.closest('.workspace-toolbar');
    if(toolbar && global.ResizeObserver){
      const observer = new global.ResizeObserver(position);
      observer.observe(toolbar, { box: 'border-box' });
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }
    section.querySelector('[data-toolbar-overflow-viewport]').addEventListener('scroll', position, { signal });
    if(focus){
      const first = Array.from(tray.querySelectorAll('input, select, button, [tabindex]'))
        .find(node => node.tabIndex >= 0 && !node.disabled && node.getClientRects().length);
      first?.focus({ preventScroll: true });
    }
  }

  function foldRibbonFields(panel, label, fields, options = {}){
    const nodes = fields.filter(Boolean);
    if(!nodes.some(node => !node.hidden)) return null;
    const layout = options.layout || 'form';
    const rowGroups = layout === 'form'
      ? (options.rowGroups || [nodes]).filter(group => group.length)
      : [];
    if(layout === 'form'){
      const groupedNodes = rowGroups.flat();
      if(groupedNodes.length !== nodes.length || groupedNodes.some((node, index) => node !== nodes[index])){
        throw new Error(`Ribbon field groups do not match the ${label} provider order.`);
      }
    }
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ribbon-disclosure';
    button.dataset.ribbonDisclosure = '1';
    button.setAttribute('aria-label', label);
    const caption = doc.createElement('span');
    caption.className = 'ribbon-disclosure__label';
    caption.textContent = label;
    button.appendChild(caption);
    const icon = createSvgIcon(getRibbonIconKey(label, panel));
    if(icon){
      icon.classList.add('ribbon-disclosure__icon');
      icon.setAttribute('aria-hidden', 'true');
      button.appendChild(icon);
    }
    const chevron = doc.createElement('span');
    chevron.className = 'ribbon-disclosure__chevron';
    chevron.setAttribute('aria-hidden', 'true');
    button.appendChild(chevron);
    const single = layout === 'choices' || panel.matches('[data-series-layering-panel]') ||
      label === panel.querySelector('.workspace-toolbar__panel-title')?.textContent;
    if(single) panel.classList.add('ribbon-single');
    button.dataset.sessionIgnoreDirty = '1';
    button.dataset.undoIgnore = '1';
    const tray = doc.createElement('div');
    tray.className = `ribbon-tray ribbon-tray--${options.size || 'm'}`;
    if(layout !== 'form') tray.classList.add(`ribbon-tray--${layout}`);
    tray.hidden = true;
    let ids = trayIds.get(panel);
    if(!ids) trayIds.set(panel, ids = new Map());
    if(!ids.has(label)) ids.set(label, 'ribbon-tray-' + (++nextTrayId));
    tray.id = ids.get(label);
    tray.setAttribute('role', 'group');
    tray.setAttribute('aria-label', label);
    button.setAttribute('aria-controls', tray.id);
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => showRibbonTray(button, tray));
    nodes[0].before(button, tray);
    const slots = nodes.map(node => {
      const slot = doc.createComment('ribbon');
      node.replaceWith(slot);
      return slot;
    });
    const temporaryRows = layout === 'form' ? nodes.map(node => ({
      node,
      row: !node.classList.contains('ribbon-form-row'),
      action: node.dataset.ribbonRowRole === 'action' && !node.classList.contains('ribbon-form-row--action'),
      dependent: node.dataset.ribbonRowRole === 'dependent' && !node.classList.contains('ribbon-form-row--dependent')
    })) : [];
    if(layout === 'form'){
      temporaryRows.forEach(({ node, row, action, dependent }) => {
        if(row) node.classList.add('ribbon-form-row');
        if(action) node.classList.add('ribbon-form-row--action');
        if(dependent) node.classList.add('ribbon-form-row--dependent');
      });
      rowGroups.forEach(group => {
        const wrapper = doc.createElement('div');
        wrapper.className = 'ribbon-form-group';
        group.forEach(node => wrapper.appendChild(node));
        tray.appendChild(wrapper);
      });
    }else{
      nodes.forEach(node => tray.appendChild(node));
    }
    return () => {
      slots.forEach((slot, i) => {
        if(tray.contains(nodes[i])) slot.replaceWith(nodes[i]);
        else slot.remove();
      });
      temporaryRows.forEach(({ node, row, action, dependent }) => {
        if(row) node.classList.remove('ribbon-form-row');
        if(action) node.classList.remove('ribbon-form-row--action');
        if(dependent) node.classList.remove('ribbon-form-row--dependent');
      });
      button.remove();
      tray.remove();
      if(single) panel.classList.remove('ribbon-single');
    };
  }

  function prepareTransformTray(panel){
    const actions = panel.querySelector('.workspace-toolbar__transform-row--options');
    const selection = panel.querySelector('.workspace-toolbar__transform-row--selection');
    const custom = panel.querySelector('[data-transform-custom-dropdown]');
    // Keep the two selection commands on the same line when the strip wraps.
    const commands = doc.createElement('div');
    commands.className = 'ribbon-selection-actions';
    commands.append(selection.querySelector(TRANSFORM_APPLY_SELECTOR), selection.querySelector(TRANSFORM_CLEAR_SELECTOR));
    selection.appendChild(commands);
    const families = [
      ['Normalize', ['cpm', 'normalizeRows', 'normalizeCols']],
      ['Log', ['log2p1', 'log10']],
      ['Center', ['centerRowsMean', 'centerRowsMedian', 'centerColsMean', 'centerColsMedian']],
      ['Formula', ['custom']]
    ];
    for(const [name, keys] of families){
      const family = doc.createElement('div');
      family.className = 'ribbon-family';
      const title = doc.createElement('span');
      title.textContent = name;
      family.appendChild(title);
      for(const key of keys){
        const action = actions.querySelector('[data-transform-option="' + key + '"]');
        if(action) family.appendChild(action);
      }
      if(family.childElementCount > 1) actions.appendChild(family);
    }
    foldRibbonFields(panel, 'Transform', [selection, actions], { size: 'w', layout: 'transform' });
    if(custom) panel.querySelector('.ribbon-tray').appendChild(custom);
    panel.classList.add('ribbon-transform');
    summarizeTransform(panel);
  }

  function summarizeTransform(root){
    const panel = root.matches('.ribbon-transform') ? root : root.querySelector('.ribbon-transform');
    if(!panel) return;
    const scope = panel.querySelector('[data-xy-transform-scope]');
    const output = panel.querySelector('[data-transform-output]');
    const parts = [];
    if(scope && !scope.parentElement.hidden) parts.push(scope.selectedOptions[0]?.textContent);
    if(output) parts.push(output.selectedOptions[0]?.textContent);
    if(panel.querySelector('[data-transform-multi-toggle]:checked')){
      parts.push(panel.querySelectorAll('[data-transform-selected="1"]').length + ' selected');
    }
    const disclosure = panel.querySelector(':scope > .ribbon-disclosure');
    disclosure.setAttribute('aria-description', parts.filter(Boolean).join(' · '));
  }

  function ribbonReductions(panel){
    const row = panel.querySelector(':scope > .workspace-toolbar__panel-title + *');
    if(!row || panel.matches('.grid-controls-panel, .ribbon-transform, [data-pie-stack-width-panel]')) return [];
    const caption = panel.querySelector('.workspace-toolbar__panel-title').textContent;
    const fields = Array.from(row.children);
    const groupRows = (name, rowGroups, size = 'm') => {
      const groups = rowGroups.map(items => items.filter(Boolean)).filter(items => items.length);
      const nodes = groups.flat();
      if(new Set(nodes).size !== nodes.length){
        throw new Error(`Ribbon field groups repeat a live field in ${panel.getAttribute('aria-label') || 'toolbar provider'}.`);
      }
      return { panel, name, nodes, size, rowGroups: groups };
    };
    const group = (name, nodes, size = 'm') => groupRows(name, [nodes], size);
    const whole = (name = caption, size = 'm', rowGroups = [fields]) => groupRows(name, rowGroups, size);
    const matching = selector => fields.filter(field => field.matches(selector));
    if(panel.matches('.axis-controls-panel')){
      const minorTicksGroup = panel.querySelector('.axis-controls-panel__minor-ticks-group');
      const minorAppearanceGroup = panel.querySelector('.axis-controls-panel__minor-appearance-group');
      const minorTicks = Array.from(minorTicksGroup?.children || []);
      const minorAppearance = Array.from(minorAppearanceGroup?.children || []);
      const minorGroups = new Set([minorTicksGroup, minorAppearanceGroup].filter(Boolean));
      const length = matching('.axis-controls-panel__field--length');
      const spacing = matching('.axis-controls-panel__field--spacing');
      const axisStyle = matching('.axis-controls-panel__field--style');
      const size = [...length, ...spacing, ...axisStyle];
      const major = fields.filter(node => !minorGroups.has(node) && !size.includes(node)
        && !node.matches('.axis-controls-panel__field--additional-ticks, .axis-controls-panel__field--broken-axis'));
      const interval = major.filter(node => node.matches('.axis-controls-panel__field--tick-interval, .axis-controls-panel__field--tick-origin, .axis-controls-panel__field--tick-origin-policy'));
      const labels = major.filter(node => node.matches('.axis-controls-panel__field--tick-label-angle, .axis-controls-panel__field--notation'));
      const lengths = major.filter(node => node.matches('.axis-controls-panel__field--major-tick-length, .axis-controls-panel__field--tick-length-reference'));
      const knownMajor = new Set([...interval, ...labels, ...lengths]);
      lengths.push(...major.filter(node => !knownMajor.has(node)));
      return [
        groupRows('Minor ticks', [minorTicks, minorAppearance], 'm'),
        groupRows('Size & style', [[...length, ...spacing], axisStyle], 'm'),
        groupRows('Major ticks', [interval, labels, lengths], 'm')
      ];
    }
    if(panel.matches('.graph-presentation-panel--legend')){
      const layout = field => field.querySelector('[data-legend-layout-field]')?.dataset.legendLayoutField;
      const sample = field => ['sampleWidthPx', 'matchMarkers', 'sampleGapPx'].includes(layout(field));
      const spacing = fields.filter(field => layout(field) && !sample(field));
      const minimumPitch = spacing.find(field => layout(field) === 'rowPitchPx');
      const afterPitch = minimumPitch ? spacing.slice(spacing.indexOf(minimumPitch) + 1) : [];
      return [groupRows('Spacing', [spacing.filter(field => !afterPitch.includes(field)), afterPitch], 'm'),
        group('Samples', fields.filter(sample), 'm'), group('Frame', matching('[class*="field--legend-"]'), 'm')];
    }
    if(panel.matches('.graph-presentation-panel--title')){
      return [whole('Title position', 'm', fields.map(field => [field]))];
    }
    if(panel.matches('.font-controls-panel')){
      const format = matching('.font-controls-panel__field--format');
      const alignment = matching('.font-controls-panel__field--alignment');
      const text = matching(':not(.font-controls-panel__field--scope)');
      const color = matching('.font-controls-panel__field--color');
      const base = text.filter(field => !color.includes(field) && !format.includes(field) && !alignment.includes(field));
      return [groupRows('Text style', [format, alignment], 's'),
        groupRows('Text', [[...base, ...color], [...format, ...alignment]], 'm')];
    }
    if(panel.matches('[data-heatmap-format-panel="matrix"]')){
      return [whole('Matrix', 'm', [fields.slice(0, 2), fields.slice(2)])];
    }
    if(panel.matches('[data-heatmap-format-panel="color-bar"]')){
      return [whole('Color bar', 'm', [fields.slice(0, 2), fields.slice(2, 4), fields.slice(4)])];
    }
    if(panel.matches('.heatmap-palette-controls-panel')){
      const key = node => node.querySelector('[data-quantitative-field]')?.dataset.quantitativeField;
      const hasRange = fields.some(node => key(node) === 'mode' && !node.hidden);
      const range = fields.filter(node => hasRange && ['mode','min','center','max','interpolation','outOfRange'].includes(key(node)));
      const missing = fields.filter(node => key(node) === 'missingColor');
      const palette = fields.filter(node => key(node) && !range.includes(node) && !missing.includes(node));
      const scaleCore = range.filter(node => ['mode','min','center','max'].includes(key(node)));
      const scaleRules = range.filter(node => ['interpolation','outOfRange'].includes(key(node)));
      const scale = groupRows('Scale & range', [scaleCore, scaleRules], 'm');
      const stopFields = palette.filter(node => ['stopCount','stopIndex','stopColor'].includes(key(node)));
      const namedColors = palette.filter(node => !stopFields.includes(node));
      const stops = groupRows('Palette', [stopFields, namedColors], 'm');
      const target = hasRange ? scale : stops;
      return [scale, stops, groupRows(target.name, [...target.rowGroups, missing], 'm')];
    }
    if(panel.matches('.workspace-toolbar__panel--symbol')){
      const scope = matching('.additional-line-controls-panel__field--scope');
      const fill = matching('.additional-line-controls-panel__field--symbol-fill');
      const pattern = matching('.additional-line-controls-panel__field--fill-pattern');
      const fillTransparency = fields.filter(field => field.dataset.symbolTransparencyControl === '1');
      const border = matching('.additional-line-controls-panel__field--symbol-border');
      const outlineTransparency = fields.filter(field => field.dataset.symbolTransparencyControl === 'outline');
      const connect = matching('[data-line-series-connection-control="1"]');
      const interior = [...fill, ...pattern, ...fillTransparency];
      const outline = [...border, ...outlineTransparency];
      const appearance = panel.dataset.ribbonProvider === 'trace' ? [interior, outline] : [[...interior, ...outline]];
      const known = new Set([...scope, ...interior, ...outline, ...connect]);
      return [
        groupRows('Outline & opacity', [fillTransparency, outline], 'm'),
        groupRows(caption, [scope, ...appearance, connect, fields.filter(field => !known.has(field))], 'm')
      ];
    }
    if(panel.matches('.workspace-toolbar__panel--input-mode, .workspace-toolbar__panel--replicates, .workspace-toolbar__panel--x-format')){
      if(panel.getAttribute('aria-label') === 'Summary X transformation') return [];
      const name = panel.matches('.workspace-toolbar__panel--input-mode') ? 'Input' : caption;
      return [{ panel, name, nodes: [row], size: 'm', layout: 'choices' }];
    }
    if(panel.matches('.workspace-toolbar__panel--grouped-reduction')){
      const recipe = matching('label');
      return panel.querySelector('[data-grouped-reduction]')
        ? [group('Grouped reduction', recipe, 'm'), whole('Grouped reduction', 'm', [recipe,
          fields.filter(field => field.matches('[data-grouped-reduction]') || field.querySelector('[data-grouped-reduction]'))])]
        : [whole('Linked reduction recipe', 'm')];
    }
    if(panel.matches('[data-xy-regression-overlay-panel]')){
      const scope = matching('.additional-line-controls-panel__field--scope');
      const byRibbonOrder = name => fields.filter(node => node.dataset.ribbonGroup === name)
        .sort((a,b) => Number(a.dataset.ribbonOrder || 0) - Number(b.dataset.ribbonOrder || 0));
      const range = byRibbonOrder('range');
      const fill = byRibbonOrder('fill');
      const boundary = byRibbonOrder('boundary');
      const style = byRibbonOrder('style');
      const extras = fields.filter(node => ![...scope, ...range, ...fill, ...boundary, ...style].includes(node));
      return [groupRows('Curve range', [range], 'm'),
        groupRows('Overlay', [scope, range, fill, boundary, style, extras], 'm')];
    }
    if(panel.matches('[data-xy-uncertainty-appearance]')){
      const scope = matching('.additional-line-controls-panel__field--scope');
      const bars = fields.filter(field => field.dataset.ribbonGroup === 'bars');
      const band = fields.filter(field => field.dataset.ribbonGroup === 'band');
      return [groupRows('Uncertainty style', [scope, bars, band], 'm')];
    }
    if(panel.matches('.line-area-inline-panel')) return [whole(caption, 'm')];
    if(panel.matches('.significance-controls-panel')){
      const labelFields = matching('[data-ribbon-label]');
      const styleFields = fields.filter(field => !labelFields.includes(field));
      return [group('Label format', labelFields, 'm'), groupRows(caption, [styleFields, labelFields], 'm')];
    }
    if(panel.matches('[data-series-layering-panel]')) return [whole('Layers', 'm')];
    if(panel.matches('.additional-line-controls-panel')){
      const summary = matching('.additional-line-controls-panel__summary');
      const scope = matching('.additional-line-controls-panel__field--scope');
      const style = matching('.additional-line-controls-panel__field--style');
      const thickness = matching('.additional-line-controls-panel__field--numeric');
      const pattern = matching('.additional-line-controls-panel__field--pattern');
      const transparency = matching('.additional-line-controls-panel__field--transparency');
      const known = new Set([...summary, ...scope, ...style, ...thickness, ...pattern, ...transparency]);
      const extras = fields.filter(field => !known.has(field));
      const boxOverlay = panel.dataset.ribbonProvider === 'box-overlay';
      return [whole(boxOverlay ? 'Overlay' : caption, boxOverlay ? 'm' : 's',
        [[...summary, ...scope, ...style, ...thickness, ...pattern, ...transparency, ...extras]])];
    }
    return [whole(caption, 'm')];
  }

  // Size the wide layout for both composition modes, without leaving empty
  // columns under the Layers caption when only Composition is applicable.
  function fitsWideRibbon(track, overflows){
    const dependents = track.querySelectorAll('[data-series-layering-panel] .additional-line-controls-panel__field[hidden]');
    dependents.forEach(field => { field.hidden = false; });
    const fits = !overflows();
    dependents.forEach(field => { field.hidden = true; });
    return fits;
  }

  function ribbonStages(panels){
    const secondary = [];
    const primary = [];
    const inputs = [];
    for(const panel of panels.slice().reverse()){
      const groups = ribbonReductions(panel);
      for(const [index, group] of groups.entries()){
        if(!group.nodes.some(node => !node.hidden)) continue;
        // Intermediate preserves the primary editing fields in each panel.
        if(panel.matches('[data-series-layering-panel]')){
          secondary.unshift(group);
        }else if(index < groups.length - 1 || panel.matches('[data-xy-uncertainty-appearance], .line-area-inline-panel, .graph-presentation-panel')){
          secondary.push(group);
        }else if(panel.matches('.workspace-toolbar__panel--input-mode, .workspace-toolbar__panel--replicates')){
          inputs.push(group);
        }else{
          primary.push(group);
        }
      }
    }
    // Narrow keeps the active line editor and the input mode available longest.
    primary.sort((a,b) => Number(b.panel.matches('.workspace-toolbar__panel--symbol')) -
      Number(a.panel.matches('.workspace-toolbar__panel--symbol')));
    return [secondary, [...primary, ...inputs]];
  }

  function clearRibbonLayout(section){
    if(openTray?.section === section) closeRibbonTray();
    const layout = ribbonLayouts.get(section);
    if(!layout) return;
    layout.track.classList.remove('ribbon-compact');
    layout.restore.forEach(restore => restore());
    ribbonLayouts.delete(section);
  }

  function fitRibbon(section, track, width, overflows){
    if(!section.classList.contains('workspace-toolbar__section--active') || !width) return;
    const owner = resolveToolbarTabIdFromNode(section);
    if(openTray?.section === section){
      if(openTray.button.offsetWidth && openTray.owner === owner) return;
      closeRibbonTray();
    }
    // Workspace templates are cloned. Bind only the mounted owner's actual controls.
    const transform = track.querySelector('.workspace-toolbar__panel--transform:not(.ribbon-transform)');
    if(transform) prepareTransformTray(transform);
    const panels = Array.from(track.querySelectorAll('.workspace-toolbar__panel')).filter(panel => panel.offsetWidth);
    const previous = ribbonLayouts.get(section);
    if(previous && previous.width === width && previous.owner === owner &&
        previous.panels.length === panels.length &&
        panels.every((panel, i) => previous.panels[i] === panel && previous.children[i] === panel.childElementCount)){
      // Keep the chosen layout across focus, selection and dependent field changes.
      if(track.scrollWidth === previous.fittedWidth || !overflows()) return;
    }
    const focused = section.contains(doc.activeElement) ? doc.activeElement : null;
    const editing = focused?.matches('input, textarea, [contenteditable=true]') ? focused : null;
    const focusedGroup = focused?.getAttribute('aria-controls');
    clearRibbonLayout(section);
    const restore = new Map();
    if(!fitsWideRibbon(track, overflows)){
      for(const stage of ribbonStages(panels)){
        for(const group of stage){
          const { panel, name, nodes } = group;
          if(editing && nodes.some(node => node.contains(editing))) continue;
          // A whole panel replaces its partial disclosure, never nests it.
          for(const [prior, undo] of restore){
            if(prior.some(field => nodes.includes(field))){
              undo();
              restore.delete(prior);
            }
          }
          const before = track.scrollWidth;
          const undo = foldRibbonFields(panel, name, nodes, group);
          if(undo){
            if(track.scrollWidth >= before) undo();
            else restore.set(nodes, undo);
          }
          if(!overflows()) break;
        }
        if(!overflows()) break;
      }
    }
    if(overflows() && restore.size) track.classList.add('ribbon-compact');
    ribbonLayouts.set(section, { width, owner, panels, restore, track, fittedWidth: track.scrollWidth,
      children: panels.map(panel => panel.childElementCount) });
    // Retry only when protecting the active editor left actual overflow.
    if(editing && overflows() && !pendingRibbonBlur.has(focused)){
      pendingRibbonBlur.add(focused);
      focused.addEventListener('blur', () => {
        pendingRibbonBlur.delete(focused);
        const layout = ribbonLayouts.get(section);
        if(!layout || layout.owner !== owner || !overflows()) return;
        layout.width = null;
        refreshToolbarOverflow(section);
      }, { once: true });
    }
    const foldedFocus = focused?.closest('.ribbon-tray[hidden]');
    if(foldedFocus){
      foldedFocus.previousElementSibling.focus({ preventScroll: true });
    }else if(focusedGroup && !focused.isConnected){
      track.querySelector('[aria-controls="' + focusedGroup + '"]')?.focus({ preventScroll: true });
    }
  }

  workspaceToolbar.fitRibbon = fitRibbon;
  workspaceToolbar.clearRibbonLayout = clearRibbonLayout;

  function refreshToolbarOverflow(target){
    try{
      getOverflowApi()?.refresh?.(target);
    }catch(err){
      logDebug('overflow refresh failed', { error: err?.message || String(err) });
    }
  }

  function clearToolbarFloatingPopup(popup){
    try{
      getOverflowApi()?.clearPopup?.(popup);
    }catch(err){
      logDebug('floating popup cleanup failed', { error: err?.message || String(err) });
    }
  }

  function positionToolbarFloatingPopup(popup, anchor, options){
    try{
      return getOverflowApi()?.positionPopup?.(popup, anchor, options || {}) === true;
    }catch(err){
      logDebug('floating popup placement failed', { error: err?.message || String(err) });
      return false;
    }
  }

  function clearToolbarHostSizing(host){
    if(!host || !host.style){ return; }
    host.style.removeProperty('min-width');
    host.style.removeProperty('max-width');
    host.style.removeProperty('width');
    const dock = typeof host.closest === 'function' ? host.closest('.workspace-toolbar__dock') : null;
    if(dock && dock.style){
      dock.style.removeProperty('min-width');
      dock.style.removeProperty('max-width');
      dock.style.removeProperty('width');
    }
  }

  function clearToolbarHostVariants(host, preserveVisible){
    if(!host || !host.classList){ return; }
    Array.from(host.classList).forEach(cls => {
      if(typeof cls !== 'string'){ return; }
      if(cls.indexOf(TOOLBAR_HOST_VARIANT_PREFIX) !== 0){ return; }
      if(preserveVisible && cls === 'font-toolbar-host--visible'){ return; }
      host.classList.remove(cls);
    });
  }

  function setDockActiveState(host, shouldActivate){
    if(!host || typeof host.closest !== 'function'){ return; }
    const dock = host.closest('.workspace-toolbar__dock');
    if(!dock || !dock.classList){ return; }
    if(shouldActivate){
      dock.classList.add('workspace-toolbar__dock--active');
      return;
    }
    const hasVisibleHost = dock.querySelector('.font-toolbar-host.font-toolbar-host--visible');
    if(!hasVisibleHost){
      dock.classList.remove('workspace-toolbar__dock--active');
    }
  }

  function resolveToolbarHostAnchor(scopeId){
    if(!doc){ return null; }
    const key = scopeId ? String(scopeId).trim() : '';
    if(!key){ return null; }
    const preferredAnchor = doc.getElementById(`${key}FontHost`);
    if(preferredAnchor){
      logDebug('resolve host anchor preferred', { scopeId: key, anchorId: `${key}FontHost` });
      return preferredAnchor;
    }
    const directButton = doc.getElementById(`${key}LoadExample`);
    if(directButton){
      logDebug('resolve host anchor load-example', { scopeId: key, anchorId: `${key}LoadExample` });
      return directButton;
    }
    const fallbackIds = key === 'venn'
      ? ['sample', `${key}Example`, `${key}Sample`, `${key}FontHost`]
      : [`${key}Example`, `${key}Sample`, `${key}FontHost`];
    for(let i = 0; i < fallbackIds.length; i += 1){
      const candidateId = fallbackIds[i];
      if(!candidateId){ continue; }
      const candidate = doc.getElementById(candidateId);
      if(candidate){
        logDebug('resolve host anchor fallback', { scopeId: key, anchorId: candidateId });
        return candidate;
      }
    }
    const dataAnchor = doc.querySelector(`[data-font-toolbar-scope="${key}"]`);
    if(dataAnchor){
      logDebug('resolve host anchor data-scope', { scopeId: key });
      return dataAnchor;
    }
    logDebug('resolve host anchor missing', { scopeId: key });
    return null;
  }

  function resolveToolbarHost(scopeId){
    if(!doc){ return null; }
    const key = scopeId || WORKSPACE_TOOLBAR_DEFAULT_SCOPE;
    let host = doc.querySelector(`.font-toolbar-host[data-font-toolbar-scope="${key}"]`);
    if(host){
      return host;
    }
    const anchor = resolveToolbarHostAnchor(scopeId);
    if(!anchor || !anchor.insertAdjacentElement){
      return null;
    }
    host = doc.createElement('div');
    host.className = 'font-toolbar-host';
    host.dataset.fontToolbarScope = key;
    host.style.display = 'none';
    anchor.insertAdjacentElement('afterend', host);
    logDebug('toolbar host created', { scopeId: key });
    return host;
  }

  // Return live controls to their component before disposing of their panel.
  const borrowedPanelFields = new WeakMap();

  function removeToolbarPanels(host, selector){
    clearRibbonLayout(host.closest('.workspace-toolbar__section'));
    Array.from(host.children).filter(panel => panel.matches(selector)).forEach(panel => {
      borrowedPanelFields.get(panel)?.forEach(({ node, source }) => source.appendChild(node));
      borrowedPanelFields.delete(panel);
      panel.remove();
    });
  }

  // Providers declare complete panels, never remove another provider's fields.
  // Replacement is the default; combined toolbars explicitly retain their panels.
  function mountToolbarPanels(host, panels, options = {}){
    if(options.appendToHost !== true || options.clearHost === true){
      removeToolbarPanels(host, '*');
    } else {
      clearRibbonLayout(host.closest('.workspace-toolbar__section'));
    }
    for(const { row, source } of options.borrowedFields || []){
      if(!source || !row) continue;
      const fields = Array.from(source.children);
      borrowedPanelFields.set(row.parentElement, fields.map(node => ({ node, source })));
      row.prepend(...fields);
    }
    host.append(...panels);
    refreshToolbarOverflow(host);
    return host;
  }

  function showToolbarHost(host, options){
    if(!host){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const explicitOwnerTabId = String(config.ownerTabId || config.tabId || '').trim();
    let ownerTabId = explicitOwnerTabId || null;
    if(!ownerTabId){
      try{
        ownerTabId = String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
      }catch(_err){
        ownerTabId = null;
      }
    }
    if(ownerTabId){
      host.dataset.workspaceTabId = ownerTabId;
    }else{
      delete host.dataset.workspaceTabId;
    }
    clearToolbarHostSizing(host);
    clearToolbarHostVariants(host, false);
    host.style.removeProperty('grid-auto-flow');
    host.style.removeProperty('grid-auto-columns');
    host.style.removeProperty('column-gap');
    host.style.removeProperty('row-gap');
    host.style.removeProperty('align-items');
    host.style.removeProperty('justify-content');
    host.style.removeProperty('overflow-x');
    host.style.removeProperty('overflow-y');
    host.style.display = 'flex';
    host.classList.add('font-toolbar-host--visible');
    const hostClasses = Array.isArray(config.hostClasses)
      ? config.hostClasses
      : (config.hostClass ? [config.hostClass] : []);
    hostClasses.filter(Boolean).forEach(cls => host.classList.add(cls));
    setDockActiveState(host, true);
    refreshToolbarOverflow(host);
    // Ensure the section owning this host is visible immediately.
    // Relying only on mutation observers can leave an open panel hidden.
    try{
      const section = typeof host.closest === 'function'
        ? host.closest('.workspace-toolbar__section[data-toolbar-section-id]')
        : null;
      const toolbar = typeof host.closest === 'function'
        ? host.closest('.workspace-toolbar')
        : null;
      const sectionId = section?.dataset?.toolbarSectionId || '';
      if(toolbar && sectionId){
        setToolbarActiveSection(toolbar, sectionId, { context: true });
        refreshToolbarOverflow(host);
      }
    }catch(err){
      logDebug('showHost section activation failed', { error: err?.message || String(err) });
    }
    return host;
  }

  function hideToolbarHost(host){
    if(!host){ return; }
    if(numericWheelGestureBelongsToHost(activeNumericWheelGesture, host)){
      finishNumericWheelGesture({ reason: 'toolbar-hide' });
    }
    clearToolbarHostVariants(host, false);
    host.style.display = 'none';
    host.style.removeProperty('grid-auto-flow');
    host.style.removeProperty('grid-auto-columns');
    host.style.removeProperty('column-gap');
    host.style.removeProperty('row-gap');
    host.style.removeProperty('align-items');
    host.style.removeProperty('justify-content');
    host.style.removeProperty('overflow-x');
    host.style.removeProperty('overflow-y');
    clearToolbarHostSizing(host);
    setDockActiveState(host, false);
    refreshToolbarOverflow(host);
    try{
      const toolbar = typeof host.closest === 'function'
        ? host.closest('.workspace-toolbar')
        : null;
      if(toolbar){
        syncToolbarContextSection(toolbar);
      }
    }catch(err){
      logDebug('hideHost context sync failed', { error: err?.message || String(err) });
    }
  }

  function appendSvgChildren(parent, elements){
    if(!Array.isArray(elements)){ return; }
    elements.forEach(elementSpec => {
      if(!elementSpec || typeof elementSpec !== 'object'){ return; }
      const tagName = elementSpec.tag || 'path';
      const child = doc.createElementNS(NS, tagName);
      const attrs = elementSpec.attrs || {};
      Object.keys(attrs).forEach(attr => {
        child.setAttribute(attr, attrs[attr]);
      });
      if(Array.isArray(elementSpec.children) && elementSpec.children.length){
        appendSvgChildren(child, elementSpec.children);
      }
      parent.appendChild(child);
    });
  }

  function createSvgIcon(iconKey){
    if(!doc){ return null; }
    const spec = ICON_PATHS[iconKey];
    if(!spec){
      logDebug('missing icon', { iconKey });
      return null;
    }
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('data-icon', 'toolbar');

    if(typeof spec === 'string'){
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('d', spec);
      svg.appendChild(path);
      return svg;
    }

    const viewBox = spec.viewBox || '0 0 24 24';
    svg.setAttribute('viewBox', viewBox);
    const elements = Array.isArray(spec.elements) ? spec.elements : [];
    appendSvgChildren(svg, elements);
    return svg;
  }

  function createSubPanel(options){
    if(!doc){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const panel = doc.createElement('div');
    panel.className = `workspace-toolbar__panel ${config.panelClass || ''}`.trim();
    if(config.role){ panel.setAttribute('role', config.role); }
    if(config.ariaLabel){ panel.setAttribute('aria-label', config.ariaLabel); }
    if(config.dataset && typeof config.dataset === 'object'){
      Object.keys(config.dataset).forEach(key => {
        const value = config.dataset[key];
        if(value !== undefined && value !== null){
          panel.dataset[key] = String(value);
        }
      });
    }
    let title = null;
    if(config.title){
      title = doc.createElement('div');
      title.className = 'workspace-toolbar__panel-title';
      title.textContent = String(config.title);
      panel.appendChild(title);
    }
    let row = null;
    if(config.rowClass){
      row = doc.createElement('div');
      row.className = config.rowClass;
      panel.appendChild(row);
    }
    return { panel, title, row };
  }

  function createLabeledField(options){
    if(!doc){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const tagName = config.tagName || 'label';
    const field = doc.createElement(tagName);
    field.className = String(config.fieldClass || '').trim();
    let label = null;
    if(config.label){
      label = doc.createElement(config.labelTag || 'span');
      label.className = String(config.labelClass || '').trim();
      label.textContent = String(config.label);
      field.appendChild(label);
    }
    if(config.control && config.control.nodeType === 1){
      field.appendChild(config.control);
    }
    return { field, label };
  }

  // A dialog is not a toolbar. Use semantic sections with a consistent field
  // grid, independent of toolbar overflow and control sizing.
  function createSummaryDialogSection(title){
    const panel = doc.createElement('fieldset');
    panel.className = 'summary-dialog-section';
    const legend = doc.createElement('legend');
    legend.textContent = title;
    const row = doc.createElement('div');
    row.className = 'summary-dialog-grid';
    panel.append(legend, row);
    return { panel, row };
  }

  // Format selection belongs to the new-table draft. Existing tables
  // change their entered format only through their statistic headers.
  function createSummaryFormatEditor(initialFormat){
    const summary = Shared.summaryData;
    let draft = summary.describeFormat(initialFormat);
    const { panel, row } = createSummaryDialogSection('Summary format');
    const makeSelect = label => {
      const control = doc.createElement('select');
      control.setAttribute('aria-label', label);
      control.dataset.sessionIgnoreDirty = '1';
      row.appendChild(createLabeledField({ label, control, fieldClass: 'summary-dialog-field' }).field);
      return control;
    };
    const center = makeSelect('Estimate');
    const uncertainty = makeSelect('Uncertainty');
    const n = doc.createElement('input');
    n.type = 'checkbox';
    n.dataset.sessionIgnoreDirty = '1';
    row.appendChild(createLabeledField({ label: 'Include sample size (N)', control: n, fieldClass: 'summary-sample-size' }).field);
    const fill = (select, values) => {
      select.replaceChildren(...values.map(value => {
        const option = doc.createElement('option');
        option.value = value;
        option.textContent = summary.formatOptionLabel(value);
        return option;
      }));
    };
    fill(center, Object.keys(summary.formats));
    function refresh(){
      center.value = draft.center;
      fill(uncertainty, summary.formats[draft.center]);
      uncertainty.value = draft.uncertainty;
      n.checked = draft.sampleSize;
    }
    function edit(){
      draft = summary.changeFormat(draft, { center: center.value,
        uncertainty: uncertainty.value, sampleSize: n.checked });
      refresh();
    }
    [center, uncertainty, n].forEach(control => control.addEventListener('change', edit));
    refresh();
    return { panel, getFormat: () => draft };
  }

  // The Data toolbar chooses the input mode, not the statistic roles.
  // Refresh from the owning tab after every request, including cancellation.
  function createSummaryInputModePanel({ readFormat, requestMode }){
    if(typeof readFormat !== 'function' || typeof requestMode !== 'function'){
      throw new TypeError('An owner-controlled input-mode binding is required.');
    }
    const { panel, row } = createSubPanel({ title: 'Input data', role: 'group',
      ariaLabel: 'Input data', panelClass:'workspace-toolbar__panel--input-mode', rowClass: 'workspace-toolbar__replicate-segments' });
    const modes = ['Raw values', 'Summary data'].map(label => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'workspace-toolbar__replicate-mode';
      button.textContent = label;
      button.dataset.sessionIgnoreDirty = '1';
      row.appendChild(button);
      return button;
    });
    function refresh(){
      const typed = readFormat() !== undefined;
      modes[0].setAttribute('aria-pressed', String(!typed));
      modes[1].setAttribute('aria-pressed', String(typed));
    }
    let pending = false;
    async function request(typed){
      if(pending || typed === (readFormat() !== undefined)) return;
      pending = true;
      modes.forEach(control => { control.disabled = true; });
      try { await requestMode(typed); }
      finally {
        pending = false;
        modes.forEach(control => { control.disabled = false; });
        refresh();
      }
    }
    modes.forEach((button, index) => button.addEventListener('click', () => {
      request(index === 1).catch(error => console.error('Input mode change failed', error));
    }));
    refresh();
    return { panel, refresh };
  }

  // The setup dialog is a draft only. Empty independent sources can be
  // replaced; populated or protected sources create an independent owner.
  function requestSummaryTable(tab, format, requestedLayout){
    const existing = Shared.hot.getOwnedTable(tab)?.getSummarySourceSchema?.();
    const inPlace = global.Main.tabs.canReplaceInputSource(tab.id);
    // Only categorical input owns a graph-type choice. A new empty XY
    // editor may legitimately have no captured workspace payload yet.
    const boxConfig = tab.type === 'box' && (existing || inPlace)
      ? global.Components.box.getPayload({tabId:tab.id,reason:'summary-table-draft'})?.config : null;
    const dialog = doc.createElement('dialog');
    dialog.className = 'summary-source-dialog';
    const title = inPlace ? 'Summary table' : 'New summary table';
    dialog.setAttribute('aria-label', title);
    const form = doc.createElement('form');
    const heading = doc.createElement('h3');
    heading.className = 'workspace-modal__title';
    heading.textContent = title;
    const note = doc.createElement('p');
    note.className = 'workspace-modal__message';
    note.textContent = inPlace ? 'Configure summary input for this graph.' :
      'Configure summary input in a new tab. Your existing table stays unchanged.';
    form.append(heading, note);
    const controls = createSummaryFormatEditor(format);
    const structure = createSummaryDialogSection('Table structure');
    form.append(controls.panel, structure.panel);
    function field(label, values, initial){
      const control = doc.createElement(values ? 'select' : 'input');
      control.setAttribute('aria-label', label);
      control.dataset.sessionIgnoreDirty = '1';
      if(values){
        for(const [value, text] of values){
          const option = doc.createElement('option');
          option.value = value; option.textContent = text; control.appendChild(option);
        }
      }else{
        control.type = 'number'; control.min = '1'; control.max = '1000'; control.step = '1'; control.required = true;
      }
      control.value = String(initial);
      const { field: wrapper, label: text } = createLabeledField({ label, control, fieldClass: 'summary-dialog-field' });
      structure.row.appendChild(wrapper);
      return { control, wrapper, text };
    }
    const layouts = tab.type === 'box' ? [['column', 'Single'], ['grouped', 'Grouped']]
      : tab.type === 'scatter' ? [['xy-labelled', 'XY with labels'], ['xy', 'XY']] : [['xy', 'XY']];
    const layout = field('Table layout', layouts, requestedLayout || existing?.layout || (boxConfig?.tableFormat === 'grouped' ? 'grouped' : layouts[0][0]));
    layout.wrapper.classList.add('summary-dialog-field--wide');
    layout.wrapper.hidden = layouts.length === 1;
    const groups = field('Datasets', null, existing ? existing.datasets / (existing.conditionsPerGroup || 1) : tab.type === 'box' ? 3 : 2);
    groups.control.max = '100';
    const conditions = field('Conditions per group', null, existing?.conditionsPerGroup || 2);
    conditions.control.max = '100';
    const rows = field('Data rows', null, 20);
    rows.control.max = '100000';
    const graph = tab.type === 'box' ? field('Graph type', [['bar', 'Bar plot'], ['point', 'Point plot']],
      ['strip','point'].includes(boxConfig?.graphType) ? 'point' : 'bar') : null;
    if(graph) graph.wrapper.classList.add('summary-dialog-field--wide');
    function syncLayout(){
      const grouped = layout.control.value === 'grouped';
      groups.text.textContent = grouped ? 'Groups' : 'Datasets';
      groups.control.setAttribute('aria-label', groups.text.textContent);
      conditions.wrapper.hidden = !grouped; conditions.control.disabled = !grouped;
      rows.wrapper.hidden = tab.type === 'box'; rows.control.disabled = tab.type === 'box';
    }
    layout.control.addEventListener('change', syncLayout); syncLayout();
    const error = doc.createElement('p'); error.setAttribute('role', 'alert');
    const actions = doc.createElement('div'); actions.className = 'workspace-modal__actions';
    const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.className = 'btn btn-secondary';
    const create = doc.createElement('button'); create.type = 'submit'; create.textContent = inPlace ? 'Apply' : 'Create table'; create.className = 'btn summary-dialog-primary';
    actions.append(cancel, create); form.append(error, actions); dialog.appendChild(form); doc.body.appendChild(dialog);
    return new Promise(resolve => {
      let busy = false;
      dialog.addEventListener('cancel', event => { if(busy) event.preventDefault(); });
      dialog.addEventListener('close', () => { dialog.remove(); resolve(); }, { once: true });
      cancel.addEventListener('click', () => dialog.close());
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if(busy || !form.reportValidity()) return;
        const grouped = layout.control.value === 'grouped';
        const n = grouped ? Number(conditions.control.value) : 1;
        const source = { format: controls.getFormat(), layout: layout.control.value, datasets: Number(groups.control.value) * n,
          ...(grouped ? { conditionsPerGroup: n } : {}) };
        const count = tab.type === 'box' ? 1 : Number(rows.control.value);
        busy = true; create.disabled = cancel.disabled = true;
        try {
          const settings = { rows: count, ...(graph ? {graphType:graph.control.value} : {}) };
          if(await global.Main.tabs.changeInputMode(tab.id, source, settings,inPlace)) dialog.close();
          else error.textContent = 'The source tab is no longer active.';
        }catch(err){ error.textContent = err.message || String(err); }
        finally { busy = false; create.disabled = cancel.disabled = false; }
      });
      dialog.showModal();
    });
  }

  // Changing the entered meaning is distinct from graph-local display.
  // Keep the old source and undo history, and require an explicit policy.
  function requestSummaryFormatEdit(tab, format){
    if(tab.datasetId){
      global.alert?.('Detach this graph from its linked source before changing the entered statistic format.');
      return false;
    }
    const summary = Shared.summaryData;
    const describe = value => [summary.formatOptionLabel(value.center),
      summary.formatOptionLabel(value.uncertainty),
      ...(value.sampleSize ? ['N'] : [])].join(' + ');
    const previous = tab.payload.config.inputData.format;
    const hot = Shared.hot.__tabTablePools[tab.type]?.byTab?.[tab.id]?.instance;
    const source = hot?.getSummarySourcePayload?.();
    if(!source) return;
    if(!summary.hasEnteredValues(source.schema,source.matrix)){
      return global.Main.tabs.changeSummaryFormat(tab.id,format,'relabel');
    }
    const generation = global.Main.session.workspaceState.documentGeneration;
    if(JSON.stringify(summary.describeFormat(previous)) === JSON.stringify(summary.describeFormat(format))) return;
    const dialog = doc.createElement('dialog');
    dialog.className = 'summary-source-dialog';
    dialog.setAttribute('aria-label', 'Change summary input format');
    const form = doc.createElement('form');
    const heading = doc.createElement('h3'); heading.className = 'workspace-modal__title'; heading.textContent = 'Change summary input format';
    const transition = doc.createElement('p'); transition.textContent = `${describe(previous)} → ${describe(format)}`;
    const note = doc.createElement('p'); note.textContent = 'Updates this table and invalidates dependent analyses. You can undo the change.';
    const conversion = doc.createElement('p'); conversion.textContent = 'Convert SD ↔ SEM using N ≥ 2. Mean and median cannot be calculated from one another.';
    const correction = doc.createElement('p'); correction.textContent = 'Correct labels only: keep values in corresponding roles without recalculation. Removed roles are discarded; new roles are blank.';
    const error = doc.createElement('p'); error.setAttribute('role', 'alert');
    const actions = doc.createElement('div'); actions.className = 'workspace-modal__actions';
    const button = label => { const control = doc.createElement('button'); control.type = 'button'; control.className = 'btn'; control.textContent = label; actions.appendChild(control); return control; };
    const cancel = button('Cancel'), relabel = button('Correct labels only'), convert = button('Convert values');
    cancel.classList.add('btn-secondary');
    const convertible = summary.canConvertInPlace(previous,format);
    convert.hidden = !convertible; conversion.hidden = !convertible;
    // A semantic relabelling is never visually promoted over a valid conversion.
    if(convertible) convert.classList.add('summary-dialog-primary');
    form.append(heading, transition, note, conversion, correction, error, actions);
    dialog.appendChild(form); doc.body.appendChild(dialog);
    return new Promise(resolve => {
      let busy = false;
      form.addEventListener('submit', event => event.preventDefault());
      dialog.addEventListener('cancel', event => { if(busy) event.preventDefault(); });
      dialog.addEventListener('close', () => { dialog.remove(); resolve(); }, { once: true });
      cancel.addEventListener('click', () => dialog.close());
      async function apply(policy){
        if(busy) return;
        busy = true; [cancel, convert, relabel].forEach(control => { control.disabled = true; });
        try {
          const workspace = global.Main.session;
          if(workspace.getActiveTab() === tab && workspace.workspaceState.documentGeneration === generation
            && JSON.stringify(tab.payload?.config?.inputData?.format) === JSON.stringify(previous)
            && global.Main.tabs.changeSummaryFormat(tab.id, format, policy)) dialog.close();
          else error.textContent = 'The source tab is no longer active or the format has not changed.';
        }catch(err){ error.textContent = err.message || String(err); }
        finally { busy = false; [cancel, convert, relabel].forEach(control => { control.disabled = false; }); }
      }
      convert.addEventListener('click', () => apply('convert'));
      relabel.addEventListener('click', () => apply('relabel'));
      dialog.showModal();
    });
  }

  // Statistic headers use the shared explicit conversion/correction dialog.
  // A stale header from another tab must never act on the active owner.
  workspaceToolbar.requestSummaryFormatChange = function(tabId, format){
    const tab = global.Main?.session?.getActiveTab?.();
    if(!tab || tab.id !== tabId || !tab.payload?.config?.inputData) return;
    return requestSummaryFormatEdit(tab, Shared.summaryData.describeFormat(format));
  };

  const summaryInputPanels = new WeakMap();
  function mountSummaryInputControls(toolbar){
    if(!['box', 'scatter', 'line'].includes(toolbar.dataset.toolbarKey)) return;
    const section = toolbar.querySelector(TRANSFORM_SECTION_SELECTOR);
    if(!section) return;
    const readOwner = () => global.Main?.session?.workspaceState?.tabs?.find(tab => tab.id === resolveToolbarTabIdFromNode(toolbar));
    const activeOwner = () => {
      const owner = readOwner();
      return owner && owner.id === global.Main?.session?.getActiveTab?.()?.id ? owner : null;
    };
    const panel = createSummaryInputModePanel({
      readFormat: () => readOwner()?.payload?.config?.inputData?.format,
      async requestMode(typed){
        const owner = activeOwner(); if(!owner) return;
        // The shared transition admits in-place changes only for empty,
        // independent sources. Populated or protected data is never reinterpreted.
        if(typed) await requestSummaryTable(owner,
          { version: 1, kind: 'summary', center: 'mean', uncertainty: 'sd', sampleSize: true });
        else await global.Main.tabs.changeInputMode(owner.id, undefined);
      }
    });
    const replicates = section.querySelector('.workspace-toolbar__panel--replicates');
    // Insert at the actual sibling boundary, regardless of overflow wrapping.
    // The Input data selector must precede the raw and summary layout controls.
    replicates.before(panel.panel);
    // Box has two distinct summary layouts. The same owner transition governs
    // layout changes; populated tables are never regrouped implicitly.
    const layoutPanel = toolbar.dataset.toolbarKey === 'box' ? createSubPanel({ title:'Replicates', role:'group',
      ariaLabel:'Summary table layout', panelClass:'workspace-toolbar__panel--input-mode summary-layout-panel',
      rowClass:'workspace-toolbar__replicate-segments' }) : null;
    const layoutButtons = layoutPanel ? ['column','grouped'].map((layout,index) => {
      const button = doc.createElement('button'); button.type = 'button';
      button.className = 'workspace-toolbar__replicate-mode'; button.textContent = index ? 'Grouped' : 'Single';
      button.dataset.sessionIgnoreDirty = '1';
      button.addEventListener('click', () => {
        const owner = activeOwner(), schema = owner?.payload?.config?.inputData;
        if(schema && schema.layout !== layout) requestSummaryTable(owner,schema.format,layout).catch(error=>global.alert(error.message));
      });
      layoutPanel.row.appendChild(button); return button;
    }) : [];
    if(layoutPanel) panel.panel.after(layoutPanel.panel);
    const transformPanel = toolbar.dataset.toolbarKey !== 'box' ? createSubPanel({title:'Transform X',role:'group',
      ariaLabel:'Summary X transformation',panelClass:'workspace-toolbar__panel--input-mode',
      rowClass:'workspace-toolbar__replicate-segments'}) : null;
    if(transformPanel){
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'workspace-toolbar__replicate-mode';
      button.textContent = 'log10(X)';
      button.title = 'Create a linked read-only graph. Nonpositive X values become missing.';
      button.setAttribute('aria-label','Create linked log10(X) summary graph');
      button.dataset.sessionIgnoreDirty = '1';
      button.addEventListener('click', () => {
        const owner = activeOwner();
        if(owner) global.Main.tabs.createComputedSummaryTab(owner.id).catch(error=>global.alert(error.message));
      });
      transformPanel.row.appendChild(button);
      panel.panel.after(transformPanel.panel);
    }
    refreshToolbarOverflow(section);
    summaryInputPanels.set(toolbar, { refresh(){
      panel.refresh();
      const owner = readOwner();
      const schema = owner?.payload?.config?.inputData;
      if(transformPanel) transformPanel.panel.hidden = !global.Main?.tabs?.canCreateComputedSummaryTab(owner);
      if(layoutPanel){
        layoutPanel.panel.hidden = !schema;
        layoutButtons.forEach((button,index)=>button.setAttribute('aria-pressed',String(schema?.layout === (index?'grouped':'column'))));
      }
      panel.panel.title = schema
        ? 'Enter summary statistics directly. Empty independent tables can change input mode in place.'
        : 'Empty independent tables change input mode in place; populated tables create a new tab.';
    } });
  }

  // Shared graph-local presentation controller. The component supplies its
  // existing session resolver; no DOM or payload acts as a second state owner.
  // Permanent, owner-scoped Graph controls. Raw observations and entered
  // summaries share the view, not the physical source-data contract.
  function bindXYUncertaintyOwner(component,key,adapter){
    component.getXYUncertaintyControlModel = (tabId,seriesKey = null) => {
      const session = adapter.resolveSession(tabId);
      if(!session || session.tabId !== tabId) return null;
      const schema = session.managers?.hot?.getSummarySourceSchema?.();
      if(!adapter.available(session,schema)) return null;
      const state = adapter.capture(session);
      const summary = schema && Shared.summaryData.normalizeDisplaySettings(state.summaryDisplay,schema.format);
      let display = summary?.metric === 'none' ? 'none' : state.uncertaintyDisplay;
      const individual = !summary && adapter.allowIndividual(session);
      if(!individual && ['individual','individual-means'].includes(display)) display = summary ? 'bars' : 'none';
      const options = [];
      if(individual){
        options.push({value:'individual',label:key === 'line' ? 'Individual values (replicates connected)' : 'Individual values'});
        if(key === 'line') options.push({value:'individual-means',label:'Individual values + connected means'});
      }
      options.push({value:'bars',label:'Error bars'});
      if(key === 'line') options.push({value:'band',label:'Shaded band'});
      options.push({value:'none',label:'No uncertainty'});
      if(display === 'mixed') options.push({value:'mixed',label:'Mixed (per series)',disabled:true});
      const metric = summary ? (summary.metric === 'none' ? 'entered' : summary.metric) : state.uncertaintyMetric;
      const metricOptions = summary
        ? Shared.summaryData.displayOptions(schema.format).filter(option=>option.value !== 'none')
        : Shared.datasetPresentation.XY_UNCERTAINTY_OPTIONS.filter(option=>option.value !== 'mixed' || metric === 'mixed');
      const mixedIntervals = !summary && display === 'mixed'
        && state.prismDatasetPresentation?.some(record => ['bars','band'].includes(
          Shared.datasetPresentation.xyUncertaintyDisplayForRecord(record,key)));
      const series = adapter.series?.(session,schema,state) || [];
      const globalModel = {display,metric,displayOptions:options,metricOptions,series,scope:'global',
        confidenceLevel:summary?.confidenceLevel ?? 0.95,
        configurableConfidence:!!summary,showMetric:['bars','band'].includes(display) || !!mixedIntervals,
        metricEffective:metric,displayEffective:display};
      if(seriesKey == null || seriesKey === 'global') return globalModel;
      const selected = series.find(entry=>entry.key===seriesKey);
      if(!selected) return null;
      const inheritedDisplay = selected.display;
      const inheritedMetric = selected.metric;
      const inheritedConfidence = selected.confidenceLevel ?? globalModel.confidenceLevel;
      const displayOptions = [{value:'inherit',label:`Inherit (${selected.displayLabel || inheritedDisplay})`},
        ...selected.displayOptions.map(option=>({...option}))];
      const selectedMetricOptions = [{value:'inherit',label:`Inherit (${selected.metricLabel || inheritedMetric})`},
        ...selected.metricOptions.map(option=>({...option}))];
      const effectiveDisplay = selected.displayOverride ?? inheritedDisplay;
      const effectiveMetric = selected.metricOverride ?? inheritedMetric;
      return {...globalModel,scope:seriesKey,display:selected.displayOverride ?? 'inherit',
        metric:selected.metricOverride ?? 'inherit',confidenceLevel:selected.confidenceOverride ?? inheritedConfidence,
        confidenceOverride:selected.confidenceOverride ?? null,displayOptions,metricOptions:selectedMetricOptions,
        displayEffective:effectiveDisplay,metricEffective:effectiveMetric,
        confidenceEffective:selected.confidenceOverride ?? inheritedConfidence,
        configurableConfidence:selected.configurableConfidence === true,
        showMetric:['bars','band'].includes(effectiveDisplay)};
    };
    component.setXYUncertaintyControls = (tabId,patch) => {
      const session = adapter.resolveSession(tabId);
      if(!session || global.Main?.session?.getActiveTab?.()?.id !== tabId) return false;
      const seriesKey = patch.datasetKey ?? null;
      if(seriesKey != null){
        const model = component.getXYUncertaintyControlModel(tabId,seriesKey);
        if(!model || !adapter.changeSeries) return false;
        const changes = {};
        if(patch.uncertaintyDisplay !== undefined){
          if(!model.displayOptions.some(option=>option.value===patch.uncertaintyDisplay&&!option.disabled)) return false;
          changes.uncertaintyDisplay = patch.uncertaintyDisplay === 'inherit' ? undefined : patch.uncertaintyDisplay;
        }
        if(patch.uncertaintyMetric !== undefined){
          if(!model.metricOptions.some(option=>option.value===patch.uncertaintyMetric&&!option.disabled)) return false;
          changes.uncertaintyMetric = patch.uncertaintyMetric === 'inherit' ? undefined : patch.uncertaintyMetric;
        }
        if(patch.confidenceLevel !== undefined){
          if(patch.confidenceLevel === 'inherit') changes.confidenceLevel = undefined;
          else if(Number.isFinite(patch.confidenceLevel)&&patch.confidenceLevel>0&&patch.confidenceLevel<1){
            changes.confidenceLevel = patch.confidenceLevel;
          }else return false;
        }
        return Object.keys(changes).length ? adapter.changeSeries(session,seriesKey,changes) : false;
      }
      const model = component.getXYUncertaintyControlModel(tabId);
      if(!model) return false;
      if(patch.uncertaintyDisplay !== undefined && !model.displayOptions.some(option=>option.value === patch.uncertaintyDisplay && !option.disabled)) return false;
      if(patch.uncertaintyMetric !== undefined && (patch.uncertaintyMetric === 'mixed' || !model.metricOptions.some(option=>option.value === patch.uncertaintyMetric))) return false;
      return adapter.change(session,patch);
    };
  }

  // The format panel and Graph controls share the same owner.
  function bindXYUncertaintyAppearance(component,key,adapter){
    component.getXYUncertaintyAppearance = tabId => {
      const owner=adapter.resolveSession(tabId);
      const model=component.getXYUncertaintyControlModel(tabId);
      return owner && model?.showMetric ? adapter.entries(owner,model) : [];
    };
    component.setXYUncertaintyAppearance = (tabId,scope,role,field,value) => {
      const owner=adapter.resolveSession(tabId);
      if(!owner || global.Main?.session?.getActiveTab?.()?.id!==tabId) return false;
      const entries=component.getXYUncertaintyAppearance(tabId);
      const selected=entries.filter(entry=>entry.role===role && (scope==='global'||entry.key===scope));
      if(!selected.length) return false;
      const allowed=role==='bars'?['errorBarColor','errorBarOpacity','errorBarWidth']:
        role==='band'&&key==='line'?['uncertaintyBandColor','uncertaintyBandOpacity']:[];
      if(!allowed.includes(field)) return false;
      if(field.endsWith('Color')){
        if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value)) return false;
      }else if(!Number.isFinite(value)||value<0||value>(field==='errorBarWidth'?10:1)) return false;
      const defaults={};
      let override=value;
      if(scope==='global'&&field==='errorBarWidth'){
        defaults.errorBarWidth=String(value);override=undefined;
      }else if(scope==='global'&&field==='uncertaintyBandOpacity'){
        defaults.uncertaintyBandTransparency=String(Math.round((1-value)*100));override=undefined;
      }
      return adapter.change(owner,Object.fromEntries(selected.map(entry=>[entry.key,{[field]:override}])),
        defaults,role==='bars'?'Error bar style':'Uncertainty band style');
    };
  }

  // One ordinary owner-scoped control, reusable by components whose data
  // renderers implement the shared composition plan.
  function syncSeriesLayeringPanel(host,{tabId,entries,readStyles,commit,isLive,initialKey}){
    if(!host?.isConnected || !isLive()) return false;
    let panel=host.querySelector(':scope > [data-series-layering-panel]');
    if(panel?.dataset.ownerTabId!==tabId){panel?.remove();panel=null;}
    const getModel=()=>{
      const values=entries();
      return {values,plan:Shared.datasetPresentation.seriesPaintPlan(values.map(entry=>entry.key),readStyles())};
    };
    const available=({values,plan})=>plan.editable && (values.length>1 || plan.mode==='series');
    if(!available(getModel())){panel?.remove();return false;}
    if(!panel){
      const parts=createSubPanel({panelClass:'additional-line-controls-panel',
        title:'Series layering',rowClass:'additional-line-controls-panel__row'});
      panel=parts.panel;
      panel.dataset.seriesLayeringPanel='1';panel.dataset.ownerTabId=tabId;
      parts.title.classList.add('additional-line-controls-panel__title');
      const field=(label,aria)=>{
        const control=Shared.formControls.createCustomizableSelect(doc);
        control.setAttribute('aria-label',aria);
        control.dataset.undoIgnore='1';control.dataset.sessionIgnoreDirty='1';
        const wrapper=createLabeledField({fieldClass:'additional-line-controls-panel__field',label,
          labelClass:'additional-line-controls-panel__field-label',control}).field;
        parts.row.appendChild(wrapper);
        return {control,wrapper};
      };
      const mode=field('Composition','Series composition');
      const scope=field('Dataset','Layering dataset');
      const position=field('Position','Dataset layer position');
      const options=(select,values,selected)=>{
        const signature=JSON.stringify(values);
        if(select.dataset.optionsSignature!==signature){
          select.options.length=0;
          for(const [value,label] of values){
            const option=doc.createElement('option');option.value=value;option.textContent=label;select.appendChild(option);
          }
          select.dataset.optionsSignature=signature;
        }
        select.value=selected;
      };
      options(mode.control,[['roles','By mark type'],['series','By series']],'roles');
      const live=()=>panel.isConnected&&isLive();
      let preferredKey=initialKey;
      panel.refreshSeriesLayering=()=>{
        if(!live()) return;
        const model=getModel();
        if(!available(model)){panel.remove();return;}
        const {values,plan}=model;
        mode.control.value=plan.mode;
        scope.wrapper.hidden = position.wrapper.hidden = plan.mode !== 'series';
        const selected=preferredKey||scope.control.value;
        preferredKey=null;
        const key=plan.keys.includes(selected)?selected:plan.keys[0];
        options(scope.control,values.map(entry=>[entry.key,entry.label]),key);
        options(position.control,plan.keys.map((_,index)=>[String(index),
          String(index+1)+(index===0?' (back)':index===plan.keys.length-1?' (front)':'')]),
          String(plan.keys.indexOf(key)));
      };
      const apply=change=>{
        if(!live()) return;
        const model=getModel();
        const changes=Shared.datasetPresentation.planSeriesPaintChange(model.values.map(entry=>entry.key),readStyles(),change);
        if(Object.keys(changes).length) commit(changes,'Series layering');
        panel.refreshSeriesLayering();
      };
      mode.control.addEventListener('change',()=>apply({mode:mode.control.value}));
      scope.control.addEventListener('change',()=>panel.refreshSeriesLayering());
      position.control.addEventListener('change',()=>apply({key:scope.control.value,position:Number(position.control.value)}));
      host.appendChild(panel);
    }
    panel.refreshSeriesLayering();
    return true;
  }

  // Ordinary regression appearance uses a single panel in both XY families.
  function syncXYRegressionOverlayPanel(host,config){
    const {owner,key,isLive}=config;
    if(!host?.isConnected || !isLive()) return false;
    let panel=host.querySelector(':scope > [data-xy-regression-overlay-panel]');
    if(panel && panel.regressionOwner!==owner){panel.remove();panel=null;}
    if(config.options().length<=1){panel?.remove();return false;}
    if(!panel){
      const parts=createSubPanel({panelClass:'additional-line-controls-panel '+key+'-overlay-inline-panel',
        title:'Overlay',rowClass:'additional-line-controls-panel__row'});
      panel=parts.panel;
      panel.dataset.xyRegressionOverlayPanel='1';
      panel.dataset.ownerTabId=owner.tabId;
      panel.regressionOwner=owner;
      parts.title.classList.add('additional-line-controls-panel__title');
      const ignore=node=>{node.dataset.undoIgnore='1';node.dataset.sessionIgnoreDirty='1';};
      const field=(label,control,suffix='',ribbonGroup,ribbonOrder)=>{
        const wrapper=createLabeledField({
          fieldClass:'additional-line-controls-panel__field'+(suffix?' additional-line-controls-panel__field--'+suffix:''),
          label,labelClass:'additional-line-controls-panel__field-label',control
        });
        if(ribbonGroup){
          wrapper.field.dataset.ribbonGroup=ribbonGroup;
          if(Number.isFinite(ribbonOrder)) wrapper.field.dataset.ribbonOrder=String(ribbonOrder);
        }
        parts.row.appendChild(wrapper.field);
        return wrapper;
      };
      const scope=doc.createElement('select');
      scope.className='additional-line-controls-panel__input additional-line-controls-panel__input--select';
      scope.setAttribute('aria-label','Regression overlay scope');ignore(scope);
      field('Scope',scope,'scope');
      const intervalScope=value=>config.labels(value).interval===true;
      const fillPaint=createBorderStyleControl({chipTitle:'Edit interval fill color',chipAriaLabel:'Interval fill color'});
      fillPaint.value.hidden=true;ignore(fillPaint.colorInput);
      const fillField=field('Fill color',fillPaint.control,'','fill',20);
      const fillVisible=doc.createElement('input');
      fillVisible.type='checkbox';fillVisible.setAttribute('aria-label','Show interval fill');ignore(fillVisible);
      const fillVisibleField=field('Show fill',fillVisible,'','fill',10);
      const boundaryMode=doc.createElement('select');
      boundaryMode.className=scope.className;
      boundaryMode.setAttribute('aria-label','Interval boundary geometry');ignore(boundaryMode);
      for(const [value,label] of [['off','None'],['perimeter','Perimeter'],['curves','Curves']]){
        const option=doc.createElement('option');option.value=value;option.textContent=label;boundaryMode.appendChild(option);
      }
      const boundaryModeField=field('Boundary',boundaryMode,'','boundary',10);
      const paint=createBorderStyleControl({chipTitle:'Edit color or thickness; use the mouse wheel to change thickness',
        chipAriaLabel:'Regression overlay style',colorInputClass:'shared-border-style-input additional-line-controls-panel__color-input',
        includeThicknessInput:true,thicknessInputAttrs:{min:'0',step:'0.5'}});
      ignore(paint.colorInput);ignore(paint.thicknessInput);
      paint.thicknessInput.setAttribute('aria-label','Regression overlay thickness');
      paint.control.appendChild(paint.thicknessInput);
      const styleField=field('Style',paint.control,'style','style',10);
      const pattern=createLinePatternField({fieldClass:'additional-line-controls-panel__field additional-line-controls-panel__field--pattern',
        label:'Pattern',labelClass:'additional-line-controls-panel__field-label',
        selectClass:'additional-line-controls-panel__input additional-line-controls-panel__input--select'});
      pattern.select.setAttribute('aria-label','Regression overlay pattern');ignore(pattern.select);
      pattern.field.dataset.ribbonGroup='style';
      pattern.field.dataset.ribbonOrder='20';
      parts.row.appendChild(pattern.field);
      const transparency=createTransparencyControl({wrapClass:'additional-line-controls-panel__range',
        inputClass:'additional-line-controls-panel__transparency-input',
        inputAttrs:{min:'0',max:'100',step:'1'},valueClass:'additional-line-controls-panel__range-value'});
      transparency.input.setAttribute('aria-label','Regression overlay transparency');ignore(transparency.input);
      const transparencyField=field('Transparency',transparency.wrap,'transparency','style',30);
      const boundaryTransparency=doc.createElement('input');
      Object.assign(boundaryTransparency,{type:'number',min:'0',max:'100',step:'1',placeholder:'Fill',
        className:'additional-line-controls-panel__input additional-line-controls-panel__input--small'});
      boundaryTransparency.setAttribute('aria-label','Boundary transparency');ignore(boundaryTransparency);
      boundaryTransparency.title='Leave blank to inherit fill transparency';
      const boundaryTransparencyField=field('Boundary transparency (%)',boundaryTransparency,'','boundary',40);
      const inheritColor=createButton({label:'Match fill',ariaLabel:'Inherit boundary color from fill'});
      ignore(inheritColor);styleField.field.appendChild(inheritColor);
      const live=()=>panel.isConnected&&isLive();
      const range=doc.createElement('select');
      range.className=scope.className;
      range.setAttribute('aria-label','Regression curve range');ignore(range);
      for(const [value,label] of [['default','Default'],['fitted','Fitted range'],['axis','Axis range'],['custom','Custom range']]){
        const option=doc.createElement('option');option.value=value;option.textContent=label;range.appendChild(option);
      }
      const rangeField=field('Curve range',range,'','range',10);
      const numeric=label=>{
        const input=doc.createElement('input');input.type='number';input.step='any';
        input.className='additional-line-controls-panel__input';
        input.setAttribute('aria-label',label);ignore(input);
        return input;
      };
      const from=numeric('Curve range minimum X'),to=numeric('Curve range maximum X');
      const fromField=field('From X',from,'','range',20),toField=field('To X',to,'','range',30);
      const apply=createButton({label:'Apply range',ariaLabel:'Apply regression curve range'});
      apply.dataset.ribbonRowRole='action';
      ignore(apply);parts.row.appendChild(apply);
      apply.dataset.ribbonGroup='range';
      apply.dataset.ribbonOrder='40';
      const syncRangeVisibility=()=>{
        const available=!!config.canEditDisplaySupport?.();
        rangeField.field.hidden=!available;
        const custom=available&&range.value==='custom';
        fromField.field.hidden=toField.field.hidden=apply.hidden=!custom;
        apply.disabled=!custom||!from.value.trim()||!to.value.trim()
          ||!Shared.chartStyle.normalizeXYRegressionDisplaySupport({mode:'custom',minX:from.valueAsNumber,maxX:to.valueAsNumber});
      };
      let rangeSignature;
      const syncRange=()=>{
        const saved=config.readDisplaySupport?.();
        const signature=JSON.stringify(saved||null);
        if(signature!==rangeSignature){
          rangeSignature=signature;
          range.value=saved?.mode||'default';
          from.value=saved?.mode==='custom'?String(saved.minX):'';
          to.value=saved?.mode==='custom'?String(saved.maxX):'';
        }
        syncRangeVisibility();
      };
      const commitRange=value=>{
        if(live()&&config.canEditDisplaySupport?.()) config.commitDisplaySupport(value);
        rangeSignature=undefined;
        syncRange();
      };
      range.addEventListener('change',()=>{
        if(!live()) return;
        if(range.value==='custom') syncRangeVisibility();
        else commitRange(range.value==='default'?null:{mode:range.value});
      });
      for(const input of [from,to]) input.addEventListener('input',syncRangeVisibility);
      apply.addEventListener('click',()=>{
        if(!apply.disabled) commitRange({mode:'custom',minX:from.valueAsNumber,maxX:to.valueAsNumber});
      });
      const updateChip=()=>{
        paint.preview.style.background=paint.colorInput.value;
        paint.value.textContent=(formatPxDisplayValue(paint.thicknessInput.value,paint.thicknessInput.step)||'0')+'px';
        transparency.value.textContent=transparency.input.value+'%';
      };
      panel.refreshRegressionOverlay=preferred=>{
        if(!live()) return false;
        const options=config.options();
        if(options.length<=1){panel.remove();return false;}
        const signature=JSON.stringify(options),selection=preferred||scope.value||config.scope();
        if(scope.dataset.optionsSignature!==signature){
          scope.options.length=0;
          for(const {value,label} of options){
            const option=doc.createElement('option');option.value=value;option.textContent=label;scope.appendChild(option);
          }
          scope.dataset.optionsSignature=signature;
        }
        scope.value=options.some(option=>option.value===selection)?selection:'global';
        const style=config.readStyle(scope.value),labels=config.labels(scope.value);
        if(!style) return false;
        const interval=intervalScope(scope.value);
        styleField.field.dataset.ribbonGroup=interval?'boundary':'style';
        styleField.field.dataset.ribbonOrder=interval?'20':'10';
        pattern.field.dataset.ribbonGroup=interval?'boundary':'style';
        pattern.field.dataset.ribbonOrder=interval?'30':'20';
        transparencyField.field.dataset.ribbonGroup=interval?'fill':'style';
        transparencyField.field.dataset.ribbonOrder='30';
        const hex=value=>/^#[0-9a-f]{3}$/i.test(value||'')?value.replace(/[^#]/g,c=>c+c)
          :/^#[0-9a-f]{6}$/i.test(value||'')?value:'#000000';
        styleField.label.textContent=interval?'Boundary style':labels.colorLabel;
        pattern.label.textContent=interval?'Boundary pattern':labels.patternLabel;
        transparencyField.label.textContent=interval?'Fill transparency':labels.transparencyLabel;
        for(const wrapper of [fillField,fillVisibleField,boundaryModeField,boundaryTransparencyField]){
          wrapper.field.hidden=!interval;
        }
        inheritColor.hidden=!interval;
        inheritColor.disabled=!style.boundaryColor||style.boundaryColor==='inherit';
        fillPaint.colorInput.value=hex(style.color);
        fillPaint.preview.style.background=fillPaint.colorInput.value;
        fillVisible.checked=style.fillVisible!==false;
        boundaryMode.value=style.boundaryVisible===false||Number(style.thickness)<=0?'off':style.boundaryMode||'perimeter';
        boundaryTransparency.value=style.boundaryTransparency==null?'':String(style.boundaryTransparency);
        paint.colorInput.value=hex(interval&&!inheritColor.disabled?style.boundaryColor:style.color);
        paint.thicknessInput.value=String(style.thickness);
        pattern.select.value=style.pattern;
        transparency.input.value=String(Math.round(style.transparency));
        syncRange();
        updateChip();
        return true;
      };
      const commit=(patch,selected=scope.value)=>{
        if(live()&&config.options().some(option=>option.value===selected)) config.commit(selected,patch);
        panel.refreshRegressionOverlay();
      };
      scope.addEventListener('change',()=>{
        if(!live()) return;
        config.setScope(scope.value);
        panel.refreshRegressionOverlay();
      });
      paint.colorInput.addEventListener('input',updateChip);
      const paintPatch=(selected,value)=>intervalScope(selected)?{boundaryColor:value}:{color:value};
      paint.colorInput.addEventListener('change',()=>commit(paintPatch(scope.value,paint.colorInput.value)));
      const commitInterval=(patch,selected=scope.value)=>{
        if(intervalScope(selected)) commit(patch,selected);
      };
      fillVisible.addEventListener('change',()=>commitInterval({fillVisible:fillVisible.checked}));
      fillPaint.colorInput.addEventListener('change',()=>commitInterval({color:fillPaint.colorInput.value}));
      fillPaint.chip.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();
        const selected=scope.value;
        if(!live()||!intervalScope(selected)) return;
        if(typeof Shared.openColorPicker!=='function'){fillPaint.colorInput.click();return;}
        Shared.openColorPicker({anchor:fillPaint.chip,color:fillPaint.colorInput.value,element:fillPaint.colorInput,
          onChange:value=>commitInterval({color:value},selected),
          onClose:()=>panel.refreshRegressionOverlay()});
      });
      boundaryMode.addEventListener('change',()=>{
        if(boundaryMode.value==='off') commitInterval({boundaryVisible:false});
        else {
          const style=config.readStyle(scope.value);
          commitInterval({boundaryMode:boundaryMode.value,boundaryVisible:true,...(style.thickness>0?{}:{thickness:1})});
        }
      });
      boundaryTransparency.addEventListener('change',()=>{
        const value=boundaryTransparency.valueAsNumber;
        if(!boundaryTransparency.value.trim()) commitInterval({boundaryTransparency:null});
        else if(Number.isFinite(value)&&value>=0&&value<=100) commitInterval({boundaryTransparency:value});
        else panel.refreshRegressionOverlay();
      });
      inheritColor.addEventListener('click',()=>commitInterval({boundaryColor:'inherit'}));
      paint.thicknessInput.addEventListener('input',updateChip);
      paint.thicknessInput.addEventListener('change',()=>{
        const value=Number(paint.thicknessInput.value);
        if(paint.thicknessInput.value.trim()&&Number.isFinite(value)&&value>=0) commit({thickness:value});
        else panel.refreshRegressionOverlay();
      });
      bindNumericWheelProxy(paint.chip,paint.thicknessInput);
      pattern.select.addEventListener('change',()=>commit({pattern:pattern.select.value}));
      transparency.input.addEventListener('input',updateChip);
      transparency.input.addEventListener('change',()=>commit({transparency:Number(transparency.input.value)}));
      paint.chip.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();
        if(!live()) return;
        if(typeof Shared.openColorPicker!=='function'){paint.colorInput.click();return;}
        const selected=scope.value;
        let cleanup=null;
        const picker=Shared.openColorPicker({anchor:paint.chip,color:paint.colorInput.value,element:paint.colorInput,
          onInput:value=>{if(live()&&scope.value===selected){paint.colorInput.value=value;updateChip();}},
          onChange:value=>commit(paintPatch(selected,value),selected),
          onClose:()=>{cleanup?.();panel.refreshRegressionOverlay();}
        });
        cleanup=attachColorPickerNumericSection(picker,{canonicalInput:paint.thicknessInput,
          title:config.labels(selected).thicknessLabel,ariaLabel:'Regression overlay thickness',
          sectionClass:'shared-color-picker__section--additional-line-style',
          clearSelector:'.shared-color-picker__section--additional-line-style'});
      });
      host.appendChild(panel);
    }
    const selected=config.initialScope;
    if(selected && config.options().some(option=>option.value===selected)) config.setScope(selected);
    return panel.refreshRegressionOverlay(selected||undefined);
  }

  function syncXYUncertaintyAppearancePanel(host,tabId,key){
    if(!host?.isConnected || !tabId || global.Main?.session?.getActiveTab?.()?.id!==tabId) return;
    let panel=host.querySelector(':scope > [data-xy-uncertainty-appearance]');
    const component=global.Components?.[key];
    if(!component?.getXYUncertaintyAppearance) return;
    if(panel?.dataset.ownerTabId!==tabId){panel?.remove();panel=null;}
    if(!panel){
      const parts=createSubPanel({panelClass:'additional-line-controls-panel '+key+'-uncertainty-inline-panel',
        title:'Uncertainty style',rowClass:'additional-line-controls-panel__row'});
      panel=parts.panel;
      panel.dataset.xyUncertaintyAppearance='1';panel.dataset.ownerTabId=tabId;
      parts.title.classList.add('additional-line-controls-panel__title');
      const field=(label,control,role)=>{
        const wrapper=createLabeledField({
          fieldClass:'additional-line-controls-panel__field',label,
          labelClass:'additional-line-controls-panel__field-label',control
        }).field;
        wrapper.dataset.ribbonGroup=role;
        return wrapper;
      };
      const ignore=node=>{node.dataset.undoIgnore='1';node.dataset.sessionIgnoreDirty='1';};
      const scope=Shared.formControls.createCustomizableSelect(doc);
      scope.setAttribute('aria-label','Uncertainty style scope');ignore(scope);
      const scopeField=field('Scope',scope,'scope');
      scopeField.classList.add('additional-line-controls-panel__field--scope');
      parts.row.appendChild(scopeField);
      const fields=[];
      const live=()=>panel.isConnected&&global.Main?.session?.getActiveTab?.()?.id===tabId;
      const commit=(role,name,value,selected=scope.value)=>{
        if(live()) component.setXYUncertaintyAppearance(tabId,selected,role,name,value);
        panel.refreshUncertaintyAppearance();
      };
      const addColor=(role,name,label,aria)=>{
        const paint=createBorderStyleControl({chipTitle:aria,chipAriaLabel:aria});
        paint.value.hidden=true;ignore(paint.colorInput);
        const wrapper=field(label,paint.control,role);parts.row.appendChild(wrapper);
        paint.colorInput.addEventListener('change',()=>commit(role,name,paint.colorInput.value));
        paint.chip.addEventListener('click',event=>{
          event.preventDefault();event.stopPropagation();
          const selected=scope.value;
          if(!live()) return;
          if(typeof Shared.openColorPicker==='function'){
            Shared.openColorPicker({anchor:paint.chip,color:paint.colorInput.value,element:paint.colorInput,
              onChange:value=>commit(role,name,value,selected)});
          }else paint.colorInput.click();
        });
        fields.push({role,wrapper,sync(values){
          const value=values[0].color;
          const mixed=values.some(p=>p.color!==value);
          paint.colorInput.value=/^#[0-9a-f]{6}$/i.test(value||'')?value:'#000000';
          paint.preview.style.background=mixed?'transparent':value;
          paint.chip.setAttribute('aria-label',mixed?aria+' (mixed)':aria);
        }});
      };
      const addNumber=(role,name,label,aria,max,read,convert)=>{
        const input=doc.createElement('input');
        Object.assign(input,{type:'number',min:'0',max:String(max),step:'any',
          className:'additional-line-controls-panel__input additional-line-controls-panel__input--small'});
        input.setAttribute('aria-label',aria);ignore(input);input.placeholder='Mixed';
        const wrapper=field(label,input,role);parts.row.appendChild(wrapper);
        input.addEventListener('change',()=>{
          const value=Number(input.value);
          if(input.value.trim()&&Number.isFinite(value)) commit(role,name,convert(Math.max(0,Math.min(max,value))));
          else panel.refreshUncertaintyAppearance();
        });
        fields.push({role,wrapper,sync(values){
          const value=read(values[0]);
          input.value=values.some(p=>read(p)!==value)?'':String(Number(value.toFixed(8)));
        }});
      };
      addColor('bars','errorBarColor','Color','Error bar color');
      addNumber('bars','errorBarWidth','Thickness','Error bar thickness',10,p=>p.width,v=>v);
      addNumber('bars','errorBarOpacity','Transparency (%)','Error bar transparency',100,p=>(1-p.opacity)*100,v=>1-v/100);
      if(key==='line'){
        addColor('band','uncertaintyBandColor','Band color','Uncertainty band color');
        addNumber('band','uncertaintyBandOpacity','Band transparency (%)','Uncertainty band transparency',100,p=>(1-p.opacity)*100,v=>1-v/100);
      }
      panel.refreshUncertaintyAppearance=()=>{
        if(!live()) return;
        const entries=component.getXYUncertaintyAppearance(tabId);
        const options=[{key:'global',label:'All datasets'},...entries.filter(entry=>['bars','band'].includes(entry.role))];
        const signature=JSON.stringify(options.map(({key,label})=>[key,label]));
        if(scope.dataset.optionsSignature!==signature){
          const previous=scope.value;scope.options.length=0;
          for(const entry of options){
            const option=doc.createElement('option');option.value=entry.key;option.textContent=entry.label;scope.appendChild(option);
          }
          scope.value=options.some(entry=>entry.key===previous)?previous:'global';
          scope.dataset.optionsSignature=signature;
        }
        const selected=scope.value==='global'?entries:entries.filter(entry=>entry.key===scope.value);
        panel.hidden=!selected.some(entry=>['bars','band'].includes(entry.role));
        fields.forEach(({role,wrapper,sync})=>{
          const values=selected.filter(entry=>entry.role===role).map(entry=>entry.paint);
          wrapper.hidden=!values.length;
          if(values.length) sync(values);
        });
      };
      scope.addEventListener('change',()=>panel.refreshUncertaintyAppearance());
      host.appendChild(panel);
    }
    panel.refreshUncertaintyAppearance();
  }

  function refreshXYUncertaintyControls(tab = global.Main?.session?.getActiveTab?.()){
    if(!tab || !['line','scatter'].includes(tab.type)) return;
    const root = Shared.workspaceTabs?.getMountedRoot?.(tab,tab.type);
    if(!root || root.dataset.workspaceTabId !== tab.id) return;
    const host = root.querySelector('[data-graph-selection-fieldset="1"]');
    if(!host) return;
    let row = host.querySelector('[data-xy-uncertainty-controls]');
    const component = global.Components?.[tab.type];
    const model = component?.getXYUncertaintyControlModel?.(tab.id);
    root.querySelectorAll('[data-xy-uncertainty-appearance]').forEach(panel=>panel.refreshUncertaintyAppearance?.());
    if(!model){if(row) row.hidden = true;return;}
    if(!row){
      row = doc.createElement('div');
      row.className = 'xy-uncertainty-controls';
      row.dataset.xyUncertaintyControls = '1';
      row.dataset.ownerTabId = tab.id;
      for(const [field,label,aria] of [['scope','Dataset','Uncertainty dataset'],['display','Display','Uncertainty display'],['metric','Uncertainty type','Uncertainty type'],['confidence','Confidence level','Confidence level']]){
        const select = Shared.formControls.createCustomizableSelect(doc);
        select.setAttribute('aria-label',aria);
        select.dataset.xyUncertaintyField = field;
        select.dataset.undoIgnore = '1';
        select.dataset.sessionIgnoreDirty = '1';
        const {field:wrapper} = createLabeledField({label,fieldClass:'xy-uncertainty-control',control:select});
        if(field === 'confidence') wrapper.dataset.summaryConfidenceLevel = '1';
        row.appendChild(wrapper);
        select.addEventListener('change',event=>{
          const active = global.Main?.session?.getActiveTab?.();
          if(!active || active.id !== row.dataset.ownerTabId || root.dataset.workspaceTabId !== active.id
            || Shared.componentLifecycle.resolveControlEventTabId(event,{tabId:active.id}) !== active.id) return;
          if(field === 'scope'){
            refreshXYUncertaintyControls(active);
            return;
          }
          const datasetKey=row.querySelector('[data-xy-uncertainty-field="scope"]')?.value;
          const patch = field === 'display' ? {uncertaintyDisplay:select.value}
            : field === 'metric' ? {uncertaintyMetric:select.value}
              : {confidenceLevel:select.value==='inherit'?'inherit':Number(select.value)};
          if(datasetKey && datasetKey !== 'global') patch.datasetKey=datasetKey;
          global.Components?.[active.type]?.setXYUncertaintyControls?.(active.id,patch);
          refreshXYUncertaintyControls(active);
        });
      }
      host.insertBefore(row,host.querySelector(':scope > .stats-figure-controls'));
    }
    const scope = row.querySelector('[data-xy-uncertainty-field="scope"]');
    const display = row.querySelector('[data-xy-uncertainty-field="display"]');
    const metric = row.querySelector('[data-xy-uncertainty-field="metric"]');
    const confidence = row.querySelector('[data-xy-uncertainty-field="confidence"]');
    const update = (select,options,value)=>{
      const signature = JSON.stringify(options);
      if(select.dataset.optionsSignature !== signature){
        select.options.length = 0;
        select.append(...options.map(option=>{
          const node = doc.createElement('option');
          node.value = String(option.value);node.textContent = option.label;
          node.disabled = option.disabled === true;
          return node;
        }));
        select.dataset.optionsSignature = signature;
      }
      select.value = String(value);
    };
    const scopeOptions=[{value:'global',label:'All datasets'},...model.series.map(item=>({value:item.key,label:item.label}))];
    update(scope,scopeOptions,scopeOptions.some(option=>option.value===scope.value)?scope.value:'global');
    const hasSeriesOverrides=model.series.some(item=>item.displayOverride!=null
      || item.metricOverride!=null || item.confidenceOverride!=null);
    const scopeVisible=model.series.length>1||hasSeriesOverrides;
    scope.closest('label').hidden = !scopeVisible;
    if(!scopeVisible) scope.value='global';
    const selectedModel=scope.value==='global'?model:component.getXYUncertaintyControlModel?.(tab.id,scope.value);
    if(!selectedModel){scope.value='global';refreshXYUncertaintyControls(tab);return;}
    update(display,selectedModel.displayOptions,selectedModel.display);
    update(metric,selectedModel.metricOptions.map(option=>({...option,disabled:option.disabled===true||option.value==='mixed'})),selectedModel.metric);
    metric.closest('label').hidden = !selectedModel.showMetric;
    const inherited=selectedModel.confidenceEffective ?? selectedModel.confidenceLevel;
    const levels = [...new Set([0.90,0.95,0.99,inherited])].sort((a,b)=>a-b);
    const confidenceOptions=scope.value==='global'
      ? levels.map(value=>({value,label:`${Number((value*100).toPrecision(12))}%`}))
      : [{value:'inherit',label:`Inherit (${Number((inherited*100).toPrecision(12))}%)`},
        ...levels.map(value=>({value,label:`${Number((value*100).toPrecision(12))}%`}))];
    update(confidence,confidenceOptions,scope.value!=='global'&&selectedModel.confidenceOverride==null
      ? 'inherit' : selectedModel.confidenceLevel);
    confidence.closest('label').hidden = !selectedModel.showMetric || selectedModel.metricEffective !== 'ci'
      || !selectedModel.configurableConfidence;
    row.hidden = false;
  }

  function commitUncertaintyChange({tabId, previous, next, apply, label = 'XY uncertainty'}){
    const workspace = global.Main?.session;
    const owner = workspace?.getActiveTab?.();
    const history = Shared.undoManager;
    if(!owner || !tabId || owner.id !== tabId || next === previous) return false;
    const identity = Shared.hot.getSourceIdentity(owner);
    const datasetId = owner.datasetId || null;
    const generation = workspace.workspaceState.documentGeneration;
    const current = () => workspace.getActiveTab() === owner
      && workspace.workspaceState.documentGeneration === generation
      && Shared.hot.getSourceIdentity(owner) === identity
      && (owner.datasetId || null) === datasetId;
    if(!current() || !apply(next)) return false;
    // A replaced source or inactive owner must not consume the history entry.
    const replay = value => current() && apply(value) ? true : history.BLOCKED;
    history?.record({tabId,label,undo:()=>replay(previous),redo:()=>replay(next)});
    return true;
  }

  function bindSummaryDisplayOwner(component, resolveSession){
    function resolve(tabId){
      if(typeof tabId !== 'string' || !tabId) return null;
      const session = resolveSession(tabId);
      const schema = session?.managers?.hot?.getSummarySourceSchema?.();
      return session?.tabId === tabId && schema ? { session, schema } : null;
    }
    component.getSummaryDisplaySettings = tabId => {
      const owner = resolve(tabId);
      return owner ? Shared.summaryData.normalizeDisplaySettings(owner.session.state.summaryDisplay, owner.schema.format) : null;
    };
    component.setSummaryDisplaySettings = (tabId, settings) => {
      const owner = resolve(tabId);
      const workspace = global.Main?.session;
      if(!owner || workspace?.getActiveTab?.()?.id !== tabId) return false;
      const next = Shared.summaryData.normalizeDisplaySettings(settings, owner.schema.format);
      const previous = component.getSummaryDisplaySettings(tabId);
      if(previous.metric === next.metric && previous.confidenceLevel === next.confidenceLevel) return false;
      function apply(value){
        const target = resolve(tabId);
        const tab = workspace.getActiveTab();
        if(!target || tab?.id !== tabId) return false;
        target.session.state.summaryDisplay = Shared.summaryData.normalizeDisplaySettings(value, target.schema.format);
        workspace.persistUserModifiedTabState(tab, { reason: 'summary-uncertainty-display' });
        refreshInputData(tab);
        component.draw({ tabId, reason: 'summary-uncertainty-display', force: true,
          invalidate: 'data', renderImpact: 'structural' });
        return true;
      }
      return commitUncertaintyChange({tabId,previous,next,apply,label:'Summary uncertainty display'});
    };
  }

  function refreshSummaryDisplay(root, tab){
    const format = tab.payload?.config?.inputData?.format;
    const anchor = root.querySelector('[data-graph-selection-fieldset="1"] > [data-summary-display-anchor="before"]');
    if(!anchor) return;
    const host = anchor.parentElement;
    let row = host.querySelector('[data-summary-display-control]');
    if(!format){ if(row) row.hidden = true; return; }
    const component = global.Components?.[tab.type];
    const current = component?.getSummaryDisplaySettings?.(tab.id);
    if(!current){ if(row) row.hidden = true; return; }
    if(!row){
      row = doc.createElement('div'); row.className = 'control summary-display-control';
      row.dataset.summaryDisplayControl = '1';
      const metric = doc.createElement('select'); metric.setAttribute('aria-label', 'Displayed uncertainty');
      const level = doc.createElement('select'); level.setAttribute('aria-label', 'Confidence level');
      for(const select of [metric, level]){
        select.dataset.undoIgnore = '1'; select.dataset.sessionIgnoreDirty = '1';
      }
      const metricField = createLabeledField({ label: 'Displayed uncertainty', control: metric });
      const levelField = createLabeledField({ label: 'Confidence level', control: level });
      levelField.field.dataset.summaryConfidenceLevel = '1';
      row.append(metricField.field, levelField.field);
      host.insertBefore(row, anchor);
      const change = event => {
        const active = global.Main?.session?.getActiveTab?.();
        if(!active || root.dataset.workspaceTabId !== active.id
          || Shared.componentLifecycle.resolveControlEventTabId(event, { tabId: active.id }) !== active.id) return;
        const ownerComponent = global.Components?.[active.type];
        if(!ownerComponent?.setSummaryDisplaySettings?.(active.id, { metric: metric.value, confidenceLevel: Number(level.value) })){
          refreshSummaryDisplay(root, active);
        }
      };
      metric.addEventListener('change', change); level.addEventListener('change', change);
    }
    const metric = row.querySelector('select[aria-label="Displayed uncertainty"]');
    const level = row.querySelector('select[aria-label="Confidence level"]');
    const updateOptions = (select, options, value) => {
      select.replaceChildren(...options.map(({ value, label }) => {
        const option = doc.createElement('option'); option.value = String(value); option.textContent = label; return option;
      }));
      select.value = String(value);
    };
    updateOptions(metric, Shared.summaryData.displayOptions(format), current.metric);
    const levels = [...new Set([0.90, 0.95, 0.99, current.confidenceLevel])].sort((a,b) => a-b);
    updateOptions(level, levels.map(value => ({ value, label: `${Number((value * 100).toPrecision(12))}%` })), current.confidenceLevel);
    level.closest('[data-summary-confidence-level]').hidden = current.metric !== 'ci';
    metric.title = ['ci', 'sem', 'sd'].includes(current.metric)
      ? 'Calculated from the entered mean and uncertainty. Records without a valid N ≥ 2 have no displayed interval.' : '';
    row.hidden = false;
  }

  function syncPanelVisibilityControls(toolbar, tab){
    if(!toolbar?.querySelectorAll || !tab?.type) return 0;
    const preference = global.Main?.session?.readPanelVisibility?.(tab) || { graph: true, statistics: true };
    const availability = Shared.componentLayout?.getPanelVisibility?.(tab) || { statisticsAvailable: true };
    let count = 0;
    toolbar.querySelectorAll('button[data-panel-visibility-toggle]').forEach(button => {
      const panel = button.dataset.panelVisibilityToggle;
      if(panel !== 'graph' && panel !== 'statistics') return;
      const pressed = panel === 'graph' ? preference.graph !== false : preference.statistics !== false;
      const unavailable = panel === 'statistics' && availability.statisticsAvailable === false;
      const action = panel === 'graph'
        ? (pressed ? 'Hide graph' : 'Show graph')
        : (pressed ? 'Hide statistics' : 'Show statistics');
      button.setAttribute('aria-pressed', String(pressed));
      button.disabled = unavailable;
      button.title = unavailable ? 'Statistics are unavailable for this summary layout.' : action;
      button.dataset.tooltip = button.title;
      count += 1;
    });
    return count;
  }

  function refreshPanelVisibility(tab){
    const owner = tab || global.Main?.session?.getActiveTab?.() || null;
    if(!owner?.type || owner.isWelcome) return false;
    const root = Shared.workspaceTabs?.getMountedRoot?.(owner, owner.type);
    const toolbar = root?.querySelector?.('.workspace-toolbar');
    return toolbar ? syncPanelVisibilityControls(toolbar, owner) > 0 : false;
  }

  function refreshInputData(tab){
    const root = Shared.workspaceTabs?.getMountedRoot?.(tab, tab?.type);
    if(!root || root.dataset.workspaceTabId !== tab?.id) return;
    const typed = tab.payload?.config?.inputData !== undefined;
    root.toggleAttribute('data-entered-summary', typed);
    root.toggleAttribute('data-summary-mean-inference', typed
      && Shared.summaryData.supportsIndependentMeanInference(tab.type, tab.payload.config.inputData));
    const summaryRegression = typed && Shared.summaryData.supportsXYMeanRegression(tab.type, tab.payload.config.inputData);
    root.toggleAttribute('data-summary-xy-regression', summaryRegression);
    Shared.componentLayout?.syncPanelVisibility?.(tab);
    syncPanelVisibilityControls(root.querySelector('.workspace-toolbar'), tab);
    if(['line', 'scatter'].includes(tab.type)){
      for(const option of root.querySelectorAll(`#${tab.type}RegressionMode option`)){
        const unsupported = summaryRegression && !Shared.regressionTools.supportsSummaryRegression(option.value);
        option.disabled = unsupported;
        option.hidden = unsupported && !option.selected;
        if(option.value !== 'doseResponse4pl' && Shared.regressionTools.summaryRegressionUsesLogConcentration(option.value)){
          // The text remains the ordinary (raw) model label; label is a
          // projection of the mounted typed source, restored on raw activation.
          if(summaryRegression) option.label = `${option.textContent} (log10 X)`;
          else option.removeAttribute('label');
        }
      }
    }
    const toolbar = root.querySelector('.workspace-toolbar');
    if(toolbar && !summaryInputPanels.has(toolbar)) mountSummaryInputControls(toolbar);
    summaryInputPanels.get(toolbar)?.refresh();
    refreshTransformControls(toolbar?.querySelector(TRANSFORM_SECTION_SELECTOR));
    if(['line','scatter'].includes(tab.type)) refreshXYUncertaintyControls(tab);
    else refreshSummaryDisplay(root, tab);
    if(tab.type === 'box'){
      for(const option of root.querySelectorAll('#boxGraphType option')){
        option.hidden = option.disabled = typed && !['bar', 'point'].includes(option.value);
      }
      const stacked = root.querySelector('#boxLayoutMode option[value="stacked"]');
      if(stacked) stacked.hidden = typed;
    }
  }

  function createBorderStyleControl(options){
    if(!doc){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const control = doc.createElement('div');
    control.className = String(config.controlClass || 'shared-border-style-control').trim();

    const chip = doc.createElement('button');
    chip.type = 'button';
    chip.className = String(config.chipClass || 'shared-border-style-chip').trim();
    if(config.chipTitle){
      chip.title = String(config.chipTitle);
    }
    const chipAriaLabel = config.chipAriaLabel || null;
    if(chipAriaLabel){
      chip.setAttribute('aria-label', String(chipAriaLabel));
    }

    const preview = doc.createElement('span');
    preview.className = String(config.previewClass || 'shared-border-style-chip-preview').trim();
    const value = doc.createElement('span');
    value.className = String(config.valueClass || 'shared-border-style-chip-value').trim();
    chip.appendChild(preview);
    chip.appendChild(value);
    control.appendChild(chip);

    let thicknessInput = null;
    if(config.includeThicknessInput){
      thicknessInput = doc.createElement('input');
      thicknessInput.type = 'number';
      thicknessInput.className = String(config.thicknessInputClass || '').trim();
      if(config.thicknessInputHidden !== false){
        thicknessInput.hidden = true;
      }
      const thicknessAttrs = config.thicknessInputAttrs && typeof config.thicknessInputAttrs === 'object'
        ? config.thicknessInputAttrs
        : {};
      Object.keys(thicknessAttrs).forEach(key => {
        const valueAttr = thicknessAttrs[key];
        if(valueAttr === undefined || valueAttr === null){ return; }
        if(key in thicknessInput && key !== 'className'){
          try{
            thicknessInput[key] = valueAttr;
            return;
          }catch(err){}
        }
        thicknessInput.setAttribute(key, String(valueAttr));
      });
    }

    const colorInput = doc.createElement('input');
    colorInput.type = 'color';
    colorInput.className = String(config.colorInputClass || 'shared-border-style-input').trim();
    const colorAttrs = config.colorInputAttrs && typeof config.colorInputAttrs === 'object'
      ? config.colorInputAttrs
      : {};
    Object.keys(colorAttrs).forEach(key => {
      const valueAttr = colorAttrs[key];
      if(valueAttr === undefined || valueAttr === null){ return; }
      if(key in colorInput && key !== 'className'){
        try{
          colorInput[key] = valueAttr;
          return;
        }catch(err){}
      }
      colorInput.setAttribute(key, String(valueAttr));
    });
    if(config.colorValue !== undefined && config.colorValue !== null){
      colorInput.value = String(config.colorValue);
    }

    control.appendChild(colorInput);
    return { control, chip, preview, value, colorInput, thicknessInput };
  }

  function createTransparencyControl(options){
    if(!doc){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const wrap = doc.createElement('div');
    wrap.className = String(config.wrapClass || '').trim();

    const input = doc.createElement('input');
    input.type = 'range';
    input.className = String(config.inputClass || '').trim();
    const inputAttrs = config.inputAttrs && typeof config.inputAttrs === 'object'
      ? config.inputAttrs
      : {};
    Object.keys(inputAttrs).forEach(key => {
      const valueAttr = inputAttrs[key];
      if(valueAttr === undefined || valueAttr === null){ return; }
      if(key in input && key !== 'className'){
        try{
          input[key] = valueAttr;
          return;
        }catch(err){}
      }
      input.setAttribute(key, String(valueAttr));
    });

    const value = doc.createElement(config.valueTag || 'span');
    value.className = String(config.valueClass || '').trim();
    value.textContent = config.valueText == null ? '' : String(config.valueText);

    wrap.appendChild(input);
    wrap.appendChild(value);
    return { wrap, input, value };
  }

  function attachColorPickerNumericSection(overlayEl, options){
    if(!overlayEl){ return () => {}; }
    const config = options && typeof options === 'object' ? options : {};
    const canonicalInput = config.canonicalInput || null;
    const ownerDoc = overlayEl.ownerDocument || doc;
    if(!ownerDoc || !canonicalInput){ return () => {}; }

    const clearSelector = String(config.clearSelector || '').trim();
    if(clearSelector && typeof overlayEl.querySelectorAll === 'function'){
      overlayEl.querySelectorAll(clearSelector).forEach(node => node.remove());
    }

    const resolveInputAttribute = (name, fallback) => {
      if(typeof canonicalInput.hasAttribute === 'function' && canonicalInput.hasAttribute(name)){
        return canonicalInput.getAttribute(name) || '';
      }
      if(Object.prototype.hasOwnProperty.call(config, name)){
        return config[name] == null ? '' : String(config[name]);
      }
      return fallback;
    };

    const section = ownerDoc.createElement('section');
    const extraSectionClass = String(config.sectionClass || '').trim();
    section.className = `shared-color-picker__section shared-color-picker__section--scatter-style${extraSectionClass ? ` ${extraSectionClass}` : ''}`;

    const title = ownerDoc.createElement('div');
    title.className = 'shared-color-picker__section-title';
    title.textContent = String(config.title || 'Thickness');
    section.appendChild(title);

    const row = ownerDoc.createElement('div');
    row.className = 'shared-color-picker__scatter-style-row shared-color-picker__scatter-style-row--single';
    const field = ownerDoc.createElement('label');
    field.className = 'shared-color-picker__scatter-style-field';
    const input = ownerDoc.createElement('input');
    input.className = 'shared-color-picker__scatter-style-input';
    input.type = 'number';
    const dimension=Shared.chartStyle?.dimensionField?.mirror(input,canonicalInput)===true;
    input.title = resolveInputAttribute('title', '');
    const min = resolveInputAttribute('min', '0');
    const max = resolveInputAttribute('max', '10');
    const step = resolveInputAttribute('step', '0.25');
    if(min){ input.setAttribute('min', min); }
    if(max){ input.setAttribute('max', max); }
    if(step){ input.setAttribute('step', step); }
    const rawValue = dimension ? canonicalInput.value : canonicalInput.value || String(config.value ?? '0');
    const formattedValue = dimension ? String(rawValue) : formatPxDisplayValue(rawValue, step);
    input.value = formattedValue || String(rawValue);
    const wheelStep = canonicalInput.dataset?.wheelStep || config.wheelStep;
    if(wheelStep){ input.dataset.wheelStep = String(wheelStep); }
    input.setAttribute('aria-label', String(config.ariaLabel || config.title || 'Thickness'));

    const mirrorCleanup = bindNumericInputMirror(input, canonicalInput);
    field.appendChild(input);
    row.appendChild(field);
    section.appendChild(row);
    const insertAfterSelector = String(config.insertAfterSelector || '').trim();
    const insertAfter = insertAfterSelector && typeof overlayEl.querySelector === 'function'
      ? overlayEl.querySelector(insertAfterSelector)
      : null;
    if(insertAfter && insertAfter.parentNode === overlayEl){
      insertAfter.insertAdjacentElement('afterend', section);
    }else{
      overlayEl.insertBefore(section, overlayEl.firstChild || null);
    }

    return () => {
      mirrorCleanup();
      if(section.parentNode){
        section.parentNode.removeChild(section);
      }
    };
  }

  function createLinePatternField(options){
    if(!doc){ return null; }
    const config = options && typeof options === 'object' ? options : {};
    const select = doc.createElement('select');
    select.className = String(config.selectClass || '').trim();
    const selectAttrs = config.selectAttrs && typeof config.selectAttrs === 'object'
      ? config.selectAttrs
      : {};
    Object.keys(selectAttrs).forEach(key => {
      const valueAttr = selectAttrs[key];
      if(valueAttr === undefined || valueAttr === null){ return; }
      if(key in select && key !== 'className'){
        try{
          select[key] = valueAttr;
          return;
        }catch(err){}
      }
      select.setAttribute(key, String(valueAttr));
    });

    const patternOptions = Array.isArray(config.options) && config.options.length
      ? config.options
      : [
          { value: 'solid', label: config.solidLabel || 'Solid' },
          { value: 'dashed', label: 'Dashed' },
          { value: 'dotted', label: 'Dotted' }
        ];
    patternOptions.forEach(optionConfig => {
      if(!optionConfig || typeof optionConfig !== 'object'){ return; }
      const option = doc.createElement('option');
      option.value = String(optionConfig.value || '');
      option.textContent = optionConfig.label == null ? option.value : String(optionConfig.label);
      select.appendChild(option);
    });

    const fieldParts = createLabeledField({
      tagName: config.fieldTag || 'label',
      fieldClass: config.fieldClass,
      label: config.label,
      labelClass: config.labelClass,
      labelTag: config.labelTag || 'span',
      control: select
    });
    if(!fieldParts || !fieldParts.field){
      return null;
    }
    return {
      field: fieldParts.field,
      label: fieldParts.label,
      select
    };
  }

  function createButton(config){
    if(!config || !doc){ return null; }
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'workspace-toolbar__button';
    if(Array.isArray(config.classes) && config.classes.length){
      button.className += ' ' + config.classes.filter(Boolean).join(' ');
    }
    if(config.id){ button.id = config.id; }
    const ariaLabel = config.ariaLabel || config.label || null;
    if(ariaLabel){ button.setAttribute('aria-label', ariaLabel); }
    if(typeof config.pressed === 'boolean'){ button.setAttribute('aria-pressed', String(config.pressed)); }
    if(config.ariaHasPopup){ button.setAttribute('aria-haspopup', String(config.ariaHasPopup)); }
    const importTooltip = config.icon === 'import' ? getTableImportTooltip() : null;
    const tooltip = config.tooltip;
    if(config.title || tooltip || importTooltip){ button.title = config.title || tooltip || importTooltip; }
    if(config.disabled){ button.disabled = true; }
    if(config.hidden){ button.hidden = true; }
    if(config.dataset){
      Object.keys(config.dataset).forEach(key => {
        const value = config.dataset[key];
        if(value !== undefined && value !== null){
          button.dataset[key] = String(value);
        }
      });
    }
    if(tooltip){
      button.dataset.tooltip = tooltip;
    }

    const iconWrap = doc.createElement('span');
    iconWrap.className = 'workspace-toolbar__icon';
    const svg = config.icon ? createSvgIcon(config.icon) : null;
    if(svg){ iconWrap.appendChild(svg); }
    button.appendChild(iconWrap);

    if(config.label){
      const label = doc.createElement('span');
      label.className = 'workspace-toolbar__label';
      label.textContent = config.label;
      button.appendChild(label);
    }

    if(config.dataset && config.dataset.transformOption){
      button.dataset.transformOption = String(config.dataset.transformOption);
      button.dataset.transformSelected = '0';
      const check = doc.createElement('input');
      check.type = 'checkbox';
      check.className = 'workspace-toolbar__transform-option-check';
      check.tabIndex = -1;
      check.setAttribute('aria-hidden', 'true');
      check.disabled = true;
      button.appendChild(check);
    }

    return button;
  }

  function createMenuButton(config){
    if(!config || !doc){ return null; }
    const menuId = config.id || `menu-${Math.random().toString(36).slice(2)}`;
    const wrapper = doc.createElement('div');
    wrapper.className = 'workspace-toolbar__menu';
    wrapper.dataset.menuId = menuId;
    const triggerConfig = Object.assign({}, config, {
      classes: (config.classes || []).concat('workspace-toolbar__button--menu')
    });
    const trigger = createButton(triggerConfig);
    if(trigger){
      trigger.dataset.menuId = menuId;
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('data-menu-id', menuId);
      wrapper.appendChild(trigger);
    }
    const list = doc.createElement('div');
    list.className = 'workspace-toolbar__menu-list';
    list.setAttribute('role', 'menu');
    list.id = `${menuId}Menu`;
    (config.menuItems || []).forEach(item => {
      if(!item){ return; }
      const option = doc.createElement('button');
      option.type = 'button';
      option.className = 'workspace-toolbar__menu-item';
      option.setAttribute('role', 'menuitem');
      option.tabIndex = -1;
      if(item.id){ option.id = item.id; }
      if(item.label){ option.textContent = item.label; }
      if(item.title){ option.title = item.title; }
      const itemAria = item.ariaLabel || null;
      if(itemAria){ option.setAttribute('aria-label', itemAria); }
      if(item.dataset){
        Object.keys(item.dataset).forEach(key => {
          const value = item.dataset[key];
          if(value !== undefined && value !== null){
            option.dataset[key] = String(value);
          }
        });
      }
      list.appendChild(option);
    });
    if(list.children.length){
      if(trigger){
        trigger.setAttribute('aria-controls', list.id);
      }
      wrapper.appendChild(list);
    }
    return wrapper;
  }

  function createCheckboxItem(config){
    if(!config || !doc){ return null; }
    const wrap = doc.createElement('label');
    wrap.className = 'workspace-toolbar__checkbox workspace-toolbar__checkbox--toolbar';
    if(Array.isArray(config.classes) && config.classes.length){
      wrap.className += ' ' + config.classes.filter(Boolean).join(' ');
    }
    if(config.title){
      wrap.title = config.title;
    }

    const input = doc.createElement('input');
    input.type = 'checkbox';
    if(config.id){ input.id = config.id; }
    if(config.name){ input.name = config.name; }
    if(config.checked){ input.checked = true; }
    if(config.dataset){
      Object.keys(config.dataset).forEach(key => {
        const value = config.dataset[key];
        if(value !== undefined && value !== null){
          input.dataset[key] = String(value);
        }
      });
    }
    wrap.appendChild(input);

    const label = doc.createElement('span');
    label.className = 'workspace-toolbar__checkbox-label';
    label.textContent = config.label || '';
    wrap.appendChild(label);
    return wrap;
  }

  function getMenuWrapper(trigger){
    if(!trigger){ return null; }
    return trigger.closest(MENU_WRAPPER_SELECTOR);
  }

  function getMenuItems(wrapper){
    return wrapper ? Array.from(wrapper.querySelectorAll('.workspace-toolbar__menu-item:not([disabled])')) : [];
  }

  function focusMenuItem(wrapper, requestedIndex){
    const items = getMenuItems(wrapper);
    if(!items.length){ return false; }
    const rawIndex = Number.isFinite(Number(requestedIndex)) ? Number(requestedIndex) : 0;
    const index = (rawIndex % items.length + items.length) % items.length;
    const item = items[index];
    if(!item){ return false; }
    try{
      item.focus({ preventScroll: true });
    }catch(_err){
      item.focus();
    }
    return doc?.activeElement === item;
  }

  function closeMenu(wrapper, options = {}){
    if(!wrapper){ return; }
    const list = wrapper.querySelector('.workspace-toolbar__menu-list');
    clearToolbarFloatingPopup(list);
    wrapper.classList.remove(MENU_OPEN_CLASS);
    const trigger = wrapper.querySelector(MENU_TRIGGER_SELECTOR);
    if(trigger){ trigger.setAttribute('aria-expanded', 'false'); }
    if(options.restoreFocus && trigger){
      try{
        trigger.focus({ preventScroll: true });
      }catch(_err){
        trigger.focus();
      }
    }
  }

  function closeAllMenus(except, options = {}){
    if(!doc){ return; }
    doc.querySelectorAll(`${MENU_WRAPPER_SELECTOR}.${MENU_OPEN_CLASS}`).forEach(wrapper => {
      if(wrapper !== except){
        closeMenu(wrapper, options);
      }
    });
  }

  function closeTransientUiForRoot(root){
    if(!root?.querySelectorAll){ return 0; }
    const selector = `${MENU_WRAPPER_SELECTOR}.${MENU_OPEN_CLASS}`;
    const openMenus = [];
    if(root.matches?.(selector)){
      openMenus.push(root);
    }
    root.querySelectorAll(selector).forEach(wrapper => openMenus.push(wrapper));
    openMenus.forEach(wrapper => closeMenu(wrapper));
    return openMenus.length;
  }

  function openMenu(trigger, options = {}){
    if(!trigger){ return; }
    const wrapper = getMenuWrapper(trigger);
    if(!wrapper){ return; }
    closeAllMenus(wrapper);
    wrapper.classList.add(MENU_OPEN_CLASS);
    trigger.setAttribute('aria-expanded', 'true');
    const list = wrapper.querySelector('.workspace-toolbar__menu-list');
    if(list){
      positionToolbarFloatingPopup(list, trigger, {
        align: 'start',
        offset: 6,
        minWidth: 180
      });
    }
    if(options.focus !== false){
      const items = getMenuItems(wrapper);
      const focusIndex = options.focus === 'last' ? items.length - 1 : 0;
      focusMenuItem(wrapper, focusIndex);
    }
  }

  function toggleMenu(trigger){
    if(!trigger){ return; }
    const wrapper = getMenuWrapper(trigger);
    if(!wrapper){ return; }
    if(wrapper.classList.contains(MENU_OPEN_CLASS)){
      closeMenu(wrapper);
    } else {
      openMenu(trigger);
    }
  }

  function handleToolbarMenuClick(event){
    if(!doc){ return; }
    const trigger = event.target.closest('.workspace-toolbar__button--menu');
    if(trigger){
      event.preventDefault();
      toggleMenu(trigger);
      return;
    }
    const menuItem = event.target.closest('.workspace-toolbar__menu-item');
    if(menuItem){
      closeAllMenus();
      return;
    }
    if(!event.target.closest(MENU_WRAPPER_SELECTOR)){
      closeAllMenus();
    }
  }

  function handleToolbarMenuKeydown(event){
    if(!doc){ return; }
    if(event.key === 'Escape'){
      const wrapper = event.target.closest?.(`${MENU_WRAPPER_SELECTOR}.${MENU_OPEN_CLASS}`) || null;
      if(wrapper){
        event.preventDefault();
        closeMenu(wrapper, { restoreFocus: true });
      }else{
        closeAllMenus();
      }
      return;
    }
    const trigger = event.target.closest('.workspace-toolbar__button--menu');
    if(trigger && (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp')){
      event.preventDefault();
      openMenu(trigger, { focus: event.key === 'ArrowUp' ? 'last' : 'first' });
      return;
    }
    const menuItem = event.target.closest('.workspace-toolbar__menu-item');
    const wrapper = menuItem?.closest?.(`${MENU_WRAPPER_SELECTOR}.${MENU_OPEN_CLASS}`) || null;
    if(menuItem && wrapper){
      const items = getMenuItems(wrapper);
      const currentIndex = items.indexOf(menuItem);
      if(event.key === 'ArrowDown'){
        event.preventDefault();
        focusMenuItem(wrapper, currentIndex + 1);
      }else if(event.key === 'ArrowUp'){
        event.preventDefault();
        focusMenuItem(wrapper, currentIndex - 1);
      }else if(event.key === 'Home'){
        event.preventDefault();
        focusMenuItem(wrapper, 0);
      }else if(event.key === 'End'){
        event.preventDefault();
        focusMenuItem(wrapper, items.length - 1);
      }
    }
    if(event.key === 'Tab'){
      global.setTimeout?.(() => {
        if(!doc.activeElement || !doc.activeElement.closest(MENU_WRAPPER_SELECTOR)){
          closeAllMenus();
        }
      }, 0);
    }
  }

  function handleToolbarMenuFocus(event){
    if(!event?.target){ return; }
    if(!event.target.closest(MENU_WRAPPER_SELECTOR)){
      closeAllMenus();
    }
  }

  function ensureMenuHandlers(){
    if(menuHandlersBound || !doc){ return; }
    doc.addEventListener('click', handleToolbarMenuClick);
    doc.addEventListener('keydown', handleToolbarMenuKeydown, true);
    doc.addEventListener('focusin', handleToolbarMenuFocus);
    menuHandlersBound = true;
  }

  function ensureTransformHandlers(){
    if(transformHandlersBound || !doc){ return; }
    doc.addEventListener('click', handleTransformToolbarClick, true);
    doc.addEventListener('change', handleTransformToolbarChange, true);
    doc.addEventListener('change', handleXColumnFormatChange);
    doc.addEventListener('keydown', handleTransformToolbarKeydown, true);
    transformHandlersBound = true;
  }

  function handleToolbarSectionTabClickCapture(event){
    const target = event?.target;
    if(!target || typeof target.closest !== 'function'){
      return;
    }
    const tab = target.closest('.workspace-toolbar__tab[data-toolbar-section-target]');
    if(!tab || tab.disabled){
      return;
    }
    const toolbar = tab.closest?.('.workspace-toolbar') || null;
    const targetId = String(tab.dataset.toolbarSectionTarget || '').trim();
    if(!toolbar || !targetId){
      return;
    }
    collapseToolbarContextHosts(toolbar, targetId);
    setToolbarActiveSection(toolbar, targetId, { manual: true, clearContext: true });
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function ensureSectionTabHandlers(){
    if(sectionTabHandlersBound || !doc){ return; }
    doc.addEventListener('click', handleToolbarSectionTabClickCapture, true);
    sectionTabHandlersBound = true;
  }

  function findGeneralSectionId(toolbar){
    if(!toolbar){ return ''; }
    const tabs = Array.from(toolbar.querySelectorAll('.workspace-toolbar__tab[data-toolbar-section-target]'));
    if(!tabs.length){
      return '';
    }
    const generalTab = tabs.find(tab => {
      const label = String(tab.textContent || '').trim().toLowerCase();
      return label === 'general' || label === 'file';
    });
    return String(generalTab?.dataset?.toolbarSectionTarget || tabs[0]?.dataset?.toolbarSectionTarget || '').trim();
  }

  function resolveToolbarFromClickTarget(target){
    if(!doc || !target || typeof target.closest !== 'function'){
      return null;
    }
    const page = target.closest('.workspace-page:not([hidden])')
      || doc.querySelector('.workspace-page:not([hidden])');
    if(!page){
      return null;
    }
    return page.querySelector('.workspace-page__topbar[data-toolbar] .workspace-toolbar');
  }

  function shouldFallbackToGeneralOnClick(target){
    if(!target || typeof target.closest !== 'function'){
      return false;
    }
    if(target.closest(GENERAL_FALLBACK_IGNORE_SELECTOR)){
      return false;
    }
    const svgRoot = target.closest('.svgbox svg');
    if(svgRoot){
      return target === svgRoot;
    }
    return !!target.closest('.workspace-page:not([hidden])');
  }

  function handleGeneralToolbarFallbackClick(event){
    if(!doc){ return; }
    const target = event?.target;
    if(!target || typeof target.closest !== 'function'){
      return;
    }
    if(event.defaultPrevented){
      return;
    }
    const toolbar = resolveToolbarFromClickTarget(target);
    if(toolbar && typeof Shared.isColorPickerOpenFor === 'function' && Shared.isColorPickerOpenFor(toolbar)){
      return;
    }
    if(!shouldFallbackToGeneralOnClick(target)){
      return;
    }
    if(!toolbar){
      return;
    }
    const sectionId = findGeneralSectionId(toolbar);
    if(!sectionId){
      return;
    }
    const activeSectionId = String(toolbar.dataset.toolbarActiveSection || '').trim();
    if(activeSectionId === sectionId && !toolbar.querySelector('.font-toolbar-host.font-toolbar-host--visible')){
      return;
    }
    collapseToolbarContextHosts(toolbar, sectionId);
    setToolbarActiveSection(toolbar, sectionId, { manual: true, clearContext: true });
    logDebug('fallback to general section after non-action click', {
      toolbarKey: toolbar.dataset.toolbarKey || '',
      sectionId
    });
  }

  function ensureGeneralFallbackHandlers(){
    if(generalFallbackHandlersBound || !doc){
      return;
    }
    doc.addEventListener('click', handleGeneralToolbarFallbackClick);
    generalFallbackHandlersBound = true;
  }

  function createFormControl(control){
    if(!control || !doc){ return null; }
    const wrapper = doc.createElement('label');
    let className = 'workspace-toolbar__input';
    if(Array.isArray(control.classes)){
      className += ' ' + control.classes.filter(Boolean).join(' ');
    }
    wrapper.className = className;

    if(control.label){
      const label = doc.createElement('span');
      label.className = 'workspace-toolbar__input-label';
      label.textContent = control.label;
      wrapper.appendChild(label);
    }

    if(control.type === 'select'){
      const select = doc.createElement('select');
      if(control.id){ select.id = control.id; }
      if(control.name){ select.name = control.name; }
      if(control.attributes){
        Object.keys(control.attributes).forEach(key => {
          select.setAttribute(key, control.attributes[key]);
        });
      }
      if(Array.isArray(control.options)){
        control.options.forEach(optionConfig => {
          const option = doc.createElement('option');
          option.value = optionConfig.value;
          option.textContent = optionConfig.label;
          if(optionConfig.selected){ option.selected = true; }
          select.appendChild(option);
        });
      }
      wrapper.appendChild(select);
      return wrapper;
    }

    const input = doc.createElement('input');
    input.type = control.inputType || 'text';
    if(control.id){ input.id = control.id; }
    if(control.name){ input.name = control.name; }
    if(control.value !== undefined){ input.value = control.value; }
    if(control.attributes){
      Object.keys(control.attributes).forEach(key => {
        input.setAttribute(key, control.attributes[key]);
      });
    }
    wrapper.appendChild(input);
    return wrapper;
  }

  function createDockSection(section){
    if(!doc){ return null; }
    const sectionEl = doc.createElement('div');
    sectionEl.className = 'workspace-toolbar__section workspace-toolbar__section--dock';
    sectionEl.setAttribute('role', 'group');
    if(section.ariaLabel){ sectionEl.setAttribute('aria-label', section.ariaLabel); }

    const dock = doc.createElement('div');
    dock.className = 'workspace-toolbar__dock';
    const hint = doc.createElement('p');
    hint.className = 'workspace-toolbar__hint';
    hint.textContent = section.hint || DEFAULT_HINT;
    dock.appendChild(hint);

    const anchor = doc.createElement('div');
    anchor.className = 'workspace-toolbar__dock-anchor';
    anchor.setAttribute('aria-hidden', 'true');
    if(section.hostId){ anchor.id = section.hostId; }
    if(section.scopeId){ anchor.dataset.fontToolbarScope = section.scopeId; }
    dock.appendChild(anchor);

    sectionEl.appendChild(dock);
    const caption = doc.createElement('div');
    caption.className = 'workspace-toolbar__caption';
    caption.textContent = section.caption || 'Font';
    sectionEl.appendChild(caption);
    return sectionEl;
  }

  function toKebab(value){
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function resolveSectionTabLabel(section, index){
    const explicit = section && typeof section.tabLabel === 'string' ? section.tabLabel.trim() : '';
    if(explicit){ return explicit; }
    const caption = section && typeof section.caption === 'string' ? section.caption.trim() : '';
    if(caption){ return caption; }
    if(section && section.type === 'dock'){ return 'Format'; }
    if(section && section.align === 'end'){ return 'Styles'; }
    return `Section ${index + 1}`;
  }

  function resolveSectionId(config, section, index){
    const explicit = section && section.id ? String(section.id) : '';
    if(explicit){ return explicit; }
    const label = resolveSectionTabLabel(section, index);
    const slug = toKebab(label) || `section-${index + 1}`;
    return `${config.key}-${index + 1}-${slug}`;
  }

  function cloneSectionForToolbar(section){
    if(!section || typeof section !== 'object'){ return null; }
    const cloned = Object.assign({}, section);
    if(Array.isArray(section.buttons)){
      cloned.buttons = section.buttons.slice();
    }
    if(Array.isArray(section.controls)){
      cloned.controls = section.controls.slice();
    }
    return cloned;
  }

  function normalizeToolbarSections(sections){
    const source = Array.isArray(sections) ? sections : [];
    const normalized = source.map(cloneSectionForToolbar).filter(Boolean);
    const primaryIndex = normalized.findIndex(section => section.type === 'buttons');
    if(primaryIndex < 0){
      return normalized;
    }

    const primary = normalized[primaryIndex];
    const primaryCaption = String(primary.caption || '').trim().toLowerCase();
    if(primaryCaption === 'file'){
      primary.caption = 'General';
      primary.tabLabel = 'General';
      primary.ariaLabel = 'General actions';
    }

    const mergedButtons = Array.isArray(primary.buttons) ? primary.buttons.slice() : [];
    const kept = [];
    normalized.forEach((section, index) => {
      if(index === primaryIndex){
        kept.push(section);
        return;
      }
      const caption = String(section.caption || '').trim().toLowerCase();
      const isHistory = section.type === 'buttons' && caption === 'history';
      const isStyleSyncSection = section.type === 'buttons' && Array.isArray(section.buttons)
        && section.buttons.some(btn => btn && btn.dataset && btn.dataset.styleSyncTrigger === '1');
      if(isHistory || isStyleSyncSection){
        if(Array.isArray(section.buttons)){
          section.buttons.forEach(btn => {
            if(btn){ mergedButtons.push(btn); }
          });
        }
        return;
      }
      kept.push(section);
    });
    primary.buttons = mergedButtons;
    return kept;
  }

  function setToolbarActiveSection(toolbar, sectionId, opts){
    if(!toolbar || !sectionId){ return; }
    const options = opts || {};
    const sectionSelector = '.workspace-toolbar__section[data-toolbar-section-id]';
    const tabSelector = '.workspace-toolbar__tab[data-toolbar-section-target]';
    let found = false;
    toolbar.querySelectorAll(sectionSelector).forEach(section => {
      const isActive = section.dataset.toolbarSectionId === sectionId;
      if(!isActive && openTray?.section === section) closeRibbonTray();
      section.classList.toggle('workspace-toolbar__section--active', isActive);
      section.toggleAttribute('hidden', !isActive);
      if(isActive){ found = true; }
    });
    if(!found){ return; }
    toolbar.querySelectorAll(tabSelector).forEach(tab => {
      const isActive = tab.dataset.toolbarSectionTarget === sectionId;
      tab.classList.toggle('workspace-toolbar__tab--active', isActive);
      tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
      tab.tabIndex = isActive ? 0 : -1;
    });
    const previousSectionId = String(toolbar.dataset.toolbarActiveSection || '').trim();
    applyToolbarSectionState(toolbar, {
      activeSection: sectionId,
      manual: options.manual === true ? sectionId : null,
      context: options.context === true ? sectionId : null,
      clearContext: options.clearContext === true
    });
    const activeSection = toolbar.querySelector(`${sectionSelector}[data-toolbar-section-id="${sectionId}"]`);
    refreshDataToolbarControls(toolbar);
    // A manually selected Format section may expose ordinary owner controls
    // without requiring a rendered mark or a second sidebar entry point.
    if(options.manual===true&&activeSection?.classList.contains('workspace-toolbar__section--dock')){
      const tab=global.Main?.session?.getActiveTab?.();
      if(tab&&tab.id===resolveToolbarTabIdFromNode(toolbar)&&tab.type===toolbar.dataset.toolbarKey){
        global.Components?.[tab.type]?.openDefaultFormatToolbar?.(tab.id,activeSection);
      }
    }
    getOverflowApi()?.activateSection?.(toolbar, activeSection, {
      ownerId: resolveToolbarTabIdFromNode(toolbar),
      reset: previousSectionId !== sectionId || options.resetOverflow === true
    });
  }

  function applyToolbarSectionState(toolbar, transition = {}){
    if(!toolbar){
      return;
    }
    const nextActive = typeof transition.activeSection === 'string' && transition.activeSection
      ? transition.activeSection
      : (toolbar.dataset.toolbarActiveSection || '');
    if(nextActive){
      toolbar.dataset.toolbarActiveSection = nextActive;
    }
    if(typeof transition.manual === 'string' && transition.manual){
      toolbar.dataset.toolbarManualSection = transition.manual;
      toolbar.dataset.toolbarContextSuppressed = '1';
    }else if(transition.manual === null && transition.context !== null){
      delete toolbar.dataset.toolbarContextSuppressed;
    }
    if(typeof transition.context === 'string' && transition.context){
      delete toolbar.dataset.toolbarContextSuppressed;
      toolbar.dataset.toolbarContextSection = transition.context;
    }else if(transition.clearContext){
      delete toolbar.dataset.toolbarContextSection;
    }
  }

  function findContextSectionId(toolbar){
    if(!toolbar){ return ''; }
    const dockSections = toolbar.querySelectorAll('.workspace-toolbar__section--dock[data-toolbar-section-id]');
    for(let i = 0; i < dockSections.length; i += 1){
      const section = dockSections[i];
      if(section.querySelector('.workspace-toolbar__dock--active')){
        return section.dataset.toolbarSectionId || '';
      }
    }
    const visibleHost = toolbar.querySelector('.workspace-toolbar__section--dock .font-toolbar-host.font-toolbar-host--visible');
    if(visibleHost){
      const hostSection = visibleHost.closest('.workspace-toolbar__section[data-toolbar-section-id]');
      if(hostSection?.dataset?.toolbarSectionId){
        return hostSection.dataset.toolbarSectionId;
      }
    }
    return '';
  }

  function syncToolbarContextSection(toolbar){
    if(!toolbar){ return; }
    const contextSectionId = findContextSectionId(toolbar);
    const contextSuppressed = toolbar.dataset.toolbarContextSuppressed === '1';
    const activeSectionId = toolbar.dataset.toolbarActiveSection || '';
    if(contextSectionId && contextSuppressed && activeSectionId && activeSectionId !== contextSectionId){
      return;
    }
    if(contextSectionId){
      setToolbarActiveSection(toolbar, contextSectionId, { context: true });
      return;
    }
    const previousContext = toolbar.dataset.toolbarContextSection || '';
    if(activeSectionId && previousContext && activeSectionId === previousContext){
      const fallback = toolbar.dataset.toolbarManualSection || activeSectionId;
      setToolbarActiveSection(toolbar, fallback, { clearContext: true });
      return;
    }
    if(previousContext){
      applyToolbarSectionState(toolbar, { clearContext: true });
    }
  }

  function collapseToolbarContextHosts(toolbar, targetSectionId){
    if(!toolbar || !targetSectionId){
      return;
    }
    const targetId = String(targetSectionId || '').trim();
    if(!targetId){
      return;
    }
    const visibleHosts = Array.from(toolbar.querySelectorAll('.font-toolbar-host.font-toolbar-host--visible'));
    visibleHosts.forEach(host => {
      const section = typeof host.closest === 'function'
        ? host.closest('.workspace-toolbar__section[data-toolbar-section-id]')
        : null;
      const sectionId = section?.dataset?.toolbarSectionId || '';
      if(sectionId && sectionId !== targetId){
        hideToolbarHost(host);
      }
    });
  }

  function getTransformSection(node){
    if(!node || typeof node.closest !== 'function'){
      return null;
    }
    return node.closest(TRANSFORM_SECTION_SELECTOR);
  }

  function getTransformSectionToolbarKey(section){
    if(!section || typeof section.closest !== 'function'){
      return '';
    }
    const toolbar = section.closest('.workspace-toolbar');
    return String(toolbar?.dataset?.toolbarKey || '').trim();
  }

  function normalizeToolbarTabId(value){
    const text = String(value || '').trim();
    return text || null;
  }

  function resolveToolbarTabIdFromNode(node){
    let cursor = node || null;
    while(cursor && cursor !== doc){
      const dataset = cursor.dataset || null;
      const candidate = normalizeToolbarTabId(dataset?.workspaceTabId || dataset?.tabId || null);
      if(candidate){ return candidate; }
      if(typeof cursor.getAttribute === 'function'){
        const attrCandidate = normalizeToolbarTabId(
          cursor.getAttribute('data-workspace-tab-id') || cursor.getAttribute('data-tab-id')
        );
        if(attrCandidate){ return attrCandidate; }
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    return null;
  }

  function resolveToolbarTabId(toolbarKey, section){
    const fromSection = resolveToolbarTabIdFromNode(section || null);
    if(fromSection){ return fromSection; }
    const key = String(toolbarKey || '').trim();
    if(key && doc){
      const toolbar = resolveToolbarByKey(key);
      const fromToolbar = resolveToolbarTabIdFromNode(toolbar);
      if(fromToolbar){ return fromToolbar; }
    }
    try{
      return normalizeToolbarTabId(global.Main?.session?.getActiveTab?.()?.id || null);
    }catch(_err){
      return null;
    }
  }

  function resolveToolbarByKey(toolbarKey){
    if(!doc){ return null; }
    const key = String(toolbarKey || '').trim();
    if(!key){ return null; }
    const activeTab = global.Main?.session?.getActiveTab?.() || null;
    const activeRoot = activeTab?.type === key
      ? (Shared.workspaceTabs?.getMountedRoot?.(activeTab.id, key) || null)
      : null;
    const activeToolbar = activeRoot?.querySelector?.(`.workspace-page__topbar[data-toolbar="${key}"] .workspace-toolbar`)
      || activeRoot?.querySelector?.('.workspace-page__topbar[data-toolbar] .workspace-toolbar')
      || null;
    if(activeToolbar){
      return activeToolbar;
    }
    const visibleToolbar = doc.querySelector(`.workspace-page:not([hidden]) .workspace-page__topbar[data-toolbar="${key}"] .workspace-toolbar`);
    if(visibleToolbar){
      return visibleToolbar;
    }
    return doc.querySelector(`.workspace-page__topbar[data-toolbar="${key}"] .workspace-toolbar`);
  }

  function ensureToolbarState(tabId, reason){
    const resolvedTabId = normalizeToolbarTabId(tabId);
    if(!resolvedTabId){
      return null;
    }
    const state = Shared.workspaceTabs?.ensureSharedControlState?.(resolvedTabId, WORKSPACE_TOOLBAR_STATE_KEY, {
      tabId: resolvedTabId,
      controlKey: WORKSPACE_TOOLBAR_STATE_KEY,
      reason: reason || 'workspace-toolbar-state',
      strictTabOwnership: true
    });
    if(!state){ return null; }
    if(!state.transformCustomExpressions || typeof state.transformCustomExpressions !== 'object'){
      state.transformCustomExpressions = Object.create(null);
    }
    return state;
  }

  function readCustomTransformExpression(toolbarKey, section){
    const key = String(toolbarKey || '').trim();
    if(!key){ return ''; }
    const state = ensureToolbarState(resolveToolbarTabId(key, section), 'read-custom-transform-expression');
    const value = state?.transformCustomExpressions?.[key];
    return typeof value === 'string' ? value : '';
  }

  function writeCustomTransformExpression(toolbarKey, expression, section){
    const key = String(toolbarKey || '').trim();
    if(!key){ return false; }
    const state = ensureToolbarState(resolveToolbarTabId(key, section), 'write-custom-transform-expression');
    if(!state){ return false; }
    state.transformCustomExpressions[key] = String(expression || '').trim();
    return true;
  }

  function findTransformSectionByToolbarKey(toolbarKey){
    if(!doc){ return null; }
    const key = String(toolbarKey || '').trim();
    if(!key){ return null; }
    const toolbar = resolveToolbarByKey(key);
    return toolbar?.querySelector?.(TRANSFORM_SECTION_SELECTOR) || null;
  }

  function getTransformCustomDropdown(section){
    return section?.querySelector?.(TRANSFORM_CUSTOM_DROPDOWN_SELECTOR) || null;
  }

  function getTransformCustomInput(section){
    return section?.querySelector?.(TRANSFORM_CUSTOM_INPUT_SELECTOR) || null;
  }

  function alignTransformCustomDropdown(section){
    const trigger = section?.querySelector?.(TRANSFORM_CUSTOM_TRIGGER_SELECTOR);
    const dropdown = getTransformCustomDropdown(section);
    if(!trigger || !dropdown){
      return;
    }
    if(dropdown.closest('.ribbon-tray')){
      dropdown.scrollIntoView({ block: 'nearest' });
      return;
    }
    positionToolbarFloatingPopup(dropdown, trigger, {
      align: 'start',
      offset: 6,
      minWidth: 280
    });
  }

  function setTransformCustomDropdownOpen(section, expanded, options){
    if(!section){ return; }
    const dropdown = getTransformCustomDropdown(section);
    if(!dropdown){ return; }
    const next = !!expanded;
    const tray = dropdown.closest('.ribbon-tray');
    if(next && tray?.hidden) showRibbonTray(tray.previousElementSibling, tray, false);
    dropdown.hidden = !next;
    dropdown.dataset.open = next ? '1' : '0';
    const trigger = section.querySelector(TRANSFORM_CUSTOM_TRIGGER_SELECTOR);
    if(trigger){
      trigger.setAttribute('aria-expanded', next ? 'true' : 'false');
    }
    if(!next){
      clearToolbarFloatingPopup(dropdown);
      return;
    }
    const opts = options || {};
    alignTransformCustomDropdown(section);
    const input = getTransformCustomInput(section);
    if(input && opts.focusInput){
      const focusInput = () => {
        try{
          input.focus();
          const length = input.value.length;
          input.setSelectionRange?.(length, length);
        }catch(err){
          // no-op
        }
      };
      if(typeof global.requestAnimationFrame === 'function'){
        global.requestAnimationFrame(focusInput);
      }else{
        global.setTimeout(focusInput, 0);
      }
    }
  }

  function closeAllTransformCustomDropdowns(exceptSection){
    if(!doc){ return; }
    doc.querySelectorAll(`${TRANSFORM_SECTION_SELECTOR} ${TRANSFORM_CUSTOM_DROPDOWN_SELECTOR}[data-open="1"]`).forEach(dropdown => {
      const section = dropdown.closest(TRANSFORM_SECTION_SELECTOR);
      if(section && section !== exceptSection){
        setTransformCustomDropdownOpen(section, false);
      }
    });
  }

  function syncTransformCustomExpressionFromInput(section){
    const key = getTransformSectionToolbarKey(section);
    if(!key){ return; }
    const input = getTransformCustomInput(section);
    if(!input){ return; }
    writeCustomTransformExpression(key, input.value || '', section);
  }

  function syncTransformCustomInputFromStore(section){
    const key = getTransformSectionToolbarKey(section);
    if(!key){ return; }
    const input = getTransformCustomInput(section);
    if(!input){ return; }
    const stored = readCustomTransformExpression(key, section);
    if(stored && input.value !== stored){
      input.value = stored;
    }
  }

  function setTransformButtonSelected(button, selected){
    if(!button){ return; }
    const next = !!selected;
    button.dataset.transformSelected = next ? '1' : '0';
    button.classList.toggle('workspace-toolbar__button--selected', next);
    const check = button.querySelector('.workspace-toolbar__transform-option-check');
    if(check && check.checked !== next){
      check.checked = next;
    }
  }

  function clearTransformSelections(section){
    if(!section){ return; }
    section.querySelectorAll(TRANSFORM_OPTION_SELECTOR).forEach(button => {
      setTransformButtonSelected(button, false);
    });
  }

  function resolveTransformControlOwner(section){
    const key=section?.dataset.transformKey;
    const owner=global.Main?.session?.getActiveTab?.();
    const root=owner&&owner.type===key?Shared.workspaceTabs?.getMountedRoot?.(owner.id,key):null;
    return root?.isConnected&&root.contains(section)&&resolveToolbarTabIdFromNode(section)===owner.id?owner:null;
  }

  function readXYTransformScope(owner){
    const state=owner&&ensureToolbarState(owner.id,'xy-transform-scope');
    const scope=state?.xyTransformScope;
    return ['x','y','xy'].includes(scope)?scope:'y';
  }

  function refreshTransformOutput(section, owner){
    const field = section?.querySelector('[data-transform-output]');
    if(!field) return;
    const allowed = !!owner && global.Main?.tabs?.canCreateComputedRawTab?.(owner) === true;
    const state = owner && ensureToolbarState(owner.id, 'transform-output');
    field.options[1].disabled = !allowed;
    field.title = allowed ? 'Choose whether to create a data view or a separate source-linked graph.'
      : 'Linked graph output is not available for this input layout.';
    field.value = allowed && state?.transformOutput === 'linked' ? 'linked' : 'view';
  }

  function createTransformOutputField(){
    const label = doc.createElement('label');
    label.className = 'workspace-toolbar__input workspace-toolbar__transform-scope';
    const caption = doc.createElement('span');
    caption.textContent = 'Output';
    const select = doc.createElement('select');
    select.dataset.transformOutput = '1';
    select.dataset.undoIgnore = '1';
    select.dataset.sessionIgnoreDirty = '1';
    select.setAttribute('aria-label', 'Transformation output');
    for(const [value,text] of [['view','Data view'],['linked','Linked graph']]){
      const option = doc.createElement('option');
      option.value = value; option.textContent = text; select.appendChild(option);
    }
    label.append(caption, select);
    return label;
  }

  function refreshTransformControls(section){
    if(!section) return;
    const owner = resolveTransformControlOwner(section);
    refreshTransformOutput(section, owner);
    const reduction=section.querySelector('[data-grouped-reduction]');
    const reductionFields=section.querySelectorAll('[data-grouped-reduction-field]');
    if(reductionFields.length){
      const editing=section.dataset.transformKey==='heatmap';
      const admitted=editing
        ? global.Main?.session?.canEditGroupedReduction?.(owner)===true
        : global.Main?.tabs?.canCreateGroupedReductionTab?.(owner)===true;
      if(reduction) reduction.disabled=!admitted;
      const panel=section.querySelector('[data-grouped-reduction-panel]');
      if(panel){
        panel.hidden=!admitted;
        panel.title=admitted?'':editing?'The linked source is not available for editing.'
          :'Select a grouped Raw data table to create a linked Heatmap.';
      }
      const recipe=readGroupedReductionRecipe(owner);
      for(const field of reductionFields){
        field.disabled=!admitted;
        field.value=recipe[field.dataset.groupedReductionField] || 'source';
      }
    }
    const field=section?.querySelector('[data-xy-transform-scope]');
    if(!field) return summarizeTransform(section);
    const roles=owner&&Shared.dataTransforms?.rawXYTransformRoles(owner.type,owner.payload?.config);
    field.parentElement.hidden=!roles;
    if(roles){
      field.value=readXYTransformScope(owner);
      const duration=!!global.Components?.[owner.type]?.getXColumnFormat?.(owner.id);
      for(const option of field.options) option.disabled=duration&&option.value!=='y';
      if(duration) field.value='y';
    }
    summarizeTransform(section);
  }

  function readGroupedReductionRecipe(owner){
    const computed=owner?.dataBindings?.[0]?.computed;
    return Shared.linkedDatasets.groupedReductionRecipe(computed?.kind==='grouped-cell-reduction'
      ? computed : owner?.uiState?.groupedReductionRecipe);
  }

  function createGroupedReductionField(key, caption, options){
    const label=doc.createElement('label');
    label.className='workspace-toolbar__input';
    const text=doc.createElement('span');
    text.textContent=caption;
    const select=doc.createElement('select');
    select.dataset.groupedReductionField=key;
    select.dataset.undoIgnore='1';
    select.dataset.sessionIgnoreDirty='1';
    select.setAttribute('aria-label',caption);
    select.disabled=true;
    for(const [value,name] of options){
      const option=doc.createElement('option');
      option.value=value;option.textContent=name;select.appendChild(option);
    }
    label.append(text,select);
    return label;
  }

  function createGroupedReductionPanel(type){
    const editing=type==='heatmap';
    const {panel,row}=createSubPanel({title:editing?'Linked reduction recipe':'Grouped reduction · linked graph',
      role:'group',ariaLabel:editing?'Linked reduction recipe':'Create grouped reduction',
      panelClass:'workspace-toolbar__panel--grouped-reduction',
      rowClass:'workspace-toolbar__buttons workspace-toolbar__grouped-reduction-row',
      dataset:{groupedReductionPanel:'1'}});
    panel.hidden=true;
    row.append(createGroupedReductionField('method','Grouped statistic',[
      ['median','Median'],['mean','Mean'],['geomean','Geometric mean'],['sd','SD'],['sem','SEM'],['cv','CV (ratio)']
    ]),createGroupedReductionField('rowLabelMode','Row labels',[['source','Source titles'],['ordinal','Numbers']]),
    createGroupedReductionField('columnLabelMode','Column labels',[['source','Source titles'],['ordinal','Letters']]));
    if(!editing) row.append(createButton({label:'Create Heatmap',classes:['workspace-toolbar__button--text-only'],
      title:'Create a linked Heatmap of the selected statistic in each grouped cell.',
      disabled:true,dataset:{groupedReduction:'1',ribbonRowRole:'action',undoIgnore:'1',sessionIgnoreDirty:'1'}}));
    return panel;
  }

  function createXYTransformScopeField(){
    const label=doc.createElement('label');
    label.className='workspace-toolbar__input workspace-toolbar__transform-scope';
    label.hidden=true;
    const caption=doc.createElement('span');
    caption.textContent='Apply to';
    const select=doc.createElement('select');
    select.dataset.xyTransformScope='1';
    select.dataset.undoIgnore='1';
    select.dataset.sessionIgnoreDirty='1';
    select.setAttribute('aria-label','Transform target');
    for(const [value,text] of [['x','X only'],['y','Y only'],['xy','X and Y']]){
      const option=doc.createElement('option');
      option.value=value;option.textContent=text;select.appendChild(option);
    }
    label.append(caption,select);
    return label;
  }

  function updateTransformSectionState(section, options){
    if(!section){ return; }
    const opts = options || {};
    const modeInput = section.querySelector(TRANSFORM_MODE_TOGGLE_SELECTOR);
    const multiMode = !!modeInput?.checked;
    section.dataset.transformMultiMode = multiMode ? '1' : '0';
    if(!multiMode && opts.preserveSelection !== true){
      clearTransformSelections(section);
    }
    const selectedCount = section.querySelectorAll(`${TRANSFORM_OPTION_SELECTOR}[data-transform-selected="1"]`).length;
    section.querySelectorAll(TRANSFORM_APPLY_SELECTOR).forEach(button => {
      button.hidden = !multiMode;
      button.disabled = !multiMode || selectedCount === 0;
    });
    section.querySelectorAll(TRANSFORM_CLEAR_SELECTOR).forEach(button => {
      button.hidden = !multiMode;
      button.disabled = !multiMode || selectedCount === 0;
    });
    if(!multiMode){
      setTransformCustomDropdownOpen(section, false);
    }
    syncTransformCustomInputFromStore(section);
    refreshTransformControls(section);
  }

  function syncTransformSections(root){
    const scope = root || doc;
    if(!scope || typeof scope.querySelectorAll !== 'function'){ return; }
    scope.querySelectorAll(TRANSFORM_SECTION_SELECTOR).forEach(section => {
      updateTransformSectionState(section);
    });
  }

  function handleTransformToolbarChange(event){
    const target = event?.target;
    if(!target || typeof target.closest !== 'function'){ return; }
    if(target.matches('[data-grouped-reduction-field]')){
      const section=getTransformSection(target);
      const owner=resolveTransformControlOwner(section);
      if(section?.dataset.transformKey==='heatmap'){
        global.Main?.session?.changeGroupedReduction?.(owner,{[target.dataset.groupedReductionField]:target.value});
        refreshTransformControls(section);
        return;
      }
      if(!owner || !global.Main?.tabs?.canCreateGroupedReductionTab?.(owner)) return;
      const recipe=Shared.linkedDatasets.groupedReductionRecipe({
        ...readGroupedReductionRecipe(owner),[target.dataset.groupedReductionField]:target.value
      });
      if(JSON.stringify(recipe)!==JSON.stringify(readGroupedReductionRecipe(owner))){
        owner.uiState={...owner.uiState,groupedReductionRecipe:recipe};
        global.Main.session.markTabUserModified(owner,'grouped-reduction-draft',{
          affectsPayload:false,captureCanonical:false
        });
      }
      refreshTransformControls(section);
      return;
    }
    if(target.matches('[data-transform-output]')){
      const section = getTransformSection(target);
      const owner = resolveTransformControlOwner(section);
      if(!owner || !['view','linked'].includes(target.value)) return;
      const state = ensureToolbarState(owner.id, 'transform-output');
      if(state) state.transformOutput = target.value;
      refreshTransformOutput(section, owner);
      summarizeTransform(section);
      return;
    }
    if(target.matches('[data-xy-transform-scope]')){
      const owner=resolveTransformControlOwner(getTransformSection(target));
      if(!owner||!['x','y','xy'].includes(target.value)) return;
      const state=ensureToolbarState(owner.id,'xy-transform-scope');
      if(state) state.xyTransformScope=target.value;
      summarizeTransform(getTransformSection(target));
      return;
    }
    const customInput = target.closest(TRANSFORM_CUSTOM_INPUT_SELECTOR);
    if(customInput){
      const section = getTransformSection(customInput);
      if(!section){ return; }
      syncTransformCustomExpressionFromInput(section);
      return;
    }
    const modeToggle = target.closest(TRANSFORM_MODE_TOGGLE_SELECTOR);
    if(!modeToggle){ return; }
    const section = getTransformSection(modeToggle);
    if(!section){ return; }
    updateTransformSectionState(section);
  }

  function handleTransformToolbarClick(event){
    const target = event?.target;
    if(!target || typeof target.closest !== 'function'){ return; }
    const reduction=target.closest('[data-grouped-reduction]');
    if(reduction){
      event.preventDefault();
      event.stopImmediatePropagation();
      const owner=resolveTransformControlOwner(getTransformSection(reduction));
      if(global.Main?.tabs?.canCreateGroupedReductionTab?.(owner)){
        global.Main.tabs.createGroupedReductionTab(owner.id,readGroupedReductionRecipe(owner)).catch(error=>global.alert?.(error.message));
      }
      return;
    }
    const customClose = target.closest(TRANSFORM_CUSTOM_CLOSE_SELECTOR);
    if(customClose){
      const section = getTransformSection(customClose);
      if(!section){ return; }
      setTransformCustomDropdownOpen(section, false);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const customApply = target.closest(TRANSFORM_CUSTOM_APPLY_SELECTOR);
    if(customApply){
      const section = getTransformSection(customApply);
      if(!section){ return; }
      syncTransformCustomExpressionFromInput(section);
      closeAllTransformCustomDropdowns(section);
      setTransformCustomDropdownOpen(section, false);
      return;
    }
    const clearButton = target.closest(TRANSFORM_CLEAR_SELECTOR);
    if(clearButton){
      const section = getTransformSection(clearButton);
      if(!section){ return; }
      clearTransformSelections(section);
      updateTransformSectionState(section, { preserveSelection: true });
      closeAllTransformCustomDropdowns();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }

    const optionButton = target.closest(TRANSFORM_OPTION_SELECTOR);
    if(optionButton){
      const section = getTransformSection(optionButton);
      if(!section){
        return;
      }
      const optionKey = String(optionButton.dataset.transformOption || '').trim();
      if(optionKey === 'custom'){
        if(section.dataset.transformMultiMode === '1'){
          const currentlySelected = optionButton.dataset.transformSelected === '1';
          setTransformButtonSelected(optionButton, !currentlySelected);
          updateTransformSectionState(section, { preserveSelection: true });
        }
        closeAllTransformCustomDropdowns(section);
        setTransformCustomDropdownOpen(section, true, { focusInput: true });
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if(section.dataset.transformMultiMode !== '1'){
        closeAllTransformCustomDropdowns();
        return;
      }
      const currentlySelected = optionButton.dataset.transformSelected === '1';
      setTransformButtonSelected(optionButton, !currentlySelected);
      updateTransformSectionState(section, { preserveSelection: true });
      closeAllTransformCustomDropdowns();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if(!target.closest(TRANSFORM_CUSTOM_DROPDOWN_SELECTOR)){
      closeAllTransformCustomDropdowns();
    }
  }

  function handleTransformToolbarKeydown(event){
    const target = event?.target;
    if(!target || typeof target.closest !== 'function'){
      return;
    }
    if(event.key === 'Escape'){
      const section = getTransformSection(target);
      if(!section){
        return;
      }
      const dropdown = getTransformCustomDropdown(section);
      if(dropdown?.dataset?.open === '1'){
        setTransformCustomDropdownOpen(section, false);
        const trigger = section.querySelector(TRANSFORM_CUSTOM_TRIGGER_SELECTOR);
        trigger?.focus?.();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if(event.key !== 'Enter'){
      return;
    }
    const input = target.closest(TRANSFORM_CUSTOM_INPUT_SELECTOR);
    if(!input){
      return;
    }
    const section = getTransformSection(input);
    if(!section){
      return;
    }
    const applyButton = section.querySelector(TRANSFORM_CUSTOM_APPLY_SELECTOR);
    if(!applyButton || applyButton.disabled){
      return;
    }
    syncTransformCustomExpressionFromInput(section);
    event.preventDefault();
    applyButton.click();
  }

  function createTransformCustomDropdown(section){
    if(!doc || !section?.transformKey){
      return null;
    }
    const transformKey = String(section.transformKey || '').trim();
    if(!transformKey){
      return null;
    }
    const wrap = doc.createElement('div');
    wrap.className = 'workspace-toolbar__transform-custom-dropdown';
    wrap.dataset.transformCustomDropdown = '1';
    wrap.dataset.open = '0';
    wrap.hidden = true;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Custom transformation');

    const field = doc.createElement('label');
    field.className = 'workspace-toolbar__transform-custom-field';
    const fieldLabel = doc.createElement('span');
    fieldLabel.className = 'workspace-toolbar__transform-custom-label';
    fieldLabel.textContent = 'Formula (use x)';
    field.appendChild(fieldLabel);
    const input = doc.createElement('input');
    input.type = 'text';
    input.id = `${transformKey}TransformCustomExpr`;
    input.className = 'workspace-toolbar__transform-custom-input';
    input.placeholder = 'log2(x+1)';
    input.dataset.transformCustomInput = '1';
    field.appendChild(input);
    wrap.appendChild(field);

    const helper = doc.createElement('p');
    helper.className = 'workspace-toolbar__transform-custom-helper';
    helper.textContent = 'Examples: log2(x+1), x*1000, x/3.5';
    wrap.appendChild(helper);

    const actions = doc.createElement('div');
    actions.className = 'workspace-toolbar__transform-custom-actions';
    const applyButton = createButton({
      id: `${transformKey}TransformCustomApply`,
      label: 'Apply custom',
      classes: ['workspace-toolbar__button--text-only'],
      dataset: { transformCustomApply: '1' }
    });
    if(applyButton){ actions.appendChild(applyButton); }
    const closeButton = createButton({
      id: `${transformKey}TransformCustomClose`,
      label: 'Close',
      classes: ['workspace-toolbar__button--text-only'],
      dataset: { transformCustomClose: '1' }
    });
    if(closeButton){ actions.appendChild(closeButton); }
    wrap.appendChild(actions);
    return wrap;
  }

  function detachContextObserver(toolbar){
    if(!toolbar){ return; }
    const observer = contextObservers.get(toolbar);
    if(observer && typeof observer.disconnect === 'function'){
      observer.disconnect();
    }
    contextObservers.delete(toolbar);
  }

  function attachContextObserver(toolbar){
    if(!toolbar || typeof MutationObserver !== 'function'){ return; }
    detachContextObserver(toolbar);
    let scheduled = false;
    const scheduleSync = () => {
      if(scheduled){ return; }
      scheduled = true;
      const run = () => {
        scheduled = false;
        syncToolbarContextSection(toolbar);
        refreshToolbarOverflow(toolbar);
      };
      if(typeof global.requestAnimationFrame === 'function'){
        global.requestAnimationFrame(run);
      } else {
        global.setTimeout(run, 0);
      }
    };
    const observer = new MutationObserver(mutations => {
      for(let i = 0; i < mutations.length; i += 1){
        const mutation = mutations[i];
        if(mutation.type === 'attributes' && mutation.attributeName === 'class'){
          scheduleSync();
          return;
        }
        if(mutation.type === 'childList'){
          scheduleSync();
          return;
        }
      }
    });
    observer.observe(toolbar, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      childList: true
    });
    contextObservers.set(toolbar, observer);
    syncToolbarContextSection(toolbar);
    refreshToolbarOverflow(toolbar);
  }

  function syncReplicateMode(select){
    const controls = select?.closest?.('[data-replicates-controls]');
    if(!controls){ return; }
    controls.querySelectorAll('[data-replicate-value]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.replicateValue === select.value));
      button.disabled = select.disabled || !!Array.from(select.options).find(option => option.value === button.dataset.replicateValue)?.disabled;
    });
  }

  function mountReplicateControls(container, toolbar){
    const panel = toolbar.querySelector('.workspace-toolbar__panel--replicates');
    const controls = container.querySelector('[data-replicates-controls]');
    if(!panel || !controls){ return; }
    const select = controls.querySelector('[data-replicate-select]');
    // The native select is the existing component event/value adapter, hidden
    // from keyboard and accessibility navigation. Both UIs are projections of
    // the owning session; programmatic projection calls syncReplicateMode.
    // Move the original nodes so session bindings and grouped inputs stay intact.
    if(!controls.querySelector('[data-replicate-value]')){
      const segments = doc.createElement('div');
      segments.className = 'workspace-toolbar__replicate-segments';
      segments.setAttribute('role', 'group');
      segments.setAttribute('aria-label', 'Replicate mode');
      Array.from(select.options).forEach(option => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'workspace-toolbar__replicate-mode';
        button.dataset.replicateValue = option.value;
        button.textContent = option.value === 'grouped' ? 'Grouped' : option.value === '3d' ? '3D' : 'Single';
        button.title = option.textContent;
        // Only the backing select change is a durable user edit. The button
        // click must not trigger a second payload capture through dirty tracking.
        button.dataset.sessionIgnoreDirty = '1';
        segments.appendChild(button);
      });
      controls.insertBefore(segments, select);
    }
    panel.appendChild(controls);
    syncReplicateMode(select);
  }

  function ensureReplicateHandlers(){
    if(replicateHandlersBound || !doc){ return; }
    doc.addEventListener('click', event => {
      const button = event.target?.closest?.('button[data-replicate-value]');
      if(!button || button.disabled){ return; }
      const select = button.closest('[data-replicates-controls]')?.querySelector('[data-replicate-select]');
      if(!select || select.disabled || select.value === button.dataset.replicateValue){ return; }
      select.value = button.dataset.replicateValue;
      select.dispatchEvent(new global.Event('change', { bubbles: true }));
      syncReplicateMode(select);
    });
    doc.addEventListener('change', event => {
      if(event.target?.matches?.('[data-replicate-select]')){
        syncReplicateMode(event.target);
      }
    });
    replicateHandlersBound = true;
  }

  function createXColumnFormatPanel(key){
    const { panel, row } = createSubPanel({
      title: 'X values', role: 'group', ariaLabel: 'X values',
      panelClass: 'workspace-toolbar__panel--x-format',
      rowClass: 'workspace-toolbar__buttons', dataset: { xColumnFormat: key }
    });
    const select = (name, label, options) => {
      const field = doc.createElement('label');
      field.className = 'workspace-toolbar__input';
      const control = doc.createElement('select');
      control.dataset.xColumnField = name;
      control.setAttribute('aria-label', label);
      for(const [value, text] of options){
        const option = doc.createElement('option');
        option.value = value;
        option.textContent = text;
        control.appendChild(option);
      }
      field.appendChild(control);
      row.appendChild(field);
      return { field, control };
    };
    select('type', 'X column type', [['number', 'Number'], ['duration', 'Duration']]);
    const unit = select('unit', 'X duration units', Object.keys(Shared.columnFormats.durationUnits)
      .map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)]));
    const display = select('axisDisplay', 'X duration axis labels', [
      ['duration', 'Elapsed time'], ['numeric', 'Numeric'], ['clock', 'Clock']
    ]);
    unit.field.hidden = display.field.hidden = true;
    return panel;
  }

  function readXColumnFormatPanel(panel){
    const key = panel?.dataset.xColumnFormat;
    const tab = global.Main?.session?.getActiveTab?.();
    if(!key || tab?.type !== key) return null;
    const root = Shared.workspaceTabs?.getMountedRoot?.(tab.id, key);
    if(!root?.isConnected || root.dataset.workspaceTabId !== tab.id
      || !root.contains(panel) || resolveToolbarTabIdFromNode(panel) !== tab.id) return null;
    const component = global.Components?.[key];
    return {
      tab, component, format: component?.getXColumnFormat?.(tab.id),
      type: panel.querySelector('[data-x-column-field="type"]'),
      unit: panel.querySelector('[data-x-column-field="unit"]'),
      display: panel.querySelector('[data-x-column-field="axisDisplay"]')
    };
  }

  function refreshXColumnFormat(toolbar){
    const panel = readXColumnFormatPanel(toolbar?.querySelector('[data-x-column-format]'));
    if(!panel) return;
    panel.type.value = panel.format ? 'duration' : 'number';
    panel.unit.value = panel.format?.unit || 'hours';
    panel.display.value = panel.format?.axisDisplay || 'duration';
    panel.unit.parentElement.hidden = panel.display.parentElement.hidden = !panel.format;
  }

  function refreshDataToolbarControls(toolbar){
    refreshXColumnFormat(toolbar);
    refreshTransformControls(toolbar?.querySelector(TRANSFORM_SECTION_SELECTOR));
  }

  function handleXColumnFormatChange(event){
    if(!event.target?.dataset?.xColumnField) return;
    const tabId = Shared.componentLifecycle?.resolveControlEventTabId?.(null, { target: event.target });
    if(!tabId) return;
    const toolbar = event.target.closest('.workspace-toolbar');
    const panel = readXColumnFormatPanel(event.target.closest('[data-x-column-format]'));
    if(tabId !== panel?.tab.id) return;
    panel.component?.setXColumnFormat?.(tabId, panel.type.value === 'duration'
      ? { ...panel.format, type: 'duration', unit: panel.unit.value, axisDisplay: panel.display.value } : null);
    refreshDataToolbarControls(toolbar);
  }

  function createButtonsSection(section){
    if(!doc){ return null; }
    const sectionEl = doc.createElement('div');
    sectionEl.className = 'workspace-toolbar__section';
    if(section.transformSection){
      sectionEl.dataset.transformSection = '1';
      sectionEl.dataset.transformKey = String(section.transformKey || '').trim();
    }
    sectionEl.setAttribute('role', 'group');
    if(section.ariaLabel){ sectionEl.setAttribute('aria-label', section.ariaLabel); }
    if(section.align === 'end'){
      sectionEl.classList.add('workspace-toolbar__section--align-end');
    }

    if(section.exampleButton){
      const exampleActions = doc.createElement('div');
      exampleActions.className = 'workspace-toolbar__example-actions';
      exampleActions.appendChild(createButton(section.exampleButton));
      const caption = doc.createElement('div');
      caption.className = 'workspace-toolbar__panel-title';
      caption.textContent = section.exampleButton.ariaLabel;
      exampleActions.appendChild(caption);
      sectionEl.appendChild(exampleActions);
      if(!section.transformSection) return sectionEl;
    }

    const transformPanel = section.transformSection
      ? createSubPanel({
          title: section.caption || '',
          panelClass: 'workspace-toolbar__panel--transform',
          rowClass: 'workspace-toolbar__buttons workspace-toolbar__transform-row workspace-toolbar__transform-row--options'
        })
      : null;
    const buttonsWrap = transformPanel?.row || doc.createElement('div');
    if(!transformPanel){ buttonsWrap.className = 'workspace-toolbar__buttons'; }
    let transformSelectionRow = null;
    const resolveTransformRow = (buttonConfig) => {
      if(!transformPanel || buttonConfig?.transformRow !== 'selection'){
        return buttonsWrap;
      }
      if(!transformSelectionRow){
        transformSelectionRow = doc.createElement('div');
        transformSelectionRow.className = 'workspace-toolbar__buttons workspace-toolbar__transform-row workspace-toolbar__transform-row--selection';
        transformPanel.panel.appendChild(transformSelectionRow);
      }
      return transformSelectionRow;
    };
    (section.buttons || []).forEach(buttonConfig => {
      if(!buttonConfig){ return; }
      const targetRow = resolveTransformRow(buttonConfig);
      if(buttonConfig.type === 'checkbox'){
        const control = createCheckboxItem(buttonConfig);
        if(control){ targetRow.appendChild(control); }
        return;
      }
      const isMenu = Array.isArray(buttonConfig.menuItems) && buttonConfig.menuItems.length > 0;
      const button = isMenu ? createMenuButton(buttonConfig) : createButton(buttonConfig);
      if(button && button?.dataset?.transformOption === 'custom'){
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', 'false');
      }
      if(button){ targetRow.appendChild(button); }
    });
    if(transformPanel){
      if(transformSelectionRow) transformSelectionRow.prepend(createTransformOutputField());
      if(['scatter','line'].includes(section.transformKey)&&transformSelectionRow){
        transformSelectionRow.prepend(createXYTransformScopeField());
      }
      if(section.replicates){
        const replicates = createSubPanel({
          title: 'Replicates',
          panelClass: 'workspace-toolbar__panel--replicates',
          role: 'group',
          ariaLabel: 'Replicates'
        });
        sectionEl.appendChild(replicates.panel);
      }
      const customDropdown = createTransformCustomDropdown(section);
      if(customDropdown){
        transformPanel.panel.appendChild(customDropdown);
      }
      if(Shared.columnFormats && ['line', 'scatter'].includes(section.transformKey)){
        sectionEl.appendChild(createXColumnFormatPanel(section.transformKey));
      }
      if(['box','heatmap'].includes(section.transformKey)) sectionEl.appendChild(createGroupedReductionPanel(section.transformKey));
      sectionEl.appendChild(transformPanel.panel);
      return sectionEl;
    }

    sectionEl.appendChild(buttonsWrap);
    const caption = doc.createElement('div');
    caption.className = 'workspace-toolbar__caption';
    caption.textContent = section.caption || '';
    sectionEl.appendChild(caption);
    return sectionEl;
  }

  function createFormSection(section){
    if(!doc){ return null; }
    const sectionEl = doc.createElement('div');
    sectionEl.className = 'workspace-toolbar__section workspace-toolbar__section--form';
    sectionEl.setAttribute('role', 'group');
    if(section.ariaLabel){ sectionEl.setAttribute('aria-label', section.ariaLabel); }

    const form = doc.createElement('div');
    let className = 'workspace-toolbar__form';
    if(section.layout === 'checkboxes'){ className += ' workspace-toolbar__form--checkboxes'; }
    if(section.layout === 'single'){ className += ' workspace-toolbar__form--single'; }
    form.className = className;

    (section.controls || []).forEach(control => {
      const controlEl = createFormControl(control);
      if(controlEl){ form.appendChild(controlEl); }
    });
    sectionEl.appendChild(form);

    const caption = doc.createElement('div');
    caption.className = 'workspace-toolbar__caption';
    caption.textContent = section.caption || '';
    sectionEl.appendChild(caption);
    return sectionEl;
  }

  function buildToolbar(config){
    if(!doc){ return null; }
    const toolbar = doc.createElement('div');
    toolbar.className = 'workspace-toolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', config.ariaLabel || 'Workspace actions');
    toolbar.dataset.toolbarKey = config.key || '';

    const tabs = doc.createElement('div');
    tabs.className = 'workspace-toolbar__tabs';

    const sectionTabs = doc.createElement('div');
    sectionTabs.className = 'workspace-toolbar__section-tabs';
    sectionTabs.setAttribute('role', 'tablist');
    sectionTabs.setAttribute('aria-label', 'Toolbar sections');

    const content = doc.createElement('div');
    content.className = 'workspace-toolbar__content';

    const sections = normalizeToolbarSections(config.sections);
    sections.forEach((section, index) => {
      if(!section){ return; }
      let sectionEl = null;
      if(section.type === 'dock'){
        sectionEl = createDockSection(section);
      } else if(section.type === 'form'){
        sectionEl = createFormSection(section);
      } else {
        sectionEl = createButtonsSection(section);
      }
      if(!sectionEl){ return; }
      const sectionId = resolveSectionId(config, section, index);
      const tabLabel = resolveSectionTabLabel(section, index);
      sectionEl.dataset.toolbarSectionId = sectionId;
      sectionEl.setAttribute('hidden', 'hidden');
      content.appendChild(sectionEl);
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'workspace-toolbar__tab';
      tab.textContent = tabLabel;
      tab.dataset.toolbarSectionTarget = sectionId;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', 'false');
      tab.tabIndex = -1;
      sectionTabs.appendChild(tab);
    });
    tabs.appendChild(sectionTabs);

    const documentArea = doc.createElement('div');
    documentArea.className = 'workspace-toolbar__document';
    documentArea.setAttribute('aria-label', 'Document autosave and file name');

    const documentTitle = doc.createElement('div');
    documentTitle.className = 'workspace-toolbar__document-title';
    documentTitle.dataset.documentTitle = '1';
    documentTitle.textContent = 'Untitled.graph';
    documentArea.appendChild(documentTitle);

    const jobActivity = doc.createElement('div');
    jobActivity.className = 'workspace-job-activity';
    jobActivity.dataset.jobActivity = '1';
    jobActivity.dataset.jobStatus = 'idle';
    jobActivity.setAttribute('aria-live', 'polite');
    jobActivity.hidden = true;
    documentArea.appendChild(jobActivity);

    const autosaveLabel = doc.createElement('label');
    autosaveLabel.className = 'workspace-toolbar__autosave';
    autosaveLabel.title = 'Autosave this .graph file when possible';
    const autosaveInput = doc.createElement('input');
    autosaveInput.type = 'checkbox';
    autosaveInput.dataset.documentAutosave = '1';
    autosaveInput.dataset.sessionIgnoreDirty = '1';
    autosaveInput.dataset.sessionAffectsPayload = '0';
    autosaveLabel.appendChild(autosaveInput);
    const autosaveText = doc.createElement('span');
    autosaveText.textContent = 'Autosave';
    autosaveLabel.appendChild(autosaveText);
    documentArea.appendChild(autosaveLabel);

    const documentStatus = doc.createElement('div');
    documentStatus.className = 'workspace-toolbar__document-status';
    documentStatus.dataset.documentStatus = '1';
    documentStatus.setAttribute('aria-live', 'polite');
    documentStatus.textContent = 'Autosave Off · Saved';
    documentArea.appendChild(documentStatus);

    tabs.appendChild(documentArea);
    Shared.jobs?.bindStatusUi?.();

    tabs.addEventListener('click', event => {
      const tab = event.target.closest('.workspace-toolbar__tab[data-toolbar-section-target]');
      if(!tab || tab.disabled){ return; }
      const targetId = tab.dataset.toolbarSectionTarget || '';
      if(!targetId){ return; }
      collapseToolbarContextHosts(toolbar, targetId);
      setToolbarActiveSection(toolbar, targetId, { manual: true, clearContext: true });
    });

    tabs.addEventListener('keydown', event => {
      const key = event.key;
      if(key !== 'ArrowRight' && key !== 'ArrowLeft'){ return; }
      const allTabs = Array.from(tabs.querySelectorAll('.workspace-toolbar__tab[data-toolbar-section-target]'));
      if(!allTabs.length){ return; }
      const currentIndex = allTabs.indexOf(doc.activeElement);
      if(currentIndex < 0){ return; }
      event.preventDefault();
      const nextIndex = key === 'ArrowRight'
        ? (currentIndex + 1) % allTabs.length
        : (currentIndex - 1 + allTabs.length) % allTabs.length;
      const nextTab = allTabs[nextIndex];
      if(!nextTab){ return; }
      nextTab.focus();
      const targetId = nextTab.dataset.toolbarSectionTarget || '';
      if(targetId){
        collapseToolbarContextHosts(toolbar, targetId);
        setToolbarActiveSection(toolbar, targetId, { manual: true, clearContext: true });
      }
    });

    toolbar.appendChild(tabs);
    toolbar.appendChild(content);

    const defaultSectionId = findGeneralSectionId(toolbar);
    if(defaultSectionId){
      setToolbarActiveSection(toolbar, defaultSectionId, { manual: true, clearContext: true });
    }

    return toolbar;
  }

  function getUndoManager(){
    return Shared.undoManager || null;
  }

  function syncUndoButtonsAvailability(state){
    if(!doc){ return; }
    const manager = getUndoManager();
    const activeTabId = state?.tabId
      || manager?.getActiveTabId?.()
      || null;
    let canUndo = false;
    let canRedo = false;
    if(state && typeof state.canUndo === 'boolean' && typeof state.canRedo === 'boolean'){
      canUndo = state.canUndo;
      canRedo = state.canRedo;
    }else if(manager){
      if(typeof manager.canUndo === 'function'){ canUndo = !!manager.canUndo({ tabId: activeTabId }); }
      if(typeof manager.canRedo === 'function'){ canRedo = !!manager.canRedo({ tabId: activeTabId }); }
    }
    doc.querySelectorAll(UNDO_BUTTON_SELECTOR).forEach(btn => {
      btn.disabled = !canUndo;
    });
    doc.querySelectorAll(REDO_BUTTON_SELECTOR).forEach(btn => {
      btn.disabled = !canRedo;
    });
  }

  function ensureUndoSubscription(){
    if(undoSubscriptionCleanup){ return; }
    const manager = getUndoManager();
    if(!manager || typeof manager.onChange !== 'function'){ return; }
    undoSubscriptionCleanup = manager.onChange(snapshot => {
      syncUndoButtonsAvailability(snapshot || null);
    });
  }

  function handleUndoCommandClick(event){
    if(!doc){ return; }
    const trigger = event.target.closest('[data-undo-command]');
    if(!trigger){ return; }
    const manager = getUndoManager();
    if(!manager){ return; }
    const command = trigger.dataset.undoCommand;
    if(trigger.disabled){ return; }
    event.preventDefault();
    const activeTabId = manager.getActiveTabId?.() || null;
    const lastFocusedElement = manager.getLastFocusedElement?.() || null;
    const result = typeof manager.performCommand === 'function'
      ? manager.performCommand(command, {
          tabId: activeTabId,
          target: lastFocusedElement,
          preferBridge: true
        })
      : (
          command === 'undo'
            ? manager.undo?.call(manager, { tabId: activeTabId, target: lastFocusedElement })
            : (command === 'redo' ? manager.redo?.call(manager, { tabId: activeTabId, target: lastFocusedElement }) : false)
        );
    if(result === false){ return; }
    syncUndoButtonsAvailability();
  }

  function renderToolbarForElement(container){
    if(!container || !doc){ return; }
    const key = container.dataset?.toolbar || '';
    if(!key){ return; }
    const config = toolbarConfigs.get(key);
    if(!config){
      logDebug('missing config', { key });
      return;
    }
    const placeholder = container.querySelector('[data-toolbar-root]');
    if(!placeholder && container.dataset.toolbarRendered === '1'){
      logDebug('render skipped', { key, reason: 'already-rendered' });
      return;
    }
    ensureMenuHandlers();
    ensureTransformHandlers();
    ensureReplicateHandlers();
    ensureSectionTabHandlers();
    ensureGeneralFallbackHandlers();
    ensureNumericWheelHandlers();
    const toolbar = buildToolbar(config);
    if(!toolbar){ return; }
    mountReplicateControls(container, toolbar);
    if(placeholder){
      placeholder.replaceWith(toolbar);
    } else {
      const existing = container.querySelector('.workspace-toolbar');
      if(existing){
        detachContextObserver(existing);
        getOverflowApi()?.detach?.(existing);
        existing.replaceWith(toolbar);
      } else {
        container.insertBefore(toolbar, container.firstChild || null);
      }
    }
    getOverflowApi()?.attach?.(toolbar);
    refreshXColumnFormat(toolbar);
    attachContextObserver(toolbar);
    syncTransformSections(toolbar);
    refreshToolbarOverflow(toolbar);
    container.dataset.toolbarRendered = '1';
    const toolbarTabId = resolveToolbarTabIdFromNode(toolbar);
    const toolbarTab = toolbarTabId
      ? (Shared.workspaceTabs?.resolveTab?.(toolbarTabId)
        || global.Main?.session?.workspaceState?.tabs?.find?.(tab => tab.id === toolbarTabId))
      : null;
    if(toolbarTab){ syncPanelVisibilityControls(toolbar, toolbarTab); }
    logDebug('rendered toolbar', { key });
    ensureUndoSubscription();
    syncUndoButtonsAvailability();
  }

  function renderAllToolbars(){
    if(!doc){ return; }
    const containers = doc.querySelectorAll('.workspace-page__topbar[data-toolbar]');
    containers.forEach(renderToolbarForElement);
    closeAllMenus();
    ensureUndoSubscription();
    syncUndoButtonsAvailability();
  }

  function registerToolbar(key, config){
    if(!key || !config){ return; }
    const normalized = {
      key,
      ariaLabel: config.ariaLabel || `${key} workspace actions`,
      sections: Array.isArray(config.sections) ? config.sections.slice() : []
    };
    toolbarConfigs.set(key, normalized);
    logDebug('registered toolbar', { key, sectionCount: normalized.sections.length });
  }

  workspaceToolbar.disposeTab = function disposeTab(){
    // Per-tab toolbar state lives under workspaceTabs shared control state and is
    // removed with tab.sharedState. Nothing process-global is keyed by tab here.
    return true;
  };

  try{
    Shared.workspaceTabs?.registerSharedControlDisposer?.(WORKSPACE_TOOLBAR_STATE_KEY, workspaceToolbar.disposeTab);
  }catch(_err){}

  workspaceToolbar.register = registerToolbar;
  workspaceToolbar.renderAll = renderAllToolbars;
  workspaceToolbar.renderForElement = renderToolbarForElement;
  workspaceToolbar.closeTransientUiForRoot = closeTransientUiForRoot;
  workspaceToolbar.resolveHost = resolveToolbarHost;
  workspaceToolbar.showHost = showToolbarHost;
  workspaceToolbar.mountPanels = mountToolbarPanels;
  workspaceToolbar.removePanels = removeToolbarPanels;
  workspaceToolbar.hideHost = hideToolbarHost;
  workspaceToolbar.setDockActiveState = setDockActiveState;
  workspaceToolbar.clearHostSizing = clearToolbarHostSizing;
  workspaceToolbar.createSubPanel = createSubPanel;
  workspaceToolbar.createSummaryInputModePanel = createSummaryInputModePanel;
  workspaceToolbar.refreshInputData = refreshInputData;
  workspaceToolbar.refreshPanelVisibility = refreshPanelVisibility;
  workspaceToolbar.syncPanelVisibilityControls = syncPanelVisibilityControls;
  workspaceToolbar.bindSummaryDisplayOwner = bindSummaryDisplayOwner;
  workspaceToolbar.bindXYUncertaintyOwner = bindXYUncertaintyOwner;
  workspaceToolbar.bindXYUncertaintyAppearance = bindXYUncertaintyAppearance;
  workspaceToolbar.syncSeriesLayeringPanel = syncSeriesLayeringPanel;
  workspaceToolbar.syncXYRegressionOverlayPanel = syncXYRegressionOverlayPanel;
  workspaceToolbar.syncXYUncertaintyAppearancePanel = syncXYUncertaintyAppearancePanel;
  workspaceToolbar.refreshXYUncertaintyControls = refreshXYUncertaintyControls;
  workspaceToolbar.commitXYUncertaintyChange = commitUncertaintyChange;
  workspaceToolbar.syncReplicateMode = syncReplicateMode;
  workspaceToolbar.createLabeledField = createLabeledField;
  workspaceToolbar.createBorderStyleControl = createBorderStyleControl;
  workspaceToolbar.createTransparencyControl = createTransparencyControl;
  workspaceToolbar.createLinePatternField = createLinePatternField;
  workspaceToolbar.attachColorPickerNumericSection = attachColorPickerNumericSection;
  workspaceToolbar.handleNumericWheelEvent = handleNumericWheelEvent;
  workspaceToolbar.bindNumericWheelProxy = bindNumericWheelProxy;
  workspaceToolbar.bindTabOwnedNumericDrag = bindTabOwnedNumericDrag;
  workspaceToolbar.finishTabOwnedNumericDrag = function finishTabOwnedNumericDrag(ownerTabId, options = {}){
    if(typeof activeTabOwnedNumericDragFinish !== 'function'){ return false; }
    return activeTabOwnedNumericDragFinish({
      ...options,
      ownerTabId: String(ownerTabId || '').trim()
    });
  };
  workspaceToolbar.bindNumericWheelEnd = bindNumericWheelEnd;
  workspaceToolbar.bindNumericInputMirror = bindNumericInputMirror;
  workspaceToolbar.flushNumericWheelGesture = finishNumericWheelGesture;
  workspaceToolbar.hasActiveNumericGesture = () => !!activeNumericWheelGesture || !!activeTabOwnedNumericDragFinish;
  workspaceToolbar.getNumericWheelPhase = getNumericWheelPhase;
  workspaceToolbar.getNumericWheelStep = fallbackNumericWheelStep;
  workspaceToolbar.formatNumericValue = formatNumericValue;
  workspaceToolbar.formatPxDisplayValue = formatPxDisplayValue;
  workspaceToolbar.numericWheelCommitDelayMs = TOOLBAR_NUMERIC_WHEEL_COMMIT_DELAY_MS;
  workspaceToolbar.numericWheelEndEventName = TOOLBAR_NUMERIC_WHEEL_END_EVENT;
  workspaceToolbar.refreshGroupedReduction = owner => {
    const root=Shared.workspaceTabs?.getMountedRoot?.(owner.id,owner.type);
    const section=root?.querySelector(TRANSFORM_SECTION_SELECTOR);
    if(section && resolveTransformControlOwner(section)===owner) refreshTransformControls(section);
  };
  workspaceToolbar.refreshXColumnFormat = (key, tabId) => {
    const root = tabId && Shared.workspaceTabs?.getMountedRoot?.(tabId, key);
    refreshDataToolbarControls(root?.querySelector('.workspace-toolbar'));
  };
  workspaceToolbar.activateSectionById = function activateSectionById(toolbarOrKey, sectionId, options){
    if(!doc){ return false; }
    const normalizedSectionId = String(sectionId || '').trim();
    if(!normalizedSectionId){ return false; }
    const toolbar = toolbarOrKey?.querySelectorAll
      ? toolbarOrKey
      : resolveToolbarByKey(String(toolbarOrKey || '').trim());
    if(!toolbar){ return false; }
    const section = Array.from(toolbar.querySelectorAll('.workspace-toolbar__section[data-toolbar-section-id]'))
      .find(node => String(node.dataset?.toolbarSectionId || '') === normalizedSectionId);
    if(!section){ return false; }
    const opts = options && typeof options === 'object' ? options : {};
    collapseToolbarContextHosts(toolbar, normalizedSectionId);
    setToolbarActiveSection(toolbar, normalizedSectionId, {
      manual: opts.manual !== false,
      clearContext: opts.clearContext !== false,
      resetOverflow: opts.resetOverflow === true
    });
    return true;
  };
  workspaceToolbar.activateSection = function activateSection(toolbarKey, sectionLabel, options){
    if(!doc){ return false; }
    const key = String(toolbarKey || '').trim();
    const label = String(sectionLabel || '').trim().toLowerCase();
    if(!key || !label){ return false; }
    const toolbar = resolveToolbarByKey(key);
    if(!toolbar){ return false; }
    const tab = Array.from(toolbar.querySelectorAll('.workspace-toolbar__tab[data-toolbar-section-target]'))
      .find(node => String(node.textContent || '').trim().toLowerCase() === label);
    const sectionId = tab?.dataset?.toolbarSectionTarget || '';
    if(!sectionId){ return false; }
    return workspaceToolbar.activateSectionById(toolbar, sectionId, options);
  };
  // The component supplies exactly the request it would use for a DataView.
  // Linked publication is asynchronous; ordinary view creation stays synchronous.
  workspaceToolbar.submitLinkedTransform = function(type, table, manager, spec, options){
    const section = findTransformSectionByToolbarKey(type);
    const owner = resolveTransformControlOwner(section);
    if(!owner || Shared.hot?.getOwnedTable(owner) !== table) return null;
    const field = section.querySelector('[data-transform-output]');
    if(field?.value !== 'linked') return null;
    if(global.Main?.tabs?.canCreateComputedRawTab?.(owner) !== true) return Promise.resolve(false);
    const sourceViewId = options.sourceViewId || manager.getActiveViewId();
    const transformSpec = Array.isArray(spec) ? { type: 'pipeline', specs: spec } : spec;
    const title = Shared.dataViews.describeTransformTitle(transformSpec, options);
    return global.Main.tabs.createComputedRawTab(owner.id, {
      sourceViewId, transformSpec, transformOptions: options.transformOptions, title
    }).catch(error => {
      global.alert?.('Unable to create linked graph: ' + (error?.message || String(error)));
      return false;
    });
  };

  workspaceToolbar.finishTransformSelection = function(type, result){
    const section = findTransformSectionByToolbarKey(type);
    const owner = resolveTransformControlOwner(section);
    const finish = ok => {
      if(ok && owner && resolveToolbarTabIdFromNode(section) === owner.id){
        clearTransformSelections(section);
        updateTransformSectionState(section, { preserveSelection: true });
      }
      return ok;
    };
    return result && typeof result.then === 'function' ? result.then(finish) : finish(result);
  };

  workspaceToolbar.resolveTransformOption = resolveTransformOption;
  workspaceToolbar.getTransformActionButton = function(event, type){
    const button = event?.target?.closest?.(
      `${TRANSFORM_OPTION_SELECTOR}, ${TRANSFORM_APPLY_SELECTOR}, ${TRANSFORM_CUSTOM_APPLY_SELECTOR}`
    );
    if(!button || button.disabled) return null;
    const section = getTransformSection(button);
    if(section?.dataset.transformKey !== type || !resolveTransformControlOwner(section)) return null;
    return button;
  };

  workspaceToolbar.resolveXYTransformRequest = function(type,table,specs,legacyOptions){
    const section=findTransformSectionByToolbarKey(type);
    const owner=resolveTransformControlOwner(section);
    if(!owner||Shared.hot?.getOwnedTable(owner)!==table) return {ok:false,error:'The transformation owner is no longer active.'};
    const payload=global.Components?.[type]?.getPayload?.({tabId:owner.id});
    if(!payload||payload.type!==type) return {ok:false,error:'The current input layout is unavailable.'};
    const config=payload.config||{};
    if(!Shared.dataTransforms.rawXYTransformRoles(type,config)) return {ok:true,options:legacyOptions};
    const scope=config.xColumnFormat?'y':readXYTransformScope(owner);
    return Shared.dataTransforms.resolveRawXYTransformOptions(type,config,scope,specs);
  };
  workspaceToolbar.isTransformMultiMode = function isTransformMultiMode(toolbarKey){
    if(!doc){ return false; }
    const key = String(toolbarKey || '').trim();
    if(!key){ return false; }
    const toolbar = resolveToolbarByKey(key);
    const section = toolbar?.querySelector?.(TRANSFORM_SECTION_SELECTOR);
    const modeToggle = section?.querySelector?.(TRANSFORM_MODE_TOGGLE_SELECTOR);
    return !!modeToggle?.checked;
  };
  workspaceToolbar.getSelectedTransforms = function getSelectedTransforms(toolbarKey){
    if(!doc){ return []; }
    const key = String(toolbarKey || '').trim();
    if(!key){ return []; }
    const toolbar = resolveToolbarByKey(key);
    const section = toolbar?.querySelector?.(TRANSFORM_SECTION_SELECTOR);
    if(!section){
      return [];
    }
    return Array.from(section.querySelectorAll(`${TRANSFORM_OPTION_SELECTOR}[data-transform-selected="1"]`))
      .map(button => String(button?.dataset?.transformOption || '').trim())
      .filter(Boolean);
  };
  workspaceToolbar.clearSelectedTransforms = function clearSelectedTransforms(toolbarKey){
    if(!doc){ return false; }
    const key = String(toolbarKey || '').trim();
    if(!key){ return false; }
    const toolbar = resolveToolbarByKey(key);
    const section = toolbar?.querySelector?.(TRANSFORM_SECTION_SELECTOR);
    if(!section){
      return false;
    }
    clearTransformSelections(section);
    updateTransformSectionState(section, { preserveSelection: true });
    return true;
  };
  workspaceToolbar.getCustomTransformExpression = function getCustomTransformExpression(toolbarKey){
    const key = String(toolbarKey || '').trim();
    if(!key){
      return '';
    }
    const section = findTransformSectionByToolbarKey(key);
    if(section){
      syncTransformCustomExpressionFromInput(section);
      const input = getTransformCustomInput(section);
      if(input){
        const normalized = String(input.value || '').trim();
        writeCustomTransformExpression(key, normalized, section);
        return normalized;
      }
    }
    return readCustomTransformExpression(key, section);
  };
  workspaceToolbar.setCustomTransformExpression = function setCustomTransformExpression(toolbarKey, expression){
    const key = String(toolbarKey || '').trim();
    if(!key){
      return false;
    }
    const normalized = String(expression || '').trim();
    const section = findTransformSectionByToolbarKey(key);
    writeCustomTransformExpression(key, normalized, section);
    const input = getTransformCustomInput(section);
    if(input){
      input.value = normalized;
    }
    return true;
  };
  workspaceToolbar.openCustomTransformEditor = function openCustomTransformEditor(toolbarKey){
    const key = String(toolbarKey || '').trim();
    if(!key){
      return false;
    }
    workspaceToolbar.activateSection(key, 'Data');
    const section = findTransformSectionByToolbarKey(key);
    if(!section){
      return false;
    }
    closeAllTransformCustomDropdowns(section);
    setTransformCustomDropdownOpen(section, true, { focusInput: true });
    return true;
  };
  workspaceToolbar.closeCustomTransformEditor = function closeCustomTransformEditor(toolbarKey){
    const key = String(toolbarKey || '').trim();
    if(!key){
      return false;
    }
    const section = findTransformSectionByToolbarKey(key);
    if(!section){
      return false;
    }
    setTransformCustomDropdownOpen(section, false);
    return true;
  };

  if(doc){
    const button = (id, label, icon, options) => Object.assign({ id, label, icon }, options || {});
    const capitalize = (value) => value ? value.charAt(0).toUpperCase() + value.slice(1) : '';
    const history = (key) => ({
      type: 'buttons',
      caption: 'History',
      ariaLabel: 'Undo and redo actions',
      buttons: [
        button(`undo${capitalize(key)}`, 'Undo', 'undo', {
          ariaLabel: 'Undo last change',
          title: 'Undo (Ctrl+Z)',
          dataset: { undoCommand: 'undo' },
          disabled: true
        }),
        button(`redo${capitalize(key)}`, 'Redo', 'redo', {
          ariaLabel: 'Redo last change',
          title: 'Redo (Ctrl+Shift+Z or Ctrl+Y)',
          dataset: { undoCommand: 'redo' },
          disabled: true
        })
      ]
    });
    const helpSection = (key) => ({
      id: `${key}-help`,
      type: 'buttons',
      tabLabel: 'Help',
      caption: 'Getting started, answers, and feedback',
      ariaLabel: 'Help and feedback',
      buttons: [
        button(`helpAbout${capitalize(key)}`, 'Help & About', 'help', {
          ariaLabel: 'Open Help and About',
          ariaHasPopup: 'dialog',
          title: 'Open Help and About',
          dataset: { helpOpen: 'true' }
        })
      ]
    });
    const dock = (scopeId, sectionIndex = 3) => ({
      id: `${scopeId}-${sectionIndex}-format`,
      type: 'dock',
      caption: 'Format',
      ariaLabel: 'Format controls',
      scopeId,
      hostId: `${scopeId}FontHost`,
      hint: DEFAULT_HINT
    });
    const exampleDataSection = key => ({
      type: 'buttons',
      tabLabel: 'Data',
      caption: 'Data',
      ariaLabel: 'Data actions',
      exampleButton: button(key === 'venn' ? 'sample' : `${key}LoadExample`,
        '', 'example', {
          ariaLabel: 'Load example data',
          title: 'Load example data',
          dataset: { loadExampleData: '1' }
        })
    });
    const dataTransformsSection = (key, replicates = false) => ({
      ...exampleDataSection(key),
      caption: 'Data transformation',
      ariaLabel: 'Input data transforms',
      transformSection: true,
      transformKey: key,
      replicates,
      buttons: [
        {
          type: 'checkbox',
          id: `${key}TransformMultiMode`,
          label: 'Multiple',
          title: 'Enable multiple transform selection mode',
          transformRow: 'selection',
          dataset: { transformMultiToggle: '1' }
        },
        button(`${key}TransformApplySelected`, 'Apply selected', null, {
          classes: ['workspace-toolbar__button--text-only'],
          title: 'Apply all selected transforms to create one data tab',
          hidden: true,
          transformRow: 'selection',
          dataset: { transformApply: '1' }
        }),
        button(`${key}TransformClearSelected`, 'Clear', null, {
          classes: ['workspace-toolbar__button--text-only'],
          title: 'Clear selected transforms',
          hidden: true,
          transformRow: 'selection',
          dataset: { transformClear: '1' }
        }),
        ...Object.entries(TRANSFORM_OPTIONS).map(([optionKey, option]) =>
          button(`${key}Transform${option.suffix}`, option.label, null, {
            classes: ['workspace-toolbar__button--text-only'],
            title: option.tooltip,
            dataset: { transformOption: optionKey, ...(optionKey === 'custom' ? { transformCustomTrigger: '1' } : {}) }
          })
        )
      ]
    });

    const openMenuItems = (key) => [
      {
        id: `open${capitalize(key)}Graph`,
        label: 'Open (.graph)',
        dataset: { fileAction: 'open' }
      }
    ];

    const directSaveButton = (id) => button(id, 'Save', 'save', {
      ariaLabel: 'Save changes',
      dataset: { fileAction: 'save' }
    });

    const buildMatchStylesSection = () => ({
      type: 'buttons',
      ariaLabel: 'Display and style actions',
      align: 'end',
      caption: '',
      buttons: [
        button(null, 'Match Styles', 'matchStyles', {
          ariaLabel: 'Match styles across open graphs',
          dataset: { styleSyncTrigger: '1' }
        }),
        button(null, 'Graph', 'graph', {
          ariaLabel: 'Graph',
          title: 'Hide graph',
          dataset: { panelVisibilityToggle: 'graph' },
          pressed: true
        }),
        button(null, 'Statistics', 'statistics', {
          ariaLabel: 'Statistics',
          title: 'Hide statistics',
          dataset: { panelVisibilityToggle: 'statistics' },
          pressed: true
        })
      ]
    });

    const TOOLBAR_DATA = {
      venn: {
        ariaLabel: 'Venn diagram actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openVenn', 'Open', 'open', { menuItems: openMenuItems('Venn') }),
              directSaveButton('saveVenn'),
              button('saveAsVenn', 'Save As', 'saveAs')
            ]
          },
          history('venn'),
          exampleDataSection('venn'),
          dock('venn', 2),
          buildMatchStylesSection()
        ]
      },
      box: {
        ariaLabel: 'Box plot actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openBox', 'Open', 'open', { menuItems: openMenuItems('Box') }),
              button('boxImport', 'Import', 'import'),
              directSaveButton('saveBox'),
              button('saveAsBox', 'Save As', 'saveAs')
            ]
          },
          history('box'),
          dataTransformsSection('box', true),
          dock('box'),
          buildMatchStylesSection()
        ]
      },
      scatter: {
        ariaLabel: 'Scatter plot actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openScatter', 'Open', 'open', { menuItems: openMenuItems('Scatter') }),
              button('scatterImport', 'Import', 'import'),
              directSaveButton('saveScatter'),
              button('saveAsScatter', 'Save As', 'saveAs')
            ]
          },
          history('scatter'),
          dataTransformsSection('scatter', true),
          dock('scatter'),
          buildMatchStylesSection()
        ]
      },
      pca: {
        ariaLabel: 'Dimensionality reduction actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openPca', 'Open', 'open', { menuItems: openMenuItems('Pca') }),
              button('pcaImport', 'Import', 'import'),
              directSaveButton('savePca'),
              button('saveAsPca', 'Save As', 'saveAs')
            ]
          },
          history('pca'),
          dataTransformsSection('pca', true),
          dock('pca'),
          buildMatchStylesSection()
        ]
      },
      line: {
        ariaLabel: 'Line graph actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openLine', 'Open', 'open', { menuItems: openMenuItems('Line') }),
              button('lineImport', 'Import', 'import'),
              directSaveButton('saveLine'),
              button('saveAsLine', 'Save As', 'saveAs')
            ]
          },
          history('line'),
          dataTransformsSection('line', true),
          dock('line'),
          buildMatchStylesSection()
        ]
      },
      heatmap: {
        ariaLabel: 'Heatmap actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openHeatmap', 'Open', 'open', { menuItems: openMenuItems('Heatmap') }),
              button('heatmapImport', 'Import', 'import'),
              directSaveButton('saveHeatmap'),
              button('saveAsHeatmap', 'Save As', 'saveAs')
            ]
          },
          history('heatmap'),
          dataTransformsSection('heatmap'),
          dock('heatmap'),
          buildMatchStylesSection()
        ]
      },
      surface: {
        ariaLabel: 'Surface plot actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openSurface', 'Open', 'open', { menuItems: openMenuItems('Surface') }),
              button('surfaceImport', 'Import', 'import'),
              directSaveButton('saveSurface'),
              button('saveAsSurface', 'Save As', 'saveAs')
            ]
          },
          history('surface'),
          dataTransformsSection('surface'),
          dock('surface'),
          buildMatchStylesSection()
        ]
      },
      roc: {
        ariaLabel: 'ROC and PR curve actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openRoc', 'Open', 'open', { menuItems: openMenuItems('Roc') }),
              button('rocImport', 'Import', 'import'),
              directSaveButton('saveRoc'),
              button('saveAsRoc', 'Save As', 'saveAs')
            ]
          },
          history('roc'),
          exampleDataSection('roc'),
          dock('roc', 2),
          buildMatchStylesSection()
        ]
      },
      survival: {
        ariaLabel: 'Survival analysis actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openSurvival', 'Open', 'open', { menuItems: openMenuItems('Survival') }),
              button('survivalImport', 'Import', 'import'),
              directSaveButton('saveSurvival'),
              button('saveAsSurvival', 'Save As', 'saveAs')
            ]
          },
          history('survival'),
          exampleDataSection('survival'),
          dock('survival', 2),
          buildMatchStylesSection()
        ]
      },
      hist: {
        ariaLabel: 'Histogram actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openHist', 'Open', 'open', { menuItems: openMenuItems('Hist') }),
              button('histImport', 'Import', 'import'),
              directSaveButton('saveHist'),
              button('saveAsHist', 'Save As', 'saveAs')
            ]
          },
          history('hist'),
          dataTransformsSection('hist'),
          dock('hist'),
          buildMatchStylesSection()
        ]
      },
      pie: {
        ariaLabel: 'Proportion graph actions',
        sections: [
          {
            type: 'buttons',
            caption: 'File',
            ariaLabel: 'File actions',
            buttons: [
              button('openPie', 'Open', 'open', { menuItems: openMenuItems('Pie') }),
              button('pieImport', 'Import', 'import'),
              directSaveButton('savePie'),
              button('saveAsPie', 'Save As', 'saveAs')
            ]
          },
          history('pie'),
          exampleDataSection('pie'),
          dock('pie', 2),
          buildMatchStylesSection()
        ]
      }
    };

    Object.keys(TOOLBAR_DATA).forEach(key => {
      const config = TOOLBAR_DATA[key];
      registerToolbar(key, Object.assign({}, config, {
        sections: [...(config.sections || []), helpSection(key)]
      }));
    });

    renderAllToolbars();
    ensureNumericWheelHandlers();
    ensureUndoSubscription();
    syncUndoButtonsAvailability();
    if(doc.readyState === 'loading'){
      doc.addEventListener('DOMContentLoaded', () => {
        renderAllToolbars();
        ensureNumericWheelHandlers();
        ensureUndoSubscription();
        syncUndoButtonsAvailability();
      }, { once: true });
    }

    if(doc){
      doc.addEventListener('click', handleUndoCommandClick, true);
      doc.addEventListener('click', event => {
        const action = event.target?.closest?.('button[data-plot-example-action]');
        if(!action) return;
        const owner = global.Main?.session?.getActiveTab?.();
        const root = owner && Shared.workspaceTabs?.getMountedRoot?.(owner.id, owner.type);
        if(!root || root.dataset.workspaceTabId !== owner.id || !root.contains(action)) return;
        const example = root.querySelector('button[data-load-example-data]');
        if(!example || example.disabled) return;
        example.click();
      });
    }
  }
})(window);
