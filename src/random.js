// Seeded random numbers, so the same place in the world always grows the same trees.
(function (ED) {
  'use strict';

  // Small, fast generator that returns numbers in [0, 1).
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Mixes several integers (a seed and grid coordinates) into one seed.
  function hashInts(...values) {
    let h = 0x811c9dc5;
    for (const v of values) {
      h = Math.imul(h ^ (v | 0), 0x01000193);
      h ^= h >>> 15;
    }
    return h >>> 0;
  }

  ED.mulberry32 = mulberry32;
  ED.hashInts = hashInts;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
