const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

async function openHelpFromWelcome(page){
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeHelpAboutButton').click();
  const dialog = page.getByRole('dialog', { name: 'Help & About' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Help and About opens from Welcome and a workspace toolbar', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#welcomeScreen')?.dataset?.welcomeReady === 'true');

  const welcomeTrigger = page.locator('#welcomeHelpAboutButton');
  const welcomePlacement = await welcomeTrigger.evaluate(button => {
    const heading = button.closest('.welcome-hero__heading');
    const buttonRect = button.getBoundingClientRect();
    const headingRect = heading.getBoundingClientRect();
    return {
      position: getComputedStyle(button).position,
      top: buttonRect.top,
      headingTop: headingRect.top,
      right: buttonRect.right,
      headingRight: headingRect.right
    };
  });
  expect(welcomePlacement.position).toBe('absolute');
  expect(Math.abs(welcomePlacement.top - welcomePlacement.headingTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(welcomePlacement.right - welcomePlacement.headingRight)).toBeLessThanOrEqual(1);

  const dialog = page.getByRole('dialog', { name: 'Help & About' });
  await welcomeTrigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'User guide' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('tab', { name: 'Send feedback' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'User guide' })).toBeFocused();
  await expect(dialog.getByRole('tabpanel', { name: 'User guide' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(welcomeTrigger).toBeFocused();

  const box = COMPONENT_CATALOG.find(component => component.type === 'box');
  await openComponentFromWelcome(page, box, { first: true });
  const toolbarTabs = page.locator('#boxPage .workspace-toolbar__section-tabs');
  await expect(toolbarTabs.getByRole('tab')).toHaveText(['General', 'Data', 'Format', 'Help']);
  await toolbarTabs.getByRole('tab', { name: 'Help' }).click();
  const toolbarTrigger = page.locator('#boxPage [data-help-open]');
  await expect(toolbarTrigger).toBeVisible();
  await expect(toolbarTrigger).toHaveAttribute('aria-haspopup', 'dialog');
  await toolbarTrigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'User guide' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Quick start' })).toBeVisible();
  await expect(dialog.getByRole('searchbox', { name: 'Find in guide' })).toHaveValue('');
  await page.locator('#helpAboutDialogClose').click();
  await expect(dialog).toBeHidden();
  await expect(toolbarTrigger).toBeFocused();
});

test('User guide chapters, disclosures and search remain reachable', async ({ page }) => {
  const dialog = await openHelpFromWelcome(page);
  const guide = dialog.getByRole('tabpanel', { name: 'User guide' });
  await expect(guide).toBeVisible();
  const chapters = guide.getByRole('navigation', { name: 'User guide chapters' });
  await expect(chapters.getByRole('button')).toHaveCount(10);
  await expect(chapters.getByRole('button', { name: 'Quick start' })).toHaveAttribute('aria-current', 'true');
  await chapters.getByRole('button', { name: 'Graphs and analyses' }).click();
  await expect(guide.getByRole('heading', { name: 'Graphs and analyses', exact: true })).toBeVisible();
  // The reader and chapter navigation have independent desktop scroll regions.
  await page.setViewportSize({ width: 1280, height: 600 });
  const sidebar = guide.locator('.help-guide__sidebar');
  await expect(sidebar).toHaveCSS('overflow-y', 'auto');
  await chapters.getByRole('button', { name: 'Privacy and reproducibility' }).click();
  await expect(guide.getByRole('heading', { name: 'Privacy and reproducibility' })).toBeInViewport();
  await chapters.getByRole('button', { name: 'Graphs and analyses' }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  const cards = guide.locator('details[data-guide-component]');
  await expect(cards).toHaveCount(COMPONENT_CATALOG.length);
  expect(await cards.evaluateAll(items => items.map(item => item.dataset.guideComponent).sort()))
    .toEqual(COMPONENT_CATALOG.map(component => component.type).sort());
  await expect(guide.locator('details[data-guide-component][open]')).toHaveCount(0);
  const boxReference = guide.locator('[data-guide-component="box"]');
  await expect(boxReference).not.toHaveAttribute('open', '');
  await boxReference.locator('summary').click();
  await expect(boxReference).toHaveAttribute('open', '');
  await expect(boxReference.getByText('Rank and distribution tests')).toBeVisible();
  await expect(boxReference.getByText('Kruskal', { exact: false })).toBeVisible();
  await boxReference.locator('summary').click();
  await expect(boxReference).not.toHaveAttribute('open', '');

  const search = guide.getByRole('searchbox', { name: 'Find in guide' });
  await search.fill('Kaplan');
  const survivalReference = guide.locator('[data-guide-component="survival"]');
  await expect(survivalReference).toHaveAttribute('open', '');
  await expect(survivalReference.locator('dt').filter({ hasText: /^Kaplan.Meier$/ })).toBeVisible();
  await expect(chapters.getByRole('button', { name: 'Graphs and analyses' })).toBeVisible();
  await expect(chapters.getByRole('button', { name: 'Quick start' })).toBeHidden();
  await expect(guide.getByRole('status')).toContainText('matching chapter');
  await search.fill('no-such-guide-term-12345');
  await expect(guide.getByText('No matching chapters.', { exact: false })).toBeVisible();
  await expect(chapters.getByRole('button')).toHaveCount(0);
  await search.clear();
  await expect(chapters.getByRole('button')).toHaveCount(10);
  await chapters.getByRole('button', { name: 'Raw and summary data' }).click();
  await expect(guide.getByRole('heading', { name: 'Raw and summary data' })).toBeVisible();
  await expect(guide.locator('[data-guide-chapter="summary"]')).toContainText('independent tab');
});

test('Common questions, About and feedback share accessible support panels', async ({ page }) => {
  const dialog = await openHelpFromWelcome(page);
  await dialog.getByRole('tab', { name: 'Common questions' }).click();
  const faq = dialog.getByRole('tabpanel', { name: 'Common questions' });
  const questions = faq.locator('details');
  await expect(questions).toHaveCount(7);
  await expect(faq.locator('details[open]')).toHaveCount(0);
  const files = questions.filter({ hasText: 'Which files can I open?' });
  const question = files.locator('summary');
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(files).toHaveAttribute('open', '');
  await expect(files.locator('p')).toBeVisible();
  await expect(files.locator('p')).toContainText('.xlsx');
  await expect(files).toHaveCSS('border-top-width', '0px');
  await expect(files).toHaveCSS('border-radius', '0px');
  await expect(question).toHaveCSS('list-style-type', 'none');
  await page.keyboard.press('Space');
  await expect(files).not.toHaveAttribute('open', '');
  await dialog.getByRole('tab', { name: 'About Graphitix' }).click();
  await expect(dialog.getByRole('tabpanel', { name: 'About Graphitix' })).toContainText('MIT License');
  await dialog.getByRole('tab', { name: 'Send feedback' }).click();
  const feedback = dialog.getByRole('tabpanel', { name: 'Send feedback' });
  await expect(feedback).toBeVisible();
  const issueLink = feedback.getByRole('link', { name: 'File an issue in the Graphitix GitHub repository' });
  await expect(issueLink).toHaveAttribute('href', 'https://github.com/michelwassef/Graphitix/issues');
  await expect(issueLink).toHaveAttribute('target', '_blank');
  const emailLink = feedback.getByRole('link', { name: 'Email me directly' });
  await expect(emailLink).toHaveAttribute('href', /^mailto:michel\.wassef@gmail\.com\?subject=Graphitix%20feedback$/);
  await expect(feedback).toContainText('GitHub issues are public');
  await expect(feedback).toContainText('Graphitix does not automatically send or attach your graph or data');
  await dialog.getByRole('tab', { name: 'Common questions' }).click();
  await question.click();
  await expect(files).toHaveAttribute('open', '');
  await dialog.getByRole('tab', { name: 'User guide' }).click();
  await dialog.getByRole('tab', { name: 'Common questions' }).click();
  await expect(files).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await page.locator('#welcomeHelpAboutButton').click();
  await dialog.getByRole('tab', { name: 'Common questions' }).click();
  await expect(faq.locator('details[open]')).toHaveCount(0);
});

test('Help topics remain reachable in a short phone viewport', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 400 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const welcomePlacement = await page.locator('#welcomeHelpAboutButton').evaluate(button => {
    const lede = button.closest('.welcome-hero__heading').querySelector('.welcome-hero__lede');
    const buttonRect = button.getBoundingClientRect();
    return {
      position: getComputedStyle(button).position,
      top: buttonRect.top,
      right: buttonRect.right,
      ledeBottom: lede.getBoundingClientRect().bottom,
      viewportWidth: innerWidth
    };
  });
  expect(welcomePlacement.position).toBe('static');
  expect(welcomePlacement.top).toBeGreaterThanOrEqual(welcomePlacement.ledeBottom);
  expect(welcomePlacement.right).toBeLessThanOrEqual(welcomePlacement.viewportWidth);
  await page.locator('#welcomeHelpAboutButton').click();

  const dialog = page.getByRole('dialog', { name: 'Help & About' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab')).toHaveCount(4);
  for (const tab of await dialog.getByRole('tab').all()) {
    await expect(tab).toBeVisible();
  }
  const layout = await dialog.locator('.help-dialog__panel').evaluate(panel => {
    const panelRect = panel.getBoundingClientRect();
    const content = panel.querySelector('.help-center__content');
    return {
      viewport: { width: innerWidth, height: innerHeight },
      panel: { left: panelRect.left, top: panelRect.top, right: panelRect.right, bottom: panelRect.bottom },
      contentScrollable: content.scrollHeight > content.clientHeight,
      horizontalOverflow: content.scrollWidth > content.clientWidth
    };
  });
  expect(layout.panel.left).toBeGreaterThanOrEqual(0);
  expect(layout.panel.top).toBeGreaterThanOrEqual(0);
  expect(layout.panel.right).toBeLessThanOrEqual(layout.viewport.width);
  expect(layout.panel.bottom).toBeLessThanOrEqual(layout.viewport.height);
  expect(layout.contentScrollable).toBe(true);
  expect(layout.horizontalOverflow).toBe(false);
  const search = dialog.getByRole('searchbox', { name: 'Find in guide' });
  await search.fill('Prism compatibility');
  const chapter = dialog.getByRole('button', { name: 'Prism compatibility' });
  await chapter.click();
  await expect(dialog.getByRole('heading', { name: 'Prism compatibility' })).toBeVisible();
  await expect(dialog.getByText('Graphitix does not overwrite the original Prism file.', { exact: false })).toBeVisible();
  await dialog.getByRole('tab', { name: 'Common questions' }).click();
  const faq = dialog.getByRole('tabpanel', { name: 'Common questions' });
  const privacy = faq.locator('details').filter({ hasText: 'Does Graphitix upload my data?' });
  await privacy.locator('summary').click();
  await expect(privacy.locator('p')).toBeVisible();
  expect(await dialog.locator('.help-center__content').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.locator('#helpAboutDialogClose')).toBeVisible();
});
