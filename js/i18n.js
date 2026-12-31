/* Monopoly — lightweight i18n core (English source strings as keys, locale packs register into it) */
(function (root) {
  'use strict';

  const LANG_KEY = 'monopoly.lang.v1';
  const LANGS = {
    en: { label: 'English', short: 'EN', dir: 'ltr' },
    fr: { label: 'Français', short: 'FR', dir: 'ltr' },
    ar: { label: 'العربية', short: 'AR', dir: 'rtl' }
  };
  const packs = {};
  let lang = 'en';
  let data = null;
  let snapshot = null;
  const listeners = [];

  function normalize(code) {
    code = String(code || '').toLowerCase().slice(0, 2);
    return LANGS[code] ? code : 'en';
  }

  function detectLang() {
    let saved = null;
    try { if (root.localStorage) saved = root.localStorage.getItem(LANG_KEY); } catch (e) { /* ignore */ }
    if (saved) return normalize(saved);
    let nav = '';
    try {
      nav = (root.navigator && (root.navigator.language || (root.navigator.languages && root.navigator.languages[0]))) || '';
    } catch (e) { /* ignore */ }
    if (!nav) return 'en';
    // Only auto-pick a supported language; anything else falls back to English.
    const code = String(nav).toLowerCase().slice(0, 2);
    return LANGS[code] ? code : 'en';
  }

  function interpolate(text, args) {
    if (!args || !args.length) return text;
    return String(text).replace(/\{(\d+)\}/g, function (m, i) {
      const v = args[Number(i)];
      return v == null ? m : String(v);
    });
  }

  function t(text, ...args) {
    let out = text;
    if (lang !== 'en' && packs[lang] && packs[lang].ui && Object.prototype.hasOwnProperty.call(packs[lang].ui, text)) {
      out = packs[lang].ui[text];
    }
    return interpolate(out, args);
  }

  /* ------------------------------------------------------------------ */
  /* Game data localization (board, cards, groups, modes, tokens)        */
  /* ------------------------------------------------------------------ */

  function attach(dataApi) {
    if (!dataApi || data === dataApi) return;
    data = dataApi;
    snapshot = {
      tokens: data.TOKENS.map(function (x) { return x.name; }),
      groups: {},
      special: {},
      spaces: data.BOARD.map(function (s) { return [s.name, s.short, s.desc]; }),
      cardBacks: {},
      cards: {},
      modes: {}
    };
    Object.keys(data.GROUPS).forEach(function (k) { snapshot.groups[k] = data.GROUPS[k].name; });
    Object.keys(data.SPECIAL_GROUPS).forEach(function (k) { snapshot.special[k] = data.SPECIAL_GROUPS[k].name; });
    Object.keys(data.CARD_BACKS).forEach(function (k) { snapshot.cardBacks[k] = [data.CARD_BACKS[k].name, data.CARD_BACKS[k].kicker]; });
    data.CHANCE_CARDS.concat(data.CHEST_CARDS).forEach(function (c) { snapshot.cards[c.id] = [c.title, c.text]; });
    data.MODES.forEach(function (m) { snapshot.modes[m.id] = [m.name, m.tag, m.desc]; });
    applyDataLang();
  }

  function applyDataLang() {
    if (!data || !snapshot) return;
    const d = packs[lang] && packs[lang].data;
    data.TOKENS.forEach(function (tk, i) {
      tk.name = (d && d.tokens && d.tokens[i]) || snapshot.tokens[i];
    });
    Object.keys(data.GROUPS).forEach(function (k) {
      data.GROUPS[k].name = (d && d.groups && d.groups[k]) || snapshot.groups[k];
    });
    Object.keys(data.SPECIAL_GROUPS).forEach(function (k) {
      data.SPECIAL_GROUPS[k].name = (d && d.special && d.special[k]) || snapshot.special[k];
    });
    data.BOARD.forEach(function (s, i) {
      const o = d && d.spaces && d.spaces[i];
      s.name = (o && o[0]) || snapshot.spaces[i][0];
      s.short = (o && o[1]) || snapshot.spaces[i][1];
      s.desc = (o && o[2]) || snapshot.spaces[i][2];
    });
    Object.keys(data.CARD_BACKS).forEach(function (k) {
      const o = d && d.cardBacks && d.cardBacks[k];
      data.CARD_BACKS[k].name = (o && o[0]) || snapshot.cardBacks[k][0];
      data.CARD_BACKS[k].kicker = (o && o[1]) || snapshot.cardBacks[k][1];
    });
    data.CHANCE_CARDS.concat(data.CHEST_CARDS).forEach(function (c) {
      const o = d && d.cards && d.cards[c.id];
      c.title = (o && o[0]) || snapshot.cards[c.id][0];
      c.text = (o && o[1]) || snapshot.cards[c.id][1];
    });
    data.MODES.forEach(function (m) {
      const o = d && d.modes && d.modes[m.id];
      m.name = (o && o[0]) || snapshot.modes[m.id][0];
      m.tag = (o && o[1]) || snapshot.modes[m.id][1];
      m.desc = (o && o[2]) || snapshot.modes[m.id][2];
    });
    data.DECK_NAMES.chance = data.CARD_BACKS.chance.name;
    data.DECK_NAMES.chest = data.CARD_BACKS.chest.name;
  }

  /* ------------------------------------------------------------------ */
  /* Static DOM translation                                              */
  /* ------------------------------------------------------------------ */

  function applyStatic(scope) {
    const el = scope || (typeof document !== 'undefined' ? document : null);
    if (!el || !el.querySelectorAll) return;
    el.querySelectorAll('[data-i18n]').forEach(function (node) { node.textContent = t(node.getAttribute('data-i18n')); });
    el.querySelectorAll('[data-i18n-html]').forEach(function (node) { node.innerHTML = t(node.getAttribute('data-i18n-html')); });
    ['title', 'aria-label', 'placeholder', 'alt', 'content'].forEach(function (attr) {
      el.querySelectorAll('[data-i18n-' + attr + ']').forEach(function (node) {
        node.setAttribute(attr, t(node.getAttribute('data-i18n-' + attr)));
      });
    });
  }

  function setLang(code, opts) {
    opts = opts || {};
    lang = normalize(code);
    try { if (root.localStorage) root.localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('lang', lang);
      document.documentElement.setAttribute('dir', LANGS[lang].dir);
    }
    applyDataLang();
    if (!opts.silent) {
      listeners.forEach(function (fn) { try { fn(lang); } catch (e) { /* a listener must never break switching */ } });
    }
    return lang;
  }

  function register(code, pack) {
    code = String(code || '').toLowerCase().slice(0, 2);
    if (!LANGS[code] || !pack) return;
    packs[code] = { ui: pack.ui || {}, data: pack.data || null };
    if (code === lang) applyDataLang();
  }

  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  function has(code, key) {
    code = normalize(code);
    return !!(packs[code] && packs[code].ui && Object.prototype.hasOwnProperty.call(packs[code].ui, key));
  }

  lang = detectLang();

  const api = {
    LANGS: LANGS,
    LANG_KEY: LANG_KEY,
    attach: attach,
    register: register,
    onChange: onChange,
    setLang: setLang,
    getLang: function () { return lang; },
    normalize: normalize,
    dir: function (code) { return LANGS[normalize(code || lang)].dir; },
    info: function (code) { return LANGS[normalize(code || lang)]; },
    t: t,
    applyStatic: applyStatic,
    has: has,
    dict: function (code) { const c = normalize(code); return (packs[c] && packs[c].ui) || {}; },
    dataPack: function (code) { const c = normalize(code); return (packs[c] && packs[c].data) || null; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MonopolyI18n = api;
})(typeof window !== 'undefined' ? window : globalThis);
