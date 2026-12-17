import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTvSignal,mediaSignature,parseHls,publicAddress,publicUrl } from '../scripts/tv-probe.mjs';
const ts=Buffer.alloc(564);ts[0]=ts[188]=ts[376]=0x47;
const reply=(url,body,status=200,cors='*')=>({url,status,headers:{'access-control-allow-origin':cors},body:Buffer.isBuffer(body)?body:Buffer.from(body)});
test('audit destinations exclude private, metadata, credential and insecure endpoints, including redirects',()=>{
  for(const url of ['https://127.0.0.1/a','https://10.0.0.5/a','https://169.254.169.254/a','https://[::1]/a','https://[::ffff:192.168.1.1]/a','https://user:secret@tv.example/a','http://tv.example/a','file:///tmp/a'])assert.throws(()=>publicUrl(url));
  assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);assert.equal(publicAddress('192.168.1.21'),false);assert.equal(publicAddress('2001:db8::1'),false);
  assert.equal(publicUrl('../live.m3u8','https://tv.example/a/master.m3u8').href,'https://tv.example/live.m3u8');
});
test('HLS audit resolves master variants, init fragments and protected-media markers',()=>{
  assert.deepEqual(parseHls('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow/index.m3u8','https://tv.example/master.m3u8').variants,['https://tv.example/low/index.m3u8']);
  const parsed=parseHls('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2\nsegment.m4s','https://tv.example/live/index.m3u8');assert.equal(parsed.init,'https://tv.example/live/init.mp4');
  assert.equal(parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"\nvideo.ts','https://tv.example/a').protectedMedia,true);
  assert.equal(parseHls('<html>login</html>','https://tv.example/a'),null);
});
test('manifest and media checks require actual recognizable bytes, not only HTTP 200',async()=>{
  const calls=[];
  const result=await checkTvSignal('https://tv.example/master.m3u8',async url=>{calls.push(url);return url.endsWith('master.m3u8')?reply(url,'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchild.m3u8'):url.endsWith('child.m3u8')?reply(url,'#EXTM3U\n#EXTINF:2\nvideo.ts'):reply(url,ts);});
  assert.equal(result.status,'media_responded');assert.equal(result.format,'mpeg_ts');assert.equal(result.cors,true);assert.equal(calls.length,3);
  const fake=await checkTvSignal('https://tv.example/a',async url=>reply(url,'<html>Login required</html>'));assert.equal(fake.status,'invalid_content');
  const text=await checkTvSignal('https://tv.example/a',async url=>url.endsWith('/a')?reply(url,'#EXTM3U\n#EXTINF:2\nvideo.ts'):reply(url,'Access denied by origin'));assert.equal(text.status,'media_unidentified');
});
test('restrictions, rate limits and transport failures stay separate from offline URLs',async()=>{
  for(const [http,status]of [[403,'restricted'],[451,'restricted'],[404,'unavailable'],[429,'rate_limited'],[500,'http_error']])assert.equal((await checkTvSignal('https://tv.example/a',async url=>reply(url,'',http))).status,status);
  assert.equal((await checkTvSignal('https://tv.example/a',async()=>{throw Error('request_timeout');})).status,'timeout');
  assert.equal((await checkTvSignal('https://tv.example/a',async()=>{throw Object.assign(Error('dns'),{code:'ENOTFOUND'});})).status,'network_error');
});
test('CORS and encryption are reported without claiming browser playback or fetching DRM keys',async()=>{
  const cors=await checkTvSignal('https://tv.example/a.mp4',async url=>reply(url,Buffer.from('0000ftypisom'),200,''));assert.equal(cors.status,'media_responded');assert.equal(cors.cors,false);
  let calls=0;
  const protectedResult=await checkTvSignal('https://tv.example/a',async url=>{calls++;return reply(url,'#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"\n#EXTINF:2\nvideo.ts');});assert.equal(protectedResult.status,'protected_media');assert.equal(calls,1);
  const encrypted=await checkTvSignal('https://tv.example/a',async url=>url.endsWith('/a')?reply(url,'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:2\nvideo.ts'):reply(url,Buffer.alloc(4096,57)));assert.equal(encrypted.status,'encrypted_media_responded');
  assert.equal(mediaSignature(Buffer.from('0000ftypisom')),'mp4');
});
