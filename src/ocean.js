// The sea on the ocean road: a big wavy water surface that travels with the car, schools
// of fish swimming under it near the shore, and now and then a fish that jumps out.
// Where the fish are is plain maths (fishPlacements), so it can be tested without drawing.
(function (ED) {
  'use strict';

  const WATER_SIZE = 640;           // metres across; the fog hides the edge
  const WATER_STEP = 10;            // metres between the water's points (and how far it jumps to follow the car)
  const WAVES = [                   // { amp: metres, len: metres per radian, speed: radians per second, dir: [x, z] }
    { amp: 0.22, len: 7, speed: 1.3, dir: [0.8, 0.6] },
    { amp: 0.12, len: 3.5, speed: 2.1, dir: [-0.3, 0.95] },
  ];

  const SCHOOLS = 8;                // schools of fish kept around the car
  const FISH_PER_SCHOOL = 7;
  const SCHOOL_WINDOW = 320;        // metres of shore (along the road) the schools are spread over
  const JUMPERS = 3;                // fish in the air at most at once
  const JUMP_EVERY = 1.1;           // seconds between jumps, on average
  const JUMP_TIME = 1.3;            // seconds from leaving the water to splashing back
  const JUMP_HEIGHT = 1.8;          // metres above the water at the top
  const JUMP_REACH = 3.5;           // metres it travels along its arc
  const FISH_COLOURS = [0xff8c3a, 0xc9d6de, 0xf2cf4b, 0x4f8fd0, 0xe0564f];

  const mod = (a, n) => ((a % n) + n) % n;

  // Wave height (metres above sea level) at a point and time.
  function waveHeight(x, z, time) {
    let y = 0;
    for (const w of WAVES) y += w.amp * Math.sin((x * w.dir[0] + z * w.dir[1]) / w.len + time * w.speed);
    return y;
  }

  // A point `out` metres out to sea from the road's centre line, at z.
  function seaPoint(track, z, out) {
    const s = track.roadSlope(z), n = 1 / Math.sqrt(1 + s * s), side = track.coast.side;
    return { x: track.roadX(z) + side * out * n, z: z - side * out * s * n };
  }

  class Ocean {
    constructor(scene, seed) {
      const THREE = globalThis.THREE;
      this.scene = scene;
      this.time = 0;
      this.random = ED.mulberry32(seed + 7);
      this.track = null;

      const segments = WATER_SIZE / WATER_STEP;
      this.water = new THREE.Mesh(
        new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE, segments, segments).rotateX(-Math.PI / 2),
        new THREE.MeshPhongMaterial({ color: 0x2d76a3, specular: 0x9cc8e8, shininess: 70, transparent: true, opacity: 0.8 }));
      this.water.renderOrder = 1;   // after the ground and the fish under it

      // Each school keeps its own spot along the shore, distance out, depth, speed and colour.
      const r = this.random;
      this.schools = Array.from({ length: SCHOOLS }, () => ({
        start: r() * SCHOOL_WINDOW, out: r(), depth: 0.5 + r() * 0.7, speed: (1.2 + r() * 1.8) * (r() < 0.5 ? -1 : 1),
        sway: r() * 6, size: 0.55 + r() * 0.35, colour: FISH_COLOURS[Math.floor(r() * FISH_COLOURS.length)],
        fish: Array.from({ length: FISH_PER_SCHOOL }, () => ({ dx: (r() - 0.5) * 3, dz: (r() - 0.5) * 4, phase: r() * 6 })),
      }));
      this.jumps = [];
      this.nextJump = 0;

      this.fish = new THREE.InstancedMesh(fishGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff }), SCHOOLS * FISH_PER_SCHOOL + JUMPERS);
      this.fish.frustumCulled = false;     // they move every frame; the whole set is small
      const colour = new THREE.Color();
      this.schools.forEach((school, i) => {
        for (let k = 0; k < FISH_PER_SCHOOL; k++) this.fish.setColorAt(i * FISH_PER_SCHOOL + k, colour.set(school.colour));
      });
      for (let k = 0; k < JUMPERS; k++) this.fish.setColorAt(SCHOOLS * FISH_PER_SCHOOL + k, colour.set(0xd8e4ec));
    }

    // Shows the sea on a course with a coast, and hides it on the others.
    setTrack(track) {
      this.track = track;
      this.jumps = [];
      const show = Boolean(track.coast);
      for (const mesh of [this.water, this.fish]) {
        if (show && !mesh.parent) this.scene.add(mesh);
        if (!show && mesh.parent) this.scene.remove(mesh);
      }
    }

    // Where every fish is now: { x, y, z, yaw, pitch, size }. Schools stay spread along
    // the shore around the car (one that falls too far behind comes round again ahead),
    // swim just under the surface past the end of the beach, and jumps start in front of
    // the car where it can see them.
    fishPlacements(carZ) {
      const track = this.track, coast = track.coast, t = this.time;
      const shoreEnd = coast.fenceOffset + coast.width;    // the sea bed is flat from here out
      const placed = [];
      for (const school of this.schools) {
        // Spread over SCHOOL_WINDOW metres centred on the car, wrapping round.
        const z = carZ + mod(school.start + school.speed * t - carZ, SCHOOL_WINDOW) - SCHOOL_WINDOW / 2;
        const out = shoreEnd + 4 + school.out * 40 + 3 * Math.sin(t * 0.2 + school.sway);
        const centre = seaPoint(track, z, out);
        const yaw = Math.atan(track.roadSlope(z)) + (school.speed < 0 ? Math.PI : 0);
        for (const f of school.fish) {
          const wiggle = 0.25 * Math.sin(t * 6 + f.phase);
          placed.push({
            x: centre.x + f.dx, z: centre.z + f.dz + 0.3 * Math.sin(t * 1.5 + f.phase),
            y: coast.seaLevel - school.depth + 0.1 * Math.sin(t * 2 + f.phase),
            yaw: yaw + wiggle, pitch: 0, size: school.size,
          });
        }
      }
      for (const jump of this.jumps) {
        const p = (t - jump.start) / JUMP_TIME;            // 0 leaving the water, 1 back in
        const rise = 4 * JUMP_HEIGHT * p * (1 - p);
        placed.push({
          x: jump.x + Math.sin(jump.yaw) * JUMP_REACH * p, z: jump.z + Math.cos(jump.yaw) * JUMP_REACH * p,
          y: coast.seaLevel - 0.3 + rise, yaw: jump.yaw,
          pitch: Math.atan2(4 * JUMP_HEIGHT * (1 - 2 * p), JUMP_REACH), size: 1,
        });
      }
      return placed;
    }

    // Starts and ends jumps.
    updateJumps(carZ, carHeading) {
      const t = this.time, coast = this.track.coast, r = this.random;
      this.jumps = this.jumps.filter(j => t - j.start < JUMP_TIME);
      if (t < this.nextJump || this.jumps.length >= JUMPERS) return;
      this.nextJump = t + JUMP_EVERY * (0.4 + r() * 1.2);
      // Somewhere ahead of the car (whichever way it faces along the road), just off the beach.
      const ahead = Math.cos(carHeading - Math.atan(this.track.roadSlope(carZ))) >= 0 ? 1 : -1;
      const spot = seaPoint(this.track, carZ + ahead * (25 + r() * 60), coast.fenceOffset + coast.width + 2 + r() * 20);
      this.jumps.push({ x: spot.x, z: spot.z, start: t, yaw: r() * Math.PI * 2 });
    }

    update(dt, car) {
      if (!this.track || !this.track.coast) return;
      this.time += dt;
      const THREE = globalThis.THREE;

      // The water moves with the car in whole steps, so its waves stay put on the sea.
      const cx = Math.round(car.x / WATER_STEP) * WATER_STEP, cz = Math.round(car.z / WATER_STEP) * WATER_STEP;
      this.water.position.set(cx, this.track.coast.seaLevel, cz);
      const pos = this.water.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, waveHeight(cx + pos.getX(i), cz + pos.getZ(i), this.time));
      pos.needsUpdate = true;
      this.water.geometry.computeVertexNormals();

      this.updateJumps(car.z, car.heading);
      const placed = this.fishPlacements(car.z);
      this.fish.position.set(cx, 0, cz);      // the fish are placed relative to this, like the land (see world.js)
      const matrix = new THREE.Matrix4(), rotation = new THREE.Euler(0, 0, 0, 'YXZ'), quaternion = new THREE.Quaternion();
      const scale = new THREE.Vector3(), at = new THREE.Vector3();
      for (let i = 0; i < this.fish.count; i++) {
        const f = placed[i];
        if (!f) { this.fish.setMatrixAt(i, matrix.makeScale(0, 0, 0)); continue; }   // a jumper not in the air
        quaternion.setFromEuler(rotation.set(-f.pitch, f.yaw, 0));
        this.fish.setMatrixAt(i, matrix.compose(at.set(f.x - cx, f.y, f.z - cz), quaternion, scale.setScalar(f.size)));
      }
      this.fish.instanceMatrix.needsUpdate = true;
    }
  }

  // One low-poly fish about 0.9 m long, nose towards +z: a diamond body and a tail fin.
  function fishGeometry() {
    const THREE = globalThis.THREE;
    const body = new THREE.OctahedronGeometry(1, 0).scale(0.14, 0.2, 0.42).translate(0, 0, 0.08);
    const points = Array.from(body.attributes.position.array);
    const tail = [[0, 0, -0.28], [0, 0.2, -0.52], [0, -0.2, -0.52]];
    for (const order of [[0, 1, 2], [0, 2, 1]]) for (const k of order) points.push(...tail[k]);   // both faces
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  Object.assign(ED, { Ocean, waveHeight });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
