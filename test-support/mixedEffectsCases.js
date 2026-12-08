'use strict';
// Fixed, reproducible synthetic inputs. No private research data.
function rng(seed){
  let x=seed>>>0;
  return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296;};
}
function design(id,groups,conditions,counts,missing,seed,subjectScale=3){
  const random=rng(seed);
  const normal=()=>Math.sqrt(-2*Math.log(Math.max(random(),1e-15)))*Math.cos(2*Math.PI*random());
  const observations=[];
  for(let g=0;g<groups;g++)for(let s=0;s<counts[g];s++){
    const subject=String(g)+':'+String(s),offset=subjectScale*normal();
    for(let c=0;c<conditions;c++){
      const value=10+g*1.6+c*.8+g*c*.2+offset+normal();
      if(!missing(g,s,c))observations.push({subject,cell:g*conditions+c,value});
    }
  }
  const cellCount=groups*conditions;
  const contrast=(a,b)=>Array.from({length:cellCount},(_,i)=>Number(i===a)-Number(i===b));
  const contrasts=[[contrast(0,1)], [contrast(0,cellCount-1)]];
  if(conditions>2)contrasts.push(Array.from({length:conditions-1},(_,i)=>contrast(i,conditions-1)));
  if(groups>1){
    contrasts.push([Array.from({length:cellCount},(_,i)=>i<conditions?1/conditions:i<2*conditions?-1/conditions:0)]);
    contrasts.push(Array.from({length:conditions-1},(_,i)=>contrast(i,conditions-1).map((v,j)=>v-contrast(i+conditions,2*conditions-1)[j])));
  }
  // Mixed numerator degrees of freedom involving both within- and
  // between-subject uncertainty; also test estimated cell and marginal means.
  if(groups>1){
    const between=Array.from({length:cellCount},(_,i)=>i<conditions?1/conditions:i<2*conditions?-1/conditions:0);
    contrasts.push([contrast(0,1),between]);
  }
  for(let i=0;i<cellCount;i++)contrasts.push([Array.from({length:cellCount},(_,j)=>Number(i===j))]);
  return {id,cellCount,groups,conditions,observations,contrasts};
}
function buildCases(){
  const complete=()=>false;
  return [
    design('one-way-complete',1,4,[12],complete,55),
    design('one-way-missing',1,4,[12],(g,s,c)=>(s+2*c)%7===0,98),
    design('balanced-two-way',2,3,[9,9],complete,12),
    design('unequal-subject-counts',2,4,[7,13],complete,18),
    design('missing-two-way',2,4,[12,11],(g,s,c)=>c===2&&s%3===0,21),
    design('small-unbalanced',2,3,[4,5],(g,s,c)=>s===1&&c===2,77),
    design('three-groups-missing',3,4,[8,10,7],(g,s,c)=>(g+s+2*c)%8===0,19),
    design('strong-random-effect',2,3,[8,8],complete,9,40),
    design('weak-random-effect',2,3,[18,17],complete,34,.5),
    // A deliberately anti-correlated paired dataset gives an exact boundary
    // estimate. It is not silently replaced by an independent model.
    {id:'zero-variance',cellCount:2,groups:1,conditions:2,
      observations:[-3,-2,-1,1,2,3].flatMap((v,i)=>[
        {subject:String(i),cell:0,value:10+v},
        {subject:String(i),cell:1,value:12-v}
      ]),contrasts:[[[1,-1]]]},
    design('many-singletons',2,4,[15,13],(g,s,c)=>s%3===0&&c!==s%4,87),
    design('irregular-missing',2,5,[9,15],(g,s,c)=>(3*s+c+g)%7<2,202),
    design('tiny-sample',1,3,[5],(g,s,c)=>s===2&&c===1,67)
  ];
}
module.exports={buildCases};

