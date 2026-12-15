// The gearbox: what happens when the driver picks a gear, either straight from the
// gear stick or one step at a time with E and Q.
(function (ED) {
  'use strict';

  const MANUAL_ORDER = ['R', 'N', '1', '2', '3', '4', '5'];

  // The gear one step up (+1) or down (-1) from `gear`, stopping at the ends.
  function stepGear(order, gear, direction) {
    const i = order.indexOf(gear);
    return order[Math.max(0, Math.min(order.length - 1, i + direction))];
  }

  class Gearbox {
    constructor(car) {
      this.car = car;
    }

    choose(gear) { this.car.setGear(gear); }
    step(direction) { this.choose(stepGear(MANUAL_ORDER, this.car.gear, direction)); }
    get label() { return this.car.gear; }
  }

  Object.assign(ED, { Gearbox, stepGear, MANUAL_ORDER });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
