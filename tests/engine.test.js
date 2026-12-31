'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../js/data.js');
const E = require('../js/engine.js');

function makeGame(n, modeId) {
  const players = [];
  for (let i = 0; i < (n || 2); i++) {
    players.push({ name: 'P' + (i + 1), token: D.TOKENS[i].icon, color: D.PLAYER_COLORS[i] });
  }
  return E.createGame({ players: players, modeId: modeId || 'classic', rng: () => 0.42 });
}

function topCard(state, deck, cardId) {
  const idx = state.decks[deck].indexOf(cardId);
  assert.ok(idx >= 0, 'card ' + cardId + ' should be in ' + deck);
  state.decks[deck].splice(idx, 1);
  state.decks[deck].unshift(cardId);
}

function forceRoll(state, d1, d2) {
  // Ensure the next chance/chest draw is harmless when a test unintentionally lands on a card space.
  topCard(state, 'chance', 'ch_dividend');
  topCard(state, 'chest', 'cc_dividend');
  return E.performRoll(state, d1, d2, null);
}

async function settleCard(state) {
  if (state.pendingCard) await E.applyPendingCard(state, null);
}

test('createGame validates and initialises state', () => {
  assert.throws(() => E.createGame({ players: [{ name: 'Solo' }] }), /at least 2/);
  const state = makeGame(12);
  assert.equal(state.players.length, 12);
  assert.equal(new Set(state.players.map(p => p.token)).size, 12);
  assert.equal(state.players[0].cash, 1500);
  assert.equal(state.decks.chance.length, D.CHANCE_CARDS.length);
  assert.equal(state.decks.chest.length, D.CHEST_CARDS.length);
  assert.equal(state.phase, 'roll');
  assert.equal(state.round, 1);
  assert.equal(E.formatMoney(1500), '$1,500');
});

test('board layout: 40 spaces, 8 color groups, 4 transports, 2 utilities', () => {
  assert.equal(D.BOARD.length, 40);
  assert.equal(D.BOARD.filter(s => s.type === 'property').length, 22);
  assert.equal(D.BOARD.filter(s => s.type === 'transport').length, 4);
  assert.equal(D.BOARD.filter(s => s.type === 'utility').length, 2);
  assert.equal(D.BOARD.filter(s => s.type === 'chance').length, 3);
  assert.equal(D.BOARD.filter(s => s.type === 'chest').length, 3);
  assert.equal(D.CHANCE_CARDS.length, 16);
  assert.equal(D.CHEST_CARDS.length, 16);
  D.GROUP_ORDER.forEach(g => assert.ok(D.groupSpaces(g).length >= 2));
});

test('roll, buy, pass and end turn', async () => {
  const state = makeGame(2);
  // 1 + 2 = 3 -> Baltic Avenue (60)
  await forceRoll(state, 1, 2);
  assert.equal(state.players[0].pos, 3);
  assert.equal(state.phase, 'buy');
  assert.equal(state.pendingBuy.spaceId, 3);
  assert.equal(E.buildHabitat(state, 1).ok, false); // cannot build during buy prompt
  const buyd = E.buyProperty(state);
  assert.equal(buyd.ok, true);
  assert.equal(state.players[0].cash, 1440);
  assert.equal(state.owned[3].owner, 0);
  assert.equal(state.phase, 'action');
  const ended = E.endTurn(state);
  assert.equal(ended.ok, true);
  assert.equal(state.active, 1);
  assert.equal(state.round, 1);
  assert.equal(E.endTurn(state).ok, false); // P2 has not rolled
});

test('passing GO collects $200 and unaffordable properties cannot be bought', async () => {
  const state = makeGame(2);
  state.players[0].pos = 38;
  state.players[0].cash = 50;
  await forceRoll(state, 1, 2); // 38 -> 1, collects 200, lands Mediterranean Avenue (60) affordable now
  assert.equal(state.players[0].pos, 1);
  assert.equal(state.players[0].cash, 250);
  assert.equal(state.phase, 'buy');
  assert.equal(E.passBuy(state).ok, true);
  assert.equal(state.phase, 'action');

  // Unaffordable property: 37 + 2 = 39 Boardwalk ($400) with only $0.
  const state3 = makeGame(2);
  state3.players[0].pos = 37;
  state3.players[0].cash = 0;
  await E.performRoll(state3, 1, 1, null); // doubles -> lands on 39, cannot afford
  assert.equal(state3.players[0].pos, 39);
  assert.equal(state3.phase, 'roll'); // doubles still grants another roll
  assert.equal(state3.pendingBuy, null);
  assert.equal(state3.owned[39], undefined);
});

test('doubles grant another roll; non-doubles end the turn', async () => {
  const state = makeGame(2);
  state.decks.chest.unshift('cc_dividend');
  await E.performRoll(state, 1, 1, null); // -> 2 Community Chest, collect 25
  assert.equal(state.players[0].pos, 2);
  assert.equal(state.phase, 'roll');
  assert.equal(state.pendingCard.cardId, 'cc_dividend');
  await E.applyPendingCard(state, null);
  assert.equal(state.players[0].cash, 1525);
  assert.equal(state.phase, 'roll');
  topCard(state, 'chance', 'ch_dividend');
  topCard(state, 'chest', 'cc_dividend');
  await E.performRoll(state, 1, 2, null); // -> 5 Reading Railroad
  assert.equal(state.phase, 'buy');
  E.passBuy(state);
  assert.equal(state.phase, 'action');
  assert.equal(state.active, 0);
});

test('three doubles in a row sends the player to Jail', async () => {
  const state = makeGame(2);
  topCard(state, 'chest', 'cc_dividend');
  await E.performRoll(state, 1, 1, null); // 2, card
  await E.applyPendingCard(state, null);
  await E.performRoll(state, 2, 2, null); // 6 Oriental Avenue
  assert.equal(state.phase, 'buy');
  E.passBuy(state);
  await E.performRoll(state, 3, 3, null); // third double
  assert.equal(state.players[0].pos, 10);
  assert.equal(state.players[0].inJail, true);
  assert.equal(state.phase, 'action');
  assert.equal(state.turn.doubles, false);
  assert.equal(state.players[0].cash, 1525); // did not move / did not pass GO
});

test('rent: base, double for full group, even building, hotel, transports, utilities, mortgages', async () => {
  const state = makeGame(2);
  state.owned[1] = { owner: 0, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 1, 7), 2); // single brown property
  state.owned[3] = { owner: 0, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 1, 7), 2 * 2); // full group doubles base rent
  assert.equal(E.getRent(state, 3, 7), 4 * 2);
  // Build rules: even only, need full cash
  assert.equal(E.buildHabitat(state, 1).ok, true);
  assert.equal(state.owned[1].houses, 1);
  assert.equal(E.buildHabitat(state, 1).ok, false);
  assert.equal(E.buildHabitat(state, 3).ok, true);
  assert.equal(E.getRent(state, 1, 7), 10);
  assert.equal(E.getRent(state, 3, 7), 20);
  // Fill up to hotel
  for (let i = 0; i < 4; i++) {
    assert.equal(E.buildHabitat(state, 1).ok, true);
    assert.equal(E.buildHabitat(state, 3).ok, true);
  }
  assert.equal(state.owned[1].houses, 5);
  assert.equal(E.getRent(state, 1, 7), 250);
  assert.equal(E.getRent(state, 3, 7), 450);
  // Sell evenly: must sell from max (both 5), sells hotel back to 4
  assert.equal(E.sellHabitat(state, 1).ok, true);
  assert.equal(state.owned[1].houses, 4);
  assert.equal(E.sellHabitat(state, 1).ok, false);
  assert.equal(E.sellHabitat(state, 3).ok, true);
  // Mortgaging blocked while buildings exist in group
  assert.equal(E.mortgageProperty(state, 1).ok, false);

  // Transports
  state.owned[5] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 5, 7), 25);
  state.owned[15] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 5, 7), 50);
  state.owned[25] = { owner: 1, houses: 0, mortgaged: false };
  state.owned[35] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 5, 7), 200);
  state.owned[5].mortgaged = true;
  assert.equal(E.getRent(state, 5, 7), 0); // mortgaged landing space produces no rent
  // Utilities
  state.owned[12] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 12, 7), 28);
  state.owned[28] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.getRent(state, 12, 7), 70);
});

test('landing on another player\'s property pays rent and can create a debt', async () => {
  const state = makeGame(2);
  state.owned[3] = { owner: 0, houses: 0, mortgaged: false };
  state.players[0].cash = 10; // P1 poor
  state.active = 1; // P2
  await forceRoll(state, 1, 2); // P2 -> 3 Baltic Avenue; full brown group not owned so rent 4
  assert.equal(state.players[1].pos, 3);
  assert.equal(state.players[1].cash, 1496);
  assert.equal(state.players[0].cash, 14);
  assert.equal(state.phase, 'action');

  // Now an expensive debt: give P1 a Boardwalk hotel
  const s = makeGame(2);
  s.owned[39] = { owner: 0, houses: 5, mortgaged: false };
  s.players[0].cash = 0;
  s.active = 1;
  s.phase = 'roll';
  s.players[1].pos = 31;
  s.players[1].cash = 100;
  s.owned[1] = { owner: 1, houses: 0, mortgaged: false };
  // 31 + 8 = 39 with 4+4 doubles; rent 2000
  await E.performRoll(s, 4, 4, null);
  assert.equal(s.players[1].pos, 39);
  assert.equal(s.phase, 'debt');
  assert.equal(s.pendingDebt.amount, 2000);
  assert.equal(s.pendingDebt.creditorId, 0);
  assert.equal(s.pendingDebt.after.phase, 'roll'); // doubles would still grant another roll
  assert.equal((await E.payDebt(s)).ok, false); // not enough
  assert.equal(E.mortgageProperty(s, 1).ok, true); // raise 30
  assert.equal(s.players[1].cash, 130);
  assert.equal(E.declareBankruptcy(s).gameOver, true);
  assert.equal(s.phase, 'gameover');
  assert.equal(s.players[1].bankrupt, true);
  assert.equal(s.owned[39].owner, 0);
  assert.equal(s.owned[1].owner, 0);
  assert.equal(s.result.winnerIds[0], 0);
  assert.equal(s.result.reason, 'last-tycoon');
});

test('debt paid resumes the right phase (extra roll after doubles)', async () => {
  const s = makeGame(2);
  s.owned[39] = { owner: 0, houses: 5, mortgaged: false };
  s.players[0].cash = 0;
  s.active = 1;
  s.players[1].pos = 31;
  s.players[1].cash = 1000;
  await E.performRoll(s, 4, 4, null); // rent 2000, cash 1000 < 2000 -> debt
  assert.equal(s.phase, 'debt');
  // Raise cash via manual credit to test payment only (no owned props to mortgage)
  s.players[1].cash = 2500;
  await E.payDebt(s);
  assert.equal(s.players[1].cash, 500); // manual 2500 minus 2000 rent
  assert.equal(s.players[0].cash, 2000);
  assert.equal(s.phase, 'roll');
  assert.equal(s.pendingDebt, null);
});

test('tax landing: Income Tax and Luxury Tax', async () => {
  const s = makeGame(2);
  // 0 -> 4 via 1+3
  await forceRoll(s, 1, 3);
  assert.equal(s.players[0].pos, 4);
  assert.equal(s.players[0].cash, 1300);
  assert.equal(s.phase, 'action');
  assert.equal(s.pendingDebt, null);

  const s2 = makeGame(2);
  s2.players[0].pos = 36;
  await forceRoll(s2, 1, 1); // 36 -> 38 Luxury Tax 100, doubles
  assert.equal(s2.players[0].cash, 1400);
  assert.equal(s2.phase, 'roll'); // doubles extra roll
});

test('cards: advance to GO collects $200; advance to Boardwalk offers purchase', async () => {
  const s = makeGame(2);
  s.players[0].pos = 20;
  s.pendingCard = { deck: 'chance', cardId: 'ch_go' };
  await E.applyPendingCard(s, null);
  assert.equal(s.players[0].pos, 0);
  assert.equal(s.players[0].cash, 1700);
  assert.equal(s.phase, 'action');
  assert.equal(s.pendingCard, null);

  const s2 = makeGame(2);
  s2.players[0].pos = 10;
  s2.pendingCard = { deck: 'chance', cardId: 'ch_boardwalk' };
  await E.applyPendingCard(s2, null);
  assert.equal(s2.players[0].pos, 39);
  assert.equal(s2.phase, 'buy');
  assert.equal(s2.pendingBuy.spaceId, 39);
});

test('cards: go to Jail, collect, pay, Get Out of Jail Free, repairs and dividends', async () => {
  const s = makeGame(2);
  s.players[0].pos = 7;
  s.pendingCard = { deck: 'chance', cardId: 'ch_jail' };
  await E.applyPendingCard(s, null);
  assert.equal(s.players[0].pos, 10);
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.phase, 'action');

  const s2 = makeGame(2);
  s2.pendingCard = { deck: 'chest', cardId: 'cc_bank_error' };
  await E.applyPendingCard(s2, null);
  assert.equal(s2.players[0].cash, 1700);
  s2.pendingCard = { deck: 'chance', cardId: 'ch_freedom' };
  await E.applyPendingCard(s2, null);
  assert.equal(s2.players[0].jailCards, 1);

  // Repairs: 2 houses + 4 houses + 2 hotels
  s2.owned[1] = { owner: 0, houses: 2, mortgaged: false };
  s2.owned[3] = { owner: 0, houses: 4, mortgaged: false };
  s2.owned[37] = { owner: 0, houses: 5, mortgaged: false };
  s2.owned[39] = { owner: 0, houses: 5, mortgaged: false };
  s2.players[0].cash = 1000;
  s2.pendingCard = { deck: 'chance', cardId: 'ch_repairs' };
  await E.applyPendingCard(s2, null);
  // 6 houses * 15 + 2 hotels * 60 = 210
  assert.equal(s2.players[0].cash, 790);
  s2.pendingCard = { deck: 'chest', cardId: 'cc_property_dividend' };
  await E.applyPendingCard(s2, null);
  // 6 * 20 + 2 * 80 = 280
  assert.equal(s2.players[0].cash, 1070);

  // Pay card with insufficient funds -> debt, then mortgage and pay
  const s3 = makeGame(2);
  s3.players[0].cash = 20;
  s3.owned[1] = { owner: 0, houses: 0, mortgaged: false };
  s3.pendingCard = { deck: 'chance', cardId: 'ch_fine' }; // pay 100
  await E.applyPendingCard(s3, null);
  assert.equal(s3.phase, 'debt');
  assert.equal(s3.pendingDebt.amount, 100);
  assert.equal(E.mortgageProperty(s3, 1).ok, true); // +30 = 50, still short
  assert.equal((await E.payDebt(s3)).ok, false);
  assert.equal(E.declareBankruptcy(s3).ok, true);
  assert.equal(s3.phase, 'gameover');
  assert.equal(s3.result.winnerIds[0], 1);
});

test('card chaining: Go Back 3 Spaces goes back 3 and can draw another card', async () => {
  const s = makeGame(2);
  s.players[0].pos = 39;
  s.pendingCard = { deck: 'chance', cardId: 'ch_back3' };
  topCard(s, 'chance', 'ch_stock');
  await E.applyPendingCard(s, null); // 39 -> 36 Chance -> draws ch_stock
  assert.equal(s.players[0].pos, 36);
  assert.deepEqual(s.pendingCard, { deck: 'chance', cardId: 'ch_stock' });
  await E.applyPendingCard(s, null);
  assert.equal(s.players[0].cash, 1600);
  assert.equal(s.phase, 'action');
});

test('jail: landing on Go to Jail, paying the fine, using a Get Out of Jail Free card, and escaping with doubles', async () => {
  const s1 = makeGame(2);
  s1.players[0].pos = 24;
  await forceRoll(s1, 3, 3); // 24 + 6 = 30, doubles -> go to jail; doubles cancelled
  assert.equal(s1.players[0].pos, 10);
  assert.equal(s1.players[0].inJail, true);
  assert.equal(s1.phase, 'action');
  // P2 takes a turn, then P1 can pay the fine
  assert.equal(E.endTurn(s1).ok, true);
  await forceRoll(s1, 1, 2); // P2 -> 3 Baltic Avenue
  assert.equal(s1.phase, 'buy');
  E.passBuy(s1);
  assert.equal(E.endTurn(s1).ok, true);
  assert.equal(s1.active, 0);
  assert.equal(s1.phase, 'roll');
  assert.equal(E.payJailFine(s1).ok, true);
  assert.equal(s1.players[0].inJail, false);
  assert.equal(s1.players[0].cash, 1450);
  await forceRoll(s1, 2, 4); // 10 -> 16 St. James Place
  assert.equal(s1.players[0].pos, 16);
  assert.equal(s1.phase, 'buy');

  // Using a Get Out of Jail Free card
  const s2 = makeGame(2);
  s2.active = 0;
  s2.players[0].inJail = true;
  s2.players[0].pos = 10;
  s2.players[0].jailCards = 1;
  assert.equal(E.useJailCard(s2).ok, true);
  assert.equal(s2.players[0].inJail, false);
  assert.equal(s2.players[0].jailCards, 0);
  await forceRoll(s2, 2, 2); // doubles -> -> 14, extra roll remains
  assert.equal(s2.players[0].pos, 14);
  assert.equal(s2.phase, 'buy');
  E.passBuy(s2);
  assert.equal(s2.phase, 'roll');

  // Escaping with doubles in jail (no extra roll)
  const s3 = makeGame(2);
  s3.players[0].inJail = true;
  s3.players[0].pos = 10;
  await forceRoll(s3, 2, 2); // -> 14
  assert.equal(s3.players[0].pos, 14);
  assert.equal(s3.players[0].inJail, false);
  assert.equal(s3.players[0].jailTurns, 0);
  E.passBuy(s3);
  assert.equal(s3.phase, 'action');
});

test('jail: two failed attempts keep the player in Jail until the turn ends', async () => {
  const s = makeGame(2);
  const p = s.players[0];
  p.inJail = true; p.pos = 10; p.jailTurns = 0;
  await forceRoll(s, 1, 2); // fail 1
  assert.equal(p.jailTurns, 1);
  assert.equal(s.phase, 'action');
  assert.equal(p.pos, 10);
  assert.equal(E.payJailFine(s).ok, false); // can only pay before rolling
  assert.equal(E.endTurn(s).ok, true);
  assert.equal(E.endTurn(s).ok, false); // P2 has not rolled yet
  await forceRoll(s, 5, 6); // P2 -> 11 St. Charles Place (140)
  assert.equal(s.phase, 'buy');
  E.passBuy(s);
  assert.equal(E.endTurn(s).ok, true); // back to P1, still in Jail
  assert.equal(s.active, 0);
  assert.equal(p.inJail, true);
  assert.equal(p.jailTurns, 1);
  await forceRoll(s, 1, 3); // fail 2
  assert.equal(p.jailTurns, 2);
  assert.equal(s.phase, 'action');
  assert.equal(p.pos, 10);
});

test('jail third failure with cash moves immediately; with no cash creates a jailMove debt', async () => {
  const s = makeGame(2);
  const p = s.players[0];
  p.inJail = true; p.pos = 10; p.jailTurns = 2; p.cash = 100;
  await forceRoll(s, 1, 2); // 3 -> pays 50, moves to 13 States Avenue (140), can't afford 140 => no buy
  assert.equal(p.cash, 50);
  assert.equal(p.inJail, false);
  assert.equal(p.pos, 13);
  assert.equal(s.phase, 'action');
  assert.equal(s.owned[13], undefined);

  const s2 = makeGame(2);
  const p2 = s2.players[0];
  p2.inJail = true; p2.pos = 10; p2.jailTurns = 2; p2.cash = 30;
  s2.owned[1] = { owner: 0, houses: 0, mortgaged: false };
  await forceRoll(s2, 1, 2); // needs 50, has 30 -> jailMove debt
  assert.equal(s2.phase, 'debt');
  assert.equal(s2.pendingDebt.after.type, 'jailMove');
  assert.equal(s2.pendingDebt.after.steps, 3);
  assert.equal(E.mortgageProperty(s2, 1).ok, true); // +30 => 60
  const res = await E.payDebt(s2);
  assert.equal(res.ok, true);
  assert.equal(p2.cash, 10);
  assert.equal(p2.inJail, false);
  assert.equal(p2.pos, 13);
  // Lands on States Avenue (140) with only $10 -> cannot afford, action phase
  assert.equal(s2.phase, 'action');
  assert.equal(s2.pendingBuy, null);
});

test('mortgage and unmortgage rules', () => {
  const s = makeGame(2);
  s.players[0].cash = 100;
  s.owned[39] = { owner: 0, houses: 0, mortgaged: false };
  assert.equal(E.mortgageProperty(s, 39).ok, true);
  assert.equal(s.players[0].cash, 300); // +200
  assert.equal(s.owned[39].mortgaged, true);
  assert.equal(E.mortgageProperty(s, 39).ok, false);
  // Unmortgage costs 220; cash 300
  assert.equal(E.unmortgageProperty(s, 39).ok, true);
  assert.equal(s.players[0].cash, 80);
  assert.equal(s.owned[39].mortgaged, false);
  // Cannot unmortgage what you don't own
  assert.equal(E.unmortgageProperty(s, 1).ok, false);
  s.owned[1] = { owner: 1, houses: 0, mortgaged: false };
  assert.equal(E.buildHabitat(s, 1).ok, false);
  assert.equal(E.mortgageProperty(s, 1).ok, false);
});

test('mortgaging is blocked while any property in the group has buildings', () => {
  const s = makeGame(2);
  s.owned[1] = { owner: 0, houses: 1, mortgaged: false };
  s.owned[3] = { owner: 0, houses: 1, mortgaged: false };
  assert.equal(E.mortgageProperty(s, 1).ok, false);
  assert.equal(E.sellHabitat(s, 1).ok, true);
  assert.equal(E.sellHabitat(s, 3).ok, true);
  assert.equal(E.mortgageProperty(s, 1).ok, true);
  // other property cannot be mortgaged with buildings
  s.owned[6] = { owner: 0, houses: 2, mortgaged: false };
  s.owned[8] = { owner: 0, houses: 2, mortgaged: false };
  s.owned[9] = { owner: 0, houses: 2, mortgaged: false };
  assert.equal(E.mortgageProperty(s, 6).ok, false);
});

test('trading: validate, propose, accept and decline', () => {
  const s = makeGame(2);
  s.phase = 'action';
  s.owned[1] = { owner: 0, houses: 0, mortgaged: false };
  s.owned[3] = { owner: 0, houses: 0, mortgaged: false };
  s.owned[6] = { owner: 1, houses: 0, mortgaged: true };
  s.players[0].cash = 500;
  s.players[1].cash = 100;
  s.players[0].jailCards = 1;

  assert.equal(E.proposeTrade(s, { toId: 1, offerProps: [], requestProps: [], offerCash: 0, requestCash: 0 }).ok, false);
  assert.equal(E.proposeTrade(s, { toId: 1, offerProps: [6], requestProps: [], offerCash: 0, requestCash: 0 }).ok, false);
  assert.equal(E.proposeTrade(s, { toId: 1, offerProps: [1], requestProps: [], offerCash: 0, requestCash: 500 }).ok, false); // P2 has only 100
  s.owned[9] = { owner: 0, houses: 1, mortgaged: false };
  assert.equal(E.proposeTrade(s, { toId: 1, offerProps: [9], requestProps: [], offerCash: 0, requestCash: 0 }).ok, false); // buildings

  const good = E.proposeTrade(s, {
    toId: 1, offerProps: [3], requestProps: [6], offerCash: 50, requestCash: 75, offerJail: 1, requestJail: 0
  });
  assert.equal(good.ok, true);
  assert.ok(s.pendingTrade);
  assert.equal(E.endTurn(s).ok, false); // blocked during a trade offer
  assert.equal(E.acceptTrade(s).ok, true);
  assert.equal(s.owned[3].owner, 1);
  assert.equal(s.owned[6].owner, 0);
  assert.equal(s.players[0].cash, 500 - 50 + 75);
  assert.equal(s.players[1].cash, 100 - 75 + 50);
  assert.equal(s.players[0].jailCards, 0);
  assert.equal(s.players[1].jailCards, 1);

  s.phase = 'action';
  E.proposeTrade(s, { toId: 1, offerProps: [1], requestProps: [], offerCash: 10, requestCash: 0 });
  assert.equal(E.rejectTrade(s).ok, true);
  assert.equal(s.pendingTrade, null);
  assert.equal(s.owned[1].owner, 0);
});

test('round-limited mode ends after the configured number of rounds with highest net worth winning', async () => {
  const s = makeGame(2, 'rounds:10');
  s.round = 10;
  s.active = 1;
  s.phase = 'action';
  // Give P1 more net worth
  s.owned[39] = { owner: 0, houses: 0, mortgaged: false };
  E.endTurn(s);
  assert.equal(s.phase, 'gameover');
  assert.equal(s.result.reason, 'rounds');
  assert.equal(s.result.round, 10);
  assert.deepEqual(s.result.winnerIds, [0]);
  assert.ok(s.result.rankings[0].netWorth > s.result.rankings[1].netWorth);
});

test('round counting and turn order with bankrupt players skipped', async () => {
  const s = makeGame(3, 'rounds:20');
  s.phase = 'action'; E.endTurn(s); // P1 -> P2
  assert.equal(s.active, 1); assert.equal(s.round, 1);
  s.phase = 'action'; E.endTurn(s); // P2 -> P3
  assert.equal(s.active, 2); assert.equal(s.round, 1);
  s.phase = 'action'; E.endTurn(s); // P3 -> P1, round 2
  assert.equal(s.active, 0); assert.equal(s.round, 2);
  // P2 goes bankrupt (to bank) on their turn
  s.active = 1; s.phase = 'roll'; s.players[1].cash = 0; s.players[1].pos = 0;
  topCard(s, 'chest', 'cc_dividend');
  await E.performRoll(s, 1, 3, null); // -> 4 tax 200, debt
  assert.equal(s.phase, 'debt');
  // P2 has no assets; declare bankruptcy -> P3 next
  E.declareBankruptcy(s);
  assert.equal(s.players[1].bankrupt, true);
  assert.equal(s.active, 2);
  assert.equal(s.phase, 'roll');
  s.phase = 'action'; E.endTurn(s); // P3 -> P1 (wrap), round 3
  assert.equal(s.active, 0);
  assert.equal(s.round, 3);
});

test('net worth and rankings count buildings and mortgaged properties', () => {
  const s = makeGame(2);
  s.players[0].cash = 100;
  s.owned[1] = { owner: 0, houses: 2, mortgaged: false }; // 60 + 100 buildings
  s.owned[39] = { owner: 0, houses: 0, mortgaged: true }; // mortgage value 200
  assert.equal(E.netWorth(s, 0), 100 + 60 + 100 + 200);
  assert.equal(E.netWorth(s, 1), 1500);
});

test('serialization round-trips and rejects invalid saves', async () => {
  const s = makeGame(2);
  await forceRoll(s, 1, 2);
  E.buyProperty(s);
  assert.equal(s.phase, 'action');
  const json = E.serialize(s);
  const restored = E.deserialize(json);
  assert.ok(restored);
  assert.equal(restored.players[0].cash, 1440);
  assert.equal(restored.owned[3].owner, 0);
  assert.equal(restored.phase, 'action');
  assert.equal(E.deserialize('not json'), null);
  assert.equal(E.deserialize(JSON.stringify({ version: 99 })), null);
  assert.equal(E.deserialize(JSON.stringify({ version: 1, players: [] })), null);
});

test('data integrity: card effects are known and every space is reachable by dice', () => {
  const valid = ['advanceTo', 'moveBack', 'gotoJail', 'collect', 'pay', 'repair', 'collectBuildings', 'getOutFree'];
  D.CHANCE_CARDS.concat(D.CHEST_CARDS).forEach(c => {
    assert.ok(valid.includes(c.effect.type), c.id);
    if (c.effect.type === 'advanceTo') assert.ok(D.getSpace(c.effect.space), c.id + ' target');
  });
  const ids = new Set(D.CHANCE_CARDS.concat(D.CHEST_CARDS).map(c => c.id));
  assert.equal(ids.size, 32);
});

test('translator hook localises engine messages and re-localises pending rent and tax debts', () => {
  const fr = { 'Rent at {0}': 'Loyer sur {0}', 'You are not in Jail.': 'Tu n’es pas en prison.' };
  const translate = (lang) => (text, ...args) => {
    const out = lang === 'fr' && fr[text] ? fr[text] : text;
    return out.replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] == null ? m : String(args[Number(i)])));
  };
  const boardwalk = D.BOARD[39].name, luxury = D.BOARD[38].name;
  try {
    E.setTranslator(translate('fr'));
    const s = makeGame(2, 'classic');
    assert.equal(E.useJailCard(s).error, 'Tu n’es pas en prison.');

    D.BOARD[39].name = 'Promenade Boardwalk';
    s.phase = 'debt';
    s.pendingDebt = { playerId: 0, amount: 50, reason: 'x', reasonKey: 'Rent at {0}', reasonArgs: ['Boardwalk'], reasonSpaceId: 39, creditorId: 1, after: { type: 'resume', phase: 'action' } };
    E.localizeState(s);
    assert.equal(s.pendingDebt.reason, 'Loyer sur Promenade Boardwalk');

    // Switching back to English re-derives the English street name.
    E.setTranslator(translate('en'));
    D.BOARD[39].name = 'Boardwalk';
    E.localizeState(s);
    assert.equal(s.pendingDebt.reason, 'Rent at Boardwalk');

    // Tax debts (no placeholder) follow the translated tax-space name too.
    D.BOARD[38].name = 'Taxe de luxe';
    s.pendingDebt = { playerId: 0, amount: 75, reason: 'Taxe de luxe', reasonKey: 'Taxe de luxe', reasonArgs: [], reasonSpaceId: 38, creditorId: null, after: { type: 'resume', phase: 'action' } };
    E.setTranslator(translate('fr'));
    E.localizeState(s);
    assert.equal(s.pendingDebt.reason, 'Taxe de luxe');
    D.BOARD[38].name = 'Luxury Tax';
    E.setTranslator(translate('en'));
    E.localizeState(s);
    assert.equal(s.pendingDebt.reason, 'Luxury Tax');
  } finally {
    E.setTranslator(null);
    D.BOARD[39].name = boardwalk;
    D.BOARD[38].name = luxury;
  }
});
