import test from 'node:test';
import assert from 'node:assert/strict';
import { directionForKey } from './remote.js';
import { nextFocus } from '../tizen/src/focus.js';
test('maps common TV browser arrows and legacy keycodes', () => {
  assert.equal(directionForKey({key:'ArrowRight'}),'RIGHT');
  assert.equal(directionForKey({key:'Up'}),'UP');
  assert.equal(directionForKey({keyCode:37}),'LEFT');
  assert.equal(directionForKey({key:'Enter', keyCode:13}),null);
});
test('focus stays on the same row/column and never wraps', () => {
  const r=(left,top)=>({left,top,right:left+20,bottom:top+20});
  const rects=[r(0,0),r(50,0),r(0,50),r(50,50)];
  assert.equal(nextFocus(rects,0,'RIGHT'),1);
  assert.equal(nextFocus(rects,0,'DOWN'),2);
  assert.equal(nextFocus(rects,1,'RIGHT'),1);
  assert.equal(nextFocus(rects,3,'UP'),1);
});
