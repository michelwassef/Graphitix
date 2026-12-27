// Unified data processing pipeline with lazy evaluation
(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const DataPipeline = Shared.DataPipeline = Shared.DataPipeline || {};

  function logDebug(message, payload){
    if(typeof Shared.debug === 'function'){
      Shared.debug(message, payload);
    }
  }

  const objectIds = typeof WeakMap === 'function' ? new WeakMap() : null;
  let objectIdCounter = 0;

  function getObjectId(obj){
    if(!objectIds || !obj || (typeof obj !== 'object' && typeof obj !== 'function')){
      objectIdCounter += 1;
      return objectIdCounter;
    }
    if(objectIds.has(obj)){
      return objectIds.get(obj);
    }
    objectIdCounter += 1;
    objectIds.set(obj, objectIdCounter);
    return objectIdCounter;
  }

  function signatureFor(value){
    if(value === null) return 'null';
    if(typeof value === 'undefined') return 'undefined';

    const type = typeof value;
    if(type === 'string'){
      const len = value.length;
      if(len <= 64){
        return `string:${len}:${value}`;
      }
      return `string:${len}:${value.slice(0, 32)}:${value.slice(-16)}`;
    }
    if(type === 'number' || type === 'boolean'){
      return `${type}:${value}`;
    }
    if(type === 'symbol'){
      return `symbol:${value.toString()}`;
    }
    if(type === 'function'){
      return `function:${value.name || 'anonymous'}`;
    }

    if(type === 'object'){
      if(typeof value.signature !== 'undefined'){
        return `signature:${value.signature}`;
      }
      if(typeof value.getSignature === 'function'){
        try{
          return `signature:${value.getSignature()}`;
        }catch(err){
          console.warn('DataPipeline signature provider failed', err);
        }
      }

      if(Array.isArray(value)){
        return `array:${getObjectId(value)}:${value.length}`;
      }
      if(value instanceof Map){
        return `map:${getObjectId(value)}:${value.size}`;
      }
      if(value instanceof Set){
        return `set:${getObjectId(value)}:${value.size}`;
      }
      if(value instanceof Date){
        return `date:${value.getTime()}`;
      }
      if(ArrayBuffer.isView && ArrayBuffer.isView(value)){
        return `typed:${value.constructor?.name || 'typed'}:${value.byteLength}`;
      }
      return `object:${getObjectId(value)}`;
    }

    return `unknown:${String(value)}`;
  }

  DataPipeline.signatureFor = signatureFor;

  function now(){
    if(global.performance && typeof global.performance.now === 'function'){
      return global.performance.now();
    }
    return Date.now();
  }

  const pipelineDefaults = {
    cache: true,
    label: 'pipeline',
    treatStringsAsIterable: false
  };

  function normalizeIterable(data, options){
    if(data === null || typeof data === 'undefined'){
      return [];
    }
    if(Array.isArray(data)){
      return data;
    }
    if(typeof data === 'string'){
      return options.treatStringsAsIterable ? data : [data];
    }
    if(data && typeof data[Symbol.iterator] === 'function'){
      return data;
    }
    if(typeof data === 'object'){
      return Object.values(data);
    }
    return [data];
  }

  function createIterable(iteratorFactory){
    return {
      [Symbol.iterator]: iteratorFactory
    };
  }

  function applyStep(iterable, step){
    switch(step.type){
      case 'map':
        return createIterable(function*(){
          let index = 0;
          for(const item of iterable){
            yield step.fn(item, index, step.meta);
            index += 1;
          }
        });
      case 'filter':
        return createIterable(function*(){
          let index = 0;
          for(const item of iterable){
            if(step.fn(item, index, step.meta)){
              yield item;
            }
            index += 1;
          }
        });
      case 'flatMap':
        return createIterable(function*(){
          let index = 0;
          for(const item of iterable){
            const mapped = step.fn(item, index, step.meta);
            if(mapped === null || typeof mapped === 'undefined'){
              index += 1;
              continue;
            }
            if(typeof mapped === 'string'){
              yield mapped;
            }else if(mapped && typeof mapped[Symbol.iterator] === 'function'){
              for(const inner of mapped){
                yield inner;
              }
            }else{
              yield mapped;
            }
            index += 1;
          }
        });
      case 'tap':
        return createIterable(function*(){
          let index = 0;
          for(const item of iterable){
            step.fn(item, index, step.meta);
            yield item;
            index += 1;
          }
        });
      case 'take':
        return createIterable(function*(){
          let taken = 0;
          const limit = Math.max(0, step.count);
          for(const item of iterable){
            if(taken >= limit){
              break;
            }
            yield item;
            taken += 1;
          }
        });
      case 'skip':
        return createIterable(function*(){
          let skipped = 0;
          const limit = Math.max(0, step.count);
          for(const item of iterable){
            if(skipped < limit){
              skipped += 1;
              continue;
            }
            yield item;
          }
        });
      case 'slice':
        return createIterable(function*(){
          let index = 0;
          const start = Math.max(0, step.start || 0);
          const end = typeof step.end === 'number' ? step.end : Infinity;
          for(const item of iterable){
            if(index >= end){
              break;
            }
            if(index >= start){
              yield item;
            }
            index += 1;
          }
        });
      case 'unique':
        return createIterable(function*(){
          const seen = new Set();
          let index = 0;
          for(const item of iterable){
            const key = step.key ? step.key(item, index, step.meta) : item;
            if(!seen.has(key)){
              seen.add(key);
              yield item;
            }
            index += 1;
          }
        });
      case 'compact':
        return createIterable(function*(){
          const includeNull = step.includeNull === true;
          for(const item of iterable){
            if(typeof item !== 'undefined' && (includeNull || item !== null)){
              yield item;
            }
          }
        });
      case 'pipe':
        return step.transform(iterable, step.meta) || iterable;
      default:
        return iterable;
    }
  }

  function applySteps(iterable, steps){
    let current = iterable;
    for(let i = 0; i < steps.length; i += 1){
      current = applyStep(current, steps[i]);
    }
    return current;
  }

  function resolveSource(source, options){
    let data = source;
    let signature = null;
    let metadata = null;

    if(typeof source === 'function'){
      const result = source();
      if(result && typeof result === 'object' && Object.prototype.hasOwnProperty.call(result, 'data')){
        data = result.data;
        signature = result.signature;
        metadata = result.meta || null;
      }else{
        data = result;
      }
    }else if(source && typeof source === 'object'){
      if(typeof source.getData === 'function'){
        data = source.getData();
        if(typeof source.getSignature === 'function'){
          signature = source.getSignature(data);
        }else if(typeof source.signature !== 'undefined'){
          signature = source.signature;
        }
      }else if(Object.prototype.hasOwnProperty.call(source, 'data')){
        data = source.data;
        signature = source.signature;
      }
    }

    if(typeof options.signature === 'function'){
      signature = options.signature(data, source, signature);
    }

    if(signature === null || typeof signature === 'undefined'){
      signature = signatureFor(data);
    }

    return { data, signature, meta: metadata };
  }

  let pipelineCounter = 0;

  DataPipeline.create = function create(source, options = {}){
    const config = Object.assign({}, pipelineDefaults, options);
    pipelineCounter += 1;
    const pipelineId = pipelineCounter;
    const label = config.label || `pipeline-${pipelineId}`;
    const steps = [];
    const cache = {
      signature: null,
      results: new Map()
    };

    function invalidate(reason){
      cache.signature = null;
      cache.results.clear();
      if(reason){
        logDebug('Debug: DataPipeline cache invalidated', { label, reason });
      }
    }

    function addStep(type, fn, meta, extra){
      const step = Object.assign({ type, fn, meta }, extra || {});
      steps.push(step);
      logDebug('Debug: DataPipeline step added', { label, type, stepCount: steps.length });
      return api;
    }

    function evaluate(terminal, cacheKey){
      const startedAt = now();
      const resolved = resolveSource(source, config);
      const signature = resolved.signature;
      const cacheEnabled = config.cache !== false;

      if(cacheEnabled){
        if(cache.signature !== signature){
          cache.signature = signature;
          cache.results.clear();
          logDebug('Debug: DataPipeline cache cleared', { label, signature });
        }
        if(cacheKey && cache.results.has(cacheKey)){
          logDebug('Debug: DataPipeline cache hit', { label, cacheKey, signature });
          return cache.results.get(cacheKey);
        }
      }

      const iterable = applySteps(normalizeIterable(resolved.data, config), steps);
      const result = terminal(iterable, resolved, signature);

      if(cacheEnabled && cacheKey){
        cache.results.set(cacheKey, result);
      }

      const endedAt = now();
      logDebug('Debug: DataPipeline evaluated', {
        label,
        cacheKey,
        signature,
        steps: steps.length,
        duration: endedAt - startedAt
      });
      return result;
    }

    const api = {
      map(fn, meta){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.map requires a function', { label });
          return api;
        }
        return addStep('map', fn, meta);
      },
      filter(fn, meta){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.filter requires a function', { label });
          return api;
        }
        return addStep('filter', fn, meta);
      },
      flatMap(fn, meta){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.flatMap requires a function', { label });
          return api;
        }
        return addStep('flatMap', fn, meta);
      },
      tap(fn, meta){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.tap requires a function', { label });
          return api;
        }
        return addStep('tap', fn, meta);
      },
      take(count, meta){
        return addStep('take', function noop(){}, meta, { count: Number(count) || 0 });
      },
      skip(count, meta){
        return addStep('skip', function noop(){}, meta, { count: Number(count) || 0 });
      },
      slice(start, end, meta){
        return addStep('slice', function noop(){}, meta, { start, end });
      },
      unique(key, meta){
        return addStep('unique', function noop(){}, meta, { key });
      },
      compact(options, meta){
        const opts = typeof options === 'object' && options ? options : {};
        return addStep('compact', function noop(){}, meta, { includeNull: opts.includeNull === true });
      },
      pipe(transform, meta){
        if(typeof transform !== 'function'){
          console.warn('DataPipeline.pipe requires a function', { label });
          return api;
        }
        steps.push({
          type: 'pipe',
          transform,
          meta
        });
        logDebug('Debug: DataPipeline step added', { label, type: 'pipe', stepCount: steps.length });
        return api;
      },
      toArray(){
        return evaluate(function(iterable){
          return Array.from(iterable);
        }, 'array');
      },
      toSet(){
        return evaluate(function(iterable){
          return new Set(iterable);
        }, 'set');
      },
      forEach(fn){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.forEach requires a function', { label });
          return undefined;
        }
        return evaluate(function(iterable){
          let index = 0;
          for(const item of iterable){
            fn(item, index);
            index += 1;
          }
        }, null);
      },
      reduce(fn, initial){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.reduce requires a function', { label });
          return undefined;
        }
        const hasInitial = arguments.length > 1;
        return evaluate(function(iterable){
          let index = 0;
          let acc = initial;
          let hasAcc = hasInitial;
          for(const item of iterable){
            if(!hasAcc){
              acc = item;
              hasAcc = true;
            }else{
              acc = fn(acc, item, index);
            }
            index += 1;
          }
          return acc;
        }, null);
      },
      count(){
        return evaluate(function(iterable){
          let count = 0;
          const iterator = iterable[Symbol.iterator]();
          for(let entry = iterator.next(); !entry.done; entry = iterator.next()){
            count += 1;
          }
          return count;
        }, 'count');
      },
      first(){
        return evaluate(function(iterable){
          const iterator = iterable[Symbol.iterator]();
          const entry = iterator.next();
          if(!entry.done && typeof iterator.return === 'function'){
            iterator.return();
          }
          return entry.done ? undefined : entry.value;
        }, 'first');
      },
      last(){
        return evaluate(function(iterable){
          let lastValue = undefined;
          let hasValue = false;
          for(const item of iterable){
            lastValue = item;
            hasValue = true;
          }
          return hasValue ? lastValue : undefined;
        }, 'last');
      },
      some(fn){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.some requires a function', { label });
          return false;
        }
        return evaluate(function(iterable){
          let index = 0;
          for(const item of iterable){
            if(fn(item, index)){
              return true;
            }
            index += 1;
          }
          return false;
        }, null);
      },
      every(fn){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.every requires a function', { label });
          return false;
        }
        return evaluate(function(iterable){
          let index = 0;
          for(const item of iterable){
            if(!fn(item, index)){
              return false;
            }
            index += 1;
          }
          return true;
        }, null);
      },
      find(fn){
        if(typeof fn !== 'function'){
          console.warn('DataPipeline.find requires a function', { label });
          return undefined;
        }
        return evaluate(function(iterable){
          let index = 0;
          for(const item of iterable){
            if(fn(item, index)){
              return item;
            }
            index += 1;
          }
          return undefined;
        }, null);
      },
      invalidate(reason){
        invalidate(reason || 'manual');
        return api;
      },
      setSource(nextSource, reason){
        source = nextSource;
        invalidate(reason || 'source-updated');
        return api;
      },
      clearSteps(){
        steps.length = 0;
        invalidate('steps-cleared');
        return api;
      },
      getSteps(){
        return steps.slice();
      },
      getLabel(){
        return label;
      },
      getSignature(){
        return cache.signature;
      },
      isPipeline(){
        return true;
      }
    };

    logDebug('Debug: DataPipeline created', { label, cacheEnabled: config.cache !== false });

    return api;
  };

  DataPipeline.from = DataPipeline.create;

  const durationUnits = Object.freeze({ milliseconds: 0.001, seconds: 1, minutes: 60, hours: 3600, days: 86400, weeks: 604800 });

  function normalizeDurationFormat(format){
    if(format?.type !== 'duration' || !Object.hasOwn(durationUnits, format.unit)) return null;
    return { type: 'duration', unit: format.unit,
      inputUnit: Object.hasOwn(durationUnits, format.inputUnit) ? format.inputUnit : format.unit,
      axisDisplay: ['clock', 'numeric'].includes(format.axisDisplay) ? format.axisDisplay : 'duration' };
  }

  function durationSeconds(value, inputUnit){
    if(value == null || String(value).trim() === '') return null;
    const text = String(value).trim();
    if(typeof value !== 'string' && typeof value !== 'number') return null;
    const match = /^([-−]?)(\d+):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/.exec(text);
    const seconds = match ? (match[1] ? -1 : 1) * (Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] || 0))
      : Number(text) * durationUnits[inputUnit];
    return Number.isFinite(seconds) ? seconds : null;
  }

  function durationLabel(seconds, display, includeSeconds = false){
    if(!Number.isFinite(seconds)) return null;
    const milliseconds = Math.round(Math.abs(seconds) * 1000);
    if(!Number.isSafeInteger(milliseconds)) return null;
    const hours = Math.floor(milliseconds / 3600000);
    const minutes = Math.floor(milliseconds / 60000) % 60;
    const remainder = milliseconds % 60000;
    const hour = display === 'clock' && hours > 24 ? hours % 24 : hours;
    const secondsText = `${remainder < 10000 ? '0' : ''}${remainder / 1000}`;
    return `${seconds < 0 ? '−' : ''}${hour}:${String(minutes).padStart(2, '0')}${includeSeconds || remainder ? `:${secondsText}` : ''}`;
  }

  function rebaseDurationAxis(previous, next, settings, { logarithmic = false } = {}){
    const inputUnit = previous?.inputUnit || next?.inputUnit;
    if(!inputUnit) return settings;
    const factor = durationUnits[previous?.unit || inputUnit] / durationUnits[next?.unit || inputUnit];
    if(factor === 1) return settings;
    const scale = value => value == null || value === '' ? value : Number(value) * factor;
    const hintBase = settings.autoRangeHint?.logBase;
    const hintLogarithmic = hintBase === 0 ? false : hintBase === 2 || hintBase === 10 ? true : logarithmic;
    return {
      ...settings,
      manualMin: scale(settings.manualMin),
      manualMax: scale(settings.manualMax),
      tickStart: scale(settings.tickStart),
      tickInterval: logarithmic ? settings.tickInterval : scale(settings.tickInterval),
      autoRangeHint: settings.autoRangeHint && {
        ...settings.autoRangeHint,
        min: scale(settings.autoRangeHint.min),
        max: scale(settings.autoRangeHint.max),
        tickStart: scale(settings.autoRangeHint.tickStart),
        tickInterval: hintLogarithmic ? settings.autoRangeHint.tickInterval : scale(settings.autoRangeHint.tickInterval)
      },
      additionalTicks: settings.additionalTicks?.map(entry => ({
        ...entry, value: scale(entry.value), ...(entry.shadeEnd != null ? { shadeEnd: scale(entry.shadeEnd) } : {})
      })),
      brokenAxis: settings.brokenAxis && {
        ...settings.brokenAxis,
        segments: settings.brokenAxis.segments?.map(segment => ({
          ...segment, start: scale(segment.start), end: scale(segment.end)
        }))
      }
    };
  }

  Shared.columnFormats = Object.freeze({
    durationUnits,
    normalizeDurationFormat,
    rebaseDurationAxis,
    matchesOwnerCoordinateBasis(ownerFormat, snapshotFormat){
      // Before payload hydration, the runtime snapshot may supply the basis.
      if(ownerFormat === undefined) return true;
      return ownerFormat?.type === snapshotFormat?.type
        && ownerFormat?.unit === snapshotFormat?.unit
        && ownerFormat?.inputUnit === snapshotFormat?.inputUnit;
    },
    fromPrism(descriptor){
      if(descriptor?.kind !== 'elapsed-time') return null;
      const unit = ({ 'numeric-hours': 'hours', 'numeric-days': 'days' })[descriptor.viewStorage];
      if(!unit) return null;
      return normalizeDurationFormat({ type: 'duration', unit, inputUnit: unit,
        axisDisplay: descriptor.axisDisplay === 'numeric' ? 'numeric' : 'clock' });
    },
    project(value, format){
      const seconds = durationSeconds(value, format.inputUnit);
      const projected = seconds == null ? NaN : seconds / durationUnits[format.unit];
      return Number.isFinite(projected) ? projected : null;
    },
    display(value, format){
      if(value == null || typeof value === 'string' && (value.includes(':') || !value.trim())) return value;
      return durationLabel(durationSeconds(value, format.inputUnit), 'duration', true) ?? value;
    },
    formatTick(value, format){
      return format && format.axisDisplay !== 'numeric' && Number.isFinite(value)
        ? durationLabel(value * durationUnits[format.unit], format.axisDisplay) : null;
    }
  });
})(window);
