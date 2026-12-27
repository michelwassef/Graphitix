(function initCartesianAxisPresentationControls(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.chartStyle?.dimensionField && typeof require === 'function') require('./chartStyle.js');
  const dimensions = Shared.chartStyle.dimensionField;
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
    details.dataset.axisPresentationOptions = '1';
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
    dimensions.configure(gap, {unit:'px', min:0, max:48});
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
    const axesLabel = addSelect(doc, 'scaleBarAxes', 'Scale bar axes', [
      ['both', 'Both'], ['x', 'X only'], ['y', 'Y only']
    ]);
    axesLabel.dataset.axisPresentationConditional = 'scaleBarAxes';
    const capsLabel = doc.createElement('label');
    capsLabel.className = 'cartesian-axis-presentation__scale';
    capsLabel.dataset.axisPresentationConditional = 'scaleBarCaps';
    const caps = doc.createElement('input');
    caps.type = 'checkbox';
    caps.checked = true;
    caps.dataset.axisPresentationField = 'scaleBarCaps';
    capsLabel.append(caps, doc.createTextNode(' End caps'));
    const barPosition = doc.createElement('div');
    barPosition.className = 'cartesian-axis-presentation__extras';
    barPosition.dataset.axisPresentationConditional = 'scaleBarPosition';
    barPosition.appendChild(addSelect(doc, 'scaleBarPositionMode', 'Shared origin', [
      ['auto', 'Automatic'], ['manual', 'Shared corner']
    ]));
    const positionHelp = doc.createElement('p');
    positionHelp.className = 'presentation-field-help';
    positionHelp.textContent = 'Offsets from the lower-left plot corner: positive X goes right, positive Y goes down. Individual origins override the shared origin. Blank lengths use the automatic tick interval. An explicit length requires a linear, unbroken numeric axis and must fit within the plot span; otherwise the bar is not drawn and the setting is retained.';
    barPosition.appendChild(positionHelp);
    for(const [name, title, direction] of [['scaleBarX', 'Bar X (px)', 'right'], ['scaleBarY', 'Bar Y (px)', 'down']]){
      const label = doc.createElement('label');
      label.className = 'cartesian-axis-presentation__gap';
      label.dataset.scaleBarCoordinate = '1';
      label.textContent = title;
      const input = doc.createElement('input');
      dimensions.configure(input, {unit:'px', blank:'Use the automatic origin', help:`Offset ${direction} from the lower-left plot corner`});
      input.dataset.axisPresentationField = name;
      input.setAttribute('aria-label', `Scale bar offset ${direction} from lower-left plot corner in pixels`);
      label.appendChild(input);
      barPosition.appendChild(label);
    }
    for(const axis of ['x', 'y']){
      const axisLabel = axis.toUpperCase();
      const fields = doc.createElement('div');
      fields.className = 'cartesian-axis-presentation__extras';
      fields.dataset.scaleBarAxis = axis;
      fields.appendChild(addSelect(doc,`scaleBar${axisLabel}AnchorMode`,`${axisLabel} bar origin`,[
        ['inherit','Use shared origin'],['manual','Independent origin']
      ]));
      const effective = doc.createElement('p');
      effective.className = 'presentation-field-help';
      effective.dataset.scaleBarEffectiveOrigin = axis;
      fields.appendChild(effective);
      const renderStatus = doc.createElement('p');
      renderStatus.className = 'presentation-field-help';
      renderStatus.dataset.scaleBarRenderStatusMessage = axis;
      renderStatus.setAttribute('role','status');
      renderStatus.hidden = true;
      fields.appendChild(renderStatus);
      for(const [key,title,minimum] of [['Length',`${axisLabel} bar length (axis units)`,0],
        ['AnchorX',`${axisLabel} bar origin X (px)`,null],['AnchorY',`${axisLabel} bar origin Y (px)`,null]]){
        const label = doc.createElement('label');
        label.className = 'cartesian-axis-presentation__gap';
        label.textContent = title;
        const input = doc.createElement('input');
        dimensions.configure(input, key === 'Length'
          ? {unit:'axis', min:minimum, positive:true, blank:'Automatic interval'}
          : {unit:'px', blank:'Inherit shared origin', help:'Offset from the lower-left plot corner'});
        input.dataset.axisPresentationField = `scaleBar${axisLabel}${key}`;
        input.setAttribute('aria-label',title);
        if(key !== 'Length') label.dataset.scaleBarIndependentCoordinate = '1';
        label.appendChild(input);
        fields.appendChild(label);
      }
      barPosition.appendChild(fields);
    }
    options.append(gapLabel, scaleLabel, axesLabel, capsLabel, barPosition);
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
    const axes = host?.querySelector?.('[data-axis-presentation-conditional="scaleBarAxes"]');
    const caps = host?.querySelector?.('[data-axis-presentation-conditional="scaleBarCaps"]');
    const barPosition = host?.querySelector?.('[data-axis-presentation-conditional="scaleBarPosition"]');
    const enabled = getField(host, 'scaleBars')?.checked;
    const numeric = {x: host?.dataset.scaleBarNumericX !== 'false', y: host?.dataset.scaleBarNumericY !== 'false'};
    const available = ['x','y'].filter(axis => numeric[axis] && visibility !== 'both' && visibility !== axis);
    const axesSelect = getField(host, 'scaleBarAxes');
    for(const option of axesSelect?.options || []){
      option.disabled = option.value !== 'both' && !numeric[option.value];
    }
    if(offset) offset.hidden = frameStyle !== 'offset';
    if(scaleBar) scaleBar.hidden = !available.length;
    if(axes) axes.hidden = visibility !== 'neither' || !available.length || !enabled;
    if(caps) caps.hidden = !available.length || !enabled;
    if(barPosition) barPosition.hidden = !available.length || !enabled;
    for(const coordinate of host?.querySelectorAll?.('[data-scale-bar-coordinate]') || []){
      coordinate.hidden = getField(host, 'scaleBarPositionMode')?.value !== 'manual';
    }
    for(const fields of host?.querySelectorAll?.('[data-scale-bar-axis]') || []){
      const axis = fields.dataset.scaleBarAxis;
      const selection = getField(host,'scaleBarAxes')?.value;
      fields.hidden = !available.includes(axis) || (visibility === 'neither' && selection !== 'both' && selection !== axis);
      const manual = getField(host,'scaleBar'+axis.toUpperCase()+'AnchorMode').value === 'manual';
      for(const label of fields.querySelectorAll('[data-scale-bar-independent-coordinate]')){
        label.hidden = !manual;
        label.querySelector('input').disabled = !manual;
      }
    }
    const details = host?.querySelector?.('[data-axis-presentation-options]');
    if(details) details.hidden = frameStyle !== 'offset' && !available.length;
  }

  function project(host, value, options = {}){
    if(!mount(host)) return;
    host.dataset.scaleBarNumericX = String(options.numericX !== false);
    host.dataset.scaleBarNumericY = String(options.numericY !== false);
    const presentation = model.normalize(value, { showFrame: options.showFrame });
    const signature = JSON.stringify(presentation);
    if(host.dataset.scaleBarPresentationSignature !== signature){
      host.dataset.scaleBarPresentationSignature = signature;
      host.querySelectorAll('[data-scale-bar-render-status-message]').forEach(node => { node.hidden = true; });
    }
    getField(host, 'frameStyle').value = presentation.frameStyle;
    getField(host, 'axisVisibility').value = presentation.axisVisibility;
    dimensions.project(getField(host,'gapPx'),{authored:presentation.offset.mode==='manual'?presentation.offset.gapPx:null,
      effective:model.resolveOffsetGapPx(presentation)});
    getField(host, 'scaleBars').checked = presentation.scaleBars.enabled;
    getField(host, 'scaleBarAxes').value = presentation.scaleBars.axes || 'both';
    getField(host, 'scaleBarCaps').checked = presentation.scaleBars.endCaps !== false;
    getField(host, 'scaleBarPositionMode').value = presentation.scaleBars.position ? 'manual' : 'auto';
    dimensions.project(getField(host,'scaleBarX'),{authored:presentation.scaleBars.position?.xPx??null});
    dimensions.project(getField(host,'scaleBarY'),{authored:presentation.scaleBars.position?.yPx??null});
    for(const axis of ['x','y']){
      const prefix = 'scaleBar'+axis.toUpperCase();
      const bar = presentation.scaleBars.bars?.[axis];
      const inherited = model.defaultScaleBarAnchor(presentation.scaleBars,axis);
      getField(host,prefix+'AnchorMode').value = bar?.anchor ? 'manual' : 'inherit';
      dimensions.project(getField(host,prefix+'Length'),{authored:bar?.length??null});
      dimensions.project(getField(host,prefix+'AnchorX'),{authored:bar?.anchor?.xPx??null,effective:bar?.anchor?.xPx??inherited.xPx,mode:'Inherited'});
      dimensions.project(getField(host,prefix+'AnchorY'),{authored:bar?.anchor?.yPx??null,effective:bar?.anchor?.yPx??inherited.yPx,mode:'Inherited'});
      const anchor = bar?.anchor ?? inherited;
      const mode = bar?.anchor ? 'independent' : presentation.scaleBars.position ? 'shared' : 'automatic';
      host.querySelector(`[data-scale-bar-effective-origin="${axis}"]`).textContent =
        `Effective origin (${mode}): X ${dimensions.formatEffective(anchor.xPx)} px, Y ${dimensions.formatEffective(anchor.yPx)} px`;
    }
    host.hidden = options.visible === false;
    refreshConditional(host);
  }

  function read(host, fallback, options = {}){
    const original = model.normalize(fallback, { showFrame: options.showFrame });
    if(!host || host.dataset.cartesianAxisPresentationMounted !== '1') return original;
    const numericFields = Object.fromEntries([...host.querySelectorAll('input[type="number"][data-axis-presentation-field]')]
      .map(input => [input.dataset.axisPresentationField,dimensions.read(input)]));
    if(Object.values(numericFields).some(field=>!field.valid)) return original;
    const rawGap = numericFields.gapPx.value;
    const rawX = numericFields.scaleBarX.value;
    const rawY = numericFields.scaleBarY.value;
    const position = getField(host, 'scaleBarPositionMode')?.value === 'manual' ? {
      xPx: rawX ?? original.scaleBars.position?.xPx ?? original.scaleBars.automaticPosition?.xPx ?? -15,
      yPx: rawY ?? original.scaleBars.position?.yPx ?? original.scaleBars.automaticPosition?.yPx ?? 15
    } : null;
    const bars = {};
    for(const axis of ['x','y']){
      const prefix = 'scaleBar'+axis.toUpperCase();
      const number = key => numericFields[prefix+key].value;
      const length = number('Length'), x = number('AnchorX'), y = number('AnchorY');
      const inherited = model.defaultScaleBarAnchor({...original.scaleBars,position},axis);
      const manual = getField(host,prefix+'AnchorMode').value === 'manual';
      bars[axis] = {length,anchor:manual ? {xPx:x ?? inherited.xPx,yPx:y ?? inherited.yPx} : null};
    }
    return model.normalize({
      frameStyle: getField(host, 'frameStyle')?.value ?? original.frameStyle,
      axisVisibility: getField(host, 'axisVisibility')?.value ?? original.axisVisibility,
      offset: rawGap === null ? { mode: 'auto' } : { mode: 'manual', gapPx: rawGap },
      scaleBars: {
        enabled: !!getField(host, 'scaleBars')?.checked,
        axes: getField(host, 'scaleBarAxes')?.value,
        endCaps: getField(host, 'scaleBarCaps')?.checked !== false,
        automaticPosition:original.scaleBars.automaticPosition,position,bars
      }
    }, { showFrame: options.showFrame });
  }

  function getInputs(host){
    mount(host);
    return host ? Array.from(host.querySelectorAll('[data-axis-presentation-field]')) : [];
  }

  function projectPublishedBars(root, componentKey){
    if(!root) return;
    const host = root.querySelector(`[data-cartesian-axis-presentation-host="${componentKey}"]`);
    const svg = root.querySelector(`#${componentKey}Svg`);
    if(!host || !svg) return;
    const reasons = {
      'non-numeric':'This axis is not numeric.',
      'unrepresentable-length':'The explicit length requires a linear, unbroken axis.',
      'no-interval':'No positive tick interval is available.',
      'exceeds-plot':'The bar length exceeds the plot span.'
    };
    for(const axis of ['x','y']){
      const message = host.querySelector(`[data-scale-bar-render-status-message="${axis}"]`);
      if(!message) continue;
      const attribute = `data-scale-bar-render-status-${axis}`;
      const nodes = [...(svg.hasAttribute(attribute) ? [svg] : []), ...svg.querySelectorAll(`[${attribute}]`)];
      const states = [...new Set(nodes.map(node => node.getAttribute(attribute)))].filter(state => state !== 'not-requested');
      const rendered = svg.querySelector(`[data-presentation-part="scale-bar"][data-frame-edge="${axis}"]`);
      const warnings = states.filter(state => reasons[state]).map(state => reasons[state]);
      const length=getField(host,'scaleBar'+axis.toUpperCase()+'Length');
      const renderedNodes=nodes.filter(node=>node.getAttribute(attribute)==='rendered');
      const units=renderedNodes.map(node=>dimensions.optionalValue(node.getAttribute(`data-scale-bar-effective-units-${axis}`)));
      const effective=units.length&&units.every(value=>value!==null&&value===units[0])?units[0]:null;
      dimensions.refreshEffective(length,effective,rendered&&effective===null?'Automatic tick interval':'Automatic');
      message.textContent = warnings.length
        ? `${rendered ? 'Not drawn in some panels.' : 'Not drawn.'} ${warnings.join(' ')} The setting is retained.`
        : rendered ? (effective===null?'Drawn using the current tick interval; no single linear axis-unit length is available.':`Drawn in the current graph. Effective length: ${dimensions.formatEffective(effective)} axis units.`) : 'No bar in the current graph.';
      message.hidden = !getField(host,'scaleBars')?.checked;
    }
  }

  Object.assign(api, { mount, project, read, getInputs, refreshConditional, projectPublishedBars });
})(typeof window !== 'undefined' ? window : globalThis);
