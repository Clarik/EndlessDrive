const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const track = ED.createTrack(7);

test('the road goes on forever in both directions', () => {
  for (const z of [-1e6, -500, 0, 500, 1e6]) {
    assert.ok(Number.isFinite(track.roadX(z)));
    assert.strictEqual(track.surfaceAt(track.roadX(z), z), 'road');
  }
});

test('bends are gentle enough to drive (radius over 40 m)', () => {
  const step = 0.5;
  for (let z = 0; z < 5000; z += step) {
    const curvature = Math.abs(track.roadSlope(z + step) - track.roadSlope(z)) / step;
    assert.ok(1 / curvature > 40, `too tight at z=${z}`);
  }
});

test('the dirt path is dirt and does not touch the road', () => {
  for (let z = 0; z < 3000; z += 10) {
    assert.strictEqual(track.surfaceAt(track.pathX(z), z), 'dirt');
    const gap = Math.abs(track.distanceFromRoad(track.pathX(z), z));
    assert.ok(gap > ED.ROAD_HALF_WIDTH + ED.PATH_HALF_WIDTH, `path meets road at z=${z}`);
  }
});

test('spurs connect the road and the path with dirt', () => {
  const [zs] = track.spursBetween(0, 400);
  const midway = (track.roadX(zs) + track.pathX(zs)) / 2;
  assert.strictEqual(track.surfaceAt(midway, zs), 'dirt');
});

test('no tree grows on the road, path or spurs', () => {
  for (let cx = -4; cx <= 4; cx++) {
    for (let cz = -10; cz <= 10; cz++) {
      for (const tree of ED.treesForCell(track, 7, cx, cz)) {
        assert.strictEqual(track.surfaceAt(tree.x, tree.z), 'grass');
        assert.ok(Math.abs(track.distanceFromRoad(tree.x, tree.z)) > ED.ROAD_HALF_WIDTH + 2);
      }
    }
  }
});

test('the forest is the same every time you come back', () => {
  assert.deepStrictEqual(ED.treesForCell(track, 7, 3, -12), ED.treesForCell(track, 7, 3, -12));
  assert.notDeepStrictEqual(ED.treesForCell(track, 7, 3, -12), ED.treesForCell(track, 7, 4, -12));
});

test('far from the road there is still forest', () => {
  const trees = ED.treesForCell(track, 7, 40, 40);
  assert.ok(trees.length > 20);
});
