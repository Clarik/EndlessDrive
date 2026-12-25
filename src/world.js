// Builds the visible world around the car: hilly ground, road, dirt path and forest
// (and on the ocean road the sea fence, sand and rocks; the water and fish are in ocean.js;
// on the mountain road the guardrail, bare rock, pines and snowy peaks far away; on the
// normal road the fields, houses and street lights; on the runway its paint and lights, the
// aprons, and the hangars, tower and planes from airport.js).
// Pieces are made as the car approaches and thrown away behind it, in every direction.
// Every height comes from track.heightAt, the same function the car stands on.
// Each piece keeps its points relative to its own corner, and is then put in its place. The
// graphics card only works with about 7 digits, so with points measured from the start of
// the road the picture would begin to shake after a few hundred kilometres.
(function (ED) {
  'use strict';

  // How far the world is built comes from the course's fog: just far enough that new pieces
  // appear inside it, where they can't be seen.
  const NEAR_CELLS = 1;           // cells around the car's own that are always built at once
  const START_CELLS = 2;          // ... and right after a jump: a new course, or being put back on the road
  const PIECES_PER_FRAME = 2;     // pieces built in each frame while driving ...
  const SPREAD_FRAMES = 20;       // ... or more, to be done in about this many frames
  const GROUND_STEP = 2.5;        // metres between ground mesh points
  const PATCHES = [[14, 0.16], [47, 0.14]];   // lighter and darker patches in the ground: metres across, and how strong
  const ROAD_Y = 0.05, LINE_Y = 0.08, DIRT_Y = 0.04;   // lifted just above the ground
  const FENCE_POST_GAP = 2.5;     // metres between the sea fence's posts
  const FENCE_RAILS = [[0.45, 0.8], [0.95, 1.05]];     // bottom and top of each rail, above the ground
  const PEAKS = 14;               // snowy peaks in a ring around the mountain road ...
  const PEAK_DISTANCE = [300, 360];   // ... this far away (metres), past the fog ...
  const PEAK_HEIGHT = [120, 220];     // ... and this high above the road
  const PEAK_SNOW = 0.35;         // the top share of each peak is snow
  const WALL_COLOURS = [0xeee8dc, 0xe6d7b0, 0xd9e0e3, 0xcfa98a, 0xf2efe6];
  const ROOF_COLOURS = [0x9b3a2a, 0x6d4630, 0x55585e, 0x7f2f25];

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

  // An upright band that follows a curve, from `bottom` to `top` metres above the ground
  // (for the fence rails).
  function pushBand(out, centreX, slope, z0, z1, offset, heightAt, bottom, top) {
    const steps = Math.max(1, Math.ceil((z1 - z0) / 2));
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const z = z0 + ((z1 - z0) * i) / steps;
      const s = slope(z), n = 1 / Math.sqrt(1 + s * s);
      const x = centreX(z) + n * offset, zz = z - s * n * offset;
      const g = heightAt(x, zz);
      const low = [x, g + bottom, zz], high = [x, g + top, zz];
      if (prev) {
        for (const p of [prev.low, low, high, prev.low, high, prev.high]) out.push(p[0], p[1], p[2]);
      }
      prev = { low, high };
    }
  }

  // positions: world points; the mesh keeps them relative to z = z0, where its piece stands.
  function stripMesh(positions, material, z0) {
    const THREE = globalThis.THREE;
    for (let i = 2; i < positions.length; i += 3) positions[i] -= z0;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  // Marks things that stand up from the ground: they cast shadows and catch those of others.
  function shaded(...meshes) {
    for (const mesh of meshes) mesh.castShadow = mesh.receiveShadow = true;
    return meshes;
  }

  // One square cell of hilly ground: a grid of points at the ground height, with
  // normals from the slope so the hills are lit and shaded.
  function groundMesh(track, cellX, cellZ, material, plain, patches) {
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
    const colours = new Float32Array(count * 3);   // grass, sand, rock or fields, with patches
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const k = j * (n + 1) + i, at = (j + 1) * side + (i + 1);
        positions.set([i * GROUND_STEP, h[at], j * GROUND_STEP], k * 3);
        const sx = (h[at + 1] - h[at - 1]) / (2 * GROUND_STEP), sz = (h[at + side] - h[at - side]) / (2 * GROUND_STEP);
        const len = Math.sqrt(sx * sx + 1 + sz * sz);
        normals.set([-sx / len, 1 / len, -sz / len], k * 3);
        const x = x0 + i * GROUND_STEP, z = z0 + j * GROUND_STEP, colour = track.groundColourAt(x, z) || plain;
        const shade = 1 + patches.reduce((sum, p) => sum + p.strength * p.noise(x / p.size, z / p.size), 0);
        for (let c = 0; c < 3; c++) colours[k * 3 + c] = colour[c] * shade;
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
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = true;
    return mesh;
  }

  // Three.js measures fog straight ahead, so things at the sides of the screen would show
  // through it further away than those in the middle, and fade in and out as the view turns.
  // This measures it from the camera to each point instead. (Set before anything is drawn.)
  function useRoundFog() {
    const chunks = globalThis.THREE.ShaderChunk;
    chunks.fog_vertex = chunks.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = length( mvPosition.xyz );');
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
      this.waiting = [];             // pieces in view still to be built, nearest first
      this.centre = null;            // the car's cell at the last update
      useRoundFog();

      // Road, paint and dirt are drawn just in front of the ground, so they never flicker.
      const onTop = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
      this.materials = {
        ground: new THREE.MeshLambertMaterial({ vertexColors: true }),
        wall: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        roof: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        pole: new THREE.MeshLambertMaterial({ color: 0x8c9196 }),
        lamp: new THREE.MeshBasicMaterial({ color: 0xfff1c2 }),
        // The peaks stand past the fog, so the fog leaves them alone and they show as far mountains.
        peakRock: new THREE.MeshLambertMaterial({ color: 0x7d8796, fog: false, flatShading: true }),
        peakSnow: new THREE.MeshLambertMaterial({ color: 0xf4f7fb, fog: false, flatShading: true }),
        fence: new THREE.MeshLambertMaterial({ color: 0xb9c0c6, side: THREE.DoubleSide }),
        rock: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        asphalt: new THREE.MeshLambertMaterial({ color: 0x3a3b3e, ...onTop }),
        paint: new THREE.MeshLambertMaterial({ color: 0xe8e4d4, ...onTop }),
        runway: new THREE.MeshLambertMaterial({ color: 0x55585c, ...onTop }),
        concrete: new THREE.MeshLambertMaterial({ color: 0x8b8d8a, ...onTop }),
        airport: new THREE.MeshLambertMaterial({ vertexColors: true }),
        dirt: new THREE.MeshLambertMaterial({ color: 0x8a6a45, ...onTop }),
        trunk: new THREE.MeshLambertMaterial({ color: 0x5a3d26 }),
        leaves: new THREE.MeshLambertMaterial({ color: 0xffffff }),
      };
      this.trunkGeometry = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
      this.crownGeometry = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
      this.roundGeometry = new THREE.IcosahedronGeometry(1, 1).translate(0, 1, 0);   // the crown of a leafy tree
      this.grass = new THREE.Color(0x3f6b2e).toArray();
      this.patches = PATCHES.map(([size, strength], i) => ({ size, strength, noise: ED.valueNoise(ED.hashInts(seed, 4211, i)) }));
      this.rockGeometry = new THREE.DodecahedronGeometry(1, 0);
      this.postGeometry = new THREE.BoxGeometry(0.12, 1.15, 0.12).translate(0, 0.45, 0);
      this.boxGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);   // stands on its base
      this.roofGeometry = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
      this.airportGeometry = null;       // made the first time the runway is shown
      this.peaks = null;
      this.setTrack(track);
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
      this.waiting = [];
      this.centre = null;
      this.viewCells = Math.max(NEAR_CELLS, Math.ceil(track.course.fog[1] / ED.CELL_SIZE));
      if (this.peaks) { this.dispose(this.peaks); this.peaks = null; }
      if (track.course.peaks) this.peaks = this.buildPeaks();
    }

    // A ring of snowy peaks around the mountain road. They move with the car, like the
    // sky, so they always look far away.
    buildPeaks() {
      const THREE = globalThis.THREE;
      const rand = ED.mulberry32(this.seed + 99);
      const cone = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
      const rock = new THREE.InstancedMesh(cone, this.materials.peakRock, PEAKS);
      const snow = new THREE.InstancedMesh(cone, this.materials.peakSnow, PEAKS);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < PEAKS; i++) {
        const angle = ((i + rand() * 0.6) / PEAKS) * Math.PI * 2;
        const distance = PEAK_DISTANCE[0] + rand() * (PEAK_DISTANCE[1] - PEAK_DISTANCE[0]);
        const height = PEAK_HEIGHT[0] + rand() * (PEAK_HEIGHT[1] - PEAK_HEIGHT[0]);
        const width = height * (0.9 + rand() * 0.6);
        const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance, base = -60;
        rock.setMatrixAt(i, matrix.makeScale(width, height - base, width).setPosition(x, base, z));
        // The cap is the same cone's top, a touch wider so it sits over the rock.
        const capHeight = (height - base) * PEAK_SNOW;
        snow.setMatrixAt(i, matrix.makeScale(width * PEAK_SNOW * 1.02, capHeight, width * PEAK_SNOW * 1.02)
          .setPosition(x, height - capHeight, z));
      }
      for (const mesh of [rock, snow]) {
        mesh.frustumCulled = false;
        mesh.userData.ownGeometry = true;
      }
      const group = new THREE.Group();
      group.add(rock, snow);
      this.scene.add(group);
      return group;
    }

    // Called every frame with the car's place. The first call on a course builds everything
    // close by. The rest, and later the pieces coming into view, are built a few in each frame,
    // nearest first, so the game never stops to build a whole row of them at once. What is
    // right around the car is always there, because it runs into those trees.
    update(carX, carZ) {
      const cx = ED.cellOf(carX), cz = ED.cellOf(carZ);
      if (this.peaks) this.peaks.position.set(carX, this.track.roadHeight(carZ), carZ);
      if (!this.centre || cx !== this.centre.x || cz !== this.centre.z) {
        const jumped = !this.centre || Math.abs(cx - this.centre.x) > 1 || Math.abs(cz - this.centre.z) > 1;
        this.centre = { x: cx, z: cz };
        this.removeFarPieces();
        this.waiting = this.missingPieces();
        const atOnce = jumped ? START_CELLS : NEAR_CELLS;
        while (this.waiting.length && this.waiting[0].ring <= atOnce) this.build(1);
      }
      if (this.waiting.length) this.build(Math.max(PIECES_PER_FRAME, Math.ceil(this.waiting.length / SPREAD_FRAMES)));
    }

    // Builds the next `count` pieces on the waiting list.
    build(count) {
      for (const { kind, x, z, key } of this.waiting.splice(0, count)) {
        if (kind === 'ground') this.groundCells.set(key, this.buildGround(x, z));
        else if (kind === 'road') this.roadPieces.set(z, this.buildRoadPiece(z));
        else this.treeCells.set(key, this.buildTreeCell(x, z));
      }
    }

    // Everything in view that is not built yet, nearest first.
    missingPieces() {
      const { x: cx, z: cz } = this.centre, n = this.viewCells, list = [];
      const add = (kind, x, z, key) => {
        const dx = Math.abs(x - cx), dz = Math.abs(z - cz);
        // Cells whose nearest corner is past the fog can't be seen, wherever the car is in its own cell.
        const nearest = Math.hypot(Math.max(0, dx - 1), Math.max(0, dz - 1)) * ED.CELL_SIZE;
        if (nearest < this.track.course.fog[1]) list.push({ kind, x, z, key, ring: Math.max(dx, dz), nearest });
      };
      for (let z = cz - n; z <= cz + n; z++) {
        if (!this.roadPieces.has(z)) add('road', cx, z, z);
        for (let x = cx - n; x <= cx + n; x++) {
          const key = x + ',' + z;
          if (!this.groundCells.has(key)) add('ground', x, z, key);
          if (!this.treeCells.has(key)) add('trees', x, z, key);
        }
      }
      return list.sort((a, b) => a.ring - b.ring || a.nearest - b.nearest);
    }

    // Throws away what is out of view, with one spare cell so turning back rebuilds nothing.
    removeFarPieces() {
      const { x: cx, z: cz } = this.centre, keep = this.viewCells + 1;
      const far = (x, z) => Math.abs(x - cx) > keep || Math.abs(z - cz) > keep;
      for (const [z, piece] of this.roadPieces) if (far(cx, z)) { this.dispose(piece); this.roadPieces.delete(z); }
      for (const [pieces, partOf] of [[this.groundCells, p => p], [this.treeCells, p => p.group]]) {
        for (const [key, piece] of pieces) {
          const [x, z] = key.split(',').map(Number);
          if (far(x, z)) { this.dispose(partOf(piece)); pieces.delete(key); }
        }
      }
    }

    buildGround(x, z) {
      const mesh = groundMesh(this.track, x, z, this.materials.ground, this.grass, this.patches);
      this.scene.add(mesh);
      return mesh;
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

      if (t.course.airport) return this.buildRunwayPiece(cellZ, z0, z1);
      pushStrip(road, t.roadX, t.roadSlope, z0, z1, 0, t.roadHalfWidth, h, ROAD_Y);
      for (const side of [1, -1]) {
        pushStrip(paint, t.roadX, t.roadSlope, z0, z1, side * (t.roadHalfWidth - 0.3), 0.1, h, LINE_Y);
      }
      for (let z = Math.ceil(z0 / 9) * 9; z < z1; z += 9) {   // centre dashes: 3 m paint, 6 m gap
        pushStrip(paint, t.roadX, t.roadSlope, z, z + 3, 0, 0.1, h, LINE_Y);
      }
      if (t.hasPath) pushStrip(dirt, t.pathX, t.pathSlope, z0, z1, 0, ED.PATH_HALF_WIDTH, h, DIRT_Y);
      for (const zs of t.hasPath ? t.spursBetween(z0, z1) : []) {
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
      group.position.z = z0;
      group.add(stripMesh(road, m.asphalt, z0), stripMesh(paint, m.paint, z0), stripMesh(dirt, m.dirt, z0));
      if (t.fence) group.add(...this.buildFence(z0, z1));
      this.scene.add(group);
      return group;
    }

    // One piece of the runway: tarmac with a runway's own paint, the aprons and taxiways beside
    // it, and small lights along both edges.
    buildRunwayPiece(cellZ, z0, z1) {
      const THREE = globalThis.THREE;
      const t = this.track, m = this.materials, h = t.heightAt, half = t.roadHalfWidth;
      const tarmac = [], paint = [], concrete = [];
      const strip = (out, from, to, middle, halfWidth, lift) => pushStrip(out, t.roadX, t.roadSlope, from, to, middle, halfWidth, h, lift);
      strip(tarmac, z0, z1, 0, half, ROAD_Y);
      for (const side of [1, -1]) strip(paint, z0, z1, side * (half - 1), 0.45, LINE_Y);
      strip(paint, z0 + 10, z0 + 40, 0, 0.45, LINE_Y);                       // centre line: 30 m of paint, 20 m gap
      if (cellZ % 4 === 0) {                                                  // touchdown marks, every 200 m
        const bars = cellZ % 12 === 0 ? [[8, 3]] : [[6, 0.9], [8.5, 0.9], [11, 0.9]];
        for (const side of [1, -1]) for (const [middle, halfWidth] of bars) strip(paint, z0 + 12, z0 + 36, side * middle, halfWidth, LINE_Y);
      }
      const { aprons, taxiwayGap, taxiwayHalfWidth } = t.course.airport;
      for (const [from, to] of aprons) {
        strip(concrete, z0, z1, (from + to) / 2, (to - from) / 2, DIRT_Y);
        const near = from > 0 ? from : to, edge = Math.sign(near) * half;   // the taxiways cross the grass in between
        for (let zt = Math.ceil((z0 - taxiwayHalfWidth) / taxiwayGap) * taxiwayGap; zt - taxiwayHalfWidth < z1; zt += taxiwayGap) {
          const a = Math.max(z0, zt - taxiwayHalfWidth), b = Math.min(z1, zt + taxiwayHalfWidth);
          if (b > a) strip(concrete, a, b, (near + edge) / 2, Math.abs(near - edge) / 2, DIRT_Y);
        }
      }
      const group = new THREE.Group();
      group.position.z = z0;
      group.add(stripMesh(tarmac, m.runway, z0), stripMesh(paint, m.paint, z0), stripMesh(concrete, m.concrete, z0));

      const lights = new THREE.InstancedMesh(this.boxGeometry, m.lamp, 4), matrix = new THREE.Matrix4();
      [0, 1, 2, 3].forEach(i => {
        const z = z0 + 12.5 + (i >> 1) * 25, x = t.roadX(z) + (i % 2 ? 1 : -1) * (half + 0.7);
        lights.setMatrixAt(i, matrix.makeScale(0.22, 0.32, 0.22).setPosition(x, h(x, z), z - z0));
      });
      lights.computeBoundingSphere();
      group.add(lights);
      this.scene.add(group);
      return group;
    }

    // Hangars, the control tower and parked planes.
    addAirport(group, things) {
      if (things.length === 0) return;
      const THREE = globalThis.THREE, { x: x0, z: z0 } = group.position, matrix = new THREE.Matrix4(), colour = new THREE.Color();
      this.airportGeometry = this.airportGeometry || {
        hangar: ED.hangarGeometry(), tower: ED.towerGeometry(), plane: ED.planeGeometry(), tail: ED.tailGeometry(),
      };
      const draw = (kind, list, colourOf) => {
        const mesh = new THREE.InstancedMesh(this.airportGeometry[kind], this.materials.airport, list.length);
        list.forEach(({ main }, i) => {
          mesh.setMatrixAt(i, matrix.makeTranslation(main.x - x0, this.track.heightAt(main.x, main.z), main.z - z0));
          colourOf(colour, main.shade);
          mesh.setColorAt(i, colour);
        });
        mesh.computeBoundingSphere();
        group.add(...shaded(mesh));
      };
      const pale = (c, shade) => c.setScalar(0.85 + shade * 0.15);
      for (const kind of ['hangar', 'tower', 'plane']) {
        const list = things.filter(item => item.airport === kind);
        if (list.length === 0) continue;
        draw(kind, list, pale);
        if (kind === 'plane') draw('tail', list, (c, shade) => c.set(ED.tailColour(shade)));
      }
    }

    // The sea fence (or the mountain guardrail) along one piece of road: posts and two rails.
    buildFence(z0, z1) {
      const THREE = globalThis.THREE;
      const t = this.track, offset = t.fence.side * t.fence.fenceOffset;
      const rails = [];
      for (const [bottom, top] of FENCE_RAILS) pushBand(rails, t.roadX, t.roadSlope, z0, z1, offset, t.heightAt, bottom, top);
      const railMesh = stripMesh(rails, this.materials.fence, z0);

      const count = Math.round((z1 - z0) / FENCE_POST_GAP);
      const posts = new THREE.InstancedMesh(this.postGeometry, this.materials.fence, count);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const z = z0 + i * FENCE_POST_GAP;
        const s = t.roadSlope(z), n = 1 / Math.sqrt(1 + s * s);
        const x = t.roadX(z) + n * offset, zz = z - s * n * offset;
        posts.setMatrixAt(i, matrix.makeTranslation(x, t.heightAt(x, zz), zz - z0));
      }
      posts.computeBoundingSphere();
      return shaded(railMesh, posts);
    }

    buildTreeCell(cellX, cellZ) {
      const THREE = globalThis.THREE;
      const items = ED.treesForCell(this.track, this.seed, cellX, cellZ);
      const trees = items.filter(item => !item.rock && !item.house && !item.pole && !item.airport);
      const rocks = items.filter(item => item.rock);
      const group = new THREE.Group();
      const x0 = cellX * ED.CELL_SIZE, z0 = cellZ * ED.CELL_SIZE;
      group.position.set(x0, 0, z0);
      this.addHouses(group, items.filter(item => item.house));
      this.addStreetLights(group, items.filter(item => item.pole));
      this.addAirport(group, items.filter(item => item.airport && item.main));
      if (rocks.length > 0) {
        const mesh = new THREE.InstancedMesh(this.rockGeometry, this.materials.rock, rocks.length);
        const matrix = new THREE.Matrix4(), colour = new THREE.Color();
        rocks.forEach((rock, i) => {
          matrix.makeScale(rock.radius, rock.height, rock.radius * 0.9)
            .setPosition(rock.x - x0, this.track.heightAt(rock.x, rock.z) + rock.height * 0.3, rock.z - z0);
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, colour.setHSL(0.08, 0.08, 0.38 + rock.shade * 0.15));
        });
        mesh.computeBoundingSphere();
        group.add(...shaded(mesh));
      }
      if (trees.length > 0) {
        const trunks = new THREE.InstancedMesh(this.trunkGeometry, this.materials.trunk, trees.length);
        const round = trees.filter(tree => ED.isLeafy(tree, this.track.course)).length;
        const cones = round < trees.length ? new THREE.InstancedMesh(this.crownGeometry, this.materials.leaves, trees.length - round) : null;
        const balls = round > 0 ? new THREE.InstancedMesh(this.roundGeometry, this.materials.leaves, round) : null;
        const matrix = new THREE.Matrix4(), colour = new THREE.Color();
        let cone = 0, ball = 0;
        trees.forEach((tree, i) => {
          const x = tree.x - x0, z = tree.z - z0;
          const trunkHeight = tree.height * 0.35;
          const base = this.track.heightAt(tree.x, tree.z) - 0.4;   // a little into the ground, so slopes leave no gap
          matrix.makeScale(tree.radius, trunkHeight + 0.4, tree.radius).setPosition(x, base, z);
          trunks.setMatrixAt(i, matrix);
          if (ED.isLeafy(tree, this.track.course)) {
            // A leafy tree: a round crown, wider than it is high, in a warmer green.
            const across = tree.height * 0.27;
            matrix.makeScale(across, tree.height * 0.32, across * 0.94).setPosition(x, base + 0.4 + trunkHeight * 0.75, z);
            balls.setMatrixAt(ball, matrix);
            balls.setColorAt(ball++, colour.setHSL(0.21 + tree.shade * 0.09, 0.45, 0.2 + tree.shade * 0.1));
            return;
          }
          // Pines on the mountain are slimmer and darker.
          const pine = this.track.course.pines;
          const crownRadius = tree.height * (pine ? 0.14 : 0.22);
          matrix.makeScale(crownRadius, tree.height * (pine ? 0.9 : 0.8), crownRadius).setPosition(x, base + 0.4 + trunkHeight * 0.6, z);
          cones.setMatrixAt(cone, matrix);
          if (pine) cones.setColorAt(cone, colour.setHSL(0.36 + tree.shade * 0.05, 0.35, 0.12 + tree.shade * 0.08));
          else cones.setColorAt(cone, colour.setHSL(0.27 + tree.shade * 0.08, 0.45, 0.18 + tree.shade * 0.12));
          cone++;
        });
        for (const mesh of [trunks, cones, balls]) {
          if (!mesh) continue;
          mesh.computeBoundingSphere();
          group.add(...shaded(mesh));
        }
      }
      this.scene.add(group);
      return { trees: items, group };
    }

    // Houses: walls and a pyramid roof, square to the road.
    addHouses(group, houses) {
      if (houses.length === 0) return;
      const THREE = globalThis.THREE;
      const walls = new THREE.InstancedMesh(this.boxGeometry, this.materials.wall, houses.length);
      const roofs = new THREE.InstancedMesh(this.roofGeometry, this.materials.roof, houses.length);
      const matrix = new THREE.Matrix4(), turn = new THREE.Matrix4(), colour = new THREE.Color();
      const { x: x0, z: z0 } = group.position;
      houses.forEach((house, i) => {
        const base = this.track.heightAt(house.x, house.z) - 0.5;   // sunk a little, for slopes
        turn.makeRotationY(house.yaw);
        matrix.makeScale(6, house.height + 0.5, 6.5).premultiply(turn).setPosition(house.x - x0, base, house.z - z0);
        walls.setMatrixAt(i, matrix);
        walls.setColorAt(i, colour.set(WALL_COLOURS[Math.floor(house.shade * WALL_COLOURS.length)]));
        matrix.makeScale(6.8, 2.2, 7.3).premultiply(turn).setPosition(house.x - x0, base + house.height + 0.5, house.z - z0);
        roofs.setMatrixAt(i, matrix);
        roofs.setColorAt(i, colour.set(ROOF_COLOURS[Math.floor(house.roofShade * ROOF_COLOURS.length)]));
      });
      walls.computeBoundingSphere();
      roofs.computeBoundingSphere();
      group.add(...shaded(walls, roofs));
    }

    // Street lights: a pole, an arm over the edge of the road and a lamp.
    addStreetLights(group, poles) {
      if (poles.length === 0) return;
      const THREE = globalThis.THREE;
      const posts = new THREE.InstancedMesh(this.boxGeometry, this.materials.pole, poles.length);
      const arms = new THREE.InstancedMesh(this.boxGeometry, this.materials.pole, poles.length);
      const lamps = new THREE.InstancedMesh(this.boxGeometry, this.materials.lamp, poles.length);
      const matrix = new THREE.Matrix4(), turn = new THREE.Matrix4();
      const { x: x0, z: z0 } = group.position;
      poles.forEach((pole, i) => {
        const base = this.track.heightAt(pole.x, pole.z) - 0.3, top = base + pole.height;
        // Towards the road: square to it, away from the pole's side.
        const s = Math.tan(pole.yaw), n = 1 / Math.sqrt(1 + s * s), ax = -pole.side * n, az = pole.side * s * n;
        const px = pole.x - x0, pz = pole.z - z0;
        turn.makeRotationY(pole.yaw);
        posts.setMatrixAt(i, matrix.makeScale(0.2, pole.height + 0.3, 0.2).premultiply(turn).setPosition(px, base, pz));
        arms.setMatrixAt(i, matrix.makeScale(2.4, 0.12, 0.12).premultiply(turn).setPosition(px + ax * 1.2, top - 0.1, pz + az * 1.2));
        lamps.setMatrixAt(i, matrix.makeScale(0.7, 0.15, 0.35).premultiply(turn).setPosition(px + ax * 2.2, top - 0.3, pz + az * 2.2));
      });
      for (const mesh of [posts, arms, lamps]) mesh.computeBoundingSphere();
      group.add(...shaded(posts, arms), lamps);
    }

    dispose(group) {
      this.scene.remove(group);
      group.traverse(obj => {     // a group, or a single mesh
        if (obj.isInstancedMesh && obj.userData.ownGeometry) obj.geometry.dispose();
        if (obj.isInstancedMesh) obj.dispose();                 // shared geometry stays
        else if (obj.isMesh) obj.geometry.dispose();
      });
    }
  }

  ED.World = World;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
