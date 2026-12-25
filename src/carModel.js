// The vehicle you see: simple low-poly models made of boxes and cylinders, one for
// each vehicle in vehicles.js. Wheels spin and the front ones steer, the brake and
// reversing lights come on, and the motorbike leans into bends.
(function (ED) {
  'use strict';

  const MAX_LEAN = 0.75;          // radians, about 43 degrees
  const TAIL_LIGHT = 0x8a1710, BRAKE_LIGHT = 0xff3a24;
  const REVERSE_OFF = 0x9a9a94, REVERSE_LIGHT = 0xffffff;
  const TYRE_COLOUR = 0x151515, RIM_COLOUR = 0xaab0b6, SPOKE_COLOUR = 0x3a3d42;

  // Paint and parts shared by all models.
  function materials() {
    const THREE = globalThis.THREE;
    const lambert = color => new THREE.MeshLambertMaterial({ color });
    return {
      red: lambert(0xb3261e), silver: lambert(0x9aa3ab), yellow: lambert(0xe0a526), blue: lambert(0x2d5d8a),
      white: lambert(0xe9e6df), dark: lambert(0x2b2b2e), glass: lambert(0x223344),
      wheel: new THREE.MeshLambertMaterial({ vertexColors: true }),
      lamp: new THREE.MeshBasicMaterial({ color: 0xfff3c4 }),
      tail: new THREE.MeshBasicMaterial({ color: TAIL_LIGHT }),
      reverse: new THREE.MeshBasicMaterial({ color: REVERSE_OFF }),
    };
  }

  // Adds a box of size w x h x l (across, up, along) with its centre at x, y, z.
  function box(group, material, w, h, l, x, y, z) {
    const THREE = globalThis.THREE;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  // A box that is narrower at the top, for cabins and bonnets. bottom and top: [across, along];
  // y is its underside, and the top sits `back` metres further back than the bottom.
  function taper(group, material, bottom, top, h, y, z, back = 0) {
    const mesh = box(group, material, 1, h, 1, 0, y + h / 2, z);
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const [w, l] = pos.getY(i) > 0 ? top : bottom;
      pos.setX(i, pos.getX(i) * w);
      pos.setZ(i, pos.getZ(i) * l - (pos.getY(i) > 0 ? back : 0));
    }
    mesh.geometry = mesh.geometry.toNonIndexed();
    mesh.geometry.computeVertexNormals();
    return mesh;
  }

  // Joins geometries into one, so a vehicle takes a few drawing steps instead of dozens.
  // parts: [{ geometry, matrix, colour }]; a colour paints every point of that part.
  function join(parts) {
    const THREE = globalThis.THREE;
    const positions = [], normals = [], colours = [];
    for (const { geometry, matrix, colour } of parts) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      if (matrix) g.applyMatrix4(matrix);
      for (const v of g.attributes.position.array) positions.push(v);
      for (const v of g.attributes.normal.array) normals.push(v);
      if (colour !== undefined) {
        const c = new THREE.Color(colour);
        for (let i = 0; i < g.attributes.position.count; i++) colours.push(c.r, c.g, c.b);
      }
      g.dispose();
      geometry.dispose();
    }
    const joined = new THREE.BufferGeometry();
    joined.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    joined.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    if (colours.length) joined.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    return joined;
  }

  // Joins all parts of a body that share a material.
  function joinByMaterial(group) {
    const THREE = globalThis.THREE, byMaterial = new Map();
    for (const mesh of [...group.children]) {
      mesh.updateMatrix();
      if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
      byMaterial.get(mesh.material).push({ geometry: mesh.geometry, matrix: mesh.matrix });
      group.remove(mesh);
    }
    for (const [material, parts] of byMaterial) group.add(new THREE.Mesh(join(parts), material));
  }

  // A tyre with a rim and spokes on both sides, so you can see it turn.
  function wheelGeometry(r, width) {
    const THREE = globalThis.THREE;
    const across = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    const parts = [
      { geometry: new THREE.CylinderGeometry(r, r, width, 18), matrix: across, colour: TYRE_COLOUR },
      { geometry: new THREE.CylinderGeometry(r * 0.64, r * 0.64, width + 0.02, 14), matrix: across, colour: RIM_COLOUR },
    ];
    for (let i = 0; i < 3; i++) {
      parts.push({
        geometry: new THREE.BoxGeometry(width + 0.035, r * 1.2, r * 0.16),
        matrix: new THREE.Matrix4().makeRotationX((i * Math.PI) / 3), colour: SPOKE_COLOUR,
      });
    }
    return join(parts);
  }

  // Head and tail lamps, a pair on each end, with a small reversing light beside each tail lamp.
  function lamps(group, m, spread, y, front, back) {
    for (const side of [1, -1]) {
      box(group, m.lamp, 0.4, 0.14, 0.05, side * spread, y, front);
      box(group, m.tail, 0.4, 0.14, 0.05, side * spread, y, back);
      box(group, m.reverse, 0.12, 0.1, 0.05, side * (spread - 0.28), y, back);
    }
  }

  const BODIES = {
    car(g, m) {
      box(g, m.red, 1.8, 0.42, 4.2, 0, 0.54, 0);
      taper(g, m.red, [1.8, 4.2], [1.62, 3.9], 0.13, 0.75, 0);            // bonnet and boot
      taper(g, m.glass, [1.58, 2.6], [1.3, 1.5], 0.5, 0.86, -0.25, 0.1);  // cabin, windows all round
      box(g, m.red, 1.34, 0.05, 1.56, 0, 1.385, -0.35);                   // roof
      for (const end of [1, -1]) box(g, m.dark, 1.82, 0.16, 0.1, 0, 0.4, end * 2.08);   // bumpers
      box(g, m.white, 0.5, 0.12, 0.02, 0, 0.6, -2.11);                    // number plate
      box(g, m.tail, 0.5, 0.04, 0.03, 0, 1.33, -1.13);                    // high brake light
      lamps(g, m, 0.62, 0.68, 2.11, -2.11);
    },
    suv(g, m) {
      box(g, m.silver, 2.0, 0.85, 4.9, 0, 0.95, 0);         // tall body
      taper(g, m.glass, [1.86, 3.5], [1.66, 2.9], 0.62, 1.37, -0.45, 0.1);   // long cabin, upright windows
      box(g, m.silver, 1.7, 0.07, 2.96, 0, 2.02, -0.55);    // roof
      for (const side of [1, -1]) box(g, m.dark, 0.06, 0.06, 2.6, side * 0.74, 2.09, -0.55);  // roof rails
      box(g, m.white, 0.5, 0.12, 0.02, 0, 0.85, -2.46);     // number plate
      box(g, m.tail, 0.6, 0.05, 0.03, 0, 1.96, -2.03);      // high brake light
      box(g, m.dark, 1.3, 0.45, 0.06, 0, 0.95, 2.46);       // big grille
      box(g, m.dark, 2.04, 0.2, 4.0, 0, 0.55, 0);           // dark lower trim
      lamps(g, m, 0.72, 1.12, 2.46, -2.46);
    },
    bus(g, m) {
      box(g, m.yellow, 2.5, 2.6, 12, 0, 1.85, 0);           // the box
      for (const side of [1, -1]) box(g, m.glass, 0.04, 0.9, 10.2, side * 1.26, 2.35, -0.4);  // side windows
      for (const side of [1, -1]) {
        for (let i = 0; i < 6; i++) box(g, m.yellow, 0.06, 0.92, 0.14, side * 1.26, 2.35, -4.65 + i * 1.7);   // pillars between them
      }
      box(g, m.glass, 2.3, 1.3, 0.05, 0, 2.2, 6.01);        // windscreen
      box(g, m.glass, 2.0, 0.6, 0.05, 0, 2.6, -6.01);       // rear window
      box(g, m.white, 2.52, 0.12, 12.02, 0, 1.55, 0);       // stripe
      box(g, m.dark, 0.05, 1.9, 0.9, 1.27, 1.35, 4.6);      // door
      lamps(g, m, 0.85, 0.85, 6.01, -6.01);
    },
    truck(g, m) {
      box(g, m.blue, 2.45, 2.3, 2.3, 0, 2.0, 3.85);         // cab
      box(g, m.glass, 2.25, 0.9, 0.05, 0, 2.55, 5.01);      // windscreen
      for (const side of [1, -1]) box(g, m.glass, 0.04, 0.7, 1.1, side * 1.23, 2.6, 4.2);
      box(g, m.dark, 1.6, 0.6, 0.05, 0, 1.3, 5.01);         // grille
      box(g, m.dark, 2.2, 0.35, 9.6, 0, 0.85, -0.3);        // chassis
      box(g, m.white, 2.5, 2.9, 7.0, 0, 2.55, -1.6);        // cargo box
      lamps(g, m, 0.85, 1.05, 5.01, -5.11);
    },
    bike(g, m) {
      box(g, m.red, 0.32, 0.35, 0.8, 0, 0.75, 0.15);        // tank and engine
      box(g, m.dark, 0.3, 0.32, 0.55, 0, 0.5, 0.0);
      box(g, m.dark, 0.28, 0.12, 0.7, 0, 0.88, -0.45);      // seat
      box(g, m.red, 0.26, 0.2, 0.4, 0, 0.82, -0.85);        // tail
      for (const side of [1, -1]) box(g, m.silver, 0.06, 0.06, 0.65, side * 0.1, 0.62, 0.5).rotation.x = -1.1;  // forks
      box(g, m.dark, 0.7, 0.05, 0.05, 0, 1.05, 0.55);       // handlebar
      box(g, m.lamp, 0.16, 0.12, 0.05, 0, 0.9, 0.78);
      box(g, m.tail, 0.14, 0.08, 0.05, 0, 0.86, -1.06);
      // The rider.
      box(g, m.blue, 0.36, 0.3, 0.45, 0, 1.0, -0.4);        // hips
      box(g, m.blue, 0.4, 0.62, 0.25, 0, 1.33, -0.18).rotation.x = 0.55;   // back, leaning forward
      const THREE = globalThis.THREE;
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), m.dark);
      helmet.position.set(0, 1.72, 0.03);
      g.add(helmet);
      for (const side of [1, -1]) {
        box(g, m.blue, 0.1, 0.1, 0.5, side * 0.24, 1.25, 0.25).rotation.x = 0.5;   // arms
        box(g, m.dark, 0.12, 0.45, 0.14, side * 0.2, 0.68, -0.15);                // legs
      }
    },
  };

  // Wheel positions: [x across, z along, steers].
  function wheelLayout(spec) {
    const half = spec.wheelbase / 2, t = spec.halfTrack;
    if (spec.id === 'bike') return [[0, half, true], [0, -half, false]];
    const wheels = [[t, half, true], [-t, half, true], [t, -half, false], [-t, -half, false]];
    if (spec.id === 'truck') wheels.push([t, -half - 1.3, false], [-t, -half - 1.3, false]);  // second rear axle
    return wheels;
  }

  // The main paint of each model, which traffic repaints in other colours.
  const MAIN_PAINT = { car: 'red', suv: 'silver', bus: 'yellow', truck: 'blue', bike: 'red' };

  // options.paint: a colour for the body (traffic comes in many colours).
  function createVehicleModel(spec = ED.VEHICLES.car, options = {}) {
    const THREE = globalThis.THREE;
    const vehicle = new THREE.Group();
    const lean = new THREE.Group();               // the motorbike leans; the others never do
    vehicle.add(lean);
    const m = materials();
    if (options.paint !== undefined) m[MAIN_PAINT[spec.id]].color.set(options.paint);
    BODIES[spec.id](lean, m);
    joinByMaterial(lean);

    const r = spec.wheelRadius;
    const width = { bike: 0.14, car: 0.24, suv: 0.3 }[spec.id] || 0.4;
    const wheelShape = wheelGeometry(r, width);
    const wheels = [];
    for (const [x, z, front] of wheelLayout(spec)) {
      const pivot = new THREE.Group();            // turns for steering
      pivot.position.set(x, r, z);
      const wheel = new THREE.Mesh(wheelShape, m.wheel);  // spins as it rolls
      pivot.add(wheel);
      lean.add(pivot);
      wheels.push({ pivot, wheel, front });
    }

    vehicle.traverse(part => { if (part.isMesh) part.castShadow = part.receiveShadow = true; });
    vehicle.rotation.order = 'YXZ';               // turn, then tilt nose up or down, then lean
    vehicle.userData.spec = spec;
    vehicle.userData.sync = function (state) {
      vehicle.position.set(state.x, state.y || 0, state.z);
      vehicle.rotation.set(-(state.pitch || 0), state.heading, state.roll || 0);
      // A bike leans into a bend just enough to balance: tan(lean) = sideways pull / g.
      // A right turn (positive turnRate) leans it right, which is a positive turn about z.
      if (spec.leans) {
        const sideways = (state.speed || 0) * (state.turnRate || 0);
        lean.rotation.z = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, Math.atan(sideways / 9.81)));
      }
      m.tail.color.set(state.braking ? BRAKE_LIGHT : TAIL_LIGHT);
      m.reverse.color.set(state.gear === 'R' ? REVERSE_LIGHT : REVERSE_OFF);
      for (const w of wheels) {
        w.wheel.rotation.x = state.wheelSpin;
        if (w.front) w.pivot.rotation.y = -state.wheelSteer;
      }
    };
    return vehicle;
  }

  // Frees a model's geometry and paint once it is no longer drawn.
  function disposeVehicleModel(model) {
    const materials = new Set();
    model.traverse(obj => {
      if (!obj.isMesh) return;
      obj.geometry.dispose();
      materials.add(obj.material);
    });
    for (const material of materials) material.dispose();
  }

  ED.createVehicleModel = createVehicleModel;
  ED.joinGeometries = join;
  ED.disposeVehicleModel = disposeVehicleModel;
  ED.createCarModel = () => createVehicleModel(ED.VEHICLES.car);
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
