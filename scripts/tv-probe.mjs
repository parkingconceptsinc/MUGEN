import https from 'node:https';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocks = new BlockList();
for (const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) blocks.addSubnet(ip,prefix,'ipv4');
export function publicAddress(address) {
  const kind=isIP(address);
  if (kind===4) return !blocks.check(address,'ipv4');
  return kind===6 && /^[23]/i.test(address) && !/^2001:db8:/i.test(address);
}
export function publicUrl(value, base) {
  const url=new URL(value,base); const host=url.hostname.replace(/^\[|\]$/g,'');
  if (url.protocol!=='https:' || url.username || url.password || /(^|\.)(localhost|local|internal|test|invalid)$/i.test(host) || (isIP(host) && !publicAddress(host))) throw new Error('unsafe_destination');
  return url;
}
const addresses=new Map();
const resolver=new dns.Resolver({timeout:2000,tries:1});
async function lookup(host, options, callback) {
  try {
    const clean=host.replace(/^\[|\]$/g,'');
    if (!addresses.has(clean)) addresses.set(clean,(async()=>{
      if(isIP(clean))return [{address:clean,family:isIP(clean)}];
      const ipv4=await resolver.resolve4(clean).catch(()=>[]);
      if(ipv4.length)return ipv4.map(address=>({address,family:4}));
      return (await resolver.resolve6(clean)).map(address=>({address,family:6}));
    })().then(list=>{
      if (!list.length || list.some(item=>!publicAddress(item.address))) throw new Error('unsafe_destination');
      return list.sort((a,b)=>a.family-b.family);
    }));
    const list=await addresses.get(clean);
    if (options?.all) callback(null,list); else callback(null,list[0].address,list[0].family);
  } catch (error) { callback(error); }
}
// Thousands of different origins: idle keep-alive sockets must not occupy the
// global connection budget and prevent a new broadcaster from being checked.
const agent=new https.Agent({keepAlive:false,maxSockets:4,maxTotalSockets:64,lookup});
const origin='https://parkingconceptsinc.github.io';
export const browserCors = headers => headers['access-control-allow-origin']==='*' || headers['access-control-allow-origin']===origin;
export async function probeRequest(value,{limit=65536,timeout=5500,redirects=4}={}) {
  let url=publicUrl(value);
  for (let hop=0;hop<=redirects;hop++) {
    const response=await new Promise((resolve,reject)=>{
      const started=Date.now();
      const req=https.get(url,{agent,headers:{'User-Agent':'MUGEN-Public-TV-Audit/1.0','Origin':origin,'Range':`bytes=0-${limit-1}`,'Accept-Encoding':'identity'}},res=>{
        const chunks=[];let bytes=0,finished=false;
        const done=()=>{if(finished)return;finished=true;clearTimeout(timer);resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks),elapsedMs:Date.now()-started,url:url.href});};
        res.on('data',chunk=>{const remaining=limit-bytes;if(remaining>0){chunks.push(chunk.subarray(0,remaining));bytes+=Math.min(remaining,chunk.length);}if(bytes>=limit){done();res.destroy();}});
        res.on('end',done);res.on('error',error=>{if(!finished){clearTimeout(timer);reject(error);}});
      });
      let timer;
      req.once('socket',()=>{timer=setTimeout(()=>req.destroy(new Error('request_timeout')),timeout);});
      req.on('error',error=>{clearTimeout(timer);reject(error);});
    });
    if ([301,302,303,307,308].includes(response.status)) { url=publicUrl(response.headers.location,url.href);continue; }
    return response;
  }
  throw new Error('redirect_limit');
}
export function parseHls(text,base) {
  if (!text.trimStart().replace(/^\uFEFF/,'').startsWith('#EXTM3U')) return null;
  const lines=text.split(/\r?\n/).map(s=>s.trim());
  let variant=false;const variants=[],segments=[],keys=[];
  let init='';let protectedMedia=false;
  for(const line of lines){
    if(line.startsWith('#EXT-X-STREAM-INF:')){variant=true;continue;}
    if(line.startsWith('#EXT-X-MAP:'))init=line.match(/URI="([^"]+)"/)?.[1]||'';
    if(line.startsWith('#EXT-X-KEY:')){
      if(/METHOD=(SAMPLE-AES|SAMPLE-AES-CTR)/.test(line)||/KEYFORMAT="(?!identity)/.test(line))protectedMedia=true;
      const key=line.match(/URI="([^"]+)"/)?.[1];if(key)keys.push(key);
    }
    if(!line||line.startsWith('#'))continue;
    let resolved;try{resolved=publicUrl(line,base).href;}catch{continue;}
    if(variant){variants.push(resolved);variant=false;}else segments.push(resolved);
  }
  return {variants,segments,init:init?publicUrl(init,base).href:'',encrypted:keys.length>0,protectedMedia};
}
export function mediaSignature(body) {
  if(body.length<8)return 'empty';
  const prefix=body.subarray(0,256).toString('utf8').trimStart().toLowerCase();
  if(prefix.startsWith('<')||prefix.startsWith('{'))return 'error_document';
  if(body[0]===0x47&&(body[188]===0x47||body[376]===0x47))return 'mpeg_ts';
  if(['ftyp','styp','moof','moov','sidx','mdat'].includes(body.subarray(4,8).toString()))return 'mp4';
  if(body.subarray(0,4).toString('hex')==='1a45dfa3')return 'webm';
  if(body.subarray(0,3).toString()==='ID3'||(body[0]===255&&(body[1]&240)===240))return 'audio';
  return 'unidentified';
}
function statusName(status){return [401,403,451].includes(status)?'restricted':status===429?'rate_limited':[404,410].includes(status)?'unavailable':'http_error';}
export async function checkTvSignal(url,request=probeRequest) {
  const started=Date.now();let cors=true;
  try {
    let response=await request(url);cors=browserCors(response.headers);
    if(response.status<200||response.status>=300)return {status:statusName(response.status),http:response.status,cors,elapsedMs:Date.now()-started};
    let playlist=parseHls(response.body.toString('utf8'),response.url);
    if(!playlist){const format=mediaSignature(response.body);return {status:['mpeg_ts','mp4','webm','audio'].includes(format)?'media_responded':'invalid_content',format,cors,elapsedMs:Date.now()-started};}
    for(let depth=0;playlist.variants.length&&depth<2;depth++){
      response=await request(playlist.variants[0]);cors=cors&&browserCors(response.headers);
      if(response.status<200||response.status>=300)return {status:statusName(response.status),http:response.status,cors,elapsedMs:Date.now()-started};
      playlist=parseHls(response.body.toString('utf8'),response.url);
      if(!playlist)return {status:'invalid_playlist',cors,elapsedMs:Date.now()-started};
    }
    if(playlist.protectedMedia)return {status:'protected_media',cors,elapsedMs:Date.now()-started};
    if(!playlist.segments.length)return {status:'empty_playlist',cors,elapsedMs:Date.now()-started};
    const media=await request(playlist.init||playlist.segments[0],{limit:4096});cors=cors&&browserCors(media.headers);
    if(media.status<200||media.status>=300)return {status:statusName(media.status),http:media.status,cors,elapsedMs:Date.now()-started};
    const format=mediaSignature(media.body);
    return {status:format==='error_document'||format==='empty'?'invalid_media':format==='unidentified'?(playlist.encrypted?'encrypted_media_responded':'media_unidentified'):'media_responded',format,encrypted:playlist.encrypted,cors,elapsedMs:Date.now()-started};
  } catch(error){return {status:error.message==='unsafe_destination'?'unsafe_destination':/timeout|ETIMEDOUT/.test(error.message)?'timeout':'network_error',error:String(error.code||error.message).slice(0,100),elapsedMs:Date.now()-started};}
}
export function closeTvProbe(){agent.destroy();resolver.cancel();}
