const { test, expect } = require('@playwright/test');
const path = require('node:path');

// Exercise the actual renderer and stylesheet in an isolated workspace dock,
// without bootstrapping unrelated graph components or mutating live owners.
test('all linked-group palette slots render correctly through interaction states', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 200 });
  await page.setContent('<main id="appShell"><div class="workspace-tabs-dock"><div id="workspaceTabsList" class="workspace-tabs-list"></div></div></main>');
  await page.addStyleTag({ path: path.resolve(__dirname, '../../css/style.css') });
  await page.addScriptTag({ path: path.resolve(__dirname, '../../js/main/tabs/render.js') });
  await page.evaluate(() => {
    const tabs = [{ id: 'welcome', title: 'Welcome', isWelcome: true }];
    for (let group = 0; group < 10; group++) {
      for (let member = 0; member < 2; member++) {
        tabs.push({
          id: 'g' + group + '-' + member,
          title: (group + 1) + '.' + (member + 1),
          type: 'box',
          datasetId: 'data-' + group,
          linkGroupId: 'group-' + group
        });
      }
    }
    tabs.push({ id: 'independent', title: 'Independent', type: 'box' });
    const workspaceState = { tabs: Object.freeze(tabs.map(tab => Object.freeze(tab))), activeTabId: 'g1-1' };
    const tabsList = document.getElementById('workspaceTabsList');
    window.Main.tabs.createRenderHelpers({
      dom: { tabsList }, workspaceState, session: {},
      getTabById: id => workspaceState.tabs.find(tab => tab.id === id)
    }).renderTabs();
  });
  const button = id => page.locator('.workspace-tab[data-tab-id="' + id + '"]');
  const palette = [
    ['sage', '#deeee6', '#51997d'], ['blue', '#e0eaf7', '#658dbe'],
    ['sand', '#f4e8d6', '#bd9452'], ['lavender', '#eae3f4', '#9780b7'],
    ['rose', '#f4e2e7', '#bc788c'], ['turquoise', '#dceef0', '#559ba4'],
    ['peach', '#f5e3da', '#bf8a72'], ['olive', '#e9eddb', '#929d62']
  ];
  // Normalize CSS Color 4 serialization with the browser itself.
  const normalizeColor = value => page.evaluate(color => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = color;
    document.body.appendChild(probe);
    const result = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return result;
  }, value);
  for (let group = 0; group < 10; group++) {
    const [slot, background, accent] = palette[group % palette.length];
    for (let member = 0; member < 2; member++) {
      const tab = button('g' + group + '-' + member);
      const selected = group === 1 && member === 1;
      await expect(tab).toHaveAttribute('data-link-group-color', slot);
      await expect(tab).toHaveCSS('background-color', await normalizeColor(selected
        ? 'color-mix(in srgb, ' + background + ' 50%, #ffffff)' : background));
      await expect(tab).toHaveCSS('background-image', 'linear-gradient(to top, ' + (await normalizeColor(accent)) + ' 3px, rgba(0, 0, 0, 0) 3px)');
      if (group < 9 && member === 1) {
        await expect(tab).toHaveCSS('border-right-width', '2px');
      }
    }
  }
  await expect(button('welcome')).toHaveCSS('background-color', 'rgb(238, 240, 243)');
  await expect(button('independent')).toHaveCSS('background-color', 'rgb(238, 240, 243)');
  await expect(button('independent')).toHaveCSS('background-image', 'none');

  const selected = button('g1-1');
  const selectedBackground = await normalizeColor('color-mix(in srgb, #e0eaf7 50%, #ffffff)');
  await selected.hover();
  await expect(selected).toHaveCSS('background-color', selectedBackground);
  const selectedStripe = 'linear-gradient(to top, rgb(101, 141, 190) 3px, rgba(0, 0, 0, 0) 3px)';
  await page.evaluate(() => { document.documentElement.dataset.uiInputModality = 'pointer'; });
  await selected.focus();
  await expect(selected).toHaveCSS('background-color', selectedBackground);
  await expect(selected).toHaveCSS('background-image', selectedStripe);
  await page.evaluate(() => { document.documentElement.dataset.uiInputModality = 'keyboard'; });
  await selected.press('ArrowRight');
  const next = button('g2-0');
  await expect(next).toBeFocused();
  await expect(selected).toHaveAttribute('aria-selected', 'true');
  await expect(next).toHaveAttribute('aria-selected', 'false');
  await expect(next).toHaveCSS('background-color', await normalizeColor('color-mix(in srgb, #f4e8d6 90%, #bd9452)'));
  await expect(next).toHaveCSS('background-image', 'linear-gradient(to top, rgb(189, 148, 82) 3px, rgba(0, 0, 0, 0) 3px)');
  await next.blur();
  await next.hover();
  await expect(next).toHaveCSS('background-color', await normalizeColor('color-mix(in srgb, #f4e8d6 90%, #bd9452)'));
  await page.mouse.move(10, 10);
  await expect(next).toHaveCSS('background-color', await normalizeColor('#f4e8d6'));
});
