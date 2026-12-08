'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {assertNoReachableNativeFixtureHistory}=require('./check-no-private-prism-files.cjs');

test('privacy gate checks reachable history, including deleted mixed-case nested fixtures',()=>{
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'graphitix-privacy-'));
  const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe'});
  try{
    git('init','-q');
    git('config','user.email','synthetic@example.invalid');
    git('config','user.name','Synthetic fixture test');
    git('commit','--allow-empty','-qm','Initial');
    assert.doesNotThrow(()=>assertNoReachableNativeFixtureHistory(cwd));
    const cleanRef=git('rev-parse','HEAD').toString().trim();
    fs.mkdirSync(path.join(cwd,'nested'));
    fs.writeFileSync(path.join(cwd,'nested','synthetic.PRISM'),'synthetic non-native test bytes');
    git('add','.');git('commit','-qm','Synthetic fixture');
    assert.throws(()=>assertNoReachableNativeFixtureHistory(cwd),/Reachable Git history/);
    git('rm','nested/synthetic.PRISM');git('commit','-qm','Remove fixture');
    assert.throws(()=>assertNoReachableNativeFixtureHistory(cwd),/Reachable Git history/);
    assert.doesNotThrow(()=>assertNoReachableNativeFixtureHistory(cwd,cleanRef));
  }finally{fs.rmSync(cwd,{recursive:true,force:true});}
});


test('privacy gate rejects shallow history rather than certifying an incomplete checkout', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-privacy-shallow-'));
  const source = path.join(temp, 'source');
  const clone = path.join(temp, 'clone');
  try {
    fs.mkdirSync(source);
    const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
    git('init', '-q');
    git('config', 'user.email', 'synthetic@example.invalid');
    git('config', 'user.name', 'Synthetic fixture test');
    git('commit', '--allow-empty', '-qm', 'Initial');
    git('commit', '--allow-empty', '-qm', 'Second');
    execFileSync('git', ['clone', '--quiet', '--depth=1', require('node:url').pathToFileURL(source).href, clone], { stdio: 'pipe' });
    assert.throws(() => assertNoReachableNativeFixtureHistory(clone), /Complete Git history/);
    execFileSync('git', ['-C', clone, 'fetch', '--unshallow'], { stdio: 'pipe' });
    assert.doesNotThrow(() => assertNoReachableNativeFixtureHistory(clone));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
