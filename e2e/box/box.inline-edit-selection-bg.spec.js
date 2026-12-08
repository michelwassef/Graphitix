const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');

async function sampleCellBackground(page, cell) {
  const png = await cell.screenshot({ scale: 'css' });
  return page.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(Math.floor(image.width / 2), 4, 3, 3).data;
    image.close();
    return Array.from(pixels);
  }, png.toString('base64'));
}

test('box keeps selected-cell background color during inline edit', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const grid = page.locator('#boxPage:not([hidden]) #hot');
  const cell = grid.locator('.ag-center-cols-container .ag-row[row-index="0"] .ag-cell[col-id="c1"]');
  const outline = grid.locator('.hot-selection-outline-edge[data-edge="top"]').first();
  await cell.click();
  await expect(cell).toHaveClass(/ag-cell-focus/);
  await expect(outline).toBeVisible();
  const selectedBackground = await sampleCellBackground(page, cell);
  const selectedOutline = await outline.boundingBox();

  await cell.dblclick();
  const editor = cell.locator('input');
  await expect(editor).toBeFocused();
  await editor.fill('42');
  await expect(outline).toBeVisible();
  expect(await sampleCellBackground(page, cell)).toEqual(selectedBackground);
  expect(await outline.boundingBox()).toEqual(selectedOutline);
});
