// Self-driving among two-way traffic: it keeps its lane, follows at a safe gap and never hits anyone.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');
const { selfDriving, DT } = require('./selfdriving');

for (const courseId of ['mountain', 'country', 'runway']) {
  for (const automatic of [false, true]) {
    test(`self-driving on the ${courseId} course goes a long way without hitting traffic${automatic ? ', automatic' : ''}`, () => {
      const run = selfDriving(courseId, { traffic: true, automatic });
      let path = 0, lastX = run.car.x, lastZ = run.car.z;
      for (let t = 0; t < 200; t += DT) {
        run.step();
        path += Math.hypot(run.car.x - lastX, run.car.z - lastZ);
        lastX = run.car.x; lastZ = run.car.z;
      }
      const { stats, car, track } = run;
      const info = `${JSON.stringify(stats)} path ${path.toFixed(0)} m ${JSON.stringify(run.traffic.stats)}`;
      assert.strictEqual(stats.trafficHits, 0, 'hit traffic: ' + info);
      assert.strictEqual(run.traffic.stats.bumps, 0, 'traffic bumped: ' + info);
      assert.strictEqual(stats.offRoad + stats.crashes + stats.rescues + stats.fenceHits, 0, info);
      assert.ok(stats.worstOffset + car.spec.halfWidth < track.roadHalfWidth + 0.1, 'wheels off the edge: ' + info);
      assert.ok(stats.followed > 0, 'never had to follow anyone: ' + info);
      assert.ok(path > { mountain: 1800, country: 3000, runway: 5000 }[courseId], 'too slow: ' + info);
    });
  }
}

for (const vehicle of ED.VEHICLE_ORDER.filter(id => id !== 'car')) {
  test(`self-driving the ${vehicle} among traffic hits no one`, () => {
    for (const courseId of ['mountain', 'country', 'runway']) {
      const run = selfDriving(courseId, { traffic: true, vehicle });
      for (let t = 0; t < 100; t += DT) run.step();
      assert.strictEqual(run.stats.trafficHits + run.traffic.stats.bumps, 0, `${courseId}: ${JSON.stringify(run.stats)}`);
      assert.ok(run.car.z > 900, `${courseId}: only got to z=${run.car.z.toFixed(0)}`);
    }
  });
}

test('self-driving stops behind a stopped truck, waits without backing out, then follows it', () => {
  const run = selfDriving('mountain', { traffic: true });
  const { traffic, pilot, car } = run;
  traffic.clear();
  traffic.filled = true;
  traffic.spawnWait = Infinity;
  const truck = traffic.addVehicle('truck', 1, 160, 0.01);    // standing in the lane
  truck.speed = 0;
  let closest = Infinity;
  for (let t = 0; t < 60; t += DT) {
    run.step();
    traffic.spawnWait = Infinity;
    assert.notStrictEqual(pilot.state, 'back', 'it tried to back out');
    if (pilot.leader) closest = Math.min(closest, pilot.leader.gap);
  }
  assert.ok(Math.abs(car.speed) < 0.3, `still moving at ${car.speedKmh.toFixed(1)} km/h`);
  assert.ok(closest > 2 && closest < 15, `stopped ${closest.toFixed(1)} m behind`);
  assert.strictEqual(run.stats.trafficHits, 0);

  truck.cruise = 40 / 3.6;                                     // the truck drives off
  const startZ = car.z;
  for (let t = 0; t < 40; t += DT) { run.step(); traffic.spawnWait = Infinity; }
  assert.ok(car.z > startZ + 200, 'did not follow it');
  assert.strictEqual(run.stats.trafficHits, 0);
});
