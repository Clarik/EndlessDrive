const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

// Moves the stick in small mouse steps, like a real flick.
function flick(shifter, dxPx, dyPx, steps = 10) {
  for (let i = 0; i < steps; i++) shifter.move(dxPx / steps, dyPx / steps);
}

function shiftTo(dxPx, dyPx) {
  const s = new ED.Shifter();
  s.grab();
  flick(s, dxPx, dyPx);
  return s.release();
}

test('starts in neutral', () => {
  assert.strictEqual(shiftTo(0, 0), 'N');
});

test('a short flick from the middle reaches every gear', () => {
  const step = ED.SHIFTER_PIXELS_PER_UNIT;        // one gate unit
  assert.strictEqual(shiftTo(-step, -step), '1');
  assert.strictEqual(shiftTo(-step, step), '2');
  assert.strictEqual(shiftTo(0, -step), '3');
  assert.strictEqual(shiftTo(0, step), '4');
  assert.strictEqual(shiftTo(step, -step), '5');
  assert.strictEqual(shiftTo(step, step), 'R');
  assert.ok(step <= 40, 'a whole gear change needs only a few centimetres of mouse');
});

test('after a gear change the stick is back in the middle', () => {
  const s = new ED.Shifter();
  s.grab();
  flick(s, -40, -40);
  assert.strictEqual(s.release(), '1');
  assert.deepStrictEqual(s.stick, { x: 0, y: 0 });
  assert.strictEqual(s.held, false);
  s.grab();
  flick(s, -40, 40);       // 1st to 2nd is the same short flick down-left from the middle
  assert.strictEqual(s.release(), '2');
});

test('pushing further than needed does not slide into another gear', () => {
  assert.strictEqual(shiftTo(10, -300), '3');     // slightly crooked, long push up
  assert.strictEqual(shiftTo(-500, -500), '1');   // a big overshoot is clamped to the gate
});

test('once in a gear the stick cannot slide sideways', () => {
  const s = new ED.Shifter();
  s.grab();
  flick(s, 0, -40);        // 3rd
  flick(s, 80, 0);         // tries to slide across to 5th
  assert.strictEqual(s.release(), '3');
});

test('pulling back to the rail lets you pick another gear in the same move', () => {
  const s = new ED.Shifter();
  s.grab();
  flick(s, 0, -40);        // 3rd
  flick(s, 0, 40);         // back to neutral
  flick(s, 40, 0);
  flick(s, 0, 40);
  assert.strictEqual(s.release(), 'R');
});

test('letting go half way leaves the car in neutral', () => {
  assert.strictEqual(shiftTo(0, -15), 'N');
});

test('mouse movement does nothing unless Shift is held', () => {
  const s = new ED.Shifter();
  flick(s, -50, -50);
  assert.deepStrictEqual(s.stick, { x: 0, y: 0 });
});
