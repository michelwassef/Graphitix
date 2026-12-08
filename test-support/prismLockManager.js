'use strict';

// Models the exclusive Web Locks operations used by Prism lifetime tracking.
// Shared by independent store instances to exercise cross-window ordering.
function createPrismLockManager() {
  const held = new Set();
  const waiting = new Map();
  return {
    request(name, options, callback) {
      if (typeof options === 'function') { callback = options; options = {}; }
      if (options.ifAvailable && held.has(name)) return Promise.resolve(callback(null));
      return new Promise((resolve, reject) => {
        const run = () => {
          held.add(name);
          const release = () => {
            held.delete(name);
            const next = waiting.get(name)?.shift();
            if (next) next();
          };
          Promise.resolve().then(() => callback({ name })).then(
            value => { release(); resolve(value); },
            error => { release(); reject(error); }
          );
        };
        if (!held.has(name)) run();
        else { if (!waiting.has(name)) waiting.set(name, []); waiting.get(name).push(run); }
      });
    }
  };
}

module.exports = { createPrismLockManager };
