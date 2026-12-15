import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {fixture,inspectV1} from './v1.mjs';

// This deliberately covers both sides of the limits. The mix is not a traffic model.
const sizes = Array.from({length:1000},(_,i)=>183+(i*7919)%8300);
const inputs = sizes.map(n=>fixture(n).toString('base64'));
function run() {
  return inputs.map(s=>inspectV1(s));
}
const reference=run();
const runsMs=[];
for(let i=0;i<7;i++){
  const start=performance.now();
  const actual=run();
  runsMs.push(Number((performance.now()-start).toFixed(3)));
  assert.deepEqual(actual,reference);
}
const totals={current:0,proposed:0,aboveBoth:0,base64FalseRejections:0,proposedBase64FalseRejections:0};
for (const [i,r] of reference.entries()) {
  assert.equal(r.bytes,sizes[i]);
  assert.equal(inputs[i].length,4*Math.ceil(sizes[i]/3));
  assert.equal(r.current.fitsSize,sizes[i]<=4096);
  assert.equal(r.proposedSIMD0742.fitsSize,sizes[i]<=8192);
  if(r.current.fitsSize) totals.current++;
  if(r.proposedSIMD0742.fitsSize) totals.proposed++;
  else totals.aboveBoth++;
  if(r.current.fitsSize && inputs[i].length>4096) totals.base64FalseRejections++;
  if(r.proposedSIMD0742.fitsSize && inputs[i].length>8192) totals.proposedBase64FalseRejections++;
}
assert.deepEqual(totals,{current:470,proposed:964,aboveBoth:36,base64FalseRejections:123,proposedBase64FalseRejections:246});
console.log(JSON.stringify({
  synthetic:true, node:process.version, count:reference.length, totals,
  corpusSHA256:createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),
  runsMs,medianMs:[...runsMs].sort((a,b)=>a-b)[3]
},null,2));
