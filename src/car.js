// Vehicle physics: engine, gearbox with an automatic clutch, brakes and steering. One
// model for every vehicle; the numbers that make a bus a bus are in vehicles.js.
// A simple "bicycle" model: one speed along the car's heading, and a turn rate
// from the front wheel angle, limited by how much grip the ground gives.
(function (ED) {
  'use strict';

  // Everything that differs between vehicles (engine, gears, weight, size, grip, brakes)
  // comes from the vehicle's numbers in vehicles.js. What follows is the same for all.
  const LAUNCH_GEARS = ['1', 'R'];      // the only gears a vehicle can pull away in
  const LUG_SHARE = 700 / 850;          // below this share of idle a gear other than 1st or R can't pull
  const LAUNCH_REV_SHARE = 2200 / 6500; // share of the redline the engine revs to while pulling away
  const OVER_REV_SHARE = 1.1;           // the fastest the wheels can spin the engine, as a share of the redline
  const ENGINE_BRAKE_SHARE = 40 / 190;  // engine braking at the redline, as a share of peak torque

  // The handbrake locks only the rear wheels. It brakes less than S, and at speed the
  // back loses its grip and swings out, so steering with it held whips the vehicle round.
  const HANDBRAKE_HOLD_SPEED = 1;       // m/s; slower than this, the handbrake holds the vehicle still
  const HANDBRAKE_SLIDE_SPEED = 3;      // m/s; faster than this, the rear slides
  const HANDBRAKE_YAW_GAIN = 2.2;       // the body turns this much more than the front wheels steer ...
  const HANDBRAKE_PATH_SHARE = 0.6;     // ... while the path turns only this much
  const SLIP_RECOVERY = 0.5;            // seconds for a slide to shrink to a third once Space is let go
  const SLIP_SCRUB = 6;                 // m/s^2 lost when travelling fully sideways
  const MAX_SLIP = 1.2;                 // radians between where it points and where it goes
  const GRAVITY = 9.81;

  const SURFACES = {                    // rolling resistance and grip (max sideways m/s^2)
    road: { rolling: 0.015, grip: 9 },
    dirt: { rolling: 0.05, grip: 6 },
    grass: { rolling: 0.12, grip: 4.5 },
  };

  const CRASH_SPEED = 2;                // m/s; hitting a tree faster than this is a crash
  // Running into something that can move (a vehicle) shoves it away, and holds the car up for a
  // moment: the gas does nothing and the crumpled metal drags on the road.
  const HOLD_PER_MS = 1 / 10;           // seconds held for each m/s of the hit above CRASH_SPEED ...
  const HOLD_MAX = 1.2;                 // ... but no longer than this
  const HOLD_DRAG = 10;                 // m/s^2 it loses while it is held
  const BRUSH_SPEED = 0.3;              // m/s; scraping past a tree slower than this, it stops
  const TREE_CHECK_STEP = 0.3;          // metres between checks for trees along the way it came
  // Past the grip limit the front tyres slide: turning the wheel further still turns the
  // vehicle a little more (so it keeps following the wheel), and scrubs off speed.
  const SLIDE_TURN_SHARE = 0.2;         // share of the extra steering that still turns it
  const SLIDE_DECEL = 5;                // m/s^2 lost when steering twice what the grip allows
  // The sea fence: hitting it faster than this (straight into it) counts as a crash.
  const FENCE_CRASH_SPEED = 5;          // m/s
  const FENCE_SCRAPE = 0.9;             // share of the speed along the fence kept when scraping it

  const RPM_PER_RAD_S = 60 / (2 * Math.PI);

  // The engine's pull at an engine speed: strongest a little over half way to the redline.
  function engineTorque(rpm, spec = ED.VEHICLES.car) {
    if (rpm <= 0 || rpm > spec.redlineRpm) return 0;
    const t = (rpm / spec.redlineRpm - 1000 / 6500) / (5500 / 6500);
    return spec.peakTorque * (0.65 + 0.35 * Math.sin(Math.PI * Math.max(0, Math.min(1, t))));
  }

  // What the automatic clutch does, given the engine speed the wheels would force
  // (`wheelRpm`, negative when rolling against the gear's direction):
  //   open     - clutch pressed, no drive (neutral, shifting, or coasting too slowly)
  //   slipping - pulling away from a stop in 1st or reverse
  //   locked   - engine connected to the wheels
  //   stall    - asked to pull in a gear that is too high for this speed
  function clutchState(gear, wheelRpm, throttle, shifting, spec = ED.VEHICLES.car) {
    if (shifting || gear === 'N') return 'open';
    if (wheelRpm >= spec.idleRpm) return 'locked';
    if (LAUNCH_GEARS.includes(gear)) return 'slipping';
    if (wheelRpm >= spec.idleRpm * LUG_SHARE) return 'locked';
    return throttle > 0 ? 'stall' : 'open';
  }

  // Puts any vehicle body ({ spec, x, z, heading }) on the ground where it is and tilts it to
  // match: y, pitch, roll and grade (rise per metre along the heading). `ground` is anything
  // with heightAt(x, z), or null for flat ground. Traffic uses this too.
  function settleOnGround(body, ground) {
    const heightAt = (x, z) => (ground ? ground.heightAt(x, z) : 0);
    const axle = body.spec.wheelbase / 2, halfTrack = body.spec.halfTrack;
    const fx = Math.sin(body.heading), fz = Math.cos(body.heading);
    const front = heightAt(body.x + fx * axle, body.z + fz * axle);
    const back = heightAt(body.x - fx * axle, body.z - fz * axle);
    const left = heightAt(body.x + fz * halfTrack, body.z - fx * halfTrack);
    const right = heightAt(body.x - fz * halfTrack, body.z + fx * halfTrack);
    body.y = heightAt(body.x, body.z);
    body.grade = (front - back) / (2 * axle);
    body.pitch = Math.atan(body.grade);
    body.roll = Math.atan((left - right) / (2 * halfTrack));
  }

  const moveTowardsZero = (v, amount) => (Math.abs(v) <= amount ? 0 : v - Math.sign(v) * amount);

  class Car {
    constructor(spec = ED.VEHICLES[ED.DEFAULT_VEHICLE]) {
      this.spec = spec;
      this.x = 0;
      this.z = 0;
      this.heading = 0;             // radians, 0 faces +z, positive turns left
      this.speed = 0;               // m/s along the heading, negative when reversing
      this.gear = 'N';
      this.rpm = spec.idleRpm;
      this.stalled = false;
      this.wheelSteer = 0;          // tyre angle in radians, positive is right
      this.wheelSpin = 0;           // radians, for drawing the wheels
      this.slip = 0;                // radians; the car travels towards heading + slip
      this.turnRate = 0;            // radians per second, positive turns right
      this.crashes = 0;
      this.cameFrom = null;         // where it was before the last update, for the trees in between
      this.lastObstacle = null;     // the tree, rock, house or street light it last ran into
      this.touchingFence = false;   // rubbing along a fence or guardrail (for the scrape sound)
      this.fenceImpact = 0;         // m/s into the fence at the last check (for the hit sound)
      this.heldFor = 0;             // seconds it is still held up after running into something
      // The car never leaves the ground: y is always the ground height under its centre,
      // and pitch and roll come from the ground under the wheels. There is no flying.
      this.ground = null;           // anything with heightAt(x, z); null means flat
      this.y = 0;
      this.pitch = 0;               // radians, nose up is positive
      this.roll = 0;                // radians, left side up is positive
      this.grade = 0;               // rise per metre along the heading (uphill is positive)
    }

    // Swaps to another vehicle (V). Call placeAt afterwards to put it down.
    setVehicle(spec) {
      this.spec = spec;
      this.stalled = false;
      this.rpm = spec.idleRpm;
    }

    heightAt(x, z) { return this.ground ? this.ground.heightAt(x, z) : 0; }

    // Sits the car on the ground where it is now and tilts it to match the slope.
    settle() { settleOnGround(this, this.ground); }

    get speedKmh() { return Math.abs(this.speed) * 3.6; }

    setGear(gear) {
      this.gear = gear;
      // Turning the key again is automatic once the car is in neutral, 1st or reverse.
      if (this.stalled && (gear === 'N' || LAUNCH_GEARS.includes(gear))) {
        this.stalled = false;
        this.rpm = this.spec.idleRpm;
      }
    }

    // The engine speed the wheels would turn the engine at in `gear`, at the current speed.
    rpmInGear(gear) {
      const v = this.spec;
      return (Math.abs(this.speed) / v.wheelRadius) * Math.abs(v.gears[gear] || 0) * v.finalDrive * RPM_PER_RAD_S;
    }

    // It ran into something that moves, at `closing` m/s. Thrown backwards, it is held until
    // it has stopped, so it doesn't go on rolling the wrong way.
    holdUp(closing) {
      if (closing < CRASH_SPEED) return;
      const thrownBack = this.speed < 0 && this.gear !== 'R' ? -this.speed / HOLD_DRAG : 0;
      this.heldFor = Math.max(this.heldFor, Math.min(HOLD_MAX, (closing - CRASH_SPEED) * HOLD_PER_MS), thrownBack);
    }

    stall() {
      this.stalled = true;
      this.rpm = 0;
    }

    // controls: { throttle 0..1, brake 0..1, handbrake bool, wheelAngle degrees, shifting bool }
    update(dt, controls, surfaceName) {
      const v = this.spec;
      const surface = SURFACES[surfaceName] || SURFACES.grass;
      const grip = surface.grip * v.grip;
      const held = this.heldFor > 0;
      this.heldFor = Math.max(0, this.heldFor - dt);
      const throttle = this.stalled || held ? 0 : controls.throttle;
      const ratio = (v.gears[this.gear] || 0) * v.finalDrive;
      const wheelRpm = (this.speed / v.wheelRadius) * ratio * RPM_PER_RAD_S;

      let driveForce = 0;
      const clutch = this.stalled ? 'open' : clutchState(this.gear, wheelRpm, throttle, controls.shifting, v);

      if (clutch === 'stall') {
        this.stall();
      } else if (this.stalled) {
        this.rpm = 0;
      } else if (clutch === 'open') {
        const target = v.idleRpm + throttle * (v.redlineRpm - v.idleRpm) * 0.8;
        this.rpm += (target - this.rpm) * Math.min(1, dt * 6);
      } else if (clutch === 'slipping') {
        this.rpm = Math.max(Math.min(wheelRpm, OVER_REV_SHARE * v.redlineRpm), v.idleRpm + throttle * LAUNCH_REV_SHARE * v.redlineRpm);
        driveForce = (engineTorque(this.rpm, v) * throttle * ratio) / v.wheelRadius;
      } else { // locked
        // Down to 1st at top speed, the clutch slips rather than spin the engine to pieces.
        this.rpm = Math.min(wheelRpm, OVER_REV_SHARE * v.redlineRpm);
        const torque = throttle > 0
          ? engineTorque(this.rpm, v) * throttle
          : -ENGINE_BRAKE_SHARE * v.peakTorque * (wheelRpm / v.redlineRpm);
        driveForce = (torque * ratio) / v.wheelRadius;
      }
      // The tyres can only push so hard; more just spins them (or lifts a bike's front).
      const maxDrive = v.traction * v.mass * GRAVITY;
      driveForce = Math.max(-maxDrive, Math.min(maxDrive, driveForce));

      // Drive and the slope push the car (uphill slows it, downhill speeds it up, and it
      // rolls back on a hill if nothing holds it); everything else only slows it down.
      const downhillPull = -GRAVITY * Math.sin(this.pitch);
      this.speed += (driveForce / v.mass + downhillPull) * dt;
      const slowing = surface.rolling * GRAVITY + (held ? HOLD_DRAG : 0) +
        (v.airDrag * this.speed * this.speed +
          controls.brake * v.brakeForce +
          (controls.handbrake ? v.handbrakeForce : 0)) / v.mass;
      this.speed = moveTowardsZero(this.speed, slowing * dt);
      if (controls.handbrake && Math.abs(this.speed) < HANDBRAKE_HOLD_SPEED) this.speed = 0;

      // Steering, with understeer when the ground can't give enough grip.
      this.wheelSteer = (controls.wheelAngle / v.steeringRatio) * (Math.PI / 180);
      let turnRate = (this.speed * Math.tan(this.wheelSteer)) / v.wheelbase;
      const maxTurnRate = grip / Math.max(Math.abs(this.speed), 0.1);
      const excess = Math.abs(turnRate) - maxTurnRate;
      this.sliding = excess > 0;
      if (this.sliding) {
        turnRate = Math.sign(turnRate) * (maxTurnRate + excess * SLIDE_TURN_SHARE);
        this.speed = moveTowardsZero(this.speed, SLIDE_DECEL * Math.min(1, excess / maxTurnRate) * dt);
      }

      // Handbrake at speed: the body swings round further than the path turns, and the
      // difference is the slide. Let go and the rear grips again.
      let pathTurnRate = turnRate;
      if (controls.handbrake && Math.abs(this.speed) > HANDBRAKE_SLIDE_SPEED) {
        pathTurnRate = turnRate * HANDBRAKE_PATH_SHARE;
        turnRate *= HANDBRAKE_YAW_GAIN;
      } else {
        this.slip *= Math.exp(-dt / SLIP_RECOVERY);
      }
      this.turnRate = turnRate;
      this.heading -= turnRate * dt;   // a right turn lowers the heading
      this.slip = Math.max(-MAX_SLIP, Math.min(MAX_SLIP, this.slip + (turnRate - pathTurnRate) * dt));
      this.speed = moveTowardsZero(this.speed, SLIP_SCRUB * Math.abs(Math.sin(this.slip)) * dt);

      this.cameFrom = { x: this.x, z: this.z };
      const travel = this.heading + this.slip;
      this.x += Math.sin(travel) * this.speed * dt;
      this.z += Math.cos(travel) * this.speed * dt;
      this.wheelSpin += (this.speed / v.wheelRadius) * dt;
      this.settle();
    }

    // Pushes the car out of any tree it overlaps. A hit faster than CRASH_SPEED kills
    // all speed and, in 2nd to 5th, stalls the engine. A lighter touch only takes away the
    // speed into the tree, so the car scrapes past it. Returns true on a crash.
    // A fast vehicle moves a metre or more between frames, enough to jump past a thin tree,
    // so the way it came since the last update is checked in short steps too.
    collideWithTrees(trees) {
      const { circles, radius } = this.spec.body;
      const toX = this.x, toZ = this.z, from = this.cameFrom || { x: toX, z: toZ };
      this.cameFrom = null;
      const moved = Math.hypot(toX - from.x, toZ - from.z), steps = Math.max(1, Math.ceil(moved / TREE_CHECK_STEP));
      const reach = Math.max(...circles.map(Math.abs)) + radius + moved;
      const near = trees.filter(t => Math.abs(t.x - toX) < reach + t.radius && Math.abs(t.z - toZ) < reach + t.radius);
      let crashed = false;
      if (near.length > 0) {
        this.x = from.x;
        this.z = from.z;
        for (let i = 0; i < steps && !crashed; i++) {
          this.x += (toX - from.x) / steps;
          this.z += (toZ - from.z) / steps;
          crashed = this.pushOutOfTrees(near);
          if (this.speed === 0) break;
        }
      }
      if (crashed) {
        this.crashes++;
        if (!(this.gear === 'N' || LAUNCH_GEARS.includes(this.gear))) this.stall();
      }
      this.settle();
      return crashed;
    }

    // One check where the car is now. Returns true on a crash.
    pushOutOfTrees(trees) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const travel = this.heading + this.slip, tx = Math.sin(travel), tz = Math.cos(travel);   // sliding, it moves another way than it points
      const { circles, radius } = this.spec.body;
      let crashed = false;
      for (const offset of circles) {
        for (const tree of trees) {
          const cx = this.x + fx * offset, cz = this.z + fz * offset;
          const dx = cx - tree.x, dz = cz - tree.z;
          const minDistance = radius + tree.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDistance * minDistance || distSq === 0) continue;

          const dist = Math.sqrt(distSq);
          const nx = dx / dist, nz = dz / dist;     // points from the tree to the car
          this.x += nx * (minDistance - dist);
          this.z += nz * (minDistance - dist);

          const speedIntoTree = -(tx * nx + tz * nz) * this.speed;
          if (speedIntoTree > 0) {
            this.lastObstacle = tree;
            if (speedIntoTree >= CRASH_SPEED) crashed = true;
            const past = Math.sqrt(Math.max(0, this.speed * this.speed - speedIntoTree * speedIntoTree));
            this.speed = crashed || past < BRUSH_SPEED ? 0 : Math.sign(this.speed) * past;
          }
        }
      }
      return crashed;
    }

    // The ocean road's fence (and the mountain road's guardrail, track.fence): a solid
    // barrier along one side of the road that nothing can cross,
    // at any speed or angle. Any part of the body past it is pushed back, and the part of
    // the vehicle's motion that went into the fence is taken away, so it scrapes along
    // the fence (or stops, if it hit it straight on). The fence is everything past a line,
    // not a thin wall, so even a very fast vehicle can't jump through it between frames.
    // Returns true when it hit the fence hard. touchingFence says whether it touched it at all,
    // and fenceImpact how fast (m/s) it went into it.
    collideWithFence(track) {
      this.touchingFence = false;
      this.fenceImpact = 0;
      const coast = track.fence;
      if (!coast) return false;
      const { circles, radius } = this.spec.body;
      let hard = false;
      for (let pass = 0; pass < 3; pass++) {      // pushing one end out can turn the other in
        let pushed = false;
        for (const offset of circles) {
          const cx = this.x + Math.sin(this.heading) * offset, cz = this.z + Math.cos(this.heading) * offset;
          const over = coast.side * track.distanceFromRoad(cx, cz) + radius - coast.fenceOffset;
          if (over <= 1e-9) continue;
          pushed = true;
          this.touchingFence = true;
          // Straight out to sea from the fence here.
          const s = track.roadSlope(cz), n = 1 / Math.sqrt(1 + s * s);
          const outX = coast.side * n, outZ = -coast.side * s * n;
          this.x -= outX * over;
          this.z -= outZ * over;

          const travel = this.heading + this.slip;
          const vx = Math.sin(travel) * this.speed, vz = Math.cos(travel) * this.speed;
          const into = vx * outX + vz * outZ;
          if (into <= 0) continue;
          this.fenceImpact = Math.max(this.fenceImpact, into);
          if (into >= FENCE_CRASH_SPEED) hard = true;
          const ax = vx - into * outX, az = vz - into * outZ;
          const along = Math.hypot(ax, az) * FENCE_SCRAPE;
          if (along < 0.3) {
            this.speed = 0;
          } else {                                // turn to run along the fence
            const dir = this.speed >= 0 ? 1 : -1;
            this.heading = Math.atan2(dir * ax, dir * az);
            this.speed = dir * along;
          }
          this.slip = 0;
        }
        if (!pushed) break;
      }
      if (hard) this.crashes++;
      this.settle();
      return hard;
    }

    // Puts the car down at a spot, stopped and in neutral with the engine running.
    placeAt(x, z, heading) {
      Object.assign(this, { x, z, heading, speed: 0, slip: 0, turnRate: 0, gear: 'N', stalled: false, rpm: this.spec.idleRpm, cameFrom: null, heldFor: 0 });
      this.settle();
    }
  }

  // The car's numbers, kept under their old names.
  const car = ED.VEHICLES.car;
  Object.assign(ED, { Car, settleOnGround, MAX_SLIP, clutchState, engineTorque, IDLE_RPM: car.idleRpm, REDLINE_RPM: car.redlineRpm });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
