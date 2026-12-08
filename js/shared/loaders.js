(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(typeof Shared.debug !== 'function' && typeof require === 'function'){
    require('./debug.js');
  }

  const loaderState = {};

  function debugLog(name, phase, detail) {
    Shared.debug(`Debug: loaders.${name}.${phase}`, detail || {}); // Debug: loader lifecycle trace
  }

  function createScriptLoader({ name, url, globalKey, moduleName, timeoutMs }) {
    const state = loaderState[name] = loaderState[name] || { promise: null };
    return function lazyLoader() {
      const existing = globalKey ? global[globalKey] : undefined;
      if (existing) {
        debugLog(name, 'cacheHit', { hasGlobal: true });
        return Promise.resolve(existing);
      }
      if (state.promise) {
        debugLog(name, 'pending', { url });
        return state.promise;
      }
      if (moduleName && typeof require === 'function') {
        try {
          const loaded = require(moduleName);
          if (loaded) {
            global[globalKey] = loaded;
            return Promise.resolve(loaded);
          }
        } catch (error) {
          debugLog(name, 'requireError', { message: error.message });
        }
      }
      if (!global.document || !global.document.createElement) {
        debugLog(name, 'noDocument', { hasDocument: !!global.document });
        return Promise.reject(new Error(`${name} loader requires a browser-like document`));
      }
      state.promise = new Promise((resolve, reject) => {
        const script = global.document.createElement('script');
        script.src = url;
        script.async = true;
        if (script.dataset) {
          script.dataset.loader = name;
        } else {
          script.setAttribute('data-loader', name);
        }
        const finish = () => {
          if (timer != null) global.clearTimeout(timer);
          script.onload = script.onerror = null;
        };
        const timer = timeoutMs ? global.setTimeout(() => {
          finish();
          script.remove();
          state.promise = null;
          reject(new Error(`Timed out loading ${name} script`));
        }, timeoutMs) : null;
        script.onload = () => {
          finish();
          const loaded = globalKey ? global[globalKey] : undefined;
          if (!loaded) {
            state.promise = null;
            debugLog(name, 'missingGlobal', { globalKey });
            reject(new Error(`${name} loaded but global ${globalKey} missing`));
            return;
          }
          debugLog(name, 'loaded', { url });
          resolve(loaded);
        };
        script.onerror = (err) => {
          finish();
          state.promise = null;
          const message = err?.message || 'unknown error';
          debugLog(name, 'error', { message, url });
          reject(new Error(`Failed to load ${name} script`));
        };
        debugLog(name, 'append', { url });
        global.document.head.appendChild(script);
      });
      return state.promise;
    };
  }

  Shared.lazySvd = Shared.lazySvd || createScriptLoader({
    name: 'svd',
    url: 'libs/svd-js.min.js',
    globalKey: 'SVDJS'
  });

  Shared.lazyXlsx = Shared.lazyXlsx || createScriptLoader({
    name: 'xlsx',
    url: 'libs/xlsx.full.min.js',
    globalKey: 'XLSX'
  });

  Shared.lazyZip = Shared.lazyZip || createScriptLoader({
    name: 'zip',
    url: 'libs/jszip.min.js',
    globalKey: 'JSZip'
  });

  Shared.lazyPako = Shared.lazyPako || createScriptLoader({
    name: 'pako',
    url: 'libs/pako.min.js',
    globalKey: 'pako',
    moduleName: 'pako',
    timeoutMs: 5000
  });
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
