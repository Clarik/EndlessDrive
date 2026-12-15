// The steering wheel. It is turned either by dragging the mouse with the button held,
// or by holding A or D. Let go and it drifts back to centre on its own.
(function (ED) {
  'use strict';

  const MAX_WHEEL_ANGLE = 450;      // degrees each way, 2.5 turns lock to lock
  const DEGREES_PER_PIXEL = 1.5;    // 300 px of drag reaches full lock
  const RETURN_TIME = 0.7;          // seconds for the angle to shrink to about a third
  const CENTRE_SNAP = 0.5;          // degrees; closer than this counts as centred
  const KEY_TURN_RATE = 540;        // degrees per second while A or D is held (full lock in 0.8 s)
  const KEY_COUNTER_RATE = 1080;    // degrees per second when the key turns the wheel back towards centre
  // A and D get gentler as speed rises: both how far they turn the wheel and how fast.
  const KEY_FULL_LOCK_BELOW = 30;   // km/h; full lock and full rate up to this speed
  const KEY_LIMIT_FROM = 150;       // km/h; at and above this ...
  const KEY_LIMIT_SHARE = 0.18;     // ... A and D reach only this share of lock, this much slower

  // How much of the wheel's lock (and turning speed) A and D get at a speed.
  function keySteeringShare(speedKmh) {
    const t = (speedKmh - KEY_FULL_LOCK_BELOW) / (KEY_LIMIT_FROM - KEY_FULL_LOCK_BELOW);
    return 1 - (1 - KEY_LIMIT_SHARE) * Math.max(0, Math.min(1, t));
  }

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
    // Holding a key turns the wheel steadily towards a limit that shrinks with speed;
    // letting go hands it back to the return to centre.
    steerWithKeys(direction, dt, speedKmh = 0) {
      if (direction === 0) { this.held = false; return; }
      this.held = true;
      const share = keySteeringShare(speedKmh);
      const target = direction * MAX_WHEEL_ANGLE * share;
      const gap = target - this.angle;
      // Turning away from centre is gentle at speed; turning back towards it is always quick.
      const towardsCentre = Math.sign(gap) !== Math.sign(this.angle) && this.angle !== 0;
      const step = (towardsCentre ? KEY_COUNTER_RATE : KEY_TURN_RATE * share) * dt;
      this.turn(Math.sign(gap) * Math.min(Math.abs(gap), step));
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

  Object.assign(ED, { SteeringWheel, MAX_WHEEL_ANGLE, keySteeringShare });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
