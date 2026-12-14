/* ==========================================================================
   EXTRAS · opciones, historial, material propio, mezcla y corte, práctica, grabación
   ========================================================================== */

/* ---- Material propio: ilustraciones, sonidos y voces (assets/…) ----------------
   Si el archivo existe se usa; si no, queda lo de siempre. Ver assets/LEEME-material.md */
const Material = {
  cache: {},
  url(kind, key) { return ASSETS[kind]?.[key] || null; },
  clip(kind, key) {
    const u = this.url(kind, key); if (!u) return null;
    const k = kind + '/' + key; if (!this.cache[k]) this.cache[k] = new Audio(u);
    return this.cache[k];
  },
  // sonido corto; se puede superponer (cada vez un clon)
  play(kind, key, volume = 1) {
    const c = this.clip(kind, key); if (!c) return false;
    const a = c.cloneNode(); a.volume = clamp(volume * settings.volume, 0, 1); a.play().catch(() => {}); return true;
  },
  applyIllustrations() {
    for (const el of document.querySelectorAll('.step .art')) {
      const u = this.url('ilustraciones', `paso-${el.dataset.step}`); if (u) el.innerHTML = `<img src="${u}" alt="">`;
    }
  },
};
Material.applyIllustrations();
// los sonidos grabados reemplazan a los sintetizados
{
  const land = Sound.land.bind(Sound), pick = Sound.pick.bind(Sound), sweep = Sound.sweep.bind(Sound);
  Sound.land = (i = 0.7) => { if (!Material.play('sonidos', 'carta', 0.45 + 0.55 * i)) land(i); };
  Sound.pick = () => { if (!Material.play('sonidos', 'levantar', 0.7)) pick(); };
  Sound.sweep = () => { if (!Material.play('sonidos', 'mezcla', 0.8)) sweep(); };
  Sound.pencil = () => { if (!Material.play('sonidos', 'lapiz', 0.6)) Sound.burst({ freq: 5200, q: 2, gain: 0.03, attack: 0.04, decay: 0.25 }); };
  const sync = Anotador.sync.bind(Anotador); let last = 0;
  Anotador.sync = (sc) => { const tot = sc.yo + sc.rival; if (tot > last) Sound.pencil(); last = tot; return sync(sc); };
}

/* ---- Opciones de partida (en el inicio) ---------------------------------------- */
const Options = {
  init() {
    settings.dificultad = IA.levelOf(settings.dificultad);   // los niveles viejos (fácil/normal/difícil) pasan a los nuevos
    for (const seg of document.querySelectorAll('#opts .seg')) {
      seg.onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const k = seg.dataset.k, raw = b.dataset.v;
        settings[k] = raw === 'true' ? true : raw === 'false' ? false : isNaN(+raw) ? raw : +raw;
        saveSettings(); this.render();
      };
    }
    this.render();
  },
  render() {
    for (const seg of document.querySelectorAll('#opts .seg'))
      for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', String(settings[seg.dataset.k]) === b.dataset.v);
    if (typeof INVITE !== 'undefined' && !INVITE) $('startLabel').textContent = +settings.jugadores === 4 ? 'De a 4 con la compu' : 'Contra la computadora';
    $('rivalName').innerHTML = Net.role ? `Tu amigo · <small>en línea</small>` : `Computadora · <small>${(IA.LEVELS[IA.levelOf(settings.dificultad)]?.nombre || '').toLowerCase()}</small>`;
    $('historyLine').innerHTML = History.summary(true);
  },
};

/* ---- Historial (se guarda en este navegador) ----------------------------------- */
const History = {
  KEY: 'truco-historial-v1',
  load() { try { return JSON.parse(localStorage.getItem(this.KEY)) || null; } catch { return null; } },
  data() { return this.load() || { partidas: 0, ganadas: 0, racha: 0, mejorRacha: 0, envidos: { ganados: 0, perdidos: 0 }, manos: { ganadas: 0, perdidas: 0 }, ultimas: [] }; },
  save(d) { try { localStorage.setItem(this.KEY, JSON.stringify(d)); } catch {} },
  startGame() { this.inGame = true; },
  envido(winner) { if (Practice.on) return; const d = this.data(); d.envidos[winner === 'yo' ? 'ganados' : 'perdidos']++; this.save(d); },
  hand(ev) { if (Practice.on) return; const d = this.data(); d.manos[ev.winner === 'yo' ? 'ganadas' : 'perdidas']++; this.save(d); },
  endGame(winner, scores) {
    if (!this.inGame) return; this.inGame = false;
    const d = this.data(); d.partidas++;
    if (winner === 'yo') { d.ganadas++; d.racha = Math.max(1, d.racha + 1); } else d.racha = Math.min(-1, d.racha - 1);
    d.mejorRacha = Math.max(d.mejorRacha, d.racha);
    d.ultimas.unshift({ fecha: new Date().toISOString().slice(0, 10), yo: scores.yo, rival: scores.rival, contra: Net.role ? 'amigo' : `compu ${settings.dificultad || 'normal'}` });
    d.ultimas = d.ultimas.slice(0, 20); this.save(d);
  },
  summary(short = false) {
    const d = this.load(); if (!d || !d.partidas) return short ? '' : 'Primera partida registrada.';
    const pct = Math.round((d.ganadas / d.partidas) * 100), env = d.envidos.ganados + d.envidos.perdidos;
    const racha = d.racha > 1 ? ` · racha de <b>${d.racha}</b> ganadas` : d.racha < -1 ? ` · ${-d.racha} perdidas seguidas` : '';
    return `Tu historial: <b>${d.partidas}</b> partidas · <b>${d.ganadas}</b> ganadas (${pct}%)${racha}${env ? ` · envidos ${d.envidos.ganados}/${env}` : ''}${!short && d.mejorRacha > 1 ? ` · mejor racha ${d.mejorRacha}` : ''}`;
  },
};

/* ---- Mezcla y corte del mazo ---------------------------------------------------- */
const Shuffle = {
  anim: null, packet: null,
  ensure() {
    if (this.packet) return;
    const { block, blockH } = deckMesh.userData;
    this.packet = new THREE.Mesh(block.geometry, block.material); this.packet.rotation.x = -Math.PI / 2; this.packet.castShadow = true;
    this.packet.scale.set(1.001, 1.001, 0.45); this.packet.visible = false; deckMesh.add(this.packet); this.h = blockH;
  },
  // En primera persona: el que reparte (el pie) trae el mazo delante suyo, mezcla, el otro (mano) corta,
  // reparte desde ahí y al final deja el mazo a su derecha. done: se llama cuando hay que repartir
  play(cutter, done, dealer = OTHER[cutter]) {
    this.ensure(); this.slide = null;
    const to = (Mesa4.on ? DECK_FRONT4 : DECK_FRONT)[dealer], far = Math.hypot(deckState.x - to.x, deckState.z - to.z) > 0.005;
    const move = far ? { from: { x: deckState.x, z: deckState.z, yaw: deckState.yaw }, to, t: 0 } : null;
    deckState.dealer = dealer;
    const tops = deckMesh.userData.tops; tops.forEach((t) => (t.visible = false));
    this.packet.visible = true; this.packet.position.set(0, this.h * 0.55, 0); deckMesh.userData.block.scale.z = 0.55;   // el mazo queda partido en dos
    this.anim = { t: 0, phase: move ? 'mover' : 'mezcla', move, cutter, done, waitCut: cutter === 'yo' && !Net.role && !Practice.on, cutAt: null };
    if (!move) this.startShuffleSound();
  },
  startShuffleSound() {
    Sound.sweep(); setTimeout(() => Sound.sweep(), 380); setTimeout(() => Sound.sweep(), 760);
    if (this.anim?.waitCut) setTimeout(() => { if (this.anim?.phase === 'espera') UI.hint('Cortá el mazo: tocalo (o esperá un momento).', 2600); }, 1150);
  },
  cutNow() { if (this.anim && this.anim.phase === 'espera') { this.anim.phase = 'corte'; this.anim.t = 0; Sound.pick(); } },
  // desliza el mazo de m.from a m.to (con un pequeño levante); true al llegar
  glide(m, t, T) {
    const k = easeInOutCubic(clamp(t / T, 0, 1));
    let dy = m.to.yaw - m.from.yaw; if (Math.abs(dy) > Math.PI) dy -= Math.sign(dy) * 2 * Math.PI;
    deckState.x = m.from.x + (m.to.x - m.from.x) * k; deckState.z = m.from.z + (m.to.z - m.from.z) * k; deckState.yaw = m.from.yaw + dy * k;
    deckMesh.position.set(deckState.x, Math.sin(k * Math.PI) * 0.01, deckState.z); deckMesh.rotation.y = deckState.yaw;
    if (t < T) return false;
    deckState.yaw = m.to.yaw; deckMesh.rotation.y = m.to.yaw; deckMesh.position.y = 0; return true;
  },
  dealingOut() { return [...rig.cards, ...rig.rival].some((c) => c.mode === 'espera' || (c.mode === 'reparto-rival' && c.delay > 0)); },
  update(dt) {
    const sl = this.slide;
    if (sl) {                                          // esperar a que salga la última carta y dejar el mazo a la derecha
      if (!sl.move) { if (this.dealingOut()) return; sl.move = { from: { x: deckState.x, z: deckState.z, yaw: deckState.yaw }, to: (Mesa4.on ? DECK_SPOT4 : DECK_SPOT)[sl.dealer] }; sl.t = 0; }
      sl.t += dt; if (this.glide(sl.move, sl.t, 0.75)) this.slide = null;
      return;
    }
    const a = this.anim; if (!a) return; a.t += dt;
    const P = this.packet, H = this.h, side = 0.07;
    if (a.phase === 'mover') {                         // el que reparte se trae el mazo adelante
      if (this.glide(a.move, a.t, 0.9)) { a.phase = 'mezcla'; a.t = 0; this.startShuffleSound(); }
      return;
    }
    if (a.phase === 'mezcla') {                       // tres pasadas: el paquete sale de costado y vuelve
      const k = (a.t % 0.38) / 0.38, swing = Math.sin(k * Math.PI);
      P.position.set(swing * side, H * 0.55 + swing * 0.006, swing * 0.006); P.rotation.z = swing * 0.18;
      if (a.t > 1.14) { P.position.set(0, H * 0.55, 0); P.rotation.z = 0; a.phase = a.waitCut ? 'espera' : 'corte'; a.t = 0; }
    } else if (a.phase === 'espera') {                // esperás para cortar vos; si no, corta solo
      if (a.t > 2.6) { a.phase = 'corte'; a.t = 0; }
    } else if (a.phase === 'corte') {                 // el pie levanta la mitad de arriba, la apoya al lado y se completa
      // la mitad de arriba va hacia el que corta (pasada al sistema del mazo, que está girado)
      const sp = SEAT_POS[a.cutter] || SEAT_POS.rival, w = new V3(sp.x - deckState.x, 0, sp.z - deckState.z).normalize().applyAxisAngle(AY, -deckState.yaw), s = clamp(a.t / 0.9, 0, 1);
      const out = s < 0.45 ? easeInOutCubic(s / 0.45) : s < 0.6 ? 1 : 1 - easeInOutCubic((s - 0.6) / 0.4);
      P.position.set(w.x * out * 0.075, H * 0.55 + Math.sin(Math.min(1, s * 2.2) * Math.PI) * 0.02, w.z * out * 0.075); P.rotation.z = -out * 0.1;
      if (s >= 1) {
        P.visible = false; deckMesh.userData.block.scale.z = 1; deckMesh.userData.tops.forEach((t) => (t.visible = true));
        const fn = a.done, dealer = deckState.dealer; this.anim = null; if (a.cutter === 'rival' && !Net.role) RivalCard.set('Cortó el mazo', false, 1200);
        fn && fn();
        this.slide = { dealer, t: 0, move: null };   // terminado el reparto, el mazo va a la derecha del que dio
      }
    }
  },
  // tocar el mazo para cortar
  pickDeck(e) {
    if (!this.anim || this.anim.phase !== 'espera') return false;
    const r = renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    if (ray.intersectObject(deckMesh, true).length) { this.cutNow(); return true; }
    return false;
  },
};
renderer.domElement.addEventListener('pointerdown', (e) => Shuffle.pickDeck(e), true);

/* ---- Grabación de movimientos (solo los puntos de las manos, sin imagen) ---------- */
const Recorder = {
  on: false, frames: [], t0: 0,
  toggle() { this.on ? this.stop() : this.start(); },
  start() {
    if (!Tracker.running) { UI.hint('Activá la cámara para grabar tus movimientos.', 2600); return; }
    this.on = true; this.frames = []; this.t0 = performance.now(); this.render(); UI.hint('Grabando tus movimientos… tocá de nuevo para terminar.', 3000);
  },
  push(res, t) {
    if (!this.on) return;
    const r4 = (p) => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4), z: +p.z.toFixed(4) });
    this.frames.push({ t: Math.round(t - this.t0), landmarks: (res.landmarks || []).map((l) => l.map(r4)), worldLandmarks: (res.worldLandmarks || []).map((l) => l.map(r4)),
      hand: (res.handedness || res.handednesses || []).map((h) => [h[0]?.categoryName, +(h[0]?.score ?? 0).toFixed(2)]) });
    if (this.frames.length > 30 * 60 * 6) this.stop();   // como mucho 6 minutos
  },
  stop() {
    if (!this.on) return; this.on = false; this.render();
    const data = { version: 1, app: 'truco-gestual', fps: Tracker.fps, aspect: video.videoWidth / video.videoHeight, ajustes: settings, frames: this.frames };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `truco-movimientos-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    UI.hint(`Listo: ${Math.round(this.frames.length / 30)} s grabados. Se descargó el archivo.`, 3500);
  },
  render() {
    $('recBtn').textContent = this.on ? 'Detener y descargar' : 'Grabar movimientos';
    $('pRec').textContent = this.on ? 'Detener' : 'Grabar'; $('pRec').classList.toggle('on', this.on);
  },
};
$('recBtn').onclick = () => Recorder.toggle();
$('pRec').onclick = () => Recorder.toggle();

/* ---- Modo práctica: tus cartas y la mesa, sin rival ni reloj ---------------------- */
const Practice = {
  on: false, count: 0,
  start() {
    this.on = true; this.count = 0; document.body.classList.add('practicing'); $('practice').classList.add('on');
    UI.started = true; $('intro').classList.add('hidden');
    game.newGame(); game.declare = null; this.deal();
    $('pLast').textContent = 'Agarrá una carta y tirala hacia la mesa.'; $('pCount').textContent = '0 tiradas';
  },
  deal() { const deck = shuffle(makeDeck()); Rig.deal(deck.slice(0, 3)); for (const c of rig.rival) { c.mode = 'oculta'; c.root.visible = false; } },
  play(id, v, mode) {
    const col = this.count % 3; this.count++;
    Rig.throwMine(id, v, mode, col);
    $('pCount').textContent = `${this.count} ${this.count === 1 ? 'tirada' : 'tiradas'}`;
    $('pLast').textContent = `✓ ${machine.lastDecision}`;
    setTimeout(() => { const c = card(id); if (c && this.on) { c.mode = rig.fan.visible ? 'mano' : 'mesa'; c.anim = null; } }, 1700);   // vuelve a tu mano
  },
  tick() {
    if (!this.on) return;
    const r = runtime.roles, now = performance.now();
    $('pHolder').className = r.holder >= 0 ? 'ok' : '';
    $('pPlayer').className = r.player >= 0 ? 'ok' : '';
    const pr = runtime.pinchRatio, pinched = machine.pinched;
    $('pPinch').className = r.player < 0 ? '' : pinched ? 'ok' : pr !== null && pr < settings.pinchOff ? 'mid' : '';
    $('pPinchTxt').textContent = r.player < 0 ? 'Dedos' : pinched ? 'Dedos juntos (agarrás)' : 'Dedos abiertos';
    if (busy()) $('pLast').textContent = 'Llevás una carta: empujala hacia la mesa y soltala.';
    else if (machine.lastDecision.startsWith('Amague') && now - (this.lastAm || 0) > 1500) { this.lastAm = now; $('pLast').textContent = `↩ ${machine.lastDecision}`; }
  },
  stop() {
    this.on = false; Recorder.stop(); document.body.classList.remove('practicing'); $('practice').classList.remove('on');
    Rig.gather(); UI.started = false; $('intro').classList.remove('hidden'); Options.render();
  },
};
$('pExit').onclick = () => Practice.stop();
