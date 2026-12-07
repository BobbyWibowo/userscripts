import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT_SPECIFIER = '../../src/seelie-utils.user.js';
const FIXTURE_HTML = readFileSync(join(ROOT, 'tests', 'fixtures', 'seelie-inventory.html'), 'utf8');
const CRAFTABLE_FIXTURE_HTML = readFileSync(join(ROOT, 'tests', 'fixtures', 'seelie-inventory-craftable.html'), 'utf8');

export const addedStyles = [];

export const WEEKLY_ORDER = [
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

export const setInventoryOrder = order => {
  localStorage.setItem('main-inventory', JSON.stringify(
    order.map(item => ({ type: 'boss', item, tier: 0, value: 0 }))
  ));
};

let imported = false;

export const flush = async (turns = 4) => {
  for (let index = 0; index < turns; index += 1) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
};

export const loadFixtureHtml = html => {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
};

export const loadInventoryFixture = () => {
  setInventoryOrder(WEEKLY_ORDER);
  loadFixtureHtml(FIXTURE_HTML);
};

export const loadCraftableFixture = () => {
  loadFixtureHtml(CRAFTABLE_FIXTURE_HTML);
};

export const loadSeelieUtils = async () => {
  window.history.replaceState({}, '', '/inventory');
  globalThis.GM_addStyle = css => {
    addedStyles.push(css);
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    return style;
  };
  globalThis.GM_getValue = (key, fallback) => fallback;
  globalThis.GM_setValue = () => {};

  if (!imported) {
    imported = true;
    await import(SCRIPT_SPECIFIER);
    if (document.readyState === 'loading') {
      document.dispatchEvent(new Event('DOMContentLoaded'));
    }
  }
  await flush();
};
