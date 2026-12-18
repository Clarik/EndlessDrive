// What the game tells the sound: fence contact and hit speed from the car, and the
// volume and mute keys.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

const SEED = 20261215;
const coasting = { throttle: 0, brake: 0, handbrake: false, wheelAngle: 0, shifting: false };

test('the car says when it touches the fence and how fast it went into it', () => {
  const track = ED.createTrack(SEED, 'ocean');
  // Steering left keeps pressing into the fence, which is on the left.
  const drive = (degrees, wheelAngle = 0) => {
    const car = new ED.Car();
    car.ground = track;
    const z = 400, along = Math.atan(track.roadSlope(z));
    car.placeAt(track.roadX(z) + 3, z, along + degrees * Math.PI / 180);
    car.speed = 25;
    let touched = 0, hardest = 0;
    for (let t = 0; t < 0.5; t += 1 / 60) {
      car.update(1 / 60, { ...coasting, wheelAngle }, 'road');
      car.collideWithFence(track);
      if (car.touchingFence) touched++;
      hardest = Math.max(hardest, car.fenceImpact);
    }
    return { car, touched, hardest };
  };
  const straightOn = drive(90), glancing = drive(15);
  assert.ok(straightOn.hardest > 20, `straight on: ${straightOn.hardest.toFixed(1)} m/s`);
  assert.ok(glancing.hardest > 2 && glancing.hardest < 10, `glancing: ${glancing.hardest.toFixed(1)} m/s`);
  const pressing = drive(15, -60);
  // The fence pushes it out each time, so it touches every few frames, not every frame.
  assert.ok(pressing.touched >= 3, `keeps touching while steering into it (${pressing.touched} frames)`);
  // Away from the fence, or on a course with none, nothing is touched.
  const clear = new ED.Car();
  clear.placeAt(track.roadX(400) - 2, 400, 0);
  clear.collideWithFence(track);
  assert.strictEqual(clear.touchingFence, false);
  assert.strictEqual(clear.fenceImpact, 0);
  glancing.car.collideWithFence(ED.createTrack(SEED, 'semi'));
  assert.strictEqual(glancing.car.touchingFence, false);
});

test('0 turns sound off and on, - and + (or =) change the volume, without taking over from self-driving', () => {
  const log = { steps: [], mutes: 0, takeovers: 0 };
  const controls = new ED.Controls({
    wheel: new ED.SteeringWheel(), shifter: new ED.Shifter(),
    onGearChosen() {}, onGearStep() {}, onToggleView() {}, onToggleHelp() {}, onToggleTransmission() {},
    onPlayerInput: () => log.takeovers++,
    onVolumeStep: d => log.steps.push(d),
    onToggleMute: () => log.mutes++,
  });
  for (const code of ['Minus', 'Equal', 'NumpadSubtract', 'NumpadAdd', 'Digit0', 'Numpad0']) {
    controls.keyDown(code); controls.keyUp(code);
  }
  controls.keyDown('Equal', true);       // a held key repeats nothing
  assert.deepStrictEqual(log.steps, [-1, 1, -1, 1]);
  assert.strictEqual(log.mutes, 2);
  assert.strictEqual(log.takeovers, 0);
});
