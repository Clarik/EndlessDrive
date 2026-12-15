// Builds the visible world around the car: ground, road, dirt path and forest.
// Pieces are made as the car approaches and thrown away behind it, in every direction.
(function (ED) {
  'use strict';

  const VIEW_CELLS = 3;           // cells drawn on each side of the car's cell
  const ROAD_Y = 0.04, LINE_Y = 0.07, DIRT_Y = 0.03;

  // Adds two triangles for a flat quad, ordered so the face points up.
  function pushQuad(out, a, b, c, d) {
    const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2];
    const facesUp = uz * vx - ux * vz > 0;
    const tris = facesUp ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of tris) out.push(p[0], p[1], p[2]);
  }

  // A strip that follows a curve x = centreX(z), shifted sideways by `offset`.
  function pushStrip(out, centreX, slope, z0, z1, offset, halfWidth, y) {
    const steps = Math.max(1, Math.ceil((z1 - z0) / 2));
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const z = z0 + ((z1 - z0) * i) / steps;
      const s = slope(z), n = 1 / Math.sqrt(1 + s * s);
      const nx = n, nz = -s * n;                       // square to the curve, pointing left
      const cx = centreX(z) + nx * offset, cz = z + nz * offset;
      const left = [cx + nx * halfWidth, y, cz + nz * halfWidth];
      const right = [cx - nx * halfWidth, y, cz - nz * halfWidth];
      if (prev) pushQuad(out, prev.left, prev.right, right, left);
      prev = { left, right };
    }
  }

  function flatMesh(positions, material) {
    const THREE = globalThis.THREE;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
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

      this.materials = {
        asphalt: new THREE.MeshLambertMaterial({ color: 0x3a3b3e }),
        paint: new THREE.MeshLambertMaterial({ color: 0xe8e4d4 }),
        dirt: new THREE.MeshLambertMaterial({ color: 0x8a6a45 }),
        trunk: new THREE.MeshLambertMaterial({ color: 0x5a3d26 }),
        leaves: new THREE.MeshLambertMaterial({ color: 0xffffff }),
      };
      this.trunkGeometry = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
      this.crownGeometry = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);

      this.ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1000, 1000).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0x3f6b2e })
      );
      scene.add(this.ground);
    }

    // Swaps in a new course: every road piece and tree is rebuilt on the next update.
    setTrack(track) {
      for (const piece of this.roadPieces.values()) this.dispose(piece);
      for (const cell of this.treeCells.values()) this.dispose(cell.group);
      this.roadPieces.clear();
      this.treeCells.clear();
      this.track = track;
    }

    update(carX, carZ) {
      this.ground.position.set(carX, 0, carZ);
      const cx = ED.cellOf(carX), cz = ED.cellOf(carZ);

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

      pushStrip(road, t.roadX, t.roadSlope, z0, z1, 0, t.roadHalfWidth, ROAD_Y);
      for (const side of [1, -1]) {
        pushStrip(paint, t.roadX, t.roadSlope, z0, z1, side * (t.roadHalfWidth - 0.3), 0.1, LINE_Y);
      }
      for (let z = Math.ceil(z0 / 9) * 9; z < z1; z += 9) {   // centre dashes: 3 m paint, 6 m gap
        pushStrip(paint, t.roadX, t.roadSlope, z, z + 3, 0, 0.1, LINE_Y);
      }
      pushStrip(dirt, t.pathX, t.pathSlope, z0, z1, 0, ED.PATH_HALF_WIDTH, DIRT_Y);
      for (const zs of t.spursBetween(z0, z1)) {
        const a = t.roadX(zs), b = t.pathX(zs), w = ED.SPUR_HALF_WIDTH;
        pushQuad(dirt, [a, DIRT_Y, zs - w], [b, DIRT_Y, zs - w], [b, DIRT_Y, zs + w], [a, DIRT_Y, zs + w]);
      }

      const group = new THREE.Group();
      group.add(flatMesh(road, m.asphalt), flatMesh(paint, m.paint), flatMesh(dirt, m.dirt));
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
          matrix.makeScale(tree.radius, trunkHeight, tree.radius).setPosition(tree.x, 0, tree.z);
          trunks.setMatrixAt(i, matrix);
          const crownRadius = tree.height * 0.22;
          matrix.makeScale(crownRadius, tree.height * 0.8, crownRadius).setPosition(tree.x, trunkHeight * 0.6, tree.z);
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
      group.traverse(obj => {
        if (obj.isInstancedMesh) obj.dispose();                 // shared geometry stays
        else if (obj.isMesh) obj.geometry.dispose();
      });
    }
  }

  ED.World = World;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
