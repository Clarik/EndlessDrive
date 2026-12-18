// A stand-in for the browser's AudioContext, so the sound code can run in Node. It makes
// no sound; it records what was built and set, and fails the way a browser would (or
// louder) on mistakes: a value that is not a number, a ramp to zero, starting twice.
class FakeParam {
  constructor(value = 0) { this.value = value; this.events = []; }
  check(value, time) {
    if (!Number.isFinite(value)) throw new Error(`audio value is not a number: ${value}`);
    if (!Number.isFinite(time) || time < 0) throw new Error(`bad audio time: ${time}`);
  }
  setValueAtTime(v, t) { this.check(v, t); this.value = v; this.events.push(['set', v, t]); return this; }
  setTargetAtTime(v, t, c) {
    this.check(v, t);
    if (!(c > 0)) throw new Error('time constant must be above 0');
    this.value = v; this.events.push(['target', v, t]); return this;
  }
  linearRampToValueAtTime(v, t) { this.check(v, t); this.value = v; this.events.push(['linear', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) {
    this.check(v, t);
    if (!(v > 0)) throw new RangeError('exponential ramp needs a value above 0');
    this.value = v; this.events.push(['exp', v, t]); return this;
  }
  cancelScheduledValues(t) { this.check(0, t); this.events.push(['cancel', 0, t]); return this; }
}

class FakeNode {
  constructor(ctx, kind, params = {}) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
    for (const [name, value] of Object.entries(params)) this[name] = new FakeParam(value);
    ctx.nodes.push(this);
  }
  connect(target) {
    if (!(target instanceof FakeNode || target instanceof FakeParam)) throw new Error('connect to something that is not audio');
    this.outputs.push(target);
    return target;
  }
  disconnect() { this.outputs = []; }
}

class FakeSource extends FakeNode {
  start(when = 0) {
    if (this.started) throw new Error('a source can only be started once');
    if (!Number.isFinite(when)) throw new Error('bad start time');
    this.started = true;
    this.ctx.live.add(this);
  }
  stop(when = 0) {
    if (!this.started) throw new Error('stopped before it was started');
    if (!Number.isFinite(when)) throw new Error('bad stop time');
    this.stopAt = when;
  }
}

class FakeAudioContext {
  constructor() {
    this.nodes = [];
    this.live = new Set();
    this.currentTime = 0;
    this.sampleRate = 8000;          // small, so tests stay quick
    this.state = 'running';
    this.destination = new FakeNode(this, 'destination');
    FakeAudioContext.made.push(this);
  }
  createGain() { return new FakeNode(this, 'gain', { gain: 1 }); }
  createBiquadFilter() { return Object.assign(new FakeNode(this, 'filter', { frequency: 350, Q: 1, gain: 0 }), { type: 'lowpass' }); }
  createStereoPanner() {
    const node = new FakeNode(this, 'panner', { pan: 0 });
    const check = node.pan.check.bind(node.pan);
    node.pan.check = (v, t) => { check(v, t); if (v < -1 || v > 1) throw new Error('pan outside -1..1'); };
    return node;
  }
  createDynamicsCompressor() {
    return new FakeNode(this, 'compressor', { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 });
  }
  createOscillator() { return Object.assign(new FakeSource(this, 'oscillator', { frequency: 440, detune: 0 }), { type: 'sine', setPeriodicWave(w) { this.wave = w; } }); }
  createBufferSource() { return Object.assign(new FakeSource(this, 'buffer', { playbackRate: 1 }), { buffer: null, loop: false }); }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate, duration: length / sampleRate, getChannelData: c => data[c] };
  }
  createPeriodicWave(real, imag) {
    if (real.length !== imag.length || real.length < 2) throw new Error('bad periodic wave');
    return { real, imag };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }

  // Moves time on, and forgets sources that have stopped by then.
  advance(seconds) {
    this.currentTime += seconds;
    for (const s of this.live) if (s.stopAt !== undefined && s.stopAt <= this.currentTime) this.live.delete(s);
  }
  count(kind) { return this.nodes.filter(n => n.kind === kind).length; }
}
FakeAudioContext.made = [];

// Storage that keeps values in memory, like localStorage.
class FakeStorage {
  constructor() { this.items = {}; }
  getItem(key) { return key in this.items ? this.items[key] : null; }
  setItem(key, value) { this.items[key] = String(value); }
}

module.exports = { FakeAudioContext, FakeParam, FakeStorage };
