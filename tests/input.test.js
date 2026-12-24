const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');

function setup() {
  const wheel = new ED.SteeringWheel();
  const shifter = new ED.Shifter();
  const log = { gears: [], steps: [], modes: [], views: 0, helps: 0, transmissions: 0 };
  const controls = new ED.Controls({
    wheel, shifter,
    onGearChosen: g => log.gears.push(g),
    onGearStep: d => log.steps.push(d),
    onToggleView: () => log.views++,
    onToggleHelp: () => log.helps++,
    onToggleTransmission: () => log.transmissions++,
    onModeChange: m => log.modes.push(m),
  });
  return { wheel, shifter, controls, log };
}

const frames = (controls, wheel, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) { controls.update(1 / 60); wheel.update(1 / 60); }
};

test('starts in mode 1, and M switches back and forth', () => {
  const { controls, log } = setup();
  assert.strictEqual(controls.mode, ED.MOUSE_STEERING);
  controls.keyDown('KeyM'); controls.keyUp('KeyM');
  assert.strictEqual(controls.mode, ED.KEY_STEERING);
  controls.keyDown('KeyM'); controls.keyUp('KeyM');
  assert.strictEqual(controls.mode, ED.MOUSE_STEERING);
  assert.deepStrictEqual(log.modes, [2, 1]);
  assert.match(controls.modeName, /Mode 1/);
});

test('mode 1: the mouse steers while the button is held; E and Q change gear', () => {
  const { controls, wheel, log } = setup();
  controls.mouseMove(50, 0);
  assert.strictEqual(wheel.angle, 0, 'no button, no steering');
  controls.buttonDown();
  controls.mouseMove(50, 0);
  assert.ok(wheel.angle > 0);
  controls.buttonUp();
  controls.keyDown('KeyE'); controls.keyUp('KeyE');
  controls.keyDown('KeyE', true);                    // a held key repeating does not shift again
  controls.keyDown('KeyQ'); controls.keyUp('KeyQ');
  assert.deepStrictEqual(log.steps, [1, -1]);
});

test('mode 1: A, D and Shift do nothing', () => {
  const { controls, wheel, shifter, log } = setup();
  controls.keyDown('KeyD');
  frames(controls, wheel, 0.5);
  assert.strictEqual(wheel.angle, 0);
  controls.keyDown('ShiftLeft');
  controls.mouseMove(-40, -40);
  controls.keyUp('ShiftLeft');
  assert.strictEqual(shifter.held, false);
  assert.deepStrictEqual(log.gears, []);
});

test('mode 2: D steers right, and letting go eases the wheel back to centre', () => {
  const { controls, wheel } = setup();
  controls.setMode(ED.KEY_STEERING);
  controls.keyDown('KeyD');
  frames(controls, wheel, 0.4);
  const turned = wheel.angle;
  assert.ok(turned > 100);
  controls.keyUp('KeyD');
  frames(controls, wheel, 0.5);
  assert.ok(wheel.angle > 0 && wheel.angle < turned);
  frames(controls, wheel, 5);
  assert.strictEqual(wheel.angle, 0);
});

test('mode 2: A and the left arrow steer left; the mouse button does not steer', () => {
  const { controls, wheel } = setup();
  controls.setMode(ED.KEY_STEERING);
  controls.buttonDown();
  controls.mouseMove(80, 0);
  assert.strictEqual(wheel.angle, 0);
  controls.buttonUp();
  controls.keyDown('ArrowLeft');
  frames(controls, wheel, 0.2);
  assert.ok(wheel.angle < 0);
});

test('mode 2: hold Shift, flick, release Shift picks the gear; E does nothing', () => {
  const { controls, shifter, log } = setup();
  controls.setMode(ED.KEY_STEERING);
  controls.keyDown('ShiftLeft');
  controls.keyDown('ShiftLeft', true);
  for (let i = 0; i < 5; i++) controls.mouseMove(-8, -8);
  controls.keyUp('ShiftLeft');
  controls.keyDown('ShiftRight');
  for (let i = 0; i < 7; i++) controls.mouseMove(0, 10);   // straight down from 1st is 2nd
  controls.keyUp('ShiftRight');
  controls.keyDown('ShiftLeft');                             // a tap of Shift keeps 2nd
  controls.keyUp('ShiftLeft');
  controls.keyDown('KeyE');
  assert.deepStrictEqual(log.gears, ['1', '2', '2']);
  assert.deepStrictEqual(log.steps, []);
});

test('switching mode in the middle of a gear change drops it', () => {
  const { controls, shifter, log } = setup();
  controls.setMode(ED.KEY_STEERING);
  controls.keyDown('ShiftLeft');
  controls.mouseMove(0, -40);
  controls.keyDown('KeyM');
  controls.keyUp('ShiftLeft');
  assert.strictEqual(shifter.held, false);
  assert.deepStrictEqual(log.gears, []);
});

test('no key is bound twice', () => {
  const { controls, log } = setup();
  for (const code of ['KeyW', 'KeyS', 'Space', 'KeyA', 'KeyD']) controls.keyDown(code);
  assert.deepStrictEqual([log.steps, log.modes, log.views, log.helps], [[], [], 0, 0]);
  assert.strictEqual(controls.throttle, 1);
  assert.strictEqual(controls.brake, 1);
  assert.strictEqual(controls.handbrake, true);
  controls.keyDown('KeyC'); controls.keyDown('KeyH');
  assert.deepStrictEqual([log.views, log.helps, log.modes.length], [1, 1, 0]);
});

test('losing focus lets go of every key', () => {
  const { controls } = setup();
  controls.keyDown('KeyW');
  controls.releaseAll();
  assert.strictEqual(controls.throttle, 0);
});

test('T switches the gearbox in either mode', () => {
  for (const mode of [ED.MOUSE_STEERING, ED.KEY_STEERING]) {
    let toggles = 0;
    const controls = new ED.Controls({
      wheel: new ED.SteeringWheel(), shifter: new ED.Shifter(),
      onGearChosen() {}, onGearStep() {}, onToggleView() {}, onToggleHelp() {},
      onToggleTransmission: () => toggles++,
    });
    controls.setMode(mode);
    controls.keyDown('KeyT');
    controls.keyDown('KeyT', true);
    assert.strictEqual(toggles, 1);
  }
});

test('P switches self-driving, and any steering, pedal or gear input takes control back', () => {
  const wheel = new ED.SteeringWheel(), shifter = new ED.Shifter();
  let toggles = 0, takeovers = 0;
  const controls = new ED.Controls({
    wheel, shifter, onGearChosen() {}, onGearStep() {}, onToggleView() {}, onToggleHelp() {},
    onToggleTransmission() {}, onModeChange() {},
    onToggleAutopilot: () => toggles++, onPlayerInput: () => takeovers++,
  });
  controls.keyDown('KeyP'); controls.keyUp('KeyP');
  assert.strictEqual(toggles, 1);
  for (const key of ['KeyC', 'KeyH', 'KeyK', 'KeyA', 'ShiftLeft']) { controls.keyDown(key); controls.keyUp(key); }
  assert.strictEqual(takeovers, 0, 'camera, hint, course, and mode 2 keys in mode 1, are not driving');
  for (const key of ['KeyW', 'KeyS', 'Space', 'KeyE', 'KeyQ']) { controls.keyDown(key); controls.keyUp(key); }
  controls.buttonDown(); controls.buttonUp();
  assert.strictEqual(takeovers, 6);
  controls.keyDown('KeyW', true);
  assert.strictEqual(takeovers, 6, 'a held key repeating counts once');

  controls.setMode(ED.KEY_STEERING);
  takeovers = 0;
  for (const key of ['KeyA', 'ArrowRight', 'ShiftLeft']) { controls.keyDown(key); controls.keyUp(key); }
  controls.buttonDown();
  assert.strictEqual(takeovers, 3);
});

test('Ctrl, Alt and Cmd shortcuts are left to the browser; Shift is the gear stick', () => {
  for (const held of ['ctrlKey', 'altKey', 'metaKey']) assert.ok(ED.isBrowserShortcut({ code: 'Minus', [held]: true }));
  assert.ok(!ED.isBrowserShortcut({ code: 'Minus' }));
  assert.ok(!ED.isBrowserShortcut({ code: 'ShiftLeft', shiftKey: true }));
});

test('on the page, Ctrl and - zooms without changing the volume, and - alone changes it', () => {
  const listeners = {}, target = { addEventListener: (type, f) => { listeners[type] = f; } };
  const saved = { window: globalThis.window, document: globalThis.document };
  globalThis.window = target;
  globalThis.document = { addEventListener() {}, pointerLockElement: null };
  try {
    const steps = [];
    ED.setupInput({
      wheel: new ED.SteeringWheel(), shifter: new ED.Shifter(), lockTarget: {}, onLockChange() {},
      onVolumeStep: d => steps.push(d),
    });
    const press = extra => listeners.keydown({ code: 'Minus', repeat: false, preventDefault() {}, ...extra });
    press({ ctrlKey: true });
    assert.deepStrictEqual(steps, []);
    press({});
    assert.deepStrictEqual(steps, [-1]);
  } finally { Object.assign(globalThis, saved); }
});
