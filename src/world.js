// Builds the visible world around the car: hilly ground, road, dirt path and forest.
// Pieces are made as the car approaches and thrown away behind it, in every direction.
// Every height comes from track.heightAt, the same function the car stands on.
(function (ED) {
  'use strict';

  const VIEW_CELLS = 3;           // road and tree cells drawn on each side of the car's cell
  const GROUND_VIEW_CELLS = 4;    // ground reaches a little further, past the fog
  const GROUND_STEP = 2.5;        // metres between ground mesh points
  const ROAD_Y = 0.05, LINE_Y = 0.08, DIRT_Y = 0.04;   // lifted just above the ground

  // Adds two triangles for a flat quad, ordered so the face points up.
  function pushQuad(out, a, b, c, d) {
    const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2];
    const facesUp = uz * vx - ux * vz > 0;
    const tris = facesUp ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of tris) out.push(p[0], p[1], p[2]);
  }

  // A strip that follows a curve x = centreX(z), shifted sideways by `offset`, lying on
  // the ground (heightAt) plus `lift` metres.
  function pushStrip(out, centreX, slope, z0, z1, offset, halfWidth, heightAt, lift) {
    const steps = Math.max(1, Math.ceil((z1 - z0) / 2));
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const z = z0 + ((z1 - z0) * i) / steps;
      const s = slope(z), n = 1 / Math.sqrt(1 + s * s);
      const nx = n, nz = -s * n;                       // square to the curve, pointing left
      const cx = centreX(z) + nx * offset, cz = z + nz * offset;
      const lx = cx + nx * halfWidth, lz = cz + nz * halfWidth;
      const rx = cx - nx * halfWidth, rz = cz - nz * halfWidth;
      const left = [lx, heightAt(lx, lz) + lift, lz];
      const right = [rx, heightAt(rx, rz) + lift, rz];
      if (prev) pushQuad(out, prev.left, prev.right, right, left);
      prev = { left, right };
    }
  }

  function stripMesh(positions, material) {
    const THREE = globalThis.THREE;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, material);
  }

  // One square cell of hilly ground: a grid of points at the ground height, with
  // normals from the slope so the hills are lit and shaded.
  function groundMesh(track, cellX, cellZ, material) {
    const THREE = globalThis.THREE;
    const n = Math.round(ED.CELL_SIZE / GROUND_STEP);
    const x0 = cellX * ED.CELL_SIZE, z0 = cellZ * ED.CELL_SIZE;
    // Heights include a border of one point, for the slopes at the edges.
    const side = n + 3, h = new Float32Array(side * side);
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) h[j * side + i] = track.heightAt(x0 + (i - 1) * GROUND_STEP, z0 + (j - 1) * GROUND_STEP);
    }
    const count = (n + 1) * (n + 1);
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const k = j * (n + 1) + i, at = (j + 1) * side + (i + 1);
        positions.set([x0 + i * GROUND_STEP, h[at], z0 + j * GROUND_STEP], k * 3);
        const sx = (h[at + 1] - h[at - 1]) / (2 * GROUND_STEP), sz = (h[at + side] - h[at - side]) / (2 * GROUND_STEP);
        const len = Math.sqrt(sx * sx + 1 + sz * sz);
        normals.set([-sx / len, 1 / len, -sz / len], k * 3);
      }
    }
    const index = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        index.push(a, c, b, b, c, d);              // counter-clockwise seen from above
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return new THREE.Mesh(geometry, material);
  }

  class World {
    constructor(scene, track, seed) {
      const THREE = globalThis.THREE;
      this.scene = scene;
      this.track = track;
      this.seed = seed;
      this.roadPieces = new Map();   // z cell -> mesh group
      this.treeCells = new Map();    // "x,z" cell -> { trees, group }
      this.groundCells = new Map();  // "x,z" cell -> mesh

      // Road, paint and dirt are drawn just in front of the ground, so they never flicker.
      const onTop = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
      this.materials = {
        grass: new THREE.MeshLambertMaterial({ color: 0x3f6b2e }),
        asphalt: new THREE.MeshLambertMaterial({ color: 0x3a3b3e, ...onTop }),
        paint: new THREE.MeshLambertMaterial({ color: 0xe8e4d4, ...onTop }),
        dirt: new THREE.MeshLambertMaterial({ color: 0x8a6a45, ...onTop }),
        trunk: new THREE.MeshLambertMaterial({ color: 0x5a3d26 }),
        leaves: new THREE.MeshLambertMaterial({ color: 0xffffff }),
      };
      this.trunkGeometry = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
      this.crownGeometry = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
    }

    // Swaps in a new course: every road piece and tree is rebuilt on the next update.
    setTrack(track) {
      for (const piece of this.roadPieces.values()) this.dispose(piece);
      for (const cell of this.treeCells.values()) this.dispose(cell.group);
      for (const mesh of this.groundCells.values()) this.dispose(mesh);
      this.roadPieces.clear();
      this.treeCells.clear();
      this.groundCells.clear();
      this.track = track;
    }

    update(carX, carZ) {
      const cx = ED.cellOf(carX), cz = ED.cellOf(carZ);

      for (let z = cz - GROUND_VIEW_CELLS; z <= cz + GROUND_VIEW_CELLS; z++) {
        for (let x = cx - GROUND_VIEW_CELLS; x <= cx + GROUND_VIEW_CELLS; x++) {
          const key = x + ',' + z;
          if (!this.groundCells.has(key)) {
            const mesh = groundMesh(this.track, x, z, this.materials.grass);
            this.scene.add(mesh);
            this.groundCells.set(key, mesh);
          }
        }
      }
      for (const [key, mesh] of this.groundCells) {
        const [x, z] = key.split(',').map(Number);
        if (Math.abs(x - cx) > GROUND_VIEW_CELLS + 1 || Math.abs(z - cz) > GROUND_VIEW_CELLS + 1) {
          this.dispose(mesh);
          this.groundCells.delete(key);
        }
      }

      for (let z = cz - VIEW_CELLS; z <= cz + VIEW_CELLS; z++) {
        if (!this.roadPieces.has(z)) this.roadPieces.set(z, this.buildRoadPiece(z));
        for (let x = cx - VIEW_CELLS; x <= cx + VIEW_CELLS; x++) {
          const key = x + ',' + z;
          if (!this.treeCells.has(key)) this.treeCells.set(key, this.buildTreeCell(x, z));
        }
      }
      for (const [z, piece] of this.roadPieces) {
        if (Math.abs(z - cz) > VIEW_CELLS + 1) { this.dispose(piece); this.roadPieces.delete(z); }
      }
      for (const [key, cell] of this.treeCells) {
        const [x, z] = key.split(',').map(Number);
        if (Math.abs(x - cx) > VIEW_CELLS + 1 || Math.abs(z - cz) > VIEW_CELLS + 1) {
          this.dispose(cell.group);
          this.treeCells.delete(key);
        }
      }
    }

    // Trees in the car's cell and the cells around it, for collisions.
    treesNear(x, z) {
      const cx = ED.cellOf(x), cz = ED.cellOf(z), found = [];
      for (let i = cx - 1; i <= cx + 1; i++) {
        for (let j = cz - 1; j <= cz + 1; j++) {
          const cell = this.treeCells.get(i + ',' + j);
          if (cell) found.push(...cell.trees);
        }
      }
      return found;
    }

    buildRoadPiece(cellZ) {
      const THREE = globalThis.THREE;
      const t = this.track, m = this.materials;
      const z0 = cellZ * ED.CELL_SIZE, z1 = z0 + ED.CELL_SIZE;
      const road = [], paint = [], dirt = [];

      const h = t.heightAt;

      pushStrip(road, t.roadX, t.roadSlope, z0, z1, 0, t.roadHalfWidth, h, ROAD_Y);
      for (const side of [1, -1]) {
        pushStrip(paint, t.roadX, t.roadSlope, z0, z1, side * (t.roadHalfWidth - 0.3), 0.1, h, LINE_Y);
      }
      for (let z = Math.ceil(z0 / 9) * 9; z < z1; z += 9) {   // centre dashes: 3 m paint, 6 m gap
        pushStrip(paint, t.roadX, t.roadSlope, z, z + 3, 0, 0.1, h, LINE_Y);
      }
      pushStrip(dirt, t.pathX, t.pathSlope, z0, z1, 0, ED.PATH_HALF_WIDTH, h, DIRT_Y);
      for (const zs of t.spursBetween(z0, z1)) {
        // Spurs run straight across, in 2 m steps so they lie on the ground.
        const a = t.roadX(zs), b = t.pathX(zs), w = ED.SPUR_HALF_WIDTH;
        const steps = Math.max(1, Math.ceil(Math.abs(b - a) / 2));
        const at = (x, z) => [x, h(x, z) + DIRT_Y, z];
        for (let i = 0; i < steps; i++) {
          const xa = a + ((b - a) * i) / steps, xb = a + ((b - a) * (i + 1)) / steps;
          pushQuad(dirt, at(xa, zs - w), at(xb, zs - w), at(xb, zs + w), at(xa, zs + w));
        }
      }

      const group = new THREE.Group();
      group.add(stripMesh(road, m.asphalt), stripMesh(paint, m.paint), stripMesh(dirt, m.dirt));
      this.scene.add(group);
      return group;
    }

    buildTreeCell(cellX, cellZ) {
      const THREE = globalThis.THREE;
      const trees = ED.treesForCell(this.track, this.seed, cellX, cellZ);
      const group = new THREE.Group();
      if (trees.length > 0) {
        const trunks = new THREE.InstancedMesh(this.trunkGeometry, this.materials.trunk, trees.length);
        const crowns = new THREE.InstancedMesh(this.crownGeometry, this.materials.leaves, trees.length);
        const matrix = new THREE.Matrix4(), colour = new THREE.Color();
        trees.forEach((tree, i) => {
          const trunkHeight = tree.height * 0.35;
          const base = this.track.heightAt(tree.x, tree.z) - 0.4;   // a little into the ground, so slopes leave no gap
          matrix.makeScale(tree.radius, trunkHeight + 0.4, tree.radius).setPosition(tree.x, base, tree.z);
          trunks.setMatrixAt(i, matrix);
          const crownRadius = tree.height * 0.22;
          matrix.makeScale(crownRadius, tree.height * 0.8, crownRadius).setPosition(tree.x, base + 0.4 + trunkHeight * 0.6, tree.z);
          crowns.setMatrixAt(i, matrix);
          crowns.setColorAt(i, colour.setHSL(0.27 + tree.shade * 0.08, 0.45, 0.18 + tree.shade * 0.12));
        });
        trunks.computeBoundingSphere();
        crowns.computeBoundingSphere();
        group.add(trunks, crowns);
      }
      this.scene.add(group);
      return { trees, group };
    }

    dispose(group) {
      this.scene.remove(group);
      group.traverse(obj => {     // a group, or a single mesh
        if (obj.isInstancedMesh) obj.dispose();                 // shared geometry stays
        else if (obj.isMesh) obj.geometry.dispose();
      });
    }
  }

  ED.World = World;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
