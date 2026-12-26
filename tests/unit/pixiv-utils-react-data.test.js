import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanupPixivUtils,
  flush,
  loadFixture,
  loadPixivUtils
} from '../helpers/pixiv-utils-harness.js';

// jsdom drives requestAnimationFrame from a 16ms interval that can be starved
// under full-suite parallel load. Use a zero-delay timer so observer callbacks
// settle ahead of the polling helper's timers.
const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
globalThis.requestAnimationFrame = callback => setTimeout(() => callback(Date.now()), 0);

afterAll(() => {
  if (originalRequestAnimationFrame) {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  } else {
    delete globalThis.requestAnimationFrame;
  }
});

const CARD_SELECTOR = '[data-ga4-label="thumbnail"]';
const OVERLAY_SELECTOR = '.pixiv_utils_blocked_image_container';
const ARTIST_SELECTOR = '.pixiv_utils_image_artist';
const REACT_FIBER_KEY = '__reactFiber$fixture';

const cards = () => Array.from(document.querySelectorAll(CARD_SELECTOR));

const cardWithArtwork = id => cards().find(card => card.querySelector(`a[href*="${id}"]`));

const plainCard = () => cardWithArtwork('16112933');

const waitForCondition = async (predicate, timeout = 3000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (predicate()) return;
    if (Date.now() >= deadline) throw new Error('Timed out waiting for observer update');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};

/**
 * Attach a synthetic React fiber chain to a card element. The first entry is
 * the card's own host fiber; each following entry is a component fiber
 * reachable through `child`, carrying the given `memoizedProps`.
 */
const mountReactCard = (card, propsChain) => {
  let root = null;
  let parent = null;

  for (const memoizedProps of propsChain) {
    const fiber = { memoizedProps, child: null, return: parent, type: { name: 'Fixture' } };
    if (parent) parent.child = fiber;
    else root = fiber;
    parent = fiber;
  }

  card[REACT_FIBER_KEY] = root;
  return card;
};

/** Render cards without a built-in artist link, so the artist pill is wanted. */
const renderWorkCards = artworkIds => {
  document.body.innerHTML = artworkIds.map((artworkId, index) => `
    <div data-ga4-label="thumbnail" id="react-card-${index}">
      <a href="/artworks/${artworkId}"><img src="https://i.pximg.net/c/360x360_70/img-master/x.jpg" alt=""></a>
      <div class="controls"><div data-ga4-label="bookmark_button"><button type="button">Bookmark</button></div></div>
    </div>`).join('');

  return cards();
};

/** Render novel cards whose only artwork link is the novel detail page. */
const renderNovelCards = novelIds => {
  document.body.innerHTML = novelIds.map((novelId, index) => `
    <div data-ga4-label="thumbnail" id="react-novel-${index}">
      <a href="/novel/show.php?id=${novelId}"><img src="https://i.pximg.net/c/360x360_70/img-master/x.jpg" alt=""></a>
      <div class="controls"><div data-ga4-label="bookmark_button"><button type="button">Bookmark</button></div></div>
    </div>`).join('');

  return cards();
};

const processCard = async (pixiv, card) => {
  await pixiv.observeImageCard(card);
  await flush(4);

  return card;
};

const isBlocked = card => card.hasAttribute('data-pixiv_utils_blocked');

const overlayOf = card => card.querySelector(OVERLAY_SELECTOR);

const EXPANDED_VIEW_BLOCKED_ATTRIBUTE = 'data-pixiv_utils_expanded_view_blocked';

/**
 * The expanded-view controls registration: `main div[style*="translateY"] section`
 * plus the mobile `.work-interactions` fallback.
 */
const expandedViewListener = pixiv => {
  const entry = pixiv.listeners.find(candidate =>
    String(candidate.selector).includes('work-interactions')
  );

  if (!entry) throw new Error('No expanded-view sentinel callback registered.');

  return entry;
};

/**
 * Render the desktop expanded view: an image container (first div of the
 * section holding the figure) with the controls section nested inside it,
 * mirroring the live DOM where the controls sit below the artwork.
 */
const renderExpandedView = artworkId => {
  document.body.innerHTML = `
    <main>
      <section>
        <div id="expanded-image">
          <figure><img src="https://i.pximg.net/artwork.jpg" alt=""></figure>
          <div style="translateY(0px)">
            <section id="expanded-controls"><nav><a href="/artworks/${artworkId}">artwork</a></nav></section>
          </div>
        </div>
      </section>
    </main>`;

  return {
    image: document.getElementById('expanded-image'),
    controls: document.getElementById('expanded-controls')
  };
};

describe('pixiv-utils React artwork data extraction', () => {
  beforeEach(() => {
    loadFixture();
  });

  afterEach(() => {
    cleanupPixivUtils();
  });

  it('blocks an artwork by artist ID read from a thumbnail fiber', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['22444847'] } });
    const card = plainCard();
    mountReactCard(card, [
      {},
      {
        thumbnail: {
          id: '151634636',
          type: 'illust',
          userId: '22444847',
          userName: '言言papa',
          title: '菲欧妮',
          tags: ['AI'],
          createDate: '2026-11-03T15:52:02+09:00',
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('reads rawThumbnail sources used by the home layout', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['109890748'] } });
    const card = plainCard();
    mountReactCard(card, [
      {},
      {
        workType: 'illust',
        rawThumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '109890748',
          userName: '机TT',
          title: '原神絵まとめ',
          tags: ['original'],
          createDate: '2026-01-06 23:36:35',
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('reads ranking legacy content fields and numeric illust_type', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['555'] } });
    const card = plainCard();
    mountReactCard(card, [
      {},
      {
        content: {
          illust_id: 987654,
          illust_type: 0,
          user_id: 555,
          user_name: 'lack',
          title: '👻🎃Happy Halloween🎃👻',
          tags: ['Halloween'],
          illust_upload_timestamp: 1760000000
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('reads mobile item sources instead of a bare workId child', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_USERS: ['22444847']
      }
    });
    const [card] = renderWorkCards(['16112933']);

    // Mobile discovery/ranking cards expose a bare workId/workType child first.
    // The full artwork object is the `item` prop on an ancestor fiber.
    const host = { memoizedProps: {}, child: null, return: null };
    host.child = {
      memoizedProps: { workId: '16112933', workType: 'illust', canInteract: true },
      child: null,
      return: host
    };
    const ancestor = {
      memoizedProps: {
        item: {
          id: '16112933',
          type: '0',
          work_type: 'illust',
          title: 'Mobile item source',
          tags: ['blocked-tag'],
          ai_type: 2,
          upload_timestamp: 1760000000,
          user_id: '22444847',
          author_details: { user_id: '22444847', user_name: 'Mobile Artist' }
        }
      },
      child: null,
      return: null
    };
    host.return = ancestor;
    card[REACT_FIBER_KEY] = host;

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(card.dataset.pixiv_utils_processed).toBe('16112933:i:c');
    expect(card.title).toContain('Mobile item source');
    expect(card.title).toContain('blocked-tag');
    expect(card.title).toContain('AI-generated');
    expect(card.title).toContain('2025');
  });

  it('shows id and type below a title-only tooltip', async () => {
    const pixiv = await loadPixivUtils({
      settings: {
        SETTINGS_LANGUAGE: 'en',
        PIXIV_BLOCKED_USERS: ['7777']
      }
    });
    const [card] = renderWorkCards(['16112933']);

    mountReactCard(card, [{
      item: {
        id: '16112933',
        type: '0',
        title: 'Title only',
        user_id: '7777',
        author_details: { user_id: '7777', user_name: 'Artist' }
      }
    }]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(card.dataset.pixiv_utils_processed).toBe('16112933:i:x');
    expect(card.title).toContain('Title only');
    expect(card.title).toContain('16112933 · illust');
  });

  it('treats modern illustType 2 as ugoira, not a novel', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    const card = renderWorkCards(['153532682'])[0];
    mountReactCard(card, [
      {},
      {
        rawThumbnail: {
          id: '153532682',
          illustType: 2,
          title: 'Ugoira artwork',
          userId: '40586474',
          userName: 'Z282g',
          tags: ['original'],
          createDate: '2026-12-22 01:07:03',
          aiType: 0
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(card.dataset.pixiv_utils_processed).toBe('153532682:i:c');
    const edit = card.querySelector('.pixiv_utils_edit_bookmark');
    expect(edit).not.toBeNull();
    expect(edit.href).toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153532682');
    expect(card.querySelector('[data-pixiv_utils_edit_bookmark_novel]')).toBeNull();
  });

  it('treats novel thumbnail metadata as novels and uses novel edit bookmarks', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    const card = renderNovelCards(['29738177'])[0];
    mountReactCard(card, [
      {},
      {
        thumbnail: {
          id: '29738177',
          title: 'Novel artwork',
          tags: [{ name: 'original' }],
          userId: '16679661',
          userName: 'saya',
          aiType: 1,
          readingTime: 2152,
          wordCount: 8620,
          textCount: 14352,
          createDate: '2026-11-27T00:58:19+09:00'
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(card.dataset.pixiv_utils_processed).toBe('29738177:n:c');
    const edit = card.querySelector('.pixiv_utils_edit_bookmark');
    expect(edit).not.toBeNull();
    expect(edit.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29738177');
    expect(card.querySelector('[data-pixiv_utils_edit_bookmark_novel]')).not.toBeNull();
  });

  it('keeps mobile React artwork with numeric type 2 and work_type illust as an illust', async () => {
    const pixiv = await loadPixivUtils({ settings: { SETTINGS_LANGUAGE: 'en' } });
    const card = renderWorkCards(['153324988'])[0];
    mountReactCard(card, [
      {},
      {
        item: {
          id: '153324988',
          type: '2',
          work_type: 'illust',
          title: 'Ugoira mobile card',
          user_id: '16679661',
          user_name: 'saya',
          tags: [{ name: 'original' }],
          ai_type: 1,
          upload_timestamp: 1797436620,
          ugoira_meta: { src: '', mime_type: 'image/webp', frames: [] }
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(card.dataset.pixiv_utils_processed).toBe('153324988:i:c');
    const edit = card.querySelector('.pixiv_utils_edit_bookmark');
    expect(edit).not.toBeNull();
    expect(edit.href).toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988');
    expect(card.querySelector('[data-pixiv_utils_edit_bookmark_novel]')).toBeNull();
  });

  it('maps numeric illust_type 2 to novels and removes them from home', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div data-ga4-label="page_root"></div>');
    const pixiv = await loadPixivUtils({
      settings: { REMOVE_NOVEL_RECOMMENDATIONS_FROM_HOME: true }
    });
    const card = renderNovelCards(['29527945'])[0];
    mountReactCard(card, [
      {},
      {
        content: {
          illust_id: 29527945,
          illust_type: '2',
          user_id: 60612096,
          user_name: 'doki -doki',
          title: '流萤&风堇的运动会游戏',
          tags: ['novel'],
          illust_upload_timestamp: 1760000000
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(card.style.display).toBe('none');
  });

  it('skips lookalike content without artwork identity and keeps walking', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['real-tag'] } });
    const card = plainCard();
    mountReactCard(card, [
      {},
      { content: { tags: ['decoy-tag'], title: 'not an artwork' } },
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '9999',
          userName: 'Real',
          tags: ['real-tag'],
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
  });

  it('finds sources several fiber levels deep', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['2222'] } });
    const [card] = renderWorkCards(['16112933']);
    mountReactCard(card, [
      {},
      {},
      {},
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '2222',
          userName: 'Deep',
          tags: [],
          createDate: '2026-11-03T15:52:02+09:00',
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
  });

  it('finds collection thumbnails below layout and context wrappers', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['collection-tag'] } });
    const [card] = renderWorkCards(['16112933']);

    mountReactCard(card, [
      {},
      {},
      { tile: { id: 'tile-id', workId: '16112933', workType: 'illust' } },
      {},
      {},
      {},
      {},
      {},
      {},
      {
        thumbnail: {
          id: '16112933',
          title: 'Collection artwork',
          tags: ['collection-tag'],
          userId: '3333',
          userName: 'Artist',
          illustType: 0
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(card.dataset.pixiv_utils_processed).toBe('16112933:i:x');
    expect(card.title).toContain('Collection artwork');
    expect(card.title).toContain('collection-tag');
  });

  it('reads sources carried by ancestor fibers (home collection cards)', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['98897592'] } });
    document.body.innerHTML = `
      <div data-ga4-label="thumbnail" id="react-collection">
        <a href="/collections/83254363572408565575"><img src="https://i.pximg.net/c/360x360_70/img-master/x.jpg" alt=""></a>
        <div class="controls"><div data-ga4-label="bookmark_button"><button type="button">Bookmark</button></div></div>
      </div>`;
    const card = document.querySelector('#react-collection');
    const leaf = { memoizedProps: {}, child: null, return: null };
    const host = { memoizedProps: {}, child: leaf, return: null };
    leaf.return = host;
    const p1 = { memoizedProps: {}, return: host };
    const p2 = { memoizedProps: {}, return: p1 };
    const p3 = {
      memoizedProps: {
        thumbnail: {
          id: '83254363572408565575',
          type: 'collection',
          userId: '98897592',
          userName: '霓庭快雨',
          title: '刻晴',
          tags: ['original'],
          createDate: '2026-01-06 23:36:35',
          aiType: 1
        }
      },
      return: p2
    };
    p1.return = p2;
    p2.return = p3;
    host.return = p1;
    card[REACT_FIBER_KEY] = host;

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('falls back to the artwork URL when no fiber source is within budget', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['2222'] } });
    const [card] = renderWorkCards(['16112933']);
    mountReactCard(card, [
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {},
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '2222',
          userName: 'Too Deep',
          tags: [],
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(false);
    expect(overlayOf(card)).toBeNull();
    expect(card.querySelector(ARTIST_SELECTOR)).toBeNull();
  });

  it('adds the artist pill from a React fiber on cards without a built-in artist link', async () => {
    const pixiv = await loadPixivUtils();
    const [card] = renderWorkCards(['16112933']);
    mountReactCard(card, [
      {},
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '22444847',
          userName: '言言papa',
          title: '菲欧妮',
          tags: [],
          createDate: '2026-11-03T15:52:02+09:00',
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    const pill = card.querySelector(ARTIST_SELECTOR);

    expect(pill).not.toBeNull();
    expect(pill.href).toBe('https://www.pixiv.net/users/22444847');
    expect(pill.textContent).toBe('言言papa');
    expect(card.dataset.pixiv_utils_artist_added).toBe('true');
  });

  it('skips the artist pill when ADD_IMAGE_ARTIST is disabled', async () => {
    const pixiv = await loadPixivUtils({ settings: { ADD_IMAGE_ARTIST: false } });
    const [card] = renderWorkCards(['16112933']);
    mountReactCard(card, [
      {},
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '22444847',
          userName: '言言papa',
          title: '菲欧妮',
          tags: [],
          createDate: '2026-11-03T15:52:02+09:00',
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(card.querySelector(ARTIST_SELECTOR)).toBeNull();
    expect(card.dataset.pixiv_utils_artist_added).toBeUndefined();
  });

  it('reads collection cards that thread the collection through array children', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['firefly'] } });
    document.body.innerHTML = `
      <div data-ga4-label="thumbnail" id="react-collection-card">
        <a href="/collections/82668641668325441719"><img src="https://i.pximg.net/c/360x360_70/img-master/x.jpg" alt=""></a>
        <div class="controls"><div data-ga4-label="bookmark_button"><button type="button">Bookmark</button></div></div>
      </div>`;
    const card = document.querySelector('#react-collection-card');
    mountReactCard(card, [
      {
        children: [
          {
            props: {
              collection: {
                id: '82668641668325441719',
                type: 'collection',
                userId: '42505656',
                userName: 'Restra25',
                title: 'Firefly',
                tags: ['firefly']
              }
            }
          },
          false,
          false
        ]
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('covers the novels top page recommended users with a structural selector', async () => {
    await loadPixivUtils();

    // Matching: the live-observed 4-div wrapper chain around the cover link.
    document.body.innerHTML = `
      <section>
        <div class="artist-block"><div class="per-work"><div><div><div><div>
          <a class="gtm-novel-toppage-recommend-user-work" data-gtm-user-id="71611452" href="/novel/show.php?id=28710210"><img src="cover.jpg" alt=""></a>
        </div></div></div></div></div>
      </section>`;
    const wrapper = document.querySelector('.per-work');
    const novelSelector = 'div:has(> div > div > div > div > a.gtm-novel-toppage-recommend-user-work[href*="/novel/"] :is(img, figure))';

    expect(wrapper.matches(novelSelector)).toBe(true);
    expect(document.querySelector(novelSelector)).toBe(wrapper);
  });

  it('blocks an expanded view whose artwork data is the component\'s own props', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['原神'] } });
    const { image, controls } = renderExpandedView('151616953');

    // The live expanded view passes the illust object straight through as the
    // component's props, one fiber below the image container.
    mountReactCard(image, [
      {},
      {
        illustId: '151616953',
        id: '151616953',
        type: 'illust',
        title: 'デンジャラスなアレ',
        userId: '743604',
        userName: '幸永',
        tags: ['幼児化', '原神'],
        aiType: 1,
        createDate: '2026-11-03T01:25:00+09:00'
      }
    ]);

    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);

    expect(image.hasAttribute(EXPANDED_VIEW_BLOCKED_ATTRIBUTE)).toBe(true);
    const figure = image.querySelector('figure');
    // Floating tooltips are off in the harness, so the tooltip is a title.
    expect(figure.title).toContain('原神');
    expect(figure.title).toContain('Blocked by:');
  });

  it('blocks a mobile React expanded view through an ancestor illustDetails prop', async () => {
    const pixiv = await loadPixivUtils({
      url: '/artworks/151616953',
      settings: { PIXIV_BLOCKED_TAGS: ['原神'] }
    });
    document.body.innerHTML = `
      <main>
        <div id="mobile-expanded-image" class="style_illust-details-view__fixture">
          <div class="style_swipe-detector__fixture">
            <figure><img src="https://i.pximg.net/artwork.jpg" alt=""></figure>
            <div id="mobile-expanded-controls" class="style_work-interactions__fixture">
              <div id="native-like"></div>
              <div id="native-bookmark" class="style_works-bookmark-button__fixture"></div>
              <div id="native-share"></div>
            </div>
          </div>
        </div>
      </main>`;

    const image = document.getElementById('mobile-expanded-image');
    const controls = document.getElementById('mobile-expanded-controls');
    const ancestor = {
      memoizedProps: {
        illustDetails: {
          id: '151616953',
          type: 'illust',
          title: 'Mobile expanded artwork',
          userId: '743604',
          userName: '幸永',
          tags: ['原神'],
          aiType: 1,
          upload_timestamp: 1762100700
        }
      },
      return: null
    };
    image[REACT_FIBER_KEY] = { memoizedProps: {}, child: null, return: ancestor };

    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);

    expect(image.hasAttribute(EXPANDED_VIEW_BLOCKED_ATTRIBUTE)).toBe(true);
    const titled = [image.querySelector('figure'), image.querySelector('[class*="style_swipe-detector__"]'), image]
      .map(element => element?.title || '')
      .find(title => title.includes('原神'));
    expect(titled).toBeTruthy();
    const edit = controls.querySelector('.pixiv_utils_edit_bookmark');
    const bookmark = document.getElementById('native-bookmark');
    expect(edit).not.toBeNull();
    expect(edit.parentElement.nextElementSibling).toBe(bookmark);
    expect(edit.parentElement.previousElementSibling).toBe(document.getElementById('native-like'));
  });

  it('updates mobile React artwork edit bookmarks after SPA navigation', async () => {
    const pixiv = await loadPixivUtils({
      url: '/artworks/151917874',
      settings: { SETTINGS_LANGUAGE: 'en' }
    });
    document.body.innerHTML = `
      <div id="mobile-artwork-view" class="style_illust-details-view__fixture">
        <div class="style_swipe-detector__fixture">
          <figure><img src="https://i.pximg.net/old.jpg" alt=""></figure>
          <div id="mobile-artwork-controls" class="style_work-interactions__fixture">
            <div id="native-like"></div>
            <div id="native-bookmark" class="style_works-bookmark-button__fixture"></div>
          </div>
          <div id="mobile-artwork-date" class="style_times__date">2024-01-02T15:04:05Z</div>
          <div class="style_reupload-info__fixture">
            <div class="style_tooltip__fixture">
              <div id="mobile-artwork-updated" class="tooltip-text">Image updated on 2024-04-05T08:15:00Z</div>
            </div>
          </div>
        </div>
      </div>`;

    const image = document.getElementById('mobile-artwork-view');
    const controls = document.getElementById('mobile-artwork-controls');
    const artwork = id => ({
      id,
      type: 'illust',
      title: `Artwork ${id}`,
      userId: '743604',
      userName: '幸永',
      tags: ['tag'],
      aiType: 1,
      upload_timestamp: 1762100700
    });
    image[REACT_FIBER_KEY] = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: { illustDetails: artwork('151917874') },
        return: null
      }
    };

    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);
    expect(controls.querySelector('.pixiv_utils_edit_bookmark').href)
      .toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=151917874');
    const date = document.getElementById('mobile-artwork-date');
    const dateDuplicate = date.nextElementSibling;
    expect(dateDuplicate.dataset.pixiv_utils_duplicate_date).toBe('true');
    expect(dateDuplicate.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-01-02T15:04:05Z')));
    const initialDateText = dateDuplicate.textContent;
    const updated = document.getElementById('mobile-artwork-updated');
    const updatedDuplicate = updated.nextElementSibling;
    expect(updatedDuplicate.dataset.pixiv_utils_date_prefix).toBe('Image updated on ');
    expect(updatedDuplicate.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-04-05T08:15:00Z')));
    const initialUpdatedText = updatedDuplicate.textContent;

    image[REACT_FIBER_KEY].return.memoizedProps.illustDetails = artwork('153324988');
    history.pushState({}, '', '/artworks/153324988');
    date.textContent = '2024-02-03T10:30:00Z';
    updated.textContent = 'Image updated on 2024-05-06T09:20:00Z';
    image.querySelector('img').setAttribute('src', 'https://i.pximg.net/new.jpg');
    await waitForCondition(() =>
      controls.querySelector('.pixiv_utils_edit_bookmark')?.href ===
        'https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988' &&
      dateDuplicate.dataset.pixiv_utils_date_timestamp ===
        String(Date.parse('2024-02-03T10:30:00Z')) &&
      updatedDuplicate.dataset.pixiv_utils_date_timestamp ===
        String(Date.parse('2024-05-06T09:20:00Z'))
    );
    await flush(6);

    const edits = controls.querySelectorAll('.pixiv_utils_edit_bookmark');
    expect(edits).toHaveLength(1);
    expect(edits[0].href)
      .toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988');
    expect(dateDuplicate.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-02-03T10:30:00Z')));
    expect(dateDuplicate.textContent).not.toBe(initialDateText);
    expect(updatedDuplicate.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-05-06T09:20:00Z')));
    expect(updatedDuplicate.textContent).not.toBe(initialUpdatedText);
  });

  it('updates Vue artwork edit bookmarks when the expanded view data changes', async () => {
    const pixiv = await loadPixivUtils({
      url: '/artworks/151917874',
      settings: { SETTINGS_LANGUAGE: 'en' }
    });
    document.body.innerHTML = `
      <div id="vue-artwork-view" class="illust-details-view">
        <div class="swipe-detector">
          <figure><img src="https://i.pximg.net/old.jpg" alt=""></figure>
          <div id="vue-artwork-controls" class="work-interactions">
            <div id="vue-native-like"></div>
          </div>
        </div>
      </div>`;

    const image = document.getElementById('vue-artwork-view');
    const controls = document.getElementById('vue-artwork-controls');
    const artwork = id => ({
      id,
      type: 'illust',
      title: `Artwork ${id}`,
      user_id: '743604',
      user_name: '幸永',
      tags: ['tag'],
      ai_type: 1,
      upload_timestamp: 1762100700
    });
    image.__vue__ = { _props: { item: artwork('151917874') } };

    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);
    expect(controls.querySelector('.pixiv_utils_edit_bookmark').href)
      .toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=151917874');

    image.__vue__._props.item = artwork('153324988');
    history.pushState({}, '', '/artworks/153324988');
    image.querySelector('img').setAttribute('src', 'https://i.pximg.net/new.jpg');
    await waitForCondition(() =>
      controls.querySelector('.pixiv_utils_edit_bookmark')?.href ===
        'https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988'
    );
    await flush(6);

    const edits = controls.querySelectorAll('.pixiv_utils_edit_bookmark');
    expect(edits).toHaveLength(1);
    expect(edits[0].href)
      .toBe('https://www.pixiv.net/bookmark_add.php?type=illust&illust_id=153324988');
  });

  it('adds a novel edit bookmark left of the native bookmark on novel expanded views', async () => {
    const pixiv = await loadPixivUtils({
      url: '/novel/show.php?id=29738177',
      settings: { SETTINGS_LANGUAGE: 'en' }
    });
    document.body.innerHTML = `
      <main>
        <section id="novel-expanded-section">
          <div id="novel-work-content" data-ga4-label="work_content"></div>
          <div>
            <div>
              <div>
                <div style="transform: translateY(0%)">
                  <div>
                    <section id="novel-expanded-controls" style="display: flex; flex-direction: row-reverse">
                      <div id="native-more"></div>
                      <div id="native-share"></div>
                      <div id="native-bookmark-wrap"><button type="button" class="gtm-main-bookmark"></button></div>
                      <div id="native-like"></div>
                    </section>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>`;

    const workContent = document.getElementById('novel-work-content');
    const controls = document.getElementById('novel-expanded-controls');
    workContent[REACT_FIBER_KEY] = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          workData: {
            id: '29738177',
            type: 'novel',
            title: 'Novel expanded view',
            userId: '16679661',
            userName: 'saya',
            aiType: 1,
            createDate: '2026-11-26T15:58:19+00:00',
            readingTime: 2152,
            wordCount: 8620,
            textCount: 14352
          },
          tags: [{ name: 'novel-tag' }]
        },
        return: null
      }
    };

    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);

    const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    const editLink = edit.querySelector('.pixiv_utils_edit_bookmark');
    expect(editLink.href).toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29738177');
    expect(edit.hasAttribute('data-pixiv_utils_edit_bookmark_novel')).toBe(true);
    expect(edit.previousElementSibling).toBe(document.getElementById('native-bookmark-wrap'));
    expect(edit.nextElementSibling).toBe(document.getElementById('native-like'));
    expect(workContent.title).toContain('Novel expanded view');
    expect(workContent.title).toContain('novel-tag');
  });

  it('adds mobile novel expanded-view bookmarks to both controls and updates them after SPA navigation', async () => {
    const pixiv = await loadPixivUtils({
      url: '/novel/show.php?id=29416405',
      settings: { SETTINGS_LANGUAGE: 'en' }
    });
    document.body.innerHTML = `
      <div id="__next">
        <div id="mobile-novel-view" class="style_novel-details-view__fixture">
          <div class="style_swipe-detector__cover"></div>
          <div id="mobile-novel-controls-top" class="style_work-interactions__top">
            <div id="top-like" class="style_work-interactions-panel-item__like"></div>
            <div id="top-native" class="style_works-bookmark-button__top"></div>
            <div class="style_work-interactions-panel-item__share"></div>
          </div>
          <div id="mobile-novel-date-top" class="style_times__top">2024-01-02T15:04:05Z</div>
          <div class="style_swipe-detector__novel-body">
            <div id="mobile-novel-controls-bottom" class="style_work-interactions__bottom">
              <div id="bottom-like" class="style_work-interactions-panel-item__like"></div>
              <div id="bottom-native" class="style_works-bookmark-button__bottom"></div>
              <div class="style_work-interactions-panel-item__share"></div>
            </div>
            <div id="mobile-novel-date-bottom" class="style_times__bottom">2024-02-03T10:30:00Z</div>
          </div>
        </div>
      </div>`;

    const root = document.getElementById('mobile-novel-view');
    const novelDetails = id => ({
      id: String(id),
      work_type: 'novel',
      title: `Novel ${id}`,
      user_id: '16679661',
      user_name: 'saya',
      ai_type: 1,
      reading_time: 1881,
      word_count: 7254,
      character_count: 12545,
      upload_timestamp: 1792332780,
      tags: [{ name: 'novel-tag' }]
    });
    root[REACT_FIBER_KEY] = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: { novelDetails: novelDetails(29416405) },
        return: null
      }
    };

    const topControls = document.getElementById('mobile-novel-controls-top');
    const bottomControls = document.getElementById('mobile-novel-controls-bottom');
    const listener = expandedViewListener(pixiv);
    await pixiv.fireListener(listener, topControls);
    await pixiv.fireListener(listener, bottomControls);
    await flush(6);

    const checkControls = (controls, nativeId, id) => {
      const edits = controls.querySelectorAll('.pixiv_utils_edit_bookmark_container');
      expect(edits).toHaveLength(1);
      const edit = edits[0];
      expect(edit.querySelector('.pixiv_utils_edit_bookmark').href)
        .toBe(`https://www.pixiv.net/novel/bookmark_add.php?id=${id}`);
      expect(edit.hasAttribute('data-pixiv_utils_edit_bookmark_novel')).toBe(true);
      expect(edit.nextElementSibling).toBe(document.getElementById(nativeId));
    };
    checkControls(topControls, 'top-native', 29416405);
    checkControls(bottomControls, 'bottom-native', 29416405);
    const dateTop = document.getElementById('mobile-novel-date-top');
    const dateBottom = document.getElementById('mobile-novel-date-bottom');
    expect(dateTop.nextElementSibling.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-01-02T15:04:05Z')));
    expect(dateBottom.nextElementSibling.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-02-03T10:30:00Z')));

    // Simulate SPA navigation to another novel page while the React root and
    // first interactions node are reused.
    root[REACT_FIBER_KEY].return.memoizedProps.novelDetails = novelDetails(29738177);
    history.pushState({}, '', '/novel/show.php?id=29738177');
    dateTop.textContent = '2024-03-04T12:00:00Z';
    dateBottom.textContent = '2024-04-05T08:15:00Z';
    const updated = document.createElement('div');
    updated.textContent = 'Novel 29738177';
    root.append(updated);
    await waitForCondition(() =>
      topControls.querySelector('.pixiv_utils_edit_bookmark')?.href ===
        'https://www.pixiv.net/novel/bookmark_add.php?id=29738177' &&
      bottomControls.querySelector('.pixiv_utils_edit_bookmark')?.href ===
        'https://www.pixiv.net/novel/bookmark_add.php?id=29738177' &&
      dateTop.nextElementSibling?.dataset.pixiv_utils_date_timestamp ===
        String(Date.parse('2024-03-04T12:00:00Z')) &&
      dateBottom.nextElementSibling?.dataset.pixiv_utils_date_timestamp ===
        String(Date.parse('2024-04-05T08:15:00Z'))
    );
    await flush(6);

    checkControls(topControls, 'top-native', 29738177);
    checkControls(bottomControls, 'bottom-native', 29738177);
    expect(dateTop.nextElementSibling.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-03-04T12:00:00Z')));
    expect(dateBottom.nextElementSibling.dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-04-05T08:15:00Z')));
  });

  it('adds a mobile novel expanded-view bookmark when only one native bookmark exists', async () => {
    const pixiv = await loadPixivUtils({
      url: '/novel/show.php?id=29416405',
      settings: { SETTINGS_LANGUAGE: 'en' }
    });
    document.body.innerHTML = `
      <div id="__next">
        <div id="mobile-novel-view" class="style_novel-details-view__fixture">
          <div class="style_swipe-detector__cover"></div>
          <div id="mobile-novel-controls" class="style_work-interactions__single">
            <div class="style_work-interactions-panel-item__like"></div>
            <div id="single-native" class="style_works-bookmark-button__single"></div>
            <div class="style_work-interactions-panel-item__share"></div>
          </div>
          <div id="single-date" class="style_times__single">2024-03-04T12:00:00Z</div>
        </div>
      </div>`;

    const root = document.getElementById('mobile-novel-view');
    root[REACT_FIBER_KEY] = {
      memoizedProps: {},
      child: null,
      return: {
        memoizedProps: {
          novelDetails: {
            id: '29416405',
            work_type: 'novel',
            title: 'Single bookmark novel',
            user_id: '16679661',
            user_name: 'saya',
            ai_type: 1,
            reading_time: 1881,
            word_count: 7254,
            character_count: 12545,
            upload_timestamp: 1792332780,
            tags: [{ name: 'novel-tag' }]
          }
        },
        return: null
      }
    };
    const controls = document.getElementById('mobile-novel-controls');
    await pixiv.fireListener(expandedViewListener(pixiv), controls);
    await flush(6);

    const edit = controls.querySelector('.pixiv_utils_edit_bookmark_container');
    expect(edit).not.toBeNull();
    expect(edit.nextElementSibling).toBe(document.getElementById('single-native'));
    expect(edit.querySelector('.pixiv_utils_edit_bookmark').href)
      .toBe('https://www.pixiv.net/novel/bookmark_add.php?id=29416405');
    expect(document.getElementById('single-date').nextElementSibling
      .dataset.pixiv_utils_date_timestamp)
      .toBe(String(Date.parse('2024-03-04T12:00:00Z')));
  });

  it('reads novel cards that carry the workId and workType pair', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['60612096'] } });
    const [card] = renderNovelCards(['29527945']);

    mountReactCard(card, [
      {
        children: [
          {
            props: {
              children: {
                props: {
                  workId: '29527945',
                  workType: 'novel',
                  title: '流萤&风堇的运动会游戏',
                  userId: '60612096',
                  userName: 'doki -doki'
                }
              }
            }
          }
        ]
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('reads artwork data threaded one level deeper in the children tree', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_USERS: ['743604'] } });
    const [card] = renderWorkCards(['16112933']);

    // Profile's spotlight row hands the thumbnail to a child of the children.
    mountReactCard(card, [
      {
        children: {
          props: {
            children: [
              {
                props: {
                  thumbnail: {
                    id: '151616953',
                    type: 'illust',
                    userId: '743604',
                    userName: '幸永',
                    title: 'デンジャラスなアレ',
                    tags: ['幼児化'],
                    aiType: 1
                  }
                }
              }
            ]
          }
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('reads legacy content thumbnails that carry no identity of their own', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['firefly'] } });
    const [card] = renderWorkCards(['16112933']);

    mountReactCard(card, [
      {},
      {
        content: {
          thumbnails: [
            {
              id: '16112933',
              type: 'illust',
              userId: '42505656',
              userName: 'Restra25',
              title: 'Firefly',
              tags: ['firefly'],
              aiType: 1
            }
          ]
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    expect(overlayOf(card)).toBeNull();
  });

  it('ignores component props that only look like artwork data', async () => {
    const pixiv = await loadPixivUtils({ settings: { PIXIV_BLOCKED_TAGS: ['real-tag'] } });
    const [card] = renderWorkCards(['16112933']);

    mountReactCard(card, [
      {},
      // Tags and an id, but not a work type: not artwork data.
      { id: 'not-a-work', tags: ['real-tag'], type: 'search' },
      {
        thumbnail: {
          id: '16112933',
          type: 'illust',
          userId: '9999',
          userName: 'Real',
          tags: ['real-tag'],
          aiType: 1
        }
      }
    ]);

    await processCard(pixiv, card);

    expect(isBlocked(card)).toBe(true);
    // The lookalike props must not win over the real source.
    expect(card.dataset.pixiv_utils_blocked).toBe('true');
    expect(overlayOf(card)).toBeNull();
  });
});
