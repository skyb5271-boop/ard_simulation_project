/* CircuitLab — shareable links and embed mode.

   A circuit is packed into the URL *hash* so nothing leaves the browser and
   any static host works (no backend, no accounts). The payload is UTF-8 JSON
   -> base64url, optionally compressed with deflate when the browser supports
   CompressionStream (Chrome/Edge/Safari 16.4+/Firefox 113+). Decoding accepts
   both forms, so links work across browsers.

   Format:  #/p/<payload>          ('z' prefix = deflate-raw compressed)
            #/p/z<base64url>       compressed
            #/p/<base64url>        plain
   */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const PREFIX = '#/p/';
  /* Hard ceiling so a shared link stays pasteable everywhere (some chat apps
     and mail clients truncate around 2 kB of text). */
  const MAX_URL = 8000;

  /* ------------------------------------------------------------ base64url */

  function toBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return global.btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = global.atob(b64 + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  const utf8Encode = (s) => new global.TextEncoder().encode(s);
  const utf8Decode = (b) => new global.TextDecoder().decode(b);

  /* --------------------------------------------------------- compression */

  function canCompress() {
    return typeof global.CompressionStream === 'function' && typeof global.Blob === 'function';
  }

  async function deflate(str) {
    const stream = new global.Blob([utf8Encode(str)])
      .stream()
      .pipeThrough(new global.CompressionStream('deflate-raw'));
    const buf = await new global.Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function inflate(bytes) {
    const stream = new global.Blob([bytes])
      .stream()
      .pipeThrough(new global.DecompressionStream('deflate-raw'));
    const buf = await new global.Response(stream).arrayBuffer();
    return utf8Decode(new Uint8Array(buf));
  }

  /* --------------------------------------------------------------- encode */

  /* Strip everything that can be rebuilt (ids of wires are irrelevant to the
     reader, part ids only need to be unique). Keeps links short. */
  function compact(project) {
    const parts = (project.parts || []).map((p) => {
      const o = { i: p.id, t: p.type, x: Math.round(p.x), y: Math.round(p.y) };
      if (p.rot) o.r = Math.round(p.rot);
      const props = p.props || {};
      const def = AC.catalog[p.type];
      const defaults = (def && def.defaults) || {};
      const diff = {};
      let any = false;
      Object.keys(props).forEach((k) => {
        if (props[k] !== defaults[k]) {
          diff[k] = props[k];
          any = true;
        }
      });
      if (any) o.p = diff;
      return o;
    });
    const wires = (project.wires || []).map((w) => {
      const o = { a: w.a.part + '.' + w.a.pin, b: w.b.part + '.' + w.b.pin };
      if (w.color) o.c = w.color;
      if (w.route) o.r = w.route;
      return o;
    });
    const out = { n: project.name || 'Shared circuit', p: parts, w: wires };
    if (project.description) out.d = project.description;
    if (project.code) out.k = project.code;
    if (project.tags && project.tags.length) out.g = project.tags;
    return out;
  }

  function expand(packed) {
    const parts = [];
    (packed.p || []).forEach((o) => {
      /* Unknown part types cannot be rendered, simulated or wired, so drop
         them (and let their wires drop below) instead of drawing a ghost. */
      const def = AC.catalog[o.t];
      if (!def) return;
      parts.push({
        id: String(o.i),
        type: o.t,
        x: Number(o.x) || 0,
        y: Number(o.y) || 0,
        rot: (((Number(o.r) || 0) % 360) + 360) % 360,
        props: Object.assign({}, def.defaults || {}, o.p && typeof o.p === 'object' ? o.p : {}),
      });
    });
    const known = new Set(parts.map((p) => p.id));
    const wires = [];
    (packed.w || []).forEach((o, i) => {
      const [ap, apin] = String(o.a).split('.');
      const [bp, bpin] = String(o.b).split('.');
      if (!known.has(ap) || !known.has(bp)) return;
      const w = { id: 'w' + i, a: { part: ap, pin: apin }, b: { part: bp, pin: bpin } };
      if (o.c && /^#[0-9a-f]{6}$/i.test(String(o.c))) w.color = o.c;
      if (o.r) w.route = Number(o.r) || 0;
      wires.push(w);
    });
    return {
      name: String(packed.n || 'Shared circuit').slice(0, 60),
      description: String(packed.d || ''),
      code: String(packed.k || ''),
      tags: Array.isArray(packed.g) ? packed.g : [],
      board: 'arduino-uno',
      baud: 9600,
      parts: parts,
      wires: wires,
    };
  }

  /* ---------------------------------------------------------------- public */

  const Share = {
    MAX_URL: MAX_URL,

    /* Encode a whole project. Returns { hash, url, tooLong }. */
    async encode(project, opts) {
      opts = opts || {};
      const json = JSON.stringify(compact(project));
      let payload;
      if (canCompress()) {
        try {
          payload = 'z' + toBase64Url(await deflate(json));
        } catch (e) {
          payload = toBase64Url(utf8Encode(json));
        }
      } else {
        payload = toBase64Url(utf8Encode(json));
      }
      const hash = PREFIX + payload;
      const base = opts.base || '';
      const url = base + hash;
      return { hash: hash, url: url, tooLong: url.length > MAX_URL };
    },

    /* Decode a hash (with or without the '#'). Returns a project or null. */
    async decode(hash) {
      if (!hash) return null;
      const h = String(hash).replace(/^#/, '');
      if (h.indexOf('/p/') !== 0) return null;
      const payload = h.slice(3);
      if (!payload) return null;
      try {
        let json;
        if (payload.charAt(0) === 'z') {
          json = await inflate(fromBase64Url(payload.slice(1)));
        } else {
          json = utf8Decode(fromBase64Url(payload));
        }
        const packed = JSON.parse(json);
        if (!packed || !Array.isArray(packed.p) || !packed.p.length) return null;
        return expand(packed);
      } catch (e) {
        return null;
      }
    },

    /* Read the current location and decode it, if it holds a circuit. */
    fromLocation(loc) {
      const l = loc || global.location;
      if (!l || !l.hash) return Promise.resolve(null);
      return Share.decode(l.hash);
    },

    compact: compact,
    expand: expand,
  };

  AC.Share = Share;
  AC.hasSharePayload = function () {
    return !!(global.location && String(global.location.hash || '').indexOf(PREFIX) === 0);
  };
})(typeof window !== 'undefined' ? window : globalThis);
