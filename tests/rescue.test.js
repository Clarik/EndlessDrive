const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

test('no warning near the road', () => {
  const rescue = new ED.RoadRescue();
  assert.strictEqual(rescue.update(1, 100), false);
  assert.strictEqual(rescue.secondsLeft, null);
});

test('too far away for 10 seconds puts the car back', () => {
  const rescue = new ED.RoadRescue();
  let teleported = false, t = 0;
  while (!teleported && t < 20) { teleported = rescue.update(0.1, -200); t += 0.1; }
  assert.ok(teleported);
  assert.ok(Math.abs(t - 10) < 0.15, `took ${t} s`);
});

test('coming back in time cancels the countdown', () => {
  const rescue = new ED.RoadRescue();
  for (let t = 0; t < 8; t += 0.1) rescue.update(0.1, 160);
  assert.ok(rescue.secondsLeft > 0);
  assert.strictEqual(rescue.update(0.1, 140), false);
  assert.strictEqual(rescue.secondsLeft, null);
});

test('the car lands on the road centre, facing along it the way it was going', () => {
  const track = ED.createTrack(3);
  const car = new ED.Car();
  car.placeAt(track.roadX(500) + 300, 500, Math.PI);   // far away, facing -z
  const spot = ED.roadSpotNear(track, car);
  assert.strictEqual(track.surfaceAt(spot.x, spot.z), 'road');
  assert.ok(Math.abs(track.distanceFromRoad(spot.x, spot.z)) < 0.01);
  assert.ok(Math.cos(spot.heading) < 0, 'still facing -z');
});
