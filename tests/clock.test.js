const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

test('a frame lasts as long as the time since the last one, up to a limit', () => {
  assert.ok(Math.abs(ED.frameSeconds(1016, 1000) - 0.016) < 1e-9);
  assert.strictEqual(ED.frameSeconds(9000, 1000), ED.LONGEST_FRAME);
});

test('game time never runs backwards, even if the first frame is older than the start', () => {
  assert.strictEqual(ED.frameSeconds(700, 3000), 0);
  assert.ok(!Object.is(ED.frameSeconds(700, 3000), -0), 'no "-0.00 km" on the dashboard');
  assert.strictEqual(ED.frameSeconds(1000, 1000), 0);
});
