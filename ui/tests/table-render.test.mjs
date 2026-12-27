import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {createGame, createDemoGame, initializeGame, applyEvent, undo, concealedCount, TILE_IDS} from '../src/game/state.js';

const server=await createServer({server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
after(()=>server.close());
const {Table}=await server.ssrLoadModule('/src/components/Table.jsx');
const ready=['wan-1','wan-2','wan-3','wan-4','wan-5','wan-6','tiao-2','tiao-3','tiao-4','tiao-6','tiao-7','tiao-8','wan-9'];
const game=()=>initializeGame(createGame(),{hand:ready,missing:{self:'tong',left:'tong',top:'tong',right:'tong'}});
const render=state=>renderToStaticMarkup(createElement(Table,{state,selectedPlayer:'self',onSelectPlayer:()=>{},onSelectOwnTile:()=>{}}));
const seat=(markup,id)=>markup.split(`data-player="${id}"`)[1].split('class="public-tiles"')[0];
const count=(markup,pattern)=>[...markup.matchAll(pattern)].length;

test('all 27 faces use the original SVG without a network request on first draw',async()=>{
  const {Tile}=await server.ssrLoadModule('/src/components/Tile.jsx');
  for(const tile of TILE_IDS){
    const html=renderToStaticMarkup(createElement(Tile,{tile,standing:true}));
    const src=html.match(/<img [^>]*src="([^"]+)"/)?.[1];
    assert.ok(src?.startsWith('data:image/svg+xml,'),tile);
    const original=await readFile(new URL(`../public/tiles/${tile}.svg`,import.meta.url),'utf8');
    assert.equal(decodeURIComponent(src.split(',')[1]).replaceAll('\r\n','\n'),original.replaceAll('\r\n','\n'));
    assert.match(html,/decoding="sync"/);
  }
});

test('wind labels follow the dealer and the playing order in the shared hub',()=>{
  const state=createDemoGame();
  for(const [dealer, expected] of Object.entries({self:'东南西北',right:'北东南西',top:'西北东南',left:'南西北东'})){
    const html=render({...state,dealerSeat:dealer});
    const seats=['self','right','top','left'].map(id=>html.match(new RegExp('center-seat center-'+id+'[^>]*><b>([^<]*)<'))[1]);
    assert.equal(seats.join(''),expected);
  }
});

test('assistant remains the landing screen with a game entrance in its header',async()=>{
  const {App}=await server.ssrLoadModule('/src/App.jsx');
  const html=renderToStaticMarkup(createElement(App));
  assert.match(html.split('</header>')[0],/小游戏/);
  assert.match(html,/智能决策建议/);
});

test('play room has one dealer and only hand actions, no assistant tools or seat switching',async()=>{
  const {PlayRoom}=await server.ssrLoadModule('/src/play/PlayRoom.jsx');
  const {createMatch,exchangeThree,chooseMissing}=await server.ssrLoadModule('/src/play/match.js');
  const match=createMatch(()=>0);
  const draw=()=>renderToStaticMarkup(createElement(PlayRoom,{game:match}));
  const opening=draw();
  assert.match(opening,/换三张/);
  assert.equal(count(opening,/class="dealer-mark"/g),1);
  assert.doesNotMatch(opening,/智能决策建议|手牌设置|选择上家|撤销/);
  assert.equal(count(opening,/aria-pressed=/g),14);
  const first=match.players[0].hand.findIndex((t,i,hand)=>t.split('-')[0]===hand[i+2]?.split('-')[0]);
  exchangeThree(match,[first,first+1,first+2]);
  assert.match(draw(),/缺万/);
  chooseMissing(match,match.players[0].hand[0].split('-')[0]);
  const hand=draw().split('class="hand-tiles"')[1].split('</section>')[0];
  const enabled=hand.match(/<button [^>]+>/g).filter(s=>!s.includes('disabled'));
  assert.equal(enabled.length,14);
  assert.ok(!draw().includes('请先打缺门'));
});

test('the player can claim an open kong or a pung above their hand, or pass',async()=>{
  const {PlayRoom}=await server.ssrLoadModule('/src/play/PlayRoom.jsx');
  const {createMatch,exchangeThree,chooseMissing}=await server.ssrLoadModule('/src/play/match.js');
  const game=createMatch(()=>0);
  exchangeThree(game,[0,1,2]);
  chooseMissing(game,'wan');
  game.players[0].hand=['tong-5','tong-5','tong-5','wan-1','wan-3','tiao-2','tiao-3','tiao-5','tong-1','tong-2','tong-3','tong-4','tong-6'];
  game.pending={source:1,tile:'tong-5',eventId:1,rob:false};
  game.phase='response';
  game.events.push({type:'discard',seat:1,tile:'tong-5',id:1});
  const html=renderToStaticMarkup(createElement(PlayRoom,{game}));
  const controls=html.split('class="own-hand"')[0].split('class="own-player"')[1];
  assert.match(controls,/>碰</);
  assert.match(controls,/>明杠</);
  assert.match(controls,/>过</);
  assert.doesNotMatch(controls,/抢杠胡|>胡</);
});

test('an added kong permits robbing or passing, never pung or open kong',async()=>{
  const {PlayRoom}=await server.ssrLoadModule('/src/play/PlayRoom.jsx');
  const {createMatch}=await server.ssrLoadModule('/src/play/match.js');
  const game=createMatch(()=>0);
  Object.assign(game.players[0],{hand:ready.filter(t=>t!=='wan-3').concat('wan-9'),missing:'tong'});
  game.players[1].melds=[{id:1,type:'pung',tile:'wan-3',source:3}];
  game.pending={source:1,tile:'wan-3',eventId:2,rob:true};
  game.phase='response';
  game.events.push({type:'kongOffer',seat:1,tile:'wan-3',id:2});
  const html=renderToStaticMarkup(createElement(PlayRoom,{game}));
  const controls=html.split('class="own-hand"')[0].split('class="own-player"')[1];
  assert.match(controls,/抢杠胡/);
  assert.match(controls,/>过</);
  assert.doesNotMatch(controls,/>碰<|明杠/);
});

test('a drawn game shows the four net scores with the payment reasons',async()=>{
  const {PlayRoom}=await server.ssrLoadModule('/src/play/PlayRoom.jsx');
  const {createMatch}=await server.ssrLoadModule('/src/play/match.js');
  const match=createMatch(()=>0);
  match.players[0].missing='wan';
  match.finishDraw();
  const html=renderToStaticMarkup(createElement(PlayRoom,{game:match}));
  assert.match(html,/牌墙摸完/);
  assert.equal(count(html,/class="score-line /g),4);
  assert.ok(html.includes('收支明细') && html.includes('花猪') && html.includes('-192'));
  for(const id of ['top','left','right']){
    const hand=seat(html,id);
    assert.doesNotMatch(hand,/tile-back|tile-standing|opponent-win/);
    assert.equal(count(hand,/class="tile   tile-flat /g),13);
  }
});

test('a third win reveals every seat, including concealed kongs, with each winning tile separate',async()=>{
  const {PlayRoom}=await server.ssrLoadModule('/src/play/PlayRoom.jsx');
  const {createMatch}=await server.ssrLoadModule('/src/play/match.js');
  const match=createMatch(()=>0);
  const draw=()=>renderToStaticMarkup(createElement(PlayRoom,{game:match}));
  match.initial=false;
  match.players[0].hand=ready;
  match.players[1].hand=[...ready,'wan-9'];
  match.players[1].discarded=true;
  match.drawn='wan-9';
  match.finishWins([1],1,true);
  assert.equal(count(seat(draw(),'right'),/tile-back/g),13);
  match.players[2].hand=['wan-2','wan-3','wan-4','wan-5','wan-6','wan-7','tiao-2','tiao-3','tiao-4','tiao-6','tiao-7','tiao-8','wan-8'];
  match.players[3].hand=match.players[2].hand.slice(3);
  match.players[3].melds=[{id:4,type:'concealedKong',tile:'tiao-5'}];
  match.anyMeld=true;
  match.pending={tile:'wan-8',eventId:match.emit('discard',0,{tile:'wan-8'})};
  match.finishWins([2,3],0,false);
  const html=draw();
  assert.doesNotMatch(html,/tile-back|未公开的牌/);
  for(const [id,n] of [['right',14],['top',14],['left',11]]){
    assert.equal(count(seat(html,id),/class="tile   tile-flat /g),n);
    assert.equal(count(seat(html,id),/opponent-win/g),1);
  }
  const scores=html.split('class="play-scores"')[1].split('<details')[0];
  assert.doesNotMatch(scores,/平胡/);
  assert.match(scores,/门前清 4倍.*（门前清×2、断幺九×2）/);
  assert.match(scores,/门前清 4倍.*（门前清×2、自摸×2）/);
  assert.match(scores,/门前清 8倍.*（门前清×2、断幺九×2、根×2）.*根牌　五条/);
});

test('settlement leads with the largest pattern, keeps ties stable and shows the actual capped factors',async()=>{
  const {settlementPattern}=await server.ssrLoadModule('/src/play/settlement.js');
  const value={name:'清一色',patternMultiplier:4,bonuses:[{name:'门前清',multiplier:2},{name:'断幺九',multiplier:2}],multiplier:16};
  assert.deepEqual(settlementPattern(value),{name:'清一色',details:'清一色×4、门前清×2、断幺九×2'});
  value.bonuses.push({name:'天胡',multiplier:32},{name:'自摸',multiplier:2});
  assert.deepEqual(settlementPattern({...value,capped:true,multiplier:512}),{name:'天胡',details:'清一色×4、门前清×2、断幺九×2、天胡×32、自摸×2，512倍封顶'});
  assert.deepEqual(settlementPattern({name:'平胡',patternMultiplier:1,bonuses:[],multiplier:1}),{name:'平胡',details:'平胡×1'});
  for(const name of ['门前清','断幺九']){
    const scored={name:'平胡',patternMultiplier:1,bonuses:[{name,multiplier:2}],multiplier:2};
    assert.deepEqual(settlementPattern(scored),{name,details:name+'×2'});
  }
  assert.deepEqual(settlementPattern({
    name:'碰碰胡',patternMultiplier:2,bonuses:[{name:'门前清',multiplier:2}],multiplier:4,
  }),{name:'碰碰胡',details:'碰碰胡×2、门前清×2'});
});

for(const id of ['top','left','right']){
  for(const winType of ['discard','selfDraw'])test(`${id} ${winType} lays concealed backs and only the winning face flat; undo stands them up`,()=>{
    const before=winType==='discard'?applyEvent(applyEvent(game(),{player:'self',type:'draw',tile:'wan-8'}),{player:'self',type:'discard',tile:'wan-9'}):applyEvent(game(),{player:id,type:'draw'});
    const state=applyEvent(before,{player:id,type:'win',winType,tile:'wan-9',...(winType==='discard'?{source:'self'}:{})});
    const html=seat(render(state),id);
    const group=html.match(/class="laid-tiles">([\s\S]*?)<\/div>/)?.[1]??'';
    assert.equal(count(group,/tile-back/g),concealedCount(state.players[id]));
    assert.doesNotMatch(group,/opponent-win/);
    assert.equal(count(html,/class="tile tile-back  tile-flat /g),concealedCount(state.players[id]));
    assert.equal(count(html,/class="tile   tile-flat /g),1);
    assert.equal(count(html,/tile-standing/g),0);
    assert.match(html,/data-tile="wan-9"/);
    if(winType==='discard')assert.equal(count(render(state),/data-tile="wan-9"/g),1,'winning physical tile must leave the visible river');
    const restored=seat(render(undo(state)),id);
    assert.doesNotMatch(restored,/laid-tiles/);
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

test('own missing suit moves to the right and dims after declaration without changing the deal',()=>{
  const state=createDemoGame();
  const own=state.players.self;
  const original=[...own.hand];
  const rack=original.slice(0,-1);
  for(const suit of [null,'wan','tiao','tong']){
    own.missing=suit;
    const html=render(state).split('class="hand-tiles"')[1].split('</section>')[0];
    const [group,draw]=html.split('class="drawn-tile"');
    const cells=[...group.matchAll(/<button [^>]*class="([^"]+)"[^>]*><img [^>]*data-tile="([a-z]+-\d)"/g)];
    const missing=t=>t.split('-')[0]===suit;
    assert.deepEqual(cells.map(m=>m[2]),[...rack.filter(t=>!missing(t)),...rack.filter(missing)]);
    for(const [,classes,tile] of cells) assert.equal(classes.includes('is-missing'),missing(tile));
    assert.equal(draw.includes('is-missing'),suit==='tong');
    assert.match(draw,/data-tile="tong-5"/);
    assert.deepEqual(own.hand,original);
  }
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

test('long rivers use wider rows, leaving the top standing hand and the controls clear',()=>{
  const state=game();
  for(const n of [5,12,15,19,24,31]){
    for(const player of Object.values(state.players)){
      player.discards=Array.from({length:n},(_,i)=>({id:i,tile:'tong-1'}));
    }
    const html=render(state);
    for(const id of ['top','self','left','right']){
      const river=html.split(`class="table-river river-${id}"`)[1].split('</div>')[0];
      assert.equal(count(river,/tile-flat/g),n);
      const columns=Number(river.match(/--columns:(\d+)/)?.[1]);
      const side=['left','right'].includes(id);
      assert.ok(columns>=6 && Math.ceil(n/columns) <= (side?5:2));
      if(side && n<=30) assert.equal(columns,6,'wide screens keep the six-tile rows at normal width');
    }
  }
});
