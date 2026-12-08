const { canCloseAfterSave, canCloseWithoutSave } = require('../../desktop/saveCompletion.cjs');

describe('Desktop Save and Exit coverage', () => {
  test('initial close requires a successful clean-workspace check', () => {
    expect(canCloseWithoutSave({ ok: true, shouldWarn: false })).toBe(true);
    expect(canCloseWithoutSave({ ok: false, shouldWarn: false })).toBe(false);
    expect(canCloseWithoutSave({ ok: true, shouldWarn: true })).toBe(false);
    expect(canCloseWithoutSave(null)).toBe(false);
  });
  test.each(['saved', 'downloaded'])('closes after %s only when the workspace has no remaining edits', status => {
    expect(canCloseAfterSave({ status }, { ok: true, shouldWarn: false })).toBe(true);
    expect(canCloseAfterSave({ status }, { ok: true, shouldWarn: true })).toBe(false);
  });

  test('does not close when a Prism write was verified but its owner could not be reconciled', () => {
    expect(canCloseAfterSave({ status: 'saved', safeToClose: false }, { ok: true, shouldWarn: false })).toBe(false);
  });

  test('a failed workspace check or cancelled save does not authorize exit', () => {
    expect(canCloseAfterSave({ status: 'saved' }, { ok: false, shouldWarn: false })).toBe(false);
    expect(canCloseAfterSave({ status: 'cancelled' }, { ok: true, shouldWarn: false })).toBe(false);
  });
});
