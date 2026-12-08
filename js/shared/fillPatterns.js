/* Prism pattern tiles reduced from native PDF vector paths. */
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const NS = 'http://www.w3.org/2000/svg';
  const POINT_TO_CSS_PX = 4 / 3;

  // [label, periodX in PDF pt, periodY in PDF pt, kind, strokeWidth pt, path]
  // The geometry is generated reproducibly by scripts/derive-prism-fill-geometry.py.
  const source = [
    ['Fine dots',2.88,5.76,"fill",0,"M0 1.32h0.24v0.72h-0.24z M0.96 4.2h0.72v0.72h-0.72z M2.4 1.32h0.48v0.72h-0.48z",78.24,80.64],
    ['Medium dots',2.88,2.88,"fill",0,"M0 0h0.96v1.32h-0.96z M0 2.76h0.96v0.12h-0.96z M0.96 1.32h1.44v1.44h-1.44z M2.4 0h0.48v1.32h-0.48z M2.4 2.76h0.48v0.12h-0.48z",78.24,80.64],
    ['Checkerboard',5.76,5.76,"fill",0,"M0 1.32h2.4v2.88h-2.4z M2.4 0h2.88v1.32h-2.88z M2.4 4.2h2.88v1.56h-2.88z M5.28 1.32h0.48v2.88h-0.48z",78.24,80.64],
    ['Fine horizontal',0.12,4.32,"fill",0,"M0 2.04h0.12v0.72h-0.12z",78.24,80.64],
    ['Fine vertical',4.32,0.12,"fill",0,"M3.12 0h0.72v0.12h-0.72z",78.24,80.64],
    ['Fine diagonal /',3.6,3.6,"stroke",0.72003,"M-0.72 2.28L2.28 -0.72 M0.84 4.32L4.32 0.84",78.24,80.64],
    ['Fine diagonal \\',3.6,3.6,"stroke",0.72003,"M-0.72 0.48L3.12 4.32 M-0.72 4.08L-0.48 4.32 M1.68 -0.72L4.32 1.92",78.24,80.64],
    ['Fine grid',4.32,4.32,"fill",0,"M0 2.04h4.32v0.72h-4.32z M3.12 0h0.72v4.32h-0.72z",78.24,80.64],
    ['Fine diagonal weave',3.6,3.6,"stroke",0.72003,"M-0.72 2.28L2.28 -0.72 M-0.36 2.16L1.2 3.72 M0.36 -0.72L1.2 0.12 M0.84 4.32L4.32 0.84 M3.24 2.16L4.32 3.24 M3.96 -0.72L4.32 -0.36",78.24,80.64],
    ['Bold diagonal \\',7.2,7.2,"stroke",2.16009,"M-2.16 2.64L4.56 9.36 M0.24 -2.16L9.36 6.96 M7.44 -2.16L9.36 -0.24",78.24,80.64],
    ['Bold diagonal /',7.2,7.2,"stroke",2.16009,"M-2.16 0.12L0.12 -2.16 M-2.16 7.32L7.32 -2.16 M3 9.36L9.36 3",78.24,80.64],
    ['Bold vertical',5.76,0.12,"fill",0,"M3.12 0h2.16v0.12h-2.16z",78.24,80.64],
    ['Bold horizontal',0.12,5.76,"fill",0,"M0 2.04h0.12v2.16h-0.12z",78.24,80.64],
    ['Bold grid',5.76,5.76,"fill",0,"M0 2.04h5.76v2.16h-5.76z M3.12 0h2.16v5.76h-2.16z",78.24,80.64],
    ['Bold diagonal crosshatch',7.2,7.2,"stroke",2.16009,"M-2.16 2.16L2.16 -2.16 M-2.16 3.72L3.48 9.36 M-2.16 9.36L9.36 -2.16 M-0.84 -2.16L9.36 8.04 M5.04 9.36L9.36 5.04 M6.36 -2.16L9.36 0.84",77.76,79.08],
    ['Filled bricks',5.76,5.76,"fill",0,"M0 0h3.84v2.04h-3.84z M0 2.76h0.96v2.16h-0.96z M0 4.2h0.96v0.72h-0.96z M0 5.64h3.84v0.12h-3.84z M1.68 2.76h4.08v2.16h-4.08z M1.68 4.2h4.08v0.72h-4.08z M4.56 0h1.2v2.04h-1.2z M4.56 5.64h1.2v0.12h-1.2z M5.28 0h0.48v2.04h-0.48z M5.28 2.76h0.48v2.16h-0.48z M5.28 4.2h0.48v0.72h-0.48z M5.28 5.64h0.48v0.12h-0.48z",78.24,80.64],
    ['Brick outlines',5.04,4.32,"stroke",0.72003,"M-0.72 0.6L5.76 0.6 M-0.72 2.76L5.76 2.76 M-0.72 4.92L5.76 4.92 M0.24 -0.72L0.24 0.6 M0.24 2.76L0.24 4.92 M3.12 0.6L3.12 2.76 M3.12 4.92L3.12 5.04 M5.28 -0.72L5.28 0.6 M5.28 2.76L5.28 4.92",78.24,80.64],
    ['Fine staggered chevrons',5.76,2.88,"fill",0,"M0 2.04h0.24v0.72h-0.24z M0.24 0h0.72v0.6h-0.72z M0.24 2.76h0.72v0.12h-0.72z M0.96 2.04h0.72v0.72h-0.72z M2.4 0.6h0.72v0.72h-0.72z M3.12 1.32h0.72v0.72h-0.72z M3.84 0.6h0.72v0.72h-0.72z M5.28 2.04h0.48v0.72h-0.48z",78.24,80.64],
    ['Dense brick weave',5.76,2.88,"fill",0,"M0 0.6h1.68v0.72h-1.68z M0.24 0h1.44v0.6h-1.44z M0.24 2.04h5.04v0.72h-5.04z M0.24 2.76h1.44v0.12h-1.44z M1.68 0h0.72v2.88h-0.72z M3.12 0.6h1.44v0.72h-1.44z M3.12 1.32h1.44v0.72h-1.44z M4.56 0h0.72v2.88h-0.72z M5.28 0.6h0.48v0.72h-0.48z",78.24,80.64]
  ];
  const catalog = Object.freeze([
    Object.freeze({value:'solid',label:'No pattern'}),
    ...source.map(([label],index) => Object.freeze({
      value:`prism-${String(index+1).padStart(2,'0')}`,
      label:`${index+1}. ${label}`
    }))
  ]);
  const byCode = new Map(catalog.slice(1).map((entry,index) => [entry.value,source[index]]));
  const normalize = value => byCode.has(value) ? value : 'solid';
  const svgElement = (doc,tag,attrs={}) => {
    const node=doc.createElementNS(NS,tag);
    for(const [key,value] of Object.entries(attrs)){node.setAttribute(key,String(value));}
    return node;
  };
  const safeColor = value => {
    const raw=String(value||'').trim();
    return /^(#[0-9a-f]{3,8}|rgba?\([0-9.,%\s]+\))$/i.test(raw) ? raw : '#000000';
  };
  const tile = code => {
    const [,widthPt,heightPt,kind,strokeWidthPt,path,phaseXPt,phaseYPt]=byCode.get(code);
    const attrs={d:path,fill:kind==='fill'?'#000000':'none'};
    if(kind==='stroke'){
      attrs.stroke='#000000';
      attrs['stroke-width']=strokeWidthPt;
      attrs['stroke-linecap']='butt';
      attrs['stroke-linejoin']='miter';
    }
    return {
      width:widthPt*POINT_TO_CSS_PX,
      height:heightPt*POINT_TO_CSS_PX,
      x:phaseXPt*POINT_TO_CSS_PX,
      y:phaseYPt*POINT_TO_CSS_PX,
      shapes:[{tag:'path',attrs}]
    };
  };
  const paint = (parent,code,color) => {
    const definition=tile(code);
    const group=svgElement(parent.ownerDocument,'g',{transform:`scale(${POINT_TO_CSS_PX})`});
    for(const shape of definition.shapes){
      const attrs={...shape.attrs};
      if(attrs.fill==='#000000'){attrs.fill=color;}
      if(attrs.stroke==='#000000'){attrs.stroke=color;}
      group.appendChild(svgElement(parent.ownerDocument,shape.tag,attrs));
    }
    parent.appendChild(group);
    return definition;
  };

  // IDs are document-global resources; definitions remain inside their owner SVG.
  const idPrefix = Math.random().toString(36).slice(2);
  let nextId=0;
  const ensurePattern = (svg,code,color) => {
    let defs=Array.from(svg.children).find(node=>node.localName==='defs');
    if(!defs){defs=svgElement(svg.ownerDocument,'defs');svg.insertBefore(defs,svg.firstChild);}
    const existing=Array.from(defs.children).find(node=>node.getAttribute('data-graphitix-fill-pattern')===code
      && node.getAttribute('data-graphitix-pattern-color')===color);
    if(existing){return existing.id;}
    const definition=tile(code);
    const pattern=svgElement(svg.ownerDocument,'pattern',{
      id:`graphitix-pattern-${idPrefix}-${++nextId}`,
      patternUnits:'userSpaceOnUse',
      x:definition.x,
      y:definition.y,
      width:definition.width,
      height:definition.height,
      'data-graphitix-fill-pattern':code,
      'data-graphitix-pattern-color':color
    });
    paint(pattern,code,color);
    defs.appendChild(pattern);
    return pattern.id;
  };
  const geometryAttributes=['d','x','y','width','height','rx','ry','cx','cy','r','transform','fill-rule','clip-rule'];
  const copyGeometry = (shape, target, includeTransform = true) => {
    for(const name of geometryAttributes){
      if(!includeTransform && name==='transform'){continue;}
      const value=shape.getAttribute(name);
      if(value!==null){target.setAttribute(name,value);}
    }
  };
  const maskAttribute = 'data-graphitix-pattern-mask';
  const findMask = (svg,overlay) => {
    const id=overlay?.getAttribute(maskAttribute);
    return id ? Array.from(svg.querySelectorAll('mask')).find(mask=>mask.id===id) : null;
  };
  // Exclude the actual stroke footprint, preserving notches, open bar
  // baselines and Histogram's shared separators.
  const createBorderMask = (svg,shape,overlay,border) => {
    const doc=shape.ownerDocument;
    const mask=svgElement(doc,'mask',{
      id:`graphitix-pattern-mask-${idPrefix}-${++nextId}`,
      maskUnits:'objectBoundingBox',
      maskContentUnits:'userSpaceOnUse',
      'mask-type':'luminance'
    });
    const interior=svgElement(doc,shape.localName,{fill:'white',stroke:'none'});
    copyGeometry(shape,interior,false);
    const exclusion=svgElement(doc,border.localName,{fill:'none',stroke:'black'});
    copyGeometry(border,exclusion,false);
    for(const name of ['stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset']){
      const value=border.getAttribute(name);
      if(value!==null){exclusion.setAttribute(name,value);}
    }
    mask.append(interior,exclusion);
    const defs=Array.from(svg.children).find(node=>node.localName==='defs');
    defs.appendChild(mask);
    overlay.setAttribute(maskAttribute,mask.id);
  };
  const syncBorder = (shape,border=shape,svg=shape.ownerSVGElement) => {
    const overlay=shape.nextElementSibling;
    if(!svg || overlay?.getAttribute('data-graphitix-pattern-overlay')!=='1'){return;}
    const mask=findMask(svg,overlay);
    if(!mask){return;}
    const existing=svg.ownerDocument.getElementById(mask.id);
    if(existing && existing!==mask){
      mask.id=`graphitix-pattern-mask-${idPrefix}-${++nextId}`;
      overlay.setAttribute(maskAttribute,mask.id);
    }
    const width=border.getAttribute('stroke')==='none' ? 0
      : Math.max(0,Number(border.getAttribute('stroke-width') ?? 1)||0);
    mask.lastElementChild.setAttribute('stroke-width',String(width));
    if(width>0){overlay.setAttribute('mask',`url(#${mask.id})`);}
    else{overlay.removeAttribute('mask');}
  };
  const apply = (svg,shape,requested,options={}) => {
    if(!svg || !shape || !shape.parentNode){return null;}
    const code=normalize(requested);
    const sibling=shape.nextElementSibling;
    if(sibling?.getAttribute('data-graphitix-pattern-overlay')==='1'){
      findMask(svg,sibling)?.remove();
      sibling.remove();
    }
    if(code==='solid'){return null;}
    const color=safeColor(options.color);
    const ref=ensurePattern(svg,code,color);
    const overlay=svgElement(shape.ownerDocument,shape.localName);
    copyGeometry(shape,overlay);
    overlay.setAttribute('fill',`url(#${ref})`);
    overlay.setAttribute('stroke','none');
    overlay.setAttribute('pointer-events','none');
    overlay.setAttribute('aria-hidden','true');
    overlay.setAttribute('class','graphitix-fill-pattern-overlay');
    overlay.setAttribute('data-graphitix-pattern-overlay','1');
    overlay.setAttribute('data-fill-pattern',code);
    shape.parentNode.insertBefore(overlay,shape.nextSibling);
    const border=options.border === undefined ? shape : options.border;
    if(border && border.hasAttribute('stroke')){
      createBorderMask(svg,shape,overlay,border);
      syncBorder(shape,border,svg);
    }
    return overlay;
  };
  const preview = (requested,fillColor,patternColor='#000000') => {
    const code=normalize(requested);
    const documentFill=safeColor(fillColor || '#aaaaaa');
    const inkColor=safeColor(patternColor);
    const attrs=entry=>Object.entries(entry).map(([key,value])=>
      ` ${key}="${String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"`).join('');
    let pattern='';
    if(code!=='solid'){
      const def=tile(code);
      const shapes=def.shapes.map(shape=>{
        const props={...shape.attrs};
        if(props.fill==='#000000'){props.fill=inkColor;}
        if(props.stroke==='#000000'){props.stroke=inkColor;}
        return `<${shape.tag}${attrs(props)}/>`;
      }).join('');
      pattern=`<defs><pattern id="p" x="${def.x}" y="${def.y}" width="${def.width}" height="${def.height}" patternUnits="userSpaceOnUse"><g transform="scale(${POINT_TO_CSS_PX})">${shapes}</g></pattern></defs>`;
    }
    const svg=`<svg xmlns="${NS}" width="60" height="24" viewBox="0 0 60 24">${pattern}<rect width="60" height="24" fill="${documentFill}"/>${pattern?'<rect width="60" height="24" fill="url(#p)"/>':''}</svg>`;
    const encoded=encodeURIComponent(svg).replace(/[()]/g,char => char==='('?'%28':'%29');
    return `url("data:image/svg+xml,${encoded}")`;
  };
  Shared.fillPatterns=Object.freeze({catalog,normalize,apply,preview,syncBorder});
  if(typeof module!=='undefined'&&module.exports){module.exports=Shared.fillPatterns;}
})(typeof window!=='undefined'?window:globalThis);
