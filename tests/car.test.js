const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const DT = 1 / 60;
const idle = { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false };

function drive(car, seconds, controls = {}, surface = 'road') {
  for (let t = 0; t < seconds; t += DT) car.update(DT, { ...idle, ...controls }, surface);
}

test('pulls away in 1st and goes faster in higher gears', () => {
  const car = new ED.Car();
  car.setGear('1');
  drive(car, 2, { throttle: 1 });
  assert.ok(car.speedKmh > 20, `1st: ${car.speedKmh}`);
  car.setGear('2'); drive(car, 3, { throttle: 1 });
  car.setGear('3'); drive(car, 4, { throttle: 1 });
  assert.ok(car.speedKmh > 70, `3rd: ${car.speedKmh}`);
  assert.ok(!car.stalled);
});

test('trying to pull away in 3rd stalls the engine; 1st restarts it', () => {
  const car = new ED.Car();
  car.setGear('3');
  drive(car, 1, { throttle: 1 });
  assert.ok(car.stalled);
  assert.strictEqual(car.speed, 0);
  car.setGear('1');
  assert.ok(!car.stalled);
  drive(car, 2, { throttle: 1 });
  assert.ok(car.speed > 0);
});

test('braking to a stop in 5th does not stall (the clutch opens)', () => {
  const car = new ED.Car();
  car.setGear('5');
  car.speed = 30;
  drive(car, 8, { brake: 1 });
  assert.strictEqual(car.speed, 0);
  assert.ok(!car.stalled);
});

test('reverse goes backwards', () => {
  const car = new ED.Car();
  car.setGear('R');
  drive(car, 2, { throttle: 1 });
  assert.ok(car.speed < -1);
});

test('the handbrake stops the car and holds it', () => {
  const car = new ED.Car();
  car.speed = 15;
  drive(car, 6, { handbrake: true });
  assert.strictEqual(car.speed, 0);
});

test('grass is slower than the road', () => {
  const onRoad = new ED.Car(), onGrass = new ED.Car();
  for (const car of [onRoad, onGrass]) car.setGear('1');
  drive(onRoad, 3, { throttle: 1 }, 'road');
  drive(onGrass, 3, { throttle: 1 }, 'grass');
  assert.ok(onGrass.speed < onRoad.speed);
});

test('turning the wheel right turns the car right (towards -x)', () => {
  const car = new ED.Car();
  car.speed = 10;
  car.setGear('2');
  drive(car, 1, { wheelAngle: 200, throttle: 0.3 });
  assert.ok(car.heading < 0);
  assert.ok(car.x < 0);
});

test('hitting a tree in 4th stops the car and stalls it; 1st gets it going again', () => {
  const car = new ED.Car();
  car.setGear('4');
  car.speed = 20;
  const tree = { x: 0, z: 3, radius: 0.4 };
  let crashed = false;
  for (let i = 0; i < 30 && !crashed; i++) {
    car.update(DT, idle, 'grass');
    crashed = car.collideWithTrees([tree]);
  }
  assert.ok(crashed);
  assert.strictEqual(car.speed, 0);
  assert.ok(car.stalled);

  car.setGear('R');                     // back away from the tree, then drive off in 1st
  drive(car, 1.5, { throttle: 1 });
  car.collideWithTrees([tree]);
  assert.ok(car.z < 0, 'reversed away');
  drive(car, 3, { brake: 1 });
  car.setGear('1');
  drive(car, 1, { throttle: 1, wheelAngle: 400 });
  assert.ok(!car.stalled && car.speed > 0);
});

test('a slow bump into a tree blocks the car without a crash', () => {
  const car = new ED.Car();
  car.setGear('1');
  const tree = { x: 0, z: 2.5, radius: 0.4 };
  let crashed = false;
  for (let t = 0; t < 1; t += DT) {
    car.update(DT, { ...idle, throttle: 0.2 }, 'grass');
    crashed = crashed || car.collideWithTrees([tree]);
  }
  assert.ok(!crashed);
  assert.ok(car.z < 2.5 - 1.25 - 0.4);  // never drove through the trunk
});

test('at speed, turning the wheel further still turns the car more', () => {
  // Before, steering past the grip limit did nothing: at 100 km/h the wheel went dead
  // after about 25 degrees.
  const turned = wheelAngle => {
    const car = new ED.Car();
    car.setGear('4');
    car.speed = 100 / 3.6;
    drive(car, 1, { wheelAngle, throttle: 0.5 });
    return -car.heading;
  };
  const small = turned(30), medium = turned(120), large = turned(400);
  assert.ok(small < medium && medium < large, `${small.toFixed(2)} ${medium.toFixed(2)} ${large.toFixed(2)} rad`);
});

test('steering far past the grip limit scrubs off speed', () => {
  const run = wheelAngle => {
    const car = new ED.Car();
    car.setGear('N');
    car.speed = 25;
    drive(car, 2, { wheelAngle });
    return car.speed;
  };
  assert.ok(run(400) < run(0) - 3);
});

test('a handbrake turn swings the car round further than a normal turn at the same speed', () => {
  const turn = handbrake => {
    const car = new ED.Car();
    car.setGear('3');
    car.speed = 60 / 3.6;
    drive(car, 1, { wheelAngle: 90, handbrake });
    return { yaw: -car.heading, slip: car.slip, car };
  };
  const normal = turn(false), handbrake = turn(true);
  assert.ok(handbrake.yaw > normal.yaw * 1.5, `yaw: normal ${normal.yaw.toFixed(2)}, handbrake ${handbrake.yaw.toFixed(2)} rad`);
  assert.ok(Math.abs(handbrake.slip) > 0.2, 'the car is sliding, pointing further round than it travels');
  assert.strictEqual(normal.slip, 0);

  drive(handbrake.car, 3, { wheelAngle: 0 });   // let go of Space: the rear grips again
  assert.ok(Math.abs(handbrake.car.slip) < 0.02);
});

test('the handbrake alone keeps the car straight, and brakes less than the brake', () => {
  const stopFrom = controls => {
    const car = new ED.Car();
    car.speed = 20;
    drive(car, 1, controls);
    return car;
  };
  const handbrake = stopFrom({ handbrake: true }), brake = stopFrom({ brake: 1 });
  assert.ok(Math.abs(handbrake.heading) < 1e-9 && handbrake.slip === 0);
  assert.ok(handbrake.speed < 20 && handbrake.speed > brake.speed);
});

test('the handbrake holds a stopped car, even with gas in 1st', () => {
  const car = new ED.Car();
  car.setGear('1');
  drive(car, 2, { throttle: 1, handbrake: true });
  assert.strictEqual(car.speed, 0);
  assert.ok(!car.stalled);
  drive(car, 1, { throttle: 1 });
  assert.ok(car.speed > 1, 'drives off once Space is let go');
});

// A long hill: the ground rises and falls along z only.
const rollingHill = grade => ({ heightAt: (x, z) => grade * z });

test('uphill slows the car and downhill speeds it up', () => {
  const coast = ground => {
    const car = new ED.Car();
    car.ground = ground;
    car.placeAt(0, 0, 0);
    car.speed = 20;
    for (let t = 0; t < 5; t += DT) car.update(DT, idle, 'road');
    return car.speed;
  };
  const flat = coast(null), up = coast(rollingHill(0.08)), down = coast(rollingHill(-0.08));
  assert.ok(up < flat - 3, `uphill ${up.toFixed(1)} vs flat ${flat.toFixed(1)}`);
  assert.ok(down > flat + 3, `downhill ${down.toFixed(1)} vs flat ${flat.toFixed(1)}`);
});

test('on a hill the car rolls back in neutral, and the handbrake or brake holds it', () => {
  const parked = controls => {
    const car = new ED.Car();
    car.ground = rollingHill(0.08);
    car.placeAt(0, 0, 0);       // facing uphill
    for (let t = 0; t < 4; t += DT) car.update(DT, { ...idle, ...controls }, 'road');
    return car;
  };
  assert.ok(parked({}).speed < -1, 'rolls back down the hill');
  assert.strictEqual(parked({ handbrake: true }).speed, 0);
  assert.strictEqual(parked({ handbrake: true }).z, 0);
  assert.strictEqual(parked({ brake: 1 }).speed, 0);
});

test('the car never leaves the ground, even flat out over hill tops', () => {
  // Steeper and sharper crests than any road, taken at well over 200 km/h.
  const ground = { heightAt: (x, z) => 5 * Math.sin(z / 30) + 0.3 * Math.sin(x / 9) };
  const car = new ED.Car();
  car.ground = ground;
  car.placeAt(0, 0, 0);
  car.speed = 60;
  car.setGear('5');
  let crests = 0, lastGrade = car.grade;
  for (let t = 0; t < 30; t += DT) {
    car.update(DT, { ...idle, throttle: 1, wheelAngle: 10 * Math.sin(t) }, 'road');
    assert.strictEqual(car.y, ground.heightAt(car.x, car.z));
    if (lastGrade > 0 && car.grade <= 0) crests++;
    lastGrade = car.grade;
  }
  assert.ok(crests >= 5 && car.speed > 40, `${crests} crests at ${car.speedKmh.toFixed(0)} km/h`);
});

test('the car leans and points with the ground under its wheels', () => {
  const car = new ED.Car();
  car.ground = { heightAt: (x, z) => 0.1 * z + 0.05 * x };   // uphill ahead, left side higher
  car.placeAt(0, 0, 0);
  assert.ok(Math.abs(car.pitch - Math.atan(0.1)) < 1e-9);
  assert.ok(Math.abs(car.roll - Math.atan(0.05)) < 1e-9);
  car.placeAt(0, 0, Math.PI);   // turned round: downhill, right side higher
  assert.ok(car.pitch < 0 && car.roll < 0);
});

test('the car remembers what it ran into, so the message and the sound fit it', () => {
  const things = {
    tree: [{}, 'tree'], rock: [{ rock: true }, 'stone'], house: [{ house: true }, 'stone'], 'street light': [{ pole: true }, 'metal'],
  };
  for (const [name, [kind, sound]] of Object.entries(things)) {
    const car = new ED.Car();
    car.speed = 10;
    assert.strictEqual(car.lastObstacle, null);
    const thing = { x: 0, z: 2, radius: 0.5, ...kind };
    assert.ok(car.collideWithTrees([thing]));
    assert.strictEqual(ED.obstacleName(car.lastObstacle), name);
    assert.strictEqual(ED.obstacleSound(car.lastObstacle), sound);
  }
});

test('every thing the courses put beside the road has a name', () => {
  const track = ED.createTrack(20261215, 'country'), names = new Set();
  for (let z = 0; z < 30; z++) for (let x = -2; x < 3; x++) for (const item of ED.treesForCell(track, 20261215, x, z)) names.add(ED.obstacleName(item));
  assert.deepStrictEqual([...names].sort(), ['house', 'street light', 'tree']);
});

test('no vehicle can jump through a thin tree, however fast it goes and however slow the frames', () => {
  const topSpeed = { car: 58, suv: 53, bus: 26, truck: 24, bike: 64 };      // m/s
  for (const [id, speed] of Object.entries(topSpeed)) {
    for (const fps of [144, 60, 30, 20]) {
      for (let gap = 15; gap < 19; gap += 0.13) {
        const car = new ED.Car(ED.VEHICLES[id]);
        car.speed = speed;
        const tree = { x: 0.2, z: gap, radius: 0.25 };
        let crashed = false;
        for (let i = 0; i < fps * 2 && !crashed; i++) {
          car.update(1 / fps, idle, 'road');
          crashed = car.collideWithTrees([tree]);
        }
        assert.ok(crashed && car.z < tree.z, `${id} at ${fps} fps went through a tree ${gap.toFixed(2)} m away`);
        assert.strictEqual(car.speed, 0);
      }
    }
  }
});

test('sliding sideways into a tree is a crash too', () => {
  const slide = trees => {
    const car = new ED.Car();
    car.speed = 20;
    car.slip = 1.1;                                 // pointing ahead, moving mostly to the left
    let crashed = false;
    for (let i = 0; i < 20; i++) { car.update(1 / 60, idle, 'road'); crashed = car.collideWithTrees(trees) || crashed; }
    return { car, crashed };
  };
  const free = slide([]).car;
  assert.ok(free.x > 3 && free.speed > 10, 'it does slide sideways');
  const { car, crashed } = slide([{ x: free.x, z: free.z, radius: 0.4 }]);     // a tree in its way
  assert.ok(crashed && car.speed === 0);
});

test('driving past close to a tree, or away from one it touches, is not a crash', () => {
  const past = new ED.Car();
  past.speed = 50;
  for (let i = 0; i < 60; i++) { past.update(1 / 60, idle, 'road'); assert.ok(!past.collideWithTrees([{ x: 1.3, z: 20, radius: 0.3 }])); }
  assert.ok(past.speed > 40);
  const away = new ED.Car();
  away.speed = 5;
  away.update(1 / 60, idle, 'road');
  assert.ok(!away.collideWithTrees([{ x: 0, z: -2.4, radius: 0.4 }]));
  assert.ok(away.speed > 4);
});

test('changing down to 1st at top speed slows the car, without spinning the engine to pieces', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const spec = ED.VEHICLES[id], slowed = {};
    for (const gear of ['1', '5']) {
      const car = new ED.Car(spec);
      car.speed = 24;
      car.setGear(gear);
      for (let i = 0; i < 30; i++) {
        car.update(1 / 60, idle, 'road');
        assert.ok(car.rpm <= spec.redlineRpm * 1.1 + 1e-6, `${id}: ${car.rpm.toFixed(0)} rpm`);
      }
      slowed[gear] = 24 - car.speed;
    }
    assert.ok(slowed[1] > slowed[5] * 1.2, `${id}: 1st brakes harder than 5th`);
  }
});

test('brushing past a tree scrapes off a little speed; it does not stop the car dead', () => {
  const pass = (side, speed) => {
    const car = new ED.Car();
    car.speed = speed;
    let crashed = false;
    for (let i = 0; i < 90; i++) { car.update(1 / 60, idle, 'road'); crashed = car.collideWithTrees([{ x: side, z: 12, radius: 0.3 }]) || crashed; }
    return { car, crashed };
  };
  const reach = ED.VEHICLES.car.body.radius + 0.3;
  const brush = pass(reach - 0.005, 15);                    // half a centimetre too close
  assert.ok(brush.car.lastObstacle, 'it touched');
  assert.ok(!brush.crashed && brush.car.speed > 13, `slowed to ${brush.car.speed.toFixed(1)} m/s`);
  assert.ok(brush.car.z > 14, 'and got past');
  const hit = pass(reach * 0.5, 15);
  assert.ok(hit.crashed && hit.car.speed === 0, 'a real hit still stops it');
  const nudge = pass(0, 1.5);                               // creeping straight into it
  assert.ok(!nudge.crashed && nudge.car.z < 12 - reach, 'and it never creeps through');
});
