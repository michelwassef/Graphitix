(function initQuantitativeRamp(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const namespace = Shared.quantitativeRamp = Shared.quantitativeRamp || {};

  function hexToRgb(hex){
    const normalized = hex?.toString?.().replace('#', '');
    if(!normalized || normalized.length < 6) return { r: 200, g: 200, b: 200 };
    const bigint = parseInt(normalized, 16);
    const r = (bigint >> 16) & 255;
    const g = (bigint >> 8) & 255;
    const b = bigint & 255;
    return { r, g, b };
  }

  const MAX_PALETTE_STOPS = 256;
  const rgbCss = (r,g,b) => `rgb(${r},${g},${b})`;
  const rgbHex = (r,g,b) => '#' + [r,g,b].map(value => value.toString(16).padStart(2,'0')).join('');

  function mixColor(a, b, t, format = rgbCss){
    const clamped = Math.min(1, Math.max(0, t));
    const r = Math.round(a.r + (b.r - a.r) * clamped);
    const g = Math.round(a.g + (b.g - a.g) * clamped);
    const bVal = Math.round(a.b + (b.b - a.b) * clamped);
    return format(r,g,bVal);
  }

  // Distance to the next representable number at the magnitude of value.
  // Read the exponent directly: log2 may round across a power-of-two edge.
  const exponentView = new DataView(new ArrayBuffer(8));
  function ulp(value){
    exponentView.setFloat64(0, value, false);
    const exponent = (exponentView.getUint32(0, false) >>> 20) & 0x7ff;
    return exponent ? 2 ** (exponent - 1075) : Number.MIN_VALUE;
  }

  function mixTowardNext(a, b, remaining, format){
    const channel = (start, end) => end - Math.sign(end - start)
      * Math.floor(Math.abs(end - start) * remaining);
    return format(channel(a.r, b.r), channel(a.g, b.g), channel(a.b, b.b));
  }

  function compileEndpointSampler(colors, lo, hi, format = rgbCss){
    const rgb = colors.map(hexToRgb);
    const last = rgb.length - 1;
    const step = (hi - lo) / last;
    if(!Number.isFinite(step) || step <= 0) return null;
    const bounds = [lo];
    for(let i = 1; i < last; i++) bounds.push(bounds[i - 1] + step);
    bounds.push(hi);
    // A value-space lattice too narrow to separate the two stop-equality
    // neighborhoods must be evaluated in normalized palette coordinates.
    if(bounds.some((value, i) => i > 0
      && value - bounds[i - 1] <= 4 * Math.max(ulp(value), ulp(bounds[i - 1])))) return null;
    const exact = index => {
      const { r, g, b } = rgb[index];
      return format(r, g, b);
    };
    return value => {
      if(value <= lo) return exact(0);
      if(value >= hi) return exact(last);
      let lower = 0, upper = last;
      while(upper - lower > 1){
        const mid = (lower + upper) >>> 1;
        if(value < bounds[mid]) upper = mid;
        else lower = mid;
      }
      const tolerance = 2 * ulp(value);
      if(value - bounds[lower] <= tolerance) return exact(lower);
      if(bounds[upper] - value <= tolerance) return exact(upper);
      const remaining = 1 - (value - bounds[lower]) / (bounds[upper] - bounds[lower]);
      return mixTowardNext(rgb[lower], rgb[upper], remaining, format);
    };
  }

  // Standard 256-sample perceptual palettes (Matplotlib 3.10.9, CC0 color maps
  // by Nathaniel Smith, Stefan van der Walt and Eric Firing). Distinct IDs
  // preserve historical short-stop palettes and archived selections.
  const FULL_PERCEPTUAL_RAMPS = Object.freeze({
    'viridis-256': Object.freeze([
      '#440154', '#440256', '#450457', '#450559', '#46075a', '#46085c', '#460a5d', '#460b5e',
      '#470d60', '#470e61', '#471063', '#471164', '#471365', '#481467', '#481668', '#481769',
      '#48186a', '#481a6c', '#481b6d', '#481c6e', '#481d6f', '#481f70', '#482071', '#482173',
      '#482374', '#482475', '#482576', '#482677', '#482878', '#482979', '#472a7a', '#472c7a',
      '#472d7b', '#472e7c', '#472f7d', '#46307e', '#46327e', '#46337f', '#463480', '#453581',
      '#453781', '#453882', '#443983', '#443a83', '#443b84', '#433d84', '#433e85', '#423f85',
      '#424086', '#424186', '#414287', '#414487', '#404588', '#404688', '#3f4788', '#3f4889',
      '#3e4989', '#3e4a89', '#3e4c8a', '#3d4d8a', '#3d4e8a', '#3c4f8a', '#3c508b', '#3b518b',
      '#3b528b', '#3a538b', '#3a548c', '#39558c', '#39568c', '#38588c', '#38598c', '#375a8c',
      '#375b8d', '#365c8d', '#365d8d', '#355e8d', '#355f8d', '#34608d', '#34618d', '#33628d',
      '#33638d', '#32648e', '#32658e', '#31668e', '#31678e', '#31688e', '#30698e', '#306a8e',
      '#2f6b8e', '#2f6c8e', '#2e6d8e', '#2e6e8e', '#2e6f8e', '#2d708e', '#2d718e', '#2c718e',
      '#2c728e', '#2c738e', '#2b748e', '#2b758e', '#2a768e', '#2a778e', '#2a788e', '#29798e',
      '#297a8e', '#297b8e', '#287c8e', '#287d8e', '#277e8e', '#277f8e', '#27808e', '#26818e',
      '#26828e', '#26828e', '#25838e', '#25848e', '#25858e', '#24868e', '#24878e', '#23888e',
      '#23898e', '#238a8d', '#228b8d', '#228c8d', '#228d8d', '#218e8d', '#218f8d', '#21908d',
      '#21918c', '#20928c', '#20928c', '#20938c', '#1f948c', '#1f958b', '#1f968b', '#1f978b',
      '#1f988b', '#1f998a', '#1f9a8a', '#1e9b8a', '#1e9c89', '#1e9d89', '#1f9e89', '#1f9f88',
      '#1fa088', '#1fa188', '#1fa187', '#1fa287', '#20a386', '#20a486', '#21a585', '#21a685',
      '#22a785', '#22a884', '#23a983', '#24aa83', '#25ab82', '#25ac82', '#26ad81', '#27ad81',
      '#28ae80', '#29af7f', '#2ab07f', '#2cb17e', '#2db27d', '#2eb37c', '#2fb47c', '#31b57b',
      '#32b67a', '#34b679', '#35b779', '#37b878', '#38b977', '#3aba76', '#3bbb75', '#3dbc74',
      '#3fbc73', '#40bd72', '#42be71', '#44bf70', '#46c06f', '#48c16e', '#4ac16d', '#4cc26c',
      '#4ec36b', '#50c46a', '#52c569', '#54c568', '#56c667', '#58c765', '#5ac864', '#5cc863',
      '#5ec962', '#60ca60', '#63cb5f', '#65cb5e', '#67cc5c', '#69cd5b', '#6ccd5a', '#6ece58',
      '#70cf57', '#73d056', '#75d054', '#77d153', '#7ad151', '#7cd250', '#7fd34e', '#81d34d',
      '#84d44b', '#86d549', '#89d548', '#8bd646', '#8ed645', '#90d743', '#93d741', '#95d840',
      '#98d83e', '#9bd93c', '#9dd93b', '#a0da39', '#a2da37', '#a5db36', '#a8db34', '#aadc32',
      '#addc30', '#b0dd2f', '#b2dd2d', '#b5de2b', '#b8de29', '#bade28', '#bddf26', '#c0df25',
      '#c2df23', '#c5e021', '#c8e020', '#cae11f', '#cde11d', '#d0e11c', '#d2e21b', '#d5e21a',
      '#d8e219', '#dae319', '#dde318', '#dfe318', '#e2e418', '#e5e419', '#e7e419', '#eae51a',
      '#ece51b', '#efe51c', '#f1e51d', '#f4e61e', '#f6e620', '#f8e621', '#fbe723', '#fde725'
    ]),
    'magma-256': Object.freeze([
      '#000004', '#010005', '#010106', '#010108', '#020109', '#02020b', '#02020d', '#03030f',
      '#030312', '#040414', '#050416', '#060518', '#06051a', '#07061c', '#08071e', '#090720',
      '#0a0822', '#0b0924', '#0c0926', '#0d0a29', '#0e0b2b', '#100b2d', '#110c2f', '#120d31',
      '#130d34', '#140e36', '#150e38', '#160f3b', '#180f3d', '#19103f', '#1a1042', '#1c1044',
      '#1d1147', '#1e1149', '#20114b', '#21114e', '#221150', '#241253', '#251255', '#271258',
      '#29115a', '#2a115c', '#2c115f', '#2d1161', '#2f1163', '#311165', '#331067', '#341069',
      '#36106b', '#38106c', '#390f6e', '#3b0f70', '#3d0f71', '#3f0f72', '#400f74', '#420f75',
      '#440f76', '#451077', '#471078', '#491078', '#4a1079', '#4c117a', '#4e117b', '#4f127b',
      '#51127c', '#52137c', '#54137d', '#56147d', '#57157e', '#59157e', '#5a167e', '#5c167f',
      '#5d177f', '#5f187f', '#601880', '#621980', '#641a80', '#651a80', '#671b80', '#681c81',
      '#6a1c81', '#6b1d81', '#6d1d81', '#6e1e81', '#701f81', '#721f81', '#732081', '#752181',
      '#762181', '#782281', '#792282', '#7b2382', '#7c2382', '#7e2482', '#802582', '#812581',
      '#832681', '#842681', '#862781', '#882781', '#892881', '#8b2981', '#8c2981', '#8e2a81',
      '#902a81', '#912b81', '#932b80', '#942c80', '#962c80', '#982d80', '#992d80', '#9b2e7f',
      '#9c2e7f', '#9e2f7f', '#a02f7f', '#a1307e', '#a3307e', '#a5317e', '#a6317d', '#a8327d',
      '#aa337d', '#ab337c', '#ad347c', '#ae347b', '#b0357b', '#b2357b', '#b3367a', '#b5367a',
      '#b73779', '#b83779', '#ba3878', '#bc3978', '#bd3977', '#bf3a77', '#c03a76', '#c23b75',
      '#c43c75', '#c53c74', '#c73d73', '#c83e73', '#ca3e72', '#cc3f71', '#cd4071', '#cf4070',
      '#d0416f', '#d2426f', '#d3436e', '#d5446d', '#d6456c', '#d8456c', '#d9466b', '#db476a',
      '#dc4869', '#de4968', '#df4a68', '#e04c67', '#e24d66', '#e34e65', '#e44f64', '#e55064',
      '#e75263', '#e85362', '#e95462', '#ea5661', '#eb5760', '#ec5860', '#ed5a5f', '#ee5b5e',
      '#ef5d5e', '#f05f5e', '#f1605d', '#f2625d', '#f2645c', '#f3655c', '#f4675c', '#f4695c',
      '#f56b5c', '#f66c5c', '#f66e5c', '#f7705c', '#f7725c', '#f8745c', '#f8765c', '#f9785d',
      '#f9795d', '#f97b5d', '#fa7d5e', '#fa7f5e', '#fa815f', '#fb835f', '#fb8560', '#fb8761',
      '#fc8961', '#fc8a62', '#fc8c63', '#fc8e64', '#fc9065', '#fd9266', '#fd9467', '#fd9668',
      '#fd9869', '#fd9a6a', '#fd9b6b', '#fe9d6c', '#fe9f6d', '#fea16e', '#fea36f', '#fea571',
      '#fea772', '#fea973', '#feaa74', '#feac76', '#feae77', '#feb078', '#feb27a', '#feb47b',
      '#feb67c', '#feb77e', '#feb97f', '#febb81', '#febd82', '#febf84', '#fec185', '#fec287',
      '#fec488', '#fec68a', '#fec88c', '#feca8d', '#fecc8f', '#fecd90', '#fecf92', '#fed194',
      '#fed395', '#fed597', '#fed799', '#fed89a', '#fdda9c', '#fddc9e', '#fddea0', '#fde0a1',
      '#fde2a3', '#fde3a5', '#fde5a7', '#fde7a9', '#fde9aa', '#fdebac', '#fcecae', '#fceeb0',
      '#fcf0b2', '#fcf2b4', '#fcf4b6', '#fcf6b8', '#fcf7b9', '#fcf9bb', '#fcfbbd', '#fcfdbf'
    ]),
    'inferno-256': Object.freeze([
      '#000004', '#010005', '#010106', '#010108', '#02010a', '#02020c', '#02020e', '#030210',
      '#040312', '#040314', '#050417', '#060419', '#07051b', '#08051d', '#09061f', '#0a0722',
      '#0b0724', '#0c0826', '#0d0829', '#0e092b', '#10092d', '#110a30', '#120a32', '#140b34',
      '#150b37', '#160b39', '#180c3c', '#190c3e', '#1b0c41', '#1c0c43', '#1e0c45', '#1f0c48',
      '#210c4a', '#230c4c', '#240c4f', '#260c51', '#280b53', '#290b55', '#2b0b57', '#2d0b59',
      '#2f0a5b', '#310a5c', '#320a5e', '#340a5f', '#360961', '#380962', '#390963', '#3b0964',
      '#3d0965', '#3e0966', '#400a67', '#420a68', '#440a68', '#450a69', '#470b6a', '#490b6a',
      '#4a0c6b', '#4c0c6b', '#4d0d6c', '#4f0d6c', '#510e6c', '#520e6d', '#540f6d', '#550f6d',
      '#57106e', '#59106e', '#5a116e', '#5c126e', '#5d126e', '#5f136e', '#61136e', '#62146e',
      '#64156e', '#65156e', '#67166e', '#69166e', '#6a176e', '#6c186e', '#6d186e', '#6f196e',
      '#71196e', '#721a6e', '#741a6e', '#751b6e', '#771c6d', '#781c6d', '#7a1d6d', '#7c1d6d',
      '#7d1e6d', '#7f1e6c', '#801f6c', '#82206c', '#84206b', '#85216b', '#87216b', '#88226a',
      '#8a226a', '#8c2369', '#8d2369', '#8f2469', '#902568', '#922568', '#932667', '#952667',
      '#972766', '#982766', '#9a2865', '#9b2964', '#9d2964', '#9f2a63', '#a02a63', '#a22b62',
      '#a32c61', '#a52c60', '#a62d60', '#a82e5f', '#a92e5e', '#ab2f5e', '#ad305d', '#ae305c',
      '#b0315b', '#b1325a', '#b3325a', '#b43359', '#b63458', '#b73557', '#b93556', '#ba3655',
      '#bc3754', '#bd3853', '#bf3952', '#c03a51', '#c13a50', '#c33b4f', '#c43c4e', '#c63d4d',
      '#c73e4c', '#c83f4b', '#ca404a', '#cb4149', '#cc4248', '#ce4347', '#cf4446', '#d04545',
      '#d24644', '#d34743', '#d44842', '#d54a41', '#d74b3f', '#d84c3e', '#d94d3d', '#da4e3c',
      '#db503b', '#dd513a', '#de5238', '#df5337', '#e05536', '#e15635', '#e25734', '#e35933',
      '#e45a31', '#e55c30', '#e65d2f', '#e75e2e', '#e8602d', '#e9612b', '#ea632a', '#eb6429',
      '#eb6628', '#ec6726', '#ed6925', '#ee6a24', '#ef6c23', '#ef6e21', '#f06f20', '#f1711f',
      '#f1731d', '#f2741c', '#f3761b', '#f37819', '#f47918', '#f57b17', '#f57d15', '#f67e14',
      '#f68013', '#f78212', '#f78410', '#f8850f', '#f8870e', '#f8890c', '#f98b0b', '#f98c0a',
      '#f98e09', '#fa9008', '#fa9207', '#fa9407', '#fb9606', '#fb9706', '#fb9906', '#fb9b06',
      '#fb9d07', '#fc9f07', '#fca108', '#fca309', '#fca50a', '#fca60c', '#fca80d', '#fcaa0f',
      '#fcac11', '#fcae12', '#fcb014', '#fcb216', '#fcb418', '#fbb61a', '#fbb81d', '#fbba1f',
      '#fbbc21', '#fbbe23', '#fac026', '#fac228', '#fac42a', '#fac62d', '#f9c72f', '#f9c932',
      '#f9cb35', '#f8cd37', '#f8cf3a', '#f7d13d', '#f7d340', '#f6d543', '#f6d746', '#f5d949',
      '#f5db4c', '#f4dd4f', '#f4df53', '#f4e156', '#f3e35a', '#f3e55d', '#f2e661', '#f2e865',
      '#f2ea69', '#f1ec6d', '#f1ed71', '#f1ef75', '#f1f179', '#f2f27d', '#f2f482', '#f3f586',
      '#f3f68a', '#f4f88e', '#f5f992', '#f6fa96', '#f8fb9a', '#f9fc9d', '#fafda1', '#fcffa4'
    ]),
    'plasma-256': Object.freeze([
      '#0d0887', '#100788', '#130789', '#16078a', '#19068c', '#1b068d', '#1d068e', '#20068f',
      '#220690', '#240691', '#260591', '#280592', '#2a0593', '#2c0594', '#2e0595', '#2f0596',
      '#310597', '#330597', '#350498', '#370499', '#38049a', '#3a049a', '#3c049b', '#3e049c',
      '#3f049c', '#41049d', '#43039e', '#44039e', '#46039f', '#48039f', '#4903a0', '#4b03a1',
      '#4c02a1', '#4e02a2', '#5002a2', '#5102a3', '#5302a3', '#5502a4', '#5601a4', '#5801a4',
      '#5901a5', '#5b01a5', '#5c01a6', '#5e01a6', '#6001a6', '#6100a7', '#6300a7', '#6400a7',
      '#6600a7', '#6700a8', '#6900a8', '#6a00a8', '#6c00a8', '#6e00a8', '#6f00a8', '#7100a8',
      '#7201a8', '#7401a8', '#7501a8', '#7701a8', '#7801a8', '#7a02a8', '#7b02a8', '#7d03a8',
      '#7e03a8', '#8004a8', '#8104a7', '#8305a7', '#8405a7', '#8606a6', '#8707a6', '#8808a6',
      '#8a09a5', '#8b0aa5', '#8d0ba5', '#8e0ca4', '#8f0da4', '#910ea3', '#920fa3', '#9410a2',
      '#9511a1', '#9613a1', '#9814a0', '#99159f', '#9a169f', '#9c179e', '#9d189d', '#9e199d',
      '#a01a9c', '#a11b9b', '#a21d9a', '#a31e9a', '#a51f99', '#a62098', '#a72197', '#a82296',
      '#aa2395', '#ab2494', '#ac2694', '#ad2793', '#ae2892', '#b02991', '#b12a90', '#b22b8f',
      '#b32c8e', '#b42e8d', '#b52f8c', '#b6308b', '#b7318a', '#b83289', '#ba3388', '#bb3488',
      '#bc3587', '#bd3786', '#be3885', '#bf3984', '#c03a83', '#c13b82', '#c23c81', '#c33d80',
      '#c43e7f', '#c5407e', '#c6417d', '#c7427c', '#c8437b', '#c9447a', '#ca457a', '#cb4679',
      '#cc4778', '#cc4977', '#cd4a76', '#ce4b75', '#cf4c74', '#d04d73', '#d14e72', '#d24f71',
      '#d35171', '#d45270', '#d5536f', '#d5546e', '#d6556d', '#d7566c', '#d8576b', '#d9586a',
      '#da5a6a', '#da5b69', '#db5c68', '#dc5d67', '#dd5e66', '#de5f65', '#de6164', '#df6263',
      '#e06363', '#e16462', '#e26561', '#e26660', '#e3685f', '#e4695e', '#e56a5d', '#e56b5d',
      '#e66c5c', '#e76e5b', '#e76f5a', '#e87059', '#e97158', '#e97257', '#ea7457', '#eb7556',
      '#eb7655', '#ec7754', '#ed7953', '#ed7a52', '#ee7b51', '#ef7c51', '#ef7e50', '#f07f4f',
      '#f0804e', '#f1814d', '#f1834c', '#f2844b', '#f3854b', '#f3874a', '#f48849', '#f48948',
      '#f58b47', '#f58c46', '#f68d45', '#f68f44', '#f79044', '#f79143', '#f79342', '#f89441',
      '#f89540', '#f9973f', '#f9983e', '#f99a3e', '#fa9b3d', '#fa9c3c', '#fa9e3b', '#fb9f3a',
      '#fba139', '#fba238', '#fca338', '#fca537', '#fca636', '#fca835', '#fca934', '#fdab33',
      '#fdac33', '#fdae32', '#fdaf31', '#fdb130', '#fdb22f', '#fdb42f', '#fdb52e', '#feb72d',
      '#feb82c', '#feba2c', '#febb2b', '#febd2a', '#febe2a', '#fec029', '#fdc229', '#fdc328',
      '#fdc527', '#fdc627', '#fdc827', '#fdca26', '#fdcb26', '#fccd25', '#fcce25', '#fcd025',
      '#fcd225', '#fbd324', '#fbd524', '#fbd724', '#fad824', '#fada24', '#f9dc24', '#f9dd25',
      '#f8df25', '#f8e125', '#f7e225', '#f7e425', '#f6e626', '#f6e826', '#f5e926', '#f5eb27',
      '#f4ed27', '#f3ee27', '#f3f027', '#f2f227', '#f1f426', '#f1f525', '#f0f724', '#f0f921'
    ]),
  });

  const PRESET_RAMPS = Object.freeze({
    grayscale: ['#000000', '#2e2e2e', '#525252', '#737373', '#969696', '#bdbdbd', '#e0e0e0', '#ffffff'],
    viridis: ['#440154', '#3b528b', '#21908d', '#5dc863', '#fde725'],
    plasma: ['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921'],
    magma: ['#0c081b', '#2a115b', '#5c1f78', '#933d6c', '#c75b54', '#f48834', '#fbf671'],
    turbo: ['#30123b', '#4145ab', '#2f9df4', '#43ecb0', '#fde54c', '#f45f2a', '#821529'],
    bluered: ['#1f77b4', '#6baed6', '#c7e9ff', '#fee0d2', '#fcbba1', '#ef3b2c'],
    ...FULL_PERCEPTUAL_RAMPS
  });

  // The preset sample points are historical ordinary Surface colors.
  // Keep their identities and sample counts stable for archived projects.
  function compileRgbRamp(colors){
    if(!Array.isArray(colors) || colors.length < 2){
      throw new TypeError('A quantitative ramp requires at least two colors.');
    }
    const rgb = colors.map(hexToRgb);
    const last = rgb.length - 1;
    const css = ({r,g,b}) => `rgb(${r},${g},${b})`;
    const stops = Object.freeze(colors.map((color,index) => Object.freeze({
      offset: index / last * 100, color, cssColor: css(rgb[index])
    })));
    const colorAtSegment = (index, fraction, reverse = false, format = rgbCss) => {
      const a = rgb[index] || rgb[0];
      const b = rgb[Math.min(index + 1,last)] || rgb[last];
      return reverse ? mixColor(b,a,fraction,format) : mixColor(a,b,fraction,format);
    };
    const sampleAtRatio = (ratio, format) => {
      const scaled = Math.min(last,Math.max(0,ratio * last));
      const index = Math.floor(scaled);
      return colorAtSegment(index, scaled - index, false, format);
    };
    return Object.freeze({ stops, colorAtRatio: ratio => sampleAtRatio(ratio,rgbCss), colorAtSegment,
      hexAtRatio: ratio => sampleAtRatio(ratio,rgbHex),
      middleColor: css(rgb[Math.floor(rgb.length / 2)]) });
  }

  const presets = new Map(Object.entries(PRESET_RAMPS).map(([id,colors]) => [
    id, compileRgbRamp(colors)
  ]));
  // New selections are strict. Historical triples continue to use their
  // original RGB parser and neutral-outward rounding in heatmapScaleModel.
  function normalizePalette(palette){
    if(typeof palette === 'string' && presets.has(palette)) return palette;
    if(Array.isArray(palette) && palette.length >= 2 && palette.length <= MAX_PALETTE_STOPS
      && Array.from(palette).every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))){
      return Object.freeze(palette.slice());
    }
    throw new TypeError(`Expected a known palette or 2–${MAX_PALETTE_STOPS} RGB colors.`);
  }

  // Resampling is an explicit ordinary editing operation. Reading, rendering
  // and reopening a palette must never reduce or regenerate its stored stops.
  function resamplePalette(palette, count, interpolation = 'nearest'){
    const selection = normalizePalette(palette);
    normalizeScale({ interpolation });
    if(!Number.isInteger(count) || count < 2 || count > MAX_PALETTE_STOPS){
      throw new RangeError(`Select between 2 and ${MAX_PALETTE_STOPS} color stops.`);
    }
    if(Array.isArray(selection) && selection.length === count) return selection;
    const ramp = presets.get(selection) || compileRgbRamp(selection);
    const sample = interpolation === 'toward-next'
      ? compileEndpointSampler(ramp.stops.map(stop => stop.color), 0, 1, rgbHex) : ramp.hexAtRatio;
    return normalizePalette(Array.from({ length: count }, (_, index) => sample(index / (count - 1))));
  }

  function normalizeScale({ mode = 'linear', min = null, max = null, center = 0, interpolation = 'nearest', outOfRange = 'clip' } = {}){
    if(!['linear','centered','signed'].includes(mode) || (min !== null && !Number.isFinite(min))
      || (max !== null && !Number.isFinite(max)) || (min !== null && max !== null && min >= max)){
      throw new RangeError('Color limits must be finite and increasing.');
    }
    if(!['nearest', 'toward-next'].includes(interpolation)){
      throw new RangeError('Unknown color interpolation policy.');
    }
    if(!['clip','missing'].includes(outOfRange)) throw new RangeError('Unknown out-of-range color policy.');
    const policy = { ...(interpolation === 'nearest' ? {} : { interpolation }),
      ...(outOfRange === 'clip' ? {} : { outOfRange }) };
    if(mode !== 'centered') return Object.freeze({ mode, min, max, ...policy });
    if(!Number.isFinite(center) || (min !== null && min >= center) || (max !== null && max <= center)){
      throw new RangeError('The center must lie between the color limits.');
    }
    return Object.freeze({ mode, min, max, center, ...policy });
  }

  function normalizeStyle(style){
    if(style?.version !== 1) throw new TypeError('Unsupported quantitative color version.');
    return Object.freeze({ version: 1, palette: normalizePalette(style.palette),
      scale: normalizeScale(style.scale), ...normalizeMissingColor(style.missingColor) });
  }

  function normalizeMissingColor(color){
    if(color == null) return {};
    if(typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new TypeError('Expected an RGB missing-value color.');
    return { missingColor: color.toLowerCase() };
  }

  function editStyle(current, patch){
    const scale = { ...current.scale, ...patch.scale };
    if(patch.scale && Object.keys(patch.scale).some(key => key !== 'interpolation' && key !== 'outOfRange')) resolveDomain(current.stats, scale);
    let palette = patch.palette ?? current.palette;
    if(patch.stop){
      const { index, color } = patch.stop;
      if(!Array.isArray(palette) || !Number.isInteger(index) || index < 0 || index >= palette.length){
        throw new RangeError('Select a custom color stop.');
      }
      palette = palette.map((value, i) => i === index ? color : value);
    }
    return normalizeStyle({ version: 1, palette, scale,
      missingColor: Object.hasOwn(patch, 'missingColor') ? patch.missingColor : current.missingColor });
  }

  function fraction(value, lo, hi){
    if(value <= lo) return 0;
    if(value >= hi) return 1;
    const span = hi - lo;
    return Number.isFinite(span) ? (value - lo) / span
      : (value / 2 - lo / 2) / (hi / 2 - lo / 2);
  }

  function interpolate(lo, hi, ratio){
    if(ratio === 0) return lo;
    if(ratio === 1) return hi;
    return lo * (1 - ratio) + hi * ratio;
  }

  function resolveCenteredLimits(stats, scale){
    const { center } = scale;
    const extent = Math.max(Math.abs(stats.min - center), Math.abs(stats.max - center));
    let min = scale.min ?? center - extent;
    let max = scale.max ?? center + extent;
    // A constant exactly at the center can use the one supplied span.
    if(extent === 0 && scale.min === null) min = center - (max - center);
    if(extent === 0 && scale.max === null) max = center + (center - min);
    let paletteMin = 0;
    let paletteMax = 1;
    if(!Number.isFinite(min) || !Number.isFinite(max)){
      // Work in half units when a distance or its reflected endpoint
      // overflows. Intersect the ideal domain with the finite number range,
      // but retain the ideal symmetric color-distance normalization.
      const middle = center / 2;
      const left = middle - stats.min / 2;
      const right = stats.max / 2 - middle;
      const span = extent === 0
        ? (scale.min === null ? scale.max / 2 - middle : middle - scale.min / 2)
        : Math.max(left, right);
      const limit = Number.MAX_VALUE / 2;
      const lower = middle - span;
      const upper = middle + span;
      if(scale.min === null){
        // The observed far endpoint is already represented exactly.
        min = extent > 0 && left >= right ? stats.min : Math.max(-limit, lower) * 2;
        if(lower < -limit && !(extent > 0 && left >= right)){
          paletteMin = Math.max(0, 0.5 - (middle - min / 2) / span / 2);
        }
      }
      if(scale.max === null){
        max = extent > 0 && right >= left ? stats.max : Math.min(limit, upper) * 2;
        if(upper > limit && !(extent > 0 && right >= left)){
          paletteMax = Math.min(1, 0.5 + (max / 2 - middle) / span / 2);
        }
      }
    }
    // Floating-point cancellation must not exclude an observation on an
    // automatic side. Explicit manual clipping remains authoritative.
    if(scale.min === null) min = Math.min(min, stats.min);
    if(scale.max === null) max = Math.max(max, stats.max);
    // At an extreme center (or when the opposite span rounds to the
    // center) the unreachable half of the palette has no displayed width.
    if(min === center && max > center) paletteMin = 0.5;
    if(max === center && min < center) paletteMax = 0.5;
    const paletteRange = paletteMin !== 0 || paletteMax !== 1
      ? Object.freeze([paletteMin, paletteMax]) : null;
    return { min, max, paletteRange };
  }

  function resolveDomain(stats, settings, { persisted = false } = {}){
    const scale = normalizeScale(settings);
    const { center } = scale;
    const centered = scale.mode === 'centered';
    if(!Number.isFinite(stats?.min) || !Number.isFinite(stats?.max) || stats.min > stats.max) return null;
    let min = scale.min ?? stats.min;
    let max = scale.max ?? stats.max;
    let paletteRange = null;
    if(centered) ({ min, max, paletteRange } = resolveCenteredLimits(stats, scale));
    // A later source edit can put every observation beyond a saved limit.
    // The one remaining tick is the limit, and every mark is clipped there.
    if(persisted && !centered && min >= max && (scale.min !== null || scale.max !== null)){
      const limit = scale.min ?? scale.max;
      const paletteRange = scale.mode === 'signed' ? (limit <= 0 ? [0, 0.5] : [0.5, 1]) : [0, 1];
      return Object.freeze({ domainMin: limit, domainMax: limit, domainMode: 'constant',
        clippedRatio: paletteRange[scale.min !== null ? 0 : 1] });
    }
    if(!Number.isFinite(min) || !Number.isFinite(max) || min > max
      || (min === max && (scale.min !== null || scale.max !== null))
      || (centered && min !== max && !(min <= center && center <= max))){
      throw new RangeError('The data and color limits do not define a finite scale.');
    }
    // The automatic signed policy belongs to the domain, not the number
    // or representation of palette stops. Single-sign data use the
    // corresponding half of the same ramp; mixed signs share a zero center.
    if(scale.mode === 'signed' && min !== max){
      if(min < 0 && max > 0){
        const extent = Math.max(-min, max);
        min = -extent;
        max = extent;
      }else{
        paletteRange = Object.freeze(max <= 0 ? [0, 0.5] : [0.5, 1]);
      }
    }
    return Object.freeze({
      domainMin: min, domainMax: max, domainMode: min === max ? 'constant' : scale.mode,
      ...(paletteRange ? { paletteRange } : {})
    });
  }

  function compileScale(stats, palette, settings, options){
    const selection = normalizePalette(palette);
    const domain = resolveDomain(stats, settings, options);
    if(!domain) return null;
    const { domainMin: min, domainMax: max, domainMode } = domain;
    const centered = domainMode === 'centered';
    const center = settings?.center ?? 0;
    const ramp = presets.get(selection) || compileRgbRamp(selection);
    const constant = domainMode === 'constant';
    // Palette coordinates and displayed legend coordinates coincide unless
    // a mathematically intended centered endpoint is unreachable.
    const [paletteMin, paletteMax] = domain.paletteRange || [0, 1];
    const valueToPaletteRatio = value => {
      if(!Number.isFinite(value)) return NaN;
      if(constant) return domain.clippedRatio ?? 0.5;
      if(!centered) return interpolate(paletteMin, paletteMax, fraction(value, min, max));
      if(!domain.paletteRange){
        return value <= center ? fraction(value, min, center) / 2 : (1 + fraction(value, center, max)) / 2;
      }
      if(value === center) return 0.5;
      return value < center
        ? interpolate(paletteMin, 0.5, fraction(value, min, center))
        : interpolate(0.5, paletteMax, fraction(value, center, max));
    };
    const valueToRatio = domain.paletteRange
      ? value => fraction(valueToPaletteRatio(value), paletteMin, paletteMax)
      : valueToPaletteRatio;
    const ratioToValue = ratio => {
      if(!Number.isFinite(ratio)) return NaN;
      if(constant) return min;
      const t = Math.min(1, Math.max(0, ratio));
      if(!centered) return interpolate(min, max, t);
      if(!domain.paletteRange){
        return t <= 0.5 ? interpolate(min, center, t * 2) : interpolate(center, max, t * 2 - 1);
      }
      if(t === 0) return min;
      if(t === 1) return max;
      const paletteRatio = interpolate(paletteMin, paletteMax, t);
      if(paletteRatio === 0.5) return center;
      return paletteRatio < 0.5
        ? interpolate(min, center, fraction(paletteRatio, paletteMin, 0.5))
        : interpolate(center, max, fraction(paletteRatio, 0.5, paletteMax));
    };
    // The endpoint policy uses equally spaced value-space boundaries for a
    // linear scale. For a centered, constant or numerically unrepresentable
    // value lattice, apply the same policy in normalized palette coordinates.
    // Native admission must separately prove representable value boundaries.
    const endpoint = settings?.interpolation === 'toward-next';
    const colors = endpoint ? ramp.stops.map(stop => stop.color) : null;
    const valueSampler = endpoint && !centered && !constant && !domain.paletteRange
      ? compileEndpointSampler(colors, min, max) : null;
    const ratioSampler = endpoint ? compileEndpointSampler(colors, 0, 1) : ramp.colorAtRatio;
    const missingColor = options?.missingColor ?? '#d0d0d0';
    const colorForValue = value => Number.isFinite(value) && !(settings?.outOfRange === 'missing' && (value < min || value > max))
      ? (valueSampler ? valueSampler(value) : ratioSampler(valueToPaletteRatio(value))) : missingColor;
    let stops;
    if(constant){
      stops = [0,100].map(offset => Object.freeze({ offset, color: colorForValue(min) }));
    }else if(domain.paletteRange){
      stops = [
        { offset: 0, color: ratioSampler(paletteMin) },
        ...ramp.stops.filter(stop => stop.offset / 100 > paletteMin && stop.offset / 100 < paletteMax)
          .map(({ offset, cssColor }) => ({
            offset: fraction(offset / 100, paletteMin, paletteMax) * 100, color: cssColor
          })),
        { offset: 100, color: ratioSampler(paletteMax) }
      ].map(Object.freeze);
    }else{
      stops = ramp.stops.map(({offset,cssColor}) => Object.freeze({ offset, color: cssColor }));
    }
    const legendTicks = () => {
      if(constant) return [{ value: min, ratio: valueToRatio(min) }];
      const centerRatio = centered ? valueToRatio(center) : null;
      const split = domain.paletteRange && centerRatio > 0 && centerRatio < 1;
      const ratios = split
        ? [0, centerRatio / 2, centerRatio, centerRatio + (1 - centerRatio) / 2, 1]
        : [0, 0.25, 0.5, 0.75, 1];
      return ratios.map((ratio, index) => {
        // Preserve the actual center, not a numerically inverted approximation.
        const value = split && index === 2 ? center : ratioToValue(ratio);
        return { value, ratio: domain.paletteRange ? valueToRatio(value) : ratio };
      });
    };
    return Object.freeze({ domain, valueToRatio, ratioToValue, colorForValue, legendTicks,
      stops: Object.freeze(stops) });
  }

  Object.assign(namespace, {
    hexToRgb, compileRgbRamp, normalizePalette, resamplePalette, MAX_PALETTE_STOPS,
    normalizeScale, normalizeStyle, normalizeMissingColor, editStyle, resolveDomain, compileScale,
    compileStyle: (stats, style) => compileScale(stats, style.palette, style.scale, { persisted: true, missingColor: style.missingColor }),
    getPresetRamp: id => presets.get(id) || null,
    listPresetRampIds: () => Array.from(presets.keys())
  });
  if(typeof module !== 'undefined' && module.exports){
    module.exports = namespace;
  }
})(typeof window !== 'undefined' ? window : globalThis);
