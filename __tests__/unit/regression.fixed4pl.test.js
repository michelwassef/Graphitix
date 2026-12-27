'use strict';
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
const regression=global.Shared.regressionTools;

// Independent SciPy least_squares oracle (analytic physical Jacobian,
// residual variance divided by n minus number of free parameters).
const raw = [{"x":-3.0,"y":2.1221280138418637},{"x":-3.0,"y":1.9221280138418635},{"x":-2.5,"y":2.1275453637275947},{"x":-2.5,"y":1.9275453637275946},{"x":-2.5,"y":2.0475453637275947},{"x":-2.0,"y":2.1467077733224276},{"x":-2.0,"y":1.9467077733224274},{"x":-2.0,"y":2.0667077733224275},{"x":-2.0,"y":1.8767077733224276},{"x":-1.5,"y":2.2139634208452397},{"x":-1.5,"y":2.0139634208452395},{"x":-1.5,"y":2.1339634208452396},{"x":-1.5,"y":1.9439634208452397},{"x":-1.5,"y":2.3139634208452398},{"x":-1.0,"y":2.4437066082589145},{"x":-1.0,"y":2.2437066082589143},{"x":-0.5,"y":3.1612004074055267},{"x":-0.5,"y":2.9612004074055265},{"x":-0.5,"y":3.0812004074055266},{"x":0.0,"y":4.894262662249042},{"x":0.0,"y":4.6942626622490415},{"x":0.0,"y":4.814262662249042},{"x":0.0,"y":4.624262662249041},{"x":0.5,"y":7.3457373377509585},{"x":0.5,"y":7.145737337750958},{"x":0.5,"y":7.265737337750958},{"x":0.5,"y":7.075737337750958},{"x":0.5,"y":7.445737337750958},{"x":1.0,"y":9.078799592594473},{"x":1.0,"y":8.878799592594474},{"x":1.5,"y":9.796293391741086},{"x":1.5,"y":9.596293391741087},{"x":1.5,"y":9.716293391741086},{"x":2.0,"y":10.026036579154757},{"x":2.0,"y":9.826036579154758},{"x":2.0,"y":9.946036579154757},{"x":2.0,"y":9.756036579154758},{"x":2.5,"y":10.09329222667757},{"x":2.5,"y":9.893292226677572},{"x":2.5,"y":10.01329222667757},{"x":2.5,"y":9.823292226677571},{"x":2.5,"y":10.193292226677572},{"x":3.0,"y":10.112454636272405},{"x":3.0,"y":9.912454636272406}];
const moments = [{"x":-3.0,"moments":{"n":2,"mean":2.0221280138418636,"M2":0.020000000000000035}},{"x":-2.5,"moments":{"n":3,"mean":2.0342120303942615,"M2":0.0202666666666667}},{"x":-2.0,"moments":{"n":4,"mean":2.0092077733224274,"M2":0.04367500000000002}},{"x":-1.5,"moments":{"n":5,"mean":2.1239634208452394,"M2":0.08880000000000007}},{"x":-1.0,"moments":{"n":2,"mean":2.3437066082589144,"M2":0.020000000000000035}},{"x":-0.5,"moments":{"n":3,"mean":3.0678670740721934,"M2":0.0202666666666667}},{"x":0.0,"moments":{"n":4,"mean":4.7567626622490415,"M2":0.04367500000000013}},{"x":0.5,"moments":{"n":5,"mean":7.255737337750958,"M2":0.08880000000000007}},{"x":1.0,"moments":{"n":2,"mean":8.978799592594473,"M2":0.019999999999999858}},{"x":1.5,"moments":{"n":3,"mean":9.702960058407752,"M2":0.020266666666666513}},{"x":2.0,"moments":{"n":4,"mean":9.888536579154758,"M2":0.04367499999999979}},{"x":2.5,"moments":{"n":5,"mean":10.003292226677571,"M2":0.08880000000000024}},{"x":3.0,"moments":{"n":2,"mean":10.012454636272405,"M2":0.019999999999999858}}];
const cases = [
  {
    "unit": "individual",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 0
      }
    },
    "coefficients": [
      0.0,
      11.404037108228177,
      0.08048291413886599,
      0.40048048601352737
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.2731587316810545,
        0.07077080588923625,
        -0.015911273237997133
      ],
      [
        0.0,
        0.07077080588923622,
        0.022258996217313153,
        -0.004119023316764237
      ],
      [
        0.0,
        -0.015911273237997133,
        -0.004119023316764237,
        0.0014077927196222213
      ]
    ],
    "sse": 22.235713853548447,
    "df": 41,
    "n": 44
  },
  {
    "unit": "mean",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 0
      }
    },
    "coefficients": [
      0.0,
      11.318717994191951,
      0.05784494138524541,
      0.4100155271399979
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        1.1939472297594151,
        0.30831707806771746,
        -0.07286532205677163
      ],
      [
        0.0,
        0.3083170780677175,
        0.09978124614059528,
        -0.018840638581273213
      ],
      [
        0.0,
        -0.07286532205677165,
        -0.018840638581273217,
        0.007066044844553708
      ]
    ],
    "sse": 8.038244885405215,
    "df": 10,
    "n": 13
  },
  {
    "unit": "individual",
    "parameters": {
      "Top": {
        "fixed": true,
        "value": 12
      }
    },
    "coefficients": [
      1.211912792670226,
      12.0,
      0.5271674968151087,
      0.4607518440085751
    ],
    "covariance": [
      [
        0.0958081214705537,
        0.0,
        0.023625999017651788,
        0.008253230162293446
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.023625999017651788,
        0.0,
        0.008884035224424089,
        0.001993512293091462
      ],
      [
        0.008253230162293446,
        0.0,
        0.0019935122930914615,
        0.001341955343065484
      ]
    ],
    "sse": 17.966236996099887,
    "df": 41,
    "n": 44
  },
  {
    "unit": "mean",
    "parameters": {
      "Top": {
        "fixed": true,
        "value": 12
      }
    },
    "coefficients": [
      1.3752814401553597,
      12.0,
      0.5536427279655528,
      0.49360316738819376
    ],
    "covariance": [
      [
        0.3336566579045892,
        0.0,
        0.08004746336044614,
        0.0329169259989474
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.08004746336044614,
        0.0,
        0.03324640120978967,
        0.007781096632862121
      ],
      [
        0.03291692599894741,
        0.0,
        0.007781096632862123,
        0.0068963385211433855
      ]
    ],
    "sse": 5.967752819060281,
    "df": 10,
    "n": 13
  },
  {
    "unit": "individual",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 0
      },
      "Top": {
        "fixed": true,
        "value": 10
      }
    },
    "coefficients": [
      0.0,
      10.0,
      -0.2322447961641389,
      0.5051867168230609
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.005190931861318702,
        8.377516940815828e-05
      ],
      [
        0.0,
        0.0,
        8.377516940815828e-05,
        0.0014647483740372158
      ]
    ],
    "sse": 29.465482906115692,
    "df": 42,
    "n": 44
  },
  {
    "unit": "mean",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 0
      },
      "Top": {
        "fixed": true,
        "value": 10
      }
    },
    "coefficients": [
      0.0,
      10.0,
      -0.22250873306623203,
      0.519022976127275
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.023046379357914547,
        5.523169302474361e-05
      ],
      [
        0.0,
        0.0,
        5.523169302474361e-05,
        0.007127542957200945
      ]
    ],
    "sse": 10.072680584862374,
    "df": 11,
    "n": 13
  },
  {
    "unit": "individual",
    "parameters": {
      "LogIC50": {
        "fixed": true,
        "value": 0.25
      },
      "HillSlope": {
        "fixed": true,
        "value": 1.1
      }
    },
    "coefficients": [
      2.01352679337988,
      10.015686555988996,
      0.25,
      1.1
    ],
    "covariance": [
      [
        0.0006673677870082164,
        -0.00011008628917716033,
        0.0,
        0.0
      ],
      [
        -0.00011008628917716033,
        0.0007608156344500874,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ]
    ],
    "sse": 0.5556534708215853,
    "df": 42,
    "n": 44
  },
  {
    "unit": "mean",
    "parameters": {
      "LogIC50": {
        "fixed": true,
        "value": 0.25
      },
      "HillSlope": {
        "fixed": true,
        "value": 1.1
      }
    },
    "coefficients": [
      2.0147111272089773,
      10.015753638704549,
      0.25,
      1.1
    ],
    "covariance": [
      [
        6.490778542448074e-05,
        -9.829271010698099e-06,
        0.0,
        0.0
      ],
      [
        -9.829271010698097e-06,
        7.73567828590929e-05,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ]
    ],
    "sse": 0.004348948908929375,
    "df": 11,
    "n": 13
  },
  {
    "unit": "individual",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 2
      },
      "Top": {
        "fixed": true,
        "value": 10
      },
      "HillSlope": {
        "fixed": true,
        "value": 1.1
      }
    },
    "coefficients": [
      2.0,
      10.0,
      0.24653081942857982,
      1.1
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        5.9579323411941426e-05,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ]
    ],
    "sse": 0.5623511096391437,
    "df": 43,
    "n": 44
  },
  {
    "unit": "mean",
    "parameters": {
      "Bottom": {
        "fixed": true,
        "value": 2
      },
      "Top": {
        "fixed": true,
        "value": 10
      },
      "HillSlope": {
        "fixed": true,
        "value": 1.1
      }
    },
    "coefficients": [
      2.0,
      10.0,
      0.24619727215227521,
      1.1
    ],
    "covariance": [
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ],
      [
        0.0,
        0.0,
        1.0133757327733753e-05,
        0.0
      ],
      [
        0.0,
        0.0,
        0.0,
        0.0
      ]
    ],
    "sse": 0.0065690214308429945,
    "df": 12,
    "n": 13
  }
];
const near=(a,b,tol=3e-5)=>expect(Math.abs(a-b)).toBeLessThanOrEqual(tol*Math.max(1,Math.abs(b)));

function verifySerializableBasis(model,xScale='log10'){
  const [bottom,top,location,hill]=model.coefficients;
  const basis={kind:'dose-response-4pl',xScale,coefficients:model.coefficients};
  const saved=JSON.parse(JSON.stringify(regression.createSummary(model)));
  const archived=saved.predictionBasis;
  expect(archived).toEqual(basis);
  expect(saved.predictionGeometry).toEqual(model.predictionGeometry);
  expect(saved.predictionGeometry.support).toEqual(xScale==='log10'?{minX:-3,maxX:3}:{minX:10**-3,maxX:10**3});
  const targetX=xScale==='log10'?.137:10**.137;
  const targetY=bottom+(top-bottom)/(1+10**((location-.137)*hill));
  for(const candidate of [model,saved]){
    const forward=regression.evaluateXYPrediction(candidate,{direction:'forward',target:targetX});
    expect(forward.status).toBe('ok');
    near(forward.estimate,targetY,1e-12);
    const inverse=regression.evaluateXYPrediction(candidate,{direction:'inverse',target:targetY});
    expect(inverse.status).toBe('ok');
    near(inverse.estimate,targetX,1e-11);
    const calibrated=regression.evaluateXYPrediction(candidate,{direction:'inverse',target:targetY,interval:'prediction'});
    expect(calibrated).toMatchObject({status:'ok',intervalStatus:'available',
      intervalMethod:'local-jacobian-t-inversion'});
    near(calibrated.estimate,targetX,1e-11);
    expect(calibrated.confidenceSet.intervals.some(({lower,upper})=>
      (lower==='-infinity'||lower<=targetX)&&(upper==='+infinity'||upper>=targetX))).toBe(true);
  }
  expect(regression.createSummary(model,{runtime:true}).predictionBasis).toEqual(basis);
  // Off-grid values deliberately avoid fitted observations and curve samples.
  for(const logX of [-2.37,-.43,.137,1.82,3.3]){
    const x=xScale==='log10'?logX:10**logX;
    const expected=bottom+(top-bottom)/(1+10**((location-logX)*hill));
    near(regression.predictFromBasis(archived,x),expected,1e-12);
    expect(regression.predictFromBasis(archived,x)).toBe(model.predict(x));
  }
  if(xScale==='raw-concentration'){
    expect(regression.predictFromBasis(archived,0)).toBe(hill>0?bottom:top);
    expect(regression.predictFromBasis(archived,-1)).toBeNaN();
  }
}

for(const oracle of cases){
  test('fixed 4PL '+oracle.unit+' '+Object.keys(oracle.parameters).join('/'),()=>{
    const options={mode:'doseResponse4pl',fitSpec:{parameters:oracle.parameters}};
    const sample=oracle.unit==='individual'?raw:moments.map(p=>({x:p.x,y:p.moments.mean}));
    const model=regression.fitRegression(sample,options);
    expect(model).not.toBeNull();
    expect(model.metrics.sampleSize).toBe(oracle.n);
    expect(model.metrics.degreesOfFreedom).toBe(oracle.df);
    expect(model.metrics.parameterCount).toBe(oracle.n-oracle.df);
    near(model.metrics.sse,oracle.sse);
    model.coefficients.forEach((v,i)=>near(v,oracle.coefficients[i]));
    verifySerializableBasis(model);
    model.coefficientCovariance.forEach((row,i)=>row.forEach((v,j)=>near(v,oracle.covariance[i][j])));
    for(const [name,rule] of Object.entries(oracle.parameters)){
      const stat=model.coefficientStats.find(row=>row.term===name);
      expect(stat.fixed).toBe(true);
      expect(stat.estimate).toBe(rule.value);
      expect(stat.standardError).toBeNaN();
      expect(stat.ciLow).toBeNaN();
      expect(stat.pValue).toBeNaN();
    }
    {
      const typed=regression.fitSummaryRegression(moments,{...options,fitSpec:{...options.fitSpec,observationUnit:oracle.unit}});
      expect(typed.ok).toBe(true);
      expect(typed.metrics.degreesOfFreedom).toBe(oracle.df);
      typed.coefficients.forEach((v,i)=>near(v,oracle.coefficients[i]));
      typed.coefficientCovariance.forEach((row,i)=>row.forEach((v,j)=>near(v,oracle.covariance[i][j])));
      near(typed.metrics.sse,oracle.sse);
      verifySerializableBasis(typed);
    }
  });
}

test('4PL basis retains physical raw concentration and the exact zero-dose limit',()=>{
  const options={mode:'doseResponse4pl',fitSpec:{xScale:'raw-concentration',
    parameters:{Bottom:{fixed:true,value:2},Top:{fixed:true,value:10}}}};
  const rawDose=raw.map(p=>({...p,x:10**p.x}));
  const typedDose=moments.map(p=>({...p,x:10**p.x}));
  for(const fit of [regression.fitRegression(rawDose,options),
    regression.fitSummaryRegression(typedDose,options)]){
    expect(fit?.ok!==false&&!!fit).toBe(true);
    verifySerializableBasis(fit,'raw-concentration');
  }
  for(const xScale of ['log10','raw-concentration']){
    const basis={kind:'dose-response-4pl',xScale,coefficients:[2,10,.25,-1.1]};
    if(xScale==='raw-concentration') expect(regression.predictFromBasis(basis,0)).toBe(10);
    const x=xScale==='log10'?.25:10**.25;
    near(regression.predictFromBasis(basis,x),6,1e-12);
  }
  expect(regression.predictFromBasis({kind:'dose-response-4pl',xScale:'log10',
    coefficients:[null,10,0,1]},0)).toBeNaN();
});
function exactDoseModel(mode,coefficients,xScale='log10',support={minX:-4,maxX:4}){
  return {mode,fitMethod:'ols',coefficients,
    predictionBasis:{kind:mode==='doseResponse4pl'?'dose-response-4pl':'dose-response-5pl',xScale,coefficients},
    predictionGeometry:{kind:'dose-response',version:1,support,alpha:.05},
    metrics:{converged:true},diagnostics:{parameterIdentification:'locally-identified'}};
}
test('exact nonlinear inverse distinguishes physical endpoints, asymptotes, response range and extrapolation',()=>{
  const evaluate=(fit,target,extra={})=>regression.evaluateXYPrediction(fit,{direction:'inverse',target,...extra});
  for(const hill of [1.1,-1.1]){
    const log=exactDoseModel('doseResponse4pl',[2,10,.25,hill]);
    const raw=exactDoseModel('doseResponse4pl',[2,10,.25,hill],'raw-concentration',{minX:0,maxX:10});
    near(evaluate(log,6).estimate,.25,1e-12);
    near(evaluate(raw,6).estimate,10**.25,1e-12);
    expect(evaluate(raw,hill>0?2:10)).toMatchObject({status:'ok',estimate:0,extrapolated:false});
    expect(evaluate(raw,hill>0?10:2).reason).toBe('asymptote-no-finite-inverse');
    for(const target of [2,10]) expect(evaluate(log,target).reason).toBe('asymptote-no-finite-inverse');
    for(const target of [1,11]) expect(evaluate(log,target).reason).toBe('outside-response-range');
    expect(regression.evaluateXYPrediction(raw,{direction:'forward',target:-1}).reason).toBe('outside-model-domain');
    const narrow={...log,predictionGeometry:{...log.predictionGeometry,support:{minX:1,maxX:4}}};
    expect(evaluate(narrow,6).reason).toBe('outside-fit-support');
    expect(evaluate(narrow,6,{allowExtrapolation:true})).toMatchObject({status:'ok',estimate:.25,extrapolated:true});
  }
  const constant=exactDoseModel('doseResponse4pl',[2,10,.25,0]);
  expect(evaluate(constant,6).reason).toBe('no-unique-inverse');
  expect(evaluate(constant,5).reason).toBe('outside-response-range');
  const overflow=exactDoseModel('doseResponse4pl',[2,10,400,1],'raw-concentration',{minX:0,maxX:10});
  expect(evaluate(overflow,6,{allowExtrapolation:true}).reason).toBe('unrepresentable-estimate');
  const underflow=exactDoseModel('doseResponse4pl',[2,10,-400,1],'raw-concentration',{minX:0,maxX:10});
  expect(evaluate(underflow,6,{allowExtrapolation:true}).reason).toBe('unrepresentable-estimate');
});
test('5PL inversion preserves location, asymmetry and extreme representable log coordinates',()=>{
  const inverse=(fit,target,extra={})=>regression.evaluateXYPrediction(fit,{direction:'inverse',target,...extra});
  for(const hill of [1.1,-1.1]) for(const asymmetry of [.05,1,2,12]){
    const fit=exactDoseModel('doseResponse5pl',[2,10,.25,hill,asymmetry]);
    const target=6;
    const expected=.25-Math.log10(Math.expm1(Math.LN2/asymmetry))/hill;
    const solved=inverse(fit,target,{allowExtrapolation:true});
    expect(solved.status).toBe('ok');
    near(solved.estimate,expected,1e-11);
    near(regression.evaluateXYPrediction(fit,{direction:'forward',target:solved.estimate,allowExtrapolation:true}).estimate,target,1e-11);
    if(asymmetry===2) near(inverse(fit,4).estimate,.25,1e-12);
  }
  const extreme=exactDoseModel('doseResponse5pl',[0,1,0,1e300,1e-300]);
  const solved=inverse(extreme,.5);
  expect(solved.status).toBe('ok');
  near(solved.estimate,-Math.LN2/Math.LN10,1e-12);
  near(regression.evaluateXYPrediction(extreme,{direction:'forward',target:solved.estimate}).estimate,.5,1e-12);
  const fit=exactDoseModel('doseResponse5pl',[2,10,.25,1.1,2]);
  expect(inverse({...fit,predictionGeometry:null},6).reason).toBe('unsupported-or-unverified-fit');
  expect(inverse({...fit,metrics:{converged:false}},6).reason).toBe('unsupported-or-unverified-fit');
  expect(inverse({...fit,coefficients:[2,10,.25,1.1,3]},6).reason).toBe('unsupported-or-unverified-fit');
  expect(inverse({...fit,diagnostics:{parameterIdentification:'ill-conditioned'}},6))
    .toMatchObject({status:'ok',estimateStatus:'representative',estimateReason:'ill-conditioned'});
  expect(inverse(fit,6,{interval:'mean'})).toMatchObject({status:'ok',intervalStatus:'unavailable',
    intervalReason:'inference-unavailable',confidenceSet:null});
  expect(inverse(fit,6,{interval:'prediction',newObservationCount:null}).intervalReason).toBe('unknown-observation-count');
  expect(inverse(fit,6,{interval:'prediction',newObservationCount:0}).reason).toBe('invalid-observation-count');
});
test('rejects unsupported, contradictory and fully fixed 4PL specifications',()=>{
  for(const parameters of [
    {Unknown:{fixed:true,value:0}},
    {Bottom:{fixed:true}},
    {Bottom:{fixed:true,value:1,lower:0}},
    {Bottom:{fixed:true,value:1},bottom:{fixed:true,value:2}},
    {Bottom:{fixed:true,value:3},Top:{fixed:true,value:2}},
    Object.fromEntries(['Bottom','Top','LogIC50','HillSlope'].map((key,i)=>[key,{fixed:true,value:i}]))
  ]){
    const fitSpec={parameters};
    expect(regression.validateFitSpec('doseResponse4pl',fitSpec).ok).toBe(false);
    expect(regression.fitRegression(raw,{mode:'doseResponse4pl',fitSpec})).toBeNull();
    expect(regression.fitSummaryRegression(moments,{mode:'doseResponse4pl',fitSpec}).ok).toBe(false);
  }
});
test('profile refits preserve the other fixed coordinates',()=>{
  const fitSpec={parameters:{Bottom:{fixed:true,value:2},Top:{fixed:true,value:10},HillSlope:{fixed:true,value:1.1}},parameterConfidenceMethod:'profile-likelihood'};
  const fit=regression.fitRegression(raw,{mode:'doseResponse4pl',fitSpec});
  expect(fit.profileLikelihood.status).toBe('complete');
  expect(fit.profileLikelihood.parameters.map(p=>p.lowerStatus)).toEqual(['fixed','fixed','ok','fixed']);
  const c=fit.profileLikelihood.parameters[2];
  expect(c.lower).toBeLessThan(c.estimate);
  expect(c.upper).toBeGreaterThan(c.estimate);
});
