/* Ordinary grouped Gaussian random-intercept analysis.
 * Subjects are nested in independent groups and repeated across conditions.
 * Inference is Kenward–Roger; all contrasts use the same fitted cell means.
 */
(function(root){
  'use strict';
  const Shared=root.Shared=root.Shared||{};
  const VERSION='grouped-reml-kr-v1';
  const SCOPES=Object.freeze(['none','groupsWithinCondition','conditionsWithinGroup',
    'groupMarginals','conditionMarginals','cellMeans','simpleEffects']);
  const CORRECTIONS=Object.freeze(['none','holm','bonferroni']);
  function dependencies(){
    const model=Shared.mixedEffectsModel || (typeof require==='function' ? require('./mixedEffectsModel.js') : null);
    const stats=Shared.stats;
    if(!model||typeof stats?.fUpperTail!=='function'||typeof stats?.studentTQuantile!=='function'||
      typeof stats?.adjustPValues!=='function')throw new Error('Shared mixed-effects statistical runtime unavailable.');
    return {model,stats};
  }
  function prepareGrouped(data){
    const G=data?.groupsCount,C=data?.conditionsCount,rows=data?.allRows,indices=data?.sourceRowIndices;
    if(!Number.isSafeInteger(G)||G<1||!Number.isSafeInteger(C)||C<2||
      !Array.isArray(rows)||!Array.isArray(indices)||rows.length!==indices.length||
      new Set(indices).size!==indices.length||indices.some(i=>!Number.isSafeInteger(i)||i<0))
      throw new Error('Repeated measurements require physical subject rows and at least two conditions.');
    if(data.inputKind==='summary')throw new Error('Repeated-measures models require individual observations, not summary data.');
    if(data.invalidCells>0)throw new Error('Remove or correct non-numeric included observations.');
    const observations=[],subjectsPerGroup=Array(G).fill(0);
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(!Array.isArray(row)||row.length!==G)throw new Error('Grouped observation dimensions do not match the model.');
      for(let g=0;g<G;g++){
        const cells=row[g];
        if(!Array.isArray(cells)||cells.length!==C)throw new Error('Repeated condition dimensions do not match the model.');
        let hasData=false;
        for(let c=0;c<C;c++){
          const value=cells[c];
          if(value===null)continue;
          if(!Number.isFinite(value))throw new Error('Invalid included measurement.');
          observations.push({subject:String(g)+':'+String(indices[i]),cell:g*C+c,value});
          hasData=true;
        }
        if(hasData)subjectsPerGroup[g]++;
      }
    }
    if(subjectsPerGroup.some(n=>n<2))throw new Error('Every independent group requires at least two observed subjects.');
    // A wholly unobserved condition contributes no estimable fixed effect.
    // Keep physical cell identities; never drop an isolated empty group/cell.
    const conditionIndices=Array.from({length:C},(_,i)=>i)
      .filter(c=>observations.some(o=>o.cell%C===c));
    if(conditionIndices.length<2)throw new Error('At least two observed conditions are required.');
    const indexByCondition=new Map(conditionIndices.map((c,i)=>[c,i]));
    return {G,C:conditionIndices.length,sourceConditionCount:C,conditionIndices,
      observations:observations.map(o=>({...o,cell:Math.floor(o.cell/C)*conditionIndices.length+indexByCondition.get(o.cell%C)})),
      subjectsPerGroup};
  }
  function contrast(a,b){return a.map((v,i)=>v-b[i]);}
  function allPairs(entries,add){
    for(let a=0;a<entries.length;a++)for(let b=a+1;b<entries.length;b++)add(entries[a],entries[b]);
  }
  function design(G,C,groupLabels,conditionLabels){
    const p=G*C,vector=fn=>Array.from({length:p},(_,i)=>fn(Math.floor(i/C),i%C));
    const cells=Array.from({length:p},(_,i)=>{
      const group=Math.floor(i/C),condition=i%C;
      return {id:'cell:'+i,cell:i,group,condition,label:groupLabels[group]+' @ '+conditionLabels[condition],
        weights:vector((g,c)=>Number(g===group&&c===condition))};
    });
    const groups=Array.from({length:G},(_,group)=>({
      id:'group:'+group,label:groupLabels[group],weights:vector(g=>g===group?1/C:0)
    }));
    const conditions=Array.from({length:C},(_,condition)=>({
      id:'condition:'+condition,label:conditionLabels[condition],weights:vector((g,c)=>c===condition?1/G:0)
    }));
    const omnibus=[];
    if(G>1)omnibus.push({id:'group',label:'Group',L:groups.slice(0,-1).map(a=>contrast(a.weights,groups[G-1].weights))});
    omnibus.push({id:'condition',label:'Condition',L:conditions.slice(0,-1).map(a=>contrast(a.weights,conditions[C-1].weights))});
    if(G>1){
      const L=[];
      for(let g=0;g<G-1;g++)for(let c=0;c<C-1;c++)
        L.push(vector((i,j)=>(Number(i===g)-Number(i===G-1))*(Number(j===c)-Number(j===C-1))));
      omnibus.push({id:'interaction',label:'Group × Condition',L});
    }
    return {cells,groups,conditions,omnibus};
  }
  function families(d,G,C,scope){
    const result=[];
    function addFamily(key,entries){allPairs(entries,(a,b)=>result.push({a,b,familyKey:key}));}
    if(scope==='groupsWithinCondition'||scope==='simpleEffects'){
      for(let c=0;c<C;c++)addFamily('condition:'+c,d.cells.filter(x=>x.condition===c));
    }
    if(scope==='conditionsWithinGroup'||scope==='simpleEffects'){
      for(let g=0;g<G;g++)addFamily('group:'+g,d.cells.filter(x=>x.group===g));
    }else if(scope==='groupMarginals')addFamily('group-marginals',d.groups);
    else if(scope==='conditionMarginals')addFamily('condition-marginals',d.conditions);
    else if(scope==='cellMeans')addFamily('all-cells',d.cells);
    return result;
  }
  function compute(data,options={}){
    try{
      const {model,stats}=dependencies(),{G,C,sourceConditionCount,conditionIndices,observations,subjectsPerGroup}=prepareGrouped(data);
      const scope=options.scope,correction=options.correction,familyMode=options.familyMode,ciLevel=options.ciLevel;
      if(!SCOPES.includes(scope)||!CORRECTIONS.includes(correction)||
        !['global','within-scope'].includes(familyMode)||!(ciLevel>0&&ciLevel<1))
        throw new Error('Unsupported mixed-effects inference or comparison settings.');
      const groupLabels=Array.from({length:G},(_,i)=>String(data.groupLabels?.[i]||'Group '+(i+1)));
      const allConditionLabels=Array.from({length:sourceConditionCount},(_,i)=>String(data.conditionLabels?.[i]||'Condition '+(i+1)));
      const conditionLabels=conditionIndices.map(i=>allConditionLabels[i]);
      const omittedConditions=allConditionLabels.filter((_,i)=>!conditionIndices.includes(i));
      const sourceCell=i=>Math.floor(i/C)*sourceConditionCount+conditionIndices[i%C];
      const d=design(G,C,groupLabels,conditionLabels);
      const fit=model.fitRandomIntercept(observations,G*C);
      if(!fit.ok)throw new Error(fit.message);
      if(!fit.inference)throw new Error(fit.warning);
      function infer(L){
        const test=model.kenwardRoger(fit,L);
        if(!test.ok)throw new Error(test.message);
        const p=stats.fUpperTail(test.F,test.dfNumerator,test.dfDenominator);
        if(!(Number.isFinite(p)&&p>=0&&p<=1))throw new Error('A model-based p-value could not be estimated.');
        return {F:test.F,dfNumerator:test.dfNumerator,dfDenominator:test.dfDenominator,fScale:test.fScale,
          estimate:test.estimate,covariance:test.covariance,p};
      }
      function interval(estimate,se,df,level){
        const critical=stats.studentTQuantile((1+level)/2,df),radius=critical*se;
        const low=estimate-radius,high=estimate+radius;
        if(!Number.isFinite(low)||!Number.isFinite(high))throw new Error('A model-based confidence interval could not be estimated.');
        return {ciLow:low,ciHigh:high};
      }
      function estimate(weights){
        const t=infer([weights]),value=t.estimate[0],se=Math.sqrt(t.covariance[0][0]);
        if(!(se>0&&Number.isFinite(se)))throw new Error('A model-based standard error could not be estimated.');
        return {estimate:value,se,df:t.dfDenominator,t:value/se,p:t.p,...interval(value,se,t.dfDenominator,ciLevel)};
      }
      const effects=d.omnibus.map(h=>({id:h.id,label:h.label,...infer(h.L)}));
      const means=[...d.cells,...(G>1?d.groups:[]),...d.conditions].map(entry=>({
        id:entry.id,label:entry.label,...estimate(entry.weights)
      }));
      const comparisons=families(d,G,C,scope).map(({a,b,familyKey})=>({
        id:a.id+'|'+b.id,label:a.label+' vs '+b.label,a:a.id,b:b.id,
        ...(Number.isInteger(a.cell)&&Number.isInteger(b.cell)?{cellA:sourceCell(a.cell),cellB:sourceCell(b.cell)}:{}),
        familyKey:familyMode==='global'?'global':familyKey,
        ...estimate(contrast(a.weights,b.weights))
      }));
      if(scope!=='none'&&!comparisons.length)throw new Error('No comparisons exist in the selected scope.');
      const buckets=new Map();
      for(const row of comparisons){
        if(!buckets.has(row.familyKey))buckets.set(row.familyKey,[]);
        buckets.get(row.familyKey).push(row);
      }
      let effectiveCorrection='none';
      for(const bucket of buckets.values()){
        const method=bucket.length>1?correction:'none';
        if(method!=='none')effectiveCorrection=method;
        const adjusted=stats.adjustPValues(bucket.map(r=>r.p),{method});
        bucket.forEach((row,i)=>{
          const p=adjusted[i];
          if(!(Number.isFinite(p)&&p>=0&&p<=1))throw new Error('A multiple-comparison family is not estimable.');
          row.adjustedP=p;row.familySize=bucket.length;
          // Holm adjusts p-values; no claim that its nominal intervals are
          // simultaneous. Bonferroni intervals use the actual family size.
          if(method==='bonferroni')Object.assign(row,interval(row.estimate,row.se,row.df,1-(1-ciLevel)/bucket.length));
        });
      }
      return {ok:true,version:VERSION,method:'Kenward–Roger',estimation:'REML',
        design:'subjects-within-independent-groups',groupCount:G,conditionCount:C,subjectCount:fit.subjectCount,
        subjectsPerGroup,totalN:fit.n,missingSubjectCells:fit.subjectCount*C-fit.n,
        sampleSizes:Array.from({length:G},(_,g)=>fit.counts.slice(g*C,(g+1)*C)),
        groupLabels,conditionLabels,conditionIndices,omittedConditions,subjectVariance:fit.subjectVariance,residualVariance:fit.residualVariance,
        effects,means,comparisons,scope,ciLevel,correction,effectiveCorrection,familyMode,
        comparisonInterval:correction==='bonferroni'?'bonferroni-simultaneous':'nominal'};
    }catch(error){return {ok:false,message:error.message};}
  }
  const api=Object.freeze({version:VERSION,scopes:SCOPES,corrections:CORRECTIONS,compute});
  Shared.mixedEffectsAnalysis=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof self!=='undefined'?self:globalThis);
