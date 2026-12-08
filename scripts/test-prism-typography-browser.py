#!/usr/bin/env python3
"""Chromium acceptance for native Prism typography owners and SVG projection.

Reads native-resaved projects, PDFs, and PNGs from the private compatibility atlas.
It uses the actual Graphitix import, component owners, SVG renderers, and workspace
archive APIs. Chromium loads the real index through a temporary local HTTP
server, including its normal lazy component loading. Electron is outside scope.
"""
from __future__ import annotations

import argparse
import asyncio
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import threading
import json
import re
from pathlib import Path


def fail(message: str) -> None:
    raise AssertionError(message)


async def wait_for_owner(page, tab_id: str, component: str, plot: str) -> None:
    await page.wait_for_function('''({tabId, type, plot}) => {
      const state = Main.session?.workspaceState;
      if (String(state?.activeTabId || '') !== String(tabId)) return false;
      const tab = state.tabs.find(item => String(item?.id || '') === String(tabId));
      const component = Components?.[type];
      const scope = component?.__asyncScope?.snapshot?.(tabId);
      const root = Shared?.workspaceTabs?.getMountedRoot?.(tabId, type);
      const published = Main.components?.get?.(type)?.hasRenderedGraph;
      const svg = root?.querySelector?.(`#${plot} svg`)
        || document.querySelector(`#${plot} svg`);
      const rootOwner = root?.getAttribute?.('data-workspace-tab-id');
      return tab?.type === type && component?.ready === true && scope?.idle === true
        && root && (!rootOwner || String(rootOwner) === String(tabId))
        && typeof published === 'function'
        && published({tabId, root}) === true
        && svg?.isConnected === true;
    }''', arg={'tabId': str(tab_id), 'type': component, 'plot': plot},
       timeout=60000, polling='raf')


async def run(args: argparse.Namespace) -> dict:
    try:
        from playwright.async_api import async_playwright
    except ImportError as exc:
        raise SystemExit('Install Chromium Playwright: python -m pip install playwright') from exc

    root = Path(__file__).resolve().parent.parent
    atlas = args.atlas.resolve()
    external = atlas / 'decoding-production' if (atlas / 'decoding-production').is_dir() else atlas
    source = external / 'native-text-styles'
    owner_source = external / 'native-text-owner'
    writer_source = external / 'native-text-writer'
    xy_source = external / 'native-text-styles-xy'
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)

    required = [folder / 'report.json' for folder in (source, owner_source, writer_source, xy_source)]
    missing = [str(path) for path in required if not path.is_file()]
    if missing:
        fail('Missing private typography atlas reports: ' + ', '.join(missing))
    reports = {folder.name: json.loads((folder / 'report.json').read_text(encoding='utf-8'))
               for folder in (source, owner_source, writer_source, xy_source)}

    cases = [
        ('native-text-owner', 'portfolio-before-after-owner-1'),
        ('native-text-owner', 'portfolio-before-after-owner-2'),
        ('native-text-styles', 'portfolio-before-after-font-family'),
        ('native-text-styles', 'portfolio-pie-chart-font-family'),
        ('native-text-styles-xy', 'portfolio-discontinuous-lines-font-family'),
        ('native-text-styles', 'portfolio-before-after-fractional-size'),
        ('native-text-styles', 'portfolio-before-after-mixed-size-integer'),
        ('native-text-styles', 'portfolio-before-after-mixed-size-fractional'),
        ('native-text-styles', 'portfolio-before-after-mixed-inheritance'),
        ('native-text-styles', 'portfolio-before-after-mixed-superscript'),
        ('native-text-styles', 'portfolio-before-after-mixed-subscript'),
        ('native-text-styles', 'portfolio-before-after-color-rgba'),
        ('native-text-writer', 'portfolio-before-after-writer-fractional-13.375'),
        ('native-text-writer', 'portfolio-before-after-writer-fractional-14.15'),
    ]

    receipt: dict = {
        'schemaVersion': 1,
        'environment': {'browser': 'Chromium', 'boot': 'local-http-index',
                        'normalServedBoot': True, 'electronCertified': False},
        'references': [],
        'owners': [],
        'archive': {'captured': False, 'reopened': False},
        'fontAvailability': {},
        'status': 'running'
    }

    async with async_playwright() as playwright:
        launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        if args.chromium_path:
            launch['executable_path'] = str(args.chromium_path.resolve())
        browser = await playwright.chromium.launch(**launch)
        try:
            page = await browser.new_page(viewport={'width': 1500, 'height': 1000})
            page_errors: list[str] = []
            page.on('pageerror', lambda error: page_errors.append(str(error)))
            page.on('dialog', lambda dialog: dialog.accept())
            await page.goto(args.url, wait_until='domcontentloaded', timeout=60000)

            for folder, name in cases:
                print(f'Checking {name}', flush=True)
                project_folder = external / folder
                observations = {item['name']: item for item in reports[folder]['observations']}
                observation = observations.get(name)
                if not observation:
                    fail(f'No native report observation named {name}')
                project = project_folder / f'{name}-resaved.prism'
                reference_pdf = project_folder / f'{name}-opened.pdf'
                reference_png = project_folder / f'{name}-opened.png'
                for required_file in (project, reference_pdf, reference_png):
                    if not required_file.is_file():
                        fail(f'Missing required native project/reference: {required_file}')
                before = await page.evaluate('''() => Main.session.workspaceState.tabs
                  .filter(tab => !tab.isWelcome).map(tab => tab.id)''')
                await page.locator('#welcomeGraphFileInput').set_input_files(str(project))
                await page.wait_for_function('''({before, graphId}) => {
                  const tabs = Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome
                    && !before.includes(tab.id) && tab.prismBinding?.graphId === graphId);
                  return tabs.length === 1 && tabs[0].id === Main.session.workspaceState.activeTabId;
                }''', arg={'before': before, 'graphId': observation['graphId']}, timeout=60000)
                imported = await page.evaluate('''({graphId,before}) => {
                  const tab = Main.session.workspaceState.tabs.find(item => !before.includes(item.id)
                    && item.prismBinding?.graphId === graphId);
                  return tab ? {id:tab.id,type:tab.type} : null;
                }''', {'graphId': observation['graphId'], 'before': before})
                if not imported or imported['type'] not in {'box', 'pie', 'scatter', 'line'}:
                    fail(f'{name}: native graph ID routed to unsupported component {imported}')
                component = imported['type']
                plot = {'box': 'boxPlot', 'pie': 'piePlot', 'scatter': 'scatterPlot', 'line': 'linePlot'}[component]
                await wait_for_owner(page, imported['id'], component, plot)
                native_title = observation.get('parsedTitle') or {}
                native_object_id = native_title.get('objectId')
                native_role = native_title.get('role')
                role_key = {'title': 'graphTitle', 'xLabel': 'xTitle', 'yLabel': 'yTitle'}.get(native_role)
                if not isinstance(native_object_id, int) or not role_key:
                    fail(f'{name}: native report lacks a stable text object ID and semantic role')
                snapshot = await page.evaluate('''({type, plot, roleKey}) => {
                  const tab = Main.session.getActiveTab();
                  const root = Shared.workspaceTabs.getMountedRoot(tab.id, type);
                  const svg = root.querySelector(`#${plot} svg`);
                  const texts = [...svg.querySelectorAll('text[data-font-role], text[data-font-key]')]
                    .filter(node => (node.dataset.fontRole || node.dataset.fontKey || '') === roleKey)
                    .map(node => {
                      const computed = getComputedStyle(node);
                      const fill = computed.fill || computed.color;
                      const rgba = fill.match(/rgba\\([^,]+,[^,]+,[^,]+,\\s*([^)]+)\\)/i);
                      return {
                        role: node.dataset.fontRole || node.dataset.fontKey || '',
                        text: node.textContent,
                        family: computed.fontFamily,
                        size: computed.fontSize,
                        weight: computed.fontWeight,
                        style: computed.fontStyle,
                        fill, fillOpacity: computed.fillOpacity,
                        fillAlpha: rgba ? Number(rgba[1]) : Number(computed.fillOpacity),
                        spans: [...node.querySelectorAll('tspan')].map(span => {
                          const style = getComputedStyle(span);
                          const fill = style.fill || style.color;
                          const rgba = fill.match(/rgba\\([^,]+,[^,]+,[^,]+,\\s*([^)]+)\\)/i);
                          return { text: span.textContent, family: style.fontFamily,
                            size: style.fontSize, weight: style.fontWeight, style: style.fontStyle,
                            fill, fillOpacity: style.fillOpacity,
                            fillAlpha: rgba ? Number(rgba[1]) : Number(style.fillOpacity),
                            baselineShift: span.getAttribute('baseline-shift') || style.baselineShift };
                        })
                      };
                    });
                  return { tabId: tab.id, type: tab.type, graphId: tab.prismBinding?.graphId || null,
                    fontStyles: tab.payload?.config?.fontStyles || null, texts,
                    fontAvailable: document.fonts.check('12px Corbel') };
                }''', {'type': component, 'plot': plot, 'roleKey': role_key})
                if snapshot['type'] != component or snapshot['graphId'] != observation['graphId']:
                    fail(f'{name}: import routed to wrong component or native graph identity: '
                         f'{snapshot["type"]}/{snapshot["graphId"]}, expected native graph {observation["graphId"]}')
                if len(snapshot['texts']) != 1:
                    fail(f'{name}: native object role did not resolve to one owner SVG text node')
                rendered_native_text = snapshot['texts'][0]
                if rendered_native_text['text'] != native_title.get('value'):
                    fail(f'{name}: SVG semantic role does not render the text object selected by native ID')
                if folder == 'native-text-owner':
                    stored = len(observation.get('savedRuns') or [])
                    active = observation.get('savedOwnerRunCount')
                    if stored != 3 or active not in (1, 2):
                        fail(f'{name}: report does not define three stored runs and one/two active runs')
                    rendered_text = rendered_native_text
                    rendered_run_count = len(rendered_text['spans']) or 1
                    if rendered_run_count != active:
                        fail(f'{name}: actual SVG run count does not match active native runs')
                    if rendered_text['spans'] and ''.join(span['text'] for span in rendered_text['spans']) != rendered_text['text']:
                        fail(f'{name}: active SVG spans do not cover the full remaining title text')
                rendered_families = {family.strip('\\\'" ') for family in [
                    rendered_native_text['family'],
                    *(span['family'] for span in rendered_native_text['spans'])]
                    for family in family.split(',')}
                native_families = {span.get('font', '').split(',')[0]
                    for line in observation.get('pdfOpened', []) for span in line if span.get('font')}
                if not native_families or not native_families.issubset(rendered_families):
                    fail(f'{name}: rendered font families {sorted(rendered_families)} do not match '
                         f'native PDF families {sorted(native_families)}')
                if 'Corbel' in native_families and not any('Corbel' in family for family in rendered_families):
                    fail(f'{name}: native Corbel family was not projected to SVG')
                native_base_size = next((span['size'] for line in observation.get('pdfOpened', [])
                    for span in line if span.get('size')), None)
                if native_base_size is not None:
                    expected_px = native_base_size * 96 / 72
                    observed_sizes = [float(size.removesuffix('px')) for size in [
                        rendered_native_text['size'],
                        *(span['size'] for span in rendered_native_text['spans'])]]
                    if observed_sizes and min(abs(size - expected_px) for size in observed_sizes) > 0.2:
                        fail(f'{name}: computed SVG font size differs from the native PDF physical size '
                             f'({expected_px:.2f}px expected; {observed_sizes})')
                if name.endswith('mixed-superscript') or name.endswith('mixed-subscript'):
                    scripted = [span for span in rendered_native_text['spans']
                        if 'font' in span['text']]
                    if not scripted or not any(abs(float(span['size'].removesuffix('px'))
                                                - native_base_size * 96 / 72 * 0.75) < 0.2
                                               for span in scripted):
                        fail(f'{name}: script glyph did not render at the native three-quarter size')
                    expected_shift = 'super' if name.endswith('mixed-superscript') else 'sub'
                    if not any(span.get('baselineShift') == expected_shift for span in scripted):
                        fail(f'{name}: SVG script baseline shift does not match native PDF reference')
                if name.endswith('mixed-size-integer') or name.endswith('mixed-size-fractional'):
                    native_run = next((span for line in observation.get('pdfOpened', [])
                        for span in line if 'font' in span.get('text', '')), None)
                    rendered_run = next((span for span in rendered_native_text['spans']
                        if 'font' in span.get('text', '')), None)
                    if not native_run or not rendered_run:
                        fail(f'{name}: native and rendered fractional-size run was not found')
                    expected_px = native_run['size'] * 96 / 72
                    observed_px = float(rendered_run['size'].removesuffix('px'))
                    if abs(expected_px - observed_px) > 0.2:
                        fail(f'{name}: run size precedence differs from native PDF '
                             f'({expected_px:.2f}px expected; {observed_px:.2f}px rendered)')
                if name.endswith('color-rgba'):
                    word = observation['parsedTitle']['runs'][0]['properties'].get('8')
                    if word is None:
                        fail(f'{name}: native reference lacks an RGBA color value')
                    alpha = ((int(word) >> 24) & 255) / 255
                    observed_alpha = [float(rendered_native_text['fillAlpha']), *[
                        float(span['fillAlpha']) for span in rendered_native_text['spans']]]
                    if not observed_alpha or min(abs(value - alpha) for value in observed_alpha) > 0.01:
                        fail(f'{name}: SVG color alpha does not match native RGBA alpha {alpha:.3f}')
                    pdf_color = next((span.get('color') for line in observation.get('pdfOpened', [])
                        for span in line if span.get('color') is not None), None)
                    rgb = re.search(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)',
                                    rendered_native_text['fill'], re.IGNORECASE)
                    if pdf_color is None or not rgb:
                        fail(f'{name}: native PDF or rendered SVG color is unavailable for comparison')
                    expected_rgb = ((int(pdf_color) >> 16) & 255, (int(pdf_color) >> 8) & 255, int(pdf_color) & 255)
                    observed_rgb = tuple(int(rgb.group(index)) for index in (1, 2, 3))
                    if observed_rgb != expected_rgb:
                        fail(f'{name}: SVG text color {observed_rgb} differs from native PDF {expected_rgb}')
                snapshot['nativeObjectId'] = native_object_id
                snapshot['nativeActiveRunCount'] = observation.get('savedOwnerRunCount')
                snapshot['nativeProfile'] = observation.get('spec')
                receipt['references'].append({'name': name, 'project': project.name,
                    'pdf': reference_pdf.name, 'png': reference_png.name,
                    'graphId': observation['graphId'], 'nativeObjectId': snapshot['nativeObjectId'],
                    'component': component})
                receipt['owners'].append(snapshot)
                receipt['fontAvailability'][name] = snapshot['fontAvailable']

            types = {owner['type'] for owner in receipt['owners']}
            if not {'box', 'pie'}.issubset(types) or not types.intersection({'scatter', 'line'}):
                fail('Native graph ID routing did not exercise Box, Pie, and XY renderers')
            box_ids = [owner['tabId'] for owner in receipt['owners'] if owner['type'] == 'box']
            if len(box_ids) < 2:
                fail('Two Box typography owners are required for tab isolation coverage')
            baseline_by_id = {owner['tabId']: owner for owner in receipt['owners'] if owner['type'] == 'box'}
            first_id, second_id = box_ids[0], box_ids[1]
            for owner_id in (first_id, second_id):
                await page.evaluate('''id => Main.tabs.activateTab(id, {reason:'prism-typography-owner-check'})''', owner_id)
                await wait_for_owner(page, owner_id, 'box', 'boxPlot')
                current = await page.evaluate('''id => {
                  const tab = Main.session.getActiveTab();
                  const root = Shared.workspaceTabs.getMountedRoot(id, 'box');
                  const svg = root?.querySelector('#boxPlot svg');
                  const title = svg?.querySelector('text[data-font-role="graphTitle"]');
                  return {tabId: tab.id, graphId: tab.prismBinding?.graphId || null,
                    fontStyles: tab.payload?.config?.fontStyles || null,
                    family: title ? getComputedStyle(title).fontFamily : null,
                    title: title?.textContent || null};
                }''', owner_id)
                expected = baseline_by_id[owner_id]
                if current['tabId'] != owner_id or current['graphId'] != expected['graphId']:
                    fail('Box owner switch resolved a different tab or native graph')
                expected_title = next((text for text in expected['texts'] if text['role'] == 'graphTitle'), None)
                if not current['family'] or not expected_title or current['family'] != expected_title['family']:
                    fail(f'Box owner {owner_id} did not restore its original title family')
                if not current['fontStyles']:
                    fail(f'Box owner {owner_id} has no canonical font style after activation')
            if baseline_by_id[first_id]['nativeActiveRunCount'] == baseline_by_id[second_id]['nativeActiveRunCount']:
                fail('The same-type native projects do not provide distinct active typography states')

            # Change the first imported title through the visible shared toolbar.
            await page.evaluate('''id => Main.tabs.activateTab(id, {reason:'prism-typography-resize'})''', first_id)
            await wait_for_owner(page, first_id, 'box', 'boxPlot')
            title_node = page.locator('#boxPlot svg text[data-font-role="graphTitle"]').first
            await title_node.click()
            panel = page.locator('.font-controls-panel[data-open="1"]')
            await panel.wait_for(state='visible', timeout=10000)
            family_input = panel.locator('input[aria-label="Font family"]')
            await family_input.fill('Courier New')
            await family_input.dispatch_event('change')
            await page.wait_for_function('''id => {
              const tab = Main.session.getActiveTab();
              const root = Shared.workspaceTabs.getMountedRoot(id, 'box');
              const title = root?.querySelector('#boxPlot svg text[data-font-role="graphTitle"]');
              return tab?.id === id && tab.payload?.config?.fontStyles?.graphTitle?.fontFamily === 'Courier New'
                && title && getComputedStyle(title).fontFamily.includes('Courier New');
            }''', arg=first_id, timeout=15000)
            await wait_for_owner(page, first_id, 'box', 'boxPlot')
            await page.evaluate('''id => Main.tabs.activateTab(id, {reason:'prism-typography-edit-switch'})''', second_id)
            await wait_for_owner(page, second_id, 'box', 'boxPlot')
            second_family = await page.evaluate('''id => {
              const root = Shared.workspaceTabs.getMountedRoot(id, 'box');
              const title = root?.querySelector('#boxPlot svg text[data-font-role="graphTitle"]');
              return {style:Main.session.getActiveTab()?.payload?.config?.fontStyles?.graphTitle?.fontFamily,
                rendered:title ? getComputedStyle(title).fontFamily : null};
            }''', second_id)
            if second_family['style'] == 'Courier New' or 'Courier New' in (second_family['rendered'] or ''):
                fail('Editing one Box title changed its same-type sibling owner')

            # Resize the edited owner, then confirm both styles survive an actual
            # workspace archive close/reopen round trip.
            await page.evaluate('''id => Main.tabs.activateTab(id, {reason:'prism-typography-resize'})''', first_id)
            await wait_for_owner(page, first_id, 'box', 'boxPlot')
            before_resize = await page.locator('#boxGraphPanel .svgbox').bounding_box()
            corner = page.locator('#boxGraphPanel .svgbox .resizer-corner').first
            box = await corner.bounding_box()
            if not box:
                fail('Box graph resize handle was not rendered')
            await page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
            await page.mouse.down()
            await page.mouse.move(box['x'] + box['width'] / 2 + 28, box['y'] + box['height'] / 2 + 18)
            await page.mouse.up()
            await wait_for_owner(page, first_id, 'box', 'boxPlot')
            after_resize = await page.locator('#boxGraphPanel .svgbox').bounding_box()
            if not before_resize or not after_resize or (
                abs(after_resize['width'] - before_resize['width']) < 4
                and abs(after_resize['height'] - before_resize['height']) < 4
            ):
                fail('Real Box resize interaction did not change the owning graph frame')
            receipt['archive']['resizeExercised'] = True
            receipt['archive']['preCloseOwners'] = await page.evaluate('''() => Main.session.workspaceState.tabs
              .filter(tab => !tab.isWelcome).map(tab => ({id:tab.id,type:tab.type,
                graphId:tab.prismBinding?.graphId || null,
                sourceId:tab.prismBinding?.sourceId || null,
                fontStyles:tab.payload?.config?.fontStyles || null}))''')
            archive = await page.evaluate('''async () => {
              const context = Main.tabs.getSessionActionsContext();
              const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(context,
                {scope:'workspace',reason:'prism-typography-acceptance'});
              if (!blob) throw new Error('Workspace archive builder returned no archive');
              return Array.from(new Uint8Array(await blob.arrayBuffer()));
            }''')
            receipt['archive']['captured'] = bool(archive)
            archive_path = output.parent / 'typography-owners.graph'
            archive_path.write_bytes(bytes(archive))
            receipt['archive']['file'] = archive_path.name
            await page.close()
            page = await browser.new_page(viewport={'width': 1500, 'height': 1000})
            reopened_page_errors: list[str] = []
            page.on('pageerror', lambda error: reopened_page_errors.append(str(error)))
            page.on('dialog', lambda dialog: dialog.accept())
            await page.goto(args.url, wait_until='domcontentloaded', timeout=60000)
            await page.locator('#workspaceSessionInput').set_input_files(str(archive_path))
            await page.wait_for_function('''() => Main.session.workspaceState.tabs
              .filter(tab => !tab.isWelcome && tab.type === 'box').length >= 2''', timeout=60000)
            reopened = await page.evaluate('''() => Main.session.workspaceState.tabs
              .filter(tab => !tab.isWelcome).map(tab => ({id:tab.id,type:tab.type,
                graphId:tab.prismBinding?.graphId || null,
                sourceId:tab.prismBinding?.sourceId || null,
                fontStyles:tab.payload?.config?.fontStyles || null,
                title:tab.title}))''')
            if len([tab for tab in reopened if tab['type'] == 'box']) < 2:
                fail('Workspace archive did not restore both Box typography owners')
            if len(reopened) != len(receipt['archive']['preCloseOwners']):
                fail('Archive reopen changed the number of typography owners')
            for expected in receipt['archive']['preCloseOwners']:
                matches = [tab for tab in reopened if tab['sourceId'] == expected['sourceId']
                    and tab['graphId'] == expected['graphId']]
                if len(matches) != 1 or any(matches[0][key] != expected[key]
                    for key in ('type', 'graphId', 'fontStyles')):
                    fail(f'Archive reopen changed typography or source identity for {expected["id"]}')
                restored_tab = matches[0]
                component = restored_tab['type']
                plot = {'box': 'boxPlot', 'pie': 'piePlot', 'scatter': 'scatterPlot', 'line': 'linePlot'}[component]
                await page.evaluate('''id => Main.tabs.activateTab(id,
                  {reason:'prism-typography-reopen-family'})''', restored_tab['id'])
                await wait_for_owner(page, restored_tab['id'], component, plot)
                rendered = await page.evaluate('''({id,type,plot}) => {
                  const root = Shared.workspaceTabs.getMountedRoot(id, type);
                  const node = root.querySelector(`#${plot} svg text[data-font-role="graphTitle"]`);
                  const read = node => {
                    const style = getComputedStyle(node);
                    return {text:node.textContent, family:style.fontFamily, size:style.fontSize,
                      weight:style.fontWeight, style:style.fontStyle, fill:style.fill,
                      baselineShift:node.getAttribute('baseline-shift') || style.baselineShift};
                  };
                  return node ? {...read(node), spans:[...node.querySelectorAll('tspan')].map(read)} : null;
                }''', {'id':restored_tab['id'], 'type':component, 'plot':plot})
                receipt['archive'].setdefault('renderedOwners', []).append({
                    'id':restored_tab['id'], 'sourceId':restored_tab['sourceId'], **rendered})
                expected_family = (expected['fontStyles'] or {}).get('graphTitle', {}).get('fontFamily')
                if expected_family and expected_family not in (rendered['family'] or ''):
                    fail(f'Archive reopen changed rendered font family for {restored_tab["id"]}')
                if expected['id'] != first_id:
                    baseline = next(owner for owner in receipt['owners'] if owner['tabId'] == expected['id'])['texts'][0]
                    if len(rendered['spans']) != len(baseline['spans']):
                        fail(f'Archive reopen changed active text runs for {restored_tab["id"]}')
                    for before, after in zip([baseline, *baseline['spans']], [rendered, *rendered['spans']]):
                        if any(before[key] != after[key] for key in ('text', 'family', 'weight', 'style', 'fill')):
                            fail(f'Archive reopen changed rendered typography for {restored_tab["id"]}')
                        if abs(float(before['size'].removesuffix('px')) - float(after['size'].removesuffix('px'))) > 0.2:
                            fail(f'Archive reopen changed physical font size for {restored_tab["id"]}')
                        if 'baselineShift' in before and before['baselineShift'] != after['baselineShift']:
                            fail(f'Archive reopen changed script placement for {restored_tab["id"]}')
            # Reopened labels must retain live toolbar interactions.
            await page.locator(f'#{plot} svg text[data-font-role="graphTitle"]').first.click()
            await page.locator('.font-controls-panel[data-open="1"]').wait_for(state='visible')
            receipt['archive']['reopened'] = True
            if reopened_page_errors:
                fail('Graphitix errors while reopening .graph: ' + '; '.join(reopened_page_errors[:8]))
            receipt['archive']['postReopenOwners'] = reopened

            if page_errors:
                fail('Graphitix browser errors: ' + '; '.join(page_errors[:8]))
        except Exception:
            receipt['pageErrors'] = page_errors
            receipt['diagnostic'] = await page.evaluate('''() => ({
              activeTabId: Main.session?.workspaceState?.activeTabId,
              tabs: Main.session?.workspaceState?.tabs?.map(tab => ({id:tab.id,type:tab.type,
                binding:tab.prismBinding})),
              dialogs:[...document.querySelectorAll('[role="dialog"]')].map(node => node.textContent)
            })''')
            (output.parent / 'diagnostic.json').write_text(json.dumps(receipt, indent=2), encoding='utf-8')
            await page.screenshot(path=str(output.parent / 'failure.png'))
            raise
        finally:
            await browser.close()

    receipt['status'] = 'pass'
    receipt['scope'] = 'Normal local HTTP boot with real Chromium; typography owner, renderer and archive evidence only.'
    output.write_text(json.dumps(receipt, indent=2), encoding='utf-8')
    return receipt


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atlas', type=Path, default=Path('C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113'))
    parser.add_argument('--output', type=Path, default=Path('C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113/decoding-production/typography-acceptance/receipt.json'))
    parser.add_argument('--chromium-path', type=Path)
    args = parser.parse_args()
    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *_args):
            pass

    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(
        QuietHandler, directory=str(Path(__file__).resolve().parent.parent)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    args.url = f'http://127.0.0.1:{server.server_port}/index.html'
    try:
        asyncio.run(run(args))
    except Exception as error:
        args.output.resolve().parent.mkdir(parents=True, exist_ok=True)
        args.output.resolve().write_text(json.dumps({
            'schemaVersion': 1,
            'status': 'fail',
            'environment': {'browser': 'Chromium', 'boot': 'local-http-index',
                            'normalServedBoot': True, 'electronCertified': False},
            'blocker': str(error)
        }, indent=2), encoding='utf-8')
        raise
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == '__main__':
    main()
