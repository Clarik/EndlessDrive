// Loose boulders on the Runway. They lie where their number along the runway puts them, so
// they are the same every time, until something runs into them: then they roll away, a small
// one far and a big one hardly. traffic.js works out the bumps, the same way as between
// vehicles, and the drivers steer round them.
(function (ED) {
  'use strict';

  const RADIUS = [0.75, 1.25];      // metres
  const DENSITY = 1500;             // kg for a boulder of 1 m radius
  const EDGE = 2.5;                 // metres kept from the edge of the runway
  const MISSING = 0.2;              // share of the places without one
  const IN_VIEW = 480;              // metres before and behind the player where they are: further than any
                                    // driver near the player can see, so none turns up in front of one
  const START_CLEAR = 45;           // metres around the player without any, on a fresh course
  const ROLL_DRAG = { road: 2.5, grass: 5 };    // m/s^2 a rolling boulder loses
  const STILL = 0.15;               // m/s; slower than this, it lies still

  // The boulder with number k, or null where there is none.
  function boulderAt(track, seed, k) {
    const rand = ED.mulberry32(ED.hashInts(seed, 9203, k)), { gap } = track.course.boulders;
    if (rand() < MISSING) return null;
    const z = (k + 0.2 + rand() * 0.6) * gap, side = (rand() * 2 - 1) * (track.roadHalfWidth - EDGE);
    const radius = RADIUS[0] + rand() * (RADIUS[1] - RADIUS[0]);
    // Its spec has what a vehicle's has, as far as bumps and drivers look at it.
    const spec = { id: 'boulder', name: 'Boulder', mass: DENSITY * radius ** 3, halfWidth: radius, body: { circles: [0], radius } };
    return { spec, boulder: true, number: k, homeZ: z, x: track.roadX(z) + side, z, y: 0, heading: 0, speed: 0, state: 'knocked', vx: 0, vz: 0, shape: rand() };
  }

  class Boulders {
    constructor(seed) {
      this.seed = seed;
      this.list = [];
      this.known = new Set();         // the numbers that are there, or were and have been cleared away
      this.track = null;
      this.view = null;               // { add(boulder), remove(boulder) } to draw them
      this.fresh = true;
    }

    setTrack(track) {
      this.drop(() => true);
      this.known.clear();
      this.track = track;
      this.fresh = true;
    }

    drop(which) {
      this.list = this.list.filter(b => {
        if (!which(b)) return true;
        if (this.view) this.view.remove(b);
        return false;
      });
    }

    // Clears them away near a spot; they don't come back while the player is about.
    clearNear(x, z, radius) { this.drop(b => Math.hypot(b.x - x, b.z - z) < radius); }

    // Puts down the ones that come into view, and takes away those left far behind.
    around(x, z) {
      if (!this.track || !this.track.course.boulders) return;
      const { gap } = this.track.course.boulders, far = IN_VIEW + 40;
      for (let k = Math.floor((z - IN_VIEW) / gap); k * gap < z + IN_VIEW; k++) {
        if (this.known.has(k)) continue;
        this.known.add(k);
        const b = boulderAt(this.track, this.seed, k);
        if (!b || (this.fresh && Math.hypot(b.x - x, b.z - z) < START_CLEAR)) continue;
        b.y = this.track.heightAt(b.x, b.z);
        this.list.push(b);
        if (this.view) this.view.add(b);
      }
      this.fresh = false;
      this.drop(b => Math.abs(b.z - z) > far && Math.abs(b.homeZ - z) > far);
      for (const k of this.known) if (Math.abs((k + 0.5) * gap - z) > far + gap && !this.list.some(b => b.number === k)) this.known.delete(k);
    }

    // Rolls the ones that were hit.
    roll(dt) {
      for (const b of this.list) {
        const speed = Math.hypot(b.vx, b.vz);
        if (speed === 0) continue;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y = this.track.heightAt(b.x, b.z);
        const slower = speed - ROLL_DRAG[this.track.surfaceAt(b.x, b.z) === 'road' ? 'road' : 'grass'] * dt;
        b.vx = slower > STILL ? b.vx * slower / speed : 0;
        b.vz = slower > STILL ? b.vz * slower / speed : 0;
      }
    }
  }

  // A rough grey rock that turns as it rolls.
  function createBoulderModel(boulder) {
    const THREE = globalThis.THREE, r = boulder.spec.body.radius;
    const geometry = new THREE.IcosahedronGeometry(r, 1), p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // The same dent for corners in the same place, so the faces stay joined.
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], n = Math.sin(x / r * 5.1 + boulder.shape * 40) + Math.sin(y / r * 4.3 + boulder.shape * 23) + Math.sin(z / r * 6.2 + boulder.shape * 31);
      const dent = 1 + 0.05 * n;
      p.setXYZ(i, x * dent, y * dent, z * dent);
    }
    geometry.computeVertexNormals();
    const colour = new THREE.Color().setHSL(0.08, 0.07, 0.36 + boulder.shape * 0.14);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: colour, flatShading: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    const model = new THREE.Group(), axis = new THREE.Vector3(), turn = new THREE.Quaternion();
    model.add(mesh);
    mesh.position.y = r * 0.92;
    let lastX = boulder.x, lastZ = boulder.z;
    model.userData.sync = b => {
      const dx = b.x - lastX, dz = b.z - lastZ, moved = Math.hypot(dx, dz);
      if (moved > 0) mesh.quaternion.premultiply(turn.setFromAxisAngle(axis.set(dz / moved, 0, -dx / moved), moved / r));
      lastX = b.x;
      lastZ = b.z;
      model.position.set(b.x, b.y, b.z);
    };
    model.userData.sync(boulder);
    return model;
  }

  Object.assign(ED, { Boulders, boulderAt, createBoulderModel });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
