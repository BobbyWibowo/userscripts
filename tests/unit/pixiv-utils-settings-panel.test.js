import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PREBUILT_KEY,
  cleanupPixivUtils,
  flush,
  installDialogPolyfill,
  loadFixture,
  loadPixivUtils
} from '../helpers/pixiv-utils-harness.js';

// jsdom's requestAnimationFrame may be absent or never fire under vitest; the
// settings panel enhancements rely on it for scroll restoration, so install a
// deterministic timer-based implementation.
const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
globalThis.requestAnimationFrame = callback => setTimeout(() => callback(Date.now()), 16);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
const restoreDialog = installDialogPolyfill();

afterAll(() => {
  if (originalRequestAnimationFrame) globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  else delete globalThis.requestAnimationFrame;
  if (originalCancelAnimationFrame) globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  else delete globalThis.cancelAnimationFrame;
  restoreDialog();
});

const openSettings = async pixiv => {
  const commands = pixiv.menuCommands.filter(entry => /Settings|設定|设置/.test(entry.label));
  expect(commands).toHaveLength(1);
  commands[0].onClick();
  await flush(4);
  const dialog = document.querySelector('dialog.gc-p');
  expect(dialog).not.toBeNull();
  return dialog;
};

const panelParts = () => {
  const dlg = document.querySelector('dialog.gc-p');
  const form = dlg.querySelector(':scope > form');
  const tabs = form.querySelector(':scope > .gc-tb');
  const body = form.querySelector(':scope > .gc-b');
  return {
    dlg,
    form,
    tabs,
    body,
    buttons: () => [...tabs.querySelectorAll(':scope > .us-settings-tab')]
  };
};

const activeTabIndex = parts => parts.buttons()
  .findIndex(button => button.getAttribute('aria-selected') === 'true');

const closeSettings = async () => {
  const parts = panelParts();
  const buttons = [...parts.dlg.querySelectorAll(':scope > form > .gc-f > button')];
  buttons.at(-2)?.click();
  await flush(2);
  expect(document.querySelector('dialog.gc-p')).toBeNull();
};

const closeSettingsByX = async () => {
  panelParts().dlg.querySelector(':scope > form > .gc-hd > button.gc-ib')?.click();
  await flush(2);
  expect(document.querySelector('dialog.gc-p')).toBeNull();
};

const dismissAlert = async () => {
  const alert = document.querySelector('dialog.pixiv-utils-alert');
  alert?.querySelector('.pixiv-utils-alert-ok')?.click();
  await flush(2);
};

const saveSettings = async () => {
  const parts = panelParts();
  parts.dlg.querySelector(':scope > form > .gc-f > .gc-bp')?.click();
  await flush(4);
  await dismissAlert();
};

const fieldFor = key => document.querySelector(`[data-key="${key}"]`);

const setFieldValue = async (key, value, selector = 'input, select, textarea') => {
  const field = fieldFor(key)?.querySelector(selector);
  expect(field).not.toBeNull();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await flush(1);
};

describe('settings panel integration', () => {
  beforeEach(() => {
    loadFixture();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    cleanupPixivUtils();
  });

  it('opens with the expected tabs and closes through Cancel', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    const parts = panelParts();

    expect(parts.buttons().map(button => button.textContent)).toEqual([
      'General', 'Bookmarks', 'Filtering', 'Users', 'Highlights',
      'Tooltips', 'UTags', 'Advanced', 'Backup'
    ]);
    expect(activeTabIndex(parts)).toBe(0);
    expect(parts.body.scrollTop).toBe(0);
    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('explains that blocked artwork removal follows the React layout', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons().find(button => button.textContent === 'Filtering').click();
    await flush(2);

    const field = fieldFor('PIXIV_REMOVE_BLOCKED');
    expect(field.querySelector('label').textContent).toBe('Remove blocked artwork');
    const description = field.querySelector('.us-settings-description').textContent;
    expect(description).toContain('React layout');
    expect(description).toContain('served on mobile');
    expect(description).toContain('Vue layout');
    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('restores each tab scroll position after keyboard tab switching', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    const parts = panelParts();
    const first = parts.buttons()[0];

    parts.body.scrollTop = 120;
    parts.body.dispatchEvent(new Event('scroll'));
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(activeTabIndex(parts)).toBe(1);
    expect(parts.body.scrollTop).toBe(0);

    parts.body.scrollTop = 240;
    parts.body.dispatchEvent(new Event('scroll'));
    parts.buttons()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(activeTabIndex(parts)).toBe(0);
    expect(parts.body.scrollTop).toBe(120);

    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('saves selector lines as arrays and invalidates selector cache entries', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    await setFieldValue('SELECTORS_TAG_BUTTON', 'div.custom-a\ndiv.custom-b');
    await saveSettings();

    expect(pixiv.storage.values.get('SELECTORS_TAG_BUTTON'))
      .toEqual(['div.custom-a', 'div.custom-b']);
    const cached = pixiv.storage.values.get(PREBUILT_KEY);
    expect(cached).toBeTruthy();
    expect(cached.selectors).not.toHaveProperty('SELECTORS_TAG_BUTTON');
    expect(cached.selectors.SELECTORS_IMAGE).toBeTruthy();
    expect(cached.selectors._SELECTORS_IMAGE_GATE).toEqual(expect.any(Object));
    expect(cached.selectors._SECTIONS_TOGGLE_BOOKMARKED_GATE).toEqual(expect.any(Object));
    expect(pixiv.console.error).toEqual([]);
  });

  it('leaves selector cache entries intact for non-selector changes', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    const before = JSON.parse(JSON.stringify(pixiv.storage.values.get(PREBUILT_KEY)));
    await openSettings(pixiv);
    await setFieldValue('SETTINGS_LANGUAGE', 'ja');
    await saveSettings();

    expect(pixiv.storage.values.get(PREBUILT_KEY)).toEqual(before);
  });

  it('invalidates only the changed image selector and its gate group', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    const before = pixiv.storage.values.get(PREBUILT_KEY);
    const artistGate = before.selectors._SELECTORS_IMAGE_GATE.artist;
    const sectionGate = before.selectors._SECTIONS_TOGGLE_BOOKMARKED_GATE;
    await openSettings(pixiv);
    await setFieldValue('SELECTORS_IMAGE', 'div.custom-image');
    await saveSettings();

    const cached = pixiv.storage.values.get(PREBUILT_KEY);
    expect(cached).not.toBeNull();
    expect(cached.selectors).not.toHaveProperty('SELECTORS_IMAGE');
    expect(cached.selectors._SELECTORS_IMAGE_GATE.image).toBeUndefined();
    expect(cached.selectors._SELECTORS_IMAGE_GATE.artist).toEqual(artistGate);
    expect(cached.selectors._SECTIONS_TOGGLE_BOOKMARKED_GATE).toEqual(sectionGate);
    expect(cached.selectors.SELECTORS_TAG_BUTTON).toBeTruthy();
  });

  it('renders the Users tab fields in definition order', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons().find(button => button.textContent === 'Users').click();
    await flush(2);

    const pane = parts.tabs.parentElement.querySelector('.us-settings-pane:not([hidden])');
    const order = [...pane.querySelectorAll('[data-key]')].map(field => field.dataset.key);
    expect(order.indexOf('ADD_IMAGE_ARTIST')).toBeLessThan(order.indexOf('LINK_COMMENT_USERNAMES'));
    expect(order.indexOf('LINK_COMMENT_USERNAMES')).toBeLessThan(order.indexOf('PIXIV_BLOCKED_USERS'));

    const artist = fieldFor('ADD_IMAGE_ARTIST');
    expect(artist.querySelector('label').textContent).toBe('Add artist tag to image cards');
    expect(artist.querySelector('.us-settings-description').textContent)
      .toContain('no visible native artist link');
    expect(artist.querySelector('.us-settings-description').textContent)
      .not.toContain('desktop and mobile');
    const comments = fieldFor('LINK_COMMENT_USERNAMES');
    expect(comments.querySelector('label').textContent).toBe('Clickable usernames in comments');
    expect(comments.querySelector('.us-settings-description').textContent)
      .toContain('React layout on mobile');
    expect(comments.querySelector('.us-settings-description').textContent)
      .not.toContain('desktop and mobile');
    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('keeps dismissed edits and only persists them when saved', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    pixiv.storage.values.set('WAIT_FOR_POLL', 5);
    await openSettings(pixiv);
    let parts = panelParts();
    parts.buttons().at(-2).click();
    await flush(2);
    await setFieldValue('WAIT_FOR_POLL', '2500');
    await closeSettingsByX();

    await openSettings(pixiv);
    parts = panelParts();
    expect(fieldFor('WAIT_FOR_POLL').querySelector('input').value).toBe('2500');
    expect(pixiv.storage.values.get('WAIT_FOR_POLL')).toBe(5);
    await saveSettings();
    expect(pixiv.storage.values.get('WAIT_FOR_POLL')).toBe(2500);
    await closeSettings();
  });

  it('restores the saved locale when Cancel discards a language preview', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    await openSettings(pixiv);
    await setFieldValue('SETTINGS_LANGUAGE', 'ja');
    expect(pixiv.menuCommands.find(command => command.label.includes('⚙️'))?.label)
      .toContain('設定');

    const parts = panelParts();
    [...parts.dlg.querySelectorAll('.gc-f button')]
      .find(button => button.textContent === 'キャンセル')
      .click();
    await flush(2);
    const confirm = document.querySelector('dialog.pixiv-utils-alert');
    expect(confirm.textContent).toContain('未保存の変更を破棄しますか？');
    confirm.querySelector('.pixiv-utils-alert-ok').click();
    await flush(2);

    expect(document.querySelector('dialog.gc-p')).toBeNull();
    expect(pixiv.menuCommands.find(command => command.label.includes('⚙️'))?.label)
      .toContain('Settings');
    expect(pixiv.storage.values.get('SETTINGS_LANGUAGE')).toBe('en');

    await openSettings(pixiv);
    expect(panelParts().buttons()[0].textContent).toBe('General');
    expect(fieldFor('SETTINGS_LANGUAGE').querySelector('select').value)
      .toBe('en');
    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('removes toggle semantics from empty colored groups', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_HIGHLIGHTED_TAGS: [{ name: 'Empty', tags: [] }]
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[4].click();
    await flush(2);

    const row = document.querySelector('#PIXIV_HIGHLIGHTED_TAGS .gc-li');
    let body = row.querySelector('.gc-li-b');
    if (!body || body.hidden) {
      row.querySelector('.gc-li-t').click();
      await flush(2);
      body = row.querySelector('.gc-li-b');
    }
    const label = body.querySelector('.gc-g:has(> .gc-list[id$="_tags"]) > label');
    expect(label.classList.contains('pixiv-utils-group-toggle')).toBe(false);
    expect(label.hasAttribute('role')).toBe(false);
    expect(label.tabIndex).toBe(-1);

    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('reorders lists from drag handles with arrow keys', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_TAGS: ['first', 'second']
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const handles = list.querySelectorAll('.pixiv-utils-drag-handle');
    expect(handles).toHaveLength(2);
    handles[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await flush(2);
    expect([...list.querySelectorAll('.gc-li-t')].map(node => node.textContent))
      .toEqual(['second', 'first']);

    await closeSettingsByX();
    expect(pixiv.console.error).toEqual([]);
  });

  it('rebinds list position controls after reopening a cached panel', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_TAGS: ['first', 'second', 'third']
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const remove = vi.spyOn(document, 'removeEventListener');
    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const firstPosition = list.querySelector('.pixiv-utils-list-position');
    firstPosition.value = '3';
    firstPosition.dispatchEvent(new Event('change', { bubbles: true }));
    await flush(2);
    expect([...list.querySelectorAll('.gc-li-t')].map(node => node.textContent))
      .toEqual(['second', 'third', 'first']);

    await closeSettingsByX();
    expect(remove.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true);
    remove.mockRestore();

    await openSettings(pixiv);
    const reopened = document.getElementById('PIXIV_BLOCKED_TAGS');
    const position = reopened.querySelector('.pixiv-utils-list-position');
    position.value = '2';
    position.dispatchEvent(new Event('change', { bubbles: true }));
    await flush(2);
    expect([...reopened.querySelectorAll('.gc-li-t')].map(node => node.textContent))
      .toEqual(['third', 'second', 'first']);

    await closeSettingsByX();
    expect(pixiv.console.error).toEqual([]);
  });

  it('associates list subfield labels with their controls', async () => {
    const pixiv = await loadPixivUtils({
      settings: { SETTINGS_LANGUAGE: 'en', PIXIV_BLOCKED_TAGS: ['alpha'] }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const row = list.querySelector('.gc-li');
    let body = row.querySelector('.gc-li-b');
    if (!body || body.hidden) {
      row.querySelector('.gc-li-t').click();
      await flush(2);
      body = row.querySelector('.gc-li-b');
    }
    const field = body.querySelector('.gc-g');
    const label = field.querySelector('label');
    const control = field.querySelector('input, select, textarea');
    expect(label.htmlFor).toBe(control.id);
    await closeSettings();
    expect(pixiv.console.error).toEqual([]);
  });

  it('toggles nested list items without collapsing their parent', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_HIGHLIGHTED_TAGS: [{ tags: ['alpha', 'bravo'], color: '#32cd32' }]
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons().find(button => button.textContent === 'Highlights').click();
    await flush(2);

    const parent = document.querySelector('#PIXIV_HIGHLIGHTED_TAGS .gc-li');
    const parentBody = () => parent.querySelector(':scope > .gc-li-b');
    parent.querySelector('.gc-li-t').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(2);
    expect(parentBody().hidden).toBe(false);

    const nestedRow = parent.querySelector('.gc-list[id$="_tags"] .gc-li');
    const nestedBody = () => nestedRow.querySelector(':scope > .gc-li-b');
    const nestedTitle = nestedRow.querySelector('.gc-li-t');
    nestedTitle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(2);
    expect(nestedBody().hidden).toBe(false);
    expect(parentBody().hidden).toBe(false);

    nestedRow.querySelector('.pixiv-utils-list-move[data-list-move="down"]')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(nestedBody().hidden).toBe(false);
    expect(parentBody().hidden).toBe(false);

    nestedTitle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(nestedBody().hidden).toBe(true);
    expect(parentBody().hidden).toBe(false);
    expect(pixiv.console.error).toEqual([]);
  });

  it('stores the block-even-when-highlighted flag from a separate rule row', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_TAGS: ['alpha', ['^ai[- ]', 'i']]
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const row = list.querySelector('.gc-li');
    const headerIndicator = row.querySelector('.gc-li-h .pixiv-utils-list-indicator');
    expect(headerIndicator).not.toBeNull();
    expect(headerIndicator.hidden).toBe(true);
    row.querySelector('.gc-li-t').click();
    await flush(2);
    const body = row.querySelector('.gc-li-b');
    const checkbox = body.querySelector('input[id$="_blockHighlighted"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox.checked).toBe(false);
    expect(checkbox.closest('label').textContent).toContain('Block even when highlighted');
    expect(checkbox.closest('.gc-r')).not.toBe(body.querySelector('.gc-r'));
    expect(checkbox.closest('.gc-r').previousElementSibling?.querySelector('input[id$="_value"]'))
      .not.toBeNull();

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    await flush(1);
    expect(headerIndicator.hidden).toBe(false);
    expect(headerIndicator.getAttribute('aria-label')).toBe('Block even when highlighted');
    expect(headerIndicator.title).toBe('Block even when highlighted');
    await saveSettings();

    expect(pixiv.storage.get('PIXIV_BLOCKED_TAGS')).toEqual([
      { value: 'alpha', regex: false, flags: '', blockHighlighted: true },
      ['^ai[- ]', 'i']
    ]);
    expect(pixiv.console.error).toEqual([]);
  });

  it('toggles a list item from its full header while ignoring header controls', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_TAGS: ['alpha', 'bravo']
      }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const row = list.querySelector('.gc-li');
    const head = row.querySelector('.gc-li-h');
    const body = () => row.querySelector('.gc-li-b');

    head.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(body().hidden).toBe(false);

    head.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(body().hidden).toBe(true);

    for (const selector of [
      '.pixiv-utils-list-position',
      '.pixiv-utils-drag-handle',
      '.pixiv-utils-list-move[data-list-move="down"]'
    ]) {
      const control = head.querySelector(selector);
      expect(control).not.toBeNull();
      control.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush(1);
      expect(body().hidden).toBe(true);
    }

    head.querySelector('.pixiv-utils-list-title')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(body().hidden).toBe(false);
    body().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(body().hidden).toBe(false);

    head.querySelector('.gc-bd').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush(1);
    expect(row.isConnected).toBe(false);
    expect(pixiv.console.error).toEqual([]);
  });

  it('selects the position index text on focus and clamps moved indexes', async () => {
    const tags = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];
    const pixiv = await loadPixivUtils({
      settings: { SETTINGS_LANGUAGE: 'en', PIXIV_BLOCKED_TAGS: tags }
    });
    await openSettings(pixiv);
    const parts = panelParts();
    parts.buttons()[2].click();
    await flush(2);

    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const itemsContainer = list.querySelector('.gc-list-items');
    const items = [...itemsContainer.children];
    expect(items).toHaveLength(tags.length);
    const bodyTop = 100;
    const bodyBottom = 200;
    const listTop = 150;
    const itemHeight = 40;
    parts.body.getBoundingClientRect = () => ({
      top: bodyTop, bottom: bodyBottom, height: 100, left: 0, right: 300, width: 300
    });
    for (const [index, item] of items.entries()) {
      item.getBoundingClientRect = () => {
        const top = listTop + index * itemHeight - parts.body.scrollTop;
        return { top, bottom: top + itemHeight, height: itemHeight, left: 0, right: 300, width: 300 };
      };
    }

    const input = items[0].querySelector('.pixiv-utils-list-position');
    expect(input).not.toBeNull();
    const select = vi.spyOn(input, 'select').mockImplementation(() => {});
    input.dispatchEvent(new FocusEvent('focus'));
    expect(select).toHaveBeenCalledOnce();
    select.mockRestore();

    input.value = '999';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(input.value).toBe('8');
    input.value = '-3';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(input.value).toBe('1');
    await closeSettings();
  });
});
