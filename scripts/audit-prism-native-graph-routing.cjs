#!/usr/bin/env node
'use strict';
// E1 graph-type audit from native graph UUIDs and the shipping Prism importer.
// This is not a native-image comparison, graph-rendering or statistics test.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('../libs/jszip.min.js');
const prismBinary = require('../js/shared/prismBinary.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

const [atlasRoot, outputDirectory] = process.argv.slice(2);
if(!atlasRoot || !outputDirectory){
  throw new Error('Usage: node scripts/audit-prism-native-graph-routing.cjs <extracted-atlas-root> <output-directory>');
}
const csvCell = value => `"${String(value ?? '').replace(/"/g,'""')}"`;
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function sources(){
  const results = [];
  for(const [parent, target] of [['seeds','baseline.prism'], ['variants','project.prism']]){
    const root = path.join(atlasRoot,parent);
    for(const entry of await fs.readdir(root,{withFileTypes:true})){
      if(!entry.isDirectory()) continue;
      const relative = path.posix.join(parent,entry.name,target);
      try{
        await fs.access(path.join(atlasRoot,relative));
        results.push(relative);
      }catch(error){
        if(error.code !== 'ENOENT') throw error;
      }
    }
  }
  return results.sort();
}

async function main(){
  const files = await sources();
  const rows = [];
  const failures = [];
  for(const relative of files){
    const filename = path.join(atlasRoot,relative);
    const bytes = await fs.readFile(filename);
    const fingerprint = sha256(bytes);
    const {result,errors} = await inspectFile(filename);
    if(errors.length || !result){
      failures.push({project:relative,sha256:fingerprint,
        error:errors.map(e=>e.message).join('; ') || 'No inspection result'});
      continue;
    }
    const archive = await JSZip.loadAsync(bytes);
    const native = new Map();
    for(const key of Object.keys(archive.files)){
      const match = /^graphs\/([^/]+)\/data\.bin$/.exec(key);
      if(!match) continue;
      const binary = await archive.file(key).async('uint8array');
      const parsed = prismBinary.parseOuter(binary);
      if(!parsed) continue;
      const record = parsed.records.find(item=>item.type===0x0013 && item.size===48);
      const view = new DataView(binary.buffer,binary.byteOffset,binary.byteLength);
      const signature = record
        ? [14,38,40,42].map(offset=>view.getUint16(record.start+offset,true)).join(':') : '';
      const evidence = prismBinary.extractGraphFamilyEvidence(parsed);
      native.set(match[1],{signature,family:evidence?.family||'',
        confidence:evidence?.confidence||'',header:evidence?.evidence?.header||null,
        plotCount:evidence?.evidence?.plotCount??null});
    }
    for(const graph of (result.prismImportViews||[]).filter(view=>view.graphId)){
      const evidence = native.get(graph.graphId) || {};
      const meta = graph.prismMeta || {};
      const active = meta.supported !== false;
      const source = meta.graphTypeSource || '';
      // A Graphitix destination is not evidence of Prism-native type fidelity.
      const certainty = !active ? 'blocked'
        : source === 'pcff-record' ? 'typed-native-family'
        : source === 'recomputed-analysis-source' ? 'recomputed-validated-family'
        : source === 'series-connections' ? 'line-vs-points-only'
        : 'unverified-or-source-table-fallback';
      rows.push({project:relative,project_sha256:fingerprint,
        graph_uuid:graph.graphId,source_table_uuid:graph.tableId||'',
        native_family_candidate:evidence.family||'',
        native_family_confidence:evidence.confidence||'',
        native_signature:evidence.signature||'',
        native_header_codes:(evidence.header?.familyCodes||[]).join(':'),
        native_header_flags:evidence.header?.flags??'',
        native_plot_count:evidence.plotCount??'',
        source_table_format:meta.tableType||'',
        graphitix_component:meta.component||'',graphitix_mode:meta.graphType||'',
        mapping_origin:source,supported_at_E1:active,
        mapping_certainty:certainty,unsupported_reason:meta.unsupportedReason||'',
        E2_render:'NOT_TESTED',E3_native_parity:'NOT_TESTED',E4_reopen:'NOT_TESTED'});
    }
  }
  await fs.mkdir(outputDirectory,{recursive:true});
  const columns = ['project','project_sha256','graph_uuid','source_table_uuid',
    'native_family_candidate','native_family_confidence','native_signature',
    'native_header_codes','native_header_flags','native_plot_count',
    'source_table_format','graphitix_component','graphitix_mode','mapping_origin',
    'supported_at_E1','mapping_certainty','unsupported_reason',
    'E2_render','E3_native_parity','E4_reopen'];
  const csv = [columns.map(csvCell).join(','), ...rows.map(row=>columns.map(k=>csvCell(row[k])).join(','))].join('\n')+'\n';
  await fs.writeFile(path.join(outputDirectory,'native-graph-type-routing.csv'),csv);
  const summary = {version:1,scope:'E1-only; no visual/statistical parity assertions',
    source_projects:files.length,graph_views:rows.length,import_errors:failures.length,
    supported:rows.filter(row=>row.supported_at_E1).length,
    mapping_certainty:Object.fromEntries([...new Set(rows.map(row=>row.mapping_certainty))]
      .sort().map(key=>[key,rows.filter(row=>row.mapping_certainty===key).length])),
    candidate_component_pairs:Object.entries(rows.reduce((t,row)=>{
      const key=`${row.native_family_candidate||'unknown'} → ${row.graphitix_component||'unsupported'}`;
      t[key]=(t[key]||0)+1;return t;},{})).sort((a,b)=>b[1]-a[1])
      .map(([pair,count])=>({pair,count})),failures};
  await fs.writeFile(path.join(outputDirectory,'native-graph-type-routing-summary.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({status:failures.length?'PARTIAL':'PASS',
    sourceProjects:files.length,graphViews:rows.length,importErrors:failures.length}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
