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
  const [straight, semi, forest] = ['straight', 'semi', 'forest'].map(id => courseStats(id));
  assert.deepStrictEqual(ED.COURSE_ORDER, ['straight', 'semi', 'forest', 'ocean', 'mountain', 'country', 'runway']);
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

// Height along the road's centre line, measured per metre driven (not per metre of z).
function roadProfile(track, from, to, step = 1) {
  const points = [];
  let s = 0, prev = null;
  for (let z = from; z <= to; z += step) {
    const x = track.roadX(z), y = track.heightAt(x, z);
    if (prev) s += Math.hypot(x - prev.x, z - prev.z);
    points.push({ s, y, x, z });
    prev = { x, z };
  }
  return points;
}

test('the road never climbs or drops more than the grade cap, on every course', () => {
  for (const id of ED.COURSE_ORDER) {
    const track = ED.createTrack(11, id);
    assert.ok(track.maxRoadGrade <= ED.GRADE_CAP, `${id}: the waves can add up past the cap`);
    const p = roadProfile(track, -2000, 6000);
    let steepest = 0;
    for (let i = 1; i < p.length; i++) steepest = Math.max(steepest, Math.abs(p[i].y - p[i - 1].y) / (p[i].s - p[i - 1].s));
    assert.ok(steepest <= ED.GRADE_CAP, `${id}: ${(steepest * 100).toFixed(1)}% slope`);
    if (id === 'runway') assert.ok(steepest < 0.005, 'a runway is flat');
    else assert.ok(steepest > ED.GRADE_CAP / 3, `${id}: should have real hills`);
  }
});

test('the road bends over crests and dips gently, with no sudden jumps', () => {
  for (const id of ED.COURSE_ORDER) {
    const track = ED.createTrack(11, id);
    const p = roadProfile(track, 0, 8000, 2);
    let crests = 0, sharpest = 0;
    for (let i = 1; i < p.length - 1; i++) {
      const before = (p[i].y - p[i - 1].y) / (p[i].s - p[i - 1].s);
      const after = (p[i + 1].y - p[i].y) / (p[i + 1].s - p[i].s);
      sharpest = Math.max(sharpest, Math.abs(after - before) / (p[i + 1].s - p[i - 1].s) * 2);
      if (before > 0 && after <= 0) crests++;
      assert.ok(Math.abs(p[i].y - p[i - 1].y) < 0.25, 'a jump in the road');
    }
    assert.ok(crests >= 4, `${id}: only ${crests} hill tops`);
    // Slope changes by at most 0.004 per metre: a curve 250 m across or wider. Even at
    // the car's top speed that pushes it down less than gravity holds it.
    assert.ok(sharpest < 0.004, `${id}: slope changes by ${sharpest.toFixed(4)} per metre`);
  }
});

test('the road is level from side to side, even in bends', () => {
  for (const id of ED.COURSE_ORDER) {
    const track = ED.createTrack(11, id);
    for (let z = 0; z < 3000; z += 7) {
      const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s), w = track.roadHalfWidth;
      const left = track.heightAt(track.roadX(z) + n * w, z - s * n * w);
      const right = track.heightAt(track.roadX(z) - n * w, z + s * n * w);
      assert.ok(Math.abs(left - right) < 0.02, `${id} at z=${z}: ${(left - right).toFixed(3)} m`);
    }
  }
});

test('hills grow away from the road, and the forest is the hilliest course', () => {
  const steepness = {};
  for (const id of ED.COURSE_ORDER) {
    const track = ED.createTrack(11, id);
    const rand = ED.mulberry32(3);
    let beside = 0, slopeSum = 0, count = 0;
    for (let z = 0; z < 4000; z += 5) {
      const x = track.roadX(z), y = track.heightAt(x, z);
      for (const side of [1, -1]) {
        beside = Math.max(beside, Math.abs(track.heightAt(x + side * (track.roadHalfWidth + 2), z) - y));
      }
      // Ground well away from the road, the path and the spurs.
      const fx = x + (60 + rand() * 200) * (rand() < 0.5 ? 1 : -1), fz = z + rand() * 50;
      if (track.distanceFromRoad(fx, fz) === 0) continue;
      const h = track.heightAt(fx, fz);
      slopeSum += Math.hypot(track.heightAt(fx + 1, fz) - h, track.heightAt(fx, fz + 1) - h);
      count++;
    }
    assert.ok(beside < 0.3, `${id}: the shoulder is not flat (${beside.toFixed(2)} m)`);
    steepness[id] = slopeSum / count;
  }
  assert.ok(steepness.straight > 0.01, 'even the straight course has some hills');
  assert.ok(steepness.straight < steepness.semi && steepness.semi < steepness.forest, JSON.stringify(steepness));
});

test('asking about points in any order gives the same answers', () => {
  // The track remembers its last answers to save work; that must never show.
  for (const courseId of ED.COURSE_ORDER) {
    const points = [];
    for (let i = 0; i < 300; i++) points.push([Math.sin(i * 7.3) * 90, Math.round(Math.cos(i * 3.1) * 40) * 12.5]);
    const ask = (track, [x, z]) => [track.heightAt(x, z), track.surfaceAt(x, z), track.isOpenGround(x, z, 2),
      track.roadX(z), track.roadSlope(z), track.pathX(z), track.pathSlope(z)].join();
    const one = ED.createTrack(5, courseId), rows = [...points].sort((a, b) => a[1] - b[1]);
    for (const p of rows) ask(one, p);
    for (const p of points) assert.strictEqual(ask(one, p), ask(ED.createTrack(5, courseId), p));
  }
});
