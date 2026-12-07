import { expect, test } from '@playwright/test';

const FIXTURE_PATH = '/tests/fixtures/seelie-inventory-craftable.html';
const SCRIPT_PATH = 'src/seelie-utils.user.js';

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

const openCraftableFixture = async page => {
  await page.goto(FIXTURE_PATH);
  await page.evaluate(() => history.replaceState({}, '', '/inventory'));
  await page.evaluate(installStubs);
  await page.addScriptTag({ path: SCRIPT_PATH });
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(12);
};

const badgeFor = (page, category, family, tier) =>
  page.locator(
    `[data-seelie-craftable][data-seelie-craft-category="${category}"][data-seelie-craft-family="${family}"][data-seelie-craft-tier="${tier}"]`
  );

const badgesInCategory = (page, category) =>
  page.locator(`[data-seelie-craftable][data-seelie-craft-category="${category}"]`);

const inputFor = (page, id) =>
  page
    .locator('#craft-grid .inventory-item')
    .filter({ has: page.locator(`img[src*="/${id}.png"]`) })
    .locator('input[type="number"]');

const switchTab = async (page, index) => {
  await page.evaluate(activeIndex => {
    const tabs = document.querySelectorAll('.inventory-tab');
    tabs.forEach((tab, tabIndex) => {
      tab.classList.toggle('text-purple-200', tabIndex === activeIndex);
    });
    tabs[activeIndex].click();
  }, index);
};

const measureLayout = () => {
  const grid = document.querySelector('#craft-grid');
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

test('renders craftable totals for every supported category on All', async ({ page }) => {
  await openCraftableFixture(page);

  await expect(badgesInCategory(page, 'common')).toHaveCount(2);
  await expect(badgesInCategory(page, 'elite')).toHaveCount(2);
  await expect(badgesInCategory(page, 'domain')).toHaveCount(3);
  await expect(badgesInCategory(page, 'talent')).toHaveCount(2);
  await expect(badgesInCategory(page, 'gemstone')).toHaveCount(3);

  await expect(badgeFor(page, 'common', 'slime', 1)).toHaveText('9');
  await expect(badgeFor(page, 'common', 'slime', 2)).toHaveText('4');
  await expect(badgeFor(page, 'elite', 'horn', 1)).toHaveText('0');
  await expect(badgeFor(page, 'elite', 'horn', 2)).toHaveText('1');
  await expect(badgeFor(page, 'domain', 'decarabian', 1)).toHaveText('9');
  await expect(badgeFor(page, 'domain', 'decarabian', 2)).toHaveText('3');
  await expect(badgeFor(page, 'domain', 'decarabian', 3)).toHaveText('2');
  await expect(badgeFor(page, 'talent', 'freedom', 1)).toHaveText('9');
  await expect(badgeFor(page, 'talent', 'freedom', 2)).toHaveText('3');
  await expect(badgeFor(page, 'gemstone', 'agnidus_agate', 1)).toHaveText('9');
  await expect(badgeFor(page, 'gemstone', 'agnidus_agate', 2)).toHaveText('3');
  await expect(badgeFor(page, 'gemstone', 'agnidus_agate', 3)).toHaveText('2');

  await expect(page.locator(
    '[data-seelie-craft-category="gemstone"][data-seelie-craft-family="brilliant_diamond"]'
  )).toHaveCount(0);
  await expect(page.locator('[data-seelie-craft-family="apple"]')).toHaveCount(0);
  await expect(page.locator('[data-seelie-craft-tier="0"]')).toHaveCount(0);

  const overlayPosition = await page.locator('[data-seelie-craftables]')
    .evaluate(element => getComputedStyle(element).position);
  expect(overlayPosition).toBe('absolute');

  const badgeBox = await badgeFor(page, 'common', 'slime', 1).boundingBox();
  const tileBox = await page.locator('img[src*="/img/items/common/slime_1.png"]')
    .evaluate(image => {
      const box = image.parentElement.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
  expect(badgeBox.height).toBeCloseTo(17, 0);
  expect(Math.abs(badgeBox.x + badgeBox.width - (tileBox.x + tileBox.width - 3))).toBeLessThan(2);
  expect(Math.abs(badgeBox.y + badgeBox.height - (tileBox.y + tileBox.height - 3))).toBeLessThan(2);
});

test('scopes totals to the active category tab', async ({ page }) => {
  await openCraftableFixture(page);

  await switchTab(page, 1);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(2);
  await expect(badgesInCategory(page, 'common')).toHaveCount(2);

  await switchTab(page, 2);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(2);
  await expect(badgesInCategory(page, 'elite')).toHaveCount(2);

  await switchTab(page, 3);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(3);
  await expect(badgesInCategory(page, 'domain')).toHaveCount(3);

  await switchTab(page, 4);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(2);
  await expect(badgesInCategory(page, 'talent')).toHaveCount(2);

  await switchTab(page, 5);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(3);
  await expect(badgesInCategory(page, 'gemstone')).toHaveCount(3);

  await switchTab(page, 6);
  await expect(page.locator('[data-seelie-craftables]')).toHaveCount(0);

  await switchTab(page, 0);
  await expect(page.locator('[data-seelie-craftables]')).toHaveCount(1);
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(12);
});

test('updates three-tier and four-tier counts live', async ({ page }) => {
  await openCraftableFixture(page);

  await inputFor(page, 'slime_0').fill('0');
  await expect(badgeFor(page, 'common', 'slime', 1)).toHaveText('0');
  await expect(badgeFor(page, 'common', 'slime', 2)).toHaveText('1');

  await inputFor(page, 'slime_0').fill('27');
  await inputFor(page, 'slime_1').fill('3');
  await expect(badgeFor(page, 'common', 'slime', 1)).toHaveText('9');
  await expect(badgeFor(page, 'common', 'slime', 2)).toHaveText('4');

  await inputFor(page, 'decarabian_1').fill('3');
  await expect(badgeFor(page, 'domain', 'decarabian', 1)).toHaveText('9');
  await expect(badgeFor(page, 'domain', 'decarabian', 2)).toHaveText('4');
  await expect(badgeFor(page, 'domain', 'decarabian', 3)).toHaveText('2');
});

test('updates after W/S keyboard-style edits', async ({ page }) => {
  await openCraftableFixture(page);

  await inputFor(page, 'slime_0').focus();
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press('w');
  }
  await expect(badgeFor(page, 'common', 'slime', 1)).toHaveText('10');
  await expect(badgeFor(page, 'common', 'slime', 2)).toHaveText('4');
});

test('does not reflow the material grid when the overlay is added', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.evaluate(() => history.replaceState({}, '', '/inventory'));

  const before = await page.evaluate(measureLayout);

  await page.evaluate(installStubs);
  await page.addScriptTag({ path: SCRIPT_PATH });
  await expect(page.locator('[data-seelie-craftable]')).toHaveCount(12);

  const after = await page.evaluate(measureLayout);
  expect(after).toEqual(before);
});
