// Tree (and rock) placement. The world is split into square cells; each cell's trees come from a
// seed made of its grid position, so a cell looks the same every time you come back,
// and the forest goes on in every direction.
(function (ED) {
  'use strict';

  const CELL_SIZE = 50;           // metres
  // How many trees are tried in each cell, and how much room is kept beside the road
  // and paths, come from the course (track.course.treesPerCell and .clearing).

  const cellOf = v => Math.floor(v / CELL_SIZE);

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
    return trees;
  }

  Object.assign(ED, { CELL_SIZE, cellOf, treesForCell });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
