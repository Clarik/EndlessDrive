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
