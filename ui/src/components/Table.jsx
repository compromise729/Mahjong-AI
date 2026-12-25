import { memo } from 'react';
import { Tile } from './Tile.jsx';
import { concealedCount, isInitialDealerTurn, PLAYER_NAMES, SUIT_NAMES, EVENT_NAMES, tileName } from '../game/state.js';
import './Table.css';

function Badge({id,player,onSelect,selected,disabled=false}) {
  return <button type="button" disabled={disabled||player.won} className={`seat-badge ${selected?'seat-selected':''} ${player.won?'seat-won':''}`} onClick={()=>onSelect(id)} aria-label={`选择${PLAYER_NAMES[id]}`}>
    <span className="seat-name">{PLAYER_NAMES[id]}</span>
    <span className={`missing-badge ${player.missing??''}`}>定缺：{SUIT_NAMES[player.missing]??'未定'}</span>
    {id!=='self'&&<span className="hand-count">暗手{concealedCount(player)}张</span>}
    {player.won&&<span className="win-badge">{player.win.heavenly?'天胡':'已胡'} · 第{player.win.order}位</span>}
  </button>;
}

const meldSize=meld=>meld.type==='pung'?3:4;

// Reserve room for every physical tile, including the fourth tile of a kong.
// CSS measures each rail in tile widths, so gaps scale with its contents.
function railSize(player) {
  return {
    '--hand-count':concealedCount(player)+Number(player.won),
    '--meld-count':player.melds.reduce((sum,meld)=>sum+meldSize(meld),0),
    '--groups':player.melds.length,
  };
}

function Melds({ player }) {
  return <div className="meld-list">{player.melds.map(meld=><div className="meld" key={meld.id} aria-label={`${EVENT_NAMES[meld.type]} ${tileName(meld.tile)}`}>
    <div className="meld-tiles">{Array.from({length:meldSize(meld)},(_,i)=><Tile key={i} tile={meld.tile} flat back={meld.type==='concealedKong' && (i===1 || i===2)} />)}</div>
    <span className="meld-label">{EVENT_NAMES[meld.type]}</span>
  </div>)}</div>;
}

function River({player,id}) {
  const visible=player.discards.filter(item=>!item.winClaimed&&!['win','kongOffer'].includes(item.kind));
  const rows=Math.max(1,Math.ceil(visible.length/6));
  // The row nearest the center covers the outer rows' inward-facing ends.
  // On the left only, the near end of a row has the highest column index.
  const order=i=>id==='left' ? (rows-1-Math.floor(i/6))*6+i%6+1
    : id==='self' ? i+1 : visible.length-i;
  return <div className={`table-river river-${id}`} style={{'--rows':rows}}>
    <div className="river" aria-label={`${PLAYER_NAMES[id]}弃牌区`}>{visible.map((item,i)=>
      <Tile key={item.id} tile={item.tile} flat stackOrder={order(i)}/>
    )}</div>
  </div>;
}

function WinningTile({id,player}){
  return <div className={id==='self'?'drawn-tile winning-hand-tile':'opponent-draw opponent-win'} aria-label={`${PLAYER_NAMES[id]}胡牌 ${tileName(player.win.tile)}`}>
    <Tile tile={player.win.tile} standing={id==='self'} flat={id!=='self'}/><span className={id==='self'?'drawn-tile-label':'opponent-draw-label'}>{player.win.heavenly?'天胡':'胡牌'}</span>
  </div>;
}

// Selecting a tile only changes the foreground hand.
const TableSurface=memo(function TableSurface({state,activePlayer}) {
  return (
    <div className="table-perspective"><div className="table-surface">
    <div className="table-center" aria-label="牌桌状态">
      <span className="table-center-kicker">血战到底</span>
      <strong>{state.finished?'结束':state.wallRemaining??'—'}</strong>
      <span>{state.finished?'三家已胡':'剩余牌墙'}</span>
      <div className="table-center-seats">{['top','left','right','self'].map(id=><span key={id} className={`center-seat center-${id} ${id===activePlayer&&!state.finished?'active':''}`}>{PLAYER_NAMES[id]}</span>)}</div>
    </div>
    {['top','left','right'].map(id=>{
      const player=state.players[id];
      const separatedDraw=player.hasDrawn&&!player.won;
      const count=concealedCount(player);
      return <div key={id} className={`opponent player-${id} ${player.won?'player-won':''}`} data-player={id} style={railSize(player)}>
        <div className="concealed-tiles" aria-label={`${PLAYER_NAMES[id]}暗手${count}张`}>
          {Array.from({length:count-Number(separatedDraw)},(_,i)=>
            <Tile back standing={!player.won} flat={player.won} stackOrder={id==='right'?count-i:i+1} key={i}/>
          )}
          {separatedDraw&&<div className="opponent-draw" aria-label={`${PLAYER_NAMES[id]}新摸牌`}>
            <Tile back standing/><span className="opponent-draw-label">{isInitialDealerTurn(state,id)?'庄家首打':'新摸牌'}</span>
          </div>}
          {player.won&&<WinningTile id={id} player={player}/>}
        </div>
        <div className="public-tiles"><Melds player={player}/></div>
      </div>;
    })}
    <div className="discard-area">{['top','left','right','self'].map(id=><River key={id} id={id} player={state.players[id]}/>)}</div>
    </div></div>
  );
});

export function Table({state,selectedPlayer,onSelectPlayer,selectedTile,selectedSlot,onSelectOwnTile}) {
  const own=state.players.self;
  const hand=[...own.hand];
  let drawn=null;
  if (state.drawnTile&&!own.won) { const index=hand.lastIndexOf(state.drawnTile); if (index>=0) drawn=hand.splice(index,1)[0]; }
  const activeSlot=selectedPlayer==='self'&&!own.won&&selectedTile
    ? selectedSlot!=null && hand[selectedSlot]===selectedTile ? selectedSlot
      : selectedTile===drawn ? hand.length : hand.lastIndexOf(selectedTile)
    : -1;
  const activePlayer=state.pendingPlayer??selectedPlayer;
  return <section className="mahjong-table immersive-table" aria-label="四川麻将牌桌">
    <div className="table-caption"><span>{state.finished?'本局结束':'四川血战'}</span><span>{state.finished?'三家已胡':state.isDemo?'演示牌局 · 可直接编辑':'手动记录牌局'}</span></div>
    {['top','left','right'].map(id=><div key={id} className={`table-seat-label label-${id}`}><Badge id={id} player={state.players[id]} onSelect={onSelectPlayer} selected={selectedPlayer===id} disabled={state.finished||Boolean(state.pendingPlayer&&state.pendingPlayer!==id&&!state.pendingKong)}/></div>)}
    <TableSurface state={state} activePlayer={activePlayer}/>
    <div className="own-player" style={railSize(own)}>
      <Badge id="self" player={own} onSelect={onSelectPlayer} selected={selectedPlayer==='self'} disabled={state.finished||Boolean(state.pendingPlayer&&state.pendingPlayer!=='self'&&!state.pendingKong)}/>
      <div className="own-hand" aria-label={`我的手牌${own.hand.length+Number(own.won)}张`}>
        <div className="hand-tiles">{hand.map((tile,i)=><Tile key={`${tile}-${i}`} tile={tile} standing disabled={Boolean(state.pendingPlayer&&state.pendingPlayer!=='self')} selected={activeSlot===i} onClick={own.won||state.finished?undefined:()=>onSelectOwnTile(tile,i)}/>)}
        {drawn && <div className="drawn-tile"><Tile tile={drawn} standing selected={activeSlot===hand.length} onClick={()=>onSelectOwnTile(drawn,hand.length)} /><span className="drawn-tile-label">{isInitialDealerTurn(state,'self')?'庄家第14张':'新摸牌'}</span></div>}
        {own.won&&<WinningTile id="self" player={own}/>}
          {own.melds.length>0&&<div className="own-public"><Melds player={own}/></div>}
        </div>
        {!own.hand.length && <p className="empty-hand">点击“手牌设置”，录入你的起始牌</p>}
      </div>
    </div>
  </section>;
}
