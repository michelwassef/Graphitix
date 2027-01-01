(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('./numericMoments.js');
    else if(typeof global.importScripts === 'function') global.importScripts('../shared/numericMoments.js');
  }
  const stats = Shared.stats = Shared.stats || {};
  const DEFAULT_METHOD = 'bonferroni';
  const METHOD_CONFIG = {
    none: {
      label: 'None (unadjusted)',
      shortLabel: 'None',
      description: 'No multiple-testing correction applied.',
      footnote: count => `P-values are unadjusted${count > 0 ? ` (${count} comparison${count === 1 ? '' : 's'})` : ''}.`,
      aliases: ['unadjusted']
    },
    bonferroni: {
      label: 'Bonferroni',
      shortLabel: 'Bonferroni',
      description: 'Controls family-wise error rate via Bonferroni adjustment.',
      footnote: count => `The Bonferroni adjustment was applied across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: []
    },
    holm: {
      label: 'Holm',
      shortLabel: 'Holm',
      description: 'Holm step-down adjustment for family-wise error control.',
      footnote: count => `The Holm correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: ['holm-bonferroni', 'holm_bonferroni']
    },
    'holm-sidak': {
      label: 'Holm-Šidák',
      shortLabel: 'Holm-Šidák',
      description: 'Holm-Šidák step-down adjustment for family-wise error control.',
      footnote: count => `The Holm-Šidák correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: ['holm-sidak', 'holm sidak', 'holmsidak', 'holm_sidak']
    },
    sidak: {
      label: 'Šidák',
      shortLabel: 'Šidák',
      description: 'Šidák correction assuming independent tests.',
      footnote: count => `The Šidák correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: ['sidak', 'sidak-bonferroni', 'sidak_bonferroni']
    },
    hochberg: {
      label: 'Hochberg',
      shortLabel: 'Hochberg',
      description: 'Hochberg step-up procedure for family-wise error control.',
      footnote: count => `The Hochberg correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: []
    },
    bh: {
      label: 'Benjamini–Hochberg (FDR)',
      shortLabel: 'BH',
      description: 'Benjamini–Hochberg false discovery rate control.',
      footnote: count => `The Benjamini–Hochberg procedure controlled the false discovery rate across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: ['fdr', 'benjamini-hochberg', 'benjaminihochberg', 'bh-fdr']
    },
    by: {
      label: 'Benjamini–Yekutieli (FDR)',
      shortLabel: 'BY',
      description: 'Benjamini–Yekutieli false discovery rate control for dependent tests.',
      footnote: count => `The Benjamini–Yekutieli procedure controlled the false discovery rate across ${count} test${count === 1 ? '' : 's'}.`,
      aliases: ['benjamini-yekutieli', 'benjaminiyekutieli', 'by-fdr']
    }
  };

  const DEFAULT_PVALUE_SIG_DIGITS = 6;

  // One presentation policy for every reported probability: three decimals with
  // a documented floor. The exact value stays available on the token metadata
  // (`__statsPValueRaw`) and in machine exports, so precision is never lost,
  // only displayed consistently. See reports: APA 7 / Prism / JASP convention.
  const DEFAULT_REPORT_PVALUE_DECIMALS = 3;
  const DEFAULT_REPORT_PVALUE_MIN = 0.001;
  const DEFAULT_PVALUE_FORMAT_SCIENTIFIC = false;
  const MAX_REPORT_PVALUE_DECIMAL_PLACES = 20;

  function statsDebugEnabled(){
    return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
  }

  function statsDebug(label, payload){
    if(!statsDebugEnabled() || typeof global.console?.debug !== 'function'){
      return;
    }
    global.console.debug(label, payload);
  }

  function clampSignificantDigits(value){
    const coerced = Math.floor(Number(value));
    if(Number.isFinite(coerced) && coerced >= 1 && coerced <= 15){
      return coerced;
    }
    return DEFAULT_PVALUE_SIG_DIGITS;
  }

  function normalizeExponentText(value){
    if(typeof value !== 'string'){
      return value;
    }
    let result = value.replace('E', 'e');
    result = result.replace(/e\+/, 'e');
    result = result.replace(/e([+-])0+(\d+)/, (_, sign, digits) => `e${sign}${digits}`);
    return result;
  }

  function finalizeNumberString(value){
    if(typeof value !== 'string'){
      return value;
    }
    let result = value;
    const expMatch = result.match(/^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+$/);
    if(expMatch){
      const parts = result.split(/[eE]/);
      let mantissa = parts[0];
      const exponent = parts[1];
      if(mantissa.includes('.')){
        mantissa = mantissa.replace(/0+$/, '').replace(/\.$/, '');
        if(mantissa === '' || mantissa === '+' || mantissa === '-'){
          mantissa = `${mantissa}0`;
        }
      }
      result = `${mantissa}e${exponent}`;
      return normalizeExponentText(result);
    }
    if(!/[eE]/.test(result) && result.includes('.')){
      result = result.replace(/0+$/, '').replace(/\.$/, '');
      if(result === ''){
        result = '0';
      }
    }
    return normalizeExponentText(result);
  }

  const NUMERICAL_MAX_ITER = 10000;
  const NUMERICAL_EPSILON = 3e-14;
  const NUMERICAL_FPMIN = 1e-300;
  const LANCZOS_COEFFS = [
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7
  ];

  function clampProbability(value){
    const num = toNumericPValue(value);
    if(!Number.isFinite(num)){
      return NaN;
    }
    if(num <= 0){
      return 0;
    }
    if(num >= 1){
      return 1;
    }
    return num;
  }

  function logGamma(value){
    const z = Number(value);
    if(!Number.isFinite(z) || z <= 0){
      return NaN;
    }
    if(z < 0.5){
      return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
    }
    const shifted = z - 1;
    let x = 0.99999999999980993;
    for(let i = 0; i < LANCZOS_COEFFS.length; i += 1){
      x += LANCZOS_COEFFS[i] / (shifted + i + 1);
    }
    const t = shifted + LANCZOS_COEFFS.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
  }

  function regularizedGammaSeries(a, x){
    const gln = logGamma(a);
    if(!Number.isFinite(gln)){
      return NaN;
    }
    if(x <= 0){
      return 0;
    }
    let sum = 1 / a;
    let del = sum;
    let ap = a;
    for(let n = 1; n <= NUMERICAL_MAX_ITER; n += 1){
      ap += 1;
      del *= x / ap;
      sum += del;
      if(Math.abs(del) < Math.abs(sum) * NUMERICAL_EPSILON){
        break;
      }
    }
    return sum * Math.exp(-x + a * Math.log(x) - gln);
  }

  function regularizedGammaContinuedFraction(a, x){
    const gln = logGamma(a);
    if(!Number.isFinite(gln)){
      return NaN;
    }
    let b = x + 1 - a;
    let c = 1 / NUMERICAL_FPMIN;
    let d = 1 / Math.max(Math.abs(b), NUMERICAL_FPMIN);
    if(b < 0 && Math.abs(b) < NUMERICAL_FPMIN){
      d = -d;
    }
    let h = d;
    for(let i = 1; i <= NUMERICAL_MAX_ITER; i += 1){
      const an = -i * (i - a);
      b += 2;
      d = an * d + b;
      if(Math.abs(d) < NUMERICAL_FPMIN){
        d = NUMERICAL_FPMIN;
      }
      c = b + an / c;
      if(Math.abs(c) < NUMERICAL_FPMIN){
        c = NUMERICAL_FPMIN;
      }
      d = 1 / d;
      const del = d * c;
      h *= del;
      if(Math.abs(del - 1) < NUMERICAL_EPSILON){
        break;
      }
    }
    return Math.exp(-x + a * Math.log(x) - gln) * h;
  }

  function regularizedGammaQ(a, x){
    const aa = Number(a);
    const xx = Number(x);
    if(!Number.isFinite(aa) || !Number.isFinite(xx) || aa <= 0){
      return NaN;
    }
    if(xx <= 0){
      return 1;
    }
    if(xx < aa + 1){
      return clampProbability(1 - regularizedGammaSeries(aa, xx));
    }
    return clampProbability(regularizedGammaContinuedFraction(aa, xx));
  }

  function betaContinuedFraction(a, b, x){
    const qab = a + b;
    const qap = a + 1;
    const qam = a - 1;
    let c = 1;
    let d = 1 - qab * x / qap;
    if(Math.abs(d) < NUMERICAL_FPMIN){
      d = NUMERICAL_FPMIN;
    }
    d = 1 / d;
    let h = d;
    for(let m = 1; m <= NUMERICAL_MAX_ITER; m += 1){
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if(Math.abs(d) < NUMERICAL_FPMIN){
        d = NUMERICAL_FPMIN;
      }
      c = 1 + aa / c;
      if(Math.abs(c) < NUMERICAL_FPMIN){
        c = NUMERICAL_FPMIN;
      }
      d = 1 / d;
      h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if(Math.abs(d) < NUMERICAL_FPMIN){
        d = NUMERICAL_FPMIN;
      }
      c = 1 + aa / c;
      if(Math.abs(c) < NUMERICAL_FPMIN){
        c = NUMERICAL_FPMIN;
      }
      d = 1 / d;
      const del = d * c;
      h *= del;
      if(Math.abs(del - 1) < NUMERICAL_EPSILON){
        break;
      }
    }
    return h;
  }

  function regularizedBeta(x, a, b){
    const xx = Number(x);
    const aa = Number(a);
    const bb = Number(b);
    if(!Number.isFinite(xx) || !Number.isFinite(aa) || !Number.isFinite(bb) || aa <= 0 || bb <= 0){
      return NaN;
    }
    if(xx <= 0){
      return 0;
    }
    if(xx >= 1){
      return 1;
    }
    const logBt = logGamma(aa + bb) - logGamma(aa) - logGamma(bb) + aa * Math.log(xx) + bb * Math.log1p(-xx);
    const bt = Math.exp(logBt);
    if(!Number.isFinite(bt)){
      return logBt < Math.log(Number.MIN_VALUE || 5e-324) ? 0 : NaN;
    }
    if(xx < (aa + 1) / (aa + bb + 2)){
      return clampProbability((bt * betaContinuedFraction(aa, bb, xx)) / aa);
    }
    return clampProbability(1 - (bt * betaContinuedFraction(bb, aa, 1 - xx)) / bb);
  }

  function chiSquareUpperTail(statistic, df){
    const x = statistic === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : toNumericPValue(statistic);
    const degrees = toNumericPValue(df);
    if(!Number.isFinite(degrees) || degrees <= 0){
      return NaN;
    }
    if(x === Number.POSITIVE_INFINITY){
      return 0;
    }
    if(!Number.isFinite(x) || x < 0){
      return NaN;
    }
    if(x <= 0){
      return 1;
    }
    return regularizedGammaQ(degrees / 2, x / 2);
  }

  function fUpperTail(statistic, df1, df2){
    const f = statistic === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : toNumericPValue(statistic);
    const d1 = toNumericPValue(df1);
    const d2 = toNumericPValue(df2);
    if(!Number.isFinite(d1) || !Number.isFinite(d2) || d1 <= 0 || d2 <= 0){
      return NaN;
    }
    if(f === Number.POSITIVE_INFINITY){
      return 0;
    }
    if(!Number.isFinite(f) || f < 0){
      return NaN;
    }
    if(f <= 0){
      return 1;
    }
    const x = d2 / (d2 + d1 * f);
    return regularizedBeta(x, d2 / 2, d1 / 2);
  }

  // Eight-point Gauss-Legendre rule (positive nodes and their weights).
  const STUDENT_T_NODES = Object.freeze([0.1834346424956498, 0.525532409916329,
    0.7966664774136267, 0.9602898564975363]);
  const STUDENT_T_WEIGHTS = Object.freeze([0.362683783378362, 0.3137066458778873,
    0.2223810344533745, 0.1012285362903763]);

  // For large df, the incomplete-beta argument rounds to 1 and subtracting
  // logGamma(df/2) from logGamma((df+1)/2) loses significant digits.
  // Integrate the exact t density after s = sqrt(df * log1p(t^2/df)).
  // In these coordinates its density is C * exp(-s^2/2) *
  // sqrt(v / (1-exp(-v))), v=s^2/df. The Gaussian factor makes the
  // integration range bounded independently of df and of the original t.
  function largeDfStudentTProbability(t, df){
    const ratio = t / Math.sqrt(df);
    const logTerm = ratio <= 1 ? Math.log1p(ratio * ratio)
      : 2 * Math.log(ratio) + Math.log1p((1 / ratio) ** 2);
    // A tiny t may underflow when divided by sqrt(df); its tail rounds to 1.
    const s = Math.sqrt(df * logTerm);
    if(s >= 39) return 0; // At df >= 1024 the tail is below binary64 range.
    // Stirling expansion of log(Gamma((df+1)/2)/Gamma(df/2)/sqrt(pi*df)).
    // At df >= 1024 the omitted O(df^-5) term is < 5e-17.
    const logC = -0.5 * Math.log(2 * Math.PI) - 1 / (4 * df) + 1 / (24 * df ** 3);
    // Near the center, integrate from zero and complement. This avoids
    // a full tail quadrature's roundoff dominating a tiny central mass.
    if(t <= 1){
      const half = s / 2;
      let integral = 0;
      const density = u => {
        const v = u * u / df;
        return Math.exp(-u * u / 2) * (v === 0 ? 1 : Math.sqrt(v / -Math.expm1(-v)));
      };
      for(let j = 0; j < STUDENT_T_NODES.length; j += 1){
        const delta = half * STUDENT_T_NODES[j];
        integral += STUDENT_T_WEIGHTS[j] * (density(half - delta) + density(half + delta));
      }
      return clampProbability(1 - 2 * Math.exp(logC) * half * integral);
    }
    // Integrate a factored density to retain relative accuracy in tiny tails.
    // The omitted tail has a Gaussian factor <= exp(-40) relative to s.
    const span = 80 / (Math.sqrt(s * s + 80) + s);
    const segments = 8;
    const half = span / (2 * segments);
    const integrand = offset => {
      const u = s + offset;
      const v = (u * u) / df;
      const correction = v === 0 ? 1 : Math.sqrt(v / -Math.expm1(-v));
      return Math.exp(-offset * (s + offset / 2)) * correction;
    };
    let integral = 0;
    for(let i = 0; i < segments; i += 1){
      const mid = (2 * i + 1) * half;
      for(let j = 0; j < STUDENT_T_NODES.length; j += 1){
        const delta = half * STUDENT_T_NODES[j];
        integral += STUDENT_T_WEIGHTS[j] * (integrand(mid - delta) + integrand(mid + delta));
      }
    }
    return clampProbability(Math.exp(Math.log(2 * half * integral) + logC - s * s / 2));
  }

  function studentTTwoSidedPValue(statistic, df){
    const t = statistic === Number.POSITIVE_INFINITY || statistic === Number.NEGATIVE_INFINITY
      ? statistic
      : toNumericPValue(statistic);
    const degrees = toNumericPValue(df);
    if(!Number.isFinite(degrees) || degrees <= 0) return NaN;
    if(t === Number.POSITIVE_INFINITY || t === Number.NEGATIVE_INFINITY) return 0;
    if(!Number.isFinite(t)) return NaN;
    if(t === 0) return 1;
    if(degrees >= 1024) return largeDfStudentTProbability(Math.abs(t), degrees);
    // Use the small beta argument directly rather than forming 1-x when
    // t is close to zero. For very large t, work in log space before squaring.
    const ratio = Math.abs(t) / Math.sqrt(degrees);
    if(ratio <= 1 && Math.abs(t) <= 1){
      const squared = ratio * ratio;
      return clampProbability(1 - regularizedBeta(squared / (1 + squared), 0.5, degrees / 2));
    }
    const logRatio = Math.log(Math.abs(t)) - 0.5 * Math.log(degrees);
    const logX = -2 * logRatio - Math.log1p(Math.exp(-2 * logRatio));
    const x = Math.exp(logX);
    if(x < 1e-100){
      // I_x(a, 1/2) = x^a / (a B(a,1/2)) * (1 + O(x)).
      // This also covers x underflow with a fractional degree of freedom.
      const a = degrees / 2;
      return clampProbability(Math.exp(a * logX + logGamma(a + 0.5) - logGamma(a + 1) - logGamma(0.5)));
    }
    return regularizedBeta(x, degrees / 2, 0.5);
  }

  const rankValuesAverage=values=>Shared.numericMoments.rankValues(values);

  function spearmanCorrelationFromRanks(ranksX, ranksY){
    const count = Math.min(ranksX.length, ranksY.length);
    if(count < 2){ return NaN; }
    const mean = (count + 1) / 2;
    let cross = 0;
    let sumX2 = 0;
    let sumY2 = 0;
    for(let index = 0; index < count; index += 1){
      const dx = ranksX[index] - mean;
      const dy = ranksY[index] - mean;
      cross += dx * dy;
      sumX2 += dx * dx;
      sumY2 += dy * dy;
    }
    const denominator = Math.sqrt(sumX2 * sumY2);
    return denominator > 0 ? cross / denominator : NaN;
  }

  function deriveSpearmanPermutationSeed(ranksX, ranksY){
    let hash = 2166136261;
    const source = `${ranksX.join(',')}|${ranksY.join(',')}`;
    for(let index = 0; index < source.length; index += 1){
      hash ^= source.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) || 1337;
  }

  // Scale each centered variable independently before accumulating squares.
  // The angle between normalized vectors also resolves the tail when r rounds
  // to +/-1: a near-perfect association must not acquire an artificial p=0.
  function pearsonAssociation(x, y){
    const xs=[], ys=[];
    for(let i=0;i<Math.min(x?.length||0,y?.length||0);i++){
      const a=Shared.numericMoments.observation(x[i]), b=Shared.numericMoments.observation(y[i]);
      if(Number.isFinite(a)&&Number.isFinite(b)){xs.push(a);ys.push(b);}
    }
    const n=xs.length, unavailable={r:NaN,p:NaN,n};
    if(n<2) return unavailable;
    const {r,sine}=Shared.numericMoments.pairedGeometry(xs,ys);
    if(!Number.isFinite(r)) return unavailable;
    const t=sine===0?(r<0?-Infinity:Infinity):r*Math.sqrt(n-2)/sine;
    return {r,p:n>2?studentTTwoSidedPValue(t,n-2):NaN,n};
  }

  function computeAssociation(method, x, y, options = {}){
    const code=method==='spearman'?'spearman':method==='none'?'none':'pearson';
    const rank=code==='spearman'?spearmanPermutationTest(x,y,options):null;
    const linear=code==='pearson'?pearsonAssociation(x,y):null;
    const r=rank?.rho??linear?.r??NaN;
    const p=rank?(rank.available?rank.pValue:NaN):(linear?.p??NaN);
    const n=rank?.n??linear?.n??0;
    return {methodCode:code,methodLabel:code==='none'?'None (model fit only)':code==='spearman'?'Spearman':'Pearson',
      r,p,pMethod:rank?.method||(code==='pearson'?'Student t approximation':'not computed'),
      ci:correlationConfidenceInterval(r,n,options.alpha,code),ciApproximate:code==='spearman'};
  }

  function spearmanPermutationTest(x, y, options = {}){
    const xs = Array.isArray(x) ? x : [];
    const ys = Array.isArray(y) ? y : [];
    const count = Math.min(xs.length, ys.length);
    const cleanX = [];
    const cleanY = [];
    for(let index = 0; index < count; index += 1){
      const valueX = Shared.numericMoments.observation(xs[index]);
      const valueY = Shared.numericMoments.observation(ys[index]);
      if(Number.isFinite(valueX) && Number.isFinite(valueY)){
        cleanX.push(valueX);
        cleanY.push(valueY);
      }
    }
    const n = cleanX.length;
    const unavailable = (method, reason, extra = {}) => ({
      available: false,
      rho: NaN,
      pValue: NaN,
      n,
      method,
      reason,
      exact: false,
      resamples: null,
      hasTies: false,
      ...extra
    });
    if(n < 3){
      return unavailable('not estimable', 'At least three complete pairs are required.');
    }
    const ranksX = rankValuesAverage(cleanX);
    const ranksY = rankValuesAverage(cleanY);
    const rho = spearmanCorrelationFromRanks(ranksX, ranksY);
    const hasTies = new Set(ranksX).size < n || new Set(ranksY).size < n;
    if(!Number.isFinite(rho)){
      return unavailable('not estimable', 'Correlation is undefined for a constant variable.', { hasTies });
    }
    // Prism's observed XY and matrix Spearman reports use the standard
    // two-sided t approximation, not a Monte Carlo permutation tail. Keep
    // the calibration explicit: ordinary Graphitix permutation inference
    // remains the default and the selected method is reported to users.
    if(options.inference === 'asymptotic-t'){
      const pValue = pearsonAssociation(ranksX,ranksY).p;
      return Number.isFinite(pValue)
        ? { available: true, rho, pValue, n, method: 'two-sided t approximation',
            exact: false, resamples: null, hasTies }
        : unavailable('not estimable', 'The t approximation could not be evaluated.', { rho, hasTies });
    }
    if(n > 500){
      const bounded = Math.max(-0.999999999999, Math.min(0.999999999999, rho));
      const tStatistic = bounded * Math.sqrt((n - 2) / Math.max(1e-12, 1 - bounded * bounded));
      const pValue = studentTTwoSidedPValue(tStatistic, n - 2);
      return Number.isFinite(pValue)
        ? { available: true, rho, pValue, n, method: 'two-sided t approximation (n > 500)', exact: false, resamples: null, hasTies }
        : unavailable('not estimable', 'The large-sample t approximation could not be evaluated.', { rho, hasTies });
    }

    const familySize = Number.isInteger(options.pairCount) && options.pairCount > 0 ? options.pairCount : 1;
    const configuredWorkLimit = Number(options.maxPermutationWork);
    const workLimit = Number.isFinite(configuredWorkLimit) && configuredWorkLimit > 0
      ? Math.floor(configuredWorkLimit)
      : 20_000_000;
    let permutations = 1;
    for(let value = 2; value <= n; value += 1){
      permutations *= value;
      if(!Number.isSafeInteger(permutations) || permutations * n * familySize > workLimit){
        permutations = Infinity;
        break;
      }
    }
    const observed = Math.abs(rho);
    const tolerance = 1e-12;
    if(Number.isFinite(permutations)){
      // Exact two-sided inference is P(|rho under reassignment| >= |rho observed|).
      const permuted = ranksY.slice();
      let total = 0;
      let extreme = 0;
      const visit = position => {
        if(position >= n){
          const rhoPermuted = spearmanCorrelationFromRanks(ranksX, permuted);
          total += 1;
          if(Math.abs(rhoPermuted) >= observed - tolerance){ extreme += 1; }
          return;
        }
        for(let index = position; index < n; index += 1){
          const value = permuted[position];
          permuted[position] = permuted[index];
          permuted[index] = value;
          visit(position + 1);
          permuted[index] = permuted[position];
          permuted[position] = value;
        }
      };
      visit(0);
      return {
        available: total > 0,
        rho,
        pValue: total > 0 ? extreme / total : NaN,
        n,
        method: 'two-sided exact permutation',
        exact: true,
        resamples: total,
        hasTies
      };
    }

    const requestedIterations = Number.isInteger(options.iterations) && options.iterations > 0
      ? Math.min(100_000, options.iterations)
      : 9_999;
    const minIterations = Number.isInteger(options.minIterations) && options.minIterations > 0
      ? options.minIterations
      : 1_000;
    const iterations = Math.min(requestedIterations, Math.floor(workLimit / (n * familySize)));
    if(iterations < minIterations){
      return unavailable(
        'not calculated (permutation work limit)',
        'There is not enough computation budget for a stable permutation p-value across this comparison family.',
        { rho, hasTies }
      );
    }
    const random = createStatsSeededRandom(Number.isFinite(Number(options.seed))
      ? Number(options.seed)
      : deriveSpearmanPermutationSeed(ranksX, ranksY));
    const permuted = ranksY.slice();
    let extreme = 0;
    for(let iteration = 0; iteration < iterations; iteration += 1){
      for(let index = n - 1; index > 0; index -= 1){
        const swapIndex = Math.floor(random() * (index + 1));
        const value = permuted[index];
        permuted[index] = permuted[swapIndex];
        permuted[swapIndex] = value;
      }
      const rhoPermuted = spearmanCorrelationFromRanks(ranksX, permuted);
      if(Math.abs(rhoPermuted) >= observed - tolerance){ extreme += 1; }
    }
    return {
      available: true,
      rho,
      pValue: (extreme + 1) / (iterations + 1),
      n,
      method: `two-sided random permutation (${iterations.toLocaleString()} resamples)`,
      exact: false,
      resamples: iterations,
      hasTies
    };
  }

  function studentTUpperTail(statistic, df){
    const t = statistic === Number.POSITIVE_INFINITY || statistic === Number.NEGATIVE_INFINITY
      ? statistic
      : toNumericPValue(statistic);
    const degrees = toNumericPValue(df);
    if(!Number.isFinite(degrees) || degrees <= 0){
      return NaN;
    }
    if(t === Number.POSITIVE_INFINITY){
      return 0;
    }
    if(t === Number.NEGATIVE_INFINITY){
      return 1;
    }
    if(!Number.isFinite(t)){
      return NaN;
    }
    if(t === 0){
      return 0.5;
    }
    const twoSided = studentTTwoSidedPValue(Math.abs(t), degrees);
    if(!Number.isFinite(twoSided)){
      return NaN;
    }
    return t > 0 ? twoSided / 2 : 1 - (twoSided / 2);
  }

  function studentTQuantile(probability, df){
    const target = Number(probability);
    const degrees = Number(df);
    if(!Number.isFinite(target) || target <= 0 || target >= 1 || !Number.isFinite(degrees) || degrees <= 0){
      return NaN;
    }
    if(target === 0.5){
      return 0;
    }
    const sign = target < 0.5 ? -1 : 1;
    const upperTailTarget = Math.min(target, 1 - target);
    let lower = 0;
    let upper = 1;
    let tail = studentTUpperTail(upper, degrees);
    while(tail > upperTailTarget){
      lower = upper;
      if(upper === Number.MAX_VALUE) return sign * Infinity;
      upper = Math.min(upper * 2, Number.MAX_VALUE);
      tail = studentTUpperTail(upper, degrees);
    }
    if(!Number.isFinite(tail)) return NaN;
    // Once bracketed, binary64 endpoints eventually become adjacent.
    while(true){
      const midpoint = lower + ((upper - lower) / 2);
      if(midpoint === lower || midpoint === upper) break;
      tail = studentTUpperTail(midpoint, degrees);
      if(!Number.isFinite(tail)) return NaN;
      if(tail > upperTailTarget){
        lower = midpoint;
      }else{
        upper = midpoint;
      }
    }
    return sign * (lower + ((upper - lower) / 2));
  }

  function summarizeEquivalenceSample(values){
    const sample = Array.isArray(values) ? values.map(Shared.numericMoments.observation).filter(Number.isFinite) : [];
    if(sample.length < 2){
      return null;
    }
    const origin = sample[0];
    const centeredMean = sample.reduce((sum, value) => sum + (value - origin), 0) / sample.length;
    const mean = origin + centeredMean;
    const sumSquares = sample.reduce((sum, value) => sum + Math.pow((value - origin) - centeredMean, 2), 0);
    return {
      sample,
      n: sample.length,
      mean,
      variance: sumSquares / (sample.length - 1)
    };
  }

  function testMeanEquivalence(sampleAInput, sampleBInput, options = {}){
    const lowerBound = Number(options.lowerBound);
    const upperBound = Number(options.upperBound);
    const alpha = Number(options.alpha);
    const paired = options.paired === true;
    if(!Number.isFinite(lowerBound) || !Number.isFinite(upperBound) || lowerBound >= 0 || upperBound <= 0 || lowerBound >= upperBound){
      return { available: false, message: 'Equivalence bounds must be finite, ordered, and straddle zero.' };
    }
    if(!Number.isFinite(alpha) || alpha <= 0 || alpha >= 0.5){
      return { available: false, message: 'Equivalence alpha must be greater than zero and less than 0.5.' };
    }

    let estimate;
    let standardError;
    let degreesOfFreedom;
    let sampleCountA;
    let sampleCountB;
    if(paired){
      const sourceA = Array.isArray(sampleAInput) ? sampleAInput : [];
      const sourceB = Array.isArray(sampleBInput) ? sampleBInput : [];
      if(sourceA.length !== sourceB.length){
        return { available: false, message: 'Paired samples must be aligned and have equal lengths.' };
      }
      const differences = [];
      for(let index = 0; index < sourceA.length; index += 1){
        const valueA = Shared.numericMoments.observation(sourceA[index]);
        const valueB = Shared.numericMoments.observation(sourceB[index]);
        if(Number.isFinite(valueA) && Number.isFinite(valueB)){
          differences.push(valueA - valueB);
        }
      }
      const summary = summarizeEquivalenceSample(differences);
      if(!summary){
        return { available: false, message: 'Paired equivalence testing needs at least two complete pairs.' };
      }
      estimate = summary.mean;
      standardError = Math.sqrt(summary.variance / summary.n);
      degreesOfFreedom = summary.n - 1;
      sampleCountA = summary.n;
      sampleCountB = summary.n;
    }else{
      const summaryA = summarizeEquivalenceSample(sampleAInput);
      const summaryB = summarizeEquivalenceSample(sampleBInput);
      if(!summaryA || !summaryB){
        return { available: false, message: 'Independent equivalence testing needs at least two observations per group.' };
      }
      const varianceA = summaryA.variance / summaryA.n;
      const varianceB = summaryB.variance / summaryB.n;
      const varianceSum = varianceA + varianceB;
      const dfDenominator = (varianceA * varianceA / (summaryA.n - 1))
        + (varianceB * varianceB / (summaryB.n - 1));
      estimate = summaryA.mean - summaryB.mean;
      standardError = Math.sqrt(Math.max(varianceSum, 0));
      degreesOfFreedom = dfDenominator > 0
        ? (varianceSum * varianceSum) / dfDenominator
        : NaN;
      sampleCountA = summaryA.n;
      sampleCountB = summaryB.n;
    }
    if(!(standardError > 0) || !Number.isFinite(standardError) || !(degreesOfFreedom > 0) || !Number.isFinite(degreesOfFreedom)){
      return { available: false, message: 'A positive, estimable standard error and degrees of freedom are required for equivalence inference.' };
    }

    const lowerStatistic = (estimate - lowerBound) / standardError;
    const upperStatistic = (estimate - upperBound) / standardError;
    const lowerPValue = studentTUpperTail(lowerStatistic, degreesOfFreedom);
    const upperPValue = studentTUpperTail(-upperStatistic, degreesOfFreedom);
    const pValue = Math.max(lowerPValue, upperPValue);
    const confidenceLevel = 1 - (2 * alpha);
    const criticalValue = studentTQuantile(1 - alpha, degreesOfFreedom);
    const ciLow = estimate - (criticalValue * standardError);
    const ciHigh = estimate + (criticalValue * standardError);
    if(!Number.isFinite(pValue) || pValue < 0 || pValue > 1 || !Number.isFinite(ciLow) || !Number.isFinite(ciHigh)){
      return { available: false, message: 'Equivalence test results could not be evaluated.' };
    }
    return {
      available: true,
      method: paired ? 'paired t-test two one-sided tests' : 'Welch two-sample t-test two one-sided tests',
      design: paired ? 'paired' : 'independent',
      scale: 'raw difference (A - B)',
      estimate,
      standardError,
      df: degreesOfFreedom,
      lowerBound,
      upperBound,
      alpha,
      confidenceLevel,
      ciLow,
      ciHigh,
      pLower: lowerPValue,
      pUpper: upperPValue,
      pValue,
      equivalent: lowerPValue < alpha && upperPValue < alpha,
      nA: sampleCountA,
      nB: sampleCountB
    };
  }

  function normalTwoSidedPValue(z){
    const value = z === Number.POSITIVE_INFINITY || z === Number.NEGATIVE_INFINITY
      ? z
      : toNumericPValue(z);
    if(value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY){
      return 0;
    }
    if(!Number.isFinite(value)){
      return NaN;
    }
    return regularizedGammaQ(0.5, (value * value) / 2);
  }

  function normalUpperTail(z){
    const value = z === Number.POSITIVE_INFINITY || z === Number.NEGATIVE_INFINITY
      ? z
      : toNumericPValue(z);
    if(value === Number.POSITIVE_INFINITY){
      return 0;
    }
    if(value === Number.NEGATIVE_INFINITY){
      return 1;
    }
    if(!Number.isFinite(value)){
      return NaN;
    }
    if(value === 0){
      return 0.5;
    }
    const halfTwoSided = normalTwoSidedPValue(Math.abs(value)) / 2;
    if(!Number.isFinite(halfTwoSided)){
      return NaN;
    }
    return value > 0 ? halfTwoSided : 1 - halfTwoSided;
  }

  function finiteProbabilityOrFallback(value, fallback){
    const p = toNumericPValue(value);
    if(Number.isFinite(p) && p >= 0 && p <= 1){
      return p;
    }
    const candidate = toNumericPValue(fallback);
    return Number.isFinite(candidate) && candidate >= 0 && candidate <= 1 ? candidate : NaN;
  }

  function formatFixedTrimmed(value, decimals){
    const num = Number(value);
    if(!Number.isFinite(num)){
      return String(value);
    }
    const safeDecimals = Number.isInteger(decimals) && decimals >= 0
      ? decimals
      : DEFAULT_REPORT_PVALUE_DECIMALS;
    return num
      .toFixed(safeDecimals)
      .replace(/(\.\d*?[1-9])0+$/, '$1')
      .replace(/\.0+$/, '')
      .replace(/^-0$/, '0');
  }

  function toNumericPValue(value){
    if(typeof Shared.pValueFormatter?.toNumericValue === 'function'){
      return Shared.pValueFormatter.toNumericValue(value);
    }
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol'){
      return NaN;
    }
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)){
      return NaN;
    }
    if(typeof value === 'string' && value.trim() === ''){
      return NaN;
    }
    try{
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : NaN;
    }catch(_err){
      return NaN;
    }
  }

  function toNumericLogPValue(value){
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol'){
      return NaN;
    }
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)){
      return NaN;
    }
    if(typeof value === 'string' && value.trim() === ''){
      return NaN;
    }
    try{
      const numeric = Number(value);
      return Number.isFinite(numeric) || numeric === -Infinity ? numeric : NaN;
    }catch(_err){
      return NaN;
    }
  }

  function decimalPlacesForPValue(value, minimumDecimals, significantDigits){
    const numeric = Math.abs(toNumericPValue(value));
    if(!Number.isFinite(numeric) || numeric === 0){
      return minimumDecimals;
    }
    const exponent = Math.floor(Math.log10(numeric));
    const significantPlaces = exponent < 0
      ? -exponent + significantDigits - 1
      : significantDigits - 1 - exponent;
    return Math.max(minimumDecimals, significantPlaces);
  }

  function formatDecimalPValueBoundary(value, minimumDecimals, significantDigits){
    const decimalPlaces = decimalPlacesForPValue(value, minimumDecimals, significantDigits);
    return formatFixedTrimmed(value, Math.min(MAX_REPORT_PVALUE_DECIMAL_PLACES, decimalPlaces));
  }

  function createPValueDisplayString(text, rawValue, metadata = {}){
    if(typeof Shared.pValueFormatter?.createDisplayString === 'function'){
      return Shared.pValueFormatter.createDisplayString(text, rawValue, metadata);
    }
    const label = new String(String(text == null ? '' : text));
    const numeric = toNumericPValue(rawValue);
    const sourceOperator = typeof metadata.operator === 'string' && metadata.operator ? metadata.operator : '=';
    const displayOperator = typeof metadata.displayOperator === 'string' && metadata.displayOperator
      ? metadata.displayOperator
      : sourceOperator;
    Object.defineProperties(label, {
      __statsPValueRaw: { value: Number.isFinite(numeric) ? numeric : NaN, enumerable: false },
      __statsPValueOperator: { value: sourceOperator, enumerable: false },
      __statsPValueDisplayOperator: { value: displayOperator, enumerable: false },
      __statsPValueScientific: { value: metadata.scientific === true, enumerable: false },
      __statsPValueThresholded: { value: metadata.thresholded === true, enumerable: false }
    });
    return label;
  }

  function sanitizePValueScientific(value, fallback){
    if(value === true || value === 'true' || value === 1 || value === '1'){
      return true;
    }
    if(value === false || value === 'false' || value === 0 || value === '0'){
      return false;
    }
    return fallback === true;
  }

  const panelPValueScientificState = new WeakMap();
  const tabPValueScientificState = new Map();
  const DEFAULT_FIGURE_SUMMARY_ENABLED = false;

  function normalizeStatsTabId(value){
    const text = typeof value === 'string' ? value.trim() : String(value || '').trim();
    return text || '';
  }

  function resolveActiveStatsTabId(){
    try{
      return normalizeStatsTabId(global.Main?.session?.getActiveTab?.()?.id);
    }catch(err){
      statsReportingDebug('resolveActiveTabError', { message: err?.message || String(err) });
      return '';
    }
  }

  function resolveTargetStatsTabId(target, options = {}){
    const explicit = normalizeStatsTabId(options?.tabId || options?.tab?.id);
    if(explicit){
      return explicit;
    }
    const closest = target?.closest?.('[data-tab-id], [data-workspace-tab-id], [data-graphitix-tab-id]');
    const closestId = normalizeStatsTabId(
      closest?.dataset?.tabId
      || closest?.dataset?.workspaceTabId
      || closest?.dataset?.graphitixTabId
    );
    if(closestId){
      return closestId;
    }
    // A projected panel records its owner on the panel itself. Detached or
    // background panels keep that owner instead of borrowing the active tab.
    const stamped = normalizeStatsTabId(target?.dataset?.statsPvalueTabId || target?.__statsPValueTabId);
    if(stamped){
      return stamped;
    }
    return resolveActiveStatsTabId();
  }

  function ensurePanelPValueTabId(target, options = {}){
    if(!target || target.nodeType !== 1){
      return '';
    }
    const tabId = resolveTargetStatsTabId(target, options);
    if(tabId){
      target.__statsPValueTabId = tabId;
      if(target.dataset){
        target.dataset.statsPvalueTabId = tabId;
      }
    }
    return tabId;
  }

  function readStoredPValueScientificForTab(tabId){
    const key = normalizeStatsTabId(tabId);
    const sharedState = getTabStatsReportingControlState(key, {
      create: false,
      reason: 'stats-reporting-pvalue-read'
    });
    if(sharedState && Object.prototype.hasOwnProperty.call(sharedState, 'pValueScientific')){
      return sanitizePValueScientific(sharedState.pValueScientific, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    }
    if(key && tabPValueScientificState.has(key)){
      return tabPValueScientificState.get(key) === true;
    }
    return DEFAULT_PVALUE_FORMAT_SCIENTIFIC;
  }

  // These two historical component configurations predate shared reporting
  // preferences. They remain effective when no explicit shared value exists,
  // but reading them must not author a new shared setting.
  function readEffectivePValueScientificForTab(tabId){
    if(hasStoredPValueScientificForTab(tabId)) return readStoredPValueScientificForTab(tabId);
    const owner = global.Main?.session?.workspaceState?.tabs?.find(tab => tab.id === tabId);
    const config = owner?.payload?.config;
    const legacy = owner?.type === 'box' ? config?.stats?.reportPScientific
      : owner?.type === 'survival' ? config?.statsReportPScientific : undefined;
    return sanitizePValueScientific(legacy, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
  }

  function hasStoredPValueScientificForTab(tabId){
    const key = normalizeStatsTabId(tabId);
    if(!key){
      return false;
    }
    const sharedState = getTabStatsReportingControlState(key, {
      create: false,
      reason: 'stats-reporting-pvalue-presence'
    });
    return !!(
      sharedState
      && Object.prototype.hasOwnProperty.call(sharedState, 'pValueScientific')
    ) || tabPValueScientificState.has(key);
  }

  function setTabPValueScientific(tabLike, value, options = {}){
    const resolved = resolveStatsTabReference(tabLike);
    const next = sanitizePValueScientific(value, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    if(!resolved.tabId){
      return next;
    }
    tabPValueScientificState.set(resolved.tabId, next);
    const sharedState = getTabStatsReportingControlState(resolved.tabLike, {
      create: true,
      reason: options.reason || 'stats-reporting-pvalue-write'
    });
    if(sharedState){
      sharedState.pValueScientific = next;
    }
    return next;
  }

  function clearTabPValueScientific(tabLike, options = {}){
    const resolved = resolveStatsTabReference(tabLike);
    if(!resolved.tabId){
      return DEFAULT_PVALUE_FORMAT_SCIENTIFIC;
    }
    tabPValueScientificState.delete(resolved.tabId);
    const sharedState = getTabStatsReportingControlState(resolved.tabLike, {
      create: false,
      reason: options.reason || 'stats-reporting-pvalue-clear'
    });
    if(sharedState){
      delete sharedState.pValueScientific;
    }
    return DEFAULT_PVALUE_FORMAT_SCIENTIFIC;
  }

  function readStoredFigureSummaryEnabledForTab(tabId){
    const key = normalizeStatsTabId(tabId);
    const sharedState = getTabStatsReportingControlState(key, {
      create: false,
      reason: 'stats-reporting-figure-summary-read'
    });
    if(sharedState && Object.prototype.hasOwnProperty.call(sharedState, 'figureSummaryEnabled')){
      return sharedState.figureSummaryEnabled === true;
    }
    return DEFAULT_FIGURE_SUMMARY_ENABLED;
  }

  function hasStoredFigureSummaryEnabledForTab(tabId){
    const key = normalizeStatsTabId(tabId);
    if(!key){ return false; }
    const sharedState = getTabStatsReportingControlState(key, {
      create: false,
      reason: 'stats-reporting-figure-summary-presence'
    });
    return !!(
      sharedState
      && Object.prototype.hasOwnProperty.call(sharedState, 'figureSummaryEnabled')
    );
  }

  function setTabFigureSummaryEnabled(tabLike, value, options = {}){
    const resolved = resolveStatsTabReference(tabLike);
    const next = value === true;
    if(!resolved.tabId){ return next; }
    const sharedState = getTabStatsReportingControlState(resolved.tabLike, {
      create: true,
      reason: options.reason || 'stats-reporting-figure-summary-write'
    });
    if(sharedState){ sharedState.figureSummaryEnabled = next; }
    return next;
  }

  function clearTabFigureSummaryEnabled(tabLike, options = {}){
    const resolved = resolveStatsTabReference(tabLike);
    if(!resolved.tabId){ return DEFAULT_FIGURE_SUMMARY_ENABLED; }
    const sharedState = getTabStatsReportingControlState(resolved.tabLike, {
      create: false,
      reason: options.reason || 'stats-reporting-figure-summary-clear'
    });
    if(sharedState){ delete sharedState.figureSummaryEnabled; }
    return DEFAULT_FIGURE_SUMMARY_ENABLED;
  }

  function getPanelPValueScientific(target, options = {}){
    const tabId = resolveTargetStatsTabId(target, options);
    if(tabId){
      return readEffectivePValueScientificForTab(tabId);
    }
    if(target && target.nodeType === 1){
      if(panelPValueScientificState.has(target)){
        return panelPValueScientificState.get(target) === true;
      }
      if(Object.prototype.hasOwnProperty.call(target, '__statsPValueScientific')){
        return sanitizePValueScientific(target.__statsPValueScientific, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
      }
      if(target.dataset && Object.prototype.hasOwnProperty.call(target.dataset, 'statsPvalueScientific')){
        return sanitizePValueScientific(target.dataset.statsPvalueScientific, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
      }
    }
    return DEFAULT_PVALUE_FORMAT_SCIENTIFIC;
  }

  function projectPanelPValueScientific(target, value, options = {}){
    const next = sanitizePValueScientific(value, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    ensurePanelPValueTabId(target, options);
    if(target && target.nodeType === 1){
      panelPValueScientificState.set(target, next);
      target.__statsPValueScientific = next;
      if(target.dataset){
        target.dataset.statsPvalueScientific = next ? '1' : '0';
      }
    }
    return next;
  }

  function setActiveTabPValueScientific(value, options = {}){
    const next = sanitizePValueScientific(value, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    const tabId = normalizeStatsTabId(options?.tabId || options?.tab?.id) || resolveActiveStatsTabId();
    if(tabId){
      return setTabPValueScientific(tabId, next, {
        reason: options.reason || 'stats-reporting-active-pvalue-write'
      });
    }
    return next;
  }

  const REPORT_SUPERSCRIPT_MAP = Object.freeze({
    '-': '⁻',
    '+': '⁺',
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹'
  });

  function toReportSuperscript(value){
    return String(value).split('').map(char => REPORT_SUPERSCRIPT_MAP[char] || char).join('');
  }

  function formatScientificReportNumber(value, options = {}){
    if(typeof Shared.pValueFormatter?.formatScientific === 'function'){
      return Shared.pValueFormatter.formatScientific(value, options);
    }
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return String(value);
    }
    if(numeric === 0){
      return '0';
    }
    const fractionalDigits = Number.isInteger(options.fractionalDigits) && options.fractionalDigits >= 0
      ? Math.min(15, options.fractionalDigits)
      : Math.max(0, clampSignificantDigits(options.significantDigits) - 1);
    const chartFormatter = Shared.chartStyle?.formatScientific;
    if(typeof chartFormatter === 'function'){
      return chartFormatter(numeric, {
        forceScientific: true,
        maxDecimals: fractionalDigits,
        mantissaMaxDecimals: fractionalDigits,
        spaceAroundMultiplication: true,
        omitUnitMantissa: false
      });
    }
    const exponential = numeric.toExponential(fractionalDigits);
    const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))e([+-]?\d+)$/i.exec(exponential);
    if(!match){
      return exponential;
    }
    const rawMantissa = finalizeNumberString(match[1].replace(/^\+/, ''));
    const mantissa = rawMantissa.startsWith('-') ? `−${rawMantissa.slice(1)}` : rawMantissa;
    const exponent = String(Number(match[2]));
    return `${mantissa} × 10${toReportSuperscript(exponent)}`;
  }

  function sharedFormatPValue(value, options){
    if(typeof Shared.pValueFormatter?.format === 'function'){
      const result = Shared.pValueFormatter.format(value, options);
      if(statsDebugEnabled()){
        statsDebug('Debug: Shared.formatPValue',{ input: value, formatted: String(result), options });
      }
      return result;
    }
    const num = toNumericPValue(value);
    if(!Number.isFinite(num)){
      return createPValueDisplayString('unavailable (not estimable)', NaN, {
        scientific: options?.forceScientific === true || options?.scientific === true,
        operator: '=',
        displayOperator: '=',
        thresholded: false
      });
    }
    const digits = clampSignificantDigits(options?.significantDigits);
    const decimals = Number.isInteger(options?.decimals) && options.decimals >= 0
      ? options.decimals
      : DEFAULT_REPORT_PVALUE_DECIMALS;
    const decimalThreshold = Number.isFinite(options?.decimalThreshold) && options.decimalThreshold > 0
      ? options.decimalThreshold
      : DEFAULT_REPORT_PVALUE_MIN;
    const scientific = options?.forceScientific === true
      ? true
      : (options?.scientific === true
        ? true
        : (options?.scientific === false
          ? false
          : DEFAULT_PVALUE_FORMAT_SCIENTIFIC));
    if(num < 0 || num > 1){
      return createPValueDisplayString('unavailable (invalid probability)', num, {
        scientific,
        operator: '=',
        displayOperator: '=',
        thresholded: false
      });
    }
    const bounded = Math.max(0, Math.min(1, num));
    let formatted;
    let thresholded = false;
    let operator = '=';
    if(scientific){
      if(bounded === 0){
        formatted = `<${formatScientificReportNumber(decimalThreshold, { significantDigits: digits })}`;
        thresholded = true;
        operator = '<';
      }else{
        formatted = formatScientificReportNumber(bounded, { significantDigits: digits });
      }
    }else{
      if(bounded === 0 || (options?.displayFloor === true && bounded < decimalThreshold)){
        formatted = `<${formatDecimalPValueBoundary(decimalThreshold, decimals, digits)}`;
        thresholded = true;
        operator = '<';
      }else{
        const requestedPlaces = decimalPlacesForPValue(bounded, decimals, digits);
        const decimalPlaces = Number.isInteger(options?.maxDecimals) && options.maxDecimals >= 0
          ? Math.min(requestedPlaces, options.maxDecimals)
          : requestedPlaces;
        if(decimalPlaces > MAX_REPORT_PVALUE_DECIMAL_PLACES){
          formatted = `<${formatDecimalPValueBoundary(decimalThreshold, decimals, digits)}`;
          thresholded = true;
          operator = '<';
        }else{
          formatted = formatFixedTrimmed(bounded, decimalPlaces);
        }
      }
    }
    const result = scientific ? String(formatted) : finalizeNumberString(formatted);
    if(statsDebugEnabled()){
      statsDebug('Debug: Shared.formatPValue',{ input: value, formatted: result, scientific, thresholded, options });
    }
    return createPValueDisplayString(result, bounded, {
      scientific,
      thresholded,
      operator: '=',
      displayOperator: operator
    });
  }

  Shared.formatPValue = sharedFormatPValue;

  function formatShortNumber(value, options){
    const opts = options || {};
    const emptyValue = typeof opts.emptyValue === 'string' ? opts.emptyValue : 'n/a';
    const maxSignificantDigits = Number.isFinite(opts.maxSignificantDigits)
      ? opts.maxSignificantDigits
      : 6;
    if(value === null || value === undefined){
      return emptyValue;
    }
    if(typeof value === 'number'){
      if(!Number.isFinite(value)){
        return String(value);
      }
      return value.toLocaleString('en-US', { maximumSignificantDigits: maxSignificantDigits });
    }
    const numeric = Number(value);
    if(Number.isFinite(numeric)){
      return numeric.toLocaleString('en-US', { maximumSignificantDigits: maxSignificantDigits });
    }
    return String(value);
  }

  function formatFixedNumber(value, options){
    const opts = options || {};
    const num = Number(value);
    if(!Number.isFinite(num)){
      return typeof opts.emptyValue === 'string' ? opts.emptyValue : '-';
    }
    const decimals = Number.isFinite(opts.decimals) ? opts.decimals : 4;
    return num.toFixed(decimals);
  }

  const formatters = Shared.formatters = Shared.formatters || {};
  if(typeof formatters.formatShortNumber !== 'function'){
    formatters.formatShortNumber = formatShortNumber;
  }
  if(typeof formatters.formatFixedNumber !== 'function'){
    formatters.formatFixedNumber = formatFixedNumber;
  }
  formatters.formatScientificNumber = formatScientificReportNumber;
  formatters.formatPValue = sharedFormatPValue;

  function sanitizeP(value){
    const num = toNumericPValue(value);
    return Number.isFinite(num) && num >= 0 && num <= 1 ? num : null;
  }

  function clampUnit(value){
    if(!Number.isFinite(value)){
      return null;
    }
    return Math.max(0, Math.min(1, value));
  }

  function normalizeMethod(method){
    const raw = typeof method === 'string' ? method.toLowerCase() : '';
    if(raw && METHOD_CONFIG[raw]){
      statsDebug('Debug: stats.normalizeMethod direct match',{ method: raw });
      return raw;
    }
    if(raw){
      for(const [key, cfg] of Object.entries(METHOD_CONFIG)){
        if(Array.isArray(cfg.aliases) && cfg.aliases.includes(raw)){
          statsDebug('Debug: stats.normalizeMethod alias match',{ alias: raw, resolved: key });
          return key;
        }
      }
    }
    statsDebug('Debug: stats.normalizeMethod fallback',{ requested: method, fallback: DEFAULT_METHOD });
    return DEFAULT_METHOD;
  }

  function adjustBonferroni(values){
    const m = values.length || 1;
    return values.map(p => clampUnit(p * m));
  }

  function adjustSidak(values){
    const m = values.length || 1;
    return values.map(p => clampUnit(-Math.expm1(m * Math.log1p(-p))));
  }

  function adjustHolm(values){
    const m = values.length;
    const ordered = values.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 0;
    ordered.forEach((entry, idx) => {
      running = Math.max(running, clampUnit(entry.p * (m - idx)));
      adjusted[entry.index] = clampUnit(running);
    });
    return adjusted;
  }

  function adjustHolmSidak(values){
    const m = values.length;
    const ordered = values.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 0;
    ordered.forEach((entry, idx) => {
      running = Math.max(running, clampUnit(-Math.expm1((m - idx) * Math.log1p(-entry.p))));
      adjusted[entry.index] = clampUnit(running);
    });
    return adjusted;
  }

  function adjustHochberg(values){
    const m = values.length;
    const ordered = values.map((p, index) => ({ p, index })).sort((a, b) => b.p - a.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    ordered.forEach((entry, idx) => {
      running = Math.min(running, clampUnit(entry.p * (idx + 1)));
      adjusted[entry.index] = clampUnit(running);
    });
    return adjusted;
  }

  function adjustBenjaminiHochberg(values){
    const m = values.length;
    const ordered = values.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    for(let i = m - 1; i >= 0; i--){
      const entry = ordered[i];
      running = Math.min(running, clampUnit((entry.p * m) / (i + 1)));
      adjusted[entry.index] = clampUnit(running);
    }
    return adjusted;
  }

  function adjustBenjaminiYekutieli(values){
    const m = values.length;
    let harmonic = 0;
    for(let k = 1; k <= m; k++) harmonic += 1 / k;
    const ordered = values.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    for(let i = m - 1; i >= 0; i--){
      const entry = ordered[i];
      running = Math.min(running, clampUnit((entry.p * m * harmonic) / (i + 1)));
      adjusted[entry.index] = clampUnit(running);
    }
    return adjusted;
  }

  function adjustNone(values){
    return values.slice();
  }

  const METHOD_ADJUSTERS = {
    none: adjustNone,
    bonferroni: adjustBonferroni,
    holm: adjustHolm,
    'holm-sidak': adjustHolmSidak,
    sidak: adjustSidak,
    hochberg: adjustHochberg,
    bh: adjustBenjaminiHochberg,
    by: adjustBenjaminiYekutieli
  };

  stats.adjustPValues = function(pValues, options){
    const values = Array.isArray(pValues) ? pValues.slice() : [];
    const methodKey = normalizeMethod(options?.method);
    const valid = [];
    values.forEach((value, index) => {
      const pValue = sanitizeP(value);
      if(pValue != null) valid.push({ index, pValue });
    });
    const output = new Array(values.length).fill(null);
    if(valid.length){
      const adjuster = METHOD_ADJUSTERS[methodKey] || METHOD_ADJUSTERS[DEFAULT_METHOD];
      const adjustedValid = adjuster(valid.map(entry => entry.pValue));
      valid.forEach((entry, validIndex) => { output[entry.index] = adjustedValid[validIndex]; });
    }
    statsDebug('Debug: stats.adjustPValues complete',{
      method: methodKey,
      totalCount: values.length,
      validCount: valid.length,
      omittedCount: values.length - valid.length,
      adjusted: output
    });
    return output;
  };


  stats.adjustHolmLogPValues = function(logPValues){
    const values = Array.isArray(logPValues) ? logPValues.slice() : [];
    const valid = values
      .map((value, index) => ({ value: toNumericLogPValue(value), index }))
      .filter(entry => (Number.isFinite(entry.value) || entry.value === -Infinity) && entry.value <= 0)
      .sort((left, right) => left.value - right.value);
    const output = new Array(values.length).fill(null);
    let runningLog = -Infinity;
    valid.forEach((entry, rank) => {
      const multiplier = valid.length - rank;
      const candidate = Math.min(0, entry.value + Math.log(multiplier));
      runningLog = Math.max(runningLog, candidate);
      output[entry.index] = runningLog;
    });
    return output;
  };

  const CONTINUOUS_DISTRIBUTION_COLORS = {
    normal: '#d95f02',
    lognormal: '#1b9e77',
    exponential: '#7570b3'
  };

  const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);

  function normalCdf(z){
    // Use the already-validated complementary-gamma normal tail. The former
    // fast-erf polynomial introduced ~1e-7 absolute CDF error, including an
    // incorrect nonzero offset at z=0. This also avoids 1-CDF cancellation
    // for negative-tail probabilities and shares the same precision policy
    // as Graphitix's ordinary normal hypothesis tests.
    return normalUpperTail(-z);
  }

  // Acklam's inverse-standard-normal rational approximation (absolute
  // error approximately 1e-8 or better over practical probability tails).
  // An explicit rational inverse also avoids tail cancellation and preserves
  // the tested numerical contract for all Fisher-z confidence intervals.
  // Shared coefficient arrays are allocated once, not for every quantile.
  const normalQuantileA = Object.freeze([-39.69683028665376,220.9460984245205,
    -275.9285104469687,138.357751867269,-30.66479806614716,2.506628277459239]);
  const normalQuantileB = Object.freeze([-54.47609879822406,161.5858368580409,
    -155.6989798598866,66.80131188771972,-13.28068155288572]);
  const normalQuantileC = Object.freeze([-0.007784894002430293,-0.3223964580411365,
    -2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783]);
  const normalQuantileD = Object.freeze([0.007784695709041462,0.3224671290700398,
    2.445134137142996,3.754408661907416]);
  function normalQuantile(probability){
    const p = Number(probability);
    if(!Number.isFinite(p) || p <= 0 || p >= 1){
      return p === 0 ? -Infinity : (p === 1 ? Infinity : NaN);
    }
    const a=normalQuantileA, b=normalQuantileB;
    const c=normalQuantileC, d=normalQuantileD;
    const tail = q => (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])
      / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
    const threshold = 0.02425;
    if(p < threshold) return tail(Math.sqrt(-2*Math.log(p)));
    if(p > 1-threshold) return -tail(Math.sqrt(-2*Math.log1p(-p)));
    const q = p-0.5;
    const r = q*q;
    return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q
      / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
  }

  // Fisher-z interval for Pearson; Spearman requires its independently
  // calibrated rank-correlation variance (1.06 / (n - 3)). The latter matches
  // Prism's observed 90/95/99% source oracles and is an approximation, not an
  // exact rank-distribution confidence interval.
  function correlationConfidenceInterval(r, sampleSize, alpha = 0.05, method = 'pearson'){
    const correlation = Shared.numericMoments.observation(r);
    const n = Number(sampleSize);
    const levelAlpha = Number(alpha);
    if(!Number.isFinite(correlation) || Math.abs(correlation) >= 1 || !Number.isFinite(n) || n <= 3){
      return null;
    }
    const safeAlpha = Number.isFinite(levelAlpha) && levelAlpha > 0 && levelAlpha < 1
      ? levelAlpha
      : 0.05;
    const fisherZ = 0.5 * Math.log((1 + correlation) / (1 - correlation));
    const standardError = Math.sqrt((method === 'spearman' ? 1.06 : 1) / (n - 3));
    const critical = normalQuantile(1 - (safeAlpha / 2));
    if(!Number.isFinite(standardError) || standardError <= 0 || !Number.isFinite(critical)){
      return null;
    }
    const toCorrelation = value => Math.tanh(value);
    return {
      low: toCorrelation(fisherZ - (critical * standardError)),
      high: toCorrelation(fisherZ + (critical * standardError)),
      method: 'fisher-z'
    };
  }

  function normalPdf(x, mean, sigma){
    if(!Number.isFinite(x) || !Number.isFinite(mean) || !Number.isFinite(sigma) || sigma <= 0){ return 0; }
    const z = (x - mean) / sigma;
    return Math.exp(-0.5 * z * z) / (sigma * SQRT_TWO_PI);
  }

  function logNormalPdf(x, mu, sigma){
    if(!Number.isFinite(x) || x <= 0 || !Number.isFinite(mu) || !Number.isFinite(sigma) || sigma <= 0){ return 0; }
    const z = (Math.log(x) - mu) / sigma;
    return Math.exp(-0.5 * z * z) / (x * sigma * SQRT_TWO_PI);
  }

  function logNormalCdf(x, mu, sigma){
    if(!Number.isFinite(x) || x <= 0 || !Number.isFinite(mu) || !Number.isFinite(sigma) || sigma <= 0){ return 0; }
    return normalCdf((Math.log(x) - mu) / sigma);
  }

  function exponentialPdf(x, lambda){
    if(!Number.isFinite(x) || !Number.isFinite(lambda) || lambda <= 0){ return 0; }
    if(x < 0){ return 0; }
    return lambda * Math.exp(-lambda * x);
  }

  function exponentialCdf(x, lambda){
    if(!Number.isFinite(x) || !Number.isFinite(lambda) || lambda <= 0){ return 0; }
    if(x < 0){ return 0; }
    return 1 - Math.exp(-lambda * x);
  }

  function andersonDarlingStatistic(sortedValues, cdf){
    const n = Array.isArray(sortedValues) ? sortedValues.length : 0;
    if(!n || typeof cdf !== 'function'){
      return NaN;
    }
    const epsilon = 1e-12;
    let sum = 0;
    for(let i = 0; i < n; i++){
      const xLower = sortedValues[i];
      const xUpper = sortedValues[n - 1 - i];
      const Fi = clampUnit(cdf(xLower));
      if(!Number.isFinite(Fi)){
        return NaN;
      }
      const FiClamped = Math.min(Math.max(Fi, epsilon), 1 - epsilon);
      const FjRaw = clampUnit(cdf(xUpper));
      if(!Number.isFinite(FjRaw)){
        return NaN;
      }
      const Fj = Math.min(Math.max(1 - FjRaw, epsilon), 1 - epsilon);
      sum += (2 * (i + 1) - 1) * (Math.log(FiClamped) + Math.log(Fj));
    }
    return -n - (sum / n);
  }

  const CONTINUOUS_DISTRIBUTIONS = {
    normal: {
      key: 'normal',
      label: 'Normal',
      color: CONTINUOUS_DISTRIBUTION_COLORS.normal,
      fit(values){
        const moments = Shared.numericMoments.collect(values);
        const count = moments.count;
        if(count < 2){
          return { key: 'normal', label: 'Normal', valid: false, message: 'Need at least two numeric values.' };
        }
        const mean = Shared.numericMoments.mean(moments);
        const variance = Shared.numericMoments.variance(moments, 0);
        const sigma = Math.sqrt(variance);
        const result = {
          key: 'normal',
          label: 'Normal',
          color: CONTINUOUS_DISTRIBUTION_COLORS.normal,
          valid: Number.isFinite(sigma) && sigma > 0,
          params: { mu: mean, sigma, variance },
          paramOrder: ['mu', 'sigma', 'variance'],
          warnings: [],
          logLikelihood: Number.isFinite(variance) && variance > 0 ? (-0.5 * count * (Math.log(2 * Math.PI) + Math.log(variance) + 1)) : NaN
        };
        if(!result.valid){
          result.message = variance === 0 ? 'Variance is zero; unable to fit a normal distribution.' : 'Variance is outside the representable numerical range.';
          result.warnings.push(result.message);
        }
        result.pdf = x => sigma > 0 ? normalPdf(x, mean, sigma) : 0;
        result.cdf = x => sigma > 0 ? normalCdf((x - mean) / sigma) : (x < mean ? 0 : 1);
        return result;
      }
    },
    lognormal: {
      key: 'lognormal',
      label: 'Log-normal',
      color: CONTINUOUS_DISTRIBUTION_COLORS.lognormal,
      fit(values){
        const finiteValues = values.filter(Number.isFinite);
        if(finiteValues.some(value => value <= 0)){
          return {
            key: 'lognormal',
            label: 'Log-normal',
            color: CONTINUOUS_DISTRIBUTION_COLORS.lognormal,
            valid: false,
            message: 'Log-normal fitting requires all observations to be positive.',
            warnings: ['Log-normal fitting requires all observations to be positive.']
          };
        }
        const reference = finiteValues[0];
        const logReference = Math.log(reference);
        const moments = Shared.numericMoments.collect(finiteValues, value => {
          const relative = (value - reference) / reference;
          return Math.abs(relative) < 0.5 ? Math.log1p(relative) : Math.log(value) - logReference;
        });
        const count = moments.count;
        if(count < 2){
          return { key: 'lognormal', label: 'Log-normal', valid: false, message: 'Need at least two positive values.' };
        }
        const mu = logReference + Shared.numericMoments.mean(moments);
        const logSum = count * mu;
        const varianceLog = Shared.numericMoments.variance(moments, 0);
        const sigma = Math.sqrt(varianceLog);
        const mean = Math.exp(mu + varianceLog / 2);
        const median = Math.exp(mu);
        const result = {
          key: 'lognormal',
          label: 'Log-normal',
          color: CONTINUOUS_DISTRIBUTION_COLORS.lognormal,
          valid: Number.isFinite(sigma) && sigma > 0,
          params: { mu, sigma, mean, median },
          paramOrder: ['mu', 'sigma', 'mean', 'median'],
          warnings: [],
          logLikelihood: sigma > 0
            ? (-count * (Math.log(sigma) + 0.5 * Math.log(2 * Math.PI)) - logSum - count / 2)
            : NaN
        };
        if(!result.valid){
          result.message = varianceLog === 0 ? 'Log-scale variance is zero; unable to fit a log-normal distribution.' : 'Log-scale variance is outside the representable numerical range.';
          result.warnings.push(result.message);
        }
        result.pdf = x => sigma > 0 ? logNormalPdf(x, mu, sigma) : 0;
        result.cdf = x => sigma > 0 ? logNormalCdf(x, mu, sigma) : (x < median ? 0 : 1);
        return result;
      }
    },
    exponential: {
      key: 'exponential',
      label: 'Exponential',
      color: CONTINUOUS_DISTRIBUTION_COLORS.exponential,
      fit(values){
        const finiteValues = values.filter(Number.isFinite);
        if(finiteValues.some(value => value < 0)){
          return {
            key: 'exponential',
            label: 'Exponential',
            color: CONTINUOUS_DISTRIBUTION_COLORS.exponential,
            valid: false,
            message: 'Exponential fitting requires all observations to be non-negative.',
            warnings: ['Exponential fitting requires all observations to be non-negative.']
          };
        }
        let count = 0;
        let sum = 0;
        for(let i = 0; i < finiteValues.length; i++){
          const v = finiteValues[i];
          count += 1;
          sum += v;
        }
        if(!count){
          return { key: 'exponential', label: 'Exponential', valid: false, message: 'No non-negative values supplied.' };
        }
        const mean = sum / count;
        const lambda = mean > 0 ? 1 / mean : 0;
        const result = {
          key: 'exponential',
          label: 'Exponential',
          color: CONTINUOUS_DISTRIBUTION_COLORS.exponential,
          valid: lambda > 0,
          params: { lambda, mean },
          paramOrder: ['lambda', 'mean'],
          warnings: [],
          logLikelihood: lambda > 0 ? (count * Math.log(lambda) - lambda * sum) : NaN
        };
        if(!result.valid){
          result.message = 'Mean is zero; unable to fit an exponential distribution.';
          result.warnings.push(result.message);
        }
        result.pdf = x => lambda > 0 ? exponentialPdf(x, lambda) : 0;
        result.cdf = x => lambda > 0 ? exponentialCdf(x, lambda) : (x < 0 ? 0 : 1);
        return result;
      }
    }
  };

  stats.listContinuousDistributions = function listContinuousDistributions(){
    return Object.values(CONTINUOUS_DISTRIBUTIONS).map(entry => ({
      key: entry.key,
      label: entry.label,
      color: entry.color
    }));
  };

  stats.fitDistribution = function fitDistribution(values, options){
    const list = Array.isArray(values) ? values : [];
    const keyRaw = options?.distribution || options?.type || options?.key || '';
    const key = typeof keyRaw === 'string' ? keyRaw.toLowerCase() : '';
    const def = CONTINUOUS_DISTRIBUTIONS[key];
    if(!def){
      console.warn('stats.fitDistribution unknown distribution',{ distribution: keyRaw });
      return null;
    }
    try{
      const result = def.fit(list);
      return result;
    }catch(err){
      console.error('stats.fitDistribution error',{ distribution: key, message: err?.message });
      return { key, label: def.label, valid: false, message: err?.message || 'Fit failed.' };
    }
  };

  function createStatsSeededRandom(seed){
    let stateValue=(Number(seed) || 1337)>>>0;
    return function next(){
      stateValue=(stateValue+0x6D2B79F5)>>>0;
      let value=stateValue;
      value=Math.imul(value^(value>>>15),value|1);
      value^=value+Math.imul(value^(value>>>7),value|61);
      return ((value^(value>>>14))>>>0)/4294967296;
    };
  }

  function countLabelAllocations(n,k,limit){
    const choose=Math.min(k,n-k);
    let count=1;
    for(let index=1;index<=choose;index++){
      count=(count*(n-choose+index))/index;
      if(count>limit){ return Infinity; }
    }
    return Math.round(count);
  }

  function deriveKolmogorovPermutationSeed(sortedValues,nA,nB){
    let hash=2166136261;
    const source=`${nA}|${nB}|${sortedValues.map(value=>String(value===0?0:value)).join(',')}`;
    for(let index=0;index<source.length;index++){
      hash^=source.charCodeAt(index);
      hash=Math.imul(hash,16777619);
    }
    return (hash>>>0) || 1337;
  }

  function computeTwoSampleKsFromLabels(groups,labels,nA,nB){
    let cumulativeA=0;
    let cumulativeB=0;
    let dPlus=0;
    let dMinus=0;
    for(const group of groups){
      let countA=0;
      for(let index=group.start;index<group.end;index++){
        if(labels[index]===0){ countA+=1; }
      }
      cumulativeA+=countA;
      cumulativeB+=group.size-countA;
      const difference=(cumulativeA/nA)-(cumulativeB/nB);
      dPlus=Math.max(dPlus,difference);
      dMinus=Math.max(dMinus,-difference);
    }
    return { dPlus,dMinus,D:Math.max(dPlus,dMinus) };
  }

  function enumerateTwoSampleKsPermutations(groups,labels,nA,nB,observedStatistic,allocationCount,alternative){
    const total=labels.length;
    const selected=Array.from({length:nA},(_,index)=>index);
    let extreme=0;
    let visited=0;
    while(true){
      labels.fill(1);
      selected.forEach(index=>{ labels[index]=0; });
      const sampleStatistic=computeTwoSampleKsFromLabels(groups,labels,nA,nB);
      const statistic=alternative==='greater' ? sampleStatistic.dPlus
        : alternative==='less' ? sampleStatistic.dMinus
          : sampleStatistic.D;
      if(statistic>=observedStatistic-1e-14){ extreme+=1; }
      visited+=1;
      let cursor=nA-1;
      while(cursor>=0 && selected[cursor]===total-nA+cursor){ cursor-=1; }
      if(cursor<0){ break; }
      selected[cursor]+=1;
      for(let index=cursor+1;index<nA;index++){
        selected[index]=selected[index-1]+1;
      }
    }
    return { p:extreme/visited, iterations:visited, allocationCount };
  }

  // The pooled-label permutation null retains observed ties. Small spaces are
  // enumerated exactly; Monte Carlo uses a deterministic seed and the +1 rule.
  // Auto mode keeps the classical asymptotic path only for larger tie-free data.
  stats.kolmogorovSmirnovTwoSample = function kolmogorovSmirnovTwoSample(sampleA,sampleB,options={}){
    const valuesA=Array.isArray(sampleA)?sampleA.filter(Number.isFinite):[];
    const valuesB=Array.isArray(sampleB)?sampleB.filter(Number.isFinite):[];
    const nA=valuesA.length;
    const nB=valuesB.length;
    const alternative=['less','greater'].includes(options?.alternative)?options.alternative:'two-sided';
    const unavailable=(message)=>({
      available:false,D:NaN,DTwoSided:NaN,DPlus:NaN,DMinus:NaN,p:NaN,nA,nB,
      method:null,methodCode:null,alternative,hasTies:false,iterations:0,seed:null,warning:null,message
    });
    if(!nA || !nB){
      return unavailable('Kolmogorov-Smirnov test needs at least one observation per group.');
    }

    const pooled=[
      ...valuesA.map(value=>({ value,group:0 })),
      ...valuesB.map(value=>({ value,group:1 }))
    ].sort((left,right)=>left.value-right.value);
    const labels=Uint8Array.from(pooled,entry=>entry.group);
    const groups=[];
    let hasTies=false;
    for(let start=0;start<pooled.length;){
      let end=start+1;
      while(end<pooled.length && pooled[end].value===pooled[start].value){ end+=1; }
      const size=end-start;
      if(size>1){ hasTies=true; }
      groups.push({ start,end,size });
      start=end;
    }
    const observed=computeTwoSampleKsFromLabels(groups,labels,nA,nB);
    // SciPy/R KS alternatives are defined on F_A - F_B: "greater" uses its
    // maximum, while "less" uses the magnitude of its minimum.
    const statistic=alternative==='greater' ? observed.dPlus
      : alternative==='less' ? observed.dMinus
        : observed.D;
    const exactLimit=50000;
    const allocationCount=pooled.length<=80
      ? countLabelAllocations(pooled.length,nA,exactLimit)
      : Infinity;
    const exactAvailable=Number.isFinite(allocationCount) && allocationCount<=exactLimit;
    const requestedMode=['permutation','exact','monte-carlo','asymptotic'].includes(options?.resamplingMode)
      ? options.resamplingMode
      : 'auto';
    let mode=requestedMode;
    let warning=null;
    if(mode==='auto'){
      mode=hasTies
        ? (exactAvailable?'exact':'monte-carlo')
        : (exactAvailable?'exact':'asymptotic');
    }else if(mode==='permutation'){
      mode=exactAvailable?'exact':'monte-carlo';
    }
    if(mode==='asymptotic' && hasTies){
      mode=exactAvailable?'exact':'monte-carlo';
      warning='Asymptotic KS calibration was replaced with permutation calibration because tied observations are present.';
    }
    if(mode==='exact' && !exactAvailable){
      mode='monte-carlo';
      warning='The exact permutation space is too large; Monte Carlo permutation calibration was used.';
    }

    let p=NaN;
    let iterations=0;
    let seed=null;
    let method='asymptotic';
    if(mode==='exact'){
      const exact=enumerateTwoSampleKsPermutations(groups,labels,nA,nB,statistic,allocationCount,alternative);
      p=exact.p;
      iterations=exact.iterations;
      method='exact permutation';
    }else if(mode==='monte-carlo'){
      const requestedIterations=Number(options?.iterations);
      iterations=Number.isFinite(requestedIterations) && requestedIterations>0
        ? Math.min(200000,Math.max(1,Math.round(requestedIterations)))
        : 19999;
      const requestedSeed=Number(options?.seed);
      seed=Number.isFinite(requestedSeed)
        ? (Math.round(requestedSeed)>>>0) || 1337
        : deriveKolmogorovPermutationSeed(pooled.map(entry=>entry.value),nA,nB);
      const nextRandom=createStatsSeededRandom(seed);
      let extreme=0;
      for(let iteration=0;iteration<iterations;iteration++){
        for(let index=labels.length-1;index>0;index--){
          const other=Math.floor(nextRandom()*(index+1));
          const current=labels[index];
          labels[index]=labels[other];
          labels[other]=current;
        }
        if(computeTwoSampleKsFromLabels(groups,labels,nA,nB)[alternative==='two-sided'?'D':alternative==='greater'?'dPlus':'dMinus']>=statistic-1e-14){
          extreme+=1;
        }
      }
      p=(extreme+1)/(iterations+1);
      method=`Monte Carlo permutation (${iterations.toLocaleString('en-US')} shuffles)`;
    }else{
      const effectiveN=(nA*nB)/(nA+nB);
      if(alternative==='two-sided'){
        const sqrtN=Math.sqrt(Math.max(effectiveN,0));
        const lambda=(sqrtN+0.12+(0.11/(sqrtN||1)))*statistic;
        let sum=0;
        for(let index=1;index<=100;index++){
          const term=Math.exp(-2*index*index*lambda*lambda);
          sum+=(index%2?1:-1)*term;
          if(term<1e-10){ break; }
        }
        p=statistic===0?1:clampUnit(2*sum);
      }else{
        p=clampUnit(Math.exp(-2*effectiveN*statistic*statistic));
      }
      method='asymptotic';
    }
    if(!Number.isFinite(p) || p<0 || p>1){
      return unavailable('Kolmogorov-Smirnov p-value could not be evaluated.');
    }
    return {
      available:true,D:statistic,DTwoSided:observed.D,DPlus:observed.dPlus,DMinus:observed.dMinus,p,nA,nB,
      method,methodCode:mode,alternative,hasTies,iterations,seed,warning,message:null
    };
  };

  function sampleStandardNormal(random){
    const u1=Math.max(Number.EPSILON,random());
    const u2=random();
    return Math.sqrt(-2*Math.log(u1))*Math.cos(2*Math.PI*u2);
  }

  function sampleFittedDistribution(key,fit,count,random){
    const params=fit?.params || {};
    const result=[];
    for(let i=0;i<count;i++){
      if(key==='normal') result.push(params.mu+params.sigma*sampleStandardNormal(random));
      else if(key==='lognormal') result.push(Math.exp(params.mu+params.sigma*sampleStandardNormal(random)));
      else if(key==='exponential') result.push(-Math.log(Math.max(Number.EPSILON,1-random()))/params.lambda);
    }
    return result;
  }

  function computeOneSampleKsStatistic(sorted,cdf){
    let maxDiff=0;
    for(let i=0;i<sorted.length;i++){
      const Fi=clampUnit(cdf(sorted[i]));
      if(Fi==null) return NaN;
      const diff=Math.max(Math.abs(Fi-(i+1)/sorted.length),Math.abs(Fi-i/sorted.length));
      if(diff>maxDiff) maxDiff=diff;
    }
    return maxDiff;
  }

  stats.goodnessOfFit = function goodnessOfFit(values, options){
    const keyRaw=options?.distribution || options?.fit?.key || '';
    const key=typeof keyRaw==='string'?keyRaw.toLowerCase():'';
    const def=CONTINUOUS_DISTRIBUTIONS[key];
    if(!def) return null;
    const raw=Array.isArray(values)?values.filter(Number.isFinite):[];
    if(!raw.length) return null;
    const supportValid=key==='lognormal'?raw.every(v=>v>0):key==='exponential'?raw.every(v=>v>=0):true;
    if(!supportValid){
      return {available:false,n:raw.length,message:`${def.label} goodness-of-fit is unavailable because one or more observations violate the distribution support.`};
    }
    const sorted=raw.slice().sort((a,b)=>a-b);
    const alpha=Number.isFinite(options?.alpha)&&options.alpha>0&&options.alpha<1?options.alpha:0.05;
    const parametersEstimated=options?.parametersEstimated!==false;
    const providedFit=options?.fit && typeof options.fit.cdf==='function' ? options.fit : null;
    if(!parametersEstimated && !providedFit){
      return {available:false,n:sorted.length,message:'Fixed-parameter goodness-of-fit requires an explicit fitted distribution.'};
    }
    const fit=options?.fit?.valid===false?null:(providedFit || def.fit(sorted));
    if(!fit || fit.valid===false || typeof fit.cdf!=='function') return {available:false,n:sorted.length,message:fit?.message || 'Distribution fit unavailable.'};
    const ksStat=computeOneSampleKsStatistic(sorted,fit.cdf);
    const adStat=andersonDarlingStatistic(sorted,fit.cdf);
    if(!Number.isFinite(ksStat) || !Number.isFinite(adStat)){
      return {available:false,n:sorted.length,message:'Goodness-of-fit p-values could not be evaluated.'};
    }
    let ksExtreme=0;
    let adExtreme=0;
    let validIterations=0;
    const iterations=Math.max(200,Math.min(20000,Math.round(Number(options?.iterations)||5000)));
    const seed=(Number(options?.seed)||1337)>>>0;
    const random=createStatsSeededRandom(seed);
    for(let iteration=0;iteration<iterations;iteration++){
      const simulated=sampleFittedDistribution(key,fit,sorted.length,random).sort((a,b)=>a-b);
      const calibrationFit=parametersEstimated ? def.fit(simulated) : fit;
      if(!calibrationFit?.valid || typeof calibrationFit.cdf!=='function') continue;
      const simulatedKs=computeOneSampleKsStatistic(simulated,calibrationFit.cdf);
      const simulatedAd=andersonDarlingStatistic(simulated,calibrationFit.cdf);
      if(Number.isFinite(simulatedKs) && Number.isFinite(simulatedAd)){
        validIterations+=1;
        if(simulatedKs>=ksStat-1e-15) ksExtreme+=1;
        if(simulatedAd>=adStat-1e-15) adExtreme+=1;
      }
    }
    if(!validIterations){
      return {available:false,n:sorted.length,message:'Parametric-bootstrap goodness-of-fit calibration failed.'};
    }
    const ksP=(ksExtreme+1)/(validIterations+1);
    const adP=(adExtreme+1)/(validIterations+1);
    const calibration=parametersEstimated
      ? 'parametric bootstrap with parameter refitting'
      : 'parametric bootstrap with fixed parameters';
    if(!Number.isFinite(ksStat) || !Number.isFinite(adStat) || !Number.isFinite(ksP) || !Number.isFinite(adP)
      || ksP < 0 || ksP > 1 || adP < 0 || adP > 1){
      return {
        available:false,
        n:sorted.length,
        message:'Goodness-of-fit p-values could not be evaluated.'
      };
    }
    return {
      available:true,alpha,n:sorted.length,pdf:fit.pdf || null,cdf:fit.cdf,fit,
      calibration,parametersEstimated,iterations:validIterations,seed,
      ks:{statistic:ksStat,pValue:ksP,monteCarloSe:Math.sqrt(ksP*(1-ksP)/(validIterations+1)),reject:ksP<alpha,decision:ksP<alpha?'Reject H₀':'Fail to reject H₀'},
      ad:{statistic:adStat,pValue:adP,monteCarloSe:Math.sqrt(adP*(1-adP)/(validIterations+1)),reject:adP<alpha,decision:adP<alpha?'Reject H₀':'Fail to reject H₀'}
    };
  };

  function createLogFactorialCache(){
    return {
      values: [0],
      maxComputed: 0
    };
  }

  function ensureLogFactorialCache(cache, target){
    const store = cache || createLogFactorialCache();
    const maxTarget = Math.max(0, Math.floor(target));
    if(store.maxComputed < maxTarget){
      let running = store.values[store.maxComputed] || 0;
      for(let i = store.maxComputed + 1; i <= maxTarget; i++){
        running += Math.log(i);
        store.values[i] = running;
      }
      store.maxComputed = maxTarget;
      statsDebug('Debug: stats.logFactCache extended',{ maxComputed: store.maxComputed }); // Debug: log factorial cache grow
    }
    return store;
  }

  function trimLogFactorialCache(cache, target){
    if(!cache){
      return null;
    }
    const maxTarget = Math.max(0, Math.floor(target));
    if(cache.maxComputed > maxTarget){
      cache.values.length = maxTarget + 1;
      cache.maxComputed = maxTarget;
      statsDebug('Debug: stats.logFactCache trimmed',{ maxComputed: cache.maxComputed }); // Debug: log factorial cache trim
    }
    return cache;
  }

  function logChooseWithCache(n, k, cache){
    if(k < 0 || k > n){
      return -Infinity;
    }
    const prepared = ensureLogFactorialCache(cache, n);
    return prepared.values[n] - prepared.values[k] - prepared.values[n - k];
  }

  function logAddExp(left, right){
    if(left === -Infinity){ return right; }
    if(right === -Infinity){ return left; }
    if(!Number.isFinite(left) || !Number.isFinite(right)){
      return NaN;
    }
    const maximum = Math.max(left, right);
    return maximum + Math.log(Math.exp(left - maximum) + Math.exp(right - maximum));
  }

  function logChooseStable(n, k, cache){
    if(!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n){
      return -Infinity;
    }
    const reducedK = Math.min(k, n - k);
    if(reducedK === 0){
      return 0;
    }
    if(cache && n <= 100000){
      return logChooseWithCache(n, reducedK, cache);
    }
    return logGamma(n + 1) - logGamma(reducedK + 1) - logGamma(n - reducedK + 1);
  }

  function hypergeometricLogRangeSum(N, K, n, start, end, denominator, cache){
    if(start > end){
      return -Infinity;
    }
    let current = logChooseStable(K, start, cache)
      + logChooseStable(N - K, n - start, cache)
      - denominator;
    if(!Number.isFinite(current)){
      return -Infinity;
    }
    let logTotal = current;
    for(let value = start; value < end; value += 1){
      const numeratorA = K - value;
      const numeratorB = n - value;
      const denominatorA = value + 1;
      const denominatorB = N - K - n + value + 1;
      if(numeratorA <= 0 || numeratorB <= 0 || denominatorA <= 0 || denominatorB <= 0){
        break;
      }
      current += Math.log(numeratorA)
        + Math.log(numeratorB)
        - Math.log(denominatorA)
        - Math.log(denominatorB);
      if(Number.isFinite(current)){
        logTotal = logAddExp(logTotal, current);
      }
    }
    return logTotal;
  }

  function computeHypergeometricRightTailDetails(params){
    const populationSize = toNumericPValue(params?.populationSize);
    const successPopulation = toNumericPValue(params?.successPopulation);
    const draws = toNumericPValue(params?.draws);
    const observedSuccesses = toNumericPValue(params?.observedSuccesses);
    const inputs = [populationSize, successPopulation, draws, observedSuccesses];
    if(inputs.some(value => !Number.isFinite(value) || !Number.isInteger(value))){
      return { valid: false, pValue: NaN, logPValue: NaN, underflow: false, reason: 'Hypergeometric inputs must be finite integers.' };
    }
    const N = populationSize;
    const K = successPopulation;
    const n = draws;
    const k = observedSuccesses;
    if(N <= 0 || K < 0 || K > N || n < 0 || n > N){
      return { valid: false, pValue: NaN, logPValue: NaN, underflow: false, reason: 'Hypergeometric population and draw counts are incompatible.' };
    }
    const minimum = Math.max(0, n - (N - K));
    const maximum = Math.min(K, n);
    if(k < minimum || k > maximum){
      return { valid: false, pValue: NaN, logPValue: NaN, underflow: false, reason: `Observed overlap must lie between ${minimum} and ${maximum}.` };
    }
    if(k === minimum){
      return { valid: true, pValue: 1, logPValue: 0, underflow: false, reason: null, support: { minimum, maximum } };
    }
    let store = null;
    if(N <= 100000){
      store = ensureLogFactorialCache(params?.cache?.logFactorial, N);
      if(params?.cache){
        params.cache.logFactorial = store;
      }
    }
    const denominator = logChooseStable(N, n, store);
    if(!Number.isFinite(denominator)){
      return { valid: false, pValue: NaN, logPValue: NaN, underflow: false, reason: 'Hypergeometric normalization could not be evaluated.' };
    }
    const expectedOverlap = (n * K) / N;
    let logPValue;
    if(k > expectedOverlap){
      logPValue = Math.min(0, hypergeometricLogRangeSum(N, K, n, k, maximum, denominator, store));
    }else{
      const logLeftTail = hypergeometricLogRangeSum(N, K, n, minimum, k - 1, denominator, store);
      if(logLeftTail === -Infinity){
        logPValue = 0;
      }else{
        const leftTail = Math.min(1, Math.max(0, Math.exp(Math.min(0, logLeftTail))));
        logPValue = leftTail >= 1 ? -Infinity : Math.log1p(-leftTail);
      }
    }
    if(logPValue === -Infinity){
      return { valid: true, pValue: 0, logPValue, underflow: true, reason: null, support: { minimum, maximum } };
    }
    if(!Number.isFinite(logPValue)){
      return { valid: false, pValue: NaN, logPValue: NaN, underflow: false, reason: 'Hypergeometric right-tail probability could not be evaluated.' };
    }
    const minimumLog = Math.log(Number.MIN_VALUE);
    const underflow = logPValue < minimumLog;
    const pValue = underflow ? 0 : Math.min(1, Math.max(0, Math.exp(logPValue)));
    if(statsDebugEnabled()){
      statsDebug('Debug: stats.hypergeom right tail', { N, K, n, k, pValue, logPValue, underflow });
    }
    return {
      valid: true,
      pValue,
      logPValue,
      underflow,
      reason: null,
      support: { minimum, maximum }
    };
  }

  function computeHypergeometricRightTail(params){
    return computeHypergeometricRightTailDetails(params).pValue;
  }

  stats.clampProbability = clampProbability;
  stats.logGamma = logGamma;
  stats.regularizedGammaQ = regularizedGammaQ;
  stats.regularizedBeta = regularizedBeta;
  stats.chiSquareUpperTail = chiSquareUpperTail;
  stats.fUpperTail = fUpperTail;
  stats.studentTUpperTail = studentTUpperTail;
  stats.studentTTwoSidedPValue = studentTTwoSidedPValue;
  stats.studentTQuantile = studentTQuantile;
  // Common uncertainty kernel for raw and entered mean summaries.
  stats.meanConfidenceInterval = function meanConfidenceInterval(mean, sem, n, level){
    if(!Number.isFinite(mean) || !Number.isFinite(sem) || sem < 0
      || !Number.isSafeInteger(n) || n < 2 || !(level > 0 && level < 1)) return null;
    const critical = -studentTQuantile((1 - level) / 2, n - 1);
    const margin = critical * sem;
    const low = mean - margin, high = mean + margin;
    return Number.isFinite(low) && Number.isFinite(high) ? { low, high } : null;
  };
  stats.testMeanEquivalence = testMeanEquivalence;
  stats.spearmanPermutationTest = spearmanPermutationTest;
  stats.pearsonAssociation = pearsonAssociation;
  stats.computeAssociation = computeAssociation;
  stats.associationContractVersion = "scaled-association-v2";
  stats.normalUpperTail = normalUpperTail;
  stats.normalTwoSidedPValue = normalTwoSidedPValue;
  stats.normalQuantile = normalQuantile;
  stats.correlationConfidenceInterval = correlationConfidenceInterval;

  // Full maximized log likelihood, including normalizing constants. The
  // caller declares ALL estimated parameters, including nuisance parameters.
  // Never infer parameter counts from presentation rows or residual df.
  stats.informationCriteria = function({family, sampleSize, meanParameterCount, nuisanceParameterCount, logLikelihood, responseScale='original', varianceModel=null, aiccSupported=true}){
    const n=sampleSize, p=meanParameterCount, q=nuisanceParameterCount;
    const validCounts=Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(p)&&p>=0&&Number.isSafeInteger(q)&&q>=0;
    const k=validCounts?p+q:NaN;
    const available=validCounts&&Number.isSafeInteger(k)&&Number.isFinite(logLikelihood);
    const aic=available?2*k-2*logLikelihood:NaN;
    const bic=available?k*Math.log(n)-2*logLikelihood:NaN;
    const aicc=available&&aiccSupported&&n>k+1?aic+2*k*(k+1)/(n-k-1):NaN;
    return {aic,aicc,bic,likelihood:{family,sampleSize:n,meanParameterCount:p,nuisanceParameterCount:q,
      parameterCount:k,logLikelihood:available?logLikelihood:NaN,responseScale,varianceModel,
      available,aiccAvailable:Number.isFinite(aicc),
      aiccReason:!available?'Likelihood unavailable.':!aiccSupported?'Small-sample correction not validated for this likelihood.':n<=k+1?'AICc requires N > K + 1.':null}};
  };

  stats.gaussianRegressionCriteria = function({sse,sampleSize,meanParameterCount,family='gaussian',logJacobian=0}){
    const n=sampleSize, p=meanParameterCount;
    // RSS/N is the ML variance, not the unbiased residual variance. Use
    // logarithms separately so division by N cannot underflow.
    const meanFitAvailable=Number.isSafeInteger(n)&&Number.isSafeInteger(p)&&p>=0&&n>p
      &&Number.isFinite(sse)&&sse>=0&&Number.isFinite(logJacobian);
    const ll=meanFitAvailable&&sse>0
      ? -0.5*n*(Math.log(2*Math.PI)+1+Math.log(sse)-Math.log(n))+logJacobian : NaN;
    const result=stats.informationCriteria({family,sampleSize:n,meanParameterCount:p,nuisanceParameterCount:1,
      logLikelihood:ll,responseScale:'original',varianceModel:'common',
      aiccSupported:family!=='conditional-gaussian-ar'});
    return {...result,likelihood:{...result.likelihood,meanFitAvailable,objectiveSse:sse,logJacobian,
      residualScale:family==='lognormal-regression'?'log Y':'original'}};
  };

  // The caller establishes common observations and comparable likelihoods.
  // An isolated finite score does not constitute a model comparison.
  stats.preferredAicc = function(candidates){
    const eligible=candidates.filter(entry=>Number.isFinite(entry[1]));
    if(eligible.length<2) return null;
    const minAicc=Math.min(...eligible.map(entry=>entry[1]));
    const bestLabels=eligible.filter(entry=>entry[1]===minAicc).map(entry=>entry[0]);
    return {bestLabels,minAicc,eligibleCount:eligible.length};
  };

  // Compare only two valid likelihoods over the SAME original observations.
  // The lognormal fit already includes the log-transformation Jacobian.
  stats.compareNormalLognormal = function(values){
    const data=(Array.isArray(values)?values:[]).map(Shared.numericMoments.observation).filter(Number.isFinite);
    if(data.length<2) return null;
    const normalFit=stats.fitDistribution(data,{distribution:'normal'});
    const positive=data.every(value=>value>0);
    const lognormalFit=positive?stats.fitDistribution(data,{distribution:'lognormal'}):null;
    const criterion=(fit,family)=>stats.informationCriteria({family,sampleSize:data.length,
      meanParameterCount:1,nuisanceParameterCount:1,logLikelihood:fit?.valid===true?fit.logLikelihood:NaN,
      varianceModel:'common'}).aicc;
    const normalAicc=criterion(normalFit,'normal'),lognormalAicc=criterion(lognormalFit,'lognormal');
    const comparison=stats.preferredAicc([['normal',normalAicc],['lognormal',lognormalAicc]]);
    const available=!!comparison;
    const deltaAicc=available?Math.abs(normalAicc-lognormalAicc):NaN;
    return {available,normalAicc,lognormalAicc,deltaAicc,normalFit,lognormalFit,
      preferred:available?(comparison.bestLabels.length>1?'tie':comparison.bestLabels[0]):null,
      message:available?null:!positive?'Normal and log-normal AICc cannot be compared: non-positive observations are outside log-normal support.':
        data.length<=3?'AICc comparison requires more than three observations for two-parameter distributions.':
        'AICc comparison unavailable: at least one candidate likelihood could not be estimated.'};
  };
  stats.finiteProbabilityOrFallback = finiteProbabilityOrFallback;

  stats.createLogFactorialCache = createLogFactorialCache;
  stats.ensureLogFactorialCache = ensureLogFactorialCache;
  stats.trimLogFactorialCache = trimLogFactorialCache;
  stats.logChooseWithCache = logChooseWithCache;
  stats.logChooseStable = logChooseStable;
  stats.computeHypergeometricRightTailDetails = computeHypergeometricRightTailDetails;
  stats.computeHypergeometricRightTail = computeHypergeometricRightTail;

  stats.listCorrections = function(){
    const list = Object.entries(METHOD_CONFIG).map(([value, cfg]) => ({ value, label: cfg.label }));
    statsDebug('Debug: stats.listCorrections',{ methods: list.map(item => item.value) });
    return list;
  };



  const reporting = Shared.statsReporting = Shared.statsReporting || {};

  function humanizeAnalysisKey(key){
    if(typeof key !== 'string' || !key){
      return '';
    }
    return key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .replace(/\bci\b/gi, 'CI')
      .replace(/\baicc\b/gi, 'AICc')
      .replace(/\baic\b/gi, 'AIC')
      .replace(/\bbic\b/gi, 'BIC')
      .replace(/\bauc\b/gi, 'AUC')
      .replace(/\broc\b/gi, 'ROC')
      .replace(/\bpr\b/gi, 'PR')
      .replace(/\bpca\b/gi, 'PCA')
      .replace(/\bqq\b/gi, 'QQ')
      .replace(/\bcox\b/gi, 'Cox')
      .trim()
      .replace(/^./, char => char.toUpperCase());
  }

  function isInternalAnalysisSpecKey(key){
    return key === 'index' || key === 'key' || key === '__internal' || key === '__debug';
  }

  function sanitizeAnalysisSpecForDisplay(value){
    if(value == null || value === ''){
      return undefined;
    }
    if(Array.isArray(value)){
      const items = value
        .map(item => sanitizeAnalysisSpecForDisplay(item))
        .filter(item => item !== undefined);
      return items.length ? items : undefined;
    }
    if(typeof value === 'object'){
      const output = {};
      Object.entries(value).forEach(([key, entry]) => {
        if(isInternalAnalysisSpecKey(key)){
          return;
        }
        const cleaned = sanitizeAnalysisSpecForDisplay(entry);
        if(cleaned === undefined){
          return;
        }
        if(cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned) && !Object.keys(cleaned).length){
          return;
        }
        output[key] = cleaned;
      });
      return Object.keys(output).length ? output : undefined;
    }
    return value;
  }

  function formatAnalysisSummaryValue(key, value){
    if(value == null || value === ''){
      return '';
    }
    if(typeof value === 'boolean'){
      return value ? 'Yes' : 'No';
    }
    if(typeof value === 'number'){
      if((key === 'ciLevel' || /confidence/i.test(key)) && value > 0 && value <= 1){
        return `${(value * 100).toFixed(value * 100 % 1 === 0 ? 0 : 1)}%`;
      }
      return String(value);
    }
    if(Array.isArray(value)){
      if(!value.length){
        return '';
      }
      const namedItems = value.map(item => {
        if(item && typeof item === 'object'){
          return item.header || item.label || item.name || item.value || null;
        }
        return item;
      }).filter(item => item != null && item !== '');
      if(namedItems.length){
        return namedItems.join(', ');
      }
      return `${value.length} item${value.length === 1 ? '' : 's'}`;
    }
    if(typeof value === 'object'){
      const named = value.label || value.name || value.header || value.value || null;
      if(named != null && named !== ''){
        return String(named);
      }
      return '';
    }
    return String(value);
  }

  function shouldHideAnalysisSummaryKey(key){
    if(typeof key !== 'string' || !key){
      return false;
    }
    const normalized = key.trim();
    return normalized === 'schemaVersion'
      || normalized === 'seed'
      || normalized === 'randomSeed'
      || normalized === 'generatedAt'
      || normalized === 'hazardRatioRows'
      || normalized === 'coxCoefficientCount'
      || normalized === 'logRankAvailable'
      || normalized === 'rowCount'
      || normalized === 'columnCount'
      || normalized === 'colCount'
      || normalized === 'pointCount';
  }

  function copyReportTextToClipboard(text, button){
    const value = typeof text === 'string' ? text : String(text ?? '');
    const onDebug = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const setButtonState = (label, isError) => {
      if(!button){
        return;
      }
      button.textContent = label;
      if(isError){
        button.dataset.copyState = 'error';
      }else if(label === 'Copied'){
        button.dataset.copyState = 'copied';
      }else{
        delete button.dataset.copyState;
      }
    };
    const resetLater = () => {
      if(!button){
        return;
      }
      global.setTimeout(() => {
        button.textContent = 'Copy';
        delete button.dataset.copyState;
      }, 1600);
    };
    const fallbackCopy = () => {
      if(!global.document || !global.document.createElement || !global.document.body){
        return false;
      }
      const textarea = global.document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      global.document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      let ok = false;
      try{
        ok = typeof global.document.execCommand === 'function' ? !!global.document.execCommand('copy') : false;
      }catch(error){
        if(onDebug){
          statsDebug('Debug: statsReporting.copyReportTextToClipboard fallback failed', { message: error?.message || String(error) });
        }
        ok = false;
      }
      global.document.body.removeChild(textarea);
      return ok;
    };
    const complete = copied => {
      if(copied){
        setButtonState('Copied', false);
      }else{
        setButtonState('Copy failed', true);
      }
      resetLater();
      if(onDebug){
        statsDebug('Debug: statsReporting.copyReportTextToClipboard', { copied, length: value.length });
      }
      return copied;
    };
    try{
      if(global.navigator?.clipboard?.writeText){
        return global.navigator.clipboard.writeText(value)
          .then(() => complete(true))
          .catch(error => {
            if(onDebug){
              statsDebug('Debug: statsReporting.copyReportTextToClipboard navigator fallback', { message: error?.message || String(error) });
            }
            return complete(fallbackCopy());
          });
      }
    }catch(error){
      if(onDebug){
        statsDebug('Debug: statsReporting.copyReportTextToClipboard navigator failed', { message: error?.message || String(error) });
      }
    }
    return Promise.resolve(complete(fallbackCopy()));
  }

  function createReportBlockHeader(documentRef, labelText, copyText){
    const row = documentRef.createElement('div');
    row.className = 'stats-report-panel__header';
    const label = documentRef.createElement('div');
    label.className = 'stats-table-lead';
    label.textContent = labelText;
    row.appendChild(label);
    row.appendChild(createReportCopyButton(documentRef, labelText, copyText));
    return row;
  }

  function createReportCopyButton(documentRef, labelText, copyText){
    const button = documentRef.createElement('button');
    button.type = 'button';
    button.className = 'stats-report-panel__copy-btn';
    button.textContent = 'Copy';
    button.__statsReportCopyText = String(copyText || '');
    button.setAttribute('aria-label', `${labelText}: copy to clipboard`);
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      copyReportTextToClipboard(button.__statsReportCopyText || '', button);
    });
    return button;
  }

  function buildAnalysisSummaryLines(spec){
    const cleaned = sanitizeAnalysisSpecForDisplay(spec);
    if(!cleaned || typeof cleaned !== 'object'){
      return [];
    }
    const priorityKeys = [
      'component','testFamily','test','analysis','analysisMode','mode','regressionMode','associationMethod','metric',
      'groupCount','paired','alternative','alpha','ciLevel','correction','fitMethod','fitModel','fitEquation',
      'showHazardRatios','fitCox','covariates','selectedColumns','referenceIndex','postHoc'
    ];
    const seen = new Set();
    const lines = [];
    const pushLine = (label, value) => {
      if(!label || value == null || value === ''){
        return;
      }
      lines.push({ label, value: String(value) });
    };
    const processEntry = (key, value, prefix) => {
      if(value == null || value === '' || shouldHideAnalysisSummaryKey(key)){
        return;
      }
      const label = prefix ? `${prefix}: ${humanizeAnalysisKey(key)}` : humanizeAnalysisKey(key);
      if(Array.isArray(value) || typeof value !== 'object'){
        pushLine(label, formatAnalysisSummaryValue(key, value));
        return;
      }
      const compactValue = formatAnalysisSummaryValue(key, value);
      if(compactValue){
        pushLine(label, compactValue);
        return;
      }
      Object.entries(value).forEach(([childKey, childValue]) => {
        processEntry(childKey, childValue, label);
      });
    };

    priorityKeys.forEach(key => {
      if(Object.prototype.hasOwnProperty.call(cleaned, key)){
        seen.add(key);
        processEntry(key, cleaned[key], '');
      }
    });
    Object.entries(cleaned).forEach(([key, value]) => {
      if(seen.has(key) || shouldHideAnalysisSummaryKey(key)){
        return;
      }
      processEntry(key, value, '');
    });
    return lines.filter(line => line.value && line.value !== 'null');
  }

  function appendAnalysisSummaryBlock(target, lines, documentRef, reportModel, reportTarget){
    if(!target || !Array.isArray(lines) || !lines.length || !documentRef || !documentRef.createElement){
      return;
    }
    const summaryText = lines.map(line => `${line.label}: ${line.value}`).join('\n');
    const section = documentRef.createElement('div');
    section.className = 'stats-report-panel__settings';
    const details = documentRef.createElement('details');
    details.className = 'stats-report-panel__configuration';
    details.open = reportModel?.configurationOpen === true;
    const summary = documentRef.createElement('summary');
    summary.textContent = 'Configuration ';
    const count = documentRef.createElement('span');
    count.textContent = `(${lines.length} ${lines.length === 1 ? 'setting' : 'settings'})`;
    summary.appendChild(count);
    details.appendChild(summary);
    const list = documentRef.createElement('dl');
    lines.forEach(line => {
      const item = documentRef.createElement('div');
      item.className = 'stats-report-panel__summary-item';
      const label = documentRef.createElement('dt');
      label.textContent = line.label;
      const value = documentRef.createElement('dd');
      value.textContent = line.value;
      item.append(label, value);
      list.appendChild(item);
    });
    details.appendChild(list);
    section.append(details, createReportCopyButton(documentRef, 'Configuration', summaryText));
    target.appendChild(section);
    details.addEventListener?.('toggle', () => {
      if(!reportModel || typeof reportModel !== 'object'){
        return;
      }
      reportModel.configurationOpen = details.open === true;
      target.__statsReportModel = cloneStatsReportingValue(reportModel);
      if(reportTarget && typeof reportTarget === 'object'){
        reportTarget.__statsReportModel = cloneStatsReportingValue(reportModel);
      }
    });
  }

  function cloneStatsReportingValue(value){
    if(value == null || typeof value !== 'object'){
      return value;
    }
    try{
      if(typeof global.structuredClone === 'function'){
        return global.structuredClone(value);
      }
    }catch(_err){}
    try{ return JSON.parse(JSON.stringify(value)); }
    catch(_err){ return value; }
  }

  function isStatsReportPValueObject(value){
    if(!value || typeof value !== 'object'){
      return false;
    }
    if(Object.prototype.hasOwnProperty.call(value, '__statsPValueRaw')){
      return true;
    }
    const type = typeof value.type === 'string' ? value.type.toLowerCase() : '';
    return type === 'pvalue' || type === 'p-value' || type === 'p_value';
  }

  function normalizeStatsReportPValueToken(value){
    if(!isStatsReportPValueObject(value)){
      return null;
    }
    const rawSource = Object.prototype.hasOwnProperty.call(value, '__statsPValueRaw')
      ? value.__statsPValueRaw
      : value.value;
    const raw = rawSource == null || rawSource === '' ? NaN : toNumericPValue(rawSource);
    const operator = typeof value.operator === 'string' && value.operator.trim()
      ? value.operator.trim()
      : (typeof value.__statsPValueOperator === 'string' && value.__statsPValueOperator.trim() ? value.__statsPValueOperator.trim() : '=');
    const fallback = typeof value.fallback === 'string'
      ? value.fallback
      : (typeof value.text === 'string' ? value.text : '—');
    return {
      type: 'pValue',
      value: raw,
      operator,
      fallback
    };
  }

  function normalizeStatsReportTextParts(value){
    const parts = [];
    const push = item => {
      if(item == null || item === false){
        return;
      }
      if(Array.isArray(item)){
        item.forEach(push);
        return;
      }
      const pValueToken = normalizeStatsReportPValueToken(item);
      if(pValueToken){
        parts.push(pValueToken);
        return;
      }
      if(item && typeof item === 'object' && typeof item.text === 'string'){
        parts.push({ type: 'text', text: item.text });
        return;
      }
      parts.push({ type: 'text', text: String(item) });
    };
    push(value);
    const merged = [];
    parts.forEach(part => {
      if(!part){
        return;
      }
      if(part.type === 'text'){
        if(!part.text){
          return;
        }
        const previous = merged[merged.length - 1];
        if(previous && previous.type === 'text'){
          previous.text += part.text;
        }else{
          merged.push({ type: 'text', text: part.text });
        }
        return;
      }
      merged.push(part);
    });
    return merged;
  }

  function containsStatsReportPValueToken(value){
    if(Array.isArray(value)){
      return value.some(containsStatsReportPValueToken);
    }
    return !!normalizeStatsReportPValueToken(value);
  }

  function renderStatsReportTextParts(parts, options = {}){
    const scientific = options.scientific === true;
    const rendered = normalizeStatsReportTextParts(parts).map(part => {
      if(part.type === 'pValue'){
        const formatted = formatPValueFromParsedInfo({ value: part.value, operator: part.operator || '=' }, { scientific });
        return formatted == null ? (part.fallback || '—') : String(formatted);
      }
      return String(part.text || '');
    }).join('');
    return normalizeStatNotationText(rendered);
  }

  function getReportSourceParts(source, baseName){
    const textKey = `${baseName}Text`;
    const textValue = typeof source[textKey] === 'string' ? source[textKey] : '';
    const candidates = [
      `${baseName}Parts`,
      `${baseName}Segments`,
      `${baseName}Fragments`
    ];
    for(let index = 0; index < candidates.length; index += 1){
      const key = candidates[index];
      if(Object.prototype.hasOwnProperty.call(source, key) && source[key] != null){
        // Plain-text sentence arrays duplicate the complete text and can lose
        // sentence separators. Prefer that complete string unless the parts
        // contain p-value tokens that need live formatting.
        if(textValue.trim() && !containsStatsReportPValueToken(source[key])){
          return textValue;
        }
        return source[key];
      }
    }
    return Object.prototype.hasOwnProperty.call(source, textKey) ? textValue : '';
  }

  function migrateLegacyStatsReportText(value, source, baseName){
    const text = String(value || '');
    if(Number(source.schemaVersion) >= 4){
      return text;
    }
    const analysisSpec = source.analysisSpec || {};
    const component = String(analysisSpec.component || '').toLowerCase();
    let migrated = text
      .replace(/\banalysed\b/gi, word => word[0] === word[0].toUpperCase() ? 'Analyzed' : 'analyzed')
      .replace(/\banalysable\b/gi, word => word[0] === word[0].toUpperCase() ? 'Analyzable' : 'analyzable')
      .replace(/\bsummarised\b/gi, word => word[0] === word[0].toUpperCase() ? 'Summarized' : 'summarized')
      .replace(/\bmodelling\b/gi, word => word[0] === word[0].toUpperCase() ? 'Modeling' : 'modeling')
      .replace(/\bp values\b/gi, 'p-values');

    [
      'cutoff row', 'category row', 'comparison', 'estimate', 'condition', 'group', 'value', 'test', 'row'
    ].forEach(noun => {
      const escapedNoun = noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const expression = new RegExp(`\\b(\\d+)\\s+${escapedNoun}\\(s\\)`, 'gi');
      migrated = migrated.replace(expression, (_match, count) => `${count} ${noun}${Number(count) === 1 ? '' : 's'}`);
    });

    if(/^box-stats-spec-v(?:7|8)$/.test(String(analysisSpec.schemaVersion || ''))){
      migrated = migrated
        .replace(/([.!?])(?=[A-Z])/g, '$1 ')
        .replace(/\ba independent design\b/gi, 'an independent design')
        .replace(/Confidence intervals not intrinsically tied to the multiplicity procedure used (\d+(?:\.\d+)?)%\./gi, 'Confidence intervals used a nominal $1% confidence level and were not adjusted for multiplicity.')
        .replace(/\b(Holm(?:-Sidak)?|Sidak|Hochberg|Bonferroni) correction applied across (\d+) tests?\./gi, 'The $1 correction was applied across $2 tests.');
      if(analysisSpec.mode === 'grouped'){
        if(/was applied to the grouped dataset\./.test(migrated)){
          const sentenceEnd = migrated.indexOf('.') + 1;
          const remainder = migrated.slice(sentenceEnd).trim();
          const label = String(analysisSpec.analysisLabel || analysisSpec.analysisId || 'The selected analysis');
          const countLabel = (count, singular) => `${Number(count) || 0} ${Number(count) === 1 ? singular : `${singular}s`}`;
          const firstSentence = `${label} was applied to ${countLabel(analysisSpec.groupsCount, 'group')}, ${countLabel(analysisSpec.conditionsCount, 'condition')}, and ${countLabel(analysisSpec.rowsWithData, 'complete row')}.`;
          migrated = [firstSentence, 'The selected grouped analysis was used as configured.', remainder].filter(Boolean).join(' ');
        }
        if(baseName === 'results' && /The selected grouped analysis \(.+\) completed\./.test(migrated)){
          const label = String(analysisSpec.analysisLabel || analysisSpec.analysisId || 'selected grouped analysis');
          const skipped = Number(analysisSpec.partialRowsSkipped) || 0;
          migrated = `The ${label} results are reported in the accompanying table${skipped ? `; ${skipped} incomplete row${skipped === 1 ? '' : 's'} were excluded from complete-case factorial calculations` : ''}.`;
        }
      }
    }

    if(component === 'survival'){
      const comparison = analysisSpec.inference?.comparisons || {};
      if(migrated.includes('at the same family-wise α')){
        const criterion = comparison.criterion === 'fdr'
          ? 'target FDR'
          : comparison.errorControl === 'fwer'
            ? 'family-wise α'
            : 'α';
        const level = Shared.statsInference?.formatLevel?.(comparison.level) || String(comparison.level || '0.05');
        migrated = migrated.replace('at the same family-wise α', `at ${criterion} = ${level}`);
      }
      migrated = migrated
        .replace('The duplicate Cox coefficient table was omitted because the single coefficient equals log(HR).', 'The duplicate Cox coefficient table was omitted because it repeats the single log(HR) coefficient.')
        .replace('Rows with invalid survival time, group, event, or covariate values were excluded from the corresponding analysis.', 'Rows with missing or invalid survival time, group, event, or covariate values were excluded from each affected analysis.');
    }

    if(component === 'line' && baseName === 'results'){
      migrated = migrated.replace(/([^.!?]+?) returned (r(?:ₛ)?|R²) =/g, (_match, series, symbol) => `For ${series.trim()}, ${symbol} =`);
    }
    if(component === 'heatmap'){
      migrated = migrated
        .replace('Row and column clustering summaries reflect the clustering options active in the displayed heatmap.', 'The displayed row and column order reflects the active clustering settings.')
        .replace('after applying the active parsing, filtering, transformation, and clustering options.', 'after applying the active parsing, filtering, and transformation settings. Clustering changes the displayed row and column order.')
        .replace(/family-wise α =/g, analysisSpec.significanceCorrection === 'none' ? 'α =' : 'family-wise α =');
    }
    if(component === 'venn' && baseName === 'results'){
      migrated = migrated.replace(/Smallest Holm-adjusted p-value:\s*(.+?),\s*adjusted p\s*(=|<|>|≤|≥)\s*(.+?)(?=\.\s|$)/, 'Overlap $1 had the smallest Holm-adjusted p-value (p $2 $3)');
    }
    return migrated;
  }

  function migrateLegacyStatsReportParts(value, source, baseName){
    if(Array.isArray(value)){
      return value.map(part => migrateLegacyStatsReportParts(part, source, baseName));
    }
    if(normalizeStatsReportPValueToken(value)){
      return value;
    }
    if(value && typeof value === 'object' && typeof value.text === 'string'){
      return { ...value, text: migrateLegacyStatsReportText(value.text, source, baseName) };
    }
    return typeof value === 'string' ? migrateLegacyStatsReportText(value, source, baseName) : value;
  }

  function reportBlockLabel(label, defaultLabel){
    const text = typeof label === 'string' ? label.trim() : '';
    // Older reports stored the default headings with a trailing "text".
    return !text || text === defaultLabel + ' text' ? defaultLabel : text;
  }

  function normalizeReportModel(report, options = {}){
    const source = report && typeof report === 'object' ? report : {};
    const title = typeof options?.title === 'string' && options.title.trim()
      ? options.title.trim()
      : (typeof source.title === 'string' && source.title.trim() ? source.title.trim() : 'Reporting and reproducibility');
    const methodsParts = normalizeStatsReportTextParts(migrateLegacyStatsReportParts(getReportSourceParts(source, 'methods'), source, 'methods'));
    const resultsParts = normalizeStatsReportTextParts(migrateLegacyStatsReportParts(getReportSourceParts(source, 'results'), source, 'results'));
    return {
      schemaVersion: 4,
      kind: 'stats-report',
      title,
      methodsLabel: reportBlockLabel(options?.methodsLabel || source.methodsLabel, 'Methods'),
      resultsLabel: reportBlockLabel(options?.resultsLabel || source.resultsLabel, 'Results'),
      methodsText: renderStatsReportTextParts(methodsParts, { scientific: DEFAULT_PVALUE_FORMAT_SCIENTIFIC }),
      resultsText: renderStatsReportTextParts(resultsParts, { scientific: DEFAULT_PVALUE_FORMAT_SCIENTIFIC }),
      methodsParts,
      resultsParts,
      analysisSpec: cloneStatsReportingValue(source.analysisSpec || options?.analysisSpecFallback || null),
      figureSummary: cloneStatsReportingValue(source.figureSummary || options?.figureSummary || null),
      open: source.open === true || options?.open === true,
      configurationOpen: source.configurationOpen === true
    };
  }

  reporting.appendReportPanel = function appendReportPanel(target, report, options){
    const documentRef = global.document;
    if(!target || !report || !documentRef || !documentRef.createElement){
      return;
    }
    const existingHost = resolveReportingHost(target);
    const existingPanel = existingHost?.classList?.contains('stats-report-panel')
      ? existingHost
      : (existingHost?.querySelector?.('.stats-report-panel') || null);
    const reportModel = normalizeReportModel({
      ...(report && typeof report === 'object' ? report : {}),
      open: Object.prototype.hasOwnProperty.call(report || {}, 'open')
        ? report.open === true
        : existingPanel?.open === true
    }, options || {});
    if(typeof reporting.clearReportHost === 'function' && options?.replaceExisting !== false){
      reporting.clearReportHost(target);
    }
    let reportTarget = resolveReportingHost(target);
    if(
      target
      && reportTarget
      && reportTarget !== target
      && !reportTarget.isConnected
      && typeof reporting.ensureReportHost === 'function'
    ){
      reportTarget = reporting.ensureReportHost(target, { attachToTarget: true, position: 'last' }) || reportTarget;
    }
    if(!reportTarget || !reportTarget.appendChild){
      reportTarget = target;
    }
    const panel = documentRef.createElement('details');
    panel.className = 'stats-report-panel';
    panel.dataset.statsReporting = '1';
    panel.__statsReportModel = cloneStatsReportingValue(reportModel);
    panel.open = reportModel.open === true;
    const summary = documentRef.createElement('summary');
    summary.textContent = reportModel.title;
    panel.appendChild(summary);

    const scientific = getPanelPValueScientific(target);
    const addBlock = (blockName, labelText, parts) => {
      const normalizedText = renderStatsReportTextParts(parts, { scientific });
      const header = createReportBlockHeader(documentRef, labelText, normalizedText);
      header.dataset.statsReportBlockHeader = blockName;
      panel.appendChild(header);
      const pre = documentRef.createElement('pre');
      pre.dataset.statsReportBlock = blockName;
      pre.dataset.statsReportStructured = '1';
      setStatsRichText(pre, normalizedText);
      panel.appendChild(pre);
    };

    addBlock('methods', reportModel.methodsLabel, reportModel.methodsParts || reportModel.methodsText || '');
    addBlock('results', reportModel.resultsLabel, reportModel.resultsParts || reportModel.resultsText || '');

    const spec = reportModel.analysisSpec || null;
    const displaySpec = sanitizeAnalysisSpecForDisplay(spec);
    const summaryLines = buildAnalysisSummaryLines(displaySpec);
    if(summaryLines.length){
      appendAnalysisSummaryBlock(panel, summaryLines, documentRef, reportModel, reportTarget);
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      statsDebug('Debug: statsReporting.appendReportPanel',{ title: reportModel.title, hasMethods: !!reportModel.methodsText, hasResults: !!reportModel.resultsText, hasAnalysisSpec: !!displaySpec });
    }
    reportTarget.appendChild(panel);
    const tabId = resolveTargetStatsTabId(target, options || {});
    const ownerRoot = target?.closest?.('[data-workspace-tab-id][data-workspace-component]') || null;
    const componentType = String(ownerRoot?.dataset?.workspaceComponent || '').trim().toLowerCase();
    Shared.statsFigureSummary?.registerReportModel?.({
      tabId,
      componentType,
      reportModel,
      scheduleRender: options?.scheduleFigureSummary !== false
    });
    reporting.syncFigureSummaryControls(tabId);
    const syncDisclosureState = () => {
      reportModel.open = panel.open === true;
      panel.__statsReportModel = cloneStatsReportingValue(reportModel);
      if(reportTarget && typeof reportTarget === 'object'){
        reportTarget.__statsReportModel = cloneStatsReportingValue(reportModel);
      }
    };
    panel.addEventListener?.('toggle', syncDisclosureState);
    syncDisclosureState();
    if(typeof reporting.pinReportHostLast === 'function'){
      reporting.pinReportHostLast(target);
    }
    const enhancementTarget = resolveTrackedStatsPanel(target);
    if(enhancementTarget && typeof reporting.enhancePanelNow === 'function'){
      reporting.enhancePanelNow(enhancementTarget, 'append-report-panel');
    }
  };

  const STATS_REPORTING_CONTROL_KEY = 'statsReporting';
  const STATS_PANEL_SELECTORS = [
    '#statsResults',
    '#scatterStatsResults',
    '#lineStatsResults',
    '#rocStatsResults',
    '#histStatsResults',
    '#pieStatsResults',
    '#heatmapStatsContent',
    '#pcaStatsResults',
    '#surfaceStatsSummary',
    '#survivalStatsSummary',
    '#survivalStatsLogRank',
    '#survivalStatsHazardRatios',
    '#survivalStatsCox',
    '#significanceResults'
  ];
  const COLLAPSED_STATS_SECTIONS = new Set(['diagnostics', 'supplementary']);

  function resolveTrackedStatsPanel(target){
    let current = target && target.nodeType === 1 ? target : null;
    while(current){
      if(current.id && trackedStatsPanelIdSet.has(current.id)){
        return current;
      }
      current = current.parentElement || null;
    }
    return null;
  }
  const STATS_SECTION_ORDER = Object.freeze({
    summary: 0,
    estimates: 1,
    comparisons: 2,
    diagnostics: 3,
    supplementary: 4,
    descriptive: 5
  });

  function normalizeStatsSection(value){
    const section = String(value || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(STATS_SECTION_ORDER, section) ? section : 'summary';
  }
  function readStatsSection(node){
    return normalizeStatsSection(node?.nodeType === 1 ? node.getAttribute('data-stats-section') : null);
  }
  const panelEnhancerState = new WeakMap();
  const enhancedStatsPanels = new Set();
  const TRACKED_STATS_PANEL_IDS = STATS_PANEL_SELECTORS
    .filter(selector => typeof selector === 'string' && selector.startsWith('#'))
    .map(selector => selector.slice(1))
    .filter(Boolean);
  const trackedStatsPanelIdSet = new Set(TRACKED_STATS_PANEL_IDS);
  let panelsInstallAttempted = false;
  let panelInstallRescanObserver = null;
  let panelInstallRescanScheduled = false;

  function statsReportingDebug(label, payload){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      statsDebug(`Debug: statsReporting.${label}`, payload || {});
    }
  }

  function resolveStatsTabReference(tabLike){
    if(tabLike && typeof tabLike === 'object' && tabLike.id != null){
      return {
        tabLike,
        tabId: normalizeStatsTabId(tabLike.id)
      };
    }
    const tabId = normalizeStatsTabId(tabLike);
    return {
      tabLike: tabId,
      tabId
    };
  }

  function getTabStatsReportingControlState(tabLike, options = {}){
    const resolved = resolveStatsTabReference(tabLike);
    if(!resolved.tabId || !Shared.workspaceTabs){
      return null;
    }
    try{
      const values = options.create === true
        ? Shared.workspaceTabs.ensureSharedControlState?.(resolved.tabLike, STATS_REPORTING_CONTROL_KEY, {
            tabId: resolved.tabId,
            reason: options.reason || 'stats-reporting-threshold-ensure'
          })
        : Shared.workspaceTabs.getSharedControlState?.(resolved.tabLike, STATS_REPORTING_CONTROL_KEY, {
            tabId: resolved.tabId,
            reason: options.reason || 'stats-reporting-threshold-read'
          });
      return values && typeof values === 'object' ? values : null;
    }catch(err){
      statsReportingDebug('sharedControlError', {
        tabId: resolved.tabId,
        reason: options.reason || null,
        message: err?.message || String(err)
      });
      return null;
    }
  }

  function setPanelPValueScientific(target, value, options = {}){
    const next = sanitizePValueScientific(value, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    const tabId = ensurePanelPValueTabId(target, options);
    if(tabId){
      setTabPValueScientific(tabId, next, {
        reason: options.reason || 'stats-reporting-panel-pvalue-write'
      });
    }
    return projectPanelPValueScientific(target, next, { ...options, tabId });
  }

  function persistStatsReportingStateForTab(tabId, options = {}){
    const key = normalizeStatsTabId(tabId);
    const sessionApi = global.Main?.session || null;
    const activeTab = sessionApi?.getActiveTab?.() || null;
    if(!key || !activeTab || normalizeStatsTabId(activeTab.id) !== key){
      statsReportingDebug('statePersistSkipped', {
        tabId: key || null,
        activeTabId: activeTab?.id || null,
        source: options.source || null
      });
      return false;
    }
    const persistOptions = {
      reason: options.reason || 'stats-reporting-state-change',
      origin: 'user',
      affectsPayload: true,
      snapshotIntent: {
        captureLivePayload: true,
        allowSkipLivePayloadCapture: false
      }
    };
    try{
      if(typeof sessionApi.updateTabPayload === 'function'){
        return sessionApi.updateTabPayload(activeTab, draft => {
          const payload = draft && typeof draft === 'object' && !Array.isArray(draft)
            ? draft
            : { type: activeTab.type || null };
          if(!payload.meta || typeof payload.meta !== 'object' || Array.isArray(payload.meta)){
            payload.meta = {};
          }
          const nextStatsReporting = {
            ...(payload.meta.statsReporting && typeof payload.meta.statsReporting === 'object'
              ? payload.meta.statsReporting
              : {})
          };
          if(hasStoredPValueScientificForTab(key)){
            nextStatsReporting.pValueScientific = readStoredPValueScientificForTab(key);
          }
          if(hasStoredFigureSummaryEnabledForTab(key)){
            nextStatsReporting.figureSummaryEnabled = readStoredFigureSummaryEnabledForTab(key);
          }
          payload.meta.statsReporting = nextStatsReporting;
          return payload;
        }, {
          reason: persistOptions.reason,
          origin: persistOptions.origin
        }) !== false;
      }
      if(typeof sessionApi.persistUserModifiedTabState === 'function'){
        return sessionApi.persistUserModifiedTabState(activeTab, persistOptions) !== false;
      }
      if(typeof sessionApi.persistActiveTabState === 'function'){
        return sessionApi.persistActiveTabState(activeTab, persistOptions) !== false;
      }
    }catch(err){
      statsReportingDebug('statePersistError', {
        tabId: key,
        source: options.source || null,
        message: err?.message || String(err)
      });
    }
    return false;
  }

  function normalizePValueOperator(operator){
    const raw = typeof operator === 'string' ? operator.trim() : '=';
    if(raw === '<=' || raw === '≤') return '≤';
    if(raw === '>=' || raw === '≥') return '≥';
    if(raw === '<' || raw === '>') return raw;
    return '=';
  }

  function splitFormattedPValue(display){
    const text = String(display == null ? '' : display).trim();
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(text);
    if(match){
      return { operator: normalizePValueOperator(match[1]), valueText: match[2].trim() };
    }
    return { operator: '=', valueText: text };
  }

  function formatPValueComparatorBoundary(value, options = {}){
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return String(value);
    }
    const bounded = Math.max(0, Math.min(1, numeric));
    const scientific = options.scientific === true;
    if(scientific && bounded !== 0){
      return formatScientificReportNumber(bounded, { significantDigits: DEFAULT_PVALUE_SIG_DIGITS });
    }
    if(bounded === 0){
      if(options.operator === '<'){
        return scientific
          ? formatScientificReportNumber(DEFAULT_REPORT_PVALUE_MIN, { significantDigits: DEFAULT_PVALUE_SIG_DIGITS })
          : formatDecimalPValueBoundary(DEFAULT_REPORT_PVALUE_MIN, DEFAULT_REPORT_PVALUE_DECIMALS, DEFAULT_PVALUE_SIG_DIGITS);
      }
      return '0';
    }
    const magnitudeDecimals = bounded < 1
      ? Math.max(0, -Math.floor(Math.log10(bounded)) + DEFAULT_PVALUE_SIG_DIGITS - 1)
      : 0;
    const decimals = Math.max(DEFAULT_REPORT_PVALUE_DECIMALS, magnitudeDecimals);
    return decimals <= MAX_REPORT_PVALUE_DECIMAL_PLACES
      ? formatFixedTrimmed(bounded, decimals)
      : formatScientificReportNumber(bounded, { significantDigits: DEFAULT_PVALUE_SIG_DIGITS });
  }

  function formatPValueFromParsedInfo(pInfo, options){
    if(!pInfo || !Number.isFinite(toNumericPValue(pInfo.value))){
      return null;
    }
    const numeric = toNumericPValue(pInfo.value);
    if(numeric < 0 || numeric > 1){
      return createPValueDisplayString('unavailable (invalid probability)', numeric, {
        scientific: options?.scientific === true,
        operator: normalizePValueOperator(pInfo.operator),
        displayOperator: '=',
        thresholded: false
      });
    }
    const requestedOperator = normalizePValueOperator(pInfo.operator);
    const scientific = options?.scientific === true;
    if(requestedOperator !== '='){
      const boundaryText = formatPValueComparatorBoundary(numeric, { scientific, operator: requestedOperator });
      return createPValueDisplayString(`${requestedOperator} ${boundaryText}`, numeric, {
        scientific,
        operator: requestedOperator,
        displayOperator: requestedOperator,
        thresholded: false
      });
    }
    const formatted = sharedFormatPValue(numeric, scientific
      ? { scientific: true, forceScientific: true, displayFloor: true, decimalThreshold: 0.0001 }
      : {
        scientific: false,
        decimals: DEFAULT_REPORT_PVALUE_DECIMALS,
        maxDecimals: DEFAULT_REPORT_PVALUE_DECIMALS,
        decimalThreshold: DEFAULT_REPORT_PVALUE_MIN,
        displayFloor: true
      });
    const parsed = splitFormattedPValue(formatted);
    if(parsed.operator === '='){
      return createPValueDisplayString(parsed.valueText, numeric, { scientific, operator: '=', thresholded: false });
    }
    return createPValueDisplayString(`${parsed.operator} ${parsed.valueText}`, numeric, {
      scientific,
      operator: '=',
      displayOperator: parsed.operator,
      thresholded: true
    });
  }

  function formatPValueExpression(value, options = {}){
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return typeof options.fallback === 'string' ? options.fallback : 'p = n/a';
    }
    const label = typeof options.label === 'string' && options.label.trim() ? options.label.trim() : 'p';
    const scientific = typeof options.scientific === 'boolean'
      ? options.scientific
      : getPanelPValueScientific(options.target || null, options);
    const display = formatPValueFromParsedInfo({ value: numeric, operator: options.operator || '=' }, {
      scientific,
      displayFloor: options.displayFloor === true
    });
    const parsed = splitFormattedPValue(display);
    return `${label} ${parsed.operator} ${parsed.valueText}`;
  }

  function formatInlinePValueReplacement(label, operator, numericText, options){
    const numeric = toNumericPValue(numericText);
    if(!Number.isFinite(numeric)){
      return null;
    }
    return formatPValueExpression(numeric, {
      label: String(label || 'p').trim(),
      operator: operator || '=',
      scientific: options?.scientific === true,
      displayFloor: options?.displayFloor === true
    });
  }

  function replaceInlinePValueText(text, options){
    const source = String(text == null ? '' : text);
    if(!source){
      return source;
    }
    const scientific = options?.scientific === true;
    return source.replace(
      /(\b(?:p(?:\s*[-]?\s*value)?|padj|p\s*\([^)]+\))\b(?:\s*\([^)]+\))?\s*)([<>]=?|=)\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/gi,
      (match, label, operator, numericText) => {
        return formatInlinePValueReplacement(label, operator, numericText, { scientific }) || match;
      }
    );
  }

  function createDefaultPValueFormatControl(documentRef, target, options = {}){
    if(!documentRef || !documentRef.createElement){
      return null;
    }
    const scientific = getPanelPValueScientific(target, options);
    const wrap = documentRef.createElement('span');
    wrap.className = 'stats-pvalue-format-inline';
    const formatLabel = String(target?.getAttribute?.('data-stats-pvalue-format-label') || '').trim() || 'p-value format';
    const label = documentRef.createElement('span');
    label.className = 'stats-pvalue-format-inline__label';
    label.textContent = `${formatLabel}:`;
    wrap.appendChild(label);
    const select = documentRef.createElement('select');
    select.className = 'stats-pvalue-format-select';
    select.setAttribute('aria-label', formatLabel || 'p-value format');
    select.setAttribute('data-parameter-p-value-scientific', scientific ? 'true' : 'false');
    select.setAttribute('data-undo-ignore', '1');
    [['decimal', 'Decimal'], ['scientific', 'Scientific']].forEach(([value, text]) => {
      const option = documentRef.createElement('option');
      option.value = value;
      option.textContent = text;
      select.appendChild(option);
    });
    select.value = scientific ? 'scientific' : 'decimal';
    select.addEventListener('change', event => {
      event.stopPropagation();
      const nextScientific = select.value === 'scientific';
      select.setAttribute('data-parameter-p-value-scientific', nextScientific ? 'true' : 'false');
      const ownerTabId = options.tabId || resolveTargetStatsTabId(target, options) || null;
      if(typeof options.onChange === 'function'){
        options.onChange(nextScientific, event, { tabId: ownerTabId });
        return;
      }
      reporting.setPValueFormatScientific(nextScientific, {
        target,
        tabId: ownerTabId,
        source: target?.id || null,
        persist: true
      });
    });
    wrap.appendChild(select);
    return wrap;
  }

  reporting.createPValueFormatControl = function createPValueFormatControl(target, options = {}){
    const documentRef = options.document || target?.ownerDocument || global.document;
    const tabId = options.tabId || resolveTargetStatsTabId(target, options) || null;
    return createDefaultPValueFormatControl(documentRef, target, { ...options, tabId });
  };

  reporting.createResultsHeaderControls = function createResultsHeaderControls(target, options = {}){
    const documentRef = options.document || target?.ownerDocument || global.document;
    if(!documentRef || typeof documentRef.createDocumentFragment !== 'function'){
      return null;
    }
    const fragment = documentRef.createDocumentFragment();
    const heading = documentRef.createElement('h3');
    heading.className = 'stats-results-title';
    heading.textContent = options.title || 'Results';
    fragment.appendChild(heading);
    const control = reporting.createPValueFormatControl(target, {
      document: documentRef,
      tabId: options.tabId || null,
      onChange: options.onChange
    });
    if(control){ fragment.appendChild(control); }
    return fragment;
  };


  function hasFigureSummaryReport(tabId){
    const key = normalizeStatsTabId(tabId);
    if(!key){
      return false;
    }
    return !!Shared.statsFigureSummary?.__getReportForTab?.(key);
  }

  function resolveFigureSummaryInputs(){
    if(!global.document || typeof global.document.querySelectorAll !== 'function'){
      return [];
    }
    return Array.from(global.document.querySelectorAll(
      '.stats-figure-summary-checkbox[data-parameter-stats-figure-summary="1"]'
    ));
  }

  function resolveSharedStatsReportControls(){
    if(!global.document || typeof global.document.querySelectorAll !== 'function'){
      return [];
    }
    return Array.from(global.document.querySelectorAll('[data-stats-report-control="shared"]'));
  }

  function setFigureControlDisabled(input, disabled){
    if(!input){
      return;
    }
    const nextDisabled = disabled === true;
    input.disabled = nextDisabled;
    input.setAttribute('aria-disabled', nextDisabled ? 'true' : 'false');
    const label = input.closest?.('label');
    label?.classList?.toggle('config-panel__checkbox--disabled', nextDisabled);
  }

  function bindFigureSummaryInput(input){
    if(!input || input.nodeType !== 1 || input.__statsFigureSummaryBound){
      return false;
    }
    input.__statsFigureSummaryBound = true;
    input.addEventListener('change', event => {
      event.stopPropagation();
      const ownerTabId = normalizeStatsTabId(resolveTargetStatsTabId(input));
      const next = reporting.setFigureSummaryEnabled(input.checked, {
        target: input,
        tabId: ownerTabId,
        source: input.id || 'stats-figure-summary-control',
        persist: true,
        reason: 'stats-figure-summary-toggle'
      });
      input.checked = next;
      statsReportingDebug('figureSummaryControlChange', { tabId: ownerTabId || null, enabled: next });
    });
    return true;
  }

  function syncFigureSummaryControlsForTab(tabId){
    const key = normalizeStatsTabId(tabId);
    if(!key){
      return 0;
    }
    const ready = hasFigureSummaryReport(key);
    let count = 0;
    resolveFigureSummaryInputs().forEach(input => {
      if(normalizeStatsTabId(resolveTargetStatsTabId(input)) !== key){
        return;
      }
      bindFigureSummaryInput(input);
      setFigureControlDisabled(input, !ready);
      if(ready){
        input.checked = readStoredFigureSummaryEnabledForTab(key);
      }else{
        // A recovered legacy report may retain the old preference without a
        // usable figure summary. Keep the control visibly off until a valid
        // report is registered; the stored preference can be restored later.
        input.checked = false;
      }
      count += 1;
    });
    resolveSharedStatsReportControls().forEach(input => {
      if(normalizeStatsTabId(resolveTargetStatsTabId(input)) !== key){
        return;
      }
      setFigureControlDisabled(input, !ready);
    });
    return count;
  }

  function syncAllFigureSummaryControls(){
    const tabIds = new Set();
    resolveFigureSummaryInputs().forEach(input => {
      bindFigureSummaryInput(input);
      const tabId = normalizeStatsTabId(resolveTargetStatsTabId(input));
      if(tabId){
        tabIds.add(tabId);
      }
    });
    resolveSharedStatsReportControls().forEach(input => {
      const tabId = normalizeStatsTabId(resolveTargetStatsTabId(input));
      if(tabId){
        tabIds.add(tabId);
      }
    });
    tabIds.forEach(tabId => syncFigureSummaryControlsForTab(tabId));
    return tabIds.size;
  }

  function deferFigureSummaryReadinessSync(tabId){
    const key = normalizeStatsTabId(tabId);
    if(!key){
      return;
    }
    const sync = () => {
      // A report host is cleared immediately before its replacement report is
      // appended. Let that synchronous render transaction finish first.
      if(!hasFigureSummaryReport(key)){
        reporting.syncFigureSummaryControls(key);
      }
    };
    if(typeof global.queueMicrotask === 'function'){
      global.queueMicrotask(sync);
    }else if(typeof global.setTimeout === 'function'){
      global.setTimeout(sync, 0);
    }else{
      sync();
    }
  }

  reporting.bindFigureSummaryControls = function bindFigureSummaryControls(){
    return syncAllFigureSummaryControls();
  };

  reporting.syncFigureSummaryControls = function syncFigureSummaryControls(tabId){
    return syncFigureSummaryControlsForTab(tabId);
  };

  reporting.hasFigureSummaryReport = hasFigureSummaryReport;

  function readStatsPlainText(node){
    if(!node){
      return '';
    }
    const chartStyle = global.Shared?.chartStyle || Shared.chartStyle;
    if(chartStyle && typeof chartStyle.readMathText === 'function'){
      try {
        return chartStyle.readMathText(node);
      }catch(_err){}
    }
    return String(node.textContent || '');
  }

  function setStatsRichText(element, value){
    if(!element){
      return element;
    }
    const text = value == null ? '' : String(value);
    const chartStyle = global.Shared?.chartStyle || Shared.chartStyle;
    if(element.nodeType === 1 && chartStyle && typeof chartStyle.setHtmlMathText === 'function'){
      return chartStyle.setHtmlMathText(element, text);
    }
    element.textContent = text;
    return element;
  }

  function setReportBlockCopyText(panel, blockName, text){
    if(!panel || typeof panel.querySelector !== 'function'){
      return;
    }
    const header = panel.querySelector(`:scope > .stats-report-panel__header[data-stats-report-block-header="${blockName}"]`);
    const button = header?.querySelector?.('.stats-report-panel__copy-btn') || null;
    if(button){
      button.__statsReportCopyText = String(text || '');
    }
  }

  function rerenderStructuredReportPanel(panel, target){
    if(!panel || panel.nodeType !== 1){
      return false;
    }
    const storedModel = panel.__statsReportModel;
    if(!storedModel || typeof storedModel !== 'object'){
      return false;
    }
    const model = normalizeReportModel(storedModel, storedModel);
    const scientific = getPanelPValueScientific(target || panel);
    const methodsText = renderStatsReportTextParts(model.methodsParts || model.methodsText || '', { scientific });
    const resultsText = renderStatsReportTextParts(model.resultsParts || model.resultsText || '', { scientific });
    const methodsBlock = panel.querySelector(':scope > pre[data-stats-report-block="methods"]')
      || Array.from(panel.querySelectorAll(':scope > pre'))[0];
    const resultsBlock = panel.querySelector(':scope > pre[data-stats-report-block="results"]')
      || Array.from(panel.querySelectorAll(':scope > pre'))[1];
    if(methodsBlock){
      methodsBlock.dataset.statsReportStructured = '1';
      setStatsRichText(methodsBlock, methodsText);
      setReportBlockCopyText(panel, 'methods', methodsText);
    }
    if(resultsBlock){
      resultsBlock.dataset.statsReportStructured = '1';
      setStatsRichText(resultsBlock, resultsText);
      setReportBlockCopyText(panel, 'results', resultsText);
    }
    panel.__statsReportModel = cloneStatsReportingValue(model);
    return true;
  }

  function rerenderStructuredReportPanels(target){
    if(!target || typeof target.querySelectorAll !== 'function'){
      return;
    }
    const panels = target.classList?.contains('stats-report-panel')
      ? [target]
      : Array.from(target.querySelectorAll('.stats-report-panel'));
    panels.forEach(panel => rerenderStructuredReportPanel(panel, target));
  }

  function rewriteInlinePValueElements(target){
    if(!target || typeof target.querySelectorAll !== 'function'){
      return;
    }
    const scientific = getPanelPValueScientific(target);
    rerenderStructuredReportPanels(target);
    const elements = target.querySelectorAll(
      '.stats-report-panel pre, .stats-report-panel__summary-item dd, .stats-table-footnote, .stats-table-lead, .stats-assumption-section .assumption-detail'
    );
    elements.forEach(element => {
      if(!element || element.closest('.stats-reporting-controls')){
        return;
      }
      const reportPanel = element.closest?.('.stats-report-panel') || null;
      if(reportPanel?.__statsReportModel && element.dataset?.statsReportStructured === '1'){
        return;
      }
      const structuredParts = Array.isArray(element.__statsTextParts) ? element.__statsTextParts : null;
      if(structuredParts){
        const rendered = renderStatsReportTextParts(structuredParts, { scientific });
        if(rendered !== readStatsPlainText(element)){
          setStatsRichText(element, rendered);
        }
        return;
      }
      const storedSource = element.dataset.statsPvalueSourceText;
      const source = storedSource || readStatsPlainText(element);
      const replaced = replaceInlinePValueText(source, { scientific });
      if(!storedSource && replaced !== source){
        element.dataset.statsPvalueSourceText = source;
      }
      if(replaced !== readStatsPlainText(element)){
        setStatsRichText(element, replaced);
      }
    });
  }

  function getElementStoredPValueInfo(element){
    if(!element || element.nodeType !== 1){
      return null;
    }
    const rawValue = element.dataset?.statsPvalueRaw;
    if(rawValue == null || rawValue === ''){
      return null;
    }
    const numeric = toNumericPValue(rawValue);
    if(!Number.isFinite(numeric)){
      return null;
    }
    const operator = typeof element.dataset?.statsPvalueOperator === 'string' && element.dataset.statsPvalueOperator
      ? element.dataset.statsPvalueOperator
      : '=';
    return { value: numeric, operator };
  }

  function parseElementPValue(element, options){
    return getElementStoredPValueInfo(element) || parsePValue(readStatsPlainText(element), options);
  }

  function rewriteTablePValueCells(table, target){
    if(!table || typeof table.querySelectorAll !== 'function'){
      return;
    }
    const scientific = getPanelPValueScientific(target || table.closest?.('.stats-results-main, .stats-results-advanced-panel') || table.parentElement);
    let headerCells = Array.from(table.querySelectorAll('thead tr th'));
    if(!headerCells.length){
      const firstRow = table.querySelector('tr');
      if(firstRow && firstRow.querySelector('th')){
        headerCells = Array.from(firstRow.querySelectorAll('th'));
      }
    }
    const pColumnIndexes = [];
    headerCells.forEach((cell, index) => {
      if(isPLabel(readStatsPlainText(cell))){
        pColumnIndexes.push(index);
      }
    });
    let bodyRows = Array.from(table.querySelectorAll('tbody tr'));
    if(!bodyRows.length){
      const allRows = Array.from(table.querySelectorAll('tr'));
      if(allRows.length){
        const firstRowCells = Array.from(allRows[0].cells || []);
        const firstRowIsHeader = firstRowCells.some(cell => String(cell.tagName || '').toLowerCase() === 'th');
        bodyRows = firstRowIsHeader ? allRows.slice(1) : allRows;
      }
    }
    const rewriteBareCell = cell => {
      if(!cell){
        return;
      }
      const stored = getElementStoredPValueInfo(cell);
      let parsed = stored;
      if(!parsed){
        const source = cell.dataset.statsPvalueSourceText || readStatsPlainText(cell);
        if(!cell.dataset.statsPvalueSourceText){
          cell.dataset.statsPvalueSourceText = source;
        }
        parsed = parsePValue(source, { allowBare: true });
      }
      const formatted = formatPValueFromParsedInfo(parsed, { scientific });
      if(formatted != null){
        setStatsRichText(cell, String(formatted));
      }
    };
    bodyRows.forEach(row => {
      const cells = Array.from(row.cells || []);
      if(!cells.length){
        return;
      }
      pColumnIndexes.forEach(index => {
        rewriteBareCell(cells[index]);
      });
      if(cells.length >= 2 && isPLabel(readStatsPlainText(cells[0]))){
        rewriteBareCell(cells[cells.length - 1]);
      }
    });
  }

  function parsePValue(rawText, options){
    const source = String(rawText == null ? '' : rawText)
      .replace(/\u2212/g, '-')
      .replace(/,/g, '')
      .trim();
    if(!source){
      return null;
    }
    const explicitMatch = source.match(/\bp(?:\s*[-]?\s*value)?\b[^0-9<>=]*([<>]=?|=)\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i);
    if(explicitMatch){
      const numeric = Number(explicitMatch[2]);
      if(Number.isFinite(numeric)){
        return { value: numeric, operator: explicitMatch[1] || '=' };
      }
    }
    const compactMatch = source.match(/\bp(?:adj|adj\.|value|val)?\s*[:=]\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i);
    if(compactMatch){
      const numeric = Number(compactMatch[1]);
      if(Number.isFinite(numeric)){
        return { value: numeric, operator: '=' };
      }
    }
    if(options?.allowBare === true){
      const bareMatch = source.match(/^([<>]=?|=)?\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/i);
      if(bareMatch){
        const numeric = Number(bareMatch[2]);
        if(Number.isFinite(numeric)){
          return { value: numeric, operator: bareMatch[1] || '=' };
        }
      }
    }
    return null;
  }

  function isPLabel(text){
    const source = String(text || '').toLowerCase();
    return /\b(?:p|p[-\s]?value|p[-\s]?val|adj(?:usted)?\s*p|padj|p\*)\b/.test(source);
  }

  function readElementInferenceSpec(element){
    if(!element || element.nodeType !== 1){
      return null;
    }
    const criterion = element.dataset?.statsInferenceCriterion;
    const level = Number(element.dataset?.statsInferenceLevel);
    if((criterion !== 'alpha' && criterion !== 'fdr') || !Number.isFinite(level) || level <= 0 || level >= 1){
      return null;
    }
    return {
      schemaVersion: 1,
      criterion,
      level,
      method: element.dataset.statsInferenceMethod || 'none',
      errorControl: element.dataset.statsInferenceErrorControl || (criterion === 'fdr' ? 'fdr' : 'unadjusted'),
      valueKind: element.dataset.statsInferenceValueKind || 'raw-p',
      decisionLabel: element.dataset.statsInferenceDecisionLabel || (criterion === 'fdr' ? 'Discovery' : 'Significant'),
      negativeDecisionLabel: element.dataset.statsInferenceNegativeDecisionLabel || (criterion === 'fdr' ? 'No discovery' : 'Not significant')
    };
  }

  function clearSignificanceBadge(cell){
    if(!cell || typeof cell.querySelectorAll !== 'function'){
      return;
    }
    cell.querySelectorAll('.stats-significance-badge').forEach(node => {
      try{ node.remove(); }catch(_err){}
    });
  }

  function renderInferenceBadge(cell, pInfo, decisionSpec){
    clearSignificanceBadge(cell);
    if(!cell || !decisionSpec || !pInfo || !Number.isFinite(pInfo.value)){
      return false;
    }
    if(pInfo.operator === '>' || pInfo.operator === '>='){
      return false;
    }
    const classifier = Shared.statsInference?.classifyPValue;
    if(typeof classifier !== 'function'){
      return false;
    }
    const decision = classifier(pInfo.value, decisionSpec);
    if(!decision.valid || !cell.ownerDocument?.createElement){
      return false;
    }
    const badge = cell.ownerDocument.createElement('span');
    const isPositive = decision.meetsCriterion === true;
    badge.className = `stats-significance-badge ${isPositive ? 'stats-significance-badge--sig' : 'stats-significance-badge--ns'}`;
    badge.textContent = decision.token;
    const criterionText = decisionSpec.criterion === 'fdr' ? 'target FDR' : 'α';
    const methodMeta = Shared.stats?.getCorrectionMeta?.(decisionSpec.method) || null;
    const methodPrefix = decisionSpec.method && decisionSpec.method !== 'none'
      ? `${methodMeta?.shortLabel || decisionSpec.method}-adjusted p; `
      : '';
    badge.title = `${decision.label} (${methodPrefix}${criterionText} = ${Shared.statsInference?.formatLevel?.(decisionSpec.level) || decisionSpec.level})`;
    cell.appendChild(badge);
    return true;
  }

  function annotateTablePValues(table){
    if(!table || typeof table.querySelectorAll !== 'function'){
      return 0;
    }
    let badgeCount = 0;
    table.querySelectorAll('td').forEach(cell => {
      clearSignificanceBadge(cell);
      const decisionSpec = readElementInferenceSpec(cell);
      if(!decisionSpec){
        return;
      }
      const parsed = parseElementPValue(cell, { allowBare: true });
      if(renderInferenceBadge(cell, parsed, decisionSpec)){
        badgeCount += 1;
      }
    });
    return badgeCount;
  }

  function isAdvancedNode(node){
    if(!node || node.nodeType !== 1){
      return false;
    }
    if(node.classList.contains('stats-report-panel')){
      return false;
    }
    return COLLAPSED_STATS_SECTIONS.has(readStatsSection(node));
  }

  function isReportingNode(node){
    if(!node || node.nodeType !== 1){
      return false;
    }
    if(node.getAttribute('data-stats-reporting') === '1'){
      return true;
    }
    return node.classList.contains('stats-report-panel');
  }

  function resolveReportingHost(target){
    const explicitHost = target && target.__statsReportHost;
    if(explicitHost && explicitHost.nodeType === 1){
      return explicitHost;
    }
    return target || null;
  }

  function resolveReportingHostParent(target){
    if(!target || target.nodeType !== 1){
      return null;
    }
    const explicitHost = target.__statsReportHost;
    if(explicitHost && explicitHost.nodeType === 1 && explicitHost.parentNode === target){
      return target;
    }
    if(target.classList?.contains('stats-report-host') && target.parentNode?.nodeType === 1){
      return target.parentNode;
    }
    return null;
  }

  reporting.ensureReportHost = function ensureReportHost(target, options = {}){
    if(!target || target.nodeType !== 1){
      return null;
    }
    const documentRef = target.ownerDocument || global.document;
    if(!documentRef || typeof documentRef.createElement !== 'function'){
      return null;
    }
    const desiredId = typeof options.id === 'string' && options.id.trim()
      ? options.id.trim()
      : null;
    let host = target.__statsReportHost;
    if((!host || host.nodeType !== 1) && desiredId){
      const directChild = Array.from(target.children || []).find(node => node?.nodeType === 1 && node.id === desiredId) || null;
      if(directChild){
        host = directChild;
      }
    }
    if((!host || host.nodeType !== 1) && desiredId){
      const ownerRoot = target.closest?.('.workspace-page, [data-tab-id], [data-workspace-tab-id], [data-graphitix-tab-id]') || null;
      if(ownerRoot && typeof ownerRoot.querySelectorAll === 'function'){
        const ownedHost = Array.from(ownerRoot.querySelectorAll('[id]')).find(node => node?.id === desiredId) || null;
        if(ownedHost){
          host = ownedHost;
        }
      }
    }
    if((!host || host.nodeType !== 1) && desiredId && options.attachToTarget === false && typeof documentRef.getElementById === 'function'){
      const existing = documentRef.getElementById(desiredId);
      if(existing && existing.nodeType === 1){
        host = existing;
      }
    }
    if(!host || host.nodeType !== 1){
      host = documentRef.createElement('div');
    }
    if(desiredId){
      host.id = desiredId;
    }
    const desiredClassName = typeof options.className === 'string' && options.className.trim()
      ? options.className.trim()
      : (host.className || 'stats-report-host');
    host.className = desiredClassName;
    target.__statsReportHost = host;
    if(options.attachToTarget !== false && typeof target.appendChild === 'function'){
      if(host.parentNode !== target){
        target.appendChild(host);
      }
      if(options.position === 'first'){
        if(target.firstElementChild !== host){
          target.insertBefore(host, target.firstChild || null);
        }
      }else if(options.position !== 'keep' && target.lastElementChild !== host){
        target.appendChild(host);
      }
    }
    if(options.migrateReportPanels && host.parentNode === target){
      const strayPanels = Array.from(target.children || []).filter(node => node !== host && isReportingNode(node));
      strayPanels.forEach(panel => {
        host.appendChild(panel);
      });
    }
    if(typeof reporting.pinReportHostLast === 'function'){
      reporting.pinReportHostLast(target);
    }
    return host;
  };

  reporting.pinReportHostLast = function pinReportHostLast(target){
    const parent = resolveReportingHostParent(target);
    if(!parent || typeof parent.appendChild !== 'function'){
      return false;
    }
    const host = resolveReportingHost(parent);
    if(!host || host === parent || host.parentNode !== parent){
      return false;
    }
    if(parent.lastElementChild !== host){
      parent.appendChild(host);
      return true;
    }
    return false;
  };

  reporting.clearReportHost = function clearReportHost(target){
    const reportHost = resolveReportingHost(target);
    const tabId = resolveTargetStatsTabId(target);
    if(tabId){
      Shared.statsFigureSummary?.clearReportModel?.(tabId);
      deferFigureSummaryReadinessSync(tabId);
    }
    if(!reportHost || reportHost.nodeType !== 1){
      return false;
    }
    if(reportHost !== target){
      reportHost.innerHTML = '';
      delete reportHost.__statsReportModel;
      delete reportHost.__statsPanelModel;
      return true;
    }
    let removed = false;
    Array.from(reportHost.children || []).forEach(node => {
      if(isReportingNode(node)){
        reportHost.removeChild(node);
        removed = true;
      }
    });
    if(removed){
      delete reportHost.__statsReportModel;
      delete reportHost.__statsPanelModel;
    }
    return removed;
  };

  reporting.markPanelStale = function markPanelStale(target){
    if(!target || target.nodeType !== 1){
      return false;
    }
    // Invalidated results are no longer a valid projection. Preserve the report
    // host's identity (including separately mounted hosts), not its contents.
    const host = resolveReportingHost(target);
    const attachedHost = host !== target && host?.parentNode === target ? host : null;
    target.setAttribute('data-stats-stale', 'true');
    reporting.clearReportHost(target);
    target.textContent = '';
    if(attachedHost) target.appendChild(attachedHost);
    delete target.__statsReportModel;
    delete target.__statsPanelModel;
    return true;
  };

  reporting.markPanelCurrent = function markPanelCurrent(target){
    if(!target || target.nodeType !== 1){
      return false;
    }
    target.removeAttribute('data-stats-stale');
    return true;
  };

  // The component supplies scientific currentness and availability. This helper
  // only projects the action; a rendered panel is never evidence of a valid result.
  reporting.projectCalculationAction = function projectCalculationAction(button, options = {}){
    if(!button) return false;
    const policy = Shared.componentLifecycle?.statsCalculation;
    const projection = options.presentationOnly
      ? policy?.presentation(options.component, options.owner)
      : policy?.project(options.component, options.owner, options.phase || 'ready', options.disabled);
    const phase = projection?.phase || options.phase || 'ready';
    const labels = {
      ready: 'Calculate statistics',
      invalidated: 'Recalculate statistics',
      current: 'Calculate statistics again',
      'outputs-pending': 'Update predictions',
      calculating: 'Calculating…',
      recalculating: 'Recalculating…',
      preparing: 'Preparing…'
    };
    button.textContent = labels[phase] || labels.ready;
    if(projection || typeof options.disabled === 'boolean'){
      button.disabled = projection?.disabled ?? options.disabled;
    }
    if(['calculating', 'recalculating', 'preparing'].includes(phase)) button.disabled = true;
    const row = button.closest?.('.stats-action-row');
    if(projection && row){
      let label = row.querySelector('.stats-auto-recalculation');
      if(!label){
        label = button.ownerDocument.createElement('label');
        label.className = 'stats-auto-recalculation';
        const checkbox = button.ownerDocument.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('data-undo-ignore', '1');
        label.append(checkbox, button.ownerDocument.createTextNode('Automatically recalculate when data change'));
        row.prepend(label);
      }
      const checkbox = label.querySelector('input');
      checkbox.checked = projection.autoRecalculate;
      checkbox.disabled = projection.busy;
      checkbox.onchange = () => policy.setAutomatic(options.component, options.owner, checkbox.checked);
      const status = row.querySelector('[aria-live="polite"]');
      if(status && options.statusMessage){
        status.textContent = options.statusMessage;
      }else if(status && projection.pendingData){
        status.textContent = 'Updating statistics following data changes.';
      }else if(status && (phase==='outputs-pending' || options.phase === 'invalidated'
        || (options.phase === 'current' && phase !== 'current'))){
        status.textContent = policy.invalidationMessage(options.component, options.owner);
      }
    }
    return true;
  };

  const STATS_MODEL_ALLOWED_TAGS = new Set([
    'div', 'p', 'span', 'strong', 'em', 'i', 'b', 'small', 'sup',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
    'ul', 'ol', 'li', 'details', 'summary', 'pre', 'br'
  ]);
  const STATS_MODEL_ALLOWED_CLASS_PREFIXES = [
    'stats-', 'variance-', 'pca-', 'box-', 'scatter-', 'line-', 'roc-', 'hist-', 'pie-', 'survival-', 'heatmap-', 'surface-', 'math-'
  ];
  const STATS_MODEL_DATASET_KEYS = Object.freeze([
    'statsPvalueRaw',
    'statsPvalueOperator',
    'statsPvalueSourceText',
    'mathScript',
    'statsInferenceCriterion',
    'statsInferenceLevel',
    'statsInferenceMethod',
    'statsInferenceErrorControl',
    'statsInferenceValueKind',
    'statsInferenceDecisionLabel',
    'statsInferenceNegativeDecisionLabel'
  ]);

  function sanitizeStatsClassName(value){
    if(typeof value !== 'string' || !value.trim()){
      return '';
    }
    return value.split(/\s+/)
      .filter(name => STATS_MODEL_ALLOWED_CLASS_PREFIXES.some(prefix => name.startsWith(prefix)))
      .join(' ');
  }

  function captureStatsNodeModel(node){
    if(!node){
      return null;
    }
    if(node.nodeType === 3){
      const text = String(node.nodeValue || '');
      return text ? { type: 'text', text } : null;
    }
    if(node.nodeType !== 1){
      return null;
    }
    if(node.classList?.contains('stats-table-abbreviations') || node.dataset?.statsAutoAbbreviationsContainer === '1'){
      return null;
    }
    // Stats-table cards carry interactive Download/Copy export controls
    // that the tag whitelist below would mangle into raw text and that cannot be re-wired
    // from markup. Capture the card's plain data model instead and re-render it (with live
    // controls) on restore — see renderStatsNodeModel.
    if(node.__statsTableModel && typeof node.__statsTableModel === 'object'){
      const captured = { type: 'stats-table', model: cloneStatsReportingValue(node.__statsTableModel) };
      const cardClass = sanitizeStatsClassName(node.getAttribute?.('class') || '');
      if(cardClass){ captured.className = cardClass; }
      const section = node.getAttribute?.('data-stats-section');
      if(section != null){ captured.section = section; }
      return captured;
    }
    const tag = String(node.tagName || '').toLowerCase();
    if(!STATS_MODEL_ALLOWED_TAGS.has(tag)){
      const text = readStatsPlainText(node).trim();
      return text ? { type: 'text', text } : null;
    }
    const model = { type: 'element', tag };
    const role = node.getAttribute('role');
    const ariaLive = node.getAttribute('aria-live');
    if(role === 'alert' || role === 'status'){ model.role = role; }
    if(ariaLive === 'polite' || ariaLive === 'assertive' || ariaLive === 'off'){ model.ariaLive = ariaLive; }
    const className = sanitizeStatsClassName(node.getAttribute?.('class') || '');
    if(className){
      model.className = className;
    }
    const statsAttrs = {};
    STATS_MODEL_DATASET_KEYS.forEach(key => {
      if(node.dataset && Object.prototype.hasOwnProperty.call(node.dataset, key)){
        statsAttrs[key] = String(node.dataset[key]);
      }
    });
    if(Object.keys(statsAttrs).length){
      model.statsAttrs = statsAttrs;
    }
    const statsSection = node.getAttribute?.('data-stats-section');
    if(statsSection){
      model.statsSection = String(statsSection);
    }
    if(tag === 'details' && node.open === true){
      model.open = true;
    }
    const children = Array.from(node.childNodes || [])
      .map(captureStatsNodeModel)
      .filter(Boolean);
    if(children.length){
      model.children = children;
    }else if(tag !== 'br'){
      const text = readStatsPlainText(node);
      if(text){
        model.children = [{ type: 'text', text }];
      }
    }
    return model;
  }

  function captureStatsChildrenModel(target, options = {}){
    if(!target || target.nodeType !== 1){
      return null;
    }
    const captureNodes = [];
    Array.from(target.childNodes || []).forEach(node => {
      if(node?.nodeType !== 1){
        captureNodes.push(node);
        return;
      }
      if(node.classList?.contains('stats-reporting-controls')){
        return;
      }
      if(node.classList?.contains('stats-results-main') || node.classList?.contains('stats-results-descriptive')){
        captureNodes.push(...Array.from(node.childNodes || []));
        return;
      }
      if(node.classList?.contains('stats-results-advanced-panel')){
        const body = findDirectChildByClass(node, 'stats-results-advanced-panel__body');
        if(body){
          captureNodes.push(...Array.from(body.childNodes || []));
          return;
        }
      }
      captureNodes.push(node);
    });
    const children = captureNodes
      .filter(node => {
        if(options.excludeNode && node === options.excludeNode){
          return false;
        }
        return !(options.excludeReportNodes === true && node.nodeType === 1 && isReportingNode(node));
      })
      .map(captureStatsNodeModel)
      .filter(Boolean);
    return children.length
      ? {
          schemaVersion: 1,
          kind: 'stats-panel',
          children,
          pValueScientific: getPanelPValueScientific(target)
        }
      : null;
  }

  function normalizeStatsPanelModel(model){
    if(!model || typeof model !== 'object'){
      return null;
    }
    const children = Array.isArray(model.children)
      ? model.children
      : (Array.isArray(model.nodes) ? model.nodes : null);
    if(!children){
      return null;
    }
    const normalized = {
      schemaVersion: 1,
      kind: 'stats-panel',
      children: cloneStatsReportingValue(children)
    };
    if(Object.prototype.hasOwnProperty.call(model, 'pValueScientific')){
      normalized.pValueScientific = sanitizePValueScientific(model.pValueScientific, DEFAULT_PVALUE_FORMAT_SCIENTIFIC);
    }
    return normalized;
  }

  function renderStatsNodeModel(documentRef, model){
    if(!documentRef || !model || typeof model !== 'object'){
      return null;
    }
    // Retired disclosure: legacy panel models may still carry the removed technical
    // analysis record node, so never re-mount it from saved state.
    if(model.type !== 'text' && String(model.className || '').split(/\s+/).includes('stats-report-panel__advanced')){
      return null;
    }
    if(model.type === 'text'){
      return documentRef.createTextNode(String(model.text || ''));
    }
    // Re-render a stats-table card from its persisted data model so the interactive
    // Download/Copy export controls are mounted live again (they cannot survive DOM
    // serialization). Falls back to null if the shared renderer is unavailable.
    if(model.type === 'stats-table'){
      if(!model.model || !global.Shared?.statsTable || typeof global.Shared.statsTable.render !== 'function'){
        return null;
      }
      const holder = documentRef.createElement('div');
      global.Shared.statsTable.render({
        target: holder,
        model: model.model,
        contextLabel: model.model?.options?.contextLabel
      });
      const card = holder.firstChild;
      if(card && card.nodeType === 1){
        if(model.className){ card.setAttribute('class', model.className); }
        if(model.section != null){ card.setAttribute('data-stats-section', model.section); }
      }
      return card || null;
    }
    if(model.type !== 'element'){
      return null;
    }
    const tag = STATS_MODEL_ALLOWED_TAGS.has(String(model.tag || '').toLowerCase())
      ? String(model.tag).toLowerCase()
      : 'span';
    const node = documentRef.createElement(tag);
    if(model.role === 'alert' || model.role === 'status'){ node.setAttribute('role', model.role); }
    if(model.ariaLive === 'polite' || model.ariaLive === 'assertive' || model.ariaLive === 'off'){ node.setAttribute('aria-live', model.ariaLive); }
    const className = sanitizeStatsClassName(model.className || '');
    if(className){
      node.className = className;
    }
    if(model.statsAttrs && typeof model.statsAttrs === 'object' && node.dataset){
      STATS_MODEL_DATASET_KEYS.forEach(key => {
        if(Object.prototype.hasOwnProperty.call(model.statsAttrs, key)){
          node.dataset[key] = String(model.statsAttrs[key]);
        }
      });
    }
    if(typeof model.statsSection === 'string' && model.statsSection){
      node.setAttribute('data-stats-section', model.statsSection);
    }
    if(tag === 'details' && model.open === true){
      node.open = true;
    }
    (Array.isArray(model.children) ? model.children : []).forEach(childModel => {
      const child = renderStatsNodeModel(documentRef, childModel);
      if(child){
        node.appendChild(child);
      }
    });
    return node;
  }

  function renderStatsPanelModel(target, model){
    const documentRef = target?.ownerDocument || global.document;
    const normalized = normalizeStatsPanelModel(model);
    if(!target || !documentRef || !normalized){
      return false;
    }
    target.textContent = '';
    const ownerTabId = ensurePanelPValueTabId(target);
    // A report model records the formatting used to construct that result,
    // not a command to change its owner's preferences. Standalone panels
    // (without an owner) may still restore their own saved presentation.
    const scientific = ownerTabId ? readEffectivePValueScientificForTab(ownerTabId)
      : sanitizePValueScientific(normalized.pValueScientific, getPanelPValueScientific(target));
    projectPanelPValueScientific(target, scientific, { tabId: ownerTabId || null });
    normalized.children.forEach(childModel => {
      const child = renderStatsNodeModel(documentRef, childModel);
      if(child){
        target.appendChild(child);
      }
    });
    target.__statsPanelModel = cloneStatsReportingValue(normalized);
    return true;
  }

  function readDirectChildText(node, selector){
    const child = node?.querySelector?.(selector) || null;
    return child ? readStatsPlainText(child).trim() : '';
  }

  function extractReportModelFromPanel(panel){
    if(!panel || panel.nodeType !== 1){
      return null;
    }
    const storedModel = panel.__statsReportModel;
    if(storedModel && typeof storedModel === 'object'){
      return normalizeReportModel({
        ...storedModel,
        open: panel.open === true
      }, storedModel);
    }
    if(!panel.classList?.contains('stats-report-panel')){
      return null;
    }
    const title = readDirectChildText(panel, ':scope > summary') || 'Reporting and reproducibility';
    const preBlocks = Array.from(panel.querySelectorAll?.(':scope > pre') || []);
    const methodsText = preBlocks[0] ? readStatsPlainText(preBlocks[0]) : '';
    const resultsText = preBlocks[1] ? readStatsPlainText(preBlocks[1]) : '';
    if(!methodsText && !resultsText){
      return null;
    }
    return normalizeReportModel({
      title,
      methodsText,
      resultsText,
      open: panel.open === true
    }, { title });
  }

  function captureReportModelFromHost(reportHost){
    if(!reportHost || reportHost.nodeType !== 1){
      return null;
    }
    const reportPanel = reportHost.classList?.contains('stats-report-panel')
      ? reportHost
      : (reportHost.querySelector?.('.stats-report-panel') || null);
    const storedModel = reportHost.__statsReportModel;
    if(storedModel && typeof storedModel === 'object'){
      if(storedModel.kind === 'stats-report'){
        const liveModel = reportPanel ? extractReportModelFromPanel(reportPanel) : null;
        return normalizeReportModel({
          ...storedModel,
          open: liveModel?.open === true
        }, storedModel);
      }
      return normalizeStatsPanelModel(storedModel);
    }
    return extractReportModelFromPanel(reportPanel);
  }

  reporting.capturePanelModel = function capturePanelModel(target){
    if(!target || target.nodeType !== 1){
      return { resultsModel: null, reportModel: null };
    }
    if(target.getAttribute?.('data-stats-stale') === 'true'){
      return { resultsModel: null, reportModel: null };
    }
    const reportHost = resolveReportingHost(target);
    const reportModel = captureReportModelFromHost(reportHost);
    if(reportHost && reportHost !== target){
      if(reportHost.parentNode === target){
        const resultsModel = captureStatsChildrenModel(target, { excludeReportNodes: true, excludeNode: reportHost });
        return { resultsModel, reportModel };
      }
      return { resultsModel: captureStatsChildrenModel(target), reportModel };
    }
    const directReport = target.querySelector?.(':scope > .stats-report-panel') || null;
    return {
      resultsModel: captureStatsChildrenModel(target, { excludeReportNodes: true }),
      reportModel: captureReportModelFromHost(directReport)
    };
  };

  // Called only by the owner after rendering an accepted calculation or
  // descriptive summary. Unlike passive capture, an empty current panel
  // is authoritative and must not resurrect an earlier result.
  reporting.publishPanelModel = function publishPanelModel(target){
    reporting.markPanelCurrent(target);
    return reporting.capturePanelModel(target);
  };

  reporting.normalizeSavedPanelModel = function normalizeSavedPanelModel(saved){
    const source = saved && typeof saved === 'object' ? saved : {};
    const resultsModel = normalizeStatsPanelModel(source.resultsModel || source.panelModel || null);
    const reportModel = source.reportModel && typeof source.reportModel === 'object'
      ? (source.reportModel.kind === 'stats-report'
        ? normalizeReportModel(source.reportModel, source.reportModel)
        : normalizeStatsPanelModel(source.reportModel))
      : null;
    return {
      resultsModel,
      reportModel
    };
  };

  // Construct the ordinary persistent report before projecting it. A
  // calculation completing for an inactive owner needs no DOM to publish.
  reporting.buildPanelModel = function buildPanelModel(children, report, {tabId} = {}){
    const sectionOrder = node => STATS_SECTION_ORDER[normalizeStatsSection(node?.type === 'stats-table' ? node.section : node?.statsSection)];
    const orderedChildren = children.slice().sort((a,b)=>sectionOrder(a)-sectionOrder(b));
    return {
      resultsModel:normalizeStatsPanelModel({
        children:orderedChildren,pValueScientific:getPanelPValueScientific(null,{tabId})
      }),
      reportModel:report?normalizeReportModel(report):null
    };
  };

  reporting.restorePanelModel = function restorePanelModel(target, saved, options = {}){
    if(!target || target.nodeType !== 1){
      return { restoredMain: false, restoredReport: false };
    }
    const normalized = reporting.normalizeSavedPanelModel(saved);
    let restoredMain = false;
    if(normalized.resultsModel){
      restoredMain = renderStatsPanelModel(target, normalized.resultsModel);
    }else if(options.clearMainWhenMissing !== false){
      target.textContent = '';
    }
    let reportHost = null;
    if(typeof options.ensureReportHost === 'function'){
      reportHost = options.ensureReportHost();
    }else{
      reportHost = resolveReportingHost(target);
      if(reportHost && reportHost !== target && !reportHost.isConnected && typeof target.appendChild === 'function'){
        target.appendChild(reportHost);
      }
    }
    let restoredReport = false;
    if(reportHost && reportHost !== target){
      if(normalized.reportModel?.kind === 'stats-report'){
        reportHost.textContent = '';
        reporting.appendReportPanel(target, normalized.reportModel, {
          replaceExisting: false,
          scheduleFigureSummary: options.scheduleFigureSummary !== false
        });
        restoredReport = true;
      }else if(normalized.reportModel){
        restoredReport = renderStatsPanelModel(reportHost, normalized.reportModel);
      }else{
        reportHost.textContent = '';
      }
    }else if(reportHost === target && normalized.reportModel?.kind === 'stats-report'){
      reporting.appendReportPanel(target, normalized.reportModel, {
        replaceExisting: false,
        scheduleFigureSummary: options.scheduleFigureSummary !== false
      });
      restoredReport = true;
    }else if(reportHost === target && normalized.reportModel){
      restoredReport = renderStatsPanelModel(target, normalized.reportModel);
    }
    if(typeof reporting.pinReportHostLast === 'function'){
      reporting.pinReportHostLast(target);
    }
    if(typeof reporting.enhancePanelNow === 'function'){
      reporting.enhancePanelNow(target, 'restore-panel-model');
    }
    reporting.markPanelCurrent(target);
    return {
      restoredMain,
      restoredReport
    };
  };

  function findDirectChildByClass(parent, className){
    if(!parent || !className){
      return null;
    }
    const children = Array.from(parent.children || []);
    for(let index = 0; index < children.length; index += 1){
      const child = children[index];
      if(child?.classList?.contains(className)){
        return child;
      }
    }
    return null;
  }

  function panelHasEnhanceableContent(target){
    if(!target || typeof target.querySelector !== 'function'){
      return false;
    }
    return !!target.querySelector('.stats-table-card, table, .stats-report-panel, .stats-assumption-container');
  }

  function suppressPValueControlForPanel(target){
    if(!target){ return false; }
    const targetId = typeof target.id === 'string' ? target.id : '';
    return targetId === 'surfaceStatsSummary'
      || targetId === 'pcaStatsResults'
      || targetId === 'survivalStatsLogRank'
      || targetId === 'survivalStatsHazardRatios'
      || targetId === 'survivalStatsCox'
      || targetId === 'survivalStatsSummary';
  }

  function ensurePanelScaffold(target, state){
    if(!target || !target.ownerDocument){
      return null;
    }
    const documentRef = target.ownerDocument;
    ensurePanelPValueTabId(target);
    const suppressPValueControl = suppressPValueControlForPanel(target);
    let controls = findDirectChildByClass(target, 'stats-reporting-controls');
    const needsControls = !suppressPValueControl;
    if(!needsControls){
      if(controls && controls.parentNode){ controls.parentNode.removeChild(controls); }
      controls = null;
    }else if(!controls){
      controls = documentRef.createElement('div');
      controls.className = 'stats-reporting-controls';
      controls.setAttribute('data-stats-reporting-controls', '1');
      target.insertBefore(controls, target.firstChild || null);
      statsReportingDebug('createReportingControls', { id: target.id || null });
    }
    if(controls){
      controls.textContent = '';
      if(!suppressPValueControl){
        const extraFactory = typeof target.__statsExtraControlFactory === 'function'
          ? target.__statsExtraControlFactory
          : ((context) => createDefaultPValueFormatControl(context.document, context.target));
        const extraNode = extraFactory ? extraFactory({ document: documentRef, target, controls }) : null;
        if(extraNode){ controls.appendChild(extraNode); }
      }
      controls.hidden = !controls.childNodes.length;
    }
    let main = findDirectChildByClass(target, 'stats-results-main');
    if(!main){
      main = documentRef.createElement('div');
      main.className = 'stats-results-main';
      target.appendChild(main);
    }
    let advancedPanel = findDirectChildByClass(target, 'stats-results-advanced-panel');
    if(!advancedPanel){
      advancedPanel = documentRef.createElement('details');
      advancedPanel.className = 'stats-results-advanced-panel';
      advancedPanel.innerHTML = '<summary>Diagnostics and model details</summary><div class="stats-results-advanced-panel__body"></div>';
      target.appendChild(advancedPanel);
      statsReportingDebug('createAdvancedPanel', { id: target.id || null });
    }
    if(main.nextSibling !== advancedPanel){
      target.insertBefore(advancedPanel, main.nextSibling);
    }
    const advancedBody = findDirectChildByClass(advancedPanel, 'stats-results-advanced-panel__body');
    let descriptive = findDirectChildByClass(target, 'stats-results-descriptive');
    if(!descriptive){
      descriptive = documentRef.createElement('div');
      descriptive.className = 'stats-results-descriptive';
      target.appendChild(descriptive);
    }
    if(advancedPanel.nextSibling !== descriptive){
      target.insertBefore(descriptive, advancedPanel.nextSibling);
    }
    if(typeof reporting.pinReportHostLast === 'function'){
      reporting.pinReportHostLast(target);
    }
    return {
      controls,
      main,
      advancedPanel,
      advancedBody,
      descriptive
    };
  }

  function redistributePanelNodes(target, scaffold){
    if(!target || !scaffold?.main || !scaffold?.advancedBody || !scaffold?.descriptive){
      return;
    }
    const candidates = [];
    const reportingHost = resolveReportingHost(target);
    const pushCandidate = node => {
      if(!node){
        return;
      }
      if(node === scaffold.controls || node === scaffold.main || node === scaffold.advancedPanel || node === scaffold.descriptive || node === reportingHost){
        return;
      }
      if(node.nodeType === 3){
        if(!String(node.textContent || '').trim()){
          return;
        }
        candidates.push(node);
        return;
      }
      if(node.nodeType !== 1){
        return;
      }
      candidates.push(node);
    };
    Array.from(target.childNodes).forEach(pushCandidate);
    Array.from(scaffold.main.childNodes).forEach(pushCandidate);
    Array.from(scaffold.advancedBody.childNodes).forEach(pushCandidate);
    Array.from(scaffold.descriptive.childNodes).forEach(pushCandidate);
    const unique = Array.from(new Set(candidates));
    unique.sort((left, right) => {
      const leftOrder = left.nodeType === 1 ? STATS_SECTION_ORDER[readStatsSection(left)] : 0;
      const rightOrder = right.nodeType === 1 ? STATS_SECTION_ORDER[readStatsSection(right)] : 0;
      return leftOrder - rightOrder;
    });
    const reportingNodes = [];
    unique.forEach(node => {
      if(isReportingNode(node)){
        reportingNodes.push(node);
        return;
      }
      const section = readStatsSection(node);
      const destination = section === 'descriptive'
        ? scaffold.descriptive
        : (isAdvancedNode(node) ? scaffold.advancedBody : scaffold.main);
      destination.appendChild(node);
    });
    reportingNodes.forEach(node => {
      if(reportingHost && typeof reportingHost.appendChild === 'function'){
        reportingHost.appendChild(node);
      }
    });
    scaffold.advancedPanel.hidden = scaffold.advancedBody.childNodes.length === 0;
    scaffold.advancedPanel.setAttribute('aria-hidden', scaffold.advancedPanel.hidden ? 'true' : 'false');
    scaffold.descriptive.hidden = scaffold.descriptive.childNodes.length === 0;
    scaffold.descriptive.setAttribute('aria-hidden', scaffold.descriptive.hidden ? 'true' : 'false');
  }

  function applyPanelEnhancements(target, reason){
    if(!target){
      return;
    }
    const state = panelEnhancerState.get(target);
    if(!state){
      return;
    }
    if(state.applying){
      return;
    }
    state.applying = true;
    state.mutationSuspended = true;
    try{
      const hasMain = !!findDirectChildByClass(target, 'stats-results-main');
      const hasAdvanced = !!findDirectChildByClass(target, 'stats-results-advanced-panel');
      if(!hasMain && !hasAdvanced && !panelHasEnhanceableContent(target)){
        return;
      }
      const scaffold = ensurePanelScaffold(target, state);
      if(!scaffold){
        return;
      }
      redistributePanelNodes(target, scaffold);
      if(typeof reporting.pinReportHostLast === 'function'){
        reporting.pinReportHostLast(target);
      }
      if(global.Shared?.statsTable && typeof global.Shared.statsTable.refreshPValueFormatting === 'function'){
        global.Shared.statsTable.refreshPValueFormatting(target);
      }
      rewriteInlinePValueElements(target);
      let badgeCount = 0;
      const tables = target.querySelectorAll('table');
      tables.forEach(table => {
        rewriteTablePValueCells(table, target);
        badgeCount += annotateTablePValues(table);
      });
      const abbreviationSummary = global.Shared?.statsTable && typeof global.Shared.statsTable.enhanceAbbreviations === 'function'
        ? global.Shared.statsTable.enhanceAbbreviations(target)
        : null;
      statsReportingDebug('enhancePanel', {
        id: target.id || null,
        reason: reason || 'manual',
        badgeCount,
        tables: tables.length,
        abbreviationTerms: abbreviationSummary?.terms || 0,
        reportAbbreviationTerms: abbreviationSummary?.reportTerms || 0
      });
    }finally{
      state.applying = false;
      if(typeof global.setTimeout === 'function'){
        global.setTimeout(() => {
          state.mutationSuspended = false;
        }, 0);
      }else{
        state.mutationSuspended = false;
      }
    }
  }

  function schedulePanelEnhancement(target, reason){
    if(!target){
      return;
    }
    let state = panelEnhancerState.get(target);
    if(!state){
      state = {
        applying: false,
        scheduled: false,
        mutationSuspended: false,
        observer: null
      };
      panelEnhancerState.set(target, state);
    }
    if(state.scheduled){
      return;
    }
    state.scheduled = true;
    const runner = () => {
      state.scheduled = false;
      applyPanelEnhancements(target, reason);
    };
    if(typeof global.requestAnimationFrame === 'function'){
      global.requestAnimationFrame(runner);
    }else{
      global.setTimeout(runner, 0);
    }
  }

  function observeStatsPanel(target){
    if(!target || panelEnhancerState.get(target)?.observer){
      return;
    }
    const state = panelEnhancerState.get(target) || {
      applying: false,
      scheduled: false,
      thresholdInputEl: null,
      mutationSuspended: false,
      observer: null
    };
    if(typeof MutationObserver !== 'function'){
      panelEnhancerState.set(target, state);
      enhancedStatsPanels.add(target);
      schedulePanelEnhancement(target, 'observe-init-no-observer');
      return;
    }
    const observer = new MutationObserver(() => {
      if(state.applying || state.mutationSuspended){
        return;
      }
      schedulePanelEnhancement(target, 'mutation');
    });
    observer.observe(target, { childList: true, subtree: true, characterData: true });
    state.observer = observer;
    panelEnhancerState.set(target, state);
    enhancedStatsPanels.add(target);
    schedulePanelEnhancement(target, 'observe-init');
  }

  function resolveStatsPanelsFromSelectors(selectors){
    const list = Array.isArray(selectors) ? selectors : STATS_PANEL_SELECTORS;
    if(!global.document){
      return [];
    }
    const found = [];
    list.forEach(selector => {
      if(typeof selector !== 'string' || !selector.trim()){
        return;
      }
      if(selector.startsWith('#')){
        const node = global.document.getElementById(selector.slice(1));
        if(node){
          found.push(node);
        }
        return;
      }
      const nodes = global.document.querySelectorAll(selector);
      nodes.forEach(node => found.push(node));
    });
    return Array.from(new Set(found));
  }

  function refreshAllEnhancedPanels(reason){
    enhancedStatsPanels.forEach(panel => {
      if(!panel || !panel.isConnected){
        return;
      }
      schedulePanelEnhancement(panel, reason || 'refresh');
    });
  }

  function refreshEnhancedPanelsForTab(tabId, reason){
    const key = normalizeStatsTabId(tabId);
    if(!key){
      return;
    }
    enhancedStatsPanels.forEach(panel => {
      if(!panel || !panel.isConnected){
        return;
      }
      if(normalizeStatsTabId(resolveTargetStatsTabId(panel)) !== key){
        return;
      }
      schedulePanelEnhancement(panel, reason || 'refresh-tab');
    });
  }

  function nodeTouchesTrackedStatsPanel(node){
    if(!node || node.nodeType !== 1){
      return false;
    }
    const element = node;
    if(element.id && trackedStatsPanelIdSet.has(element.id)){
      return true;
    }
    if(typeof element.querySelector === 'function'){
      for(let index = 0; index < TRACKED_STATS_PANEL_IDS.length; index += 1){
        const panelId = TRACKED_STATS_PANEL_IDS[index];
        if(element.querySelector(`#${panelId}`)){
          return true;
        }
      }
    }
    return false;
  }

  function mutationTouchesTrackedStatsPanel(mutations){
    if(!Array.isArray(mutations) && !(mutations && typeof mutations.forEach === 'function')){
      return false;
    }
    let touched = false;
    mutations.forEach(mutation => {
      if(touched || !mutation){
        return;
      }
      const addedNodes = Array.from(mutation.addedNodes || []);
      const removedNodes = Array.from(mutation.removedNodes || []);
      for(let index = 0; index < addedNodes.length; index += 1){
        if(nodeTouchesTrackedStatsPanel(addedNodes[index])){
          touched = true;
          return;
        }
      }
      for(let index = 0; index < removedNodes.length; index += 1){
        if(nodeTouchesTrackedStatsPanel(removedNodes[index])){
          touched = true;
          return;
        }
      }
    });
    return touched;
  }

  function schedulePanelInstallRescan(reason){
    if(panelInstallRescanScheduled){
      return;
    }
    panelInstallRescanScheduled = true;
    const run = () => {
      panelInstallRescanScheduled = false;
      const panelCount = reporting.installEnhancedPanels();
      statsReportingDebug('rescanInstallEnhancedPanels', { reason: reason || 'mutation', panelCount });
    };
    if(typeof global.requestAnimationFrame === 'function'){
      global.requestAnimationFrame(run);
      return;
    }
    if(typeof global.setTimeout === 'function'){
      global.setTimeout(run, 0);
      return;
    }
    run();
  }

  function ensurePanelInstallRescanObserver(){
    if(panelInstallRescanObserver || typeof MutationObserver !== 'function' || !global.document){
      return;
    }
    const root = global.document.body || global.document.documentElement;
    if(!root){
      return;
    }
    panelInstallRescanObserver = new MutationObserver(mutations => {
      if(mutationTouchesTrackedStatsPanel(mutations)){
        schedulePanelInstallRescan('tracked-panel-mutation');
      }
    });
    panelInstallRescanObserver.observe(root, { childList: true, subtree: true });
    statsReportingDebug('installRescanObserverReady', { trackedPanels: TRACKED_STATS_PANEL_IDS.length });
  }

  function replaceAsciiScientificNotation(text){
    return String(text == null ? '' : text).replace(
      /([+-]?(?:\d+(?:\.\d*)?|\.\d+))[eE]([+-]?\d+)/g,
      (match, mantissaRaw, exponentRaw) => {
        const mantissa = String(mantissaRaw).startsWith('-')
          ? `−${String(mantissaRaw).slice(1)}`
          : String(mantissaRaw).replace(/^\+/, '');
        const exponent = String(Number(exponentRaw));
        return `${mantissa} × 10${toReportSuperscript(exponent)}`;
      }
    );
  }

  function normalizeStatNotationText(text){
    let source = String(text == null ? '' : text);
    if(!source){
      return source;
    }
    source = source
      .replace(/=\s*(<=|>=|≤|≥|<|>)/g, '$1')
      .replace(/\s*(<=|>=|≤|≥|=|<|>)\s*/g, (match, operator) => ` ${normalizePValueOperator(operator)} `)
      .replace(/(<|>|≤|≥)\s+\1/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return replaceAsciiScientificNotation(source);
  }

  reporting.pValue = function createStatsReportPValue(value, options = {}){
    const numeric = toNumericPValue(value);
    const fallback = typeof options.fallback === 'string'
      ? options.fallback
      : (Number.isFinite(numeric) ? String(sharedFormatPValue(numeric, { scientific: DEFAULT_PVALUE_FORMAT_SCIENTIFIC })) : '—');
    const token = {
      type: 'pValue',
      value: numeric,
      operator: typeof options.operator === 'string' && options.operator.trim() ? options.operator.trim() : '=',
      fallback
    };
    if(options.inference && typeof options.inference === 'object'){
      token.__statsInference = options.inference;
    }
    return token;
  };

  reporting.renderTextParts = function renderStatsReportText(parts, options = {}){
    return renderStatsReportTextParts(parts, { scientific: options.scientific === true });
  };

  reporting.formatPValueExpression = formatPValueExpression;
  reporting.formatScientificNumber = formatScientificReportNumber;
  reporting.normalizeNotationText = normalizeStatNotationText;
  // Canonical numeric probability presentation. Every surface that prints a
  // bare p value (table cells, custom tables, graph labels, prose) uses this
  // one policy: three decimals with a documented 0.001 floor. Scientific
  // notation changes the notation only, never the floor.
  reporting.formatPValueNumber = function formatPValueNumber(value, options = {}){
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return '—';
    }
    if(numeric < 0 || numeric > 1){
      return 'unavailable (invalid probability)';
    }
    return String(formatPValueFromParsedInfo(
      { value: numeric, operator: options.operator || '=' },
      { scientific: options.scientific === true }
    ));
  };

  reporting.captureTabState = function captureStatsReportingTabState(tabLike){
    const resolved = resolveStatsTabReference(tabLike);
    const captured = {};
    if(hasStoredPValueScientificForTab(resolved.tabId)){
      captured.pValueScientific = readStoredPValueScientificForTab(resolved.tabId);
    }
    if(hasStoredFigureSummaryEnabledForTab(resolved.tabId)){
      captured.figureSummaryEnabled = readStoredFigureSummaryEnabledForTab(resolved.tabId);
    }
    return Object.keys(captured).length ? captured : null;
  };

  reporting.applyTabState = function applyStatsReportingTabState(tabLike, source = {}, options = {}){
    const tabId = normalizeStatsTabId(typeof tabLike === 'string' ? tabLike : tabLike?.id);
    if(!tabId){
      return null;
    }
    const applyReason = options.reason || 'stats-reporting-tab-state-apply';
    let pValueScientific = DEFAULT_PVALUE_FORMAT_SCIENTIFIC;
    if(source && Object.prototype.hasOwnProperty.call(source, 'pValueScientific')){
      pValueScientific = setTabPValueScientific(
        tabLike,
        source.pValueScientific,
        { reason: applyReason }
      );
    }else{
      pValueScientific = clearTabPValueScientific(tabLike, {
        reason: applyReason
      });
    }
    let figureSummaryEnabled = DEFAULT_FIGURE_SUMMARY_ENABLED;
    if(source && Object.prototype.hasOwnProperty.call(source, 'figureSummaryEnabled')){
      figureSummaryEnabled = setTabFigureSummaryEnabled(tabLike, source.figureSummaryEnabled, { reason:applyReason });
    }else{
      figureSummaryEnabled = clearTabFigureSummaryEnabled(tabLike, { reason:applyReason });
    }
    refreshEnhancedPanelsForTab(tabId, `${applyReason}:project`);
    reporting.syncFigureSummaryControls(tabId);
    Shared.statsFigureSummary?.scheduleRender?.(tabId);
    return { pValueScientific, figureSummaryEnabled };
  };

  reporting.getPValueFormatScientific = function getPValueFormatScientific(options = {}){
    return getPanelPValueScientific(options?.target || null, options || {});
  };

  reporting.hasPValueFormatScientific = function hasPValueFormatScientific(options = {}){
    const tabId = resolveTargetStatsTabId(options?.target || null, options || {});
    return hasStoredPValueScientificForTab(tabId);
  };

  reporting.setPanelPValueFormatScientific = function setPanelPValueFormatScientific(target, value, options = {}){
    return setPanelPValueScientific(target, value, options);
  };

  reporting.projectPanelPValueFormatScientific = projectPanelPValueScientific;

  reporting.setPValueFormatScientific = function setPValueFormatScientific(value, options = {}){
    const target = options?.target && options.target.nodeType === 1 ? options.target : null;
    const previous = target
      ? getPanelPValueScientific(target, options)
      : readEffectivePValueScientificForTab(options?.tabId || resolveActiveStatsTabId());
    const next = target
      ? setPanelPValueScientific(target, value, options)
      : setActiveTabPValueScientific(value, options);
    const tabId = resolveTargetStatsTabId(target, options) || null;
    statsReportingDebug('setPValueFormatScientific', {
      previous,
      next,
      source: options?.source || null,
      targetId: target?.id || null,
      tabId
    });
    try{
      if(typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function'){
        global.dispatchEvent(new global.CustomEvent('stats:pvalue-format-change', {
          detail: { scientific: next, source: options?.source || null, targetId: target?.id || null, tabId }
        }));
      }
    }catch(err){
      statsReportingDebug('dispatchPValueFormatEventError', { message: err?.message || String(err) });
    }
    if(target){
      schedulePanelEnhancement(target, previous === next ? 'pvalue-format-sync' : 'pvalue-format-change');
    }else{
      if(tabId){
        refreshEnhancedPanelsForTab(tabId, previous === next ? 'pvalue-format-sync' : 'pvalue-format-change');
      }else{
        refreshAllEnhancedPanels(previous === next ? 'pvalue-format-sync' : 'pvalue-format-change');
      }
    }
    if(options.persist === true && tabId){
      persistStatsReportingStateForTab(tabId, {
        source: options.source || null,
        reason: options.reason || 'stats-pvalue-format-change'
      });
    }
    return next;
  };

  reporting.getFigureSummaryEnabled = function getFigureSummaryEnabled(options = {}){
    const tabId = normalizeStatsTabId(options?.tabId || options?.tab?.id || resolveTargetStatsTabId(options?.target || null, options));
    return tabId ? readStoredFigureSummaryEnabledForTab(tabId) : DEFAULT_FIGURE_SUMMARY_ENABLED;
  };

  reporting.setFigureSummaryEnabled = function setFigureSummaryEnabled(value, options = {}){
    const tabId = normalizeStatsTabId(options?.tabId || options?.tab?.id || resolveTargetStatsTabId(options?.target || null, options) || resolveActiveStatsTabId());
    const next = setTabFigureSummaryEnabled(tabId, value, { reason:options.reason || 'stats-figure-summary-set' });
    if(options.persist === true && tabId){
      persistStatsReportingStateForTab(tabId, {
        source: options.source || null,
        reason: options.reason || 'stats-figure-summary-set'
      });
    }
    reporting.syncFigureSummaryControls(tabId);
    Shared.statsFigureSummary?.scheduleRender?.(tabId);
    return next;
  };

  reporting.enhancePanelNow = function enhancePanelNow(target, reason){
    if(!target || target.nodeType !== 1){
      return false;
    }
    observeStatsPanel(target);
    applyPanelEnhancements(target, reason || 'manual-sync');
    if(typeof reporting.pinReportHostLast === 'function'){
      reporting.pinReportHostLast(target);
    }
    return true;
  };

  reporting.refreshEnhancedPanels = function refreshEnhancedPanels(reason){
    refreshAllEnhancedPanels(reason || 'manual');
  };

  reporting.installEnhancedPanels = function installEnhancedPanels(options){
    if(!global.document){
      return 0;
    }
    const panels = resolveStatsPanelsFromSelectors(options?.selectors || STATS_PANEL_SELECTORS);
    panels.forEach(panel => observeStatsPanel(panel));
    reporting.bindFigureSummaryControls();
    statsReportingDebug('installEnhancedPanels', { panelCount: panels.length });
    return panels.length;
  };

  function autoInstallEnhancedPanels(){
    if(panelsInstallAttempted){
      ensurePanelInstallRescanObserver();
      return;
    }
    panelsInstallAttempted = true;
    reporting.installEnhancedPanels();
    ensurePanelInstallRescanObserver();
  }

  let figureSummaryLifecycleInstalled = false;
  function installFigureSummaryLifecycle(){
    if(figureSummaryLifecycleInstalled || typeof global.addEventListener !== 'function'){
      return;
    }
    figureSummaryLifecycleInstalled = true;
    global.addEventListener('graphitix:lifecycle-event', event => {
      const detail = event?.detail || {};
      const action = String(detail.action || '').toLowerCase();
      if(!['activate-complete', 'restore-complete', 'draw-settled', 'draw-complete'].includes(action)){
        return;
      }
      reporting.bindFigureSummaryControls();
      const tabId = normalizeStatsTabId(detail.tabId);
      if(tabId){
        reporting.syncFigureSummaryControls(tabId);
      }
    });
  }

  installFigureSummaryLifecycle();

  // Owner-scoped p-value notation state lives in this module. Drop the map
  // entry when its workspace tab is disposed; shared control state is
  // released with the tab runtime.
  function disposeStatsReportingTabState(tabLike, meta = {}){
    const rawTabId = meta.tabId || (typeof tabLike === 'object' ? tabLike?.id : tabLike);
    const tabId = normalizeStatsTabId(rawTabId);
    if(!tabId){
      return false;
    }
    return tabPValueScientificState.delete(tabId);
  }

  try{
    Shared.workspaceTabs?.registerSharedControlDisposer?.(STATS_REPORTING_CONTROL_KEY, disposeStatsReportingTabState);
  }catch(_err){
    // Shared control disposal is optional in isolated component harnesses.
  }

  if(global.document){
    if(global.document.readyState === 'loading'){
      global.document.addEventListener('DOMContentLoaded', autoInstallEnhancedPanels, { once: true });
    }else{
      autoInstallEnhancedPanels();
    }
  }

  stats.getCorrectionMeta = function(method){
    const methodKey = normalizeMethod(method);
    const cfg = METHOD_CONFIG[methodKey] || METHOD_CONFIG[DEFAULT_METHOD];
    const meta = {
      key: methodKey,
      label: cfg.label,
      shortLabel: cfg.shortLabel || cfg.label,
      description: cfg.description,
      aliases: cfg.aliases ? cfg.aliases.slice() : [],
      footnote: cfg.footnote
    };
    statsDebug('Debug: stats.getCorrectionMeta',{ method: methodKey, label: meta.label });
    return meta;
  };

  stats.getAdjustedPLabel = function(method){
    const meta = stats.getCorrectionMeta(method);
    if(meta.key === 'none'){
      return 'p-value';
    }
    return `${meta.shortLabel}-adjusted p`;
  };
})(typeof window !== 'undefined' ? window : globalThis);
