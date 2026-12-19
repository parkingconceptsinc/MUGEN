import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function fixture() {
  const nodes=new Map();
  const element=()=>({hidden:false,textContent:'',value:'',files:[],children:[],events:{},
    addEventListener(name,fn){this.events[name]=fn;},appendChild(e){this.children.push(e);},
    removeChild(e){this.children=this.children.filter(x=>x!==e);},
    get firstChild(){return this.children[0];}});
  for(const id of ['file','folder','directory','result','preview','play','capabilities'])nodes.set(id,element());
  nodes.get('folder').webkitdirectory=true;
  let requested=null,revoked=0;
  class Reader {
    readAsArrayBuffer(chunk){requested=chunk;this.result={byteLength:chunk.length};this.onload();}
  }
  const window={URL:{createObjectURL:()=> 'blob:local',revokeObjectURL:()=>{revoked++;}},addEventListener(){}};
  const document={getElementById:id=>nodes.get(id),createElement:element};
  const html=readFileSync(new URL('./usb-check.html',import.meta.url),'utf8');
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  runInNewContext(script,{window,document,FileReader:Reader});
  const select=file=>{const node=nodes.get('file');node.files=[file];node.events.change({target:node});};
  return {nodes,select,get requested(){return requested;},get revoked(){return revoked;}};
}
test('USB diagnostic reads at most 4 KiB and offers local preview without storage',()=>{
  const h=fixture();
  h.select({name:'sample.mp4',type:'video/mp4',size:999999,slice:(a,b)=>({start:a,length:b-a})});
  assert.equal(h.requested.start,0);assert.equal(h.requested.length,4096);
  assert.match(h.nodes.get('result').textContent,/PASS: browser read 4096 local bytes/);
  assert.equal(h.nodes.get('play').hidden,false);
  h.nodes.get('play').events.click();
  assert.equal(h.nodes.get('preview').children[0].src,'blob:local');
  h.select({name:'zero.mp3',type:'audio/mpeg',size:0});
  assert.match(h.nodes.get('result').textContent,/Empty file/);
  assert.equal(h.revoked,1);
});
test('a selected file with a read error does not claim a successful USB read',()=>{
  const h=fixture();
  h.select({name:'failure.mp3',type:'audio/mpeg',size:100,slice(){throw Error('read denied');}});
  assert.match(h.nodes.get('result').textContent,/FAIL: read denied/);
  assert.equal(h.nodes.get('play').hidden,true);
});
