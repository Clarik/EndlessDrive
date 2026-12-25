// Running into other vehicles: they are shoved away, and the player's car is held up for a moment.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215, DT = 1 / 60;

// The player's car comes up behind (dir 1) or towards (dir -1) a vehicle and hits it, with the
// gas down all the way.
function runInto(type, { kmh = 50, theirKmh = 0.01, dir = 1, gear = '3', seconds = 4, gap = 12 } = {}) {
  const track = ED.createTrack(SEED, 'country'), traffic = new ED.Traffic(SEED);
  traffic.setTrack(track);
  Object.assign(traffic, { filled: true, spawnWait: Infinity });
  const v = traffic.addVehicle(type, dir, 330, theirKmh), heading = Math.atan(track.roadSlope(v.z)), car = new ED.Car();
  v.speed = theirKmh / 3.6;
  car.ground = track;
  car.placeAt(v.x - Math.sin(heading) * gap, v.z - Math.cos(heading) * gap, heading);
  car.speed = kmh / 3.6;
  car.setGear(gear);
  const run = { car, v, closing: 0, from: null, speeds: [], moved: 0, stalled: false };
  for (let t = 0; t < seconds; t += DT) {
    car.update(DT, { throttle: 1, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road');
    for (const hit of traffic.update(DT, car, null)) {
      run.closing = Math.max(run.closing, hit.closing);
      run.from = run.from || { x: v.x, z: v.z };
    }
    if (!run.from) continue;
    run.speeds.push(car.speed);
    run.moved = Math.max(run.moved, Math.hypot(v.x - run.from.x, v.z - run.from.z));
    run.stalled = run.stalled || car.stalled;
  }
  run.after = s => run.speeds[Math.round(s / DT)];
  return run;
}

test('hitting something standing stops the car like a tree does, but the other one is shoved away', () => {
  for (const [type, atLeast] of [['bike', 10], ['car', 4], ['suv', 1.5], ['bus', 0.3], ['truck', 0.3]]) {
    const run = runInto(type);
    const info = `${type}: after 1.2 s ${run.after(1.2).toFixed(1)} m/s, it moved ${run.moved.toFixed(1)} m`;
    assert.ok(run.closing > 12, 'no hit');
    assert.ok(Math.abs(run.after(1.2)) < 1, 'held up, with the gas down: ' + info);
    assert.ok(run.moved > atLeast, 'shoved away: ' + info);
    assert.ok(run.stalled, 'the engine stalls in 3rd, as at a tree: ' + info);
  }
});

test('the car is held only for a moment, and then drives on in 1st', () => {
  const run = runInto('car', { gear: '1', kmh: 40, seconds: 6 });
  assert.ok(Math.abs(run.after(0.8)) < 1, `${run.after(0.8)} m/s`);
  assert.strictEqual(run.car.heldFor, 0);
  assert.ok(run.speeds.some((v, i) => i > 90 && v > 3), 'it pulls away again');
});

test('a light touch from behind hardly slows the car, a harder one more', () => {
  const nudge = runInto('car', { kmh: 60, theirKmh: 50, gap: 5 }), hit = runInto('car', { kmh: 85, theirKmh: 50 });
  assert.ok(nudge.closing > 0 && nudge.closing < 5 && hit.closing > 6, `${nudge.closing} ${hit.closing}`);
  const lost = (run, kmh) => kmh / 3.6 - Math.min(...run.speeds.slice(0, 60));
  assert.ok(lost(nudge, 60) < 3.5 && lost(hit, 85) > 8, `${lost(nudge, 60)} ${lost(hit, 85)}`);
  assert.strictEqual(nudge.v.state, 'drive', 'and the other driver just carries on');
  assert.ok(hit.after(1) > 3, 'but it is not stopped by something driving the same way');
});

test('thrown back by a truck head-on, the car comes to a stop', () => {
  const run = runInto('truck', { dir: -1, theirKmh: 50, seconds: 5 });
  assert.ok(Math.min(...run.speeds) < -5, 'thrown back');
  assert.ok(Math.abs(run.after(3)) < 0.5, `${run.after(3)} m/s`);
});

test('being put back on the road ends the hold', () => {
  const car = new ED.Car();
  car.speed = 10;
  car.holdUp(12);
  assert.ok(car.heldFor > 0.5);
  car.placeAt(0, 0, 0);
  assert.strictEqual(car.heldFor, 0);
});

test('a vehicle waiting for the crashed player to clear its lane does not vanish', () => {
  const track = ED.createTrack(SEED, 'country'), traffic = new ED.Traffic(SEED), car = new ED.Car();
  car.ground = track;
  traffic.setTrack(track);
  Object.assign(traffic, { filled: true, spawnWait: Infinity });
  car.placeAt(track.roadX(300) - 1.9, 300, Math.atan(track.roadSlope(300)));
  const v = traffic.addVehicle('bike', 1, 285, 50);
  Object.assign(v, { rejoining: true, speed: 0 });
  for (let t = 0; t < 40; t += DT) traffic.update(DT, car, null);
  assert.ok(traffic.vehicles.includes(v) && traffic.stats.givenUp === 0, 'still there, waiting');
});
