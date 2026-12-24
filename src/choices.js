// What the player chose (vehicle, course, gearbox, controls, camera), kept in the browser so
// the next visit starts the same way. Without storage it all still works, until the page closes.
(function (ED) {
  'use strict';

  const STORAGE_KEY = 'endlessDrive.choices';
  const yesOrNo = v => typeof v === 'boolean';
  // name: [what a new player gets, what counts as a proper saved value]
  const CHOICES = {
    vehicle: [ED.DEFAULT_VEHICLE, v => ED.VEHICLE_ORDER.includes(v)],
    course: [ED.DEFAULT_COURSE, v => ED.COURSE_ORDER.includes(v)],
    automatic: [false, yesOrNo],
    mode: [1, v => v === 1 || v === 2],
    cockpitView: [false, yesOrNo],
    helpHidden: [false, yesOrNo],
    shadows: [null, v => v === null || yesOrNo(v)],    // null: on, unless the computer can't keep up
  };

  class Choices {
    constructor(storage = null) {
      this.storage = storage;
      let saved = null;
      try { saved = storage && JSON.parse(storage.getItem(STORAGE_KEY)); } catch (err) { /* nothing saved, or it is damaged */ }
      this.values = {};
      for (const [name, [standard, isProper]] of Object.entries(CHOICES)) {
        const value = saved && typeof saved === 'object' ? saved[name] : undefined;
        this.values[name] = isProper(value) ? value : standard;
      }
    }

    get(name) { return this.values[name]; }

    set(name, value) {
      if (!(name in CHOICES)) throw new Error('Unknown choice: ' + name);
      this.values[name] = value;
      try {
        if (this.storage) this.storage.setItem(STORAGE_KEY, JSON.stringify(this.values));
      } catch (err) { /* the browser won't keep it */ }
    }
  }

  Object.assign(ED, { Choices, CHOICES_STORAGE_KEY: STORAGE_KEY });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
