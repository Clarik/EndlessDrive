// A car (or other vehicle) on a course with self-driving on, run with the same pieces and in
// the same order as the game loop. Shared by the self-driving tests.
const ED = require('./load');

const DT = 1 / 60;
const SEED = 20261215;

// The trees in a cell never change, so each cell is only grown once per course.
const grown = new WeakMap();        // track -> Map of "x,z" -> trees
function treesIn(track, i, j) {
  if (!grown.has(track)) grown.set(track, new Map());
  const cells = grown.get(track), key = i + ',' + j;
  if (!cells.has(key)) cells.set(key, ED.treesForCell(track, SEED, i, j));
  return cells.get(key);
}

function treesNear(track, x, z) {
  const trees = [];
  for (let i = ED.cellOf(x) - 1; i <= ED.cellOf(x) + 1; i++) {
    for (let j = ED.cellOf(z) - 1; j <= ED.cellOf(z) + 1; j++) trees.push(...treesIn(track, i, j));
  }
  return trees;
}

// Sets up a car on a course with self-driving on, and returns a step function.
// With traffic: true, there is two-way traffic too (on the courses that have it).
function selfDriving(courseId, { automatic = false, x, z = 0, heading, vehicle = 'car', traffic: withTraffic = false } = {}) {
  const track = ED.createTrack(SEED, courseId);
  const car = new ED.Car(ED.VEHICLES[vehicle]);
  car.ground = track;
  const gearbox = new ED.Gearbox(car);
  if (automatic) gearbox.toggleAutomatic();
  const wheel = new ED.SteeringWheel();
  const rescue = new ED.RoadRescue();
  const pilot = new ED.Autopilot(gear => gearbox.choose(gear));
  car.placeAt(x ?? track.roadX(z) - track.roadHalfWidth / 2, z, heading ?? Math.atan(track.roadSlope(z)));
  pilot.setActive(true);
  const traffic = withTraffic ? new ED.Traffic(SEED) : null;
  if (traffic) traffic.setTrack(track);
  const stats = { crashes: 0, fenceHits: 0, offRoad: 0, rescues: 0, worstOffset: 0, topKmh: 0, trafficHits: 0, followed: 0 };

  function putOnRoad() {
    const spot = ED.roadSpotNear(track, car);
    car.placeAt(spot.x, spot.z, spot.heading);
    if (traffic) traffic.clearNear(spot.x, spot.z, 25);
    gearbox.putInNeutral();
    pilot.reset();
    stats.rescues++;
  }

  function step() {
    const drive = pilot.drive(DT, car, track, gearbox, traffic);
    if (pilot.leader) stats.followed++;
    wheel.angle = drive.wheelAngle;
    const throttle = gearbox.update(DT, drive.throttle);
    car.update(DT, { ...drive, throttle, shifting: drive.shifting || gearbox.shifting }, track.surfaceAt(car.x, car.z));
    if (traffic) stats.trafficHits += traffic.update(DT, car, (x, z) => treesNear(track, x, z)).length;
    if (car.collideWithTrees(treesNear(track, car.x, car.z))) { stats.crashes++; pilot.noteCrash(); }
    if (car.collideWithFence && car.collideWithFence(track)) { stats.fenceHits++; pilot.noteCrash(); }
    if (rescue.update(DT, track.distanceFromRoad(car.x, car.z)) || pilot.wantsRescue) putOnRoad();
    const offset = Math.abs(track.distanceFromRoad(car.x, car.z));
    stats.worstOffset = Math.max(stats.worstOffset, offset);
    if (offset > track.roadHalfWidth) stats.offRoad++;
    stats.topKmh = Math.max(stats.topKmh, car.speedKmh);
  }
  return { track, car, gearbox, pilot, stats, step, traffic };
}

module.exports = { selfDriving, treesNear, DT, SEED };
