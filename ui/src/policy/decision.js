import {applyEvent,tileName} from '../game/state.js';
import {analyzeDecision} from '../game/decision/agent.js';
import {rankPolicy} from './rank.js';

// The original analyst previews a pung using its own preferred discard.
// Re-evaluate that preview so the next turn and its explanation agree.
function previewPung(state,action,result){
  const after=applyEvent(state,action.event);
  const analysis=analyzeDecision(after,{
    samples:result.budgetUsed.samples,seed:result.seed,searchDepth:0
  });
  const [next]=rankPolicy(after,analysis.candidates);
  if(next?.type!=='discard') throw Error('碰牌后没有合法弃牌');
  return {...action,followUp:{type:'discard',tile:next.tile},search:null,
    efficiency:next.efficiency,handValues:next.handValues,riskEvidence:next.riskEvidence,
    reasons:[`碰后建议打出${tileName(next.tile)}。`,...next.reasons]};
}

// Both the initial and refined worker responses supply legal moves and
// public evidence. Only the deployed policy chooses the recommendation.
export function rerankDecision(state,result){
  if(result.status!=='ready') return result;
  const candidates=rankPolicy(state,result.candidates).map(action=>
    action.type==='pung'?previewPung(state,action,result):action);
  return {...result,agentVersion:'PPO-03 · lane-0',method:'PPO-03',
    candidates,recommendedAction:candidates[0],closeAlternatives:false,
    message:'按当前可见牌局给出建议。',
    limitations:[
      '合法胡牌优先。策略在最多 8 个候选中选择，其余合法动作可手动选择。',
      '向听、进张和风险由规则与采样计算，供核对牌局使用。',
      ...result.limitations.slice(1)
    ]};
}
