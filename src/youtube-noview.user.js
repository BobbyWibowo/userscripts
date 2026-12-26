// ==UserScript==
// @name         YouTube - Hide force-pushed low-view videos
// @namespace    https://github.com/BobbyWibowo
// @version      1.4.5
// @description  Hide videos matching views thresholds.
// @author       Bobby Wibowo
// @license      MIT
// @match        *://www.youtube.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_cookie
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @require      https://cdn.jsdelivr.net/gh/BobbyWibowo/userscripts@3420e75/src/lib/settings-panel.js#sha256=A1cfnH1qXsL3OXp7J23a+S2s0jboUQsbX6ETi2ooaFU=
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

  /* It's recommended to edit these values through your userscript manager's storage/values editor.
   * Visit YouTube once after installing the script to allow it to populate its storage with default values.
   * Especially necessary for Tampermonkey to show the script's Storage tab when Advanced mode is turned on.
   */
  const ENV_DEFAULTS = {
    MODE: 'PROD',

    VIEWS_THRESHOLD: 999,
    VIEWS_THRESHOLD_NEW: null, // requires "TEXT_BADGE_NEW" to be set properly depending on your locale
    VIEWS_THRESHOLD_LIVE: null, // based on the livestream's accumulative views count reported by YouTube API

    TEXT_BADGE_NEW: 'New',

    ALLOWED_CHANNEL_IDS: [],

    DISABLE_STYLES: false,
    DISABLE_HIDE_PROCESSING: false,

    // URL pathname patterns.
    ALLOWED_PAGE_PATHS: [],
    SELECTORS_VIDEO: null,
    SELECTORS_BADGE_NEW: null
  };

  /* Hard-coded preset values.
   * Specifying custom values will extend instead of replacing them.
   */
  const PRESETS = {
    // To ensure any custom values will be inserted into array, or combined together if also an array.
    ALLOWED_CHANNEL_IDS: [],

    // URL pathname patterns the script operates on.
    // Matched against location.pathname with queries/fragments ignored.
    ALLOWED_PAGE_PATHS: [
      '/', // home
      '/gaming',
      '/watch'
    ],

    // Keys that starts with "SELECTORS_", and in array, will automatically be converted to single-line strings.
    SELECTORS_VIDEO: [
      'ytd-rich-item-renderer:has(yt-lockup-view-model, ytm-shorts-lockup-view-model-v2)',
      'ytd-item-section-renderer yt-lockup-view-model',
      '#items > ytm-shorts-lockup-view-model-v2',
      'ytd-grid-video-renderer:has(#dismissible)',
      'ytd-player .ytp-suggestion-set',
      'ytd-player .ytp-ce-video.ytp-ce-element-show'
    ],

    SELECTORS_BADGE_NEW: [
      'yt-content-metadata-view-model .badge-shape-wiz__text',
      'yt-thumbnail-overlay-badge-view-model .ytBadgeShapeText',
      'ytm-shorts-lockup-view-model .ytBadgeShapeText'
    ]
  };

  const ENV = {};

  // Store default values.
  for (const key of Object.keys(ENV_DEFAULTS)) {
    const stored = GM_getValue(key);
    if (stored === null || stored === undefined) {
      ENV[key] = ENV_DEFAULTS[key];
      GM_setValue(key, ENV_DEFAULTS[key]);
    } else {
      ENV[key] = stored;
    }
  }

  const _DOCUMENT_FRAGMENT = document.createDocumentFragment();
  const queryCheck = selector => _DOCUMENT_FRAGMENT.querySelector(selector);

  const isSelectorValid = selector => {
    try {
      queryCheck(selector);
    } catch {
      return false;
    }
    return true;
  };

  const CONFIG = {};

  // Extend hard-coded preset values with user-defined custom values, if applicable.
  for (const key of Object.keys(ENV)) {
    if (key.startsWith('SELECTORS_')) {
      const presetList = (Array.isArray(PRESETS[key]) ? PRESETS[key] : [PRESETS[key]])
        .filter(candidate => typeof candidate === 'string' && isSelectorValid(candidate));
      const preset = presetList.join(', ');
      if (!preset) {
        // Presets are shipped with the script. On an engine that rejects them
        // all (e.g. no :has()), degrade instead of aborting the whole script:
        // discovery for this key is disabled, everything else keeps working.
        console.error(`${key} has no usable preset selector; discovery disabled for it`);
        CONFIG[key] = '';
        continue;
      }
      CONFIG[key] = preset;
      if (ENV[key]) {
        const custom = Array.isArray(ENV[key]) ? ENV[key].join(', ') : String(ENV[key]);
        const combined = `${preset}, ${custom}`;
        if (isSelectorValid(combined)) {
          CONFIG[key] = combined;
        } else {
          // A typo in storage must not kill the whole script — fall back to
          // the preset so hiding keeps working without the custom selectors.
          console.error(
            `${key} custom value contains invalid selector; falling back to preset only. Custom value =`,
            custom
          );
        }
      }
    } else if (Array.isArray(PRESETS[key])) {
      // Copy: pushing custom values must not mutate the preset itself.
      CONFIG[key] = [...PRESETS[key]];
      if (ENV[key]) {
        // Storage could be corrupted (e.g. a number typed into the manager's
        // storage editor); only strings and arrays are acceptable here, and a
        // non-string value must never throw during the config build.
        const raw = ENV[key];
        const customValues = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [])
          .map(entry => String(entry).trim())
          .filter(Boolean);
        CONFIG[key].push(...customValues);
      }
    } else {
      CONFIG[key] = PRESETS[key] || null;
      if (ENV[key] !== null) {
        CONFIG[key] = ENV[key];
      }
    }
  }

  /* Technical retry tuning for failed metadata fetches. Not user config:
   * transient Innertube failures leave the card visible (fail-open) and are
   * retried a bounded number of times with exponential backoff, so a single
   * hiccup does not strand a card until the next navigation. */
  const METADATA_FETCH_MAX_RETRIES = 3;
  const METADATA_RETRY_BASE_DELAY_MS = 15_000;
  const METADATA_RETRY_MAX_DELAY_MS = 120_000;

  /* Reduce a URL-ish string to a comparable pathname. Used for both stored
   * patterns and location.pathname, so they can only ever match each other:
   * - a full URL pattern (https://host/watch?v=x) loses its origin,
   *   query and fragment — page type is path-only (/watch?v=… is /watch),
   * - percent-decoding applied (malformed sequences kept raw),
   * - one trailing slash dropped (except root), leading slash ensured
   *   ('gaming' → '/gaming'), empty input stays empty (never matches). */
  const normalizePath = raw => {
    let path = String(raw ?? '').trim();
    if (path === '') return '';
    const originMatch = path.match(/^https?:\/\/[^/?#]+(\/.*)?$/);
    if (originMatch) path = originMatch[1] || '/';
    const cut = path.search(/[?#]/);
    if (cut !== -1) path = path.slice(0, cut);
    try {
      path = decodeURIComponent(path);
    } catch {
      // Malformed percent-encoding — keep the raw path.
    }
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    if (path === '') return '';
    if (!path.startsWith('/')) path = `/${path}`;
    return path;
  };

  const isPathAllowed = pathname => {
    const current = normalizePath(pathname);
    return CONFIG.ALLOWED_PAGE_PATHS.some(raw => {
      const pattern = normalizePath(raw);
      if (!pattern) return false;
      // Root only matches root: a prefix rule for '/' would match everything.
      if (pattern === '/') return current === '/';
      // Segment-boundary prefix: /watch matches /watch and /watch/… but not
      // /watchfoo.
      return current === pattern || current.startsWith(`${pattern}/`);
    });
  };

  let logDebug = () => {};
  if (CONFIG.MODE !== 'PROD') {
    logDebug = log;
    logDebug('CONFIG:', CONFIG);
  }

  /** SETTINGS PANEL **/

  // The panel edits the CUSTOM additions stored in GM storage (the same values
  // ENV reads at startup). The presets are always merged back in at runtime,
  // so they are never shown here. Array-backed fields store arrays;
  // SELECTORS_* store null when empty so the startup merge does not append an
  // empty selector (a trailing ", " would fail validation there).

  const linesToEditor = value => (Array.isArray(value) ? value : value == null ? [] : [String(value)])
    .map(entry => String(entry).trim())
    .filter(Boolean)
    .join('\n');

  const commaOrLinesToEditor = value => (Array.isArray(value) ? value : String(value ?? '').split(/[\n,]/))
    .map(entry => String(entry).trim())
    .filter(Boolean)
    .join('\n');

  const editorToLines = text => String(text ?? '')
    .split(/\r?\n/)
    .map(entry => entry.trim())
    .filter(Boolean);

  const editorToCommaOrLines = text => String(text ?? '')
    .split(/[\n,]/)
    .map(entry => entry.trim())
    .filter(Boolean);

  const editorToCustomSelectors = text => {
    const selectors = editorToLines(text);
    return selectors.length ? selectors : null;
  };

  const selectorField = key => ({
    type: 'textarea',
    rows: 6,
    attrs: { spellcheck: 'false' },
    default: [],
    decode: linesToEditor,
    encode: editorToCustomSelectors,
    validate: value => {
      const custom = editorToLines(value);
      const invalid = custom.find(selector => !isSelectorValid(selector));
      if (invalid !== undefined) return `Invalid custom selector: ${invalid}`;
      // The runtime uses one combined selector list, so validate that form too.
      const combined = [PRESETS[key].join(', '), ...custom].join(', ');
      return isSelectorValid(combined)
        ? ''
        : 'Custom selectors are invalid when combined with the presets.';
    }
  });

  const thresholdField = nullable => ({
    type: 'number',
    min: 0,
    step: 1,
    validate: value => {
      if (value === null || value === undefined || value === '') {
        return nullable ? '' : 'A views threshold is required.';
      }
      if (!Number.isInteger(value)) return 'Enter a whole number.';
      if (value < 0) return 'Use 0 or a greater number.';
      return '';
    }
  });

  const settingsFields = {
    MODE: {
      label: 'Mode',
      type: 'select',
      default: 'PROD',
      options: { PROD: 'Production', DEV: 'Development' },
      tab: 'General'
    },
    DISABLE_STYLES: {
      label: 'Disable allowed-channel styling',
      type: 'checkbox',
      default: false,
      tab: 'General',
      description: 'Turns off the italic styling on the view count of allowed channels (and the related home-grid spacing fix). Hiding itself is unaffected.'
    },
    DISABLE_HIDE_PROCESSING: {
      label: 'Disable hide-until-processed styling',
      type: 'checkbox',
      default: false,
      tab: 'General',
      description: 'Turns off the temporary visibility/opacity styling that hides cards until their view counts are processed. Hiding decided videos is unaffected.'
    },
    VIEWS_THRESHOLD: {
      label: 'Views threshold',
      ...thresholdField(false),
      default: 999,
      tab: 'Thresholds',
      description: 'Videos with this many views or fewer are hidden.'
    },
    VIEWS_THRESHOLD_NEW: {
      label: 'New-video views threshold',
      ...thresholdField(true),
      default: null,
      tab: 'Thresholds',
      description: 'Leave empty to reuse the regular threshold.'
    },
    VIEWS_THRESHOLD_LIVE: {
      label: 'Livestream views threshold',
      ...thresholdField(true),
      default: null,
      tab: 'Thresholds',
      description: 'Leave empty to reuse the regular threshold. Live streams use the cumulative view count reported by the API.'
    },
    TEXT_BADGE_NEW: {
      label: 'New badge text',
      type: 'text',
      default: 'New',
      tab: 'Thresholds',
      description: 'Exact badge text YouTube shows for new videos in your locale. Leave empty to disable New-video detection.'
    },
    ALLOWED_CHANNEL_IDS: {
      label: 'Allowed channel IDs',
      type: 'textarea',
      rows: 6,
      attrs: { spellcheck: 'false' },
      default: [],
      decode: commaOrLinesToEditor,
      encode: editorToCommaOrLines,
      tab: 'Filters',
      description: 'One channel ID per line (commas are accepted too). Presets are always included.'
    },
    ALLOWED_PAGE_PATHS: {
      label: 'Allowed page paths',
      type: 'textarea',
      rows: 5,
      attrs: { spellcheck: 'false' },
      default: [],
      decode: commaOrLinesToEditor,
      encode: editorToCommaOrLines,
      tab: 'Filters',
      description: 'One URL path per line (commas are accepted too), for example /watch. Presets are always included.'
    },
    SELECTORS_VIDEO: {
      label: 'Custom video selectors',
      ...selectorField('SELECTORS_VIDEO'),
      tab: 'Selectors',
      description: 'One custom selector per line. Commas inside selectors are preserved. Presets are always included.'
    },
    SELECTORS_BADGE_NEW: {
      label: 'Custom new-badge selectors',
      ...selectorField('SELECTORS_BADGE_NEW'),
      tab: 'Selectors',
      description: 'One custom selector per line. Commas inside selectors are preserved. Presets are always included.'
    }
  };

  const settingsStorage = {
    get: (key, fallback) => {
      const value = GM_getValue(key);
      return value === null || value === undefined ? fallback : value;
    },
    set: (key, value) => {
      const fallback = ENV_DEFAULTS[key];
      GM_setValue(
        key,
        value === null && fallback !== null ? fallback : value
      );
    }
  };

  // Live "(N)" entry counts for the list editors; N mirrors what the field's
  // encode step persists (non-empty entries after splitting on lines/commas).
  const countedListFields = {
    ALLOWED_CHANNEL_IDS: editorToCommaOrLines,
    ALLOWED_PAGE_PATHS: editorToCommaOrLines
  };
  const countLabelBound = new WeakSet();

  const decorateEntryCounts = () => {
    const dialog = document.querySelector('dialog.us-settings');
    if (!dialog) return;
    for (const [key, countEntries] of Object.entries(countedListFields)) {
      const wrap = dialog.querySelector(`[data-key="${key}"]`);
      const textarea = wrap?.querySelector('textarea');
      const label = wrap?.querySelector('.us-settings-label');
      if (!textarea || !label) continue;
      const render = () => {
        label.textContent = `${settingsFields[key].label} `;
        const count = document.createElement('span');
        count.className = 'noview-entry-count';
        count.textContent = `(${countEntries(textarea.value).length})`;
        label.append(count);
      };
      render();
      if (!countLabelBound.has(textarea)) {
        countLabelBound.add(textarea);
        textarea.addEventListener('input', render);
      }
    }
  };

  let settingsPanel = null;
  const openSettingsPanel = () => {
    if (!globalThis.UserscriptSettings) return;
    settingsPanel ??= globalThis.UserscriptSettings.createSettingsPanel({
      title: 'YouTube - Hide force-pushed low-view videos',
      height: 'min(70vh, 560px)',
      fields: settingsFields,
      storage: settingsStorage,
      retainPending: true,
      discardOnCancel: true,
      reloadOnSave: true,
      footerContent: () => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'us-settings-button noview-settings-reload';
        button.textContent = 'Reload page';
        button.addEventListener('click', () => location.reload());
        return button;
      },
      onOpen: () => decorateEntryCounts(),
      onReset: () => decorateEntryCounts(),
      onBeforeCancel: panel => !panel.hasUnsavedChanges() ||
        globalThis.UserscriptSettings.confirm({
          title: 'Discard changes?',
          message: 'You have unsaved changes. Discard them?',
          okLabel: 'Discard',
          cancelLabel: 'Keep editing'
        })
    });
    settingsPanel.open();
  };

  if (globalThis.UserscriptSettings) {
    GM_registerMenuCommand('⚙️ Settings', openSettingsPanel);
  }

  /** STYLES **/

  // Styling that must always be enabled for the script's core functionality.
  GM_addStyle(/*css*/`
    [data-noview_threshold_unmet] {
      display: none !important;
    }
  `);

  if (!CONFIG.DISABLE_HIDE_PROCESSING && CONFIG.SELECTORS_VIDEO) {
    // Page gating is URL-based, which CSS cannot express — the script marks
    // the current state on <html> (applied in updateAllowedPage below) and
    // the hide rules hang off that attribute.
    GM_addStyle(/*css*/`
      html[data-noview_allowed_page] :is(${CONFIG.SELECTORS_VIDEO}) {
        transition: 0.2s opacity;
      }

      /* Visually hide, while still letting the element occupy the space.
       * To prevent YouTube from infinitely loading more videos. */
      html[data-noview_allowed_page] :is(${CONFIG.SELECTORS_VIDEO}):not([data-noview_views], [data-noview_allowed_channel]) {
        visibility: hidden;
        opacity: 0;
      }
    `);
  }

  if (!CONFIG.DISABLE_STYLES) {
    GM_addStyle(/*css*/`
      [data-noview_allowed_channel] #metadata-line > :nth-child(1 of span),
      [data-noview_allowed_channel] yt-content-metadata-view-model .ytContentMetadataViewModelMetadataRow > :nth-last-child(2 of .ytContentMetadataViewModelMetadataText),
      [data-noview_allowed_channel] ytm-shorts-lockup-view-model .shortsLockupViewModelHostOutsideMetadataSubhead > :nth-child(1 of span) {
        font-style: italic !important;
      }

      /* Fix YouTube's home styling when some videos are hidden. */
      ytd-browse[page-subtype="home"] ytd-rich-item-renderer[rendered-from-rich-grid][is-in-first-column],
      ytd-browse[page-subtype="home"] #content.ytd-rich-section-renderer {
        margin-left: calc(var(--ytd-rich-grid-item-margin) / 2) !important;
      }

      ytd-browse[page-subtype="home"] #contents.ytd-rich-grid-renderer {
        padding-left: calc(var(--ytd-rich-grid-item-margin) / 2 + var(--ytd-rich-grid-gutter-margin)) !important;
      }
    `);
  }

  // Settings panel typography: numeric thresholds keep digits aligned and the
  // selector/ID editors avoid ambiguous characters in a monospace face.
  GM_addStyle(/*css*/`
    dialog.us-settings [data-key="VIEWS_THRESHOLD"] input,
    dialog.us-settings [data-key="VIEWS_THRESHOLD_NEW"] input,
    dialog.us-settings [data-key="VIEWS_THRESHOLD_LIVE"] input,
    dialog.us-settings [data-key="ALLOWED_CHANNEL_IDS"] textarea,
    dialog.us-settings [data-key^="SELECTORS_"] textarea {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    }

    dialog.us-settings .us-settings-label .noview-entry-count {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    }

    dialog.us-settings .noview-settings-reload {
      margin-right: auto;
    }
  `);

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

  class DataCache {
    cache;
    init;
    cacheLimit;

    constructor (init, cacheLimit = 2000) {
      this.cache = {};
      this.init = init;
      this.cacheLimit = cacheLimit;
    }

    getFromCache (key) {
      return this.cache[key];
    }

    setupCache (key) {
      if (!this.cache[key]) {
        this.cache[key] = {
          ...this.init(),
          lastUsed: Date.now()
        };

        if (Object.keys(this.cache).length > this.cacheLimit) {
          const oldest = Object.entries(this.cache).reduce((a, b) => a[1].lastUsed < b[1].lastUsed ? a : b);
          delete this.cache[oldest[0]];
        }
      }

      return this.cache[key];
    }

    cacheUsed (key) {
      if (this.cache[key]) this.cache[key].lastUsed = Date.now();

      return !!this.cache[key];
    }
  }

  const isPartialElementInViewport = element => {
    // display:none (inline, [hidden], or stylesheet — e.g. our own
    // threshold-unmet rule) yields a 0×0 rect at the origin, which would
    // otherwise pass the intersection math below. Visibility-hidden cards
    // still have client rects, so they keep counting as in-viewport.
    if (!element.getClientRects().length) {
      return false;
    }

    const rect = element.getBoundingClientRect();

    const windowHeight = window.innerHeight || document.documentElement.clientHeight;
    const windowWidth = window.innerWidth || document.documentElement.clientWidth;

    const vertInView = (rect.top <= windowHeight) && ((rect.top + rect.height) >= 0);
    const horzInView = (rect.left <= windowWidth) && ((rect.left + rect.width) >= 0);

    return (vertInView && horzInView);
  };

  let intersectionObserver = null;

  // True while location.pathname matches ALLOWED_PAGE_PATHS. Gates the
  // mutation scanner, the ID watcher and reconciliation, and drives the
  // [data-noview_allowed_page] attribute that scopes the hide CSS.
  let allowedPage = false;

  const applyAllowedPageAttribute = () => {
    if (!document.documentElement) return;
    if (allowedPage) {
      document.documentElement.setAttribute('data-noview_allowed_page', '');
    } else {
      document.documentElement.removeAttribute('data-noview_allowed_page');
    }
  };

  const updateAllowedPage = () => {
    allowedPage = isPathAllowed(location.pathname);
    if (document.documentElement) {
      applyAllowedPageAttribute();
    } else {
      // @run-at document-start: <html> is not parsed yet — apply once it is.
      document.addEventListener('DOMContentLoaded', applyAllowedPageAttribute, { once: true });
    }
  };

  // Invariant: allowedPage ⇒ observer non-null. The observer must therefore
  // exist as soon as allowedPage can be true — including at boot, before the
  // first yt-navigate-finish (mutations may deliver cards in that window).
  const createIntersectionObserver = () => {
    if (intersectionObserver !== null) intersectionObserver.disconnect();
    // (No `delay` option: it is ignored unless trackVisibility is enabled,
    // which needs IO v2 support and isn't required for a one-shot signal.)
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          doVideoWrapped(entry.target);
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0 });
    intersectionObserver = observer;
  };

  updateAllowedPage();
  if (allowedPage) createIntersectionObserver();

  // Bumped on every SPA navigation. Player requests capture the value when
  // they are enqueued and re-check it after acquiring a throttle slot, so
  // queued work for a page that has already been left is dropped instead of
  // burning Innertube calls. In-flight fetches are not aborted — completing
  // them still fills the shared metadata cache.
  let playerNavGeneration = 0;

  window.addEventListener('yt-navigate-start', event => {
    allowedPage = false;
    applyAllowedPageAttribute();
    playerNavGeneration += 1;
    resetScanState();

    // Clear previous intersection observer.
    if (intersectionObserver !== null) {
      intersectionObserver.disconnect();
      intersectionObserver = null;
    }
  });

  window.addEventListener('yt-navigate-finish', event => {
    // Determine if the navigated URL is allowed.
    updateAllowedPage();

    if (!allowedPage) {
      logDebug('Page not allowed.');
      return;
    }
    logDebug('Page allowed, waiting for videos\u2026');

    // Only (re)create the observer when navigation actually disposed it
    // (yt-navigate-start). YouTube also fires a lone yt-navigate-finish on
    // initial load; recreating there would silently drop every observed
    // target below the fold — and the per-page seenCards dedupe then keeps
    // reconcile from re-observing them, leaving those cards stuck forever.
    if (intersectionObserver === null) createIntersectionObserver();

    // Reconcile videos already in the DOM: the mutation scanner skips
    // everything while off-URL, so elements rendered between yt-navigate-start
    // and yt-navigate-finish reach their first scan only here.
    reconcileVideos();
  });

  /** MAIN **/

  const emptyMetadata = {
    channelIDs: null,
    author: null,
    isLive: null,
    isUpcoming: null,
    viewCount: null
  };

  // Pace youtubei/v1/player requests. A cold home/watch load can otherwise
  // fan out into dozens of parallel POSTs, which YouTube risk-controls.
  // Same idea as waitForRequestSlot in the sibling account-tool userscripts
  // (bilibili exporter, TweetXer, pixiv-inactive-cleaner): cap in-flight
  // requests and space out request starts. Kept faster than those scripts
  // (500–2000 ms, fully serialized) because unprocessed cards stay
  // visibility:hidden until metadata arrives — multi-second serialization
  // would leave the grid blank for too long.
  const PLAYER_REQUEST_MAX_CONCURRENT = 3;
  const PLAYER_REQUEST_MIN_INTERVAL_MS = 250;
  const PLAYER_REQUEST_JITTER_MS = 150;
  // Without a timeout a hung fetch can occupy a concurrency slot forever;
  // three of those would deadlock all further metadata requests until reload.
  const PLAYER_REQUEST_TIMEOUT_MS = 15_000;

  let playerRequestsInFlight = 0;
  let lastPlayerRequestStartedAt = 0;
  let playerStartGateBusy = false;
  const playerSlotWaiters = [];
  const playerStartWaiters = [];

  // Spaces out request *starts* across concurrent slot holders so they
  // cannot wake from the interval sleep and fire at the same moment.
  const waitPlayerStartSlot = () => new Promise(resolve => {
    const beginInterval = () => {
      if (playerStartGateBusy) {
        playerStartWaiters.push(beginInterval);
        return;
      }
      playerStartGateBusy = true;
      const targetInterval = PLAYER_REQUEST_MIN_INTERVAL_MS +
        Math.floor(Math.random() * PLAYER_REQUEST_JITTER_MS);
      const waitMs = Math.max(0, targetInterval - (Date.now() - lastPlayerRequestStartedAt));
      const finish = () => {
        lastPlayerRequestStartedAt = Date.now();
        playerStartGateBusy = false;
        const next = playerStartWaiters.shift();
        if (next) next();
        resolve();
      };
      if (waitMs > 0) setTimeout(finish, waitMs);
      else finish();
    };
    beginInterval();
  });

  const withPlayerRequestSlot = async (runRequest, requestGeneration = playerNavGeneration) => {
    // Reserve a concurrency slot (callback-style so waiters re-check after
    // each release rather than spinning on an unmodified loop condition).
    await new Promise(resolve => {
      const tryAcquire = () => {
        if (playerRequestsInFlight < PLAYER_REQUEST_MAX_CONCURRENT) {
          // Reserve before sleeping on the start interval so concurrent
          // waiters cannot overshoot the cap after waking.
          playerRequestsInFlight++;
          resolve();
        } else {
          playerSlotWaiters.push(tryAcquire);
        }
      };
      tryAcquire();
    });
    try {
      await waitPlayerStartSlot();
      // Dropped if the user SPA-navigated while this request waited for a
      // slot / start interval — don't fire a call for a page already left.
      if (requestGeneration !== playerNavGeneration) return null;
      return await runRequest();
    } finally {
      playerRequestsInFlight--;
      const next = playerSlotWaiters.shift();
      if (next) next();
    }
  };

  // ---- Innertube request auth (SAPISIDHASH) ----
  // The same-origin player fetch already carries the browser's YouTube
  // cookies automatically (verified live 2026-11-17), but the endpoint only
  // treats a request as logged-in when it also receives
  // Authorization: SAPISIDHASH <unixts>_<sha1(unixts sapisid origin)>.
  // Without it the response reports logged_in: 0 and a degraded
  // playabilityStatus. SAPISID is read via GM_cookie first (reaches HttpOnly
  // cookies when the manager's cookie-access setting allows it), then
  // document.cookie (SAPISID itself is not HttpOnly in practice). Cookie
  // values are never logged.

  const SAPISID_CACHE = { value: null, at: 0 };
  const SAPISID_CACHE_TTL_MS = 5 * 60 * 1000;
  const SAPISID_COOKIE_TIMEOUT_MS = 2000;
  const SAPISID_COOKIE_NAMES = ['SAPISID', '__Secure-3PAPISID', '__Secure-1PAPISID'];

  // Minimal SHA-1: crypto.subtle is missing in some sandboxes and test
  // environments, and this keeps the header build dependency-free.
  const sha1Hex = message => {
    const bytes = new TextEncoder().encode(message);
    const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6;
    const padded = new Uint8Array(paddedLength);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLength - 8, Math.floor(bytes.length * 8 / 0x100000000));
    view.setUint32(paddedLength - 4, (bytes.length * 8) >>> 0);

    let h0 = 0x67452301;
    let h1 = 0xEFCDAB89;
    let h2 = 0x98BADCFE;
    let h3 = 0x10325476;
    let h4 = 0xC3D2E1F0;
    const w = new Uint32Array(80);
    for (let offset = 0; offset < paddedLength; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 80; i++) {
        const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
        w[i] = ((x << 1) | (x >>> 31)) >>> 0;
      }
      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;
      for (let i = 0; i < 80; i++) {
        let f;
        let k;
        if (i < 20) {
          f = (b & c) | (~b & d);
          k = 0x5A827999;
        } else if (i < 40) {
          f = b ^ c ^ d;
          k = 0x6ED9EBA1;
        } else if (i < 60) {
          f = (b & c) | (b & d) | (c & d);
          k = 0x8F1BBCDC;
        } else {
          f = b ^ c ^ d;
          k = 0xCA62C1D6;
        }
        const temp = ((((a << 5) | (a >>> 27)) >>> 0) + ((f >>> 0) + k) + e + w[i]) >>> 0;
        e = d;
        d = c;
        c = ((b << 30) | (b >>> 2)) >>> 0;
        b = a;
        a = temp;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
    }
    return [h0, h1, h2, h3, h4].map(part => part.toString(16).padStart(8, '0')).join('');
  };

  const readSapisidViaGmCookie = () => {
    const fromManager = new Promise(resolve => {
      // typeof on an undeclared identifier is safe; a direct reference would
      // throw on managers without GM_cookie (e.g. Greasemonkey).
      if (typeof GM_cookie === 'undefined' || typeof GM_cookie.list !== 'function') {
        resolve(null);
        return;
      }
      try {
        // The URL must fall inside the script's @match rules — Tampermonkey
        // rejects GM_cookie.list calls for URLs the script cannot access.
        GM_cookie.list({ url: 'https://www.youtube.com/' }, (cookies, error) => {
          if (error || !Array.isArray(cookies)) {
            resolve(null);
            return;
          }
          for (const name of SAPISID_COOKIE_NAMES) {
            const found = cookies.find(cookie => cookie?.name === name && cookie?.value);
            if (found) {
              resolve(found.value);
              return;
            }
          }
          resolve(null);
        });
      } catch (e) {
        resolve(null);
      }
    });

    // A wedged manager callback must never stall the metadata pipeline: fail
    // open to the unauthenticated request path after a short grace period.
    const timedOut = new Promise(resolve => {
      setTimeout(() => resolve(null), SAPISID_COOKIE_TIMEOUT_MS);
    });
    return Promise.race([fromManager, timedOut]);
  };

  const readSapisidFromDocumentCookie = () => {
    for (const name of SAPISID_COOKIE_NAMES) {
      const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
      if (match && match[1]) return match[1];
    }
    return null;
  };

  // Positive results only are cached: a logged-out session re-checks each
  // request (cheap), while a logged-in session skips the GM_cookie IPC for
  // SAPISID_CACHE_TTL_MS. A mid-session login is picked up on the next miss.
  const getSapisid = async () => {
    if (SAPISID_CACHE.value && Date.now() - SAPISID_CACHE.at < SAPISID_CACHE_TTL_MS) {
      return SAPISID_CACHE.value;
    }
    const value = (await readSapisidViaGmCookie()) || readSapisidFromDocumentCookie();
    if (value) {
      SAPISID_CACHE.value = value;
      SAPISID_CACHE.at = Date.now();
    }
    return value;
  };

  const buildSapisidAuthHeader = async () => {
    const sapisid = await getSapisid();
    if (!sapisid) return null;
    const timestamp = Math.floor(Date.now() / 1000);
    const hash = sha1Hex(`${timestamp} ${sapisid} ${location.origin}`);
    return `SAPISIDHASH ${timestamp}_${hash}`;
  };

  const fetchVideoDataDesktopClient = async videoID => {
    const url = 'https://www.youtube.com/youtubei/v1/player';
    const data = {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20230327.07.00'
        }
      },
      videoId: videoID
    };

    try {
      const authHeader = await buildSapisidAuthHeader();
      const result = await fetch(url, {
        body: JSON.stringify(data),
        headers: {
          'Content-Type': 'application/json',
          ...(authHeader ? { Authorization: authHeader } : {})
        },
        method: 'POST',
        signal: AbortSignal.timeout(PLAYER_REQUEST_TIMEOUT_MS)
      });

      if (result.ok) {
        const response = await result.json();
        const newVideoID = response?.videoDetails?.videoId ?? null;
        if (newVideoID !== videoID) {
          return structuredClone(emptyMetadata);
        }

        const channelIds = new Set();
        if (response?.videoDetails?.channelId) {
          channelIds.add(response?.videoDetails?.channelId);
        }

        // To get IDs of parent channel for auto-generated topic channels.
        const subscribeChannelIds = response?.playerConfig?.webPlayerConfig?.webPlayerActionsPorting?.subscribeCommand?.subscribeEndpoint?.channelIds;
        if (subscribeChannelIds?.length) {
          for (const id of subscribeChannelIds) {
            channelIds.add(id);
          }
        }

        const author = response?.videoDetails?.author ?? null;
        const isLive = response?.videoDetails?.isLive ?? null;
        const isUpcoming = response?.videoDetails?.isUpcoming ?? null;
        const viewCount = response?.videoDetails?.viewCount ?? null;

        return {
          channelIDs: channelIds,
          author,
          isLive,
          isUpcoming,
          viewCount
        };
      }
    } catch (e) {}

    return structuredClone(emptyMetadata);
  };

  const videoMetadataCache = new DataCache(() => (structuredClone(emptyMetadata)));

  const waitingForMetadata = [];

  function setupMetadataOnRecieve () {
    const onMessage = event => {
      // Same-window protocol only: page-embedded frames must not be able to
      // forge metadata (which could hide a video) or waiter entries.
      if (event.source !== window) return;
      if (event.data?.type === 'youtube-noview:video-metadata-received') {
        const data = event.data;
        if (data.videoID && data.metadata) {
          const existing = videoMetadataCache.getFromCache(data.videoID);
          const hasUsefulLocal = existing && existing.viewCount !== null;
          // Accept the peer's payload when we have nothing usable locally.
          // A local failure (viewCount null) must not block a peer's success.
          if (!hasUsefulLocal) {
            const metadata = data.metadata;
            const cachedData = videoMetadataCache.setupCache(data.videoID);

            cachedData.channelIDs = metadata.channelIDs;
            cachedData.author = metadata.author;
            cachedData.isLive = metadata.isLive;
            cachedData.isUpcoming = metadata.isUpcoming;
            cachedData.viewCount = metadata.viewCount;
          }

          // Always resolve waiters: the peer's fetch is done either way, and
          // leaving callbacks pending would hang fetchVideoMetadata callers
          // for this videoID until reload.
          const index = waitingForMetadata.findIndex((item) => item.videoID === data.videoID);
          if (index !== -1) {
            const callbacks = waitingForMetadata[index].callbacks;
            waitingForMetadata.splice(index, 1);
            const payload = hasUsefulLocal ? existing : data.metadata;
            callbacks.forEach((callback) => {
              callback(payload);
            });
          }
        }
      } else if (event.data?.type === 'youtube-noview:video-metadata-requested' &&
        !(event.data.videoID in activeRequests)) {
        waitingForMetadata.push({
          videoID: event.data.videoID,
          callbacks: []
        });
      }
    };

    window.addEventListener('message', onMessage);
  }

  const activeRequests = {};

  const fetchVideoMetadata = async videoID => {
    const cachedData = videoMetadataCache.getFromCache(videoID);
    if (cachedData && cachedData.viewCount !== null) {
      return cachedData;
    }

    const waiting = waitingForMetadata.find(item => item.videoID === videoID);
    if (waiting) {
      return new Promise((resolve) => {
        waiting.callbacks.push(metadata => {
          videoMetadataCache.cacheUsed(videoID);
          resolve(metadata);
        });
      });
    }

    try {
      // Capture the navigation generation at enqueue time. If the user
      // SPA-navigates while this request waits for a throttle slot, the
      // generation check inside withPlayerRequestSlot drops it (returns
      // null) instead of firing a call for a page that is already gone.
      const requestGeneration = playerNavGeneration;
      const result = activeRequests[videoID] ?? (async () => {
        window.postMessage({
          type: 'youtube-noview:video-metadata-requested',
          videoID
        }, '*');

        const metadata = await withPlayerRequestSlot(() =>
          fetchVideoDataDesktopClient(videoID), requestGeneration
        ).catch(() => null);

        if (metadata) {
          const videoCache = videoMetadataCache.setupCache(videoID);
          videoCache.channelIDs = metadata.channelIDs;
          videoCache.author = metadata.author;
          videoCache.isLive = metadata.isLive;
          videoCache.isUpcoming = metadata.isUpcoming;
          videoCache.viewCount = metadata.viewCount;

          // Remove this from active requests after it's been dealt with in other places
          setTimeout(() => delete activeRequests[videoID], 500);

          window.postMessage({
            type: 'youtube-noview:video-metadata-received',
            videoID,
            metadata: videoCache
          }, '*');

          return videoCache;
        }

        // Dropped (navigation changed) or failed hard: clear the active
        // marker so a later visit to this video can retry cleanly.
        setTimeout(() => delete activeRequests[videoID], 500);
        const _emptyMetadata = structuredClone(emptyMetadata);
        window.postMessage({
          type: 'youtube-noview:video-metadata-received',
          videoID,
          metadata: _emptyMetadata
        }, '*');
        return _emptyMetadata;
      })();

      activeRequests[videoID] = result;
      return await result;
    } catch (e) { }

    return structuredClone(emptyMetadata);
  };

  const getVideoID = element => {
    const videoLink = (element.matches('a[href]') && element) || element.querySelector('a[href]');
    if (!videoLink) {
      return null;
    }

    const url = videoLink.href;

    let urlObject;
    try {
      urlObject = new URL(url);
    } catch (error) {
      log('Unable to parse URL:', url);
      return null;
    }

    let videoID;
    if (urlObject.searchParams.has('v') && ['/watch', '/watch/'].includes(urlObject.pathname)) {
      const candidate = urlObject.searchParams.get('v');
      // YouTube IDs are exactly 11 URL-safe chars; validate so a corrupt or
      // hostile value cannot become a plain-object cache key (__proto__).
      if (candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)) {
        videoID = candidate;
      }
    } else if (urlObject.pathname.match(/^\/embed\/|^\/shorts\/|^\/live\//)) {
      try {
        const id = urlObject.pathname.split('/')[2];
        if (id?.length >= 11) {
          videoID = id.slice(0, 11);
        }
      } catch (e) {
        log('Video ID not valid for:', url);
      }
    }

    return videoID;
  };

  // The matched element may be the lockup itself (watch sidebar) or a
  // wrapper rich-item containing one (home grid).
  // The matched element may be the lockup itself (watch sidebar / gaming
  // shorts shelf) or a wrapper rich-item containing one (home grid,
  // home shorts shelf).
  const findLockupViewModel = element =>
    (element.tagName === 'YT-LOCKUP-VIEW-MODEL' && element) ||
    (element.tagName === 'YTM-SHORTS-LOCKUP-VIEW-MODEL-V2' && element) ||
    element.querySelector('yt-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytm-shorts-lockup-view-model');

  // A lockup payload carries metadata, overlayMetadata, or contentType.
  const isLockupPayload = value => Boolean(value && typeof value === 'object' &&
    (value.metadata || value.overlayMetadata || value.contentType));

  // Unwrap a payload from an envelope value. Live shapes:
  // - direct payload ({metadata|overlayMetadata|contentType}) — legacy and
  //   watch/sidebar lockups;
  // - a content wrapper ({content: {lockupViewModel|shortsLockupViewModel}})
  //   — signed-in home rich items (live 2026-12-26), one hop below the
  //   symbol store's value.
  const unwrapLockupPayload = value => {
    if (isLockupPayload(value)) return value;
    const content = value?.content;
    if (content && typeof content === 'object') {
      if (isLockupPayload(content.lockupViewModel)) return content.lockupViewModel;
      if (isLockupPayload(content.shortsLockupViewModel)) return content.shortsLockupViewModel;
      for (const child of Object.values(content)) {
        if (isLockupPayload(child)) return child;
      }
    }
    return null;
  };

  // componentProps payload of a card. Desktop lockups wrap it in a
  // symbol-keyed envelope; on home the envelope sits on a FUNCTION data
  // property (live: data = fn "C" with Symbol(Db)), so functions must be
  // accepted too. The shorts-shelf variant stores a plain string-keyed object
  // directly (no symbols). Signed-in home (live 2026-12-26) moves
  // componentProps onto the wrapping ytd-rich-item-renderer, not the inner
  // lockup, and stores the payload under data[Symbol].value.content.*. Null
  // when absent.
  const getLockupPayload = (lockupViewModel, element) => {
    const containers = [
      lockupViewModel,
      element,
      lockupViewModel?.closest?.('ytd-rich-item-renderer'),
      element?.closest?.('ytd-rich-item-renderer')
    ];
    const seenData = new Set();
    for (const container of containers) {
      let data;
      try { data = container?.componentProps?.data; } catch { continue; }
      if (data === null || data === undefined || seenData.has(data)) continue;
      seenData.add(data);
      if (typeof data !== 'object' && typeof data !== 'function') continue;
      // Probe every symbol: a live sample had symbols but no payload at index 0,
      // so trusting symbols[0] can miss the real envelope (and return an
      // unrelated value). Accept the first payload-shaped value instead.
      for (const symbol of Object.getOwnPropertySymbols(data)) {
        let store;
        try { store = data[symbol]; } catch { continue; }
        const candidate = store && typeof store === 'object' && 'value' in store ? store.value : store;
        const payload = unwrapLockupPayload(candidate);
        if (payload) return payload;
      }
      if (typeof data === 'object') {
        const payload = unwrapLockupPayload(data);
        if (payload) return payload;
        return data;
      }
    }
    // A symbol-less function is not a payload (fail open to the API).
    return null;
  };

  // Positive playlist detection — never inferred from a missing views row:
  // a video whose row failed to render must fall through to the API, not be
  // skipped. contentType is a stable English enum in every UI locale; the
  // contentId fallback only fires when contentType is missing/unknown
  // (every probed video contentId was exactly 11 chars, PL/RD never are).
  const isPlaylistPayload = payload => {
    if (!payload) return false;
    if (payload.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') return true;
    if (payload.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') return false;
    return typeof payload.contentId === 'string' &&
      payload.contentId.length > 0 &&
      !/^[A-Za-z0-9_-]{11}$/.test(payload.contentId);
  };

  // Classify a view-count display string into exact / compact / none.
  // Works for desktop PLAY_ARROW tokens ("70K", "428"), shorts secondaryText
  // ("428 views", "2.7M views") and legacy grid text. Never feed raw text into
  // viewCount — doVideo parseInt's it, so compact must become a safe synthetic
  // number upstream. Errors toward fail-open (miss a hide) and never toward a
  // false hide:
  // - no ASCII digit → none → API (also routes non-Latin-digit exacts to the
  //   API instead of misreading them);
  // - first token not pure digits after stripping separators → attached unit
  //   ("2.7M", "12万") → compact (decimals only occur with scales);
  // - a leading run of pure numeric tokens is joined ("1 234"), but exact is
  //   trusted only for a SINGLE separator-free token. YouTube prints exact
  //   counts below 1000, while grouped or multi-token runs share their shape
  //   with compact units in locales that use space-separated scale words
  //   ("1,2 млрд", "1.2 מיליון"): trusting those would read the mantissa
  //   (12) and false-hide a billion-view video. Such runs are compact (miss,
  //   never false-hide);
  // - exact then only needs the following token: letters ≥4 (a "views" label)
  //   keeps it exact; punctuation ("Mio."), ≤3-char units ("M", "K") or
  //   anything non-letter make it compact.
  // Known limit: labels of ≤3 letters (ja 回視聴, ko 조회수, hi बार) and
  // no-space labels ("428次观看") read as units → those <1000 counts fail open.
  const classifyViewCountText = raw => {
    const text = String(raw ?? '').trim();
    if (!/\d/.test(text)) return { kind: 'none' };
    const tokens = text.split(/\s+/);
    const strip = token => token.replace(/[\s.,'’]/g, '');
    if (!/^\d+$/.test(strip(tokens[0]))) return { kind: 'compact' };
    const run = [];
    let i = 0;
    while (i < tokens.length && /^\d+$/.test(strip(tokens[i]))) {
      run.push(strip(tokens[i]));
      i++;
    }
    const value = Number(run.join(''));
    if (run.length !== 1 || !/^\d+$/.test(tokens[0])) return { kind: 'compact' };
    const next = tokens[i];
    if (next === undefined) return { kind: 'exact', value };
    if (/[^\p{L}]/u.test(next)) return { kind: 'compact' };
    if (next.length <= 3) return { kind: 'compact' };
    if (/^\p{L}+$/u.test(next)) return { kind: 'exact', value };
    return { kind: 'compact' };
  };

  // Shorts rows can show a live count instead of a view count ("428
  // watching"), and there is no PLAY_ARROW icon gate on the shorts payload
  // paths. Exact is therefore trusted only when the whole string is a bare
  // number; compact is always safe (it can only settle as visible). Labelled
  // exacts take the API path, which is authoritative and throttled.
  const classifyShortsText = text => {
    const parsed = classifyViewCountText(text);
    if (parsed.kind === 'exact' && !/^[\d\s.,'’]+$/.test(text)) {
      return { kind: 'none' };
    }
    return parsed;
  };

  // View count from card props: desktop lockups carry a PLAY_ARROW metadata
  // row (pure token text; row layout differs between home and watch — flatten
  // all parts, never fixed indices); shorts shelves carry
  // overlayMetadata.secondaryText ("428 views" / "2.7M views").
  // The a11y accessibilityText is deliberately NOT used — it expands scales
  // to words ("813 thousand") which naive digit extraction would read as 813.
  const parseCardViews = payload => {
    const rows = payload?.metadata?.lockupMetadataViewModel?.metadata
      ?.contentMetadataViewModel?.metadataRows ?? [];
    const playArrow = rows.flatMap(row => row.metadataParts || [])
      .find(candidate => candidate.leadingIcon?.name === 'PLAY_ARROW_OUTLINED');
    if (playArrow) {
      const text = String(playArrow.text?.content ?? '').trim();
      if (text) return classifyViewCountText(text);
    }
    // Shorts shelves come in two payload shapes (both verified live):
    // home stores the count in overlayMetadata.secondaryText ("2.7M views"),
    // while the /gaming Featured/Community Shorts shelves put it in
    // overlayMetadata.secondRow.metadataParts[*].text.content ("367K views",
    // 2026-12-13). Both feed classifyShortsText, so a live "watching" row or a
    // non-view part (an age string that would read as a small exact count)
    // can never be trusted as the view count.
    const secondary = payload?.overlayMetadata?.secondaryText?.content;
    if (typeof secondary === 'string' && secondary.trim()) {
      return classifyShortsText(secondary);
    }
    const secondRowParts = payload?.overlayMetadata?.secondRow?.metadataParts;
    if (Array.isArray(secondRowParts)) {
      for (const part of secondRowParts) {
        const text = String(part?.text?.content ?? '').trim();
        if (!text) continue;
        const parsed = classifyShortsText(text);
        if (parsed.kind !== 'none') return parsed;
      }
    }
    return { kind: 'none' };
  };

  // Old-design cards (e.g. the /gaming grid: ytd-grid-video-renderer) carry
  // no componentProps bridge; their only view data is the #metadata-line
  // text. Two legacy variants exist (both verified live 2026-12-13):
  //   - combined single span: "3.3K views · 8h ago" (middle dot separator);
  //   - two spans: ["1.2M", "Streamed 1d ago"] — the views part is BARE (no
  //     "views" label).
  // Combined variant: require both halves around the locale-independent
  // middle dot, then classify; the age part is what keeps ongoing-live rows
  // ("428 watching" — no age) on the API path (live thresholds need the
  // API's isLive + cumulative count anyway). Two-span variant: classify the
  // first span directly, but trust an EXACT result only when the span is a
  // bare number — "428 watching" would otherwise read as exact 428 and could
  // hide a live stream; compact tokens ("1.2M") are safe because they never
  // hide by themselves. Anything ambiguous fails open to the API.
  // The `[id="metadata-line"]` attribute selector (not `#metadata-line`) is
  // deliberate: every card repeats that id, and id-map-based selector
  // optimizations resolve the first document-wide match instead of the one
  // inside this element (observable under jsdom).
  const parseLegacyCardViews = element => {
    const line = element.querySelector('[id="metadata-line"]');
    if (!line) return { kind: 'none' };
    const spans = [...line.children].filter(child => child.tagName === 'SPAN');
    const viewsText = String(spans[0]?.textContent ?? '').trim();
    if (!viewsText) return { kind: 'none' };

    if (spans.length === 1) {
      const separator = viewsText.indexOf('\u00B7');
      if (separator === -1) return { kind: 'none' };
      const viewsPart = viewsText.slice(0, separator).trim();
      const agePart = viewsText.slice(separator + 1).trim();
      if (!viewsPart || !agePart) return { kind: 'none' };
      return classifyViewCountText(viewsPart);
    }

    const classified = classifyViewCountText(viewsText);
    if (classified.kind === 'exact' && !/^[\d\s.,'’]+$/.test(viewsText)) {
      return { kind: 'none' };
    }
    return classified;
  };

  // Old-design cards are inserted before their #metadata-line text renders
  // (live 2026-12-13: at yt-navigate-finish on /gaming the line is still
  // empty), so a one-shot parse would fall back to the API for every card.
  // Poll briefly for the text; give up (API) only when it never appears.
  const waitForLegacyCardViews = (element, timeoutMs) => new Promise(resolve => {
    const deadline = Date.now() + timeoutMs;
    const attempt = () => {
      const parsed = parseLegacyCardViews(element);
      if (parsed.kind !== 'none' || Date.now() >= deadline) {
        resolve(parsed);
        return;
      }
      setTimeout(attempt, 50);
    };
    attempt();
  });

  const getVideoData = async element => {
    const videoID = getVideoID(element);
    if (!videoID) {
      return null;
    }

    // Mark the card as in-flight so reconcile/discovery do not start a second
    // pipeline for it while the metadata request is pending.
    if (typeof element.dataset.noview_id === 'undefined') {
      element.dataset.noview_id = videoID;
    }

    const payload = getLockupPayload(findLockupViewModel(element), element);

    // Playlists are skipped outright: visible (noview_views marker set in
    // finally), no threshold, no fetch — instead of an API fallback.
    if (isPlaylistPayload(payload)) {
      logDebug('Skipped playlist lockup', { videoID, element });
      return { videoID, skipped: true, metadata: {} };
    }

    // Early channel-ID extraction from the lockup bridge — the allowlist
    // fast path, which skips the fetch entirely when the channel is allowed.
    if (payload && CONFIG.ALLOWED_CHANNEL_IDS.length) {
      const channelId = payload?.metadata?.lockupMetadataViewModel?.image
        ?.decoratedAvatarViewModel?.rendererContext?.commandContext?.onTap
        ?.innertubeCommand?.browseEndpoint?.browseId;
      if (channelId && CONFIG.ALLOWED_CHANNEL_IDS.includes(channelId)) {
        logDebug('Skipped allowed channel', { videoID, channelId, element });
        return {
          videoID,
          allowedChannel: channelId,
          metadata: { channelIDs: new Set([channelId]) }
        };
      }
    }

    // DOM view fast path — skip the API whenever the parsed count already
    // settles every configured threshold (best-effort API reduction). Lockup
    // cards carry a componentProps payload; old-design cards (e.g. the
    // /gaming grid) only render a combined "<views> · <age>" text line.
    const payloadViews = payload ? parseCardViews(payload) : { kind: 'none' };
    let parsed = payloadViews.kind === 'none'
      ? parseLegacyCardViews(element)
      : payloadViews;
    if (parsed.kind === 'none' && payload === null &&
      element.matches('ytd-grid-video-renderer')) {
      // The card element can precede its rendered metadata text by a beat.
      parsed = await waitForLegacyCardViews(element, 1500);
    }
    if (parsed.kind !== 'none') {
      const maxThreshold = Math.max(
        CONFIG.VIEWS_THRESHOLD ?? 0,
        CONFIG.VIEWS_THRESHOLD_NEW ?? 0,
        CONFIG.VIEWS_THRESHOLD_LIVE ?? 0
      );
      if (parsed.kind === 'exact') {
        // An exact count settles the decision when it exceeds every
        // configured threshold (never hidden — isLive/isUpcoming/channel
        // cannot flip that) or when no live/allowlist context is configured
        // (isLive has no DOM source; parent-channel allowlist matching
        // needs API channelIDs).
        if (parsed.value > maxThreshold ||
          (CONFIG.VIEWS_THRESHOLD_LIVE === null && CONFIG.ALLOWED_CHANNEL_IDS.length === 0)) {
          return { videoID, metadata: { viewCount: parsed.value } };
        }
      } else if (parsed.kind === 'compact' && maxThreshold < 1000) {
        // Compact unit string ("70K") ⇒ the count is ≥1000 ⇒ above every
        // configured threshold (all <1000) ⇒ not hidden regardless of
        // isLive/isUpcoming/channel — a synthetic floor keeps doVideo's
        // compare exact. No locale parsing, no API call.
        return { videoID, metadata: { viewCount: 1000 } };
      }
    }

    // API path: count not settled above (exact ≤ maxThreshold under
    // live/allowlist context, compact with a ≥1000 threshold, missing
    // payload/row) — cache → peer message → throttled Innertube.
    logDebug('Fetching metadata from API', {
      videoID,
      element,
      payloadKind: payloadViews.kind,
      legacyKind: parsed.kind,
      lineText: String(element.querySelector('[id="metadata-line"]')?.textContent ?? '')
        .replace(/\s+/g, ' ').trim().slice(0, 60)
    });
    const metadata = await fetchVideoMetadata(videoID);
    return { videoID, metadata };
  };

  const isVideoNew = element => {
    // Same lockup detection as getVideoData so wrapper elements (home
    // rich-items) are handled too; no lockup → not "new" (fail-open to the
    // default threshold).
    const lockupViewModel = findLockupViewModel(element);
    if (!lockupViewModel || !CONFIG.SELECTORS_BADGE_NEW) {
      return false;
    }
    const badges = lockupViewModel.querySelectorAll(CONFIG.SELECTORS_BADGE_NEW);
    // textContent instead of innerText: identical for these simple spans and
    // it also works under jsdom, where innerText is not implemented.
    return Array.from(badges).some(badge => badge?.textContent === CONFIG.TEXT_BADGE_NEW);
  };

  const clearCardMarkers = element => {
    delete element.dataset.noview_id;
    delete element.dataset.noview_views;
    delete element.dataset.noview_threshold_unmet;
    delete element.dataset.noview_channel_ids;
    delete element.dataset.noview_allowed_channel;
  };

  // Bounded retry state for cards whose metadata fetch failed (null view
  // count). WeakMap: an entry dies with its element, and the timer clears the
  // reference when it fires, so long sessions cannot accumulate stale cards.
  const metadataRetries = new WeakMap(); // element -> { retries, videoID, timer }

  const scheduleMetadataRetry = (element, videoID) => {
    if (!element.isConnected || !allowedPage) return;
    const current = metadataRetries.get(element);
    // A retry for the same video is already queued; never stack them.
    if (current && current.videoID === videoID && current.timer !== null) return;
    if (current && current.timer !== null) clearTimeout(current.timer);
    const retries = current && current.videoID === videoID ? current.retries : 0;
    if (retries >= METADATA_FETCH_MAX_RETRIES) {
      metadataRetries.delete(element);
      return;
    }
    const delay = Math.min(
      METADATA_RETRY_BASE_DELAY_MS * 2 ** retries,
      METADATA_RETRY_MAX_DELAY_MS
    );
    const state = { retries, videoID, timer: null };
    state.timer = setTimeout(() => {
      state.timer = null;
      if (!element.isConnected || !allowedPage) {
        metadataRetries.delete(element);
        return;
      }
      // Retry only while the card still shows the video that failed.
      const currentID = getVideoID(element);
      if (currentID !== videoID) {
        if (currentID === null) clearCardMarkers(element);
        metadataRetries.delete(element);
        return;
      }
      // Another path may have applied a real count meanwhile; reprocessing
      // would only clear and re-stamp the same markers.
      const applied = element.dataset.noview_views;
      if (applied !== undefined && applied !== '') {
        metadataRetries.delete(element);
        return;
      }
      metadataRetries.set(element, { retries: retries + 1, videoID, timer: null });
      reprocessAfterIDChange(element);
    }, delay);
    metadataRetries.set(element, state);
  };

  const doVideo = async element => {
    const data = await getVideoData(element);
    if (!data) {
      return false;
    }

    // The element may have been recycled onto another video (or a non-video
    // target) while the metadata was pending; never write this result onto it.
    const currentID = getVideoID(element);
    if (currentID !== data.videoID) {
      logDebug('Dropped stale video metadata', { videoID: data.videoID, element });
      // Recycled off-video: the old video's hidden state must not leak onto
      // whatever the node renders now.
      if (currentID === null) clearCardMarkers(element);
      return false;
    }

    element.dataset.noview_id = data.videoID;

    if (data.skipped) {
      // Playlist: stays visible (noview_views marker is set in finally),
      // never thresholded, never fetched.
      return false;
    }

    if (CONFIG.ALLOWED_CHANNEL_IDS.length) {
      delete element.dataset.noview_allowed_channel;
      if (data.allowedChannel) {
        // Through early check via DOM properties.
        element.dataset.noview_channel_ids = JSON.stringify([data.allowedChannel]);
        element.dataset.noview_allowed_channel = true;
        return false;
      } else if (data.metadata?.channelIDs?.size) {
        // Through metadata fetch from API.
        element.dataset.noview_channel_ids = JSON.stringify([...data.metadata.channelIDs]);
        if (CONFIG.ALLOWED_CHANNEL_IDS.some(id => data.metadata.channelIDs.has(id))) {
          element.dataset.noview_allowed_channel = true;
          return false;
        }
      }
    }

    if (data.metadata?.isUpcoming) {
      return false;
    }

    if (!data.metadata || data.metadata.viewCount === null) {
      logDebug('Unable to access views data', { videoID: data.videoID, element });
      // Transient (throttling, timeout, navigation-dropped request): retry a
      // bounded number of times instead of leaving the card unprocessed for
      // the rest of the page lifetime. The card stays visible meanwhile.
      scheduleMetadataRetry(element, data.videoID);
      return false;
    }

    const viewCount = parseInt(data.metadata.viewCount);
    let thresholdUnmet = null;

    if (CONFIG.VIEWS_THRESHOLD_LIVE !== null && data.metadata.isLive) {
      if (viewCount <= CONFIG.VIEWS_THRESHOLD_LIVE) {
        thresholdUnmet = CONFIG.VIEWS_THRESHOLD_LIVE;
      }
    } else {
      // Do not look for New badge if thresholds are identical.
      const isNew = CONFIG.VIEWS_THRESHOLD_NEW !== null &&
        (CONFIG.VIEWS_THRESHOLD_NEW !== CONFIG.VIEWS_THRESHOLD) &&
        isVideoNew(element);

      if (isNew) {
        if (viewCount <= CONFIG.VIEWS_THRESHOLD_NEW) {
          thresholdUnmet = CONFIG.VIEWS_THRESHOLD_NEW;
        }
      } else {
        if (viewCount <= CONFIG.VIEWS_THRESHOLD) {
          thresholdUnmet = CONFIG.VIEWS_THRESHOLD;
        }
      }
    }

    if (thresholdUnmet !== null) {
      logDebug(`Hid video (${viewCount} <= ${thresholdUnmet})`, { videoID: data.videoID, element });
      element.dataset.noview_threshold_unmet = thresholdUnmet;
    }

    element.dataset.noview_views = viewCount;
    return true;
  };

  // Shared registry so all watched cards share a single interval instead of
  // leaking one setInterval per element for the lifetime of the page.
  const elementsAwaitingIDChange = new Map(); // element -> last known video ID
  let videoIDWatchInterval = null;

  const reprocessAfterIDChange = element => {
    clearCardMarkers(element);
    doVideoWrapped(element);
  };

  const tickVideoIDWatch = () => {
    for (const [element, oldID] of [...elementsAwaitingIDChange]) {
      // Drop elements that are no longer in the document.
      if (!document.body.contains(element)) {
        elementsAwaitingIDChange.delete(element);
        continue;
      }
      // Only do thorough checks while an allowed page is showing; off-URL
      // leftovers keep their entry until the URL is allowed again or the
      // element leaves the document (handled above).
      if (!allowedPage) {
        continue;
      }
      const newID = getVideoID(element);
      if (newID && oldID !== newID) {
        elementsAwaitingIDChange.delete(element);
        reprocessAfterIDChange(element);
      } else if (!newID) {
        // Recycled into a non-video target: drop the old hidden state
        // (fail-open) instead of leaving the node styled from a stale video.
        elementsAwaitingIDChange.delete(element);
        clearCardMarkers(element);
      }
    }

    // Stop the shared timer when nothing is watched.
    if (!elementsAwaitingIDChange.size && videoIDWatchInterval !== null) {
      clearInterval(videoIDWatchInterval);
      videoIDWatchInterval = null;
    }
  };

  const waitForVideoIDChange = element => {
    const oldID = element.dataset.noview_id || getVideoID(element);
    if (!oldID) {
      return false;
    }

    elementsAwaitingIDChange.set(element, oldID);
    if (videoIDWatchInterval === null) {
      videoIDWatchInterval = setInterval(tickVideoIDWatch, 1000);
    }
    return true;
  };

  const doVideoWrapped = async element => {
    const startID = getVideoID(element);
    return doVideo(element)
      .finally(() => {
        // Do not stamp a recycled element: it now shows a different target.
        if (typeof element.dataset.noview_views === 'undefined' &&
          (startID === undefined || getVideoID(element) === startID)) {
          element.dataset.noview_views = '';
        }
        waitForVideoIDChange(element);
      });
  };

  const processNewElement = element => {
    if (isPartialElementInViewport(element)) {
      doVideoWrapped(element);
    } else {
      // If not in viewport, observe intersection.
      intersectionObserver.observe(element);
    }
  };

  /** DOM DISCOVERY **/

  // Performance-first element discovery. One shared MutationObserver replaces
  // the per-selector animation watcher: the callback only collects added
  // element nodes (no selector work), and selector matching runs once per
  // animation frame over just those subtrees — never over the whole document.
  // Work stays proportional to newly added DOM: processed or in-flight cards
  // are skipped (the ID watcher owns element reuse) and the queue is deduped
  // per page lifetime.
  const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
  // Hot mutation noise that can never be a video card. SVG internals are
  // excluded by the namespace check alone.
  const IGNORED_TAGS = new Set([
    'SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'HEAD', 'TEMPLATE', 'NOSCRIPT'
  ]);

  let seenCards = new WeakSet();
  let scanRoots = [];
  let scanFrame = null;

  const resetScanState = () => {
    // The intersection observer is recreated on every navigation, so targets
    // that were deferred to it must be collectable again by reconciliation.
    seenCards = new WeakSet();
    scanRoots = [];
    if (scanFrame !== null) {
      if (scanFrame.raf !== null) cancelAnimationFrame(scanFrame.raf);
      clearTimeout(scanFrame.timeout);
      scanFrame = null;
    }
  };

  const enqueueCard = element => {
    if (seenCards.has(element)) return;
    seenCards.add(element);
    // Processed (or in-flight) cards are only re-checked by the ID watcher.
    if (typeof element.dataset.noview_id !== 'undefined' ||
      typeof element.dataset.noview_views !== 'undefined') {
      return;
    }
    processNewElement(element);
  };

  const runScan = () => {
    const roots = scanRoots;
    scanRoots = [];
    const selector = CONFIG.SELECTORS_VIDEO;
    if (!selector) return;
    for (const root of roots) {
      if (!root.isConnected) continue;
      if (root.matches(selector)) {
        // A matched root is a card; descending further would double-process
        // the same card through nested selectors.
        enqueueCard(root);
      } else if (root.querySelector(selector)) {
        // Existence gate: the full match only runs when the subtree can hit.
        for (const element of root.querySelectorAll(selector)) {
          enqueueCard(element);
        }
      }
    }
  };

  const scheduleScan = () => {
    if (scanFrame !== null) return;
    const run = () => {
      if (scanFrame === null) return;
      const frame = scanFrame;
      scanFrame = null;
      if (frame.raf !== null) cancelAnimationFrame(frame.raf);
      clearTimeout(frame.timeout);
      runScan();
    };
    // Frame-aligned where possible; the timer is a safety net for background
    // tabs (rAF pauses there) and for timer-driven environments.
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : null;
    const timeout = setTimeout(run, 100);
    scanFrame = { raf, timeout };
  };

  const onMutations = mutations => {
    if (!allowedPage) return;
    let added = false;
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.namespaceURI !== HTML_NAMESPACE) continue;
        if (IGNORED_TAGS.has(node.tagName)) continue;
        scanRoots.push(node);
        added = true;
      }
    }
    if (added) scheduleScan();
  };

  const reconcileVideos = () => {
    if (!CONFIG.SELECTORS_VIDEO) return;
    for (const element of document.querySelectorAll(CONFIG.SELECTORS_VIDEO)) {
      enqueueCard(element);
    }
  };

  /** BOOT **/

  waitPageLoaded().then(() => {
    setupMetadataOnRecieve();

    // One observer for the page lifetime. The URL gate inside onMutations
    // decides whether collected mutations are acted on; boot and
    // navigate-finish reconciliation cover everything it skips.
    const mutationObserver = new MutationObserver(onMutations);
    mutationObserver.observe(document.documentElement, { childList: true, subtree: true });

    if (allowedPage) reconcileVideos();
  });
})();
