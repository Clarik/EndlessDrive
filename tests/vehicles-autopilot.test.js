// Self-driving with every vehicle on every course (the car is in autopilot.test.js).
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');
const { selfDriving, DT } = require('./selfdriving');

for (const vehicle of ED.VEHICLE_ORDER.filter(id => id !== 'car')) {
  for (const courseId of ED.COURSE_ORDER) {
    // The automatic on one course is enough: the gearbox is the same for all.
    for (const automatic of courseId === 'semi' ? [false, true] : [false]) {
      test(`self-driving the ${vehicle} keeps to the road on ${courseId}${automatic ? ', automatic' : ''}`, () => {
        const run = selfDriving(courseId, { vehicle, automatic });
        let path = 0, lastX = run.car.x, lastZ = run.car.z;
        for (let t = 0; t < 100; t += DT) {
          run.step();
          path += Math.hypot(run.car.x - lastX, run.car.z - lastZ);
          lastX = run.car.x; lastZ = run.car.z;
        }
        const { stats, car, track } = run;
        const info = `${JSON.stringify(stats)} path ${path.toFixed(0)} m, gear ${car.gear}`;
        assert.strictEqual(stats.offRoad, 0, 'left the road: ' + info);
        assert.ok(stats.worstOffset + car.spec.halfWidth < track.roadHalfWidth + 0.1, 'wheels off the edge: ' + info);
        assert.strictEqual(stats.crashes + stats.rescues + stats.fenceHits, 0, info);
        assert.ok(path > 600, 'too slow: ' + info);
        assert.ok(car.z > 0, 'went the wrong way');
      });
    }
  }
}
