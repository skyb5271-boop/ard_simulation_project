/* CircuitLab — settings, storage and small utilities (extracted from app.js) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});
  const STORE_KEY_V1 = 'circuitlab:v1';
  const STORE_KEY = 'circuitlab:v2';
  const TOUR_KEY = 'circuitlab:tourDone';
  const SETTINGS_VERSION = 2;
  const MAX_HISTORY = 80;
  /* Import guards: generous for real classroom projects, small enough that a
     hostile or corrupted file cannot freeze the tab. */
  const MAX_PARTS = 400;
  const MAX_WIRES = 2000;

  const DEFAULT_SETTINGS = {
    version: SETTINGS_VERSION,
    theme: 'system',
    density: 'comfortable',
    reduceMotion: false,
    paletteWidth: 238,
    sideWidth: 432,
    editorFont: 12.5,
    editorTheme: 'auto',
    tabSize: 2,
    wordWrap: false,
    lineNumbers: true,
    speed: 1,
    muted: false,
    volume: 60,
    pauseOnError: false,
    showClock: true,
    showPinStates: true,
    grid: true,
    mat: 'light',
    snap: true,
    autoColorWires: true,
    showPinLabels: false,
    autosave: true,
    autosaveDelay: 700,
    performanceMode: false,
    language: 'en',
    tab: 'code',
    paletteHidden: false,
    sideHidden: false,
    layout: 'build',
    schematic: false,
  };

  const THEME_VALUES = { system: 1, light: 1, dark: 1, contrast: 1 };
  const THEME_LABELS = { system: 'System', light: 'Light', dark: 'Dark', contrast: 'Contrast' };
  const DENSITY_VALUES = { comfortable: 1, compact: 1 };
  const EDITOR_THEME_VALUES = { auto: 1, light: 1, dark: 1 };
  const MAT_VALUES = { light: 1, dim: 1 };
  const TAB_VALUES = { code: 1, serial: 1, props: 1 };
  const LAYOUT_VALUES = { build: 1, code: 1, debug: 1, focus: 1, custom: 1 };

  /* Workspace layout presets (T4.3). `tab` is optional: presets that do not
     name one keep the current tab. */
  const LAYOUT_PRESETS = {
    build: { paletteHidden: false, sideHidden: false },
    code: { paletteHidden: true, sideHidden: false, tab: 'code' },
    debug: { paletteHidden: true, sideHidden: false, tab: 'serial' },
    focus: { paletteHidden: true, sideHidden: true },
  };

  /* Settings dialog sections, in display order (T5.1). */
  const SETTINGS_SECTIONS = [
    'appearance',
    'project',
    'editor',
    'simulation',
    'canvas',
    'panels',
    'storage',
    'about',
  ];

  /* Resizable panel limits (T4.2). The stage keeps at least STAGE_MIN px. */
  const PANEL_LIMITS = {
    palette: { min: 180, max: 360, def: DEFAULT_SETTINGS.paletteWidth },
    side: { min: 300, max: 640, def: DEFAULT_SETTINGS.sideWidth },
  };
  const STAGE_MIN = 320;
  const PANEL_RESIZE_MIN_VIEWPORT = 1040;
  /* Drawers: the side panel overlays ≤860px, the palette ≤620px (T4.5). */
  const DRAWER_SIDE_MAX = 860;
  const DRAWER_PALETTE_MAX = 620;

  /* Quote a CSV cell when needed (T6.4). */
  function csvCell(value) {
    const s = String(value == null ? '' : value);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function asBool(value, fallback) {
    if (value === true || value === false) return value;
    return fallback;
  }

  /* Range of the simulation-speed multiplier, shared by the project loader, the
   * settings default and `applySpeed`, so a value can never pass one clamp and
   * be silently rewritten by another. The slow end is deliberately very slow:
   * 0.001x lets a single clock edge or the first millisecond of a capacitor
   * charging be watched, which is impossible at 1x. */
  const SPEED_MIN = 0.001;
  const SPEED_MAX = 8;

  function asNum(value, fallback, min, max) {
    const n = Number(value);
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  /* Clamp a panel width to its own limits and, when a viewport and the other
     panel's width are given, keep the centre stage at least STAGE_MIN px wide. */
  function clampPanelWidth(which, width, viewportWidth, otherWidth) {
    const lim = PANEL_LIMITS[which];
    if (!lim) return Number(width) || 0;
    let w = asNum(width, lim.def, lim.min, lim.max);
    const vw = Number(viewportWidth);
    const other = Number(otherWidth);
    if (isFinite(vw) && isFinite(other)) {
      const room = vw - STAGE_MIN - other;
      if (room < w) w = Math.max(lim.min, room);
    }
    return w;
  }

  /* Roving-tabindex navigation for the side-panel tablist (T4.4). Returns the
     index that should receive focus, or -1 when the key is not a tab move. */
  function nextTabIndex(current, count, key) {
    if (!(count > 0)) return -1;
    const c = Number(current);
    if (!isFinite(c) || c < 0) return -1;
    if (key === 'ArrowRight' || key === 'ArrowDown') return (c + 1) % count;
    if (key === 'ArrowLeft' || key === 'ArrowUp') return (c - 1 + count) % count;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return -1;
  }

  /* Which drawer is actually overlaid at a given width (T4.5). The side panel
     overlays ≤860px, the palette ≤620px; anything else is a no-op. */
  function activeDrawerName(sideOpen, paletteOpen, viewportWidth) {
    const w = Number(viewportWidth) || 0;
    if (sideOpen && w <= DRAWER_SIDE_MAX) return 'side';
    if (paletteOpen && w <= DRAWER_PALETTE_MAX) return 'palette';
    return null;
  }

  /* Resolve a settings section id, falling back to the first section (T5.1). */
  function normalizeSettingsSection(name) {
    return SETTINGS_SECTIONS.indexOf(name) >= 0 ? name : SETTINGS_SECTIONS[0];
  }

  function asEnum(value, allowed, fallback) {
    return allowed[value] ? value : fallback;
  }

  /* Fuzzy subsequence score for the command palette (T6.1). Returns -1 when the
     query characters do not appear in order; higher is a better match.
     Matches at word starts or the beginning score higher. */
  function fuzzyScore(needle, haystack) {
    const q = String(needle == null ? '' : needle)
      .toLowerCase()
      .trim();
    const h = String(haystack == null ? '' : haystack).toLowerCase();
    if (!q) return 0;
    if (!h) return -1;
    const direct = h.indexOf(q);
    if (direct === 0) return 1000;
    if (direct > 0) return 500 - direct;
    let score = 0;
    let hi = 0;
    let streak = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      let found = -1;
      for (let j = hi; j < h.length; j++) {
        if (h[j] === c) {
          found = j;
          break;
        }
      }
      if (found < 0) return -1;
      const prev = found === 0 ? ' ' : h[found - 1];
      if (prev === ' ' || prev === '-' || prev === '_') score += 6;
      if (found === hi) streak++;
      else streak = 0;
      score += 1 + streak;
      hi = found + 1;
    }
    return score;
  }

  function resolveTheme(theme, prefersDark) {
    const mode = asEnum(theme, THEME_VALUES, 'system');
    if (mode === 'dark' || mode === 'contrast') return mode;
    if (mode === 'light') return 'light';
    return prefersDark ? 'dark' : 'light';
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const d = DEFAULT_SETTINGS;
    return {
      version: SETTINGS_VERSION,
      theme: asEnum(src.theme, THEME_VALUES, d.theme),
      density: asEnum(src.density, DENSITY_VALUES, d.density),
      reduceMotion: asBool(src.reduceMotion, d.reduceMotion),
      paletteWidth: asNum(src.paletteWidth, d.paletteWidth, 160, 480),
      sideWidth: asNum(src.sideWidth, d.sideWidth, 280, 720),
      editorFont: asNum(src.editorFont, d.editorFont, 10, 22),
      editorTheme: asEnum(src.editorTheme, EDITOR_THEME_VALUES, d.editorTheme),
      tabSize: asNum(src.tabSize, d.tabSize, 1, 8),
      wordWrap: asBool(src.wordWrap, d.wordWrap),
      lineNumbers: asBool(src.lineNumbers, d.lineNumbers),
      speed: asNum(src.speed, d.speed, SPEED_MIN, SPEED_MAX),
      muted: asBool(src.muted, d.muted),
      volume: asNum(src.volume, d.volume, 0, 100),
      pauseOnError: asBool(src.pauseOnError, d.pauseOnError),
      showClock: asBool(src.showClock, d.showClock),
      showPinStates: asBool(src.showPinStates, d.showPinStates),
      grid: asBool(src.grid, d.grid),
      mat: asEnum(src.mat, MAT_VALUES, d.mat),
      snap: asBool(src.snap, d.snap),
      autoColorWires: asBool(src.autoColorWires, d.autoColorWires),
      showPinLabels: asBool(src.showPinLabels, d.showPinLabels),
      autosave: asBool(src.autosave, d.autosave),
      autosaveDelay: asNum(src.autosaveDelay, d.autosaveDelay, 200, 5000),
      performanceMode: asBool(src.performanceMode, d.performanceMode),
      language: src.language == null ? d.language : String(src.language).slice(0, 8) || d.language,
      tab: asEnum(src.tab, TAB_VALUES, d.tab),
      paletteHidden: asBool(src.paletteHidden, d.paletteHidden),
      sideHidden: asBool(src.sideHidden, d.sideHidden),
      layout: asEnum(src.layout, LAYOUT_VALUES, d.layout),
      schematic: asBool(src.schematic, d.schematic),
    };
  }

  function parseStoreJson(raw) {
    if (!raw) return { missing: true };
    try {
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { corrupt: true };
      return { data: data };
    } catch (e) {
      return { corrupt: true };
    }
  }

  function getLocalStorage() {
    try {
      return global.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  function storeGet(store, key) {
    if (!store || typeof store.getItem !== 'function') return null;
    try {
      return store.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function isQuotaError(err) {
    if (!err) return false;
    const name = err.name || '';
    const code = err.code;
    return (
      name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014
    );
  }

  function readSettingsStore(store) {
    const empty = { settings: sanitizeSettings({}), source: null, data: null };
    if (!store) return empty;
    const parsed = parseStoreJson(storeGet(store, STORE_KEY));
    let source = 'v2';
    let dataParsed = parsed;
    if (parsed.missing || parsed.corrupt) {
      const v1 = parseStoreJson(storeGet(store, STORE_KEY_V1));
      if (v1.data) {
        dataParsed = v1;
        source = 'v1';
      } else if (parsed.corrupt || v1.corrupt) {
        return { settings: sanitizeSettings({}), source: null, data: null, corrupt: true };
      } else {
        return empty;
      }
    }
    return {
      data: dataParsed.data,
      settings: sanitizeSettings(dataParsed.data.settings || {}),
      source: source,
    };
  }

  function buildStorePayload(project, settings) {
    return {
      version: SETTINGS_VERSION,
      project: project || null,
      settings: sanitizeSettings(settings),
    };
  }

  /* Validate an imported settings file (T5.5). Accepts either the documented
     wrapper `{ type:'circuitlab-settings', version, settings }` or a bare
     settings object. Returns { ok, settings, error }. */
  function validateSettingsExport(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'not-object' };
    }
    let settings = raw;
    if (raw.type === 'circuitlab-settings' || raw.settings) {
      if (raw.type && raw.type !== 'circuitlab-settings') return { ok: false, error: 'wrong-type' };
      settings = raw.settings;
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return { ok: false, error: 'no-settings' };
    }
    const known = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'version');
    const hasKnown = known.some((k) => Object.prototype.hasOwnProperty.call(settings, k));
    if (!hasKnown) return { ok: false, error: 'unknown-keys' };
    return { ok: true, settings: sanitizeSettings(settings) };
  }

  function writeSettingsStore(store, payload) {
    if (!store || typeof store.setItem !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }
    try {
      store.setItem(STORE_KEY, JSON.stringify(payload));
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: isQuotaError(e) ? 'quota' : 'unavailable', error: e };
    }
  }

  AC.AppCore = {
    STORE_KEY_V1,
    STORE_KEY,
    TOUR_KEY,
    SETTINGS_VERSION,
    MAX_HISTORY,
    MAX_PARTS,
    MAX_WIRES,
    DEFAULT_SETTINGS,
    THEME_VALUES,
    THEME_LABELS,
    DENSITY_VALUES,
    EDITOR_THEME_VALUES,
    MAT_VALUES,
    TAB_VALUES,
    LAYOUT_VALUES,
    LAYOUT_PRESETS,
    SETTINGS_SECTIONS,
    PANEL_LIMITS,
    STAGE_MIN,
    PANEL_RESIZE_MIN_VIEWPORT,
    DRAWER_SIDE_MAX,
    DRAWER_PALETTE_MAX,
    csvCell,
    asBool,
    SPEED_MIN,
    SPEED_MAX,
    asNum,
    clampPanelWidth,
    nextTabIndex,
    activeDrawerName,
    normalizeSettingsSection,
    asEnum,
    fuzzyScore,
    resolveTheme,
    sanitizeSettings,
    parseStoreJson,
    getLocalStorage,
    storeGet,
    isQuotaError,
    readSettingsStore,
    buildStorePayload,
    validateSettingsExport,
    writeSettingsStore,
  };
})(typeof window !== 'undefined' ? window : globalThis);
