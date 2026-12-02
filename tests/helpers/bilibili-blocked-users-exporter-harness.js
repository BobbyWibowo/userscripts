/**
 * Reusable harness for `src/bilibili-blocked-users-exporter.user.js`.
 *
 * The userscript is an IIFE with no exports, so GM APIs, timers, prompts, and
 * the download path are stubbed before importing it with `vi.resetModules()`.
 * Tests drive it through the captured menu commands and assert the JSON that
 * would have been downloaded — never private script state.
 */
import { vi } from 'vitest';

const SCRIPT_SPECIFIER = '../../src/bilibili-blocked-users-exporter.user.js';

const WBI_IMG = {
  img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
  sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png'
};

const DEFAULT_BLOCKED_USERS = [
  { mid: 1001, uname: 'Alpha' },
  { mid: 1002, uname: 'Beta' }
];

const DEFAULT_FOLLOWERS = {
  1001: 5000,
  1002: 2500
};

const DEFAULT_VIDEO_LISTS = {
  1001: [
    { bvid: 'BV1BBB', title: 'Alpha older', created: 1700000200 },
    { bvid: 'BV1AAA', title: 'Alpha newest', created: 1700000300 }
  ],
  1002: [
    { bvid: 'BV2CCC', title: 'Beta only', created: 1700000150 }
  ]
};

const DEFAULT_VIDEO_DETAILS = {
  BV1AAA: {
    title: 'Alpha newest',
    pubdate: 1700000300,
    stat: { view: 1000, like: 50, favorite: 10 },
    tags: [
      { tag_name: 'common', tag_type: 'old_channel' },
      { tag_name: 'bgm', tag_type: 'bgm' },
      { tag_name: 'alpha', tag_type: 'topic' }
    ]
  },
  BV1BBB: {
    title: 'Alpha older',
    pubdate: 1700000200,
    stat: { view: 800, like: 24, favorite: 8 },
    tags: [
      { tag_name: 'common', tag_type: 'old_channel' },
      { tag_name: 'older', tag_type: 'topic' }
    ]
  },
  BV2CCC: {
    title: 'Beta only',
    pubdate: 1700000150,
    stat: { view: 400, like: 10, favorite: 4 },
    tags: [
      { tag_name: 'beta', tag_type: 'topic' }
    ]
  }
};

let current = null;

const jsonResponse = payload => ({ code: 0, message: '0', ...payload });

const createRouter = ({ blockedUsers, followers, videoLists, videoDetails }) => url => {
  if (url.includes('/x/relation/blacks')) {
    return jsonResponse({
      data: {
        total: blockedUsers.length,
        list: blockedUsers.map(user => ({ mid: user.mid, uname: user.uname }))
      }
    });
  }

  if (url.includes('/x/relation/stat')) {
    const vmid = new URL(url).searchParams.get('vmid');
    return jsonResponse({ data: { follower: followers[vmid] ?? 0 } });
  }

  if (url.includes('/x/web-interface/nav')) {
    return jsonResponse({ data: { wbi_img: WBI_IMG } });
  }

  if (url.includes('/x/space/wbi/arc/search')) {
    const mid = new URL(url).searchParams.get('mid');
    const videos = videoLists[mid] || [];
    return jsonResponse({
      data: {
        page: { count: videos.length },
        list: { vlist: videos }
      }
    });
  }

  if (url.includes('/x/web-interface/wbi/view/detail') || url.includes('/x/web-interface/view/detail')) {
    const bvid = new URL(url).searchParams.get('bvid');
    const detail = videoDetails[bvid];
    if (!detail) return { code: -404, message: 'video not found' };
    return jsonResponse({
      data: {
        View: {
          title: detail.title,
          pubdate: detail.pubdate,
          stat: detail.stat
        },
        Tags: detail.tags
      }
    });
  }

  return { code: -404, message: `unexpected URL: ${url}` };
};

export const loadBilibiliExporter = async ({
  settings = {},
  blockedUsers = DEFAULT_BLOCKED_USERS,
  followers = DEFAULT_FOLLOWERS,
  videoLists = DEFAULT_VIDEO_LISTS,
  videoDetails = DEFAULT_VIDEO_DETAILS,
  hold = () => false
} = {}) => {
  const store = new Map(Object.entries(settings));
  const commands = [];
  const requests = [];
  const held = [];
  const listeners = [];
  const logs = { info: [], warn: [], error: [], table: [] };
  let capturedBlob = null;
  let downloadName = null;

  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);

  const originalWindowAdd = window.addEventListener;
  const originalDocumentAdd = document.addEventListener;
  const wrapAdd = (target, original) => (type, listener, options) => {
    listeners.push([target, type, listener, options]);
    return original.call(target, type, listener, options);
  };

  const consoleSpies = [
    vi.spyOn(console, 'group').mockImplementation(() => {}),
    vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {}),
    vi.spyOn(console, 'groupEnd').mockImplementation(() => {}),
    vi.spyOn(console, 'info').mockImplementation((...args) => logs.info.push(args.join(' '))),
    vi.spyOn(console, 'warn').mockImplementation((...args) => logs.warn.push(args.join(' '))),
    vi.spyOn(console, 'error').mockImplementation((...args) => logs.error.push(args.join(' '))),
    vi.spyOn(console, 'table').mockImplementation(value => logs.table.push(value))
  ];

  const originalBlob = globalThis.Blob;
  class CapturingBlob {
    constructor (parts) {
      this.textValue = (parts || []).join('');
    }
  }
  globalThis.Blob = CapturingBlob;

  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(blob => {
    capturedBlob = blob;
    return 'blob:bilibili-blocked-users-test';
  });
  URL.revokeObjectURL = vi.fn();

  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    downloadName = this.download;
  });

  const originalPrompt = window.prompt;
  const originalAlert = window.alert;
  window.prompt = vi.fn(() => null);
  window.alert = vi.fn();

  const navigatorLocksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
  try {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  } catch { /* Older jsdom may not allow this; the script no-ops without locks. */ }

  globalThis.GM_getValue = (key, fallback) => (store.has(key) ? store.get(key) : fallback);
  globalThis.GM_setValue = (key, value) => { store.set(key, value); };
  globalThis.GM_registerMenuCommand = (label, fn) => {
    commands.push({ label, fn });
    return commands.length;
  };

  const route = createRouter({ blockedUsers, followers, videoLists, videoDetails });

  const respond = (details, payload) => {
    const text = JSON.stringify(payload);
    details.onload?.({
      status: 200,
      statusText: 'OK',
      responseHeaders: '',
      responseText: text,
      response: text
    });
  };

  globalThis.GM_xmlhttpRequest = details => {
    const url = String(details.url);
    requests.push({ url, headers: details.headers });

    if (hold(url)) {
      const pending = { url, details, aborted: false };
      held.push(pending);
      return {
        abort: () => {
          pending.aborted = true;
          details.onabort?.();
        }
      };
    }

    setTimeout(() => respond(details, route(url)), 0);
    return { abort: () => {} };
  };

  window.addEventListener = wrapAdd(window, originalWindowAdd);
  document.addEventListener = wrapAdd(document, originalDocumentAdd);
  window.prompt = vi.fn(() => null);

  vi.resetModules();
  try {
    await import(SCRIPT_SPECIFIER);
  } finally {
    window.addEventListener = originalWindowAdd;
    document.addEventListener = originalDocumentAdd;
  }

  const findCommand = pattern => commands.find(command => pattern.test(command.label));

  const api = {
    commandLabels: () => commands.map(command => command.label),
    storedValue: key => store.get(key),
    requestUrls: () => requests.map(request => request.url),
    requests: () => requests,
    heldRequests: () => held,
    logs: () => logs,
    downloadName: () => downloadName,
    start: () => {
      const command = findCommand(/start.*export/i);
      if (!command) throw new Error('start-export menu command was not registered');
      command.fn();
    },
    configure: value => {
      const command = findCommand(/recent videos|video count/i);
      if (!command) throw new Error('recent-videos menu command was not registered');
      window.prompt = vi.fn(() => String(value));
      command.fn();
      window.prompt = vi.fn(() => null);
    },
    stop: () => {
      const command = findCommand(/stop.*export/i);
      if (!command) throw new Error('stop-export menu command was not registered');
      command.fn();
    },
    advanceUntil: async (predicate, maxSteps = 200) => {
      for (let step = 0; step < maxSteps; step += 1) {
        await Promise.resolve();
        if (predicate()) return;
        await vi.advanceTimersByTimeAsync(1100);
      }
      throw new Error('condition was not met before the timer budget ran out');
    },
    runUntilDownload: async (maxSteps = 200) => {
      for (let step = 0; step < maxSteps; step += 1) {
        await Promise.resolve();
        if (capturedBlob) return JSON.parse(capturedBlob.textValue);
        await vi.advanceTimersByTimeAsync(1100);
      }
      throw new Error('download was not captured before the timer budget ran out');
    }
  };

  current = {
    api,
    listeners,
    consoleSpies,
    randomSpy,
    clickSpy,
    originalWindowAdd,
    originalDocumentAdd,
    originalBlob,
    originalCreateObjectURL,
    originalRevokeObjectURL,
    originalPrompt,
    originalAlert,
    navigatorLocksDescriptor
  };

  return api;
};

export const cleanupBilibiliExporter = () => {
  if (!current) return;

  for (const [target, type, listener, options] of current.listeners) {
    target.removeEventListener(type, listener, options);
  }
  for (const spy of current.consoleSpies) spy.mockRestore();
  current.clickSpy.mockRestore();
  current.randomSpy.mockRestore();

  globalThis.Blob = current.originalBlob;
  if (current.originalCreateObjectURL === undefined) delete URL.createObjectURL;
  else URL.createObjectURL = current.originalCreateObjectURL;
  if (current.originalRevokeObjectURL === undefined) delete URL.revokeObjectURL;
  else URL.revokeObjectURL = current.originalRevokeObjectURL;

  window.prompt = current.originalPrompt;
  window.alert = current.originalAlert;

  if (current.navigatorLocksDescriptor) {
    Object.defineProperty(navigator, 'locks', current.navigatorLocksDescriptor);
  } else {
    delete navigator.locks;
  }

  delete globalThis.GM_getValue;
  delete globalThis.GM_setValue;
  delete globalThis.GM_registerMenuCommand;
  delete globalThis.GM_xmlhttpRequest;

  vi.useRealTimers();
  document.body.innerHTML = '';
  current = null;
};
