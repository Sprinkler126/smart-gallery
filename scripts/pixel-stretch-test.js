import assert from 'node:assert/strict';
import test from 'node:test';
import { editRects, generateRects, sampleRegion, scaleRect } from '../components/pixelStretch/layout.ts';

test('horizontal streaks repeat exactly the selected column, including for odd widths', () => {
  const { source, target } = sampleRegion(101, 200, 'left', 35, 1, true);
  assert.deepEqual(source, { x: 35, y: 0, w: 1, h: 200 });
  assert.deepEqual(target, { x: 0, y: 0, w: 101, h: 200 });
});

test('each side starts at the sample and leaves the other side untouched', () => {
  for (const [edge, expected] of Object.entries({
    left: [0, 0, 26, 201], right: [25, 0, 76, 201],
    top: [0, 0, 101, 51], bottom: [0, 50, 101, 151],
  })) {
    const { source, target } = sampleRegion(101, 201, edge, 25, 1, false);
    assert.deepEqual([target.x, target.y, target.w, target.h], expected);
    assert.equal(source.x, edge === 'left' || edge === 'right' ? 25 : 0);
    assert.equal(source.y, edge === 'top' || edge === 'bottom' ? 50 : 0);
    for (const pos of [0, 100]) {
      const { source: s, target: t } = sampleRegion(5, 3, edge, pos, 80, false);
      assert.deepEqual(s, t);
    }
  }
});

function checkTiling(rects, width, height) {
  const covered = new Uint8Array(width * height);
  for (const { x, y, w, h } of rects) {
    assert.ok(x >= 0 && x + w <= width && y >= 0 && y + h <= height && w >= 1 && h >= 1);
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) covered[j * width + i]++;
    }
  }
  assert.ok(covered.every(n => n === 1));
}

test('seeded blocks tile the image before and after user edits', () => {
  const rects = generateRects(213, 301, 38, 'sample', true);
  assert.deepEqual(rects, generateRects(213, 301, 38, 'sample', true));
  assert.ok(rects.every(r => ['left', 'right'].includes(r.edge)));
  checkTiling(rects, 213, 301);
  const split = editRects(rects, new Set(['0']), 'split');
  assert.equal(split.length, rects.length + 1);
  checkTiling(split, 213, 301);
  const merged = editRects(split, new Set(['0-0', '0-1']), 'merge');
  assert.equal(merged.length, rects.length);
  checkTiling(merged, 213, 301);
});

test('irregular selections preserve gaps when grouped', () => {
  const rects = [0, 1, 2].map(x => ({ x, y: 0, w: 1, h: 1, edge: 'left', enabled: true, id: String(x) }));
  const grouped = editRects(rects, new Set(['0', '2']), 'merge');
  assert.ok(grouped[0].groupId);
  assert.equal(grouped[2].groupId, grouped[0].groupId);
  assert.equal(grouped[1].groupId, undefined);
  checkTiling(grouped, 3, 1);
});

test('non-integer preview to original scaling preserves shared block edges', () => {
  const rects = generateRects(211, 309, 26, 'full-size', true);
  checkTiling(rects.map(rect => scaleRect(rect, 831 / 211, 1218 / 309)), 831, 1218);
});
