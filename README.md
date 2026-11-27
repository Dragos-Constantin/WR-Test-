# Wild Rift Stats

Win, pick and ban rates for every Wild Rift champion, by role and rank bracket, from the official ranked data. Static site: no build step.

## Layout

```
index.html              page markup
assets/css/style.css    all styles (sections are marked with banners)
assets/js/
  snapshot.js           built-in fallback data and champion portrait ids
  core.js               constants, shared state, formatting helpers, data model
  tier.js               tier list table and the four summary panels
  home.js               Home page and champion directory
  tools.js              meta map, compare, champion page, rank scaling
  effects.js            3D background, card tilt, frame-rate governor
  search.js             quick search (Ctrl+K or /)
  main.js               routing, remembered settings, live data, start-up
data/                   written by the scheduled job (stats, brackets, history, hero names)
scripts/update.mjs      fetches the official data and writes data/
scripts/build-pages.mjs writes the search-engine pages below, sitemap.xml, robots.txt
site.config.json        site address, contact e-mail, Search Console code
champions/, tier-list/, about/, privacy/, 404.html   generated: do not edit by hand
.github/workflows/      runs the update every 15 minutes
```

Scripts are plain browser scripts that share one global scope and load in the order listed in `index.html`.

## How the page gets its data

1. `snapshot.js` is shown immediately, so the page works even when opened without the `data/` folder.
2. `data/brackets.json` replaces it as soon as it loads, and is re-read every 15 minutes.
3. `data/history.json` feeds the day-by-day trend on the Rank scaling page.

## Smooth by design

- The animated background is drawn at 30 frames per second, pauses while scrolling, and draws a few batched strokes per frame.
- A governor measures the real frame rate. If a device cannot keep up it lightens the effects, then turns them off, and says so. The 3D button restores them.
- Header, footer and tab bar are opaque (no backdrop blur), and the page glow sits on a fixed layer instead of `background-attachment: fixed`.
- Directory cards below the fold are not laid out until they scroll into view.

## Search engines

The interactive site lives on one page, so search engines get plain pages as well: one per champion,
the full tier list, one tier list per role, a champion index, About and Privacy. They are rebuilt after
every data update, with titles, descriptions, canonical addresses, social cards, breadcrumbs (JSON-LD)
and a sitemap.

Settings in `site.config.json`:

- `siteUrl`: the public address, with no trailing slash. Change it when you move to your own domain.
- `contactEmail`: shown on About and Privacy.
- `googleSiteVerification`: the code from Google Search Console's "HTML tag" method.

After changing settings, run `node scripts/build-pages.mjs` (or run the workflow from the Actions tab).
