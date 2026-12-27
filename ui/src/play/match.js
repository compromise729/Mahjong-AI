import {Game, SUITS, encodeAction} from '../../../training/sim/engine.mjs';
import {visibleState} from '../../../training/sim/policies.mjs';
import {sortHand} from '../game/tiles.js';
import {SEATS} from '../seats.js';

const suitOf = tile => tile.split('-')[0];
const inPlay = game => game.phase === 'turn' || game.phase === 'response';

// The browser game permits keeping the missing suit. Only expand an existing
// discard choice, so mandatory wins and all claim restrictions still apply.
class TableGame extends Game {
  legalFor(seat, phase = this.phase) {
    const moves = super.legalFor(seat, phase);
    const discards = new Set(moves.filter(a=>a.type==='discard').map(a=>a.tile));
    if (discards.size) {
      for (const tile of new Set(this.players[seat].hand)) {
        if (!discards.has(tile)) moves.push({type:'discard', tile});
      }
    }
    return moves;
  }
}

export function createMatch(random = Math.random) {
  const dealer = Math.floor(random() * 4);
  const game = new TableGame({dealer, seed: Math.floor(random() * 2**32)});

  // The training constructor has already exchanged and chosen suits. Re-deal
  // just those 53 tiles uniformly so nobody's opening hand is pre-selected.
  // Keep the original 55-tile wall, direction, and simulator untouched.
  const pool = game.players.flatMap(p => p.hand);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(game.random() * (i+1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (const p of game.players) {
    p.hand = sortHand(pool.splice(0, 13));
    p.missing = null;
  }
  game.drawn = pool.pop();
  game.players[dealer].hand = sortHand([...game.players[dealer].hand, game.drawn]);
  game.phase = 'exchange';
  game.assertValid();
  return game;
}

function suitsBySize(hand, largestFirst = false) {
  const count = suit => hand.filter(t => suitOf(t) === suit).length;
  return [...SUITS].sort((a,b) => (largestFirst ? -1 : 1) * (count(a) - count(b)));
}

// Same opening convention as the simulator for the three automated seats.
export function exchangeThree(game, slots) {
  const hand = game.players[0].hand;
  if (game.phase !== 'exchange' || slots.length !== 3 || new Set(slots).size !== 3 ||
      slots.some(i => !Number.isInteger(i) || !hand[i]) ||
      new Set(slots.map(i => suitOf(hand[i]))).size !== 1) {
    throw new Error('请选择三张同花色的牌');
  }
  const offers = game.players.map((p, seat) => {
    const suit = suitsBySize(p.hand, true)[0];
    const tiles = seat === 0 ? slots.map(i => hand[i]) : p.hand.filter(t => suitOf(t) === suit).slice(0,3);
    for (const tile of tiles) p.hand.splice(p.hand.indexOf(tile), 1);
    return tiles;
  });
  for (const [seat, p] of game.players.entries()) {
    const incoming = offers[(seat - game.exchangeDirection + 4) % 4];
    if (seat === 0) game.received = incoming;
    if (seat === game.dealer && !p.hand.includes(game.drawn)) game.drawn = incoming.at(-1);
    p.hand = sortHand([...p.hand, ...incoming]);
  }
  game.phase = 'missing';
  game.assertValid();
}

export function chooseMissing(game, suit) {
  if (game.phase !== 'missing' || !SUITS.includes(suit)) throw new Error('请先换牌，再选择定缺');
  game.players.forEach((p,i) => { p.missing = i === 0 ? suit : suitsBySize(p.hand)[0]; });
  game.phase = 'turn';
}

export function tableView(game) {
  const state = visibleState(game, 0);
  // Reveal only the completed table. Bot inputs always use visibleState directly.
  if (game.done) {
    state.handsRevealed = true;
    for (let i = 1; i < SEATS.length; i++) {
      state.players[SEATS[i]].hand = sortHand(game.players[i].hand);
    }
  }
  const own = state.players.self;
  own.hand = sortHand(own.hand);
  if (game.pending?.rob && game.pending.source === 0) {
    own.hand.splice(own.hand.indexOf(game.pending.tile), 1);
  }
  // The simulator keeps winning tiles in the physical ledger. The table
  // displays each win separately, even when several seats share a discard.
  let order = 0;
  for (const event of game.events) {
    if (event.type !== 'win') continue;
    const player = state.players[SEATS[event.seat]];
    const value = game.players[event.seat].win.value;
    const robKong = game.events[event.trigger-1]?.type === 'kongOffer';
    player.win = {...player.win, order: ++order, value, robKong, heavenly: value.bonuses.some(b => b.name === '天胡')};
    if (!event.selfDraw) {
      const river = state.players[SEATS[event.source]].discards;
      // A robbed tile enters the ledger when the first winner is resolved.
      const item = river.find(d => d.id === event.trigger || d.id === event.id);
      if (item) item.winClaimed = true;
    } else if (player.hand) {
      player.hand.splice(player.hand.indexOf(event.tile), 1);
      player.hasDrawn = false;
      if (event.seat === 0) own.discards.push({tile:event.tile, id:event.id, kind:'win'});
    }
  }
  const human = inPlay(game) && game.actor === 0;
  const last = state.events.findLast(e => e.type !== 'draw' && e.type !== 'setup');
  if (last?.type === 'discard') state.lastDiscardId = last.id;
  return {
    phase: game.phase, turn: game.decisions, state, last,
    activeSeat: human ? 'self' : game.phase === 'turn' ? SEATS[game.actor] : null,
    actions: human ? game.legalActions() : [],
    received: game.phase === 'missing' ? game.received : null,
    exchangedFrom: game.phase === 'missing' ? SEATS[4 - game.exchangeDirection] : null,
    exchangeDirection: game.phase === 'missing' ? [null,'逆时针','对家','顺时针'][game.exchangeDirection] : null,
    scores: [...game.ledger.scores],
    payments: game.done ? game.ledger.entries.map(({from,to,amount,reason})=>({
      from:SEATS[from], to:SEATS[to], amount,
      reason: reason!=='win' ? reason : state.players[SEATS[to]].win.robKong ? 'robKong'
        : game.players[to].win.selfDraw ? 'selfDraw' : 'discardWin',
    })) : [],
  };
}

export function botTurn(game) {
  if (!inPlay(game) || game.actor === 0) return null;
  return {state: visibleState(game, game.actor), actions: game.legalActions()};
}

export function playAction(game, view, action) {
  if (!inPlay(game) || view.turn !== game.decisions || view.phase !== game.phase ||
      !game.legalActions().some(a => a.type === action.type && a.tile === action.tile)) {
    throw new Error('本次操作已失效');
  }
  game.step(encodeAction(action));
}
