# Bobby's Userscripts

- [GreasyFork](https://greasyfork.org/en/users/3624-bobbywibowo#user-script-list-section)
- [OpenUserJS](https://openuserjs.org/users/BobbyWibowo/scripts)
- [ScriptCat](https://scriptcat.org/en/users/217419)

## Contents

- [Bilibili Blocked Users Exporter](#bilibili-blocked-users-exporter)
- [Share Tweet Copy](#share-tweet-copy)
- [TweetXer](#tweetxer)

## Bilibili Blocked Users Exporter

Source: [`src/bilibili-blocked-users-exporter.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/bilibili-blocked-users-exporter.user.js)

This script exports your own Bilibili blocked-user list to a structured JSON file. It always includes each blocked user's MID, username, follower count and profile URL. Optionally, it can also fetch each blocked user's most recent videos and include their titles, links, publication dates, views, likes, favorites, views-to-likes ratio and tags, plus a per-user summary.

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

Source: [`src/share-tweet-copy.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/share-tweet-copy.user.js)

Copy tweets from X/Twitter in a clean, quote-ready format: author, tweet text, typed media and link summary, and the canonical status link. Replies and quote tweets can include their immediate context.

This fork supports both X's current web layout and the legacy React Native Web layout still served to some accounts. It works on timelines, status pages, replies, quoted posts, and photo overlays. It is based on [Share Tweet Copy by GinWU](https://greasyfork.org/en/scripts/482936-share-tweet-copy).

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

### X layout support

- Buttons appear on all tweets in timelines, status pages and replies, quoted posts, and photo overlays in both the current and legacy layouts.
- Dynamic tweets are tracked with Sentinel.js; an initial scan also covers server-rendered logged-out pages and tweets already present at startup.
- Legacy-layout buttons are inserted when the caret action group renders, and quoted cards get their own buttons.
- Legacy reply overlays use the immediately preceding dialog article as the parent and read the focal post's media from its background article.

### Media and link summary

Media is reported by type, one type per line, in this order:

- `📷 N image` / `📷 N images`
- `🎬 N video` / `🎬 N videos`
- `🎞️ N GIF` / `🎞️ N GIFs`
- `🔗 N link` / `🔗 N links`

Details:

- Images, videos, and GIFs come from the tweet's own media only; quoted-tweet media is not added to the quoting tweet.
- GIFs are detected from their video poster path, not translated UI text.
- `🔗` counts link-preview cards such as Twitch, YouTube, YouTube Shorts, and external articles. Inline URLs and card thumbnails are not counted.
- Photo overlays work despite X lazily rendering only nearby slides; totals come from the carousel structure and media types from the background source article. This also applies to legacy reply overlays.
- The media section is omitted when no supported media or link cards are present.

### Reply and quote context

- Replies include the immediate parent above the focused reply, with an `↩️` marker on the focused author line.
- Quote tweets append a `🔁 Quoting Name (@handle)` block below the focused tweet.
- Only the focused tweet's permalink is copied. Parent and quoted blocks omit their own links and media.
- Context stops at the immediate parent, and a parent quote's content is not traversed. Mounted context is detected structurally, without localized “Replying to” text.
- Timeline replies without a mounted parent copy only the focused tweet.

### Author and link accuracy

- Author name and @handle come from the status-link author and profile href, not DOM position. Avatars, body mentions, and quoted authors are ignored.
- Emoji-only names and names beginning with `@` are preserved.
- Status links are reduced to the canonical focused-tweet URL, stripping `?s=20`, `/photo/N`, and `/history`. Links inside quote cards cannot replace it.

### Text length and formatting

- Tweet text follows X's twitter-text v3 weights: URLs count as 23, emoji graphemes as 2, keycaps are handled, and trailing URL punctuation is weighted separately. The default budget is 440 weight units and 15 non-empty lines.
- Cuts prefer line, sentence, and word boundaries. Sentence detection uses `Intl.Segmenter` when available, supports non-Latin terminal punctuation, and falls back to code points.
- The ellipsis appears only when text was cut or folded. Line breaks are preserved, X's trailing shortened-link ellipsis is removed, and CJK text after URLs is counted correctly. The legacy layout's Show more control is detected even though it sits outside the tweet text element.

### Copy feedback and appearance

- Tooltips appear above the button, or below near the viewport top, remain on-screen, and wrap on narrow screens.
- Success and failure states are shown on the button; dark mode follows X's `data-theme`.
- Quoted-post buttons sit on the right side of the quoted card's author row.

### Configuration

Open **Settings** from the userscript manager menu. The panel uses the same per-key storage as the manual settings below and shows a reload notice after saving. Changes take effect after reloading the page.

| Setting | Default | Description |
| --- | --- | --- |
| `ENV_MODE` | `PROD` | Set to `DEV` to log copied output to the console. |
| `ENV_MAX_TWEET_WEIGHT` | `440` | Maximum weighted tweet length. Negative disables the limit. Invalid values use the default. |
| `ENV_MAX_TWEET_LINES` | `15` | Maximum non-empty lines. Negative disables the limit. Invalid values use the default. |
| `ENV_USER_TEMPLATE` | built-in template | Custom output template using placeholders and optional sections below. |
| `ENV_SHIFT_TEMPLATE` | `{{link}}` | Alternate template used only when the copy button is Shift-clicked. |
| `ENV_LINK_HOST` | disabled | Optional host override for copied status permalinks, such as `vxtwitter.com`, `fxtwitter.com`, or `unfurlx.com`. Accepts a hostname or URL; copied links use `https://`. |

Available placeholders:

- `{{username}}`
- `{{userId}}`
- `{{tweetText}}`
- `{{reply}}`
- `{{replyTo}}`
- `{{quote}}`
- `{{mediaCount}}`
- `{{link}}`
- `{{linkNoHost}}`

`{{mediaCount}}` expands to the typed multi-line media summary. `{{reply}}` and `{{quote}}` expand to their context blocks, and `{{replyTo}}` expands to the `↩️` marker when a parent is present. `{{link}}` applies the configured link host; `{{linkNoHost}}` always uses the original X/Twitter host.

Optional sections are written as `{{#key}}...{{/key}}`, for example `{{#quote}}{{quote}}{{/quote}}`. When the value is empty, the entire section is omitted, including any separators inside it. Templates that contain at least one section preserve whitespace exactly, including extra blank lines and trailing newlines. Templates without sections keep the compact spacing behavior.

`ENV_SHIFT_TEMPLATE` is used only for Shift-click copies; a normal click uses `ENV_USER_TEMPLATE`. Its default copies only the canonical status link. Empty template fields are treated as unset and fall back to their defaults; unchanged defaults are not written to storage. `ENV_LINK_HOST` only changes the canonical status permalink; links in tweet text, media, and link cards are untouched. It is disabled by default. Common choices are `vxtwitter.com`, `fxtwitter.com`, and `unfurlx.com`. Reload X after changing either setting.

### Installation and usage

1. Install a userscript manager such as Tampermonkey or Violentmonkey.
2. Install `share-tweet-copy.user.js`.
3. Open X/Twitter and click the copy button shown on a tweet.
4. Paste the copied text wherever needed.

No API key or account configuration is required beyond being able to use X normally.

### Upstream attribution

This script is based on [Share Tweet Copy by GinWU](https://github.com/GinWU05/tampermonkey-user.js/tree/main/share-tweet-copy), from upstream commit [`0b83ec73c5bfda120ec9007ad78a245101adae87`](https://github.com/GinWU05/tampermonkey-user.js/commit/0b83ec73c5bfda120ec9007ad78a245101adae87).

Recent upstream work was used as behavior reference and manually adapted for X's current UI, not copied as-is:

- Quote and reply context blocks, immediate-parent behavior, and focused-link-only output follow upstream's 0.5.x direction. The parent lookup, quoted-article extraction, and new-UI link scoping are implemented here separately.
- Typed media reporting (`images`, `videos`, `GIFs`, `links`) was inspired by upstream's 0.5.1 media-by-type change. The new-UI detection, link-card handling, overlay carousel counts, and per-line pluralization are this fork's implementation.
- Legacy-layout support was reimplemented against the old React Native Web DOM. Upstream's older selectors, localized heuristics, and logged-out button workaround are not copied as-is; upstream behavior remains the reference.

Fork-specific work includes the current-UI migration, Sentinel.js integration, quote-post buttons, photo-overlay handling, link-card detection, language-agnostic identity and punctuation handling, typed media summaries, reply/quote context adaptation, configurable limits, canonical links, and the tooltip rework.

Maintained in [BobbyWibowo/userscripts](https://github.com/BobbyWibowo/userscripts). Licensed under the MIT license; original script by GinWU.

### Known limitations

- X changes its DOM frequently and is still rolling out its redesign; selector updates may be required for either layout. Legacy support depends on the old layout's current structural markers, so it may need updates if X changes that UI again.
- `🔗` counts link-preview cards only; bare URLs are not counted. Reply context stops at the immediate parent, and quoted media and links are omitted.
- Tooltips and labels are currently English. Settings are available from the userscript manager menu; direct userscript-manager values remain supported.

## TweetXer

Source: [`src/TweetXer.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/TweetXer.user.js)

Delete all of your own Tweets, likes and DMs on X/Twitter using your data export. You can also use the slower no-file mode, unfollow everyone, or export your bookmarks. TweetXer is a maintained refactor of the original [TweetXer](https://greasyfork.org/en/scripts/476062-tweetxer).

### How to use

1. Open your own profile on x.com and choose **Start TweetXer** from your userscript manager's menu (a manager with menu-command support is required, e.g. Tampermonkey or Violentmonkey).
2. Optionally open **Advanced options** to export your bookmarks, enable the slower no-file mode, or adjust how many entries to skip.
3. Select a file from your X data export:
   - `tweet-headers.js` to delete Tweets
   - `like.js` to delete likes
   - `direct-message-header.js` / `direct-message-group-headers.js` to delete DM conversations

### Features

- **Works with both X layouts**: the new profile and timeline layout and the older one are detected and handled automatically.
- **Start and stop on demand**: the script stays idle until you start it from the userscript manager's menu, checks that you are on your own profile with a valid session, and can be stopped at any time. Each run locks the controls to prevent double starts.
- **Paced, resilient deletion**: Tweets, likes and DM conversations are deleted through X's own endpoints at a limited rate, with automatic retries and rate-limit countdowns. Anything that ultimately fails is reported instead of being dropped silently.
- **Accurate slow delete**: the no-file mode walks your profile, deletes or undoes posts one by one, counts only your own posts, verifies each removal, and skips other people's posts (for example in the Replies tab).
- **Unfollow and bookmark export**: unfollow everyone, and export bookmarks (which are not included in the official data export) with proper error reporting and a download link.
- **Background-tab safe**: waits and request pacing run in a Web Worker, so browser timer throttling does not stall a run.
- **Polished interface**: the banner uses its own styling in X's light and dark design, with custom buttons, checkboxes, a file picker and a progress bar, plus accessibility and right-to-left support.
- **Clear progress and errors**: a progress bar stays pinned to the top of the screen with live status text, and problems are shown inline in the banner as well as in the console. Overlays that never appear time out instead of hanging.
- **Flexible skipping**: automatic skipping includes a safety tolerance, and you can set the skip count and direction (oldest or newest first) manually in Advanced options.

### Notes

- The Tweet count is read from the profile header. In non-English UIs the count may not be recognised; automatic skipping is then disabled and the count is assumed to be 1,000,000 (you can set how many entries to skip manually).
- DMs are deleted per conversation by default.
- Reload X after a run to confirm the result.
