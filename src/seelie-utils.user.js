// ==UserScript==
// @name         Seelie.me Utils
// @namespace    https://github.com/BobbyWibowo
// @version      1.0.1
// @description  Utilities for Seelie.me.
// @author       Bobby Wibowo
// @license      MIT
// @match        *://*.seelie.me/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=seelie.me
// @run-at       document-end
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const _LOG_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  });

  const log = (message, ...args) => {
    const prefix = `[${_LOG_TIME_FORMAT.format(Date.now())}]: `;
    if (typeof message === 'string') {
      return console.log(prefix + message, ...args);
    } else {
      return console.log(prefix, message, ...args);
    }
  };

  /** CONFIG **/

  const ENV = {
    MODE: GM_getValue('MODE', 'PROD')
  };

  let logDebug = () => {};
  if (ENV.MODE !== 'PROD') {
    log('MODE =', ENV.MODE);
    logDebug = log;
  }

  /** UTILS **/

  const waitPageLoaded = () => {
    return new Promise(resolve => {
      if (document.readyState === 'complete' ||
        document.readyState === 'loaded' ||
        document.readyState === 'interactive') {
        resolve();
      } else {
        document.addEventListener('DOMContentLoaded', resolve);
      }
    });
  };

  const doInputFocus = element => {
    if (element.type !== 'number' && element.type !== 'text') {
      return false;
    }

    // Skip name input for custom characters.
    if (element.id === 'name') {
      return false;
    }

    // Select-all input value.
    element.select();
  };

  /** WEEKLY INVENTORY TOTALS **/

  const WEEKLY_INVENTORY_PATH = '/inventory';
  const WEEKLY_GROUP_SIZE = 3;
  const WEEKLY_CORNERSTONE_IMAGE = '/img/items/boss/cornerstone.png';
  const WEEKLY_CORNERSTONE_ID = WEEKLY_CORNERSTONE_IMAGE.split('/').pop().replace(/\.[^.]+$/, '');
  const ALL_TAB_ICON = '/img/inventory-filters/all.png';
  const WEEKLY_TAB_ICON = '/img/inventory-filters/boss.png';

  const WEEKLY_TOTALS_STYLE = /*css*/`
  [data-seelie-weekly-totals] {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
  }
  [data-seelie-weekly-total] {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 1.125rem;
    height: 1.0625rem;
    padding: 0 0.25rem;
    border-radius: 9999px;
    background-color: rgb(17 24 39 / 0.9);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.16), 0 1px 3px rgb(0 0 0 / 0.5);
    color: #e9d5ff;
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  [data-seelie-weekly-total][data-zero] {
    color: rgb(156 163 175 / 0.95);
    opacity: 0.75;
  }
  `;

  const initWeeklyTotals = () => {
    GM_addStyle(WEEKLY_TOTALS_STYLE);

    let grid = null;
    let overlay = null;
    let groups = [];
    let inputGroups = new Map();
    let trackedItems = [];
    let resizeObserver = null;
    let weeklyMeta = null;
    let syncScheduled = false;
    let positionScheduled = false;

    const requestFrame = callback => {
      if (typeof requestAnimationFrame === 'function') {
        return requestAnimationFrame(callback);
      }
      return setTimeout(callback, 16);
    };

    const isInventoryPage = () =>
      location.pathname.replace(/\/+$/, '') === WEEKLY_INVENTORY_PATH;

    const isTabActive = button => {
      if (!button) {
        return false;
      }
      if (
        button.getAttribute('aria-selected') === 'true' ||
        button.getAttribute('aria-pressed') === 'true' ||
        button.getAttribute('data-state') === 'active' ||
        button.classList.contains('text-purple-200')
      ) {
        return true;
      }
      return Boolean(button.querySelector('.scale-x-100'));
    };

    const findActiveInventoryTab = () => {
      for (const tabIcon of [ALL_TAB_ICON, WEEKLY_TAB_ICON]) {
        const icons = document.querySelectorAll(`button img[src*="${tabIcon}"]`);
        for (const icon of icons) {
          const button = icon.closest('button');
          if (isTabActive(button)) {
            return button;
          }
        }
      }
      return null;
    };

    const findGridFromImage = image => {
      let item = image.parentElement;
      while (item && item !== document.body && !item.querySelector('input[type="number"]')) {
        item = item.parentElement;
      }
      return item && item !== document.body ? item.parentElement : null;
    };

    const findInventoryGrid = () => {
      const images = document.querySelectorAll('img[src*="/img/items/boss/"]');

      if (weeklyMeta) {
        for (const image of images) {
          const id = imageId(image);
          if (id !== WEEKLY_CORNERSTONE_ID && !weeklyMeta.has(id)) {
            continue;
          }
          const grid = findGridFromImage(image);
          if (grid) {
            return grid;
          }
        }
      }

      for (const image of images) {
        const grid = findGridFromImage(image);
        if (grid) {
          return grid;
        }
      }

      const cornerstone = document.querySelector(`img[src*="${WEEKLY_CORNERSTONE_IMAGE}"]`);
      return cornerstone ? findGridFromImage(cornerstone) : null;
    };

    const getItems = container =>
      [...container.children].filter(child => child.querySelector('input[type="number"]'));

    const imageId = image => {
      const source = image.getAttribute('src') || '';
      const filename = source.split('/').pop() || '';
      return filename.split(/[?#]/)[0].replace(/\.[^.]+$/, '');
    };

    const itemId = item => {
      const image = item.querySelector('img');
      return image ? imageId(image) : null;
    };

    const isCornerstone = item => {
      const image = item.querySelector('img');
      return Boolean(
        image && (image.getAttribute('src') || image.src || '').includes(WEEKLY_CORNERSTONE_IMAGE)
      );
    };

    const loadWeeklyMeta = () => {
      try {
        for (const key of Object.keys(localStorage)) {
          if (!key.endsWith('-inventory')) {
            continue;
          }
          const raw = localStorage.getItem(key);
          if (!raw) {
            continue;
          }
          const entries = JSON.parse(raw);
          if (!Array.isArray(entries)) {
            continue;
          }
          const order = entries
            .filter(entry => entry && entry.type === 'boss' && typeof entry.item === 'string')
            .map(entry => entry.item);
          if (!order.length || !order.includes(WEEKLY_CORNERSTONE_ID)) {
            continue;
          }

          const meta = new Map();
          let groupIndex = 0;
          let member = 0;
          for (const id of order) {
            if (id === WEEKLY_CORNERSTONE_ID) {
              continue;
            }
            meta.set(id, { groupIndex, member });
            member += 1;
            if (member === WEEKLY_GROUP_SIZE) {
              member = 0;
              groupIndex += 1;
            }
          }
          return meta;
        }
      } catch {
        // Unreadable storage falls back to visible-item grouping.
      }
      return null;
    };

    const updateGroup = group => {
      let total = 0;
      for (const input of group.inputs) {
        const value = Number(input.value);
        if (Number.isFinite(value)) {
          total += value;
        }
      }
      if (group.total === total) {
        return;
      }
      group.total = total;
      group.textNode.nodeValue = String(total);
      if (total === 0) {
        group.badge.setAttribute('data-zero', '');
      } else {
        group.badge.removeAttribute('data-zero');
      }
    };

    const onInput = event => {
      const group = inputGroups.get(event.target);
      if (group) {
        updateGroup(group);
      }
    };

    const onKeyDown = event => {
      if (
        event.target instanceof HTMLInputElement &&
        event.target.type === 'number' &&
        ['w', 'W', 's', 'S'].includes(event.key)
      ) {
        scheduleSync();
      }
    };

    const positionBadges = () => {
      if (!grid || !overlay?.isConnected) {
        return;
      }
      const gridRect = grid.getBoundingClientRect();
      const offsetX = gridRect.left + grid.clientLeft;
      const offsetY = gridRect.top + grid.clientTop;
      const positions = [];

      for (const group of groups) {
        if (!group.badge.isConnected) {
          continue;
        }
        const tile = group.items[0].querySelector('img')?.parentElement || group.items[0];
        const rect = tile.getBoundingClientRect();
        positions.push({
          badge: group.badge,
          left: rect.left - offsetX + 3,
          top: rect.top - offsetY + 3
        });
      }

      for (const position of positions) {
        position.badge.style.left = `${position.left}px`;
        position.badge.style.top = `${position.top}px`;
      }
    };

    const schedulePosition = () => {
      if (positionScheduled) {
        return;
      }
      positionScheduled = true;
      requestFrame(() => {
        positionScheduled = false;
        positionBadges();
      });
    };

    const reset = () => {
      if (grid) {
        grid.removeEventListener('input', onInput);
        grid.removeEventListener('change', onInput);
        grid.removeEventListener('keydown', onKeyDown);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (overlay) {
        overlay.remove();
      }
      overlay = null;
      grid = null;
      groups = [];
      inputGroups = new Map();
      trackedItems = [];
    };

    const createGroup = (items, inputs) => {
      const badge = document.createElement('div');
      badge.setAttribute('data-seelie-weekly-total', '');
      const textNode = document.createTextNode('0');
      badge.append(textNode);
      overlay.append(badge);

      const group = {
        items,
        inputs,
        badge,
        textNode,
        total: null
      };
      for (const input of group.inputs) {
        inputGroups.set(input, group);
      }
      groups.push(group);
      updateGroup(group);
    };

    const build = (nextGrid, items) => {
      reset();
      grid = nextGrid;
      trackedItems = items;

      if (getComputedStyle(grid).position === 'static') {
        grid.style.position = 'relative';
      }

      overlay = document.createElement('div');
      overlay.setAttribute('data-seelie-weekly-totals', '');
      overlay.setAttribute('aria-hidden', 'true');

      weeklyMeta = loadWeeklyMeta();
      const meta = weeklyMeta;
      if (meta && meta.size) {
        const grouped = new Map();
        for (const item of items) {
          const id = itemId(item);
          const info = meta.get(id);
          if (!info) {
            continue;
          }
          let entries = grouped.get(info.groupIndex);
          if (!entries) {
            entries = [];
            grouped.set(info.groupIndex, entries);
          }
          entries.push({
            item,
            input: item.querySelector('input[type="number"]'),
            member: info.member
          });
        }

        for (const entries of grouped.values()) {
          if (entries.length !== WEEKLY_GROUP_SIZE) {
            continue;
          }
          entries.sort((left, right) => left.member - right.member);
          if (entries.some((entry, index) => entry.member !== index)) {
            continue;
          }
          createGroup(
            entries.map(entry => entry.item),
            entries.map(entry => entry.input)
          );
        }
      } else {
        let groupItems = [];
        for (const item of items) {
          if (isCornerstone(item)) {
            continue;
          }
          groupItems.push(item);
          if (groupItems.length === WEEKLY_GROUP_SIZE) {
            createGroup(
              groupItems,
              groupItems.map(item => item.querySelector('input[type="number"]'))
            );
            groupItems = [];
          }
        }
      }

      grid.append(overlay);
      grid.addEventListener('input', onInput);
      grid.addEventListener('change', onInput);
      grid.addEventListener('keydown', onKeyDown);
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(schedulePosition);
        resizeObserver.observe(grid);
      }
      positionBadges();
      logDebug(`Weekly totals: ${groups.length} group(s).`);
    };

    const sync = () => {
      if (!isInventoryPage()) {
        reset();
        return;
      }

      if (!findActiveInventoryTab()) {
        reset();
        return;
      }

      const nextGrid = findInventoryGrid();
      if (!nextGrid) {
        reset();
        return;
      }

      const items = getItems(nextGrid);
      const isCurrent = nextGrid === grid &&
        overlay?.isConnected &&
        items.length === trackedItems.length &&
        items.every((item, index) => item === trackedItems[index]) &&
        groups.every(group =>
          group.badge.isConnected &&
          group.inputs.every(input => input.isConnected)
        );

      if (isCurrent) {
        for (const group of groups) {
          updateGroup(group);
        }
        return;
      }

      build(nextGrid, items);
    };

    const scheduleSync = () => {
      if (syncScheduled) {
        return;
      }
      syncScheduled = true;
      requestFrame(() => {
        syncScheduled = false;
        sync();
      });
    };

    new MutationObserver(scheduleSync).observe(document.body, {
      childList: true,
      subtree: true
    });
    document.addEventListener('click', scheduleSync, true);
    window.addEventListener('popstate', scheduleSync);
    window.addEventListener('resize', schedulePosition, { passive: true });
    sync();
  };

  /** CRAFTABLE MATERIAL COUNTS **/

  const CRAFTABLE_INVENTORY_PATH = '/inventory';
  const CRAFTABLE_TABS = [
    { icon: ALL_TAB_ICON, category: null },
    { icon: '/img/inventory-filters/common.png', category: 'common' },
    { icon: '/img/inventory-filters/common_rare.png', category: 'elite' },
    { icon: '/img/inventory-filters/wam.png', category: 'domain' },
    { icon: '/img/inventory-filters/talent.png', category: 'talent' },
    { icon: '/img/inventory-filters/element_1.png', category: 'gemstone' }
  ];
  const CRAFTABLE_CATEGORIES = [
    { key: 'common', path: '/img/items/common/', tiers: 3, excludedFamilies: [] },
    { key: 'elite', path: '/img/items/common_rare/', tiers: 3, excludedFamilies: [] },
    { key: 'domain', path: '/img/items/wam/', tiers: 4, excludedFamilies: [] },
    { key: 'talent', path: '/img/items/talent/', tiers: 3, excludedFamilies: [] },
    { key: 'gemstone', path: '/img/items/element_1/', tiers: 4, excludedFamilies: ['brilliant_diamond'] }
  ];
  const CRAFTABLE_IMAGE_SELECTOR = CRAFTABLE_CATEGORIES
    .map(category => `img[src*="${category.path}"]`)
    .join(', ');
  const CRAFTABLE_TIER_PATTERN = /^(.*)_(\d+)$/;

  const CRAFTABLE_STYLE = /*css*/`
  [data-seelie-craftables] {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
  }
  [data-seelie-craftable] {
    position: absolute;
    transform: translate(-100%, -100%);
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 1.125rem;
    height: 1.0625rem;
    padding: 0 0.25rem;
    border-radius: 9999px;
    background-color: rgb(17 24 39 / 0.9);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.16), 0 1px 3px rgb(0 0 0 / 0.5);
    color: #e9d5ff;
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  [data-seelie-craftable][data-zero] {
    color: rgb(156 163 175 / 0.95);
    opacity: 0.75;
  }
  `;

  const initCraftableMaterials = () => {
    GM_addStyle(CRAFTABLE_STYLE);

    let grid = null;
    let overlay = null;
    let families = [];
    let inputFamilies = new Map();
    let trackedItems = [];
    let resizeObserver = null;
    let activeCategory = null;
    let syncScheduled = false;
    let positionScheduled = false;

    const requestFrame = callback => {
      if (typeof requestAnimationFrame === 'function') {
        return requestAnimationFrame(callback);
      }
      return setTimeout(callback, 16);
    };

    const isInventoryPage = () =>
      location.pathname.replace(/\/+$/, '') === CRAFTABLE_INVENTORY_PATH;

    const isTabActive = button => {
      if (!button) {
        return false;
      }
      if (
        button.getAttribute('aria-selected') === 'true' ||
        button.getAttribute('aria-pressed') === 'true' ||
        button.getAttribute('data-state') === 'active' ||
        button.classList.contains('text-purple-200')
      ) {
        return true;
      }
      return Boolean(button.querySelector('.scale-x-100'));
    };

    const findActiveCraftableTab = () => {
      for (const tab of CRAFTABLE_TABS) {
        const icons = document.querySelectorAll(`button img[src*="${tab.icon}"]`);
        for (const icon of icons) {
          const button = icon.closest('button');
          if (isTabActive(button)) {
            return { button, category: tab.category };
          }
        }
      }
      return null;
    };

    const findGridFromImage = image => {
      let item = image.parentElement;
      while (item && item !== document.body && !item.querySelector('input[type="number"]')) {
        item = item.parentElement;
      }
      return item && item !== document.body ? item.parentElement : null;
    };

    const findCraftableGrid = () => {
      for (const image of document.querySelectorAll(CRAFTABLE_IMAGE_SELECTOR)) {
        const nextGrid = findGridFromImage(image);
        if (nextGrid) {
          return nextGrid;
        }
      }
      return null;
    };

    const getItems = container =>
      [...container.children].filter(child => child.querySelector('input[type="number"]'));

    const imageId = image => {
      const source = image.getAttribute('src') || '';
      const filename = source.split('/').pop() || '';
      return filename.split(/[?#]/)[0].replace(/\.[^.]+$/, '');
    };

    const parseCraftableItem = (item, categoryKey) => {
      const image = item.querySelector('img');
      const source = image?.getAttribute('src') || '';
      const category = CRAFTABLE_CATEGORIES.find(entry => source.includes(entry.path));
      if (!category || (categoryKey && category.key !== categoryKey)) {
        return null;
      }
      const match = CRAFTABLE_TIER_PATTERN.exec(imageId(image));
      if (!match) {
        return null;
      }
      const family = match[1];
      const tier = Number(match[2]);
      if (tier >= category.tiers || category.excludedFamilies.includes(family)) {
        return null;
      }
      return {
        category,
        family,
        tier,
        item,
        tile: image.parentElement,
        input: item.querySelector('input[type="number"]')
      };
    };

    const amountOf = (family, tier) => {
      const entry = family.tiers.get(tier);
      if (!entry) {
        return 0;
      }
      const value = Number(entry.input.value);
      return Number.isFinite(value) ? value : 0;
    };

    const hasLowerTiers = (family, targetTier) => {
      for (let tier = 0; tier < targetTier; tier += 1) {
        if (!family.tiers.has(tier)) {
          return false;
        }
      }
      return true;
    };

    const craftableOf = (family, targetTier) => {
      let numerator = 0;
      for (let tier = 0; tier < targetTier; tier += 1) {
        numerator += amountOf(family, tier) * (3 ** tier);
      }
      return Math.floor(numerator / (3 ** targetTier));
    };

    const updateFamily = family => {
      for (const [targetTier, record] of family.badges) {
        if (!hasLowerTiers(family, targetTier)) {
          continue;
        }
        const total = craftableOf(family, targetTier);
        if (record.total === total) {
          continue;
        }
        record.total = total;
        record.textNode.nodeValue = String(total);
        if (total === 0) {
          record.badge.setAttribute('data-zero', '');
        } else {
          record.badge.removeAttribute('data-zero');
        }
      }
    };

    const onInput = event => {
      const family = inputFamilies.get(event.target);
      if (family) {
        updateFamily(family);
      }
    };

    const onKeyDown = event => {
      if (
        event.target instanceof HTMLInputElement &&
        event.target.type === 'number' &&
        ['w', 'W', 's', 'S'].includes(event.key)
      ) {
        scheduleSync();
      }
    };

    const positionBadges = () => {
      if (!grid || !overlay?.isConnected) {
        return;
      }
      const gridRect = grid.getBoundingClientRect();
      const offsetX = gridRect.left + grid.clientLeft;
      const offsetY = gridRect.top + grid.clientTop;
      const positions = [];

      for (const family of families) {
        for (const record of family.badges.values()) {
          if (!record.badge.isConnected) {
            continue;
          }
          const rect = record.tile.getBoundingClientRect();
          positions.push({
            badge: record.badge,
            left: rect.right - offsetX - 3,
            top: rect.bottom - offsetY - 3
          });
        }
      }

      for (const position of positions) {
        position.badge.style.left = `${position.left}px`;
        position.badge.style.top = `${position.top}px`;
      }
    };

    const schedulePosition = () => {
      if (positionScheduled) {
        return;
      }
      positionScheduled = true;
      requestFrame(() => {
        positionScheduled = false;
        positionBadges();
      });
    };

    const reset = () => {
      if (grid) {
        grid.removeEventListener('input', onInput);
        grid.removeEventListener('change', onInput);
        grid.removeEventListener('keydown', onKeyDown);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (overlay) {
        overlay.remove();
      }
      overlay = null;
      grid = null;
      activeCategory = null;
      families = [];
      inputFamilies = new Map();
      trackedItems = [];
    };

    const createFamily = (category, familyName) => ({
      category,
      family: familyName,
      tiers: new Map(),
      badges: new Map()
    });

    const build = (nextGrid, items, categoryKey) => {
      reset();
      grid = nextGrid;
      activeCategory = categoryKey;
      trackedItems = items;

      if (getComputedStyle(grid).position === 'static') {
        grid.style.position = 'relative';
      }

      overlay = document.createElement('div');
      overlay.setAttribute('data-seelie-craftables', '');
      overlay.setAttribute('aria-hidden', 'true');

      const familyMap = new Map();
      for (const item of items) {
        const info = parseCraftableItem(item, categoryKey);
        if (!info) {
          continue;
        }
        const key = `${info.category.key}:${info.family}`;
        let family = familyMap.get(key);
        if (!family) {
          family = createFamily(info.category, info.family);
          familyMap.set(key, family);
        }
        family.tiers.set(info.tier, info);
      }

      for (const family of familyMap.values()) {
        for (let targetTier = 1; targetTier < family.category.tiers; targetTier += 1) {
          if (!family.tiers.has(targetTier) || !hasLowerTiers(family, targetTier)) {
            continue;
          }
          const target = family.tiers.get(targetTier);
          const badge = document.createElement('div');
          badge.setAttribute('data-seelie-craftable', '');
          badge.setAttribute('data-seelie-craft-category', family.category.key);
          badge.setAttribute('data-seelie-craft-family', family.family);
          badge.setAttribute('data-seelie-craft-tier', String(targetTier));
          const textNode = document.createTextNode('0');
          badge.append(textNode);
          overlay.append(badge);
          family.badges.set(targetTier, {
            badge,
            textNode,
            total: null,
            tile: target.tile
          });
        }

        for (const entry of family.tiers.values()) {
          inputFamilies.set(entry.input, family);
        }
        if (family.badges.size) {
          families.push(family);
        }
      }

      grid.append(overlay);
      grid.addEventListener('input', onInput);
      grid.addEventListener('change', onInput);
      grid.addEventListener('keydown', onKeyDown);
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(schedulePosition);
        resizeObserver.observe(grid);
      }
      for (const family of families) {
        updateFamily(family);
      }
      positionBadges();
      logDebug(`Craftable materials: ${families.length} family/families.`);
    };

    const sync = () => {
      const active = findActiveCraftableTab();
      if (!isInventoryPage() || !active) {
        reset();
        return;
      }

      const nextGrid = findCraftableGrid();
      if (!nextGrid) {
        reset();
        return;
      }

      const items = getItems(nextGrid);
      const isCurrent = active.category === activeCategory &&
        nextGrid === grid &&
        overlay?.isConnected &&
        items.length === trackedItems.length &&
        items.every((item, index) => item === trackedItems[index]) &&
        families.every(family =>
          [...family.badges.values()].every(record => record.badge.isConnected) &&
          [...family.tiers.values()].every(entry => entry.input.isConnected)
        );

      if (isCurrent) {
        for (const family of families) {
          updateFamily(family);
        }
        return;
      }

      build(nextGrid, items, active.category);
    };

    const scheduleSync = () => {
      if (syncScheduled) {
        return;
      }
      syncScheduled = true;
      requestFrame(() => {
        syncScheduled = false;
        sync();
      });
    };

    new MutationObserver(scheduleSync).observe(document.body, {
      childList: true,
      subtree: true
    });
    document.addEventListener('click', scheduleSync, true);
    window.addEventListener('popstate', scheduleSync);
    window.addEventListener('resize', schedulePosition, { passive: true });
    sync();
  };

  waitPageLoaded().then(() => {
    logDebug('Page loaded, attaching focusin event listener\u2026');
    initWeeklyTotals();
    initCraftableMaterials();
    document.body.addEventListener('focusin', event => {
      if (event.target.tagName === 'INPUT') {
        doInputFocus(event.target);
      }
    });
  });
})();
