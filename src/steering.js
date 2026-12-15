// The steering wheel. It is turned either by dragging the mouse with the button held,
// or by holding A or D. Let go and it drifts back to centre on its own.
(function (ED) {
  'use strict';

  const MAX_WHEEL_ANGLE = 450;      // degrees each way, 2.5 turns lock to lock
  const DEGREES_PER_PIXEL = 1.5;    // 300 px of drag reaches full lock
  const RETURN_TIME = 0.7;          // seconds for the angle to shrink to about a third
  const CENTRE_SNAP = 0.5;          // degrees; closer than this counts as centred
  const KEY_TURN_RATE = 540;        // degrees per second while A or D is held (full lock in 0.8 s)
  const KEY_COUNTER_RATE = 1080;    // degrees per second when the key turns against the wheel

  class SteeringWheel {
    constructor() {
      this.angle = 0;               // degrees, positive turns right
      this.held = false;
    }

    grab() { this.held = true; }
    release() { this.held = false; }

    // dx: how far the mouse moved sideways since the last event, in pixels.
    drag(dx) {
      if (this.held) this.turn(dx * DEGREES_PER_PIXEL);
    }

    // direction: -1 while A is held, +1 while D is held, 0 when neither is.
    // Holding a key turns the wheel steadily; letting go hands it back to the
    // slow return to centre.
    steerWithKeys(direction, dt) {
      if (direction === 0) { this.held = false; return; }
      this.held = true;
      const against = this.angle !== 0 && Math.sign(this.angle) !== direction;
      this.turn(direction * (against ? KEY_COUNTER_RATE : KEY_TURN_RATE) * dt);
    }

    turn(degrees) {
      const angle = this.angle + degrees;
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
