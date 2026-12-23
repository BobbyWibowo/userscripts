import { expect, test } from '@playwright/test';

const FIXTURE_PATH = '/tests/fixtures/pixiv-grid.html';
const SCRIPT_PATH = 'src/pixiv-utils.user.js';
const SETTINGS_PANEL_PATH = 'src/lib/settings-panel.js';

/**
 * Stand-ins for the granted GM APIs and the `@require`d sentinel-js, installed
 * before any page script runs so the userscript boots like it does under a real
 * userscript manager.
 */
const installStubs = settings => {
  window.__pixivSettings = { ...settings };

  window.GM_info = { script: { version: '1.9.7' } };
  window.GM_getValue = (key, fallback) =>
    (Object.prototype.hasOwnProperty.call(window.__pixivSettings, key) ? window.__pixivSettings[key] : fallback);
  window.GM_setValue = (key, value) => {
    window.__pixivSettings[key] = value;
  };
  window.GM_listValues = () => Object.keys(window.__pixivSettings);
  window.GM_addStyle = css => {
    const style = document.createElement('style');
    style.textContent = css;

    // At document-start the parser has not created <head> (or even <html>) yet,
    // so the stylesheet is attached as soon as a root element exists.
    const attach = () => (document.head || document.documentElement).append(style);

    if (document.head || document.documentElement) attach();
    else document.addEventListener('DOMContentLoaded', attach, { once: true });

    return style;
  };
  window.GM_registerMenuCommand = (label, callback) => {
    window.__gmMenuCommands.push({ label, callback });
    return window.__gmMenuCommands.length;
  };
  window.__gmMenuCommands = [];

  window.sentinel = {
    on: (selector, callback) => {
      const query = Array.isArray(selector) ? selector.join(', ') : selector;
      const scan = node => {
        if (!node || node.nodeType !== 1) return;
        if (node.matches(query)) callback(node);
        for (const match of node.querySelectorAll(query)) callback(match);
      };
      const start = () => {
        scan(document.documentElement);
        new MutationObserver(records => {
          for (const record of records) {
            for (const added of record.addedNodes) scan(added);
          }
        }).observe(document.documentElement, { childList: true, subtree: true });
      };

      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
      else start();
    }
  };
};

const readPseudoIcon = locator => locator.evaluate(element => {
  const style = getComputedStyle(element, '::before');
  return {
    content: style.content,
    mask: style.maskImage || style.webkitMaskImage,
    width: style.width,
    height: style.height
  };
});

const expectPseudoIcon = async locator => {
  const icon = await readPseudoIcon(locator);
  expect(icon.content).toBe('""');
  expect(icon.mask).toContain('data:image/svg+xml');
  expect(icon.width).toBe('14px');
  expect(icon.height).toBe('14px');
};

const openFixture = async (page, settings = {}, fixturePath = FIXTURE_PATH, afterInit = null) => {
  await page.addInitScript(installStubs, settings);
  await page.addInitScript({ path: SETTINGS_PANEL_PATH });
  await page.addInitScript({ path: SCRIPT_PATH });
  if (afterInit) await page.addInitScript(afterInit);
  await page.goto(fixturePath);
};

/**
 * Open the settings dialog through the recorded GM menu command — the same
 * entry point a userscript manager invokes.
 */
const openSettings = async page => {
  await page.evaluate(() => {
    const command = window.__gmMenuCommands?.find(entry => entry.label.includes('⚙️'));
    if (!command) throw new Error('Settings menu command not registered');
    // The callback resolves only once the dialog closes, so it must not be
    // awaited here; the callback handles its own errors internally.
    command.callback();
  });
  await expect(page.locator('.gc-p')).toBeVisible();
};

/**
 * Answer the panel's bookmark API calls locally (per repo rules: intercept
 * instead of calling live services) so the panel reaches its loaded state.
 */
const routeBookmarkApi = async (page, tags) => {
  await page.route('**/illusts/bookmark/tags*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ body: { tags: { public: tags } } })
  }));
  await page.route('**/bookmarkData*', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ body: { isBookmarkable: true, bookmarkData: null } })
  }));
};

const clickEditBookmark = async page => {
  await page.locator('#card-marker .controls .pixiv_utils_edit_bookmark').click();
  await expect(page.locator('.pixiv-utils-edit-bookmark-panel')).toBeVisible();
};

/**
 * Boot the fixture with routed API responses and open the fancy Edit Bookmark
 * panel in its loaded state (tag data applied, save button enabled).
 */
const openEditBookmarkPanel = async (page, tags = [{ tag: 'foo', cnt: 2 }]) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await routeBookmarkApi(page, tags);
  await clickEditBookmark(page);
  await expect(page.locator('.pixiv-utils-edit-bookmark-apply')).toBeEnabled();
};

test('boots with GM stubs, injects its styles, and converts artwork dates', async ({ page }) => {
  await openFixture(page);

  // The fixture ships its own <style> block, so merely counting stylesheets
  // proves nothing: assert on a rule the userscript injects via GM_addStyle.
  const injectedStyle = () => page.evaluate(() => Array.from(document.querySelectorAll('style'))
    .some(style => style.textContent.includes('.pixiv_utils_edit_bookmark')));

  await expect.poll(injectedStyle).toBe(true);

  const converted = page.locator('#card-marker [data-pixiv_utils_duplicate_date]');

  await expect(converted).toHaveCount(1);
  await expect(converted).toContainText('2024');
  await expect(converted).not.toContainText('年');
  // The conversion adds an annotated copy and keeps the original byline.
  await expect(page.locator('#card-marker .times:not([data-pixiv_utils_duplicate_date])')).toHaveCount(1);
  await expect(page.locator('#card-marker .times[data-pixiv_utils_duplicate_date]')).toHaveCount(1);
});

test('converts mobile React updated-on tooltip text', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div class="style_wrap__fixture style_reupload-info__fixture">
        <div class="style_tooltip__fixture">
          <div id="mobile-updated-text" class="tooltip-text">Image updated on 2024-01-02T15:04:05Z</div>
        </div>
      </div>`;
    document.body.append(host);

    const text = host.querySelector('#mobile-updated-text');
    for (let i = 0; i < 100 &&
      !text.nextElementSibling?.dataset.pixiv_utils_duplicate_date; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 80));
    const duplicate = text.nextElementSibling;
    return {
      duplicate: duplicate?.dataset.pixiv_utils_duplicate_date || null,
      prefix: duplicate?.dataset.pixiv_utils_date_prefix || null,
      timestamp: duplicate?.dataset.pixiv_utils_date_timestamp || null,
      originalDisplay: getComputedStyle(text).display,
      duplicateText: duplicate?.textContent || null
    };
  });

  expect(result.duplicate).toBe('true');
  expect(result.prefix).toBe('Image updated on ');
  expect(result.timestamp).toBe(String(Date.parse('2024-01-02T15:04:05Z')));
  expect(result.originalDisplay).toBe('none');
  expect(result.duplicateText).toContain('Image updated on ');
  expect(result.duplicateText).not.toContain('2024-01-02T15:04:05Z');
});

test('shows a toast when production selectors are rebuilt', async ({ page }) => {
  await openFixture(page, {
    _PREBUILT: { version: '0.0.0', selectors: {} }
  }, FIXTURE_PATH, () => {
    window.__pixivToastTexts = [];
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('.pixiv-utils-toast')) {
        if (!window.__pixivToastTexts.includes(toast.textContent)) {
          window.__pixivToastTexts.push(toast.textContent);
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });

  await expect.poll(() => page.evaluate(() => window.__pixivToastTexts))
    .toContain('CSS selectors were rebuilt and cached.');
});

test('hides tag buttons whose tag is blocked', async ({ page }) => {
  await openFixture(page, { PIXIV_BLOCKED_TAGS: ['幻想'] });

  await expect(page.locator('#tag-blocked')).toBeHidden();
  await expect(page.locator('#tag-allowed')).toBeVisible();
});

test('adds an edit-bookmark button to every artwork', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });

  await expect(page.locator('#card-marker .controls .pixiv_utils_edit_bookmark')).toHaveCount(1);
  await expect(page.locator('#card-plain .controls .pixiv_utils_edit_bookmark')).toHaveCount(1);
});

test('filters the grid by bookmark state, including browser-detected bookmarks', async ({ page }) => {
  await openFixture(page);

  const toggle = page.locator('.pixiv_utils_toggle_bookmarked');

  await expect(toggle).toBeVisible();

  // Mode 1 hides bookmarked works. #card-color carries no bookmark marker: only
  // a real browser can resolve its bookmark button's computed color.
  await toggle.click();

  await expect(page.locator('#card-marker')).toBeHidden();
  await expect(page.locator('#card-color')).toBeHidden();
  await expect(page.locator('#card-plain')).toBeVisible();

  // Mode 2 hides the remaining, not-bookmarked works.
  await toggle.click();

  await expect(page.locator('#card-plain')).toBeHidden();
  await expect(page.locator('#card-marker')).toBeVisible();
  await expect(page.locator('#card-color')).toBeVisible();
});

test('supports novel cards in the expanded view artist bottom bar', async ({ page }) => {
  await openFixture(page, { PIXIV_HIGHLIGHTED_TAGS: ['test-tag'] });

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <main>
        <section>
          <nav style="display: block; width: 600px; height: 120px">
            <div>
              <div class="novel-carousel-card" style="position: absolute; width: 300px; height: 100px">
                <div><div>
                  <a data-ga4-label="thumbnail_link" href="/novel/show.php?id=29738177">
                    <img src="https://example.com/probe.png" alt="">
                  </a>
                  <div class="controls">
                    <button type="button"><svg></svg></button>
                  </div>
                </div></div>
              </div>
            </div>
          </nav>
        </section>
      </main>`;
    document.body.append(host);

    const card = host.querySelector('.novel-carousel-card');
    card.__reactFiber$novel = {
      memoizedProps: {
        thumbnail: {
          id: '29738177',
          title: 'Novel title',
          tags: [{ name: 'test-tag' }],
          userId: '16679661',
          userName: 'saya',
          aiType: 1,
          readingTime: 2152,
          wordCount: 8620,
          textCount: 14352,
          createDate: '2026-11-27T00:58:19+09:00'
        }
      },
      child: null,
      return: null
    };

    await new Promise(resolve => setTimeout(resolve, 800));
    const edit = card.querySelector('.pixiv_utils_edit_bookmark');
    const thumbnail = card.querySelector('a[data-ga4-label="thumbnail_link"]');
    return {
      processed: card.dataset.pixiv_utils_processed,
      href: edit?.href || null,
      novelAttr: Boolean(card.querySelector('[data-pixiv_utils_edit_bookmark_novel]')),
      title: card.getAttribute('title'),
      position: getComputedStyle(card).position,
      highlighted: card.dataset.pixiv_utils_highlight,
      highlightRadius: getComputedStyle(thumbnail, '::after').borderRadius
    };
  });

  expect(result.processed).toBe('29738177:n:c');
  expect(result.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29738177');
  expect(result.novelAttr).toBe(true);
  expect(result.title).toContain('Novel title');
  expect(result.title).toContain('test-tag');
  expect(result.position).toBe('absolute');
  expect(result.highlighted).toBe('true');
  expect(result.highlightRadius).toBe('8px');
});

test('places the novel expanded-view edit bookmark left of the native bookmark', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <main>
        <section id="novel-expanded-section">
          <div id="novel-work-content" data-ga4-label="work_content"></div>
          <div><div><div>
            <div style="transform: translateY(0%)"><div><div><div>
              <section id="novel-expanded-controls"
                style="display: flex; flex-direction: row-reverse; width: 240px">
                <div id="native-more" style="width: 32px; height: 32px"></div>
                <div id="native-share" style="width: 32px; height: 32px"></div>
                <div id="native-bookmark-wrap" style="width: 32px; height: 32px">
                  <button type="button" class="gtm-main-bookmark" style="width: 32px; height: 32px"></button>
                </div>
                <div id="native-like" style="width: 42px; height: 32px"></div>
              </section>
            </div></div></div></div>
          </div></div></div>
        </section>
      </main>`;
    document.body.append(host);

    const workContent = host.querySelector('#novel-work-content');
    workContent.__reactFiber$novel = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          workData: {
            id: '29738177',
            type: 'novel',
            title: 'Novel expanded view',
            userId: '16679661',
            userName: 'saya',
            aiType: 1,
            createDate: '2026-11-26T15:58:19+00:00',
            readingTime: 2152,
            wordCount: 8620,
            textCount: 14352
          },
          tags: [{ name: 'novel-tag' }]
        },
        return: null
      }
    };

    for (let i = 0; i < 100 && !host.querySelector('.pixiv_utils_edit_bookmark'); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 100));

    const controls = host.querySelector('#novel-expanded-controls');
    const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    const bookmarkWrap = host.querySelector('#native-bookmark-wrap');
    const like = host.querySelector('#native-like');
    const editRect = edit?.getBoundingClientRect();
    const bookmarkRect = bookmarkWrap.getBoundingClientRect();
    return {
      href: edit?.querySelector('.pixiv_utils_edit_bookmark')?.href || null,
      novelAttr: edit?.hasAttribute('data-pixiv_utils_edit_bookmark_novel') ?? false,
      domOrder: edit?.previousElementSibling === bookmarkWrap && edit?.nextElementSibling === like,
      editRight: editRect?.right ?? null,
      bookmarkLeft: bookmarkRect.left,
      editCenterY: editRect ? editRect.top + editRect.height / 2 : null,
      bookmarkCenterY: bookmarkRect.top + bookmarkRect.height / 2,
      workTitle: workContent.getAttribute('title')
    };
  });

  expect(result.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29738177');
  expect(result.novelAttr).toBe(true);
  expect(result.domOrder).toBe(true);
  expect(result.editRight).toBeLessThanOrEqual(result.bookmarkLeft);
  expect(Math.abs(result.editCenterY - result.bookmarkCenterY)).toBeLessThan(2);
  expect(result.workTitle).toContain('Novel expanded view');
  expect(result.workTitle).toContain('novel-tag');
});

test('adds edit bookmarks to React mobile novel cards', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <div id="mobile-novel-card" class="style_works-item-novel__fixture"
        style="position: relative; width: 350px; height: 150px">
        <a href="/novel/show.php?id=29738177"><img src="https://example.com/probe.png" alt=""></a>
        <div id="mobile-card-bookmark" class="style_bookmark__fixture"
          style="display: flex; position: absolute; right: 0; bottom: 0; width: 64px; height: 32px">
          <div id="mobile-card-native" class="style_works-bookmark-button__fixture"
            style="width: 32px; height: 32px"></div>
        </div>
      </div>`;
    document.body.append(host);

    const card = host.querySelector('#mobile-novel-card');
    card.__reactFiber$novel = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          item: {
            id: '29738177',
            work_type: 'novel',
            title: 'Mobile novel card',
            user_id: '16679661',
            user_name: 'saya',
            ai_type: 1,
            reading_time: 2152,
            word_count: 8620,
            character_count: 14352,
            upload_timestamp: 1792332780,
            tags: [{ name: 'novel-tag' }]
          }
        },
        return: null
      }
    };

    for (let i = 0; i < 100 && !card.querySelector('.pixiv_utils_edit_bookmark'); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 80));

    const controls = host.querySelector('#mobile-card-bookmark');
    const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    const editLink = edit?.querySelector('.pixiv_utils_edit_bookmark');
    const native = host.querySelector('#mobile-card-native');
    const editRect = editLink?.getBoundingClientRect();
    const nativeRect = native.getBoundingClientRect();
    return {
      processed: card.dataset.pixiv_utils_processed,
      href: editLink?.href || null,
      novelAttr: edit?.hasAttribute('data-pixiv_utils_edit_bookmark_novel') ?? false,
      beforeNative: edit?.nextElementSibling === native,
      editRight: editRect?.right ?? null,
      nativeLeft: nativeRect.left,
      editCenterY: editRect ? editRect.top + editRect.height / 2 : null,
      nativeCenterY: nativeRect.top + nativeRect.height / 2,
      editMarginTop: editLink ? getComputedStyle(editLink).marginTop : null
    };
  });

  expect(result.processed).toBe('29738177:n:c');
  expect(result.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29738177');
  expect(result.novelAttr).toBe(true);
  expect(result.beforeNative).toBe(true);
  expect(result.editRight).toBeLessThanOrEqual(result.nativeLeft);
  expect(Math.abs(result.editCenterY - result.nativeCenterY)).toBeLessThan(3);
  expect(result.editMarginTop).toBe('7px');
});

test('adds illust edit bookmarks to React mobile ugoira cards with numeric type 2', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <div id="mobile-ugoira-card" class="style_works-item-illust__fixture"
        style="position: relative; width: 111px; height: 111px">
        <a href="/en/artworks/153324988">
          <div class="style_thumbnail__fixture"><img class="style_thumb__fixture" alt=""></div>
        </a>
        <div id="mobile-card-bookmark" class="style_bookmark__fixture"
          style="display: flex; position: absolute; right: 0; bottom: 0; width: 64px; height: 32px">
          <div id="mobile-card-native" class="style_works-bookmark-button__fixture"
            style="width: 32px; height: 32px"></div>
        </div>
      </div>`;
    document.body.append(host);

    const card = host.querySelector('#mobile-ugoira-card');
    card.__reactFiber$novel = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          item: {
            id: '153324988',
            type: '2',
            work_type: 'illust',
            title: 'Ugoira mobile card',
            user_id: '16679661',
            user_name: 'saya',
            ai_type: 1,
            upload_timestamp: 1797436620,
            ugoira_meta: { src: '', mime_type: 'image/webp', frames: [] },
            tags: [{ name: 'original' }]
          }
        },
        return: null
      }
    };

    for (let i = 0; i < 100 && !card.querySelector('.pixiv_utils_edit_bookmark'); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 80));

    const controls = host.querySelector('#mobile-card-bookmark');
    const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    const editLink = edit?.querySelector('.pixiv_utils_edit_bookmark');
    const native = host.querySelector('#mobile-card-native');
    const editRect = editLink?.getBoundingClientRect();
    const nativeRect = native.getBoundingClientRect();
    return {
      processed: card.dataset.pixiv_utils_processed,
      href: editLink?.href || null,
      novelAttr: edit?.hasAttribute('data-pixiv_utils_edit_bookmark_novel') ?? false,
      beforeNative: edit?.nextElementSibling === native,
      editRight: editRect?.right ?? null,
      nativeLeft: nativeRect.left,
      editCenterY: editRect ? editRect.top + editRect.height / 2 : null,
      nativeCenterY: nativeRect.top + nativeRect.height / 2,
      editMarginTop: editLink ? getComputedStyle(editLink).marginTop : null
    };
  });

  expect(result.processed).toBe('153324988:i:c');
  expect(result.href).toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988');
  expect(result.novelAttr).toBe(false);
  expect(result.beforeNative).toBe(true);
  expect(result.editRight).toBeLessThanOrEqual(result.nativeLeft);
  expect(Math.abs(result.editCenterY - result.nativeCenterY)).toBeLessThan(3);
  expect(result.editMarginTop).toBe('7px');
});

test('adds edit bookmarks to both native bookmark controls in a mobile novel expanded view', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <div id="mobile-novel-view" class="style_novel-details-view__fixture">
        <div class="style_swipe-detector__cover"></div>
        <div id="mobile-top-controls" class="style_work-interactions__top" style="display: flex">
          <div class="style_work-interactions-panel-item__like" style="width: 44px; height: 22px"></div>
          <div id="top-native" class="style_works-bookmark-button__top" style="width: 32px; height: 32px"></div>
          <div class="style_work-interactions-panel-item__share" style="width: 32px; height: 32px"></div>
        </div>
        <div class="style_swipe-detector__body">
          <div id="mobile-bottom-controls" class="style_work-interactions__bottom" style="display: flex">
            <div class="style_work-interactions-panel-item__like" style="width: 44px; height: 22px"></div>
            <div id="bottom-native" class="style_works-bookmark-button__bottom" style="width: 32px; height: 32px"></div>
            <div class="style_work-interactions-panel-item__share" style="width: 32px; height: 32px"></div>
          </div>
        </div>
      </div>`;
    document.body.append(host);

    const root = host.querySelector('#mobile-novel-view');
    root.__reactFiber$novel = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          novelDetails: {
            id: '29416405',
            work_type: 'novel',
            title: 'Mobile novel view',
            user_id: '16679661',
            user_name: 'saya',
            ai_type: 1,
            reading_time: 1881,
            word_count: 7254,
            character_count: 12545,
            upload_timestamp: 1792332780,
            tags: [{ name: 'novel-tag' }]
          }
        },
        return: null
      }
    };

    for (let i = 0; i < 100 &&
      host.querySelectorAll('.pixiv_utils_edit_bookmark_container').length < 2; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 80));

    const inspect = (controlsId, nativeId) => {
      const controls = host.querySelector(controlsId);
      const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
      const native = host.querySelector(nativeId);
      const editRect = edit?.getBoundingClientRect();
      const nativeRect = native.getBoundingClientRect();
      return {
        count: controls.querySelectorAll('.pixiv_utils_edit_bookmark_container').length,
        href: edit?.querySelector('.pixiv_utils_edit_bookmark')?.href || null,
        novelAttr: edit?.hasAttribute('data-pixiv_utils_edit_bookmark_novel') ?? false,
        beforeNative: edit?.nextElementSibling === native,
        editRight: editRect?.right ?? null,
        nativeLeft: nativeRect.left,
        editCenterY: editRect ? editRect.top + editRect.height / 2 : null,
        nativeCenterY: nativeRect.top + nativeRect.height / 2
      };
    };
    return {
      top: inspect('#mobile-top-controls', '#top-native'),
      bottom: inspect('#mobile-bottom-controls', '#bottom-native')
    };
  });

  for (const control of [result.top, result.bottom]) {
    expect(control.count).toBe(1);
    expect(control.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29416405');
    expect(control.novelAttr).toBe(true);
    expect(control.beforeNative).toBe(true);
    expect(control.editRight).toBeLessThanOrEqual(control.nativeLeft);
    expect(Math.abs(control.editCenterY - control.nativeCenterY)).toBeLessThan(2);
  }
});

test('keeps artist bottom carousel cards positioned when blocked', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    // The expanded view's artist bottom bar is a carousel whose cards rely on
    // absolute positioning and their static positions. A blocked card must not
    // fall back to relative positioning, which would push later cards down.
    const host = document.createElement('div');
    host.innerHTML = `
      <main>
        <section>
          <figure></figure>
          <div></div>
          <div>
            <nav style="display: block; width: 600px; height: 120px">
              <div>
                <div class="carousel-card" style="position: absolute; width: 100px; height: 100px" data-pixiv_utils_blocked="true">
                  <a data-ga4-label="thumbnail_link" href="/artworks/1"><img alt=""></a>
                </div>
                <div class="carousel-card" style="position: absolute; width: 100px; height: 100px" data-pixiv_utils_highlight="true">
                  <a data-ga4-label="thumbnail_link" href="/artworks/2"><img alt=""></a>
                </div>
              </div>
            </nav>
          </div>
        </section>
      </main>`;
    document.body.append(host);
    const blocked = host.querySelector('.carousel-card[data-pixiv_utils_blocked]');
    const highlighted = host.querySelector('.carousel-card[data-pixiv_utils_highlight] a');
    const computed = getComputedStyle(blocked);
    return {
      position: computed.position,
      overflow: computed.overflow,
      highlightRadius: getComputedStyle(highlighted, '::after').borderRadius
    };
  });

  expect(result.position).toBe('absolute');
  expect(result.overflow).toBe('visible');
  expect(result.highlightRadius).toBe('4px');
});

test('re-adds edit bookmark buttons to reused artist bar cards', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(async () => {
    const source = document.querySelector('#card-plain');
    const clone = source.cloneNode(true);
    const processed = source.dataset.pixiv_utils_processed;
    clone.querySelector('.pixiv_utils_edit_bookmark')?.remove();
    clone.dataset.pixiv_utils_processed = processed;
    delete clone.id;

    const host = document.createElement('div');
    host.style.cssText = 'position: fixed; top: 0; left: 0; z-index: 1;';
    host.innerHTML = `
      <main>
        <section>
          <figure></figure>
          <div></div>
          <div>
            <nav style="display: block">
              <div></div>
            </nav>
          </div>
        </section>
      </main>`;
    host.querySelector('nav > div').append(clone);
    document.body.append(host);

    await new Promise(resolve => setTimeout(resolve, 800));
    const initialButton = Boolean(clone.querySelector('.pixiv_utils_edit_bookmark'));

    // Simulate a route-complete rescan while the artist bar is off-screen.
    host.style.top = '100vh';
    clone.querySelector('.pixiv_utils_edit_bookmark')?.remove();
    window.dispatchEvent(new CustomEvent('detectnavigatecomplete', {
      detail: { currentUrl: new URL(location.href), newUrl: new URL(location.href) }
    }));
    await new Promise(resolve => setTimeout(resolve, 800));

    return {
      processed,
      initialButton,
      button: Boolean(clone.querySelector('.pixiv_utils_edit_bookmark')),
      processedAfter: clone.dataset.pixiv_utils_processed
    };
  });

  expect(result.processed).toBeTruthy();
  expect(result.initialButton).toBe(true);
  expect(result.button).toBe(true);
});

test('keeps mobile blocked cards sized by preserving the thumbnail link', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    const card = document.createElement('div');
    card.className = 'works-item-illust works-item grid no-padding';
    card.dataset.pixiv_utils_blocked = 'true';
    card.innerHTML = `
      <div>
        <a class="thumbnail-link" href="/artworks/1">
          <div class="square-thumbnail-container">
            <img class="square-stretcher" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=">
            <div class="thumbnail">
              <img class="thumb" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=">
            </div>
          </div>
        </a>
      </div>`;
    document.body.append(card);
    const link = card.querySelector('.thumbnail-link');
    const computed = getComputedStyle(link);
    return {
      display: computed.display,
      cardHeight: card.getBoundingClientRect().height,
      linkHeight: link.getBoundingClientRect().height
    };
  });

  expect(result.display).not.toBe('none');
  expect(result.cardHeight).toBeGreaterThan(0);
  expect(result.linkHeight).toBeGreaterThan(0);
});

test('limits collection feature blocked styling to the square preview', async ({ page }) => {
  await openFixture(page);
  await page.addStyleTag({
    content: `
      #collection-block { width: 288px; }
      #collection-block > .aspect-square { width: 288px; height: 288px; }
      .collection-row { height: 40px; }
    `
  });

  const result = await page.evaluate(() => {
    const root = document.createElement('div');
    const card = document.createElement('div');
    card.id = 'collection-block';
    card.className = 'flex flex-col gap-y-4';
    card.dataset.ga4Label = 'thumbnail';
    card.innerHTML = `
      <div class="aspect-square overflow-hidden relative">
        <a data-ga4-label="collection_link" href="/collections/1"></a>
      </div>
      <div class="collection-row">
        <a data-ga4-label="title_link" href="/collections/1">Collection title</a>
      </div>
      <div class="collection-row">Collection by someone</div>`;
    root.append(card);
    document.body.append(root);
    card.dataset.pixiv_utils_blocked = 'true';

    const preview = card.firstElementChild;
    return {
      cardBackground: getComputedStyle(card).backgroundColor,
      cardAfter: getComputedStyle(card, '::after').content,
      previewBackground: getComputedStyle(preview).backgroundColor,
      previewAfter: getComputedStyle(preview, '::after').content,
      rowDisplays: [...card.querySelectorAll('.collection-row')].map(el => getComputedStyle(el).display),
      cardHeight: card.getBoundingClientRect().height,
      previewHeight: preview.getBoundingClientRect().height
    };
  });

  expect(result.cardBackground).toBe('rgba(0, 0, 0, 0)');
  expect(result.cardAfter).toBe('none');
  expect(result.previewBackground).toBe('rgb(0, 0, 0)');
  expect(result.previewAfter).not.toBe('none');
  expect(result.rowDisplays).toEqual(['none', 'none']);
  expect(result.previewHeight).toBeLessThanOrEqual(result.cardHeight);
});

test('keeps discovery thumbnail links visible after blocking', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    const section = document.createElement('section');
    section.dataset.pixiv_utils_toggle_bookmarked_section = 'test';
    const card = document.createElement('li');
    card.dataset.pixiv_utils_blocked = 'true';
    card.style.visibility = 'hidden';
    card.innerHTML = `
      <div class="sc-a5d757d0-4">
        <div type="illust">
          <div class="relative z-0">
            <a class="gtm-illust-recommend-thumbnail-link" href="/artworks/1">
              <div class="sc-def1bc41-0"><figure></figure></div>
            </a>
            <div class="sc-a5d757d0-2">
              <a class="gtm-illust-recommend-title" href="/artworks/1">Title</a>
            </div>
          </div>
        </div>
      </div>`;
    section.append(card);
    document.body.append(section);
    const thumbnail = card.querySelector('.gtm-illust-recommend-thumbnail-link');
    const title = card.querySelector('.gtm-illust-recommend-title');
    return {
      cardVisibility: getComputedStyle(card).visibility,
      thumbnailDisplay: getComputedStyle(thumbnail).display,
      titleDisplay: getComputedStyle(title).display
    };
  });

  expect(result.cardVisibility).toBe('visible');
  expect(result.thumbnailDisplay).not.toBe('none');
  expect(result.titleDisplay).toBe('none');
});

test('processes at most the first 60 toggle-section cards without a test hook', async ({ page }) => {
  await openFixture(page, {}, '/tests/fixtures/pixiv-batch.html');
  await page.waitForFunction(() => document.querySelector('style') !== null);

  await page.evaluate(() => {
    const section = document.createElement('section');
    section.dataset.pixiv_utils_toggle_bookmarked_section = 'batch';
    section.dataset.pixiv_utils_toggle_bookmarked_mode = '0';
    section.style.marginTop = '100vh';

    const list = document.createElement('ul');
    list.style.listStyle = 'none';
    for (let index = 0; index < 65; index += 1) {
      const card = document.createElement('div');
      card.dataset.ga4Label = 'thumbnail';
      card.dataset.testCard = String(index);
      card.innerHTML = `<a href="/en/artworks/${60000 + index}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>`;
      list.append(card);
    }
    section.append(list);
    document.body.append(section);
  });

  await expect.poll(() => page.evaluate(() => (
    document.querySelectorAll('[data-test-card][data-pixiv_utils_processed]').length
  )), { timeout: 15000 }).toBe(60);

  const result = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-test-card]')];
    return {
      processed: cards.map(card => Boolean(card.dataset.pixiv_utils_processed)),
      outside: document.querySelectorAll('[data-pixiv_utils_processed]').length - cards.filter(card => card.dataset.pixiv_utils_processed).length
    };
  });

  expect(result.processed.slice(0, 60).every(Boolean)).toBe(true);
  expect(result.processed.slice(60).some(Boolean)).toBe(false);
  expect(result.outside).toBe(0);
});

test('uses small image styling for React mobile standard grids', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    const root = document.getElementById('__next');
    const grid = document.createElement('div');
    grid.className = 'm-0 p-0 gap-0 grid grid-cols-3 grid-flow-dense';
    const card = document.createElement('div');
    card.className = 'flex p-0 relative';
    card.dataset.ga4Label = 'thumbnail';
    card.dataset.pixiv_utils_blocked = 'true';
    card.dataset.pixiv_utils_highlight = '';
    card.innerHTML = '<a data-ga4-label="thumbnail_link" href="/en/artworks/1"><img src="https://example.com/probe.png"></a>';
    grid.append(card);
    root.append(grid);
    document.body.append(root);

    const anchor = card.querySelector('a[data-ga4-label="thumbnail_link"]');
    const cardAfter = getComputedStyle(card, '::after');
    const anchorAfter = getComputedStyle(anchor, '::after');
    return {
      cardMask: cardAfter.maskSize || cardAfter.webkitMaskSize,
      anchorBoxShadow: anchorAfter.boxShadow,
      anchorRadius: anchorAfter.borderRadius
    };
  });

  expect(result.cardMask).toBe('40px 40px');
  expect(result.anchorBoxShadow).toContain('2px');
  expect(result.anchorRadius).toBe('0px');
});

test('does not highlight mobile React page-count badges as artwork thumbnails', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div id="highlighted-card" data-pixiv_utils_highlight="true">
        <div id="highlighted-thumb" class="style_thumbnail__fixture">
          <img class="style_thumb__fixture" src="https://i.pximg.net/thumb.jpg" alt="">
          <div class="style_status-container__fixture">
            <div id="highlighted-counter" class="style_page-count__fixture badge-page-count">
              <img src="https://s.pximg.net/page-icon.svg" alt="">
              <span>4</span>
            </div>
          </div>
        </div>
      </div>`;
    document.body.append(host);

    const thumbAfter = getComputedStyle(
      host.querySelector('#highlighted-thumb'), '::after'
    );
    const counterAfter = getComputedStyle(
      host.querySelector('#highlighted-counter'), '::after'
    );
    return {
      thumbContent: thumbAfter.content,
      thumbShadow: thumbAfter.boxShadow,
      counterContent: counterAfter.content,
      counterShadow: counterAfter.boxShadow
    };
  });

  expect(result.thumbContent).toBe('""');
  expect(result.thumbShadow).not.toBe('none');
  expect(result.counterContent).toBe('none');
  expect(result.counterShadow).toBe('none');
});

test('keeps grouped highlight corners flat with rounded outer edges', async ({ page }) => {
  await openFixture(page);

  const result = await page.evaluate(() => {
    const image = 'https://example.com/probe.png';
    const cards = () => [1, 2, 3].map(id => `
      <div data-pixiv_utils_highlight>
        <a href="/en/artworks/${id}"><img src="${image}"></a>
      </div>`).join('');
    const radius = card => {
      const style = getComputedStyle(card.querySelector('a'), '::after');
      return {
        base: style.borderRadius,
        topLeft: style.borderTopLeftRadius,
        topRight: style.borderTopRightRadius,
        bottomLeft: style.borderBottomLeftRadius,
        bottomRight: style.borderBottomRightRadius
      };
    };

    const popup = document.createElement('div');
    popup.setAttribute('open', '');
    popup.innerHTML = `<a href="/users/1">user</a><div>${cards()}</div>`;
    document.body.append(popup);

    const following = document.createElement('div');
    following.innerHTML = `<div style="transform: translateY(0)"><ul><li class="inline-block"><div><div>${cards()}</div></div></li></ul></div>`;
    document.body.append(following);

    const popupCards = popup.querySelectorAll('[data-pixiv_utils_highlight]');
    const followingCards = following.querySelectorAll('[data-pixiv_utils_highlight]');
    return {
      popupFirst: radius(popupCards[0]),
      popupThird: radius(popupCards[2]),
      followingFirst: radius(followingCards[0]),
      followingThird: radius(followingCards[2])
    };
  });

  expect(result.popupFirst.topLeft).toBe('0px');
  expect(result.popupFirst.topRight).toBe('0px');
  expect(result.popupFirst.bottomLeft).toBe('8px');
  expect(result.popupFirst.bottomRight).toBe('0px');
  expect(result.popupThird.bottomRight).toBe('8px');
  expect(result.popupThird.bottomLeft).toBe('0px');
  expect(result.followingFirst.topLeft).toBe('8px');
  expect(result.followingFirst.topRight).toBe('0px');
  expect(result.followingFirst.bottomLeft).toBe('0px');
  expect(result.followingThird.topRight).toBe('8px');
  expect(result.followingThird.topLeft).toBe('0px');
});

test('matches and styles request creator thumbnails individually', async ({ page }) => {
  await openFixture(page, {
    ENABLE_FLOATING_TOOLTIPS: false,
    PIXIV_HIGHLIGHTED_TAGS: ['test-tag'],
    PIXIV_BLOCKED_TAGS: ['test-tag']
  });

  await page.evaluate(() => {
    const image = 'https://example.com/probe.png';
    const fiberKey = '__reactFiber$request';
    const username = 'Test artist';

    const makeThumbnail = id => ({
      id: String(id),
      title: `Request work ${id}`,
      type: 'illust',
      tags: ['test-tag'],
      aiType: 1,
      userId: '100',
      userName: username,
      createDate: '2026-01-01T00:00:00+09:00'
    });

    const makeSection = (id, mobile, workClass) => {
      const section = document.createElement('div');
      section.id = id;
      section.className = 'pb-4';
      section.innerHTML = `
        <div class="sc-6b27d003-2">
          <ul>
            <div class="sc-782bf437-4">
              <div class="sc-b745372b-0">
                <div class="sc-b25ca01b-0"><a href="/en/users/100">${username}</a></div>
                <div class="sc-4f0aae32-0"></div>
              </div>
            </div>
          </ul>
        </div>`;
      const row = section.querySelector('.sc-4f0aae32-0');

      for (let index = 1; index <= 3; index += 1) {
        const artworkId = `${id === 'gtm-commission-portal-follow-view' ? 1 : 2}${index}`;
        const group = document.createElement('div');
        group.className = 'sc-4f0aae32-1';

        const wrapper = document.createElement('div');
        wrapper.className = mobile ? 'sc-1be6ac1c-0' : 'sc-a5d757d0-1';
        if (!mobile) wrapper.setAttribute('type', 'illust');
        wrapper.innerHTML = mobile
          ? `<div class="sc-1be6ac1c-1"><a href="/en/artworks/${artworkId}" class="${workClass}"><img src="${image}"></a></div>`
          : `<div class="relative z-0"><a href="/en/artworks/${artworkId}" class="${workClass}"><img src="${image}"></a></div>`;
        wrapper[fiberKey] = {
          memoizedProps: { thumbnail: makeThumbnail(artworkId) },
          child: null,
          return: null
        };

        if (mobile) {
          group.append(wrapper);
        } else {
          const holder = document.createElement('div');
          holder.className = 'sc-a5d757d0-4';
          holder.append(wrapper);
          group.append(holder);
        }
        row.append(group);
      }

      document.body.prepend(section);
    };

    makeSection('gtm-commission-portal-follow-view', false, 'gtm-commission-portal-follow-work');
    makeSection('gtm-commission-portal-new-view', true, 'gtm-commission-portal-new-work');
  });

  await expect.poll(() => page.evaluate(() => (
    [...document.querySelectorAll('#gtm-commission-portal-follow-view [data-pixiv_utils_processed], #gtm-commission-portal-new-view [data-pixiv_utils_processed]')]
      .filter(element => element.matches('div[type="illust"], .sc-1be6ac1c-0'))
      .length
  ))).toBe(6);

  const result = await page.evaluate(() => {
    const wrapperSelectors = 'div[type="illust"], .sc-1be6ac1c-0';
    const radius = element => {
      const style = getComputedStyle(element);
      return {
        topLeft: style.borderTopLeftRadius,
        topRight: style.borderTopRightRadius,
        bottomLeft: style.borderBottomLeftRadius,
        bottomRight: style.borderBottomRightRadius
      };
    };
    const highlightRadius = wrapper => {
      const target = wrapper.querySelector('a');
      const style = getComputedStyle(target, '::after');
      return {
        topLeft: style.borderTopLeftRadius,
        topRight: style.borderTopRightRadius,
        bottomLeft: style.borderBottomLeftRadius,
        bottomRight: style.borderBottomRightRadius
      };
    };

    const inspect = id => {
      const section = document.getElementById(id);
      const root = section.querySelector('ul > div');
      const wrappers = [...section.querySelectorAll(wrapperSelectors)];
      return {
        rootProcessed: root.dataset.pixiv_utils_processed || '',
        rootHighlighted: root.dataset.pixiv_utils_highlight || '',
        rootBlocked: root.dataset.pixiv_utils_blocked || '',
        count: wrappers.length,
        processed: wrappers.filter(wrapper => wrapper.dataset.pixiv_utils_processed).length,
        highlighted: wrappers.filter(wrapper => wrapper.dataset.pixiv_utils_highlight).length,
        blocked: wrappers.filter(wrapper => wrapper.dataset.pixiv_utils_blocked).length,
        titles: wrappers.map(wrapper => wrapper.getAttribute('title')),
        firstBlockedRadius: radius(wrappers[0]),
        middleBlockedRadius: radius(wrappers[1]),
        thirdBlockedRadius: radius(wrappers[2]),
        firstHighlightRadius: highlightRadius(wrappers[0]),
        middleHighlightRadius: highlightRadius(wrappers[1]),
        thirdHighlightRadius: highlightRadius(wrappers[2])
      };
    };

    return {
      desktop: inspect('gtm-commission-portal-follow-view'),
      mobile: inspect('gtm-commission-portal-new-view')
    };
  });

  for (const view of [result.desktop, result.mobile]) {
    expect(view.rootProcessed).toBe('');
    expect(view.rootHighlighted).toBe('');
    expect(view.rootBlocked).toBe('');
    expect(view.count).toBe(3);
    expect(view.processed).toBe(3);
    expect(view.highlighted).toBe(3);
    expect(view.blocked).toBe(3);
    expect(view.titles.every(Boolean)).toBe(true);

    expect(view.firstBlockedRadius.topLeft).toBe('0px');
    expect(view.firstBlockedRadius.topRight).toBe('0px');
    expect(view.firstBlockedRadius.bottomLeft).toBe('0px');
    expect(view.firstBlockedRadius.bottomRight).toBe('0px');
    expect(view.middleBlockedRadius.bottomLeft).toBe('0px');
    expect(view.middleBlockedRadius.bottomRight).toBe('0px');
    expect(view.thirdBlockedRadius.bottomLeft).toBe('0px');
    expect(view.thirdBlockedRadius.bottomRight).toBe('0px');

    expect(view.firstHighlightRadius.topLeft).toBe('0px');
    expect(view.firstHighlightRadius.topRight).toBe('0px');
    expect(view.firstHighlightRadius.bottomLeft).toBe('8px');
    expect(view.firstHighlightRadius.bottomRight).toBe('0px');
    expect(view.middleHighlightRadius.bottomLeft).toBe('0px');
    expect(view.middleHighlightRadius.bottomRight).toBe('0px');
    expect(view.thirdHighlightRadius.bottomLeft).toBe('0px');
    expect(view.thirdHighlightRadius.bottomRight).toBe('8px');
  }
});

test('renders the edit bookmark panel controls at their designed box sizes', async ({ page }) => {
  await openEditBookmarkPanel(page);

  // The segmented group is border-box: the 1px frame sits inside the 40px.
  const group = page.locator('.pixiv-utils-edit-bookmark-segment-group');
  expect(await group.evaluate(el => getComputedStyle(el).minHeight)).toBe('40px');
  expect((await group.boundingBox()).height).toBeCloseTo(40, 0);

  // Both segments share the row equally and fill the bordered content box.
  const segments = page.locator('.pixiv-utils-edit-bookmark-segment');
  const first = await segments.nth(0).boundingBox();
  const second = await segments.nth(1).boundingBox();
  expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
  expect(first.height).toBeCloseTo(38, 0);

  // Rows and buttons share the same 40px box on desktop.
  expect((await page.locator('.pixiv-utils-edit-bookmark-tag').first().boundingBox()).height).toBeCloseTo(40, 0);
  expect((await page.locator('.pixiv-utils-edit-bookmark-apply').boundingBox()).height).toBeCloseTo(40, 0);

  // The selected segment follows the cascade (:has(input:checked)), not UA styles.
  const publicSegment = page.locator('.pixiv-utils-edit-bookmark-segment').nth(0);
  const privateSegment = page.locator('.pixiv-utils-edit-bookmark-segment').nth(1);
  const accent = 'rgb(0, 150, 250)';
  expect(await publicSegment.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(accent);

  const unselectableText = [
    page.locator('.pixiv-utils-edit-bookmark-privacy'),
    publicSegment,
    page.locator('.pixiv-utils-edit-bookmark-tag').first(),
    page.locator('.pixiv-utils-edit-bookmark-create-link'),
    page.locator('.pixiv-utils-edit-bookmark-apply'),
    page.locator('.pixiv-utils-reload-button')
  ];
  for (const locator of unselectableText) {
    expect(await locator.evaluate(el => getComputedStyle(el).userSelect)).toBe('none');
  }

  await privateSegment.click();
  expect(await privateSegment.locator('input').isChecked()).toBe(true);
  // Backgrounds transition for 120ms: poll for the settled values instead of
  // sampling the interpolated midpoint.
  await expect.poll(() => privateSegment.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(accent);
  await expect.poll(() => publicSegment.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(accent);

  // Tag checkboxes are custom-styled instead of native.
  const checkbox = page.locator('.pixiv-utils-edit-bookmark-tag input[type="checkbox"]').first();
  expect(await checkbox.evaluate(el => getComputedStyle(el).appearance)).toBe('none');
  expect((await checkbox.boundingBox()).width).toBeCloseTo(18, 0);
});

test('raises control heights to 44px in a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditBookmarkPanel(page);

  expect((await page.locator('.pixiv-utils-edit-bookmark-tag').first().boundingBox()).height).toBeCloseTo(44, 0);
  expect((await page.locator('.pixiv-utils-edit-bookmark-segment-group').boundingBox()).height).toBeCloseTo(44, 0);
  expect((await page.locator('.pixiv-utils-edit-bookmark-apply').boundingBox()).height).toBeCloseTo(44, 0);
});

test('gives the status row top padding only while a message shows', async ({ page }) => {
  await openEditBookmarkPanel(page, [{ tag: 'foo', cnt: 2 }]);

  const paddingTop = () => page.locator('.pixiv-utils-edit-bookmark-status')
    .evaluate(el => getComputedStyle(el).paddingTop);

  // Loaded with tags: the message is cleared, so the row keeps no gap.
  expect(await paddingTop()).toBe('0px');

  // Reloading with an empty tag list surfaces the "no tags" message.
  await routeBookmarkApi(page, []);
  await page.reload();
  await clickEditBookmark(page);
  await expect(page.locator('.pixiv-utils-edit-bookmark-apply')).toBeEnabled();
  await expect(page.locator('.pixiv-utils-edit-bookmark-status-message')).not.toHaveText('');
  expect(await paddingTop()).toBe('8px');
});

test('mutes tag texts while their checkboxes are disabled', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await routeBookmarkApi(page, [{ tag: 'foo', cnt: 2 }]);

  // Hold the bookmark-state request so the panel renders its rows (all
  // disabled) while the item's data is still pending.
  let releaseData;
  const dataPending = new Promise(resolve => { releaseData = resolve; });
  await page.route('**/bookmarkData*', async route => {
    await dataPending;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ body: { isBookmarkable: true, bookmarkData: null } })
    });
  });

  await clickEditBookmark(page);

  const checkbox = page.locator('.pixiv-utils-edit-bookmark-tag input[type="checkbox"]').first();
  const tagText = page.locator('.pixiv-utils-edit-bookmark-tag > span:not(.pixiv-utils-edit-bookmark-tag-count)').first();
  const count = page.locator('.pixiv-utils-edit-bookmark-tag-count').first();

  // While the state is pending every row is disabled and the text shares
  // the muted color of the always-muted count pill.
  await expect(checkbox).toBeDisabled();
  expect(await tagText.evaluate(el => getComputedStyle(el).color))
    .toBe(await count.evaluate(el => getComputedStyle(el).color));
  expect(await count.evaluate(el => getComputedStyle(el).opacity)).toBe('0.6');

  releaseData();

  // Once the state resolves the rows re-render enabled and the text returns.
  await expect(page.locator('.pixiv-utils-edit-bookmark-apply')).toBeEnabled();
  await expect(checkbox).toBeEnabled();
  expect(await tagText.evaluate(el => getComputedStyle(el).color))
    .not.toBe(await count.evaluate(el => getComputedStyle(el).color));
  expect(await count.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
});

test('follows the light/dark color scheme for panel surfaces', async ({ page }) => {
  await openEditBookmarkPanel(page);

  const background = () => page.locator('.pixiv-utils-edit-bookmark-segment-group')
    .evaluate(el => getComputedStyle(el).backgroundColor);

  await page.emulateMedia({ colorScheme: 'light' });
  const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await background();

  expect(dark).not.toBe(light);
});

test('renders settings controls at the shared box heights', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);

  // Nav pills and footer buttons share the 36px desktop box.
  expect((await page.locator('.gc-tb > button').first().boundingBox()).height).toBeCloseTo(36, 0);
  expect((await page.locator('.gc-f button').first().boundingBox()).height).toBeCloseTo(36, 0);

  // Button labels should not join a surrounding text selection.
  for (const locator of [
    page.locator('.gc-tb > button').first(),
    page.locator('.gc-f button').first()
  ]) {
    expect(await locator.evaluate(el => getComputedStyle(el).userSelect)).toBe('none');
  }

  // The General tab carries the language select and the mode checkboxes.
  await page.locator('.gc-tb > button', { hasText: 'General' }).click();
  const select = page.locator('.gc-p select:visible').first();
  await expect(select).toBeVisible();
  expect((await select.boundingBox()).height).toBeCloseTo(36, 0);
  // A custom chevron replaces the native select arrow.
  expect(await select.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('data:image/svg+xml');

  const checkbox = page.locator('.gc-p input[type="checkbox"]:visible').first();
  await expect(checkbox).toBeVisible();
  expect(await checkbox.evaluate(el => getComputedStyle(el).appearance)).toBe('none');
  expect((await checkbox.boundingBox()).width).toBeCloseTo(18, 0);

  // Number fields (WAIT_FOR_POLL) live on the Advanced tab.
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  const number = page.locator('.gc-p input[type="number"]:visible').first();
  await expect(number).toBeVisible();
  expect((await number.boundingBox()).height).toBeCloseTo(36, 0);

  // The Backup tab's buttons share the same button box.
  await page.locator('.gc-tb > button', { hasText: 'Backup' }).click();
  const backupButton = page.locator('.pixiv-utils-backup-buttons button:visible').first();
  await expect(backupButton).toBeVisible();
  expect((await backupButton.boundingBox()).height).toBeCloseTo(36, 0);
});

test('raises settings controls to 44px in a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);

  expect((await page.locator('.gc-tb > button').first().boundingBox()).height).toBeCloseTo(44, 0);
  expect((await page.locator('.gc-f button').first().boundingBox()).height).toBeCloseTo(44, 0);
  const close = await page.locator('.gc-hd > button.gc-ib').boundingBox();
  expect(close.width).toBeCloseTo(44, 0);
  expect(close.height).toBeCloseTo(44, 0);

  const tabsGap = await page.locator('.gc-tb').evaluate(element => ({
    marginBottom: getComputedStyle(element).marginBottom,
    bodyGap: element.nextElementSibling.getBoundingClientRect().top -
      element.getBoundingClientRect().bottom
  }));
  expect(tabsGap.marginBottom).toBe('0px');
  expect(tabsGap.bodyGap).toBeCloseTo(0, 1);

  await page.locator('.gc-tb > button', { hasText: 'General' }).click();
  const select = page.locator('.gc-p select:visible').first();
  await expect(select).toBeVisible();
  expect((await select.boundingBox()).height).toBeCloseTo(44, 0);
  expect((await page.locator('.us-settings-check:visible').first().boundingBox()).height)
    .toBeCloseTo(30, 0);
});

test('keeps settings touch-sized in the 481-600px band', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 800 });
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);

  expect((await page.locator('.gc-p').boundingBox()).width).toBeCloseTo(500, 0);
  expect((await page.locator('.gc-tb > button').first().boundingBox()).height).toBeCloseTo(44, 0);
  expect((await page.locator('.gc-f button').first().boundingBox()).height).toBeCloseTo(44, 0);

  await page.locator('.gc-tb > button', { hasText: 'General' }).click();
  const select = page.locator('.gc-p select:visible').first();
  await expect(select).toBeVisible();
  expect((await select.boundingBox()).height).toBeCloseTo(44, 0);
});

test('disables settings control motion under prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);

  const durations = await page.locator('.gc-p input[type="checkbox"]').evaluateAll(elements =>
    elements.map(element => getComputedStyle(element).transitionDuration));
  expect(durations.length).toBeGreaterThan(0);
  for (const duration of durations) {
    expect(duration.split(',').every(value => value.trim() === '0s')).toBe(true);
  }
});

test('starts colored highlight groups collapsed', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_HIGHLIGHTED_TAGS: [{ name: 'Test group', tags: ['test-tag', 'other-tag'], color: '#32cd32' }]
  });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Highlights' }).click();

  await page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-li-t').first().click();
  await expect(page.locator('#PIXIV_HIGHLIGHTED_TAGS input[id$="_name"]'))
    .toHaveValue('Test group');
  const toggle = page.locator('.pixiv-utils-group-toggle').first();
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await toggle.evaluate(element =>
    element.parentElement.classList.contains('pixiv-utils-nested-collapsed'))).toBe(true);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await toggle.evaluate(element =>
    element.parentElement.classList.contains('pixiv-utils-nested-collapsed'))).toBe(false);

  const groupLayout = await toggle.evaluate(element => {
    const button = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    const list = element.nextElementSibling;
    const items = list.querySelector('.gc-list-items');
    const add = list.querySelector('.gc-list-add');
    return {
      display: getComputedStyle(element).display,
      align: getComputedStyle(element).alignItems,
      textCenterOffset: Math.abs(
        (text.top + text.height / 2) - (button.top + button.height / 2)
      ),
      topGap: list.getBoundingClientRect().top - button.bottom,
      bottomGap: add.getBoundingClientRect().top - items.getBoundingClientRect().bottom
    };
  });
  expect(groupLayout.display).toBe('flex');
  expect(groupLayout.align).toBe('center');
  expect(groupLayout.textCenterOffset).toBeLessThan(1);
  expect(Math.abs(groupLayout.topGap - groupLayout.bottomGap)).toBeLessThan(1);

  const nestedList = page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-list[id$="_tags"]').first();
  const nestedHandles = nestedList.locator('.pixiv-utils-drag-handle');
  await expect(nestedHandles).toHaveCount(2);
  expect(await nestedHandles.first().getAttribute('draggable')).toBe('true');
  await expectPseudoIcon(nestedHandles.first());
  await expect(nestedList.locator('.pixiv-utils-list-position')).toHaveCount(2);
  await expect(nestedList.locator('.pixiv-utils-list-position').nth(1)).toHaveValue('2');

  const nestedItems = nestedList.locator(':scope > .gc-list-items > .gc-li');
  const firstNested = nestedItems.first();
  await firstNested.locator('.gc-li-t').click();
  await expect(firstNested.locator('.gc-li-b')).toBeVisible();
  await expect(page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-li-b').first()).toBeVisible();
  await firstNested.locator('.gc-li-t').click();
  await expect(firstNested.locator('.gc-li-b')).toBeHidden();
  await expect(page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-li-b').first()).toBeVisible();

  await nestedItems.nth(1).locator('.pixiv-utils-drag-handle').dragTo(
    nestedItems.nth(0),
    { targetPosition: { x: 10, y: 1 } }
  );
  await expect(nestedList.locator('.pixiv-utils-list-title').first()).toHaveText('other-tag');
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_HIGHLIGHTED_TAGS[0].tags))
    .toEqual(['other-tag', 'test-tag']);
});

test('opens a new group item when its type changes to group', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en', PIXIV_HIGHLIGHTED_TAGS: [] });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Highlights' }).click();

  await page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-list-add').click();
  await page.locator('#PIXIV_HIGHLIGHTED_TAGS select[id$="_type"]').selectOption('group');
  const toggle = page.locator('.pixiv-utils-group-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await toggle.evaluate(element =>
    element.parentElement.classList.contains('pixiv-utils-nested-collapsed'))).toBe(false);

  await page.locator('#PIXIV_HIGHLIGHTED_TAGS input[id$="_name"]').fill('My group');
  await page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-li-t').first().click();
  await expect(page.locator('#PIXIV_HIGHLIGHTED_TAGS .pixiv-utils-list-title').first())
    .toHaveText('My group');

  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_HIGHLIGHTED_TAGS[0].name))
    .toBe('My group');
});

test('sets the resolved locale attribute when settings language is auto', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'auto' });
  await openSettings(page);

  const locale = await page.evaluate(() => ({
    dialog: document.querySelector('.gc-p')?.getAttribute('data-pixiv_utils_locale'),
    form: document.querySelector('.gc-p > form')?.getAttribute('data-pixiv_utils_locale')
  }));
  expect(locale.dialog).not.toBe('auto');
  expect(locale.dialog).toMatch(/^(en|ja|zh|zh-HK|zh-TW)$/);
  expect(locale.form).toBe(locale.dialog);
});

test('styles settings fields, tabs, and list controls consistently', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: ['alpha', 'bravo']
  });
  await page.addStyleTag({ content: 'html { font-size: 14px; }' });
  await openSettings(page);

  const frame = await page.locator('.gc-p').evaluate(element => {
    const style = getComputedStyle(element);
    return {
      border: style.borderTopWidth,
      radius: style.borderTopLeftRadius,
      background: style.backgroundColor
    };
  });
  expect(frame.border).toBe('1px');
  expect(frame.radius).not.toBe('0px');
  expect(frame.background).not.toBe('rgba(0, 0, 0, 0)');

  const selectCursor = await page.locator('[data-key="SETTINGS_LANGUAGE"] select')
    .evaluate(element => getComputedStyle(element).cursor);
  const checkboxCursor = await page.locator('[data-key="MODE"] input[type="checkbox"]')
    .evaluate(element => getComputedStyle(element).cursor);
  expect(selectCursor).toBe('pointer');
  expect(checkboxCursor).toBe('pointer');

  const fonts = await page.evaluate(() => [
    'FLOATING_TOOLTIPS_OPTIONS',
    'SELECTORS_TAG_BUTTON',
    'PIXIV_HIGHLIGHTED_COLOR'
  ].map(id => getComputedStyle(document.getElementById(id)).fontFamily));
  for (const font of fonts) expect(font).toContain('monospace');

  const checkboxDividerGap = await page.evaluate(() => {
    for (const divider of document.querySelectorAll('.pixiv-utils-settings-divider')) {
      const previous = divider.previousElementSibling;
      if (!previous?.matches('.us-settings-field') ||
        !previous.querySelector('input[type="checkbox"]')) continue;
      return divider.getBoundingClientRect().top - previous.getBoundingClientRect().bottom;
    }
    return null;
  });
  expect(checkboxDividerGap).not.toBeNull();
  expect(checkboxDividerGap).toBeLessThanOrEqual(8);

  const reloadBox = await page.locator('.pixiv-utils-reload-button').boundingBox();
  const saveBox = await page.locator('.gc-f > .gc-bp').boundingBox();
  expect(reloadBox.x).toBeLessThan(saveBox.x);

  const fontSizes = await page.evaluate(() => {
    const px = selector => getComputedStyle(document.querySelector(selector)).fontSize;
    return {
      title: px('.us-settings-title'),
      tab: px('.us-settings-tab'),
      label: px('.us-settings-label'),
      control: px('#SETTINGS_LANGUAGE'),
      textInput: px('input[type="text"]'),
      numberInput: px('#WAIT_FOR_POLL'),
      description: px('.us-settings-description'),
      listAdd: px('.gc-list-add'),
      monospace: px('#SELECTORS_TAG_BUTTON')
    };
  });
  expect(fontSizes).toEqual({
    title: '16px',
    tab: '14px',
    label: '14px',
    control: '14px',
    textInput: '14px',
    numberInput: '14px',
    description: '13px',
    listAdd: '14px',
    monospace: '13px'
  });

  const inactive = page.locator('.gc-tb > button', { hasText: 'Filtering' });
  const before = await inactive.evaluate(element => getComputedStyle(element).backgroundColor);
  await inactive.hover();
  const after = await inactive.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(after).not.toBe(before);

  await inactive.click();
  const list = page.locator('#PIXIV_BLOCKED_TAGS');
  const listStyle = await list.locator('.gc-list-items').evaluate(element => ({
    display: getComputedStyle(element).display,
    gap: getComputedStyle(element).gap
  }));
  expect(listStyle.display).toBe('flex');
  expect(listStyle.gap).not.toBe('0px');
  expect(await list.locator('.pixiv-utils-list-position').first()
    .evaluate(element => getComputedStyle(element).width)).toBe('60px');

  const arrow = list.locator('.gc-li-h > .gc-ib').first();
  const arrowBefore = await arrow.evaluate(element => getComputedStyle(element).backgroundColor);
  await arrow.hover();
  const arrowAfter = await arrow.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(arrowAfter).not.toBe(arrowBefore);

  const iconLayout = await arrow.evaluate(element => {
    const button = getComputedStyle(element);
    const icon = getComputedStyle(element, '::before');
    return {
      display: button.display,
      alignItems: button.alignItems,
      justifyContent: button.justifyContent,
      iconContent: icon.content,
      iconWidth: icon.width,
      iconHeight: icon.height,
      svgCount: element.querySelectorAll('svg').length
    };
  });
  expect(iconLayout.display).toContain('flex');
  expect(iconLayout.alignItems).toBe('center');
  expect(iconLayout.justifyContent).toBe('center');
  expect(iconLayout.iconContent).toBe('""');
  expect(iconLayout.iconWidth).toBe('14px');
  expect(iconLayout.iconHeight).toBe('14px');
  expect(iconLayout.svgCount).toBe(0);
  expect(await arrow.getAttribute('aria-label')).toBe('Move up');
  await expectPseudoIcon(arrow);

  const toggleIcon = await list.locator('.gc-li-t .pixiv-utils-list-toggle').first()
    .evaluate(element => {
      const style = getComputedStyle(element, '::before');
      return {
        content: style.content,
        borderRightWidth: style.borderRightWidth,
        borderRightStyle: style.borderRightStyle,
        mask: style.maskImage || style.webkitMaskImage
      };
    });
  expect(toggleIcon.content).toBe('""');
  expect(parseFloat(toggleIcon.borderRightWidth)).toBeGreaterThan(0);
  expect(toggleIcon.borderRightStyle).toBe('solid');
  expect(toggleIcon.mask).toBe('none');

  const remove = list.locator('.gc-li-h > .gc-bd').first();
  await expectPseudoIcon(remove);
  expect(await remove.getAttribute('aria-label')).toBe('Delete item');
  const removeBefore = await remove.evaluate(element => getComputedStyle(element).backgroundColor);
  await remove.hover();
  const removeAfter = await remove.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(removeAfter).not.toBe(removeBefore);

  await list.locator('.gc-li-t').first().click();
  const expanded = await list.locator('.gc-li-b .gc-ck').first().evaluate(element => ({
    display: getComputedStyle(element).display,
    fontSize: getComputedStyle(element).fontSize
  }));
  expect(expanded.display).toBe('flex');
  expect(expanded.fontSize).toBe('14px');
  expect(await list.locator('.gc-li-b input.gc-c').first()
    .evaluate(element => getComputedStyle(element).fontSize)).toBe('14px');
  const expandedAlignment = await list.locator('.gc-li-b .gc-r').first().evaluate(row => {
    const value = row.querySelector('input[id$="_value"]');
    const regex = row.querySelector('input[id$="_regex"]');
    const valueRect = value.getBoundingClientRect();
    const regexRect = regex.getBoundingClientRect();
    return Math.abs(
      (valueRect.top + valueRect.height / 2) - (regexRect.top + regexRect.height / 2)
    );
  });
  expect(expandedAlignment).toBeLessThan(3);
  expect(await page.locator('.pixiv-utils-reload-button')
    .evaluate(element => getComputedStyle(element).fontSize)).toBe('11px');
});

test('keeps long list item titles and controls on one header row', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: ['a-very-long-tag-name-'.repeat(12)]
  });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();

  const layout = await page.locator('#PIXIV_BLOCKED_TAGS .gc-li-h').first().evaluate(head => {
    const rect = selector => head.querySelector(selector).getBoundingClientRect();
    const rects = [
      rect('.pixiv-utils-list-position'),
      rect('.gc-li-t'),
      ...[...head.querySelectorAll('.pixiv-utils-list-move')].map(button => button.getBoundingClientRect()),
      rect('.gc-bd')
    ];
    return {
      flexWrap: getComputedStyle(head).flexWrap,
      height: head.getBoundingClientRect().height,
      centerSpread: Math.max(...rects.map(box => box.top + box.height / 2)) -
        Math.min(...rects.map(box => box.top + box.height / 2)),
      order: rects.map(box => box.left)
    };
  });

  expect(layout.flexWrap).toBe('nowrap');
  expect(layout.centerSpread).toBeLessThan(2);
  expect(layout.height).toBeGreaterThan(40);
  expect(layout.order).toEqual([...layout.order].sort((a, b) => a - b));
});

test('updates the title, tabs, and active-tab styling after changing language', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.evaluate(() => {
    window.__settingsTransitionRuns = [];
    document.addEventListener('transitionrun', event => {
      if (event.target instanceof Element && event.target.matches('dialog.gc-p')) {
        window.__settingsTransitionRuns.push(event.propertyName);
      }
    }, true);
  });
  await page.locator('[data-key="SETTINGS_LANGUAGE"] select').selectOption('ja');
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));

  expect(await page.evaluate(() => window.__settingsTransitionRuns)).toEqual([]);
  await expect(page.locator('.us-settings-title')).toContainText('Pixiv Utils');
  await expect(page.locator('.gc-tb > button').first()).toHaveText('一般');
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.gc-tb > button')].map(tab => ({
    selected: tab.getAttribute('aria-selected'),
    background: getComputedStyle(tab).backgroundColor
  })));
  expect(tabs.filter(tab => tab.selected === 'true')).toHaveLength(1);
  const active = tabs.find(tab => tab.selected === 'true');
  const inactive = tabs.find(tab => tab.selected !== 'true');
  expect(active.background).not.toBe(inactive.background);
});

test('keeps a pending language choice across close and reopen', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('[data-key="SETTINGS_LANGUAGE"] select').selectOption('ja');
  await expect(page.locator('.gc-tb > button').first()).toHaveText('一般');
  await page.locator('.gc-hd > button.gc-ib').click();
  await expect(page.locator('.gc-p')).toHaveCount(0);

  await openSettings(page);
  await expect(page.locator('.gc-tb > button').first()).toHaveText('一般');
  await expect(page.locator('[data-key="SETTINGS_LANGUAGE"] select')).toHaveValue('ja');
});

test('updates the date preview when its locale changes', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  const preview = page.locator('.pixiv-utils-date-preview');
  const before = await preview.textContent();
  await page.locator('[data-key="DATE_CONVERSION_LOCALES"] input').fill('ja-JP');
  await expect(preview).not.toHaveText(before);
});

test('appends live item counts to counted settings sections', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: ['alpha', 'bravo', 'charlie'],
    PIXIV_BLOCKED_USERS: ['101', '202'],
    PIXIV_HIGHLIGHTED_TAGS: [{ tags: ['x', 'y'], color: '#32cd32' }],
    UTAGS_BLOCKED_TAGS: ['utag-a', 'utag-b'],
    SECTIONS_TOGGLE_BOOKMARKED: [
      { selectorParent: 'main', selectorHeader: 'h1', selectorImagesContainer: 'div' },
      { selectorParent: 'main', selectorHeader: 'h2', selectorImagesContainer: 'div' }
    ]
  });
  await openSettings(page);

  expect(await page.locator('#PIXIV_BLOCKED_TAGS .gc-li-b').count()).toBe(0);
  expect(await page.locator('#PIXIV_BLOCKED_USERS .gc-li-b').count()).toBe(0);

  const labelFor = id => page.evaluate(listId => {
    const list = document.getElementById(listId);
    return list?.closest('.gc-g')?.querySelector(':scope > label')?.textContent;
  }, id);
  const groupTagLabel = () => page.evaluate(() => {
    const list = document.querySelector('.gc-li .gc-list[id$="_tags"]');
    return list?.closest('.gc-g')?.querySelector(':scope > label')?.textContent;
  });

  expect(await labelFor('PIXIV_BLOCKED_TAGS')).toBe('Blocked tags (3)');
  expect(await labelFor('PIXIV_BLOCKED_USERS')).toBe('Blocked user IDs (2)');
  expect(await labelFor('PIXIV_HIGHLIGHTED_TAGS')).toBe('Highlighted tags (1)');
  await page.locator('.gc-tb > button', { hasText: 'Highlights' }).click();
  await page.locator('#PIXIV_HIGHLIGHTED_TAGS .gc-li-t').first().click();
  expect(await groupTagLabel()).toBe('Group tags (2)');
  expect(await labelFor('UTAGS_BLOCKED_TAGS')).toBe('Blocked UTags (2)');
  expect(await labelFor('SECTIONS_TOGGLE_BOOKMARKED')).toBe('Bookmark filter sections (2)');
  for (const id of ['PIXIV_BLOCKED_USERS', 'UTAGS_BLOCKED_TAGS', 'SECTIONS_TOGGLE_BOOKMARKED']) {
    expect(await page.locator(`#${id} .gc-li-t .pixiv-utils-list-toggle`).count()).toBeGreaterThan(0);
  }

  const localeAndCountStyle = await page.evaluate(() => {
    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const label = list?.closest('.gc-g')?.querySelector(':scope > label');
    const count = label?.querySelector('.pixiv-utils-settings-count');
    const form = document.querySelector('.gc-p > form');
    return {
      text: count?.textContent,
      fontFamily: count ? getComputedStyle(count).fontFamily : '',
      locale: document.querySelector('.gc-p')?.getAttribute('data-pixiv_utils_locale'),
      formLocale: form?.getAttribute('data-pixiv_utils_locale')
    };
  });
  expect(localeAndCountStyle.text).toBe(' (3)');
  expect(localeAndCountStyle.fontFamily.toLowerCase()).toContain('monospace');
  expect(localeAndCountStyle.locale).toBe('en');
  expect(localeAndCountStyle.formLocale).toBe('en');

  // Number inputs share the English-locale monospace treatment.
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  const numberFont = await page.locator('.gc-p input[type="number"]:visible').first()
    .evaluate(element => getComputedStyle(element).fontFamily);
  expect(numberFont.toLowerCase()).toContain('monospace');

  // Counts update without requiring a reopen or language refresh.
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();
  await page.locator('#PIXIV_BLOCKED_TAGS .gc-list-add').click();
  await expect.poll(() => labelFor('PIXIV_BLOCKED_TAGS')).toBe('Blocked tags (4)');
});

test('formats section counts for non-English locales', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'ja',
    PIXIV_BLOCKED_TAGS: ['alpha', 'bravo']
  });
  await openSettings(page);

  const label = await page.evaluate(() => {
    const list = document.getElementById('PIXIV_BLOCKED_TAGS');
    const label = list?.closest('.gc-g')?.querySelector(':scope > label');
    const count = label?.querySelector('.pixiv-utils-settings-count');
    return {
      text: label?.textContent,
      countText: count?.textContent,
      fontFamily: count ? getComputedStyle(count).fontFamily : '',
      locale: document.querySelector('.gc-p')?.getAttribute('data-pixiv_utils_locale')
    };
  });
  expect(label.text).toBe('ブロックするタグ（2）');
  expect(label.countText).toBe('（2）');
  expect(label.fontFamily.toLowerCase()).not.toContain('monospace');
  expect(label.locale).toBe('ja');
});

test('stacks up to three toasts and promotes the queued one after expiry', async ({ page }) => {
  await openFixture(page);

  // Every blocked-items toggle queues another toast; only three may show.
  await page.evaluate(() => {
    const command = window.__gmMenuCommands?.find(entry => entry.label.includes('\u{1F441}'));
    if (!command) throw new Error('Blocked-items menu command not registered');
    for (let index = 0; index < 4; index += 1) command.callback();
  });

  await expect(page.locator('.pixiv-utils-toast')).toHaveCount(3);

  // The stack keeps the single toast's anchored position.
  const stack = page.locator('.pixiv-utils-toast-stack');
  await expect(stack).toBeVisible();
  expect(await stack.evaluate(element => getComputedStyle(element).position)).toBe('fixed');
  expect(await stack.evaluate(element => getComputedStyle(element).bottom)).toBe('16px');
  const toastStyles = await page.evaluate(() => {
    const stackElement = document.querySelector('.pixiv-utils-toast-stack');
    const toast = document.querySelector('.pixiv-utils-toast');
    return {
      stackPointerEvents: getComputedStyle(stackElement).pointerEvents,
      stackUserSelect: getComputedStyle(stackElement).userSelect,
      toastPointerEvents: getComputedStyle(toast).pointerEvents,
      toastUserSelect: getComputedStyle(toast).userSelect
    };
  });
  expect(toastStyles).toEqual({
    stackPointerEvents: 'none',
    stackUserSelect: 'none',
    toastPointerEvents: 'none',
    toastUserSelect: 'none'
  });

  // Natural expiry in a real browser: the visible toasts leave through their
  // exit transition and the queued fourth takes over a freed slot (count
  // would stay at 3 if slots were never released, or drop to 0 if the queue
  // were never promoted).
  await expect(page.locator('.pixiv-utils-toast')).toHaveCount(1, { timeout: 8000 });
});

test('fades the edit bookmark panel open and tears it down on close', async ({ page }) => {
  await openEditBookmarkPanel(page);

  const styles = await page.evaluate(() => {
    const panel = document.querySelector('.pixiv-utils-edit-bookmark-panel');
    const durationList = value => value.split(',').map(entry => entry.trim());
    return {
      transitionDuration: durationList(getComputedStyle(panel).transitionDuration),
      transitionProperty: getComputedStyle(panel).transitionProperty,
      backdropDuration: durationList(getComputedStyle(panel, '::backdrop').transitionDuration)
    };
  });

  // Entry fade only: opacity animates, with no display/overlay hold that
  // would delay teardown after close.
  expect(styles.transitionDuration).toContain('0.18s');
  expect(styles.transitionProperty).toContain('opacity');
  expect(styles.transitionProperty).not.toContain('display');
  expect(styles.backdropDuration).toContain('0.18s');

  await page.locator('.pixiv-utils-edit-bookmark-panel .pixiv-utils-alert-close').click();
  await expect(page.locator('.pixiv-utils-edit-bookmark-panel')).toHaveCount(0);
});

test('skips the dialog fade under prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openEditBookmarkPanel(page);

  const duration = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.pixiv-utils-edit-bookmark-panel')).transitionDuration);
  expect(duration.split(',').map(entry => entry.trim())).toContain('0s');

  // The dialog still closes cleanly with the entry fade disabled.
  await page.locator('.pixiv-utils-edit-bookmark-panel .pixiv-utils-alert-close').click();
  await expect(page.locator('.pixiv-utils-edit-bookmark-panel')).toHaveCount(0);
});

test('fades the settings dialog open and closes it on cancel', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);

  const duration = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.gc-p')).transitionDuration);
  expect(duration.split(',').map(entry => entry.trim())).toContain('0.18s');

  // Cancel tears the dialog down through the settings panel close path.
  await page.locator('.gc-f > button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.gc-p')).toHaveCount(0);
});

test('restores dismissed settings edits and warns that they are unsaved', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();

  const field = page.locator('.gc-p input[type="number"]:visible').first();
  await expect(field).toBeVisible();
  await field.fill('2500');

  // Dismissing with edits must not show the discard confirmation.
  await page.locator('.gc-hd > button.gc-ib').click();
  await expect(page.locator('.gc-p')).toHaveCount(0);
  await expect(page.locator('.pixiv-utils-alert')).toHaveCount(0);
  const warning = page.locator('.pixiv-utils-toast-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('unsaved');

  // The uncommitted value is still in the editor after reopening.
  await openSettings(page);
  await expect(page.locator('.gc-p input[type="number"]:visible').first()).toHaveValue('2500');
});

test('warns before unload for open and dismissed pending settings edits', async ({ page }) => {
  const beforeUnloadWarning = () => page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  const field = page.locator('.gc-p input[type="number"]:visible').first();
  const original = await field.inputValue();
  expect(await beforeUnloadWarning()).toBe(false);

  await field.fill('2500');
  expect(await beforeUnloadWarning()).toBe(true);
  await field.fill(original);
  expect(await beforeUnloadWarning()).toBe(false);

  await field.fill('2501');
  await page.locator('.gc-hd > button.gc-ib').click();
  expect(await beforeUnloadWarning()).toBe(true);

  await openSettings(page);
  await field.fill(original);
  await page.locator('.gc-f > button', { hasText: 'Cancel' }).click();
  expect(await beforeUnloadWarning()).toBe(false);
});

test('warns about edits made after a save in the same session', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  const field = page.locator('.gc-p input[type="number"]:visible').first();

  await field.fill('2500');
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeHidden();
  // closeOnSave is false, so the settings panel stays open after saving.
  await expect(page.locator('.gc-p')).toBeVisible();

  await field.fill('2600');
  await page.locator('.gc-hd > button.gc-ib').click();
  await expect(page.locator('.gc-p')).toHaveCount(0);
  await expect(page.locator('.pixiv-utils-toast-warning')).toBeVisible();

  // The later edits are still pending, not saved.
  await openSettings(page);
  await expect(page.locator('.gc-p input[type="number"]:visible').first()).toHaveValue('2600');
});

test('restores the settings scroll position when reopening a cached panel', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: Array.from({ length: 40 }, (_, index) => `tag-${index}`)
  });
  await openSettings(page);

  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();
  await page.waitForFunction(() => {
    const body = document.querySelector('.gc-p > form > .gc-b');
    return body && body.scrollHeight > body.clientHeight;
  });
  await page.evaluate(() => {
    const body = document.querySelector('.gc-p > form > .gc-b');
    body.scrollTop = 320;
  });
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));

  await page.locator('.gc-f > button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.gc-p')).toHaveCount(0);

  await openSettings(page);
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('.gc-p > form > .gc-b')?.scrollTop ?? 0
  )).toBe(320);
});

test('hydrates and saves a large tag rule list lazily', async ({ page }) => {
  const tags = Array.from({ length: 120 }, (_, index) => `tag-${index}`);
  await openFixture(page, { SETTINGS_LANGUAGE: 'en', PIXIV_BLOCKED_TAGS: tags });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();

  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li')).toHaveCount(120);
  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li-b')).toHaveCount(0);
  const firstToggle = page.locator('#PIXIV_BLOCKED_TAGS .gc-li-t .pixiv-utils-list-toggle').first();
  const firstRuleRow = page.locator('#PIXIV_BLOCKED_TAGS .gc-li').first();
  await expect(firstToggle).not.toHaveClass(/is-expanded/);
  const collapsedHead = await firstRuleRow.locator('.gc-li-h').evaluate(head => {
    const style = getComputedStyle(head);
    return { border: style.borderBottomWidth, top: style.paddingTop, bottom: style.paddingBottom };
  });
  expect(collapsedHead.border).toBe('0px');
  expect(collapsedHead.top).toBe(collapsedHead.bottom);

  await page.locator('#PIXIV_BLOCKED_TAGS .gc-li-t').first().click();
  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li-b')).toHaveCount(1);
  await expect(firstToggle).toHaveClass(/is-expanded/);
  expect(await firstRuleRow.locator('.gc-li-h').evaluate(head =>
    getComputedStyle(head).borderBottomWidth)).not.toBe('0px');
  await expect(firstRuleRow.locator('.gc-li-b > .gc-r')).toHaveCount(2);
  await expect(firstRuleRow.locator('.gc-r input[id$="_value"]')).toBeVisible();
  const regexInput = firstRuleRow.locator('.gc-r input[id$="_regex"]');
  await expect(regexInput).toHaveAttribute('type', 'checkbox');
  expect(await regexInput.evaluate(input => input.parentElement.textContent.trim()))
    .toBe('Use regex');
  await expect(firstRuleRow.locator('.gc-r .gc-g:has(input[id$="_regex"])')).toBeVisible();
  await expect(firstRuleRow.locator('.gc-r .gc-g:has(input[id$="_flags"])')).toBeHidden();
  await regexInput.check();
  await expect(firstRuleRow.locator('.gc-r .gc-g:has(input[id$="_flags"])')).toBeVisible();
  await regexInput.uncheck();

  const layout = await firstRuleRow.evaluate(row => {
    const box = element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    return {
      title: box(row.querySelector('.gc-li-t')),
      buttons: [...row.querySelectorAll('.gc-li-h > .gc-ib')].map(box)
    };
  });
  expect(layout.title.right).toBeLessThanOrEqual(layout.buttons[0].left);
  expect(layout.buttons[0].right).toBeLessThanOrEqual(layout.buttons[1].left);
  expect(layout.buttons[1].right).toBeLessThanOrEqual(layout.buttons[2].left);

  await page.locator('#PIXIV_BLOCKED_TAGS .gc-list-add').click();
  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li-b')).toHaveCount(2);
  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li').last().locator('.gc-li-b')).toBeVisible();
  await expect(page.locator('#PIXIV_BLOCKED_TAGS .gc-li-t').last().locator('.pixiv-utils-list-toggle'))
    .toHaveClass(/is-expanded/);
  await page.locator('#PIXIV_BLOCKED_TAGS .gc-li').last().locator('input[id$="_value"]')
    .fill('added-tag');

  await page.locator('#PIXIV_BLOCKED_TAGS .gc-li-b input.gc-c').first().fill('edited-tag');

  await firstRuleRow.locator('.gc-li-t').click();
  await expect(firstRuleRow.locator('.gc-li-b')).toBeHidden();
  expect(await firstRuleRow.locator('.gc-li-h').evaluate(head =>
    getComputedStyle(head).borderBottomWidth)).toBe('0px');

  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();

  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_BLOCKED_TAGS[0]))
    .toBe('edited-tag');
  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_BLOCKED_TAGS[120]))
    .toBe('added-tag');
});

test('rejects an empty date locale before saving', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en', DATE_CONVERSION_LOCALES: 'en-GB' });
  await openSettings(page);
  const locale = page.locator('#DATE_CONVERSION_LOCALES');
  await locale.fill('');
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();

  await expect(page.locator('[data-key="DATE_CONVERSION_LOCALES"] .us-settings-error'))
    .toContainText('valid locale');
  await expect(page.locator('.gc-p')).toBeVisible();
  expect(await page.evaluate(() => window.__pixivSettings.DATE_CONVERSION_LOCALES)).toBe('en-GB');
});

test('keeps invalid tag rules unsaved and the settings panel open', async ({ page }) => {
  const invalid = [{ value: '', regex: false }];
  await openFixture(page, { SETTINGS_LANGUAGE: 'en', PIXIV_BLOCKED_TAGS: invalid });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();

  const alert = page.locator('.pixiv-utils-alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('enter a tag');
  await alert.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.gc-p')).toBeVisible();
  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_BLOCKED_TAGS))
    .toEqual(invalid);
});

test('edits the block-even-when-highlighted flag on a blocked tag', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en', PIXIV_BLOCKED_TAGS: ['alpha'] });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();
  const list = page.locator('#PIXIV_BLOCKED_TAGS');
  const indicator = list.locator('.gc-li-h .pixiv-utils-list-indicator').first();
  await expect(indicator).toBeHidden();
  await list.locator('.gc-li-t').first().click();

  const checkbox = list.locator('input[id$="_blockHighlighted"]');
  await expect(checkbox).not.toBeChecked();
  const layout = await list.locator('.gc-li-b').evaluate(body => {
    const rows = [...body.querySelectorAll(':scope > .gc-r')];
    const value = body.querySelector('input[id$="_value"]');
    const checkbox = body.querySelector('input[id$="_blockHighlighted"]');
    return {
      rowCount: rows.length,
      valueRow: rows.indexOf(value.closest('.gc-r')),
      checkboxRow: rows.indexOf(checkbox.closest('.gc-r')),
      valueBottom: value.getBoundingClientRect().bottom,
      checkboxTop: checkbox.getBoundingClientRect().top,
      label: checkbox.closest('label').textContent
    };
  });
  expect(layout.rowCount).toBe(2);
  expect(layout.valueRow).toBe(0);
  expect(layout.checkboxRow).toBe(1);
  expect(layout.checkboxTop).toBeGreaterThanOrEqual(layout.valueBottom);
  expect(layout.label).toContain('Block even when highlighted');

  await checkbox.check();
  await expect(indicator).toBeVisible();
  await expect(indicator).toHaveAttribute('aria-label', 'Block even when highlighted');
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_BLOCKED_TAGS))
    .toEqual([{ value: 'alpha', regex: false, flags: '', blockHighlighted: true }]);
});

test('toggles a list item from the full header without triggering on header controls', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: ['alpha', 'bravo', 'charlie']
  });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();

  const list = page.locator('#PIXIV_BLOCKED_TAGS');
  const row = list.locator('.gc-li').first();
  const box = await row.boundingBox();
  await page.mouse.click(box.x + 3, box.y + box.height / 2);
  await expect(row.locator('.gc-li-b')).toBeVisible();

  await row.locator('.pixiv-utils-list-position').click();
  await expect(row.locator('.gc-li-b')).toBeVisible();
  await row.locator('.pixiv-utils-drag-handle').click();
  await expect(row.locator('.gc-li-b')).toBeVisible();

  await row.locator('.pixiv-utils-list-move[data-list-move="down"]').click();
  const movedRow = list.locator('.gc-li', { hasText: 'alpha' });
  await expect(movedRow.locator('.gc-li-b')).toBeVisible();
  const movedBox = await movedRow.boundingBox();
  await page.mouse.click(movedBox.x + 3, movedBox.y + movedBox.height / 2);
  await expect(movedRow.locator('.gc-li-b')).toBeHidden();

  await movedRow.locator('.pixiv-utils-list-move[data-list-move="up"]').click();
  await expect(movedRow.locator('.gc-li-b')).toBeHidden();
  await movedRow.locator('.gc-bd').click();
  await expect(movedRow).toHaveCount(0);
});

test('shows a one-row indicator for blocked tags that block when highlighted on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    PIXIV_BLOCKED_TAGS: [
      { value: 'alpha', regex: false, flags: '', blockHighlighted: true },
      'bravo'
    ]
  });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Filtering' }).click();

  const list = page.locator('#PIXIV_BLOCKED_TAGS');
  const first = list.locator('.gc-li').first();
  const second = list.locator('.gc-li').nth(1);
  const indicator = first.locator('.gc-li-h .pixiv-utils-list-indicator');
  await expect(indicator).toBeVisible();
  await expect(indicator).toHaveAttribute('aria-label', 'Block even when highlighted');
  await expect(second.locator('.gc-li-h .pixiv-utils-list-indicator')).toBeHidden();

  const layout = await first.locator('.gc-li-h').evaluate(head => {
    const title = head.querySelector('.gc-li-t');
    const indicator = head.querySelector('.pixiv-utils-list-indicator');
    const elements = [
      title.querySelector('.pixiv-utils-list-title'),
      indicator,
      ...[...head.children].filter(element => element !== title)
    ];
    const centers = elements.map(element => {
      const rect = element.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    return {
      flexWrap: getComputedStyle(head).flexWrap,
      titleWrap: getComputedStyle(title).flexWrap,
      indicatorInTitle: indicator.parentElement === title,
      centerSpread: Math.max(...centers) - Math.min(...centers)
    };
  });
  expect(layout.flexWrap).toBe('nowrap');
  expect(layout.titleWrap).toBe('nowrap');
  expect(layout.indicatorInTitle).toBe(true);
  expect(layout.centerSpread).toBeLessThan(2);
});

test('normalizes cleared numeric settings and legacy nulls in backups', async ({ page }) => {
  await openFixture(page, {
    SETTINGS_LANGUAGE: 'en',
    FLOATING_TOOLTIPS_STATIONARY_DELAY: null
  });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Tooltips' }).click();
  const delay = page.locator('#FLOATING_TOOLTIPS_STATIONARY_DELAY');
  await expect(delay).toHaveValue('500');
  await delay.fill('');
  await page.locator('.gc-f > button', { hasText: 'Save' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  expect(await page.evaluate(() => window.__pixivSettings.FLOATING_TOOLTIPS_STATIONARY_DELAY))
    .toBe(500);

  await page.locator('.gc-tb > button', { hasText: 'Backup' }).click();
  const textarea = page.locator('.pixiv-utils-backup textarea');
  await page.locator('.pixiv-utils-backup-buttons button', { hasText: 'Export' }).click();
  const exported = JSON.parse(await textarea.inputValue());
  expect(exported.FLOATING_TOOLTIPS_STATIONARY_DELAY).toBe(500);

  await textarea.fill(JSON.stringify({ FLOATING_TOOLTIPS_STATIONARY_DELAY: null }));
  await page.locator('.pixiv-utils-backup-buttons button', { hasText: 'Import' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  expect(await page.evaluate(() => window.__pixivSettings.FLOATING_TOOLTIPS_STATIONARY_DELAY))
    .toBe(500);
});

test('applies an imported settings language immediately', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Backup' }).click();
  const textarea = page.locator('.pixiv-utils-backup textarea');
  await textarea.fill(JSON.stringify({ SETTINGS_LANGUAGE: 'ja' }));
  await page.locator('.pixiv-utils-backup-buttons button', { hasText: 'Import' }).click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();

  await expect(page.locator('.gc-tb > button').first()).toHaveText('一般');
  expect(await page.evaluate(() => window.__pixivSettings.SETTINGS_LANGUAGE)).toBe('ja');
});

test('imports blocked tag entries with the block-even-when-highlighted flag', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Backup' }).click();
  const textarea = page.locator('.pixiv-utils-backup textarea');
  const rules = [{ value: 'alpha', regex: false, flags: '', blockHighlighted: true }];
  await textarea.fill(JSON.stringify({ PIXIV_BLOCKED_TAGS: rules }));
  await page.locator('.pixiv-utils-backup-buttons button', { hasText: 'Import' }).click();
  await page.locator('.pixiv-utils-alert').locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();

  expect(await page.evaluate(() => window.__pixivSettings.PIXIV_BLOCKED_TAGS))
    .toEqual(rules);
});

test('confirms and discards edits through Cancel', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  const field = page.locator('.gc-p input[type="number"]:visible').first();
  const original = await field.inputValue();
  await field.fill('2500');

  await page.locator('.gc-f > button', { hasText: 'Cancel' }).click();
  const confirm = page.locator('.pixiv-utils-alert');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Discard unsaved changes?');
  await confirm.locator('.pixiv-utils-alert-cancel').click();
  await expect(page.locator('.gc-p')).toBeVisible();
  await expect(field).toHaveValue('2500');

  await page.locator('.gc-f > button', { hasText: 'Cancel' }).click();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.gc-p')).toHaveCount(0);
  await expect(page.locator('.pixiv-utils-toast-warning')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(false);

  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Advanced' }).click();
  await expect(page.locator('.gc-p input[type="number"]:visible').first()).toHaveValue(original);
});

test('supports reset cancellation and confirmed reset', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('[data-key="SETTINGS_LANGUAGE"] select').selectOption('ja');
  await expect(page.locator('[data-key="SETTINGS_LANGUAGE"] select')).toHaveValue('ja');

  await page.locator('.gc-f > button').first().click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-cancel').click();
  await expect(page.locator('[data-key="SETTINGS_LANGUAGE"] select')).toHaveValue('ja');

  await page.locator('.gc-f > button').first().click();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('[data-key="SETTINGS_LANGUAGE"] select')).toHaveValue('auto');
  expect(await page.evaluate(() => window.__pixivSettings.SETTINGS_LANGUAGE)).toBe('auto');
  expect(await page.evaluate(() => window.__pixivSettings._PREBUILT_CSS_SELECTORS ?? null))
    .toBeNull();
});

test('imports settings while excluding preferences from validation and writes', async ({ page }) => {
  await openFixture(page, { SETTINGS_LANGUAGE: 'en' });
  await openSettings(page);
  await page.locator('.gc-tb > button', { hasText: 'Backup' }).click();
  const textarea = page.locator('.pixiv-utils-backup textarea');
  await textarea.fill(JSON.stringify({
    WAIT_FOR_POLL: 2500,
    PREF_TOGGLE_BLOCKED: true
  }));
  await page.locator('.pixiv-utils-backup-buttons button', { hasText: 'Import' }).click();
  const confirm = page.locator('.pixiv-utils-alert');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('1');
  await confirm.locator('.pixiv-utils-alert-ok').click();
  await expect(page.locator('.pixiv-utils-alert')).toBeVisible();
  await page.locator('.pixiv-utils-alert-ok').click();

  expect(await page.evaluate(() => window.__pixivSettings.WAIT_FOR_POLL)).toBe(2500);
  expect(await page.evaluate(() => window.__pixivSettings.PREF_TOGGLE_BLOCKED))
    .toBeUndefined();
});
