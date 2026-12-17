import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { buildTvCatalog } from '../src/tvModel.ts';
import { checkTvSignal, closeTvProbe } from './tv-probe.mjs';

const output=resolve(process.argv[2]||'artifacts/tv-audit');await mkdir(output,{recursive:true});
const keys=['channels','feeds','streams','countries','languages','categories','blocklist'];
const data=Object.fromEntries(await Promise.all(keys.map(async key=>{
  const response=await fetch(`https://iptv-org.github.io/api/${key}.json`,{signal:AbortSignal.timeout(30_000)});
  if(!response.ok)throw Error(`Directory ${key}: ${response.status}`);return [key,await response.json()];
})));
await writeFile(join(output,'upstream.json'),JSON.stringify(data));
const catalog=buildTvCatalog(data);await writeFile(join(output,'catalog.json'),JSON.stringify(catalog));
const urls=[...new Set(catalog.channels.flatMap(c=>c.streams.map(s=>s.url)))];
const progressFile=join(output,'signals.ndjson');
const previous=await readFile(progressFile,'utf8').catch(()=>'');
const currentUrls=new Set(urls);
const retryTransient=process.argv.includes('--retry-transient');
const results=new Map(previous.split('\n').filter(Boolean).flatMap(line=>{try{const row=JSON.parse(line);if(!currentUrls.has(row.url)||(retryTransient&&['timeout','network_error'].includes(row.status)))return [];if(row.status==='media_responded'&&row.format==='unidentified')row.status=row.encrypted?'encrypted_media_responded':'media_unidentified';return [[row.url,row]];}catch{return [];}}));
if(previous&&!previous.endsWith('\n'))await appendFile(progressFile,'\n');
const pending=urls.filter(url=>!results.has(url));const activeHosts=new Map();let running=0,completed=results.size,lastProgress=0;
console.log(JSON.stringify({phase:'started',channels:catalog.channels.length,uniqueSignals:urls.length,resumed:completed,pending:pending.length}));
const startedAt=new Date().toISOString();let writes=Promise.resolve();
async function work(url){
  const host=new URL(url).hostname;activeHosts.set(host,(activeHosts.get(host)||0)+1);running++;
  try{
    const result={url,checkedAt:new Date().toISOString(),...await checkTvSignal(url)};results.set(url,result);completed++;
    writes=writes.then(()=>appendFile(progressFile,JSON.stringify(result)+'\n'));await writes;
    if(Date.now()-lastProgress>15_000){lastProgress=Date.now();const counts={};for(const row of results.values())counts[row.status]=(counts[row.status]||0)+1;console.log(JSON.stringify({phase:'checking',completed,total:urls.length,running,counts}));}
  } finally {activeHosts.set(host,activeHosts.get(host)-1);running--;}
}
// Start at most four simultaneous signal checks per host and 48 overall.
while(pending.length||running){
  let launched=false;
  for(let i=0;i<pending.length&&running<48;){const url=pending[i],host=new URL(url).hostname;if((activeHosts.get(host)||0)<4){pending.splice(i,1);void work(url);launched=true;}else i++;}
  if(!launched)await new Promise(resolve=>setTimeout(resolve,75));
}
await writes;closeTvProbe();
const counts={};for(const row of results.values())counts[row.status]=(counts[row.status]||0)+1;
const channels=catalog.channels.map(c=>{
  const checked=c.streams.map(s=>results.get(s.url));
  return {id:c.id,name:c.name,country:c.country,totalSignals:checked.length,responding:checked.filter(r=>r?.status==='media_responded').length,browserCors:checked.filter(r=>r?.status==='media_responded'&&r.cors).length,statuses:[...new Set(checked.map(r=>r?.status||'unchecked'))]};
});
const report={startedAt,finishedAt:new Date().toISOString(),scope:'Every unique HTTPS signal in the MUGEN iptv-org catalog; one bounded network probe per signal, HLS child manifest plus a small media sample. This is not a full decode or a worldwide availability guarantee.',channels:channels.length,uniqueSignals:urls.length,checkedSignals:urls.filter(u=>results.has(u)).length,counts,channelsWithRespondingMedia:channels.filter(c=>c.responding).length,channelsWithBrowserCors:channels.filter(c=>c.browserCors).length,channelResults:channels};
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
await writeFile(join(output,'channels.csv'),'id,name,country,signals,responding,browserCors,statuses\n'+channels.map(c=>[c.id,c.name,c.country,c.totalSignals,c.responding,c.browserCors,c.statuses.join('|')].map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n'));
console.log(JSON.stringify({phase:'finished',...report,channelResults:undefined}));
