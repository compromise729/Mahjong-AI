import {TILE_IDS} from '../../ui/src/game/tiles.js';
import {winningHandValue} from '../../ui/src/game/hand-value.js';
import {encodeAction,SUITS} from './engine.mjs';

const INDEX=new Map(TILE_IDS.map((t,i)=>[t,i]));
const CACHE=new Map();
const INF=31;

// Same completion-distance DP as ui/src/game/decision/efficiency.js. Along
// with each minimum cost keep the union of ranks missing from optimal
// completions. Adding a tile improves exactly when its bit is in that union.
// This avoids rerunning the DP for each possible draw after each discard.
// State: number of completed/planned groups, pair, and sequences started at
// each of the preceding two ranks. A pung leaves room for one more copy.
function transitions(canStart,cap){
  return Array.from({length:250},(_,state)=>{
    const groups=Math.floor(state/50),pair=Math.floor(state/25)%2;
    const prev=Math.floor(state/5)%5,prev2=state%5;
    const edges=[];
    for(let seq=0;seq<=(canStart?4-groups:0);seq++){
      for(let trip=0;trip<=1;trip++)for(let eye=0;eye<=1-pair;eye++){
        const count=prev+prev2+seq+3*trip+2*eye;
        if(count>cap||groups+seq+trip>4)continue;
        edges.push((groups+seq+trip)*50+(pair+eye)*25+seq*5+prev,count);
      }
    }
    return edges;
  });
}
const EDGES=[false,true].map(canStart=>[0,1,4].reduce((t,c)=>{
  t[c]=transitions(canStart,c);return t;
},{}));
function suitTable(counts,caps,start){
  let key=0;
  for(let i=start;i<start+9;i++){
    const digit=caps[i]===4?counts[i]:caps[i]===1?5+counts[i]:7;
    key=key*8+digit;
  }
  const cached=CACHE.get(key);
  if(cached)return cached;
  let cost=new Uint8Array(250).fill(INF),next=new Uint8Array(250);
  let mask=new Uint16Array(250),draws=new Uint16Array(250);
  cost[0]=0;
  for(let rank=0;rank<9;rank++){
    const edges=EDGES[Number(rank<=6)][caps[start+rank]],n=counts[start+rank];
    next.fill(INF);
    for(let i=0;i<250;i++){
      if(cost[i]===INF)continue;
      const list=edges[i];
      for(let j=0;j<list.length;j+=2){
        const dest=list[j],need=list[j+1]-n,value=cost[i]+Math.max(need,0);
        if(value>next[dest])continue;
        const bits=mask[i]|(need>0?1<<rank:0);
        draws[dest]=value===next[dest]?draws[dest]|bits:bits;
        next[dest]=value;
      }
    }
    [cost,next]=[next,cost];[mask,draws]=[draws,mask];
  }
  const table=new Uint16Array(20);
  for(let i=0;i<10;i++){
    table[i]=cost[i*25];table[i+10]=mask[i*25];
  }
  if(CACHE.size>=100000)CACHE.clear();
  CACHE.set(key,table);
  return table;
}
function shape({counts,caps,first,second,groups,unseen}){
  const a=suitTable(counts,caps,first),b=suitTable(counts,caps,second);
  let cost=INF,draws=0;
  // Each table index is 2 * groups + pair. Allocate just one pair overall.
  for(let i=0;i<=2*groups+1;i++){
    const j=2*groups+1-i,c=a[i]+b[j];
    if(c>cost)continue;
    const bits=(a[i+10]<<first)|(b[j+10]<<second);
    draws=c===cost?draws|bits:bits;cost=c;
  }
  if(groups===4){
    // Seven pairs: quads count twice. First finish singleton ranks, then
    // spend two draws per new pair. Do not count the missing suit.
    let need=7,odd=0,singles=0,available=0;
    for(const start of [first,second])for(let i=start;i<start+9;i++){
      need-=counts[i]>>1;
      if(counts[i]&1){singles|=1<<i;odd++;}
      if(counts[i]<4)available|=1<<i;
    }
    const c=need*2-Math.min(need,odd),bits=need>odd?available:singles;
    if(c<=cost){draws=c===cost?draws|bits:bits;cost=c;}
  }
  let ukeire=0;
  for(let bits=draws;bits;bits&=bits-1)ukeire+=unseen[31-Math.clz32(bits&-bits)];
  return {shanten:cost-1,ukeire,draws};
}
function publicInfo(game){
  const p=game.players[game.actor],counts=new Uint8Array(27);
  const caps=new Uint8Array(27).fill(4),unseen=new Uint8Array(27).fill(4);
  for(const tile of p.hand){const i=INDEX.get(tile);counts[i]++;unseen[i]--;}
  for(const player of game.players){
    for(const d of player.discards)unseen[INDEX.get(d.tile)]--;
    for(const m of player.melds){
      const i=INDEX.get(m.tile),n=m.type==='pung'?3:4;
      unseen[i]-=n;
      if(player===p)caps[i]-=n;
    }
    if(player.win?.selfDraw)unseen[INDEX.get(player.win.tile)]--;
  }
  if(game.pending?.rob)unseen[INDEX.get(game.pending.tile)]--;
  const missing=SUITS.indexOf(p.missing)*9;
  const pressure=[0,0,0];
  for(const other of game.players){
    if(other===p||other.won)continue;
    const threat=Math.min(1,(other.draws+other.melds.length*2)/12);
    for(let s=0;s<3;s++)if(other.missing!==SUITS[s])pressure[s]+=threat/3;
  }
  return {counts,caps,unseen,missing,pressure,melds:p.melds,groups:4-p.melds.length,lastFour:game.wall.length<4,
    first:(missing+9)%27,second:(missing+18)%27};
}
// Bounded heuristic, not a probability. Other seats' concealed tiles, queued
// responses and future wall order are deliberately absent from the inputs.
function danger({unseen,pressure},i){
  const rank=i%9;
  let support=0;
  if(rank>=2)support+=unseen[i-2]*unseen[i-1];
  if(rank>=1&&rank<=7)support+=unseen[i-1]*unseen[i+1];
  if(rank<=6)support+=unseen[i+1]*unseen[i+2];
  return pressure[Math.floor(i/9)]*(unseen[i]/8+support/96);
}
// Use the actual scoring rules for each possible wait. Unseen counts are public
// upper bounds, not knowledge of which tiles the wall still contains.
function waitValues({counts,melds,unseen,missing},draws,ukeire){
  const hand=[];
  for(let i=0;i<27;i++)for(let n=0;n<counts[i];n++)hand.push(TILE_IDS[i]);
  let max=0,total=0;
  for(let bits=draws;bits;bits&=bits-1){
    const i=31-Math.clz32(bits&-bits);
    const value=winningHandValue([...hand,TILE_IDS[i]],melds,SUITS[missing/9]);
    if(!value)throw Error('Ready-hand count and scoring rules disagree');
    max=Math.max(max,value.multiplier);
    total+=unseen[i]*value.multiplier;
  }
  return [max,ukeire?total/ukeire:0];
}
function evaluate(state,action,tile=-1){
  const {shanten,ukeire,draws}=shape(state);
  const risk=tile<0?0:danger(state,tile);
  // A declared kong occupies one three-tile group, just like a pung. Count
  // these groups when measuring progress towards 清一色 and 断幺九.
  const {counts,caps,first,second}=state;
  let majority=0,terminals=0;
  for(const start of [first,second]){
    let suit=0;
    for(let i=start;i<start+9;i++){
      const n=counts[i]+(caps[i]===4?0:3);
      suit+=n;
      if(i===start||i===start+8)terminals+=n;
    }
    majority=Math.max(majority,suit);
  }
  const potential=(terminals===0 ? .32 : terminals===1 ? .15 : 0)+Math.max(0,majority-9)*.19;
  // A dead wait still qualifies for the end-of-wall ready-hand settlement.
  const dead=ukeire===0&&!(state.lastFour&&shanten===0);
  const terminal=tile>=0&&(tile%9===0||tile%9===8);
  const [maxValue,liveValue]=shanten===0?waitValues(state,draws,ukeire):[0,0];
  const valueBonus=shanten===0
    ? .36*Math.log2(Math.max(1,liveValue))+(state.lastFour ? .18 : .04)*Math.log2(Math.max(1,maxValue))
    : potential;
  const score=valueBonus-3*shanten+.12*Math.min(ukeire,8)+.04*Math.min(20,Math.max(0,ukeire-8))
    +.012*Math.max(0,ukeire-28)-(dead?2.2:0)
    +(terminal ? .1 : 0)-risk*(.65+.4*shanten);
  return {action,shanten,ukeire,risk,score,maxValue,liveValue,majority,terminals};
}
function discard(state,i){
  state.counts[i]--;
  const candidate=evaluate(state,i,i);
  state.counts[i]++;
  return candidate;
}
function claim(state,action,type,i){
  const n=type==='pung'?2:type==='openKong'?3:type==='addedKong'?1:4;
  const used=type==='pung'?3:type==='addedKong'?1:4;
  const group=Number(type!=='addedKong');
  const melds=state.melds,tile=TILE_IDS[i];
  state.melds=type==='addedKong'?melds.map(m=>m.tile===tile?{...m,type}:m):[...melds,{type,tile}];
  state.counts[i]-=n;state.caps[i]-=used;state.groups-=group;
  let candidate;
  if(type==='pung'){
    // The immediate forced discard is part of the decision to call.
    const forced=state.counts.subarray(state.missing,state.missing+9).some(Boolean);
    for(let j=0;j<27;j++){
      if(!state.counts[j]||forced&&(j<state.missing||j>=state.missing+9))continue;
      const after=discard(state,j);
      if(!candidate||after.score>candidate.score)candidate=after;
    }
    candidate.action=action;
    candidate.score-=state.groups===3?1.65:.3;
  }else{
    candidate=evaluate(state,action,type==='addedKong'?i:-1);
    candidate.score+=type==='concealedKong'?1.5:.85;
  }
  state.counts[i]+=n;state.caps[i]+=used;state.groups+=group;state.melds=melds;
  return candidate;
}

export function minimumShantenDiscard(game,discards){
  const state=publicInfo(game);
  let best=Infinity,id=Infinity;
  for(const {tile} of discards){
    const i=INDEX.get(tile);
    state.counts[i]--;
    const {shanten}=shape(state);
    state.counts[i]++;
    if(shanten<best||shanten===best&&i<id){best=shanten;id=i;}
  }
  return id;
}

export function rankFast(game,legal=game.legalActions()){
  const state=publicInfo(game);
  return legal.map(a=>{
    const action=encodeAction(a);
    if(a.type==='win')return {action,shanten:-1,ukeire:0,risk:0,score:10};
    if(a.type==='pass')return evaluate(state,action);
    const i=INDEX.get(a.tile);
    return a.type==='discard'?discard(state,i):claim(state,action,a.type,i);
  }).sort((a,b)=>b.score-a.score||a.action-b.action);
}
