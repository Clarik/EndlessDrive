const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

test('dragging right turns the wheel right, up to full lock', () => {
  const wheel = new ED.SteeringWheel();
  wheel.grab();
  wheel.drag(100);
  assert.ok(wheel.angle > 0);
  wheel.drag(5000);
  assert.strictEqual(wheel.angle, ED.MAX_WHEEL_ANGLE);
  wheel.drag(-10);                       // turning back responds at once, even past lock
  assert.ok(wheel.angle < ED.MAX_WHEEL_ANGLE);
});

test('dragging without holding the button does nothing', () => {
  const wheel = new ED.SteeringWheel();
  wheel.drag(200);
  assert.strictEqual(wheel.angle, 0);
});

test('a held wheel stays where it is', () => {
  const wheel = new ED.SteeringWheel();
  wheel.grab();
  wheel.drag(-120);
  const angle = wheel.angle;
  for (let i = 0; i < 100; i++) wheel.update(1 / 60);
  assert.strictEqual(wheel.angle, angle);
});

test('let go, and the wheel takes its time to come back to centre', () => {
  const wheel = new ED.SteeringWheel();
  wheel.grab();
  wheel.drag(300);
  const start = wheel.angle;
  wheel.release();
  const step = dt => { for (let t = 0; t < dt; t += 1 / 60) wheel.update(1 / 60); };
  step(0.3);
  assert.ok(wheel.angle > start * 0.5, 'not back after 0.3 s');
  step(0.7);
  assert.ok(wheel.angle > 0 && wheel.angle < start * 0.4, 'well on its way after 1 s');
  step(4);
  assert.strictEqual(wheel.angle, 0, 'centred after 5 s');
});

test('holding D turns the wheel right steadily, up to full lock', () => {
  const wheel = new ED.SteeringWheel();
  wheel.steerWithKeys(1, 0.2);
  assert.ok(wheel.angle > 50 && wheel.angle < ED.MAX_WHEEL_ANGLE, `after 0.2 s: ${wheel.angle}`);
  for (let i = 0; i < 120; i++) wheel.steerWithKeys(1, 1 / 60);
  assert.strictEqual(wheel.angle, ED.MAX_WHEEL_ANGLE);
});

test('A turns left, and turns back quicker than it turns away', () => {
  const wheel = new ED.SteeringWheel();
  wheel.steerWithKeys(-1, 0.1);
  const away = -wheel.angle;
  assert.ok(away > 0);
  wheel.steerWithKeys(1, 0.05);
  assert.ok(wheel.angle >= 0, 'half the time is enough to come back');
});

test('let go of the key and the wheel eases back to centre', () => {
  const wheel = new ED.SteeringWheel();
  for (let i = 0; i < 30; i++) wheel.steerWithKeys(1, 1 / 60);
  const start = wheel.angle;
  for (let i = 0; i < 30; i++) { wheel.steerWithKeys(0, 1 / 60); wheel.update(1 / 60); }
  assert.ok(wheel.angle > 0 && wheel.angle < start, 'on its way back after 0.5 s');
  for (let i = 0; i < 300; i++) { wheel.steerWithKeys(0, 1 / 60); wheel.update(1 / 60); }
  assert.strictEqual(wheel.angle, 0);
});
