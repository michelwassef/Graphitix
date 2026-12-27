'use strict';

const { inspectOwnerReadiness } = require('../../test-support/readiness.js');

describe('minimal DOM readiness projection', () => {
  beforeEach(() => {
    document.body.innerHTML = '<section id="boxPage"><div class="svgbox"></div></section>';
    window.Main = {
      session: {
        workspaceState: {
          activeTabId: 'box-a',
          tabs: [{ id: 'box-a', type: 'box' }]
        }
      }
    };
    window.Components = {
      box: {
        ready: true,
        __asyncScope: { snapshot: () => ({ generation: 2, idle: true }) }
      }
    };
    window.Shared = {
      workspaceTabs: { getMountedRoot: () => null },
      componentLifecycle: { isRestoreTransactionActive: () => false }
    };
  });

  afterEach(() => {
    delete window.Main;
    delete window.Components;
    delete window.Shared;
  });

  test('uses declared fixture markup without loading index.html', () => {
    expect(inspectOwnerReadiness({
      type: 'box',
      expectedTabId: 'box-a',
      requireIdle: true
    })).toEqual(expect.objectContaining({
      ready: true,
      phase: 'initialized',
      asyncGeneration: 2,
      asyncIdle: true
    }));
  });

  test('idle owner readiness requires the production publication to settle', () => {
    jest.resetModules();
    require('../../js/shared/dom.js');
    require('../../js/shared/componentLifecycle.js');
    const root = document.getElementById('boxPage');
    const plot = root.querySelector('.svgbox');
    const svg = () => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const previous = svg();
    previous.id = 'boxSvg';
    plot.appendChild(previous);
    window.Shared.workspaceTabs.getMountedRoot = () => root;
    window.Main.components = {
      get: () => ({ hasRenderedGraph: () => plot.querySelector('#boxSvg') !== null })
    };
    const owner = window.Components.box;
    let ownerIdle = true;
    owner.isIdleForSnapshot = () => ownerIdle;
    const request = { type: 'box', expectedTabId: 'box-a', requireMountedRoot: true,
      requirePublished: true, requireIdle: true, diagnostic: true };
    expect(inspectOwnerReadiness(request).ready).toBe(true);

    // The old committed graph remains visible and the async scope can be
    // idle during a separate staged frame publication.
    const stage = window.Shared.framePublication.stage({
      container: plot, frame: svg(), publishedId: 'boxSvg', component: 'box', tabId: 'box-a'
    });
    expect(plot.querySelector('#boxSvg')).toBe(previous);
    expect(inspectOwnerReadiness(request)).toMatchObject({
      ready: false, phase: 'frame-publication-pending'
    });
    expect(stage.commit()).toBe(true);
    expect(inspectOwnerReadiness(request).ready).toBe(true);

    // An independent owner must not block this one.
    const peerPlot = document.createElement('div');
    document.body.appendChild(peerPlot);
    const peerStage = window.Shared.framePublication.stage({
      container: peerPlot, frame: svg(), publishedId: 'boxSvg', component: 'box', tabId: 'box-b'
    });
    expect(inspectOwnerReadiness(request).ready).toBe(true);
    expect(peerStage.cleanup()).toBe(true);
    ownerIdle = false;
    expect(inspectOwnerReadiness(request)).toMatchObject({
      ready: false, phase: 'component-not-idle'
    });
    ownerIdle = true;
    expect(inspectOwnerReadiness(request).ready).toBe(true);
  });
});
