/* Document/source information owns its state; Notes controls are projections. */
(function(root){
  'use strict';
  const Main = root.Main = root.Main || {};
  const Shared = root.Shared;
  const clone = value => JSON.parse(JSON.stringify(value));
  const views = new Set(); // DOM projections only; durable data lives in workspaceState.
  const session = () => Main.session;
  function resolve(tabId){
    const workspace = session()?.workspaceState;
    const tab = workspace?.tabs?.find(tab => tab.id === tabId && !tab.isWelcome);
    if (!tab || workspace.activeTabId !== tabId) return null;
    const source = workspace.sourceDocuments?.find(source => source.sourceId === tab.prismBinding?.sourceId);
    return { workspace, tab, source, generation: workspace.documentGeneration };
  }
  function current(owner){
    return owner && session()?.workspaceState === owner.workspace
      && owner.workspace.documentGeneration === owner.generation
      && owner.workspace.documentOperation?.active !== true
      && owner.workspace.activeTabId === owner.tab.id
      && owner.workspace.tabs.includes(owner.tab)
      && (!owner.source || owner.workspace.sourceDocuments.includes(owner.source)
        && owner.tab.prismBinding?.sourceId === owner.source.sourceId);
  }
  function commit(owner, source, sections, recordUndo = true){
    if (!current(owner)) return false;
    const before = clone(source ? owner.source.projectNotes || [] : owner.workspace.projectDetails || []);
    const normalized = Shared.projectNotes.normalize(sections);
    if (JSON.stringify(before) === JSON.stringify(normalized)) return false;
    if (source) {
      owner.source.projectNotes = normalized;
      for (const tab of owner.workspace.tabs.filter(tab => tab.prismBinding?.sourceId === owner.source.sourceId)) {
        session().markSessionDirty('project-information-edit', { tabId: tab.id, origin: 'user' });
      }
    } else {
      owner.workspace.projectDetails = normalized;
      session().markSessionDirty('project-details-edit', { scope: 'workspace', origin: 'user' });
    }
    Main.documentState?.scheduleCanonicalJournal?.({ reason: 'project-details-edit' }, { writeAll: true });
    if (recordUndo) Shared.undoManager?.recordStateChange({
      label: 'project-details-edit', tabId: owner.tab.id, sessionCommit: false, affectsPayload: false,
      from: before, to: clone(normalized), equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      apply(value, direction){
        const stored = source ? owner.source.projectNotes : owner.workspace.projectDetails;
        // A sibling tab can edit the shared source later. Never undo those
        // later edits through an older tab's history entry.
        const expected = direction === 'undo' ? normalized : before;
        if (!current(owner)) return false;
        const merged = clone(stored);
        for (const id of new Set([...before, ...normalized].map(section => section.id))) {
          const previous = before.find(section => section.id === id);
          const next = normalized.find(section => section.id === id);
          const actual = merged.find(section => section.id === id);
          const desired = value.find(section => section.id === id);
          const comparison = expected.find(section => section.id === id);
          if (!previous || !next) {
            if (Shared.projectNotes.changed(actual ? [actual] : [], comparison ? [comparison] : [])) return false;
            if (actual) merged.splice(merged.indexOf(actual), 1);
            if (desired) merged.push(clone(desired));
          } else {
            if (!actual) return false;
            for (const key of ['fields', 'notes', 'title']) {
              if (JSON.stringify(previous[key]) === JSON.stringify(next[key])) continue;
              if (JSON.stringify(actual[key]) !== JSON.stringify(comparison[key])) return false;
              if (desired[key] === undefined) delete actual[key];
              else actual[key] = clone(desired[key]);
            }
          }
        }
        const applied = commit(owner, source, merged, false);
        if (applied) Main.projectDetails.refresh();
        return applied;
      }
    });
    return true;
  }
  function mount(body, scopeId, ownerTabId){
    const doc = body.ownerDocument;
    const panel = doc.createElement('div');
    panel.className = 'project-details';
    body.appendChild(panel);
    let projectedTabId = null;
    let owner = null;
    let projectionGeneration = 0;
    function refresh(){
      if (!panel.isConnected) return;
      const tab = session()?.getActiveTab?.();
      const page = panel.closest('.workspace');
      // Components share a physical root. A hidden or differently owned root
      // must never acquire another tab's document/source callbacks.
      if (!tab || tab.isWelcome || (scopeId && scopeId !== tab.type && scopeId !== `${tab.type}Page`)
        || (ownerTabId && tab.id !== ownerTabId)
        || page?.hidden) return;
      owner = resolve(tab.id);
      if (!owner) return;
      projectedTabId = tab.id;
      projectionGeneration++;
      panel.replaceChildren();
      const generic = owner.workspace.projectDetails || [];
      const sections = generic.length ? generic : [{ id: 'project', title: 'Project details', notes: '', fields: [] }];
      renderGroup(sections, false);
      if (owner.source) renderGroup(owner.source.projectNotes || [], true);
    }
    function renderGroup(sections, source){
      for (const section of sections) {
        if (section.kind === 'table' && section.tableId !== owner.tab.prismBinding?.dataSheetId) continue;
        const captured = owner;
        const generation = projectionGeneration;
        const details = doc.createElement('details');
        details.dataset.sectionId = `${source ? captured.source.sourceId : 'document'}:${section.id}`;
        details.open = section.open === true;
        const summary = doc.createElement('summary');
        summary.textContent = `${section.title || 'Project details'}${section.fields.length ? ` · ${section.fields.length} ${section.fields.length === 1 ? 'field' : 'fields'}` : ''}`;
        details.appendChild(summary);
        const content = doc.createElement('div'); content.className = 'project-details__content'; details.appendChild(content);
        const mutate = (fn, recordUndo = true) => {
          if (!panel.isConnected || !current(captured) || projectedTabId !== captured.tab.id || generation !== projectionGeneration) return false;
          const all = clone(source ? captured.source.projectNotes || []
            : captured.workspace.projectDetails?.length ? captured.workspace.projectDetails : sections);
          const target = all.find(item => item.id === section.id);
          if (!target) return false;
          fn(target);
          return commit(captured, source, all, recordUndo);
        };
        details.addEventListener('toggle', () => {
          const all = source ? captured.source.projectNotes : captured.workspace.projectDetails;
          const stored = all?.find(item => item.id === section.id);
          if (!!stored?.open !== details.open) mutate(target => { target.open = details.open; }, false);
        });
        if (source ? section.id !== owner.tab.prismBinding?.infoNoteId : !!section.notes) {
          const notes = doc.createElement('textarea'); notes.className = 'project-details__notes';
          notes.setAttribute('aria-label', `${section.title} notes`); notes.placeholder = 'Project notes'; notes.value = section.notes;
          notes.addEventListener('input', () => mutate(target => { target.notes = notes.value; })); content.appendChild(notes);
        }
        const fields = doc.createElement('div'); fields.className = 'project-details__fields'; content.appendChild(fields);
        section.fields.forEach((field, index) => {
          const row = doc.createElement('div'); row.className = 'project-details__row';
          const fieldIndex = target => {
            if (field.id == null) return index; // Pre-identity archived UI.
            const matches = target.fields.flatMap((item, i) => item.id === field.id ? [i] : []);
            return matches.length === 1 ? matches[0] : -1;
          };
          for (const key of ['name', 'value']) {
            const input = doc.createElement('input'); input.type = 'text'; input.value = field[key];
            if (source && key === 'value' && field.name === 'Experiment Date') input.type = 'date';
            input.placeholder = key === 'name' ? 'Field name' : 'Value';
            input.setAttribute('aria-label', `${section.title} field ${index + 1} ${key}`);
            input.addEventListener('input', () => mutate(target => {
              const i = fieldIndex(target);
              if (i >= 0 && target.fields[i]) target.fields[i][key] = input.value;
            })); row.appendChild(input);
          }
          const remove = doc.createElement('button'); remove.type = 'button'; remove.textContent = '×';
          remove.setAttribute('aria-label', `Remove ${field.name || 'field'}`);
          remove.addEventListener('click', () => {
            if (mutate(target => {
              const i = fieldIndex(target);
              if (i >= 0) target.fields.splice(i, 1);
            })) refresh();
          });
          row.appendChild(remove); fields.appendChild(row);
        });
        if (section.kind !== 'table') {
          const add = doc.createElement('button'); add.type = 'button'; add.textContent = 'Add field';
          add.addEventListener('click', () => {
            if (mutate(target => { target.fields.push(Shared.projectNotes.createField()); target.open = true; })) {
              details.open = true; refresh();
              Array.from(panel.querySelectorAll('details')).find(node => node.dataset.sectionId === details.dataset.sectionId)
                ?.querySelector('.project-details__row:last-child input')?.focus();
            }
          }); content.appendChild(add);
        }
        panel.appendChild(details);
      }
    }
    const control = { refresh, destroy(){ projectionGeneration++; views.delete(control); panel.remove(); } };
    views.add(control);
    refresh();
    return control;
  }
  Main.projectDetails = { mount, refresh(){ for (const view of views) view.refresh(); } };
})(typeof window !== 'undefined' ? window : globalThis);
