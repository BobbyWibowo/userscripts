import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  abortTimeouts,
  addCard,
  cleanup,
  dispatchReceived,
  dispatchRequested,
  fetchCalls,
  holdFetches,
  installPage,
  intersect,
  lastObserver,
  loadNoview,
  navigate,
  navigateFinish,
  navigateStart,
  playerPayload,
  pump,
  pumpProcessed,
  receivedMetadata,
  releaseFetches,
  setResponder,
  vid
} from '../helpers/youtube-noview-harness.js';

const watchUrl = id => `https://www.youtube.com/watch?v=${id}`;

const failResponder = () => ({ ok: false, status: 500, json: async () => ({}) });

const playerResponder = overrides => call => {
  const videoId = JSON.parse(call.options.body).videoId;
  return { ok: true, status: 200, json: async () => playerPayload(videoId, overrides) };
};

/**
 * Per-video view counts through the API — the only view-count source since
 * the old-design DOM parser was removed (2026-11-16). Unmapped ids fall back
 * to the harness default of '5000'.
 */
const viewsResponder = mapping => call => {
  const videoId = JSON.parse(call.options.body).videoId;
  return {
    ok: true,
    status: 200,
    json: async () => playerPayload(videoId, { viewCount: mapping[videoId] ?? '5000' })
  };
};

/** Flush trailing promise continuations without moving the fake clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('youtube-noview boot and config', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('registers a single MutationObserver and injects the core styles', async () => {
    const fx = await loadNoview();

    const observers = fx.mutationObservers();
    expect(observers).toHaveLength(1);
    expect(observers[0].observeCalls).toHaveLength(1);
    expect(observers[0].observeCalls[0].target).toBe(document.documentElement);
    expect(observers[0].observeCalls[0].options).toEqual({ childList: true, subtree: true });

    const styles = fx.styles();
    expect(styles[0]).toContain('data-noview_threshold_unmet');
    expect(styles[0]).toContain('display: none !important');
    // hide-processing style hangs off the URL-gate attribute on <html> and
    // embeds the video selectors (page gating is no longer a DOM selector).
    expect(styles[1]).toContain('html[data-noview_allowed_page]');
    expect(styles[1]).toContain(':is(');
  });

  it('extends the preset video selectors with a valid custom selector from storage (#5)', async () => {
    const fx = await loadNoview({ env: { SELECTORS_VIDEO: 'ytd-custom-card' } });

    expect(fx.styles()[1]).toContain('ytd-custom-card');
    expect(fx.styles()[1]).toContain('ytd-rich-item-renderer');
  });

  it('falls back to presets when a custom selector from storage is invalid (#5)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fx = await loadNoview({ env: { SELECTORS_VIDEO: 'div[' } });

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('falling back to preset'),
      'div['
    );
    // Script must keep running: styles exist and cards still process.
    expect(fx.styles()[1]).toContain('ytd-rich-item-renderer');
    expect(fx.styles()[1]).not.toContain('div[');
    expect(fx.mutationObservers()).toHaveLength(1);

    setResponder(viewsResponder({ [vid(1)]: '500' }));
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');
  });

  it('gates the "Hid video" log behind MODE: silent in PROD, logged in DEV (#9b)', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await loadNoview();
    setResponder(viewsResponder({ [vid(1)]: '500' }));
    const [prodCard] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => prodCard.dataset.noview_threshold_unmet === '999');
    expect(logSpy.mock.calls.some(c => String(c[0]).includes('Hid video'))).toBe(false);

    logSpy.mockClear();
    // Dispose the PROD instance first: it would otherwise observe the same
    // card (and its early in-flight noview_id marker would make the DEV
    // instance skip it), hiding the DEV log this test asserts.
    cleanup();
    await loadNoview({ env: { MODE: 'DEV' } });
    setResponder(viewsResponder({ [vid(2)]: '500' }));
    const [devCard] = installPage({ cards: [{ href: watchUrl(vid(2)) }] });
    navigate();
    await pump(() => devCard.dataset.noview_threshold_unmet === '999');
    expect(logSpy.mock.calls.some(c => String(c[0]).includes('Hid video'))).toBe(true);
  });
});

describe('youtube-noview navigation and reconcile', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('processes cards already in the DOM at yt-navigate-finish via reconcile (#1)', async () => {
    await loadNoview();
    setResponder(viewsResponder({ [vid(1)]: '500' }));
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    expect(card.dataset.noview_id).toBeUndefined();

    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');
    expect(card.dataset.noview_id).toBe(vid(1));
    expect(card.dataset.noview_views).toBe('500');
  });

  it('skips reconcile for cards that already carry data-noview_id (#1)', async () => {
    await loadNoview();
    setResponder(viewsResponder({ [vid(2)]: '500' }));
    const [done, fresh] = installPage({
      cards: [
        { href: watchUrl(vid(1)) },
        { href: watchUrl(vid(2)) }
      ]
    });
    done.dataset.noview_id = 'PRESET';

    navigate();
    await pump(() => fresh.dataset.noview_threshold_unmet === '999');
    await flush();

    expect(done.dataset.noview_id).toBe('PRESET');
    expect(done.dataset.noview_views).toBeUndefined();
  });

  it('discovers cards appended after navigation through the mutation scan, including custom selectors', async () => {
    await loadNoview({ env: { SELECTORS_VIDEO: 'ytd-custom-card' } });
    setResponder(viewsResponder({ [vid(1)]: '500' }));
    installPage({ cards: [] });
    navigate();

    // Appended after the reconcile already ran: only the observer can find it.
    const custom = document.createElement('ytd-custom-card');
    custom.innerHTML = `<a href="${watchUrl(vid(1))}">video</a>`;
    document.getElementById('contents').appendChild(custom);

    await pump(() => custom.dataset.noview_threshold_unmet === '999');
    expect(custom.dataset.noview_id).toBe(vid(1));
    expect(custom.dataset.noview_views).toBe('500');
  });

  it('keeps IntersectionObserver targets across a lone yt-navigate-finish', async () => {
    await loadNoview();
    setResponder(viewsResponder({ [vid(1)]: '500', [vid(2)]: '500' }));
    const [visible, below] = installPage({
      cards: [
        { href: watchUrl(vid(1)) },
        { href: watchUrl(vid(2)), hidden: true }
      ]
    });

    // Initial load fires yt-navigate-finish without a preceding start; the
    // eager card processes and the hidden one is observed.
    navigateFinish();
    await pump(() => visible.dataset.noview_views !== undefined);
    expect(lastObserver().targets.has(below)).toBe(true);

    // A stray second finish must reuse the observer instead of recreating it
    // (recreation drops targets, and the seenCards dedupe then keeps the
    // reconcile from re-observing — cards stick below the fold forever).
    navigateFinish();
    expect(lastObserver().targets.has(below)).toBe(true);

    intersect(below);
    await pump(() => below.dataset.noview_threshold_unmet === '999');
  });

  it('creates the IntersectionObserver without the no-op delay option (#8)', async () => {
    await loadNoview();
    installPage({ cards: [] });
    navigate();

    const io = lastObserver();
    expect(io).toBeDefined();
    expect(io.options).toEqual({ threshold: 0 });
    expect(io.options.delay).toBeUndefined();
  });

  it('defers [hidden] cards to the IntersectionObserver and processes them on intersect (#9d)', async () => {
    await loadNoview();
    setResponder(viewsResponder({ [vid(1)]: '500', [vid(2)]: '500' }));
    const [visible, hidden] = installPage({
      cards: [
        { href: watchUrl(vid(1)) },
        { href: watchUrl(vid(2)), hidden: true }
      ]
    });

    navigate();
    await pump(() => visible.dataset.noview_views !== undefined);
    await flush();

    // Hidden card has no box → observed instead of eagerly processed.
    expect(hidden.dataset.noview_views).toBeUndefined();
    expect(lastObserver().targets.has(hidden)).toBe(true);
    expect(lastObserver().targets.has(visible)).toBe(false);

    intersect(hidden);
    await pump(() => hidden.dataset.noview_threshold_unmet === '999');
  });
});

describe('youtube-noview URL path gating', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('gates processing on the URL: disallowed paths skipped, /watch and /gaming allowed', async () => {
    await loadNoview();
    setResponder(viewsResponder({ [vid(4)]: '500', [vid(5)]: '500' }));

    // Disallowed: search results — cards must stay untouched, attribute off.
    history.pushState({}, '', '/results?search_query=test');
    const [disallowed] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await vi.advanceTimersByTimeAsync(300);
    expect(disallowed.dataset.noview_views).toBeUndefined();
    expect(document.documentElement.hasAttribute('data-noview_allowed_page')).toBe(false);

    // Segment boundary: /watchfoo must not match the /watch pattern.
    history.pushState({}, '', '/watchfoo');
    const [nearMiss] = installPage({ cards: [{ href: watchUrl(vid(2)) }] });
    navigate();
    await vi.advanceTimersByTimeAsync(300);
    expect(nearMiss.dataset.noview_views).toBeUndefined();

    // Query + fragment are ignored: /watch?v=…#t=10 is still /watch.
    history.pushState({}, '', `/watch?v=${vid(3)}#t=10`);
    const [watchCard] = installPage({ cards: [{ href: watchUrl(vid(4)) }] });
    navigate();
    await pump(() => watchCard.dataset.noview_threshold_unmet === '999');
    expect(document.documentElement.hasAttribute('data-noview_allowed_page')).toBe(true);

    // /gaming is part of the shipped preset.
    history.pushState({}, '', '/gaming');
    const [gamingCard] = installPage({ cards: [{ href: watchUrl(vid(5)) }] });
    navigate();
    await pump(() => gamingCard.dataset.noview_threshold_unmet === '999');
    expect(document.documentElement.hasAttribute('data-noview_allowed_page')).toBe(true);
  });

  it('extends the preset with custom ALLOWED_PAGE_PATHS from storage', async () => {
    await loadNoview({ env: { ALLOWED_PAGE_PATHS: ['/my-path'] } });
    setResponder(viewsResponder({ [vid(1)]: '500' }));

    history.pushState({}, '', '/my-path');
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');
    expect(document.documentElement.hasAttribute('data-noview_allowed_page')).toBe(true);
  });

  it('ignores a stale SELECTORS_ALLOWED_PAGE value from old settings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fx = await loadNoview({ env: { SELECTORS_ALLOWED_PAGE: '::bogus((' } });

    // The retired key is never read: no selector validation error and none of
    // its value leaks into the generated CSS.
    expect(errorSpy).not.toHaveBeenCalled();
    expect(fx.styles().join('')).not.toContain('::bogus');

    // The new system still works on an allowed path.
    setResponder(viewsResponder({ [vid(1)]: '500' }));
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');
  });
});

describe('youtube-noview video ID extraction', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('extracts IDs from watch, shorts, live and embed URLs; fails open on unknown paths', async () => {
    await loadNoview();
    const ids = [vid(1), vid(2), vid(3), vid(4)];
    const cards = [
      { href: watchUrl(ids[0]) },
      { href: `https://www.youtube.com/shorts/${ids[1]}` },
      { href: `https://www.youtube.com/live/${ids[2]}` },
      { href: `https://www.youtube.com/embed/${ids[3]}` },
      { href: 'https://www.youtube.com/browse/guide' }
    ];
    const els = installPage({ cards });

    navigate();
    await pumpProcessed(5);

    expect(els[0].dataset.noview_id).toBe(ids[0]);
    expect(els[1].dataset.noview_id).toBe(ids[1]);
    expect(els[2].dataset.noview_id).toBe(ids[2]);
    expect(els[3].dataset.noview_id).toBe(ids[3]);
    // Unknown path: fail open — marker set, no ID, no hiding.
    expect(els[4].dataset.noview_id).toBeUndefined();
    expect(els[4].dataset.noview_views).toBe('');
    expect(els[4].dataset.noview_threshold_unmet).toBeUndefined();
    // The four resolvable IDs each went through the API path.
    expect(fetchCalls()).toHaveLength(4);
  });
});

describe('youtube-noview threshold decisions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('applies thresholds from API view counts (hide at/below, keep above)', async () => {
    await loadNoview();
    // API is the only view-count source since the old-design DOM parser was
    // removed (2026-11-16) — per-video counts prove the threshold math.
    setResponder(viewsResponder({
      [vid(1)]: '500',
      [vid(2)]: '999',
      [vid(3)]: '1000'
    }));
    const els = installPage({
      cards: [
        { href: watchUrl(vid(1)) },
        { href: watchUrl(vid(2)) },
        { href: watchUrl(vid(3)) }
      ]
    });

    navigate();
    await pumpProcessed(3);

    expect(els[0].dataset.noview_threshold_unmet).toBe('999');
    expect(els[1].dataset.noview_threshold_unmet).toBe('999');
    expect(els[2].dataset.noview_threshold_unmet).toBeUndefined();
    expect(els[2].dataset.noview_views).toBe('1000');
    expect(fetchCalls()).toHaveLength(3);
  });

  it('applies the distinct NEW-badge threshold when configured', async () => {
    await loadNoview({ env: { VIEWS_THRESHOLD_NEW: 50 } });
    setResponder(viewsResponder({
      [vid(1)]: '100',
      [vid(2)]: '100',
      [vid(3)]: '10'
    }));

    const els = installPage({
      cards: [
        { href: watchUrl(vid(1)), badge: true },
        { href: watchUrl(vid(2)) },
        { href: watchUrl(vid(3)), badge: true }
      ]
    });
    navigate();
    await pumpProcessed(3);

    // Badge present: judged against NEW threshold (50), not the default 999.
    expect(els[0].dataset.noview_threshold_unmet).toBeUndefined();
    expect(els[0].dataset.noview_views).toBe('100');
    // No badge: default threshold applies.
    expect(els[1].dataset.noview_threshold_unmet).toBe('999');
    // Badge + below NEW threshold: NEW value reported.
    expect(els[2].dataset.noview_threshold_unmet).toBe('50');
    expect(fetchCalls()).toHaveLength(3);
  });

  it('skips upcoming videos reported by the API without hiding them', async () => {
    await loadNoview();
    setResponder(playerResponder({ isUpcoming: true, viewCount: '10' }));

    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
    expect(card.dataset.noview_views).toBe('');
    expect(fetchCalls()).toHaveLength(1);
  });

  it('fetches and applies VIEWS_THRESHOLD_LIVE from the API', async () => {
    await loadNoview({ env: { VIEWS_THRESHOLD_LIVE: 100 } });
    setResponder(playerResponder({ isLive: true, viewCount: '50' }));

    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet !== undefined);

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBe('100');
    expect(card.dataset.noview_views).toBe('50');
  });

  it('skips fetch for allowlisted channels found early through the lockup bridge', async () => {
    await loadNoview({ env: { ALLOWED_CHANNEL_IDS: ['UC_allowed'] } });

    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), channelId: 'UC_allowed' }]
    });
    navigate();
    await pump(() => card.dataset.noview_allowed_channel !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_allowed_channel).toBe('true');
    expect(card.dataset.noview_channel_ids).toBe('["UC_allowed"]');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
    expect(card.dataset.noview_views).toBe('');
  });

  it('still fetches for a non-allowlisted early channel (API supplies channelIDs)', async () => {
    await loadNoview({ env: { ALLOWED_CHANNEL_IDS: ['UC_allowed'] } });
    setResponder(playerResponder({ viewCount: '500' }));

    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), channelId: 'UC_other' }]
    });
    navigate();
    await pump(() => card.dataset.noview_views === '500');

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBe('999');
    expect(card.dataset.noview_allowed_channel).toBeUndefined();
  });
});

describe('youtube-noview DOM view parser and playlist skip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('uses an exact PLAY_ARROW view count from the DOM without fetching', async () => {
    await loadNoview();
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '14' }] });

    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('14');
  });

  it('treats compact view text as ≥1000 for sub-1000 thresholds without fetching', async () => {
    await loadNoview();
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '70K' }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    // Compact ⇒ ≥1000 ⇒ above the default 999 threshold, exact decision
    // without the API; synthetic floor lands in noview_views.
    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1000');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('fetches compact view text when a ≥1000 threshold is configured', async () => {
    await loadNoview({ env: { VIEWS_THRESHOLD: 5000 } });
    setResponder(playerResponder({ viewCount: '70000' }));
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '70K' }] });

    navigate();
    await pump(() => card.dataset.noview_views === '70000');

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('skips playlists outright: visible, no threshold, no fetch', async () => {
    await loadNoview();
    // watch-style URL: getVideoID resolves the embedded video, but the
    // lockup's contentType says playlist → skipped, not API-fallbacked.
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), playlist: true }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
    expect(card.dataset.noview_id).toBe(vid(1));
  });

  it('never skips a video whose views row is missing (playlist false-positive guard)', async () => {
    await loadNoview();
    // contentType VIDEO + no PLAY_ARROW row → must fall through to the API,
    // never be treated as a playlist.
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), noViewsRow: true }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_views).toBe('5000');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('reads the symbol envelope when data is a function (live home shape)', async () => {
    await loadNoview();
    // Live home desktop lockups store componentProps.data as a FUNCTION
    // carrying the symbol envelope — a typeof-object-only guard rejects it
    // and forces every +1K card back to the API (2026-11-16 regression).
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), viewsText: '70K', dataAsFunction: true }]
    });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1000');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('reads signed-in home wrapper payloads under the content envelope (live 2026-12-26)', async () => {
    await loadNoview();
    // On signed-in home, componentProps sits on the wrapping
    // ytd-rich-item-renderer (not the inner lockup) and the symbol store's
    // value wraps the payload in content.lockupViewModel /
    // content.shortsLockupViewModel. Missing either hop forced every card
    // (normal videos and shorts) to the API fallback.
    const [videoCard, shortsCard, playlistCard] = installPage({
      cards: [
        { href: watchUrl(vid(1)), viewsText: '496K', homePayload: true },
        { href: watchUrl(vid(2)), type: 'shorts', viewsText: '2.9M views', homePayload: true },
        { href: watchUrl(vid(3)), playlist: true, homePayload: true }
      ]
    });

    navigate();
    await pump(() => videoCard.dataset.noview_views !== undefined &&
      shortsCard.dataset.noview_views !== undefined &&
      playlistCard.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(videoCard.dataset.noview_views).toBe('1000');
    expect(shortsCard.dataset.noview_views).toBe('1000');
    // Playlist contentType inside content.lockupViewModel is still recognized.
    expect(playlistCard.dataset.noview_views).toBe('');
  });

  it('routes labelled exact shorts rows to the API (watching guard)', async () => {
    await loadNoview();
    // Shorts rows carry no PLAY_ARROW icon gate, so a live row can look like
    // an exact view count ("428 watching"). Labelled exacts therefore take the
    // API path, which is authoritative; compact values still settle locally.
    const [viewCard, watchingCard] = installPage({
      cards: [
        { href: watchUrl(vid(1)), type: 'shorts', viewsText: '428 views' },
        { href: watchUrl(vid(2)), type: 'shorts', viewsText: '428 watching' }
      ]
    });

    navigate();
    await pump(() => viewCard.dataset.noview_views !== undefined &&
      watchingCard.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(2);
    expect(viewCard.dataset.noview_views).toBe('5000');
    expect(watchingCard.dataset.noview_views).toBe('5000');
  });

  it('trusts a bare-number shorts row as exact', async () => {
    await loadNoview();
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'shorts', viewsText: '428' }]
    });

    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('428');
  });

  it('shorts shelf: compact secondaryText acts as ≥1000 without fetching', async () => {
    await loadNoview();
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'shorts', viewsText: '2.7M views' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1000');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('waits for late-rendered legacy metadata instead of fetching', async () => {
    await loadNoview();
    // YouTube inserts the grid card before its #metadata-line text renders
    // (document-start execution); a one-shot parse would fetch the API.
    const [card] = installPage({
      cards: [{
        href: watchUrl(vid(1)),
        type: 'grid',
        lateViewsText: '90M views \u00B7 1mo ago',
        lateViewsDelayMs: 300
      }]
    });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1000');
  });

  it('falls back to the API when legacy metadata never renders', async () => {
    await loadNoview();
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'grid', viewsText: '' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '5000', 8000);

    expect(fetchCalls()).toHaveLength(1);
  });

  it('shorts shelf: secondRow parts settle compact locally and route labelled exacts to the API', async () => {
    await loadNoview();
    // /gaming Featured/Community Shorts shape: no secondaryText; the count is
    // in overlayMetadata.secondRow.metadataParts[*].text.content. Parts can be
    // ambiguous (an age part must never read as an exact count).
    const [compactCard, exactCard, bareCard] = installPage({
      cards: [
        { href: watchUrl(vid(1)), type: 'shorts', secondRowText: '367K views' },
        { href: watchUrl(vid(2)), type: 'shorts', secondRowText: '428 views' },
        { href: watchUrl(vid(3)), type: 'shorts', secondRowText: '428' }
      ]
    });

    navigate();
    await pump(() => compactCard.dataset.noview_views === '1000');
    await pump(() => exactCard.dataset.noview_views === '5000');
    await pump(() => bareCard.dataset.noview_threshold_unmet === '999');

    expect(fetchCalls()).toHaveLength(1);
    expect(bareCard.dataset.noview_views).toBe('428');
  });

  it('does not read a secondRow age part as an exact view count', async () => {
    await loadNoview();
    // "3 days ago" classifies as a small "exact" number on its own, so the
    // shorts guard must reject the labelled form and use the API instead.
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'shorts', secondRowText: '3 days ago' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '5000');

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('leaves digit-less secondRow parts (e.g. Live) on the API path', async () => {
    await loadNoview();
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'shorts', secondRowText: 'Live' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '5000');

    expect(fetchCalls()).toHaveLength(1);
  });

  it('shorts shelf payload is never mistaken for a playlist', async () => {
    await loadNoview();
    // The shorts payload has no contentType/contentId, yet it is a truthy
    // payload: a playlist false-positive would show noview_views '' with
    // no fetch. Instead the missing views text must fall to the API and
    // the card must be thresholded normally.
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), type: 'shorts' }] });

    navigate();
    await pump(() => card.dataset.noview_views === '5000');

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('settles old-design grid cards from the combined metadata line without fetching', async () => {
    await loadNoview();
    const [exactCard, compactCard, twoSpanCard] = installPage({
      cards: [
        { href: watchUrl(vid(1)), type: 'grid', viewsText: '428 views \u00B7 1mo ago' },
        { href: watchUrl(vid(2)), type: 'grid', viewsText: '1.3M views \u00B7 Streamed 5mo ago' },
        { href: watchUrl(vid(3)), type: 'grid', viewsText: '1.2M', ageText: 'Streamed 1d ago' }
      ]
    });

    navigate();
    await pump(() => exactCard.dataset.noview_threshold_unmet === '999');
    await pump(() => compactCard.dataset.noview_views !== undefined);
    await pump(() => twoSpanCard.dataset.noview_views !== undefined);

    // "428 views · 1mo ago" → exact 428 ≤ 999 → hidden via the DOM;
    // "1.3M views · Streamed 5mo ago" (combined) and the two-span
    // ["1.2M", "Streamed 1d ago"] → compact ⇒ synthetic floor 1000.
    expect(fetchCalls()).toHaveLength(0);
    expect(exactCard.dataset.noview_views).toBe('428');
    expect(compactCard.dataset.noview_views).toBe('1000');
    expect(twoSpanCard.dataset.noview_views).toBe('1000');
    expect(compactCard.dataset.noview_threshold_unmet).toBeUndefined();
    expect(twoSpanCard.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('settles two-span legacy exact counts only when the views span is a bare number', async () => {
    await loadNoview();
    const [bare, labeled] = installPage({
      cards: [
        { href: watchUrl(vid(1)), type: 'grid', viewsText: '428', ageText: '1d ago' },
        { href: watchUrl(vid(2)), type: 'grid', viewsText: '428 views', ageText: '1d ago' }
      ]
    });

    navigate();
    await pump(() => bare.dataset.noview_threshold_unmet === '999');
    await pump(() => labeled.dataset.noview_views !== undefined);

    // Bare "428" settles exactly (hidden, no fetch). "428 views" in the
    // two-span variant could equally be a "watching" row, so it fails open
    // to the API rather than risking a false hide.
    expect(fetchCalls()).toHaveLength(1);
    expect(bare.dataset.noview_views).toBe('428');
    expect(labeled.dataset.noview_views).toBe('5000');
  });

  it('leaves old-design live rows (no age part after the separator) on the API path', async () => {
    await loadNoview();
    // Ongoing live shows concurrent viewers only ("428 watching") — parsing it
    // as exact views would false-hide a live stream; it must stay on the API.
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'grid', viewsText: '428 watching' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '5000');

    expect(fetchCalls()).toHaveLength(1);
  });

  it('falls back to the API when the legacy metadata line has no countable views part', async () => {
    await loadNoview();
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), type: 'grid', viewsText: 'No views \u00B7 1d ago' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '5000');

    expect(fetchCalls()).toHaveLength(1);
  });

  it('still fetches when VIEWS_THRESHOLD_LIVE is configured despite an exact DOM row', async () => {
    await loadNoview({ env: { VIEWS_THRESHOLD_LIVE: 100 } });
    setResponder(playerResponder({ isLive: true, viewCount: '50' }));
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '14' }] });

    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '100');

    // isLive has no DOM source — the API wins even though the row was exact.
    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_views).toBe('50');
  });

  it('fetches despite an exact DOM row when a channel allowlist is configured', async () => {
    await loadNoview({ env: { ALLOWED_CHANNEL_IDS: ['UC_allowed'] } });
    setResponder(playerResponder({ viewCount: '500' }));
    // Non-allowlisted bridge channel: parent-channel matching needs API
    // channelIDs, so the DOM fast path stays off.
    const [card] = installPage({
      cards: [{ href: watchUrl(vid(1)), viewsText: '14', channelId: 'UC_other' }]
    });

    navigate();
    await pump(() => card.dataset.noview_views === '500');

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBe('999');
    expect(card.dataset.noview_allowed_channel).toBeUndefined();
  });

  it('skips the API for compact text when only sub-1000 thresholds are configured (even with LIVE)', async () => {
    await loadNoview({ env: { VIEWS_THRESHOLD_LIVE: 100 } });
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '70K' }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    // Compact ⇒ ≥1000 ⇒ above 999 and 100 alike — isLive cannot flip that.
    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1000');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('skips the API for an exact count that exceeds every configured threshold', async () => {
    await loadNoview({ env: { ALLOWED_CHANNEL_IDS: ['UC_allowed'] } });
    // Exact 1,500 > max(999, 0, 0): never hidden, whatever the API's
    // isLive / parent channels could say. (Grouped or compact strings are
    // treated as compact by the classifier, so a bare token is used here.)
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: '1500' }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('1500');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('sends digit-less view strings to the API instead of assuming ≥1000', async () => {
    await loadNoview();
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)), viewsText: 'views' }] });

    navigate();
    await pump(() => card.dataset.noview_views !== undefined);

    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_views).toBe('5000'); // harness default responder
  });
});

describe('youtube-noview request throttling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('caps concurrent player requests at 3 and passes a 15s abort timeout (#4)', async () => {
    await loadNoview();
    holdFetches();
    const els = installPage({
      cards: [1, 2, 3, 4, 5].map(n => ({ href: watchUrl(vid(n)) }))
    });

    navigate();
    await pump(() => fetchCalls().length === 3);
    // Slots are full: no further request starts while the first three hang.
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchCalls()).toHaveLength(3);
    expect(abortTimeouts()).toContain(15000);

    releaseFetches();
    await pump(() => els.every(el => el.dataset.noview_views !== undefined));
    expect(fetchCalls()).toHaveLength(5);
  });

  it('spaces player request starts by at least the minimum interval (#4)', async () => {
    await loadNoview();
    holdFetches();
    installPage({
      cards: [1, 2, 3].map(n => ({ href: watchUrl(vid(n)) }))
    });

    navigate();
    await pump(() => fetchCalls().length === 1);

    // Second start is gated: 100ms is well under the 250ms floor (+ jitter).
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchCalls()).toHaveLength(1);
    // Past the floor (250 + floor(0.5*150) = 325ms with pinned Math.random).
    await vi.advanceTimersByTimeAsync(300);
    await pump(() => fetchCalls().length === 2);

    await vi.advanceTimersByTimeAsync(100);
    expect(fetchCalls()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(300);
    await pump(() => fetchCalls().length === 3);
  });

  it('drops queued requests when the user SPA-navigates mid-throttle (#4 hardening)', async () => {
    await loadNoview();
    holdFetches();
    const els = installPage({
      cards: [1, 2, 3, 4, 5].map(n => ({ href: watchUrl(vid(n)) }))
    });

    navigate();
    await pump(() => fetchCalls().length === 3);

    // Navigate away while requests 4 and 5 are still queued behind slots.
    navigateStart();
    releaseFetches();
    await pump(() => els.every(el => el.dataset.noview_views !== undefined));

    // Only the three in-flight requests ever hit the network.
    expect(fetchCalls()).toHaveLength(3);
    expect(els[0].dataset.noview_views).toBe('5000');
    expect(els[3].dataset.noview_views).toBe('');
    expect(els[3].dataset.noview_threshold_unmet).toBeUndefined();
  });
});

describe('youtube-noview shared ID watcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('runs a single shared 1s interval for all processed cards (#2)', async () => {
    const fx = await loadNoview();
    installPage({
      cards: [1, 2, 3].map(n => ({ href: watchUrl(vid(n)) }))
    });

    navigate();
    await pumpProcessed(3);
    await flush();

    const oneSecondIntervals = fx.intervalCalls().filter(([, delay]) => delay === 1000);
    expect(oneSecondIntervals).toHaveLength(1);
  });

  it('reprocesses a card whose anchor href changed to a new video ID (#2)', async () => {
    await loadNoview();
    const idA = vid(1);
    const idB = vid(2);
    setResponder(viewsResponder({ [idA]: '5000', [idB]: '500' }));
    const [card] = installPage({ cards: [{ href: watchUrl(idA) }] });

    navigate();
    await pump(() => card.dataset.noview_id === idA);
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();

    // YouTube recycles the node for a different video.
    card.querySelector('a').href = watchUrl(idB);

    await vi.advanceTimersByTimeAsync(1100);
    await pump(() => card.dataset.noview_id === idB);

    expect(card.dataset.noview_id).toBe(idB);
    expect(card.dataset.noview_threshold_unmet).toBe('999');
    expect(card.dataset.noview_views).toBe('500');
  });

  it('clears the hidden state when a processed card is recycled off-video (#10)', async () => {
    await loadNoview();
    const id = vid(1);
    setResponder(viewsResponder({ [id]: '500' }));
    const [card] = installPage({ cards: [{ href: watchUrl(id) }] });

    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    // The node now renders something without a video target.
    card.querySelector('a').remove();

    await vi.advanceTimersByTimeAsync(1100);

    expect(card.dataset.noview_id).toBeUndefined();
    expect(card.dataset.noview_views).toBeUndefined();
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });
});

describe('youtube-noview metadata fetch retries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('retries a failed fetch with backoff and settles once it succeeds (#6)', async () => {
    await loadNoview();
    const id = vid(1);
    const succeed = playerResponder({ viewCount: '500' });
    let attempts = 0;
    setResponder(call => {
      attempts += 1;
      return attempts === 1 ? failResponder(call) : succeed(call);
    });

    const [card] = installPage({ cards: [{ href: watchUrl(id) }] });
    navigate();
    await pump(() => card.dataset.noview_views === '');
    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();

    // Base delay elapsed: the retry runs and the now-known count hides it.
    await vi.advanceTimersByTimeAsync(15_000);
    await pump(() => card.dataset.noview_threshold_unmet === '999');
    expect(fetchCalls()).toHaveLength(2);
    expect(card.dataset.noview_views).toBe('500');
  });

  it('stops after three retries and leaves the card visible (#6)', async () => {
    await loadNoview();
    const id = vid(2);
    setResponder(failResponder);

    const [card] = installPage({ cards: [{ href: watchUrl(id) }] });
    navigate();
    await pump(() => card.dataset.noview_views === '');
    expect(fetchCalls()).toHaveLength(1);

    // Backoff is 15 s, 30 s, then 60 s: four attempts in total.
    await vi.advanceTimersByTimeAsync(15_000);
    await pump(() => fetchCalls().length === 2);
    await vi.advanceTimersByTimeAsync(30_000);
    await pump(() => fetchCalls().length === 3);
    await vi.advanceTimersByTimeAsync(60_000);
    await pump(() => fetchCalls().length === 4);

    // Budget exhausted: no further requests, card stays fail-open visible.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchCalls()).toHaveLength(4);
    expect(card.dataset.noview_views).toBe('');
    expect(card.dataset.noview_threshold_unmet).toBeUndefined();
  });

  it('settles a queued retry from a peer payload without refetching (#6 polish)', async () => {
    await loadNoview();
    const id = vid(3);
    setResponder(failResponder);

    const [card] = installPage({ cards: [{ href: watchUrl(id) }] });
    navigate();
    await pump(() => card.dataset.noview_views === '');
    expect(fetchCalls()).toHaveLength(1);

    // A peer instance fetched successfully while our retry was queued.
    dispatchReceived(id, receivedMetadata({ viewCount: '500' }));

    await vi.advanceTimersByTimeAsync(15_000);
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    // The retry consumed the peer's cached count instead of fetching again.
    expect(fetchCalls()).toHaveLength(1);
    expect(card.dataset.noview_views).toBe('500');
  });
});

describe('youtube-noview peer metadata protocol', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('uses a peer-provided view count from cache without fetching (#6)', async () => {
    await loadNoview();
    const id = vid(1);
    dispatchReceived(id, receivedMetadata({ viewCount: '500' }));

    const [card] = installPage({ cards: [{ href: watchUrl(id) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    expect(fetchCalls()).toHaveLength(0);
    expect(card.dataset.noview_views).toBe('500');
  });

  it('lets a peer payload replace a failed local entry and resolves the waiter (#6 regression)', async () => {
    await loadNoview();
    const id = vid(1);
    setResponder(failResponder);

    const card1 = installPage({ cards: [{ href: watchUrl(id) }] })[0];
    navigate();
    await pump(() => card1.dataset.noview_views !== undefined);
    expect(fetchCalls()).toHaveLength(1);
    // Local cache now holds viewCount: null; activeRequests entry expires at +500ms.
    await vi.advanceTimersByTimeAsync(600);

    // A peer instance announces it is fetching this video; we wait on it.
    dispatchRequested(id);
    const card2 = addCard({ href: watchUrl(id) });
    navigate();
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    // Waiter path: no second local fetch is started.
    expect(fetchCalls()).toHaveLength(1);
    expect(card2.dataset.noview_views).toBeUndefined();

    // Peer delivers: local null entry must be replaced and the waiter released.
    dispatchReceived(id, receivedMetadata({ viewCount: '500' }));
    await pump(() => card2.dataset.noview_threshold_unmet === '999');
    expect(card2.dataset.noview_views).toBe('500');
    expect(fetchCalls()).toHaveLength(1);
  });

  it('keeps a valid local view count when a peer payload arrives (#6)', async () => {
    await loadNoview();
    const id = vid(1);

    const card1 = installPage({ cards: [{ href: watchUrl(id) }] })[0];
    navigate();
    await pump(() => card1.dataset.noview_views === '5000');
    expect(fetchCalls()).toHaveLength(1);

    // Peer claims much lower views; local valid entry must win.
    dispatchReceived(id, receivedMetadata({ viewCount: '500' }));

    const card2 = addCard({ href: watchUrl(id) });
    navigate();
    await pump(() => card2.dataset.noview_views !== undefined);

    expect(card2.dataset.noview_views).toBe('5000');
    expect(card2.dataset.noview_threshold_unmet).toBeUndefined();
    expect(fetchCalls()).toHaveLength(1);
  });
});

describe('youtube-noview Innertube SAPISID auth', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearSapisidCookies();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    clearSapisidCookies();
  });

  const SAPISID_NAMES = ['SAPISID', '__Secure-3PAPISID', '__Secure-1PAPISID'];

  function clearSapisidCookies () {
    for (const name of SAPISID_NAMES) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  }

  /** Reference SAPISIDHASH computed with node:crypto — validates the script's pure-JS SHA-1. */
  const sapisidHeaderFor = (sapisid, atMs, origin) => {
    const timestamp = Math.floor(atMs / 1000);
    const hash = createHash('sha1').update(`${timestamp} ${sapisid} ${origin}`).digest('hex');
    return `SAPISIDHASH ${timestamp}_${hash}`;
  };

  const runOneFetch = async () => {
    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_views !== undefined);
    return fetchCalls()[0];
  };

  it('attaches SAPISIDHASH from GM_cookie, preferred over document.cookie, and caches it', async () => {
    document.cookie = 'SAPISID=DOCSAPISID';
    // GM_cookie's callback is (cookies, error) — not Node's error-first order.
    const list = vi.fn((details, respond) => respond([
      { name: 'PREF', value: 'unrelated' },
      { name: '__Secure-3PAPISID', value: 'THIRDPARTY' },
      { name: 'SAPISID', value: 'GMSAPISID' }
    ], null));
    vi.stubGlobal('GM_cookie', { list });

    await loadNoview();
    const cards = installPage({
      cards: [{ href: watchUrl(vid(1)) }, { href: watchUrl(vid(2)) }]
    });
    navigate();
    await pump(() => cards.every(card => card.dataset.noview_views !== undefined));

    // GM_cookie.list: URL must sit inside the script's @match rules, and the
    // positive result is TTL-cached across requests.
    expect(list).toHaveBeenCalledTimes(1);
    expect(list.mock.calls[0][0]).toEqual({ url: 'https://www.youtube.com/' });

    const calls = fetchCalls();
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      // GM_cookie's SAPISID wins over the different document.cookie value.
      expect(call.options.headers.Authorization).toBe(
        sapisidHeaderFor('GMSAPISID', call.at, window.location.origin)
      );
    }
  });

  it('falls back to document.cookie when GM_cookie is unavailable', async () => {
    document.cookie = 'SAPISID=DOCSAPISID';
    await loadNoview();

    const call = await runOneFetch();

    expect(call.options.headers.Authorization).toBe(
      sapisidHeaderFor('DOCSAPISID', call.at, window.location.origin)
    );
  });

  it('falls back to document.cookie when GM_cookie.list reports an error', async () => {
    document.cookie = 'SAPISID=DOCSAPISID';
    vi.stubGlobal('GM_cookie', {
      list: (details, respond) => respond(null, 'not supported')
    });
    await loadNoview();

    const call = await runOneFetch();

    expect(call.options.headers.Authorization).toBe(
      sapisidHeaderFor('DOCSAPISID', call.at, window.location.origin)
    );
  });

  it('fails open when GM_cookie never answers instead of stalling the fetch (#7)', async () => {
    document.cookie = 'SAPISID=DOCSAPISID';
    vi.stubGlobal('GM_cookie', { list: vi.fn() });
    await loadNoview();

    const startedAt = Date.now();
    const call = await runOneFetch();

    // The wedged manager callback costs at most the grace period, then the
    // request proceeds unauthenticated via the document.cookie fallback.
    expect(call.at - startedAt).toBeGreaterThanOrEqual(2000);
    expect(call.options.headers.Authorization).toBe(
      sapisidHeaderFor('DOCSAPISID', call.at, window.location.origin)
    );
  });

  it('omits Authorization when no SAPISID source exists (logged-out behavior unchanged)', async () => {
    await loadNoview();

    const call = await runOneFetch();

    expect(call.options.headers.Authorization).toBeUndefined();
    expect(call.options.headers['Content-Type']).toBe('application/json');
    expect(call.url).toBe('https://www.youtube.com/youtubei/v1/player');
  });
});

describe('youtube-noview style gating', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('always ships the hiding style and panel typography alongside the two optional styles', async () => {
    const styles = (await loadNoview()).styles();
    expect(styles).toHaveLength(4);
    expect(styles[0]).toContain('[data-noview_threshold_unmet]');
    expect(styles[0]).toContain('display: none !important');
    expect(styles[1]).toContain('visibility: hidden');
    expect(styles[2]).toContain('font-style: italic');
    // Threshold inputs and the list editors are monospace in the panel.
    expect(styles[3]).toContain('font-family: ui-monospace');
    expect(styles[3]).toContain('[data-key="ALLOWED_CHANNEL_IDS"] textarea');
    expect(styles[3]).toContain('[data-key^="SELECTORS_"] textarea');
    for (const key of ['VIEWS_THRESHOLD', 'VIEWS_THRESHOLD_NEW', 'VIEWS_THRESHOLD_LIVE']) {
      expect(styles[3]).toContain(`[data-key="${key}"] input`);
    }
  });

  it('DISABLE_STYLES removes only the allowed-channel indicator', async () => {
    const styles = (await loadNoview({ env: { DISABLE_STYLES: true } })).styles();
    expect(styles.some(css => css.includes('font-style: italic'))).toBe(false);
    expect(styles.some(css => css.includes('display: none !important'))).toBe(true);
    expect(styles.some(css => css.includes('visibility: hidden'))).toBe(true);
  });

  it('DISABLE_HIDE_PROCESSING removes only the hide-until-processed style', async () => {
    const styles = (await loadNoview({ env: { DISABLE_HIDE_PROCESSING: true } })).styles();
    expect(styles.some(css => css.includes('visibility: hidden'))).toBe(false);
    expect(styles.some(css => css.includes('display: none !important'))).toBe(true);
    expect(styles.some(css => css.includes('font-style: italic'))).toBe(true);
  });
});
describe('youtube-noview settings panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const installFakeSettings = ({ confirmResult = true } = {}) => {
    const state = {
      createCalls: [],
      openCalls: 0,
      confirmCalls: [],
      confirmResult
    };
    vi.stubGlobal('UserscriptSettings', {
      createSettingsPanel: options => {
        state.createCalls.push(options);
        return {
          open: () => {
            state.openCalls += 1;
          },
          hasUnsavedChanges: () => true
        };
      },
      confirm: options => {
        state.confirmCalls.push(options);
        return Promise.resolve(state.confirmResult);
      }
    });
    return state;
  };

  const openFakePanel = async () => {
    const state = installFakeSettings();
    const fx = await loadNoview();
    fx.menuCommands()[0].callback();
    return { state, fx, options: state.createCalls[0] };
  };

  it('registers one Settings menu command and creates the panel lazily', async () => {
    const state = installFakeSettings();
    const fx = await loadNoview();

    const commands = fx.menuCommands();
    expect(commands).toHaveLength(1);
    expect(commands[0].name).toBe('\u2699\uFE0F Settings');
    expect(state.createCalls).toHaveLength(0);

    commands[0].callback();
    expect(state.createCalls).toHaveLength(1);
    expect(state.openCalls).toBe(1);

    commands[0].callback();
    expect(state.createCalls).toHaveLength(1);
    expect(state.openCalls).toBe(2);
  });

  it('exposes the expected field keys, types, defaults, and tabs', async () => {
    const { options, fx } = await openFakePanel();
    const { fields } = options;

    expect(Object.keys(fields)).toEqual([
      'MODE',
      'DISABLE_STYLES',
      'DISABLE_HIDE_PROCESSING',
      'VIEWS_THRESHOLD',
      'VIEWS_THRESHOLD_NEW',
      'VIEWS_THRESHOLD_LIVE',
      'TEXT_BADGE_NEW',
      'ALLOWED_CHANNEL_IDS',
      'ALLOWED_PAGE_PATHS',
      'SELECTORS_VIDEO',
      'SELECTORS_BADGE_NEW'
    ]);
    expect(fields.MODE).toMatchObject({
      type: 'select',
      default: 'PROD',
      tab: 'General',
      options: { PROD: 'Production', DEV: 'Development' }
    });
    expect(fields.DISABLE_STYLES).toMatchObject({ type: 'checkbox', default: false, tab: 'General' });
    expect(fields.DISABLE_HIDE_PROCESSING).toMatchObject({ type: 'checkbox', default: false, tab: 'General' });
    expect(fields.DISABLE_STYLES.label).toBe('Disable allowed-channel styling');
    expect(fields.DISABLE_STYLES.description).toContain('italic');
    expect(fields.DISABLE_HIDE_PROCESSING.label).toBe('Disable hide-until-processed styling');
    expect(fields.DISABLE_HIDE_PROCESSING.description).toContain('until their view counts are processed');
    expect(fields.VIEWS_THRESHOLD).toMatchObject({ type: 'number', default: 999, tab: 'Thresholds' });
    expect(fields.VIEWS_THRESHOLD_NEW).toMatchObject({ type: 'number', default: null, tab: 'Thresholds' });
    expect(fields.VIEWS_THRESHOLD_LIVE).toMatchObject({ type: 'number', default: null, tab: 'Thresholds' });
    expect(fields.TEXT_BADGE_NEW).toMatchObject({ type: 'text', default: 'New', tab: 'Thresholds' });
    for (const key of ['ALLOWED_CHANNEL_IDS', 'ALLOWED_PAGE_PATHS']) {
      expect(fields[key]).toMatchObject({ type: 'textarea', tab: 'Filters' });
      expect(fields[key].default).toEqual([]);
    }
    for (const key of ['SELECTORS_VIDEO', 'SELECTORS_BADGE_NEW']) {
      expect(fields[key]).toMatchObject({ type: 'textarea', tab: 'Selectors' });
      expect(fields[key].default).toEqual([]);
    }
    expect([...new Set(Object.values(fields).map(field => field.tab))])
      .toEqual(['General', 'Thresholds', 'Filters', 'Selectors']);

    expect(options).toMatchObject({
      title: 'YouTube - Hide force-pushed low-view videos',
      height: 'min(70vh, 560px)',
      retainPending: true,
      discardOnCancel: true,
      reloadOnSave: true
    });
    expect(typeof options.footerContent).toBe('function');
    const reload = options.footerContent();
    expect(reload.textContent).toBe('Reload page');
    expect(reload.classList.contains('noview-settings-reload')).toBe(true);
    expect(reload.classList.contains('us-settings-button')).toBe(true);
    expect(fx.styles().some(css =>
      /dialog\.us-settings \.noview-settings-reload[\s\S]*margin-right: auto/.test(css)
    )).toBe(true);
    expect(typeof options.onBeforeCancel).toBe('function');
    expect(typeof options.storage.get).toBe('function');
    expect(typeof options.storage.set).toBe('function');
  });

  it('decodes legacy strings and encodes arrays for the textarea fields', async () => {
    const { options } = await openFakePanel();
    const { fields } = options;

    expect(fields.ALLOWED_CHANNEL_IDS.decode('UC1, UC2\nUC3')).toBe('UC1\nUC2\nUC3');
    expect(fields.ALLOWED_CHANNEL_IDS.decode(['UC1', 'UC2'])).toBe('UC1\nUC2');
    expect(fields.ALLOWED_CHANNEL_IDS.encode('UC1\nUC2,UC3')).toEqual(['UC1', 'UC2', 'UC3']);
    expect(fields.ALLOWED_CHANNEL_IDS.encode('  \n ')).toEqual([]);

    expect(fields.ALLOWED_PAGE_PATHS.decode('/gaming\n/watch')).toBe('/gaming\n/watch');
    expect(fields.ALLOWED_PAGE_PATHS.encode('/gaming, /watch')).toEqual(['/gaming', '/watch']);

    // A legacy comma-joined selector stays one line (commas may be syntax).
    expect(fields.SELECTORS_VIDEO.decode('ytd-a:is(b, c), ytd-d')).toBe('ytd-a:is(b, c), ytd-d');
    expect(fields.SELECTORS_VIDEO.decode(['a', 'b'])).toBe('a\nb');
    expect(fields.SELECTORS_VIDEO.encode('a\n:is(b, c)')).toEqual(['a', ':is(b, c)']);
    expect(fields.SELECTORS_VIDEO.encode('   ')).toBeNull();
  });

  it('validates custom selectors individually and as a combined list', async () => {
    const { options } = await openFakePanel();
    const field = options.fields.SELECTORS_VIDEO;

    expect(field.validate('')).toBe('');
    expect(field.validate(':is(div, span)\nul > li')).toBe('');
    const message = field.validate('div[\nspan');
    expect(message).toContain('Invalid custom selector');
    expect(message).toContain('div[');
  });

  it('validates thresholds and normalizes nulls to the stored defaults', async () => {
    const { options, fx } = await openFakePanel();
    const { fields, storage } = options;

    expect(fields.VIEWS_THRESHOLD.validate(null)).toContain('required');
    expect(fields.VIEWS_THRESHOLD.validate(1.5)).not.toBe('');
    expect(fields.VIEWS_THRESHOLD.validate(-1)).not.toBe('');
    expect(fields.VIEWS_THRESHOLD.validate(0)).toBe('');
    expect(fields.VIEWS_THRESHOLD_NEW.validate(null)).toBe('');
    expect(fields.VIEWS_THRESHOLD_LIVE.validate(null)).toBe('');
    expect(fields.VIEWS_THRESHOLD_LIVE.validate(10)).toBe('');

    storage.set('VIEWS_THRESHOLD', null);
    storage.set('VIEWS_THRESHOLD_NEW', null);
    storage.set('VIEWS_THRESHOLD_NEW', 5);
    storage.set('ALLOWED_CHANNEL_IDS', ['UC1']);

    const stored = fx.storage();
    expect(stored.get('VIEWS_THRESHOLD')).toBe(999);
    expect(stored.get('VIEWS_THRESHOLD_NEW')).toBe(5);
    expect(stored.get('ALLOWED_CHANNEL_IDS')).toEqual(['UC1']);
    expect(storage.get('SELECTORS_VIDEO', 'fallback')).toBe('fallback');
  });

  it('confirms before discarding unsaved changes only when there are any', async () => {
    const state = installFakeSettings({ confirmResult: false });
    const fx = await loadNoview();
    fx.menuCommands()[0].callback();
    const { onBeforeCancel } = state.createCalls[0];

    expect(await onBeforeCancel({ hasUnsavedChanges: () => false })).toBe(true);
    expect(state.confirmCalls).toHaveLength(0);

    expect(await onBeforeCancel({ hasUnsavedChanges: () => true })).toBe(false);
    expect(state.confirmCalls).toHaveLength(1);
    expect(state.confirmCalls[0].message).toContain('unsaved changes');
  });

  it('saves to storage only and leaves the startup CONFIG untouched', async () => {
    const state = installFakeSettings();
    const fx = await loadNoview();
    setResponder(viewsResponder({ [vid(1)]: '500' }));
    fx.menuCommands()[0].callback();
    const { storage, reloadOnSave } = state.createCalls[0];

    storage.set('VIEWS_THRESHOLD', 0);
    storage.set('ALLOWED_PAGE_PATHS', ['/nope']);

    const [card] = installPage({ cards: [{ href: watchUrl(vid(1)) }] });
    navigate();
    await pump(() => card.dataset.noview_threshold_unmet === '999');

    // CONFIG still holds the startup values: the old threshold hid 500 views
    // and the startup URL gate still allows '/'.
    expect(document.documentElement.hasAttribute('data-noview_allowed_page')).toBe(true);
    expect(reloadOnSave).toBe(true);
  });

  it('opens the real UserscriptSettings panel with the four tabs', async () => {
    delete globalThis.UserscriptSettings;
    await import('../../src/lib/settings-panel.js');
    try {
      const fx = await loadNoview();
      expect(fx.menuCommands()).toHaveLength(1);
      fx.menuCommands()[0].callback();

      expect([...document.querySelectorAll('.us-settings-tab')].map(tab => tab.textContent))
        .toEqual(['General', 'Thresholds', 'Filters', 'Selectors']);

      const reload = document.querySelector('.noview-settings-reload');
      expect(reload).not.toBeNull();
      expect(reload.textContent).toBe('Reload page');
      expect(reload.nextElementSibling.textContent).toBe('Cancel');

      // Saving through the real library round-trips the encoded shapes:
      // list fields persist as arrays, cleared optional numbers as null.
      document.querySelector('.us-settings-button-primary').click();
      const stored = fx.storage();
      expect(stored.get('VIEWS_THRESHOLD')).toBe(999);
      expect(stored.get('VIEWS_THRESHOLD_NEW')).toBeNull();
      expect(stored.get('VIEWS_THRESHOLD_LIVE')).toBeNull();
      expect(stored.get('ALLOWED_CHANNEL_IDS')).toEqual([]);

      const close = document.querySelector('.us-settings-close');
      if (close) close.click();
    } finally {
      delete globalThis.UserscriptSettings;
    }
  });

  it('shows live entry counts in the allowed-list labels', async () => {
    delete globalThis.UserscriptSettings;
    await import('../../src/lib/settings-panel.js');
    try {
      const fx = await loadNoview();
      fx.menuCommands()[0].callback();

      const channelBox = document.querySelector('[data-key="ALLOWED_CHANNEL_IDS"] textarea');
      const channelLabel = document.querySelector('[data-key="ALLOWED_CHANNEL_IDS"] .us-settings-label');
      expect(channelLabel.textContent).toBe('Allowed channel IDs (0)');

      channelBox.value = 'UC1, UC2\n\n UC3 ';
      channelBox.dispatchEvent(new Event('input', { bubbles: true }));
      expect(channelLabel.textContent).toBe('Allowed channel IDs (3)');
      const channelCount = channelLabel.querySelector('.noview-entry-count');
      expect(channelCount.tagName).toBe('SPAN');
      expect(channelCount.textContent).toBe('(3)');

      const pathBox = document.querySelector('[data-key="ALLOWED_PAGE_PATHS"] textarea');
      const pathLabel = document.querySelector('[data-key="ALLOWED_PAGE_PATHS"] .us-settings-label');
      expect(pathLabel.textContent).toBe('Allowed page paths (0)');

      pathBox.value = '/watch\n/gaming, /nope';
      pathBox.dispatchEvent(new Event('input', { bubbles: true }));
      expect(pathLabel.textContent).toBe('Allowed page paths (3)');
      expect(pathLabel.querySelector('.noview-entry-count').textContent).toBe('(3)');

      const close = document.querySelector('.us-settings-close');
      if (close) close.click();
    } finally {
      delete globalThis.UserscriptSettings;
    }
  });
});
