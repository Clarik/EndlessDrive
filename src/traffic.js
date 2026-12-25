// Traffic on the Mountain road, the Normal road and the Runway. Pure maths with no Three.js;
// main.js draws each vehicle with the same models the player drives.
//
// Each vehicle is one of the five vehicle types (car, SUV, bus, truck, motorbike) and
// drives in its own lane, on the right for its direction: towards +z on the driver's right
// (-x side), towards -z on the other side. It keeps its own cruising speed, slows down for
// bends and never overtakes. For anything in its way (the player too) it brakes the way a
// real driver does, and it eases off to pass something standing close beside its lane; see
// driver.js for how it decides.
// Vehicles appear far ahead and behind the player and are removed when they get far away,
// so there are only a few at a time.
//
// The Runway has no lanes (course.traffic.open). There are more vehicles there, and each one
// picks its own line on its half of the runway, overtakes, and steers round whatever is in its
// way; see swarm.js. Loose boulders lie there too (boulders.js), which can be hit and pushed like
// a vehicle.
//
// Bumps: when the player hits a vehicle, or two vehicles touch, both are pushed apart with
// their weights (an impulse, like snooker balls with a little bounce), so a truck barely
// moves and a motorbike is knocked aside. The player's car is also held up for a moment
// (Car.holdUp). A pushed vehicle slides and spins to a stop,
// waits a moment, turns back the way its lane goes and steers back into it, then drives on.
// One that can't get back within GIVE_UP_TIME is removed, so none is stuck for ever.
(function (ED) {
  'use strict';

  // Where traffic is kept: metres along the road from the player, in the way they face.
  const AHEAD = 260;
  const BEHIND = 140;
  const REMOVE_MARGIN = 40;         // removed this far past the window
  const SPAWN_ZONE = 50;            // new vehicles appear in the last this-many metres of the window
  const PLAYER_CLEAR = 60;          // ... and never closer to the player than this
  const SPAWN_GAP = 35;             // metres kept clear around a new vehicle in its lane
  const SPAWN_EVERY = 0.4;          // seconds between tries to add a vehicle
  const JOIN_BRAKING = -1.5;        // m/s^2; on the Runway none turns up where it has to brake harder than this
  const OPEN_TRIES = 6;             // places it tries there each time
  const MAX_VEHICLES = 12;          // unless the course says otherwise (traffic.most)
  const BOULDER_CLEAR = 15;         // metres cleared of boulders there
  const LANDING_CLEAR = 50;         // metres cleared where the player is put down: room for a fast car to stop
  const LANE_EDGE_ROOM = 0.4;       // metres a wide vehicle keeps from the edge of the road

  // The mix of vehicles: share of the traffic, speed compared with a car, the most it
  // goes (km/h), and how hard it pulls away (m/s^2).
  const TYPES = [
    { id: 'car', share: 0.42, speed: 1, maxKmh: 150, accel: 2.5 },
    { id: 'suv', share: 0.22, speed: 0.95, maxKmh: 140, accel: 2.2 },
    { id: 'bus', share: 0.1, speed: 0.8, maxKmh: 80, accel: 1.1 },
    { id: 'truck', share: 0.16, speed: 0.75, maxKmh: 75, accel: 0.9 },
    { id: 'bike', share: 0.1, speed: 1.05, maxKmh: 150, accel: 3.5 },
  ];
  const PAINTS = [0xb3261e, 0x2d5d8a, 0xe9e6df, 0x2b2b2e, 0x9aa3ab, 0x3f7a3a, 0xd9822b, 0x7a3fa0];
  const SPEED_SPREAD = 0.3;         // each driver's own speed is within +-15% of the type's

  // Driving.
  const LOOK_AHEAD_BASE = 4;        // metres ahead it steers at, plus ...
  const LOOK_AHEAD_PER_MS = 0.3;    // ... this many for each m/s of speed
  const BEND_ACCEL = 2.5;           // m/s^2 sideways it allows in bends: traffic is careful
  const PLAN_BRAKING = 3;           // m/s^2 it plans to slow down at, for a bend ahead
  const BEND_BRAKING = 4;           // m/s^2 at most, for a bend
  const FOOT_DOWN = 40;             // m/s^3: how fast it goes for the brake ...
  const FOOT_UP = 6;                // ... and how gently it goes back to the gas
  const BRAKE_LIGHT_AT = 0.7;       // m/s^2; slowing down harder than this takes the brake
  const BRAKE_LIGHT_TIME = 0.4;     // seconds the brake lights stay on at least, so they don't flicker
  const THINK_EVERY = [0.2, 0.45];  // seconds between a driver's choices of line, on the Runway ...
  const BACK_UP_AFTER = 1.5;        // seconds it stands behind something standing before it backs up to go round ...
  const BACK_UP_SPEED = 2;          // ... at this many m/s ...
  const BACK_UP_ROOM = 6;           // ... for this many metres and its own length
  const NEW_WISH = [6, 18];         // ... and until it feels like another line
  const LOOK_FOR_LEADER = 110;      // metres ahead it watches its lane
  const STANDING = 2;               // m/s; anything slower than this counts as standing

  // Bumps.
  const BOUNCE = 0.3;               // 0 is a dead stop, 1 a perfect bounce
  const KNOCK_THRESHOLD = 0.4;      // m/s; a softer push only changes its speed ...
  const NUDGE = 2.5;                // ... and so does one up to this hard from straight behind or in front
  const KNOCK_SCRUB = 6;            // m/s^2 the tyres scrub off a sideways slide
  const SPIN_FADE = 0.5;            // seconds for a spin to fade to a third
  const MAX_SPIN = 3;               // radians per second
  const RECOVER_PAUSE = 0.8;        // seconds stopped after a bump before driving on
  const TURN_ON_SPOT = 1.1;         // radians: turned further than this from the lane, it turns round first ...
  const TURN_ON_SPOT_RATE = 0.9;    // ... at this many radians per second
  const REJOIN_SPEED = 6;           // m/s while steering back into the lane
  const BACK_IN_LANE = 0.6;         // metres from the lane's middle that count as back in it ...
  const BACK_IN_LANE_ANGLE = 0.25;  // ... and radians from its direction
  const GIVE_UP_TIME = 12;          // seconds out of its lane before it is removed
  const FALLEN_OFF = 25;            // metres past the edge of the road at which it is removed

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

  // Half the length of a vehicle, nose to tail, from its collision circles.
  const halfLength = spec => Math.max(...spec.body.circles.map(Math.abs)) + spec.body.radius;

  // Distance of a lane's middle from the road's centre line (positive is left, +x).
  function laneOffset(track, spec, dir) {
    const off = Math.min(track.roadHalfWidth / 2, track.roadHalfWidth - spec.halfWidth - LANE_EDGE_ROOM);
    return -dir * off;
  }

  // The point `d` metres to the side of the road's centre line, square to it, at z.
  function roadPoint(track, z, d) {
    const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s);
    return { x: track.roadX(z) + d * n, z: z - d * s * n };
  }

  // Unit vector along the road at z, the way `dir` goes.
  function roadTangent(track, z, dir) {
    const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s);
    return { x: dir * s * n, z: dir * n };
  }

  // The heading that follows the road at z the way `dir` goes.
  const laneHeading = (track, z, dir) => Math.atan(track.roadSlope(z)) + (dir < 0 ? Math.PI : 0);

  // How a body is moving, as an x, z velocity. Works for the player's car (heading plus
  // slip) and for traffic (heading, or the slide after a bump).
  function velocityOf(body) {
    if (body.state === 'knocked') return { x: body.vx, z: body.vz };
    const travel = body.heading + (body.slip || 0);
    return { x: Math.sin(travel) * body.speed, z: Math.cos(travel) * body.speed };
  }

  // The deepest overlap between two bodies' collision circles, or null.
  // n points from b to a; `point` is where they touch.
  function contact(a, b) {
    const reach = halfLength(a.spec) + halfLength(b.spec);
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return null;
    let best = null;
    const fa = { x: Math.sin(a.heading), z: Math.cos(a.heading) }, fb = { x: Math.sin(b.heading), z: Math.cos(b.heading) };
    for (const oa of a.spec.body.circles) {
      const ax = a.x + fa.x * oa, az = a.z + fa.z * oa;
      for (const ob of b.spec.body.circles) {
        const bx = b.x + fb.x * ob, bz = b.z + fb.z * ob;
        const dx = ax - bx, dz = az - bz, dist = Math.hypot(dx, dz);
        const depth = a.spec.body.radius + b.spec.body.radius - dist;
        if (depth <= 0 || (best && depth <= best.depth)) continue;
        const nx = dist > 1e-6 ? dx / dist : 1, nz = dist > 1e-6 ? dz / dist : 0;
        best = { nx, nz, depth, point: { x: bx + nx * b.spec.body.radius, z: bz + nz * b.spec.body.radius } };
      }
    }
    return best;
  }

  // Pushes two touching bodies apart and works out how much each one's velocity changes,
  // shared out by weight. Returns null when they are not touching, else
  // { dvA, dvB, closing (m/s they came together at), point }.
  function bump(a, b) {
    const c = contact(a, b);
    if (!c) return null;
    const ma = a.spec.mass, mb = b.spec.mass, total = ma + mb;
    a.x += c.nx * c.depth * (mb / total); a.z += c.nz * c.depth * (mb / total);
    b.x -= c.nx * c.depth * (ma / total); b.z -= c.nz * c.depth * (ma / total);
    const va = velocityOf(a), vb = velocityOf(b);
    const closing = -((va.x - vb.x) * c.nx + (va.z - vb.z) * c.nz);
    if (closing <= 0) return { dvA: { x: 0, z: 0 }, dvB: { x: 0, z: 0 }, closing: 0, point: c.point };
    const impulse = (1 + BOUNCE) * closing / (1 / ma + 1 / mb);
    return {
      dvA: { x: c.nx * impulse / ma, z: c.nz * impulse / ma },
      dvB: { x: -c.nx * impulse / mb, z: -c.nz * impulse / mb },
      closing, point: c.point,
    };
  }

  // Gives the player's car a change of velocity: its speed and the direction it slides.
  function pushPlayer(car, dv) {
    const v = velocityOf(car);
    const vx = v.x + dv.x, vz = v.z + dv.z, size = Math.hypot(vx, vz);
    if (size < 0.3) { car.speed = 0; car.slip = 0; return; }
    const forward = vx * Math.sin(car.heading) + vz * Math.cos(car.heading);
    const dir = forward >= 0 ? 1 : -1;
    car.speed = dir * size;
    car.slip = clamp(wrapAngle(Math.atan2(dir * vx, dir * vz) - car.heading), -ED.MAX_SLIP, ED.MAX_SLIP);
  }

  class Traffic {
    constructor(seed) {
      this.random = ED.mulberry32(seed + 31);
      this.vehicles = [];
      this.boulders = new ED.Boulders(seed);
      this.track = null;
      this.spawnWait = 0;
      this.nextId = 1;
      this.view = null;               // { add(vehicle), remove(vehicle) } to draw them
      this.stats = { spawned: 0, removed: 0, givenUp: 0, bumps: 0 };
    }

    get active() { return Boolean(this.track && this.track.course.traffic); }

    // True where there are no lanes: the Runway.
    get open() { return this.active && Boolean(this.track.course.traffic.open); }

    // Swaps to a course: removes every vehicle; courses with traffic fill up again.
    setTrack(track) {
      this.clear();
      this.track = track;
      this.boulders.setTrack(track);
      this.filled = false;
    }

    clear() {
      for (const v of this.vehicles) this.removeVehicle(v);
      this.vehicles = [];
    }

    // Everything a driver has to look out for, except the player.
    get obstacles() { return [...this.vehicles, ...this.boulders.list]; }

    // Removes vehicles and boulders near a spot (where the player is put down), so it lands clear of them.
    clearNear(x, z, radius = LANDING_CLEAR) {
      this.boulders.clearNear(x, z, BOULDER_CLEAR);
      this.vehicles = this.vehicles.filter(v => {
        if (Math.hypot(v.x - x, v.z - z) > radius) return true;
        this.removeVehicle(v);
        return false;
      });
    }

    removeVehicle(v) {
      if (this.view) this.view.remove(v);
      this.stats.removed++;
    }

    // Adds a vehicle in a lane (dir +1 towards +z, -1 towards -z) at z, already moving. On the
    // Runway `line` is where it drives, in metres left of the centre line.
    addVehicle(typeId, dir, z, cruiseKmh, line = null) {
      const track = this.track, spec = ED.VEHICLES[typeId];
      const laneD = line ?? laneOffset(track, spec, dir);
      const at = roadPoint(track, z, laneD);
      const v = {
        id: this.nextId++, spec, dir, laneD,
        cruise: cruiseKmh / 3.6, accel: TYPES.find(t => t.id === typeId).accel,
        paint: PAINTS[Math.floor(this.random() * PAINTS.length)],
        x: at.x, z: at.z, heading: laneHeading(track, at.z, dir), speed: 0,
        line: laneD, wish: laneD, thinkIn: 0, wishFor: this.between(NEW_WISH),
        state: 'drive', vx: 0, vz: 0, spin: 0, wait: 0, rejoining: false, troubleFor: 0, knockedFor: 0,
        turnRate: 0, wheelSteer: 0, wheelSpin: 0, slip: 0, pedal: 0, stuckFor: 0, gear: 'D', braking: false, brakeFor: 0, y: 0, pitch: 0, roll: 0, grade: 0,
      };
      if (!this.open) delete v.line;            // in a lane it has no line of its own
      v.speed = Math.min(v.cruise, this.bendSpeed(v));
      ED.settleOnGround(v, track);
      this.vehicles.push(v);
      this.stats.spawned++;
      if (this.view) this.view.add(v);
      return v;
    }

    between([from, to]) { return from + this.random() * (to - from); }

    // The nearest thing ahead in a lane: { gap (metres between bumpers), speed (m/s along
    // the lane) }, or null. `others` are any bodies; anything over the lane's edge counts.
    leaderIn(x, z, dir, laneD, length, others, self) {
      const track = this.track, t = roadTangent(track, z, dir), laneHalf = track.roadHalfWidth / 2;
      let best = null;
      for (const b of others) {
        if (b === self) continue;
        const along = (b.x - x) * t.x + (b.z - z) * t.z;
        if (along <= 0 || along > LOOK_FOR_LEADER) continue;
        const side = track.distanceFromRoad(b.x, b.z) - laneD;
        if (Math.abs(side) > laneHalf + b.spec.halfWidth - 0.3) continue;
        const gap = along - length - halfLength(b.spec);
        if (best && gap >= best.gap) continue;
        const vb = velocityOf(b);
        best = { gap, speed: vb.x * t.x + vb.z * t.z, body: b };
      }
      return best;
    }

    // The fastest it may go to get round the bends it can see (m/s).
    bendSpeed(v) {
      const track = this.track, speed = Math.max(v.speed, v.cruise);
      const range = (speed * speed) / (2 * PLAN_BRAKING) + 20;
      let target = Infinity;
      for (let d = 0; d <= range; d += 5) {
        const z = v.z + v.dir * d;
        const s = track.roadSlope(z), bend = Math.abs(track.roadSlope(z + 1) - track.roadSlope(z - 1)) / 2 / Math.pow(1 + s * s, 1.5);
        if (bend > 1e-6) target = Math.min(target, Math.sqrt(BEND_ACCEL / bend + 2 * PLAN_BRAKING * d));
      }
      return target;
    }

    // Lane driving: steer at a point up the lane, and choose a speed.
    drive(dt, v, others) {
      const track = this.track, spec = v.spec;
      if (this.open) this.takeLine(dt, v, others);
      if (v.state === 'back') return;
      const look = LOOK_AHEAD_BASE + LOOK_AHEAD_PER_MS * v.speed;
      const s = track.roadSlope(v.z);
      const aim = roadPoint(track, v.z + v.dir * look / Math.sqrt(1 + s * s), v.laneD);
      const dx = aim.x - v.x, dz = aim.z - v.z;
      const off = wrapAngle(Math.atan2(dx, dz) - v.heading);          // positive: aim is to the left
      const maxCurve = Math.tan((ED.MAX_WHEEL_ANGLE / spec.steeringRatio) * Math.PI / 180) / spec.wheelbase;
      const curve = clamp((2 * Math.sin(off)) / Math.max(1, Math.hypot(dx, dz)), -maxCurve, maxCurve);

      if (!this.open) v.leader = this.leaderIn(v.x, v.z, v.dir, v.laneD, halfLength(spec), others, v);
      const limit = Math.min(this.bendSpeed(v), this.passingLimit(v, others));
      const wanted = ED.driverAccel(v.speed, v.rejoining ? Math.min(v.cruise, REJOIN_SPEED) : v.cruise, v.accel, v.leader);
      this.press(dt, v, Math.min(wanted, Math.max(-BEND_BRAKING, (limit - v.speed) / 0.2)));

      v.heading += curve * v.speed * dt;
      v.x += Math.sin(v.heading) * v.speed * dt;
      v.z += Math.cos(v.heading) * v.speed * dt;
      v.turnRate = -curve * v.speed;            // the car's sign: positive turns right
      v.wheelSteer = -Math.atan(curve * spec.wheelbase);

      if (v.rejoining) {
        const sideError = Math.abs(track.distanceFromRoad(v.x, v.z) - v.laneD);
        const angleError = Math.abs(wrapAngle(laneHeading(track, v.z, v.dir) - v.heading));
        if (sideError < BACK_IN_LANE && angleError < BACK_IN_LANE_ANGLE) v.rejoining = false;
      }
    }

    // On the Runway: looks round, chooses a line and moves over to it.
    takeLine(dt, v, others) {
      const track = this.track, d = track.distanceFromRoad(v.x, v.z), seen = ED.lookAround(track, v, v.dir, others);
      const range = ED.lineRange(track, v.spec, v.dir);
      v.thinkIn -= dt;
      v.wishFor -= dt;
      if (v.wishFor <= 0) {
        v.wish = this.between(range);
        v.wishFor = this.between(NEW_WISH);
      }
      if (v.thinkIn <= 0) {
        v.line = ED.chooseLine(v, d, v.line, v.wish, range, seen);
        v.thinkIn = this.between(THINK_EVERY);
      }
      const most = ED.shiftSpeed(v.speed) * (v.pedal < -BEND_BRAKING ? ED.HURRY : 1) * dt, step = clamp(v.line - v.laneD, -most, most);
      if (ED.blockedBeside(v, d, step, seen)) v.line = v.laneD;       // somebody is there after all: stay
      else v.laneD += step;
      v.leader = ED.inTheWay(v, d, v.line, seen);

      // Standing right behind something that stands too: back up and go round, if there is a way.
      const length = 2 * halfLength(v.spec), stuck = v.speed < 0.3 && v.leader && Math.abs(v.leader.speed) < STANDING && v.leader.gap < length + BACK_UP_ROOM;
      v.stuckFor = stuck ? v.stuckFor + dt : 0;
      if (v.stuckFor < BACK_UP_AFTER) return;
      v.stuckFor = 0;
      const round = ED.wayRound(v, d, range, seen);
      if (round === null || !ED.clearBehind(v, d, seen, 3)) return;
      Object.assign(v, { state: 'back', wait: (length + BACK_UP_ROOM) / BACK_UP_SPEED, line: round, laneD: d, pedal: 0, gear: 'R' });
    }

    // Works the pedals: `wanted` is the speed change (m/s^2) the driver is after. The foot goes
    // for the brake quickly and back to the gas gently.
    press(dt, v, wanted) {
      const waiting = v.speed < 0.3 && wanted < 0.3;
      if (waiting) wanted = -1;                 // rolls the last few centimetres and stops
      v.pedal += clamp(wanted - v.pedal, -FOOT_DOWN * dt, FOOT_UP * dt);
      v.speed = Math.max(0, v.speed + v.pedal * dt);
      if (v.speed === 0) v.pedal = Math.max(0, v.pedal);
      // Brake lights: slowing down for real, or standing still behind something.
      v.brakeFor = v.pedal < -BRAKE_LIGHT_AT || waiting ? BRAKE_LIGHT_TIME : v.brakeFor - dt;
      v.braking = v.brakeFor > 0;
    }

    // The fastest it goes past things standing close beside its lane (m/s).
    passingLimit(v, others) {
      const track = this.track, t = roadTangent(track, v.z, v.dir);
      let limit = Infinity;
      for (const b of others) {
        if (b === v || (v.leader && b === v.leader.body)) continue;
        const along = (b.x - v.x) * t.x + (b.z - v.z) * t.z, reach = halfLength(b.spec) + halfLength(v.spec);
        if (along < -reach || along > LOOK_FOR_LEADER) continue;
        const vb = velocityOf(b);
        if (Math.hypot(vb.x, vb.z) > STANDING) continue;
        const room = Math.abs(track.distanceFromRoad(b.x, b.z) - v.laneD) - b.spec.halfWidth - v.spec.halfWidth;
        limit = Math.min(limit, ED.passingSpeed(v.cruise, room, along - reach));
      }
      return limit;
    }

    // After a bump: slide and spin to a stop, wait, turn round if it has to, then rejoin.
    recover(dt, v, others) {
      const track = this.track;
      if (v.state === 'back') { this.backUp(dt, v, others); return; }
      v.braking = true;
      if (v.state === 'knocked') {
        v.knockedFor += dt;
        v.x += v.vx * dt;
        v.z += v.vz * dt;
        v.heading += v.spin * dt;
        v.spin *= Math.exp(-dt / SPIN_FADE);
        const size = Math.hypot(v.vx, v.vz), slower = Math.max(0, size - KNOCK_SCRUB * dt);
        v.vx = size > 0 ? v.vx * slower / size : 0;
        v.vz = size > 0 ? v.vz * slower / size : 0;
        v.speed = v.vx * Math.sin(v.heading) + v.vz * Math.cos(v.heading);   // for the wheels
        v.turnRate = 0;
        if (slower < 0.3 && v.knockedFor > 0.3) {
          Object.assign(v, { state: 'wait', wait: RECOVER_PAUSE, vx: 0, vz: 0, spin: 0, speed: 0, pedal: 0 });
        }
        return;
      }
      // Waiting, then turning round on the spot until it faces along its lane.
      v.speed = 0;
      v.wait -= dt;
      if (v.wait > 0) return;
      const err = wrapAngle(laneHeading(track, v.z, v.dir) - v.heading);
      if (Math.abs(err) > TURN_ON_SPOT) {
        v.heading += Math.sign(err) * Math.min(Math.abs(err), TURN_ON_SPOT_RATE * dt);
        v.turnRate = -Math.sign(err) * TURN_ON_SPOT_RATE;
        return;
      }
      v.state = 'drive';
      v.rejoining = true;
      if (this.open) {                          // it drives on from where it is
        const range = ED.lineRange(track, v.spec, v.dir), d = track.distanceFromRoad(v.x, v.z);
        v.laneD = v.line = v.wish = clamp(d, range[0], range[1]);
      }
    }

    // Reverses straight back, until it has the room it needs or something is close behind.
    backUp(dt, v, others) {
      const track = this.track, seen = ED.lookAround(track, v, v.dir, others);
      v.wait -= dt;
      v.braking = false;
      v.turnRate = 0;
      v.wheelSteer = 0;
      if (v.wait <= 0 || !ED.clearBehind(v, track.distanceFromRoad(v.x, v.z), seen, 1.5)) {
        Object.assign(v, { state: 'drive', speed: 0, gear: 'D' });
        return;
      }
      v.speed = -BACK_UP_SPEED;
      v.x += Math.sin(v.heading) * v.speed * dt;
      v.z += Math.cos(v.heading) * v.speed * dt;
    }

    // A change of velocity from a bump. A real push sends it sliding and spinning.
    knock(v, dv, point) {
      if (v.boulder) { v.vx += dv.x; v.vz += dv.z; return; }
      const along = dv.x * Math.sin(v.heading) + dv.z * Math.cos(v.heading);
      const across = Math.abs(dv.x * Math.cos(v.heading) - dv.z * Math.sin(v.heading));
      if (v.state !== 'knocked' && across < KNOCK_THRESHOLD && Math.abs(along) < NUDGE) {
        v.speed = Math.max(0, v.speed + along);
        return;
      }
      const vel = velocityOf(v);
      // The push turns it too: harder the further from its middle it is hit.
      const rx = point.x - v.x, rz = point.z - v.z, len = halfLength(v.spec);
      const spin = (rz * dv.x - rx * dv.z) / (len * len / 3 + 0.5);
      Object.assign(v, {
        state: 'knocked', gear: 'D', vx: vel.x + dv.x, vz: vel.z + dv.z, knockedFor: 0, rejoining: false,
        spin: clamp(v.spin + spin, -MAX_SPIN, MAX_SPIN),
      });
    }

    // Keeps a vehicle out of trees, rocks, houses and the guardrail, like the player's car.
    keepOutOfThings(v, obstaclesNear) {
      const track = this.track;
      const fence = track.fence;
      const { circles, radius } = v.spec.body;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const stopInto = (nx, nz) => {                   // takes away motion along n (n points into the thing)
        if (v.state === 'knocked') {
          const into = v.vx * nx + v.vz * nz;
          if (into > 0) { v.vx -= into * nx; v.vz -= into * nz; }
        } else if (v.speed * (fx * nx + fz * nz) > 0) {
          v.speed = 0;
        }
      };
      if (fence) {
        for (const offset of circles) {
          const cx = v.x + fx * offset, cz = v.z + fz * offset;
          const over = fence.side * track.distanceFromRoad(cx, cz) + radius - fence.fenceOffset;
          if (over <= 0) continue;
          const s = track.roadSlope(cz), n = 1 / Math.sqrt(1 + s * s);
          const ox = fence.side * n, oz = -fence.side * s * n;   // straight out past the fence
          v.x -= ox * over; v.z -= oz * over;
          stopInto(ox, oz);
        }
      }
      if (!obstaclesNear || Math.abs(track.distanceFromRoad(v.x, v.z)) < track.roadHalfWidth - 1) return;
      for (const tree of obstaclesNear(v.x, v.z)) {
        for (const offset of circles) {
          const cx = v.x + fx * offset, cz = v.z + fz * offset;
          const dx = cx - tree.x, dz = cz - tree.z, dist = Math.hypot(dx, dz), min = radius + tree.radius;
          if (dist >= min || dist === 0) continue;
          v.x += dx / dist * (min - dist); v.z += dz / dist * (min - dist);
          stopInto(-dx / dist, -dz / dist);
        }
      }
    }

    // Which way along the road the player faces: +1 towards +z, -1 towards -z.
    playerDirection(player) {
      return Math.cos(player.heading - Math.atan(this.track.roadSlope(player.z))) >= 0 ? 1 : -1;
    }

    // Adds a vehicle where one is missing, far ahead or behind, in a clear part of its lane.
    // On a fresh course the whole stretch is filled at once.
    spawn(player) {
      const track = this.track, r = this.random;
      const { perLane = 3, most = MAX_VEHICLES, spread = SPEED_SPREAD, gap = SPAWN_GAP } = track.course.traffic;
      const fwd = this.playerDirection(player);
      const fill = !this.filled;
      const atOnce = fill ? most : 1, tries = fill ? 60 : this.open ? OPEN_TRIES : 1, before = this.vehicles.length;
      for (let n = 0; n < tries && this.vehicles.length < Math.min(most, before + atOnce); n++) {
        const counts = { 1: 0, '-1': 0 };
        for (const v of this.vehicles) counts[v.dir]++;
        const dir = counts[1] === counts[-1] ? (r() < 0.5 ? 1 : -1) : counts[1] < counts[-1] ? 1 : -1;
        if (counts[dir] >= perLane) break;
        // Oncoming traffic only comes from ahead; traffic going the player's way also from behind.
        const behind = dir === fwd && r() < 0.3;
        let along;
        if (fill) along = behind ? -(PLAYER_CLEAR + r() * (BEHIND - PLAYER_CLEAR)) : PLAYER_CLEAR + r() * (AHEAD - PLAYER_CLEAR);
        else along = behind ? -(BEHIND - r() * SPAWN_ZONE) : AHEAD - r() * SPAWN_ZONE;
        const z = player.z + fwd * along;
        const type = this.pickType();
        const line = this.open ? this.between(ED.lineRange(track, ED.VEHICLES[type.id], dir)) : laneOffset(track, ED.VEHICLES[type.id], dir);
        const at = roadPoint(track, z, line);
        if (Math.hypot(at.x - player.x, at.z - player.z) < PLAYER_CLEAR - 5) continue;
        if (this.vehicles.some(v => Math.hypot(v.x - at.x, v.z - at.z) < gap)) continue;
        const kmh = Math.min(track.course.traffic.speed * type.speed * (1 - spread / 2 + r() * spread), type.maxKmh);
        if (this.open && !this.roomToJoin(type, at, dir, line, kmh / 3.6, player)) continue;
        this.addVehicle(type.id, dir, z, kmh, line);
      }
      this.filled = true;
    }

    // True when a vehicle can turn up there at full speed on the open runway: it needn't brake
    // for anything ahead, and nobody behind has to brake for it.
    roomToJoin(type, at, dir, line, speed, player) {
      const me = { spec: ED.VEHICLES[type.id], x: at.x, z: at.z, speed, cruise: speed, accel: type.accel };
      const seen = ED.lookAround(this.track, me, dir, [...this.obstacles, player]);
      return ED.driverAccel(speed, speed, type.accel, ED.inTheWay(me, line, line, seen)) > JOIN_BRAKING && ED.clearBeside(me, line, line, seen);
    }

    pickType() {
      let pick = this.random();
      for (const type of TYPES) {
        pick -= type.share;
        if (pick < 0) return type;
      }
      return TYPES[0];
    }

    // Called every frame after the player's car has moved. `player` is the player's car (or
    // null), `obstaclesNear(x, z)` gives the trees, rocks and houses near a point.
    // Returns the bumps the player had this frame: [{ vehicle, closing }]; `vehicle` can also be
    // a boulder.
    update(dt, player, obstaclesNear) {
      const hits = [];
      if (!this.active) return hits;
      if (player) this.boulders.around(player.x, player.z);
      const things = this.obstacles, bodies = player ? [...things, player] : things;

      for (const v of this.vehicles) {
        if (v.state === 'drive') this.drive(dt, v, bodies);
        else this.recover(dt, v, bodies);
        v.wheelSpin += (v.speed / v.spec.wheelRadius) * dt;
      }

      this.boulders.roll(dt);

      // Bumps: the player with each vehicle and boulder, then those with each other.
      if (player) {
        for (const v of things) {
          const b = bump(player, v);
          if (!b || b.closing === 0) continue;
          pushPlayer(player, b.dvA);
          player.holdUp(b.closing);
          this.knock(v, b.dvB, b.point);
          hits.push({ vehicle: v, closing: b.closing });
          this.stats.bumps++;
        }
        if (hits.length) player.settle();
      }
      for (let i = 0; i < things.length; i++) {
        for (let j = i + 1; j < things.length; j++) {
          const a = things[i], c = things[j];
          const b = bump(a, c);
          if (!b || b.closing === 0) continue;
          this.knock(a, b.dvA, b.point);
          this.knock(c, b.dvB, b.point);
          this.stats.bumps++;
        }
      }

      // Trees, rocks, houses and the guardrail have the last word, after the bumps.
      for (const v of things) this.keepOutOfThings(v, obstaclesNear);

      // Remove what is far away, fallen off or stuck; then fill up.
      const fwd = player ? this.playerDirection(player) : 1, pz = player ? player.z : 0;
      const half = this.track.roadHalfWidth;
      this.vehicles = this.vehicles.filter(v => {
        // Waiting for the player to get out of its lane is not being stuck.
        const waiting = v.state === 'drive' && v.speed < 0.5 && v.leader && v.leader.body === player;
        if (v.state === 'drive' && !v.rejoining) v.troubleFor = 0;
        else if (!waiting) v.troubleFor += dt;
        const along = (v.z - pz) * fwd;
        const gone = along > AHEAD + REMOVE_MARGIN || along < -(BEHIND + REMOVE_MARGIN) ||
          Math.abs(this.track.distanceFromRoad(v.x, v.z)) > half + FALLEN_OFF;
        const givenUp = v.troubleFor > GIVE_UP_TIME;
        if (givenUp) this.stats.givenUp++;
        if (gone || givenUp) { this.removeVehicle(v); return false; }
        ED.settleOnGround(v, this.track);
        return true;
      });
      this.spawnWait -= dt;
      if (player && (this.spawnWait <= 0 || !this.filled)) {
        this.spawnWait = SPAWN_EVERY;
        this.spawn(player);
      }
      return hits;
    }

    // For self-driving: the nearest vehicle ahead in a lane (see leaderIn).
    leaderAhead(x, z, dir, laneD, length) {
      return this.active ? this.leaderIn(x, z, dir, laneD, length, this.vehicles, null) : null;
    }
  }

  Object.assign(ED, { Traffic, laneOffset, bodyVelocity: velocityOf, vehicleHalfLength: halfLength, bumpBodies: bump, TRAFFIC_TYPES: TYPES });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
