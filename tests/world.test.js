// Builds the 3D world and the car model with the real three.js (no drawing, which
// needs a browser) to check the meshes come and go as the car moves.
const test = require('node:test');
const assert = require('node:assert');
require('../vendor/three/three.js');
const ED = require('./load');
const THREE = globalThis.THREE;

test('the world fills in around the car and clears up behind it', () => {
  const scene = new THREE.Scene();
  const track = ED.createTrack(5);
  const world = new ED.World(scene, track, 5);
  world.update(track.roadX(0), 0);
  // Road pieces + tree cells + ground cells, with one spare ring kept before removal.
  const side = 2 * (world.viewCells + 1) + 1;
  const maxChildren = side + 2 * side * side;
  assert.ok(world.treesNear(track.roadX(0) + 30, 0).length > 0);

  for (let z = 0; z <= 2000; z += 10) world.update(track.roadX(z), z);
  assert.ok(scene.children.length <= maxChildren, 'old pieces are removed');
  for (let x = 0; x <= 1000; x += 10) world.update(x, 2000);   // far off to the side
  assert.ok(scene.children.length <= maxChildren);
  assert.ok(world.treeCells.size <= side * side && world.roadPieces.size <= side && world.groundCells.size <= side * side);

  let triangles = 0;
  scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh) triangles += o.geometry.attributes.position.count / 3; });
  assert.ok(triangles > 0);
});

test('road meshes face upwards', () => {
  const scene = new THREE.Scene();
  const track = ED.createTrack(5);
  const world = new ED.World(scene, track, 5);
  world.update(track.roadX(0), 0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const tri = new THREE.Triangle();
  const normal = new THREE.Vector3();
  for (const piece of world.roadPieces.values()) {
    for (const mesh of piece.children) {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
        tri.set(a, b, c).getNormal(normal);
        assert.ok(normal.y > 0.99, 'a road triangle faces down');
      }
    }
  }
});

test('the car model follows the car', () => {
  const model = ED.createCarModel();
  model.userData.sync({ x: 3, z: 4, heading: 1, wheelSpin: 2, wheelSteer: 0.2 });
  assert.deepStrictEqual([model.position.x, model.position.z, model.rotation.y], [3, 4, 1]);
});

test('the mirrors sit inside the screen: rear one top centre, side ones at the edges', () => {
  const mirrors = new ED.Mirrors(null);   // drawing needs a browser; layout does not
  mirrors.layout(1280, 720);
  const [rear, left, right] = mirrors.mirrors;
  for (const m of mirrors.mirrors) {
    const { x, y } = m.holder.position;
    assert.ok(x - m.w / 2 >= 0 && x + m.w / 2 <= 1280 && y - m.h / 2 >= 0 && y + m.h / 2 <= 720);
  }
  assert.strictEqual(rear.holder.position.x, 640);
  assert.ok(left.holder.position.x < 640 && right.holder.position.x > 640);
});

test('the ground, the road and the trees all sit at the ground height', () => {
  const scene = new THREE.Scene();
  const track = ED.createTrack(5, 'forest');
  const world = new ED.World(scene, track, 5);
  const z = 300;
  world.update(track.roadX(z), z);
  scene.updateMatrixWorld();
  const p = new THREE.Vector3();

  let hilly = 0;
  for (const mesh of world.groundCells.values()) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 37) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      assert.ok(Math.abs(p.y - track.heightAt(p.x, p.z)) < 1e-3);
      if (Math.abs(p.y - track.roadHeight(p.z)) > 2) hilly++;
    }
  }
  assert.ok(hilly > 100, 'the ground away from the road has hills');

  for (const piece of world.roadPieces.values()) {
    const pos = piece.children[0].geometry.attributes.position;   // asphalt
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(piece.matrixWorld);
      const lift = p.y - track.heightAt(p.x, p.z);
      assert.ok(lift > 0.03 && lift < 0.07, 'the road lies just on the ground');
    }
  }

  const m = new THREE.Matrix4(), base = new THREE.Vector3();
  for (const cell of world.treeCells.values()) {
    const trunks = cell.group.children[0];
    cell.trees.forEach((tree, i) => {
      trunks.getMatrixAt(i, m);
      base.setFromMatrixPosition(m).applyMatrix4(trunks.matrixWorld);
      assert.ok(Math.hypot(base.x - tree.x, base.z - tree.z) < 1e-3, 'a tree stands where the car would hit it');
      const sinkIn = track.heightAt(tree.x, tree.z) - base.y;
      assert.ok(sinkIn > 0 && sinkIn < 0.5, 'a tree floats or is buried');
    });
  }
});

test('the car model and the mirrors stand on the ground and tilt with it', () => {
  const model = ED.createCarModel();
  model.userData.sync({ x: 3, y: 7, z: 4, heading: 1, pitch: 0.1, roll: -0.05, wheelSpin: 0, wheelSteer: 0 });
  assert.strictEqual(model.position.y, 7);
  const nose = new THREE.Vector3(0, 0, 1).applyEuler(model.rotation);
  assert.ok(nose.y > 0, 'nose up on an uphill');

  const mirrors = new ED.Mirrors(null);
  const rendered = [];
  mirrors.renderer = { setRenderTarget() {}, clear() {}, render(scene, camera) { rendered.push(camera.position.y); } };
  mirrors.renderViews(new THREE.Scene(), { x: 0, y: 12, z: 0, heading: 0, pitch: 0, spec: ED.VEHICLES.car });
  assert.ok(rendered.every(y => y > 12.9 && y < 13.5), 'mirrors ride with the car');
});

test('1000 km down the road everything is still drawn to the millimetre', () => {
  const far = 1000000;
  for (const courseId of ['ocean', 'mountain', 'country']) {
    const scene = new THREE.Scene(), track = ED.createTrack(5, courseId);
    const world = new ED.World(scene, track, 5), ocean = new ED.Ocean(scene, 5);
    ocean.setTrack(track);
    for (let i = 0; i < 90; i++) world.update(track.roadX(far), far);
    ocean.update(1 / 60, { x: track.roadX(far), z: far, heading: 0 });
    let checked = 0;
    scene.traverse(o => {
      if (!o.isMesh || o.userData.ownGeometry) return;       // the far peaks move with the car
      const points = o.isInstancedMesh ? o.instanceMatrix.array : o.geometry.attributes.position.array;
      let largest = 0;
      for (const v of points) largest = Math.max(largest, Math.abs(v));
      // Numbers under 1024 are kept to better than a tenth of a millimetre on the graphics card.
      assert.ok(largest < 1024, `${courseId}: a point is stored as ${largest}`);
      checked++;
    });
    assert.ok(checked > 100);
  }
});

// What a cell-sized square of the world is made of, by where it is.
const pieces = world => [...[...world.groundCells.keys()].map(k => 'ground ' + k), ...[...world.treeCells.keys()].map(k => 'trees ' + k),
  ...[...world.roadPieces.keys()].map(k => 'road ' + k)];

const SETTLE_FRAMES = 90;           // a second and a half: long enough for everything in view to be built

test('on every course the world reaches past the fog, so nothing pops up in plain sight', () => {
  for (const courseId of ED.COURSE_ORDER) {
    const track = ED.createTrack(5, courseId), fogEnd = track.course.fog[1];
    const world = new ED.World(new THREE.Scene(), track, 5);
    // The worst place is the very edge of a cell.
    for (const [x, z] of [[0.1, 0.1], [49.9, 49.9], [0.1, 49.9], [25, 25]]) {
      world.setTrack(track);
      for (let i = 0; i < SETTLE_FRAMES; i++) world.update(x, z);
      for (let a = 0; a < 360; a += 5) {
        for (const d of [10, fogEnd * 0.5, fogEnd - 0.5]) {
          const px = x + Math.sin(a * Math.PI / 180) * d, pz = z + Math.cos(a * Math.PI / 180) * d;
          const key = ED.cellOf(px) + ',' + ED.cellOf(pz);
          assert.ok(world.groundCells.has(key) && world.treeCells.has(key), `${courseId}: nothing at ${d.toFixed(0)} m`);
          assert.ok(world.roadPieces.has(ED.cellOf(pz)));
        }
      }
    }
  }
});

test('while driving, only a few pieces are built in any one frame, and none is ever missing up close', () => {
  for (const courseId of ['forest', 'semi', 'mountain']) {
    const track = ED.createTrack(5, courseId);
    const world = new ED.World(new THREE.Scene(), track, 5);
    let built = 0;
    const count = name => { const old = world[name]; world[name] = function (...args) { built++; return old.apply(this, args); }; };
    ['buildGround', 'buildRoadPiece', 'buildTreeCell'].forEach(count);
    world.update(track.roadX(0), 0);
    assert.ok(built >= 40, 'the first frame builds everything close by');
    for (let i = 0; i < SETTLE_FRAMES; i++) world.update(track.roadX(0), 0);
    assert.strictEqual(world.waiting.length, 0);
    let most = 0, late = 0;
    const speed = 230 / 3.6;                       // as fast as the motorbike goes
    for (let z = 0; z < 1500; z += speed / 60) {
      built = 0;
      const x = track.roadX(z);
      world.update(x, z);
      most = Math.max(most, built);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const key = (ED.cellOf(x) + i) + ',' + (ED.cellOf(z) + j);
        assert.ok(world.treeCells.has(key) && world.groundCells.has(key), `missing next to the car at ${z.toFixed(0)}`);
      }
      if (world.waiting.length > 0 && world.waiting[0].nearest < 0.6 * track.course.fog[1]) late++;
    }
    assert.ok(most <= 6, `${courseId}: ${most} pieces in one frame`);
    assert.strictEqual(late, 0, `${courseId}: a piece was still missing well inside the fog`);
  }
});

test('the world is the same whether it was built in one go or on the way there', () => {
  const track = ED.createTrack(5, 'semi');
  const driven = new ED.World(new THREE.Scene(), track, 5), placed = new ED.World(new THREE.Scene(), track, 5);
  for (let z = 0; z <= 900; z += 1) driven.update(track.roadX(z), z);
  for (let i = 0; i < 60; i++) driven.update(track.roadX(900), 900);
  for (let i = 0; i < SETTLE_FRAMES; i++) placed.update(track.roadX(900), 900);
  const have = new Set(pieces(driven));
  assert.strictEqual(driven.waiting.length, 0);
  for (const piece of pieces(placed)) assert.ok(have.has(piece), piece + ' is missing');
});

test('being put back on the road far away builds what is around there at once', () => {
  const track = ED.createTrack(5, 'semi');
  const world = new ED.World(new THREE.Scene(), track, 5);
  world.update(track.roadX(0), 0);
  world.update(track.roadX(5000), 5000);
  const cx = ED.cellOf(track.roadX(5000)), cz = ED.cellOf(5000);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) assert.ok(world.treeCells.has((cx + i) + ',' + (cz + j)));
  assert.ok(world.roadPieces.has(ED.cellOf(5000)) && !world.roadPieces.has(0));
});

test('the mirrors take turns: all at first, then never more than two pictures in a frame', () => {
  const mirrors = new ED.Mirrors(null), drawn = [];
  mirrors.renderer = { setRenderTarget(t) { if (t) drawn.push(mirrors.mirrors.find(m => m.target === t).spec.name); }, clear() {}, render() {} };
  const frames = [];
  for (let i = 0; i < 5; i++) {
    mirrors.renderViews(new THREE.Scene(), { x: 0, y: 0, z: 0, heading: 0, pitch: 0, spec: ED.VEHICLES.car });
    frames.push(drawn.splice(0).join(' '));
  }
  assert.deepStrictEqual(frames, ['rear left right', 'left right', 'rear', 'left right', 'rear']);
});

test('the mirrors never overlap or leave the screen, however narrow the window', () => {
  const mirrors = new ED.Mirrors(null);
  for (const width of [320, 500, 640, 720, 800, 1280, 2560]) {
    mirrors.layout(width, 700);
    const edges = mirrors.mirrors.map(m => ({ name: m.spec.name, left: m.holder.position.x - m.w * m.holder.scale.x / 2, right: m.holder.position.x + m.w * m.holder.scale.x / 2 }));
    const [rear, left, right] = edges;
    assert.ok(left.left >= 0 && right.right <= width, `${width}: off the screen`);
    assert.ok(left.right < rear.left && rear.right < right.left, `${width}: overlapping`);
  }
});

test('leafy trees grow among the firs where the course has them, and each tree is drawn exactly once', () => {
  for (const courseId of ED.COURSE_ORDER) {
    const track = ED.createTrack(20261215, courseId), share = track.course.leafyShare || 0;
    const world = new ED.World(new THREE.Scene(), track, 20261215);
    world.update(track.roadX(0), 0);
    let trees = 0, trunks = 0, round = 0, cones = 0;
    for (const cell of world.treeCells.values()) {
      trees += cell.trees.filter(t => ED.obstacleName(t) === 'tree').length;
      for (const mesh of cell.group.children) {
        if (mesh.geometry === world.trunkGeometry) trunks += mesh.count;
        if (mesh.geometry === world.roundGeometry) round += mesh.count;
        if (mesh.geometry === world.crownGeometry) cones += mesh.count;
      }
    }
    assert.strictEqual(trunks, trees, courseId);
    assert.strictEqual(round + cones, trees, courseId);
    assert.ok(Math.abs(round / trees - share) < 0.15, `${courseId}: ${round} of ${trees} are leafy`);
  }
});

test('the patches in the ground match where two squares meet, so no seams show', () => {
  const track = ED.createTrack(5, 'semi'), world = new ED.World(new THREE.Scene(), track, 5);
  const a = world.buildGround(0, 0).geometry.attributes.color, b = world.buildGround(0, 1).geometry.attributes.color;
  const side = Math.round(Math.sqrt(a.count)), shades = new Set();
  for (let i = 0; i < side; i++) {
    const last = (side - 1) * side + i;
    assert.ok(Math.abs(a.getY(last) - b.getY(i)) < 1e-6);
    shades.add(a.getY(last).toFixed(4));
  }
  assert.ok(shades.size > 5, 'the grass is not one flat colour');
});
