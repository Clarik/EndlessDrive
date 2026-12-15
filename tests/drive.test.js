// Drives the car for a while with a simple autopilot, using the same pieces the game
// loop uses (track, forest, car, rescue), to check the road can be driven end to end.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const DT = 1 / 60;
const SEED = 99;

function treesNear(track, x, z) {
  const trees = [];
  for (let i = ED.cellOf(x) - 1; i <= ED.cellOf(x) + 1; i++) {
    for (let j = ED.cellOf(z) - 1; j <= ED.cellOf(z) + 1; j++) trees.push(...ED.treesForCell(track, SEED, i, j));
  }
  return trees;
}

test('an autopilot can follow the road through all the gears without crashing', () => {
  const track = ED.createTrack(SEED);
  const car = new ED.Car();
  car.placeAt(track.roadX(0) - 2, 0, Math.atan(track.roadSlope(0)));
  car.ground = track;
  car.placeAt(car.x, car.z, car.heading);
  let crashes = 0, crests = 0, lastGrade = 0;

  for (let t = 0; t < 90; t += DT) {
    // Aim at a point on the right-hand lane a little way ahead.
    const lookZ = car.z + 12;
    const aimX = track.roadX(lookZ) - 2;
    const wanted = Math.atan2(aimX - car.x, lookZ - car.z);
    const wheelAngle = Math.max(-450, Math.min(450, -(wanted - car.heading) * 600));
    const kmh = car.speedKmh;
    const gear = kmh < 15 ? '1' : kmh < 35 ? '2' : kmh < 55 ? '3' : kmh < 75 ? '4' : '5';
    if (gear !== car.gear) car.setGear(gear);

    car.update(DT, { throttle: kmh < 80 ? 1 : 0, brake: 0, handbrake: false, wheelAngle, shifting: false },
      track.surfaceAt(car.x, car.z));
    if (car.collideWithTrees(treesNear(track, car.x, car.z))) crashes++;
    assert.strictEqual(car.y, track.heightAt(car.x, car.z), 'the car left the ground');
    if (lastGrade > 0 && car.grade <= 0) crests++;
    lastGrade = car.grade;
  }

  assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z));
  assert.strictEqual(crashes, 0);
  assert.strictEqual(track.surfaceAt(car.x, car.z), 'road');
  assert.ok(car.z > 1200, `only got to z=${car.z.toFixed(0)}`);
  assert.strictEqual(car.gear, '5');
  assert.ok(crests >= 2, 'drove over hill tops');
});
