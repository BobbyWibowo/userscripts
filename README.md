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

[`src/share-tweet-copy.user.js`](https://github.com/BobbyWibowo/userscripts/blob/main/src/share-tweet-copy.user.js) copies tweets from X/Twitter in a clean, quote-ready format: display name, @handle, tweet text, media count and a canonical status link. It is a fork of [the original Share Tweet Copy by GinWU](https://github.com/GinWU05/tampermonkey-user.js/blob/8c688fe724b159042051356b80182f8b1813ceae/share-tweet-copy/script.user.js), with these improvements for users:

- **Works with X's new UI**: copy buttons appear on both the main timeline and the tweet detail overlay, using the newer post-actions layout. Dynamic tweets are tracked with Sentinel.js instead of a broad MutationObserver.
- **Reliable copied links**: status URLs with query strings (`?s=20`), photo paths or `/history` are reduced to one canonical link, and missing usernames or links no longer produce broken output.
- **X-accurate length limits**: text is measured with X's twitter-text v3 weights (URLs count as 23 characters, emoji sequences count as 2, including keycaps, and trailing link punctuation counts at its own weight) against a 440-weight, 15-non-empty-line budget. Set `ENV_MAX_TWEET_WEIGHT` or `ENV_MAX_TWEET_LINES` in your userscript manager to change them; a negative value removes a limit, and invalid values fall back to the defaults.
- **Better copy feedback**: the tooltip appears above the button (below it near the top of the screen), stays inside the viewport, and wraps on narrow screens.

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
