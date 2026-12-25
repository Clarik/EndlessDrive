// Driving where there are no lanes: on the Runway each driver keeps to the half on its right,
// but picks its own line on it. Pure maths, used by the traffic.
//
// A line is a distance from the runway's centre line (metres, positive is left). A few times a
// second a driver weighs the lines it could take by how hard it would have to brake on each
// one (driver.js), the way traffic engineers model lane changes (the MOBIL rule): it moves
// over when that is clearly better, and only when nobody is beside it or coming up fast from
// behind. So it goes round whatever is slow or standing in its way, and stops if there is no
// way round. Now and then it also takes another line just because it feels like it.
(function (ED) {
  'use strict';

  const CENTRE_ROOM = 1.6;          // metres kept from the centre line ...
  const EDGE_ROOM = 2;              // ... and from the edge
  const SIDE_ROOM = 0.7;            // metres it wants free on each side of it to go past something
  const SEE_AHEAD = 180, SEE_BEHIND = 60;       // metres
  const SHIFT_PER_MS = 0.45;        // moving over, it goes at most this far sideways for each metre along ...
  const SHIFT_MIN = 0.5;            // ... (this many m/s when it hardly moves) ...
  const SHIFT_MAX = 2.6;            // ... and at most this many ...
  const HURRY = 1.6;                // ... times this in an emergency
  const SURE_SHARE = 0.6;           // the share of that it can count on when it works out whether it gets past
  const TRIES = [1.8, 3.6, 5.4, 7.2, 10];       // metres to the side it looks for a better line
  const PULL_AWAY = 4;              // m/s: standing still, it reckons with this speed
  const ROOM_AHEAD = 25;            // metres that must be free on the way round something it stands behind
  const WORTH_IT = 0.5;             // m/s^2 a line must be better before it moves over ...
  const MOVE_COST = 0.08;           // ... plus this for each metre it has to move
  const REAR_TIME = 3;              // seconds that something faster behind must be away ...
  const REAR_GAP = 4;               // ... and metres that anything behind must be
  const MEET_AHEAD = 7;             // seconds ahead it works out whom it will meet
  const HARD = -3;                  // m/s^2: it never moves over to a line where it has to brake harder than this ...
  const AWAY = 0.1;                 // ... unless it is no worse. Each metre further from the danger is worth this much

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const towards = (from, to, step) => from + clamp(to - from, -step, step);
  const shiftSpeed = speed => clamp(SHIFT_PER_MS * speed, SHIFT_MIN, SHIFT_MAX);

  // The lines a vehicle may take, [lowest, highest], going towards +z (dir 1) or -z (dir -1).
  function lineRange(track, spec, dir) {
    const inner = CENTRE_ROOM + spec.halfWidth, outer = track.roadHalfWidth - EDGE_ROOM - spec.halfWidth;
    return dir > 0 ? [-outer, -inner] : [inner, outer];
  }

  // What a driver sees: every body near it, measured from where it is.
  //   along (metres ahead, middle to middle), reach (their half lengths together), d (the line
  //   it is on) and line (the one it is moving to), speed (m/s the driver's way), drift (m/s
  //   to the left), halfWidth
  function lookAround(track, me, dir, others) {
    const s = track.roadSlope(me.z), n = 1 / Math.sqrt(1 + s * s), tx = dir * s * n, tz = dir * n;
    const length = ED.vehicleHalfLength(me.spec), seen = [];
    for (const body of others) {
      if (body === me) continue;
      const dx = body.x - me.x, dz = body.z - me.z, along = dx * tx + dz * tz;
      if (along > SEE_AHEAD || along < -SEE_BEHIND) continue;
      const v = ED.bodyVelocity(body), d = track.distanceFromRoad(body.x, body.z);
      seen.push({
        body, along, reach: length + ED.vehicleHalfLength(body.spec), d, line: body.line ?? d,
        speed: v.x * tx + v.z * tz, drift: v.x * n - v.z * s * n, halfWidth: body.spec.halfWidth,
      });
    }
    return seen;
  }

  // True when a driver moving over from d to `line` and somebody else would touch, or nearly,
  // at any moment while they pass each other in the next `soon` seconds.
  function willMeet(me, d, line, o, soon) {
    const pace = Math.max(me.speed, PULL_AWAY), closing = pace - o.speed, reach = o.reach + 1;
    let from = 0, to = soon;                       // when they are side by side
    if (Math.abs(closing) > 0.1) {
      const a = (o.along - reach) / closing, b = (o.along + reach) / closing;
      from = Math.max(0, Math.min(a, b));
      to = Math.min(soon, Math.max(a, b));
    } else if (Math.abs(o.along) > reach) return false;
    if (from >= to) return false;
    const mine = (t, share) => towards(d, line, share * shiftSpeed(pace) * t);
    // Another driver says where it is going; the player only shows it.
    const theirs = t => (o.body.line === undefined ? o.d + clamp(o.drift * Math.min(t, 2), -3, 3) : towards(o.d, o.line, shiftSpeed(o.speed) * t));
    const wide = me.spec.halfWidth + o.halfWidth + SIDE_ROOM, n = [theirs(from), theirs(to)];
    const m = [mine(from, 1), mine(from, SURE_SHARE), mine(to, 1), mine(to, SURE_SHARE)];
    return Math.min(...m) - wide < Math.max(...n) && Math.max(...m) + wide > Math.min(...n);
  }

  // What is in the way of a driver at `d` that is moving over to `line`: of everything it can
  // see, past the vehicle ahead too, the one it has to brake hardest for.
  // { gap, speed, body, d (the line it is on) }, or null.
  function inTheWay(me, d, line, seen) {
    let best = null, least = Infinity;
    for (const o of seen) {
      const gap = o.along - o.reach;
      if (gap < 0) continue;
      // On the line it wants: it moves in behind, or once it has gone past, not while passing.
      const sameWay = Math.abs(line - o.line) < me.spec.halfWidth + o.halfWidth + SIDE_ROOM;
      if (!sameWay && !willMeet(me, d, line, o, MEET_AHEAD)) continue;
      const accel = ED.driverAccel(me.speed, me.cruise, me.accel, { gap, speed: o.speed });
      if (accel < least || (accel === least && gap < best.gap)) { least = accel; best = { gap, speed: o.speed, body: o.body, d: o.d }; }
    }
    return best;
  }

  // True when nobody is beside it, or coming up too fast from behind, on the way to `line`.
  function clearBeside(me, d, line, seen) {
    for (const o of seen) {
      if (o.along - o.reach >= 0) continue;                      // ahead: it brakes for those
      if (willMeet(me, d, line, o, o.along > -o.reach ? MEET_AHEAD : REAR_TIME)) return false;
      const apart = -o.along - o.reach, wide = me.spec.halfWidth + o.halfWidth + SIDE_ROOM;
      if (apart < REAR_GAP && Math.abs(line - o.line) < wide && Math.abs(d - o.d) > wide) return false;   // no cutting in
    }
    return true;
  }

  // True when somebody is right beside it on the side it is moving to (step > 0 is left).
  const blockedBeside = (me, d, step, seen) => seen.some(o => Math.abs(o.along) < o.reach + 0.5 &&
    (o.d - d) * step > 0 && Math.abs(o.d - d) < me.spec.halfWidth + o.halfWidth + SIDE_ROOM / 2);

  // Standing right behind something: the nearest line that leads past it, if it backs up a
  // little first, or null when everything ahead is blocked.
  function wayRound(me, d, range, seen) {
    for (const step of TRIES) {
      for (const side of [1, -1]) {
        const to = clamp(d + side * step, range[0], range[1]);
        if (Math.abs(to - d) < 0.5) continue;
        if (seen.every(o => o.along < -o.reach || o.along > o.reach + ROOM_AHEAD || Math.abs(to - o.d) > me.spec.halfWidth + o.halfWidth + SIDE_ROOM)) return to;
      }
    }
    return null;
  }

  // True when there is room to back up: nothing close behind.
  const clearBehind = (me, d, seen, room) => !seen.some(o => o.along < 0 && -o.along - o.reach < room &&
    Math.abs(o.d - d) < me.spec.halfWidth + o.halfWidth + SIDE_ROOM);

  // The line a driver takes next. me: { spec, speed, cruise, accel }; d is where it is, line
  // the one it is on or moving to, wish the one it would like if nothing were in the way.
  function chooseLine(me, d, line, wish, range, seen) {
    const feel = to => ED.driverAccel(me.speed, me.cruise, me.accel, inTheWay(me, d, to, seen));
    const danger = inTheWay(me, d, line, seen), now = ED.driverAccel(me.speed, me.cruise, me.accel, danger);
    const away = to => (danger ? AWAY * Math.min(6, Math.abs(to - danger.d)) : 0);
    let best = line, bestScore = now + WORTH_IT + away(line);
    for (const step of TRIES) {
      for (const side of [1, -1]) {
        const to = clamp(line + side * step, range[0], range[1]);
        if (Math.abs(to - line) < 0.5) continue;
        const a = feel(to), score = a + away(to) - MOVE_COST * Math.abs(to - line);
        if (score > bestScore && a >= Math.min(HARD, now) && clearBeside(me, d, to, seen)) { best = to; bestScore = score; }
      }
    }
    // Just for a change, when that costs nothing.
    if (best === line && now > -0.5 && Math.abs(wish - line) > 0.5 && feel(wish) > now - 0.1 && clearBeside(me, d, wish, seen)) best = wish;
    return best;
  }

  Object.assign(ED, { lineRange, lookAround, inTheWay, clearBeside, blockedBeside, wayRound, clearBehind, chooseLine, shiftSpeed, HURRY });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
