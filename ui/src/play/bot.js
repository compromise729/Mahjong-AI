import {createDecisionClient} from '../game/decision/client.js';

export function rankedMove(actions, result) {
  for (const candidate of result.candidates) {
    const move = actions.find(a => a.type === candidate.type && (!a.tile || a.tile === candidate.tile));
    if (move) return move;
  }
  throw new Error('机器人未能完成出牌');
}

// A replacement policy receives one seat's masked view and legal moves.
// Returning a cancel function keeps late worker replies out of a new deal.
export function requestBotMove({state, actions}, onMove, onError) {
  if (actions.length === 1) {
    onMove(actions[0]);
    return;
  }
  const client = createDecisionClient();
  return client.run(state, ({result, stage}) => {
    if (stage === 'basic') return;
    try { onMove(rankedMove(actions, result)); }
    catch (error) { onError(error); }
  });
}
