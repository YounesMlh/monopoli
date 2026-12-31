/* Monopoly — game rules engine. No DOM access: runs in the browser and in Node tests. */
(function (root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.MonopolyData;
  const SAVE_VERSION = 2;
  const LOG_LIMIT = 140;

  /* Translation hook: the app installs a translator so engine messages (logs, errors,
     build/trade reasons) follow the chosen language. Without one everything stays English. */
  let translator = null;
  function setTranslator(fn) { translator = typeof fn === 'function' ? fn : null; }
  function L(text, ...args) {
    if (translator) {
      try { return translator(text, ...args); } catch (e) { /* fall back to English */ }
    }
    if (!args.length) return text;
    return String(text).replace(/\{(\d+)\}/g, function (m, i) {
      const v = args[Number(i)];
      return v == null ? m : String(v);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                     */
  /* ------------------------------------------------------------------ */

  function formatMoney(n) {
    const sign = n < 0 ? '-' : '';
    const s = String(Math.abs(Math.round(n)));
    return sign + '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function clampInt(n, min, max, fallback) {
    n = Math.floor(Number(n));
    if (!isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function shuffle(list, rng) {
    const arr = list.slice();
    const rand = rng || Math.random;
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function stepsForward(from, to) {
    return (to - from + D.BOARD_SIZE) % D.BOARD_SIZE;
  }

  function rollDie(rng) {
    const rand = rng || Math.random;
    return 1 + Math.min(5, Math.floor(rand() * 6));
  }

  function rollDice(rng) {
    return [rollDie(rng), rollDie(rng)];
  }

  function getPlayer(state, id) {
    return state.players[id] || null;
  }

  function currentPlayer(state) {
    return state.players[state.active];
  }

  function alivePlayers(state) {
    return state.players.filter(function (p) { return !p.bankrupt; });
  }

  function addLog(state, text, type, playerId) {
    const entry = {
      id: state.nextLogId++,
      type: type || 'info',
      text: text,
      playerId: playerId == null ? null : playerId,
      round: state.round
    };
    state.log.push(entry);
    if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
    state.updatedAt = Date.now();
    return entry;
  }

  /* ------------------------------------------------------------------ */
  /* Game creation                                                       */
  /* ------------------------------------------------------------------ */

  function createGame(config) {
    config = config || {};
    const mode = D.modeById(config.modeId || 'classic');
    const rng = config.rng || Math.random;
    const input = Array.isArray(config.players) ? config.players : [];
    if (input.length < D.MIN_PLAYERS) throw new Error(L('Monopoly needs at least {0} players.', D.MIN_PLAYERS));
    if (input.length > D.MAX_PLAYERS) throw new Error(L('Monopoly supports up to {0} players.', D.MAX_PLAYERS));

    const usedTokens = {};
    const players = input.slice(0, D.MAX_PLAYERS).map(function (raw, i) {
      const name = String(raw && raw.name != null ? raw.name : '').trim().slice(0, 18) || L('Player {0}', i + 1);
      let token = raw && raw.token && D.TOKENS.some(function (t) { return t.icon === raw.token; }) ? raw.token : null;
      if (!token || usedTokens[token]) {
        token = D.TOKENS.find(function (t) { return !usedTokens[t.icon]; }).icon;
      }
      usedTokens[token] = true;
      return {
        id: i,
        name: name,
        token: token,
        color: (raw && raw.color) || D.PLAYER_COLORS[i % D.PLAYER_COLORS.length],
        cash: D.START_CASH,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        jailCards: 0,
        bankrupt: false
      };
    });

    const now = Date.now();
    const state = {
      version: SAVE_VERSION,
      createdAt: now,
      updatedAt: now,
      settings: {
        modeId: mode.id,
        modeType: mode.type,
        maxRounds: mode.rounds,
        startCash: D.START_CASH,
        goSalary: D.GO_SALARY,
        jailFine: D.JAIL_FINE
      },
      players: players,
      active: 0,
      round: 1,
      phase: 'roll',
      dice: null,
      lastRollTotal: 0,
      doublesCount: 0,
      turn: { doubles: false },
      pendingBuy: null,
      pendingCard: null,
      pendingDebt: null,
      pendingTrade: null,
      owned: {},
      decks: {
        chance: shuffle(D.CHANCE_CARDS.map(function (c) { return c.id; }), rng),
        chest: shuffle(D.CHEST_CARDS.map(function (c) { return c.id; }), rng)
      },
      log: [],
      nextLogId: 1,
      result: null,
      lastLanded: null
    };

    addLog(state, L('{0} — {1} players start at GO.', mode.name, players.length), 'start');
    addLog(state, L('Round 1 — {0} starts. Roll the dice!', players[0].name), 'turn', players[0].id);
    return state;
  }

  /* ------------------------------------------------------------------ */
  /* Queries                                                             */
  /* ------------------------------------------------------------------ */

  function ownedBy(state, playerId) {
    return Object.keys(state.owned)
      .map(Number)
      .filter(function (id) { return state.owned[id].owner === playerId; })
      .sort(function (a, b) { return a - b; });
  }

  function ownsGroup(state, playerId, groupId) {
    const ids = D.groupSpaces(groupId);
    if (!ids.length) return false;
    return ids.every(function (id) {
      const own = state.owned[id];
      return own && own.owner === playerId;
    });
  }

  function countOwnedOfType(state, playerId, type) {
    return Object.keys(state.owned).filter(function (id) {
      const own = state.owned[id];
      return own.owner === playerId && D.getSpace(Number(id)).type === type;
    }).length;
  }

  function getRent(state, spaceId, diceTotal) {
    const space = D.getSpace(Number(spaceId));
    const own = state.owned[spaceId];
    if (!space || !own || own.mortgaged) return 0;
    if (space.type === 'property') {
      if (own.houses > 0) return space.rent[own.houses];
      const base = space.rent[0];
      return ownsGroup(state, own.owner, space.group) ? base * 2 : base;
    }
    if (space.type === 'transport') {
      const count = countOwnedOfType(state, own.owner, 'transport');
      return 25 * Math.pow(2, Math.max(0, count - 1));
    }
    if (space.type === 'utility') {
      const count = countOwnedOfType(state, own.owner, 'utility');
      return (diceTotal || 0) * (count >= 2 ? 10 : 4);
    }
    return 0;
  }

  function netWorth(state, playerId) {
    const p = getPlayer(state, playerId);
    if (!p || p.bankrupt) return 0;
    let total = p.cash;
    Object.keys(state.owned).forEach(function (id) {
      const own = state.owned[id];
      if (own.owner !== playerId) return;
      const space = D.getSpace(Number(id));
      total += own.mortgaged ? Math.floor(space.price / 2) : space.price;
      if (space.type === 'property' && own.houses > 0) total += own.houses * space.houseCost;
    });
    return total;
  }

  function getBuildState(state, spaceId) {
    spaceId = Number(spaceId);
    const space = D.getSpace(spaceId);
    const own = state.owned[spaceId];
    if (!space || !own) return { owned: false };
    const owner = getPlayer(state, own.owner);
    const unmortgageCost = Math.ceil((space.mortgage * 11) / 10);
    const base = {
      owned: true,
      ownerId: own.owner,
      houses: own.houses,
      mortgaged: own.mortgaged,
      price: space.price,
      mortgageValue: space.mortgage,
      unmortgageCost: unmortgageCost,
      canBuild: false,
      canSell: false,
      canMortgage: false,
      canUnmortgage: false,
      buildReason: '',
      sellReason: '',
      mortgageReason: '',
      unmortgageReason: ''
    };
    if (space.type !== 'property') {
      base.canMortgage = own.houses === 0 && !own.mortgaged;
      base.mortgageReason = own.mortgaged ? L('Already mortgaged.') : L('Buildings must be sold first.');
      base.canUnmortgage = own.mortgaged && owner.cash >= unmortgageCost;
      base.unmortgageReason = !own.mortgaged ? L('Not mortgaged.') : (owner.cash < unmortgageCost ? L('Not enough cash.') : '');
      base.sellReason = L('Only houses can be sold.');
      base.buildReason = L('Only color-group properties can hold houses.');
      return base;
    }
    const group = D.GROUPS[space.group];
    const ids = D.groupSpaces(group.id);
    const full = ownsGroup(state, own.owner, group.id);
    const entries = ids.map(function (id) { return state.owned[id]; });
    const housesArr = entries.map(function (e) { return e ? e.houses : 0; });
    const minH = Math.min.apply(null, housesArr);
    const maxH = Math.max.apply(null, housesArr);
    const anyMortgaged = entries.some(function (e) { return !e || e.mortgaged; });
    const noBuildings = housesArr.every(function (h) { return h === 0; });

    base.canBuild = full && !anyMortgaged && own.houses < D.MAX_HABITATS && own.houses === minH;
    if (!full) base.buildReason = L('Own the whole color group first.');
    else if (anyMortgaged) base.buildReason = L('Unmortgage the whole group first.');
    else if (own.houses >= D.MAX_HABITATS) base.buildReason = L('Already a hotel.');
    else if (own.houses !== minH) base.buildReason = L('Build evenly across the group.');

    base.canSell = own.houses > 0 && own.houses === maxH;
    base.buildCost = space.houseCost;
    base.sellValue = Math.floor(space.houseCost / 2);
    base.sellReason = own.houses <= 0 ? L('No houses to sell.') : (own.houses !== maxH ? L('Sell evenly across the group.') : '');

    base.canMortgage = own.houses === 0 && !own.mortgaged && noBuildings;
    if (own.mortgaged) base.mortgageReason = L('Already mortgaged.');
    else if (own.houses > 0) base.mortgageReason = L('Sell houses first.');
    else if (!noBuildings) base.mortgageReason = L('Sell all houses in this group first.');
    else base.mortgageReason = '';

    base.canUnmortgage = own.mortgaged && owner.cash >= unmortgageCost;
    if (!own.mortgaged) base.unmortgageReason = L('Not mortgaged.');
    else if (owner.cash < unmortgageCost) base.unmortgageReason = L('Not enough cash.');
    else base.unmortgageReason = '';
    return base;
  }

  function nextPhaseAfterTurnAction(state) {
    const p = currentPlayer(state);
    return state.turn.doubles && !p.inJail ? 'roll' : 'action';
  }

  function isBusy(state) {
    return !!(state.pendingCard || state.pendingDebt || state.pendingTrade);
  }

  /* ------------------------------------------------------------------ */
  /* Money & landing resolution                                          */
  /* ------------------------------------------------------------------ */

  function charge(state, playerId, amount, options) {
    options = options || {};
    const p = getPlayer(state, playerId);
    const creditorId = options.creditorId == null ? null : options.creditorId;
    amount = Math.max(0, Math.round(amount));
    if (amount === 0) return true;
    if (p.cash >= amount) {
      p.cash -= amount;
      if (creditorId != null) {
        const creditor = getPlayer(state, creditorId);
        if (creditor) creditor.cash += amount;
      }
      return true;
    }
    const fallback = (state.turn.doubles && !p.inJail) ? 'roll' : 'action';
    const reasonKey = options.reason || 'payment';
    const reasonArgs = options.reasonArgs || [];
    state.pendingDebt = {
      playerId: p.id,
      amount: amount,
      reason: L(reasonKey, ...reasonArgs),
      reasonKey: reasonKey,
      reasonArgs: reasonArgs,
      reasonSpaceId: options.reasonSpaceId == null ? null : options.reasonSpaceId,
      creditorId: creditorId,
      after: options.after || { type: 'resume', phase: fallback }
    };
    state.phase = 'debt';
    addLog(state, L('{0} owes {1} ({2}) and must raise cash.', p.name, formatMoney(amount), state.pendingDebt.reason), 'danger', p.id);
    return false;
  }

  function localizeState(state) {
    if (!state) return state;
    const d = state.pendingDebt;
    if (d && typeof d.reasonKey === 'string') {
      const args = Array.isArray(d.reasonArgs) ? d.reasonArgs.slice() : [];
      if (d.reasonSpaceId != null) {
        const sp = D.getSpace(d.reasonSpaceId);
        // Re-derive the (possibly translated) space name so a mid-debt language switch never mixes languages.
        if (sp) { if (args.length) args[0] = sp.name; else d.reasonKey = sp.name; }
      }
      d.reason = L(d.reasonKey, ...args);
    }
    return state;
  }

  function goToJail(state, player) {
    player.pos = D.JAIL_INDEX;
    player.inJail = true;
    player.jailTurns = 0;
    state.turn.doubles = false;
    state.doublesCount = 0;
    state.phase = 'action';
  }

  function finalizeLanding(state) {
    if (!state) return;
    if (state.phase === 'gameover' || state.phase === 'debt') return;
    if (state.phase === 'buy' && state.pendingBuy) return;
    if (state.pendingCard || state.pendingTrade) return;
    const p = currentPlayer(state);
    if (p.bankrupt) return;
    state.phase = (state.turn.doubles && !p.inJail) ? 'roll' : 'action';
  }

  async function movePlayerForward(state, player, steps, hooks) {
    let passedGo = false;
    for (let i = 0; i < steps; i++) {
      const from = player.pos;
      player.pos = (player.pos + 1) % D.BOARD_SIZE;
      if (player.pos === 0) {
        passedGo = true;
        player.cash += state.settings.goSalary;
        addLog(state, L('{0} passed GO and collected {1}.', player.name, formatMoney(state.settings.goSalary)), 'money', player.id);
      }
      if (hooks && typeof hooks.step === 'function') {
        await hooks.step({
          playerId: player.id, from: from, to: player.pos,
          passedGo: player.pos === 0, index: i + 1, total: steps
        });
      }
    }
    return passedGo;
  }

  async function movePlayerBack(state, player, steps, hooks) {
    for (let i = 0; i < steps; i++) {
      const from = player.pos;
      player.pos = (player.pos - 1 + D.BOARD_SIZE) % D.BOARD_SIZE;
      if (hooks && typeof hooks.step === 'function') {
        await hooks.step({
          playerId: player.id, from: from, to: player.pos,
          passedGo: false, index: i + 1, total: steps
        });
      }
    }
  }

  function drawCard(state, deck) {
    const queue = state.decks[deck];
    if (!queue || !queue.length) {
      state.decks[deck] = shuffle((deck === 'chance' ? D.CHANCE_CARDS : D.CHEST_CARDS).map(function (c) { return c.id; }), Math.random);
    }
    const cardId = state.decks[deck].shift();
    state.decks[deck].push(cardId);
    state.pendingCard = { deck: deck, cardId: cardId };
    addLog(state, L('{0} draws a {1} card.', currentPlayer(state).name, D.DECK_NAMES[deck]), 'card', currentPlayer(state).id);
  }

  async function resolveLanding(state, rng, options) {
    options = options || {};
    const hooks = options.hooks || null;
    const diceTotal = options.diceTotal != null ? options.diceTotal : state.lastRollTotal;
    const p = currentPlayer(state);
    const space = D.getSpace(p.pos);
    state.lastLanded = p.pos;

    if (space.type === 'property' || space.type === 'transport' || space.type === 'utility') {
      const own = state.owned[space.id];
      if (!own) {
        if (p.cash >= space.price) {
          state.phase = 'buy';
          state.pendingBuy = { spaceId: space.id };
          addLog(state, L('{0} landed on {1} — for sale for {2}.', p.name, space.name, formatMoney(space.price)), 'land', p.id);
        } else {
          addLog(state, L('{0} landed on {1} but cannot afford {2}.', p.name, space.name, formatMoney(space.price)), 'land', p.id);
        }
      } else if (own.owner === p.id) {
        addLog(state, L('{0} is home at {1}.', p.name, space.name), 'land', p.id);
      } else if (own.mortgaged) {
        addLog(state, L('{0} is mortgaged — no rent is due.', space.name), 'land', p.id);
      } else {
        const owner = getPlayer(state, own.owner);
        const rent = getRent(state, space.id, diceTotal);
        const paid = charge(state, p.id, rent, { creditorId: owner.id, reason: 'Rent at {0}', reasonArgs: [space.name], reasonSpaceId: space.id });
        if (paid) addLog(state, L('{0} paid {1} rent to {2} at {3}.', p.name, formatMoney(rent), owner.name, space.name), 'rent', p.id);
      }
    } else if (space.type === 'tax') {
      const paid = charge(state, p.id, space.amount, { reason: space.name, reasonSpaceId: space.id });
      if (paid) addLog(state, L('{0} paid {1} for {2}.', p.name, formatMoney(space.amount), space.name), 'fee', p.id);
    } else if (space.type === 'chance' || space.type === 'chest') {
      drawCard(state, space.type);
    } else if (space.type === 'gotojail') {
      goToJail(state, p);
      addLog(state, L('{0} was sent directly to Jail!', p.name), 'jail', p.id);
    } else if (space.type === 'jail') {
      addLog(state, L('{0} is just visiting Jail.', p.name), 'land', p.id);
    } else if (space.type === 'parking') {
      addLog(state, L('{0} relaxes at Free Parking.', p.name), 'land', p.id);
    }
    // 'go' salary is handled by movement.
  }

  /* ------------------------------------------------------------------ */
  /* Rolling                                                             */
  /* ------------------------------------------------------------------ */

  async function performRoll(state, d1, d2, rng, hooks) {
    if (state.phase !== 'roll') return { ok: false, error: L('It is not time to roll.') };
    if (isBusy(state) || state.pendingBuy) return { ok: false, error: L('Resolve the current prompt first.') };
    const p = currentPlayer(state);
    if (!p || p.bankrupt) return { ok: false, error: L('No active player.') };

    d1 = clampInt(d1, 1, 6, 1);
    d2 = clampInt(d2, 1, 6, 1);
    const total = d1 + d2;
    const isDouble = d1 === d2;
    state.dice = [d1, d2];
    state.lastRollTotal = total;

    // --- In Jail ---
    if (p.inJail) {
      if (isDouble) {
        p.inJail = false;
        p.jailTurns = 0;
        state.turn.doubles = false;
        state.doublesCount = 0;
        addLog(state, L('{0} rolled doubles ({1} + {2}) and got out of Jail!', p.name, d1, d2), 'jail', p.id);
        await movePlayerForward(state, p, total, hooks);
        await resolveLanding(state, rng, { diceTotal: total, hooks: hooks });
        finalizeLanding(state);
        return { ok: true, dice: [d1, d2], total: total, double: true, moved: true, escaped: true };
      }

      p.jailTurns += 1;
      state.turn.doubles = false;
      state.doublesCount = 0;
      if (p.jailTurns < D.JAIL_MAX_TURNS) {
        state.phase = 'action';
        addLog(state, L('{0} rolled {1} in Jail — no doubles ({2}/{3}).', p.name, total, p.jailTurns, D.JAIL_MAX_TURNS), 'jail', p.id);
        return { ok: true, dice: [d1, d2], total: total, double: false, moved: false, jailTurns: p.jailTurns };
      }

      // Third failed attempt: the fine is mandatory, then the player moves.
      const fine = state.settings.jailFine;
      const paid = charge(state, p.id, fine, {
        reason: 'Jail release fine',
        after: { type: 'jailMove', steps: total }
      });
      if (!paid) {
        return { ok: true, dice: [d1, d2], total: total, double: false, moved: false, debt: true, forcedFine: true };
      }
      p.inJail = false;
      p.jailTurns = 0;
      addLog(state, L('{0} paid the {1} fine after three tries and leaves Jail.', p.name, formatMoney(fine)), 'jail', p.id);
      await movePlayerForward(state, p, total, hooks);
      await resolveLanding(state, rng, { diceTotal: total, hooks: hooks });
      finalizeLanding(state);
      return { ok: true, dice: [d1, d2], total: total, double: false, moved: true, forcedFine: true };
    }

    // --- Normal roll ---
    if (isDouble) {
      state.doublesCount += 1;
      if (state.doublesCount >= 3) {
        addLog(state, L('{0} rolled a third double in a row — straight to Jail!', p.name), 'jail', p.id);
        goToJail(state, p);
        return { ok: true, dice: [d1, d2], total: total, double: true, moved: false, tripleJail: true };
      }
      state.turn.doubles = true;
    } else {
      state.doublesCount = 0;
      state.turn.doubles = false;
    }

    addLog(state, isDouble ? L('{0} rolled {1} + {2} = {3} (doubles!)', p.name, d1, d2, total) : L('{0} rolled {1} + {2} = {3}', p.name, d1, d2, total), 'roll', p.id);
    await movePlayerForward(state, p, total, hooks);
    await resolveLanding(state, rng, { diceTotal: total, hooks: hooks });
    finalizeLanding(state);
    return { ok: true, dice: [d1, d2], total: total, double: isDouble, moved: true };
  }

  /* ------------------------------------------------------------------ */
  /* Cards                                                               */
  /* ------------------------------------------------------------------ */

  function countBuildings(state, playerId) {
    let houses = 0, hotels = 0;
    Object.keys(state.owned).forEach(function (id) {
      const own = state.owned[id];
      if (own.owner !== playerId) return;
      if (own.houses === 5) hotels += 1;
      else houses += own.houses;
    });
    return { houses: houses, hotels: hotels };
  }

  async function applyPendingCard(state, rng, hooks) {
    if (!state.pendingCard) return { ok: false, error: L('No card to resolve.') };
    const pending = state.pendingCard;
    const card = D.getCard(pending.cardId);
    if (!card) { state.pendingCard = null; finalizeLanding(state); return { ok: false, error: L('Unknown card.') }; }
    state.pendingCard = null;
    const p = currentPlayer(state);
    const eff = card.effect;
    addLog(state, L('{0} — {1}: {2}', p.name, card.title, card.text), 'card', p.id);

    if (eff.type === 'advanceTo') {
      const steps = stepsForward(p.pos, eff.space);
      if (steps > 0) await movePlayerForward(state, p, steps, hooks);
      await resolveLanding(state, rng, { diceTotal: state.lastRollTotal, hooks: hooks });
    } else if (eff.type === 'moveBack') {
      await movePlayerBack(state, p, eff.steps, hooks);
      await resolveLanding(state, rng, { diceTotal: state.lastRollTotal, hooks: hooks });
    } else if (eff.type === 'gotoJail') {
      goToJail(state, p);
      addLog(state, L('{0} is sent directly to Jail.', p.name), 'jail', p.id);
    } else if (eff.type === 'collect') {
      p.cash += eff.amount;
      addLog(state, L('{0} collected {1}.', p.name, formatMoney(eff.amount)), 'money', p.id);
    } else if (eff.type === 'pay') {
      const paid = charge(state, p.id, eff.amount, { reason: card.title });
      if (paid) addLog(state, L('{0} paid {1}.', p.name, formatMoney(eff.amount)), 'fee', p.id);
    } else if (eff.type === 'repair') {
      const b = countBuildings(state, p.id);
      const cost = b.houses * eff.perHouse + b.hotels * eff.perHotel;
      if (cost <= 0) {
        addLog(state, L('{0} has no houses to repair — nothing to pay.', p.name), 'info', p.id);
      } else {
        const paid = charge(state, p.id, cost, { reason: card.title });
        if (paid) addLog(state, L('{0} paid {1} for repairs ({2} houses, {3} hotels).', p.name, formatMoney(cost), b.houses, b.hotels), 'fee', p.id);
      }
    } else if (eff.type === 'collectBuildings') {
      const b = countBuildings(state, p.id);
      const gain = b.houses * eff.perHouse + b.hotels * eff.perHotel;
      if (gain <= 0) {
        addLog(state, L('{0} has no buildings yet — no dividend this time.', p.name), 'info', p.id);
      } else {
        p.cash += gain;
        addLog(state, L('{0} collected {1} in property dividends.', p.name, formatMoney(gain)), 'money', p.id);
      }
    } else if (eff.type === 'getOutFree') {
      p.jailCards += 1;
      addLog(state, L('{0} keeps a Get Out of Jail Free card.', p.name), 'card', p.id);
    }

    if (state.phase !== 'gameover' && state.phase !== 'debt') finalizeLanding(state);
    return { ok: true, card: card };
  }

  /* ------------------------------------------------------------------ */
  /* Buying & ending turns                                               */
  /* ------------------------------------------------------------------ */

  function buyProperty(state) {
    if (state.phase !== 'buy' || !state.pendingBuy) return { ok: false, error: L('Nothing to buy right now.') };
    const p = currentPlayer(state);
    const space = D.getSpace(state.pendingBuy.spaceId);
    const price = space.price;
    if (p.cash < price) return { ok: false, error: L('Not enough cash to buy {0}.', space.name) };
    if (state.owned[space.id]) return { ok: false, error: L('{0} already has an owner.', space.name) };
    p.cash -= price;
    state.owned[space.id] = { owner: p.id, houses: 0, mortgaged: false };
    state.pendingBuy = null;
    addLog(state, L('{0} bought {1} for {2}.', p.name, space.name, formatMoney(price)), 'buy', p.id);
    finalizeLanding(state);
    return { ok: true };
  }

  function passBuy(state) {
    if (state.phase !== 'buy' || !state.pendingBuy) return { ok: false, error: L('Nothing to pass on right now.') };
    const space = D.getSpace(state.pendingBuy.spaceId);
    const p = currentPlayer(state);
    state.pendingBuy = null;
    addLog(state, L('{0} passed on {1}.', p.name, space.name), 'pass', p.id);
    finalizeLanding(state);
    return { ok: true };
  }

  function payJailFine(state) {
    if (state.phase !== 'roll' || isBusy(state) || state.pendingBuy) return { ok: false, error: L('You cannot pay the fine right now.') };
    const p = currentPlayer(state);
    if (!p.inJail) return { ok: false, error: L('You are not in Jail.') };
    const fine = state.settings.jailFine;
    if (p.cash < fine) return { ok: false, error: L('Not enough cash. Mortgage a property or try rolling doubles.') };
    p.cash -= fine;
    p.inJail = false;
    p.jailTurns = 0;
    addLog(state, L('{0} paid {1} to leave Jail.', p.name, formatMoney(fine)), 'jail', p.id);
    return { ok: true };
  }

  function useJailCard(state) {
    if (state.phase !== 'roll' || isBusy(state) || state.pendingBuy) return { ok: false, error: L('You cannot use a Get Out of Jail Free card right now.') };
    const p = currentPlayer(state);
    if (!p.inJail) return { ok: false, error: L('You are not in Jail.') };
    if (p.jailCards <= 0) return { ok: false, error: L('You do not have a Get Out of Jail Free card.') };
    p.jailCards -= 1;
    p.inJail = false;
    p.jailTurns = 0;
    addLog(state, L('{0} used a Get Out of Jail Free card.', p.name), 'jail', p.id);
    return { ok: true };
  }

  function finishGame(state, reason) {
    state.phase = 'gameover';
    state.pendingBuy = null;
    state.pendingCard = null;
    state.pendingDebt = null;
    state.pendingTrade = null;

    const rankings = state.players.map(function (p) {
      return {
        playerId: p.id,
        name: p.name,
        bankrupt: p.bankrupt,
        netWorth: p.bankrupt ? 0 : netWorth(state, p.id),
        cash: p.cash,
        properties: p.bankrupt ? 0 : ownedBy(state, p.id).length
      };
    }).sort(function (a, b) {
      if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
      if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
      if (b.cash !== a.cash) return b.cash - a.cash;
      return a.playerId - b.playerId;
    });

    const solvent = rankings.filter(function (r) { return !r.bankrupt; });
    const top = solvent.length ? Math.max.apply(null, solvent.map(function (r) { return r.netWorth; })) : 0;
    // Last Tycoon: the surviving player(s) win. Round-limited: highest net worth wins (ties share the crown).
    const winnerIds = solvent.filter(function (r) { return r.netWorth === top; }).map(function (r) { return r.playerId; });

    state.result = {
      reason: reason,
      rankings: rankings,
      winnerIds: winnerIds,
      winningWorth: top,
      round: state.settings.modeType === 'rounds' ? state.settings.maxRounds : state.round,
      finishedAt: Date.now()
    };
    const names = winnerIds.map(function (id) { return state.players[id].name; }).join(' & ');
    addLog(state, L('Game over — {0} wins with {1} net worth!', names, formatMoney(top)), 'win', winnerIds[0]);
  }

  function advanceTurn(state) {
    const n = state.players.length;
    let next = -1, steps = 0;
    for (let k = 1; k <= n; k++) {
      const cand = (state.active + k) % n;
      if (!state.players[cand].bankrupt) { next = cand; steps = k; break; }
    }
    if (next === -1) { finishGame(state, 'last-tycoon'); return; }
    const wrapped = state.active + steps >= n;
    state.active = next;
    if (wrapped) {
      state.round += 1;
      if (state.settings.modeType === 'rounds' && state.round > state.settings.maxRounds) {
        finishGame(state, 'rounds');
        return;
      }
    }
    state.phase = 'roll';
    state.dice = null;
    state.lastRollTotal = 0;
    state.doublesCount = 0;
    state.turn.doubles = false;
    state.pendingBuy = null;
    state.pendingCard = null;
    state.pendingDebt = null;
    state.pendingTrade = null;
    state.lastLanded = null;
    const p = currentPlayer(state);
    addLog(state, L('Round {0} — {1}’s turn.', state.round, p.name), 'turn', p.id);
  }

  function endTurn(state) {
    if (state.phase !== 'action') return { ok: false, error: L('Resolve the current prompt before ending your turn.') };
    if (isBusy(state)) return { ok: false, error: L('Resolve the current card, debt, or trade first.') };
    const p = currentPlayer(state);
    if (p.inJail && p.jailTurns === 0) {
      // Player was sent to Jail this turn (or chose to stay) — nothing else to do.
    }
    advanceTurn(state);
    return { ok: true };
  }

  /* ------------------------------------------------------------------ */
  /* Debt & bankruptcy                                                   */
  /* ------------------------------------------------------------------ */

  async function payDebt(state, rng, hooks) {
    if (state.phase !== 'debt' || !state.pendingDebt) return { ok: false, error: L('No debt to pay.') };
    const debt = state.pendingDebt;
    const p = currentPlayer(state);
    if (p.cash < debt.amount) return { ok: false, error: L('You still need {0} more.', formatMoney(debt.amount - p.cash)) };
    p.cash -= debt.amount;
    if (debt.creditorId != null) {
      const creditor = getPlayer(state, debt.creditorId);
      if (creditor) creditor.cash += debt.amount;
    }
    state.pendingDebt = null;
    addLog(state, L('{0} paid {1} ({2}).', p.name, formatMoney(debt.amount), debt.reason), 'money', p.id);

    if (debt.after && debt.after.type === 'jailMove') {
      p.inJail = false;
      p.jailTurns = 0;
      state.turn.doubles = false;
      state.doublesCount = 0;
      state.phase = 'roll'; // neutral phase while the release move + landing resolve

      addLog(state, L('{0} is released from Jail and moves {1} spaces.', p.name, debt.after.steps), 'jail', p.id);
      await movePlayerForward(state, p, debt.after.steps, hooks);
      await resolveLanding(state, rng, { diceTotal: state.lastRollTotal || debt.after.steps, hooks: hooks });
      finalizeLanding(state);
    } else {
      state.phase = (debt.after && debt.after.phase) || ((state.turn.doubles && !p.inJail) ? 'roll' : 'action');
    }
    return { ok: true };
  }

  function declareBankruptcy(state) {
    if (state.phase !== 'debt' || !state.pendingDebt) return { ok: false, error: L('No debt to settle.') };
    const p = currentPlayer(state);
    const debt = state.pendingDebt;
    const creditor = debt.creditorId != null ? getPlayer(state, debt.creditorId) : null;

    // Sell every house and hotel back to the bank at half price.
    let saleTotal = 0;
    ownedBy(state, p.id).forEach(function (id) {
      const own = state.owned[id];
      if (own.houses > 0) {
        const space = D.getSpace(id);
        saleTotal += own.houses * Math.floor(space.houseCost / 2);
        own.houses = 0;
      }
    });
    p.cash += saleTotal;
    if (saleTotal > 0) addLog(state, L('{0}’s buildings were auctioned for {1}.', p.name, formatMoney(saleTotal)), 'money', p.id);

    state.pendingDebt = null;
    state.pendingBuy = null;
    state.pendingCard = null;
    state.pendingTrade = null;

    if (creditor && creditor.id !== p.id && !creditor.bankrupt) {
      const transferredCash = p.cash;
      creditor.cash += transferredCash;
      creditor.jailCards += p.jailCards;
      p.cash = 0;
      p.jailCards = 0;
      const props = ownedBy(state, p.id);
      props.forEach(function (id) { state.owned[id].owner = creditor.id; });
      addLog(state, L('{0} went bankrupt. {1} receives {2} and {3}.', p.name, creditor.name, formatMoney(transferredCash), L(props.length === 1 ? '{0} property' : '{0} properties', props.length)), 'bankrupt', p.id);
    } else {
      ownedBy(state, p.id).forEach(function (id) { delete state.owned[id]; });
      p.cash = 0;
      p.jailCards = 0;
      addLog(state, L('{0} went bankrupt. Their properties return to the bank.', p.name), 'bankrupt', p.id);
    }

    p.bankrupt = true;
    p.inJail = false;
    p.jailTurns = 0;
    state.phase = 'action';

    if (alivePlayers(state).length <= 1) {
      finishGame(state, 'last-tycoon');
      return { ok: true, gameOver: true };
    }
    advanceTurn(state);
    return { ok: true, gameOver: state.phase === 'gameover' };
  }

  /* ------------------------------------------------------------------ */
  /* Buildings & mortgages                                               */
  /* ------------------------------------------------------------------ */

  function guardAssetAction(state, spaceId, phases) {
    if (!state || state.phase === 'gameover') return { ok: false, error: L('The game is over.') };
    if (state.pendingCard || state.pendingTrade) return { ok: false, error: L('Resolve the card or trade offer first.') };
    if (Array.isArray(phases) && phases.indexOf(state.phase) === -1) {
      if (state.phase === 'buy') return { ok: false, error: L('Buy or pass on this property first.') };
      if (state.phase === 'debt') return { ok: false, error: L('You can only sell houses or mortgage property while settling a debt.') };
      return { ok: false, error: L('You cannot do that right now.') };
    }
    const p = currentPlayer(state);
    if (!p || p.bankrupt) return { ok: false, error: L('No active player.') };
    const own = state.owned[spaceId];
    if (!own) return { ok: false, error: L('That property is unowned.') };
    if (own.owner !== p.id) return { ok: false, error: L('You can only manage your own properties.') };
    return { ok: true, p: p, own: own, space: D.getSpace(Number(spaceId)) };
  }

  function buildHabitat(state, spaceId) {
    const g = guardAssetAction(state, Number(spaceId), ['roll', 'action']);
    if (!g.ok) return g;
    const bs = getBuildState(state, Number(spaceId));
    if (!bs.canBuild) return { ok: false, error: bs.buildReason || L('You cannot build here.') };
    if (g.p.cash < bs.buildCost) return { ok: false, error: L('Not enough cash to build (need {0}).', formatMoney(bs.buildCost)) };
    g.p.cash -= bs.buildCost;
    g.own.houses += 1;
    if (g.own.houses === 5) addLog(state, L('{0} upgraded {1} to a Hotel for {2}.', g.p.name, g.space.name, formatMoney(bs.buildCost)), 'build', g.p.id);
    else addLog(state, L('{0} built house {1} on {2} for {3}.', g.p.name, g.own.houses, g.space.name, formatMoney(bs.buildCost)), 'build', g.p.id);
    return { ok: true, houses: g.own.houses };
  }

  function sellHabitat(state, spaceId) {
    const g = guardAssetAction(state, Number(spaceId), ['roll', 'action', 'debt']);
    if (!g.ok) return g;
    const bs = getBuildState(state, Number(spaceId));
    if (!bs.canSell) return { ok: false, error: bs.sellReason || L('You cannot sell a house here.') };
    g.own.houses -= 1;
    g.p.cash += bs.sellValue;
    addLog(state, L('{0} sold a house on {1} for {2}.', g.p.name, g.space.name, formatMoney(bs.sellValue)), 'build', g.p.id);
    return { ok: true, houses: g.own.houses };
  }

  function mortgageProperty(state, spaceId) {
    const g = guardAssetAction(state, Number(spaceId), ['roll', 'action', 'debt']);
    if (!g.ok) return g;
    const bs = getBuildState(state, Number(spaceId));
    if (!bs.canMortgage) return { ok: false, error: bs.mortgageReason || L('You cannot mortgage this property.') };
    g.own.mortgaged = true;
    g.p.cash += g.space.mortgage;
    addLog(state, L('{0} mortgaged {1} for {2}.', g.p.name, g.space.name, formatMoney(g.space.mortgage)), 'build', g.p.id);
    return { ok: true };
  }

  function unmortgageProperty(state, spaceId) {
    const g = guardAssetAction(state, Number(spaceId), ['roll', 'action', 'debt']);
    if (!g.ok) return g;
    const bs = getBuildState(state, Number(spaceId));
    if (!g.own.mortgaged) return { ok: false, error: L('That property is not mortgaged.') };
    if (g.p.cash < bs.unmortgageCost) return { ok: false, error: L('Need {0} to unmortgage {1}.', formatMoney(bs.unmortgageCost), g.space.name) };
    g.p.cash -= bs.unmortgageCost;
    g.own.mortgaged = false;
    addLog(state, L('{0} unmortgaged {1} for {2}.', g.p.name, g.space.name, formatMoney(bs.unmortgageCost)), 'build', g.p.id);
    return { ok: true };
  }

  /* ------------------------------------------------------------------ */
  /* Trading                                                             */
  /* ------------------------------------------------------------------ */

  function cleanIdList(list) {
    if (!Array.isArray(list)) return [];
    const seen = {};
    return list.map(Number).filter(function (id) {
      if (!isFinite(id) || seen[id]) return false;
      seen[id] = true;
      return true;
    }).sort(function (a, b) { return a - b; });
  }

  function validateTrade(state, trade) {
    if (!trade) return L('No trade offer.');
    const from = getPlayer(state, trade.fromId), to = getPlayer(state, trade.toId);
    if (!from || !to || from.bankrupt || to.bankrupt) return L('Both traders must still be in the game.');
    if (from.id === to.id) return L('Pick a different trade partner.');
    if (trade.offerCash < 0 || trade.requestCash < 0) return L('Cash offers cannot be negative.');
    if (!isFinite(trade.offerCash) || !isFinite(trade.requestCash)) return L('Cash offers must be numbers.');
    if (trade.offerCash > from.cash) return L('{0} does not have {1}.', from.name, formatMoney(trade.offerCash));
    if (trade.requestCash > to.cash) return L('{0} does not have {1}.', to.name, formatMoney(trade.requestCash));
    if (trade.offerJail < 0 || trade.offerJail > from.jailCards) return L('{0} does not have that many Get Out of Jail Free cards.', from.name);
    if (trade.requestJail < 0 || trade.requestJail > to.jailCards) return L('{0} does not have that many Get Out of Jail Free cards.', to.name);
    for (let i = 0; i < trade.offerProps.length; i++) {
      const own = state.owned[trade.offerProps[i]];
      if (!own || own.owner !== from.id) return L('A property offered by {0} is no longer theirs.', from.name);
      if (own.houses > 0) return L('Sell houses on {0} before trading it.', D.getSpace(trade.offerProps[i]).name);
    }
    for (let j = 0; j < trade.requestProps.length; j++) {
      const own2 = state.owned[trade.requestProps[j]];
      if (!own2 || own2.owner !== to.id) return L('A property requested from {0} is no longer theirs.', to.name);
      if (own2.houses > 0) return L('Sell houses on {0} before trading it.', D.getSpace(trade.requestProps[j]).name);
    }
    const totalItems = trade.offerProps.length + trade.requestProps.length + trade.offerCash + trade.requestCash + trade.offerJail + trade.requestJail;
    if (totalItems <= 0) return L('Add at least one property, card, or cash amount to the offer.');
    return null;
  }

  function tradeSideText(props, cash, jail) {
    const parts = [];
    if (props.length) parts.push(props.map(function (id) { return D.getSpace(id).name; }).join(', '));
    if (cash > 0) parts.push(formatMoney(cash));
    if (jail > 0) parts.push(L(jail > 1 ? '{0} Get Out of Jail Free cards' : 'Get Out of Jail Free card', jail));
    return parts.length ? parts.join(' + ') : L('nothing');
  }

  function describeTrade(state, trade) {
    const from = getPlayer(state, trade.fromId), to = getPlayer(state, trade.toId);
    if (!from || !to) return L('Trade');
    return L('{0} gives {1} to {2} for {3}.', from.name, tradeSideText(trade.offerProps, trade.offerCash, trade.offerJail),
      to.name, tradeSideText(trade.requestProps, trade.requestCash, trade.requestJail));
  }

  function proposeTrade(state, raw) {
    if (state.phase !== 'roll' && state.phase !== 'action') return { ok: false, error: L('Trades can only be proposed before rolling or after a landing is resolved.') };
    if (isBusy(state) || state.pendingBuy) return { ok: false, error: L('Finish the current prompt before proposing a trade.') };
    const from = currentPlayer(state);
    const trade = {
      fromId: from.id,
      toId: Number(raw && raw.toId),
      offerProps: cleanIdList(raw && raw.offerProps),
      requestProps: cleanIdList(raw && raw.requestProps),
      offerCash: Math.max(0, Math.floor(Number(raw && raw.offerCash) || 0)),
      requestCash: Math.max(0, Math.floor(Number(raw && raw.requestCash) || 0)),
      offerJail: clampInt(raw && raw.offerJail, 0, 99, 0),
      requestJail: clampInt(raw && raw.requestJail, 0, 99, 0),
      createdAt: Date.now()
    };
    if (trade.toId !== from.id && getPlayer(state, trade.toId)) {
      const partner = getPlayer(state, trade.toId);
      trade.offerJail = Math.min(trade.offerJail, from.jailCards);
      trade.requestJail = Math.min(trade.requestJail, partner.jailCards);
    }
    const err = validateTrade(state, trade);
    if (err) return { ok: false, error: err };
    if (trade.toId === from.id) return { ok: false, error: L('Pick a different trade partner.') };
    state.pendingTrade = trade;
    addLog(state, L('{0} sent a trade offer to {1}.', from.name, getPlayer(state, trade.toId).name), 'trade', from.id);
    return { ok: true };
  }

  function acceptTrade(state) {
    if (!state.pendingTrade) return { ok: false, error: L('No trade offer to accept.') };
    const trade = state.pendingTrade;
    const err = validateTrade(state, trade);
    if (err) { state.pendingTrade = null; return { ok: false, error: err }; }
    const from = getPlayer(state, trade.fromId), to = getPlayer(state, trade.toId);
    from.cash = from.cash - trade.offerCash + trade.requestCash;
    to.cash = to.cash - trade.requestCash + trade.offerCash;
    from.jailCards = from.jailCards - trade.offerJail + trade.requestJail;
    to.jailCards = to.jailCards - trade.requestJail + trade.offerJail;
    trade.offerProps.forEach(function (id) { state.owned[id].owner = to.id; });
    trade.requestProps.forEach(function (id) { state.owned[id].owner = from.id; });
    const text = describeTrade(state, trade);
    state.pendingTrade = null;
    addLog(state, L('Trade accepted — {0}', text), 'trade', from.id);
    return { ok: true, summary: text };
  }

  function rejectTrade(state) {
    if (!state.pendingTrade) return { ok: false, error: L('No trade offer to decline.') };
    const trade = state.pendingTrade;
    const from = getPlayer(state, trade.fromId), to = getPlayer(state, trade.toId);
    state.pendingTrade = null;
    addLog(state, L('{0} declined {1}’s trade offer.', to.name, from.name), 'trade', to.id);
    return { ok: true };
  }

  /* ------------------------------------------------------------------ */
  /* Persistence                                                         */
  /* ------------------------------------------------------------------ */

  function serialize(state) {
    return JSON.stringify(state);
  }

  function deserialize(json) {
    try {
      const state = typeof json === 'string' ? JSON.parse(json) : json;
      if (!state || state.version !== SAVE_VERSION) return null;
      if (!Array.isArray(state.players) || state.players.length < D.MIN_PLAYERS || state.players.length > D.MAX_PLAYERS) return null;
      if (!state.players.every(function (p) { return typeof p.id === 'number' && typeof p.cash === 'number' && typeof p.pos === 'number'; })) return null;
      if (!state.owned || typeof state.owned !== 'object') return null;
      if (!state.decks || !Array.isArray(state.decks.chance) || !Array.isArray(state.decks.chest)) return null;
      if (!state.settings || !state.settings.modeType) return null;
      if (!Array.isArray(state.log)) state.log = [];
      if (typeof state.nextLogId !== 'number') state.nextLogId = state.log.length + 1;
      if (state.active == null || !state.players[state.active]) return null;
      return state;
    } catch (e) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Exports                                                             */
  /* ------------------------------------------------------------------ */

  const api = {
    SAVE_VERSION: SAVE_VERSION,
    setTranslator: setTranslator,
    localizeState: localizeState,
    formatMoney: formatMoney,
    shuffle: shuffle,
    stepsForward: stepsForward,
    rollDice: rollDice,
    createGame: createGame,
    getPlayer: getPlayer,
    currentPlayer: currentPlayer,
    alivePlayers: alivePlayers,
    addLog: addLog,
    ownedBy: ownedBy,
    ownsGroup: ownsGroup,
    getRent: getRent,
    netWorth: netWorth,
    getBuildState: getBuildState,
    isBusy: isBusy,
    countBuildings: countBuildings,
    performRoll: performRoll,
    applyPendingCard: applyPendingCard,
    buyProperty: buyProperty,
    passBuy: passBuy,
    endTurn: endTurn,
    payJailFine: payJailFine,
    useJailCard: useJailCard,
    payDebt: payDebt,
    declareBankruptcy: declareBankruptcy,
    buildHabitat: buildHabitat,
    sellHabitat: sellHabitat,
    mortgageProperty: mortgageProperty,
    unmortgageProperty: unmortgageProperty,
    proposeTrade: proposeTrade,
    acceptTrade: acceptTrade,
    rejectTrade: rejectTrade,
    describeTrade: describeTrade,
    serialize: serialize,
    deserialize: deserialize
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MonopolyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
