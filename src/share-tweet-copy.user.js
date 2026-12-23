// ==UserScript==
// @name               Share Tweet Copy
// @name:zh-CN         推文复制分享
// @namespace          https://github.com/BobbyWibowo
// @version            1.1.10
// @description        Copy tweets on Twitter/X in a clean, quote-ready format for easy sharing.
// @description:zh-CN  一键复制 Twitter/X 推文为整洁、可直接引用的格式，方便分享。
// @author             GinWU, Bobby Wibowo
// @license            MIT
// @homepageURL        https://github.com/BobbyWibowo/userscripts
// @homepage           https://github.com/BobbyWibowo/userscripts
// @supportURL         https://github.com/BobbyWibowo/userscripts/issues
// @icon               https://www.google.com/s2/favicons?sz=64&domain=x.com
// @run-at             document-end
// @match              https://twitter.com/*
// @match              https://x.com/*
// @grant              GM_addStyle
// @grant              GM_getValue
// @grant              GM_registerMenuCommand
// @grant              GM_setValue
// @require            https://cdn.jsdelivr.net/npm/sentinel-js@0.0.7/dist/sentinel.min.js#sha256-S8rx06n8uSoJCmTdVlxdMN8x+vDYoC+++ssWvEj4M6s=
// @require            https://cdn.jsdelivr.net/gh/BobbyWibowo/userscripts@3420e75/src/lib/settings-panel.js#sha256=A1cfnH1qXsL3OXp7J23a+S2s0jboUQsbX6ETi2ooaFU=
// ==/UserScript==

/* global sentinel */

(function () {
  'use strict';

  /**
   * Change Log
   *
   * Version 1.1.10 (2026-12-23)
   *  - Show copy buttons on quoted tweets again, including text-only quotes.
   *  - Restore quoted author names, handles, and links in copied quote content.
   *
   * Version 1.1.9 (2026-12-14)
   *  - Add the Shift-click template setting and default it to the canonical status link.
   *  - Add the {{linkNoHost}} placeholder for a canonical status link without host replacement.
   *  - Show Shift clicks in the success tooltip before focus paints, avoiding a stale Copied label.
   *  - Treat empty template settings as invalid, prefill defaults in Settings, and avoid persisting unchanged defaults.
   *  - Align the shared settings-panel dependency with the metadata-aligned 0.1.12 revision.
   *
   * Version 1.1.8 (2026-12-13)
   *  - Report failed settings saves and resets instead of leaving the dialog unresolved.
   *  - Keep unsaved settings when the dialog is closed externally.
   *  - Avoid closing the Settings panel when a text selection ends on the backdrop.
   *
   * Version 1.1.7 (2026-12-12)
   *  - Explain every template placeholder and optional section directly in the Settings panel.
   *  - Use a monospace font for tweet limits and the template editor.
   *  - Add a Reload page button to the Settings panel.
   *
   * Version 1.1.6 (2026-12-12)
   *  - Update the Settings panel with the shared library's accessibility, focus, validation, and localization fixes.
   *
   * Version 1.1.5 (2026-12-11)
   *  - Add a Settings panel for mode, link host, tweet limits, and the output template.
   *  - Show a reload reminder after saving settings.
   *
   * Version 1.1.4 (2026-12-11)
   *  - Add the disabled-by-default ENV_LINK_HOST setting for replacing the canonical status-link host.
   *  - Accept hostnames or URLs and normalize output to HTTPS, including options such as vxtwitter.com, fxtwitter.com, and unfurlx.com.
   *  - Leave tweet-body, media, and link-card URLs unchanged; invalid or empty host settings fall back to the original X host.
   *
   * Version 1.1.3 (2026-12-07)
   *  - Add optional {{#key}}...{{/key}} template sections; missing sections are omitted together with their separators.
   *  - Preserve exact whitespace for templates using sections, including multiple blank lines and trailing newlines.
   *  - Keep compact spacing for templates without sections while preserving intentional leading/trailing whitespace.
   *  - Migrate the built-in template to sections.
   *
   * Version 1.1.2 (2026-12-03)
   *  - Remove X's trailing ellipsis from shortened external-link labels when expanding them for copied text.
   *  - Avoid treating unrelated legacy text buttons as Show more, so unfurled old-layout posts no longer gain a false trailing ellipsis.
   *
   * Version 1.1.1 (2026-12-03)
   *  - Prevent duplicate current-layout buttons by limiting legacy role=link handling to actual quote cards and keeping name-container lookup inside the owning article.
   *  - Cache per-tweet button state so re-rendered and recycled tweets are revalidated without repeated subtree scans.
   *  - Remove the forced layout read from legacy button placement and reject external lookalike status links while preserving relative X/Twitter URLs.
   *  - Anchor quoted-tweet buttons to the full header row in the history and likes-history layouts.
   *
   * Version 1.1.0 (2026-12-03)
   *  - Support the legacy X layout alongside the current layout, including tweet text, author identity, quote cards, media types, link cards, replies, and photo-overlay galleries.
   *  - Add copy buttons to legacy tweets and quoted cards, inserting them into the Grok/More action group as soon as the caret renders without relying on generated CSS class names.
   *  - Handle legacy reply overlays: parse the immediately preceding parent article and count the focal post's gallery media instead of the parent or background post.
   *  - Detect the legacy Show more control outside tweetText so folded posts still end with an ellipsis.
   *
   * Version 1.0.5 (2026-12-03)
   *  - Resolve author identity from the status-link author and profile href, preserving emoji-only and @-prefixed display names; ignore avatars, tweet-body mentions, and quoted authors.
   *  - Add right-aligned copy buttons to quoted posts, with independent main and quoted buttons.
   *  - Report media by type (📷 images, 🎬 videos, 🎞️ GIFs, 🔗 links) with correct pluralization and one type per line; detect link cards and lazily rendered photo-overlay galleries.
   *  - Keep layout detection language-agnostic: standard carousel list roles, GIF poster paths, Intl.Segmenter sentence boundaries, and non-Latin URL/sentence punctuation.
   *  - Add quote and reply context blocks adapted from upstream behavior for the current X UI: immediate parent above the reply, an ↩️ marker, a quoted block below, and only the focused tweet's link.
   *  - Fix focused status-link selection when a quote card appears before the focused permalink.
   *  - Add copy buttons to already-rendered tweets on logged-out server-rendered status pages.
   *
   * Version 1.0.4 (2026-12-01)
   *  - Update selectors for X's renamed @container/post layout on the timeline and tweet detail pages.
   *
   * Version 1.0.3 (2026-11-25)
   *  - Keep X's layout selectors in one place, making future UI changes easier to maintain.
   *
   * Version 1.0.2 (2026-11-24)
   *  - Harden length handling: fractional limit values are rounded down, CJK text written directly after a link is counted correctly, and copying still works in browsers without Intl.Segmenter.
   *  - Use a single ellipsis character when text is cut off or folded by X.
   *
   * Version 1.0.1 (2026-11-23)
   *  - Make the tweet length and line limits configurable via ENV_MAX_TWEET_WEIGHT and ENV_MAX_TWEET_LINES; negative values disable a limit, and invalid values fall back to the defaults.
   *
   * Version 1.0.0 (2026-11-23) - changes in this fork:
   *  - Migrate tweet DOM handling to X's new @container/post-actions layout (timeline and status-page variants); replace the MutationObserver with a pinned remote Sentinel.js dependency.
   *  - Harden extraction: canonical status links (?s=20, /photo/1, /history), null-safe username and link handling, anchor-text fallback when a shortened link has no title, DOM-based <br> to newline conversion, and trailing punctuation after links counted at its own weight.
   *  - Rework the copy tooltip: remove the arrow, show it above the button (below when near the viewport top), keep it inside the viewport, and wrap long messages on narrow screens.
   *  - Count keycap emoji sequences (1️⃣, #️⃣, *️⃣) with X's weight-2 rule when measuring the 440-character budget.
   *  - Detect dark mode via the data-theme attribute.
   *
   * Version 0.1 (2023-12-13) until 0.4.8 (2026-10-03).
   *  - https://github.com/GinWU05/tampermonkey-user.js/blob/0b83ec73c5bfda120ec9007ad78a245101adae87/share-tweet-copy/script.user.js#L24-L128
   *
   */

  /**
   * Structural selectors for X's current markup, grouped by purpose so layout
   * changes only need fixing here. They are tagged for CSS syntax highlighting
   * and written as multi-line templates, with one alternative per line; the
   * helper below flattens them into valid selector lists at startup.
   */
  const normalizeSelector = selector => selector.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();

  const SELECTORS = {
    // Tweet articles watched by Sentinel; only these receive a copy button.
    TWEET: normalizeSelector(/*css*/`
      div[data-navigation-stop] article,
      div[data-slot="embedded-tweet-frame"] article,
      article[data-testid="tweet"],
      article[role="article"]
    `),

    // Insertion points in X's two post layouts (timeline and detail).
    NAME_CONTAINER: normalizeSelector(/*css*/`
      .\\@container\\/post:not(.flex-col) > div:nth-child(2),
      .\\@container\\/post div[id^="base-ui-"] + div
    `),

    // Author links; DOM order is drift-prone, so identity is selected by text
    // shape (raw @handle vs display name) and matching profile href.
    USER_LINKS: normalizeSelector(/*css*/`
      .\\@container\\/post a[href^="/"],
      [data-testid="User-Name"] a[href^="/"]
    `),

    // Tweet body text in both post layouts.
    TWEET_TEXT: normalizeSelector(/*css*/`
      .\\@container\\/post:not(.flex-col) ~ div.text-primary,
      .\\@container\\/post > div:first-child > :nth-child(1 of div.text-primary),
      [data-testid="tweetText"]
    `),

    // Quoted/embedded tweets and link-preview cards.
    EMBEDDED_FRAME: 'div[data-slot="embedded-tweet-frame"]',
    MEDIA_IMAGE: normalizeSelector(/*css*/`
      [data-engagement-action="media"],
      a[href*="/photo/"]
    `),
    LINK_CARD: normalizeSelector(/*css*/`
      a.group\\/article-card,
      [data-testid="card.wrapper"],
      a[class*="border-normal"][class*="bg-secondary"][class*="overflow-hidden"],
      button[class*="border-normal"][class*="bg-secondary"][class*="overflow-hidden"]
    `),

    // Shared structural selectors for the current and legacy layouts.
    ARTICLE: 'article, [role="article"]',
    CONVERSATION_LIST: 'ul, ol',
    DIALOG: '[role="dialog"]',
    STATUS_LINK: 'a[href*="/status/"]',
    PROFILE_LINK: 'a[href^="/"]',
    PHOTO_LINK: 'a[href*="/photo/"]',
    QUOTE_TEXT_FALLBACK: 'div.whitespace-pre-wrap',

    // Legacy X layout markers.
    LEGACY_TWEET: 'article[data-testid="tweet"]',
    LEGACY_USER_NAME: '[data-testid="User-Name"]',
    LEGACY_AVATAR: '[data-testid^="UserAvatar-Container-"]',
    LEGACY_QUOTE_CONTAINER: 'div[role="link"]',
    LEGACY_MEDIA_PHOTO: '[data-testid="tweetPhoto"]',
    LEGACY_PLAY_BUTTON: '[data-testid="playButton"]',
    LEGACY_MORE_BUTTON: 'button[data-testid="caret"]',
    LEGACY_SHOW_MORE: '[data-testid="tweet-text-show-more-link"]'
  };

  /**
   * Defines the styles for the copy button and its tooltip.
   * This includes support for dark mode and styling for various states like hover and focus.
   */
  const copyBtnStyle = /*css*/`
  .copy-tweet-button {
    --button-bg: #e5e6eb;
    --button-hover-bg: #d7dbe2;
    --button-text-color: #4e5969;
    --button-hover-text-color: #164de5;
    --button-border-radius: 6px;
    --button-diameter: 24px;
    --button-outline-width: 2px;
    --button-outline-color: #9f9f9f;
    --tooltip-bg: #333333;
    --tooltip-border-radius: 4px;
    --tooltip-font-family: sans-serif;
    --tooltip-font-size: 11px;
    --tooltip-text-color: #fff;
    --tooltip-padding-inline: 8px;
    --tooltip-padding-block: 4px;
    --tooltip-line-height: 12px;
    --tooltip-offset: 12px;
    --tooltip-shift: 0px;
    --tooltip-transition-duration: 0.15s;
  }

  html[data-theme="dark"] .copy-tweet-button {
    --button-bg: #353434;
    --button-hover-bg: #464646;
    --button-text-color: #ccc;
    --button-outline-color: #999;
    --button-hover-text-color: #8bb9fe;
    --tooltip-bg: #b2b2b2;
    --tooltip-text-color: #000;
  }

  .copy-tweet-button {
    box-sizing: border-box;
    width: var(--button-diameter);
    height: var(--button-diameter);
    border-radius: var(--button-border-radius);
    background-color: var(--button-bg);
    color: var(--button-text-color);
    border: none;
    cursor: pointer;
    position: relative;
    outline: var(--button-outline-width) solid transparent;
    transition: all 0.2s ease;
    margin-right: 8px;
  }

  .copy-tweet-button .tooltip {
    box-sizing: border-box;
    position: absolute;
    bottom: calc(100% + var(--tooltip-offset));
    left: 50%;
    transform: translateX(calc(-50% + var(--tooltip-shift)));
    opacity: 0;
    visibility: hidden;
    width: max-content;
    white-space: normal;
    overflow-wrap: anywhere;
    max-width: calc(100vw - var(--tooltip-offset) - var(--tooltip-offset));
    font-family: var(--tooltip-font-family);
    font-size: var(--tooltip-font-size);
    color: var(--tooltip-text-color);
    background: var(--tooltip-bg);
    padding-inline: var(--tooltip-padding-inline);
    padding-block: var(--tooltip-padding-block);
    line-height: var(--tooltip-line-height);
    border-radius: var(--tooltip-border-radius);
    pointer-events: none;
    transition: opacity var(--tooltip-transition-duration) ease;
  }

  .copy-tweet-button .tooltip.is-below {
    bottom: auto;
    top: calc(100% + var(--tooltip-offset));
  }

  .copy-tweet-button:hover .tooltip,
  .copy-tweet-button:focus .tooltip {
    opacity: 1;
    visibility: visible;
  }

  .copy-tweet-button:focus:not(:focus-visible) .tooltip,
  .copy-tweet-button.copy-failed .tooltip {
    transition: none;
  }

  .copy-tweet-button .tooltip::before {
    content: attr(data-text-initial);
  }

  .copy-tweet-button:focus:not(:focus-visible) .tooltip::before {
    content: attr(data-text-end);
  }

  .copy-tweet-button.copy-failed:focus:not(:focus-visible) .tooltip::before {
    content: attr(data-text-failed);
  }

  .copy-tweet-button svg {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
  }

  .copy-tweet-button .checkmark,
  .copy-tweet-button .failedmark {
    display: none;
  }

  .copy-tweet-button:focus:not(:focus-visible) .clipboard {
    display: none;
  }

  .copy-tweet-button:focus:not(:focus-visible) .checkmark {
    display: block;
  }

  .copy-tweet-button.copy-failed:focus:not(:focus-visible) .checkmark {
    display: none;
  }

  .copy-tweet-button.copy-failed:focus:not(:focus-visible) .failedmark {
    display: block;
  }

  .copy-tweet-button:hover,
  .copy-tweet-button:focus {
    background-color: var(--button-hover-bg);
  }

  .copy-tweet-button:active {
    outline: var(--button-outline-width) solid var(--button-outline-color);
  }

  .copy-tweet-button:hover svg {
    color: var(--button-hover-text-color);
  }

  dialog.us-settings [data-key="ENV_MAX_TWEET_WEIGHT"] input,
  dialog.us-settings [data-key="ENV_MAX_TWEET_LINES"] input,
  dialog.us-settings [data-key="ENV_USER_TEMPLATE"] textarea,
  dialog.us-settings [data-key="ENV_SHIFT_TEMPLATE"] textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  }

  dialog.us-settings [data-key="ENV_USER_TEMPLATE"] .us-settings-description,
  dialog.us-settings [data-key="ENV_SHIFT_TEMPLATE"] .us-settings-description {
    white-space: pre-line;
  }

  dialog.us-settings .share-tweet-copy-settings-reload {
    margin-right: auto;
  }
  `;

  /**
   * Adds styles using the DOM method.
   * @param {string} cssText - The CSS style text to be added.
   */
  function addStyleWithDOM (cssText) {
    const styleNode = document.createElement('style');
    styleNode.appendChild(document.createTextNode(cssText));
    (document.querySelector('head') || document.documentElement).appendChild(styleNode);
  }

  /**
   * Adds styles using GM_addStyle and returns whether it was successful.
   * @param {string} cssText - The CSS style text to be added.
   * @returns {boolean} Whether the style was successfully added.
   */
  function addStyleWithGM (cssText) {
    const isGMAddStyleAvailable = typeof GM_addStyle !== 'undefined';
    if (isGMAddStyleAvailable) {
      GM_addStyle(cssText);
    }
    return isGMAddStyleAvailable;
  }

  // Execute style addition and check if it was successful
  const resultsOfEnforcement = addStyleWithGM(copyBtnStyle);

  // If unsuccessful, fallback to adding styles using the DOM method
  if (!resultsOfEnforcement) {
    addStyleWithDOM(copyBtnStyle);
  }

  /**
   * environment variable
   * @type {Object}
   * @property {string} MODE 'DEV' || 'PROD'
   * @property {string} USER_TEMPLATE
   * @property {string} SHIFT_TEMPLATE
   * @property {string} LINK_HOST
   * @property {number|string} MAX_TWEET_WEIGHT
   * @property {number|string} MAX_TWEET_LINES
   */
  const ENV = {
    MODE: GM_getValue('ENV_MODE', 'PROD'),
    USER_TEMPLATE: GM_getValue('ENV_USER_TEMPLATE'),
    SHIFT_TEMPLATE: GM_getValue('ENV_SHIFT_TEMPLATE'),
    LINK_HOST: GM_getValue('ENV_LINK_HOST', ''),
    MAX_TWEET_WEIGHT: GM_getValue('ENV_MAX_TWEET_WEIGHT'),
    MAX_TWEET_LINES: GM_getValue('ENV_MAX_TWEET_LINES')
  };

  function parseLimit (value, fallback) {
    const parsed = typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() ? Number(value.trim()) : NaN;
    if (!Number.isFinite(parsed)) return fallback;
    if (parsed < 0) return Infinity;
    const limit = Math.floor(parsed);
    return limit > 0 ? limit : fallback;
  }

  const MAX_TWEET_WEIGHT = parseLimit(ENV.MAX_TWEET_WEIGHT, 440);
  const MAX_TWEET_LINES = parseLimit(ENV.MAX_TWEET_LINES, 15);
  const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter()
    : null;
  const sentenceSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'sentence' })
    : null;

  if (ENV.MODE !== 'PROD') {
    console.log(`share-tweet-copy: ${ENV.MODE}`);
  }

  /**
   * Contains functions to extract various pieces of data from a tweet element.
   */
  const tweetDataExtractors = {
    username: ({ tweetElement }) => findUserName({ tweetElement }),
    userId: ({ tweetElement }) => findUserID({ tweetElement }),
    tweetText: ({ tweetElement }) => findTweetText({ tweetElement }),
    reply: ({ tweetElement }) => findReply({ tweetElement }),
    replyTo: ({ tweetElement }) => findReplyTo({ tweetElement }),
    quote: ({ tweetElement }) => findQuote({ tweetElement }),
    mediaCount: ({ tweetElement }) => findMediaSummary({ tweetElement }),
    link: ({ tweetElement }) => findLink({ tweetElement }),
    linkNoHost: ({ tweetElement }) => findLinkNoHost({ tweetElement })
  };

  /**
   * User-defined template for formatting tweet data.
   */
  const defaultTemplate = [
    '{{#reply}}{{reply}}\n\n{{/reply}}',
    '{{replyTo}}{{username}} ({{userId}})',
    '{{#tweetText}}\n\n{{tweetText}}{{/tweetText}}',
    '{{#mediaCount}}\n\n{{mediaCount}}{{/mediaCount}}',
    '{{#link}}\n\n{{link}}{{/link}}',
    '{{#quote}}\n\n{{quote}}{{/quote}}'
  ].join('');
  const UserTemplate = normalizeTemplate(ENV.USER_TEMPLATE, defaultTemplate);
  const defaultShiftTemplate = '{{link}}';
  const ShiftTemplate = normalizeTemplate(ENV.SHIFT_TEMPLATE, defaultShiftTemplate);

  function normalizeTemplate (value, fallback) {
    return typeof value === 'string' && value !== '' ? value : fallback;
  }

  const templateSettingKeys = new Set(['ENV_USER_TEMPLATE', 'ENV_SHIFT_TEMPLATE']);

  const settingsFields = {
    ENV_MODE: {
      label: 'Mode',
      type: 'select',
      default: 'PROD',
      options: { PROD: 'Production', DEV: 'Development' },
      tab: 'General'
    },
    ENV_LINK_HOST: {
      label: 'Status link host',
      type: 'text',
      default: '',
      tab: 'General',
      placeholder: 'x.com',
      description: 'Leave empty to keep the original host.'
    },
    ENV_MAX_TWEET_WEIGHT: {
      label: 'Maximum tweet weight',
      type: 'number',
      default: null,
      step: 1,
      tab: 'Limits',
      description: 'Leave empty for the built-in limit of 440. A negative value disables the limit.'
    },
    ENV_MAX_TWEET_LINES: {
      label: 'Maximum tweet lines',
      type: 'number',
      default: null,
      step: 1,
      tab: 'Limits',
      description: 'Leave empty for the built-in limit of 15. A negative value disables the limit.'
    },
    ENV_USER_TEMPLATE: {
      label: 'User template',
      type: 'textarea',
      default: defaultTemplate,
      emptyValue: null,
      rows: 10,
      tab: 'Template',
      description: [
        'Available placeholders:',
        '{{username}} display name',
        '{{userId}} @handle',
        '{{tweetText}} tweet body',
        '{{reply}} immediate parent block',
        '{{replyTo}} reply marker',
        '{{quote}} quoted-tweet block',
        '{{mediaCount}} typed media and link summary',
        '{{link}} canonical status link (with configured host)',
        '{{linkNoHost}} canonical status link (without host replacement)',
        'Optional sections use {{#key}}...{{/key}} and are omitted entirely when their value is empty.'
      ].join('\n')
    },
    ENV_SHIFT_TEMPLATE: {
      label: 'Shift-click template',
      type: 'textarea',
      default: defaultShiftTemplate,
      emptyValue: null,
      rows: 4,
      tab: 'Template',
      description: 'Used only when the copy button is Shift-clicked. Supports the same placeholders as the user template.'
    }
  };

  let settingsPanel = null;
  const openSettingsPanel = () => {
    if (!globalThis.UserscriptSettings) return;
    settingsPanel ??= globalThis.UserscriptSettings.createSettingsPanel({
      title: 'Share Tweet Copy Settings',
      height: 'min(70vh, 520px)',
      storage: {
        get: (key, fallback) => {
          const value = GM_getValue(key);
          if (value == null) return fallback;
          if (templateSettingKeys.has(key) && value === '') return fallback;
          return value;
        },
        set: (key, value) => GM_setValue(
          key,
          templateSettingKeys.has(key) && value === '' ? null : value
        )
      },
      fields: settingsFields,
      retainPending: true,
      reloadOnSave: true,
      footerContent: () => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'us-settings-button share-tweet-copy-settings-reload';
        button.textContent = 'Reload page';
        button.addEventListener('click', () => location.reload());
        return button;
      }
    });
    settingsPanel.open();
  };
  if (globalThis.UserscriptSettings) {
    GM_registerMenuCommand('⚙️ Settings', openSettingsPanel);
  }

  function positionTooltip (button) {
    const tooltip = button.querySelector('.tooltip');
    if (!tooltip) return;
    const edgeGap = parseFloat(getComputedStyle(button).getPropertyValue('--tooltip-offset')) || 8;
    const buttonRect = button.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const placeBelow = buttonRect.top - tooltipRect.height - edgeGap < edgeGap;
    tooltip.classList.toggle('is-below', placeBelow);
    const desiredLeft = buttonRect.left + buttonRect.width / 2 - tooltipRect.width / 2;
    const shift = Math.max(edgeGap, Math.min(desiredLeft, window.innerWidth - tooltipRect.width - edgeGap)) - desiredLeft;
    tooltip.style.setProperty('--tooltip-shift', `${shift}px`);
  }

  /**
   * Updates the success tooltip text before focus paints it.
   * @param {Element} button - Copy button.
   * @param {boolean} isShift - Whether this is a Shift-click copy.
   */
  function setCopyTooltipMode (button, isShift) {
    button.querySelector('.tooltip')?.setAttribute(
      'data-text-end',
      isShift ? 'Shift copied' : 'Copied'
    );
  }

  /**
   * Finds the nested quote context inside a tweet.
   * New UI uses an embedded frame; legacy UI uses a role=link card with a
   * second User-Name and tweetText.
   * @param {Element} tweetElement - Tweet or quoted card element.
   * @returns {Element|null} Quote context container.
   */
  function findQuoteContext (tweetElement) {
    const frame = tweetElement.querySelector(SELECTORS.EMBEDDED_FRAME);
    if (frame) return frame;
    const userNames = tweetElement.querySelectorAll(SELECTORS.LEGACY_USER_NAME);
    if (userNames.length < 2) return null;
    const container = userNames[1].closest(SELECTORS.LEGACY_QUOTE_CONTAINER);
    return container && container !== tweetElement ? container : null;
  }

  /**
   * Checks whether an element belongs to the legacy X layout.
   * @param {Element} element - Tweet-like element.
   * @returns {boolean} Whether legacy markers are present.
   */
  function isLegacyLayout (element) {
    return Boolean(element.querySelector(SELECTORS.LEGACY_USER_NAME));
  }

  /**
   * Extracts author name and handle from legacy User-Name text and avatar ids.
   * Legacy quote cards are role=link containers with no profile anchors.
   * @param {Element} element - Legacy tweet or quote card.
   * @returns {{username: string, userId: string}} Parsed author details.
   */
  function findLegacyUserDetails (element) {
    const userName = element.querySelector(SELECTORS.LEGACY_USER_NAME);
    const text = (userName?.textContent || '').trim();
    const avatar = element.querySelector(SELECTORS.LEGACY_AVATAR);
    const avatarHandle = avatar
      ?.getAttribute('data-testid')
      ?.replace(/^UserAvatar-Container-/, '') ?? '';
    const atMatch = text.match(/@([A-Za-z0-9_]+)/);
    const handle = avatarHandle || atMatch?.[1] || '';
    const handleIndex = handle ? text.indexOf(`@${handle}`) : -1;
    const name = (handleIndex >= 0 ? text.slice(0, handleIndex) : text)
      .replace(/\s*·\s*$/, '')
      .trim();
    return {
      username: name,
      userId: handle ? `@${handle}` : ''
    };
  }

  /**
   * Checks whether a tweet or legacy quote card already has its own button.
   * @param {Element} tweetElement - Tweet article or legacy quote card.
   * @returns {boolean} Whether the element already owns a copy button.
   */
  function hasOwnCopyButton (tweetElement) {
    const legacyQuote = tweetElement.matches(SELECTORS.LEGACY_QUOTE_CONTAINER)
      ? tweetElement
      : findQuoteContext(tweetElement);
    return [...tweetElement.querySelectorAll('.copy-tweet-button')].some(button => {
      const roleLink = button.closest(SELECTORS.LEGACY_QUOTE_CONTAINER);
      if (roleLink === tweetElement) return true;
      if (legacyQuote && roleLink === legacyQuote) return false;
      return button.closest('article') === tweetElement;
    });
  }

  /**
   * Returns the tracked button for an element after checking that it is still
   * attached and still belongs to the same status.
   * @param {Element} tweetElement - Tweet article or legacy quote card.
   * @returns {{button: Element, key: string}|null} Valid state, or null.
   */
  function getCopyButtonState (tweetElement) {
    const state = copyButtonState.get(tweetElement);
    if (!state) return null;
    if (!state.button?.isConnected || !tweetElement.contains(state.button)) {
      copyButtonState.delete(tweetElement);
      return null;
    }
    if (state.key !== findLink({ tweetElement })) {
      state.button.remove();
      copyButtonState.delete(tweetElement);
      return null;
    }
    return state;
  }

  /**
   * Finds where to insert the legacy copy button without waiting for Grok.
   * When the action group is complete, the button is prepended to that group.
   * While the group is still only the caret, insert just before the caret's
   * outer wrapper so it remains to the left once Grok renders.
   * @param {Element} tweetElement - Legacy tweet article.
   * @returns {{host: Element, before: Element|null}|null} Insertion target.
   */
  function findLegacyButtonPlacement (tweetElement) {
    const more = tweetElement.querySelector(SELECTORS.LEGACY_MORE_BUTTON);
    if (!more) return null;
    let wrapper = more;
    while (wrapper.parentElement && wrapper.parentElement !== tweetElement) {
      const parent = wrapper.parentElement;
      if (
        parent.querySelector(SELECTORS.LEGACY_USER_NAME) ||
        parent.querySelector(SELECTORS.TWEET_TEXT)
      ) {
        break;
      }
      const buttonCount = parent.querySelectorAll('button').length;
      if (buttonCount >= 2) {
        if (buttonCount <= 3) return { host: parent, before: null };
        break;
      }
      wrapper = parent;
    }
    const host = wrapper.parentElement;
    if (!host) return null;
    if (wrapper.children.length === 1) {
      const actionGroup = wrapper.firstElementChild;
      if (
        actionGroup?.tagName === 'DIV' &&
        actionGroup.contains(more) &&
        actionGroup.querySelectorAll('button').length <= 1
      ) {
        return { host: actionGroup, before: null };
      }
    }
    if (host === tweetElement) return { host: wrapper, before: null };
    return { host, before: wrapper };
  }

  /**
   * Finds the legacy header row for cards without an interaction row.
   * Quote cards have no More button, so the row containing the avatar and
   * User-Name is used instead.
   * @param {Element} element - Legacy tweet or quote card.
   * @returns {Element|null} Header row, or null.
   */
  function findLegacyHeaderHost (element) {
    const userName = element.querySelector(SELECTORS.LEGACY_USER_NAME);
    if (!userName) return null;
    let host = userName.parentElement;
    while (host && host !== element) {
      if (host.querySelector(SELECTORS.LEGACY_AVATAR)) return host;
      host = host.parentElement;
    }
    return userName.parentElement;
  }

  /**
   * Checks whether an element contains quoted-tweet author identity.
   * Current quote cards can render plain text without profile links.
   * @param {Element|null} element - Candidate header row.
   * @returns {boolean} Whether identity is present outside media.
   */
  function hasQuoteIdentity (element) {
    if (!element || element.querySelector(SELECTORS.MEDIA_IMAGE)) return false;
    if (element.querySelector('div.x-avatar, img[alt^="@"]')) return true;
    return [...element.querySelectorAll(SELECTORS.PROFILE_LINK)]
      .some(anchor => isProfileHref(getProfileHref(anchor)));
  }

  /**
   * Finds the right-aligned header row in a quoted tweet card.
   * Quoted cards have no interaction row, so the author header row is used.
   * @param {Element} tweetElement - The quoted tweet article.
   * @returns {Element|null} Header row, or null outside a quoted tweet.
   */
  function findQuoteNameContainer (tweetElement) {
    if (!tweetElement.closest(SELECTORS.EMBEDDED_FRAME)) {
      return null;
    }
    const headerClass = 'div.flex.min-w-0.items-center.gap-1';
    const structural = tweetElement.firstElementChild?.firstElementChild?.firstElementChild;
    const headerRow = structural?.closest(headerClass);
    if (hasQuoteIdentity(headerRow)) return headerRow;
    if (hasQuoteIdentity(structural)) return structural;
    const classFallback = tweetElement.querySelector(headerClass);
    if (hasQuoteIdentity(classFallback)) return classFallback;
    return null;
  }

  /**
   * Reads author identity from a quote header that renders plain text instead
   * of profile links.
   * @param {Element} header - Quoted-tweet header row.
   * @returns {{username: string, userId: string}|null} Parsed author, or null.
   */
  function findQuoteHeaderDetails (header) {
    const avatarAlt = header.querySelector('img[alt^="@"]')?.getAttribute('alt')?.trim() || '';
    const leafTexts = [...header.querySelectorAll('*')]
      .filter(element => !element.children.length)
      .map(element => element.textContent.trim())
      .filter(text => /^@[A-Za-z0-9_]+$/.test(text));
    const handleText = leafTexts.find(text => !avatarAlt || text === avatarAlt) ?? leafTexts[0] ?? avatarAlt;
    if (!handleText) return null;

    const clone = header.cloneNode(true);
    clone.querySelectorAll('img').forEach(img => {
      if ((img.getAttribute('alt') || '').startsWith('@')) {
        img.remove();
      } else {
        img.parentNode.replaceChild(document.createTextNode(img.alt || ''), img);
      }
    });
    const text = clone.textContent.trim();
    const handleIndex = text.lastIndexOf(handleText);
    const username = handleIndex > 0 ? text.slice(0, handleIndex).trim() : '';
    return { username, userId: handleText };
  }

  /**
   * Adds a copy button to a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   */
  function addCopyButtonToTweet ({ tweetElement }) {
    if (getCopyButtonState(tweetElement)) {
      return;
    }
    if (!copyButtonState.has(tweetElement) && hasOwnCopyButton(tweetElement)) {
      return;
    }

    const quoteContainer = findQuoteNameContainer(tweetElement);
    const isLegacyArticle = tweetElement.matches(SELECTORS.LEGACY_TWEET);
    const isLegacyQuote = !isLegacyArticle &&
      tweetElement.matches(SELECTORS.LEGACY_QUOTE_CONTAINER);
    const legacyPlacement = quoteContainer ? null : findLegacyButtonPlacement(tweetElement);
    const legacyHeaderHost = quoteContainer || legacyPlacement || !isLegacyQuote
      ? null
      : findLegacyHeaderHost(tweetElement);
    const ownNameContainer = quoteContainer || legacyPlacement || legacyHeaderHost
      ? null
      : [...tweetElement.querySelectorAll(SELECTORS.NAME_CONTAINER)]
          .find(element => element.closest('article') === tweetElement);
    const nameElement = quoteContainer ??
      legacyPlacement?.host ??
      legacyHeaderHost ??
      ownNameContainer;
    if (!nameElement) {
      return;
    }

    const copyButton = document.createElement('button');
    copyButton.className = 'copy-tweet-button';

    copyButton.innerHTML = /*html*/`
      <span class="tooltip"
        data-text-initial="Copy to clipboard"
        data-text-end="Copied"
        data-text-failed="Copy failed, open the console for details!"></span>
      <span>
        <svg xml:space="preserve" style="enable-background:new 0 0 512 512" viewBox="0 0 6.35 6.35" y="0" x="0"
          height="14" width="14" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1"
          xmlns="http://www.w3.org/2000/svg" class="clipboard">
          <g>
            <path fill="currentColor"
              d="M2.43.265c-.3 0-.548.236-.573.53h-.328a.74.74 0 0 0-.735.734v3.822a.74.74 0 0 0 .735.734H4.82a.74.74 0 0 0 .735-.734V1.529a.74.74 0 0 0-.735-.735h-.328a.58.58 0 0 0-.573-.53zm0 .529h1.49c.032 0 .049.017.049.049v.431c0 .032-.017.049-.049.049H2.43c-.032 0-.05-.017-.05-.049V.843c0-.032.018-.05.05-.05zm-.901.53h.328c.026.292.274.528.573.528h1.49a.58.58 0 0 0 .573-.529h.328a.2.2 0 0 1 .206.206v3.822a.2.2 0 0 1-.206.205H1.53a.2.2 0 0 1-.206-.205V1.529a.2.2 0 0 1 .206-.206z">
            </path>
          </g>
        </svg>
        <svg xml:space="preserve" style="enable-background:new 0 0 512 512" viewBox="0 0 24 24" y="0" x="0" height="14"
          width="14" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" xmlns="http://www.w3.org/2000/svg"
          class="checkmark">
          <g>
            <path data-original="#000000" fill="currentColor"
              d="M9.707 19.121a.997.997 0 0 1-1.414 0l-5.646-5.647a1.5 1.5 0 0 1 0-2.121l.707-.707a1.5 1.5 0 0 1 2.121 0L9 14.171l9.525-9.525a1.5 1.5 0 0 1 2.121 0l.707.707a1.5 1.5 0 0 1 0 2.121z">
            </path>
          </g>
        </svg>
        <svg class="failedmark" xmlns="http://www.w3.org/2000/svg" height="14" width="14" viewBox="0 0 512 512">
          <path fill="#FF473E"
            d="m330.443 256l136.765-136.765c14.058-14.058 14.058-36.85 0-50.908l-23.535-23.535c-14.058-14.058-36.85-14.058-50.908 0L256 181.557L119.235 44.792c-14.058-14.058-36.85-14.058-50.908 0L44.792 68.327c-14.058 14.058-14.058 36.85 0 50.908L181.557 256L44.792 392.765c-14.058 14.058-14.058 36.85 0 50.908l23.535 23.535c14.058 14.058 36.85 14.058 50.908 0L256 330.443l136.765 136.765c14.058 14.058 36.85 14.058 50.908 0l23.535-23.535c14.058-14.058 14.058-36.85 0-50.908z" />
        </svg>
      </span>
    `;

    if (legacyPlacement) {
      if (legacyPlacement.before) {
        legacyPlacement.host.insertBefore(copyButton, legacyPlacement.before);
      } else {
        legacyPlacement.host.prepend(copyButton);
      }
    } else if (quoteContainer || legacyHeaderHost) {
      nameElement.append(copyButton);
      copyButton.style.marginInlineStart = 'auto';
    } else {
      nameElement.prepend(copyButton);
    }

    copyButton.addEventListener('click', e => handleTweetCopyClick({ e, tweetElement }));
    copyButton.addEventListener('mousedown', e => setCopyTooltipMode(copyButton, e.shiftKey));
    copyButton.addEventListener('mouseenter', () => positionTooltip(copyButton));
    copyButtonState.set(tweetElement, {
      button: copyButton,
      key: findLink({ tweetElement })
    });

    const legacyQuote = !quoteContainer && isLegacyLayout(tweetElement)
      ? findQuoteContext(tweetElement)
      : null;
    if (legacyQuote && legacyQuote !== tweetElement) {
      addCopyButtonToTweet({ tweetElement: legacyQuote });
    }
    copyButton.addEventListener('focus', () => positionTooltip(copyButton));
  }

  /**
   * Handles the copy button click event.
   * @param {Object} param - Object containing the event and tweet element.
   * @param {Event} param.e - The click event.
   * @param {Element} param.tweetElement - The tweet element.
   */
  function handleTweetCopyClick ({ e, tweetElement }) {
    e.stopPropagation();
    e.currentTarget.classList.remove('copy-failed');
    setCopyTooltipMode(e.currentTarget, e.shiftKey);
    positionTooltip(e.currentTarget);

    try {
      const template = e.shiftKey ? ShiftTemplate : UserTemplate;
      const text = formatTweet({ tweetElement, template });
      copyTextToClipboard({ tweetElement, text });
    } catch (error) {
      handleCopyError({ tweetElement, error });
    }
  }

  /**
   * handles copy error
   * @param {Element} param.tweetElement - The tweet element.
   * @param {Error} param.error - The error object.
   */
  function handleCopyError ({ tweetElement, error = new Error() }) {
    const copyTweetButton = tweetElement.querySelector('.copy-tweet-button');
    if (copyTweetButton) {
      copyTweetButton.classList.add('copy-failed');
      positionTooltip(copyTweetButton);
    }
    console.error('Could not copy tweet: ', error);
  }

  const userDetails = new WeakMap();
  const copyButtonState = new WeakMap();

  /**
   * Builds the visible text of an anchor, expanding emoji image `alt` text.
   * @param {Element} anchor - Author link.
   * @returns {string} Visible text.
   */
  function getAnchorText (anchor) {
    const clone = anchor.cloneNode(true);
    clone.querySelectorAll('img').forEach(img => {
      img.parentNode.replaceChild(document.createTextNode(img.alt || ''), img);
    });
    return clone.textContent.trim();
  }

  /**
   * Strips query strings and fragments from a profile link.
   * @param {Element} anchor - Author link.
   * @returns {string} Normalized href.
   */
  function getProfileHref (anchor) {
    return (anchor.getAttribute('href') || '').replace(/[?#].*$/, '');
  }

  /**
   * Checks whether an href points at a profile rather than a status or tag.
   * @param {string} href - Normalized href.
   * @returns {boolean} Whether the href is a single-segment profile path.
   */
  function isProfileHref (href) {
    return /^\/[^/]+$/.test(href);
  }

  /**
   * Detects the avatar link, which shares the author's profile href but carries
   * no visible text of its own.
   * @param {Element} anchor - Author link.
   * @returns {boolean} Whether the anchor is the avatar link.
   */
  function isAvatarAnchor (anchor) {
    if (anchor.querySelector('div.x-avatar')) return true;
    if (anchor.textContent.trim()) return false;
    return [...anchor.querySelectorAll('img')].some(img => (img.alt || '').startsWith('@'));
  }

  /**
   * Collects author profile paths from status links, ignoring quoted tweets.
   * @param {Element} tweetElement - The tweet element.
   * @param {Element|null} quoteContext - Nested quote context to exclude.
   * @returns {Set<string>} Normalized profile paths.
   */
  function getStatusAuthors (tweetElement, quoteContext) {
    const authors = new Set();
    for (const link of tweetElement.querySelectorAll(SELECTORS.STATUS_LINK)) {
      if (quoteContext?.contains(link)) continue;
      const match = (link.getAttribute('href') || '').match(/^\/([^/?#]+)\/status\/\d+/);
      if (match) authors.add(`/${match[1]}`);
    }
    return authors;
  }

  function findUserDetails (tweetElement) {
    const cached = userDetails.get(tweetElement);
    if (cached) return cached;

    const quoteContext = findQuoteContext(tweetElement);
    const quoteHeader = findQuoteNameContainer(tweetElement);
    const headerHasProfileLinks = quoteHeader && [...quoteHeader.querySelectorAll(SELECTORS.PROFILE_LINK)]
      .some(anchor => isProfileHref(getProfileHref(anchor)));
    const headerDetails = quoteHeader && !headerHasProfileLinks
      ? findQuoteHeaderDetails(quoteHeader)
      : null;
    const tweetText = tweetElement.querySelector(SELECTORS.TWEET_TEXT);
    const statusAuthors = getStatusAuthors(tweetElement, quoteContext);
    const scopedLinks = tweetElement.querySelectorAll(SELECTORS.USER_LINKS);
    const authorLinks = scopedLinks.length
      ? scopedLinks
      : tweetElement.querySelectorAll(SELECTORS.PROFILE_LINK);
    const candidates = [...authorLinks]
      .filter(anchor => !quoteContext?.contains(anchor))
      .filter(anchor => !tweetText?.contains(anchor))
      .filter(anchor => !isAvatarAnchor(anchor))
      .map(anchor => ({
        href: getProfileHref(anchor),
        rawText: anchor.textContent.trim(),
        text: getAnchorText(anchor)
      }))
      .filter(candidate => isProfileHref(candidate.href) && candidate.text !== '');

    const authorHref = candidates.find(candidate => statusAuthors.has(candidate.href))?.href ?? '';
    let handleCandidate;
    let nameCandidate;
    if (authorHref) {
      const authorCandidates = candidates.filter(candidate => candidate.href === authorHref);
      handleCandidate = authorCandidates
        .filter(candidate => candidate.rawText === `@${authorHref.slice(1)}`)
        .at(-1);
      nameCandidate = authorCandidates.find(candidate => candidate !== handleCandidate) ?? authorCandidates[0];
    } else {
      handleCandidate = candidates
        .filter(candidate => candidate.rawText === `@${candidate.href.slice(1)}`)
        .at(-1);
      const handleHref = handleCandidate?.href;
      nameCandidate = candidates.find(candidate =>
        candidate !== handleCandidate &&
        (!handleHref || candidate.href === handleHref)
      ) ?? candidates.find(candidate => candidate !== handleCandidate);
    }
    const authorHrefForId = authorHref || handleCandidate?.href || nameCandidate?.href || '';
    const legacyDetails = findLegacyUserDetails(tweetElement);
    const details = headerDetails?.userId || headerDetails?.username
      ? headerDetails
      : {
          username: nameCandidate?.text || legacyDetails.username,
          userId: authorHrefForId ? `@${authorHrefForId.slice(1)}` : legacyDetails.userId
        };
    userDetails.set(tweetElement, details);
    return details;
  }

  /**
   * Finds the user name from a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} User Name.
   */
  function findUserName ({ tweetElement }) {
    return findUserDetails(tweetElement).username;
  }

  /**
   * Finds the user ID from a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} User ID.
   */
  function findUserID ({ tweetElement }) {
    return findUserDetails(tweetElement).userId;
  }

  /**
   * Shortens the tweet text for sharing. The ellipsis is added only when content is missing:
   * cut off here, or folded by X behind "Show more".
   *
   * Weights follow X's counting rule (twitter-text config v3): code points in the light ranges count 1,
   * everything else (CJK, emoji, ...) counts 2, and a URL counts 23.
   * https://docs.x.com/fundamentals/counting-characters
   * https://github.com/twitter/twitter-text/blob/master/config/v3.json
   * @param {string} tweetText
   * @param {boolean} folded X shows only part of the text, with a "Show more" link.
   * @returns {string} tweetText
   */
  function handleTweetText (tweetText, folded) {
    const isLight = cp => cp <= 0x10FF || (cp >= 0x2000 && cp <= 0x200D) || (cp >= 0x2010 && cp <= 0x201F) || (cp >= 0x2032 && cp <= 0x2037);
    const isHeavyGrapheme = segment => [...segment].some(char => !isLight(char.codePointAt(0)));
    const isWordChar = token => token?.weight === 1 && /^[\p{L}\p{N}]/u.test(token.text);

    let text = tweetText.normalize('NFC');
    let truncated = false;

    // Only non-empty lines count, so blank lines between paragraphs are kept.
    const lines = [...text.matchAll(/^.*\S/gm)];
    if (lines.length > MAX_TWEET_LINES) {
      text = text.slice(0, lines[MAX_TWEET_LINES].index);
      truncated = true;
    }

    // A URL is one token, so a cut never lands inside it; trailing punctuation is counted separately.
    // Include common non-Latin punctuation so URLs do not absorb it.
    const trailingPunctuation = /[.,;:!?\])}>"'。！？，、；：）】》」』〕〉”’»›…\u0589\u05C3\u060C\u061B\u061F\u06D4\u0964\u0965\u0E2F\u0F0D-\u0F11\u104A\u104B\u1362\u1367\u17D4\u17D5\uFF01\uFF1F\uFF61]+$/u;
    const textTokens = value => (segmenter
      ? [...segmenter.segment(value)].map(({ segment }) => segment)
      : Array.from(value)
    ).map(segment => ({ text: segment, weight: isHeavyGrapheme(segment) ? 2 : 1 }));
    const urlPattern = /(https?:\/\/[^\s\u{1100}-\u{1FFF}\u{200E}-\u{200F}\u{2020}-\u{2031}\u{2038}-\u{10FFFF}]+)/u;
    const tokens = text.split(urlPattern).flatMap((part, i) => {
      if (i % 2 === 0) return textTokens(part);
      const punctuation = part.match(trailingPunctuation)?.[0] ?? '';
      const url = punctuation ? part.slice(0, -punctuation.length) : part;
      return [{ text: url, weight: 23 }, ...textTokens(punctuation)];
    });

    let weight = 0;
    let index = 0;
    let tailStart = 0;
    for (const [i, token] of tokens.entries()) {
      weight += token.weight;
      if (weight > MAX_TWEET_WEIGHT) {
        // Within the last third of the budget, end at a line or sentence end, or at least not inside a word.
        let end = -1;
        const considerEnd = position => {
          if (position >= tailStart && position <= index) {
            end = Math.max(end, position);
          }
        };
        if (sentenceSegmenter) {
          for (const { index: start, segment } of sentenceSegmenter.segment(text.slice(0, index + 1))) {
            considerEnd(start + segment.length);
          }
        }
        const sentenceBoundary = /\n|[。！？｡\u0589\u05C3\u061F\u06D4\u0964\u0965\u0E2F\u0F0D-\u0F11\u104B\u1362\u1367\u17D4\u17D5\uFF01\uFF1F\uFF61]|[.!?](?=\s)/g;
        for (const match of text.slice(0, index + 1).matchAll(sentenceBoundary)) {
          considerEnd(match.index + 1);
        }
        if (end < 0 && isWordChar(tokens[i - 1]) && isWordChar(token)) {
          const space = text.lastIndexOf(' ', index - 1);
          if (space >= tailStart) {
            end = space;
          }
        }
        text = text.slice(0, end < 0 ? index : end);
        truncated = true;
        break;
      }
      index += token.text.length;
      if (weight <= MAX_TWEET_WEIGHT * 2 / 3) {
        tailStart = index;
      }
    }

    if (ENV.MODE !== 'PROD') {
      console.log({ weight, truncated, folded });
    }

    text = text.trimEnd();
    return truncated || folded ? text + '\u2026' : text;
  }

  /**
   * Finds the tweetText from a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} TweetText
   */
  function findTweetText ({ tweetElement }) {
    const quoteContext = findQuoteContext(tweetElement);
    let tweetTextDOM = [...tweetElement.querySelectorAll(SELECTORS.TWEET_TEXT)]
      .find(element => !quoteContext?.contains(element));
    if (!tweetTextDOM && tweetElement.closest(SELECTORS.EMBEDDED_FRAME)) {
      tweetTextDOM = tweetElement.querySelector(SELECTORS.QUOTE_TEXT_FALLBACK);
    }
    if (!tweetTextDOM) {
      return '';
    }
    const clone = tweetTextDOM.cloneNode(true);
    clone.querySelectorAll('br').forEach(br => {
      const beforeTranslation = br.nextElementSibling?.tagName === 'FONT';
      br.replaceWith(document.createTextNode(beforeTranslation ? '\n\n' : '\n'));
    });
    // Support copy the emoji, There are system compatibility issues that cannot be fully resolved.
    // Consider using a third-party emoji library to solve this problem.
    clone.querySelectorAll('img').forEach(img => {
      const altText = img.alt || '';
      const textNode = document.createTextNode(altText);
      img.parentNode.replaceChild(textNode, img);
    });
    // X shortens long link text
    clone.querySelectorAll('a[target="_blank"]').forEach(a => {
      const linkText = (a.title || a.textContent).replace(/\s*…$/u, '');
      const textNode = document.createTextNode(linkText);
      a.parentNode.replaceChild(textNode, a);
    });
    const foldedElement = isLegacyLayout(tweetElement)
      ? null
      : clone.querySelector('button[type="button"]');
    const legacyShowMore = [...tweetElement.querySelectorAll(SELECTORS.LEGACY_SHOW_MORE)]
      .find(element => !quoteContext?.contains(element));
    const folded = Boolean(foldedElement || legacyShowMore);
    // Remove "Show more" text in long tweet
    if (foldedElement) {
      foldedElement.remove();
    }

    return handleTweetText(clone.textContent, folded);
  }

  /**
   * Reads the carousel total from its structural list.
   * The gallery lazily renders only nearby media, so DOM media can undercount.
   * @param {Element} dialog - Overlay dialog.
   * @returns {number|null} Total slide count, or null when unavailable.
   */
  function findGallerySlideCount (dialog) {
    const list = [...dialog.querySelectorAll('[role="list"]')].find(element => {
      if (element.closest('article')) return false;
      return [...element.children].some(child => child.getAttribute('role') === 'listitem');
    });
    if (!list) return null;
    const slideCount = [...list.children].filter(child => child.getAttribute('role') === 'listitem').length;
    return slideCount || null;
  }

  const MEDIA_TYPES = [
    { key: 'image', emoji: '\u{1F4F7}', singular: 'image', plural: 'images' },
    { key: 'video', emoji: '\u{1F3AC}', singular: 'video', plural: 'videos' },
    { key: 'gif', emoji: '\u{1F39E}\uFE0F', singular: 'GIF', plural: 'GIFs' },
    { key: 'link', emoji: '\u{1F517}', singular: 'link', plural: 'links' }
  ];

  /**
   * Extracts a media ID from an image or video URL.
   * @param {Element} element - Image or video element.
   * @returns {string|null} Media ID.
   */
  function getMediaId (element) {
    const urls = [
      element.currentSrc,
      element.getAttribute('src'),
      element.getAttribute('poster')
    ].filter(Boolean);
    return urls.map(url => url.match(/\/media\/([^/?#]+)/)?.[1]).find(Boolean) ?? null;
  }

  /**
   * Counts media and link cards in the tweet's own frame.
   * @param {Element} tweetElement - The tweet article.
   * @returns {{image: number, video: number, gif: number, link: number}} Counts.
   */
  function findMediaCounts (tweetElement) {
    const quoteContext = findQuoteContext(tweetElement);
    const inOwn = element => !quoteContext?.contains(element);
    const allCards = [...new Set(tweetElement.querySelectorAll(SELECTORS.LINK_CARD))]
      .filter(inOwn);
    const cards = allCards.filter(card =>
      !allCards.some(other => other !== card && other.contains(card))
    );
    const cardSet = new Set(cards);
    const inCard = element => [...cardSet].some(card => card.contains(element));
    const counts = { image: 0, video: 0, gif: 0, link: cards.length };

    for (const video of tweetElement.querySelectorAll('video')) {
      if (!inOwn(video) || inCard(video)) continue;
      const poster = video.getAttribute('poster') || '';
      if (/\/tweet_video_thumb\//.test(poster)) {
        counts.gif += 1;
      } else {
        counts.video += 1;
      }
    }

    const images = new Set();
    const imageAnchors = [...new Set(tweetElement.querySelectorAll(SELECTORS.MEDIA_IMAGE))]
      .filter(inOwn)
      .filter(anchor => !inCard(anchor) && !anchor.querySelector('video'));
    for (const anchor of imageAnchors) {
      let foundImage = false;
      for (const image of anchor.querySelectorAll('img')) {
        const mediaId = getMediaId(image);
        if (mediaId) {
          images.add(mediaId);
          foundImage = true;
        }
      }
      if (!foundImage) {
        const href = (anchor.getAttribute('href') || '').replace(/[?#].*$/, '');
        images.add(href || anchor);
      }
    }

    for (const photo of tweetElement.querySelectorAll(SELECTORS.LEGACY_MEDIA_PHOTO)) {
      if (!inOwn(photo) || inCard(photo) || photo.querySelector('video')) continue;
      const image = photo.querySelector('img');
      const mediaUrl = image?.currentSrc ||
        image?.getAttribute('src') ||
        '';
      const isGif = /\/tweet_video_thumb\//.test(mediaUrl);
      const isVideo = /\/amplify_video_thumb\//.test(mediaUrl) ||
        Boolean(photo.querySelector(SELECTORS.LEGACY_PLAY_BUTTON));
      if (isGif) {
        counts.gif += 1;
        continue;
      }
      if (isVideo) {
        counts.video += 1;
        continue;
      }
      if (photo.closest(SELECTORS.PHOTO_LINK)) continue;
      const mediaId = getMediaId(image);
      images.add(mediaId || photo);
    }

    counts.image = images.size;
    return counts;
  }

  /**
   * Formats typed media counts, one type per line.
   * @param {Object} counts - Media counts by type.
   * @returns {string} Formatted media summary.
   */
  function formatMediaCounts (counts) {
    return MEDIA_TYPES
      .filter(({ key }) => counts[key] > 0)
      .map(({ key, emoji, singular, plural }) =>
        `${emoji} ${counts[key]} ${counts[key] === 1 ? singular : plural}`
      )
      .join('\n');
  }

  /**
   * Finds the background article for the overlay's focal tweet.
   * @param {Element} tweetElement - Focal sidebar article.
   * @returns {Element|null} Matching non-dialog article.
   */
  function findBackgroundTweet (tweetElement) {
    const statusMatch = findLink({ tweetElement }).match(/\/status\/(\d+)/);
    if (!statusMatch) return null;
    return [...document.querySelectorAll(SELECTORS.ARTICLE)].find(article =>
      !article.closest(SELECTORS.DIALOG) &&
      !article.closest(SELECTORS.EMBEDDED_FRAME) &&
      Boolean(article.querySelector(`a[href*="/status/${statusMatch[1]}"]`))
    ) ?? null;
  }

  /**
   * Classifies the gallery media that has actually rendered.
   * @param {Element} dialog - Overlay dialog.
   * @param {number|null} slideCount - Total carousel slides.
   * @returns {Object} Typed counts.
   */
  function findGalleryRenderedCounts (dialog, slideCount) {
    const counts = { image: 0, video: 0, gif: 0, link: 0 };
    const media = [...dialog.querySelectorAll('img, video')].filter(element => !element.closest('article'));
    const images = new Set();
    for (const element of media) {
      if (element.tagName === 'VIDEO') {
        const poster = element.getAttribute('poster') || '';
        if (/\/tweet_video_thumb\//.test(poster)) {
          counts.gif += 1;
        } else {
          counts.video += 1;
        }
      } else {
        const mediaId = getMediaId(element);
        if (mediaId) images.add(mediaId);
      }
    }
    counts.image = images.size;
    if (slideCount !== null) {
      const known = counts.image + counts.video + counts.gif;
      if (known < slideCount) counts.image += slideCount - known;
    }
    return counts;
  }

  /**
   * Finds typed media counts for the focal post in a photo overlay.
   * @param {Element} tweetElement - The focal overlay article.
   * @returns {Object|null} Typed counts, or null outside the overlay.
   */
  function findGalleryMediaSummary (tweetElement) {
    const dialog = tweetElement.closest(SELECTORS.DIALOG);
    if (!dialog) return null;
    const currentStatusId = location.pathname.match(/\/status\/(\d+)/)?.[1];
    if (currentStatusId) {
      const ownLink = findLink({ tweetElement });
      if (!ownLink.includes(`/status/${currentStatusId}`)) return null;
    } else if (dialog.querySelector(SELECTORS.ARTICLE) !== tweetElement) {
      return null;
    }
    const slideCount = findGallerySlideCount(dialog);
    const background = findBackgroundTweet(tweetElement);
    if (background) {
      const counts = findMediaCounts(background);
      const mediaTotal = counts.image + counts.video + counts.gif;
      if (!slideCount || mediaTotal === slideCount) return counts;
    }
    return findGalleryRenderedCounts(dialog, slideCount);
  }

  /**
   * Finds the typed media summary from a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} Typed media summary.
   */
  function findMediaSummary ({ tweetElement }) {
    return formatMediaCounts(findGalleryMediaSummary(tweetElement) ?? findMediaCounts(tweetElement));
  }

  const X_STATUS_HOSTS = new Set([
    'x.com',
    'www.x.com',
    'mobile.x.com',
    'twitter.com',
    'www.twitter.com',
    'mobile.twitter.com'
  ]);

  /**
   * Normalizes the optional status-link host override.
   * @param {string} value - Configured host or URL.
   * @returns {string} Safe host, or empty when disabled/invalid.
   */
  function normalizeLinkHost (value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    let url;
    try {
      url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
      return '';
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname) return '';
    return url.host;
  }

  const LINK_HOST = normalizeLinkHost(ENV.LINK_HOST);

  /**
   * Resolves an X/Twitter status link without accepting external lookalikes.
   * @param {HTMLAnchorElement} link - Status-like anchor.
   * @param {boolean} replaceHost - Whether to apply the configured host.
   * @returns {string} Canonical origin and status path, or empty.
   */
  function getCanonicalStatusLink (link, replaceHost = true) {
    return getCanonicalStatusHref(link.href, replaceHost);
  }

  /**
   * Resolves a status href without accepting external lookalikes.
   * @param {string} href - Status href, absolute or relative.
   * @param {boolean} replaceHost - Whether to apply the configured host.
   * @returns {string} Canonical origin and status path, or empty.
   */
  function getCanonicalStatusHref (href, replaceHost = true) {
    let url;
    try {
      url = new URL(href, document.baseURI);
    } catch {
      return '';
    }
    if (!/^https?:$/.test(url.protocol) || !X_STATUS_HOSTS.has(url.hostname.toLowerCase())) {
      return '';
    }
    const match = url.pathname.match(/^(.*\/status\/\d+)/);
    if (!match) return '';
    const origin = replaceHost && LINK_HOST ? `https://${LINK_HOST}` : url.origin;
    return `${origin}${match[1]}`;
  }

  /**
   * Finds a status link from a tweet element.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @param {boolean} replaceHost - Whether to apply ENV_LINK_HOST.
   * @returns {string} tweet link.
   */
  function findStatusLink ({ tweetElement }, replaceHost = true) {
    const quoteContext = findQuoteContext(tweetElement);
    for (const link of tweetElement.querySelectorAll(SELECTORS.STATUS_LINK)) {
      if (quoteContext?.contains(link)) continue;
      const statusLink = getCanonicalStatusLink(link, replaceHost);
      if (statusLink) return statusLink;
    }
    const frame = tweetElement.closest(SELECTORS.EMBEDDED_FRAME);
    if (frame && frame.querySelector(SELECTORS.ARTICLE) === tweetElement) {
      const overlay = [...frame.children].find(child => child.matches?.('a[href*="/status/"]'));
      if (overlay) {
        const statusLink = getCanonicalStatusLink(overlay, replaceHost);
        if (statusLink) return statusLink;
      }
      const dataHref = frame.getAttribute('data-href');
      if (dataHref) return getCanonicalStatusHref(dataHref, replaceHost);
    }
    return '';
  }

  /**
   * Finds the canonical status link with the configured host replacement.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} tweet link.
   */
  const findLink = params => findStatusLink(params, true);

  /**
   * Finds the canonical status link without host replacement.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @returns {string} tweet link.
   */
  const findLinkNoHost = params => findStatusLink(params, false);

  /**
   * Finds the quoted article inside a tweet, if present.
   * @param {Element} tweetElement - The tweet article.
   * @returns {Element|null} Quoted article.
   */
  function findQuoteArticle (tweetElement) {
    const frame = tweetElement.querySelector(SELECTORS.EMBEDDED_FRAME);
    if (frame) {
      const article = frame.querySelector('article');
      return article && article !== tweetElement ? article : null;
    }
    const legacy = findQuoteContext(tweetElement);
    return legacy && legacy !== tweetElement ? legacy : null;
  }

  /**
   * Formats an article's author as `Name (@handle)`.
   * @param {Element} article - Tweet article.
   * @returns {string} Author label.
   */
  function formatContextAuthor (article) {
    const { username, userId } = findUserDetails(article);
    return username && userId
      ? `${username} (${userId})`
      : username || userId;
  }

  /**
   * Formats the quoted-tweet context block.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The quoting tweet article.
   * @returns {string} Quote block, or empty when not a quote tweet.
   */
  function findQuote ({ tweetElement }) {
    const quoteArticle = findQuoteArticle(tweetElement);
    if (!quoteArticle) return '';
    const author = formatContextAuthor(quoteArticle);
    const text = findTweetText({ tweetElement: quoteArticle });
    if (!author && !text) return '';
    const lines = [];
    if (author) lines.push(`🔁 Quoting ${author}:`);
    if (text) lines.push(text);
    return lines.join('\n');
  }

  /**
   * Finds the immediate parent article on a focused status page.
   * @param {Element} tweetElement - Focused reply article.
   * @returns {Element|null} Parent article, or null.
   */
  function findReplyArticle (tweetElement) {
    const statusId = location.pathname.match(/\/status\/(\d+)/)?.[1];
    if (!statusId) return null;
    const ownLink = findLink({ tweetElement });
    if (!ownLink || !ownLink.includes(`/status/${statusId}`)) return null;
    const dialog = tweetElement.closest(SELECTORS.DIALOG);
    const list = tweetElement.closest(SELECTORS.CONVERSATION_LIST);
    const root = dialog ?? list ?? document;
    const articles = [...root.querySelectorAll(SELECTORS.ARTICLE)]
      .filter(article => !article.closest(SELECTORS.EMBEDDED_FRAME))
      .filter(article => dialog
        ? article.closest(SELECTORS.DIALOG) === dialog
        : !article.closest(SELECTORS.DIALOG));
    const index = articles.indexOf(tweetElement);
    return index > 0 ? articles[index - 1] : null;
  }

  /**
   * Formats the immediate parent context block for a reply.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - Focused reply article.
   * @returns {string} Parent block, or empty when not a reply.
   */
  function findReply ({ tweetElement }) {
    const parent = findReplyArticle(tweetElement);
    if (!parent) return '';
    const author = formatContextAuthor(parent);
    const text = findTweetText({ tweetElement: parent });
    if (!author && !text) return '';
    const lines = [];
    if (author) lines.push(author, '');
    if (text) lines.push(text);
    return lines.join('\n');
  }

  /**
   * Marks the focused author line when a parent article is present.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - Focused reply article.
   * @returns {string} Reply marker or empty string.
   */
  function findReplyTo ({ tweetElement }) {
    return findReplyArticle(tweetElement) ? '\u21A9\uFE0F ' : '';
  }

  /**
   * Renders a template, including optional {{#key}}...{{/key}} sections.
   * Section templates preserve their whitespace exactly; legacy templates
   * without sections keep the compact missing-block behavior.
   * @param {string} template - Template source.
   * @param {Element} tweetElement - The tweet element.
   * @returns {{ text: string, hasSections: boolean }} Rendered template.
   */
  function renderTemplate (template, tweetElement) {
    let rendered = template
      .replace(/\\{{/g, '\uE000')
      .replace(/\\}}/g, '\uE001');
    const hasSections = /{{#\w+}}/.test(rendered);
    const sectionPattern = /{{#(\w+)}}([\s\S]*?){{\/\1}}/g;

    let previous;
    do {
      previous = rendered;
      rendered = rendered.replace(sectionPattern, (match, key, body) => {
        const extractor = tweetDataExtractors[key];
        if (!extractor) return match;
        return extractor({ tweetElement }) ? renderTemplate(body, tweetElement).text : '';
      });
    } while (rendered !== previous);

    rendered = rendered.replace(/{{(\w+)}}/g, (match, key) => {
      const extractor = tweetDataExtractors[key];
      return extractor ? extractor({ tweetElement }) : match;
    });
    rendered = rendered.replace(/\uE000/g, '{{').replace(/\uE001/g, '}}');
    return { text: rendered, hasSections };
  }

  /**
   * Formats the tweet data according to the user-defined template.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @param {string} [param.template] - Template to render.
   * @returns {string} Formatted tweet data.
   */
  function formatTweet ({ tweetElement, template = UserTemplate }) {
    const leading = template.match(/^\s*/)?.[0] ?? '';
    const trailing = template.match(/\s*$/)?.[0] ?? '';
    const { text, hasSections } = renderTemplate(template, tweetElement);
    if (hasSections) {
      return text;
    }
    return leading +
      text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() +
      trailing;
  }

  /**
   * Copies text to the clipboard.
   * @param {Object} param - Object containing the tweet element.
   * @param {Element} param.tweetElement - The tweet element.
   * @param {string} param.text - Text to be copied.
   */
  function copyTextToClipboard ({ tweetElement, text }) {
    navigator.clipboard.writeText(text).then(function () {
      if (ENV.MODE !== 'PROD') {
        console.log('Tweet copied to clipboard:');
        console.log(text);
      }
    }).catch(function (error) {
      handleCopyError({ tweetElement, error });
    });
  }

  function scanExistingTweets () {
    for (const tweetElement of document.querySelectorAll(SELECTORS.TWEET)) {
      addCopyButtonToTweet({ tweetElement });
    }
  }

  sentinel.on(SELECTORS.TWEET, element => {
    addCopyButtonToTweet({ tweetElement: element });
  });
  sentinel.on(SELECTORS.LEGACY_MORE_BUTTON, element => {
    const tweetElement = element.closest(SELECTORS.LEGACY_TWEET);
    if (tweetElement) addCopyButtonToTweet({ tweetElement });
  });
  scanExistingTweets();
  window.addEventListener('load', scanExistingTweets, { once: true });
})();
