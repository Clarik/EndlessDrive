// Keeps the driver near the road: past MAX_DISTANCE metres from it a warning counts
// down, and if the car is still too far away when it reaches zero, it is put back
// in the middle of the road.
(function (ED) {
  'use strict';

  const MAX_DISTANCE = 150;     // metres from the road's centre line
  const COUNTDOWN = 10;         // seconds

  class RoadRescue {
    constructor() { this.secondsLeft = null; }   // null when no warning is showing

    // Returns true when the car should be put back on the road now.
    update(dt, distanceFromRoad) {
      if (Math.abs(distanceFromRoad) <= MAX_DISTANCE) {
        this.secondsLeft = null;
        return false;
      }
      this.secondsLeft = (this.secondsLeft === null ? COUNTDOWN : this.secondsLeft) - dt;
      if (this.secondsLeft > 0) return false;
      this.secondsLeft = null;
      return true;
    }
  }

  // The point in the middle of the road nearest the car, facing along the road in
  // whichever direction is closer to the way the car was facing.
  function roadSpotNear(track, car) {
    const z = car.z;
    const alongRoad = Math.atan(track.roadSlope(z));   // heading that follows the road towards +z
    const facingBack = Math.cos(car.heading - alongRoad) < 0;
    return { x: track.roadX(z), z, heading: facingBack ? alongRoad + Math.PI : alongRoad };
  }

  Object.assign(ED, { RoadRescue, roadSpotNear, MAX_DISTANCE_FROM_ROAD: MAX_DISTANCE });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
