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
//
// The mountain road has a rock face rising on the driver's right and a drop on the left,
// with a guardrail along the drop that works like the sea fence (track.fence). The normal
// road runs through flat farmland with fields, houses and street lights. Both have
// two-way traffic (see traffic.js).
//
// The runway is a wide, straight, flat airport runway, with concrete aprons on both sides
// (see airport.js) and short taxiways from it to them. All of that counts as road.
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
      treesPerCell: 35, clearing: 4, leafyShare: 0.35,
      fog: [60, 200], light: 1,
      // rise: the road's hills, { amp: metres up, len: metres along per radian }
      rise: [{ amp: 5, len: 220 }, { amp: 1.5, len: 80 }],                       // up to 4% slope
      hills: [{ amp: 3, size: 120 }, { amp: 0.8, size: 40 }],                     // gentle fields
    },
    semi: {
      name: 'Semi straight',
      bends: [{ amp: 40, len: 130 }, { amp: 14, len: 55 }, { amp: 5, len: 24 }],
      roadHalfWidth: ROAD_HALF_WIDTH, pathOffset: 16,
      treesPerCell: 45, clearing: 2.5, leafyShare: 0.25,
      fog: [40, 160], light: 1,
      rise: [{ amp: 9, len: 180 }, { amp: 3, len: 70 }],                         // up to 9% slope
      hills: [{ amp: 6, size: 90 }, { amp: 1.5, size: 28 }],
    },
    forest: {
      name: 'Lost in the forest',
      bends: [{ amp: 22, len: 55 }, { amp: 9, len: 20 }, { amp: 2.5, len: 9 }],
      roadHalfWidth: 2.8, pathOffset: 14,                      // a narrow, twisty lane
      treesPerCell: 110, clearing: 1.2,                         // trees close to the edge
      fog: [12, 65], light: 0.5, clouds: 0.75,                  // dark and misty
      rise: [{ amp: 5, len: 110 }, { amp: 1.5, len: 40 }, { amp: 0.2, len: 12 }], // short climbs and dips, up to 10%
      hills: [{ amp: 9, size: 60 }, { amp: 2.2, size: 22 }, { amp: 0.35, size: 7 }], // steep, bumpy ground
    },
    ocean: {
      name: 'Ocean road',
      bends: [{ amp: 30, len: 150 }, { amp: 8, len: 55 }],    // a winding coast road
      roadHalfWidth: ROAD_HALF_WIDTH, pathOffset: 16,
      treesPerCell: 16, clearing: 3, rockShare: 0.45, leafyShare: 0.4,   // open land: few trees, some rocks
      fog: [80, 280], light: 1.1, clouds: 0.35,                // bright, and you can see far out to sea
      rise: [{ amp: 4, len: 150 }, { amp: 1.2, len: 50 }],     // up to 5% slope
      hills: [{ amp: 5, size: 90 }, { amp: 1.2, size: 25 }],
      // The sea's side (+1 is the driver's left), the gap from the road's edge to the
      // fence, how wide the slope from the fence down to the sea bed is, and how deep it gets.
      coast: { side: 1, fenceGap: 1.2, width: 32, seaDepth: 4 },
    },
    mountain: {
      name: 'Mountain road',
      bends: [{ amp: 30, len: 70 }, { amp: 11, len: 28 }, { amp: 2, len: 12 }],   // tight bends
      roadHalfWidth: 3.75, pathOffset: 16, noPath: true,       // two 3.75 m lanes, no dirt path
      treesPerCell: 40, clearing: 3, rockShare: 0.3, pines: true,
      fog: [90, 320], light: 1.05,                              // clear air: you see the peaks
      rise: [{ amp: 12.5, len: 140 }, { amp: 0.6, len: 60 }],  // the steepest the cap allows (9.9%)
      hills: [{ amp: 10, size: 80 }, { amp: 3, size: 25 }],     // rocky slopes
      // The drop's side (+1 is the driver's left), the gap from the road's edge to the
      // guardrail, and how high the rock face is on the other side and how deep the drop.
      mountainside: { dropSide: 1, fenceGap: 1.2, cliffHeight: 14, cliffWidth: 9, dropDepth: 35, dropWidth: 45 },
      peaks: true,                                              // snowy peaks far away
      traffic: { speed: 55, perLane: 3 },                       // km/h for a car, vehicles each way; see traffic.js
    },
    country: {
      name: 'Normal road',
      bends: [{ amp: 45, len: 260 }, { amp: 12, len: 95 }],   // wide, easy bends
      roadHalfWidth: 3.75, pathOffset: 18,
      treesPerCell: 7, clearing: 4, leafyShare: 0.7,            // a few trees among the fields
      fog: [80, 300], light: 1.1,
      rise: [{ amp: 5, len: 200 }, { amp: 1.5, len: 75 }],     // gentle, up to 4.5%
      hills: [{ amp: 2.5, size: 150 }, { amp: 0.6, size: 45 }], // nearly flat farmland
      fields: true, housesPerCell: 2,
      streetLights: { side: -1, gap: 45, offset: 1.3 },        // on the right, past the edge of the road
      traffic: { speed: 80, perLane: 4 },
    },
    runway: {
      name: 'Runway',
      bends: [],                                                // dead straight
      roadHalfWidth: 22, pathOffset: 40, noPath: true,         // 44 m wide, like a real one
      treesPerCell: 5, clearing: 90, leafyShare: 0.6,           // trees only outside the airfield
      fog: [100, 300], light: 1.12, clouds: 0.4,
      rise: [{ amp: 1, len: 250 }],                             // 0.4%: as good as flat
      hills: [{ amp: 1.5, size: 150 }, { amp: 0.4, size: 45 }],
      flatBeside: 85,                                           // metres of level ground beside it, for the aprons
      // Concrete from ... to ... metres left (+) of the centre line, and the taxiways to it.
      airport: { aprons: [[-104, -40], [40, 82]], taxiwayGap: 400, taxiwayHalfWidth: 10 },
      // No lanes: the traffic swarms over the whole runway (see swarm.js).
      traffic: { speed: 80, perLane: 9, most: 18, spread: 0.6, gap: 20, open: true },
      boulders: { gap: 90 },                                    // about one loose boulder in this many metres; see boulders.js
    },
  };
  const COURSE_ORDER = ['straight', 'semi', 'forest', 'ocean', 'mountain', 'country', 'runway'];
  const SEA_BELOW_ROAD = 3;       // metres from the road's lowest point down to sea level
  const LAND_ABOVE_SEA = 1.5;     // inland hollows stop this far above the sea, so no lakes
  const DEFAULT_COURSE = 'semi';
  // Ground colours (red, green, blue from 0 to 1).
  const GRASS = [0x3f / 255, 0x6b / 255, 0x2e / 255], SAND = [0xd8 / 255, 0xc4 / 255, 0x8f / 255];
  const ROCK = [0x6e / 255, 0x6a / 255, 0x64 / 255];
  const FIELD_COLOURS = [                                   // grass, young crops, wheat, ploughed earth, hay
    [0.25, 0.45, 0.17], [0.42, 0.58, 0.2], [0.78, 0.68, 0.32], [0.45, 0.33, 0.2], [0.62, 0.6, 0.3],
  ];
  const FIELD_SIZE = [40, 70];                              // metres across and along each field
  const FIELD_VERGE = 4;                                    // metres of grass kept beside the road and path

  // The ground is asked for in rows of points with the same z, so remembering the last z and
  // its answer saves working out the same bend again for every point in a row.
  function remember(f) {
    let lastZ = NaN, value;
    return z => {
      if (z !== lastZ) { value = f(z); lastZ = z; }
      return value;
    };
  }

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

    const roadX = remember(z => bends.reduce((x, b) => x + wave(z, b), 0));
    const roadSlope = remember(z => bends.reduce((s, b) => s + waveSlope(z, b), 0)); // dx/dz

    const pathX = remember(z => roadX(z) + PATH_SIDE * (course.pathOffset + wave(z, pathWander)));
    const pathSlope = remember(z => roadSlope(z) + PATH_SIDE * waveSlope(z, pathWander));

    // Signed distance from a line x = f(z), measured square to the line.
    // Positive means to the left of it (larger x).
    const distanceFrom = (x, centreX, slope) => (x - centreX) / Math.sqrt(1 + slope * slope);
    const distanceFromRoad = (x, z) => distanceFrom(x, roadX(z), roadSlope(z));
    const distanceFromPath = (x, z) => distanceFrom(x, pathX(z), pathSlope(z));

    // Where a spur starts and ends. It has its own memory, so asking about the nearest spur
    // doesn't make the road forget the row it is on.
    const spurEnds = remember(zs => {
      const x = bends.reduce((sum, b) => sum + wave(zs, b), 0);
      return [x, x + PATH_SIDE * (course.pathOffset + wave(zs, pathWander))];
    });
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
      if (course.noPath) return false;
      const zs = nearestSpurZ(z);
      if (Math.abs(z - zs) > SPUR_HALF_WIDTH + margin) return false;
      const [a, b] = spurEnds(zs);
      return x >= Math.min(a, b) - margin && x <= Math.max(a, b) + margin;
    }

    // The road's height and slope (rise per metre of z) along its centre line.
    const roadHeight = z => rise.reduce((y, r) => y + wave(z, r), 0);
    const roadGrade = z => rise.reduce((g, r) => g + waveSlope(z, r), 0);

    // How far a point is from the edge of the road, the path or a spur, whichever is nearest.
    function distanceFromWays(x, z) {
      if (course.noPath) return Math.abs(distanceFromRoad(x, z)) - roadHalfWidth;
      const zs = nearestSpurZ(z), [a, b] = spurEnds(zs);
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
      if (side) return mountainHeight(x, z, base, side.dropSide * d);
      const flat = course.flatBeside || FLAT_SHOULDER;
      const hillShare = ED.smoothstep(flat, flat + HILL_BLEND, distanceFromWays(x, z));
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

    // The mountain road: a rock face rising beside the road on one side, and past the
    // guardrail on the other the ground falls away. `dropward` is the distance from the
    // road's centre line towards the drop.
    function mountainHeight(x, z, base, dropward) {
      const hillShare = ED.smoothstep(FLAT_SHOULDER, FLAT_SHOULDER + HILL_BLEND, distanceFromWays(x, z));
      const hill = hillShare > 0 ? hillShare * hills(x, z) : 0;
      if (dropward < 0) {
        return base + side.cliffHeight * cliffShare(-dropward) + hill;
      }
      return base - side.dropDepth * dropShare(dropward) + hill;
    }
    const cliffShare = away => ED.smoothstep(roadHalfWidth + FLAT_SHOULDER, roadHalfWidth + FLAT_SHOULDER + side.cliffWidth, away);
    const dropShare = away => ED.smoothstep(side.fenceOffset + 1, side.fenceOffset + side.dropWidth, away);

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

    // The mountain road's two sides.
    const side = course.mountainside && {
      dropSide: course.mountainside.dropSide,
      fenceOffset: roadHalfWidth + course.mountainside.fenceGap,
      cliffHeight: course.mountainside.cliffHeight, cliffWidth: course.mountainside.cliffWidth,
      dropDepth: course.mountainside.dropDepth, dropWidth: course.mountainside.dropWidth,
    };

    // A line nothing can cross, on the courses that have one: the sea fence or the
    // mountain guardrail. { side: +1 left / -1 right, fenceOffset: metres from the centre line }
    const fence = coast ? { side: coast.side, fenceOffset: coast.fenceOffset }
      : side ? { side: side.dropSide, fenceOffset: side.fenceOffset } : null;

    // The colour of the ground at a point, on courses that colour it (null elsewhere):
    // sand on the beach, bare rock on the mountain, fields on the farmland.
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const fieldSeed = Math.floor(rand() * 4294967296);
    function groundColourAt(x, z) {
      if (coast) return mix(GRASS, SAND, sandAt(x, z));
      if (side) {
        const d = side.dropSide * distanceFromRoad(x, z);
        const rocky = d < 0 ? cliffShare(-d) : 0.6 * dropShare(d);
        return mix(GRASS, ROCK, Math.min(1, rocky * 1.4));
      }
      if (course.fields) {
        if (distanceFromWays(x, z) < FIELD_VERGE) return GRASS;
        const n = ED.hashInts(fieldSeed, Math.floor(x / FIELD_SIZE[0]), Math.floor(z / FIELD_SIZE[1]));
        return FIELD_COLOURS[n % FIELD_COLOURS.length];
      }
      return null;
    }

    // The steepest slope the road's waves can ever add up to.
    const maxRoadGrade = course.rise.reduce((g, r) => g + r.amp / r.len, 0);

    // On the runway: true on the aprons and on the taxiways to them.
    const airport = course.airport;
    const nearestTaxiwayZ = z => Math.round(z / airport.taxiwayGap) * airport.taxiwayGap;
    function onApron(d, z) {
      if (airport.aprons.some(([from, to]) => d >= from && d <= to)) return true;
      return Math.abs(z - nearestTaxiwayZ(z)) <= airport.taxiwayHalfWidth && d >= airport.aprons[0][0] && d <= airport.aprons[1][1];
    }

    function surfaceAt(x, z) {
      if (Math.abs(distanceFromRoad(x, z)) <= roadHalfWidth) return 'road';
      if (airport && onApron(distanceFromRoad(x, z), z)) return 'road';
      if (!course.noPath && (Math.abs(distanceFromPath(x, z)) <= PATH_HALF_WIDTH || onSpur(x, z))) return 'dirt';
      return 'grass';
    }

    // True when no road, path or spur is within `margin` metres, so a tree may grow here.
    function isOpenGround(x, z, margin) {
      if (coast && coast.side * distanceFromRoad(x, z) > 0) return false;   // nothing grows on the sea side
      return Math.abs(distanceFromRoad(x, z)) > roadHalfWidth + margin &&
        (course.noPath || Math.abs(distanceFromPath(x, z)) > PATH_HALF_WIDTH + margin) &&
        !onSpur(x, z, margin);
    }

    return {
      courseId, course, roadHalfWidth,
      roadX, roadSlope, pathX, pathSlope,
      distanceFromRoad, distanceFromPath,
      spursBetween, surfaceAt, isOpenGround,
      heightAt, roadHeight, roadGrade, maxRoadGrade,
      coast, sandAt, fence, mountainside: side, groundColourAt,
      hasPath: !course.noPath,
    };
  }

  Object.assign(ED, {
    createTrack, COURSES, COURSE_ORDER, DEFAULT_COURSE, ROAD_HALF_WIDTH, PATH_HALF_WIDTH, SPUR_HALF_WIDTH, GRADE_CAP,
  });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
