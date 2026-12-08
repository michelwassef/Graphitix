// Tests for js/shared/notes.js — mountFoldable()

describe('Shared.notes.mountFoldable', () => {
  function loadNotes() {
    jest.resetModules();
    delete window.Shared;
    require('../../js/shared/notes.js');
    return window.Shared.notes;
  }

  let notes;
  let container;

  beforeEach(() => {
    notes = loadNotes();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    delete window.Main;
  });

  test('plain-text example notes enter the rich editor without interpreting markup', () => {
    const original = 'Colby & Bair\n\nX < Y > Z\n<b>literal</b>';
    const canonical = notes.fromPlainText(original);
    const control = notes.mountFoldable({container,value:canonical});
    expect(control.getValue()).toBe(canonical);
    expect(container.querySelector('.shared-notes__editor').textContent).toBe(original);
    expect(container.querySelector('.shared-notes__editor b')).toBeNull();
  });

  test('document details persist independently of tab notes and reject stale source controls', () => {
    require('../../js/shared/projectNotes.js');
    const a = { id: 'a', type: 'box', prismBinding: { sourceId: 'source-a', dataSheetId: 'table-a' } };
    const b = { id: 'b', type: 'box', prismBinding: { sourceId: 'source-b', dataSheetId: 'table-b' } };
    const sourceA = { sourceId: 'source-a', projectNotes: [{ id: 'info', title: 'Project info', notes: 'A notes', fields: [{ name: 'ID', value: 'A' }] }] };
    const sourceB = { sourceId: 'source-b', projectNotes: [{ id: 'info', title: 'Project info', notes: 'B notes', fields: [{ name: 'ID', value: 'B' }] }] };
    const workspace = { tabs: [a, b], activeTabId: 'a', documentGeneration: 1, sourceDocuments: [sourceA, sourceB],
      projectDetails: [{ id: 'project', title: 'Project details', notes: '', fields: [{ name: 'Batch', value: '' }] }] };
    const dirty = jest.fn();
    window.Shared.undoManager = { recordStateChange: jest.fn() };
    window.Main = { session: { workspaceState: workspace, getActiveTab: () => workspace.tabs.find(tab => tab.id === workspace.activeTabId), markSessionDirty: dirty } };
    require('../../js/main/projectDetails.js');
    const control = notes.mountFoldable({ container, scopeId: 'box', value: 'tab notes', open: true });
    const sourceInput = container.querySelector('[aria-label="Project info field 1 value"]');
    sourceInput.value = 'A edited'; sourceInput.dispatchEvent(new Event('input'));
    expect(sourceA.projectNotes[0].fields[0].value).toBe('A edited');
    expect(sourceB.projectNotes[0].fields[0].value).toBe('B');
    expect(control.getValue()).toBe('tab notes');
    workspace.activeTabId = 'b'; window.Main.projectDetails.refresh();
    sourceInput.value = 'stale'; sourceInput.dispatchEvent(new Event('input'));
    expect(sourceA.projectNotes[0].fields[0].value).toBe('A edited');
    expect(sourceB.projectNotes[0].fields[0].value).toBe('B');
    expect(container.querySelector('[aria-label="Project info field 1 value"]').value).toBe('B');
    const generic = container.querySelector('[aria-label="Project details field 1 value"]');
    generic.value = 'Shared document context'; generic.dispatchEvent(new Event('input'));
    expect(workspace.projectDetails[0].fields[0].value).toBe('Shared document context');
    expect(dirty).toHaveBeenCalledWith('project-details-edit', { scope: 'workspace', origin: 'user' });
    const change = window.Shared.undoManager.recordStateChange.mock.calls.at(-1)[0];
    expect(change.tabId).toBe('b');
    expect(change.apply(change.from, 'undo')).toBe(true);
    expect(workspace.projectDetails[0].fields[0].value).toBe('');
    expect(change.apply(change.to, 'redo')).toBe(true);
    workspace.activeTabId = 'a'; window.Main.projectDetails.refresh();
    expect(container.querySelector('[aria-label="Project details field 1 value"]').value).toBe('Shared document context');
    workspace.documentGeneration++;
    const stale = container.querySelector('[aria-label="Project info field 1 value"]');
    stale.value = 'after replacement'; stale.dispatchEvent(new Event('input'));
    expect(sourceA.projectNotes[0].fields[0].value).toBe('A edited');
    a.prismBinding = null; window.Main.projectDetails.refresh();
    expect(container.querySelector('[aria-label="Project info field 1 value"]')).toBeNull();
    expect(container.querySelector('[aria-label="Project details field 1 value"]').value).toBe('Shared document context');
    const detached = container.querySelector('[aria-label="Project details field 1 value"]');
    control.destroy();
    detached.value = 'detached'; detached.dispatchEvent(new Event('input'));
    expect(workspace.projectDetails[0].fields[0].value).toBe('Shared document context');
  });

  test('field deletion and insertion undo/redo retain source identities and reject stale callbacks', () => {
    require('../../js/shared/projectNotes.js');
    const tab = { id: 'a', type: 'box', prismBinding: { sourceId: 'source-a' } };
    const source = { sourceId: 'source-a', projectNotes: [{ id: 'info', title: 'Info', notes: '', fields: [
      { id: 'native:0', name: 'ID', value: 'A' },
      { id: 'native:1', name: 'ID', value: 'B' },
      { id: 'native:2', name: 'Protocol', value: 'C' }
    ] }] };
    const workspace = { tabs: [tab], activeTabId: tab.id, documentGeneration: 1,
      sourceDocuments: [source], projectDetails: [] };
    const recordStateChange = jest.fn();
    window.Shared.undoManager = { recordStateChange };
    window.Main = { session: { workspaceState: workspace, getActiveTab: () => tab, markSessionDirty: jest.fn() } };
    require('../../js/main/projectDetails.js');
    const control = notes.mountFoldable({ container, scopeId: 'box', value: '', open: true });
    const details = () => container.querySelector('[data-section-id="source-a:info"]');
    const read = () => source.projectNotes[0].fields;
    const ids = () => read().map(field => field.id);
    const stale = details().querySelector('[aria-label="Info field 1 value"]');
    details().querySelector('[aria-label="Remove ID"]').click();
    expect(ids()).toEqual(['native:1', 'native:2']);
    const deletion = recordStateChange.mock.calls.at(-1)[0];
    stale.value = 'stale'; stale.dispatchEvent(new Event('input'));
    expect(read()[0].value).toBe('B');
    expect(deletion.apply(deletion.from, 'undo')).toBe(true);
    expect(ids()).toEqual(['native:0', 'native:1', 'native:2']);
    expect(deletion.apply(deletion.to, 'redo')).toBe(true);
    expect(ids()).toEqual(['native:1', 'native:2']);
    Array.from(details().querySelectorAll('button')).find(button => button.textContent === 'Add field').click();
    const insertion = recordStateChange.mock.calls.at(-1)[0];
    const inserted = read().at(-1).id;
    expect(inserted).toMatch(/^new:[a-f0-9]{32}$/);
    expect(insertion.apply(insertion.from, 'undo')).toBe(true);
    expect(ids()).toEqual(['native:1', 'native:2']);
    expect(insertion.apply(insertion.to, 'redo')).toBe(true);
    expect(ids()).toEqual(['native:1', 'native:2', inserted]);
    control.destroy();
  });

  test('migrates only unchanged legacy source field sequences without changing notes or owner state', () => {
    require('../../js/shared/projectNotes.js');
    const { projectNotes } = window.Shared;
    const fields = [{ name: 'ID', value: 'A' }, { name: 'ID', value: 'B' }];
    const section = { id: 'info', title: 'Info', notes: 'original', fields };
    const source = { baselineProjectNotes: [section], projectNotes: [
      { ...section, notes: 'edited', fields: fields.map(field => ({ ...field })) }
    ] };
    const old = JSON.parse(JSON.stringify(source));
    projectNotes.migrateUnchangedFieldIdentities(source);
    expect(source.projectNotes[0].notes).toBe('edited');
    expect(source.projectNotes[0].fields.map(field => field.id)).toEqual(['native:0', 'native:1']);
    expect(source.baselineProjectNotes[0].fields).toEqual(source.projectNotes[0].fields);
    old.projectNotes[0].fields.reverse();
    projectNotes.migrateUnchangedFieldIdentities(old);
    expect(old.projectNotes[0].fields.map(field => field.id)).toEqual([undefined, undefined]);
    expect(old.baselineProjectNotes[0].fields.map(field => field.id)).toEqual([undefined, undefined]);
    const added = projectNotes.createField('ID', 'A');
    expect(added.id).toMatch(/^new:[0-9a-f]{32}$/);
    expect(projectNotes.createField('ID', 'A').id).not.toBe(added.id);
  });

  test('native project notes merge changed owners and reject conflicts without mutating tab notes', () => {
    require('../../js/shared/projectNotes.js');
    const descriptor = { sourceId: 'source-a', projectNotes: [{ id: 'info', notes: 'original', fields: [] }] };
    const entry = text => ({ binding: { sourceId: 'source-a', infoNoteId: 'info', infoNoteBaselineHtml: 'original' },
      tab: { payload: { config: { notes: { text } } } } });
    const a = entry('original'), b = entry('edited<br>second line');
    const merged = window.Shared.projectNotes.prepareSave(descriptor, [a, b]);
    expect(merged.descriptor.projectNotes[0].notes).toBe('edited\nsecond line');
    expect(window.Shared.projectNotes.fromHtml('first<div>second</div>')).toBe('first\nsecond');
    expect(merged.bindings[1].tab.payload.config.notes.text).toBe('original');
    expect(b.tab.payload.config.notes.text).toBe('edited<br>second line');
    expect(descriptor.projectNotes[0].notes).toBe('original');
    expect(() => window.Shared.projectNotes.prepareSave(descriptor, [entry('first edit'), entry('second edit')])).toThrow(/conflicting/);
    const sharedEdit = { ...descriptor, baselineProjectNotes: descriptor.projectNotes,
      projectNotes: [{ ...descriptor.projectNotes[0], notes: 'Project Info edit' }] };
    expect(() => window.Shared.projectNotes.prepareSave(sharedEdit, [entry('Graph Notes edit')])).toThrow(/Conflicting edits/);
    expect(window.Shared.projectNotes.prepareSave(sharedEdit, [entry('Project Info edit')])
      .descriptor.projectNotes[0].notes).toBe('Project Info edit');
    const foreign = entry('edit'); foreign.binding.sourceId = 'source-b';
    expect(() => window.Shared.projectNotes.prepareSave(descriptor, [foreign])).toThrow(/another source/);
    for (const html of ['<b>bold</b>', 'H<sub>2</sub>O', '<sup>2</sup>', '<h1>original</h1>',
      'original<img src="x">', '<span class="special">original</span>',
      '<span style="color:red">original</span>', '<strike>original</strike>',
      '<svg><text>original</text></svg>', '<script>original</script>', '<ul><li>original</li></ul>']) {
      expect(() => window.Shared.projectNotes.prepareSave(descriptor, [entry(html)])).toThrow(/formatting/);
    }
    expect(window.Shared.projectNotes.prepareSave(descriptor, [entry('<div>original</div>')])
      .descriptor.projectNotes[0].notes).toBe('original');
    expect(window.Shared.projectNotes.prepareSave(descriptor, [entry('<span>New</span><br>line')])
      .descriptor.projectNotes[0].notes).toBe('New\nline');
  });

  test('imports main note text only into its explicitly mounted active owner', () => {
    window.Main = { session: { workspaceState: { activeTabId: 'a' } } };
    const onChange = jest.fn();
    const control = notes.mountFoldable({ container, ownerTabId: 'a', value: 'before', onChange });
    expect(notes.importForOwner('b', 'foreign')).toBe(false);
    expect(notes.importForOwner('a', 'imported')).toBe(true);
    expect(control.getValue()).toBe('imported');
    expect(onChange).toHaveBeenCalledWith('imported');
    window.Main.session.workspaceState.activeTabId = 'b';
    expect(notes.importForOwner('a', 'stale')).toBe(false);
    expect(control.getValue()).toBe('imported');
    control.destroy();
  });

  // ─── Basic mount ───────────────────────────────────────────────────────────

  test('returns null when container is missing', () => {
    const ctrl = notes.mountFoldable({ container: null });
    expect(ctrl).toBeNull();
  });

  test('returns null when container selector matches nothing', () => {
    const ctrl = notes.mountFoldable({ container: '#nonexistent' });
    expect(ctrl).toBeNull();
  });

  test('mounts a <details> element into the container', () => {
    const ctrl = notes.mountFoldable({ container });
    expect(ctrl).not.toBeNull();
    expect(container.querySelector('details')).not.toBeNull();
  });

  test('returned control has the expected API', () => {
    const ctrl = notes.mountFoldable({ container });
    expect(typeof ctrl.getValue).toBe('function');
    expect(typeof ctrl.setValue).toBe('function');
    expect(typeof ctrl.isOpen).toBe('function');
    expect(typeof ctrl.setOpen).toBe('function');
    expect(typeof ctrl.focus).toBe('function');
    expect(typeof ctrl.destroy).toBe('function');
    expect(ctrl.root).toBeInstanceOf(HTMLElement);
    expect(ctrl.details).toBeInstanceOf(HTMLElement);
    expect(ctrl.editor).toBeInstanceOf(HTMLElement);
  });

  test('<summary> label defaults to "Notes"', () => {
    const ctrl = notes.mountFoldable({ container });
    expect(ctrl.details.querySelector('summary').textContent).toBe('Notes');
  });

  test('custom title is rendered in summary', () => {
    const ctrl = notes.mountFoldable({ container, title: 'Analysis notes' });
    expect(ctrl.details.querySelector('summary').textContent).toBe('Analysis notes');
  });

  test('open:true makes details initially open', () => {
    const ctrl = notes.mountFoldable({ container, open: true });
    expect(ctrl.details.open).toBe(true);
  });

  test('open:false (default) keeps details closed', () => {
    const ctrl = notes.mountFoldable({ container });
    expect(ctrl.details.open).toBe(false);
  });

  // ─── Rich-text mode (default) ──────────────────────────────────────────────

  test('rich-text mode creates a contenteditable div', () => {
    const ctrl = notes.mountFoldable({ container, richText: true });
    expect(ctrl.editor.tagName.toLowerCase()).toBe('div');
    expect(ctrl.editor.getAttribute('contenteditable')).toBe('true');
  });

  test('plain-text mode creates a textarea', () => {
    const ctrl = notes.mountFoldable({ container, richText: false });
    expect(ctrl.editor.tagName.toLowerCase()).toBe('textarea');
  });

  // ─── getValue / setValue ───────────────────────────────────────────────────

  test('getValue returns current editor content (rich-text)', () => {
    const ctrl = notes.mountFoldable({ container, value: '<b>hello</b>' });
    expect(ctrl.getValue()).toBe('<b>hello</b>');
  });

  test('getValue returns current editor value (plain-text)', () => {
    const ctrl = notes.mountFoldable({ container, richText: false, value: 'plain text' });
    expect(ctrl.getValue()).toBe('plain text');
  });

  test('setValue updates editor content (rich-text)', () => {
    const ctrl = notes.mountFoldable({ container });
    ctrl.setValue('<i>updated</i>');
    expect(ctrl.getValue()).toBe('<i>updated</i>');
  });

  test('setValue updates editor value (plain-text)', () => {
    const ctrl = notes.mountFoldable({ container, richText: false });
    ctrl.setValue('new text');
    expect(ctrl.getValue()).toBe('new text');
  });

  test('programmatic projection does not emit user callbacks', () => {
    const onChange = jest.fn();
    const onToggle = jest.fn();
    const ctrl = notes.mountFoldable({ container, richText: false, onChange, onToggle });
    ctrl.setValue('restored text');
    ctrl.setOpen(true);
    ctrl.details.dispatchEvent(new Event('toggle'));
    expect(onChange).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
  });

  test('setValue with null/undefined does not throw', () => {
    const ctrl = notes.mountFoldable({ container });
    expect(() => ctrl.setValue(null)).not.toThrow();
    expect(() => ctrl.setValue(undefined)).not.toThrow();
  });

  // ─── isOpen / setOpen ─────────────────────────────────────────────────────

  test('isOpen reflects details.open state', () => {
    const ctrl = notes.mountFoldable({ container, open: false });
    expect(ctrl.isOpen()).toBe(false);
    ctrl.setOpen(true);
    expect(ctrl.isOpen()).toBe(true);
  });

  test('setOpen(false) closes details', () => {
    const ctrl = notes.mountFoldable({ container, open: true });
    ctrl.setOpen(false);
    expect(ctrl.details.open).toBe(false);
  });

  // ─── onChange callback ────────────────────────────────────────────────────

  test('onChange is fired when editor input event occurs', () => {
    const onChange = jest.fn();
    const ctrl = notes.mountFoldable({ container, richText: false, onChange });
    ctrl.editor.value = 'typed text';
    ctrl.editor.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onChange).toHaveBeenCalledWith('typed text');
  });

  // ─── onToggle callback ────────────────────────────────────────────────────

  test('onToggle is fired when details toggle event occurs', () => {
    const onToggle = jest.fn();
    const ctrl = notes.mountFoldable({ container, onToggle });
    ctrl.details.dispatchEvent(new Event('toggle'));
    expect(onToggle).toHaveBeenCalledWith(ctrl.details.open);
  });

  // ─── data-notes-id ────────────────────────────────────────────────────────

  test('data-notes-id is set when id is provided', () => {
    const ctrl = notes.mountFoldable({ container, id: 'analysis-1' });
    expect(ctrl.details.dataset.notesId).toBe('analysis-1');
  });

  test('re-mounting with same id destroys the existing control', () => {
    notes.mountFoldable({ container, id: 'slot-1', richText: false });
    notes.mountFoldable({ container, id: 'slot-1', richText: false });
    // Only one notes block should exist
    expect(container.querySelectorAll('[data-notes-id="slot-1"]')).toHaveLength(1);
  });

  // ─── destroy() ────────────────────────────────────────────────────────────

  test('destroy() removes the details element from the DOM', () => {
    const ctrl = notes.mountFoldable({ container });
    ctrl.destroy();
    expect(container.querySelector('details')).toBeNull();
  });

  test('calling destroy() twice does not throw', () => {
    const ctrl = notes.mountFoldable({ container });
    ctrl.destroy();
    expect(() => ctrl.destroy()).not.toThrow();
  });

  test('onChange is not called after destroy()', () => {
    const onChange = jest.fn();
    const ctrl = notes.mountFoldable({ container, richText: false, onChange });
    ctrl.destroy();
    // Simulate input on the now-detached editor — should not call onChange
    ctrl.editor.value = 'post-destroy';
    ctrl.editor.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onChange).not.toHaveBeenCalled();
  });

  // ─── placeholder ──────────────────────────────────────────────────────────

  test('custom placeholder is applied to rich-text editor', () => {
    const ctrl = notes.mountFoldable({ container, placeholder: 'Enter observations…' });
    expect(ctrl.editor.dataset.placeholder).toBe('Enter observations…');
  });

  test('custom placeholder is applied to plain-text textarea', () => {
    const ctrl = notes.mountFoldable({ container, richText: false, placeholder: 'Notes here' });
    expect(ctrl.editor.placeholder).toBe('Notes here');
  });

  // ─── Module isolation ─────────────────────────────────────────────────────

  test('re-requiring the module does not double-install', () => {
    const notes2 = loadNotes();
    // Should be the same namespace
    expect(notes2).toBe(window.Shared.notes);
    expect(typeof notes2.mountFoldable).toBe('function');
  });
});
