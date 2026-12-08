'use strict';
const path=require('node:path');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');

const root=process.env.GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES;
const read=(page,type)=>page.evaluate(type=>{
  const tab=Main.session.getActiveTab();
  const axis=Components[type].getPayload({tabId:tab.id}).config.axis;
  const svg=document.querySelector('#'+type+'Plot svg[data-cartesian-axis-length-x]');
  const lines=[...svg.querySelectorAll('[data-layer="axis-reference-lines"] line')].map(node=>({
    color:node.getAttribute('stroke'),opacity:Number(node.getAttribute('opacity')??node.getAttribute('stroke-opacity')??1),
    dash:node.getAttribute('stroke-dasharray'),
    vertical:node.getAttribute('x1')===node.getAttribute('x2')
  }));
  const marks=axis.additionalTicks||{x:axis.additionalTicksX,y:axis.additionalTicksY};
  return {marks,lines,shades:svg.querySelectorAll('[data-axis-shade="x"]').length};
},type);

for(const [folder,file,type,title,expected,shade] of [
  ['drug-response','drug-response.prism','scatter','Transform of Data 1',[],0],
  ['mitotic-index','mitotic-index.prism','line','Mitotic Index',[18,30],1],
  ['mitotic-index','mitotic-index-no-extra-lines.prism','line','Mitotic Index',[],1],
  ['mitotic-index','mitotic-index-nofillshade.prism','line','Mitotic Index',[18,30],0],
  ['mitotic-index','mitotic-index-axes-black.prism','line','Mitotic Index',[18,30],1]
]){
  test(file+' preserves only requested axis reference lines',async({page,browser,baseURL},testInfo)=>{
    const source=root&&path.join(root,folder,file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External controlled Prism fixture required.');
    test.setTimeout(120000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await waitForDocumentOpenComplete(page);
    const activate=async p=>{
      const target=p.locator('.workspace-tab').filter({hasText:title});
      await expect(target).toHaveCount(1,{timeout:30000});
      await target.click();
      const id=await target.getAttribute('data-tab-id');
      expect(id).toBeTruthy();
      await waitForOwnerReady(p,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    };
    await activate(page);
    const actual=await read(page,type);
    expect((actual.marks.x||[]).filter(m=>m.showLine).map(m=>m.value)).toEqual(expected);
    expect((actual.marks.y||[]).filter(m=>m.showLine)).toEqual([]);
    expect(actual.lines).toHaveLength(expected.length);
    for(const line of actual.lines){
      expect(line.vertical).toBe(true);
      expect(line.color).toBe(file.includes('axes-black')?'#000000':'#000080');
      expect(line.opacity).toBe(1);
      expect(line.dash).toBeTruthy();
    }
    expect(actual.shades).toBe(shade);
    await page.screenshot({path:testInfo.outputPath('import.png')});
    // Reopening uses ordinary archived marks, not the native source decoder.
    if(!['drug-response.prism','mitotic-index.prism'].includes(file))return;
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await activate(reopened);
      expect(await read(reopened,type)).toEqual(actual);
    }finally{await context.close();}
  });
}
