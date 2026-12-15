// Tree placement. The world is split into square cells; each cell's trees come from a
// seed made of its grid position, so a cell looks the same every time you come back,
// and the forest goes on in every direction.
(function (ED) {
  'use strict';

  const CELL_SIZE = 50;           // metres
  const TREES_TRIED_PER_CELL = 45;
  const CLEARING = 2.5;           // metres kept free beside the road and paths

  const cellOf = v => Math.floor(v / CELL_SIZE);

  function treesForCell(track, seed, cellX, cellZ) {
    const rand = ED.mulberry32(ED.hashInts(seed, cellX, cellZ));
    const trees = [];
    for (let i = 0; i < TREES_TRIED_PER_CELL; i++) {
      const x = (cellX + rand()) * CELL_SIZE;
      const z = (cellZ + rand()) * CELL_SIZE;
      const height = 7 + rand() * 9;
      const radius = 0.25 + rand() * 0.3;    // trunk radius, also used for collisions
      const shade = rand();
      if (track.isOpenGround(x, z, CLEARING + radius)) {
        trees.push({ x, z, height, radius, shade });
      }
    }
    return trees;
  }

  Object.assign(ED, { CELL_SIZE, cellOf, treesForCell });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
