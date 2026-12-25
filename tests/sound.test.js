// The numbers behind the sound (sound.js): engines, tyres, hits, backgrounds, volume.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');
const { FakeStorage } = require('./fakeAudio');

const V = ED.VEHICLES;

test('every vehicle has an engine sound of its own', () => {
  for (const id of ED.VEHICLE_ORDER) assert.strictEqual(ED.engineSoundOf(V[id]), ED.ENGINE_SOUNDS[id], id);
});

test('the engine note rises with the revs, and gets louder and brighter with the gas', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const spec = V[id];
    const idle = ED.engineMix(spec, spec.idleRpm, 0, false);
    const high = ED.engineMix(spec, spec.redlineRpm * 0.9, 0, false);
    const highGas = ED.engineMix(spec, spec.redlineRpm * 0.9, 1, false);
    assert.ok(high.hz > idle.hz * 2, `${id}: pitch rises with revs`);
    assert.ok(highGas.level > high.level, `${id}: louder on the gas`);
    assert.ok(highGas.cutoff > high.cutoff, `${id}: brighter on the gas`);
    assert.ok(highGas.intake > high.intake, `${id}: more hiss on the gas`);
    for (const mix of [idle, high, highGas]) {
      for (const [k, v] of Object.entries(mix)) assert.ok(Number.isFinite(v), `${id} ${k}`);
      assert.ok(mix.level <= 1 && mix.level > 0);
    }
  }
});

test('the bike sounds highest and the truck and bus lowest', () => {
  const pitchAt = (id, share) => ED.firingHz(V[id], V[id].idleRpm + share * (V[id].redlineRpm - V[id].idleRpm));
  for (const share of [0.5, 1]) {
    for (const id of ['car', 'suv', 'bus', 'truck']) assert.ok(pitchAt('bike', share) > pitchAt(id, share), `bike above ${id} at ${share}`);
    assert.ok(pitchAt('car', share) > pitchAt('truck', share), `car above truck at ${share}`);
    assert.ok(pitchAt('car', share) > pitchAt('bus', share), `car above bus at ${share}`);
  }
  assert.ok(ED.ENGINE_SOUNDS.truck.cutoff[1] < ED.ENGINE_SOUNDS.car.cutoff[1], 'the truck is more muffled');
  assert.ok(ED.ENGINE_SOUNDS.truck.clatter > 0 && ED.ENGINE_SOUNDS.bus.clatter > 0, 'the diesels knock');
  assert.strictEqual(ED.ENGINE_SOUNDS.car.clatter, 0);
});

test('a stalled engine is silent', () => {
  const mix = ED.engineMix(V.car, 0, 1, true);
  assert.strictEqual(mix.level, 0);
  assert.strictEqual(mix.intake, 0);
  assert.ok(mix.hz > 0, 'its note has somewhere to fall to');
});

test('the tyres squeal on a handbrake slide or past the grip, not when driving straight', () => {
  const car = { speed: 20, slip: 0, sliding: false };
  assert.strictEqual(ED.skidLevel(car), 0);
  assert.ok(ED.skidLevel({ ...car, slip: 0.4 }, { handbrake: true }) > 0.9, 'a sideways slide squeals loudly');
  assert.ok(ED.skidLevel({ ...car, sliding: true }) > 0.3, 'running wide squeals');
  assert.ok(ED.skidLevel(car, { brake: 1 }) > 0 && ED.skidLevel(car, { brake: 1 }) < 0.2, 'hard braking chirps a little');
  assert.strictEqual(ED.skidLevel({ speed: 1, slip: 0.5, sliding: true }, { handbrake: true }), 0, 'nothing at walking pace');
  assert.ok(ED.skidLevel({ ...car, speed: -20, slip: 0.4 }) > 0.9, 'also when reversing');
});

test('the tyres rumble louder with speed, and differently on each surface', () => {
  for (const surface of ['road', 'dirt', 'grass']) {
    assert.strictEqual(ED.rollingMix(surface, 0).level, 0, surface);
    assert.ok(ED.rollingMix(surface, 10).level > ED.rollingMix(surface, 2).level, surface);
  }
  assert.ok(ED.rollingMix('dirt', 10).hz > ED.rollingMix('road', 10).hz, 'gravel crunches higher');
  assert.ok(ED.rollingMix('dirt', 10).level > ED.rollingMix('road', 10).level, 'gravel is louder');
});

test('soft noise is deep instead of hissing, and always equally loud', () => {
  const RATE = 44100, random = ED.mulberry32(1);
  // How strong the quick wobbles (the hiss) are against the whole: 2 for plain random noise.
  const hiss = x => {
    let quick = 0, all = 0;
    for (let i = 1; i < x.length; i++) { quick += (x[i] - x[i - 1]) ** 2; all += x[i] ** 2; }
    return quick / all;
  };
  assert.ok(hiss(Float32Array.from({ length: RATE }, () => random() * 2 - 1)) > 1.9);
  for (let n = 0; n < 5; n++) {
    const x = ED.softNoise(RATE, RATE, random);
    assert.strictEqual(x.length, RATE);
    assert.ok(hiss(x) < 0.8, `hiss ${hiss(x)}`);
    assert.ok(Math.abs(Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / RATE) - 0.25) < 1e-3);
  }
});

test('soft noise joins up with its own start without a click', () => {
  // Made from a slow wave instead of random numbers, so that any jump stands out.
  for (const length of [44100, 40000, 30011]) {
    let n = 0;
    const x = ED.softNoise(length, 44100, () => 0.5 + 0.5 * Math.sin(n++ * 0.01));
    let step = 0;
    for (let i = 1; i < length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
    assert.ok(Math.abs(x[0] - x[length - 1]) <= step, `jump ${x[0] - x[length - 1]}, ordinary step ${step}`);
  }
});

test('the tyres rumble low on the road at any speed, and never hiss', () => {
  for (const speed of [5, 15, 30, 45, 60]) {
    assert.ok(ED.rollingMix('road', speed).hz < 500, `road at ${speed} m/s`);
    for (const surface of ['dirt', 'grass']) assert.ok(ED.rollingMix(surface, speed).hz < 1300, `${surface} at ${speed} m/s`);
  }
});

test('wind grows with speed and hits with how hard they are', () => {
  assert.strictEqual(ED.windLevel(0), 0);
  assert.ok(ED.windLevel(40) > 4 * ED.windLevel(10));
  assert.ok(ED.windLevel(100) <= 0.35);
  for (const speed of [0, 28, 60, 100]) assert.ok(ED.windHz(speed) >= 400 && ED.windHz(speed) < 1000, 'a low whoosh, not a hiss');
  assert.strictEqual(ED.impactLevel(0.3), 0, 'a soft touch is silent');
  assert.ok(ED.impactLevel(10) > ED.impactLevel(3));
  assert.strictEqual(ED.impactLevel(100), 1);
});

test('every course has a background, and only the ocean has waves and gulls', () => {
  for (const id of ED.COURSE_ORDER) {
    const a = ED.ambienceOf(id);
    assert.ok(a.wind > 0, id);
    assert.strictEqual(a.waves > 0, id === 'ocean', id);
    assert.strictEqual(a.gulls > 0, id === 'ocean', id);
    if (id !== 'ocean') assert.ok(a.birds > 0, `${id} has birds`);
  }
  assert.ok(ED.ambienceOf('forest').birds > ED.ambienceOf('straight').birds, 'the forest is full of birds');
  assert.ok(ED.ambienceOf('mountain').wind > ED.ambienceOf('country').wind, 'the mountain is windier');
});

test('sounds to the left pan left and to the right pan right, whichever way the car faces', () => {
  for (const heading of [0, 1, -2, 3]) {
    const me = { x: 5, z: -3, heading };
    const fx = Math.sin(heading), fz = Math.cos(heading);
    // x is left when the heading is 0, so the left of the car is (fz, -fx).
    const left = ED.placeSound(me, me.x + fz * 10, me.z - fx * 10);
    const right = ED.placeSound(me, me.x - fz * 10, me.z + fx * 10);
    const ahead = ED.placeSound(me, me.x + fx * 10, me.z + fz * 10);
    assert.ok(left.pan < -0.99, `left at ${heading}`);
    assert.ok(right.pan > 0.99, `right at ${heading}`);
    assert.ok(Math.abs(ahead.pan) < 1e-9, `ahead at ${heading}`);
    assert.ok(Math.abs(ahead.distance - 10) < 1e-9);
  }
});

test('a passing vehicle sounds higher coming and lower going', () => {
  const me = { x: 0, z: 0 }, still = { x: 0, z: 0 };
  const coming = ED.dopplerFactor(me, still, { x: 0, z: 50 }, { x: 0, z: -25 });
  const going = ED.dopplerFactor(me, still, { x: 0, z: -50 }, { x: 0, z: -25 });
  assert.ok(coming > 1.05 && going < 0.95, `${coming} ${going}`);
  assert.strictEqual(ED.dopplerFactor(me, still, { x: 0, z: 50 }, { x: 0, z: 0 }), 1);
  assert.ok(ED.dopplerFactor(me, still, { x: 0, z: 50 }, { x: 0, z: -1000 }) <= 1.4, 'kept within reason');
});

test('in a crowd a vehicle fades in and out as others come nearer, and is never cut off', () => {
  // Nine of them drive past at different speeds and distances; step by step nothing jumps.
  const bodies = Array.from({ length: 9 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (4 + 2 * i), z: 0, start: 40 * i - 150, speed: 9 + 5 * (i % 4) }));
  let was = new Map(), jump = 0, swaps = 0;
  for (let t = 0; t < 30; t += 1 / 60) {
    for (const b of bodies) b.z = b.start + b.speed * (t - 10);
    const heard = ED.heardOf(bodies, 0, 0, 4, 150), now = new Map(heard.map(h => [h.body, h.level]));
    assert.ok(heard.length <= 4 && heard.every(h => h.level >= 0 && h.level <= 1));
    if (t > 0) for (const b of bodies) jump = Math.max(jump, Math.abs((now.get(b) ?? 0) - (was.get(b) ?? 0)));
    for (const b of was.keys()) if (!now.has(b)) swaps++;
    was = now;
  }
  assert.ok(swaps > 5, `only ${swaps} swaps`);
  assert.ok(jump < 0.06, `a jump of ${jump.toFixed(2)}`);
  // With few about, each is as loud as its distance says.
  const [one] = ED.heardOf([{ x: 12, z: 0 }], 0, 0, 4, 150);
  assert.strictEqual(one.level, ED.distanceGain(12));
});

test('the nearest vehicles are heard, nearest first, within range', () => {
  const bodies = [{ x: 0, z: 90 }, { x: 0, z: 10 }, { x: 0, z: 200 }, { x: 3, z: 0 }];
  assert.deepStrictEqual(ED.nearest(bodies, 0, 0, 2, 150), [bodies[3], bodies[1]]);
  assert.deepStrictEqual(ED.nearest(bodies, 0, 0, 9, 150).length, 3);
  assert.ok(ED.distanceGain(3) === 1 && ED.distanceGain(60) < 0.15);
});

test('traffic engines rev higher the faster they go', () => {
  for (const id of ED.VEHICLE_ORDER) {
    const slow = ED.trafficRpm({ spec: V[id], speed: 3 }), fast = ED.trafficRpm({ spec: V[id], speed: 25 });
    assert.ok(fast > slow && fast < V[id].redlineRpm && slow > V[id].idleRpm, id);
  }
});

test('the volume starts at 70%, steps by 10%, stays within 0 to 100%, and is kept', () => {
  const storage = new FakeStorage();
  const s = new ED.SoundSettings(storage);
  assert.strictEqual(s.percent, 70);
  assert.strictEqual(s.muted, false);
  s.step(1); s.step(1); s.step(1); s.step(1);
  assert.strictEqual(s.volume, 1);
  for (let i = 0; i < 15; i++) s.step(-1);
  assert.strictEqual(s.volume, 0);
  assert.ok(s.silent);
  s.setVolume(0.45);
  assert.ok(Math.abs(s.output - 0.2025) < 1e-9, 'played at the square of the setting');
  const again = new ED.SoundSettings(storage);
  assert.strictEqual(again.volume, 0.45, 'remembered next time');
});

test('mute silences without losing the volume, and changing the volume turns it back on', () => {
  const storage = new FakeStorage();
  const s = new ED.SoundSettings(storage);
  s.toggleMute();
  assert.ok(s.muted && s.silent);
  assert.strictEqual(s.output, 0);
  assert.strictEqual(s.percent, 70);
  assert.strictEqual(new ED.SoundSettings(storage).muted, true, 'remembered next time');
  s.step(-1);
  assert.ok(!s.muted);
  assert.strictEqual(s.percent, 60);
  s.toggleMute(); s.toggleMute();
  assert.ok(!s.muted);
});

test('the volume still works when the browser keeps nothing, or kept rubbish', () => {
  const refusing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const s = new ED.SoundSettings(refusing);
  s.step(1);
  assert.strictEqual(s.percent, 80);
  const junk = new FakeStorage();
  junk.setItem(ED.SOUND_STORAGE_KEY, '{not json');
  assert.strictEqual(new ED.SoundSettings(junk).percent, 70);
  junk.setItem(ED.SOUND_STORAGE_KEY, JSON.stringify({ volume: 7, muted: 'yes' }));
  const odd = new ED.SoundSettings(junk);
  assert.strictEqual(odd.volume, 1);
  assert.strictEqual(odd.muted, false);
  assert.strictEqual(new ED.SoundSettings().percent, 70, 'no storage at all');
});
