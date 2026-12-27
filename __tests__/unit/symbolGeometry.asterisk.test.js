const geometry = require('../../js/shared/symbolGeometry.js');

test.each([0.5, 3, 10])('asterisk uses one closed eight-arm outline in SVG and Canvas at radius %s', radius => {
  const commands = [];
  const ctx = {
    moveTo: (x,y) => commands.push(['M',x,y]),
    lineTo: (x,y) => commands.push(['L',x,y]),
    closePath: () => commands.push(['Z'])
  };
  geometry.appendAsteriskPath(ctx, 10, 20, radius);
  expect(commands).toHaveLength(25);
  expect(geometry.asteriskPath(10,20,radius)).toBe(commands.map(cmd => cmd.join(' ')).join(' '));
  const vertices = commands.slice(0,-1).map(([,x,y])=>Math.hypot(x-10,y-20));
  for(let i=0;i<8;i++){
    expect(vertices[i*3]).toBeCloseTo(radius,10);
    expect(vertices[i*3+1]).toBeCloseTo(radius,10);
    expect(vertices[i*3+2]).toBeLessThan(radius);
  }
  expect(geometry.asteriskPath(10,20,radius)).not.toMatch(/NaN|Infinity/);
});

describe('shared fixed physical XY marker geometry',()=>{
  const shapes=['circle','square','triangle','triangle-down','diamond','cross','plus','star','asterisk'];
  test.each(shapes)('%s uses the same physical extent in SVG and canvas',shape=>{
    for(const radius of [0.125,2.88,5.76,9.6]){
      const fixed={fixed:true};
      const svg=geometry.xyMarkerGeometry(shape,radius,fixed);
      expect(geometry.xyMarkerGeometry(shape,radius,{...fixed,profile:'canvas'})).toEqual(svg);
      const points=svg.kind==='polygon'?svg.points:[[-svg.radius,-svg.radius],[svg.radius,svg.radius]];
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      expect(Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))).toBeCloseTo(radius*2,12);
      expect(geometry.fixedMarkerHalfExtent(shape,radius)).toBeCloseTo(Math.max(...points.flatMap(p=>p.map(Math.abs))),12);
      const commands=[];
      geometry.appendXYMarkerPath({
        moveTo:(...args)=>commands.push(['M',...args]),lineTo:(...args)=>commands.push(['L',...args]),
        arc:(...args)=>commands.push(['A',...args]),rect:(...args)=>commands.push(['R',...args]),
        closePath:()=>commands.push(['Z'])
      },shape,10,20,radius,{...fixed,profile:'canvas'});
      const attrs={};
      const doc={createElementNS:(_ns,tag)=>({tag,setAttribute:(k,v)=>{attrs[k]=v;}})};
      const node=geometry.createXYMarkerNode(doc,shape,10,20,radius,fixed);
      if(node.tag==='circle'){
        expect(commands).toEqual([['M',10+radius,20],['A',10,20,radius,0,Math.PI*2]]);
        expect(attrs).toEqual({cx:'10',cy:'20',r:String(radius)});
      }else if(node.tag==='rect'){
        expect(commands).toEqual([['R',10-radius,20-radius,2*radius,2*radius]]);
        expect(Number(attrs.width)).toBe(2*radius);
      }else expect(attrs.d).toBe(commands.map(cmd=>cmd.join(' ')).join(' '));
    }
  });
  test('legacy shape and backend minima are not reinterpreted',()=>{
    expect(geometry.xyMarkerGeometry('square',0.5).radius).toBe(1);
    expect(geometry.xyMarkerGeometry('square',0.5,{profile:'canvas'}).radius).toBe(0.5);
    expect(geometry.xyMarkerGeometry('diamond',3).points[1][0]).toBe(3*Math.SQRT2);
    expect(geometry.xyMarkerGeometry('diamond',3,{fixed:true}).points[1][0]).toBe(3);
    expect(geometry.normalizeSizePolicy(undefined)).toBeNull();
    expect(geometry.resolveXYRadius('',3)).toBe(3);
    expect(geometry.resolveXYRadius(0,3)).toBe(0);
  });
});
