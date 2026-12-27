import {useEffect, useRef, useState} from 'react';
import {ArrowLeftIcon, ArrowsClockwiseIcon, ArrowClockwiseIcon, ArrowCounterClockwiseIcon, ArrowsDownUpIcon, XIcon} from '@phosphor-icons/react';
import {Table} from '../components/Table.jsx';
import {Tile} from '../components/Tile.jsx';
import {PLAYER_NAMES, EVENT_NAMES, SUIT_NAMES, tileName} from '../game/state.js';
import {SEATS, windAt} from '../seats.js';
import {createMatch, exchangeThree, chooseMissing, tableView, botTurn, playAction} from './match.js';
import {requestBotMove} from './bot.js';
import {settlementPattern} from './settlement.js';
import './PlayRoom.css';

const paymentTypes = {
  ...EVENT_NAMES, selfDraw:'自摸', discardWin:'点炮', robKong:'抢杠胡', flowerPig:'花猪',
  notReady:'查大叫', refund:'退税', callTransfer:'呼叫转移',
};
const winName = win => win.heavenly ? '天胡' : win.robKong ? '抢杠胡' : win.type==='selfDraw' ? '自摸' : '胡牌';

function LastMove({view}) {
  const {state, last} = view;
  if (!last) return <span>{PLAYER_NAMES[state.dealerSeat]}坐庄</span>;
  const verbs = {discard:'打出', pung:'碰', kongOffer:'补杠'};
  const verb = last.type==='win' ? winName(state.players[last.player].win) : verbs[last.type] ?? EVENT_NAMES[last.type];
  return <span className="play-last">
    {PLAYER_NAMES[last.player]}{verb}
    <Tile tile={last.tile}/><span>{tileName(last.tile)}</span>
  </span>;
}

function Controls({view, selection, onExchange, onMissing, onPlay, onScores, onRestart}) {
  const {phase, state, actions} = view;
  const own = state.players.self;
  const Direction = {逆时针:ArrowCounterClockwiseIcon, 顺时针:ArrowClockwiseIcon, 对家:ArrowsDownUpIcon}[view.exchangeDirection];
  if (phase === 'exchange') return <>
    <div className="play-hint">
      <strong>换三张 <span aria-live="polite">{selection.length} / 3</span></strong>
      <span>选出三张同花色的牌</span>
    </div>
    <div className="play-actions">
      <button className="play-primary" aria-label="确认换牌" disabled={selection.length !== 3} onClick={onExchange}>换牌</button>
    </div>
  </>;
  if (phase === 'missing') return <>
    <div className="play-hint" role="status">
      <strong><Direction size={16}/>{view.exchangeDirection}换牌</strong>
      <span className="exchange-from" aria-label={`从${PLAYER_NAMES[view.exchangedFrom]}换入`}>{view.received.map((tile,i)=><Tile key={i} tile={tile}/>)}</span>
    </div>
    <div className="play-actions" role="group" aria-label="选择定缺">{Object.entries(SUIT_NAMES).map(([suit,name])=>
      <button className={`suit-choice ${suit}`} key={suit} onClick={()=>onMissing(suit)}>缺{name}</button>
    )}</div>
  </>;
  if (state.finished) return <div className="play-actions">
    <button onClick={onScores} aria-label="查看结算">结算</button>
    <button className="play-primary" onClick={onRestart} aria-label="再来一局">再来</button>
  </div>;
  if (!actions.length) return <div className="play-hint" role="status">
    <LastMove view={view}/>
    <strong>{own.won?'已胡牌 · 观战中':phase==='response'?'等待响应':`${PLAYER_NAMES[view.activeSeat]}出牌中`}</strong>
  </div>;

  const discard = actions.find(a => a.type==='discard' && a.tile===selection[0]?.tile);
  const canDiscard = actions.some(a=>a.type==='discard');
  const prompt = phase==='response' ? '请响应' : !canDiscard ? '末四张必胡' :
    discard ? `已选${tileName(discard.tile)}` : '请出牌';
  const alternatives = actions.filter(a=>a.type!=='discard');
  return <>
    <div className="play-hint" role="status">
      <LastMove view={view}/><strong>{prompt}</strong>
    </div>
    <div className="play-actions">
      {alternatives.map(action=>{
        const {type, tile}=action;
        const winLabel = state.pendingKong ? '抢杠胡' : phase==='response' ? '胡' : view.turn===0 ? '天胡' : '自摸';
        const label = type==='win' ? winLabel : type==='pung' ? '碰' : EVENT_NAMES[type];
        return <button key={type+tile} data-action={type} data-length={label.length} onClick={()=>onPlay(action)}>
          {label}
          {phase==='turn'&&tile&&<small>{tileName(tile)}</small>}
        </button>;
      })}
      {canDiscard&&<button className="play-primary" disabled={!discard} onClick={()=>onPlay(discard)}
        aria-label={discard?`打出${tileName(discard.tile)}`:'出牌'}>出牌</button>}
    </div>
  </>;
}

function WinSummary({win}) {
  if (!win) return <span>未胡</span>;
  const {name, details} = settlementPattern(win.value);
  const method = winName(win);
  return <span className="win-summary">
    <strong>{method!==name && `${method} · `}{name} {win.value.multiplier}倍</strong>
    <small>（{details}）</small>
    {win.value.appliedRoots>0 && <small>根牌　{win.value.rootTiles.map(tileName).join('、')}</small>}
  </span>;
}

function RoundDialog({view, scores, onClose, onRestart}) {
  const dialog = useRef(null);
  useEffect(()=>{
    const node = dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  const {state} = view;
  const endedByWins = Object.values(state.players).filter(p=>p.won).length === 3;
  return <dialog ref={dialog} className="play-dialog" aria-labelledby="play-title" onCancel={onClose}>
    <button className="play-close" aria-label="关闭" onClick={onClose}><XIcon size={20}/></button>
    <h2 id="play-title">{scores?'本局结算':'重新开局？'}</h2>
    {scores ? <>
      <p>{endedByWins?'三家已胡':'牌墙摸完，流局结算'} · 底分 1 分</p>
      <div className="play-scores">{SEATS.map((id,i)=>{
        const win = state.players[id].win, score = view.scores[i];
        return <div className={`score-line score-${id}`} key={id}>
          <span className="score-wind">{windAt(id,state.dealerSeat)}</span>
          <strong>{PLAYER_NAMES[id]}</strong>
          <WinSummary win={win}/>
          <b className={score>0?'score-plus':''}>{score>0?'+':''}{score}</b>
        </div>;
      })}</div>
      {view.payments.length>0&&<details className="score-details">
        <summary>收支明细</summary>
        {view.payments.map(({from,to,reason,amount},i)=>
          <div key={i}>
            <span>{paymentTypes[reason]}</span>
            <span>{PLAYER_NAMES[from]} → {PLAYER_NAMES[to]}</span>
            <strong>{amount} 分</strong>
          </div>
        )}
      </details>}
    </> : <p>当前牌局将结束，重新洗牌并随机选庄。</p>}
    <div className="play-actions">
      <button onClick={onClose}>{scores?'查看牌桌':'继续本局'}</button>
      <button className="play-primary" onClick={onRestart}>{scores?'再来一局':'重新发牌'}</button>
    </div>
  </dialog>;
}

export function PlayRoom({game, onRestart}) {
  const [view, setView] = useState(()=>tableView(game));
  const [selection, setSelection] = useState([]);
  const [overlay, setOverlay] = useState(game.done ? 'scores' : null);
  const [error, setError] = useState('');
  const {phase, actions, state} = view;
  const exchanging = phase === 'exchange';

  function update(move) {
    try {
      move();
      setView(tableView(game));
      setSelection([]);
      if (game.done) setOverlay('scores');
    } catch (e) {
      setError(e.message);
    }
  }
  function play(action) {
    update(()=>playAction(game, view, action));
  }

  useEffect(()=>{
    if (overlay || error) return;
    const request = botTurn(game);
    if (!request) return;
    const start = performance.now();
    const delay = state.players.self.won ? 350 : phase==='response' ? 480 : 900;
    let timer;
    const cancel = requestBotMove(request, action=>{
      timer = setTimeout(()=>play(action), Math.max(0, delay - (performance.now()-start)));
    }, e=>setError(e.message));
    return ()=>{cancel?.(); clearTimeout(timer);};
  },[game, view, overlay, error]);

  function canPick(tile, slot) {
    if (error) return false;
    if (!exchanging) return actions.some(a => a.type==='discard' && a.tile===tile);
    if (selection.some(s=>s.slot===slot)) return true;
    const suit = tile.split('-')[0];
    return selection.length<3 && (!selection.length || selection[0].tile.startsWith(suit)) &&
      state.players.self.hand.filter(t=>t.startsWith(suit)).length>=3;
  }
  function select(tile,slot,event) {
    if (!canPick(tile,slot)) return;
    const selected = selection.some(s=>s.slot===slot);
    if (exchanging) {
      setSelection(selected ? selection.filter(s=>s.slot!==slot) : [...selection,{tile,slot}]);
    } else if (selected && (event.detail===2 || event.nativeEvent.pointerType==='touch' ||
      event.nativeEvent.sourceCapabilities?.firesTouchEvents || window.matchMedia('(pointer:coarse)').matches)) {
      play({type:'discard',tile});
    } else {
      setSelection([{tile,slot}]);
    }
  }

  return <main className={`play-room phase-${phase} ${actions.length?'my-action':''}`}>
    <header className="play-header">
      <a href="#" className="play-back"><ArrowLeftIcon size={19}/>决策助手</a>
      <h1>{state.finished?'对局结束':'四川血战'}</h1>
      <button onClick={()=>state.finished?onRestart():setOverlay('restart')}>
        <ArrowsClockwiseIcon size={19}/>{state.finished?'再来一局':'重新开局'}
      </button>
    </header>
    <Table state={state} selectedPlayer={view.activeSeat} selectedSlots={selection.map(s=>s.slot)}
      canPick={canPick} onSelectOwnTile={select}>
      <div className="play-dock">
        {error?<><p role="alert">{error}</p><button onClick={()=>setError('')}>重试</button></> :
          <Controls view={view} selection={selection} onExchange={()=>update(()=>exchangeThree(game, selection.map(s=>s.slot)))}
            onMissing={suit=>update(()=>chooseMissing(game,suit))} onPlay={play}
            onScores={()=>setOverlay('scores')} onRestart={onRestart}/>}
      </div>
    </Table>
    {overlay&&<RoundDialog view={view} scores={overlay==='scores'} onClose={()=>setOverlay(null)} onRestart={onRestart}/>}
  </main>;
}

export default function GamePage() {
  const [round, setRound] = useState(()=>({id:1, game:createMatch()}));
  useEffect(()=>{
    const previous = document.title;
    document.title = '川麻 · 四川血战';
    return ()=>{document.title = previous;};
  },[]);
  return <PlayRoom key={round.id} game={round.game} onRestart={()=>setRound({id:round.id+1,game:createMatch()})}/>;
}
