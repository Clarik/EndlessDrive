// The vehicles you can drive (V cycles through them). Each one is only a set of
// numbers: the same physics in car.js, the same gearboxes and the same self-driving
// work for all of them. Distances are metres, x is left, z is forward.
(function (ED) {
  'use strict';

  const VEHICLES = {
    bike: {
      name: 'Motorbike',
      mass: 260,                          // kg, with the rider
      peakTorque: 105,                    // Nm
      idleRpm: 1300, redlineRpm: 11000,
      gears: { R: -2.6, 1: 2.6, 2: 1.9, 3: 1.5, 4: 1.25, 5: 1.08 },
      finalDrive: 5.0,
      wheelRadius: 0.31,
      traction: 0.75,                     // most the tyres can push, in g (more and it would wheelie)
      airDrag: 0.3,                       // N per (m/s)^2
      brakeForce: 2600, handbrakeForce: 900,
      grip: 1.05,                         // times the grip of each surface
      wheelbase: 1.45, halfTrack: 0.25, halfWidth: 0.45,
      steeringRatio: 11,                  // quick steering: 41 degrees of lock
      body: { circles: [0.55, -0.55], radius: 0.45 },
      leans: true,
      camera: { distance: 5.5, height: 2.3, lookHeight: 0.9 },
      cockpit: [0, 1.45, -0.1],           // rider's eyes
      mirrors: { rear: [0, 1.2, -1.0], side: [0.4, 1.25, 0.45] },
    },
    car: {
      name: 'Car',
      mass: 1250,
      peakTorque: 190,
      idleRpm: 850, redlineRpm: 6500,
      gears: { R: -3.3, 1: 3.6, 2: 2.2, 3: 1.5, 4: 1.12, 5: 0.87 },
      finalDrive: 3.9,
      wheelRadius: 0.32,
      traction: 0.9,
      airDrag: 0.42,
      brakeForce: 11000, handbrakeForce: 4000,
      grip: 1,
      wheelbase: 2.6, halfTrack: 0.85, halfWidth: 0.9,
      steeringRatio: 15,                  // 450 degrees at the wheel = 30 degrees at the tyres
      body: { circles: [1.25, -1.25], radius: 0.95 },
      camera: { distance: 8, height: 3.4, lookHeight: 1.0 },
      cockpit: [0.4, 1.2, 0.2],
      mirrors: { rear: [0, 1.35, -2.2], side: [1.0, 1.0, 0.9] },
    },
    suv: {
      name: 'Big SUV',
      mass: 2400,
      peakTorque: 420,
      idleRpm: 700, redlineRpm: 6000,
      gears: { R: -3.2, 1: 3.5, 2: 2.1, 3: 1.45, 4: 1.08, 5: 0.83 },
      finalDrive: 4.4,
      wheelRadius: 0.38,
      traction: 0.85,
      airDrag: 0.75,
      brakeForce: 19000, handbrakeForce: 7000,
      grip: 0.9,                          // tall and heavy: it leans and lets go sooner
      wheelbase: 2.95, halfTrack: 0.95, halfWidth: 1.0,
      steeringRatio: 17.5,                // slower steering: 26 degrees of lock
      body: { circles: [1.45, -1.45], radius: 1.05 },
      camera: { distance: 9.5, height: 4.0, lookHeight: 1.4 },
      cockpit: [0.45, 1.65, 0.3],
      mirrors: { rear: [0, 1.85, -2.6], side: [1.15, 1.35, 1.0] },
    },
    bus: {
      name: 'Bus',
      mass: 13000,
      peakTorque: 1000,
      idleRpm: 600, redlineRpm: 2400,
      gears: { R: -4.2, 1: 4.2, 2: 2.6, 3: 1.7, 4: 1.25, 5: 1.0 },
      finalDrive: 4.9,
      wheelRadius: 0.5,
      traction: 0.6,
      airDrag: 4.0,
      brakeForce: 80000, handbrakeForce: 25000,
      grip: 0.72,
      wheelbase: 6.0, halfTrack: 1.05, halfWidth: 1.27,
      steeringRatio: 17,
      body: { circles: [4.6, 1.55, -1.55, -4.6], radius: 1.3 },
      camera: { distance: 16, height: 6, lookHeight: 2.6 },
      cockpit: [0.7, 2.45, 5.2],
      mirrors: { rear: [0, 3.1, -6.3], side: [1.5, 2.2, 5.6] },
    },
    truck: {
      name: 'Truck',
      mass: 18000,
      peakTorque: 1500,
      idleRpm: 600, redlineRpm: 2300,
      gears: { R: -7.5, 1: 8.5, 2: 5.0, 3: 3.0, 4: 1.8, 5: 1.15 },  // very low 1st and 2nd for hills
      finalDrive: 4.6,
      wheelRadius: 0.52,
      traction: 0.6,
      airDrag: 5.0,
      brakeForce: 105000, handbrakeForce: 35000,
      grip: 0.7,
      wheelbase: 5.2, halfTrack: 1.05, halfWidth: 1.27,
      steeringRatio: 17,
      body: { circles: [3.9, 1.3, -1.3, -3.9], radius: 1.3 },
      camera: { distance: 15, height: 6, lookHeight: 2.8 },
      cockpit: [0.65, 2.75, 4.3],
      mirrors: { rear: [0, 3.9, -5.3], side: [1.5, 2.5, 4.6] },
    },
  };
  for (const [id, v] of Object.entries(VEHICLES)) v.id = id;

  const VEHICLE_ORDER = ['car', 'suv', 'bus', 'truck', 'bike'];
  const DEFAULT_VEHICLE = 'car';

  // The vehicle after `id` when V is pressed.
  const nextVehicleId = id => VEHICLE_ORDER[(VEHICLE_ORDER.indexOf(id) + 1) % VEHICLE_ORDER.length];

  Object.assign(ED, { VEHICLES, VEHICLE_ORDER, DEFAULT_VEHICLE, nextVehicleId });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
