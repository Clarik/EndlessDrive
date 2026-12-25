// Two-way traffic in lanes, on the Mountain road and the Normal road. (The Runway: swarm.test.js.)
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215;
const DT = 1 / 60;
const TRAFFIC_COURSES = ['mountain', 'country'];

// Something for the traffic to gather round that never touches it: a car moving along
// beside the road, well off it.
function onlooker(track, z) {
  const car = new ED.Car();
  car.ground = track;
  car.placeAt(track.roadX(z) + 40, z, Math.atan(track.roadSlope(z)));
  return car;
}

// A course with traffic that adds no vehicles by itself, for tests that place their own.
function emptyRoad(courseId = 'country') {
  const track = ED.createTrack(SEED, courseId);
  const traffic = new ED.Traffic(SEED);
  traffic.setTrack(track);
  traffic.filled = true;
  traffic.spawnWait = Infinity;
  return { track, traffic };
}

const laneError = (track, v) => Math.abs(track.distanceFromRoad(v.x, v.z) - v.laneD);
const alongLane = (track, v) => {
  const vel = { x: Math.sin(v.heading) * v.speed, z: Math.cos(v.heading) * v.speed };
  const s = track.roadSlope(v.z), n = 1 / Math.sqrt(1 + s * s);
  return v.dir * (vel.x * s * n + vel.z * n);
};

test('there is traffic only on the Mountain road, the Normal road and the Runway', () => {
  for (const id of ED.COURSE_ORDER) {
    const track = ED.createTrack(SEED, id);
    const traffic = new ED.Traffic(SEED);
    traffic.setTrack(track);
    const car = onlooker(track, 0);
    for (let t = 0; t < 2; t += DT) traffic.update(DT, car, null);
    assert.strictEqual(traffic.vehicles.length > 0, [...TRAFFIC_COURSES, 'runway'].includes(id), id);
  }
});

for (const courseId of TRAFFIC_COURSES) {
  test(`on the ${courseId} course, traffic drives both ways and stays in its lane over a long run`, () => {
    const track = ED.createTrack(SEED, courseId);
    const traffic = new ED.Traffic(SEED);
    traffic.setTrack(track);
    let z = 0, count = 0, frames = 0, worst = 0, most = 0;
    const types = new Set(), dirs = new Set();
    for (let t = 0; t < 300; t += DT) {
      z += 20 * DT;                                     // the onlooker drives at 72 km/h
      const car = onlooker(track, z);
      traffic.update(DT, car, null);
      for (const v of traffic.vehicles) {
        types.add(v.spec.id);
        dirs.add(v.dir);
        worst = Math.max(worst, laneError(track, v));
        assert.ok(alongLane(track, v) >= 0, 'a vehicle going the wrong way');
        assert.strictEqual(v.state, 'drive');
      }
      count += traffic.vehicles.length;
      most = Math.max(most, traffic.vehicles.length);
      frames++;
    }
    const info = JSON.stringify({ worst, average: count / frames, most, ...traffic.stats });
    assert.ok(worst < 0.3, 'out of its lane: ' + info);
    assert.strictEqual(traffic.stats.bumps, 0, 'vehicles bumped into each other: ' + info);
    assert.deepStrictEqual([...dirs].sort(), [-1, 1]);
    assert.strictEqual(types.size, 5, 'all five kinds of vehicle: ' + [...types]);
    assert.ok(count / frames >= 4 && most <= 12, 'a few vehicles at a time: ' + info);
    assert.ok(traffic.stats.removed > 10, 'far ones are removed and new ones added: ' + info);
  });
}

test('a fast vehicle slows down behind a slow one and does not overtake', () => {
  const { track, traffic } = emptyRoad('mountain');
  const truck = traffic.addVehicle('truck', 1, 140, 30);
  const car = traffic.addVehicle('car', 1, 100, 80);
  const watcher = onlooker(track, 120);
  for (let t = 0; t < 60; t += DT) {
    traffic.update(DT, watcher, null);
    watcher.placeAt(track.roadX(car.z) + 40, car.z, 0);
    const gap = Math.hypot(truck.x - car.x, truck.z - car.z) - ED.vehicleHalfLength(truck.spec) - ED.vehicleHalfLength(car.spec);
    assert.ok(truck.z > car.z && gap > 3, `too close at ${t.toFixed(1)} s: ${gap.toFixed(1)} m`);
  }
  assert.strictEqual(traffic.stats.bumps, 0);
  assert.ok(Math.abs(car.speed - truck.speed) < 1, 'the car keeps the truck\'s speed');
  assert.ok(car.speed > 3, 'and keeps moving');
});

// The player's car, at `kmh`, hits a vehicle from its left side. Returns what happened.
function sideHit(typeId, { courseId = 'country', kmh = 50, playerVehicle = 'car', trafficKmh = 50 } = {}) {
  const { track, traffic } = emptyRoad(courseId);
  const v = traffic.addVehicle(typeId, 1, 300, trafficKmh);
  // Aim at where the vehicle will be in half a second, from 7 m to its left.
  const s = track.roadSlope(v.z), n = 1 / Math.sqrt(1 + s * s);
  const meet = { x: v.x + Math.sin(v.heading) * v.speed * 0.5, z: v.z + Math.cos(v.heading) * v.speed * 0.5 };
  const car = new ED.Car(ED.VEHICLES[playerVehicle]);
  car.ground = track;
  car.placeAt(meet.x + 7 * n, meet.z - 7 * s * n, Math.atan2(-n, s * n));
  car.speed = kmh / 3.6;
  const start = { x: v.x, z: v.z };
  const result = { hit: false, sinceHit: 0, left: false, knockSpeed: 0, pushedAside: 0, backInLane: null, carSpeedAfter: null };
  for (let t = 0; t < 25; t += DT) {
    car.update(DT, { throttle: 0, brake: result.hit ? 1 : 0, handbrake: false, wheelAngle: 0, shifting: false }, track.surfaceAt(car.x, car.z));
    const hits = traffic.update(DT, car, null);
    if (hits.length && !result.hit) {
      result.hit = true;
      result.knockSpeed = Math.hypot(v.vx, v.vz);
      result.carSpeedAfter = Math.abs(car.speed);
    }
    if (result.hit) {
      result.pushedAside = Math.max(result.pushedAside, Math.abs(track.distanceFromRoad(v.x, v.z) - v.laneD));
      // The crash leaves the player's car standing in the lane; after a while it drives off.
      if (!result.left && (result.sinceHit += DT) > 5) { car.placeAt(car.x + 60 * n, car.z - 60 * s * n, 0); result.left = true; }
      if (result.backInLane === null && v.state === 'drive' && !v.rejoining) result.backInLane = t;
    }
    if (!traffic.vehicles.includes(v)) break;
  }
  return { ...result, v, track, traffic, start };
}

for (const typeId of ED.VEHICLE_ORDER) {
  test(`a ${typeId} hit by the player is pushed, gets back in its lane and drives on`, () => {
    const r = sideHit(typeId);
    const { v, track, traffic } = r;
    const info = JSON.stringify({ ...r, v: undefined, track: undefined, traffic: traffic.stats });
    assert.ok(r.hit, 'no hit: ' + info);
    assert.ok(traffic.vehicles.includes(v), 'it was removed: ' + info);
    assert.ok(r.pushedAside > 0.15, 'not pushed: ' + info);
    assert.ok(r.backInLane !== null && r.backInLane < 15, 'never got back in its lane: ' + info);
    assert.ok(laneError(track, v) < 0.3, 'not back in its lane: ' + info);
    assert.ok(alongLane(track, v) > 25 / 3.6, 'not driving on: ' + info);
    assert.ok(v.z > r.start.z + 50, 'did not go on along the road: ' + info);
  });
}

test('heavier vehicles move less when hit, and the car bounces off a truck', () => {
  const knock = {};
  for (const typeId of ED.VEHICLE_ORDER) knock[typeId] = sideHit(typeId, { trafficKmh: 0.1 });
  const info = JSON.stringify(Object.fromEntries(Object.entries(knock).map(([k, r]) => [k, r.knockSpeed.toFixed(2)])));
  if (process.env.SHOW) console.log(info);
  assert.ok(knock.bike.knockSpeed > knock.car.knockSpeed, info);
  assert.ok(knock.car.knockSpeed > knock.suv.knockSpeed, info);
  assert.ok(knock.suv.knockSpeed > knock.bus.knockSpeed, info);
  assert.ok(knock.bus.knockSpeed > knock.truck.knockSpeed, info);
  assert.ok(knock.truck.knockSpeed < 2, 'a truck barely moves: ' + info);
  assert.ok(knock.bike.knockSpeed > 10, 'a motorbike is knocked aside: ' + info);
  assert.ok(knock.truck.carSpeedAfter < knock.bike.carSpeedAfter, 'the car loses more hitting a truck');
});

test('a hit vehicle never goes through the mountain guardrail, and one that cannot recover is removed', () => {
  // A truck flat out into a motorbike from the right pushes it towards the drop.
  const { track, traffic } = emptyRoad('mountain');
  const bike = traffic.addVehicle('bike', -1, 400, 0.1);   // the lane next to the guardrail
  const s = track.roadSlope(400), n = 1 / Math.sqrt(1 + s * s);
  const truck = new ED.Car(ED.VEHICLES.truck);
  truck.ground = track;
  truck.placeAt(bike.x - 8 * n, bike.z + 8 * s * n, Math.atan2(n, -s * n));
  truck.speed = 25;
  let worst = -Infinity;
  for (let t = 0; t < 3; t += DT) {
    truck.update(DT, { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road');
    traffic.update(DT, truck, null);
    truck.collideWithFence(track);
    for (const offset of bike.spec.body.circles) {
      const cx = bike.x + Math.sin(bike.heading) * offset, cz = bike.z + Math.cos(bike.heading) * offset;
      worst = Math.max(worst, track.distanceFromRoad(cx, cz) + bike.spec.body.radius);
    }
  }
  assert.ok(traffic.stats.bumps > 0, 'no hit');
  assert.ok(worst <= track.fence.fenceOffset + 0.05, `past the guardrail by ${(worst - track.fence.fenceOffset).toFixed(2)} m`);

  // Pinned for good (here: kept knocked), it is removed after a while.
  const { traffic: t2 } = emptyRoad('country');
  const stuck = t2.addVehicle('car', 1, 0, 50);
  const watcher = onlooker(ED.createTrack(SEED, 'country'), 0);
  for (let t = 0; t < 20 && t2.vehicles.includes(stuck); t += DT) {
    stuck.state = 'knocked';
    stuck.knockedFor = 0;
    t2.update(DT, watcher, null);
  }
  assert.ok(!t2.vehicles.includes(stuck) && t2.stats.givenUp === 1);
});

test('a car put back on the road is not run into while it stands there', () => {
  for (const courseId of ['country', 'mountain']) {
    const track = ED.createTrack(SEED, courseId);
    for (let n = 0; n < 25; n++) {
      const traffic = new ED.Traffic(SEED + n), car = new ED.Car(), z = n * 311;
      traffic.setTrack(track);
      car.ground = track;
      car.placeAt(track.roadX(z) + 100, z, 0);                 // lost in a field, traffic flowing by
      for (let t = 0; t < 12; t += 1 / 30) traffic.update(1 / 30, car, null);
      const spot = ED.roadSpotNear(track, car);
      car.placeAt(spot.x, spot.z, spot.heading);
      traffic.clearNear(spot.x, spot.z);
      for (let t = 0; t < 6; t += 1 / 60) {
        for (const hit of traffic.update(1 / 60, car, null)) assert.fail(`${courseId} ${n}: hit at ${(hit.closing * 3.6).toFixed(0)} km/h`);
      }
    }
  }
});
