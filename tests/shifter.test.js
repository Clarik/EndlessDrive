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

test('a short flick from neutral reaches every gear', () => {
  const step = ED.SHIFTER_PIXELS_PER_UNIT;        // one gate unit
  assert.strictEqual(shiftTo(-step, -step), '1');
  assert.strictEqual(shiftTo(-step, step), '2');
  assert.strictEqual(shiftTo(0, -step), '3');
  assert.strictEqual(shiftTo(0, step), '4');
  assert.strictEqual(shiftTo(step, -step), '5');
  assert.strictEqual(shiftTo(step, step), 'R');
  assert.ok(step <= 40, 'a whole gear change needs only a few centimetres of mouse');
});

test('the stick stays in its gear, and tapping Shift alone changes nothing', () => {
  const s = new ED.Shifter();
  s.grab();
  flick(s, -40, -40);
  assert.strictEqual(s.release(), '1');
  assert.deepStrictEqual(s.stick, { x: -1, y: 1 });
  s.grab();
  assert.strictEqual(s.release(), '1');
  assert.strictEqual(s.held, false);
});

test('from 1st, pulling straight down goes through neutral into 2nd', () => {
  const s = new ED.Shifter();
  s.grab();
  flick(s, -40, -40);
  s.release();
  s.grab();
  flick(s, 0, 70);
  assert.strictEqual(s.release(), '2');
});

test('from 1st, down to neutral, across and up is 3rd', () => {
  const s = new ED.Shifter();
  s.placeAt('1');
  s.grab();
  flick(s, 0, 30);         // out of 1st, onto the neutral rail
  flick(s, 30, 0);         // across to the middle column
  flick(s, 0, -40);        // up into 3rd
  assert.strictEqual(s.release(), '3');
});

test('from 2nd, a sideways move does nothing until the stick is pulled out of gear', () => {
  const s = new ED.Shifter();
  s.placeAt('2');
  s.grab();
  flick(s, 60, 0);
  assert.strictEqual(s.release(), '2');
});

test('placeAt puts the stick in a slot, or the middle for neutral', () => {
  const s = new ED.Shifter();
  s.placeAt('R');
  assert.deepStrictEqual(s.stick, { x: 1, y: -1 });
  s.placeAt('N');
  assert.deepStrictEqual(s.stick, { x: 0, y: 0 });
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

test('small mouse moves with Shift held keep the gear', () => {
  for (const gear of ['1', '2', '3', '4', '5', 'R']) {
    const s = new ED.Shifter();
    s.placeAt(gear);
    s.grab();
    // A shaky hand: up to 10 px in every direction, back and forth.
    for (let i = 0; i < 200; i++) s.move(Math.sin(i * 1.7) * 10, Math.cos(i * 1.3) * 10);
    flick(s, 0, -s.stick.y * 12);           // and one small pull towards neutral
    assert.strictEqual(s.release(), gear, `wobble knocked ${gear} out of gear`);
    const slot = ED.GATE.find(g => g.gear === gear);
    assert.deepStrictEqual(s.stick, { x: slot.x, y: slot.y }, 'the stick springs back into its slot');
  }
});

test('the stick leaves its gear only after a pull of more than half way to neutral', () => {
  const step = ED.SHIFTER_PIXELS_PER_UNIT;
  const pulled = px => {
    const s = new ED.Shifter();
    s.placeAt('3');
    s.grab();
    flick(s, 0, px);
    return s.release();
  };
  assert.strictEqual(pulled(step * 0.45), '3');
  assert.strictEqual(pulled(step * 0.75), 'N');   // a deliberate pull out, left on the rail
  assert.strictEqual(pulled(step * 2), '4');      // a full move changes gear
});

test('neutral only comes from a deliberate move out of gear', () => {
  const s = new ED.Shifter();
  s.placeAt('2');
  for (let i = 0; i < 50; i++) {               // many short Shift presses with small moves
    s.grab();
    flick(s, (i % 3 - 1) * 8, (i % 2 ? -1 : 1) * 10);
    assert.strictEqual(s.release(), '2');
  }
  s.grab();
  flick(s, 0, -25);                             // pulled up out of 2nd onto the rail
  assert.strictEqual(s.release(), 'N');
});
