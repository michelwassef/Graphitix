(function initCartesianAxisPresentationControls(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const model = Shared.cartesianAxisPresentation;
  if(!model) throw new Error('Cartesian axis presentation model must load before its editor');
  const api = Shared.cartesianAxisPresentationControls = Shared.cartesianAxisPresentationControls || {};

  const FRAME_OPTIONS = Object.freeze([
    ['none', 'No frame'],
    ['offset', 'Offset X & Y axes'],
    ['plain', 'Plain frame'],
    ['mirrored', 'Frame with ticks (mirrored)'],
    ['inward', 'Frame with ticks (inward)']
  ]);
  const VISIBILITY_OPTIONS = Object.freeze([
    ['both', 'Show both X and Y'],
    ['y', 'Hide X, show Y'],
    ['x', 'Hide Y, show X'],
    ['neither', 'Hide both X and Y']
  ]);

  function addSelect(doc, name, title, choices){
    const label = doc.createElement('label');
    label.className = 'cartesian-axis-presentation__field';
    const text = doc.createElement('span');
    text.textContent = title;
    const select = doc.createElement('select');
    select.dataset.axisPresentationField = name;
    select.setAttribute('aria-label', title);
    choices.forEach(([value, labelText]) => {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = labelText;
      select.appendChild(option);
    });
    label.append(text, select);
    return label;
  }

  function mount(host){
    if(!host?.ownerDocument) return null;
    if(host.dataset.cartesianAxisPresentationMounted === '1') return host;
    const doc = host.ownerDocument;
    const row = doc.createElement('div');
    row.className = 'cartesian-axis-presentation__row';
    row.appendChild(addSelect(doc, 'frameStyle', 'Frame', FRAME_OPTIONS));
    row.appendChild(addSelect(doc, 'axisVisibility', 'Axes', VISIBILITY_OPTIONS));
    const details = doc.createElement('details');
    details.className = 'cartesian-axis-presentation__details';
    const summary = doc.createElement('summary');
    summary.textContent = 'More axis options';
    details.appendChild(summary);
    const options = doc.createElement('div');
    options.className = 'cartesian-axis-presentation__extras';
    const gapLabel = doc.createElement('label');
    gapLabel.className = 'cartesian-axis-presentation__gap';
    gapLabel.dataset.axisPresentationConditional = 'offset';
    const gapText = doc.createElement('span');
    gapText.textContent = 'Axis gap (px)';
    const gap = doc.createElement('input');
    gap.type = 'number';
    gap.min = '0';
    gap.max = '48';
    gap.step = '1';
    gap.placeholder = 'Auto';
    gap.dataset.axisPresentationField = 'gapPx';
    gap.setAttribute('aria-label', 'Axis offset gap in pixels (blank for automatic)');
    gapLabel.append(gapText, gap);
    const scaleLabel = doc.createElement('label');
    scaleLabel.className = 'cartesian-axis-presentation__scale';
    scaleLabel.dataset.axisPresentationConditional = 'scaleBars';
    const scaleBar = doc.createElement('input');
    scaleBar.type = 'checkbox';
    scaleBar.dataset.axisPresentationField = 'scaleBars';
    scaleLabel.append(scaleBar, doc.createTextNode(' Show scale bars'));
    options.append(gapLabel, scaleLabel);
    details.appendChild(options);
    host.append(row, details);
    host.dataset.cartesianAxisPresentationMounted = '1';
    host.addEventListener('change', event => {
      if(event.target?.matches?.('[data-axis-presentation-field]')) refreshConditional(host);
    });
    refreshConditional(host);
    return host;
  }

  function getField(host, key){
    return host?.querySelector?.(`[data-axis-presentation-field="${key}"]`) || null;
  }

  function refreshConditional(host){
    const frameStyle = getField(host, 'frameStyle')?.value;
    const visibility = getField(host, 'axisVisibility')?.value;
    const offset = host?.querySelector?.('[data-axis-presentation-conditional="offset"]');
    const scaleBar = host?.querySelector?.('[data-axis-presentation-conditional="scaleBars"]');
    if(offset) offset.hidden = frameStyle !== 'offset';
    if(scaleBar) scaleBar.hidden = visibility === 'both';
    const details = host?.querySelector?.('details');
    if(details) details.hidden = frameStyle !== 'offset' && visibility === 'both';
  }

  function project(host, value, options = {}){
    if(!mount(host)) return;
    const presentation = model.normalize(value, { showFrame: options.showFrame });
    getField(host, 'frameStyle').value = presentation.frameStyle;
    getField(host, 'axisVisibility').value = presentation.axisVisibility;
    getField(host, 'gapPx').value = presentation.offset.mode === 'manual' ? String(presentation.offset.gapPx) : '';
    getField(host, 'scaleBars').checked = presentation.scaleBars.enabled;
    host.hidden = options.visible === false;
    refreshConditional(host);
  }

  function read(host, fallback, options = {}){
    const original = model.normalize(fallback, { showFrame: options.showFrame });
    if(!host || host.dataset.cartesianAxisPresentationMounted !== '1') return original;
    const rawGap = getField(host, 'gapPx')?.value.trim() || '';
    return model.normalize({
      frameStyle: getField(host, 'frameStyle')?.value ?? original.frameStyle,
      axisVisibility: getField(host, 'axisVisibility')?.value ?? original.axisVisibility,
      offset: rawGap === '' ? { mode: 'auto' } : { mode: 'manual', gapPx: Number(rawGap) },
      scaleBars: { enabled: !!getField(host, 'scaleBars')?.checked }
    }, { showFrame: options.showFrame });
  }

  function getInputs(host){
    mount(host);
    return host ? Array.from(host.querySelectorAll('[data-axis-presentation-field]')) : [];
  }

  Object.assign(api, { mount, project, read, getInputs, refreshConditional });
})(typeof window !== 'undefined' ? window : globalThis);
