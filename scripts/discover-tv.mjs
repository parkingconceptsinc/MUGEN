import { readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { publicUrl,checkTvSignal,closeTvProbe } from './tv-probe.mjs';
const directory=resolve(process.argv[2]);
const data=JSON.parse(await readFile(join(directory,'upstream.json'),'utf8'));
const playlist=await readFile(join(directory,'free-tv.m3u8'),'utf8');
const blocked=new Set(data.blocklist.map(r=>r.channel));
const channels=new Map(data.channels.filter(c=>c.is_nsfw===false&&!c.closed&&!blocked.has(c.id)).map(c=>[c.id,c]));
const known=new Set(data.streams.map(s=>s.url));const seen=new Set();const candidates=[];let attrs={};let restricted=false;
for(const raw of playlist.split(/\r?\n/)){
  const line=raw.trim();
  if(line.startsWith('#EXTINF:')){attrs=Object.fromEntries([...line.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));restricted=false;continue;}
  if(line.startsWith('#EXTVLCOPT:')||line.startsWith('#KODIPROP:')){restricted=true;continue;}
  if(!line||line.startsWith('#'))continue;
  const channel=channels.get(attrs['tvg-id']);
  if(!channel||restricted||!/^https:\/\//i.test(line)||! /\.(m3u8|mp4|webm)(?:$|\?)/i.test(line)||seen.has(line)||known.has(line)){attrs={};continue;}
  try{publicUrl(line);}catch{attrs={};continue;}
  const words=(attrs['tvg-name']||'').toLowerCase();
  const namedFeed=data.feeds.find(f=>f.channel===channel.id&&[f.name,...(f.alt_names||[])].some(n=>n&&n.length>2&&words.includes(n.toLowerCase())));
  const mainFeed=data.feeds.find(f=>f.channel===channel.id&&f.is_main);
  candidates.push({channel:channel.id,feed:namedFeed?.id||mainFeed?.id||null,title:attrs['tvg-name']||channel.name,url:line,quality:'Auto',labels:['Free-TV'],referrer:null,user_agent:null});
  seen.add(line);attrs={};
}
await writeFile(join(directory,'new-candidates.json'),JSON.stringify(candidates,null,2));
console.log(JSON.stringify({phase:'discovered',candidates:candidates.length,channels:new Set(candidates.map(s=>s.channel)).size}));
const oldResults=process.argv.includes('--retry-transient')?await readFile(join(directory,'new-signal-results.json'),'utf8').then(JSON.parse).catch(()=>[]):[];
const results=oldResults.filter(r=>!['timeout','network_error'].includes(r.result.status));
const previousUrls=new Set(results.map(r=>r.stream.url));
const toCheck=candidates.filter(s=>!previousUrls.has(s.url));let next=0;const hosts=new Map();
async function worker(){
  while(next<toCheck.length){
    const stream=toCheck[next++],host=new URL(stream.url).hostname;
    while((hosts.get(host)||0)>=2)await new Promise(r=>setTimeout(r,100));hosts.set(host,(hosts.get(host)||0)+1);
    try{const result=await checkTvSignal(stream.url);results.push({stream,result,checkedAt:new Date().toISOString()});}
    finally{hosts.set(host,hosts.get(host)-1);}
    if(results.length%25===0)console.log(JSON.stringify({phase:'new_signals',checked:results.length,total:candidates.length,responding:results.filter(r=>r.result.status==='media_responded').length}));
  }
}
await Promise.all(Array.from({length:12},()=>worker()));closeTvProbe();
await writeFile(join(directory,'new-signal-results.json'),JSON.stringify(results,null,2));
const accepted=results.filter(r=>r.result.status==='media_responded'&&['mpeg_ts','mp4','webm','audio'].includes(r.result.format));
await writeFile(join(directory,'verified-additional-streams.json'),JSON.stringify(accepted.map(r=>({...r.stream,checkedAt:r.checkedAt,browserCors:r.result.cors,source:'Free-TV/IPTV'})),null,2));
console.log(JSON.stringify({phase:'new_signals_finished',checked:results.length,accepted:accepted.length,channels:new Set(accepted.map(r=>r.stream.channel)).size}));
