// ==UserScript==
// @name         TweetXer
// @namespace    https://github.com/BobbyWibowo
// @version      0.11.0
// @description  Delete all your Tweets for free.
// @author       Luca, dbort, pReya, Micolithe, STrRedWolf, Bobby Wibowo
// @license      NoHarm-draft
// @match        https://x.com/*
// @match        https://mobile.x.com/*
// @match        https://twitter.com/*
// @match        https://mobile.twitter.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=twitter.com
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @supportURL   https://github.com/BobbyWibowo/userscripts/issues
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const TweetsXer = {
    version: typeof GM_info !== 'undefined' ? GM_info.script.version : 'unknown',
    TweetCount: 0,
    dId: 'exportUpload',
    tIds: [],
    tId: '',
    more: '[data-testid="tweet"] [data-testid="caret"]',
    skip: 0,
    total: 0,
    dCount: 0,
    deleteURL: '/i/api/graphql/VaenaVgh5q5ih7kvyVjgtg/DeleteTweet',
    unfavURL: '/i/api/graphql/ZYKSe-w7KEslx3JhSIk5LA/UnfavoriteTweet',
    deleteMessageURL: '/i/api/graphql/BJ6DtxA2llfjnRoRjaiIiw/DMMessageDeleteMutation',
    deleteConvoURL: '/i/api/1.1/dm/conversation/USER_ID-CONVERSATION_ID/delete.json',
    deleteDMsOneByOne: false,
    username: '',
    action: '',
    bookmarksURL: '/i/api/graphql/L7vvM2UluPgWOW4GDvWyvw/Bookmarks?',
    bookmarks: [],
    bookmarksNext: '',
    baseUrl: 'https://x.com',
    authorization: 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
    ct0: false,
    transaction_id: '',

    promptId: 'tweetsXer_prompt',
    errorId: 'tweetsXer_error',
    starting: false,
    progressListener: null,
    stopRequested: false,

    // Timer worker state (see sleep())
    timerWorker: null,
    timerWorkerFailed: false,
    timerCallbacks: new Map(),
    timerSeq: 0,

    // Incremented on every smoothScrollTo() call so a newer scroll cancels an older one
    scrollToken: 0,
    lastRequestStartedAt: 0,

    // Request pacing (avoid tripping rate limits)
    requestDelayMs: 1000,
    requestJitterMs: 300,
    retryInitialDelayMs: 2000,
    retryMaxDelayMs: 5 * 60 * 1000,
    retryJitterMs: 5000,
    requestTimeoutMs: 10000,
    rateLimitMaxWaitMs: 30 * 60 * 1000,
    maxRetriesPerItem: 3,
    maxConsecutiveFailures: 5,
    maxConsecutiveRateLimits: 10,

    // Per-item retry bookkeeping, so a failing request is never silently dropped
    requestAttempts: new Map(),
    failedIds: new Set(),

    running: false,
    runToken: 0,
    controlsReady: false,
    promptShowsError: false,

    // Runs on every page load. Nothing is started and no banner is shown; the user only gets
    // a small dismissible prompt, and the banner opens via the userscript manager's menu.
    boot () {
      this.injectStyles();
      if (typeof GM_registerMenuCommand === 'function') {
        if (this.running) return;
        GM_registerMenuCommand('Start TweetXer', () => this.init());
        GM_registerMenuCommand('Stop TweetXer', () => this.stop());
        this.showPrompt('TweetXer is installed but idle. To use it, open your userscript manager\'s menu and choose "Start TweetXer". Not using it? You can disable the script.');
      } else {
        this.showPrompt('TweetXer needs a userscript manager that supports menu commands (for example Tampermonkey or Violentmonkey), so it can\'t be started here.');
      }
    },

    // Injects TweetXer's own stylesheet once. X's layouts (especially the new one)
    // reset or restyle native controls aggressively, so every banner/prompt element
    // gets explicit styling here instead of relying on browser defaults.
    injectStyles () {
      if (document.getElementById('tweetsXer_styles')) return;
      const style = document.createElement('style');
      style.id = 'tweetsXer_styles';
      style.textContent = `
        /* Design tokens (light). X's new layout exposes html[data-theme]. */
        #${this.dId}, #${this.dId}_progress, #${this.promptId} {
          --tx-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          --tx-surface: #ffffff;
          --tx-surface-2: #f7f9f9;
          --tx-hover: #eff3f4;
          --tx-text: #0f1419;
          --tx-secondary: #536471;
          --tx-border: #cfd9de;
          --tx-accent: #1d9bf0;
          --tx-track: #e1e8ed;
          --tx-danger-bg: #fdecec;
          --tx-danger-text: #b42318;
          --tx-danger-border: #f5c2c0;
          --tx-shadow: 0 1px 3px rgba(0, 0, 0, .08);
          /* Left nav + main timeline + right sidebar (measured live at 1280px) */
          --tx-content-max: 1280px;
        }
        @media (prefers-color-scheme: dark) {
          #${this.dId}, #${this.dId}_progress, #${this.promptId} {
            --tx-surface: #000000;
            --tx-surface-2: #16181c;
            --tx-hover: #181818;
            --tx-text: #e7e9ea;
            --tx-secondary: #71767b;
            --tx-border: #2f3336;
            --tx-track: #2f3336;
            --tx-danger-bg: #2f1a1a;
            --tx-danger-text: #fca5a5;
            --tx-danger-border: #5b2a2a;
            --tx-shadow: 0 1px 3px rgba(0, 0, 0, .6);
          }
        }
        html[data-theme="dark"] #${this.dId}, html[data-theme="dark"] #${this.dId}_progress, html[data-theme="dark"] #${this.promptId} {
          --tx-surface: #000000;
          --tx-surface-2: #16181c;
          --tx-hover: #181818;
          --tx-text: #e7e9ea;
          --tx-secondary: #71767b;
          --tx-border: #2f3336;
          --tx-track: #2f3336;
          --tx-danger-bg: #2f1a1a;
          --tx-danger-text: #fca5a5;
          --tx-danger-border: #5b2a2a;
          --tx-shadow: 0 1px 3px rgba(0, 0, 0, .6);
        }
        html[data-theme="light"] #${this.dId}, html[data-theme="light"] #${this.dId}_progress, html[data-theme="light"] #${this.promptId} {
          --tx-surface: #ffffff;
          --tx-surface-2: #f7f9f9;
          --tx-hover: #eff3f4;
          --tx-text: #0f1419;
          --tx-secondary: #536471;
          --tx-border: #cfd9de;
          --tx-track: #e1e8ed;
          --tx-danger-bg: #fdecec;
          --tx-danger-text: #b42318;
          --tx-danger-border: #f5c2c0;
          --tx-shadow: 0 1px 3px rgba(0, 0, 0, .08);
        }

        /* Banner shell */
        #${this.dId} {
          position: relative;
          z-index: 99999;
          box-sizing: border-box;
          margin: 0;
          padding: 0;
          background: var(--tx-surface);
          color: var(--tx-text);
          border-bottom: 1px solid var(--tx-border);
          box-shadow: var(--tx-shadow);
          font-family: var(--tx-font);
          font-size: 14px;
          line-height: 1.4;
          text-align: start;
        }
        #${this.dId} * { box-sizing: border-box; }
        #${this.dId} h2, #${this.dId} h3, #${this.dId} p, #${this.dId} ul, #${this.dId} li,
        #${this.dId} label, #${this.dId} span, #${this.dId} small {
          margin: 0;
          padding: 0;
          font: inherit;
          color: inherit;
        }
        #${this.dId} .tx-inner {
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-width: var(--tx-content-max);
          margin: 0 auto;
          padding: 12px 16px 14px;
        }
        #${this.dId} .tx-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-height: 24px;
        }
        #${this.dId} .tx-title {
          font-size: 18px;
          font-weight: 800;
          line-height: 1.2;
          letter-spacing: -.01em;
        }
        #${this.dId} .tx-info {
          font-size: 13px;
          color: var(--tx-secondary);
        }
        #${this.dId} .tx-start {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        #${this.dId} .tx-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
        }
        #${this.dId} .tx-advanced {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--tx-border);
        }
        #${this.dId} .tx-advanced[hidden] { display: none; }
        #${this.dId} .tx-section {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 12px;
          border: 1px solid var(--tx-border);
          border-radius: 14px;
          background: var(--tx-surface-2);
        }
        #${this.dId} .tx-section-title {
          font-size: 14px;
          font-weight: 700;
          line-height: 1.3;
        }
        #${this.dId} .tx-text {
          font-size: 13px;
          color: var(--tx-secondary);
        }
        #${this.dId} .tx-list {
          padding-inline-start: 18px;
          list-style: disc outside;
        }
        #${this.dId} .tx-list li { margin: 2px 0; }
        #${this.dId} .tx-version {
          font-size: 12px;
          color: var(--tx-secondary);
        }

        /* Buttons (X-style pills, no native rendering) */
        #${this.dId} .tx-btn {
          appearance: none;
          -webkit-appearance: none;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          margin: 0;
          padding: 0 16px;
          min-height: 34px;
          border: 1px solid var(--tx-border);
          border-radius: 9999px;
          background: var(--tx-surface);
          color: var(--tx-text);
          font-family: var(--tx-font);
          font-size: 14px;
          font-weight: 600;
          line-height: 1;
          text-align: center;
          white-space: nowrap;
          cursor: pointer;
          user-select: none;
        }
        #${this.dId} .tx-btn:hover:not(:disabled) { background: var(--tx-hover); }
        #${this.dId} .tx-btn:active:not(:disabled) { transform: translateY(1px); }
        #${this.dId} .tx-btn:focus-visible { outline: 2px solid var(--tx-accent); outline-offset: 2px; }
        #${this.dId} .tx-btn:disabled { opacity: .5; cursor: not-allowed; }

        #${this.dId} .tx-link {
          appearance: none;
          -webkit-appearance: none;
          display: inline;
          margin: 0;
          padding: 0;
          border: 0;
          background: none;
          color: var(--tx-accent);
          font-family: var(--tx-font);
          font-size: 14px;
          font-weight: 700;
          line-height: inherit;
          text-align: start;
          cursor: pointer;
        }
        #${this.dId} .tx-link:hover { text-decoration: underline; }
        #${this.dId} .tx-link:focus-visible { outline: 2px solid var(--tx-accent); outline-offset: 2px; border-radius: 4px; }

        /* File picker: hidden native input + styled label button */
        #${this.dId} .tx-file { position: relative; display: inline-flex; }
        #${this.dId} .tx-file-input {
          position: absolute;
          width: 1px;
          height: 1px;
          margin: -1px;
          padding: 0;
          border: 0;
          overflow: hidden;
          clip: rect(0 0 0 0);
          clip-path: inset(50%);
          white-space: nowrap;
        }
        #${this.dId} .tx-file-input:focus-visible + .tx-file-btn { outline: 2px solid var(--tx-accent); outline-offset: 2px; }
        #${this.dId} .tx-file-input:disabled + .tx-file-btn { opacity: .5; cursor: not-allowed; }
        #${this.dId} .tx-file-btn { cursor: pointer; }

        /* Inputs */
        #${this.dId} .tx-field { display: flex; flex-direction: column; gap: 6px; }
        #${this.dId} .tx-label { font-size: 13px; color: var(--tx-secondary); }
        #${this.dId} .tx-input {
          appearance: none;
          -webkit-appearance: none;
          box-sizing: border-box;
          width: 180px;
          max-width: 100%;
          margin: 0;
          padding: 8px 12px;
          border: 1px solid var(--tx-border);
          border-radius: 10px;
          background: var(--tx-surface);
          color: var(--tx-text);
          font-family: var(--tx-font);
          font-size: 14px;
          line-height: 1.2;
        }
        #${this.dId} .tx-input:focus-visible { outline: 2px solid var(--tx-accent); outline-offset: 1px; border-color: var(--tx-accent); }
        #${this.dId} .tx-input::-webkit-outer-spin-button,
        #${this.dId} .tx-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }

        /* Checkboxes */
        #${this.dId} .tx-check {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          font-size: 14px;
          cursor: pointer;
        }
        #${this.dId} .tx-checkbox {
          appearance: none;
          -webkit-appearance: none;
          flex: 0 0 auto;
          box-sizing: border-box;
          width: 18px;
          height: 18px;
          margin: 1px 0 0;
          padding: 0;
          border: 2px solid var(--tx-border);
          border-radius: 5px;
          background: var(--tx-surface) center / 12px 12px no-repeat;
          cursor: pointer;
        }
        #${this.dId} .tx-checkbox:checked {
          border-color: var(--tx-accent);
          background-color: var(--tx-accent);
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath fill='none' stroke='%23fff' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' d='M3 8.5l3 3 7-7'/%3E%3C/svg%3E");
        }
        #${this.dId} .tx-checkbox:focus-visible { outline: 2px solid var(--tx-accent); outline-offset: 2px; }
        #${this.dId} .tx-checkbox:disabled { opacity: .5; cursor: not-allowed; }

        /* Inline problem message */
        #${this.errorId} {
          margin: 0;
          padding: 8px 12px;
          border: 1px solid var(--tx-danger-border);
          border-radius: 10px;
          background: var(--tx-danger-bg);
          color: var(--tx-danger-text);
          font-size: 13px;
          font-weight: 600;
        }

        /* Fixed progress bar (lives outside the banner) */
        #${this.dId}_progress {
          position: fixed;
          left: 0;
          right: 0;
          top: 0;
          z-index: 99999;
          box-sizing: border-box;
          padding: 6px max(16px, calc((100% - var(--tx-content-max)) / 2)) 8px;
          background: var(--tx-surface);
          color: var(--tx-text);
          border-bottom: 1px solid var(--tx-border);
          box-shadow: var(--tx-shadow);
          font-family: var(--tx-font);
          font-size: 12px;
          line-height: 1.4;
        }
        #progressbar {
          display: block;
          width: 100%;
          height: 8px;
          appearance: none;
          -webkit-appearance: none;
          border: 0;
          border-radius: 9999px;
          overflow: hidden;
          background: var(--tx-track);
        }
        #progressbar::-webkit-progress-bar { background: var(--tx-track); border-radius: 9999px; }
        #progressbar::-webkit-progress-value { background: var(--tx-accent); border-radius: 9999px; }
        #progressbar::-moz-progress-bar { background: var(--tx-accent); border-radius: 9999px; }
        #${this.dId}_progress_text {
          display: block;
          margin-top: 4px;
          color: var(--tx-secondary);
          font-size: 12px;
          line-height: 1.4;
        }

        /* Corner prompt/toast */
        #${this.promptId} {
          position: fixed;
          right: 16px;
          bottom: 16px;
          z-index: 99999;
          box-sizing: border-box;
          max-width: 340px;
          padding: 12px 40px 12px 14px;
          background: var(--tx-surface);
          color: var(--tx-text);
          border: 1px solid var(--tx-border);
          border-radius: 16px;
          box-shadow: 0 4px 16px rgba(0, 0, 0, .18);
          font-family: var(--tx-font);
          font-size: 13px;
          line-height: 1.45;
          text-align: start;
        }
        #${this.promptId} button {
          position: absolute;
          top: 6px;
          right: 6px;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          margin: 0;
          padding: 0;
          appearance: none;
          -webkit-appearance: none;
          border: 0;
          border-radius: 9999px;
          background: transparent;
          color: var(--tx-secondary);
          font-family: var(--tx-font);
          font-size: 18px;
          line-height: 1;
          cursor: pointer;
        }
        #${this.promptId} button:hover { background: var(--tx-hover); color: var(--tx-text); }
        #${this.promptId} button:focus-visible { outline: 2px solid var(--tx-accent); outline-offset: 2px; }
      `;
      (document.head || document.documentElement).appendChild(style);
    },

    // Shows (or updates) the small info box. It doesn't remember being dismissed.
    showPrompt (text) {
      this.promptShowsError = false;
      const existing = document.getElementById(this.promptId);
      if (existing) existing.remove();
      let box = document.getElementById(this.promptId);
      if (!box) {
        box = document.createElement('div');
        box.id = this.promptId;
        box.setAttribute('role', 'status');
        box.setAttribute('aria-live', 'polite');

        const message = document.createElement('div');
        message.id = `${this.promptId}_text`;

        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '\u00d7';
        close.title = 'Dismiss';
        close.setAttribute('aria-label', 'Dismiss');
        close.addEventListener('click', () => this.hidePrompt());

        box.append(message, close);
        document.body.appendChild(box);
      }
      document.getElementById(`${this.promptId}_text`).textContent = text;
    },

    hidePrompt () {
      const box = document.getElementById(this.promptId);
      if (box) box.remove();
    },

    // Clears everything that is specific to one run, so "Stop" followed by
    // "Start" can never inherit counters, queues, or retry state.
    resetState () {
      this.tIds = [];
      this.tId = '';
      this.dCount = 0;
      this.total = 0;
      this.skip = 0;
      this.action = '';
      this.lastRequestStartedAt = 0;
      this.scrollToken = 0;
      this.bookmarks = [];
      this.bookmarksNext = '';
      this.requestAttempts = new Map();
      this.failedIds = new Set();
      this.running = false;
      this.controlsReady = false;
      this.stopRequested = false;
    },

    // Opens the banner. Triggered by the userscript manager's "Start TweetXer" menu command.
    async init () {
      if (this.starting || this.running || document.getElementById(this.dId)) return; // already starting or open
      this.starting = true;
      try {
        this.baseUrl = `https://${window.location.hostname}`;
        this.showPrompt('Starting TweetXer...');

        // Only continue on your own profile. A cold profile load can take a few
        // seconds, so give the edit-profile button a couple of chances before
        // giving up. (The new layout has no <header>, so do not wait on one.)
        let ownProfile = null;
        for (let attempt = 0; attempt < 2 && !ownProfile; attempt++) {
          if (attempt > 0) this.showPrompt('Still waiting for your profile to load...');
          ownProfile = await waitForElemToExist('[data-testid="editProfileButton"]', attempt === 0 ? 3000 : 5000).catch(() => null);
        }
        if (!ownProfile) {
          this.showPrompt('TweetXer can only start on your own profile page. Open your profile, then choose "Start TweetXer" in your userscript manager again.');
          return;
        }
        this.hidePrompt();

        // Needed by every action, so set them before the banner becomes usable
        this.ct0 = this.getCookie('ct0');
        if (!this.ct0) {
          this.showPrompt('TweetXer could not read your session cookie (ct0), so every request would fail. Reload x.com, make sure cookies are allowed, and try again.');
          return;
        }
        this.username = window.location.pathname.split('/')[1];
        this.resetState();
        this.createUploadForm();
        await this.getTweetCount();
      } finally {
        this.starting = false;
      }
    },

    // Browsers throttle main-thread timers in background tabs (to ~1/sec, and to ~1/min
    // after a few minutes hidden). Timers inside a dedicated Worker are generally exempt,
    // so sleep() is routed through a tiny Blob worker. If the worker can't be created
    // (e.g. blocked by the page's CSP), it falls back to plain setTimeout.
    initTimerWorker () {
      if (this.timerWorker || this.timerWorkerFailed) return;
      try {
        const src = 'self.onmessage=function(e){var d=e.data;setTimeout(function(){self.postMessage(d.id)},d.ms)}';
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const worker = new Worker(url);
        worker.onmessage = (e) => {
          const entry = this.timerCallbacks.get(e.data);
          if (entry) entry.finish();
        };
        worker.onerror = () => this.failTimerWorker();
        this.timerWorker = worker;

        // Re-arm timers that became overdue while the tab was hidden (main-thread
        // timers are throttled in background tabs).
        if (!this._visibilityHandlerAdded) {
          this._visibilityHandlerAdded = true;
          document.addEventListener('visibilitychange', () => this.resolveOverdueTimers());
        }
      } catch (_) {
        this.timerWorkerFailed = true;
      }
    },

    resolveOverdueTimers () {
      const now = Date.now();
      for (const [, entry] of this.timerCallbacks) {
        if (now - entry.start >= entry.ms) {
          entry.finish();
        }
      }
    },

    failTimerWorker () {
      this.timerWorkerFailed = true;
      if (this.timerWorker) this.timerWorker.terminate();
      this.timerWorker = null;
      // re-arm anything that was waiting on the worker with regular timers
      const pending = Array.from(this.timerCallbacks.values());
      this.timerCallbacks.clear();
      pending.forEach((entry) => {
        setTimeout(entry.finish, Math.max(0, entry.ms - (Date.now() - entry.start)));
      });
    },

    sleep (ms) {
      this.initTimerWorker();
      if (!this.timerWorker) {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }
      return new Promise((resolve) => {
        const id = ++this.timerSeq;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          this.timerCallbacks.delete(id);
          resolve();
        };
        this.timerCallbacks.set(id, { finish, ms, start: Date.now() });
        this.timerWorker.postMessage({ id, ms });
        // safety net in case the worker never answers; it can only fire late, never early
        setTimeout(finish, ms + 5000);
      });
    },

    waitUntilVisible () {
      if (!document.hidden || this.stopRequested) return Promise.resolve();
      return new Promise((resolve) => {
        const onChange = () => {
          if (!document.hidden || this.stopRequested) {
            document.removeEventListener('visibilitychange', onChange);
            resolve();
          }
        };
        document.addEventListener('visibilitychange', onChange);
      });
    },

    smoothScrollTo (targetY, duration = 600) {
      const token = ++this.scrollToken;
      return new Promise((resolve) => {
        // requestAnimationFrame doesn't run in hidden tabs, so just jump there
        if (document.hidden) {
          window.scrollTo(0, targetY);
          return resolve();
        }

        const startY = window.scrollY;
        const delta = targetY - startY;
        if (Math.abs(delta) < 2) return resolve();
        const start = performance.now();
        // ease-in-out cubic
        const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

        const step = (now) => {
          // a newer scroll (or a hidden tab) has taken over, so stop this animation
          if (token !== this.scrollToken || document.hidden) return resolve();
          const t = Math.min((now - start) / duration, 1);
          window.scrollTo(0, startY + delta * ease(t));
          if (t < 1) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
    },

    // Best-effort: close any menu or dialog left open after a failed step
    dismissOverlays () {
      const target = document.activeElement || document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true
      }));
    },

    // ---- Layout helpers -------------------------------------------------
    // X serves the old and the new layout to different accounts (and can switch
    // over time), so DOM-driven flows detect the layout instead of assuming one.

    // True when the page is rendered with the new (data-testid-less) layout
    isNewLayout () {
      if (document.querySelector('[data-testid="tweet"]')) return false;
      if (document.querySelector('div[data-navigation-stop] article')) return true;
      if (document.querySelector('[data-testid="ScrollSnap-List"]') || document.querySelector('[data-testid="primaryColumn"]')) return false;
      return !!document.querySelector('[data-slot="xds-menu-trigger"]');
    },

    // Header "More" button of a post. The new layout reuses the same menu-trigger
    // slot for Repost/Share, so skip the action row and quoted tweets.
    findHeaderMore (article) {
      return Array.from(article.querySelectorAll('button[data-slot="xds-menu-trigger"]'))
        .find((button) => !button.closest('[role="group"]') &&
          !button.hasAttribute('data-engagement-action') &&
          !button.closest('[data-slot="embedded-tweet-frame"]')) || null;
    },

    // Repost action button of a post. aria-pressed tells whether this account has
    // reposted it, which stays meaningful in any UI language.
    findRepostButton (article) {
      return Array.from(article.querySelectorAll('button[data-slot="xds-menu-trigger"][aria-pressed]'))
        .find((button) => !button.hasAttribute('data-engagement-action') &&
          !button.closest('[data-slot="embedded-tweet-frame"]')) || null;
    },

    // Author handle of a status permalink, or null for links to anything else
    statusLinkAuthor (anchor) {
      const parts = (anchor.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      const offset = /^https?:$/.test(parts[0]) ? 2 : 0;
      return parts[offset + 1] === 'status' ? (parts[offset] || '').toLowerCase() : null;
    },

    // Stable id of the post an article belongs to (quoted tweets excluded).
    // Prefer our own permalink so a quoted/context link can't stand in for it.
    statusKeyOf (article) {
      const links = Array.from(article.querySelectorAll('a[href*="/status/"]'))
        .filter((anchor) => !anchor.closest('[data-slot="embedded-tweet-frame"]'));
      if (links.length === 0) return null;

      const me = (this.username || '').toLowerCase();
      const link = links.find((anchor) => this.statusLinkAuthor(anchor) === me) || links[0];
      const href = (link.getAttribute('href') || '').split('?')[0];
      return (href.match(/\/status\/(\d+)/) || [])[1] || href || null;
    },

    // True when the article's own status link points at this account
    isOwnPost (article) {
      const me = (this.username || '').toLowerCase();
      if (!me) return false;
      return Array.from(article.querySelectorAll('a[href*="/status/"]'))
        .filter((anchor) => !anchor.closest('[data-slot="embedded-tweet-frame"]'))
        .some((anchor) => this.statusLinkAuthor(anchor) === me);
    },

    // Next post to process in slow delete: first post not handled in this run.
    // New-layout rows can be recycled by the virtualizer, so handled posts are
    // tracked by status id rather than by DOM node.
    findSlowDeleteTarget (handledKeys) {
      if (!this.isNewLayout()) {
        const more = document.querySelector(this.more);
        return more ? { more, article: more.closest('[data-testid="tweet"]') } : null;
      }

      for (const row of document.querySelectorAll('div[data-navigation-stop]')) {
        let article = null;
        let headerMore = null;
        for (const candidate of row.querySelectorAll('article')) {
          if (candidate.closest('[data-slot="embedded-tweet-frame"]')) continue;
          const more = this.findHeaderMore(candidate);
          if (more && more.closest('article') === candidate) {
            article = candidate;
            headerMore = more;
            break;
          }
        }
        if (!article) continue;

        const key = this.statusKeyOf(article);
        if (!key || handledKeys.has(key)) continue;
        return { row, article, more: headerMore, key };
      }
      return null;
    },

    // Confirmation button of a specific dialog in either layout. The old layout
    // marks it with a testid; the new one has no stable attribute, so the action
    // button is identified as the one whose label appears in the dialog heading
    // (Cancel never does), which keeps working in localized UIs.
    findConfirmButton (dialog) {
      if (!dialog) return null;
      const legacy = dialog.querySelector('[data-testid="confirmationSheetConfirm"]');
      if (legacy) return legacy;

      const heading = (dialog.querySelector('h1, h2, h3, [role="heading"]')?.textContent || '').trim().toLowerCase();
      const buttons = Array.from(dialog.querySelectorAll('button'))
        .filter((button) => (button.textContent || '').trim());
      if (!heading || buttons.length === 0) return null;

      const byHeading = buttons.find((button) => heading.includes((button.textContent || '').trim().toLowerCase()));
      return byHeading || (buttons.length >= 2 ? buttons[buttons.length - 1] : null);
    },

    // Dialogs that are already open. Snapshotting before an action and passing
    // the set to waitForConfirmButton() stops a run from confirming a dialog the
    // user opened for something else (settings, photo viewer, ...).
    snapshotDialogs () {
      return new Set(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'));
    },

    async waitForConfirmButton (timeout = 10000, ignore = null) {
      const deadline = Date.now() + timeout;
      while (!this.stopRequested && Date.now() < deadline) {
        const legacy = document.querySelector('[data-testid="confirmationSheetConfirm"]');
        if (legacy && !(ignore && ignore.has(legacy))) return legacy;

        const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))
          .filter((dialog) => !ignore || !ignore.has(dialog));
        const button = this.findConfirmButton(dialogs[dialogs.length - 1]);
        if (button) return button;
        await this.sleep(150);
      }
      return null;
    },

    // Opens the Posts tab (wantReplies = false) or the Replies tab (wantReplies = true)
    // of the profile if it isn't already open. Returns false if the tab can't be found.
    async selectProfileTab (wantReplies) {
      const currentTab = () => window.location.pathname.split('/').filter(Boolean)[1];
      const onReplies = () => currentTab() === 'with_replies';
      const onMainTab = () => [undefined, 'all'].includes(currentTab());
      if (wantReplies ? onReplies() : onMainTab()) return true;

      // Old layout: scroll-snap tab links
      const legacyTabs = Array.from(document.querySelectorAll('[data-testid="ScrollSnap-List"] a'));
      if (legacyTabs.length > 0) {
        const hrefOf = (a) => (a.getAttribute('href') || '').toLowerCase();
        const tab = wantReplies
          ? (legacyTabs.find((a) => hrefOf(a).endsWith('/with_replies')) || legacyTabs[1])
          : (legacyTabs.find((a) => hrefOf(a) === `/${this.username}`.toLowerCase()) || legacyTabs[0]);
        if (!tab) return false;

        tab.click();
        // wait for the URL to change, then give the timeline time to load
        for (let i = 0; i < 20 && !(wantReplies ? onReplies() : onMainTab()); i++) await this.sleep(250);
        await this.sleep(2000);
        return wantReplies ? onReplies() : onMainTab();
      }

      // New layout: [role="tab"] list. The first tab (Posts/All) is a button and
      // the others are links to /with_replies, /reposts and /media.
      const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      if (tabs.length === 0) return false;
      const tab = wantReplies
        ? tabs.find((t) => (t.getAttribute('href') || t.closest('a')?.getAttribute('href') || '').toLowerCase().endsWith('/with_replies'))
        : tabs[0];
      if (!tab) return false;

      tab.click();
      for (let i = 0; i < 20 && !(wantReplies ? onReplies() : onMainTab()); i++) await this.sleep(250);
      await this.sleep(2000);
      return wantReplies ? onReplies() : onMainTab();
    },

    getCookie (name) {
      const match = `; ${document.cookie}`.match(`;\\s*${name}=([^;]+)`);
      return match ? match[1] : null;
    },

    updateTransactionId () {
      // random string
      this.transaction_id = Array.from(crypto.getRandomValues(new Uint8Array(95)), (x) => {
        const i = (x / 255 * 61) | 0;
        return String.fromCharCode(i + (i > 9 ? (i > 35 ? 61 : 55) : 48));
      }).join('');
    },

    // Common headers shared by every X API request.
    baseHeaders (contentType = 'application/json') {
      // X's own client sends a fresh transaction id per request
      this.updateTransactionId();
      return {
        authorization: this.authorization,
        'content-type': contentType,
        'x-client-transaction-id': this.transaction_id,
        'x-csrf-token': this.ct0,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session'
      };
    },

    // Whether the response indicates the rate limit has been exhausted.
    isRateLimited (response) {
      const remaining = response.headers.get('x-rate-limit-remaining');
      return remaining !== null && Number(remaining) < 1;
    },

    // Block until the rate-limit reset time has passed (or the user stops the script).
    async waitRateLimit (reset) {
      let resetTime = reset ? Number(reset) : 0;
      // Support both absolute Unix timestamps and relative "Retry-After" seconds.
      if (resetTime > 0 && resetTime < 1e9) {
        resetTime = Math.floor(Date.now() / 1000) + resetTime;
      }
      if (!resetTime) {
        resetTime = Math.floor(Date.now() / 1000) + 60; // sensible default
      }
      // Never park the script longer than a plausible rate-limit window, even if
      // the header carries garbage.
      const maxResetTime = Math.floor((Date.now() + this.rateLimitMaxWaitMs) / 1000);
      const resetWithBuffer = Math.min(resetTime, maxResetTime) + 2; // small buffer
      const waitMs = (resetWithBuffer - Math.floor(Date.now() / 1000)) * 1000;
      await this.waitCountdown(waitMs, 'Ratelimited. Waiting');
    },

    // Sleep in short steps so both the countdown text and the "Stop TweetXer"
    // menu command stay responsive, even for multi-minute waits.
    async waitCountdown (ms, label) {
      const until = Date.now() + Math.max(0, ms);
      while (!this.stopRequested) {
        const remaining = until - Date.now();
        if (remaining <= 0) return;
        this.updateInfo(`${label} ${Math.ceil(remaining / 1000)}s. ${this.dCount} deleted.`);
        await this.sleep(Math.min(1000, remaining));
      }
    },

    // Space out requests to avoid tripping rate limits.
    async waitForRequestSlot () {
      if (this.lastRequestStartedAt === 0) return;
      const targetInterval = this.requestDelayMs + Math.floor(Math.random() * this.requestJitterMs);
      const elapsed = Date.now() - this.lastRequestStartedAt;
      const waitMs = Math.max(0, targetInterval - elapsed);
      if (waitMs > 0) await this.sleep(waitMs);
    },

    // Parse a Retry-After header value (seconds or HTTP date) into milliseconds.
    parseRetryAfter (value) {
      if (!value) return 0;
      const trimmed = String(value).trim();
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        return Math.max(0, Number(trimmed) * 1000);
      }
      const targetTime = Date.parse(trimmed);
      return Number.isFinite(targetTime) ? Math.max(0, targetTime - Date.now()) : 0;
    },

    // Small randomized delay (used between requests in the DM and unfollow loops).
    async jitterSleep (maxMs = 200) {
      await this.sleep(Math.floor(Math.random() * maxMs));
    },

    // Exponential backoff with jitter for transient failures.
    async waitBeforeRetry (reason, retryAfterMs = 0, retryNumber = 0) {
      const exponent = Math.max(0, Math.min(retryNumber, 10));
      const exponentialDelay = Math.min(this.retryInitialDelayMs * (2 ** exponent), this.retryMaxDelayMs);
      const delayMs = Math.max(exponentialDelay, retryAfterMs) + Math.floor(Math.random() * this.retryJitterMs);
      console.warn(reason + ` Retrying in ${Math.ceil(delayMs / 1000)}s.`);
      await this.waitCountdown(delayMs, 'Waiting before retrying.');
    },

    // Re-queue an item for another attempt, or record it as given up on once its
    // per-item retry budget is exhausted. Items go to the front of the array,
    // which is popped from the end, so other items are tried first.
    retryLater (id) {
      const attempts = (this.requestAttempts.get(id) || 0) + 1;
      if (attempts <= this.maxRetriesPerItem) {
        this.requestAttempts.set(id, attempts);
        this.tIds.unshift(id);
        return attempts;
      }
      this.requestAttempts.delete(id);
      this.failedIds.add(id);
      return 0;
    },

    // Re-queue the current item and wait before the next attempt. Returns the
    // outcome string for the deletion loops ('dropped' when the budget ran out).
    async handleSendFailure (reason, retryAfterMs = 0) {
      const attempts = this.retryLater(this.tId);
      if (!attempts) {
        console.error(`${reason}: giving up on ${this.tId} for now.`);
        return 'dropped';
      }
      await this.waitBeforeRetry(`${reason}.`, retryAfterMs, attempts - 1);
      return 'retrying';
    },

    // X occasionally answers with HTTP 200 while the GraphQL payload carries errors.
    async responseHasErrors (response) {
      let text;
      try {
        text = await response.text();
      } catch (_) {
        return false;
      }
      if (!text) return false;
      try {
        const body = JSON.parse(text);
        return Array.isArray(body && body.errors) && body.errors.length > 0;
      } catch (_) {
        return false;
      }
    },

    // Shared deletion loop used by deleteTweets/deleteFavs/deleteDMs.
    async deleteLoop (url, makeBody) {
      const runToken = this.beginRun();
      if (!runToken) return;
      let consecutiveFailures = 0;
      let consecutiveRateLimits = 0;
      try {
        while (this.tIds.length > 0 && !this.stopRequested) {
          this.tId = this.tIds.pop();
          const outcome = await this.sendRequest(url, makeBody ? makeBody(this.tId) : undefined);
          if (outcome === 'deleted' || outcome === 'deleted and waiting') {
            consecutiveFailures = 0;
            consecutiveRateLimits = 0;
          } else if (outcome === 'ratelimited') {
            // Being rate limited is the expected steady state for large runs, so it
            // must not trip the failure breaker - but it must not spin forever either.
            consecutiveRateLimits++;
            if (consecutiveRateLimits >= this.maxConsecutiveRateLimits) {
              this.stopRequested = true;
              this.reportProblem(`Still rate limited after ${consecutiveRateLimits} waits. ${this.dCount} deleted, ${this.tIds.length} still queued. Reload and try again later.`);
              break;
            }
          } else {
            consecutiveFailures++;
            if (consecutiveFailures >= this.maxConsecutiveFailures) {
              this.stopRequested = true;
              this.reportProblem(`Stopping after ${consecutiveFailures} consecutive failures (last result: ${outcome}). ${this.dCount} deleted, ${this.tIds.length} still queued. Reload and try again later.`);
              break;
            }
          }
        }
      } finally {
        this.tId = '';
        this.updateProgressBar();
        this.endRun(runToken);
      }
      if (this.failedIds.size > 0) {
        console.warn(`Gave up on ${this.failedIds.size} item(s) after ${this.maxRetriesPerItem} attempts each.`);
        this.updateInfo(`${this.dCount} deleted. Gave up on ${this.failedIds.size} item(s); run it again later to retry them.`);
      }
    },

    updateTitle (text) {
      const el = document.getElementById('tweetsXer_title');
      if (el) el.textContent = text;
    },

    updateInfo (text) {
      const el = document.getElementById('info');
      if (el) el.textContent = text;
      // Mirror into the fixed progress-bar container, which stays visible
      // while the (non-sticky) banner scrolls away
      const fixed = document.getElementById(`${this.dId}_progress_text`);
      if (fixed) fixed.textContent = text;
    },

    // Fire-and-forget a long-running task, but surface unexpected failures
    // instead of leaving an unhandled rejection in the console.
    watchTask (promise, label) {
      promise.catch((error) => {
        console.error(error);
        this.reportProblem(`${label} stopped unexpectedly: ${error.message}`);
      });
    },

    // Log and display a problem so the user is never left guessing. This avoids
    // alert(): a blocking modal stalls the worker-backed timers that sleep() uses,
    // and it would interrupt the deletion loops for no benefit.
    reportProblem (message) {
      console.error(message);
      this.updateInfo(message);
      this.showError(message);
    },

    // Renders the message inline in the banner (role="alert") and mirrors it to the
    // always-visible prompt box, since the banner may have scrolled out of view.
    showError (message) {
      const banner = document.getElementById(this.dId);
      if (banner) {
        let box = document.getElementById(this.errorId);
        if (!box) {
          box = document.createElement('p');
          box.id = this.errorId;
          box.setAttribute('role', 'alert');
          const info = document.getElementById('info');
          if (info && info.parentNode) {
            info.parentNode.insertBefore(box, info.nextSibling);
          } else {
            banner.appendChild(box);
          }
        }
        box.textContent = message;
      }
      this.showPrompt('TweetXer: ' + message);
      this.promptShowsError = true; // showPrompt() cleared it just above
    },

    // Clears the inline error so a new run doesn't show a stale message.
    clearError () {
      const box = document.getElementById(this.errorId);
      if (box) box.remove();
      if (this.promptShowsError) {
        this.hidePrompt();
        this.promptShowsError = false;
      }
    },

    // Enables/disables a banner control if it is currently in the DOM.
    setControlEnabled (id, enabled) {
      const el = document.getElementById(id);
      if (el) el.disabled = !enabled;
    },

    // Single source of truth for "is a run already in progress?". Disables every
    // entry point while one is active. The controls that need the Tweet count stay
    // disabled until getTweetCount() has read it.
    setRunning (running) {
      this.running = running;
      const idle = !running;
      this.setControlEnabled(`${this.dId}_file`, idle && this.controlsReady);
      this.setControlEnabled('slowDelete', idle && this.controlsReady);
      this.setControlEnabled('slowDeleteReplies', idle && this.controlsReady);
      this.setControlEnabled('exportBookmarks', idle);
      this.setControlEnabled('unfollowEveryone', idle);
    },

    // Returns a run token when the caller owns the run, or 0 when another run is
    // already active. The token makes sure a stale run that is still unwinding
    // can't clear the flag of a newer one (Stop followed by a quick Start).
    beginRun () {
      if (this.running) return 0;
      this.runToken++;
      this.setRunning(true);
      this.clearError();
      return this.runToken;
    },

    // Only the run that owns the current token may release it.
    endRun (token) {
      if (token !== undefined && token !== this.runToken) return;
      this.setRunning(false);
    },

    // The progress bar lives in its own fixed container (appended to <body>), while an empty
    // "slot" inside the banner reserves its space. At the top of the page the bar sits exactly
    // over the slot, i.e. right below the rest of the header; once the slot scrolls off the
    // top, the bar stays pinned to the top edge of the viewport.
    createProgressBar () {
      // Full cleanup (fixed container, banner slot, window listeners) first, so
      // a new run can never stack empty bars at the top of the viewport.
      this.removeProgressBar();

      const progressbar = document.createElement('progress');
      progressbar.id = 'progressbar';
      progressbar.value = this.dCount;
      progressbar.max = this.total;
      // The adjacent status text carries the progress for assistive tech
      progressbar.setAttribute('aria-hidden', 'true');

      // Status text mirrored from the banner, so it stays visible while pinned
      const info = document.createElement('span');
      info.id = `${this.dId}_progress_text`;

      const bar = document.createElement('div');
      bar.id = `${this.dId}_progress`;
      bar.append(progressbar, info);
      document.body.appendChild(bar);

      const slot = document.createElement('div');
      slot.id = `${this.dId}_progress_slot`;
      slot.style.cssText = `padding:0;height:${bar.offsetHeight}px;`;
      document.getElementById(this.dId).appendChild(slot);

      this.progressListener = () => this.positionProgressBar();
      window.addEventListener('scroll', this.progressListener, { passive: true });
      window.addEventListener('resize', this.progressListener);
      this.positionProgressBar();
    },

    positionProgressBar () {
      const slot = document.getElementById(`${this.dId}_progress_slot`);
      const bar = document.getElementById(`${this.dId}_progress`);
      if (!slot || !bar) return;
      bar.style.top = `${Math.max(0, slot.getBoundingClientRect().top)}px`;
    },

    removeProgressBar () {
      if (this.progressListener) {
        window.removeEventListener('scroll', this.progressListener);
        window.removeEventListener('resize', this.progressListener);
        this.progressListener = null;
      }
      const bar = document.getElementById(`${this.dId}_progress`);
      if (bar) bar.remove();
      const slot = document.getElementById(`${this.dId}_progress_slot`);
      if (slot) slot.remove();
    },

    updateProgressBar () {
      const pb = document.getElementById('progressbar');
      if (pb) pb.value = this.dCount;
      this.updateInfo(`${this.dCount} deleted. ${this.tId}`);
      this.positionProgressBar(); // the banner may have changed height since the last scroll
    },

    // How many old entries the user asked to skip (0 when unset or invalid),
    // clamped to the number of entries actually being processed.
    readSkipCount () {
      const input = document.getElementById('skipCount');
      const value = input ? Math.trunc(Number(input.value)) : 0;
      if (!Number.isFinite(value) || value <= 0) return 0;
      return Math.min(value, this.total);
    },

    // Drops `skip` ids from the chosen end of tIds and syncs the progress counter.
    // Export files are newest-first and the delete loops pop() from the end, so
    // deletion always proceeds oldest-first; the checkbox only picks which end
    // (the one a previous run already worked through) is skipped. Returns true
    // when the oldest entries were skipped.
    applySkip () {
      const fromOldest = document.getElementById('skipFromOldest')?.checked !== false;
      if (fromOldest) {
        // flip to oldest-first, drop the oldest `skip` entries, flip back
        this.tIds.reverse();
        this.tIds = this.tIds.slice(this.skip);
        this.tIds.reverse();
      } else {
        // drop the newest `skip` entries (front of the file order)
        this.tIds = this.tIds.slice(this.skip);
      }
      this.dCount = this.skip;
      return fromOldest;
    },

    processFile () {
      const tn = document.getElementById(`${TweetsXer.dId}_file`);
      if (tn.files && tn.files[0]) {
        const fr = new FileReader();
        fr.onloadend = function (evt) {
          // drop the selection so the same file can be picked again if
          // processing fails (a file input doesn't fire "change" for a file
          // that is still selected)
          tn.value = '';
          try {
          // window.YTD.tweet_headers.part0
          // window.YTD.tweets.part0
          // window.YTD.like.part0
          // window.YTD.direct_message_headers.part0
            const cutpoint = evt.target.result.indexOf('= ');
            if (cutpoint === -1) {
              TweetsXer.reportProblem('File content not recognized. Please use a file from the Twitter data export.');
              return;
            }
            const filestart = evt.target.result.slice(0, cutpoint);
            const json = JSON.parse(evt.target.result.slice(cutpoint + 2));

            if (filestart.includes('.tweet_headers.')) {
              console.log('File contains Tweets.');
              TweetsXer.action = 'untweet';
              TweetsXer.tIds = json.map((x) => x.tweet.tweet_id);
            } else if (filestart.includes('.tweets.') || filestart.includes('.tweet.')) {
              console.log('File contains Tweets.');
              TweetsXer.action = 'untweet';
              TweetsXer.tIds = json.map((x) => x.tweet.id_str);
            } else if (filestart.includes('.like.')) {
              console.log('File contains Favs.');
              TweetsXer.action = 'unfav';
              TweetsXer.tIds = json.map((x) => x.like.tweetId);
            } else if (
              filestart.includes('.direct_message_headers.') ||
            filestart.includes('.direct_message_group_headers.') ||
            filestart.includes('.direct_messages.') ||
            filestart.includes('.direct_message_groups.')) {
              console.log('File contains Direct Messages.');
              TweetsXer.action = 'undm';
              if (TweetsXer.deleteDMsOneByOne) {
                TweetsXer.tIds = json.map((c) => (c.dmConversation && Array.isArray(c.dmConversation.messages) ? c.dmConversation.messages.map((m) => (m && m.messageCreate ? m.messageCreate.id : 0)) : []));
                TweetsXer.tIds = TweetsXer.tIds.flat();
                TweetsXer.tIds = TweetsXer.tIds.filter((i) => i !== 0);
              } else {
                TweetsXer.tIds = json.map((c) => c.dmConversation?.conversationId).filter(Boolean);
              }
            } else {
              TweetsXer.reportProblem('File content not recognized. Please use a file from the Twitter data export.');
              return;
            }

            if (!Array.isArray(TweetsXer.tIds) || TweetsXer.tIds.length === 0) {
              TweetsXer.reportProblem('No entries found in the selected file.');
              return;
            }

            TweetsXer.total = TweetsXer.tIds.length;
            const fileInput = document.getElementById(`${TweetsXer.dId}_file`);
            (fileInput?.closest('.tx-file') || fileInput)?.remove();
            TweetsXer.createProgressBar();

            if (TweetsXer.action === 'untweet') {
              const skipInput = document.getElementById('skipCount');
              // an empty field means "work it out automatically", while an explicit 0
              // disables the automatic calculation (as the hint below explains)
              if (!skipInput || skipInput.value.length < 1) {
                // skip = (tweets in export) - (tweets still on profile); 5% tolerance (total/20)
                // is subtracted so we never skip past tweets still present (which would
                // leave them undeleted). Re-deleting already-gone tweets is harmless.
                TweetsXer.skip = TweetsXer.total - Number(TweetsXer.TweetCount) - Math.floor(TweetsXer.total / 20);
                TweetsXer.skip = Math.min(TweetsXer.total, Math.max(0, TweetsXer.skip));
              } else {
                TweetsXer.skip = TweetsXer.readSkipCount();
              }
              const fromOldest = TweetsXer.applySkip();
              console.log(`Skipping ${TweetsXer.skip} ${fromOldest ? 'oldest' : 'newest'} Tweets. Use advanced options to manually set how many to skip. Enter 0 to prevent the automatic calculation.`);
              TweetsXer.updateTitle(`TweetXer: Deleting ${TweetsXer.total} Tweets`);

              TweetsXer.watchTask(TweetsXer.deleteTweets(), 'Deleting Tweets');
            } else if (TweetsXer.action === 'unfav') {
              TweetsXer.skip = TweetsXer.readSkipCount();
              const fromOldest = TweetsXer.applySkip();
              console.log(`Skipping ${TweetsXer.skip} ${fromOldest ? 'oldest' : 'newest'} Favs`);
              TweetsXer.updateTitle(`TweetXer: Deleting ${TweetsXer.total} Favs`);
              TweetsXer.watchTask(TweetsXer.deleteFavs(), 'Deleting Favs');
            } else if (TweetsXer.action === 'undm') {
              TweetsXer.skip = TweetsXer.readSkipCount();
              const fromOldest = TweetsXer.applySkip();
              console.log(`Skipping ${TweetsXer.skip} ${fromOldest ? 'oldest' : 'newest'} DMs`);
              if (TweetsXer.deleteDMsOneByOne) {
                TweetsXer.updateTitle(`TweetXer: Deleting ${TweetsXer.total} DMs`);
                TweetsXer.watchTask(TweetsXer.deleteDMs(), 'Deleting DMs');
              } else {
                TweetsXer.updateTitle(`TweetXer: Deleting ${TweetsXer.total} DM Conversations`);
                TweetsXer.watchTask(TweetsXer.deleteConvos(), 'Deleting DM Conversations');
              }
            } else {
              TweetsXer.updateTitle('TweetXer: Please try a different file');
            }
          } catch (error) {
            console.error(error);
            TweetsXer.updateTitle('TweetXer');
            TweetsXer.reportProblem('Could not process file: ' + error.message);
          }
        };
        fr.readAsText(tn.files[0]);
      }
    },

    createUploadForm () {
      const existing = document.getElementById(this.dId);
      if (existing) existing.remove();
      const div = document.createElement('div');
      div.id = this.dId;
      // The file input and slow delete button start disabled; getTweetCount() enables them
      // once the Tweet count is known, so they can't be used with a count of 0.
      div.innerHTML = `
            <div class="tx-inner">
                <div class="tx-head">
                    <h2 class="tx-title" id="tweetsXer_title">TweetXer</h2>
                </div>
                <p class="tx-info" id="info">Please wait for your profile to load. If this message doesn't go away after some seconds, something isn't working.</p>
                <div class="tx-start" id="start">
                    <div class="tx-row">
                        <label class="tx-file">
                            <input type="file" id="${this.dId}_file" class="tx-file-input" disabled />
                            <span class="tx-btn tx-file-btn">Choose data export file</span>
                        </label>
                        <button type="button" class="tx-link" id="toggleAdvanced" aria-expanded="false" aria-controls="advanced">Advanced options</button>
                    </div>
                    <div class="tx-advanced" id="advanced" hidden>
                        <div class="tx-section">
                            <label class="tx-check"><input type="checkbox" class="tx-checkbox" id="skipFromOldest" checked /><span>Skip from the oldest (uncheck to skip from the newest)</span></label>
                            <div class="tx-field">
                                <label class="tx-label" for="skipCount">How many entries to skip before selecting a file (Tweets, Favs or DMs). Leave empty to calculate it automatically; enter 0 to disable the calculation.</label>
                                <input id="skipCount" class="tx-input" type="number" inputmode="numeric" value="" />
                            </div>
                        </div>
                        <div class="tx-section">
                            <h3 class="tx-section-title">Supported files</h3>
                            <ul class="tx-list">
                                <li>tweet-headers.js to delete Tweets (around 3.000 per hour; requests are paced to avoid tripping rate limits)</li>
                                <li>direct-message-header.js and direct-message-group-headers.js to delete DMs (around 800 per 15 minutes)</li>
                                <li>like.js to delete Favs (500 per 15 minutes; only works for the most recent few thousands)</li>
                            </ul>
                        </div>
                        <div class="tx-section">
                            <h3 class="tx-section-title">Export bookmarks</h3>
                            <p class="tx-text">Bookmarks are not included in the official data export. You can export them here.</p>
                            <div><button id="exportBookmarks" class="tx-btn" type="button">Export bookmarks</button></div>
                        </div>
                        <div class="tx-section">
                            <h3 class="tx-section-title">No tweet-headers.js?</h3>
                            <p class="tx-text">If you are unable to get your data export, you can use the following option. This option is much slower and less reliable. It can remove around 3.000 Tweets per hour (replies too, when enabled below).</p>
                            <label class="tx-check"><input class="tx-checkbox" type="checkbox" id="slowDeleteReplies" checked /><span>Also delete replies</span></label>
                            <div><button id="slowDelete" class="tx-btn" type="button" disabled>Slow delete without file</button></div>
                        </div>
                        <div class="tx-section">
                            <h3 class="tx-section-title">Unfollow everyone</h3>
                            <p class="tx-text">It's time to let go. This will unfollow everyone you follow.</p>
                            <div><button id="unfollowEveryone" class="tx-btn" type="button">Unfollow everyone</button></div>
                        </div>
                        <p class="tx-version">${TweetsXer.version}</p>
                    </div>
                </div>
            </div>
                `;
      document.body.insertBefore(div, document.body.firstChild);
      document.getElementById('toggleAdvanced').addEventListener('click', () => {
        const adv = document.getElementById('advanced');
        adv.hidden = !adv.hidden;
        document.getElementById('toggleAdvanced').setAttribute('aria-expanded', String(!adv.hidden));
        TweetsXer.positionProgressBar(); // the banner height changed
      });
      // arrow wrappers keep `this` bound to TweetsXer inside the handlers
      document.getElementById(`${this.dId}_file`).addEventListener('change', () => TweetsXer.processFile(), false);
      document.getElementById('exportBookmarks').addEventListener('click', () => TweetsXer.exportBookmarks(), false);
      document.getElementById('slowDelete').addEventListener('click', () => TweetsXer.slowDelete(), false);
      document.getElementById('unfollowEveryone').addEventListener('click', () => TweetsXer.unfollow(), false);
    },

    // Owns the run guard and the button state, so a failed export can never
    // leave "Export Bookmarks" disabled forever.
    async exportBookmarks () {
      const runToken = TweetsXer.beginRun();
      if (!runToken) return;
      try {
        await this.collectBookmarks();
      } catch (error) {
        console.error(error);
        TweetsXer.reportProblem('Could not export bookmarks: ' + error.message);
      } finally {
        TweetsXer.updateTitle('TweetXer');
        TweetsXer.endRun(runToken);
      }
    },

    async collectBookmarks () {
      TweetsXer.updateTitle('TweetXer: Exporting bookmarks');
      // a re-run starts from a clean slate instead of appending to the old array
      TweetsXer.bookmarks = [];
      TweetsXer.bookmarksNext = '';
      let collected = 0;
      let consecutiveFailures = 0;
      while (!TweetsXer.stopRequested && consecutiveFailures < TweetsXer.maxConsecutiveFailures) {
        const paginating = TweetsXer.bookmarksNext.length > 0;
        // the first page is always fetched, then only while a cursor is available
        if (!paginating && collected > 0) break;
        let variables = '{"count":20,"includePromotedContent":false}';
        if (paginating) {
          variables = `{"count":20,"cursor":"${TweetsXer.bookmarksNext}","includePromotedContent":false}`;
        }
        await TweetsXer.waitForRequestSlot();
        TweetsXer.lastRequestStartedAt = Date.now();
        const response = await fetch(TweetsXer.baseUrl + TweetsXer.bookmarksURL + new URLSearchParams({
          variables,
          features: '{"graphql_timeline_v2_bookmark_timeline":true,"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"rweb_video_timestamps_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false}'
        }), {
          headers: TweetsXer.baseHeaders(),
          referrer: `${TweetsXer.baseUrl}/i/bookmarks`,
          referrerPolicy: 'strict-origin-when-cross-origin',
          method: 'GET',
          mode: 'cors',
          credentials: 'include',
          signal: AbortSignal.timeout(TweetsXer.requestTimeoutMs)
        });

        if (response.status === 200) {
          consecutiveFailures = 0;
          const data = await response.json().catch(() => null);
          const instructions = data?.data?.bookmark_timeline_v2?.timeline?.instructions;
          const entries = Array.isArray(instructions)
            ? (instructions.find((instruction) => Array.isArray(instruction.entries))?.entries || [])
            : [];
          let sawCursor = false;
          entries.forEach((item) => {
            if (item.entryId?.includes('tweet')) {
              const result = item.content?.itemContent?.tweet_results?.result;
              if (result) {
                collected++;
                TweetsXer.bookmarks.push(result);
              }
            } else if (item.entryId?.includes('cursor-bottom')) {
              const cursor = item.content?.value;
              sawCursor = true;
              if (typeof cursor !== 'string' || !cursor) {
                // cursor entry without a usable value: stop paginating here
                TweetsXer.bookmarksNext = '';
              } else if (TweetsXer.bookmarksNext !== cursor) {
                TweetsXer.bookmarksNext = cursor;
              } else {
                TweetsXer.bookmarksNext = '';
              }
            }
          });
          if (entries.length === 0) {
            // an empty page would otherwise loop forever
            break;
          }
          if (!sawCursor) {
            TweetsXer.bookmarksNext = '';
          }
          TweetsXer.updateInfo(`${collected} Bookmarks collected`);
        } else if (response.status === 401 || response.status === 403) {
          TweetsXer.reportProblem(`Auth error (${response.status}) while exporting bookmarks. Check that you are still signed in.`);
          return;
        } else if (response.status === 429 || response.status === 420) {
          const retryAfter = response.headers.get('retry-after') || response.headers.get('x-rate-limit-reset');
          await TweetsXer.waitRateLimit(retryAfter);
          continue;
        } else {
          consecutiveFailures++;
          console.warn(`Bookmark export request failed with status ${response.status}.`);
          await TweetsXer.waitBeforeRetry(`Bookmark export failed (${response.status}).`, TweetsXer.parseRetryAfter(response.headers.get('retry-after')), consecutiveFailures - 1);
          continue;
        }

        if (TweetsXer.isRateLimited(response)) {
          console.log('rate limit hit');
          await TweetsXer.waitRateLimit(response.headers.get('x-rate-limit-reset'));
        }
      }
      if (TweetsXer.bookmarks.length === 0) {
        TweetsXer.reportProblem('No bookmarks could be exported.');
        return;
      }

      const download = new Blob([JSON.stringify(TweetsXer.bookmarks)], {
        type: 'text/plain'
      });
      const previousDownload = document.getElementById('bookmarksDownload');
      if (previousDownload) {
        URL.revokeObjectURL(previousDownload.href);
        previousDownload.remove();
      }
      const bookmarksDownload = document.createElement('a');
      bookmarksDownload.id = 'bookmarksDownload';
      bookmarksDownload.innerText = 'Download bookmarks';
      bookmarksDownload.href = window.URL.createObjectURL(download);
      bookmarksDownload.download = 'twitter-bookmarks.json';
      const advanced = document.getElementById('advanced');
      if (advanced) {
        advanced.appendChild(bookmarksDownload);
      } else {
        document.body.appendChild(bookmarksDownload);
      }
      TweetsXer.updateInfo(`${TweetsXer.bookmarks.length} bookmarks exported.`);
    },

    async sendRequest (
      url,
      body = JSON.stringify({
        variables: { tweet_id: TweetsXer.tId, dark_request: false },
        queryId: url.split('/')[6]
      })
    ) {
      try {
        await this.waitForRequestSlot();
        this.lastRequestStartedAt = Date.now();
        const response = await fetch(url, {
          headers: this.baseHeaders(),
          referrer: `${TweetsXer.baseUrl}/${TweetsXer.username}/with_replies`,
          referrerPolicy: 'strict-origin-when-cross-origin',
          body,
          method: 'POST',
          mode: 'cors',
          credentials: 'include',
          signal: AbortSignal.timeout(this.requestTimeoutMs)
        });

        if (response.status === 200) {
          if (await this.responseHasErrors(response)) {
            // HTTP 200 with a GraphQL error payload means nothing was deleted
            return await this.handleSendFailure('GraphQL error in response');
          }
          TweetsXer.dCount++;
          TweetsXer.requestAttempts.delete(TweetsXer.tId);
          TweetsXer.updateProgressBar();

          if (this.isRateLimited(response)) {
            console.log('rate limit hit');
            await this.waitRateLimit(response.headers.get('x-rate-limit-reset'));
            return 'deleted and waiting';
          }
          return 'deleted';
        } else if (response.status === 429) {
          TweetsXer.tIds.unshift(TweetsXer.tId);
          console.log('Received status code 429. Waiting before trying again.');
          const retryAfter = response.headers.get('retry-after') || response.headers.get('x-rate-limit-reset');
          await this.waitRateLimit(retryAfter);
          return 'ratelimited';
        } else if (response.status === 401 || response.status === 403) {
          console.error('Auth/permission error (' + response.status + '). Stopping.');
          TweetsXer.updateInfo('Auth error (' + response.status + '). Check your session.');
          TweetsXer.stopRequested = true;
          return 'auth-error';
        } else if (response.status >= 500) {
          console.error('Server error (' + response.status + ').');
          return await this.handleSendFailure(`Server error (${response.status})`, this.parseRetryAfter(response.headers.get('retry-after')));
        } else {
          console.error(`Request failed with status ${response.status}.`);
          return await this.handleSendFailure(`Request failed with status ${response.status}`);
        }
      } catch (error) {
        if (error.name === 'AbortError' || error.name === 'TimeoutError') {
          console.error('Request timeout.');
          return await this.handleSendFailure('Request timeout');
        }
        console.error(error);
        return await this.handleSendFailure(error.message || 'Request failed');
      }
    },

    async deleteTweets () {
      await this.deleteLoop(this.baseUrl + this.deleteURL);
    },

    async deleteFavs () {
      this.updateTitle('TweetXer: Deleting Favs');
      // 500 unfavs per 15 Minutes
      await this.deleteLoop(this.baseUrl + this.unfavURL);
      this.updateTitle('TweetXer');
    },

    async deleteDMs () {
      await this.deleteLoop(
        this.baseUrl + this.deleteMessageURL,
        (id) => JSON.stringify({ variables: { messageId: id }, requestId: '' })
      );
    },

    async deleteConvos () {
      let consecutiveFailures = 0;
      while (this.tIds.length > 0 && !this.stopRequested) {
        this.tId = this.tIds.pop();

        // The conversation id goes into the URL verbatim, exactly like in the
        // original script and in other DM-deletion tools. Its format differs
        // between export vintages ("<user id>-<user id>" for 1:1 conversations,
        // a single snowflake for groups/newer exports), so no format guessing
        // here: anything unusable simply fails the request and lands in failedIds.
        const url = this.baseUrl + this.deleteConvoURL.replace('USER_ID-CONVERSATION_ID', this.tId);
        await this.waitForRequestSlot();
        this.lastRequestStartedAt = Date.now();
        let response = null;
        try {
          response = await fetch(url, {
            headers: this.baseHeaders('application/x-www-form-urlencoded'),
            referrer: `${TweetsXer.baseUrl}/messages`,
            body: 'dm_secret_conversations_enabled=false&krs_registration_enabled=true&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_ext_limited_action_results=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&dm_users=false&include_groups=true&include_inbox_timelines=true&include_ext_media_color=true&supports_reactions=true&supports_edit=true&include_conversation_info=true',
            method: 'POST',
            mode: 'cors',
            credentials: 'include',
            signal: AbortSignal.timeout(this.requestTimeoutMs)
          });
        } catch (error) {
          console.error(error);
        }

        if (!response) {
          // A timeout or transport error must not abort the whole run
          consecutiveFailures++;
          console.error(`Deleting conversation ${TweetsXer.tId} failed before a response was received.`);
          if (consecutiveFailures >= this.maxConsecutiveFailures) {
            TweetsXer.tIds.unshift(TweetsXer.tId);
            TweetsXer.stopRequested = true;
            this.reportProblem(`Stopping after ${consecutiveFailures} consecutive failures. ${TweetsXer.dCount} conversations deleted.`);
            break;
          }
          await this.handleSendFailure('Deleting conversation request failed');
          continue;
        }

        if (response.status === 204 || response.status === 200) {
          consecutiveFailures = 0;
          TweetsXer.dCount++;
          TweetsXer.requestAttempts.delete(TweetsXer.tId);
          TweetsXer.updateProgressBar();

          if (this.isRateLimited(response)) {
            console.log('rate limit hit');
            await this.waitRateLimit(response.headers.get('x-rate-limit-reset'));
          }
          await TweetsXer.jitterSleep(200); // send requests slightly slower and with random intervals
        } else if (response.status === 429 || response.status === 420) {
          TweetsXer.tIds.unshift(TweetsXer.tId);
          console.log(`Received status code ${response.status}. Waiting before trying again.`);
          if (response.status === 429) {
            const retryAfter = response.headers.get('retry-after') || response.headers.get('x-rate-limit-reset');
            await this.waitRateLimit(retryAfter);
          } else {
            await this.waitRateLimit(60 * 5);
          }
        } else if (response.status === 401 || response.status === 403) {
          TweetsXer.tIds.unshift(TweetsXer.tId);
          TweetsXer.stopRequested = true;
          this.reportProblem(`Auth error (${response.status}) while deleting DM conversations. Check that you are still signed in.`);
        } else {
          consecutiveFailures++;
          console.error(`Deleting conversation ${TweetsXer.tId} failed with status ${response.status}.`);
          if (consecutiveFailures >= this.maxConsecutiveFailures) {
            TweetsXer.tIds.unshift(TweetsXer.tId);
            TweetsXer.stopRequested = true;
            this.reportProblem(`Stopping after ${consecutiveFailures} consecutive failures. ${TweetsXer.dCount} conversations deleted.`);
            break;
          }
          await this.handleSendFailure(`Deleting conversation failed with status ${response.status}`, this.parseRetryAfter(response.headers.get('retry-after')));
        }
      }
      this.tId = '';
      this.updateProgressBar();
      if (this.failedIds.size > 0) {
        this.updateInfo(`${this.dCount} conversations deleted. Gave up on ${this.failedIds.size} item(s); run it again later to retry them.`);
      }
    },

    async getTweetCount () {
      function parseTweetCount (text) {
        // End-anchored so digits in the name or handle can't be mistaken for the
        // count. Only English-style compact suffixes (K/M/B) are understood;
        // other locales may render counts differently (e.g. "万" in Japanese),
        // in which case this returns null and the script falls back to 1,000,000.
        const value = String(text || '').trim();
        const match = value.match(/([\d.,]+)\s*([KMB]?)\s+\w+$/i) || value.match(/([\d.,]+)\s*([KMB]?)$/i);
        if (!match) return null;

        const num = parseFloat(match[1].replace(/,/g, ''));
        if (Number.isNaN(num)) return null;
        const suffix = (match[2] || '').toUpperCase();
        const multiplier = suffix === 'K' ? 1e3 : suffix === 'M' ? 1e6 : suffix === 'B' ? 1e9 : 1;
        return Math.round(num * multiplier);
      }

      function extractTweetCount (selector) {
        const element = document.querySelector(selector);
        return element ? parseTweetCount(element.textContent) : null;
      }

      // Reads the count from whichever layout is served
      const readTweetCount = () => {
        // Old layout: prefer the exact "N posts" leaf inside the profile header.
        // The container also holds the display name ("Bobby2" + "375 posts" reads
        // as "Bobby2375 posts"), so a name ending in digits must not be glued on.
        const legacyHeader = document.querySelector('[data-testid="primaryColumn"]>div>div>div');
        const legacyLeaf = legacyHeader
          ? Array.from(legacyHeader.querySelectorAll('div'))
            .find((element) => element.children.length === 0 &&
              !element.closest('a') &&
              /^\s*[\d.,]+\s*[KMB]?\s+\S+\s*$/i.test(element.textContent || ''))
          : null;
        const legacyLeafCount = legacyLeaf ? parseTweetCount(legacyLeaf.textContent) : null;
        if (legacyLeafCount) return { count: legacyLeafCount, source: 'primaryColumn' };

        const primary = extractTweetCount('[data-testid="primaryColumn"]>div>div>div');
        if (primary) return { count: primary, source: 'primaryColumn' };

        const topNav = extractTweetCount('[data-testid="TopNavBar"]>div>div');
        if (topNav) return { count: topNav, source: 'TopNavBar' };

        // New layout: the count is a bare leaf node ("1,234 posts") next to the
        // display name in the profile header. Follower/following counts are
        // links there, so ignore anything inside an anchor.
        const leaf = Array.from(document.querySelectorAll('main div, main span'))
          .find((element) => element.children.length === 0 &&
            !element.closest('a') &&
            /^\s*[\d.,]+\s*[KMB]?\s+\S+\s*$/i.test(element.textContent || ''));
        const headerCount = leaf ? parseTweetCount(leaf.textContent) : null;
        return headerCount ? { count: headerCount, source: 'profileHeader' } : null;
      };

      // Read the count as soon as it renders instead of always sleeping a fixed
      // second. A zero is remembered but not trusted, since the header can show
      // "0 posts" briefly before the real value arrives.
      let found = null;
      try {
        for (let attempt = 0; attempt < 20; attempt++) {
          const candidate = readTweetCount();
          if (candidate && candidate.count > 0) {
            found = candidate;
            break;
          }
          if (candidate) found = candidate;
          if (attempt < 19) await TweetsXer.sleep(100);
        }
      } catch (error) {
        found = null;
      }
      if (found && found.count <= 0) found = null;

      const countSource = found ? found.source : 'fallback';
      if (found) {
        TweetsXer.TweetCount = found.count;
      } else {
        console.log("Wasn't able to find Tweet count on profile. Setting it to 1 million.");
        TweetsXer.TweetCount = 1000000; // prevents skipping everything when the count couldn't be read
      }

      // The count is known now, so the controls that depend on it can be used
      TweetsXer.controlsReady = true;
      TweetsXer.setRunning(TweetsXer.running);

      console.log(`${TweetsXer.TweetCount} Tweets on profile (read from: ${countSource}).`);
      this.updateInfo(countSource === 'fallback'
        ? 'Your Tweet count could not be read, so automatic skipping is disabled. Select your tweet-headers.js from your Twitter Data Export to start, and use Advanced Options to set how many Tweets to skip yourself if you need it.'
        : 'Select your tweet-headers.js from your Twitter Data Export to start the deletion of all your Tweets.');
      console.log('You can close the console now to reduce the memory usage.');
      console.log('Reopen the console if there are issues to see if an error shows up.');
    },

    async slowDelete () {
      // beginRun() also disables the other entry points
      const runToken = TweetsXer.beginRun();
      if (!runToken) return;
      const deleteReplies = document.getElementById('slowDeleteReplies')?.checked ?? false;

      // Make sure the right profile tab is open: Replies if replies should be deleted too,
      // otherwise Posts. This also covers starting from another tab (Likes, Media, etc.).
      if (!(await TweetsXer.selectProfileTab(deleteReplies))) {
        TweetsXer.updateInfo('Could not find the profile tabs. Open your profile and try again.');
        TweetsXer.endRun(runToken);
        return;
      }

      document.getElementById('start')?.remove();
      TweetsXer.total = TweetsXer.TweetCount;
      TweetsXer.createProgressBar();

      // Immediately jump to the bottom of the profile to trigger loading of older Tweets
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      await TweetsXer.sleep(2000); // give X time to load the next batch

      const newLayout = TweetsXer.isNewLayout();
      const handledKeys = new Set();
      const nextTarget = () => TweetsXer.findSlowDeleteTarget(handledKeys);

      let consecutiveErrors = 0;
      const maxConsecutiveErrors = 5;
      let hitErrorLimit = false;
      let skippedCount = 0;

      let emptyChecks = 0;
      while (emptyChecks < 5 && !TweetsXer.stopRequested) {
        if (!nextTarget()) {
          if (document.hidden) {
            // Browsers pause scroll/visibility-driven loading in hidden tabs, so X can't load
            // older Tweets right now. Wait for the tab to come back instead of giving up.
            TweetsXer.updateInfo(`${TweetsXer.dCount} deleted. Paused: this tab is in the background, so X can't load more Tweets. Bring it to the front to continue.`);
            await TweetsXer.waitUntilVisible();
            await TweetsXer.sleep(1000);
            continue;
          }

          // Nothing rendered right now; X may still be loading the next batch
          emptyChecks++;
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
          await TweetsXer.sleep(2000);
          continue;
        }
        emptyChecks = 0;

        // give the Tweets a chance to load; increase/decrease if necessary
        await TweetsXer.sleep(1200);

        // hide recommended profiles and other non-Tweet rows (old layout only;
        // the new layout's non-post rows have no article to act on)
        if (!newLayout) {
          document.querySelectorAll('section [data-testid="cellInnerDiv"]>div>div>div').forEach(x => x.remove());
          document.querySelectorAll('section [data-testid="cellInnerDiv"]>div>div>[role="link"]').forEach(x => x.remove());
        }

        try {
          const target = nextTarget();
          if (!target) continue; // the loop top re-sleeps, so this isn't a tight loop
          const { more, article } = target;

          // aim to center the Tweet in the viewport
          const rect = more.getBoundingClientRect();
          const targetY = window.scrollY + rect.top - window.innerHeight / 2 + rect.height / 2;
          TweetsXer.smoothScrollTo(targetY, 700); // not awaited, so deletion isn't delayed

          let counted = true;

          // everything below is scoped to this one Tweet (article), so a re-render
          // can't make us act on, or verify, a different Tweet
          if (newLayout) {
            const repostButton = TweetsXer.findRepostButton(article);
            if (repostButton && repostButton.getAttribute('aria-pressed') === 'true') {
              // This row reposts someone else's Tweet: undo it through the repost
              // menu, whose first entry is the undo action
              const dialogsBefore = TweetsXer.snapshotDialogs();
              repostButton.click();
              const menu = await waitForElemToExist('[role="menuitem"]');
              menu.click();
              // Undoing may or may not ask for a confirmation
              const confirm = await TweetsXer.waitForConfirmButton(1500, dialogsBefore);
              if (confirm) confirm.click();
              await TweetsXer.sleep(500);
              handledKeys.add(target.key); // the undone row can stay mounted
            } else if (!TweetsXer.isOwnPost(article)) {
              // Posts by other accounts (shown in the Replies tab) are never touched
              handledKeys.add(target.key);
              counted = false;
            } else {
              // delete Tweet
              more.click();
              const menu = await waitForElemToExist('[role="menuitem"]');
              const dialogsBefore = TweetsXer.snapshotDialogs();
              menu.click(); // the first entry is Delete for own posts
              const confirmation = await TweetsXer.waitForConfirmButton(undefined, dialogsBefore);
              if (!confirmation) throw new Error('Delete confirmation did not appear');
              confirmation.click();

              // verify the Tweet is actually gone before counting it
              for (let i = 0; i < 20 && article.isConnected; i++) await TweetsXer.sleep(250);
              if (article.isConnected) throw new Error('Tweet still present after delete');
            }
          } else {
            const unretweet = article.querySelector('[data-testid="unretweet"]');
            if (unretweet) {
              // if it is a Retweet, unretweet it
              unretweet.click();
              const confirmURT = await waitForElemToExist('[data-testid="unretweetConfirm"]');
              confirmURT.click();
              await TweetsXer.sleep(500);
              article.remove(); // Retweets can stay in the timeline after undoing, so remove manually
            } else {
              // delete Tweet
              more.click();

              const menu = await waitForElemToExist('[role="menuitem"]');
              if (menu.textContent.includes('@')) {
                // not our Tweet (the menu offers follow/unfollow), so skip it and don't count it
                // (this is what happens to other people's Tweets shown in the Replies tab)
                more.click();
                article.remove();
                counted = false;
              } else {
                menu.click();
                const confirmation = await waitForElemToExist('[data-testid="confirmationSheetConfirm"]');
                confirmation.click();

                // verify the Tweet is actually gone before counting it
                for (let i = 0; i < 20 && article.isConnected; i++) await TweetsXer.sleep(250);
                if (article.isConnected) throw new Error('Tweet still present after delete');
              }
            }
          }

          if (counted) {
            TweetsXer.dCount++;
            TweetsXer.updateProgressBar();

            // console progress update every 100 deletions
            if (TweetsXer.dCount % 100 === 0) {
              console.log(`${new Date().toUTCString()} Deleted ${TweetsXer.dCount} Tweets`);
            }
          } else {
            skippedCount++;
          }
          consecutiveErrors = 0;
        } catch (error) {
          console.error(`Error deleting tweet: ${error.message}`);
          TweetsXer.dismissOverlays(); // don't leave a stale menu/dialog for the next iteration
          consecutiveErrors++;
          if (consecutiveErrors >= maxConsecutiveErrors) {
            hitErrorLimit = true;
            console.log(`${consecutiveErrors} consecutive errors. Stopping.`);
            break;
          }
        }
      }

      const summary = `${TweetsXer.dCount} deleted, ${skippedCount} skipped (not yours).`;
      if (hitErrorLimit) {
        TweetsXer.reportProblem(`Stopped after ${consecutiveErrors} consecutive errors. ${summary} Please reload to confirm.`);
      } else {
        const outcome = TweetsXer.stopRequested ? 'Stopped' : 'Finished';
        console.log(`${outcome}. Total deleted: ${TweetsXer.dCount} Tweets. Skipped (not yours): ${skippedCount}. Please reload to confirm.`);
        TweetsXer.updateInfo(`${outcome}. ${summary} Please reload to confirm.`);
      }
      TweetsXer.endRun(runToken);
    },

    async unfollow () {
      // beginRun() also disables the other entry points
      const runToken = TweetsXer.beginRun();
      if (!runToken) return;

      let unfollowCount = 0;
      let consecutiveErrors = 0;
      let stoppedByError = false;

      try {
        const followingLink = document.querySelector('[href$="/following"]');
        if (!followingLink) {
          TweetsXer.updateInfo('Could not find the Following link. Open your profile and try again.');
          return;
        }
        followingLink.click();

        // The link is followed by the SPA, so both the URL and the list can lag
        // behind. Waiting prevents acting on a stale profile page and stops the
        // run from reporting a false "no accounts left" while the list loads.
        const onFollowingPage = () => window.location.pathname.toLowerCase().endsWith('/following');
        for (let i = 0; i < 40 && !onFollowingPage(); i++) await TweetsXer.sleep(250);
        if (!onFollowingPage()) {
          TweetsXer.updateInfo('Could not open the Following list. Reload your profile and try again.');
          return;
        }

        const hasRows = () => !!document.querySelector('[data-testid="UserCell"]') ||
          !!document.querySelector('li button[aria-haspopup="dialog"]');
        for (let i = 0; i < 40 && !hasRows(); i++) await TweetsXer.sleep(250);
        await TweetsXer.sleep(500); // let the first rows settle

        // Old layout: only cells that actually offer an unfollow button are usable;
        // the first row is sometimes our own account or a promoted/blocked entry.
        const nextCell = () => Array.from(document.querySelectorAll('[data-testid="UserCell"]'))
          .find((cell) => cell.querySelector('[data-testid$="-unfollow"]'));

        // New layout: no UserCell markup; each row is an <li> whose dialog button
        // opens the unfollow confirmation. Rows are keyed by account so a row that
        // stays mounted after unfollowing is never unfollowed twice.
        const handledAccounts = new Set();
        const accountOf = (button) => {
          const link = button.closest('li')?.querySelector('a[href^="/"]');
          if (!link) return null;
          return ((link.getAttribute('href') || '').split('/').filter(Boolean)[0] || '').toLowerCase() || null;
        };
        const nextDialogButton = () => Array.from(document.querySelectorAll('button[aria-haspopup="dialog"]'))
          .find((button) => {
            if (!button.closest('li')) return false;
            const account = accountOf(button);
            return !!account && !handledAccounts.has(account);
          });

        const legacyMode = !!document.querySelector('[data-testid="UserCell"]');

        while (!TweetsXer.stopRequested) {
          const cell = legacyMode ? nextCell() : null;
          const dialogButton = legacyMode ? null : nextDialogButton();
          if (!cell && !dialogButton) break;

          try {
            if (cell) {
              cell.scrollIntoView({ behavior: 'smooth' });
              cell.querySelector('[data-testid$="-unfollow"]').click();
              const confirm = await waitForElemToExist('[data-testid="confirmationSheetConfirm"]');
              confirm.click();
              await TweetsXer.sleep(250); // let the list settle before removing the row
              cell.remove();
            } else {
              const account = accountOf(dialogButton);
              const dialogsBefore = TweetsXer.snapshotDialogs();
              dialogButton.scrollIntoView({ behavior: 'smooth' });
              dialogButton.click();
              const confirm = await TweetsXer.waitForConfirmButton(8000, dialogsBefore);
              if (!confirm) throw new Error('Unfollow confirmation did not appear');
              confirm.click();
              if (account) handledAccounts.add(account);
              await TweetsXer.sleep(250);
            }
            unfollowCount++;
            consecutiveErrors = 0;
            if (unfollowCount % 10 === 0) {
              console.log(`${new Date().toUTCString()} Unfollowed ${unfollowCount} accounts`);
            }
            await TweetsXer.jitterSleep(200);
          } catch (error) {
            console.error(`Error unfollowing: ${error.message}`);
            TweetsXer.dismissOverlays();
            consecutiveErrors++;
            if (consecutiveErrors >= TweetsXer.maxConsecutiveFailures) {
              stoppedByError = true;
              TweetsXer.updateInfo(`Stopped after ${consecutiveErrors} consecutive errors. Unfollowed ${unfollowCount} accounts so far.`);
              break;
            }
            await TweetsXer.waitBeforeRetry('Unfollow failed.', 0, consecutiveErrors - 1);
          }
        }

        if (stoppedByError || TweetsXer.stopRequested) {
          console.log(`Stopped. Unfollowed ${unfollowCount} accounts. Please reload to confirm.`);
        } else {
          console.log(`No accounts left. Unfollowed ${unfollowCount} accounts. Please reload to confirm.`);
        }
      } finally {
        TweetsXer.endRun(runToken);
      }
    },
    stop () {
      this.stopRequested = true;
      this.running = false;
      this.removeProgressBar();
      const banner = document.getElementById(this.dId);
      if (banner) banner.remove();
      this.showPrompt('TweetXer stopped.');
    }
  };

  // The timeout goes through TweetsXer.sleep() so it isn't delayed by background-tab throttling
  const waitForElemToExist = (selector, timeout = 10000) => {
    const elem = document.querySelector(selector);
    if (elem) return Promise.resolve(elem);

    return new Promise((resolve, reject) => {
      let settled = false;
      const observer = new MutationObserver(() => {
        const found = document.querySelector(selector);
        if (found && !settled) {
          settled = true;
          observer.disconnect();
          resolve(found);
        }
      });
      observer.observe(document.body, { subtree: true, childList: true });

      TweetsXer.sleep(timeout).then(() => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        reject(new Error(`Timed out waiting for ${selector}`));
      });
    });
  };

  TweetsXer.boot();
})();
