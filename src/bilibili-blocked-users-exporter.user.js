// ==UserScript==
// @name         Bilibili Blocked Users Exporter
// @namespace    https://github.com/BobbyWibowo
// @version      0.1.1
// @description  Export your Bilibili blocked-user list with follower counts, profile URLs, optional recent-video stats/tags, a JSON file, and a console table.
// @author       Bobby Wibowo
// @license      MIT
// @match        https://bilibili.com/*
// @match        https://*.bilibili.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=bilibili.com
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      api.bilibili.com
// @noframes
// ==/UserScript==

/**
 * What it does
 * - Reads the logged-in account's Bilibili blocked-user list.
 * - Reads each blocked user's follower count.
 * - Optionally reads the most recent N videos of each blocked user, including:
 *   - title and direct video URL
 *   - publication time
 *   - views, likes, favorites, and views-to-likes ratio
 *   - video tags (BGM pseudo-tags are excluded)
 * - Builds a per-user summary for the fetched videos:
 *   - number of videos successfully fetched
 *   - sorted list of unique tags
 *   - total views, likes, and favorites
 *   - average views, likes, favorites, and views-to-likes ratio per video
 * - Prints a console.table with username, MID, follower count, and video count.
 * - Prints direct profile URLs as clickable console links where the browser console supports them.
 * - Downloads a UTF-8 JSON file with all of the above.
 * - Manually stopping from the userscript menu generates a partial console report and JSON from
 *   the data collected so far (`"partial": true`). Reloading/navigating away cancels without
 *   generating a file.
 *
 * Views-to-likes ratio
 * - Each video's `stats.viewsToLikesRatio` is `likes / views * 100`, rounded to at most
 *   3 decimal places. It is a percentage number, not a 0-1 fraction (e.g., 2.753, not 0.02753).
 * - A video with zero views gets a ratio of 0.
 * - `summary.averages.viewsToLikesRatio` is the arithmetic mean of the per-video ratios
 *   that were actually fetched.
 *
 * How to use
 * 1. Install the .user.js file in Tampermonkey, Violentmonkey, or another manager that supports
 *    GM_registerMenuCommand, GM_getValue/GM_setValue, and GM_xmlhttpRequest.
 * 2. Open any matched bilibili.com page and make sure you are logged in.
 * 3. Optional: open the userscript manager's menu and choose
 *    "Set recent videos per user (0 = off)" to choose how many of each blocked user's most
 *    recent videos should be included. The default is 0 (video info disabled), and the maximum
 *    is 50. The chosen value is remembered across runs.
 * 4. Open the userscript manager's menu and choose
 *    "Start blocked-list export (JSON + console)".
 * 5. Keep that page open until the JSON download starts. The time required depends on the size of
 *    the blocklist and the video count because requests are intentionally sent one at a time with
 *    a minimum interval. Video mode adds one video-list request plus one detail request per video
 *    for every blocked user. It's recommended to have your Browser Console opened, and Info
 *    messages enabled, to monitor its progress.
 * 6. To cancel, reload/navigate away from the page (no file is generated), or use the manager's
 *    "Stop blocked-list export" command to generate a partial console report and JSON from the
 *    data collected so far.
 *
 * Rate-limit behavior
 * - Requests are serialized; no parallel API requests are made.
 * - A minimum 1-second interval (plus small jitter) is maintained between request starts.
 * - While running, the script holds a Web Lock. Chromium exempts Web Lock holders from its
 *   intensive hidden-tab timer throttling; ordinary hidden-tab throttling can still make waits
 *   longer, but the timestamp-based pacing never lets requests start too close together.
 * - Video mode uses WBI-signed endpoints. WBI keys are read from the nav endpoint, cached for
 *   about 30 minutes, and refreshed automatically if Bilibili returns a `v_voucher` rejection.
 * - HTTP 412/429 and Bilibili rate-limit/risk-control codes (-352, -412, -509, -799) are retried
 *   indefinitely with exponential backoff, capped at 10 minutes per wait.
 * - Retry-After is honored when present. The retry wait also includes a small positive jitter.
 * - Network timeouts/errors and temporary server errors are also retried with backoff.
 * - Authentication errors and other non-rate-limit errors are not retried forever.
 *
 * Notes
 * - No request is sent until the Start menu command is selected.
 * - You must be logged in to Bilibili to read your own blocked list.
 * - If a follower count cannot be retrieved, `followerCount` is null and the script continues.
 * - If a user's video list cannot be retrieved, that user gets an empty `recentVideos` array and
 *   a zeroed `summary`, and the script continues.
 * - If one video's details cannot be retrieved, that video is omitted from `recentVideos` and the
 *   script continues with the remaining videos. The console reports the failure count.
 * - The JSON is written as UTF-8 without a BOM. `recentVideos` and `summary` are only included
 *   when the video count is greater than 0. The top-level `partial` flag is false for a completed
 *   export and true for a manually stopped one.
 * - Partial exports include every blocked user discovered so far. Users whose follower/video
 *   requests had not completed yet keep null/empty values; videos already fetched for the user in
 *   progress are retained.
 * - The script does not modify your blocklist or any account data.
 */

(() => {
  'use strict';

  const API_BASE = 'https://api.bilibili.com';
  const PAGE_SIZE = 50;
  const MAX_RECENT_VIDEOS = 50;
  const RECENT_VIDEOS_SETTING = 'recentVideosPerUser';
  const MIN_REQUEST_INTERVAL_MS = 1000;
  const REQUEST_JITTER_MS = 250;
  const INITIAL_RETRY_BACKOFF_MS = 10_000;
  const MAX_RETRY_BACKOFF_MS = 10 * 60_000;
  const RETRY_JITTER_MS = 2_000;
  const REQUEST_TIMEOUT_MS = 30_000;
  const WBI_KEYS_TTL_MS = 30 * 60_000;
  const RATE_LIMIT_CODES = new Set([-352, -412, -509, -799, 412, 429]);

  const WBI_KEYS_PATH = '/x/web-interface/nav';
  const WBI_VIDEO_LIST_PATH = '/x/space/wbi/arc/search';
  const WBI_VIDEO_DETAIL_PATH = '/x/web-interface/wbi/view/detail';

  const MIXIN_KEY_ENC_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
    33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
    61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
    36, 20, 34, 44, 52,
  ];

  const MD5_SHIFTS = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  const MD5_K = new Int32Array(64);
  for (let index = 0; index < 64; index += 1) {
    MD5_K[index] = Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) | 0;
  }

  const state = {
    running: false,
    runId: 0,
    currentRequest: null,
    lastRequestStartedAt: 0,
    pendingTimers: new Set(),
    wbiKeys: null,
    wbiKeysFetchedAt: 0,
    partialExportRunId: 0,
    backgroundLocks: new Map(),
  };

  class CancelledError extends Error {
    constructor () {
      super('Export cancelled.');
      this.name = 'CancelledError';
    }
  }

  class FatalError extends Error {
    constructor (message, code = null) {
      super(message);
      this.name = 'FatalError';
      this.code = code;
    }
  }

  class TransientError extends Error {
    constructor (message, responseHeaders = '') {
      super(message);
      this.name = 'TransientError';
      this.responseHeaders = responseHeaders;
    }
  }

  function isActive (runId) {
    return state.running && state.runId === runId;
  }

  function assertActive (runId) {
    if (!isActive(runId)) throw new CancelledError();
  }

  function sleep (ms, runId) {
    return new Promise((resolve, reject) => {
      if (!isActive(runId)) {
        reject(new CancelledError());
        return;
      }

      const entry = { timer: null, reject };
      entry.timer = setTimeout(() => {
        state.pendingTimers.delete(entry);
        if (isActive(runId)) resolve();
        else reject(new CancelledError());
      }, ms);
      state.pendingTimers.add(entry);
    });
  }

  function stopExport ({ quiet = false, exportPartial = false } = {}) {
    if (!state.running) {
      if (!quiet) console.info('[Bilibili Export] No export is currently running.');
      return;
    }

    const activeRunId = state.runId;
    state.partialExportRunId = exportPartial ? activeRunId : 0;
    state.running = false;
    state.runId += 1;

    for (const entry of state.pendingTimers) {
      clearTimeout(entry.timer);
      entry.reject(new CancelledError());
    }
    state.pendingTimers.clear();

    const request = state.currentRequest;
    state.currentRequest = null;
    if (request && typeof request.abort === 'function') {
      try { request.abort(); } catch (_) { /* The request may already have completed. */ }
    }

    if (!quiet) {
      console.warn(
        exportPartial
          ? '[Bilibili Export] Cancellation requested. The export will finish with a partial JSON report.'
          : '[Bilibili Export] Cancellation requested.'
      );
    }
  }

  /**
   * Chromium heavily throttles timers in hidden tabs (eventually to about once
   * per minute), which can make a long export look stalled. Holding a Web Lock
   * is one of Chromium's documented intensive-throttling exemptions. The normal
   * hidden-tab timer throttle still applies, so the existing timestamp-based
   * pacing remains the authority for the minimum request interval.
   */
  function acquireBackgroundLock (runId) {
    if (!navigator.locks || typeof navigator.locks.request !== 'function') return;

    const lockName = `bilibili-blocked-users-exporter-${runId}-${Math.random().toString(36).slice(2)}`;
    try {
      navigator.locks.request(lockName, { ifAvailable: true }, lock => {
        if (!lock) {
          console.info('[Bilibili Export] Background timer lock unavailable; continuing without the hidden-tab exemption.');
          return undefined;
        }
        if (!isActive(runId)) return undefined;

        console.info('[Bilibili Export] Background timer lock acquired.');
        return new Promise(resolve => {
          state.backgroundLocks.set(runId, { release: resolve });
        });
      }).catch(error => {
        console.warn(`[Bilibili Export] Background timer lock failed: ${error.message || error}`);
      });
    } catch (error) {
      console.warn(`[Bilibili Export] Background timer lock failed: ${error.message || error}`);
    }
  }

  function releaseBackgroundLock (runId) {
    const lock = state.backgroundLocks.get(runId);
    if (!lock) return;

    state.backgroundLocks.delete(runId);
    try { lock.release(); } catch (_) { /* The lock may already have been released. */ }
  }

  function logVisibilityState () {
    if (!state.running) return;
    if (document.visibilityState === 'hidden') {
      console.info('[Bilibili Export] Tab is hidden. Pacing remains safe; the background lock reduces intensive timer throttling.');
    } else {
      console.info('[Bilibili Export] Tab is visible again.');
    }
  }

  function waitForRequestSlot (runId) {
    assertActive(runId);
    if (state.lastRequestStartedAt === 0) return Promise.resolve();

    const targetInterval = MIN_REQUEST_INTERVAL_MS + Math.floor(Math.random() * REQUEST_JITTER_MS);
    const elapsed = Date.now() - state.lastRequestStartedAt;
    const waitMs = Math.max(0, targetInterval - elapsed);
    return waitMs > 0 ? sleep(waitMs, runId) : Promise.resolve();
  }

  function gmGet (url, runId) {
    return new Promise((resolve, reject) => {
      assertActive(runId);
      let handle;
      let settled = false;

      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        if (state.currentRequest === handle) state.currentRequest = null;
        callback(value);
      };

      try {
        handle = GM_xmlhttpRequest({
          method: 'GET',
          url,
          timeout: REQUEST_TIMEOUT_MS,
          responseType: 'text',
          withCredentials: true,
          anonymous: false,
          headers: {
            Accept: 'application/json, text/plain, */*',
            Referer: 'https://www.bilibili.com/',
            via: 'page',
          },
          onload: response => finish(resolve, response),
          onerror: () => finish(reject, new TransientError('Network error while contacting Bilibili.')),
          ontimeout: () => finish(reject, new TransientError('Bilibili request timed out.')),
          onabort: () => finish(reject, new CancelledError()),
        });
        state.currentRequest = handle;
        if (!isActive(runId) && handle && typeof handle.abort === 'function') handle.abort();
      } catch (error) {
        finish(reject, new TransientError(`Could not start request: ${error.message || error}`));
      }
    });
  }

  function parseRetryAfter (headers) {
    if (!headers) return 0;
    const match = String(headers).match(/^retry-after\s*:\s*(.+?)\s*$/im);
    if (!match) return 0;

    const value = match[1].trim();
    if (/^\d+(?:\.\d+)?$/.test(value)) return Math.max(0, Number(value) * 1000);

    const targetTime = Date.parse(value);
    return Number.isFinite(targetTime) ? Math.max(0, targetTime - Date.now()) : 0;
  }

  function isRateLimited (status, json) {
    return status === 412 || status === 429 || RATE_LIMIT_CODES.has(Number(json && json.code));
  }

  function formatDuration (ms) {
    const totalSeconds = Math.ceil(ms / 1000);
    if (totalSeconds < 60) return `${totalSeconds}s`;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  }

  async function waitBeforeRetry (runId, retryNumber, reason, retryAfterMs = 0) {
    const exponent = Math.min(retryNumber, 10);
    const exponentialDelay = Math.min(
      INITIAL_RETRY_BACKOFF_MS * (2 ** exponent),
      MAX_RETRY_BACKOFF_MS
    );
    const delayMs = Math.max(exponentialDelay, retryAfterMs) + Math.floor(Math.random() * RETRY_JITTER_MS);
    console.warn(
      `[Bilibili Export] ${reason}. Retrying the same request in ${formatDuration(delayMs)} ` +
      `(retry ${retryNumber + 1}; retrying indefinitely until it succeeds or you cancel).`
    );
    await sleep(delayMs, runId);
  }

  async function apiGet (url, runId) {
    let retryNumber = 0;

    while (true) {
      assertActive(runId);
      await waitForRequestSlot(runId);
      assertActive(runId);
      state.lastRequestStartedAt = Date.now();

      let response;
      try {
        response = await gmGet(url, runId);
      } catch (error) {
        if (error instanceof CancelledError) throw error;
        await waitBeforeRetry(runId, retryNumber++, error.message || 'Transient network error');
        continue;
      }

      assertActive(runId);
      const status = Number(response.status || 0);
      let json = null;
      try {
        json = JSON.parse(response.responseText || response.response || '');
      } catch (_) {
        // Non-JSON responses can be transient anti-bot or gateway pages. Retry cautiously.
      }

      if (isRateLimited(status, json)) {
        const code = json && json.code !== undefined ? `API code ${json.code}` : `HTTP ${status}`;
        const message = json && json.message ? `: ${json.message}` : '';
        await waitBeforeRetry(
          runId,
          retryNumber++,
          `Bilibili rate limit / risk control (${code}${message})`,
          parseRetryAfter(response.responseHeaders)
        );
        continue;
      }

      if (status >= 500 || status === 0) {
        await waitBeforeRetry(runId, retryNumber++, `Temporary server response (HTTP ${status})`, parseRetryAfter(response.responseHeaders));
        continue;
      }

      if (status < 200 || status >= 300) {
        throw new FatalError(`Bilibili returned HTTP ${status}. Check the page session and try again later.`);
      }

      if (!json || typeof json !== 'object') {
        await waitBeforeRetry(runId, retryNumber++, 'Bilibili returned a non-JSON response (possibly a temporary challenge)');
        continue;
      }

      return json;
    }
  }

  function md5Hex (input) {
    const bytes = new TextEncoder().encode(String(input));
    const bitLength = bytes.length * 8;
    const paddedLength = (((bytes.length + 8) >>> 6) + 1) * 64;
    const buffer = new Uint8Array(paddedLength);
    buffer.set(bytes);
    buffer[bytes.length] = 0x80;

    const view = new DataView(buffer.buffer);
    view.setUint32(paddedLength - 8, bitLength >>> 0, true);
    view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    for (let offset = 0; offset < paddedLength; offset += 64) {
      const words = new Int32Array(16);
      for (let index = 0; index < 16; index += 1) {
        words[index] = view.getInt32(offset + index * 4, true);
      }

      let a = a0;
      let b = b0;
      let c = c0;
      let d = d0;

      for (let index = 0; index < 64; index += 1) {
        let f;
        let g;
        if (index < 16) {
          f = (b & c) | (~b & d);
          g = index;
        } else if (index < 32) {
          f = (d & b) | (~d & c);
          g = (5 * index + 1) % 16;
        } else if (index < 48) {
          f = b ^ c ^ d;
          g = (3 * index + 5) % 16;
        } else {
          f = c ^ (b | ~d);
          g = (7 * index) % 16;
        }

        f = (f + a + MD5_K[index] + words[g]) | 0;
        a = d;
        d = c;
        c = b;
        b = (b + ((f << MD5_SHIFTS[index]) | (f >>> (32 - MD5_SHIFTS[index])))) | 0;
      }

      a0 = (a0 + a) | 0;
      b0 = (b0 + b) | 0;
      c0 = (c0 + c) | 0;
      d0 = (d0 + d) | 0;
    }

    const words = [a0, b0, c0, d0];
    let hex = '';
    for (const word of words) {
      for (let index = 0; index < 4; index += 1) {
        hex += ((word >>> (index * 8)) & 0xff).toString(16).padStart(2, '0');
      }
    }
    return hex;
  }

  function getMixinKey (rawKey) {
    return MIXIN_KEY_ENC_TAB.map(index => rawKey[index]).join('').slice(0, 32);
  }

  function signWbiParams (params, mixinKey) {
    const wts = Math.round(Date.now() / 1000);
    const all = { ...params, wts };
    const query = Object.keys(all).sort().map(key => {
      const value = String(all[key]).replace(/[!'()*]/g, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    }).join('&');
    return `${query}&w_rid=${md5Hex(query + mixinKey)}`;
  }

  function invalidateWbiKeys () {
    state.wbiKeys = null;
    state.wbiKeysFetchedAt = 0;
  }

  async function ensureWbiKeys (runId) {
    const now = Date.now();
    if (state.wbiKeys && now - state.wbiKeysFetchedAt < WBI_KEYS_TTL_MS) return state.wbiKeys;

    const json = await apiGet(`${API_BASE}${WBI_KEYS_PATH}`, runId);
    const wbi = json && json.data && json.data.wbi_img;
    if (!wbi || !wbi.img_url || !wbi.sub_url) {
      throw new FatalError('Could not read WBI signing keys from Bilibili. Reload the page and try again.');
    }

    const imgKey = String(wbi.img_url).slice(String(wbi.img_url).lastIndexOf('/') + 1).split('.')[0];
    const subKey = String(wbi.sub_url).slice(String(wbi.sub_url).lastIndexOf('/') + 1).split('.')[0];
    state.wbiKeys = { mixinKey: getMixinKey(imgKey + subKey) };
    state.wbiKeysFetchedAt = Date.now();
    return state.wbiKeys;
  }

  async function signedApiGet (path, params, runId) {
    let retryNumber = 0;

    while (true) {
      assertActive(runId);
      const keys = await ensureWbiKeys(runId);
      const url = `${API_BASE}${path}?${signWbiParams(params, keys.mixinKey)}`;
      const json = await apiGet(url, runId);

      if (json && json.data && json.data.v_voucher) {
        invalidateWbiKeys();
        await waitBeforeRetry(runId, retryNumber++, 'Bilibili rejected the WBI signature (v_voucher)');
        continue;
      }

      return json;
    }
  }

  function assertApiSuccess (json, context) {
    const code = Number(json && json.code);
    if (code === 0) return;
    if (code === -101) {
      throw new FatalError('Bilibili reports that you are not logged in. Log in to Bilibili, reload the page, and start the export again.', -101);
    }
    const message = json && json.message ? String(json.message) : 'no error message supplied';
    throw new FatalError(`${context} failed with API code ${code}: ${message}`, code);
  }

  async function fetchBlockedUsers (runId, collected = []) {
    const seenMids = new Set(collected.map(user => user.mid));
    let expectedTotal = null;
    let page = 1;

    while (true) {
      assertActive(runId);
      const url = `${API_BASE}/x/relation/blacks?pn=${page}&ps=${PAGE_SIZE}`;
      const json = await apiGet(url, runId);
      assertApiSuccess(json, `Fetching blocked-list page ${page}`);

      const data = json.data || {};
      if (!Array.isArray(data.list)) {
        throw new FatalError(`Blocked-list page ${page} did not contain a valid list. The API response format may have changed.`);
      }

      const totalValue = Number(data.total);
      if (Number.isFinite(totalValue) && totalValue >= 0) expectedTotal = totalValue;

      let newOnPage = 0;
      for (const item of data.list) {
        const midValue = item && (item.mid ?? item.mid_str);
        if (midValue === undefined || midValue === null || String(midValue).trim() === '') continue;
        const mid = String(midValue);
        if (seenMids.has(mid)) continue;
        seenMids.add(mid);
        newOnPage += 1;
        collected.push({
          mid,
          username: String((item && (item.uname || item.name)) || ''),
          followerCount: null,
          profileUrl: `https://space.bilibili.com/${encodeURIComponent(mid)}`,
        });
      }

      console.info(
        `[Bilibili Export] Blocklist page ${page}: ${data.list.length} entries; ` +
        `${collected.length}${expectedTotal === null ? '' : ` / ${expectedTotal}`} unique users collected.`
      );

      if (data.list.length === 0) break;
      if (expectedTotal !== null && collected.length >= expectedTotal) break;
      if (data.list.length < PAGE_SIZE) break;
      if (newOnPage === 0) {
        console.warn('[Bilibili Export] Pagination returned no new user IDs; stopping to avoid looping on a repeated page.');
        break;
      }
      page += 1;
    }

    if (expectedTotal !== null && collected.length < expectedTotal) {
      console.warn(
        `[Bilibili Export] The API reported ${expectedTotal} blocked users, but ${collected.length} unique users were collected. ` +
        'The export will include the entries available in the response.'
      );
    }

    return collected;
  }

  async function fetchFollowerCount (mid, runId) {
    const url = `${API_BASE}/x/relation/stat?vmid=${encodeURIComponent(mid)}`;
    const json = await apiGet(url, runId);
    const code = Number(json && json.code);

    if (code === -101) {
      throw new FatalError('Bilibili reports that you are not logged in. Log in to Bilibili, reload the page, and start the export again.');
    }
    if (code !== 0) {
      const message = json && json.message ? String(json.message) : 'no error message supplied';
      console.warn(`[Bilibili Export] Could not read follower count for MID ${mid}: API code ${code} (${message}).`);
      return null;
    }

    const value = Number(json && json.data && json.data.follower);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  function round2 (value) {
    return Math.round(value * 100) / 100;
  }

  function round3 (value) {
    return Math.round(value * 1000) / 1000;
  }

  function toNonNegativeNumber (value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : 0;
  }

  function calculateViewsToLikesRatio (views, likes) {
    if (!views || views <= 0) return 0;
    return round3((likes / views) * 100);
  }

  function buildVideoSummary (videos) {
    const list = Array.isArray(videos) ? videos : [];
    const totals = { views: 0, likes: 0, favorites: 0 };
    const uniqueTags = new Set();
    let ratioTotal = 0;

    for (const video of list) {
      totals.views += video.stats.views;
      totals.likes += video.stats.likes;
      totals.favorites += video.stats.favorites;
      ratioTotal += video.stats.viewsToLikesRatio;
      for (const tag of video.tags) uniqueTags.add(tag);
    }

    const count = list.length;
    return {
      videoCount: count,
      uniqueTags: [...uniqueTags].sort(),
      totals,
      averages: {
        views: count ? round2(totals.views / count) : 0,
        likes: count ? round2(totals.likes / count) : 0,
        favorites: count ? round2(totals.favorites / count) : 0,
        viewsToLikesRatio: count ? round3(ratioTotal / count) : 0,
      },
    };
  }

  async function fetchVideoListItems (mid, limit, runId) {
    let json;
    try {
      json = await signedApiGet(WBI_VIDEO_LIST_PATH, {
        mid: String(mid),
        ps: String(Math.min(PAGE_SIZE, Math.max(limit + 5, 10))),
        pn: '1',
        order: 'pubdate',
        platform: 'web',
        web_location: '1550101',
        order_avoided: 'true',
      }, runId);
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      if (error instanceof FatalError && error.code === -101) throw error;
      if (error instanceof FatalError) {
        console.warn(`[Bilibili Export] Could not read recent videos for MID ${mid}: ${error.message}`);
        return [];
      }
      throw error;
    }

    const code = Number(json && json.code);
    if (code === -101) {
      throw new FatalError('Bilibili reports that you are not logged in. Log in to Bilibili, reload the page, and start the export again.', -101);
    }
    if (code !== 0) {
      const message = json && json.message ? String(json.message) : 'no error message supplied';
      console.warn(`[Bilibili Export] Could not read recent videos for MID ${mid}: API code ${code} (${message}).`);
      return [];
    }

    const vlist = json && json.data && json.data.list && json.data.list.vlist;
    if (!Array.isArray(vlist)) {
      console.warn(`[Bilibili Export] Recent-video list for MID ${mid} did not contain a valid vlist.`);
      return [];
    }

    return vlist
      .slice()
      .sort((a, b) => Number((b && b.created) || 0) - Number((a && a.created) || 0))
      .slice(0, limit);
  }

  async function fetchVideoDetail (bvid, fallbackTitle, runId) {
    try {
      let json = await signedApiGet(WBI_VIDEO_DETAIL_PATH, { bvid }, runId);
      let code = Number(json && json.code);

      if (code !== 0 && code !== -101) {
        json = await apiGet(
          `${API_BASE}/x/web-interface/view/detail?bvid=${encodeURIComponent(bvid)}`,
          runId
        );
        code = Number(json && json.code);
      }

      if (code === -101) {
        throw new FatalError('Bilibili reports that you are not logged in. Log in to Bilibili, reload the page, and start the export again.', -101);
      }
      if (code !== 0) {
        const message = json && json.message ? String(json.message) : 'no error message supplied';
        console.warn(`[Bilibili Export] Could not read details for video ${bvid}: API code ${code} (${message}).`);
        return null;
      }

      const view = json && json.data && json.data.View;
      if (!view) {
        console.warn(`[Bilibili Export] Video ${bvid} did not return a valid View object.`);
        return null;
      }

      const stat = view.stat || {};
      const views = toNonNegativeNumber(stat.view);
      const likes = toNonNegativeNumber(stat.like);
      const favorites = toNonNegativeNumber(stat.favorite);
      const pubdate = Number(view.pubdate);
      const tags = json && json.data && json.data.Tags;

      return {
        bvid: String(bvid),
        title: String(view.title || fallbackTitle || ''),
        url: `https://www.bilibili.com/video/${bvid}`,
        publishedAt: Number.isFinite(pubdate) && pubdate > 0
          ? new Date(pubdate * 1000).toISOString()
          : null,
        stats: {
          views,
          likes,
          favorites,
          viewsToLikesRatio: calculateViewsToLikesRatio(views, likes),
        },
        tags: Array.isArray(tags)
          ? tags
            .filter(tag => tag && tag.tag_type !== 'bgm')
            .map(tag => String(tag.tag_name || ''))
            .filter(Boolean)
          : [],
      };
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      if (error instanceof FatalError && error.code === -101) throw error;
      if (error instanceof FatalError) {
        console.warn(`[Bilibili Export] Could not read details for video ${bvid}: ${error.message}`);
        return null;
      }
      throw error;
    }
  }

  async function fetchRecentVideos (mid, limit, runId, videos = []) {
    const target = Array.isArray(videos) ? videos : [];
    const items = await fetchVideoListItems(mid, limit, runId);
    let failures = 0;

    for (const item of items) {
      assertActive(runId);
      const bvid = item && item.bvid;
      if (!bvid) {
        failures += 1;
        continue;
      }

      const video = await fetchVideoDetail(bvid, item.title, runId);
      if (video) target.push(video);
      else failures += 1;
    }

    return { videos: target, failures };
  }

  function timestampForFilename (date = new Date()) {
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  }

  function downloadJson (payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `bilibili-blocked-users-${timestampForFilename()}.json`;
    anchor.style.display = 'none';
    (document.body || document.documentElement).appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }

  function buildExportPayload (rows, recentVideoCount, { partial = false } = {}) {
    return {
      generatedAt: new Date().toISOString(),
      partial,
      videoCountPerUser: recentVideoCount,
      users: rows.map(row => {
        const user = {
          mid: row.mid,
          username: row.username,
          followerCount: row.followerCount,
          profileUrl: row.profileUrl,
        };

        if (recentVideoCount > 0) {
          const videos = Array.isArray(row.recentVideos) ? row.recentVideos : [];
          user.recentVideos = videos;
          user.summary = row.summary || buildVideoSummary(videos);
        }

        return user;
      }),
    };
  }

  function logResultsTable (rows, recentVideoCount, { partial = false } = {}) {
    const tableRows = rows.map(row => ({
      username: row.username,
      mid: row.mid,
      follower_count: row.followerCount === null ? '' : row.followerCount,
      video_count: recentVideoCount > 0
        ? (Array.isArray(row.recentVideos) ? row.recentVideos.length : 0)
        : '',
    }));

    console.group('[Bilibili Export] Results');
    console.info(`${partial ? 'Partial export' : 'Completed'}: ${rows.length} blocked users.`);
    console.table(tableRows);
    console.groupCollapsed('Direct profile links');
    for (const row of rows) {
      console.log(`${row.username || '(unnamed)'} (MID ${row.mid})`, row.profileUrl);
    }
    console.groupEnd();
    console.groupEnd();
  }

  async function runExport (runId, recentVideoCount) {
    console.group('[Bilibili Export] Blocked-list export');
    console.info('Started manually from the userscript manager. Requests will be sent sequentially and slowly.');
    console.info(`[Bilibili Export] Recent videos per user: ${recentVideoCount > 0 ? recentVideoCount : 'disabled'}.`);
    console.info('Use the userscript manager Stop command to cancel and export the data collected so far. Reloading/navigating away cancels without generating a file.');
    acquireBackgroundLock(runId);

    const partialRows = [];

    try {
      const rows = await fetchBlockedUsers(runId, partialRows);
      assertActive(runId);

      if (recentVideoCount > 0) {
        const estimatedRequests = rows.length * (2 + recentVideoCount);
        console.info(`[Bilibili Export] Fetching follower counts and up to ${recentVideoCount} recent videos for ${rows.length} blocked users.`);
        console.info(`[Bilibili Export] Estimated requests: ~${estimatedRequests} (about ${formatDuration(estimatedRequests * MIN_REQUEST_INTERVAL_MS)} at the minimum interval).`);
      } else {
        console.info(`[Bilibili Export] Fetching follower counts for ${rows.length} blocked users.`);
      }

      let processed = 0;
      let followerFailures = 0;
      let videoFailures = 0;
      let userFailures = 0;

      for (const row of rows) {
        assertActive(runId);

        try {
          if (recentVideoCount > 0) {
            console.info(
              `[Bilibili Export] User ${processed + 1}/${rows.length} (MID ${row.mid}): ` +
              `follower count and up to ${recentVideoCount} recent videos.`
            );
          }

          row.followerCount = await fetchFollowerCount(row.mid, runId);
          if (row.followerCount === null) followerFailures += 1;

          if (recentVideoCount > 0) {
            row.recentVideos = [];
            const result = await fetchRecentVideos(row.mid, recentVideoCount, runId, row.recentVideos);
            row.summary = buildVideoSummary(row.recentVideos);
            videoFailures += result.failures;
          }
        } catch (error) {
          if (error instanceof CancelledError || error instanceof FatalError) throw error;
          userFailures += 1;
          console.warn(`[Bilibili Export] User MID ${row.mid} failed: ${error.message || error}`);
        }

        processed += 1;
        if (processed % 25 === 0 || processed === rows.length) {
          console.info(
            `[Bilibili Export] Users processed: ${processed}/${rows.length}; ` +
            `follower counts unavailable: ${followerFailures}; video failures: ${videoFailures}; ` +
            `user failures: ${userFailures}.`
          );
        }
      }

      assertActive(runId);
      const payload = buildExportPayload(rows, recentVideoCount);
      logResultsTable(rows, recentVideoCount);
      downloadJson(payload);
      console.info(
        '[Bilibili Export] JSON download started. ' +
        `Follower counts unavailable: ${followerFailures}; video failures: ${videoFailures}; ` +
        `user failures: ${userFailures}.`
      );
    } catch (error) {
      if (error instanceof CancelledError) {
        if (state.partialExportRunId === runId) {
          console.info('[Bilibili Export] Manual cancellation. Building a partial export from the data collected so far.');
          const payload = buildExportPayload(partialRows, recentVideoCount, { partial: true });
          logResultsTable(partialRows, recentVideoCount, { partial: true });
          downloadJson(payload);
          console.info(`[Bilibili Export] Partial JSON download started with ${partialRows.length} blocked users.`);
        } else {
          console.info('[Bilibili Export] Cancelled. No JSON was generated.');
        }
      } else {
        console.error(`[Bilibili Export] Stopped: ${error.message || error}`);
      }
    } finally {
      releaseBackgroundLock(runId);
      if (state.partialExportRunId === runId) state.partialExportRunId = 0;
      console.groupEnd();
      if (state.runId === runId) state.running = false;
    }
  }

  function getRecentVideoCount () {
    const raw = GM_getValue(RECENT_VIDEOS_SETTING, 0);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isInteger(parsed) || parsed < 0) return 0;
    return Math.min(parsed, MAX_RECENT_VIDEOS);
  }

  function configureRecentVideos () {
    const current = getRecentVideoCount();
    const input = window.prompt(
      'How many most recent videos per blocked user should be exported?\n\n' +
      `Enter 0 to disable video info, or a whole number from 1 to ${MAX_RECENT_VIDEOS}.`,
      String(current)
    );
    if (input === null) return;

    const trimmed = input.trim();
    if (!/^\d+$/.test(trimmed)) {
      window.alert(`Enter a whole number from 0 to ${MAX_RECENT_VIDEOS}.`);
      return;
    }

    const parsed = Number(trimmed);
    if (parsed < 0 || parsed > MAX_RECENT_VIDEOS) {
      window.alert(`Enter a whole number from 0 to ${MAX_RECENT_VIDEOS}.`);
      return;
    }

    GM_setValue(RECENT_VIDEOS_SETTING, parsed);
    console.info(`[Bilibili Export] Recent videos per user set to ${parsed}${parsed === 0 ? ' (disabled)' : ''}.`);
  }

  function startExport () {
    if (state.running) {
      console.warn('[Bilibili Export] An export is already running.');
      return;
    }

    const recentVideoCount = getRecentVideoCount();
    state.running = true;
    const runId = ++state.runId;
    runExport(runId, recentVideoCount);
  }

  GM_registerMenuCommand('Start blocked-list export (JSON + console)', startExport);
  GM_registerMenuCommand('Set recent videos per user (0 = off)', configureRecentVideos);
  GM_registerMenuCommand('Stop blocked-list export', () => stopExport({ exportPartial: true }));

  document.addEventListener('visibilitychange', logVisibilityState);
  document.addEventListener('freeze', () => {
    if (!state.running) return;
    console.warn('[Bilibili Export] Page frozen by the browser. The export will continue when the page resumes.');
  });
  document.addEventListener('resume', () => {
    if (!state.running) return;
    console.info('[Bilibili Export] Page resumed.');
  });

  window.addEventListener('pagehide', () => stopExport({ quiet: true }), { once: true });
})();
