// The car you see: a simple body, cabin and four wheels that spin and steer.
(function (ED) {
  'use strict';

  function createCarModel() {
    const THREE = globalThis.THREE;
    const car = new THREE.Group();
    const paint = new THREE.MeshLambertMaterial({ color: 0xb3261e });
    const glass = new THREE.MeshLambertMaterial({ color: 0x223344 });
    const tyre = new THREE.MeshLambertMaterial({ color: 0x151515 });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    const tail = new THREE.MeshBasicMaterial({ color: 0xff2a1a });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 4.2), paint);
    body.position.y = 0.6;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 2.1), glass);
    cabin.position.set(0, 1.12, -0.25);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.06, 1.9), paint);
    roof.position.set(0, 1.4, -0.3);
    car.add(body, cabin, roof);

    for (const side of [1, -1]) {
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.05), lamp);
      head.position.set(side * 0.6, 0.68, 2.11);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.05), tail);
      back.position.set(side * 0.6, 0.7, -2.11);
      car.add(head, back);
    }

    const wheelGeometry = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14).rotateZ(Math.PI / 2);
    const wheels = [];
    for (const [x, z, front] of [[0.85, 1.3, true], [-0.85, 1.3, true], [0.85, -1.3, false], [-0.85, -1.3, false]]) {
      const pivot = new THREE.Group();            // turns for steering
      pivot.position.set(x, 0.32, z);
      const wheel = new THREE.Mesh(wheelGeometry, tyre);  // spins as the car rolls
      pivot.add(wheel);
      car.add(pivot);
      wheels.push({ pivot, wheel, front });
    }

    car.rotation.order = 'YXZ';                   // turn, then tilt nose up or down, then lean
    car.userData.sync = function (state) {
      car.position.set(state.x, state.y || 0, state.z);
      car.rotation.set(-(state.pitch || 0), state.heading, state.roll || 0);
      for (const w of wheels) {
        w.wheel.rotation.x = state.wheelSpin;
        if (w.front) w.pivot.rotation.y = -state.wheelSteer;
      }
    };
    return car;
  }

  ED.createCarModel = createCarModel;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
