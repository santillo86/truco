/* ==========================================================================
   TRUCO DE A 4 (dos parejas) + COMPUTADORAS
   Lugares en el orden de juego (siempre hacia la derecha): yo → der → frente → izq.
   Equipos: 'yo' = vos y tu compañero (frente) · 'rival' = der e izq.
   Usa las mismas reglas y nombres que el motor de a 2 para que la interfaz sirva igual.
   ========================================================================== */
const SEATS4 = ['yo', 'der', 'frente', 'izq'];
const TEAM4 = { yo: 'yo', frente: 'yo', der: 'rival', izq: 'rival' };
const nextSeat = (s, k = 1) => SEATS4[(SEATS4.indexOf(s) + k) % 4];
const partnerOf = (s) => nextSeat(s, 2);

class TrucoGame4 {
  constructor({ target = 30, rng = Math.random } = {}) { this.four = true; this.flor = false; this.target = target; this.rng = rng; this.newGame(); }
  newGame() { this.scores = { yo: 0, rival: 0 }; this.over = null; this.handNo = 0; this.dealer = SEATS4[Math.floor(this.rng() * 4)]; this.newHand(true); }
  newHand(first = false) {
    if (!first) this.dealer = nextSeat(this.dealer);              // da el de la derecha del que dio
    this.handNo++;
    this.manoSeat = nextSeat(this.dealer);                         // es mano el de la derecha del que da
    const deck = shuffle(makeDeck(), this.rng);
    this.hands = {}; this.current = {};
    for (const s of SEATS4) { this.hands[s] = []; this.current[s] = null; }
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) this.hands[nextSeat(this.manoSeat, k)].push(deck[r * 4 + k]);   // de a una, empezando por el mano
    this.dealt = {}; for (const s of SEATS4) this.dealt[s] = this.hands[s].slice();
    this.bazas = []; this.order = []; this.leader = this.manoSeat; this.turn = this.manoSeat;
    this.truco = { level: 0, status: null, by: null };
    this.envido = { chain: [], status: null, closed: false, result: null };
    this.flored = { yo: false, rival: false };
    this.pending = []; this.handOver = null; this.log = []; this.declare = null;
  }
  get mano() { return this.manoSeat; }
  get bazaIndex() { return this.bazas.length; }
  canPlay(s) { return !this.over && !this.handOver && !this.declare && this.pending.length === 0 && this.turn === s; }
  // Los pies: el último de cada pareja en jugar la primera. En la primera, solo ellos cantan (truco y envido);
  // los demás se comunican con señas. Desde la segunda, canta cualquiera.
  pies() { return [nextSeat(this.manoSeat, 2), nextSeat(this.manoSeat, 3)]; }
  canStart(s) { return this.bazas.length > 0 || this.pies().includes(s); }
  // quién contesta un canto: por tu pareja contestás vos; por la otra, en la primera su pie, después el primero de ellos tras el que cantó
  responder(top) {
    const t = top.by === 'yo' ? 'rival' : 'yo'; if (t === 'yo') return 'yo';
    return this.bazas.length === 0 ? this.pies().find((p) => TEAM4[p] === t) : nextSeat(top.seat);
  }
  actor() {
    if (this.over || this.handOver) return null;
    if (this.declare) return this.declare.order[this.declare.step];
    const top = this.pending[this.pending.length - 1];
    return top ? this.responder(top) : this.turn;
  }
  envidoOpenFor(s) { return !this.envido.closed && this.bazas.length === 0 && this.current[s] === null && this.truco.status !== 'quiero'; }
  trucoValue() { return this.truco.status === 'quiero' ? this.truco.level + 1 : Math.max(1, this.truco.level); }
  // falta envido: a 30, si los dos están en malas (menos de 15), gana el partido; si no, lo que le falta al que va ganando
  faltaValue(winner) {
    if (this.target === 30 && winner && this.scores.yo < 15 && this.scores.rival < 15) return this.target - this.scores[winner];
    return this.target - Math.max(this.scores.yo, this.scores.rival);
  }
  chainValue(chain, winner) { return chain.reduce((a, k) => a + (k === 'falta' ? this.faltaValue(winner) : CANTO_INFO[k].pts), 0); }

  play(s, cardId) {
    if (!this.canPlay(s)) return { ok: false, reason: this.declare ? 'Primero se dicen los tantos' : this.pending.length ? 'Primero hay que responder el canto' : 'No es tu turno' };
    const idx = this.hands[s].findIndex((c) => c.id === cardId);
    if (idx < 0) return { ok: false, reason: 'Esa carta no está en la mano' };
    const [card] = this.hands[s].splice(idx, 1);
    this.current[s] = card; this.order.push(s);
    const events = [{ type: 'played', by: s, card, col: this.bazas.length }];
    if (this.order.length < 4) { this.turn = nextSeat(s); return { ok: true, events }; }
    // se completa la baza: gana la carta más alta; si la más alta está en las dos parejas, es parda
    const max = Math.max(...SEATS4.map((k) => trucoRank(this.current[k])));
    const tops = this.order.filter((k) => trucoRank(this.current[k]) === max), teams = new Set(tops.map((k) => TEAM4[k]));
    const winner = teams.size > 1 ? 'parda' : TEAM4[tops[0]], winnerSeat = winner === 'parda' ? null : tops[0];
    this.bazas.push({ cards: { ...this.current }, order: this.order.slice(), winner, winnerSeat });
    for (const k of SEATS4) this.current[k] = null;
    this.leader = winnerSeat || this.order[0]; this.order = []; this.turn = this.leader;   // parda: vuelve a salir el mismo
    if (this.bazas.length === 1) this.envido.closed = true;
    events.push({ type: 'baza', winner, seat: winnerSeat, index: this.bazas.length - 1 });
    const hw = handWinner(this.bazas.map((b) => b.winner), TEAM4[this.manoSeat]);
    if (hw) events.push(this.endHand(hw, this.trucoValue(), 'bazas'));
    return { ok: true, events };
  }
  endHand(winner, points, reason) { this.pending = []; this.addPoints(winner, points); this.handOver = { winner, points, reason }; return { type: 'handEnd', winner, points, reason }; }
  addPoints(t, n) { this.scores[t] = Math.min(this.target, this.scores[t] + n); if (this.scores[t] >= this.target && !this.over) this.over = t; }

  // Tantos de a 4: hablan en orden desde el mano. Cada uno dice sus tantos solo si le gana a lo mejor del otro equipo;
  // si su pareja ya va ganando, pasa; si no le gana, "son buenas". Empate: gana el que habló antes (más cerca del mano).
  autoDeclare(s) {
    const d = this.declare; if (!d) return null;
    if (d.step === 0) return 'tantos';
    const team = TEAM4[s], opp = team === 'yo' ? 'rival' : 'yo';
    if (d.lead === team) return 'paso';
    return d.pts[s] > d.best[opp] ? 'tantos' : 'buenas';
  }
  declareTantos(s, what) {
    const d = this.declare;
    if (!d) return { ok: false, reason: 'No hay tantos para decir' };
    if (d.order[d.step] !== s) return { ok: false, reason: 'Todavía no te toca decir los tantos' };
    const team = TEAM4[s], opp = team === 'yo' ? 'rival' : 'yo';
    if (what === 'tantos' && d.step > 0 && d.pts[s] <= d.best[opp]) what = 'buenas';
    if (what === 'buenas' && d.step > 0 && d.pts[s] > d.best[opp]) what = 'tantos';   // con más tantos no se puede decir "son buenas"
    const events = [];
    if (what === 'tantos') { d.said[s] = d.pts[s]; d.best[team] = Math.max(d.best[team], d.pts[s]); if (d.pts[s] > d.best[opp]) d.lead = team; }
    else d.said[s] = what === 'buenas' ? 'buenas' : null;
    events.push({ type: 'tantos', by: s, value: what === 'tantos' ? d.pts[s] : what === 'buenas' ? 'buenas' : 'paso', first: d.step === 0 });
    d.step++;
    if (d.step < 4) return { ok: true, events };
    const winner = d.lead, points = this.chainValue(this.envido.chain, winner), result = { said: d.said, winner, points, best: d.best };
    this.envido.result = result; this.declare = null; this.addPoints(winner, points);
    events.push({ type: 'envido', ...result });
    return { ok: true, events };
  }

  sing(key, s) {
    const c = CANTO_INFO[key];
    if (!c) return { ok: false, reason: 'desconocido' };
    if (this.over || this.handOver) return { ok: false, reason: 'La mano ya terminó' };
    if (this.declare) return { ok: false, reason: 'Primero se dicen los tantos' };
    const by = TEAM4[s], top = this.pending[this.pending.length - 1];
    const ok = (kind, events = []) => { this.log.push({ key, by: s }); return { ok: true, key, by, seat: s, label: c.label, kind, events }; };
    const no = (reason) => ({ ok: false, key, by, seat: s, reason });
    switch (c.family) {
      case 'resp': {
        if (!top) return no(`“${c.label}” sin nada cantado: no se toma`);
        if (top.by === by) return no('No podés responder un canto de tu pareja');
        this.pending.pop();
        const events = [];
        if (top.family === 'envido') {
          this.envido.closed = true;
          if (key === 'quiero') {
            const pts = {}; for (const k of SEATS4) pts[k] = envidoPoints(this.dealt[k]);
            this.envido.status = 'quiero';
            this.declare = { order: SEATS4.map((_, k) => nextSeat(this.manoSeat, k)), step: 0, said: {}, pts, best: { yo: -1, rival: -1 }, lead: null, points: this.chainValue(this.envido.chain) };
            events.push({ type: 'declarar', first: this.manoSeat, points: this.declare.points });
          } else {
            const ch = this.envido.chain, points = ch.length === 1 ? 1 : this.chainValue(ch.slice(0, -1), top.by);
            this.envido.status = 'no quiero'; this.envido.result = { winner: top.by, points, refused: true };
            this.addPoints(top.by, points); events.push({ type: 'envido', winner: top.by, points, refused: true });
          }
        } else if (top.family === 'truco') {
          if (key === 'quiero') this.truco.status = 'quiero';
          else { this.truco.status = 'no quiero'; events.push(this.endHand(top.by, Math.max(1, this.truco.level), 'no quiero')); }
        }
        return ok('respuesta', events);
      }
      case 'envido': {
        const raising = top && top.family === 'envido';
        if (raising && top.by === by) return no('Esperá la respuesta');
        if (!raising) {
          if (!this.envidoOpenFor(s)) return no(this.envido.closed ? 'El envido ya se jugó' : 'El envido ya no corresponde');
          if (!this.canStart(s)) return no('En la primera solo cantan los pies (el último de cada pareja)');
          if (top && top.family === 'truco' && top.by === by) return no('Esperá la respuesta');
        }
        const ch = this.envido.chain;
        if (ch.includes('falta')) return no('Después de la falta solo queda responder');
        if (key === 'envido' && (ch.filter((k) => k === 'envido').length >= 2 || ch.includes('real'))) return no('Ese envido ya no corresponde');
        if (key === 'real' && ch.includes('real')) return no('El real envido ya está cantado');
        if (raising) this.pending.pop();
        ch.push(key); this.envido.status = null;
        this.pending.push({ family: 'envido', by, seat: s });
        return ok('canto');
      }
      case 'truco': {
        if (top && top.family === 'envido') return no('Primero hay que responder el envido');
        if (c.level !== this.truco.level + 1) return no(`${c.label} no corresponde ahora`);
        if (this.truco.by === by) return no(`${c.label}: le toca subir a la otra pareja`);
        const raisingNow = top && top.family === 'truco' && top.by !== by;
        if (c.level > 1 && this.truco.status !== 'quiero' && !raisingNow) return no(`Para ${c.label.toLowerCase()} primero tiene que haber un quiero`);
        if (!raisingNow && !this.canStart(s)) return no('En la primera solo cantan los pies (el último de cada pareja)');
        if (raisingNow) this.pending.pop();
        this.truco = { level: c.level, status: null, by };
        this.pending.push({ family: 'truco', by, seat: s });
        return ok('canto');
      }
      case 'flor': return no('De a 4 se juega sin flor');
      case 'mazo': {
        const pts = this.truco.status === 'quiero' ? this.truco.level + 1 : Math.max(1, this.truco.level), events = [], other = by === 'yo' ? 'rival' : 'yo';
        if (top && top.family === 'envido' && top.by !== by) {
          const ch = this.envido.chain, ep = ch.length === 1 ? 1 : this.chainValue(ch.slice(0, -1), top.by);
          this.envido.closed = true; this.envido.status = 'no quiero'; this.envido.result = { winner: top.by, points: ep, refused: true };
          this.addPoints(top.by, ep); events.push({ type: 'envido', winner: top.by, points: ep, refused: true });
        }
        events.push(this.endHand(other, pts, 'mazo'));
        return ok('aviso', events);
      }
    }
    return no('');
  }
}

/* ---- Simulación: ¿qué tan probable es ganar la mano? ------------------------------
   Se reparten muchas veces al azar las cartas que no se conocen y se juega el resto de la mano con una
   estrategia simple. Las computadoras conocen sus cartas, las que ya están en la mesa y, por las señas,
   las cartas bravas de su compañero (como en el truco de verdad). */
function policy4(hand, cur, order, s, bazasDone) {
  const h = hand.slice().sort((a, b) => trucoRank(a) - trucoRank(b));
  if (!order.length) return bazasDone === 0 ? h[Math.floor((h.length - 1) / 2)] : h[h.length - 1];
  let best = null; for (const k of order) if (!best || trucoRank(cur[k]) > trucoRank(cur[best])) best = k;
  const br = trucoRank(cur[best]), left = 3 - order.length;   // cuántos juegan después
  if (TEAM4[best] === TEAM4[s]) {
    if (left === 0 || br >= 11) return h[0];
    const up = h.find((c) => trucoRank(c) > br && trucoRank(c) >= 9); return up && left > 0 ? up : h[0];
  }
  const winners = h.filter((c) => trucoRank(c) > br);
  if (!winners.length) return h[0];
  return left > 0 ? winners[winners.length - 1] : winners[0];   // si todavía juega uno de ellos, con la más fuerte
}
function simulate4(st, manoTeam) {
  const res = st.bazas.slice();
  let leader = st.leader, cur = { ...st.cur }, order = st.order.slice();
  while (true) {
    const hw = handWinner(res, manoTeam); if (hw) return hw;
    if (res.length >= 3) return manoTeam;
    let s = order.length ? nextSeat(order[order.length - 1]) : leader;
    while (order.length < 4) {
      const c = policy4(st.hands[s], cur, order, s, res.length);
      st.hands[s] = st.hands[s].filter((x) => x !== c); cur[s] = c; order.push(s); s = nextSeat(s);
    }
    const max = Math.max(...order.map((k) => trucoRank(cur[k])));
    const tops = order.filter((k) => trucoRank(cur[k]) === max), teams = new Set(tops.map((k) => TEAM4[k]));
    const w = teams.size > 1 ? 'parda' : TEAM4[tops[0]];
    res.push(w); leader = w === 'parda' ? order[0] : tops[0]; cur = {}; order = [];
  }
}
function winProb4(game, s, n = 120, rng = Math.random) {
  const team = TEAM4[s], mate = partnerOf(s);
  const known = new Map(); const fixed = { [s]: game.hands[s].slice() };
  const mateKnown = game.hands[mate].filter((c) => trucoRank(c) >= 10);   // señas: el compañero le marca sus cartas bravas (del 3 para arriba)
  fixed[mate] = mateKnown.slice();
  for (const k of SEATS4) for (const c of fixed[k] || []) known.set(c.id, 1);
  for (const b of game.bazas) for (const k of SEATS4) known.set(b.cards[k].id, 1);
  for (const k of SEATS4) if (game.current[k]) known.set(game.current[k].id, 1);
  const pool = makeDeck().filter((c) => !known.has(c.id));
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const p = shuffle(pool, rng); let j = 0; const hands = {};
    for (const k of SEATS4) { hands[k] = (fixed[k] || []).slice(); while (hands[k].length < game.hands[k].length) hands[k].push(p[j++]); }
    const w = simulate4({ hands, cur: { ...game.current }, order: game.order.slice(), bazas: game.bazas.map((b) => b.winner), leader: game.leader }, TEAM4[game.manoSeat]);
    if (w === team) wins++;
  }
  return wins / n;
}

// Señas del truco: lo que tu compañero te marca con la cara (solo lo ves vos)
const SENAS = {
  '1-espadas': ['levanta las cejas', 'el ancho de espadas'], '1-bastos': ['te guiña un ojo', 'el ancho de bastos'],
  '7-espadas': ['tuerce la boca a la derecha', 'el siete de espadas'], '7-oros': ['tuerce la boca a la izquierda', 'el siete de oros'],
};
function senasDe(cards) {
  const out = [];
  for (const c of cards.slice().sort((a, b) => trucoRank(b) - trucoRank(a))) {
    if (SENAS[c.id]) out.push({ gesto: SENAS[c.id][0], carta: SENAS[c.id][1] });
    else if (c.value === 3) out.push({ gesto: 'se muerde el labio', carta: `un tres (${c.suit})` });
  }
  return out;
}

const Bot4 = {
  level: 'normal',
  sims() { return { 'fácil': 30, normal: 110, 'difícil': 220 }[this.level] ?? 110; },
  bluff() { return { 'fácil': 0.03, normal: 0.1, 'difícil': 0.16 }[this.level] ?? 0.1; },
  teamEnvido(game, s) { return Math.max(envidoPoints(game.dealt[s]), envidoPoints(game.dealt[partnerOf(s)])); },   // seña de envido del compañero
  p(game, s) { return winProb4(game, s, this.sims()); },
  maybeSing(game, s, rng = Math.random) {
    if (game.pending.length) return null;
    const easy = this.level === 'fácil';
    if (game.envidoOpenFor(s) && !game.envido.chain.length) {
      const pts = this.teamEnvido(game, s);
      if (!easy && pts >= 32 && rng() < 0.5) return 'real';
      if (pts >= (easy ? 30 : 28) && rng() < 0.6) return 'envido';
      if (!easy && pts <= 22 && rng() < this.bluff() * 0.4) return 'envido';
    }
    const team = TEAM4[s];
    if (game.truco.level === 0) {
      const P = this.p(game, s);
      if (P > 0.7 && rng() < (easy ? 0.25 : 0.55)) return 'truco';
      if (P < 0.35 && rng() < this.bluff()) return 'truco';
    } else if (game.truco.status === 'quiero' && game.truco.by !== team && game.truco.level < 3) {
      const P = this.p(game, s); if (P > 0.86 && rng() < 0.4) return ['retruco', 'vale4'][game.truco.level - 1];
    }
    return null;
  },
  respond(game, s, rng = Math.random) {
    const top = game.pending[game.pending.length - 1]; if (!top) return null;
    const easy = this.level === 'fácil', ch = game.envido.chain;
    if (top.family === 'envido') {
      const pts = this.teamEnvido(game, s);
      if (easy) return pts >= 27 || rng() < 0.25 ? 'quiero' : 'noquiero';
      if (pts >= 33 && !ch.includes('falta') && rng() < 0.45) return 'falta';
      if (pts >= 31 && !ch.includes('real') && !ch.includes('falta') && rng() < 0.55) return 'real';
      if (pts >= 28) return 'quiero';
      if (pts >= 26) return rng() < 0.5 ? 'quiero' : 'noquiero';
      return rng() < 0.08 ? 'quiero' : 'noquiero';
    }
    if (!easy && game.envidoOpenFor(s) && !ch.length) {   // el envido está primero
      const pts = this.teamEnvido(game, s); if (pts >= 29 && rng() < 0.65) return 'envido';
    }
    const P = this.p(game, s), next = ['retruco', 'vale4'][game.truco.level - 1];
    if (next && P > 0.84 && rng() < 0.55) return next;
    if (next && P < 0.3 && rng() < this.bluff() * 0.5) return next;
    const need = 0.42 + (game.truco.level - 1) * 0.06;
    if (P > need) return 'quiero';
    return rng() < this.bluff() ? 'quiero' : 'noquiero';
  },
  choosePlay(game, s, rng = Math.random) {
    const hand = game.hands[s];
    if (this.level === 'fácil' && rng() < 0.4) return hand[Math.floor(rng() * hand.length)].id;
    return policy4(hand, game.current, game.order, s, game.bazas.length).id;
  },
  // Consejo de tu compañero cuando te cantan (él conoce tus cartas bravas por tus señas y las suyas)
  advice(game, rng = Math.random) {
    const top = game.pending[game.pending.length - 1]; if (!top || top.by === 'yo') return null;
    if (top.family === 'envido') {
      const mine = envidoPoints(game.dealt.frente);
      return mine >= 30 ? `Tengo ${mine}: ¡quereles!` : mine >= 27 ? `Tengo ${mine}… si tenés algo, quiero` : 'Yo no tengo nada de envido';
    }
    const P = winProb4(game, 'frente', 140, rng), next = ['retruco', 'vale4'][game.truco.level - 1];
    if (next && P > 0.84) return `¡Cantales ${CANTO_INFO[next].label.toLowerCase()}!`;
    if (P > 0.55) return '¡Quereles, que la ganamos!';
    if (P > 0.4) return 'Está pareja… vos decidí';
    return 'Mmm… yo no querría';
  },
};

if (typeof module !== 'undefined') module.exports = { SEATS4, TEAM4, nextSeat, partnerOf, TrucoGame4, Bot4, winProb4, policy4, senasDe };
