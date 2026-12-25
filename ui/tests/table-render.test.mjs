import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {createGame, createDemoGame, initializeGame, applyEvent, undo, concealedCount} from '../src/game/state.js';

const server=await createServer({server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
after(()=>server.close());
const {Table}=await server.ssrLoadModule('/src/components/Table.jsx');
const ready=['wan-1','wan-2','wan-3','wan-4','wan-5','wan-6','tiao-2','tiao-3','tiao-4','tiao-6','tiao-7','tiao-8','wan-9'];
const game=()=>initializeGame(createGame(),{hand:ready,missing:{self:'tong',left:'tong',top:'tong',right:'tong'}});
const render=state=>renderToStaticMarkup(createElement(Table,{state,selectedPlayer:'self',onSelectPlayer:()=>{},onSelectOwnTile:()=>{}}));
const seat=(markup,id)=>markup.split(`data-player="${id}"`)[1].split('class="public-tiles"')[0];
const count=(markup,pattern)=>[...markup.matchAll(pattern)].length;

for(const id of ['top','left','right']){
  for(const winType of ['discard','selfDraw'])test(`${id} ${winType} lays concealed backs and only the winning face flat; undo stands them up`,()=>{
    const before=winType==='discard'?applyEvent(applyEvent(game(),{player:'self',type:'draw',tile:'wan-8'}),{player:'self',type:'discard',tile:'wan-9'}):applyEvent(game(),{player:id,type:'draw'});
    const state=applyEvent(before,{player:id,type:'win',winType,tile:'wan-9',...(winType==='discard'?{source:'self'}:{})});
    const html=seat(render(state),id);
    const group=html.match(/class="laid-backs">([\s\S]*?)<\/div>/)?.[1]??'';
    assert.equal(count(group,/tile-back/g),concealedCount(state.players[id]));
    assert.doesNotMatch(group,/opponent-win/);
    assert.equal(count(html,/class="tile tile-back  tile-flat /g),concealedCount(state.players[id]));
    assert.equal(count(html,/class="tile   tile-flat /g),1);
    assert.equal(count(html,/tile-standing/g),0);
    assert.match(html,/wan-9\.svg/);
    if(winType==='discard')assert.equal(count(render(state),/src="\/tiles\/wan-9\.svg/g),1,'winning physical tile must leave the visible river');
    const restored=seat(render(undo(state)),id);
    assert.doesNotMatch(restored,/laid-backs/);
    assert.equal(count(restored,/tile-standing /g),concealedCount(before.players[id]));
    assert.equal(count(restored,/opponent-win/g),0);
  });
}

test('standing concealed shells have no stacked 3D layers or hidden face images',()=>{
  const html=render(game());
  for(const id of ['top','left','right']){
    const hand=seat(html,id);
    assert.equal(count(hand,/tile-body-layer/g),0);
    assert.equal(count(hand,/tile-volume/g),0);
    assert.equal(count(hand,/tile-standing-shell/g),13);
    assert.doesNotMatch(hand,/back\.svg/);
  }
});

test('meld widths count physical tiles and public bodies have no live depth stacks',()=>{
  const html=render(createDemoGame());
  assert.match(html,/data-player="left" style="--hand-count:10;--meld-count:3;--groups:1"/);
  assert.match(html,/data-player="right" style="--hand-count:10;--meld-count:4;--groups:1"/);
  assert.doesNotMatch(html,/tile-body-layer|tile-volume|tile-edge|back\.svg/);
});

test('only the chosen copy lifts when the draw duplicates an existing tile',()=>{
  const state=createDemoGame();
  for(const selectedSlot of [undefined,12,13]){
    const html=renderToStaticMarkup(createElement(Table,{
      state,selectedPlayer:'self',selectedTile:'tong-5',selectedSlot,onSelectOwnTile:()=>{},
    })).split('class="hand-tiles"')[1];
    assert.equal(count(html,/aria-pressed="true"/g),1);
    assert.equal(html.split('class="drawn-tile"')[1].includes('aria-pressed="true"'),selectedSlot!==12);
  }
});

test('recording a move preserves the undo stack without nesting previous history',()=>{
  const before=game();
  const first=applyEvent(before,{player:'self',type:'draw',tile:'wan-8'});
  const second=applyEvent(first,{player:'self',type:'discard',tile:'wan-8'});
  assert.ok(second.history.every(position=>!('history' in position)));
  assert.deepEqual(undo(second),first);
  assert.deepEqual(undo(undo(second)),before);
});

test('side discard rows expose the inner short ends and stack toward the viewer',()=>{
  const state=game();
  for(const id of ['left','right']){
    state.players[id].discards=Array.from({length:8},(_,i)=>({id:i,tile:`tong-${i+1}`}));
  }
  const html=render(state);
  for(const id of ['left','right']){
    const river=html.split(`class="table-river river-${id}"`)[1].split('</div>')[0];
    const depth=[...river.matchAll(/z-index:(\d+)/g)].map(match=>Number(match[1]));
    assert.equal(depth.length,8);
    assert.ok(Math.min(...depth.slice(0,6))>Math.max(...depth.slice(6)));
    assert.ok(id==='left'?depth[5]>depth[0]:depth[0]>depth[5]);
  }
});
