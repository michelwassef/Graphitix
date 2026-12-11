function loadModule() {
  jest.resetModules();
  delete window.Shared;
  require('../../js/shared/goAnalysis.js');
  return window.Shared.goAnalysis;
}

function makeFetch(options = {}) {
  const { status = 200, ok = true, result = [] } = options;
  return jest.fn(() =>
    Promise.resolve({
      ok,
      status,
      json: () => Promise.resolve({ result })
    })
  );
}

describe('goAnalysis — profile()', () => {
  let go;
  beforeEach(() => { go = loadModule(); });

  test('empty genes array → returns { raw: null, result: [] } without calling fetch', async () => {
    const fetch = makeFetch();
    const out = await go.profile({ genes: [], organism: 'hsapiens', fetch });
    expect(out).toEqual({ raw: null, result: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('missing organism → throws', async () => {
    await expect(go.profile({ genes: ['TP53'], fetch: makeFetch() })).rejects.toThrow(/organism/i);
  });

  test('no fetch implementation → throws', async () => {
    delete global.fetch;
    await expect(go.profile({ genes: ['TP53'], organism: 'hsapiens' })).rejects.toThrow(/fetch/i);
  });

  test('successful response → returns { raw, result }', async () => {
    const items = [{ source: 'GO:BP', term_id: 'GO:0001', p_value: 0.01 }];
    const fetch = makeFetch({ result: items });
    const out = await go.profile({ genes: ['TP53', 'BRCA1'], organism: 'hsapiens', fetch });
    expect(out.raw).not.toBeNull();
    expect(out.result).toEqual(items);
  });

  test('sends the exact documented g:Profiler POST contract with default g:SCS correction', async () => {
    const fetch = makeFetch({ result: [] });
    const genes = ['ATM', 'BRCA1', 'BRCA2', 'CHEK2', 'RAD51'];
    await go.profile({ genes, organism: 'hsapiens', fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://biit.cs.ut.ee/gprofiler/api/gost/profile/');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      organism: 'hsapiens',
      query: genes,
      significance_threshold_method: 'g_SCS'
    });
  });

  test('preserves explicit correction, sources and custom background in the documented request', async () => {
    const fetch = makeFetch({ result: [] });
    await go.profile({
      genes: ['TP53'],
      organism: 'hsapiens',
      sources: ['GO:BP'],
      background: ['TP53', 'ACTB', 'GAPDH'],
      domainScope: 'custom',
      correctionMethod: 'fdr',
      fetch
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      organism: 'hsapiens',
      query: ['TP53'],
      significance_threshold_method: 'fdr',
      sources: ['GO:BP'],
      background: ['TP53', 'ACTB', 'GAPDH'],
      domain_scope: 'custom'
    });
  });

  test('sources filter is applied to the response', async () => {
    const items = [
      { source: 'GO:BP', term_id: 'GO:0001', p_value: 0.01 },
      { source: 'KEGG',  term_id: 'hsa00010', p_value: 0.05 }
    ];
    const fetch = makeFetch({ result: items });
    const out = await go.profile({ genes: ['TP53'], organism: 'hsapiens', sources: ['GO:BP'], fetch });
    expect(out.result).toHaveLength(1);
    expect(out.result[0].source).toBe('GO:BP');
  });

  test('no sources filter → all items returned', async () => {
    const items = [
      { source: 'GO:BP', term_id: 'GO:0001', p_value: 0.01 },
      { source: 'KEGG',  term_id: 'hsa00010', p_value: 0.05 }
    ];
    const fetch = makeFetch({ result: items });
    const out = await go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch });
    expect(out.result).toHaveLength(2);
  });

  test('background and domainScope are included in the request body', async () => {
    const fetch = makeFetch({ result: [] });
    const bg = ['ACTB', 'GAPDH'];
    await go.profile({ genes: ['TP53'], organism: 'hsapiens', background: bg, domainScope: 'custom', fetch });
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.background).toEqual(bg);
    expect(body.domain_scope).toBe('custom');
  });

  test('background absent → domain_scope not added to body', async () => {
    const fetch = makeFetch({ result: [] });
    await go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch });
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('domain_scope');
    expect(body).not.toHaveProperty('background');
  });

  test('HTTP error response → throws with status in message', async () => {
    const fetch = makeFetch({ ok: false, status: 503, result: [] });
    await expect(go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch })).rejects.toThrow('503');
  });

  test('network error → re-throws', async () => {
    const fetch = jest.fn(() => Promise.reject(new Error('Network down')));
    await expect(go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch })).rejects.toThrow('Network down');
  });

  test('non-array result in response → result is []', async () => {
    const badFetch = jest.fn(() =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ result: null }) })
    );
    const out = await go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch: badFetch });
    expect(out.result).toEqual([]);
  });

  test('POST Content-Type header is application/json', async () => {
    const fetch = makeFetch({ result: [] });
    await go.profile({ genes: ['TP53'], organism: 'hsapiens', fetch });
    const headers = fetch.mock.calls[0][1].headers;
    expect(headers['Content-Type']).toBe('application/json');
  });
});
