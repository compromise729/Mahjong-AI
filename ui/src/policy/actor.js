import encoded from './weights.js';
import {FEATURES, WIDTH} from '../../../training/arena/choices.mjs';

// The training policy pools only legal rows. No padding or value head is needed
// for a single decision. Keep the FP32 parameters inside the static bundle.
function loadActor(){
  const bytes=Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
  const view=new DataView(bytes.buffer);
  let offset=0;
  function take(n){
    return Float32Array.from({length:n},()=>{
      const x=view.getFloat32(offset,true);
      offset+=4;
      return x;
    });
  }
  function linear(inputs,outputs,activate=true){
    const weights=take(inputs*outputs), bias=take(outputs);
    return x=>{
      const y=new Float32Array(outputs);
      for(let j=0;j<outputs;j++){
        let sum=bias[j];
        for(let i=0;i<inputs;i++) sum+=weights[j*inputs+i]*x[i];
        y[j]=activate ? sum/(1+Math.exp(-sum)) : sum;
      }
      return y;
    };
  }
  const first=linear(FEATURES,96), second=linear(96,96);
  const hidden=linear(192,64), output=linear(64,1,false);
  if(offset!==bytes.length) throw Error('策略网络参数长度不匹配');
  return {encode:x=>second(first(x)), score:x=>output(hidden(x))[0]};
}

const actor=loadActor();
export function actorLogits(rows){
  if(!rows.length||rows.length>WIDTH||rows.some(row=>row.length!==FEATURES))
    throw Error('策略输入不匹配');
  const inputs=rows.map(row=>Float32Array.from(row));
  const vectors=inputs.map(actor.encode);
  const pair=new Float32Array(192);
  for(let j=0;j<96;j++){
    let total=0;
    for(const vector of vectors) total+=vector[j];
    pair[96+j]=total/vectors.length;
  }
  return vectors.map((vector,i)=>{
    pair.set(vector);
    const score=Math.fround(inputs[i][0]+actor.score(pair));
    if(!Number.isFinite(score)) throw Error('策略得分无效');
    return score;
  });
}
