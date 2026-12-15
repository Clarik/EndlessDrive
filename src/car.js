// Car physics: engine, gearbox with an automatic clutch, brakes and steering.
// A simple "bicycle" model: one speed along the car's heading, and a turn rate
// from the front wheel angle, limited by how much grip the ground gives.
(function (ED) {
  'use strict';

  const GEAR_RATIOS = { R: -3.3, N: 0, 1: 3.6, 2: 2.2, 3: 1.5, 4: 1.12, 5: 0.87 };
  const LAUNCH_GEARS = ['1', 'R'];      // the only gears the car can pull away in
  const FINAL_DRIVE = 3.9;
  const WHEEL_RADIUS = 0.32;            // metres
  const MASS = 1250;                    // kg
  const WHEELBASE = 2.6;                // metres
  const STEERING_RATIO = 15;            // 450 degrees at the wheel = 30 degrees at the tyres

  const IDLE_RPM = 850;
  const REDLINE_RPM = 6500;
  const LUG_RPM = 700;                  // below this a gear other than 1st or R can't pull
  const PEAK_TORQUE = 190;              // Nm
  const ENGINE_BRAKE_TORQUE = 40;       // Nm at the redline with the throttle shut

  const BRAKE_FORCE = 11000;            // N
  // The handbrake locks only the rear wheels. It brakes less than S, and at speed the
  // back loses its grip and swings out, so steering with it held whips the car round.
  const HANDBRAKE_FORCE = 4000;         // N
  const HANDBRAKE_HOLD_SPEED = 1;       // m/s; slower than this, the handbrake holds the car still
  const HANDBRAKE_SLIDE_SPEED = 3;      // m/s; faster than this, the rear slides
  const HANDBRAKE_YAW_GAIN = 2.2;       // the body turns this much more than the front wheels steer ...
  const HANDBRAKE_PATH_SHARE = 0.6;     // ... while the car's path turns only this much
  const SLIP_RECOVERY = 0.5;            // seconds for a slide to shrink to a third once Space is let go
  const SLIP_SCRUB = 6;                 // m/s^2 lost when the car travels fully sideways
  const MAX_SLIP = 1.2;                 // radians between where the car points and where it goes
  const AXLE_OFFSET = 1.3;              // metres from the car's centre to each axle
  const HALF_TRACK = 0.85;              // metres from the centre line to each wheel
  const AIR_DRAG = 0.42;                // N per (m/s)^2
  const GRAVITY = 9.81;

  const SURFACES = {                    // rolling resistance and grip (max sideways m/s^2)
    road: { rolling: 0.015, grip: 9 },
    dirt: { rolling: 0.05, grip: 6 },
    grass: { rolling: 0.12, grip: 4.5 },
  };

  // The body is two circles, one over each axle, for bumping into trees.
  const BODY_CIRCLES = [1.25, -1.25];   // metres ahead of the car's centre
  const BODY_RADIUS = 0.95;
  const CRASH_SPEED = 2;
  // Past the grip limit the front tyres slide: turning the wheel further still turns the
  // car a little more (so the car keeps following the wheel), and scrubs off speed.
  const SLIDE_TURN_SHARE = 0.2;         // share of the extra steering that still turns the car
  const SLIDE_DECEL = 5;                // m/s^2 lost when steering twice what the grip allows                // m/s; hitting a tree faster than this is a crash

  const RPM_PER_RAD_S = 60 / (2 * Math.PI);

  function engineTorque(rpm) {
    if (rpm <= 0 || rpm > REDLINE_RPM) return 0;
    const t = (rpm - 1000) / 5500;      // peak around 3750 rpm
    return PEAK_TORQUE * (0.65 + 0.35 * Math.sin(Math.PI * Math.max(0, Math.min(1, t))));
  }

  // What the automatic clutch does, given the engine speed the wheels would force
  // (`wheelRpm`, negative when rolling against the gear's direction):
  //   open     - clutch pressed, no drive (neutral, shifting, or coasting too slowly)
  //   slipping - pulling away from a stop in 1st or reverse
  //   locked   - engine connected to the wheels
  //   stall    - asked to pull in a gear that is too high for this speed
  function clutchState(gear, wheelRpm, throttle, shifting) {
    if (shifting || gear === 'N') return 'open';
    if (wheelRpm >= IDLE_RPM) return 'locked';
    if (LAUNCH_GEARS.includes(gear)) return 'slipping';
    if (wheelRpm >= LUG_RPM) return 'locked';
    return throttle > 0 ? 'stall' : 'open';
  }

  const moveTowardsZero = (v, amount) => (Math.abs(v) <= amount ? 0 : v - Math.sign(v) * amount);

  class Car {
    constructor() {
      this.x = 0;
      this.z = 0;
      this.heading = 0;             // radians, 0 faces +z, positive turns left
      this.speed = 0;               // m/s along the heading, negative when reversing
      this.gear = 'N';
      this.rpm = IDLE_RPM;
      this.stalled = false;
      this.wheelSteer = 0;          // tyre angle in radians, positive is right
      this.wheelSpin = 0;           // radians, for drawing the wheels
      this.slip = 0;                // radians; the car travels towards heading + slip
      this.crashes = 0;
      // The car never leaves the ground: y is always the ground height under its centre,
      // and pitch and roll come from the ground under the wheels. There is no flying.
      this.ground = null;           // anything with heightAt(x, z); null means flat
      this.y = 0;
      this.pitch = 0;               // radians, nose up is positive
      this.roll = 0;                // radians, left side up is positive
      this.grade = 0;               // rise per metre along the heading (uphill is positive)
    }

    heightAt(x, z) { return this.ground ? this.ground.heightAt(x, z) : 0; }

    // Sits the car on the ground where it is now and tilts it to match the slope.
    settle() {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const front = this.heightAt(this.x + fx * AXLE_OFFSET, this.z + fz * AXLE_OFFSET);
      const back = this.heightAt(this.x - fx * AXLE_OFFSET, this.z - fz * AXLE_OFFSET);
      const left = this.heightAt(this.x + fz * HALF_TRACK, this.z - fx * HALF_TRACK);
      const right = this.heightAt(this.x - fz * HALF_TRACK, this.z + fx * HALF_TRACK);
      this.y = this.heightAt(this.x, this.z);
      this.grade = (front - back) / (2 * AXLE_OFFSET);
      this.pitch = Math.atan(this.grade);
      this.roll = Math.atan((left - right) / (2 * HALF_TRACK));
    }

    get speedKmh() { return Math.abs(this.speed) * 3.6; }

    setGear(gear) {
      this.gear = gear;
      // Turning the key again is automatic once the car is in neutral, 1st or reverse.
      if (this.stalled && (gear === 'N' || LAUNCH_GEARS.includes(gear))) {
        this.stalled = false;
        this.rpm = IDLE_RPM;
      }
    }

    // The engine speed the wheels would turn the engine at in `gear`, at the current speed.
    rpmInGear(gear) {
      return (Math.abs(this.speed) / WHEEL_RADIUS) * Math.abs(GEAR_RATIOS[gear]) * FINAL_DRIVE * RPM_PER_RAD_S;
    }

    stall() {
      this.stalled = true;
      this.rpm = 0;
    }

    // controls: { throttle 0..1, brake 0..1, handbrake bool, wheelAngle degrees, shifting bool }
    update(dt, controls, surfaceName) {
      const surface = SURFACES[surfaceName] || SURFACES.grass;
      const throttle = this.stalled ? 0 : controls.throttle;
      const ratio = GEAR_RATIOS[this.gear] * FINAL_DRIVE;
      const wheelRpm = (this.speed / WHEEL_RADIUS) * ratio * RPM_PER_RAD_S;

      let driveForce = 0;
      const clutch = this.stalled ? 'open' : clutchState(this.gear, wheelRpm, throttle, controls.shifting);

      if (clutch === 'stall') {
        this.stall();
      } else if (this.stalled) {
        this.rpm = 0;
      } else if (clutch === 'open') {
        const target = IDLE_RPM + throttle * (REDLINE_RPM - IDLE_RPM) * 0.8;
        this.rpm += (target - this.rpm) * Math.min(1, dt * 6);
      } else if (clutch === 'slipping') {
        this.rpm = Math.max(wheelRpm, IDLE_RPM + throttle * 2200);
        driveForce = (engineTorque(this.rpm) * throttle * ratio) / WHEEL_RADIUS;
      } else { // locked
        this.rpm = wheelRpm;
        const torque = throttle > 0
          ? engineTorque(this.rpm) * throttle
          : -ENGINE_BRAKE_TORQUE * (this.rpm / REDLINE_RPM);
        driveForce = (torque * ratio) / WHEEL_RADIUS;
      }

      // Drive and the slope push the car (uphill slows it, downhill speeds it up, and it
      // rolls back on a hill if nothing holds it); everything else only slows it down.
      const downhillPull = -GRAVITY * Math.sin(this.pitch);
      this.speed += (driveForce / MASS + downhillPull) * dt;
      const slowing = surface.rolling * GRAVITY +
        (AIR_DRAG * this.speed * this.speed +
          controls.brake * BRAKE_FORCE +
          (controls.handbrake ? HANDBRAKE_FORCE : 0)) / MASS;
      this.speed = moveTowardsZero(this.speed, slowing * dt);
      if (controls.handbrake && Math.abs(this.speed) < HANDBRAKE_HOLD_SPEED) this.speed = 0;

      // Steering, with understeer when the ground can't give enough grip.
      this.wheelSteer = (controls.wheelAngle / STEERING_RATIO) * (Math.PI / 180);
      let turnRate = (this.speed * Math.tan(this.wheelSteer)) / WHEELBASE;
      const maxTurnRate = surface.grip / Math.max(Math.abs(this.speed), 0.1);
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
      this.heading -= turnRate * dt;   // a right turn lowers the heading
      this.slip = Math.max(-MAX_SLIP, Math.min(MAX_SLIP, this.slip + (turnRate - pathTurnRate) * dt));
      this.speed = moveTowardsZero(this.speed, SLIP_SCRUB * Math.abs(Math.sin(this.slip)) * dt);

      const travel = this.heading + this.slip;
      this.x += Math.sin(travel) * this.speed * dt;
      this.z += Math.cos(travel) * this.speed * dt;
      this.wheelSpin += (this.speed / WHEEL_RADIUS) * dt;
      this.settle();
    }

    // Pushes the car out of any tree it overlaps. A hit faster than CRASH_SPEED kills
    // all speed and, in 2nd to 5th, stalls the engine. Returns true on a crash.
    collideWithTrees(trees) {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      let crashed = false;
      for (const offset of BODY_CIRCLES) {
        for (const tree of trees) {
          const cx = this.x + fx * offset, cz = this.z + fz * offset;
          const dx = cx - tree.x, dz = cz - tree.z;
          const minDistance = BODY_RADIUS + tree.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDistance * minDistance || distSq === 0) continue;

          const dist = Math.sqrt(distSq);
          const nx = dx / dist, nz = dz / dist;     // points from the tree to the car
          this.x += nx * (minDistance - dist);
          this.z += nz * (minDistance - dist);

          const speedIntoTree = -(fx * nx + fz * nz) * this.speed;
          if (speedIntoTree > 0) {
            if (speedIntoTree >= CRASH_SPEED) crashed = true;
            this.speed = 0;
          }
        }
      }
      if (crashed) {
        this.crashes++;
        if (!(this.gear === 'N' || LAUNCH_GEARS.includes(this.gear))) this.stall();
      }
      this.settle();
      return crashed;
    }

    // Puts the car down at a spot, stopped and in neutral with the engine running.
    placeAt(x, z, heading) {
      Object.assign(this, { x, z, heading, speed: 0, slip: 0, gear: 'N', stalled: false, rpm: IDLE_RPM });
      this.settle();
    }
  }

  Object.assign(ED, { Car, clutchState, engineTorque, IDLE_RPM, REDLINE_RPM, GEAR_RATIOS, WHEELBASE, STEERING_RATIO });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
