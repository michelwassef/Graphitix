'use strict';

// Node's rename and the browser writable-file API do not implement a
// compare-and-replace against nonparticipating writers. Fail closed even
// when an older renderer still requests this original-file operation.
async function commitPrismFileAtomic() {
  throw Object.assign(new Error('Original Prism updates are disabled. Export a Prism copy or save a .graph workspace.'),
    { code: 'PRISM_ATOMIC_REPLACE_UNAVAILABLE' });
}

module.exports = { commitPrismFileAtomic };
