/* ==========================================================================
   NÚCLEO DE INTERACCIÓN (sin DOM, sin three.js) — se prueba por separado
   ========================================================================== */

// ---- Configuración ajustable (se guarda en localStorage) -------------------
const DEFAULT_SETTINGS = {
  // Pellizco (relación distancia pulgar–índice / tamaño de la mano)
  pinchOn: 0.38,          // por debajo: se considera pellizco (se ajusta en la calibración)
  pinchOff: 0.52,         // por encima: se considera dedos abiertos (histéresis)
  pinchOnFrames: 2,       // cuadros seguidos para confirmar el pellizco
  pinchOffFrames: 2,      // cuadros seguidos para confirmar la apertura
  dragOffFrames: 3,       // mientras llevás una carta, hace falta un cuadro más para soltarla (el movimiento rápido mete ruido)
  grabGraceMs: 350,       // si pellizcás justo después de salirte de una carta, igual la agarrás
  grabDwellMs: 220,       // con los dedos ya juntos, quedarte este tiempo sobre una carta la agarra
  relOpen: 0.20,          // soltar = abrir los dedos esto por encima de lo más cerrado que estuvieron (no hace falta abrir del todo)
  apexTravel: 0.045,      // m: si llevaste la carta así de adelante…
  apexReturn: 0.02,      // …y la mano empieza a volver, la carta ya salió (como cuando tirás de verdad)
  // Suavizado (filtro One Euro sobre la posición en la imagen)
  filterMinCutoff: 1.5,
  filterBeta: 4.0,
  // Calibración: rectángulo de la imagen (espejada, 0..1) que cubre el área de juego
  calU0: 0.12, calU1: 0.88, calV0: 0.30, calV1: 1.00,
  holderSide: 'izquierda', // mano que sostiene el abanico cuando se ven las dos
  // Lanzamiento
  throwMinSpeed: 0.30,    // m/s hacia el centro de la mesa
  throwMaxAngle: 65,      // grados de desvío respecto de "adelante"
  minThrowTravel: 0.02,   // m recorridos desde que se agarró la carta
  placeTravel: 0.05,      // m llevada hacia adelante: si la soltás ahí, se juega aunque no la empujes
  lastCardPush: true,     // con la última carta, la mano que la sostiene la puede tirar empujando hacia adelante
  lastCardSpeed: 0.35,    // m/s del empujón de esa mano
  lastCardTravel: 0.035,  // m que tiene que avanzar en ese empujón
  depthAssist: 0.30,      // aporte del agrandamiento de la mano (acercarse a la cámara) al "adelante"
  dropInZoneCounts: true, // soltar suavemente dentro de la zona de juego también juega la carta
  aimAssist: 0.6,         // 0 = cae donde apunta la física, 1 = cae siempre en su lugar
  // Tolerancias
  hoverMargin: 0.015,     // m alrededor de la carta para seleccionarla
  stickyMargin: 0.015,    // m extra para no perder la selección por temblores
  lostGraceMs: 300,       // si se pierde la mano menos que esto, no pasa nada
  grabSettleMs: 90,
  volume: 0.7,
  turnSeconds: 60,        // tiempo para tirar en cada turno
  flor: false,            // la flor se juega solo si se acuerda antes
  timeoutRule: 'carta automática',   // o 'pierde la mano'
  calibrated: false,
  rivalVoice: true,
  voiceAuto: true, jugadores: 2,
  entryGuardMs: 450, entrySpeed: 0.45, entryPinchBlock: true, fanGuardMs: 500, dwellMaxSpeed: 0.22, holderOutWrist: 1.04,   // al levantar la mano: espera a que se acomode antes de poder agarrar (no se tiran cartas solas)
  target: 30,             // partida a 15 o a 30
  dificultad: 'avanzado',   // rival: principiante, intermedio, avanzado, experto o maestro
  personalidad: 'al azar', frases: true,
  holderLabel: null,      // 'Left'/'Right' según el detector: cuál es la mano que sostiene (se aprende en la calibración)
};

// ---- Cantos por voz -------------------------------------------------------------
const CANTO_PHRASES = [
  ['me voy al mazo', 'mazo'], ['al mazo', 'mazo'], ['no quiero', 'noquiero'], ['vale cuatro', 'vale4'], ['vale 4', 'vale4'],
  ['falta envido', 'falta'], ['real envido', 'real'], ['retruco', 'retruco'], ['truco', 'truco'], ['envido', 'envido'], ['quiero', 'quiero'], ['flor', 'flor'],
];
// Lo que el reconocedor suele escribir en lugar de la palabra cantada ("en vido", "envidio", "embido", "re truco", "maso"…)
const SPEECH_ALIASES = [
  [/ (?:kiero|quieto|quiera|quiere) /g, ' quiero '],
  [/ (?:en|em|in|im|el|y|e) ?[vb]i[dt](?:o|io|ia|eo|e)s? /g, ' envido '],
  [/ (?:en|em|in)[vb]i[dt](?:o|io|ia|eo|e|ar|aste)s? /g, ' envido '],
  [/ (?:rial|reall?|re al) envido /g, ' real envido '],
  [/ (?:truko|trucco|trufo) /g, ' truco '],
  [/ re ?truco /g, ' retruco '],
  [/ quiero ?re ?truco /g, ' retruco '],                       // "quiero retruco" / "quieroretruco": acepta y sube
  [/ quiero ?(?:vale|valle|bale) ?(?:cuatro|4) /g, ' vale cuatro '],
  [/ quiero ?vale ?cuatro /g, ' vale cuatro '],
  [/ vale ?(?:cuatro|4) /g, ' vale cuatro '],
  [/ (?:valle|bale|vale por|valee) (?:cuatro|4) /g, ' vale cuatro '],
  [/ ma[sz]o /g, ' mazo '],
];
// Parecido "de oído": en el Río de la Plata la d entre vocales casi no suena ("envi'o"), b y v suenan igual,
// la c/qu es k, la z es s… Por eso "envido" muchas veces llega escrito "envío". Se compara la palabra
// reducida a cómo suena y se acepta una letra de diferencia.
const phon = (w) => w.replace(/h/g, '').replace(/v/g, 'b').replace(/qu/g, 'k').replace(/c([ei])/g, 's$1').replace(/c/g, 'k').replace(/z/g, 's')
  .replace(/ll/g, 'y').replace(/nb/g, 'mb').replace(/([aeiou])d(?=[aeiou])/g, '$1').replace(/d$/, '');
function editDistance(a, b) {
  const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const SOUND_TARGETS = [['embio', 'envido'], ['retruko', 'retruco'], ['truko', 'truco']];
const soundsLike = (w) => { const p = phon(w); if (p.length < 4) return null; for (const [k, word] of SOUND_TARGETS) if (editDistance(p, k) <= 1) return word; return null; };
function fuzzyCantos(s) {
  const toks = s.trim().split(' '), out = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i], known = ['envido', 'truco', 'retruco', 'quiero', 'real', 'falta', 'vale', 'cuatro', 'no', 'mazo', 'al', 'me', 'voy', 'flor'];
    if (known.includes(w)) { out.push(w); continue; }
    // dos palabras que juntas suenan a canto: "en vio", "en vivo", "re truco"
    const pair = i + 1 < toks.length && !known.includes(toks[i + 1]) ? soundsLike(w + toks[i + 1]) : null;
    if (pair && !soundsLike(toks[i + 1])) { out.push(pair); i++; continue; }
    out.push(soundsLike(w) || w);
  }
  return ' ' + out.join(' ') + ' ';
}
const normalizeSpeech = (t) => {
  let s = ' ' + t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  for (const [re, to] of SPEECH_ALIASES) { s = s.replace(re, to); s = s.replace(re, to); }   // dos pasadas: los reemplazos comparten espacios
  s = fuzzyCantos(s);
  for (const [re, to] of SPEECH_ALIASES) { s = s.replace(re, to); s = s.replace(re, to); }   // "quiero" + "retruco" recién corregidos
  return s;
};
// Devuelve los cantos que aparecen en una frase, en orden (las frases más largas tienen prioridad).
function detectCantos(text) {
  let t = normalizeSpeech(text); const found = [];
  for (const [ph, key] of CANTO_PHRASES) {
    let i;
    while ((i = t.indexOf(' ' + ph + ' ')) !== -1) {
      found.push({ key, at: i });
      t = t.slice(0, i) + ' ' + '_'.repeat(ph.length) + ' ' + t.slice(i + ph.length + 2);   // tapa la frase para no contarla dos veces
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.key);
}
// Números dichos en voz alta ("veintisiete", "27", "treinta y uno") para cantar los tantos del envido
const NUM_WORDS = { cero: 0, uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30 };
function parseNumberEs(text) {
  const t = normalizeSpeech(text).trim().split(' ');
  for (let i = 0; i < t.length; i++) {
    if (/^\d{1,2}$/.test(t[i])) return +t[i];
    if (t[i] in NUM_WORDS) {
      let n = NUM_WORDS[t[i]];
      if (n === 30 && t[i + 1] === 'y' && NUM_WORDS[t[i + 2]] >= 1 && NUM_WORDS[t[i + 2]] <= 9) n += NUM_WORDS[t[i + 2]];
      return n;
    }
  }
  return null;
}

// ---- Abanico: elegir carta por "porciones" desde la palma ----------------------------
// p: punto de agarre; pivot: eje del abanico; roll: giro de la mano; spreads: ángulo de cada carta.
// Devuelve el índice de la carta cuya porción contiene al dedo, o -1.
function fanPick(p, pivot, roll, spreads, cardH, preferIdx = -1, hyst = 0.06) {
  const dx = p.x - pivot.x, dz = p.z - pivot.z, r = Math.hypot(dx, dz);
  if (r < cardH * 0.1 || r > cardH * 1.8) return -1;
  const phi = Math.atan2(dx, -dz) - roll;                       // 0 = recto hacia arriba
  const n = spreads.length; if (!n) return -1;
  const half = n > 1 ? Math.abs(spreads[1] - spreads[0]) / 2 : 0.35;
  void half;
  const ph = Math.atan2(Math.sin(phi), Math.cos(phi));
  if (Math.abs(ph) > 1.95) return -1;   // de costado también vale (elige la del borde); por debajo de la mano, no
  let best = -1, bestD = Infinity;
  for (let i = 0; i < n; i++) {
    let d = Math.abs(ph - spreads[i]); if (i === preferIdx) d -= hyst;   // la elegida "se pega" un poco
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// ---- Utilidades -----------------------------------------------------------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---- Filtro One Euro (Casiez et al. 2012) ----------------------------------
class LowPass {
  constructor() { this.y = null; }
  filter(x, alpha) { this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y; return this.y; }
}
class OneEuroFilter {
  constructor(minCutoff = 1.5, beta = 4, dCutoff = 1.0) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = new LowPass(); this.dx = new LowPass(); this.lastT = null;
  }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  reset() { this.x = new LowPass(); this.dx = new LowPass(); this.lastT = null; }
  filter(value, tMs) {
    if (this.lastT === null) { this.lastT = tMs; this.dx.filter(0, 1); return this.x.filter(value, 1); }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000); this.lastT = tMs;
    const prev = this.x.y;
    const dv = this.dx.filter((value - prev) / dt, OneEuroFilter.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(dv);
    return this.x.filter(value, OneEuroFilter.alpha(cutoff, dt));
  }
}

// ---- Geometría de la mesa (metros; +z = hacia el jugador) -----------------
const TABLE = {
  width: 1.0, depth: 0.76,
  card: { w: 0.0611, h: 0.0945, t: 0.0003 }, // proporción de la baraja Fournier (61,5 × 95 mm)
  // cartas jugadas: fila de mi lado del centro, de izquierda a derecha
  playSlots: [{ x: -0.1, z: -0.17 }, { x: 0, z: -0.17 }, { x: 0.1, z: -0.17 }],
  restSpot: { x: 0, z: 0.21 },   // donde dejo mis cartas boca abajo cuando no tengo la mano a la vista
};

// ---- Plano de las manos ------------------------------------------------------
// Las manos se ven a la altura del pecho. Su posición en la imagen se lleva a un plano
// vertical frente a los ojos del jugador ("plano de las manos"), en metros:
// x hacia la derecha, z hacia ABAJO (z negativo = subir la mano = ir hacia la mesa).
const HAND_PLANE = { xMin: -0.17, xMax: 0.17, zNear: 0.13, zFar: -0.10, playLine: -0.035 };

// ---- Cámara → plano -----------------------------------------------------------
// u, v: coordenadas normalizadas de la imagen YA ESPEJADA (u=0 izquierda del jugador, v=0 arriba).
function softClamp01(n, margin = 0.12) {
  if (n >= 0 && n <= 1) return n;
  if (n < 0) return -margin * Math.tanh(-n / margin);
  return 1 + margin * Math.tanh((n - 1) / margin);
}
function cameraToPlane(u, v, s, ws = HAND_PLANE) {
  const nx = softClamp01((u - s.calU0) / (s.calU1 - s.calU0));
  const ny = softClamp01((v - s.calV0) / (s.calV1 - s.calV0));
  return { x: lerp(ws.xMin, ws.xMax, nx), z: lerp(ws.zFar, ws.zNear, ny) };
}

// ---- Rasgos de la mano a partir de los 21 puntos de MediaPipe -------------
// landmarks: normalizados (x,y en 0..1 de la imagen sin espejar); world: en metros.
function handFeatures(lm, world, aspect) {
  const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const dImg = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const W = world && world.length === 21 ? world : null;
  // distancia del pulgar a la última falange del índice (punta o costado): así cuenta también
  // el pellizco "de llave", que es como se agarra una carta de verdad
  const seg = (p, a, b, D) => {
    const ab = { x: b.x - a.x, y: b.y - a.y, z: (b.z || 0) - (a.z || 0) }, ap = { x: p.x - a.x, y: p.y - a.y, z: (p.z || 0) - (a.z || 0) };
    const L = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
    const k = L > 1e-12 ? clamp((ap.x * ab.x + ap.y * ab.y + ap.z * ab.z) / L, 0, 1) : 0;
    return D(p, { x: a.x + ab.x * k, y: a.y + ab.y * k, z: (a.z || 0) + ab.z * k });
  };
  let pinchRatio;
  if (W) pinchRatio = Math.min(d3(W[4], W[8]), seg(W[4], W[7], W[8], d3)) / Math.max(1e-4, d3(W[0], W[9]));
  else pinchRatio = Math.min(dImg(lm[4], lm[8]), seg(lm[4], lm[7], lm[8], dImg)) / Math.max(1e-4, dImg(lm[0], lm[9]));
  const palm = (dImg(lm[0], lm[5]) + dImg(lm[0], lm[17]) + dImg(lm[5], lm[17])) / 3;
  const mir = (p) => ({ u: 1 - p.x, v: p.y });
  const thumb = mir(lm[4]), index = mir(lm[8]), knuckle = mir(lm[5]);
  // Ancla estable: punto medio del pellizco, algo atraído hacia el nudillo del índice
  // para que no "salte" cuando los dedos se abren.
  const mid = { u: (thumb.u + index.u) / 2, v: (thumb.v + index.v) / 2 };
  const anchor = { u: lerp(mid.u, knuckle.u, 0.3), v: lerp(mid.v, knuckle.v, 0.3) };
  const pc = [0, 5, 9, 13, 17].map((i) => mir(lm[i]));
  const palmC = { u: pc.reduce((a, p) => a + p.u, 0) / 5, v: pc.reduce((a, p) => a + p.v, 0) / 5 };
  const w = mir(lm[0]), m = mir(lm[9]);
  const roll = Math.atan2((m.u - w.u) * aspect, -(m.v - w.v));   // 0 = mano vertical; + = inclinada a la derecha
  return { pinchRatio, scaleLog: Math.log(Math.max(1e-4, palm)), anchor, thumb, index, palm: palmC, roll, palmSize: palm };
}

// ---- Estimación de velocidad (mínimos cuadrados sobre una ventana) -------
function velocityOver(samples, endT, windowMs) {
  const pts = samples.filter((s) => s.t <= endT && s.t >= endT - windowMs);
  if (pts.length < 2) return null;
  const n = pts.length, mt = pts.reduce((a, p) => a + p.t, 0) / n;
  let den = 0, nx = 0, nz = 0, nl = 0;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n, mz = pts.reduce((a, p) => a + p.z, 0) / n,
        ml = pts.reduce((a, p) => a + p.l, 0) / n;
  for (const p of pts) { const dt = (p.t - mt) / 1000; den += dt * dt; nx += dt * (p.x - mx); nz += dt * (p.z - mz); nl += dt * (p.l - ml); }
  if (den < 1e-9) return null;
  return { vx: nx / den, vz: nz / den, vl: nl / den };
}

// Ventana de velocidad que se adapta a la cámara: a 15 cuadros/s hace falta mirar más atrás que a 30
function frameWindow(samples, base) {
  const n = samples.length; if (n < 2) return base;
  const k = Math.min(6, n - 1), dt = (samples[n - 1].t - samples[n - 1 - k].t) / k;
  return Math.max(base, dt * 2.2);
}

// ---- Máquina de estados del gesto -----------------------------------------
const STATES = { LIBRE: 'LIBRE', SELECCION: 'SELECCIÓN', AGARRE: 'AGARRE', ARRASTRE: 'ARRASTRE', LANZAMIENTO: 'LANZAMIENTO', CANCELACION: 'CANCELACIÓN' };

class GestureMachine {
  constructor(settings) { this.s = settings; this.presentSince = null; this.entryLatch = false; this.reset(); }
  // Una mano "nueva" (entró a cuadro, o la cámara cambió cuál es cuál): hay que acomodarse y, si vino con los
  // dedos juntos, abrirlos una vez antes de poder agarrar.
  // El punto de la mano saltó (glitch de la cámara) mientras llevás una carta: se re-ancla el gesto ahí, para que
  // el salto no cuente como tirar; el próximo movimiento real sí cuenta.
  rebase(t, pos, scaleLog) {
    this.hist = [];
    if (this.state === STATES.AGARRE || this.state === STATES.ARRASTRE) {
      this.grabPos = { ...pos }; this.grabL = scaleLog ?? 0; this.aheadMax = 0; this.aheadMaxT = t; this.aBack = null; this.aPeak = 0; this.releaseOnset = null;
    }
  }
  enter(t, pinchRatio) {
    this.presentSince = t;
    this.entryLatch = this.s.entryPinchBlock !== false && pinchRatio < this.s.pinchOn;
    if (this.entryLatch) this.blockRegrab = true;
  }
  reset() {   // (no toca presentSince: reiniciar el estado del gesto no significa que la mano haya vuelto a entrar)
    this.state = STATES.LIBRE; this.hoverId = null; this.heldId = null;
    this.pinched = false; this.onCount = 0; this.offCount = 0;
    this.releaseOnset = null; this.latchedEmpty = false;
    this.history = []; this.lostSince = null; this.cooldownUntil = 0;
    this.grabT = 0; this.grabPos = null; this.grabL = 0; this.lastPos = null; this.lastL = 0;
    this.recentHover = null; this.recentHoverT = -1e9;
    this.hoverSince = 0; this.blockRegrab = false; this.rMin = 1; this.aheadMax = 0; this.aheadMaxT = 0;
    this.lastDecision = '—'; this.velocity = { vx: 0, vz: 0, forward: 0 };
  }
  // La mano recién entró en cuadro (por ejemplo, al levantarla desde abajo): al subir se mueve "hacia la mesa" y
  // eso no puede contar como agarrar ni tirar. Vale recién cuando estuvo un momento a la vista y se frenó.
  settled(t) {
    if (this.presentSince === null) return false;
    const age = t - this.presentSince, sp = Math.hypot(this.velocity.vx, this.velocity.vz);
    if (age < (this.s.entryGuardMs ?? 450)) return false;
    return age > 1000 || sp < (this.s.entrySpeed ?? 0.45);
  }
  effVelocity(endT, windowMs = frameWindow(this.history, 90)) {
    const v = velocityOver(this.history, endT, windowMs);
    if (!v) return { vx: 0, vz: 0, forward: 0 };
    const forward = -v.vz + this.s.depthAssist * v.vl;
    return { vx: v.vx, vz: -forward, forward };
  }
  // Pico de velocidad hacia adelante en los últimos 200 ms antes de abrir los dedos.
  peakVelocity(endT) {
    let best = this.effVelocity(endT);
    const back = Math.max(200, frameWindow(this.history, 90) * 2);
    for (const smp of this.history) {
      if (smp.t < endT - back || smp.t > endT) continue;
      const v = this.effVelocity(smp.t);
      if (v.forward > best.forward) best = v;
    }
    return best;
  }
  sampleAt(t) {
    let best = null;
    for (const smp of this.history) if (smp.t <= t) best = smp;
    return best || (this.lastPos ? { ...this.lastPos, l: this.lastL } : null);
  }
  posAt(t) { const b = this.sampleAt(t); return b ? { x: b.x, z: b.z } : this.lastPos; }

  /** input: {t, present, pos:{x,z}, pinchRatio, scaleLog}; query: {hitTest(pos, margin, preferId), isInPlayZone(cardId, cursorPos)} */
  update(input, query) {
    const s = this.s, t = input.t, ev = [];
    if (!input.present) {
      if (this.lostSince === null) this.lostSince = t;
      const lostFor = t - this.lostSince;
      if (lostFor > s.lostGraceMs) {
        if (this.state === STATES.ARRASTRE && this.history.length) {
          // en un tiro rápido la cámara suele perder la mano: si venía hacia adelante, cuenta como tiro
          ev.push(...this.decideRelease(t, query, this.history[this.history.length - 1].t, true));
        } else if (this.state === STATES.AGARRE || this.state === STATES.ARRASTRE) {
          ev.push({ type: 'cancel', cardId: this.heldId, reason: 'se perdió la mano' });
          this.lastDecision = 'Cancelado: se perdió el seguimiento de la mano';
          this.heldId = null; this.state = STATES.CANCELACION; this.cooldownUntil = t + 150;
        } else if (this.state === STATES.SELECCION) {
          this.hoverId = null; ev.push({ type: 'hover', cardId: null }); this.state = STATES.LIBRE;
        }
        this.pinched = false; this.onCount = this.offCount = 0; this.releaseOnset = null; this.history = [];
      }
      if ((this.state === STATES.LANZAMIENTO || this.state === STATES.CANCELACION) && t >= this.cooldownUntil) this.state = STATES.LIBRE;
      return ev;
    }
    if (this.presentSince === null || (this.lostSince !== null && t - this.lostSince > 600)) this.enter(t, input.pinchRatio);   // una pérdida breve no cuenta como volver a entrar
    this.lostSince = null;

    // 1) Pellizco con histéresis + confirmación por cuadros
    let pinchStarted = false, pinchEnded = false;
    const r = input.pinchRatio;
    if (!this.pinched) {
      this.onCount = r < s.pinchOn ? this.onCount + 1 : 0;
      if (this.onCount >= s.pinchOnFrames) { this.pinched = true; pinchStarted = true; this.offCount = 0; this.releaseOnset = null; }
    } else {
      const holding = this.state === STATES.AGARRE || this.state === STATES.ARRASTRE;
      if (holding) this.rMin = Math.min(this.rMin, r);
      const offThr = holding ? clamp(this.rMin + s.relOpen, s.pinchOn + 0.03, s.pinchOff) : s.pinchOff;
      if (r > offThr) {
        this.offCount++;
        if (this.offCount === 1) this.releaseOnset = this.history.length ? this.history[this.history.length - 1].t : t;
        const need = this.state === STATES.ARRASTRE ? Math.max(s.pinchOffFrames, s.dragOffFrames || 0) : s.pinchOffFrames;
        if (this.offCount >= need) { this.pinched = false; pinchEnded = true; this.onCount = 0; }
      } else { this.offCount = 0; this.releaseOnset = null; }
    }

    // 2) Historial para velocidades (se agrega después de marcar el inicio de la apertura)
    this.history.push({ t, x: input.pos.x, z: input.pos.z, l: input.scaleLog });
    while (this.history.length > 3 && this.history[0].t < t - 600) this.history.shift();
    this.lastPos = input.pos; this.lastL = input.scaleLog;
    this.velocity = this.effVelocity(t);
    if (!this.pinched && !this.entryLatch) { this.latchedEmpty = false; this.blockRegrab = false; }   // al abrir los dedos se puede volver a agarrar
    if (this.entryLatch && r > s.pinchOff) { this.entryLatch = false; this.blockRegrab = false; }   // entró con los dedos juntos: se libera al abrirlos de verdad

    // 3) Estados
    switch (this.state) {
      case STATES.LANZAMIENTO:
      case STATES.CANCELACION:
        if (t >= this.cooldownUntil) { this.state = STATES.LIBRE; if (this.pinched) this.blockRegrab = true; }
        break;
      case STATES.LIBRE: {
        if (pinchStarted && !this.settled(t)) { this.blockRegrab = true; break; }   // recién apareció la mano: no agarra
        if (pinchStarted) {
          // al cerrar los dedos el punto se corre un poco: vale la carta que tenés debajo o la que acabás de dejar
          const hit = query.hitTest(input.pos, s.hoverMargin + s.stickyMargin, this.recentHover)
            || (t - this.recentHoverT <= s.grabGraceMs && this.recentHoverPos && dist2(input.pos, this.recentHoverPos) < 0.05 ? this.recentHover : null);
          if (hit) { this.hoverId = hit; ev.push({ type: 'hover', cardId: hit }); this.startGrab(t, input, ev); break; }
          break;   // pellizco en el aire: no pasa nada (si después llega a una carta con los dedos juntos, la agarra al rato)
        }
        const hit = query.hitTest(input.pos, s.hoverMargin, null);
        if (hit) { this.hoverId = hit; this.hoverPos = { ...input.pos }; this.hoverSince = t; this.state = STATES.SELECCION; ev.push({ type: 'hover', cardId: hit }); }
        else if (!this.entryLatch) this.blockRegrab = false;   // salió del abanico: la próxima vez que llegue con los dedos juntos, agarra (salvo que haya entrado así a cuadro)
        break;
      }
      case STATES.SELECCION: {
        if (pinchStarted && !this.settled(t)) { this.blockRegrab = true; break; }
        if (pinchStarted) { this.startGrab(t, input, ev); break; }
        // mucha gente se acerca con los dedos ya juntos: quedarse un momento sobre la carta también la agarra
        // (solo si la mano está casi quieta sobre la carta: una mano que pasa de largo, por ejemplo al subir, no agarra)
        if (this.pinched && !this.blockRegrab && !this.entryLatch && this.settled(t) && t - this.hoverSince >= s.grabDwellMs
            && Math.hypot(this.velocity.vx, this.velocity.vz) < (s.dwellMaxSpeed ?? 0.22)) { this.startGrab(t, input, ev); break; }
        const hit = query.hitTest(input.pos, s.hoverMargin + s.stickyMargin, this.hoverId);
        if (hit === this.hoverId) this.hoverPos = { ...input.pos };   // último punto que estuvo sobre la carta
        if (hit !== this.hoverId) {
          if (this.hoverId) { this.recentHover = this.hoverId; this.recentHoverT = t; this.recentHoverPos = this.hoverPos; }
          this.hoverId = hit; this.hoverSince = t; ev.push({ type: 'hover', cardId: hit });
          if (!hit) { this.state = STATES.LIBRE; this.blockRegrab = false; }
        }
        break;
      }
      case STATES.AGARRE:
        if (pinchEnded) {
          ev.push({ type: 'cancel', cardId: this.heldId, reason: 'soltó enseguida' });
          this.lastDecision = 'Cancelado: soltó enseguida';
          this.heldId = null; this.hoverId = null; this.state = STATES.CANCELACION; this.cooldownUntil = t + 150;
        } else if (t - this.grabT > s.grabSettleMs || dist2(input.pos, this.grabPos) > 0.01) {
          this.state = STATES.ARRASTRE;
        }
        break;
      case STATES.ARRASTRE: {
        if (pinchEnded) { ev.push(...this.decideRelease(t, query)); break; }
        // la carta ya salió aunque no se vea abrir los dedos: la llevaste bien adelante y la mano empieza a volver
        // avance medido desde el punto más atrás desde que se agarró (a veces se agarra cuando la mano todavía está volviendo)
        const a = (this.grabPos.z - input.pos.z) + s.depthAssist * ((input.scaleLog ?? 0) - this.grabL);
        this.aBack = Math.min(this.aBack ?? a, a);
        if (a - this.aBack > this.aheadMax) { this.aheadMax = a - this.aBack; this.aheadMaxT = t; this.aPeak = a; }
        if (this.aheadMax >= s.apexTravel && this.aPeak - a >= s.apexReturn) {
          const v = this.peakVelocity(this.aheadMaxT), at = this.posAt(this.aheadMaxT) || input.pos, id = this.heldId;
          this.heldId = null; this.hoverId = null; this.state = STATES.LANZAMIENTO; this.cooldownUntil = t + 250;
          this.lastDecision = `Tirada (la mano volvió): avanzó ${(this.aheadMax * 100).toFixed(0)} cm`;
          ev.push({ type: 'throw', cardId: id, at, velocity: { x: v.vx, z: Math.min(v.vz, -0.4) }, mode: 'lanzamiento' });
          if (this.pinched) this.blockRegrab = true;
          this.pinched = false; this.offCount = 0; this.onCount = 0;   // los dedos siguen juntos: hay que volver al abanico para agarrar otra
        }
        break;
      }
    }
    return ev;
  }

  startGrab(t, input, ev) {
    this.heldId = this.hoverId; this.state = STATES.AGARRE; this.grabT = t; this.grabPos = { ...input.pos }; this.grabL = input.scaleLog ?? 0;
    this.rMin = input.pinchRatio ?? 1; this.aheadMax = 0; this.aheadMaxT = t; this.aBack = null; this.aPeak = 0; this.blockRegrab = false;
    this.recentHover = null; this.recentHoverT = -1e9;
    ev.push({ type: 'grab', cardId: this.heldId, at: { ...input.pos } });
    this.lastDecision = 'Carta agarrada';
  }

  // Al soltar (o al perder la mano en pleno tiro): ¿se tiró, se apoyó adelante, o fue un amague?
  decideRelease(t, query, onsetOverride = null, lost = false) {
    const s = this.s;
    const onset = onsetOverride ?? this.releaseOnset ?? t;
    const v = this.peakVelocity(onset);
    const smp = this.sampleAt(onset);
    const at = smp ? { x: smp.x, z: smp.z } : this.lastPos;
    const travel = dist2(at, this.grabPos);
    // cuánto avanzó la carta hacia la mesa: hacia arriba en la imagen + acercar la mano a la cámara
    const ahead = (this.grabPos.z - at.z) + s.depthAssist * ((smp?.l ?? this.lastL) - this.grabL);
    const angle = Math.atan2(Math.abs(v.vx), Math.max(1e-6, v.forward)) * 180 / Math.PI;
    const id = this.heldId;
    this.heldId = null; this.hoverId = null;
    const fmt = (x) => x.toFixed(2);
    if (v.forward >= s.throwMinSpeed && angle <= s.throwMaxAngle && Math.max(travel, ahead) >= s.minThrowTravel) {
      this.state = STATES.LANZAMIENTO; this.cooldownUntil = t + 250;
      this.lastDecision = `Lanzamiento: ${fmt(v.forward)} m/s, ${angle.toFixed(0)}°, ${(travel * 100).toFixed(0)} cm`;
      return [{ type: 'throw', cardId: id, at, velocity: { x: v.vx, z: v.vz }, mode: 'lanzamiento' }];
    }
    if (s.dropInZoneCounts && (ahead >= s.placeTravel || query.isInPlayZone(id, at))) {
      this.state = STATES.LANZAMIENTO; this.cooldownUntil = t + 250;
      this.lastDecision = `Apoyada adelante (${(ahead * 100).toFixed(0)} cm)`;
      return [{ type: 'throw', cardId: id, at, velocity: { x: v.vx, z: v.vz }, mode: 'apoyo' }];
    }
    this.state = STATES.CANCELACION; this.cooldownUntil = t + 150;
    let why = `velocidad ${fmt(v.forward)} < ${fmt(s.throwMinSpeed)} m/s`;
    if (v.forward >= s.throwMinSpeed && angle > s.throwMaxAngle) why = `dirección ${angle.toFixed(0)}° > ${s.throwMaxAngle}°`;
    else if (v.forward >= s.throwMinSpeed && travel < s.minThrowTravel) why = `recorrido ${(travel * 100).toFixed(1)} cm`;
    if (lost) why = 'se perdió la mano sin avanzar';
    this.lastDecision = 'Amague (vuelve): ' + why;
    return [{ type: 'cancel', cardId: id, reason: why }];
  }
}

// ---- Empujón de la mano que sostiene (para tirar la última carta sin la otra mano) ----
// Se dispara con un movimiento corto y decidido hacia la mesa: hacia arriba en la imagen y/o acercando la mano a la cámara.
class PushDetector {
  constructor(settings) { this.s = settings; this.reset(); }
  reset() { this.hist = []; this.cooldownUntil = 0; this.armedAt = null; this.stillSince = null; this.armed = false; }
  // devuelve {vx, vz, forward} cuando detecta el empujón; si no, null
  update(t, pos, scaleLog) {
    const s = this.s;
    this.hist.push({ t, x: pos.x, z: pos.z, l: scaleLog });
    while (this.hist.length > 3 && this.hist[0].t < t - 600) this.hist.shift();
    if (this.armedAt === null) this.armedAt = t;
    if (t < this.cooldownUntil || t - this.armedAt < 400 || this.hist.length < 3) return null;   // recién apareció la mano: no
    const v = velocityOver(this.hist, t, frameWindow(this.hist, 120)); if (!v) return null;
    // solo se arma cuando la mano estuvo quieta un momento (levantar la mano desde abajo no es empujar)
    if (!this.armed) {
      if (Math.hypot(v.vx, v.vz) < (s.pushStillSpeed ?? 0.22)) { if (this.stillSince === null) this.stillSince = t; if (t - this.stillSince >= (s.pushStillMs ?? 400)) this.armed = true; }
      else this.stillSince = null;
      return null;
    }
    const forward = -v.vz + s.depthAssist * v.vl;
    // avance en los últimos 300 ms, desde el punto más "atrás"
    const fwdOf = (p) => -p.z + s.depthAssist * p.l, now = this.hist[this.hist.length - 1];
    let back = Infinity; for (const p of this.hist) if (p.t >= t - 300) back = Math.min(back, fwdOf(p));
    const ahead = fwdOf(now) - back;
    const side = Math.atan2(Math.abs(v.vx), Math.max(1e-6, forward)) * 180 / Math.PI;
    if (forward >= s.lastCardSpeed && ahead >= s.lastCardTravel && side <= 50) {
      this.cooldownUntil = t + 1200; this.hist = [];
      return { vx: v.vx, vz: -forward, forward };
    }
    return null;
  }
}

// ---- Roles de las manos: la que sostiene el abanico y la que juega -------------
// hands: [{anchor:{u,v}, palm:{u,v}}]. Devuelve índices (o -1). La mano que sostiene NUNCA elige cartas.
// Los roles se mantienen por continuidad (cada mano sigue siendo la misma aunque se crucen o una se pierda un momento);
// el lado (izquierda/derecha) solo decide la primera vez.
function assignRoles(hands, s, prev = {}) {
  const none = { holder: -1, player: -1 };
  if (!hands.length) return none;
  const near = (a, b) => (a && b ? Math.hypot(a.u - b.u, a.v - b.v) : Infinity);
  const hp = prev.holderPalm, pa = prev.playerAnchor;
  const lab = s.holderLabel, sure = (h) => !!h.label && (h.labelScore ?? 1) >= 0.6;
  if (hands.length === 1) {
    const h = hands[0], dH = near(h.palm, hp), dP = near(h.anchor, pa);
    // 1) dónde estaba cada mano hace un instante: si está claramente cerca de una, es esa
    if (hp && pa && Math.abs(dH - dP) > 0.08) return dH < dP ? { holder: 0, player: -1 } : { holder: -1, player: 0 };
    if (prev.busy && dP < 0.12) return { holder: -1, player: 0 };            // sigue llevando una carta
    if (hp && dH < 0.12) return { holder: 0, player: -1 };
    // 2) si no, izquierda/derecha según el detector
    if (lab && sure(h)) return h.label === lab ? { holder: 0, player: -1 } : { holder: -1, player: 0 };
    if (hp && pa) return dH <= dP ? { holder: 0, player: -1 } : { holder: -1, player: 0 };
    return { holder: 0, player: -1 };                                      // una sola mano y sin pistas: sostiene, no elige
  }
  // dos manos: 1) continuidad cuando es clara (no se cruzaron)
  if (hp && pa) {
    const c0 = near(hands[0].palm, hp) + near(hands[1].anchor, pa), c1 = near(hands[1].palm, hp) + near(hands[0].anchor, pa);
    if (Math.abs(c0 - c1) > 0.15) return c0 < c1 ? { holder: 0, player: 1 } : { holder: 1, player: 0 };
  }
  // 2) izquierda/derecha según el detector (lo mejor cuando las manos se cruzan)
  if (lab && sure(hands[0]) && sure(hands[1]) && hands[0].label !== hands[1].label) {
    const holder = hands[0].label === lab ? 0 : 1; return { holder, player: 1 - holder };
  }
  // 3) continuidad aunque sea dudosa, o el lado
  if (hp && pa) {
    const c0 = near(hands[0].palm, hp) + near(hands[1].anchor, pa), c1 = near(hands[1].palm, hp) + near(hands[0].anchor, pa);
    return c0 <= c1 ? { holder: 0, player: 1 } : { holder: 1, player: 0 };
  }
  if (hp) { const holder = near(hands[0].palm, hp) <= near(hands[1].palm, hp) ? 0 : 1; return { holder, player: 1 - holder }; }
  const leftIdx = hands[0].palm.u <= hands[1].palm.u ? 0 : 1;
  const holder = s.holderSide === 'derecha' ? 1 - leftIdx : leftIdx;
  return { holder, player: 1 - holder };
}

// ---- Movimiento de las cartas (animación física simplificada) -------------
function springStep(x, v, target, omega, dt) {
  const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
  const inv = 1 / (f + hhoo);
  return [(f * x + dt * v + hhoo * target) * inv, (v + hoo * (target - x)) * inv];
}
const easeInOutCubic = (s) => (s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2);
const easeOutCubic = (s) => 1 - Math.pow(1 - s, 3);

// Exportación para pruebas en Node (en el navegador no hace nada)
if (typeof module !== 'undefined') module.exports = { detectCantos, parseNumberEs, fanPick, DEFAULT_SETTINGS, OneEuroFilter, TABLE, HAND_PLANE, cameraToPlane, assignRoles, easeOutCubic, easeInOutCubic, handFeatures, velocityOver, GestureMachine, PushDetector, STATES, springStep };
