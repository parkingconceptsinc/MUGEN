import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMedia, isVideo, playbackSources, describePlaybackError } from '../tizen/src/media.js';

test('Samsung USB containers are recognised case-insensitively', () => {
  for (const name of ['a.mp4', 'b.MKV', 'c.avi', 'd.wmv', 'e.ts', 'f.m2ts', 'g.vob', 'h.3gp', 'i.flv', 'j.mpg', 'k.webm']) assert.ok(isVideo(name), name);
  for (const name of ['a.mp3', 'b.flac', 'c.opus', 'd.aiff', 'e.ac3']) { assert.ok(isMedia(name), name); assert.equal(isVideo(name), false, name); }
  assert.equal(isMedia('._clip.mp4'), false);
  assert.equal(isMedia('cover.jpg'), false);
});
test('playback tries the file URI, then a converted virtual path, then the stored path', () => {
  assert.deepEqual(playbackSources({ uri: 'file:///opt/media/USB/a.mp4', path: 'removable_sda1/a.mp4' }), ['file:///opt/media/USB/a.mp4', 'removable_sda1/a.mp4']);
  const fs = { toURI: path => 'file:///opt/media/USB/' + path.split('/').pop() };
  assert.deepEqual(playbackSources({ path: 'removable_sda1/b.mp4' }, fs), ['file:///opt/media/USB/b.mp4', 'removable_sda1/b.mp4']);
  assert.deepEqual(playbackSources({ path: '/opt/media/USB/c.mp4' }, fs), ['/opt/media/USB/c.mp4']);
  assert.deepEqual(playbackSources({ path: 'removable_sda1/d.mp4' }, { toURI() { throw Error('no'); } }), ['removable_sda1/d.mp4']);
});
test('AVPlay error names become viewer-facing explanations', () => {
  assert.match(describePlaybackError('PLAYER_ERROR_NOT_SUPPORTED_FILE'), /not supported/);
  assert.match(describePlaybackError('PLAYER_ERROR_INVALID_URI'), /could not be found/);
  assert.match(describePlaybackError(), /Playback failed/);
});
