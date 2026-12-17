import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright';

// Isolated CI browser, synthetic silent HLS and deterministic API responses.
// No real broadcaster, personal files or service credentials are needed.
const baseURL=process.env.MUGEN_TEST_URL || 'http://127.0.0.1:4173/MUGEN/';
const artifacts=join(process.env.MUGEN_ARTIFACT_DIR || '/tmp/mugen-browser','world-tv');
await mkdir(artifacts,{recursive:true});
execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=12','-t','30','-an','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-g','24','-hls_time','2','-hls_list_size','0','-hls_segment_filename',join(artifacts,'part%02d.ts'),join(artifacts,'live.m3u8')],{timeout:30_000});
const mediaURL=new URL('__qa_tv/live.m3u8',baseURL).href;
const api={
  channels:[{id:'QA.mx',name:'QA Public TV',country:'MX',categories:['public'],is_nsfw:false,website:'https://example.org/'},{id:'QA2.jp',name:'QA Culture',country:'JP',categories:['culture'],is_nsfw:false}],
  feeds:[{channel:'QA.mx',id:'Spanish',name:'Spanish',languages:['spa']},{channel:'QA2.jp',id:'Japanese',name:'Japanese',languages:['jpn']}],
  streams:[{channel:'QA.mx',feed:'Spanish',title:'QA offline signal',url:new URL('__qa_tv/missing.m3u8',baseURL).href,quality:'180p'},{channel:'QA.mx',feed:'Spanish',title:'QA Spanish',url:mediaURL,quality:'180p'},{channel:'QA2.jp',feed:'Japanese',title:'QA Japanese',url:mediaURL+'?second',quality:'180p'}],
  countries:[{code:'MX',name:'Mexico'},{code:'JP',name:'Japan'}],languages:[{code:'spa',name:'Spanish'},{code:'jpn',name:'Japanese'}],categories:[{id:'public',name:'Public'},{id:'culture',name:'Culture'}],blocklist:[],
};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900}});
// Exercise the fallback even on newer Chromium builds with native HLS support.
await context.addInitScript(() => {
  const native = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function(type) { return /mpegurl/i.test(type) ? '' : native.call(this,type); };
});
const page=await context.newPage(); page.setDefaultTimeout(20_000);
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
let rejectRefresh=false;
await context.route('https://iptv-org.github.io/api/*.json',route=>{
  const key=new URL(route.request().url()).pathname.split('/').at(-1).replace('.json','');
  return route.fulfill({status:rejectRefresh?503:200,contentType:'application/json',body:JSON.stringify(api[key])});
});
await context.route('**/__qa_tv/**',async route=>{
  const name=new URL(route.request().url()).pathname.split('/').at(-1);
  if (!/^(live\.m3u8|part\d+\.ts)$/.test(name)) return route.fulfill({status:404});
  await route.fulfill({status:200,contentType:name.endsWith('.ts')?'video/mp2t':'application/vnd.apple.mpegurl',body:await readFile(join(artifacts,name))});
});
const nav=name=>page.getByRole('button',{name,exact:true}).first().click();
try {
  await page.goto(baseURL); await nav('World TV');
  await page.getByText('2 channels',{exact:true}).waitFor();
  await page.getByRole('combobox',{name:'TV country',exact:true}).selectOption('MX');
  await page.getByRole('combobox',{name:'TV language',exact:true}).selectOption('spa');
  await page.getByRole('button',{name:'Favorite QA Public TV',exact:true}).click();
  await page.getByRole('button',{name:'Watch QA Public TV',exact:true}).click();
  await page.waitForFunction(()=>{const el=document.querySelector('.tvVideo video');return el && el.readyState>=3 && el.videoWidth===320 && !el.paused && el.currentTime>0;});
  assert.equal(await page.locator('.tvVideo video').evaluate(el=>el.muted),true);
  assert.equal(await page.getByRole('combobox',{name:'TV signal',exact:true}).inputValue(),'1','An unavailable first signal must automatically fall back to the same-language alternative');
  // Chromium requires the HLS.js/MSE branch for this MPEG-TS fixture.
  await page.getByRole('combobox',{name:'TV quality',exact:true}).waitFor();
  await page.getByRole('button',{name:'TV fullscreen',exact:true}).click();
  await page.getByRole('button',{name:'Exit TV fullscreen',exact:true}).waitFor();
  assert.equal(await page.locator('.tvVideo video').evaluate(el=>el.controls),true);
  const expandedBox=await page.locator('.tvVideo').boundingBox();
  assert.ok(expandedBox && expandedBox.y>=-1 && expandedBox.x>=-1 && expandedBox.width>=1270 && expandedBox.height>=890,'Expanded player must fill the viewport without being clipped by screen animation');
  await page.getByRole('button',{name:'Exit TV fullscreen',exact:true}).click();
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByText('Live',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Close TV player',exact:true}).click();
  assert.equal(await page.locator('.tvVideo video').count(),0);
  rejectRefresh=true;
  await page.getByRole('button',{name:'Refresh directory',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'503'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Watch QA Public TV',exact:true}).count(),1);
  await nav('Home'); await nav('World TV');
  await page.getByRole('button',{name:'Favorites',exact:true}).click();
  await page.getByText('1 channels',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Favorite QA Public TV',exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Free services',exact:true}).click();
  assert.equal(await page.locator('.tvService').count(),24);
  assert.ok((await page.locator('.tvService a').all()).length===24);
  await page.getByRole('button',{name:'Pin NASA+',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search TV',exact:true}).fill('NASA');
  await page.waitForFunction(()=>document.querySelectorAll('.tvService').length===1);
  await page.getByRole('button',{name:'Live channels',exact:true}).click();
  await page.getByRole('button',{name:'Recently checked',exact:true}).click();
  await page.getByText('0 channels',{exact:true}).waitFor();
  await page.getByRole('button',{name:'My playlists',exact:true}).click();
  const playlist=join(artifacts,'public.m3u');
  await writeFile(playlist,`#EXTM3U\n#EXTINF:-1 group-title="Culture",QA Custom\n${mediaURL}`);
  const chooser=page.waitForEvent('filechooser'); await page.getByRole('button',{name:'Import file',exact:true}).click(); await (await chooser).setFiles(playlist);
  await page.getByRole('button',{name:'Watch QA Custom',exact:true}).waitFor();
  await page.reload(); await nav('World TV');
  await page.getByText('3 channels',{exact:true}).waitFor();
  await context.setOffline(true); await nav('Home'); await nav('World TV');
  await page.getByText('3 channels',{exact:true}).waitFor();
  await page.setViewportSize({width:320,height:740});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(artifacts,'world-tv-mobile.png'),fullPage:true});
  await context.setOffline(false);
  assert.deepEqual(errors,[]);
  await writeFile(join(artifacts,'report.json'),JSON.stringify({passed:true,coverage:['HLS.js decoded frames','language and country filters','favorites persisted','retry and cleanup','failed refresh retained catalog','24 official guest services','service search and pin','M3U imported and restored','offline directory','320px layout'],pageErrors:errors},null,2));
  console.log('World TV browser regression passed');
} catch(error) {
  await writeFile(join(artifacts,'failure.txt'),`${error.stack}\n\n${await page.locator('body').innerText()}`); throw error;
} finally { await browser.close(); }
