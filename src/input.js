// Keyboard and mouse.
//   Mouse button held + drag left/right : turn the steering wheel
//   Shift held + move the mouse        : move the gear stick; release Shift to engage
//   W / Up : throttle    S / Down : brake    Space : handbrake
//   C : change camera    H : show or hide the controls hint
(function (ED) {
  'use strict';

  function setupInput({ wheel, shifter, onGearChosen, onToggleView, onToggleHelp }) {
    const keys = new Set();
    let lastX = null, lastY = null;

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
      if (!shifter.held) wheel.grab();
    });

    window.addEventListener('mousemove', e => {
      if (lastX !== null) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        if (shifter.held) shifter.move(dx, dy);
        else wheel.drag(dx);
      }
      lastX = e.clientX;
      lastY = e.clientY;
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
