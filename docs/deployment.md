# Deployment (T8.5)

CircuitLab is a dependency-free static site. It runs two ways:

- **Local / offline:** open `index.html` directly from disk (`file://`). No build
  step. The service worker and manifest are inert on `file://` by design.
- **Hosted (HTTP/HTTPS):** serve the source tree, or build a cache-busted
  bundle into `dist/` and serve that.

## Build

```
npm run build      # -> dist/ (concatenated js + css with content hashes)
npm run serve:dist # preview the build
```

`tools/build.js` concatenates the classic scripts in `index.html` load order
into one hashed `js/app.<hash>.js`, concatenates the stylesheets into
`css/app.<hash>.css`, rewrites `index.html`, and copies the manifest and icons.
Hashed filenames give indefinite caching and automatic cache-busting (T8.4).

### The service worker is generated, not copied

`dist/sw.js` is stamped by the build, for two reasons:

- **The cache name carries the bundle hash** (`circuitlab-<hash>`). With a
  hard-coded name, a returning visitor kept the previous build forever, because
  the `activate` cleanup had nothing new to remove.
- **The precache list is derived from what the page actually loads.** It was
  hand-written before and had already drifted from `index.html`, so a first
  offline visit could serve an app missing a script.

`npm run test:sw` (part of `npm run check`) builds and then asserts that every
file `dist/index.html` references is precached, that every precached file
exists, and that the cache name ends in a content hash.

## Hosting requirements

Any static host works (GitHub Pages, Netlify, Cloudflare Pages, S3 + CDN, plain
nginx). Set these headers at the server (they cannot be set from a `<meta>` tag):

```
Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:;
  style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline';
  font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self';
  form-action 'none'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

Notes:

- `frame-ancestors` and `form-action` are only honoured as HTTP headers, not in
  the `<meta>` CSP shipped in `index.html` (they would raise console violations
  there — this is why they live only in the header block above).
- Keep `style-src` / `script-src` `'unsafe-inline'`: the app uses an inline
  theme bootstrap script and inline style attributes throughout.
- Serve `js/parts-art.js` (and the whole bundle) with gzip or brotli and
  long-lived caching. See `docs/artwork-strategy.md` for why the artwork stays inlined.

## Caching

- Hashed bundles (`app.<hash>.js` / `.css`) → `Cache-Control: public, max-age=31536000, immutable`.
- `index.html` and `sw.js` → `Cache-Control: no-cache` so new hashes and worker
  updates are picked up.
- The service worker caches the app for offline use after the first visit on
  HTTP(S). Bump `CACHE` in `sw.js` when the asset list changes.

## PWA

`manifest.webmanifest` + icons in `assets/icons/` make the app installable. The
installed app launches at `./index.html` in standalone display mode.
