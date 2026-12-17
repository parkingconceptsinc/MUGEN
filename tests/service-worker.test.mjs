import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function runtime({offline=false,fail='',clients=[{id:'open-player'}]}={}) {
  const handlers={}; const stores=new Map(); let skipped=0; let claimed=0; const requests=[];
  const key=request=>typeof request==='string'?new URL(request,'https://mugen.test').href:request.url;
  const caches={
    async open(name){if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {
      async match(request){return store.get(key(request))?.clone();},
      async put(request,response){store.set(key(request),response.clone());},
    };},
    async keys(){return [...stores.keys()];}, async delete(name){return stores.delete(name);},
    async match(request){for(const store of stores.values()){const response=store.get(key(request));if(response)return response.clone();}},
  };
  const fetch=async request=>{const url=typeof request==='string'?request:request.url;requests.push(url);if(offline||url.includes(fail||'NEVER-MATCH'))throw new Error('network failed');const response=new Response(url.includes('.js')?'script':'shell');Object.defineProperty(response,'type',{value:'basic'});return response;};
  const self={location:{origin:'https://mugen.test',href:'https://mugen.test/MUGEN/sw.js'},clients:{async matchAll(){return clients;},async claim(){claimed++;}},async skipWaiting(){skipped++;},addEventListener(name,fn){handlers[name]=fn;}};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8').replace('const BUILD_ASSETS = [];','const BUILD_ASSETS = ["assets/app.js"];'),{self,caches,fetch,URL,Response,Promise,Set});
  const event=async(name,fields={})=>{const pending=[];let response;handlers[name]({...fields,waitUntil:p=>pending.push(p),respondWith:p=>{response=p;}});const value=response?await response:undefined;await Promise.all(pending);return value;};
  const request=(path,{mode='cors',destination='script',method='GET',range=false}={})=>({url:'https://mugen.test'+path,mode,destination,method,headers:{has:()=>range}});
  return {event,caches,stores,requests,request,get skipped(){return skipped;},get claimed(){return claimed;}};
}
test('complete shell installation waits for explicit update action',async()=>{
  const r=runtime(); await r.event('install'); assert.equal(r.skipped,0);
  const cache=await r.caches.open('mugen-shell-dev'); assert.ok(await cache.match('/MUGEN/')); assert.ok(await cache.match('/MUGEN/assets/app.js'));
  await r.event('message',{data:{type:'SKIP_WAITING'}});assert.equal(r.skipped,1);
  let status;await r.event('message',{data:{type:'STATUS'},ports:[{postMessage:value=>status=value}]});assert.equal(status.offlineReady,true);
});
test('partial installs fail without replacing the previous build',async()=>{
  const r=runtime({fail:'app.js'});await (await r.caches.open('mugen-shell-previous')).put('/MUGEN/',new Response('previous'));
  await assert.rejects(r.event('install')); assert.equal(r.stores.has('mugen-shell-dev'),false);assert.equal(r.skipped,0);
  assert.equal(await (await (await r.caches.open('mugen-shell-previous')).match('/MUGEN/')).text(),'previous');
});
test('installed HTML and scripts remain available offline without network fetches',async()=>{
  const r=runtime({offline:true}); const cache=await r.caches.open('mugen-shell-dev');await cache.put('/MUGEN/',new Response('installed html'));await cache.put('/MUGEN/assets/app.js',new Response('installed script'));
  assert.equal(await (await r.event('fetch',{request:r.request('/MUGEN/',{mode:'navigate',destination:'document'})})).text(),'installed html');
  assert.equal(await (await r.event('fetch',{request:r.request('/MUGEN/assets/app.js')})).text(),'installed script');assert.equal(r.requests.length,0);
  const missing=await r.event('fetch',{request:r.request('/MUGEN/assets/missing.wasm')});assert.equal(missing.status,503);assert.ok(!(await missing.text()).includes('installed html'));
});
test('updates preserve chunks needed by other active windows',async()=>{
  const r=runtime({offline:true});await (await r.caches.open('mugen-shell-previous')).put('/MUGEN/assets/old.js',new Response('old script'));
  await r.event('activate');assert.equal(r.claimed,1);assert.equal(r.stores.has('mugen-shell-previous'),true);
  assert.equal(await (await r.event('fetch',{request:r.request('/MUGEN/assets/old.js')})).text(),'old script');
});
test('no-window activation cleans only obsolete MUGEN shell generations',async()=>{
  const r=runtime({clients:[]});await r.caches.open('mugen-shell-previous');await r.caches.open('unrelated');await r.event('activate');
  assert.equal(r.stores.has('mugen-shell-previous'),false);assert.equal(r.stores.has('unrelated'),true);
});
test('media ranges, external origins, writes and arbitrary requests bypass the worker',async()=>{
  const r=runtime();for(const request of [r.request('/MUGEN/video.mp4',{range:true}),r.request('/MUGEN/api',{destination:''}),r.request('/MUGEN/a.js',{method:'POST'}),{...r.request('/x.js'),url:'https://external.test/x.js'}]) assert.equal(await r.event('fetch',{request}),undefined);
  assert.equal(r.requests.length,0);
});
