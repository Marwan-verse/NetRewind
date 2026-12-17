import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amount, csv, fill, steps, sum, type Query } from '../ui/data.ts';
import { demoQuery, demoAlerts, sampleTime } from '../ui/demo.ts';
const base: Query = { range: 86400, key: 1, slot: null, anchor: null, app: null };
test('byte units and zero values', () => {
  assert.equal(amount(0), '0 B');
  assert.equal(amount(1_220_000), '1.22 MB');
  assert.equal(amount(4_000_000_000), '4 GB');
});
test('unrecorded samples have no duration', () => {
  const s = demoQuery(base, sampleTime);
  s.points.splice(5, 1);
  assert.equal(fill(s)[5].seconds, 0);
});
for (const seconds of Object.keys(steps).map(Number)) {
  test('chart reconciles with rows at ' + seconds + ' seconds', () => {
    const s = demoQuery({ ...base, range: seconds }, sampleTime);
    assert.deepEqual(sum(s.points), sum(s.apps));
    assert.equal(s.points.length, seconds / s.step);
    const p = s.points[2];
    const focused = demoQuery({ ...base, range: seconds, slot: p.time }, sampleTime);
    assert.deepEqual(sum(focused.apps), { down: p.down, up: p.up });
    const one = demoQuery({ ...base, range: seconds, app: s.apps[0].name }, sampleTime);
    assert.equal(sum(one.points).up, s.apps[0].up);
  });
}
test('sample alerts point to large uploads', () => {
  for (const a of demoAlerts) assert.ok(a.bytes > a.threshold * 1e6);
});
test('CSV escapes quotes, formula prefixes and newlines', () => {
  const s = demoQuery(base, sampleTime);
  s.apps[0].name = ' =@data"\nrow';
  assert.ok(csv(s).includes('"\' =@data"" row"'));
});
