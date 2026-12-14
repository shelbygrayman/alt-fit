import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {generateKeyPairSync, sign} from 'node:crypto';
import {unpack} from './replay.mjs';
import {example} from './alt-fit.mjs';

test('authenticate a v0 packet and reject signature or length changes',()=>{
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  const message = Buffer.concat([
    Buffer.from([128,1,0,1,2]), publicKey.export({format:'der',type:'spki'}).subarray(-32),
    Buffer.alloc(64), Buffer.from([1,1,1,0,0,0])
  ]);
  const wire = Buffer.concat([Buffer.from([1]),sign(null,message,privateKey),message]);
  const decode = b => unpack({transaction:[b.toString('base64'),'base64'],meta:{err:null},version:0});
  assert.equal(decode(wire).result.supplied.bytes,wire.length);
  assert.throws(()=>decode(wire.subarray(0,20)), /truncated/);
  wire[10] ^= 32;
  assert.throws(()=>decode(wire), /signature mismatch/);
});

test('offline explorer renders all saved records, slider boundaries and local JSON input',async()=>{
  const html = execFileSync(process.execPath,['visualise.mjs'],{encoding:'utf8'});
  const nodes = new Map();
  function getElementById(id){
    assert.ok(html.includes('id="'+id+'"'));
    if(!nodes.has(id)) nodes.set(id,{value:'0',style:{setProperty(){}},add(){},classList:{toggle(){}}});
    return nodes.get(id);
  }
  const document = {getElementById};
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{document,atob,btoa,Option:class{}});
  const ui = Object.fromEntries(nodes);
  assert.equal(ui.room.textContent,'4 B free');
  for(const [n,msg] of [[4,'0 B free'],[5,'1 B over']]){
    ui.extra.value=n;
    ui.extra.oninput();
    assert.equal(ui.room.textContent,msg);
  }
  const routes = JSON.parse(readFileSync('routes.json')).records;
  for(const [i,row] of routes.entries()){
    ui.route.value=String(i+1);
    ui.route.onchange();
    assert.equal(ui.room.textContent,(1232-row.optimal)+' B free');
    assert.ok(ui.scan.href.endsWith(row.signature));
  }
  const upload = text=>ui.file.onchange({target:{files:[{size:text.length,text:async()=>text}]}});
  await upload(JSON.stringify(example()));
  assert.equal(ui.source.textContent,'Your local transaction');
  await upload('{}');
  assert.match(ui.error.textContent,/Could not open/);
  ui.reset.onclick();
  assert.equal(ui.source.textContent,'Synthetic demo');
});
