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
