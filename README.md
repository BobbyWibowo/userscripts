# Bobby's Userscripts

- [GreasyFork](https://greasyfork.org/en/users/3624-bobbywibowo#user-script-list-section)
- [OpenUserJS](https://openuserjs.org/users/BobbyWibowo/scripts)
- [ScriptCat](https://scriptcat.org/en/users/217419)

## Contents

- [Bilibili Blocked Users Exporter](#bilibili-blocked-users-exporter)
- [Share Tweet Copy](#share-tweet-copy)
- [TweetXer](#tweetxer)

## Bilibili Blocked Users Exporter

[`src/bilibili-blocked-users-exporter.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/bilibili-blocked-users-exporter.user.js) exports your own Bilibili blocked-user list to a structured JSON file. It always includes each blocked user's MID, username, follower count and profile URL. Optionally, it can also fetch each blocked user's most recent videos and include their titles, links, publication dates, views, likes, favorites, views-to-likes ratio and tags, plus a per-user summary.

The export is read-only: it does not block, unblock or modify anything. Requests use your existing logged-in Bilibili session, go only to Bilibili's own API, and the JSON file is generated locally in your browser. You must be logged in to Bilibili for the export to work.

**What you get**

- **Blocked-user records**: MID, username, follower count and a direct profile URL for every blocked user found.
- **Optional recent videos**: choose 0–50 videos per user. Each video includes its title, canonical URL, publication time, views, likes, favorites, views-to-likes ratio and tags. BGM pseudo-tags are excluded.
- **Per-user summary**: number of videos fetched, sorted unique tags, total views/likes/favorites, and the average views, likes, favorites and views-to-likes ratio per video.
- **Console report**: a table of users and follower/video counts, plus clickable profile links where the browser console supports them.
- **JSON download**: a single UTF-8 file named like `bilibili-blocked-users-YYYYMMDD-HHMMSS.json`.
- **Partial exports**: stopping manually from the userscript menu downloads what has been collected so far and marks it with `"partial": true`. Reloading or navigating away cancels without creating a file.
- **Background-tab aware**: holds a Web Lock while running to reduce Chromium's hidden-tab timer throttling. Hidden tabs may still run slower, but the timestamp-based pacing keeps requests properly spaced.
- **Rate-limit aware**: requests are serialized with a short minimum interval plus jitter, retry with exponential backoff, honor `Retry-After`, and refresh Bilibili's WBI signing keys when needed.
- **Failure tolerant**: if an individual user or video cannot be read, the export continues and the console reports how many entries were unavailable.

**How to use**

1. Install the script in Tampermonkey, Violentmonkey, or another manager that supports `GM_registerMenuCommand`, `GM_getValue`/`GM_setValue` and `GM_xmlhttpRequest`.
2. Open any `bilibili.com` page and make sure you are logged in.
3. Optional: choose **Set recent videos per user (0 = off)** from the userscript menu. The default is 0, which exports follower data only. The value is remembered.
4. Choose **Start blocked-list export (JSON + console)**.
5. Keep the page open until the download starts. Video mode adds one video-list request plus one detail request per video for each user, so large blocklists can take a while. Keeping the browser console open with Info messages enabled makes progress easy to follow.
6. To stop early, choose **Stop blocked-list export** for a partial JSON report. Reloading or navigating away cancels without generating a file.

**JSON shape**

```json
{
  "generatedAt": "2026-12-02T12:00:00.000Z",
  "partial": false,
  "videoCountPerUser": 1,
  "users": [
    {
      "mid": "123456",
      "username": "Example User",
      "followerCount": 45678,
      "profileUrl": "https://space.bilibili.com/123456",
      "recentVideos": [
        {
          "bvid": "BV1xx411c7mD",
          "title": "Example video",
          "url": "https://www.bilibili.com/video/BV1xx411c7mD",
          "publishedAt": "2026-11-30T12:00:00.000Z",
          "stats": {
            "views": 100000,
            "likes": 5000,
            "favorites": 1200,
            "viewsToLikesRatio": 5
          },
          "tags": ["tag1", "tag2"]
        }
      ],
      "summary": {
        "videoCount": 1,
        "uniqueTags": ["tag1", "tag2"],
        "totals": { "views": 100000, "likes": 5000, "favorites": 1200 },
        "averages": {
          "views": 100000,
          "likes": 5000,
          "favorites": 1200,
          "viewsToLikesRatio": 5
        }
      }
    }
  ]
}
```

`viewsToLikesRatio` is a percentage number, not a 0–1 fraction: for example, `5` means 5%, and `2.753` means 2.753%. In each user's summary it is the average of that user's per-video ratios. When the video count is 0, `recentVideos` and `summary` are omitted from each user.

**Notes**

- Video mode makes many requests. With the default pacing, a blocklist of 100 users and 5 videos each takes roughly 15 minutes. The script prints an estimate before it starts.
- A userscript manager is required for the menu commands. The script does not run automatically when a page loads.
- The script uses Bilibili's current web API, including WBI request signing. If Bilibili changes that API, the script may need an update.

## Share Tweet Copy

Copy tweets from X/Twitter in a clean, quote-ready format. One click copies the author, tweet text, a typed media and link summary, and the canonical status link. Replies and quote tweets can include their immediate context as well.

This fork targets X's current web layout and also works on quoted posts, status-page replies, and photo-overlay posts. It is a fork of [Share Tweet Copy by GinWU](https://github.com/GinWU05/tampermonkey-user.js), updated and extended for the current X UI.

### What gets copied

A normal tweet:

```text
Display Name (@handle)

Tweet text

📷 2 images
🎬 1 video

https://x.com/handle/status/123
```

A reply:

```text
Parent Name (@parent)

Parent tweet text

↩️ Display Name (@handle)

Focused reply text

📷 1 image

https://x.com/handle/status/123
```

A quote tweet:

```text
Display Name (@handle)

Quoting tweet text

https://x.com/handle/status/123

🔁 Quoting Quoted Name (@quoted):
Quoted tweet text
```

The empty sections are omitted automatically.

### Current X UI support

- Copy buttons appear on timeline posts, focused status pages including reply rows, quoted posts, and photo-overlay posts.
- Timeline, detail, quote-card, reply, and photo-overlay layouts are handled with current-UI structural selectors.
- Dynamic tweets are tracked with Sentinel.js instead of a broad MutationObserver.
- Copy buttons remain available on all tweets, including tweets inside a focused thread.
- Server-rendered logged-out status pages are supported by scanning tweets already present when the script starts.

### Media and link summary

Media is reported by type, one type per line, in this order:

- `📷 N image` / `📷 N images`
- `🎬 N video` / `🎬 N videos`
- `🎞️ N GIF` / `🎞️ N GIFs`
- `🔗 N link` / `🔗 N links`

Details:

- Images, videos, and GIFs are counted from the tweet's own media only. Media inside quoted tweets is not added to the quoting tweet.
- GIFs are detected structurally from their video poster path, not from translated aria-labels or UI text.
- `🔗` counts link-preview cards, including Twitch, YouTube, YouTube Shorts, and external article cards. Inline URLs inside the tweet text are not counted as link cards.
- Link-card thumbnails are not counted as images.
- Quoted and reply context blocks have their own copy buttons, so their media can be copied from the context post directly.
- Photo-overlay galleries are handled even though X lazily renders only nearby slides. The script uses the carousel's structural item list for the total and the background source article for the actual media types.
- The media section is omitted when there are no images, videos, GIFs, or link cards.

### Reply and quote context

- Replies include the immediate parent tweet above the focused reply, followed by an `↩️` marker on the focused author line.
- Quote tweets append a `🔁 Quoting Name (@handle)` block below the focused tweet's own link.
- Only the focused tweet's permalink is copied. Parent and quoted blocks intentionally omit their own links and media.
- Only the immediate parent is included. Older ancestors in a deeper reply chain are not copied.
- If the parent is a quote tweet, only the parent's main text is copied; the parent's quoted content is not traversed.
- For timeline replies where the parent article is not mounted, the copy contains only the focused tweet.
- Context extraction is structural and does not depend on localized “Replying to” text.

### Author and link accuracy

- The author name and @handle are resolved from the status-link author and profile href, not from DOM position.
- Avatar links, tweet-body mentions, and quoted-tweet authors are ignored.
- Emoji-only display names and display names beginning with `@` are preserved.
- Status links are reduced to the canonical focused-tweet URL. Query strings such as `?s=20`, `/photo/N`, and `/history` suffixes are removed.
- Links inside quote cards cannot replace the focused tweet's own link.

### Text length and formatting

- Tweet text is measured with X's twitter-text v3 rules: a URL counts as 23 characters, emoji graphemes count as 2, keycap emoji sequences are handled, and trailing punctuation after a URL is weighted separately.
- The default budget is 440 weight units and 15 non-empty lines.
- Cuts prefer line breaks, sentence endings, and word boundaries. Sentence detection uses `Intl.Segmenter` when available and includes non-Latin terminal punctuation. A code-point fallback keeps the script working when `Intl.Segmenter` is unavailable.
- The ellipsis is added only when text was actually cut or folded by X.
- Line breaks in tweet text and link titles are preserved, and shortened link labels fall back to their visible text.
- CJK text written immediately after a URL is counted correctly.

### Copy feedback and appearance

- The copy button shows a tooltip above it, or below it near the top of the viewport.
- The tooltip stays inside the viewport and wraps on narrow screens.
- Success and failure states are shown on the button.
- Dark mode follows X's `data-theme` setting.
- Quoted-post buttons are placed on the right side of the quoted card's author row.

### Configuration

The script has no settings panel. Settings are userscript-manager values read with `GM_getValue`:

| Setting | Default | Description |
| --- | --- | --- |
| `ENV_MAX_TWEET_WEIGHT` | `440` | Maximum weighted tweet length. Negative disables the limit. Invalid values use the default. |
| `ENV_MAX_TWEET_LINES` | `15` | Maximum non-empty lines. Negative disables the limit. Invalid values use the default. |
| `ENV_USER_TEMPLATE` | built-in template | Custom output template using the placeholders below. |

Available placeholders:

- `{{username}}`
- `{{userId}}`
- `{{tweetText}}`
- `{{reply}}`
- `{{replyTo}}`
- `{{quote}}`
- `{{mediaCount}}`
- `{{link}}`

`{{mediaCount}}` expands to the typed multi-line media summary. `{{reply}}` and `{{quote}}` expand to their context blocks, and `{{replyTo}}` expands to the `↩️` marker when a parent is present.

### Installation and usage

1. Install a userscript manager such as Tampermonkey or Violentmonkey.
2. Install `share-tweet-copy.user.js`.
3. Open X/Twitter and click the copy button shown on a tweet.
4. Paste the copied text wherever needed.

No API key or account configuration is required beyond being able to use X normally.

### Upstream attribution

This script is based on [Share Tweet Copy by GinWU](https://github.com/GinWU05/tampermonkey-user.js), from upstream commit [`243af847d5dfc5dc03a9af48861b493043d0c9f2`](https://github.com/GinWU05/tampermonkey-user.js/commit/243af847d5dfc5dc03a9af48861b493043d0c9f2).

Recent upstream work was used as behavior reference and manually adapted for X's current UI, not copied as-is:

- Quote and reply context blocks, immediate-parent behavior, and focused-link-only output follow upstream's 0.5.x direction. The parent lookup, quoted-article extraction, and new-UI link scoping are implemented here separately.
- Typed media reporting (`images`, `videos`, `GIFs`, `links`) was inspired by upstream's 0.5.1 media-by-type change. The new-UI detection, link-card handling, overlay carousel counts, and per-line pluralization are this fork's implementation.
- Upstream's older X-UI selectors and logged-out button workaround are not used.

Fork-specific work includes the current-UI migration, Sentinel.js integration, quote-post buttons, photo-overlay handling, link-card detection, language-agnostic identity and punctuation handling, typed media summaries, reply/quote context adaptation, configurable limits, canonical links, and the tooltip rework.

Maintained in [BobbyWibowo/userscripts](https://github.com/BobbyWibowo/userscripts). Licensed under the MIT license; original script by GinWU.

### Known limitations

- X changes its DOM frequently. Selector updates may be required when X changes layouts.
- The script targets the current X web UI, not the legacy layout.
- `🔗` counts link-preview cards only; bare URLs typed in tweet text are not counted as links.
- Reply context stops at the immediate parent.
- Quoted media and quoted links are not included in the quote context block.
- Tooltips, media labels, and console messages are currently English.
- No settings UI is provided; configuration uses userscript-manager storage values.

## TweetXer

[`src/TweetXer.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/TweetXer.user.js) deletes all your own Tweets, Favs, and DMs on X/Twitter (data-export driven, with a slower no-file mode), unfollows everyone, or exports your bookmarks. This repo's version is a refactor of the [upstream TweetXer](https://greasyfork.org/en/scripts/476062-tweetxer) and is only available here; it is not published on Greasyfork or similar sites. What changed for users:

- **Explicit start/stop**: the script stays idle with a small dismissible notice instead of injecting its banner on every page load and navigating you to your profile. You start and stop it from your userscript manager's menu (a manager with menu-command support is required, e.g. Tampermonkey or Violentmonkey), and it confirms you're on your own profile with a valid session before doing anything.
- **Background-tab safe**: waits and request pacing run in a Web Worker, so browser timer throttling no longer stalls or breaks a run.
- **Nothing fails silently**: requests are paced, carry a fresh transaction id, retry with backoff, and rate limits are waited out with a visible countdown; items that ultimately fail are reported at the end instead of being dropped. (Upstream also mis-detected rate limits during bookmark export and could get stuck fetching forever.)
- **Accurate slow delete**: only your own Tweets are counted, removals are verified before counting, other people's Tweets (Replies tab) are skipped and tallied, and the run no longer ends early when the timeline is momentarily empty.
- **No hangs or crashes**: overlays that never appear time out, and problems are shown inline in the banner and notice box instead of only in the console.
- **Working bookmark export**: correct cursor pagination, auth-error handling, empty-result reporting, and a real download link.
- **Correct counts and skipping**: compact counts like "12.3K" parse correctly, automatic skipping includes a safety tolerance, and the skip count and direction (oldest or newest first) can be set manually.
- **Live progress UI**: a progress bar pinned to the top of the screen with live status text, and the controls lock while a run is active to prevent double starts.
