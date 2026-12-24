// Keyboard and mouse, in two control modes (M switches between them):
//
//   Mode 1, mouse steering : hold the left mouse button and drag to turn the wheel;
//                            E shifts up and Q shifts down (R, N, 1-5).
//   Mode 2, key steering   : A and D (or Left and Right) turn the wheel; hold Shift and
//                            move the mouse through the H gate, release Shift to engage.
//
// In both modes: W / Up gas, S / Down brake, Space handbrake, C camera, H controls hint,
// T manual or automatic gearbox, K next kind of course, V next vehicle, P self-driving on or off,
// G shadows on or off, 0 sound on or off, - and + (or = ) sound quieter and louder.
// While the car drives itself, any steering, pedal or gear input hands control back.
// Clicking the game locks and hides the mouse pointer (Esc frees it), so the mouse can
// keep moving without ever reaching the edge of the screen. If the browser refuses the
// lock, the normal pointer is used instead.
(function (ED) {
  'use strict';

  const MOUSE_STEERING = 1;
  const KEY_STEERING = 2;
  const MODE_NAMES = {
    [MOUSE_STEERING]: 'Mode 1: mouse steers, E/Q change gear',
    [KEY_STEERING]: 'Mode 2: A/D steer, Shift + mouse change gear',
  };
  const KEYS_KEPT_FROM_PAGE = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

  // Ctrl, Alt and Cmd combinations belong to the browser (Ctrl and - zooms the page, Alt and
  // Left goes back), so the game leaves them alone.
  const isBrowserShortcut = e => Boolean(e.ctrlKey || e.altKey || e.metaKey);

  const isShift = code => code === 'ShiftLeft' || code === 'ShiftRight';
  const VOLUME_KEYS = { Minus: -1, NumpadSubtract: -1, Equal: 1, NumpadAdd: 1 };
  const MUTE_KEYS = ['Digit0', 'Numpad0'];

  // The controls themselves, without any browser events, so they can be tested.
  class Controls {
    constructor({ wheel, shifter, mode = MOUSE_STEERING, onGearChosen, onGearStep, onToggleView, onToggleHelp, onToggleTransmission,
      onModeChange, onNextCourse, onNextVehicle, onToggleAutopilot, onPlayerInput, onVolumeStep, onToggleMute, onToggleShadows }) {
      Object.assign(this, {
        wheel, shifter, onGearChosen, onGearStep, onToggleView, onToggleHelp, onToggleTransmission, onModeChange,
        onNextCourse, onNextVehicle, onToggleAutopilot, onPlayerInput, onVolumeStep, onToggleMute,
        onToggleShadows,
      });
      this.mode = mode;
      this.keys = new Set();
    }

    get modeName() { return MODE_NAMES[this.mode]; }

    setMode(mode) {
      this.mode = mode;
      this.wheel.release();
      this.shifter.cancel();        // a gear change half way through is dropped
      if (this.onModeChange) this.onModeChange(mode);
    }

    // True for keys that steer, work a pedal or change gear in the current mode.
    isDrivingKey(code) {
      const keySteering = this.mode === KEY_STEERING;
      if (isShift(code)) return keySteering;
      if (['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) return true;
      if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(code)) return keySteering;
      if (['KeyE', 'KeyQ'].includes(code)) return !keySteering;
      return false;
    }

    keyDown(code, repeat = false) {
      if (!repeat && this.isDrivingKey(code) && this.onPlayerInput) this.onPlayerInput();
      if (isShift(code)) {
        if (this.mode === KEY_STEERING && !this.shifter.held) this.shifter.grab();
        return;
      }
      this.keys.add(code);
      if (repeat) return;
      if (code === 'KeyM') this.setMode(this.mode === MOUSE_STEERING ? KEY_STEERING : MOUSE_STEERING);
      if (code === 'KeyC') this.onToggleView();
      if (code === 'KeyH') this.onToggleHelp();
      if (code === 'KeyT') this.onToggleTransmission();
      if (code === 'KeyG' && this.onToggleShadows) this.onToggleShadows();
      if (code === 'KeyK' && this.onNextCourse) this.onNextCourse();
      if (code === 'KeyV' && this.onNextVehicle) this.onNextVehicle();
      if (code === 'KeyP' && this.onToggleAutopilot) this.onToggleAutopilot();
      if (code in VOLUME_KEYS && this.onVolumeStep) this.onVolumeStep(VOLUME_KEYS[code]);
      if (MUTE_KEYS.includes(code) && this.onToggleMute) this.onToggleMute();
      if (this.mode === MOUSE_STEERING && code === 'KeyE') this.onGearStep(1);
      if (this.mode === MOUSE_STEERING && code === 'KeyQ') this.onGearStep(-1);
    }

    keyUp(code) {
      if (isShift(code)) {
        if (this.shifter.held) this.onGearChosen(this.shifter.release());
        return;
      }
      this.keys.delete(code);
    }

    buttonDown() {
      if (this.mode !== MOUSE_STEERING) return;
      if (this.onPlayerInput) this.onPlayerInput();
      this.wheel.grab();
    }
    buttonUp() { if (this.mode === MOUSE_STEERING) this.wheel.release(); }

    // dx, dy: mouse movement in pixels since the last event.
    mouseMove(dx, dy) {
      if (this.mode === MOUSE_STEERING) this.wheel.drag(dx);
      else this.shifter.move(dx, dy);
    }

    // Called every frame: A and D turn the wheel in mode 2, more gently at speed.
    update(dt, speedKmh = 0) {
      if (this.mode !== KEY_STEERING) return;
      const direction = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
      this.wheel.steerWithKeys(direction, dt, speedKmh);
    }

    // Lets go of everything, for when the window loses focus.
    releaseAll() {
      this.keys.clear();
      this.wheel.release();
      if (this.shifter.held) this.onGearChosen(this.shifter.release());
    }

    down(...codes) { return codes.some(c => this.keys.has(c)); }
    get throttle() { return this.down('KeyW', 'ArrowUp') ? 1 : 0; }
    get brake() { return this.down('KeyS', 'ArrowDown') ? 1 : 0; }
    get handbrake() { return this.down('Space'); }
  }

  // Connects the controls to the page's keyboard, mouse and pointer lock.
  function setupInput({ lockTarget, onLockChange, ...options }) {
    const controls = new Controls(options);
    let lastX = null, lastY = null;
    const locked = () => document.pointerLockElement === lockTarget;

    function requestLock() {
      if (locked() || !lockTarget.requestPointerLock) return;
      try {
        const request = lockTarget.requestPointerLock();
        if (request && request.catch) request.catch(() => {});   // refused: keep the normal pointer
      } catch (err) { /* refused: keep the normal pointer */ }
    }
    document.addEventListener('pointerlockchange', () => {
      lastX = lastY = null;
      onLockChange(locked());
    });
    document.addEventListener('pointerlockerror', () => onLockChange(false));

    window.addEventListener('keydown', e => {
      if (isBrowserShortcut(e)) return;
      if (KEYS_KEPT_FROM_PAGE.includes(e.code)) e.preventDefault();
      controls.keyDown(e.code, e.repeat);
    });
    window.addEventListener('keyup', e => controls.keyUp(e.code));

    window.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('button, #sound')) return;     // the page's own buttons and the volume
      e.preventDefault();
      requestLock();
      controls.buttonDown();
    });
    window.addEventListener('mouseup', e => { if (e.button === 0) controls.buttonUp(); });

    window.addEventListener('mousemove', e => {
      let dx = 0, dy = 0;
      if (locked()) {
        dx = e.movementX; dy = e.movementY;
      } else {
        if (lastX !== null) { dx = e.clientX - lastX; dy = e.clientY - lastY; }
        lastX = e.clientX; lastY = e.clientY;
      }
      controls.mouseMove(dx, dy);
    });

    window.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('blur', () => controls.releaseAll());
    return controls;
  }

  Object.assign(ED, { Controls, setupInput, isBrowserShortcut, MOUSE_STEERING, KEY_STEERING });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
