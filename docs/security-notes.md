# Security notes

## Content Security Policy (T0.4)

`index.html` sets a baseline CSP via a meta tag:

```
default-src 'self';
img-src 'self' data: blob:;
style-src 'self' 'unsafe-inline';
script-src 'self' 'unsafe-inline';
font-src 'self';
connect-src 'self';
```

This is a permissive starting point, not a hardened production policy.

### Why `'unsafe-inline'` is present

- **`style-src 'unsafe-inline'`:** the shell uses inline `style=""` attributes (hidden file input, serial badge, help modal width, some SVG presentation). Inline SVG markup in `index.html` and component artwork also relies on presentation attributes that browsers treat as style in some cases.
- **`script-src 'unsafe-inline'`:** there is no inline script today. The token is kept so the upcoming theme no-flash snippet in `<head>` (T3.1) can run before CSS paints. T8.2 should replace both `'unsafe-inline'` values with hashes or nonces.

### Other directives

- **`img-src data: blob:`:** favicon is a `data:` URI; later canvas/export paths may use blobs.
- **`font-src 'self'`:** no CDN fonts. T1.2 self-hosts Inter and JetBrains Mono from `assets/fonts/`.
- **`connect-src 'self'`:** the app does not fetch remote APIs.

T8.2 hardens this policy and adds HTTP security headers for deployed builds.

## Script loading

Classic `<script src>` tags stay in the original order, each with `defer`. Deferred classic scripts still run in document order after the document is parsed, so `window.AC` initialization is unchanged. Relative URLs are unchanged, so `file://` still works.
