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
  // Ground + road pieces + tree cells, with one spare ring kept before removal.
  const maxChildren = 1 + 9 + 9 * 9;
  assert.ok(world.treesNear(track.roadX(0) + 30, 0).length > 0);

  for (let z = 0; z <= 2000; z += 10) world.update(track.roadX(z), z);
  assert.ok(scene.children.length <= maxChildren, 'old pieces are removed');
  for (let x = 0; x <= 1000; x += 10) world.update(x, 2000);   // far off to the side
  assert.ok(scene.children.length <= maxChildren);
  assert.ok(world.treeCells.size <= 81 && world.roadPieces.size <= 9);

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
