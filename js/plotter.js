/* CircuitLab — serial plotter: numeric line parser, ring buffer, canvas renderer
   (T6.3a parser + ring buffer, T6.3b renderer, T6.3c CSV export). */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  /* Parse one serial line into labeled numeric samples. Supports:
     - "1,2,3"            → series "1","2","3" by column index
     - "a:1,b:2"          → series "a","b"
     - "1 2 3"            → space-separated numbers
     Returns [] when the line has no numbers. Values are finite-only. */
  function parseLine(line) {
    const text = String(line == null ? '' : line).trim();
    if (!text) return [];
    const out = [];
    const named = /([A-Za-z_][\w ]*)\s*:\s*(-?\d+(?:\.\d+)?)/g;
    let m;
    let matchedNamed = false;
    while ((m = named.exec(text)) !== null) {
      matchedNamed = true;
      out.push({ label: m[1].trim(), value: parseFloat(m[2]) });
    }
    if (matchedNamed) return out.filter((s) => isFinite(s.value));

    const nums = text.match(/-?\d+(?:\.\d+)?/g);
    if (!nums) return [];
    let col = 0;
    nums.forEach((n) => {
      const v = parseFloat(n);
      if (isFinite(v)) {
        out.push({ label: String(col + 1), value: v });
        col++;
      }
    });
    return out;
  }

  /* Fixed-capacity ring buffer for plot samples. */
  function RingBuffer(capacity) {
    this.capacity = Math.max(1, capacity | 0);
    this.items = [];
  }
  RingBuffer.prototype.push = function (item) {
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.shift();
  };
  RingBuffer.prototype.clear = function () {
    this.items = [];
  };
  RingBuffer.prototype.toArray = function () {
    return this.items.slice();
  };
  RingBuffer.prototype.length = function () {
    return this.items.length;
  };

  const SERIES_COLORS = [
    '#0f766e',
    '#b45309',
    '#7c3aed',
    '#be123c',
    '#0369a1',
    '#4d7c0f',
    '#c2410c',
    '#0e7490',
  ];

  function Plotter(canvas, legendEl) {
    this.canvas = canvas;
    this.legend = legendEl;
    this.buffer = new RingBuffer(500);
    this.seriesOrder = [];
    this.colorFor = {};
    this.paused = false;
    this._raf = null;
    this._dirty = false;
  }

  Plotter.prototype.ingest = function (line) {
    const samples = parseLine(line);
    if (!samples.length) return;
    const t = Date.now();
    const row = { t: t, values: {} };
    samples.forEach((s) => {
      if (this.seriesOrder.indexOf(s.label) === -1) {
        this.seriesOrder.push(s.label);
        this.colorFor[s.label] = SERIES_COLORS[(this.seriesOrder.length - 1) % SERIES_COLORS.length];
      }
      row.values[s.label] = s.value;
    });
    this.buffer.push(row);
    this.requestDraw();
  };

  Plotter.prototype.clear = function () {
    this.buffer.clear();
    this.seriesOrder = [];
    this.colorFor = {};
    this.requestDraw();
  };

  Plotter.prototype.setPaused = function (paused) {
    this.paused = !!paused;
  };

  Plotter.prototype.requestDraw = function () {
    if (this.paused) return;
    this._dirty = true;
    if (this._raf != null) return;
    const raf = global.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    this._raf = raf(() => {
      this._raf = null;
      if (this._dirty) this.draw();
    });
  };

  Plotter.prototype.draw = function () {
    this._dirty = false;
    const canvas = this.canvas;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 320, height: 200 };
    const dpr = global.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const rows = this.buffer.toArray();
    const pad = { l: 34, r: 8, t: 10, b: 16 };
    const plotW = w - pad.l - pad.r;
    const plotH = h - pad.t - pad.b;

    /* Grid + axes. */
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (plotH * i) / 4;
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + plotW, y);
    }
    ctx.stroke();

    if (rows.length < 2 || !this.seriesOrder.length) {
      ctx.fillStyle = 'rgba(148,163,184,0.9)';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for numeric serial output…', w / 2, h / 2);
      this.renderLegend(null);
      return;
    }

    /* Y range from all series. */
    let min = Infinity;
    let max = -Infinity;
    rows.forEach((row) => {
      this.seriesOrder.forEach((k) => {
        const v = row.values[k];
        if (v == null || !isFinite(v)) return;
        if (v < min) min = v;
        if (v > max) max = v;
      });
    });
    if (!isFinite(min) || !isFinite(max)) {
      min = 0;
      max = 1;
    }
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const padY = (max - min) * 0.08;
    min -= padY;
    max += padY;

    /* Y axis labels. */
    ctx.fillStyle = 'rgba(148,163,184,0.95)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const val = max - ((max - min) * i) / 4;
      const y = pad.t + (plotH * i) / 4;
      ctx.fillText(formatNum(val), pad.l - 4, y);
    }

    const t0 = rows[0].t;
    const t1 = rows[rows.length - 1].t;
    const span = Math.max(1, t1 - t0);
    const xFor = (t) => pad.l + ((t - t0) / span) * plotW;
    const yFor = (v) => pad.t + plotH - ((v - min) / (max - min)) * plotH;

    this.seriesOrder.forEach((key) => {
      ctx.strokeStyle = this.colorFor[key] || '#0f766e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      rows.forEach((row) => {
        const v = row.values[key];
        if (v == null || !isFinite(v)) {
          started = false;
          return;
        }
        const x = xFor(row.t);
        const y = yFor(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();
    });

    this.renderLegend(rows[rows.length - 1]);
  };

  Plotter.prototype.renderLegend = function (lastRow) {
    if (!this.legend) return;
    if (!this.seriesOrder.length) {
      this.legend.innerHTML = '';
      return;
    }
    let html = '';
    this.seriesOrder.forEach((key) => {
      const color = this.colorFor[key] || '#0f766e';
      const val = lastRow && lastRow.values[key] != null ? formatNum(lastRow.values[key]) : '—';
      html +=
        '<span class="plot-legend-item"><span class="plot-swatch" style="background:' +
        color +
        '"></span>' +
        AC.escapeHtml(key) +
        ' <b>' +
        val +
        '</b></span>';
    });
    this.legend.innerHTML = html;
  };

  Plotter.prototype.toCSV = function () {
    const rows = this.buffer.toArray();
    const cols = this.seriesOrder.slice();
    const header = ['time_ms'].concat(cols).join(',');
    const lines = rows.map((row) => {
      const cells = [row.t];
      cols.forEach((k) => cells.push(row.values[k] != null ? row.values[k] : ''));
      return cells.join(',');
    });
    return header + '\n' + lines.join('\n');
  };

  function formatNum(v) {
    if (!isFinite(v)) return '';
    if (Math.abs(v) >= 1000) return Math.round(v).toString();
    if (Math.abs(v) >= 10) return v.toFixed(1);
    return v.toFixed(2);
  }

  AC.parseSerialLine = parseLine;
  AC.RingBuffer = RingBuffer;
  AC.Plotter = Plotter;
  AC.PLOT_MAX_SAMPLES = 500;
})(typeof window !== 'undefined' ? window : globalThis);
