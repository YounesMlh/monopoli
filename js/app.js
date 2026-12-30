/* Monopoly — application controller: screens, rendering, modals, actions, autosave */
(function () {
  'use strict';

  const D = window.MonopolyData;
  const E = window.MonopolyEngine;
  const FX = window.MonopolyFX;
  const Sound = FX.Sound;

  const SAVE_KEY = 'monopoly.save.v2';
  const SETTINGS_KEY = 'monopoly.settings.v1';
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  const wait = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };
  const money = function (n) { return E.formatMoney(n); };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function storageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Application state                                                   */
  /* ------------------------------------------------------------------ */

  let state = null;
  let busy = false;
  let soundOn = true;
  let savedModeId = 'rounds:20';
  let boardSig = '';
  let lastLogId = -1;
  let lastActiveId = -1;
  let lastScreen = '';

  const ui = {
    screen: 'menu',
    setup: null,
    modal: null,
    resultsDismissed: false,
    suppressAutoModal: false,
    logCollapsed: false,
    installPrompt: null,
    confirm: null
  };

  const LOG_ICONS = {
    start: '🏁', turn: '🎯', roll: '🎲', land: '📍', buy: '🏷️', pass: '🙅', rent: '💸',
    fee: '🧾', money: '💰', card: '🃏', jail: '🚔', build: '🏠', trade: '🤝',
    danger: '⚠️', bankrupt: '💀', win: '🏆', info: '✨'
  };

  const CORNER_META = {
    go: { name: 'GO', sub: 'Collect $200', icon: '➤' },
    jail: { name: 'In Jail', sub: 'Just visiting', icon: '🔒' },
    parking: { name: 'Free Parking', sub: 'Rest stop', icon: '🅿️' },
    gotojail: { name: 'Go to Jail', sub: 'Do not pass GO', icon: '🚨' }
  };

  function groupColor(groupId) {
    if (D.GROUPS[groupId]) return D.GROUPS[groupId].color;
    if (D.SPECIAL_GROUPS[groupId]) return D.SPECIAL_GROUPS[groupId].color;
    return '#b9a98a';
  }

  function playerOf(id) {
    if (!state) return null;
    return state.players[id] || null;
  }

  function completeSettings() {
    const base = { sound: true, modeId: 'rounds:20' };
    try {
      const raw = JSON.parse(storageGet(SETTINGS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        if (raw.sound === false) base.sound = false;
        if (raw.modeId && D.modeById(raw.modeId).id === raw.modeId) base.modeId = raw.modeId;
      }
    } catch (e) { /* ignore */ }
    return base;
  }

  function saveSettings() {
    storageSet(SETTINGS_KEY, JSON.stringify({ sound: soundOn, modeId: savedModeId }));
  }

  /* ------------------------------------------------------------------ */
  /* Toasts & sound UI                                                   */
  /* ------------------------------------------------------------------ */

  function toast(message, type) {
    const root = $('#toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = message;
    root.appendChild(el);
    while (root.children.length > 3) root.removeChild(root.firstChild);
    setTimeout(function () {
      el.classList.add('leaving');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 2900);
  }

  function updateSoundUI() {
    $$('[data-action="toggle-sound"]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
      const label = btn.querySelector('.sound-on-label');
      if (label) label.textContent = soundOn ? '🔊 Sound on' : '🔇 Sound off';
      else if (btn.classList.contains('icon-btn')) btn.textContent = soundOn ? '🔊' : '🔇';
      btn.title = soundOn ? 'Sound on — tap to mute' : 'Sound off — tap to unmute';
      btn.setAttribute('aria-label', btn.title);
    });
  }

  function toggleSound() {
    soundOn = !soundOn;
    Sound.setEnabled(soundOn);
    saveSettings();
    updateSoundUI();
    if (ui.modal && ui.modal.type === 'menu') renderModal();
    if (soundOn) { Sound.unlock(); Sound.play('click'); }
    toast(soundOn ? 'Sound on 🔊' : 'Sound off 🔇');
  }

  /* ------------------------------------------------------------------ */
  /* Persistence                                                         */
  /* ------------------------------------------------------------------ */

  let memorySave = null;

  function saveGame() {
    if (!state || busy) return;
    const json = E.serialize(state);
    memorySave = json;
    storageSet(SAVE_KEY, json);
  }

  function readSaveRaw() {
    const raw = storageGet(SAVE_KEY);
    return raw || memorySave;
  }

  function peekSave() {
    const raw = readSaveRaw();
    if (!raw) return null;
    try {
      const s = JSON.parse(raw);
      if (!s || s.version !== E.SAVE_VERSION || !Array.isArray(s.players) || s.players.length < 2) return null;
      return s;
    } catch (e) { return null; }
  }

  function loadSavedGame() {
    const raw = readSaveRaw();
    if (!raw) return null;
    const loaded = E.deserialize(raw);
    if (!loaded) { storageRemove(SAVE_KEY); memorySave = null; return null; }
    return loaded;
  }

  /* ------------------------------------------------------------------ */
  /* Screen routing                                                      */
  /* ------------------------------------------------------------------ */

  function showScreen(name) {
    ui.screen = name;
    lastScreen = name;
    ['menu', 'setup', 'game'].forEach(function (s) {
      const el = $('#screen-' + s);
      if (el) el.hidden = s !== name;
    });
    document.body.setAttribute('data-screen', name);
    if (name !== 'game') {
      if (busy) setBusy(false);
      ui.modal = null;
      renderModal();
    }
    window.scrollTo(0, 0);
    if (name === 'menu') updateMenu();
    if (name === 'setup') renderSetup();
    if (name === 'game') { renderGame(); renderModal(); }
  }

  function updateMenu() {
    const saved = peekSave();
    const btn = $('#btn-continue');
    const meta = $('#continue-meta');
    const active = saved && saved.phase !== 'gameover';
    if (btn) btn.hidden = !active;
    if (meta && active) {
      const mode = D.modeById(saved.settings && saved.settings.modeId);
      const alive = saved.players.filter(function (p) { return !p.bankrupt; }).length;
      meta.textContent = mode.name + ' · Round ' + saved.round + ' · ' + alive + ' player' + (alive === 1 ? '' : 's');
    }
    const newBtn = $('#btn-new');
    if (newBtn) {
      const sub = newBtn.querySelector('.btn-sub');
      if (sub) sub.textContent = active ? 'Starting fresh replaces your saved game' : '2–12 players · pass & play';
    }
    const installBtn = $('#btn-install');
    if (installBtn) installBtn.hidden = !ui.installPrompt;
  }

  /* ------------------------------------------------------------------ */
  /* Setup screen                                                        */
  /* ------------------------------------------------------------------ */

  function defaultSetup() {
    return {
      players: [
        { name: '', token: D.TOKENS[0].icon, color: D.PLAYER_COLORS[0] },
        { name: '', token: D.TOKENS[1].icon, color: D.PLAYER_COLORS[1] }
      ],
      modeId: savedModeId || 'rounds:20',
      picking: -1
    };
  }

  function nextFreeToken(players) {
    const used = {};
    players.forEach(function (p) { used[p.token] = true; });
    const free = D.TOKENS.find(function (t) { return !used[t.icon]; });
    return free ? free.icon : D.TOKENS[0].icon;
  }

  function tokenPickerHtml(index) {
    const current = ui.setup.players[index];
    const usedByOthers = {};
    ui.setup.players.forEach(function (p, i) { if (i !== index) usedByOthers[p.token] = true; });
    return '<div class="token-picker" style="--pcolor:' + current.color + '">' +
      '<div class="token-picker-label">Pick a token for Player ' + (index + 1) + '</div>' +
      '<div class="token-grid">' +
      D.TOKENS.map(function (t) {
        const taken = !!usedByOthers[t.icon];
        return '<button type="button" class="token-option' + (current.token === t.icon ? ' selected' : '') + '"' +
          ' data-action="setup-token-pick" data-index="' + index + '" data-token="' + esc(t.icon) + '"' +
          ' title="' + esc(t.name) + '" aria-label="' + esc(t.name) + '"' + (taken ? ' disabled' : '') + '>' + t.icon + '</button>';
      }).join('') +
      '</div></div>';
  }

  function renderSetup() {
    if (!ui.setup) ui.setup = defaultSetup();
    const setup = ui.setup;
    const players = setup.players;
    const n = players.length;

    const badge = $('#player-count-badge');
    if (badge) badge.textContent = String(n);
    const addBtn = $('#btn-add-player');
    if (addBtn) {
      addBtn.disabled = n >= D.MAX_PLAYERS;
      addBtn.textContent = n >= D.MAX_PLAYERS ? 'Player limit reached (12)' : '+ Add player';
    }

    const listEl = $('#setup-players');
    if (listEl) {
      listEl.innerHTML = players.map(function (p, i) {
        const open = setup.picking === i;
        return '<div class="player-row" style="--pcolor:' + p.color + '">' +
          '<button type="button" class="token-btn" style="--pcolor:' + p.color + '" data-action="setup-token-toggle" data-index="' + i + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-label="Change token for player ' + (i + 1) + '">' +
            '<span class="token-circle">' + p.token + '</span><span class="token-caret">Token ▾</span>' +
          '</button>' +
          '<input class="player-name" type="text" maxlength="18" autocomplete="off" autocapitalize="words" spellcheck="false"' +
            ' data-setup-name="' + i + '" value="' + esc(p.name) + '" placeholder="Player ' + (i + 1) + '" aria-label="Player ' + (i + 1) + ' name">' +
          '<button type="button" class="remove-player" data-action="setup-remove" data-index="' + i + '" aria-label="Remove player ' + (i + 1) + '"' + (n <= D.MIN_PLAYERS ? ' disabled' : '') + '>✕</button>' +
          (open ? tokenPickerHtml(i) : '') +
        '</div>';
      }).join('');
    }

    const hint = $('#setup-hint');
    if (hint) {
      hint.textContent = setup.picking >= 0
        ? 'Choose any available token below. Tokens must be unique.'
        : 'Tip: tap the token button to change a player’s token. Names are optional — we’ll name them for you.';
    }

    const modesEl = $('#mode-options');
    if (modesEl) {
      modesEl.innerHTML = D.MODES.map(function (m) {
        const sel = m.id === setup.modeId;
        return '<button type="button" class="mode-option' + (sel ? ' selected' : '') + '" role="radio" aria-checked="' + (sel ? 'true' : 'false') + '" data-action="mode-pick" data-mode="' + m.id + '">' +
          '<span class="mode-radio" aria-hidden="true"></span>' +
          '<span class="mode-tag">' + esc(m.tag) + '</span>' +
          '<span class="mode-name">' + esc(m.name) + '</span>' +
          '<span class="mode-desc">' + esc(m.desc) + '</span>' +
        '</button>';
      }).join('');
    }

    const mode = D.modeById(setup.modeId);
    const sub = $('#setup-start-sub');
    if (sub) sub.textContent = n + ' player' + (n === 1 ? '' : 's') + ' · ' + mode.name + ' · ' + mode.tag.toLowerCase();
  }

  function setupAddPlayer() {
    const setup = ui.setup;
    if (setup.players.length >= D.MAX_PLAYERS) return;
    const i = setup.players.length;
    setup.players.push({ name: '', token: nextFreeToken(setup.players), color: D.PLAYER_COLORS[i % D.PLAYER_COLORS.length] });
    setup.picking = -1;
    renderSetup();
    const inputs = $$('[data-setup-name]');
    if (inputs[i]) inputs[i].focus();
    Sound.play('click');
  }

  function setupRemovePlayer(index) {
    const setup = ui.setup;
    if (setup.players.length <= D.MIN_PLAYERS) return;
    setup.players.splice(index, 1);
    setup.picking = -1;
    renderSetup();
    Sound.play('click');
  }

  function setupToggleToken(index) {
    ui.setup.picking = ui.setup.picking === index ? -1 : index;
    renderSetup();
  }

  function setupPickToken(index, token) {
    const setup = ui.setup;
    if (!D.TOKENS.some(function (t) { return t.icon === token; })) return;
    const taken = setup.players.some(function (p, i) { return i !== index && p.token === token; });
    if (taken) return;
    setup.players[index].token = token;
    setup.picking = -1;
    renderSetup();
    Sound.play('click');
  }

  function setupStart() {
    const setup = ui.setup;
    if (!setup || setup.players.length < D.MIN_PLAYERS) {
      toast('Add at least ' + D.MIN_PLAYERS + ' players to start.', 'error');
      return;
    }
    // Guarantee unique tokens even if the model was modified unexpectedly.
    const used = {};
    setup.players.forEach(function (p, i) {
      if (!p.token || used[p.token]) p.token = nextFreeToken(setup.players.slice(0, i));
      used[p.token] = true;
    });
    const activeSave = peekSave();
    if (activeSave && activeSave.phase !== 'gameover') {
      ui.modal = {
        type: 'confirm',
        tone: 'danger',
        icon: '🏁',
        title: 'Replace your current game?',
        message: 'You have a game in progress (Round ' + activeSave.round + ', ' + activeSave.players.length + ' players). Starting a new game will overwrite it.',
        confirmLabel: 'Start new game',
        cancelLabel: 'Keep my game',
        onConfirm: function () { ui.modal = null; launchNewGame(); }
      };
      renderModal();
      return;
    }
    launchNewGame();
  }

  function launchNewGame() {
    const setup = ui.setup;
    if (!setup) return;
    const players = setup.players.map(function (p, i) {
      return {
        name: (String(p.name || '').trim().slice(0, 18)) || ('Player ' + (i + 1)),
        token: p.token,
        color: p.color
      };
    });
    try {
      state = E.createGame({ players: players, modeId: setup.modeId });
    } catch (err) {
      toast(err.message || 'Could not start the game.', 'error');
      return;
    }
    savedModeId = setup.modeId;
    saveSettings();
    ui.modal = null;
    ui.resultsDismissed = false;
    ui.logCollapsed = false;
    ui.setup = null;
    busy = false;
    boardSig = '';
    lastLogId = -1;
    lastActiveId = -1;
    setBusy(false);
    saveGame();
    showScreen('game');
    Sound.play('turn');
    toast('Round 1 — ' + state.players[state.active].name + ' starts!', 'success');
  }

  /* ------------------------------------------------------------------ */
  /* Board rendering                                                     */
  /* ------------------------------------------------------------------ */

  const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

  function spacePos(i) {
    if (i <= 10) return { r: 11, c: 11 - i };
    if (i <= 20) return { r: 11 - (i - 10), c: 1 };
    if (i <= 30) return { r: 1, c: 1 + (i - 20) };
    return { r: 1 + (i - 30), c: 11 };
  }

  function updateBoardUnit() {
    const boardEl = $('#board');
    if (!boardEl) return;
    const w = boardEl.clientWidth;
    if (!w) return;
    boardEl.style.setProperty('--u', (w / 11.15).toFixed(2) + 'px');
  }

  function fitClass(text) {
    const words = String(text || '').split(/\s+/);
    let longest = 0;
    for (let k = 0; k < words.length; k++) longest = Math.max(longest, words[k].length);
    if (longest >= 12) return ' name-xlong';
    if (longest >= 10) return ' name-long';
    return '';
  }

  function spaceHtml(i) {
    const s = D.BOARD[i];
    const pos = spacePos(i);
    const own = state.owned[i];
    const owner = own ? playerOf(own.owner) : null;
    const cur = state.phase === 'gameover' ? null : E.currentPlayer(state);
    const classes = ['space'];
    const styles = ['grid-row:' + pos.r, 'grid-column:' + pos.c];
    let aria = s.name;
    let inner = '';

    if (s.type === 'go' || s.type === 'jail' || s.type === 'parking' || s.type === 'gotojail') {
      const meta = CORNER_META[s.type];
      classes.push('space-corner', 'space-' + s.type);
      inner = '<div class="space-body"><span class="corner-icon" aria-hidden="true">' + meta.icon + '</span>' +
        '<span class="corner-name">' + esc(meta.name) + '</span><span class="corner-sub">' + esc(meta.sub) + '</span></div>';
    } else if (s.type === 'property') {
      classes.push('space-property');
      styles.push('--gcolor:' + D.GROUPS[s.group].color);
      inner = '<span class="space-band" aria-hidden="true"></span>' +
        '<div class="space-body"><span class="space-name' + fitClass(s.short) + '">' + esc(s.short) + '</span>' +
        '<span class="space-price">' + money(s.price) + '</span></div>';
    } else if (s.type === 'transport' || s.type === 'utility') {
      classes.push('space-special', 'space-' + s.type);
      styles.push('--gcolor:' + groupColor(s.group));
      inner = '<span class="space-band" aria-hidden="true"></span>' +
        '<div class="space-body"><span class="space-icon" aria-hidden="true">' + esc(s.icon) + '</span>' +
        '<span class="space-name' + fitClass(s.short) + '">' + esc(s.short) + '</span><span class="space-price">' + money(s.price) + '</span></div>';
    } else {
      classes.push('space-special', 'space-' + s.type);
      const sub = s.type === 'tax' ? money(s.amount) : 'Draw';
      const icon = s.icon;
      inner = '<span class="space-band" aria-hidden="true"></span>' +
        '<div class="space-body"><span class="space-icon" aria-hidden="true">' + icon + '</span>' +
        '<span class="space-name' + fitClass(s.short) + '">' + esc(s.short) + '</span><span class="space-sub">' + esc(sub) + '</span></div>';
    }

    if (own && owner) {
      classes.push('owned');
      if (own.mortgaged) classes.push('mortgaged');
      styles.push('--owner-color:' + owner.color);
      aria += ', owned by ' + owner.name + (own.mortgaged ? ', mortgaged' : '');
      if (s.type === 'property' && own.houses > 0) {
        aria += ', ' + (own.houses === 5 ? 'hotel' : own.houses + ' house' + (own.houses > 1 ? 's' : ''));
        inner += '<div class="space-buildings" aria-hidden="true">' +
          (own.houses === 5 ? '<span class="hotel-star">★</span>' : new Array(own.houses + 1).join('<span class="hab-dot"></span>')) +
          '</div>';
      }
      inner += '<span class="space-owner" aria-hidden="true"></span>';
    }

    const here = state.players.filter(function (p) { return !p.bankrupt && p.pos === i; });
    if (here.length) {
      const tokenDensity = here.length > 8 ? ' crowded' : (here.length > 4 ? ' many' : '');
      inner += '<div class="space-tokens' + tokenDensity + '" aria-hidden="true">' + here.map(function (p) {
        const active = cur && p.id === cur.id;
        return '<span class="token' + (active ? ' active' : '') + '" style="--pcolor:' + p.color + '">' + p.token + '</span>';
      }).join('') + '</div>';
    }

    if (cur && cur.pos === i) {
      classes.push('active-space');
      styles.push('--pcolor:' + cur.color);
    }

    return '<button type="button" class="' + classes.join(' ') + '" style="' + styles.join(';') + '"' +
      ' data-action="space-click" data-space="' + i + '" aria-label="' + esc(aria) + '">' + inner + '</button>';
  }

  function computeBoardSig() {
    const parts = [state.active, state.phase];
    state.players.forEach(function (p) {
      parts.push(p.id + ':' + p.pos + ':' + (p.bankrupt ? 1 : 0) + ':' + p.token + ':' + p.color + ':' + p.name);
    });
    Object.keys(state.owned).sort(function (a, b) { return a - b; }).forEach(function (id) {
      const o = state.owned[id];
      parts.push(id + ':' + o.owner + ':' + o.houses + ':' + (o.mortgaged ? 1 : 0));
    });
    return parts.join('|');
  }

  function boardHtml() {
    let html = '';
    for (let i = 0; i < D.BOARD_SIZE; i++) html += spaceHtml(i);
    let status = '';
    if (state.phase === 'gameover' && state.result) {
      const names = state.result.winnerIds.map(function (id) { return playerOf(id) ? playerOf(id).name : ''; }).join(' & ');
      status = '<div class="center-status" style="--pcolor:#c8102e"><span class="cs-token" aria-hidden="true">🏆</span><span class="cs-dot"></span><span>' + esc(names) + ' wins!</span></div>';
    } else {
      const cur = E.currentPlayer(state);
      if (cur) {
        status = '<div class="center-status" style="--pcolor:' + cur.color + '"><span class="cs-token" aria-hidden="true">' + cur.token + '</span>' +
          '<span class="cs-dot"></span><span>' + esc(cur.name) + '’s turn</span></div>';
      }
    }
    html += '<div class="board-center" aria-hidden="true">' +
      '<div class="center-rays"></div>' +
      '<div class="center-ribbon"><span>MONOPOLY</span></div>' +
      '<div class="center-sub">PROPERTY TRADING GAME</div>' +
      '<div class="center-skyline"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
      status + '</div>';
    return html;
  }

  function renderBoard(force) {
    const boardEl = $('#board');
    if (!boardEl) return;
    const sig = computeBoardSig();
    if (force || sig !== boardSig) {
      boardSig = sig;
      boardEl.innerHTML = boardHtml();
      updateBoardUnit();
    }
  }

  function pulseTile(index) {
    const boardEl = $('#board');
    if (!boardEl) return;
    const tile = boardEl.querySelector('.space[data-space="' + index + '"]');
    if (!tile) return;
    tile.classList.add('pulse');
    setTimeout(function () { if (tile && tile.classList) tile.classList.remove('pulse'); }, 900);
  }

  /* ------------------------------------------------------------------ */
  /* Crew panel                                                          */
  /* ------------------------------------------------------------------ */

  function renderCrew() {
    const el = $('#crew-list');
    if (!el) return;
    const cur = state.phase === 'gameover' ? null : E.currentPlayer(state);
    const note = $('#alive-count');
    if (note) note.textContent = E.alivePlayers(state).length + ' in play';
    el.innerHTML = state.players.map(function (p) {
      const isCur = !!(cur && cur.id === p.id);
      const props = p.bankrupt ? [] : E.ownedBy(state, p.id);
      let status = 'Waiting';
      if (p.bankrupt) status = '💀 Bankrupt';
      else if (isCur) status = p.inJail ? '🚔 In Jail — turn' : '🎯 Active turn';
      else if (p.inJail) status = '🚔 In Jail';
      const pips = props.map(function (id) {
        const s = D.getSpace(id);
        const own = state.owned[id];
        let cls = 'prop-pip';
        if (own.mortgaged) cls += ' mortgaged';
        if (s.type === 'property' && E.ownsGroup(state, p.id, s.group)) cls += ' group-complete';
        return '<span class="' + cls + '" style="--c:' + groupColor(s.group) + '" title="' + esc(s.name) + '"></span>';
      }).join('');
      const metaRight = props.length
        ? '<span class="crew-props" aria-label="' + props.length + ' propert' + (props.length === 1 ? 'y' : 'ies') + '">' + pips + '</span>'
        : '<span class="crew-no-props">' + (p.bankrupt ? 'out' : 'no property') + '</span>';
      return '<div class="crew-card' + (isCur ? ' current' : '') + (p.bankrupt ? ' bankrupt' : '') + '" style="--pcolor:' + p.color + '" data-player="' + p.id + '">' +
        '<div class="crew-top">' +
          '<span class="crew-token" aria-hidden="true">' + p.token + '</span>' +
          '<div class="crew-id"><span class="crew-name">' + esc(p.name) + '</span>' +
          '<span class="crew-status' + (p.inJail && !p.bankrupt ? ' jail' : '') + '">' + status + '</span></div>' +
          '<span class="crew-cash">' + (p.bankrupt ? '—' : money(p.cash)) + '</span>' +
        '</div>' +
        '<div class="crew-meta"><span>Net <strong>' + (p.bankrupt ? '—' : money(E.netWorth(state, p.id))) + '</strong></span>' + metaRight + '</div>' +
      '</div>';
    }).join('');

    if (cur && cur.id !== lastActiveId) {
      const card = el.querySelector('[data-player="' + cur.id + '"]');
      if (card && card.scrollIntoView) {
        try { card.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ }
      }
    }
    lastActiveId = cur ? cur.id : -1;
  }

  /* ------------------------------------------------------------------ */
  /* Turn console                                                        */
  /* ------------------------------------------------------------------ */

  function dieHtml(value, idx) {
    const pips = PIPS[value] || [];
    let cells = '';
    for (let c = 1; c <= 9; c++) cells += '<i class="' + (pips.indexOf(c) >= 0 ? 'pip' : '') + '"></i>';
    return '<div class="die" data-die="' + idx + '" role="img" aria-label="Die showing ' + value + '">' + cells + '</div>';
  }

  function gameOverConsoleHtml() {
    const r = state.result || { winnerIds: [], winningWorth: 0, round: state.round };
    const winners = (r.winnerIds || []).map(function (id) { return playerOf(id); }).filter(Boolean);
    const names = winners.map(function (w) { return w.name; }).join(' & ') || 'Nobody';
    const rounds = r.round || state.round;
    return '<div class="turn-head" style="--pcolor:#ffd166">' +
        '<div class="turn-avatar" aria-hidden="true">🏆</div>' +
        '<div class="turn-who"><span class="turn-kicker">Game over</span>' +
        '<div class="turn-name">' + esc(names) + (winners.length > 1 ? ' share the crown' : ' wins!') + '</div></div>' +
        '<div class="turn-cash"><span>NET WORTH</span><strong>' + money(r.winningWorth || 0) + '</strong></div>' +
      '</div>' +
      '<div class="prompt">The dust has settled after <strong>' + rounds + ' round' + (rounds === 1 ? '' : 's') + '</strong>. Count the cash, houses and properties.</div>' +
      '<div class="turn-actions">' +
        '<button type="button" class="btn btn-primary turn-primary" data-action="view-results">View final results</button>' +
        '<div class="action-row">' +
          '<button type="button" class="btn btn-secondary btn-lg" data-action="rematch">Rematch same players</button>' +
          '<button type="button" class="btn btn-ghost btn-lg" data-action="menu-new-game">New players</button>' +
        '</div>' +
      '</div>';
  }

  function renderConsole() {
    const el = $('#turn-console');
    if (!el) return;
    if (state.phase === 'gameover') {
      el.innerHTML = gameOverConsoleHtml();
      return;
    }
    const p = E.currentPlayer(state);
    if (!p) { el.innerHTML = ''; return; }

    const canManage = state.phase === 'roll' || state.phase === 'action';
    const canTrade = canManage && !state.pendingCard && !state.pendingTrade && E.alivePlayers(state).length > 1;
    const kicker = (p.inJail ? 'In Jail · ' : '') + 'Round ' + state.round + (state.settings.modeType === 'rounds' ? ' of ' + state.settings.maxRounds : '');

    /* --- dice row --- */
    let diceHtml, totalText, noteText, noteCls = '';
    if (state.dice) {
      diceHtml = dieHtml(state.dice[0], 0) + dieHtml(state.dice[1], 1);
      totalText = (state.dice[0] + state.dice[1]) + ' total';
    } else {
      diceHtml = '<div class="die die-empty" data-die="0" aria-hidden="true">?</div><div class="die die-empty" data-die="1" aria-hidden="true">?</div>';
      totalText = p.inJail ? 'In Jail' : 'Your roll';
    }
    if (p.inJail && state.phase === 'roll') {
      noteText = p.jailTurns >= 2
        ? 'Third attempt: roll doubles, or pay the ' + money(state.settings.jailFine) + ' fine and move.'
        : 'Roll doubles to break out (attempt ' + (p.jailTurns + 1) + ' of 3).';
    } else if (state.phase === 'roll' && state.turn.doubles) {
      noteText = state.doublesCount >= 2 ? 'Doubles again — but a third in a row means Jail!' : 'Doubles! Roll again.';
      noteCls = 'doubles';
    } else if (state.dice) {
      const dbl = state.dice[0] === state.dice[1];
      noteText = dbl ? 'Doubles rolled.' : 'Move ' + (state.dice[0] + state.dice[1]) + ' spaces around the board.';
    } else {
      noteText = 'Roll two dice and make your move.';
    }

    /* --- prompt & actions per phase --- */
    let prompt = '';
    let body = '';
    const space = D.getSpace(p.pos);

    if (state.pendingCard) {
      prompt = 'A card is waiting — resolve it to continue your turn.';
    } else if (state.pendingTrade) {
      const partner = playerOf(state.pendingTrade.toId);
      prompt = 'Waiting for <strong>' + esc(partner ? partner.name : 'your partner') + '</strong> to answer the trade offer.';
      body = '<button type="button" class="btn btn-primary turn-primary" data-action="view-offer">View trade offer</button>';
    } else if (state.phase === 'buy' && state.pendingBuy) {
      const s = D.getSpace(state.pendingBuy.spaceId);
      const gcolor = groupColor(s.group);
      const gname = D.getSpaceTypeLabel(s);
      let rentText = 'Rent 4× dice (10× with both utilities)';
      if (s.type === 'property') rentText = 'Base rent ' + money(s.rent[0]);
      else if (s.type === 'transport') rentText = 'Rent ' + money(25) + '–' + money(200);
      const canAfford = p.cash >= s.price;
      prompt = '<strong>' + esc(p.name) + '</strong>, <span class="prompt-gold">' + esc(s.name) + '</span> is up for sale. Buy it or pass?';
      body = '<div class="buy-card" style="--gcolor:' + gcolor + '">' +
          '<span class="buy-band" aria-hidden="true"></span>' +
          '<div class="buy-info"><div class="buy-group">' + esc(gname) + '</div>' +
          '<div class="buy-name">' + esc(s.name) + '</div>' +
          '<div class="buy-stats"><span>Price <b>' + money(s.price) + '</b></span><span>' + rentText + '</span>' +
          '<span>You have <b>' + money(p.cash) + '</b></span></div></div>' +
        '</div>' +
        '<div class="action-row">' +
          '<button type="button" class="btn btn-primary btn-lg" data-action="buy-property" data-autofocus' + (canAfford ? '' : ' disabled') + '>Buy for ' + money(s.price) + '</button>' +
          '<button type="button" class="btn btn-ghost btn-lg" data-action="pass-buy">Pass</button>' +
        '</div>';
    } else if (state.phase === 'debt' && state.pendingDebt) {
      const debt = state.pendingDebt;
      const canPay = p.cash >= debt.amount;
      prompt = '<span class="prompt-warn">' + esc(p.name) + '</span> owes <strong>' + money(debt.amount) + '</strong> — ' + esc(debt.reason) + '.';
      body = '<div class="action-row">' +
          '<button type="button" class="btn btn-primary btn-lg" data-action="debt-pay"' + (canPay ? '' : ' disabled') + '>Pay ' + money(debt.amount) + '</button>' +
          '<button type="button" class="btn btn-secondary btn-lg" data-action="debt-manage">Manage assets</button>' +
        '</div>';
    } else if (state.phase === 'roll') {
      if (p.inJail) {
        const fine = state.settings.jailFine;
        const canFine = p.cash >= fine;
        prompt = '<strong>' + esc(p.name) + '</strong> is in <span class="prompt-gold">Jail</span>. Roll doubles to escape, pay the fine, or use a Get Out of Jail Free card.';
        body = '<button type="button" class="btn btn-primary turn-primary" data-action="roll-dice" data-autofocus>Roll for doubles <span aria-hidden="true">🎲</span></button>' +
          '<div class="action-row">' +
            '<button type="button" class="btn btn-ghost" data-action="pay-jail-fine"' + (canFine ? '' : ' disabled') + ' title="Pay ' + money(fine) + ' to leave Jail">Pay ' + money(fine) + ' fine</button>' +
            '<button type="button" class="btn btn-ghost" data-action="use-jail-card"' + (p.jailCards > 0 ? '' : ' disabled') + '>Use card' + (p.jailCards > 0 ? ' (' + p.jailCards + ')' : '') + '</button>' +
          '</div>';
      } else {
        const again = !!state.turn.doubles;
        prompt = again
          ? '<strong>Doubles!</strong> Roll again — just don’t make it three in a row.'
          : (state.lastRollTotal ? 'Roll again to keep moving.' : '<strong>' + esc(p.name) + '</strong>, roll the dice to move around the board.');
        body = '<button type="button" class="btn btn-primary turn-primary" data-action="roll-dice" data-autofocus>' +
          (again || state.lastRollTotal ? 'Roll again' : 'Roll dice') + ' <span aria-hidden="true">🎲</span></button>';
      }
    } else {
      // action phase
      if (p.inJail && state.lastRollTotal === 0) {
        prompt = 'Sent straight to <span class="prompt-gold">Jail</span>. Your turn is over.';
      } else if (p.inJail) {
        prompt = 'No doubles — <strong>' + esc(p.name) + '</strong> stays in Jail this turn.';
      } else {
        prompt = space && space.type === 'go'
          ? 'Resting at <strong>GO</strong>. Manage assets, trade, or end your turn.'
          : 'Build houses, propose a trade — or end your turn when ready.';
      }
      body = '<button type="button" class="btn btn-primary turn-primary" data-action="end-turn" data-autofocus>End turn <span aria-hidden="true">→</span></button>';
    }

    const tools = '<div class="turn-tools">' +
      '<button type="button" class="tool-btn" data-action="open-manage"' + (canManage ? '' : ' disabled') + '>🏠 Manage assets</button>' +
      '<button type="button" class="tool-btn" data-action="open-trade"' + (canTrade ? '' : ' disabled') + '>🤝 Propose trade</button>' +
      '</div>';

    el.innerHTML =
      '<div class="turn-head" style="--pcolor:' + p.color + '">' +
        '<div class="turn-avatar" aria-hidden="true">' + p.token + '</div>' +
        '<div class="turn-who"><span class="turn-kicker">' + esc(kicker) + '</span><div class="turn-name">' + esc(p.name) + '</div></div>' +
        '<div class="turn-cash"><span>CASH</span><strong>' + money(p.cash) + '</strong></div>' +
      '</div>' +
      '<div class="prompt">' + prompt + '</div>' +
      '<div class="dice-row">' +
        '<div class="dice" id="dice" aria-live="off">' + diceHtml + '</div>' +
        '<div class="dice-meta"><div class="dice-total">' + totalText + '</div>' +
        '<div class="dice-note ' + noteCls + '">' + noteText + '</div></div>' +
      '</div>' +
      '<div class="turn-actions">' + body + '</div>' +
      tools;
  }

  /* ------------------------------------------------------------------ */
  /* Activity log & full game render                                     */
  /* ------------------------------------------------------------------ */

  function renderLog(force) {
    const el = $('#log-list');
    if (!el) return;
    const log = state.log || [];
    const newest = log.length ? log[log.length - 1].id : 0;
    if (!force && newest === lastLogId && el.childElementCount) return;
    lastLogId = newest;
    el.innerHTML = log.slice().reverse().map(function (entry) {
      const type = entry.type || 'info';
      return '<div class="log-item ' + esc(type) + '"><span class="log-icon" aria-hidden="true">' + (LOG_ICONS[type] || '✨') + '</span>' +
        '<span>' + esc(entry.text) + '</span></div>';
    }).join('');
    el.scrollTop = 0;
  }

  function renderGame() {
    if (!state) return;
    const mode = D.modeById(state.settings.modeId);
    const max = state.settings.modeType === 'rounds' ? state.settings.maxRounds : null;
    const rl = $('#round-label');
    if (rl) rl.textContent = 'ROUND ' + state.round + (max ? ' / ' + max : '');
    const rm = $('#round-mode');
    if (rm) rm.textContent = mode.name;
    const rp = $('#round-progress');
    if (rp) {
      let pct;
      if (max) pct = Math.min(100, (state.round / max) * 100);
      else pct = (E.alivePlayers(state).length / state.players.length) * 100;
      rp.style.width = Math.max(2, pct) + '%';
    }
    renderBoard(false);
    renderCrew();
    renderConsole();
    renderLog();
    const logSec = $('#log-section');
    if (logSec) logSec.classList.toggle('collapsed', ui.logCollapsed);
    const logBtn = $('#btn-log-toggle');
    if (logBtn) {
      logBtn.textContent = ui.logCollapsed ? 'Show' : 'Hide';
      logBtn.setAttribute('aria-expanded', ui.logCollapsed ? 'false' : 'true');
    }
    updateSoundUI();
    const shade = $('#busy-shade');
    if (shade) shade.hidden = !busy;
  }

  /* ------------------------------------------------------------------ */
  /* Busy state, step hooks & dice animation                             */
  /* ------------------------------------------------------------------ */

  function setBusy(on, text) {
    busy = !!on;
    const shade = $('#busy-shade');
    if (!shade) return;
    shade.hidden = !on;
    const label = $('#busy-text');
    if (label && text) label.textContent = text;
  }

  function makeHooks() {
    return {
      step: async function (ev) {
        let passedGo = false;
        try {
          passedGo = !!ev.passedGo;
          if (state) {
            renderBoard(false);
            renderCrew();
            renderConsole();
            renderLog();
          }
          pulseTile(ev.to);
          if (passedGo) Sound.play('cash'); else Sound.play('step');
        } catch (e) { /* visuals must never interrupt the engine */ }
        const dur = ev.total > 9 ? 72 : (ev.total > 5 ? 98 : 122);
        await wait(dur);
      }
    };
  }

  function animateDice(d1, d2) {
    return new Promise(function (resolve) {
      const dice = $('#dice');
      if (!dice) { resolve(); return; }
      dice.classList.add('rolling');
      const dieNodes = $$('.die', dice);
      Sound.play('dice');
      const timer = setInterval(function () {
        dieNodes.forEach(function (node) {
          if (!node.classList.contains('die-empty')) {
            node.innerHTML = dieHtml(1 + Math.floor(Math.random() * 6), 0).replace(/^<div[^>]*>|<\/div>$/g, '');
          }
        });
      }, 80);
      setTimeout(function () {
        clearInterval(timer);
        dice.classList.remove('rolling');
        dieNodes.forEach(function (node, idx) {
          if (node.classList.contains('die-empty')) return;
          node.innerHTML = dieHtml(idx === 0 ? d1 : d2, idx).replace(/^<div[^>]*>|<\/div>$/g, '');
          node.classList.remove('settle');
          void node.offsetWidth;
          node.classList.add('settle');
        });
        resolve();
      }, 700);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Modals — shared shell & dispatch                                    */
  /* ------------------------------------------------------------------ */

  function modalShell(inner, opts) {
    opts = opts || {};
    const cls = ['modal'];
    if (opts.cls) cls.push(opts.cls);
    return '<div class="modal-backdrop" data-backdrop="' + (opts.dismissible === false ? '0' : '1') + '">' +
      '<div class="' + cls.join(' ') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.label || 'Dialog') + '" tabindex="-1"' + (opts.attrs || '') + '>' +
      inner + '</div></div>';
  }

  function autoModalHtml() {
    if (!state) return '';
    if (state.phase === 'gameover') {
      if (state.result && !ui.resultsDismissed) return resultsHtml();
      return '';
    }
    if (state.pendingCard) return cardHtml();
    if (state.pendingTrade) return offerHtml();
    if (state.phase === 'debt' && state.pendingDebt) return debtHtml();
    return '';
  }

  function manualModalHtml(m) {
    switch (m.type) {
      case 'confirm': return confirmHtml(m);
      case 'manage': return manageHtml();
      case 'trade': return tradeHtml(m);
      case 'property': return propertyHtml(m.spaceId);
      case 'rules': return rulesHtml(m);
      case 'menu': return menuHtml();
      case 'results': return resultsHtml();
      default: return '';
    }
  }

  function renderModal() {
    const root = $('#modal-root');
    if (!root) return;
    let html = '';
    if (ui.modal) html = manualModalHtml(ui.modal);
    else if (!ui.suppressAutoModal) html = autoModalHtml();
    if (html) {
      root.innerHTML = html;
      document.body.classList.add('modal-open');
    } else {
      if (root.innerHTML) root.innerHTML = '';
      document.body.classList.remove('modal-open');
    }
    const modal = root.querySelector('.modal');
    if (modal) {
      requestAnimationFrame(function () {
        if (!document.body.contains(modal)) return;
        const target = modal.querySelector('[data-autofocus]') || modal;
        try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) { /* ignore */ } }
      });
    }
  }

  function closeManualModal() {
    const m = ui.modal;
    if (!m) return;
    if (m.type === 'confirm' && typeof m.cancel === 'function') { m.cancel(); return; }
    if (m.type === 'rules' && m.from === 'menu') { ui.modal = { type: 'menu' }; renderModal(); return; }
    ui.modal = null;
    renderModal();
  }

  /* ------------------------------------------------------------------ */
  /* Card, debt, trade-offer & results (automatic modals)                */
  /* ------------------------------------------------------------------ */

  function cardHtml() {
    const pending = state.pendingCard;
    const card = D.getCard(pending.cardId);
    if (!card) return '';
    const back = D.CARD_BACKS[pending.deck] || D.CARD_BACKS.chance;
    return modalShell(
      '<div class="card-top"><span class="card-brand">MONOPOLY</span><span class="card-kind">' + esc(back.name) + ' card</span></div>' +
      '<div class="card-body">' +
        '<div class="card-sigil" aria-hidden="true">' + card.icon + '</div>' +
        '<div class="card-flavor">' + esc(back.kicker) + '</div>' +
        '<h2>' + esc(card.title) + '</h2>' +
        '<p class="card-text">' + esc(card.text) + '</p>' +
        '<button type="button" class="btn btn-primary card-cta" data-action="card-continue" data-autofocus>Continue</button>' +
      '</div>',
      { cls: 'modal-card', dismissible: false, label: back.name + ' card', attrs: ' data-deck="' + esc(pending.deck) + '"' }
    );
  }

  function debtHtml() {
    const debt = state.pendingDebt;
    if (!debt) return '';
    const p = playerOf(debt.playerId) || E.currentPlayer(state);
    const creditor = debt.creditorId != null ? playerOf(debt.creditorId) : null;
    const gap = Math.max(0, debt.amount - p.cash);
    const covered = gap <= 0;
    return modalShell(
      '<div class="debt-top">' +
        '<div class="debt-emoji" aria-hidden="true">⚠️</div>' +
        '<div><span class="kicker kicker-danger">Debt due</span>' +
        '<h2>' + esc(p.name) + ' owes ' + money(debt.amount) + '</h2>' +
        '<p>' + esc(debt.reason) + ' — payable ' + (creditor ? 'to ' + esc(creditor.name) : 'to the Bank') + '.</p></div>' +
      '</div>' +
      '<div class="debt-box' + (covered ? ' covered' : '') + '">' +
        '<div class="debt-stat"><small>Cash</small><strong>' + money(p.cash) + '</strong></div>' +
        '<div class="debt-stat owe"><small>You owe</small><strong>' + money(debt.amount) + '</strong></div>' +
        '<div class="debt-stat gap"><small>' + (covered ? 'Covered!' : 'Still needed') + '</small><strong>' + money(gap) + '</strong></div>' +
      '</div>' +
      '<p class="hint">Raise cash by selling houses and hotels (half price) or mortgaging properties. Mortgaged properties pay no rent until unmortgaged. If you cannot pay, you may declare bankruptcy.</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-primary" data-action="debt-pay"' + (covered ? ' data-autofocus' : ' disabled') + '>' + (covered ? 'Pay ' + money(debt.amount) : 'Need ' + money(gap) + ' more') + '</button>' +
        '<button type="button" class="btn btn-secondary" data-action="debt-manage"' + (covered ? '' : ' data-autofocus') + '>Manage assets</button>' +
      '</div>' +
      '<button type="button" class="btn btn-danger-ghost btn-block bankrupt-btn" data-action="debt-bankrupt">Declare bankruptcy</button>',
      { cls: 'modal-debt', dismissible: false, label: 'Debt due' }
    );
  }

  function offerChipsHtml(props, cash, jail) {
    let out = '';
    (props || []).forEach(function (id) {
      const s = D.getSpace(id);
      if (!s) return;
      out += '<span class="offer-chip"><i style="--gcolor:' + groupColor(s.group) + '"></i>' + esc(s.name) + '</span>';
    });
    if (cash > 0) out += '<span class="offer-chip cash">' + money(cash) + '</span>';
    if (jail > 0) out += '<span class="offer-chip pass">🎟️ ' + (jail > 1 ? jail + ' Get Out of Jail Free cards' : 'Get Out of Jail Free card') + '</span>';
    return out || '<span class="offer-none">Nothing</span>';
  }

  function offerHtml() {
    const trade = state.pendingTrade;
    if (!trade) return '';
    const from = playerOf(trade.fromId);
    const to = playerOf(trade.toId);
    if (!from || !to) return '';
    return modalShell(
      '<div class="modal-head"><div><span class="kicker kicker-mint">Trade offer</span>' +
      '<h2>' + esc(from.name) + ' wants to make a deal</h2></div></div>' +
      '<p><strong>' + esc(from.name) + '</strong> sent this offer to <strong>' + esc(to.name) + '</strong>. Hand the device over if needed — only ' + esc(to.name) + ' should accept or decline.</p>' +
      '<div class="offer-grid">' +
        '<div class="offer-side"><h4><b>' + esc(from.name) + '</b> gives to ' + esc(to.name) + '</h4>' +
          '<div class="offer-items">' + offerChipsHtml(trade.offerProps, trade.offerCash, trade.offerJail) + '</div></div>' +
        '<div class="offer-side"><h4><b>' + esc(to.name) + '</b> gives to ' + esc(from.name) + '</h4>' +
          '<div class="offer-items">' + offerChipsHtml(trade.requestProps, trade.requestCash, trade.requestJail) + '</div></div>' +
      '</div>' +
      '<div class="offer-handoff">Declining sends the game straight back to <strong>' + esc(from.name) + '</strong>’s turn.</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-mint" data-action="offer-accept" data-autofocus>Accept trade</button>' +
        '<button type="button" class="btn btn-danger-ghost" data-action="offer-decline">Decline</button>' +
      '</div>',
      { cls: 'modal-offer', dismissible: false, label: 'Trade offer' }
    );
  }

  function resultsHtml() {
    if (!state || !state.result) return '';
    const r = state.result;
    const winners = r.winnerIds.map(function (id) { return playerOf(id); }).filter(Boolean);
    const mode = D.modeById(state.settings.modeId);
    const isTie = winners.length > 1;
    const reasonText = r.reason === 'rounds'
      ? 'After ' + r.round + ' rounds of ' + mode.name + ', the richest tycoon takes the crown.'
      : 'Last tycoon standing — every rival ran out of cash.';
    const colors = ['#c8102e', '#f2cf2e', '#2f9e57', '#1f5fb4', '#f08a24', '#d63a8e', '#95583f'];
    let confetti = '';
    for (let i = 0; i < 28; i++) {
      const x = (i * 37 + 11) % 100;
      const c = colors[i % colors.length];
      const dur = (3.2 + (i % 5) * 0.55).toFixed(2);
      const delay = ((i * 0.23) % 3.4).toFixed(2);
      const rot = (i * 47) % 360;
      confetti += '<span class="confetti" style="--x:' + x + '%;--c:' + c + ';--dur:' + dur + 's;--delay:' + delay + 's;--rot:' + rot + 'deg"></span>';
    }
    const rows = (r.rankings || []).map(function (row, idx) {
      const p = playerOf(row.playerId) || { name: row.name, token: '👤', color: '#93a4c7' };
      const isWinner = r.winnerIds.indexOf(row.playerId) >= 0;
      const detail = row.bankrupt
        ? 'Bankrupt'
        : money(row.cash) + ' cash · ' + row.properties + ' propert' + (row.properties === 1 ? 'y' : 'ies');
      return '<div class="result-row' + (isWinner ? ' winner' : '') + '" style="--pcolor:' + p.color + '">' +
        '<span class="result-rank">' + (isWinner ? '👑' : (idx + 1)) + '</span>' +
        '<span class="crew-token" aria-hidden="true">' + p.token + '</span>' +
        '<span class="result-name">' + esc(p.name) + '<small>' + detail + '</small></span>' +
        '<span class="result-worth">' + money(row.netWorth) + '<small>net worth</small></span>' +
      '</div>';
    }).join('');
    return modalShell(
      '<div class="results-confetti" aria-hidden="true">' + confetti + '</div>' +
      '<button type="button" class="modal-close" data-action="results-close" aria-label="Close results" style="position:absolute;top:14px;right:14px;z-index:3">✕</button>' +
      '<div class="results-inner">' +
        '<div class="results-trophy" aria-hidden="true">🏆</div>' +
        '<span class="kicker">' + esc(mode.name) + ' · ' + (r.round || state.round) + ' round' + ((r.round || state.round) === 1 ? '' : 's') + '</span>' +
        '<h2>' + (isTie ? 'Shared victory!' : esc(winners.length ? winners[0].name : 'Game over') + ' wins!') + '</h2>' +
        '<p class="results-sub">' + esc(reasonText) + ' Winning net worth: <strong>' + money(r.winningWorth || 0) + '</strong>.</p>' +
        '<div class="results-winners">' + winners.map(function (w) {
          return '<span class="winner-pill" style="--pcolor:' + w.color + '"><span class="crew-token" aria-hidden="true">' + w.token + '</span>' + esc(w.name) + '</span>';
        }).join('') + '</div>' +
        '<div class="results-list">' + rows + '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-primary" data-action="results-rematch" data-autofocus>Rematch same players</button>' +
          '<button type="button" class="btn btn-secondary" data-action="results-new">New players</button>' +
          '<button type="button" class="btn btn-ghost" data-action="results-menu">Main menu</button>' +
        '</div>' +
        '<div class="results-footnote">Net worth = cash + property value + house and hotel build cost. Tied scores share the win.</div>' +
      '</div>',
      { cls: 'modal-results', dismissible: true, label: 'Final results' }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Confirm, rules & pause menu                                         */
  /* ------------------------------------------------------------------ */

  function confirmHtml(m) {
    return modalShell(
      '<div class="confirm-icon" aria-hidden="true">' + esc(m.icon || (m.tone === 'danger' ? '⚠️' : '❓')) + '</div>' +
      '<span class="kicker' + (m.tone === 'danger' ? ' kicker-danger' : '') + '">' + esc(m.kicker || 'Please confirm') + '</span>' +
      '<h2>' + esc(m.title || 'Are you sure?') + '</h2>' +
      '<p>' + esc(m.message || '') + '</p>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn ' + (m.tone === 'danger' ? 'btn-danger' : 'btn-primary') + '" data-action="confirm-yes">' + esc(m.confirmLabel || 'Confirm') + '</button>' +
        '<button type="button" class="btn btn-ghost" data-action="confirm-no" data-autofocus>' + esc(m.cancelLabel || 'Cancel') + '</button>' +
      '</div>',
      { cls: 'modal-confirm' + (m.tone === 'danger' ? ' danger' : ''), dismissible: true, label: m.title || 'Confirm' }
    );
  }

  function rulesHtml(m) {
    const card = function (icon, title, body) {
      return '<div class="rule-card"><h4><span aria-hidden="true">' + icon + '</span>' + title + '</h4>' + body + '</div>';
    };
    return modalShell(
      '<div class="modal-head"><div><span class="kicker">How to play</span><h2>The Monopoly briefing</h2></div>' +
      '<button type="button" class="modal-close" data-action="rules-close" aria-label="Close rules">✕</button></div>' +
      '<p>Everything you need to run a game night — no rulebook PDF required.</p>' +
      '<div class="rules-grid">' +
        card('🏆', 'Goal of the game',
          '<p><b>Quick modes</b> (Quick Deal 10 rounds, Standard 20, Marathon 40) crown the highest net worth when the final round ends. <b>Classic</b> runs until one solvent tycoon remains. Ties share the win.</p>') +
        card('🎲', 'Rolling &amp; doubles',
          '<ul><li>Roll two dice and move clockwise.</li><li>Doubles let you roll again — but three doubles in a row send you to Jail.</li><li>Pass or land on <b>GO</b> to collect <b>$200</b>.</li></ul>') +
        card('🏷️', 'Buying &amp; rent',
          '<p>Land on an unowned property to buy it or pass. Landing on a rival’s property pays rent. A mortgaged property collects no rent. Owning a full color group doubles the base rent of its undeveloped properties.</p>') +
        card('🏠', 'Houses &amp; hotels',
          '<p>Own every property in a color group to build houses evenly (up to 4), then upgrade to a <b>Hotel</b>. Houses and hotels raise rent sharply and sell back for half price. Sell evenly across a group before mortgaging its properties.</p>') +
        card('🚔', 'Jail',
          '<p>On arrival, end your turn. On later turns roll doubles to escape, pay the <b>$50</b> fine, or use a Get Out of Jail Free card. After three failed rolls you pay $50 and move automatically.</p>') +
        card('🃏', 'Cards &amp; fees',
          '<p><b>Chance</b> and <b>Community Chest</b> cards resolve immediately. Fees and repairs can push you into debt — raise cash or go bankrupt. Decks reshuffle forever, so the game never runs out of cards.</p>') +
        card('💸', 'Mortgages, debt &amp; bankruptcy',
          '<p>Raise cash by selling houses and hotels or mortgaging properties (half their price). Unmortgage later for the mortgage value <b>+10%</b>. Can’t cover a debt? Declare bankruptcy: assets go to the creditor (or back to the bank).</p>') +
        card('🤝', 'Trading',
          '<p>On your turn, offer properties, cash and Get Out of Jail Free cards to one rival. Properties with houses or hotels cannot be traded until they are sold. The partner accepts or declines before anything changes.</p>') +
        card('📊', 'Net worth',
          '<p>Net worth = cash on hand + full property value (half if mortgaged) + what you paid for houses and hotels. Use the players panel and Manage assets to track it. Your game autosaves on this device after every move.</p>') +
      '</div>' +
      '<div class="rules-note"><b>Pass &amp; play:</b> everyone shares this device. Keep your trades public and your table rules friendly. <b>Tip:</b> tap any board tile to inspect its rent table and owner.</div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="rules-close" data-autofocus>Got it</button></div>',
      { cls: 'modal-rules', dismissible: true, label: 'How to play' }
    );
  }

  function menuHtml() {
    if (!state) return '';
    const mode = D.modeById(state.settings.modeId);
    const max = state.settings.modeType === 'rounds' ? state.settings.maxRounds : null;
    let savedAt = '';
    try { savedAt = state.updatedAt ? new Date(state.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''; } catch (e) { savedAt = ''; }
    return modalShell(
      '<div class="modal-head"><div><span class="kicker">Game paused</span><h2>Monopoly menu</h2></div>' +
      '<button type="button" class="modal-close" data-action="modal-close" aria-label="Close menu">✕</button></div>' +
      '<p>' + esc(mode.name) + ' · Round ' + state.round + (max ? ' of ' + max : '') + ' · ' + E.alivePlayers(state).length + ' player' + (E.alivePlayers(state).length === 1 ? '' : 's') + ' in play.</p>' +
      '<div class="menu-list">' +
        '<button type="button" class="menu-item-btn primary" data-action="menu-resume" data-autofocus><span class="menu-item-icon" aria-hidden="true">▶</span><span><strong>Resume game</strong><small>Back to the board</small></span></button>' +
        '<button type="button" class="menu-item-btn" data-action="menu-rules"><span class="menu-item-icon" aria-hidden="true">📖</span><span><strong>How to play</strong><small>Quick refresher on rules and controls</small></span></button>' +
        '<button type="button" class="menu-item-btn" data-action="toggle-sound"><span class="menu-item-icon" aria-hidden="true">' + (soundOn ? '🔊' : '🔇') + '</span><span><strong>Sound effects</strong><small>' + (soundOn ? 'Currently on — tap to mute' : 'Currently off — tap to unmute') + '</small></span></button>' +
        '<button type="button" class="menu-item-btn" data-action="menu-save-exit"><span class="menu-item-icon" aria-hidden="true">💾</span><span><strong>Save &amp; exit to menu</strong><small>Your progress stays saved on this device</small></span></button>' +
        '<button type="button" class="menu-item-btn" data-action="menu-new"><span class="menu-item-icon" aria-hidden="true">🎲</span><span><strong>Start a new game</strong><small>Set up new players and choose a format</small></span></button>' +
        '<button type="button" class="menu-item-btn danger" data-action="menu-abandon"><span class="menu-item-icon" aria-hidden="true">🗑️</span><span><strong>Abandon this game</strong><small>Delete the save and return to the menu</small></span></button>' +
      '</div>' +
      '<div class="pause-meta">Autosaves after every move' + (savedAt ? ' · last saved ' + esc(savedAt) : '') + '.</div>',
      { cls: 'modal-menu', dismissible: true, label: 'Game menu' }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Manage assets modal                                                 */
  /* ------------------------------------------------------------------ */

  function assetButton(op, spaceId, label, enabled, title, cls) {
    return '<button type="button" class="asset-btn' + (cls ? ' ' + cls : '') + '" data-action="asset-action" data-op="' + op + '" data-space="' + spaceId + '"' +
      (enabled ? '' : ' disabled') + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + '</button>';
  }

  function assetRowHtml(spaceId, p, canBuildPhase) {
    const s = D.getSpace(spaceId);
    const own = state.owned[spaceId];
    const bs = E.getBuildState(state, spaceId);
    const gcolor = groupColor(s.group);
    let tags = '';
    if (s.type === 'property') {
      if (own.houses === 5) tags += '<span class="tag houses">★ Hotel</span>';
      else if (own.houses > 0) tags += '<span class="tag houses">🏠 ' + own.houses + ' house' + (own.houses > 1 ? 's' : '') + '</span>';
      if (E.ownsGroup(state, p.id, s.group)) tags += '<span class="tag owned-group">Full group</span>';
    }
    if (own.mortgaged) tags += '<span class="tag mortgaged">Mortgaged</span>';
    if (!tags) tags = '<span class="tag">' + esc(D.getSpaceTypeLabel(s)) + '</span>';

    let rentText;
    if (own.mortgaged) rentText = 'No rent while mortgaged';
    else if (s.type === 'utility') rentText = 'Rent <b>4× or 10× dice</b>';
    else rentText = 'Rent now <b>' + money(E.getRent(state, spaceId, 7)) + '</b>';

    let btns = '';
    if (s.type === 'property') {
      const canBuildNow = bs.canBuild && p.cash >= bs.buildCost && canBuildPhase;
      const buildTitle = !bs.canBuild ? bs.buildReason : (!canBuildPhase ? 'You cannot build during this prompt.' : (p.cash < bs.buildCost ? 'Not enough cash.' : ''));
      btns += assetButton('build', spaceId, 'Build +' + money(bs.buildCost), canBuildNow, buildTitle, 'good');
      btns += assetButton('sell', spaceId, 'Sell +' + money(bs.sellValue), bs.canSell, bs.canSell ? '' : bs.sellReason, 'warn');
    }
    if (own.mortgaged) {
      btns += assetButton('unmortgage', spaceId, 'Unmortgage −' + money(bs.unmortgageCost), bs.canUnmortgage, bs.canUnmortgage ? '' : bs.unmortgageReason, 'good');
    } else {
      btns += assetButton('mortgage', spaceId, 'Mortgage +' + money(bs.mortgageValue), bs.canMortgage, bs.canMortgage ? '' : bs.mortgageReason, '');
    }

    return '<div class="asset-row' + (own.mortgaged ? ' mortgaged' : '') + '" style="--gcolor:' + gcolor + '">' +
      '<span class="asset-stripe" aria-hidden="true"></span>' +
      '<div class="asset-inner">' +
        '<div class="asset-top"><div><div class="asset-title">' + esc(s.name) + '</div><div class="asset-tags">' + tags + '</div></div>' +
        '<div class="asset-rent">' + rentText + '</div></div>' +
        '<div class="asset-btns">' + btns + '</div>' +
      '</div>' +
    '</div>';
  }

  function manageHtml() {
    const p = E.currentPlayer(state);
    if (!p) return '';
    const debt = state.phase === 'debt' && state.pendingDebt ? state.pendingDebt : null;
    const props = E.ownedBy(state, p.id);
    const canBuildPhase = state.phase === 'roll' || state.phase === 'action';
    const buildings = E.countBuildings(state, p.id);

    let callout = '';
    if (debt) {
      const gap = Math.max(0, debt.amount - p.cash);
      callout = '<div class="debt-callout' + (gap <= 0 ? ' covered' : '') + '"><strong>Debt: ' + money(debt.amount) + '</strong> — ' +
        (gap <= 0 ? 'you have enough cash. Pay it to continue.' : 'raise <strong>' + money(gap) + '</strong> more by selling houses and hotels or mortgaging properties.') + '</div>';
    }

    const rows = props.length
      ? props.map(function (id) { return assetRowHtml(id, p, canBuildPhase); }).join('')
      : '<div class="manage-empty"><span aria-hidden="true">🏠</span>No properties yet. Land on an unowned tile and buy it, or propose a trade for one.</div>';

    const footprint = buildings.houses + ' house' + (buildings.houses === 1 ? '' : 's') + (buildings.hotels ? ' · ' + buildings.hotels + ' hotel' + (buildings.hotels === 1 ? '' : 's') : '');

    const foot = debt
      ? '<button type="button" class="btn btn-primary" data-action="debt-pay"' + (p.cash >= debt.amount ? '' : ' disabled') + '>Pay ' + money(debt.amount) + '</button>' +
        '<button type="button" class="btn btn-ghost" data-action="manage-close">Back</button>'
      : '<button type="button" class="btn btn-primary" data-action="manage-close" data-autofocus>Done</button>';

    return modalShell(
      '<div class="modal-head"><div><span class="kicker kicker-cyan">' + esc(p.token) + ' ' + esc(p.name) + '’s portfolio</span><h2>Manage assets</h2></div>' +
      '<button type="button" class="modal-close" data-action="manage-close" aria-label="Close manage assets">✕</button></div>' +
      '<div class="manage-summary">' +
        '<div class="summary-chip"><small>Cash</small><strong>' + money(p.cash) + '</strong></div>' +
        '<div class="summary-chip"><small>Net worth</small><strong>' + money(E.netWorth(state, p.id)) + '</strong></div>' +
        '<div class="summary-chip"><small>Properties</small><strong>' + props.length + '</strong></div>' +
        '<div class="summary-chip"><small>Built</small><strong>' + esc(footprint) + '</strong></div>' +
      '</div>' +
      callout +
      '<div class="asset-list">' + rows + '</div>' +
      '<div class="manage-foot">' + foot + '</div>',
      { cls: 'modal-manage', dismissible: true, label: 'Manage assets' }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Trade composer                                                      */
  /* ------------------------------------------------------------------ */

  function toInt(value) {
    const n = Math.floor(Number(value));
    return isFinite(n) && n > 0 ? n : 0;
  }

  function tradePartners(p) {
    return E.alivePlayers(state).filter(function (x) { return x.id !== p.id; });
  }

  function normalizeTradeDraft(m) {
    const p = E.currentPlayer(state);
    const partners = tradePartners(p);
    if (!partners.length) { m.toId = null; return; }
    if (!partners.some(function (x) { return x.id === m.toId; })) {
      m.toId = partners[0].id;
      m.requestProps = [];
      m.requestCash = '';
      m.requestJail = 0;
    }
    if (!Array.isArray(m.offerProps)) m.offerProps = [];
    if (!Array.isArray(m.requestProps)) m.requestProps = [];
    m.offerProps = m.offerProps.filter(function (id) { return state.owned[id] && state.owned[id].owner === p.id; });
    m.requestProps = m.requestProps.filter(function (id) { return state.owned[id] && state.owned[id].owner === m.toId; });
  }

  function tradeFromDraft(m) {
    const p = E.currentPlayer(state);
    return {
      fromId: p.id,
      toId: Number(m.toId),
      offerProps: (m.offerProps || []).slice(),
      requestProps: (m.requestProps || []).slice(),
      offerCash: toInt(m.offerCash),
      requestCash: toInt(m.requestCash),
      offerJail: Math.max(0, Math.floor(Number(m.offerJail) || 0)),
      requestJail: Math.max(0, Math.floor(Number(m.requestJail) || 0))
    };
  }

  function tradeDraftError(m, t) {
    const p = E.currentPlayer(state);
    const partner = playerOf(t.toId);
    if (!partner || partner.id === p.id) return 'Pick a different trade partner.';
    const total = t.offerProps.length + t.requestProps.length + t.offerCash + t.requestCash + t.offerJail + t.requestJail;
    if (total <= 0) return 'Add at least one property, jail card, or cash amount to the offer.';
    if (toInt(m.offerCash) > p.cash) return p.name + ' doesn’t have ' + money(toInt(m.offerCash)) + '.';
    if (toInt(m.requestCash) > partner.cash) return partner.name + ' doesn’t have ' + money(toInt(m.requestCash)) + '.';
    if (t.offerJail > p.jailCards) return p.name + ' doesn’t have that many Get Out of Jail Free cards.';
    if (t.requestJail > partner.jailCards) return partner.name + ' doesn’t have that many Get Out of Jail Free cards.';
    return '';
  }

  function tradePreviewInfo(m) {
    const p = E.currentPlayer(state);
    const partner = playerOf(m.toId);
    if (!partner) return { html: 'Pick a trade partner to get started.', error: 'No other player is available to trade with.' };
    const t = tradeFromDraft(m);
    const total = t.offerProps.length + t.requestProps.length + t.offerCash + t.requestCash + t.offerJail + t.requestJail;
    let html;
    if (total <= 0) {
      html = '<strong>Build an offer:</strong> tick properties on either side, add cash, or offer a Get Out of Jail Free card. Both sides can include anything.';
      return { html: html, error: '' };
    } else {
      html = '<strong>Offer summary:</strong> ' + esc(E.describeTrade(state, t));
    }
    return { html: html, error: tradeDraftError(m, t) };
  }

  function tradeSideHtml(side, player, m) {
    const props = E.ownedBy(state, player.id);
    const selected = side === 'offer' ? m.offerProps : m.requestProps;
    let propList;
    if (!props.length) {
      propList = '<div class="trade-empty">' + (side === 'offer' ? 'You have no properties to offer yet.' : esc(player.name) + ' has no properties yet.') + '</div>';
    } else {
      propList = props.map(function (id) {
        const s = D.getSpace(id);
        const own = state.owned[id];
        const hasHouses = own.houses > 0;
        const checked = selected.indexOf(id) >= 0;
        return '<label class="trade-prop' + (checked ? ' checked' : '') + (hasHouses ? ' disabled' : '') + '" style="--gcolor:' + groupColor(s.group) + '">' +
          '<input type="checkbox" data-trade-prop="' + side + '" data-id="' + id + '"' + (checked ? ' checked' : '') + (hasHouses ? ' disabled' : '') + '>' +
          '<span class="tp-stripe" aria-hidden="true"></span>' +
          '<span class="tp-name">' + esc(s.name) + '</span>' +
          (hasHouses ? '<span class="tp-tag">Sell buildings first</span>' : (own.mortgaged ? '<span class="tp-tag">Mortgaged</span>' : '')) +
        '</label>';
      }).join('');
    }
    const cashKey = side === 'offer' ? 'offerCash' : 'requestCash';
    const jailKey = side === 'offer' ? 'offerJail' : 'requestJail';
    const cashVal = m[cashKey] == null ? '' : String(m[cashKey]);
    const jailVal = Math.max(0, Math.floor(Number(m[jailKey]) || 0));
    let jailOpts = '';
    for (let k = 0; k <= player.jailCards; k++) {
      jailOpts += '<option value="' + k + '"' + (jailVal === k ? ' selected' : '') + '>' + k + ' card' + (k === 1 ? '' : 's') + '</option>';
    }
    return '<div class="trade-side">' +
      '<div class="trade-side-head"><span class="crew-token" style="--pcolor:' + player.color + '" aria-hidden="true">' + player.token + '</span>' +
      '<div><strong>' + esc(player.name) + '</strong><small>' + (side === 'offer' ? 'You give' : 'You receive') + ' · ' + money(player.cash) + ' cash</small></div></div>' +
      '<div class="trade-props">' + propList + '</div>' +
      '<div class="trade-field"><label for="trade-cash-' + side + '">Cash (max ' + money(player.cash) + ')</label>' +
        '<span class="currency" aria-hidden="true">$</span>' +
        '<input id="trade-cash-' + side + '" type="number" inputmode="numeric" min="0" max="' + player.cash + '" step="10" data-trade-cash="' + side + '" value="' + esc(cashVal) + '" placeholder="0">' +
      '</div>' +
      '<div class="trade-field"><label for="trade-jail-' + side + '">Get Out of Jail Free cards (' + player.jailCards + ')</label>' +
        '<select id="trade-jail-' + side + '" data-trade-jail="' + side + '"' + (player.jailCards > 0 ? '' : ' disabled') + '>' + jailOpts + '</select>' +
      '</div>' +
    '</div>';
  }

  function tradeHtml(m) {
    const p = E.currentPlayer(state);
    const partners = tradePartners(p);
    if (!partners.length) {
      return modalShell(
        '<div class="modal-head"><div><span class="kicker kicker-mint">Propose a trade</span><h2>No trade partners</h2></div>' +
        '<button type="button" class="modal-close" data-action="trade-close" aria-label="Close trade">✕</button></div>' +
        '<p>There is nobody else left to trade with.</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-primary" data-action="trade-close">Close</button></div>',
        { cls: 'modal-trade', dismissible: true, label: 'Propose a trade' }
      );
    }
    normalizeTradeDraft(m);
    const partner = playerOf(m.toId);
    const info = tradePreviewInfo(m);
    return modalShell(
      '<div class="modal-head"><div><span class="kicker kicker-mint">Propose a trade</span>' +
      '<h2>Make ' + esc(partner.name) + ' an offer</h2></div>' +
      '<button type="button" class="modal-close" data-action="trade-close" aria-label="Close trade">✕</button></div>' +
      '<div class="partner-row"><label for="trade-partner">Trade with</label>' +
        '<select id="trade-partner" class="select-input" data-trade-partner>' +
          partners.map(function (x) { return '<option value="' + x.id + '"' + (x.id === m.toId ? ' selected' : '') + '>' + esc(x.name) + ' (' + money(x.cash) + ')</option>'; }).join('') +
        '</select></div>' +
      '<div class="trade-grid">' + tradeSideHtml('offer', p, m) + tradeSideHtml('request', partner, m) + '</div>' +
      '<div class="trade-preview" id="trade-preview" aria-live="polite">' + info.html + '</div>' +
      '<div class="trade-error" id="trade-error" role="alert">' + esc(info.error) + '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-mint" data-action="trade-propose" data-autofocus>Send offer</button>' +
        '<button type="button" class="btn btn-ghost" data-action="trade-close">Cancel</button>' +
      '</div>',
      { cls: 'modal-trade', dismissible: true, label: 'Propose a trade' }
    );
  }

  function updateTradePreview() {
    const m = ui.modal;
    if (!m || m.type !== 'trade') return;
    const info = tradePreviewInfo(m);
    const prev = $('#trade-preview');
    if (prev) prev.innerHTML = info.html;
    const err = $('#trade-error');
    if (err) err.textContent = info.error;
  }

  /* ------------------------------------------------------------------ */
  /* Property / tile details modal                                       */
  /* ------------------------------------------------------------------ */

  function rentRowHtml(label, value, active) {
    return '<tr' + (active ? ' class="active"' : '') + '><td>' + label + '</td><td>' + value + '</td></tr>';
  }

  function propertyHtml(spaceId) {
    const s = D.getSpace(Number(spaceId));
    if (!s) return '';
    const own = state.owned[s.id] || null;
    const owner = own ? playerOf(own.owner) : null;
    const isProp = D.isPropertySpace(s);
    const gcolor = s.group ? groupColor(s.group) : '#93a4c7';
    let label = 'Tiles';
    if (isProp) label = D.getSpaceTypeLabel(s);
    else if (s.type === 'chance') label = 'Chance';
    else if (s.type === 'chest') label = 'Community Chest';
    else if (s.type === 'tax') label = 'Tax tile';
    else if (s.type === 'go' || s.type === 'jail' || s.type === 'parking' || s.type === 'gotojail') label = 'Corner tile';

    let pill = '';
    if (isProp) {
      if (own && owner) {
        pill = '<div class="prop-owner" style="--pcolor:' + owner.color + '"><span class="mini-token" aria-hidden="true">' + owner.token + '</span>Owned by ' + esc(owner.name) + '</div>';
      } else {
        pill = '<div class="prop-owner unowned">Unowned — available for ' + money(s.price) + '</div>';
      }
    }

    let body = '';
    if (s.type === 'property') {
      const group = D.GROUPS[s.group];
      const ids = D.groupSpaces(s.group);
      const bs = own ? E.getBuildState(state, s.id) : null;
      const ownerCount = own ? ids.filter(function (id) { return state.owned[id] && state.owned[id].owner === own.owner; }).length : 0;
      const houseIdx = own ? own.houses : -1;
      const labels = ['Base rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel ★'];
      const rows = s.rent.map(function (v, i) { return rentRowHtml(labels[i], money(v), i === houseIdx); }).join('');
      const rentNow = own ? (own.mortgaged ? money(0) : money(E.getRent(state, s.id, 7))) : '—';
      body = '<p class="prop-desc">Part of the <strong>' + esc(group.name) + '</strong> color group. Own all ' + ids.length + ' properties to double base rent and build houses.</p>' +
        '<div class="prop-stats">' +
          '<div class="prop-stat"><small>Price</small><strong>' + money(s.price) + '</strong></div>' +
          '<div class="prop-stat"><small>Mortgage</small><strong>' + money(s.mortgage) + '</strong></div>' +
          '<div class="prop-stat"><small>House cost</small><strong>' + money(s.houseCost) + '</strong></div>' +
          '<div class="prop-stat"><small>Rent now</small><strong>' + rentNow + '</strong></div>' +
        '</div>' +
        '<div class="prop-section-title">Rent table</div>' +
        '<table class="rent-table"><tbody>' + rows + '</tbody></table>' +
        (own
          ? '<div class="prop-note">' + esc(owner.name) + ' holds ' + ownerCount + ' of ' + ids.length + ' properties in this group.' +
            (own.mortgaged ? ' This property is mortgaged — unmortgage for ' + money(bs.unmortgageCost) + ' to collect rent again.' : '') + '</div>'
          : '') +
        '<p class="hint" style="margin-top:9px">Base rent doubles to ' + money(s.rent[0] * 2) + ' when one owner holds the whole color group. Upgrading to a Hotel costs ' + money(s.houseCost) + '.</p>';
    } else if (s.type === 'transport') {
      const typeIds = D.groupSpaces('transport');
      const ownedCount = own ? typeIds.filter(function (id) { return state.owned[id] && state.owned[id].owner === own.owner; }).length : 0;
      const values = [25, 50, 100, 200];
      const names = ['1 railroad', '2 railroads', '3 railroads', '4 railroads'];
      const rows = values.map(function (v, i) { return rentRowHtml(names[i], money(v), own && !own.mortgaged && ownedCount === i + 1); }).join('');
      body = '<p class="prop-desc">' + esc(s.desc) + '</p>' +
        '<div class="prop-stats">' +
          '<div class="prop-stat"><small>Price</small><strong>' + money(s.price) + '</strong></div>' +
          '<div class="prop-stat"><small>Mortgage</small><strong>' + money(s.mortgage) + '</strong></div>' +
          '<div class="prop-stat"><small>Rent now</small><strong>' + (own ? (own.mortgaged ? money(0) : money(E.getRent(state, s.id, 0))) : '—') + '</strong></div>' +
        '</div>' +
        '<div class="prop-section-title">Railroad rent</div>' +
        '<table class="rent-table"><tbody>' + rows + '</tbody></table>' +
        (own ? '<div class="prop-note">' + esc(owner.name) + ' controls ' + ownedCount + ' of ' + typeIds.length + ' Railroads.</div>' : '');
    } else if (s.type === 'utility') {
      const typeIds = D.groupSpaces('utility');
      const ownedCount = own ? typeIds.filter(function (id) { return state.owned[id] && state.owned[id].owner === own.owner; }).length : 0;
      const rows = rentRowHtml('One utility', '4× dice total', own && !own.mortgaged && ownedCount === 1) +
        rentRowHtml('Both utilities', '10× dice total', own && !own.mortgaged && ownedCount >= 2);
      body = '<p class="prop-desc">' + esc(s.desc) + '</p>' +
        '<div class="prop-stats">' +
          '<div class="prop-stat"><small>Price</small><strong>' + money(s.price) + '</strong></div>' +
          '<div class="prop-stat"><small>Mortgage</small><strong>' + money(s.mortgage) + '</strong></div>' +
          '<div class="prop-stat"><small>Multiplier now</small><strong>' + (own ? (own.mortgaged ? money(0) : (ownedCount >= 2 ? '10× dice' : '4× dice')) : '—') + '</strong></div>' +
        '</div>' +
        '<div class="prop-section-title">Utility rent</div>' +
        '<table class="rent-table"><tbody>' + rows + '</tbody></table>' +
        (own ? '<div class="prop-note">' + esc(owner.name) + ' controls ' + ownedCount + ' of ' + typeIds.length + ' Utilities.</div>' : '');
    } else {
      const meta = CORNER_META[s.type];
      const icon = meta ? meta.icon : s.icon;
      const desc = s.desc || (meta ? meta.sub : '');
      body = '<div class="prop-special-icon" aria-hidden="true">' + icon + '</div>' +
        '<p class="prop-desc">' + esc(desc) + '</p>';
      if (s.type === 'tax') {
        body += '<div class="prop-stats"><div class="prop-stat"><small>Fee</small><strong>' + money(s.amount) + '</strong></div>' +
          '<div class="prop-stat"><small>Paid to</small><strong>The Bank</strong></div></div>';
      } else if (s.type === 'chance' || s.type === 'chest') {
        body += '<div class="prop-note">' + (s.type === 'chance' ? 'Chance cards bring windfalls, fees, repairs, and surprise trips. The deck reshuffles automatically when empty.' : 'Community Chest cards bring bank errors, dividends, fees, and official orders. The deck reshuffles automatically when empty.') + '</div>';
      } else if (s.type === 'go') {
        body += '<div class="prop-stats"><div class="prop-stat"><small>Salary</small><strong>' + money(state.settings.goSalary) + '</strong></div>' +
          '<div class="prop-stat"><small>Paid when</small><strong>Passing or landing</strong></div></div>';
      } else if (s.type === 'jail') {
        body += '<div class="prop-stats"><div class="prop-stat"><small>Fine</small><strong>' + money(state.settings.jailFine) + '</strong></div>' +
          '<div class="prop-stat"><small>Escape</small><strong>Doubles or pass</strong></div>' +
          '<div class="prop-stat"><small>Max tries</small><strong>3 turns</strong></div></div>';
      }
    }

    return modalShell(
      '<button type="button" class="modal-close prop-close" data-action="property-close" aria-label="Close tile details">✕</button>' +
      '<div class="prop-banner" aria-hidden="true"></div>' +
      '<div class="prop-head">' +
        '<span class="kicker" style="color:' + (isProp ? gcolor : '#c8102e') + '">' + esc(label) + '</span>' +
        '<h2>' + esc(s.name) + '</h2>' + pill +
      '</div>' +
      '<div class="prop-body">' + body + '</div>',
      { cls: 'modal-property', dismissible: true, label: s.name, attrs: ' style="--gcolor:' + gcolor + ';"' }
    );
  }

  /* ------------------------------------------------------------------ */
  /* Core turn actions                                                   */
  /* ------------------------------------------------------------------ */

  function afterAsync(snd) {
    ui.suppressAutoModal = false;
    setBusy(false);
    if (!state) return;
    if (state.phase === 'gameover') ui.resultsDismissed = false;
    saveGame();
    if (ui.screen === 'game') renderGame();
    renderModal();
    if (snd) Sound.play(snd);
  }

  function recoverAfterError(message) {
    const restored = loadSavedGame();
    if (restored) state = restored;
    afterAsync('error');
    toast(message, 'error');
  }

  function commitChange(snd) {
    if (!state) return;
    saveGame();
    if (ui.screen === 'game') renderGame();
    renderModal();
    if (snd) Sound.play(snd);
  }

  function runSync(fn, snd) {
    if (busy || !state) return null;
    const res = fn();
    if (!res || !res.ok) {
      toast((res && res.error) || 'You cannot do that right now.', 'error');
      Sound.play('error');
      return null;
    }
    commitChange(snd);
    return res;
  }

  async function doRoll() {
    if (busy || !state || state.phase !== 'roll') return;
    if (state.pendingCard || state.pendingDebt || state.pendingTrade) return;
    const dice = E.rollDice(Math.random);
    setBusy(true, 'Rolling the dice…');
    await animateDice(dice[0], dice[1]);
    if (!state || state.phase !== 'roll') { setBusy(false); return; }
    setBusy(true, 'Moving around the board…');
    let res;
    try {
      res = await E.performRoll(state, dice[0], dice[1], Math.random, makeHooks());
    } catch (err) {
      recoverAfterError('Something went wrong while rolling. Your turn was restored.');
      return;
    }
    setBusy(false);
    if (res && !res.ok) {
      toast(res.error || 'You cannot roll right now.', 'error');
      renderGame();
      renderModal();
      return;
    }
    let snd = 'turn';
    if (state.phase === 'gameover') snd = 'win';
    else if (state.pendingDebt) snd = 'pay';
    else if (state.pendingCard) snd = 'card';
    else if (state.pendingBuy) snd = 'click';
    else if (res && (res.tripleJail || res.jailTurns || res.escaped || (res.forcedFine && !res.moved))) snd = 'jail';
    afterAsync(snd);
    if (res && res.tripleJail) toast('Three doubles in a row — straight to Jail!', 'error');
    else if (res && res.jailTurns) toast('No doubles — still in Jail (' + res.jailTurns + '/3).');
    else if (res && res.escaped) toast('Doubles! You broke out of Jail.');
  }

  async function doApplyCard() {
    if (busy || !state || !state.pendingCard) return;
    ui.suppressAutoModal = true;
    renderModal();
    setBusy(true, 'Resolving the card…');
    let res;
    try {
      res = await E.applyPendingCard(state, Math.random, makeHooks());
    } catch (err) {
      recoverAfterError('Something went wrong resolving the card. Your turn was restored.');
      return;
    }
    if (res && !res.ok) toast(res.error || 'Could not resolve the card.', 'error');
    let snd = 'turn';
    if (state.phase === 'gameover') snd = 'win';
    else if (state.pendingDebt) snd = 'pay';
    else if (state.pendingCard) snd = 'card';
    else if (state.pendingBuy) snd = 'click';
    else if (E.currentPlayer(state) && E.currentPlayer(state).inJail) snd = 'jail';
    afterAsync(snd);
  }

  async function doPayDebt() {
    if (busy || !state || state.phase !== 'debt' || !state.pendingDebt) return;
    const debt = state.pendingDebt;
    const p = E.currentPlayer(state);
    if (!p || p.cash < debt.amount) {
      toast('You still need ' + money(debt.amount - (p ? p.cash : 0)) + '. Sell houses and hotels or mortgage properties first.', 'error');
      Sound.play('error');
      return;
    }
    const jailMove = !!(debt.after && debt.after.type === 'jailMove');
    ui.modal = null;
    ui.suppressAutoModal = true;
    renderModal();
    setBusy(true, jailMove ? 'Leaving Jail…' : 'Paying ' + money(debt.amount) + '…');
    let res;
    try {
      res = await E.payDebt(state, Math.random, makeHooks());
    } catch (err) {
      recoverAfterError('Something went wrong settling the debt. Your turn was restored.');
      return;
    }
    if (res && !res.ok) toast(res.error || 'Could not pay the debt.', 'error');
    let snd = 'pay';
    if (state.phase === 'gameover') snd = 'win';
    else if (state.pendingCard) snd = 'card';
    else if (state.pendingDebt) snd = 'pay';
    else if (state.pendingBuy) snd = 'click';
    afterAsync(snd);
  }

  function doEndTurn() {
    if (busy || !state || state.phase !== 'action') return;
    const res = E.endTurn(state);
    if (!res || !res.ok) {
      toast((res && res.error) || 'Resolve the current prompt before ending your turn.', 'error');
      Sound.play('error');
      return;
    }
    ui.modal = null;
    if (state.phase === 'gameover') {
      ui.resultsDismissed = false;
      commitChange('win');
      toast('Game over — final results are in!', 'success');
    } else {
      commitChange('turn');
      const cur = E.currentPlayer(state);
      if (cur) toast('Round ' + state.round + ' — ' + cur.name + '’s turn.');
    }
  }

  function doBankruptcy() {
    if (busy || !state || state.phase !== 'debt' || !state.pendingDebt) return;
    const p = E.currentPlayer(state);
    ui.modal = {
      type: 'confirm',
      tone: 'danger',
      icon: '💀',
      kicker: 'Point of no return',
      title: 'Declare bankruptcy?',
      message: (p ? p.name : 'This player') + ' will sell every house and hotel at half price, hand over all cash and properties to the creditor (or the bank), and leave the game for good.',
      confirmLabel: 'Yes, declare bankruptcy',
      cancelLabel: 'Keep fighting',
      onConfirm: function () {
        ui.modal = null;
        if (busy || !state) return;
        const res = E.declareBankruptcy(state);
        if (!res || !res.ok) { toast((res && res.error) || 'Could not declare bankruptcy.', 'error'); commitChange('error'); return; }
        const over = state.phase === 'gameover';
        if (over) ui.resultsDismissed = false;
        commitChange(over ? 'win' : 'pay');
        toast(over ? 'Game over — we have a winner!' : 'Bankruptcy declared. Next player, please.', over ? 'success' : '');
      }
    };
    renderModal();
  }

  function openManage() {
    if (busy || !state) return;
    if (state.phase === 'gameover' || state.pendingCard || state.pendingTrade || state.phase === 'buy') return;
    ui.modal = { type: 'manage' };
    renderModal();
    Sound.play('click');
  }

  function openTradeBuilder() {
    if (busy || !state) return;
    if (state.phase !== 'roll' && state.phase !== 'action') return;
    if (state.pendingCard || state.pendingTrade || state.pendingBuy) return;
    ui.modal = { type: 'trade', toId: null, offerProps: [], requestProps: [], offerCash: '', requestCash: '', offerJail: 0, requestJail: 0 };
    normalizeTradeDraft(ui.modal);
    renderModal();
    Sound.play('click');
  }

  function proposeTradeFromDraft() {
    if (busy || !state || !ui.modal || ui.modal.type !== 'trade') return;
    const m = ui.modal;
    normalizeTradeDraft(m);
    const draft = tradeFromDraft(m);
    const res = E.proposeTrade(state, draft);
    if (!res || !res.ok) {
      const err = $('#trade-error');
      if (err) err.textContent = (res && res.error) || 'This offer is not valid.';
      Sound.play('error');
      return;
    }
    const partner = playerOf(draft.toId);
    ui.modal = null;
    commitChange('trade');
    toast('Offer sent to ' + (partner ? partner.name : 'your partner') + '. Hand over the device!', 'success');
  }

  function acceptOffer() {
    if (busy || !state || !state.pendingTrade) return;
    const res = E.acceptTrade(state);
    if (!res || !res.ok) {
      toast((res && res.error) || 'That trade is no longer valid.', 'error');
      commitChange('error');
      return;
    }
    commitChange('trade');
    toast('Trade accepted!', 'success');
  }

  function declineOffer() {
    if (busy || !state || !state.pendingTrade) return;
    const res = E.rejectTrade(state);
    if (!res || !res.ok) {
      toast((res && res.error) || 'Could not decline the offer.', 'error');
      return;
    }
    commitChange('click');
    toast('Trade declined.');
  }

  function doAssetAction(op, spaceId) {
    if (busy || !state) return;
    const id = Number(spaceId);
    let res;
    let snd = 'cash';
    if (op === 'build') { res = E.buildHabitat(state, id); snd = 'build'; }
    else if (op === 'sell') { res = E.sellHabitat(state, id); }
    else if (op === 'mortgage') { res = E.mortgageProperty(state, id); }
    else if (op === 'unmortgage') { res = E.unmortgageProperty(state, id); }
    else return;
    if (!res || !res.ok) {
      toast((res && res.error) || 'You cannot do that right now.', 'error');
      Sound.play('error');
      return;
    }
    commitChange(snd);
  }

  /* ------------------------------------------------------------------ */
  /* Navigation actions: continue, rematch, setup, pause menu, results   */
  /* ------------------------------------------------------------------ */

  function continueGame() {
    const loaded = loadSavedGame();
    if (!loaded) {
      toast('No saved game found on this device.', 'error');
      updateMenu();
      return;
    }
    state = loaded;
    ui.modal = null;
    ui.resultsDismissed = false;
    ui.logCollapsed = false;
    busy = false;
    boardSig = '';
    lastLogId = -1;
    lastActiveId = -1;
    setBusy(false);
    showScreen('game');
    Sound.play('turn');
  }

  function goSetupFresh() {
    ui.modal = null;
    ui.resultsDismissed = false;
    ui.setup = defaultSetup();
    showScreen('setup');
    Sound.play('click');
  }

  function goMainMenu() {
    ui.modal = null;
    showScreen('menu');
  }

  function rematch() {
    if (!state) return;
    const players = state.players.map(function (p) { return { name: p.name, token: p.token, color: p.color }; });
    const modeId = state.settings.modeId;
    let fresh;
    try { fresh = E.createGame({ players: players, modeId: modeId }); }
    catch (err) { toast('Could not start the rematch.', 'error'); return; }
    state = fresh;
    ui.modal = null;
    ui.resultsDismissed = false;
    ui.logCollapsed = false;
    busy = false;
    boardSig = '';
    lastLogId = -1;
    lastActiveId = -1;
    setBusy(false);
    saveGame();
    showScreen('game');
    Sound.play('turn');
    toast('Rematch! Round 1 — ' + state.players[state.active].name + ' starts.', 'success');
  }

  function abandonGame() {
    state = null;
    memorySave = null;
    storageRemove(SAVE_KEY);
    ui.modal = null;
    ui.resultsDismissed = false;
    ui.setup = defaultSetup();
    showScreen('menu');
    toast('Saved game deleted.');
  }

  function requestAbandon() {
    ui.modal = {
      type: 'confirm',
      tone: 'danger',
      icon: '🗑️',
      title: 'Abandon this game?',
      message: 'The saved game will be deleted from this device. This cannot be undone.',
      confirmLabel: 'Delete & exit to menu',
      cancelLabel: 'Keep playing',
      onConfirm: abandonGame
    };
    renderModal();
  }

  function requestNewFromMenu() {
    if (!state) { goSetupFresh(); return; }
    const unfinished = state.phase !== 'gameover';
    ui.modal = {
      type: 'confirm',
      tone: 'normal',
      icon: '🏁',
      title: 'Set up a new game?',
      message: unfinished
        ? 'Your current game stays saved on this device until you start the new game, so you can still come back to it.'
        : 'You will return to the player setup screen to choose players and a game format.',
      confirmLabel: 'Set up new game',
      cancelLabel: 'Back to menu',
      onConfirm: goSetupFresh
    };
    renderModal();
  }

  function dismissResults() {
    ui.resultsDismissed = true;
    ui.modal = null;
    renderModal();
    Sound.play('click');
  }

  /* ------------------------------------------------------------------ */
  /* Central click handler                                               */
  /* ------------------------------------------------------------------ */

  const ACTIONS = {
    /* menu */
    'menu-continue': function () { continueGame(); },
    'menu-new': function () { goSetupFresh(); },
    'open-rules': function () {
      ui.modal = { type: 'rules', from: ui.screen === 'game' && !ui.modal ? 'game' : null };
      renderModal();
      Sound.play('click');
    },
    'rules-close': function () { closeManualModal(); Sound.play('click'); },
    'toggle-sound': function () { toggleSound(); },
    'install-app': function () { promptInstall(); },

    /* setup */
    'setup-back': function () { ui.setup = null; ui.modal = null; showScreen('menu'); Sound.play('click'); },
    'setup-add': function () { setupAddPlayer(); },
    'setup-remove': function (el) { setupRemovePlayer(Number(el.getAttribute('data-index'))); },
    'setup-token-toggle': function (el) { setupToggleToken(Number(el.getAttribute('data-index'))); },
    'setup-token-pick': function (el) { setupPickToken(Number(el.getAttribute('data-index')), el.getAttribute('data-token')); },
    'mode-pick': function (el) {
      if (!ui.setup) return;
      ui.setup.modeId = D.modeById(el.getAttribute('data-mode')).id;
      savedModeId = ui.setup.modeId;
      saveSettings();
      renderSetup();
      Sound.play('click');
    },
    'setup-start': function () { setupStart(); },

    /* game shell */
    'open-menu': function () {
      if (!state) return;
      ui.modal = { type: 'menu' };
      renderModal();
      Sound.play('click');
    },
    'toggle-log': function () { ui.logCollapsed = !ui.logCollapsed; if (state) renderGame(); },
    'space-click': function (el) {
      if (busy || !state || ui.screen !== 'game') return;
      ui.modal = { type: 'property', spaceId: Number(el.getAttribute('data-space')) };
      renderModal();
      Sound.play('click');
    },

    /* turn console */
    'roll-dice': function () { doRoll(); },
    'buy-property': function () {
      if (busy || !state || !state.pendingBuy) return;
      const s = D.getSpace(state.pendingBuy.spaceId);
      const res = runSync(function () { return E.buyProperty(state); }, 'buy');
      if (res && s) toast('Bought ' + s.name + ' for ' + money(s.price) + '!', 'success');
    },
    'pass-buy': function () { runSync(function () { return E.passBuy(state); }, 'click'); },
    'end-turn': function () { doEndTurn(); },
    'pay-jail-fine': function () {
      const res = runSync(function () { return E.payJailFine(state); }, 'pay');
      if (res) toast('Fine paid — you are free to roll.');
    },
    'use-jail-card': function () {
      const res = runSync(function () { return E.useJailCard(state); }, 'card');
      if (res) toast('Pass used — you are free to roll.');
    },
    'open-manage': function () { openManage(); },
    'debt-manage': function () { openManage(); },
    'open-trade': function () { openTradeBuilder(); },
    'view-results': function () { ui.modal = { type: 'results' }; renderModal(); Sound.play('click'); },
    'rematch': function () { rematch(); },
    'menu-new-game': function () { goSetupFresh(); },
    'view-offer': function () { ui.modal = null; renderModal(); },

    /* automatic modals */
    'card-continue': function () { doApplyCard(); },
    'debt-pay': function () { doPayDebt(); },
    'debt-bankrupt': function () { doBankruptcy(); },
    'offer-accept': function () { acceptOffer(); },
    'offer-decline': function () { declineOffer(); },

    /* manage assets */
    'asset-action': function (el) { doAssetAction(el.getAttribute('data-op'), el.getAttribute('data-space')); },
    'manage-close': function () { closeManualModal(); Sound.play('click'); },

    /* trade composer */
    'trade-close': function () { closeManualModal(); Sound.play('click'); },
    'trade-propose': function () { proposeTradeFromDraft(); },

    /* misc modals */
    'property-close': function () { closeManualModal(); Sound.play('click'); },
    'modal-close': function () { closeManualModal(); Sound.play('click'); },

    /* pause menu */
    'menu-resume': function () { ui.modal = null; renderModal(); Sound.play('click'); },
    'menu-rules': function () { ui.modal = { type: 'rules', from: 'menu' }; renderModal(); Sound.play('click'); },
    'menu-save-exit': function () {
      saveGame();
      ui.modal = null;
      showScreen('menu');
      toast('Game saved on this device. See you soon!', 'success');
    },
    'menu-new': function () { requestNewFromMenu(); },
    'menu-abandon': function () { requestAbandon(); },

    /* confirm */
    'confirm-yes': function () {
      const m = ui.modal;
      if (!m || m.type !== 'confirm') return;
      ui.modal = null;
      Sound.play('click');
      if (typeof m.onConfirm === 'function') m.onConfirm();
      else renderModal();
    },
    'confirm-no': function () {
      const m = ui.modal;
      if (!m || m.type !== 'confirm') return;
      ui.modal = null;
      if (typeof m.cancel === 'function') m.cancel();
      else renderModal();
      Sound.play('click');
    },

    /* results */
    'results-close': function () { dismissResults(); },
    'results-rematch': function () { rematch(); },
    'results-new': function () { goSetupFresh(); },
    'results-menu': function () { goMainMenu(); }
  };

  function handleClick(ev) {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const actionEl = target.closest('[data-action]');
    if (!actionEl) {
      if (target.classList.contains('modal-backdrop') && target.getAttribute('data-backdrop') === '1') {
        closeManualModal();
      }
      return;
    }
    if (actionEl.disabled) return;
    const action = actionEl.getAttribute('data-action');
    const fn = ACTIONS[action];
    if (!fn) return;
    fn(actionEl, ev);
  }

  function handleInput(ev) {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    if (t.matches('[data-setup-name]')) {
      const i = Number(t.getAttribute('data-setup-name'));
      if (ui.setup && ui.setup.players[i]) ui.setup.players[i].name = t.value;
      return;
    }
    if (t.matches('[data-trade-cash]')) {
      const m = ui.modal;
      if (!m || m.type !== 'trade') return;
      const side = t.getAttribute('data-trade-cash');
      m[side === 'offer' ? 'offerCash' : 'requestCash'] = t.value;
      updateTradePreview();
    }
  }

  function handleChange(ev) {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const m = ui.modal;
    if (t.matches('[data-trade-partner]')) {
      if (!m || m.type !== 'trade') return;
      m.toId = Number(t.value);
      m.requestProps = [];
      m.requestCash = '';
      m.requestJail = 0;
      normalizeTradeDraft(m);
      renderModal();
      return;
    }
    if (t.matches('[data-trade-prop]')) {
      if (!m || m.type !== 'trade') return;
      const side = t.getAttribute('data-trade-prop');
      const id = Number(t.getAttribute('data-id'));
      const key = side === 'offer' ? 'offerProps' : 'requestProps';
      if (!Array.isArray(m[key])) m[key] = [];
      const idx = m[key].indexOf(id);
      if (t.checked && idx < 0) m[key].push(id);
      else if (!t.checked && idx >= 0) m[key].splice(idx, 1);
      renderModal();
      return;
    }
    if (t.matches('[data-trade-jail]')) {
      if (!m || m.type !== 'trade') return;
      const side = t.getAttribute('data-trade-jail');
      m[side === 'offer' ? 'offerJail' : 'requestJail'] = Math.max(0, Math.floor(Number(t.value) || 0));
      updateTradePreview();
      return;
    }
    if (t.matches('#trade-cash-offer, #trade-cash-request')) {
      // clamp on blur/change so the draft never exceeds available cash
      if (!m || m.type !== 'trade') return;
      const side = t.id === 'trade-cash-offer' ? 'offer' : 'request';
      const key = side === 'offer' ? 'offerCash' : 'requestCash';
      const p = side === 'offer' ? E.currentPlayer(state) : playerOf(m.toId);
      const max = p ? p.cash : 0;
      let v = toInt(m[key]);
      if (v > max) v = max;
      m[key] = v > 0 ? String(v) : '';
      t.value = m[key];
      updateTradePreview();
    }
  }

  function handleKeydown(ev) {
    if (ev.key !== 'Escape') return;
    if (ui.modal) {
      if (ui.modal.type === 'rules' && ev.repeat) return;
      closeManualModal();
      ev.preventDefault();
      return;
    }
    const root = $('#modal-root');
    const backdrop = root ? root.querySelector('.modal-backdrop') : null;
    if (backdrop && backdrop.getAttribute('data-backdrop') === '1' && state && state.phase === 'gameover' && state.result) {
      ui.resultsDismissed = true;
      renderModal();
      ev.preventDefault();
    }
  }

  /* ------------------------------------------------------------------ */
  /* PWA install prompt & service worker                                 */
  /* ------------------------------------------------------------------ */

  function promptInstall() {
    const prompt = ui.installPrompt;
    if (!prompt) {
      toast('To install, use your browser menu → “Add to Home screen” or “Install app”.');
      return;
    }
    ui.installPrompt = null;
    updateMenu();
    try {
      prompt.prompt();
      if (prompt.userChoice && prompt.userChoice.then) {
        prompt.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') toast('Installing Monopoly — enjoy offline game nights!', 'success');
        }).catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
  }

  function bindInstall() {
    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      ui.installPrompt = ev;
      updateMenu();
    });
    window.addEventListener('appinstalled', function () {
      ui.installPrompt = null;
      updateMenu();
      toast('Monopoly installed! You can launch it offline from your home screen.', 'success');
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline file mode or unsupported */ });
    });
  }

  function autosaveNow() {
    if (state && !busy && ui.screen === 'game') saveGame();
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  function init() {
    // Retired editions: drop their old storage keys so nothing stale lingers on this device.
    storageRemove('moonopoly.save.v1');
    storageRemove('moonopoly.settings.v1');
    const settings = completeSettings();
    soundOn = settings.sound;
    savedModeId = settings.modeId;
    if (FX && Sound) {
      Sound.setEnabled(soundOn);
      document.addEventListener('pointerdown', function unlock() {
        Sound.unlock();
      }, { once: true, passive: true });
    }
    const canvas = $('#starfield');
    if (canvas && FX) FX.initStarfield(canvas);

    ui.setup = defaultSetup();
    updateSoundUI();
    updateMenu();
    showScreen('menu');

    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleInput);
    document.addEventListener('change', handleChange);
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('resize', updateBoardUnit, { passive: true });
    if (window.ResizeObserver) {
      const wrap = $('#board-wrap');
      if (wrap) {
        try { new ResizeObserver(function () { updateBoardUnit(); }).observe(wrap); } catch (e) { /* ignore */ }
      }
    }
    window.addEventListener('pagehide', autosaveNow);
    window.addEventListener('beforeunload', autosaveNow);
    document.addEventListener('visibilitychange', function () { if (document.hidden) autosaveNow(); });

    bindInstall();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
