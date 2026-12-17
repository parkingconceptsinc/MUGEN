import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchIndex, normalizeSearch, readingFraction, readingState, resumableVideos, searchLibrary } from '../src/discovery.ts';

const track = (id, fields = {}) => ({ id, title:id, name:id+'.wav', artist:'', album:'', genre:'', path:id+'.wav', kind:'audio', addedAt:0, ...fields });
const book = (id, fields = {}) => ({ id, title:id, name:id+'.epub', path:id+'.epub', shelf:'books', format:'epub', ...fields });
test('search spans songs, video, books, comics and playlists with accent-insensitive multi-word matching', () => {
  const index = createSearchIndex([track('song', { title:'Café del Mar', artist:'José González' }), track('film',{kind:'video', title:'Ocean film'})],
    [book('novel',{author:'Úrsula Le Guin', title:'Earthsea'}), book('comic',{shelf:'comics',title:'Ocean frames'})], [{id:'playlist',name:'Ocean nights',trackIds:['song']}]);
  assert.equal(normalizeSearch('  CAFÉ '), 'cafe');
  assert.equal(searchLibrary(index,'gonzalez cafe').items[0].id, 'song');
  assert.equal(searchLibrary(index,'ursula').items[0].id,'novel');
  assert.deepEqual(searchLibrary(index,'ocean').items.map(x=>x.category).sort(), ['Comics','Playlists','Videos']);
  assert.deepEqual(searchLibrary(index,'ocean','Videos').items.map(x=>x.id), ['film']);
});
test('search prioritizes exact titles, keeps totals and bounds rendered results', () => {
  const index = createSearchIndex(Array.from({length:100},(_,i)=>track('item'+i,{title:i===99?'Night':'Night '+i})),[],[]);
  const result = searchLibrary(index,'night');
  assert.equal(result.total,100); assert.equal(result.items.length,60); assert.equal(result.items[0].id,'item99');
  assert.equal(searchLibrary(index,'   ').total,0);
});
test('continue watching excludes finished, invalid and audio entries without changing the library', () => {
  const tracks=[track('a'),track('b',{kind:'video',duration:100}),track('c',{kind:'video',duration:100}),track('d',{kind:'video'}),track('e',{kind:'video'})];
  const before=JSON.stringify(tracks);
  const result=resumableVideos(tracks,{a:30,b:20,c:96,d:40,e:Infinity},{b:2,d:8});
  assert.deepEqual(result.map(x=>x.id),['d','b']); assert.equal(JSON.stringify(tracks),before);
});
test('reading progress respects EPUB synthetic locations, completion and malformed values', () => {
  assert.equal(readingFraction({page:499,pages:1000}),499/999);
  assert.equal(readingFraction({page:999,pages:1000}),1);
  assert.equal(readingFraction({page:9000,pages:12}),1);
  assert.equal(readingFraction({page:NaN,pages:12}),0);
  assert.equal(readingFraction({page:1,pages:1}),0);
  assert.equal(readingFraction(undefined),0);
});
test('reading filters classify malformed progress safely and preserve single-page completion', () => {
  assert.equal(readingState({page:NaN,pages:10}),'unread'); assert.equal(readingState({page:0,pages:0}),'unread');
  assert.equal(readingState({page:0,pages:1}),'finished'); assert.equal(readingState({page:5,pages:10}),'reading');
  assert.equal(readingState({page:99,pages:10}),'finished'); assert.equal(readingState(undefined),'unread');
});
