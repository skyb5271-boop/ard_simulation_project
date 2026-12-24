/* CircuitLab 3D board viewer — interactive Three.js scene for the Arduino UNO.
   Built from the arduino-viewer scene and improved for CircuitLab:
   - theme-aware stage (light/dark) instead of a fixed dark backdrop
   - camera presets with smooth transitions (hero, top, ports)
   - colour-coded pin markers with hover tooltips and live logic brightness
   - simulation-driven status LEDs (ON, L on D13/PWM, TX/RX flashes)
   - soft contact shadow, tighter studio lighting, resizes with the panel */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createArduinoUno, ARDUINO_UNO_PINS, BOARD } from './arduino-uno.js';

const VIEWS = {
  hero: { pos: [86, 74, 102], target: [0, 4, 2], up: [0, 1, 0] },
  top: { pos: [0, 172, 0.001], target: [0, 0, 0], up: [0, 0, -1] },
  ports: { pos: [-104, 48, 58], target: [-17, 6, -2], up: [0, 1, 0] },
};

const THEMES = {
  dark: {
    bg: 0x0d1420,
    ground: 0x101925,
    gridMajor: 0x2a3e57,
    gridMinor: 0x1b2a3d,
    hemiSky: 0xbfe3ff,
    hemiGround: 0x0a0d12,
    contact: 0.55,
  },
  light: {
    bg: 0xe8eef5,
    ground: 0xf1f5fa,
    gridMajor: 0xb7c6d9,
    gridMinor: 0xd4dee9,
    hemiSky: 0xffffff,
    hemiGround: 0x8d9aac,
    contact: 0.32,
  },
};

const PIN_COLORS = {
  digital: 0x36d17a,
  pwm: 0xb07cff,
  analog: 0x4b9bff,
  power: 0xff5a4d,
  ground: 0x9fb0c4,
  other: 0xffc857,
};

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function contactShadowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv);
  return tex;
}

export class Arduino3DViewer {
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = opts || {};
    this.tip = this.opts.tip || null;
    this.failed = false;
    this.visible = false;
    this.running = false;
    this.markersVisible = true;
    this.hover = null;
    this.pulses = { tx: 0, rx: 0 };
    this.tween = null;
    this.state = { power: false, pins: {} };
    this._lastTime = 0;

    try {
      this._init();
    } catch (err) {
      this.failed = true;
      const msg = (err && err.message) || String(err);
      if (this.opts.onFatal) this.opts.onFatal(msg);
      return;
    }

    this._onResize = () => this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(this.container);
    } else {
      window.addEventListener('resize', this._onResize);
    }
    this._frame = this._frame.bind(this);
    this.setTheme(this.opts.dark ? 'dark' : 'light');
  }

  _init() {
    const container = this.container;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      throw new Error('WebGL is not available');
    }
    if (!renderer) throw new Error('WebGL is not available');
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('aria-label', 'Arduino Uno 3D view');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 3000);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.minDistance = 34;
    controls.maxDistance = 420;
    controls.maxPolarAngle = Math.PI * 0.492;
    controls.autoRotateSpeed = 1.15;
    controls.addEventListener('start', () => {
      this.tween = null;
    });
    this.controls = controls;

    // ---------------------------------------------------------- lights
    const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x10141c, 0.8);
    scene.add(hemi);
    this.hemi = hemi;

    const key = new THREE.DirectionalLight(0xffffff, 2.35);
    key.position.set(64, 128, 58);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 400;
    key.shadow.camera.left = -85;
    key.shadow.camera.right = 85;
    key.shadow.camera.top = 85;
    key.shadow.camera.bottom = -85;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 3;
    scene.add(key);
    this.keyLight = key;

    const fill = new THREE.DirectionalLight(0x9cc4ff, 0.62);
    fill.position.set(-95, 55, -65);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffffff, 0.5);
    rim.position.set(-15, 26, 118);
    scene.add(rim);

    // ---------------------------------------------------------- ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.95, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.16;
    ground.receiveShadow = true;
    scene.add(ground);
    this.ground = ground;

    this.gridHolder = new THREE.Group();
    scene.add(this.gridHolder);

    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(118, 98),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(0, 0.12, 0);
    contact.renderOrder = 1;
    scene.add(contact);
    this.contact = contact;

    // ---------------------------------------------------------- board
    const board = createArduinoUno();
    scene.add(board);
    this.board = board;
    const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
    if (board.userData && board.userData.setAnisotropy) board.userData.setAnisotropy(maxAniso);
    this.leds = board.userData.materials;

    // ---------------------------------------------------- pin markers
    const markerGroup = new THREE.Group();
    scene.add(markerGroup);
    this.markerGroup = markerGroup;
    this.markers = [];
    this._markerGeo = new THREE.SphereGeometry(1.2, 16, 12);
    ARDUINO_UNO_PINS.forEach((pin) => {
      const baseColor = PIN_COLORS[pin.kind] || PIN_COLORS.digital;
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(this._markerGeo, mat);
      mesh.position.set(pin.x, pin.y + 1.55, pin.z);
      mesh.userData.pin = pin;
      markerGroup.add(mesh);
      this.markers.push({ mesh, pin, mat, baseColor: new THREE.Color(baseColor), level: 0 });
    });
    this._markerMeshes = this.markers.map((m) => m.mesh);

    // ------------------------------------------------------- pointer
    this._ray = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    const canvas = renderer.domElement;
    canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    canvas.addEventListener('pointerleave', () => this._hideTip());

    // aim the camera at the hero view
    this._snapView('hero');
  }

  /* ---------------------------------------------------------- camera */

  _snapView(name) {
    const v = VIEWS[name] || VIEWS.hero;
    this.camera.up.set(v.up[0], v.up[1], v.up[2]);
    this.camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
    this.controls.target.set(v.target[0], v.target[1], v.target[2]);
    this.controls.update();
    this.tween = null;
  }

  _animateTo(name) {
    const v = VIEWS[name] || VIEWS.hero;
    this.tween = {
      ms: 520,
      start: null,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      fromUp: this.camera.up.clone(),
      toPos: new THREE.Vector3(v.pos[0], v.pos[1], v.pos[2]),
      toTarget: new THREE.Vector3(v.target[0], v.target[1], v.target[2]),
      toUp: new THREE.Vector3(v.up[0], v.up[1], v.up[2]),
    };
  }

  resetView() {
    this.controls.autoRotate = false;
    this._animateTo('hero');
  }

  topView() {
    this.controls.autoRotate = false;
    this._animateTo('top');
  }

  portsView() {
    this.controls.autoRotate = false;
    this._animateTo('ports');
  }

  setAutoRotate(on) {
    if (on) this.tween = null;
    this.controls.autoRotate = !!on;
  }

  /* ---------------------------------------------------------- theme */

  setTheme(theme) {
    const palette = theme === 'dark' ? THEMES.dark : THEMES.light;
    this.theme = theme === 'dark' ? 'dark' : 'light';
    const bg = new THREE.Color(palette.bg);
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg.getHex(), 460, 980);
    this.ground.material.color.setHex(palette.ground);
    this.hemi.color.setHex(palette.hemiSky);
    this.hemi.groundColor.setHex(palette.hemiGround);
    this.contact.material.opacity = palette.contact;
    if (this.grid) {
      this.gridHolder.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
    }
    const grid = new THREE.GridHelper(300, 60, palette.gridMajor, palette.gridMinor);
    grid.position.y = -0.1;
    grid.material.transparent = true;
    grid.material.opacity = 0.75;
    this.gridHolder.add(grid);
    this.grid = grid;
  }

  /* ---------------------------------------------------------- markers */

  setMarkers(on) {
    this.markersVisible = !!on;
    this.markerGroup.visible = this.markersVisible;
    if (!this.markersVisible) this._hideTip();
  }

  /* ---------------------------------------------------------- tooltip */

  _formatPin(pin) {
    if (this.opts.formatPin) {
      try {
        return this.opts.formatPin(pin);
      } catch (e) {
        /* fall through to the default label */
      }
    }
    return pin.name;
  }

  _onPointerMove(e) {
    if (!this.markersVisible) {
      this._hideTip();
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this._pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this._pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this._ray.setFromCamera(this._pointer, this.camera);
    const hit = this._ray.intersectObjects(this._markerMeshes, false)[0];
    if (hit) {
      const mesh = hit.object;
      const found = this.markers.find((m) => m.mesh === mesh);
      if (this.hover && this.hover !== found) this.hover.mesh.scale.setScalar(1);
      this.hover = found || null;
      if (found) found.mesh.scale.setScalar(1.38);
      if (this.tip) {
        this.tip.textContent = this._formatPin(mesh.userData.pin);
        this.tip.style.left = e.clientX + 14 + 'px';
        this.tip.style.top = e.clientY + 16 + 'px';
        this.tip.style.opacity = '1';
      }
    } else {
      this._hideTip();
    }
  }

  _hideTip() {
    if (this.hover) {
      this.hover.mesh.scale.setScalar(1);
      this.hover = null;
    }
    if (this.tip) this.tip.style.opacity = '0';
  }

  /* ---------------------------------------------------------- live */

  updateLive(state) {
    if (!state) return;
    this.state = state;
    this._applyLive();
  }

  pulse(kind) {
    if (kind === 'tx' || kind === 'rx') this.pulses[kind] = 1;
  }

  _applyLive() {
    const { leds } = this;
    if (!leds) return;
    const st = this.state || { power: false, pins: {} };
    const pins = st.pins || {};
    const powered = !!st.power;

    leds.on.emissiveIntensity = powered ? 1.9 : 0.04;
    const lDuty = powered ? Math.max(0, Math.min(1, (pins.D13 || 0) / 255)) : 0;
    leds.l.emissiveIntensity = 0.04 + lDuty * 2.1;
    leds.tx.emissiveIntensity = 0.04 + Math.max(0, Math.min(1, this.pulses.tx)) * 2.2;
    leds.rx.emissiveIntensity = 0.04 + Math.max(0, Math.min(1, this.pulses.rx)) * 2.2;

    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i];
      let duty = 0;
      if (powered) {
        const lv = pins[m.pin.runtimeId];
        if (lv != null) duty = Math.max(0, Math.min(1, lv / 255));
        if (m.pin.kind === 'ground') duty = 0.06;
        else if (m.pin.kind === 'power' && m.pin.runtimeId !== '5V' && m.pin.runtimeId !== 'VIN') {
          duty = m.pin.runtimeId === '3V3' ? 0.7 : 0.9;
        }
      }
      m.level = duty;
      const boost = this.hover === m ? 1.4 : 1;
      m.mat.emissiveIntensity = (0.28 + duty * 1.55) * boost;
      if (this.hover !== m) m.mesh.scale.setScalar(1 + duty * 0.18);
    }
  }

  /* ---------------------------------------------------------- render */

  resize() {
    if (!this.renderer) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setVisible(visible) {
    if (this.failed) return;
    const on = !!visible;
    if (on === this.visible) {
      if (on && !this.running) this._start();
      return;
    }
    this.visible = on;
    if (on) this._start();
    else this._stop();
  }

  _start() {
    if (this.running || this.failed) return;
    this.running = true;
    this.resize();
    this._lastTime = 0;
    this._applyLive();
    this.renderer.setAnimationLoop(this._frame);
  }

  _stop() {
    if (!this.running) return;
    this.running = false;
    this.renderer.setAnimationLoop(null);
    this._hideTip();
  }

  _frame(time) {
    if (!this.visible || this.failed) return;
    const now = typeof time === 'number' ? time : performance.now();
    const dt = this._lastTime ? Math.min(0.1, (now - this._lastTime) / 1000) : 0.016;
    this._lastTime = now;

    // camera tween — timed against the wall clock so a slow frame rate (or a
    // headless renderer) still finishes in ms rather than stretching it out.
    if (this.tween) {
      const tw = this.tween;
      if (tw.start == null) tw.start = now;
      const k = easeInOutCubic(Math.max(0, Math.min(1, (now - tw.start) / tw.ms)));
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      this.camera.up.lerpVectors(tw.fromUp, tw.toUp, k);
      if (this.camera.up.lengthSq() > 1e-6) this.camera.up.normalize();
      if (k >= 1) {
        this.camera.up.copy(tw.toUp);
        this.tween = null;
      }
    }

    // TX/RX pulse decay
    let pulsesChanged = false;
    ['tx', 'rx'].forEach((kind) => {
      if (this.pulses[kind] > 0.001) {
        this.pulses[kind] *= Math.exp(-dt * 11);
        if (this.pulses[kind] < 0.01) this.pulses[kind] = 0;
        pulsesChanged = true;
      }
    });
    if (pulsesChanged && this.leds && this.leds.tx) {
      const base = 0.04;
      this.leds.tx.emissiveIntensity = base + Math.max(0, Math.min(1, this.pulses.tx)) * 2.2;
      this.leds.rx.emissiveIntensity = base + Math.max(0, Math.min(1, this.pulses.rx)) * 2.2;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this._stop();
    if (this._ro) this._ro.disconnect();
    else window.removeEventListener('resize', this._onResize);
    if (this.controls && this.controls.dispose) this.controls.dispose();
    if (this.renderer) {
      if (this.renderer.domElement && this.renderer.domElement.parentNode) {
        this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
      }
      this.renderer.dispose();
    }
  }
}

export { ARDUINO_UNO_PINS, BOARD };
