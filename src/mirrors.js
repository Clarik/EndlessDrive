// Rear-view and side mirrors. Each mirror is a small, low-resolution picture from a
// camera on the car looking backwards, shown flipped left to right like a real mirror.
// Each picture draws the world once more, so the mirrors take turns: the rear one in one
// frame, the two side ones in the next.
(function (ED) {
  'use strict';

  // Where each camera sits comes from the vehicle (spec.mirrors, in vehicle space: x left,
  // y up, z forward); the left and right mirrors are the same spot mirrored.
  // yaw: extra turn so each side mirror also shows a little of its own side.
  const MIRRORS = [
    { name: 'rear', width: 256, height: 64, fov: 22, yaw: 0 },
    { name: 'left', width: 128, height: 88, fov: 32, yaw: -0.25 },
    { name: 'right', width: 128, height: 88, fov: 32, yaw: 0.25 },
  ];

  // The camera position of a mirror on a vehicle.
  function mountOf(spec, name) {
    const { rear, side } = spec.mirrors;
    if (name === 'rear') return rear;
    return name === 'left' ? side : [-side[0], side[1], side[2]];
  }
  const SCREEN_SCALE = 1.25;    // mirror size on screen compared with its picture size
  const MARGIN = 16;

  class Mirrors {
    constructor(renderer) {
      const THREE = globalThis.THREE;
      this.renderer = renderer;
      this.frame = 0;
      this.overlay = new THREE.Scene();
      this.overlayCamera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
      const frameMaterial = new THREE.MeshBasicMaterial({ color: 0x111111 });

      this.mirrors = MIRRORS.map(spec => {
        const target = new THREE.WebGLRenderTarget(spec.width, spec.height);
        const texture = target.texture;
        texture.repeat.x = -1;          // flip left to right
        texture.offset.x = 1;
        const w = spec.width * SCREEN_SCALE, h = spec.height * SCREEN_SCALE;
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
        const frame = new THREE.Mesh(new THREE.PlaneGeometry(w + 8, h + 8), frameMaterial);
        frame.position.z = -0.5;
        const holder = new THREE.Group();
        holder.add(frame, glass);
        this.overlay.add(holder);
        const camera = new THREE.PerspectiveCamera(spec.fov, spec.width / spec.height, 0.3, 140);
        camera.rotation.order = 'YXZ';
        return { spec, target, camera, holder, w, h };
      });
    }

    // Places the mirrors on a screen of the given size (pixels, y up from the bottom).
    layout(width, height) {
      Object.assign(this.overlayCamera, { left: 0, right: width, top: height, bottom: 0 });
      this.overlayCamera.updateProjectionMatrix();
      for (const m of this.mirrors) {
        const top = height - MARGIN - m.h / 2;
        const x = m.spec.name === 'rear' ? width / 2
          : m.spec.name === 'left' ? MARGIN + m.w / 2
            : width - MARGIN - m.w / 2;
        m.holder.position.set(x, m.spec.name === 'rear' ? top : top - 40, 0);
      }
    }

    // Draws the pictures of the mirrors whose turn it is (all of them the first time).
    // Call every frame before rendering the main view.
    renderViews(scene, car) {
      const frame = this.frame++;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      for (const m of this.mirrors) {
        if (frame > 0 && (m.spec.name === 'rear') !== (frame % 2 === 0)) continue;
        const [mx, my, mz] = mountOf(car.spec, m.spec.name);
        // Mirrors ride on the car: lifted by the ground height and tilted with the nose.
        const lift = mz * Math.tan(car.pitch || 0);
        m.camera.position.set(car.x + mx * cos + mz * sin, (car.y || 0) + my + lift, car.z - mx * sin + mz * cos);
        // A camera looks down its own -z, so heading + yaw makes it look backwards; nose up
        // means the mirrors look a little down behind.
        m.camera.rotation.set(-(car.pitch || 0), car.heading + m.spec.yaw, 0);
        this.renderer.setRenderTarget(m.target);
        this.renderer.clear();
        this.renderer.render(scene, m.camera);
      }
      this.renderer.setRenderTarget(null);
    }

    // Draws the mirrors on top of the main view.
    drawOverlay() {
      this.renderer.clearDepth();
      this.renderer.render(this.overlay, this.overlayCamera);
    }
  }

  Object.assign(ED, { Mirrors, mirrorMount: mountOf });
})(globalThis.EndlessDrive = globalThis.EndlessDrive || {});
