'use strict';
// Consolidate actual decoded values, native interventions, existing semantic
// contracts and inverse evidence. No guessed byte correlations are promoted.
const fs=require('node:fs/promises');
const path=require('node:path');
const capabilities=require('../js/shared/prismCapabilities.js');
const {xmlParameterFields}=require('./decode-prism-parameters.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT=process.env.PRISM_DECODE_OUT||path.join(ROOT,'decoding-production');
const RESEARCH=path.resolve(__dirname,'../refactors-todo/Graphitix_Prism_Refactor_Handoff');
const normalized=s=>s.replace(/[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}/gi,'<uuid>').replace(/\/\d+(?=\/|$)/g,'/[]');
const count=(obj,key)=>{obj[key]=(obj[key]||0)+1;};
const addExample=(list,value,limit=5)=>{if(list.length<limit&&!list.some(x=>JSON.stringify(x)===JSON.stringify(value)))list.push(value);};
function queryCatalog(report,term,limit=12){
  const found=[],needle=String(term).toLowerCase();
  for(const section of ['nativeAuthorityRules','nativeTextStyleRules','nativeTextStyleValidation','nativeTextProperties','nativeCachePolicies','nativeCacheValidation','nativeStorageValidation','nativeConditionalRules','nativeObservedParameterDomains','decodedSemanticContracts','namedBinaryProperties','namedJsonParameters','existingWriteContracts']){
    for(const row of report[section]||[]){
      if(!JSON.stringify([row.id,row.role,row.schema,row.path,row.analysisClass,row.nativeKey,row.sources,row.patterns]).toLowerCase().includes(needle))continue;
      found.push({section,...Object.fromEntries(['id','role','schema','path','analysisClass','nativeKey','type','storageType','unit','valueMode','sources','retainedValues','normalizedRequests','meaning','parser','writer','patterns','authority','passed','evidence','scope','strategies','freshOnOpen','freshAfterGraphVisit']
        .concat(['oracleStorage','positiveControlMatched','outcomes','qualification']).filter(key=>row[key]!==undefined).map(key=>[key,row[key]]))});
      if(found.length>=limit)return found;
    }
  }
  return found;
}
function add(fields,key,definition,value,evidence){
  let row=fields.get(key);if(!row){row={...definition,occurrences:0,examples:[],evidence:[]};fields.set(key,row);}
  row.occurrences++;addExample(row.examples,value);addExample(row.evidence,evidence,3);
}
async function build(directory=OUT){
  const jsonFields=new Map(),colors=new Map(),semanticFields=new Map(),nativeControls=new Map(),textProperties=new Map();
  const totals={projects:0,classicGraphs:0,jsonGraphs:0,pzfxGraphs:0,nativeParameterChecks:0,nativeParameterMatches:0,
    graphControlChecks:0,graphControlMatches:0,propertyTreeInverseChecks:0,recordStreamInverseChecks:0,auxiliaryDefaultInverseChecks:0,exactIntegerLiterals:0,
    fontTableInverseChecks:0,explicitTextFontReferencesResolved:0,textStyleInverseChecks:0,textStyleRunCountAgreements:0};
  const unresolved={graphSerializers:[],semanticDiagnostics:{},namedBinaryLeaves:{},nativeNormalizations:[]};
  const mappedAnalyses={},allAnalyses={};
  const graphContexts=new Map(),graphControls=[],posttestProjects=new Map();
  for(const file of (await fs.readdir(directory)).filter(name=>/^(seed|variant)_.*\.json$/.test(name)).sort()){
    const row=JSON.parse(await fs.readFile(path.join(directory,file),'utf8'));
    if(row.error)throw Error('Cannot build a complete catalogue from a failed project: '+row.id);
    totals.projects++;
    if(row.prism.fontTable?.byteIdenticalInverse)totals.fontTableInverseChecks++;
    graphContexts.set(row.id,new Map(row.prism.graphs.map(graph=>[graph.uid,{labels:graph.fields?.labels||{},texts:graph.fields?.textObjects||[]}])));
    if(row.intervention.fieldChecks.length)graphControls.push({project:row.id,source:row.intervention.source,checks:row.intervention.fieldChecks});
    if(/^variant:recipe-posttest-tukey(?:-all-pairs)?$/.test(row.id))posttestProjects.set(row.id,
      row.prism.members.find(member=>member.role==='analysis-parameters'));
    for(const member of row.prism.members){
      for(const field of member.values){
        if(field.type==='integer64-literal')totals.exactIntegerLiterals++;
        const schema=member.schema||member.nativeClass||normalized(member.member);
        const fieldPath=normalized(field.path);
        const definition={role:member.role,schema,path:fieldPath,type:field.type,
          readMeaning:'exact named native storage; effective mode is owner-dependent',
          inverse:'same JSON path and type; native edit certification is separate'};
        add(jsonFields,JSON.stringify([schema,fieldPath,field.type]),definition,field.value,
          {project:row.id,member:member.member,path:field.path});
      }
    }
    for(const analysis of row.prism.analysisDiscovery){
      count(allAnalyses,analysis.analysisClass||'unknown');
      if(analysis.engineMapping?.settings)count(mappedAnalyses,analysis.analysisClass);
    }
    for(const graph of row.prism.graphs){
      if(graph.serializer==='PCFFGRA4')totals.classicGraphs++;
      else if(graph.serializer==='MVGraph')totals.jsonGraphs++;
      else unresolved.graphSerializers.push({project:row.id,uid:graph.uid,status:graph.status});
      for(const field of graph.semanticFields||[]){
        const definition={role:field.role,readStatus:field.readStatus,valueMode:field.valueMode,
          unit:field.unit||field.units||null,authority:field.authority,
          interpretationProfile:field.provenance?.[0]?.interpretationProfile||null};
        const sources=(field.provenance||[]).map(p=>({property:p.property,relationship:p.relationship,
          recordType:p.recordType,encoding:p.encoding,byteWidth:p.byteWidth,
          relativeOffset:p.payloadOffset-p.recordOffset-6}));
        add(semanticFields,JSON.stringify([definition,sources]),{...definition,sources},field.nativeStoredValue,
          {project:row.id,graphId:graph.uid,fieldId:field.id});
      }
      for(const diagnostic of graph.semanticDiagnostics||[])count(unresolved.semanticDiagnostics,diagnostic.code);
    }
    totals.pzfxGraphs+=row.pzfx.graphs.length;
    for(const graph of [...row.prism.graphs,...row.pzfx.graphs]){
      for(const text of graph.fontReferences||[]){
        totals.explicitTextFontReferencesResolved+=text.runs.filter(run=>run.referenceMode==='explicit-run'&&run.status==='resolved-storage-reference').length;
      }
      if(graph.recordStream?.byteIdenticalInverse)totals.recordStreamInverseChecks++;
      for(const style of graph.recordStream?.textStyles||[]){
        totals.textStyleInverseChecks+=Number(style.byteIdenticalInverse===true);
        totals.textStyleRunCountAgreements+=Number(style.ownerRunCountMatches===true);
        for(const run of style.runs||[])for(const [key,value]of Object.entries(run.properties)){
          add(textProperties,key,{id:'text-property:'+key,role:'text.style',nativeKey:Number(key),storageType:'u32-le',
            inverse:'prismBinary.serializeTextStyle; property order and unknown values retained'},value,
            {project:row.id,graphId:graph.uid||null,recordOffset:style.recordOffset,runStart:run.start});
        }
      }
      if(graph.auxiliaryBinary?.byteIdenticalInverse)totals.auxiliaryDefaultInverseChecks++;
      for(const tree of graph.propertyTrees||[]){
        if(tree.byteIdenticalInverse)totals.propertyTreeInverseChecks++;
        for(const field of tree.fields||[]){
          if(field.storageType!=='rgba8')count(unresolved.namedBinaryLeaves,normalized(field.path));
          add(colors,JSON.stringify([normalized(field.path),field.nativeType]),
            {path:normalized(field.path),nativeKey:field.nativeKey,nativeType:field.nativeType,
              storageType:field.storageType,encoding:field.storageType==='rgba8'?'RGBA8; alpha/255':'preserved raw bytes',
              inverse:'prismBinary.serializePropertyTree; byte-identical inverse checked per tree',
              effectiveMode:'owner visibility/inheritance is separate'},
            field.storedValue||field.rawHex,{project:row.id,graphId:graph.uid||null,graphSha256:graph.sha256});
        }
      }
    }
    for(const check of row.intervention.analysisParameterChecks||[]){
      totals.nativeParameterChecks++;totals.nativeParameterMatches+=Number(check.savedMatchesRequested);
      const key=JSON.stringify([check.analysisClass,check.path]);
      let rule=nativeControls.get(key);
      if(!rule){rule={analysisClass:check.analysisClass,path:check.path,observations:[],
        evidence:'native-saved parameter retention; does not alone establish UI meaning or numerical equivalence',
        uiWriteEnabled:false};nativeControls.set(key,rule);}
      rule.observations.push({project:row.id,analysisId:check.analysisId,before:check.before,
        requested:check.requested,saved:check.saved,retained:check.savedMatchesRequested});
      if(!check.savedMatchesRequested)unresolved.nativeNormalizations.push({project:row.id,...check});
    }
    for(const check of row.intervention.fieldChecks||[]){
      totals.graphControlChecks++;totals.graphControlMatches+=Number(check.matched);
      if(!check.matched)unresolved.nativeNormalizations.push({project:row.id,...check});
    }
  }
  const researchRules=JSON.parse(await fs.readFile(path.join(RESEARCH,'toolkit/semantic_rules_v3.json'),'utf8'));
  const contracts=capabilities.contract;
  const report={schemaVersion:2,scope:'Selected native atlas, current production decoder and retained research; not every Prism version.',
    totals,analysisClasses:allAnalyses,engineMappedAnalysisClasses:mappedAnalyses,
    productionReadSources:['js/shared/prismBinary.js','js/shared/prismSourceModel.js','js/shared/prismGraphSemantics.js','js/shared/prismAnalyses.js'],
    namedJsonParameters:[...jsonFields.values()],namedBinaryProperties:[...colors.values()],
    nativeTextProperties:[...textProperties.values()],
    decodedSemanticContracts:[...semanticFields.values()],nativeAnalysisInterventions:[...nativeControls.values()],
    existingWriteContracts:contracts.fields.map(field=>({...field,patterns:field.patterns.map(pattern=>pattern.source)})),
    existingWriteProfile:contracts.profile,
    researchRules:researchRules.rules.map(rule=>({...rule,authority:'retained research evidence; not automatically promoted by this catalogue'})),
    unresolved};
  const vendorSchema=process.env.PRISM_XML_SCHEMA||'C:/Program Files/GraphPad/Prism/PrismXMLSchema.xml';
  const schema=await fs.readFile(vendorSchema,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  report.vendorXmlSchema=schema?{source:vendorSchema,scope:'Vendor data/info XML declarations, not a graph/analysis binary specification',
    declarations:xmlParameterFields(schema)}:{source:vendorSchema,status:'not-installed'};
  report.independentReferences=[
    {source:'https://github.com/honeymaro/prismbinder/blob/master/docs/format/README.md',role:'Independent format observations; local corpus verification remains separate'},
    {source:'https://github.com/honeymaro/prismbinder/blob/master/docs/charts.md',role:'Serializer-family corroboration, not a complete classic-PCFF decoder'}];
  report.nativeStorageValidation=[];report.nativeAuthorityRules=[];
  const optionalReport=async name=>fs.readFile(path.join(directory,name,'report.json'),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  const textStyles=await optionalReport('native-text-styles');
  const textWriter=await optionalReport('native-text-writer');
  const textOwner=await optionalReport('native-text-owner');
  report.nativeTextStyleValidation=[...(textStyles?.observations||[]),...(textWriter?.observations||[]),...(textOwner?.observations||[])].map(row=>({id:'text-style:'+row.seed+':'+row.spec,role:'text.style',
    meaning:row.spec,passed:row.sourceUnchanged&&row.rawDataUnchanged&&row.renderedReopen&&row.pdfTextReopen&&row.mixedFontEffective!==false
      &&JSON.stringify(row.requestedRuns)===JSON.stringify(row.savedRuns),
    evidence:{sourceUnchanged:row.sourceUnchanged,rawDataUnchanged:row.rawDataUnchanged,renderedReopen:row.renderedReopen,
      requestedRuns:row.requestedRuns,savedRuns:row.savedRuns,pdfSpans:row.pdfOpened},scope:textStyles.scope}));
  const meanings={0:'Document font ID; omitted runs inherit, initial omission retains a default-zero candidate',
    1:'Legacy integer point size; overrides inherited size when the same run omits property 9',
    2:'Bold/italic codes 0,1,2,3; other codes remain unresolved',
    4:'Legacy COLORREF literal RGB when the reserved high byte is zero; same-run property 8 takes precedence',
    6:'Tenths of a degree in the existing reader; not newly native-intervention verified',
    7:'Baseline script: 0 normal, 1 superscript, uint32(-1) subscript; other values unresolved',
    8:'Packed little-endian RGBA8 text color; distinct from inherited color and legacy COLORREF',
    9:'Unsigned millipoint size; authoritative over property 1 within the same run',
    10:'Declared text code page; unsupported encodings remain unresolved'};
  for(const field of report.nativeTextProperties)field.meaning=meanings[field.nativeKey]||'Preserved unsigned value; effective meaning unresolved';
  report.nativeTextStyleRules=textStyles?[
    {id:'text-size-authority',role:'text.fontSize',meaning:meanings[9],specs:['integer-only','millis-only','fraction-rounded-up','fractional-size']},
    {id:'text-size-inheritance',role:'text.fontSize',meaning:meanings[1],specs:['mixed-size-integer','mixed-size-millis','mixed-size-fractional']},
    {id:'text-font-inheritance',role:'text.fontFamily',meaning:meanings[0],specs:['font-family','mixed-inheritance','font-zero','font-omitted']},
    {id:'text-color-authority',role:'text.color',meaning:meanings[4],specs:['color-legacy','color-rgba','color-conflict']},
    {id:'text-baseline-script',role:'text.script',meaning:meanings[7],specs:['mixed-superscript','mixed-subscript']},
    {id:'text-owner-run-count',role:'text.styleRuns',meaning:'18-byte 0x802B/0x902B owner +2 controls active formatting entries. Native 1/2/3 conflicts display exactly that many of three stored text runs. Paragraph-style 0x002E entries can also contribute to the owner count; they remain outside the edit profile.',specs:['mixed-inheritance','owner-1','owner-2','owner-3']}
  ].map(rule=>({...rule,evidence:report.nativeTextStyleValidation.filter(row=>rule.specs.some(spec=>row.id.endsWith(':'+spec))).map(row=>row.id),
    scope:'Native-tested title profiles on Box/Pie/XY; unresolved owners/codes and non-ASCII run-index conventions retain their raw representation'})):[];
  const edited=await optionalReport('native-parameter-probes');
  for(const item of edited?.cases||[]){
    report.nativeStorageValidation.push({id:item.name,passed:item.passed,
      meaning:item.name==='axis-font-family'?'Native segment +34 font ID resolves through the document font table':
        item.name==='mvgraph-settings'?'MVGraph JSON title and axis styling survive native save and reopening':'Named grid RGBA colors survive native save and reopening',
      evidence:{graphs:item.graphs,sourceUnchanged:item.sourceUnchanged,rawDataUnchanged:item.rawDataUnchanged,renderedReopen:item.renderedReopen},
      scope:'These edited objects and tested native version; public writer permissions are unchanged'});
    if(item.name==='axis-title-font-family'&&item.passed){
      report.nativeTextStyleRules.push({id:'text-font-family-write',role:'text.fontFamily',
        meaning:'Property 0 stores an existing font-table id; writer resolves unique document-table names and preserves other run properties',
        evidence:['native-parameter-probes:axis-title-font-family'],scope:'Single-run X-axis title style with an existing unique document font-table name'});
    }
  }
  const precedenceReports=(await Promise.all(['native-precedence','native-precedence-x-axis'].map(optionalReport))).filter(Boolean);
  for(const precedence of precedenceReports)for(const rule of precedence.rules||[]){
    if(report.nativeAuthorityRules.some(item=>item.id==='native-precedence:'+rule.role))continue;
    report.nativeAuthorityRules.push({id:'native-precedence:'+rule.role,role:rule.role,
      meaning:rule.visibleAuthority==='no-visible-effect'?'The tested coordinate edit was stored without changing the rendered result':
        `The ${rule.visibleAuthority} representation determined the tested rendered result`,
      evidence:{sourceUnchanged:precedence.originalsUnchanged,rawDataUnchanged:precedence.rawDataUnchanged,
        reopened:rule.allRenderedReopensMatch,normalization:rule.normalization},scope:rule.scope});
  }
  const activation=await optionalReport('native-range-activation');
  if(activation){
    report.nativeAuthorityRules.push({id:'native-axis-range-activation',role:'primaryY.range.mode',
      meaning:'0x00A5 +4 bits 0x000c activate manual bounds; 0x0017 +40 may remain stale without controlling rendering',
      evidence:{minimalSufficientMasks:activation.minimalSufficientMasks,controls:activation.controls,
        sourceUnchanged:activation.sourceUnchanged,rawDataUnchanged:activation.rawDataUnchanged,
        cases:activation.observations.length,nativeScriptMatches:activation.scriptReference.matchesFullyActive},scope:activation.scope});
    report.nativeAuthorityRules.push({id:'native-axis-lower-limit-authority',role:'primaryY.range.min',
      meaning:'With manual range active, the 0x8025 lower-limit field controls rendering; the 0x0017 summary can remain stale',
      evidence:activation.observations.filter(item=>item.limitSide).map(({limitSide,matchesFullyActive,renderedReopen,lowerLimits})=>({limitSide,matchesFullyActive,renderedReopen,lowerLimits})),scope:activation.scope});
  }
  const cacheNames=['native-cache-invalidation','native-cache-state','native-cache-state-additional','native-cache-state-tables','native-cache-state-tables-fit_spline_lowess'];
  const cacheReports=(await Promise.all(cacheNames.map(async name=>{const report=await optionalReport(name);return report?{name,report}:null;}))).filter(Boolean);
  const controlKey=item=>JSON.stringify([item.analysisClass,item.kind,item.oracle]);
  const positiveControls=new Map();
  for(const {report:cache}of cacheReports)for(const observation of cache.observations){
    if(observation.strategies.includes('forced-recalculation'))positiveControls.set(controlKey(observation),
      observation.stages.opened.matchesNativeRecalculation&&observation.stages.viewed.matchesNativeRecalculation);
  }
  report.nativeCacheValidation=[];
  for(const {name,report:cache}of cacheReports)for(const observation of cache.observations){
    const positiveControlMatched=positiveControls.get(controlKey(observation))===true;
    report.nativeCacheValidation.push({id:name+':'+observation.analysisClass+':'+observation.strategies.join('+'),
      role:'analysis.cache-invalidation',analysisClass:observation.analysisClass,kind:observation.kind,strategies:observation.strategies,
      freshOnOpen:observation.stages.opened.matchesNativeRecalculation,freshAfterGraphVisit:observation.stages.viewed.matchesNativeRecalculation,
      oracle:observation.oracle,oracleStorage:cache.oracleStorage||'analysis results.json',positiveControlMatched,
      qualification:positiveControlMatched?'Validated for this source, edit and output storage':'Unvalidated oracle; do not infer an invalidation policy',
      outcomes:Object.fromEntries(['opened','viewed'].map(stage=>[stage,observation.stages[stage].matchesNativeRecalculation?'fresh':
        !observation.stages[stage].numericalFields?'missing':observation.stages[stage].changedFromOldResults===0?'old-results-retained':'different-from-reference'])),
      evidence:{originalsUnchanged:cache.originalsUnchanged,numericalOracleDifferences:observation.numericalOracleDifferences,
        editedMemberRetained:observation.stages.viewed.modifiedMemberRetained,numericalFieldsAfterVisit:observation.stages.viewed.numericalFields,
        isCalculated:observation.stages.viewed.isCalculated},scope:cache.scope});
  }
  const cachePolicies=new Map();
  for(const row of report.nativeCacheValidation.filter(row=>row.positiveControlMatched)){
    const key=controlKey(row);let policy=cachePolicies.get(key);
    if(!policy){policy={id:'cache-policy:'+row.analysisClass+':'+row.kind,role:'analysis.cache-invalidation',
      analysisClass:row.analysisClass,kind:row.kind,oracle:row.oracle,oracleStorage:row.oracleStorage,
      positiveControlMatched:true,outcomes:{},scope:'One native-tested recipe and input edit; not a universal class rule or public write permission'};cachePolicies.set(key,policy);}
    for(const strategy of row.strategies)policy.outcomes[strategy]=row.outcomes;
  }
  report.nativeCachePolicies=[...cachePolicies.values()];
  report.nativeTextBindings=[];
  for(const control of graphControls){
    const source=String(control.source||'').replace(/\\/g,'/');
    const seed=/\/seeds\/([^/]+)\/baseline\.prism$/.exec(source),variant=/\/variants\/([^/]+)\/project\.prism$/.exec(source);
    const before=graphContexts.get(seed?'seed:'+seed[1]:variant?'variant:'+variant[1]:'');
    const after=graphContexts.get(control.project);
    if(!before||!after)continue;
    for(const check of control.checks.filter(check=>['title','xLabel','yLabel'].includes(check.setting))){
      const matches=[...after].filter(([uid,graph])=>before.has(uid)&&graph.labels[check.setting]===check.requested
        &&before.get(uid).labels[check.setting]!==check.requested);
      if(matches.length!==1)continue;
      const [uid,graph]=matches[0],old=before.get(uid);
      const text=graph.texts.filter(text=>text.role===check.setting),prior=old.texts.filter(text=>text.role===check.setting);
      report.nativeTextBindings.push({project:control.project,graphId:uid,role:check.setting,value:check.requested,
        before:old.labels[check.setting],method:'unique controlled text change on the same native graph UID',
        objects:text.map(t=>({objectId:t.objectId,mode:t.textMode,visible:t.visible})),
        priorObjects:prior.map(t=>({objectId:t.objectId,mode:t.textMode,visible:t.visible})),
        writeAuthority:'No added public write permission'});
    }
  }
  report.nativeConditionalRules=[];
  const control=posttestProjects.get('variant:recipe-posttest-tukey'),allPairs=posttestProjects.get('variant:recipe-posttest-tukey-all-pairs');
  if(control&&allPairs){
    const before=new Map(control.values.map(field=>[field.path,field.value]));
    const changes=allPairs.values.filter(field=>JSON.stringify(before.get(field.path))!==JSON.stringify(field.value))
      .map(field=>({path:field.path,before:before.get(field.path),after:field.value}));
    const design='/content/postTests/pairwiseTests/pairwiseDesign/type';
    const test='/content/postTests/pairwiseTests/multipleComparisons/statistical/test';
    if(changes.length===2&&changes.some(change=>change.path===design&&change.before==='CONTROL_VS_ALL'&&change.after==='ALL_VS_ALL')
      &&changes.some(change=>change.path===test&&change.before==='DUNNET'&&change.after==='TUKEY')){
      report.nativeConditionalRules.push({id:'oneway-posttest-design-coupling',schema:control.schema,
        meaning:'The tested control-vs-all design normalizes requested TUKEY to DUNNET; changing only the design to all-vs-all retains TUKEY.',
        changes,evidenceProjects:['variant:recipe-posttest-tukey','variant:recipe-posttest-tukey-all-pairs'],
        scope:'These native-saved settings and analysis schema; not an unrestricted option translator'});
    }
  }
  report.nativeObservedParameterDomains=[...nativeControls.values()].map(rule=>({analysisClass:rule.analysisClass,path:rule.path,
    retainedValues:[...new Map(rule.observations.filter(row=>row.retained).map(row=>[JSON.stringify(row.saved),row.saved])).values()],
    changedAndRetained:rule.observations.filter(row=>row.retained&&JSON.stringify(row.before)!==JSON.stringify(row.saved)).length,
    normalizedRequests:rule.observations.filter(row=>!row.retained).map(row=>({requested:row.requested,saved:row.saved})),
    domainIsExhaustive:false}));
  const inferenceFile=path.join(directory,'inferred-rules.json');
  const inferred=await fs.readFile(inferenceFile,'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  report.reconciledEncodingCandidates=[];
  for(const candidate of inferred?.inference?.predictiveEncodingCandidates||[]){
    const site=/\/([a-f\d]{4})\[\d+\]@(\d+):(\d+)$/i.exec(candidate.leafOrRecordPath);
    const property={bottom:'min',top:'max',interval:'majorTickInterval'}[candidate.control];
    const matches=site&&property?[...semanticFields.values()].filter(field=>field.role==='primaryY.range'
      &&field.sources.some(source=>source.property===property&&source.recordType.toLowerCase()==='0x'+site[1].toLowerCase()
        &&source.relativeOffset===Number(site[2])&&source.byteWidth===Number(site[3]))):[];
    report.reconciledEncodingCandidates.push({...candidate,
      reconciliation:matches.length?'existing-production-contract-confirmed':'unresolved-candidate',
      matchingRoles:[...new Set(matches.map(field=>field.role))],
      nativeWriteAuthority:'Existing capability contract only; this reconciliation adds none'});
  }
  await fs.writeFile(path.join(directory,'parameter-catalog.json'),JSON.stringify(report,null,2));
  const summary={...totals,jsonFieldShapes:jsonFields.size,namedBinaryPropertyShapes:colors.size,
    analysisParameterShapes:[...jsonFields.values()].filter(field=>field.role==='analysis-parameters').length,
    semanticContracts:semanticFields.size,nativeAnalysisParameterPaths:nativeControls.size,
    nativeTextBindings:report.nativeTextBindings.length,nativeConditionalRules:report.nativeConditionalRules.length,
    nativeAuthorityRules:report.nativeAuthorityRules.length,nativeStorageValidationCases:report.nativeStorageValidation.filter(item=>item.passed).length,
    nativeCacheExperiments:report.nativeCacheValidation.length,
    nativeCacheClassesWithPositiveControl:new Set(report.nativeCachePolicies.map(row=>row.analysisClass)).size,
    nativeCacheUnvalidatedExperiments:report.nativeCacheValidation.filter(row=>!row.positiveControlMatched).length,
    nativeTextStyleCases:report.nativeTextStyleValidation.length,
    unhandledGraphSections:unresolved.graphSerializers.length,output:path.join(directory,'parameter-catalog.json')};
  await fs.writeFile(path.join(directory,'parameter-catalog-summary.json'),JSON.stringify(summary,null,2));
  const escape=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const table=(heads,rows)=>`<table><thead><tr>${heads.map(head=>`<th>${escape(head)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const index=`<!doctype html><html lang="en"><meta charset="utf-8"><title>Prism parameter decoding</title><style>body{font:15px system-ui;max-width:1180px;margin:32px auto;padding:0 20px;color:#182330}h1,h2{color:#163e67}table{border-collapse:collapse;width:100%;margin:16px 0}td,th{border:1px solid #d6e0e8;padding:8px;text-align:left}th{background:#ecf3f9}p{line-height:1.5}code{background:#f1f4f7;padding:3px}a{color:#165a9d}</style><h1>Prism parameter decoding</h1><p>Measured corpus evidence. Stored values, effective behavior, native recalculation and public write permissions remain separate.</p><p><a href="parameter-catalog.json">Full parameter catalogue</a> &middot; <a href="parameter-catalog-summary.json">Summary</a> &middot; <a href="summary.json">Corpus verification</a> &middot; <a href="reader-access-map.json">Production DataView access map</a></p>${table(['Coverage','Count'],Object.entries(summary).filter(([key])=>key!=='output'))}<h2>Native storage checks</h2>${table(['Test','Passed','Meaning'],report.nativeStorageValidation.map(row=>[row.id,row.passed,row.meaning]))}<p><a href="native-parameter-probes/report.json">Native save/reopen and image evidence</a></p><h2>Native read authority</h2>${table(['Role','Measured behavior'],report.nativeAuthorityRules.map(row=>[row.role,row.meaning]))}<p><a href="native-precedence/report.json">Paired conflicts</a> &middot; <a href="native-precedence-x-axis/report.json">X-axis conflicts</a> &middot; <a href="native-range-activation/report.json">Eight range activation combinations</a></p><h2>Rich text</h2>${table(['Key','Meaning','Occurrences'],report.nativeTextProperties.map(row=>[row.nativeKey,row.meaning,row.occurrences]))}<p><a href="native-text-styles/report.json">Native PDF font/color/script evidence and PNG reopen checks</a> &middot; <a href="native-text-writer/report.json">Fractional text writer checks</a> &middot; <a href="native-text-owner/report.json">Active style-count conflicts</a></p><h2>Analysis cache invalidation</h2><p>Fresh means numerical agreement with a separately native-recalculated reference. Missing results and retained old results are distinct outcomes. Rows without a matched positive control establish no cache policy.</p>${table(['Analysis','Change','Strategy','On open','After graph visit','Validated control'],report.nativeCacheValidation.map(row=>[row.analysisClass,row.kind,row.strategies.join(' + '),row.outcomes.opened,row.outcomes.viewed,row.positiveControlMatched]))}<p><a href="native-cache-invalidation/report.json">Revision marker experiments</a> &middot; <a href="native-cache-state/report.json">Cache-state experiments and forced positive controls</a> &middot; <a href="native-cache-state-additional/report.json">Ten additional families</a> &middot; <a href="native-cache-state-tables/report.json">Materialized table outputs</a> &middot; <a href="native-cache-state-tables-fit_spline_lowess/report.json">Spline numerical control</a> &middot; <a href="native-table-oracles/input-pairs.json">Independent table references</a></p><h2>Query a parameter</h2><p><code>npm run query:prism:parameters -- FIELD-OR-RECORD</code> returns matching rules and source spans without reading the full catalogue.</p><p>Remaining work includes unobserved profiles, conditional/automatic geometry, source-dependent cache transactions and application projection. This is not universal Prism compatibility certification.</p></html>`;
  await fs.writeFile(path.join(directory,'index.html'),index);
  console.log(JSON.stringify(summary));return report;
}
async function main(){
  const flag=process.argv.indexOf('--query');
  if(flag>=0){
    const term=process.argv[flag+1];if(!term)throw Error('--query requires a parameter, class or record code');
    const report=JSON.parse(await fs.readFile(path.join(OUT,'parameter-catalog.json'),'utf8'));
    console.log(JSON.stringify(queryCatalog(report,term)));
  }else await build();
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={build,normalized,queryCatalog};
