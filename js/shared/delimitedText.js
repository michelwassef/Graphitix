/* Scalar delimited-text encoding. Data semantics belong to the caller. */
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  function scalarText(value){
    return value == null ? '' : String(value);
  }
  function finiteText(value){
    return typeof value === 'number' && !Number.isFinite(value) ? '' : scalarText(value);
  }
  function escapeCell(value, delimiter = ',', format = scalarText){
    const text = format(value);
    return text.includes('"') || text.includes(delimiter) || text.includes('\r') || text.includes('\n')
      ? '"' + text.replace(/"/g, '""') + '"' : text;
  }
  function serialize(rows, {delimiter = ',', recordEnding = '\r\n', format = scalarText} = {}){
    return rows.map(row => (Array.isArray(row) ? row : [row])
      .map(value => escapeCell(value, delimiter, format)).join(delimiter)).join(recordEnding);
  }
  const api = Shared.delimitedText = Object.freeze({ escapeCell, serialize, finiteText });
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
