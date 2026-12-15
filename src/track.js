// Where the road and the dirt path are. Pure math with no Three.js, so the car,
// the forest and the tests can all ask "what is under this point?".
//
// Coordinates: y is up and the road heads towards +z. The road's centre line is a
// smooth sum of sine waves, x = roadX(z), so it is defined for every z and never ends.
// Facing +z, the driver's left is +x and right is -x.
//
// Hills: the ground height is heightAt(x, z). It has two parts:
//   - the road's rise and fall, a sum of long, low sine waves along z. Each wave adds at
//     most amp / len to the slope, so adding them up gives the steepest the road can ever
//     be, and the courses keep that under GRADE_CAP. The whole landscape rises and falls
//     with it, so the road follows the big hills.
//   - smaller hills and bumps from noise, which are flattened out on and beside the road,
//     the dirt path and the spurs, and blend back in further away.
//
// The ocean road has the sea on its left (+x): past a fence beside the road the ground
// drops to a beach or a cliff and on under the water, at a fixed sea level below the
// road's lowest point. The fence is the line `coast.fenceOffset` metres from the road's
// centre line; nothing can cross it (see Car.collideWithFence).
(function (ED) {
  'use strict';

  const ROAD_HALF_WIDTH = 4;      // two 4 m lanes on the semi straight course
  const PATH_HALF_WIDTH = 1.6;    // dirt path beside the road
  const PATH_SIDE = -1;           // the path runs on the driver's right
  const SPUR_SPACING = 180;       // a dirt track links road and path this often
  const SPUR_HALF_WIDTH = 1.6;
  const GRADE_CAP = 0.1;          // the road never climbs or drops more than 10 m per 100 m
  const FLAT_SHOULDER = 3;        // metres of flat ground kept beside the road and paths ...
  const HILL_BLEND = 25;          // ... before the hills grow back to full size over this distance
  const SIDE_EASE = 6;            // metres; see stationShift() in createTrack

  // The three kinds of course. The road is a sum of sine waves; each bend is
  // { amp: metres sideways, len: metres along the road per radian }. Bigger amp over a
  // shorter len makes a tighter bend.
  const COURSES = {
    straight: {
      name: 'Straight',
      bends: [{ amp: 30, len: 420 }, { amp: 6, len: 140 }],    // long straights, very gentle bends
      roadHalfWidth: 4.5, pathOffset: 18,
      treesPerCell: 35, clearing: 4,
      fog: [60, 200], light: 1,
      // rise: the road's hills, { amp: metres up, len: metres along per radian }
      rise: [{ amp: 5, len: 220 }, { amp: 1.5, len: 80 }],                       // up to 4% slope
      hills: [{ amp: 3, size: 120 }, { amp: 0.8, size: 40 }],                     // gentle fields
    },
    semi: {
      name: 'Semi straight',
      bends: [{ amp: 40, len: 130 }, { amp: 14, len: 55 }, { amp: 5, len: 24 }],
      roadHalfWidth: ROAD_HALF_WIDTH, pathOffset: 16,
      treesPerCell: 45, clearing: 2.5,
      fog: [40, 160], light: 1,
      rise: [{ amp: 9, len: 180 }, { amp: 3, len: 70 }],                         // up to 9% slope
      hills: [{ amp: 6, size: 90 }, { amp: 1.5, size: 28 }],
    },
    forest: {
      name: 'Lost in the forest',
      bends: [{ amp: 22, len: 55 }, { amp: 9, len: 20 }, { amp: 2.5, len: 9 }],
      roadHalfWidth: 2.8, pathOffset: 14,                      // a narrow, twisty lane
      treesPerCell: 110, clearing: 1.2,                         // trees close to the edge
      fog: [12, 65], light: 0.5,                                // dark and misty
      rise: [{ amp: 5, len: 110 }, { amp: 1.5, len: 40 }, { amp: 0.2, len: 12 }], // short climbs and dips, up to 10%
      hills: [{ amp: 9, size: 60 }, { amp: 2.2, size: 22 }, { amp: 0.35, size: 7 }], // steep, bumpy ground
    },
    ocean: {
      name: 'Ocean road',
      bends: [{ amp: 30, len: 150 }, { amp: 8, len: 55 }],    // a winding coast road
      roadHalfWidth: ROAD_HALF_WIDTH, pathOffset: 16,
      treesPerCell: 16, clearing: 3, rockShare: 0.45,          // open land: few trees, some rocks
      fog: [80, 280], light: 1.1,                              // bright, and you can see far out to sea
      rise: [{ amp: 4, len: 150 }, { amp: 1.2, len: 50 }],     // up to 5% slope
      hills: [{ amp: 5, size: 90 }, { amp: 1.2, size: 25 }],
      // The sea's side (+1 is the driver's left), the gap from the road's edge to the
      // fence, how wide the slope from the fence down to the sea bed is, and how deep it gets.
      coast: { side: 1, fenceGap: 1.2, width: 32, seaDepth: 4 },
    },
  };
  const COURSE_ORDER = ['straight', 'semi', 'forest', 'ocean'];
  const SEA_BELOW_ROAD = 3;       // metres from the road's lowest point down to sea level
  const LAND_ABOVE_SEA = 1.5;     // inland hollows stop this far above the sea, so no lakes
  const DEFAULT_COURSE = 'semi';

  function createTrack(seed, courseId = DEFAULT_COURSE) {
    const course = COURSES[courseId];
    const rand = ED.mulberry32(seed);
    const randomPhase = () => rand() * Math.PI * 2;
    const roadHalfWidth = course.roadHalfWidth;

    const bends = course.bends.map(b => ({ ...b, phase: randomPhase() }));
    const pathWander = { amp: 4, len: 40, phase: randomPhase() };
    const spurOffset = rand() * SPUR_SPACING;
    const rise = course.rise.map(r => ({ ...r, phase: randomPhase() }));
    const hills = ED.hillNoise(Math.floor(rand() * 4294967296), course.hills);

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

    // The road's height and slope (rise per metre of z) along its centre line.
    const roadHeight = z => rise.reduce((y, r) => y + wave(z, r), 0);
    const roadGrade = z => rise.reduce((g, r) => g + waveSlope(z, r), 0);

    // How far a point is from the edge of the road, the path or a spur, whichever is nearest.
    function distanceFromWays(x, z) {
      const zs = nearestSpurZ(z), a = roadX(zs), b = pathX(zs);
      const dx = Math.max(0, Math.min(a, b) - x, x - Math.max(a, b));
      const dz = Math.max(0, Math.abs(z - zs) - SPUR_HALF_WIDTH);
      return Math.min(
        Math.abs(distanceFromRoad(x, z)) - roadHalfWidth,
        Math.abs(distanceFromPath(x, z)) - PATH_HALF_WIDTH,
        Math.sqrt(dx * dx + dz * dz));
    }

    // Where on the road (as a z) a point at signed distance d to the side lines up with.
    // On the road and its shoulder this is exact, so the road is level from side to side
    // even in a bend. Further out it eases off smoothly instead of growing for ever.
    const sideReach = roadHalfWidth + FLAT_SHOULDER;
    function stationShift(d) {
      const a = Math.abs(d);
      const reach = a <= sideReach ? a : sideReach + SIDE_EASE * Math.tanh((a - sideReach) / SIDE_EASE);
      return Math.sign(d) * reach;
    }

    // Ground height in metres at any point. The car, the trees, the road and the ground
    // mesh all use this, so they always agree.
    function heightAt(x, z) {
      const s = roadSlope(z), d = distanceFromRoad(x, z);
      const base = roadHeight(z + (s / Math.sqrt(1 + s * s)) * stationShift(d));
      if (coast) return coastHeight(x, z, base, coast.side * d);
      const hillShare = ED.smoothstep(FLAT_SHOULDER, FLAT_SHOULDER + HILL_BLEND, distanceFromWays(x, z));
      return hillShare > 0 ? base + hillShare * hills(x, z) : base;
    }

    // The ocean road: hills inland (never dipping into lakes), and on the sea side the
    // ground drops from the fence down to the sea bed. `seaward` is the distance from the
    // road's centre line towards the sea.
    function coastHeight(x, z, base, seaward) {
      if (seaward < 0) {
        const hillShare = ED.smoothstep(FLAT_SHOULDER, FLAT_SHOULDER + HILL_BLEND, distanceFromWays(x, z));
        return hillShare > 0 ? Math.max(base + hillShare * hills(x, z), coast.seaLevel + LAND_ABOVE_SEA) : base;
      }
      const drop = ED.smoothstep(coast.fenceOffset + 1, coast.fenceOffset + coast.width, seaward);
      return base + drop * (coast.seaLevel - coast.seaDepth - base);
    }

    // 0 on grass, 1 on the sand past the fence (for colouring the ground).
    const sandAt = (x, z) => (coast ? ED.smoothstep(coast.fenceOffset - 0.5, coast.fenceOffset + 2.5, coast.side * distanceFromRoad(x, z)) : 0);

    // The coast, on the ocean road only: which side the sea is, where the fence stands and
    // where the sea is.
    const lowestRoad = -course.rise.reduce((sum, r) => sum + r.amp, 0);
    const coast = course.coast && {
      side: course.coast.side,
      fenceOffset: roadHalfWidth + course.coast.fenceGap,
      seaLevel: lowestRoad - SEA_BELOW_ROAD,
      width: course.coast.width,
      seaDepth: course.coast.seaDepth,
    };

    // The steepest slope the road's waves can ever add up to.
    const maxRoadGrade = course.rise.reduce((g, r) => g + r.amp / r.len, 0);

    function surfaceAt(x, z) {
      if (Math.abs(distanceFromRoad(x, z)) <= roadHalfWidth) return 'road';
      if (Math.abs(distanceFromPath(x, z)) <= PATH_HALF_WIDTH || onSpur(x, z)) return 'dirt';
      return 'grass';
    }

    // True when no road, path or spur is within `margin` metres, so a tree may grow here.
    function isOpenGround(x, z, margin) {
      if (coast && coast.side * distanceFromRoad(x, z) > 0) return false;   // nothing grows on the sea side
      return Math.abs(distanceFromRoad(x, z)) > roadHalfWidth + margin &&
        Math.abs(distanceFromPath(x, z)) > PATH_HALF_WIDTH + margin &&
        !onSpur(x, z, margin);
    }

    return {
      courseId, course, roadHalfWidth,
      roadX, roadSlope, pathX, pathSlope,
      distanceFromRoad, distanceFromPath,
      spursBetween, surfaceAt, isOpenGround,
      heightAt, roadHeight, roadGrade, maxRoadGrade,
      coast, sandAt,
    };
  }

  Object.assign(ED, {
    createTrack, COURSES, COURSE_ORDER, DEFAULT_COURSE, ROAD_HALF_WIDTH, PATH_HALF_WIDTH, SPUR_HALF_WIDTH, GRADE_CAP,
  });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
