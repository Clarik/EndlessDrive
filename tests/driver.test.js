// How the drivers in the traffic use the gas and the brake (driver.js), alone and on the road.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215, DT = 1 / 60;

test('a driver pulls away briskly, settles at the speed it likes, and stops behind something standing', () => {
  assert.ok(ED.driverAccel(0, 20, 2.5) > 2.4);
  assert.ok(Math.abs(ED.driverAccel(20, 20, 2.5)) < 1e-9);
  assert.ok(ED.driverAccel(25, 20, 2.5) < 0, 'too fast: eases off');
  for (const start of [5, 15, 30, 40]) {
    let speed = start, gap = 150, hardest = 0;
    for (let t = 0; t < 60; t += DT) {
      const a = ED.driverAccel(speed, start, 2.5, { gap, speed: 0 });
      hardest = Math.min(hardest, a);
      speed = Math.max(0, speed + a * DT);
      gap -= speed * DT;
    }
    assert.ok(gap > 2 && gap < 8 && speed < 0.3, `from ${start} m/s it stopped ${gap.toFixed(1)} m away`);
    if (start <= 30) assert.ok(hardest > -5, `from ${start} m/s it braked at ${hardest.toFixed(1)} m/s^2, seen 150 m ahead`);
  }
});

test('a driver brakes hard only when something turns up suddenly, and harder for what comes closer', () => {
  assert.ok(ED.driverAccel(15, 15, 2.5, { gap: 100, speed: 0 }) > -2, 'far away: gently');
  assert.ok(ED.driverAccel(15, 15, 2.5, { gap: 12, speed: 0 }) <= -8, 'close: as hard as it can');
  const at = speed => ED.driverAccel(15, 15, 2.5, { gap: 60, speed });
  assert.ok(at(-10) < at(0) && at(0) < at(10));
});

test('the less room there is to pass something, the slower a driver goes', () => {
  assert.strictEqual(ED.passingSpeed(20, 2, 0), Infinity);
  assert.ok(ED.passingSpeed(20, 1, 0) < 20 && ED.passingSpeed(20, 0.2, 0) < ED.passingSpeed(20, 1, 0));
  assert.ok(ED.passingSpeed(20, 0, 0) > 8, 'it slows down, it does not stop');
  assert.ok(ED.passingSpeed(20, 0.2, 60) > 18, 'and not before it has to');
});

// One vehicle driving along the Normal road towards the player's car, which stands `side`
// metres left (+) or right (-) of the road's middle at z = 300.
function towardsParked(side, { type = 'car', kmh = 70, seconds = 30 } = {}) {
  const track = ED.createTrack(SEED, 'country'), traffic = new ED.Traffic(SEED);
  traffic.setTrack(track);
  Object.assign(traffic, { filled: true, spawnWait: Infinity });
  const v = traffic.addVehicle(type, 1, 170, kmh);
  const s = track.roadSlope(300), n = 1 / Math.sqrt(1 + s * s), parked = new ED.Car();
  parked.ground = track;
  parked.placeAt(track.roadX(300) + side * n, 300 - side * s * n, Math.atan(s));
  const run = { v, traffic, parked, start: v.speed, slowest: Infinity, hardest: 0, lights: false, passed: false };
  run.step = () => {
    const before = v.speed;
    traffic.update(DT, parked, null);
    run.hardest = Math.max(run.hardest, (before - v.speed) / DT);
    run.lights = run.lights || v.braking;
    if (v.z < 310) run.slowest = Math.min(run.slowest, v.speed);
    else run.passed = true;
  };
  for (let t = 0; t < seconds; t += DT) run.step();
  return run;
}

test('traffic stops calmly behind a car standing in its lane, and drives on when the lane is clear', () => {
  for (const type of ED.VEHICLE_ORDER) {
    const run = towardsParked(-1.9, { type, kmh: 60, seconds: 60 }), { v, traffic, parked } = run;
    const gap = Math.hypot(v.x - parked.x, v.z - parked.z) - ED.vehicleHalfLength(v.spec) - ED.vehicleHalfLength(parked.spec);
    const info = `${type}: gap ${gap.toFixed(1)} m, hardest ${run.hardest.toFixed(1)} m/s^2`;
    assert.strictEqual(traffic.stats.bumps, 0, info);
    assert.ok(v.speed < 0.2 && gap > 2 && gap < 9, info);
    assert.ok(run.hardest < 4.5, 'no emergency stop for something seen in good time: ' + info);
    assert.ok(run.lights && v.braking, 'brake lights on');
    parked.placeAt(parked.x + 60, parked.z, 0);
    const z = v.z;
    for (let t = 0; t < 20; t += DT) run.step();
    assert.ok(v.z > z + 50, 'drives on: ' + info);
  }
});

test('traffic slows down a little to pass a car standing close beside its lane, and not for one well clear', () => {
  const close = towardsParked(-4.6), clear = towardsParked(-9);      // on the edge of the road; out in the field
  assert.ok(close.passed && clear.passed);
  assert.strictEqual(close.traffic.stats.bumps, 0);
  assert.ok(close.slowest < 0.85 * close.start && close.slowest > 0.4 * close.start, `${close.start} -> ${close.slowest}`);
  assert.ok(clear.slowest > 0.97 * clear.start, `${clear.start} -> ${clear.slowest}`);
  assert.ok(close.hardest < 4.5, `braked at ${close.hardest} m/s^2`);
});
