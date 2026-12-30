import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,encodeAction} from '../../training/sim/engine.mjs';
import {visibleState} from '../../training/sim/policies.mjs';
import {candidates,features} from '../../training/arena/choices.mjs';
import {requestBotMove} from '../src/play/bot.js';
import {analyzeDecision} from '../src/game/decision/agent.js';
import {applyEvent,initializeGame,createGame} from '../src/game/state.js';
import {createMatch,exchangeThree,chooseMissing,botTurn,tableView,playAction} from '../src/play/match.js';

const bot = (state,actions) => new Promise((resolve,reject)=>requestBotMove({state,actions},resolve,reject));

test('assistant pung preview matches the next trained discard and preserves pass',async()=>{
  const {rerankDecision}=await import('../src/policy/decision.js');
  const hand=['wan-9','wan-9','wan-1','wan-2','wan-3','wan-4','wan-5','wan-6','tiao-2','tiao-3','tiao-4','tiao-6','tiao-7'];
  const setup=initializeGame(createGame(),{hand,dealerSeat:'left',missing:{self:'tong',left:'tong',right:'tong',top:'tong'}});
  const state=applyEvent(setup,{player:'left',type:'discard',tile:'wan-9'});
  const advice=s=>rerankDecision(s,analyzeDecision(s,{samples:8,searchDepth:0}));
  const result=advice(state);
  const pung=result.candidates.find(a=>a.type==='pung');
  assert.ok(result.candidates.some(a=>a.type==='pass'));
  const next=advice(applyEvent(state,pung.event)).recommendedAction;
  assert.equal(pung.followUp.tile,next.tile);
  assert.equal(pung.efficiency.shanten,next.efficiency.shanten);
});

test('mini-game bot uses the 03 actor even when fast and the old analysis prefer 1 wan', async()=>{
  const game=new Game({seed:12});
  const state=visibleState(game,game.actor);
  const action=await bot(state, game.legalActions());
  assert.equal(action.tile,'wan-9');
});

test('assistant and bots match PyTorch including the log prior and masked mean',async()=>{
  const {actorLogits}=await import('../src/policy/actor.js');
  const {rerankDecision}=await import('../src/policy/decision.js');
  // Reference logits from the original FP32 lane-0/best.pt, in training candidate order.
  for(const [seed,expected,tile] of [
    [10,[.5416095,.7363147,1.1095160],'tong-8'],
    [12,[-3.8820426,1.4902326,-.6322681,-2.0980902],'wan-9'],
    [46,[2.5397093,4.9885230,.7982675],'wan-7']
  ]){
    const g=new Game({seed}),state=visibleState(g,g.actor),actions=g.legalActions();
    const logits=actorLogits(features(g,candidates(g)));
    assert.equal(logits.length,expected.length);
    expected.forEach((v,i)=>assert.ok(Math.abs(logits[i]-v)<.0001));
    const result=analyzeDecision(state,{samples:0,searchDepth:0});
    const advice=rerankDecision(state,result);
    assert.equal(advice.recommendedAction.tile,tile);
    assert.equal(advice.candidates[0],advice.recommendedAction);
    assert.equal(advice.agentVersion,'PPO-03 · lane-0');
    assert.equal((await bot(state,[...actions].reverse())).tile,tile);
  }
});

test('masked public features match training across seat rotations, claims and exits',async()=>{
  const {policyView}=await import('../src/policy/rank.js');
  let responses=0,late=0,kongs=0,afterPung=0;
  for(let seed=0;seed<35;seed++){
    const g=new Game({seed});
    while(!g.done){
      const state=visibleState(g,g.actor),legal=g.legalActions(),options=candidates(g);
      for (const id of ['right','top','left']) {
        Object.defineProperty(state.players[id],'hand',{get(){throw Error('Hidden information');}});
      }
      if(options.length>1){
        const view=policyView(state,legal);
        const actual=candidates(view);
        assert.deepEqual(actual.map(a=>a.action),options.map(a=>a.action));
        // The simulator accumulates public threats in absolute seat order.
        // Compare the float32 features actually consumed by the network.
        assert.deepEqual(Float32Array.from(features(view,actual).flat()),Float32Array.from(features(g,options).flat()));
        responses+=Number(g.phase==='response');
        late+=Number(g.active().length===2);
        kongs+=Number(g.replacement);
        afterPung+=Number(g.afterPung);
      }
      g.step(encodeAction(await bot(state,legal)));
    }
  }
  assert.ok(responses&&late&&kongs&&afterPung);
});

test('browser game keeps legal human choices and settles complete games with trained bots',async()=>{
  for (const rand of [.17,.47,.68,.85]){
    const g=createMatch(()=>rand);
    const hand=g.players[0].hand;
    const slots=hand.map((_,i)=>i);
    const exchange=hand.map(t=>slots.filter(i=>hand[i].split('-')[0]===t.split('-')[0])).find(a=>a.length>=3);
    exchangeThree(g,exchange.slice(0,3));
    chooseMissing(g,'wan');
    while(!g.done){
      const view=tableView(g);
      const {state,actions}=botTurn(g)??view;
      const move=await bot(state,actions);
      assert.ok(actions.includes(move));
      playAction(g,view,move);
    }
    assert.equal(g.ledger.scores.reduce((a,b)=>a+b,0),0);
  }
});
