# Artwork loading strategy (T7.5)

## Decision

Keep `js/parts-art.js` (~585 KB) inlined and loaded as a classic deferred
script. Do not split it or load it on demand.

## Why

- **`file://` support is a hard constraint.** Opening `index.html` by
  double-clicking must work with no server. On-demand / `import()` or
  `fetch()`-based loading breaks that, because `file://` requests are blocked
  by CORS in most browsers.
- **One request, one parse.** With `defer`, the browser parses the artwork off
  the main thread's critical path and executes it in order with the other
  classic scripts. The artwork is required by every part in the palette and
  canvas, so there is nothing to save by deferring individual pieces.
- **Compression wins more than splitting.** The SVG markup compresses very
  well. Any HTTP deployment should serve it with gzip/brotli, which typically
  takes ~585 KB down to a fraction of that on the wire.

## Startup measurement

The artwork file is parsed but not re-serialized at startup; each part draws
from string templates that are already in memory. The visible startup cost is
dominated by building the palette (now cached per type, see T7.1) and the first
canvas render, not by the artwork size.

To measure locally:

```
npx serve .
# DevTools → Performance → record from reload to first interaction
```

## Option 3 (documented, not implemented): compressed HTTP build

For HTTP-only deployments a producer could:

1. Serve `js/parts-art.js` with `Content-Encoding: br` / `gzip`.
2. Add long-lived `Cache-Control: immutable` plus a content hash in the URL
   (see the production build / cache-busting tasks T8.3–T8.4).

This keeps `file://` working (the source file is unchanged) while giving
returning visitors a cache hit.

## Revisit only if...

Splitting into `parts-art-core.js` + `parts-art-advanced.js` (loaded on demand)
is only worth doing if startup time is a _measured_ problem on low-end devices.
Doing so requires also shipping the advanced file for `file://`, which negates
most of the benefit. Keep the inlined file until that measurement says
otherwise.

## Licensing

Artwork is CC BY-SA 3.0; see `assets/ATTRIBUTION.md`. Do not modify
`assets/parts/*` licensing.
