// Starts the game and runs the frame loop.
(function (ED) {
  'use strict';

  const THREE = globalThis.THREE;
  const SEED = 20261215;
  const SKY = 0x9cc3d8;
  const CRASH_MESSAGE_TIME = 2.5;   // seconds
  const FENCE_MESSAGE_TIME = 1.5;   // seconds
  const BUMP_MESSAGE_TIME = 1.5;    // seconds
  const BUMP_MESSAGE_SPEED = 2;     // m/s; softer bumps show no message
  const CAMERA_CLEARANCE = 1.2;     // the chase camera stays at least this far above the ground
  // How far behind and above the vehicle the chase camera sits comes from the vehicle.

  let track = ED.createTrack(SEED);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.autoClear = false;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 160);
  const skyLight = new THREE.HemisphereLight(0xdfefff, 0x34502a, 0.9);
  scene.add(skyLight);
  const sun = new THREE.DirectionalLight(0xfff2d6, 1.4);
  sun.position.set(40, 80, 20);
  scene.add(sun);

  // Each course has its own light: the forest is darker and mistier.
  function applyCourseLight() {
    const { fog, light } = track.course;
    scene.background.set(SKY).multiplyScalar(light);
    scene.fog.color.copy(scene.background);
    [scene.fog.near, scene.fog.far] = fog;
    skyLight.intensity = 0.9 * light;
    sun.intensity = 1.4 * light;
  }
  applyCourseLight();

  const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 400);
  const world = new ED.World(scene, track, SEED);
  const ocean = new ED.Ocean(scene, SEED);      // the sea and its fish, on the ocean road only
  ocean.setTrack(track);
  const mirrors = new ED.Mirrors(renderer);
  // Two-way traffic, on the mountain road and the normal road only. Each vehicle gets its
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
  traffic.setTrack(track);
  const car = new ED.Car(ED.VEHICLES[ED.DEFAULT_VEHICLE]);
  let carModel = ED.createVehicleModel(car.spec);
  scene.add(carModel);
  car.ground = track;                // the car stands on the hills
  const gearbox = new ED.Gearbox(car);
  const wheel = new ED.SteeringWheel();
  const shifter = new ED.Shifter();
  const rescue = new ED.RoadRescue();
  const hud = new ED.Hud();

  // Sound starts with the first click or key press (browsers allow nothing sooner), and
  // pauses while the tab is hidden. The volume is kept in the browser between visits.
  function browserStorage() {
    try { return window.localStorage; } catch (err) { return null; }
  }
  const soundSettings = new ED.SoundSettings(browserStorage());
  const sound = new ED.GameSound({ settings: soundSettings });
  function soundChanged() {
    sound.applySettings();
    hud.showSound();
    hud.showControls(controls, gearbox, track);
  }
  hud.bindSound(soundSettings, soundChanged);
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
    world.setTrack(track);
    ocean.setTrack(track);
    traffic.setTrack(track);
    car.ground = track;
    applyCourseLight();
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

  let cockpitView = false;
  const controls = ED.setupInput({
    wheel, shifter,
    lockTarget: renderer.domElement,
    onLockChange: locked => hud.setPointerLocked(locked),
    onGearChosen: gear => { gearbox.choose(gear); syncStick(); },
    onGearStep: direction => { gearbox.step(direction); syncStick(); },
    onToggleTransmission: () => { gearbox.toggleAutomatic(); syncStick(); hud.showControls(controls, gearbox, track); },
    onModeChange: () => { syncStick(); hud.showControls(controls, gearbox, track); },
    onNextCourse: nextCourse,
    onNextVehicle: nextVehicle,
    onToggleAutopilot: () => setSelfDriving(!autopilot.active),
    onPlayerInput: () => setSelfDriving(false),
    onToggleView: () => { cockpitView = !cockpitView; },
    onToggleHelp: () => hud.toggleHelp(),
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

  function messageFor(surface, sinceCrash, sinceFenceHit, sinceBump, bumpedInto) {
    if (rescue.secondsLeft !== null) {
      return `Too far from the road! Turn back or you'll be put back on it in ${Math.ceil(rescue.secondsLeft)} s`;
    }
    if (autopilot.active) return autopilot.state === 'back' ? 'Self-driving: backing out' : '';
    if (car.stalled) {
      return controls.mode === ED.MOUSE_STEERING
        ? 'Engine stalled. Press Q until you are in 1st (or N or R)'
        : 'Engine stalled. Hold Shift and flick the stick to 1st (or R), then release Shift';
    }
    if (sinceCrash < CRASH_MESSAGE_TIME) return `Crashed into a ${ED.obstacleName(car.lastObstacle)}! Back out in R or steer away in 1st`;
    if (sinceFenceHit < FENCE_MESSAGE_TIME) return track.coast ? 'The fence keeps you off the beach' : 'The guardrail keeps you on the road';
    if (sinceBump < BUMP_MESSAGE_TIME) return `You bumped into a ${bumpedInto}`;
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
      sound.hit('vehicle', hit.closing);
      if (hit.closing < BUMP_MESSAGE_SPEED) continue;
      sinceBump = 0;
      bumpedInto = hit.vehicle.spec.name.toLowerCase();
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
    sound.update(dt, {
      car, track, traffic: traffic.active ? traffic : null,
      throttle, brake: pedals.brake, handbrake: pedals.handbrake, surface,
    });
    carModel.userData.sync(car);
    for (const vehicle of traffic.vehicles) vehicle.model.userData.sync(vehicle);
    placeCamera(dt);

    mirrors.renderViews(scene, car);
    renderer.clear();
    renderer.render(scene, camera);
    mirrors.drawOverlay();

    hud.update({ car, gearbox, wheel, shifter, distance, handbrake: pedals.handbrake, selfDriving: autopilot.active, message: messageFor(surface, sinceCrash, sinceFenceHit, sinceBump, bumpedInto) });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(globalThis.EndlessDrive);
