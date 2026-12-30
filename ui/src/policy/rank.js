import {candidates,features} from '../../../training/arena/choices.mjs';
import {encodeAction} from '../../../training/sim/engine.mjs';
import {legalDiscardTiles} from '../game/decision/rules.js';
import {isReplacementTurn} from '../game/win-context.js';
import {SEATS} from '../seats.js';
import {actorLogits} from './actor.js';

// Manual entry permits skipping an opponent's draw before a discard.
function drawCount(state,id){
  let draws=0,ready=state.dealerSeat===id;
  for(const event of state.events){
    if(event.player!==id) continue;
    if(event.type==='draw'){draws++;ready=true;}
    if(event.type==='pung') ready=true;
    if(event.type==='discard'){
      if(!ready) draws++;
      ready=false;
    }
  }
  return draws;
}

// Reconstruct the training feature interface from one observer's public view.
// Never read opponent hands, unresolved choices, or any wall tiles.
export function policyView(state,actions){
  const own=state.players.self;
  const players=SEATS.map(id=>{
    const p=state.players[id];
    return {
      missing:p.missing, won:p.won, melds:p.melds, draws:drawCount(state,id),
      win:p.win && {selfDraw:p.win.type==='selfDraw',tile:p.win.tile},
      // Win badges reference an existing discard or a self-drawn tile.
      discards:p.discards.filter(d=>d.kind!=='win'&&
        !(d.kind==='kongOffer'&&d.physicalId===state.pendingKong?.physicalId))
    };
  });
  players[0].hand=own.hand;
  players[0].passed=Object.fromEntries((own.passedWins??[]).map(tile=>[tile,true]));
  // TableGame allows a human to keep the missing suit. The trained policy
  // saw forced missing-suit discards, so retain that mask for its own choices.
  const allowed=new Set(legalDiscardTiles(own.hand,own.missing));
  const legal=actions.filter(a=>a.type!=='discard'||allowed.has(a.tile));
  const response=state.discardResponse;
  return {
    players, actor:0, dealer:SEATS.indexOf(state.dealerSeat),
    wall:{length:state.wallRemaining}, active:()=>players.filter(p=>!p.won),
    phase:response?'response':'turn', drawn:state.drawnTile, afterPung:own.pendingDiscard,
    replacement:isReplacementTurn(state,'self'),
    pending:response && {tile:response.tile,rob:response.robKong},
    legalActions:()=>legal
  };
}

export function rankPolicy(state,actions){
  if(actions.length<2) return actions;
  const game=policyView(state,actions);
  const options=candidates(game);
  const logits=options.length===1 ? [0] : actorLogits(features(game,options));
  const moves=new Map(actions.map(a=>[encodeAction(a),a]));
  // Preserve all other legal actions for manual selection below scored ones.
  const ranked=options.map(({action},i)=>({move:moves.get(action),score:logits[i]}))
    .sort((a,b)=>b.score-a.score).map(item=>item.move);
  return [...ranked,...actions.filter(a=>!ranked.includes(a))];
}
