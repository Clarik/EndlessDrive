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
  drive(car, 4, { handbrake: true });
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
