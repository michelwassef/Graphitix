'use strict';

function canCloseWithoutSave(workspaceState) {
  return workspaceState?.ok === true && workspaceState.shouldWarn === false;
}

function canCloseAfterSave(result, workspaceState) {
  return (result?.status === 'saved' || result?.status === 'downloaded')
    && result.safeToClose !== false
    && canCloseWithoutSave(workspaceState);
}

module.exports = { canCloseAfterSave, canCloseWithoutSave };
