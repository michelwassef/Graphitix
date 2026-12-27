'use strict';

// Test adapter for session-level tests without a mounted AG Grid. It
// implements only the editor receipt, leaving all source and owner planning
// to production. Mounted tests separately exercise the real editor/DataViews.
function attachLinkedSourceEditor(grid) {
  grid.prepareLinkedSourcePublication = function(payload) {
    const previous = this.getSourceData();
    return {
      payload,
      isCurrent: () => this.getSourceData() === previous,
      publish: () => {
        this.loadData(payload.data.map(row=>row.slice()));
        this.applyExclusions?.(payload.exclusions);
      }
    };
  };
  return grid;
}

module.exports = { attachLinkedSourceEditor };
