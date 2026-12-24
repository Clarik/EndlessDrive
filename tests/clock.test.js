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

const slowAfter = (watch, ms, seconds) => { for (let t = 0; t < seconds * 1000; t += ms) if (watch.tooSlow(ms)) return t / 1000; return null; };

test('a computer that draws under 30 frames a second for a while is noticed', () => {
  const at = slowAfter(new ED.FrameRateWatch(), 50, 20);
  assert.ok(at > 5 && at < 9, `after ${at} s`);
  assert.ok(slowAfter(new ED.FrameRateWatch(), 700, 20) < 12, 'even when every frame is as long as a pause');
  assert.strictEqual(slowAfter(new ED.FrameRateWatch(), 1000 / 60, 60), null, '60 a second is fine');
  assert.strictEqual(slowAfter(new ED.FrameRateWatch(), 1000 / 31, 60), null, 'and so is just over 30');
});

test('loading, a hidden tab or one hiccup do not count as slow', () => {
  const watch = new ED.FrameRateWatch();
  assert.strictEqual(slowAfter(watch, 300, 2.5), null, 'slow while loading');
  for (let i = 0; i < 40; i++) {
    assert.strictEqual(slowAfter(watch, 1000 / 60, 3), null);
    assert.ok(!watch.tooSlow(60000), 'back from another tab');
    assert.ok(!watch.tooSlow(120), 'a hiccup');
    assert.ok(!watch.tooSlow(-5));
  }
});
