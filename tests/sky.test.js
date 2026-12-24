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
  sky.update(0.5);
  assert.strictEqual(sky.uniforms.time.value, 0.5);
  const { depthTest, depthWrite, side } = sky.dome.material;
  assert.deepStrictEqual([depthTest, depthWrite, side], [false, false, THREE.BackSide]);
  assert.ok(sky.dome.renderOrder < 0 && sky.dome.frustumCulled === false);
});
