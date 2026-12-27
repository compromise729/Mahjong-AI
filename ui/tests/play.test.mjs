import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeDecision} from '../src/game/decision/agent.js';
import {knownCounts, sortHand, TILE_IDS} from '../src/game/state.js';
import {createMatch, exchangeThree, chooseMissing, tableView, botTurn, playAction} from '../src/play/match.js';
import {rankedMove} from '../src/play/bot.js';
import {settlementPattern} from '../src/play/settlement.js';

function deal(seat=0, seed=17) {
  const random = [(seat + .5) / 4, seed / 2**32];
  return createMatch(() => random.shift());
}

function exchange(game) {
  const hand = game.players[0].hand;
  const start = hand.findIndex((t, i) => t.split('-')[0] === hand[i+2]?.split('-')[0]);
  const slots = [start, start+1, start+2];
  exchangeThree(game, slots);
  return slots;
}

test('each random dealer gets 14 tiles, opponents and wall stay private until play', () => {
  for (let seat = 0; seat < 4; seat++) {
    const game = deal(seat);
    const {phase, state, actions} = tableView(game);
    assert.equal(phase, 'exchange');
    assert.equal(state.dealerSeat, ['self','right','top','left'][seat]);
    assert.equal(state.wallRemaining, 55);
    assert.equal(state.players.self.hand.length, seat ? 13 : 14);
    for (const s of ['right','top','left']) {
      assert.equal(state.players[s].hand, undefined);
      assert.equal(state.players[s].hasDrawn, s === state.dealerSeat);
    }
    assert.deepEqual(actions, []);
    assert.equal(botTurn(game), null);
    assert.equal(state.wall, undefined);
    assert.ok(Object.values(state.players).every(p => !p.missing));
    game.assertValid();
  }
});

test('exchange requires three distinct physical slots of one suit and commits all four together', () => {
  const game = deal(1);
  const before = tableView(game).state.players.self.hand;
  for (const slots of [[0,1],[0,0,0],[0,1,13],[0,1,12]]) {
    assert.throws(() => exchangeThree(game, slots));
    assert.deepEqual(tableView(game).state.players.self.hand, before);
  }
  const slots = exchange(game);
  const {phase, state, received} = tableView(game);
  assert.equal(phase, 'missing');
  assert.equal(received.length, 3);
  assert.equal(new Set(received.map(t => t.split('-')[0])).size, 1);
  assert.deepEqual(state.players.self.hand, sortHand(before.filter((_,i) => !slots.includes(i)).concat(received)));
  assert.equal(state.wallRemaining, 55);
  assert.equal(botTurn(game), null);
  assert.throws(() => exchangeThree(game, slots));
  assert.throws(() => chooseMissing(game, 'bogus'));
  chooseMissing(game, 'tiao');
  assert.throws(() => chooseMissing(game, 'wan'));
  const ready = tableView(game);
  assert.equal(ready.activeSeat, 'right');
  assert.equal(ready.state.players.self.missing, 'tiao');
  assert.ok(Object.values(ready.state.players).every(p => p.missing));
  assert.deepEqual(ready.actions, []);
  game.assertValid();
});

test('opposite, clockwise and counter-clockwise exchanges can all be dealt and identify the source', () => {
  const seen = new Set();
  for(let seed=0;seed<20;seed++){
    const game = deal(0,seed);
    const before = game.players.map(p=>[...p.hand]);
    exchange(game);
    const {exchangeDirection, exchangedFrom, received} = tableView(game);
    const source = {1:'left',2:'top',3:'right'}[game.exchangeDirection];
    assert.equal(exchangedFrom,source);
    assert.equal(exchangeDirection,{left:'逆时针',top:'对家',right:'顺时针'}[source]);
    const hand = before[{left:3,top:2,right:1}[source]];
    for(const t of received) {
      assert.ok(hand.includes(t));
      hand.splice(hand.indexOf(t),1);
    }
    seen.add(exchangeDirection);
  }
  assert.equal(seen.size,3);
});

test('a player can keep missing-suit tiles and a queued double submission cannot play for a bot', () => {
  const game = deal();
  exchange(game);
  const hand = tableView(game).state.players.self.hand;
  const missing = hand[0].split('-')[0];
  chooseMissing(game, missing);
  const view = tableView(game);
  assert.equal(view.activeSeat, 'self');
  assert.ok(hand.includes(view.state.drawnTile));
  const discards = view.actions.filter(a => a.type === 'discard');
  assert.equal(discards.length,new Set(hand).size);
  const other = discards.find(a=>!a.tile.startsWith(missing));
  assert.ok(other);
  assert.throws(() => playAction(game,view,{type:'discard',tile:'invalid'}));
  playAction(game, view, other);
  assert.equal(game.players[0].discards[0].tile,other.tile);
  assert.ok(game.players[0].hand.includes(hand[0]));
  assert.throws(() => playAction(game, view, other));
  assert.equal(tableView(game).state.players.self.hand.length, 13);
  assert.equal(game.decisions, 1);
});

test('bot sees only its own hand, legal actions and public events', () => {
  const game = deal(2);
  exchange(game);
  chooseMissing(game, 'wan');
  const {state, actions} = botTurn(game);
  assert.equal(state.dealerSeat, 'self');
  assert.deepEqual(state.players.self.hand, game.players[2].hand);
  assert.equal(state.players.top.hand, undefined);
  assert.equal(state.wall, undefined);
  assert.equal(state.pending, undefined);
  assert.ok(actions.length);
  assert.equal(tableView(game).state.drawnTile, null);
  const result = analyzeDecision(state, {samples: 8, searchDepth: 1});
  const move = rankedMove([...actions].reverse(), result);
  assert.equal(move.tile, result.recommendedAction.tile);
  assert.equal(move.type, result.recommendedAction.type);
});

test('full rounds use the decision agent through responses, winners leave play, settlement balances', () => {
  let responses = 0, wins = 0;
  for (const seed of [6,19]) {
    const game = deal(seed % 4, seed);
    exchange(game);
    chooseMissing(game, 'wan');
    while (!game.done) {
      const view = tableView(game);
      const request = botTurn(game);
      for (const id of ['top','right','left']) assert.equal(view.state.players[id].hand,undefined);
      assert.equal(Boolean(request), game.actor !== 0);
      const {state, actions} = request ?? view;
      if (game.phase === 'response') responses++;
      assert.ok(state.events.every(e => e.type !== 'draw' || e.player === 'self' || !e.tile));
      assert.ok(Object.values(knownCounts(view.state)).every(n => n <= 4));
      assert.ok(!state.players.self.won);
      const result = analyzeDecision(state, {samples:0,searchDepth:0});
      playAction(game, view, rankedMove(actions, result));
    }
    const view = tableView(game);
    assert.equal(view.phase, 'terminal');
    assert.equal(view.state.finished, true);
    assert.deepEqual(view.actions, []);
    assert.equal(botTurn(game), null);
    assert.equal(view.scores.reduce((n,v) => n+v,0), 0);
    assert.ok(view.scores.some(s => s !== 0));
    for (const [i,id] of ['self','right','top','left'].entries()) {
      const player = view.state.players[id];
      const shown = player.win?.type==='selfDraw' ? [...player.hand,player.win.tile] : player.hand;
      assert.deepEqual(sortHand(shown),sortHand(game.players[i].hand));
      if (!player.won) continue;
      wins++;
      assert.ok(player.win.order > 0);
      assert.ok(player.win.value.multiplier > 0);
      assert.equal(player.hand.length, 13 - player.melds.length*3);
    }
    for (const e of game.events.filter(e => e.type === 'win' && !e.selfDraw)) {
      const source = view.state.players[['self','right','top','left'][e.source]];
      assert.ok(!source.discards.some(d => d.id === e.trigger && !d.winClaimed));
    }
  }
  assert.ok(responses > 0);
  assert.ok(wins > 0);
});

// A real 108-tile inventory with the remaining copies left in the wall.
function fixture(hands) {
  const g = deal();
  g.wall = TILE_IDS.flatMap(t => [t,t,t,t]);
  g.phase = 'turn';
  g.initial = false;
  g.players.forEach((p,i) => {
    p.missing = 'tong';
    p.discarded = true;
    p.hand = [...(hands[i] ?? [])];
    for (const tile of p.hand) {
      assert.ok(g.wall.includes(tile));
      g.wall.splice(g.wall.indexOf(tile), 1);
    }
  });
  g.drawn = g.players[0].hand.at(-1);
  g.assertValid();
  return g;
}

const ready = ['wan-1','wan-2','wan-3','wan-4','wan-5','wan-6','tiao-1','tiao-2','tiao-3','tiao-7','tiao-8','tiao-9','wan-9'];
test('free discard still forbids missing-suit melds and wins and preserves last-four forced Hu',()=>{
  const game=fixture([[...ready,'wan-9']]);
  game.players[0].missing='wan';
  assert.ok(!tableView(game).actions.some(a=>a.type==='win'));
  game.players[0].missing='tong';
  game.wall.splice(3);
  assert.deepEqual(tableView(game).actions,[{type:'win'}]);
  const response=fixture([['tong-4','tong-4','tong-4'],['tong-4']]);
  response.actor=1;
  playAction(response,tableView(response),{type:'discard',tile:'tong-4'});
  assert.equal(tableView(response).phase,'turn');
  assert.equal(tableView(response).activeSeat,'top');
});
test('two winners share one removed discard and get separate payments', () => {
  const game = fixture([['wan-9'], ready, ready]);
  playAction(game,tableView(game),{type:'discard',tile:'wan-9'});
  playAction(game,tableView(game),{type:'win'});
  assert.equal(tableView(game).state.players.right.won,false,'the first response stays private');
  playAction(game,tableView(game),{type:'win'});
  const {state} = tableView(game);
  assert.equal(state.players.right.win.order,1);
  assert.equal(state.players.top.win.order,2);
  assert.ok(state.players.self.discards[0].winClaimed);
  assert.equal(knownCounts(state)['wan-9'],1);
  game.finishDraw();
  assert.deepEqual(tableView(game).payments.filter(p=>p.reason==='discardWin'),[
    {from:'self',to:'right',reason:'discardWin',amount:2},
    {from:'self',to:'top',reason:'discardWin',amount:2},
  ]);
});

test('a seven-wan kong and the fourth three-dot in a run pay two roots on the replacement win', () => {
  const game = fixture([
    ['wan-6','wan-6','wan-7','wan-7','wan-7','tong-3','tong-4'],
    ['tong-2','tong-4','tong-4','tong-4','tong-5','tong-6','tong-7','wan-4','wan-5','wan-6','wan-7'],
  ]);
  game.players[0].missing = game.players[1].missing = 'tiao';
  const take = tile => {
    const index = game.wall.indexOf(tile);
    assert.notEqual(index,-1);
    return game.wall.splice(index,1)[0];
  };
  for (const [seat,tile] of [[0,'tong-3'],[0,'tong-9'],[1,'tong-8']]) {
    for (let n=0;n<3;n++) take(tile);
    game.players[seat].melds.push({id:game.emit('pung',seat,{tile,source:2}),type:'pung',source:2,tile});
  }
  game.wall.push(take('tong-2'));
  game.wall.unshift(take('wan-3'),take('tong-2'));
  game.actor = 1;
  game.drawn = 'wan-7';
  playAction(game,tableView(game),{type:'discard',tile:'wan-7'});
  playAction(game,tableView(game),{type:'openKong',tile:'wan-7'});
  assert.equal(game.drawn,'tong-2');
  playAction(game,tableView(game),{type:'win'});
  assert.deepEqual(tableView(game).scores,[50,-18,-16,-16]);
  // The next winner takes two points from the opposite seat.
  playAction(game,tableView(game),{type:'discard',tile:'wan-3'});
  playAction(game,tableView(game),{type:'discard',tile:'tong-2'});
  playAction(game,tableView(game),{type:'win'});
  game.finishDraw();
  game.assertValid();
  const {scores, payments, state} = tableView(game);
  const {value} = state.players.self.win;
  assert.equal(value.multiplier,16);
  assert.equal(value.appliedRoots,2);
  assert.deepEqual(value.rootTiles,['wan-7','tong-3']);
  assert.deepEqual(settlementPattern(value),{name:'2根',details:'2根×4、自摸×2、杠上开花×2'});
  assert.deepEqual(payments,[
    {from:'right',to:'self',reason:'openKong',amount:2},
    ...['right','top','left'].map(from=>({from,to:'self',reason:'selfDraw',amount:16})),
    {from:'top',to:'right',reason:'discardWin',amount:2},
  ]);
  assert.deepEqual(scores,[50,-16,-18,-16]);
});

test('a robbed added kong removes only the offered tile and does not add kong income', () => {
  const waiting = ready.filter(t=>t!=='wan-3').concat('wan-9');
  const game = fixture([['wan-3'],waiting]);
  for(let n=0;n<3;n++) game.wall.splice(game.wall.indexOf('wan-3'),1);
  game.players[0].melds.push({id:0,type:'pung',source:2,tile:'wan-3'});
  playAction(game,tableView(game),{type:'addedKong',tile:'wan-3'});
  const pending = tableView(game);
  assert.equal(pending.state.players.self.hand.length,0);
  assert.equal(knownCounts(pending.state)['wan-3'],4);
  playAction(game,pending,{type:'win'});
  const {state} = tableView(game);
  assert.equal(state.players.self.melds[0].type,'pung');
  assert.ok(state.players.self.discards[0].winClaimed);
  assert.equal(state.players.right.win.tile,'wan-3');
  assert.equal(game.ledger.entries.length,1);
  assert.equal(game.ledger.entries[0].reason,'win');
  game.finishDraw();
  const settled=tableView(game);
  assert.equal(settled.state.players.right.win.robKong,true);
  assert.deepEqual(settled.payments[0],{from:'self',to:'right',amount:4,reason:'robKong'});
});

test('wall exhaustion reveals sorted hands and payments without changing the underlying deal', () => {
  const game = fixture([['tong-3'],['wan-8'],['wan-4','wan-1'],['tiao-3']]);
  game.finishDraw();
  const view = tableView(game);
  assert.deepEqual(view.scores,[-192,64,64,64]);
  assert.deepEqual(view.payments,[
    {from:'self',to:'right',amount:64,reason:'flowerPig'},
    {from:'self',to:'top',amount:64,reason:'flowerPig'},
    {from:'self',to:'left',amount:64,reason:'flowerPig'},
  ]);
  assert.deepEqual(view.state.players.top.hand,['wan-1','wan-4']);
  assert.deepEqual(game.players[2].hand,['wan-4','wan-1']);
  assert.equal(view.state.wall,undefined);
});
