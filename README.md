# FurBrowse

A fast, mobile-first web app for browsing **e926.net** and **e621.net** — an unofficial
web take on *The Wolf's Stash*.

Everything runs in the browser and it deploys as a plain static site (no backend), so it
works equally well on GitHub Pages, Netlify, Cloudflare Pages, or any static host.

## Features

- **Infinite-scrolling post grid** with rating dots, score badges, and "new since last visit" markers
- **Post details view** — tapping a tile opens the post's media with its artist line and every tag group
  (artist / character / copyright / species / general…); tap the media to jump into the viewer, pull down
  (on the handle or at the top of the scroll) to dismiss, and the view follows the post you ended on in the viewer
- **Full-screen viewer** — swipe between posts, pull down to minimize, pinch/double-tap to zoom on images
  *and* videos, a custom video player, next/prev buttons, swipe-right-to-dismiss, and immersive fullscreen
- **Vote & favorite** posts (needs your API key; the buttons are hidden when logged out)
- **Comments** — read and post comments with DText rendering (the composer appears once you log in)
- **Tag browser** — categorized tags (artist / character / copyright / species / general…), tap any tag to search it
- **Pool & comic support** — browse pools and read them in order in the viewer
- **Popular feed** — today / week / month, plus a random-post button
- **Search** — live tag autocomplete, removable filter chips, saved searches with custom names, search history
- **Favorites & saved searches** in the Saved tab (the tab appears once you log in)
- **Blacklist & rating filters**, thumbnail/media quality options, autoplay, "hide viewed"
- **Dark / light / system theme**, adjustable column count
- **Offline-friendly PWA** — installable, service-worker cached shell + media, remembered view history
- **Native-feeling back navigation** — the viewer and every sheet push a history entry, so the Android
  back button and iOS Safari's edge-swipe close the topmost overlay instead of leaving the app
- **Desktop notice** — a one-time, dismissible heads-up that the layout targets phones, with keyboard tips
- **Settings backup** — export/import your data as JSON
- **Your API key never leaves your device** — the browser talks to the e926/e621 API directly
  (their CORS policy is open), so nothing is proxied through a third-party server.

## Quick start (local)

```bash
npm start          # serves ./public at http://localhost:8080
```

The app is static; the tiny Node server only exists because browsers refuse to load ES
modules over `file://`. You can also serve `public/` with any static server, e.g.
`npx serve public`.

## Deploying to GitHub Pages

The deployable site is everything inside **`public/`**.

1. Push this repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions** (recommended — the included
   workflow deploys on every push), or set the source to your `main` branch's `/public` folder.
3. If you use **GitHub Actions**, the workflow in `.github/workflows/deploy.yml` builds and
   publishes `public/` automatically.

All asset URLs are relative (`./css/…`, `./js/…`) and the router is hash-based (`/#search/dragon`),
so the app works from a project subpath like `https://you.github.io/furbrowse/` without any
configuration. Storage is namespaced by path, so several Pages projects on one domain won't
clobber each other.

## Staying logged in (optional)

Voting, favoriting and commenting need an e926/e621 account:

1. Open **More → Account** in the app.
2. Enter your **username** and an **API key** (from `https://e926.net/api_keys`).

The key is stored in `localStorage` on your device and sent only to e926/e621.

Browse safe content on e926 by default; switch the host to **e621** in Settings for the full
site (explicit content is gated behind an age confirmation and rating filters).

## Notes

- **Fullscreen on iPhone is not possible for web pages.** Safari only permits
  fullscreen for `<video>`; `Element.requestFullscreen()` has never shipped on
  iPhone (still open as of iOS 27 — see
  [WebKit bug 206854](https://bugs.webkit.org/show_bug.cgi?id=206854)). The app
  detects this instead of showing a button that does nothing, and offers the one
  path that works: **Add to Home Screen**, which runs the app without Safari's
  toolbars. iPad, Android and desktop all support real fullscreen.
- If e926 shows a **Cloudflare "human check"** (common with VPNs or automated browsers), open
  `https://e926.net` in the same browser, complete the check, and retry. The app detects this
  and tells you instead of failing silently.
- Saving files uses the browser's normal download flow. Because the media CDN doesn't allow
  cross-origin reads, downloads open the original in a new tab (long-press / right-click to save).
- This is an unofficial client. All content belongs to its respective creators; please respect
  e926/e621's [terms of service](https://e926.net/static/terms_of_service) and API rate limits.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE).
