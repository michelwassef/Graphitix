const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

test('marker shape hover and selection rings fit inside the shared picker scrollport', async ({page},testInfo) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1024,height:768});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.Shared?.openColorPicker==='function');
  await page.evaluate(()=>{
    const {Shared}=window;
    Shared.openColorPicker({left:8,top:8,color:'#000000',shapePicker:{
      value:'circle',options:Shared.getShapePickerOptions(),onChange(){}
    }});
  });
  const picker=page.getByRole('dialog',{name:'Color picker'});
  const row=picker.getByRole('radiogroup',{name:'Marker shape'});
  const options=row.locator('.shared-color-picker__shape-option');
  await expect(row).toBeVisible();
  expect(await options.count()).toBeGreaterThan(1);

  async function checkRing(option, edge) {
    await row.evaluate((node,edge)=>{node.scrollLeft=edge==='start'?0:node.scrollWidth;},edge);
    await option.hover();
    await expect.poll(()=>option.evaluate(node=>getComputedStyle(node).boxShadow)).not.toBe('none');
    const clearance=await option.evaluate(node=>{
      const row=node.parentElement;
      const r=row.getBoundingClientRect(), b=node.getBoundingClientRect();
      return {top:b.top-r.top-row.clientTop,left:b.left-r.left-row.clientLeft,
        right:r.left+row.clientLeft+row.clientWidth-b.right,
        bottom:r.top+row.clientTop+row.clientHeight-b.bottom};
    });
    for(const [side,value] of Object.entries(clearance)){
      expect(value,side+' ring clearance').toBeGreaterThanOrEqual(1);
    }
  }

  await checkRing(options.first(),'start');
  await checkRing(options.last(),'end');
  await picker.screenshot({path:testInfo.outputPath('shape-hover.png')});
  await options.last().click();
  await expect(options.last()).toHaveClass(/--selected/);
  // Pointer-focused controls intentionally suppress focus shadows. Check the
  // selected ring independently of that existing input-modality policy.
  await picker.evaluate(node=>node.focus({preventScroll:true}));
  await checkRing(options.last(),'end');
  await picker.screenshot({path:testInfo.outputPath('shape-selected.png')});

  // A genuinely narrow viewport must retain the gutter at both scroll ends.
  await page.setViewportSize({width:250,height:768});
  await expect.poll(()=>row.evaluate(node=>node.scrollWidth>node.clientWidth)).toBe(true);
  await checkRing(options.first(),'start');
  await checkRing(options.last(),'end');
  await picker.screenshot({path:testInfo.outputPath('shape-narrow.png')});
});
