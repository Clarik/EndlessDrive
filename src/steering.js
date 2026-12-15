// The steering wheel: hold the mouse button and drag left or right to turn it.
// Let go and it drifts back to centre on its own, taking a couple of seconds.
(function (ED) {
  'use strict';

  const MAX_WHEEL_ANGLE = 450;      // degrees each way, 2.5 turns lock to lock
  const DEGREES_PER_PIXEL = 1.5;    // 300 px of drag reaches full lock
  const RETURN_TIME = 0.7;          // seconds for the angle to shrink to about a third
  const CENTRE_SNAP = 0.5;          // degrees; closer than this counts as centred

  class SteeringWheel {
    constructor() {
      this.angle = 0;               // degrees, positive turns right
      this.held = false;
    }

    grab() { this.held = true; }
    release() { this.held = false; }

    // dx: how far the mouse moved sideways since the last event, in pixels.
    drag(dx) {
      if (!this.held) return;
      const angle = this.angle + dx * DEGREES_PER_PIXEL;
      this.angle = Math.max(-MAX_WHEEL_ANGLE, Math.min(MAX_WHEEL_ANGLE, angle));
    }

    update(dt) {
      if (this.held) return;
      this.angle *= Math.exp(-dt / RETURN_TIME);
      if (Math.abs(this.angle) < CENTRE_SNAP) this.angle = 0;
    }
  }

  Object.assign(ED, { SteeringWheel, MAX_WHEEL_ANGLE });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
