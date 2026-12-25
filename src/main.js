// Starts the game and runs the frame loop.
(function (ED) {
  'use strict';

  const THREE = globalThis.THREE;
  const SEED = 20261215;
  const CRASH_MESSAGE_TIME = 2.5;   // seconds
  const FENCE_MESSAGE_TIME = 1.5;   // seconds
  const BUMP_MESSAGE_TIME = 1.5;    // seconds
  const BUMP_MESSAGE_SPEED = 2;     // m/s; softer bumps show no message ...
  const BUMP_CRASH_SPEED = 5;       // ... and harder ones are called a crash
  const CAMERA_CLEARANCE = 1.2;     // the chase camera stays at least this far above the ground
  // How far behind and above the vehicle the chase camera sits comes from the vehicle.

  function browserStorage() {
    try { return window.localStorage; } catch (err) { return null; }
  }
  const choices = new ED.Choices(browserStorage());     // the vehicle, course and so on from last time
  let track = ED.createTrack(SEED, choices.get('course'));

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (err) {
    // Without 3D graphics there is no game: say so instead of showing an empty page.
    document.body.classList.add('no-graphics');
    const message = document.getElementById('message');
    message.textContent = 'This game needs 3D graphics (WebGL), and this browser has it turned off or missing. ' +
      'Turn on "graphics acceleration" in the browser\u2019s settings, or try another browser.';
    message.classList.add('visible');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;     // drawn once a frame, not again for each mirror
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const sky = new ED.Sky(scene);     // the sky, the fog and the light
  sky.setCourse(track.course);
  sky.shadows = choices.get('shadows') !== false;

  // Shadows cost the most to draw. Unless the player chose with G, they go off by
  // themselves on a computer that can't keep up.
  const frameRate = new ED.FrameRateWatch();
  let notice = '', noticeFor = 0;
  function setShadows(on) {
    sky.shadows = on;
    hud.shadows = on;
    hud.showControls(controls, gearbox, track);
  }

  const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 400);
  const world = new ED.World(scene, track, SEED);
  const ocean = new ED.Ocean(scene, SEED);      // the sea and its fish, on the ocean road only
  ocean.setTrack(track);
  const mirrors = new ED.Mirrors(renderer);
  // The traffic, on the mountain road, the normal road and the runway. Each vehicle gets its
  // own model, in its own paint, while it is on the road.
  const traffic = new ED.Traffic(SEED);
  traffic.view = {
    add(vehicle) {
      vehicle.model = ED.createVehicleModel(vehicle.spec, { paint: vehicle.paint });
      scene.add(vehicle.model);
    },
    remove(vehicle) {
      scene.remove(vehicle.model);
      ED.disposeVehicleModel(vehicle.model);
    },
  };
  traffic.boulders.view = {
    add(boulder) { scene.add(boulder.model = ED.createBoulderModel(boulder)); },
    remove(boulder) {
      scene.remove(boulder.model);
      ED.disposeVehicleModel(boulder.model);
    },
  };
  traffic.setTrack(track);
  const car = new ED.Car(ED.VEHICLES[choices.get('vehicle')]);
  let carModel = ED.createVehicleModel(car.spec);
  scene.add(carModel);
  car.ground = track;                // the car stands on the hills
  const gearbox = new ED.Gearbox(car);
  if (choices.get('automatic')) gearbox.toggleAutomatic();
  const wheel = new ED.SteeringWheel();
  const shifter = new ED.Shifter();
  const rescue = new ED.RoadRescue();
  const hud = new ED.Hud();
  hud.shadows = sky.shadows;
  if (choices.get('helpHidden')) hud.toggleHelp();

  // Sound starts with the first click or key press (browsers allow nothing sooner), and
  // pauses while the tab is hidden. The volume is kept in the browser between visits.
  const soundSettings = new ED.SoundSettings(browserStorage());
  const sound = new ED.GameSound({ settings: soundSettings });
  function soundChanged() {
    sound.applySettings();
    hud.showSound();
    hud.showControls(controls, gearbox, track);
  }
  hud.bindSound(soundSettings, soundChanged);
  hud.onHelpToggled = hidden => choices.set('helpHidden', hidden);
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.start(), true);
  document.addEventListener('visibilitychange', () => sound.setHidden(document.hidden));

  // Start in the right-hand lane, facing along the road.
  car.placeAt(track.roadX(0) - track.roadHalfWidth / 2, 0, Math.atan(track.roadSlope(0)));
  placeChaseCamera();

  // Puts the chase camera straight behind the vehicle.
  function placeChaseCamera() {
    const { distance, height } = car.spec.camera;
    camera.position.set(car.x - Math.sin(car.heading) * distance, car.y + height, car.z - Math.cos(car.heading) * distance);
  }

  // Keeps the on-screen gear stick in the slot of the gear in use.
  const syncStick = () => shifter.placeAt(gearbox.stickGear);

  // Self-driving changes gear the same way the stick does, so the stick follows it.
  const autopilot = new ED.Autopilot(gear => { gearbox.choose(gear); syncStick(); });

  // Puts the car stopped and in neutral on the road near where it is.
  function putCarOnRoad() {
    const spot = ED.roadSpotNear(track, car);
    car.placeAt(spot.x, spot.z, spot.heading);
    traffic.clearNear(spot.x, spot.z);         // land clear of the traffic
    shifter.reset();
    gearbox.putInNeutral();
    wheel.release();
    wheel.angle = 0;
    rescue.secondsLeft = null;
    if (autopilot.active) autopilot.reset();
    placeChaseCamera();
  }

  // V: the next vehicle, stopped on the road where the old one was.
  function nextVehicle() {
    car.setVehicle(ED.VEHICLES[ED.nextVehicleId(car.spec.id)]);
    choices.set('vehicle', car.spec.id);
    scene.remove(carModel);
    carModel = ED.createVehicleModel(car.spec);
    scene.add(carModel);
    putCarOnRoad();
    hud.showControls(controls, gearbox, track);
  }

  // K: the next kind of course, built around where the car is.
  function nextCourse() {
    const order = ED.COURSE_ORDER;
    track = ED.createTrack(SEED, order[(order.indexOf(track.courseId) + 1) % order.length]);
    choices.set('course', track.courseId);
    world.setTrack(track);
    ocean.setTrack(track);
    traffic.setTrack(track);
    car.ground = track;
    sky.setCourse(track.course);
    putCarOnRoad();
    hud.showControls(controls, gearbox, track);
  }

  // P turns self-driving on and off; any steering, pedal or gear input turns it off.
  function setSelfDriving(on) {
    if (autopilot.active === on) return;
    autopilot.setActive(on);
    wheel.release();
    shifter.cancel();
    syncStick();
    hud.showControls(controls, gearbox, track);
  }

  let cockpitView = choices.get('cockpitView');
  const controls = ED.setupInput({
    wheel, shifter, mode: choices.get('mode'),
    lockTarget: renderer.domElement,
    onLockChange: locked => hud.setPointerLocked(locked),
    onGearChosen: gear => { gearbox.choose(gear); syncStick(); },
    onGearStep: direction => { gearbox.step(direction); syncStick(); },
    onToggleTransmission: () => { gearbox.toggleAutomatic(); choices.set('automatic', gearbox.automatic); syncStick(); hud.showControls(controls, gearbox, track); },
    onModeChange: mode => { choices.set('mode', mode); syncStick(); hud.showControls(controls, gearbox, track); },
    onNextCourse: nextCourse,
    onNextVehicle: nextVehicle,
    onToggleAutopilot: () => setSelfDriving(!autopilot.active),
    onPlayerInput: () => setSelfDriving(false),
    onToggleView: () => { cockpitView = !cockpitView; choices.set('cockpitView', cockpitView); },
    onToggleHelp: () => hud.toggleHelp(),
    onToggleShadows: () => {
      choices.set('shadows', !sky.shadows);
      setShadows(!sky.shadows);
      showNotice(sky.shadows ? 'Shadows on' : 'Shadows off', 1.5);
    },
    onVolumeStep: direction => { soundSettings.step(direction); soundChanged(); },
    onToggleMute: () => { soundSettings.toggleMute(); soundChanged(); },
  });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    mirrors.layout(w, h);
  }
  hud.showControls(controls, gearbox, track);
  window.addEventListener('resize', resize);
  resize();

  const cameraTarget = new THREE.Vector3();
  function placeCamera(dt) {
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const tilt = Math.tan(car.pitch);
    const view = car.spec.camera;
    if (cockpitView) {
      // Driver's seat (x left of the middle, y up, z forward), looking along the vehicle's own slope.
      const [side, up, ahead] = car.spec.cockpit;
      camera.position.set(car.x + side * fz + ahead * fx, car.y + up + ahead * tilt, car.z - side * fx + ahead * fz);
      cameraTarget.set(car.x + fx * 20, car.y + up - 0.2 + 20 * tilt, car.z + fz * 20);
    } else {
      const follow = 1 - Math.exp(-dt * 4);
      camera.position.x += (car.x - fx * view.distance - camera.position.x) * follow;
      camera.position.z += (car.z - fz * view.distance - camera.position.z) * follow;
      const groundBelow = track.heightAt(camera.position.x, camera.position.z);
      const wantedY = Math.max(car.y + view.height, groundBelow + CAMERA_CLEARANCE);
      camera.position.y += (wantedY - camera.position.y) * follow;
      camera.position.y = Math.max(camera.position.y, groundBelow + 0.5);   // never inside a hill
      cameraTarget.set(car.x + fx * 4, car.y + view.lookHeight, car.z + fz * 4);
    }
    camera.lookAt(cameraTarget);
  }

  function showNotice(text, seconds) { notice = text; noticeFor = seconds; }

  function messageFor(surface, sinceCrash, sinceFenceHit, sinceBump, bumpedInto) {
    if (rescue.secondsLeft !== null) {
      return `Too far from the road! Turn back or you'll be put back on it in ${Math.ceil(rescue.secondsLeft)} s`;
    }
    if (noticeFor > 0) return notice;
    if (autopilot.active) return autopilot.state === 'back' ? 'Self-driving: backing out' : '';
    if (car.stalled) {
      return controls.mode === ED.MOUSE_STEERING
        ? 'Engine stalled. Press Q until you are in 1st (or N or R)'
        : 'Engine stalled. Hold Shift and flick the stick to 1st (or R), then release Shift';
    }
    if (sinceCrash < CRASH_MESSAGE_TIME) return `Crashed into a ${ED.obstacleName(car.lastObstacle)}! Back out in R or steer away in 1st`;
    if (sinceFenceHit < FENCE_MESSAGE_TIME) return track.coast ? 'The fence keeps you off the beach' : 'The guardrail keeps you on the road';
    if (sinceBump < BUMP_MESSAGE_TIME) return bumpedInto;
    if (surface === 'grass') return 'Off road';
    return '';
  }

  let distance = 0;
  let sinceCrash = Infinity;
  let sinceFenceHit = Infinity;
  let sinceBump = Infinity, bumpedInto = '';
  let lastTime = performance.now();

  function frame(now) {
    const dt = ED.frameSeconds(now, lastTime);
    if (sky.shadows && choices.get('shadows') === null && frameRate.tooSlow(now - lastTime)) {
      setShadows(false);
      showNotice('Shadows are off now, to keep the game smooth. G turns them back on', 6);
    }
    noticeFor -= dt;
    lastTime = now;

    let pedals;
    if (autopilot.active) {
      pedals = autopilot.drive(dt, car, track, gearbox, traffic);
      wheel.angle = pedals.wheelAngle;          // the on-screen wheel shows its steering
      if (autopilot.wantsRescue) putCarOnRoad();
    } else {
      controls.update(dt, car.speedKmh);
      wheel.update(dt);
      pedals = { throttle: controls.throttle, brake: controls.brake, handbrake: controls.handbrake, shifting: false };
    }
    const surface = track.surfaceAt(car.x, car.z);
    const throttle = gearbox.update(dt, pedals.throttle);
    car.update(dt, {
      throttle,
      brake: pedals.brake,
      handbrake: pedals.handbrake,
      wheelAngle: wheel.angle,
      shifting: shifter.held || pedals.shifting || gearbox.shifting,
    }, surface);
    world.update(car.x, car.z);
    // Traffic moves and bumps before the trees and fence, so they get the last word.
    for (const hit of traffic.update(dt, car, (x, z) => world.treesNear(x, z))) {
      sound.hit(hit.vehicle.boulder ? 'stone' : 'vehicle', hit.closing);
      if (hit.closing < BUMP_MESSAGE_SPEED) continue;
      sinceBump = 0;
      bumpedInto = `${hit.closing < BUMP_CRASH_SPEED ? 'You bumped' : 'Crashed'} into a ${hit.vehicle.spec.name.replace(/^[A-Z][a-z]/, start => start.toLowerCase())}`;
    }
    // How hard each hit sounds: the speed a tree took away, and the speed into the fence.
    const speedBefore = Math.abs(car.speed);
    if (car.collideWithTrees(world.treesNear(car.x, car.z))) {
      sinceCrash = 0;
      autopilot.noteCrash();
    }
    if (car.lastObstacle) sound.hit(ED.obstacleSound(car.lastObstacle), speedBefore - Math.abs(car.speed));
    if (car.collideWithFence(track)) {     // every frame, so nothing gets past it
      sinceFenceHit = 0;
      autopilot.noteCrash();
    }
    sound.hit('metal', car.fenceImpact);
    sinceCrash += dt;
    sinceFenceHit += dt;
    sinceBump += dt;
    distance += car.speedKmh / 3.6 * dt;

    if (rescue.update(dt, track.distanceFromRoad(car.x, car.z))) putCarOnRoad();

    ocean.update(dt, car);
    sky.update(dt, car);
    sound.update(dt, {
      car, track, traffic: traffic.active ? traffic : null,
      throttle, brake: pedals.brake, handbrake: pedals.handbrake, surface,
    });
    car.braking = pedals.brake > 0;
    carModel.userData.sync(car);
    for (const thing of traffic.obstacles) thing.model.userData.sync(thing);
    placeCamera(dt);

    renderer.shadowMap.needsUpdate = true;
    mirrors.renderViews(scene, car);
    renderer.clear();
    renderer.render(scene, camera);
    mirrors.drawOverlay();

    hud.update({ car, gearbox, wheel, shifter, distance, handbrake: pedals.handbrake, selfDriving: autopilot.active, message: messageFor(surface, sinceCrash, sinceFenceHit, sinceBump, bumpedInto) });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(globalThis.EndlessDrive);
