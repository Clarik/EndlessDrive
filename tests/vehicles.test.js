// The five vehicles: each is only a set of numbers for the same physics, so these
// check that the numbers make each one drive the way it should.
const test = require('node:test');
const assert = require('node:assert');
require('../vendor/three/three.js');
const ED = require('./load');
const THREE = globalThis.THREE;

const DT = 1 / 60;
const idle = { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false };

// Flat out from a stop, changing up near the redline. Returns seconds to 60 km/h and top speed.
function sprint(id, seconds = 60) {
  const car = new ED.Car(ED.VEHICLES[id]);
  car.setGear('1');
  let to60 = null, top = 0;
  for (let t = 0; t < seconds; t += DT) {
    const gear = Number(car.gear);
    if (gear < 5 && car.rpm > 0.95 * car.spec.redlineRpm) car.setGear(String(gear + 1));
    car.update(DT, { ...idle, throttle: 1 }, 'road');
    if (to60 === null && car.speedKmh >= 60) to60 = t;
    top = Math.max(top, car.speedKmh);
  }
  return { to60, top };
}

// Diameter of the circle driven slowly at full lock.
function turningCircle(id) {
  const car = new ED.Car(ED.VEHICLES[id]);
  car.setGear('1');
  let minX = 0, maxX = 0;
  for (let t = 0; t < 40; t += DT) {
    car.speed = 3;
    car.update(DT, { ...idle, wheelAngle: ED.MAX_WHEEL_ANGLE }, 'road');
    minX = Math.min(minX, car.x); maxX = Math.max(maxX, car.x);
  }
  return maxX - minX;
}

test('every vehicle has a name, a model and the numbers the physics needs', () => {
  assert.deepStrictEqual([...ED.VEHICLE_ORDER].sort(), Object.keys(ED.VEHICLES).sort());
  for (const id of ED.VEHICLE_ORDER) {
    const v = ED.VEHICLES[id];
    for (const key of ['name', 'mass', 'peakTorque', 'idleRpm', 'redlineRpm', 'finalDrive', 'wheelRadius', 'wheelbase', 'steeringRatio']) {
      assert.ok(v[key], `${id} has no ${key}`);
    }
    for (const gear of ['R', '1', '2', '3', '4', '5']) assert.ok(v.gears[gear], `${id} has no gear ${gear}`);
    const model = ED.createVehicleModel(v);
    model.userData.sync({ x: 3, z: 4, heading: 1, wheelSpin: 2, wheelSteer: 0.2 });
    assert.deepStrictEqual([model.position.x, model.position.z, model.rotation.y], [3, 4, 1]);
  }
});

test('V goes through every vehicle and back to the car', () => {
  const seen = [];
  let id = ED.DEFAULT_VEHICLE;
  do { seen.push(id); id = ED.nextVehicleId(id); } while (id !== ED.DEFAULT_VEHICLE);
  assert.strictEqual(seen.length, 5);
  assert.strictEqual(ED.VEHICLES[ED.DEFAULT_VEHICLE].name, 'Car');
});

test('the truck and the bus pull away slower and top out lower than the car', () => {
  const car = sprint('car'), truck = sprint('truck'), bus = sprint('bus');
  for (const [name, slow] of [['truck', truck], ['bus', bus]]) {
    assert.ok(slow.to60 > car.to60 * 2, `${name} 0-60 ${slow.to60.toFixed(1)} s, car ${car.to60.toFixed(1)} s`);
    assert.ok(slow.top < car.top * 0.55, `${name} top ${slow.top.toFixed(0)}, car ${car.top.toFixed(0)} km/h`);
  }
  assert.ok(truck.to60 > bus.to60 && truck.top < bus.top, 'the truck is the slowest');
});

test('the motorbike is the quickest, and the big SUV is slower than the car', () => {
  const car = sprint('car'), bike = sprint('bike'), suv = sprint('suv');
  assert.ok(bike.to60 < car.to60 && bike.top > car.top, `bike ${bike.to60.toFixed(1)} s / ${bike.top.toFixed(0)} km/h`);
  assert.ok(suv.to60 > car.to60 && suv.top < car.top, `SUV ${suv.to60.toFixed(1)} s / ${suv.top.toFixed(0)} km/h`);
});

test('the bus and the truck need much wider turns than the car; the bike the tightest', () => {
  const circle = Object.fromEntries(ED.VEHICLE_ORDER.map(id => [id, turningCircle(id)]));
  const info = JSON.stringify(Object.fromEntries(Object.entries(circle).map(([k, v]) => [k, v.toFixed(1)])));
  assert.ok(circle.bus > circle.car * 2 && circle.truck > circle.car * 2, info);
  assert.ok(circle.suv > circle.car, info);
  assert.ok(circle.bike < circle.car, info);
});

test('every vehicle can pull away up the steepest road (10%) in 1st', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const car = new ED.Car(ED.VEHICLES[id]);
    car.ground = { heightAt: (x, z) => 0.1 * z };
    car.placeAt(0, 0, 0);
    car.setGear('1');
    for (let t = 0; t < 5; t += DT) car.update(DT, { ...idle, throttle: 1 }, 'road');
    assert.ok(!car.stalled && car.z > 5, `${id} only got ${car.z.toFixed(1)} m up the hill`);
  }
});

test('every vehicle stays on the ground flat out over hill tops', () => {
  const ground = { heightAt: (x, z) => 5 * Math.sin(z / 30) + 0.3 * Math.sin(x / 9) };
  for (const id of ED.VEHICLE_ORDER) {
    const car = new ED.Car(ED.VEHICLES[id]);
    car.ground = ground;
    car.placeAt(0, 0, 0);
    car.speed = 40;
    car.setGear('5');
    for (let t = 0; t < 20; t += DT) {
      car.update(DT, { ...idle, throttle: 1, wheelAngle: 10 * Math.sin(t) }, 'road');
      assert.strictEqual(car.y, ground.heightAt(car.x, car.z), `${id} left the ground`);
    }
  }
});

test('a long vehicle hits a tree its nose reaches that the car would miss', () => {
  const tree = { x: 0, z: 6, radius: 0.4 };
  for (const [id, hits] of [['car', false], ['bus', true]]) {
    const car = new ED.Car(ED.VEHICLES[id]);
    car.placeAt(0, 0, 0);
    car.collideWithTrees([tree]);
    assert.strictEqual(car.z !== 0, hits, `${id} pushed back: ${car.z}`);
  }
});

test('switching vehicle keeps the place but takes the new numbers', () => {
  const car = new ED.Car();
  car.placeAt(5, 7, 0.2);
  car.setGear('3');
  car.stall();
  car.setVehicle(ED.VEHICLES.bus);
  car.placeAt(5, 7, 0.2);
  assert.strictEqual(car.spec.name, 'Bus');
  assert.ok(!car.stalled && car.gear === 'N' && car.speed === 0);
  assert.strictEqual(car.rpm, ED.VEHICLES.bus.idleRpm);
});

test('the motorbike leans into a right-hand bend, and the car never leans', () => {
  const bike = ED.createVehicleModel(ED.VEHICLES.bike);
  const state = { x: 0, z: 0, heading: 0, wheelSpin: 0, wheelSteer: 0.1, speed: 15, turnRate: 0.4 };
  bike.userData.sync(state);
  const lean = bike.children[0].rotation.z;
  assert.ok(lean > 0.4 && lean < 0.8, `lean ${lean.toFixed(2)} rad`);
  bike.userData.sync({ ...state, turnRate: -0.4 });
  assert.ok(Math.abs(bike.children[0].rotation.z + lean) < 1e-9, 'leans left the same amount');

  const car = ED.createVehicleModel(ED.VEHICLES.car);
  car.userData.sync(state);
  assert.strictEqual(car.children[0].rotation.z, 0);
});

test('each rear mirror camera sits behind its vehicle, so it sees the road and not the body', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const v = ED.VEHICLES[id];
    const back = Math.min(...v.body.circles) - v.body.radius;
    assert.ok(ED.mirrorMount(v, 'rear')[2] <= back + 1e-9, id);
    const model = ED.createVehicleModel(v);
    const box = new THREE.Box3().setFromObject(model);
    assert.ok(ED.mirrorMount(v, 'rear')[2] < box.min.z, `${id} rear mirror inside the model`);
    const [lx] = ED.mirrorMount(v, 'left'), [rx] = ED.mirrorMount(v, 'right');
    assert.ok(lx > 0 && rx === -lx, id);
  }
});

// The colour of the lamps that light up, found by comparing the model before and after.
const lampColours = model => { const c = new Set(); model.traverse(o => { if (o.isMesh && o.material.isMeshBasicMaterial) c.add(o.material.color.getHex()); }); return c; };

test('the brake lights come on with the brake, and the reversing lights in reverse, on every vehicle', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const model = ED.createVehicleModel(ED.VEHICLES[id]), state = { x: 0, z: 0, heading: 0, wheelSpin: 0, wheelSteer: 0, gear: '2' };
    const look = more => { model.userData.sync({ ...state, ...more }); return lampColours(model); };
    const brakeLight = 0xff3a24;
    assert.ok(!look({ braking: false }).has(brakeLight), id);
    assert.ok(look({ braking: true }).has(brakeLight), id);
    assert.ok(!look({ braking: false }).has(brakeLight), id + ' off again');
    if (id !== 'bike') assert.ok(look({ gear: 'R' }).has(0xffffff) && !look({}).has(0xffffff), id);
  }
});

test('one vehicle braking does not light up another', () => {
  const a = ED.createVehicleModel(ED.VEHICLES.car), b = ED.createVehicleModel(ED.VEHICLES.car);
  a.userData.sync({ x: 0, z: 0, heading: 0, wheelSpin: 0, wheelSteer: 0, braking: true });
  assert.ok(!lampColours(b).has(0xff3a24));
});

test('each model is as big as the vehicle it stands for, stands on its wheels, and takes few drawing steps', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const v = ED.VEHICLES[id], model = ED.createVehicleModel(v), box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3()), half = Math.max(...v.body.circles) + v.body.radius;
    assert.ok(Math.abs(size.x - 2 * v.halfWidth) < 0.35, `${id} is ${size.x.toFixed(2)} m wide`);
    assert.ok(Math.abs(size.z - 2 * half) < 0.5, `${id} is ${size.z.toFixed(2)} m long`);
    assert.ok(Math.abs(box.min.y) < 0.02, `${id} stands at ${box.min.y.toFixed(2)}`);
    let meshes = 0;
    model.traverse(o => { if (o.isMesh) { meshes++; for (const n of o.geometry.attributes.position.array) assert.ok(Number.isFinite(n)); } });
    assert.ok(meshes <= 14, `${id}: ${meshes} meshes`);
  }
});

test('traffic shows its brake lights when it slows down for someone, not while cruising', () => {
  const track = ED.createTrack(20261215, 'country'), traffic = new ED.Traffic(1);
  traffic.setTrack(track);
  traffic.filled = true;
  traffic.spawnWait = Infinity;
  const v = traffic.addVehicle('car', 1, 0, 70), far = { ...new ED.Car(), spec: ED.VEHICLES.car, x: 0, z: -100, heading: 0, speed: 0 };
  let lit = 0, frames = 0;
  for (let t = 0; t < 6; t += 1 / 60) { traffic.spawnWait = Infinity; traffic.update(1 / 60, null, null); frames++; if (v.braking) lit++; }
  assert.ok(lit / frames < 0.2, `lit ${lit} of ${frames} frames while cruising`);
  const wall = traffic.addVehicle('truck', 1, v.z + 70, 0.01);
  wall.speed = 0;
  let sawLight = false;
  for (let t = 0; t < 20; t += 1 / 60) { traffic.spawnWait = Infinity; traffic.update(1 / 60, null, null); if (v.speed > 5 && v.braking) sawLight = true; }
  assert.ok(sawLight, 'never lit while slowing down');
  assert.ok(v.speed < 0.5 && v.braking, 'and stays lit while it waits');
});
