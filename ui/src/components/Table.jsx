import { memo, useSyncExternalStore } from 'react';
import { RobotIcon } from '@phosphor-icons/react/Robot';
import { Tile } from './Tile.jsx';
import { concealedCount, isInitialDealerTurn, PLAYER_NAMES, SUIT_NAMES, EVENT_NAMES, tileName } from '../game/state.js';
import { windAt } from '../seats.js';
import './Table.css';

function Badge({id,player,onSelect,selected,disabled=false,dealer}) {
  const Tag=onSelect?'button':'div';
  const controls=onSelect?{type:'button',disabled:disabled||player.won,onClick:()=>onSelect(id),'aria-label':`选择${PLAYER_NAMES[id]}`}:{};
  return <Tag {...controls} className={`seat-badge ${selected?'seat-selected':''} ${player.won?'seat-won':''}`}>
    <span className="seat-name">
      {dealer&&<span className="dealer-mark" aria-label="庄家">庄</span>}
      {!onSelect&&id!=='self'&&<RobotIcon size={17} aria-label="机器人"/>}
      {PLAYER_NAMES[id]}
    </span>
    {(onSelect||player.missing)&&<span className={`missing-badge ${player.missing??''}`}>{onSelect?'定缺：':'缺'}{SUIT_NAMES[player.missing]??'未定'}</span>}
    {id!=='self'&&<span className="hand-count">{player.hand?'手牌':'暗手'}{concealedCount(player)}张</span>}
    {player.won&&<span className="win-badge">{player.win.heavenly?'天胡':'已胡'} · 第{player.win.order}位</span>}
  </Tag>;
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

function Melds({ player, reveal=false }) {
  return <div className="meld-list">{player.melds.map(meld=><div className="meld" key={meld.id} aria-label={`${EVENT_NAMES[meld.type]} ${tileName(meld.tile)}`}>
    <div className="meld-tiles">{Array.from({length:meldSize(meld)},(_,i)=><Tile key={i} tile={meld.tile} flat back={!reveal && meld.type==='concealedKong' && (i===1 || i===2)} />)}</div>
    <span className="meld-label">{EVENT_NAMES[meld.type]}</span>
  </div>)}</div>;
}

// Column breaks and the overlap order of the left-hand tiles must stay in sync
// when a phone rotates. A wide table has room for extra rows on each side.
const wideTable=globalThis.matchMedia?.('(min-width: 651px), (orientation: landscape)');
function watchTableWidth(refresh) {
  wideTable?.addEventListener('change',refresh);
  return ()=>wideTable?.removeEventListener('change',refresh);
}
const sideRows=()=>wideTable?.matches===false ? 3 : 5;

function River({player,id,lastDiscardId,rowLimit}) {
  const visible=player.discards.filter(item=>!item.winClaimed&&!['win','kongOffer'].includes(item.kind));
  const columns=Math.max(6,Math.ceil(visible.length/rowLimit));
  const rows=Math.max(1,Math.ceil(visible.length/columns));
  // The row nearest the center covers the outer rows' inward-facing ends.
  // On the left only, the near end of a row has the highest column index.
  const order=i=>id==='left' ? (rows-1-Math.floor(i/columns))*columns+i%columns+1
    : id==='self' ? i+1 : visible.length-i;
  return <div className={`table-river river-${id}`} style={{'--columns':columns,'--rows':rows}}>
    <div className="river" aria-label={`${PLAYER_NAMES[id]}弃牌区`}>{visible.map((item,i)=>
      <Tile key={item.id} tile={item.tile} flat stackOrder={order(i)} className={item.id===lastDiscardId?'last-discard':''}/>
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
  const sideLimit=useSyncExternalStore(watchTableWidth,sideRows,()=>5);
  return (
    <div className="table-perspective"><div className="table-surface">
    <div className="table-center" aria-label="牌桌状态">
      <span className="table-center-kicker">血战到底</span>
      <strong>{state.finished?'结束':state.wallRemaining??'—'}</strong>
      <span>{state.finished?(Object.values(state.players).filter(p=>p.won).length===3?'三家已胡':'牌墙摸完'):'剩余牌墙'}</span>
      <div className="table-center-seats">{['top','left','right','self'].map(id=><span key={id} className={`center-seat center-${id} ${id===state.dealerSeat?'dealer':''} ${id===activePlayer&&!state.finished?'on-turn':''}`}><b>{windAt(id,state.dealerSeat)}</b></span>)}</div>
    </div>
    {['top','left','right'].map(id=>{
      const player=state.players[id];
      const reveal=state.handsRevealed;
      const laid=player.won || reveal;
      const separatedDraw=player.hasDrawn&&!laid;
      const count=concealedCount(player);
      const tiles=Array.from({length:count-Number(separatedDraw)},(_,i)=>
        <Tile tile={reveal?player.hand[i]:undefined} back={!reveal} standing={!laid} flat={laid} stackOrder={id==='right'?count-i:i+1} key={i}/>
      );
      return <div key={id} className={`opponent player-${id} ${laid?'player-laid':''}`} data-player={id} style={railSize(player)}>
        <div className="concealed-tiles" aria-label={`${PLAYER_NAMES[id]}${reveal?'手牌':'暗手'}${count}张`}>
          {laid?<div className="laid-tiles">{tiles}</div>:tiles}
          {separatedDraw&&<div className="opponent-draw" aria-label={`${PLAYER_NAMES[id]}新摸牌`}>
            <Tile back standing/><span className="opponent-draw-label">{isInitialDealerTurn(state,id)?'庄家首打':'新摸牌'}</span>
          </div>}
          {player.won&&<WinningTile id={id} player={player}/>}
        </div>
        <div className="public-tiles"><Melds player={player} reveal={reveal}/></div>
      </div>;
    })}
    <div className="discard-area">{['top','left','right','self'].map(id=>
      <River key={id} id={id} player={state.players[id]} lastDiscardId={state.lastDiscardId}
        rowLimit={id==='top'||id==='self'?2:sideLimit}/>
    )}</div>
    </div></div>
  );
});

export function Table({state,selectedPlayer,onSelectPlayer,selectedTile,selectedSlot,onSelectOwnTile,handError,selectedSlots,canPick,children}) {
  const own=state.players.self;
  const hand=[...own.hand];
  let drawn=null;
  if (state.drawnTile&&!own.won) { const index=hand.lastIndexOf(state.drawnTile); if (index>=0) drawn=hand.splice(index,1)[0]; }
  const isMissing=tile=>own.missing && tile.startsWith(own.missing+'-');
  // Group only the displayed rack. Keep the new draw separate and the deal intact.
  if (own.missing) hand.sort((a,b)=>Number(isMissing(a))-Number(isMissing(b)));
  const activeSlot=selectedPlayer==='self'&&!own.won&&selectedTile
    ? selectedSlot!=null && hand[selectedSlot]===selectedTile ? selectedSlot
      : selectedTile===drawn ? hand.length : hand.lastIndexOf(selectedTile)
    : -1;
  const activePlayer=onSelectPlayer?state.pendingPlayer??selectedPlayer:selectedPlayer;
  const ownTile=(tile,slot)=><Tile key={slot} tile={tile} standing
    className={isMissing(tile)?'is-missing':''}
    disabled={canPick?!canPick(tile,slot):Boolean(state.pendingPlayer&&state.pendingPlayer!=='self')}
    selected={selectedSlots?selectedSlots.includes(slot):activeSlot===slot}
    onClick={own.won||state.finished?undefined:event=>onSelectOwnTile(tile,slot,event)}
  />;
  return <section className="mahjong-table immersive-table" aria-label="四川麻将牌桌">
    {['top','left','right'].map(id=><div key={id} className={`table-seat-label label-${id}`}><Badge id={id} dealer={id===state.dealerSeat} player={state.players[id]} onSelect={onSelectPlayer} selected={selectedPlayer===id} disabled={state.finished||Boolean(state.pendingPlayer&&state.pendingPlayer!==id&&!state.pendingKong)}/></div>)}
    <TableSurface state={state} activePlayer={activePlayer}/>
    <div className="own-player" style={railSize(own)}>
      <Badge id="self" dealer={state.dealerSeat==='self'} player={own} onSelect={onSelectPlayer} selected={selectedPlayer==='self'} disabled={state.finished||Boolean(state.pendingPlayer&&state.pendingPlayer!=='self'&&!state.pendingKong)}/>
      {children}
      <div className="own-hand" aria-label={`我的手牌${own.hand.length+Number(own.won)}张`}>
        <div className="hand-tiles">
          {hand.map(ownTile)}
          {drawn && <div className="drawn-tile">{ownTile(drawn,hand.length)}<span className="drawn-tile-label">{isInitialDealerTurn(state,'self')?'庄家第14张':'新摸牌'}</span></div>}
          {own.won&&<WinningTile id="self" player={own}/>}
          {own.melds.length>0&&<div className="own-public"><Melds player={own} reveal={state.handsRevealed}/></div>}
        </div>
        {!own.hand.length && <p className="empty-hand">点击“手牌设置”，录入你的起始牌</p>}
      </div>
      {handError&&<span className="hand-error" role="status">{handError}</span>}
    </div>
  </section>;
}
