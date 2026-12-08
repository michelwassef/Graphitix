'use strict';
// Corpus-level codec audit, not a mounted UI or native Prism certification.
// Usage: node scripts/audit-prism-combined-text-write.cjs OUTPUT_DIR CORPUS_DIR...
// Reports each unique native graph, including unreadable/unqualified fields
// and failed batches. Never edits source specimens.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
global.Shared = {};
global.pako = require('../libs/pako.min.js');
const JSZip = require('../libs/jszip.min.js');
for (const name of ['prismBinary','prismCapabilities','prismCodec','prismDerivedHeatmap']) require('../js/shared/'+name+'.js');
const {prismBinary:reader,prismCodec:codec,prismCapabilities:capabilities,prismDerivedHeatmap} = global.Shared;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const base = '/payload/config/';
const roles = ['graphTitle','xTitle','yTitle'];
const [output,...roots] = process.argv.slice(2);
if (!output || !roots.length) throw new Error('Provide a report directory and one or more corpus directories.');
const specs = [
  ['fontWeight', value => String(value) === '700' ? '400' : '700'],
  ['fontStyle', value => value === 'italic' ? 'normal' : 'italic'],
  ['fill', value => value === '#123456' ? '#a02070' : '#123456'],
  ['fontSize', value => value === '16pt' ? '12pt' : '16pt']
];
async function correlationHeatmapIds(zip,document) {
  const readJson=async name=>zip.file(name)?JSON.parse(await zip.file(name).async('string')):null;
  const analysisIds=document.sheets?.analyses||[];
  const sheets=await Promise.all(analysisIds.map(id=>readJson('analyses/'+id+'/sheet.json')));
  if(!sheets.some(sheet=>sheet?.analysisClass==='CORRELATION')) return new Set();
  const graphs=(await Promise.all((document.sheets?.graphs||[]).map(id=>readJson('graphs/'+id+'/sheet.json')))).filter(Boolean);
  const sourceSheets=new Map(await Promise.all((document.sheets?.data||[]).map(async id=>[id,await readJson('data/sheets/'+id+'/sheet.json')])));
  const derived=await prismDerivedHeatmap.discover({document,graphs,sourceSheets,readJson,
    titleForSet:async id=>(await readJson('data/sets/'+id+'.json'))?.title});
  return new Set(derived.map(view=>view.graphId));
}

async function audit() {
  await fs.mkdir(output,{recursive:true});
  const seen = new Set(), witnesses = new Set(), cases = [], skipped = [], errors = [];
  let archives = 0, graphOccurrences = 0;
  for (const root of roots) {
    for (const name of (await fs.readdir(root,{recursive:true})).filter(n=>n.toLowerCase().endsWith('.prism')).sort()) {
      const file = path.resolve(root,name);
      try {
        const source = await fs.readFile(file), zip = await JSZip.loadAsync(source);
        const doc = JSON.parse(await zip.file('document.json').async('string'));
        archives++;
        const heatmapIds=await correlationHeatmapIds(zip,doc);
        const fontFile = zip.file('misc/used_fonts.bin');
        const fontTable = fontFile ? reader.parseFontTable(await fontFile.async('uint8array')) : null;
        for (const [ordinal,graphId] of (doc.sheets?.graphs || []).entries()) {
          const member = 'graphs/'+graphId+'/data.bin', entry = zip.file(member);
          if (!entry) { skipped.push({file,graphId,reason:'no-classic-binary'}); continue; }
          const binary = await entry.async('uint8array'), outer = reader.parseOuter(binary);
          graphOccurrences++;
          if (!outer) { skipped.push({file,graphId,reason:'unrecognized-binary'}); continue; }
          // Include the font directory because text references are document-scoped.
          const identity = hash(binary)+':'+JSON.stringify(fontTable?.fonts || []);
          if (seen.has(identity)) continue;
          seen.add(identity);
          if(heatmapIds.has(String(graphId))){
            cases.push({file,graphId,ordinal:ordinal+1,family:'heatmap',status:'not-applicable',
              reason:'Importer maps this graph to the ordinary correlation Heatmap owner, not a Cartesian axis owner.',
              unavailable:[],attempted:[],stages:[],flags:[]});
            continue;
          }
          const texts = reader.extractTexts(outer).titleTextObjects;
          const family = reader.extractGraphFamilyEvidence(outer).family;
          const options = {fontTable,component:family==='series'?'scatter':family==='pie'?'pie':'box',sourceFormat:'prism'};
          const groups = new Map(), unavailable = [], flags = [];
          function add(field, next) {
            const route = capabilities.classifyPath(field);
            assert.ok(route,field);
            const baseline = codec[route.baselineReader](binary,field,options);
            if (!baseline.found) { unavailable.push(field); return; }
            const value = next(baseline.value);
            if (value == null || value === baseline.value) return;
            if (!groups.has(route.writer)) groups.set(route.writer,[]);
            groups.get(route.writer).push({path:field,baseline:baseline.value,value});
          }
          for (let i=0;i<texts.length;i++) {
            const item = texts[i];
            if (!item) continue;
            flags.push(item.objectFlags.toString(16));
            if(item.runs.length>1){
              // A mixed title's ordinary projection retains inline runs.
              // Do not masquerade a first-run baseline as a uniform style.
              for(let j=0;j<item.activeTextRunCount;j++){
                for(const [field,next] of specs) add(base+'fontStyles/'+roles[i]+'/inlineSegments/'+j+'/style/'+field,next);
              }
            }else{
              for (const [field,next] of specs) add(base+'fontStyles/'+roles[i]+'/'+field,next);
            }
          }
          for (const axis of ['x','y']) {
            for (const [field,next] of specs) add(base+'fontStyles/'+axis+'Tick/'+field,next);
            const suffix=axis.toUpperCase();
            const ticks=reader.extractAxisMinorTicks(outer)?.[axis==='x'?'x':'primaryY'];
            const segment=reader.axisSegmentsByRole(outer)?.get(axis==='x'?0:3);
            // Categorical axes do not offer ordinary numeric minor ticks.
            if (segment && (new DataView(binary.buffer,binary.byteOffset,binary.byteLength).getUint16(segment.start+26,true)&0x200)) continue;
            add(base+'axis/minorTicks'+suffix,v=>!v);
            if(ticks && !ticks.enabled){
              add(base+'axis/minorTickSubdivisions'+suffix,()=>1);
              add(base+'axis/minorTickSpacing'+suffix,()=> 'equal');
            }
          }
          add(base+'axis/color',v=>v==='#102030'?'#906040':'#102030');
          add(base+'axis/strokeWidth',v=>Math.abs(v-2.8744)<0.001?1.9168:2.8744);
          const row = {file,graphId,ordinal:ordinal+1,family,flags,unavailable,
            attempted:[...groups.values()].flat().map(edit=>edit.path),stages:[],status:'not-tested'};
          let current = binary;
          const stageReadback = new Map();
          // Use the registry's actual stage ordering, preserving coupled edits.
          for (const writer of new Set(capabilities.contract.fields.map(field=>field.writer))) {
            const edits = groups.get(writer);
            if (!edits?.length) continue;
            try {
              const patch = codec[writer](current,edits,options);
              const replay = edits.map(edit=>{
                const route=capabilities.classifyPath(edit.path);
                const baseline=codec[route.baselineReader](patch.after,edit.path,options);
                assert.ok(baseline.found,'Missing readback '+edit.path);
                stageReadback.set(edit.path,baseline.value);
                return {...edit,baseline:baseline.value};
              });
              assert.deepEqual(codec[writer](patch.after,replay,options).after,patch.after,'Non-idempotent '+writer);
              row.stages.push({writer,status:'pass',fields:edits.map(edit=>edit.path)});
              current=patch.after;
            } catch(error) {
              // No partial result is exported as a successful combined batch.
              row.stages.push({writer,status:'fail',fields:edits.map(edit=>edit.path),reason:error.message,
                isolatedFailures:edits.flatMap(edit=>{
                  try {codec[writer](current,[edit],options);return [];}
                  catch(err){return [{path:edit.path,reason:err.message}];}
                })});
            }
          }
          if (row.stages.length && row.stages.every(stage=>stage.status==='pass')) {
            const changed = [...stageReadback].flatMap(([field,expected])=>{
              const route = capabilities.classifyPath(field);
              const actual = codec[route.baselineReader](current,field,options);
              return actual.found && JSON.stringify(actual.value)===JSON.stringify(expected)
                ? [] : [field];
            });
            if (changed.length) row.stages.push({writer:'final-readback',status:'fail',
              fields:changed,reason:'Later stage changed an earlier field.'});
          }
          if (row.stages.length) row.status=row.stages.some(stage=>stage.status==='fail')?'blocked':'pass';
          cases.push(row);
          // Keep one real archive per previously rejected flag profile for
          // independent native inspection of the title-only inverse.
          for (const [i,item] of texts.entries()) {
            if (!item || !item.visible || ![0xc400,0x8002,0xc002,0x8600,0x8402].includes(item.objectFlags)) continue;
            const key=item.objectFlags.toString(16)+'-'+reader.locateTitleTextLayout(outer,item)?.record.type.toString(16);
            if (witnesses.has(key)) continue;
            const editPath=base+'fontStyles/'+roles[i]+'/fontWeight';
            const baseline=codec.readTextBaseline(binary,editPath,options);
            if (!baseline.found) continue;
            const edit={path:editPath,baseline:baseline.value,value:baseline.value==='700'?'400':'700'};
            try {
              const patched=codec.patchTextFields(binary,[edit],options).after;
              const candidate=await JSZip.loadAsync(source);
              candidate.file(member,patched);
              const target=path.resolve(output,'title-'+key+'.prism');
              await fs.writeFile(target,await candidate.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
              row.witnesses=(row.witnesses||[]).concat({key,target,source:file,ordinal:ordinal+1,member,edit});
              witnesses.add(key);
            } catch(error) { row.witnessError=error.message; }
          }
        }
      } catch(error) { errors.push({file,reason:error.message}); }
    }
  }
  const summary={archives,graphOccurrences,uniqueClassicGraphs:seen.size,
    passed:cases.filter(row=>row.status==='pass').length,blocked:cases.filter(row=>row.status==='blocked').length,
    notTested:cases.filter(row=>row.status==='not-tested').length,
    notApplicable:cases.filter(row=>row.status==='not-applicable').length,skipped:skipped.length,errors:errors.length,
    nativeWitnesses:witnesses.size,
    passedWithUnavailable:cases.filter(row=>row.status==='pass'&&row.unavailable.length).length,
    unavailableByField:Object.fromEntries([...new Set(cases.flatMap(row=>row.unavailable))].sort()
      .map(field=>[field,cases.filter(row=>row.unavailable.includes(field)).length]))};
  await fs.writeFile(path.join(output,'combined-text-write.json'),JSON.stringify({summary,cases,skipped,errors},null,2));
  console.log(JSON.stringify(summary,null,2));
}
audit().catch(error=>{console.error(error);process.exitCode=1;});
