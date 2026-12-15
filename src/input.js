// Keyboard and mouse.
//   Mouse button held + drag left/right : turn the steering wheel
//   Shift held + move the mouse        : move the gear stick; release Shift to engage
//   W / Up : throttle    S / Down : brake    Space : handbrake
//   C : change camera    H : show or hide the controls hint
// Clicking the game locks and hides the mouse pointer (Esc frees it), so the mouse can
// keep moving without ever reaching the edge of the screen. If the browser refuses the
// lock, the normal pointer is used instead.
(function (ED) {
  'use strict';

  function setupInput({ wheel, shifter, lockTarget, onGearChosen, onToggleView, onToggleHelp, onLockChange }) {
    const keys = new Set();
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
      if (e.key === 'Shift') {
        if (!shifter.held) {
          wheel.release();            // the hand leaves the wheel for the gear stick
          shifter.grab();
        }
        return;
      }
      if (e.repeat) { keys.add(e.code); return; }
      if (e.code === 'KeyC') onToggleView();
      if (e.code === 'KeyH') onToggleHelp();
      if (['ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
      keys.add(e.code);
    });

    window.addEventListener('keyup', e => {
      if (e.key === 'Shift') {
        if (shifter.held) onGearChosen(shifter.release());
        return;
      }
      keys.delete(e.code);
    });

    window.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      requestLock();
      if (!shifter.held) wheel.grab();
    });

    window.addEventListener('mousemove', e => {
      let dx = 0, dy = 0;
      if (locked()) {
        dx = e.movementX; dy = e.movementY;
      } else if (lastX !== null) {
        dx = e.clientX - lastX; dy = e.clientY - lastY;
      }
      if (!locked()) { lastX = e.clientX; lastY = e.clientY; }
      if (shifter.held) shifter.move(dx, dy);
      else wheel.drag(dx);
    });

    window.addEventListener('mouseup', e => { if (e.button === 0) wheel.release(); });
    window.addEventListener('contextmenu', e => e.preventDefault());

    // If the window loses focus, let go of everything so nothing stays stuck down.
    window.addEventListener('blur', () => {
      keys.clear();
      wheel.release();
      if (shifter.held) onGearChosen(shifter.release());
    });

    const down = (...codes) => codes.some(c => keys.has(c));
    return {
      get throttle() { return down('KeyW', 'ArrowUp') ? 1 : 0; },
      get brake() { return down('KeyS', 'ArrowDown') ? 1 : 0; },
      get handbrake() { return down('Space'); },
    };
  }

  ED.setupInput = setupInput;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
