'use strict';

// Offline certification ONLY: Prism's stored results are reference observations
// for tests, never an input to an imported Graphitix session or computation.
function readPath(root, path){
    const tokens = String(path || '').replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
    return tokens.reduce((value, token) => value == null ? undefined : value[token], root);
  }

function compareNativeResultFields(nativeRoot, graphitixRoot, mappings){
    const rows = Array.isArray(mappings) ? mappings : [];
    if(!rows.length){
      return { status: 'unverified', fields: [], reason: 'result-mapping-not-defined' };
    }
    const fields = rows.map(mapping => {
      const nativeValue = readPath(nativeRoot, mapping?.nativePath);
      const graphitixValue = readPath(graphitixRoot, mapping?.graphitixPath);
      const kind = mapping?.kind || 'exact';
      if(nativeValue === undefined || graphitixValue === undefined){
        return { nativePath: mapping?.nativePath || '', graphitixPath: mapping?.graphitixPath || '', status: 'missing', nativeValue, graphitixValue };
      }
      if(kind === 'numeric'){
        const absoluteTolerance = Number(mapping?.absoluteTolerance);
        const relativeTolerance = Number(mapping?.relativeTolerance);
        if(!Number.isFinite(absoluteTolerance) && !Number.isFinite(relativeTolerance)){
          return { nativePath: mapping.nativePath, graphitixPath: mapping.graphitixPath, status: 'unverified', nativeValue, graphitixValue, reason: 'numeric-tolerance-not-defined' };
        }
        const left = Number(nativeValue);
        const right = Number(graphitixValue);
        if(!Number.isFinite(left) || !Number.isFinite(right)){
          return { nativePath: mapping.nativePath, graphitixPath: mapping.graphitixPath, status: 'mismatch', nativeValue, graphitixValue, reason: 'non-numeric-result' };
        }
        const delta = Math.abs(left - right);
        const scale = Math.max(Math.abs(left), Math.abs(right));
        const absolutePass = Number.isFinite(absoluteTolerance) && delta <= absoluteTolerance;
        const relativePass = Number.isFinite(relativeTolerance) && delta <= relativeTolerance * scale;
        return { nativePath: mapping.nativePath, graphitixPath: mapping.graphitixPath, status: absolutePass || relativePass ? 'matched' : 'mismatch', nativeValue, graphitixValue, delta };
      }
      const matched = JSON.stringify(nativeValue) === JSON.stringify(graphitixValue);
      return { nativePath: mapping.nativePath, graphitixPath: mapping.graphitixPath, status: matched ? 'matched' : 'mismatch', nativeValue, graphitixValue };
    });
    const status = fields.some(field => field.status === 'mismatch')
      ? 'mismatch'
      : (fields.every(field => field.status === 'matched') ? 'numerically-matched' : 'unverified');
    return { status, fields };
  }


module.exports = Object.freeze({ compareNativeResultFields });
