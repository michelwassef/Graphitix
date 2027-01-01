'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {findTrackedNativeFixtures}=require('./check-no-private-prism-files.cjs');

test('privacy gate rejects native fixtures in the current tracked tree',()=>{
  assert.deepEqual(findTrackedNativeFixtures([
    'nested/synthetic.PRISM',
    'nested/synthetic.pzfx',
    'nested/ordinary.json'
  ]),['nested/synthetic.PRISM','nested/synthetic.pzfx']);
});

test('privacy gate allows a native fixture removed from the current tracked tree',()=>{
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'graphitix-privacy-current-tree-'));
  const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe'});
  try{
    git('init','-q');
    git('config','user.email','synthetic@example.invalid');
    git('config','user.name','Synthetic fixture test');
    fs.mkdirSync(path.join(cwd,'nested'));
    fs.writeFileSync(path.join(cwd,'nested','synthetic.PRISM'),'synthetic test bytes');
    git('add','.');
    git('commit','-qm','Add synthetic native fixture');
    git('rm','nested/synthetic.PRISM');
    git('commit','-qm','Remove synthetic native fixture');
    const tracked=git('ls-files','-z').toString().split('\0').filter(Boolean);
    assert.deepEqual(findTrackedNativeFixtures(tracked),[]);
  }finally{fs.rmSync(cwd,{recursive:true,force:true});}
});
