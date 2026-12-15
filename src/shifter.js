// The H-pattern gear stick. Hold Shift and move the mouse to move the stick through the
// gate, like a real gearbox; let go of Shift to put the car in the gear the stick is in.
// The stick stays in its gear between changes, so tapping Shift alone changes nothing.
//
//    1   3   5        Stick position in gate units:
//    |   |   |          x: -1 left column, 0 middle, +1 right column
//    +---N---+          y: +1 top row, 0 neutral rail, -1 bottom row
//    |   |   |
//    2   4   R
(function (ED) {
  'use strict';

  const GATE = [
    { gear: '1', x: -1, y: 1 }, { gear: '3', x: 0, y: 1 }, { gear: '5', x: 1, y: 1 },
    { gear: '2', x: -1, y: -1 }, { gear: '4', x: 0, y: -1 }, { gear: 'R', x: 1, y: -1 },
  ];
  const PIXELS_PER_UNIT = 30;       // mouse pixels to move the stick one gate unit
  const ENGAGE_DEPTH = 0.8;         // how far up or down the stick must be to be in a gear
  const RAIL_DEPTH = 0.4;           // pulled back closer than this, the stick can go sideways again
  const COLUMN_EDGE = 0.5;          // sideways past this picks the left or right column

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const columnOf = x => (x < -COLUMN_EDGE ? -1 : x > COLUMN_EDGE ? 1 : 0);

  function gearAt(stick) {
    if (Math.abs(stick.y) < ENGAGE_DEPTH) return 'N';
    const column = columnOf(stick.x), row = Math.sign(stick.y);
    return GATE.find(g => g.x === column && g.y === row).gear;
  }

  class Shifter {
    constructor() {
      this.stick = { x: 0, y: 0 };
      this.column = null;           // the column the stick is locked into, once it is in a gear
      this.held = false;            // true while Shift is down; the clutch is in
    }

    grab() { this.held = true; }

    // dxPx, dyPx: mouse movement in pixels (screen y grows downwards).
    // The stick goes where the mouse pushes it. Once it reaches a gear it is locked
    // into that column, so pushing on keeps the gear instead of drifting sideways.
    move(dxPx, dyPx) {
      if (!this.held) return;
      let { x, y } = this.stick;
      if (this.column === null) x = clamp(x + dxPx / PIXELS_PER_UNIT, -1, 1);
      y = clamp(y - dyPx / PIXELS_PER_UNIT, -1, 1);
      if (this.column === null && Math.abs(y) >= ENGAGE_DEPTH) this.column = columnOf(x);
      if (this.column !== null && Math.abs(y) < RAIL_DEPTH) this.column = null;
      if (this.column !== null) x = this.column;
      this.stick = { x, y };
    }

    // Returns the gear to engage. The stick stays where it is.
    release() {
      this.held = false;
      return gearAt(this.stick);
    }

    // Lets go of the stick without choosing anything (the gear is set some other way).
    cancel() { this.held = false; }

    // Puts the stick in a gear's slot, or in the middle for N, without engaging anything.
    // Used when the gear was changed some other way, e.g. with E/Q before switching mode.
    placeAt(gear) {
      const slot = GATE.find(g => g.gear === gear);
      this.stick = slot ? { x: slot.x, y: slot.y } : { x: 0, y: 0 };
      this.column = slot ? slot.x : null;
    }

    reset() {
      this.stick = { x: 0, y: 0 };
      this.column = null;
      this.held = false;
    }
  }

  Object.assign(ED, { Shifter, gearAt, GATE, SHIFTER_PIXELS_PER_UNIT: PIXELS_PER_UNIT });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
