const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

test('E and Q step through R, N and 1 to 5, stopping at the ends', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  const seen = [];
  for (let i = 0; i < 7; i++) { box.step(1); seen.push(car.gear); }
  assert.deepStrictEqual(seen, ['1', '2', '3', '4', '5', '5', '5']);
  for (let i = 0; i < 6; i++) box.step(-1);
  assert.strictEqual(car.gear, 'R');
  box.step(-1);
  assert.strictEqual(car.gear, 'R');
});

test('stepping down to 1st after a stall restarts the engine', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.choose('3');
  car.stall();
  box.step(-1);
  assert.ok(car.stalled, 'still stalled in 2nd');
  box.step(-1);
  assert.ok(!car.stalled);
  assert.strictEqual(car.gear, '1');
});
