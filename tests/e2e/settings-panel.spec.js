import { expect, test } from '@playwright/test';

const FIXTURE_PATH = '/tests/fixtures/settings-panel.html';

test('opens, switches tabs, validates, and saves per-key values', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();

  const dialog = page.locator('dialog.us-settings');
  await expect(dialog).toBeVisible();
  await expect(page.locator('.us-settings-title')).toHaveText('Fixture settings');
  await expect(page.locator('.us-settings-tab[aria-selected="true"]')).toHaveText('General');

  await page.locator('.us-settings-tab', { hasText: 'Advanced' }).click();
  await expect(page.locator('[data-key="NAME"]')).toBeVisible();
  await page.locator('[data-key="NAME"] input').fill('');
  await page.locator('.us-settings-button-primary').click();
  await expect(page.locator('[data-key="NAME"] .us-settings-error'))
    .toHaveText('Name is required.');
  await expect(dialog).toBeVisible();

  await page.locator('[data-key="NAME"] input').fill('Bobby');
  await page.locator('.us-settings-button-primary').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.us-alert-message')).toContainText('Reload the page');
  await page.locator('.us-alert .us-settings-button-primary').click();
  await expect(page.locator('.us-alert')).toHaveCount(0);

  const stored = await page.evaluate(() => window.__settingsStorage);
  expect(stored).toMatchObject({ MODE: 'prod', ENABLED: true, LIMIT: 10, NAME: 'Bobby' });
});

test('centers the dialog in the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();

  const box = await page.locator('dialog.us-settings').boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs((box.x + box.width / 2) - 600)).toBeLessThan(2);
  expect(Math.abs((box.y + box.height / 2) - 400)).toBeLessThan(2);

  const closeBox = await page.locator('.us-settings-close').boundingBox();
  const iconBox = await page.locator('.us-settings-close svg').boundingBox();
  expect(Math.abs((closeBox.x + closeBox.width / 2) - (iconBox.x + iconBox.width / 2)))
    .toBeLessThan(1);
  expect(Math.abs((closeBox.y + closeBox.height / 2) - (iconBox.y + iconBox.height / 2)))
    .toBeLessThan(1);
});

test('keeps a stable height while switching tabs', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();
  const dialog = page.locator('dialog.us-settings');

  const before = await dialog.boundingBox();
  await page.locator('.us-settings-tab', { hasText: 'Advanced' }).click();
  const after = await dialog.boundingBox();
  expect(Math.abs(after.height - before.height)).toBeLessThan(1);
});

test('keeps pixel-based typography under a 14px root font', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.addStyleTag({ content: 'html { font-size: 14px; }' });
  await page.locator('#open-settings').click();
  await page.locator('.us-settings-tab', { hasText: 'Advanced' }).click();

  const sizes = await page.evaluate(() => {
    const px = selector => getComputedStyle(document.querySelector(selector)).fontSize;
    return {
      title: px('.us-settings-title'),
      tab: px('.us-settings-tab'),
      input: px('[data-key="NAME"] input'),
      description: px('.us-settings-description'),
      button: px('.us-settings-button')
    };
  });
  expect(sizes).toEqual({
    title: '16px',
    tab: '14px',
    input: '14px',
    description: '13px',
    button: '14px'
  });
});

test('closes on Escape and returns focus to the opener', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.us-settings')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('open-settings');
});

test('closes when the backdrop is clicked', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();
  await page.mouse.click(5, 5);
  await expect(page.locator('dialog.us-settings')).toHaveCount(0);
});

test('retains dismissed edits and warns before unload', async ({ page }) => {
  await page.goto(FIXTURE_PATH);
  await page.locator('#open-settings').click();
  await page.locator('.us-settings-tab', { hasText: 'Advanced' }).click();
  const name = page.locator('[data-key="NAME"] input');
  await name.fill('Pending');

  const beforeUnload = () => page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

  expect(await beforeUnload()).toBe(true);
  await page.locator('.us-settings-button', { hasText: 'Cancel' }).click();
  await expect(page.locator('dialog.us-settings')).toHaveCount(0);
  expect(await beforeUnload()).toBe(true);

  await page.locator('#open-settings').click();
  await page.locator('.us-settings-tab', { hasText: 'Advanced' }).click();
  await expect(name).toHaveValue('Pending');
  await name.fill('');
  expect(await beforeUnload()).toBe(false);
  await page.locator('.us-settings-button', { hasText: 'Cancel' }).click();
  expect(await beforeUnload()).toBe(false);
});
