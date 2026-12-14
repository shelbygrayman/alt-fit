import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
// Embed the same planner that the CLI runs, excluding the Node I/O wrapper.
const source = read('alt-fit.mjs');
const start = source.indexOf('export const LIMIT');
const end = source.indexOf('function main(');
if (start < 0 || end < start) throw Error('Planner module changed');
const core = source.slice(start, end).replaceAll('export ', '');
const routes = JSON.stringify(JSON.parse(read('routes.json')).records).replaceAll('<','\\u003c');
console.log(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>alt-fit • Solana v0 byte explorer</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#192725;background:#f5f4ee;font:16px/1.5 system-ui,sans-serif}
main{width:min(970px,94%);margin:0 auto;padding:26px 0}header,.line,footer,.split{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
header{border-bottom:1px solid #bac1b8;padding-bottom:17px}b.logo{font-size:25px;letter-spacing:-1.2px}
.logo:before{content:"";display:inline-block;width:25px;height:20px;transform:skew(-20deg);background:repeating-linear-gradient(90deg,#138368 0 5px,transparent 5px 8px);margin-right:8px}
.small,output,.byte,footer{font:12px/1.5 ui-monospace,monospace;letter-spacing:.05em}.small{text-transform:uppercase}
select,button,.file{border:1px solid #acb6ab;background:#fffef9;border-radius:8px;color:#192725;cursor:pointer;font:inherit;padding:9px 12px;font-size:14px;max-width:100%}
button:hover,.file:hover{background:#def6e7}a{color:inherit}#choose{display:flex;gap:10px;flex-wrap:wrap;margin:22px 0 16px}
select{flex:1;min-width:180px}#banner{background:#102e2a;color:#e8f9ef;border-radius:18px;padding:clamp(20px,4vw,38px);position:relative;overflow:hidden}
#banner>*{position:relative}#banner:before{content:"";position:absolute;inset:0;background:repeating-radial-gradient(ellipse at 96% 134%,transparent 0 11px,#89ffd42b 12px 13px,transparent 14px 18px);mask-image:linear-gradient(90deg,transparent 30%,black)}
#total{font-size:clamp(54px,9vw,94px);letter-spacing:-.07em;font-weight:500;line-height:1.25}#measure{font:18px ui-monospace,monospace;color:#b5d0c7;margin-left:16px}
#room{font-size:clamp(19px,4vw,30px);letter-spacing:-.04em;background:#bbf7c9;color:#102e2a;padding:6px 17px;border-radius:9px}
#room.over{background:#ffbea2}h2{font-size:21px;letter-spacing:-.035em;margin:0}p{margin:7px 0 0}
section{margin-top:18px;background:#fffefa;border:1px solid #d8dad1;border-radius:16px;padding:clamp(16px,3vw,28px)}
#rows{margin:32px 0 15px}.row{display:grid;grid-template-columns:128px 1fr 84px;gap:15px;align-items:center;margin:16px 0;font-size:14px}
.bar{background:#e9ebe3;height:17px;position:relative;border-radius:3px}.fill{height:100%;border-radius:3px;background:#829d98}
.row:last-child{font-weight:700}.row:last-child .fill{background:#138368}.bar:after{content:"";position:absolute;left:var(--mark);top:-9px;height:35px;width:1px;background:#d06c42}
.row:first-child .bar:before{content:"1,232";position:absolute;left:var(--mark);top:-27px;transform:translateX(-50%);color:#9f4320;font:12px monospace}
.byte{text-align:right;font-size:14px}.line{margin-top:20px;border-top:1px solid #d8dad1;padding-top:16px}
input[type=range]{accent-color:#138368;flex:1;min-width:100px;cursor:pointer}output{font-size:14px}#detail,#note,footer{color:#53635d;font-size:14px}
footer{padding:20px 0;font-size:12px}#error{color:#a23710}#file{width:1px;height:1px;position:absolute;opacity:0}.file:focus-within{outline:2px solid teal}
@media(max-width:580px){.row{grid-template-columns:84px 1fr 62px;gap:7px;font-size:12px}.byte{font-size:12px;letter-spacing:0}.split{gap:8px}#measure{font-size:14px}#choose select{flex-basis:100%}#room{margin-bottom:8px}.small{font-size:11px}}
</style></head><body><main>
<header><b class="logo">alt-fit</b><span class="small">Solana v0 &nbsp; / &nbsp; Byte explorer</span></header>
<div id="choose"><select id="route" aria-label="Transaction"></select>
<label class="file">Open JSON<input type="file" id="file" accept=".json,application/json"></label>
<button id="reset">Reset</button></div>
<p id="error" role="alert"></p>
<div id="banner"><div class="small" id="caption"></div>
<div class="split" aria-live="polite"><div><span id="total"></span><span id="measure">/ 1,232 B</span></div><span id="room"></span></div>
<p id="story"></p></div>
<section><div class="split"><h2>Where the bytes go</h2><span class="small" id="saved"></span></div>
<div id="rows"></div>
<div class="line"><label for="extra">Extra wire bytes</label><input id="extra" type="range" min="0" max="128" value="0"><output id="amount" for="extra"></output></div>
<p id="detail">Move the slider to test additional space. It adds the same byte count to every strategy.</p>
</section>
<section><div class="split"><h2 id="source"></h2><a id="scan" target="_blank" rel="noopener noreferrer">View on Solscan ↗</a></div><p id="note"></p></section>
<footer><span>Runs locally · No wallet or RPC</span><a href="https://github.com/shelbygrayman/alt-fit" target="_blank" rel="noopener noreferrer">Input format &amp; source ↗</a></footer>
</main>
<script>
'use strict';
// Small adapters for the two Buffer operations used by the planner.
const Buffer = {
  from: s => { const bytes = atob(s); return {length:bytes.length, toString:()=>btoa(bytes)} },
  alloc: n => ({toString:()=>btoa(String.fromCharCode(0).repeat(n))})
};
${core}
const archive = ${routes};
const el = id => document.getElementById(id);
const select = el('route'), extra = el('extra');
function convert(x) {
  const r = plan(x);
  return {inline:r.inline.bytes, original:r.supplied.bytes, greedy:r.greedy.bytes,
    optimal:r.optimal.bytes, tables:r.supplied.lookups.length, selected:r.optimal.lookups.length};
}
const demo = convert(example());
const options = [demo,...archive];
const fmt = n => n.toLocaleString('en-US');
let current = demo;
const add = (label,i) => select.add(new Option(label,String(i)));
add('Demo  /  Overlapping tables',0);
archive.forEach((r,i)=> add('Jupiter  /  '+r.id.replaceAll('_',' ')+'  ·  '+fmt(r.original)+' B',i+1));
function update() {
  const r = current, pad = Number(extra.value), available = LIMIT - r.optimal - pad;
  const sizes = [r.inline,r.original,r.greedy,r.optimal].map(n=>n+pad);
  el('total').textContent = fmt(sizes[3]);
  el('room').textContent = fmt(Math.abs(available))+' B '+(available>=0?'free':'over');
  el('room').classList.toggle('over',available<0);
  el('amount').textContent = '+'+fmt(pad)+' B';
  el('caption').textContent = (pad?'What if  /  ':'')+'Smallest size with available tables';
  const diff = r.greedy-r.optimal, saved = r.original-r.optimal;
  el('story').textContent = diff ? 'Exact search saves '+diff+' bytes over greedy.' :
    'Greedy and exact search tie on this input.';
  el('saved').textContent = r.tables+' tables used → '+r.selected+' selected';
  const max = Math.max(LIMIT,...sizes)*1.09;
  el('rows').style.setProperty('--mark',100*LIMIT/max+'%');
  el('rows').innerHTML = ['All inline',r.signature?'On chain':'As supplied','Greedy','Exact'].map((label,i)=>
    '<div class="row"><span>'+label+'</span><div class="bar"><div class="fill" style="width:'+100*sizes[i]/max+'%"></div></div><span class="byte">'+fmt(sizes[i])+' B</span></div>').join('');
  el('scan').hidden = !r.signature;
  if (r.signature) el('scan').href = 'https://solscan.io/tx/'+r.signature;
  el('source').textContent = r.signature?'Jupiter  /  Slot '+fmt(r.slot):r===demo?'Synthetic demo':'Your local transaction';
  el('note').textContent = r.signature ?
    '22 April 2026. The signed transaction used '+r.original+' bytes. '+(saved?'Dropping a table with one useful address saves '+saved+' bytes. ':'The observed table selection already matches the minimum. ')+
    'Only addresses loaded by this swap were available for replay. The slider models a hypothetical change.' :
    (r===demo?'Two smaller tables cover all six eligible accounts. Choosing the largest first leaves two accounts inline. ':'Only the tables in this file are considered. ')+
    'Open an alt-fit input JSON file to test your own instructions. A size check cannot predict execution success.';
}
function choose() {
  current = options[Number(select.value)];
  extra.max = Math.max(128,LIMIT-current.optimal+64);
  extra.value = 0;
  el('error').textContent = '';
  update();
}
select.onchange = choose;
extra.oninput = update;
el('reset').onclick = ()=>{select.value='0';choose()};
el('file').onchange = async event=>{
  const f = event.target.files[0];
  if (!f) return;
  try {
    if (f.size>2000000) throw Error('File exceeds 2 MB');
    const local = convert(JSON.parse(await f.text()));
    const i = archive.length+1;
    if (!options[i]) add('My local transaction',i);
    options[i]=local;
    select.value=String(i);
    choose();
  } catch(e) {el('error').textContent='Could not open file. '+e.message+' • Previous result still shown.'}
  event.target.value='';
};
choose();
</script></body></html>`);
