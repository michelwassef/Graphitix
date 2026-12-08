const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { activateToolbarSection } = require('../helpers/uiDriver');

for (const type of ['box','scatter','line']) {
  test(type+' summary dialog is compact, owner-neutral and responsive', async ({page},testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({width:1280,height:800});
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true});
    const snapshot = () => page.evaluate(() => {
      const t=Main.session.getActiveTab();
      return {id:t.id,count:Main.session.workspaceState.tabs.length,
        payload:Components[t.type].getPayload({tabId:t.id})};
    });
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
    await activateToolbarSection(page,type,'Data');
    const before=await snapshot();
    const root=page.locator('#'+type+'Page:not([hidden])');
    await root.getByRole('button',{name:'Summary data',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Summary table',exact:true});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('group',{name:'Summary format'})).toBeVisible();
    await expect(dialog.getByRole('group',{name:'Table structure'})).toBeVisible();
    await expect(dialog.getByRole('combobox',{name:'Estimate'})).toHaveValue('mean');
    await expect(dialog.getByRole('combobox',{name:'Uncertainty'})).toHaveValue('sd');
    await expect(dialog.getByRole('checkbox',{name:'Include sample size (N)'})).toBeChecked();
    if(type==='box'){
      await dialog.getByRole('combobox',{name:'Table layout'}).selectOption('grouped');
      await expect(dialog.getByRole('spinbutton',{name:'Groups',exact:true})).toBeVisible();
      await expect(dialog.getByRole('spinbutton',{name:'Conditions per group'})).toBeVisible();
      await expect(dialog.getByRole('spinbutton',{name:'Data rows'})).toBeHidden();
    }else{
      await expect(dialog.getByRole('spinbutton',{name:'Data rows'})).toBeVisible();
      await expect(dialog.getByRole('combobox',{name:'Graph type'})).toBeHidden();
      if(type==='line') await expect(dialog.getByRole('combobox',{name:'Table layout'})).toBeHidden();
    }
    await dialog.getByRole('combobox',{name:'Estimate'}).selectOption('median');
    await dialog.getByRole('combobox',{name:'Uncertainty'}).selectOption('se-median');
    const assertGeometry=async()=>{
      const geometry=await dialog.evaluate(node=>{
        const box=node.getBoundingClientRect();
        const fields=[...node.querySelectorAll('.summary-dialog-field:not([hidden])')].filter(n=>n.getClientRects().length);
        return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,
          width:innerWidth,height:innerHeight,
          contained:fields.every(field=>{
            const f=field.getBoundingClientRect(),c=field.querySelector('input,select').getBoundingClientRect();
            return c.left>=f.left-1&&c.right<=f.right+1&&c.top>=f.top-1&&c.bottom<=f.bottom+1;
          }),overflow:node.scrollWidth-node.clientWidth};
      });
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.width);
      expect(geometry.top).toBeGreaterThanOrEqual(0);
      expect(geometry.bottom).toBeLessThanOrEqual(geometry.height);
      expect(geometry.contained).toBe(true);
      expect(geometry.overflow).toBeLessThanOrEqual(1);
    };
    await assertGeometry();
    await dialog.screenshot({path:testInfo.outputPath(type+'-dialog.png')});
    await page.setViewportSize({width:340,height:650});
    await assertGeometry();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(dialog).toBeHidden();
    // The setup draft must not write to the source graph.
    const after=await snapshot();
    expect(after.id).toBe(before.id);
    expect(after.count).toBe(before.count);
    expect(after.payload.data).toEqual(before.payload.data);
    expect(after.payload.config.inputData).toEqual(before.payload.config.inputData);
  });
}
