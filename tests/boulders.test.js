// Loose boulders on the Runway: where they lie, what happens when something hits one, and how the
// drivers cope with them.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215, DT = 1 / 60;
const track = ED.createTrack(SEED, 'runway');
const NO_GAS = { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false };

// A runway with nothing on it but one boulder of this radius (metres), at x, z.
function oneBoulder(radius, x = -10, z = 60) {
  const traffic = new ED.Traffic(SEED);
  traffic.setTrack(track);
  Object.assign(traffic, { filled: true, spawnWait: Infinity });
  traffic.boulders.around = () => {};
  const b = { ...ED.boulderAt(track, SEED, firstNumber()), x, z, homeZ: z };
  b.spec = { ...b.spec, mass: 1500 * radius ** 3, halfWidth: radius, body: { circles: [0], radius } };
  traffic.boulders.list.push(b);
  return { traffic, b };
}
function firstNumber() {
  for (let k = 0; ; k++) if (ED.boulderAt(track, SEED, k)) return k;
}

// The player's car runs straight into it, with the gas down all the way.
function runInto(radius, kmh = 50, gear = '3', seconds = 6, from = 48) {
  const { traffic, b } = oneBoulder(radius), car = new ED.Car(), speeds = [];
  car.ground = track;
  car.placeAt(-10, from, 0);
  car.speed = kmh / 3.6;
  car.setGear(gear);
  let hit = null;
  for (let t = 0; t < seconds; t += DT) {
    car.update(DT, { ...NO_GAS, throttle: 1 }, 'road');
    const [first] = traffic.update(DT, car, null);
    if (first && !hit) hit = { ...first, atZ: b.z };
    if (hit) speeds.push(car.speed);
  }
  return { car, b, hit, speeds, after: s => speeds[Math.round(s / DT)], moved: hit ? b.z - hit.atZ : 0 };
}

test('boulders lie on the runway, in the same places every time, and on no other course', () => {
  let count = 0;
  for (let k = -200; k < 200; k++) {
    const b = ED.boulderAt(track, SEED, k), again = ED.boulderAt(track, SEED, k);
    assert.deepStrictEqual(b, again);
    if (!b) continue;
    count++;
    assert.ok(Math.abs(track.distanceFromRoad(b.x, b.z)) + b.spec.halfWidth < track.roadHalfWidth, `number ${k} sticks out over the edge`);
    assert.strictEqual(track.surfaceAt(b.x, b.z), 'road');
    assert.ok(b.spec.halfWidth >= 0.75 && b.spec.halfWidth <= 1.25);
  }
  assert.ok(count > 280 && count < 360, `${count} of 400 places have one`);
  for (const id of ED.COURSE_ORDER.filter(id => id !== 'runway')) {
    const traffic = new ED.Traffic(SEED), car = new ED.Car(), other = ED.createTrack(SEED, id);
    traffic.setTrack(other);
    car.ground = other;
    car.placeAt(other.roadX(0), 0, 0);
    traffic.update(DT, car, null);
    assert.strictEqual(traffic.boulders.list.length, 0, id);
  }
});

test('running into a boulder holds the car up like a tree does, but the boulder rolls away', () => {
  const runs = [0.75, 1, 1.25].map(r => runInto(r));
  runs.forEach((run, i) => {
    const info = `boulder ${i}: after 1.2 s ${run.after(1.2).toFixed(1)} m/s, it rolled ${run.moved.toFixed(1)} m`;
    assert.ok(run.hit && run.hit.vehicle.boulder && run.hit.closing > 12, 'no hit');
    assert.ok(Math.abs(run.after(1.2)) < 1, info);
    assert.ok(run.moved > 2 && run.moved < 60, info);
    assert.ok(run.b.vx === 0 && run.b.vz === 0, 'and then lies still: ' + info);
  });
  assert.ok(runs[0].moved > runs[1].moved && runs[1].moved > runs[2].moved, 'a big one rolls less far');
});

test('after hitting a boulder the car drives on in 1st, and a slow push rolls it along', () => {
  const run = runInto(0.8, 40, '1', 4);
  assert.strictEqual(run.car.heldFor, 0);
  assert.ok(Math.abs(run.after(0.8)) < 1 && run.car.speed > 3, `${run.after(0.8)}, then ${run.car.speed} m/s`);
  const push = runInto(0.8, 5, '1', 2, 60 - 0.8 - ED.vehicleHalfLength(ED.VEHICLES.car) - 0.2);
  assert.ok(push.hit.closing < 2.5 && Math.min(...push.speeds) > 0.5 && push.moved > 0.5 && push.car.speed > 1, `${push.hit.closing} ${push.moved} ${push.car.speed}`);
});

test('the drivers go round a boulder, whatever they drive and wherever it lies', () => {
  for (const type of ED.VEHICLE_ORDER) {
    for (const x of [-19, -14, -10, -6, -3]) {
      const { traffic, b } = oneBoulder(1.1, x, 260), car = new ED.Car();
      car.ground = track;
      car.placeAt(-60, 150, 0);
      const v = traffic.addVehicle(type, 1, 60, 75, ED.lineRange(track, ED.VEHICLES[type], 1).reduce((a, c) => Math.max(a, Math.min(c, x)), -Infinity));
      let slowest = Infinity;
      for (let t = 0; t < 40 && v.z < b.z + 20; t += DT) { traffic.update(DT, car, null); slowest = Math.min(slowest, v.speed); }
      assert.ok(v.z > b.z + 15, `${type} never got past the boulder at ${x}`);
      assert.strictEqual(traffic.stats.bumps, 0, `${type} touched the boulder at ${x}`);
      assert.ok(slowest > 3, `${type} came almost to a stop for the boulder at ${x}: ${slowest.toFixed(1)} m/s`);
    }
  }
});

test('a driver that stands right behind a boulder backs up and goes round it', () => {
  for (const type of ED.VEHICLE_ORDER) {
    const { traffic, b } = oneBoulder(1.1, -10, 60), car = new ED.Car();
    car.ground = track;
    car.placeAt(-60, 60, 0);
    const v = traffic.addVehicle(type, 1, 60 - 1.1 - ED.vehicleHalfLength(ED.VEHICLES[type]) - 1, 60, -10);
    v.speed = 0;
    let backed = false, t = 0;
    for (; t < 40 && v.z < b.z + 15; t += DT) {
      traffic.update(DT, car, null);
      backed = backed || v.speed < -1;
    }
    assert.ok(backed && v.z >= b.z + 15, `${type}: backed ${backed}, z ${v.z.toFixed(1)} after ${t.toFixed(0)} s`);
    assert.strictEqual(traffic.stats.bumps, 0, type);
    assert.strictEqual(traffic.stats.givenUp, 0, type);
  }
});

test('no vehicle turns up where it would have to brake hard', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const traffic = new ED.Traffic(seed), car = new ED.Car();
    traffic.setTrack(track);
    car.ground = track;
    car.placeAt(-60, seed * 1000, 0);
    const born = new Map();
    for (let t = 0; t < 40; t += DT) {
      car.z += 20 * DT;
      traffic.update(DT, car, null);
      for (const v of traffic.vehicles) {
        if (!born.has(v)) born.set(v, t);
        // Easing off to go close past a boulder (4 m/s^2 at most) is all right.
        if (t - born.get(v) < 0.5) assert.ok(v.pedal > -4.5, `seed ${seed}: a new ${v.spec.id} brakes at ${v.pedal.toFixed(1)} m/s^2`);
      }
    }
    assert.ok(born.size > 14, `only ${born.size} vehicles`);
  }
});

test('every boulder that is drawn is taken away again, and one that was cleared stays away', () => {
  const traffic = new ED.Traffic(SEED), car = new ED.Car(), drawn = new Set();
  traffic.boulders.view = {
    add(b) { assert.ok(!drawn.has(b)); drawn.add(b); },
    remove(b) { assert.ok(drawn.delete(b), 'removed twice'); },
  };
  traffic.setTrack(track);
  car.ground = track;
  car.placeAt(-10, 0, 0);
  let most = 0;
  for (car.z = 0; car.z < 4000; car.z += 7) {
    traffic.update(DT, car, null);
    assert.deepStrictEqual(new Set(traffic.boulders.list), drawn);
    most = Math.max(most, drawn.size);
  }
  assert.ok(most > 5 && most < 20, `${most} at once`);

  // Put back on the road next to one: it is cleared, and doesn't come back while the player is there.
  const b = traffic.boulders.list.reduce((a, c) => (Math.abs(c.z - car.z) < Math.abs(a.z - car.z) ? c : a));
  car.placeAt(b.x, b.z, 0);
  traffic.clearNear(b.x, b.z);
  for (let i = 0; i < 60; i++) traffic.update(DT, car, null);
  assert.ok(!traffic.boulders.list.some(c => c.number === b.number));

  // Far away and back again, it lies in its old place.
  car.placeAt(-10, b.homeZ + 3000, 0);
  traffic.update(DT, car, null);
  car.placeAt(-60, b.homeZ - 200, 0);
  traffic.update(DT, car, null);
  assert.ok(traffic.boulders.list.some(c => c.number === b.number));

  traffic.setTrack(ED.createTrack(SEED, 'country'));
  assert.strictEqual(drawn.size, 0, 'left behind on another course');
});

test('there is none right in front of the player at the start', () => {
  for (let seed = 0; seed < 60; seed++) {
    const traffic = new ED.Traffic(seed), car = new ED.Car();
    traffic.setTrack(track);
    car.ground = track;
    car.placeAt(-11, 0, 0);
    traffic.update(DT, car, null);
    assert.ok(traffic.boulders.list.every(b => Math.hypot(b.x - car.x, b.z - car.z) >= 45));
  }
});
