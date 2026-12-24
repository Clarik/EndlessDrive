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
  const maxChildren = 9 + 9 * 9 + 11 * 11;
  assert.ok(world.treesNear(track.roadX(0) + 30, 0).length > 0);

  for (let z = 0; z <= 2000; z += 10) world.update(track.roadX(z), z);
  assert.ok(scene.children.length <= maxChildren, 'old pieces are removed');
  for (let x = 0; x <= 1000; x += 10) world.update(x, 2000);   // far off to the side
  assert.ok(scene.children.length <= maxChildren);
  assert.ok(world.treeCells.size <= 81 && world.roadPieces.size <= 9 && world.groundCells.size <= 121);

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
    world.update(track.roadX(far), far);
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
