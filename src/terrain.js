// Smooth, endless noise for the hills. Pure math with no Three.js.
//
// Value noise: every whole-number grid point gets a fixed random height from the seed,
// and points in between are blended with a smooth curve, so the ground has no edges or
// steps. Several layers of it (big slow hills plus smaller bumps) make the landscape.
(function (ED) {
  'use strict';

  // 6t^5 - 15t^4 + 10t^3: starts and ends flat, so neighbouring squares join smoothly.
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);

  // Returns f(x, z) in [-1, 1], one unit of x or z per grid square.
  function valueNoise(seed) {
    const corner = (ix, iz) => (ED.hashInts(seed, ix, iz) / 4294967296) * 2 - 1;
    return function (x, z) {
      const ix = Math.floor(x), iz = Math.floor(z);
      const u = fade(x - ix), v = fade(z - iz);
      const a = corner(ix, iz), b = corner(ix + 1, iz);
      const c = corner(ix, iz + 1), d = corner(ix + 1, iz + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }

  // layers: [{ amp: metres up and down, size: metres across one grid square }]
  function hillNoise(seed, layers) {
    const noises = layers.map((layer, i) => ({ ...layer, noise: valueNoise(ED.hashInts(seed, 7919, i)) }));
    return (x, z) => noises.reduce((h, l) => h + l.amp * l.noise(x / l.size, z / l.size), 0);
  }

  // 0 below edge0, 1 above edge1, and a smooth S-curve in between.
  function smoothstep(edge0, edge1, v) {
    const t = Math.max(0, Math.min(1, (v - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  Object.assign(ED, { valueNoise, hillNoise, smoothstep });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
