/* Prism vector patterns must preserve the original trace color and SVG ownership. */
describe('Shared SVG fill patterns', () => {
  let patterns;
  beforeEach(() => {
    jest.resetModules();
    patterns = require('../../js/shared/fillPatterns.js');
    document.body.innerHTML = '';
  });

  function createSvg(name = 'chart'){
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = name;
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x','2');
    rect.setAttribute('y','4');
    rect.setAttribute('width','120');
    rect.setAttribute('height','30');
    rect.setAttribute('fill','#4e8ed0');
    rect.setAttribute('stroke','#222222');
    rect.setAttribute('stroke-width','2');
    rect.setAttribute('fill-opacity','.75');
    rect.setAttribute('opacity','.6');
    rect.setAttribute('data-box-shape','body');
    group.appendChild(rect);
    svg.appendChild(group);
    document.body.appendChild(svg);
    return {svg,group,rect};
  }

  test('all offered patterns have stable, unique IDs and transparent, portable SVG definitions', () => {
    expect(patterns.catalog.length).toBe(20);
    expect(patterns.catalog[0].value).toBe('solid');
    expect(patterns.catalog.slice(1).map(item => item.value)).toEqual(
      Array.from({length:19}, (_, index) => `prism-${String(index+1).padStart(2,'0')}`)
    );
    expect(new Set(patterns.catalog.map(item => item.value)).size).toBe(patterns.catalog.length);
    for(const entry of patterns.catalog){
      expect(patterns.normalize(entry.value)).toBe(entry.value);
      expect(patterns.preview(entry.value,'#dd8844')).toMatch(/^url\("data:image\/svg\+xml,/);
    }
    expect(patterns.normalize('unexpected-native-prism-code')).toBe('solid');
  });

  test('pattern ink alpha stays independent from body fill and opacity', () => {
    const {svg,rect,group} = createSvg();
    const overlay=patterns.apply(svg,rect,'prism-09',{color:'rgba(220, 20, 60, 0.35)'});
    expect(rect.getAttribute('fill')).toBe('#4e8ed0');
    expect(rect.getAttribute('stroke')).toBe('#222222');
    expect(rect.getAttribute('fill-opacity')).toBe('.75');
    expect(rect.getAttribute('opacity')).toBe('.6');
    expect(rect.getAttribute('data-box-shape')).toBe('body');
    expect(overlay.getAttribute('stroke')).toBe('none');
    expect(overlay.getAttribute('pointer-events')).toBe('none');
    expect(overlay.hasAttribute('fill-opacity')).toBe(false);
    expect(overlay.hasAttribute('opacity')).toBe(false);
    expect(overlay.getAttribute('data-box-shape')).toBe(null);
    expect(overlay.getAttribute('width')).toBe('120');
    expect(rect.nextElementSibling).toBe(overlay);
    expect(group.querySelectorAll('[data-graphitix-pattern-overlay]')).toHaveLength(1);
    const id=overlay.getAttribute('fill').match(/url\(#(.+)\)/)[1];
    const pattern=svg.querySelector(`pattern[id="${id}"]`);
    expect(pattern.getAttribute('patternUnits')).toBe('userSpaceOnUse');
    expect(pattern.querySelector('path').getAttribute('stroke')).toBe('rgba(220, 20, 60, 0.35)');
    expect(pattern.querySelector('path').getAttribute('stroke-opacity')).toBe(null);
    expect(pattern.querySelector('rect')).toBe(null); // pattern layer is transparent
  });

  test('pattern excludes the actual inward stroke and tracks live width changes', () => {
    const {svg,rect}=createSvg();
    require('../../js/shared/svgGeometry.js');
    const overlay=patterns.apply(svg,rect,'prism-09');
    const mask=svg.querySelector('mask');
    expect(overlay.getAttribute('mask')).toBe(`url(#${mask.id})`);
    expect(mask.firstElementChild.getAttribute('fill')).toBe('white');
    expect(mask.lastElementChild.getAttribute('stroke')).toBe('black');
    expect(mask.lastElementChild.getAttribute('stroke-width')).toBe('2');
    window.Shared.svgGeometry.applyInnerStroke(rect);
    expect(mask.lastElementChild.getAttribute('stroke-width')).toBe('4');
    window.Shared.svgGeometry.setStrokeWidth(rect,5);
    expect(mask.lastElementChild.getAttribute('stroke-width')).toBe('10');
    window.Shared.svgGeometry.setStrokeWidth(rect,0);
    expect(overlay.hasAttribute('mask')).toBe(false);
    window.Shared.svgGeometry.setStrokeWidth(rect,3);
    expect(mask.lastElementChild.getAttribute('stroke-width')).toBe('6');
    expect(overlay.getAttribute('mask')).toBe(`url(#${mask.id})`);
    patterns.apply(svg,rect,'prism-12');
    expect(svg.querySelectorAll('mask')).toHaveLength(1);
    patterns.apply(svg,rect,'solid');
    expect(svg.querySelectorAll('mask')).toHaveLength(0);
  });

  test('pattern masks are initialized in detached legend groups', () => {
    const {svg,group,rect}=createSvg();
    group.remove();
    expect(rect.ownerSVGElement).toBeNull();
    const overlay=patterns.apply(svg,rect,'prism-09');
    const mask=svg.querySelector('mask');
    expect(overlay.getAttribute('mask')).toBe('url(#'+mask.id+')');
    expect(mask.lastElementChild.getAttribute('stroke-width')).toBe('2');
    svg.appendChild(group);
    expect(rect.nextElementSibling).toBe(overlay);
  });

  test('separate open histogram border is excluded without closing the baseline', () => {
    const {svg,group,rect}=createSvg();
    rect.setAttribute('stroke','none');
    const border=document.createElementNS(svg.namespaceURI,'path');
    border.setAttribute('d','M2 34 L2 4 L122 4 L122 34 M60 34 L60 4');
    border.setAttribute('stroke','#222222');
    border.setAttribute('stroke-width','6');
    border.setAttribute('stroke-linejoin','miter');
    group.appendChild(border);
    const overlay=patterns.apply(svg,rect,'prism-09',{border});
    const exclusion=svg.querySelector('mask').lastElementChild;
    expect(exclusion.getAttribute('d')).toBe(border.getAttribute('d'));
    expect(exclusion.getAttribute('stroke-width')).toBe('6');
    expect(exclusion.getAttribute('stroke-linejoin')).toBe('miter');
    expect(overlay.nextElementSibling).toBe(border);
    patterns.apply(svg,rect,'prism-09',{border:null});
    expect(svg.querySelector('mask')).toBeNull();
  });

  test('changing a fill color keeps the pattern, changing patterns reuses definitions, solid clears overlay', () => {
    const {svg,rect,group}=createSvg();
    const first=patterns.apply(svg,rect,'prism-01');
    const firstId=first.getAttribute('fill');
    rect.setAttribute('fill','#ff7700');
    expect(rect.nextElementSibling).toBe(first);
    patterns.apply(svg,rect,'prism-04');
    expect(group.querySelectorAll('[data-graphitix-pattern-overlay]')).toHaveLength(1);
    patterns.apply(svg,rect,'prism-01');
    expect(rect.nextElementSibling.getAttribute('fill')).toBe(firstId);
    expect(svg.querySelectorAll('defs pattern')).toHaveLength(2);
    patterns.apply(svg,rect,'solid');
    expect(rect.nextElementSibling).toBe(null);
    expect(rect.getAttribute('fill')).toBe('#ff7700');
  });

  test('pattern IDs remain distinct between independent SVG roots and support notched paths', () => {
    const a=createSvg('first'),b=createSvg('second');
    const svgPath=document.createElementNS('http://www.w3.org/2000/svg','path');
    svgPath.setAttribute('d','M0 0 L20 5 L40 0 L40 20 Z');
    svgPath.setAttribute('fill','#ee99aa');
    b.group.appendChild(svgPath);
    const one=patterns.apply(a.svg,a.rect,'prism-06');
    const two=patterns.apply(b.svg,svgPath,'prism-06');
    expect(one.getAttribute('fill')).not.toBe(two.getAttribute('fill'));
    expect(two.getAttribute('d')).toBe(svgPath.getAttribute('d'));
    expect(svgPath.getAttribute('fill')).toBe('#ee99aa');
  });
  test('native PDF periods use the exact point-to-CSS-pixel conversion', () => {
    const {svg,rect}=createSvg();
    const periods=[[2.88,5.76],[2.88,2.88],[5.76,5.76],[.12,4.32],[4.32,.12],
      [3.6,3.6],[3.6,3.6],[4.32,4.32],[3.6,3.6],[7.2,7.2],[7.2,7.2],
      [5.76,.12],[.12,5.76],[5.76,5.76],[7.2,7.2],[5.76,5.76],
      [5.04,4.32],[5.76,2.88],[5.76,2.88]];
    for(let i=1;i<=19;i++){
      const code=`prism-${String(i).padStart(2,'0')}`;
      const overlay=patterns.apply(svg,rect,code);
      const ref=overlay.getAttribute('fill').match(/url\(#(.+)\)/)[1];
      const tile=svg.querySelector(`pattern[id="${ref}"]`);
      expect(Number(tile.getAttribute('width'))).toBeCloseTo(periods[i-1][0]*4/3,5);
      expect(Number(tile.getAttribute('height'))).toBeCloseTo(periods[i-1][1]*4/3,5);
      expect(tile.querySelector('image')).toBeNull();
      expect(tile.querySelectorAll('path').length).toBe(1);
      expect(tile.querySelector('g').getAttribute('transform')).toBe('scale(1.3333333333333333)');
      expect(Number(tile.getAttribute('x'))).toBeCloseTo((i === 15 ? 77.76 : 78.24)*4/3,5);
      expect(Number(tile.getAttribute('y'))).toBeCloseTo((i === 15 ? 79.08 : 80.64)*4/3,5);
    }
  });

  test('native vector paths retain the distinct weave, crosshatch, and brick geometry', () => {
    const {svg,rect}=createSvg();
    const getPath = code => {
      const overlay=patterns.apply(svg,rect,code);
      const ref=overlay.getAttribute('fill').match(/url\(#(.+)\)/)[1];
      return svg.querySelector(`pattern[id="${ref}"] path`).getAttribute('d');
    };
    const paths=patterns.catalog.slice(1).map(entry=>getPath(entry.value));
    expect(new Set(paths).size).toBe(19);
  });

  test('preview uses the same native vector and independent translucent ink', () => {
    const uri=patterns.preview('prism-10','#eeeeee','rgba(20, 60, 120, 0.4)');
    const svg=decodeURIComponent(uri.slice('url("data:image/svg+xml,'.length,-2));
    expect(svg).toContain('width="9.6" height="9.6"');
    expect(svg).toContain('stroke="rgba(20, 60, 120, 0.4)"');
    const preview=new DOMParser().parseFromString(svg,'image/svg+xml');
    expect(Number(preview.querySelector('path').getAttribute('stroke-width'))).toBeCloseTo(2.16,3);
    const live=createSvg();
    patterns.apply(live.svg,live.rect,'prism-10');
    expect(preview.querySelector('path').getAttribute('d')).toBe(live.svg.querySelector('pattern path').getAttribute('d'));
    expect(svg).not.toContain('fill-opacity');
  });

  test('changing ink colors creates one patterned tile per owner and color', () => {
    const first=createSvg('one'), second=createSvg('two');
    patterns.apply(first.svg,first.rect,'prism-19',{color:'rgba(255, 0, 0, 0.2)'});
    patterns.apply(second.svg,second.rect,'prism-19',{color:'rgba(0, 0, 255, 0.8)'});
    expect(first.svg.querySelector('pattern path').getAttribute('fill')).toBe('rgba(255, 0, 0, 0.2)');
    expect(second.svg.querySelector('pattern path').getAttribute('fill')).toBe('rgba(0, 0, 255, 0.8)');
    expect(first.svg.querySelector('pattern').id).not.toBe(second.svg.querySelector('pattern').id);
    patterns.apply(first.svg,first.rect,'prism-19',{color:'rgba(0, 0, 255, 0.8)'});
    expect(first.svg.querySelectorAll('pattern')).toHaveLength(2);
    expect(second.svg.querySelectorAll('pattern')).toHaveLength(1);
    expect(first.svg.querySelectorAll('[data-graphitix-pattern-overlay]')).toHaveLength(1);
  });

});
