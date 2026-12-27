const { expect } = require('@playwright/test');

async function expectToothGrowthTukeyReport(page) {
  const card = page.locator('#boxPage:not([hidden]) #statsResults .stats-table-card')
    .filter({ has: page.locator('.stats-table-caption', { hasText: /^Pairwise comparisons$/ }) });
  await expect(card).toHaveCount(1);
  await expect(card.locator('tbody tr')).toHaveCount(15);
  const pair = card.locator('tbody tr').filter({ has: page.locator('th[scope="row"]', { hasText: /^VC 0\.5 mg vs VC 2\.0 mg$/ }) });
  await expect(pair).toHaveCount(1);
  const cells = pair.locator('td');
  const statistic = await cells.nth(0).textContent();
  expect(statistic).toMatch(/^q = \d+\.\d{4}$/);
  expect(Number(statistic.slice(4))).toBeCloseTo(15.814, 3);
  await expect(cells.nth(1)).toHaveText('54');
  expect(Number(await cells.nth(2).textContent())).toBeCloseTo(-18.16, 2);
  await expect(card.locator('thead th', { hasText: /^p \(Tukey HSD\)$/ })).toHaveCount(1);
  const p = Number(await cells.nth(4).getAttribute('data-stats-pvalue-raw'));
  expect(Math.abs(p / 1.6915581409263555e-14 - 1)).toBeLessThan(1e-8);
  await expect(cells.nth(4)).toHaveText('< 0.001*');
  await expect(cells.nth(3)).toHaveText('-22.9581 to -13.3619');
}

module.exports = { expectToothGrowthTukeyReport };
