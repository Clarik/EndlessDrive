// The game's sound, made on the fly with the Web Audio API: no sound files, so the page
// still works when opened straight from disk. sound.js holds the numbers; this file
// builds the sounds from them.
//
//   Engine   : follows the revs, the gas pedal and the gear, with a voice for each vehicle.
//   Tyres    : rumble on each surface, squeal when sliding, scrape along a fence.
//   Hits     : trees, rocks, fences and guardrails, and other vehicles, louder the harder the hit.
//   Around   : wind at speed, and each course's own background (birds, wind, the sea,
//              gulls), plus the engines of the traffic going by.
//
// Browsers only allow sound after the player clicks or presses a key, so nothing is made
// until start() is called from one of those.
(function (ED) {
  'use strict';

  const NOISE_SECONDS = 8;         // long enough that nobody hears it come round again
  const SMOOTH = 0.03;            // seconds for a sound to follow a change
  const TRAFFIC_VOICES = 4;       // the nearest vehicles in the traffic that are heard
  const TRAFFIC_RANGE = 150;      // metres
  const HIT_GAP = 0.15;           // seconds between two hit sounds of the same kind
  const SCRAPE_HOLD = 0.25;       // seconds a scrape goes on after the last touch (a car rubbing
                                  // a fence only touches it every few frames)

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  function makeNoise(ctx) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // Soft noise, different in each ear, so it is around you and not in the middle of your head:
  // the right ear hears what the left one hears half a loop later (making it twice would hold
  // up the first click).
  function makeSoftNoise(ctx) {
    const length = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const noise = ED.softNoise(length, ctx.sampleRate), half = Math.floor(length / 2);
    buffer.getChannelData(0).set(noise);
    buffer.getChannelData(1).set(noise.subarray(half));
    buffer.getChannelData(1).set(noise.subarray(0, half), length - half);
    return buffer;
  }

  function startNoise(ctx, buffer) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start(0, Math.random() * NOISE_SECONDS);
    return source;
  }

  function filter(ctx, type, frequency, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  function gain(ctx, value = 0) {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  }

  // Moves an audio setting smoothly to a new value.
  const glide = (param, value, now, time = SMOOTH) => param.setTargetAtTime(value, now, time);

  // Joins nodes one after another; returns the last.
  function chain(...nodes) {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }

  // A loop of noise through a filter: tyre rumble, wind, squeal, scrape.
  class NoiseVoice {
    constructor(ctx, noise, out, type, frequency, q) {
      this.source = startNoise(ctx, noise);
      this.filter = filter(ctx, type, frequency, q);
      this.gain = gain(ctx);
      chain(this.source, this.filter, this.gain, out);
    }
    set(now, level, frequency, q) {
      glide(this.gain.gain, level, now, 0.06);
      if (frequency !== undefined) glide(this.filter.frequency, frequency, now, 0.08);
      if (q !== undefined) glide(this.filter.Q, q, now, 0.08);
    }
    stop(now) {
      glide(this.gain.gain, 0, now, 0.05);
      this.source.stop(now + 0.4);
    }
  }

  // The player's engine, built for one vehicle.
  class EngineVoice {
    constructor(ctx, noise, out, spec) {
      const sound = ED.engineSoundOf(spec);
      this.spec = spec;
      this.out = gain(ctx);
      this.out.connect(out);
      this.tone = filter(ctx, 'lowpass', sound.cutoff[0], 1.2);
      this.tone.connect(this.out);

      // The firing pitch with its overtones, and a rumble at half of it.
      const real = new Float32Array([0, ...sound.harmonics]);
      const wave = ctx.createPeriodicWave(real, new Float32Array(real.length));
      this.main = ctx.createOscillator();
      this.main.setPeriodicWave(wave);
      this.sub = ctx.createOscillator();
      this.sub.type = 'triangle';
      // A second, slightly detuned voice makes it rough rather than a clean tone.
      this.rough = ctx.createOscillator();
      this.rough.setPeriodicWave(wave);
      this.rough.detune.value = 18;
      this.subGain = gain(ctx, sound.sub);
      chain(this.main, this.tone);
      chain(this.rough, gain(ctx, 0.35), this.tone);
      chain(this.sub, this.subGain, this.tone);

      // Air and exhaust hiss under load.
      this.intake = new NoiseVoice(ctx, noise, this.out, 'bandpass', 600, 0.8);
      // Diesel knock: noise that pulses with each firing.
      this.clatter = null;
      if (sound.clatter > 0) {
        this.clatterSource = startNoise(ctx, noise);
        this.clatterGain = gain(ctx);
        this.pulse = ctx.createOscillator();
        this.pulseDepth = gain(ctx);
        chain(this.pulse, this.pulseDepth, this.clatterGain.gain);
        chain(this.clatterSource, filter(ctx, 'bandpass', 2200, 1.1), this.clatterGain, this.out);
        this.pulse.start();
        this.clatter = true;
      }
      // Turbo whistle.
      this.whine = null;
      if (sound.whine > 0) {
        this.whine = ctx.createOscillator();
        this.whineGain = gain(ctx);
        chain(this.whine, this.whineGain, this.out);
        this.whine.start();
      }
      for (const o of [this.main, this.sub, this.rough]) o.start();
      this.wasStalled = false;
    }

    update(now, mix, stalled) {
      if (stalled && !this.wasStalled) {
        // The engine dies: its note falls away and fades out.
        for (const o of [this.main, this.rough]) glide(o.frequency, mix.hz, now, 0.15);
        glide(this.sub.frequency, mix.hz / 2, now, 0.15);
        glide(this.out.gain, 0, now, 0.12);
      }
      this.wasStalled = stalled;
      if (stalled) return;
      for (const o of [this.main, this.rough]) glide(o.frequency, mix.hz, now);
      glide(this.sub.frequency, mix.hz / 2, now);
      glide(this.out.gain, mix.level, now, 0.05);
      glide(this.tone.frequency, mix.cutoff, now, 0.05);
      this.intake.set(now, mix.intake, 400 + 1800 * mix.revs);
      if (this.clatter) {
        glide(this.pulse.frequency, mix.hz, now);
        glide(this.clatterGain.gain, mix.clatter / 2, now, 0.05);
        glide(this.pulseDepth.gain, mix.clatter / 2, now, 0.05);
      }
      if (this.whine) {
        glide(this.whine.frequency, mix.whineHz, now, 0.25);
        glide(this.whineGain.gain, mix.whine, now, 0.2);
      }
    }

    stop(now) {
      glide(this.out.gain, 0, now, 0.05);
      const end = now + 0.4;
      for (const o of [this.main, this.sub, this.rough]) o.stop(end);
      this.intake.stop(now);
      if (this.clatter) { this.pulse.stop(end); this.clatterSource.stop(end); }
      if (this.whine) this.whine.stop(end);
    }
  }

  // One vehicle in the traffic: its engine, moved left or right and up or down in pitch as it passes.
  class TrafficVoice {
    constructor(ctx, softNoise, out) {
      this.vehicle = null;
      this.pan = ctx.createStereoPanner();
      this.pan.connect(out);
      this.gain = gain(ctx);
      // It comes from one spot, so both ears of the tyre noise become one before it is placed
      // (the browser would also play a two-ear sound louder on one side).
      this.gain.channelCount = 1;
      this.gain.channelCountMode = 'explicit';
      this.gain.connect(this.pan);
      this.tone = filter(ctx, 'lowpass', 700, 1);
      this.tone.connect(this.gain);
      this.osc = ctx.createOscillator();
      this.osc.type = 'sawtooth';
      this.osc.connect(this.tone);
      this.tyres = new NoiseVoice(ctx, softNoise, this.gain, 'lowpass', 400, 0);
      this.osc.start();
    }
  }

  class GameSound {
    // settings: a SoundSettings. AudioContextClass: the browser's, or a stand-in for tests.
    constructor({ settings, AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext } = {}) {
      this.settings = settings || new ED.SoundSettings();
      this.AudioContextClass = AudioContextClass;
      this.ctx = null;
      this.hidden = false;
      this.lastHit = {};
      this.scrapeFor = 0;
      this.lastGear = null;
      this.vehicleId = null;
      this.courseId = null;
    }

    get started() { return Boolean(this.ctx); }

    // Call from a click or key press: browsers only let sound start from one.
    start() {
      if (!this.AudioContextClass) return;
      if (!this.ctx) {
        try { this.build(); } catch (err) { this.ctx = null; return; }
      }
      if (this.ctx.state === 'suspended' && !this.hidden) this.ctx.resume();
    }

    build() {
      const ctx = this.ctx = new this.AudioContextClass();
      this.noise = makeNoise(ctx);
      this.softNoise = makeSoftNoise(ctx);
      // Volume, then a limiter so a big crash over a loud engine doesn't crackle.
      this.master = gain(ctx, this.settings.output);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.ratio.value = 8;
      chain(this.master, limiter, ctx.destination);
      this.engineBus = gain(ctx, 0.8);
      this.effectsBus = gain(ctx, 0.9);
      this.aroundBus = gain(ctx, 0.7);
      for (const bus of [this.engineBus, this.effectsBus, this.aroundBus]) bus.connect(this.master);

      this.engine = null;
      this.rolling = new NoiseVoice(ctx, this.softNoise, this.effectsBus, 'lowpass', 200, 0);
      this.rushingAir = new NoiseVoice(ctx, this.softNoise, this.effectsBus, 'lowpass', 400, 0);
      this.squeal = new NoiseVoice(ctx, this.noise, this.effectsBus, 'bandpass', 1100, 4);
      this.scrape = new NoiseVoice(ctx, this.noise, this.effectsBus, 'bandpass', 2600, 2.5);

      // Wind in the trees or over the rocks, rising and falling in slow gusts.
      this.wind = new NoiseVoice(ctx, this.softNoise, this.aroundBus, 'lowpass', 500, 0);
      this.gusts = gain(ctx);
      this.wind.gain.disconnect();
      chain(this.wind.gain, this.gusts, this.aroundBus);
      // Two slow swings at rates that never line up, so the gusts never repeat.
      this.gustDepths = [[0.05, 0.5], [0.13, 0.3]].map(([hz, share]) => {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = hz;
        const depth = gain(ctx);
        chain(lfo, depth, this.gusts.gain);
        lfo.start();
        return { depth, share };
      });
      // The sea: noise that swells with each wave, coming from the sea's side.
      this.seaPan = ctx.createStereoPanner();
      this.seaPan.connect(this.aroundBus);
      this.sea = new NoiseVoice(ctx, this.noise, this.seaPan, 'lowpass', 400, 0.5);
      this.nextWave = 0;
      this.nextBird = 0;
      this.nextGull = 0;

      this.trafficVoices = [];
      for (let i = 0; i < TRAFFIC_VOICES; i++) this.trafficVoices.push(new TrafficVoice(ctx, this.softNoise, this.aroundBus));
    }

    // Applies the volume setting; call after changing it.
    applySettings() {
      if (this.ctx) glide(this.master.gain, this.settings.output, this.ctx.currentTime, 0.05);
    }

    // The tab is hidden or shown again: no sound while nobody can see the game.
    setHidden(hidden) {
      this.hidden = hidden;
      if (!this.ctx) return;
      if (hidden && this.ctx.state === 'running') this.ctx.suspend();
      if (!hidden && this.ctx.state === 'suspended') this.ctx.resume();
    }

    // Called every frame.
    //   car, track, traffic : the game's own
    //   throttle            : the gas the engine gets (after the gearbox)
    //   brake, handbrake    : the pedals
    //   surface             : what the tyres are on
    update(dt, { car, track, traffic = null, throttle = 0, brake = 0, handbrake = false, surface = 'road' }) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;

      if (car.spec.id !== this.vehicleId) {
        if (this.engine) this.engine.stop(now);
        this.engine = new EngineVoice(this.ctx, this.noise, this.engineBus, car.spec);
        this.vehicleId = car.spec.id;
        this.lastGear = car.gear;
      }
      this.engine.update(now, ED.engineMix(car.spec, car.rpm, throttle, car.stalled), car.stalled);
      if (car.gear !== this.lastGear) {
        if (this.lastGear !== null) this.gearClunk(now, car.spec);
        this.lastGear = car.gear;
      }

      const speed = Math.abs(car.speed);
      const rolling = ED.rollingMix(surface, speed);
      this.rolling.set(now, rolling.level, rolling.hz);
      this.rushingAir.set(now, ED.windLevel(speed), ED.windHz(speed));
      const skid = ED.skidLevel(car, { handbrake, brake });
      this.squeal.set(now, skid * 0.35, surface === 'road' ? 1100 + speed * 6 : 500, surface === 'road' ? 4 : 1);
      this.scrapeFor = car.touchingFence ? SCRAPE_HOLD : Math.max(0, this.scrapeFor - dt);
      this.scrape.set(now, this.scrapeFor > 0 && speed > 0.5 ? clamp(speed / 15, 0.08, 0.5) : 0, 2200 + speed * 30);

      this.updateAround(now, car, track);
      this.updateTraffic(now, car, traffic);
    }

    updateAround(now, car, track) {
      const around = ED.ambienceOf(track.courseId);
      if (track.courseId !== this.courseId) {
        this.courseId = track.courseId;
        this.wind.set(now, 1, around.windHz);
        glide(this.gusts.gain, around.wind, now, 0.8);
        for (const { depth, share } of this.gustDepths) glide(depth.gain, around.wind * share, now, 0.8);
        this.nextWave = now + 0.5;
        this.nextBird = now + rand(0.5, 3);
        this.nextGull = now + rand(1, 5);
        if (!around.waves) this.sea.set(now, 0);
      }
      if (around.waves) {
        // The sea is on one side of the road; hear it from that side.
        const side = track.coast ? track.coast.side : 1;
        const seaSide = ED.placeSound(car, car.x + side * 50, car.z);
        glide(this.seaPan.pan, seaSide.pan * 0.6, now, 0.3);
        if (now >= this.nextWave) {
          const rise = rand(1.5, 2.6), fall = rand(2.5, 4), peak = around.waves * rand(0.55, 1);
          const level = this.sea.gain.gain, tone = this.sea.filter.frequency;
          level.cancelScheduledValues(now);
          tone.cancelScheduledValues(now);
          level.setValueAtTime(around.waves * 0.15, now);
          level.linearRampToValueAtTime(peak, now + rise);
          level.linearRampToValueAtTime(around.waves * 0.15, now + rise + fall);
          tone.setValueAtTime(350, now);
          tone.linearRampToValueAtTime(rand(1400, 2200), now + rise);
          tone.linearRampToValueAtTime(350, now + rise + fall);
          this.nextWave = now + (rise + fall) * rand(0.7, 0.95);
        }
      }
      if (around.birds && now >= this.nextBird) {
        this.birdSong(now, rand(-0.8, 0.8));
        this.nextBird = now + rand(0.4, 1.6) * 10 / around.birds;
      }
      if (around.gulls && now >= this.nextGull) {
        this.gullCry(now, rand(-0.7, 0.7));
        this.nextGull = now + rand(0.4, 1.6) * 10 / around.gulls;
      }
    }

    updateTraffic(now, car, traffic) {
      const levels = new Map(traffic ? ED.heardOf(traffic.vehicles, car.x, car.z, TRAFFIC_VOICES, TRAFFIC_RANGE).map(h => [h.body, h.level]) : []);
      for (const voice of this.trafficVoices) {
        if (voice.vehicle && !levels.has(voice.vehicle)) {
          voice.vehicle = null;
          glide(voice.gain.gain, 0, now, 0.15);
        }
      }
      for (const vehicle of levels.keys()) {
        if (this.trafficVoices.some(v => v.vehicle === vehicle)) continue;
        const free = this.trafficVoices.find(v => !v.vehicle);
        if (free) free.vehicle = vehicle;
      }
      const travel = car.heading + (car.slip || 0);
      const carVelocity = { x: Math.sin(travel) * car.speed, z: Math.cos(travel) * car.speed };
      for (const voice of this.trafficVoices) {
        const v = voice.vehicle;
        if (!v) continue;
        const where = ED.placeSound(car, v.x, v.z);
        const vTravel = v.heading + (v.slip || 0);
        const velocity = { x: Math.sin(vTravel) * v.speed, z: Math.cos(vTravel) * v.speed };
        const pitch = ED.dopplerFactor(car, carVelocity, v, velocity);
        const big = v.spec.id === 'bus' || v.spec.id === 'truck';
        glide(voice.osc.frequency, ED.firingHz(v.spec, ED.trafficRpm(v)) * pitch, now, 0.05);
        glide(voice.tone.frequency, big ? 450 : v.spec.id === 'bike' ? 1600 : 800, now, 0.1);
        glide(voice.gain.gain, (big ? 0.45 : 0.3) * levels.get(v), now, 0.08);
        glide(voice.pan.pan, where.pan, now, 0.05);
        const tyres = ED.rollingMix('road', v.speed);
        voice.tyres.set(now, tyres.level, 2 * tyres.hz * pitch);      // brighter than your own: heard from outside
      }
    }

    // A hit: kind is 'tree', 'stone' (rocks, houses), 'metal' (fence, guardrail, street
    // lights) or 'vehicle'; speed is how fast
    // (m/s) they came together.
    hit(kind, speed) {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const level = ED.impactLevel(speed);
      const now = this.ctx.currentTime;
      if (level <= 0 || now - (this.lastHit[kind] ?? -1) < HIT_GAP) return;
      this.lastHit[kind] = now;
      this.thump(now, level, kind === 'tree' ? 110 : 90);
      if (kind === 'tree') {
        this.burst(now, 'bandpass', 1800, 1, level * 0.6, 0.12);     // wood cracks
        this.burst(now + 0.03, 'highpass', 3500, 0.7, level * 0.25, 0.6);   // leaves shake
      } else if (kind === 'stone') {
        this.burst(now, 'lowpass', 900, 0.8, level * 0.8, 0.18);     // a dull crunch ...
        this.burst(now + 0.04, 'bandpass', 2600, 1.2, level * 0.2, 0.3);   // ... and bits falling
      } else if (kind === 'metal') {
        this.burst(now, 'lowpass', 2500, 0.7, level * 0.5, 0.2);
        this.ring(now, level * 0.25, [420, 1130, 2210], 0.8);
      } else {
        this.burst(now, 'bandpass', 1000, 0.8, level * 0.7, 0.25);    // crumpling panels
        this.ring(now, level * 0.12, [310, 870], 0.4);
      }
    }

    // --- one-off sounds ---

    // A noise burst through a filter, fading over `decay` seconds.
    burst(at, type, frequency, q, level, decay) {
      const ctx = this.ctx;
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      const g = gain(ctx);
      chain(source, filter(ctx, type, frequency, q), g, this.effectsBus);
      g.gain.setValueAtTime(level, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      source.start(at, Math.random() * (NOISE_SECONDS - 1));
      source.stop(at + decay + 0.05);
    }

    // A note that slides from `from` to `to` Hz and fades out.
    note(at, { from, to, level, length, type = 'sine', out = this.effectsBus, pan = 0, attack = 0.005 }) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = type;
      const g = gain(ctx);
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      chain(osc, g, panner, out);
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + length);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(level, at + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.start(at);
      osc.stop(at + length + 0.05);
      return osc;
    }

    thump(at, level, hz) { this.note(at, { from: hz, to: hz * 0.4, level: level * 0.9, length: 0.3 }); }

    // Metal ringing: a few notes that don't fit together, like a struck rail.
    ring(at, level, partials, length) {
      partials.forEach((hz, i) => this.note(at, { from: hz, to: hz * 0.98, level: level / (i + 1), length: length / (1 + i * 0.4) }));
    }

    gearClunk(at, spec) {
      const big = spec.id === 'bus' || spec.id === 'truck';
      this.burst(at, 'lowpass', big ? 400 : 700, 1, 0.18, 0.06);
      this.note(at, { from: big ? 70 : 110, to: big ? 50 : 80, level: 0.15, length: 0.06 });
    }

    // A bird: a few quick chirps, each a little slide of a high note.
    birdSong(at, pan) {
      const base = rand(2400, 4600), chirps = 2 + Math.floor(Math.random() * 5);
      const up = Math.random() < 0.5;
      const level = rand(0.04, 0.09);
      let t = at;
      for (let i = 0; i < chirps; i++) {
        const length = rand(0.05, 0.12);
        const from = base * rand(0.9, 1.1);
        this.note(t, { from, to: from * (up ? rand(1.15, 1.4) : rand(0.7, 0.85)), level, length, out: this.aroundBus, pan, attack: 0.01 });
        t += length + rand(0.03, 0.1);
      }
    }

    // A gull: two or three falling, slightly rough cries.
    gullCry(at, pan) {
      const cries = 2 + Math.floor(Math.random() * 2);
      let t = at;
      for (let i = 0; i < cries; i++) {
        const length = rand(0.25, 0.4);
        this.note(t, { from: rand(1300, 1600), to: rand(800, 950), level: 0.05, length, type: 'sawtooth', out: this.aroundBus, pan, attack: 0.03 });
        t += length + rand(0.08, 0.2);
      }
    }
  }

  ED.GameSound = GameSound;
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
