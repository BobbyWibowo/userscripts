/**
 * Reusable harness for `src/share-tweet-copy.user.js`.
 *
 * The userscript is an IIFE with no exports: GM APIs and the @require `sentinel`
 * global are stubbed before importing it with `vi.resetModules()`. Tests drive
 * it through the captured sentinel callbacks and the fixture DOM, and assert
 * copied text from the stubbed clipboard — never private script state.
 */
import { vi } from 'vitest';

const SCRIPT_SPECIFIER = '../../src/share-tweet-copy.user.js';

let sentinelCallbacks = [];
let clipboardWrite = null;
let consoleSpies = [];
let capturedListeners = [];
let menuCommands = [];

const captureListeners = () => {
  const originalWindowAdd = window.addEventListener;
  const originalDocumentAdd = document.addEventListener;
  const wrap = (target, original) => (type, listener, options) => {
    capturedListeners.push([target, type, listener, options]);
    return original.call(target, type, listener, options);
  };
  window.addEventListener = wrap(window, originalWindowAdd);
  document.addEventListener = wrap(document, originalDocumentAdd);
  return () => {
    window.addEventListener = originalWindowAdd;
    document.addEventListener = originalDocumentAdd;
  };
};

export const loadShareTweetCopy = async ({ settings = {}, failClipboard = false, beforeImport = null } = {}) => {
  const base = document.createElement('base');
  base.href = 'https://x.com/';
  document.head.appendChild(base);
  document.body.innerHTML = '<div data-navigation-stop></div>';
  sentinelCallbacks = [];
  capturedListeners = [];
  menuCommands = [];
  const styles = [];
  clipboardWrite = vi.fn(text => failClipboard
    ? Promise.reject(new Error('copy failed'))
    : Promise.resolve(text));

  globalThis.GM_addStyle = css => styles.push(css);
  globalThis.GM_getValue = (key, fallback) => Object.hasOwn(settings, key) ? settings[key] : fallback;
  globalThis.GM_registerMenuCommand = (label, callback) => {
    menuCommands.push({ label, callback });
    return menuCommands.length;
  };
  globalThis.GM_setValue = (key, value) => {
    settings[key] = value;
  };
  globalThis.sentinel = {
    on: (selector, callback) => {
      sentinelCallbacks.push({ selector, callback });
    }
  };
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: clipboardWrite },
    configurable: true
  });
  consoleSpies = [
    vi.spyOn(console, 'log').mockImplementation(() => {}),
    vi.spyOn(console, 'error').mockImplementation(() => {})
  ];

  const restoreListeners = captureListeners();
  if (beforeImport) beforeImport();
  vi.resetModules();
  try {
    await import(SCRIPT_SPECIFIER);
  } finally {
    restoreListeners();
  }

  return {
    styles,
    copiedText: () => clipboardWrite.mock.calls.at(-1)?.[0] ?? '',
    logs: () => consoleSpies[0].mock.calls,
    errors: () => consoleSpies[1].mock.calls,
    setFailClipboard: value => { failClipboard = value; },
    selectors: () => sentinelCallbacks.map(entry => entry.selector),
    menuCommands: () => menuCommands,
    fire: article => sentinelCallbacks.forEach(entry => entry.callback(article))
  };
};

export const cleanupShareTweetCopy = () => {
  for (const [target, type, listener, options] of capturedListeners) {
    target.removeEventListener(type, listener, options);
  }
  capturedListeners = [];
  for (const spy of consoleSpies) spy.mockRestore();
  consoleSpies = [];
  document.body.innerHTML = '';
  document.querySelectorAll('base').forEach(element => element.remove());
  window.history.replaceState({}, '', `${window.location.origin}/`);
  Object.defineProperty(window, 'scrollX', { value: 0, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  delete globalThis.GM_addStyle;
  delete globalThis.GM_getValue;
  delete globalThis.GM_registerMenuCommand;
  delete globalThis.GM_setValue;
  delete globalThis.sentinel;
  delete globalThis.UserscriptSettings;
};

/**
 * Compact fixture mirroring the current live layouts: timeline
 * (`@container/post` row) and status page (`flex-col` variant).
 * The avatar, display name, handle, and timestamp share one header row; the
 * avatar anchor is inside the post container and is not wrapped in
 * `[data-post-avatar]`. The tweet text is a direct child of the
 * `base-ui-*` name column so the `:nth-child(1 of div.text-primary)` selector
 * matches, and the copy button lands in the trailing actions container next to
 * the timestamp link.
 */
export const buildTweet = ({
  textHtml = 'Hello',
  statusHref = '/testuser/status/1234567890',
  media = false,
  embeddedMedia = false,
  layout = 'timeline',
  userName = 'Test User',
  userHandle = 'testuser',
  nameHtml = null,
  avatarWrapper = true,
  includeHandle = true,
  repostBanner = false,
  imageCount = 1,
  videoCount = 1,
  gifCount = 1,
  linkCount = 1
} = {}) => {
  const article = document.createElement('article');
  article.className = 'flex flex-col gap-1';
  const containerClass = layout === 'status'
    ? '@container/post flex flex-col gap-2'
    : '@container/post flex items-start justify-between gap-2';
  const actionsClass = layout === 'status'
    ? '-me-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap'
    : '-me-[5px] flex shrink-0 items-center gap-1 whitespace-nowrap';
  const statusPath = statusHref || '/testuser/status/1234567890';
  const profileHref = `/${userHandle}`;
  const avatarMarkup = avatarWrapper
    ? `<div class="x-avatar rounded-full size-10"><img alt="@${userHandle}" class="size-full object-cover"></div>`
    : `<img alt="@${userHandle}" class="size-full object-cover">`;
  const videoMarkup = Array.from({ length: videoCount }, (_, index) => `
    <div class="flex flex-col gap-3 empty:hidden"><div class="relative overflow-hidden after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:border after:border-normal rounded-md"><div class="w-full" data-press-control="" style="aspect-ratio: 0.75 / 1;"><div class="relative isolate z-0 flex aspect-video h-full w-full overflow-hidden bg-black tabular-nums"><video height="100%" width="100%" poster="https://pbs.twimg.com/media/VIDEO${index + 1}?format=webp&amp;name=medium" playsinline="" class="h-full w-full object-cover"></video></div></div></div></div>`).join('');
  const gifMarkup = Array.from({ length: gifCount }, (_, index) => `
    <div class="flex flex-col gap-3 empty:hidden"><div class="relative overflow-hidden rounded-md"><video muted playsinline loop poster="https://pbs.twimg.com/tweet_video_thumb/GIF${index + 1}?format=jpg&amp;name=medium"></video></div></div>`).join('');
  const imageMarkup = `<div class="flex flex-col gap-3 empty:hidden">${Array.from({ length: imageCount }, (_, index) => `
    <div class="relative overflow-hidden rounded-md"><a class="x-link block h-full w-full cursor-zoom-in" aria-label="Image" data-engagement-action="media" href="${statusPath}/photo/${index + 1}"><img src="https://pbs.twimg.com/media/IMAGE${index + 1}?format=jpg" alt="" class="w-full"></a></div>`).join('')}</div>`;
  const linkCardMarkup = Array.from({ length: linkCount }, (_, index) => `
    <div class="flex flex-col gap-3 empty:hidden"><div data-testid="card.wrapper"><a href="https://example.com/link${index + 1}"><img src="https://pbs.twimg.com/card_img/EXAMPLE${index + 1}?format=jpg" alt=""><span>Example link</span></a></div></div>`).join('');
  const mediaMarkup = media === 'link'
    ? linkCardMarkup
    : media === 'gif'
      ? gifMarkup
      : media === 'mixed'
        ? `${videoMarkup}${imageMarkup}`
        : media === 'video' && !embeddedMedia
          ? videoMarkup
          : media || embeddedMedia
            ? imageMarkup
            : '';
  article.innerHTML = `
    ${statusHref ? `<a aria-hidden="true" class="absolute inset-0 pointer-events-none" href="${statusHref}" tabindex="-1"></a>` : ''}
    <div class="flex flex-col">
      <div class="${containerClass}">
        <div class="flex flex-col items-start min-w-0" id="base-ui-name">
          ${repostBanner ? '<a class="x-link text-body text-secondary" href="/reposter">You reposted</a>' : ''}
          <div class="flex items-center gap-1 min-w-0">
            <div class="relative z-10 shrink-0">
              <a class="x-link max-w-full rounded-none" href="${profileHref}">${avatarMarkup}</a>
            </div>
            <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">
              <a class="x-link max-w-full" href="${profileHref}"><div class="max-w-full text-body font-bold text-primary block truncate min-w-0" dir="auto">${nameHtml ?? userName}</div></a>
            </span>
            ${includeHandle
              ? `<span class="flex max-w-full min-w-0 items-center gap-2 text-body text-secondary">
                  <a class="x-link max-w-full" href="${profileHref}">@${userHandle}</a>
                </span>`
              : ''}
          </div>
          <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap wrap-anywhere" dir="auto"><span class="max-w-full text-[length:inherit] font-[weight:inherit] text-[color:inherit]">${textHtml}</span></div>
        </div>
        <div class="${actionsClass}">
          ${statusHref ? `<span class="inline-flex w-fit shrink-0 whitespace-nowrap"><a class="x-link text-body text-secondary" href="${statusHref}">Nov 22</a></span>` : ''}
        </div>
      </div>
    </div>
    ${mediaMarkup}
    ${embeddedMedia ? `<div data-slot="embedded-tweet-frame"><article>${mediaMarkup}</article></div>` : ''}
  `;
  document.querySelector('[data-navigation-stop]').appendChild(article);
  return article;
};

/**
 * Builds the compact quoted-tweet card shape: no interaction row, author header
 * with a status link, quote text, optional media. Wrap it in
 * `div[data-slot="embedded-tweet-frame"]` when embedding it in another tweet.
 */
export const buildQuotedTweet = ({
  userName = 'Quoted User',
  userHandle = 'quoted',
  textHtml = 'Quoted text',
  statusHref = '/quoted/status/987654321',
  media = false,
  linkedIdentity = true
} = {}) => {
  const article = document.createElement('article');
  const profileHref = `/${userHandle}`;
  const mediaMarkup = media
    ? `<div class="flex flex-col gap-3 empty:hidden"><div class="relative overflow-hidden rounded-md"><a class="x-link block h-full w-full cursor-zoom-in" data-engagement-action="media" href="${statusHref}/photo/1"><img alt="" class="w-full"></a></div></div>`
    : '';
  const avatarMarkup = `<div class="x-avatar rounded-[10%] size-6"><img alt="@${userHandle}" class="size-full object-cover"></div>`;
  const nameMarkup = `<div class="max-w-full text-body font-semibold text-primary block truncate min-w-0" dir="auto">${userName}</div>`;
  const handleMarkup = `<span class="max-w-full text-body font-normal text-secondary line-clamp-1 wrap-break-word w-fit" dir="ltr">@${userHandle}</span>`;
  const linked = markup => linkedIdentity
    ? `<a class="x-link max-w-full min-w-0" href="${profileHref}">${markup}</a>`
    : markup;
  const timestampMarkup = linkedIdentity
    ? `<a class="x-link text-body text-secondary inline-flex w-fit" href="${statusHref}">5h</a>`
    : '<span class="max-w-full text-body font-normal text-secondary inline-flex w-fit" data-base-ui-tooltip-trigger="">5h</span>';
  article.innerHTML = `
    <div class="flex flex-col gap-1 p-3">
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex min-w-0 items-center gap-1">
          <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
            <div class="flex min-w-0 items-center gap-1" data-anchor-to-hovered-child="">
              ${linked(avatarMarkup)}
              <div class="flex items-center gap-1 min-w-0">
                <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">${linked(nameMarkup)}</span>
                <span class="flex max-w-full min-w-0 items-center gap-2">${linked(handleMarkup)}</span>
              </div>
            </div>
          </div>
          <span class="inline-flex w-fit shrink-0 whitespace-nowrap">
            ${timestampMarkup}
          </span>
        </div>
        <div class="max-w-full text-body font-normal text-primary line-clamp-5 whitespace-pre-wrap wrap-anywhere" dir="auto">${textHtml}</div>
      </div>
    </div>
    ${mediaMarkup}
  `;
  return article;
};

/**
 * Builds the legacy React Native Web quote card. It is a role=link container
 * rather than an article, and carries its own User-Name and tweetText.
 * @param {Object} options
 * @returns {Element}
 */
export const buildLegacyQuotedCard = ({
  userName = 'Quoted User',
  userHandle = 'quoted',
  textHtml = 'Quoted text',
  statusHref = '/quoted/status/987654321',
  media = false
} = {}) => {
  const container = document.createElement('div');
  container.setAttribute('role', 'link');
  const profileHref = `/${userHandle}`;
  const mediaMarkup = media === 'image'
    ? `<div data-testid="tweetPhoto"><a href="${statusHref}/photo/1"><img src="https://pbs.twimg.com/media/QUOTED1?format=jpg" alt=""></a></div>`
    : media === 'video'
      ? '<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/amplify_video_thumb/QUOTED_VIDEO?format=jpg" alt=""><button data-testid="playButton">Play</button></div>'
      : '';
  container.innerHTML = `
    <div class="r-1udh08x">
      <div class="r-1iusvr4">
        <a href="${statusHref}"><div class="r-1p0dtai"><img src="https://pbs.twimg.com/profile_images/quoted.jpg" alt=""></div></a>
        <div data-testid="User-Name">
          <a href="${profileHref}"><span>${userName}</span></a>
          <a href="${profileHref}">@${userHandle}</a>
        </div>
        <div data-testid="tweetText"><span>${textHtml}</span></div>
        ${mediaMarkup}
      </div>
    </div>
  `;
  return container;
};

/**
 * Builds a legacy React Native Web tweet article and appends it to the fixture
 * root, or into the provided container.
 * @param {Object} options
 * @returns {Element}
 */
export const buildLegacyTweet = ({
  textHtml = 'Legacy text',
  statusHref = '/legacy/status/555',
  userName = 'Legacy User',
  userHandle = 'legacy',
  media = false,
  mediaCount = 1,
  quote = null,
  grok = true,
  showMore = false,
  container = null
} = {}) => {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.setAttribute('role', 'article');
  const profileHref = `/${userHandle}`;
  const mediaItem = index => media === 'image'
    ? `<div data-testid="tweetPhoto"><a href="${statusHref}/photo/${index + 1}"><img src="https://pbs.twimg.com/media/LEGACY${index + 1}?format=jpg" alt=""></a></div>`
    : media === 'video'
      ? `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/amplify_video_thumb/LEGACY_VIDEO${index + 1}?format=jpg" alt=""><button data-testid="playButton">Play</button></div>`
      : media === 'gif'
        ? `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/tweet_video_thumb/LEGACY_GIF${index + 1}?format=jpg" alt=""></div>`
        : '';
  const mediaMarkup = media === 'link'
    ? '<div data-testid="card.wrapper"><a href="https://example.com/legacy-link"><img src="https://pbs.twimg.com/card_img/LEGACY_CARD?format=jpg" alt=""><span>Legacy link</span></a></div>'
    : Array.from({ length: media ? mediaCount : 0 }, (_, index) => mediaItem(index)).join('');
  article.innerHTML = `
    <div class="r-1iusvr4">
      <a href="${profileHref}"><div class="r-1p0dtai"><img src="https://pbs.twimg.com/profile_images/legacy.jpg" alt=""></div></a>
      <div class="r-1wbh5a2">
        <div data-testid="User-Name">
          <a href="${profileHref}"><span>${userName}</span></a>
          <a href="${profileHref}">@${userHandle}</a>
        </div>
        <a href="${statusHref}"><time datetime="2026-01-01T00:00:00Z">1h</time></a>
      </div>
    </div>
    <div data-testid="tweetText"><span>${textHtml}</span></div>
    ${showMore ? '<button type="button" data-testid="tweet-text-show-more-link">Show more</button>' : ''}
    ${mediaMarkup}
    ${quote ?? ''}
    <div class="r-1kkk96v">
      ${grok ? '<button aria-label="Grok actions">Grok</button>' : ''}
      <button data-testid="caret">More</button>
    </div>
  `;
  (container ?? document.querySelector('[data-navigation-stop]')).appendChild(article);
  return article;
};

/**
 * Builds a legacy reply thread. No ul/ol is required on the legacy status page.
 * @param {Object} options
 * @returns {{parent: Element, focused: Element}}
 */
export const buildLegacyReplyThread = ({ parentText = 'Legacy parent', focusedText = 'Legacy reply' } = {}) => {
  const parent = buildLegacyTweet({
    textHtml: parentText,
    statusHref: '/legacy-parent/status/100',
    userHandle: 'legacy-parent'
  });
  const focused = buildLegacyTweet({
    textHtml: focusedText,
    statusHref: '/legacy-focused/status/200',
    userHandle: 'legacy-focused'
  });
  return { parent, focused };
};

/**
 * Builds a reply conversation list with a parent article followed by the focused
 * reply. The caller can prepend older ancestors to the returned list.
 * @param {Object} options
 * @param {Object} options.parentOptions - buildTweet options for the parent.
 * @param {Object} options.focusedOptions - buildTweet options for the focused reply.
 * @returns {{parent: Element, focused: Element, list: Element}}
 */
export const buildReplyThread = ({ parentOptions = {}, focusedOptions = {} } = {}) => {
  const wrapper = document.querySelector('[data-navigation-stop]');
  const list = document.createElement('ul');
  const append = article => {
    const item = document.createElement('li');
    item.appendChild(article);
    list.appendChild(item);
    return article;
  };
  const parent = append(buildTweet({
    userName: 'Parent User',
    userHandle: 'parent',
    textHtml: 'Parent text',
    statusHref: '/parent/status/111',
    ...parentOptions
  }));
  const focused = append(buildTweet({
    userName: 'Focused User',
    userHandle: 'focused',
    textHtml: 'Focused text',
    statusHref: '/focused/status/222',
    ...focusedOptions
  }));
  wrapper.appendChild(list);
  return { parent, focused, list };
};

/**
 * Wraps a focal article in the photo-overlay dialog shape: a gallery pane with
 * media outside any article plus a scrollable sidebar containing the article.
 * @param {Object} options
 * @param {string} options.galleryHtml - Gallery media markup.
 * @param {Element} options.article - Focal article.
 * @param {Element} [options.parent] - Optional parent article before the focal article.
 * @param {Element} [options.reply] - Optional reply article in the sidebar.
 * @returns {{dialog: Element, gallery: Element, sidebar: Element}}
 */
export const buildPhotoOverlay = ({ galleryHtml = '', article, parent = null, reply = null }) => {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  const content = document.createElement('div');
  content.className = 'flex min-h-0 grow';
  const gallery = document.createElement('div');
  gallery.className = 'relative flex min-w-0 flex-1 flex-col overflow-hidden @container';
  gallery.innerHTML = galleryHtml;
  const sidebar = document.createElement('div');
  sidebar.className = 'shrink-0 overflow-hidden w-[350px]';
  if (parent) sidebar.appendChild(parent);
  sidebar.appendChild(article);
  if (reply) sidebar.appendChild(reply);
  content.append(gallery, sidebar);
  dialog.appendChild(content);
  document.body.appendChild(dialog);
  return { dialog, gallery, sidebar };
};

export const clickCopy = async (button, { shift = false } = {}) => {
  if (shift) {
    button.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      shiftKey: true
    }));
  } else {
    button.click();
  }
  await new Promise(resolve => setTimeout(resolve, 0));
};

export const stubTooltipRects = (tooltips, widthOf = () => 180) => {
  for (const tooltip of tooltips) {
    tooltip.getBoundingClientRect = () => {
      const width = widthOf(tooltip);
      return { top: 0, bottom: 20, left: 0, right: width, width, height: 20 };
    };
  }
};

export const stubButtonRect = (button, { top = 200, left = 400 } = {}) => {
  button.getBoundingClientRect = () => ({ top, bottom: top + 24, left, right: left + 24, width: 24, height: 24 });
};
