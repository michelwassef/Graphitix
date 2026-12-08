'use strict';
const path=require('node:path');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');

const root=process.env.GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES;
const read=(page,type,axis)=>page.evaluate(({type,axis})=>{
  const tab=Main.session.getActiveTab();
  const cfg=Components[type].getPayload({tabId:tab.id}).config.axis;
  const suffix=axis.toUpperCase();
  const svg=document.querySelector('#'+type+'Plot svg[data-cartesian-axis-length-x]');
  const nodes=[...svg.querySelectorAll('[data-axis-minor-tick="'+axis+'"]')];
  const positions=nodes.map(n=>Number(n.getAttribute(axis==='x'?'x1':'y1')));
  const length=Number(svg.getAttribute('data-cartesian-axis-length-'+axis));
  const field=name=>type==='box'?cfg[name]?.[axis]:cfg[name+suffix];
  return {enabled:field('minorTicks'),count:field('minorTickSubdivisions'),
    spacing:field('minorTickSpacing'),positions,length,
    xLog:cfg.logEnabledX,notation:field('notation')};
},{type,axis});

for(const item of [
  {folder:'drug-response',file:'drug-response.prism',type:'scatter',title:'Transform of Data 1',axis:'x',count:8,intervals:7,spacing:'logarithmic'},
  {folder:'mitotic-index',file:'mitotic-index.prism',type:'line',title:'Mitotic Index',axis:'y',count:4,intervals:5,spacing:'equal'},
  ...['prism','pzfx'].map(ext=>({folder:'Logarithmic axis',file:'logarithmic-axis.'+ext,type:'box',title:'Logarithmic axis',axis:'y',count:8,intervals:4,spacing:'logarithmic'}))
]){
  test(item.file+' maps minor tick geometry to ordinary editable state',async({page,browser,baseURL},testInfo)=>{
    const source=root&&path.join(root,item.folder,item.file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External controlled Prism fixture required.');
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await waitForDocumentOpenComplete(page);
    const activate=async p=>{
      const target=p.locator('.workspace-tab').filter({hasText:item.title});
      await expect(target).toHaveCount(1,{timeout:30000});
      await target.click();
      const id=await target.getAttribute('data-tab-id');
      expect(id).toBeTruthy();
      await waitForOwnerReady(p,{type:item.type,expectedTabId:id,requireIdle:true,requirePublished:true});
    };
    const check=actual=>{
      expect(actual).toMatchObject({enabled:true,count:item.count,spacing:item.spacing});
      if(item.type==='scatter')expect(actual).toMatchObject({xLog:false,notation:'power10'});
      expect(actual.positions).toHaveLength(item.count*item.intervals);
      const positions=actual.positions.map(v=>item.axis==='x'?v:-v).sort((a,b)=>a-b);
      const fractions=Array.from({length:item.intervals},(_,i)=>Array.from({length:item.count},(_,j)=>
        (i+(item.spacing==='logarithmic'?Math.log10(j+2):(j+1)/(item.count+1)))/item.intervals)).flat();
      const start=positions[0]-fractions[0]*actual.length;
      positions.forEach((v,i)=>expect(Math.abs(v-(start+fractions[i]*actual.length))).toBeLessThan(0.1));
    };
    await activate(page);
    const actual=await read(page,item.type,item.axis);
    check(actual);
    await page.screenshot({path:testInfo.outputPath('import.png')});
    await page.locator('#'+item.type+'Page:not([hidden]) [data-axis-control="1"][data-axis-key="'+item.axis+'"]').first().dispatchEvent('click');
    await expect(page.getByRole('combobox',{name:'Minor tick spacing'})).toHaveValue(item.spacing);
    await page.screenshot({path:testInfo.outputPath('axis-controls.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:item.type});
      await waitForDocumentOpenComplete(reopened);
      await activate(reopened);
      check(await read(reopened,item.type,item.axis));
    }finally{await context.close();}
  });
}
