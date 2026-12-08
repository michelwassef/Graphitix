/* DOM-free hierarchical clustering. Distances use RMS Euclidean or 1-r. */
(function(global){
  'use strict';
  const Shared=global.Shared=global.Shared||{};
  const momentsApi=Shared.numericMoments||(typeof require==='function'?require('./numericMoments.js'):null);
  const rankValues=values=>momentsApi.rankValues(values);

  function distanceBetweenVectors(vecA, vecB, metric){
    const length = Math.min(vecA?.length || 0, vecB?.length || 0);
    if(length === 0){
      if(metric==='euclidean') throw new RangeError('Euclidean clustering requires a shared observed coordinate for every compared pair.');
      return { distance: 1, count: 0 };
    }
    if(metric==='euclidean'){
      let count=0,scale=0,maxAbs=0;
      for(let i=0;i<length;i++){
        const a=vecA[i],b=vecB[i];
        if(!Number.isFinite(a)||!Number.isFinite(b)) continue;
        count++;
        scale=Math.max(scale,Math.abs(a-b));
        maxAbs=Math.max(maxAbs,Math.abs(a),Math.abs(b));
      }
      if(!count) throw new RangeError('Euclidean clustering requires a shared observed coordinate for every compared pair.');
      if(scale===0) return {distance:0,count};
      const overflow=!Number.isFinite(scale);
      if(overflow) scale=maxAbs;
      let squares=0;
      for(let i=0;i<length;i++){
        const a=vecA[i],b=vecB[i];
        if(!Number.isFinite(a)||!Number.isFinite(b)) continue;
        const difference=overflow?a/scale-b/scale:(a-b)/scale;
        squares+=difference*difference;
      }
      const distance=scale*Math.sqrt(squares/count);
      if(!Number.isFinite(distance)) throw new RangeError('Euclidean distance exceeds the representable numerical range.');
      return {distance,count};
    }
    let geometry;
    if(metric==='spearman'){
      const xs=[],ys=[];
      for(let i=0;i<length;i++){
        if(Number.isFinite(vecA[i])&&Number.isFinite(vecB[i])){
          xs.push(vecA[i]);ys.push(vecB[i]);
        }
      }
      geometry=momentsApi.pairedGeometry(rankValues(xs),rankValues(ys));
    }else{
      geometry=momentsApi.pairedGeometry(vecA,vecB,metric!=='uncentered');
    }
    const {count,r:corr}=geometry;
    if(!count) return { distance: 1, count: 0 };
    const normalizedCorr = Number.isFinite(corr) ? Math.max(-1, Math.min(1, corr)) : NaN;
    const distance = Number.isFinite(normalizedCorr) ? 1 - normalizedCorr : 1;
    return { distance, count, corr: normalizedCorr };
  }

  function packedDistanceIndex(size, i, j){
    if(i === j){ return -1; }
    let a = i;
    let b = j;
    if(a > b){
      a = j;
      b = i;
    }
    return (a * (2 * size - a - 1)) / 2 + (b - a - 1);
  }

  const MAX_EXACT_PACKED_DISTANCE_BYTES = 128 * 1024 * 1024;

  function flattenTree(root){
    const order = [];
    const stack = root ? [root] : [];
    while(stack.length){
      const node = stack.pop();
      if(!node.left || !node.right){
        const index = Array.isArray(node.indices) ? node.indices[0] : null;
        if(Number.isInteger(index)){
          order.push(index);
        }
        continue;
      }
      stack.push(node.right);
      stack.push(node.left);
    }
    return order;
  }

  function clusterTwoPointCorrelation(items, vectors, linkage){
    const steps = [];
    let maxDistance = 0;
    const mergeNodes = (first, second, distance) => {
      const left = first.minIndex <= second.minIndex ? first : second;
      const right = left === first ? second : first;
      const merged = {
        left,
        right,
        distance,
        minIndex: Math.min(first.minIndex, second.minIndex),
        size: first.size + second.size
      };
      steps.push({ left: [left.minIndex], right: [right.minIndex], distance });
      maxDistance = Math.max(maxDistance, distance);
      return merged;
    };
    const groups = new Map([
      ['ascending', []],
      ['descending', []],
      ['neutral', []]
    ]);
    items.forEach((item, position) => {
      const index = Number.isInteger(item?.index) ? item.index : position;
      const vector = vectors[position] || [];
      const difference = vector.length >= 2 && Number.isFinite(vector[0]) && Number.isFinite(vector[1])
        ? vector[0] - vector[1]
        : 0;
      const kind = difference < 0 ? 'ascending' : (difference > 0 ? 'descending' : 'neutral');
      groups.get(kind).push({
        indices: [index],
        left: null,
        right: null,
        distance: 0,
        minIndex: index,
        size: 1
      });
    });
    let nextId = 0;
    const active = [];
    groups.forEach((leaves, kind) => {
      let level = leaves.sort((a, b) => a.minIndex - b.minIndex);
      const withinDistance = kind === 'neutral' ? 1 : 0;
      while(level.length > 1){
        const next = [];
        for(let index = 0; index < level.length; index += 2){
          next.push(level[index + 1]
            ? mergeNodes(level[index], level[index + 1], withinDistance)
            : level[index]);
        }
        level = next;
      }
      if(level[0]){
        active.push({ id: nextId++, kind, node: level[0], size: level[0].size });
      }
    });
    const distances = new Map();
    const distanceKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
    const initialDistance = (kindA, kindB) => {
      if(kindA === 'neutral' || kindB === 'neutral'){ return 1; }
      return kindA === kindB ? 0 : 2;
    };
    for(let first = 0; first < active.length; first += 1){
      for(let second = first + 1; second < active.length; second += 1){
        distances.set(
          distanceKey(active[first].id, active[second].id),
          initialDistance(active[first].kind, active[second].kind)
        );
      }
    }
    while(active.length > 1){
      let bestFirst = 0;
      let bestSecond = 1;
      let bestDistance = distances.get(distanceKey(active[0].id, active[1].id));
      for(let first = 0; first < active.length; first += 1){
        for(let second = first + 1; second < active.length; second += 1){
          const distance = distances.get(distanceKey(active[first].id, active[second].id));
          if(distance < bestDistance){
            bestFirst = first;
            bestSecond = second;
            bestDistance = distance;
          }
        }
      }
      const clusterA = active[bestFirst];
      const clusterB = active[bestSecond];
      const merged = {
        id: nextId++,
        kind: 'merged',
        node: mergeNodes(clusterA.node, clusterB.node, bestDistance),
        size: clusterA.size + clusterB.size
      };
      active.splice(bestSecond, 1);
      active.splice(bestFirst, 1);
      active.forEach(other => {
        const distanceA = distances.get(distanceKey(clusterA.id, other.id));
        const distanceB = distances.get(distanceKey(clusterB.id, other.id));
        let distance;
        if(linkage === 'single'){
          distance = Math.min(distanceA, distanceB);
        }else if(linkage === 'complete'){
          distance = Math.max(distanceA, distanceB);
        }else{
          distance = ((clusterA.size * distanceA) + (clusterB.size * distanceB)) / merged.size;
        }
        distances.set(distanceKey(merged.id, other.id), distance);
      });
      active.push(merged);
    }
    const root = active[0]?.node || null;
    return {
      order: flattenTree(root),
      tree: root,
      steps,
      maxDistance,
      algorithm: 'two-point-correlation',
      baseDistances: { size: items.length, values: [] }
    };
  }

  function normalizeCompleteCorrelationVectors(vectors){
    const dimension = vectors[0]?.length || 0;
    if(dimension < 2 || !vectors.every(vector => vector.length === dimension)){
      return null;
    }
    const normalized = new Float64Array(vectors.length * dimension);
    for(let row = 0; row < vectors.length; row += 1){
      const vector = vectors[row];
      if(!momentsApi.unitVector(dimension,i=>vector[i],(i,value)=>{normalized[row*dimension+i]=value;})) return null;
    }
    return { dimension, values: normalized };
  }

  function clusterAverageCorrelation(items, normalizedVectors){
    const countItems = items.length;
    const dimension = normalizedVectors.dimension;
    const sums = normalizedVectors.values;
    const activeSlots = Array.from({ length: countItems }, (_, index) => index);
    const activePositions = new Uint32Array(countItems);
    for(let index = 0; index < countItems; index += 1){
      activePositions[index] = index;
    }
    const sizes = new Uint32Array(countItems);
    sizes.fill(1);
    const nodes = items.map((item, position) => {
      const index = Number.isInteger(item?.index) ? item.index : position;
      return {
        indices: [index],
        left: null,
        right: null,
        distance: 0,
        minIndex: index,
        size: 1
      };
    });
    const steps = [];
    const chain = [];
    let activeCount = countItems;
    let maxDistance = 0;
    const firstActive = () => activeSlots[0] ?? -1;
    const removeActiveSlot = slot => {
      const position = activePositions[slot];
      const last = activeSlots.pop();
      if(position < activeSlots.length){
        activeSlots[position] = last;
        activePositions[last] = position;
      }
    };
    const distanceBetweenClusters = (first, second) => {
      const firstOffset = first * dimension;
      const secondOffset = second * dimension;
      let dot;
      if(dimension === 3){
        dot = (sums[firstOffset] * sums[secondOffset])
          + (sums[firstOffset + 1] * sums[secondOffset + 1])
          + (sums[firstOffset + 2] * sums[secondOffset + 2]);
      }else{
        dot = 0;
        for(let column = 0; column < dimension; column += 1){
          dot += sums[firstOffset + column] * sums[secondOffset + column];
        }
      }
      return Math.max(0,Math.min(2,1-dot/(sizes[first]*sizes[second])));
    };
    const nearestActive = slot => {
      let nearest = -1;
      let nearestDistance = Infinity;
      for(let position = 0; position < activeSlots.length; position += 1){
        const candidate = activeSlots[position];
        if(candidate === slot){ continue; }
        const distance = distanceBetweenClusters(slot, candidate);
        if(distance < nearestDistance || (distance === nearestDistance && candidate < nearest)){
          nearest = candidate;
          nearestDistance = distance;
        }
      }
      return { slot: nearest, distance: nearestDistance };
    };

    while(activeCount > 1){
      if(!chain.length){
        chain.push(firstActive());
      }
      const current = chain[chain.length - 1];
      const nearest = nearestActive(current);
      if(nearest.slot < 0){ break; }
      if(chain.length < 2 || nearest.slot !== chain[chain.length - 2]){
        chain.push(nearest.slot);
        continue;
      }
      const slotA = chain[chain.length - 2];
      const slotB = chain[chain.length - 1];
      const keep = Math.min(slotA, slotB);
      const drop = Math.max(slotA, slotB);
      const nodeA = nodes[slotA];
      const nodeB = nodes[slotB];
      const left = nodeA.minIndex <= nodeB.minIndex ? nodeA : nodeB;
      const right = left === nodeA ? nodeB : nodeA;
      const mergeDistance = Number.isFinite(nearest.distance) ? nearest.distance : 1;
      const keepOffset = keep * dimension;
      const dropOffset = drop * dimension;
      for(let column = 0; column < dimension; column += 1){
        sums[keepOffset + column] += sums[dropOffset + column];
        sums[dropOffset + column] = 0;
      }
      const mergedSize = sizes[slotA] + sizes[slotB];
      nodes[keep] = {
        left,
        right,
        distance: mergeDistance,
        minIndex: Math.min(nodeA.minIndex, nodeB.minIndex),
        size: mergedSize
      };
      nodes[drop] = null;
      sizes[keep] = mergedSize;
      sizes[drop] = 0;
      removeActiveSlot(drop);
      activeCount -= 1;
      steps.push({ left: [left.minIndex], right: [right.minIndex], distance: mergeDistance });
      maxDistance = Math.max(maxDistance, mergeDistance);
      chain.length = 0;
    }
    const rootSlot = firstActive();
    const root = rootSlot >= 0 ? nodes[rootSlot] : null;
    return {
      order: flattenTree(root),
      tree: root,
      steps,
      maxDistance,
      algorithm: 'average-correlation-vector',
      baseDistances: { size: countItems, values: [] }
    };
  }

  function hierarchicalCluster(items, metric, linkage){
    if(!['pearson','spearman','uncentered','euclidean'].includes(metric)
      ||!['single','complete','average','centroid'].includes(linkage)){
      throw new RangeError('Unsupported clustering metric or linkage.');
    }
    const countItems = Array.isArray(items) ? items.length : 0;
    if(countItems === 0){
      return { order: [], tree: null, maxDistance: 0, steps: [], baseDistances: { size: 0, values: [] } };
    }
    if(countItems === 1){
      const index = Number.isInteger(items[0]?.index) ? items[0].index : 0;
      return {
        order: [index],
        tree: { indices: [index], left: null, right: null, distance: 0 },
        maxDistance: 0,
        steps: [],
        baseDistances: { size: 1, values: [] }
      };
    }

    const rawVectors=items.map(item=>Array.isArray(item?.vector)?item.vector:[]);
    // Only complete equal-length vectors may reuse their ranks across pairs.
    // Centroid Spearman must rank each newly formed centroid, not average ranks.
    const reuseRanks=metric==='spearman'&&linkage!=='centroid'
      &&rawVectors.every(vector=>vector.length===rawVectors[0].length&&vector.every(Number.isFinite));
    const vectors=reuseRanks?rawVectors.map(rankValues):rawVectors;
    const effectiveMetric=reuseRanks?'pearson':metric;
    if(effectiveMetric === 'pearson'
      && linkage !== 'centroid'
      && vectors.every(vector => vector.length <= 2)){
      return clusterTwoPointCorrelation(items, vectors, linkage);
    }
    if(effectiveMetric === 'pearson' && linkage === 'average'){
      const normalizedVectors = normalizeCompleteCorrelationVectors(vectors);
      if(normalizedVectors){
        return clusterAverageCorrelation(items, normalizedVectors);
      }
    }

    const packedBytes = ((countItems * (countItems - 1)) / 2) * Float64Array.BYTES_PER_ELEMENT;
    if(packedBytes > MAX_EXACT_PACKED_DISTANCE_BYTES){
      throw new RangeError('Exact hierarchical clustering exceeds the distance-matrix memory limit.');
    }

    const baseDistanceStore = {
      size: countItems,
      values: new Float64Array((countItems * (countItems - 1)) / 2)
    };
    const baseValues = baseDistanceStore.values;
    const writeBaseDistance = (i, j, value) => {
      if(i === j){ return; }
      const idx = packedDistanceIndex(countItems, i, j);
      if(idx >= 0){
        baseValues[idx] = value;
      }
    };
    const readBaseDistance = (i, j) => {
      if(i === j){ return 0; }
      const idx = packedDistanceIndex(countItems, i, j);
      if(idx < 0){ return 0; }
      return baseValues[idx];
    };

    for(let i = 0; i < countItems; i += 1){
      for(let j = i + 1; j < countItems; j += 1){
        const { distance } = distanceBetweenVectors(vectors[i], vectors[j], effectiveMetric);
        writeBaseDistance(i,j,distance);
      }
    }

    const clusters = items.map((item, position) => {
      const index = Number.isInteger(item?.index) ? item.index : position;
      return {
        indices: [index],
        left: null,
        right: null,
        distance: 0,
        minIndex: index,
        size: 1
      };
    });
    const active = new Uint8Array(countItems);
    active.fill(1);
    const sizes = new Uint32Array(countItems);
    sizes.fill(1);
    const nodes = clusters.slice();
    // Centroid linkage is a global-minimum algorithm, not a reducible
    // linkage. Missing coordinates have their own observed counts.
    const centroids=linkage==='centroid'?vectors.map(vector=>vector.slice()):null;
    const observedCounts=centroids?vectors.map(vector=>Uint32Array.from(vector,value=>Number.isFinite(value)?1:0)):null;
    const steps = [];
    let maxDistance = 0;
    let activeCount = countItems;
    const chain = [];
    const firstActive = () => {
      for(let index = 0; index < countItems; index += 1){
        if(active[index]){ return index; }
      }
      return -1;
    };
    const nearestActive = slot => {
      let nearest = -1;
      let nearestDistance = Infinity;
      for(let candidate = 0; candidate < countItems; candidate += 1){
        if(candidate === slot || !active[candidate]){ continue; }
        const distance = readBaseDistance(slot, candidate);
        if(distance < nearestDistance || (distance === nearestDistance && candidate < nearest)){
          nearest = candidate;
          nearestDistance = distance;
        }
      }
      return { slot: nearest, distance: nearestDistance };
    };
    const mergeCentroids=(keep,drop)=>{
      const a=centroids[keep],b=centroids[drop];
      const na=observedCounts[keep],nb=observedCounts[drop];
      const length=Math.max(a.length,b.length);
      const values=new Array(length),counts=new Uint32Array(length);
      for(let i=0;i<length;i++){
        const ca=na[i]||0,cb=nb[i]||0;
        counts[i]=ca+cb;
        if(!ca||!cb){values[i]=ca?a[i]:cb?b[i]:NaN;continue;}
        // Convex combination avoids overflow from count * value.
        values[i]=a[i]*(ca/counts[i])+b[i]*(cb/counts[i]);
      }
      centroids[keep]=values;
      observedCounts[keep]=counts;
      centroids[drop]=null;
      observedCounts[drop]=null;
    };
    // Cache each row's nearest active neighbor. After a merge only rows
    // whose minimum was replaced need a full rescan. This retains exact
    // global selection even when centroid heights decrease.
    const nearestRows=centroids?new Array(countItems):null;
    if(nearestRows) for(let i=0;i<countItems;i++) nearestRows[i]=nearestActive(i);
    const globalMinimum=()=>{
      let slotA=-1,slotB=-1,distance=Infinity;
      for(let i=0;i<countItems;i++){
        if(!active[i]) continue;
        const row=nearestRows[i];
        if(row.slot>=0&&row.distance<distance){
          slotA=i;slotB=row.slot;distance=row.distance;
        }
      }
      return {slotA,slotB,distance};
    };

    while(activeCount > 1){
      let slotA,slotB,distance;
      if(centroids){
        ({slotA,slotB,distance}=globalMinimum());
        if(slotA<0||slotB<0) throw new Error('No estimable centroid merge.');
      }else{
        if(!chain.length) chain.push(firstActive());
        const current=chain[chain.length-1];
        const nearest=nearestActive(current);
        if(nearest.slot<0) throw new Error('No estimable cluster merge.');
        if(chain.length<2||nearest.slot!==chain[chain.length-2]){
          chain.push(nearest.slot);
          continue;
        }
        slotA=chain[chain.length-2];
        slotB=current;
        distance=nearest.distance;
      }
      const keep = Math.min(slotA, slotB);
      const drop = Math.max(slotA, slotB);
      const nodeA = nodes[slotA];
      const nodeB = nodes[slotB];
      const left = nodeA.minIndex <= nodeB.minIndex ? nodeA : nodeB;
      const right = left === nodeA ? nodeB : nodeA;
      const sizeA = sizes[slotA];
      const sizeB = sizes[slotB];
      const mergeDistance=distance;
      if(centroids) mergeCentroids(keep,drop);
      const merged = {
        left,
        right,
        distance: mergeDistance,
        minIndex: Math.min(nodeA.minIndex, nodeB.minIndex),
        size: sizeA + sizeB
      };

      for(let other = 0; other < countItems; other += 1){
        if(!active[other] || other === slotA || other === slotB){ continue; }
        const distanceA = readBaseDistance(slotA, other);
        const distanceB = readBaseDistance(slotB, other);
        let nextDistance;
        if(linkage === 'single'){
          nextDistance = Math.min(distanceA, distanceB);
        }else if(linkage === 'complete'){
          nextDistance = Math.max(distanceA, distanceB);
        }else if(linkage === 'centroid'){
          nextDistance = distanceBetweenVectors(centroids[keep],centroids[other],effectiveMetric).distance;
        }else{
          nextDistance = distanceA*(sizeA/(sizeA+sizeB))+distanceB*(sizeB/(sizeA+sizeB));
        }
        writeBaseDistance(keep,other,nextDistance);
      }

      nodes[keep] = merged;
      sizes[keep] = sizeA + sizeB;
      active[drop] = 0;
      nodes[drop] = null;
      sizes[drop] = 0;
      activeCount -= 1;
      steps.push({ left: [left.minIndex], right: [right.minIndex], distance: mergeDistance });
      maxDistance = Math.max(maxDistance, mergeDistance);
      if(nearestRows){
        nearestRows[keep]=nearestActive(keep);
        nearestRows[drop]=null;
        for(let i=0;i<countItems;i++){
          if(!active[i]||i===keep) continue;
          const row=nearestRows[i],d=readBaseDistance(i,keep);
          if(row.slot===keep||row.slot===drop) nearestRows[i]=nearestActive(i);
          else if(d<row.distance||(d===row.distance&&keep<row.slot)) nearestRows[i]={slot:keep,distance:d};
        }
      }else chain.length=0;
    }

    const rootSlot = firstActive();
    const root = rootSlot >= 0 ? nodes[rootSlot] : null;
    if(!root){
      return {
        order: clusters.map(cluster => cluster.minIndex),
        tree: null,
        steps,
        maxDistance,
        baseDistances: { size: countItems, values: [] }
      };
    }
    const order = flattenTree(root);
    return {
      order,
      tree: root,
      steps,
      maxDistance,
      algorithm: centroids?'exact-centroid':'nearest-neighbor-chain',
      baseDistances: { size: countItems, values: [] }
    };
  }

  const api=Shared.heatmapClustering=Object.freeze({hierarchicalCluster,distanceBetweenVectors});
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
})(typeof self!=='undefined'?self:globalThis);
