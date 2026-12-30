import {rankPolicy} from '../policy/rank.js';

export function rankedMove(actions, result) {
  for (const candidate of result.candidates) {
    const move = actions.find(a => a.type === candidate.type && (!a.tile || a.tile === candidate.tile));
    if (move) return move;
  }
  throw new Error('机器人未能完成出牌');
}

// The game owns the delay between moves and cancels it on a new deal.
export function requestBotMove({state, actions}, onMove, onError) {
  try {
    const [move]=rankPolicy(state, actions);
    if(!move) throw Error('没有合法动作');
    onMove(move);
  } catch (error) { onError(error); }
}
