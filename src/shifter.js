// The H-pattern gear stick. Hold Shift and move the mouse to move the stick through the
// gate, like a real gearbox; let go of Shift to put the car in the gear the stick is in.
// The stick stays in its gear between changes, so tapping Shift alone changes nothing.
// A gear also holds the stick like a real gearbox's detent: small mouse moves are
// ignored, and the stick only leaves the gear once it is pulled at least half way
// towards the neutral line.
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
  const ENGAGE_DEPTH = 0.8;         // how far up or down the stick must be to go into a gear
  const LEAVE_DEPTH = 0.5;          // once in a gear, it only comes out when pulled closer than this
  const SLOT_GIVE = 0.3;            // in a gear, the hand can push this far past the slot, so
                                    // pushes and pulls of a shaky hand cancel out instead of the
                                    // pulls adding up and knocking the gear out
  const COLUMN_EDGE = 0.5;          // sideways past this picks the left or right column

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const columnOf = x => (x < -COLUMN_EDGE ? -1 : x > COLUMN_EDGE ? 1 : 0);

  const slotGear = (column, row) => GATE.find(g => g.x === column && g.y === row).gear;

  // The gear at a stick position with no gear held yet (on the way in from neutral).
  function gearAt(stick) {
    if (Math.abs(stick.y) < ENGAGE_DEPTH) return 'N';
    return slotGear(columnOf(stick.x), Math.sign(stick.y));
  }

  class Shifter {
    constructor() {
      this.stick = { x: 0, y: 0 };
      this.column = null;           // the column of the gear the stick is in; null on the neutral rail
      this.held = false;            // true while Shift is down; the clutch is in
    }

    // dxPx, dyPx: mouse movement in pixels (screen y grows downwards).
    // The stick goes where the mouse pushes it. Once it reaches a gear it is locked
    // into that column, so pushing on keeps the gear instead of drifting sideways, and
    // it stays in that gear until it is pulled back past LEAVE_DEPTH.
    move(dxPx, dyPx) {
      if (!this.held) return;
      let { x } = this.stick, y = this.handY;
      if (this.column === null) x = clamp(x + dxPx / PIXELS_PER_UNIT, -1, 1);
      const reach = this.column === null ? 1 : 1 + SLOT_GIVE;
      y = clamp(y - dyPx / PIXELS_PER_UNIT, -reach, reach);
      if (this.column === null && Math.abs(y) >= ENGAGE_DEPTH) this.column = columnOf(x);
      if (this.column !== null && Math.abs(y) < LEAVE_DEPTH) this.column = null;
      if (this.column !== null) x = this.column;
      this.handY = y;
      this.stick = { x, y: clamp(y, -1, 1) };
    }

    grab() {
      this.held = true;
      this.handY = this.stick.y;    // where the hand is; the stick itself stops at the slot
    }

    // The gear the stick is in now: the one it is held in, or N on the neutral rail.
    get gear() {
      return this.column === null ? 'N' : slotGear(this.column, Math.sign(this.stick.y));
    }

    // Returns the gear to engage. A stick still in its gear springs back into the slot;
    // a stick on the neutral rail stays where it was left.
    release() {
      this.held = false;
      const gear = this.gear;
      if (gear !== 'N') this.placeAt(gear);
      return gear;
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
