// The vehicle you see: simple low-poly models made of boxes and cylinders, one for
// each vehicle in vehicles.js. Wheels spin and the front ones steer; the motorbike
// leans into bends.
(function (ED) {
  'use strict';

  const MAX_LEAN = 0.75;          // radians, about 43 degrees

  // Paint and parts shared by all models.
  function materials() {
    const THREE = globalThis.THREE;
    const lambert = color => new THREE.MeshLambertMaterial({ color });
    return {
      red: lambert(0xb3261e), silver: lambert(0x9aa3ab), yellow: lambert(0xe0a526), blue: lambert(0x2d5d8a),
      white: lambert(0xe9e6df), dark: lambert(0x2b2b2e), glass: lambert(0x223344), tyre: lambert(0x151515),
      lamp: new THREE.MeshBasicMaterial({ color: 0xfff3c4 }),
      tail: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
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

  // Head and tail lamps, a pair on each end.
  function lamps(group, m, spread, y, front, back) {
    for (const side of [1, -1]) {
      box(group, m.lamp, 0.4, 0.14, 0.05, side * spread, y, front);
      box(group, m.tail, 0.4, 0.14, 0.05, side * spread, y, back);
    }
  }

  const BODIES = {
    car(g, m) {
      box(g, m.red, 1.8, 0.55, 4.2, 0, 0.6, 0);
      box(g, m.glass, 1.6, 0.5, 2.1, 0, 1.12, -0.25);
      box(g, m.red, 1.62, 0.06, 1.9, 0, 1.4, -0.3);
      lamps(g, m, 0.6, 0.68, 2.11, -2.11);
    },
    suv(g, m) {
      box(g, m.silver, 2.0, 0.85, 4.9, 0, 0.95, 0);         // tall body
      box(g, m.glass, 1.85, 0.62, 3.1, 0, 1.68, -0.35);     // long cabin, upright windows
      box(g, m.silver, 1.88, 0.08, 3.0, 0, 2.02, -0.4);     // roof
      box(g, m.dark, 1.9, 0.05, 2.6, 0, 2.1, -0.4);         // roof rails
      box(g, m.dark, 1.3, 0.45, 0.06, 0, 0.95, 2.46);       // big grille
      box(g, m.dark, 2.04, 0.2, 4.0, 0, 0.55, 0);           // dark lower trim
      lamps(g, m, 0.72, 1.12, 2.46, -2.46);
    },
    bus(g, m) {
      box(g, m.yellow, 2.5, 2.6, 12, 0, 1.85, 0);           // the box
      for (const side of [1, -1]) box(g, m.glass, 0.04, 0.9, 10.2, side * 1.26, 2.35, -0.4);  // side windows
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

    const r = spec.wheelRadius;
    const width = { bike: 0.14, car: 0.24, suv: 0.3 }[spec.id] || 0.4;
    const wheelGeometry = new THREE.CylinderGeometry(r, r, width, 14).rotateZ(Math.PI / 2);
    const wheels = [];
    for (const [x, z, front] of wheelLayout(spec)) {
      const pivot = new THREE.Group();            // turns for steering
      pivot.position.set(x, r, z);
      const wheel = new THREE.Mesh(wheelGeometry, m.tyre);  // spins as it rolls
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
  ED.disposeVehicleModel = disposeVehicleModel;
  ED.createCarModel = () => createVehicleModel(ED.VEHICLES.car);
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
