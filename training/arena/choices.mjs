// A policy ranks a small set of strong legal actions. No wall order or hidden hands.
import {TILE_IDS} from '../../ui/src/game/tiles.js';
import {rankFast} from '../sim/fast.mjs';
import {encodeAction} from '../sim/engine.mjs';

export const WIDTH=8, FEATURES=72;
const index=new Map(TILE_IDS.map((t,i)=>[t,i]));
const suit=t=>t.split('-')[0];

export function candidates(game){
  const legal=game.legalActions();
  const win=legal.find(a=>a.type==='win');
  if(win||legal.length===1)return [{action:encodeAction(win??legal[0])}];
  const ranked=rankFast(game,legal);
  // Always keep the heuristic's top choice. Avoid exploring a higher shanten
  // discard when a better one is available. Claims can change the hand length.
  const discards=ranked.filter(x=>x.action<27);
  const best=Math.min(...discards.map(x=>x.shanten));
  const live=discards.some(x=>x.shanten===0&&x.ukeire>0);
  return ranked.filter((x,i)=>!i||x.action>=27||
    (x.shanten===best&&(!live||x.ukeire>0))).slice(0,WIDTH);
}

export function features(game,options){
  const seat=game.actor, p=game.players[seat], top=options[0];
  const opponents=[1,2,3].map(i=>game.players[(seat+i)%4]);
  const hand=new Uint8Array(27), known=new Uint8Array(27);
  for(const t of p.hand){hand[index.get(t)]++;known[index.get(t)]++;}
  for(const q of game.players){
    for(const d of q.discards)known[index.get(d.tile)]++;
    for(const m of q.melds)known[index.get(m.tile)]+=m.type==='pung'?3:4;
    if(q.win?.selfDraw)known[index.get(q.win.tile)]++;
  }
  const pairs=hand.reduce((n,v)=>n+Math.floor(v/2),0);
  const triples=hand.reduce((n,v)=>n+Number(v>=3),0);
  return options.map(({action,shanten,ukeire,risk,score,maxValue,liveValue,majority,terminals},rank)=>{
    const tile=action===136?game.pending.tile:TILE_IDS[action%27];
    const t=index.get(tile), s=suit(tile), r=t%9;
    const row=[
      // Log prior over the ranked candidates. The initial network adds zero.
      rank===0?0:-.1-.16*rank-Math.min(3,1.1*(top.score-score)),
      rank/(options.length-1),Number(!rank),shanten/5,ukeire/32,risk,
      (shanten-top.shanten)/3,(ukeire-top.ukeire)/32,risk-top.risk,
      Number(action<27),Number(action>=27&&action<54),Number(action>=54&&action<81),
      Number(action>=81&&action<108),Number(action>=108&&action<135),Number(action===136),
      Number(game.phase==='response'),
      game.wall.length/55,game.active().length/4,p.melds.length/4,p.draws/30,
      pairs/7,triples/4,Number(s===p.missing),Number(p.passed[tile]!=null),
      Math.min(r,8-r)/4,Number(r===0||r===8),
      p.hand.filter(x=>suit(x)===s).length/14,p.melds.filter(m=>suit(m.tile)===s).length/4,
      Number(game.drawn===tile&&game.phase==='turn'),Number(game.afterPung),
      Number(game.replacement&&game.phase==='turn'),Number(game.dealer===seat),
      (score-top.score)/4,majority/14,terminals/8,
      Number(p.melds.every(m=>m.type==='concealedKong')),Number(shanten===0),
      Number(ukeire===0),Math.log2(1+maxValue)/5,Math.log2(1+liveValue)/5
    ];
    // Share the same local description across suits. Never wrap across suit boundaries.
    for(let d=-3;d<=3;d++){
      if(r+d<0||r+d>8)row.push(-1,-1);
      else row.push(hand[t+d]/4,known[t+d]/4);
    }
    for(const q of opponents){
      row.push(Number(q.won),Number(q.missing===s),q.melds.length/4,
        q.melds.filter(m=>suit(m.tile)===s).length/4,
        q.discards.filter(x=>x.tile===tile).length/4,
        q.discards.filter(x=>suit(x.tile)===s).length/18);
    }
    if(row.length!==FEATURES||!row.every(Number.isFinite))throw Error('Invalid feature vector');
    return row;
  });
}
