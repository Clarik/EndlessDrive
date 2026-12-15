// The Mountain road and the Normal road: their land, guardrail, houses and street lights.
const test = require('node:test');
const assert = require('node:assert');
require('../vendor/three/three.js');
const ED = require('./load');
const THREE = globalThis.THREE;

const SEED = 20261215;

test('the mountain road has a rock face on the right and a drop past a guardrail on the left', () => {
  const track = ED.createTrack(SEED, 'mountain');
  const { fence, mountainside: side } = track;
  assert.strictEqual(track.course.name, 'Mountain road');
  assert.strictEqual(fence.side, 1);
  assert.ok(fence.fenceOffset > track.roadHalfWidth && fence.fenceOffset < track.roadHalfWidth + 2);
  assert.strictEqual(track.hasPath, false);
  assert.ok(track.maxRoadGrade > 0.095 && track.maxRoadGrade <= ED.GRADE_CAP, 'the steepest road the cap allows');
  for (let z = -2000; z < 2000; z += 13) {
    const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s);
    const at = d => track.heightAt(track.roadX(z) + d * n, z - d * s * n);
    const road = at(0);
    assert.ok(at(-(track.roadHalfWidth + 15)) > road + side.cliffHeight - 8, `no rock face at z=${z}`);
    assert.ok(at(fence.fenceOffset + 50) < road - 15, `no drop at z=${z}`);
    assert.strictEqual(track.surfaceAt(track.pathX(z), z), 'grass', 'no dirt path');
    assert.ok(track.groundColourAt(track.roadX(z) - 20, z)[0] > 0.35, 'the rock face is grey rock');
  }
});

test('nothing gets past the mountain guardrail', () => {
  const track = ED.createTrack(SEED, 'mountain');
  for (const id of ED.VEHICLE_ORDER) {
    const car = new ED.Car(ED.VEHICLES[id]);
    car.ground = track;
    const z = 600;
    car.placeAt(track.roadX(z), z, Math.atan(track.roadSlope(z)) + 1.2);    // turned towards the drop
    car.speed = 30;
    for (let t = 0; t < 4; t += 1 / 60) {
      car.update(1 / 60, { throttle: 1, brake: 0, handbrake: false, wheelAngle: -200, shifting: false }, track.surfaceAt(car.x, car.z));
      car.collideWithFence(track);
      assert.ok(track.distanceFromRoad(car.x, car.z) < track.fence.fenceOffset, `${id} went over the edge`);
    }
  }
});

test('the normal road runs through fields, with houses near it and street lights along the right', () => {
  const track = ED.createTrack(SEED, 'country');
  assert.strictEqual(track.course.name, 'Normal road');
  assert.ok(track.fence === null && track.coast === undefined);
  const colours = new Set();
  for (let z = 0; z < 2000; z += 35) colours.add(track.groundColourAt(track.roadX(z) + 60, z).join());
  assert.ok(colours.size >= 3, 'fields of different colours');

  let houses = 0, poles = 0;
  for (let cx = -3; cx <= 3; cx++) {
    for (let cz = -8; cz <= 8; cz++) {
      for (const item of ED.treesForCell(track, SEED, cx, cz)) {
        const d = track.distanceFromRoad(item.x, item.z);
        if (item.house) {
          houses++;
          assert.ok(Math.abs(d) > track.roadHalfWidth + ED.HOUSE_RADIUS + 5, 'a house on the road');
          assert.strictEqual(track.surfaceAt(item.x, item.z), 'grass');
          assert.ok(Math.abs(track.distanceFromPath(item.x, item.z)) > ED.HOUSE_RADIUS + 2, 'a house on the path');
        }
        if (item.pole) {
          poles++;
          assert.ok(d < -track.roadHalfWidth && d > -track.roadHalfWidth - 2, 'a street light away from the right edge');
        }
      }
    }
  }
  // About one light every 45 m along the 850 m of road in those cells.
  assert.ok(poles > 14 && poles < 22, `${poles} street lights`);
  assert.ok(houses >= 8, `${houses} houses`);
});

test('a street light or house stops the car like a tree', () => {
  const track = ED.createTrack(SEED, 'country');
  const pole = ED.treesForCell(track, SEED, ED.cellOf(track.roadX(100)), ED.cellOf(100)).find(i => i.pole)
    || ED.treesForCell(track, SEED, ED.cellOf(track.roadX(150)), ED.cellOf(150)).find(i => i.pole);
  assert.ok(pole);
  const car = new ED.Car();
  car.ground = track;
  car.placeAt(pole.x - 2, pole.z, Math.PI / 2);   // facing +x, straight at it
  car.speed = 10;
  assert.ok(car.collideWithTrees([pole]) || car.x < pole.x, 'drove through the pole');
});

test('the world draws the guardrail and peaks on the mountain, and houses and lights on the normal road', () => {
  const count = (scene, test) => { let n = 0; scene.traverse(o => { if (test(o)) n++; }); return n; };
  const mountainScene = new THREE.Scene();
  const mountain = ED.createTrack(SEED, 'mountain');
  const world = new ED.World(mountainScene, mountain, SEED);
  world.update(mountain.roadX(0), 0);
  assert.ok(world.peaks && world.peaks.parent === mountainScene, 'peaks shown');
  assert.ok(count(mountainScene, o => o.isInstancedMesh && o.geometry === world.postGeometry) > 0, 'guardrail posts');

  const country = ED.createTrack(SEED, 'country');
  world.setTrack(country);
  assert.strictEqual(world.peaks, null, 'no peaks off the mountain');
  world.update(country.roadX(0), 0);
  assert.ok(count(mountainScene, o => o.isInstancedMesh && o.material === world.materials.roof) > 0, 'houses');
  assert.ok(count(mountainScene, o => o.isInstancedMesh && o.material === world.materials.lamp) > 0, 'street lights');
  assert.strictEqual(count(mountainScene, o => o.isInstancedMesh && o.geometry === world.postGeometry), 0, 'no guardrail');
});
