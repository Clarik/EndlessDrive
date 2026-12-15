// Where the road and the dirt path are. Pure math with no Three.js, so the car,
// the forest and the tests can all ask "what is under this point?".
//
// Coordinates: y is up and the road heads towards +z. The road's centre line is a
// smooth sum of sine waves, x = roadX(z), so it is defined for every z and never ends.
// Facing +z, the driver's left is +x and right is -x.
(function (ED) {
  'use strict';

  const ROAD_HALF_WIDTH = 4;      // two 4 m lanes on the semi straight course
  const PATH_HALF_WIDTH = 1.6;    // dirt path beside the road
  const PATH_SIDE = -1;           // the path runs on the driver's right
  const SPUR_SPACING = 180;       // a dirt track links road and path this often
  const SPUR_HALF_WIDTH = 1.6;

  // The three kinds of course. The road is a sum of sine waves; each bend is
  // { amp: metres sideways, len: metres along the road per radian }. Bigger amp over a
  // shorter len makes a tighter bend.
  const COURSES = {
    straight: {
      name: 'Straight',
      bends: [{ amp: 30, len: 420 }, { amp: 6, len: 140 }],    // long straights, very gentle bends
      roadHalfWidth: 4.5, pathOffset: 18,
      treesPerCell: 35, clearing: 4,
      fog: [60, 220], light: 1,
    },
    semi: {
      name: 'Semi straight',
      bends: [{ amp: 40, len: 130 }, { amp: 14, len: 55 }, { amp: 5, len: 24 }],
      roadHalfWidth: ROAD_HALF_WIDTH, pathOffset: 16,
      treesPerCell: 45, clearing: 2.5,
      fog: [40, 160], light: 1,
    },
    forest: {
      name: 'Lost in the forest',
      bends: [{ amp: 22, len: 55 }, { amp: 9, len: 20 }, { amp: 2.5, len: 9 }],
      roadHalfWidth: 2.8, pathOffset: 14,                      // a narrow, twisty lane
      treesPerCell: 110, clearing: 1.2,                         // trees close to the edge
      fog: [12, 65], light: 0.5,                                // dark and misty
    },
  };
  const COURSE_ORDER = ['straight', 'semi', 'forest'];
  const DEFAULT_COURSE = 'semi';

  function createTrack(seed, courseId = DEFAULT_COURSE) {
    const course = COURSES[courseId];
    const rand = ED.mulberry32(seed);
    const randomPhase = () => rand() * Math.PI * 2;
    const roadHalfWidth = course.roadHalfWidth;

    const bends = course.bends.map(b => ({ ...b, phase: randomPhase() }));
    const pathWander = { amp: 4, len: 40, phase: randomPhase() };
    const spurOffset = rand() * SPUR_SPACING;

    const wave = (z, w) => w.amp * Math.sin(z / w.len + w.phase);
    const waveSlope = (z, w) => (w.amp / w.len) * Math.cos(z / w.len + w.phase);

    const roadX = z => bends.reduce((x, b) => x + wave(z, b), 0);
    const roadSlope = z => bends.reduce((s, b) => s + waveSlope(z, b), 0); // dx/dz

    const pathX = z => roadX(z) + PATH_SIDE * (course.pathOffset + wave(z, pathWander));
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
      if (Math.abs(distanceFromRoad(x, z)) <= roadHalfWidth) return 'road';
      if (Math.abs(distanceFromPath(x, z)) <= PATH_HALF_WIDTH || onSpur(x, z)) return 'dirt';
      return 'grass';
    }

    // True when no road, path or spur is within `margin` metres, so a tree may grow here.
    function isOpenGround(x, z, margin) {
      return Math.abs(distanceFromRoad(x, z)) > roadHalfWidth + margin &&
        Math.abs(distanceFromPath(x, z)) > PATH_HALF_WIDTH + margin &&
        !onSpur(x, z, margin);
    }

    return {
      courseId, course, roadHalfWidth,
      roadX, roadSlope, pathX, pathSlope,
      distanceFromRoad, distanceFromPath,
      spursBetween, surfaceAt, isOpenGround,
    };
  }

  Object.assign(ED, {
    createTrack, COURSES, COURSE_ORDER, DEFAULT_COURSE, ROAD_HALF_WIDTH, PATH_HALF_WIDTH, SPUR_HALF_WIDTH,
  });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
