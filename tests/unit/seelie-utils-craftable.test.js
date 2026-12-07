import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addedStyles,
  flush,
  loadCraftableFixture,
  loadSeelieUtils
} from '../helpers/seelie-utils-harness.js';

const grid = () => document.querySelector('#craft-grid');
const overlay = () => document.querySelector('[data-seelie-craftables]');
const badges = () => [...document.querySelectorAll('[data-seelie-craftable]')];

const badgeOf = (category, family, tier) =>
  document.querySelector(
    `[data-seelie-craftable][data-seelie-craft-category="${category}"][data-seelie-craft-family="${family}"][data-seelie-craft-tier="${tier}"]`
  );

const badgeValue = (category, family, tier) => badgeOf(category, family, tier)?.textContent ?? null;
const badgesInCategory = category =>
  badges().filter(badge => badge.getAttribute('data-seelie-craft-category') === category);

const inputOf = id => {
  const image = grid().querySelector(`img[src*="/${id}.png"]`);
  let card = image?.parentElement;
  while (card && !card.querySelector('input[type="number"]')) {
    card = card.parentElement;
  }
  return card?.querySelector('input[type="number"]') ?? null;
};

const setValue = (input, value) => {
  input.value = String(value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const switchTab = activeIndex => {
  const tabs = document.querySelectorAll('.inventory-tab');
  tabs.forEach((tab, index) => {
    tab.classList.toggle('text-purple-200', index === activeIndex);
  });
  tabs[activeIndex].click();
};

describe('seelie-utils craftable material counts', () => {
  beforeAll(async () => {
    await loadSeelieUtils();
  });

  beforeEach(async () => {
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/inventory');
    loadCraftableFixture();
    await flush();
  });

  it('renders craftable totals for every supported category on All', () => {
    expect(addedStyles.some(css => css.includes('[data-seelie-craftables]'))).toBe(true);
    expect(overlay()).not.toBeNull();
    expect(overlay().parentElement).toBe(grid());
    expect(grid().style.position).toBe('relative');
    expect(badges()).toHaveLength(12);

    expect(badgesInCategory('common')).toHaveLength(2);
    expect(badgesInCategory('elite')).toHaveLength(2);
    expect(badgesInCategory('domain')).toHaveLength(3);
    expect(badgesInCategory('talent')).toHaveLength(2);
    expect(badgesInCategory('gemstone')).toHaveLength(3);

    expect(badgeValue('common', 'slime', 1)).toBe('9');
    expect(badgeValue('common', 'slime', 2)).toBe('4');
    expect(badgeValue('elite', 'horn', 1)).toBe('0');
    expect(badgeValue('elite', 'horn', 2)).toBe('1');
    expect(badgeValue('domain', 'decarabian', 1)).toBe('9');
    expect(badgeValue('domain', 'decarabian', 2)).toBe('3');
    expect(badgeValue('domain', 'decarabian', 3)).toBe('2');
    expect(badgeValue('talent', 'freedom', 1)).toBe('9');
    expect(badgeValue('talent', 'freedom', 2)).toBe('3');
    expect(badgeValue('gemstone', 'agnidus_agate', 1)).toBe('9');
    expect(badgeValue('gemstone', 'agnidus_agate', 2)).toBe('3');
    expect(badgeValue('gemstone', 'agnidus_agate', 3)).toBe('2');

    expect(document.querySelector(
      '[data-seelie-craft-category="gemstone"][data-seelie-craft-family="brilliant_diamond"]'
    )).toBeNull();
    expect(inputOf('apple')).not.toBeNull();
    expect(badges().some(badge => badge.getAttribute('data-seelie-craft-family') === 'apple')).toBe(false);
    expect(badges().some(badge => badge.getAttribute('data-seelie-craft-tier') === '0')).toBe(false);
  });

  it('uses only two target tiers for three-tier materials', () => {
    expect(badgeValue('common', 'slime', 1)).toBe('9');
    expect(badgeValue('common', 'slime', 2)).toBe('4');
    expect(badgeValue('common', 'slime', 3)).toBeNull();
    expect(badgeValue('elite', 'horn', 2)).toBe('1');
    expect(badgeValue('elite', 'horn', 3)).toBeNull();
    expect(badgeValue('talent', 'freedom', 2)).toBe('3');
    expect(badgeValue('talent', 'freedom', 3)).toBeNull();
  });

  it('uses three target tiers for four-tier materials', () => {
    expect(badgeValue('domain', 'decarabian', 1)).toBe('9');
    expect(badgeValue('domain', 'decarabian', 2)).toBe('3');
    expect(badgeValue('domain', 'decarabian', 3)).toBe('2');
    expect(badgeValue('domain', 'decarabian', 4)).toBeNull();
    expect(badgeValue('gemstone', 'agnidus_agate', 3)).toBe('2');
    expect(badgeValue('gemstone', 'agnidus_agate', 4)).toBeNull();
  });

  it('scopes totals to the active category tab', async () => {
    switchTab(1);
    await flush();
    expect(badges()).toHaveLength(2);
    expect(badgesInCategory('common')).toHaveLength(2);

    switchTab(2);
    await flush();
    expect(badges()).toHaveLength(2);
    expect(badgesInCategory('elite')).toHaveLength(2);

    switchTab(3);
    await flush();
    expect(badges()).toHaveLength(3);
    expect(badgesInCategory('domain')).toHaveLength(3);

    switchTab(4);
    await flush();
    expect(badges()).toHaveLength(2);
    expect(badgesInCategory('talent')).toHaveLength(2);

    switchTab(5);
    await flush();
    expect(badges()).toHaveLength(3);
    expect(badgesInCategory('gemstone')).toHaveLength(3);

    switchTab(6);
    await flush();
    expect(overlay()).toBeNull();
    expect(badges()).toHaveLength(0);

    switchTab(0);
    await flush();
    expect(overlay()).not.toBeNull();
    expect(badges()).toHaveLength(12);
  });

  it('updates craftable totals from all lower tiers', () => {
    setValue(inputOf('slime_0'), 0);
    expect(badgeValue('common', 'slime', 1)).toBe('0');
    expect(badgeValue('common', 'slime', 2)).toBe('1');

    setValue(inputOf('slime_0'), 27);
    setValue(inputOf('slime_1'), 3);
    expect(badgeValue('common', 'slime', 1)).toBe('9');
    expect(badgeValue('common', 'slime', 2)).toBe('4');

    setValue(inputOf('decarabian_1'), 3);
    expect(badgeValue('domain', 'decarabian', 1)).toBe('9');
    expect(badgeValue('domain', 'decarabian', 2)).toBe('4');
    expect(badgeValue('domain', 'decarabian', 3)).toBe('2');
  });

  it('skips dependent badges when a lower tier is hidden', async () => {
    inputOf('slime_0').closest('.inventory-item').remove();
    await flush();

    expect(badgesInCategory('common')).toHaveLength(0);
    expect(badges()).toHaveLength(10);
    expect(badgesInCategory('domain')).toHaveLength(3);
  });

  it('recalculates after W/S keyboard-style value changes', async () => {
    const lowest = inputOf('slime_0');
    lowest.focus();
    lowest.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    lowest.value = '30';
    await flush();

    expect(badgeValue('common', 'slime', 1)).toBe('10');
    expect(badgeValue('common', 'slime', 2)).toBe('4');
  });

  it('excludes Brilliant Diamond by family id rather than position', async () => {
    const card = grid().querySelector('img[src*="brilliant_diamond_3.png"]').closest('.inventory-item');
    grid().append(card);
    await flush();

    expect(badges()).toHaveLength(12);
    expect(document.querySelector(
      '[data-seelie-craft-category="gemstone"][data-seelie-craft-family="brilliant_diamond"]'
    )).toBeNull();
    expect(badgesInCategory('gemstone')).toHaveLength(3);
  });
});
