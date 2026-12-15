// Where the road and the dirt path are. Pure math with no Three.js, so the car,
// the forest and the tests can all ask "what is under this point?".
//
// Coordinates: y is up and the road heads towards +z. The road's centre line is a
// smooth sum of sine waves, x = roadX(z), so it is defined for every z and never ends.
// Facing +z, the driver's left is +x and right is -x.
(function (ED) {
  'use strict';

  const ROAD_HALF_WIDTH = 4;      // two 4 m lanes
  const PATH_HALF_WIDTH = 1.6;    // dirt path beside the road
  const PATH_SIDE = -1;           // the path runs on the driver's right
  const SPUR_SPACING = 180;       // a dirt track links road and path this often
  const SPUR_HALF_WIDTH = 1.6;

  function createTrack(seed) {
    const rand = ED.mulberry32(seed);
    const randomPhase = () => rand() * Math.PI * 2;

    // Long sweeping bends plus a few tighter ones.
    const bends = [
      { amp: 40, len: 130, phase: randomPhase() },
      { amp: 14, len: 55, phase: randomPhase() },
      { amp: 5, len: 24, phase: randomPhase() },
    ];
    const pathWander = { amp: 4, len: 40, phase: randomPhase() };
    const spurOffset = rand() * SPUR_SPACING;

    const wave = (z, w) => w.amp * Math.sin(z / w.len + w.phase);
    const waveSlope = (z, w) => (w.amp / w.len) * Math.cos(z / w.len + w.phase);

    const roadX = z => bends.reduce((x, b) => x + wave(z, b), 0);
    const roadSlope = z => bends.reduce((s, b) => s + waveSlope(z, b), 0); // dx/dz

    const pathX = z => roadX(z) + PATH_SIDE * (16 + wave(z, pathWander));
    const pathSlope = z => roadSlope(z) + PATH_SIDE * waveSlope(z, pathWander);

    // Signed distance from a line x = f(z), measured square to the line.
    // Positive means to the left of it (larger x).
    const distanceFrom = (x, centreX, slope) => (x - centreX) / Math.sqrt(1 + slope * slope);
    const distanceFromRoad = (x, z) => distanceFrom(x, roadX(z), roadSlope(z));
    const distanceFromPath = (x, z) => distanceFrom(x, pathX(z), pathSlope(z));

    const nearestSpurZ = z => Math.round((z - spurOffset) / SPUR_SPACING) * SPUR_SPACING + spurOffset;

    function spursBetween(z0, z1) {
      const list = [];
      for (let z = nearestSpurZ(z0) - SPUR_SPACING; z < z1; z += SPUR_SPACING) {
        if (z >= z0) list.push(z);
      }
      return list;
    }

    // Spurs run straight across from the road centre to the path centre.
    function onSpur(x, z, margin = 0) {
      const zs = nearestSpurZ(z);
      if (Math.abs(z - zs) > SPUR_HALF_WIDTH + margin) return false;
      const a = roadX(zs), b = pathX(zs);
      return x >= Math.min(a, b) - margin && x <= Math.max(a, b) + margin;
    }

    function surfaceAt(x, z) {
      if (Math.abs(distanceFromRoad(x, z)) <= ROAD_HALF_WIDTH) return 'road';
      if (Math.abs(distanceFromPath(x, z)) <= PATH_HALF_WIDTH || onSpur(x, z)) return 'dirt';
      return 'grass';
    }

    // True when no road, path or spur is within `margin` metres, so a tree may grow here.
    function isOpenGround(x, z, margin) {
      return Math.abs(distanceFromRoad(x, z)) > ROAD_HALF_WIDTH + margin &&
        Math.abs(distanceFromPath(x, z)) > PATH_HALF_WIDTH + margin &&
        !onSpur(x, z, margin);
    }

    return {
      roadX, roadSlope, pathX, pathSlope,
      distanceFromRoad, distanceFromPath,
      spursBetween, surfaceAt, isOpenGround,
    };
  }

  Object.assign(ED, { createTrack, ROAD_HALF_WIDTH, PATH_HALF_WIDTH, SPUR_HALF_WIDTH });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
