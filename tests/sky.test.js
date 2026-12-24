// The sky, the fog and the light, without drawing them (that needs a browser).
const test = require('node:test');
const assert = require('node:assert');
require('../vendor/three/three.js');
const ED = require('./load');
const THREE = globalThis.THREE;

test('on every course the land fades into the exact colour of the sky at the horizon', () => {
  const scene = new THREE.Scene(), sky = new ED.Sky(scene);
  for (const id of ED.COURSE_ORDER) {
    const course = ED.COURSES[id];
    sky.setCourse(course);
    assert.strictEqual(scene.fog.color.getHex(), sky.uniforms.horizon.value.getHex(), id);
    assert.deepStrictEqual([scene.fog.near, scene.fog.far], course.fog);
  }
});

test('the forest is darker than the open courses, with no sun showing', () => {
  const sky = new ED.Sky(new THREE.Scene()), light = id => { sky.setCourse(ED.COURSES[id]); return sky.sun.intensity + sky.skyLight.intensity; };
  assert.ok(light('forest') < 0.6 * light('semi'));
  light('forest');
  assert.strictEqual(sky.uniforms.sun.value, 0);
  light('ocean');
  assert.strictEqual(sky.uniforms.sun.value, 1, 'it comes back on the next course');
});

test('the clouds drift, and the sky is always drawn behind everything else', () => {
  const sky = new ED.Sky(new THREE.Scene());
  sky.update(0.5, { x: 0, y: 0, z: 0, heading: 0 });
  assert.strictEqual(sky.uniforms.time.value, 0.5);
  const { depthTest, depthWrite, side } = sky.dome.material;
  assert.deepStrictEqual([depthTest, depthWrite, side], [false, false, THREE.BackSide]);
  assert.ok(sky.dome.renderOrder < 0 && sky.dome.frustumCulled === false);
});

test('the shadows travel with the car: some way behind it, further ahead, however far and whichever way it goes', () => {
  const sky = new ED.Sky(new THREE.Scene()), camera = sky.sun.shadow.camera;
  for (const z of [0, 12345.678, 900000]) {
    for (let heading = 0; heading < 6.3; heading += 0.7) {
      const car = { x: 20, y: -7, z, heading };
      sky.update(1 / 60, car);
      camera.position.copy(sky.sun.position);
      camera.lookAt(sky.sun.target.position);
      camera.updateMatrixWorld();
      for (const ahead of [-15, 0, 50, 90]) {
        const p = new THREE.Vector3(car.x + Math.sin(heading) * ahead, car.y, car.z + Math.cos(heading) * ahead).project(camera);
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1, `${ahead} m ahead is outside the shadows`);
      }
    }
  }
});

test('the shadows move in whole shadow pixels, so their edges do not crawl', () => {
  const sky = new ED.Sky(new THREE.Scene()), pixel = 2 * ED.SHADOW_HALF_SIZE / ED.SHADOW_PIXELS;
  const side = new THREE.Vector3(0, 1, 0).cross(sky.sunDirection).normalize();
  const up = new THREE.Vector3().crossVectors(sky.sunDirection, side);
  for (let i = 0; i < 50; i++) {
    sky.update(1 / 60, { x: i * 0.013, y: i * 0.007, z: i * 0.31, heading: i * 0.01 });
    for (const axis of [side, up]) {
      const pixels = sky.sun.target.position.dot(axis) / pixel;
      assert.ok(Math.abs(pixels - Math.round(pixels)) < 1e-6);
    }
  }
});

test('trees, vehicles and houses cast shadows; the ground and the road only catch them', () => {
  const scene = new THREE.Scene(), track = ED.createTrack(5, 'country'), world = new ED.World(scene, track, 5);
  world.update(track.roadX(0), 0);
  for (const mesh of world.groundCells.values()) assert.ok(mesh.receiveShadow && !mesh.castShadow);
  const [road] = [...world.roadPieces.values()];
  assert.ok(road.children[0].receiveShadow && !road.children[0].castShadow);
  let casting = 0;
  for (const cell of world.treeCells.values()) cell.group.traverse(o => { if (o.isMesh && o.material !== world.materials.lamp) { assert.ok(o.castShadow); casting++; } });
  assert.ok(casting > 10);
  ED.createVehicleModel(ED.VEHICLES.bus).traverse(o => { if (o.isMesh) assert.ok(o.castShadow); });
});
