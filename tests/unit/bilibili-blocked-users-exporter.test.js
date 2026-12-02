import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupBilibiliExporter,
  loadBilibiliExporter
} from '../helpers/bilibili-blocked-users-exporter-harness.js';

const isoFromSeconds = seconds => new Date(seconds * 1000).toISOString();

describe('Bilibili Blocked Users Exporter', () => {
  afterEach(() => cleanupBilibiliExporter());

  it('exports followers only when video mode is disabled', async () => {
    const api = await loadBilibiliExporter();
    expect(api.commandLabels()).toEqual([
      'Start blocked-list export (JSON + console)',
      'Set recent videos per user (0 = off)',
      'Stop blocked-list export'
    ]);

    api.start();
    const payload = await api.runUntilDownload();

    expect(payload.partial).toBe(false);
    expect(payload.videoCountPerUser).toBe(0);
    expect(payload.users).toHaveLength(2);
    expect(payload.users[0]).toMatchObject({
      mid: '1001',
      username: 'Alpha',
      followerCount: 5000,
      profileUrl: 'https://space.bilibili.com/1001'
    });
    expect(payload.users[1]).toMatchObject({
      mid: '1002',
      username: 'Beta',
      followerCount: 2500,
      profileUrl: 'https://space.bilibili.com/1002'
    });
    expect(payload.users[0]).not.toHaveProperty('recentVideos');
    expect(payload.users[0]).not.toHaveProperty('summary');

    const urls = api.requestUrls();
    expect(urls.some(url => url.includes('/x/space/wbi/arc/search'))).toBe(false);
    expect(urls.some(url => url.includes('/wbi/view/detail'))).toBe(false);
    expect(api.logs().error).toEqual([]);
  });

  it('fetches recent videos and builds stats, tags, ratios, and summaries', async () => {
    const api = await loadBilibiliExporter();
    api.configure('2');
    expect(api.storedValue('recentVideosPerUser')).toBe(2);

    api.start();
    const payload = await api.runUntilDownload();

    expect(payload.partial).toBe(false);
    expect(payload.videoCountPerUser).toBe(2);

    const alpha = payload.users[0];
    expect(alpha.recentVideos).toHaveLength(2);
    expect(alpha.recentVideos.map(video => video.bvid)).toEqual(['BV1AAA', 'BV1BBB']);
    expect(alpha.recentVideos[0]).toMatchObject({
      title: 'Alpha newest',
      url: 'https://www.bilibili.com/video/BV1AAA',
      publishedAt: isoFromSeconds(1700000300),
      stats: { views: 1000, likes: 50, favorites: 10, viewsToLikesRatio: 5 },
      tags: ['common', 'alpha']
    });
    expect(alpha.recentVideos[1]).toMatchObject({
      stats: { views: 800, likes: 24, favorites: 8, viewsToLikesRatio: 3 },
      tags: ['common', 'older']
    });
    expect(alpha.summary).toEqual({
      videoCount: 2,
      uniqueTags: ['alpha', 'common', 'older'],
      totals: { views: 1800, likes: 74, favorites: 18 },
      averages: {
        views: 900,
        likes: 37,
        favorites: 9,
        viewsToLikesRatio: 4
      }
    });

    const beta = payload.users[1];
    expect(beta.recentVideos).toHaveLength(1);
    expect(beta.recentVideos[0]).toMatchObject({
      bvid: 'BV2CCC',
      stats: { views: 400, likes: 10, favorites: 4, viewsToLikesRatio: 2.5 },
      tags: ['beta']
    });
    expect(beta.summary).toEqual({
      videoCount: 1,
      uniqueTags: ['beta'],
      totals: { views: 400, likes: 10, favorites: 4 },
      averages: {
        views: 400,
        likes: 10,
        favorites: 4,
        viewsToLikesRatio: 2.5
      }
    });

    const urls = api.requestUrls();
    const spaceUrls = urls.filter(url => url.includes('/x/space/wbi/arc/search'));
    expect(spaceUrls).toHaveLength(2);
    for (const url of spaceUrls) {
      const params = new URL(url).searchParams;
      expect(params.get('order')).toBe('pubdate');
      expect(params.get('wts')).toBeTruthy();
      expect(params.get('w_rid')).toMatch(/^[a-f0-9]{32}$/);
    }

    const detailUrls = urls.filter(url => url.includes('/wbi/view/detail'));
    expect(detailUrls).toHaveLength(3);
    expect(detailUrls.every(url => /w_rid=[a-f0-9]{32}/.test(url))).toBe(true);
    expect(urls.filter(url => url.includes('/x/web-interface/nav'))).toHaveLength(1);
    expect(api.logs().error).toEqual([]);
  });

  it('exports partial data when stopped manually', async () => {
    const api = await loadBilibiliExporter({
      hold: url => url.includes('bvid=BV1BBB')
    });
    api.configure('2');
    api.start();

    await api.advanceUntil(() => api.heldRequests().length > 0);
    expect(api.heldRequests()[0].aborted).toBe(false);

    api.stop();
    const payload = await api.runUntilDownload();

    expect(payload.partial).toBe(true);
    expect(payload.users).toHaveLength(2);

    const alpha = payload.users[0];
    expect(alpha.followerCount).toBe(5000);
    expect(alpha.recentVideos).toHaveLength(1);
    expect(alpha.recentVideos[0].bvid).toBe('BV1AAA');
    expect(alpha.summary.videoCount).toBe(1);
    expect(alpha.summary.averages.viewsToLikesRatio).toBe(5);

    const beta = payload.users[1];
    expect(beta.followerCount).toBeNull();
    expect(beta.recentVideos).toEqual([]);
    expect(beta.summary).toEqual({
      videoCount: 0,
      uniqueTags: [],
      totals: { views: 0, likes: 0, favorites: 0 },
      averages: {
        views: 0,
        likes: 0,
        favorites: 0,
        viewsToLikesRatio: 0
      }
    });

    expect(api.heldRequests()[0].aborted).toBe(true);
    expect(api.downloadName()).toMatch(/^bilibili-blocked-users-.*\.json$/);
    expect(api.logs().warn.some(line => line.includes('partial JSON report'))).toBe(true);
    expect(api.logs().info.some(line => line.includes('Manual cancellation'))).toBe(true);
  });
});
