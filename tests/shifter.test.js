const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

// Moves the stick in small mouse steps, like a real drag.
function drag(shifter, dxPx, dyPx, steps = 20) {
  for (let i = 0; i < steps; i++) shifter.move(dxPx / steps, dyPx / steps);
}

test('starts in neutral', () => {
  const s = new ED.Shifter();
  s.grab();
  assert.strictEqual(s.release(), 'N');
});

test('left then up puts it in 1st; down from there is 2nd', () => {
  const s = new ED.Shifter();
  s.grab();
  drag(s, -50, 0);
  drag(s, 0, -50);       // screen up
  assert.strictEqual(s.release(), '1');
  s.grab();
  drag(s, 0, 100);
  assert.strictEqual(s.release(), '2');
});

test('straight up from neutral is 3rd, right and down is reverse', () => {
  const s = new ED.Shifter();
  s.grab();
  drag(s, 0, -50);
  assert.strictEqual(s.release(), '3');
  s.grab();
  drag(s, 0, 50);        // back to neutral
  drag(s, 50, 0);
  drag(s, 0, 50);
  assert.strictEqual(s.release(), 'R');
});

test('the stick cannot move sideways while in a gear', () => {
  const s = new ED.Shifter();
  s.grab();
  drag(s, 0, -50);       // 3rd
  drag(s, 60, 0);        // tries to slide across to 5th
  assert.strictEqual(s.release(), '3');
});

test('a diagonal move from neutral finds the gear', () => {
  const s = new ED.Shifter();
  s.grab();
  drag(s, -80, -80);
  assert.strictEqual(s.release(), '1');
});

test('letting go half way leaves the car in neutral', () => {
  const s = new ED.Shifter();
  s.grab();
  drag(s, 0, -20);
  assert.strictEqual(s.release(), 'N');
});

test('mouse movement does nothing unless Shift is held', () => {
  const s = new ED.Shifter();
  drag(s, -50, -50);
  assert.deepStrictEqual(s.stick, { x: 0, y: 0 });
});
