// How much game time passes in each frame, and whether the computer keeps up.
(function (ED) {
  'use strict';

  const LONGEST_FRAME = 0.05;       // seconds; a slower frame slows the game down instead of jumping ahead

  // Seconds of game time between two frame times (milliseconds). Never negative: the first
  // frame's time can be from before the game finished loading, and running that backwards
  // would throw the chase camera far away.
  const frameSeconds = (now, last) => Math.max(0, Math.min(LONGEST_FRAME, (now - last) / 1000)) || 0;

  const SETTLE = 3000;              // ms left out at the start, while everything is loaded and built
  const WINDOW = 4000;              // ms over which the frame rate is averaged
  const SLOW_FRAME = 1000 / 30;     // ms; a longer average than this is too slow
  const PAUSE = 400;                // ms; a longer gap is a hidden tab or a hiccup, not the frame rate ...
  const PAUSES = 3;                 // ... unless this many come in a row: then it really is that slow

  // Tells when the game has been drawn at under 30 frames a second for a while.
  class FrameRateWatch {
    constructor() { this.settle = SETTLE; this.pauses = 0; this.reset(); }

    reset() { this.time = 0; this.frames = 0; }

    // Call every frame with the milliseconds since the last one.
    tooSlow(ms) {
      this.pauses = ms > PAUSE ? this.pauses + 1 : 0;
      if (!(ms > 0) || (this.pauses > 0 && this.pauses < PAUSES)) { this.reset(); return false; }
      if (this.settle > 0) { this.settle -= ms; return false; }
      this.time += ms;
      this.frames++;
      if (this.time < WINDOW) return false;
      const slow = this.time / this.frames > SLOW_FRAME;
      this.reset();
      return slow;
    }
  }

  Object.assign(ED, { frameSeconds, LONGEST_FRAME, FrameRateWatch });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
