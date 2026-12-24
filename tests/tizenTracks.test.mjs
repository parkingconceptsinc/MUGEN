import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTracks, matchSubtitles, localSubtitlePath, cleanSubtitleText, initialSubtitle, createTrackPreferences } from '../tizen/src/tracks.js';
import { createPlaybackController } from '../tizen/src/playback.js';

test('AVPlay track info becomes labelled audio and subtitle choices', () => {
  const tracks = readTracks([
    { index: 0, type: 'VIDEO', extra_info: '{"fourCC":"H264"}' },
    { index: 1, type: 'AUDIO', extra_info: '{"language":"spa","channels":"6","fourCC":"ac3"}' },
    { index: 2, type: 'AUDIO', extra_info: '{"language":"und","channels":"2"}' },
    { index: 3, type: 'TEXT', extra_info: '{"track_num":"0","track_lang":"eng","subtitle_type":"0"}' },
    { index: 4, type: 'AUDIO', extra_info: 'not json' },
  ]);
  assert.deepEqual(tracks.audio.map(t => t.label), ['Español (5.1 AC3)', 'Audio 2 (Stereo)', 'Audio 3']);
  assert.deepEqual(tracks.text.map(t => [t.index, t.label, t.language]), [[3, 'English', 'eng']]);
});
test('sidecar subtitles match the video name with optional language and forced tags', () => {
  const files = ['Movie.srt', 'Movie.es.srt', 'movie.ENG.forced.ass', 'Movie 2.srt', '._Movie.srt', 'Other.srt'].map(name => ({ name, path: '/opt/media/USB/' + name }));
  const found = matchSubtitles('Movie.mkv', files);
  assert.deepEqual(found.map(f => [f.name, f.language, f.forced]), [['Movie.srt', '', false], ['Movie.es.srt', 'es', false], ['movie.ENG.forced.ass', 'eng', true]]);
});
test('external subtitle paths are absolute local paths', () => {
  assert.equal(localSubtitlePath({ path: 'file:///opt/media/USBDriveA1/Pel%C3%ADcula.srt' }), '/opt/media/USBDriveA1/Película.srt');
  assert.equal(localSubtitlePath({ path: 'removable_sda1/a.srt' }, { toURI: () => 'file:///opt/media/USB/a.srt' }), '/opt/media/USB/a.srt');
  assert.equal(localSubtitlePath({ path: 'removable_sda1/a.srt' }), '');
});
test('subtitle markup is shown as plain lines', () => {
  assert.equal(cleanSubtitleText('<i>Hola</i><br>{\\an8}mundo &amp; más'), 'Hola\nmundo & más');
});
test('the starting subtitle follows the saved choice, then an external file, then off', () => {
  const off = { kind: 'off' }, ext = { kind: 'external', language: 'es' }, eng = { kind: 'embedded', language: 'eng' };
  assert.equal(initialSubtitle([off, ext, eng], { on: true, language: 'eng' }), eng);
  assert.equal(initialSubtitle([off, ext, eng], { on: false }), off);
  assert.equal(initialSubtitle([off, ext, eng], null), ext);
  assert.equal(initialSubtitle([off, eng], null), off);
});
test('language preferences survive a restart and broken storage', () => {
  const data = {}; const storage = { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  createTrackPreferences(storage).setAudio('spa');
  createTrackPreferences(storage).setSubtitles({ on: true, language: 'eng' });
  const prefs = createTrackPreferences(storage);
  assert.equal(prefs.audioLanguage, 'spa'); assert.deepEqual(prefs.subtitles, { on: true, language: 'eng' });
  assert.equal(createTrackPreferences({ getItem() { throw Error('x'); }, setItem() { throw Error('x'); } }).audioLanguage, '');
});
test('the controller switches tracks only in valid AVPlay states and draws subtitle text only when on', () => {
  const calls = [], lines = []; let listener, ready;
  const av = { open() {}, stop() {}, close() {}, setDisplayRect() {}, setDisplayMethod() {}, play() {}, pause() {},
    setListener: l => { listener = l; }, prepareAsync: ok => { ready = ok; },
    getTotalTrackInfo: () => [{ index: 1, type: 'AUDIO', extra_info: '{"language":"eng"}' }, { index: 2, type: 'AUDIO', extra_info: '{"language":"spa"}' }, { index: 5, type: 'TEXT', extra_info: '{"track_lang":"spa"}' }],
    getCurrentStreamInfo: () => [{ index: 1, type: 'AUDIO' }],
    setSelectTrack: (...a) => calls.push(['track', ...a]), setSilentSubtitle: v => calls.push(['silent', v]), setExternalSubtitlePath: p => calls.push(['external', p]) };
  let readyCount = 0;
  const c = createPlaybackController(av, () => {}, { onReady: () => readyCount++, onSubtitle: (text, ms) => lines.push([text, ms]) });
  c.open('/usb/a.mkv', { x: 0, y: 0, width: 1920, height: 1080 });
  assert.match(c.selectAudio({ index: 2 }), /Resume playback/);
  ready();
  assert.equal(readyCount, 1);
  assert.equal(c.getTracks().currentAudio, 1);
  assert.equal(c.selectAudio(c.getTracks().audio[1]), '');
  assert.equal(c.getTracks().currentAudio, 2);
  listener.onsubtitlechange('2000', 'ignored while off', '0');
  assert.equal(lines.length, 0);
  assert.equal(c.selectSubtitle({ kind: 'external', path: '/opt/media/USB/a.srt' }), '');
  listener.onsubtitlechange('2000', '<i>Hola</i>', '0');
  listener.onsubtitlechange('2000', 'bitmap', '1');
  assert.deepEqual(lines.at(-1), ['Hola', 2000]);
  c.selectSubtitle({ kind: 'embedded', index: 5 });
  c.setPlaying(false);
  assert.match(c.selectAudio(c.getTracks().audio[0]), /Resume playback/);
  assert.equal(c.selectSubtitle({ kind: 'off' }), '');
  assert.deepEqual(calls, [['track', 'AUDIO', 2], ['external', '/opt/media/USB/a.srt'], ['silent', false], ['track', 'TEXT', 5], ['silent', false], ['silent', true]]);
});
