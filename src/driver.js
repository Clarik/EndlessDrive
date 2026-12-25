// How a driver in the traffic decides how hard to press the gas or the brake. Pure maths,
// with no Three.js. It is the Intelligent Driver Model, which traffic engineers use to
// imitate real drivers: pull away briskly and ease off near the speed you like, keep a gap
// that grows with your speed, and brake early and gently for something slow or standing
// ahead, but hard if it turns up suddenly.
(function (ED) {
  'use strict';

  const STANDING_GAP = 4;           // metres between bumpers when stopped behind something ...
  const TIME_GAP = 1.5;             // ... plus this many seconds of travel when moving
  const COMFORT_BRAKING = 2.5;      // m/s^2 a driver likes to brake at
  const HARDEST_BRAKING = 9;        // m/s^2 when it has to
  const BRAKING_SPARE = 1.5;        // it brakes at most this many times harder than would just do
  const PASSING_ROOM = 1.6;         // metres; passing something that stands closer than this ...
  const PASSING_SHARE = 0.55;       // ... it slows down, to this share of its speed if it only just fits
  const PASSING_BRAKING = 2;        // m/s^2 it slows down at for that

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // The speed change (m/s^2) a driver going at `speed` chooses.
  //   wanted : the speed it likes to go
  //   accel  : how hard its vehicle pulls away
  //   ahead  : what is in the way, { gap (metres between bumpers), speed (m/s the same way,
  //            below 0 when it is coming closer) }, or null
  function driverAccel(speed, wanted, accel, ahead = null) {
    const free = accel * (1 - Math.pow(speed / Math.max(wanted, 0.1), 4));
    let push = 0, hardest = HARDEST_BRAKING;
    if (ahead) {
      const closing = speed - ahead.speed;
      const gap = STANDING_GAP + Math.max(0, speed * TIME_GAP + (speed * closing) / (2 * Math.sqrt(accel * COMFORT_BRAKING)));
      push = accel * (gap / Math.max(ahead.gap, 0.1)) ** 2;
      // The model alone stamps on the brake as soon as it sees something far away. A real
      // driver brakes about as hard as the distance asks for.
      const needed = closing > 0 ? closing * closing / (2 * Math.max(ahead.gap - STANDING_GAP / 2, 0.1)) : 0;
      hardest = Math.min(HARDEST_BRAKING, Math.max(COMFORT_BRAKING, BRAKING_SPARE * needed));
    }
    return clamp(free - push, -hardest, accel);
  }

  // The fastest a careful driver goes when it is `distance` metres before something standing
  // beside its way with `room` metres to spare. Infinity when there is room enough.
  function passingSpeed(cruise, room, distance) {
    if (room >= PASSING_ROOM) return Infinity;
    const slow = cruise * (PASSING_SHARE + (1 - PASSING_SHARE) * clamp(room / PASSING_ROOM, 0, 1));
    return Math.sqrt(slow * slow + 2 * PASSING_BRAKING * Math.max(0, distance));
  }

  Object.assign(ED, { driverAccel, passingSpeed, STANDING_GAP, HARDEST_BRAKING });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
