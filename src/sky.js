// The sky and the light: a sky that is paler near the ground, with a sun and slow clouds,
// and the sunlight that casts shadows around the car.
(function (ED) {
  'use strict';

  const HORIZON = 0x9cc3d8;         // the colour of the fog too, so the land fades into the sky
  const ZENITH = 0x3f7fb8;          // straight up
  const CLOUD_COLOUR = 0xf4f7fa;
  const MIST = 0.75;                // how far the clouds sink into the mist on a dark course
  const SUN_DIRECTION = [0.52, 0.76, 0.38];     // from the ground towards the sun
  const SUN_LIGHT = 1.4, SKY_LIGHT = 0.9;

  // Shadows are drawn in a square that travels with the car, reaching further ahead than behind.
  const SHADOW_HALF_SIZE = 70;      // metres from its middle to its edge
  const SHADOW_AHEAD = 40;          // metres its middle is in front of the car
  const SHADOW_PIXELS = 2048;
  const SUN_DISTANCE = 150;         // metres from the middle of the square to where the light is drawn from

  // The sky is a big ball around the camera, drawn first and behind everything. Its colour
  // is worked out for each point from the direction it is seen in.
  const VERTEX = `
    varying vec3 vDirection;
    void main() {
      vDirection = position;
      gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
    }`;
  const FRAGMENT = `
    uniform vec3 horizon, zenith, cloudColour, sunDirection;
    uniform float time, clouds, sun;
    varying vec3 vDirection;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec3 d = normalize(vDirection);
      float up = max(d.y, 0.0);
      vec3 colour = mix(horizon, zenith, smoothstep(0.02, 0.75, up));
      float towardsSun = max(dot(d, sunDirection), 0.0);
      colour += sun * vec3(1.0, 0.86, 0.62) * (0.10 * pow(towardsSun, 8.0) + 0.25 * pow(towardsSun, 90.0));
      if (up > 0.03) {
        vec2 p = d.xz / (up + 0.12) * 1.6 + vec2(time * 0.006, time * 0.002);
        float n = noise(p) * 0.5 + noise(p * 2.1 + 7.3) * 0.27 + noise(p * 4.3 + 1.7) * 0.15 + noise(p * 8.7 + 4.1) * 0.08;
        float cover = smoothstep(1.0 - clouds, 1.25 - clouds, n) * smoothstep(0.03, 0.25, up);
        colour = mix(colour, cloudColour, cover * 0.85);
        colour += sun * vec3(1.0, 0.95, 0.8) * smoothstep(0.9994, 0.9998, towardsSun) * (1.0 - cover);
      }
      gl_FragColor = vec4(colour, 1.0);
      #include <colorspace_fragment>
    }`;

  class Sky {
    constructor(scene) {
      const THREE = globalThis.THREE;
      this.scene = scene;
      this.sunDirection = new THREE.Vector3(...SUN_DIRECTION).normalize();
      scene.background = new THREE.Color(HORIZON);
      scene.fog = new THREE.Fog(HORIZON, 40, 160);

      this.skyLight = new THREE.HemisphereLight(0xdfefff, 0x34502a, SKY_LIGHT);
      this.sun = new THREE.DirectionalLight(0xfff2d6, SUN_LIGHT);
      this.sun.position.copy(this.sunDirection);
      const shadow = this.sun.shadow;
      shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
      Object.assign(shadow.camera, {
        left: -SHADOW_HALF_SIZE, right: SHADOW_HALF_SIZE, top: SHADOW_HALF_SIZE, bottom: -SHADOW_HALF_SIZE,
        near: 1, far: SUN_DISTANCE * 2,
      });
      shadow.camera.updateProjectionMatrix();
      shadow.normalBias = 0.06;                 // keeps surfaces from shading themselves in stripes
      shadow.bias = -0.0004;
      scene.add(this.skyLight, this.sun, this.sun.target);

      this.uniforms = {
        horizon: { value: scene.background }, zenith: { value: new THREE.Color(ZENITH) },
        cloudColour: { value: new THREE.Color(CLOUD_COLOUR) }, sunDirection: { value: this.sunDirection },
        time: { value: 0 }, clouds: { value: 0.45 }, sun: { value: 1 },
      };
      this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
        side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
      }));
      this.dome.renderOrder = -10;
      this.dome.frustumCulled = false;
      scene.add(this.dome);
    }

    // Each course has its own light: the forest is darker and mistier, under more cloud.
    setCourse(course) {
      const { fog, light, clouds = 0.45 } = course;
      this.uniforms.horizon.value.set(HORIZON).multiplyScalar(light);
      this.uniforms.zenith.value.set(ZENITH).multiplyScalar(light);
      const misty = light < 0.8;                            // no sun to be seen, and the clouds hardly stand out
      this.uniforms.cloudColour.value.set(CLOUD_COLOUR).multiplyScalar(Math.min(1, light))
        .lerp(this.uniforms.horizon.value, misty ? MIST : 0);
      this.uniforms.clouds.value = clouds;
      this.uniforms.sun.value = misty ? 0 : 1;
      this.scene.fog.color.copy(this.uniforms.horizon.value);
      [this.scene.fog.near, this.scene.fog.far] = fog;
      this.skyLight.intensity = SKY_LIGHT * light;
      this.sun.intensity = SUN_LIGHT * light;
    }

    set shadows(on) { this.sun.castShadow = on; }
    get shadows() { return this.sun.castShadow; }

    // Moves the clouds, and the square of shadows along with the car.
    update(dt, car) {
      this.uniforms.time.value += dt;
      const THREE = globalThis.THREE, d = this.sunDirection;
      const x = car.x + Math.sin(car.heading) * SHADOW_AHEAD, y = car.y || 0, z = car.z + Math.cos(car.heading) * SHADOW_AHEAD;
      // Only in whole shadow pixels, sideways to the sun, or the edges of the shadows would crawl.
      const side = new THREE.Vector3(0, 1, 0).cross(d).normalize(), up = new THREE.Vector3().crossVectors(d, side);
      const pixel = (2 * SHADOW_HALF_SIZE) / SHADOW_PIXELS, snap = v => Math.round(v / pixel) * pixel;
      const along = axis => x * axis.x + y * axis.y + z * axis.z;
      const a = snap(along(side)), b = snap(along(up)), c = along(d);
      const place = axis => a * side[axis] + b * up[axis] + c * d[axis];
      this.sun.target.position.set(place('x'), place('y'), place('z'));
      this.sun.position.copy(this.sun.target.position).addScaledVector(d, SUN_DISTANCE);
    }
  }

  Object.assign(ED, { Sky, SHADOW_HALF_SIZE, SHADOW_AHEAD, SHADOW_PIXELS });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
