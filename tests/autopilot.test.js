// Self-driving, run with the same pieces and in the same order as the game loop.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');
const { selfDriving, DT, SEED } = require('./selfdriving');

for (const courseId of ED.COURSE_ORDER) {
  for (const automatic of [false, true]) {
    test(`self-driving keeps to the road on ${courseId}, ${automatic ? 'automatic' : 'manual'} gearbox`, () => {
      const run = selfDriving(courseId, { automatic });
      let path = 0, lastX = run.car.x, lastZ = run.car.z;
      for (let t = 0; t < 150; t += DT) {
        run.step();
        path += Math.hypot(run.car.x - lastX, run.car.z - lastZ);
        lastX = run.car.x; lastZ = run.car.z;
      }
      const { stats, car } = run;
      const info = `${JSON.stringify(stats)} path ${path.toFixed(0)} m, gear ${car.gear}`;
      assert.strictEqual(stats.offRoad, 0, 'left the road: ' + info);
      // The whole car, not only its middle, stays on the tarmac (it is 1.8 m wide).
      assert.ok(stats.worstOffset + 0.9 < run.track.roadHalfWidth + 0.1, 'wheels off the edge: ' + info);
      assert.strictEqual(stats.crashes + stats.rescues, 0, info);
      const minimum = { straight: 4000, semi: 2800, forest: 1800, ocean: 3000, mountain: 1800, country: 3500, runway: 4500 }[courseId];
      assert.ok(path > minimum, 'too slow: ' + info);
      assert.ok(car.z > 0, 'went the wrong way');
      if (!automatic) assert.ok(['3', '4', '5'].includes(car.gear) || courseId === 'forest', info);
      if (process.env.SHOW) console.log(courseId, automatic, info);
    });
  }
}

test('self-driving gets back to the road from the forest, backing out of trees if needed', () => {
  for (const courseId of ED.COURSE_ORDER) {
    const track = ED.createTrack(SEED, courseId);
    // Start 60 m off the road, facing straight away from it.
    const run = selfDriving(courseId, { x: track.roadX(500) + 60, z: 500, heading: Math.PI / 2 });
    let onRoadFor = 0;
    for (let t = 0; t < 90 && onRoadFor < 3; t += DT) {
      run.step();
      onRoadFor = Math.abs(track.distanceFromRoad(run.car.x, run.car.z)) < track.roadHalfWidth ? onRoadFor + DT : 0;
    }
    assert.ok(onRoadFor >= 3, `${courseId}: never got back on the road ${JSON.stringify(run.stats)}`);
  }
});

test('after hitting a tree, self-driving reverses and carries on', () => {
  const track = ED.createTrack(SEED, 'forest');
  const z = 300;
  const tree = { x: track.roadX(z + 8) - track.roadHalfWidth / 2, z: z + 8, radius: 0.4 };
  const run = selfDriving('forest', { z });
  const pilot = run.pilot, car = run.car;
  let reversed = false;
  for (let t = 0; t < 20; t += DT) {
    const drive = pilot.drive(DT, car, track, run.gearbox);
    car.update(DT, { ...drive }, 'road');
    if (car.collideWithTrees([tree])) pilot.noteCrash();
    if (car.gear === 'R' && car.speed < -0.5) reversed = true;
  }
  assert.ok(reversed, 'never backed out');
  assert.ok(car.z > tree.z + 20, `stuck at the tree (z ${car.z.toFixed(1)})`);
});

test('in a manual car it changes gear itself, and the stick and wheel show it', () => {
  const run = selfDriving('semi');
  const gears = new Set();
  let turned = false;
  for (let t = 0; t < 40; t += DT) {
    run.step();
    gears.add(run.car.gear);
    if (Math.abs(run.pilot.wheelAngle) > 5) turned = true;
  }
  for (const g of ['1', '2', '3', '4']) assert.ok(gears.has(g), `never used ${g}: ${[...gears]}`);
  assert.ok(turned, 'the wheel never moved');
});
