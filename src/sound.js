// The numbers behind the game's sound: how each engine sounds, how loud the tyres, wind
// and crashes are, the background of each course, and the volume setting. Nothing here
// makes a sound; audio.js turns these numbers into sound with the Web Audio API. Keeping
// them apart lets them be tested without a browser.
(function (ED) {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const SPEED_OF_SOUND = 343;      // m/s

  // How each vehicle's engine sounds.
  //   cylinders : sets the firing pitch, rpm / 60 * cylinders / 2
  //   harmonics : loudness of each overtone of the firing pitch (more = buzzier)
  //   sub       : how loud half the firing pitch is (the rough, rumbling part)
  //   cutoff    : [at idle, at full revs and load] in Hz; low is muffled and heavy
  //   intake    : hiss of air and exhaust under load
  //   clatter   : diesel knock, noise pulsing with each firing
  //   whine     : turbo whistle under load
  //   level     : overall loudness
  const ENGINE_SOUNDS = {
    car: {
      cylinders: 4, harmonics: [1, 0.55, 0.4, 0.25, 0.18, 0.12, 0.08, 0.05],
      sub: 0.35, cutoff: [500, 3200], intake: 0.22, clatter: 0, whine: 0, level: 0.5,
    },
    suv: {          // a big V6: deep, with a strong burble
      cylinders: 6, harmonics: [1, 0.45, 0.3, 0.14, 0.08, 0.05],
      sub: 0.6, cutoff: [320, 2200], intake: 0.2, clatter: 0, whine: 0, level: 0.6,
    },
    bus: {          // a six-cylinder diesel: low, hard and knocking, with a turbo
      cylinders: 6, harmonics: [1, 0.8, 0.7, 0.5, 0.45, 0.32, 0.25, 0.2, 0.15, 0.1],
      sub: 0.4, cutoff: [280, 1400], intake: 0.15, clatter: 0.35, whine: 0.08, level: 0.7,
    },
    truck: {        // the same kind of diesel, bigger and rougher
      cylinders: 6, harmonics: [1, 0.85, 0.75, 0.55, 0.5, 0.36, 0.28, 0.22, 0.16, 0.12],
      sub: 0.5, cutoff: [240, 1200], intake: 0.15, clatter: 0.45, whine: 0.12, level: 0.75,
    },
    bike: {         // a four-cylinder sports bike: high and buzzy
      cylinders: 4, harmonics: [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.34, 0.26, 0.2],
      sub: 0.2, cutoff: [900, 5200], intake: 0.32, clatter: 0, whine: 0, level: 0.5,
    },
  };

  const engineSoundOf = spec => ENGINE_SOUNDS[spec.id] || ENGINE_SOUNDS.car;

  // The firing pitch in Hz: how often a cylinder fires at these revs.
  const firingHz = (spec, rpm) => (rpm / 60) * (engineSoundOf(spec).cylinders / 2);

  // How the engine should sound right now. `load` is how hard it works, 0 to 1 (the gas
  // pedal as the engine gets it). A stalled engine is silent.
  function engineMix(spec, rpm, load, stalled) {
    const sound = engineSoundOf(spec);
    const revs = clamp((rpm - spec.idleRpm) / (spec.redlineRpm - spec.idleRpm), 0, 1);
    load = clamp(load, 0, 1);
    if (stalled || rpm <= 0) return { hz: firingHz(spec, spec.idleRpm) * 0.3, level: 0, cutoff: sound.cutoff[0], intake: 0, clatter: 0, whine: 0, whineHz: 0, revs: 0 };
    const [lo, hi] = sound.cutoff;
    return {
      hz: firingHz(spec, rpm),
      level: sound.level * (0.4 + 0.3 * revs + 0.3 * load),
      cutoff: lo + (hi - lo) * (0.35 * revs + 0.65 * revs * (0.4 + 0.6 * load)),
      intake: sound.intake * load * (0.3 + 0.7 * revs),
      clatter: sound.clatter * (0.5 + 0.5 * load) * (1 - 0.4 * revs),
      whine: sound.whine * load * revs,
      whineHz: 1500 + 2.4 * rpm,
      revs,
    };
  }

  // How loud the tyres squeal (0 to 1): sliding on the handbrake, running wide past the
  // grip, or braking hard. Nothing below walking pace.
  function skidLevel(car, { handbrake = false, brake = 0 } = {}) {
    const speed = Math.abs(car.speed);
    if (speed < 2) return 0;
    const fade = clamp((speed - 2) / 10, 0, 1);
    const slide = clamp(Math.abs(Math.sin(car.slip || 0)) * 3, 0, 1);
    const wide = car.sliding ? 0.45 : 0;
    const braking = brake > 0 && speed > 8 ? 0.12 * brake : 0;
    const handbrakeLock = handbrake ? 0.35 : 0;
    return clamp(Math.max(slide, wide, braking, handbrakeLock) * fade, 0, 1);
  }

  // Soft noise for anything that goes on for minutes (tyres, air): `length` samples, played
  // round and round. Plain random noise is as strong at 10,000 Hz as at 100 Hz and hisses like
  // an untuned radio. This is pink noise, which gets weaker the higher it goes, as a real road
  // or real wind does. The deepest part (below about 40 Hz) is taken out, because it can't be
  // heard and only shakes the speaker.
  function softNoise(length, sampleRate, random = Math.random) {
    const quarter = Math.floor(sampleRate / 4), blend = Math.min(quarter, Math.floor(length / 2));
    const all = new Float32Array(length + blend);
    const deep = 1 - Math.exp(-2 * Math.PI * 40 / sampleRate);
    let a = 0, b = 0, c = 0, low = 0;
    for (let i = -quarter; i < all.length; i++) {      // the first quarter second only settles it
      const white = random() * 2 - 1;
      a = 0.99765 * a + 0.0990460 * white;                    // Paul Kellet's pink noise filter
      b = 0.96300 * b + 0.2965164 * white;
      c = 0.57000 * c + 1.0526913 * white;
      const pink = a + b + c + 0.1848 * white;
      low += deep * (pink - low);
      if (i >= 0) all[i] = pink - low;
    }
    // What would have come after the end is blended into the start, so the loop has no click.
    const out = all.slice(0, length);
    for (let i = 0; i < blend; i++) {
      const t = i / blend;
      out[i] = all[i] * Math.sqrt(t) + all[length + i] * Math.sqrt(1 - t);
    }
    let sum = 0;
    for (let i = 0; i < length; i++) sum += out[i] * out[i];
    const scale = sum > 0 ? 0.25 / Math.sqrt(sum / length) : 0;
    for (let i = 0; i < length; i++) out[i] *= scale;
    return out;
  }

  // The rumble of the tyres on each surface, made from soft noise: loudness at `speed` m/s,
  // and the pitch (Hz) above which it is muffled. It stays deep, and quieter than the engine,
  // because it never stops while you drive. Gravel crunches higher, grass swishes.
  const SURFACE_SOUNDS = {
    road: { full: 45, level: 0.4, hz: 200, hzPerMs: 3 },
    dirt: { full: 18, level: 0.3, hz: 550, hzPerMs: 10 },
    grass: { full: 14, level: 0.3, hz: 350, hzPerMs: 6 },
  };
  function rollingMix(surface, speed) {
    const s = SURFACE_SOUNDS[surface] || SURFACE_SOUNDS.grass;
    speed = Math.abs(speed);
    return { level: s.level * clamp(speed / s.full, 0, 1), hz: s.hz + s.hzPerMs * speed };
  }

  // Rushing air, growing with the square of the speed; full at 180 km/h. Like the tyres it is
  // made from soft noise and muffled above `windHz`, so it is a low whoosh and not a hiss.
  const windLevel = speed => 0.3 * clamp((Math.abs(speed) / 50) ** 2, 0, 1);
  const windHz = speed => 400 + 6 * Math.min(Math.abs(speed), 60);

  // How loud a hit is (0 to 1) from how fast (m/s) things came together. Soft touches are silent.
  const impactLevel = speed => (speed < 0.6 ? 0 : clamp(0.15 + speed / 14, 0, 1));

  // Which hit sound each thing beside the road makes: rocks and houses are stone, street
  // lights, hangars and planes ring like a rail.
  const obstacleSound = item => (item.rock || item.house || item.airport === 'tower' ? 'stone' : item.pole || item.airport ? 'metal' : 'tree');

  // The background of each course.
  //   wind   : loudness of the wind in the trees or over the rocks, made from soft noise;
  //            windHz is the pitch above which it is muffled
  //   birds  : bird songs per 10 seconds; gulls: gull cries per 10 seconds
  //   waves  : loudness of the sea
  const AMBIENCES = {
    straight: { wind: 0.1, windHz: 500, birds: 0.8, gulls: 0, waves: 0 },
    semi: { wind: 0.12, windHz: 600, birds: 1.2, gulls: 0, waves: 0 },
    forest: { wind: 0.2, windHz: 900, birds: 2, gulls: 0, waves: 0 },
    ocean: { wind: 0.14, windHz: 450, birds: 0, gulls: 0.6, waves: 0.8 },
    mountain: { wind: 0.26, windHz: 350, birds: 0.3, gulls: 0, waves: 0 },
    country: { wind: 0.1, windHz: 550, birds: 1.2, gulls: 0, waves: 0 },
    runway: { wind: 0.16, windHz: 450, birds: 0.4, gulls: 0, waves: 0 },
  };
  const ambienceOf = courseId => AMBIENCES[courseId] || AMBIENCES.semi;

  // Where a sound is, from the driver's seat: pan from -1 (left) to 1 (right), and its distance.
  // x is left and z is forward when the heading is 0.
  function placeSound(listener, x, z) {
    const dx = x - listener.x, dz = z - listener.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) return { pan: 0, distance: 0 };
    const fx = Math.sin(listener.heading), fz = Math.cos(listener.heading);
    const right = (dx * -fz + dz * fx) / distance;
    return { pan: clamp(right, -1, 1), distance };
  }

  // How much higher a moving sound is heard (the rise and fall as a vehicle passes):
  // above 1 while it comes closer, below 1 as it goes away.
  function dopplerFactor(listener, listenerVelocity, source, sourceVelocity) {
    const dx = source.x - listener.x, dz = source.z - listener.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return 1;
    const ux = dx / d, uz = dz / d;      // from the listener to the source
    const approach = -((sourceVelocity.x - listenerVelocity.x) * ux + (sourceVelocity.z - listenerVelocity.z) * uz);
    return clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND - clamp(approach, -100, 100)), 0.7, 1.4);
  }

  // How loud something is at a distance, 1 when close.
  const distanceGain = (distance, near = 6) => clamp(near / Math.max(distance, near), 0, 1);

  // The `count` nearest bodies within `range` metres of (x, z), nearest first.
  function nearest(bodies, x, z, count, range) {
    return bodies
      .map(b => ({ b, d: Math.hypot(b.x - x, b.z - z) }))
      .filter(e => e.d <= range)
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map(e => e.b);
  }

  // Which vehicles in the traffic are heard, { body, level (0 to 1) }: the `count` nearest. When
  // there are more, each is quieter by what the next one would have been, so a vehicle fades
  // out as another gets as near as it is, and none is cut off while you can still hear it.
  function heardOf(bodies, x, z, count, range) {
    const near = nearest(bodies, x, z, count + 1, range), gainOf = b => distanceGain(Math.hypot(b.x - x, b.z - z));
    const next = near.length > count ? gainOf(near[count]) : 0;
    return near.slice(0, count).map(body => ({ body, level: Math.max(0, gainOf(body) - next) }));
  }

  // Revs for a vehicle in the traffic, only for its sound: rising with its speed.
  function trafficRpm(vehicle) {
    const spec = vehicle.spec;
    const share = clamp(Math.abs(vehicle.speed) / (spec.id === 'bus' || spec.id === 'truck' ? 22 : 35), 0, 1);
    return spec.idleRpm + (spec.redlineRpm - spec.idleRpm) * (0.2 + 0.4 * share);
  }

  // The volume setting, kept in the browser between visits when it lets us.
  const STORAGE_KEY = 'endlessDrive.sound';
  const DEFAULT_VOLUME = 0.7;
  const VOLUME_STEP = 0.1;

  class SoundSettings {
    constructor(storage = null) {
      this.storage = storage;
      this.volume = DEFAULT_VOLUME;
      this.muted = false;
      try {
        const saved = storage && JSON.parse(storage.getItem(STORAGE_KEY));
        if (saved && Number.isFinite(saved.volume)) this.volume = clamp(saved.volume, 0, 1);
        if (saved && typeof saved.muted === 'boolean') this.muted = saved.muted;
      } catch (err) { /* nothing saved, or the browser won't let us read it */ }
    }

    // 0 to 1. Changing the volume turns the sound back on.
    setVolume(volume) {
      this.volume = Math.round(clamp(volume, 0, 1) * 100) / 100;
      this.muted = false;
      this.save();
    }

    // direction +1 louder, -1 quieter, by a tenth.
    step(direction) { this.setVolume(this.volume + direction * VOLUME_STEP); }

    toggleMute() {
      this.muted = !this.muted;
      this.save();
    }

    get silent() { return this.muted || this.volume === 0; }

    // The volume to play at: the square of the setting, because ears hear loudness that way.
    get output() { return this.muted ? 0 : this.volume * this.volume; }

    get percent() { return Math.round(this.volume * 100); }

    save() {
      try {
        if (this.storage) this.storage.setItem(STORAGE_KEY, JSON.stringify({ volume: this.volume, muted: this.muted }));
      } catch (err) { /* the browser won't let us keep it; it still works until the page closes */ }
    }
  }

  Object.assign(ED, {
    ENGINE_SOUNDS, engineSoundOf, firingHz, engineMix, skidLevel, softNoise, SURFACE_SOUNDS, rollingMix, windLevel, windHz,
    impactLevel, obstacleSound, AMBIENCES, ambienceOf, placeSound, dopplerFactor, distanceGain, nearest, heardOf, trafficRpm,
    SoundSettings, SOUND_STORAGE_KEY: STORAGE_KEY, DEFAULT_VOLUME,
  });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
