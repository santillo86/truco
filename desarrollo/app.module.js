<script type="module">
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion;
const ASSETS = window.TRUCO_ASSETS || {};
const qAxis = (axis, a) => new Q().setFromAxisAngle(axis, a);
const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);

/* ==========================================================================
   CONFIGURACIÓN PERSISTENTE
   ========================================================================== */
const STORE_KEY = 'truco-gestual-ajustes-v3';
const settings = { ...DEFAULT_SETTINGS };
try {
  const saved = localStorage.getItem(STORE_KEY);
  if (saved) Object.assign(settings, JSON.parse(saved));
  else {   // de la versión anterior se conservan solo los ajustes que no son del gesto (el gesto cambió y se recalibra)
    const old = JSON.parse(localStorage.getItem('truco-gestual-ajustes-v2') || '{}');
    for (const k of ['holderSide', 'turnSeconds', 'flor', 'timeoutRule', 'rivalVoice', 'volume', 'aimAssist']) if (k in old) settings[k] = old[k];
  }
} catch {}
const saveSettings = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch {} };

/* ==========================================================================
   3 · SONIDO — sintetizado (se puede reemplazar por grabaciones reales)
   ========================================================================== */
const Sound = {
  ctx: null, noise: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    const len = this.ctx.sampleRate * 0.5, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  },
  burst({ freq = 2400, q = 0.8, gain = 0.5, attack = 0.002, decay = 0.06, type = 'bandpass', delay = 0 }) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * settings.volume, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(c.destination); src.start(t, Math.random() * 0.3); src.stop(t + attack + decay + 0.02);
  },
  land(intensity = 0.7) {           // carta que cae sobre el paño: chasquido seco + golpe sordo + roce
    const k = 0.5 + 0.5 * intensity;
    this.burst({ freq: 3200, q: 0.7, gain: 0.32 * k, decay: 0.035 });
    this.burst({ freq: 420, q: 0.9, gain: 0.5 * k, decay: 0.05, type: 'lowpass' });
    this.burst({ freq: 1800, q: 0.5, gain: 0.08 * k, attack: 0.02, decay: 0.16, delay: 0.015 });
  },
  pick() { this.burst({ freq: 4200, q: 1.2, gain: 0.07, decay: 0.025 }); },
  sweep() { this.burst({ freq: 2200, q: 0.6, gain: 0.06, attack: 0.03, decay: 0.12 }); },
};

/* ==========================================================================
   4 · ESCENA 3D
   ========================================================================== */
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__TRUCO_TEST__ });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
const maxAniso = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

// Cámara: ojos de un jugador sentado, mirando al rival por encima de la mesa
const camera = new THREE.PerspectiveCamera(50, 1, 0.08, 5);
const CAM_POS = new V3(0, 0.44, 0.66), CAM_LOOK = new V3(0, 0.05, -0.38);
camera.position.copy(CAM_POS); camera.lookAt(CAM_LOOK);
const camR = new V3(), camU = new V3(), camF = new V3();
function updateCamBasis() {
  camera.updateMatrixWorld();
  camR.setFromMatrixColumn(camera.matrixWorld, 0); camU.setFromMatrixColumn(camera.matrixWorld, 1);
  camF.setFromMatrixColumn(camera.matrixWorld, 2).negate();
}
updateCamBasis();

// --- Encuadre: la foto de la mesa y la cámara 3D comparten el mismo cuadro (proporción 1,6) ---
// El cuadro "cubre" la pantalla; con el zoom de "mirar la mesa" se escala todo junto, sin perder la alineación.
// ¿Se abrió desde un teléfono? (o con ?celular en el link): modo celular, sin gestos (ver phone.js)
const IS_PHONE = new URLSearchParams(location.search).has('celular')
  || (window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600);
const PHONE_MODE = { net: false, four: false, st: 0, sb: 0 };   // lo actualiza phone.js (con un amigo / de a 4 / bordes de la pantalla)
const View = {
  ASPECT: 1.6, RIVAL_H: 0.53, FRIEND_FH: 1.15, friend: false,       // RIVAL_H: alto del video del rival (hasta un poco debajo del borde de la mesa)
  baseCam: camera.clone(), zoom: 1, until: 0, focus: { x: 0.5, y: 0.62 }, fw: 1, fh: 1, ox: 0, oy: 0, vw: 1, vh: 1,
  layout() {
    const vw = (this.vw = window.innerWidth), vh = (this.vh = window.innerHeight);
    if (IS_PHONE && this.phoneLayout(vw, vh)) return this.apply();
    if (vw / vh > this.ASPECT) { this.fw = vw; this.fh = vw / this.ASPECT; this.ox = 0; this.oy = vh - this.fh; }
    else { this.fh = vh; this.fw = vh * this.ASPECT; this.ox = (vw - this.fw) / 2; this.oy = 0; }
    // con un amigo, en una pantalla ancha la mesa no puede comerse el lugar de su cámara: se achica un poco
    // (la foto queda centrada y se funde con el fondo a los costados)
    const fit = this.friend && this.fh > vh * this.FRIEND_FH;
    if (fit) { this.fh = vh * this.FRIEND_FH; this.fw = this.fh * this.ASPECT; this.ox = (vw - this.fw) / 2; this.oy = vh - this.fh; }
    document.body.classList.toggle('friendFit', fit);
    this.apply();
  },
  // celular parado: arriba el lugar del rival (su cámara o el cartel de la compu), con el borde de la mesa justo debajo;
  // la mesa encuadrada de cerca para que las cartas jugadas se lean, y abajo, sobre el paño, tus cartas y los cantos
  phoneLayout(vw, vh) {
    document.body.classList.toggle('landscape', vw > vh);
    if (vw > vh) return false;
    const four = PHONE_MODE.four, st = PHONE_MODE.st || 0, sb = PHONE_MODE.sb || 0, RIM = 0.497;   // RIM: donde empieza la madera, en la foto de la mesa
    // tus cartas: lo más grandes que se pueda sin comerse la mesa
    const card = Math.round(Math.max(96, Math.min(178, vh * 0.215, (vw - 36) / 3 / 0.6455)));
    const ctl = Math.max(8, sb) + card + 10 + 6 + 6 + 40 + 6 + 40;    // qué te toca + tus cartas + cantos
    const bottom = vh - ctl - 8;                                       // hasta acá llega la zona de juego
    const proj = (pts) => {
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      for (const [x, z] of pts) { const p = new V3(x, 0, z).project(this.baseCam), nx = (p.x + 1) / 2, ny = (1 - p.y) / 2; x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny); }
      return { x0, x1, y0, y1 };
    };
    let R, fw;
    if (!four) {
      // de a 2: el borde de la mesa queda justo debajo del lugar del rival; si sobra alto, ese lugar crece (hasta 30 %).
      // Las cartas jugadas van de x ±0,134 (1ª baza a la izquierda, 3ª a la derecha), más media carta grande un poco girada.
      const XE = 0.192, { x0, x1, y1 } = proj([[-XE, -0.17], [XE, -0.17], [-XE, 0.03], [XE, 0.03]]);
      const R0 = st + Math.round(Math.max(112, Math.min(200, vh * 0.22)));
      fw = Math.min((vw * 0.97) / (x1 - x0), ((bottom - R0) / (y1 - RIM)) * this.ASPECT);
      const fh = fw / this.ASPECT, slack = bottom - R0 - (y1 - RIM) * fh;
      R = R0 + Math.max(0, Math.min(slack, vh * 0.3 - R0));
      this.ox = vw / 2 - ((x0 + x1) / 2) * fw; this.oy = R - RIM * fh;
    } else {
      // de a 4: no hay cámara; la mesa entera, centrada entre la barra de arriba y tus cartas
      const { x0, x1, y0, y1 } = proj([[-0.3, -0.12], [0.3, -0.12], [0, -0.28], [0, 0.03]]);
      R = st + 56;
      fw = Math.min((vw * 0.96) / (x1 - x0), ((bottom - R) / (y1 - y0)) * this.ASPECT);
      const fh = fw / this.ASPECT;
      this.ox = vw / 2 - ((x0 + x1) / 2) * fw; this.oy = (R + bottom) / 2 - ((y0 + y1) / 2) * fh;
    }
    this.fw = fw; this.fh = fw / this.ASPECT;
    const self = Math.max(56, Math.min(100, R - st - 66)), css = document.documentElement.style;
    for (const [k, v] of [['--ph-top', R], ['--ph-ctl', ctl], ['--ph-card', card], ['--ph-mid', R + (bottom - R) * 0.42], ['--ph-self', self], ['--ph-cy', (st + 48 + R) / 2]]) css.setProperty(k, `${Math.round(v)}px`);
    return true;
  },
  apply() {
    const z = this.zoom, px = this.focus.x * this.fw, py = this.focus.y * this.fh;
    const tx = this.ox + px - z * px, ty = this.oy + py - z * py;
    const w = document.getElementById('world');
    w.style.width = `${this.fw}px`; w.style.height = `${this.fh}px`; w.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    camera.aspect = this.ASPECT; camera.setViewOffset(this.fw * z, this.fh * z, -tx, -ty, this.vw, this.vh); camera.updateProjectionMatrix();
  },
  // "Mirar la mesa": acerca la vista al centro un momento
  lookAtTable(ms = 2200) {
    const p = new V3(0, 0, (SLOT('yo', 1).z + SLOT('rival', 1).z) / 2).project(this.baseCam);
    this.focus = { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }; this.until = performance.now() + ms;
  },
  update(dt) {
    const target = performance.now() < this.until ? 1.35 : 1, prev = this.zoom;
    this.zoom += (target - this.zoom) * (1 - Math.exp(-dt * 3.5));
    if (Math.abs(this.zoom - prev) > 1e-4) this.apply();
  },
};
View.baseCam.aspect = View.ASPECT; View.baseCam.updateProjectionMatrix();

// Plano de las manos: vertical, a 34 cm de los ojos. (hx, hz) en metros, hz hacia abajo.
const PLANE_DIST = 0.34, PLANE_DROP = 0.1;
function planePoint(hx, hz, toward = 0, out = new V3()) {
  return out.copy(camera.position).addScaledVector(camF, PLANE_DIST - toward).addScaledVector(camR, hx).addScaledVector(camU, -PLANE_DROP - hz);
}
// Orientación de una carta sostenida: de frente a los ojos, girada "angle" (+ = hacia la derecha) e inclinada hacia atrás
function planeQuat(angle, tilt = -0.2, out = new Q()) {
  return out.copy(camera.quaternion).multiply(qAxis(AZ, -angle)).multiply(qAxis(AX, tilt));
}

// --- Texturas procedurales -------------------------------------------------
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function blobTexture(w = 256, h = 384, inset = 0.2, blur = 40) {
  const c = makeCanvas(w, h), x = c.getContext('2d');
  x.filter = `blur(${blur}px)`; x.fillStyle = '#000';
  x.beginPath(); x.roundRect(w * inset, h * inset, w * (1 - 2 * inset), h * (1 - 2 * inset), 20); x.fill();
  return new THREE.CanvasTexture(c);
}

// --- Mesa: la foto es el fondo. En 3D solo queda un plano invisible que recibe las sombras ---
const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(TABLE.width, TABLE.depth), new THREE.ShadowMaterial({ opacity: 0.28 }));
shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);
const rimW = 0.06, rimH = 0.028;

// --- Luces: lámpara cálida colgante + relleno tenue ---------------------------
const lamp = new THREE.SpotLight('#fff1e0', 9, 0, 0.75, 1.0, 1.6);
lamp.position.set(0.1, 1.1, 0.25); lamp.target.position.set(0, 0, 0.0);
lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.00015; lamp.shadow.normalBias = 0.004;
lamp.shadow.camera.near = 0.3; lamp.shadow.camera.far = 2.2; lamp.shadow.radius = 3;
scene.add(lamp, lamp.target);
scene.add(new THREE.HemisphereLight('#fff6ea', '#3a4a3c', 0.55));
const fill = new THREE.DirectionalLight('#ffe2c4', 0.35); fill.position.copy(CAM_POS).add(new V3(0.2, 0.3, 0.3)); scene.add(fill); // luz suave sobre las cartas de la mano

// --- Video del rival: capa detrás de la foto de la mesa (por ahora, tu propia cámara como vista previa) ---
let rivalFrameRect = null, rivalSmooth = null;
const rivalCanvas = document.getElementById('rivalLayer'), rivalCtx = rivalCanvas.getContext('2d');
rivalCanvas.width = 1600; rivalCanvas.height = 1000;   // todo el cuadro: arriba el video, abajo (detrás de la mesa) un fondo que se oscurece
// Dorso: la imagen de la baraja (si falta, el diseño propio)
const backCanvas = (() => { if (!ASSETS.dorso) return drawCardBack(makeCanvas(1, 1)); const im = new Image(); im.src = ASSETS.dorso; return im; })();
function drawRivalPlaceholder() {
  const W = rivalCanvas.width, H = rivalCanvas.height, x = rivalCtx;
  const g = x.createRadialGradient(W / 2, H * 0.55, 20, W / 2, H * 0.55, W * 0.6);
  g.addColorStop(0, '#2a2018'); g.addColorStop(1, '#0d0a08'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(243,234,217,0.4)'; x.font = 'italic 400 34px Georgia, serif'; x.textAlign = 'center';

}
const blurCanvas = makeCanvas(48, 27), blurCtx = blurCanvas.getContext('2d');
function drawRivalFrame(video, holderLm, aspect, nCards) {
  if (IS_PHONE) return;   // en el celular el video de tu amigo va en su propio lugar, arriba (phone.js)
  const W = rivalCanvas.width, H = rivalCanvas.height, x = rivalCtx;
  const vw = video.videoWidth || video.naturalWidth, vh = video.videoHeight || video.naturalHeight;
  const va = vw / vh || 16 / 9;
  // fondo: el mismo cuadro muy reducido (= desenfocado) y oscurecido
  blurCtx.save(); blurCtx.translate(blurCanvas.width, 0); blurCtx.scale(-1, 1); blurCtx.drawImage(video, 0, 0, blurCanvas.width, blurCanvas.height); blurCtx.restore();
  x.imageSmoothingEnabled = true; x.drawImage(blurCanvas, 0, 0, W, H);
  x.fillStyle = 'rgba(13,10,8,0.55)'; x.fillRect(0, 0, W, H);
  const fade = x.createLinearGradient(0, H * View.RIVAL_H * 0.7, 0, H * View.RIVAL_H * 1.25);
  fade.addColorStop(0, 'rgba(13,10,8,0)'); fade.addColorStop(1, 'rgba(13,10,8,1)'); x.fillStyle = fade; x.fillRect(0, 0, W, H);
  // el cuadro completo del video, desde lo que se ve de pantalla hasta un poco debajo del borde de la mesa
  // (si la pantalla corta la parte de arriba del cuadro, el video baja: así nunca se corta la cabeza)
  const top = clamp(-View.oy / View.fh, 0, 0.35) * H, sh = H * View.RIVAL_H - top, sw = sh * va, ox = (W - sw) / 2, oy = top;
  rivalFrameRect = { ox, oy, sw, sh };
  x.save(); x.translate(W, 0); x.scale(-1, 1); x.drawImage(video, W - ox - sw, oy, sw, sh); x.restore();
  if (sw < W) for (const [x0, dir] of [[ox, 1], [ox + sw, -1]]) {
    const g = x.createLinearGradient(x0, 0, x0 + dir * 60, 0); g.addColorStop(0, 'rgba(13,10,8,0.85)'); g.addColorStop(1, 'rgba(13,10,8,0)');
    x.fillStyle = g; x.fillRect(Math.min(x0, x0 + dir * 60), 0, 60, sh);
  }
  if (!holderLm) rivalSmooth = null;
  if (holderLm && nCards > 0) {
    const P = (p) => [ox + (1 - p.x) * sw, oy + p.y * sh];
    const pts = [0, 5, 9, 13, 17].map((i) => P(holderLm[i])), c = pts.reduce((a, p) => [a[0] + p[0] / 5, a[1] + p[1] / 5], [0, 0]);
    const [wx, wy] = P(holderLm[0]), [mx, my] = P(holderLm[9]);
    const raw = { x: c[0], y: c[1], palm: Math.hypot(mx - wx, my - wy), roll: Math.atan2(mx - wx, -(my - wy)) };
    // suavizado: las cartas dibujadas siguen a la mano sin temblar
    const S = (rivalSmooth = rivalSmooth || raw), d = Math.hypot(raw.x - S.x, raw.y - S.y);
    const k = d > 60 ? 1 : d < 3 ? 0.08 : 0.3;
    S.x += (raw.x - S.x) * k; S.y += (raw.y - S.y) * k; S.palm += (raw.palm - S.palm) * 0.15; S.roll += (raw.roll - S.roll) * (Math.abs(raw.roll - S.roll) < 0.04 ? 0.05 : 0.2);
    const palm = S.palm, roll = S.roll;
    const ch = palm * 1.6, cw = ch * 0.647, spread = nCards === 3 ? [-0.27, 0, 0.27] : nCards === 2 ? [-0.14, 0.14] : [0];
    x.save(); x.translate(S.x, S.y - palm * 0.15); x.rotate(roll);
    for (const a of spread) { x.save(); x.rotate(a); x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 10; x.drawImage(backCanvas, -cw / 2, -ch * 0.9, cw, ch); x.restore(); }
    x.restore();
  }
}
drawRivalPlaceholder();

// --- Cartas --------------------------------------------------------------------
function roundedRectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
const { w: CW, h: CH, t: CT } = TABLE.card;
const cardShape = roundedRectShape(CW, CH, 0.0034);
const faceGeo = (() => {
  const g = new THREE.ShapeGeometry(cardShape, 6), uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / CW + 0.5, pos.getY(i) / CH + 0.5);
  return g;
})();
const edgeGeo = new THREE.ExtrudeGeometry(cardShape, { depth: CT, bevelEnabled: false, curveSegments: 6 }); edgeGeo.translate(0, 0, -CT / 2);
const edgeMat = new THREE.MeshStandardMaterial({ color: '#dccdb0', roughness: 0.85 });
const backTex = new THREE.Texture(backCanvas); backTex.colorSpace = THREE.SRGBColorSpace; backTex.anisotropy = maxAniso;
if (backCanvas.complete === false) backCanvas.onload = () => (backTex.needsUpdate = true); else backTex.needsUpdate = true;
const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.6, alphaTest: 0.5 });
const shadowTex = blobTexture();
const dropTex = (() => { const t = blobTexture(256, 384, 0.1, 9); return t; })();
const REST_Y = CT / 2 + 0.0008;
const qFlatUp = (yaw) => qAxis(AY, yaw).multiply(qAxis(AX, -Math.PI / 2));      // boca arriba, leyendo hacia mí
const qFlatDown = (yaw) => qAxis(AY, yaw).multiply(qAxis(AX, Math.PI / 2));      // boca abajo

// Mazo sobre la mesa (a la derecha) y columnas de cada baza (mi carta adelante, la del rival atrás)
const DECK_POS = IS_PHONE ? new V3(0.172, 0, -0.218) : new V3(0.3, 0, -0.15);
// las cartas jugadas se ven un poco más grandes, para leerlas bien desde tu lugar. En el celular, bastante más grandes
// y con las columnas más juntas: así la mesa se encuadra más de cerca y se leen sin esfuerzo.
const tableScale = () => (IS_PHONE && !Mesa4.on ? 1.55 : 1.2);   // de a 4 la mesa va entera: tamaño de siempre
const COL = IS_PHONE ? { dx: 0.122, off: 0.012 } : { dx: 0.15, off: 0.027 };
const SLOT = (owner, k) => Mesa4.on ? slot4(owner, k) : ({ x: (k - 1) * COL.dx + (owner === 'yo' ? COL.off : -COL.off), z: owner === 'yo' ? -0.047 : -0.093 });
const deckMesh = new THREE.Group(); scene.add(deckMesh);
{
  // Un mazo de verdad: esquinas redondeadas como las cartas, el canto con las capas de cartón, unas cartas de arriba
  // apenas desacomodadas y una sombra de contacto suave sobre el paño (apoyado, no flotando).
  const n = 28, layer = 0.00032, h = n * layer;
  const edgeCanvas = makeCanvas(8, 64), ex = edgeCanvas.getContext('2d');
  for (let y = 0; y < 64; y += 8) {   // cada carta: cartón claro y una línea finita más oscura entre carta y carta
    ex.fillStyle = '#ece3cf'; ex.fillRect(0, y, 8, 6); ex.fillStyle = '#b3a283'; ex.fillRect(0, y + 6, 8, 2);
  }
  const edgeTex = new THREE.CanvasTexture(edgeCanvas); edgeTex.colorSpace = THREE.SRGBColorSpace;
  edgeTex.wrapS = edgeTex.wrapT = THREE.RepeatWrapping; edgeTex.magFilter = THREE.LinearFilter;
  const blockH = h - 3 * layer;                                        // el bloque, sin las 3 cartas sueltas de arriba
  const blockGeo = new THREE.ExtrudeGeometry(roundedRectShape(CW * 0.995, CH * 0.995, 0.0034), { depth: blockH, bevelEnabled: false, curveSegments: 8 });
  edgeTex.repeat.set(1, (n - 3) / 8 / blockH);                         // 8 capas por repetición de la textura
  { // tapas: la textura del dorso ocupa toda la carta (por defecto la extrusión usa metros como coordenadas)
    const pos = blockGeo.attributes.position, nor = blockGeo.attributes.normal, uv = blockGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) if (Math.abs(nor.getZ(i)) > 0.9) uv.setXY(i, pos.getX(i) / CW + 0.5, pos.getY(i) / CH + 0.5);
  }
  const block = new THREE.Mesh(blockGeo, [new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: edgeTex, roughness: 0.9 })]);
  block.rotation.x = -Math.PI / 2; block.castShadow = true; block.receiveShadow = true;
  // las de arriba: cada una con su espesor, apenas giradas y corridas, con una sombrita sobre la de abajo
  const loose = [[0.0021, 0.0011, 0.032], [-0.0014, 0.0019, -0.021], [0.0007, -0.0012, 0.011]];
  const tops = loose.map(([dx, dz, yaw], k) => {
    const g = new THREE.Group();
    const e = new THREE.Mesh(edgeGeo, edgeMat), b = new THREE.Mesh(faceGeo, backMat); b.position.z = CT / 2 + 0.00002;
    const sh = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ map: dropTex, transparent: true, depthWrite: false, opacity: 0.28, color: '#000' }));
    sh.position.set(0.0008, -0.0009, -CT / 2 - 0.00035); sh.scale.set(1.03, 1.03, 1); sh.renderOrder = 1;
    g.add(e, b, sh); e.castShadow = true;
    g.rotation.x = -Math.PI / 2; g.rotation.z = yaw; g.position.set(dx, blockH + layer * (k + 0.5), dz);
    return g;
  });
  // sombra de contacto: una penumbra suave hacia el lado contrario a la luz y una línea oscura apretada justo en la base
  const softShadow = (blur, inset) => {
    const c = makeCanvas(256, 360), x = c.getContext('2d'); x.filter = `blur(${blur}px)`; x.fillStyle = '#000';
    x.beginPath(); x.roundRect(256 * inset, 360 * inset, 256 * (1 - 2 * inset), 360 * (1 - 2 * inset), 22); x.fill();
    return new THREE.CanvasTexture(c);
  };
  const shMat = (tex, opacity) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity, color: '#000' });
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(CW * 1.7, CH * 1.5), shMat(softShadow(24, 0.13), 0.5));
  contact.rotation.x = -Math.PI / 2; contact.position.set(-0.004, 0.0003, -0.003); contact.renderOrder = 1;
  const tight = new THREE.Mesh(new THREE.PlaneGeometry(CW * 1.16, CH * 1.11), shMat(softShadow(5, 0.045), 0.72));
  tight.rotation.x = -Math.PI / 2; tight.position.set(-0.0012, 0.00035, -0.0009); tight.renderOrder = 1;
  deckMesh.add(contact, tight, block, ...tops); deckMesh.position.copy(DECK_POS); deckMesh.rotation.y = 0.35;
  deckMesh.userData = { block, tops, blockH, layer, blockGeo };
}
// El mazo queda a la derecha del que repartió: así se ve quién da la próxima (reparte el pie; la próxima, el otro)
const DECK_SPOT = IS_PHONE
  // en el celular la mesa se ve angosta: el mazo descansa más adentro y más al fondo, para que se vea entero
  // (atravesado y bien al fondo: con las cartas jugadas más grandes, así no las pisa)
  ? { yo: { x: 0.172, z: -0.218, yaw: Math.PI / 2 - 0.12 }, rival: { x: -0.172, z: -0.218, yaw: -Math.PI / 2 - 0.12 } }
  : { yo: { x: 0.3, z: -0.07, yaw: 0.35 }, rival: { x: -0.3, z: -0.23, yaw: 0.35 + Math.PI } };
// delante de cada uno, donde se mezcla y se reparte (vos lo ves abajo, en primera persona; el rival, enfrente)
const DECK_FRONT = IS_PHONE
  // y cuando das vos, mezclás un poco más adelante (si no, quedaría tapado por tus cartas)
  ? { yo: { x: 0, z: -0.03, yaw: 0 }, rival: { x: 0, z: -0.22, yaw: Math.PI } }
  : { yo: { x: 0, z: 0.035, yaw: 0 }, rival: { x: 0, z: -0.22, yaw: Math.PI } };
// de a 4: delante y a la derecha de cada lugar (sin pisar las filas de cartas jugadas ni la hojita)
const DECK_FRONT4 = { yo: { x: 0, z: 0.035, yaw: 0 }, der: { x: 0.31, z: -0.12, yaw: Math.PI / 2 }, frente: { x: 0, z: -0.25, yaw: Math.PI }, izq: { x: -0.31, z: -0.12, yaw: -Math.PI / 2 } };
const DECK_SPOT4 = { yo: { x: 0.2, z: 0.07, yaw: 0.3 }, der: { x: 0.34, z: -0.3, yaw: Math.PI / 2 + 0.35 }, frente: { x: -0.17, z: -0.31, yaw: Math.PI + 0.35 }, izq: { x: -0.33, z: 0.06, yaw: -Math.PI / 2 + 0.35 } };
const SEAT_POS = { yo: { x: 0, z: 0.35 }, rival: { x: 0, z: -0.45 }, frente: { x: 0, z: -0.45 }, der: { x: 0.6, z: -0.12 }, izq: { x: -0.6, z: -0.12 } };
const deckState = { x: DECK_POS.x, z: DECK_POS.z, yaw: 0.35, dealer: null };
const deckTopPose = (k = 0) => ({ pos: new V3(deckState.x, 0.0095 + k * 0.0004, deckState.z), quat: qFlatDown(-deckState.yaw) });

// Baraja: imágenes incluidas en el archivo (si faltan, se dibujan las ilustraciones propias)
const CARD_IMG = {};
for (const [id, url] of Object.entries(ASSETS.cartas || {})) { const im = new Image(); im.src = url; CARD_IMG[id] = im; }
function makeCard(owner, i) {
  const canvas = makeCanvas(CARD_PX.w, CARD_PX.h), tex = new THREE.Texture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
  const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, alphaTest: 0.5 });
  const root = new THREE.Group();
  const edge = new THREE.Mesh(edgeGeo, edgeMat); edge.castShadow = true;
  const face = new THREE.Mesh(faceGeo, faceMat); face.position.z = CT / 2 + 0.00002;
  const back = new THREE.Mesh(faceGeo, backMat); back.rotation.y = Math.PI; back.position.z = -CT / 2 - 0.00002;
  root.add(edge, face, back);
  // sombra suave hacia la carta de abajo: un poco corrida y apenas por debajo de la carta
  const drop = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ map: dropTex, transparent: true, depthWrite: false, opacity: 0.38, color: '#000' }));
  drop.position.set(-0.0022, -0.0018, -CT / 2 - 0.0006); drop.scale.set(1.04, 1.03, 1); drop.renderOrder = 1; drop.visible = false; root.add(drop);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(CW * 1.35, CH * 1.3),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5, color: '#000' }));
  contact.rotation.x = -Math.PI / 2; contact.renderOrder = 1;
  scene.add(root, contact);
  const c = { owner, i, id: `${owner}${i}`, def: null, canvas, tex, faceMat, dim: 1, mode: 'oculta', sel: false, pos: new V3(), vel: new V3(), quat: new Q(),
    off: { x: 0, z: 0 }, anim: null, slot: -1, delay: 0, root, contact, drop, scale: 1 };
  const p = deckTopPose(); c.pos.copy(p.pos); c.quat.copy(p.quat); root.visible = false;
  return c;
}
function setFace(c, def) {
  c.def = def; c.id = def.id;
  const img = CARD_IMG[def.id];
  if (img) { c.tex.image = img; if (img.complete) c.tex.needsUpdate = true; else img.onload = () => (c.tex.needsUpdate = true); }
  else { drawCardFace(c.canvas, def); c.tex.image = c.canvas; c.tex.needsUpdate = true; }
}
const cardURL = (def) => (ASSETS.cartas && ASSETS.cartas[def.id]) || drawCardFace(makeCanvas(1, 1), def).toDataURL();

const rig = {
  cards: [0, 1, 2].map((i) => makeCard('yo', i)), rival: [0, 1, 2].map((i) => makeCard('rival', i)),
  heldId: null, order: 0, fan: { visible: false, pivot: { x: 0, z: 0.07 }, roll: 0, frozen: false, open: 0, openTarget: 0 },
  held: { x: 0, z: 0, vx: 0, vz: 0 },
};
function restPose(c) {   // boca abajo, apiladas a mi lado
  const s = TABLE.restSpot, yaw = (c.i - 1) * 0.06 + 0.04;
  return { pos: new V3(s.x + (c.i - 1) * 0.006, REST_Y + c.i * 0.0005, s.z + (c.i - 1) * 0.003), quat: qFlatDown(yaw) };
}
// Distribución del abanico: se abre al acercar la otra mano
function fanSpreads(n) {
  const o = rig.fan.open;
  if (n === 3) { const a = 0.3 + 0.2 * o; return [-a, 0, a]; }
  if (n === 2) { const a = 0.16 + 0.12 * o; return [-a, a]; }
  return [0];
}
// En reposo el abanico baja para dejar ver el centro de la mesa, y se aparta más mientras la vista se acerca a la mesa.
// Importante para el gesto: la posición de reposo NO depende de si te acercás (si no, las cartas se escapan del dedo).
let fanAway = 0;
const fanDrop = () => 0.025 + 0.07 * fanAway;
const fanSide = () => 0;
function fanLayout() {
  const inHand = rig.cards.filter((c) => c.mode === 'mano').sort((a, b) => a.i - b.i), n = inHand.length, out = new Map();
  const spreads = fanSpreads(n), anySel = inHand.some((c) => c.sel), rad = CH * (0.38 + 0.08 * rig.fan.open);
  inHand.forEach((c, k) => {
    const th = rig.fan.roll + spreads[k], up = { x: Math.sin(th), z: -Math.cos(th) };
    const lift = c.sel ? 0.03 : 0;
    const x = rig.fan.pivot.x + fanSide() + up.x * (rad + lift), z = rig.fan.pivot.z + fanDrop() + up.z * (rad + lift);
    out.set(c.id, { x, z, th, up, k, s: spreads[k] * (c.sel ? 0.85 : 1), r: rad + lift, sel: c.sel, dim: anySel && !c.sel ? 0.72 : 1 });
  });
  return { map: out, ids: inHand.map((c) => c.id), spreads };
}
const query = {
  hitTest(p, margin, preferId) {
    if (!rig.fan.visible || (runtime.frameT ?? 0) - (rig.fan.shownAt ?? -1e9) < (settings.fanGuardMs ?? 500)) return null;   // las cartas recién suben a la mano
    const { ids, spreads } = fanLayout();
    const pv = { x: rig.fan.pivot.x + fanSide(), z: rig.fan.pivot.z + fanDrop() };
    const idx = fanPick(p, pv, rig.fan.roll, spreads, CH + margin * 2, ids.indexOf(preferId));
    return idx >= 0 ? ids[idx] : null;
  },
  isInPlayZone(id, p) { const c = card(id); return !!c && p.z + c.off.z <= HAND_PLANE.playLine; },
};
const card = (id) => rig.cards.find((c) => c.id === id);
const allCards = () => (Mesa4.on ? rig.cards.concat(rig.rival, Mesa4.cards) : rig.cards.concat(rig.rival));

// Vuelo genérico de una carta: arco, aleteo, golpe contra el paño y pequeño deslizamiento
function flyTo(c, final, qFinal, { speed = 1, mode = 'lanzamiento', onLand } = {}) {
  const dir = new V3(final.x - c.pos.x, 0, final.z - c.pos.z); const dl = dir.length() || 1; dir.divideScalar(dl);
  const slide = mode === 'apoyo' ? 0.006 : clamp(0.012 + speed * 0.012, 0.012, 0.035);
  const land = final.clone().addScaledVector(dir, -slide);
  const qLand = qFinal.clone().multiply(qAxis(AZ, mode === 'apoyo' ? 0 : (Math.random() - 0.5) * 0.25));
  c.mode = 'vuelo';
  c.anim = { phase: 'aire', t: 0, T: mode === 'apoyo' ? 0.5 : clamp(0.6 - speed * 0.08, 0.38, 0.6), p0: c.pos.clone(), q0: c.quat.clone(), land, final, qLand, qFinal,
    arc: mode === 'apoyo' ? 0.01 : clamp(0.02 + speed * 0.025, 0.03, 0.07), flutter: mode === 'apoyo' ? 0.03 : clamp(speed * 0.1, 0.05, 0.16),
    slideT: mode === 'apoyo' ? 0.1 : clamp(0.12 + speed * 0.05, 0.12, 0.22), speed, mode, onLand, s0: c.scale, toTable: true };
}
const Rig = {
  setHover(id) { for (const c of rig.cards) c.sel = c.mode === 'mano' && c.id === id; },
  grab(id, at) {
    const c = card(id); if (!c) return; const f = fanLayout().map.get(id);
    c.mode = 'sostenida'; c.sel = false; rig.heldId = id;
    c.off = f ? { x: f.x - at.x, z: f.z - at.z } : { x: 0, z: 0 };
    rig.held = { x: at.x, z: at.z, vx: 0, vz: 0 };
  },
  updateHeld(at, v) { rig.held = { x: at.x, z: at.z, vx: v.vx, vz: v.vz }; const c = card(rig.heldId); if (c) { c.off.x *= 0.93; c.off.z *= 0.93; } },
  cancel(id) { const c = card(id); if (!c) return; if (rig.heldId === id) rig.heldId = null; c.mode = rig.fan.visible ? 'mano' : 'mesa'; },
  pickUp() { let any = false; for (const c of rig.cards) if (c.mode === 'mesa') { c.mode = 'mano'; any = true; } if (any) Sound.sweep(); },
  putDown() { let any = false; for (const c of rig.cards) if (c.mode === 'mano') { c.mode = 'mesa'; c.sel = false; any = true; } if (any) Sound.sweep(); },
  // Mi carta a la mesa, en la columna de la baza actual
  throwMine(id, velocity, mode, column) {
    const c = card(id); if (!c) return; if (rig.heldId === id) rig.heldId = null;
    const s = SLOT('yo', column), aim = settings.aimAssist, speed = clamp(Math.hypot(velocity.x, velocity.z), 0.2, 2.2);
    const side = clamp(velocity.x * 0.12, -0.12, 0.12) * (1 - aim);
    const final = new V3(s.x + side + (Math.random() - 0.5) * 0.012, REST_Y + 0.0012 * ++rig.order, s.z + (Math.random() - 0.5) * 0.01);
    const spin = mode === 'apoyo' ? (Math.random() - 0.5) * 0.12 : clamp(velocity.x * 0.25, -0.35, 0.35) + (Math.random() - 0.5) * 0.3;
    flyTo(c, final, qFlatUp(spin), { speed, mode });
  },
  // La carta del rival sale de su mano (en el video) y cae boca arriba de su lado
  throwRival(def, column, onLand) {
    // cualquier carta del rival que no esté jugada (aunque todavía esté llegando del reparto); si no hay, igual sigue el juego
    const c = rig.rival.find((k) => k.mode === 'en-mano-rival') || rig.rival.find((k) => ['oculta', 'reparto-rival'].includes(k.mode));
    if (!c) { onLand && onLand(); return; }
    c.delay = 0;
    setFace(c, def); c.root.visible = true;
    c.pos.copy(rivalHandWorld()); c.quat.copy(camera.quaternion).multiply(qAxis(AY, Math.PI));   // la vemos de dorso, como en su mano
    const s = SLOT('rival', column), yaw = Math.PI + (Math.random() - 0.5) * 0.4;
    flyTo(c, new V3(s.x + (Math.random() - 0.5) * 0.012, REST_Y + 0.0012 * ++rig.order, s.z + (Math.random() - 0.5) * 0.01), qFlatUp(yaw), { speed: 1.1, onLand });
  },
  // Reparto: mis cartas salen del mazo hacia mi lado; las del rival, hacia el suyo
  // se reparte de a una, empezando por el mano (el que no da)
  deal(myDefs) {
    rig.heldId = null;
    const meFirst = deckState.dealer !== 'yo', dMe = meFirst ? 0.2 : 0.42, dRival = meFirst ? 0.42 : 0.2;
    rig.cards.forEach((c, k) => {
      setFace(c, myDefs[k]); const p = deckTopPose(k); c.pos.copy(p.pos); c.quat.copy(p.quat); c.vel.set(0, 0, 0);
      c.sel = false; c.anim = null; c.root.visible = true; c.mode = 'espera'; c.delay = dMe + k * 0.44;
    });
    rig.rival.forEach((c, k) => {
      const p = deckTopPose(k); c.pos.copy(p.pos); c.quat.copy(p.quat); c.vel.set(0, 0, 0); c.anim = null;
      c.root.visible = true; c.mode = 'reparto-rival'; c.delay = dRival + k * 0.44;
    });
  },
  gather() { rig.order = 0; for (const c of allCards()) if (c.root.visible) { c.mode = 'recoger'; c.anim = null; c.sel = false; } rig.heldId = null; },

  update(dt) {
    const sounds = []; dt = Math.min(dt, 1 / 20);
    // apertura del abanico (suave) y apartarlo mientras se mira la mesa
    rig.fan.open += (rig.fan.openTarget - rig.fan.open) * (1 - Math.exp(-dt * 8));
    // solo se aparta si no estás por elegir (sin la otra mano cerca, sin carta elegida ni agarrada)
    fanAway = 0;   // el abanico ya no se aparta solo
    // la palma se sigue con un suavizado que se adapta: firme cuando la mano está quieta, inmediato cuando se mueve
    const T = rig.fan.target;
    if (T) {
      const d = Math.hypot(T.x - rig.fan.pivot.x, T.z - rig.fan.pivot.z), rate = THREE.MathUtils.lerp(5, 32, clamp(d / 0.008, 0, 1));
      const k = 1 - Math.exp(-dt * rate);
      rig.fan.pivot = { x: rig.fan.pivot.x + (T.x - rig.fan.pivot.x) * k, z: rig.fan.pivot.z + (T.z - rig.fan.pivot.z) * k };
      const dr = T.roll - rig.fan.roll, kr = 1 - Math.exp(-dt * THREE.MathUtils.lerp(4, 25, clamp(Math.abs(dr) / 0.06, 0, 1)));
      rig.fan.roll += dr * kr;
    }
    const fan = fanLayout().map, tmpP = new V3(), tmpQ = new Q();
    for (const c of allCards()) {
      let target = null, om = 14;
      if (c.delay > 0) { c.delay -= dt; if (c.delay <= 0) { if (c.mode === 'espera') c.mode = rig.fan.visible ? 'mano' : 'mesa'; Sound.pick(); } }
      if (c.mode === 'mano' && fan.has(c.id)) {
        // marco del abanico: origen en la palma, inclinado como un todo; cada carta gira sobre ese mismo eje
        // y queda 3 mm delante de la anterior, en planos paralelos (no se atraviesan)
        const f = fan.get(c.id);
        const O = planePoint(rig.fan.pivot.x + fanSide(), rig.fan.pivot.z + fanDrop(), 0, tmpP), Qf = planeQuat(rig.fan.roll, -0.2, tmpQ);
        const local = new V3(Math.sin(f.s) * f.r, Math.cos(f.s) * f.r, f.k * 0.003 + (f.sel ? 0.01 : 0)).applyQuaternion(Qf);
        target = { pos: O.add(local), quat: Qf.multiply(qAxis(AZ, -f.s)) }; om = 15;
        c.dim += (f.dim - c.dim) * (1 - Math.exp(-dt * 10));
      } else if (c.mode === 'mesa') { target = restPose(c); om = 9; }
      else if (c.mode === 'espera') { target = deckTopPose(c.i); }
      else if (c.mode === 'reparto-rival' && c.delay <= 0) {
        target = { pos: new V3((c.i - 1) * 0.05, REST_Y + 0.02, -TABLE.depth / 2 + 0.02), quat: qFlatDown(Math.PI) }; om = 9;
        if (c.pos.z < -TABLE.depth / 2 + 0.06) { c.mode = 'en-mano-rival'; c.root.visible = false; }   // la levanta el rival
      } else if (c.mode === 'reparto-rival') { target = deckTopPose(c.i); }
      else if (c.mode === 'reparto-seat') {                  // de a 4: la carta va del mazo a la mano de cada compu
        target = c.delay > 0 ? deckTopPose(c.i) : seatHandPose(c); om = 9;
        if (c.delay <= 0 && c.pos.distanceTo(target.pos) < 0.012) c.mode = 'bot-mano';
      } else if (c.mode === 'bot-mano') { target = seatHandPose(c); om = 9; }
      else if (c.mode === 'recoger') {
        target = deckTopPose(c.i); om = 8;
        if (c.pos.distanceTo(target.pos) < 0.01) { c.mode = 'oculta'; c.root.visible = false; }
      } else if (c.mode === 'sostenida') {
        const h = rig.held, roll = clamp(h.vx * 0.35, -0.3, 0.3);
        const tilt = -0.2 - clamp(-h.vz * 0.45, 0, 0.55);      // al empujar hacia la mesa, la carta se inclina hacia adelante
        target = { pos: planePoint(h.x + c.off.x, h.z + c.off.z, 0.03, tmpP), quat: planeQuat(roll, tilt, tmpQ) }; om = 24;
        // con el mouse, al llevarla sobre el paño la carta baja y se acuesta sobre la mesa (se ve dónde va a caer)
        if (Mouse.dragging && Mouse.id === c.id && Mouse.table && Mouse.start) {
          const f = clamp((Mouse.start.z - h.z - 0.02) / 0.07, 0, 1);
          if (f > 0) {
            const T = new V3(Mouse.table.x, 0.025 + 0.02 * (1 - f), Mouse.table.z), qT = qFlatUp(clamp(h.vx * 0.2, -0.3, 0.3)).multiply(qAxis(AX, 0.25));
            target.pos = target.pos.clone().lerp(T, easeInOutCubic(f)); target.quat = target.quat.clone().slerp(qT, easeInOutCubic(f)); c.mouseScale = THREE.MathUtils.lerp(1, tableScale(), f);
          } else c.mouseScale = 1;
        }
        c.dim += (1 - c.dim) * 0.2;
      } else if (c.mode === 'vuelo') {
        const a = c.anim; a.t += dt;
        if (a.phase === 'aire') {
          const s = clamp(a.t / a.T, 0, 1), h = 1 - Math.pow(1 - s, 1.7);
          c.pos.x = THREE.MathUtils.lerp(a.p0.x, a.land.x, h); c.pos.z = THREE.MathUtils.lerp(a.p0.z, a.land.z, h);
          c.pos.y = THREE.MathUtils.lerp(a.p0.y, a.land.y, Math.pow(s, 1.8)) + a.arc * 4 * s * (1 - s);
          c.quat.slerpQuaternions(a.q0, a.qLand, easeInOutCubic(Math.min(1, s * 1.15)));
          const fl = a.flutter * (1 - s) * Math.sin(s * Math.PI * 3);
          c.quat.multiply(qAxis(AX, fl)).multiply(qAxis(AY, fl * 0.5));
          if (s >= 1) { a.phase = 'deslizamiento'; a.t = 0; c.quat.copy(a.qLand); sounds.push({ type: 'land', intensity: a.mode === 'apoyo' ? 0.35 : clamp(a.speed / 1.4, 0.4, 1) }); }
        } else {
          const s = clamp(a.t / a.slideT, 0, 1), e = easeOutCubic(s);
          c.pos.lerpVectors(a.land, a.final, e); c.quat.slerpQuaternions(a.qLand, a.qFinal, e);
          if (s >= 1) { c.mode = 'jugada'; const cb = a.onLand; c.anim = null; cb && cb(); }
        }
      }
      if (c.owner === 'yo' && c.mode !== 'mano') c.dim += (1 - c.dim) * (1 - Math.exp(-dt * 10));
      if (target) {
        [c.pos.x, c.vel.x] = springStep(c.pos.x, c.vel.x, target.pos.x, om, dt);
        [c.pos.y, c.vel.y] = springStep(c.pos.y, c.vel.y, target.pos.y, om, dt);
        [c.pos.z, c.vel.z] = springStep(c.pos.z, c.vel.z, target.pos.z, om, dt);
        c.quat.slerp(target.quat, 1 - Math.exp(-dt * om * 0.9));
      }
      // escala: más grande sobre la mesa
      const onTable = c.mode === 'jugada' || (c.mode === 'vuelo' && c.anim && c.anim.toTable);
      let sTarget = onTable ? tableScale() : c.mode === 'sostenida' && Mouse.dragging ? (c.mouseScale || 1) : 1;
      if (c.mode === 'vuelo' && c.anim && c.anim.phase === 'aire') sTarget = THREE.MathUtils.lerp(c.anim.s0, tableScale(), clamp(c.anim.t / c.anim.T, 0, 1));
      c.scale += (sTarget - c.scale) * (c.mode === 'vuelo' ? 1 : 1 - Math.exp(-dt * 10));
      // sombra mínima sobre la carta de abajo (en el abanico, salvo la de más atrás, y en la mesa)
      const fk = fan.get(c.id);
      c.drop.visible = (c.mode === 'mano' && fk && fk.k > 0) || c.mode === 'jugada' || (c.mode === 'vuelo' && c.anim?.phase === 'deslizamiento');
      // vista
      c.root.position.copy(c.pos); c.root.quaternion.copy(c.quat); c.root.scale.setScalar(c.scale);
      c.faceMat.color.setScalar(c.dim);
      const h = Math.max(0, c.pos.y - CT), near = c.root.visible && h < 0.08;
      c.contact.visible = near;
      if (near) {
        const yaw = new THREE.Euler().setFromQuaternion(c.quat, 'YXZ').y;
        c.contact.position.set(c.pos.x - h * 0.12, 0.0003, c.pos.z - h * 0.1); c.contact.rotation.z = yaw;
        const sc = (1 + h * 7) * c.scale; c.contact.scale.set(sc, sc, 1); c.contact.material.opacity = 0.55 * Math.max(0, 1 - h / 0.08);
      }
    }
    return sounds;
  },
};
// Punto del mundo donde está la mano del rival en su video (para que la carta "salga" de ahí)
function rivalHandWorld() {
  const lm = Net.role ? Net.remoteLm : runtime.holderLm;
  let fx = 0.5, fy = View.RIVAL_H * 0.75;                       // por defecto: abajo al centro del video
  if (lm && rivalFrameRect) { const r = rivalFrameRect; fx = (r.ox + (1 - lm[9].x) * r.sw) / rivalCanvas.width; fy = (r.oy + lm[9].y * r.sh) / rivalCanvas.height; }
  // punto del cuadro completo (sin zoom) → rayo → altura de la mano del rival, del otro lado de la mesa
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(fx * 2 - 1, 1 - fy * 2), View.baseCam);
  const hit = new V3(); ray.ray.intersectPlane(new THREE.Plane(new V3(0, 0, 1), TABLE.depth / 2 + 0.05), hit);
  return hit.y > 0.02 ? hit : new V3(0, 0.2, -TABLE.depth / 2 - 0.05);
}

// --- Mano virtual que sostiene el abanico (Etapa 1: sencilla; articulada en la Etapa 2) ---
const skin = new THREE.MeshPhysicalMaterial({ color: '#d4a588', roughness: 0.55, metalness: 0, sheen: 0.4, sheenColor: '#ffcfb0', sheenRoughness: 0.6 });
const holdHand = new THREE.Group(); scene.add(holdHand); holdHand.visible = false;
{
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), skin); palm.scale.set(0.034, 0.046, 0.016); palm.position.set(0.004, -0.05, -0.012);
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.16, 8, 20), skin); wrist.position.set(0.008, -0.16, -0.02); wrist.rotation.x = -0.25;
  const thumb = new THREE.Group(); thumb.name = 'thumb';
  const t1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0082, 0.024, 8, 16), skin); t1.position.y = 0.012;
  const t2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0074, 0.018, 8, 16), skin); t2.position.set(0.001, 0.035, 0.001); t2.rotation.z = -0.1;
  const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshStandardMaterial({ color: '#e7c3b0', roughness: 0.35 }));
  nail.scale.set(0.0052, 0.0072, 0.0016); nail.position.set(0.0015, 0.0415, 0.0074);
  thumb.add(t1, t2, nail); thumb.position.set(-0.016, -0.03, 0.01); thumb.rotation.z = -0.42;   // pulgar de la mano izquierda, sobre la carta de adelante
  for (const m of [palm, wrist, t1, t2]) m.castShadow = true;
  holdHand.add(palm, wrist, thumb);
}
const holdQ = new Q(), holdP = new V3();
function syncHoldHand(dt) {
  const show = rig.fan.visible && rig.cards.some((c) => c.mode === 'mano') && Mouse.holderRecent();   // con el mouse no hay mano que sostenga
  holdHand.visible = show; if (!show) return;
  const mirror = settings.holderSide === 'derecha' ? -1 : 1;
  holdHand.scale.set(mirror, 1, 1);
  planePoint(rig.fan.pivot.x + fanSide(), rig.fan.pivot.z + fanDrop(), 0.0055, holdP); planeQuat(rig.fan.roll, -0.2, holdQ);
  const k = 1 - Math.exp(-dt * 16);
  holdHand.position.lerp(holdP, k); holdHand.quaternion.slerp(holdQ, k);
}

// --- Yemas de la mano que juega (pulgar e índice) --------------------------------
const tipMat = new THREE.MeshStandardMaterial({ color: '#e9c9a8', roughness: 0.7, emissive: '#3a2a18', transparent: true, opacity: 0.9 });
const thumbTip = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 20, 14), tipMat), indexTip = thumbTip.clone();
scene.add(thumbTip, indexTip);
const tipS = { t: new V3(), i: new V3(), init: false };
function syncTips(dt) {
  const tips = runtime.tips, holding = !!rig.heldId;
  const show = !!tips && !holding && runtime.roles.player >= 0; thumbTip.visible = indexTip.visible = show;
  if (!show) { tipS.init = false; return; }
  const a = planePoint(tips.thumb.x, tips.thumb.z, 0.045), b = planePoint(tips.index.x, tips.index.z, 0.045);
  if (!tipS.init) { tipS.t.copy(a); tipS.i.copy(b); tipS.init = true; }
  const k = 1 - Math.exp(-dt * 30); tipS.t.lerp(a, k); tipS.i.lerp(b, k);
  thumbTip.position.copy(tipS.t); indexTip.position.copy(tipS.i);
  tipMat.opacity = clamp((tips.index.z - HAND_PLANE.zFar) / 0.06, 0, 0.9);   // se desvanecen al subir la mano hacia la mesa
  tipMat.emissive.set(runtime.pinched ? '#7a5222' : '#3a2a18');
}

// --- Guía de depuración: línea a partir de la cual soltar la carta la juega ---------
const guideLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: '#e3b45a', dashSize: 0.004, gapSize: 0.004 }));
guideLine.visible = false; scene.add(guideLine);
function layoutGuide() {
  guideLine.geometry.setFromPoints([planePoint(-0.2, HAND_PLANE.playLine, 0.05), planePoint(0.2, HAND_PLANE.playLine, 0.05)]);
  guideLine.computeLineDistances();
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  View.layout(); layoutGuide();
}
window.addEventListener('resize', resize); resize();

/* ==========================================================================
   5 · SEGUIMIENTO DE MANOS (webcam + MediaPipe Hand Landmarker, hasta 2 manos)
   ========================================================================== */
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';
const video = document.getElementById('video');
const Tracker = {
  landmarker: null, running: false, lastVideoTime: -1, frames: 0, fpsT: performance.now(), fps: 0, inferMs: 0,
  async start(onStatus) {
    onStatus('Pidiendo permiso para usar la cámara…');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    video.srcObject = stream; await video.play();
    onStatus('Cargando el reconocimiento de manos…');
    const { FilesetResolver, HandLandmarker } = await import('mediapipe');
    this.HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: MODEL_URL, delegate }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { this.landmarker = await HandLandmarker.createFromOptions(vision, opts('GPU')); }
    catch (e) { console.warn('GPU no disponible para MediaPipe, uso CPU', e); this.landmarker = await HandLandmarker.createFromOptions(vision, opts('CPU')); }
    this.running = true; this.loop();
  },
  loop() {
    if (!this.running) return;
    const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => this.loop()) : requestAnimationFrame(() => this.loop()));
    if (video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      const t = performance.now(), res = this.landmarker.detectForVideo(video, t);
      this.inferMs = this.inferMs * 0.9 + (performance.now() - t) * 0.1;
      this.frames++; if (t - this.fpsT > 1000) { this.fps = (this.frames * 1000) / (t - this.fpsT); this.frames = 0; this.fpsT = t; }
      Controller.onFrame(res, t, video.videoWidth / video.videoHeight);
      Recorder.push(res, t);
      // contra la computadora: tu propia cámara como vista previa (o el retrato del rival, si hay una ilustración)
      if (!Net.role) { if (rivalPortrait) drawRivalFrame(rivalPortrait, null, 1, 0); else drawRivalFrame(video, runtime.holderLm, video.videoWidth / video.videoHeight, rig.cards.filter((c) => c.mode === 'mano').length); }
    }
    next();
  },
};

/* ==========================================================================
   6 · CONTROLADOR: manos → roles → abanico + gesto → cartas → sonido
   ========================================================================== */
const runtime = { handPresent: false, handsCount: 0, state: STATES.LIBRE, pinched: false, pinchRatio: null, tips: null,
  hands: [], roles: { holder: -1, player: -1 }, holderLm: null, anchor: null, lastSeen: 0, lastHolderSeen: -1e9, playerAnchorRaw: null };
const machine = new GestureMachine(settings);
const mkF = (mc = 2.5, b = 6) => new OneEuroFilter(mc, b);
const filt = { u: mkF(), v: mkF(), pu: mkF(1.2, 3), pv: mkF(1.2, 3), roll: mkF(1, 0.5), tu: mkF(), tv: mkF(), iu: mkF(), iv: mkF() };
const busy = () => machine.state === STATES.AGARRE || machine.state === STATES.ARRASTRE;
/* ---- Mouse y pantalla táctil: agarrar una carta de tu mano, arrastrarla y soltarla sobre la mesa ----
   Convive con el gesto: mientras arrastrás con el mouse, el gesto no toca las cartas (y al revés). */
const Mouse = {
  dragging: false, id: null, last: -1e9, hist: [], start: null, hoverId: null, pid: null,
  active() { return UI.started && (IS_PHONE || this.dragging || performance.now() - this.last < 6000); },   // en el celular, las cartas siempre en tu mano
  // punto del puntero en el plano de tu mano (las mismas coordenadas que usa el gesto)
  toPlane(e) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
    const o = camera.position.clone().addScaledVector(camF, PLANE_DIST), plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camF, o);
    const P = new V3(); if (!ray.ray.intersectPlane(plane, P)) return null;
    const d = P.sub(camera.position);
    // también dónde cae sobre la mesa, para saber si la soltaste encima del paño
    const T = new V3(), onTable = ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), T) ? { x: T.x, z: T.z } : null;
    return { x: d.dot(camR), z: -d.dot(camU) - PLANE_DROP, table: onTable };
  },
  // con el mouse se elige exactamente la carta que está debajo del puntero (la de más adelante)
  pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
    const objs = rig.cards.filter((c) => c.mode === 'mano' && c.root.visible).flatMap((c) => c.root.children.filter((m) => m !== c.drop).map((m) => ((m.userData.cardId = c.id), m)));
    const hit = ray.intersectObjects(objs, false)[0];
    return hit ? hit.object.userData.cardId : null;
  },
  holderRecent() { return performance.now() - (runtime.lastHolderWall || -1e9) < 600; },
  // sin la mano que sostiene a la vista, el abanico se muestra quieto abajo para poder usar el mouse
  tick() {
    if (!UI.started) return;
    if (!this.holderRecent() && this.active()) {
      const fz = IS_PHONE ? 0.2 : 0.035;                                // en el celular la mano 3D queda abajo, detrás de tus cartas
      rig.fan.target = { x: 0, z: fz, roll: 0 };                        // alto como para ver las cartas enteras
      if (!rig.fan.visible) { rig.fan.pivot = { x: 0, z: fz }; rig.fan.roll = 0; rig.fan.visible = true; Rig.pickUp(); }
      if (!runtime.anchor) rig.fan.openTarget = this.hoverId || this.dragging ? 1 : 0.55;
    } else if (!this.holderRecent() && !this.active() && rig.fan.visible && !busy() && !this.dragging) { rig.fan.visible = false; Rig.putDown(); }
  },
  down(e) {
    if (!UI.started || Director.paused || this.dragging || busy() || (e.button !== undefined && e.button !== 0)) return;
    this.last = performance.now(); this.tick();
    const p = this.toPlane(e); if (!p) return;
    const id = this.pick(e); if (!id) return;
    const c = card(id); if (!c || c.mode !== 'mano') return;
    e.preventDefault();
    this.dragging = true; this.id = id; this.pid = e.pointerId; this.table = p.table; this.start = { ...p, t: performance.now() }; this.hist = [{ t: performance.now(), x: p.x, z: p.z }];
    try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
    Rig.grab(id, p); Sound.pick(); renderer.domElement.style.cursor = 'grabbing';
  },
  move(e) {
    this.last = performance.now();
    const p = this.toPlane(e); if (!p) return;
    if (this.dragging) {
      if (e.pointerId !== this.pid) return;
      const now = performance.now(); this.hist.push({ t: now, x: p.x, z: p.z }); while (this.hist.length > 2 && this.hist[0].t < now - 120) this.hist.shift();
      this.table = p.table;
      Rig.updateHeld(p, this.vel()); return;
    }
    if (busy() || Director.paused) return;
    const id = this.pick(e);
    if (id !== this.hoverId) { this.hoverId = id; Rig.setHover(id); }
    renderer.domElement.style.cursor = id ? 'grab' : '';
  },
  vel() {
    const h = this.hist; if (h.length < 2) return { vx: 0, vz: 0 };
    const a = h[0], b = h[h.length - 1], dt = Math.max(0.016, (b.t - a.t) / 1000);
    return { vx: (b.x - a.x) / dt, vz: (b.z - a.z) / dt };
  },
  up(e) {
    if (!this.dragging || (e && e.pointerId !== this.pid)) return;
    const p = e ? this.toPlane(e) : null; this.drop(true, p);
  },
  // soltar: dentro de la zona de juego se juega (con la animación de siempre); fuera, vuelve suave a tu mano
  drop(play, p = null) {
    if (!this.dragging) return;
    const id = this.id, v = this.vel(), pid = this.pid; this.dragging = false; this.id = null; this.pid = null;
    try { if (pid !== null && renderer.domElement.hasPointerCapture?.(pid)) renderer.domElement.releasePointerCapture(pid); } catch {}
    renderer.domElement.style.cursor = '';
    const c = card(id); if (!c || c.mode !== 'sostenida') return;
    const at = p || { x: rig.held.x, z: rig.held.z }, ahead = this.start ? this.start.z - at.z : 0;
    // vale soltarla sobre la zona de juego del paño (el centro de la mesa, no tu borde) habiéndola sacado de la mano
    const onCloth = at.table && Math.abs(at.table.x) < TABLE.width / 2 - 0.03 && at.table.z > -TABLE.depth / 2 + 0.03 && at.table.z < 0.03;
    const valid = play && ahead >= 0.02 && (ahead >= 0.05 || query.isInPlayZone(id, at) || onCloth);
    if (!valid) { Rig.cancel(id); return; }
    const speed = Math.hypot(v.vx, v.vz);
    Director.tryPlay(id, { x: clamp(v.vx, -1.5, 1.5), z: Math.min(-0.3, clamp(v.vz, -2, 0)) }, speed > 0.6 ? 'lanzamiento' : 'apoyo');
  },
};
{
  const el = renderer.domElement; el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => Mouse.down(e));
  el.addEventListener('pointermove', (e) => Mouse.move(e));
  el.addEventListener('pointerup', (e) => Mouse.up(e));
  el.addEventListener('pointercancel', () => Mouse.drop(false));
  el.addEventListener('lostpointercapture', () => { if (Mouse.dragging) Mouse.drop(false); });
  el.addEventListener('pointerleave', () => { if (!Mouse.dragging && Mouse.hoverId) { Mouse.hoverId = null; Rig.setHover(null); } });
}

const pusher = new PushDetector(settings);
const Controller = {
  onFrame(res, t, aspect) {
    runtime.frameT = t;
    const lms = res && res.landmarks ? res.landmarks : [];
    const hd = res && (res.handedness || res.handednesses) || [];
    const hands = lms.map((lm, i) => ({ ...handFeatures(lm, res.worldLandmarks?.[i], aspect || 16 / 9), lm, label: hd[i]?.[0]?.categoryName || null, labelScore: hd[i]?.[0]?.score ?? 0 }));
    // roles por continuidad: la mano que sostiene sigue siendo la misma; recordamos dónde estaba hasta 1,5 s
    if (t - runtime.lastHolderSeen > 1500) runtime.holderPalm = null;
    if (t - runtime.lastSeen > 1500) runtime.playerAnchorRaw = null;
    let roles = assignRoles(hands, settings, { busy: busy(), playerAnchor: runtime.playerAnchorRaw, holderPalm: runtime.holderPalm });
    // Si la continuidad dejó los roles al revés (pasa cuando una mano se pierde un momento), y el detector ve claro
    // izquierda y derecha durante ~1/3 de segundo, se corrige: la que sostiene es la del lado calibrado.
    if (settings.holderLabel && hands.length === 2 && hands[0].label && hands[1].label && hands[0].label !== hands[1].label
        && hands[0].labelScore > 0.8 && hands[1].labelScore > 0.8) {
      const byLabel = hands[0].label === settings.holderLabel ? 0 : 1;
      if (roles.holder !== byLabel) {
        runtime.roleConflict = (runtime.roleConflict || 0) + 1;
        if (runtime.roleConflict >= 10 && !busy()) { roles = { holder: byLabel, player: 1 - byLabel }; runtime.holderPalm = hands[byLabel].palm; runtime.playerAnchorRaw = hands[1 - byLabel].anchor; runtime.roleConflict = 0;
          machine.reset(); machine.enter(t, hands[1 - byLabel].pinchRatio); }
      } else runtime.roleConflict = 0;
    } else runtime.roleConflict = 0;
    // Con las manos cerca (al agarrar del abanico) la cámara a veces confunde cuál es cuál por un instante. Si la "que juega"
    // salta de lugar pero la otra está justo donde estaba, se sigue a la correcta (y la que sostiene vuelve a ser la otra).
    {
      const prev = runtime.playerAnchorRaw, jd = settings.jumpDist ?? 0.12;
      if (prev && hands.length === 2 && roles.player >= 0 && t - runtime.lastSeen < 300) {
        const o = 1 - roles.player, dP = Math.hypot(hands[roles.player].anchor.u - prev.u, hands[roles.player].anchor.v - prev.v), dO = Math.hypot(hands[o].anchor.u - prev.u, hands[o].anchor.v - prev.v);
        if (dP > jd && dO < jd && dO < dP) { roles = { holder: roles.player, player: o }; (runtime.swapFixes ||= []).push(t); }
      }
    }
    runtime.hands = hands; runtime.roles = roles; runtime.handsCount = hands.length;
    // si todavía no sabemos cuál es la mano que sostiene (sin calibrar), se aprende la primera vez que se ven las dos bien
    // Sin calibrar todavía: se aprende cuál es (izquierda/derecha del detector) la mano que sostiene, por votos,
    // mirando cuál de las dos está del lado elegido. Hacen falta muchos cuadros de acuerdo para decidir.
    if (!settings.holderLabel && hands.length === 2 && hands[0].label && hands[1].label && hands[0].label !== hands[1].label
        && hands[0].labelScore > 0.8 && hands[1].labelScore > 0.8) {
      const leftIdx = hands[0].palm.u <= hands[1].palm.u ? 0 : 1, side = settings.holderSide === 'derecha' ? 1 - leftIdx : leftIdx;
      const v = (runtime.labelVotes ||= { Left: 0, Right: 0 }); v[hands[side].label]++;
      const tot = v.Left + v.Right, best = v.Left >= v.Right ? 'Left' : 'Right';
      if (tot >= 30 && v[best] / tot >= 0.8) settings.holderLabel = best;
    }
    filt.u.minCutoff = filt.v.minCutoff = settings.filterMinCutoff; filt.u.beta = filt.v.beta = settings.filterBeta;

    // 1) Mano que sostiene → abanico
    let holder = hands[roles.holder];
    // Si la mano que sostiene se está yendo por abajo (la muñeca ya salió de cuadro), las cartas se apoyan en la mesa
    // en vez de seguirla hasta el borde, donde quedan cortadas y cualquier movimiento brusco puede tirar una.
    if (holder) {
      const out = holder.lm[0].y > (settings.holderOutWrist ?? 1.04);
      if (out) { runtime.holderOutSince ??= t; } else if (holder.lm[0].y < (settings.holderOutWrist ?? 1.04) - 0.04) runtime.holderOutSince = null;
      if (runtime.holderOutSince != null && t - runtime.holderOutSince > 150) holder = null;
    } else runtime.holderOutSince = null;
    if (holder) {
      // si la "mano que sostiene" salta de lugar de un cuadro a otro, la cámara la confundió con la otra: se reinicia el empujón
      const hp = runtime.holderPalmPrev;
      if (!hp || t - runtime.lastHolderSeen > 300 || Math.hypot(holder.palm.u - hp.u, holder.palm.v - hp.v) > 0.08) { runtime.holderStableSince = t; pusher.reset(); }
      runtime.holderPalmPrev = holder.palm;
      runtime.lastHolderSeen = t; runtime.lastHolderWall = performance.now(); runtime.holderLm = holder.lm; runtime.holderPalm = holder.palm;
      {
        const p = cameraToPlane(filt.pu.filter(holder.palm.u, t), filt.pv.filter(holder.palm.v, t), settings);
        rig.fan.target = { x: p.x, z: p.z - 0.012, roll: clamp(filt.roll.filter(holder.roll, t), -0.6, 0.6) * 0.8 };
        if (!rig.fan.visible) { rig.fan.pivot = { x: rig.fan.target.x, z: rig.fan.target.z }; rig.fan.roll = rig.fan.target.roll; }
        // Última carta: la mano que la sostiene la puede tirar empujando hacia la mesa
        const inHand = rig.cards.filter((c) => c.mode === 'mano');
        // (solo con la mano ya asentada: las cartas en la mano hace 2 s y la misma mano hace 1 s; levantarla no es empujar)
        if (settings.lastCardPush && rig.fan.visible && t - (rig.fan.shownAt ?? -1e9) > 2000 && t - (runtime.holderStableSince ?? t) > 1000 && inHand.length === 1 && !busy() && !Mouse.dragging && !Director.paused && game.canPlay('yo') && !Director.rivalBusy) {
          if (!UI.lastCardHinted) { UI.lastCardHinted = true; setTimeout(() => { if (rig.cards.filter((c) => c.mode === 'mano').length === 1) UI.hint('Te queda una: empujá esa mano hacia la mesa para tirarla.', 4500); }, 700); }
          const push = pusher.update(t, p, holder.scaleLog);
          if (push) { Sound.pick(); Director.tryPlay(inHand[0].id, { x: push.vx, z: push.vz }, 'lanzamiento'); machine.lastDecision = `Última carta tirada con la mano que sostiene (${push.forward.toFixed(2)} m/s)`; }
        } else pusher.reset();
      }
      if (!rig.fan.visible) { rig.fan.visible = true; rig.fan.shownAt = t - (rig.fan.hiddenAt != null && t - rig.fan.hiddenAt < 800 ? 1e6 : 0); Rig.pickUp(); }   // las levantaste de la mesa
    } else if (t - runtime.lastHolderSeen > Math.max(settings.lostGraceMs, 450) || (runtime.holderOutSince != null && t - runtime.holderOutSince > 150)) {
      runtime.holderLm = null; pusher.reset();
      if (rig.fan.visible && !Mouse.active()) { rig.fan.visible = false; rig.fan.hiddenAt = t; if (!busy()) Rig.putDown(); }
      filt.pu.reset(); filt.pv.reset(); filt.roll.reset();
    }

    // 2) Mano que juega → máquina de estados
    const player = hands[roles.player];
    let input = { t, present: false };
    if (player) {
      // ¿Es otra mano? (la cámara cambió cuál es cuál, típico al subir o bajar con las manos cortadas en el borde)
      const prev = runtime.playerAnchorRaw;
      let jumped = false;
      if (settings.jumpReenter !== false && prev && t - runtime.lastSeen < 300 && Math.hypot(player.anchor.u - prev.u, player.anchor.v - prev.v) > (settings.jumpDist ?? 0.12)) {
        (runtime.jumps ||= []).push({ t, d: +Math.hypot(player.anchor.u - prev.u, player.anchor.v - prev.v).toFixed(3), n: hands.length, busy: busy(), r: +player.pinchRatio.toFixed(2) });
        for (const k of ['u', 'v', 'tu', 'tv', 'iu', 'iv']) filt[k].reset();
        jumped = true;
      }
      const au = filt.u.filter(player.anchor.u, t), av = filt.v.filter(player.anchor.v, t);
      const pos = cameraToPlane(au, av, settings);
      input = { t, present: true, pos, pinchRatio: player.pinchRatio, scaleLog: player.scaleLog };
      if (jumped) {
        if (busy()) { machine.rebase(t, pos, player.scaleLog); machine.lastDecision = 'Saltó el punto de la mano: se re-ancla el gesto'; }
        else { machine.reset(); machine.enter(t, player.pinchRatio); }
      }
      runtime.tips = {
        thumb: cameraToPlane(filt.tu.filter(player.thumb.u, t), filt.tv.filter(player.thumb.v, t), settings),
        index: cameraToPlane(filt.iu.filter(player.index.u, t), filt.iv.filter(player.index.v, t), settings),
      };
      runtime.anchor = { u: au, v: av }; runtime.playerAnchorRaw = player.anchor; runtime.pinchRatio = player.pinchRatio; runtime.lastSeen = t;
    } else if (t - runtime.lastSeen > settings.lostGraceMs) {
      runtime.tips = null; runtime.anchor = null;
      for (const k of ['u', 'v', 'tu', 'tv', 'iu', 'iv']) filt[k].reset();
    }
    runtime.handPresent = hands.length > 0 || t - runtime.lastSeen < settings.lostGraceMs;

    // en pausa, o mientras arrastrás con el mouse, el gesto no mueve cartas
    const gestureOff = Director.paused || Mouse.dragging;
    for (const ev of gestureOff ? [] : machine.update(input, query)) {
      if (ev.type === 'hover') Rig.setHover(ev.cardId);
      else if (ev.type === 'grab') { Rig.grab(ev.cardId, ev.at); Sound.pick(); }
      else if (ev.type === 'throw') { Director.tryPlay(ev.cardId, ev.velocity, ev.mode); }
      else if (ev.type === 'cancel') { Rig.cancel(ev.cardId); Coach.cancels++; }
    }
    if (input.present && busy() && !Mouse.dragging) Rig.updateHeld(input.pos, machine.velocity);
    // el abanico se abre solo cuando la OTRA mano se acerca
    if (Mouse.active() && !input.present) rig.fan.openTarget = Mouse.hoverId ? 1 : 0.55;
    else if (input.present) { const d = Math.hypot(input.pos.x - (rig.fan.pivot.x + fanSide()), input.pos.z - (rig.fan.pivot.z + fanDrop())); rig.fan.openTarget = clamp((0.2 - d) / 0.08, 0, 1); }
    else rig.fan.openTarget = 0;
    if (rig.cards.some((c) => c.sel)) rig.fan.openTarget = 1;
    Calib.update(hands, t);
    if (!rig.fan.visible && !busy() && !Mouse.dragging) for (const c of rig.cards) if (c.mode === 'mano') c.mode = 'mesa';
    runtime.state = machine.state; runtime.pinched = machine.pinched;
  },
};

/* ==========================================================================
   7 · INTERFAZ
   ========================================================================== */
const $ = (id) => document.getElementById(id);
const STATE_LABEL = { LIBRE: 'Libre', 'SELECCIÓN': 'Selección', AGARRE: 'Agarre', ARRASTRE: 'Arrastre', LANZAMIENTO: 'Lanzamiento', 'CANCELACIÓN': 'Amague' };
const UI = {
  started: false, played: 0, hintTimer: 0, oneHandHinted: false,
  hint(text, ms = 0) {
    const h = $('hint'); h.textContent = text; h.classList.remove('hidden');
    clearTimeout(this.hintTimer); if (ms) this.hintTimer = setTimeout(() => h.classList.add('hidden'), ms);
  },
  onPlayed() { this.played++; if (this.played === 1 && !IS_PHONE) this.hint('¡Eso! Para amagar, sacá una carta y soltala cerca de tu mano.', 6000); },
  tick() {
    const st = $('statusPill'); st.dataset.hand = this.started && runtime.handPresent ? '1' : '0';
    st.dataset.held = runtime.state === STATES.AGARRE || runtime.state === STATES.ARRASTRE ? '1' : '0';
    const hands = runtime.handsCount === 2 ? 'dos manos' : runtime.handsCount === 1 ? 'una mano' : 'sin manos';
    $('stateLabel').textContent = !this.started ? 'Cámara apagada' : Net.role ? (Net.connected ? `En línea · sala ${Net.room}` : 'Esperando a tu amigo…')
      : !Tracker.running ? 'Sin cámara · mouse o dedo' : `Vista previa del rival · ${hands}`;
    for (const id of ['bazas', 'rivalCard', 'cantoDock', 'turnArc']) $(id).style.visibility = this.started ? '' : 'hidden';
    RivalCard.tick(); renderBazas(); Practice.tick();
    if (this.started && Tracker.running && !Mouse.active() && runtime.handsCount === 0 && performance.now() - runtime.lastSeen > 2500 && $('hint').classList.contains('hidden') && this.played === 0)
      this.hint('Levantá una mano frente a la cámara para tomar tus cartas.', 3000);
    if (this.started && runtime.handsCount === 1 && !this.oneHandHinted && rig.fan.visible && this.played === 0) {
      this.oneHandHinted = true; setTimeout(() => { if (runtime.handsCount === 1 && this.played === 0) this.hint('Levantá la otra mano y pasala por encima de una carta para elegirla.', 5000); }, 4000);
    }
    Turn.render();
    if ($('debug').classList.contains('open')) this.debugTick();
  },
  debugTick() {
    $('mState').textContent = STATE_LABEL[runtime.state] || runtime.state;
    $('mHand').textContent = runtime.handsCount ? `${runtime.handsCount} · ${runtime.pinched ? 'pellizco' : 'abierta'}` : 'no detectada';
    $('mSpeed').textContent = `${machine.velocity.forward.toFixed(2)} m/s`;
    $('mFps').textContent = `${Tracker.fps.toFixed(0)} cuadros/s`;
    $('mInfer').textContent = `${Tracker.inferMs.toFixed(1)} ms`;
    const r = runtime.pinchRatio;
    $('mPinch').textContent = r == null ? '—' : r.toFixed(2);
    $('pinchFill').style.width = `${Math.min(100, (r ?? 0) * 100)}%`;
    $('pinchFill').style.background = runtime.pinched ? 'var(--accent)' : 'var(--ink-dim)';
    $('markOn').style.left = `${settings.pinchOn * 100}%`; $('markOff').style.left = `${settings.pinchOff * 100}%`;
    $('decision').textContent = machine.lastDecision;
    this.drawCamOverlay();
  },
  drawCamOverlay() {
    const cv = $('camOverlay'), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const x = cv.getContext('2d'), W = cv.width, H = cv.height; x.clearRect(0, 0, W, H);
    const va = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9, ca = W / H;
    let sw = W, sh = H, ox = 0, oy = 0;
    if (va > ca) { sw = H * va; ox = (W - sw) / 2; } else { sh = W / va; oy = (H - sh) / 2; }
    const P = (u, v) => [ox + u * sw, oy + v * sh];
    x.setLineDash([5 * dpr, 5 * dpr]); x.strokeStyle = 'rgba(243,234,217,.7)'; x.lineWidth = 1.5 * dpr;
    const [a, b] = P(settings.calU0, settings.calV0), [c, d] = P(settings.calU1, settings.calV1);
    x.strokeRect(a, b, c - a, d - b); x.setLineDash([]);
    runtime.hands.forEach((h, idx) => {
      const isHolder = idx === runtime.roles.holder, isPlayer = idx === runtime.roles.player;
      const col = isHolder && !isPlayer ? '#e3b45a' : '#8fd19e';
      const pts = h.lm.map((p) => P(1 - p.x, p.y));
      x.strokeStyle = col; x.globalAlpha = 0.85; x.lineWidth = 2 * dpr;
      for (const cn of Tracker.HAND_CONNECTIONS || []) { x.beginPath(); x.moveTo(...pts[cn.start]); x.lineTo(...pts[cn.end]); x.stroke(); }
      x.globalAlpha = 1;
      for (let i = 0; i < pts.length; i++) { x.beginPath(); x.arc(...pts[i], (i === 4 || i === 8 ? 4 : 2.5) * dpr, 0, Math.PI * 2); x.fillStyle = i === 4 || i === 8 ? col : '#f3ead9'; x.fill(); }
    });
    if (runtime.anchor) { const [p, q] = P(runtime.anchor.u, runtime.anchor.v); x.beginPath(); x.arc(p, q, 7 * dpr, 0, Math.PI * 2); x.strokeStyle = runtime.pinched ? '#e3b45a' : '#fff'; x.lineWidth = 2 * dpr; x.stroke(); }
  },
};

// --- Controles del panel de depuración ---
const CONTROLS = {
  ctlPinch: [['pinchOn', 'Umbral para agarrar', 0.1, 0.6, 0.01], ['pinchOff', 'Umbral para soltar', 0.2, 0.9, 0.01], ['pinchOnFrames', 'Cuadros para confirmar agarre', 1, 6, 1], ['pinchOffFrames', 'Cuadros para confirmar apertura', 1, 6, 1]],
  ctlThrow: [['throwMinSpeed', 'Velocidad mínima (m/s)', 0.15, 1.5, 0.01], ['throwMaxAngle', 'Desvío máximo (°)', 20, 85, 1], ['minThrowTravel', 'Recorrido mínimo (m)', 0, 0.12, 0.005],
    ['placeTravel', 'Llevarla adelante y soltar juega desde (m)', 0.02, 0.15, 0.005],
    ['depthAssist', 'Aporte de acercar la mano a la cámara', 0, 0.8, 0.01], ['aimAssist', 'Ayuda de puntería', 0, 1, 0.05], ['dropInZoneCounts', 'Soltar adelante también juega', null],
    ['lastCardPush', 'Última carta: tirarla empujando la mano que la sostiene', null], ['lastCardSpeed', 'Empujón de la última carta (m/s)', 0.25, 1.2, 0.01]],
  ctlGame: [['turnSeconds', 'Tiempo por turno (s)', 15, 120, 5], ['timeoutRule', 'Si se acaba el tiempo', ['carta automática', 'pierde la mano']], ['flor', 'Se juega con flor (desde la próxima partida)', null], ['rivalVoice', 'El rival habla en voz alta', null]],
  ctlFilter: [['filterMinCutoff', 'Suavizado en reposo (Hz)', 0.2, 5, 0.1], ['filterBeta', 'Respuesta al movimiento rápido', 0, 15, 0.1], ['hoverMargin', 'Margen para seleccionar (m)', 0, 0.05, 0.001],
    ['lostGraceMs', 'Tolerancia si se pierde la mano (ms)', 0, 1000, 10], ['volume', 'Volumen', 0, 1, 0.05]],
  ctlCal: [['holderSide', 'Mano que sostiene las cartas', ['izquierda', 'derecha']], ['calU0', 'Borde izquierdo', 0, 0.5, 0.01], ['calU1', 'Borde derecho', 0.5, 1, 0.01], ['calV0', 'Borde superior', 0, 0.6, 0.01], ['calV1', 'Borde inferior', 0.4, 1, 0.01]],
};
function buildControls() {
  for (const [host, list] of Object.entries(CONTROLS)) {
    const el = $(host); el.innerHTML = '';
    for (const [key, label, min, max, step] of list) {
      const row = document.createElement('div'); row.className = 'ctl';
      if (Array.isArray(min)) {
        row.innerHTML = `<label for="s_${key}">${label}</label><select id="s_${key}">${min.map((o) => `<option ${settings[key] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
        const sel = row.querySelector('select'); sel.onchange = () => { settings[key] = sel.value; saveSettings(); };
      } else if (min === null) {
        row.className += ' check';
        row.innerHTML = `<label for="s_${key}">${label}</label><input type="checkbox" id="s_${key}">`;
        const inp = row.querySelector('input'); inp.checked = !!settings[key];
        inp.onchange = () => { settings[key] = inp.checked; saveSettings(); };
      } else {
        const dec = step >= 1 ? 0 : String(step).split('.')[1].length;
        row.innerHTML = `<label for="s_${key}">${label}</label><output>${(+settings[key]).toFixed(dec)}</output><input type="range" id="s_${key}" min="${min}" max="${max}" step="${step}" value="${settings[key]}">`;
        const inp = row.querySelector('input'), out = row.querySelector('output');
        inp.oninput = () => { settings[key] = +inp.value; out.textContent = (+inp.value).toFixed(dec); saveSettings(); };
      }
      el.appendChild(row);
    }
  }
}
buildControls();
$('resetSettings').onclick = () => { Object.assign(settings, DEFAULT_SETTINGS); saveSettings(); buildControls(); };
$('centerCal').onclick = () => {
  if (!runtime.hands.length) { UI.hint('Primero poné las manos frente a la cámara.', 2500); return; }
  // centra el recuadro en tus manos, dejándolas en la parte de abajo (donde va el abanico)
  const us = runtime.hands.map((h) => h.palm.u), vs = runtime.hands.map((h) => h.palm.v);
  const cu = (Math.min(...us) + Math.max(...us)) / 2, cv = Math.max(...vs);
  const wu = settings.calU1 - settings.calU0, wv = settings.calV1 - settings.calV0;
  const nz = (0.07 - HAND_PLANE.zFar) / (HAND_PLANE.zNear - HAND_PLANE.zFar);
  settings.calU0 = clamp(cu - wu / 2, 0, 1 - wu); settings.calU1 = settings.calU0 + wu;
  settings.calV0 = clamp(cv - nz * wv, 0, 1 - wv); settings.calV1 = settings.calV0 + wv;
  saveSettings(); buildControls();
};
const toggleDebug = () => { const open = $('debug').classList.toggle('open'); $('debugBtn').classList.toggle('on', open); guideLine.visible = open; };
const resetCards = () => { $('final').classList.remove('show'); Rig.gather(); clearTimeout(Director.nextTimer); setTimeout(() => Director.start(), 900); };
$('debugBtn').onclick = toggleDebug; $('resetBtn').onclick = resetCards;
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'D' && e.shiftKey) { IADiag.toggle(); return; }
  if (e.key === 'd') toggleDebug();
  if (e.key === 'r' || e.key === 'R') resetCards();
  if (e.key === 'v' || e.key === 'V') Voice.toggle();
  if (e.key === 'p' || e.key === 'P' || (e.key === 'Escape' && Director.paused)) Director.paused ? Director.resume() : Director.pause('yo');
});

// Sin cámara: se juega con el mouse o con el dedo (las cartas se arrastran a la mesa)
// Modo elegido en el inicio: 'bot' (contra la computadora), 'host' (con un amigo), 'guest' (invitado por link), 'practica'
const INVITE = new URLSearchParams(location.search).get('sala');
if (INVITE) {
  $('intro').classList.add('invited');
  $('lead').textContent = 'Te invitaron a una partida de truco. Activá tu cámara (y el micrófono, para hablar y cantar) y empezamos.';
  $('startLabel').textContent = 'Unirme a la partida'; $('mouseBtn').textContent = 'o unite con el mouse o el dedo, sin cámara';
}
// qué hacer cuando la cámara está lista (y la calibración hecha)
function proceed(mode) {
  if (mode === 'practica') return Practice.start();
  if (mode === 'bot' && +settings.jugadores === 4) return Mesa4.start();
  if (mode === 'host') return Net.host();
  if (mode === 'guest') return Net.join(INVITE);
  Director.start();
}
async function begin(mode, useCamera = true) {
  const btns = ['startBtn', 'friendBtn', 'practiceBtn'].map($), status = $('introStatus'); btns.forEach((b) => (b.disabled = true)); status.className = '';
  Sound.init(); Sound.ctx?.resume();
  try {
    if (useCamera && !Tracker.running) {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('nomedia'), { name: 'NoMedia' });
      await Tracker.start((m) => (status.textContent = m));
    }
    status.textContent = '';
    UI.started = true; $('intro').classList.add('hidden'); btns.forEach((b) => (b.disabled = false));
    if (!useCamera) { Mouse.last = performance.now(); UI.hint('Arrastrá una carta de tu mano hasta la mesa.', 4000); }
    if (settings.voiceAuto && !Voice.on && mode !== 'practica') Voice.start();
    if (useCamera && !settings.calibrated) { Calib.after = () => proceed(mode); Calib.start(); } else proceed(mode);
  } catch (e) {
    console.error(e); btns.forEach((b) => (b.disabled = false)); status.className = 'error';
    const msg = {
      NotAllowedError: 'No se dio permiso para usar la cámara. Habilitalo desde el ícono de la cámara en la barra de direcciones y volvé a intentar.',
      NotFoundError: 'No se encontró ninguna cámara conectada.',
      NotReadableError: 'La cámara está siendo usada por otra aplicación. Cerrala y volvé a intentar.',
      NoMedia: 'Este navegador no permite usar la cámara desde esta página. Probá con Chrome o Edge actualizados.',
    }[e.name] || 'No se pudo cargar el reconocimiento de manos. Revisá la conexión a internet y volvé a intentar.';
    status.textContent = msg;
  }
}
$('startBtn').onclick = () => begin(INVITE ? 'guest' : 'bot');
$('friendBtn').onclick = () => begin('host');
$('practiceBtn').onclick = () => begin('practica');
$('mouseBtn').onclick = () => begin(INVITE ? 'guest' : 'bot', false);


/* ==========================================================================
   8 · PARTIDA: motor de reglas + computadora rival + cantos + turno
   ========================================================================== */
let game = new TrucoGame({ target: 30, flor: settings.flor });   // de a 4, se reemplaza por TrucoGame4
const WHO = { yo: 'Vos', rival: 'El rival' };
// El rival habla (voz del navegador). Mientras habla, no se escuchan cantos para no confundirlo con los tuyos.
const Talk = {
  voice: null,
  pick() {
    const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    this.voice = vs.find((v) => v.lang === 'es-AR') || vs.find((v) => v.lang === 'es-US') || vs.find((v) => v.lang?.startsWith('es')) || null;
  },
  say(text, key = null) {
    if (!settings.rivalVoice) return;
    // si hay una grabación para ese canto (assets/voz), se usa esa en lugar de la voz del navegador
    const clip = key && Material.clip('voz', key);
    if (clip) {
      Voice.echo = new Set(detectCantos(text)); Voice.muteUntil = performance.now() + 4000;
      clip.currentTime = 0; clip.volume = settings.volume; clip.onended = () => (Voice.muteUntil = Math.min(Voice.muteUntil, performance.now() + 600));
      clip.play().catch(() => {}); return;
    }
    if (!window.speechSynthesis) return;
    if (!this.voice) this.pick();
    const u = new SpeechSynthesisUtterance(text); u.pitch = this.pitch || 1; this.pitch = 1; u.lang = this.voice?.lang || 'es-AR'; if (this.voice) u.voice = this.voice;
    u.rate = 1.05; u.pitch = 0.92;
    // mientras habla el rival, el micrófono ignora SUS palabras (eco por los parlantes), pero no las tuyas.
    // Nunca queda silenciado para siempre: si el navegador no avisa que terminó, se libera solo.
    Voice.echo = new Set(detectCantos(text)); Voice.muteUntil = performance.now() + 900 + text.length * 85;
    u.onend = u.onerror = () => (Voice.muteUntil = Math.min(Voice.muteUntil, performance.now() + 600));
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  },
};
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => Talk.pick();
const SAY = { truco: '¡Truco!', retruco: '¡Quiero retruco!', vale4: '¡Quiero vale cuatro!', envido: 'Envido', real: 'Real envido', falta: '¡Falta envido!',
  quiero: '¡Quiero!', noquiero: 'No quiero', mazo: 'Me voy al mazo', flor: '¡Flor!' };
const NUM_SAY = (n) => ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete'][n] ?? (n <= 30 ? ['veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve', 'treinta'][n - 20] : `treinta y ${['', 'uno', 'dos', 'tres'][n - 30]}`);
const cardName = (d) => `${{ 1: 'el 1', 10: 'la sota', 11: 'el caballo', 12: 'el rey' }[d.value] || `el ${d.value}`} de ${d.suit}`.replace(/^el 1 de (espadas|bastos)$/, 'el ancho de $1');
const Banner = {
  timer: 0,
  show(text, who, { resp = false, undo = false, ms, big = false, tone = '' } = {}) {
    const b = $('cantoBanner'); $('cantoText').textContent = text; $('cantoWho').textContent = who;
    b.classList.toggle('resp', resp && !big); b.classList.toggle('big', big); b.dataset.tone = tone; void undo;
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.timer); this.timer = setTimeout(() => b.classList.remove('show'), ms || (resp ? 2400 : 3600));
  },
  hide() { $('cantoBanner').classList.remove('show'); },
  // cada canto o respuesta, de cualquiera de los dos, se anuncia grande en el medio
  canto(by, r) {
    const resp = r.kind === 'respuesta', other = Mesa4.on ? NAME4[by] : Net.role ? 'tu amigo' : 'la compu';
    const who = by === 'yo' ? (resp ? 'Respondiste' : 'Cantaste') : `${resp ? 'Respondió' : 'Cantó'} ${other}`;
    const text = resp || r.kind === 'aviso' ? r.label : `¡${r.label}!`;
    this.show(text, who, { big: true, tone: r.key === 'quiero' ? 'yes' : r.key === 'noquiero' || r.key === 'mazo' ? 'no' : '', ms: 2600 });
  },
};
const snapGame = () => JSON.stringify({ muestra: game.muestra, scores: game.scores, truco: game.truco, envido: game.envido, pending: game.pending, log: game.log, over: game.over, handOver: game.handOver, flored: game.flored, declare: game.declare });

const RIVAL = () => (Net.role ? 'tu amigo' : 'el rival');
const Director = {
  botTimer: 0, nextTimer: 0, undoSnap: null, rivalBusy: false, paused: null, deferred: null,
  // ¿quién es el rival? la computadora (null), o una persona conectada (Net.role = 'host' | 'guest')
  get vsBot() { return !Net.role; },
  start() {
    if (Mesa4.on) return Mesa4.start();
    if (Net.role === 'guest') return;                                      // el invitado recibe la partida del anfitrión
    game.flor = !!settings.flor; game.target = +settings.target || 30;
    Bot.setup(settings.dificultad || 'avanzado', settings.personalidad || 'al azar', Perfil.model);   // nivel y estilo de la compu (personalidad nueva en cada partida si es "al azar")
    game.newGame(); Anotador.reset(); $('final').classList.remove('show'); History.startGame();
    Net.send({ t: 'newGame' });
    this.startHand(true);
  },
  startHand(first = false) {
    if (Net.role === 'guest') return;
    clearTimeout(this.botTimer); clearTimeout(this.nextTimer); RivalCard.last = '';
    if (!first) game.newHand();
    machine.reset(); renderCantos(); Turn.reset(); Perfil.handStart(game);
    Net.sendDeal();
    // se mezcla y corta el pie; después se reparte
    // reparte el pie (el mazo va a su derecha) y corta el mano; después se reparte
    Shuffle.play(game.mano, () => {
      Rig.deal(game.hands.yo); renderCantos(); Turn.reset();
      UI.hint(game.mano === 'yo' ? `Sos mano: empezás vos. Repartió ${RIVAL()}.` : `Es mano ${RIVAL()}: empieza. Repartiste vos.`, 3000);
      this.nextTimer = setTimeout(() => this.afterChange(), 1700);
    });
  },
  // Después de cada cambio, decide qué sigue
  afterChange() {
    renderCantos(); Turn.sync(); renderTantos();
    if (Net.role === 'host') Net.flush();
    if (game.over) {
      const w = (this.muestraUntil || 0) - performance.now();
      if (w > 0) { clearTimeout(this.overTimer); this.overTimer = setTimeout(() => this.gameOver(), w); return; }
      return this.gameOver();
    }
    if (game.handOver || !this.vsBot) return;                             // con una persona, el rival juega solo
    // los tiempos de la compu son al azar y no dependen de sus cartas (no delatan si tiene buena o mala mano)
    if (game.declare) { if (game.actor() === 'rival') this.schedule(() => this.botDeclare(), 1200 + Math.random() * 700); return; }
    const top = game.pending[game.pending.length - 1];
    if (top && top.by === 'yo') return this.schedule(() => this.botRespond(), 2100 + Math.random() * 1100);   // deja tiempo para "Anular"
    if (!top && game.turn === 'rival' && !this.rivalBusy) return this.schedule(() => this.botTurn(), 1300 + Math.random() * 900);
  },
  // lo que hace la computadora espera si la partida está en pausa
  schedule(fn, ms) { clearTimeout(this.botTimer); this.botTimer = setTimeout(() => (this.paused ? (this.deferred = fn) : fn()), ms); },
  pause(by = 'yo', fromNet = false) {
    if (this.paused || !UI.started || game.over) return;
    this.paused = { by, at: performance.now() };
    if (rig.heldId) { Rig.cancel(rig.heldId); machine.reset(); }
    Mouse.drop(false);
    speechSynthesis?.cancel?.();
    $('pausaWho').innerHTML = by === 'yo' ? 'La pediste <b>vos</b>' : `La pidió <b>${Net.role ? 'tu amigo' : 'el rival'}</b>`;
    $('pausa').classList.add('show'); $('turnArc').classList.add('paused'); Turn.render();
    if (!fromNet) Net.send({ t: 'pause' });
  },
  resume(fromNet = false) {
    if (!this.paused) return;
    this.paused = null; $('pausa').classList.remove('show'); $('turnArc').classList.remove('paused');
    const fn = this.deferred; this.deferred = null; if (fn) this.schedule(fn, 600);
    Turn.render();
    if (!fromNet) Net.send({ t: 'resume' });
  },
  handle(events, queue = true) {
    if (queue && Net.role === 'host') Net.queue(events);
    for (const ev of events) {
      if (ev.type === 'baza') {
        const txt = ev.winner === 'parda' ? 'Parda' : ev.winner === 'yo' ? 'Baza para vos' : `Baza para ${RIVAL()}`;
        setTimeout(() => UI.hint(txt, 1600), 350);
      } else if (ev.type === 'envido') this.showEnvido(ev);
      else if (ev.type === 'muestra') this.showMuestra(ev);
      else if (ev.type === 'mostrar') this.startMuestra(ev);
      else if (ev.type === 'muestraFin') { const h = this.heldHandEnd; this.heldHandEnd = null; if (h) this.handEnd(h, true); }
      else if (ev.type === 'declarar') {
        Banner.show('Envido querido', ev.first === 'yo' ? 'Sos mano: decí tus tantos' : `Es mano ${RIVAL()}: dice primero`, { resp: true, ms: 2200 });
        if (ev.first === 'yo') UI.hint(Voice.on ? 'Decí tus tantos en voz alta, o tocá «Tengo…».' : 'Tocá «Tengo…» para decir tus tantos.', 3200);
      } else if (ev.type === 'tantos') this.showTantos(ev);
      else if (ev.type === 'flor') { Anotador.sync(game.scores); if (ev.by === 'rival') RivalCard.set('¡Flor!', true); }
      else if (ev.type === 'handEnd') this.handEnd(ev);
    }
  },
  // Cada declaración se ve en el diálogo de quien habla: el del rival en su tarjeta (y con su voz); la tuya en el cartel
  showTantos(ev) {
    const first = !game.envido.result && game.declare && game.declare.step === 1;
    if (ev.by === 'rival') {
      const txt = ev.value === 'buenas' ? (this.vsBot ? frase('buenas') : 'Son buenas') : first ? `Tengo ${ev.value}` : `${ev.value} son mejores`;
      RivalCard.set(txt, true, 3600);
      if (this.vsBot) Talk.say(ev.value === 'buenas' ? txt : first ? `Tengo ${NUM_SAY(ev.value)}` : `${NUM_SAY(ev.value)} son mejores`, ev.value === 'buenas' ? 'buenas' : null);
    } else {
      Banner.show(ev.value === 'buenas' ? 'Son buenas' : `${ev.value}`, ev.value === 'buenas' ? 'Dijiste' : first ? 'Dijiste tus tantos' : 'Tus tantos', { resp: true, ms: 2000 });
    }
  },
  showEnvido(ev) {
    if (ev.refused) { Anotador.sync(game.scores); History.envido(ev.winner); return; }
    // resultado del envido después de la declaración: las cartas se muestran al final de la mano y ahí se anotan los puntos
    setTimeout(() => {
      const later = ev.pendiente && !game.over;
      const who = ev.winner === 'yo' ? `${ev.points} para vos${later ? ' · mostrás al final' : ''}` : `${ev.points} para ${RIVAL()}${later ? ' · muestra al final' : ''}`;
      const sd = ev.said || {}, tie = typeof sd.yo === 'number' && sd.yo === sd.rival;
      Banner.show(ev.winner === 'yo' ? '¡Envido tuyo!' : `Envido de ${RIVAL()}`, `${who}${tie ? ' · empate: gana la mano' : ''}`, { resp: true, ms: 2800 });
      Anotador.sync(game.scores);
    }, 1300);
    History.envido(ev.winner);
  },
  // Terminada la mano, el que ganó el envido tiene unos segundos para tirar a la mesa, boca arriba, las cartas de su tanto
  startMuestra(ev) {
    const other = Net.role ? 'tu amigo' : 'la compu';
    if (ev.by === 'yo') {
      // sin cartel en el medio: la mesa queda libre para ver las cartas; el reloj de abajo dice "Mostrá tus tantos"
      const what = ev.need > 1 ? 'tus cartas del tanto' : 'tu carta del tanto';
      UI.hint(`Ganaste el envido: ${IS_PHONE ? 'tocá' : 'tirá a la mesa'} ${what} (${ev.seconds} s)`, 4200);
      void other;
    } else {
      RivalCard.set(this.vsBot ? 'Mostrando los tantos…' : 'Tiene que mostrar los tantos', true, 3000);
      if (this.vsBot) this.schedule(() => this.botShow(), 900);
    }
  },
  // la compu tira sus cartas del tanto, de a una
  botShow() {
    const m = game.muestra; if (!m || m.by !== 'rival') return;
    const id = m.need.find((k) => game.hands.rival.some((c) => c.id === k)); if (!id) return;
    const def = game.hands.rival.find((c) => c.id === id), r = game.showCard('rival', id); if (!r.ok) return;
    this.rivalShowAnim(r, def);
  },
  rivalShowAnim(r, def) {
    const ev = r.events[0];
    RivalCard.set(`Muestra ${cardName(def)}`, true, 2600); this.rivalBusy = true;
    if (Net.role === 'host') { Net.queue(r.events); Net.flush(); }
    Rig.throwRival(def, ev.col, once(() => {
      this.rivalBusy = false; this.handle(r.events.slice(1), false); this.afterChange();
      if (game.muestra && game.muestra.by === 'rival' && this.vsBot) this.schedule(() => this.botShow(), 500);
    }, 3000));
  },
  // vos: la carta que tirás (gesto, mouse o toque) va a la mesa, boca arriba
  showMine(id, velocity, mode) {
    const c = card(id);
    if (!c || !game.hands.yo.some((k) => k.id === id)) { if (c) Rig.cancel(id); return; }
    if (Net.role === 'guest') {
      const m = game.muestra, col = game.bazas.length + (game.current.yo ? 1 : 0) + m.shown.length;
      m.shown.push({ id }); Rig.throwMine(id, velocity, mode, col); Net.act({ a: 'show', id });
      return;
    }
    const r = game.showCard('yo', id);
    if (!r.ok) { Rig.cancel(id); UI.hint(r.reason, 2000); return; }
    Rig.throwMine(id, velocity, mode, r.events[0].col);
    this.handle(r.events); this.afterChange();
  },
  // se acabaron los segundos para mostrar (lo decide el anfitrión o el juego contra la compu)
  muestraTimeout() {
    if (Net.role === 'guest' || !game.muestra) return;
    const r = game.expireMuestra(); this.handle(r.events); this.afterChange();
  },
  // resultado: se cobra el envido (o lo pierde el que no mostró)
  showMuestra(ev) {
    const mine = ev.by === 'yo', other = Net.role ? 'tu amigo' : 'la compu', toWho = ev.to === 'yo' ? 'vos' : other;
    // el resultado va en un aviso chico: las cartas mostradas quedan a la vista sobre la mesa
    this.muestraUntil = performance.now() + 2600;
    if (ev.forfeit) UI.hint(`${mine ? 'No mostraste' : `No mostró ${other}`}: los ${ev.points} del envido son para ${toWho}`, 2800);
    else UI.hint(`${mine ? 'Mostraste' : `Mostró ${other}`} ${ev.value} · +${ev.points} de envido para ${toWho}`, 2800);
    Anotador.sync(game.scores);
    if (!mine && !ev.forfeit) {
      RivalCard.set(`Mis ${ev.value}: ${ev.cards.map(cardName).join(' y ')}`, true, 3600);
      if (this.vsBot && settings.frases !== false && Math.random() < 0.5) Talk.say(`Ahí tenés, ${NUM_SAY(ev.value)}`);
    }
  },
  // Tus tantos (botón, voz o tiempo cumplido)
  declare(what, source) {
    if (this.paused || Mesa4.on) return;
    if (!game.declare || game.actor() !== 'yo') return;
    const d = game.declare;
    if (what === 'buenas' && d.step === 1 && d.pts.yo > manoSaid(d)) { what = 'tantos'; UI.hint('Tenés más tantos: no podés decir «son buenas».', 2600); }
    if (Net.role === 'guest') { Net.act({ a: 'declare', what }); if (source === 'voz') Sound.pick(); return; }
    const r = game.declareTantos('yo', what);
    if (!r.ok) { UI.hint(r.reason, 2200); return; }
    if (source === 'voz') Sound.pick();
    this.handle(r.events); this.afterChange();
  },
  botDeclare() {
    if (!game.declare || game.actor() !== 'rival') return;
    const r = game.declareTantos('rival', Bot.declare(game)); if (!r.ok) return;
    this.handle(r.events); this.afterChange();
  },
  handEnd(ev, afterShow = false) {
    if (game.muestra) { this.heldHandEnd = ev; return; }   // primero se muestra el tanto
    if (!afterShow) clearTimeout(this.botTimer);
    if (ev.reason === 'envido') { this.nextTimer = setTimeout(() => (game.over ? this.gameOver() : this.startHand()), 2800); return; }
    const why = { bazas: '', 'no quiero': ' · no quiso', mazo: ' · al mazo', tiempo: ' · se acabó el tiempo' }[ev.reason] ?? '';
    History.hand(ev); if (this.vsBot) Perfil.learn(game);   // la compu aprende cómo jugás
    const md = Math.max(0, (this.muestraUntil || 0) - performance.now());   // si se mostró el envido, el cartel de la mano va después
    setTimeout(() => {
      Banner.show(ev.winner === 'yo' ? `+${ev.points} para vos` : `+${ev.points} para ${RIVAL()}`, `Mano terminada${why}`, { resp: true, ms: 2600 });
      Anotador.sync(game.scores);
      if (this.vsBot) { const f = frase(ev.winner === 'rival' ? 'ganaMano' : 'pierdeMano'); RivalCard.set(f, true, 2600); if (Math.random() < 0.6) Talk.say(f); }
    }, 700 + md);
    if (machine.state === STATES.AGARRE || machine.state === STATES.ARRASTRE) machine.reset();
    this.nextTimer = setTimeout(() => { Rig.gather(); if (Net.role === 'guest') return; this.nextTimer = setTimeout(() => (game.over ? this.gameOver() : this.startHand()), 1300); }, 3200 + md);
  },
  gameOver() {
    Turn.sync();
    if (this.overShown === game) return; this.overShown = game;
    History.endGame(game.over, game.scores);
    $('finalTitle').textContent = game.over === 'yo' ? '¡Ganaste la partida!' : Net.role ? 'Ganó tu amigo' : 'Ganó el rival';
    $('finalScore').textContent = `${game.scores.yo} a ${game.scores.rival}`;
    $('finalStats').innerHTML = History.summary() + (this.vsBot && Perfil.texto() ? `<p class="perfil">${Perfil.texto()}</p>` : '');
    $('newGameBtn').style.display = Net.role === 'guest' ? 'none' : '';
    $('final').classList.add('show');
  },
  // Intento de jugar una carta por gesto, mouse o tiempo
  tryPlay(id, velocity, mode) {
    const c = card(id);
    if (!c || c.mode === 'vuelo' || c.mode === 'jugada') return;              // nunca dos veces la misma carta
    if (Practice.on) return Practice.play(id, velocity, mode);
    if (Mesa4.on) return Mesa4.tryPlay(id, velocity, mode);
    if (game.muestra && game.muestra.by === 'yo' && !this.paused) return this.showMine(id, velocity, mode);
    if (this.paused || this.rivalBusy || !game.canPlay('yo')) {
      Rig.cancel(id);
      UI.hint(this.paused ? 'La partida está en pausa.' : game.declare ? 'Primero se dicen los tantos.' : game.pending.length ? 'Primero hay que responder el canto.'
        : game.handOver ? 'La mano ya terminó.' : 'Esperá tu turno.', 2000);
      return;
    }
    const column = game.bazaIndex;
    if (Net.role === 'guest') {                                              // se tira enseguida; el anfitrión confirma
      if (!game.hands.yo.some((k) => k.id === id) || Net.pendingPlay) { Rig.cancel(id); return; }
      Net.pendingPlay = id; Net.pendingAt = performance.now(); Rig.throwMine(id, velocity, mode, column); UI.onPlayed(); Net.act({ a: 'play', id });
      return;
    }
    const r = game.play('yo', id);
    if (!r.ok) { Rig.cancel(id); UI.hint(r.reason, 2000); return; }
    Rig.throwMine(id, velocity, mode, column); UI.onPlayed(); this.undoSnap = null;
    this.handle(r.events); this.afterChange();
  },
  // Cantos míos (voz o botón)
  sing(key, source) {
    if (Mesa4.on) return Mesa4.sing(key, source);
    if (this.paused) { UI.hint('La partida está en pausa.', 1600); return; }
    const via = source === 'voz' ? ' · por voz' : '';
    if (Net.role === 'guest') {
      if (!canSing(key)) { const snap = snapGame(), r = game.sing(key, 'yo'); Object.assign(game, JSON.parse(snap)); if (r.reason) UI.hint(r.reason, 2600); return; }
      const info = CANTO_INFO[key]; Net.act({ a: 'sing', key });
      Banner.canto('yo', { key, label: info.label, kind: info.family === 'resp' ? 'respuesta' : info.family === 'mazo' ? 'aviso' : 'canto' });
      if (via) UI.hint('Te escuché' + via, 1400); info.family === 'resp' ? Sound.pick() : Sound.land(0.5);
      return;
    }
    const before = snapGame(), r = game.sing(key, 'yo');
    if (!r.ok) { if (r.reason) UI.hint(r.reason, 2600); return; }
    Banner.canto('yo', r); if (via) UI.hint('Te escuché' + via, 1400);
    if (r.kind === 'respuesta') { Sound.pick(); this.undoSnap = null; }
    else { Sound.land(0.5); this.undoSnap = r.kind === 'canto' && this.vsBot ? before : null; }
    if (Net.role === 'host') Net.queue([{ type: 'canto', by: 'yo', key: r.key, label: r.label, kind: r.kind }]);
    this.handle(r.events); this.afterChange();
  },
  undo() {
    if (!this.undoSnap || this.paused || !this.vsBot || Mesa4.on) return;
    Object.assign(game, JSON.parse(this.undoSnap)); this.undoSnap = null; clearTimeout(this.botTimer); UI.hint('Canto anulado.', 1800); this.afterChange();
  },
  // Lo que canta el rival (computadora o persona): se ve en su tarjeta; la computadora además lo dice con su frase
  rivalSang(r) {
    const isResp = r.kind === 'respuesta';
    const txt = this.vsBot && settings.frases !== false ? (frase(r.key) || r.label) : isResp ? r.label : `¡${r.label}!`;   // la charla es solo ambiente: el canto oficial es r.key
    RivalCard.set(txt, true, isResp ? 3200 : 4000); isResp ? Sound.pick() : Sound.land(0.5); Banner.canto('rival', r);
    if (this.vsBot) Talk.say(txt, r.key); else Voice.hearRemote([r.key]);
    if (Net.role === 'host') Net.queue([{ type: 'canto', by: 'rival', key: r.key, label: r.label, kind: r.kind }]);
    this.handle(r.events); this.afterChange();
    if (!isResp && r.kind !== 'aviso') UI.hint('Te toca responder: “quiero” o “no quiero”.', 3000);
  },
  // La carta del rival: ya está anotada en el juego; la animación solo la muestra
  rivalPlayed(r, def, column) {
    this.rivalBusy = true; Turn.sync();
    RivalCard.set(`Jugó ${cardName(def)}`, false); RivalCard.last = `Jugó ${cardName(def)}`;
    if (Net.role === 'host') { Net.queue(r.events); Net.flush(); }           // el invitado ve todo enseguida (y anima su propia carta)
    Rig.throwRival(def, column, once(() => { this.rivalBusy = false; this.handle(r.events.filter((e) => e.type !== 'played'), false); this.afterChange(); }, 3000));
  },
  botRespond() {
    this.undoSnap = null; RivalCard.last = '';
    const ans = Bot.respond(game); if (!ans) return;
    let r = game.sing(ans, 'rival'); if (!r.ok) r = game.sing('quiero', 'rival');
    this.rivalSang(r);
  },
  botTurn() {
    if (!game.canPlay('rival') || this.rivalBusy) return;
    const s = Bot.maybeSing(game);
    if (s) { const r = game.sing(s, 'rival'); if (r.ok) return this.rivalSang(r); }
    const id = Bot.choosePlay(game), def = game.hands.rival.find((c) => c.id === id), column = game.bazaIndex;
    const r = game.play('rival', id); if (!r.ok) return;
    this.rivalPlayed(r, def, column);
  },
  // Jugadas que llegan del invitado (solo en el anfitrión)
  remoteAct(m) {
    if (this.paused && m.a !== 'resume') return Net.reject(m, 'La partida está en pausa');
    let r;
    if (m.a === 'play') {
      const def = game.hands.rival.find((c) => c.id === m.id), column = game.bazaIndex;
      r = game.play('rival', m.id); if (!r.ok) return Net.reject(m, r.reason);
      return this.rivalPlayed(r, def, column);
    }
    if (m.a === 'sing') { r = game.sing(m.key, 'rival'); if (!r.ok) return Net.reject(m, r.reason); return this.rivalSang(r); }
    if (m.a === 'show') {
      const def = game.hands.rival.find((c) => c.id === m.id);
      r = game.showCard('rival', m.id); if (!r.ok) return Net.reject(m, r.reason);
      return this.rivalShowAnim(r, def);
    }
    if (m.a === 'declare') { r = game.declareTantos('rival', m.what); if (!r.ok) return Net.reject(m, r.reason); this.handle(r.events); this.afterChange(); }
  },
  // Se acabó el tiempo de mi turno
  timeout() {
    if (Mesa4.on) return Mesa4.timeout();
    if (game.declare && game.actor() === 'yo') {   // se dicen solos, sin errores
      const d = game.declare; return this.declare(d.step === 0 || d.pts.yo > manoSaid(d) ? 'tantos' : 'buenas');
    }
    const top = game.pending[game.pending.length - 1];
    if (top && top.by === 'rival') { Banner.show('No quiero', 'Se acabó el tiempo', { resp: true }); const r = game.sing('noquiero', 'yo'); this.handle(r.events); this.afterChange(); return; }
    if (!game.canPlay('yo')) return;
    if (settings.timeoutRule === 'pierde la mano') { const r = game.sing('mazo', 'yo'); r.events.forEach((e) => e.type === 'handEnd' && (e.reason = 'tiempo')); this.handle(r.events); this.afterChange(); return; }
    // carta automática: la más baja
    const low = game.hands.yo.slice().sort((a, b) => trucoRank(a) - trucoRank(b))[0];
    Banner.show('Se acabó tu tiempo', 'Se juega tu carta más baja', { resp: true });
    if (rig.heldId) machine.reset();
    this.tryPlay(low.id, { x: 0, z: -0.3 }, 'apoyo');
  },
};

// lo que dijo la mano (el invitado no conoce los tantos del otro hasta que los dice)
const manoSaid = (d) => (typeof d.said?.[d.order[0]] === 'number' ? d.said[d.order[0]] : d.pts?.[d.order[0]] ?? 0);
// Tus tantos: aparecen en el lugar de la barra de cantos cuando te toca decirlos
function renderTantos() {
  const d = game.declare, mine = !Mesa4.on && d && game.actor() === 'yo' && !Director.paused;
  $('cantoDock').classList.toggle('declaring', !!mine); $('tantosBar').classList.toggle('on', !!mine);
  if (!mine) return;
  $('tantosLabel').textContent = d.step === 0 ? 'Sos mano · tus tantos' : `${Net.role ? 'Tu amigo' : 'Él'} tiene ${manoSaid(d)}`;
  $('tantosSay').textContent = d.step === 0 ? `Tengo ${d.pts.yo}` : `${d.pts.yo} son mejores`;
  $('tantosSay').style.display = d.step === 0 || d.pts.yo > manoSaid(d) ? '' : 'none';   // solo lo que vale decir
  $('tantosGood').style.display = d.step === 1 && d.pts.yo <= manoSaid(d) ? '' : 'none';   // con más tantos, solo se dicen
}
$('tantosSay').onclick = () => Director.declare('tantos', 'botón');
$('tantosGood').onclick = () => Director.declare('buenas', 'botón');
$('pauseBtn').onclick = (e) => { e.stopPropagation(); Director.paused ? Director.resume() : Director.pause('yo'); };
$('resumeBtn').onclick = () => Director.resume();

// Barra de cantos: cada botón se habilita solo si ese canto vale ahora (se prueba sobre una copia del estado)
const BAR_KEYS = ['envido', 'real', 'falta', 'truco', 'mazo', 'quiero', 'noquiero'];
function canSing(key) {
  if (!UI.started || game.over || game.handOver || Director.paused) return false;
  const snap = snapGame(), r = game.sing(key, 'yo'); Object.assign(game, JSON.parse(snap));
  return r.ok;
}
function renderCantos() {
  const top = game.pending[game.pending.length - 1];
  // estado en una línea, arriba de la barra
  const parts = [];
  const tLab = ['', 'Truco', 'Retruco', 'Vale cuatro'][game.truco.level];
  const who = (b) => (b === 'yo' ? 'tuyo' : 'del rival');
  if (game.declare) parts.push(`<b>${game.envido.chain.map((k) => CANTO_INFO[k].label).join(' · ')}</b> querido · ${game.actor() === 'yo' ? 'decí tus tantos' : 'el rival dice sus tantos'}`);
  else if (top) parts.push(`<b>${top.family === 'envido' ? game.envido.chain.map((k) => CANTO_INFO[k].label).join(' · ') : tLab}</b> ${who(top.by)} · ${top.by === 'yo' ? 'esperando respuesta' : 'te toca responder'}`);
  else {
    if (game.envido.status) parts.push(`${game.envido.chain.map((k) => CANTO_INFO[k].label).join(' · ')}: ${game.envido.status}`);
    if (game.truco.level) parts.push(`${tLab}: ${game.truco.status || '—'}`);
  }
  // chapa arriba al centro: qué está cantado y qué falta (se ve siempre mientras dure)
  {
    const chip = $('cantoState'); let html = '', wait = false;
    if (game.declare) { html = `<b>${game.envido.chain.map((k) => CANTO_INFO[k].label).join(' · ')}</b> querido · ${game.actor() === 'yo' ? 'decí tus tantos' : 'dice sus tantos'}`; wait = game.actor() === 'yo'; }
    else if (top) {
      const lab = top.family === 'envido' ? game.envido.chain.map((k) => CANTO_INFO[k].label).join(' · ') : tLab;
      const singer = top.seat && top.seat !== 'yo' ? NAME4[top.seat] : null;
      html = `<b>¡${lab}!</b> ${top.by === 'yo' ? `${singer ? `cantó ${singer}` : 'cantaste vos'} · esperando respuesta` : `cantó ${singer || RIVAL()} · te toca responder`}`; wait = top.by !== 'yo';
    } else if (game.truco.status === 'quiero' && !game.handOver) html = `<b>${tLab}</b> querido · vale ${game.truco.level + 1}`;
    chip.innerHTML = html; chip.classList.toggle('on', !!html && UI.started && !Practice.on); chip.classList.toggle('wait', wait);
  }
  const undo = Director.undoSnap ? '<button id="undoBtn">Anular</button>' : '';
  $('cantoStatus').innerHTML = parts.join(' &nbsp;·&nbsp; ') + undo;
  const ub = document.getElementById('undoBtn'); if (ub) ub.onclick = () => Director.undo();
  // botones
  const next = ['truco', 'retruco', 'vale4'][game.truco.level] || 'vale4';
  $('trucoBtn').dataset.k = next; $('trucoBtn').textContent = CANTO_INFO[next].label;
  $('florBtn').style.display = game.flor ? '' : 'none';
  for (const b of $('cantoBar').querySelectorAll('button')) {
    const ok = canSing(b.dataset.k); b.disabled = !ok;
    b.classList.toggle('pulse', ok && !!top && top.by === 'rival' && (b.dataset.k === 'quiero' || b.dataset.k === 'noquiero'));
  }
}
$('cantoBar').onclick = (e) => { const k = e.target.closest('button')?.dataset.k; if (k) Director.sing(k, 'botón'); };
const setDock = (open) => { $('cantoDock').classList.toggle('collapsed', !open); settings.cantoBarOpen = open; saveSettings(); };
$('cantoToggle').onclick = () => setDock($('cantoDock').classList.contains('collapsed'));
setDock(settings.cantoBarOpen !== false);
setInterval(() => { if (UI.started) { renderCantos(); renderTantos(); } }, 400);   // mantiene los botones al día

// Tarjeta del rival: qué está haciendo y lo que canta
const RivalCard = {
  hotUntil: 0, text: 'Esperando…',
  set(text, hot = false, ms = 3200) { this.text = text; $('rivalStatus').textContent = text; if (hot) { this.hotUntil = performance.now() + ms; $('rivalCard').classList.add('hot'); } },
  tick() {
    if (performance.now() > this.hotUntil) $('rivalCard').classList.remove('hot');
    const top = game.pending[game.pending.length - 1];
    if (performance.now() > this.hotUntil) {
      const t = game.over ? (game.over === 'rival' ? 'Ganó la partida' : 'Perdió la partida') : Director.paused ? 'En pausa' : !Turn.who ? 'Mezclando…'
        : game.declare ? (game.actor() === 'yo' ? 'Esperando tus tantos' : 'Pensando sus tantos…')
        : top && top.by === 'rival' ? 'Esperando tu respuesta' : Turn.who === 'rival' ? (top ? 'Pensando la respuesta…' : 'Pensando…') : this.last || 'Te toca';
      $('rivalStatus').textContent = t;
    }
    $('rivalMute').classList.toggle('muted', !settings.rivalVoice);
  },
};
$('rivalMute').onclick = () => { settings.rivalVoice = !settings.rivalVoice; saveSettings(); if (!settings.rivalVoice) speechSynthesis?.cancel(); };

// Seguimiento de bazas
function renderBazas() {
  for (const el of $('bazas').querySelectorAll('.bz')) {
    const i = +el.dataset.i, b = game.bazas[i];
    el.dataset.w = b ? b.winner : '';
    el.querySelector('em').textContent = b ? (b.winner === 'yo' ? 'Nos' : b.winner === 'rival' ? 'Ellos' : 'Parda') : '';
    el.classList.toggle('cur', !b && i === game.bazas.length && !game.handOver);
  }
}
$('newGameBtn').onclick = () => { $('final').classList.remove('show'); Rig.gather(); setTimeout(() => Director.start(), 900); };

const Voice = {
  rec: null, on: false, fired: new Map(), muteUntil: 0, echo: new Set(), errors: 0, lineTimer: 0,
  supported: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
  toggle() { this.on ? this.stop() : this.start(); settings.voiceAuto = this.on; saveSettings(); },
  line(st, html, ms = 0) {
    const l = $('voiceLine'); l.dataset.st = st; $('voiceText').innerHTML = html;
    clearTimeout(this.lineTimer);
    if (ms) this.lineTimer = setTimeout(() => { if (this.on) this.line('on', 'Te escucho · cantá <b>envido</b>, <b>truco</b>, <b>quiero</b>…'); }, ms);
  },
  start() {
    if (!this.supported) { this.line('err', 'Este navegador no reconoce voz · usá Chrome o Edge'); UI.hint('Este navegador no reconoce voz. Usá Chrome o Edge, o los botones de cantos.', 4500); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR(); this.rec = rec; this.on = true; this.fired.clear(); this.errors = 0;
    rec.lang = 'es-AR'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
    rec.onstart = () => { this.errors = 0; this.line('on', 'Te escucho · cantá <b>envido</b>, <b>truco</b>, <b>quiero</b>…'); };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i], txt = res[0].transcript;
        // si la primera lectura no tiene canto, se miran las alternativas ("en vido", "envidio"…)
        let keys = detectCantos(txt);
        if (!keys.length) for (let a = 1; a < res.length && !keys.length; a++) keys = detectCantos(res[a].transcript);
        $('heard').textContent = `“${txt.trim()}”`;
        if (game.declare && game.actor() === 'yo' && !this.fired.get(-1 - i)) {   // tus tantos, en voz alta
          const d = game.declare, n = parseNumberEs(txt), good = /\bbuenas\b/i.test(txt.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
          if (good && d.step === 1) { this.fired.set(-1 - i, 1); this.line('on', `<em>“${txt.trim()}”</em> → <b>Son buenas</b>`, 3000); Director.declare('buenas', 'voz'); continue; }
          if (n !== null && n <= 33) {
            this.fired.set(-1 - i, 1);
            if (n !== d.pts.yo) UI.hint(`Tenés ${d.pts.yo}: se dicen los tantos reales.`, 2600);
            if (d.step === 1 && d.pts.yo <= manoSaid(d)) { UI.hint(`Con ${d.pts.yo} no le ganás: son buenas.`, 2600); Director.declare('buenas', 'voz'); }
            else Director.declare('tantos', 'voz');
            this.line('on', `<em>“${txt.trim()}”</em> → <b>tus tantos</b>`, 3000);
            continue;
          }
        }
        const done = this.fired.get(i) || 0, now = performance.now();
        const fresh = keys.slice(done).filter((k) => !(now < this.muteUntil && this.echo.has(k)));   // el eco del rival no cuenta
        const shown = txt.trim().slice(-60);
        if (fresh.length) this.line('on', `<em>“${shown}”</em> → <b>${fresh.map((k) => CANTO_INFO[k]?.label || k).join(', ')}</b>`, 3500);
        else if (res.isFinal && shown) this.line('on', `<em>“${shown}”</em>`, 2500);
        for (const k of fresh) Director.sing(k, 'voz');   // solo los cantos nuevos de cada frase
        this.fired.set(i, Math.max(done, keys.length));
      }
    };
    rec.onerror = (e) => {
      const msg = {
        'not-allowed': IS_PHONE ? 'Sin permiso para el micrófono · habilitalo en los permisos del navegador' : 'Sin permiso para el micrófono · habilitalo en la barra de direcciones',
        'service-not-allowed': 'Este navegador no deja usar el reconocimiento de voz · probá con Chrome',
        'audio-capture': 'No se encontró micrófono',
        network: 'La voz necesita internet y Chrome o Edge (en Brave, Arc u Opera no anda)',
      }[e.error];
      if (!msg) return;   // 'no-speech' y 'aborted' son normales: se reinicia solo
      this.errors++;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture' || this.errors >= 3) {
        this.stop(); this.line('err', msg); UI.hint(msg + '. Podés cantar con los botones.', 5000);
      }
    };
    rec.onend = () => { if (this.on) { this.fired.clear(); setTimeout(() => { if (this.on) try { rec.start(); } catch {} }, 250); } };
    try { rec.start(); } catch {}
    $('voiceBtn').classList.add('on'); this.line('on', 'Activando el micrófono…');
  },
  // lo que canta tu amigo se escucha por los parlantes: durante un rato no se toma como si lo hubieras cantado vos
  hearRemote(keys) { this.echo = new Set(keys); this.muteUntil = performance.now() + 2600; },
  stop() { this.on = false; try { this.rec?.abort(); } catch {} $('voiceBtn').classList.remove('on'); if ($('voiceLine').dataset.st !== 'err') this.line('off', 'Voz apagada · tocá para cantar en voz alta'); },
};
$('voiceLine').onclick = () => Voice.toggle();
$('voiceBtn').onclick = () => Voice.toggle();

// Reloj: corre para quien tiene que actuar (tirar o responder un canto)
const Turn = {
  who: null, left: 60, expired: false, lastSec: -1,
  // a quién le toca sale SIEMPRE del estado del juego (game.actor): decir tantos, responder o jugar
  actor() { return game.actor(); },
  reset() { this.who = null; this.sync(); },
  // al terminar la mano, el que ganó el envido tiene MUESTRA_SEG segundos para mostrar (otro reloj)
  sync() {
    const a = this.actor(), mm = !Mesa4.on && !!game.muestra;
    if (a !== this.who || mm !== this.mm) { this.who = a; this.mm = mm; this.total = mm ? MUESTRA_SEG : settings.turnSeconds; this.left = this.total; this.expired = false; if (UI.started) this.render(); }
  },
  dealing() { return !!Shuffle.anim || rig.cards.some((c) => c.mode === 'espera' || c.mode === 'recoger'); },   // mezclando o repartiendo: el reloj no corre
  update(dt) {
    if (!UI.started || Practice.on) return;
    this.sync();                                                             // cada cuadro: nunca queda desactualizado
    if (!this.who || Director.paused || Director.rivalBusy || this.dealing()) return;   // en pausa o repartiendo no corre
    this.left = Math.max(0, this.left - dt);
    const sec = Math.ceil(this.left);
    if (this.who === 'yo' && sec !== this.lastSec && sec <= 5 && sec > 0) Sound.pick();
    this.lastSec = sec;
    if (this.left === 0 && !this.expired) { this.expired = true; if (this.mm) Director.muestraTimeout(); else if (this.who === 'yo') Director.timeout(); }
  },
  render() {
    const total = this.total || settings.turnSeconds, f = clamp(this.left / total, 0, 1), low = this.left <= (this.mm ? 4 : 10) && this.who === 'yo';
    const top = game.pending[game.pending.length - 1], arc = $('turnArc'), prog = $('turnProg'), dec = game.declare;
    const L = prog.getTotalLength ? prog.getTotalLength() : 408;
    prog.style.strokeDasharray = `${L}`; prog.style.strokeDashoffset = `${L * (1 - (this.who ? f : 0))}`;
    arc.classList.toggle('low', low); arc.classList.toggle('rival', !!this.who && this.who !== 'yo');
    arc.classList.toggle('dim', rig.fan.visible && rig.cards.some((c) => c.mode === 'mano' || c.mode === 'sostenida'));   // no tapar tu mano
    $('turnWho').textContent = Director.paused ? 'En pausa' : !this.who || Shuffle.anim ? (game.over ? 'Fin de la partida' : Shuffle.anim ? 'Mezclando' : 'Repartiendo')
      : this.mm ? (this.who === 'yo' ? 'Mostrá tus tantos' : Net.role ? 'Muestra tu amigo' : 'Muestra él')
      : dec ? (this.who === 'yo' ? 'Tus tantos' : Mesa4.on ? `Tantos: ${NAME4[this.who]}` : 'Sus tantos')
      : top ? (this.who === 'yo' ? 'Respondé' : Mesa4.on ? `Responde ${NAME4[this.who]}` : 'Responde él')
      : (this.who === 'yo' ? 'Tu turno' : Mesa4.on ? `Juega ${NAME4[this.who]}` : 'Juega él');
    const s = Math.ceil(this.left); $('turnTime').textContent = this.who ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
    $('manoTag').classList.toggle('on', UI.started && game.mano === 'yo' && !game.over && !game.handOver);
    $('pauseBtn').style.visibility = UI.started && !game.over ? 'visible' : 'hidden';
    // si la barra de cantos ocupa el lugar del reloj, el reloj se corre a la derecha
    const bar = $('cantoDock').getBoundingClientRect(), w = arc.offsetWidth;
    const centered = window.innerWidth / 2 - w / 2, minLeft = bar.right + 16;
    arc.style.left = `${Math.max(centered, minLeft)}px`; arc.style.transform = 'none';
  },
};

// Ayudas que aparecen solas cuando alguien se traba tirando una carta (una cada tanto, nunca encima de otra)
const Coach = {
  t: 0, phase: '', last: -1e9, cancels: 0, shown: {},
  say(key, text, again = 25000) {
    const now = performance.now();
    if (now - this.last < 9000 || now - (this.shown[key] || -1e9) < again) return;
    this.last = now; this.shown[key] = now; UI.hint(text, 5200);
  },
  update(dt) {
    if (!UI.started || Practice.on || Director.paused || Director.rivalBusy || Turn.dealing()) { this.t = 0; return; }
    const myPlay = Turn.who === 'yo' && !game.declare && !game.pending.length && !game.over && !game.handOver;
    if (!myPlay) { this.t = 0; this.phase = ''; return; }
    if (Mouse.dragging) { this.t = 0; return; }
    const st = runtime.state || 'LIBRE', phase = st === 'SELECCIÓN' ? 'sel' : st === 'AGARRE' || st === 'ARRASTRE' ? 'drag' : 'libre';
    if (phase !== this.phase) { this.phase = phase; this.t = 0; }
    this.t += dt;
    const camera = Tracker.running && !Mouse.active();
    if (this.cancels >= 2) { this.cancels = 0; this.say('amague', 'Para tirarla, llevala bien hacia el centro de la mesa y abrí los dedos ahí.'); return; }
    if (Turn.left < 15 && camera) { this.say('mouse', 'Si se te complica con la mano, también podés arrastrar la carta con el mouse o el dedo.', 60000); return; }
    if (!camera) { if (phase === 'libre' && this.t > 9) this.say('mouseTip', IS_PHONE ? 'Tocá una de tus cartas para tirarla.' : 'Arrastrá una de tus cartas hasta el centro de la mesa y soltala.'); return; }
    if (phase === 'libre' && this.t > 8) this.say('acercar', runtime.handPresent ? 'Acercá la mano libre a tus cartas: el abanico se abre y se ilumina la carta que vas a tomar.' : 'No veo tu mano: ponela frente a la cámara, a la altura del pecho.');
    else if (phase === 'sel' && this.t > 3) this.say('pinza', 'Para agarrar la carta iluminada, juntá el pulgar y el índice (como una pinza).');
    else if (phase === 'drag' && this.t > 4) this.say('soltar', 'Ya la tenés: llevala hacia la mesa y abrí los dedos para soltarla.');
  },
};

/* ==========================================================================
   9 · ANOTADOR — palitos en birome sobre una hojita, malas y buenas
   ========================================================================== */
const Anotador = (() => {
  // Tu hoja y la birome son parte de la foto: acá solo se escribe la tinta, alineada con esa hoja.
  // Hay una sola hoja: cada jugador la ve en primera persona en su lugar (en la pantalla del rival, sus puntos van en "Nos").
  const W = 512, H = 720, PW = 0.125, PH = PW * H / W;
  const AP = new V3(0.335, 0, 0.115), AYAW = -0.28;
  const INK = '#22389a', HAND = '"Bradley Hand", "Segoe Print", "Noteworthy", "Comic Sans MS", cursive';
  function sheetMesh(canvas, lit, pos, yaw) {
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
    const mat = lit ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, color: '#9d978c' }) : new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), mat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = yaw; m.position.set(pos.x, lit ? 0.0004 : 0.0006, pos.z); m.renderOrder = 2; m.receiveShadow = lit; scene.add(m);
    return { tex, mesh: m, ctx: canvas.getContext('2d'), canvas };
  }
  const mine = sheetMesh(makeCanvas(W, H), false, AP, AYAW);
  let shown = { yo: 0, rival: 0 }, target = { yo: 0, rival: 0 }, prog = 0, dirty = true;
  const rnd = (seed) => { let s = seed * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
  function wobblyLine(x, x0, y0, x1, y1, seed, f = 1) {
    const r = rnd(seed), n = 8; x.beginPath(); x.moveTo(x0 + (r() - 0.5) * 3, y0 + (r() - 0.5) * 3);
    for (let i = 1; i <= n * f; i++) { const t = i / n; x.lineTo(x0 + (x1 - x0) * t + (r() - 0.5) * 2.4, y0 + (y1 - y0) * t + (r() - 0.5) * 2.4); }
    x.stroke();
  }
  function drawSide(x, score, colX, partial) {
    // malas: 3 grupos de 5 (cuadrado + diagonal); la raya; buenas: 3 grupos más
    for (let p = 0; p < score + (partial ? 1 : 0); p++) {
      const g = Math.floor(p / 5), k = p % 5, sz = 62, ox = colX - sz / 2, oy = 122 + (g % 3) * 88 + (g >= 3 ? 300 : 0);
      const L = [[ox, oy, ox, oy + sz], [ox, oy, ox + sz, oy], [ox + sz, oy, ox + sz, oy + sz], [ox, oy + sz, ox + sz, oy + sz], [ox, oy, ox + sz, oy + sz]][k];
      wobblyLine(x, ...L, p * 7 + colX, p === score ? partial : 1);
    }
    if (score >= 15) { x.lineWidth = 4; wobblyLine(x, colX - 70, 400, colX + 70, 402, colX); x.lineWidth = 7; }
  }
  function ink(x, nos, ellos, pn, pe, withPaper) {
    x.clearRect(0, 0, W, H);
    x.strokeStyle = INK; x.fillStyle = INK; x.globalAlpha = 0.88; x.lineWidth = 7; x.lineCap = 'round'; x.lineJoin = 'round';
    drawSide(x, nos, 170, pn); drawSide(x, ellos, 380, pe);
    x.globalAlpha = 1;
  }
  function draw() {
    const py = target.yo > shown.yo ? prog : 0, pr = target.yo > shown.yo ? 0 : target.rival > shown.rival ? prog : 0;
    ink(mine.ctx, shown.yo, shown.rival, py, pr, false);
    mine.tex.needsUpdate = true;
  }
  return {
    reset() { shown = { yo: 0, rival: 0 }; target = { yo: 0, rival: 0 }; prog = 0; draw(); },
    sync(scores) { target = { ...scores }; dirty = true; },
    update(dt) {
      let busy = false;
      if (shown.yo < target.yo || shown.rival < target.rival) {
        busy = true; prog += dt / 0.22;                 // cada palito tarda ~0,2 s, como trazado a mano
        if (prog >= 1) { prog = 0; if (target.yo > shown.yo) shown.yo++; else shown.rival++; Sound.burst({ freq: 5200, q: 2, gain: 0.025, decay: 0.05 }); }
      }
      if (busy || dirty) { draw(); dirty = false; }
    },
    mesh: mine.mesh,
  };
})();

/* ==========================================================================
   10 · CALIBRACIÓN GUIADA (al empezar)
   ========================================================================== */
const Calib = {
  step: 0, t0: 0, holder: null,
  start() { this.step = 1; this.t0 = 0; this.pinchMed = null; $('calib').classList.add('show'); this.text('Levantá la mano con la que vas a sostener las cartas', 'Como si tuvieras el abanico, a la altura del pecho.'); },
  text(a, b) { $('calibTitle').textContent = a; $('calibSub').textContent = b; },
  done(skip = false) {
    this.step = 0; $('calib').classList.remove('show');
    if (!skip) { settings.calibrated = true; saveSettings(); buildControls(); }
    if (this.onlyCalib) { this.onlyCalib = false; return; }   // recalibrar en medio de una partida no la reinicia
    const after = this.after; this.after = null; after ? after() : Director.start();
  },
  update(hands, t) {
    if (!this.step) return;
    if (this.step === 1) {
      if (hands.length !== 1) { this.t0 = 0; return; }
      if (!this.t0) this.t0 = t;
      $('calibBar').style.width = `${Math.min(100, (t - this.t0) / 12)}%`;
      if (t - this.t0 > 1200) {
        this.holder = { ...hands[0].palm }; settings.holderSide = this.holder.u < 0.5 ? 'izquierda' : 'derecha';
        if (hands[0].label) settings.holderLabel = hands[0].label;   // izquierda/derecha según el detector: así no se confunden después
        this.step = 2; this.t0 = 0; $('calibBar').style.width = '0%'; Sound.pick();
        this.text('Ahora levantá también la otra mano', 'Con esa vas a agarrar las cartas y tirarlas.');
      }
    } else if (this.step === 2) {
      if (hands.length !== 2) { this.t0 = 0; return; }
      if (!this.t0) this.t0 = t;
      $('calibBar').style.width = `${Math.min(100, (t - this.t0) / 10)}%`;
      if (t - this.t0 > 1000) {
        const us = hands.map((h) => h.palm.u), vs = hands.map((h) => h.palm.v);
        const cu = (us[0] + us[1]) / 2, spread = Math.abs(us[0] - us[1]);
        const wu = clamp(spread * 1.9, 0.5, 0.9), wv = wu * 0.9;
        const nz = (0.07 - HAND_PLANE.zFar) / (HAND_PLANE.zNear - HAND_PLANE.zFar);
        settings.calU0 = clamp(cu - wu / 2, 0, 1 - wu); settings.calU1 = settings.calU0 + wu;
        settings.calV0 = clamp(Math.max(...vs) - nz * wv, 0, 1 - wv); settings.calV1 = settings.calV0 + wv;
        Sound.pick(); this.step = 3; this.t0 = 0; this.vals = []; this.tStep = t; $('calibBar').style.width = '0%';
        this.text('Con la mano que juega, juntá pulgar e índice', 'Como si agarraras una carta por el borde. Mantenelo un segundo.');
      }
    } else if (this.step === 3 || this.step === 4) {
      // tu pellizco: cada cámara y cada mano miden distinto, así que los umbrales salen de vos
      const finish = () => { this.step = 5; Sound.pick(); this.text('¡Listo!', 'Repartiendo…'); setTimeout(() => this.done(), 900); };
      if (t - this.tStep > 12000) { finish(); return; }   // si no sale, quedan los valores de fábrica
      if (hands.length !== 2) { this.t0 = 0; this.vals = []; return; }
      const near = (h) => Math.hypot(h.palm.u - this.holder.u, h.palm.v - this.holder.v);
      const pl = near(hands[0]) > near(hands[1]) ? hands[0] : hands[1], r = pl.pinchRatio;
      const ok = this.step === 3 ? r < 0.55 : r > (this.pinchMed ?? 0.3) + 0.25;
      if (!ok) { this.t0 = 0; this.vals = []; $('calibBar').style.width = '0%'; return; }
      if (!this.t0) this.t0 = t;
      this.vals.push(r); $('calibBar').style.width = `${Math.min(100, (t - this.t0) / 8)}%`;
      if (t - this.t0 > 800) {
        const v = [...this.vals].sort((a, b) => a - b), med = v[Math.floor(v.length / 2)];
        if (this.step === 3) {
          this.pinchMed = med; this.step = 4; this.t0 = 0; this.vals = []; this.tStep = t; Sound.pick(); $('calibBar').style.width = '0%';
          this.text('Ahora abrí bien los dedos', 'Como cuando soltás la carta.');
        } else {
          const on = clamp(this.pinchMed * 1.5 + 0.04, 0.26, 0.5);
          settings.pinchOn = +on.toFixed(2);
          settings.pinchOff = +clamp(Math.min(on + 0.14, (on + med) / 2), on + 0.06, 0.75).toFixed(2);
          finish();
        }
      }
    }
  },
};
$('calibSkip').onclick = () => Calib.done(true);
$('recalib').onclick = () => { if (!UI.started) return; toggleDebug(); Calib.start(); Calib.onlyCalib = true; };

/*@@INCLUDE:extras.js@@*/
/*@@INCLUDE:net.js@@*/
/*@@INCLUDE:mesa4.js@@*/
/*@@INCLUDE:phone.js@@*/
// envidoCards (las cartas que justifican unos tantos) está en engine.js
// Panel oculto de diagnóstico de la IA (Shift + D). Muestra lo que calculó la compu, nunca tus cartas.
const IADiag = {
  open: false, timer: 0,
  toggle() { this.open = !this.open; $('iaDiag').classList.toggle('open', this.open); clearInterval(this.timer); if (this.open) { this.render(); this.timer = setInterval(() => this.render(), 600); } },
  render() {
    const d = IA.last, pc = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`), m = Perfil.model.resumen(), ag = Bot.agent;
    let h = `<h4>Compu</h4><table><tr><td>Nivel</td><td>${IA.LEVELS[Bot.level]?.nombre || Bot.level}</td></tr><tr><td>Personalidad</td><td>${ag ? IA.PERS[ag.persKey].nombre : '—'}</td></tr>`
      + `<tr><td>Agresividad</td><td>${ag ? ag.P.agr.toFixed(2) : '—'}</td></tr><tr><td>Faroles</td><td>${ag ? ag.P.bluff.toFixed(2) : '—'}</td></tr></table>`;
    if (Mesa4.on) h += '<p>De a 4 las compus usan su propio motor (con señas entre compañeros).</p>';
    if (d) {
      h += `<h4>Última decisión · ${d.tipo}</h4><table><tr><td>Gana el reparto</td><td>${pc(d.pReparto)}</td></tr><tr><td>Gana el envido</td><td>${pc(d.pEnvido)}</td></tr>`
        + `<tr><td>Manos rivales posibles</td><td>${d.combinaciones ?? '—'}</td></tr><tr><td>Riesgo</td><td>${pc(d.riesgo)}</td></tr></table>`
        + `<h4>Opciones (en puntos equivalentes)</h4><table>${d.opciones.map((o) => `<tr class="${o.accion === d.elegida ? 'pick' : ''}"><td>${o.accion ?? 'nada'}</td><td>${o.valor}</td><td>${o.pRechazo != null ? `rechazo ${pc(o.pRechazo)}` : ''}</td><td>${o.pGanaSiQuiere != null ? `gana si quiere ${pc(o.pGanaSiQuiere)}` : ''}</td></tr>`).join('')}</table>`
        + `<p>Elegida: <b>${d.elegida ?? 'nada'}</b> · ${d.motivo}${d.farol ? ' · <span class="farol">FAROL</span>' : ''}</p>`;
    } else h += '<p>Todavía no decidió nada.</p>';
    h += `<h4>Lo que sabe de vos (${m.manos} manos)</h4><table>${[['Canta envido', m.cantaEnvido], ['Canta truco', m.cantaTruco], ['Quiere el truco', m.quiereTruco], ['Quiere el envido', m.quiereEnvido],
      ['Faroles de truco comprobados', m.mentiraTruco], ['Faroles de envido comprobados', m.mentiraEnvido], ['Se va al mazo', m.abandona], ['Sale con carta fuerte', m.primeraFuerte],
      ['Quiere bajo presión (retruco/vale 4)', m.presion], ['Cantos yendo ganando', m.cantosGanando], ['Cantos yendo perdiendo', m.cantosPerdiendo]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
    $('iaDiagBody').innerHTML = h;
  },
};
Options.init();
Phone.init();
const rivalPortrait = (() => { const u = Material.url('ilustraciones', 'rival'); if (!u) return null; const im = new Image(); im.src = u; return im; })();

/* ---- Ciclo de dibujo ---- */
let lastT = performance.now(), uiT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  for (const s of Rig.update(dt)) if (s.type === 'land') Sound.land(s.intensity);
  Mouse.tick(); Shuffle.update(dt); Turn.update(dt); Coach.update(dt); Mesa4.tick(); Phone.tick(); Anotador.update(dt); View.update(dt); drawRemote(now); Net.tick(now);
  syncHoldHand(dt); syncTips(dt);
  renderer.render(scene, camera);
  if (now - uiT > 80) { uiT = now; UI.tick(); }
}
renderer.setAnimationLoop(frame);

// Gancho para pruebas automatizadas (inyecta cuadros de manos sintéticas).
window.__truco = { IA, IADiag, Bot, begin, View, V3, deckState, Coach, Rig, Mesa4, Perfil, get game4() { return game; }, Net, Practice, Recorder, Shuffle, History, Options, Material, Lobby, scene, camera, screenOf: (id) => { const c = rig.cards.find((k) => k.id === id) || rig.rival.find((k) => k.id === id); const v = c.root.position.clone().project(camera), r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
  Mouse, pusher, renderCantos, RivalCard, View, Talk, Director, game, Bot, Calib, Anotador, Voice, Turn, Controller, machine, rig, runtime, settings, toggleDebug, intro: () => { $('intro').classList.add('hidden'); UI.started = true; Director.start(); },
  drawRival: (img, lm) => { drawRivalFrame(img, lm, 16 / 9, rig.cards.filter((c) => c.mode === 'mano').length); } };
</script>
