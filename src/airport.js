// What stands beside the Runway course: hangars and a control tower on the concrete apron on
// the right, and parked planes on the one on the left. Where each one stands comes from its
// number along the runway, so it is the same every time you come back.
// The car runs into circles, so each building or plane is a group of them; the first one
// (`main`) is the one that is drawn.
(function (ED) {
  'use strict';

  const HANGAR = { gap: 110, offset: -86, deep: 24, wide: 30, wall: 6.5, roof: 4.5 };   // metres; offset from the centre line, right is negative
  const TOWER_EVERY = 9;            // each 9th hangar place has the control tower instead
  const TOWER = { radius: 3.2, height: 21 };
  const PLANE = { gap: 70, offset: 62, length: 28, wingspan: 30, body: 1.9, height: 3.6 };
  const MISSING = 0.3;              // share of the places that are empty
  const TAIL_COLOURS = [0xb3261e, 0x2d5d8a, 0xe0a526, 0x3f7a3a, 0x7a3fa0];

  // The circles that keep the car out: [sideways, along the runway, radius], from the middle.
  const HANGAR_CIRCLES = [
    ...[-6, 6].flatMap(x => [-9, 0, 9].map(z => [x, z, 6])),
    ...[-10, 10].flatMap(x => [-13, 13].map(z => [x, z, 2])),
  ];
  const PLANE_CIRCLES = [
    ...[-12, -9, -6, -3, 0, 3, 6, 9, 12].map(x => [x, 0, PLANE.body]),
    [0.5, 6, 1.1], [0.5, -6, 1.1],                        // the engines under the wings
  ];

  // The buildings and planes whose middle is in this cell.
  function airportForCell(track, seed, cellX, cellZ) {
    const items = [], size = ED.CELL_SIZE, z0 = cellZ * size;
    const share = (kind, k) => ED.mulberry32(ED.hashInts(seed, kind, k))();
    const place = (kind, z, offset, circles, more) => {
      const x = track.roadX(z) + offset;
      if (ED.cellOf(x) !== cellX || ED.cellOf(z) !== cellZ) return;
      circles.forEach(([dx, dz, radius], i) => items.push({ x: x + dx, z: z + dz, radius, airport: kind, main: i === 0 ? { x, z, ...more } : null }));
    };
    for (let k = Math.ceil(z0 / HANGAR.gap); k * HANGAR.gap < z0 + size; k++) {
      const z = k * HANGAR.gap, shade = share(7332, k);
      if (((k % TOWER_EVERY) + TOWER_EVERY) % TOWER_EVERY === 4) place('tower', z, HANGAR.offset, [[0, 0, TOWER.radius]], { shade });
      else if (share(7331, k) >= MISSING) place('hangar', z, HANGAR.offset, HANGAR_CIRCLES, { shade });
    }
    for (let k = Math.ceil((z0 - PLANE.gap / 2) / PLANE.gap); (k + 0.5) * PLANE.gap < z0 + size; k++) {
      if (share(7333, k) >= MISSING) place('plane', (k + 0.5) * PLANE.gap, PLANE.offset, PLANE_CIRCLES, { shade: share(7334, k) });
    }
    return items;
  }

  // --- the models: each is one joined, coloured shape, standing on y = 0 ---

  const at = (x, y, z, turn = null) => {
    const m = new globalThis.THREE.Matrix4();
    if (turn) m.makeRotationFromEuler(new globalThis.THREE.Euler(...turn));
    return m.setPosition(x, y, z);
  };
  const block = (w, h, l, x, y, z, colour) => ({ geometry: new globalThis.THREE.BoxGeometry(w, h, l), matrix: at(x, y, z), colour });

  function hangarGeometry() {
    const THREE = globalThis.THREE, { deep, wide, wall, roof } = HANGAR;
    // The roof: half a tube lying along the apron side, squashed flat.
    const arch = new THREE.CylinderGeometry(wide / 2, wide / 2, deep, 20, 1, false, -Math.PI / 2, Math.PI);
    const axis = (x, y, z) => new THREE.Vector3(x, y, z);
    const lay = new THREE.Matrix4().makeBasis(axis(0, 0, 1), axis(1, 0, 0), axis(0, roof / (wide / 2), 0)).setPosition(0, wall, 0);
    const parts = [
      block(deep, wall, wide, 0, wall / 2, 0, 0xc3c9cd),
      { geometry: arch, matrix: lay, colour: 0x8d979e },
      block(0.3, wall - 0.8, wide * 0.78, deep / 2 + 0.05, (wall - 0.8) / 2, 0, 0x4a5258),     // the big doors, facing the runway
    ];
    for (let i = -3; i <= 3; i++) parts.push(block(0.4, wall - 0.8, 0.25, deep / 2 + 0.1, (wall - 0.8) / 2, i * wide * 0.13, 0x6d767c));
    return ED.joinGeometries(parts);
  }

  function towerGeometry() {
    const THREE = globalThis.THREE, { radius, height } = TOWER;
    const ring = (top, bottom, h, y, colour) => ({ geometry: new THREE.CylinderGeometry(top, bottom, h, 8), matrix: at(0, y + h / 2, 0), colour });
    return ED.joinGeometries([
      ring(radius * 0.8, radius, height, 0, 0xd8dcdc),
      ring(radius * 1.6, radius * 0.9, 1.6, height, 0xb9c0c4),
      ring(radius * 1.75, radius * 1.45, 3.2, height + 1.6, 0x24384a),       // the glass
      ring(radius * 1.8, radius * 1.8, 0.5, height + 4.8, 0xe9ecec),
      ring(0.08, 0.12, 5, height + 5.3, 0xb3261e),
    ]);
  }

  // The plane's nose points to the runway (-x). The tail is a second shape, in its own colour.
  function planeGeometry() {
    const THREE = globalThis.THREE, { length, wingspan, body, height } = PLANE, white = 0xeef1f3, grey = 0xaab2b8;
    const lying = [0, 0, Math.PI / 2];
    const parts = [
      { geometry: new THREE.CylinderGeometry(body, body, length - 9, 12), matrix: at(-0.5, height, 0, lying), colour: white },
      { geometry: new THREE.SphereGeometry(body, 12, 8), matrix: new THREE.Matrix4().makeScale(1.7, 1, 1).setPosition(-length / 2 + 4, height, 0), colour: white },
      { geometry: new THREE.CylinderGeometry(body, 0.5, 6, 12), matrix: at(length / 2 - 2, height + 0.3, 0, lying), colour: white },
      block(1.3, 0.55, 2.3, -length / 2 + 2.1, height + 0.85, 0, 0x24384a),       // the cockpit windows
    ];
    for (const side of [1, -1]) {
      // Swept wings, thin towards the tips.
      const wing = new THREE.BoxGeometry(5, 0.4, wingspan / 2), p = wing.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getZ(i) * side > 0) p.setXYZ(i, p.getX(i) * 0.4 + 4, p.getY(i) * 0.4 + 0.6, p.getZ(i));
      wing.computeVertexNormals();
      parts.push({ geometry: wing, matrix: at(0, height - 0.7, side * wingspan / 4), colour: grey });
      parts.push(block(2.2, 0.25, 4.6, length / 2 - 1.2, height + 0.7, side * 2.4, grey));
      parts.push({ geometry: new THREE.CylinderGeometry(0.95, 0.75, 3.2, 10), matrix: at(-0.2, height - 1.75, side * 6, [0, 0, Math.PI / 2]), colour: 0x7f8990 });
      parts.push(block(0.8, height - body + 0.2, 0.5, 2, (height - body) / 2, side * 1.6, 0x2b2b2e));       // landing gear
      for (let i = 0; i < 7; i++) parts.push(block(0.5, 0.45, 0.05, -7 + i * 2, height + 0.45, side * (body - 0.05), 0x24384a));
    }
    parts.push(block(0.6, height - body + 0.2, 0.4, -9, (height - body) / 2, 0, 0x2b2b2e));
    return ED.joinGeometries(parts);
  }

  function tailGeometry() {
    const THREE = globalThis.THREE, fin = new THREE.BoxGeometry(4, 5, 0.35), p = fin.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setX(i, p.getX(i) * 0.5 + 1.8);
    fin.computeVertexNormals();
    return ED.joinGeometries([{ geometry: fin, matrix: at(PLANE.length / 2 - 2.5, PLANE.height + 3.6, 0), colour: 0xffffff }]);
  }

  const tailColour = shade => TAIL_COLOURS[Math.floor(shade * TAIL_COLOURS.length)];

  Object.assign(ED, { airportForCell, hangarGeometry, towerGeometry, planeGeometry, tailGeometry, tailColour });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
