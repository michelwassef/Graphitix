'use strict';
const { attachLinkedSourceEditor } = require('../../test-support/linkedSourceEditorFixture.cjs');

describe('workspace dataset ownership', () => {
  let session, store, left, right, independent, grids;
  beforeEach(() => {
    jest.resetModules();
    window.Shared = { isDebugEnabled: () => false };
    window.Main = {};
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/undo.js');
    require('../../js/main/session.js');
    session = window.Main.session;
    store = session.linkedDatasetStore;
    const create = title => session.createTab({ type: 'box', title,
      payload: { type: 'box', data: [['A', 'B'], [1, 2]], config: { title } } });
    left = create('Left'); right = create('Right'); independent = create('Independent');
    session.workspaceState.tabs.push(left, right, independent);
    store.makeLink(left, right);
    left.linkedDatasetRevision = right.linkedDatasetRevision = store.get(left.datasetId).revision;
    session.workspaceState.activeTabId = left.id;
    grids = new Map([left, right, independent].map(tab => [tab.id, attachLinkedSourceEditor({
      __workspaceTabId: tab.id,
      matrix: tab.payload.data.map(row => row.slice()),
      getSourceData() { return this.matrix; },
      loadData(data) { this.matrix = data; }
    })]));
    // Exercise production owner resolution and DataViews discovery, rather
    // than maintaining a second implementation of their shared contract.
    require('../../js/shared/hot.js');
    window.Shared.hot.__tabTablePools.box = {
      byTab: Object.fromEntries(Array.from(grids, ([id, instance]) => [id, { instance }]))
    };
    session.clearSessionDirty('fixture');
  });
  afterEach(() => {
    window.Shared.undoManager.clearAll();
    delete window.Main;
    delete window.Shared;
  });
  test('grouped reduction uses physical owner masks and independent result roles', () => {
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    const api = window.Shared.linkedDatasets;
    const data = [['A','','B',''],['Early','Late','Early','Late'],
      [1,10,9,100],[3,20,7,''],[100,30,5,300],[5,'',3,500]];
    const record = {id:'grouped-source',revision:7,cells:data,
      rowIds:[31,32,41,43,47,51],columnIds:[15,19,21,29]};
    const payload = {type:'box',data,config:{tableFormat:'grouped',
      grouped:{replicatesPerGroup:2,groups:['A','B'],conditions:['Early','Late']}},
      exclusions:{rows:[3],cols:[1],cells:[[4,0],[5,3]]}};
    const plan = api.prepareGroupedReduction(record,payload,'source-owner');
    expect(plan.data).toEqual([['','A','B'],['Early',3,5],['Late',null,200]]);
    expect(plan.computation.mask).toEqual({rows:[43],cols:[19],cells:[[47,15],[51,29]]});
    expect(plan.computation.resultAxes).toEqual({rows:[[15,21],[19,29]],columns:[[15,19],[21,29]]});
    const restored = JSON.parse(JSON.stringify(plan.computation));
    expect(api.computePrimaryData(data,restored)).toEqual(plan.data);
    const target = {type:'heatmap',data:plan.data,config:{},exclusions:{rows:[1],cols:[],cells:[]}};
    const binding = {role:'primary',datasetId:record.id,computed:restored};
    expect(api.projectBinding(target,binding,record)).toEqual({payload:target,binding});
    expect(api.sourceAxes.resolveOwner(target,binding,record)).toBeNull();
    expect(api.projectPayload(target,data,{binding,preserveShape:true}).exclusions).toEqual(target.exclusions);
    expect(api.prepareGroupedReduction(record,{...payload,exclusions:null},'peer-owner').data)
      .toEqual([['','A','B'],['Early',4,6],['Late',20,300]]);
    expect(() => api.projectBinding(target,binding,{...record,revision:8})).toThrow('current source-owner admission');
    expect(() => api.computePrimaryData(data,{...restored,mask:{...restored.mask,rows:[999]}})).toThrow('exclusion proof');
    expect(() => api.computePrimaryData(data,{...restored,resultAxes:{...restored.resultAxes,rows:[[15,19],[21,29]]}})).toThrow('role proof');
    const changed = data.map(row=>row.slice());
    changed[2][0]='=1+1';
    expect(() => api.prepareGroupedReduction({...record,cells:changed},{...payload,data:changed},'source-owner')).toThrow('formula observations');
  });
  test('projected grouped reduction uses canonical physical cells and the ordinary median engine', () => {
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    const api = window.Shared.linkedDatasets;
    const canonical = [['','A','A','B','B'], ['Early',1,9,21,29], ['Late',3,7,23,27]];
    const rowIds = [10,20,30], columnIds = [1,2,3,4,5];
    const record = { id:'source', revision:7, cells:canonical, rowIds, columnIds };
    const projection = {
      version:1, width:5, sourceRowIds:rowIds,
      cells:[[1,null,3,null],[5,10,5,10],[6,11,8,13],[7,12,9,14]],
      local:[['','','',''],['','','',''],['','','',''],['','','','']],
      hasRepeatedCells:true
    };
    const data = api.projectData(canonical, projection);
    const payload = {type:'box',data,config:{tableFormat:'grouped',
      grouped:{replicatesPerGroup:2,groups:['A','B'],conditions:['Early','Late']}},
      exclusions:{rows:[],cols:[1],cells:[[2,0],[3,2]]}};
    const { computation, data:result } = api.prepareGroupedReduction(record,payload,'source-owner',projection);
    expect(result).toEqual([['','A','B'],['Early',9,21],['Late',null,25]]);
    expect(computation.mask).toEqual({rows:[],cols:[],cells:[[20,2],[30,2],[30,3],[20,5]]});
    expect(computation.resultAxes).toEqual({
      rows:[['r:20/c:2','r:20/c:4','r:20/c:3','r:20/c:5'],['r:30/c:2','r:30/c:4','r:30/c:3','r:30/c:5']],
      columns:[['r:20/c:2','r:30/c:2','r:20/c:3','r:30/c:3'],['r:20/c:4','r:30/c:4','r:20/c:5','r:30/c:5']]
    });
    const restored = JSON.parse(JSON.stringify(computation));
    expect(api.computePrimaryData(canonical,restored)).toEqual(result);
    const edited = canonical.map(row=>row.slice());
    edited[1][2]=11;
    const next = api.prepareGroupedReduction({...record,cells:edited,revision:8},
      {...payload,data:api.projectData(edited,projection)},'source-owner',projection);
    expect(next.data).toEqual([['','A','B'],['Early',11,21],['Late',null,25]]);
    expect(next.computation.resultAxes).toEqual(computation.resultAxes);
    expect(()=>api.computePrimaryData(canonical,{...restored,mask:{rows:[],cols:[],cells:[[20,1]]}}))
      .toThrow('exclusion proof');
    const duplicate = {...projection,cells:projection.cells.map(row=>row.slice())};
    duplicate.cells[3][0]=duplicate.cells[2][0];
    expect(()=>api.prepareGroupedReduction(record,{...payload,data:api.projectData(canonical,duplicate)},'source-owner',duplicate))
      .toThrow('role proof');
    expect(()=>api.prepareGroupedReduction(record,payload,'source-owner',{...projection,sourceRowIds:[10,30,20]}))
      .toThrow('role proof');
  });
  test('grouped recipes retain independent scientific methods and label intent on one source', () => {
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    const api=window.Shared.linkedDatasets;
    const data=[['Control','','Treatment',''],['Early','Late','Early','Late'],[1,2,-2,4],[2,'',0,4],[9,'',2,'']];
    const record={id:'source',revision:4,cells:data,rowIds:[1,2,3,4,5],columnIds:[6,7,8,9]};
    const payload={type:'box',data,config:{tableFormat:'grouped',grouped:{replicatesPerGroup:2,
      groups:['Control','Treatment'],conditions:['Early','Late']}}};
    const prepare=method=>api.prepareGroupedReduction(record,payload,'owner',null,{method,rowLabelMode:'ordinal',columnLabelMode:'ordinal'});
    const median=prepare('median'), mean=prepare('mean');
    expect(median.data).toEqual([['','A','B'],['1',2,0],['2',2,4]]);
    expect(mean.data).toEqual([['','A','B'],['1',4,0],['2',2,4]]);
    expect(prepare('geomean').data[1][1]).toBeCloseTo(Math.cbrt(18),12);
    expect(prepare('geomean').data[1][2]).toBeNull();
    expect(prepare('sd').data[1][1]).toBeCloseTo(Math.sqrt(19),12);
    expect(prepare('sd').data[2]).toEqual(['2',0,0]);
    expect(prepare('sem').data[1][1]).toBeCloseTo(Math.sqrt(19/3),12);
    expect(prepare('cv').data[1][1]).toBeCloseTo(Math.sqrt(19)/4,12);
    expect(prepare('cv').data[1][2]).toBeNull();
    const negative=data.map(row=>row.slice());
    negative[2][0]=-1;negative[3][0]=-2;negative[4][0]=-9;
    expect(api.prepareGroupedReduction({...record,cells:negative},{...payload,data:negative},'owner',null,{method:'cv'}).data[1][1])
      .toBeCloseTo(Math.sqrt(19)/4,12);
    expect(mean.computation.resultAxes).toEqual(median.computation.resultAxes);
    const source={type:'box',datasetId:'source',dataBindings:[{groupedReductionOwnerKey:'owner'}],payload};
    const targets=[median,mean].map(plan=>({type:'heatmap',datasetId:'source',dataBindings:[{computed:plan.computation}],payload:{data:plan.data}}));
    expect(()=>api.validateGroupedReductionOwners([source,...targets],()=>record)).not.toThrow();
    expect(api.computePrimaryData(data,JSON.parse(JSON.stringify(mean.computation)))).toEqual(mean.data);
    expect(()=>prepare('unknown')).toThrow('Invalid grouped reduction recipe');
    expect(()=>api.computePrimaryData(data,{...mean.computation,rowLabelMode:'unknown'})).toThrow('Invalid grouped reduction recipe');
    expect(()=>api.validateGroupedReductionOwners([source,targets[0],{...targets[1],payload:targets[0].payload}],()=>record))
      .toThrow('differs from its committed source owner');
  });
  test.each([
    ['complete', require('../fixtures/prism-grouped-reduction-oracle.json')],
    ['sparse and degenerate', require('../fixtures/prism-grouped-reduction-edge-oracle.json')]
  ])('all six grouped reductions match independently authored native %s numerical references', (_, {source, methods}) => {
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    require('../../js/shared/quantitativeRamp.js');
    const api = window.Shared.linkedDatasets;
    const groups = ['A','B','C','D'];
    const conditions = source.map((_, index) => `Condition ${index + 1}`);
    const data = [groups.flatMap(group => [group,...conditions.slice(1).map(() => '')]), groups.flatMap(() => conditions),
      ...Array.from({length:8},(_,replicate)=>groups.flatMap((_,g)=>conditions.map((_,c)=>source[c][g][replicate])))];
    const record = {id:'native-observations',revision:0,cells:data,rowIds:data.map((_,i)=>i),columnIds:data[0].map((_,i)=>i)};
    const payload = {type:'box',data,config:{tableFormat:'grouped',grouped:{replicatesPerGroup:conditions.length,groups,conditions}}};
    for (const [method, reference] of Object.entries(methods)) {
      const {data:result} = api.prepareGroupedReduction(record,payload,'source-owner',null,{method});
      const values = result.slice(1).map(row=>row.slice(1));
      const finite = values.flat().filter(Number.isFinite);
      const min = Math.min(...finite), max = Math.max(...finite);
      expect(min).toBeCloseTo(reference.range[0],12);
      expect(max).toBeCloseTo(reference.range[1],12);
      const scale = window.Shared.quantitativeRamp.compileScale({min,max},'magma-256',{interpolation:'toward-next'});
      values.forEach((row,r)=>row.forEach((value,c)=>{
        const expected = reference.values[r][c];
        if(expected === null) {
          expect(value).toBeNull();
          expect(reference.colors[r][c]).toBe('#ffffff');
        } else {
          expect(value).toBeCloseTo(expected,12);
          const rgb = scale.colorForValue(value).match(/\d+/g).map(Number);
          expect('#'+rgb.map(channel=>channel.toString(16).padStart(2,'0')).join('')).toBe(reference.colors[r][c]);
        }
      }));
    }
  });
  test.each(['sd', 'sem', 'cv'])('legacy %s singleton proofs retain exact results and reject mismatched archives', method => {
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    const api = window.Shared.linkedDatasets;
    const data = [['A','','',''],['Positive','Zero','Negative','Empty'],[2,0,-5,'']];
    const record = {id:'legacy',revision:4,cells:data,rowIds:[1,2,3],columnIds:[5,6,7,8]};
    const payload = {type:'box',data,config:{tableFormat:'grouped',grouped:{replicatesPerGroup:4,
      groups:['A'],conditions:data[1]}}};
    const current = api.prepareGroupedReduction(record,payload,'source-owner',null,{method});
    expect(current.computation.singletonPolicy).toBe('zero');
    expect(current.data.slice(1).map(row=>row[1])).toEqual([0,0,0,null]);
    const legacy = {...current.computation};
    delete legacy.singletonPolicy;
    const restored = api.prepareGroupedReduction(record,payload,'source-owner',null,legacy);
    expect(restored.computation).toEqual(legacy);
    expect(restored.data.slice(1).map(row=>row[1])).toEqual([null,null,null,null]);
    const labelEdit=api.editGroupedReductionEndpoint(legacy,{rowLabelMode:'ordinal'});
    expect(labelEdit.singletonPolicy).toBeUndefined();
    expect(api.prepareGroupedReduction(record,payload,'source-owner',null,labelEdit).data.slice(1))
      .toEqual([['1',null],['2',null],['3',null],['4',null]]);
    const changedMethod=api.editGroupedReductionEndpoint(legacy,{method:'mean'});
    expect(changedMethod.singletonPolicy).toBeUndefined();
    expect(api.editGroupedReductionEndpoint(changedMethod,{method}).singletonPolicy).toBe('zero');
    const source = {type:'box',datasetId:record.id,dataBindings:[{groupedReductionOwnerKey:'source-owner'}],payload};
    const target = {type:'heatmap',datasetId:record.id,dataBindings:[{computed:legacy}],payload:{data:restored.data}};
    expect(()=>api.validateGroupedReductionOwners([source,target],()=>record)).not.toThrow();
    expect(()=>api.validateGroupedReductionOwners([source,{...target,payload:{data:current.data}}],()=>record))
      .toThrow('differs from its committed source owner');
    expect(()=>api.computePrimaryData(data,{...legacy,singletonPolicy:'invalid'})).toThrow('singleton policy');
    const changed = [...data,[4,0,-3,'']];
    const next = api.prepareGroupedReduction({...record,cells:changed,rowIds:[1,2,3,4],revision:5},
      {...payload,data:changed},'source-owner',null,legacy);
    expect(next.computation.singletonPolicy).toBeUndefined();
    expect(next.data[1][1]).toBeGreaterThan(0);
    expect(next.data[4][1]).toBeNull();
  });
  test('grouped result role edits preserve independent masks by reciprocal physical overlap and restore deleted roles', () => {
    const api = window.Shared.linkedDatasets;
    const before = {rows:[[15,21,31],[19,29,39]],columns:[[15,19],[21,29],[31,39]]};
    const after = {rows:[[31,15],[39,19]],columns:[[31,39],[15,19]]};
    const payload = {type:'heatmap',config:{},exclusions:{rows:[2],cols:[2],cells:[[1,2],[2,3]]},
      filters:{columns:{c2:{kind:'numeric'},c3:{kind:'text'}}}};
    const ui={columnWidths:{c2:160,c3:180},selection:{from:{row:2,col:3},to:{row:2,col:3}}};
    const next=api.planGroupedResultRoleChange(payload,before,after,ui);
    expect(next.payload.exclusions).toEqual({rows:[2],cols:[],cells:[[2,1]]});
    expect(next.payload.filters.columns).toEqual({c1:{kind:'text'}});
    expect(next.tableUi.columnWidths).toEqual({c1:180});
    expect(next.tableUi.selection).toEqual({from:{row:2,col:1},to:{row:2,col:1}});
    const undo=api.planGroupedResultRoleChange(next.payload,after,before,next.tableUi,next.detached);
    expect(undo.payload.exclusions).toEqual(payload.exclusions);
    expect(undo.payload.filters).toEqual(payload.filters);
    expect(undo.tableUi).toEqual(ui);
    expect(api.planGroupedResultRoleChange(payload,before,{rows:[[15,19,21,29,31,39]],columns:before.columns},ui)).toBeNull();
    // Three two-condition groups become two three-condition groups. No
    // ambiguous role inherits an exclusion or column presentation, and
    // reversing the same physical partition restores the retired metadata.
    const regrouped={rows:[[15,29],[19,31],[21,39]],columns:[[15,19,21],[29,31,39]]};
    const changed=api.planGroupedResultRoleChange(payload,before,regrouped,ui);
    expect(changed.payload.exclusions).toEqual({rows:[],cols:[],cells:[]});
    expect(changed.payload.filters.columns).toEqual({});
    expect(changed.tableUi.columnWidths).toEqual({});
    const restored=api.planGroupedResultRoleChange(changed.payload,regrouped,before,changed.tableUi,changed.detached);
    expect(restored.payload.exclusions).toEqual(payload.exclusions);
    expect(restored.payload.filters).toEqual(payload.filters);
    expect(restored.tableUi).toEqual(ui);
  });
  test('grouped result typography follows physical roles through reciprocal overlap, deletion and replay', () => {
    const api=window.Shared.linkedDatasets;
    const before={rows:[[15,21,31],[19,29,39]],columns:[[15,19],[21,29],[31,39]]};
    const after={rows:[[31,15],[39,19]],columns:[[31,39],[15,19]]};
    const ids=api.groupedRoleIdentity({},before);
    const corrRow=api.groupedCorrelationFontKey(ids.columns[1],'row');
    const corrCol=api.groupedCorrelationFontKey(ids.columns[2],'column');
    const fonts={__graph__:{fontSize:'12pt'},[ids.rows[0]]:{fontSize:'20pt'},
      [ids.columns[1]]:{fill:'#ff0000'},[ids.columns[2]]:{fontWeight:'bold'},
      [corrRow]:{fontStyle:'italic'},[corrCol]:{fontSize:'14pt'}};
    expect(api.groupedRoleFontCollection(corrRow)).toBe('rowLabels');
    expect(api.groupedRoleFontCollection(corrCol)).toBe('columnLabels');
    const payload={type:'heatmap',config:{fontStyles:fonts}};
    const next=api.planGroupedResultRoleChange(payload,before,after,null);
    expect(next).not.toBeNull();
    expect(api.groupedRoleIdentity(next.payload.config,after)).toMatchObject({
      rows:ids.rows,columns:[ids.columns[2],ids.columns[0]]});
    expect(next.payload.config.fontStyles).toEqual({__graph__:fonts.__graph__,
      [ids.rows[0]]:fonts[ids.rows[0]],[ids.columns[2]]:fonts[ids.columns[2]],[corrCol]:fonts[corrCol]});
    const changed={...next.payload,config:{...next.payload.config,fontStyles:{...next.payload.config.fontStyles,
      [ids.columns[2]]:{fontWeight:'normal'}}}};
    const restored=api.planGroupedResultRoleChange(changed,after,before,null,next.detached);
    expect(api.groupedRoleIdentity(restored.payload.config,before)).toMatchObject({rows:ids.rows,columns:ids.columns});
    expect(restored.payload.config.fontStyles).toEqual({...fonts,[ids.columns[2]]:{fontWeight:'normal'}});
    const regrouped={rows:[[15,29],[19,31],[21,39]],columns:[[15,19,21],[29,31,39]]};
    const split=api.planGroupedResultRoleChange(payload,before,regrouped,null);
    expect(split.payload.config.fontStyles).toEqual({__graph__:fonts.__graph__});
    const splitIds=api.groupedRoleIdentity(split.payload.config,regrouped);
    expect(splitIds.rows.concat(splitIds.columns).every(key=>!ids.rows.concat(ids.columns).includes(key))).toBe(true);
    const replay=api.planGroupedResultRoleChange(split.payload,regrouped,before,null,split.detached);
    expect(replay.payload.config.fontStyles).toEqual(fonts);
    const repeated=api.planGroupedResultRoleChange(replay.payload,before,regrouped,null,replay.detached);
    expect(api.groupedRoleIdentity(repeated.payload.config,regrouped)).toEqual(splitIds);
    expect(api.planGroupedResultRoleChange({...payload,config:{fontStyles:{'heatmap-role-v1:row:g:999':{fontSize:'12pt'}}}},before,after,null)).toBeNull();
    const forged=JSON.parse(JSON.stringify(next.payload.config));
    forged.groupedRoleIdentity.rows[Object.keys(forged.groupedRoleIdentity.rows)[1]]=ids.rows[0];
    expect(api.groupedRoleIdentity(forged,after)).toBeNull();
  });
  test('legacy grouped display-slot typography migrates only with proven raw physical display order', () => {
    const api=window.Shared.linkedDatasets;
    const before={rows:[[1,3],[2,4]],columns:[[1,2],[3,4]]};
    const after={rows:[[3,1],[4,2]],columns:[[3,4],[1,2]]};
    const data=[['','duplicate','duplicate'],['',1,2],['42',3,4]];
    const config={view:'values',clustering:{rows:{enabled:false},columns:{enabled:false}},
      fontStyles:{'column-label-0':{fontSize:'18pt'},'row-label-1':{fontStyle:'italic'}}};
    const payload={type:'heatmap',config,data};
    const ids=api.groupedRoleIdentity(config,before);
    const result=api.planGroupedResultRoleChange(payload,before,after,null);
    expect(result.payload.config.fontStyles).toEqual({[ids.columns[0]]:{fontSize:'18pt'},[ids.rows[1]]:{fontStyle:'italic'}});
    expect(api.groupedRoleIdentity(result.payload.config,after).columns).toEqual([ids.columns[1],ids.columns[0]]);
    expect(api.planGroupedResultRoleChange({...payload,config:{...config,clustering:{...config.clustering,columns:{enabled:true}}}},before,after,null)).toBeNull();
    expect(api.planGroupedResultRoleChange({...payload,activeDataViewId:'view-2'},before,after,null)).toBeNull();
  });
  test('detached reduction forks physical matrix roles, preserves all occurrences and restores their identity on structural replay',()=>{
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    const api=window.Shared.linkedDatasets;
    const source={type:'box',data:[['Same','','Same',''],['Early','Late','Early','Late'],[1,2,3,4],[5,6,7,8]],
      config:{tableFormat:'grouped',grouped:{replicatesPerGroup:2,groups:['Same','Same'],conditions:['Early','Late']}},
      exclusions:{rows:[],cols:[],cells:[]}};
    const record={id:'grouped-source',revision:2,cells:source.data,rowIds:[1,2,3,4],columnIds:[15,19,21,29],nextRowId:5,nextColumnId:30};
    const {data,computation}=api.prepareGroupedReduction(record,source,'owner');
    const old=api.groupedRoleIdentity({},computation.resultAxes);
    const keys=api.groupedRoleFontKeys(old);
    const fonts=Object.fromEntries(keys.map((key,i)=>[key,{fontSize:`${12+i}px`} ]));
    const payload={type:'heatmap',data,config:{view:'values',fontStyles:{...fonts,__graph__:{fontSize:'14px'}}}};
    const binding={role:'primary',datasetId:record.id,computed:computation};
    const detached=api.sourceAxes.fromLinked(payload,binding,record,{fork:true});
    expect(detached.data).toEqual(data);
    expect(detached.sourceAxes.sourceId).not.toBe(record.id);
    expect(detached.config.matrixInputRoles).toBe('labelled');
    const roles=api.heatmapRoleIdentity({payload:detached});
    const nextKeys=api.groupedRoleFontKeys(roles);
    expect(nextKeys.every(key=>!keys.includes(key))).toBe(true);
    expect(nextKeys.map(key=>detached.config.fontStyles[key])).toEqual(keys.map(key=>fonts[key]));
    expect(detached.config.fontStyles.__graph__).toEqual(payload.config.fontStyles.__graph__);
    expect(payload.config.fontStyles).toEqual({...fonts,__graph__:{fontSize:'14px'}});
    const dataAfter=data.map(row=>[row[0],'',...row.slice(1)]);
    const inserted=api.sourceAxes.withIndependent(detached,{...detached,data:dataAfter},{kind:'edit',structure:{axis:'column',kind:'splice',beforeSize:data[0].length,index:1,insert:1,remove:0}});
    const insertedRoles=api.heatmapRoleIdentity({payload:inserted});
    expect(insertedRoles.columns.slice(1)).toEqual(roles.columns);
    expect(insertedRoles.columns[0]).not.toBe(roles.columns[0]);
    expect(inserted.config.fontStyles[insertedRoles.columns[0]]).toBeUndefined();
    const restored=api.sourceAxes.withIndependent(inserted,{...detached},{kind:'restore',axes:detached.sourceAxes});
    expect(api.heatmapRoleIdentity({payload:restored})).toEqual(roles);
    expect(restored.config.fontStyles).toEqual(detached.config.fontStyles);
    expect(api.canTransferGroupedMatrixRoles({...payload,config:{fontStyles:{'heatmap-role-v1:column:g:999':{fontSize:'20px'}}}},computation)).toBe(false);
  });
  test('grouped repartition keeps physical columns and retires ambiguous palette roles reversibly', () => {
    const api=window.Shared.linkedDatasets;
    const record={columnIds:[15,19,21,29,31,39],nextColumnId:40};
    const from={span:3,count:2};
    const plan=api.planGroupedRoleRepartition(record,from,2,50);
    expect(plan).toEqual({width:6,groupedRoles:{before:from,after:{span:2,count:3}},
      before:{columns:[[15,19,21],[29,31,39]],rows:[[15,29],[19,31],[21,39]]},
      after:{columns:[[15,19],[21,29],[31,39]],rows:[[15,21,31],[19,29,39]]}});
    const change=api.groupedRoleIdentityTransform(plan.before.columns,plan.after.columns);
    expect(change.oldByNew).toEqual([null,null,null]);
    expect(change.indexed(['#123456','#abcdef'],'palette')).toEqual([]);
    const undo=api.groupedRoleIdentityTransform(plan.after.columns,plan.before.columns,change.detached);
    expect(undo.indexed(['#000000','#111111','#222222'],'palette')).toEqual(['#123456','#abcdef']);
    const redo=api.groupedRoleIdentityTransform(plan.before.columns,plan.after.columns,undo.detached);
    expect(redo.indexed(['#123456','#abcdef'],'palette')).toEqual(['#000000','#111111','#222222']);
    const growth=api.planGroupedRoleRepartition(record,from,4,50);
    expect(growth.width).toBe(8);
    expect(growth.after.columns).toEqual([[15,19,21,29],[31,39,40,41]]);
    expect(record.columnIds).toEqual([15,19,21,29,31,39]);
    expect(api.planGroupedRoleRepartition(record,from,3,50)).toBeNull();
    for(const span of [0,-1,1.5,NaN,Infinity,51,Number.MAX_SAFE_INTEGER]){
      expect(api.planGroupedRoleRepartition(record,from,span,50)).toBeNull();
    }
    expect(api.planGroupedRoleRepartition(null,from,2,50)).toBeNull();
    expect(api.planGroupedRoleRepartition(record,null,2,50)).toBeNull();
    expect(api.planGroupedRoleRepartition(record,from,2,undefined)).toBeNull();
  });
  test('ordinary XY source metadata is canonical in owner payload commits and isolated from siblings', () => {
    const create = title => session.createTab({type:'line',title,
      payload:{type:'line',data:[['X','A','A'],[1,2,2]],config:{}}});
    const first = create('First XY'), sibling = create('Sibling XY');
    session.workspaceState.tabs.push(first,sibling);
    const original = first.payload;
    expect(session.commitTabPayload(first,{...original},{reason:'axis-test',
      sourceMutation:{kind:'edit',structure:{axis:'column',kind:'permutation',beforeSize:3,oldByNew:[0,2,1]}}})).toBe(true);
    expect(first.payload.sourceAxes.columnIds).toEqual([0,2,1]);
    expect(sibling.payload.sourceAxes).toBeUndefined();
    session.assignTabPayload(first,{...original,config:{title:'new'}},{reason:'capture'});
    expect(first.payload.sourceAxes.columnIds).toEqual([0,2,1]);
    const axes = first.payload.sourceAxes;
    session.commitTabPayload(first,original,{reason:'replacement',sourceMutation:{kind:'replace'}});
    expect(first.payload.sourceAxes.columnIds).toEqual([3,4,5]);
    session.commitTabPayload(first,original,{reason:'history',sourceMutation:{kind:'restore',axes}});
    expect(first.payload.sourceAxes.columnIds).toEqual([0,2,1]);
    expect(first.payload.sourceAxes.nextColumnId).toBe(6);
    expect(sibling.payload).toEqual(original);
  });
  test('ordinary grid publication uses owner axes, not visible position or active sibling', () => {
    const create = title => session.createTab({type:'line',title,
      payload:{type:'line',data:[['X','A','A'],[1,2,2]],config:{}}});
    const first = create('First XY'), sibling = create('Sibling XY');
    session.workspaceState.tabs.push(first,sibling);
    const hot = window.Shared.hot;
    const table = {__workspaceTabId:first.id,getSourceData:()=>first.payload.data};
    hot.__tabTablePools.line = {byTab:{[first.id]:{instance:table}}};
    session.workspaceState.activeTabId = sibling.id;
    expect(hot.syncOwnerTabPayloadFullData(first.payload.data,'axis-test',{
      hotInstance:table, source:'edit', affectsAnalysis:true,
      sourceStructure:{axis:'column',kind:'permutation',beforeSize:3,oldByNew:[0,2,1]}
    })).toBe(true);
    expect(first.payload.sourceAxes.columnIds).toEqual([0,2,1]);
    expect(sibling.payload.sourceAxes).toBeUndefined();
    expect(hot.syncOwnerTabPayloadDataChanges([{row:1,col:1,value:8}],'edit',{
      hotInstance:table,source:'edit'
    })).toBe(true);
    expect(first.payload.data[1][1]).toBe(8);
    expect(first.payload.sourceAxes.columnIds).toEqual([0,2,1]);
    expect(sibling.payload.data[1][1]).toBe(2);
  });
  test.each(['scatter','line'])('%s direct linked Raw reads use the admitted source rather than editor capacity', type => {
    require('../../js/shared/dataViewPersistence.js');
    const hot = window.Shared.hot;
    const create = title => session.createTab({type,title,
      payload:{type,data:[['X','A','A'],[1,2,3]],config:{}}});
    const first = create('First XY'), sibling = create('Sibling XY');
    session.workspaceState.tabs.push(first,sibling);
    store.makeLink(first,sibling);
    const record = store.get(first.datasetId);
    first.linkedDatasetRevision = sibling.linkedDatasetRevision = record.revision;
    const manager = {serialize:()=>null,getAnalysisViewId:()=> 'raw'};
    const table = attachLinkedSourceEditor({__workspaceTabId:first.id,__testDataViewsManager:manager,
      matrix:[['X','A','A','',''],[1,2,3,'',''],['','','','','']],
      getSourceData(){return this.matrix;},loadData(data){this.matrix=data;}});
    hot.__tabTablePools[type] = {byTab:{[first.id]:{instance:table}}};
    session.workspaceState.activeTabId = sibling.id;
    const fallback = jest.fn(matrix=>matrix);
    expect(hot.readDataViewsInputMatrix(table,fallback)).toEqual(record.cells);
    expect(fallback).not.toHaveBeenCalled();
    table.matrix[1][1] = 8;
    // Uncommitted edits cannot borrow a previous source matrix.
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    session.workspaceState.activeTabId = first.id;
    expect(session.commitLinkedSourceMutation(table,{matrix:table.matrix,changes:[{row:1,col:1}],source:'edit'}).changed).toBe(true);
    const committed = store.get(first.datasetId);
    expect(first.payload.data[1][1]).toBe(8);
    expect(committed.cells[1][1]).toBe(8);
    const admitted = hot.readDataViewsInputMatrix(table,fallback);
    expect(admitted).toEqual(committed.cells);
    expect(admitted).not.toBe(committed.cells);
    expect(sibling.payload.data[1][1]).toBe(2);
    first.linkedDatasetProjectionPending = true;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    first.linkedDatasetProjectionPending = false;
    first.linkedDatasetRevision = record.revision;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    first.linkedDatasetRevision = committed.revision;
    manager.getAnalysisViewId = ()=> 'derived';
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
  });
  test.each(['scatter','line'])('%s projected native Raw retains committed geometry after editor allocation',type=>{
    require('../../js/shared/dataViewPersistence.js');
    const api=window.Shared.linkedDatasets,hot=window.Shared.hot;
    const source=[['Label','X','A'],['p',1,2],['q',2,4]];
    const projection={version:1,width:3,cells:[[1,2],[4,5],[7,8]],local:[['',''],['',''],['','']]};
    const payload={type,data:api.projectData(source,projection),config:{}};
    const first=session.createTab({type,title:'Native XY',payload});
    const sibling=session.createTab({type,title:'Other XY',payload:{type,data:[['X','B'],[1,99]],config:{}}});
    session.workspaceState.tabs.push(first,sibling);
    store.importView(first,{sourceKey:'native-xy-projected:'+type,data:source,projection});
    const record=store.get(first.datasetId);
    first.linkedDatasetRevision=record.revision;
    const manager={serialize:()=>null,getAnalysisViewId:()=> 'raw'};
    const table={__workspaceTabId:first.id,__testDataViewsManager:manager,
      matrix:[...first.payload.data.map(row=>[...row,'']),...Array.from({length:50},()=>['','',null])],
      getSourceData(){return this.matrix;}};
    hot.__tabTablePools[type]={byTab:{[first.id]:{instance:table}}};
    session.workspaceState.activeTabId=sibling.id;
    const fallback=jest.fn(matrix=>matrix);
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(first.payload.data);
    expect(fallback).not.toHaveBeenCalled();
    const compact=first.payload.data;
    first.payload={...first.payload,data:table.matrix.map(row=>row.slice())};
    expect(hot.readDataViewsInputMatrix(table,fallback)).toEqual(compact);
    expect(fallback).not.toHaveBeenCalled();
    first.payload={...first.payload,data:compact};
    table.matrix[1][1]=100;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    table.matrix[1][1]=2;
    first.linkedDatasetProjectionPending=true;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    first.linkedDatasetProjectionPending=false;
    first.linkedDatasetRevision=record.revision+1;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    first.linkedDatasetRevision=record.revision;
    table.__dataViewsReadOnly=true;
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    table.__dataViewsReadOnly=false;
    manager.getAnalysisViewId=()=> 'derived';
    expect(hot.readDataViewsInputMatrix(table,fallback)).toBe(table.matrix);
    expect(sibling.payload.data[1][1]).toBe(99);
  });
  test.each(['line','scatter'])('%s native source admission publishes canonical Raw before descendants', type=>{
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    const api=window.Shared.linkedDatasets,hot=window.Shared.hot;
    const source=[['Label','X','A'],['p',1,2],['q',2,4]];
    const projection={version:1,width:3,cells:[[1,2],[4,5],[7,8]],local:[['',''],['',''],['','']]};
    const compact=api.projectData(source,projection);
    const padded=[...compact.map(row=>[...row,'']),['','','']];
    const first=session.createTab({type,title:'Native XY',payload:{type,data:padded,config:{}}});
    const sibling=session.createTab({type,title:'Peer',payload:{type,data:[['X','B'],[1,99]],config:{}}});
    session.workspaceState.tabs.push(first,sibling);
    const table={__workspaceTabId:first.id,matrix:padded,getSourceData(){return this.matrix;}};
    const manager=window.Shared.dataViews.createManager({initialData:padded,ownerTable:table,componentKey:type});
    table.__testDataViewsManager=manager;
    hot.__tabTablePools[type]={byTab:{[first.id]:{instance:table}}};
    session.workspaceState.activeTabId=sibling.id;
    const spec={sourceKey:'admitted:'+type,data:source,projection};
    table.matrix=padded.map(row=>row.slice());table.matrix[1][1]=100;
    expect(()=>session.bindImportedSourceView(first,spec)).toThrow('Imported observations disagree');
    expect(first.datasetId).toBeFalsy();
    expect(manager.getView('raw').data).toEqual(padded);
    table.matrix=padded;
    const record=session.bindImportedSourceView(first,spec);
    expect(record.cells).toEqual(source);
    expect(first.payload.data).toEqual(compact);
    expect(first.payload.sourceAxes).toBeUndefined();
    expect(manager.getView('raw').data).toEqual(compact);
    expect(table.matrix).toEqual(padded);
    expect(hot.readDataViewsInputMatrix(table)).toEqual(compact);
    expect(api.sourceAxes.resolveProjection(first.payload,table.matrix,first.dataBindings[0],record)).toMatchObject({sourceIdentity:record.id,sourceRevision:record.revision});
    expect(sibling.payload.data).toEqual([['X','B'],[1,99]]);
    expect(sibling.datasetId).toBeFalsy();
    const wrong=session.createTab({type,title:'Divergent',payload:{type,data:[['X','A'],[1,100],[2,4]],config:{}}});
    session.workspaceState.tabs.push(wrong);
    expect(()=>store.importView(wrong,spec)).toThrow('Native XY owner differs');
    expect(wrong.datasetId).toBeFalsy();
    const cold=session.createTab({type,title:'Unmounted',payload:{type,data:padded,config:{}}});
    session.workspaceState.tabs.push(cold);
    expect(session.bindImportedSourceView(cold,spec)).toBe(record);
    expect(cold.payload.data).toEqual(compact);
  });
  test.each([
    ['box', [['A','B'],[1,2],['',3]], [[0,1],[2,3],[4,5]], [['',''],['',''],['','']]],
    ['survival', [['Time','A'],[1,1],[2,0]], [[1,2,3,null,null,null,null],[1,4,5,null,null,null,null]],
      [['','','','','','',''],['','','','','','','']]],
    ['pie', [['Category','Value'],['A',1],['B',2]], [[0,1,null],[2,3,null],[4,5,null]], [['','','Expected'],['','',''],['','','']]],
    ['roc', [['Score','Class'],[1,'A'],[2,'B']], [[1,0],[3,2],[5,4]], [['',''],['',''],['','']]]
  ])('%s raw projected owner admits the physical view independently of editor capacity', (type,source,cells,local)=>{
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    const api=window.Shared.linkedDatasets, hot=window.Shared.hot;
    const projection={version:1,width:source[0].length,cells,local};
    const compact=api.projectData(source,projection);
    // Survival's optional fields are physically present in the view even
    // when the current grid capture has omitted their blank values.
    const editor=compact.map(row=>type==='survival'?row.slice(0,3):[...row,'']);
    editor.push(Array(editor[0].length).fill(''));
    const owner=session.createTab({type,title:'Projected Raw',payload:{type,data:editor,config:{}}});
    const peer=session.createTab({type,title:'Peer',payload:{type,data:[['peer'],[99]],config:{}}});
    session.workspaceState.tabs.push(owner,peer);
    const table={__workspaceTabId:owner.id,matrix:editor,getSourceData(){return this.matrix;}};
    const manager=window.Shared.dataViews.createManager({initialData:editor,ownerTable:table,componentKey:type});
    table.__testDataViewsManager=manager;
    hot.__tabTablePools[type]={byTab:{[owner.id]:{instance:table}}};
    session.workspaceState.activeTabId=peer.id;
    const spec={sourceKey:'raw-projection:'+type,data:source,projection};
    table.matrix=editor.map(row=>row.slice());
    table.matrix[1][1]=100;
    expect(()=>session.bindImportedSourceView(owner,spec)).toThrow(/observations disagree/);
    expect(owner.datasetId).toBeFalsy();
    expect(manager.getView('raw').data).toEqual(editor);
    table.matrix=editor;
    const record=session.bindImportedSourceView(owner,spec);
    expect(owner.payload.data).toEqual(compact);
    expect(manager.getView('raw').data).toEqual(compact);
    expect(table.matrix).toEqual(editor);
    expect(hot.readDataViewsInputMatrix(table)).toEqual(compact);
    expect(peer.payload.data).toEqual([['peer'],[99]]);
    expect(api.projectPayload(owner.payload,record.cells,{binding:owner.dataBindings[0]}).data).toEqual(owner.payload.data);
    const cold=session.createTab({type,title:'Unmounted',payload:{type,data:editor,config:{}}});
    session.workspaceState.tabs.push(cold);
    expect(session.bindImportedSourceView(cold,spec)).toBe(record);
    expect(cold.payload.data).toEqual(compact);
    table.matrix=editor.map(row=>row.slice());
    table.matrix[1][1]=100;
    expect(hot.readDataViewsInputMatrix(table)).toBe(table.matrix);
  });
  function edit(tab, value) {
    const grid = grids.get(tab.id);
    grid.matrix[1][0] = value;
    session.commitLinkedSourceMutation(grid, { matrix: grid.matrix, changes: [{ row: 1, col: 0 }], source: 'edit' });
  }
  function projectedPair() {
    const data = [['A', 'B'], [1, 2], [3, 4]];
    for (const [tab, columns, header] of [[left, [null, 0, 1], ['X', 'A', 'B']], [right, [0, 1], ['A', 'B']]]) {
      const local = columns.map(() => '');
      const projection = { version: 1, width: 2,
        cells: [columns.map(column => column), ...[1, 2].map(row => columns.map(column => column === null ? null : row * 2 + column))],
        local: [header.map((value, index) => columns[index] === null ? value : ''), local.slice(), local.slice()],
        rowPlan: { headerRows: 1, order: 'blocks', blocks: [{ columns, local, rows: [1, 2] }],
          rows: [{ block: 0, sourceRow: 1 }, { block: 0, sourceRow: 2 }] } };
      store.importView(tab, { sourceKey: 'projected:source', data, projection });
      tab.payload.data = window.Shared.linkedDatasets.projectData(data, tab.dataBindings[0].projection);
      grids.get(tab.id).matrix = tab.payload.data.map(row => row.slice());
    }
  }
  test('source projection preserves the component view shape during capture', () => {
    const api = window.Shared.linkedDatasets;
    const source = [['Group', 'Time', 'Event', 'Helper'], ['A', '1', '1', ''], ['B', '2', '0', '']];
    const projection = { version: 1, width: 4,
      cells: [[0, 1, 2], [4, 5, 6], [8, 9, 10]],
      local: [['', '', ''], ['', '', ''], ['', '', '']] };
    const payload = { type: 'survival', data: [['Group', 'Time', 'Event'], ['A', '1', '1'], ['B', '2', '0'], ['', '', '']] };
    const projected = api.projectPayload(payload, source, { binding: { projection }, preserveShape: true });
    expect(projected.data).toEqual([
      ['Group', 'Time', 'Event'], ['A', '1', '1'], ['B', '2', '0'], ['', '', '']
    ]);
  });
  test('typing another observation grows the shared source and every projected layout atomically', () => {
    projectedPair();
    const before = session.captureLinkedDatasetReadView([left, right]).get(left.datasetId);
    grids.get(left.id).matrix.push(['', 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 3, col: 1 }, { row: 3, col: 2 }], source: 'paste' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 2], [3, 4], [7, 8]]);
    expect(left.payload.data[3]).toEqual(['', 7, 8]);
    expect(before.cells).toHaveLength(3);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2]);
    expect(window.Shared.undoManager.redo()).toBe(true);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 3]);
    expect(left.payload.config.title).toBe('Left');
    expect(right.payload.config.title).toBe('Right');
  });
  test('mapped source policies inspect both exact physical endpoints through append and deletion', () => {
    projectedPair();
    const previousComponents = window.Components;
    const resolveTableSourceDefaults = jest.fn(() => null);
    window.Components = { box: { resolveTableSourceDefaults } };
    try {
      const before = new Map([left, right].map(tab => [tab.id, tab.payload.data]));
      const grid = grids.get(left.id);
      const next = [...grid.matrix, [33, 7, 8]];
      expect(session.commitLinkedSourceMutation(grid, { matrix: next,
        changes: [0, 1, 2].map(col => ({ row: 3, col })), source: 'paste' }).changed).toBe(true);
      expect(resolveTableSourceDefaults).toHaveBeenCalledTimes(2);
      for (const [candidate, context] of resolveTableSourceDefaults.mock.calls) {
        expect(context.previousData).toEqual(before.get(context.tab.id));
        expect(candidate.data).toEqual(context.tab.payload.data);
      }
      expect(left.payload.data.at(-1)).toEqual([33, 7, 8]);
      expect(right.payload.data.at(-1)).toEqual([7, 8]);
      const appended = new Map([left, right].map(tab => [tab.id, tab.payload.data]));
      resolveTableSourceDefaults.mockClear();
      expect(session.alterLinkedSourceRows(grid, 'remove_row', 1, 1, 'header-menu')).toBe(true);
      expect(resolveTableSourceDefaults).toHaveBeenCalledTimes(2);
      for (const [candidate, context] of resolveTableSourceDefaults.mock.calls) {
        expect(context.previousData).toEqual(appended.get(context.tab.id));
        expect(candidate.data).toEqual(context.tab.payload.data);
      }
      expect(store.get(left.datasetId).rowIds).toEqual([0, 2, 3]);
      expect(window.Shared.undoManager.undo()).toBe(true);
      expect(left.payload.data).toEqual(appended.get(left.id));
      expect(right.payload.data).toEqual(appended.get(right.id));
    } finally { window.Components = previousComponents; }
  });
  test('row insertion and deletion move local X and exclusions with their source observation', () => {
    projectedPair();
    grids.get(left.id).matrix[2][0] = 22;
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 2, col: 0 }], source: 'edit' });
    left.payload.exclusions = { rows: [2], cols: [], cells: [[2, 2]] };
    session.workspaceState.activeTabId = right.id;
    session.alterLinkedSourceRows(grids.get(right.id), 'insert_row_above', 1, 1, 'insert');
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[3]).toEqual([22, 3, 4]);
    expect(left.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 2]] });
    session.alterLinkedSourceRows(grids.get(right.id), 'remove_row', 3, 1, 'delete');
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data).toHaveLength(3);
    expect(left.payload.exclusions.rows).toEqual([]);
    expect(window.Shared.undoManager.undo()).toBe(true);
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[3]).toEqual([22, 3, 4]);
    expect(left.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 2]] });
  });
  test('local X history resolves stable row identities after another owner undoes an earlier insertion', () => {
    projectedPair();
    session.workspaceState.activeTabId = right.id;
    session.alterLinkedSourceRows(grids.get(right.id), 'insert_row_above', 1, 1, 'insert');
    session.workspaceState.activeTabId = left.id;
    session.projectLinkedDatasetTab(left);
    grids.get(left.id).matrix = left.payload.data.map(row => row.slice());
    grids.get(left.id).matrix[3][0] = 33;
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 3, col: 0 }], source: 'edit' });
    session.workspaceState.activeTabId = right.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[2]).toEqual([33, 3, 4]);
    session.workspaceState.activeTabId = left.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(left.payload.data[2]).toEqual(['', 3, 4]);
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [1, 2], [3, 4]]);
  });
  test('flattened replicate rows append to their own source block and expand sibling layouts', () => {
    const data = [['A', 'A', 'B', 'B'], [1, 2, 10, 20], [3, 4, 30, 40]];
    const projection = { version: 1, width: 4, cells: [[0, 2], [4, 6], [8, 10], [5, 7], [9, 11]],
      local: Array.from({ length: 5 }, () => ['', '']), rowPlan: { headerRows: 1, order: 'blocks',
        blocks: [{ columns: [0, 2], local: ['', ''], rows: [1, 2] }, { columns: [1, 3], local: ['', ''], rows: [1, 2] }],
        rows: [{ block: 0, sourceRow: 1 }, { block: 0, sourceRow: 2 }, { block: 1, sourceRow: 1 }, { block: 1, sourceRow: 2 }] } };
    store.importView(left, { sourceKey: 'replicates:source', data, projection });
    store.importView(right, { sourceKey: 'replicates:source', data, projection });
    grids.get(left.id).matrix = [['A', 'B'], [1, 10], [3, 30], [2, 20], [4, 40], [6, 60]];
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 5, col: 0 }, { row: 5, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(store.get(left.datasetId).cells.at(-1)).toEqual(['', 6, '', 60]);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 10], [3, 30], ['', ''], [2, 20], [4, 40], [6, 60]]);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(left.payload.data).toEqual([['A', 'B'], [1, 10], [3, 30], [2, 20], [4, 40]]);
  });
  test('abandoning a source redo branch cannot reuse a removed observation identity or its local X', () => {
    projectedPair();
    grids.get(left.id).matrix.push([33, 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }], source: 'edit' });
    session.workspaceState.activeTabId = right.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    grids.get(right.id).matrix.push([9, 10]);
    session.commitLinkedSourceMutation(grids.get(right.id), { matrix: grids.get(right.id).matrix, changes: [{ row: 3, col: 0 }, { row: 3, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(left);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 4]);
    expect(left.payload.data[3]).toEqual(['', 9, 10]);
    expect(window.Shared.undoManager.redo()).toBe(false);
  });
  test('materializing a formerly blank source row moves only that view’s existing exclusions', () => {
    const api = window.Shared.linkedDatasets;
    const data = [['A', 'B'], [1, 2], ['', ''], [3, 4]];
    const line = api.describeRows({ version: 1, width: 2,
      cells: [[null, 0, 1], [null, 2, 3], [null, 4, 5], [null, 6, 7]],
      local: [['X', '', ''], ['', '', ''], ['', '', ''], ['', '', '']] }, { tableType: 'column', adapter: 'xy-series' });
    const box = api.describeRows({ version: 1, width: 2, cells: [[0, 1], [2, 3], [6, 7]],
      local: [['', ''], ['', ''], ['', '']] }, { tableType: 'column', adapter: 'box-single' });
    store.importView(left, { sourceKey: 'blank:source', data, projection: line });
    store.importView(right, { sourceKey: 'blank:source', data, projection: box });
    right.payload.data = [['A', 'B'], [1, 2], [3, 4]];
    right.payload.exclusions = { rows: [2], cols: [], cells: [[2, 1]] };
    grids.get(left.id).matrix = [['X', 'A', 'B'], ['', 1, 2], ['', 5, ''], ['', 3, 4]];
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 2, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 2], [5, ''], [3, 4]]);
    expect(right.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 1]] });
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 3]);
  });
  test('earlier native fixed-coordinate archives gain observation plans during hydration', () => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    projectedPair();
    const data = store.get(left.datasetId).cells;
    for (const tab of [left, right]) {
      delete tab.dataBindings[0].projection.rowPlan;
      tab.linkedSourceData = data;
      tab.prismBinding = { tableType: 'column', component: tab === left ? 'line' : 'box' };
    }
    store.rebuildFromTabs();
    expect(left.linkedSourceData).toBeUndefined();
    expect(left.dataBindings[0].projection.rowPlan.keys).toEqual(['0:1', '0:2']);
    grids.get(left.id).matrix.push(['', 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { matrix: grids.get(left.id).matrix, changes: [{ row: 3, col: 1 }, { row: 3, col: 2 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data.at(-1)).toEqual([7, 8]);
  });
  test('imported projections share source coordinates only within one document table', () => {
    const data = [['A', 'B'], [1, 2]];
    const projection = { version: 1, width: 2, cells: [[null, 0, 1], [null, 2, 3]],
      local: [['X', '', ''], ['', '', '']] };
    store.importView(left, { sourceKey: 'document-one:table-one', data, projection });
    store.importView(right, { sourceKey: 'document-one:table-one', data, projection: null });
    store.importView(independent, { sourceKey: 'document-two:table-one', data, projection: null });
    expect(left.datasetId).toBe(right.datasetId);
    expect(independent.datasetId).not.toBe(left.datasetId);
    projection.cells[1][1] = 3;
    expect(left.dataBindings[0].projection.cells[1][1]).toBe(2);
    const grid = grids.get(left.id);
    grid.matrix = [['X', 'A', 'B'], ['', 7, 2]];
    session.commitLinkedSourceMutation(grid, { matrix: grid.matrix, changes: [{ row: 1, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [7, 2]]);
    grid.matrix[1][0] = 10;
    session.commitLinkedSourceMutation(grid, { matrix: grid.matrix, changes: [{ row: 1, col: 0 }], source: 'edit' });
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [7, 2]]);
    expect(left.dataBindings[0].projection.local[1][0]).toBe(10);
    expect(independent.payload.data).toEqual(data);
  });
  test('single-tab coverage saves only that owner of the shared revision', () => {
    edit(left, 8);
    const saved = session.captureTabSaveCoverage(left);
    session.markTabCoverageSaved([saved], session.workspaceState.sessionRevision);
    expect(session.isTabUserModified(left)).toBe(false);
    expect(session.isTabUserModified(right)).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
    session.markTabCoverageSaved([session.captureTabSaveCoverage(right)], session.workspaceState.sessionRevision);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(independent.userModified).toBe(false);
  });
  test('edits during a save invalidate dataset coverage even when that tab has no local edits', () => {
    const captured = session.captureTabSaveCoverage(right);
    edit(left, 8);
    const result = session.markTabCoverageSaved([captured], session.workspaceState.sessionRevision);
    expect(result.savedTabIds).toEqual([]);
    expect(session.isTabUserModified(right)).toBe(true);
  });
  test('shared history follows the dataset across owners, while graph history remains local', () => {
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.record({ tabId: right.id, label: 'right-title',
      undo: () => { right.payload.config.title = 'Before'; },
      redo: () => { right.payload.config.title = 'Right'; } });
    session.workspaceState.activeTabId = left.id;
    edit(left, 8);
    session.workspaceState.activeTabId = right.id;
    expect(window.Shared.undoManager.canUndo({ tabId: independent.id })).toBe(false);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(grids.get(right.id).matrix[1][0]).toBe(1);
    expect(right.payload.config.title).toBe('Right');
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(right.payload.config.title).toBe('Before');
    expect(left.payload.config.title).toBe('Left');
    window.Shared.undoManager.redo();
    window.Shared.undoManager.redo();
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
    expect(grids.get(right.id).matrix[1][0]).toBe(8);
  });
  test('a linked clipboard move replays its two accepted endpoints as one source command', () => {
    const undo=window.Shared.undoManager;
    const grid=grids.get(left.id);
    const initial=store.get(left.datasetId);
    const cut=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',2]],
      changes:[{row:1,col:0}],source:'cut'});
    expect(cut.clipboardCut).toBeTruthy();
    const pasted=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',1]],
      changes:[{row:1,col:1}],source:'paste',clipboardCut:cut.clipboardCut});
    expect(pasted.changed).toBe(true);
    expect(undo.getTabHistoryInfo(left).pointer).toBe(0);
    const moved=store.get(left.datasetId);
    session.workspaceState.activeTabId=right.id;
    expect(undo.undo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual(initial.cells);
    expect(store.get(left.datasetId).rowIds).toEqual(initial.rowIds);
    expect(grids.get(right.id).matrix).toEqual(initial.cells);
    expect(undo.redo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual(moved.cells);
    expect(grids.get(right.id).matrix).toEqual(moved.cells);
  });
  test('a linked clipboard move cannot consume intervening peer presentation history', () => {
    const undo=window.Shared.undoManager;
    const grid=grids.get(left.id);
    const cut=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',2]],
      changes:[{row:1,col:0}],source:'cut'});
    expect(cut.clipboardCut).toBeTruthy();
    undo.record({tabId:right.id,label:'peer style',undo:()=>true,redo:()=>true});
    const pasted=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',1]],
      changes:[{row:1,col:1}],source:'paste',clipboardCut:cut.clipboardCut});
    expect(pasted.changed).toBe(true);
    expect(undo.getTabHistoryInfo(left).pointer).toBe(1);
    expect(undo.undo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual([['A','B'],['',2]]);
    expect(undo.undo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual([['A','B'],[1,2]]);
  });
  test('a mapped clipboard move composes shared and owner-local cell endpoints without overwriting peer metadata', () => {
    const undo=window.Shared.undoManager;
    projectedPair();
    expect(left.datasetId).toBe(right.datasetId);
    const grid=grids.get(left.id);
    session.commitLinkedSourceMutation(grid,{matrix:[['X','A','B'],[10,1,2],['',3,4]],
      changes:[{row:1,col:0}],source:'edit'});
    const pointer=undo.getTabHistoryInfo(left).pointer;
    const cut=session.commitLinkedSourceMutation(grid,{matrix:[['X','A','B'],['','',2],['',3,4]],
      changes:[{row:1,col:0},{row:1,col:1}],source:'cut'});
    expect(cut.clipboardCut).toBeTruthy();
    const paste=session.commitLinkedSourceMutation(grid,{matrix:[['X','A','B'],[1,'',10],['',3,4]],
      changes:[{row:1,col:0},{row:1,col:2}],source:'paste',clipboardCut:cut.clipboardCut});
    expect(paste.changed).toBe(true);
    expect(undo.getTabHistoryInfo(left).pointer).toBe(pointer+1);
    const moved=store.get(left.datasetId);
    expect(moved.cells).toEqual([['A','B'],['',10],[3,4]]);
    expect(left.payload.data).toEqual([['X','A','B'],[1,'',10],['',3,4]]);
    session.workspaceState.activeTabId=right.id;
    expect(undo.undo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual([['A','B'],[1,2],[3,4]]);
    expect(left.payload.data).toEqual([['X','A','B'],[10,1,2],['',3,4]]);
    expect(grids.get(right.id).matrix).toEqual([['A','B'],[1,2],[3,4]]);
    expect(undo.redo()).toBe(true);
    expect(store.get(left.datasetId).cells).toEqual(moved.cells);
    expect(left.payload.data).toEqual([['X','A','B'],[1,'',10],['',3,4]]);
    expect(grids.get(right.id).matrix).toEqual(moved.cells);
  });
  test('a linked clipboard move cannot cross an open peer presentation transaction', () => {
    const undo=window.Shared.undoManager;
    const grid=grids.get(left.id);
    const cut=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',2]],
      changes:[{row:1,col:0}],source:'cut'});
    const tx=undo.beginTransaction({tabId:right.id,label:'peer style'});
    undo.record({tabId:right.id,label:'peer style',undo:()=>true,redo:()=>true});
    const pasted=session.commitLinkedSourceMutation(grid, {matrix:[['A','B'],['',1]],
      changes:[{row:1,col:1}],source:'paste',clipboardCut:cut.clipboardCut});
    expect(pasted.changed).toBe(true);
    expect(undo.getTabHistoryInfo(left).pointer).toBe(1);
    undo.commitTransaction(tx);
  });
  test('a refused local projection history replay preserves the entry for retry', () => {
    const undo=window.Shared.undoManager;
    store.importView(left, {sourceKey:'local:table',data:[['A','B'],[1,2]],
      projection:{version:1,width:2,cells:[[null,0,1],[null,2,3]],local:[['X','',''],['','','']]}});
    const grid=grids.get(left.id);
    grid.matrix=[['X','A','B'],['',1,2]];
    const result=session.commitLinkedSourceMutation(grid,{matrix:[['X','A','B'],[10,1,2]],
      changes:[{row:1,col:0}],source:'edit'});
    expect(result.reprojected).toBe(true);
    const before=undo.getTabHistoryInfo(left);
    const record=store.get(left.datasetId);
    const payload=left.payload;
    const prepare=grid.prepareLinkedSourcePublication;
    grid.prepareLinkedSourcePublication=()=>null;
    expect(undo.undo()).toBe(false);
    expect(undo.getTabHistoryInfo(left)).toEqual(before);
    expect(store.get(left.datasetId)).toBe(record);
    expect(left.payload).toBe(payload);
    grid.prepareLinkedSourcePublication=prepare;
    expect(undo.undo()).toBe(true);
    expect(left.dataBindings[0].projection.local[1][0]).toBe('');
    expect(undo.redo()).toBe(true);
    expect(left.dataBindings[0].projection.local[1][0]).toBe(10);
  });
  test('linked editor publication cannot observe an obsolete peer render cache', () => {
    const grid=grids.get(left.id);
    right.renderCache={old:true};
    right.archiveRenderCache={old:true};
    const prepare=grid.prepareLinkedSourcePublication;
    let observed;
    grid.prepareLinkedSourcePublication=function(payload){
      const receipt=prepare.call(this,payload);
      return {...receipt,publish(){
        observed={render:right.renderCache,archive:right.archiveRenderCache,pending:right.linkedDatasetProjectionPending};
        receipt.publish();
      }};
    };
    expect(session.commitLinkedSourceMutation(grid,{matrix:[['A','B'],[8,2]],
      changes:[{row:1,col:0}],source:'edit'}).changed).toBe(true);
    expect(observed).toEqual({render:null,archive:null,pending:true});
  });
  test('linked source installs scientific invalidation for every owner before grid and job observers', () => {
    const Shared=window.Shared;
    require('../../js/shared/componentLifecycle.js');
    const callbacks=[];
    const policy=Shared.componentLifecycle.statsCalculation;
    const outputs=new Map([[left.id,true],[right.id,true],[independent.id,true]]);
    policy.register('box',{buttonId:'boxComputeStats',run:()=>false,
      invalidateOutputs(id,reason,{deferNotification}){
        outputs.set(id,false);
        deferNotification(()=>callbacks.push('notify:'+id));
      }});
    for(const tab of [left,right,independent]) tab.uiState={statisticsCalculation:{component:'box',
      hasCalculated:true,autoRecalculate:true,confirmationRequired:false,pendingData:false}};
    const observe=label=>{
      expect(outputs.get(left.id)).toBe(false);
      expect(outputs.get(right.id)).toBe(false);
      expect(outputs.get(independent.id)).toBe(true);
      expect(policy.read('box',left).pendingData).toBe(true);
      expect(policy.read('box',right).pendingData).toBe(true);
      expect(policy.read('box',independent).pendingData).toBe(false);
      callbacks.push(label);
    };
    Shared.jobs={cancelForTab:id=>observe('cancel:'+id)};
    const grid=grids.get(left.id);
    const prepare=grid.prepareLinkedSourcePublication;
    grid.prepareLinkedSourcePublication=function(payload){
      const receipt=prepare.call(this,payload);
      return {...receipt,publish(){observe('editor'); receipt.publish();}};
    };
    expect(session.commitLinkedSourceMutation(grid,{matrix:[['A','B'],[8,2]],
      changes:[{row:1,col:0}],source:'edit'}).changed).toBe(true);
    expect(callbacks).toEqual(['cancel:'+left.id,'cancel:'+right.id,'editor','notify:'+left.id,'notify:'+right.id]);
  });
  test('shared undo survives closing its originating tab without touching the active independent tab', () => {
    edit(left, 8);
    session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(left), 1);
    session.disposeWorkspaceTabResources(left);
    session.pruneLinkedDatasets();
    session.workspaceState.activeTabId = independent.id;
    expect(window.Shared.undoManager.undo({ tabId: right.id })).toBe(true);
    expect(store.get(right.datasetId).cells[1][0]).toBe(1);
    expect(independent.payload.data).toEqual([['A', 'B'], [1, 2]]);
    expect(session.workspaceState.unscopedUserDirty).toBe(false);
  });
  test('structural history restores exact matrices without restoring another tab settings', () => {
    const grid = grids.get(left.id);
    grid.matrix = [['A', 'B'], [1, 2], [4, 5]];
    session.commitLinkedSourceMutation(grid, { matrix: grid.matrix, replace: true, source: 'row-replacement' });
    right.payload.config.title = 'Own title';
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.undo();
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [1, 2]]);
    window.Shared.undoManager.redo();
    expect(grids.get(right.id).matrix).toEqual(grid.matrix);
    expect(right.payload.config.title).toBe('Own title');
  });
  test('a new source branch discards shared redo in every owner', () => {
    edit(left, 8);
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.undo();
    edit(right, 9);
    expect(window.Shared.undoManager.canRedo({ tabId: left.id })).toBe(false);
    expect(store.get(left.datasetId).cells[1][0]).toBe(9);
  });
  test('a stale inactive table cannot publish over a newer source', () => {
    edit(left, 8);
    expect(() => edit(right, 9)).toThrow('stale table');
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
  });
  test('restoring a failed-load checkpoint preserves shared history identities', () => {
    edit(left, 8);
    const checkpoint = store.captureState();
    store.restoreState(checkpoint);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(window.Shared.undoManager.redo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
  });
  test('failed workspace activation retains the original dataset and its undo scope', async () => {
    edit(left, 8);
    await expect(session.applySessionData({ activeIndex: 0, tabs: [
      { type: 'box', title: 'Replacement', payload: { type: 'box', data: [['New'], [99]], config: {} } }
    ] }, { activateTab: jest.fn().mockReturnValueOnce(false).mockReturnValue(true) })).rejects.toThrow();
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
  });
  test('mutable cell objects cannot alias the canonical source', () => {
    const grid = grids.get(left.id);
    grid.matrix[1][0] = { value: 8 };
    expect(() => session.commitLinkedSourceMutation(grid, { matrix: grid.matrix, replace: true })).toThrow('scalar values');
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    projectedPair();
    const projected = grids.get(left.id);
    projected.matrix[1] = [{ value: 9 }, 7, 2];
    expect(() => session.commitLinkedSourceMutation(projected, { matrix: projected.matrix,
      changes: [{ row: 1, col: 0 }, { row: 1, col: 1 }], source: 'edit'
    })).toThrow('scalar values');
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(store.get(left.datasetId).revision).toBe(0);
    expect(left.dataBindings[0].projection.local[1][0]).toBe('');
  });
  test('recovery separates canonical source snapshots from lazy owner projections', () => {
    right.payload.dataViews = { activeViewId: 'derived', views: [
      { id: 'raw', kind: 'raw', data: right.payload.data },
      { id: 'derived', kind: 'derived', replayable: true, data: [[42]] }
    ] };
    edit(left, 8);
    expect(right.payload.data[1][0]).toBe(1);
    const snapshot = session.captureRecoveryTabState(right);
    expect(snapshot.datasetId).toBe(left.datasetId);
    expect(snapshot.payload.data).toBeNull();
    expect(snapshot.payload.dataViews.views[0].data).toBeNull();
    expect(snapshot.linkedDatasetProjectionPending).toBe(false);
    expect(snapshot.linkedDatasetRevision).toBe(1);
    expect(store.get(left.datasetId).revision).toBe(1);
    // The admitted dependent endpoint already exists. The journal must
    // preserve that endpoint, not recompute or restore the superseded one.
    const read = session.readLinkedOwnerProjection(right,store.get(left.datasetId));
    expect(snapshot.payload.dataViews.views[1]).toEqual(read.payload.dataViews.views[1]);
    expect(snapshot.payload.dataViews.activeViewId).toBe(read.payload.dataViews.activeViewId);
    expect(read.payload.dataViews.views[1].sourceDataStale).toBe(true);
    expect(right.payload.dataViews.views[1].sourceDataStale).toBeUndefined();
    const readView = session.captureLinkedDatasetReadView([left, right]);
    edit(left, 9);
    expect(readView.get(left.datasetId).cells[1][0]).toBe(8);
  });
  test('lazy accepted adapter metadata survives archive and journal reads without projecting the live owner', () => {
    const previousComponents=window.Components;
    try {
      window.Components={box:{applyTablePayloadData:jest.fn((payload,data)=>({
        ...payload,config:{...payload.config,sourceMaximum:Math.max(...data[1])}
      }))}};
      edit(left,8);
      const old=right.payload;
      const record=store.get(left.datasetId);
      expect(right.linkedDatasetProjectionPending).toBe(true);
      expect(old.config.sourceMaximum).toBeUndefined();
      const adapter=window.Components.box.applyTablePayloadData;
      const count=adapter.mock.calls.length;
      const archive=session.readLinkedOwnerProjection(right,record);
      const recovery=session.captureRecoveryTabState(right);
      expect(archive.payload.data).toEqual(record.cells);
      expect(archive.payload.config.sourceMaximum).toBe(8);
      expect(recovery.payload.config).toEqual(archive.payload.config);
      expect(recovery.payload.data).toBeNull();
      expect(recovery.linkedDatasetRevision).toBe(record.revision);
      expect(recovery.linkedDatasetProjectionPending).toBe(false);
      expect(right.payload).toBe(old);
      expect(right.linkedDatasetProjectionPending).toBe(true);
      expect(adapter).toHaveBeenCalledTimes(count);
      session.projectLinkedDatasetTab(right);
      expect(right.payload).toEqual(archive.payload);
    } finally { window.Components=previousComponents; }
  });
});
