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
        helpTitle: $('help-title'), helpKeys: $('help-keys'),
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
      if (this.onHelpToggled) this.onHelpToggled(hidden);
    }

    // Shows which control mode and gearbox are in use, on the dashboard and in the hint.
    showControls(controls, gearbox, track) {
      const mouseSteering = controls.mode === ED.MOUSE_STEERING;
      this.controls = controls;
      this.courseName = track.course.name;
      this.vehicleName = gearbox.car.spec.name;
      this.el.transmission.textContent = gearbox.automatic ? 'AUTO' : 'MANUAL';
      this.el.transmission.classList.toggle('auto', gearbox.automatic);

      // The hint: one short line per key, for the mode and gearbox in use only.
      const gears = gearbox.automatic
        ? (mouseSteering ? [['E', 'drive (D)'], ['Q', 'neutral, then reverse']]
          : [['Shift + mouse up', 'drive (D)'], ['Shift + mouse down-right', 'reverse']])
        : (mouseSteering ? [['E / Q', 'gear up / down']] : [['Shift + mouse', 'move the gear stick']]);
      const lines = [
        mouseSteering ? ['Hold mouse + drag', 'steer'] : ['A / D', 'steer'],
        ...gears,
        ['W / S', 'gas / brake'],
        ['Space', 'handbrake (slides the rear at speed)'],
        ['M', 'switch mode'],
        ['V', `vehicle: ${gearbox.car.spec.name}`],
        ['K', `course: ${track.course.name}`],
        ['P', 'self-driving on / off'],
        ['T', gearbox.automatic ? 'manual gearbox' : 'automatic gearbox'],
        ['C', 'camera'],
        ['G', this.shadows ? 'shadows off' : 'shadows on'],
        ...(this.sound ? [['- / +', `volume: ${this.sound.percent}%`], ['0', this.sound.muted ? 'sound on' : 'sound off']] : []),
        ['H', 'hide this'],
      ];
      this.el.helpTitle.textContent = (mouseSteering ? 'Mode 1' : 'Mode 2') + (gearbox.automatic ? ' · Auto' : ' · Manual');
      this.el.helpKeys.replaceChildren(...lines.map(([keys, action]) => {
        const li = document.createElement('li');
        const kbd = document.createElement('kbd');
        kbd.textContent = keys;
        li.append(kbd, action);
        return li;
      }));
      // With the automatic, the stick only has D (any forward gear), N and R.
      for (const [gear, label] of Object.entries(this.gearLabels)) {
        label.textContent = !gearbox.automatic ? gear : gear === '3' ? 'D' : gear === 'R' ? 'R' : '';
      }
    }

    // The sound panel: a mute button and a volume slider. onChange runs after either changes the settings.
    bindSound(settings, onChange) {
      const $ = id => document.getElementById(id);
      this.sound = settings;
      Object.assign(this.el, { sound: $('sound'), soundMute: $('sound-mute'), soundVolume: $('sound-volume'), soundValue: $('sound-value') });
      this.el.soundMute.addEventListener('click', () => {
        settings.toggleMute();
        this.el.soundMute.blur();       // so Space stays the handbrake
        onChange();
      });
      this.el.soundVolume.addEventListener('input', () => {
        settings.setVolume(Number(this.el.soundVolume.value) / 100);
        onChange();
      });
      // Let go of the slider so the arrow keys and Space drive again.
      this.el.soundVolume.addEventListener('change', () => this.el.soundVolume.blur());
      this.showSound();
    }

    showSound() {
      const s = this.sound, e = this.el;
      if (!s) return;
      e.soundMute.textContent = s.silent ? '\u{1F507}' : '\u{1F50A}';     // speaker off / on
      e.soundMute.title = s.muted ? 'Sound on (0)' : 'Sound off (0)';
      if (Number(e.soundVolume.value) !== s.percent) e.soundVolume.value = s.percent;
      e.soundValue.textContent = s.muted ? 'Muted' : s.percent + '%';
      e.sound.classList.toggle('muted', s.muted);
    }

    setPointerLocked(locked) {
      this.el.lockNote.classList.toggle('hidden', locked);
    }

    // The line above the dashboard: vehicle, course, mode, gearbox, and with the automatic what it is
    // doing and how to drive it.
    modeLine(gearbox, selfDriving) {
      const mouseSteering = this.controls.mode === ED.MOUSE_STEERING;
      if (selfDriving) {
        return `SELF-DRIVING (P)  ·  ${this.vehicleName}  ·  ${this.courseName}  ·  ${gearbox.automatic ? 'AUTO ' : 'Manual '}${gearbox.label}` +
          '  ·  Press P, steer, brake or gas to take over';
      }
      const mode = `${this.vehicleName} (V)  ·  ${this.courseName} (K)  ·  Mode ${this.controls.mode} (M)`;
      if (!gearbox.automatic) {
        return `${mode}  ·  Manual (T)  ·  ${mouseSteering ? 'E / Q: gear up / down' : 'Shift + mouse: gear stick'}`;
      }
      const how = mouseSteering ? 'E: drive, Q: neutral / reverse' : 'Shift + mouse up: drive, down-right: reverse';
      return `${mode}  ·  AUTO ${gearbox.label} (T)  ·  ${how}`;
    }

    update({ car, gearbox, wheel, shifter, distance, handbrake, message, selfDriving = false }) {
      const e = this.el;
      const line = this.modeLine(gearbox, selfDriving);
      if (e.mode.textContent !== line) e.mode.textContent = line;
      e.mode.classList.toggle('self-driving', selfDriving);
      e.speed.textContent = Math.round(car.speedKmh);
      e.gear.textContent = gearbox.label;
      e.gear.classList.toggle('stalled', car.stalled);
      e.rpmBar.style.width = Math.min(100, (car.rpm / car.spec.redlineRpm) * 100) + '%';
      e.rpmBar.classList.toggle('redline', car.rpm > car.spec.redlineRpm * 0.9);
      e.rpmText.textContent = car.stalled ? 'STALLED' : Math.round(car.rpm / 50) * 50 + ' rpm';
      e.distance.textContent = (distance / 1000).toFixed(2) + ' km';
      e.handbrake.classList.toggle('on', handbrake);

      e.wheel.setAttribute('transform', `rotate(${wheel.angle.toFixed(1)} 100 100)`);
      e.shifter.classList.toggle('active', shifter.held);
      e.knob.setAttribute('cx', 70 + shifter.stick.x * STICK_SCALE);
      e.knob.setAttribute('cy', 70 - shifter.stick.y * STICK_SCALE);
      // While Shift is held, light up the gear the stick is in; otherwise the gear in use.
      let selected = shifter.held ? shifter.gear : car.gear;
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
