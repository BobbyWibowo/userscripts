// ==UserScript==
// @name               Bobby's Pixiv Utils
// @name:ja            Bobby's Pixiv Utils（pixiv便利ツール）
// @name:zh-CN         Bobby's Pixiv Utils（pixiv 实用工具）
// @name:zh-HK         Bobby's Pixiv Utils（pixiv 實用工具）
// @name:zh-TW         Bobby's Pixiv Utils（pixiv 實用工具）
// @namespace          https://github.com/BobbyWibowo
// @version            1.9.13
// @description        Mobile-friendly. "Edit bookmark" button, bookmark state filter, dates conversion, block AI-generated works, block by Pixiv tags, block by user IDs, UTags integration, and more!
// @description:ja     PC・スマホ対応。ブックマーク編集ボタン、ブックマーク表示フィルター、日付表示の変換、AI生成作品・タグ・ユーザーIDによるブロック、UTags連携など。
// @description:zh-CN  兼容电脑和手机。支持编辑收藏、按收藏状态筛选作品、转换日期格式，以及屏蔽 AI 生成作品、指定标签和用户 ID；还支持 UTags 集成等功能。
// @description:zh-HK  支援電腦及手機使用。提供「編輯收藏」按鈕、按收藏狀態過濾作品、轉換日期格式、屏蔽 AI 生成作品及指定標籤／用戶 ID，並支援 UTags 整合等功能。
// @description:zh-TW  支援電腦與手機。提供「編輯收藏」按鈕、依收藏狀態篩選作品、轉換日期格式、封鎖 AI 生成作品及指定標籤／使用者 ID，並支援 UTags 整合等功能。
// @author             Bobby Wibowo
// @license            MIT
// @match              *://www.pixiv.net/*
// @exclude            *://www.pixiv.net/setting*
// @exclude            *://www.pixiv.net/manage*
// @icon               https://www.google.com/s2/favicons?sz=64&domain=pixiv.net
// @run-at             document-start
// @grant              GM_addStyle
// @grant              GM_getValue
// @grant              GM_listValues
// @grant              GM_setValue
// @grant              GM_registerMenuCommand
// @grant              GM_unregisterMenuCommand
// @grant              unsafeWindow
// @grant              window.onurlchange
// @require            https://cdn.jsdelivr.net/npm/sentinel-js@0.0.7/dist/sentinel.min.js#sha256-S8rx06n8uSoJCmTdVlxdMN8x+vDYoC+++ssWvEj4M6s=
// @require            https://cdn.jsdelivr.net/npm/@floating-ui/core@1.8.0/dist/floating-ui.core.umd.min.js#sha256-ZZQNhmprbYMTlKS77ZntCjkzC6yYtkM4bZovh6Gh1do=
// @require            https://cdn.jsdelivr.net/npm/@floating-ui/dom@1.8.0/dist/floating-ui.dom.umd.min.js#sha256-YaRvlDxOmTeerwc0R4Ea7H6LjxINL2RjFuAbdpS8kKM=
// @require            https://cdn.jsdelivr.net/gh/BobbyWibowo/userscripts@f9962b5/src/lib/settings-panel.js#sha256=WmD1Ms69TJ/PciADZkoTzLLdT7+pbHoNzx9IRo7ERzg=
// @noframes
// ==/UserScript==

/* global sentinel, FloatingUIDOM, unsafeWindow */

(function () {
  'use strict';

  // Script-generated UI (settings panel, edit-bookmark panel, alert/prompt
  // dialog, toast stack, floating tooltip) never contains artwork cards. The
  // shared image observer skips these subtrees so it does not scan them with the
  // full SELECTORS_IMAGE preset list. Declared early so the lazily created
  // singletons can register themselves as soon as they mount. The set holds a
  // few persistent script UI roots once they mount, so the per-mutation check
  // stays cheap.
  const observedSkipRoots = new Set();
  let observedSettingsActive = false;

  const _LOG_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  });

  const _log = (prefix, message, ...args) => {
    if (typeof message === 'string') return console.log(prefix + message, ...args);
    return console.log(prefix, message, ...args);
  };

  const tlog = (...args) => _log(`[${_LOG_TIME_FORMAT.format(Date.now())}]: `, ...args);

  const log = (...args) => _log('[Pixiv Utils]: ', ...args);

  /** CONFIG **/

  /* Hard-coded default values.
   * Please use the script's Settings panel to configure these.
   */
  const ENV_DEFAULTS = {
    MODE: 'PROD',
    SETTINGS_LANGUAGE: 'auto',

    ENABLE_EDIT_BOOKMARK: true,
    ENABLE_FANCY_EDIT_BOOKMARK: true,
    ENABLE_TOGGLE_BOOKMARKED: true,

    TEXT_EDIT_BOOKMARK: null,
    TEXT_EDIT_BOOKMARK_TOOLTIP: null,

    TEXT_TOGGLE_BOOKMARKED: null,
    TEXT_TOGGLE_BOOKMARKED_TOOLTIP: null,
    TEXT_TOGGLE_BOOKMARKED_SHOW_ALL: null,
    TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED: null,
    TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED: null,

    SELECTORS_HOME: null,
    SELECTORS_OWN_PROFILE: null,
    SELECTORS_IMAGE: null,
    SELECTORS_IMAGE_TITLE: null,
    SELECTORS_IMAGE_ARTIST_AVATAR: null,
    SELECTORS_IMAGE_AUXILIARY_ELEMENTS: null,
    SELECTORS_IMAGE_CONTROLS: null,
    SELECTORS_IMAGE_BOOKMARKED: null,
    SELECTORS_EXPANDED_VIEW_IMAGE: null,
    SELECTORS_EXPANDED_VIEW_CONTROLS: null,
    SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE: null,
    SELECTORS_MULTI_VIEW: null,
    SELECTORS_MULTI_VIEW_CONTROLS: null,
    SELECTORS_FOLLOW_BUTTON_CONTAINER: null,
    SELECTORS_FOLLOW_BUTTON: null,
    SELECTORS_RECOMMENDED_USER_CONTAINER: null,
    SELECTORS_TAG_BUTTON: null,
    SELECTORS_COMMENT: null,

    DATE_CONVERSION: true,
    DATE_CONVERSION_LOCALES: 'en-GB',
    DATE_CONVERSION_OPTIONS: {
      hour12: true,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    },
    SELECTORS_DATE: null,

    REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME: false,
    REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME: false,

    SECTIONS_TOGGLE_BOOKMARKED: null,

    ENABLE_KEYBINDS: true,

    PIXIV_HIGHLIGHTED_TAGS: null,
    PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES: true,
    PIXIV_HIGHLIGHTED_TAGS_FAST: true,
    PIXIV_HIGHLIGHTED_BYPASS_BLOCK: false,
    PIXIV_HIGHLIGHTED_COLOR: '#32cd32',

    PIXIV_BLOCK_AI: false,
    PIXIV_BLOCKED_TAGS: null,
    PIXIV_BLOCKED_TAGS_COMBINE_REGEXES: true,
    PIXIV_BLOCKED_USERS: [],
    PIXIV_BLOCKED_TAGS_FAST: true,
    PIXIV_REMOVE_BLOCKED: false,

    ADD_IMAGE_ARTIST: true,
    LINK_COMMENT_USERNAMES: true,

    UTAGS_INTEGRATION: true,
    UTAGS_BLOCKED_TAGS: [],

    ENABLE_FLOATING_TOOLTIPS: true,
    FLOATING_TOOLTIPS_STATIONARY_DELAY: 500, // ms
    FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE: 3, // px
    FLOATING_TOOLTIPS_SHOW_DELAY: 500, // ms (keyboard focus)
    FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY: 350, // ms
    FLOATING_TOOLTIPS_OPTIONS: {
      placement: 'bottom',
      strategy: 'fixed',
      mainAxisOffset: 25, // px
      crossAxisOffset: 0, // px
      shiftPadding: 8, // px
      maxWidth: 350 // px
    },

    WAIT_FOR_POLL: 1000 // ms
  };

  // Mobile React hashed class names that change per deploy; keep the stable
  // prefixes in one place for selectors, CSS, and placement logic.
  const MOBILE_REACT_EXPANDED_VIEW_IMAGE = '[class*="style_illust-details-view_"]';
  const MOBILE_REACT_NOVEL_DETAILS_VIEW = '[class*="style_novel-details-view_"]';
  const MOBILE_REACT_EXPANDED_VIEW_CONTROLS = '[class*="style_work-interactions_"]';
  const MOBILE_REACT_SWIPE_DETECTOR = '[class*="style_swipe-detector_"]';
  const MOBILE_REACT_NATIVE_BOOKMARK = '[class*="style_works-bookmark-button_"]';
  const NOVEL_EXPANDED_VIEW_SECTION = 'main > section:has([data-ga4-label="work_content"])';
  const NOVEL_EXPANDED_VIEW_CONTENT = '[data-ga4-label="work_content"]';
  const EXPANDED_VIEW_NATIVE_BOOKMARK =
    'button.gtm-main-bookmark, a[href*="bookmark_add.php"]:not(.pixiv_utils_edit_bookmark)';

  /* Hard-coded preset values.
   * Specifying custom values will extend instead of replacing them.
   */
  const PRESETS = {
    SELECTORS_HOME: /*css*/`
      [data-ga4-label="page_root"]:not([data-ga4-entity-id])
    `,

    SELECTORS_OWN_PROFILE: /*css*/`
      /* desktop */
      a[href*="settings/profile"],
      /* mobile */
      .ui-button[href*="setting_profile.php"]
    `,

    SELECTORS_IMAGE: /*css*/`
      /* desktop */
      /* Thumbnails are matched without a src gate so cards are recognized at
         insertion even before the lazy thumbnail fills in (hover-popup cards and
         grid cards alike). The artwork link scopes the list and popup selectors;
         the bare thumbnail wrapper is scoped by its data-ga4-label instead.
         doImage re-runs a card once its real data is complete. */
      div[data-ga4-label="thumbnail"],
      ul:not(.stacclist) > li:has(
        a[href*="artworks/"] :is(img, figure),
        a[href*="novel/"],
        a[href*="collections/"] img
      ),
      ul > div:not(.list-none):has(
        a[href*="artworks/"] :is(img, figure),
        a[href*="novel/"] :is(img, figure),
        a[href*="collections/"] :is(img, figure)
      ):not(:has(
        > ul,
        .gtm-illust-recommend-thumbnail-link,
        .gtm-illust-toppage-recommend-user-profile,
        .gtm-dashboard-home-latest-works-edit-button,
        .gtm-commission-portal-follow-work,
        .gtm-commission-portal-new-work,
        a[href*="/contest/"],
        a[data-gtm-value][href*="/requests/"] /* requested illustrations */
      )),

      /* recommended works after bookmarking */
      figcaption ul > div > div:has(a[href*="artworks/"] :is(img, figure)),

      /* recommended users on home's illustrations tab */
      div:has(> div > div > div > a.gtm-illust-toppage-recommend-user-work[href*="artworks/"] :is(img, figure)),

      /* recommended users on home's novels tab */
      div:has(> div > div > div > div > a.gtm-novel-toppage-recommend-user-work[href*="/novel/"] :is(img, figure)),

      /* expanded view's artist sidebar */
      nav:not([style]) > div:has(
        a[href*="artworks/"] img,
        a[href*="novel/"]
      ),

      /* user profile popup */
      div[open] a[href*="users/"] ~ div > div:has(a[href*="artworks/"] img),
      div[open] div:has(a[href*="users/"]) + div > div:has(a[href*="artworks/"] img),

      /* request page's creator recommendation cards */
      div:has(> div > a.gtm-commission-portal-follow-work),
      div:has(> div > a.gtm-commission-portal-new-work),

      /* rankings page */
      ol > li:has(
        a[href*="artworks/"] :is(img, figure),
        a[href*="novel/"] :is(img, figure)
      ),

      /* recommended users after following */
      body > div > div[style*="translateY"] ul li.inline-block > div > div
        > div:has(a[href*="artworks/"] :is(img, figure)),


      /* mobile */
      /* Cards insert with a one-pixel data: placeholder that is replaced as the
         card loads, so thumbnail cards must not gate matching; the artwork data
         is already readable from the Vue instance at insertion. The novels
         editor's-picks selector is the exception and waits for a non-data cover. */
      .works-item-illust:has(.thumb),
      /* novel */
      .works-item:not(.works-item-illust):has(.thumb),
      /* novels page's editor's picks */
      .works-item-novel-editor-recommend:has(.cover:not([style^="data"])),
      /* discovery feed */
      [class*="works-item-illust_"]:has([class*="style_thumb"]),
      /* React mobile novels */
      [class*="style_works-item-novel_"]
    `,

    SELECTORS_IMAGE_TITLE: /*css*/`
      /* desktop */
      div > div:not([width]):not([height]) > a[href*="artworks/"],
      /* home's recommended works grid */
      [data-ga4-label="title_link"],
      /* discovery page's grid */
      .gtm-illust-recommend-title,
      /* following page */
      .gtm-followlatestpage-thumbnail-link,
      /* rankings page */
      a[href*="artworks/"]:has(> div[title]),
      /* mobile list view */
      .illust-info > a[class*="c-text"]
    `,

    SELECTORS_IMAGE_ARTIST_AVATAR: /*css*/`
      /* desktop */
      div > a[href*="users/"]:has(> div > img),
      /* home's recommended works grid */
      [data-ga4-label="user_icon_link"],
      .user .icon
    `,

    SELECTORS_IMAGE_AUXILIARY_ELEMENTS: /*css*/`
      span:has(> pixiv-icon[name*="Translation"]),
      /* illustrations page's popular projects section */
      div:has(> a[href*="/bookmark_detail"]),
      /* novels page's recommended works section */
      .gtm-novel-toppage-recommended-work-series
    `,

    SELECTORS_IMAGE_CONTROLS: /*css*/`
      div:has(
        > [data-ga4-label="bookmark_button"],
        > .gtm-illust-recommend-bookmark,
        > .gtm-main-bookmark,
        > button[type="button"] > svg
      ),
      /* mobile */
      .bookmark,
      .hSoPoc,
      /* mobile's rankings page */
      div[class*="style_bookmark_"]
    `,

    SELECTORS_IMAGE_BOOKMARKED: /*css*/`
      /* desktop */
      [data-ga4-label="bookmark_button"] svg.text-\\[\\#ff4060\\],
      /* mobile */
      .works-bookmark-button svg path[fill="#FF4060"],
      div[class*="style_works-bookmark-button_"] svg path[fill="#FF4060"]
    `,

    SELECTORS_EXPANDED_VIEW_IMAGE: /*css*/`
      /* desktop */
      main > section:has(figure) > div:first-of-type,
      /* mobile Vue */
      .illust-details-view,
      /* mobile React */
      ${MOBILE_REACT_EXPANDED_VIEW_IMAGE},
      ${MOBILE_REACT_NOVEL_DETAILS_VIEW}
    `,

    SELECTORS_EXPANDED_VIEW_CONTROLS: /*css*/`
      /* desktop */
      main div[style*="translateY"] section,
      /* mobile Vue */
      .work-interactions,
      /* mobile React */
      ${MOBILE_REACT_EXPANDED_VIEW_CONTROLS}
    `,

    SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE: /*css*/`
      main > section nav[style] > div > div:has(a[href])
    `,

    SELECTORS_MULTI_VIEW: /*css*/`
      [data-ga4-label="scroll_loader"] [data-ga4-label="work_content"]:has(a[href])
    `,

    SELECTORS_MULTI_VIEW_CONTROLS: /*css*/`
      div:has(> [data-ga4-label="bookmark_button"])
    `,

    SELECTORS_FOLLOW_BUTTON_CONTAINER: /*css*/`
      /* artist page's header */
      div:has(> div:first-child > h1):has(> div:nth-child(2) > [data-click-label="follow"]),
      /* artist hover popup */
      div[open] a[href*="users/"] + div,
      /* expanded view's artist bottom bar */
      main > section:has(figure) > :nth-child(2 of div),
      /* expanded view's artist sidebar */
      main:has(section figure) + aside > section:first-of-type,
      /* mobile's artist page */
      .user-details,
      /* mobile's expanded view */
      .user-details-card
    `,

    SELECTORS_FOLLOW_BUTTON: /*css*/`
      /* desktop */
      [data-click-label="follow"]:not([disabled]),
      /* mobile */
      .ui-button
    `,

    SELECTORS_RECOMMENDED_USER_CONTAINER: /*css*/`
      /* home's recommended users sidebar */
      section > .grid > :nth-child(2) .flex-col.gap-8:first-child .flex-row.items-center:not(.mr-auto),
      /* tags page's users tab */
      nav:has(a[href*="tags/"]) ~ h2:has(span) + div.grid > li.list-none,
      /* recommended users after following */
      body > div > div[style*="translateY"] ul li.inline-block,
      /* recommended users on home's illustrations tab */
      ul > div:has(.gtm-illust-toppage-recommend-user-profile),
      /* recommended users on home's novels tab */
      ul > div:has(.gtm-novel-toppage-recommend-user-profile)
    `,

    SELECTORS_TAG_BUTTON: /*css*/`
      :is(ul, div) > div:has(> a[href*="tags/"] div[title]),
      /* artist page */
      div > div:has(> a[href*="users/"] div[title^="#"]),
      /* home page's trending tags */
      [data-ga4-label="tags_carousel"] div[style*="gap:"] > div.snap-center,
      /* novel page's popular tags */
      ul > li:has(a.gtm-novel-toppage-tag-list)
    `,

    SELECTORS_COMMENT: /*css*/`
      ul[class*="CommentList_rootList_"] > li,
      ul[class*="ChildCommentList_list_"] > li[class*="ChildCommentList_item_"]
    `,

    SELECTORS_DATE: /*css*/`
      main > section:has(figure) figcaption div > time:first-of-type,
      /* "updated on" tooltip */
      body > div[id^="react-aria"][role="tooltip"] > div:first-of-type,
      /* mobile */
      .times,
      /* mobile React */
      [class*="style_times_"],
      [class*="reupload-info_"] .tooltip-text,
      /* mobile's "updated on" popup */
      .reupload-info .tooltip-text
    `,

    // Each section's selectorParent, selectorHeader, and selectorImagesContainer are normalized to single-line strings.
    SECTIONS_TOGGLE_BOOKMARKED: [
      // "Newest by followed" page
      {
        selectorParent: /*css*/`
          section:has(> div:nth-child(2) > div:first-child > div:first-child > span)
        `,
        selectorHeader: /*css*/`
          & > div:nth-child(2) > div:first-child:has(> div:first-child > span):has(> div:nth-child(2) span)
        `,
        selectorImagesContainer: /*css*/`
          & > div:nth-child(2) > div:first-child:has(> div:first-child > span):has(> div:nth-child(2) span) + div
        `
      },
      // "Newest by all" page
      {
        selectorParent: /*css*/`
          section:has(> div:nth-child(2) > nav:first-child > a[href*="/new"])
        `,
        selectorHeader: /*css*/`
          & > div:nth-child(2):has(> nav:first-child > a[href*="/new"])
        `,
        selectorImagesContainer: /*css*/`
          & > div:nth-child(2):has(> nav:first-child > a[href*="/new"]) + div
        `
      },
      // Artist page
      {
        selectorParent: /*css*/`
          :is(div, section):has(> div:first-child > div:first-child > div:first-child > h2[font-size][color="text2"])
        `,
        selectorHeader: /*css*/`
          & > div:has(> div:first-child > div:first-child > h2[font-size][color="text2"]):has(> div:first-child > div:first-child span)
        `,
        selectorImagesContainer: /*css*/`
          & > div:has(> div:first-child > div:first-child > h2[font-size][color="text2"]):has(> div:first-child > div:first-child span) ~ div:has(a[href*="artworks/"]:not([href*="users/"]), a[href*="novel/"]:not([href*="users/"]))
        `,
        sanityCheck: () => {
          // Skip if in own profile.
          return document.querySelector('a[href*="settings/profile"]');
        }
      },
      // Artist page's requests tab
      {
        selectorParent: /*css*/`
          section:has(> div:first-child > div:first-child > div:first-child > div:first-child > h2:not([font-size], [color]))
        `,
        selectorHeader: /*css*/`
          & > div:has(> div:first-child > div:first-child > div:first-child > h2:not([font-size], [color]))
        `,
        selectorImagesContainer: /*css*/`
          & > div:has(> div:first-child > div:first-child > div:first-child > h2:not([font-size], [color])) + ul
        `,
        sanityCheck: () => {
          // Skip if in own profile.
          return document.querySelector('a[href*="settings/profile"]');
        }
      },
      // Tags page
      {
        selectorParent: /*css*/`
          div[data-ga4-label="works_content"]
        `,
        selectorHeader: /*css*/`
          & > div:first-child > div:first-child
        `,
        selectorImagesContainer: /*css*/`
          & > div:first-child ~ div
        `
      },
      // Discovery page
      {
        selectorParent: /*css*/`
          div:has(> .gtm-illust-recommend-zone)
        `,
        selectorHeader: /*css*/`
          & > div:first-child > div.grid > div.flex
        `,
        selectorImagesContainer: /*css*/`
          & > .gtm-illust-recommend-zone
        `,
        // Discovery only recommends unbookmarked works, so "show bookmarked"
        // has nothing to show. Preset-only metadata; custom sections cannot set it.
        allowedModes: [0, 1]
      },
      // Rankings page
      {
        selectorParent: /*css*/`
          div[style*="--street-main-ranking-height"] div:has(> nav, > h1, > ol)
        `,
        selectorHeader: /*css*/`
          & > div:has(+ ol)
        `,
        selectorImagesContainer: /*css*/`
          & > ol
        `
      },
      // Mobile artist page's illustrations/bookmarks tab, following page, tags page
      {
        selectorParent: /*css*/`
          .v-nav-tabs + div:not(.header-buttons),
          .nav-tab + div,
          .search-nav-config + div
        `,
        selectorHeader: /*css*/`
          .pager-view-nav
        `,
        selectorImagesContainer: /*css*/`
          .works-grid-list
        `,
        sanityCheck: () => {
          // Skip if in own profile (intended for bookmarks page).
          return document.querySelector('.ui-button[href*="/settings/profile"]');
        }
      },
      // Mobile artist page's home tab
      {
        selectorParent: /*css*/`
          .work-set > div
        `,
        selectorHeader: /*css*/`
          .title-line > div:last-child
        `,
        selectorImagesContainer: /*css*/`
          .works-grid-list
        `
      },
      // Mobile rankings page
      {
        selectorParent: /*css*/`
          div[class*="style_ranking-page_"]
        `,
        selectorHeader: /*css*/`
          & > div[class*="style_header-buttons_"]
        `,
        selectorImagesContainer: /*css*/`
          & > div[class*="style_header-buttons_"] ~ div:not([class]):not([style])
        `
      }
    ],

    // To ensure any custom values will be inserted into array, or combined together if also an array.
    PIXIV_HIGHLIGHTED_TAGS: [],

    PIXIV_BLOCKED_TAGS: [],

    UTAGS_BLOCKED_TAGS: ['block', 'hide']
  };

  const ENV_KEYS = Object.keys(ENV_DEFAULTS);
  const settingOrDefault = (key, value) => value ?? ENV_DEFAULTS[key];
  const normalizeStoredValue = (key, value) =>
    value === null && Object.hasOwn(ENV_DEFAULTS, key) && ENV_DEFAULTS[key] !== null
      ? ENV_DEFAULTS[key]
      : value;
  const getSetting = key => settingOrDefault(key, GM_getValue(key, ENV_DEFAULTS[key]));

  const ENV = {};
  const existingKeys = new Set(GM_listValues());
  for (const key of ENV_KEYS) {
    if (!existingKeys.has(key)) GM_setValue(key, ENV_DEFAULTS[key]);
    // Fall back to the default for nullish stored values without rewriting storage.
    ENV[key] = getSetting(key);
  }

  // Persisted settings can be corrupted by direct edits in a userscript
  // manager. Validate every stored value's shape at startup and replace
  // offenders with their defaults in memory (storage is left untouched), so
  // one bad setting cannot abort initialization. Every problem is reported
  // with the setting's name.
  const isPlainStoredObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isStoredTagRule = entry => typeof entry === 'string' ||
    (Array.isArray(entry) && typeof entry[0] === 'string' && (entry.length === 1 || typeof entry[1] === 'string'));
  const isStoredBlockedTagRule = entry => isStoredTagRule(entry) ||
    (isPlainStoredObject(entry) &&
      typeof entry.value === 'string' &&
      (entry.regex === undefined || typeof entry.regex === 'boolean') &&
      (entry.flags === undefined || typeof entry.flags === 'string') &&
      (entry.blockHighlighted === undefined || typeof entry.blockHighlighted === 'boolean'));
  const sanitizeStoredTagRules = (value, highlighted = true) => {
    const malformed = [];
    const sanitized = [];
    value.forEach((entry, index) => {
      if (highlighted) {
        if (isStoredTagRule(entry)) {
          sanitized.push(entry);
        } else if (isPlainStoredObject(entry) && Array.isArray(entry.tags) && entry.tags.every(isStoredTagRule)) {
          sanitized.push({
            tags: entry.tags,
            ...(typeof entry.name === 'string' ? { name: entry.name } : {}),
            ...(typeof entry.color === 'string' ? { color: entry.color } : {})
          });
        } else {
          malformed.push(`item ${index}`);
        }
      } else if (isStoredBlockedTagRule(entry)) {
        sanitized.push(entry);
      } else {
        malformed.push(`item ${index}`);
      }
    });
    return { sanitized, malformed };
  };
  const isStoredUserId = value => typeof value === 'string' && /^[0-9]+$/.test(value);

  for (const key of ENV_KEYS) {
    const value = ENV[key];
    const fallback = ENV_DEFAULTS[key];
    const resetToDefault = reason => {
      console.error(`[Pixiv Utils]: Invalid stored value for ${key} (${reason}); using the default instead. Stored value =`, value);
      ENV[key] = fallback;
    };

    if (key.startsWith('SELECTORS_')) {
      if (value !== null && typeof value !== 'string' &&
        !(Array.isArray(value) && value.every(entry => typeof entry === 'string'))) {
        resetToDefault('expected a selector string, an array of strings, or null');
      }
    } else if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
      if (value !== null && !Array.isArray(value)) resetToDefault('expected an array of sections or null');
    } else if (key === 'PIXIV_BLOCKED_TAGS' || key === 'PIXIV_HIGHLIGHTED_TAGS') {
      if (typeof value === 'string') {
        // Legacy comma-separated literal tags.
        ENV[key] = value.split(',').map(entry => entry.trim()).filter(Boolean);
      } else if (value !== null) {
        if (!Array.isArray(value)) {
          resetToDefault('expected an array of rules or null');
        } else {
          const { sanitized, malformed } = sanitizeStoredTagRules(
            value,
            key === 'PIXIV_HIGHLIGHTED_TAGS'
          );
          if (malformed.length) {
            console.error(`[Pixiv Utils]: Ignoring malformed rule(s) ${malformed.join(', ')} in ${key}.`);
            ENV[key] = sanitized.length ? sanitized : null;
          }
        }
      }
    } else if (key === 'PIXIV_BLOCKED_USERS') {
      if (value !== null && (!Array.isArray(value) || !value.every(isStoredUserId))) {
        resetToDefault('expected an array of user ID strings or null');
      }
    } else if (key === 'UTAGS_BLOCKED_TAGS') {
      if (typeof value === 'string') {
        ENV[key] = value.split(',').map(entry => entry.trim()).filter(Boolean);
      } else if (value !== null && (!Array.isArray(value) || !value.every(entry => typeof entry === 'string'))) {
        resetToDefault('expected an array of tags or null');
      }
    } else if (key === 'MODE') {
      if (value !== 'PROD' && value !== 'DEBUG') resetToDefault('expected "PROD" or "DEBUG"');
    } else if (key === 'SETTINGS_LANGUAGE') {
      if (!['auto', 'en', 'ja', 'zh', 'zh-CN', 'zh-HK', 'zh-TW', 'zh-Hant'].includes(value)) {
        resetToDefault('expected a supported language or "auto"');
      }
    } else if (key === 'PIXIV_HIGHLIGHTED_COLOR') {
      if (typeof value !== 'string') resetToDefault('expected a color string');
    } else if (key === 'DATE_CONVERSION_OPTIONS' || key === 'FLOATING_TOOLTIPS_OPTIONS') {
      if (value !== null && !isPlainStoredObject(value)) resetToDefault('expected an options object or null');
    } else if (key === 'DATE_CONVERSION_LOCALES') {
      if (typeof value !== 'string') resetToDefault('expected a locale string');
    } else if (key.startsWith('TEXT_')) {
      if (value !== null && typeof value !== 'string') resetToDefault('expected a string or null');
    } else if (key === 'WAIT_FOR_POLL' || key.startsWith('FLOATING_TOOLTIPS_')) {
      if (!Number.isSafeInteger(value) || value < 0) resetToDefault('expected a non-negative integer');
    } else if (typeof fallback === 'boolean') {
      if (typeof value !== 'boolean') resetToDefault('expected a boolean');
    }
  }

  // UI preferences are read straight from storage at their consumption sites.
  const preferenceValidators = {
    PREF_TOGGLE_BOOKMARKED_MODE: value => [0, 1, 2].includes(value),
    PREF_EDIT_BOOKMARK_SORT_REVERSED: value => typeof value === 'boolean',
    PREF_TOGGLE_BLOCKED: value => typeof value === 'boolean'
  };
  for (const [key, isValid] of Object.entries(preferenceValidators)) {
    if (!existingKeys.has(key)) continue;
    const value = GM_getValue(key, null);
    if (value === null || isValid(value)) continue;
    console.error(`[Pixiv Utils]: Invalid stored value for ${key}; using the default instead. Stored value =`, value);
    GM_setValue(key, key === 'PREF_TOGGLE_BOOKMARKED_MODE' ? 0 : false);
  }

  const _debugMode = ENV.MODE !== 'PROD';

  // Settings UI and button text translations.
  // zh-CN aliases zh; missing/empty strings fall back to en individually.
  const I18N = {
    en: {
      // App and language.
      settingsTitle: 'Pixiv Utils',
      'tab.General': 'General',
      'tab.Bookmarks': 'Bookmarks',
      'tab.Filtering': 'Filtering',
      'tab.Users': 'Users',
      'tab.Highlights': 'Highlights',
      'tab.Tooltips': 'Tooltips',
      'tab.UTags': 'UTags',
      'tab.Advanced': 'Advanced',
      'tab.Backup': 'Backup',
      'language.auto': 'Auto (browser language)',
      'language.en': 'English',
      'language.ja': 'Japanese',
      'language.zh-CN': 'Chinese (Simplified)',
      'language.zh-HK': 'Chinese (Traditional, Hong Kong)',
      'language.zh-TW': 'Chinese (Traditional, Taiwan)',
      // General settings.
      'label.MODE': 'Debug mode',
      'label.WAIT_FOR_POLL': 'Element polling interval (ms)',
      'label.SETTINGS_LANGUAGE': 'Settings language',
      'label.ENABLE_KEYBINDS': 'Keyboard shortcuts',
      'field.debugInfo': 'Show debug messages in the browser console.',
      'field.waitForPoll': 'Interval between checks for elements the script is waiting to find. Lower values check more often; higher values reduce polling frequency.',
      'field.languageInfo': 'Use your browser language or choose one. Missing translations fall back to English.',
      'field.keybindInfo': 'Shift+B: Edit bookmark.\nB: Jump to artwork (Pixiv handles bookmarking).\nLeft/Right Arrow: Navigate supported lists.\nInactive while typing or holding Ctrl/Alt/Meta.',
      // Bookmark settings and editor.
      'label.ENABLE_EDIT_BOOKMARK': 'Show Edit Bookmark button',
      'label.ENABLE_FANCY_EDIT_BOOKMARK': 'Enable fancy Edit Bookmark panel',
      'label.ENABLE_TOGGLE_BOOKMARKED': 'Show bookmark filter button',
      'label.TEXT_EDIT_BOOKMARK': 'Edit Bookmark button text',
      'label.TEXT_EDIT_BOOKMARK_TOOLTIP': 'Edit Bookmark tooltip',
      'label.TEXT_TOGGLE_BOOKMARKED': 'Bookmark filter button text (always shown)',
      'label.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': 'Bookmark filter tooltip',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': 'When showing all',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': 'When showing bookmarked',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': 'When showing unbookmarked',
      'text.TEXT_EDIT_BOOKMARK': '✏️',
      'text.TEXT_EDIT_BOOKMARK_TOOLTIP': 'Edit bookmark',
      'text.TEXT_TOGGLE_BOOKMARKED': '❤️',
      'text.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': 'Cycle bookmarked display (Right-Click to cycle back)',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': 'Show all',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': 'Show bookmarked',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': 'Show not bookmarked',
      'label.SECTIONS_TOGGLE_BOOKMARKED': 'Bookmark filter sections',
      'bookmark.stateHeading': 'Bookmark filter state labels',
      'bookmark.stateInfo': 'One of these appears after the button text, depending on which artworks are shown.',
      'field.bookmarkFilterTextInfo': 'This stays visible before the changing state label (for example, “❤️ Show all”).',
      'field.fancyPanelInfo': 'Editing bookmarks will not live-update Pixiv\'s native bookmark button.',
      'editBookmark.noTags': 'No tags found.',
      'editBookmark.loadFailed': 'Failed to load tags.',
      'editBookmark.saveFailed': 'Failed to update bookmark.',
      'editBookmark.partialSaveFailed': 'The bookmark was only partially updated. Some changes were saved, but others failed: {error}',
      'editBookmark.public': 'Public',
      'editBookmark.private': 'Private',
      'action.refresh': 'Refresh',
      'action.createTag': 'Create a tag',
      'action.sort': 'Toggle sort order',
      'toast.bookmarkUpdated': 'Bookmark updated ✓',
      // Rule editor.
      'rule.new': 'New rule',
      'rule.tagPattern': 'Tag or regex',
      'rule.regex': 'Use regex',
      'rule.flags': 'Flags',
      'rule.patternPlaceholder': 'Enter tag or regex',
      'rule.regexInfo': 'Allowed flags: i (ignore case), u (Unicode), v (Unicode sets). Do not combine u and v.',
      'rule.add': 'Add tag',
      'rule.addGroup': 'Add tag or colored group',
      'rule.addInGroup': 'Add tag',
      'rule.type': 'Type',
      'rule.single': 'Tag or regex',
      'rule.colored': 'Colored group',
      'rule.groupName': 'Group name',
      'rule.groupColor': 'Group color',
      'rule.groupTags': 'Group tags',
      'rule.collapse': 'Collapse tags',
      'rule.expand': 'Expand tags',
      'rule.blockHighlighted': 'Block even when highlighted',
      'rule.listRequired': 'Expected a list of rules.',
      'rule.needsText': '{location}: enter a tag or regex.',
      'rule.itemLocation': '{tab} tab, item {item}',
      'rule.groupItemLocation': '{tab} tab, group {group}, item {item}',
      'rule.groupLocation': 'Group {number}',
      'rule.location': 'Rule {number}',
      'rule.blockedLocation': 'Blocked rules',
      'rule.groupNeedsTags': '{tab} tab, group {number}: add a tag list.',
      'rule.invalidRegex': '{location}: {error}',
      'rule.combinedRegex': '{location}: combined regex ({flags}): {error}',
      'rule.noFlags': 'no flags',
      'field.combineRegexInfo': 'Faster matching, but anchors and lookbehinds may behave differently when combined.',
      'text.explicitEmpty': 'Use empty text',
      'text.fallback': 'Leave blank to use the localized default. Select "Use empty text" to save an empty value.',
      // Filtering settings.
      'label.PIXIV_BLOCKED_TAGS': 'Blocked tags',
      'label.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES': 'Combine regex patterns',
      'label.PIXIV_BLOCKED_TAGS_FAST': 'Stop at first block match',
      'label.PIXIV_BLOCK_AI': 'Block AI-generated artwork',
      'label.PIXIV_REMOVE_BLOCKED': 'Remove blocked artwork',
      'field.removeBlockedInfo': 'Removes blocked artwork from the page in the React layout, even when that layout is served on mobile. The Vue layout keeps blocked cards in place and overlays them instead, because removing them interferes with Pixiv\'s in-place navigation. Skipped in compact areas such as sidebars, popups, and the expanded view artist bar.',
      'field.blockAiInfo': 'Only blocks artwork marked as AI-generated by its artist.',
      // User settings.
      'label.ADD_IMAGE_ARTIST': 'Add artist tag to image cards',
      'label.LINK_COMMENT_USERNAMES': 'Clickable usernames in comments',
      'field.artistTagInfo': 'Adds an artist link to image cards that have no visible native artist link. Skipped on user profile pages (except bookmarks) and in compact areas such as sidebars, popups, and selected recommendation lists.',
      'field.commentUsernameInfo': 'Links comment authors to their profile using the existing user link in each comment. Also applies when an expanded artwork page uses the React layout on mobile. Comments without an existing user link are left unchanged.',
      'label.PIXIV_BLOCKED_USERS': 'Blocked user IDs',
      'users.add': 'Add user ID',
      'users.id': 'User ID',
      'users.invalid': 'Enter digits only for each user ID.',
      'users.info': 'Block artwork from these Pixiv users.',
      // Highlight settings.
      'label.PIXIV_HIGHLIGHTED_TAGS': 'Highlighted tags',
      'label.PIXIV_HIGHLIGHTED_COLOR': 'Default highlight color',
      'label.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES': 'Combine regex patterns',
      'label.PIXIV_HIGHLIGHTED_TAGS_FAST': 'Stop after first matching colored group',
      'label.PIXIV_HIGHLIGHTED_BYPASS_BLOCK': 'Do not block highlighted artwork',
      'field.highlightInfo': 'Leave blank for the default (#32cd32). Use "transparent" to hide borders without disabling highlight bypass.',
      'field.highlightFastInfo': 'An uncolored match still checks later groups for an explicit color. If none match, the default color is used.',
      'field.highlightBypassInfo': 'Does not override UTags blocking or blocked tags marked "Block even when highlighted".',
      // Tooltip settings.
      'label.ENABLE_FLOATING_TOOLTIPS': 'Use Floating UI tooltips',
      'label.FLOATING_TOOLTIPS_STATIONARY_DELAY': 'Stationary mouse delay',
      'label.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE': 'Mouse movement tolerance',
      'label.FLOATING_TOOLTIPS_SHOW_DELAY': 'Keyboard focus delay',
      'label.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY': 'Touch-and-hold delay',
      'label.FLOATING_TOOLTIPS_OPTIONS': 'Floating UI options',
      'field.delayInfo': 'Delay after the mouse stops (ms).',
      'field.toleranceInfo': 'Allowed mouse movement (px).',
      'field.floatingShowDelay': 'Delay for keyboard focus (ms).',
      'field.floatingTouchHoldDelay': 'Hold duration before showing a tooltip on touchscreens (ms).',
      'field.floatingJson': 'Floating UI positioning options (JSON).',
      // UTags integration.
      'label.UTAGS_INTEGRATION': 'Enable UTags integration',
      'label.UTAGS_BLOCKED_TAGS': 'Blocked UTags',
      'utags.add': 'Add blocked UTag',
      'utags.tag': 'UTag',
      'utags.info': "Adds to the built-in 'block' and 'hide' tags.",
      // Advanced settings: selectors and date formatting.
      'label.SELECTORS_HOME': 'Home page selectors',
      'label.SELECTORS_OWN_PROFILE': 'Own profile selectors',
      'label.SELECTORS_IMAGE': 'Image card selectors',
      'label.SELECTORS_IMAGE_TITLE': 'Image title selectors',
      'label.SELECTORS_IMAGE_ARTIST_AVATAR': 'Artist avatar selectors',
      'label.SELECTORS_IMAGE_AUXILIARY_ELEMENTS': "Image's auxiliary element selectors",
      'label.SELECTORS_IMAGE_CONTROLS': 'Image control selectors',
      'label.SELECTORS_IMAGE_BOOKMARKED': 'Bookmark indicator selectors',
      'label.SELECTORS_EXPANDED_VIEW_IMAGE': 'Expanded view selectors',
      'label.SELECTORS_EXPANDED_VIEW_CONTROLS': 'Expanded view control selectors',
      'label.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE': "Expanded view's artist bottom bar selectors",
      'label.SELECTORS_MULTI_VIEW': 'Multi-view selectors',
      'label.SELECTORS_MULTI_VIEW_CONTROLS': 'Multi-view control selectors',
      'label.SELECTORS_FOLLOW_BUTTON_CONTAINER': 'Follow button container selectors',
      'label.SELECTORS_FOLLOW_BUTTON': 'Follow button selectors',
      'label.SELECTORS_RECOMMENDED_USER_CONTAINER': 'Recommended user container selectors',
      'label.SELECTORS_TAG_BUTTON': 'Tag button selectors',
      'label.SELECTORS_COMMENT': 'Comment selectors',
      'label.SELECTORS_DATE': 'Date element selectors',
      'label.DATE_CONVERSION': 'Convert dates',
      'label.DATE_CONVERSION_LOCALES': 'Date locale',
      'label.DATE_CONVERSION_OPTIONS': 'Date format',
      'label.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME': 'Hide novel recommendations on Home',
      'label.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME': 'Hide collections recommendations on Home',
      'selector.heading': 'Custom CSS selectors',
      'field.selectorInfo': 'Extra CSS selectors are added to the built-in ones, not used in place of them. Enter one CSS selector per line.',
      'field.dateInfo': 'Customize date display with Intl.DateTimeFormat options.',
      'sections.add': 'Add section',
      'sections.parent': 'Parent selectors',
      'sections.header': 'Header selectors',
      'sections.images': 'Images container selectors',
      'sections.info': 'Adds to the built-in sections. Enter one selector per line; built-in checks stay in place.',
      'date.unspecified': 'Default',
      'date.systemTimezone': 'System time zone',
      'date.example': 'Example: {value}',
      'date.invalid': 'Invalid combination: {error}',
      'date.expectedObject': 'Expected a date formatting options object.',
      'date.weekday': 'Weekday',
      'date.era': 'Era',
      'date.year': 'Year',
      'date.month': 'Month',
      'date.day': 'Day',
      'date.dayPeriod': 'Day period',
      'date.hour': 'Hour',
      'date.minute': 'Minute',
      'date.second': 'Second',
      'date.fractionalSecondDigits': 'Fractional seconds',
      'date.hour12': '12-hour clock',
      'date.hourCycle': 'Hour cycle',
      'date.timeZoneName': 'Time zone name',
      'date.dateStyle': 'Date style',
      'date.timeStyle': 'Time style',
      'date.localeMatcher': 'Locale matcher',
      'date.formatMatcher': 'Format matcher',
      'date.timeZone': 'Time zone',
      'date.calendar': 'Calendar',
      'date.numberingSystem': 'Numbering system',
      'list.position': 'Move to position (1-{max})',
      'list.drag': 'Drag to reorder',
      'list.dragKeyboard': 'Drag to reorder, or use arrow keys to move',
      // Backup and import/export.
      'label.BACKUP_TOOLS': 'Import / Export settings',
      'backup.intro': 'Export all saved settings except interface preferences. Import only updates the keys provided.',
      'backup.placeholder': 'Paste settings JSON or choose a file...',
      'backup.aria': 'Settings JSON',
      'backup.export': 'Export',
      'backup.copy': 'Copy',
      'backup.download': 'Download',
      'backup.choose': 'Choose file',
      'backup.import': 'Import',
      'alert.title': 'Notice',
      'alert.ok': 'OK',
      'backup.emptyCopy': 'Export settings first.',
      'backup.copied': 'Text copied to clipboard.',
      'backup.clipboardFailed': "Couldn't copy automatically. The text is selected for manual copying.",
      'backup.emptyDownload': 'Export settings first.',
      'backup.fileError': 'Could not read file: {error}',
      'backup.emptyImport': 'Paste settings JSON or choose a file first.',
      'backup.importConfirm': 'Import {count} setting(s)?\n\nProvided keys will overwrite saved values. Other keys will stay unchanged. Unsaved edits in Settings will be lost.',
      'backup.imported': 'Settings imported. Reload the page to apply changes.',
      'backup.importError': 'Could not import settings: {error}',
      'backup.objectError': 'Expected a JSON object.',
      'backup.emptyObject': 'The imported object is empty.',
      // Shared actions and feedback.
      'action.settings': 'Settings',
      'action.clearCaches': 'Clear caches',
      'action.reload': 'Reload page',
      'action.save': 'Save',
      'action.saved': 'Saved ✓',
      'action.cancel': 'Cancel',
      'action.reset': 'Reset',
      'action.importExport': 'Import / Export',
      'action.close': 'Close',
      'action.moveUp': 'Move up',
      'action.moveDown': 'Move down',
      'action.deleteItem': 'Delete item',
      'action.showBlockedItems': 'Show blocked items',
      'action.hideBlockedItems': 'Hide blocked items',
      'message.save': 'Settings saved. Reload the page to apply changes.',
      'message.reset': 'Settings reset. Reload the page to apply changes.',
      'message.resetConfirm': 'Reset all settings to their defaults?',
      'message.cancelConfirm': 'Discard unsaved changes?',
      'message.openError': 'Failed to open settings: {error}',
      'message.validation': '{key}: {error}',
      'toast.settingsUnsaved': 'Your settings changes are still unsaved.',
      'toast.selectorsRebuilt': 'CSS selectors were rebuilt and cached.',
      'toast.cachesCleared': 'Caches cleared ✓',
      'toast.blockedItemsShown': 'Blocked items are now visible ✓',
      'toast.blockedItemsHidden': 'Blocked items are now hidden ✓',
      'validation.object': 'Expected a JSON object.',
      'validation.arrayNull': 'Expected an array or null.',
      'validation.arrayObjects': 'Expected an array of objects.',
      'validation.string': 'Expected a string.',
      'validation.positiveInteger': 'Enter a positive whole number.',
      'validation.localeRequired': 'Enter a valid locale such as en-GB.',
      // Runtime tooltip text.
      'tooltip.highlightedBy': 'Highlighted by:',
      'tooltip.blockedBy': 'Blocked by:',
      'tooltip.blockableBy': 'Blockable by:',
      'tooltip.skippedDueTo': 'Skipped due to:',
      'tooltip.tags': 'Tags: {tags}',
      'tooltip.userId': 'User ID: {id}',
      'tooltip.aiGenerated': 'AI-generated',
      'tooltip.inOwnProfile': 'In own profile',
      'tooltip.imageBookmarked': 'Image is bookmarked',
      'tooltip.imageHighlighted': 'Image is highlighted',
      'tooltip.utag': 'UTag: {tag}',
    },
    ja: {
      // App and language.
      settingsTitle: 'Pixiv Utils',
      'tab.General': '一般',
      'tab.Bookmarks': 'ブックマーク',
      'tab.Filtering': 'フィルタリング',
      'tab.Users': 'ユーザー',
      'tab.Highlights': 'ハイライト',
      'tab.Tooltips': 'ツールチップ',
      'tab.UTags': 'UTags',
      'tab.Advanced': '詳細設定',
      'tab.Backup': 'バックアップ',
      'language.auto': '自動（ブラウザーの言語）',
      'language.en': '英語',
      'language.ja': '日本語',
      'language.zh-CN': '中国語（簡体字）',
      'language.zh-HK': '中国語（繁体字・香港）',
      'language.zh-TW': '中国語（繁体字・台湾）',
      // General settings.
      'label.MODE': 'デバッグモード',
      'label.WAIT_FOR_POLL': '要素のポーリング間隔（ミリ秒）',
      'label.SETTINGS_LANGUAGE': '設定画面の言語',
      'label.ENABLE_KEYBINDS': 'キーボードショートカット',
      'field.debugInfo': 'ブラウザーのコンソールにデバッグメッセージを表示します。',
      'field.waitForPoll': 'スクリプトが検出を待っている要素を確認する間隔です。値を小さくすると確認頻度が上がり、大きくするとポーリング頻度が下がります。',
      'field.languageInfo': 'ブラウザーの言語を使用するか、言語を選択してください。翻訳がない項目は英語で表示されます。',
      'field.keybindInfo': 'Shift+B：ブックマークを編集。\nB：作品ページに移動（ブックマーク操作は pixiv 側で処理）。\n左右矢印キー：対応する一覧内を移動。\n文字入力中、または Ctrl／Alt／Meta キーを押している間は無効です。',
      // Bookmark settings and editor.
      'label.ENABLE_EDIT_BOOKMARK': '「ブックマークを編集」ボタンを表示',
      'label.ENABLE_FANCY_EDIT_BOOKMARK': '「ブックマーク編集」パネルを有効にする',
      'label.ENABLE_TOGGLE_BOOKMARKED': 'ブックマーク表示フィルターボタンを表示',
      'label.TEXT_EDIT_BOOKMARK': '「ブックマークを編集」ボタンのテキスト',
      'label.TEXT_EDIT_BOOKMARK_TOOLTIP': '「ブックマークを編集」のツールチップ',
      'label.TEXT_TOGGLE_BOOKMARKED': '表示フィルターボタンのテキスト（常に表示）',
      'label.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '表示フィルターボタンのツールチップ',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': 'すべて表示する場合',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': 'ブックマーク済みのみ表示する場合',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '未ブックマークのみ表示する場合',
      'text.TEXT_EDIT_BOOKMARK': '✏️',
      'text.TEXT_EDIT_BOOKMARK_TOOLTIP': 'ブックマークを編集',
      'text.TEXT_TOGGLE_BOOKMARKED': '❤️',
      'text.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': 'ブックマークの表示を切り替え（右クリックで逆順に切り替え）',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': 'すべて表示',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': 'ブックマーク済みのみ表示',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '未ブックマークのみ表示',
      'label.SECTIONS_TOGGLE_BOOKMARKED': 'ブックマーク表示フィルターの対象セクション',
      'bookmark.stateHeading': 'ブックマーク表示フィルターの状態ラベル',
      'bookmark.stateInfo': '表示対象の作品に応じて、これらのいずれかがボタンのテキストの後ろに表示されます。',
      'field.bookmarkFilterTextInfo': '切り替わる状態ラベルの前に常に表示されます（例：「❤️ すべて表示」）。',
      'field.fancyPanelInfo': 'このパネルでブックマークを編集しても、pixiv標準のブックマークボタンにはリアルタイムで反映されません。',
      'editBookmark.noTags': 'タグが見つかりません。',
      'editBookmark.loadFailed': 'タグの読み込みに失敗しました。',
      'editBookmark.saveFailed': 'ブックマークの更新に失敗しました。',
      'editBookmark.partialSaveFailed': 'ブックマークは一部のみ更新されました。一部の変更は保存されましたが、残りの変更は失敗しました：{error}',
      'editBookmark.public': '公開',
      'editBookmark.private': '非公開',
      'action.refresh': '再読み込み',
      'action.createTag': 'タグを作成',
      'action.sort': '並び順を切り替え',
      'toast.bookmarkUpdated': 'ブックマークを更新しました ✓',
      // Rule editor.
      'rule.new': '新しいルール',
      'rule.tagPattern': 'タグまたは正規表現',
      'rule.regex': '正規表現を使用',
      'rule.flags': 'フラグ',
      'rule.patternPlaceholder': 'タグまたは正規表現を入力',
      'rule.regexInfo': '使用可能なフラグ：i（大文字・小文字を無視）、u（Unicode）、v（Unicode 集合）。u と v は併用不可。',
      'rule.add': 'タグを追加',
      'rule.addGroup': 'タグまたは色付きグループを追加',
      'rule.addInGroup': 'タグを追加',
      'rule.type': '種類',
      'rule.single': 'タグまたは正規表現',
      'rule.colored': '色付きグループ',
      'rule.groupName': 'グループ名',
      'rule.groupColor': 'グループの色',
      'rule.groupTags': 'グループ内のタグ',
      'rule.collapse': 'タグを折りたたむ',
      'rule.expand': 'タグを展開',
      'rule.blockHighlighted': 'ハイライト時もブロック',
      'rule.listRequired': 'ルールのリストを指定してください。',
      'rule.needsText': '{location}：タグまたは正規表現を入力してください。',
      'rule.itemLocation': '{tab}タブの項目 {item}',
      'rule.groupItemLocation': '{tab}タブ、グループ {group} の項目 {item}',
      'rule.groupLocation': 'グループ {number}',
      'rule.location': 'ルール {number}',
      'rule.blockedLocation': 'ブロックルール',
      'rule.groupNeedsTags': '{tab}タブ、グループ {number}：タグのリストを追加してください。',
      'rule.invalidRegex': '{location}：{error}',
      'rule.combinedRegex': '{location}：結合した正規表現（{flags}）：{error}',
      'rule.noFlags': 'フラグなし',
      'field.combineRegexInfo': 'マッチングが高速になりますが、正規表現を結合するとアンカーや後読みの動作が変わる場合があります。',
      'text.explicitEmpty': '空の文字列を使用',
      'text.fallback': '空欄の場合は言語に応じた既定のテキストを使用します。空の文字列を保存するには「空の文字列を使用」を選択してください。',
      // Filtering settings.
      'label.PIXIV_BLOCKED_TAGS': 'ブロックするタグ',
      'label.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES': '正規表現のパターンを結合',
      'label.PIXIV_BLOCKED_TAGS_FAST': '最初に一致したブロックタグで判定を終了',
      'label.PIXIV_BLOCK_AI': 'AI 生成作品をブロック',
      'label.PIXIV_REMOVE_BLOCKED': 'ブロックした作品を削除',
      'field.removeBlockedInfo': 'React レイアウトでは、モバイルで提供される場合も含め、ブロックした作品をページから削除します。Vue レイアウトでは、削除すると pixiv のページ内ナビゲーションに支障が出るため、カードをその場に残してオーバーレイで非表示にします。サイドバー、ポップアップ、作品の下部にある作者バーなどのコンパクトな領域ではスキップされます。',
      'field.blockAiInfo': '作者が AI 生成と設定した作品のみブロックします。',
      // User settings.
      'label.ADD_IMAGE_ARTIST': '画像カードに作者タグを追加',
      'label.LINK_COMMENT_USERNAMES': 'コメント内のユーザー名をクリック可能にする',
      'field.artistTagInfo': '表示可能なネイティブの作者リンクがない画像カードにのみ作者リンクを追加します。ユーザープロフィールページ（ブックマークを除く）や、サイドバー・ポップアップ・一部のおすすめリストなどのコンパクトな領域ではスキップされます。',
      'field.commentUsernameInfo': '各コメントに含まれる既存のユーザーリンクを使って投稿者のユーザー名をプロフィールへリンクします。モバイルでも作品の拡大表示ページが React レイアウトで提供される場合に適用されます。既存のユーザーリンクがないコメントは変更されません。',
      'label.PIXIV_BLOCKED_USERS': 'ブロックするユーザー ID',
      'users.add': 'ユーザー ID を追加',
      'users.id': 'ユーザー ID',
      'users.invalid': 'ユーザー ID には数字のみを入力してください。',
      'users.info': '指定した pixiv ユーザーの作品をブロックします。',
      // Highlight settings.
      'label.PIXIV_HIGHLIGHTED_TAGS': 'ハイライトするタグ',
      'label.PIXIV_HIGHLIGHTED_COLOR': '既定のハイライト色',
      'label.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES': '正規表現のパターンを結合',
      'label.PIXIV_HIGHLIGHTED_TAGS_FAST': '最初に一致した色付きグループで検索を終了',
      'label.PIXIV_HIGHLIGHTED_BYPASS_BLOCK': 'ハイライトした作品はブロックしない',
      'field.highlightInfo': '空欄の場合は既定色（#32cd32）を使用します。「transparent」を指定すると、ブロック回避機能を維持したまま枠線を非表示にできます。',
      'field.highlightFastInfo': '色なしのグループが一致しても、後続の色付きグループを探します。見つからなければ既定色を使用します。',
      'field.highlightBypassInfo': 'UTags によるブロックや、「ハイライト時もブロック」が有効なブロック対象タグのルールは回避できません。',
      // Tooltip settings.
      'label.ENABLE_FLOATING_TOOLTIPS': 'Floating UI ツールチップを使用',
      'label.FLOATING_TOOLTIPS_STATIONARY_DELAY': 'マウス停止後の待ち時間',
      'label.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE': 'マウス移動の許容範囲',
      'label.FLOATING_TOOLTIPS_SHOW_DELAY': 'キーボードフォーカス時の待ち時間',
      'label.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY': 'タッチの長押し時間',
      'label.FLOATING_TOOLTIPS_OPTIONS': 'Floating UI のオプション',
      'field.delayInfo': 'マウスカーソルが停止してから表示するまでの時間（ミリ秒）。',
      'field.toleranceInfo': '許容するマウスカーソルの移動距離（ピクセル）。',
      'field.floatingShowDelay': 'キーボードフォーカス時の表示待ち時間（ミリ秒）。',
      'field.floatingTouchHoldDelay': 'タッチ操作でツールチップを表示するまでの長押し時間（ミリ秒）。',
      'field.floatingJson': 'Floating UI の配置オプション（JSON）。',
      // UTags integration.
      'label.UTAGS_INTEGRATION': 'UTags 連携を有効にする',
      'label.UTAGS_BLOCKED_TAGS': 'ブロック対象の UTag',
      'utags.add': 'ブロックする UTag を追加',
      'utags.tag': 'UTag',
      'utags.info': '組み込みの「block」と「hide」タグに追加されます。',
      // Advanced settings: selectors and date formatting.
      'label.SELECTORS_HOME': 'ホームページのセレクター',
      'label.SELECTORS_OWN_PROFILE': '自分のプロフィールのセレクター',
      'label.SELECTORS_IMAGE': '作品カードのセレクター',
      'label.SELECTORS_IMAGE_TITLE': '作品タイトルのセレクター',
      'label.SELECTORS_IMAGE_ARTIST_AVATAR': '作者アイコンのセレクター',
      'label.SELECTORS_IMAGE_AUXILIARY_ELEMENTS': '作品の補助要素のセレクター',
      'label.SELECTORS_IMAGE_CONTROLS': '作品操作ボタンのセレクター',
      'label.SELECTORS_IMAGE_BOOKMARKED': 'ブックマーク済み表示のセレクター',
      'label.SELECTORS_EXPANDED_VIEW_IMAGE': '作品詳細表示のセレクター',
      'label.SELECTORS_EXPANDED_VIEW_CONTROLS': '作品詳細表示の操作ボタンのセレクター',
      'label.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE': '作品詳細表示の作者情報（下部）のセレクター',
      'label.SELECTORS_MULTI_VIEW': '複数作品表示のセレクター',
      'label.SELECTORS_MULTI_VIEW_CONTROLS': '複数作品表示の操作ボタンのセレクター',
      'label.SELECTORS_FOLLOW_BUTTON_CONTAINER': 'フォローボタンのコンテナーのセレクター',
      'label.SELECTORS_FOLLOW_BUTTON': 'フォローボタンのセレクター',
      'label.SELECTORS_RECOMMENDED_USER_CONTAINER': 'おすすめユーザーのコンテナーのセレクター',
      'label.SELECTORS_TAG_BUTTON': 'タグボタンのセレクター',
      'label.SELECTORS_COMMENT': 'コメントセレクター',
      'label.SELECTORS_DATE': '日付要素のセレクター',
      'label.DATE_CONVERSION': '日付を変換',
      'label.DATE_CONVERSION_LOCALES': '日付のロケール',
      'label.DATE_CONVERSION_OPTIONS': '日付の表示形式',
      'label.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME': 'ホームのおすすめ小説を非表示',
      'label.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME': 'ホームに表示されるおすすめコレクションを非表示にする',
      'selector.heading': 'カスタム CSS セレクター',
      'field.selectorInfo': '追加した CSS セレクターは組み込みのセレクターに加えられ、置き換えは行われません。1行に1つ入力してください。',
      'field.dateInfo': 'Intl.DateTimeFormat のオプションで日付の表示形式をカスタマイズします。',
      'sections.add': 'セクションを追加',
      'sections.parent': '親要素のセレクター',
      'sections.header': 'ヘッダーのセレクター',
      'sections.images': '作品一覧コンテナーのセレクター',
      'sections.info': '組み込みのセクションに追加されます。CSS セレクターを1行に1つ入力してください。組み込みの判定条件はそのまま適用されます。',
      'date.unspecified': '既定値',
      'date.systemTimezone': 'システムのタイムゾーン',
      'date.example': '表示例：{value}',
      'date.invalid': '無効な組み合わせ：{error}',
      'date.expectedObject': '日付の書式オプションを含むオブジェクトを指定してください。',
      'date.weekday': '曜日',
      'date.era': '紀元',
      'date.year': '年',
      'date.month': '月',
      'date.day': '日',
      'date.dayPeriod': '午前／午後などの時間帯',
      'date.hour': '時',
      'date.minute': '分',
      'date.second': '秒',
      'date.fractionalSecondDigits': '秒の小数部の桁数',
      'date.hour12': '12 時間表示',
      'date.hourCycle': '時刻の表記方式',
      'date.timeZoneName': 'タイムゾーン名',
      'date.dateStyle': '日付の形式',
      'date.timeStyle': '時刻の形式',
      'date.localeMatcher': 'ロケールの照合方式',
      'date.formatMatcher': '書式の照合方式',
      'date.timeZone': 'タイムゾーン',
      'date.calendar': '暦',
      'date.numberingSystem': '数字の表記方式',
      'list.position': '移動先の位置（1～{max}）',
      'list.drag': 'ドラッグして並べ替え',
      'list.dragKeyboard': 'ドラッグまたは方向キーで並べ替え',
      // Backup and import/export.
      'label.BACKUP_TOOLS': '設定のインポート／エクスポート',
      'backup.intro': '表示設定などの環境設定を除く、保存済みの設定をすべてエクスポートします。インポート時は JSON に含まれるキーのみ更新されます。',
      'backup.placeholder': '設定の JSON を貼り付けるか、ファイルを選択してください...',
      'backup.aria': '設定の JSON',
      'backup.export': 'エクスポート',
      'backup.copy': 'コピー',
      'backup.download': 'ダウンロード',
      'backup.choose': 'ファイルを選択',
      'backup.import': 'インポート',
      'alert.title': 'お知らせ',
      'alert.ok': 'OK',
      'backup.emptyCopy': '先に設定をエクスポートしてください。',
      'backup.copied': 'テキストをクリップボードにコピーしました。',
      'backup.clipboardFailed': '自動的にコピーできませんでした。手動でコピーできるようテキストを選択しました。',
      'backup.emptyDownload': '先に設定をエクスポートしてください。',
      'backup.fileError': 'ファイルを読み込めませんでした：{error}',
      'backup.emptyImport': '設定の JSON を貼り付けるか、ファイルを選択してください。',
      'backup.importConfirm': '{count} 件の設定をインポートしますか？\n\n指定されたキーは保存済みの値を上書きします。その他のキーは変更されません。設定画面の未保存の変更は失われます。',
      'backup.imported': '設定をインポートしました。反映するにはページを再読み込みしてください。',
      'backup.importError': '設定をインポートできませんでした：{error}',
      'backup.objectError': 'JSON オブジェクトを指定してください。',
      'backup.emptyObject': 'インポートするオブジェクトが空です。',
      // Shared actions and feedback.
      'action.settings': '設定',
      'action.clearCaches': 'キャッシュを消去',
      'action.reload': 'ページを再読み込み',
      'action.save': '保存',
      'action.saved': '保存しました ✓',
      'action.cancel': 'キャンセル',
      'action.reset': 'リセット',
      'action.importExport': 'インポート／エクスポート',
      'action.close': '閉じる',
      'action.moveUp': '上へ移動',
      'action.moveDown': '下へ移動',
      'action.deleteItem': '項目を削除',
      'action.showBlockedItems': 'ブロックした作品を表示',
      'action.hideBlockedItems': 'ブロックした作品を非表示',
      'message.save': '設定を保存しました。反映するにはページを再読み込みしてください。',
      'message.reset': '設定をリセットしました。反映するにはページを再読み込みしてください。',
      'message.resetConfirm': 'すべての設定を既定値に戻しますか？',
      'message.cancelConfirm': '未保存の変更を破棄しますか？',
      'message.openError': '設定画面を開けませんでした：{error}',
      'message.validation': '{key}：{error}',
      'toast.settingsUnsaved': '設定の変更はまだ保存されていません。',
      'toast.selectorsRebuilt': 'CSSセレクターを再構築してキャッシュしました。',
      'toast.cachesCleared': 'キャッシュを消去しました ✓',
      'toast.blockedItemsShown': 'ブロックした作品を表示しました ✓',
      'toast.blockedItemsHidden': 'ブロックした作品を非表示にしました ✓',
      'validation.object': 'JSON オブジェクトを指定してください。',
      'validation.arrayNull': '配列または null を指定してください。',
      'validation.arrayObjects': 'オブジェクトの配列を指定してください。',
      'validation.string': '文字列を指定してください。',
      'validation.positiveInteger': '1以上の整数を入力してください。',
      'validation.localeRequired': 'en-GB などの有効なロケールを入力してください。',
      // Runtime tooltip text.
      'tooltip.highlightedBy': 'ハイライト条件:',
      'tooltip.blockedBy': 'ブロック理由:',
      'tooltip.blockableBy': 'ブロック対象の理由:',
      'tooltip.skippedDueTo': 'ブロックをスキップした理由:',
      'tooltip.tags': 'タグ: {tags}',
      'tooltip.userId': 'ユーザー ID: {id}',
      'tooltip.aiGenerated': 'AI生成作品',
      'tooltip.inOwnProfile': '自分のプロフィール内',
      'tooltip.imageBookmarked': '作品はブックマーク済み',
      'tooltip.imageHighlighted': '作品はハイライト済み',
      'tooltip.utag': 'UTag: {tag}',
    },
    zh: {
      // App and language.
      settingsTitle: 'Pixiv Utils',
      'tab.General': '常规',
      'tab.Bookmarks': '收藏',
      'tab.Filtering': '内容过滤',
      'tab.Users': '用户',
      'tab.Highlights': '高亮',
      'tab.Tooltips': '工具提示',
      'tab.UTags': 'UTags',
      'tab.Advanced': '高级设置',
      'tab.Backup': '备份',
      'language.auto': '自动（浏览器语言）',
      'language.en': '英语',
      'language.ja': '日语',
      'language.zh-CN': '简体中文（中国大陆）',
      'language.zh-HK': '繁体中文（香港）',
      'language.zh-TW': '繁体中文（台湾）',
      // General settings.
      'label.MODE': '调试模式',
      'label.WAIT_FOR_POLL': '等待目标元素的轮询间隔（毫秒）',
      'label.SETTINGS_LANGUAGE': '设置界面语言',
      'label.ENABLE_KEYBINDS': '键盘快捷键',
      'field.debugInfo': '在浏览器控制台中显示调试信息。',
      'field.waitForPoll': '此设置控制脚本检查待查找元素的间隔。数值越小，检查越频繁；数值越大，轮询频率越低。',
      'field.languageInfo': '使用浏览器语言或手动选择语言。缺少翻译的内容将回退为英语。',
      'field.keybindInfo': 'Shift+B：编辑收藏。\nB：跳转至作品页面（由 pixiv 处理收藏操作）。\n左右方向键：在支持的列表中导航。\n输入文字或按住 Ctrl／Alt／Meta 时停用。',
      // Bookmark settings and editor.
      'label.ENABLE_EDIT_BOOKMARK': '显示“编辑收藏”按钮',
      'label.ENABLE_FANCY_EDIT_BOOKMARK': '启用增强版“编辑收藏”面板',
      'label.ENABLE_TOGGLE_BOOKMARKED': '显示收藏筛选按钮',
      'label.TEXT_EDIT_BOOKMARK': '“编辑收藏”按钮文本',
      'label.TEXT_EDIT_BOOKMARK_TOOLTIP': '“编辑收藏”按钮提示',
      'label.TEXT_TOGGLE_BOOKMARKED': '收藏筛选按钮文本（始终显示）',
      'label.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '收藏筛选按钮提示',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '显示全部时',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '仅显示已收藏时',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '仅显示未收藏时',
      'text.TEXT_EDIT_BOOKMARK': '✏️',
      'text.TEXT_EDIT_BOOKMARK_TOOLTIP': '编辑收藏',
      'text.TEXT_TOGGLE_BOOKMARKED': '❤️',
      'text.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '切换收藏筛选模式（右键单击可反向切换）',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '显示全部',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '仅显示已收藏',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '仅显示未收藏',
      'label.SECTIONS_TOGGLE_BOOKMARKED': '收藏筛选适用的区域',
      'bookmark.stateHeading': '收藏筛选状态标签',
      'bookmark.stateInfo': '根据当前显示的作品范围，下列其中一个状态标签将显示在按钮文本之后。',
      'field.bookmarkFilterTextInfo': '此文本始终显示在状态标签之前（例如“❤️ 显示全部”）。',
      'field.fancyPanelInfo': '在此编辑收藏后，Pixiv 自带的收藏按钮不会实时更新。',
      'editBookmark.noTags': '未找到标签。',
      'editBookmark.loadFailed': '加载标签失败。',
      'editBookmark.saveFailed': '更新收藏失败。',
      'editBookmark.partialSaveFailed': '收藏仅部分更新。部分更改已保存，但其他更改失败：{error}',
      'editBookmark.public': '公开',
      'editBookmark.private': '非公开',
      'action.refresh': '刷新',
      'action.createTag': '创建标签',
      'action.sort': '切换排序顺序',
      'toast.bookmarkUpdated': '收藏已更新 ✓',
      // Rule editor.
      'rule.new': '新规则',
      'rule.tagPattern': '标签或正则表达式',
      'rule.regex': '使用正则表达式',
      'rule.flags': '标志',
      'rule.patternPlaceholder': '输入标签或正则表达式',
      'rule.regexInfo': '可用标志：i（忽略大小写）、u（Unicode）、v（Unicode 集合）。u 和 v 不可同时使用。',
      'rule.add': '添加标签',
      'rule.addGroup': '添加标签或颜色分组',
      'rule.addInGroup': '添加标签',
      'rule.type': '类型',
      'rule.single': '标签或正则表达式',
      'rule.colored': '颜色分组',
      'rule.groupName': '分组名称',
      'rule.groupColor': '分组颜色',
      'rule.groupTags': '分组内的标签',
      'rule.collapse': '收起标签',
      'rule.expand': '展开标签',
      'rule.blockHighlighted': '高亮时仍屏蔽',
      'rule.listRequired': '请提供规则列表。',
      'rule.needsText': '{location}：请输入标签或正则表达式。',
      'rule.itemLocation': '{tab}选项卡，第 {item} 项',
      'rule.groupItemLocation': '{tab}选项卡，分组 {group}，第 {item} 项',
      'rule.groupLocation': '分组 {number}',
      'rule.location': '规则 {number}',
      'rule.blockedLocation': '屏蔽规则',
      'rule.groupNeedsTags': '{tab}选项卡，分组 {number}：请添加标签列表。',
      'rule.invalidRegex': '{location}：{error}',
      'rule.combinedRegex': '{location}：合并后的正则表达式（{flags}）：{error}',
      'rule.noFlags': '无标志',
      'field.combineRegexInfo': '可提高匹配速度，但合并正则表达式后，锚点和后行断言的行为可能有所不同。',
      'text.explicitEmpty': '使用空文本',
      'text.fallback': '留空则使用当前语言的默认文本。勾选“使用空文本”可保存为空字符串。',
      // Filtering settings.
      'label.PIXIV_BLOCKED_TAGS': '屏蔽的标签',
      'label.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES': '合并正则表达式模式',
      'label.PIXIV_BLOCKED_TAGS_FAST': '匹配到首个屏蔽标签后停止',
      'label.PIXIV_BLOCK_AI': '屏蔽 AI 生成作品',
      'label.PIXIV_REMOVE_BLOCKED': '直接移除被屏蔽的作品',
      'field.removeBlockedInfo': '在 React 布局中，即使该布局在移动端提供，也会将被屏蔽的作品从页面中移除。Vue 布局会保留被屏蔽的卡片并改用遮罩隐藏，因为移除节点会干扰 pixiv 的页内导航。在侧栏、弹窗以及作品展开页底部的画师栏等紧凑区域中会跳过。',
      'field.blockAiInfo': '仅屏蔽作者标记为 AI 生成的作品。',
      // User settings.
      'label.ADD_IMAGE_ARTIST': '在图片卡片上添加画师标签',
      'label.LINK_COMMENT_USERNAMES': '使评论中的用户名可点击',
      'field.artistTagInfo': '为没有显示原生画师链接的图片卡片添加画师链接。在用户个人主页（收藏页除外）以及侧栏、弹窗和部分推荐列表等紧凑区域中会跳过。',
      'field.commentUsernameInfo': '使用评论中已有的用户链接将评论作者的用户名链接到其个人主页。在移动端以 React 布局提供作品展开页面时同样适用。没有现有用户链接的评论保持不变。',
      'label.PIXIV_BLOCKED_USERS': '要屏蔽的用户 ID',
      'users.add': '添加用户 ID',
      'users.id': '用户 ID',
      'users.invalid': '每个用户 ID 只能包含数字。',
      'users.info': '屏蔽这些 pixiv 用户发布的作品。',
      // Highlight settings.
      'label.PIXIV_HIGHLIGHTED_TAGS': '高亮的标签',
      'label.PIXIV_HIGHLIGHTED_COLOR': '默认高亮颜色',
      'label.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES': '合并正则表达式模式',
      'label.PIXIV_HIGHLIGHTED_TAGS_FAST': '匹配到首个有颜色的分组后停止',
      'label.PIXIV_HIGHLIGHTED_BYPASS_BLOCK': '不屏蔽已高亮的作品',
      'field.highlightInfo': '留空时使用默认颜色（#32cd32）。设为“transparent”可隐藏边框，同时保留高亮作品绕过屏蔽的功能。',
      'field.highlightFastInfo': '匹配到未设置颜色的分组后，仍会查找后续有颜色的分组；若无匹配，则使用默认颜色。',
      'field.highlightBypassInfo': '无法绕过 UTags 的屏蔽，也无法绕过已勾选“高亮时仍屏蔽”的屏蔽标签规则。',
      // Tooltip settings.
      'label.ENABLE_FLOATING_TOOLTIPS': '使用 Floating UI 工具提示',
      'label.FLOATING_TOOLTIPS_STATIONARY_DELAY': '鼠标停止后的延迟',
      'label.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE': '鼠标移动容差',
      'label.FLOATING_TOOLTIPS_SHOW_DELAY': '键盘聚焦延迟',
      'label.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY': '触摸长按延迟',
      'label.FLOATING_TOOLTIPS_OPTIONS': 'Floating UI 选项',
      'field.delayInfo': '鼠标停止移动后等待的时间（毫秒）。',
      'field.toleranceInfo': '允许的鼠标移动距离（像素）。',
      'field.floatingShowDelay': '键盘聚焦时的显示延迟（毫秒）。',
      'field.floatingTouchHoldDelay': '触摸时长按多久才显示工具提示（毫秒）。',
      'field.floatingJson': 'Floating UI 定位选项（JSON）。',
      // UTags integration.
      'label.UTAGS_INTEGRATION': '启用 UTags 集成',
      'label.UTAGS_BLOCKED_TAGS': '要屏蔽的 UTag',
      'utags.add': '添加要屏蔽的 UTag',
      'utags.tag': 'UTag',
      'utags.info': '将在内置的“block”和“hide”标签之外额外添加。',
      // Advanced settings: selectors and date formatting.
      'label.SELECTORS_HOME': '首页选择器',
      'label.SELECTORS_OWN_PROFILE': '个人主页选择器',
      'label.SELECTORS_IMAGE': '作品卡片选择器',
      'label.SELECTORS_IMAGE_TITLE': '作品标题选择器',
      'label.SELECTORS_IMAGE_ARTIST_AVATAR': '作者头像选择器',
      'label.SELECTORS_IMAGE_AUXILIARY_ELEMENTS': '作品辅助元素选择器',
      'label.SELECTORS_IMAGE_CONTROLS': '作品操作按钮选择器',
      'label.SELECTORS_IMAGE_BOOKMARKED': '已收藏状态指示器选择器',
      'label.SELECTORS_EXPANDED_VIEW_IMAGE': '作品详情视图选择器',
      'label.SELECTORS_EXPANDED_VIEW_CONTROLS': '作品详情视图操作按钮选择器',
      'label.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE': '作品详情视图底部作者区域选择器',
      'label.SELECTORS_MULTI_VIEW': '多作品视图选择器',
      'label.SELECTORS_MULTI_VIEW_CONTROLS': '多作品视图操作按钮选择器',
      'label.SELECTORS_FOLLOW_BUTTON_CONTAINER': '关注按钮容器选择器',
      'label.SELECTORS_FOLLOW_BUTTON': '关注按钮选择器',
      'label.SELECTORS_RECOMMENDED_USER_CONTAINER': '推荐用户容器选择器',
      'label.SELECTORS_TAG_BUTTON': '标签按钮选择器',
      'label.SELECTORS_COMMENT': '评论选择器',
      'label.SELECTORS_DATE': '日期元素选择器',
      'label.DATE_CONVERSION': '转换日期格式',
      'label.DATE_CONVERSION_LOCALES': '日期语言区域',
      'label.DATE_CONVERSION_OPTIONS': '日期格式',
      'label.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME': '隐藏首页的小说推荐',
      'label.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME': '隐藏首页的珍藏册推荐',
      'selector.heading': '自定义 CSS 选择器',
      'field.selectorInfo': '额外的 CSS 选择器会附加到内置选择器，不会替换它们。每行输入一个 CSS 选择器。',
      'field.dateInfo': '使用 Intl.DateTimeFormat 选项自定义日期显示格式。',
      'sections.add': '添加区域',
      'sections.parent': '父元素选择器',
      'sections.header': '标题区域选择器',
      'sections.images': '作品列表容器选择器',
      'sections.info': '新增的区域会与内置区域一起使用。每行输入一个 CSS 选择器；内置的检查条件仍会生效。',
      'date.unspecified': '默认值',
      'date.systemTimezone': '系统时区',
      'date.example': '示例：{value}',
      'date.invalid': '无效的选项组合：{error}',
      'date.expectedObject': '请输入包含日期格式选项的对象。',
      'date.weekday': '星期',
      'date.era': '纪元',
      'date.year': '年',
      'date.month': '月',
      'date.day': '日',
      'date.dayPeriod': '时段（上午／下午等）',
      'date.hour': '小时',
      'date.minute': '分钟',
      'date.second': '秒',
      'date.fractionalSecondDigits': '秒的小数位数',
      'date.hour12': '12 小时制',
      'date.hourCycle': '小时周期',
      'date.timeZoneName': '时区名称',
      'date.dateStyle': '日期样式',
      'date.timeStyle': '时间样式',
      'date.localeMatcher': '语言区域匹配方式',
      'date.formatMatcher': '格式匹配方式',
      'date.timeZone': '时区',
      'date.calendar': '历法',
      'date.numberingSystem': '数字系统',
      'list.position': '移动到指定位置（1–{max}）',
      'list.drag': '拖动以重新排序',
      'list.dragKeyboard': '拖动或使用方向键重新排序',
      // Backup and import/export.
      'label.BACKUP_TOOLS': '导入／导出设置',
      'backup.intro': '导出所有已保存的设置，不包括显示状态等偏好设置。导入时只更新 JSON 中提供的键。',
      'backup.placeholder': '粘贴设置 JSON，或选择文件...',
      'backup.aria': '设置 JSON',
      'backup.export': '导出',
      'backup.copy': '复制',
      'backup.download': '下载',
      'backup.choose': '选择文件',
      'backup.import': '导入',
      'alert.title': '提示',
      'alert.ok': '确定',
      'backup.emptyCopy': '请先导出设置。',
      'backup.copied': '文本已复制到剪贴板。',
      'backup.clipboardFailed': '无法自动复制。已选中文本，可手动复制。',
      'backup.emptyDownload': '请先导出设置。',
      'backup.fileError': '无法读取文件：{error}',
      'backup.emptyImport': '请先粘贴设置 JSON 或选择文件。',
      'backup.importConfirm': '要导入 {count} 项设置吗？\n\n提供的键将覆盖已保存的值，其他键保持不变。设置界面中尚未保存的更改将丢失。',
      'backup.imported': '设置已导入。请重新加载页面以应用更改。',
      'backup.importError': '无法导入设置：{error}',
      'backup.objectError': '应提供 JSON 对象。',
      'backup.emptyObject': '导入的对象为空。',
      // Shared actions and feedback.
      'action.settings': '设置',
      'action.clearCaches': '清除缓存',
      'action.reload': '重新加载页面',
      'action.save': '保存',
      'action.saved': '已保存 ✓',
      'action.cancel': '取消',
      'action.reset': '重置',
      'action.importExport': '导入／导出',
      'action.close': '关闭',
      'action.moveUp': '上移',
      'action.moveDown': '下移',
      'action.deleteItem': '删除项目',
      'action.showBlockedItems': '显示已屏蔽的作品',
      'action.hideBlockedItems': '隐藏已屏蔽的作品',
      'message.save': '设置已保存。请重新加载页面以应用更改。',
      'message.reset': '设置已重置。请重新加载页面以应用更改。',
      'message.resetConfirm': '确定要将所有设置恢复为默认值吗？',
      'message.cancelConfirm': '放弃未保存的更改？',
      'message.openError': '无法打开设置界面：{error}',
      'message.validation': '{key}：{error}',
      'toast.settingsUnsaved': '设置更改尚未保存。',
      'toast.selectorsRebuilt': '已重新构建并缓存 CSS 选择器。',
      'toast.cachesCleared': '缓存已清除 ✓',
      'toast.blockedItemsShown': '已显示屏蔽的作品 ✓',
      'toast.blockedItemsHidden': '已隐藏屏蔽的作品 ✓',
      'validation.object': '应提供 JSON 对象。',
      'validation.arrayNull': '应提供数组或 null。',
      'validation.arrayObjects': '应提供对象数组。',
      'validation.string': '应提供字符串。',
      'validation.positiveInteger': '请输入正整数。',
      'validation.localeRequired': '请输入有效的语言区域，例如 en-GB。',
      // Runtime tooltip text.
      'tooltip.highlightedBy': '高亮依据：',
      'tooltip.blockedBy': '屏蔽原因：',
      'tooltip.blockableBy': '符合屏蔽条件：',
      'tooltip.skippedDueTo': '跳过屏蔽的原因：',
      'tooltip.tags': '标签：{tags}',
      'tooltip.userId': '用户 ID：{id}',
      'tooltip.aiGenerated': 'AI 生成作品',
      'tooltip.inOwnProfile': '位于自己的个人主页',
      'tooltip.imageBookmarked': '作品已收藏',
      'tooltip.imageHighlighted': '作品已高亮',
      'tooltip.utag': 'UTag：{tag}',
    },
    'zh-HK': {
      // App and language.
      settingsTitle: 'Pixiv Utils',
      'tab.General': '一般',
      'tab.Bookmarks': '收藏',
      'tab.Filtering': '內容過濾',
      'tab.Users': '用戶',
      'tab.Highlights': '高亮顯示',
      'tab.Tooltips': '提示框',
      'tab.UTags': 'UTags',
      'tab.Advanced': '進階設定',
      'tab.Backup': '備份',
      'language.auto': '自動（跟隨瀏覽器語言）',
      'language.en': '英文',
      'language.ja': '日文',
      'language.zh-CN': '簡體中文（中國內地）',
      'language.zh-HK': '繁體中文（香港）',
      'language.zh-TW': '繁體中文（台灣）',
      // General settings.
      'label.MODE': '除錯模式',
      'label.WAIT_FOR_POLL': '等待目標元素的輪詢間隔（毫秒）',
      'label.SETTINGS_LANGUAGE': '設定介面語言',
      'label.ENABLE_KEYBINDS': '鍵盤快捷鍵',
      'field.debugInfo': '在瀏覽器控制台顯示除錯訊息。',
      'field.waitForPoll': '此設定控制腳本檢查待尋找元素的間隔。數值越小，檢查越頻密；數值越大，輪詢頻率越低。',
      'field.languageInfo': '使用瀏覽器語言，或自行選擇語言。未有翻譯的文字會以英文顯示。',
      'field.keybindInfo': 'Shift+B：編輯收藏。\nB：前往作品頁面（收藏操作由 pixiv 處理）。\n左右方向鍵：瀏覽支援的列表。\n正在輸入文字或按住 Ctrl／Alt／Meta 時不會觸發。',
      // Bookmark settings and editor.
      'label.ENABLE_EDIT_BOOKMARK': '顯示「編輯收藏」按鈕',
      'label.ENABLE_FANCY_EDIT_BOOKMARK': '啟用進階「編輯收藏」面板',
      'label.ENABLE_TOGGLE_BOOKMARKED': '顯示收藏過濾按鈕',
      'label.TEXT_EDIT_BOOKMARK': '「編輯收藏」按鈕文字',
      'label.TEXT_EDIT_BOOKMARK_TOOLTIP': '「編輯收藏」按鈕提示',
      'label.TEXT_TOGGLE_BOOKMARKED': '收藏過濾按鈕文字（一直顯示）',
      'label.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '收藏過濾按鈕提示',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '顯示全部時',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '只顯示已收藏時',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '只顯示未收藏時',
      'text.TEXT_EDIT_BOOKMARK': '✏️',
      'text.TEXT_EDIT_BOOKMARK_TOOLTIP': '編輯收藏',
      'text.TEXT_TOGGLE_BOOKMARKED': '❤️',
      'text.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '切換收藏顯示模式（按鼠標右鍵可反方向切換）',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '顯示全部',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '只顯示已收藏',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '只顯示未收藏',
      'label.SECTIONS_TOGGLE_BOOKMARKED': '收藏過濾適用區域',
      'bookmark.stateHeading': '收藏過濾狀態文字',
      'bookmark.stateInfo': '按鈕文字後方會按目前的顯示模式出現以下其中一項。',
      'field.bookmarkFilterTextInfo': '這段文字會一直顯示於切換中的狀態文字之前（例如「❤️ 顯示全部」）。',
      'field.fancyPanelInfo': '在此編輯收藏後，Pixiv 內置的收藏按鈕不會即時更新。',
      'editBookmark.noTags': '找不到標籤。',
      'editBookmark.loadFailed': '載入標籤失敗。',
      'editBookmark.saveFailed': '更新收藏失敗。',
      'editBookmark.partialSaveFailed': '收藏只更新了一部分。部分變更已儲存，但其餘變更失敗：{error}',
      'editBookmark.public': '公開',
      'editBookmark.private': '非公開',
      'action.refresh': '重新載入',
      'action.createTag': '建立標籤',
      'action.sort': '切換排序次序',
      'toast.bookmarkUpdated': '收藏已更新 ✓',
      // Rule editor.
      'rule.new': '添加規則',
      'rule.tagPattern': '標籤或正則表達式',
      'rule.regex': '使用正則表達式',
      'rule.flags': '標誌',
      'rule.patternPlaceholder': '輸入標籤或正則表達式',
      'rule.regexInfo': '可用標誌：i（不區分大小寫）、u（Unicode）、v（Unicode 集合）。u 與 v 不可同時使用。',
      'rule.add': '添加標籤',
      'rule.addGroup': '添加標籤或顏色群組',
      'rule.addInGroup': '添加標籤',
      'rule.type': '類型',
      'rule.single': '標籤或正則表達式',
      'rule.colored': '顏色群組',
      'rule.groupName': '群組名稱',
      'rule.groupColor': '群組顏色',
      'rule.groupTags': '群組標籤',
      'rule.collapse': '摺疊標籤',
      'rule.expand': '展開標籤',
      'rule.blockHighlighted': '高亮時仍屏蔽',
      'rule.listRequired': '請提供規則列表。',
      'rule.needsText': '{location}：請輸入標籤或正則表達式。',
      'rule.itemLocation': '{tab}分頁，第 {item} 項',
      'rule.groupItemLocation': '{tab}分頁，群組 {group}，第 {item} 項',
      'rule.groupLocation': '群組 {number}',
      'rule.location': '規則 {number}',
      'rule.blockedLocation': '屏蔽規則',
      'rule.groupNeedsTags': '{tab}分頁，群組 {number}：請添加標籤列表。',
      'rule.invalidRegex': '{location}：{error}',
      'rule.combinedRegex': '{location}：合併正則表達式（{flags}）：{error}',
      'rule.noFlags': '沒有標誌',
      'field.combineRegexInfo': '可以加快比對，但合併正則表達式後，錨點和後顧斷言的結果可能有差異。',
      'text.explicitEmpty': '使用空字串',
      'text.fallback': '留空會使用所選語言的預設文字。勾選「使用空字串」則會儲存空白文字。',
      // Filtering settings.
      'label.PIXIV_BLOCKED_TAGS': '要屏蔽的標籤',
      'label.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES': '合併正則表達式',
      'label.PIXIV_BLOCKED_TAGS_FAST': '找到第一個屏蔽標籤後停止比對',
      'label.PIXIV_BLOCK_AI': '屏蔽 AI 生成作品',
      'label.PIXIV_REMOVE_BLOCKED': '直接移除被屏蔽的作品',
      'field.removeBlockedInfo': '在 React 佈局中，即使該佈局在流動裝置上提供，亦會將被屏蔽的作品從頁面中移除。Vue 佈局會保留被屏蔽的卡片並改用遮罩隱藏，因為移除節點會干擾 pixiv 的頁內導覽。在側邊欄、彈出視窗以及作品展開頁底部的畫師欄等緊湊區域中會略過。',
      'field.blockAiInfo': '只會屏蔽作者標記為 AI 生成的作品。',
      // User settings.
      'label.ADD_IMAGE_ARTIST': '在圖片卡片上新增畫師標籤',
      'label.LINK_COMMENT_USERNAMES': '讓留言中的用戶名稱可點擊',
      'field.artistTagInfo': '只會為沒有顯示原生畫師連結的圖片卡片新增畫師連結。在用戶個人主頁（書籤頁除外），以及側邊欄、彈出視窗和部分推薦列表等緊湊區域中會略過。',
      'field.commentUsernameInfo': '會使用留言中現有的用戶連結，將留言作者的用戶名稱連結至其個人主頁。流動裝置上以 React 佈局提供作品展開頁面時同樣適用。沒有現有用戶連結的留言會保持不變。',
      'label.PIXIV_BLOCKED_USERS': '要屏蔽的用戶 ID',
      'users.add': '添加用戶 ID',
      'users.id': '用戶 ID',
      'users.invalid': '每個用戶 ID 只可包含數字。',
      'users.info': '屏蔽這些 pixiv 用戶發佈的作品。',
      // Highlight settings.
      'label.PIXIV_HIGHLIGHTED_TAGS': '要高亮顯示的標籤',
      'label.PIXIV_HIGHLIGHTED_COLOR': '預設高亮顏色',
      'label.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES': '合併正則表達式',
      'label.PIXIV_HIGHLIGHTED_TAGS_FAST': '找到首個有設定顏色的群組後停止比對',
      'label.PIXIV_HIGHLIGHTED_BYPASS_BLOCK': '不要屏蔽已高亮顯示的作品',
      'field.highlightInfo': '留空即使用預設顏色（#32cd32）。填入「transparent」可隱藏邊框，並保留高亮作品略過屏蔽的功能。',
      'field.highlightFastInfo': '匹配到未設定顏色的群組後，仍會尋找後續設有顏色的群組；若無匹配，則使用預設顏色。',
      'field.highlightBypassInfo': '不能略過 UTags 的屏蔽，亦不能略過已勾選「高亮時仍屏蔽」的屏蔽標籤規則。',
      // Tooltip settings.
      'label.ENABLE_FLOATING_TOOLTIPS': '使用 Floating UI 提示框',
      'label.FLOATING_TOOLTIPS_STATIONARY_DELAY': '鼠標停下後的延遲時間',
      'label.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE': '鼠標移動容許範圍',
      'label.FLOATING_TOOLTIPS_SHOW_DELAY': '鍵盤焦點延遲',
      'label.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY': '觸控長按延遲',
      'label.FLOATING_TOOLTIPS_OPTIONS': 'Floating UI 選項',
      'field.delayInfo': '鼠標停止移動後的等待時間（毫秒）。',
      'field.toleranceInfo': '可容許的鼠標移動距離（像素）。',
      'field.floatingShowDelay': '鍵盤焦點的顯示延遲（毫秒）。',
      'field.floatingTouchHoldDelay': '觸控時長按多久才顯示提示框（毫秒）。',
      'field.floatingJson': 'Floating UI 定位選項（JSON）。',
      // UTags integration.
      'label.UTAGS_INTEGRATION': '啟用 UTags 整合',
      'label.UTAGS_BLOCKED_TAGS': '要屏蔽的 UTag',
      'utags.add': '添加要屏蔽的 UTag',
      'utags.tag': 'UTag',
      'utags.info': '除了內置的「block」和「hide」標籤之外，亦會加入這些標籤。',
      // Advanced settings: selectors and date formatting.
      'label.SELECTORS_HOME': '首頁選擇器',
      'label.SELECTORS_OWN_PROFILE': '自己的個人頁面選擇器',
      'label.SELECTORS_IMAGE': '作品卡片選擇器',
      'label.SELECTORS_IMAGE_TITLE': '作品標題選擇器',
      'label.SELECTORS_IMAGE_ARTIST_AVATAR': '作者頭像選擇器',
      'label.SELECTORS_IMAGE_AUXILIARY_ELEMENTS': '作品其他元素選擇器',
      'label.SELECTORS_IMAGE_CONTROLS': '作品操作按鈕選擇器',
      'label.SELECTORS_IMAGE_BOOKMARKED': '已收藏標記選擇器',
      'label.SELECTORS_EXPANDED_VIEW_IMAGE': '作品詳細檢視選擇器',
      'label.SELECTORS_EXPANDED_VIEW_CONTROLS': '作品詳細檢視操作按鈕選擇器',
      'label.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE': '作品詳細檢視底部作者區域選擇器',
      'label.SELECTORS_MULTI_VIEW': '多作品檢視選擇器',
      'label.SELECTORS_MULTI_VIEW_CONTROLS': '多作品檢視操作按鈕選擇器',
      'label.SELECTORS_FOLLOW_BUTTON_CONTAINER': '關注按鈕容器選擇器',
      'label.SELECTORS_FOLLOW_BUTTON': '關注按鈕選擇器',
      'label.SELECTORS_RECOMMENDED_USER_CONTAINER': '推薦用戶容器選擇器',
      'label.SELECTORS_TAG_BUTTON': '標籤按鈕選擇器',
      'label.SELECTORS_COMMENT': '留言選擇器',
      'label.SELECTORS_DATE': '日期元素選擇器',
      'label.DATE_CONVERSION': '轉換日期格式',
      'label.DATE_CONVERSION_LOCALES': '日期語言設定',
      'label.DATE_CONVERSION_OPTIONS': '日期格式',
      'label.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME': '隱藏首頁的小說推薦',
      'label.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME': '隱藏主頁的珍藏冊推薦',
      'selector.heading': '自訂 CSS 選擇器',
      'field.selectorInfo': '額外的 CSS 選擇器會加入內置選擇器，而不是取代它們。每行輸入一個 CSS 選擇器。',
      'field.dateInfo': '透過 Intl.DateTimeFormat 選項自訂日期顯示格式。',
      'sections.add': '添加區域',
      'sections.parent': '上層元素選擇器',
      'sections.header': '標題區域選擇器',
      'sections.images': '作品列表容器選擇器',
      'sections.info': '添加的區域會連同內置區域一起使用。每行輸入一個 CSS 選擇器；原有的檢查條件仍然適用。',
      'date.unspecified': '預設',
      'date.systemTimezone': '系統時區',
      'date.example': '例子：{value}',
      'date.invalid': '選項組合無效：{error}',
      'date.expectedObject': '請提供日期格式選項物件。',
      'date.weekday': '星期',
      'date.era': '紀元',
      'date.year': '年',
      'date.month': '月',
      'date.day': '日',
      'date.dayPeriod': '時段（上午／下午等）',
      'date.hour': '小時',
      'date.minute': '分鐘',
      'date.second': '秒',
      'date.fractionalSecondDigits': '秒數的小數位',
      'date.hour12': '12 小時制',
      'date.hourCycle': '小時制類型',
      'date.timeZoneName': '時區名稱',
      'date.dateStyle': '日期格式',
      'date.timeStyle': '時間格式',
      'date.localeMatcher': '語言配對方式',
      'date.formatMatcher': '格式配對方式',
      'date.timeZone': '時區',
      'date.calendar': '曆法',
      'date.numberingSystem': '數字系統',
      'list.position': '移動至指定位置（1–{max}）',
      'list.drag': '拖曳以重新排序',
      'list.dragKeyboard': '拖曳或使用方向鍵重新排序',
      // Backup and import/export.
      'label.BACKUP_TOOLS': '匯入／匯出設定',
      'backup.intro': '匯出所有已儲存的設定，但不包括個人偏好。匯入時只更新 JSON 中提供的項目。',
      'backup.placeholder': '貼上設定 JSON，或選擇檔案...',
      'backup.aria': '設定 JSON',
      'backup.export': '匯出',
      'backup.copy': '複製',
      'backup.download': '下載',
      'backup.choose': '選擇檔案',
      'backup.import': '匯入',
      'alert.title': '提示',
      'alert.ok': '確定',
      'backup.emptyCopy': '請先匯出設定。',
      'backup.copied': '文字已複製到剪貼簿。',
      'backup.clipboardFailed': '無法自動複製。已選取文字，可以手動複製。',
      'backup.emptyDownload': '請先匯出設定。',
      'backup.fileError': '無法讀取檔案：{error}',
      'backup.emptyImport': '請先貼上設定 JSON 或選擇檔案。',
      'backup.importConfirm': '確定匯入 {count} 項設定？\n\n匯入的項目會覆蓋已儲存的設定，其他項目保持不變。設定視窗內尚未儲存的更改會遺失。',
      'backup.imported': '設定已匯入。請重新載入頁面以套用更改。',
      'backup.importError': '無法匯入設定：{error}',
      'backup.objectError': '必須提供 JSON 物件。',
      'backup.emptyObject': '匯入的物件沒有內容。',
      // Shared actions and feedback.
      'action.settings': '設定',
      'action.clearCaches': '清除快取',
      'action.reload': '重新載入頁面',
      'action.save': '儲存',
      'action.saved': '已儲存 ✓',
      'action.cancel': '取消',
      'action.reset': '重設',
      'action.importExport': '匯入／匯出',
      'action.close': '關閉',
      'action.moveUp': '上移',
      'action.moveDown': '下移',
      'action.deleteItem': '刪除項目',
      'action.showBlockedItems': '顯示已封鎖的作品',
      'action.hideBlockedItems': '隱藏已封鎖的作品',
      'message.save': '設定已儲存。請重新載入頁面以套用更改。',
      'message.reset': '設定已重設。請重新載入頁面以套用更改。',
      'message.resetConfirm': '確定將所有設定恢復至預設值？',
      'message.cancelConfirm': '放棄未儲存的更改？',
      'message.openError': '無法開啟設定：{error}',
      'message.validation': '{key}：{error}',
      'toast.settingsUnsaved': '設定變更尚未儲存。',
      'toast.selectorsRebuilt': '已重新建立並快取 CSS 選擇器。',
      'toast.cachesCleared': '已清除快取 ✓',
      'toast.blockedItemsShown': '封鎖的作品現已顯示 ✓',
      'toast.blockedItemsHidden': '封鎖的作品現已隱藏 ✓',
      'validation.object': '必須提供 JSON 物件。',
      'validation.arrayNull': '必須提供數組或 null。',
      'validation.arrayObjects': '必須提供物件數組。',
      'validation.string': '必須提供字串。',
      'validation.positiveInteger': '請輸入正整數。',
      'validation.localeRequired': '請輸入有效的語言地區，例如 en-GB。',
      // Runtime tooltip text.
      'tooltip.highlightedBy': '高亮原因：',
      'tooltip.blockedBy': '屏蔽原因：',
      'tooltip.blockableBy': '符合屏蔽條件：',
      'tooltip.skippedDueTo': '略過屏蔽的原因：',
      'tooltip.tags': '標籤：{tags}',
      'tooltip.userId': '用戶 ID：{id}',
      'tooltip.aiGenerated': 'AI 生成作品',
      'tooltip.inOwnProfile': '位於自己的個人頁面',
      'tooltip.imageBookmarked': '作品已收藏',
      'tooltip.imageHighlighted': '作品已高亮顯示',
      'tooltip.utag': 'UTag：{tag}',
    },
    'zh-TW': {
      // App and language.
      settingsTitle: 'Pixiv Utils',
      'tab.General': '一般',
      'tab.Bookmarks': '收藏',
      'tab.Filtering': '內容篩選',
      'tab.Users': '使用者',
      'tab.Highlights': '醒目標示',
      'tab.Tooltips': '工具提示',
      'tab.UTags': 'UTags',
      'tab.Advanced': '進階設定',
      'tab.Backup': '備份',
      'language.auto': '自動（瀏覽器語言）',
      'language.en': '英文',
      'language.ja': '日文',
      'language.zh-CN': '簡體中文（中國大陸）',
      'language.zh-HK': '繁體中文（香港）',
      'language.zh-TW': '繁體中文（台灣）',
      // General settings.
      'label.MODE': '偵錯模式',
      'label.WAIT_FOR_POLL': '等待目標元素的輪詢間隔（毫秒）',
      'label.SETTINGS_LANGUAGE': '設定介面語言',
      'label.ENABLE_KEYBINDS': '鍵盤快捷鍵',
      'field.debugInfo': '在瀏覽器主控台顯示偵錯訊息。',
      'field.waitForPoll': '此設定控制指令碼檢查待尋找元素的間隔。數值越小，檢查越頻繁；數值越大，輪詢頻率越低。',
      'field.languageInfo': '使用瀏覽器語言或手動選擇語言。缺少翻譯的項目將顯示英文。',
      'field.keybindInfo': 'Shift+B：編輯收藏。\nB：前往作品頁面（由 pixiv 處理收藏操作）。\n左右方向鍵：瀏覽支援的清單。\n輸入文字或按住 Ctrl／Alt／Meta 時不會觸發。',
      // Bookmark settings and editor.
      'label.ENABLE_EDIT_BOOKMARK': '顯示「編輯收藏」按鈕',
      'label.ENABLE_FANCY_EDIT_BOOKMARK': '啟用進階「編輯收藏」面板',
      'label.ENABLE_TOGGLE_BOOKMARKED': '顯示收藏篩選按鈕',
      'label.TEXT_EDIT_BOOKMARK': '「編輯收藏」按鈕文字',
      'label.TEXT_EDIT_BOOKMARK_TOOLTIP': '「編輯收藏」按鈕的工具提示',
      'label.TEXT_TOGGLE_BOOKMARKED': '收藏篩選按鈕文字（持續顯示）',
      'label.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '收藏篩選按鈕的工具提示',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '顯示全部時',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '僅顯示已收藏時',
      'label.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '僅顯示未收藏時',
      'text.TEXT_EDIT_BOOKMARK': '✏️',
      'text.TEXT_EDIT_BOOKMARK_TOOLTIP': '編輯收藏',
      'text.TEXT_TOGGLE_BOOKMARKED': '❤️',
      'text.TEXT_TOGGLE_BOOKMARKED_TOOLTIP': '切換收藏篩選模式（按滑鼠右鍵可反向切換）',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL': '顯示全部',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED': '僅顯示已收藏',
      'text.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED': '僅顯示未收藏',
      'label.SECTIONS_TOGGLE_BOOKMARKED': '收藏篩選適用區塊',
      'bookmark.stateHeading': '收藏篩選狀態標籤',
      'bookmark.stateInfo': '按鈕文字後方會依目前的篩選狀態顯示下列其中一項。',
      'field.bookmarkFilterTextInfo': '這段文字會固定顯示在變動的狀態文字前方（例如「❤️ 顯示全部」）。',
      'field.fancyPanelInfo': '在此編輯收藏後，Pixiv 內建的收藏按鈕不會即時更新。',
      'editBookmark.noTags': '找不到標籤。',
      'editBookmark.loadFailed': '載入標籤失敗。',
      'editBookmark.saveFailed': '更新收藏失敗。',
      'editBookmark.partialSaveFailed': '收藏僅部分更新。部分變更已儲存，但其他變更失敗：{error}',
      'editBookmark.public': '公開',
      'editBookmark.private': '非公開',
      'action.refresh': '重新整理',
      'action.createTag': '新增標籤',
      'action.sort': '切換排序順序',
      'toast.bookmarkUpdated': '收藏已更新 ✓',
      // Rule editor.
      'rule.new': '新增規則',
      'rule.tagPattern': '標籤或正規表示式',
      'rule.regex': '使用正規表示式',
      'rule.flags': '旗標',
      'rule.patternPlaceholder': '輸入標籤或正規表示式',
      'rule.regexInfo': '允許的旗標：i（不區分大小寫）、u（Unicode）、v（Unicode 集合）。u 與 v 不可同時使用。',
      'rule.add': '新增標籤',
      'rule.addGroup': '新增標籤或色彩群組',
      'rule.addInGroup': '新增標籤',
      'rule.type': '類型',
      'rule.single': '標籤或正規表示式',
      'rule.colored': '色彩群組',
      'rule.groupName': '群組名稱',
      'rule.groupColor': '群組顏色',
      'rule.groupTags': '群組內標籤',
      'rule.collapse': '收合標籤',
      'rule.expand': '展開標籤',
      'rule.blockHighlighted': '醒目標示時仍屏蔽',
      'rule.listRequired': '請提供規則清單。',
      'rule.needsText': '{location}：請輸入標籤或正規表示式。',
      'rule.itemLocation': '{tab}索引標籤，第 {item} 項',
      'rule.groupItemLocation': '{tab}索引標籤，群組 {group}，第 {item} 項',
      'rule.groupLocation': '群組 {number}',
      'rule.location': '規則 {number}',
      'rule.blockedLocation': '屏蔽規則',
      'rule.groupNeedsTags': '{tab}索引標籤，群組 {number}：請新增標籤清單。',
      'rule.invalidRegex': '{location}：{error}',
      'rule.combinedRegex': '{location}：合併後的正規表示式（{flags}）：{error}',
      'rule.noFlags': '無旗標',
      'field.combineRegexInfo': '可加快比對速度，但合併正規表示式後，錨點與後顧斷言的行為可能有所不同。',
      'text.explicitEmpty': '使用空字串',
      'text.fallback': '留空將使用目前語言的預設文字。勾選「使用空字串」可儲存空白文字。',
      // Filtering settings.
      'label.PIXIV_BLOCKED_TAGS': '要屏蔽的標籤',
      'label.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES': '合併正規表示式模式',
      'label.PIXIV_BLOCKED_TAGS_FAST': '符合第一個屏蔽標籤後停止比對',
      'label.PIXIV_BLOCK_AI': '屏蔽 AI 生成作品',
      'label.PIXIV_REMOVE_BLOCKED': '直接移除被屏蔽的作品',
      'field.removeBlockedInfo': '在 React 版面中，即使該版面在行動裝置上提供，也會將被屏蔽的作品從頁面中移除。Vue 版面會保留被屏蔽的卡片並改用遮罩隱藏，因為移除節點會干擾 pixiv 的頁內導覽。在側邊欄、彈出視窗以及作品展開頁底部的繪師列等精簡區域中會略過。',
      'field.blockAiInfo': '只屏蔽作者自行標記為 AI 生成的作品。',
      // User settings.
      'label.ADD_IMAGE_ARTIST': '在圖片卡片上新增繪師標籤',
      'label.LINK_COMMENT_USERNAMES': '讓留言中的使用者名稱可點擊',
      'field.artistTagInfo': '只會為沒有顯示原生繪師連結的圖片卡片新增繪師連結。在使用者個人主頁（書籤頁除外），以及側邊欄、彈出視窗和部分推薦清單等精簡區域中會略過。',
      'field.commentUsernameInfo': '會使用留言中既有的使用者連結，將留言作者的使用者名稱連結至其個人主頁。行動裝置上以 React 版面提供作品展開頁面時同樣適用。沒有既有使用者連結的留言會保持不變。',
      'label.PIXIV_BLOCKED_USERS': '要屏蔽的使用者 ID',
      'users.add': '新增使用者 ID',
      'users.id': '使用者 ID',
      'users.invalid': '每個使用者 ID 只能包含數字。',
      'users.info': '屏蔽這些 pixiv 使用者發布的作品。',
      // Highlight settings.
      'label.PIXIV_HIGHLIGHTED_TAGS': '要醒目標示的標籤',
      'label.PIXIV_HIGHLIGHTED_COLOR': '預設醒目標示顏色',
      'label.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES': '合併正規表示式模式',
      'label.PIXIV_HIGHLIGHTED_TAGS_FAST': '符合第一個設有顏色的群組後停止比對',
      'label.PIXIV_HIGHLIGHTED_BYPASS_BLOCK': '不要屏蔽已醒目標示的作品',
      'field.highlightInfo': '留空將使用預設顏色（#32cd32）。設為「transparent」可隱藏邊框，同時保留醒目標示作品的屏蔽略過功能。',
      'field.highlightFastInfo': '符合未設定顏色的群組後，仍會尋找後續設有顏色的群組；若無符合者，則使用預設顏色。',
      'field.highlightBypassInfo': '無法略過 UTags 的屏蔽，也無法略過已勾選「醒目標示時仍屏蔽」的屏蔽標籤規則。',
      // Tooltip settings.
      'label.ENABLE_FLOATING_TOOLTIPS': '使用 Floating UI 工具提示',
      'label.FLOATING_TOOLTIPS_STATIONARY_DELAY': '滑鼠停止移動後的延遲',
      'label.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE': '允許的滑鼠移動幅度',
      'label.FLOATING_TOOLTIPS_SHOW_DELAY': '鍵盤焦點延遲',
      'label.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY': '觸控長按延遲',
      'label.FLOATING_TOOLTIPS_OPTIONS': 'Floating UI 選項',
      'field.delayInfo': '滑鼠停止移動後的等待時間（毫秒）。',
      'field.toleranceInfo': '允許的滑鼠移動距離（像素）。',
      'field.floatingShowDelay': '鍵盤焦點的顯示延遲（毫秒）。',
      'field.floatingTouchHoldDelay': '觸控時長按多久才顯示工具提示（毫秒）。',
      'field.floatingJson': 'Floating UI 定位選項（JSON）。',
      // UTags integration.
      'label.UTAGS_INTEGRATION': '啟用 UTags 整合',
      'label.UTAGS_BLOCKED_TAGS': '要屏蔽的 UTag',
      'utags.add': '新增要屏蔽的 UTag',
      'utags.tag': 'UTag',
      'utags.info': '將在內建的「block」與「hide」標籤之外額外新增。',
      // Advanced settings: selectors and date formatting.
      'label.SELECTORS_HOME': '首頁選擇器',
      'label.SELECTORS_OWN_PROFILE': '自己的個人頁面選擇器',
      'label.SELECTORS_IMAGE': '作品卡片選擇器',
      'label.SELECTORS_IMAGE_TITLE': '作品標題選擇器',
      'label.SELECTORS_IMAGE_ARTIST_AVATAR': '作者頭像選擇器',
      'label.SELECTORS_IMAGE_AUXILIARY_ELEMENTS': '作品輔助元素選擇器',
      'label.SELECTORS_IMAGE_CONTROLS': '作品操作按鈕選擇器',
      'label.SELECTORS_IMAGE_BOOKMARKED': '已收藏標示選擇器',
      'label.SELECTORS_EXPANDED_VIEW_IMAGE': '作品詳細檢視選擇器',
      'label.SELECTORS_EXPANDED_VIEW_CONTROLS': '作品詳細檢視操作按鈕選擇器',
      'label.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE': '作品詳細檢視底部作者區塊選擇器',
      'label.SELECTORS_MULTI_VIEW': '多作品檢視選擇器',
      'label.SELECTORS_MULTI_VIEW_CONTROLS': '多作品檢視操作按鈕選擇器',
      'label.SELECTORS_FOLLOW_BUTTON_CONTAINER': '關注按鈕容器選擇器',
      'label.SELECTORS_FOLLOW_BUTTON': '關注按鈕選擇器',
      'label.SELECTORS_RECOMMENDED_USER_CONTAINER': '推薦使用者容器選擇器',
      'label.SELECTORS_TAG_BUTTON': '標籤按鈕選擇器',
      'label.SELECTORS_COMMENT': '留言選擇器',
      'label.SELECTORS_DATE': '日期元素選擇器',
      'label.DATE_CONVERSION': '轉換日期格式',
      'label.DATE_CONVERSION_LOCALES': '日期語系',
      'label.DATE_CONVERSION_OPTIONS': '日期格式',
      'label.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME': '隱藏首頁的小說推薦',
      'label.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME': '隱藏首頁的珍藏冊推薦',
      'selector.heading': '自訂 CSS 選擇器',
      'field.selectorInfo': '額外的 CSS 選擇器會附加到內建選擇器，不會取代它們。每行輸入一個 CSS 選擇器。',
      'field.dateInfo': '使用 Intl.DateTimeFormat 選項自訂日期顯示格式。',
      'sections.add': '新增區塊',
      'sections.parent': '父元素選擇器',
      'sections.header': '標題區域選擇器',
      'sections.images': '作品清單容器選擇器',
      'sections.info': '新增區塊會與內建區塊一併套用。每行輸入一個 CSS 選擇器；內建的檢查條件仍然有效。',
      'date.unspecified': '預設值',
      'date.systemTimezone': '系統時區',
      'date.example': '範例：{value}',
      'date.invalid': '無效的選項組合：{error}',
      'date.expectedObject': '請提供包含日期格式選項的物件。',
      'date.weekday': '星期',
      'date.era': '紀元',
      'date.year': '年',
      'date.month': '月',
      'date.day': '日',
      'date.dayPeriod': '時段（上午／下午等）',
      'date.hour': '小時',
      'date.minute': '分鐘',
      'date.second': '秒',
      'date.fractionalSecondDigits': '秒的小數位數',
      'date.hour12': '12 小時制',
      'date.hourCycle': '小時制類型',
      'date.timeZoneName': '時區名稱',
      'date.dateStyle': '日期樣式',
      'date.timeStyle': '時間樣式',
      'date.localeMatcher': '語系比對方式',
      'date.formatMatcher': '格式比對方式',
      'date.timeZone': '時區',
      'date.calendar': '曆法',
      'date.numberingSystem': '數字系統',
      'list.position': '移動至指定位置（1–{max}）',
      'list.drag': '拖曳以重新排序',
      'list.dragKeyboard': '拖曳或使用方向鍵重新排序',
      // Backup and import/export.
      'label.BACKUP_TOOLS': '匯入／匯出設定',
      'backup.intro': '匯出所有已儲存的設定，但不包含使用偏好。匯入時只更新 JSON 中提供的項目。',
      'backup.placeholder': '貼上設定 JSON，或選擇檔案...',
      'backup.aria': '設定 JSON',
      'backup.export': '匯出',
      'backup.copy': '複製',
      'backup.download': '下載',
      'backup.choose': '選擇檔案',
      'backup.import': '匯入',
      'alert.title': '提示',
      'alert.ok': '確定',
      'backup.emptyCopy': '請先匯出設定。',
      'backup.copied': '文字已複製到剪貼簿。',
      'backup.clipboardFailed': '無法自動複製。已選取文字，可手動複製。',
      'backup.emptyDownload': '請先匯出設定。',
      'backup.fileError': '無法讀取檔案：{error}',
      'backup.emptyImport': '請先貼上設定 JSON 或選擇檔案。',
      'backup.importConfirm': '確定要匯入 {count} 項設定嗎？\n\n匯入的項目將覆寫已儲存的設定，其他設定維持不變。設定視窗中尚未儲存的變更將會遺失。',
      'backup.imported': '設定已匯入。請重新載入頁面以套用變更。',
      'backup.importError': '無法匯入設定：{error}',
      'backup.objectError': '應提供 JSON 物件。',
      'backup.emptyObject': '匯入的物件是空的。',
      // Shared actions and feedback.
      'action.settings': '設定',
      'action.clearCaches': '清除快取',
      'action.reload': '重新載入頁面',
      'action.save': '儲存',
      'action.saved': '已儲存 ✓',
      'action.cancel': '取消',
      'action.reset': '重設',
      'action.importExport': '匯入／匯出',
      'action.close': '關閉',
      'action.moveUp': '上移',
      'action.moveDown': '下移',
      'action.deleteItem': '刪除項目',
      'action.showBlockedItems': '顯示遭封鎖的作品',
      'action.hideBlockedItems': '隱藏遭封鎖的作品',
      'message.save': '設定已儲存。請重新載入頁面以套用變更。',
      'message.reset': '設定已重設。請重新載入頁面以套用變更。',
      'message.resetConfirm': '確定要將所有設定還原為預設值嗎？',
      'message.cancelConfirm': '放棄未儲存的變更？',
      'message.openError': '無法開啟設定介面：{error}',
      'message.validation': '{key}：{error}',
      'toast.settingsUnsaved': '設定變更尚未儲存。',
      'toast.selectorsRebuilt': '已重新建構並快取 CSS 選擇器。',
      'toast.cachesCleared': '快取已清除 ✓',
      'toast.blockedItemsShown': '已顯示遭封鎖的作品 ✓',
      'toast.blockedItemsHidden': '已隱藏遭封鎖的作品 ✓',
      'validation.object': '應提供 JSON 物件。',
      'validation.arrayNull': '應提供陣列或 null。',
      'validation.arrayObjects': '應提供物件陣列。',
      'validation.string': '應提供字串。',
      'validation.positiveInteger': '請輸入正整數。',
      'validation.localeRequired': '請輸入有效的語言代碼，例如 en-GB。',
      // Runtime tooltip text.
      'tooltip.highlightedBy': '醒目標示依據：',
      'tooltip.blockedBy': '屏蔽原因：',
      'tooltip.blockableBy': '符合屏蔽條件：',
      'tooltip.skippedDueTo': '略過屏蔽的原因：',
      'tooltip.tags': '標籤：{tags}',
      'tooltip.userId': '使用者 ID：{id}',
      'tooltip.aiGenerated': 'AI 生成作品',
      'tooltip.inOwnProfile': '位於自己的個人頁面',
      'tooltip.imageBookmarked': '作品已收藏',
      'tooltip.imageHighlighted': '作品已醒目標示',
      'tooltip.utag': 'UTag：{tag}',
    },
  };
  // Region-specific Traditional Chinese. zh-CN is an alias for the `zh`
  // dictionary; older zh-Hant preferences continue to use Taiwan wording.
  const browserSettingsLocale = () => {
    for (const code of navigator.languages?.length ? navigator.languages : [navigator.language || 'en']) {
      const language = String(code).toLowerCase();
      const primary = language.split('-')[0];
      if (primary === 'ja' || primary === 'en') return primary;
      if (primary === 'zh') {
        const subtags = language.split('-');
        if (subtags.includes('hk') || subtags.includes('mo')) return 'zh-HK';
        if (subtags.includes('tw') || subtags.includes('hant')) return 'zh-TW';
        return 'zh';
      }
    }
    return 'en';
  };
  const resolveSettingsLocale = choice => {
    if (choice === 'zh-CN') return 'zh';
    if (choice === 'zh-Hant') return 'zh-TW'; // backwards compatibility
    return ['en', 'ja', 'zh', 'zh-HK', 'zh-TW'].includes(choice)
      ? choice
      : browserSettingsLocale();
  };
  let settingsUiLocale = resolveSettingsLocale(ENV.SETTINGS_LANGUAGE);
  const tr = (key, replacements = {}, locale = settingsUiLocale) => {
    const template = I18N[locale]?.[key] || I18N.en[key] || key;
    if (_debugMode) {
      if (!I18N.en[key]) console.warn('[Pixiv Utils]: Missing i18n key:', key);
      else if (locale !== 'en' && !I18N[locale]?.[key]) console.warn('[Pixiv Utils]: Missing locale translation:', locale, key);
    }
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.hasOwn(replacements, name) ? String(replacements[name]) : match);
  };

  // Read the installed userscript version directly from its @version metadata.
  const settingsPanelTitle = () => `${tr('settingsTitle')} v${GM_info.script.version}`;

  let customPromptDialog = null;
  let customPromptMessage = null;
  let customPromptCancel = null;
  let customPromptOk = null;
  let activePrompt = null;
  const customPromptQueue = [];

  const presentNextPrompt = () => {
    if (!customPromptDialog || customPromptDialog.open || !customPromptQueue.length) return;
    activePrompt = customPromptQueue.shift();
    customPromptMessage.textContent = activePrompt.message;
    customPromptDialog.setAttribute('role', activePrompt.confirm ? 'dialog' : 'alertdialog');
    customPromptCancel.hidden = !activePrompt.confirm;
    customPromptDialog.showModal();
    (activePrompt.confirm ? customPromptCancel : customPromptOk).focus();
  };

  const closePrompt = accepted => {
    if (!customPromptDialog?.open) return;
    if (activePrompt) activePrompt.result = Boolean(accepted);
    customPromptDialog.close();
  };

  const enqueuePrompt = (message, confirm) => {
    initializePromptDialog();
    const request = { message: String(message), confirm, result: false, resolve: null };
    if (confirm) {
      return new Promise(resolve => {
        request.resolve = resolve;
        customPromptQueue.push(request);
        presentNextPrompt();
      });
    }
    customPromptQueue.push(request);
    presentNextPrompt();
  };

  const showAlert = message => enqueuePrompt(message, false);
  const showConfirm = message => enqueuePrompt(message, true);

  const initializePromptDialog = () => {
    if (!customPromptDialog) {
      const dialog = document.createElement('dialog');
      dialog.className = 'pixiv-utils-alert';
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'pixiv-utils-alert-title');
      dialog.setAttribute('aria-describedby', 'pixiv-utils-alert-message');

      const content = document.createElement('div');
      content.className = 'pixiv-utils-alert-content';
      const header = document.createElement('div');
      header.className = 'pixiv-utils-alert-header';
      const title = document.createElement('h2');
      title.id = 'pixiv-utils-alert-title';
      title.textContent = tr('alert.title');
      const closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.className = 'pixiv-utils-alert-close';
      closeButton.textContent = '✕';
      closeButton.title = tr('action.close');
      closeButton.setAttribute('aria-label', tr('action.close'));
      closeButton.addEventListener('click', () => closePrompt(false));
      header.append(title, closeButton);

      const messageNode = document.createElement('p');
      messageNode.id = 'pixiv-utils-alert-message';
      messageNode.className = 'pixiv-utils-alert-message';
      const actions = document.createElement('div');
      actions.className = 'pixiv-utils-alert-actions';
      const cancelButton = document.createElement('button');
      cancelButton.type = 'button';
      cancelButton.className = 'pixiv-utils-alert-cancel';
      cancelButton.textContent = tr('action.cancel');
      cancelButton.hidden = true;
      cancelButton.addEventListener('click', () => closePrompt(false));
      const okButton = document.createElement('button');
      okButton.type = 'button';
      okButton.className = 'pixiv-utils-alert-ok';
      okButton.textContent = tr('alert.ok');
      okButton.addEventListener('click', () => closePrompt(true));
      actions.append(cancelButton, okButton);
      content.append(header, messageNode, actions);
      dialog.append(content);
      dialog.addEventListener('click', event => {
        if (event.target === dialog) closePrompt(false);
      });
      dialog.addEventListener('close', () => {
        const request = activePrompt;
        activePrompt = null;
        request?.resolve?.(request.result);
        presentNextPrompt();
      });
      (document.body || document.documentElement).append(dialog);
      // Reused singleton alert/prompt dialog: never contains artwork.
      observedSkipRoots.add(dialog);
      customPromptDialog = dialog;
      customPromptMessage = messageNode;
      customPromptCancel = cancelButton;
      customPromptOk = okButton;
    }
    presentNextPrompt();
  };

  const _DOCUMENT_FRAGMENT = document.createDocumentFragment();
  const isSelectorValid = selector => {
    try {
      _DOCUMENT_FRAGMENT.querySelector(selector);
      return true;
    } catch {
      return false;
    }
  };

  // Split top-level commas and discard CSS comments without touching quoted values.
  // Collapse runs of whitespace (including newlines) into single spaces outside of
  // quoted strings, so multi-line template literals normalize to single-line selectors.
  const splitSelectorList = selector => {
    const parts = [];
    let part = '';
    let depth = 0;
    let quote = null;
    let escaped = false;
    const appendSpace = () => {
      if (part.length === 0 || part.endsWith(' ')) return;
      part += ' ';
    };
    for (let i = 0; i < selector.length; i++) {
      const char = selector[i];
      if (escaped) {
        part += char;
        escaped = false;
        continue;
      }
      if (char === '\\') {
        part += char;
        escaped = true;
        continue;
      }
      if (quote) {
        part += char;
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        part += char;
        quote = char;
        continue;
      }
      if (char === '/' && selector[i + 1] === '*') {
        const commentEnd = selector.indexOf('*/', i + 2);
        if (commentEnd === -1) {
          appendSpace();
          part += selector.slice(i);
          break;
        }
        appendSpace();
        i = commentEnd + 1;
        continue;
      }
      if (/\s/.test(char)) {
        appendSpace();
        continue;
      }
      if (char === '(' || char === '[') {
        depth++;
      } else if (char === ')' || char === ']') {
        depth--;
      } else if (char === ',' && depth === 0) {
        const trimmed = part.trim();
        if (trimmed) parts.push(trimmed);
        part = '';
        continue;
      }
      part += char;
    }
    const trimmed = part.trim();
    if (trimmed) parts.push(trimmed);
    return parts.filter(Boolean);
  };

  const normalizeSelectorList = value => {
    const selector = Array.isArray(value) ? value.join(', ') : value || '';
    return splitSelectorList(selector).join(', ');
  };

  // Toggle-section gate: one cheap selector per section header/container that
  // lets a single observer find every bookmark-filter section without
  // registering each full :has() parent selector separately.
  const SECTION_GATE_CACHE_KEY = '_SECTIONS_TOGGLE_BOOKMARKED_GATE';
  const IMAGE_GATE_CACHE_KEY = '_SELECTORS_IMAGE_GATE';
  const GATE_CACHE_VERSION = 2;
  const GATE_MAX_LENGTH = 1800;

  const findMatchingParen = (text, openIndex) => {
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = openIndex; i < text.length; i++) {
      const char = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (quote) {
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  };

  const stripHasPseudos = selector => {
    let result = '';
    let index = 0;
    while (index < selector.length) {
      if (selector.startsWith(':has(', index)) {
        const close = findMatchingParen(selector, index + 4);
        if (close === -1) {
          result += selector.slice(index);
          break;
        }
        index = close + 1;
        continue;
      }
      result += selector[index];
      index += 1;
    }
    return result;
  };

  const extractHasArguments = selector => {
    const args = [];
    let index = 0;
    while (index < selector.length) {
      if (selector.startsWith(':has(', index)) {
        const close = findMatchingParen(selector, index + 4);
        if (close === -1) break;
        args.push(selector.slice(index + 5, close));
        index = close + 1;
        continue;
      }
      index += 1;
    }
    return args;
  };

  const splitCompoundsDetailed = selector => {
    const compounds = [];
    const combinators = [];
    let current = '';
    let pendingCombinator = null;
    let parenDepth = 0;
    let bracketDepth = 0;
    let quote = null;
    let escaped = false;
    for (let i = 0; i < selector.length; i++) {
      const char = selector[i];
      if (escaped) {
        current += char;
        escaped = false;
        continue;
      }
      if (char === '\\') {
        current += char;
        escaped = true;
        continue;
      }
      if (quote) {
        current += char;
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        current += char;
        quote = char;
        continue;
      }
      if (char === '(') {
        parenDepth += 1;
        current += char;
        continue;
      }
      if (char === ')') {
        parenDepth -= 1;
        current += char;
        continue;
      }
      if (char === '[') {
        bracketDepth += 1;
        current += char;
        continue;
      }
      if (char === ']') {
        bracketDepth -= 1;
        current += char;
        continue;
      }
      if (parenDepth === 0 && bracketDepth === 0) {
        if (char === '|' && selector[i + 1] === '|') {
          if (current.trim()) {
            compounds.push(current.trim());
            current = '';
          }
          pendingCombinator = '||';
          i += 1;
          continue;
        }
        if (/[\s>+~]/.test(char)) {
          if (current.trim()) {
            compounds.push(current.trim());
            current = '';
          }
          if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
            if (pendingCombinator === null) pendingCombinator = ' ';
          } else {
            pendingCombinator = char;
          }
          continue;
        }
        if (!current && pendingCombinator !== null && compounds.length) {
          combinators.push(pendingCombinator);
          pendingCombinator = null;
        }
      }
      current += char;
    }
    if (current.trim()) compounds.push(current.trim());
    return { compounds, combinators };
  };

  const splitCompounds = selector => splitCompoundsDetailed(selector).compounds;

  // The nearest specific compound that is still an ancestor of the subject.
  // Sibling combinators (+ or ~) make earlier compounds unsuitable as a prefix.
  const getAncestorPrefix = selector => {
    const { compounds, combinators } = splitCompoundsDetailed(selector);
    const lastIndex = compounds.length - 1;
    for (let index = lastIndex - 1; index >= 0; index--) {
      if (!isSpecificCompound(compounds[index])) continue;
      let isAncestor = true;
      for (let position = index; position < lastIndex; position++) {
        if (combinators[position] === '+' || combinators[position] === '~') {
          isAncestor = false;
          break;
        }
      }
      if (isAncestor) return compounds[index];
    }
    return null;
  };

  const isSpecificCompound = compound =>
    /[.#[]/.test(compound) && !compound.includes(':has(');

  const isRareBareTag = compound => /^(section|main|article)$/i.test(compound);

  const chunkGateSelectors = selectors => {
    const chunks = [];
    let chunk = '';
    for (const selector of selectors) {
      const candidate = chunk ? `${chunk}, ${selector}` : selector;
      if (chunk && candidate.length > GATE_MAX_LENGTH) {
        chunks.push(chunk);
        chunk = selector;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) chunks.push(chunk);
    return chunks;
  };

  // Target gates match a section, a header anchor inside it, or a concrete
  // descendant of a required ancestor. Scoping the descendant to the ancestor
  // keeps every gate concrete, so no registration needs to walk ancestors and
  // an ancestor that happens to exist without a section cannot cause repeated
  // unresolved lookups.
  const buildSectionGateGroups = sections => {
    const targets = new Set();
    for (const section of Array.isArray(sections) ? sections : []) {
      const parent = typeof section?.selectorParent === 'string' ? section.selectorParent : '';
      if (!parent) continue;
      let addedForSection = false;
      const addTarget = selector => {
        if (!isSelectorValid(selector)) return false;
        targets.add(selector);
        addedForSection = true;
        return true;
      };
      for (const part of splitSelectorList(parent)) {
        if (!part.includes(':has(')) {
          addTarget(part);
          continue;
        }
        const outsideCompounds = splitCompounds(stripHasPseudos(part));
        const lastIndex = outsideCompounds.length - 1;
        const ancestorPrefix = getAncestorPrefix(stripHasPseudos(part));
        let addedForPart = false;
        outsideCompounds.forEach((compound, index) => {
          if (index !== lastIndex || !isSpecificCompound(compound)) return;
          if (addTarget(compound)) addedForPart = true;
        });
        for (const arg of extractHasArguments(part)) {
          for (const argPart of splitSelectorList(arg)) {
            const compounds = splitCompounds(argPart.replace(/^[\s>+~]+/, ''));
            const candidate = compounds.at(-1);
            if (!candidate) continue;
            if (ancestorPrefix) {
              if (addTarget(`${ancestorPrefix} ${candidate}`)) addedForPart = true;
            } else if (isSpecificCompound(candidate) && addTarget(candidate)) {
              addedForPart = true;
            }
          }
        }
        if (!addedForPart) {
          const bare = outsideCompounds.find(isRareBareTag);
          addTarget(bare || part);
        }
      }
      if (!addedForSection) addTarget(parent);
    }
    return {
      version: GATE_CACHE_VERSION,
      targets: chunkGateSelectors(targets)
    };
  };

  // Image gates match a concrete anchor or card inside each image selector.
  // The resolver then uses the full image selector once per gate hit, which is
  // much less frequent than checking the full selector on every mutation.
  const buildImageGatePart = part => {
    const compounds = splitCompounds(part);
    const last = compounds.at(-1);
    if (!last) return [];
    // A specific subject is already a cheap card selector.
    if (isSpecificCompound(last)) return [last];
    if (!last.includes(':has(')) return [part];
    const ancestorPrefix = getAncestorPrefix(part);
    const candidates = [];
    for (const arg of extractHasArguments(last)) {
      for (const argPart of splitSelectorList(arg)) {
        const inside = splitCompounds(argPart.replace(/^[\s>+~]+/, ''));
        if (!inside.length) continue;
        const specific = inside.filter(isSpecificCompound);
        const candidate = specific.at(-1) || inside.at(-1);
        if (!candidate) continue;
        candidates.push(ancestorPrefix ? `${ancestorPrefix} ${candidate}` : candidate);
      }
    }
    return candidates.length ? candidates : [part];
  };

  const buildImageGateSelectors = selector => {
    const gates = new Set();
    for (const part of splitSelectorList(selector)) {
      for (const gate of buildImageGatePart(part)) {
        // A bare tag gate (e.g. `ul` or `a`) matches unrelated page chrome and
        // makes the resolver walk ancestors for every match. The full selector
        // still covers the card; such a gate adds cost without specificity.
        if (isSelectorValid(gate) && !/^[a-z][\w-]*$/i.test(gate)) gates.add(gate);
      }
    }
    // Keep a fallback for an unusual selector whose only usable gate was a
    // bare tag; otherwise that selector would silently stop observing cards.
    if (!gates.size && isSelectorValid(selector)) gates.add(selector);
    return chunkGateSelectors(gates);
  };

  // Valid CSS that matches nothing. Used to disable a single feature whose
  // selectors are unusable without affecting any other feature.
  const NEVER_MATCH_SELECTOR = '[data-pixiv_utils_disabled]';

  const CONFIG = {};

  // Reuse pre-built selectors from GM storage when they satisfy the integrity check.
  const _PREBUILT_KEY = '_PREBUILT';
  let selectorsCacheRebuiltNeedsToast = false;

  // Debug mode always bypasses and invalidates the pre-built selector cache.
  if (_debugMode) GM_setValue(_PREBUILT_KEY, null);

  const _prebuiltStored = GM_getValue(_PREBUILT_KEY, undefined);
  const _prebuilt = _prebuiltStored === undefined ? null : _prebuiltStored;
  const _hadPrebuiltCacheKey = _prebuiltStored !== undefined;
  // Normalize a section's selector fields without validating them. Shared by
  // the pre-built cache read path (which only needs comparable strings) and
  // normalizeSection().
  const normalizeSectionFields = section => {
    if (section === null || typeof section !== 'object' || Array.isArray(section)) return section;
    const result = { ...section };
    for (const selectorKey of ['selectorParent', 'selectorHeader', 'selectorImagesContainer']) {
      if (Object.prototype.hasOwnProperty.call(result, selectorKey)) {
        result[selectorKey] = normalizeSelectorList(result[selectorKey]);
      }
    }
    return result;
  };

  // Normalize and validate a section in a single pass; null when the section
  // or any of its selector fields is missing, empty, or invalid.
  const normalizeSection = section => {
    const result = normalizeSectionFields(section);
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    const valid = ['selectorParent', 'selectorHeader', 'selectorImagesContainer'].every(field =>
      typeof result[field] === 'string' && result[field] !== '' && isSelectorValid(result[field]));
    return valid ? result : null;
  };

  // Cache probe: normalize first so hand-edited multi-line or commented
  // selectors are judged on their parsed form.
  const isValidSection = section => normalizeSection(section) !== null;
  // A hand-edited cache can hold syntactically invalid selectors; reject it
  // so the build path below re-validates and isolates them. On a cache hit
  // this is the only validation pass selector settings get on a page load.
  const _prebuiltBaseValid = !_debugMode && Boolean(_prebuilt) && typeof _prebuilt === 'object' && !Array.isArray(_prebuilt) &&
    _prebuilt.version === GM_info.script.version &&
    _prebuilt.selectors && typeof _prebuilt.selectors === 'object' && !Array.isArray(_prebuilt.selectors);
  const _prebuiltSelectors = _prebuiltBaseValid ? _prebuilt.selectors : null;
  const _builtSelectors = {};
  const _rebuiltSelectorKeys = new Set();
  const _isSelectorStorageKey = key =>
    key.startsWith('SELECTORS_') || key === 'SECTIONS_TOGGLE_BOOKMARKED';
  const _isValidGateChunkList = (value, allowEmpty) =>
    Array.isArray(value) &&
    (allowEmpty || value.length > 0) &&
    value.every(entry => typeof entry === 'string' && entry !== '' && isSelectorValid(entry));
  const _cachedSelectorValue = key => {
    if (!_prebuiltSelectors || !Object.prototype.hasOwnProperty.call(_prebuiltSelectors, key)) return undefined;
    const value = _prebuiltSelectors[key];
    if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
      return Array.isArray(value) && value.every(isValidSection) ? value : undefined;
    }
    return typeof value === 'string' && isSelectorValid(value) ? value : undefined;
  };
  const _sectionsFromCache = storedSections => Array.isArray(storedSections)
    ? storedSections.map(storedSection => {
      const result = { ...storedSection };
      if (Array.isArray(PRESETS.SECTIONS_TOGGLE_BOOKMARKED)) {
        const normalizedPresets = PRESETS.SECTIONS_TOGGLE_BOOKMARKED.map(normalizeSectionFields);
        const match = normalizedPresets.find(presetSection =>
          presetSection && typeof presetSection === 'object' && !Array.isArray(presetSection) &&
          presetSection.selectorParent === result.selectorParent &&
          presetSection.selectorHeader === result.selectorHeader &&
          presetSection.selectorImagesContainer === result.selectorImagesContainer);
        if (match && typeof match.sanityCheck === 'function') {
          result.sanityCheck = match.sanityCheck;
        }
        if (match && Array.isArray(match.allowedModes)) {
          result.allowedModes = match.allowedModes.slice();
        }
      }
      return result;
    })
    : storedSections;
  const _serializeSelectorForCache = (key, value) => {
    if (key !== 'SECTIONS_TOGGLE_BOOKMARKED' || !Array.isArray(value)) return value;
    return value.map(section => {
      const result = {};
      if (section && typeof section === 'object' && !Array.isArray(section)) {
        for (const selectorKey of ['selectorParent', 'selectorHeader', 'selectorImagesContainer']) {
          if (Object.prototype.hasOwnProperty.call(section, selectorKey)) {
            result[selectorKey] = section[selectorKey];
          }
        }
      }
      return Object.keys(result).length ? result : section;
    });
  };
  const _storeSelectorValue = key => {
    _builtSelectors[key] = _serializeSelectorForCache(key, CONFIG[key]);
  };

  for (const key of Object.keys(ENV)) {
    const isSelectorKey = _isSelectorStorageKey(key);
    if (isSelectorKey) {
      const cachedSelector = _cachedSelectorValue(key);
      if (cachedSelector !== undefined) {
        CONFIG[key] = key === 'SECTIONS_TOGGLE_BOOKMARKED'
          ? _sectionsFromCache(cachedSelector)
          : cachedSelector;
        _builtSelectors[key] = cachedSelector;
        continue;
      }
    }

    // Extend hard-coded preset values with user-defined custom values, if applicable.
    if (key.startsWith('SELECTORS_')) {
      const presetSelector = normalizeSelectorList(PRESETS[key]);
      const customSelector = normalizeSelectorList(ENV[key]);
      const combinedSelector = [presetSelector, customSelector].filter(Boolean).join(', ');
      if (isSelectorValid(combinedSelector)) {
        CONFIG[key] = combinedSelector;
      } else {
        // Isolate the failure to this one setting: keep the built-in selectors
        // when they are valid on their own, otherwise disable only this
        // feature via a selector that never matches.
        const usePresets = Boolean(customSelector) && isSelectorValid(presetSelector);
        const reason = usePresets
          ? 'the custom selector was ignored and the built-in selectors remain active'
          : 'the affected feature is disabled';
        console.error(`[Pixiv Utils]: ${key} contains an invalid selector; ${reason}. Stored value =`, ENV[key]);
        CONFIG[key] = usePresets ? presetSelector : NEVER_MATCH_SELECTOR;
      }
    } else if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
      // Selectors may be written as multi-line template literals, just like SELECTORS_.
      // normalizeSection() normalizes and validates every field in a single pass
      // while preserving extra properties (e.g. sanityCheck); invalid sections
      // are dropped here, and runtime registration trusts CONFIG.
      const presetSections = Array.isArray(PRESETS[key])
        ? PRESETS[key].map(normalizeSection).filter((section, index) => {
          if (section) return true;
          console.error(`[Pixiv Utils]: ${key} preset section ${index} contains an invalid selector and was ignored. Stored value =`, PRESETS[key][index]);
          return false;
        })
        : PRESETS[key];
      if (Array.isArray(ENV[key])) {
        const customSections = [];
        ENV[key].forEach((section, index) => {
          const normalized = normalizeSection(section);
          if (normalized) {
            // allowedModes is preset-only metadata; do not let stored custom
            // sections opt into a restricted mode set.
            delete normalized.allowedModes;
            customSections.push(normalized);
          } else {
            console.error(`[Pixiv Utils]: ${key} section ${index} contains an invalid selector and was ignored. Stored value =`, section);
          }
        });
        CONFIG[key] = [...(Array.isArray(presetSections) ? presetSections : []), ...customSections];
      } else if (ENV[key] !== null && typeof ENV[key] === 'object' && !Array.isArray(ENV[key])) {
        CONFIG[key] = normalizeSection(ENV[key]);
      } else {
        CONFIG[key] = presetSections;
        if (ENV[key] !== null && ENV[key] !== undefined) {
          CONFIG[key] = ENV[key];
        }
      }
      if (!Array.isArray(CONFIG[key])) {
        console.error(`[Pixiv Utils]: ${key} must be an array of sections; using built-in sections. Stored value =`, ENV[key]);
        CONFIG[key] = Array.isArray(presetSections) ? presetSections : [];
      }
    } else if (Array.isArray(PRESETS[key])) {
      CONFIG[key] = PRESETS[key];
      if (ENV[key]) {
        const customValues = Array.isArray(ENV[key]) ? ENV[key] : ENV[key].split(',').map(s => s.trim());
        CONFIG[key].push(...customValues);
      }
    } else {
      CONFIG[key] = PRESETS[key] || null;
      if (ENV[key] !== null) {
        CONFIG[key] = ENV[key];
      }
    }
    if (isSelectorKey) {
      _rebuiltSelectorKeys.add(key);
      _storeSelectorValue(key);
    }
  }

  // Rebuild only the cache entries that were not reusable. This lets a settings
  // save remove a single selector (and its dependent gate) without discarding
  // the rest of the selector cache.
  const sectionsEmpty = Array.isArray(CONFIG.SECTIONS_TOGGLE_BOOKMARKED) &&
    CONFIG.SECTIONS_TOGGLE_BOOKMARKED.length === 0;
  const cachedSectionGate = _prebuiltSelectors?.[SECTION_GATE_CACHE_KEY];
  const cachedSectionGateValid = Boolean(cachedSectionGate) &&
    typeof cachedSectionGate === 'object' && !Array.isArray(cachedSectionGate) &&
    cachedSectionGate.version === GATE_CACHE_VERSION &&
    Array.isArray(cachedSectionGate.targets) &&
    cachedSectionGate.targets.every(entry =>
      typeof entry === 'string' && entry !== '' && isSelectorValid(entry)) &&
    (sectionsEmpty ? cachedSectionGate.targets.length === 0 : cachedSectionGate.targets.length > 0);
  const sectionGateGroups = cachedSectionGateValid &&
    !_rebuiltSelectorKeys.has('SECTIONS_TOGGLE_BOOKMARKED')
    ? cachedSectionGate
    : buildSectionGateGroups(CONFIG.SECTIONS_TOGGLE_BOOKMARKED);
  const sectionGateRebuilt = sectionGateGroups !== cachedSectionGate;

  const cachedImageGate = _prebuiltSelectors?.[IMAGE_GATE_CACHE_KEY];
  const cachedImageGateValid = Boolean(cachedImageGate) &&
    typeof cachedImageGate === 'object' && !Array.isArray(cachedImageGate) &&
    cachedImageGate.version === GATE_CACHE_VERSION;
  const imageGateImageValid = cachedImageGateValid &&
    _isValidGateChunkList(cachedImageGate.image, false) &&
    !_rebuiltSelectorKeys.has('SELECTORS_IMAGE');
  const imageGateArtistValid = cachedImageGateValid &&
    _isValidGateChunkList(cachedImageGate.artist, false) &&
    !_rebuiltSelectorKeys.has('SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE');
  const imageGateGroups = {
    version: GATE_CACHE_VERSION,
    image: imageGateImageValid
      ? cachedImageGate.image
      : buildImageGateSelectors(CONFIG.SELECTORS_IMAGE),
    artist: imageGateArtistValid
      ? cachedImageGate.artist
      : buildImageGateSelectors(CONFIG.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE)
  };
  const imageGateRebuilt = !(imageGateImageValid && imageGateArtistValid);
  const rebuiltCachedSelectors = _rebuiltSelectorKeys.size > 0 ||
    sectionGateRebuilt ||
    imageGateRebuilt;

  if (!_debugMode && (!_prebuiltSelectors || rebuiltCachedSelectors)) {
    _builtSelectors[SECTION_GATE_CACHE_KEY] = sectionGateGroups;
    _builtSelectors[IMAGE_GATE_CACHE_KEY] = imageGateGroups;
    GM_setValue(_PREBUILT_KEY, { version: GM_info.script.version, selectors: _builtSelectors });
    log('CSS selectors have been pre-built and cached for future runs.');
    selectorsCacheRebuiltNeedsToast = _hadPrebuiltCacheKey;
  } else if (_prebuiltSelectors) {
    log('Reusing cached pre-built CSS selectors.');
  }

  // Empty highlight-color overrides use the built-in default at runtime.
  // Keep storage unchanged (including explicit empty strings).
  if (CONFIG.PIXIV_HIGHLIGHTED_COLOR === '') {
    CONFIG.PIXIV_HIGHLIGHTED_COLOR = ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR;
  }

  // Runtime UI text comes from i18n only when a TEXT_* override is nullish.
  // An explicitly stored empty string is a deliberate override, not a fallback.
  for (const key of ENV_KEYS) {
    if (key.startsWith('TEXT_') && CONFIG[key] == null) CONFIG[key] = tr(`text.${key}`);
  }

  let logDebug = () => {};
  if (_debugMode) {
    logDebug = tlog;
    logDebug('CONFIG:', CONFIG);
  };

  /** GLOBAL UTILS **/

  const addPageDateStyle = /*css*/`
  .bookmark-detail-unit .meta:not([data-pixiv_utils_duplicate_date]) {
    display: none !important;
  }

  .bookmark-detail-unit .meta[data-pixiv_utils_duplicate_date] {
    display: block;
    font-size: 16px;
    font-weight: 700;
    color: inherit;
    margin-left: 0;
    margin-top: 10px;
  }
  `;

  // Initialize formatters only when dates are actually needed (page conversion
  // or artwork metadata). A malformed stored format must not abort the script.
  let dateFormatters = null;
  const getDateFormatter = (includeTime = true) => {
    if (!dateFormatters) {
      const create = (locale, options) => {
        const dateOnly = { ...options };
        for (const key of ['hour12', 'hourCycle', 'hour', 'minute', 'second']) delete dateOnly[key];
        return {
          full: new Intl.DateTimeFormat(locale, options),
          dateOnly: new Intl.DateTimeFormat(locale, dateOnly)
        };
      };
      try {
        dateFormatters = create(CONFIG.DATE_CONVERSION_LOCALES, CONFIG.DATE_CONVERSION_OPTIONS);
      } catch (error) {
        console.warn('[Pixiv Utils]: Invalid date formatting configuration; using defaults:', error);
        dateFormatters = create(ENV_DEFAULTS.DATE_CONVERSION_LOCALES, ENV_DEFAULTS.DATE_CONVERSION_OPTIONS);
      }
    }
    return includeTime ? dateFormatters.full : dateFormatters.dateOnly;
  };

  const formatArtworkDate = date => {
    try { return getDateFormatter().format(new Date(date)); } catch { return null; }
  };

  const convertDate = (element, fixJapanTime = false) => {
    // Support "updated on" popups
    const updatedOnRegexes = [
      /(^Image updated on )(.*)$/i // EN
    ];

    let prefix = '';
    let date;
    let dateHasHMS = true;

    let duplicateDate = element.nextElementSibling;
    if (!duplicateDate || !duplicateDate.dataset.pixiv_utils_duplicate_date) {
      duplicateDate = element.cloneNode(true);
      duplicateDate.dataset.pixiv_utils_duplicate_date = true;
      element.after(duplicateDate);
    }

    const attr = element.getAttribute('datetime');
    if (attr) {
      date = new Date(attr);
    } else {
      let dateText = element.textContent.trim();
      if (!dateText.includes(':')) {
        dateHasHMS = false;
      }

      for (const regex of updatedOnRegexes) {
        const _match = dateText.match(regex);
        if (_match) {
          dateText = _match[2];
          prefix = _match[1];
          break;
        }
      }

      // For dates hard-coded to Japan locale.
      const match = dateText.match(/^(\d{4})年(\d{2})月(\d{2})日 (\d{2}:\d{2})$/);
      if (match) {
        dateText = `${match[2]}-${match[3]}-${match[1]} ${match[4]}`;
      }

      // For pages which have the date display hardcoded to Japan time.
      if (fixJapanTime) {
        dateText += ' UTC+9';
      }

      date = new Date(dateText);
    }

    if (!date) {
      return false;
    }

    const timestamp = date.getTime();
    if (Number.isNaN(timestamp) || duplicateDate.dataset.pixiv_utils_date_timestamp === String(timestamp)) {
      return false;
    }

    if (prefix) {
      duplicateDate.dataset.pixiv_utils_date_prefix = prefix;
    }

    const dateString = getDateFormatter(dateHasHMS).format(date);

    duplicateDate.dataset.pixiv_utils_date_timestamp = timestamp;
    duplicateDate.textContent = prefix + dateString;
    return true;
  };

  /** INTERCEPT EARLY FOR CERTAIN ROUTES **/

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

  const path = location.pathname;

  // Codes beyond this block will not execute for these routes (mainly for efficiency).
  if (path.startsWith('/bookmark_add.php') || path.startsWith('/novel/bookmark_add.php')) {
    if (CONFIG.DATE_CONVERSION) {
      waitPageLoaded().then(() => {
        GM_addStyle(addPageDateStyle);
        const date = document.querySelector('.bookmark-detail-unit .meta');
        if (date) {
          // This page has the date display hardcoded to Japan time without an accompanying timestamp.
          convertDate(date, true);
        }
      });
    }

    log('bookmark_add.php detected. Excluding date conversion, script has terminated early.');
    return;
  }

  /** TUNABLES **/

  // Element polling (waitFor).
  const WAIT_FOR_POLL = Number.isSafeInteger(CONFIG.WAIT_FOR_POLL) && CONFIG.WAIT_FOR_POLL > 0
    ? CONFIG.WAIT_FOR_POLL
    : ENV_DEFAULTS.WAIT_FOR_POLL;
  const WAIT_FOR_TIMEOUT = 30000; // ms; callers can safely retry on later observations.

  // Animations (ms): the toast stack and the dialogs' entry fade share one
  // duration; the fallback adds grace past it so a missing transitionend
  // cannot hang toast exit teardown.
  const ANIMATION_TRANSITION_MS = 180;
  const ANIMATION_EXIT_FALLBACK_MS = ANIMATION_TRANSITION_MS + 70;

  // Toast stack: visible cap and default per-toast lifetime (ms).
  const MAX_VISIBLE_TOASTS = 3;
  const TOAST_DEFAULT_DURATION = 2500;

  // Each bookmark API request is retried this many times before failing.
  const BOOKMARK_API_RETRIES = 3;

  // The props objects reachable from a fiber's props: its own, plus the props
  // of its React children and grandchildren. The walk is bounded in both depth
  // and total size, so a props object with many children cannot stall it.
  const REACT_PROPS_TREE_DEPTH = 3;
  const REACT_PROPS_TREE_LIMIT = 64;

  // Toggle Bookmarked Modes.
  // 0 = Show all
  // 1 = Show not bookmarked
  // 2 = Show bookmarked
  const _TB_SHOW_ALL = 0;
  const _TB_SHOW_NOT_BOOKMARKED = 1;
  const _TB_SHOW_BOOKMARKED = 2;
  const _TB_MIN = _TB_SHOW_ALL;
  const TOGGLE_BOOKMARKED_MODES = [_TB_SHOW_ALL, _TB_SHOW_NOT_BOOKMARKED, _TB_SHOW_BOOKMARKED];

  // Preset sections may restrict the modes offered by their toggle button.
  // Custom sections do not carry this metadata and retain all three modes.
  const toggleModesForSection = sectionConfig => {
    const allowed = Array.isArray(sectionConfig?.allowedModes)
      ? sectionConfig.allowedModes.filter(mode => TOGGLE_BOOKMARKED_MODES.includes(mode))
      : TOGGLE_BOOKMARKED_MODES;
    const modes = [...new Set(allowed)];
    return modes.length ? modes : TOGGLE_BOOKMARKED_MODES;
  };
  const coerceToggleMode = (mode, modes) => modes.includes(mode) ? mode : modes[0];
  const cycleToggleMode = (mode, modes, direction) => {
    const index = modes.indexOf(mode);
    if (index === -1) return modes[0];
    return modes[(index + direction + modes.length) % modes.length];
  };

  /** SETTINGS PANEL (shared per-key storage panel) **/

  const settingsJson = value => JSON.stringify(value, null, 2);
  const regexRuleTitle = rule => rule.regex
    ? `/${String(rule.value || '').replace(/(^|[^\\])\//g, '$1\\/')}/${rule.flags || ''}`
    : rule.value || tr('rule.new');
  const isPlainObject = value => value !== null && typeof value === 'object' &&
    !Array.isArray(value);

  const editorTag = value => Array.isArray(value)
    ? { value: value[0], regex: true, flags: value[1] || '' }
    : { value, regex: false, flags: '' };
  const editorBlockedTag = value => isPlainObject(value)
    ? {
        value: typeof value.value === 'string' ? value.value : '',
        regex: value.regex === true,
        flags: value.regex === true && typeof value.flags === 'string' ? value.flags : '',
        blockHighlighted: value.blockHighlighted === true
      }
    : { ...editorTag(value), blockHighlighted: false };
  const storedTag = value => value.regex
    ? [value.value, value.flags || '']
    : value.value;
  const storedBlockedTag = value => value.blockHighlighted
    ? {
        value: value.value,
        regex: Boolean(value.regex),
        flags: value.regex ? value.flags || '' : '',
        blockHighlighted: true
      }
    : storedTag(value);

  const tagsToEditor = (value, highlighted = false) => {
    if (typeof value === 'string') value = value.split(',').map(s => s.trim()).filter(Boolean);
    if (!Array.isArray(value)) return [];
    if (!highlighted) return value.map(editorBlockedTag);
    return value.map(entry => isPlainObject(entry)
      ? {
          type: 'group',
          value: '',
          regex: false,
          flags: '',
          name: typeof entry.name === 'string' ? entry.name : '',
          color: entry.color || '',
          tags: Array.isArray(entry.tags) ? entry.tags.map(editorTag) : []
        }
      : { type: 'tag', color: '', tags: [], ...editorTag(entry) });
  };

  const tagsFromEditor = (value, highlighted = false) => {
    if (!Array.isArray(value)) return [];
    if (!highlighted) return value.map(storedBlockedTag);
    return value.map(entry => entry.type === 'group'
      ? {
          tags: (entry.tags || []).map(storedTag),
          ...(typeof entry.name === 'string' && entry.name.trim()
            ? { name: entry.name.trim() }
            : {}),
          ...(entry.color ? { color: entry.color } : {})
        }
      : storedTag(entry));
  };

  const sectionSelectorKeys = ['selectorParent', 'selectorHeader', 'selectorImagesContainer'];
  const sectionsToEditor = value => Array.isArray(value)
    ? value.map(entry =>
      Object.fromEntries(sectionSelectorKeys.map(key => [key,
        Array.isArray(entry[key]) ? entry[key].join('\n') : entry[key] || ''])))
    : [];
  const sectionsFromEditor = (value, previous) => {
    if (!value.length && previous == null) return null;
    return value.map(entry => Object.fromEntries(sectionSelectorKeys.map(key => {
      const lines = entry[key].split('\n').map(v => v.trim()).filter(Boolean);
      // Preserve selector arrays across edits and reordering; never reformat CSS commas.
      const matching = Array.isArray(previous) && previous.find(item =>
        Array.isArray(item[key]) && item[key].join('\n') === entry[key]);
      return [key, (matching || lines.length > 1) ? lines : lines.join(', ')];
    })));
  };
  const utagsToEditor = value => (Array.isArray(value)
    ? value
    : typeof value === 'string' ? value.split(',').map(v => v.trim()).filter(Boolean) : [])
    .map(value => ({ value }));
  // Keep Pixiv user IDs as strings, including any leading zeroes. Never use
  // a numeric input, since converting large IDs to Number can lose precision.
  const isPixivUserId = value => typeof value === 'string' && /^[0-9]+$/.test(value);
  const validateBlockedUsersEditor = value => Array.isArray(value) &&
    value.every(entry => isPlainObject(entry) && isPixivUserId(entry.userId));

  const localizedTextField = key => ({
    labelFor: control => control.querySelector('input')?.id || key,
    render: () => {
      const root = document.createElement('div');
      root.id = `${key}_wrapper`;
      root.className = 'pixiv-utils-text-editor';
      const input = document.createElement('input');
      input.id = key;
      input.type = 'text';
      input.className = 'gc-c';
      input.placeholder = tr(`text.${key}`);
      const label = document.createElement('label');
      label.className = 'pixiv-utils-empty-override';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      const span = document.createElement('span');
      span.textContent = tr('text.explicitEmpty');
      label.append(checkbox, span);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) input.value = '';
        input.disabled = checkbox.checked;
        // A change on the checkbox still needs to update the panel's dirty state.
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      root.append(input, label);
      root._textInput = input;
      root._emptyOverride = checkbox;
      return root;
    },
    get: element => element._emptyOverride.checked ? '' : element._textInput.value || null,
    set: (element, value) => {
      element._emptyOverride.checked = value === '';
      element._textInput.value = value || '';
      element._textInput.disabled = value === '';
    }
  });

  // Tag strings are single-line. Only case and Unicode flags affect matching.
  const validTagRegexFlags = flags => typeof flags === 'string' && /^[iuv]*$/.test(flags);

  const validateTagRegex = (pattern, flags) => {
    if (!validTagRegexFlags(flags)) return tr('rule.regexInfo');
    try { RegExp(pattern, flags); } catch (error) { return error.message; }
    return '';
  };

  const validateTagRules = (value, highlighted = false, combine = true) => {
    if (!Array.isArray(value)) return tr('rule.listRequired');
    const compiledGroups = new Map();
    const ruleLocation = (item, group = null) => tr(
      group === null ? 'rule.itemLocation' : 'rule.groupItemLocation',
      {
        tab: tr(highlighted ? 'tab.Highlights' : 'tab.Filtering'),
        item: item + 1,
        group: group === null ? '' : group + 1
      }
    );
    const check = (rules, getLocation) => {
      for (const [index, rule] of rules.entries()) {
        const location = getLocation(index);
        if (!rule || typeof rule.value !== 'string' || !rule.value.trim()) {
          return tr('rule.needsText', { location });
        }
        if (!rule.regex) continue;
        const flags = rule.flags || '';
        const regexError = validateTagRegex(rule.value, flags);
        if (regexError) return tr('rule.invalidRegex', { location, error: regexError });
        // Mirrors the runtime's grouping by the exact flags string.
        if (combine) {
          if (!compiledGroups.has(flags)) compiledGroups.set(flags, { sources: [], locations: [] });
          const compiledGroup = compiledGroups.get(flags);
          compiledGroup.sources.push(rule.value);
          compiledGroup.locations.push(location);
        }
      }
      return '';
    };
    let error = '';
    if (highlighted) {
      for (const [index, entry] of value.entries()) {
        if (entry.type === 'group') {
          if (!Array.isArray(entry.tags)) {
            return tr('rule.groupNeedsTags', {
              tab: tr('tab.Highlights'),
              number: index + 1
            });
          }
          error = check(entry.tags, item => ruleLocation(item, index));
        } else {
          error = check([entry], () => ruleLocation(index));
        }
        if (error) return error;
      }
    } else if ((error = check(value, item => ruleLocation(item)))) return error;
    if (combine) {
      for (const [flags, group] of compiledGroups) {
        try { RegExp(group.sources.join('|'), flags); } catch (err) {
          return tr('rule.combinedRegex', {
            location: group.locations.join(', '),
            flags: flags || tr('rule.noFlags'),
            error: err.message
          });
        }
      }
    }
    return '';
  };

  const tagRuleSchema = () => ({
    value: {
      type: 'text',
      label: tr('rule.tagPattern'),
      default: '',
      row: 'rule',
      placeholder: tr('rule.patternPlaceholder')
    },
    regex: { type: 'checkbox', label: tr('rule.regex'), default: false, row: 'rule' },
    flags: {
      type: 'text',
      label: tr('rule.flags'),
      default: '',
      row: 'rule',
      placeholder: 'iuv',
      depends: v => Boolean(v.regex)
    }
  });

  const createListOrderControls = row => {
    const position = document.createElement('input');
    position.type = 'number';
    position.min = '1';
    position.step = '1';
    position.inputMode = 'numeric';
    position.className = 'pixiv-utils-list-position';
    position.addEventListener('focus', () => position.select());
    // Index typing is purely navigation; don't send intermediate digits
    // through the panel's form/list input listeners.
    position.addEventListener('input', event => event.stopPropagation());
    position.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); position.blur(); }
    });
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'pixiv-utils-drag-handle';
    handle.title = tr('list.dragKeyboard');
    handle.setAttribute('aria-label', tr('list.dragKeyboard'));
    handle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Home End');
    handle.draggable = true;
    row._listPosition = position;
    return [handle, position];
  };

  // Shared collapsible renderer for every list field. Large lists
  // start as summary rows; a row's schema fields are built only when expanded.
  // Legacy list classes are retained so existing list-order, count, highlight,
  // and responsive CSS continue to work.
  const createCollapsibleList = (s, key, options = {}) => {
    const root = document.createElement('div');
    root.className = 'gc-list';
    root.id = key;
    const items = document.createElement('div');
    items.className = 'gc-list-items';
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'gc-list-add';
    addButton.textContent = s.addLabel || tr('rule.add');
    root.append(items, addButton);

    let collapsed = false;
    let rowCounter = 0;
    const sync = () => {
      if (options.onChange) options.onChange(root._readCollapsibleList());
      else root.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const normalizeRecord = record => {
      const result = { ...record };
      for (const [subKey, sub] of Object.entries(s.item || {})) {
        if (result[subKey] !== undefined) continue;
        result[subKey] = Array.isArray(sub.default)
          ? sub.default.slice()
          : sub.default;
      }
      return result;
    };
    const newRecord = () => normalizeRecord({});

    const buildRow = record => {
      const row = document.createElement('div');
      row.className = 'gc-li';
      row._listRecord = record;
      const head = document.createElement('div');
      head.className = 'gc-li-h';
      const title = document.createElement('span');
      title.className = 'gc-li-t';
      title.style.cursor = 'pointer';
      title.tabIndex = 0;
      title.setAttribute('role', 'button');
      const toggle = document.createElement('span');
      toggle.className = 'pixiv-utils-list-toggle';
      toggle.setAttribute('aria-hidden', 'true');
      const titleText = document.createElement('span');
      titleText.className = 'pixiv-utils-list-title';
      const indicator = document.createElement('span');
      indicator.className = 'pixiv-utils-list-indicator';
      indicator.hidden = true;
      indicator.setAttribute('role', 'img');
      title.append(toggle, titleText, indicator);
      let body = null;
      const controls = [];
      const updateTitle = () => {
        const expanded = Boolean(body && !body.hidden);
        toggle.classList.toggle('is-expanded', expanded);
        title.setAttribute('aria-expanded', String(expanded));
        titleText.textContent = s.itemTitle?.(record) || '';
        const indicatorLabel = s.itemIndicator?.(record) || '';
        indicator.hidden = !indicatorLabel;
        indicator.title = indicatorLabel;
        if (indicatorLabel) indicator.setAttribute('aria-label', indicatorLabel);
        else indicator.removeAttribute('aria-label');
      };
      const refreshVisibility = () => {
        for (const control of controls) {
          control.wrap.hidden = control.depends
            ? !control.depends(record)
            : false;
        }
      };
      const move = direction => {
        const sibling = direction < 0 ? row.previousElementSibling : row.nextElementSibling;
        if (!sibling) return;
        if (direction < 0) items.insertBefore(row, sibling);
        else items.insertBefore(sibling, row);
        for (const item of items.children) item._refresh?.();
        sync();
      };
      const [handle, position] = createListOrderControls(row);
      head.append(handle, position, title);
      for (const [direction, handler] of [[-1, () => move(-1)], [1, () => move(1)]]) {
        const button = document.createElement('button');
        const label = tr(direction < 0 ? 'action.moveUp' : 'action.moveDown');
        button.type = 'button';
        button.className = 'gc-ib pixiv-utils-list-move';
        button.dataset.listMove = direction < 0 ? 'up' : 'down';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.addEventListener('click', handler);
        head.append(button);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'gc-ib gc-bd';
      remove.setAttribute('aria-label', tr('action.deleteItem'));
      remove.title = tr('action.deleteItem');
      remove.addEventListener('click', () => {
        row.remove();
        for (const item of items.children) item._refresh?.();
        sync();
      });
      head.append(remove);
      row.append(head);

      const createControl = (subKey, sub, idBase, parent) => {
        if (sub.type === 'list') {
          const group = document.createElement('div');
          group.className = 'gc-g';
          group.dataset.pixivGroupCollapsed = 'true';
          const label = document.createElement('label');
          label.textContent = sub.label || subKey;
          const nested = createCollapsibleList(sub, `${idBase}_${subKey}`, {
            value: Array.isArray(record[subKey]) ? record[subKey] : [],
            onChange: values => {
              record[subKey] = values;
              updateTitle();
              sync();
            }
          });
          group.append(label, nested);
          parent.append(group);
          controls.push({ wrap: group, depends: sub.depends });
          return;
        }

        const id = `${idBase}_${subKey}`;
        const group = document.createElement('div');
        group.className = 'gc-g';
        const label = document.createElement('label');
        label.textContent = sub.label || subKey;
        let input;
        if (sub.type === 'textarea') {
          input = document.createElement('textarea');
          input.rows = sub.rows ?? 3;
        } else if (sub.type === 'select') {
          input = document.createElement('select');
          for (const [value, text] of Object.entries(sub.options || {})) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = text;
            input.append(option);
          }
        } else {
          input = document.createElement('input');
          input.type = sub.type === 'checkbox'
            ? 'checkbox'
            : sub.type === 'number'
              ? 'number'
              : sub.type === 'color' ? 'color' : 'text';
        }
        input.id = id;
        input.className = 'gc-c';
        if (sub.placeholder) input.placeholder = sub.placeholder;
        for (const [name, value] of Object.entries(sub.attrs || {})) {
          input.setAttribute(name, value);
        }
        if (sub.required) input.required = true;
        if (sub.type === 'checkbox') {
          input.checked = Boolean(record[subKey]);
          label.className = 'gc-ck';
          label.textContent = '';
          label.append(input, ` ${sub.label || subKey}`);
          group.append(label);
        } else {
          input.value = record[subKey] ?? '';
          label.htmlFor = id;
          group.append(label, input);
        }
        const update = () => {
          record[subKey] = sub.type === 'checkbox'
            ? input.checked
            : input.value;
          if (subKey === 'type' && input.value === 'group' && row._isNew) {
            const nestedGroup = body?.querySelector('.gc-g:has(> .gc-list[id$="_tags"])');
            if (nestedGroup) {
              nestedGroup.dataset.pixivGroupCollapsed = 'false';
              syncColoredGroupToggles(nestedGroup);
            }
          }
          updateTitle();
          refreshVisibility();
          sync();
        };
        input.addEventListener('input', update);
        input.addEventListener('change', update);
        parent.append(group);
        controls.push({ wrap: group, depends: sub.depends });
      };

      const ensureBody = () => {
        if (body) return body;
        body = document.createElement('div');
        body.className = 'gc-li-b';
        const rows = new Map();
        const idBase = `${key}_${rowCounter++}`;
        for (const [subKey, sub] of Object.entries(s.item || {})) {
          let parent = body;
          if (sub.row != null) {
            if (!rows.has(sub.row)) {
              const rowElement = document.createElement('div');
              rowElement.className = 'gc-r';
              rows.set(sub.row, rowElement);
              body.append(rowElement);
            }
            parent = rows.get(sub.row);
          }
          createControl(subKey, sub, idBase, parent);
        }
        refreshVisibility();
        row.append(body);
        syncColoredGroupToggles(body);
        syncSettingsSectionCounts();
        // Nested lists are created lazily with this body, so only those lists
        // need order controls, drag handlers and observers on first expand.
        if (body.querySelector('.gc-list')) {
          queueMicrotask(() => {
            if (settingsPanel?.isOpen) initListOrderControls(settingsPanel, body);
          });
        }
        return body;
      };

      const toggleBody = () => {
        if (body) {
          body.hidden = !body.hidden;
          updateTitle();
          return;
        }
        ensureBody().hidden = false;
        updateTitle();
      };
      row.addEventListener('click', event => {
        if (event.target.closest?.('.gc-li') !== row) return;
        const clickedBody = event.target.closest?.('.gc-li-b');
        if (clickedBody?.parentElement === row) return;
        if (event.target.closest?.('button, input, select, textarea, a, label')) return;
        toggleBody();
      });
      title.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggleBody();
      });
      row._ensureBody = ensureBody;
      row._refresh = updateTitle;
      return row;
    };

    root._writeCollapsibleList = value => {
      const records = Array.isArray(value) ? value.map(normalizeRecord) : [];
      // Existing stored rows start collapsed regardless of list length. New
      // rows added below explicitly open their editor.
      collapsed = records.length > 0;
      items.replaceChildren();
      rowCounter = 0;
      const fragment = document.createDocumentFragment();
      for (const record of records) {
        const row = buildRow(record);
        fragment.append(row);
        if (!collapsed) row._ensureBody();
        row._refresh();
      }
      items.append(fragment);
    };
    root._readCollapsibleList = () => [...items.children]
      .filter(row => row.classList.contains('gc-li'))
      .map(row => row._listRecord);
    root._syncCollapsibleList = sync;
    addButton.addEventListener('click', () => {
      const row = buildRow(newRecord());
      row._isNew = true;
      items.append(row);
      row._ensureBody().hidden = false;
      row._refresh();
      sync();
    });
    root._writeCollapsibleList(options.value ?? s.value ?? []);
    return root;
  };

  const dateOptionChoices = {
    weekday: ['', 'long', 'short', 'narrow'],
    era: ['', 'long', 'short', 'narrow'],
    year: ['', 'numeric', '2-digit'],
    month: ['', 'numeric', '2-digit', 'long', 'short', 'narrow'],
    day: ['', 'numeric', '2-digit'],
    dayPeriod: ['', 'narrow', 'short', 'long'],
    hour: ['', 'numeric', '2-digit'],
    minute: ['', 'numeric', '2-digit'],
    second: ['', 'numeric', '2-digit'],
    fractionalSecondDigits: ['', '1', '2', '3'],
    hour12: ['', 'true', 'false'],
    hourCycle: ['', 'h11', 'h12', 'h23', 'h24'],
    timeZoneName: ['', 'short', 'long', 'shortOffset', 'longOffset', 'shortGeneric', 'longGeneric'],
    dateStyle: ['', 'full', 'long', 'medium', 'short'],
    timeStyle: ['', 'full', 'long', 'medium', 'short'],
    localeMatcher: ['', 'lookup', 'best fit'],
    formatMatcher: ['', 'basic', 'best fit']
  };
  const dateTextOptions = ['timeZone', 'calendar', 'numberingSystem'];
  const dateKnownOptions = [...Object.keys(dateOptionChoices), ...dateTextOptions];

  const dateOptionsField = {
    render: field => {
      const root = document.createElement('div');
      root.id = 'DATE_CONVERSION_OPTIONS';
      root.className = 'pixiv-utils-date-editor';
      root._extraDateOptions = {};
      for (const key of dateKnownOptions) {
        const label = document.createElement('label');
        label.textContent = tr(`date.${key}`);
        let input;
        if (key in dateOptionChoices) {
          input = document.createElement('select');
          for (const option of dateOptionChoices[key]) {
            const el = document.createElement('option');
            el.value = option;
            el.textContent = option === '' ? tr('date.unspecified') : option;
            input.append(el);
          }
        } else {
          input = document.createElement('input');
          input.type = 'text';
          input.placeholder = key === 'timeZone' ? tr('date.systemTimezone') : tr('date.unspecified');
        }
        input.dataset.dateOption = key;
        label.append(input);
        root.append(label);
      }
      const preview = document.createElement('output');
      preview.className = 'pixiv-utils-date-preview';
      root.append(preview);
      const read = () => {
        const result = { ...root._extraDateOptions };
        for (const input of root.querySelectorAll('[data-date-option]')) {
          const key = input.dataset.dateOption;
          if (input.value !== '') {
            result[key] = key === 'hour12'
              ? input.value === 'true'
              : key === 'fractionalSecondDigits' ? Number(input.value) : input.value;
          }
        }
        return result;
      };
      const updatePreview = () => {
        try {
          const options = read();
          preview.textContent = tr('date.example', {
            value: new Intl.DateTimeFormat(
              root._dateLocale || CONFIG.DATE_CONVERSION_LOCALES,
              options
            ).format(new Date('2026-10-22T12:34:56Z'))
          });
          preview.title = '';
        } catch (error) {
          preview.textContent = tr('date.invalid', { error: error.message });
        }
      };
      root._readDate = read;
      root._updatePreview = updatePreview;
      root.addEventListener('input', updatePreview);
      root.addEventListener('change', updatePreview);
      return root;
    },
    get: element => element._readDate(),
    set: (element, value, panel) => {
      element._dateLocale = panel?.get?.('DATE_CONVERSION_LOCALES') || CONFIG.DATE_CONVERSION_LOCALES;
      const options = isPlainObject(value) ? value : {};
      element._extraDateOptions = Object.fromEntries(
        Object.entries(options).filter(([key]) => !dateKnownOptions.includes(key)));
      for (const input of element.querySelectorAll('[data-date-option]')) {
        const v = options[input.dataset.dateOption];
        input.value = v == null ? '' : String(v);
      }
      element._updatePreview();
    },
    validate: (value, values) => {
      if (!isPlainObject(value)) return tr('date.expectedObject');
      try {
        Intl.DateTimeFormat(
          values?.DATE_CONVERSION_LOCALES || CONFIG.DATE_CONVERSION_LOCALES,
          value
        );
      } catch (error) { return error.message; }
      return '';
    }
  };

  const jsonObjectField = (nullable = false) => ({
    type: 'textarea',
    rows: 9,
    attrs: { spellcheck: 'false' },
    validate: value => {
      try {
        const parsed = JSON.parse(value);
        if (nullable ? (parsed !== null && !Array.isArray(parsed)) : !isPlainObject(parsed)) {
          return tr(nullable ? 'validation.arrayNull' : 'validation.object');
        }
        if (nullable && Array.isArray(parsed) &&
          !parsed.every(entry => isPlainObject(entry))) return tr('validation.arrayObjects');
      } catch (error) { return error.message; }
      return '';
    }
  });

  // Only expose supported positioning options.
  const validateFloatingOptions = value => {
    if (!isPlainObject(value)) throw new TypeError('Expected a Floating UI options object.');
    const allowed = Object.keys(ENV_DEFAULTS.FLOATING_TOOLTIPS_OPTIONS);
    for (const [key, option] of Object.entries(value)) {
      if (!allowed.includes(key)) throw new TypeError(`Unknown Floating UI option: ${key}`);
      if (key === 'placement') {
        if (!/^(top|right|bottom|left)(-(start|end))?$/.test(option)) {
          throw new TypeError('placement must be top, right, bottom, left, or a -start/-end variant.');
        }
      } else if (key === 'strategy') {
        if (!['fixed', 'absolute'].includes(option)) throw new TypeError('strategy must be fixed or absolute.');
      } else if (!Number.isFinite(option) ||
        (key !== 'crossAxisOffset' && option < 0) ||
        (key === 'maxWidth' && option <= 0)) {
        throw new TypeError(`${key} must be a finite ${key === 'maxWidth' ? 'positive' : key === 'crossAxisOffset' ? '' : 'non-negative '}number.`);
      }
    }
  };

  // UI serialization only. No storage changes occur until Save, Reset or Import.
  const settingToEditor = (key, value) => {
    if (key === 'SETTINGS_LANGUAGE') return value === 'zh' ? 'zh-CN' : value === 'zh-Hant' ? 'zh-TW' : value;
    if (key === 'MODE') return value === 'DEBUG';
    if (key === 'SECTIONS_TOGGLE_BOOKMARKED') return sectionsToEditor(value);
    if (key === 'UTAGS_BLOCKED_TAGS') return utagsToEditor(value);
    if (key === 'PIXIV_BLOCKED_USERS') {
      return Array.isArray(value) ? value.map(userId => ({ userId })) : [];
    }
    if (key === 'PIXIV_BLOCKED_TAGS' || key === 'PIXIV_HIGHLIGHTED_TAGS') {
      return tagsToEditor(value, key === 'PIXIV_HIGHLIGHTED_TAGS');
    }
    if (key === 'FLOATING_TOOLTIPS_OPTIONS') return settingsJson(value);
    if (key.startsWith('SELECTORS_')) return Array.isArray(value) ? value.join('\n') : value || '';
    return value;
  };

  const editorToSetting = (key, value, previous) => {
    if (key === 'SETTINGS_LANGUAGE') return value === 'zh-CN' ? 'zh' : value;
    if (key === 'MODE') return value ? 'DEBUG' : 'PROD';
    if (key === 'SECTIONS_TOGGLE_BOOKMARKED') return sectionsFromEditor(value, previous);
    if (key === 'UTAGS_BLOCKED_TAGS') return value.map(rule => rule.value);
    if (key === 'PIXIV_BLOCKED_USERS') {
      if (!validateBlockedUsersEditor(value)) throw new TypeError(tr('users.invalid'));
      return value.map(entry => entry.userId);
    }
    if (key === 'PIXIV_BLOCKED_TAGS' || key === 'PIXIV_HIGHLIGHTED_TAGS') {
      return tagsFromEditor(value, key === 'PIXIV_HIGHLIGHTED_TAGS');
    }
    if (key === 'FLOATING_TOOLTIPS_OPTIONS') return JSON.parse(value);
    if (key.startsWith('SELECTORS_')) {
      // Always persist the line-separated textarea as an array; boot joins the
      // entries with commas, and plain string values stay supported for hand
      // edits made outside the settings panel.
      return value.split('\n').map(s => s.trim()).filter(Boolean);
    }
    return value;
  };

  const settingsTab = key => {
    if (key === 'SETTINGS_LANGUAGE' || key === 'DATE_CONVERSION' || key.startsWith('DATE_CONVERSION_') ||
      key === 'ENABLE_KEYBINDS' || key === 'REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME' ||
      key === 'REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME') return 'General';
    if (key.includes('BOOKMARK') && !key.startsWith('SELECTORS_') &&
      key !== 'SECTIONS_TOGGLE_BOOKMARKED') return 'Bookmarks';
    if (key === 'PIXIV_BLOCKED_USERS' || key === 'ADD_IMAGE_ARTIST' ||
      key === 'LINK_COMMENT_USERNAMES') return 'Users';
    if (key.startsWith('PIXIV_HIGHLIGHTED')) return 'Highlights';
    if (key.startsWith('PIXIV_')) return 'Filtering';
    if (key.startsWith('FLOATING_TOOLTIPS_') || key === 'ENABLE_FLOATING_TOOLTIPS') return 'Tooltips';
    if (key.startsWith('UTAGS_')) return 'UTags';
    return 'Advanced';
  };
  const settingsTabLabels = Object.fromEntries([
    'General', 'Bookmarks', 'Filtering', 'Users', 'Highlights',
    'Tooltips', 'UTags', 'Advanced', 'Backup'
  ].map(tab => [tab, () => tr(`tab.${tab}`)]));
  const makeSettingsDefinitions = () => {
    const definitions = {};
    const tabOrder = ['General', 'Bookmarks', 'Filtering', 'Users', 'Highlights', 'Tooltips', 'UTags', 'Advanced'];
    const priority = {
      MODE: -20,
      WAIT_FOR_POLL: -10,
      // Group the behavior switches above the tag/color editors.
      PIXIV_BLOCKED_TAGS_FAST: -20,
      PIXIV_REMOVE_BLOCKED: -10,
      PIXIV_HIGHLIGHTED_TAGS_FAST: -20,
      PIXIV_HIGHLIGHTED_BYPASS_BLOCK: -10,
      PIXIV_HIGHLIGHTED_COLOR: -5,
      // Keep the Users tab switches above the blocked-users list.
      ADD_IMAGE_ARTIST: -20,
      LINK_COMMENT_USERNAMES: -10
    };
    const options = Object.entries(ENV_DEFAULTS).sort(([a], [b]) =>
      Number(b === 'SETTINGS_LANGUAGE') - Number(a === 'SETTINGS_LANGUAGE') ||
      tabOrder.indexOf(settingsTab(a)) - tabOrder.indexOf(settingsTab(b)) ||
      (priority[a] ?? 0) - (priority[b] ?? 0));
    for (const [key, fallback] of options) {
      const field = {
        label: () => tr(`label.${key}`),
        tab: settingsTab(key),
        default: fallback,
        decode: value => settingToEditor(key, value),
        encode: (value, previous) => editorToSetting(key, value, previous)
      };
      if (fallback === null && settingToEditor(key, null) === null) {
        field.emptyValue = null;
      }
      if (key === 'MODE') {
        field.type = 'checkbox';
        field.label = tr('label.MODE');
        field.description = tr('field.debugInfo');
      } else if (key === 'WAIT_FOR_POLL') {
        field.type = 'number';
        field.min = 1;
        field.step = 1;
        field.validate = value => Number.isSafeInteger(value) && value > 0
          ? ''
          : tr('validation.positiveInteger');
      } else if (key === 'DATE_CONVERSION_LOCALES') {
        field.validate = value => {
          const locale = value.trim();
          if (!locale) return tr('validation.localeRequired');
          try {
            Intl.DateTimeFormat(locale);
          } catch (error) {
            return error.message;
          }
          return '';
        };
      } else if (key === 'SETTINGS_LANGUAGE') {
        field.type = 'select';
        field.options = {
          auto: () => tr('language.auto'),
          en: () => tr('language.en'),
          ja: () => tr('language.ja'),
          'zh-CN': () => tr('language.zh-CN'),
          'zh-HK': () => tr('language.zh-HK'),
          'zh-TW': () => tr('language.zh-TW')
        };
        field.description = () => tr('field.languageInfo');
      } else if (key.startsWith('TEXT_')) {
        Object.assign(field, localizedTextField(key));
      } else if (typeof fallback === 'boolean') {
        field.type = 'checkbox';
      } else if (typeof fallback === 'number') {
        field.type = 'number';
        field.min = 0;
      } else if (key === 'PIXIV_BLOCKED_TAGS' || key === 'PIXIV_HIGHLIGHTED_TAGS') {
        const highlighted = key === 'PIXIV_HIGHLIGHTED_TAGS';
        field.type = 'list';
        field.addLabel = tr(highlighted ? 'rule.addGroup' : 'rule.add');
        field.reorder = true;
        field.itemTitle = r => r.type === 'group'
          ? (r.name?.trim() || tr('rule.colored'))
          : regexRuleTitle(r);
        field.item = highlighted
          ? {
              type: {
                type: 'select',
                label: tr('rule.type'),
                default: 'tag',
                options: { tag: tr('rule.single'), group: tr('rule.colored') }
              },
              value: { ...tagRuleSchema().value, depends: r => r.type !== 'group' },
              regex: { ...tagRuleSchema().regex, depends: r => r.type !== 'group' },
              flags: { ...tagRuleSchema().flags, depends: r => r.type !== 'group' && r.regex },
              name: {
                type: 'text',
                label: tr('rule.groupName'),
                default: '',
                depends: r => r.type === 'group'
              },
              color: {
                type: 'text',
                label: tr('rule.groupColor'),
                default: '',
                placeholder: ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR,
                depends: r => r.type === 'group'
              },
              tags: {
                type: 'list',
                label: tr('rule.groupTags'),
                default: [],
                item: tagRuleSchema(),
                itemTitle: r => regexRuleTitle(r),
                addLabel: tr('rule.addInGroup'),
                reorder: true,
                depends: r => r.type === 'group'
              }
            }
          : {
              ...tagRuleSchema(),
              blockHighlighted: {
                type: 'checkbox',
                label: tr('rule.blockHighlighted'),
                default: false,
                row: 'blockHighlighted'
              }
            };
        if (!highlighted) {
          field.itemIndicator = r => r.blockHighlighted === true
            ? tr('rule.blockHighlighted')
            : '';
        }
        field.description = tr('rule.regexInfo');
      } else if (key === 'DATE_CONVERSION_OPTIONS') {
        Object.assign(field, dateOptionsField);
        field.description = tr('field.dateInfo');
      } else if (key === 'FLOATING_TOOLTIPS_OPTIONS') {
        Object.assign(field, jsonObjectField());
        field.validate = value => {
          try { validateFloatingOptions(JSON.parse(value)); } catch (error) { return error.message; }
          return '';
        };
        field.description = tr('field.floatingJson');
      } else if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
        field.type = 'list';
        field.addLabel = tr('sections.add');
        field.reorder = true;
        field.itemTitle = entry => entry.selectorParent || tr('sections.parent');
        field.item = {
          selectorParent: {
            type: 'textarea',
            rows: 2,
            required: true,
            default: '',
            label: tr('sections.parent')
          },
          selectorHeader: {
            type: 'textarea',
            rows: 2,
            required: true,
            default: '',
            label: tr('sections.header')
          },
          selectorImagesContainer: {
            type: 'textarea',
            rows: 2,
            required: true,
            default: '',
            label: tr('sections.images')
          }
        };
        field.description = tr('sections.info');
        field.validate = value => {
          for (const entry of value) {
            const values = [entry.selectorParent, entry.selectorHeader, entry.selectorImagesContainer];
            if (values.some(v => !normalizeSelectorList(v))) return tr('sections.info');
          }
          return '';
        };
      } else if (key === 'PIXIV_BLOCKED_USERS') {
        field.type = 'list';
        field.addLabel = tr('users.add');
        field.reorder = true;
        field.itemTitle = entry => entry.userId || tr('users.id');
        field.item = {
          userId: {
            type: 'text',
            label: tr('users.id'),
            default: '',
            required: true,
            attrs: { inputmode: 'numeric', pattern: '[0-9]+' }
          }
        };
        field.description = tr('users.info');
        field.validate = value => validateBlockedUsersEditor(value) ? '' : tr('users.invalid');
      } else if (key === 'UTAGS_BLOCKED_TAGS') {
        field.type = 'list';
        field.addLabel = tr('utags.add');
        field.reorder = true;
        field.itemTitle = entry => entry.value || tr('utags.tag');
        field.item = {
          value: { type: 'text', label: tr('utags.tag'), default: '', required: true }
        };
        field.description = tr('utags.info');
        field.validate = value => value.some(entry => !entry.value?.trim()) ? tr('validation.string') : '';
      } else if (key.startsWith('SELECTORS_')) {
        field.type = 'textarea';
        field.rows = 3;
      } else if (typeof fallback === 'string') {
        field.type = 'text';
        if (key === 'PIXIV_HIGHLIGHTED_COLOR') {
          field.description = tr('field.highlightInfo');
          field.placeholder = ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR;
        }
      } else {
        field.type = 'textarea';
        field.rows = 5;
        field.validate = value => {
          try {
            JSON.parse(value);
            return '';
          } catch (error) {
            return error.message;
          }
        };
      }
      if (key === 'TEXT_TOGGLE_BOOKMARKED') field.description = tr('field.bookmarkFilterTextInfo');
      if (key === 'ENABLE_KEYBINDS') field.description = tr('field.keybindInfo');
      if (key === 'ENABLE_FANCY_EDIT_BOOKMARK') field.description = tr('field.fancyPanelInfo');
      if (key === 'PIXIV_BLOCK_AI') field.description = tr('field.blockAiInfo');
      if (key === 'PIXIV_REMOVE_BLOCKED') field.description = tr('field.removeBlockedInfo');
      if (key === 'ADD_IMAGE_ARTIST') field.description = tr('field.artistTagInfo');
      if (key === 'LINK_COMMENT_USERNAMES') field.description = tr('field.commentUsernameInfo');
      if (key.endsWith('_COMBINE_REGEXES')) field.description = tr('field.combineRegexInfo');
      if (key === 'PIXIV_HIGHLIGHTED_BYPASS_BLOCK') field.description = tr('field.highlightBypassInfo');
      if (key === 'PIXIV_HIGHLIGHTED_TAGS_FAST') field.description = tr('field.highlightFastInfo');
      if (key === 'FLOATING_TOOLTIPS_STATIONARY_DELAY') field.description = tr('field.delayInfo');
      if (key === 'FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE') field.description = tr('field.toleranceInfo');
      if (key === 'FLOATING_TOOLTIPS_SHOW_DELAY') field.description = tr('field.floatingShowDelay');
      if (key === 'FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY') field.description = tr('field.floatingTouchHoldDelay');
      if (key === 'WAIT_FOR_POLL') field.description = tr('field.waitForPoll');
      definitions[key] = field;
    }
    // Backup controls are managed locally and never persisted as configuration values.
    definitions.BACKUP_TOOLS = {
      tab: 'Backup',
      label: () => tr('label.BACKUP_TOOLS'),
      save: false,
      default: '',
      ...backupField
    };
    for (const [key, field] of Object.entries(definitions)) {
      if (field.type !== 'list') continue;
      field.render = s => createCollapsibleList(s, key);
      field.get = element => element._readCollapsibleList();
      field.set = (element, value) => element._writeCollapsibleList(value);
    }
    return definitions;
  };

  // Validate a backup as one unit before writing any GM storage keys. Existing
  // per-key storage and partial-import semantics are preserved.
  const validateBackupSettings = imported => {
    if (!isPlainObject(imported)) throw new TypeError(tr('backup.objectError'));
    const get = key => Object.hasOwn(imported, key)
      ? imported[key]
      : getSetting(key);
    const textRuleValid = value => {
      if (typeof value === 'string') return true;
      if (!Array.isArray(value) || value.length !== 2 ||
        typeof value[0] !== 'string' || typeof value[1] !== 'string') return false;
      return validTagRegexFlags(value[1]);
    };
    const blockedRuleValid = value => textRuleValid(value) || (
      isPlainObject(value) &&
      typeof value.value === 'string' &&
      (value.regex === undefined || typeof value.regex === 'boolean') &&
      (value.flags === undefined || typeof value.flags === 'string') &&
      (value.blockHighlighted === undefined || typeof value.blockHighlighted === 'boolean')
    );
    const validateTagArray = (key, value, highlighted) => {
      if (value === null) return;
      // Keep compatibility with legacy comma-separated custom-tag settings.
      if (typeof value === 'string') value = value.split(',').map(tag => tag.trim()).filter(Boolean);
      if (!Array.isArray(value)) throw new TypeError(`${key}: expected a list, string, or null.`);
      for (const entry of value) {
        if (highlighted && isPlainObject(entry)) {
          if (!Array.isArray(entry.tags) || !entry.tags.every(textRuleValid) ||
            (entry.name !== undefined && typeof entry.name !== 'string') ||
            (entry.color !== undefined && typeof entry.color !== 'string')) {
            throw new TypeError(`${key}: invalid colored group.`);
          }
        } else if (highlighted ? !textRuleValid(entry) : !blockedRuleValid(entry)) {
          throw new TypeError(`${key}: invalid literal tag or regex [pattern, flags].`);
        }
      }
      const error = validateTagRules(tagsToEditor(value, highlighted), highlighted,
        Boolean(get(`${key}_COMBINE_REGEXES`)));
      if (error) throw new TypeError(`${key}: ${error}`);
    };
    for (const [key, value] of Object.entries(imported)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) {
        throw new TypeError(`Unsafe setting name: ${key}`);
      }
      if (key.startsWith('PREF_')) continue;
      if (!Object.hasOwn(ENV_DEFAULTS, key)) {
        // Tolerate unknown or legacy keys in backups; only known config keys
        // have schemas. This retains the original partial-import semantics.
        continue;
      }
      const def = ENV_DEFAULTS[key];
      if (key === 'MODE') {
        if (!['DEBUG', 'PROD'].includes(value)) throw new TypeError('MODE: expected DEBUG or PROD.');
      } else if (key === 'SETTINGS_LANGUAGE') {
        if (!['auto', 'en', 'ja', 'zh', 'zh-CN', 'zh-HK', 'zh-TW', 'zh-Hant'].includes(value)) {
          throw new TypeError(`${key}: unsupported language.`);
        }
      } else if (key === 'PIXIV_BLOCKED_TAGS' || key === 'PIXIV_HIGHLIGHTED_TAGS') {
        validateTagArray(key, value, key === 'PIXIV_HIGHLIGHTED_TAGS');
      } else if (key === 'PIXIV_BLOCKED_USERS') {
        if (!Array.isArray(value) || !value.every(isPixivUserId)) {
          throw new TypeError(`${key}: ${tr('users.invalid')}`);
        }
      } else if (key === 'UTAGS_BLOCKED_TAGS') {
        if (typeof value !== 'string' &&
          !(Array.isArray(value) && value.every(item => typeof item === 'string'))) {
          throw new TypeError(`${key}: expected a string or array of strings.`);
        }
      } else if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
        if (value !== null && (!Array.isArray(value) || !value.every(section =>
          isPlainObject(section) && sectionSelectorKeys.every(name => {
            const selector = section[name];
            if (typeof selector === 'string') return Boolean(selector.trim());
            return Array.isArray(selector) && selector.length > 0 &&
              selector.every(item => typeof item === 'string' && Boolean(item.trim()));
          })))) {
          throw new TypeError(`${key}: expected sections containing all three selectors.`);
        }
      } else if (key.startsWith('SELECTORS_')) {
        if (value !== null && typeof value !== 'string' &&
          !(Array.isArray(value) && value.every(item => typeof item === 'string'))) {
          throw new TypeError(`${key}: expected a selector string, array, or null.`);
        }
      } else if (key === 'DATE_CONVERSION_OPTIONS') {
        if (!isPlainObject(value)) throw new TypeError(`${key}: expected an object.`);
        try {
          Intl.DateTimeFormat(get('DATE_CONVERSION_LOCALES'), value);
        } catch (error) { throw new TypeError(`${key}: ${error.message}`); }
      } else if (key === 'DATE_CONVERSION_LOCALES') {
        if (typeof value !== 'string') throw new TypeError(`${key}: expected a locale string.`);
        try { Intl.DateTimeFormat(value, get('DATE_CONVERSION_OPTIONS')); } catch (error) { throw new TypeError(`${key}: ${error.message}`); }
      } else if (key === 'FLOATING_TOOLTIPS_OPTIONS') {
        validateFloatingOptions(value);
      } else if (key === 'WAIT_FOR_POLL') {
        if (!Number.isSafeInteger(value) || value < 1) {
          throw new TypeError(`${key}: expected a positive integer.`);
        }
      } else if (key.startsWith('TEXT_') || def === null) {
        if (value !== null && typeof value !== 'string') {
          throw new TypeError(`${key}: expected a string or null.`);
        }
      } else if (typeof def === 'boolean') {
        if (typeof value !== 'boolean') throw new TypeError(`${key}: expected a boolean.`);
      } else if (typeof def === 'number') {
        if (!Number.isFinite(value) || value < 0) {
          throw new TypeError(`${key}: expected a non-negative number.`);
        }
      } else if (typeof def === 'string' && typeof value !== 'string') {
        throw new TypeError(`${key}: expected a string.`);
      }
    }
  };

  const importExistingSettings = async (json, panel = settingsPanel) => {
    try {
      const imported = JSON.parse(json);
      if (!isPlainObject(imported)) throw new TypeError(tr('backup.objectError'));
      if (!Object.keys(imported).length) throw new Error(tr('backup.emptyObject'));
      for (const key of Object.keys(imported)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
        imported[key] = normalizeStoredValue(key, imported[key]);
      }
      validateBackupSettings(imported);
      const importedKeys = Object.keys(imported)
        .filter(key => key !== _PREBUILT_KEY && !key.startsWith('PREF_'));
      if (!importedKeys.length) throw new Error(tr('backup.emptyImport'));
      if (!await showConfirm(tr('backup.importConfirm', { count: importedKeys.length }))) return false;
      for (const key of importedKeys) {
        GM_setValue(key, imported[key]);
      }
      GM_setValue(_PREBUILT_KEY, null);
      const importedLanguage = imported.SETTINGS_LANGUAGE;
      if (importedLanguage !== undefined) {
        const locale = resolveSettingsLocale(importedLanguage);
        if (locale !== settingsUiLocale) {
          settingsUiLocale = locale;
          refreshMenuCommands();
        }
      }
      if (panel?.isOpen) {
        panel.reload();
        if (importedLanguage !== undefined && settingsPanelLocale !== settingsUiLocale) {
          reinitSettingsPanel(settingsUiLocale);
        } else {
          refreshSettingsEnhancements(panel, false);
        }
      }
      showAlert(tr('backup.imported'));
      return true;
    } catch (error) {
      showAlert(tr('backup.importError', { error: error.message }));
      return false;
    }
  };

  const backupField = {
    render: () => {
      const root = document.createElement('div');
      root.className = 'pixiv-utils-backup';
      const instructions = document.createElement('p');
      instructions.textContent = tr('backup.intro');
      const textarea = document.createElement('textarea');
      textarea.rows = 16;
      textarea.placeholder = tr('backup.placeholder');
      textarea.spellcheck = false;
      textarea.setAttribute('aria-label', tr('backup.aria'));
      const buttons = document.createElement('div');
      buttons.className = 'pixiv-utils-backup-buttons';
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.json,application/json';
      fileInput.hidden = true;
      const addButton = (label, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', onClick);
        buttons.append(button);
        return button;
      };
      addButton(tr('backup.export'), () => {
        textarea.value = settingsJson(Object.fromEntries(
          GM_listValues().filter(key => key !== _PREBUILT_KEY && !key.startsWith('PREF_'))
            .map(key => [key, normalizeStoredValue(key, GM_getValue(key))])));
      });
      addButton(tr('backup.copy'), async () => {
        if (!textarea.value.trim()) return showAlert(tr('backup.emptyCopy'));
        try {
          await navigator.clipboard.writeText(textarea.value);
          showAlert(tr('backup.copied'));
        } catch (error) {
          textarea.focus();
          textarea.select();
          showAlert(tr('backup.clipboardFailed'));
        }
      });
      addButton(tr('backup.download'), () => {
        if (!textarea.value.trim()) return showAlert(tr('backup.emptyDownload'));
        const blob = new Blob([textarea.value], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Bobbys_Pixiv_Utils_Settings.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      addButton(tr('backup.choose'), () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try { textarea.value = await file.text(); } catch (error) { showAlert(tr('backup.fileError', { error: error.message })); }
        fileInput.value = '';
      });
      addButton(tr('backup.import'), () => {
        if (!textarea.value.trim()) return showAlert(tr('backup.emptyImport'));
        importExistingSettings(textarea.value);
      });
      root.append(instructions, textarea, buttons, fileInput);
      return root;
    },
    get: () => '',
    set: () => {}
  };

  // Keep all visual-only list helpers independent of the underlying stored rule values.
  const getSettingsHighlightColor = () =>
    document.querySelector('.gc-p input[id="PIXIV_HIGHLIGHTED_COLOR"]')?.value.trim() ||
    ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR;

  const updateColorInputBorder = (input, fallback = '') => {
    const color = input.value.trim() || fallback;
    // Native color parsing accepts named colors, rgb(), transparent, etc.
    if (color && CSS.supports('color', color)) {
      input.style.borderColor = color;
      // An outer ring thickens the visual border without changing element dimensions.
      input.style.boxShadow = `0 0 0 1px ${color}`;
    } else {
      input.style.removeProperty('border-color');
      input.style.removeProperty('box-shadow');
    }
  };

  const syncColoredGroupToggles = (scope = document) => {
    const groups = scope.matches?.('.gc-g:has(> .gc-list[id$="_tags"])')
      ? [scope]
      : scope.querySelectorAll('.gc-p .gc-g:has(> .gc-list[id$="_tags"]), .gc-g:has(> .gc-list[id$="_tags"])');
    let highlightFallback;
    for (const container of groups) {
      const list = container.querySelector(':scope > .gc-list');
      const hasTags = Boolean(list?.querySelector(':scope > .gc-list-items > .gc-li'));
      const label = container.querySelector(':scope > label');
      if (!label) continue;

      const groupHasTags = () => Boolean(
        container.querySelector(':scope > .gc-list > .gc-list-items > .gc-li')
      );
      const isNewGroup = container.dataset.pixivGroupCollapsed === 'false';
      const toggleEnabled = hasTags || isNewGroup;
      if (!label.dataset.pixivGroupToggle) {
        const toggle = () => {
          if (!groupHasTags() && container.dataset.pixivGroupCollapsed !== 'false') return;
          container.classList.toggle('pixiv-utils-nested-collapsed');
          syncColoredGroupToggles();
        };
        label.addEventListener('click', toggle);
        label.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          toggle();
        });
        label.dataset.pixivGroupToggle = 'true';
      }
      const wasToggle = label.classList.contains('pixiv-utils-group-toggle');
      if (toggleEnabled) {
        label.classList.add('pixiv-utils-group-toggle');
        label.tabIndex = 0;
        label.setAttribute('role', 'button');
        // Stored groups start collapsed; a newly added group item opts out.
        if (!wasToggle) {
          container.classList.toggle('pixiv-utils-nested-collapsed', !isNewGroup);
        }
      } else {
        label.classList.remove('pixiv-utils-group-toggle');
        label.removeAttribute('tabindex');
        label.removeAttribute('role');
        label.removeAttribute('aria-expanded');
        container.classList.remove('pixiv-utils-nested-collapsed');
      }
      if (toggleEnabled) {
        const collapsed = container.classList.contains('pixiv-utils-nested-collapsed');
        label.setAttribute('aria-expanded', String(!collapsed));
      }

      const input = container.closest('.gc-li-b')?.querySelector('input[id$="_color"]');
      if (input) {
        if (highlightFallback === undefined) highlightFallback = getSettingsHighlightColor();
        input.placeholder = highlightFallback;
        if (!input.dataset.pixivUtilsColorListener) {
          input.addEventListener('input', () => updateColorInputBorder(input, getSettingsHighlightColor()));
          input.dataset.pixivUtilsColorListener = 'true';
        }
        updateColorInputBorder(input, highlightFallback);
      }
    }
  };

  // Counted settings sections. Colored-group tag lists are nested lists, so
  // they are matched separately by their `_tags` id and containing `.gc-li`.
  const settingsCountedListIds = new Set([
    'PIXIV_BLOCKED_TAGS',
    'PIXIV_BLOCKED_USERS',
    'PIXIV_HIGHLIGHTED_TAGS',
    'UTAGS_BLOCKED_TAGS',
    'SECTIONS_TOGGLE_BOOKMARKED'
  ]);
  const syncSettingsSectionCounts = (panel = settingsPanel) => {
    const dialog = panel?.dialog;
    if (!dialog) return;
    for (const list of dialog.querySelectorAll('.gc-list')) {
      const id = list.id;
      const isGroupTags = Boolean(list.closest('.gc-li')) && id.endsWith('_tags');
      if (!settingsCountedListIds.has(id) && !isGroupTags) continue;
      const label = list.closest('.gc-g')?.querySelector(':scope > label');
      if (!label) continue;
      const count = list.querySelectorAll(':scope > .gc-list-items > .gc-li').length;
      const base = label.dataset.pixivUtilsBaseLabel ??
        label.textContent.replace(/\s*[（(]\d+[)）]\s*$/u, '');
      label.dataset.pixivUtilsBaseLabel = base;
      const suffix = settingsUiLocale.startsWith('en')
        ? ` (${count})`
        : `（${count}）`;
      const countSpan = document.createElement('span');
      countSpan.className = 'pixiv-utils-settings-count';
      countSpan.textContent = suffix;
      label.textContent = base;
      label.append(countSpan);
    }
  };

  // Shared notices and section dividers are rendered once per panel/reinit. The
  // underlying setting fields retain their original IDs and value adapters.
  const syncSettingsDecorations = (panel = settingsPanel) => {
    const dialog = panel?.dialog;
    if (!dialog) return;
    const insertBefore = (key, className, content = '') => {
      const group = dialog.querySelector(`[data-key="${key}"]`);
      if (!group || group.parentElement.querySelector(`:scope > .${className}[data-before="${key}"]`)) return;
      const node = document.createElement('div');
      node.className = className;
      node.dataset.before = key;
      if (content) node.textContent = content;
      group.before(node);
    };
    for (const key of ['DATE_CONVERSION', 'REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME',
      'TEXT_EDIT_BOOKMARK', 'TEXT_TOGGLE_BOOKMARKED_SHOW_ALL', 'PIXIV_BLOCK_AI',
      'PIXIV_BLOCKED_TAGS', 'PIXIV_BLOCKED_USERS', 'PIXIV_HIGHLIGHTED_COLOR',
      'PIXIV_HIGHLIGHTED_TAGS', 'FLOATING_TOOLTIPS_STATIONARY_DELAY',
      'UTAGS_BLOCKED_TAGS', 'SELECTORS_HOME', 'SECTIONS_TOGGLE_BOOKMARKED',
      'FLOATING_TOOLTIPS_OPTIONS']) {
      insertBefore(key, 'pixiv-utils-settings-divider');
    }
    insertBefore('TEXT_EDIT_BOOKMARK', 'pixiv-utils-global-note', tr('text.fallback'));
    insertBefore('SELECTORS_HOME', 'pixiv-utils-section-heading', tr('selector.heading'));
    insertBefore('SELECTORS_HOME', 'pixiv-utils-global-note', tr('field.selectorInfo'));
    insertBefore('TEXT_TOGGLE_BOOKMARKED_SHOW_ALL', 'pixiv-utils-section-heading', tr('bookmark.stateHeading'));
    insertBefore('TEXT_TOGGLE_BOOKMARKED_SHOW_ALL', 'pixiv-utils-global-note', tr('bookmark.stateInfo'));
    const mainColor = dialog.querySelector('input[id="PIXIV_HIGHLIGHTED_COLOR"]');
    if (mainColor) {
      if (!mainColor.dataset.pixivUtilsColorListener) {
        mainColor.addEventListener('input', () => {
          updateColorInputBorder(mainColor, ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR);
          // Empty group colors inherit the actively edited main highlight color.
          for (const groupColor of dialog.querySelectorAll('input[id$="_color"]')) {
            groupColor.placeholder = getSettingsHighlightColor();
            if (!groupColor.value.trim()) updateColorInputBorder(groupColor, getSettingsHighlightColor());
          }
        });
        mainColor.dataset.pixivUtilsColorListener = 'true';
      }
      updateColorInputBorder(mainColor, ENV_DEFAULTS.PIXIV_HIGHLIGHTED_COLOR);
    }
  };

  // List ordering is a UI-only enhancement. The panel reads records from the
  // actual .gc-list-items DOM order; moving existing nodes preserves all live
  // input values, nested editors and their original storage serialization.
  const initListOrderControls = (panel, root = null) => {
    const dialog = panel.dialog;
    if (!dialog) return;

    let state = panel._pixivListOrderState;
    if (state && state.dialog !== dialog) {
      state.cleanup?.();
      state = null;
      panel._pixivListOrderState = null;
    }
    if (!state) {
      state = { dialog, observers: new Map(), dragging: null, touchDrag: null, dropTarget: null, highlight: null, arrowMovedItem: null };
      panel._pixivListOrderState = state;
      const clearDropTarget = () => {
        state.dropTarget?.classList.remove('pixiv-utils-drop-before', 'pixiv-utils-drop-after');
        state.dropTarget = null;
      };
      // Highlight a just-moved item until the next pointerdown so its new
      // position is obvious after the scroll jump. Dismiss on pointerdown,
      // not click: clicking away commits the index change on blur, earlier.
      const clearHighlight = () => {
        if (!state.highlight) return;
        state.highlight.classList.remove('pixiv-utils-moved-highlight');
        state.highlight = null;
        document.removeEventListener('pointerdown', clearHighlight, true);
      };
      const highlightMovedItem = item => {
        clearHighlight();
        state.highlight = item;
        item.classList.add('pixiv-utils-moved-highlight');
        document.addEventListener('pointerdown', clearHighlight, { capture: true, once: true });
      };
      const draggedListItem = event => event.target.closest?.('.gc-li');
      // Follow a moved item whenever any part of it lies outside the scrollport;
      // a one-step move can leave only a sliver hidden. Keep the current tab's
      // remembered offset in sync even when no scroll event is dispatched.
      const keepMovedItemVisible = item => {
        const body = dialog.querySelector(':scope > form > .gc-b');
        if (!body || !item.isConnected) return;
        const itemBox = item.getBoundingClientRect();
        const bodyBox = body.getBoundingClientRect();
        if (!itemBox.height || !bodyBox.height) return;
        let delta = 0;
        if (itemBox.top < bodyBox.top) delta = itemBox.top - bodyBox.top - 8;
        else if (itemBox.bottom > bodyBox.bottom) delta = itemBox.bottom - bodyBox.bottom + 8;
        if (!delta) return;
        body.scrollTop += delta;
        settingsTabScrollPositions.set(panel.activeTabIndex, body.scrollTop);
      };
      const moveItem = (item, index) => {
        const items = item.parentElement;
        if (!items?.classList.contains('gc-list-items')) return;
        const list = items.closest('.gc-list');
        const siblings = [...items.children].filter(node => node !== item);
        const from = [...items.children].indexOf(item);
        const destination = Math.min(Math.max(index, 0), siblings.length);
        if (from === destination) return;
        items.insertBefore(item, siblings[destination] ?? null);
        refreshList(items);
        // Highlight jumps of two or more slots even when both positions are
        // fully visible: the instantaneous reorder is hard to follow otherwise.
        // A single step (spinner, arrow keys, list ↑/↓, adjacent drag) needs no
        // highlight, even when the scrollport nudges to uncover the item.
        if (Math.abs(destination - from) > 1) highlightMovedItem(item);
        keepMovedItemVisible(item);
        // A nested list must sync through its onChange hook so the parent
        // group's tags array follows DOM order; dispatching on the row would
        // only make the panel reread the unchanged parent record.
        list?._syncCollapsibleList?.();
      };
      const onDragStart = event => {
        if (!event.target.closest?.('.pixiv-utils-drag-handle')) return;
        const item = draggedListItem(event);
        if (!item?.parentElement?.classList.contains('gc-list-items')) return;
        state.dragging = item;
        if (event.dataTransfer) {
          // Firefox requires setData for native HTML5 drag-and-drop to start.
          event.dataTransfer.setData('text/plain', 'pixiv-utils-list-item');
          event.dataTransfer.effectAllowed = 'move';
        }
        item.classList.add('pixiv-utils-dragging');
      };
      const onDragOver = event => {
        const item = draggedListItem(event);
        if (!state.dragging || !item || item === state.dragging ||
          item.parentElement !== state.dragging.parentElement) {
          clearDropTarget();
          return;
        }
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const after = event.clientY >= item.getBoundingClientRect().top + item.getBoundingClientRect().height / 2;
        clearDropTarget();
        state.dropTarget = item;
        item.classList.add(after ? 'pixiv-utils-drop-after' : 'pixiv-utils-drop-before');
      };
      const dropItem = (dragged, item) => {
        if (!dragged || !item || item === dragged || item.parentElement !== dragged.parentElement) return false;
        const siblings = [...dragged.parentElement.children].filter(node => node !== dragged);
        const after = item.classList.contains('pixiv-utils-drop-after');
        moveItem(dragged, siblings.indexOf(item) + (after ? 1 : 0));
        clearDropTarget();
        return true;
      };
      const onDrop = event => {
        if (dropItem(state.dragging, draggedListItem(event))) event.preventDefault();
      };
      // Native HTML drag-and-drop has limited touch support. Reuse the same
      // destination logic for touch-pointer dragging, keeping index input as a
      // keyboard-accessible fallback on all devices.
      const onPointerDown = event => {
        const handle = event.target.closest?.('.pixiv-utils-drag-handle');
        if (event.pointerType !== 'touch' || !handle) return;
        const item = draggedListItem(event);
        if (!item?.parentElement?.classList.contains('gc-list-items')) return;
        event.preventDefault();
        state.touchDrag = { item, pointerId: event.pointerId };
        item.classList.add('pixiv-utils-dragging');
        try { handle.setPointerCapture?.(event.pointerId); } catch {}
      };
      const onPointerMove = event => {
        const drag = state.touchDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        const item = document.elementFromPoint(event.clientX, event.clientY)?.closest('.gc-li');
        clearDropTarget();
        if (!item || item === drag.item || item.parentElement !== drag.item.parentElement) return;
        const box = item.getBoundingClientRect();
        const after = event.clientY >= box.top + box.height / 2;
        state.dropTarget = item;
        item.classList.add(after ? 'pixiv-utils-drop-after' : 'pixiv-utils-drop-before');
      };
      const onPointerUp = event => {
        const drag = state.touchDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (event.type === 'pointerup') dropItem(drag.item, state.dropTarget);
        drag.item.classList.remove('pixiv-utils-dragging');
        state.touchDrag = null;
        clearDropTarget();
      };
      const onDragEnd = () => {
        state.dragging?.classList.remove('pixiv-utils-dragging');
        state.dragging = null;
        clearDropTarget();
      };
      // The legacy list ↑/↓ buttons reorder with insertBefore, bypassing
      // moveItem. Capture the click so the observer can reveal the item after.
      const onListArrowClick = event => {
        const button = event.target.closest?.('.gc-li-h > .pixiv-utils-list-move');
        if (!button) return;
        const item = button.closest('.gc-li');
        if (item?.parentElement?.classList.contains('gc-list-items')) {
          state.arrowMovedItem = item;
          queueMicrotask(() => {
            if (item.isConnected) state.keepVisible?.(item);
          });
        }
      };
      const onListPositionChange = event => {
        const position = event.target.closest?.('.pixiv-utils-list-position');
        const item = position?.closest('.gc-li');
        const items = item?.parentElement;
        if (!position || !items?.classList.contains('gc-list-items')) return;
        const count = items.children.length;
        const raw = position.value.trim();
        // Signed integers are shorthands for the ends of the list: zero and
        // negatives mean the first slot, oversized values the last one.
        if (!/^-?\d+$/.test(raw)) { refreshList(items); return; }
        const parsed = Number(raw);
        if (Number.isNaN(parsed)) { refreshList(items); return; }
        const index = Math.min(Math.max(parsed, 1), count);
        state.moveItem(item, index - 1);
        refreshList(items);
      };
      const onDragHandleKeyDown = event => {
        const handle = event.target.closest?.('.pixiv-utils-drag-handle');
        const item = handle?.closest('.gc-li');
        const items = item?.parentElement;
        if (!handle || !items?.classList.contains('gc-list-items')) return;
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const children = [...items.children].filter(node => node.classList.contains('gc-li'));
        const current = children.indexOf(item);
        let destination = current;
        if (event.key === 'ArrowUp') destination = Math.max(current - 1, 0);
        else if (event.key === 'ArrowDown') destination = Math.min(current + 1, children.length - 1);
        else if (event.key === 'Home') destination = 0;
        else if (event.key === 'End') destination = children.length - 1;
        if (destination === current) return;
        state.moveItem(item, destination);
        refreshList(items);
      };
      dialog.addEventListener('dragstart', onDragStart);
      dialog.addEventListener('dragover', onDragOver);
      dialog.addEventListener('drop', onDrop);
      dialog.addEventListener('dragend', onDragEnd);
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointermove', onPointerMove);
      dialog.addEventListener('pointerup', onPointerUp);
      dialog.addEventListener('pointercancel', onPointerUp);
      dialog.addEventListener('click', onListArrowClick, true);
      dialog.addEventListener('change', onListPositionChange);
      dialog.addEventListener('keydown', onDragHandleKeyDown);
      state.cleanup = () => {
        clearHighlight();
        onDragEnd();
        state.touchDrag?.item.classList.remove('pixiv-utils-dragging');
        state.touchDrag = null;
        for (const observer of state.observers.values()) observer.disconnect();
        state.observers.clear();
        dialog.removeEventListener('dragstart', onDragStart);
        dialog.removeEventListener('dragover', onDragOver);
        dialog.removeEventListener('drop', onDrop);
        dialog.removeEventListener('dragend', onDragEnd);
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointermove', onPointerMove);
        dialog.removeEventListener('pointerup', onPointerUp);
        dialog.removeEventListener('pointercancel', onPointerUp);
        dialog.removeEventListener('click', onListArrowClick, true);
        dialog.removeEventListener('change', onListPositionChange);
        dialog.removeEventListener('keydown', onDragHandleKeyDown);
      };
      state.moveItem = moveItem;
      state.keepVisible = keepMovedItemVisible;
    }

    const refreshList = items => {
      const entries = [...items.children].filter(item => item.classList.contains('gc-li'));
      for (const [index, item] of entries.entries()) {
        item._refresh?.();
        const control = item._listPosition ||
          item.querySelector(':scope > .gc-li-h > .pixiv-utils-list-position');
        if (control) {
          item._listPosition = control;
          control.value = String(index + 1);
          control.max = String(entries.length);
          control.title = tr('list.position', { max: entries.length });
          control.setAttribute('aria-label', control.title);
        }
      }
      syncSettingsSectionCounts(panel);
    };
    const setupList = list => {
      const items = list.querySelector(':scope > .gc-list-items');
      if (!items) return;
      for (const item of items.children) {
        if (!item.classList.contains('gc-li') || item._listPosition) continue;
        const head = item.querySelector(':scope > .gc-li-h');
        if (!head) continue;
        const [handle, position] = createListOrderControls(item);
        const title = head.querySelector('.gc-li-t');
        head.insertBefore(handle, title ?? head.firstChild);
        handle.after(position);
      }
      refreshList(items);
      if (!state.observers.has(items)) {
        // Observe only direct item add/remove/reorder mutations, not title
        // changes within items; avoids repeat work on every keystroke.
        const observer = new MutationObserver(records => {
          initListOrderControls(panel); // install for newly added nested lists
          refreshList(items);
          const arrowItem = state.arrowMovedItem;
          state.arrowMovedItem = null;
          if (arrowItem && records.some(record =>
            record.target === items && [...record.addedNodes].includes(arrowItem))) {
            state.keepVisible(arrowItem);
          }
        });
        observer.observe(items, { childList: true });
        state.observers.set(items, observer);
      }
    };
    for (const [items, observer] of state.observers) {
      if (!items.isConnected) { observer.disconnect(); state.observers.delete(items); }
    }
    if (!root) {
      for (const list of dialog.querySelectorAll('.gc-list')) setupList(list);
    } else if (root.matches?.('.gc-list')) {
      setupList(root);
    } else {
      for (const list of root.querySelectorAll('.gc-list')) setupList(list);
    }
  };

  const disposeListOrderControls = panel => {
    panel?._pixivListOrderState?.cleanup?.();
    if (panel) panel._pixivListOrderState = null;
  };

  const invalidatePrebuiltForChangedSelectors = changedKeys => {
    if (!changedKeys || changedKeys.size === 0) return false;
    const cached = GM_getValue(_PREBUILT_KEY, null);
    if (!cached || typeof cached !== 'object' || Array.isArray(cached) ||
      cached.version !== GM_info.script.version ||
      !cached.selectors || typeof cached.selectors !== 'object' || Array.isArray(cached.selectors)) {
      return false;
    }
    const selectors = cached.selectors;
    let changed = false;
    const deleteCached = key => {
      if (!Object.prototype.hasOwnProperty.call(selectors, key)) return;
      delete selectors[key];
      changed = true;
    };
    for (const key of changedKeys) {
      if (!key.startsWith('SELECTORS_') && key !== 'SECTIONS_TOGGLE_BOOKMARKED') continue;
      deleteCached(key);
      if (key === 'SECTIONS_TOGGLE_BOOKMARKED') {
        deleteCached(SECTION_GATE_CACHE_KEY);
      } else if (key === 'SELECTORS_IMAGE' || key === 'SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE') {
        const gate = selectors[IMAGE_GATE_CACHE_KEY];
        if (gate && typeof gate === 'object' && !Array.isArray(gate)) {
          const group = key === 'SELECTORS_IMAGE' ? 'image' : 'artist';
          if (Object.prototype.hasOwnProperty.call(gate, group)) {
            delete gate[group];
            changed = true;
          }
        }
      }
    }
    if (changed) GM_setValue(_PREBUILT_KEY, cached);
    return changed;
  };

  const settingsChangedKeys = new Set();
  const settingsStorage = {
    get: (key, fallback) => normalizeStoredValue(key, GM_getValue(key, fallback)),
    set: (key, value) => {
      settingsChangedKeys.add(key);
      GM_setValue(key, normalizeStoredValue(key, value));
    }
  };
  const settingsClassAliases = {
    dialog: 'gc-p',
    header: 'gc-hd',
    body: 'gc-b',
    actions: 'gc-f',
    tabs: 'gc-tb',
    close: 'gc-ib',
    field: 'gc-g',
    row: 'gc-r',
    control: 'gc-c',
    checkbox: 'gc-ck',
    primary: 'gc-bp'
  };

  const settingsStyle = /*css*/`
  /** SETTINGS STYLE **/

  .gc-p, .pixiv-utils-alert {
    color-scheme: light dark;
    --pixiv-utils-ui-surface: Canvas;
    --pixiv-utils-ui-raised: color-mix(in srgb, CanvasText 6%, Canvas);
    --pixiv-utils-ui-text: CanvasText;
    --pixiv-utils-ui-muted: color-mix(in srgb, CanvasText 68%, Canvas);
    --pixiv-utils-ui-border: color-mix(in srgb, CanvasText 20%, transparent);
    --pixiv-utils-ui-subtle: color-mix(in srgb, CanvasText 7%, transparent);
    --pixiv-utils-ui-accent: #0096fa;
    --pixiv-utils-ui-radius: 8px;
    --pixiv-utils-ui-control-height: 36px;
    --pixiv-utils-ui-control-radius: 6px;
    --pixiv-utils-ui-shadow: 0 12px 36px rgba(0, 0, 0, 0.24);
  }
  .pixiv-utils-alert {
    box-sizing: border-box;
    width: min(440px, calc(100vw - 32px));
    max-width: calc(100vw - 32px);
    max-height: calc(100dvh - 32px);
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-radius);
    background: var(--pixiv-utils-ui-surface);
    color: var(--pixiv-utils-ui-text);
    box-shadow: var(--pixiv-utils-ui-shadow);
    font-family: inherit;
    font-size: 14px;
    line-height: 1.45;
  }
  /* Entry-only fades: the edit-bookmark panel and the settings dialog fade in
     on open; closing tears them down immediately (no exit transition). */
  dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel,
  dialog.gc-p {
    transition: opacity ${ANIMATION_TRANSITION_MS}ms ease;
  }
  dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel::backdrop,
  dialog.gc-p::backdrop {
    transition: opacity ${ANIMATION_TRANSITION_MS}ms ease;
  }
  /* Entry fades start from transparent the first time a dialog opens. */
  @starting-style {
    dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel[open],
    dialog.gc-p[open] {
      opacity: 0;
    }
    dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel[open]::backdrop,
    dialog.gc-p[open]::backdrop {
      opacity: 0;
    }
  }
  html.pixiv-utils-settings-reinit dialog.gc-p,
  html.pixiv-utils-settings-reinit dialog.gc-p::backdrop {
    transition: none !important;
  }
  @starting-style {
    html.pixiv-utils-settings-reinit dialog.gc-p[open] {
      opacity: 1;
    }
    html.pixiv-utils-settings-reinit dialog.gc-p[open]::backdrop {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel,
    dialog.gc-p,
    dialog.pixiv-utils-alert.pixiv-utils-edit-bookmark-panel::backdrop,
    dialog.gc-p::backdrop {
      transition: none;
    }
  }
  /* Toasts */
  .pixiv-utils-toast-stack {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 10000;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
    user-select: none;
  }
  .pixiv-utils-toast {
    padding: 10px 14px;
    border-radius: var(--pixiv-utils-ui-radius, 8px);
    /* Default look was previously the "primary" variant. */
    background: var(--pixiv-utils-ui-accent, #0096fa);
    color: #fff;
    border: none;
    box-shadow: var(--pixiv-utils-ui-shadow, 0 12px 36px rgba(0, 0, 0, 0.24));
    font: inherit;
    font-size: 14px;
    pointer-events: none;
    user-select: none;
    transition: opacity ${ANIMATION_TRANSITION_MS}ms ease, translate ${ANIMATION_TRANSITION_MS}ms ease;
  }
  /* Enter state: stripped right after insertion so the toast fades in. */
  .pixiv-utils-toast-enter {
    opacity: 0;
    translate: 0 8px;
  }
  .pixiv-utils-toast.is-exiting {
    opacity: 0;
    translate: 0 6px;
  }
  /* Variants change only colors; shape and motion stay with the base rule. */
  .pixiv-utils-toast-success {
    background: #30d288;
    color: #1a1a1a;
  }
  .pixiv-utils-toast-warning {
    background: #ffaf0f;
    color: #1a1a1a;
  }
  .pixiv-utils-toast-error {
    background: #ff2b00;
    color: #fff;
  }
  @media (prefers-reduced-motion: reduce) {
    .pixiv-utils-toast { transition: none; }
  }
  /* Edit bookmark panel */
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-tags {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
    max-height: 50vh;
    overflow-y: auto;
    margin: 0;
    padding: 8px 0;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-alert-message {
    padding: 0 0 16px;
  }
  .pixiv-utils-edit-bookmark-tag {
    min-height: 40px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 0 16px;
    border-radius: 6px;
    cursor: pointer;
    color: var(--pixiv-utils-ui-text, CanvasText);
    user-select: none;
    transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .pixiv-utils-edit-bookmark-tag:hover {
    background: var(--pixiv-utils-ui-subtle, rgba(0, 0, 0, 0.06));
    border-radius: 0;
  }
  .pixiv-utils-edit-bookmark-tag:has(input:disabled) {
    color: var(--pixiv-utils-ui-muted, #666);
  }
  .pixiv-utils-edit-bookmark-tag-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.4em;
    margin-left: 0;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--pixiv-utils-ui-raised, rgba(0, 0, 0, 0.08));
    color: var(--pixiv-utils-ui-muted, #666);
    font-size: 11px;
    line-height: 1.2;
  }
  .pixiv-utils-edit-bookmark-tag:has(input:disabled) .pixiv-utils-edit-bookmark-tag-count {
    opacity: 0.6;
  }
  .pixiv-utils-alert .pixiv-utils-edit-bookmark-tag input[type='checkbox'] {
    margin-left: auto;
  }
  .pixiv-utils-edit-bookmark-header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 16px 0;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-create-link {
    font-size: 12px;
    color: var(--pixiv-utils-ui-accent, #0096fa);
    text-decoration: none;
    cursor: pointer;
    user-select: none;
    transition: none;
  }
  .pixiv-utils-edit-bookmark-create-link:disabled,
  .pixiv-utils-edit-bookmark-create-link[disabled] {
    color: var(--pixiv-utils-ui-muted, #666);
    pointer-events: none;
    opacity: 0.7;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-alert-actions button:first-child {
    margin-right: auto;
  }
  .pixiv-utils-edit-bookmark-panel button,
  .pixiv-utils-edit-bookmark-panel a {
    transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .pixiv-utils-edit-bookmark-panel button,
  .gc-p button {
    user-select: none;
  }
  .pixiv-utils-edit-bookmark-create textarea {
    flex: 1;
    box-sizing: border-box;
    min-height: 36px;
    appearance: none;
    -webkit-appearance: none;
    resize: none;
    border: 1px solid var(--pixiv-utils-ui-border, rgba(0,0,0,0.2));
    border-radius: 6px;
    background-color: var(--pixiv-utils-ui-surface, Canvas);
    color: var(--pixiv-utils-ui-text, CanvasText);
    padding: 4px 8px;
    font: inherit;
  }
  .pixiv-utils-edit-bookmark-header-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pixiv-utils-edit-bookmark-counter {
    padding: 0;
    font-size: 12px;
    color: var(--pixiv-utils-ui-muted, #666);
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-sort-toggle {
    border: 0;
    background: transparent;
    color: var(--pixiv-utils-ui-muted, #666);
    cursor: pointer;
    font: inherit;
    font-size: 12px;
    line-height: 1;
    min-height: 0;
    min-width: 24px;
    padding: 0 4px;
    margin: 0;
    transform: translateY(-1px);
  }
  .pixiv-utils-edit-bookmark-privacy {
    display: block;
    padding: 0 16px;
    user-select: none;
  }
  .pixiv-utils-edit-bookmark-segment-group {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 1fr 1fr;
    width: 100%;
    min-height: 40px;
    overflow: hidden;
    border: 1px solid var(--pixiv-utils-ui-border, rgba(0, 0, 0, 0.2));
    border-radius: 6px;
    background: var(--pixiv-utils-ui-surface, Canvas);
  }
  .pixiv-utils-edit-bookmark-segment {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px 8px;
    font-size: 13px;
    color: var(--pixiv-utils-ui-text, CanvasText);
    cursor: pointer;
    user-select: none;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .pixiv-utils-edit-bookmark-segment + .pixiv-utils-edit-bookmark-segment {
    border-left: 1px solid var(--pixiv-utils-ui-border, rgba(0, 0, 0, 0.2));
  }
  .pixiv-utils-edit-bookmark-segment input {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    opacity: 0;
    clip-path: inset(50%);
    overflow: hidden;
    white-space: nowrap;
    pointer-events: none;
  }
  .pixiv-utils-edit-bookmark-segment:has(input:not(:disabled)):hover {
    background: var(--pixiv-utils-ui-subtle, rgba(0, 0, 0, 0.06));
  }
  .pixiv-utils-edit-bookmark-segment:has(input:checked) {
    background: var(--pixiv-utils-ui-accent, #0096fa);
    color: #fff;
  }
  .pixiv-utils-edit-bookmark-segment:has(input:checked):hover {
    background: var(--pixiv-utils-ui-accent, #0096fa);
  }
  .pixiv-utils-edit-bookmark-segment:has(input:disabled) {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .pixiv-utils-edit-bookmark-segment:has(input:focus-visible) {
    outline: 2px solid var(--pixiv-utils-ui-accent);
    outline-offset: -2px;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button {
    position: relative;
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding: 6px 13px;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background: var(--pixiv-utils-ui-surface);
    color: var(--pixiv-utils-ui-muted);
    font: inherit;
    font-size: 11px;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button:hover:not(:disabled) {
    border-color: var(--pixiv-utils-ui-accent);
    background: var(--pixiv-utils-ui-raised);
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button:disabled,
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-apply:disabled {
    cursor: not-allowed;
    opacity: 0.65;
  }
  .pixiv-utils-edit-bookmark-create {
    display: none;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
  }
  .pixiv-utils-edit-bookmark-status {
    padding: 0 16px;
    color: var(--pixiv-utils-ui-muted, #666);
  }
  .pixiv-utils-edit-bookmark-status.is-loading,
  .pixiv-utils-edit-bookmark-status:has(.pixiv-utils-edit-bookmark-status-message:not(:empty)) {
    padding-top: 8px;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-apply,
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button {
    position: relative;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-apply.is-loading .pixiv-utils-edit-bookmark-apply-label,
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button.is-loading .pixiv-utils-reload-button-label {
    /* Keep the label's box so the button never resizes while loading. */
    visibility: hidden;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-spinner {
    display: none;
    position: absolute;
    inset: 0;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-apply.is-loading .pixiv-utils-edit-bookmark-spinner,
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-reload-button.is-loading .pixiv-utils-edit-bookmark-spinner {
    display: flex;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-spinner::before {
    content: '';
    width: 1em;
    height: 1em;
    border: 0.15em solid currentColor;
    border-top-color: transparent;
    border-radius: 50%;
    animation: pixiv-utils-edit-bookmark-spin 0.75s linear infinite;
  }
  @keyframes pixiv-utils-edit-bookmark-spin {
    to { transform: rotate(360deg); }
  }
  /* Status area: the spinner sits in flow (not overlaid) while the initial
     tag list is fetched. */
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-status .pixiv-utils-edit-bookmark-spinner {
    position: static;
    padding: 4px 0;
  }
  .pixiv-utils-edit-bookmark-panel .pixiv-utils-edit-bookmark-status.is-loading .pixiv-utils-edit-bookmark-spinner {
    display: flex;
  }
  /* Alert layout */
  .pixiv-utils-alert::backdrop { background: rgba(0, 0, 0, 0.48); }
  .pixiv-utils-alert-content { display: flex; flex-direction: column; max-height: inherit; }
  .pixiv-utils-alert-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 16px 8px;
  }
  .pixiv-utils-alert-header h2 {
    min-width: 0;
    margin: 0;
    color: var(--pixiv-utils-ui-text);
    font: inherit;
    font-size: 16px;
    font-weight: 650;
    overflow-wrap: anywhere;
  }
  .pixiv-utils-alert-message {
    margin: 0;
    padding: 8px 16px 16px;
    overflow: auto;
    overscroll-behavior: contain;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  .pixiv-utils-alert-actions { display: flex; justify-content: flex-end; padding: 0 16px 14px; }
  .pixiv-utils-alert button {
    box-sizing: border-box;
    min-height: 40px;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: 6px;
    background: var(--pixiv-utils-ui-raised);
    color: var(--pixiv-utils-ui-text);
    font: inherit;
    cursor: pointer;
  }
  .pixiv-utils-alert button:hover:not(:disabled) { border-color: var(--pixiv-utils-ui-accent); }
  .pixiv-utils-alert button:focus-visible { outline: 2px solid var(--pixiv-utils-ui-accent); outline-offset: 2px; }
  .pixiv-utils-alert :is(input, select, textarea):focus-visible {
    outline: 2px solid var(--pixiv-utils-ui-accent);
    outline-offset: 2px;
  }
  .pixiv-utils-alert button.pixiv-utils-alert-close {
    display: grid;
    flex: 0 0 36px;
    place-items: center;
    min-width: 36px;
    width: 36px;
    height: 36px;
    max-height: 36px;
    min-height: 36px;
    padding: 0;
    border-color: transparent !important;
    border-radius: 6px !important;
    background: transparent !important;
    color: var(--pixiv-utils-ui-muted) !important;
    font-size: 20px !important;
    line-height: 1;
    opacity: 0.6;
    transition: opacity 0.12s, background 0.12s, border-color 0.12s, color 0.12s;
  }
  .pixiv-utils-alert button.pixiv-utils-alert-close:hover {
    border-color: var(--pixiv-utils-ui-border) !important;
    background: var(--pixiv-utils-ui-subtle) !important;
    color: var(--pixiv-utils-ui-text) !important;
    opacity: 1;
  }
  .pixiv-utils-alert-ok {
    min-width: 76px;
    padding: 7px 16px;
    border-color: transparent !important;
    background: var(--pixiv-utils-ui-accent) !important;
    color: HighlightText !important;
  }
  .pixiv-utils-alert-ok:hover:not(:disabled) { filter: brightness(1.08); }
  .pixiv-utils-alert-cancel { min-width: 76px; margin-right: 8px; padding: 7px 16px; }
  /* Responsive alert layout */
  @media (max-width: 480px) {
    .pixiv-utils-alert { width: calc(100vw - 24px); max-width: calc(100vw - 24px); max-height: calc(100dvh - 32px); }
    .pixiv-utils-alert-header { padding: 12px 12px 6px; }
    .pixiv-utils-alert-message { max-height: calc(100dvh - 180px); padding: 8px 12px 14px; }
    .pixiv-utils-alert-actions { padding: 0 12px 12px; }
    .pixiv-utils-alert button { min-height: 44px; }
    .pixiv-utils-alert button.pixiv-utils-alert-close { min-height: 36px; }
    .pixiv-utils-edit-bookmark-segment-group { min-height: 44px; }
    .pixiv-utils-edit-bookmark-tag { min-height: 44px; }
    .pixiv-utils-edit-bookmark-create textarea { min-height: 44px; }
  }
  /* Settings shell. The legacy .gc- classes are retained for compatibility
     scoped to .gc-p so they override the library without leaking elsewhere. */
  /* The legacy .gc-c uses width:100%; account for padding and borders. */
  .gc-p, .gc-p * {
    box-sizing: border-box;
  }
  .gc-p .gc-c, .gc-p input[type="text"], .gc-p textarea,
  .gc-p select, .gc-p .pixiv-utils-backup textarea {
    max-width: 100%;
  }
  .gc-p.gc-p {
    --gc-a: var(--pixiv-utils-ui-accent);
    accent-color: var(--pixiv-utils-ui-accent);
    color: var(--pixiv-utils-ui-text);
    background: var(--pixiv-utils-ui-surface);
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-radius);
    box-shadow: var(--pixiv-utils-ui-shadow);
    font-family: inherit;
    font-size: 14px;
    line-height: 1.45;
  }
  .gc-p > form,
  .gc-p .gc-hd, .gc-p .gc-b, .gc-p .gc-f {
    color: var(--pixiv-utils-ui-text);
    background: var(--pixiv-utils-ui-surface);
  }
  .gc-p.gc-p > form {
    border: 0;
    border-radius: inherit;
    box-shadow: none;
  }
  .gc-p .gc-hd, .gc-p .gc-f {
    border-color: var(--pixiv-utils-ui-border);
  }
  .gc-p .gc-hd {
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--pixiv-utils-ui-border);
  }
  .gc-p .gc-hd > button.gc-ib {
    flex: 0 0 36px;
    width: 36px;
    height: 36px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--pixiv-utils-ui-muted);
    font-size: 20px;
  }
  .gc-p .gc-hd > button.gc-ib:hover {
    border-color: var(--pixiv-utils-ui-border);
    background: var(--pixiv-utils-ui-subtle);
    color: var(--pixiv-utils-ui-text);
  }
  .gc-p .gc-f {
    align-items: center;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--pixiv-utils-ui-border);
    background: var(--pixiv-utils-ui-raised);
  }
  .gc-p .gc-f button,
  .gc-p .pixiv-utils-backup-buttons button {
    appearance: none;
    -webkit-appearance: none;
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding: 6px 13px;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background: var(--pixiv-utils-ui-surface);
    background-image: none;
    color: var(--pixiv-utils-ui-text);
    font: inherit;
    box-shadow: none;
    cursor: pointer;
    transition: background-color 120ms ease, border-color 120ms ease;
  }
  .gc-p .gc-f button:hover,
  .gc-p .pixiv-utils-backup-buttons button:hover {
    border-color: color-mix(in srgb, var(--pixiv-utils-ui-accent) 48%, var(--pixiv-utils-ui-border));
    background: var(--pixiv-utils-ui-raised);
  }
  .gc-p .gc-f button.gc-bp {
    border-color: var(--pixiv-utils-ui-accent);
    background: var(--pixiv-utils-ui-accent);
    color: #fff;
  }
  .gc-p .gc-f button.gc-bp:hover {
    border-color: color-mix(in srgb, var(--pixiv-utils-ui-accent) 84%, black);
    background: color-mix(in srgb, var(--pixiv-utils-ui-accent) 84%, black);
  }
  .gc-p .gc-f > .gc-h {
    margin-right: auto;
    color: var(--pixiv-utils-ui-muted);
  }
  .gc-p .gc-f > .gc-h button.pixiv-utils-reload-button {
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding: 6px 13px;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background: var(--pixiv-utils-ui-surface);
    color: var(--pixiv-utils-ui-text);
    font: inherit;
  }
  .gc-p .gc-f > .gc-h button.pixiv-utils-reload-button {
    color: var(--pixiv-utils-ui-muted);
    font-size: 11px;
  }
  .gc-p .gc-f > .gc-h button.pixiv-utils-reload-button:hover:not(:disabled) {
    border-color: var(--pixiv-utils-ui-accent);
    background: var(--pixiv-utils-ui-raised);
  }
  .gc-p :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea) {
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background-color: var(--pixiv-utils-ui-surface);
    color: var(--pixiv-utils-ui-text);
  }
  .gc-p :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select) {
    min-height: var(--pixiv-utils-ui-control-height, 36px);
  }
  .gc-p select,
  .gc-p .us-settings-field select {
    cursor: pointer;
  }
  .gc-p .us-settings-field input[type="checkbox"],
  .gc-p .us-settings-field input[type="radio"] {
    cursor: pointer;
  }
  .gc-p .gc-li-h > .gc-ib,
  .gc-p .gc-li-h > .gc-bd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    min-width: 28px;
    min-height: 28px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--pixiv-utils-ui-muted);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
  }
  .gc-p .gc-li-h > .gc-ib:hover,
  .gc-p .gc-li-h > .gc-bd:hover {
    background: var(--pixiv-utils-ui-subtle);
    color: var(--pixiv-utils-ui-text);
  }
  .gc-p :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="color"]), select) {
    appearance: none;
    -webkit-appearance: none;
  }
  .gc-p textarea {
    appearance: none;
    -webkit-appearance: none;
  }
  .gc-p select {
    padding-right: 26px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'%3E%3Cpath fill='%23808080' d='M4 6l4 4 4-4z'/%3E%3C/svg%3E");
    background-position: right 6px center;
    background-repeat: no-repeat;
  }
  .gc-p :is(.us-settings-field, .gc-g) select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'%3E%3Cpath fill='%23808080' d='M4 6l4 4 4-4z'/%3E%3C/svg%3E") !important;
    background-position: right 6px center !important;
    background-repeat: no-repeat !important;
  }
  .gc-p :is(input, select, textarea, button):focus-visible {
    outline: 2px solid var(--pixiv-utils-ui-accent);
    outline-offset: 2px;
  }
  /* A just-reordered item keeps the focus-box outline until the next pointerdown,
     so a scroll jump cannot hide where the item landed. */
  .gc-p .gc-li.pixiv-utils-moved-highlight {
    outline: 2px solid var(--pixiv-utils-ui-accent);
    outline-offset: 2px;
    border-radius: 4px;
  }
  /* Keep the outer dialog height constant across tabs; scroll only its content. */
  .gc-p {
    --pixiv-utils-mask-up: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 10l4-4 4 4' fill='none' stroke='black' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    --pixiv-utils-mask-down: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 6l4 4 4-4' fill='none' stroke='black' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    --pixiv-utils-mask-close: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 4l8 8M12 4l-8 8' fill='none' stroke='black' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    --pixiv-utils-mask-blocked: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='5.5' fill='none' stroke='black' stroke-width='1.8'/%3E%3Cpath d='M4.1 4.1l7.8 7.8' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E");
    --pixiv-utils-mask-drag: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cg fill='black'%3E%3Ccircle cx='6' cy='4' r='1.25'/%3E%3Ccircle cx='10' cy='4' r='1.25'/%3E%3Ccircle cx='6' cy='8' r='1.25'/%3E%3Ccircle cx='10' cy='8' r='1.25'/%3E%3Ccircle cx='6' cy='12' r='1.25'/%3E%3Ccircle cx='10' cy='12' r='1.25'/%3E%3C/g%3E%3C/svg%3E");
    height: min(740px, calc(100dvh - 40px));
    max-height: calc(100dvh - 40px);
  }
  .gc-p :is(
    .gc-li-h > .gc-ib,
    .pixiv-utils-list-indicator,
    .pixiv-utils-drag-handle
  )::before {
    content: '';
    display: block;
    flex: 0 0 auto;
    width: 14px;
    height: 14px;
    background-color: currentColor;
    -webkit-mask: var(--pixiv-utils-icon-mask) center / contain no-repeat;
    mask: var(--pixiv-utils-icon-mask) center / contain no-repeat;
  }
  .gc-p .gc-li-h > .pixiv-utils-list-move[data-list-move="up"]::before {
    --pixiv-utils-icon-mask: var(--pixiv-utils-mask-up);
  }
  .gc-p .gc-li-h > .pixiv-utils-list-move[data-list-move="down"]::before {
    --pixiv-utils-icon-mask: var(--pixiv-utils-mask-down);
  }
  .gc-p .gc-li-h > .gc-bd::before {
    --pixiv-utils-icon-mask: var(--pixiv-utils-mask-close);
  }
  .gc-p .pixiv-utils-list-indicator::before {
    --pixiv-utils-icon-mask: var(--pixiv-utils-mask-blocked);
  }
  .gc-p .pixiv-utils-drag-handle::before {
    --pixiv-utils-icon-mask: var(--pixiv-utils-mask-drag);
  }
  .gc-p.gc-p > form {
    height: 100%;
    min-height: 0;
    max-height: none;
  }
  .gc-p .gc-hd, .gc-p .gc-f {
    flex: 0 0 auto;
  }
  .gc-p .gc-b {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }
  /* Settings tabs and list cards */
  /* The tablist is placed above the scrolling settings body, visually
     separated from the header and fields like a floating toolbar. */
  .gc-p .gc-tb {
    position: relative;
    z-index: 1;
    flex: 0 0 auto;
    display: flex;
    flex-wrap: nowrap;
    gap: 4px;
    min-width: 0;
    max-width: calc(100% - 24px);
    margin: 8px 12px 0;
    padding: 5px;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
    border: 1px solid var(--pixiv-utils-ui-border) !important;
    border-radius: var(--pixiv-utils-ui-radius);
    background: var(--pixiv-utils-ui-subtle);
    background-image: none !important;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12) !important;
  }
  .gc-p .gc-tb::before, .gc-p .gc-tb::after { content: none !important; }
  /* Rounded list cards without affecting input dimensions. */
  .gc-p :is(.gc-li, .gc-list, .gc-li-b) {
    border-radius: 6px;
  }
  .gc-p .gc-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .gc-p .gc-list-items {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .gc-p .gc-li {
    border: 1px solid var(--pixiv-utils-ui-border);
    background: var(--pixiv-utils-ui-raised);
    content-visibility: auto;
    contain-intrinsic-size: auto 48px;
    padding: 2px 8px;
  }
  .gc-p .gc-li-h {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    padding: 4px 3px;
    border-bottom: 0;
    background: transparent;
    cursor: pointer;
  }
  .gc-p .gc-li:has(> .gc-li-b:not([hidden])) > .gc-li-h {
    padding-bottom: 6px;
    border-bottom: 1px solid var(--pixiv-utils-ui-border);
  }
  .gc-p .gc-li-b {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 7px 3px 5px;
    background: transparent;
  }
  .gc-p .gc-li-b[hidden] {
    display: none !important;
  }
  .gc-p .gc-li-t {
    flex: 1 1 auto;
    min-width: 0;
    color: var(--pixiv-utils-ui-text);
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
  }
  .gc-p .pixiv-utils-list-toggle {
    display: inline-flex;
    flex: 0 0 14px;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    color: var(--pixiv-utils-ui-muted);
  }
  .gc-p .pixiv-utils-list-toggle::before {
    content: '';
    display: block;
    width: 6.2px;
    height: 6.2px;
    border-right: 1.8px solid currentColor;
    border-bottom: 1.8px solid currentColor;
    transform-origin: 75% 75%;
    transform: translate(-1.55px, -1.55px) rotate(-45deg);
    transition: transform 120ms ease;
  }
  .gc-p .pixiv-utils-list-toggle.is-expanded::before {
    transform: translate(-1.55px, -1.55px) rotate(45deg);
  }
  .gc-p .pixiv-utils-list-title {
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .gc-p .pixiv-utils-list-indicator {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    color: var(--pixiv-utils-ui-accent);
    line-height: 0;
  }
  .gc-p .pixiv-utils-list-indicator[hidden] {
    display: none;
  }
  /* Keep tab geometry stable; use a filled selected state instead of the
     active bottom underline, which clashed with the legacy tab strip. */
  .gc-p .gc-tb > button {
    flex: 0 0 auto;
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding: 7px 12px;
    border: 0 !important;
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background-color: transparent !important;
    color: var(--pixiv-utils-ui-muted);
    font-weight: 400 !important;
    white-space: nowrap;
    box-shadow: none !important;
    background-image: none !important;
  }
  @media (hover: hover) {
    .gc-p .gc-tb > button:hover {
      background-color: var(--pixiv-utils-ui-subtle) !important;
      color: var(--pixiv-utils-ui-text);
    }
  }
  .gc-p .gc-tb > button:is([aria-selected="true"], [data-active="true"], .active) {
    background-color: var(--pixiv-utils-ui-accent) !important;
    color: #fff !important;
    box-shadow: inset 0 0 0 1px var(--pixiv-utils-ui-accent) !important;
  }
  .gc-p .gc-tb + .gc-b {
    border-top: 0 !important;
  }
  .gc-p .pixiv-utils-section-heading {
    margin: 10px 0 3px;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
  }
  .gc-p [data-key="ENABLE_KEYBINDS"] .us-settings-description {
    white-space: pre-line;
  }
  .gc-p .pixiv-utils-settings-divider {
    border-top: 1px solid currentColor;
    opacity: 0.2;
    margin: 0;
  }
  .gc-p .pixiv-utils-global-note {
    font-size: 13px;
    line-height: 1.5;
    opacity: 0.8;
    margin: 0 0 5px;
  }
  .gc-p .gc-g, .gc-p .gc-li-b, .gc-p .gc-list,
  .gc-p .gc-list-items {
    min-width: 0;
    max-width: 100%;
  }
  .gc-p .us-settings-pane {
    gap: 10px;
  }
  .gc-p .us-settings-section {
    gap: 6px;
  }
  .gc-p .us-settings-field,
  .gc-p .gc-g {
    margin-bottom: 0;
  }
  .gc-p .us-settings-label,
  .gc-p .gc-g > label {
    font-size: 14px;
  }
  .gc-p .us-settings-check {
    min-height: 30px;
    gap: 8px;
    font-size: 14px;
  }
  .gc-p .us-settings-description {
    font-size: 13px;
  }
  .gc-p .us-settings-pane .us-settings-section .us-settings-field {
    gap: 4px;
  }
  .gc-p .us-settings-pane .us-settings-section .us-settings-field + .us-settings-field {
    margin-top: 0;
  }
  .gc-p .gc-li-b > .gc-r {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px;
  }
  .gc-p .gc-li-b > .gc-r > .gc-g {
    flex: 1 1 160px;
  }
  .gc-p .gc-li-b > .gc-r > .gc-g:has(input[type="checkbox"]) {
    align-self: flex-end;
  }
  .gc-p .gc-li-b .gc-ck {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding-top: 0;
    font-size: 14px;
  }
  .gc-p .gc-li-b .gc-g {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .gc-p .gc-li-b .gc-g[hidden] {
    display: none;
  }
  .gc-p .gc-li-b .gc-g > label:not(.gc-ck):not(.pixiv-utils-group-toggle) {
    display: block;
    margin-bottom: 0;
  }
  .gc-p .pixiv-utils-text-editor {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
  }
  .gc-p .pixiv-utils-empty-override {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
  }
  .gc-p .pixiv-utils-empty-override input {
    width: auto;
  }

  .gc-p .pixiv-utils-date-editor {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 10px;
  }
  .gc-p .pixiv-utils-date-editor label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
  }
  .gc-p .pixiv-utils-date-editor select,
  .gc-p .pixiv-utils-date-editor input {
    padding: 6px;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .gc-p .pixiv-utils-date-editor select {
    padding-right: 26px;
  }
  .gc-p .pixiv-utils-date-preview {
    grid-column: 1 / -1;
    font-size: 13px;
    opacity: 0.85;
    padding: 8px;
  }
  /* Checkbox and radio controls */
  .pixiv-utils-alert input[type="checkbox"],
  .gc-p input[type="checkbox"],
  .gc-p input[type="radio"] {
    appearance: none;
    -webkit-appearance: none;
    box-sizing: border-box;
    flex-shrink: 0;
    width: 18px;
    height: 18px;
    margin: 0;
    border: 1px solid var(--pixiv-utils-ui-border, rgba(0, 0, 0, 0.2));
    background: var(--pixiv-utils-ui-surface, Canvas);
    display: inline-grid;
    place-content: center;
    cursor: pointer;
  }
  .pixiv-utils-alert input[type="checkbox"],
  .gc-p input[type="checkbox"] {
    border-radius: 4px;
    transition: background-color 120ms ease, border-color 120ms ease;
  }
  .pixiv-utils-alert input[type="checkbox"]::before,
  .gc-p input[type="checkbox"]::before {
    content: '';
    width: 4px;
    height: 8px;
    border: solid #fff;
    border-width: 0 2px 2px 0;
    transform: rotate(45deg) scale(0);
    transition: transform 120ms ease;
  }
  .pixiv-utils-alert input[type="checkbox"]:checked,
  .gc-p input[type="checkbox"]:checked {
    background: var(--pixiv-utils-ui-accent, #0096fa);
    border-color: var(--pixiv-utils-ui-accent, #0096fa);
  }
  .pixiv-utils-alert input[type="checkbox"]:checked::before,
  .gc-p input[type="checkbox"]:checked::before {
    transform: rotate(45deg) scale(1);
  }
  .pixiv-utils-alert input[type="checkbox"]:not(:disabled):not(:checked),
  .gc-p input[type="checkbox"]:not(:disabled):not(:checked) {
    background: color-mix(in srgb, var(--pixiv-utils-ui-surface, Canvas) 82%, white);
    border-color: color-mix(in srgb, var(--pixiv-utils-ui-border, rgba(0, 0, 0, 0.2)) 70%, white);
  }
  .gc-p input[type="radio"] {
    border-radius: 50%;
    transition: border-color 120ms ease;
  }
  .gc-p input[type="radio"]::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pixiv-utils-ui-accent, #0096fa);
    transform: scale(0);
    transition: transform 120ms ease;
  }
  .gc-p input[type="radio"]:checked {
    border-color: var(--pixiv-utils-ui-accent, #0096fa);
  }
  .gc-p input[type="radio"]:checked::before {
    transform: scale(1);
  }
  .pixiv-utils-alert input[type="checkbox"]:disabled,
  .gc-p input[type="checkbox"]:disabled,
  .gc-p input[type="radio"]:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .gc-p .us-settings-field input[type="checkbox"],
  .gc-p .us-settings-field input[type="radio"] {
    width: 18px;
    height: 18px;
  }
  /* Rule editors */
  /* Keep rule editors proportional when the flags field is hidden. */
  .gc-p .gc-li-b > .gc-r:has(> .gc-g input[id$="_value"]) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 78px 74px;
    align-items: end;
    gap: 8px;
  }
  .gc-p .gc-li-b > .gc-r:has(> .gc-g input[id$="_value"]) > .gc-g {
    min-width: 0;
  }
  .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_value"]) {
    grid-column: 1;
  }
  .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_regex"]) {
    grid-column: 2;
  }
  .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_flags"]) {
    grid-column: 3;
  }
  .gc-p .gc-li-b > .gc-r:has(> .gc-g input[id$="_value"]) .gc-c {
    min-width: 0;
    box-sizing: border-box;
  }
  .gc-p .pixiv-utils-group-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    margin-bottom: 3px;
    padding: 5px 9px;
    border: 1px solid var(--pixiv-utils-ui-border);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background: var(--pixiv-utils-ui-surface);
    color: var(--pixiv-utils-ui-text);
    font-size: 13px;
    font-weight: 600;
    opacity: 1;
    cursor: pointer;
  }
  .gc-p .pixiv-utils-group-toggle::before {
    content: '';
    flex: 0 0 auto;
    width: 6px;
    height: 6px;
    margin-left: 2px;
    border-right: 1.5px solid currentcolor;
    border-bottom: 1.5px solid currentcolor;
    transform-origin: 75% 75%;
    transform: translate(-1.5px, -1.5px) rotate(-45deg);
    transition: transform 120ms ease;
  }
  .gc-p .pixiv-utils-group-toggle[aria-expanded="true"]::before {
    transform: translate(-1.5px, -1.5px) rotate(45deg);
  }
  .gc-p .pixiv-utils-group-toggle:hover {
    border-color: var(--pixiv-utils-ui-accent);
    color: var(--pixiv-utils-ui-accent);
  }
  .gc-p .gc-list-add {
    min-height: var(--pixiv-utils-ui-control-height, 36px);
    padding: 5px 11px;
    border: 1px solid var(--pixiv-utils-ui-accent);
    border-radius: var(--pixiv-utils-ui-control-radius, 6px);
    background: transparent;
    color: var(--pixiv-utils-ui-accent);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .gc-p .gc-list-add:hover:not(:disabled) {
    background: var(--pixiv-utils-ui-accent);
    color: #fff;
  }
  .gc-p .gc-list-add:disabled {
    border-color: var(--pixiv-utils-ui-border);
    color: var(--pixiv-utils-ui-muted);
    cursor: not-allowed;
    opacity: 0.65;
  }
  /* Native modal backdrop dims Pixiv without covering the settings UI. */
  dialog.gc-p::backdrop {
    background: rgba(0, 0, 0, 0.56);
  }
  .gc-p .gc-li-h > .gc-li-t {
    min-width: 0;
  }
  /* Sortable list controls */
  .gc-p .us-settings-field input.pixiv-utils-list-position {
    flex: 0 0 60px;
    width: 60px !important;
    min-width: 60px;
    max-width: 60px;
    padding: 3px 2px;
    margin-right: 6px;
    font: inherit;
    font-size: 13px;
    text-align: center;
    cursor: text;
  }
  .gc-p .pixiv-utils-drag-handle {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    min-height: 28px;
    padding: 2px 4px;
    border: 0;
    background: transparent;
    color: var(--pixiv-utils-ui-muted);
    line-height: 0;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .gc-p .pixiv-utils-drag-handle:hover {
    color: var(--pixiv-utils-ui-text);
  }
  .gc-p .pixiv-utils-drag-handle:active {
    cursor: grabbing;
  }
  .gc-p .pixiv-utils-dragging {
    opacity: 0.55;
  }
  .gc-p .pixiv-utils-drop-before {
    box-shadow: inset 0 3px 0 var(--gc-a, #888);
  }
  .gc-p .pixiv-utils-drop-after {
    box-shadow: inset 0 -3px 0 var(--gc-a, #888);
  }
  .gc-p .pixiv-utils-nested-collapsed > .gc-list {
    display: none;
  }
  /* Backup and locale-specific controls */
  .gc-p .pixiv-utils-backup {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .gc-p .pixiv-utils-backup p {
    margin: 0;
  }
  .gc-p .pixiv-utils-backup textarea {
    width: 100%; min-height: 260px; box-sizing: border-box;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace !important;
    font-size: 13px !important;
    line-height: 1.5 !important;
    resize: vertical;
  }
  .gc-p .us-settings-field textarea:is(
    [id="FLOATING_TOOLTIPS_OPTIONS"],
    [id^="SELECTORS_"]
  ),
  .gc-p textarea[id="FLOATING_TOOLTIPS_OPTIONS"] {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace !important;
    font-size: 13px !important;
    line-height: 1.5 !important;
    resize: vertical;
  }
  .gc-p .us-settings-field input:is(
    [id="PIXIV_HIGHLIGHTED_COLOR"],
    [id$="_color"]
  ) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace !important;
  }
  .gc-p[data-pixiv_utils_locale="en"] .pixiv-utils-settings-count {
    font-size: 13px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  }
  .gc-p[data-pixiv_utils_locale="en"] input[type="number"] {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  }
  .gc-p .pixiv-utils-backup-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  /* Responsive settings layout */
  @media (max-width: 600px) {
    .gc-p {
      position: fixed; inset: 0; margin: 0;
      width: 100vw !important; max-width: none !important;
      height: 100dvh; max-height: 100dvh;
      border-radius: 0;
    }
    .gc-p > form {
      width: 100%;
    }
    .gc-p .gc-hd {
      padding: 10px 12px;
      padding-top: max(10px, env(safe-area-inset-top));
    }
    .gc-p .gc-hd > button.gc-ib {
      flex: 0 0 44px;
      width: 44px;
      height: 44px;
    }
    .gc-p .gc-b {
      padding: 10px 12px;
    }
    .gc-p .gc-tb {
      max-width: calc(100% - 20px);
      margin: 6px 10px 0;
      padding: 4px;
    }
    .gc-p .gc-tb > button {
      min-height: 44px;
      padding: 7px 10px;
    }
    .gc-p .gc-f {
      flex-wrap: wrap; gap: 6px; padding: 8px 12px;
      padding-bottom: max(8px, env(safe-area-inset-bottom));
    }
    .gc-p .gc-f button {
      min-height: 44px;
    }
    .gc-p .gc-f > .gc-h button.pixiv-utils-reload-button {
      min-height: 44px;
    }
    .gc-p .pixiv-utils-group-toggle,
    .gc-p .gc-list-add {
      min-height: 44px;
    }
    .gc-p .gc-f > .gc-h {
      margin-right: auto;
    }
    .gc-p .pixiv-utils-date-editor {
      grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr));
    }
    .gc-p .gc-li {
      padding: 2px 6px;
    }
    .gc-p .gc-li-b > .gc-r:has(> .gc-g input[id$="_value"]) {
      grid-template-columns: minmax(0, 1fr) 65px 51px;
      gap: 5px;
    }
    .gc-p .gc-r > .gc-g {
      min-width: 0;
    }
    .gc-p .gc-c, .gc-p .pixiv-utils-date-editor :is(input, select),
    .gc-p .pixiv-utils-backup textarea {
      font-size: 16px;
    }
    .gc-p :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select) {
      min-height: 44px;
    }
    .gc-p .pixiv-utils-backup-buttons {
      align-items: stretch;
    }
    .gc-p .pixiv-utils-backup-buttons button {
      min-height: 44px;
    }
    /* Stack regex fields on narrow screens to preserve usable input widths. */
    .gc-p .gc-li-b > .gc-r:has(> .gc-g input[id$="_value"]) {
      grid-template-columns: minmax(0, 1fr) 62px;
    }
    .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_value"]) {
      grid-column: 1 / -1;
    }
    .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_regex"]) {
      grid-column: 1;
    }
    .gc-p .gc-li-b > .gc-r > .gc-g:has(input[id$="_flags"]) {
      grid-column: 2;
    }
    .gc-p .gc-li-b > .gc-r .gc-g:has(input[id$="_regex"]) .gc-ck {
      padding-top: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .gc-p input[type="checkbox"],
    .gc-p input[type="checkbox"]::before,
    .gc-p input[type="radio"],
    .gc-p input[type="radio"]::before,
    .gc-p .pixiv-utils-list-toggle::before,
    .gc-p .pixiv-utils-group-toggle::before {
      transition: none !important;
    }
  }
  `;

  const setSettingsLocaleAttribute = panel => {
    panel?.setAttribute('data-pixiv_utils_locale', settingsUiLocale);
  };

  const localizePanelChrome = panel => {
    if (!panel?.dialog) return;
    setSettingsLocaleAttribute(panel);
    panel.refreshText();
    const reload = panel.dialog.querySelector('.pixiv-utils-reload-button');
    if (reload && reload.textContent !== tr('action.reload')) {
      reload.textContent = tr('action.reload');
    }
  };

  let settingsPanel = null;
  let settingsPanelLocale = null;
  let settingsOpening = false;
  // Session-only memory of the settings panel view: the tab that was active
  // when it was last closed and each tab's scroll offset. Module-level so a
  // fresh panel instance restores the previous view instead of resetting it.
  const settingsTabScrollPositions = new Map();
  let settingsActiveTabIndex = null;

  const bindSettingsView = panel => {
    const dialog = panel?.dialog;
    const body = panel?.body;
    const tabs = dialog?.querySelector('.us-settings-tabs');
    if (!dialog || !body || !tabs || panel._pixivScrollBound === tabs) return;
    panel._pixivScrollBound = tabs;

    body.addEventListener('scroll', () => {
      settingsTabScrollPositions.set(panel.activeTabIndex, body.scrollTop);
    });

    // Capture before the panel's own click handler changes the active tab.
    tabs.addEventListener('click', event => {
      const target = event.target instanceof Element
        ? event.target.closest('.us-settings-tab')
        : null;
      if (!target || target.parentElement !== tabs) return;
      const buttons = [...tabs.querySelectorAll(':scope > .us-settings-tab')];
      const targetIndex = buttons.indexOf(target);
      if (targetIndex < 0) return;
      settingsTabScrollPositions.set(panel.activeTabIndex, body.scrollTop);
      settingsActiveTabIndex = targetIndex;
      requestAnimationFrame(() => {
        if (!panel.isOpen || !panel.body) return;
        panel.body.scrollTop = settingsTabScrollPositions.get(targetIndex) ?? 0;
      });
    }, true);

    // The library switches tabs directly from arrow/Home/End keys, so record
    // the outgoing tab and restore the incoming tab after its handler runs.
    tabs.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const target = event.target instanceof Element
        ? event.target.closest('.us-settings-tab')
        : null;
      if (!target || target.parentElement !== tabs) return;
      settingsTabScrollPositions.set(panel.activeTabIndex, body.scrollTop);
      requestAnimationFrame(() => {
        if (!panel.isOpen || !panel.body) return;
        settingsActiveTabIndex = panel.activeTabIndex;
        panel.body.scrollTop = settingsTabScrollPositions.get(panel.activeTabIndex) ?? 0;
      });
    }, true);
  };

  const restoreSettingsView = panel => {
    const dialog = panel?.dialog;
    const buttons = dialog
      ? [...dialog.querySelectorAll('.us-settings-tab')]
      : [];
    if (!buttons.length) return;
    if (settingsActiveTabIndex === null) settingsActiveTabIndex = panel.activeTabIndex;
    const remembered = Math.min(settingsActiveTabIndex, buttons.length - 1);
    if (remembered !== panel.activeTabIndex) {
      buttons[remembered].click();
      requestAnimationFrame(() => {
        if (!panel.isOpen) return;
        const pane = panel.dialog?.querySelector('.us-settings-pane:not([hidden])');
        pane?.querySelector('input, select, textarea, button')?.focus?.();
      });
    }
    requestAnimationFrame(() => {
      if (!panel.isOpen || !panel.body) return;
      panel.body.scrollTop = settingsTabScrollPositions.get(remembered) ?? 0;
    });
  };

  const refreshSettingsEnhancements = (panel, localize = true) => {
    bindSettingsView(panel);
    setSettingsLocaleAttribute(panel);
    if (localize) localizePanelChrome(panel);
    syncColoredGroupToggles();
    syncSettingsDecorations(panel);
    initListOrderControls(panel);
    syncSettingsSectionCounts(panel);
    restoreSettingsView(panel);
  };

  const reinitSettingsPanel = locale => {
    const root = document.documentElement;
    root.classList.add('pixiv-utils-settings-reinit');
    settingsPanel.reinit(makeSettingsDefinitions(), settingsPanelTitle());
    settingsPanelLocale = locale;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.classList.remove('pixiv-utils-settings-reinit');
    }));
  };

  const setupSettingsPanelListeners = panel => {
    if (!panel.dialog || panel._pixivBoundDialog === panel.dialog) return;
    panel._pixivBoundDialog = panel.dialog;
    panel.dialog.addEventListener('click', event => {
      if (!event.target.closest('.gc-list-add, .gc-bd')) return;
      const group = event.target.closest('.gc-g:has(> .gc-list[id$="_tags"])');
      const highlighted = group ||
        panel.dialog.querySelector('.gc-list[id="PIXIV_HIGHLIGHTED_TAGS"]');
      if (highlighted) queueMicrotask(() => syncColoredGroupToggles(highlighted));
    });
    panel.dialog?.addEventListener('change', event => {
      if (!event.target.matches('select[id$="_type"]')) return;
      const item = event.target.closest('.gc-li');
      if (item) queueMicrotask(() => syncColoredGroupToggles(item));
    });
  };

  const openSettingsPanel = async () => {
    if (settingsOpening || settingsPanel?.isOpen) return;
    settingsOpening = true;
    // Ignore the panel's DOM churn in the image observer from the very first
    // construction node (cleared on close).
    observedSettingsActive = true;
    try {
      const pendingLanguage = settingsPanel?.getChangedKeys?.().includes('SETTINGS_LANGUAGE')
        ? settingsPanel.get('SETTINGS_LANGUAGE')
        : undefined;
      const previousLocale = settingsUiLocale;
      settingsUiLocale = resolveSettingsLocale(pendingLanguage ?? getSetting('SETTINGS_LANGUAGE'));
      if (previousLocale !== settingsUiLocale) refreshMenuCommands();
      await waitPageLoaded();
      if (!globalThis.UserscriptSettings) {
        throw new Error('Shared settings panel library not loaded.');
      }
      const fields = makeSettingsDefinitions();
      if (!settingsPanel) {
        settingsPanel = globalThis.UserscriptSettings.createSettingsPanel({
          title: settingsPanelTitle,
          width: 'min(900px, 96vw)',
          height: 'min(740px, calc(100dvh - 40px))',
          classes: settingsClassAliases,
          tabLabels: settingsTabLabels,
          fieldId: key => key,
          labels: {
            save: () => tr('action.save'),
            cancel: () => tr('action.cancel'),
            close: () => tr('action.close'),
            reset: () => tr('action.reset')
          },
          storage: settingsStorage,
          fields,
          cacheBody: true,
          showReset: true,
          retainPending: true,
          discardOnCancel: true,
          closeOnSave: false,
          footerContent: () => {
            const wrapper = document.createElement('div');
            wrapper.className = 'gc-h';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'us-settings-button pixiv-utils-reload-button';
            button.textContent = tr('action.reload');
            button.addEventListener('click', () => location.reload());
            wrapper.append(button);
            return wrapper;
          },
          onBeforeCancel: panel => panel.hasUnsavedChanges()
            ? showConfirm(tr('message.cancelConfirm'))
            : true,
          onBeforeReset: () => showConfirm(tr('message.resetConfirm')),
          onBeforeSave: values => {
            for (const [key, highlighted] of [
              ['PIXIV_BLOCKED_TAGS', false],
              ['PIXIV_HIGHLIGHTED_TAGS', true]
            ]) {
              const error = validateTagRules(
                values[key],
                highlighted,
                Boolean(values[`${key}_COMBINE_REGEXES`])
              );
              if (error) {
                showAlert(error);
                return false;
              }
            }
            // Defensive validation for additional conversions done during persistence.
            for (const key of ['FLOATING_TOOLTIPS_OPTIONS', 'UTAGS_BLOCKED_TAGS', 'SECTIONS_TOGGLE_BOOKMARKED', 'PIXIV_BLOCKED_USERS']) {
              try { editorToSetting(key, values[key], ENV[key]); } catch (error) { showAlert(tr('message.validation', { key, error: error.message })); return false; }
            }
          },
          onOpen: panel => {
            refreshSettingsEnhancements(panel);
            setupSettingsPanelListeners(panel);
          },
          onReinit: panel => {
            disposeListOrderControls(panel);
            settingsActiveTabIndex = panel.activeTabIndex;
            refreshSettingsEnhancements(panel);
            setupSettingsPanelListeners(panel);
          },
          onClose: ({ saved, hasPending, discarded }) => {
            observedSettingsActive = false;
            settingsActiveTabIndex = settingsPanel?.activeTabIndex ?? settingsActiveTabIndex;
            if (discarded) {
              const locale = resolveSettingsLocale(getSetting('SETTINGS_LANGUAGE'));
              if (locale !== settingsUiLocale) {
                settingsUiLocale = locale;
                refreshMenuCommands();
              }
            }
            if (!saved && hasPending) showToast(tr('toast.settingsUnsaved'), { warning: true });
            disposeListOrderControls(settingsPanel);
          },
          onChange: (key, value) => {
            if (key === 'DATE_CONVERSION_LOCALES') {
              const dateField = settingsPanel?.dialog?.querySelector(
                '[data-key="DATE_CONVERSION_OPTIONS"] [data-date-option]'
              )?.closest('.pixiv-utils-date-editor');
              if (dateField) {
                dateField._dateLocale = value || CONFIG.DATE_CONVERSION_LOCALES;
                dateField._updatePreview?.();
              }
              return;
            }
            if (key !== 'SETTINGS_LANGUAGE') return;
            const locale = resolveSettingsLocale(value);
            if (locale === settingsUiLocale) return;
            settingsUiLocale = locale;
            refreshMenuCommands();
            queueMicrotask(() => {
              if (!settingsPanel?.isOpen) return;
              reinitSettingsPanel(locale);
            });
          },
          onSave: () => {
            if (invalidatePrebuiltForChangedSelectors(settingsChangedKeys)) {
              log('Invalidated affected cached pre-built CSS selectors.');
            }
            settingsChangedKeys.clear();
            showAlert(tr('message.save'));
          },
          onReset: () => {
            GM_setValue(_PREBUILT_KEY, null);
            settingsChangedKeys.clear();
            log('Invalidated cached pre-built CSS selectors.');
            const locale = resolveSettingsLocale(ENV_DEFAULTS.SETTINGS_LANGUAGE);
            if (locale !== settingsUiLocale) {
              settingsUiLocale = locale;
              refreshMenuCommands();
              reinitSettingsPanel(locale);
            }
            refreshSettingsEnhancements(settingsPanel);
            showAlert(tr('message.reset'));
          }
        });
        settingsPanelLocale = settingsUiLocale;
      } else if (settingsPanelLocale !== settingsUiLocale) {
        settingsPanel.reinit(fields, settingsPanelTitle());
        settingsPanelLocale = settingsUiLocale;
      }
      const opening = settingsPanel.open();
      await Promise.resolve();
      const effectiveLocale = resolveSettingsLocale(settingsPanel.get('SETTINGS_LANGUAGE'));
      if (settingsPanel.isOpen && effectiveLocale !== settingsUiLocale) {
        settingsUiLocale = effectiveLocale;
        refreshMenuCommands();
        reinitSettingsPanel(effectiveLocale);
      }
      await opening;
    } catch (error) {
      observedSettingsActive = false;
      console.error('[Pixiv Utils]: Failed to open settings:', error);
      showAlert(tr('message.openError', { error: error.message }));
    } finally { settingsOpening = false; }
  };

  /** MAIN UTILS **/

  // Containers of cards that do not have controls,
  // appear small, and should not be removed when blocked.
  const SELECTORS_IMAGE_CONTAINER_SIMPLIFIED = [
    'div[open]:has(a[href*="users/"])', // user profile popup
    'aside > section > nav', // expanded view's other works sidebar
    'body > div > div[style*="translateY"] ul li.inline-block > div > div', // recommended users after following
    'div:has(> div > div > div > div > a.gtm-illust-toppage-recommend-user-work)', // recommended users on home's illustrations tab
    'ul > div:has(.gtm-commission-portal-follow-work, .gtm-commission-portal-new-work)' // request page's creator cards
  ].join(', ');

  const SELECTORS_NOVEL = [
    'li:has(a[href*="novel/"])',
    'div:has(a[href*="novel/"])',
  ].join(', ');

  // Cards that appear small, but still have controls.
  const SELECTORS_IMAGE_SMALL = [
    '#__next div.grid.grid-cols-3.grid-flow-dense',
    '#__next div.grid.grid-cols-3.grid-flow-dense > div[data-ga4-label="thumbnail"]'
  ].join(', ');

  // Cards that sit flush against adjacent cards.
  const SELECTORS_IMAGE_HIGHLIGHT_FLAT = [
    '.works-item',
    '#__next div[class*="style_works-item_"]',
    '#__next div.grid.grid-cols-3.grid-flow-dense > div[data-ga4-label="thumbnail"]',
    'div[open]:has(a[href*="users/"]) div > div:has(a[href*="artworks/"] img[src])',
    'body > div > div[style*="translateY"] ul li.inline-block > div > div > div:has(a[href*="artworks/"] img[src])',
    'div:has(> div > div > div > a.gtm-illust-toppage-recommend-user-work[href*="artworks/"] img[src])',
    'div:has(> div > div > div > div > a.gtm-novel-toppage-recommend-user-work[href*="/novel/"] img[src])',
    'div:has(> div > a.gtm-commission-portal-follow-work img[src])',
    'div:has(> div > a.gtm-commission-portal-new-work img[src])'
  ].join(', ');

  // Both rule types compile literal tags and regexes identically. Keep one
  // compiler while retaining highlighted group order and explicit color priority.
  // Malformed stored rules are reported by setting name and skipped, so one
  // corrupt rule cannot abort initialization or disable its sibling rules.
  const compileTagRules = (tags, combineRegexes, settingName) => {
    const result = {
      string: new Set(),
      regexp: [],
      blockHighlightedString: new Set(),
      blockHighlightedRegexp: []
    };
    const byFlags = new Map();
    const blockedByFlags = new Map();
    const invalid = new Set();
    const compile = (pattern, flags) => {
      try {
        return new RegExp(pattern, flags);
      } catch (error) {
        invalid.add(`/${pattern}/${flags || ''} (${error.message})`);
        return null;
      }
    };
    const groupByFlags = (groups, flags, pattern) => {
      if (!groups.has(flags)) groups.set(flags, []);
      groups.get(flags).push(pattern);
    };
    const compileGroups = (groups, target) => {
      for (const [flags, patterns] of groups) {
        try {
          target.push(new RegExp(patterns.join('|'), flags));
        } catch {
          // One bad pattern must not disable its whole flags group: fall back
          // to compiling the remaining patterns individually.
          for (const pattern of patterns) {
            const regex = compile(pattern, flags);
            if (regex) target.push(regex);
          }
        }
      }
    };
    for (const tag of tags || []) {
      let value;
      let flags;
      let regex;
      let blockHighlighted;
      if (typeof tag === 'string') {
        value = tag;
        flags = '';
        regex = false;
        blockHighlighted = false;
      } else if (Array.isArray(tag) && typeof tag[0] === 'string') {
        value = tag[0];
        flags = tag[1] || '';
        regex = true;
        blockHighlighted = false;
      } else if (isPlainObject(tag) && typeof tag.value === 'string') {
        value = tag.value;
        regex = tag.regex === true;
        flags = regex && typeof tag.flags === 'string' ? tag.flags : '';
        blockHighlighted = tag.blockHighlighted === true;
      } else {
        continue;
      }
      if (!regex) {
        result.string.add(value);
        if (blockHighlighted) result.blockHighlightedString.add(value);
        continue;
      }
      if (combineRegexes) {
        groupByFlags(byFlags, flags, value);
        if (blockHighlighted) groupByFlags(blockedByFlags, flags, value);
      } else {
        const compiled = compile(value, flags);
        if (!compiled) continue;
        result.regexp.push(compiled);
        if (blockHighlighted) result.blockHighlightedRegexp.push(compiled);
      }
    }
    if (combineRegexes) {
      compileGroups(byFlags, result.regexp);
      compileGroups(blockedByFlags, result.blockHighlightedRegexp);
    }
    if (invalid.size) {
      console.error(`[Pixiv Utils]: Skipping invalid regex rule(s) in ${settingName}:`, [...invalid]);
    }
    return result;
  };

  const PIXIV_HIGHLIGHTED_TAGS_FORMATTED = [];
  for (const [index, config] of CONFIG.PIXIV_HIGHLIGHTED_TAGS.entries()) {
    const grouped = config && typeof config === 'object' && !Array.isArray(config);
    const compiled = compileTagRules(grouped ? config.tags : [config],
      CONFIG.PIXIV_HIGHLIGHTED_TAGS_COMBINE_REGEXES,
      grouped ? `PIXIV_HIGHLIGHTED_TAGS (group ${index + 1})` : 'PIXIV_HIGHLIGHTED_TAGS');
    if (!compiled.string.size && !compiled.regexp.length) continue;
    if (grouped && typeof config.color === 'string') compiled.color = config.color;
    PIXIV_HIGHLIGHTED_TAGS_FORMATTED.push(compiled);
  }

  const PIXIV_HIGHLIGHTED_TAGS_VALIDATED = PIXIV_HIGHLIGHTED_TAGS_FORMATTED.length;

  const blockedTagRules = compileTagRules(CONFIG.PIXIV_BLOCKED_TAGS,
    CONFIG.PIXIV_BLOCKED_TAGS_COMBINE_REGEXES, 'PIXIV_BLOCKED_TAGS');
  const PIXIV_BLOCKED_TAGS_STRING = blockedTagRules.string;
  const PIXIV_BLOCKED_TAGS_REGEXP = blockedTagRules.regexp;
  const PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_STRING = blockedTagRules.blockHighlightedString;
  const PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_REGEXP = blockedTagRules.blockHighlightedRegexp;
  const PIXIV_BLOCKED_TAGS_HAS_BLOCK_HIGHLIGHTED = Boolean(
    PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_STRING.size ||
    PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_REGEXP.length
  );

  // Keep artist IDs as strings for exact matching, with no Number conversion.
  const PIXIV_BLOCKED_USERS_SET = new Set(CONFIG.PIXIV_BLOCKED_USERS);

  const PIXIV_BLOCKED_TAGS_VALIDATED = PIXIV_BLOCKED_TAGS_STRING.size ||
    PIXIV_BLOCKED_TAGS_REGEXP.length ||
    PIXIV_BLOCKED_USERS_SET.size ||
    CONFIG.PIXIV_BLOCK_AI;

  const SELECTORS_UTAGS = CONFIG.UTAGS_BLOCKED_TAGS.map(s =>
    `[data-utags_tag="${CSS.escape(s)}"]`).join(', ');

  if (_debugMode) {
    // Wrap in an object so that browser console collapses them by default.
    logDebug('RULES:', {
      PIXIV_HIGHLIGHTED_TAGS_FORMATTED,
      PIXIV_BLOCKED_TAGS_STRING,
      PIXIV_BLOCKED_TAGS_REGEXP,
      PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_STRING,
      PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_REGEXP,
      PIXIV_BLOCKED_USERS_SET,
      SELECTORS_UTAGS
    });
  }

  let currentUrl = new URL(window.location.href);
  const notify = url => {
    const newUrl = new URL(url || window.location.href, window.location.origin);
    if (currentUrl.href !== newUrl.href) {
      const event = new CustomEvent('detectnavigate', {
        detail: { currentUrl, newUrl }
      });
      window.dispatchEvent(event);
      currentUrl = newUrl;
    }
  };

  const dispatchRouteComplete = url => {
    const newUrl = new URL(url || window.location.href, window.location.origin);
    const previousUrl = currentUrl;
    if (currentUrl.href !== newUrl.href) notify(newUrl.href);
    window.dispatchEvent(new CustomEvent('detectnavigatecomplete', {
      detail: { currentUrl: previousUrl, newUrl }
    }));
  };

  if (window.onurlchange === null) {
    window.addEventListener('urlchange', event => {
      notify(event.url);
    });
    logDebug('Using window.onurlchange.');
  } else {
    const oldMethods = {};
    ['pushState', 'replaceState'].forEach(method => {
      oldMethods[method] = history[method];
      history[method] = function (...args) {
        oldMethods[method].apply(this, args);
        notify(args[2]);
      };
    });

    window.addEventListener('popstate', event => {
      notify();
    });
    logDebug('Using window.onurlchange polyfill.');
  }

  /** SPA navigation infrastructure **/

  // Pixiv serves exactly two layouts, chosen server-side by the client's
  // User-Agent: the React/Next.js desktop app and the Vue 2 mobile app. The
  // layout cannot change without a full reload, so detection is on demand and
  // cached once a marker appears; calls made before hydration return null and
  // retry later. #__next / #spa-contents ship in the SSR HTML, so detection
  // works before hydration; window.next.router covers a late React boot.
  // Pixiv's own scripts run in the page's main world, while userscript
  // managers execute this script in an isolated world: page JS globals (e.g.
  // the Next.js router on window.next) are invisible here, but the DOM — and
  // DOM expandos such as the Vue instance marker — are shared. unsafeWindow
  // bridges to the main world when the manager honors the grant.
  const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;

  // The React (Next.js pages router) instance is resolved in priority order:
  // the page-world global through the unsafeWindow bridge, then a bounded
  // breadth-first scan of the React fiber tree rooted at #__next. DOM
  // container expandos (__reactContainer$ / _reactRootContainer) are shared
  // with the isolated world, so the scan works without any grant — managers
  // that lack unsafeWindow (e.g. Safari's quoid/userscripts) take that path.
  let reactRouter = null;

  const isReactRouter = candidate => Boolean(candidate) &&
    typeof candidate.push === 'function' &&
    typeof candidate.pathname === 'string';

  const scanFiberTreeForRouter = hostRoot => {
    // AppContext.Provider (props.value.router) and the App component
    // (props.router) sit near the root, so the breadth-first sweep reaches them
    // early. Only child/sibling links are followed, keeping the walk acyclic.
    const queue = [hostRoot];
    let scanned = 0;
    while (queue.length > 0 && scanned < 20000) {
      const fiber = queue.shift();
      scanned += 1;
      if (!fiber) continue;

      const props = fiber.memoizedProps;
      if (props && typeof props === 'object') {
        if (isReactRouter(props.router)) return props.router;
        if (isReactRouter(props.value?.router)) return props.value.router;
      }

      if (fiber.child) queue.push(fiber.child);
      if (fiber.sibling) queue.push(fiber.sibling);
    }
    return null;
  };

  const getReactRouter = () => {
    if (reactRouter) return reactRouter;

    const globalRouter = pageWindow.next?.router;
    if (isReactRouter(globalRouter)) {
      reactRouter = globalRouter;
      return reactRouter;
    }

    const container = document.getElementById('__next');
    if (container) {
      // React 18 createRoot stores the host root fiber in a container
      // expando; React 17 ReactDOM.render exposes it via _reactRootContainer.
      const containerKey = Object.keys(container).find(key => key.startsWith('__reactContainer$'));
      const hostRoot = containerKey
        ? container[containerKey]
        : container._reactRootContainer?._internalRoot?.current;
      const scanned = hostRoot ? scanFiberTreeForRouter(hostRoot) : null;
      if (isReactRouter(scanned)) {
        reactRouter = scanned;
        return reactRouter;
      }
    }

    return null;
  };

  let pixivLayout = null;

  const detectPixivLayout = () => {
    if (document.getElementById('__next') || pageWindow.next?.router) return 'react';
    if (document.getElementById('spa-contents')) return 'vue';
    return null;
  };

  const getPixivLayout = () => {
    if (pixivLayout) return pixivLayout;
    const detected = detectPixivLayout();
    if (detected) pixivLayout = detected;
    return detected;
  };

  const spaNavigate = href => {
    if (typeof href !== 'string' || !href) return false;

    let path;
    try {
      const url = new URL(href, window.location.origin);
      // The script only runs on www.pixiv.net; treat its URLs as internal even
      // when they are written absolutely (e.g. the artist pill).
      if (url.host !== window.location.host && url.host !== 'www.pixiv.net') return false;
      path = url.pathname + url.search + url.hash;
    } catch {
      return false;
    }

    const layout = getPixivLayout();

    if (layout === 'react') {
      const router = getReactRouter();
      if (router) {
        router.push(path);
        return true;
      }
      return false;
    }

    if (layout === 'vue') {
      const router = document.getElementById('spa-contents')?.__vue__?.$router;
      if (typeof router?.push === 'function') {
        router.push(path);
        return true;
      }
      // vue-router transitions on the current location, so history emulation
      // renders the route even without the instance. Next.js ignores this
      // state shape, so it is never used as a desktop fallback.
      history.pushState({ key: 'pixiv-utils' }, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return true;
    }

    return false;
  };

  // Left clicks on userscript-generated anchors navigate through the SPA
  // router when reachable; modifier clicks, other buttons, and the fallback
  // (router unreachable) keep the anchor's default full navigation.
  const addSpaNavigation = anchor => {
    anchor.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (spaNavigate(anchor.href)) event.preventDefault();
    });
    return anchor;
  };

  // Router lifecycle hooks let the post-route work start after Pixiv has
  // finished its own navigation instead of at the early history/popstate write.
  let routerHooksInstalled = false;
  let reactRouterHooksInstalled = false;
  let vueRouterHooksInstalled = false;
  let initialRouteCompleteDispatched = false;
  let routeCompleteScheduled = false;
  let routeSectionScanPending = false;

  const scheduleRouteComplete = (url = window.location.href) => {
    if (routeCompleteScheduled) return;
    routeCompleteScheduled = true;
    requestAnimationFrame(() => {
      routeCompleteScheduled = false;
      dispatchRouteComplete(url);
    });
  };

  const dispatchInitialRouteComplete = () => {
    if (initialRouteCompleteDispatched) return;
    initialRouteCompleteDispatched = true;
    requestAnimationFrame(() => dispatchRouteComplete(window.location.href));
  };

  const waitForReactReady = router => {
    let frames = 0;
    const check = () => {
      if (router.isReady) {
        dispatchInitialRouteComplete();
        return;
      }
      frames += 1;
      if (frames < 600) requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  };

  const installReactNavigationHooks = () => {
    const router = getReactRouter();
    if (!router || typeof router.events?.on !== 'function') return false;
    if (!reactRouterHooksInstalled) {
      router.events.on('routeChangeStart', url => notify(url));
      router.events.on('routeChangeComplete', url => dispatchRouteComplete(url));
      reactRouterHooksInstalled = true;
    }
    routerHooksInstalled = true;
    if (router.isReady) dispatchInitialRouteComplete();
    else waitForReactReady(router);
    return true;
  };

  const installVueNavigationHooks = () => {
    const router = document.getElementById('spa-contents')?.__vue__?.$router;
    if (!router || typeof router.afterEach !== 'function') return false;
    if (!vueRouterHooksInstalled) {
      if (typeof router.beforeEach === 'function') {
        router.beforeEach((to, from, next) => {
          notify(to.fullPath);
          next();
        });
      }
      router.afterEach(to => scheduleRouteComplete(to.fullPath));
      vueRouterHooksInstalled = true;
    }
    routerHooksInstalled = true;
    if (typeof router.onReady === 'function') router.onReady(dispatchInitialRouteComplete);
    else dispatchInitialRouteComplete();
    return true;
  };

  const installNavigationHooks = () => {
    if (routerHooksInstalled) return true;
    try {
      const layout = getPixivLayout();
      if (layout === 'react') return installReactNavigationHooks();
      if (layout === 'vue') return installVueNavigationHooks();
    } catch (error) {
      console.warn('[Pixiv Utils]: router hooks unavailable:', error);
    }
    return false;
  };

  class SimpleCache {
    constructor (maxSize = 100) {
      const size = Number(maxSize);
      this.maxSize = Number.isFinite(size) && size > 0 ? Math.floor(size) : 1;
      this.map = new Map();
    }

    get (key) {
      if (!this.map.has(key)) {
        return undefined;
      }

      const value = this.map.get(key);
      this.map.delete(key);
      this.map.set(key, value); // refresh LRU
      return value;
    }

    has (key) {
      return this.map.has(key);
    }

    set (key, value) {
      if (this.map.has(key)) {
        this.map.delete(key);
      } else if (this.map.size >= this.maxSize && this.map.size > 0) {
        const firstKey = this.map.keys().next().value;
        this.map.delete(firstKey); // evict LRU
      }

      this.map.set(key, value);
    }

    delete (key) {
      return this.map.delete(key);
    }

    clear () {
      this.map.clear();
    }

    get size () {
      return this.map.size;
    }
  }

  const formatChildSelectorList = (parentSelector, childSelector) => {
    const parent = normalizeSelectorList(parentSelector);
    return splitSelectorList(childSelector).map(selector => {
      const child = selector.startsWith('&') ? selector.slice(1).trimStart() : selector;
      return `:is(${parent})${child ? ` ${child}` : ''}`;
    });
  };

  const _FORMATTED_SELECTORS_MULTI_VIEW_CONTROLS =
    formatChildSelectorList(CONFIG.SELECTORS_MULTI_VIEW, CONFIG.SELECTORS_MULTI_VIEW_CONTROLS);

  const SELECTORS_IMAGE_HIGHLIGHTED =
    ':not(.page-count, .badge-page-count, [class*="style_page-count_"], [size="16"], [size="24"])' +
    ':has(> img:not([src^="data"]))::after';

  const SELECTORS_DATE_ORIGINAL = `:is(${CONFIG.SELECTORS_DATE}):not([data-pixiv_utils_duplicate_date])`;

  // Blocked cards fall into two shapes: a marker on the whole card, and a
  // marker on a card whose artwork box is a descendant. Keep the selector
  // lists here so the shared placeholder rules stay in one place.
  const BLOCKED_CARD_ROOTS = [
    '[data-pixiv_utils_blocked]:has(a[href*="/novel/show.php"])',
    '[data-pixiv_utils_blocked]:has(.group.relative > a[href*="/artworks/"] :is(img, figure))',
    '[data-pixiv_utils_blocked]:has(a[data-ga4-label="thumbnail_link"])',
    '[data-pixiv_utils_blocked]:has(.relative.z-0 > a[href*="/artworks/"] :is(img, figure))'
  ];
  const BLOCKED_POPULAR_ROOT = 'body > div:not(#wrapper) ' +
    '[data-pixiv_utils_blocked]:has(div > a[href*="/artworks/"] > :is(img, figure))';
  const BLOCKED_COLLECTION_ROOT = 'body > div:not(#wrapper) ' +
    '[data-pixiv_utils_blocked]:has(> .aspect-square > a[href*="/collections/"])';
  const BLOCKED_NOVEL_ROW_ROOT =
    '[data-pixiv_utils_blocked]:has(.works-item-novel-content)';
  const BLOCKED_ROOTS = [
    ...BLOCKED_CARD_ROOTS,
    BLOCKED_POPULAR_ROOT,
    BLOCKED_COLLECTION_ROOT,
    BLOCKED_NOVEL_ROW_ROOT
  ];
  const BLOCKED_DESKTOP_ROOTS = [
    ...BLOCKED_CARD_ROOTS.map(selector => `body > div:not(#wrapper) ${selector}`),
    BLOCKED_POPULAR_ROOT,
    BLOCKED_COLLECTION_ROOT
  ];

  const BLOCKED_CARD_BOXES = [
    '[data-pixiv_utils_blocked] > div > div:has(> div > a[href*="/novel/"])',
    '[data-pixiv_utils_blocked] .group.relative:has(> a[href*="/artworks/"] :is(img, figure))',
    '[data-pixiv_utils_blocked] a[data-ga4-label="thumbnail_link"]',
    '[data-pixiv_utils_blocked] .relative.z-0:has(> a[href*="/artworks/"] :is(img, figure))'
  ];
  const BLOCKED_POPULAR_BOX = 'body > div:not(#wrapper) ' +
    '[data-pixiv_utils_blocked] div:has(> a[href*="/artworks/"] > :is(img, figure)):not(.group.relative)';
  const BLOCKED_COLLECTION_BOX = 'body > div:not(#wrapper) ' +
    '[data-pixiv_utils_blocked] > .aspect-square:has(> a[href*="/collections/"])';
  const BLOCKED_NOVEL_COVER_BOX =
    '[data-pixiv_utils_blocked] .works-item-novel-content .cover-container .thumbnail:has(img.thumb)';
  const BLOCKED_BOXES = [
    ...BLOCKED_CARD_BOXES,
    BLOCKED_POPULAR_BOX,
    BLOCKED_COLLECTION_BOX,
    BLOCKED_NOVEL_COVER_BOX
  ];
  const BLOCKED_DESKTOP_BOXES = [
    ...BLOCKED_CARD_BOXES.map(selector => `body > div:not(#wrapper) ${selector}`),
    BLOCKED_POPULAR_BOX,
    BLOCKED_COLLECTION_BOX
  ];

  const cssSelectorList = selectors => selectors.join(',\n  ');
  const cssAfterSelectorList = selectors =>
    selectors.map(selector => `${selector}::after`).join(',\n  ');

  const mainStyle = settingsStyle + /*css*/`
  /** MAIN STYLE **/

  /* Edit bookmark button */
  .flex:has(+ .pixiv_utils_edit_bookmark_container) {
    flex-grow: 1;
  }

  ${CONFIG.SELECTORS_MULTI_VIEW_CONTROLS} > .flex:has(+ .pixiv_utils_edit_bookmark_container) {
    flex-grow: 0;
    padding-right: 4px;
  }

  .ranking-item.muted .pixiv_utils_edit_bookmark_container {
    display: none;
  }

  .pixiv_utils_edit_bookmark_container + div:has([data-ga4-label="dot_menu"]) {
    margin-left: 8px;
  }

  .pixiv_utils_edit_bookmark,
  .pixiv_utils_image_artist {
    color: rgb(245, 245, 245);
    background: rgba(0, 0, 0, 0.5);
    box-sizing: border-box;
    padding: 0px 8px;
    border-radius: 10px;
    line-height: 20px;
    height: 20px;
  }

  .pixiv_utils_edit_bookmark {
    display: block;
    margin-top: 7px;
    margin-right: 2px;
    font-weight: 700;
    font-size: 10px;
    cursor: pointer;
    user-select: none;
    position: relative;
    z-index: 1;
  }

  :is(${CONFIG.SELECTORS_EXPANDED_VIEW_CONTROLS}) .pixiv_utils_edit_bookmark,
  :is(${_FORMATTED_SELECTORS_MULTI_VIEW_CONTROLS.join(', ')}) .pixiv_utils_edit_bookmark {
    font-size: 12px;
    height: 24px;
    line-height: 24px;
    margin-top: 5px;
    margin-right: 7px;
  }

  ${MOBILE_REACT_EXPANDED_VIEW_CONTROLS} .pixiv_utils_edit_bookmark {
    margin-top: 0 !important;
  }

  ${CONFIG.SELECTORS_MULTI_VIEW_CONTROLS} .pixiv_utils_edit_bookmark {
    margin-right: 0 !important;
  }

  [data-pixiv_utils_edit_bookmark_novel] .pixiv_utils_edit_bookmark {
    margin-top: -25px;
  }

  /* some novel items */
  :is(
    .absolute.right-0,
    .novel-series-thumbnail,
    .works-item-novel,
    .works-item-novel-editor-recommend,
    [class*="style_works-item-novel_"]
  ) {
    .pixiv_utils_edit_bookmark {
      margin-top: 7px !important;
    }
  }

  /* Artist pill */
  .pixiv_utils_image_artist_container {
    position: absolute;
    padding: 5px;
    bottom: 0;
    left: 0;
    max-width: calc(100% - 76px);
  }

  .pixiv_utils_image_artist {
    font-size: 14px;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    float: left;
    width: 100%;
  }

  /* Toggle-bookmarked sections */
  div:not(
    [class*="style_tagFilter"],
    .charcoal-dropdown-selector-root
  ):has(+ .pixiv_utils_toggle_bookmarked_container) {
    flex-grow: 1;
  }

  div:not([class*="style_tagFilter"]):has(+ .pixiv_utils_toggle_bookmarked_container):not(:first-child) {
    justify-content: flex-end;
  }

  div:has(> .pixiv_utils_toggle_bookmarked_container) {
    align-items: center;
  }

  .pixiv_utils_toggle_bookmarked_container {
    text-align: center;
  }

  .pixiv_utils_toggle_bookmarked {
    color: rgb(245, 245, 245);
    background: rgb(58, 58, 58);
    display: inline-block;
    box-sizing: border-box;
    padding: 6px;
    border-radius: 10px;
    font-weight: 700;
    margin-left: 12px;
    cursor: pointer;
    user-select: none;
  }

  .pixiv_utils_toggle_bookmarked:hover {
    text-decoration: none;
  }

  .pixiv_utils_toggle_bookmarked span {
    padding: 0 4px;
  }


  /* Pixiv can leave an inline visibility lock on a blocked card after a toggle
     filter is released during SPA navigation. Do not let it keep a visible card
     hidden once it is no longer filtered by the toggle section. */
  [data-pixiv_utils_toggle_bookmarked_section]
    [data-pixiv_utils_blocked]:not([data-pixiv_utils_toggle_bookmarked_hide]) {
    visibility: visible !important;
  }

  /* Image controls */
  ${CONFIG.SELECTORS_IMAGE_CONTROLS} {
    display: flex;
    justify-content: flex-end;

    &.place-items-center {
      display: grid;
    }

    &.items-center .pixiv_utils_edit_bookmark {
      margin-top: 0;
    }
  }

  /* Highlighted artworks */
  [data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
    box-shadow: inset 0 0 0 3px var(--pixiv_utils_highlight_color, ${CONFIG.PIXIV_HIGHLIGHTED_COLOR});
    border-radius: 8px;
    content: '';
    display: block;
    width: 100%;
    height: 100%;
    position: absolute;
    top: 0;
  }

  /* Adjacent cards, including React mobile grids, share square base corners. */
  :is(${SELECTORS_IMAGE_CONTAINER_SIMPLIFIED}) [data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED},
  :is(${SELECTORS_IMAGE_SMALL})[data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED},
  :is(${SELECTORS_IMAGE_HIGHLIGHT_FLAT})[data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
    box-shadow: inset 0 0 0 2px var(--pixiv_utils_highlight_color, ${CONFIG.PIXIV_HIGHLIGHTED_COLOR});
    border-radius: 0;
  }

  :is(${SELECTORS_NOVEL})[data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
    box-shadow: inset 0 0 0 2px var(--pixiv_utils_highlight_color, ${CONFIG.PIXIV_HIGHLIGHTED_COLOR});
  }

  /* Rules that must outrank other selectors. */
  :not(#higher_specificity) {
    /* artist pill needs a positioned card */
    :is(li, div):has(> .pixiv_utils_image_artist_container) {
      position: relative !important;
    }

    /* toggle-bookmarked visibility */
    /* non-works-item cards (desktop) */
    :not(.works-item)[data-pixiv_utils_toggle_bookmarked_hide] {
      display: none !important;
    }

    /* mobile images */
    .works-item[data-pixiv_utils_toggle_bookmarked_hide] > * {
      visibility: hidden !important;
    }

    /* highlight outer corners */
    /* expanded view's artist bottom bar (artwork cards; novel covers keep the base 8px radius) */
    ${CONFIG.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE}:not(:has(a[href*="novel/"]))[data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED},
    /* expanded view's artist sidebar */
    aside > section > nav:not([style]) > div[data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
      border-radius: 4px;
    }

    /* user profile popup outer corners */
    div[open]:has(a[href*="users/"]) div > div:has(a[href*="artworks/"] img[src]) {
      &[data-pixiv_utils_highlight]:nth-child(1) ${SELECTORS_IMAGE_HIGHLIGHTED} {
        border-bottom-left-radius: 8px;
      }

      &[data-pixiv_utils_highlight]:nth-child(3) ${SELECTORS_IMAGE_HIGHLIGHTED} {
        border-bottom-right-radius: 8px;
      }
    }

    /* recommended users outer corners */
    body > div > div[style*="translateY"] ul li.inline-block > div > div > div:has(a[href*="artworks/"] img[src]),
    /* recommended users on home's illustrations tab */
    div:has(> div > div > div > a.gtm-illust-toppage-recommend-user-work[href*="artworks/"] img[src]),
    /* recommended users on home's novels tab */
    div:has(> div > div > div > div > a.gtm-novel-toppage-recommend-user-work[href*="/novel/"] img[src]) {
      &[data-pixiv_utils_highlight]:nth-child(1) ${SELECTORS_IMAGE_HIGHLIGHTED} {
        border-top-left-radius: 8px;
      }

      &[data-pixiv_utils_highlight]:nth-child(3) ${SELECTORS_IMAGE_HIGHLIGHTED} {
        border-top-right-radius: 8px;
      }
    }

    /* request page creator cards outer corners */
    :is(#gtm-commission-portal-follow-view, #gtm-commission-portal-new-view)
      div:has(> div:nth-child(3)) > div:nth-child(1) [data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
      border-bottom-left-radius: 8px;
    }

    :is(#gtm-commission-portal-follow-view, #gtm-commission-portal-new-view)
      div:has(> div:nth-child(3)) > div:nth-child(3) [data-pixiv_utils_highlight] ${SELECTORS_IMAGE_HIGHLIGHTED} {
      border-bottom-right-radius: 8px;
    }
  }

  /* Blocked artwork placeholders. Drawn purely in CSS on the marked element, so
     there is nothing for Pixiv's re-renders to drop. The icon is the same path
     Pixiv uses for its own mute, applied as a centered CSS mask. */
  [data-pixiv_utils_blocked] {
    --pixiv-utils-mute-icon: url("data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2024%2024'%3E%3Cpath%20fill%3D'black'%20d%3D'M5.26763775%2C4%20L9.38623853%2C11.4134814%20L5%2C14.3684211%20L5%2C18%20L13.0454155%2C18%20L14.1565266%2C20%20L5%2C20%20C3.8954305%2C20%203%2C19.1045695%203%2C18%20L3%2C6%20C3%2C4.8954305%203.8954305%2C4%205%2C4%20L5.26763775%2C4%20Z%20M9.84347336%2C4%20L19%2C4%20C20.1045695%2C4%2021%2C4.8954305%2021%2C6%20L21%2C18%20C21%2C19.1045695%2020.1045695%2C20%2019%2C20%20L18.7323623%2C20%20L17.6212511%2C18%20L19%2C18%20L19%2C13%20L16%2C15%20L15.9278695%2C14.951913%20L9.84347336%2C4%20Z%20M16%2C7%20C14.8954305%2C7%2014%2C7.8954305%2014%2C9%20C14%2C10.1045695%2014.8954305%2C11%2016%2C11%20C17.1045695%2C11%2018%2C10.1045695%2018%2C9%20C18%2C7.8954305%2017.1045695%2C7%2016%2C7%20Z%20M7.38851434%2C1.64019979%20L18.3598002%2C21.3885143%20L16.6114857%2C22.3598002%20L5.64019979%2C2.61148566%20L7.38851434%2C1.64019979%20Z'%2F%3E%3C%2Fsvg%3E");
    --pixiv-utils-mute-size: 48px;
    position: relative;
    overflow: clip;
    border-radius: 8px;
    color: rgb(92, 92, 92);
  }

  [data-pixiv_utils_blocked] :is(img, figure, canvas) {
    visibility: hidden !important;
  }

  [data-pixiv_utils_blocked]::after {
    content: '';
    position: absolute;
    inset: 0;
    background-color: currentcolor;
    -webkit-mask: var(--pixiv-utils-mute-icon) center / var(--pixiv-utils-mute-size) var(--pixiv-utils-mute-size) no-repeat;
    mask: var(--pixiv-utils-mute-icon) center / var(--pixiv-utils-mute-size) var(--pixiv-utils-mute-size) no-repeat;
    pointer-events: none;
    z-index: 1;
    border-radius: inherit;
  }

  div[open] a[href*="users/"] ~ div > div:has(a[href*="artworks/"] img)[data-pixiv_utils_blocked],
  div[open] div:has(a[href*="users/"]) + div > div:has(a[href*="artworks/"] img)[data-pixiv_utils_blocked],
  div:has(> div > div > div > a.gtm-illust-toppage-recommend-user-work)[data-pixiv_utils_blocked],
  div:has(> div > a.gtm-commission-portal-follow-work)[data-pixiv_utils_blocked],
  div:has(> div > a.gtm-commission-portal-new-work)[data-pixiv_utils_blocked] {
    border-radius: 0;
  }

  :is(${SELECTORS_IMAGE_SMALL}) [data-pixiv_utils_blocked] {
    --pixiv-utils-mute-size: 40px;
  }

  .ranking-item [data-pixiv_utils_blocked] {
    max-width: 150px;
    margin: 0 auto;
    border: 1px solid rgb(242, 242, 242);
  }

  .works-item:not(.works-item-illust) [data-pixiv_utils_blocked] {
    max-width: 64px;
  }

  /* Pixiv's built-in tags mute. */
  .ranking-item.muted .work img {
    filter: brightness(50%);
  }

  .ranking-item.muted .muted-thumbnail .negative {
    position: relative;
    z-index: 1;
    color: rgb(92, 92, 92);
  }

  /* Only use black background on desktop layout. */
  body > div:not(#wrapper) [data-pixiv_utils_blocked],
  body > div:not(#wrapper) .ranking-item.muted .work img {
    background: rgb(0, 0, 0);
  }

  /* Card-shaped matches (desktop grid/ranking cards, novel rows): the marker is
     on the whole card, so the black placeholder background belongs on the
     artwork/cover box, not the card. */
  ${cssSelectorList(BLOCKED_DESKTOP_ROOTS)} {
    background: none;
  }

  ${cssSelectorList(BLOCKED_DESKTOP_BOXES)} {
    background: rgb(0, 0, 0);
  }

  [data-pixiv_utils_blocked] {
    .series-title, .tag-container, .show-more-creator-works-button,
    .pqkmS, /* desktop: show more creator works button */
    ._illust-series-title-text,
    /* The following page's title link shares the thumbnail-link class, so never
       hide the thumbnail anchor itself: it is what draws the placeholder. Mobile
       thumbnail anchors also have no data-ga4-label, so keep any title-shaped
       anchor that still contains an image or placeholder figure. */
    :is(${CONFIG.SELECTORS_IMAGE_TITLE}):not([data-ga4-label="thumbnail_link"]):not([class*="thumbnail-link"]):not(:has(img, figure)),
    :is(${CONFIG.SELECTORS_IMAGE_ARTIST_AVATAR}),
    :is(${CONFIG.SELECTORS_IMAGE_AUXILIARY_ELEMENTS}),
    :is(${CONFIG.SELECTORS_IMAGE_CONTROLS}) {
      display: none !important;
    }
  }

  [data-pixiv_utils_blocked] .pixiv_utils_image_artist_container {
    max-width: calc(100% - 10px);
  }

  /* Novel text blocks: hide the title/type/tags rows but keep the artist row.
     Both the /novel list cards and /novel/bookmark_new.php cards mark a row
     whose text block holds the artist link; only non-artist children are aux. */
  [data-pixiv_utils_blocked] > div > div:has(a[href*="/novel/"]):has(a[href*="users/"])
    > div > div:not(:has(a[href*="users/"])) {
    display: none !important;
  }

  /* Card/row-shaped matches: the marker is on the whole card, so draw the
     placeholder on the artwork/cover box instead of across the empty card. */
  ${cssSelectorList(BLOCKED_ROOTS)} {
    color: inherit;
  }

  ${cssAfterSelectorList(BLOCKED_ROOTS)} {
    content: none;
  }

  ${cssSelectorList(BLOCKED_BOXES)} {
    position: relative;
    overflow: clip;
    color: rgb(92, 92, 92);
  }

  ${BLOCKED_COLLECTION_BOX} {
    border-radius: inherit;
  }

  ${BLOCKED_NOVEL_COVER_BOX} {
    border-radius: 4px;
  }

  ${cssAfterSelectorList(BLOCKED_BOXES)} {
    content: '';
    position: absolute;
    inset: 0;
    background-color: currentcolor;
    -webkit-mask: var(--pixiv-utils-mute-icon) center / var(--pixiv-utils-mute-size) var(--pixiv-utils-mute-size) no-repeat;
    mask: var(--pixiv-utils-mute-icon) center / var(--pixiv-utils-mute-size) var(--pixiv-utils-mute-size) no-repeat;
    pointer-events: none;
    z-index: 1;
    border-radius: inherit;
  }

  /* Expanded view */
  /* Artist bottom bar: Pixiv's carousel absolutely positions every card and
     relies on their static positions. A relative marked card enters flow and
     pushes every later card down a row, so restore the card's original
     positioning. The placeholder is drawn on the thumbnail link. */
  :is(${CONFIG.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE})[data-pixiv_utils_blocked] {
    position: absolute;
    overflow: visible;
    border-radius: 0;
  }

  /* Popular Projects (illustration top page, desktop): the artwork is an inline
     anchor with an absolutely positioned thumbnail (lazy figure, then an img).
     Keep the anchor rendered (the generic title rule would hide it) and keep the
     thumbnail hit-testable but transparent, so the tile still navigates. */
  ${BLOCKED_POPULAR_BOX} > a[href*="/artworks/"] {
    display: inline !important;
  }

  ${BLOCKED_POPULAR_BOX} > a[href*="/artworks/"] > :is(img, figure) {
    visibility: visible !important;
    opacity: 0;
  }

  /* Collection feature cards (/collection): the pre-title rows are metadata, not
     part of the thumbnail box. */
  ${BLOCKED_COLLECTION_ROOT} > :not(.aspect-square) {
    display: none !important;
  }

  /* Mobile novel rows: the 64px cover is the thumbnail box. */
  [data-pixiv_utils_blocked] .works-item-novel-content .item-container.novel-info {
    display: none !important;
  }

  [data-pixiv_utils_blocked] .pixiv_utils_image_artist {
    background: none;
    padding: 0;
    width: 0;
  }

  [data-pixiv_utils_expanded_view_blocked] {
    :is(
      [role="presentation"],
      .swipe-detector,
      ${MOBILE_REACT_SWIPE_DETECTOR}
    ) {
      :is(img, canvas) {
        filter: blur(32px);
      }

      &:hover :is(img, canvas) {
        filter: unset;
      }
    }
  }

  /* Misc Pixiv tweaks */
  div:has(> div > a.gtm-illust-toppage-recommend-user-work) {
    border-radius: 0;
  }

  /* Date conversion */
  ${CONFIG.DATE_CONVERSION
  ? /*css*/`
  ${SELECTORS_DATE_ORIGINAL} {
    display: none !important;
  }

  [data-pixiv_utils_duplicate_date]:not([data-pixiv_utils_date_prefix]) {
    font-size: 14px !important;
    font-weight: 700 !important;
    color: rgb(214, 214, 214) !important;
  }`
  : ''}

  /* Floating tooltips */
  ${CONFIG.ENABLE_FLOATING_TOOLTIPS
  ? /*css*/`
  .pixiv-utils-floating-tooltip {
    position: fixed;
    z-index: 9999;
    width: max-content;
    max-width: min(var(--pixiv-utils-floating-max-width, 350px), calc(100vw - 16px));
    padding: 5px 9px;
    border-radius: 4px;
    --pixiv-utils-tooltip-bg: rgba(58, 58, 58, 0.94);
    background: var(--pixiv-utils-tooltip-bg);
    color: #d6d6d6;
    font-family: inherit;
    font-size: 14px;
    line-height: 1.4;
    white-space: pre-line;
    overflow-wrap: anywhere;
    pointer-events: none;
    box-sizing: border-box;
  }
  .pixiv-utils-tooltip-title {
    display: block;
    font-weight: 700;
    color: #f4f4f4;
  }
  .pixiv-utils-tooltip-ai-row { margin-top: 3px; }
  .pixiv-utils-tooltip-ai {
    display: inline-block;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 0.86em;
    background: rgba(255,255,255,0.08);
    color: #bcbcbc;
  }
  .pixiv-utils-tooltip-ai[data-state="blockable"] {
    background: rgba(255, 132, 82, 0.15);
    color: #f2b8a1;
  }
  .pixiv-utils-tooltip-ai[data-state="blocked"] {
    background: rgba(255, 97, 97, 0.27);
    color: #ffcece;
    font-weight: 600;
  }
  .pixiv-utils-tooltip-tags { margin-top: 3px; }
  .pixiv-utils-tooltip-tag-separator { color: #9ea1a7; }
  .pixiv-utils-tooltip-tag {
    border-radius: 2px;
    padding: 0 2px;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  .pixiv-utils-tooltip-tag[data-match="highlighted"],
  .pixiv-utils-tooltip-tag[data-match="both"] {
    background: rgba(63, 190, 98, 0.18);
    border-bottom: 2px solid var(--pixiv-utils-tooltip-tag-color, #32cd32);
  }
  .pixiv-utils-tooltip-tag[data-match="blocked"],
  .pixiv-utils-tooltip-tag[data-match="both"] {
    color: #ffd5d5;
    background: rgba(234, 84, 84, 0.24);
  }
  .pixiv-utils-tooltip-tag[data-match="blocked"] {
    border-bottom: 2px solid #fa8080;
  }
  .pixiv-utils-tooltip-tag[data-match="both"] {
    background: linear-gradient(90deg, rgba(63,190,98,0.2), rgba(234,84,84,0.25));
  }
  .pixiv-utils-tooltip-meta,
  .pixiv-utils-tooltip-date {
    margin-top: 3px;
    color: #aeb1b7;
    font-size: 0.91em;
  }
  .pixiv-utils-tooltip-footer {
    margin-top: 7px;
    padding-top: 6px;
    border-top: 1px solid rgba(255,255,255,0.22);
    font-size: 0.92em;
  }
  .pixiv-utils-tooltip-footer-section + .pixiv-utils-tooltip-footer-section {
    margin-top: 5px;
  }
  .pixiv-utils-tooltip-footer-heading {
    display: block;
    font-weight: 600;
    color: #e2e2e2;
  }
  .pixiv-utils-tooltip-footer-body { display: block; }
  .pixiv-utils-floating-tooltip[data-mode="touch"] {
    pointer-events: auto;
    cursor: pointer;
    touch-action: manipulation;
  }
  .pixiv-utils-floating-tooltip[data-open] {
    animation: pixiv-utils-floating-enter 120ms ease-out both;
  }
  .pixiv-utils-floating-arrow {
    position: absolute;
    width: 12px;
    height: 12px;
    background: var(--pixiv-utils-tooltip-bg);
    pointer-events: none;
  }
  /* Render only the half facing outside the tooltip. Unlike a rotated
     square, these triangles never paint over the translucent body. */
  .pixiv-utils-floating-arrow[data-side="bottom"] {
    clip-path: polygon(50% 0, 0 50%, 100% 50%);
  }
  .pixiv-utils-floating-arrow[data-side="top"] {
    clip-path: polygon(0 50%, 100% 50%, 50% 100%);
  }
  .pixiv-utils-floating-arrow[data-side="right"] {
    clip-path: polygon(0 50%, 50% 0, 50% 100%);
  }
  .pixiv-utils-floating-arrow[data-side="left"] {
    clip-path: polygon(50% 0, 100% 50%, 50% 100%);
  }
  @keyframes pixiv-utils-floating-enter {
    from { opacity: 0; }
    to { opacity: 1; }
  }`
  : ''}
  `;

  /** MAIN **/

  const uuidv4 = () => {
    return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
      (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16)
    );
  };

  // Share one polling timer across all pending element lookups. Each request
  // retains its own deadline and detached-element check; a detectnavigate
  // listener cancels all pending lookups.
  const pendingWaitFors = new Set();
  let waitForTimer = null;
  const finishWaitFor = (pending, result) => {
    if (pending.done) return;
    pending.done = true;
    pendingWaitFors.delete(pending);
    if (!pendingWaitFors.size && waitForTimer !== null) {
      clearInterval(waitForTimer);
      waitForTimer = null;
    }
    pending.resolve(result);
  };

  const waitFor = (func, element = document, timeout = WAIT_FOR_TIMEOUT) => {
    if (typeof func !== 'function') return Promise.resolve(null);

    return new Promise(resolve => {
      const deadline = performance.now() + timeout;
      const pending = { element, resolve, done: false, check: null };
      pending.check = () => {
        // Pixiv can unmount an artwork without changing the URL.
        if ((element !== document && !element.isConnected) || performance.now() >= deadline) {
          finishWaitFor(pending, null);
          return;
        }
        let result;
        try { result = func(element); } catch (error) {
          console.warn('[Pixiv Utils]: waitFor check failed:', error);
          finishWaitFor(pending, null);
          return;
        }
        if (result) finishWaitFor(pending, result);
      };

      // Check immediately; enqueue only unresolved requests.
      pending.check();
      if (pending.done) return;
      pendingWaitFors.add(pending);
      if (waitForTimer === null) {
        waitForTimer = setInterval(() => {
          for (const request of [...pendingWaitFors]) {
            if (pendingWaitFors.has(request)) request.check();
          }
        }, WAIT_FOR_POLL);
      }
    });
  };

  // Keep one low-frequency sweep for all long-lived element observers rather
  // than one timer per artwork. It stops whenever there are no tracked observers.
  const activeElementObservers = new Map();
  let observerCleanupTimer = null;
  const cleanupDetachedElementObservers = () => {
    for (const [element, observer] of activeElementObservers) {
      if (!element.isConnected) {
        observer.disconnect();
        activeElementObservers.delete(element);
        delete element.dataset.pixiv_utils_observing;
      }
    }
    if (!activeElementObservers.size && observerCleanupTimer !== null) {
      clearInterval(observerCleanupTimer);
      observerCleanupTimer = null;
    }
  };

  const initElementObserver = (element, callback, options = {}) => {
    if (!element || typeof callback !== 'function' || typeof options !== 'object' || !Object.keys(options).length) {
      return false;
    }

    // Skip if already observing.
    if (element.dataset.pixiv_utils_observing) {
      return false;
    }

    if (options.attributes &&
      (!options.attributeFilter || options.attributeFilter.includes('pixiv_utils_observing'))) {
      console.error('initElementObserver cannot be initiated without proper attributes filtering', element);
      return false;
    }

    // Mark as observing.
    element.dataset.pixiv_utils_observing = true;

    const observer = new MutationObserver((mutations, observer) => {
      callback.call(this, mutations, observer);
    });

    observer.observe(element, options);
    activeElementObservers.set(element, observer);
    if (observerCleanupTimer === null) {
      observerCleanupTimer = setInterval(cleanupDetachedElementObservers, 5000);
    }
    return observer;
  };

  let cachedOwnUserId = null;
  let cachedCsrfToken = null;

  const ensurePixivCredentials = () => {
    if (cachedOwnUserId && cachedCsrfToken) return;

    const sources = [];
    if (getPixivLayout() === 'vue') {
      const meta = document.querySelector('#init-config, meta[name="init-config"]');
      if (meta?.content) {
        try { sources.push(JSON.parse(meta.content)); } catch (_) {}
      }
    } else {
      const next = document.querySelector('#__NEXT_DATA__');
      if (next?.textContent) {
        try {
          const data = JSON.parse(next.textContent);
          const serialized = data?.props?.pageProps?.serverSerializedPreloadedState;
          if (serialized) {
            sources.push(typeof serialized === 'string' ? JSON.parse(serialized) : serialized);
          }
        } catch (_) {}
      }
    }

    for (const data of sources) {
      if (!cachedOwnUserId) {
        const id = [
          data?.['pixiv.user.id'],
          data?.userData?.self?.id, data?.userData?.self?.userId,
          data?.api?.userData?.self?.id, data?.api?.userData?.self?.userId,
          data?.userData?.id, data?.userData?.userId
        ].find(v => /^\d+$/.test(String(v ?? '')));
        if (id) cachedOwnUserId = String(id);
      }
      if (!cachedCsrfToken) {
        const token = [
          data?.['pixiv.context.postKey'],
          data?.api?.token,
          data?.token
        ].find(v => v);
        if (token) cachedCsrfToken = String(token);
      }
      if (cachedOwnUserId && cachedCsrfToken) return;
    }

    if (!cachedOwnUserId) throw new Error('Could not determine your Pixiv user ID.');
    if (!cachedCsrfToken) throw new Error('Could not obtain Pixiv CSRF token.');
  };

  // Toasts: a capped visible stack fed by a FIFO queue. Each visible toast
  // owns its expiration timer (started only once it is actually displayed),
  // and an exiting toast keeps its slot until the exit transition finishes,
  // so the visible maximum holds even mid-animation.
  let toastStack = null;
  const pendingToasts = [];
  const visibleToasts = [];

  const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ensureToastStack = () => {
    if (!toastStack) {
      toastStack = document.createElement('div');
      toastStack.className = 'pixiv-utils-toast-stack';
      // Persistent toast host: its transient children never contain artwork.
      observedSkipRoots.add(toastStack);
    }
    // Preserve the old per-toast placement: toasts live inside an OPEN
    // dialog (top layer) when there is one, otherwise on the page. A reused
    // prompt dialog stays in the DOM after closing, so [open] matters here.
    const host = document.querySelector('.pixiv-utils-alert[open]') || document.body || document.documentElement;
    if (toastStack.parentElement !== host) host.append(toastStack);
    return toastStack;
  };

  const rehomeToastStack = () => {
    if (!toastStack) return;
    const host = document.body || document.documentElement;
    if (toastStack.parentElement !== host) host.append(toastStack);
  };

  // FLIP: measure the stack before mutating it, then animate the survivors
  // from their previous positions so insertions push older toasts upward and
  // removals let the rest settle down smoothly.
  const animateStackChange = (mutate, leaving = null) => {
    const items = toastStack ? [...toastStack.children].filter(element => element !== leaving) : [];
    const before = items.map(element => element.getBoundingClientRect());
    mutate();
    if (prefersReducedMotion()) return;
    items.forEach((element, index) => {
      const rect = element.getBoundingClientRect();
      const dx = before[index].left - rect.left;
      const dy = before[index].top - rect.top;
      if (!dx && !dy) return;
      element.style.transition = 'none';
      element.style.translate = `${dx}px ${dy}px`;
      element.getBoundingClientRect();
      element.style.transition = '';
      element.style.translate = '';
    });
  };

  const startExpiration = toast => {
    if (!(toast.duration > 0)) return;
    toast.timer = setTimeout(() => {
      toast.timer = null;
      if (toast.state !== 'visible') return;
      beginExit(toast);
    }, toast.duration);
  };

  const finishExit = toast => {
    if (toast.state !== 'exiting') return;
    toast.state = 'dismissed';
    if (toast.exitCleanup) {
      toast.exitCleanup();
      toast.exitCleanup = null;
    }
    if (toast.exitFallback) {
      clearTimeout(toast.exitFallback);
      toast.exitFallback = null;
    }
    const element = toast.element;
    toast.element = null;
    const index = visibleToasts.indexOf(toast);
    if (index >= 0) visibleToasts.splice(index, 1);
    if (element) animateStackChange(() => element.remove(), element);
    promotePendingToasts();
  };

  const beginExit = toast => {
    if (toast.state !== 'visible') return;
    toast.state = 'exiting';
    if (toast.timer) {
      clearTimeout(toast.timer);
      toast.timer = null;
    }
    const element = toast.element;
    if (!element || prefersReducedMotion()) {
      finishExit(toast);
      return;
    }
    const onTransitionEnd = event => {
      if (event.target === element) finishExit(toast);
    };
    toast.exitCleanup = () => element.removeEventListener('transitionend', onTransitionEnd);
    element.addEventListener('transitionend', onTransitionEnd);
    element.classList.add('is-exiting');
    // Fallback for environments where transitionend never fires (hidden
    // documents): finishExit's state guard makes that race harmless.
    toast.exitFallback = setTimeout(() => {
      toast.exitFallback = null;
      finishExit(toast);
    }, ANIMATION_EXIT_FALLBACK_MS);
  };

  const makeToastVisible = toast => {
    toast.state = 'visible';
    const stack = ensureToastStack();
    const element = document.createElement('div');
    element.className = [
      'pixiv-utils-toast',
      toast.success && 'pixiv-utils-toast-success',
      toast.warning && 'pixiv-utils-toast-warning',
      toast.error && 'pixiv-utils-toast-error'
    ].filter(Boolean).join(' ');
    element.textContent = toast.message;
    element.setAttribute('role', 'status');
    element.classList.add('pixiv-utils-toast-enter');
    toast.element = element;
    visibleToasts.push(toast);
    animateStackChange(() => stack.append(element));
    // Flush the enter state before stripping the class; otherwise the
    // transition would have no computed start value (empty-stack inserts).
    element.getBoundingClientRect();
    element.classList.remove('pixiv-utils-toast-enter');
    startExpiration(toast);
  };

  const promotePendingToasts = () => {
    while (visibleToasts.length < MAX_VISIBLE_TOASTS && pendingToasts.length) {
      makeToastVisible(pendingToasts.shift());
    }
  };

  const showToast = (message, options = {}) => {
    const toast = {
      message: String(message),
      success: Boolean(options.success),
      warning: Boolean(options.warning),
      error: Boolean(options.error),
      duration: options.duration === undefined ? TOAST_DEFAULT_DURATION : Number(options.duration),
      state: 'queued',
      element: null,
      timer: null,
      exitFallback: null,
      exitCleanup: null
    };
    pendingToasts.push(toast);
    promotePendingToasts();
  };

  const BOOKMARK_API = {
    illust: {
      cacheKey: 'illust',
      tagSegment: 'illusts',
      kind: 'illust',
      bookmarkTagsUrl: (userId) => `https://www.pixiv.net/ajax/user/${userId}/illusts/bookmark/tags`,
      bookmarkDataUrl: (id) => `https://www.pixiv.net/ajax/illust/${id}/bookmarkData`,
      bookmarkAddPageUrl: (id) => `https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=${id}`
    },
    novel: {
      cacheKey: 'novel',
      tagSegment: 'novels',
      kind: 'novel',
      bookmarkTagsUrl: (userId) => `https://www.pixiv.net/ajax/user/${userId}/novels/bookmark/tags`,
      bookmarkDataUrl: (id) => `https://www.pixiv.net/ajax/novel/${id}/bookmarkData`,
      bookmarkAddPageUrl: (id) => `https://www.pixiv.net/novel/bookmark_add.php?id=${id}`
    }
  };
  const getBookmarkApi = (isNovel) => (isNovel ? BOOKMARK_API.novel : BOOKMARK_API.illust);

  // Session-cached bookmark tags, keyed by work type so novel and illust
  // tags never overwrite each other.
  const bookmarkTagCaches = { illust: null, novel: null };
  const bookmarkTagPromises = { illust: null, novel: null };
  // Tag-count changes applied while a tag list was being fetched. The fetched
  // list predates them, so they are folded in when the request resolves.
  const bookmarkTagInflightDeltas = { illust: [], novel: [] };
  // The fetch a cache write belongs to. A newer fetch supersedes an older one,
  // which must not write the cache when it resolves.
  const bookmarkTagFetchTokens = { illust: null, novel: null };
  const bookmarkStateCache = new SimpleCache(10);

  let settingsMenuCommandId = null;
  let cacheMenuCommandId = null;

  const registerSettingsMenuCommand = () => {
    if (settingsMenuCommandId !== null && typeof GM_unregisterMenuCommand === 'function') {
      GM_unregisterMenuCommand(settingsMenuCommandId);
      settingsMenuCommandId = null;
    }
    settingsMenuCommandId = GM_registerMenuCommand(
      `⚙️ ${tr('action.settings')}`,
      openSettingsPanel
    );
  };

  const registerCacheMenuCommand = () => {
    if (cacheMenuCommandId !== null && typeof GM_unregisterMenuCommand === 'function') {
      GM_unregisterMenuCommand(cacheMenuCommandId);
      cacheMenuCommandId = null;
    }
    cacheMenuCommandId = GM_registerMenuCommand(`🧹 ${tr('action.clearCaches')}`, () => {
      GM_setValue(_PREBUILT_KEY, null);
      for (const key of Object.keys(bookmarkTagCaches)) {
        bookmarkTagCaches[key] = null;
        bookmarkTagPromises[key] = null;
        bookmarkTagInflightDeltas[key] = [];
        // A running request must not write the cache it was cleared from.
        if (bookmarkTagFetchTokens[key]) bookmarkTagFetchTokens[key].superseded = true;
        bookmarkTagFetchTokens[key] = null;
      }
      bookmarkStateCache.clear();
      try { if (typeof PIXIV_DATA_CACHE !== 'undefined') PIXIV_DATA_CACHE.clear(); } catch (_) {}
      showToast(tr('toast.cachesCleared'), { success: true });
    });
  };

  // Drop the cached state of one bookmark so the next read refetches it.
  const invalidateBookmarkState = (isNovel, id) => {
    const api = getBookmarkApi(isNovel);
    bookmarkStateCache.delete(`${api.cacheKey}:${id}`);
  };

  // Drop the cached tag list so the next read refetches it.
  const invalidateBookmarkTagList = isNovel => {
    const key = getBookmarkApi(isNovel).cacheKey;
    bookmarkTagCaches[key] = null;
    bookmarkTagPromises[key] = null;
  };

  // Apply tag-count changes to a tag list. A tag that loses its last item is
  // dropped, because Pixiv removes such tags server-side too. The list is
  // re-sorted the way a freshly fetched one is.
  const applyBookmarkTagDeltas = (tags, deltas) => {
    const counts = new Map(tags.map(entry => [entry.tag, entry.count]));

    for (const { tag, delta } of deltas) {
      const next = (counts.get(tag) ?? 0) + delta;
      if (next > 0) counts.set(tag, next);
      else counts.delete(tag);
    }

    return [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || String(b.tag).localeCompare(String(a.tag)));
  };

  // Follow a committed save in the cached tag list instead of refetching it.
  // The server applies the same change, so the counts move with it: a tag
  // gains an item when it is assigned and loses one when it is unassigned.
  // Tags the user just created get an entry with a count of one.
  const adjustBookmarkTagCounts = (isNovel, deltas) => {
    if (!deltas.length) return;

    const key = getBookmarkApi(isNovel).cacheKey;

    // A request that is already running returns the state from before the
    // change, so it has to be told about the change.
    for (const inflight of bookmarkTagInflightDeltas[key]) {
      for (const delta of deltas) inflight.push(delta);
    }

    const cache = bookmarkTagCaches[key];
    if (cache) bookmarkTagCaches[key] = applyBookmarkTagDeltas(cache, deltas);
  };

  // Fetches a bookmark API endpoint, retrying transient failures. JSON is the
  // default response shape; pass parseResponse for others (bookmark_add.php
  // returns HTML). Every request bypasses the browser cache: Pixiv's responses
  // for these routes can be cached, and stale bookmark state breaks editing.
  const fetchBookmarkApi = async (url, options, errorMessage, parseResponse = async res => {
    const json = await res.json();
    if (json.error) throw new Error(json.message || errorMessage);
    return json;
  }) => {
    let lastError;
    for (let attempt = 1; attempt <= BOOKMARK_API_RETRIES + 1; attempt += 1) {
      try {
        const res = await fetch(url, { ...options, cache: 'no-store' });
        if (!res.ok) throw new Error(errorMessage);
        return await parseResponse(res);
      } catch (error) {
        lastError = error;
        if (attempt <= BOOKMARK_API_RETRIES) {
          logDebug(`Bookmark API request failed (attempt ${attempt}/${BOOKMARK_API_RETRIES + 1}), retrying:`, error);
        }
      }
    }
    throw lastError;
  };

  // Thrown when a bookmark save committed some operations but failed before
  // completing all of them. completedOperations lists what was saved.
  class PartialBookmarkSaveError extends Error {
    constructor (message, completedOperations) {
      super(message);
      this.name = 'PartialBookmarkSaveError';
      this.completedOperations = completedOperations;
    }
  }

  const fetchBookmarkTagsFor = async (isNovel, force = false) => {
    const api = getBookmarkApi(isNovel);
    const key = api.cacheKey;
    if (force) {
      bookmarkTagCaches[key] = null;
      bookmarkTagPromises[key] = null;
    }
    if (bookmarkTagCaches[key]) return bookmarkTagCaches[key];
    if (bookmarkTagPromises[key]) return bookmarkTagPromises[key];
    const token = {};
    // The previous fetch must not write the cache once this one takes over.
    if (bookmarkTagFetchTokens[key]) bookmarkTagFetchTokens[key].superseded = true;
    bookmarkTagFetchTokens[key] = token;
    // Changes committed while this request runs are not part of its response.
    const inflight = [];
    bookmarkTagInflightDeltas[key].push(inflight);
    const promise = (async () => {
      const userId = cachedOwnUserId;
      const url = api.bookmarkTagsUrl(userId);
      const json = await fetchBookmarkApi(url, {
        credentials: 'same-origin',
        headers: { 'x-csrf-token': cachedCsrfToken, 'x-user-id': userId }
      }, tr('editBookmark.loadFailed'));
      const body = json.body || json;
      const collected = [];
      const collect = (arr) => {
        for (const item of (arr || [])) {
          const tag = item.tag ?? item.name ?? item.value;
          const count = item.cnt ?? item.count ?? item.total ?? 0;
          if (tag && String(tag) !== '未分類') collected.push({ tag: String(tag), count: Number(count) || 0 });
        }
      };
      collect(body?.tags?.public);
      collect(body?.tags?.private);
      collect(body?.public);
      collect(body?.private);
      const map = new Map();
      for (const entry of collected) {
        const existing = map.get(entry.tag);
        if (!existing || existing.count < entry.count) map.set(entry.tag, entry);
      }
      const result = [...map.values()].filter(entry => entry.count > 0).sort((a, b) => b.count - a.count || String(b.tag).localeCompare(String(a.tag)));
      const index = bookmarkTagInflightDeltas[key].indexOf(inflight);
      if (index >= 0) bookmarkTagInflightDeltas[key].splice(index, 1);
      if (token.superseded) {
        // A newer fetch took over, so its result is the current one.
        return bookmarkTagPromises[key] ?? result;
      }
      bookmarkTagCaches[key] = inflight.length ? applyBookmarkTagDeltas(result, inflight) : result;
      return bookmarkTagCaches[key];
    })();
    bookmarkTagPromises[key] = promise;
    try {
      return await promise;
    } catch (error) {
      const index = bookmarkTagInflightDeltas[key].indexOf(inflight);
      if (index >= 0) bookmarkTagInflightDeltas[key].splice(index, 1);
      if (bookmarkTagFetchTokens[key] === token) bookmarkTagPromises[key] = null;
      throw error;
    }
  };

  const getBookmarkState = async (id, isNovel) => {
    const api = getBookmarkApi(isNovel);
    const cacheKey = `${api.cacheKey}:${id}`;
    const cached = bookmarkStateCache.get(cacheKey);
    if (cached) return cached;
    const userId = cachedOwnUserId;
    const dataUrl = api.bookmarkDataUrl(id);
    const dataJson = await fetchBookmarkApi(dataUrl, {
      credentials: 'same-origin',
      headers: { 'x-csrf-token': cachedCsrfToken, 'x-user-id': userId }
    }, tr('editBookmark.loadFailed'));
    const body = dataJson.body;
    const isBookmarkable = body?.isBookmarkable ?? true;
    const bookmarkId = body?.bookmarkData?.id || null;
    const isBookmarked = Boolean(bookmarkId);
    let originalTags = [];
    let isPrivate = false;
    if (isBookmarkable !== false && isBookmarked) {
      const pageUrl = api.bookmarkAddPageUrl(id);
      const html = await fetchBookmarkApi(pageUrl, {
        credentials: 'same-origin',
        headers: { 'x-csrf-token': cachedCsrfToken, 'x-user-id': userId }
      }, tr('editBookmark.loadFailed'), async res => res.text());
      const tagPatterns = [
        /name\s*=\s*["']?tag["']?[^>]*value\s*=\s*["']([^"']*)/i,
        /value\s*=\s*["']([^"']*)["'][^>]*name\s*=\s*["']?tag["']?/i
      ];
      let tagValue = null;
      for (const pattern of tagPatterns) {
        const match = html.match(pattern);
        if (match && match[1]) { tagValue = match[1]; break; }
      }
      if (tagValue !== null) originalTags = tagValue.trim().split(/\s+/).filter(Boolean);

      const restrictPatterns = [
        /name\s*=\s*["']?restrict["']?[^>]*value\s*=\s*["']?1["']?[^>]*checked/i,
        /value\s*=\s*["']?1["']?[^>]*name\s*=\s*["']?restrict["']?[^>]*checked/i,
        /name\s*=\s*["']?restrict["']?[^>]*checked[^>]*value\s*=\s*["']?1["']?/i,
        /checked[^>]*name\s*=\s*["']?restrict["']?[^>]*value\s*=\s*["']?1["']?/i
      ];
      isPrivate = restrictPatterns.some(pattern => pattern.test(html));
    }
    const state = { isBookmarkable, bookmarkId, isBookmarked, originalTags, isPrivate };
    bookmarkStateCache.set(cacheKey, state);
    return state;
  };

  const applyBookmarkTags = async (id, isNovel, addedTags, removedTags, isPrivate) => {
    const state = await getBookmarkState(id, isNovel);
    if (state.isBookmarkable === false) throw new Error(tr('editBookmark.saveFailed'));
    const bookmarkId = state.bookmarkId;
    const userId = cachedOwnUserId;
    const headers = { 'x-csrf-token': cachedCsrfToken, 'x-user-id': userId, 'Content-Type': 'application/json' };
    const typeSegment = getBookmarkApi(isNovel).tagSegment;
    const toRemove = removedTags || [];
    const toAdd = addedTags || [];
    // Operations are sequential, not transactional: an earlier mutation stays
    // committed when a later one fails. Track what was saved so partial
    // failures can be reported and the cached counts stay in sync.
    const completedOperations = [];

    const runOperation = async (operation, url, body, deltas = []) => {
      await fetchBookmarkApi(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(body)
      }, tr('editBookmark.saveFailed'));
      completedOperations.push(operation);
      // The server already committed this change, so the item's cached state
      // must not be served again. The cached tag counts follow the change
      // instead of being refetched, and only for the operations that
      // succeeded.
      invalidateBookmarkState(isNovel, id);
      adjustBookmarkTagCounts(isNovel, deltas);
    };

    try {
      if (!bookmarkId) {
        // Not bookmarked yet: create a bookmark (tags included).
        await runOperation('add', `https://www.pixiv.net/ajax/${typeSegment}/bookmarks/add`, {
          [isNovel ? 'novel_id' : 'illust_id']: String(id),
          restrict: isPrivate ? 1 : 0,
          comment: '',
          tags: toAdd
        }, toAdd.map(tag => ({ tag, delta: 1 })));
      } else {
        if (toRemove.length) {
          await runOperation('removeTags', `https://www.pixiv.net/ajax/${typeSegment}/bookmarks/remove_tags`, { removeTags: toRemove, bookmarkIds: [bookmarkId] }, toRemove.map(tag => ({ tag, delta: -1 })));
        }
        if (toAdd.length) {
          await runOperation('addTags', `https://www.pixiv.net/ajax/${typeSegment}/bookmarks/add_tags`, { tags: toAdd, bookmarkIds: [bookmarkId] }, toAdd.map(tag => ({ tag, delta: 1 })));
        }
        const currentPrivate = state.isPrivate === true;
        if (typeof isPrivate === 'boolean' && currentPrivate !== isPrivate) {
          const restrictValue = isPrivate ? 'private' : 'public';
          await runOperation('editRestrict', `https://www.pixiv.net/ajax/${typeSegment}/bookmarks/edit_restrict`, { bookmarkIds: [bookmarkId], bookmarkRestrict: restrictValue });
        }
      }
    } catch (error) {
      if (completedOperations.length > 0) {
        throw new PartialBookmarkSaveError(tr('editBookmark.partialSaveFailed', { error: error.message }), completedOperations);
      }
      throw error;
    }
    return { changed: completedOperations.length > 0, completedOperations };
  };

  const openEditBookmarkPanel = async (id, isNovel) => {
    // A closed panel removes itself on its "close" event. One that lingers
    // must not block the next open, but an open panel must not be duplicated.
    const existing = document.querySelector('.pixiv-utils-edit-bookmark-panel');
    if (existing) {
      if (existing.open) return;
      observedSkipRoots.delete(existing);
      existing.remove();
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'pixiv-utils-alert pixiv-utils-edit-bookmark-panel';
    dialog.setAttribute('aria-modal', 'true');
    const content = document.createElement('div');
    content.className = 'pixiv-utils-alert-content';
    const header = document.createElement('div');
    header.className = 'pixiv-utils-alert-header';
    const title = document.createElement('h2');
    title.textContent = tr('text.TEXT_EDIT_BOOKMARK_TOOLTIP');
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'pixiv-utils-alert-close';
    closeButton.textContent = '✕';
    closeButton.title = tr('action.close');
    closeButton.addEventListener('click', () => dialog.close());
    header.append(title, closeButton);

    const body = document.createElement('div');
    body.className = 'pixiv-utils-alert-message';
    const status = document.createElement('div');
    status.className = 'pixiv-utils-edit-bookmark-status';
    // Message and spinner are siblings so updating the message text never
    // removes the spinner element.
    const statusMessage = document.createElement('span');
    statusMessage.className = 'pixiv-utils-edit-bookmark-status-message';
    const statusSpinner = document.createElement('span');
    statusSpinner.className = 'pixiv-utils-edit-bookmark-spinner';
    statusSpinner.setAttribute('aria-hidden', 'true');
    status.append(statusMessage, statusSpinner);
    const counter = document.createElement('div');
    counter.className = 'pixiv-utils-edit-bookmark-counter';
    const tagsContainer = document.createElement('div');
    tagsContainer.className = 'pixiv-utils-edit-bookmark-tags';
    const createTagButton = document.createElement('a');
    createTagButton.className = 'pixiv-utils-edit-bookmark-create-link';
    createTagButton.role = 'button';
    createTagButton.tabIndex = 0;
    createTagButton.textContent = tr('action.createTag');
    const createTagBox = document.createElement('div');
    createTagBox.className = 'pixiv-utils-edit-bookmark-create';
    createTagBox.style.display = 'none';
    const createTagInput = document.createElement('textarea');
    createTagInput.rows = 1;
    const createTagSave = document.createElement('button');
    createTagSave.type = 'button';
    createTagSave.textContent = tr('action.save');
    const createTagCancel = document.createElement('button');
    createTagCancel.type = 'button';
    createTagCancel.textContent = tr('action.cancel');
    createTagBox.append(createTagInput, createTagSave, createTagCancel);
    const headerRow = document.createElement('div');
    headerRow.className = 'pixiv-utils-edit-bookmark-header-row';
    headerRow.style.display = 'none';
    const headerLeft = document.createElement('div');
    headerLeft.className = 'pixiv-utils-edit-bookmark-header-left';
    const sortToggleButton = document.createElement('button');
    sortToggleButton.type = 'button';
    let sortReversed = GM_getValue('PREF_EDIT_BOOKMARK_SORT_REVERSED', false);
    sortToggleButton.className = 'pixiv-utils-edit-bookmark-sort-toggle';
    sortToggleButton.textContent = sortReversed ? '↑' : '↓';
    sortToggleButton.title = tr('action.sort');
    sortToggleButton.disabled = true;
    sortToggleButton.setAttribute('disabled', '');
    sortToggleButton.addEventListener('click', () => {
      sortReversed = !sortReversed;
      GM_setValue('PREF_EDIT_BOOKMARK_SORT_REVERSED', sortReversed);
      sortToggleButton.textContent = sortReversed ? '↑' : '↓';
      renderTags(tags, tagsEnabled);
    });
    headerLeft.append(counter, sortToggleButton);
    headerRow.append(headerLeft, createTagButton);
    tagsContainer.append(createTagBox);
    body.append(headerRow, status, tagsContainer);

    const actions = document.createElement('div');
    actions.className = 'pixiv-utils-alert-actions';
    const refreshButton = document.createElement('button');
    refreshButton.type = 'button';
    refreshButton.className = 'pixiv-utils-reload-button';
    // Same overlay-spinner pattern as the apply button: the label keeps its
    // space while loading so the button never resizes.
    const refreshButtonLabel = document.createElement('span');
    refreshButtonLabel.className = 'pixiv-utils-reload-button-label';
    refreshButtonLabel.textContent = tr('action.refresh');
    const refreshButtonSpinner = document.createElement('span');
    refreshButtonSpinner.className = 'pixiv-utils-edit-bookmark-spinner';
    refreshButtonSpinner.setAttribute('aria-hidden', 'true');
    refreshButton.append(refreshButtonLabel, refreshButtonSpinner);
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'pixiv-utils-alert-cancel';
    cancelButton.textContent = tr('action.cancel');
    const privacyContainer = document.createElement('div');
    privacyContainer.className = 'pixiv-utils-edit-bookmark-privacy';
    privacyContainer.style.display = 'none';
    const privacyGroup = document.createElement('div');
    privacyGroup.className = 'pixiv-utils-edit-bookmark-segment-group';
    const publicRadio = document.createElement('input');
    publicRadio.type = 'radio';
    publicRadio.name = 'pixiv_utils_bookmark_privacy';
    publicRadio.value = 'public';
    publicRadio.checked = true;
    const publicLabel = document.createElement('label');
    publicLabel.className = 'pixiv-utils-edit-bookmark-segment';
    publicLabel.append(publicRadio, document.createTextNode(tr('editBookmark.public')));
    const privateRadio = document.createElement('input');
    privateRadio.type = 'radio';
    privateRadio.name = 'pixiv_utils_bookmark_privacy';
    privateRadio.value = 'private';
    publicRadio.disabled = true;
    privateRadio.disabled = true;
    const privateLabel = document.createElement('label');
    privateLabel.className = 'pixiv-utils-edit-bookmark-segment';
    privateLabel.append(privateRadio, document.createTextNode(tr('editBookmark.private')));
    privacyGroup.append(publicLabel, privateLabel);
    privacyContainer.append(privacyGroup);
    body.append(privacyContainer);

    const applyButton = document.createElement('button');
    applyButton.type = 'button';
    applyButton.className = 'pixiv-utils-alert-ok pixiv-utils-edit-bookmark-apply';
    // The label keeps occupying its space while saving (visibility instead of
    // removal) and the spinner overlays the button, so the button never
    // resizes even though its initial size depends on locale and font.
    const applyButtonLabel = document.createElement('span');
    applyButtonLabel.className = 'pixiv-utils-edit-bookmark-apply-label';
    applyButtonLabel.textContent = tr('action.save');
    const applyButtonSpinner = document.createElement('span');
    applyButtonSpinner.className = 'pixiv-utils-edit-bookmark-spinner';
    applyButtonSpinner.setAttribute('aria-hidden', 'true');
    applyButton.append(applyButtonLabel, applyButtonSpinner);
    applyButton.disabled = true;
    actions.append(refreshButton, cancelButton, applyButton);

    const setButtonLoading = (button, loading) => {
      button.classList.toggle('is-loading', loading);
    };
    const setStatusLoading = loading => {
      status.classList.toggle('is-loading', loading);
    };
    content.append(header, body, actions);
    dialog.append(content);
    // Keep the image observer from scanning this panel's nodes (see
    // isObservedSkipNode); cleared when the dialog is removed on close.
    observedSkipRoots.add(dialog);
    (document.body || document.documentElement).append(dialog);

    const selected = new Set();
    const newlyCreated = new Set();
    let tagsEnabled = false;
    let bookmarkDataReady = false;
    const updateCounter = () => {
      counter.textContent = `${selected.size}/10`;
      createTagButton.disabled = !bookmarkDataReady || selected.size >= 10;
      if (createTagButton.disabled) createTagButton.setAttribute('disabled', '');
      else createTagButton.removeAttribute('disabled');
      const checkboxes = tagsContainer.querySelectorAll('input[type="checkbox"]');
      checkboxes.forEach(cb => {
        if (!tagsEnabled) {
          cb.disabled = true;
          return;
        }
        if (selected.has(cb.value)) {
          cb.disabled = false;
        } else {
          cb.disabled = selected.size >= 10;
        }
      });
    };
    const createTagLabel = (entry, enabled) => {
      const label = document.createElement('label');
      label.className = 'pixiv-utils-edit-bookmark-tag';
      const text = document.createElement('span');
      text.textContent = `#${entry.tag}`;
      const count = document.createElement('span');
      count.className = 'pixiv-utils-edit-bookmark-tag-count';
      count.textContent = String(entry.count ?? 0);
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = entry.tag;
      checkbox.checked = selected.has(entry.tag);
      checkbox.disabled = !enabled;
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          if (selected.size >= 10) {
            checkbox.checked = false;
            return;
          }
          selected.add(entry.tag);
        } else {
          selected.delete(entry.tag);
        }
        updateCounter();
      });
      label.append(text, count, checkbox);
      return label;
    };
    const renderTags = (tags, enabled = true) => {
      setStatusLoading(false);
      tagsEnabled = enabled;
      const ordered = [...tags].sort((a, b) => {
        const aAssigned = originalBookmarkTags.includes(a.tag);
        const bAssigned = originalBookmarkTags.includes(b.tag);
        const aNew = newlyCreated.has(a.tag);
        const bNew = newlyCreated.has(b.tag);
        const aGroup = aNew ? 2 : (aAssigned ? 0 : 1);
        const bGroup = bNew ? 2 : (bAssigned ? 0 : 1);
        if (aGroup !== bGroup) return aGroup - bGroup;
        if (aNew && bNew) return 0;
        const base = b.count - a.count || String(b.tag).localeCompare(String(a.tag));
        return sortReversed ? -base : base;
      });
      tagsContainer.replaceChildren();
      statusMessage.textContent = tags.length ? '' : tr('editBookmark.noTags');
      for (const entry of ordered) {
        tagsContainer.append(createTagLabel(entry, enabled));
      }
      tagsContainer.append(createTagBox);
      updateCounter();
    };

    let tags = [];
    let originalBookmarkTags = [];
    const load = async (force = false) => {
      applyButton.disabled = true;
      refreshButton.disabled = true;
      if (!force) {
        setStatusLoading(true);
        headerRow.style.display = 'none';
        privacyContainer.style.display = 'none';
      }
      publicRadio.disabled = true;
      privateRadio.disabled = true;
      bookmarkDataReady = false;
      tagsEnabled = false;
      updateCounter();
      sortToggleButton.disabled = true;
      sortToggleButton.setAttribute('disabled', '');
      try {
        // Copy the list: the panel adds the item's own tags to its own view
        // and must not write into the shared cache.
        tags = [...await fetchBookmarkTagsFor(isNovel, force)];
        renderTags(tags, false);
        headerRow.style.display = '';
        privacyContainer.style.display = '';
        // Fetch current assigned tags from bookmark_add.php (bounded LRU cache).
        // The status spinner cleared once the tags rendered, so the reload
        // button spinner marks this second fetch phase.
        setButtonLoading(refreshButton, true);
        const state = await getBookmarkState(id, isNovel).finally(() => {
          setButtonLoading(refreshButton, false);
        });
        if (state.isBookmarkable === false) {
          statusMessage.textContent = tr('editBookmark.saveFailed');
          applyButton.disabled = true;
          refreshButton.disabled = false;
          return false;
        }
        let originalTags = Array.isArray(state.originalTags) ? state.originalTags : [];
        if (state.isBookmarked) {
          privateRadio.checked = state.isPrivate;
          publicRadio.checked = !state.isPrivate;
        } else {
          privateRadio.checked = false;
          publicRadio.checked = true;
        }
        originalTags = [...new Set(originalTags)];
        selected.clear();
        for (const tag of originalTags) {
          if (tag && tag !== '未分類') selected.add(tag);
          if (!tags.some(e => e.tag === tag) && tag && tag !== '未分類') {
            tags.push({ tag, count: 1 });
          }
        }
        // store original tags for diff
        originalBookmarkTags = [...new Set(originalTags.filter(tag => tag && tag !== '未分類'))];
        bookmarkDataReady = true;
        renderTags(tags, true);
        headerRow.style.display = '';
        privacyContainer.style.display = '';
        publicRadio.disabled = false;
        privateRadio.disabled = false;
        sortToggleButton.disabled = false;
        sortToggleButton.removeAttribute('disabled');
        applyButton.disabled = false;
        return true;
      } catch (error) {
        setStatusLoading(false);
        statusMessage.textContent = error?.message || tr('editBookmark.loadFailed');
        applyButton.disabled = true;
        return false;
      } finally {
        refreshButton.disabled = false;
      }
    };

    refreshButton.addEventListener('click', () => {
      // A manual refresh asks the server for everything again, including the
      // tag list the saves have been keeping in sync.
      invalidateBookmarkState(isNovel, id);
      invalidateBookmarkTagList(isNovel);
      setButtonLoading(refreshButton, true);
      load(true).finally(() => {
        setButtonLoading(refreshButton, false);
      });
    });
    cancelButton.addEventListener('click', () => dialog.close());
    applyButton.addEventListener('click', async () => {
      applyButton.disabled = true;
      setButtonLoading(applyButton, true);
      try {
        const selectedTags = [...selected];
        const selectedPrivate = privateRadio.checked;
        const added = selectedTags.filter(tag => !originalBookmarkTags.includes(tag));
        const removed = originalBookmarkTags.filter(tag => !selectedTags.includes(tag));
        const result = await applyBookmarkTags(id, isNovel, added, removed, selectedPrivate);
        if (result.changed) {
          showToast(tr('toast.bookmarkUpdated'), { success: true });
        }
        dialog.close();
      } catch (error) {
        if (error instanceof PartialBookmarkSaveError) {
          // Earlier operations were already committed, so refresh the item's
          // own state from the server instead of showing stale selections, and
          // keep the panel open. The tag list is not refetched: the saved
          // operations already moved its counts. Only a fully successful save
          // closes the dialog.
          logDebug('Bookmark save partially failed. Completed operations:', error.completedOperations);
          await load(false);
          showAlert(error.message);
        } else {
          showAlert(error?.message || tr('editBookmark.saveFailed'));
        }
      } finally {
        applyButton.disabled = false;
        setButtonLoading(applyButton, false);
      }
    });
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      dialog.close();
    });
    const closeOnNavigate = () => dialog.close();
    window.addEventListener('detectnavigate', closeOnNavigate);
    dialog.addEventListener('close', () => {
      window.removeEventListener('detectnavigate', closeOnNavigate);
      observedSkipRoots.delete(dialog);
      // Toasts shown while the dialog was open live inside it (top layer);
      // move the stack back to the page before the dialog goes away.
      rehomeToastStack();
      dialog.remove();
    });
    createTagButton.addEventListener('click', (event) => {
      event.preventDefault();
      if (createTagButton.disabled) return;
      createTagButton.style.display = 'none';
      createTagBox.style.display = 'flex';
      createTagInput.focus();
    });
    createTagCancel.addEventListener('click', () => {
      createTagBox.style.display = 'none';
      createTagButton.style.display = '';
      createTagInput.value = '';
    });
    createTagSave.addEventListener('click', () => {
      const newTag = createTagInput.value.trim();
      if (!newTag) return;
      const existing = tags.find(e => e.tag === newTag);
      if (existing) {
        // Reuse the existing entry instead of creating a duplicate checkbox.
        if (selected.size < 10) selected.add(newTag);
        const existingCheckbox = [...tagsContainer.querySelectorAll('.pixiv-utils-edit-bookmark-tag input[type="checkbox"]')]
          .find(cb => cb.value === newTag);
        if (existingCheckbox) existingCheckbox.checked = selected.has(newTag);
        createTagBox.style.display = 'none';
        createTagButton.style.display = '';
        createTagInput.value = '';
        updateCounter();
        return;
      }
      const tagData = { tag: newTag, count: 0 };
      tags.push(tagData);
      newlyCreated.add(newTag);
      if (selected.size < 10) selected.add(newTag);
      const label = createTagLabel(tagData, true);
      tagsContainer.insertBefore(label, createTagBox);
      if (tags.length) statusMessage.textContent = '';
      createTagBox.style.display = 'none';
      createTagButton.style.display = '';
      createTagInput.value = '';
      updateCounter();
    });
    dialog.showModal();

    await load(false);
  };

  const editBookmarkHref = (id, isNovel) => isNovel
    ? `https://www.pixiv.net/novel/bookmark_add.php?id=${id}`
    : `https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=${id}`;

  const editBookmarkButton = (id, isNovel = false) => {
    const buttonContainer = document.createElement('div');
    buttonContainer.className = 'pixiv_utils_edit_bookmark_container';
    if (isNovel) buttonContainer.dataset.pixiv_utils_edit_bookmark_novel = 'true';

    const button = document.createElement('a');
    button.className = 'pixiv_utils_edit_bookmark';
    button.textContent = CONFIG.TEXT_EDIT_BOOKMARK;

    if (CONFIG.TEXT_EDIT_BOOKMARK_TOOLTIP) {
      button.title = CONFIG.TEXT_EDIT_BOOKMARK_TOOLTIP;
    }

    button.href = editBookmarkHref(id, isNovel);

    if (CONFIG.ENABLE_FANCY_EDIT_BOOKMARK) {
      button.addEventListener('click', event => {
        event.preventDefault();
        openEditBookmarkPanel(id, isNovel);
      });
    }

    buttonContainer.append(button);
    return buttonContainer;
  };

  const hasEditBookmarkButton = (controls, id, isNovel) => {
    const button = controls?.querySelector('.pixiv_utils_edit_bookmark_container .pixiv_utils_edit_bookmark');
    return Boolean(button?.isConnected && controls.contains(button) &&
      button.href === editBookmarkHref(id, isNovel));
  };

  const ensureEditBookmarkButton = (
    controls,
    id,
    isNovel,
    placement = 'prepend',
    before = null
  ) => {
    const existing = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    if (!CONFIG.ENABLE_EDIT_BOOKMARK) {
      existing?.remove();
      return false;
    }
    if (hasEditBookmarkButton(controls, id, isNovel)) return false;
    existing?.remove();
    const created = editBookmarkButton(id, isNovel);
    if (before?.parentElement === controls) before.before(created);
    else if (placement === 'beforeLast' && controls.lastChild) controls.lastChild.before(created);
    else if (placement === 'append') controls.append(created);
    else controls.prepend(created);
    return true;
  };

  // Ordered by priority.
  const ITEM_SOURCES = [
    { selector: 'a[href*="artworks/"]', regex: /artworks\/(\d+)/, type: 'illust' },
    { selector: 'a[href*="illust_id="]', regex: /illust_id=(\d+)/, type: 'illust' },
    { selector: 'a[href*="novel/show.php?id="]', regex: /novel\/show\.php\?id=(\d+)/, type: 'novel' },
    { selector: 'a[href*="novel/series/"]', regex: /novel\/series\/(\d+)/, type: 'novel' },
    { selector: 'a[href*="collections/"]', regex: /collections\/(\d+)/, type: 'collections' }
  ];

  const findItemSource = element => {
    for (const source of ITEM_SOURCES) {
      const node = element.querySelector(source.selector);
      if (!node) continue;

      const match = node.href.match(source.regex);
      return {
        id: match?.[1] ?? null,
        type: source.type
      };
    }
    return null;
  };

  const getToggleBookmarkedMode = element => {
    const section = element.closest('[data-pixiv_utils_toggle_bookmarked_section]');
    return section ? Number(section.dataset.pixiv_utils_toggle_bookmarked_mode) : null;
  };

  const setToggleBookmarkedMode = (section, imagesContainer, mode) => {
    section.dataset.pixiv_utils_toggle_bookmarked_mode = mode;
    imagesContainer.dataset.pixiv_utils_toggle_bookmarked_mode = mode;
  };

  const MUST_COMPUTE_BOOKMARK_BUTTONS = normalizeSelectorList(/*css*/`
    button:not([aria-haspopup="true"]) > svg:not(.bi):not([class*="text-\\["]):has(path),
    a[href*="bookmark_add.php"] > svg:has(path)
  `);

  const isImageBookmarked = element => {
    const hasBookmarkedClass = Boolean(element.querySelector(CONFIG.SELECTORS_IMAGE_BOOKMARKED));
    if (!hasBookmarkedClass) {
      const bookmarkButton = element.querySelector(MUST_COMPUTE_BOOKMARK_BUTTONS);
      if (bookmarkButton) {
        return window.getComputedStyle(bookmarkButton).getPropertyValue('color') === 'rgb(255, 64, 96)';
      }
    }
    return hasBookmarkedClass;
  };

  // Pixiv exposes the artist on different props in Vue and React views. Reuse
  // these fields for the artist label and for user-ID blocking. Never convert
  // string IDs to Number (large IDs and leading zeroes must be preserved).
  const pixivUserIdString = value => {
    if (typeof value === 'string') return /^[0-9]+$/.test(value) ? value : null;
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : null;
  };

  const readArtistMetadata = (source, target) => {
    if (!source || typeof source !== 'object') return;
    const user = source.author_details || source.user || source.author;
    const id = pixivUserIdString(source.userId ?? source.user_id ??
      user?.userId ?? user?.user_id ?? user?.id);
    const name = source.userName ?? source.user_name ??
      user?.userName ?? user?.user_name ?? user?.name;
    if (target.userId === null && id !== null) target.userId = id;
    if (target.userName === null && typeof name === 'string' && name) target.userName = name;
  };

  // Live React cards carry the artwork object on a fiber near the card element
  // (verified on bookmark, home, ranking, profile, search, novel, following
  // collections and the expanded view). It is always either the component's
  // own props or a value under one of a few known prop keys, and React
  // children are transparent: a card may hand the artwork down to a child
  // instead of holding it. So the shape is described by two rules instead of
  // one rule per place the data was ever seen.
  const REACT_SOURCE_KEYS = [
    'thumbnail',
    'rawThumbnail',
    'content',
    'work',
    'collection',
    'item',
    'illustDetails',
    'workData',
    'novelDetails'
  ];

  const reactSourceIdentity = source =>
    source?.id ?? source?.illust_id ?? source?.workId ?? null;

  const reactSourceType = source =>
    source?.type ?? source?.workType ?? source?.work_type ??
    source?.kind ?? source?.illust_type ?? source?.illustType ?? null;

  // A value under a known key is a dedicated data object, so an identity is
  // enough to accept it.
  const isReactArtworkValue = value =>
    Boolean(value) && typeof value === 'object' && reactSourceIdentity(value) !== null;

  // A props object is a container, so it needs more evidence before it can be
  // taken for the artwork itself: the expanded view passes the illust object
  // straight through, and unrelated props carry neither a tag list nor a work
  // type. Pixiv's novel cards use the workId/workType pair instead of a tag
  // list, so that pairing counts as evidence too, but only when it carries
  // actual artwork metadata. Mobile discovery/ranking cards otherwise expose
  // a bare { workId, workType } child that would shadow the full item object
  // on an ancestor fiber.
  const hasReactArtworkMetadata = props =>
    props.title != null || Array.isArray(props.tags) ||
    props.userId != null || props.user_id != null ||
    props.userName != null || props.user_name != null ||
    props.author_details != null || props.author != null ||
    props.aiType != null || props.ai_type != null ||
    props.upload_timestamp != null || props.illust_upload_timestamp != null ||
    props.createDate != null;

  const isReactArtworkProps = props =>
    reactSourceIdentity(props) !== null &&
    (Array.isArray(props.tags)
      ? ['illust', 'novel', 'manga', 'collection', 'collections', 0, 1, 2, '0', '1', '2']
          .includes(reactSourceType(props))
      : props.workId != null && props.workType != null && hasReactArtworkMetadata(props));

  const reactPropsTree = (props, depth) => {
    const tree = [];

    const collect = (object, remaining) => {
      if (tree.length >= REACT_PROPS_TREE_LIMIT) return;
      if (!object || typeof object !== 'object' || remaining <= 0) return;

      tree.push(object);

      const children = object.children;
      const list = Array.isArray(children) ? children : children ? [children] : [];

      for (const child of list) collect(child?.props, remaining - 1);
    };

    collect(props, depth);

    return tree;
  };

  const reactPixivDataSource = props => {
    for (const object of reactPropsTree(props, REACT_PROPS_TREE_DEPTH)) {
      // The props object itself can be the artwork.
      if (isReactArtworkProps(object)) return object;

      // A value under a known key is the artwork when it carries an identity;
      // some legacy ranking content values instead carry it in a thumbnail.
      for (const key of REACT_SOURCE_KEYS) {
        const value = object[key];
        if (isReactArtworkValue(value)) {
          if (key === 'workData' && !Array.isArray(value.tags) && Array.isArray(object.tags)) {
            return { ...value, tags: object.tags };
          }
          return value;
        }

        for (const thumbnail of value?.thumbnails ?? []) {
          if (isReactArtworkValue(thumbnail)) return thumbnail;
        }
      }
    }

    return null;
  };

  // The card's own fiber subtree usually carries the source within a few
  // levels, but collection grid tiles keep the complete thumbnail nine levels
  // down behind layout/context wrappers. Home's collection cards instead carry
  // it up to three ancestor levels up. Down takes priority: descendant metadata
  // identifies the artwork's artist more reliably than ancestors.
  const findReactPixivSource = element => {
    const fiberKey = Object.keys(element).find(key => key.startsWith('__reactFiber'));
    if (!fiberKey) return null;

    const MAX_STEPS = 10;
    let fiber = element[fiberKey];
    let steps = 0;

    while (fiber && steps < MAX_STEPS) {
      const source = reactPixivDataSource(fiber.memoizedProps);
      if (source) return source;
      fiber = fiber.child;
      steps += 1;
    }

    const MAX_UP_STEPS = 3;
    let ancestor = element[fiberKey].return;
    let up = 0;

    while (ancestor && up < MAX_UP_STEPS) {
      const source = reactPixivDataSource(ancestor.memoizedProps);
      if (source) return source;
      ancestor = ancestor.return;
      up += 1;
    }
    return null;
  };

  const extractArtistMetadata = element => {
    const artist = { userId: null, userName: null };
    if (element.__vue__) {
      readArtistMetadata(element.__vue__._props?.item, artist);
      readArtistMetadata(element.__vue__._props?.illustDetails, artist);
    } else {
      readArtistMetadata(findReactPixivSource(element), artist);
    }
    return artist;
  };

  const readVuePixivData = (source, data, detailsLoaded) => {
    readArtistMetadata(source, data);

    const isNovel = source.novelId || source.work_type === 'novel' ||
      source.readingTime || source.wordCount;
    const id = isNovel ? (source.novelId ?? source.id) : source.id;
    data.id = id == null ? null : String(id);
    if (isNovel) data.type = 'novel';
    if (source.title != null) data.title = source.title;
    if (!detailsLoaded) return;

    const ai = source.ai_type ?? source.aiType;
    data.ai = ai == null ? null : ai === 2;
    data.tags = source.tags ?? null;
    if (Number.isFinite(source.upload_timestamp)) {
      data.createDate = formatArtworkDate(source.upload_timestamp * 1000);
    }
  };

  const normalizePixivWorkType = type => {
    // Ranking cards expose the legacy numeric illust_type (0/1 = illust/manga,
    // 2 = novel) instead of a string.
    if (type === 'novel' || type === 2 || type === '2') return 'novel';
    if (type === 'collection' || type === 'collections') return 'collections';
    return 'illust';
  };

  const resolvePixivWorkType = source => {
    const workType = source?.workType ?? source?.work_type;
    if (workType !== undefined && workType !== null) {
      return normalizePixivWorkType(workType);
    }
    if (source?.kind !== undefined && source.kind !== null) {
      return normalizePixivWorkType(source.kind);
    }
    if (source?.novelId != null || source?.novel_id != null ||
      source?.readingTime != null || source?.wordCount != null ||
      source?.textCount != null) return 'novel';
    if (source?.type !== undefined && source.type !== null) {
      const type = source.type;
      if (typeof type === 'number' || /^\d+$/.test(String(type))) return 'illust';
      return normalizePixivWorkType(type);
    }
    // Modern Pixiv artwork objects use camelCase illustType: 0 illust,
    // 1 manga, 2 ugoira. Legacy ranking content uses snake_case illust_type.
    if (source?.illustType !== undefined && source.illustType !== null) {
      const isUgoira = source.illustType === 2 || source.illustType === '2';
      return normalizePixivWorkType(isUgoira ? 'illust' : source.illustType);
    }
    return normalizePixivWorkType(source?.illust_type);
  };

  const extractImagePixivData = async element => {
    const data = {
      id: null,
      title: null,
      ai: null,
      type: 'illust',
      tags: null,
      createDate: null,
      userId: null,
      userName: null
    };

    if (element.__vue__) {
      for (const key of ['item', 'illustDetails']) {
        const source = element.__vue__._props?.[key];
        if (!source) continue;

        const itemNotLoaded = key === 'item' && source.notLoaded;
        readVuePixivData(source, data, !itemNotLoaded);

        const cacheKey = data.id == null ? null : `${data.type}:${data.id}`;
        const cached = cacheKey ? PIXIV_DATA_CACHE.get(cacheKey) : undefined;
        if (cached) return cached;

        if (itemNotLoaded) {
          // Pixiv replaces the placeholder _props.item with a new loaded object
          // instead of mutating it, so re-read the live prop on every check and
          // use that object (the captured one can stay notLoaded forever).
          const loaded = await waitFor(() => {
            const current = element.__vue__?._props?.[key];
            return current && !current.notLoaded ? current : null;
          }, element);
          if (!loaded) break;
          readVuePixivData(loaded, data, true);
        }
      }
    } else {
      const source = findReactPixivSource(element);

      if (source) {
        const id = source.id ?? source.illust_id ?? source.workId;
        const type = resolvePixivWorkType(source);
        const cached = id == null ? null : PIXIV_DATA_CACHE.get(`${type}:${id}`);
        if (cached) {
          Object.assign(data, cached);
          return data;
        }

        readArtistMetadata(source, data);
        if (id != null) data.id = String(id);
        if (source.title != null) data.title = source.title;
        const ai = source.aiType ?? source.ai_type;
        data.ai = ai == null ? null : ai === 2;
        data.type = type;
        data.tags = source.tags ?? null;

        const timestamp = source.illust_upload_timestamp ?? source.upload_timestamp;
        const date = Number.isFinite(timestamp) ? (timestamp * 1000) : source.createDate;
        if (date !== undefined) data.createDate = formatArtworkDate(date);
      }
    }

    if (!Array.isArray(data.tags)) data.tags = [];

    data.tags = data.tags
      .map(tag => typeof tag === 'string' ? tag : tag?.name)
      .filter(tag => typeof tag === 'string');

    return data;
  };

  // Coalesce simultaneous reads from the same source element. Pixiv can recycle
  // cards, so only complete results are retained in the bounded ID cache.
  // Extraction checks this cache as soon as it identifies an artwork ID/type.
  const PIXIV_DATA_CACHE = new SimpleCache(300);
  const pendingPixivData = new WeakMap();

  const getImagePixivData = async element => {
    let task = pendingPixivData.get(element);
    if (task) return task;

    task = (async () => {
      const data = await extractImagePixivData(element);
      data.complete = Array.isArray(data.tags) && data.ai !== null &&
        (!PIXIV_BLOCKED_USERS_SET.size || data.userId !== null);
      const cacheKey = data.id == null ? null : `${data.type}:${data.id}`;
      if (cacheKey && data.complete) PIXIV_DATA_CACHE.set(cacheKey, data);
      return data;
    })();
    pendingPixivData.set(element, task);
    try {
      return await task;
    } finally {
      if (pendingPixivData.get(element) === task) pendingPixivData.delete(element);
    }
  };

  const getImageData = async (element, fallbackElement = element) => {
    const pixivData = await getImagePixivData(element);
    const needsFallback = pixivData.id == null || pixivData.id === '';
    const fallback = needsFallback ? findItemSource(fallbackElement) : null;
    const id = needsFallback ? fallback?.id ?? null : pixivData.id;
    const type = normalizePixivWorkType(needsFallback ? fallback?.type : pixivData.type);

    pixivData.id = id;
    pixivData.type = type;

    return {
      pixivData,
      data: {
        id,
        type,
        novel: type === 'novel',
        collections: type === 'collections'
      }
    };
  };

  // Structured tooltip details belong to an artwork element, not a global string.
  // WeakMap entries naturally expire when Pixiv drops a recycled grid element.
  const floatingTooltipDetails = new WeakMap();
  // Bound when the shared Floating UI tooltip is initialized.
  let syncActiveFloatingTooltip = () => {};

  const createTooltipFooter = (heading, body) => ({ heading, body });

  // Cache moderation results on the pixiv data object itself, so they are retained
  // alongside the cached pixiv data (and reused across elements for the same artwork).
  // Per-element bypass conditions (own profile, bookmarked, highlighted) are NOT part
  // of this cached result; they are evaluated separately in evaluateArtworkModeration.
  const getImageModeration = pixivData => {
    if (pixivData && pixivData.moderation) {
      return pixivData.moderation;
    }
    const highlightOpts = PIXIV_HIGHLIGHTED_TAGS_VALIDATED
      ? isImageHighlightedByData(pixivData)
      : false;
    const moderation = {
      highlightOpts,
      blockOpts: PIXIV_BLOCKED_TAGS_VALIDATED
        ? isImageBlockedByData(pixivData, {
          highlightBypass: CONFIG.PIXIV_HIGHLIGHTED_BYPASS_BLOCK && Boolean(highlightOpts)
        })
        : false
    };
    if (pixivData) pixivData.moderation = moderation;
    return moderation;
  };

  // Share filtering decisions between standard cards, multi-view and expanded
  // view; presentation and actual blocking remain view-specific.
  const evaluateArtworkModeration = (pixivData, { isOwnProfile = false, bookmarked = false } = {}) => {
    const moderation = getImageModeration(pixivData);
    const skipReason = moderation.blockOpts
      ? getImageBlockSkipReason({
        isOwnProfile,
        bookmarked,
        highlighted: CONFIG.PIXIV_HIGHLIGHTED_BYPASS_BLOCK &&
          moderation.highlightOpts &&
          !moderation.blockOpts.blockHighlighted
      })
      : [];
    return { pixivData, moderation, skipReason };
  };

  const setModerationTooltip = (target, evaluation, blocked = false) => {
    const { highlightOpts, blockOpts } = evaluation.moderation;
    const footer = [];
    if (highlightOpts) footer.push({ heading: tr('tooltip.highlightedBy'), body: highlightOpts.hint });
    if (blockOpts) {
      footer.push({
        heading: tr(blocked ? 'tooltip.blockedBy' : 'tooltip.blockableBy'),
        body: blockOpts.hint
      });
    }
    const skipReason = blocked ? [] : evaluation.skipReason || [];
    if (skipReason.length) {
      footer.push({
        heading: tr('tooltip.skippedDueTo'),
        body: skipReason.join('\n')
      });
    }

    setImageTitle(target, {
      pixivData: evaluation.pixivData,
      moderation: blocked ? { ...evaluation.moderation, actuallyBlocked: true } : evaluation.moderation,
      footer
    });
  };

  const createImageTooltipDetails = ({ pixivData = {}, footer, moderation = {} }) => {
    const sections = !footer
      ? []
      : Array.isArray(footer)
        ? footer.filter(section => section?.body)
        : [{ heading: '', body: String(footer).trim() }];
    const tags = Array.isArray(pixivData.tags) ? pixivData.tags : [];
    const identity = [pixivData.id, pixivData.type].filter(Boolean).join(' · ');
    // With no tags, date or AI status, the title alone would hide which work the
    // tooltip belongs to. Keep the ID/type visible directly below it.
    const titleOnly = Boolean(pixivData.title) && tags.length === 0 &&
      !pixivData.createDate && pixivData.ai == null;
    const details = {
      title: pixivData.title || identity,
      identity: titleOnly ? identity : '',
      ai: Boolean(pixivData.ai),
      tags,
      date: pixivData.createDate || '',
      footer: sections,
      highlightedTagColors: moderation.highlightOpts?.tagColors || new Map(),
      blockedTags: new Set(moderation.blockOpts?.blockedTags || []),
      aiBlockable: Boolean(moderation.blockOpts?.blockedAI),
      actuallyBlocked: Boolean(moderation.actuallyBlocked)
    };
    const lines = [];
    if (details.title) lines.push(details.title);
    if (details.identity) lines.push(details.identity);
    if (details.ai) lines.push(tr('tooltip.aiGenerated'));
    if (tags.length) lines.push(tags.join(', '));
    if (details.date) lines.push(details.date);
    for (const section of sections) {
      if (section.heading) lines.push(section.heading);
      if (section.body) lines.push(section.body);
    }
    return { ...details, plainText: lines.join('\n').trim() };
  };

  // Use textContent and DOM nodes instead of innerHTML: titles and tags come
  // from untrusted Pixiv artwork metadata and must never be interpreted as HTML.
  const renderImageTooltip = (container, target) => {
    const details = floatingTooltipDetails.get(target);
    if (!details) {
      container.textContent = target.dataset.pixiv_utils_tooltip || '';
      return;
    }
    const nodes = [];
    const textRow = (tag, className, text) => {
      const node = document.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    if (details.title) {
      nodes.push(textRow('strong', 'pixiv-utils-tooltip-title', details.title));
    }
    if (details.identity) {
      nodes.push(textRow('div', 'pixiv-utils-tooltip-meta', details.identity));
    }
    if (details.ai) {
      const state = details.actuallyBlocked && details.aiBlockable
        ? 'blocked'
        : details.aiBlockable ? 'blockable' : 'neutral';
      const ai = textRow('span', 'pixiv-utils-tooltip-ai', tr('tooltip.aiGenerated'));
      ai.dataset.state = state;
      const row = document.createElement('div');
      row.className = 'pixiv-utils-tooltip-ai-row';
      row.append(ai);
      nodes.push(row);
    }
    if (details.tags.length) {
      const list = document.createElement('div');
      list.className = 'pixiv-utils-tooltip-tags';
      for (const [index, tag] of details.tags.entries()) {
        if (index) list.append(textRow('span', 'pixiv-utils-tooltip-tag-separator', ', '));
        const highlighted = details.highlightedTagColors.has(tag);
        const blocked = details.blockedTags.has(tag);
        if (!highlighted && !blocked) {
          list.append(document.createTextNode(tag));
          continue;
        }
        const node = textRow('span', 'pixiv-utils-tooltip-tag', tag);
        node.dataset.match = highlighted && blocked ? 'both' : blocked ? 'blocked' : 'highlighted';
        if (highlighted) {
          const color = details.highlightedTagColors.get(tag);
          if (typeof color === 'string' && CSS.supports('color', color)) {
            node.style.setProperty('--pixiv-utils-tooltip-tag-color', color);
          }
        }
        list.append(node);
      }
      nodes.push(list);
    }
    if (details.date) nodes.push(textRow('div', 'pixiv-utils-tooltip-date', details.date));
    if (details.footer.length) {
      const footer = document.createElement('div');
      footer.className = 'pixiv-utils-tooltip-footer';
      for (const section of details.footer) {
        const row = document.createElement('div');
        row.className = 'pixiv-utils-tooltip-footer-section';
        if (section.heading) row.append(textRow('span', 'pixiv-utils-tooltip-footer-heading', section.heading));
        if (section.body) row.append(textRow('span', 'pixiv-utils-tooltip-footer-body', section.body));
        footer.append(row);
      }
      nodes.push(footer);
    }
    container.replaceChildren(...nodes);
  };

  const setImageTitle = (element, options = {}) => {
    if (!element) return;
    const details = createImageTooltipDetails(options);
    if (!details.plainText) {
      floatingTooltipDetails.delete(element);
      delete element.dataset.pixiv_utils_tooltip;
      element.removeAttribute('title');
      syncActiveFloatingTooltip(element);
      return;
    }
    if (CONFIG.ENABLE_FLOATING_TOOLTIPS) {
      floatingTooltipDetails.set(element, details);
      element.removeAttribute('title');
      // Retain plain text for selector, accessibility and native fallback paths.
      element.dataset.pixiv_utils_tooltip = details.plainText;
      syncActiveFloatingTooltip(element);
    } else {
      floatingTooltipDetails.delete(element);
      delete element.dataset.pixiv_utils_tooltip;
      element.title = details.plainText;
    }
  };

  // Central matching predicate shared by blocking and highlighting.
  const matchesConfiguredTag = (tag, strings, regexps) =>
    strings.has(tag) || regexps.some(pattern => pattern.test(tag));

  const isImageHighlightedByData = data => {
    const result = {
      highlightedTags: [],
      tagColors: new Map(),
      hint: '',
      color: null
    };

    for (const config of PIXIV_HIGHLIGHTED_TAGS_FORMATTED) {
      for (const tag of data.tags) {
        if (matchesConfiguredTag(tag, config.string, config.regexp)) {
          result.highlightedTags.push(tag);
          // Retain each matched tag's group color for tooltip presentation.
          // First match wins, consistent with the first-match color behavior.
          if (!result.tagColors.has(tag)) {
            result.tagColors.set(tag, config.color || CONFIG.PIXIV_HIGHLIGHTED_COLOR);
          }
          if (!result.color && config.color) {
            result.color = config.color;
          }
          // If fast, immediately break away from this set of tags.
          if (CONFIG.PIXIV_HIGHLIGHTED_TAGS_FAST) {
            break;
          }
        }
      }
      // If fast, and color is already set due to a match from the current config,
      // do not bother checking the other sets of tags.
      if (CONFIG.PIXIV_HIGHLIGHTED_TAGS_FAST && result.color) {
        break;
      }
    }

    if (!result.highlightedTags.length) {
      return false;
    }

    if (!result.color) {
      result.color = CONFIG.PIXIV_HIGHLIGHTED_COLOR;
    }

    result.hint = tr('tooltip.tags', { tags: result.highlightedTags.join(', ') });
    return result;
  };

  const doHighlightImage = (element, obj = {}) => {
    // Skip if already highlighted.
    if (element.dataset.pixiv_utils_highlight) {
      return false;
    }

    element.dataset.pixiv_utils_highlight = true;

    if (obj.options.color) {
      element.style.setProperty('--pixiv_utils_highlight_color', obj.options.color);
    }

    return true;
  };

  const isImageBlockedByData = (data, options = {}) => {
    const highlightBypass = Boolean(options.highlightBypass);
    const needsHighlightOverrideCheck = highlightBypass && PIXIV_BLOCKED_TAGS_HAS_BLOCK_HIGHLIGHTED;
    const fast = CONFIG.PIXIV_BLOCKED_TAGS_FAST;
    const blockedUserId = data.userId !== null && PIXIV_BLOCKED_USERS_SET.has(data.userId)
      ? data.userId
      : null;
    const result = {
      blockedUserId,
      blockedAI: false,
      blockedTags: [],
      blockHighlighted: false,
      hint: ''
    };

    // The artist match takes precedence in fast mode. No AI or tag checks are
    // necessary unless highlight bypass needs to look for a tag override.
    if (fast && !needsHighlightOverrideCheck && blockedUserId !== null) {
      result.hint = tr('tooltip.userId', { id: blockedUserId });
      return result;
    }

    result.blockedAI = CONFIG.PIXIV_BLOCK_AI && data.ai;
    if (fast && !needsHighlightOverrideCheck && result.blockedAI) {
      result.hint = tr('tooltip.aiGenerated');
      return result;
    }

    for (const tag of data.tags || []) {
      if (fast && needsHighlightOverrideCheck && result.blockedTags.length) {
        if (!matchesConfiguredTag(
          tag,
          PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_STRING,
          PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_REGEXP
        )) continue;
        result.blockedTags.push(tag);
        result.blockHighlighted = true;
        break;
      }
      if (!matchesConfiguredTag(tag, PIXIV_BLOCKED_TAGS_STRING, PIXIV_BLOCKED_TAGS_REGEXP)) {
        continue;
      }
      result.blockedTags.push(tag);
      if (needsHighlightOverrideCheck && matchesConfiguredTag(
        tag,
        PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_STRING,
        PIXIV_BLOCKED_TAGS_BLOCK_HIGHLIGHTED_REGEXP
      )) {
        result.blockHighlighted = true;
        if (fast) break;
        continue;
      }
      if (fast && !needsHighlightOverrideCheck) break;
    }

    if (blockedUserId === null && !result.blockedAI && !result.blockedTags.length) return false;

    if (blockedUserId !== null) result.hint += tr('tooltip.userId', { id: blockedUserId });
    if (result.blockedAI) result.hint += `${result.hint ? '\n' : ''}${tr('tooltip.aiGenerated')}`;
    if (result.blockedTags.length) result.hint += `${result.hint ? '\n' : ''}${tr('tooltip.tags', { tags: result.blockedTags.join(', ') })}`;
    return result;
  };

  const getImageBlockSkipReason = (options = {}) => {
    const skipReason = [];

    if (options.isOwnProfile) {
      skipReason.push(tr('tooltip.inOwnProfile'));
    }

    if (options.bookmarked) {
      skipReason.push(tr('tooltip.imageBookmarked'));
    }

    if (options.highlighted) {
      skipReason.push(tr('tooltip.imageHighlighted'));
    }

    return skipReason;
  };

  /** MODERATION BLOCK TOGGLE **/

  // Blocked items can be revealed on demand. Revealing only undoes the visual
  // hiding; the moderation verdict stays on the tooltip so the user can still
  // see why an item was blocked.
  //
  // Three hiding mechanisms are in use:
  //   - overlay: the original thumbnail is hidden and a CSS placeholder is drawn
  //     on the marked element, keyed off `data-pixiv_utils_blocked`.
  //   - inline:  the element is hidden with an inline `display: none !important`.
  //   - blur:    the element is marked so CSS blurs the artwork.
  //
  // `moderationTargets` remembers how each target was hidden, so the change can
  // be undone and redone. The `data-pixiv_utils_moderation_blocked` marker
  // stays on the target while it is revealed, because the visible
  // `data-pixiv_utils_blocked` marker is removed when an image is revealed.
  const moderationTargets = new WeakMap();
  const MODERATION_BLOCKED_SELECTOR = '[data-pixiv_utils_moderation_blocked]';

  let blockedItemsRevealed = GM_getValue('PREF_TOGGLE_BLOCKED', false) === true;

  const isModerationBlocked = element =>
    element?.dataset.pixiv_utils_moderation_blocked === 'true';

  const markModerationBlocked = (element, record) => {
    element.dataset.pixiv_utils_moderation_blocked = 'true';
    moderationTargets.set(element, record);
  };

  const restoreModerationDisplay = (element, record) => {
    if (!record) return;
    if (record.previousDisplay) {
      element.style.setProperty('display', record.previousDisplay, record.previousPriority || '');
    } else {
      element.style.removeProperty('display');
    }
  };

  // Hide an element with an inline rule, remembering the display value it had
  // before. The first recorded value wins, so re-blocking an already blocked
  // element cannot record the hidden value as the original one.
  const hideElementByModeration = element => {
    const existing = moderationTargets.get(element);
    const previousDisplay = existing?.previousDisplay ??
      element.style.getPropertyValue('display');
    const previousPriority = existing?.previousPriority ??
      element.style.getPropertyPriority('display');

    element.style.setProperty('display', 'none', 'important');
    markModerationBlocked(element, {
      mode: 'inline',
      previousDisplay,
      previousPriority
    });
  };

  // Undo the visual hiding of a blocked target. The moderation marker stays so
  // the target can be found again and re-blocked later.
  const revealModerationBlock = element => {
    const record = moderationTargets.get(element);
    if (!record) return false;

    if (record.mode === 'overlay') {
      delete element.dataset.pixiv_utils_blocked;
    } else if (record.mode === 'inline') {
      restoreModerationDisplay(element, record);
      delete element.dataset.pixiv_utils_blocked;
    } else if (record.mode === 'blur') {
      delete element.dataset.pixiv_utils_expanded_view_blocked;
    }

    return true;
  };

  // Redo the visual hiding of a previously revealed target.
  const reapplyModerationBlock = element => {
    const record = moderationTargets.get(element);
    if (!record) return false;

    if (record.mode === 'overlay') {
      element.dataset.pixiv_utils_blocked = true;
    } else if (record.mode === 'inline') {
      element.style.setProperty('display', 'none', 'important');
    } else if (record.mode === 'blur') {
      element.dataset.pixiv_utils_expanded_view_blocked = true;
    }

    return true;
  };

  // Forget a blocked target entirely, so it can be processed again from
  // scratch. Used when an element is re-evaluated.
  const clearModerationBlock = element => {
    const record = moderationTargets.get(element);
    if (record?.mode === 'inline') restoreModerationDisplay(element, record);

    moderationTargets.delete(element);
    delete element.dataset.pixiv_utils_moderation_blocked;
    delete element.dataset.pixiv_utils_blocked;
    delete element.dataset.pixiv_utils_expanded_view_blocked;
  };

  const setBlockedItemsRevealed = revealed => {
    blockedItemsRevealed = Boolean(revealed);
    GM_setValue('PREF_TOGGLE_BLOCKED', blockedItemsRevealed);

    for (const element of document.querySelectorAll(MODERATION_BLOCKED_SELECTOR)) {
      if (blockedItemsRevealed) revealModerationBlock(element);
      else reapplyModerationBlock(element);
    }
  };

  let toggleBlockedMenuCommandId = null;

  const toggleBlockedItems = () => {
    setBlockedItemsRevealed(!blockedItemsRevealed);
    updateToggleBlockedMenuCommand();
    showToast(
      tr(blockedItemsRevealed ? 'toast.blockedItemsShown' : 'toast.blockedItemsHidden'),
      { success: true }
    );
  };

  const updateToggleBlockedMenuCommand = () => {
    const label = blockedItemsRevealed
      ? `🙈 ${tr('action.hideBlockedItems')}`
      : `👁️ ${tr('action.showBlockedItems')}`;

    if (toggleBlockedMenuCommandId !== null) {
      // Without the API the label cannot change, so the command is kept as is
      // instead of registering a second, redundant entry.
      if (typeof GM_unregisterMenuCommand !== 'function') return;
      GM_unregisterMenuCommand(toggleBlockedMenuCommandId);
      toggleBlockedMenuCommandId = null;
    }

    toggleBlockedMenuCommandId = GM_registerMenuCommand(label, toggleBlockedItems);
  };

  const refreshMenuCommands = () => {
    if (typeof GM_unregisterMenuCommand !== 'function') return;
    registerSettingsMenuCommand();
    registerCacheMenuCommand();
    updateToggleBlockedMenuCommand();
  };

  const setImageBlocked = (element, options = {}) => {
    // Skip if already blocked (the element carries the marker, which survives
    // re-renders; the visual is a CSS overlay or an inline display rule,
    // depending on the blocking mode).
    const alreadyBlocked = element.dataset.pixiv_utils_blocked === 'true' ||
      isModerationBlocked(element);
    if (!options.priority && alreadyBlocked) {
      return false;
    }

    element.dataset.pixiv_utils_blocked = true;

    // Process using this section's current filter, not another section's mode.
    const sectionMode = getToggleBookmarkedMode(element);
    if (sectionMode !== null && sectionMode !== 0) {
      element.dataset.pixiv_utils_toggle_bookmarked_hide = true;
    } else if (sectionMode === 0) {
      clearToggleVisibilityLock(element);
    }

    // For mobile, never remove blocked, as it does not behave well with Pixiv's in-place navigation.
    const useInline = Boolean(options.remove && !options.mobile);
    const existing = moderationTargets.get(element);

    // Undo a hide of the other kind, so only one mechanism is ever active.
    if (existing?.mode === 'inline' && !useInline) {
      restoreModerationDisplay(element, existing);
    }

    if (useInline) {
      hideElementByModeration(element);
    } else {
      markModerationBlocked(element, { mode: 'overlay' });
    }

    // Reveal immediately when blocked items are currently shown.
    if (blockedItemsRevealed) revealModerationBlock(element);

    return true;
  };

  const doBlockImage = (element, obj = {}) => {
    // Do not ever remove in sections known to have display issues.
    let remove = CONFIG.PIXIV_REMOVE_BLOCKED;
    if (element.closest(SELECTORS_IMAGE_CONTAINER_SIMPLIFIED) ||
      element.matches(CONFIG.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE)) {
      remove = false;
    }

    if (obj.skipReason) {
      logDebug(`Image is blockable, but skipped (reason: ${obj.skipReason})`, { element });
      return false;
    }

    const status = setImageBlocked(element, {
      mobile: Boolean(element.__vue__),
      remove
    });

    if (status) {
      setModerationTooltip(element, obj.evaluation, true);
      logDebug(`Image blocked (${obj.options.hint.replace('\n', ', ')})`, { element });
    }

    return true;
  };

  const addImageArtist = (element, pixivData) => {
    // Keep an attached matching label, but rebuild one removed by Pixiv.
    const artist = {
      userId: pixivData.userId ?? null,
      userName: pixivData.userName ?? null
    };
    if (artist.userId === null || artist.userName === null) {
      const fallback = extractArtistMetadata(element);
      if (artist.userId === null) artist.userId = fallback.userId;
      if (artist.userName === null) artist.userName = fallback.userName;
    }
    if (artist.userId === null || !artist.userName) return false;

    const href = `https://www.pixiv.net/users/${encodeURIComponent(artist.userId)}`;
    const old = element.querySelector('.pixiv_utils_image_artist_container');
    const link = old?.querySelector('.pixiv_utils_image_artist');
    if (link?.isConnected && element.contains(link) &&
      link.href === href && link.textContent === artist.userName) return false;
    old?.remove();

    const div = document.createElement('div');
    div.className = 'pixiv_utils_image_artist_container';
    const replacement = document.createElement('a');
    replacement.className = 'pixiv_utils_image_artist';
    replacement.href = href;
    replacement.textContent = artist.userName;
    addSpaNavigation(replacement);
    div.append(replacement);
    element.append(div);
    element.dataset.pixiv_utils_artist_added = true;
    return true;
  };

  // Reading offsetParent forces layout. Doing it inline after each card's DOM
  // writes caused a layout per card. Collect the cards, read visibility in one
  // pass, then write the labels in a second pass.
  const pendingArtistChecks = new Map();
  let artistChecksScheduled = false;
  const flushArtistChecks = () => {
    artistChecksScheduled = false;
    const checks = [...pendingArtistChecks];
    pendingArtistChecks.clear();
    const actions = [];
    for (const [element, pixivData] of checks) {
      if (!element.isConnected) continue;
      const eligible = CONFIG.ADD_IMAGE_ARTIST &&
        !element.closest('.user-details-card ~ div .works-horizontal-list') &&
        !element.closest('[class*="style_user-details-card_"] ~ div [class*="style_works-horizontal-list_"]') &&
        (currentUrl.pathname.includes('/users/') === false || currentUrl.pathname.includes('/bookmarks/'));
      const artistTag = element.querySelector('a[href*="users/"]:not(.pixiv_utils_image_artist)');
      const ownArtist = element.querySelector('.pixiv_utils_image_artist_container');
      let needsArtist;
      if (!eligible) {
        needsArtist = false;
      } else if (!artistTag && ownArtist) {
        // The artwork already has our label. Let addImageArtist() validate or
        // rebuild it without forcing a layout read just to ask whether Pixiv
        // also exposed an artist link.
        needsArtist = true;
      } else {
        let hasVisibleArtistTag = Boolean(artistTag);
        if (hasVisibleArtistTag && element.offsetParent !== null) {
          hasVisibleArtistTag = artistTag.offsetParent !== null;
        }
        needsArtist = !hasVisibleArtistTag;
      }
      actions.push([element, pixivData, needsArtist]);
    }
    for (const [element, pixivData, needsArtist] of actions) {
      if (needsArtist) {
        addImageArtist(element, pixivData);
      } else {
        element.querySelector('.pixiv_utils_image_artist_container')?.remove();
        delete element.dataset.pixiv_utils_artist_added;
      }
    }
  };
  const scheduleArtistCheck = (element, pixivData) => {
    if (!CONFIG.ADD_IMAGE_ARTIST &&
      !element.querySelector('.pixiv_utils_image_artist_container')) return;
    pendingArtistChecks.set(element, pixivData);
    if (artistChecksScheduled) return;
    artistChecksScheduled = true;
    queueMicrotask(flushArtistChecks);
  };

  const doImage = async (element, options = {}) => {
    const { pixivData, data } = await getImageData(element);
    if (!element.isConnected || data.id === null) return false;

    // Re-apply UTags blocks that may have been detected before this image
    // was initialized (e.g. on Rankings pages where artist links carry UTags
    // before the card is scrolled into view).
    if (CONFIG.UTAGS_INTEGRATION) {
      const utagElements = element.querySelectorAll(SELECTORS_UTAGS);
      for (const utagEl of utagElements) {
        if (await doUtags(utagEl, { image: element, isOwnProfile: options.isOwnProfile })) {
          return false;
        }
      }
    }

    if (options.isHome) {
      if (CONFIG.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME && data.novel) {
        element.style.setProperty('display', 'none', 'important');
        logDebug('Novel recommendation removed from home', { element });
        return true;
      }

      if (CONFIG.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME && data.collections) {
        element.style.setProperty('display', 'none', 'important');
        logDebug('Collections recommendation removed from home', { element });
        return true;
      }
    }

    // Process new entries using their own section's current filter mode.
    const bookmarked = isImageBookmarked(element);
    const sectionMode = getToggleBookmarkedMode(element);
    // Keep this in sync with shouldHideByToggle(): a blocked card stays hidden
    // under an active bookmark filter even when its bookmark state alone would
    // show it.
    const applyToggleFilter = () => {
      if (sectionMode === null) return;
      const hide = sectionMode !== 0 && (
        Boolean(element.dataset.pixiv_utils_blocked) ||
        (sectionMode === 1 ? bookmarked : !bookmarked)
      );
      if (hide) element.dataset.pixiv_utils_toggle_bookmarked_hide = true;
      else {
        delete element.dataset.pixiv_utils_toggle_bookmarked_hide;
        clearToggleVisibilityLock(element);
      }
    };
    applyToggleFilter();

    // Skip only when this card was already fully processed for the same artwork
    // and the extracted data was complete. A card first seen before its fiber /
    // Vue data hydrated (incomplete) is re-run once the real data arrives, so a
    // moderation verdict is never frozen on URL-only fallback data.
    const processedSignature = `${data.id}:${data.novel ? 'n' : 'i'}:${pixivData.complete ? 'c' : 'x'}`;
    const previousProcessedSignature = element.dataset.pixiv_utils_processed;
    const identityChanged = Boolean(previousProcessedSignature) &&
      previousProcessedSignature !== processedSignature;
    if (!options.forced && previousProcessedSignature === processedSignature) {
      return false;
    }
    element.dataset.pixiv_utils_processed = processedSignature;

    // Recycled Vue cards keep one node for another artwork. The shared observer
    // (see the card-level registration in the boot section) re-runs doImage with
    // `forced` when their identity or layout changes, so no per-card observer is
    // created here. A recycled blocked node must also drop the previous block
    // and tooltip, because this artwork may not be blocked.

    // Skip if already blocked, unless forced or the node now shows another work.
    if (element.dataset.pixiv_utils_blocked || isModerationBlocked(element)) {
      if (options.forced || identityChanged) {
        clearModerationBlock(element);
      } else {
        return false;
      }
    }

    // Reset other statuses if forced or if the node now shows another work.
    if (options.forced || identityChanged) {
      element.removeAttribute('title');
      delete element.dataset.pixiv_utils_highlight;
      element.style.removeProperty('--pixiv_utils_highlight_color');
      // The old block marker may have just been cleared; recompute from the
      // bookmark state before evaluating this artwork.
      applyToggleFilter();
    }

    const evaluation = evaluateArtworkModeration(pixivData, { isOwnProfile, bookmarked });
    const { moderation, skipReason } = evaluation;
    const { highlightOpts, blockOpts } = moderation;
    if (highlightOpts) doHighlightImage(element, { options: highlightOpts });

    if (blockOpts) {
      const blocked = doBlockImage(element, {
        options: blockOpts,
        data,
        evaluation,
        skipReason: skipReason.join(', ')
      });
      if (blocked) return true;
    }

    // The card is not blocked (or blocking was skipped); drop any hide left by
    // a previous identity's block marker.
    applyToggleFilter();
    setModerationTooltip(element, evaluation);

    // Exit early if collections, because they do not have independent bookmark edit page.
    if (data.collections) {
      return false;
    }

    // Exit early if in own profile, and not in bookmarks tab.
    if (options.isOwnProfile && currentUrl.pathname.includes('/bookmarks/') === false) {
      return false;
    }

    // Exit early if in sections where images won't have control buttons.
    if (element.closest(SELECTORS_IMAGE_CONTAINER_SIMPLIFIED)) {
      return false;
    }

    const imageControls = element.querySelector(CONFIG.SELECTORS_IMAGE_CONTROLS);
    if (!imageControls && !data.novel) {
      // Pause instead of polling: the shared observer force-retries this card in
      // the same batch when the controls are inserted (pendingControlRetries).
      element.dataset.pixiv_utils_controls_pending = 'true';
      return false;
    }
    delete element.dataset.pixiv_utils_controls_pending;

    if (!imageControls) {
      return false;
    }

    if (!options.skipArtistTag) scheduleArtistCheck(element, pixivData);

    if (imageControls) ensureEditBookmarkButton(imageControls, data.id, data.novel);

    return true;
  };

  const doBlockMultiView = (element, obj = {}) => {
    if (obj.skipReason) {
      logDebug(`Multi view is blockable, but skipped (reason: ${obj.skipReason})`, { element });
      return false;
    }

    // For multi view artwork, always hide the whole entry instead.
    const entry = element.parentNode;
    if (!entry) return false;

    hideElementByModeration(entry);
    logDebug(`Multi view entry removed (${obj.options.hint})`, { element });

    // Reveal immediately when blocked items are currently shown.
    if (blockedItemsRevealed) revealModerationBlock(entry);

    return true;
  };

  const doMultiView = async (element, options = {}) => {
    const pixivDataSource = element.querySelector('div[data-ga4-label="thumbnail_link"]') || element;
    const { pixivData, data } = await getImageData(pixivDataSource, element);
    if (!element.isConnected || data.id === null) return false;

    if (options.isHome) {
      if (CONFIG.REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME && data.novel) {
        element.parentNode.style.setProperty('display', 'none', 'important');
        logDebug('Novel recommendation removed from home', { element });
        return true;
      }

      if (CONFIG.REMOVE_COLLECTIONS_RECOMMENDATIONS_FROM_HOME && data.collections) {
        element.parentNode.style.setProperty('display', 'none', 'important');
        logDebug('Collections recommendation removed from home', { element });
        return true;
      }
    }

    const evaluation = evaluateArtworkModeration(pixivData, {
      bookmarked: isImageBookmarked(element)
    });
    if (evaluation.moderation.blockOpts) {
      const blocked = doBlockMultiView(element, {
        options: evaluation.moderation.blockOpts,
        skipReason: evaluation.skipReason.join(', ')
      });
      if (blocked) return true;
    }
    setModerationTooltip(element, evaluation);

    // Exit early if collections, because they do not have independent bookmark edit page.
    if (data.collections) {
      return false;
    }

    const multiViewControls = element.querySelector(CONFIG.SELECTORS_MULTI_VIEW_CONTROLS);
    if (!multiViewControls) return false;
    if (hasEditBookmarkButton(multiViewControls, data.id, data.novel)) return false;
    ensureEditBookmarkButton(multiViewControls, data.id, data.novel, 'beforeLast');
    return true;
  };

  const doBlockExpandedView = (element, obj = {}) => {
    if (obj.skipReason) {
      logDebug(`Expanded view is blockable, but skipped (reason: ${obj.skipReason})`, { element });
      return false;
    }

    element.dataset.pixiv_utils_expanded_view_blocked = true;
    markModerationBlocked(element, { mode: 'blur' });

    setModerationTooltip(obj.titleTarget, obj.evaluation, true);
    logDebug(`Expanded view blocked (${obj.options.hint})`, { element });

    // Reveal immediately when blocked items are currently shown.
    if (blockedItemsRevealed) revealModerationBlock(element);

    return true;
  };

  const EXPANDED_VIEW_TITLE_TARGET = normalizeSelectorList(/*css*/`
    figure:not([style*="width"], [style*="width"]),
    .swipe-detector,
    ${MOBILE_REACT_SWIPE_DETECTOR}
  `);

  const doExpandedViewControls = async (element, options = {}) => {
    const artworkImage = element.closest(CONFIG.SELECTORS_EXPANDED_VIEW_IMAGE);
    const novelRoot = artworkImage ? null : element.closest(NOVEL_EXPANDED_VIEW_SECTION);
    const image = artworkImage || novelRoot;
    if (!image) {
      return false;
    }
    const dataElement = artworkImage
      ? image
      : image.querySelector(NOVEL_EXPANDED_VIEW_CONTENT) || image;

    const { pixivData, data } = await getImageData(dataElement);
    if (!element.isConnected || data.id === null) return false;

    const vueView = Boolean(image.__vue__);
    const observerTarget = vueView
      ? image.querySelector('.swipe-detector') || image
      : image;
    const observerOptions = {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['href', 'src'],
      ...(vueView ? {} : { characterData: true })
    };
    image.dataset.pixiv_utils_last_id = String(data.id);
    image.dataset.pixiv_utils_last_novel = data.novel ? '1' : '0';
    if (!observerTarget.dataset.pixiv_utils_observing) {
      let syncScheduled = false;
      initElementObserver(observerTarget, () => {
        if (syncScheduled) return;
        syncScheduled = true;
        requestAnimationFrame(() => {
          syncScheduled = false;
          if (!image.isConnected) return;
          const controls = [...image.querySelectorAll(CONFIG.SELECTORS_EXPANDED_VIEW_CONTROLS)];
          if (!controls.length) controls.push(element);
          const lastId = image.dataset.pixiv_utils_last_id;
          const lastNovel = image.dataset.pixiv_utils_last_novel === '1';
          const match = currentUrl.pathname.match(/artworks\/(\d+)/);
          const novelId = currentUrl.pathname.startsWith('/novel/show.php')
            ? currentUrl.searchParams.get('id')
            : null;
          const urlId = match?.[1] || (/^\d+$/.test(novelId || '') ? novelId : null);
          const expectedHref = editBookmarkHref(lastId, lastNovel);
          const buttonsSynced = !CONFIG.ENABLE_EDIT_BOOKMARK ||
            controls.every(control => {
              const button = control.querySelector('.pixiv_utils_edit_bookmark');
              return Boolean(button?.isConnected &&
                control.contains(button) && button.href === expectedHref);
            });
          if (urlId && urlId === lastId && buttonsSynced) return;
          getImageData(dataElement).then(({ data: latestData }) => {
            if (!image.isConnected || latestData.id === null) return;
            const idChanged = String(latestData.id) !== image.dataset.pixiv_utils_last_id;
            const missingEdit = CONFIG.ENABLE_EDIT_BOOKMARK &&
              controls.some(control => !hasEditBookmarkButton(control, latestData.id, Boolean(latestData.novel)));
            if (!idChanged && !missingEdit) return;
            image.dataset.pixiv_utils_last_id = String(latestData.id);
            image.dataset.pixiv_utils_last_novel = latestData.novel ? '1' : '0';
            for (const control of controls) {
              if (control.isConnected) doExpandedViewControls(control, { forced: true });
            }
          });
        });
      }, observerOptions);
    }

    if (PIXIV_BLOCKED_TAGS_VALIDATED) {
      // Reset the expanded view's blocked status before re-evaluating.
      delete image.dataset.pixiv_utils_expanded_view_blocked;
    }

    const titleTarget = artworkImage
      ? image.querySelector(EXPANDED_VIEW_TITLE_TARGET) || image
      : dataElement;
    const evaluation = evaluateArtworkModeration(pixivData, {
      bookmarked: isImageBookmarked(element)
    });

    let blocked = false;
    if (evaluation.moderation.blockOpts) {
      blocked = doBlockExpandedView(image, {
        titleTarget,
        options: evaluation.moderation.blockOpts,
        evaluation,
        skipReason: evaluation.skipReason.join(', ')
      });
    }

    if (!blocked) {
      // The artwork was not blocked this pass, so drop any earlier verdict.
      if (isModerationBlocked(image)) clearModerationBlock(image);
      setModerationTooltip(titleTarget, evaluation);
    }

    // A replaced or detached button is not proof this control was processed.
    if (!options.forced && hasEditBookmarkButton(element, data.id, data.novel)) return false;

    // Re-attempt to convert date.
    if (CONFIG.DATE_CONVERSION) {
      const dateRoot = artworkImage ? image : dataElement;
      const dates = dateRoot.querySelectorAll(SELECTORS_DATE_ORIGINAL);
      for (const date of dates) {
        convertDate(date);
      }
    }

    let id = null;
    let isNovel = false;

    const match = currentUrl.pathname.match(/artworks\/(\d+)/);
    if (match && match[1]) {
      id = match[1];
    } else if (currentUrl.pathname.startsWith('/novel/show.php')) {
      id = currentUrl.searchParams.get('id');
      if (!/^\d+$/.test(id)) id = null;
      isNovel = true;
    }
    if (id === null && data.id !== null) {
      id = String(data.id);
      isNovel = Boolean(data.novel);
    }

    if (id !== null) {
      const mobileReact = element.matches(MOBILE_REACT_EXPANDED_VIEW_CONTROLS);
      const nativeBookmark = element.querySelector(
        mobileReact ? MOBILE_REACT_NATIVE_BOOKMARK : EXPANDED_VIEW_NATIVE_BOOKMARK
      );
      // React mobile places the edit control immediately before its native
      // bookmark button; Vue and desktop append it after existing controls.
      let before = mobileReact ? nativeBookmark : null;
      if (!mobileReact && isNovel && nativeBookmark) {
        const nativeParent = nativeBookmark.parentElement;
        const nativeAnchor = nativeParent === element
          ? nativeBookmark
          : nativeParent?.parentElement === element ? nativeParent : null;
        if (nativeAnchor) {
          const reversed = getComputedStyle(element).flexDirection.includes('reverse');
          before = reversed ? nativeAnchor.nextElementSibling : nativeAnchor;
        }
      }
      ensureEditBookmarkButton(element, id, isNovel, 'append', before);

      // The artist bottom bar is covered by the shared observer: its cards are
      // reused across artwork navigation and lose their injected buttons, so
      // the observer refreshes them; no whole-bar re-scan is needed here.
      return true;
    }

    return false;
  };

  const updateToggleBookmarkedButton = (button, mode) => {
    const label = mode === 0
      ? CONFIG.TEXT_TOGGLE_BOOKMARKED_SHOW_ALL
      : mode === 1
        ? CONFIG.TEXT_TOGGLE_BOOKMARKED_SHOW_NOT_BOOKMARKED
        : CONFIG.TEXT_TOGGLE_BOOKMARKED_SHOW_BOOKMARKED;
    const span = document.createElement('span');
    span.textContent = label;
    button.replaceChildren(document.createTextNode(CONFIG.TEXT_TOGGLE_BOOKMARKED), span);
  };

  const HIDE_BY_TOGGLE = 'data-pixiv_utils_toggle_bookmarked_hide';
  const shouldHideByToggle = (image, mode) => mode !== 0 &&
    (Boolean(image.dataset.pixiv_utils_blocked) ||
      (mode === 1 ? isImageBookmarked(image) : !isImageBookmarked(image)));

  const clearToggleVisibilityLock = image => {
    if (!image.dataset.pixiv_utils_blocked) return;
    if (image.style.getPropertyValue('visibility') === 'hidden') {
      image.style.removeProperty('visibility');
    }
  };

  // Apply a toggle-bookmarked mode to a single card. Used by the bookmark-state
  // mutation path, where re-evaluating the whole section would be wasteful.
  const applyToggleBookmarkedFilterToCard = (image, mode) => {
    if (!Number.isInteger(mode)) return;
    const hide = shouldHideByToggle(image, mode);
    const hidden = image.hasAttribute(HIDE_BY_TOGGLE);
    if (hide && !hidden) image.dataset.pixiv_utils_toggle_bookmarked_hide = true;
    else if (!hide) {
      delete image.dataset.pixiv_utils_toggle_bookmarked_hide;
      clearToggleVisibilityLock(image);
    }
  };

  // Apply a toggle-bookmarked mode to every card currently in the section.
  // Reads all bookmark states first, then writes the hide attributes, to avoid
  // alternating computed-style reads and DOM writes across cards. Reused by the
  // button handler and by the navigation-time re-apply (see below).
  const applyToggleBookmarkedFilter = (imagesContainer, mode) => {
    if (!Number.isInteger(mode)) return;
    if (mode === 0 && !imagesContainer.querySelector(`[${HIDE_BY_TOGGLE}], [style*="visibility"]`)) return;
    const visibility = [];
    for (const image of imagesContainer.querySelectorAll(CONFIG.SELECTORS_IMAGE)) {
      visibility.push([image, shouldHideByToggle(image, mode)]);
    }
    for (const [image, hide] of visibility) {
      const hidden = image.hasAttribute(HIDE_BY_TOGGLE);
      if (hide && !hidden) image.dataset.pixiv_utils_toggle_bookmarked_hide = true;
      else if (!hide) {
        delete image.dataset.pixiv_utils_toggle_bookmarked_hide;
        clearToggleVisibilityLock(image);
      }
    }
  };

  // Snapshot the persisted mode once per page session. SPA navigation reuses
  // the same script instance, so new or re-created sections must keep the
  // in-memory selection instead of observing changes made by other tabs.
  let toggleBookmarkedSessionMode = GM_getValue('PREF_TOGGLE_BOOKMARKED_MODE', _TB_MIN);

  let toggling = false;
  const toggleBookmarked = (section, button, imagesContainer, sectionConfig, options = {}) => {
    if (toggling) return false;
    toggling = true;

    const modes = toggleModesForSection(sectionConfig);
    let mode;
    if (options.sync) {
      const saved = GM_getValue('PREF_TOGGLE_BOOKMARKED_MODE', _TB_MIN);
      mode = coerceToggleMode(saved, modes);
    } else {
      const current = Number(section.dataset.pixiv_utils_toggle_bookmarked_mode);
      mode = cycleToggleMode(coerceToggleMode(current, modes), modes, options.rightClick ? -1 : 1);
    }

    setToggleBookmarkedMode(section, imagesContainer, mode);
    updateToggleBookmarkedButton(button, mode);

    applyToggleBookmarkedFilter(imagesContainer, mode);

    // The most recently selected mode is still the default for new sections.
    toggleBookmarkedSessionMode = mode;
    GM_setValue('PREF_TOGGLE_BOOKMARKED_MODE', mode);
    toggling = false;
    return true;
  };

  const doToggleBookmarkedSection = (element, sectionConfig) => {
    // Skip if this config has a sanity check function, and it passes.
    if (typeof sectionConfig.sanityCheck === 'function' && sectionConfig.sanityCheck()) {
      return false;
    }

    const header = element.querySelector(sectionConfig.selectorHeader);
    if (!header) {
      return false;
    }

    const imagesContainer = element.querySelector(sectionConfig.selectorImagesContainer);
    if (!imagesContainer) {
      return false;
    }

    // Skip if already processed.
    if (element.dataset.pixiv_utils_toggle_bookmarked_section) {
      if (element.dataset.pixiv_utils_toggle_bookmarked_section ===
        imagesContainer.dataset.pixiv_utils_toggle_bookmarked_section) {
        return false;
      }
      logDebug('Refreshing toggle bookmarked section due to images container update', { element });
    }

    // Keep the section's temporary mode when its image container is replaced.
    // New sections initialize from the page-session snapshot, coerced to the
    // preset's allowed modes when necessary.
    const modes = toggleModesForSection(sectionConfig);
    const savedMode = element.dataset.pixiv_utils_toggle_bookmarked_mode === undefined
      ? toggleBookmarkedSessionMode
      : Number(element.dataset.pixiv_utils_toggle_bookmarked_mode);
    const mode = coerceToggleMode(savedMode, modes);

    // Mark as processed.
    const uuid = element.dataset.pixiv_utils_toggle_bookmarked_section || uuidv4();
    element.dataset.pixiv_utils_toggle_bookmarked_section =
      imagesContainer.dataset.pixiv_utils_toggle_bookmarked_section = uuid;
    setToggleBookmarkedMode(element, imagesContainer, mode);

    // Clear old button if it's being refreshed.
    const oldButtonContainer = element.querySelector('.pixiv_utils_toggle_bookmarked_container');
    if (oldButtonContainer) {
      oldButtonContainer.remove();
    }

    const buttonContainer = document.createElement('div');
    buttonContainer.className = 'pixiv_utils_toggle_bookmarked_container';

    const button = document.createElement('a');
    button.className = 'pixiv_utils_toggle_bookmarked';
    updateToggleBookmarkedButton(button, mode);

    if (CONFIG.TEXT_TOGGLE_BOOKMARKED_TOOLTIP) {
      button.title = CONFIG.TEXT_TOGGLE_BOOKMARKED_TOOLTIP;
    }

    // Left click.
    button.addEventListener('click', event => {
      event.preventDefault();
      toggleBookmarked(element, button, imagesContainer, sectionConfig, {
        sync: event.shiftKey
      });
    });

    // Right click.
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      toggleBookmarked(element, button, imagesContainer, sectionConfig, {
        rightClick: true
      });
    });

    buttonContainer.append(button);
    header.append(buttonContainer);
    observeToggleSection(element, sectionConfig);
    // Apply the persisted mode as soon as the section exists. Bookmark state may
    // still be hydrating, so the section observer re-applies when it changes.
    applyToggleBookmarkedFilter(imagesContainer, mode);
    toggleSectionsActive = true;
    return true;
  };

  // Re-apply each initialized toggle-bookmarked section's current mode to all
  // of its cards. Needed after SPA navigation (e.g. into an expanded view and
  // back): the section keeps its marker and processed cards skip doImage, so
  // neither re-runs the filter. New sections initialize from the saved mode.
  const reapplyToggleBookmarkedSections = () => {
    pruneToggleSectionObservers();
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED) return;
    for (const sectionConfig of CONFIG.SECTIONS_TOGGLE_BOOKMARKED) {
      let sections;
      try {
        sections = document.querySelectorAll(sectionConfig.selectorParent);
      } catch {
        continue;
      }
      for (const section of sections) {
        const modeValue = section.dataset.pixiv_utils_toggle_bookmarked_mode;
        if (modeValue === undefined) {
          handleToggleSection(section, sectionConfig);
          continue;
        }
        const imagesContainer = section.querySelector(sectionConfig.selectorImagesContainer);
        if (!imagesContainer) continue;
        observeToggleSection(section, sectionConfig);
        applyToggleBookmarkedFilter(imagesContainer, Number(modeValue));
      }
    }
  };

  // Initial/route scans are the fallback when a section parent or its delayed
  // header/container never crosses one of the shared observer's gate targets.
  const initializeToggleSections = () => {
    for (const sectionConfig of CONFIG.SECTIONS_TOGGLE_BOOKMARKED) {
      let sections;
      try {
        sections = document.querySelectorAll(sectionConfig.selectorParent);
      } catch {
        continue;
      }
      for (const section of sections) handleToggleSection(section, sectionConfig);
    }
  };

  // Bookmark state hydrates after the cards render, sometimes without a change
  // to the card itself. Re-evaluate only the affected card (cheap, no full-section
  // scan) when a class/fill signal lands inside an initialized toggle section.
  // Mobile reports the state as a path fill, which the shared observer does not
  // watch, so each initialized section gets a scoped fill observer. Observing the
  // section (not its images container) survives container replacement.
  let toggleSectionsActive = false;
  let toggleFlushScheduled = false;
  let toggleSectionReapplyPending = false;
  const pendingToggleCardFilters = new Set();
  const toggleSectionObservers = new Map();
  const isInToggleSection = node => Boolean(node) &&
    node.nodeType === 1 &&
    Boolean(node.closest?.('[data-pixiv_utils_toggle_bookmarked_section]'));
  const isBookmarkStateNode = node => Boolean(node) &&
    node.nodeType === 1 &&
    (node.matches?.('svg, path[fill], [data-ga4-label="bookmark_button"], .bookmark') ||
      Boolean(node.closest?.('[data-ga4-label="bookmark_button"], .bookmark')));
  const scheduleToggleFlush = () => {
    if (toggleFlushScheduled) return;
    toggleFlushScheduled = true;
    queueMicrotask(() => {
      toggleFlushScheduled = false;
      if (pendingToggleCardFilters.size) {
        const cards = [...pendingToggleCardFilters];
        pendingToggleCardFilters.clear();
        for (const card of cards) {
          if (!card.isConnected) continue;
          const section = card.closest('[data-pixiv_utils_toggle_bookmarked_section]');
          if (!section) continue;
          applyToggleBookmarkedFilterToCard(card, Number(section.dataset.pixiv_utils_toggle_bookmarked_mode));
        }
      }
      // A container/section-level change (e.g. a class that restyles descendant
      // bookmark icons) can affect many cards, so re-filter the section once.
      if (toggleSectionReapplyPending) {
        toggleSectionReapplyPending = false;
        reapplyToggleBookmarkedSections();
      }
    });
  };
  const scheduleToggleCardFilter = card => {
    if (!card) return;
    pendingToggleCardFilters.add(card);
    scheduleToggleFlush();
  };
  const scheduleToggleSectionReapply = () => {
    toggleSectionReapplyPending = true;
    scheduleToggleFlush();
  };
  // A section parent can be inserted before its header/images-container. Retry
  // only the sections that are still incomplete (bounded), instead of scanning
  // every configured parent on each batch.
  const TOGGLE_SECTION_RETRY_LIMIT = 20;
  let toggleSectionRetryPending = false;
  let toggleSectionRetryBudget = 0;
  const pendingToggleSections = new Map();
  const pendingToggleSectionObservers = new Map();
  const stopWatchingPendingToggleSection = section => {
    const observer = pendingToggleSectionObservers.get(section);
    if (!observer) return;
    observer.disconnect();
    pendingToggleSectionObservers.delete(section);
    pendingToggleSections.delete(section);
  };
  const watchPendingToggleSection = (section, sectionConfig) => {
    if (pendingToggleSectionObservers.has(section)) return;
    const observer = new MutationObserver(() => {
      if (!section.isConnected) {
        stopWatchingPendingToggleSection(section);
        return;
      }
      handleToggleSection(section, sectionConfig);
      if (section.dataset.pixiv_utils_toggle_bookmarked_section) {
        stopWatchingPendingToggleSection(section);
      }
    });
    observer.observe(section, { childList: true, subtree: true });
    pendingToggleSectionObservers.set(section, observer);
  };
  const scheduleToggleSectionRetry = () => {
    if (toggleSectionRetryPending) return;
    toggleSectionRetryBudget = TOGGLE_SECTION_RETRY_LIMIT;
    toggleSectionRetryPending = true;
  };
  // A replaced images container keeps the section marker but loses its own, so
  // check initialized sections after child-list batches. Coalesced per section
  // to stay out of the card-insertion path.
  const pendingToggleSectionRefreshes = new Map();
  let toggleSectionRefreshScheduled = false;
  const scheduleToggleSectionRefresh = (section, sectionConfig) => {
    pendingToggleSectionRefreshes.set(section, sectionConfig);
    if (toggleSectionRefreshScheduled) return;
    toggleSectionRefreshScheduled = true;
    queueMicrotask(() => {
      toggleSectionRefreshScheduled = false;
      const refreshes = [...pendingToggleSectionRefreshes];
      pendingToggleSectionRefreshes.clear();
      for (const [pendingSection, pendingConfig] of refreshes) {
        if (!pendingSection.isConnected) continue;
        if (isToggleSectionCurrent(pendingSection, pendingConfig)) continue;
        handleToggleSection(pendingSection, pendingConfig);
      }
    });
  };
  const retryIncompleteToggleSections = () => {
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED || toggleSectionRetryBudget <= 0) {
      toggleSectionRetryPending = false;
      pendingToggleSections.clear();
      return;
    }
    toggleSectionRetryBudget -= 1;
    for (const [section, sectionConfig] of [...pendingToggleSections]) {
      if (!section.isConnected || section.dataset.pixiv_utils_toggle_bookmarked_section) {
        stopWatchingPendingToggleSection(section);
        continue;
      }
      doToggleBookmarkedSection(section, sectionConfig);
      if (section.dataset.pixiv_utils_toggle_bookmarked_section) {
        stopWatchingPendingToggleSection(section);
        continue;
      }
      const header = section.querySelector(sectionConfig.selectorHeader);
      const container = section.querySelector(sectionConfig.selectorImagesContainer);
      if (header && container) stopWatchingPendingToggleSection(section);
    }
    toggleSectionRetryPending = pendingToggleSections.size > 0 && toggleSectionRetryBudget > 0;
    if (!toggleSectionRetryPending) pendingToggleSections.clear();
  };
  const pruneToggleSectionObservers = () => {
    for (const [section, observer] of toggleSectionObservers) {
      if (section.isConnected) continue;
      observer.disconnect();
      toggleSectionObservers.delete(section);
    }
    for (const [section, observer] of pendingToggleSectionObservers) {
      if (section.isConnected) continue;
      observer.disconnect();
      pendingToggleSectionObservers.delete(section);
      pendingToggleSections.delete(section);
    }
  };
  const observeToggleSection = (section, sectionConfig) => {
    if (!section || toggleSectionObservers.has(section)) return;
    const observer = new MutationObserver(records => {
      let childListChanged = false;
      for (const record of records) {
        if (record.type === 'childList') {
          childListChanged = true;
          continue;
        }
        if (record.type !== 'attributes' || !isBookmarkStateNode(record.target)) continue;
        scheduleToggleCardFilter(getObservedImageCard(record.target));
      }
      if (childListChanged) scheduleToggleSectionRefresh(section, sectionConfig);
    });
    observer.observe(section, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['fill']
    });
    toggleSectionObservers.set(section, observer);
  };

  const doTagButton = element => {
    let tag = null;

    const tags = element.querySelectorAll('div[title]');
    for (const tagElement of tags) {
      const raw = tagElement.textContent;
      // Prefer the first hashtag. Otherwise keep the last candidate.
      if (raw.startsWith('#')) {
        tag = raw.slice(1);
        break;
      }
      tag = raw;
    }

    if (!tag) {
      // Replace whitespaces in fallback string, so that regular filters
      // that assume whitespace is always underscore are applied correctly.
      tag = element.querySelector('a[href*="/tags/"]')
        ?.textContent
        ?.replace(/\s/g, '_');
    }

    if (!tag) {
      return false;
    }

    const blocked = matchesConfiguredTag(
      tag,
      PIXIV_BLOCKED_TAGS_STRING,
      PIXIV_BLOCKED_TAGS_REGEXP
    );

    if (blocked) {
      element.style.setProperty('display', 'none', 'important');
      logDebug(`Tag button blocked (${tag})`, { element });
    }

    return blocked;
  };

  const doComment = element => {
    const artistLink = element.querySelector('a[href*="users/"]');
    const match = artistLink?.href.match(/users\/(\d+)/);
    if (!match) return false;

    const container = element.querySelector('div[class*="Comment_commentContentWrapper_"] > div:first-child');
    if (!container) return false;

    // Current comments wrap the name in a titled span so Pixiv can truncate it.
    const username = container.querySelector('span[title]');
    if (username) {
      if (username.querySelector('a[href*="users/"]')) return false;

      const link = document.createElement('a');
      link.href = artistLink.href;
      link.textContent = username.textContent.trim();
      if (!link.textContent) return false;
      addSpaNavigation(link);

      const text = username.querySelector('span');
      if (text) {
        link.className = text.className;
        text.replaceWith(link);
      } else {
        username.textContent = '';
        username.append(link);
      }
      return true;
    }

    // Older markup stores the name as a direct text node.
    for (const node of [...container.childNodes]) {
      if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue.trim()) {
        continue;
      }

      const link = document.createElement('a');
      link.href = artistLink.href;
      link.textContent = node.nodeValue;
      addSpaNavigation(link);

      node.replaceWith(link);
      return true;
    }
  };

  const doRecommendedUser = element => {
    const artistLink = element.querySelector('a[href*="users/"]');
    const match = artistLink?.href.match(/users\/(\d+)/);
    if (!match) return false;

    const blocked = PIXIV_BLOCKED_USERS_SET.has(match[1]);
    if (blocked) {
      hideElementByModeration(element);
      logDebug(`Recommended user removed (${match[1]})`, { element });

      // Reveal immediately when blocked items are currently shown.
      if (blockedItemsRevealed) revealModerationBlock(element);
    }
    return blocked;
  };

  const doUtags = async (element, options = {}) => {
    const utag = element.dataset.utags_tag;

    const image = options.image || element.closest(CONFIG.SELECTORS_IMAGE);
    if (image) {
      const { pixivData, data } = await getImageData(image);
      if (!image.isConnected || data.id === null) return false;

      // Only block images if not in own profile, and not bookmarked.
      const skipReason = getImageBlockSkipReason({
        isOwnProfile: options.isOwnProfile,
        bookmarked: isImageBookmarked(image)
      });

      const moderation = getImageModeration(pixivData);

      if (skipReason.length) {
        setImageTitle(image, {
          pixivData,
          moderation,
          footer: [
            createTooltipFooter(tr('tooltip.blockableBy'), tr('tooltip.utag', { tag: utag })),
            createTooltipFooter(tr('tooltip.skippedDueTo'), skipReason.join('\n'))
          ]
        });
        logDebug(`Image is blockable, but skipped (reason: ${skipReason.join(', ')})`, { element: image, utag: element });
        return false;
      } else {
        const status = setImageBlocked(image, {
          mobile: Boolean(image.__vue__),
          remove: false,
          priority: true
        });
        if (status) {
          setImageTitle(image, {
            pixivData,
            moderation: { ...moderation, actuallyBlocked: true },
            footer: [createTooltipFooter(tr('tooltip.blockedBy'), tr('tooltip.utag', { tag: utag }))]
          });
          logDebug(`Image blocked (UTag: ${utag})`, { element: image, utag: element });
        }
        return status;
      }
    }

    const multiView = element.closest(CONFIG.SELECTORS_MULTI_VIEW);
    if (multiView) {
      // For multi view artwork, always hide the whole entry instead.
      const entry = multiView.parentNode;
      if (!entry) return false;

      hideElementByModeration(entry);
      logDebug(`Multi view entry removed (UTag: ${utag})`, { element: multiView, utag: element });

      // Reveal immediately when blocked items are currently shown.
      if (blockedItemsRevealed) revealModerationBlock(entry);
      return true;
    }

    const comment = element.closest(CONFIG.SELECTORS_COMMENT);
    if (comment) {
      hideElementByModeration(comment);
      logDebug(`Comment removed (UTag: ${utag})`, { element: comment, utag: element });

      // Reveal immediately when blocked items are currently shown.
      if (blockedItemsRevealed) revealModerationBlock(comment);
      return true;
    }

    const recommendedUserContainer = element.closest(CONFIG.SELECTORS_RECOMMENDED_USER_CONTAINER);
    if (recommendedUserContainer) {
      hideElementByModeration(recommendedUserContainer);
      logDebug(`Recommended user removed (UTag: ${utag})`, { element: recommendedUserContainer, utag: element });

      // Reveal immediately when blocked items are currently shown.
      if (blockedItemsRevealed) revealModerationBlock(recommendedUserContainer);
      return true;
    }

    const followButtonContainer = element.closest(CONFIG.SELECTORS_FOLLOW_BUTTON_CONTAINER);
    if (followButtonContainer) {
      const followButton = followButtonContainer.querySelector(CONFIG.SELECTORS_FOLLOW_BUTTON);
      if (followButton) {
        // Cosmetic only. This will not disable Pixiv's built-in "F" keybind.
        followButton.classList.add('disabled');
        followButton.disabled = true;
        logDebug(`Follow button disabled (UTag: ${utag})`, { element: followButtonContainer, utag: element });
        // Return early since there will only be one follow button per container.
        return true;
      }
    }

    return false;
  };

  const isElementPassedOrVisible = element => {
    if (element.style.display === 'none') {
      return false;
    }

    // If element is already above the viewport, treat as visible.
    // We do not want the UI to jump around if user scrolls up after navigating back/forth between pages.
    const rect = element.getBoundingClientRect();
    if (rect.bottom < 0) {
      return true;
    }

    // Standard partial-visibility check.
    return (
      rect.top < window.innerHeight &&
      rect.bottom > 0 &&
      rect.left < window.innerWidth &&
      rect.right > 0
    );
  };

  // Bookmark pages can hide cards near the top of a toggle-bookmarked section,
  // raising off-screen cards into view only after the filter settles. Process
  // one page-sized batch immediately so those cards are filtered before that
  // reflow, while the remaining cards keep the normal viewport deferral.
  const TOGGLE_SECTION_IMAGE_BATCH_LIMIT = 60;
  let toggleSectionImageBatchUrl = '';
  let toggleSectionImageBatchRemaining = TOGGLE_SECTION_IMAGE_BATCH_LIMIT;
  let toggleSectionImageBatchQueued = new WeakSet();

  const resetToggleSectionImageBatch = (url = currentUrl.href) => {
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED) return;
    if (toggleSectionImageBatchUrl === url) return;
    toggleSectionImageBatchUrl = url;
    toggleSectionImageBatchRemaining = TOGGLE_SECTION_IMAGE_BATCH_LIMIT;
    toggleSectionImageBatchQueued = new WeakSet();
  };

  const shouldBatchToggleSectionImage = image => {
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED || toggleSectionImageBatchRemaining <= 0) return false;
    if (!image.closest('[data-pixiv_utils_toggle_bookmarked_section]')) return false;
    if (toggleSectionImageBatchQueued.has(image) || image.dataset.pixiv_utils_processed) return false;
    toggleSectionImageBatchQueued.add(image);
    toggleSectionImageBatchRemaining -= 1;
    return true;
  };

  const processToggleSectionImageBatch = () => {
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED || toggleSectionImageBatchRemaining <= 0) return;
    let images;
    try {
      images = document.querySelectorAll(CONFIG.SELECTORS_IMAGE);
    } catch {
      return;
    }
    for (const image of images) {
      if (toggleSectionImageBatchRemaining <= 0) break;
      // Some selectors match both a card and its container; keep the innermost
      // match so one artwork consumes one slot in the batch budget.
      if (image.querySelector(CONFIG.SELECTORS_IMAGE)) continue;
      if (!shouldBatchToggleSectionImage(image)) continue;
      processNewElement(doImage, image, { isHome, isOwnProfile, forceImmediate: true });
      rememberObservedIdentity(image);
    }
  };

  /** SHARED MUTATION OBSERVER (insertion-based, no selector rules) **/

  // Sentinel turns each selector into a CSS rule and reacts to animation events,
  // which cannot re-check a card whose readiness arrives later (a Vue thumbnail
  // swapping in, or a recycled card pointing at another artwork). One subtree
  // MutationObserver instead matches insertions in the same task the DOM mutates,
  // and re-runs a registration when a watched attribute of its target changes.
  //
  // Cost control: mutation matching only runs over added subtrees (or a single
  // mutated target); route/load rescans are a separate full-document pass;
  // detached subtrees are skipped;
  // insertions are tracked in a WeakSet so a node is registered once; queued
  // records are drained in one microtask per batch.
  const observedRegistrations = [];
  const observedRescans = [];
  const observedElements = new WeakSet();
  // Cards waiting for their bookmark controls to render. When the controls are
  // inserted, the card is force-reprocessed in the same batch instead of polling.
  const pendingControlRetries = new Set();
  let observedRecords = [];
  let observedFlushScheduled = false;
  let observedActive = false;
  let activeRescanCards = null;
  let activeRescanImageQueue = null;

  // The full image selector is broad and expensive. A processed card marker is
  // a cheap way to resolve the same card from any nested gate or mutation
  // target. Cache only positive matches; a missing card must keep using the
  // full selector so late hydration and recycled cards are not skipped.
  const observedImageCardCache = new WeakMap();
  const getObservedImageCard = element => {
    if (!element || element.nodeType !== 1) return null;
    const processed = element.closest('[data-pixiv_utils_processed]');
    if (processed) return processed;
    const cached = observedImageCardCache.get(element);
    if (cached && cached.isConnected && cached.contains(element)) return cached;
    const card = element.closest(CONFIG.SELECTORS_IMAGE);
    if (card) observedImageCardCache.set(element, card);
    return card;
  };

  // Script-generated UI roots (declared near the top of the IIFE) are skipped so
  // the observer never scans them with the full SELECTORS_IMAGE preset list.
  // Settings is class-based because the shared library builds the dialog internally.
  const isObservedSkipNode = node => {
    if (!node || node.nodeType !== 1) return false;
    if (observedSkipRoots.size) {
      for (const root of observedSkipRoots) {
        if (root === node || root.contains(node)) return true;
      }
    }
    if (observedSettingsActive) return Boolean(node.closest?.('.gc-p'));
    return false;
  };

  const getObservedSelectorText = selector => typeof selector === 'string'
    ? selector
    : Array.isArray(selector) ? selector.join(', ') : String(selector);

  const observeElements = (selector, callback, options = {}) => {
    const registration = {
      selector: getObservedSelectorText(selector),
      callback,
      // Optional separate handler for attribute mutations. Keeping it on the same
      // registration lets one selector be scanned once per inserted node while
      // still reacting to attribute changes in their own context.
      attributeCallback: typeof options.attributeCallback === 'function' ? options.attributeCallback : null,
      attributes: Array.isArray(options.attributes) ? options.attributes : null,
      // Section gates can resolve a detached hydration subtree; other
      // registrations still wait for connected nodes.
      sectionGate: options.sectionGate === true,
      // Attribute-only registrations stay out of the child-list hot path.
      insertions: options.insertions !== false,
      // When set, an inserted child also re-checks this many ancestor levels so a
      // wrapper that only becomes matching once its content is added is handled.
      ancestors: Number.isInteger(options.ancestors) ? options.ancestors : 0
    };
    observedRegistrations.push(registration);
    // Rescans re-check current matches after a route change to catch nodes the
    // observer never finished (adopted, lazily mounted, or processed while data
    // was still null); processed cards are skipped.
    if (options.rescan) observedRescans.push(registration);
    return registration;
  };

  const collectObservedMatches = (node, selector, onlyTarget) => {
    const matches = [];
    try {
      if (node.matches(selector)) matches.push(node);
      if (!onlyTarget) {
        for (const child of node.querySelectorAll(selector)) matches.push(child);
      }
    } catch (error) {
      console.error('[Pixiv Utils]: invalid observed selector', selector, error);
    }
    return matches;
  };

  const dispatchObservedMatch = (registration, element, callback = registration.callback) => {
    try {
      const result = callback(element);
      if (result && typeof result.then === 'function') {
        result.catch(error => console.warn('[Pixiv Utils]: observer callback failed:', error));
      }
    } catch (error) {
      console.warn('[Pixiv Utils]: observer callback failed:', error);
    }
  };

  const processObservedMutation = (record, force = false) => {
    if (!observedRegistrations.length) return;

    // Ignore the script's own UI subtrees (settings panel, edit-bookmark panel).
    if (isObservedSkipNode(record.target)) return;
    if (record.type === 'childList') {
      let addedElement = false;
      let outsidePanel = false;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        addedElement = true;
        // Controls appearing inside a card that paused on a missing control
        // retry immediately, in this same batch.
        const pendingCard = node.closest?.('[data-pixiv_utils_controls_pending]');
        if (pendingCard) pendingControlRetries.add(pendingCard);
        if (!outsidePanel && !isObservedSkipNode(node)) outsidePanel = true;
      }
      if (addedElement && !outsidePanel) return;
    }

    // Any mutation inside an initialized toggle-bookmarked section can be the
    // bookmark state settling (class, fill, or a replaced SVG path). Re-evaluate
    // only the card that contains it; a container-level attribute change can
    // restyle many cards, so it re-filters the section once. `data-tx` identity
    // changes are already handled by doImage (which applies the mode). New cards
    // are filtered by doImage anyway. Gated by toggleSectionsActive.
    const identityChange = record.type === 'attributes' && record.attributeName === 'data-tx';
    if (toggleSectionsActive && !identityChange && isInToggleSection(record.target)) {
      const card = getObservedImageCard(record.target);
      if (card) scheduleToggleCardFilter(card);
      else if (record.type === 'attributes') scheduleToggleSectionReapply();
    }

    if (record.type === 'attributes') {
      const target = record.target;
      if (!target.isConnected) return;
      for (const registration of observedRegistrations) {
        if (!registration.attributes || !registration.attributes.includes(record.attributeName)) continue;
        const attributeCallback = registration.attributeCallback || registration.callback;
        if (collectObservedMatches(target, registration.selector, true).length) {
          dispatchObservedMatch(registration, target, attributeCallback);
        }
      }
      return;
    }

    for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      const nodeConnected = node.isConnected;
      for (const registration of observedRegistrations) {
        if (!registration.insertions) continue;
        if (!nodeConnected && !registration.sectionGate) continue;
        const directMatches = collectObservedMatches(node, registration.selector, false);
        for (const element of directMatches) {
          if (!force && observedElements.has(element)) {
            // A node adopted/reinserted after an earlier dispatch can still have
            // no processed signature (its data was not ready then). Re-run it now
            // instead of waiting for the next route or load rescan.
            if (!element.dataset.pixiv_utils_processed) dispatchObservedMatch(registration, element);
            continue;
          }
          observedElements.add(element);
          dispatchObservedMatch(registration, element);
        }
        // B: the inserted node or a descendant already matched, so the card was
        // dispatched directly; no ancestor can be a *newly* matching wrapper.
        if (directMatches.length) continue;
        // A wrapper that only starts matching once a child is inserted (e.g. an
        // artist popup card whose artwork link/image is added after the wrapper)
        // must be re-evaluated by walking ancestors. A: stop at the first already
        // dispatched ancestor, since everything above it was handled too. Both cuts
        // make this far cheaper than watching per-image attribute churn.
        if (!registration.ancestors) continue;
        let ancestor = node.parentElement;
        for (let depth = 0; ancestor && depth < registration.ancestors; depth++, ancestor = ancestor.parentElement) {
          if (!force && observedElements.has(ancestor)) {
            // Same adopted/unprocessed case as above, one level up.
            if (!ancestor.dataset.pixiv_utils_processed &&
              collectObservedMatches(ancestor, registration.selector, true).length) {
              dispatchObservedMatch(registration, ancestor);
            }
            break;
          }
          if (!collectObservedMatches(ancestor, registration.selector, true).length) continue;
          observedElements.add(ancestor);
          dispatchObservedMatch(registration, ancestor);
          break;
        }
      }
    }
  };

  const flushObservedRecords = () => {
    const records = observedRecords;
    observedRecords = [];
    observedFlushScheduled = false;
    for (const record of records) processObservedMutation(record);
    // A route can complete before late section content mounts. Recheck the
    // section parents only when a mutated subtree has one in its ancestry.
    if (routeSectionScanPending && CONFIG.ENABLE_TOGGLE_BOOKMARKED) {
      const sectionParents = CONFIG.SECTIONS_TOGGLE_BOOKMARKED.map(config => config.selectorParent);
      const matchesSectionParent = element => {
        for (const selector of sectionParents) {
          try {
            if (element.matches(selector)) return true;
          } catch {
            continue;
          }
        }
        return false;
      };
      let sectionParentAdded = false;
      const checkAncestors = element => {
        for (let depth = 0; element && depth < 10; depth += 1, element = element.parentElement) {
          if (matchesSectionParent(element)) return true;
        }
        return false;
      };
      for (const record of records) {
        if (record.type === 'childList') {
          for (const node of record.addedNodes) {
            if (node.nodeType === 1 && checkAncestors(node)) {
              sectionParentAdded = true;
              break;
            }
          }
        } else if (record.target?.nodeType === 1 && checkAncestors(record.target)) {
          sectionParentAdded = true;
        }
        if (sectionParentAdded) break;
      }
      if (sectionParentAdded) {
        initializeToggleSections();
        routeSectionScanPending = !document.querySelector('[data-pixiv_utils_toggle_bookmarked_section]');
      }
    }
    // Controls that appeared for a paused card retry in the same microtask; the
    // forced run bypasses the processed signature so the button step can finish.
    if (pendingControlRetries.size) {
      const cards = [...pendingControlRetries];
      pendingControlRetries.clear();
      for (const card of cards) {
        if (!card.isConnected) continue;
        doImage(card, { isHome, isOwnProfile, forced: true })
          .catch(error => console.warn('[Pixiv Utils]: control retry failed:', error));
      }
    }
    if (toggleSectionRetryPending) retryIncompleteToggleSections();
  };

  const scheduleObservedFlush = () => {
    if (observedFlushScheduled) return;
    observedFlushScheduled = true;
    queueMicrotask(flushObservedRecords);
  };

  const observedObserver = new MutationObserver(records => {
    for (const record of records) observedRecords.push(record);
    scheduleObservedFlush();
  });

  // A route change can adopt cards that existed before the observer saw them and
  // re-render whole containers (the artist bar), so current matches are re-scanned
  // after navigation handlers have run.
  const rescanObservedElements = () => {
    const previousCards = activeRescanCards;
    const previousImageQueue = activeRescanImageQueue;
    activeRescanCards = new WeakSet();
    activeRescanImageQueue = [];
    try {
      for (const registration of observedRescans) {
        if (!registration.insertions) continue;
        let matches;
        try {
          matches = document.querySelectorAll(registration.selector);
        } catch (error) {
          console.error('[Pixiv Utils]: invalid observed selector', registration.selector, error);
          continue;
        }
        for (const element of matches) {
          // A rescan exists to catch nodes the observer never finished (adopted by
          // an SPA route change or lazily mounted, or dispatched while their data
          // was still null). Anything already carrying a processed signature was
          // completed, so re-running it here only costs layout (getBoundingClientRect
          // / getComputedStyle) per card. The WeakSet is not enough: a card can be
          // in it yet still have no signature, which is exactly what a rescan fixes.
          if (element.dataset.pixiv_utils_processed) continue;
          dispatchObservedMatch(registration, element);
        }
      }
    } finally {
      const queuedImages = activeRescanImageQueue;
      activeRescanCards = previousCards;
      activeRescanImageQueue = previousImageQueue;
      if (queuedImages) flushRescanImageQueue(queuedImages);
    }
  };

  // Recycled cards (Vue grid toggles, pagination) keep one node for several
  // artworks, so they must be re-processed when identity or layout changes. The
  // whole batch of attribute changes is drained once per microtask.
  const recycledCandidates = new Set();
  let recycledFlushScheduled = false;
  const scheduleRecycledCheck = () => {
    if (recycledFlushScheduled) return;
    recycledFlushScheduled = true;
    queueMicrotask(() => {
      recycledFlushScheduled = false;
      const candidates = [...recycledCandidates];
      recycledCandidates.clear();
      for (const element of candidates) {
        if (!element.isConnected) continue;
        const grid = element.classList.contains('grid');
        if (element.dataset.pixiv_utils_last_tx === (element.dataset.tx ?? '') &&
          element.dataset.pixiv_utils_last_grid === String(grid)) continue;
        element.dataset.pixiv_utils_last_tx = element.dataset.tx ?? '';
        element.dataset.pixiv_utils_last_grid = String(grid);
        // Do not defer with processNewElement() in case the card is hidden.
        doImage(element, { isHome, isOwnProfile, forced: true });
      }
    });
  };

  const rememberObservedIdentity = element => {
    const tx = element.dataset.tx ?? '';
    if (element.dataset.pixiv_utils_last_tx !== tx) {
      element.dataset.pixiv_utils_last_tx = tx;
    }
    const grid = String(element.classList.contains('grid'));
    if (element.dataset.pixiv_utils_last_grid !== grid) {
      element.dataset.pixiv_utils_last_grid = grid;
    }
  };

  // Card-level registrations. Registered once at boot; route changes only
  // rescan. Rescans are idempotent because doImage skips cards whose processed
  // signature is unchanged.
  const observeImages = () => {
    // Keep the full image selector only for class/data-tx identity changes
    // (recycled cards). It never participates in child-list matching.
    observeElements(CONFIG.SELECTORS_IMAGE, () => {}, {
      insertions: false,
      attributes: ['class', 'data-tx'],
      attributeCallback: element => {
        recycledCandidates.add(element);
        scheduleRecycledCheck();
      }
    });
    // The artist bar gate is registered first so its scoped anchors are claimed
    // before the broader image gates. Then the image gates resolve the image
    // card from whichever concrete anchor matched.
    for (const gateSelector of imageGateGroups.artist) {
      observeElements(gateSelector, element => {
        const artistImage = element.closest(CONFIG.SELECTORS_EXPANDED_VIEW_ARTIST_BOTTOM_IMAGE);
        if (!artistImage) return;
        // Pixiv reuses the artist-bar cards on artwork navigation and removes
        // the injected buttons while keeping the processed signature. Force the
        // card through doImage when an expected button disappeared.
        const needsButtonRefresh = CONFIG.ENABLE_EDIT_BOOKMARK &&
          artistImage.dataset.pixiv_utils_processed &&
          !artistImage.querySelector('.pixiv_utils_edit_bookmark') &&
          !artistImage.closest(SELECTORS_IMAGE_CONTAINER_SIMPLIFIED) &&
          !(isOwnProfile && currentUrl.pathname.includes('/bookmarks/') === false);
        processNewElement(doImage, artistImage, {
          isHome,
          isOwnProfile,
          skipArtistTag: true,
          forced: Boolean(needsButtonRefresh),
          forceImmediate: Boolean(needsButtonRefresh)
        });
        rememberObservedIdentity(artistImage);
      }, { rescan: true, ancestors: 8 });
    }
    for (const gateSelector of imageGateGroups.image) {
      observeElements(gateSelector, element => {
        const image = getObservedImageCard(element);
        if (!image) return;
        // The same card can match more than one image gate. During a single
        // route rescan, one resolved card is enough; mutation and recycled-card
        // paths still dispatch normally outside this scope.
        if (activeRescanCards) {
          if (activeRescanCards.has(image)) {
            rememberObservedIdentity(image);
            return;
          }
          activeRescanCards.add(image);
        }
        // The frame-1 batch already handed this card to doImage. Skip the
        // duplicate callback while that work is still in flight, and once it
        // completed with full metadata; an incomplete run still falls through
        // so hydrated data can replace it.
        if (toggleSectionImageBatchQueued.has(image) &&
          (!image.dataset.pixiv_utils_processed || image.dataset.pixiv_utils_processed.endsWith(':c'))) {
          rememberObservedIdentity(image);
          return;
        }
        // Apply the section's bookmark mode here, before any visibility
        // deferral: a card inserted into an active toggle section must be
        // hidden/shown on frame-1 even while it is still off-screen.
        const toggleMode = getToggleBookmarkedMode(image);
        if (toggleMode !== null) applyToggleBookmarkedFilterToCard(image, toggleMode);
        const forceImmediate = shouldBatchToggleSectionImage(image);
        if (activeRescanImageQueue) {
          activeRescanImageQueue.push({
            image,
            options: { isHome, isOwnProfile, forceImmediate }
          });
        } else {
          processNewElement(doImage, image, {
            isHome,
            isOwnProfile,
            forceImmediate
          });
        }
        rememberObservedIdentity(image);
      }, { rescan: true, ancestors: 8 });
    }
  };

  // Toggle-bookmarked sections use the shared observer (not Sentinel): gate
  // selectors derived once from the configured sections (headers, containers,
  // and concrete descendants of required ancestors) find a section with a
  // couple of registrations instead of one per full :has() parent selector.
  // A resolved gate is cached so repeated insertions do not repeat the lookup.
  const toggleSectionGateResolutions = new WeakMap();
  const isToggleSectionCurrent = (section, sectionConfig) => {
    const marker = section.dataset.pixiv_utils_toggle_bookmarked_section;
    if (!marker || !section.isConnected) return false;
    const container = section.querySelector(sectionConfig.selectorImagesContainer);
    return Boolean(container) &&
      container.dataset.pixiv_utils_toggle_bookmarked_section === marker;
  };
  const resolveToggleSectionFromGate = element => {
    const resolved = toggleSectionGateResolutions.get(element);
    if (resolved &&
      resolved.childCount === element.childElementCount &&
      resolved.matches.length > 0 &&
      resolved.matches.every(({ section, sectionConfig }) =>
        isToggleSectionCurrent(section, sectionConfig))) {
      return;
    }

    const matches = [];
    for (const sectionConfig of CONFIG.SECTIONS_TOGGLE_BOOKMARKED) {
      const parent = element.closest(sectionConfig.selectorParent);
      if (!parent) continue;
      matches.push({ section: parent, sectionConfig });
    }
    for (const match of matches) handleToggleSection(match.section, match.sectionConfig);
    if (matches.length) {
      toggleSectionGateResolutions.set(element, {
        childCount: element.childElementCount,
        matches
      });
    }
  };

  const observeToggleSections = () => {
    if (!CONFIG.ENABLE_TOGGLE_BOOKMARKED) return;
    for (const gateSelector of sectionGateGroups.targets) {
      observeElements(gateSelector, resolveToggleSectionFromGate, { rescan: true, sectionGate: true });
    }
  };

  const handleToggleSection = (section, sectionConfig) => {
    doToggleBookmarkedSection(section, sectionConfig);
    if (section.dataset.pixiv_utils_toggle_bookmarked_section) {
      processToggleSectionImageBatch();
      stopWatchingPendingToggleSection(section);
      return;
    }
    const header = section.querySelector(sectionConfig.selectorHeader);
    const container = section.querySelector(sectionConfig.selectorImagesContainer);
    if (!header || !container) {
      pendingToggleSections.set(section, sectionConfig);
      watchPendingToggleSection(section, sectionConfig);
      scheduleToggleSectionRetry();
    }
  };

  // Binds the observer and registers the card callbacks exactly once, then
  // re-scans current cards. Route changes call it again to rescan the new page.
  const activateObservedImages = () => {
    if (!observedActive) {
      observedObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'data-tx']
      });
      observeImages();
      observedActive = true;
    }
    resetToggleSectionImageBatch();
    rescanObservedElements();
  };

  let imagesIntersectionObserver = null;
  // Track deferred work independently of the observer instance so SPA navigation
  // can transfer connected targets to the replacement instead of dropping them.
  const pendingImageIntersections = new Map();
  let pendingImageCleanupTimer = null;
  const cleanupPendingImageIntersections = () => {
    for (const [element] of pendingImageIntersections) {
      if (element.isConnected) continue;
      pendingImageIntersections.delete(element);
      imagesIntersectionObserver?.unobserve(element);
      delete element.pixiv_utils_intersection_observer;
    }
    if (!pendingImageIntersections.size && pendingImageCleanupTimer !== null) {
      clearInterval(pendingImageCleanupTimer);
      pendingImageCleanupTimer = null;
    }
  };

  const initImagesIntersectionObserver = () => {
    imagesIntersectionObserver?.disconnect();
    const observer = new IntersectionObserver(entries => {
      // A disconnected observer can still deliver already-queued notifications.
      if (observer !== imagesIntersectionObserver) return;
      for (const entry of entries) {
        const opts = pendingImageIntersections.get(entry.target);
        if (!opts) { observer.unobserve(entry.target); continue; }
        if (!entry.target.isConnected) {
          pendingImageIntersections.delete(entry.target);
          observer.unobserve(entry.target);
          delete entry.target.pixiv_utils_intersection_observer;
          continue;
        }
        if (!entry.isIntersecting) continue;
        pendingImageIntersections.delete(entry.target);
        observer.unobserve(entry.target);
        delete entry.target.pixiv_utils_intersection_observer;
        if (typeof opts.func === 'function') opts.func(entry.target, opts.options);
      }
      cleanupPendingImageIntersections();
    }, { delay: 0, threshold: 0 });
    imagesIntersectionObserver = observer;
    cleanupPendingImageIntersections();
    for (const element of pendingImageIntersections.keys()) observer.observe(element);
  };

  let isHome = false;
  let isOwnProfile = false;

  const isOwnProfileByUrl = (url = currentUrl) => {
    if (!cachedOwnUserId) return false;
    const segments = url.pathname.split('/');
    const userIndex = segments.indexOf('users');
    return userIndex !== -1 && segments[userIndex + 1] === String(cachedOwnUserId);
  };

  window.addEventListener('detectnavigate', event => {
    const pendingCount = pendingWaitFors.size;
    for (const pending of [...pendingWaitFors]) finishWaitFor(pending, null);
    if (pendingCount) logDebug(`Cleared ${pendingCount} pending waitFor request(s).`);

    cleanupDetachedElementObservers();

    // Quickly determine page type using current URL.
    isHome = event.detail.newUrl.pathname === '/' || event.detail.newUrl.pathname === '/en/';
    isOwnProfile = !isHome && isOwnProfileByUrl(event.detail.newUrl);

    resetToggleSectionImageBatch(event.detail.newUrl.href);

    // Re-init IntersectionObserver for images.
    initImagesIntersectionObserver();
  });

  // If the router is not available yet, keep the URL event useful for
  // post-route observers by completing it on the next frame.
  window.addEventListener('detectnavigate', event => {
    if (!installNavigationHooks()) scheduleRouteComplete(event.detail.newUrl.href);
  });

  const processNewElement = (func, element, options = {}) => {
    const visible = options.visibility !== undefined
      ? options.visibility
      : isElementPassedOrVisible(element);
    if (options.forceImmediate || visible) {
      if (pendingImageIntersections.delete(element)) {
        imagesIntersectionObserver?.unobserve(element);
        delete element.pixiv_utils_intersection_observer;
        cleanupPendingImageIntersections();
      }
      return func(element, options);
    }
    // The latest requested work supersedes older deferred options for this card.
    const pending = { func, options };
    pendingImageIntersections.set(element, pending);
    element.pixiv_utils_intersection_observer = pending;
    imagesIntersectionObserver?.observe(element);
    if (pendingImageCleanupTimer === null) {
      pendingImageCleanupTimer = setInterval(cleanupPendingImageIntersections, 10000);
    }
  };

  // Read visibility for all queued rescan cards before any doImage write. This
  // avoids forcing a layout per card when a route rescan returns many cards.
  const flushRescanImageQueue = queuedImages => {
    if (!queuedImages.length) return;
    const prepared = [];
    for (const { image, options } of queuedImages) {
      if (!image.isConnected) continue;
      const visibility = options.forceImmediate ? true : isElementPassedOrVisible(image);
      prepared.push({ image, options: { ...options, visibility } });
    }
    for (const { image, options } of prepared) {
      processNewElement(doImage, image, options);
    }
  };

  // A fast scroll jump can move a deferred card from below the viewport to above
  // it without an IntersectionObserver entry ever reporting it as intersecting,
  // so it would stay pending forever. Flush pending cards that are now passed or
  // visible. This is scoped to the deferred set (not a document rescan) and is
  // driven by the scroll-end event.
  let deferredImageFlushFrame = null;
  const flushDeferredImageProcessing = () => {
    deferredImageFlushFrame = null;
    if (!pendingImageIntersections.size) return;
    for (const [element, pending] of [...pendingImageIntersections]) {
      if (!element.isConnected) {
        pendingImageIntersections.delete(element);
        imagesIntersectionObserver?.unobserve(element);
        delete element.pixiv_utils_intersection_observer;
        continue;
      }
      if (!isElementPassedOrVisible(element)) continue;
      pendingImageIntersections.delete(element);
      imagesIntersectionObserver?.unobserve(element);
      delete element.pixiv_utils_intersection_observer;
      if (typeof pending.func === 'function') pending.func(element, pending.options);
    }
    cleanupPendingImageIntersections();
  };
  // Prefer the scroll-end signal so the deferred set is scanned once after the
  // scroll stops, not on every frame. Browsers without scrollend fall back to the
  // rAF-coalesced scroll path. Cards that become visible during the scroll are
  // still handled by the IntersectionObserver.
  const deferredFlushEvent = 'onscrollend' in window ? 'scrollend' : 'scroll';
  window.addEventListener(deferredFlushEvent, () => {
    if (deferredImageFlushFrame !== null) return;
    deferredImageFlushFrame = requestAnimationFrame(flushDeferredImageProcessing);
  }, { passive: true });

  /** FLOATING UI TOOLTIPS (one delegated, reusable instance) **/

  const initFloatingTooltips = () => {
    const tooltipSelector = '[data-pixiv_utils_tooltip]';
    if (typeof FloatingUIDOM === 'undefined' || typeof FloatingUIDOM.computePosition !== 'function') {
      console.error('[Pixiv Utils]: Floating UI unavailable; falling back to native titles.');
      // No further tooltip events are registered if the @require dependency failed.
      for (const element of document.querySelectorAll(tooltipSelector)) {
        element.title = element.dataset.pixiv_utils_tooltip;
      }
      syncActiveFloatingTooltip = element => {
        if (element.dataset.pixiv_utils_tooltip) element.title = element.dataset.pixiv_utils_tooltip;
        else element.removeAttribute('title');
      };
      return;
    }

    const { computePosition, autoUpdate, offset, flip, shift, arrow } = FloatingUIDOM;
    const defaults = ENV_DEFAULTS.FLOATING_TOOLTIPS_OPTIONS;
    let options = defaults;
    try {
      validateFloatingOptions(CONFIG.FLOATING_TOOLTIPS_OPTIONS);
      options = { ...defaults, ...CONFIG.FLOATING_TOOLTIPS_OPTIONS };
    } catch (error) {
      console.warn('[Pixiv Utils]: Invalid Floating UI options; using defaults.', error);
    }

    const mouseDelay = Math.max(0, Number(CONFIG.FLOATING_TOOLTIPS_STATIONARY_DELAY) || 0);
    const showDelay = Math.max(0, Number(CONFIG.FLOATING_TOOLTIPS_SHOW_DELAY) || 0);
    const touchHoldDelay = Math.max(0, Number(CONFIG.FLOATING_TOOLTIPS_TOUCH_HOLD_DELAY) || 0);
    const mouseTolerance = Math.max(0, Number(CONFIG.FLOATING_TOOLTIPS_MOVEMENT_TOLERANCE) || 0);
    const mouseToleranceSq = mouseTolerance * mouseTolerance;
    const touchToleranceSq = Math.max(12, mouseTolerance) ** 2;

    const tooltip = document.createElement('div');
    tooltip.id = 'pixiv-utils-floating-tooltip';
    tooltip.className = 'pixiv-utils-floating-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.style.display = 'none';
    tooltip.style.position = options.strategy;
    tooltip.style.setProperty('--pixiv-utils-floating-max-width', `${options.maxWidth}px`);
    const content = document.createElement('div');
    const arrowElement = document.createElement('div');
    arrowElement.className = 'pixiv-utils-floating-arrow';
    arrowElement.dataset.side = options.placement.split('-')[0];
    arrowElement.setAttribute('aria-hidden', 'true');
    tooltip.append(content, arrowElement);
    document.body.append(tooltip);
    // Reused singleton tooltip: its content churn never contains artwork.
    observedSkipRoots.add(tooltip);

    let activeTarget = null;
    let activeMode = null;
    let pendingTarget = null;
    let pendingTimer = null;
    let hoveredMouseTarget = null;
    let mouseX = 0;
    let mouseY = 0;
    let mouseTracking = false;
    let touchGesture = null;
    let suppressedTouchClick = null;
    let lastTouchAt = -Infinity;
    let stopPositioning = null;
    let activeObserver = null;
    let previousAriaDescription = null;
    let positionSerial = 0;

    const stopMouseTracking = () => {
      if (!mouseTracking) return;
      document.body.removeEventListener('pointermove', trackMouseMovement);
      mouseTracking = false;
    };

    const clearPending = () => {
      clearTimeout(pendingTimer);
      pendingTimer = null;
      pendingTarget = null;
    };

    const hideTooltip = () => {
      ++positionSerial; // Discard already-running computePosition promises.
      stopPositioning?.();
      stopPositioning = null;
      activeObserver?.disconnect();
      activeObserver = null;
      if (activeTarget) {
        if (previousAriaDescription === null) activeTarget.removeAttribute('aria-describedby');
        else activeTarget.setAttribute('aria-describedby', previousAriaDescription);
      }
      previousAriaDescription = null;
      activeTarget = null;
      activeMode = null;
      tooltip.style.display = 'none';
      tooltip.removeAttribute('data-open');
      tooltip.removeAttribute('data-mode');
    };

    const cancelTooltip = () => {
      clearPending();
      stopMouseTracking();
      hoveredMouseTarget = null;
      touchGesture = null;
      suppressedTouchClick = null;
      hideTooltip();
    };

    const isEligible = target => target?.isConnected &&
      Boolean(target.dataset.pixiv_utils_tooltip) &&
      !target.hasAttribute('data-pixiv_utils_toggle_bookmarked_hide');

    // Initial touch coordinates are sometimes unavailable or reported as (0, 0).
    // In that case use the artwork element with 25px less than the user's offset.
    const validTouchPoint = (x, y) => Number.isFinite(x) && Number.isFinite(y) &&
      x >= 0 && y >= 0 && (x !== 0 || y !== 0) &&
      (window.innerWidth <= 0 || x <= window.innerWidth) &&
      (window.innerHeight <= 0 || y <= window.innerHeight);

    const pointReference = (target, x, y) => ({
      contextElement: target,
      getBoundingClientRect: () => ({
        x, y, top: y, bottom: y, left: x, right: x, width: 0, height: 0
      })
    });

    const updatePosition = (reference, target, mainAxisOffset = options.mainAxisOffset) => {
      const request = ++positionSerial;
      computePosition(reference, tooltip, {
        placement: options.placement,
        strategy: options.strategy,
        middleware: [
          offset({ mainAxis: mainAxisOffset, crossAxis: options.crossAxisOffset }),
          flip(),
          shift({ padding: options.shiftPadding }),
          arrow({ element: arrowElement })
        ]
      }).then(({ x, y, placement, middlewareData }) => {
        if (request !== positionSerial || target !== activeTarget || !isEligible(target)) return;
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
        // Reset previous placement's properties when Floating UI flips sides.
        arrowElement.style.top = arrowElement.style.right = '';
        arrowElement.style.bottom = arrowElement.style.left = '';
        const { x: ax, y: ay } = middlewareData.arrow || {};
        if (ax != null) arrowElement.style.left = `${ax}px`;
        if (ay != null) arrowElement.style.top = `${ay}px`;
        const side = placement.split('-')[0];
        const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[side];
        // Half of the 12px arrow box sits beyond the edge, with only its
        // exterior triangle painted. Keep the box square for flip() geometry.
        arrowElement.dataset.side = side;
        arrowElement.style[opposite] = '-6px';
      }).catch(error => logDebug('Floating UI positioning error:', error));
    };

    const showTooltip = (target, mode) => {
      if (!isEligible(target)) return;
      if (activeTarget === target && activeMode === mode) return;
      hideTooltip();
      activeTarget = target;
      activeMode = mode;
      previousAriaDescription = target.getAttribute('aria-describedby');
      const describedBy = previousAriaDescription?.trim();
      if (!describedBy?.split(/\s+/).includes(tooltip.id)) {
        target.setAttribute('aria-describedby', [describedBy, tooltip.id].filter(Boolean).join(' '));
      }
      renderImageTooltip(content, target);
      tooltip.style.display = 'block';
      tooltip.setAttribute('data-open', '');
      tooltip.dataset.mode = mode;

      // Keep the mouse's initial cursor anchor and keyboard's element anchor.
      // Touch uses its original touchstart position when valid, otherwise the
      // artwork bounds with a reduced offset.
      const touch = mode === 'touch' && touchGesture?.target === target ? touchGesture : null;
      const touchPointValid = touch && validTouchPoint(touch.x, touch.y);
      const reference = mode === 'mouse'
        ? pointReference(target, mouseX, mouseY)
        : touchPointValid ? pointReference(target, touch.x, touch.y) : target;
      const mainAxisOffset = mode === 'touch' && !touchPointValid
        ? options.mainAxisOffset - 25
        : options.mainAxisOffset;
      const update = () => {
        if (!isEligible(target)) { hideTooltip(); return; }
        updatePosition(reference, target, mainAxisOffset);
      };
      stopPositioning = autoUpdate(reference, tooltip, update);
      activeObserver = new MutationObserver(() => {
        if (!isEligible(target)) { hideTooltip(); return; }
        renderImageTooltip(content, target);
        update();
      });
      activeObserver.observe(target, {
        attributes: true,
        attributeFilter: ['data-pixiv_utils_tooltip', 'data-pixiv_utils_toggle_bookmarked_hide']
      });
    };

    syncActiveFloatingTooltip = element => {
      if (element !== activeTarget) return;
      if (!isEligible(element)) { hideTooltip(); return; }
      renderImageTooltip(content, element);
      // A content change can affect size before ResizeObserver runs.
      // autoUpdate's ResizeObserver will correct positioning after layout.
    };

    const queueShow = (target, mode, delay) => {
      clearPending();
      if (!isEligible(target)) return;
      pendingTarget = target;
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        if (pendingTarget !== target) return;
        pendingTarget = null;
        if (mode === 'mouse') {
          stopMouseTracking();
          if (hoveredMouseTarget !== target ||
            !target.contains(document.elementFromPoint(mouseX, mouseY))) return;
        } else if (mode === 'focus' && !target.contains(document.activeElement)) return;
        else if (mode === 'touch' && touchGesture?.target !== target) return;
        showTooltip(target, mode);
        if (mode === 'touch' && touchGesture?.target === target) touchGesture.opened = true;
      }, delay);
    };

    const startMouseTracking = () => {
      if (mouseTracking) return;
      document.body.addEventListener('pointermove', trackMouseMovement, { passive: true });
      mouseTracking = true;
    };

    const trackMouseMovement = event => {
      if (event.pointerType !== 'mouse' || !hoveredMouseTarget) return;
      const dx = event.clientX - mouseX;
      const dy = event.clientY - mouseY;
      if (dx * dx + dy * dy < mouseToleranceSq) return;
      mouseX = event.clientX;
      mouseY = event.clientY;
      if (activeMode === 'mouse' && activeTarget === hoveredMouseTarget) return;
      queueShow(hoveredMouseTarget, 'mouse', mouseDelay);
    };

    document.body.addEventListener('pointerover', event => {
      if (event.pointerType !== 'mouse') return;
      const target = event.target.closest?.(tooltipSelector);
      if (!target || target === hoveredMouseTarget) return;
      // Mouse entry should not interrupt an existing keyboard-focus tooltip.
      if (target === activeTarget && activeMode === 'focus') {
        hoveredMouseTarget = target;
        return;
      }
      cancelTooltip();
      hoveredMouseTarget = target;
      mouseX = event.clientX;
      mouseY = event.clientY;
      startMouseTracking();
      queueShow(target, 'mouse', mouseDelay);
    });

    document.body.addEventListener('pointerout', event => {
      if (event.pointerType !== 'mouse' || !hoveredMouseTarget ||
        !hoveredMouseTarget.contains(event.target) ||
        hoveredMouseTarget.contains(event.relatedTarget)) return;
      clearPending();
      stopMouseTracking();
      if (activeMode === 'mouse') hideTooltip();
      hoveredMouseTarget = null;
    });

    // Touch is a deliberate long-press gesture, not a delayed tap. Keep its
    // state separate from pointer hover/focus so normal taps still navigate.
    const rememberTouchClick = (target, x, y) => {
      suppressedTouchClick = {
        target, x, y, hasPosition: validTouchPoint(x, y), until: Date.now() + 1000
      };
    };

    // Capture before Pixiv's delegated link handlers; suppress only the click
    // produced by a consumed touch gesture, never arbitrary later clicks.
    window.addEventListener('click', event => {
      const suppressed = suppressedTouchClick;
      if (!suppressed) return;
      if (Date.now() > suppressed.until) { suppressedTouchClick = null; return; }
      if (event.pointerType && event.pointerType !== 'touch') return;
      const dx = event.clientX - suppressed.x;
      const dy = event.clientY - suppressed.y;
      if ((suppressed.hasPosition && validTouchPoint(event.clientX, event.clientY) &&
        dx * dx + dy * dy > 25 ** 2) ||
        !(suppressed.target === event.target || suppressed.target.contains?.(event.target) ||
          event.target.contains?.(suppressed.target))) return;
      suppressedTouchClick = null;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    // The tooltip itself consumes its dismissal tap; the underlying artwork
    // never receives the event, even if the tooltip overlaps its link.
    tooltip.addEventListener('click', event => {
      if (activeMode !== 'touch') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      hideTooltip();
    });
    tooltip.addEventListener('pointerdown', event => {
      if (activeMode === 'touch') event.stopPropagation();
    });
    tooltip.addEventListener('touchstart', event => {
      if (activeMode === 'touch') event.stopPropagation();
    }, { passive: true });

    document.body.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch') return;
      const target = event.target.closest?.(tooltipSelector);
      if (!target || (activeTarget && activeTarget !== target)) cancelTooltip();
    });

    document.body.addEventListener('touchstart', event => {
      lastTouchAt = Date.now();
      // A new physical gesture must not inherit a previous hold's click guard.
      suppressedTouchClick = null;
      clearPending();
      touchGesture = null;
      if (event.touches.length !== 1 || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const target = event.target.closest?.(tooltipSelector);
      // A touch outside an already-open popover closes it and consumes the
      // tap. A long hold can still open a different artwork immediately.
      if (activeMode === 'touch') {
        rememberTouchClick(event.target, touch.clientX, touch.clientY);
        hideTooltip();
      } else if (activeMode) hideTooltip();
      stopMouseTracking();
      hoveredMouseTarget = null;
      if (!isEligible(target)) return;
      const hasPosition = validTouchPoint(touch.clientX, touch.clientY);
      touchGesture = {
        id: touch.identifier,
        target,
        x: touch.clientX,
        y: touch.clientY,
        moveX: hasPosition ? touch.clientX : null,
        moveY: hasPosition ? touch.clientY : null,
        opened: false
      };
      queueShow(target, 'touch', touchHoldDelay);
    }, { passive: true });

    document.body.addEventListener('touchmove', event => {
      const gesture = touchGesture;
      if (!gesture) return;
      if (event.touches.length !== 1) {
        clearPending();
        touchGesture = null;
        return;
      }
      const touch = [...event.changedTouches].find(item => item.identifier === gesture.id);
      if (!touch) return;
      // If touchstart reported invalid coordinates, establish a movement
      // baseline from the first valid touchmove without changing the anchor.
      if (!validTouchPoint(touch.clientX, touch.clientY)) return;
      if (gesture.moveX === null) {
        gesture.moveX = touch.clientX;
        gesture.moveY = touch.clientY;
        return;
      }
      const dx = touch.clientX - gesture.moveX;
      const dy = touch.clientY - gesture.moveY;
      if (dx * dx + dy * dy >= touchToleranceSq) {
        clearPending();
        touchGesture = null;
        if (gesture.opened && activeMode === 'touch') hideTooltip();
      }
    }, { passive: true });

    const finishTouch = event => {
      const gesture = touchGesture;
      if (!gesture || ![...event.changedTouches].some(item => item.identifier === gesture.id)) return;
      if (gesture.opened || (activeTarget === gesture.target && activeMode === 'touch')) {
        rememberTouchClick(gesture.target, gesture.x, gesture.y);
      }
      clearPending();
      touchGesture = null;
      // A completed long press stays open until deliberately dismissed.
    };
    document.body.addEventListener('touchend', finishTouch);
    document.body.addEventListener('touchcancel', finishTouch);

    // Native long-press context menus do not dismiss touch tooltips.
    // touchend/touchcancel will finish the gesture but leave an opened tooltip
    // visible until the user dismisses it normally.

    // Never leave a touch popover floating over content after scrolling.
    document.addEventListener('scroll', () => {
      if (touchGesture) { clearPending(); touchGesture = null; }
      if (activeMode === 'touch') hideTooltip();
    }, true);

    document.body.addEventListener('focusin', event => {
      // Mobile browsers may focus a link after pointerdown; don't double-schedule.
      if (Date.now() - lastTouchAt < 700) return;
      const target = event.target.closest?.(tooltipSelector);
      if (!target) return;
      if (activeTarget === target) return;
      if (activeTarget) hideTooltip();
      queueShow(target, 'focus', showDelay);
    });

    document.body.addEventListener('focusout', event => {
      const target = event.target.closest?.(tooltipSelector);
      if (!target || target.contains(event.relatedTarget)) return;
      if (pendingTarget === target) clearPending();
      if (activeTarget === target && activeMode === 'focus') hideTooltip();
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') cancelTooltip();
    });
    window.addEventListener('detectnavigate', cancelTooltip);
    window.addEventListener('pagehide', cancelTooltip);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancelTooltip();
    });
  };

  /** SENTINEL **/

  waitPageLoaded().then(() => {
    const layout = getPixivLayout();
    if (!layout) {
      log('Unsupported Pixiv layout. Script has terminated early.');
      return;
    }

    GM_addStyle(mainStyle);
    registerSettingsMenuCommand();
    registerCacheMenuCommand();
    updateToggleBlockedMenuCommand();

    if (selectorsCacheRebuiltNeedsToast) {
      selectorsCacheRebuiltNeedsToast = false;
      showToast(tr('toast.selectorsRebuilt'));
    }

    // A single reusable tooltip serves all elements through event delegation.
    if (CONFIG.ENABLE_FLOATING_TOOLTIPS) initFloatingTooltips();

    // Immediately attempt to cache user ID and/or CSRF token.
    try {
      ensurePixivCredentials();
    } catch (error) {
      console.error(error);
    }

    // Immediately attempt to determine page type.
    isHome = Boolean(document.querySelector(CONFIG.SELECTORS_HOME));
    isOwnProfile = isOwnProfileByUrl() || Boolean(document.querySelector(CONFIG.SELECTORS_OWN_PROFILE));

    logDebug(`Pixiv layout: ${layout}`);

    sentinel.on(CONFIG.SELECTORS_HOME, () => { isHome = true; });
    sentinel.on(CONFIG.SELECTORS_OWN_PROFILE, () => { isOwnProfile = true; });

    // Init IntersectionObserver for images.
    initImagesIntersectionObserver();

    // Wrap sentinel callbacks to avoid unhandled async rejections.
    const originalSentinelOn = sentinel.on.bind(sentinel);
    sentinel.on = (selector, callback) => originalSentinelOn(selector, element => {
      try {
        const result = callback(element);
        if (result && typeof result.then === 'function') {
          result.catch(error => console.warn('[Pixiv Utils]: sentinel callback failed:', error));
        }
      } catch (error) {
        console.warn('[Pixiv Utils]: sentinel callback failed:', error);
      }
    });

    // Expanded View Controls
    sentinel.on(CONFIG.SELECTORS_EXPANDED_VIEW_CONTROLS, element => {
      doExpandedViewControls(element);
    });

    // Toggle sections are registered first so a section is initialized in the
    // same batch its cards are inserted. Image cards then process with the
    // section's mode already available (frame-1 filtering for active sections).
    observeToggleSections();

    // Images and the expanded view's artist bottom images go through the shared
    // MutationObserver (frame-1 matching, recycled-card re-checks, and route
    // rescans) instead of Sentinel. This also runs the initial scan for cards
    // that were rendered before the script booted.
    activateObservedImages();

    // Initial hydration can finish after DOMContentLoaded (notably the rankings
    // page, whose section wrapper becomes matchable late). Router readiness is
    // the primary signal; load/rAF remains the no-router fallback.
    const rescanAfterInitialLoad = () => {
      installNavigationHooks();
      rescanObservedElements();
      if (CONFIG.ENABLE_TOGGLE_BOOKMARKED) initializeToggleSections();
      requestAnimationFrame(() => rescanObservedElements());
    };
    if (document.readyState === 'complete') rescanAfterInitialLoad();
    else window.addEventListener('load', rescanAfterInitialLoad, { once: true });

    // After a completed route, re-scan the current cards: route-adopted cards
    // may have existed before the observer saw them, and the artist bar is
    // rebuilt as a whole. The router complete event is after Pixiv's own
    // navigation instead of the early history/popstate write.
    window.addEventListener('detectnavigatecomplete', () => {
      activateObservedImages();
      if (CONFIG.ENABLE_TOGGLE_BOOKMARKED) {
        reapplyToggleBookmarkedSections();
        routeSectionScanPending = !document.querySelector('[data-pixiv_utils_toggle_bookmarked_section]');
      }
    });

    installNavigationHooks();

    // Multi View Entries
    sentinel.on(CONFIG.SELECTORS_MULTI_VIEW, element => {
      processNewElement(doMultiView, element, { isHome });
    });

    // Toggle Bookmarked Sections are registered with the shared observer in
    // observeToggleSections() above, so no Sentinel registration is needed.

    // Tag Buttons
    if (PIXIV_BLOCKED_TAGS_STRING.size || PIXIV_BLOCKED_TAGS_REGEXP.length) {
      sentinel.on(CONFIG.SELECTORS_TAG_BUTTON, element => {
        processNewElement(doTagButton, element);
      });
    }

    // Comments
    if (CONFIG.LINK_COMMENT_USERNAMES) {
      sentinel.on(CONFIG.SELECTORS_COMMENT, element => {
        processNewElement(doComment, element);
      });
    }

    // Users
    if (PIXIV_BLOCKED_USERS_SET.size) {
      sentinel.on(CONFIG.SELECTORS_RECOMMENDED_USER_CONTAINER, element => {
        processNewElement(doRecommendedUser, element);
      });
    }

    // Dates
    if (CONFIG.DATE_CONVERSION) {
      sentinel.on([
        `:has(> :is(${CONFIG.SELECTORS_DATE})):not(:has(> [data-pixiv_utils_duplicate_date]))`,
        `.reupload-info:has(${SELECTORS_DATE_ORIGINAL})`,
        `[class*="reupload-info_"]:has(${SELECTORS_DATE_ORIGINAL})`
      ], element => {
        const date = element.querySelector(SELECTORS_DATE_ORIGINAL);
        if (date) {
          convertDate(date);
        }
      });
    }

    // UTags Integration
    if (CONFIG.UTAGS_INTEGRATION) {
      sentinel.on(SELECTORS_UTAGS, element => {
        doUtags(element, { isOwnProfile });
      });
    }

    setupKeybinds();
    log('Started.');

    if (_debugMode) {
      setInterval(() => {
        if (pendingWaitFors.size) {
          logDebug('waitFor', pendingWaitFors.values().next().value.element);
        }
      }, WAIT_FOR_POLL);
    }
  });

  /** KEYBINDS **/

  const setupKeybinds = () => {
    if (!CONFIG.ENABLE_KEYBINDS) {
      logDebug('Keybinds disabled.');
      return;
    }

    const selectors = {
      editBookmark: CONFIG.SELECTORS_EXPANDED_VIEW_CONTROLS
        .split(', ').map(s => `${s} .pixiv_utils_edit_bookmark`).join(', ')
    };

    const onCooldown = {};

    // Default to 1 second cooldown in between keybind event.
    const processKeyEvent = (id, element, cooldown = 1000) => {
      if (!element) {
        return false;
      }

      if (onCooldown[id]) {
        tlog(`"${id}" keybind still on cooldown.`);
        return false;
      }

      if (cooldown > 0) {
        onCooldown[id] = true;
        setTimeout(() => { onCooldown[id] = false; }, cooldown);
      }

      element.click();
      logDebug('Keybind processed', { id, element });
    };

    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.repeat || event.metaKey) {
        return;
      }

      // Ignore keybinds during IME composition and when focused on an interactive
      // control (input, textarea, select, or editable element).
      if (event.isComposing || event.keyCode === 229) {
        return;
      }

      if (document.activeElement &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) ||
          document.activeElement.isContentEditable)) {
        return;
      }

      if (event.key === 'b' || event.key === 'B') {
        // "Shift+B" for Edit Bookmark.
        // Pixiv has built-in keybind "B" for just bookmarking.

        // Ignore "Ctrl" and "Alt".
        if (event.ctrlKey || event.altKey) {
          return;
        }

        // "Shift+B": Edit bookmark.
        if (event.shiftKey) {
          event.stopPropagation();
          const element = document.querySelector(selectors.editBookmark);
          return processKeyEvent('bookmarkEdit', element);
        }

        // "B": Scroll to image, only if it has not been scrolled away.
        // In conjunction with Pixiv's built-in keybind.
        const largeImage = document.querySelector('img[src*="p0_master"], img[src*="p0_original"]');
        if (largeImage) {
          const rect = largeImage.getBoundingClientRect();
          if (rect?.top > 0) {
            largeImage.scrollIntoView({ behavior: 'smooth' });
          }
        }
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        // "Arrow Left" and "Arrow Right" for navigating pages.

        // Ignore "Ctrl", "Alt", and "Shift".
        if (event.ctrlKey || event.altKey || event.shiftKey) {
          return;
        }

        let element;
        if (currentUrl.pathname.includes('/users/')) {
          // On artist profile pages.
          if (event.key === 'ArrowLeft') {
            element = document.querySelector('a[aria-label="Previous"][href]:not([hidden]), a[href]:not([hidden]):has(> pixiv-icon[name$="Prev"]');
          } else if (event.key === 'ArrowRight') {
            element = document.querySelector('a[aria-label="Next"][href]:not([hidden]), a[href]:not([hidden]):has(> pixiv-icon[name$="Next"]');
          }
        } else if (currentUrl.pathname.includes('/tags/') ||
          currentUrl.pathname.startsWith('/bookmark_new_illust.php')) {
          // On tags and "Newest by followed" pages.
          if (event.key === 'ArrowLeft') {
            element = document.querySelector('nav > a[aria-disabled="false"][href*="?p="]:first-child');
          } else if (event.key === 'ArrowRight') {
            element = document.querySelector('nav > a[aria-disabled="false"][href*="?p="]:last-child');
          }
        } else if (currentUrl.pathname.startsWith('/ranking.php')) {
          // On rankings pages.
          if (event.key === 'ArrowLeft') {
            element = document.querySelector('div > a:has(> div.icon-v1-prev)');
          } else if (event.key === 'ArrowRight') {
            element = document.querySelector('div > a:has(> div.icon-v1-next)');
          }
        }

        if (element) {
          return processKeyEvent('pageNavigate', element, 100);
        }
      }
    });

    logDebug('Listening for keybinds.');
  };
})();
