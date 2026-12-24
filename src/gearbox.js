// The gearbox, manual or automatic (T switches between them).
//
// Manual: the gear the driver picks is the gear the car is in.
// Automatic: the driver only picks D, N or R (E/Q step through R, N, D; on the stick
// any forward gear means D) and the gearbox chooses 1st to 5th itself. It is made a
// little lazy on purpose, so a good manual driver is quicker:
//   - it shifts up early, at 70% of the redline, before the engine makes its best power;
//   - every shift it makes takes 0.6 s with no drive;
//   - it waits a while before kicking down a gear when you floor it;
//   - in 5th it holds the engine below the redline, so it tops out at about 90% of
//     the manual top speed.
(function (ED) {
  'use strict';

  const MANUAL_ORDER = ['R', 'N', '1', '2', '3', '4', '5'];
  const AUTO_ORDER = ['R', 'N', 'D'];
  const FORWARD_GEARS = ['1', '2', '3', '4', '5'];

  // Engine speeds are shares of the vehicle's redline, so the same gearbox suits a
  // motorbike that revs to 11000 rpm and a truck that stops at 2300. In brackets: the car.
  const AUTO_UPSHIFT_SHARE = 0.7;                   // shifts up here (4550 rpm)
  const AUTO_SHIFT_TIME = 0.6;                      // seconds with no drive per automatic shift
  const AUTO_DOWNSHIFT_SHARE = 1500 / 6500;         // drops a gear when the engine falls below this (1500 rpm) ...
  const AUTO_DOWNSHIFT_OVER_IDLE = 1.15;            // ... but never lets it fall this close to idle
  const AUTO_GEAR_SPARE_SHARE = 500 / 6500;         // picking a gear: this much above the downshift point
  const AUTO_KICKDOWN_SHARE = 2500 / 6500;          // floored below this (2500 rpm) ...
  const AUTO_KICKDOWN_DELAY = 1.5;                  // ... for this many seconds drops a gear
  const AUTO_TOP_GEAR_SHARE = 5350 / 6500;          // the engine is held here in 5th (5350 rpm)
  const AUTO_TOP_GEAR_EASE = 200 / 6500;            // over this the throttle is eased off (200 rpm)

  // The gear one step up (+1) or down (-1) from `gear` in `order`, stopping at the ends.
  function stepGear(order, gear, direction) {
    const i = order.indexOf(gear);
    return order[Math.max(0, Math.min(order.length - 1, i + direction))];
  }

  // What a gear picked on the stick means to the automatic: R, N, or any forward gear is D.
  const selectorFor = gear => (gear === 'R' || gear === 'N' ? gear : 'D');

  class Gearbox {
    constructor(car) {
      this.car = car;
      this.automatic = false;
      this.selector = 'N';          // automatic only: D, N or R
      this.shiftLeft = 0;           // seconds left of an automatic shift
      this.nextGear = null;
      this.flooredLow = 0;          // seconds spent floored at low rpm, for the kickdown
    }

    get name() { return this.automatic ? 'Automatic' : 'Manual'; }

    // True while the automatic is between gears: the clutch is open.
    get shifting() { return this.shiftLeft > 0; }

    // What the dashboard shows: the gear, or D with the gear the automatic is in.
    get label() {
      if (!this.automatic) return this.car.gear;
      return this.selector === 'D' ? 'D' + (this.nextGear || this.car.gear) : this.selector;
    }

    // The slot the gear stick sits in: the gear itself, or for the automatic D (the
    // middle top slot), N or R.
    get stickGear() {
      if (!this.automatic) return this.car.gear;
      return this.selector === 'D' ? '3' : this.selector;
    }

    toggleAutomatic() {
      this.automatic = !this.automatic;
      this.cancelShift();
      if (this.automatic) this.select(selectorFor(this.car.gear));
    }

    // A gear picked on the stick.
    choose(gear) {
      if (this.automatic) this.select(selectorFor(gear));
      else this.car.setGear(gear);
    }

    // E (+1) and Q (-1).
    step(direction) {
      if (this.automatic) this.select(stepGear(AUTO_ORDER, this.selector, direction));
      else this.car.setGear(stepGear(MANUAL_ORDER, this.car.gear, direction));
    }

    putInNeutral() {
      this.cancelShift();
      this.selector = 'N';
      this.car.setGear('N');
    }

    // Automatic only: D, N or R.
    select(selector) {
      this.selector = selector;
      this.cancelShift();
      if (selector !== 'D') this.car.setGear(selector);
      else if (!FORWARD_GEARS.includes(this.car.gear)) this.car.setGear(this.gearForSpeed());
    }

    // The engine speed below which the automatic drops a gear.
    get downshiftRpm() {
      const spec = this.car.spec;
      return Math.max(AUTO_DOWNSHIFT_SHARE * spec.redlineRpm, AUTO_DOWNSHIFT_OVER_IDLE * spec.idleRpm);
    }

    // The highest gear that keeps the engine comfortably turning at the current speed.
    // Rolling backwards, only 1st can take up the drive.
    gearForSpeed() {
      if (this.car.speed < 0) return '1';
      const wanted = this.downshiftRpm + AUTO_GEAR_SPARE_SHARE * this.car.spec.redlineRpm;
      for (const gear of ['5', '4', '3', '2']) {
        if (this.car.rpmInGear(gear) >= wanted) return gear;
      }
      return '1';
    }

    // Called every frame before the car moves. Returns the throttle to use.
    update(dt, throttle) {
      if (!this.automatic || this.selector !== 'D') return throttle;
      const car = this.car;
      if (car.stalled) { car.setGear('1'); return throttle; }   // the automatic restarts in 1st

      if (this.shiftLeft > 0) {
        this.shiftLeft -= dt;
        if (this.shiftLeft <= 0) {
          car.setGear(this.nextGear);
          this.cancelShift();
        }
        return throttle;
      }

      const redline = car.spec.redlineRpm, upshiftRpm = AUTO_UPSHIFT_SHARE * redline;
      const gear = Number(car.gear);
      const lowerGearRpm = gear > 1 ? car.rpmInGear(String(gear - 1)) : Infinity;
      if (gear < 5 && car.rpm >= upshiftRpm) {
        this.startShift(gear + 1);
      } else if (gear > 1 && car.rpmInGear(car.gear) < this.downshiftRpm) {
        this.startShift(gear - 1);
      } else {
        const floored = throttle >= 0.9 && car.rpm < AUTO_KICKDOWN_SHARE * redline && lowerGearRpm < upshiftRpm;
        this.flooredLow = floored ? this.flooredLow + dt : 0;
        if (this.flooredLow >= AUTO_KICKDOWN_DELAY) this.startShift(gear - 1);
      }

      if (car.gear === '5') {
        const room = (AUTO_TOP_GEAR_SHARE * redline - car.rpm) / (AUTO_TOP_GEAR_EASE * redline);
        return throttle * Math.max(0, Math.min(1, room));
      }
      return throttle;
    }

    startShift(gear) {
      this.nextGear = String(gear);
      this.shiftLeft = AUTO_SHIFT_TIME;
      this.flooredLow = 0;
    }

    cancelShift() {
      this.shiftLeft = 0;
      this.nextGear = null;
      this.flooredLow = 0;
    }
  }

  Object.assign(ED, {
    Gearbox, stepGear, MANUAL_ORDER, AUTO_ORDER,
    AUTO_UPSHIFT_SHARE, AUTO_SHIFT_TIME, AUTO_KICKDOWN_DELAY, AUTO_TOP_GEAR_SHARE,
  });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
