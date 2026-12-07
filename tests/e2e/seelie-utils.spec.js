import { expect, test } from '@playwright/test';

const FIXTURE_PATH = '/tests/fixtures/seelie-inventory.html';
const SCRIPT_PATH = 'src/seelie-utils.user.js';

const WEEKLY_ORDER = [
  'dvalins_plume',
  'dvalins_claw',
  'dvalins_sigh',
  'cornerstone',
  'tail_of_boreas',
  'ring_of_boreas',
  'spirit_locket_of_boreas',
  'tusk_of_monoceros_caeli',
  'shard_of_a_foul_legacy',
  'shadow_of_the_warrior'
];

const setInventoryOrder = order => {
  localStorage.setItem('main-inventory', JSON.stringify(
    order.map(item => ({ type: 'boss', item, tier: 0, value: 0 }))
  ));
};

const installStubs = () => {
  window.GM_addStyle = css => {
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement).append(style);
    return style;
  };
  window.GM_getValue = (key, fallback) => fallback;
  window.GM_setValue = () => {};
};

const openFixture = async page => {
  await page.goto(FIXTURE_PATH);
  await page.evaluate(setInventoryOrder, WEEKLY_ORDER);
  await page.evaluate(() => history.replaceState({}, '', '/inventory'));
  await page.evaluate(installStubs);
  await page.addScriptTag({ path: SCRIPT_PATH });
  await expect(page.locator('[data-seelie-weekly-total]')).toHaveCount(3);
};

const measureLayout = () => {
  const grid = document.querySelector('#weekly-grid');
  const round = value => Math.round(value * 1000) / 1000;
  const rect = element => {
    const box = element.getBoundingClientRect();
    return [round(box.x), round(box.y), round(box.width), round(box.height)];
  };
  const items = [...grid.children].filter(child => child.classList.contains('inventory-item'));
  return {
    grid: rect(grid),
    items: items.map(rect),
    scroll: [grid.scrollWidth, grid.scrollHeight]
  };
};

test('renders weekly totals, positions the overlay, and updates live', async ({ page }) => {
  await openFixture(page);

  const badges = page.locator('[data-seelie-weekly-total]');
  await expect(badges).toHaveText(['6', '15', '24']);
  await expect(page.locator('[data-seelie-weekly-totals]')).toHaveCount(1);

  const overlayPosition = await page.locator('[data-seelie-weekly-totals]')
    .evaluate(element => getComputedStyle(element).position);
  expect(overlayPosition).toBe('absolute');

  const badgeBox = await badges.first().boundingBox();
  const tileBox = await page.locator('#weekly-grid > .inventory-item').first()
    .locator('.inventory-image').boundingBox();
  expect(badgeBox.height).toBeCloseTo(17, 0);
  expect(Math.abs(badgeBox.x - (tileBox.x + 3))).toBeLessThan(2);
  expect(Math.abs(badgeBox.y - (tileBox.y + 3))).toBeLessThan(2);

  await page.locator('#weekly-grid input[type="number"]').nth(0).fill('10');
  await expect(badges.nth(0)).toHaveText('15');
  await expect(badges.nth(1)).toHaveText('15');
  await expect(badges.nth(2)).toHaveText('24');
});

test('does not reflow the grid when the overlay is added', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.evaluate(setInventoryOrder, WEEKLY_ORDER);
  await page.evaluate(() => history.replaceState({}, '', '/inventory'));

  const before = await page.evaluate(measureLayout);

  await page.evaluate(installStubs);
  await page.addScriptTag({ path: SCRIPT_PATH });
  await expect(page.locator('[data-seelie-weekly-total]')).toHaveCount(3);

  const after = await page.evaluate(measureLayout);
  expect(after).toEqual(before);
});

test('keeps complete groups and skips partial groups when filters hide items', async ({ page }) => {
  await openFixture(page);

  await page.evaluate(() => {
    document.querySelector('img[src*="cornerstone.png"]').closest('.inventory-item').remove();
    document.querySelector('img[src*="tail_of_boreas.png"]').closest('.inventory-item').remove();
  });

  const badges = page.locator('[data-seelie-weekly-total]');
  await expect(badges).toHaveCount(2);
  await expect(badges).toHaveText(['6', '24']);
});

test('updates totals after W/S keyboard-style edits', async ({ page }) => {
  await openFixture(page);

  const input = page.locator('#weekly-grid input[type="number"]').first();
  await input.focus();
  await page.keyboard.press('w');
  await expect(page.locator('[data-seelie-weekly-total]').first()).toHaveText('7');
});

test('renders on All for weekly boss mats and removes totals on other tabs', async ({ page }) => {
  await openFixture(page);
  const badges = page.locator('[data-seelie-weekly-total]');
  await expect(badges).toHaveCount(3);

  await page.evaluate(() => {
    const tabs = document.querySelectorAll('.inventory-tab');
    tabs[1].classList.remove('text-purple-200');
    tabs[0].classList.add('text-purple-200');
    tabs[0].click();
  });
  await expect(badges).toHaveCount(3);
  await expect(badges).toHaveText(['6', '15', '24']);

  await page.evaluate(() => {
    const tabs = document.querySelectorAll('.inventory-tab');
    tabs[0].classList.remove('text-purple-200');
    tabs[2].classList.add('text-purple-200');
    tabs[2].click();
  });
  await expect(page.locator('[data-seelie-weekly-totals]')).toHaveCount(0);

  await page.evaluate(() => {
    const tabs = document.querySelectorAll('.inventory-tab');
    tabs[2].classList.remove('text-purple-200');
    tabs[1].classList.add('text-purple-200');
    tabs[1].click();
  });
  await expect(page.locator('[data-seelie-weekly-totals]')).toHaveCount(1);
  await expect(badges).toHaveCount(3);
});
