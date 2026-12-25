// The traffic on the Runway: no lanes, each driver picks its own line and goes round what is in its way.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215, DT = 1 / 60;
const track = ED.createTrack(SEED, 'runway');

function playerAt(x, z = 0, heading = 0) {
  const car = new ED.Car();
  car.ground = track;
  car.placeAt(x, z, heading);
  return car;
}
// The runway without any traffic of its own.
function emptyRunway(seed = 1) {
  const traffic = new ED.Traffic(seed);
  traffic.setTrack(track);
  Object.assign(traffic, { filled: true, spawnWait: Infinity });
  traffic.boulders.around = () => {};           // no boulders either
  return traffic;
}
const gapBetween = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) - ED.vehicleHalfLength(a.spec) - ED.vehicleHalfLength(b.spec);

for (const [seed, kmh] of [[1, 60], [2, 0], [3, 90]]) {
  test(`the runway is full of vehicles that weave about and never touch each other (seed ${seed}, ${kmh} km/h)`, () => {
    const traffic = new ED.Traffic(seed), car = playerAt(-60);          // watching from beside the runway
    traffic.setTrack(track);
    let count = 0, frames = 0, moves = 0;
    const lines = new Map(), types = new Set(), ahead = new Map();
    let overtakes = 0;
    for (let t = 0; t < 200; t += DT) {
      car.z += kmh / 3.6 * DT;
      traffic.update(DT, car, null);
      frames++;
      count += traffic.vehicles.length;
      for (const v of traffic.vehicles) {
        types.add(v.spec.id);
        if (lines.has(v) && Math.abs(lines.get(v) - v.line) > 1) moves++;
        lines.set(v, v.line);
        const right = -v.dir * v.x;                                      // metres to its own right of the middle
        assert.ok(right > v.spec.halfWidth && right + v.spec.halfWidth < track.roadHalfWidth, `${v.spec.id} at ${v.x.toFixed(1)} going ${v.dir}`);
        assert.ok(Math.cos(v.heading) * v.dir > 0.8, 'it faces the way it goes');
      }
      if (frames % 10) continue;
      for (const a of traffic.vehicles) {
        for (const b of traffic.vehicles) {
          if (a === b || a.dir !== b.dir) continue;
          const pair = a.id + ',' + b.id, now = (a.z - b.z) * a.dir > 0;
          if (ahead.get(pair) === false && now) overtakes++;
          ahead.set(pair, now);
        }
      }
    }
    const info = JSON.stringify({ average: count / frames, moves, overtakes, ...traffic.stats });
    assert.strictEqual(traffic.stats.bumps, 0, 'they bumped: ' + info);
    assert.strictEqual(traffic.stats.givenUp, 0, info);
    assert.ok(count / frames > 11 && count / frames <= 18, 'how many at a time: ' + info);
    assert.ok(moves > 150, 'they hardly change line: ' + info);
    assert.strictEqual(types.size, 5);
    assert.ok(overtakes > 25, 'they hardly overtake: ' + info);
  });
}

test('drivers go round a car standing in their way, slowing down a little, without touching it', () => {
  for (const type of ED.VEHICLE_ORDER) {
    const traffic = emptyRunway(), car = playerAt(-10), v = traffic.addVehicle(type, 1, -150, 70, -10);
    v.wishFor = Infinity;
    let slowest = Infinity, closest = Infinity;
    for (let t = 0; t < 25; t += DT) {
      assert.strictEqual(traffic.update(DT, car, null).length, 0, type + ' hit it');
      slowest = Math.min(slowest, v.speed);
      if (Math.abs(v.z) < 4) closest = Math.min(closest, Math.abs(v.x - car.x) - v.spec.halfWidth - car.spec.halfWidth);
      if (v.z > 60) break;
    }
    assert.ok(v.z > 60, `${type} got no further than ${v.z.toFixed(0)}`);
    assert.ok(closest > 0.4, `${type} passed ${closest.toFixed(2)} m away`);
    assert.ok(slowest > 0.4 * v.cruise, `${type} slowed down to ${(slowest * 3.6).toFixed(0)} km/h`);
  }
});

test('with every way blocked they stop, and drive on when it is free', () => {
  const traffic = emptyRunway(), car = playerAt(-60);
  const wall = [];
  for (const x of [-20, -16.4, -12.8, -9.2, -5.6, -2]) {
    const parked = traffic.addVehicle('car', 1, 0, 0.01, x);
    Object.assign(parked, { speed: 0, cruise: 0, wishFor: Infinity });
    wall.push(parked);
  }
  const v = traffic.addVehicle('suv', 1, -120, 80, -11);
  for (let t = 0; t < 20; t += DT) traffic.update(DT, car, null);
  assert.strictEqual(traffic.stats.bumps, 0);
  assert.ok(v.speed < 0.3 && v.z < 0, `going ${v.speed.toFixed(1)} m/s at ${v.z.toFixed(0)}`);
  assert.ok(Math.min(...wall.map(p => gapBetween(v, p))) > 1.5);
  assert.ok(v.braking, 'brake lights on');
  traffic.vehicles = [v];
  for (let t = 0; t < 10; t += DT) traffic.update(DT, car, null);
  assert.ok(v.z > 40, `still at ${v.z.toFixed(0)}`);
});

test('drivers get out of the way of a car coming towards them on their side', () => {
  let hits = 0;
  for (let n = 0; n < 40; n++) {
    const traffic = emptyRunway(n), type = ED.VEHICLE_ORDER[n % 5], x = 5 + (n % 8) * 1.7;
    const v = traffic.addVehicle(type, -1, 220, 70, x), car = playerAt(x + (n % 3) - 1);
    for (let t = 0; t < 12 && v.z > car.z - 10; t += DT) {
      car.speed = 16;
      car.z += 16 * DT;
      hits += traffic.update(DT, car, null).length;
    }
  }
  assert.strictEqual(hits, 0);
});

// What a driver on the line -10, going 20 m/s, sees of one other vehicle.
const me = { spec: ED.VEHICLES.car, speed: 20, cruise: 22, accel: 2.5 };
const other = (along, d, speed, line = d) => ({ body: { line }, along, reach: 4.4, d, line, speed, drift: 0, halfWidth: 0.9 });

test('a driver looks in the mirrors before moving over', () => {
  const clear = o => ED.clearBeside(me, -10, -6, [o]);
  assert.strictEqual(clear(other(0, -6, 20)), false, 'somebody right beside it');
  assert.strictEqual(clear(other(-20, -6, 35)), false, 'somebody coming up fast');
  assert.strictEqual(clear(other(-6, -6, 20)), false, 'no cutting in close in front of somebody');
  assert.strictEqual(clear(other(0, -2, 20, -6)), false, 'somebody else moving to the same place');
  assert.strictEqual(clear(other(-20, -6, 15)), true, 'somebody slower, well behind');
  assert.strictEqual(clear(other(0, -17, 20)), true, 'somebody on its other side');
  assert.strictEqual(clear(other(-20, -10, 25)), true, 'somebody straight behind it');
  assert.ok(ED.blockedBeside(me, -10, 1, [other(1, -8, 20)]) && !ED.blockedBeside(me, -10, -1, [other(1, -8, 20)]));
});

test('a driver takes a free line round something slow, stays put when all is well, and sees who will be in the way', () => {
  const range = [-19, -2.5], choose = (seen, wish = -10) => ED.chooseLine(me, -10, -10, wish, range, seen);
  assert.strictEqual(choose([]), -10);
  assert.strictEqual(choose([], -5), -5, 'moves over just because it feels like it');
  const round = choose([other(40, -10, 5)]);
  assert.ok(Math.abs(round + 10) >= 2.4 && round >= range[0] && round <= range[1], `went to ${round}`);
  assert.ok(choose([other(40, -10, 5), other(0, -6.5, 20), other(25, -3, 5)]) < -12, 'not into the one beside it');
  assert.ok(ED.inTheWay(me, -10, -10, [other(40, -10, 5)]).gap > 35);
  assert.strictEqual(ED.inTheWay(me, -10, -10, [other(40, -5, 5)]), null);
  assert.ok(ED.inTheWay(me, -10, -10, [other(40, -5, 5, -10)]), 'it is on its way over here');
  assert.strictEqual(ED.inTheWay(me, -10, -10, [other(-20, -10, 5)]), null, 'behind it is not in the way');
});

test('a vehicle knocked aside on the runway drives on from where it ends up', () => {
  const traffic = emptyRunway(), v = traffic.addVehicle('car', 1, 0, 60, -8), car = playerAt(-16, 8, Math.PI / 2);
  v.wishFor = Infinity;
  car.speed = 14;
  let hit = false;
  for (let t = 0; t < 15; t += DT) {
    if (!hit) car.x += 14 * DT;
    if (traffic.update(DT, car, null).length) hit = true;
    if (hit) car.placeAt(-60, 0, 0);
  }
  assert.ok(hit, 'no hit');
  assert.ok(traffic.vehicles.includes(v) && v.state === 'drive' && !v.rejoining && v.speed > 10, `${v.state} ${v.speed}`);
  assert.ok(v.x < -2 && v.x > -20);
});
