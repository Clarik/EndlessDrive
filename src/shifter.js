// The H-pattern gear stick. Hold Shift and move the mouse to move the stick through
// the gate; let go of Shift to put the car in whatever gear the stick is in.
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
  const RAIL_TOLERANCE = 0.15;      // how far off the neutral rail the stick can still go sideways
  const COLUMN_TOLERANCE = 0.12;    // how close to a column the stick must be to go up or down
  const ENGAGE_DEPTH = 0.8;         // how far up or down the stick must be to be in gear
  const PIXELS_PER_UNIT = 50;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Moves the stick by (dx, dy) gate units, keeping it inside the H.
  // Sideways moves only work on the neutral rail; the stick can only leave the rail
  // up or down when it is lined up with a column.
  function moveStick(stick, dx, dy) {
    let { x, y } = stick;
    if (Math.abs(y) <= RAIL_TOLERANCE) x = clamp(x + dx, -1, 1);
    const column = Math.round(x);
    y = clamp(y + dy, -1, 1);
    if (Math.abs(x - column) > COLUMN_TOLERANCE) {
      y = clamp(y, -RAIL_TOLERANCE, RAIL_TOLERANCE);    // between columns: stay on the rail
    } else if (Math.abs(y) > RAIL_TOLERANCE) {
      x = column;                                        // in a column: stay in line with it
    }
    return { x, y };
  }

  function gearAt(stick) {
    if (Math.abs(stick.y) < ENGAGE_DEPTH) return 'N';
    const slot = GATE.find(g => g.x === Math.round(stick.x) && g.y === Math.sign(stick.y));
    return slot ? slot.gear : 'N';
  }

  class Shifter {
    constructor() {
      this.stick = { x: 0, y: 0 };
      this.held = false;            // true while Shift is down; the clutch is in
    }

    grab() { this.held = true; }

    // dxPx, dyPx: mouse movement in screen pixels (screen y grows downwards).
    move(dxPx, dyPx) {
      if (!this.held) return;
      this.stick = moveStick(this.stick, dxPx / PIXELS_PER_UNIT, -dyPx / PIXELS_PER_UNIT);
    }

    // Returns the gear to engage.
    release() {
      this.held = false;
      return gearAt(this.stick);
    }

    // Used when the car is put back on the road.
    reset() {
      this.stick = { x: 0, y: 0 };
      this.held = false;
    }
  }

  Object.assign(ED, { Shifter, moveStick, gearAt, GATE });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
