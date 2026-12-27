describe('graph archive render cache serialization', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Main = {};
    window.Shared = {};
    require('../../js/main/session.js');
  });

  afterEach(() => {
    delete window.Main;
    delete window.Shared;
  });

  test('serializes canvas-backed cached SVGs with bitmap pixels for archive restore', () => {
    const session = window.Main?.session;
    expect(session).toBeTruthy();

    const fragment = document.createDocumentFragment();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', 'scatterSvg');
    svg.setAttribute('width', '320');
    svg.setAttribute('height', '240');
    const foreignObject = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    foreignObject.setAttribute('x', '10');
    foreignObject.setAttribute('y', '20');
    foreignObject.setAttribute('width', '100');
    foreignObject.setAttribute('height', '80');
    foreignObject.setAttribute('data-point-renderer', 'canvas-preview');
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 160;
    canvas.style.width = '100px';
    canvas.style.height = '80px';
    canvas.toDataURL = jest.fn(() => 'data:image/png;base64,Y2FjaGVkLXBvaW50cw==');
    foreignObject.appendChild(canvas);
    svg.appendChild(foreignObject);
    fragment.appendChild(svg);

    const serialized = session.serializeRenderCacheForArchive({
      plot: { fragment, count: 1 },
      __graphitixRenderCache: window.Shared.renderCacheSchema.createMetadata({
        component: 'scatter', tabId: 'workspace-3', complete: true
      })
    });

    const markup = serialized.plot.nodes[0].markup;
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/png');
    expect(markup).toContain('data-graphitix-render-cache-canvas-bitmap="true"');
    expect(markup).toContain('data:image/png;base64,Y2FjaGVkLXBvaW50cw==');
    expect(markup).not.toContain('<canvas');

    const tab = {
      id: 'workspace-3',
      type: 'scatter',
      payloadSignature: 'payload',
      layoutSignature: 'layout',
      archiveRenderCache: serialized,
      archiveRenderCacheSignature: 'payload',
      archiveRenderCacheLayoutSignature: 'layout'
    };
    const consumed = session.consumeArchiveRenderCache(tab, { reason: 'test' });
    expect(consumed.cache.__graphitixRenderCache.tabId).toBe('workspace-3');
    const restoredImage = consumed.cache.plot.fragment.querySelector('img[data-graphitix-render-cache-canvas-bitmap="true"]');
    expect(restoredImage).toBeTruthy();
    expect(restoredImage.getAttribute('src')).toBe('data:image/png;base64,Y2FjaGVkLXBvaW50cw==');
  });

  test('rejects an archive render cache whose embedded owner does not match the target tab', () => {
    const session = window.Main?.session;
    const serialized = session.serializeRenderCacheForArchive({
      plot: { nodes: [], count: 0 },
      __graphitixRenderCache: window.Shared.renderCacheSchema.createMetadata({
        component: 'scatter', tabId: 'workspace-other', complete: true
      })
    });
    const tab = {
      id: 'workspace-target',
      type: 'scatter',
      payloadSignature: 'payload',
      layoutSignature: 'layout',
      archiveRenderCache: serialized,
      archiveRenderCacheSignature: 'payload',
      archiveRenderCacheLayoutSignature: 'layout'
    };

    expect(session.consumeArchiveRenderCache(tab, { reason: 'owner-mismatch-test' })).toBeNull();
    expect(tab.archiveRenderCache).toBe(serialized);
  });

  test('round trips owner-scoped vector capabilities and rejects incomplete scene records', () => {
    const session = window.Main.session;
    const schema = window.Shared.renderCacheSchema;
    const make = (id, x) => {
      const fragment = document.createDocumentFragment();
      const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      fragment.appendChild(layer);
      const data = {mode:'indexed',cxValues:new Float64Array([x]),cyValues:new Float64Array([4]),
        buckets:new Map([['diamond',{shape:'diamond',fill:'#123456',stroke:'#000000',fixedSize:true,
          radius:3,strokeWidth:1,fillOpacity:1,strokeOpacity:1,indices:[0]}]])};
      expect(schema.attachSceneCapability(layer,'markers','marker-vector-geometry',data)).toBe(true);
      const serialized = session.serializeRenderCacheForArchive({plot:{fragment,count:1},
        __graphitixRenderCache:schema.createMetadata({component:'scatter',tabId:id,complete:true})});
      return {data,serialized};
    };
    const a=make('owner-a',2), b=make('owner-b',9);
    const consume = (id, serialized) => session.consumeArchiveRenderCache({id,type:'scatter',
      payloadSignature:'payload',layoutSignature:'layout',archiveRenderCache:serialized,
      archiveRenderCacheSignature:'payload',archiveRenderCacheLayoutSignature:'layout'},{reason:'test'});
    for(const [id,fixture] of [['owner-a',a],['owner-b',b]]){
      const restored=consume(id,fixture.serialized);
      const fragment=restored.cache.plot.fragment;
      const data=schema.readSceneCapability(fragment.firstElementChild,'marker-vector-geometry');
      expect(data).toEqual(fixture.data);
      expect(data).not.toBe(fixture.data);
      const copy=fragment.cloneNode(true);
      expect(schema.copySceneCapabilities(fragment,copy)).toBe(true);
      expect(schema.readSceneCapability(copy.firstElementChild,'marker-vector-geometry')).toEqual(fixture.data);
      expect(schema.hydrateSceneCapabilities(fragment.cloneNode(true),[])).toBe(false);
      const records=schema.collectSceneCapabilities(fragment);
      expect(schema.hydrateSceneCapabilities(fragment.cloneNode(true),[...records,...records])).toBe(false);
      expect(schema.hydrateSceneCapabilities(fragment.cloneNode(true),[{...records[0],version:99}])).toBe(false);
    }
    expect(consume('owner-b',a.serialized)).toBeNull();
  });
});
