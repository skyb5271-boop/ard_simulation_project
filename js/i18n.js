/* CircuitLab — i18n runtime (T6.7)

   English, French and Arabic. Two kinds of lookups share one t():

   1. Semantic keys such as 'app.run' — used by data-i18n attributes and
      explicit calls in app.js.
   2. English source phrases such as 'Save project' — the translation tables
      in i18n-fr.js / i18n-ar.js are keyed by the exact English text the UI
      already shows, so the page is translated without turning every label
      into a key. Missing phrases simply stay in English.

   apply() walks the DOM: [data-i18n] (textContent), [data-i18n-placeholder],
   [data-i18n-title], [data-i18n-aria] and every plain text node. Originals
   are remembered so switching back to English restores the exact text.
   Arabic switches the document to right-to-left (dir="rtl"). */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  const LANGS = ['en', 'fr', 'ar'];
  const RTL = { ar: true };

  /* Semantic keys (kept from the original foundation, Arabic added). */
  const DICT = {
    en: {
      'app.examples': 'Examples',
      'app.projects': 'Projects',
      'app.save': 'Save',
      'app.run': 'Run',
      'app.stop': 'Stop',
      'app.settings': 'Settings',
      'app.menu': 'Menu',
      'app.help': 'Help',
      'app.code': 'Code',
      'app.serial': 'Serial',
      'app.props': 'Properties',
      'app.programmingLanguage': 'Programming language',
      'settings.title': 'Settings',
      'settings.done': 'Done',
      'settings.reset': 'Reset to defaults',
      'theme.system': 'System',
      'theme.light': 'Light',
      'theme.dark': 'Dark',
      'theme.contrast': 'Contrast',
      'status.ready': 'Ready',
      'status.running': 'Running',
      'status.stopped': 'Stopped',
      'help.title': 'Help',
      'toast.added': 'Added',
    },
    fr: {
      'app.examples': 'Exemples',
      'app.projects': 'Projets',
      'app.save': 'Enregistrer',
      'app.run': 'Exécuter',
      'app.stop': 'Arrêter',
      'app.settings': 'Paramètres',
      'app.menu': 'Menu',
      'app.help': 'Aide',
      'app.code': 'Code',
      'app.serial': 'Série',
      'app.props': 'Propriétés',
      'app.programmingLanguage': 'Langage de programmation',
      'settings.title': 'Paramètres',
      'settings.done': 'Terminé',
      'settings.reset': 'Réinitialiser',
      'theme.system': 'Système',
      'theme.light': 'Clair',
      'theme.dark': 'Sombre',
      'theme.contrast': 'Contraste',
      'status.ready': 'Prêt',
      'status.running': 'En cours',
      'status.stopped': 'Arrêté',
      'help.title': 'Aide',
      'toast.added': 'Ajouté',
    },
    ar: {
      'app.examples': 'أمثلة',
      'app.projects': 'المشاريع',
      'app.save': 'حفظ',
      'app.run': 'تشغيل',
      'app.stop': 'إيقاف',
      'app.settings': 'الإعدادات',
      'app.menu': 'القائمة',
      'app.help': 'مساعدة',
      'app.code': 'الكود',
      'app.serial': 'تسلسلي',
      'app.props': 'الخصائص',
      'app.programmingLanguage': 'لغة البرمجة',
      'settings.title': 'الإعدادات',
      'settings.done': 'تم',
      'settings.reset': 'إعادة الافتراضي',
      'theme.system': 'النظام',
      'theme.light': 'فاتح',
      'theme.dark': 'داكن',
      'theme.contrast': 'تباين عالٍ',
      'status.ready': 'جاهز',
      'status.running': 'قيد التشغيل',
      'status.stopped': 'متوقف',
      'help.title': 'مساعدة',
      'toast.added': 'تمت الإضافة',
    },
  };

  /* Phrase tables keyed by the English source text. Filled by the
     i18n-fr*.js / i18n-ar*.js files. */
  const PHRASES = { en: {}, fr: {}, ar: {} };

  let current = 'en';

  function isPhraseKey(key) {
    /* Semantic keys look like 'app.run' (one dot, lowercase, no spaces). */
    return !/^[a-z]+\.[a-zA-Z0-9]+$/.test(key);
  }

  function add(lang, data) {
    const code = String(lang || '');
    if (!code || !data || typeof data !== 'object') return;
    if (LANGS.indexOf(code) < 0) LANGS.push(code);
    DICT[code] = DICT[code] || {};
    PHRASES[code] = PHRASES[code] || {};
    const keys = Object.keys(data);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (isPhraseKey(k)) PHRASES[code][k] = data[k];
      else DICT[code][k] = data[k];
    }
  }

  function normalize(lang) {
    const l = String(lang || 'en');
    return LANGS.indexOf(l) !== -1 ? l : 'en';
  }

  function setLanguage(lang) {
    current = normalize(lang);
    const doc = global.document;
    if (doc && doc.documentElement) {
      doc.documentElement.setAttribute('lang', current);
      doc.documentElement.setAttribute('dir', RTL[current] ? 'rtl' : 'ltr');
    }
    return current;
  }

  function getLanguage() {
    return current;
  }

  function isRtl(lang) {
    return !!RTL[lang || current];
  }

  function interpolate(text, vars) {
    if (!vars || typeof vars !== 'object') return text;
    return String(text).replace(/\{(\w+)\}/g, function (m, name) {
      return vars[name] != null ? String(vars[name]) : m;
    });
  }

  function lookup(lang, key) {
    const d = DICT[lang];
    if (d && d[key] != null) return d[key];
    const p = PHRASES[lang];
    if (p && p[key] != null) return p[key];
    return null;
  }

  /* t(key, varsOrFallback)
     - t('app.run')                       semantic key
     - t('Save project')                  English source phrase
     - t('Added {name}.', { name: 'LED' })  interpolation
     - t('nope.key', 'Fallback')          legacy fallback argument */
  function t(key, varsOrFallback) {
    if (key == null) return '';
    let fallback = null;
    let vars = null;
    if (typeof varsOrFallback === 'string') fallback = varsOrFallback;
    else if (varsOrFallback && typeof varsOrFallback === 'object') vars = varsOrFallback;

    let v = lookup(current, key);
    if (v == null && current !== 'en') v = lookup('en', key);
    if (v == null) {
      if (fallback != null) return interpolate(fallback, vars);
      /* Unknown phrase/key: the key itself is the English text. */
      return interpolate(key, vars);
    }
    return interpolate(v, vars);
  }

  /* ------------------------------------------------ DOM translation */

  const TEXT_STATE = new WeakMap();

  const SKIP_SELECTOR =
    'script, style, textarea, pre, code, kbd, svg, [data-i18n], [data-i18n-skip], .i18n-skip, .editor, .part-thumb, .serial-out';

  function collapse(text) {
    return String(text).replace(/\s+/g, ' ').trim();
  }

  function applyTextNodes(root) {
    const doc = global.document;
    if (!doc || !doc.createTreeWalker) return;
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, null, false);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest && parent.closest(SKIP_SELECTOR)) continue;

      const info = TEXT_STATE.get(node);
      const raw = node.nodeValue;
      if (!raw) continue;

      if (current === 'en') {
        if (info && raw === info.last) node.nodeValue = info.orig;
        continue;
      }

      const base = info && raw === info.last ? info.orig : raw;
      const norm = collapse(base);
      if (!norm || !/[A-Za-z]/.test(norm)) continue;
      const trans = lookup(current, norm);
      if (trans == null) {
        if (info && raw === info.last) {
          node.nodeValue = base;
          TEXT_STATE.delete(node);
        }
        continue;
      }
      const lead = base.match(/^\s*/)[0];
      const trail = base.match(/\s*$/)[0];
      const out = lead + trans + trail;
      if (out === raw) continue;
      node.nodeValue = out;
      TEXT_STATE.set(node, { orig: base, last: out });
    }
  }

  function applyAttributes(root) {
    const sets = [
      { attr: 'placeholder', key: 'data-i18n-placeholder' },
      { attr: 'title', key: 'data-i18n-title' },
      { attr: 'aria-label', key: 'data-i18n-aria' },
    ];
    for (let s = 0; s < sets.length; s++) {
      const set = sets[s];
      const nodes = root.querySelectorAll('[' + set.key + ']');
      for (let i = 0; i < nodes.length; i++) {
        const key = nodes[i].getAttribute(set.key);
        if (key) nodes[i].setAttribute(set.attr, t(key));
      }
    }
  }

  var apply = function apply(root) {
    const doc = global.document;
    if (!doc) return;
    const scope = root && root.querySelectorAll ? root : doc.body || doc.documentElement;
    if (!scope || !scope.querySelectorAll) return;

    const nodes = scope.querySelectorAll('[data-i18n]');
    for (let i = 0; i < nodes.length; i++) {
      const key = nodes[i].getAttribute('data-i18n');
      if (key) nodes[i].textContent = t(key, nodes[i].textContent);
    }

    applyAttributes(scope);
    applyTextNodes(scope);
  };

  AC.i18n = {
    t: t,
    setLanguage: setLanguage,
    getLanguage: getLanguage,
    isRtl: isRtl,
    apply: apply,
    add: add,
    languages: LANGS,
    dictionaries: DICT,
    phrases: PHRASES,
  };

  /* Shorthand used by the app code. */
  AC.t = t;
})(typeof window !== 'undefined' ? window : globalThis);
