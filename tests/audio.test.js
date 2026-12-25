// The sound itself (audio.js), run against a stand-in for the browser's audio, which
// fails on any value that isn't a number, a ramp to zero, or a sound started twice.
const test = require('node:test');
const assert = require('node:assert');
const ED = require('./load');
const { FakeAudioContext, FakeStorage } = require('./fakeAudio');

const DT = 1 / 60;
const SEED = 7;

function setup(courseId = 'semi') {
  const settings = new ED.SoundSettings(new FakeStorage());
  const sound = new ED.GameSound({ settings, AudioContextClass: FakeAudioContext });
  const track = ED.createTrack(SEED, courseId);
  const car = new ED.Car(ED.VEHICLES.car);
  car.ground = track;
  car.placeAt(track.roadX(0) - 2, 0, Math.atan(track.roadSlope(0)));
  return { settings, sound, track, car };
}

// Runs the game's sound for `seconds` while the car does what `drive` says.
function run(sound, seconds, state, drive = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    drive(t);
    sound.update(DT, state);
    if (sound.ctx) sound.ctx.advance(DT);
  }
}

const engineOscillators = sound => [sound.engine.main, sound.engine.sub, sound.engine.rough];

test('nothing is made until start (a click or key), and start can be called again', () => {
  const { sound, car, track } = setup();
  run(sound, 0.5, { car, track });
  assert.strictEqual(sound.started, false);
  sound.hit('tree', 10);          // ignored, no error
  sound.start();
  assert.ok(sound.started);
  const ctx = sound.ctx;
  sound.start();
  assert.strictEqual(sound.ctx, ctx, 'only one audio context');
  assert.ok(Math.abs(sound.master.gain.value - 0.49) < 1e-9, 'plays at the saved volume');
});

test('without Web Audio in the browser the game carries on silently', () => {
  const sound = new ED.GameSound({ AudioContextClass: null });
  sound.start();
  assert.strictEqual(sound.started, false);
  const broken = new ED.GameSound({ AudioContextClass: class { constructor() { throw new Error('no'); } } });
  broken.start();
  assert.strictEqual(broken.started, false);
});

test('the engine note follows the revs, and fades out when it stalls', () => {
  const { sound, car, track } = setup();
  sound.start();
  car.rpm = 900;
  run(sound, 0.2, { car, track });
  const low = sound.engine.main.frequency.value;
  car.rpm = 6000;
  run(sound, 0.2, { car, track, throttle: 1 });
  const high = sound.engine.main.frequency.value;
  assert.ok(high > low * 5, `${low} -> ${high}`);
  assert.ok(Math.abs(high - ED.firingHz(car.spec, 6000)) < 1e-9);
  assert.ok(sound.engine.out.gain.value > 0.4);
  car.stall();
  run(sound, 0.2, { car, track });
  assert.strictEqual(sound.engine.out.gain.value, 0);
  assert.ok(sound.engine.main.frequency.value < low, 'its note falls away');
});

test('changing vehicle swaps the engine and stops the old one', () => {
  const { sound, car, track } = setup();
  sound.start();
  run(sound, 0.1, { car, track });
  const old = sound.engine;
  for (const id of ['suv', 'bus', 'truck', 'bike', 'car']) {
    car.setVehicle(ED.VEHICLES[id]);
    run(sound, 0.6, { car, track });
    assert.strictEqual(sound.engine.spec.id, id);
  }
  for (const o of engineOscillators({ engine: old })) assert.ok(!sound.ctx.live.has(o), 'old engine stopped');
  assert.ok(sound.engine.clatter === null, 'the car does not knock');
  car.setVehicle(ED.VEHICLES.truck);
  run(sound, 0.1, { car, track });
  assert.ok(sound.engine.clatter && sound.engine.whine, 'the truck knocks and whistles');
  // Only one engine's oscillators are left running.
  const running = [...sound.ctx.live].filter(s => s.kind === 'oscillator');
  assert.ok(running.length < 30, `${running.length} oscillators running`);
});

test('a gear change clunks', () => {
  const { sound, car, track } = setup();
  sound.start();
  run(sound, 0.1, { car, track });
  const before = sound.ctx.count('buffer');
  car.setGear('1');
  run(sound, 0.05, { car, track });
  assert.strictEqual(sound.ctx.count('buffer'), before + 1);
  run(sound, 0.5, { car, track });
  assert.strictEqual(sound.ctx.count('buffer'), before + 1, 'once per change');
});

test('hits are louder the harder they are, soft touches are silent, and a pile-up of hits plays once', () => {
  const { sound, car, track } = setup();
  sound.start();
  run(sound, 0.1, { car, track });
  const thumps = () => sound.ctx.nodes.filter(n => n.kind === 'oscillator').length;
  let n = thumps();
  sound.hit('tree', 0.3);
  assert.strictEqual(thumps(), n, 'silent');
  sound.hit('tree', 4);
  assert.ok(thumps() > n);
  n = thumps();
  sound.hit('tree', 4);
  assert.strictEqual(thumps(), n, 'not again straight away');
  sound.ctx.advance(0.2);
  for (const kind of ['tree', 'stone', 'metal', 'vehicle']) sound.hit(kind, 12);
  assert.ok(thumps() > n + 3);
});

test('the tyres and rushing air are muffled soft noise all around you, and a passing vehicle is one spot', () => {
  const { sound, car, track } = setup();
  sound.start();
  car.speed = 28;
  run(sound, 0.2, { car, track, surface: 'road' });
  assert.strictEqual(sound.rolling.source.buffer, sound.softNoise);
  assert.strictEqual(sound.rolling.filter.type, 'lowpass');
  assert.ok(sound.rolling.filter.frequency.value < 500);
  assert.strictEqual(sound.rushingAir.source.buffer, sound.softNoise);
  assert.strictEqual(sound.rushingAir.filter.type, 'lowpass');
  assert.ok(sound.rushingAir.filter.frequency.value < 1000);
  const [left, right] = [0, 1].map(ear => sound.softNoise.getChannelData(ear));
  const alike = left.reduce((sum, v, i) => sum + v * right[i], 0) / left.reduce((sum, v) => sum + v * v, 0);
  assert.ok(Math.abs(alike) < 0.1, `different in each ear (${alike})`);
  assert.deepStrictEqual([...right].sort(), [...left].sort(), 'the same loop, started half-way round');
  for (const voice of sound.trafficVoices) {
    assert.strictEqual(voice.tyres.filter.type, 'lowpass');
    assert.strictEqual(voice.gain.channelCount, 1);
    assert.strictEqual(voice.gain.channelCountMode, 'explicit');
  }
});

test('the tyres squeal in a handbrake slide and scrape along a fence', () => {
  const { sound, car, track } = setup();
  sound.start();
  car.speed = 20;
  run(sound, 0.3, { car, track, surface: 'road' });
  assert.strictEqual(sound.squeal.gain.gain.value, 0);
  assert.ok(sound.rolling.gain.gain.value > 0.1, 'tyre rumble at speed');
  assert.ok(sound.rushingAir.gain.gain.value > 0, 'wind at speed');
  car.slip = 0.4;
  run(sound, 0.3, { car, track, handbrake: true });
  assert.ok(sound.squeal.gain.gain.value > 0.3);
  car.touchingFence = true;
  run(sound, 0.1, { car, track });
  assert.ok(sound.scrape.gain.gain.value > 0.3);
  car.touchingFence = false;
  run(sound, 0.1, { car, track });
  assert.ok(sound.scrape.gain.gain.value > 0.3, 'it goes on between touches');
  run(sound, 0.3, { car, track });
  assert.strictEqual(sound.scrape.gain.gain.value, 0);
});

test('every course plays its own background: birds in the forest, waves and gulls by the sea', () => {
  for (const courseId of ED.COURSE_ORDER) {
    const { sound, car, track } = setup(courseId);
    sound.start();
    const panners = () => sound.ctx.count('panner');
    const start = panners();
    const waves = () => sound.sea.gain.gain.events.filter(e => e[0] === 'linear').length;
    run(sound, 30, { car, track });
    const a = ED.ambienceOf(courseId);
    assert.ok(Math.abs(sound.gusts.gain.value - a.wind) < 1e-9, `${courseId} wind`);
    assert.strictEqual(sound.wind.source.buffer, sound.softNoise);
    assert.strictEqual(sound.wind.filter.type, 'lowpass');
    assert.ok(sound.wind.filter.frequency.value < 1000, `${courseId}: the wind does not hiss`);
    if (a.waves) assert.ok(waves() >= 6, `${courseId}: waves come and go (${waves()})`);
    else assert.strictEqual(waves(), 0, `${courseId}: no sea`);
    // Each bird chirp or gull cry is a note with its own panner.
    assert.ok(panners() - start >= 2, `${courseId}: birds or gulls`);
  }
});

test('the sea is heard from its side of the road', () => {
  const { sound, car, track } = setup('ocean');
  sound.start();
  run(sound, 1, { car, track });
  const facingUp = sound.seaPan.pan.value;
  car.heading += Math.PI;
  run(sound, 1, { car, track });
  assert.ok(Math.abs(facingUp) > 0.3, 'off to one side');
  assert.ok(Math.sign(sound.seaPan.pan.value) === -Math.sign(facingUp), 'the other side when turned round');
});

test('on the traffic courses the nearest vehicles are heard, rising as they come and falling as they go', () => {
  const { sound, car, track } = setup('country');
  const traffic = new ED.Traffic(SEED);
  traffic.setTrack(track);
  sound.start();
  const trees = () => [];
  for (let t = 0; t < 40; t += DT) {
    traffic.update(DT, car, trees);
    sound.update(DT, { car, track, traffic });
    sound.ctx.advance(DT);
  }
  const voiced = sound.trafficVoices.filter(v => v.vehicle);
  assert.ok(voiced.length > 0, 'some traffic is heard');
  const expected = ED.nearest(traffic.vehicles, car.x, car.z, 4, 150);
  assert.deepStrictEqual(new Set(voiced.map(v => v.vehicle)), new Set(expected));
  for (const voice of voiced) {
    const v = voice.vehicle, plain = ED.firingHz(v.spec, ED.trafficRpm(v));
    const approaching = (v.z - car.z) * v.dir < 0;      // moving towards the stopped car
    const heard = voice.osc.frequency.value;
    if (Math.abs(v.speed) > 5) assert.ok(approaching ? heard > plain : heard < plain, `doppler for vehicle ${v.id}`);
    assert.ok(voice.pan.pan.value >= -1 && voice.pan.pan.value <= 1);
  }
  // Leave the traffic course: the voices go quiet.
  run(sound, 0.5, { car, track, traffic: null });
  assert.ok(sound.trafficVoices.every(v => !v.vehicle));
});

test('hiding the tab pauses the sound, and showing it starts it again', () => {
  const { sound, car, track } = setup();
  sound.start();
  sound.setHidden(true);
  assert.strictEqual(sound.ctx.state, 'suspended');
  sound.start();
  assert.strictEqual(sound.ctx.state, 'suspended', 'a click does not wake it while hidden');
  const nodes = sound.ctx.nodes.length;
  run(sound, 20, { car, track });
  assert.strictEqual(sound.ctx.nodes.length, nodes, 'nothing is made while paused');
  sound.setHidden(false);
  assert.strictEqual(sound.ctx.state, 'running');
});

test('mute and volume reach the speakers', () => {
  const { sound, settings } = setup();
  sound.start();
  settings.toggleMute();
  sound.applySettings();
  assert.strictEqual(sound.master.gain.value, 0);
  settings.setVolume(1);
  sound.applySettings();
  assert.strictEqual(sound.master.gain.value, 1);
});

test('every vehicle on every course can be driven hard with sound for a while without a bad value', () => {
  for (const courseId of ED.COURSE_ORDER) {
    const { sound, car, track } = setup(courseId);
    sound.start();
    for (const id of ED.VEHICLE_ORDER) {
      car.setVehicle(ED.VEHICLES[id]);
      car.placeAt(track.roadX(car.z) - 2, car.z, Math.atan(track.roadSlope(car.z)));
      const gears = ['1', '2', '3', '4', '5'];
      run(sound, 8, { car, track, throttle: 1, surface: 'road' }, t => {
        const gear = gears[Math.min(4, Math.floor(t / 1.6))];
        if (car.gear !== gear) car.setGear(gear);
        car.update(DT, { throttle: 1, brake: 0, handbrake: t > 7, wheelAngle: t > 6 ? 200 : 0, shifting: false }, 'road');
        if (t > 7.5) sound.hit('metal', Math.abs(car.speed));
      });
    }
  }
});
