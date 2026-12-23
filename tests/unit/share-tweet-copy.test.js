import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLegacyQuotedCard,
  buildLegacyReplyThread,
  buildLegacyTweet,
  buildPhotoOverlay,
  buildQuotedTweet,
  buildReplyThread,
  buildTweet,
  clickCopy,
  cleanupShareTweetCopy,
  loadShareTweetCopy,
  stubButtonRect,
  stubTooltipRects
} from '../helpers/share-tweet-copy-harness.js';

const cssRule = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
};

describe('Share Tweet Copy', () => {
  afterEach(() => cleanupShareTweetCopy());

  const openTweet = async (api, options) => {
    const article = buildTweet(options);
    api.fire(article);
    return article.querySelector('.copy-tweet-button');
  };

  it('registers the shared settings panel with per-key storage', async () => {
    const stored = {};
    const options = [];
    const panel = { open: vi.fn() };
    const api = await loadShareTweetCopy({
      settings: stored,
      beforeImport: () => {
        globalThis.UserscriptSettings = {
          createSettingsPanel: vi.fn(config => {
            options.push(config);
            return panel;
          })
        };
      }
    });

    const commands = api.menuCommands();
    expect(commands).toHaveLength(1);
    expect(commands[0].label).toContain('Settings');
    commands[0].callback();
    expect(options).toHaveLength(1);
    expect(panel.open).toHaveBeenCalledTimes(1);
    expect(options[0].title).toBe('Share Tweet Copy Settings');
    expect(options[0].height).toBe('min(70vh, 520px)');
    expect(options[0].reloadOnSave).toBe(true);
    expect(options[0].retainPending).toBe(true);
    expect(options[0].fields.ENV_MODE.default).toBe('PROD');
    expect(options[0].fields.ENV_USER_TEMPLATE.default).toContain('{{username}}');
    expect(options[0].fields.ENV_SHIFT_TEMPLATE.default).toBe('{{link}}');
    expect(options[0].fields.ENV_SHIFT_TEMPLATE.tab).toBe('Template');
    const templateInfo = options[0].fields.ENV_USER_TEMPLATE.description;
    for (const placeholder of [
      '{{username}}',
      '{{userId}}',
      '{{tweetText}}',
      '{{reply}}',
      '{{replyTo}}',
      '{{quote}}',
      '{{mediaCount}}',
      '{{link}}',
      '{{linkNoHost}}'
    ]) {
      expect(templateInfo).toContain(placeholder);
    }
    const templateLines = templateInfo.split('\n');
    expect(templateLines).toContain('{{link}} canonical status link (with configured host)');
    expect(templateLines).toContain('{{linkNoHost}} canonical status link (without host replacement)');
    expect(templateInfo).toContain('{{#key}}...{{/key}}');
    const reload = options[0].footerContent();
    expect(reload.textContent).toBe('Reload page');
    expect(reload.classList.contains('share-tweet-copy-settings-reload')).toBe(true);
    expect(reload.classList.contains('us-settings-button')).toBe(true);

    const css = api.styles.join('\n');
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_MAX_TWEET_WEIGHT"\] input[\s\S]*font-family: ui-monospace/);
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_MAX_TWEET_LINES"\] input[\s\S]*font-family: ui-monospace/);
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_USER_TEMPLATE"\] textarea[\s\S]*font-family: ui-monospace/);
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_SHIFT_TEMPLATE"\] textarea[\s\S]*font-family: ui-monospace/);
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_USER_TEMPLATE"\] \.us-settings-description[\s\S]*white-space: pre-line/);
    expect(css).toMatch(/dialog\.us-settings \[data-key="ENV_SHIFT_TEMPLATE"\] \.us-settings-description[\s\S]*white-space: pre-line/);
    expect(css).toMatch(/dialog\.us-settings \.share-tweet-copy-settings-reload[\s\S]*margin-right: auto/);

    options[0].storage.set('ENV_MODE', 'DEV');
    expect(stored.ENV_MODE).toBe('DEV');
    options[0].storage.set('ENV_USER_TEMPLATE', '');
    options[0].storage.set('ENV_SHIFT_TEMPLATE', '');
    expect(stored.ENV_USER_TEMPLATE).toBeNull();
    expect(stored.ENV_SHIFT_TEMPLATE).toBeNull();
    expect(options[0].storage.get('ENV_USER_TEMPLATE', 'default')).toBe('default');
    expect(options[0].storage.get('ENV_SHIFT_TEMPLATE', 'default')).toBe('default');

    commands[0].callback();
    expect(options).toHaveLength(1);
    expect(panel.open).toHaveBeenCalledTimes(2);
  });

  it('drives the real library through pending edits, save, and reload notice', async () => {
    vi.resetModules();
    delete globalThis.UserscriptSettings;
    await import('../../src/lib/settings-panel.js');
    const stored = {};
    const api = await loadShareTweetCopy({ settings: stored });
    const command = api.menuCommands()[0];
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));

    command.callback();
    await tick();
    expect(document.querySelector('dialog.us-settings')).not.toBeNull();
    const templateInfo = document.querySelector(
      '[data-key="ENV_USER_TEMPLATE"] .us-settings-description'
    );
    expect(templateInfo.textContent).toContain('{{mediaCount}}');
    expect(templateInfo.textContent).toContain('{{linkNoHost}}');
    expect(templateInfo.textContent).toContain('{{#key}}...{{/key}}');
    expect(document.querySelector('[data-key="ENV_SHIFT_TEMPLATE"] textarea')).not.toBeNull();
    const reload = document.querySelector('.share-tweet-copy-settings-reload');
    expect(reload).not.toBeNull();
    expect(reload.textContent).toBe('Reload page');
    expect(reload.nextElementSibling.textContent).toBe('Cancel');
    const limit = document.querySelector('[data-key="ENV_MAX_TWEET_WEIGHT"] input');
    limit.value = '25';
    limit.dispatchEvent(new Event('input', { bubbles: true }));

    const cancel = [...document.querySelectorAll('.us-settings-button')]
      .find(button => button.textContent === 'Cancel');
    cancel.click();
    await tick();
    expect(document.querySelector('dialog.us-settings')).toBeNull();

    command.callback();
    await tick();
    expect(document.querySelector('[data-key="ENV_MAX_TWEET_WEIGHT"] input').value).toBe('25');
    expect(document.querySelectorAll('.share-tweet-copy-settings-reload')).toHaveLength(1);
    const save = [...document.querySelectorAll('.us-settings-button')]
      .find(button => button.textContent === 'Save');
    save.click();
    await tick();
    expect(document.querySelector('dialog.us-settings')).toBeNull();
    expect(document.querySelector('.us-alert-message').textContent).toContain('Reload');
    document.querySelector('.us-alert .us-settings-button-primary').click();
    await tick();
    expect(stored.ENV_MAX_TWEET_WEIGHT).toBe(25);
    expect(Object.hasOwn(stored, 'ENV_MODE')).toBe(false);
    expect(Object.hasOwn(stored, 'ENV_USER_TEMPLATE')).toBe(false);
    expect(Object.hasOwn(stored, 'ENV_SHIFT_TEMPLATE')).toBe(false);
  });

  it('prefills template defaults when stored values are empty', async () => {
    vi.resetModules();
    delete globalThis.UserscriptSettings;
    await import('../../src/lib/settings-panel.js');
    const stored = { ENV_USER_TEMPLATE: '', ENV_SHIFT_TEMPLATE: '' };
    const api = await loadShareTweetCopy({ settings: stored });
    api.menuCommands()[0].callback();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(document.querySelector('[data-key="ENV_USER_TEMPLATE"] textarea').value)
      .toContain('{{username}}');
    expect(document.querySelector('[data-key="ENV_SHIFT_TEMPLATE"] textarea').value)
      .toBe('{{link}}');
  });

  it('watches timeline articles with Sentinel and inserts one button per tweet', async () => {
    const api = await loadShareTweetCopy();
    expect(api.selectors()).toEqual([
      'div[data-navigation-stop] article, div[data-slot="embedded-tweet-frame"] article, article[data-testid="tweet"], article[role="article"]',
      'button[data-testid="caret"]'
    ]);

    const article = buildTweet();
    api.fire(article);
    api.fire(article);
    expect(article.querySelectorAll('.copy-tweet-button')).toHaveLength(1);
    expect(article.querySelector('.copy-tweet-button').parentElement.firstElementChild)
      .toBe(article.querySelector('.copy-tweet-button'));
  });

  it('adds a right-aligned button to a quoted tweet and copies its own content', async () => {
    const api = await loadShareTweetCopy();
    const quote = buildQuotedTweet({ media: true });
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.appendChild(quote);
    const main = buildTweet({ textHtml: 'Main text' });
    main.querySelector('[class*="@container/post"]').appendChild(frame);
    api.fire(quote);
    api.fire(main);

    const quoteButton = quote.querySelector('.copy-tweet-button');
    const mainButton = main.querySelector('.copy-tweet-button');
    expect(quoteButton).not.toBeNull();
    expect(mainButton).not.toBeNull();
    expect(quoteButton).not.toBe(mainButton);
    expect(quoteButton.style.getPropertyValue('margin-inline-start')).toBe('auto');

    await clickCopy(quoteButton);
    expect(api.copiedText()).toContain('Quoted User (@quoted)');
    expect(api.copiedText()).toContain('Quoted text');
    expect(api.copiedText()).toContain('📷 1 image');
    expect(api.copiedText()).toContain('https://x.com/quoted/status/987654321');

    await clickCopy(mainButton);
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(api.copiedText()).toContain('Main text');
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
    expect(api.copiedText()).toContain('Quoted text');
    expect(api.copiedText()).not.toContain('https://x.com/quoted/status/987654321');
  });

  it('anchors a history-layout quote button to the full header row', async () => {
    const api = await loadShareTweetCopy();
    const quote = buildQuotedTweet({ media: true });
    const content = quote.firstElementChild;
    const wrapper = content.firstElementChild;
    const header = wrapper.firstElementChild;
    const identityGroup = header.querySelector('.x-middot-group');
    const timestamp = header.querySelector('span.inline-flex');
    identityGroup.appendChild(timestamp);

    while (wrapper.firstChild) content.appendChild(wrapper.firstChild);
    wrapper.remove();

    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.appendChild(quote);
    const main = buildTweet({ textHtml: 'History quote' });
    main.querySelector('[class*="@container/post"]').appendChild(frame);
    api.fire(quote);

    const button = quote.querySelector('.copy-tweet-button');
    expect(button).not.toBeNull();
    expect(button.parentElement).toBe(header);
    expect(button.parentElement).not.toBe(identityGroup);
    expect(button.style.getPropertyValue('margin-inline-start')).toBe('auto');
  });

  it('places a live quoted-tweet button in the header row outside media', async () => {
    const api = await loadShareTweetCopy();
    const quote = buildQuotedTweet({ linkedIdentity: false, media: true, textHtml: 'Live quoted text' });
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.dataset.href = '/quoted/status/987654321';
    frame.appendChild(quote);
    const main = buildTweet({ textHtml: 'Main text' });
    main.querySelector('[class*="@container/post"]').appendChild(frame);
    api.fire(quote);
    api.fire(main);

    const header = quote.firstElementChild.firstElementChild.firstElementChild;
    const quoteButton = quote.querySelector('.copy-tweet-button');
    const mainButton = main.querySelector('.copy-tweet-button');
    expect(quoteButton).not.toBeNull();
    expect(quoteButton.parentElement).toBe(header);
    expect(quoteButton.closest('[data-engagement-action="media"]')).toBeNull();
    expect(quoteButton.style.getPropertyValue('margin-inline-start')).toBe('auto');

    await clickCopy(quoteButton);
    expect(api.copiedText()).toContain('Quoted User (@quoted)');
    expect(api.copiedText()).toContain('Live quoted text');
    expect(api.copiedText()).toContain('📷 1 image');
    expect(api.copiedText()).toContain('https://x.com/quoted/status/987654321');

    await clickCopy(mainButton);
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
    expect(api.copiedText()).toContain('Live quoted text');
    expect(api.copiedText()).not.toContain('https://x.com/quoted/status/987654321');
  });

  it('finds a live text-only quote link from the embedded frame', async () => {
    const api = await loadShareTweetCopy();
    const quote = buildQuotedTweet({ linkedIdentity: false, textHtml: 'Text-only quote' });
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.dataset.href = '/quoted/status/987654321';
    frame.appendChild(quote);
    const main = buildTweet({ textHtml: 'Main quote' });
    main.querySelector('[class*="@container/post"]').appendChild(frame);
    api.fire(quote);
    api.fire(main);

    const header = quote.firstElementChild.firstElementChild.firstElementChild;
    const quoteButton = quote.querySelector('.copy-tweet-button');
    expect(quoteButton).not.toBeNull();
    expect(quoteButton.parentElement).toBe(header);

    await clickCopy(quoteButton);
    expect(api.copiedText()).toContain('Quoted User (@quoted)');
    expect(api.copiedText()).toContain('Text-only quote');
    expect(api.copiedText()).toContain('https://x.com/quoted/status/987654321');
  });

  it('keeps the focused status link when the quote card appears first in the DOM', async () => {
    const api = await loadShareTweetCopy();
    const quote = buildQuotedTweet();
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.appendChild(quote);
    const main = buildTweet({ textHtml: 'Quoting text' });
    main.prepend(frame);
    api.fire(main);
    await clickCopy(main.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('https://x.com/testuser/status/1234567890');
    expect(api.copiedText()).not.toContain('https://x.com/quoted/status/987654321');
  });

  it('formats the immediate reply parent and marks the focused author', async () => {
    const api = await loadShareTweetCopy();
    const { focused } = buildReplyThread();
    window.history.replaceState({}, '', `${window.location.origin}/focused/status/222`);
    api.fire(focused);
    await clickCopy(focused.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain(
      'Parent User (@parent)\n\nParent text\n\n↩️ Focused User (@focused)'
    );
    expect(api.copiedText()).toContain('Focused text');
    expect(api.copiedText()).not.toContain('/parent/status/111');
    expect(api.copiedText()).toContain('https://x.com/focused/status/222');
  });

  it('only includes the immediate parent in a deeper reply chain', async () => {
    const api = await loadShareTweetCopy();
    const { focused, list } = buildReplyThread({
      parentOptions: {
        userName: 'Middle User',
        userHandle: 'middle',
        textHtml: 'Middle text',
        statusHref: '/middle/status/222'
      },
      focusedOptions: {
        userName: 'Focused User',
        userHandle: 'focused',
        textHtml: 'Focused text',
        statusHref: '/focused/status/333'
      }
    });
    const root = buildTweet({
      userName: 'Root User',
      userHandle: 'root',
      textHtml: 'Root text',
      statusHref: '/root/status/111'
    });
    const rootItem = document.createElement('li');
    rootItem.appendChild(root);
    list.insertBefore(rootItem, list.firstElementChild);
    window.history.replaceState({}, '', `${window.location.origin}/focused/status/333`);
    api.fire(focused);
    await clickCopy(focused.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('Middle User (@middle)\n\nMiddle text');
    expect(api.copiedText()).not.toContain('Root User');
    expect(api.copiedText()).not.toContain('/middle/status/222');
  });

  it('ignores a quote on the reply parent', async () => {
    const api = await loadShareTweetCopy();
    const { parent, focused } = buildReplyThread();
    const quotedParent = buildQuotedTweet({
      userName: 'Parent Quote User',
      userHandle: 'parentquote',
      textHtml: 'Parent quoted text',
      statusHref: '/parentquote/status/999'
    });
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.appendChild(quotedParent);
    parent.querySelector('[class*="@container/post"]').appendChild(frame);
    window.history.replaceState({}, '', `${window.location.origin}/focused/status/222`);
    api.fire(focused);
    await clickCopy(focused.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('Parent User (@parent)\n\nParent text');
    expect(api.copiedText()).not.toContain('Parent quoted text');
    expect(api.copiedText()).not.toContain('Parent Quote User');
  });

  it('also inserts a button in the status-page flex-col layout', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ layout: 'status' });
    api.fire(article);
    const button = article.querySelector('.copy-tweet-button');
    expect(button).not.toBeNull();
    expect(button.parentElement.className).toContain('-me-0.5');
    await clickCopy(button);
    expect(api.copiedText()).toContain('Test User (@testuser)');
  });

  it('does not duplicate a button when the current layout has a role=link wrapper', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ textHtml: 'Role-link wrapper' });
    api.fire(article);
    const button = article.querySelector('.copy-tweet-button');
    button.parentElement.setAttribute('role', 'link');
    api.fire(article);
    expect(article.querySelectorAll('.copy-tweet-button')).toHaveLength(1);
  });

  it('reinserts after a button is removed or the status changes', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ statusHref: '/testuser/status/111' });
    api.fire(article);
    const firstButton = article.querySelector('.copy-tweet-button');
    firstButton.remove();
    api.fire(article);
    expect(article.querySelectorAll('.copy-tweet-button')).toHaveLength(1);

    article.querySelector('a[href*="/status/"]').setAttribute('href', '/testuser/status/222');
    api.fire(article);
    expect(article.querySelectorAll('.copy-tweet-button')).toHaveLength(1);
  });

  it('does not insert through a nested article from a repost wrapper', async () => {
    const api = await loadShareTweetCopy();
    const inner = buildTweet({ textHtml: 'Nested tweet' });
    const wrapper = document.createElement('article');
    wrapper.className = 'flex flex-col gap-1';
    const root = document.querySelector('[data-navigation-stop]');
    wrapper.appendChild(inner);
    root.appendChild(wrapper);

    api.fire(wrapper);
    expect(inner.querySelectorAll('.copy-tweet-button')).toHaveLength(0);

    api.fire(inner);
    expect(inner.querySelectorAll('.copy-tweet-button')).toHaveLength(1);
  });

  it('inserts the button into the legacy action row and copies legacy text', async () => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({
      textHtml: 'Legacy body',
      userName: 'Legacy Name',
      userHandle: 'legacy_name',
      statusHref: '/legacy_name/status/777'
    });
    api.fire(article);
    api.fire(article);

    const button = article.querySelector('.copy-tweet-button');
    expect(button).not.toBeNull();
    expect(button.parentElement.querySelector('[data-testid="caret"]')).not.toBeNull();
    await clickCopy(button);
    expect(api.copiedText()).toContain('Legacy Name (@legacy_name)');
    expect(api.copiedText()).toContain('Legacy body');
    expect(api.copiedText()).toContain('https://x.com/legacy_name/status/777');
  });

  it('does not treat unrelated legacy text buttons as folded text', async () => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({
      textHtml: 'Legacy body <button type="button">Not Show more</button>'
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('Not Show more');
    expect(api.copiedText()).not.toContain('…');
  });

  it('detects the legacy Show more control outside tweetText', async () => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({ textHtml: 'Folded legacy body', showMore: true });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('Folded legacy body…');
  });

  it('inserts into the legacy action group without generated class names', async () => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({ grok: false });
    const oldGroup = article.querySelector('.r-1kkk96v');
    const wrapper = document.createElement('div');
    wrapper.className = 'legacy-action-wrapper';
    const group = document.createElement('div');
    group.className = 'legacy-action-group';
    while (oldGroup.firstChild) group.appendChild(oldGroup.firstChild);
    wrapper.appendChild(group);
    oldGroup.replaceWith(wrapper);

    const caret = group.querySelector('[data-testid="caret"]');
    caret.remove();
    api.fire(article);
    expect(article.querySelector('.copy-tweet-button')).toBeNull();

    group.appendChild(caret);
    api.fire(caret);

    const button = group.querySelector('.copy-tweet-button');
    expect(button).not.toBeNull();
    expect(button.parentElement).toBe(group);
    expect(button.nextElementSibling).toBe(caret);
  });

  it.each([
    ['image', 3, '📷 3 images'],
    ['video', 1, '🎬 1 video'],
    ['gif', 1, '🎞️ 1 GIF'],
    ['link', 1, '🔗 1 link']
  ])('classifies legacy %s media', async (media, mediaCount, expected) => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({ media, mediaCount });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain(expected);
  });

  it('isolates legacy quoted content from the main tweet', async () => {
    const api = await loadShareTweetCopy();
    const article = buildLegacyTweet({
      textHtml: 'Legacy main text',
      media: 'image'
    });
    const quote = buildLegacyQuotedCard({
      textHtml: 'Legacy quoted text',
      media: 'image'
    });
    article.appendChild(quote);
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));

    expect(api.copiedText()).toContain('Legacy User (@legacy)\n\nLegacy main text');
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
    expect(api.copiedText()).toContain('Legacy quoted text');
    expect(api.copiedText()).toContain('📷 1 image');
    expect(api.copiedText()).not.toContain('https://x.com/quoted/status/987654321');
  });

  it('does not use legacy quoted text as a quote-only tweet body', async () => {
    const api = await loadShareTweetCopy();
    const main = buildLegacyTweet({ textHtml: 'placeholder' });
    main.querySelector('[data-testid="tweetText"]').remove();
    const quote = buildLegacyQuotedCard({ textHtml: 'Only quoted text' });
    main.appendChild(quote);
    api.fire(main);
    await clickCopy(main.querySelector('.copy-tweet-button'));

    expect(api.copiedText().match(/Only quoted text/g)).toHaveLength(1);
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
  });

  it('does not use a quote-only parent’s quoted text as its reply text', async () => {
    const api = await loadShareTweetCopy();
    const { parent, focused } = buildLegacyReplyThread();
    parent.querySelector('[data-testid="tweetText"]').remove();
    parent.appendChild(buildLegacyQuotedCard({ textHtml: 'Parent quoted text' }));
    window.history.replaceState({}, '', `${window.location.origin}/legacy-focused/status/200`);
    api.fire(focused);
    await clickCopy(focused.querySelector('.copy-tweet-button'));

    expect(api.copiedText()).not.toContain('Parent quoted text');
    expect(api.copiedText()).toContain('Legacy User (@legacy-parent)');
    expect(api.copiedText()).toContain('↩️ Legacy User (@legacy-focused)');
  });

  it('supports legacy quote cards with no profile anchors and their own button', async () => {
    const api = await loadShareTweetCopy();
    const main = buildLegacyTweet({ textHtml: 'Legacy main with quote' });
    const quote = buildLegacyQuotedCard({
      textHtml: 'Anchorless quoted text',
      media: 'image'
    });
    quote.querySelectorAll('[data-testid="User-Name"] a').forEach(anchor => {
      anchor.replaceWith(...anchor.childNodes);
    });
    quote.querySelector('[data-testid="User-Name"]').textContent = 'Quoted User@quoted·4h';
    main.appendChild(quote);
    api.fire(main);

    const mainButton = main.querySelector('.copy-tweet-button');
    const quoteButton = quote.querySelector('.copy-tweet-button');
    expect(mainButton).not.toBeNull();
    expect(quoteButton).not.toBeNull();
    expect(quoteButton.style.getPropertyValue('margin-inline-start')).toBe('auto');

    await clickCopy(mainButton);
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
    expect(api.copiedText()).toContain('Anchorless quoted text');

    await clickCopy(quoteButton);
    expect(api.copiedText()).toContain('Quoted User (@quoted)');
    expect(api.copiedText()).toContain('Anchorless quoted text');
    expect(api.copiedText()).toContain('https://x.com/quoted/status/987654321');
    expect(api.copiedText()).not.toContain('Legacy main with quote');
  });

  it('uses the legacy background article for overlay media counts', async () => {
    const api = await loadShareTweetCopy();
    buildLegacyTweet({
      statusHref: '/legacy/status/555',
      media: 'image',
      mediaCount: 3
    });
    const focal = buildLegacyTweet({
      statusHref: '/legacy/status/555',
      media: false
    });
    buildPhotoOverlay({ article: focal });
    api.fire(focal);
    await clickCopy(focal.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('📷 3 images');
  });

  it('finds the legacy reply parent without a conversation list', async () => {
    const api = await loadShareTweetCopy();
    const { focused } = buildLegacyReplyThread();
    window.history.replaceState({}, '', `${window.location.origin}/legacy-focused/status/200`);
    api.fire(focused);
    await clickCopy(focused.querySelector('.copy-tweet-button'));

    expect(api.copiedText()).toContain(
      'Legacy User (@legacy-parent)\n\nLegacy parent\n\n↩️ Legacy User (@legacy-focused)'
    );
    expect(api.copiedText()).toContain('Legacy reply');
    expect(api.copiedText()).not.toContain('/legacy-parent/status/100');
    expect(api.copiedText()).toContain('https://x.com/legacy-focused/status/200');
  });

  it('selects the author by text shape and skips the avatar anchor', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toContain('Test User (@testuser)');
  });

  it('keeps emoji-only display names', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, {
      userName: '🎧👾',
      userHandle: 'uiqigz',
      statusHref: '/uiqigz/status/1234567890'
    }));
    expect(api.copiedText()).toContain('🎧👾 (@uiqigz)');
  });

  it('expands image-only display names without treating them as the avatar', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, {
      nameHtml: '<img alt="🎧"><img alt="👾">',
      userHandle: 'uiqigz',
      statusHref: '/uiqigz/status/1234567890'
    }));
    expect(api.copiedText()).toContain('🎧👾 (@uiqigz)');
  });

  it('keeps display names that start with @ and derives the handle from the href', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, {
      userName: '@Admin',
      userHandle: 'realuser',
      statusHref: '/realuser/status/1234567890'
    }));
    expect(api.copiedText()).toContain('@Admin (@realuser)');
  });

  it('ignores tweet-body mentions when choosing identity', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, {
      includeHandle: false,
      textHtml: 'Hi <a href="/someone">@someone</a>'
    }));
    expect(api.copiedText().split('\n')[0]).toBe('Test User (@testuser)');
  });

  it('skips the avatar even without the x-avatar wrapper', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { avatarWrapper: false }));
    expect(api.copiedText()).toContain('Test User (@testuser)');
  });

  it('ignores a repost banner inside the post container', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { repostBanner: true }));
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(api.copiedText()).not.toContain('You reposted');
  });

  it('derives the handle from the profile href when the handle anchor is missing', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { includeHandle: false }));
    expect(api.copiedText()).toContain('Test User (@testuser)');
  });

  it('ignores identity anchors inside an embedded quoted tweet', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ userName: 'Outer User', userHandle: 'outer' });
    const quoted = buildTweet({ userName: 'Quoted User', userHandle: 'quoted' });
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    frame.appendChild(quoted);
    article.prepend(frame);
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('Outer User (@outer)');
    expect(api.copiedText()).toContain('🔁 Quoting Quoted User (@quoted):');
  });

  it('adds buttons to tweets already present when the script starts', async () => {
    let article = null;
    await loadShareTweetCopy({
      beforeImport: () => {
        article = buildTweet();
      }
    });
    expect(article.querySelector('.copy-tweet-button')).not.toBeNull();
  });

  it('copies the default template with username, media count and canonical link', async () => {
    const api = await loadShareTweetCopy();
    const button = await openTweet(api, {
      statusHref: '/testuser/status/1234567890?s=20',
      media: true
    });

    await clickCopy(button);
    expect(api.copiedText()).toBe(
      'Test User (@testuser)\n\nHello\n\n📷 1 image\n\nhttps://x.com/testuser/status/1234567890'
    );
  });

  it('avoids blank separators for missing default-template blocks', async () => {
    const api = await loadShareTweetCopy();
    const button = await openTweet(api, {
      media: false,
      statusHref: '/testuser/status/1234567890'
    });
    await clickCopy(button);
    expect(api.copiedText()).toBe(
      'Test User (@testuser)\n\nHello\n\nhttps://x.com/testuser/status/1234567890'
    );
  });

  it('counts unique gallery media for the focal post in the photo overlay', async () => {
    const api = await loadShareTweetCopy();
    buildTweet({ media: true, userHandle: 'background', statusHref: '/background/status/111' });
    const reply = buildTweet({ media: true, userHandle: 'reply', statusHref: '/reply/status/333' });
    const article = buildTweet({ userHandle: 'focal', statusHref: '/focal/status/222' });
    buildPhotoOverlay({
      article,
      reply,
      galleryHtml: `
        <img src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=medium" alt="">
        <img src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=large" alt="">
        <img src="https://pbs.twimg.com/media/BBB?format=jpg&amp;name=medium" alt="">
      `
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('\n\n📷 2 images\n\n');
  });

  it('uses the language-agnostic carousel list total when only nearby slides are rendered', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ userHandle: 'focal', statusHref: '/focal/status/222' });
    buildPhotoOverlay({
      article,
      galleryHtml: `
        <div aria-roledescription="カルーセル" role="group">
          <span class="sr-only">スライド 1/9</span>
          <div role="list">
            <div role="listitem"><img src="https://pbs.twimg.com/media/AAA?format=jpg" alt=""></div>
            <div role="listitem"><img src="https://pbs.twimg.com/media/BBB?format=jpg" alt=""></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
            <div role="listitem"></div>
          </div>
        </div>
      `
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('\n\n📷 9 images\n\n');
  });

  it('uses the background source article for overlay media types', async () => {
    const api = await loadShareTweetCopy();
    buildTweet({ media: 'mixed', userHandle: 'focal', statusHref: '/focal/status/222' });
    const article = buildTweet({ userHandle: 'focal', statusHref: '/focal/status/222' });
    buildPhotoOverlay({
      article,
      galleryHtml: `
        <div role="list">
          <div role="listitem"><img src="https://pbs.twimg.com/media/AAA?format=jpg" alt=""></div>
          <div role="listitem"></div>
        </div>
      `
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('\n\n📷 1 image\n🎬 1 video\n\n');
  });

  it('counts a video in the photo overlay gallery', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ userHandle: 'focal', statusHref: '/focal/status/222' });
    buildPhotoOverlay({
      article,
      galleryHtml: '<video poster="https://pbs.twimg.com/media/VIDEO?format=webp&amp;name=medium"></video>'
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('🎬 1 video');
  });

  it('uses article media for overlay replies instead of the gallery', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ userHandle: 'focal', statusHref: '/focal/status/222' });
    const reply = buildTweet({ media: true, userHandle: 'reply', statusHref: '/reply/status/333' });
    buildPhotoOverlay({
      article,
      reply,
      galleryHtml: '<img src="https://pbs.twimg.com/media/AAA?format=jpg" alt="">'
    });
    api.fire(reply);
    await clickCopy(reply.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('📷 1 image');
  });

  it('reads the reply parent and media from a legacy reply overlay', async () => {
    const api = await loadShareTweetCopy();
    const background = buildLegacyTweet({
      userName: 'Focal User',
      userHandle: 'focal',
      statusHref: '/focal/status/222',
      media: 'image'
    });
    const parent = buildLegacyTweet({
      userName: 'Parent User',
      userHandle: 'parent',
      statusHref: '/parent/status/111',
      textHtml: 'Parent birthday',
      media: 'image'
    });
    const focal = buildLegacyTweet({
      userName: 'Focal User',
      userHandle: 'focal',
      statusHref: '/focal/status/222',
      textHtml: 'Focal reply'
    });
    const overlay = buildPhotoOverlay({ article: focal, parent });
    const dialogArticles = [...overlay.dialog.querySelectorAll('article')];
    expect(dialogArticles[0]).toBe(parent);
    expect(dialogArticles[1]).toBe(focal);
    window.history.replaceState({}, '', `${window.location.origin}/focal/status/222/photo/1`);
    api.fire(focal);
    const button = focal.querySelector('.copy-tweet-button');
    expect(button.parentElement.querySelector('[data-testid="caret"]')).not.toBeNull();
    await clickCopy(button);

    expect(api.copiedText()).toContain('Parent User (@parent)');
    expect(api.copiedText()).toContain('Parent birthday');
    expect(api.copiedText()).toContain('↩️ Focal User (@focal)');
    expect(api.copiedText()).toContain('📷 1 image');
    expect(api.copiedText()).not.toContain('📷 2 images');
    expect(background.isConnected).toBe(true);
  });

  it('formats each media type with pluralization on its own line', async () => {
    const api = await loadShareTweetCopy();
    const cases = [
      [{ media: 'mixed', imageCount: 3, videoCount: 2 }, '📷 3 images\n🎬 2 videos'],
      [{ media: 'gif', gifCount: 2 }, '🎞️ 2 GIFs'],
      [{ media: 'link', linkCount: 2 }, '🔗 2 links']
    ];
    for (const [options, expected] of cases) {
      await clickCopy(await openTweet(api, options));
      expect(api.copiedText()).toContain(expected);
    }
  });

  it('counts Tailwind-style external card blocks without counting their thumbnails', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ textHtml: 'Link block' });
    article.querySelector('[class*="@container/post"]').insertAdjacentHTML('beforeend', `
      <a class="x-link border-normal bg-secondary relative block overflow-hidden rounded-md" href="https://t.co/card">
        <img src="https://pbs.twimg.com/card_img/CARD?format=jpg" alt="">
        <div>twitch.tv</div>
      </a>
      <button class="border-normal bg-secondary flex w-full overflow-hidden rounded-md border" type="button">
        <img src="https://pbs.twimg.com/card_img/CARD2?format=jpg" alt="">
        <div>youtube.com</div>
      </button>
    `);
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('🔗 2 links');
    expect(api.copiedText()).not.toContain('📷');
  });

  it('counts article-card blocks without counting their thumbnails', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({ textHtml: 'Article block' });
    article.querySelector('[class*="@container/post"]').insertAdjacentHTML('beforeend', `
      <a class="x-link group/article-card isolate block overflow-hidden border-normal rounded-md border" href="/thedankoe/status/123">
        <img src="https://pbs.twimg.com/card_img/ARTICLE?format=jpg" alt="">
        <div>Article headline</div>
      </a>
    `);
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('🔗 1 link');
    expect(api.copiedText()).not.toContain('📷');
  });

  it('counts video media through data-press-control', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { media: 'video' }));
    expect(api.copiedText()).toContain('🎬 1 video');
  });

  it('excludes media inside embedded tweets but counts the main tweet media', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { media: true, embeddedMedia: true }));
    expect(api.copiedText()).toContain('📷 1 image');
    expect(api.copiedText()).not.toContain('2 images');
  });

  it('counts its own media when the tweet itself is inside an embedded frame', async () => {
    const api = await loadShareTweetCopy();
    const frame = document.createElement('div');
    frame.dataset.slot = 'embedded-tweet-frame';
    document.querySelector('[data-navigation-stop]').appendChild(frame);
    const article = buildTweet({ media: true });
    frame.appendChild(article);
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).toContain('📷 1 image');
  });

  it('falls back to default templates for empty template settings', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_USER_TEMPLATE: '', ENV_SHIFT_TEMPLATE: '' }
    });
    const button = await openTweet(api);
    await clickCopy(button);
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(api.copiedText()).toContain('Hello');

    await clickCopy(button, { shift: true });
    expect(api.copiedText()).toBe('https://x.com/testuser/status/1234567890');
  });

  it('falls back to the default template when USER_TEMPLATE is not a string', async () => {
    const api = await loadShareTweetCopy({ settings: { ENV_USER_TEMPLATE: 42 } });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(api.errors()).toEqual([]);
  });

  it('logs copied text only outside PROD mode', async () => {
    const prod = await loadShareTweetCopy();
    await clickCopy(await openTweet(prod));
    expect(prod.logs()).toEqual([]);
    cleanupShareTweetCopy();

    const dev = await loadShareTweetCopy({ settings: { ENV_MODE: 'DEV' } });
    await clickCopy(await openTweet(dev));
    expect(dev.logs().some(call => call.includes('Tweet copied to clipboard:'))).toBe(true);
    expect(dev.logs().some(call => call.some(arg => String(arg).includes('Test User (@testuser)')))).toBe(true);
  });

  it('does not create a button when no name container is present', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet();
    article.querySelector('.\\@container\\/post').remove();
    api.fire(article);
    expect(article.querySelector('.copy-tweet-button')).toBeNull();
    expect(api.errors()).toEqual([]);
  });

  it('honors a custom USER_TEMPLATE from GM_getValue', async () => {
    const api = await loadShareTweetCopy({ settings: { ENV_USER_TEMPLATE: '{{userId}} :: {{link}}' } });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toBe('@testuser :: https://x.com/testuser/status/1234567890');
  });

  it('supports conditional template sections with exact whitespace', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_USER_TEMPLATE: '  {{#quote}}<{{quote}}>{{/quote}}{{username}}  \n\n\n'
      }
    });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toBe('  Test User  \n\n\n');
  });

  it('omits empty template sections without leaving separators', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_USER_TEMPLATE: 'A{{#quote}}Q{{/quote}}B'
      }
    });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toBe('AB');
  });

  it('keeps legacy compact whitespace for templates without sections', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_USER_TEMPLATE: '{{quote}}\n\n\n{{username}}'
      }
    });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toBe('Test User');
  });

  it('preserves intentional template boundary whitespace', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_USER_TEMPLATE: '  {{username}}  \n\n\n'
      }
    });
    await clickCopy(await openTweet(api));
    expect(api.copiedText()).toBe('  Test User  \n\n\n');
  });

  it('uses the link-only template for a Shift-click copy', async () => {
    const api = await loadShareTweetCopy({ settings: { ENV_LINK_HOST: 'vxtwitter.com' } });
    const button = await openTweet(api, {
      statusHref: '/testuser/status/123?s=20',
      media: true
    });
    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: true }));
    expect(button.querySelector('.tooltip').getAttribute('data-text-end')).toBe('Shift copied');
    await clickCopy(button, { shift: true });
    expect(api.copiedText()).toBe('https://vxtwitter.com/testuser/status/123');
    expect(button.querySelector('.tooltip').getAttribute('data-text-end')).toBe('Shift copied');

    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(button.querySelector('.tooltip').getAttribute('data-text-end')).toBe('Copied');
    await clickCopy(button);
    expect(api.copiedText()).toContain('Test User (@testuser)');
    expect(button.querySelector('.tooltip').getAttribute('data-text-end')).toBe('Copied');
  });

  it('supports custom Shift-click templates and the raw link placeholder', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_LINK_HOST: 'fxtwitter.com',
        ENV_SHIFT_TEMPLATE: '{{username}} | {{link}} | {{linkNoHost}}'
      }
    });
    const button = await openTweet(api, {
      statusHref: '/testuser/status/123',
      textHtml: 'Normal click text'
    });

    await clickCopy(button);
    expect(api.copiedText()).toContain('Normal click text');

    await clickCopy(button, { shift: true });
    expect(api.copiedText()).toBe(
      'Test User | https://fxtwitter.com/testuser/status/123 | https://x.com/testuser/status/123'
    );
  });

  it('makes the raw status link available to normal templates', async () => {
    const api = await loadShareTweetCopy({
      settings: {
        ENV_LINK_HOST: 'unfurlx.com',
        ENV_USER_TEMPLATE: '{{linkNoHost}} :: {{link}}'
      }
    });
    await clickCopy(await openTweet(api, { statusHref: '/testuser/status/123' }));
    expect(api.copiedText()).toBe(
      'https://x.com/testuser/status/123 :: https://unfurlx.com/testuser/status/123'
    );
  });

  it('finds username and user ID in a single query per tweet', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_USER_TEMPLATE: '{{username}} ({{userId}}) {{username}} {{userId}}' }
    });
    const article = buildTweet();
    api.fire(article);
    const button = article.querySelector('.copy-tweet-button');
    const original = Element.prototype.querySelectorAll;
    let userLinkQueries = 0;
    Element.prototype.querySelectorAll = function (selector, ...args) {
      if (String(selector).includes('a[href^="/"]')) userLinkQueries += 1;
      return original.call(this, selector, ...args);
    };
    try {
      await clickCopy(button);
    } finally {
      Element.prototype.querySelectorAll = original;
    }
    expect(userLinkQueries).toBe(1);
    expect(api.copiedText()).toBe('Test User (@testuser) Test User @testuser');
  });

  it.each([
    ['vxtwitter.com', 'https://vxtwitter.com/testuser/status/123'],
    ['https://fxtwitter.com/', 'https://fxtwitter.com/testuser/status/123'],
    ['unfurlx.com', 'https://unfurlx.com/testuser/status/123']
  ])('replaces the canonical status host with %s', async (linkHost, expected) => {
    const api = await loadShareTweetCopy({ settings: { ENV_LINK_HOST: linkHost } });
    await clickCopy(await openTweet(api, { statusHref: '/testuser/status/123?s=20' }));
    expect(api.copiedText().trimEnd().split('\n').at(-1)).toBe(expected);
  });

  it('falls back to the original host for an invalid link host', async () => {
    const api = await loadShareTweetCopy({ settings: { ENV_LINK_HOST: 'not a valid host' } });
    await clickCopy(await openTweet(api, { statusHref: '/testuser/status/123' }));
    expect(api.copiedText().trimEnd().split('\n').at(-1)).toBe('https://x.com/testuser/status/123');
  });

  it('rejects external status lookalike links', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet({
      statusHref: null,
      textHtml: '<a target="_blank" href="https://evil.example/status/999">status lookalike</a>'
    });
    api.fire(article);
    await clickCopy(article.querySelector('.copy-tweet-button'));
    expect(api.copiedText()).not.toContain('evil.example');
  });

  it('never emits undefined placeholders when the status link is missing', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { statusHref: null }));
    expect(api.copiedText()).not.toContain('undefined');
    expect(api.copiedText()).toContain('Test User (@testuser)');
  });

  it('keeps copying when the name container disappears after button insertion', async () => {
    const api = await loadShareTweetCopy();
    const button = await openTweet(api);
    button.parentElement.remove();
    await clickCopy(button);
    expect(api.copiedText()).toContain('Hello');
  });

  it('normalizes status links with query strings, photo paths and history', async () => {
    const api = await loadShareTweetCopy();
    for (const href of [
      '/u/status/999',
      '/u/status/999?s=20',
      '/u/status/999/photo/1',
      '/u/status/999/history'
    ]) {
      await clickCopy(await openTweet(api, { statusHref: href }));
      expect(api.copiedText().trimEnd().split('\n').at(-1)).toBe('https://x.com/u/status/999');
    }
  });

  it('uses a link title when present and keeps its text when absent', async () => {
    const api = await loadShareTweetCopy();

    await clickCopy(await openTweet(api, {
      textHtml: 'See <a target="_blank" href="https://example.com/a">https://example.com/a</a>'
    }));
    expect(api.copiedText()).toContain('See https://example.com/a');

    await clickCopy(await openTweet(api, {
      textHtml: '<a target="_blank" title="https://expanded.example/full" href="https://t.co/a">t.co/a…</a>'
    }));
    expect(api.copiedText()).toContain('https://expanded.example/full');

    await clickCopy(await openTweet(api, {
      textHtml: '<a target="_blank" href="https://t.co/b">youtube.com/shorts/foo…</a>'
    }));
    expect(api.copiedText()).toContain('youtube.com/shorts/foo');
    expect(api.copiedText()).not.toContain('foo…');
  });

  it('converts every br into a newline and keeps the font separation', async () => {
    const api = await loadShareTweetCopy();
    const cases = [
      ['Alpha<br>Beta', 'Alpha\nBeta'],
      ['Alpha<br><br>Beta', 'Alpha\n\nBeta'],
      ['Alpha<br><font>Beta</font>', 'Alpha\n\nBeta'],
      ['Alpha<br class="x">Beta', 'Alpha\nBeta'],
      ['Alpha<BR>Beta', 'Alpha\nBeta']
    ];
    for (const [textHtml, expected] of cases) {
      await clickCopy(await openTweet(api, { textHtml }));
      expect(api.copiedText()).toContain(expected);
    }
  });

  it('counts keycap emoji as two characters', async () => {
    const api = await loadShareTweetCopy();
    for (const keycap of ['1️⃣', '#️⃣', '*️⃣']) {
      await clickCopy(await openTweet(api, { textHtml: keycap.repeat(220) }));
      expect(api.copiedText()).not.toContain('…');
      await clickCopy(await openTweet(api, { textHtml: keycap.repeat(221) }));
      expect(api.copiedText()).toContain('…');
    }
    await clickCopy(await openTweet(api, { textHtml: '1'.repeat(440) }));
    expect(api.copiedText()).not.toContain('…');
  });

  it('applies twitter-text weights at the 440-character boundary', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { textHtml: 'a'.repeat(440) }));
    expect(api.copiedText()).not.toContain('…');

    await clickCopy(await openTweet(api, { textHtml: 'a'.repeat(441) }));
    expect(api.copiedText()).toContain('…');

    await clickCopy(await openTweet(api, { textHtml: '😀'.repeat(220) }));
    expect(api.copiedText()).not.toContain('…');

    await clickCopy(await openTweet(api, { textHtml: '😀'.repeat(221) }));
    expect(api.copiedText()).toContain('…');
  });

  it('honors configured weight and line limits', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_MAX_TWEET_WEIGHT: 10, ENV_MAX_TWEET_LINES: 2 }
    });
    await clickCopy(await openTweet(api, { textHtml: 'abcdefghijklmnop' }));
    expect(api.copiedText()).toContain('…');

    await clickCopy(await openTweet(api, { textHtml: 'one\ntwo\nthree' }));
    expect(api.copiedText()).toContain('two…');
    expect(api.copiedText()).not.toContain('three');
  });

  it('treats negative limits as no limit', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_MAX_TWEET_WEIGHT: -1, ENV_MAX_TWEET_LINES: '-5' }
    });
    const text = `${'a'.repeat(500)}\n${Array.from({ length: 20 }, (_, index) => `line${index + 1}`).join('\n')}`;
    await clickCopy(await openTweet(api, { textHtml: text }));
    expect(api.copiedText()).not.toContain('…');
    expect(api.copiedText()).toContain('line20');
  });

  it.each([
    { label: 'zero', weight: 0, lines: '0' },
    { label: 'invalid', weight: 'Infinity', lines: 'abc' }
  ])('treats $label limits as defaults', async ({ weight, lines }) => {
    const api = await loadShareTweetCopy({
      settings: { ENV_MAX_TWEET_WEIGHT: weight, ENV_MAX_TWEET_LINES: lines }
    });
    await clickCopy(await openTweet(api, { textHtml: 'a'.repeat(441) }));
    expect(api.copiedText()).toContain('…');

    const text = Array.from({ length: 16 }, (_, index) => `line${index + 1}`).join('\n');
    await clickCopy(await openTweet(api, { textHtml: text }));
    expect(api.copiedText()).toContain('line15…');
  });

  it('counts a URL as 23 characters regardless of its literal length', async () => {
    const api = await loadShareTweetCopy();
    const url = 'https://example.com/abcdefgh';
    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} ${url}` }));
    expect(api.copiedText()).not.toContain('…');

    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(417)} ${url}` }));
    expect(api.copiedText()).toContain('…');
  });

  it('counts punctuation after a URL at its own weight', async () => {
    const api = await loadShareTweetCopy();
    const url = 'https://example.com/abcdefgh';
    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} ${url}` }));
    expect(api.copiedText()).not.toContain('…');

    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} ${url}.` }));
    expect(api.copiedText()).toContain('…');

    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(415)} ${url}。` }));
    expect(api.copiedText()).toContain('…');

    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} ${url}؟` }));
    expect(api.copiedText()).toContain('…');

    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} ${url}।` }));
    expect(api.copiedText()).toContain('…');
  });

  it('cuts at non-Latin sentence endings', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_MAX_TWEET_WEIGHT: 15, ENV_MAX_TWEET_LINES: 10 }
    });
    for (const [textHtml, expected] of [
      ['aaaa bbbb؟cccc dddd', 'aaaa bbbb؟…'],
      ['aaaa bbbb।cccc dddd', 'aaaa bbbb।…']
    ]) {
      await clickCopy(await openTweet(api, { textHtml }));
      expect(api.copiedText()).toContain(expected);
    }
  });

  it('floors fractional configured limits', async () => {
    const api = await loadShareTweetCopy({
      settings: { ENV_MAX_TWEET_WEIGHT: 10.9, ENV_MAX_TWEET_LINES: 2.9 }
    });
    await clickCopy(await openTweet(api, { textHtml: 'one\ntwo\nthree' }));
    expect(api.errors()).toEqual([]);
    expect(api.copiedText()).toContain('two…');
    expect(api.copiedText()).not.toContain('three');
  });

  it('falls back to code points when Intl.Segmenter is unavailable', async () => {
    const original = Intl.Segmenter;
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true, writable: true });
    try {
      const api = await loadShareTweetCopy();
      await clickCopy(await openTweet(api, { textHtml: 'hello 世界' }));
      expect(api.errors()).toEqual([]);
      expect(api.copiedText()).toContain('hello 世界');
    } finally {
      Object.defineProperty(Intl, 'Segmenter', { value: original, configurable: true, writable: true });
    }
  });

  it('counts CJK text directly after a URL at its own weight', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, { textHtml: `${'a'.repeat(416)} https://t.co/abc中文` }));
    expect(api.copiedText()).toContain('…');
    expect(api.copiedText()).toContain('abc');
  });

  it('keeps only 15 non-empty lines', async () => {
    const api = await loadShareTweetCopy();
    const textHtml = Array.from({ length: 16 }, (_, index) => `line${index + 1}`).join('\n');
    await clickCopy(await openTweet(api, { textHtml }));
    expect(api.copiedText()).toContain('line15…');
    expect(api.copiedText()).not.toContain('line16');
  });

  it('adds an ellipsis when X folds the text behind Show more', async () => {
    const api = await loadShareTweetCopy();
    await clickCopy(await openTweet(api, {
      textHtml: 'Short <button type="button">Show more</button>'
    }));
    expect(api.copiedText()).toContain('Short…');
  });

  it('creates one tooltip per button with no arrow and above placement', async () => {
    const api = await loadShareTweetCopy();
    const article = buildTweet();
    api.fire(article);
    const button = article.querySelector('.copy-tweet-button');
    const tooltip = button.querySelector('.tooltip');
    expect(tooltip).not.toBeNull();
    expect(button.querySelectorAll('.tooltip')).toHaveLength(1);
    expect(document.querySelectorAll('.copy-tweet-tooltip')).toHaveLength(0);
    expect(tooltip.dataset.textInitial).toBe('Copy to clipboard');
    expect(tooltip.dataset.textEnd).toBe('Copied');
    expect(tooltip.dataset.textFailed).toBe('Copy failed, open the console for details!');

    const css = api.styles.join('\n');
    const tooltipRule = cssRule(css, '.copy-tweet-button .tooltip');
    for (const declaration of [
      'box-sizing: border-box;',
      'position: absolute;',
      'bottom: calc(100% + var(--tooltip-offset));',
      'transform: translateX(calc(-50% + var(--tooltip-shift)));',
      'width: max-content;',
      'white-space: normal;',
      'overflow-wrap: anywhere;',
      'max-width: calc(100vw - var(--tooltip-offset) - var(--tooltip-offset));',
      'transition: opacity var(--tooltip-transition-duration) ease;'
    ]) {
      expect(tooltipRule, `tooltip rule should contain ${declaration}`).toContain(declaration);
    }
    expect(tooltipRule).not.toContain('white-space: nowrap;');

    const belowRule = cssRule(css, '.copy-tweet-button .tooltip.is-below');
    expect(belowRule).toContain('bottom: auto;');
    expect(belowRule).toContain('top: calc(100% + var(--tooltip-offset));');

    expect(css).toMatch(/\.copy-tweet-button:focus:not\(:focus-visible\) \.tooltip\s*,\s*\.copy-tweet-button\.copy-failed \.tooltip\s*\{[^}]*transition:\s*none;/);
    expect(css).toMatch(/\.copy-tweet-button\.copy-failed:focus:not\(:focus-visible\) \.tooltip::before\s*\{[^}]*content:\s*attr\(data-text-failed\);/);
    expect(css).not.toContain('::after');
    expect(css).toMatch(/\.copy-tweet-button \.checkmark\s*,\s*\.copy-tweet-button \.failedmark\s*\{[^}]*display:\s*none;/);
    expect(css).not.toMatch(/(^|\n)\s*\.checkmark\s*,\s*\.failedmark\s*\{/);
  });

  it('flips the tooltip below near the viewport top and clamps it horizontally', async () => {
    const api = await loadShareTweetCopy();
    const button = await openTweet(api);
    const tooltip = button.querySelector('.tooltip');
    stubTooltipRects([tooltip]);
    const hover = () => button.dispatchEvent(new MouseEvent('mouseenter'));

    stubButtonRect(button, { top: 200, left: 400 });
    hover();
    expect(tooltip.classList.contains('is-below')).toBe(false);
    expect(tooltip.style.getPropertyValue('--tooltip-shift')).toBe('0px');

    stubButtonRect(button, { top: 4, left: 400 });
    hover();
    expect(tooltip.classList.contains('is-below')).toBe(true);

    stubButtonRect(button, { top: 200, left: 0 });
    hover();
    expect(tooltip.style.getPropertyValue('--tooltip-shift')).toBe('86px');

    stubButtonRect(button, { top: 200, left: window.innerWidth });
    hover();
    expect(Number.parseFloat(tooltip.style.getPropertyValue('--tooltip-shift'))).toBeLessThanOrEqual(0);
  });

  it('gives every tweet its own tooltip so copied and hovered tooltips coexist', async () => {
    const api = await loadShareTweetCopy();
    const first = await openTweet(api);
    const second = await openTweet(api);
    expect(first.querySelector('.tooltip')).not.toBe(second.querySelector('.tooltip'));
    second.dispatchEvent(new MouseEvent('mouseenter'));
    await clickCopy(first);
    expect(first.querySelector('.tooltip').dataset.textEnd).toBe('Copied');
    expect(second.querySelector('.tooltip').dataset.textInitial).toBe('Copy to clipboard');
  });

  it('marks the clicked button failed on clipboard rejection and clears it on retry', async () => {
    const api = await loadShareTweetCopy({ failClipboard: true });
    const button = await openTweet(api);

    await clickCopy(button);
    expect(button.classList.contains('copy-failed')).toBe(true);

    api.setFailClipboard(false);
    await clickCopy(button);
    expect(button.classList.contains('copy-failed')).toBe(false);
  });
});
