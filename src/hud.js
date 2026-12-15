// The on-screen dashboard: speed, rev counter, gear, the steering wheel, the gear
// stick, warnings, and the controls hint.
(function (ED) {
  'use strict';

  const STICK_SCALE = 45;     // pixels per gate unit in the shifter drawing (centre at 70, 70)

  class Hud {
    constructor() {
      const $ = id => document.getElementById(id);
      this.el = {
        speed: $('speed'), gear: $('gear'), transmission: $('transmission'), rpmBar: $('rpm-bar'), rpmText: $('rpm-text'),
        distance: $('distance'), handbrake: $('handbrake'), message: $('message'),
        wheel: $('wheel-turn'), shifter: $('shifter'), knob: $('stick-knob'),
        help: $('help'), helpButton: $('help-button'), lockNote: $('lock-note'), mode: $('mode'),
        helpModes: { [ED.MOUSE_STEERING]: $('help-mode-1'), [ED.KEY_STEERING]: $('help-mode-2') },
      };
      this.gearLabels = {};
      for (const slot of ED.GATE) this.gearLabels[slot.gear] = $('gate-' + slot.gear);
      this.el.helpButton.addEventListener('click', () => {
        this.toggleHelp();
        this.el.helpButton.blur();      // so Space stays the handbrake, not a button press
      });
    }

    toggleHelp() {
      const hidden = this.el.help.classList.toggle('hidden');
      this.el.helpButton.textContent = hidden ? 'Show controls (H)' : 'Hide controls (H)';
    }

    // Shows which control mode and gearbox are in use, on the dashboard and in the hint.
    showControls(controls, gearbox) {
      this.el.mode.textContent = `${controls.modeName} (M)  ·  ${gearbox.name} gearbox (T)`;
      this.el.transmission.textContent = gearbox.automatic ? 'AUTO' : 'MANUAL';
      // With the automatic, the stick only has D (any forward gear), N and R.
      for (const [gear, label] of Object.entries(this.gearLabels)) {
        label.textContent = !gearbox.automatic ? gear : gear === '3' ? 'D' : gear === 'R' ? 'R' : '';
      }
      for (const [mode, heading] of Object.entries(this.el.helpModes)) {
        heading.classList.toggle('active', Number(mode) === controls.mode);
      }
    }

    setPointerLocked(locked) {
      this.el.lockNote.classList.toggle('hidden', locked);
    }

    update({ car, gearbox, wheel, shifter, distance, handbrake, message }) {
      const e = this.el;
      e.speed.textContent = Math.round(car.speedKmh);
      e.gear.textContent = gearbox.label;
      e.gear.classList.toggle('stalled', car.stalled);
      e.rpmBar.style.width = Math.min(100, (car.rpm / ED.REDLINE_RPM) * 100) + '%';
      e.rpmBar.classList.toggle('redline', car.rpm > ED.REDLINE_RPM * 0.9);
      e.rpmText.textContent = car.stalled ? 'STALLED' : Math.round(car.rpm / 50) * 50 + ' rpm';
      e.distance.textContent = (distance / 1000).toFixed(2) + ' km';
      e.handbrake.classList.toggle('on', handbrake);

      e.wheel.setAttribute('transform', `rotate(${wheel.angle.toFixed(1)} 100 100)`);
      e.shifter.classList.toggle('active', shifter.held);
      e.knob.setAttribute('cx', 70 + shifter.stick.x * STICK_SCALE);
      e.knob.setAttribute('cy', 70 - shifter.stick.y * STICK_SCALE);
      // While Shift is held, light up the gear the stick is in; otherwise the gear in use.
      let selected = shifter.held ? ED.gearAt(shifter.stick) : car.gear;
      if (gearbox.automatic) {
        const selector = shifter.held ? (selected === 'R' || selected === 'N' ? selected : 'D') : gearbox.selector;
        selected = selector === 'D' ? '3' : selector;
      }
      for (const [gear, label] of Object.entries(this.gearLabels)) {
        label.classList.toggle('selected', gear === selected);
      }

      e.message.textContent = message || '';
      e.message.classList.toggle('visible', Boolean(message));
    }
  }

  ED.Hud = Hud;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
