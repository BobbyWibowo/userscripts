import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachExportFile,
  cleanupTweetXer,
  infoText,
  installNewFollowing,
  installNewProfile,
  installNewTimeline,
  loadTweetXer,
  mockFetch,
  pump,
  setSessionCookie,
  startReady,
  tweetHeadersEntries,
  ytdFile
} from '../helpers/tweetxer-harness.js';

const startWithFile = async (tx, content) => {
  await startReady(tx);
  attachExportFile(content);
};

describe('TweetXer new-layout support', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanupTweetXer();
    vi.useRealTimers();
  });

  it('reads the Tweet count from the new profile header', async () => {
    installNewProfile({ tweetCount: '12.3K posts' });
    setSessionCookie();
    const fetchMock = mockFetch();
    const tx = await loadTweetXer();

    const ids = Array.from({ length: 13000 }, (_, index) => `id-${index}`);
    await startWithFile(tx, ytdFile('tweet_headers', tweetHeadersEntries(ids)));

    // 13000 - 12300 - 650 = 50 oldest skipped, so id-12949 is the first deletion
    await pump(() => fetchMock.calls.length === 1);
    expect(JSON.parse(fetchMock.calls[0].options.body).variables.tweet_id).toBe('id-12949');
    tx.stop();
  });

  it('starts quickly on the new layout without a header element', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();

    expect(document.querySelector('header')).toBeNull();
    tx.start();
    // The removed 10s header wait and old fixed 1s count wait would blow this
    // fake-time budget.
    await pump(() => {
      const input = document.getElementById('exportUpload_file');
      return Boolean(input) && !input.disabled;
    }, 300);

    expect(document.getElementById('exportUpload')).not.toBeNull();
  });

  it('switches back to the Posts tab from the Replies tab', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    window.history.replaceState({}, '', '/testuser/with_replies');
    document.getElementById('slowDeleteReplies').checked = false;
    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    expect(window.location.pathname).toBe('/testuser');
  });

  it('deletes own posts, undoes reposts and skips other accounts', async () => {
    installNewProfile();
    setSessionCookie();
    const fetchMock = mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { menu, dialog } = installNewTimeline({
      tweets: [
        { id: '101', author: 'testuser' },
        { id: '202', author: 'other', repost: true, reposted: true },
        { id: '303', author: 'other' }
      ]
    });

    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    expect(document.querySelectorAll('[data-navigation-stop]')).toHaveLength(1);
    expect(infoText()).toContain('2 deleted, 1 skipped');
    expect(fetchMock.calls).toHaveLength(0);
    // One header More (own post) and one Repost menu; only the delete asked for confirmation
    expect(menu.dataset.opens).toBe('2');
    expect(dialog.dataset.opens).toBe('1');
  });

  it('targets the outer post and leaves quoted-tweet menus alone', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { menu } = installNewTimeline({
      tweets: [{ id: '101', author: 'testuser', quoted: true }]
    });

    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    expect(document.querySelectorAll('[data-navigation-stop]')).toHaveLength(0);
    expect(infoText()).toContain('1 deleted, 0 skipped');
    expect(menu.dataset.opens).toBe('1');
  });

  it('keys posts by their own permalink when another status link comes first', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    installNewTimeline({
      tweets: [
        { id: '101', author: 'testuser', leadingStatusId: '777' },
        { id: '102', author: 'testuser', leadingStatusId: '777' }
      ]
    });

    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    // Without the own-link preference both rows would share key "777" and the
    // second one would be skipped as already handled.
    expect(document.querySelectorAll('[data-navigation-stop]')).toHaveLength(0);
    expect(infoText()).toContain('2 deleted, 0 skipped');
  });

  it('confirms localized dialogs by matching the action against the heading', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    installNewTimeline({
      tweets: [{ id: '101', author: 'testuser' }],
      dialog: { heading: 'ポストを削除しますか？', cancel: 'キャンセル', confirm: '削除' }
    });

    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    expect(document.querySelectorAll('[data-navigation-stop]')).toHaveLength(0);
    expect(infoText()).toContain('1 deleted, 0 skipped');
  });

  it('confirms the delete dialog, not an unrelated open dialog', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { unrelated } = installNewTimeline({
      tweets: [{ id: '101', author: 'testuser' }],
      unrelatedDialog: true,
      dialogDelayMs: 600
    });

    document.getElementById('slowDelete').click();
    await pump(() => infoText().includes('skipped'), 60000);

    expect(document.querySelectorAll('[data-navigation-stop]')).toHaveLength(0);
    expect(infoText()).toContain('1 deleted, 0 skipped');
    expect(unrelated.dataset.clicked).toBe('0');
  });

  it('unfollows through the new dialog buttons and keeps rows without one', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { list } = installNewFollowing({
      accounts: [{ handle: 'own', follows: false }, { handle: 'alpha' }, { handle: 'beta' }]
    });

    document.getElementById('unfollowEveryone').click();
    await pump(() => list.children.length === 1 && !document.getElementById('slowDelete').disabled, 10000);

    expect(list.children).toHaveLength(1);
    expect(list.querySelector('a').textContent).toBe('@own');
    expect(document.getElementById('slowDelete').disabled).toBe(false);
  });

  it('waits for a slow Following list before unfollowing', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { list, dialog } = installNewFollowing({ accounts: [{ handle: 'alpha' }], mountDelayMs: 3000 });

    document.getElementById('unfollowEveryone').click();
    await pump(
      () => list.dataset.mounted === '1' && list.children.length === 0 && !document.getElementById('slowDelete').disabled,
      20000
    );

    expect(dialog.dataset.opens).toBe('1');
  });

  it('reports when the Following page never opens', async () => {
    installNewProfile();
    setSessionCookie();
    mockFetch();
    const tx = await loadTweetXer();
    await startReady(tx);

    const { list } = installNewFollowing({ accounts: [{ handle: 'alpha' }] });
    window.history.replaceState({}, '', '/testuser'); // simulate navigation never happening

    document.getElementById('unfollowEveryone').click();
    await pump(() => infoText().includes('Could not open the Following list'), 20000);

    expect(list.querySelectorAll('button[aria-haspopup="dialog"]')).toHaveLength(1);
  });
});
