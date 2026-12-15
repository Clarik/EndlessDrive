// The ocean road: the sea, the beach and the fence along the sea side.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215;
const track = ED.createTrack(SEED, 'ocean');
const { coast } = track;

// How far the body pokes past the fence (negative: it is clear of it).
function pastFence(car) {
  const { circles, radius } = car.spec.body;
  return Math.max(...circles.map(offset => {
    const cx = car.x + Math.sin(car.heading) * offset, cz = car.z + Math.cos(car.heading) * offset;
    return coast.side * track.distanceFromRoad(cx, cz) + radius - coast.fenceOffset;
  }));
}

test('the ocean road has the sea on the left, below the road, with the fence just past the edge', () => {
  assert.ok(ED.COURSE_ORDER.includes('ocean'));
  assert.strictEqual(track.course.name, 'Ocean road');
  assert.strictEqual(coast.side, 1);
  assert.ok(coast.fenceOffset > track.roadHalfWidth && coast.fenceOffset < track.roadHalfWidth + 2);
  assert.ok(track.maxRoadGrade <= ED.GRADE_CAP);
  for (let z = -3000; z < 3000; z += 7) {
    const roadY = track.heightAt(track.roadX(z), z);
    assert.ok(roadY > coast.seaLevel + 2, `road at the sea at z=${z}`);
    // Past the fence the ground drops under the sea.
    const outX = track.roadX(z) + (coast.fenceOffset + coast.width + 5) * coast.side;
    assert.ok(track.heightAt(outX, z) < coast.seaLevel - 1, `no sea at z=${z}`);
    // Inland there are hills, but no hollow goes under the sea.
    for (const inland of [20, 60, 120]) {
      assert.ok(track.heightAt(track.roadX(z) - inland, z) > coast.seaLevel + 1, `lake inland at z=${z}`);
    }
  }
});

test('trees and rocks grow only inland', () => {
  let rocks = 0, trees = 0;
  for (let cx = -3; cx <= 3; cx++) {
    for (let cz = -6; cz <= 6; cz++) {
      for (const item of ED.treesForCell(track, SEED, cx, cz)) {
        assert.ok(coast.side * track.distanceFromRoad(item.x, item.z) < -track.roadHalfWidth, 'something grows on the sea side');
        if (item.rock) rocks++; else trees++;
      }
    }
  }
  assert.ok(rocks > 10 && trees > 10, `${rocks} rocks, ${trees} trees`);
});

// Every vehicle, flat out, at the fence from steep to shallow angles, holding the wheel
// towards the sea, with the game's normal frame time and its longest allowed one.
for (const id of ED.VEHICLE_ORDER) {
  test(`the ${id} can't get past the fence, whatever the speed or angle`, () => {
    for (const dt of [1 / 60, 0.05]) {
      for (const degrees of [90, 60, 30, 10]) {
        const car = new ED.Car(ED.VEHICLES[id]);
        car.ground = track;
        const z = 400, along = Math.atan(track.roadSlope(z));
        car.placeAt(track.roadX(z), z, along + degrees * Math.PI / 180);   // turned left, towards the sea
        car.setGear('5');
        car.speed = 250 / 3.6;
        let worst = -Infinity, hits = 0;
        for (let t = 0; t < 4; t += dt) {
          car.update(dt, { throttle: 1, brake: 0, handbrake: false, wheelAngle: -200, shifting: false }, 'road');
          if (car.collideWithFence(track)) hits++;
          worst = Math.max(worst, pastFence(car));
        }
        const info = `${id} at ${degrees} deg, dt ${dt.toFixed(3)}: ${worst.toFixed(4)} m past the fence`;
        assert.ok(worst < 1e-6, info);
        assert.ok(coast.side * track.distanceFromRoad(car.x, car.z) < coast.fenceOffset, info);
        if (degrees >= 60) assert.ok(hits >= 1, `${info}, no hard hit`);
      }
    }
  });
}

test('hitting the fence straight on stops you; a glancing blow scrapes along it', () => {
  const hit = degrees => {
    const car = new ED.Car();
    car.ground = track;
    const z = 400, along = Math.atan(track.roadSlope(z));
    car.placeAt(track.roadX(z) + 3, z, along + degrees * Math.PI / 180);
    car.speed = 25;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      car.update(1 / 60, { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road');
      car.collideWithFence(track);
    }
    return { speed: car.speed, z: car.z - z };
  };
  assert.ok(hit(90).speed < 0.5, 'straight on');
  const glancing = hit(15);
  assert.ok(glancing.speed > 15 && glancing.z > 8, `glancing: ${glancing.speed.toFixed(1)} m/s`);
});

test('the fence lets you drive away again, and other courses have no fence', () => {
  const car = new ED.Car();
  car.ground = track;
  const z = 400, along = Math.atan(track.roadSlope(z));
  car.placeAt(track.roadX(z), z, along + Math.PI / 2);
  car.speed = 20;
  for (let t = 0; t < 1; t += 1 / 60) { car.update(1 / 60, { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road'); car.collideWithFence(track); }
  car.setGear('R');
  for (let t = 0; t < 2; t += 1 / 60) { car.update(1 / 60, { throttle: 1, brake: 0, handbrake: false, wheelAngle: 0, shifting: false }, 'road'); car.collideWithFence(track); }
  assert.ok(pastFence(car) < -1, 'backed away from the fence');
  assert.strictEqual(ED.createTrack(SEED, 'semi').coast, undefined);
  assert.strictEqual(car.collideWithFence(ED.createTrack(SEED, 'semi')), false);
});

test('fish swim under the water past the beach, and jumping fish come out of it', () => {
  require('../vendor/three/three.js');
  const THREE = globalThis.THREE;
  const scene = new THREE.Scene();
  const ocean = new ED.Ocean(scene, SEED);
  ocean.setTrack(track);
  assert.ok(scene.children.includes(ocean.water) && scene.children.includes(ocean.fish));
  const car = new ED.Car();
  car.ground = track;
  car.placeAt(track.roadX(0), 0, Math.atan(track.roadSlope(0)));

  let highest = -Infinity, jumpsSeen = 0;
  for (let step = 0; step < 1200; step++) {        // 20 s, driving along at 25 m/s
    car.z += 25 / 60;
    car.x = track.roadX(car.z);
    ocean.update(1 / 60, car);
    for (const fish of ocean.fishPlacements(car.z)) {
      const seaward = coast.side * track.distanceFromRoad(fish.x, fish.z);
      assert.ok(seaward > coast.fenceOffset + coast.width, 'a fish on the beach');
      assert.ok(track.heightAt(fish.x, fish.z) < fish.y - 0.5, 'a fish in the sea bed');
      assert.ok(Math.abs(fish.z - car.z) < 200, 'a fish far from the car');
      highest = Math.max(highest, fish.y - coast.seaLevel);
    }
    jumpsSeen = Math.max(jumpsSeen, ocean.jumps.length);
  }
  const schoolFish = ocean.fishPlacements(car.z).slice(0, 8 * 7);
  assert.ok(schoolFish.every(f => f.y < coast.seaLevel - 0.2), 'the schools stay under the water');
  assert.ok(highest > 1.2, `jumps reach ${highest.toFixed(1)} m out of the water`);
  assert.ok(jumpsSeen >= 1);

  ocean.setTrack(ED.createTrack(SEED, 'semi'));    // no sea on the other courses
  assert.ok(!scene.children.includes(ocean.water) && !scene.children.includes(ocean.fish));
});

test('the world on the ocean road has the fence, sand and rocks', () => {
  require('../vendor/three/three.js');
  const THREE = globalThis.THREE;
  const scene = new THREE.Scene();
  const world = new ED.World(scene, track, SEED);
  world.update(track.roadX(0), 0);
  let posts = 0, sandy = false, rocks = 0;
  for (const piece of world.roadPieces.values()) {
    for (const mesh of piece.children) if (mesh.isInstancedMesh) posts += mesh.count;
  }
  for (const mesh of world.groundCells.values()) {
    const colours = mesh.geometry.attributes.color;
    if (colours && Array.from(colours.array).some((v, i) => i % 3 === 0 && v > 0.8)) sandy = true;
  }
  for (const cell of world.treeCells.values()) rocks += cell.trees.filter(t => t.rock).length;
  assert.ok(posts > 100, `${posts} fence posts`);
  assert.ok(sandy, 'no sand');
  assert.ok(rocks > 0, 'no rocks');
});
