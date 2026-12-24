// How much game time passes in each frame.
(function (ED) {
  'use strict';

  const LONGEST_FRAME = 0.05;       // seconds; a slower frame slows the game down instead of jumping ahead

  // Seconds of game time between two frame times (milliseconds). Never negative: the first
  // frame's time can be from before the game finished loading, and running that backwards
  // would throw the chase camera far away.
  const frameSeconds = (now, last) => Math.max(0, Math.min(LONGEST_FRAME, (now - last) / 1000)) || 0;

  Object.assign(ED, { frameSeconds, LONGEST_FRAME });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
