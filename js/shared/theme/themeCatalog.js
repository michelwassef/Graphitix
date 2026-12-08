(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const namespace = Shared.themeCatalog = Shared.themeCatalog || {};

  const DEFAULT_SCHEME_ID = 'normal';
  const BASE_SCHEME_OPTION_IDS = Object.freeze(['normal', 'scientific', 'soft', 'grayscale', 'colorblind-8', 'dark']);
  // Paul Tol 2022.10 (BSD-3-Clause); py-ggsci 10f075ee (MIT). See libs/licenses.
  const UPSET_MEMBERSHIP_LIGHT = Object.freeze({ dotColor: '#111111', inactiveDotColor: '#b3b3b3' });
  const UPSET_MEMBERSHIP_DARK = Object.freeze({ dotColor: '#eeeeee', inactiveDotColor: '#666666' });
  const ADDITIONAL_CATEGORICAL_PALETTES = Object.freeze([
    Object.freeze({ id: 'tol-bright', label: 'Tol Bright', group: 'colorblind-friendly', colors: Object.freeze(['#4477aa', '#ee6677', '#228833', '#ccbb44', '#66ccee', '#aa3377', '#bbbbbb']) }),
    Object.freeze({ id: 'tol-muted', label: 'Tol Muted', group: 'colorblind-friendly', colors: Object.freeze(['#cc6677', '#332288', '#ddcc77', '#117733', '#88ccee', '#882255', '#44aa99', '#999933', '#aa4499']) }),
    Object.freeze({ id: 'tol-high-contrast', label: 'Tol High Contrast', group: 'colorblind-friendly', colors: Object.freeze(['#004488', '#ddaa33', '#bb5566']) }),
    Object.freeze({ id: 'aaas', label: 'Science (AAAS-inspired)', group: 'editorial', colors: Object.freeze(['#3b4992', '#ee0000', '#008b45', '#631879', '#008280', '#bb0021', '#5f559b', '#a20056', '#808180', '#1b1919']) }),
    Object.freeze({ id: 'jco', label: 'JCO-inspired', group: 'editorial', colors: Object.freeze(['#0073c2', '#efc000', '#868686', '#cd534c', '#7aa6dc', '#003c67', '#8f7700', '#3b3b3b', '#a73030', '#4a6990']) }),
    Object.freeze({ id: 'jama', label: 'JAMA-inspired', group: 'editorial', colors: Object.freeze(['#374e55', '#df8f44', '#00a1d5', '#b24745', '#79af97', '#6a6599', '#80796b']) }),
    Object.freeze({ id: 'npg', label: 'NPG-inspired', group: 'editorial', colors: Object.freeze(['#e64b35', '#4dbbd5', '#00a087', '#3c5488', '#f39b7f', '#8491b4', '#91d1c2', '#dc0000', '#7e6148', '#b09c85']) })
  ]);
  const SURFACE_SCHEME_OPTION_IDS = Object.freeze(['surface-viridis', 'surface-plasma', 'surface-magma', 'surface-turbo', 'surface-bluered', 'surface-grayscale', 'dark']);
  // Historical preset values must not depend on mutable component defaults.
  const DEFAULT_CLASSIC_CATEGORICAL = Object.freeze([
    '#0000ff', '#ff0000', '#00aa00', '#ff8c00', '#800080',
    '#00a6d6', '#8b4513', '#ff1493', '#666666'
  ]);
  const DEFAULT_SCIENTIFIC_TOKENS = Object.freeze({
    axisColor: '#000000',
    gridColor: '#dddddd',
    borderColor: '#000000',
    textColor: '#000000',
    background: '#ffffff'
  });
  const SURFACE_LIGHT_TOKENS = Object.freeze({
    axisColor: '#3b3b3b',
    gridColor: '#dddddd',
    borderColor: '#3b3b3b',
    textColor: '#000000',
    background: '#ffffff'
  });
  const DEFAULT_BOX_CLASSIC_CATEGORICAL = Object.freeze([
    '#0000ff', '#ff0000', '#00aa00', '#ff8c00', '#800080', '#00a6d6', '#8b4513', '#ff1493'
  ]);
  const DEFAULT_BOX_GRAYSCALE_FILL = '#D1D1D1';
  const DEFAULT_BOX_GRAYSCALE_CATEGORICAL = Object.freeze([
    DEFAULT_BOX_GRAYSCALE_FILL, '#4d4d4d', '#a6a6a6', '#000000', '#c9c9c9', '#e0e0e0'
  ]);
  const DEFAULT_HIST_DISTRIBUTION_COLORS = Object.freeze([
    '#ff0000', '#00aa00', '#ff8c00', '#800080', '#00a6d6'
  ]);
  const DEFAULT_HEATMAP_DIVERGING = Object.freeze({
    negative: '#0000ff',
    zero: '#ffffff',
    positive: '#ff0000'
  });
  const DEFAULT_VENN_SCIENTIFIC = Object.freeze({
    colorA: '#0000ff',
    colorB: '#ff0000',
    colorC: '#00aa00',
    borderColor: '#000000',
    upset: Object.freeze({
      barColor: '#000000',
      setBarColor: '#000000',
      dotColor: '#000000',
      inactiveDotColor: '#cfcfcf',
      gridColor: '#e5e7eb',
      axisColor: '#000000'
    })
  });
  const SCIENTIFIC_TYPE_DEFAULTS = Object.freeze({
    box: Object.freeze({
      fill: '#0000ff',
      border: '#000000',
      summaryColor: '#ff0000',
      significanceColor: '#000000',
      categorical: DEFAULT_BOX_CLASSIC_CATEGORICAL
    }),
    scatter: Object.freeze({
      fill: '#0000ff',
      border: '#000000',
      overlayTrend: '#ff0000',
      overlayConfidence: '#ff8c00',
      overlayPrediction: '#00aa00',
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    pca: Object.freeze({
      fill: '#0000ff',
      border: '#000000',
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    line: Object.freeze({
      fill: '#0000ff',
      border: '#0000ff',
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    roc: Object.freeze({
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    survival: Object.freeze({
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    pie: Object.freeze({
      borderColor: '#ffffff',
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    hist: Object.freeze({
      fill: '#0000ff',
      border: '#000000',
      distributionColors: DEFAULT_HIST_DISTRIBUTION_COLORS,
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL.slice())
    }),
    heatmap: Object.freeze({
      diverging: DEFAULT_HEATMAP_DIVERGING,
      dendrogramColor: '#3d3d3d'
    }),
    surface: Object.freeze({
      surfaceRamp: 'viridis',
      axisColor: '#3b3b3b',
      textColor: '#000000',
      backgroundColor: '#ffffff'
    }),
    venn: DEFAULT_VENN_SCIENTIFIC
  });
  const SCIENTIFIC_TYPE_CATEGORICAL = Object.freeze({
    box: SCIENTIFIC_TYPE_DEFAULTS.box.categorical,
    scatter: SCIENTIFIC_TYPE_DEFAULTS.scatter.categorical,
    pca: SCIENTIFIC_TYPE_DEFAULTS.pca.categorical,
    line: SCIENTIFIC_TYPE_DEFAULTS.line.categorical,
    roc: SCIENTIFIC_TYPE_DEFAULTS.roc.categorical,
    survival: SCIENTIFIC_TYPE_DEFAULTS.survival.categorical,
    pie: SCIENTIFIC_TYPE_DEFAULTS.pie.categorical,
    hist: SCIENTIFIC_TYPE_DEFAULTS.hist.categorical,
    venn: Object.freeze([
      DEFAULT_VENN_SCIENTIFIC.colorA,
      DEFAULT_VENN_SCIENTIFIC.colorB,
      DEFAULT_VENN_SCIENTIFIC.colorC
    ])
  });

  // Existing IDs retain their exact definitions for archive compatibility.
  const LEGACY_SCHEMES = Object.freeze({
    scientific: Object.freeze({
      id: 'scientific',
      label: 'Color (vivid)',
      categorical: Object.freeze(DEFAULT_CLASSIC_CATEGORICAL),
      sequential: Object.freeze(['#0000ff', '#4f4fff', '#ff0000', '#00aa00', '#ff8c00', '#800080']),
      diverging: DEFAULT_HEATMAP_DIVERGING,
      tokens: DEFAULT_SCIENTIFIC_TOKENS,
      densityPalette: 'viridis',
      surfaceRamp: 'viridis'
    }),
    soft: Object.freeze({
      id: 'soft',
      label: 'Color (soft)',
      categorical: Object.freeze(['#4e79a7', '#e15759', '#59a14f', '#f28e2b', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f']),
      sequential: Object.freeze(['#2f4b7c', '#4e79a7', '#76b7b2', '#a0cbe8', '#f4b183', '#e15759']),
      diverging: Object.freeze({ negative: '#4e79a7', zero: '#f7f7f7', positive: '#e15759' }),
      tokens: Object.freeze({ axisColor: '#222222', gridColor: '#d8d8d8', borderColor: '#222222', textColor: '#222222', background: '#ffffff' }),
      densityPalette: 'cividis',
      surfaceRamp: 'viridis'
    }),
    normal: Object.freeze({
      id: 'normal',
      label: 'Color (normal)',
      categorical: Object.freeze(['#1f77b4', '#e41a1c', '#4daf4a', '#984ea3', '#ff7f00', '#ffff33', '#a65628', '#f781bf', '#999999']),
      sequential: Object.freeze(['#1f77b4', '#e41a1c', '#4daf4a', '#984ea3', '#ff7f00', '#a65628']),
      diverging: Object.freeze({ negative: '#1f77b4', zero: '#f7f7f7', positive: '#e41a1c' }),
      tokens: Object.freeze({ axisColor: '#111111', gridColor: '#d4d4d4', borderColor: '#111111', textColor: '#111111', background: '#ffffff' }),
      densityPalette: 'viridis',
      surfaceRamp: 'viridis'
    }),
    grayscale: Object.freeze({
      id: 'grayscale',
      label: 'Grayscale',
      categorical: Object.freeze(['#000000', '#333333', '#555555', '#777777', '#999999', '#b3b3b3', '#cccccc', '#e0e0e0', '#f0f0f0']),
      sequential: Object.freeze(['#000000', '#2e2e2e', '#525252', '#737373', '#969696', '#bdbdbd', '#e0e0e0']),
      diverging: Object.freeze({ negative: '#7a7a7a', zero: '#ffffff', positive: '#000000' }),
      tokens: Object.freeze({ axisColor: '#000000', gridColor: '#d0d0d0', borderColor: '#000000', textColor: '#000000', background: '#ffffff' }),
      densityPalette: 'grayscale',
      surfaceRamp: 'grayscale'
    }),
    colorblind: Object.freeze({
      id: 'colorblind',
      // Retained for graphs saved before the eight-color preset was introduced.
      label: 'Colorblind-friendly (saved)',
      categorical: Object.freeze(['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#000000', '#999999', '#f0e442']),
      sequential: Object.freeze(['#00204c', '#17355e', '#3d5a73', '#657f88', '#91a79c', '#c1d1af', '#f6fbd1']),
      diverging: Object.freeze({ negative: '#0072b2', zero: '#f7f7f7', positive: '#d55e00' }),
      tokens: Object.freeze({ axisColor: '#111111', gridColor: '#d0d0d0', borderColor: '#111111', textColor: '#111111', background: '#ffffff' }),
      densityPalette: 'cividis',
      surfaceRamp: 'viridis'
    }),
    dark: Object.freeze({
      id: 'dark',
      label: 'Pastel',
      categorical: Object.freeze(['#4db6ff', '#ffb74d', '#81c784', '#ef9a9a', '#ba68c8', '#4dd0e1', '#ffd54f', '#f48fb1', '#aed581']),
      sequential: Object.freeze(['#132b43', '#1d4e89', '#2a9d8f', '#52b788', '#95d5b2', '#d8f3dc']),
      diverging: Object.freeze({ negative: '#4f83cc', zero: '#303030', positive: '#ef6f6c' }),
      tokens: Object.freeze({ axisColor: '#e6e6e6', gridColor: '#5b5b5b', borderColor: '#e6e6e6', textColor: '#f2f2f2', background: '#000000' }),
      densityPalette: 'inferno',
      surfaceRamp: 'magma'
    }),
    'surface-viridis': Object.freeze({
      id: 'surface-viridis',
      label: 'Viridis',
      categorical: Object.freeze(['#440154', '#3b528b', '#21908d', '#5dc863', '#fde725']),
      sequential: Object.freeze(['#440154', '#3b528b', '#21908d', '#5dc863', '#fde725']),
      diverging: Object.freeze({ negative: '#440154', zero: '#21908d', positive: '#fde725' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'viridis',
      surfaceRamp: 'viridis'
    }),
    'surface-plasma': Object.freeze({
      id: 'surface-plasma',
      label: 'Plasma',
      categorical: Object.freeze(['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921']),
      sequential: Object.freeze(['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921']),
      diverging: Object.freeze({ negative: '#0d0887', zero: '#b12a90', positive: '#f0f921' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'plasma',
      surfaceRamp: 'plasma'
    }),
    'surface-magma': Object.freeze({
      id: 'surface-magma',
      label: 'Magma',
      categorical: Object.freeze(['#0c081b', '#2a115b', '#5c1f78', '#933d6c', '#c75b54', '#f48834', '#fbf671']),
      sequential: Object.freeze(['#0c081b', '#2a115b', '#5c1f78', '#933d6c', '#c75b54', '#f48834', '#fbf671']),
      diverging: Object.freeze({ negative: '#0c081b', zero: '#5c1f78', positive: '#fbf671' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'magma',
      surfaceRamp: 'magma'
    }),
    'surface-turbo': Object.freeze({
      id: 'surface-turbo',
      label: 'Turbo',
      categorical: Object.freeze(['#30123b', '#4145ab', '#2f9df4', '#43ecb0', '#fde54c', '#f45f2a', '#821529']),
      sequential: Object.freeze(['#30123b', '#4145ab', '#2f9df4', '#43ecb0', '#fde54c', '#f45f2a', '#821529']),
      diverging: Object.freeze({ negative: '#30123b', zero: '#43ecb0', positive: '#f45f2a' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'turbo',
      surfaceRamp: 'turbo'
    }),
    'surface-bluered': Object.freeze({
      id: 'surface-bluered',
      label: 'Blue-Red',
      categorical: Object.freeze(['#1f77b4', '#6baed6', '#c7e9ff', '#fee0d2', '#fcbba1', '#ef3b2c']),
      sequential: Object.freeze(['#1f77b4', '#6baed6', '#c7e9ff', '#fee0d2', '#fcbba1', '#ef3b2c']),
      diverging: Object.freeze({ negative: '#1f77b4', zero: '#c7e9ff', positive: '#ef3b2c' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'bluered',
      surfaceRamp: 'bluered'
    }),
    'surface-grayscale': Object.freeze({
      id: 'surface-grayscale',
      label: 'Grayscale',
      categorical: Object.freeze(['#000000', '#2e2e2e', '#525252', '#737373', '#969696', '#bdbdbd', '#e0e0e0', '#ffffff']),
      sequential: Object.freeze(['#000000', '#2e2e2e', '#525252', '#737373', '#969696', '#bdbdbd', '#e0e0e0', '#ffffff']),
      diverging: Object.freeze({ negative: '#000000', zero: '#737373', positive: '#ffffff' }),
      tokens: SURFACE_LIGHT_TOKENS,
      densityPalette: 'grayscale',
      surfaceRamp: 'grayscale'
    })
  });

  // Paired appearances are explicit catalog entries, not runtime HSL transforms.
  // The persisted ID fully identifies both choices, so component captures and
  // old archives need no new state field or inferred migration.
  const SCHEMES = Object.freeze((() => {
    const schemes = {
      ...LEGACY_SCHEMES,
      'colorblind-8': Object.freeze({
        ...LEGACY_SCHEMES.colorblind,
        id: 'colorblind-8',
        label: 'Colorblind-friendly',
        categorical: Object.freeze(['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#000000', '#f0e442'])
      })
    };
    // Only categorical definitions are new; quantitative scales remain independent.
    ADDITIONAL_CATEGORICAL_PALETTES.forEach(({ id, label, group, colors }) => {
      schemes[id] = Object.freeze({
        ...LEGACY_SCHEMES.normal, id, label, group, categorical: colors, membership: UPSET_MEMBERSHIP_LIGHT
      });
    });
    Object.entries(schemes).forEach(([id, scheme]) => {
      if(id === 'dark') return;
      schemes[`${id}-dark`] = Object.freeze({
        ...scheme,
        id: `${id}-dark`,
        paletteId: id,
        appearance: 'dark',
        categorical: scheme.categorical,
        tokens: LEGACY_SCHEMES.dark.tokens,
        ...(scheme.membership ? { membership: UPSET_MEMBERSHIP_DARK } : {})
      });
    });
    schemes['dark-light'] = Object.freeze({
      ...LEGACY_SCHEMES.dark,
      id: 'dark-light',
      paletteId: 'dark',
      appearance: 'light',
      categorical: LEGACY_SCHEMES.dark.categorical,
      tokens: LEGACY_SCHEMES.normal.tokens
    });
    return schemes;
  })());

  const DEFAULT_TYPE_SCHEME_IDS = Object.freeze({
    box: 'grayscale',
    surface: 'surface-viridis'
  });
  const state = {
    typeDefaults: { ...DEFAULT_TYPE_SCHEME_IDS }
  };

  function normalizeId(value){
    const raw = String(value || '').trim().toLowerCase();
    return raw || '';
  }

  function cloneValue(value){
    if(value === null || value === undefined){ return value; }
    try{ return JSON.parse(JSON.stringify(value)); }catch(_err){ return value; }
  }

  function getScheme(id, fallbackId){
    const key = normalizeId(id);
    if(Object.hasOwn(SCHEMES, key)) return SCHEMES[key];
    const fallback = normalizeId(fallbackId);
    return Object.hasOwn(SCHEMES, fallback) ? SCHEMES[fallback] : null;
  }

  function list(){
    return Object.keys(SCHEMES).sort().map(key => SCHEMES[key]);
  }

  function schemeIdentity(id){
    const key = String(id || '').trim().toLowerCase();
    const scheme = getScheme(key);
    return {
      paletteId: scheme?.paletteId || (scheme ? key : DEFAULT_SCHEME_ID),
      appearance: scheme?.appearance || (key === 'dark' ? 'dark' : 'light')
    };
  }

  function isDarkScheme(id){
    return schemeIdentity(id).appearance === 'dark';
  }

  function composeSchemeId(paletteId, appearance){
    const base = schemeIdentity(paletteId).paletteId;
    if(base === 'dark') return appearance === 'dark' ? 'dark' : 'dark-light';
    return appearance === 'dark' ? `${base}-dark` : base;
  }

  function getScientificDefaults(type){
    return SCIENTIFIC_TYPE_DEFAULTS[type] || null;
  }

  function resolveCategoricalPalette(type, scheme){
    if(type === 'box' && schemeIdentity(scheme.id).paletteId === 'grayscale') return DEFAULT_BOX_GRAYSCALE_CATEGORICAL;
    const base = Array.isArray(scheme?.categorical) ? scheme.categorical : [];
    if(!base.length){
      return [];
    }
    if(schemeIdentity(scheme?.id).paletteId !== 'scientific'){
      return base;
    }
    const override = SCIENTIFIC_TYPE_CATEGORICAL[type];
    return Array.isArray(override) && override.length ? override : base;
  }

  function setTypeDefault(type, schemeId){
    const t = normalizeId(type);
    const s = normalizeId(schemeId);
    if(!t || !s) return false;
    state.typeDefaults[t] = s;
    return true;
  }

  function getTypeDefault(type, fallback){
    const t = normalizeId(type);
    return state.typeDefaults[t] || normalizeId(fallback || DEFAULT_SCHEME_ID);
  }

  function getTypeOptions(type){
    const t = normalizeId(type);
    if(!Object.hasOwn(SCIENTIFIC_TYPE_DEFAULTS, t)) return [];
    if(t === 'surface') return SURFACE_SCHEME_OPTION_IDS.slice();
    if(t === 'heatmap') return BASE_SCHEME_OPTION_IDS.slice();
    return [...BASE_SCHEME_OPTION_IDS, ...ADDITIONAL_CATEGORICAL_PALETTES.map(palette => palette.id)];
  }

  namespace.defaultSchemeId = DEFAULT_SCHEME_ID;
  namespace.schemeIdentity = schemeIdentity;
  namespace.isDarkScheme = isDarkScheme;
  namespace.composeSchemeId = composeSchemeId;
  namespace.getScientificDefaults = getScientificDefaults;
  namespace.resolveCategoricalPalette = resolveCategoricalPalette;
  namespace.getScheme = getScheme;
  namespace.list = list;
  namespace.setTypeDefault = setTypeDefault;
  namespace.getTypeDefault = getTypeDefault;
  namespace.getTypeOptions = getTypeOptions;
  namespace.snapshot = function snapshot(){
    return {
      schemes: cloneValue(SCHEMES),
      typeDefaults: cloneValue(state.typeDefaults),
      typeOptions: Object.fromEntries(Object.keys(SCIENTIFIC_TYPE_DEFAULTS).map(type => [type, getTypeOptions(type)]))
    };
  };
})(window);
