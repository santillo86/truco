/* ==========================================================================
   MESA DE A 4 — vos y Beto (tu compañero, enfrente) contra Cacho (a tu derecha) y Rulo (a tu izquierda).
   Todo se juega en tu computadora. El juego va siempre hacia la derecha: vos → Cacho → Beto → Rulo.
   ========================================================================== */
const NAME4 = { yo: 'vos', der: 'Cacho', frente: 'Beto', izq: 'Rulo' };
const PITCH4 = { der: 0.85, frente: 1.05, izq: 1.2 };
// dónde está sentado cada uno: hacia dónde mira (yaw), su mano sobre la mesa y la fila de cartas que va jugando
const SEAT_GEO = {
  yo: { yaw: 0, row: { x: 0, z: -0.025 } },
  der: { yaw: Math.PI / 2, row: { x: 0.205, z: -0.115 }, hand: { x: 0.43, z: -0.12 }, tag: { x: 0.43, z: -0.12 } },
  frente: { yaw: Math.PI, row: { x: 0, z: -0.205 }, hand: { x: 0, z: -0.315 }, tag: { x: 0, z: -0.33 } },
  izq: { yaw: -Math.PI / 2, row: { x: -0.205, z: -0.115 }, hand: { x: -0.43, z: -0.12 }, tag: { x: -0.43, z: -0.12 } },
};
const seatRight = (s) => { const y = SEAT_GEO[s].yaw; return { x: Math.cos(y), z: -Math.sin(y) }; };
function slot4(s, k) {
  const g = SEAT_GEO[s === 'rival' ? 'frente' : s], r = seatRight(s === 'rival' ? 'frente' : s), d = (k - 1) * 0.075;
  return { x: g.row.x + r.x * d, z: g.row.z + r.z * d };
}
function seatHandPose(c) {
  const g = SEAT_GEO[c.owner], r = seatRight(c.owner), d = (c.i - 1) * 0.02;
  return { pos: new V3(g.hand.x + r.x * d, REST_Y + c.i * 0.0006, g.hand.z + r.z * d), quat: qFlatDown(g.yaw + (c.i - 1) * 0.14) };
}

const Mesa4 = {
  on: false, busy: false, cards: [], tags: {}, advised: null, nextTimer: 0, overShown: null,
  build() {
    if (this.cards.length) return;
    for (const s of ['der', 'frente', 'izq']) for (let i = 0; i < 3; i++) this.cards.push(makeCard(s, i));
    for (const s of ['der', 'frente', 'izq']) {
      const el = document.createElement('div'); el.className = 'seatTag' + (s === 'frente' ? ' mate' : '');
      el.innerHTML = `<div class="bubble"></div><div class="plate"><span class="av">${NAME4[s][0]}</span><span><b>${NAME4[s]}</b> <small>${s === 'frente' ? 'tu compañero' : 'rival'}</small></span><span class="badge" hidden></span></div>`;
      document.body.appendChild(el); this.tags[s] = el;
    }
  },
  say(s, text, ms = 3400) {
    const b = this.tags[s]?.querySelector('.bubble'); if (!b) return;
    b.textContent = text; b.classList.add('on'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('on'), ms);
  },
  speak(s, text, key) { Talk.pitch = PITCH4[s] || 1; Talk.say(text, key); },
  // posiciona los nombres sobre cada lugar y marca a quién le toca
  tick() {
    if (!this.on) return;
    const r = renderer.domElement.getBoundingClientRect(), a = game.actor();
    for (const [s, el] of Object.entries(this.tags)) {
      const t = SEAT_GEO[s].tag, v = new V3(t.x, 0.03, t.z).project(camera);
      // dentro de la pantalla (en el celular los de los costados quedarían afuera)
      const half = (el.offsetWidth || 120) / 2 + 6, x = Math.min(innerWidth - half, Math.max(half, r.left + (v.x + 1) / 2 * r.width));
      el.style.left = `${x}px`; el.style.top = `${Math.max(70, r.top + (1 - v.y) / 2 * r.height) + (IS_PHONE && s !== 'frente' ? 64 : 0)}px`;
      el.classList.toggle('turn', a === s && !Director.paused);
      const badge = el.querySelector('.badge'), lab = game.manoSeat === s ? 'Mano' : game.dealer === s ? 'Da' : '';
      badge.hidden = !lab; badge.textContent = lab;
    }
  },
  start() {
    this.build(); this.on = true; document.body.classList.add('mesa4');
    for (const c of rig.rival) { c.mode = 'oculta'; c.root.visible = false; }
    game = new TrucoGame4({ target: +settings.target || 30 }); Bot4.level = { principiante: 'fácil', intermedio: 'normal', avanzado: 'normal', experto: 'difícil', maestro: 'difícil' }[IA.levelOf(settings.dificultad)] || 'normal';
    Anotador.reset(); $('final').classList.remove('show'); History.startGame(); this.overShown = null;
    this.startHand(true);
  },
  startHand(first = false) {
    clearTimeout(Director.botTimer); clearTimeout(this.nextTimer); this.busy = false; this.advised = null;
    if (!first) game.newHand();
    machine.reset(); renderCantos(); Turn.reset();
    const dealer = game.dealer, cutter = nextSeat(dealer, 3);   // corta el de la izquierda del que da
    if (dealer !== 'yo') this.say(dealer, 'Mezclo yo…', 2600);
    Shuffle.play(cutter, () => {
      this.deal(); renderCantos(); Turn.reset();
      const pies = game.pies().map((p) => (p === 'yo' ? 'vos' : NAME4[p])).join(' y ');
      UI.hint(`${game.manoSeat === 'yo' ? 'Sos mano: empezás vos.' : `Es mano ${NAME4[game.manoSeat]}.`} ${dealer === 'yo' ? 'Diste vos.' : `Dio ${NAME4[dealer]}.`} En la primera cantan los pies: ${pies}.`, 4200);
      this.nextTimer = setTimeout(() => { this.senas(); this.afterChange(); }, 2900);
    }, dealer);
  },
  // se reparte de a una, empezando por el mano, hacia la derecha
  deal() {
    rig.heldId = null;
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
      const s = nextSeat(game.manoSeat, k), delay = 0.15 + (r * 4 + k) * 0.19;
      const c = s === 'yo' ? rig.cards[r] : this.cards.find((x) => x.owner === s && x.i === r);
      setFace(c, game.hands[s][r]); const p = deckTopPose(r); c.pos.copy(p.pos); c.quat.copy(p.quat); c.vel.set(0, 0, 0);
      c.sel = false; c.anim = null; c.root.visible = true; c.delay = delay; c.mode = s === 'yo' ? 'espera' : 'reparto-seat';
    }
  },
  // tu compañero te pasa sus señas (y la computadora usa las tuyas)
  senas() {
    const ss = senasDe(game.hands.frente), env = envidoPoints(game.dealt.frente);
    const env4 = env >= 27 && game.envidoOpenFor('frente') ? ` · y te marca ${env} de envido` : '';
    const txt = ss.length ? `Seña: ${ss.map((x) => `${x.gesto} (${x.carta})`).join(', ')}${env4}` : `Seña: cierra los ojos (no tiene nada bravo)${env4}`;
    this.say('frente', txt, 7000);
  },
  afterChange() {
    renderCantos(); Turn.sync();
    if (game.over) return this.gameOver();
    if (game.handOver || this.busy) return;
    const a = game.actor();
    if (game.declare) return Director.schedule(() => this.declareNext(), 1150);
    const top = game.pending[game.pending.length - 1];
    if (top) {
      if (a === 'yo') {                                   // te toca contestar: tu compañero te aconseja
        if (this.advised !== top) { this.advised = top; Director.schedule(() => { const t = Bot4.advice(game); if (t && game.pending[game.pending.length - 1] === top) this.say('frente', t, 4200); }, 900); }
        return;
      }
      return Director.schedule(() => this.botRespond(a), 1700 + Math.random() * 600);
    }
    if (a && a !== 'yo') Director.schedule(() => this.botTurn(a), 1000 + Math.random() * 800);
  },
  declareNext() {
    if (!game.declare) return;
    const s = game.actor(), r = game.declareTantos(s, game.autoDeclare(s)); if (!r.ok) return;
    this.handle(r.events); this.afterChange();
  },
  botTurn(s) {
    if (!game.canPlay(s) || this.busy) return;
    const k = Bot4.maybeSing(game, s);
    if (k) { const r = game.sing(k, s); if (r.ok) return this.sang(s, r); }
    const id = Bot4.choosePlay(game, s), def = game.hands[s].find((c) => c.id === id), col = game.bazaIndex;
    const r = game.play(s, id); if (!r.ok) return;
    this.busy = true; Turn.sync();
    this.throwSeat(s, def, col, once(() => { this.busy = false; this.handle(r.events.filter((e) => e.type !== 'played')); this.afterChange(); }, 3000));
  },
  botRespond(s) {
    if (game.actor() !== s) return;
    const ans = Bot4.respond(game, s) || 'quiero';
    let r = game.sing(ans, s); if (!r.ok) r = game.sing('quiero', s);
    if (r.ok) this.sang(s, r);
  },
  sang(s, r) {
    const isResp = r.kind === 'respuesta', txt = settings.frases !== false ? frase(r.key) || r.label : r.label;
    this.say(s, txt, isResp ? 3000 : 3800); this.speak(s, txt, r.key);
    isResp ? Sound.pick() : Sound.land(0.5); Banner.canto(s, r);
    this.handle(r.events); this.afterChange();
    if (!isResp && r.kind !== 'aviso' && game.actor() === 'yo') UI.hint('Te toca responder por tu pareja: “quiero” o “no quiero”.', 3000);
  },
  throwSeat(s, def, col, onLand) {
    const c = this.cards.find((k) => k.owner === s && k.mode === 'bot-mano') || this.cards.find((k) => k.owner === s && ['reparto-seat', 'oculta'].includes(k.mode));
    if (!c) { onLand && onLand(); return; }
    setFace(c, def); c.delay = 0; c.root.visible = true;
    const p = slot4(s, col), yaw = SEAT_GEO[s].yaw + (Math.random() - 0.5) * 0.35;
    flyTo(c, new V3(p.x + (Math.random() - 0.5) * 0.01, REST_Y + 0.0012 * ++rig.order, p.z + (Math.random() - 0.5) * 0.01), qFlatUp(yaw), { speed: 1.1, onLand });
    this.say(s, `Jugó ${cardName(def)}`, 2000);
  },
  // lo tuyo: tirar, cantar, el tiempo
  tryPlay(id, velocity, mode) {
    if (Director.paused || this.busy || !game.canPlay('yo')) {
      Rig.cancel(id);
      UI.hint(Director.paused ? 'La partida está en pausa.' : game.declare ? 'Se están diciendo los tantos.' : game.pending.length ? 'Primero hay que responder el canto.'
        : game.handOver ? 'La mano ya terminó.' : `Esperá tu turno: juega ${NAME4[game.turn] || '…'}.`, 2000);
      return;
    }
    const col = game.bazaIndex, r = game.play('yo', id);
    if (!r.ok) { Rig.cancel(id); UI.hint(r.reason, 2000); return; }
    Rig.throwMine(id, velocity, mode, col); UI.onPlayed();
    this.handle(r.events); this.afterChange();
  },
  sing(key, source) {
    if (Director.paused) { UI.hint('La partida está en pausa.', 1600); return; }
    const r = game.sing(key, 'yo');
    if (!r.ok) { if (r.reason) UI.hint(r.reason, 2600); return; }
    Banner.canto('yo', r); if (source === 'voz') UI.hint('Te escuché · por voz', 1400);
    r.kind === 'respuesta' ? Sound.pick() : Sound.land(0.5);
    this.handle(r.events); this.afterChange();
  },
  timeout() {
    const top = game.pending[game.pending.length - 1];
    if (top && top.by === 'rival') { Banner.show('No quiero', 'Se acabó el tiempo', { resp: true }); const r = game.sing('noquiero', 'yo'); this.handle(r.events); this.afterChange(); return; }
    if (!game.canPlay('yo')) return;
    const low = game.hands.yo.slice().sort((a, b) => trucoRank(a) - trucoRank(b))[0];
    Banner.show('Se acabó tu tiempo', 'Se juega tu carta más baja', { resp: true });
    if (rig.heldId) machine.reset();
    this.tryPlay(low.id, { x: 0, z: -0.3 }, 'apoyo');
  },
  handle(events) {
    for (const ev of events) {
      if (ev.type === 'baza') {
        const txt = ev.winner === 'parda' ? 'Parda' : `Baza para ${ev.winner === 'yo' ? 'ustedes' : 'ellos'}${ev.seat && ev.seat !== 'yo' ? ` · la ganó ${NAME4[ev.seat]}` : ev.seat === 'yo' ? ' · la ganaste vos' : ''}`;
        setTimeout(() => UI.hint(txt, 1800), 350);
      } else if (ev.type === 'declarar') {
        Banner.show('Envido querido', ev.first === 'yo' ? 'Sos mano: decís primero' : `Dice primero ${NAME4[ev.first]}, que es mano`, { resp: true, ms: 2200 });
      } else if (ev.type === 'tantos') {
        const v = ev.value, txt = v === 'buenas' ? 'Son buenas' : v === 'paso' ? 'Paso (ya gana mi pareja)' : ev.first ? `Tengo ${v}` : `${v} son mejores`;
        if (ev.by === 'yo') Banner.show(v === 'buenas' ? 'Son buenas' : v === 'paso' ? 'Pasás' : `${v}`, v === 'paso' ? 'Ya gana tu compañero' : 'Tus tantos', { resp: true, ms: 1800 });
        else { this.say(ev.by, txt, 3000); if (v !== 'paso') this.speak(ev.by, v === 'buenas' ? txt : ev.first ? `Tengo ${NUM_SAY(v)}` : `${NUM_SAY(v)} son mejores`, v === 'buenas' ? 'buenas' : null); }
      } else if (ev.type === 'envido') {
        History.envido(ev.winner);
        if (ev.refused) { Anotador.sync(game.scores); continue; }
        setTimeout(() => { Banner.show(ev.winner === 'yo' ? '¡Envido de ustedes!' : 'Envido de ellos', `+${ev.points} · lo mejor: ${ev.best.yo >= 0 ? ev.best.yo : '—'} contra ${ev.best.rival >= 0 ? ev.best.rival : '—'}`, { resp: true, ms: 2800 }); Anotador.sync(game.scores); }, 1100);
      } else if (ev.type === 'handEnd') this.handEnd(ev);
    }
  },
  handEnd(ev) {
    clearTimeout(Director.botTimer);
    const why = { bazas: '', 'no quiero': ' · no quisieron', mazo: ' · al mazo', tiempo: ' · se acabó el tiempo' }[ev.reason] ?? '';
    History.hand(ev);
    setTimeout(() => {
      Banner.show(ev.winner === 'yo' ? `+${ev.points} para ustedes` : `+${ev.points} para ellos`, `Mano terminada${why}`, { resp: true, ms: 2600 });
      Anotador.sync(game.scores);
      const s = ev.winner === 'yo' ? 'frente' : Math.random() < 0.5 ? 'der' : 'izq', f = ev.winner === 'yo' ? '¡Bien ahí, socio!' : frase('ganaMano');
      this.say(s, f, 2600);
    }, 700);
    if (machine.state === STATES.AGARRE || machine.state === STATES.ARRASTRE) machine.reset();
    this.nextTimer = setTimeout(() => { Rig.gather(); this.nextTimer = setTimeout(() => (game.over ? this.gameOver() : this.startHand()), 1300); }, 3400);
  },
  gameOver() {
    Turn.sync();
    if (this.overShown === game) return; this.overShown = game;
    History.endGame(game.over, game.scores);
    $('finalTitle').textContent = game.over === 'yo' ? '¡Ganaron ustedes!' : 'Ganaron ellos';
    $('finalScore').textContent = `${game.scores.yo} a ${game.scores.rival}`;
    $('finalStats').innerHTML = History.summary();
    $('newGameBtn').style.display = '';
    $('final').classList.add('show');
  },
};
