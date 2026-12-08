'use strict';
function isFiniteNumber(value){
  return typeof value === 'number' && Number.isFinite(value);
}

function expectClose(actual, expected, label, {abs = 1e-8, rel = 1e-6} = {}){
  if(expected == null || (typeof expected === 'number' && !Number.isFinite(expected))){
    if(actual == null || (typeof actual === 'number' && !Number.isFinite(actual))) return;
    throw new Error(label + ': expected unavailable, received ' + actual);
  }
  if(!isFiniteNumber(actual) || !isFiniteNumber(expected)){
    throw new Error(label + ': expected finite numbers, received ' + actual + ', ' + expected);
  }
  if(!isFiniteNumber(abs) || !isFiniteNumber(rel) || abs < 0 || rel < 0){
    throw new Error(label + ': invalid numerical tolerance');
  }
  const difference = Math.abs(actual - expected);
  const limit = Math.max(abs, rel * Math.abs(expected));
  if(difference > limit){
    throw new Error(label + ': actual=' + actual + ', expected=' + expected + ', error=' + difference + ', tolerance=' + limit);
  }
}
module.exports = {expectClose, isFiniteNumber};
