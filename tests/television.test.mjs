import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTvCatalog, filterTv, nextTvSignal, parseM3u, preferredTvSignal, recentTvCheck, sortTvChannels, tvCountryFlag, tvUrl } from '../src/tvModel.ts';
import { tvServices } from '../src/tvServices.ts';

const channel = (id, fields={}) => ({ id, name:id, country:'MX', categories:['news'], is_nsfw:false, ...fields });
const data = (fields={}) => ({ channels:[channel('one'),channel('two')], feeds:[{channel:'one',id:'Spanish',languages:['spa']},{channel:'one',id:'English',languages:['eng']}], streams:[{channel:'one',feed:'Spanish',url:'https://tv.example/live.m3u8',quality:'720p'}], countries:[{code:'MX',name:'Mexico'}], languages:[{code:'spa',name:'Spanish'}], categories:[{id:'news',name:'News'}], blocklist:[], ...fields });

test('TV catalog joins current feeds schema, names and available signals', () => {
  const catalog=buildTvCatalog(data(),123);
  assert.equal(catalog.channels.length,1); assert.deepEqual(catalog.channels[0].languages,['spa']); assert.equal(catalog.schema,2);
  assert.equal(catalog.countries.MX,'Mexico'); assert.equal(catalog.languages.spa,'Spanish'); assert.equal(catalog.updatedAt,123);
});
test('TV catalog omits closed, blocked, adult and unidentified channels', () => {
  const channels=[channel('one'),channel('adult',{is_nsfw:true}),channel('closed',{closed:'2020'}),channel('blocked'),channel('unknown',{is_nsfw:undefined})];
  const catalog=buildTvCatalog(data({channels,blocklist:[{channel:'blocked'}],streams:[...channels.map(c=>({channel:c.id,url:`https://tv.example/${c.id}.m3u8`})),{channel:null,url:'https://tv.example/unidentified.m3u8'}]}));
  assert.deepEqual(catalog.channels.map(c=>c.id),['one']);
});
test('TV streams reject custom headers, credentials, mixed content and unsafe protocols; duplicates are removed', () => {
  const streams=[{url:'https://tv.example/a.m3u8'},{url:'https://tv.example/a.m3u8'},{url:'https://tv.example/b.m3u8',referrer:'https://required.example'},{url:'https://tv.example/c.m3u8',user_agent:'custom'},{url:'http://tv.example/insecure'},{url:'javascript:alert(1)'},{url:'https://user:secret@tv.example/private'}].map(s=>({...s,channel:'one'}));
  const c=buildTvCatalog(data({streams})).channels[0]; assert.equal(c.streams.length,1);
  assert.equal(tvUrl('data:video/mp4,x'),''); assert.equal(tvUrl('file:///c:/secret'),''); assert.equal(tvUrl('http://127.0.0.1/live.m3u8'),'http://127.0.0.1/live.m3u8');
});
test('TV directory fails closed on invalid and empty responses', () => {
  assert.throws(()=>buildTvCatalog(data({feeds:{error:'upstream'}})),/Invalid/);
  assert.throws(()=>buildTvCatalog(data({streams:[]})),/no compatible/);
  assert.throws(()=>buildTvCatalog(data({blocklist:undefined})),/Invalid/);
});
test('Language filters and default signal selection use playable feeds, including signals beyond the first twelve', () => {
  const streams=Array.from({length:16},(_,i)=>({channel:'one',feed:i<14?'Arabic':'Spanish',title:i<14?'Arabic':'Spanish',url:`https://tv.example/${i}.m3u8`}));
  const catalog=buildTvCatalog(data({feeds:[{channel:'one',id:'Arabic',languages:['ara']},{channel:'one',id:'Spanish',languages:['spa']},{channel:'one',id:'English',languages:['eng']}],streams}));
  const c=catalog.channels[0];
  assert.deepEqual(c.languages,['ara','spa']); assert.equal(preferredTvSignal(c,'spa'),14); assert.equal(c.streams[14].name,'Spanish');
  assert.equal(filterTv(catalog.channels,'','','eng','').length,0); assert.equal(preferredTvSignal(c,'unknown'),0);
});
test('M3U supports BOM, CRLF, quoted commas, relative URLs and Unicode names', () => {
  const list='\uFEFF#EXTM3U\r\n#EXTINF:-1 tvg-name="Alternate" group-title="News, culture" tvg-country="mx",Canal México\r\nlive.m3u8\r\n';
  const [c]=parseM3u(list,'source','https://tv.example/channels/list.m3u');
  assert.equal(c.name,'Canal México'); assert.equal(c.country,'MX'); assert.deepEqual(c.categories,['News, culture']); assert.equal(c.streams[0].url,'https://tv.example/channels/live.m3u8'); assert.equal(c.source,'source');
});
test('M3U excludes unsafe and header-dependent entries, deduplicates and ignores unknown directives', () => {
  const list='#EXTM3U\n#EXTINF:-1,Unsafe\njavascript:alert(1)\n#EXTINF:-1,Header\n#EXTVLCOPT:http-referrer=https://site.example\nhttps://tv.example/private\n#EXTINF:-1,Good\n# A comment\nhttps://tv.example/free\n#EXTINF:-1,Duplicate\nhttps://tv.example/free';
  assert.deepEqual(parseM3u(list,'s').map(c=>c.name),['Good']);
});
test('M3U rejects manifests, invalid text, empty compatible lists and excessive input', () => {
  assert.throws(()=>parseM3u('<html>Error</html>','s'),/extended M3U/);
  assert.throws(()=>parseM3u('#EXTM3U\n#EXT-X-TARGETDURATION:6\nsegment.ts','s'),/video stream/);
  assert.throws(()=>parseM3u('#EXTM3U\n#EXTINF:-1,Insecure\nhttp://tv.example/a','s'),/No compatible/);
  assert.throws(()=>parseM3u('a'.repeat(2*1024*1024+1),'s'),/larger/);
});
test('M3U channel count is bounded for large public lists', () => {
  const text='#EXTM3U\n'+Array.from({length:5010},(_,i)=>`#EXTINF:-1,${i}\nhttps://tv.example/${i}`).join('\n');
  assert.equal(parseM3u(text,'s').length,5000);
});
test('TV filters combine accents, language, country, category and favorites without mutating sources', () => {
  const channels=buildTvCatalog(data({channels:[channel('one',{name:'México Noticias'}),channel('two',{country:'ES'})],streams:[{channel:'one',url:'https://tv.example/1'},{channel:'two',url:'https://tv.example/2'}]})).channels;
  assert.equal(filterTv(channels,'mexico noticias','MX','spa','news',new Set(['one'])).length,1);
  assert.equal(filterTv(channels,'','ES','spa','').length,0); assert.equal(channels.length,2);
});
test('Official free services use unique HTTPS destinations without account parameters or paid services', () => {
  assert.ok(tvServices.length>=20); assert.equal(new Set(tvServices.map(s=>s.name)).size,tvServices.length);
  for (const s of tvServices) { assert.equal(tvUrl(s.url),s.url); assert.equal(new URL(s.url).search,''); }
  assert.ok(!tvServices.some(s=>/Netflix|Disney|Prime Video/.test(s.name)));
});
test('TV search matches readable country and language names in addition to channel titles', () => {
  const catalog=buildTvCatalog(data());
  assert.equal(filterTv(catalog.channels,'mexico spanish','','','',undefined,catalog).length,1);
  assert.equal(filterTv(catalog.channels,'japanese','','','',undefined,catalog).length,0);
});
test('TV ordering prioritizes exact titles and supports favorites, recent channels and countries without mutation', () => {
  const channels=[{id:'a',name:'News 10',country:'MX'},{id:'b',name:'News',country:'AR'},{id:'c',name:'News 2',country:'JP'}];
  assert.equal(sortTvChannels(channels,'featured',new Set(['a']),[],'News')[0].id,'b');
  assert.deepEqual(sortTvChannels(channels,'name',new Set(),[],'').map(c=>c.id),['b','c','a']);
  assert.equal(sortTvChannels(channels,'featured',new Set(['c']),['a'],'')[0].id,'c');
  assert.equal(sortTvChannels(channels,'country',new Set(),[],'',{MX:'Mexico',AR:'Argentina',JP:'Japan'})[0].id,'b');
  assert.equal(channels[0].id,'a');
});
test('TV country markers reject invalid codes without producing broken emoji', () => {
  assert.equal(tvCountryFlag('MX'),'🇲🇽'); assert.equal(tvCountryFlag('bad'),'◎'); assert.equal(tvCountryFlag(''),'◎');
});
test('recent media checks prefer a same-language signal and expire without deleting alternatives',()=>{
  const now=Date.now();const c={id:'tv',streams:[{languages:['eng']},{languages:['spa'],checkedAt:now},{languages:['eng'],checkedAt:now}]};
  assert.equal(preferredTvSignal(c,'eng'),2);assert.equal(preferredTvSignal(c,'spa'),1);assert.equal(recentTvCheck(now-73*3600_000),false);assert.equal(recentTvCheck(now+600_000),false);
  c.streams[2].checkedAt=now-73*3600_000;assert.equal(preferredTvSignal(c,'eng'),0);assert.equal(c.streams.length,3);
});
test('automatic alternatives never repeat an attempt or silently change a known language',()=>{
  const c={streams:[{languages:['spa']},{languages:['eng']},{languages:['spa']},{languages:[]}]};
  assert.equal(nextTvSignal(c,0,new Set([0]),'spa'),2);assert.equal(nextTvSignal(c,0,new Set([0,2]),'spa'),-1);
  assert.equal(nextTvSignal(c,1,new Set([1]),'spa'),-1);assert.equal(nextTvSignal(c,3,new Set([3]),''),-1);
});
test('untrusted future or stale connection reports cannot promote an unverified stream',()=>{
  const now=Date.now();const source=data({checks:[{url:'https://tv.example/live.m3u8',checkedAt:new Date(now+3600_000).toISOString()}]});
  assert.equal(buildTvCatalog(source,now).channels[0].streams[0].checkedAt,undefined);
  source.checks[0].checkedAt=new Date(now).toISOString();source.checks[0].cors=false;
  assert.equal(buildTvCatalog(source,now).channels[0].streams[0].checkedAt,undefined);
});
