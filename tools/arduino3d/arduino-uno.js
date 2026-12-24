/* CircuitLab 3D board — Arduino UNO R3 procedural model.
   Adapted and extended from the arduino-viewer design (mm units, Y up).

   Improvements over the original viewer model:
   - rounded PCB outline with an extruded body instead of a sharp box
   - a painted PCB texture: copper traces, vias, silkscreen labels, pin
     numbers and the Arduino infinity / UNO logo
   - rounded (bevelled) USB-B shell and barrel jack with a real cavity + pin
   - socketed DIP-28 with legs, pin-1 dimple and 28-pin layout
   - QFP ATmega16U2 with gull-wing legs, SOT-223 regulator, crystal can,
     banded resistors, electrolytic capacitors with polarity marks
   - female headers with gold pads and dark sockets
   - four status LEDs (ON, L, TX, RX) exposed as materials so the viewer can
     drive them from the running simulation. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const BOARD = { W: 68.6, D: 53.4, T: 1.6 };

const W = BOARD.W;
const D = BOARD.D;
const T = BOARD.T;

const PITCH = 2.54;
const HEADER_H = 8.5;
const HEADER_DEPTH = 5.0;
const HEADER_TOP = T + HEADER_H;

const DIGITAL = {
  count: 14,
  centerX: 12,
  z: -D / 2 + 4.5,
  names: [
    'D0/RX',
    'D1/TX',
    'D2',
    'D3~',
    'D4~',
    'D5~',
    'D6~',
    'D7~',
    'D8~',
    'D9~',
    'D10~',
    'D11~',
    'D12~',
    'D13~',
  ],
};

const POWER = {
  count: 14,
  centerX: -4.2,
  z: D / 2 - 4.5,
  names: ['IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'GND3'],
};

const POWER_KINDS = [
  'power',
  'other',
  'power',
  'power',
  'ground',
  'ground',
  'power',
  'analog',
  'analog',
  'analog',
  'analog',
  'analog',
  'analog',
  'ground',
];

const PWM_DIGITAL = new Set([3, 5, 6, 9, 10, 11]);

const firstPin = (h) => h.centerX - ((h.count - 1) * PITCH) / 2;

/** Pin table — one source of truth for markers, tooltips and live states. */
export const ARDUINO_UNO_PINS = [];
DIGITAL.names.forEach((name, i) => {
  ARDUINO_UNO_PINS.push({
    name,
    label: 'D' + i,
    kind: PWM_DIGITAL.has(i) ? 'pwm' : 'digital',
    runtimeId: 'D' + i,
    board: 'digital',
    x: +(firstPin(DIGITAL) + i * PITCH).toFixed(2),
    y: HEADER_TOP,
    z: DIGITAL.z,
  });
});
POWER.names.forEach((name, i) => {
  ARDUINO_UNO_PINS.push({
    name,
    label: name === 'GND3' ? 'GND' : name,
    kind: POWER_KINDS[i],
    runtimeId: name === 'GND3' ? 'GND2' : name,
    board: 'power',
    x: +(firstPin(POWER) + i * PITCH).toFixed(2),
    y: HEADER_TOP,
    z: POWER.z,
  });
});

const CHIP = { x: 2, z: 4.5, len: 36, wid: 14 };

/* --------------------------------------------------------------- PCB art */

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/* Draw the whole top side of the PCB onto a canvas: solder mask, traces,
   vias, silkscreen text and the Arduino logo. Mapped 1:1 to the board. */
function paintBoardTexture() {
  const S = 20; // px per mm
  const cw = Math.round(W * S);
  const ch = Math.round(D * S);
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  const ctx = cv.getContext('2d');
  const X = (x) => (x + W / 2) * S;
  const Y = (z) => (z + D / 2) * S;
  const MM = (v) => v * S;

  ctx.save();
  roundRectPath(ctx, 0.5, 0.5, cw - 1, ch - 1, MM(2.2));
  ctx.clip();

  // Solder mask with a soft vertical sheen.
  const base = ctx.createLinearGradient(0, 0, cw, ch);
  base.addColorStop(0, '#1e6bb9');
  base.addColorStop(0.5, '#1b5fa8');
  base.addColorStop(1, '#154f8d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, cw, ch);

  // Very faint fibre noise so the board is not a flat colour field.
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 260; i++) {
    const px = (i * 197.3) % cw;
    const py = (i * 331.7) % ch;
    ctx.fillRect(px, py, 2, 1);
  }
  ctx.globalAlpha = 1;

  // ------------------------------------------------------------- traces
  const line = (pts, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = MM(width);
    ctx.beginPath();
    pts.forEach(([x, z], i) => {
      if (i) ctx.lineTo(X(x), Y(z));
      else ctx.moveTo(X(x), Y(z));
    });
    ctx.stroke();
  };
  const trace = (pts, wide) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    line(pts, wide ? 0.74 : 0.58, '#0a3159');
    line(pts, wide ? 0.48 : 0.36, '#6cc0ff');
  };

  // Digital fan-out: header pins down, 45 deg run to the DIP pins.
  const dz0 = DIGITAL.z + 4.6;
  for (let i = 0; i < 14; i++) {
    const px = firstPin(DIGITAL) + i * PITCH;
    const tx = CHIP.x - 16.25 + i * 2.5;
    const z1 = -13.4;
    const z2 = z1 + Math.abs(tx - px);
    trace([
      [px, dz0],
      [px, z1],
      [tx, Math.min(z2, -3.9)],
      [tx, CHIP.z - 8.0],
    ]);
  }

  // Analog fan-out: A0..A5 to the bottom DIP pins.
  const pAnalogs = [7, 8, 9, 10, 11, 12];
  pAnalogs.forEach((idx, i) => {
    const px = firstPin(POWER) + idx * PITCH;
    const tx = -2 + i * 2.5;
    const z0 = POWER.z - 4.9;
    const z1 = POWER.z - 6.4;
    const z2 = z1 - Math.abs(tx - px);
    trace([
      [px, z0],
      [px, z1],
      [tx, Math.max(z2, CHIP.z + 8.0)],
      [tx, CHIP.z + 8.2],
    ]);
  });

  // Power / ground runs (visibly wider), routed to the power header pins.
  const pwrX = (i) => firstPin(POWER) + i * PITCH;
  trace(
    [
      [-23.4, 15.0],
      [pwrX(3), 15.0],
      [pwrX(3), 17.2],
      [pwrX(3), POWER.z - 4.9],
    ],
    true
  );
  trace(
    [
      [-15.0, 14.8],
      [-17.9, 12.0],
      [-17.9, 8.2],
    ],
    true
  );
  trace(
    [
      [pwrX(4), 18.4],
      [pwrX(4), POWER.z - 4.9],
    ],
    true
  );
  trace(
    [
      [pwrX(5), 18.4],
      [pwrX(5), POWER.z - 4.9],
    ],
    true
  );
  trace(
    [
      [pwrX(2), 15.9],
      [pwrX(2), POWER.z - 4.9],
    ],
    true
  );
  trace([
    [-22.0, -9.5],
    [-18.2, -9.5],
    [-17.2, -8.5],
  ]);
  trace([
    [-22.0, -20.0],
    [-18.4, -20.0],
    [-17.4, -19.0],
  ]);
  trace([
    [22.5, -2.0],
    [21.4, -4.2],
    [21.4, -9.0],
  ]);
  trace([
    [26.5, 2.4],
    [26.5, 4.2],
    [29.0, 6.7],
  ]);

  // --------------------------------------------------------------- vias
  const via = (x, z) => {
    ctx.beginPath();
    ctx.arc(X(x), Y(z), MM(1.25), 0, Math.PI * 2);
    ctx.fillStyle = '#e6c15a';
    ctx.fill();
    ctx.lineWidth = MM(0.16);
    ctx.strokeStyle = '#7a5a12';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(X(x), Y(z), MM(0.58), 0, Math.PI * 2);
    ctx.fillStyle = '#0b1522';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(X(x) - MM(0.26), Y(z) - MM(0.26), MM(0.24), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,244,200,0.6)';
    ctx.fill();
  };
  [
    [firstPin(DIGITAL) + 1 * PITCH + 1.27, DIGITAL.z + 6.3],
    [firstPin(DIGITAL) + 5 * PITCH + 1.27, DIGITAL.z + 6.3],
    [firstPin(DIGITAL) + 10 * PITCH + 1.27, DIGITAL.z + 6.3],
    [firstPin(POWER) + 1 * PITCH + 1.27, POWER.z - 6.1],
    [firstPin(POWER) + 6 * PITCH + 1.27, POWER.z - 6.1],
    [-19.2, -5.6],
    [-19.2, 6.4],
    [22.6, 13.6],
    [12.6, -6.4],
    [-12.6, 10.8],
    [8.4, 11.4],
    [-8.2, -8.4],
    [5.6, -8.6],
    [31.2, 2.8],
    [-30.2, -9.0],
    [-30.2, 5.6],
  ].forEach(([x, z]) => via(x, z));

  // --------------------------------------------------------- silkscreen
  ctx.fillStyle = '#f2f8fd';
  ctx.strokeStyle = '#f2f8fd';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const silk = (text, x, z, mm, weight, alpha) => {
    ctx.globalAlpha = alpha == null ? 0.95 : alpha;
    ctx.font = `${weight || 'bold'} ${Math.round(MM(mm) * 1.35)}px "Helvetica Neue", Arial, Helvetica, sans-serif`;
    ctx.fillText(text, X(x), Y(z));
    ctx.globalAlpha = 1;
  };

  DIGITAL.names.forEach((n, i) => {
    const num = n.match(/\d+/)[0];
    silk(num, firstPin(DIGITAL) + i * PITCH, DIGITAL.z + 3.25, 1.2);
  });
  POWER.names.forEach((n, i) => {
    let t = '';
    if (n === 'GND1' || n === 'GND2' || n === 'GND3') t = 'GND';
    else if (n.startsWith('A')) t = n;
    else if (n === 'IOREF' || n === 'RESET') t = n;
    else if (n === 'VIN') t = 'VIN';
    else t = n;
    const mm =
      n === 'IOREF' || n === 'RESET'
        ? 0.62
        : n.startsWith('A')
          ? 0.86
          : n === '3V3' || n === '5V' || n === 'VIN'
            ? 0.8
            : 0.78;
    silk(t, firstPin(POWER) + i * PITCH, POWER.z - 3.25, mm);
  });

  silk('DIGITAL (PWM~)', 7.2, -14.4, 1.05);
  silk('POWER', 18.6, 23.3, 1.05);
  silk('ANALOG IN', 20.2, 20.6, 1.05);
  silk('16.000', 8.2, -12.0, 0.9);
  silk('RESET', -18.3, -16.9, 0.82);
  silk('ICSP', 26.5, 3.0, 0.82);
  silk('ON', 29.1, -12.5, 0.85);
  silk('L', 29.1, -7.6, 0.95);
  silk('TX', 19.8, -15.7, 0.78);
  silk('RX', 16.2, -15.7, 0.78);

  // ICSP outline box with a pin-1 notch.
  ctx.lineWidth = MM(0.22);
  ctx.strokeStyle = '#f2f8fd';
  ctx.strokeRect(X(21.6), Y(-4.9), MM(9.8), MM(6.8));
  ctx.fillStyle = '#f2f8fd';
  ctx.beginPath();
  ctx.arc(X(22.6), Y(-4.1), MM(0.36), 0, Math.PI * 2);
  ctx.fill();

  // Arduino infinity logo + UNO wordmark.
  const lcx = 26.2;
  const lcz = 6.0;
  const lw = 4.4;
  ctx.lineWidth = MM(0.72);
  ctx.strokeStyle = '#f2f8fd';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(X(lcx), Y(lcz));
  ctx.bezierCurveTo(X(lcx - 1.0), Y(lcz - 3.2), X(lcx - lw), Y(lcz - 3.2), X(lcx - lw), Y(lcz));
  ctx.bezierCurveTo(X(lcx - lw), Y(lcz + 3.2), X(lcx - 1.0), Y(lcz + 3.2), X(lcx), Y(lcz));
  ctx.bezierCurveTo(X(lcx + 1.0), Y(lcz - 3.2), X(lcx + lw), Y(lcz - 3.2), X(lcx + lw), Y(lcz));
  ctx.bezierCurveTo(X(lcx + lw), Y(lcz + 3.2), X(lcx + 1.0), Y(lcz + 3.2), X(lcx), Y(lcz));
  ctx.stroke();
  // minus inside the left lobe, plus inside the right lobe
  ctx.lineWidth = MM(0.42);
  ctx.beginPath();
  ctx.moveTo(X(lcx - 3.5), Y(lcz + 0.55));
  ctx.lineTo(X(lcx - 2.1), Y(lcz + 0.55));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X(lcx + 2.8), Y(lcz + 0.55));
  ctx.lineTo(X(lcx + 3.9), Y(lcz + 0.55));
  ctx.moveTo(X(lcx + 3.35), Y(lcz + 0.0));
  ctx.lineTo(X(lcx + 3.35), Y(lcz + 1.1));
  ctx.stroke();

  silk('ARDUINO', 26.2, 10.6, 1.45);
  silk('UNO', 26.2, 15.0, 4.1);

  ctx.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* --------------------------------------------------------------- helpers */

function rbox(w, h, d, r, mat, x, y, z, group) {
  const radius = Math.min(r, Math.min(w, h, d) / 2 - 0.01);
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.02, radius)), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function makeLed(size, lensMat, group, x, z) {
  const baseH = 0.9;
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.6 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(size * 1.26, size * 1.26, baseH, 20), baseMat);
  base.position.set(x, T + baseH / 2, z);
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const lensH = size * 1.55;
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(size, size, lensH, 20), lensMat);
  lens.position.set(x, T + baseH + lensH / 2, z);
  lens.castShadow = true;
  group.add(lens);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(size, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    lensMat
  );
  dome.position.set(x, T + baseH + lensH, z);
  group.add(dome);
  return { base, lens, dome };
}

function makeResistor(group, x, z, bandColors) {
  const bodyLen = 6.0;
  const r = 1.05;
  const g = new THREE.Group();
  g.position.set(x, T + r + 0.25, z);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd8bd8d, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, bodyLen, 14), bodyMat);
  body.rotation.x = Math.PI / 2;
  body.castShadow = true;
  g.add(body);
  // end caps
  const capMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.75, roughness: 0.35 });
  [-1, 1].forEach((s) => {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.9, 12), capMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = s * (bodyLen / 2 + 0.45);
    g.add(cap);
    const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.4, 8), capMat);
    lead.rotation.x = Math.PI / 2;
    lead.position.z = s * (bodyLen / 2 + 1.5);
    g.add(lead);
  });
  // colour bands
  const offsets = [-1.55, -0.75, 0.05, 0.95];
  offsets.forEach((o, i) => {
    const mat = new THREE.MeshStandardMaterial({ color: bandColors[i] || 0x3a2a1a, roughness: 0.5 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.035, r + 0.035, 0.38, 14), mat);
    band.rotation.x = Math.PI / 2;
    band.position.z = o;
    g.add(band);
  });
  g.traverse((n) => {
    if (n.isMesh) {
      n.castShadow = true;
      n.receiveShadow = true;
    }
  });
  group.add(g);
}

/* --------------------------------------------------------------- model */

export function createArduinoUno() {
  const g = new THREE.Group();
  g.name = 'ArduinoUno';

  const matPcb = new THREE.MeshStandardMaterial({ color: 0x1a5da6, roughness: 0.58, metalness: 0.12 });
  const matBlack = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.52 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x070a0e, roughness: 0.7 });
  const matChip = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.48 });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.9, roughness: 0.28 });
  const matSilver = new THREE.MeshStandardMaterial({ color: 0xdadde2, metalness: 0.85, roughness: 0.32 });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xd9b23c, metalness: 0.95, roughness: 0.25 });
  const matResin = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.45 });
  const matCeramic = new THREE.MeshStandardMaterial({ color: 0xd9c58c, roughness: 0.6 });
  const matRedBtn = new THREE.MeshStandardMaterial({ color: 0xd95332, roughness: 0.4 });

  // --- PCB: rounded outline, extruded 1.6 mm -----------------------------
  const shape = new THREE.Shape();
  const hw = W / 2;
  const hd = D / 2;
  const cr = 2.2;
  shape.moveTo(-hw + cr, -hd);
  shape.lineTo(hw - cr, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + cr);
  shape.lineTo(hw, hd - cr);
  shape.quadraticCurveTo(hw, hd, hw - cr, hd);
  shape.lineTo(-hw + cr, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - cr);
  shape.lineTo(-hw, -hd + cr);
  shape.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
  const pcbGeo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 8 });
  pcbGeo.rotateX(-Math.PI / 2);
  const pcb = new THREE.Mesh(pcbGeo, matPcb);
  pcb.castShadow = true;
  pcb.receiveShadow = true;
  g.add(pcb);

  // Painted top side (traces, vias, silkscreen, logo).
  const boardTex = paintBoardTexture();
  const topMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    roughness: 0.55,
    metalness: 0.12,
    transparent: true,
    depthWrite: true,
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(W, D), topMat);
  top.rotation.x = -Math.PI / 2;
  top.position.y = T + 0.02;
  top.receiveShadow = true;
  g.add(top);

  // --- mounting holes: dark bore + gold ring -----------------------------
  const holeInset = 3.0;
  [
    [-hw + holeInset, -hd + holeInset],
    [hw - holeInset, -hd + holeInset],
    [-hw + holeInset, hd - holeInset],
    [hw - holeInset, hd - holeInset],
  ].forEach(([x, z]) => {
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.32, T + 0.08, 24), matDark);
    bore.position.set(x, T / 2, z);
    g.add(bore);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.32, 1.95, 28), matGold);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, T + 0.035, z);
    g.add(ring);
    const ringInner = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.36, 28), matMetal);
    ringInner.rotation.x = -Math.PI / 2;
    ringInner.position.set(x, T + 0.04, z);
    g.add(ringInner);
  });

  // --- USB-B socket (silver shell, dark cavity) --------------------------
  const usbX = -hw + 6.4;
  rbox(12.5, 11, 16, 0.9, matSilver, usbX, T + 5.5, -15, g);
  rbox(3.1, 8.8, 12.2, 0.35, matDark, -hw + 0.55, T + 5.5, -15, g);
  // inner tongue of the USB-B socket
  rbox(1.6, 2.4, 9.6, 0.2, matBlack, -hw + 0.8, T + 5.5, -15, g);
  // slight seam on the shell top
  rbox(10.2, 0.25, 0.6, 0.1, matMetal, usbX + 0.4, T + 11.02, -15, g);

  // --- DC barrel jack ----------------------------------------------------
  const jackX = -hw + 6.8;
  rbox(10.0, 11.2, 14.6, 1.1, matBlack, jackX, T + 5.6, 14.2, g);
  const jackHole = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.35, 2.8, 24), matDark);
  jackHole.rotation.z = Math.PI / 2;
  jackHole.position.set(-hw + 1.4, T + 6.4, 14.2);
  g.add(jackHole);
  const jackPin = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 4.2, 12), matMetal);
  jackPin.rotation.z = Math.PI / 2;
  jackPin.position.set(-hw + 2.0, T + 6.4, 14.2);
  g.add(jackPin);
  const jackRing = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.35, 10, 26), matMetal);
  jackRing.rotation.y = Math.PI / 2;
  jackRing.position.set(-hw + 0.18, T + 6.4, 14.2);
  g.add(jackRing);

  // --- reset button ------------------------------------------------------
  const resetX = -18.3;
  const resetZ = -22.1;
  rbox(7.2, 2.3, 7.2, 0.55, matSilver, resetX, T + 1.15, resetZ, g);
  const rstBtn = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 2.5, 20), matRedBtn);
  rstBtn.position.set(resetX, T + 2.3 + 1.25, resetZ);
  rstBtn.castShadow = true;
  g.add(rstBtn);
  const rstCap = new THREE.Mesh(
    new THREE.SphereGeometry(2.05, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    matRedBtn
  );
  rstCap.position.set(resetX, T + 2.3 + 2.5, resetZ);
  rstCap.scale.y = 0.35;
  g.add(rstCap);

  // --- ATmega328P-PU DIP-28 in a socket ----------------------------------
  const cx = CHIP.x;
  const cz = CHIP.z;
  rbox(38.6, 3.2, 16.3, 0.9, matBlack, cx, T + 1.6, cz, g); // socket
  rbox(35.9, 4.3, 13.7, 0.6, matChip, cx, T + 3.2 + 2.15, cz, g); // chip body

  // Chip marking printed on the DIP package top.
  const chipCv = document.createElement('canvas');
  chipCv.width = 512;
  chipCv.height = 110;
  const chipCtx = chipCv.getContext('2d');
  chipCtx.textAlign = 'center';
  chipCtx.textBaseline = 'middle';
  chipCtx.fillStyle = 'rgba(226, 232, 240, 0.94)';
  chipCtx.font = 'bold 50px "Helvetica Neue", Arial, Helvetica, sans-serif';
  chipCtx.fillText('ATMEGA328P-PU', 256, 40);
  chipCtx.fillStyle = 'rgba(196, 205, 216, 0.85)';
  chipCtx.font = '600 26px "Helvetica Neue", Arial, Helvetica, sans-serif';
  chipCtx.fillText('ARDUINO  16 MHz', 256, 84);
  const chipTex = new THREE.CanvasTexture(chipCv);
  chipTex.colorSpace = THREE.SRGBColorSpace;
  const chipLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(27, 5.8),
    new THREE.MeshBasicMaterial({ map: chipTex, transparent: true, depthWrite: false })
  );
  chipLabel.rotation.x = -Math.PI / 2;
  chipLabel.position.set(cx, T + 3.2 + 4.34, cz);
  g.add(chipLabel);

  const legMat = matMetal;
  for (let i = 0; i < 14; i++) {
    const lx = cx - 16.25 + i * 2.5;
    [-1, 1].forEach((side) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 3.3, 0.65), legMat);
      leg.position.set(lx, T + 2.1, cz + side * 8.35);
      leg.castShadow = true;
      g.add(leg);
    });
  }
  // pin-1 dimple and notch
  const dimple = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.22, 16), matDark);
  dimple.position.set(cx - 16.4, T + 3.2 + 4.32, cz - 4.6);
  g.add(dimple);
  rbox(1.0, 0.24, 6.4, 0.1, matDark, cx - 17.95, T + 3.2 + 4.3, cz, g);

  // --- ATmega16U2 (QFP-32) -----------------------------------------------
  const u2x = -13.5;
  const u2z = -13.5;
  rbox(7.6, 1.6, 7.6, 0.35, matChip, u2x, T + 0.85, u2z, g);
  for (let i = 0; i < 8; i++) {
    const off = -3.5 + i * 1.0;
    [-1, 1].forEach((side) => {
      const legA = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 0.42), matSilver);
      legA.position.set(u2x + side * 4.15, T + 0.42, u2z + off);
      g.add(legA);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 1.05), matSilver);
      legB.position.set(u2x + off, T + 0.42, u2z + side * 4.15);
      g.add(legB);
    });
  }
  const u2dot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 10), matSilver);
  u2dot.position.set(u2x - 2.7, T + 1.72, u2z - 2.7);
  g.add(u2dot);

  // --- 16 MHz crystal can + ceramic caps ---------------------------------
  rbox(8.6, 3.1, 3.4, 0.6, matSilver, -2, T + 1.55, -12, g);
  rbox(6.4, 0.35, 2.1, 0.2, matMetal, -2, T + 3.18, -12, g);
  rbox(2.6, 1.8, 3.4, 0.25, matCeramic, -8.3, T + 0.9, -12, g);
  rbox(2.6, 1.8, 3.4, 0.25, matCeramic, 4.1, T + 0.9, -12, g);

  // --- electrolytic capacitors (can + dark top + polarity stripe) --------
  [-11.5, -3.5].forEach((x) => {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 7.4, 26), matSilver);
    can.position.set(x, T + 3.7, 14.8);
    can.castShadow = true;
    can.receiveShadow = true;
    g.add(can);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(3.04, 3.04, 0.42, 26), matBlack);
    lid.position.set(x, T + 7.42, 14.8);
    g.add(lid);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.4, 0.9), matDark);
    stripe.position.set(x - 3.05, T + 3.7, 14.8);
    g.add(stripe);
  });

  // --- SOT-223 voltage regulator (AMS1117) -------------------------------
  const regX = -19.6;
  const regZ = 16.2;
  rbox(6.2, 1.8, 3.4, 0.25, matBlack, regX, T + 0.95, regZ, g);
  rbox(4.0, 0.5, 1.4, 0.1, matSilver, regX, T + 1.55, regZ + 2.2, g); // heat tab
  [-1, 0, 1].forEach((i) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.38, 1.7), matSilver);
    leg.position.set(regX + i * 2.0, T + 0.38, regZ - 2.4);
    g.add(leg);
  });

  // --- three axial resistors with colour bands ---------------------------
  makeResistor(g, -21.2, -3.0, [0x7a4a1a, 0x111111, 0x111111, 0xd4af37]);
  makeResistor(g, -21.2, 3.4, [0xb02020, 0xb02020, 0x7a4a1a, 0xd4af37]);
  makeResistor(g, -21.2, 9.8, [0x7a4a1a, 0x111111, 0xb02020, 0xd4af37]);

  // --- pin headers: rounded strip, gold pads, dark sockets ---------------
  const padGeo = new THREE.BoxGeometry(1.72, 0.42, 1.72);
  const holeGeo = new THREE.BoxGeometry(1.06, 0.5, 1.06);
  const addHeader = (h) => {
    const len = h.count * PITCH + 1.9;
    rbox(len, HEADER_H, HEADER_DEPTH + 0.2, 0.45, matBlack, h.centerX, T + HEADER_H / 2, h.z, g);
    for (let i = 0; i < h.count; i++) {
      const x = firstPin(h) + i * PITCH;
      const pad = new THREE.Mesh(padGeo, matGold);
      pad.position.set(x, HEADER_TOP - 0.06, h.z);
      pad.castShadow = true;
      g.add(pad);
      const hole = new THREE.Mesh(holeGeo, matDark);
      hole.position.set(x, HEADER_TOP + 0.02, h.z);
      g.add(hole);
    }
  };
  addHeader(DIGITAL);
  addHeader(POWER);

  // --- ICSP 2x3 header ---------------------------------------------------
  rbox(9.0, 5.2, 6.2, 0.5, matBlack, 26.5, T + 2.6, -1.5, g);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.25, 3.6, 1.25), matGold);
      post.position.set(26.5 + (c - 1) * 2.54, T + 5.2 + 1.8, -1.5 + (r - 0.5) * 2.54);
      post.castShadow = true;
      g.add(post);
    }
  }

  // --- status LEDs (live materials exposed to the viewer) ----------------
  const onMat = new THREE.MeshStandardMaterial({
    color: 0x2fbf62,
    emissive: 0x25d45f,
    emissiveIntensity: 0.15,
    roughness: 0.25,
    metalness: 0.05,
  });
  const lMat = new THREE.MeshStandardMaterial({
    color: 0xffc23d,
    emissive: 0xffa800,
    emissiveIntensity: 0.15,
    roughness: 0.25,
    metalness: 0.05,
  });
  const txMat = new THREE.MeshStandardMaterial({
    color: 0xffc23d,
    emissive: 0xffa800,
    emissiveIntensity: 0.1,
    roughness: 0.25,
    metalness: 0.05,
  });
  const rxMat = new THREE.MeshStandardMaterial({
    color: 0xffc23d,
    emissive: 0xffa800,
    emissiveIntensity: 0.1,
    roughness: 0.25,
    metalness: 0.05,
  });
  makeLed(1.75, onMat, g, 25.4, -12.5);
  makeLed(1.75, lMat, g, 25.4, -7.6);
  makeLed(1.25, txMat, g, 19.8, -12.5);
  makeLed(1.25, rxMat, g, 16.2, -12.5);

  // Raise texture sharpness once the renderer is known.
  const textures = [boardTex, chipTex];
  g.userData = {
    type: 'arduino-uno',
    size: { ...BOARD },
    pins: ARDUINO_UNO_PINS.length,
    pinList: ARDUINO_UNO_PINS,
    materials: { on: onMat, l: lMat, tx: txMat, rx: rxMat },
    setAnisotropy(n) {
      const max = Math.max(1, Number(n) || 1);
      textures.forEach((t) => {
        t.anisotropy = max;
        t.needsUpdate = true;
      });
    },
  };
  return g;
}
