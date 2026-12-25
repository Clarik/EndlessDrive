// The Runway course: its land, paint, buildings and planes.
const test = require('node:test');
const assert = require('node:assert');
require('../vendor/three/three.js');
const ED = require('./load');
const THREE = globalThis.THREE;

const SEED = 20261215;
const track = ED.createTrack(SEED, 'runway');
const thingsAlong = (from, to) => {
  const list = [];
  for (let cz = ED.cellOf(from); cz <= ED.cellOf(to); cz++) for (let cx = -4; cx <= 3; cx++) list.push(...ED.treesForCell(track, SEED, cx, cz));
  return list;
};

test('the runway is wide, straight and level, with concrete aprons and taxiways that count as road', () => {
  assert.strictEqual(track.course.name, 'Runway');
  assert.ok(track.roadHalfWidth >= 20);
  for (let z = -3000; z < 3000; z += 37) {
    assert.strictEqual(track.roadX(z), 0);
    for (const d of [-21, 0, 21, -45, -100, 45, 80]) assert.strictEqual(track.surfaceAt(d, z), 'road', `${d}, ${z}`);
    for (const d of [-100, -60, 60, 80]) assert.ok(Math.abs(track.heightAt(d, z) - track.heightAt(0, z)) < 0.01, 'level with the runway');
  }
  assert.strictEqual(track.surfaceAt(30, 200), 'grass', 'grass between the runway and the apron ...');
  assert.strictEqual(track.surfaceAt(30, 400), 'road', '... with a taxiway across it every 400 m');
  assert.strictEqual(track.surfaceAt(-30, -405), 'road');
  assert.strictEqual(track.surfaceAt(110, 400), 'grass');
});

test('hangars, a tower and parked planes stand beside it, never on it or in each other, and trees stay outside', () => {
  const things = thingsAlong(-3000, 3000), kinds = { hangar: 0, tower: 0, plane: 0 };
  for (const t of things) {
    const d = Math.abs(track.distanceFromRoad(t.x, t.z));
    if (!t.airport) { assert.ok(d > 105, `a tree on the airfield, ${d.toFixed(0)} m from the middle`); continue; }
    assert.ok(d - t.radius > track.roadHalfWidth + 15, `${t.airport} too near the runway`);
    if (t.main) kinds[t.airport]++;
  }
  assert.ok(kinds.hangar > 25 && kinds.plane > 45 && kinds.tower >= 5, JSON.stringify(kinds));
  const mains = things.filter(t => t.main), tails = mains.filter(t => t.airport === 'plane').sort((a, b) => a.z - b.z).map(t => ED.tailColour(t.main.shade));
  assert.ok(tails.filter((c, i) => c === tails[i + 1]).length < tails.length * 0.45, 'planes of mixed airlines, not long rows of one');
  for (const a of mains) for (const b of mains) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 60);
  assert.deepStrictEqual(thingsAlong(0, 500), thingsAlong(0, 500), 'the same every time');
});

test('a hangar and a parked plane stop the car from every side, and say what they are', () => {
  const things = thingsAlong(0, 1500);
  for (const [kind, name, sound, reach] of [['hangar', 'hangar', 'metal', 26], ['plane', 'parked plane', 'metal', 20], ['tower', 'control tower', 'stone', 12]]) {
    const { main } = things.find(t => t.airport === kind && t.main), parts = things.filter(t => t.airport === kind && Math.hypot(t.x - main.x, t.z - main.z) < 25);
    assert.strictEqual(ED.obstacleName(parts[0]), name);
    assert.strictEqual(ED.obstacleSound(parts[0]), sound);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const car = new ED.Car();
      car.placeAt(main.x - Math.sin(a) * reach, main.z - Math.cos(a) * reach, a);
      car.speed = 15;
      let crashed = false;
      for (let t = 0; t < 3 && !crashed; t += 1 / 60) {
        car.update(1 / 60, { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road');
        crashed = car.collideWithTrees(parts);
      }
      assert.ok(crashed, `drove through the ${name} from ${(a * 57.3).toFixed(0)} degrees`);
    }
  }
});

test('the models stand on the ground and are as big as what the car runs into', () => {
  const size = geometry => { geometry.computeBoundingBox(); return geometry.boundingBox; };
  const hangar = size(ED.hangarGeometry()), plane = size(ED.planeGeometry()), tower = size(ED.towerGeometry());
  for (const [name, box] of Object.entries({ hangar, plane, tower })) assert.ok(Math.abs(box.min.y) < 0.15, `${name} stands at ${box.min.y}`);
  assert.ok(Math.abs(hangar.max.z - 15) < 0.1 && Math.abs(hangar.min.z + 15) < 0.1 && hangar.max.y > 10 && hangar.max.y < 12, JSON.stringify(hangar));
  assert.ok(Math.abs(hangar.max.x - 12) < 0.5 && Math.abs(hangar.min.x + 12) < 0.1);
  assert.ok(plane.min.x > -15 && plane.max.x < 16 && Math.abs(plane.max.z - 15) < 0.1);
  // The roof goes all the way across: its highest points are in the middle, over the whole depth.
  const p = ED.hangarGeometry().attributes.position, top = [];
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 10.97) top.push([p.getX(i), p.getZ(i)]);
  assert.ok(top.some(([x]) => x > 11) && top.some(([x]) => x < -11) && top.every(([, z]) => Math.abs(z) < 2));
});

test('the world draws the runway, and takes it all away again on another course', () => {
  const scene = new THREE.Scene(), world = new ED.World(scene, track, SEED);
  for (let i = 0; i < 90; i++) world.update(0, 700);
  const using = material => { let n = 0; scene.traverse(o => { if (o.material === material) n++; }); return n; };
  for (const name of ['runway', 'paint', 'concrete', 'airport', 'lamp']) assert.ok(using(world.materials[name]) > 0, name);
  assert.strictEqual(using(world.materials.asphalt), 0);
  scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh) for (const v of o.geometry.attributes.position.array) if (!Number.isFinite(v)) assert.fail('a point that is not a number'); });
  world.setTrack(ED.createTrack(SEED, 'semi'));
  world.update(0, 0);
  for (const name of ['runway', 'concrete', 'airport']) assert.strictEqual(using(world.materials[name]), 0, name);
});
