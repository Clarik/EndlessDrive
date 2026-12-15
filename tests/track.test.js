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

// Curvature of the road's centre line (1 / radius), in 1/m.
function curvatureAt(t, z) {
  const h = 0.5;
  const s = t.roadSlope(z), ds = (t.roadSlope(z + h) - t.roadSlope(z - h)) / (2 * h);
  return Math.abs(ds) / Math.pow(1 + s * s, 1.5);
}

function courseStats(courseId, seed = 11) {
  const t = ED.createTrack(seed, courseId);
  let sum = 0, max = 0, n = 0;
  for (let z = 0; z < 8000; z += 1) {
    const k = curvatureAt(t, z);
    sum += k; max = Math.max(max, k); n++;
  }
  return { t, mean: sum / n, minRadius: 1 / max };
}

test('the courses get twistier: Straight, then Semi straight, then Lost in the forest', () => {
  const [straight, semi, forest] = ED.COURSE_ORDER.map(id => courseStats(id));
  assert.deepStrictEqual(ED.COURSE_ORDER, ['straight', 'semi', 'forest']);
  assert.ok(straight.mean * 2 < semi.mean && semi.mean * 2 < forest.mean,
    `mean curvature: ${straight.mean.toFixed(4)} < ${semi.mean.toFixed(4)} < ${forest.mean.toFixed(4)}`);
  assert.ok(straight.minRadius > 300, `straight: tightest bend ${straight.minRadius.toFixed(0)} m`);
  assert.ok(forest.minRadius > 8 && forest.minRadius < 30, `forest: tightest bend ${forest.minRadius.toFixed(0)} m`);
  assert.ok(forest.t.roadHalfWidth < semi.t.roadHalfWidth);
  assert.ok(forest.t.course.treesPerCell > semi.t.course.treesPerCell);
});

test('every course: road and path stay apart, trees stay off the road, and the road is road', () => {
  for (const id of ED.COURSE_ORDER) {
    const t = ED.createTrack(4, id);
    for (let z = -2000; z < 2000; z += 5) {
      assert.strictEqual(t.surfaceAt(t.roadX(z), z), 'road');
      const gap = Math.abs(t.distanceFromRoad(t.pathX(z), z));
      assert.ok(gap > t.roadHalfWidth + ED.PATH_HALF_WIDTH, `${id}: path meets road at z=${z}`);
    }
    for (let cx = -2; cx <= 2; cx++) {
      for (let cz = -4; cz <= 4; cz++) {
        for (const tree of ED.treesForCell(t, 4, cx, cz)) {
          assert.ok(Math.abs(t.distanceFromRoad(tree.x, tree.z)) > t.roadHalfWidth + 1, `${id}: tree on the road`);
        }
      }
    }
  }
});
