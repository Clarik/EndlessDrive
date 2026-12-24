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

const DT = 1 / 60;

// Drives flat out along a straight road for `seconds`.
// Manual: a good driver shifts near the redline, with the clutch in for 0.25 s.
// Automatic: put in D and left to it.
function flatOut(automatic, seconds) {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  if (automatic) { box.toggleAutomatic(); box.step(1); } else box.choose('1');
  let clutchIn = 0, zeroTo100 = null;
  for (let t = 0; t < seconds; t += DT) {
    if (!automatic && clutchIn <= 0 && car.rpm >= 6300 && car.gear !== '5') {
      box.step(1);
      clutchIn = 0.25;
    }
    const throttle = box.update(DT, 1);
    car.update(DT, { throttle, brake: 0, handbrake: false, wheelAngle: 0, shifting: clutchIn > 0 || box.shifting }, 'road');
    clutchIn -= DT;
    if (zeroTo100 === null && car.speedKmh >= 100) zeroTo100 = t;
  }
  return { top: car.speedKmh, zeroTo100, car, box };
}

test('manual beats automatic: quicker to 100 km/h and a higher top speed', () => {
  const manual = flatOut(false, 150);
  const auto = flatOut(true, 150);
  assert.ok(!manual.car.stalled && !auto.car.stalled);
  assert.strictEqual(auto.car.gear, '5');
  assert.ok(manual.zeroTo100 < auto.zeroTo100, `0-100: manual ${manual.zeroTo100.toFixed(1)} s, auto ${auto.zeroTo100.toFixed(1)} s`);
  const ratio = auto.top / manual.top;
  assert.ok(ratio > 0.85 && ratio < 0.95, `top: manual ${manual.top.toFixed(0)}, auto ${auto.top.toFixed(0)} km/h`);
});

test('the automatic shifts up early and pauses on every shift', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.toggleAutomatic();
  box.choose('1');                                   // any forward gear on the stick is D
  assert.strictEqual(box.selector, 'D');
  let shiftedAt = null;
  for (let t = 0; t < 10 && shiftedAt === null; t += DT) {
    car.update(DT, { throttle: box.update(DT, 1), brake: 0, handbrake: false, wheelAngle: 0, shifting: box.shifting }, 'road');
    if (box.shifting) shiftedAt = car.rpm;
  }
  assert.ok(shiftedAt < ED.REDLINE_RPM * 0.75, `shifted at ${shiftedAt}`);
  let pause = 0;
  while (box.shifting) { box.update(DT, 1); pause += DT; }
  assert.ok(Math.abs(pause - ED.AUTO_SHIFT_TIME) < 0.05);
  assert.strictEqual(car.gear, '2');
  assert.strictEqual(box.label, 'D2');
});

test('the automatic kicks down, but only after a delay', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.toggleAutomatic();
  box.choose('1');
  car.setGear('4');
  car.speed = 12;                                    // 43 km/h in 4th: about 1700 rpm
  let waited = 0;
  while (car.gear === '4' && waited < 5) {
    car.update(DT, { throttle: box.update(DT, 1), brake: 0, handbrake: false, wheelAngle: 0, shifting: box.shifting }, 'road');
    waited += DT;
  }
  assert.strictEqual(car.gear, '3');
  assert.ok(waited >= ED.AUTO_KICKDOWN_DELAY, `kicked down after ${waited.toFixed(2)} s`);
});

test('the automatic brakes to a stop without stalling and is ready in 1st', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.toggleAutomatic();
  car.speed = 30;
  box.choose('5');
  assert.strictEqual(car.gear, '5', 'picks the top gear that suits 108 km/h');
  for (let t = 0; t < 12; t += DT) {
    car.update(DT, { throttle: box.update(DT, 0), brake: 1, handbrake: false, wheelAngle: 0, shifting: box.shifting }, 'road');
  }
  assert.strictEqual(car.speed, 0);
  assert.ok(!car.stalled);
  assert.strictEqual(car.gear, '1');
});

test('the automatic restarts the engine itself after a stall', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.toggleAutomatic();
  box.step(1);
  car.setGear('3');
  car.stall();
  box.update(DT, 0);
  assert.ok(!car.stalled);
  assert.strictEqual(car.gear, '1');
});

test('automatic: E and Q step through R, N and D', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.toggleAutomatic();
  assert.strictEqual(box.label, 'N');
  box.step(1);
  assert.strictEqual(box.label, 'D1');
  box.step(1);
  assert.strictEqual(box.selector, 'D');
  box.step(-1); box.step(-1);
  assert.strictEqual(car.gear, 'R');
  assert.strictEqual(box.label, 'R');
});

test('switching gearbox keeps the car in gear, and manual is the default', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  assert.strictEqual(box.automatic, false);
  box.choose('3');
  box.toggleAutomatic();
  assert.strictEqual(box.selector, 'D');
  assert.strictEqual(car.gear, '3');
  box.toggleAutomatic();
  assert.strictEqual(box.name, 'Manual');
  assert.strictEqual(car.gear, '3');
});

test('the manual gearbox never limits the throttle', () => {
  const car = new ED.Car();
  const box = new ED.Gearbox(car);
  box.choose('5');
  car.rpm = 6000;
  assert.strictEqual(box.update(DT, 1), 1);
});

test('automatic: choosing D while still rolling backwards pulls away in 1st without stalling', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const car = new ED.Car(ED.VEHICLES[id]), box = new ED.Gearbox(car);
    box.toggleAutomatic();
    box.select('R');
    car.speed = -10;
    box.select('D');
    assert.strictEqual(car.gear, '1');
    for (let t = 0; t < 40 && car.speed < 3; t += 1 / 60) {
      const throttle = box.update(1 / 60, 1);
      car.update(1 / 60, { throttle, brake: 0, handbrake: false, wheelAngle: 0, shifting: box.shifting }, 'road');
      assert.ok(!car.stalled, `${id} stalled at ${car.speed.toFixed(1)} m/s`);
    }
    assert.ok(car.speed >= 3, `${id} never got going`);
  }
});
