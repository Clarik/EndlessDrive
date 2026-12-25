// Self-driving (P). It drives the way a careful driver would: it keeps to the right-hand
// lane by aiming at a point a little way up the road, slows down in time for the bends and
// hill tops it can see coming, and changes gear itself. It works the wheel, the pedals and
// the gears through the same controls the player uses, so the dashboard shows what it does.
// If it hits a tree or gets stuck it backs out and tries again; if that keeps failing it
// asks to be put back on the road.
// With traffic about it keeps a safe gap behind whatever is ahead in its lane and slows
// down or stops behind it; it never overtakes, and never swerves into the oncoming lane.
// On the Runway, which has no lanes, it picks its line the way the traffic there does (swarm.js),
// so it goes round whatever is slow or standing.
(function (ED) {
  'use strict';

  const LOOK_AHEAD_BASE = 5;        // metres ahead it aims at when slow ...
  const LOOK_AHEAD_PER_MS = 0.3;    // ... plus this many metres for each m/s of speed
  const LOOK_AHEAD_MAX = 35;
  const STEER_RATE = 900;           // degrees per second it can turn the wheel
  const BEND_GRIP_SHARE = 0.5;      // share of the tyres' grip it uses in a bend (4.5 m/s^2 in the car)
  const PLAN_BRAKING = 4;           // m/s^2 it plans to slow down at, before a bend
  const CREST_ACCEL = 4;            // m/s^2: slow enough over a hill top to keep weight on the wheels
  const TOP_SPEED = { straight: 160, semi: 120, forest: 70, ocean: 110, mountain: 75, country: 110, runway: 120 };  // km/h on each course (slower vehicles just go flat out)
  const OFF_ROAD_SPEED = 25;        // km/h while getting back to the road
  const UPSHIFT_SHARE = 0.8;        // manual gearbox: change up at this share of the redline ...
  const DOWNSHIFT_SHARE = 0.29;     // ... and down when the engine drops below this share
  const LANE_EDGE_ROOM = 0.4;       // metres a wide vehicle keeps from the edge of the road
  const RUNWAY_ACCEL = 2.5;         // m/s^2 it reckons with when it picks a line on the Runway ...
  const THINK_EVERY = 0.25;         // ... which it does this often (seconds)
  const SHIFT_PAUSE = 0.5;          // seconds between its gear changes
  const CLUTCH_TIME = 0.15;         // seconds the clutch is in during each change
  const STUCK_TIME = 1.2;           // seconds pressing the gas without moving before backing out
  const BACK_OUT_TIME = 2;          // seconds of reversing
  const GIVE_UP_AFTER = 4;          // backing-outs within GIVE_UP_WINDOW before asking for the rescue
  const GIVE_UP_WINDOW = 30;        // seconds
  const FOLLOW_MIN_GAP = 8;         // metres between bumpers when stopped behind traffic ...
  const FOLLOW_TIME_GAP = 1.8;      // ... plus this many seconds of travel when moving
  const FOLLOW_GAIN = 0.5;          // m/s of speed per metre the gap is off
  const TOO_CLOSE = 4;              // metres: closer than this, it stops

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

  class Autopilot {
    constructor(chooseGear) {
      this.chooseGear = chooseGear;     // (gear) => void: puts the car in a gear, like the stick
      this.active = false;
      this.reset();
    }

    reset() {
      this.state = 'drive';             // 'drive' or 'back' (backing out of trouble)
      this.direction = null;            // +1 drives towards +z along the road, -1 back the other way
      this.stuckFor = 0;
      this.backFor = 0;
      this.shiftWait = 0;
      this.wheelAngle = null;
      this.time = 0;
      this.backOuts = [];
      this.crashed = false;
      this.wantsRescue = false;
      this.dodge = null;                // { untilZ }: aiming at the other lane for a while, round a tree
      this.leader = null;               // what it is following in its lane, if anything
      this.line = null;                 // on the Runway: the line it wants, metres left of the middle ...
      this.laneD = null;                // ... the one it is on while moving over ...
      this.thinkIn = 0;                 // ... and the seconds until it looks again
    }

    setActive(on) {
      this.active = on;
      this.reset();
    }

    toggle() { this.setActive(!this.active); }

    // Tells it the car just hit a tree.
    noteCrash() { this.crashed = true; }

    // The point on the right-hand lane `distance` metres up the road from where the car is
    // (the left-hand lane while it steers round something it hit).
    lanePoint(track, car, distance) {
      const dir = this.direction, s = track.roadSlope(car.z);
      const z = car.z + dir * distance / Math.sqrt(1 + s * s);
      if (this.dodge && dir * (car.z - this.dodge.untilZ) > 0) this.dodge = null;
      if (this.laneD !== null) return { x: track.roadX(z) + this.laneD, z };
      const side = this.dodge ? 1 : -1;
      const offset = this.laneOffset(track, car);
      return { x: track.roadX(z) + side * dir * offset, z };
    }

    // The fastest speed (m/s) that lets it slow down in time for everything it can see.
    targetSpeed(track, car) {
      const v = Math.abs(car.speed);
      let target = TOP_SPEED[track.courseId] / 3.6;
      const bendAccel = BEND_GRIP_SHARE * 9 * car.spec.grip;   // the road grips to 9 m/s^2
      const range = (v * v) / (2 * PLAN_BRAKING) + 30;
      let travelled = 0, prev = null;
      for (let step = 0; travelled <= range; step += 3) {
        const z = car.z + this.direction * step;
        const x = track.roadX(z);
        if (prev) travelled += Math.hypot(x - prev.x, z - prev.z);
        prev = { x, z };
        // How sharply the road turns (1 / radius) here, sideways and over the top of hills.
        const s = track.roadSlope(z);
        const xCurve = (track.roadSlope(z + 1) - track.roadSlope(z - 1)) / 2;
        const bend = Math.abs(xCurve) / Math.pow(1 + s * s, 1.5);
        const crest = -(track.roadGrade(z + 1) - track.roadGrade(z - 1)) / 2 / (1 + s * s);
        let allowed = Infinity;
        if (bend > 1e-6) allowed = Math.sqrt(bendAccel / bend);
        if (crest > 1e-6) allowed = Math.min(allowed, Math.sqrt(CREST_ACCEL / crest));
        target = Math.min(target, Math.sqrt(allowed * allowed + 2 * PLAN_BRAKING * travelled));
      }
      if (Math.abs(track.distanceFromRoad(car.x, car.z)) > track.roadHalfWidth + 0.5) {
        target = Math.min(target, OFF_ROAD_SPEED / 3.6);
      }
      // Traffic ahead in its lane: keep a gap that grows with speed.
      this.leader = null;
      if (this.traffic && this.traffic.active) {
        const side = this.dodge ? 1 : -1;
        const laneD = side * this.direction * this.laneOffset(track, car);
        const leader = this.laneD !== null ? this.ahead
          : this.traffic.leaderAhead(car.x, car.z, this.direction, laneD, ED.vehicleHalfLength(car.spec));
        if (leader) {
          const wanted = FOLLOW_MIN_GAP + FOLLOW_TIME_GAP * v;
          target = Math.min(target, Math.max(0, leader.speed + (leader.gap - wanted) * FOLLOW_GAIN));
          if (leader.gap < TOO_CLOSE) target = 0;
          this.leader = leader;
        }
      }
      return target;
    }

    // On the Runway: looks round, chooses a line and moves over to it.
    takeLine(dt, track, car) {
      const d = track.distanceFromRoad(car.x, car.z), range = ED.lineRange(track, car.spec, this.direction);
      const seen = ED.lookAround(track, car, this.direction, this.traffic.obstacles);
      const me = { spec: car.spec, speed: Math.max(0, car.speed), cruise: TOP_SPEED[track.courseId] / 3.6, accel: RUNWAY_ACCEL };
      if (this.line === null) this.line = this.laneD = clamp(d, range[0], range[1]);
      this.thinkIn -= dt;
      if (this.thinkIn <= 0) {
        this.line = ED.chooseLine(me, d, this.line, this.line, range, seen);
        this.thinkIn = THINK_EVERY;
      }
      const most = ED.shiftSpeed(me.speed) * dt, step = clamp(this.line - this.laneD, -most, most);
      if (ED.blockedBeside(me, d, step, seen)) this.line = this.laneD;
      else this.laneD += step;
      this.ahead = ED.inTheWay(me, d, this.line, seen);
    }

    // How far its lane's middle is from the road's centre line: the lane middle, or nearer
    // the road's middle when the vehicle is too wide for that.
    laneOffset(track, car) {
      return Math.min(track.roadHalfWidth / 2, track.roadHalfWidth - car.spec.halfWidth - LANE_EDGE_ROOM);
    }

    // The wheel angle (degrees) that steers the car towards a point.
    steerTowards(car, point) {
      const dx = point.x - car.x, dz = point.z - car.z;
      const off = wrapAngle(Math.atan2(dx, dz) - car.heading);       // positive: point is to the left
      const curvature = (2 * Math.sin(off)) / Math.max(1, Math.hypot(dx, dz));
      const tyre = Math.atan(curvature * car.spec.wheelbase);
      return clamp(-tyre * (180 / Math.PI) * car.spec.steeringRatio, -ED.MAX_WHEEL_ANGLE, ED.MAX_WHEEL_ANGLE);
    }

    // Moves the wheel towards an angle no faster than a person could.
    turnWheel(target, dt) {
      if (this.wheelAngle === null) this.wheelAngle = target;
      const step = STEER_RATE * dt;
      this.wheelAngle += clamp(target - this.wheelAngle, -step, step);
      return this.wheelAngle;
    }

    // Puts the car in a gear if it is not in it already, pausing between changes.
    shiftTo(car, gearbox, gear) {
      const current = gearbox.automatic ? gearbox.selector : car.gear;
      const wanted = gearbox.automatic && gear !== 'R' && gear !== 'N' ? 'D' : gear;
      if (current === wanted || this.shiftWait > 0) return;
      this.chooseGear(gear);
      this.shiftWait = SHIFT_PAUSE;
    }

    // Manual gearbox: the gear that keeps the engine in a good range.
    forwardGear(car) {
      if (car.stalled || !['1', '2', '3', '4', '5'].includes(car.gear)) return '1';
      const gear = Number(car.gear), redline = car.spec.redlineRpm;
      const up = UPSHIFT_SHARE * redline;
      if (gear < 5 && car.rpm > up) return String(gear + 1);
      if (gear > 1 && car.rpmInGear(car.gear) < DOWNSHIFT_SHARE * redline && car.rpmInGear(String(gear - 1)) < up - 0.05 * redline) {
        return String(gear - 1);
      }
      return car.gear;
    }

    // Called every frame. Returns { throttle, brake, handbrake, wheelAngle, shifting }.
    // `traffic` (optional) is the other vehicles on the road.
    drive(dt, car, track, gearbox, traffic = null) {
      this.traffic = traffic;
      this.time += dt;
      this.shiftWait = Math.max(0, this.shiftWait - dt);
      if (this.direction === null) {
        const alongRoad = Math.atan(track.roadSlope(car.z));
        this.direction = Math.cos(car.heading - alongRoad) >= 0 ? 1 : -1;
      }
      if (traffic && traffic.open) this.takeLine(dt, track, car);
      else this.line = this.laneD = null;
      const shifting = this.shiftWait > SHIFT_PAUSE - CLUTCH_TIME && !gearbox.automatic;
      const lookAhead = Math.min(LOOK_AHEAD_MAX, LOOK_AHEAD_BASE + LOOK_AHEAD_PER_MS * Math.abs(car.speed));
      const forwardWheel = this.steerTowards(car, this.lanePoint(track, car, lookAhead));

      if (this.state === 'back') return this.backOut(dt, car, gearbox, forwardWheel, shifting);

      // Driving: speed for what is coming, then the pedals and the gear.
      const target = this.targetSpeed(track, car);
      const gap = target - car.speed;
      let throttle = 0, brake = 0;
      if (car.speed < -0.5) brake = 1;                               // still rolling back: stop first
      else if (target < 0.3 && car.speed < 0.5) brake = 0.5;          // waiting behind traffic: hold still
      else if (gap > -0.5) throttle = clamp(0.25 + 0.4 * gap, 0, 1);
      else brake = clamp(-(gap + 0.5) * 0.3, 0, 1);

      this.shiftTo(car, gearbox, gearbox.automatic ? '1' : this.forwardGear(car));

      // Hit a tree, or pressing the gas and not moving: back out.
      this.stuckFor = throttle > 0.2 && Math.abs(car.speed) < 0.5 ? this.stuckFor + dt : 0;
      if (this.crashed || this.stuckFor > STUCK_TIME) this.startBackOut(car);
      this.crashed = false;

      return { throttle, brake, handbrake: false, wheelAngle: this.turnWheel(forwardWheel, dt), shifting };
    }

    // Backs out, then tries the other lane for a while so it does not hit the same thing.
    startBackOut(car) {
      this.state = 'back';
      // Round a tree in the other lane, but never into oncoming traffic.
      const traffic = this.traffic && this.traffic.active;
      this.dodge = this.dodge || traffic ? null : { untilZ: car.z + this.direction * 40 };
      this.backFor = 0;
      this.stuckFor = 0;
      this.backOuts = this.backOuts.filter(t => this.time - t < GIVE_UP_WINDOW).concat(this.time);
      if (this.backOuts.length >= GIVE_UP_AFTER) this.wantsRescue = true;
    }

    // Reverses for a while with the wheel turned the other way, so the nose swings
    // towards the road, then drives on.
    backOut(dt, car, gearbox, forwardWheel, shifting) {
      const wheelAngle = this.turnWheel(-forwardWheel, dt);
      if (car.speed > 0.3) return { throttle: 0, brake: 1, handbrake: false, wheelAngle, shifting };
      this.shiftTo(car, gearbox, 'R');
      if ((gearbox.automatic ? gearbox.selector : car.gear) !== 'R') {
        return { throttle: 0, brake: 1, handbrake: false, wheelAngle, shifting };
      }
      this.backFor += dt;
      this.stuckFor = Math.abs(car.speed) < 0.3 ? this.stuckFor + dt : 0;
      this.crashed = false;
      if (this.backFor > BACK_OUT_TIME || this.stuckFor > STUCK_TIME) {
        this.state = 'drive';
        this.stuckFor = 0;
        this.shiftWait = 0;
        this.shiftTo(car, gearbox, '1');
      }
      return { throttle: 0.5, brake: 0, handbrake: false, wheelAngle, shifting };
    }
  }

  ED.Autopilot = Autopilot;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
