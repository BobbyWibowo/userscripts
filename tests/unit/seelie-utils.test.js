import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addedStyles,
  flush,
  loadInventoryFixture,
  loadSeelieUtils,
  setInventoryOrder,
  WEEKLY_ORDER
} from '../helpers/seelie-utils-harness.js';

const grid = () => document.querySelector('#weekly-grid');
const overlay = () => document.querySelector('[data-seelie-weekly-totals]');
const badges = () => [...document.querySelectorAll('[data-seelie-weekly-total]')];
const badgeTexts = () => badges().map(badge => badge.textContent);
const inputs = () => [...grid().querySelectorAll('input[type="number"]')];

const setValue = (input, value) => {
  input.value = String(value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const appendWeeklyItem = (source, value) => {
  const item = document.createElement('div');
  item.className = 'inventory-item';
  item.innerHTML = `
    <div class="inventory-image"><img src="/img/items/boss/${source}" alt=""></div>
    <input type="number" min="0" value="${value}">
  `;
  grid().append(item);
  return item;
};

const switchTab = activeIndex => {
  const tabs = document.querySelectorAll('.inventory-tab');
  tabs.forEach((tab, index) => {
    tab.classList.toggle('text-purple-200', index === activeIndex);
  });
  tabs[activeIndex].click();
};

describe('seelie-utils weekly inventory totals', () => {
  beforeAll(async () => {
    await loadSeelieUtils();
  });

  beforeEach(async () => {
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/inventory');
    loadInventoryFixture();
    await flush();
  });

  it('injects the overlay styles and renders one total per complete group', () => {
    expect(addedStyles.some(css => css.includes('[data-seelie-weekly-totals]'))).toBe(true);
    expect(overlay()).not.toBeNull();
    expect(overlay().parentElement).toBe(grid());
    expect(grid().style.position).toBe('relative');
    expect(badges()).toHaveLength(3);
    expect(badgeTexts()).toEqual(['6', '15', '24']);
  });

  it('skips Cornerstone without relying on its position or text', () => {
    expect(inputs()).toHaveLength(12);
    expect(inputs()[3].closest('.inventory-item').querySelector('img').getAttribute('src'))
      .toContain('cornerstone.png');
    expect(badges()).toHaveLength(3);
    expect(badgeTexts()).not.toContain('99');
    expect(badgeTexts()).not.toContain('200');
    expect(badgeTexts()).not.toContain('100');
    expect(badgeTexts()).toEqual(['6', '15', '24']);
  });

  it('renders weekly boss totals on the All tab and ignores other items', async () => {
    switchTab(0);
    await flush();
    expect(overlay()).not.toBeNull();
    expect(badges()).toHaveLength(3);
    expect(badgeTexts()).toEqual(['6', '15', '24']);
    expect(inputs()).toHaveLength(12);
  });

  it('updates only the affected group as inputs change', () => {
    setValue(inputs()[0], 10);
    expect(badgeTexts()).toEqual(['15', '15', '24']);

    setValue(inputs()[4], 0);
    expect(badgeTexts()).toEqual(['15', '11', '24']);

    setValue(inputs()[8], 100);
    expect(badgeTexts()).toEqual(['15', '11', '116']);
  });

  it('treats empty values as zero and toggles the zero state', () => {
    setValue(inputs()[0], '');
    setValue(inputs()[1], '');
    setValue(inputs()[2], '');

    expect(badgeTexts()[0]).toBe('0');
    expect(badges()[0].hasAttribute('data-zero')).toBe(true);

    setValue(inputs()[0], 5);
    expect(badgeTexts()[0]).toBe('5');
    expect(badges()[0].hasAttribute('data-zero')).toBe(false);
  });

  it('adds totals for appended items and waits for complete groups', async () => {
    setInventoryOrder([...WEEKLY_ORDER, 'new_a', 'new_b', 'new_c']);
    appendWeeklyItem('new_a.png', 1);
    appendWeeklyItem('new_b.png', 2);
    await flush();
    expect(badges()).toHaveLength(3);

    appendWeeklyItem('new_c.png', 3);
    await flush();
    expect(badges()).toHaveLength(4);
    expect(badgeTexts()).toEqual(['6', '15', '24', '6']);
  });

  it('finds the grid and renders totals when Cornerstone is filtered out', async () => {
    grid().querySelector('img[src*="cornerstone.png"]').closest('.inventory-item').remove();
    await flush();
    expect(badges()).toHaveLength(3);
    expect(badgeTexts()).toEqual(['6', '15', '24']);
  });

  it('skips incomplete groups when filters hide individual items', async () => {
    grid().querySelector('img[src*="cornerstone.png"]').closest('.inventory-item').remove();
    grid().querySelector('img[src*="tail_of_boreas.png"]').closest('.inventory-item').remove();
    await flush();
    expect(badges()).toHaveLength(2);
    expect(badgeTexts()).toEqual(['6', '24']);
  });

  it('recalculates after W/S keyboard-style value changes', async () => {
    const input = inputs()[0];
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    input.value = String(Number(input.value) + 1);
    await flush();
    expect(badgeTexts()[0]).toBe('7');
  });

  it('does not render on other inventory tabs', async () => {
    switchTab(2);
    await flush();
    expect(overlay()).toBeNull();
    expect(badges()).toHaveLength(0);

    switchTab(1);
    await flush();
    expect(overlay()).not.toBeNull();
    expect(badges()).toHaveLength(3);
  });

  it('does not render on other pages', async () => {
    window.history.replaceState({}, '', '/planner');
    document.body.append(document.createElement('div'));
    await flush();
    expect(overlay()).toBeNull();
    expect(badges()).toHaveLength(0);

    window.history.replaceState({}, '', '/inventory');
    document.body.append(document.createElement('div'));
    await flush();
    expect(badges()).toHaveLength(3);
  });

  it('detects the Weekly tab by its icon rather than its label', async () => {
    document.querySelector('#weekly-tab span').textContent = 'Hàng tuần';
    document.body.append(document.createElement('div'));
    await flush();
    expect(badges()).toHaveLength(3);
    expect(badgeTexts()).toEqual(['6', '15', '24']);
  });
});
