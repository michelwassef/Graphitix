/* Gaussian random-intercept REML. Pure numerical model, independent of graph/file origin.
 * Covariance is residualVariance * I + subjectVariance * ZZ'. Fixed effects
 * are saturated cell means; each subject supplies at most one observation per cell.
 * Kenward and Roger (1997), Biometrics 53:983-997, doi:10.2307/2533558.
 * Independent reference: lme4 REML and pbkrtest vcovAdj/KRmodcomp.
 */
(function(root){
  'use strict';
  const zero = n => Array(n).fill(0);
  const matrix = (n,m=n) => Array.from({length:n},()=>zero(m));
  const dot = (a,b) => a.reduce((s,x,i)=>s+x*b[i],0);
  const transpose = a => a[0].map((_,j)=>a.map(r=>r[j]));
  const multiply = (a,b) => {const t=transpose(b);return a.map(r=>t.map(c=>dot(r,c)));};
  const trace = a => a.reduce((s,r,i)=>s+r[i],0);
  const scale = (a,k) => a.map(r=>r.map(x=>x*k));
  const symmetric = a => a.map((r,i)=>r.map((v,j)=>(v+a[j][i])/2));
  function cholesky(a){
    const n=a.length,L=matrix(n),tol=Number.EPSILON*n*16*Math.max(...a.map((r,i)=>Math.abs(r[i])));
    for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
      let v=a[i][j];
      for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];
      if(i===j){
        if(!(v>tol))throw new Error('Covariance or hypothesis is singular or ill-conditioned.');
        L[i][j]=Math.sqrt(v);
      }else L[i][j]=v/L[j][j];
    }
    return L;
  }
  function solveUpper(R,b){
    const x=b.slice();
    for(let i=x.length-1;i>=0;i--){
      for(let j=i+1;j<x.length;j++)x[i]-=R[i][j]*x[j];
      x[i]/=R[i][i];
    }
    return x;
  }
  function solveTransposedUpper(R,b){
    const x=b.slice();
    for(let i=0;i<x.length;i++){
      for(let j=0;j<i;j++)x[i]-=R[j][i]*x[j];
      x[i]/=R[i][i];
    }
    return x;
  }
  function inverseUpper(R){
    return transpose(R.map((_,i)=>solveUpper(R,R.map((_,j)=>Number(i===j)))));
  }
  function covarianceFromUpper(R){
    const inverse=inverseUpper(R);
    return symmetric(multiply(inverse,transpose(inverse)));
  }
  function inverseSPD(a){
    return covarianceFromUpper(transpose(cholesky(a)));
  }
  function addOuter(a,x,k){
    for(let i=0;i<x.length;i++)for(let j=0;j<=i;j++){
      a[i][j]+=k*x[i]*x[j];
      if(i!==j)a[j][i]=a[i][j];
    }
  }
  function addScaled(a,b,k){
    for(let i=0;i<a.length;i++)for(let j=0;j<a[i].length;j++)a[i][j]+=k*b[i][j];
  }
  // The caller supplies immutable subject IDs, never compressed replicate indices.
  // Cell IDs are integers in the caller's declared order. Excluded/missing values
  // are omitted upstream, not imputed. Duplicate subject/cell observations are rejected.
  function prepare(observations,cellCount){
    if(!Number.isSafeInteger(cellCount)||cellCount<2||cellCount>128)
      throw new Error('The model supports 2–128 fixed-effect cells.');
    if(!Array.isArray(observations)||observations.length<=cellCount)
      throw new Error('Positive residual degrees of freedom are required.');
    const subjects=new Map(),counts=zero(cellCount),origin=observations[0]?.value;
    let unit=0;
    for(const obs of observations){
      if(typeof obs?.subject!=='string'||!obs.subject.length||
        !Number.isSafeInteger(obs.cell)||obs.cell<0||obs.cell>=cellCount||
        !Number.isFinite(obs.value))throw new Error('Invalid subject, cell or numeric observation.');
      if(!subjects.has(obs.subject))subjects.set(obs.subject,new Map());
      const cells=subjects.get(obs.subject);
      if(cells.has(obs.cell))throw new Error('Duplicate observation for a subject and cell.');
      cells.set(obs.cell,obs.value);counts[obs.cell]++;
      unit=Math.max(unit,Math.abs(obs.value-origin));
    }
    if(!Number.isFinite(unit)||unit===0||counts.some(n=>n<2)||subjects.size<3||
      !Array.from(subjects.values()).some(c=>c.size>1))
      throw new Error('The repeated-measures model requires varying data, replicated cells and repeated subjects.');
    // Orthogonal Helmert within-subject contrasts plus the normalized subject mean.
    // These are eigenvectors of I + lambda * 11'; no dense N x N covariance.
    const blocks=[];
    for(const cells of subjects.values()){
      const entries=Array.from(cells).sort((a,b)=>a[0]-b[0]),m=entries.length;
      const sum=zero(cellCount+1),within=[];
      for(let i=0;i<m;i++){
        const [cell,value]=entries[i],y=(value-origin)/unit;
        if(i){
          const row=sum.map(v=>v/i);
          row[cell]-=1;row[cellCount]-=y;
          const weight=Math.sqrt(i/(i+1));
          within.push(row.map(v=>v*weight));
        }
        sum[cell]++;sum[cellCount]+=y;
      }
      blocks.push({m,within,mean:sum.map(v=>v/Math.sqrt(m))});
    }
    return {blocks,cellCount,origin,unit,n:observations.length,counts,subjectCount:subjects.size};
  }
  // Streaming Givens QR; avoids normal equations and cancellation in residual SS.
  function profile(data,lambda){
    const p=data.cellCount,R=matrix(p,p+1);
    let sse=0,logdet=0;
    function consume(row,weight){
      const x=row.map(v=>v*weight);
      for(let j=0;j<p;j++){
        if(x[j]===0)continue;
        const norm=Math.hypot(R[j][j],x[j]),c=R[j][j]/norm,s=x[j]/norm;
        R[j][j]=norm;
        for(let k=j+1;k<=p;k++){
          const a=R[j][k],b=x[k];
          R[j][k]=c*a+s*b;x[k]=c*b-s*a;
        }
      }
      sse+=x[p]*x[p];
    }
    for(const block of data.blocks){
      for(const row of block.within)consume(row,1);
      const variance=1+block.m*lambda;
      consume(block.mean,1/Math.sqrt(variance));
      logdet+=Math.log1p(block.m*lambda);
    }
    const df=data.n-p,maxDiag=Math.max(...R.map((r,i)=>r[i]));
    if(!(sse>0)||R.some((r,i)=>r[i]<=Number.EPSILON*p*16*maxDiag))return null;
    const residual=sse/df,criterion=logdet+2*R.reduce((s,r,i)=>s+Math.log(r[i]),0)+df*Math.log(residual);
    const upper=R.map(row=>row.slice(0,p)),beta=solveUpper(upper,R.map(row=>row[p]));
    // Derivative of the profiled REML criterion in log(1 + lambda).
    // Only the subject-mean eigencomponent depends on the variance ratio.
    let score=0;
    for(const block of data.blocks){
      const variance=1+block.m*lambda;
      const weight=1/Math.sqrt(variance);
      const x=block.mean.slice(0,p).map(v=>v*weight);
      const z=solveTransposedUpper(upper,x);
      const error=block.mean[p]*weight-dot(x,beta);
      score+=(1+lambda)*block.m/variance*(1-dot(z,z)-error*error/residual);
    }
    if(!Number.isFinite(criterion)||!Number.isFinite(score))return null;
    return {criterion,residual,lambda,R,score};
  }
  // Search all sampled local minima in log(1+lambda), explicitly including zero.
  // Reject unresolved large-ratio fits rather than treating a search cap as an estimate.
  function optimize(data){
    const limit=28,step=.5;
    const at=h=>profile(data,Math.expm1(h));
    const grid=Array.from({length:limit/step+1},(_,i)=>at(i*step));
    if(!grid[0])throw new Error('Residual variance is not estimable.');
    let best=grid[0];
    const value=r=>r?.criterion??Infinity;
    for(let i=0;i<grid.length-1;i++){
      const left=grid[i],right=grid[i+1];
      if(!left||!right||left.score>0||right.score<0)continue;
      let a=i*step,b=(i+1)*step,root=left;
      // Refine a stationary minimum by its score, not by comparing nearly
      // identical objective values at the limits of floating-point precision.
      for(let iter=0;iter<100;iter++){
        const mid=(a+b)/2;
        root=at(mid);
        if(!root)throw new Error('The REML profile became numerically singular.');
        if(root.score===0||b-a<1e-12)break;
        if(root.score<0)a=mid;else b=mid;
      }
      if(root.criterion<best.criterion)best=root;
    }
    const tolerance=Number.EPSILON*128*Math.max(1,Math.abs(grid[0].criterion));
    if(grid[0].criterion-best.criterion<=tolerance)best=grid[0];
    if(grid.some(candidate=>value(candidate)<best.criterion-tolerance)||
      !grid.at(-1)||grid.at(-1).score<0||Math.log1p(best.lambda)>limit-step)
      throw new Error('The variance ratio has no resolved finite optimum.');
    if(best.lambda>0&&Math.abs(best.score)>1e-8*Math.max(1,data.n-data.cellCount))
      throw new Error('The REML profile did not converge to a stationary point.');
    return best;
  }
  // Expected REML information and covariance derivatives in normalized response units.
  // Ph = X'V^-1 Dh V^-1 X, Qhj = X'V^-1 Dh V^-1 Dj V^-1 X.
  // With the subject eigenbasis the covariance derivatives commute.
  function information(data,fit,C){
    const p=data.cellCount,e=fit.residual,b=e*fit.lambda;
    const P=[matrix(p),matrix(p)],Q=Array.from({length:2},()=>[matrix(p),matrix(p)]),T=matrix(2);
    function accumulate(row,variance,d,multiplicity){
      for(let h=0;h<2;h++)for(let j=0;j<2;j++)T[h][j]+=multiplicity*d[h]*d[j];
      if(!row)return;
      const x=row.slice(0,p).map(v=>v/Math.sqrt(variance));
      for(let h=0;h<2;h++){
        addOuter(P[h],x,d[h]);
        for(let j=0;j<2;j++)addOuter(Q[h][j],x,d[h]*d[j]);
      }
    }
    for(const block of data.blocks){
      for(const row of block.within)accumulate(row,e,[1/e,0],1);
      const v=e+block.m*b;
      accumulate(block.mean,v,[1/v,block.m/v],1);
    }
    const CP=P.map(M=>multiply(C,M));
    const I=T.map((r,h)=>r.map((v,j)=>(v-2*trace(multiply(C,Q[h][j]))+trace(multiply(CP[h],CP[j])))/2));
    const W=inverseSPD(symmetric(I));
    const derivative=P.map(M=>multiply(multiply(C,M),C));
    const adjustment=matrix(p);
    for(let h=0;h<2;h++)for(let j=0;j<2;j++){
      addScaled(adjustment,Q[h][j],W[h][j]);
      addScaled(adjustment,multiply(multiply(P[h],C),P[j]),-W[h][j]);
    }
    const adjusted=C.map(r=>r.slice());
    addScaled(adjusted,multiply(multiply(C,adjustment),C),2);
    cholesky(symmetric(adjusted));
    return {varianceCovariance:W,derivative,adjusted:symmetric(adjusted)};
  }
  function fitRandomIntercept(observations,cellCount){
    try{
      const data=prepare(observations,cellCount),fit=optimize(data),p=data.cellCount;
      const R=fit.R.map(r=>r.slice(0,p)),beta=solveUpper(R,fit.R.map(r=>r[p]));
      const C=scale(covarianceFromUpper(R),fit.residual);
      const unit2=data.unit*data.unit;
      if(!Number.isFinite(unit2)||unit2===0)throw new Error('Response scale exceeds the numerical range.');
      const result={ok:true,method:'REML',cellCount:p,n:data.n,subjectCount:data.subjectCount,
        counts:data.counts,origin:data.origin,unit:data.unit,centeredCoefficients:beta,
        coefficients:beta.map(v=>data.origin+data.unit*v),
        residualVariance:fit.residual*unit2,subjectVariance:fit.residual*fit.lambda*unit2,
        covariance:scale(C,unit2),varianceRatio:fit.lambda,
        boundary:fit.lambda===0};
      if(!Number.isFinite(result.subjectVariance)||!Number.isFinite(result.residualVariance)||
        !(result.residualVariance>0)||result.coefficients.some(v=>!Number.isFinite(v))||
        result.covariance.some(row=>row.some(v=>!Number.isFinite(v))))
        throw new Error('REML estimates exceed the representable numerical range.');
      if(result.boundary)return {...result,inference:null,
        warning:'Zero random-effect variance: Kenward–Roger inference is not certified at the boundary.'};
      const info=information(data,fit,C);
      const adjustedCovariance=scale(info.adjusted,unit2);
      if(adjustedCovariance.some(row=>row.some(v=>!Number.isFinite(v))))
        throw new Error('Adjusted covariance exceeds the representable numerical range.');
      return {...result,adjustedCovariance,
        inference:{covariance:C,...info}};
    }catch(error){return {ok:false,message:error.message};}
  }
  // KR (1997) moment matching. The covariance model is linear in both variance
  // parameters, so all second covariance derivatives vanish exactly.
  function kenwardRoger(fit,L){
    try{
      if(!fit?.ok||!fit.inference)throw new Error('Interior REML fit required for Kenward–Roger inference.');
      const p=fit.cellCount,q=L?.length;
      if(!Number.isSafeInteger(q)||q<1||q>p||L.some(r=>!Array.isArray(r)||r.length!==p||r.some(x=>!Number.isFinite(x))))
        throw new Error('Invalid contrast matrix.');
      const {covariance:C,adjusted,derivative,varianceCovariance:W}=fit.inference;
      const Lt=transpose(L),project=A=>multiply(multiply(L,A),Lt);
      const inv=inverseSPD(project(C)),D=derivative.map(A=>multiply(inv,project(A)));
      let A1=0,A2=0;
      for(let i=0;i<2;i++)for(let j=0;j<2;j++){
        A1+=W[i][j]*trace(D[i])*trace(D[j]);
        A2+=W[i][j]*trace(multiply(D[i],D[j]));
      }
      if(!(A2>0)||!Number.isFinite(A1))throw new Error('Contrast degrees of freedom are not estimable.');
      const B=(A1+6*A2)/(2*q),g=((q+1)*A1-(q+4)*A2)/((q+2)*A2);
      const denom=3*q+2*(1-g),c1=g/denom,c2=(q-g)/denom,c3=(q+2-g)/denom;
      const E=1/(1-A2/q),V=(2/q)*(1+c1*B)/((1-c2*B)**2*(1-c3*B));
      const rho=V/(2*E*E),df=q===1?2/A2:4+(q+2)/(q*rho-1);
      const fScale=q===1?1:df/(E*(df-2));
      if(!(df>0&&Number.isFinite(df)&&fScale>0&&Number.isFinite(fScale)))
        throw new Error('Kenward–Roger moment matching failed.');
      // Neumaier summation preserves exact zero sums for balanced contrasts
      // even when the response has a large common offset.
      const estimate=L.map(row=>{
        let sum=0,correction=0;
        for(const v of row){
          const next=sum+v;
          correction+=Math.abs(sum)>=Math.abs(v)?(sum-next)+v:(v-next)+sum;
          sum=next;
        }
        return dot(row,fit.centeredCoefficients)+(sum+correction)*(fit.origin/fit.unit);
      });
      const contrastCov=project(adjusted),quadratic=dot(estimate,multiply(inverseSPD(contrastCov),estimate.map(x=>[x])).map(r=>r[0]));
      const F=fScale*quadratic/q;
      if(!Number.isFinite(F)||F<0)throw new Error('Invalid Kenward–Roger test statistic.');
      return {ok:true,method:'Kenward–Roger',dfNumerator:q,dfDenominator:df,F,fScale,
        estimate:estimate.map(x=>x*fit.unit),covariance:scale(contrastCov,fit.unit*fit.unit)};
    }catch(error){return {ok:false,message:error.message};}
  }
  const api=Object.freeze({fitRandomIntercept,kenwardRoger});
  (root.Shared=root.Shared||{}).mixedEffectsModel=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof self!=='undefined'?self:globalThis);

