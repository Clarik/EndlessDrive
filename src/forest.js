// Tree (and rock, house and street light) placement. The world is split into square cells; each cell's trees come from a
// seed made of its grid position, so a cell looks the same every time you come back,
// and the forest goes on in every direction.
(function (ED) {
  'use strict';

  const CELL_SIZE = 50;           // metres
  // How many trees are tried in each cell, and how much room is kept beside the road
  // and paths, come from the course (track.course.treesPerCell and .clearing).

  const cellOf = v => Math.floor(v / CELL_SIZE);

  // Houses on the normal road: a few near the road, never on it, the path or a track.
  const HOUSE_RADIUS = 3.6;       // metres; a house is about 6 m square, and stops the car like a tree
  const HOUSE_CLEARING = 6;       // metres kept between a house and the road or path
  const HOUSE_MAX_DISTANCE = 70;  // houses stand within this distance of the road
  const POLE_RADIUS = 0.15;       // street light poles

  // The street lights whose base is in this cell: evenly spaced along one side of the road.
  function streetLightsForCell(track, cellX, cellZ) {
    const lights = track.course.streetLights, poles = [];
    if (!lights) return poles;
    const offset = track.roadHalfWidth + lights.offset;
    const z0 = cellZ * CELL_SIZE;
    for (let z = Math.ceil((z0 - 2 * CELL_SIZE) / lights.gap) * lights.gap; z < z0 + 3 * CELL_SIZE; z += lights.gap) {
      const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s);
      const x = track.roadX(z) + lights.side * offset * n, pz = z - lights.side * offset * s * n;
      if (cellOf(x) !== cellX || cellOf(pz) !== cellZ) continue;
      if (!track.isOpenGround(x, pz, 0.5)) continue;      // not across a dirt track
      poles.push({ x, z: pz, radius: POLE_RADIUS, pole: true, height: 7, yaw: Math.atan(s), side: lights.side });
    }
    return poles;
  }

  function treesForCell(track, seed, cellX, cellZ) {
    const rand = ED.mulberry32(ED.hashInts(seed, cellX, cellZ));
    const trees = [];
    const { treesPerCell, clearing } = track.course;
    for (let i = 0; i < treesPerCell; i++) {
      const x = (cellX + rand()) * CELL_SIZE;
      const z = (cellZ + rand()) * CELL_SIZE;
      const height = 7 + rand() * 9;
      const radius = 0.25 + rand() * 0.3;    // trunk radius, also used for collisions
      const shade = rand();
      // Some courses have rocks among the trees; they block the car the same way.
      if (track.course.rockShare && rand() < track.course.rockShare) {
        const rockRadius = 0.5 + radius * 2;
        if (track.isOpenGround(x, z, clearing + rockRadius)) {
          trees.push({ x, z, height: 0.6 + shade, radius: rockRadius, shade, rock: true });
        }
      } else if (track.isOpenGround(x, z, clearing + radius)) {
        trees.push({ x, z, height, radius, shade });
      }
    }
    for (let i = 0; i < (track.course.housesPerCell || 0); i++) {
      const x = (cellX + rand()) * CELL_SIZE;
      const z = (cellZ + rand()) * CELL_SIZE;
      const shade = rand(), roofShade = rand();
      if (Math.abs(track.distanceFromRoad(x, z)) > HOUSE_MAX_DISTANCE) continue;
      if (!track.isOpenGround(x, z, HOUSE_CLEARING + HOUSE_RADIUS)) continue;
      if (trees.some(t => Math.hypot(t.x - x, t.z - z) < HOUSE_RADIUS + t.radius + 1)) continue;
      trees.push({ x, z, radius: HOUSE_RADIUS, house: true, height: 3, yaw: Math.atan(track.roadSlope(z)), shade, roofShade });
    }
    trees.push(...streetLightsForCell(track, cellX, cellZ));
    if (track.course.airport) trees.push(...ED.airportForCell(track, seed, cellX, cellZ));
    return trees;
  }

  // Leafy trees with round crowns grow among the firs, a share of them that depends on the
  // course. It comes from the tree's own shade, so no tree moves and it is always the same kind.
  const isLeafy = (tree, course) => (tree.shade * 7919) % 1 < (course.leafyShare || 0);

  // What to call one of the things above when the car hits it.
  const AIRPORT_NAMES = { hangar: 'hangar', tower: 'control tower', plane: 'parked plane' };
  const obstacleName = item => (item.airport ? AIRPORT_NAMES[item.airport] : item.rock ? 'rock' : item.house ? 'house' : item.pole ? 'street light' : 'tree');

  Object.assign(ED, { obstacleName, isLeafy, CELL_SIZE, cellOf, treesForCell, HOUSE_RADIUS });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
