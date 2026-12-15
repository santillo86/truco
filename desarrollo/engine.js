/* ==========================================================================
   MOTOR DE REGLAS DEL TRUCO ARGENTINO (2 jugadores) + COMPUTADORA RIVAL
   Sin DOM ni 3D. Es la "fuente de verdad" de la partida; en la etapa online
   va a correr en el servidor. Jugadores: 'yo' y 'rival'.
   ========================================================================== */
const SUIT_LIST = ['espadas', 'bastos', 'oros', 'copas'];
const VALUES = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const OTHER = { yo: 'rival', rival: 'yo' };
const MUESTRA_SEG = 10;   // segundos para mostrar el tanto al terminar la mano

function makeDeck() {
  const d = [];
  for (const suit of SUIT_LIST) for (const value of VALUES) d.push({ id: `${value}-${suit}`, suit, value });
  return d;
}
function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Jerarquía del truco: ancho de espadas > ancho de bastos > 7 de espadas > 7 de oros > 3 > 2 > anchos falsos > 12 > 11 > 10 > 7 falsos > 6 > 5 > 4
const SPECIAL_RANK = { '1-espadas': 14, '1-bastos': 13, '7-espadas': 12, '7-oros': 11 };
const VALUE_RANK = { 3: 10, 2: 9, 1: 8, 12: 7, 11: 6, 10: 5, 7: 4, 6: 3, 5: 2, 4: 1 };
const trucoRank = (c) => SPECIAL_RANK[c.id] ?? VALUE_RANK[c.value];
const envidoValue = (c) => (c.value >= 10 ? 0 : c.value);
function envidoPoints(cards) {
  let best = Math.max(...cards.map(envidoValue));
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++)
    if (cards[i].suit === cards[j].suit) best = Math.max(best, 20 + envidoValue(cards[i]) + envidoValue(cards[j]));
  return best;
}
// Las cartas que justifican unos tantos: las dos del mismo palo que más suman o, sin pareja, la más alta
function envidoCards(cards) {
  let best = [cards.slice().sort((a, b) => envidoValue(b) - envidoValue(a))[0]], bv = envidoValue(best[0]);
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++)
    if (cards[i].suit === cards[j].suit && 20 + envidoValue(cards[i]) + envidoValue(cards[j]) > bv) { bv = 20 + envidoValue(cards[i]) + envidoValue(cards[j]); best = [cards[i], cards[j]]; }
  return best;
}
// Ganador de la mano según las bazas ('yo' | 'rival' | 'parda'); null si todavía no está definido.
function handWinner(results, mano) {
  const w = { yo: 0, rival: 0 };
  for (const r of results) if (r !== 'parda') w[r]++;
  if (w.yo >= 2) return 'yo';
  if (w.rival >= 2) return 'rival';
  const [a, b, c] = results;
  if (a === 'parda') {
    if (b === undefined) return null;
    if (b !== 'parda') return b;               // parda la primera: gana el que gana la segunda
    if (c === undefined) return null;
    return c !== 'parda' ? c : mano;           // tres pardas: gana el mano
  }
  if (b === 'parda') return a;                 // gana la primera y empata la segunda
  if (c === 'parda') return a;                 // primera para uno, segunda para el otro, tercera parda: gana el de la primera
  return null;
}

const CANTO_INFO = {
  truco: { label: 'Truco', family: 'truco', level: 1 }, retruco: { label: 'Retruco', family: 'truco', level: 2 }, vale4: { label: 'Vale cuatro', family: 'truco', level: 3 },
  envido: { label: 'Envido', family: 'envido', pts: 2 }, real: { label: 'Real envido', family: 'envido', pts: 3 }, falta: { label: 'Falta envido', family: 'envido' },
  flor: { label: 'Flor', family: 'flor' }, quiero: { label: 'Quiero', family: 'resp' }, noquiero: { label: 'No quiero', family: 'resp' },
  mazo: { label: 'Me voy al mazo', family: 'mazo' },
};

class TrucoGame {
  constructor({ target = 30, flor = false, rng = Math.random } = {}) { this.target = target; this.flor = flor; this.rng = rng; this.newGame(); }
  newGame() { this.scores = { yo: 0, rival: 0 }; this.over = null; this.handNo = 0; this.mano = this.rng() < 0.5 ? 'yo' : 'rival'; this.newHand(true); }
  newHand(first = false) {
    if (!first) this.mano = OTHER[this.mano];
    this.handNo++;
    const deck = shuffle(makeDeck(), this.rng), pie = OTHER[this.mano];
    this.hands = { [pie]: [deck[0], deck[2], deck[4]], [this.mano]: [deck[1], deck[3], deck[5]] };
    this.dealt = { yo: this.hands.yo.slice(), rival: this.hands.rival.slice() };
    this.current = { yo: null, rival: null }; this.bazas = [];
    this.leader = this.mano; this.turn = this.mano;
    this.truco = { level: 0, status: null, by: null };
    this.envido = { chain: [], status: null, closed: false, result: null };
    this.flored = { yo: false, rival: false };
    this.pending = []; this.handOver = null; this.log = []; this.declare = null; this.muestra = null;
  }
  get bazaIndex() { return this.bazas.length; }
  canPlay(p) { return !this.over && !this.handOver && !this.declare && this.pending.length === 0 && this.turn === p; }
  /** ¿Ganó el envido y todavía tiene en la mano alguna carta de sus tantos sin mostrar? */
  envidoPorMostrar(p) {
    const r = this.envido.result;
    if (!r || !r.pendiente || r.winner !== p) return [];
    return envidoCards(this.dealt[p]).filter((c) => this.hands[p].some((h) => h.id === c.id));
  }
  /** Se cobra el envido: si mostró, para el que lo ganó; si no mostró a tiempo, para el otro. */
  settleEnvido(shown = true) {
    const r = this.envido.result;
    if (!r || !r.pendiente) return null;
    const w = r.winner, cards = envidoCards(this.dealt[w]), to = shown ? w : OTHER[w];
    r.pendiente = false; Object.assign(r, { cards, forfeit: !shown, to });
    this.addPoints(to, r.points);
    return { type: 'muestra', by: w, cards, value: r.pts[w], points: r.points, to, forfeit: !shown };
  }
  /** Al terminar la mano, el que ganó el envido tira a la mesa, boca arriba, las cartas de su tanto que todavía tiene. */
  showCard(p, cardId) {
    const m = this.muestra;
    if (!m || m.by !== p) return { ok: false, reason: 'No hay tantos para mostrar' };
    const idx = this.hands[p].findIndex((c) => c.id === cardId);
    if (idx < 0) return { ok: false, reason: 'Esa carta no está en la mano' };
    const [card] = this.hands[p].splice(idx, 1);
    const col = this.bazas.length + (this.current[p] ? 1 : 0) + m.shown.length;   // la próxima columna libre de su lado
    m.shown.push(card);
    const events = [{ type: 'mostro', by: p, card, col }];
    if (m.need.every((id) => m.shown.some((c) => c.id === id))) events.push(...this.closeMuestra(true));
    return { ok: true, events };
  }
  /** Muestra todas las que faltan (la compu, y las simulaciones). */
  muestraAuto() {
    const m = this.muestra, events = [];
    if (!m) return events;
    for (const id of m.need.slice()) if (this.muestra && this.hands[m.by].some((c) => c.id === id)) events.push(...this.showCard(m.by, id).events);
    return events;
  }
  /** Se acabaron los segundos para mostrar: no mostró, pierde los tantos. */
  expireMuestra() { return this.muestra ? { ok: true, events: this.closeMuestra(false) } : { ok: false, events: [] }; }
  closeMuestra(shown) {
    const m = this.muestra; this.muestra = null;
    const ev = this.settleEnvido(shown);
    this.addPoints(m.trucoTo, m.trucoPts);   // el envido se cobra antes que el truco
    return [ev, { type: 'muestraFin' }];
  }
  // Única fuente de verdad de "a quién le toca hacer algo": decir los tantos, responder un canto o jugar
  actor() {
    if (this.muestra) return this.muestra.by;   // terminada la mano: el que ganó el envido muestra
    if (this.over || this.handOver) return null;
    if (this.declare) return this.declare.order[this.declare.step];
    const top = this.pending[this.pending.length - 1];
    return top ? OTHER[top.by] : this.turn;
  }
  /** Declaración de tantos del envido querido: primero la mano dice los suyos; el pie dice los suyos si gana, o "son buenas".
   *  what: 'tantos' | 'buenas'. Acá solo se dicen los números: el que gana muestra sus cartas al terminar la mano
   *  y recién ahí se anotan los puntos (reglamento: si se va al mazo sin mostrarlas, los pierde y van al otro). */
  declareTantos(by, what) {
    const d = this.declare;
    if (!d) return { ok: false, reason: 'No hay tantos para decir' };
    const who = d.order[d.step];
    if (by !== who) return { ok: false, reason: 'Le toca decir los tantos al otro' };
    if (d.step === 0) {
      if (what !== 'tantos') return { ok: false, reason: 'La mano siempre dice sus tantos' };
      d.said[by] = d.pts[by]; d.step = 1;
      return { ok: true, events: [{ type: 'tantos', by, value: d.pts[by] }] };
    }
    const mano = d.order[0], pie = d.order[1];
    // con más tantos que la mano no se puede decir "son buenas": se dicen los tantos (y si tiene menos, solo "son buenas")
    if (what === 'buenas' && d.pts[pie] > d.pts[mano]) what = 'tantos';
    if (what === 'tantos' && d.pts[pie] <= d.pts[mano]) what = 'buenas';
    let winner;
    if (what === 'buenas') { d.said[pie] = 'buenas'; winner = mano; }
    else { d.said[pie] = d.pts[pie]; winner = d.pts[pie] > d.pts[mano] ? pie : mano; }   // empate: gana la mano
    const points = this.chainValue(this.envido.chain, winner), result = { pts: d.pts, said: d.said, winner, points, pendiente: true };
    this.envido.result = result; this.declare = null;
    const events = [{ type: 'tantos', by, value: what === 'buenas' ? 'buenas' : d.pts[pie] }, { type: 'envido', ...result }];
    // si con el envido se gana la partida, la mano termina acá y se muestra enseguida
    if (this.scores[winner] + points >= this.target) events.push(...this.endHand(winner, 0, 'envido'));
    return { ok: true, events };
  }
  envidoOpenFor(p) { return !this.envido.closed && this.bazas.length === 0 && this.current[p] === null && this.truco.status !== 'quiero'; }
  trucoValue() { return this.truco.status === 'quiero' ? this.truco.level + 1 : Math.max(1, this.truco.level); }
  // falta envido: a 30, si los dos están en malas (menos de 15), gana el partido; si no, lo que le falta al que va ganando
  faltaValue(winner) {
    if (this.target === 30 && winner && this.scores.yo < 15 && this.scores.rival < 15) return this.target - this.scores[winner];
    return this.target - Math.max(this.scores.yo, this.scores.rival);
  }
  chainValue(chain, winner) { return chain.reduce((a, k) => a + (k === 'falta' ? this.faltaValue(winner) : CANTO_INFO[k].pts), 0); }

  play(p, cardId) {
    if (!this.canPlay(p)) return { ok: false, reason: this.declare ? 'Primero se dicen los tantos' : this.pending.length ? 'Primero hay que responder el canto' : 'No es tu turno' };
    const idx = this.hands[p].findIndex((c) => c.id === cardId);
    if (idx < 0) return { ok: false, reason: 'Esa carta no está en la mano' };
    const [card] = this.hands[p].splice(idx, 1);
    this.current[p] = card;
    const events = [{ type: 'played', by: p, card, col: this.bazas.length }];
    if (!this.current[OTHER[p]]) { this.turn = OTHER[p]; return { ok: true, events }; }
    // se completa la baza
    const ry = trucoRank(this.current.yo), rr = trucoRank(this.current.rival);
    const winner = ry > rr ? 'yo' : rr > ry ? 'rival' : 'parda';
    this.bazas.push({ yo: this.current.yo, rival: this.current.rival, winner });
    this.current = { yo: null, rival: null };
    if (winner !== 'parda') this.leader = winner;
    this.turn = this.leader;
    if (this.bazas.length === 1 && !this.envido.closed) this.envido.closed = true;   // pasada la primera baza no hay envido
    events.push({ type: 'baza', winner, index: this.bazas.length - 1 });
    const hw = handWinner(this.bazas.map((b) => b.winner), this.mano);
    if (hw) events.push(...this.endHand(hw, this.trucoValue(), 'bazas'));
    return { ok: true, events };
  }
  // Fin de la mano. Si alguien ganó el envido y le quedan cartas del tanto en la mano, tiene MUESTRA_SEG segundos
  // para tirarlas a la mesa; hasta entonces no se anota nada (el envido se cobra antes que el truco).
  endHand(winner, points, reason) {
    this.pending = [];
    this.handOver = { winner, points, reason };
    const ev = { type: 'handEnd', winner, points, reason }, r = this.envido.result;
    if (r && r.pendiente) {
      const need = this.envidoPorMostrar(r.winner).map((c) => c.id);
      if (need.length) {
        this.muestra = { by: r.winner, need, shown: [], trucoTo: winner, trucoPts: points };
        return [{ type: 'mostrar', by: r.winner, need: need.length, seconds: MUESTRA_SEG }, ev];
      }
      const m = this.settleEnvido(true);   // ya las jugó todas: están a la vista
      this.addPoints(winner, points);
      return [m, ev];
    }
    this.addPoints(winner, points);
    return [ev];
  }
  addPoints(p, n) {
    this.scores[p] = Math.min(this.target, this.scores[p] + n);
    if (this.scores[p] >= this.target && !this.over) this.over = p;
  }

  /** Canta o responde. Devuelve {ok, reason?, label, kind, events}. */
  sing(key, by) {
    const c = CANTO_INFO[key];
    if (!c) return { ok: false, reason: 'desconocido' };
    if (this.over || this.handOver) return { ok: false, reason: 'La mano ya terminó' };
    if (this.declare) return { ok: false, reason: 'Primero se dicen los tantos' };
    const top = this.pending[this.pending.length - 1];
    const ok = (kind, events = []) => { this.log.push({ key, by }); return { ok: true, key, by, label: c.label, kind, events }; };
    const no = (reason) => ({ ok: false, key, by, reason });
    switch (c.family) {
      case 'resp': {
        if (!top) return no(`“${c.label}” sin nada cantado: no se toma`);
        if (top.by === by) return no('No podés responder tu propio canto');
        this.pending.pop();
        const events = [];
        if (top.family === 'envido') {
          this.envido.closed = true;
          if (key === 'quiero') {
            // querido: ahora se dicen los tantos (primero la mano); los puntos se anotan al terminar
            const pts = { yo: envidoPoints(this.dealt.yo), rival: envidoPoints(this.dealt.rival) };
            const points = this.chainValue(this.envido.chain);
            this.envido.status = 'quiero';
            this.declare = { order: [this.mano, OTHER[this.mano]], step: 0, said: {}, pts, points };
            events.push({ type: 'declarar', first: this.mano, points });
          } else {
            const ch = this.envido.chain, points = ch.length === 1 ? 1 : this.chainValue(ch.slice(0, -1), top.by);
            this.envido.status = 'no quiero'; this.envido.result = { winner: top.by, points, refused: true };
            this.addPoints(top.by, points);
            events.push({ type: 'envido', winner: top.by, points, refused: true });
          }
        } else if (top.family === 'truco') {
          if (key === 'quiero') this.truco.status = 'quiero';
          else { this.truco.status = 'no quiero'; events.push(...this.endHand(top.by, Math.max(1, this.truco.level), 'no quiero')); }
        }
        return ok('respuesta', events);
      }
      case 'envido': {
        const raising = top && top.family === 'envido';
        if (raising && top.by === by) return no('Esperá la respuesta');
        if (!raising) {
          if (!this.envidoOpenFor(by)) return no(this.envido.closed ? 'El envido ya se jugó' : 'El envido ya no corresponde');
          if (top && top.family === 'truco' && top.by === by) return no('Esperá la respuesta');
        }
        const ch = this.envido.chain;
        if (ch.includes('falta')) return no('Después de la falta solo queda responder');
        if (key === 'envido' && (ch.filter((k) => k === 'envido').length >= 2 || ch.includes('real'))) return no('Ese envido ya no corresponde');
        if (key === 'real' && ch.includes('real')) return no('El real envido ya está cantado');
        if (raising) this.pending.pop();
        ch.push(key); this.envido.status = null;
        this.pending.push({ family: 'envido', by });
        return ok('canto');
      }
      case 'truco': {
        if (top && top.family === 'envido') return no('Primero hay que responder el envido');
        if (c.level !== this.truco.level + 1) return no(`${c.label} no corresponde ahora`);
        if (this.truco.by === by) return no(`${c.label}: le toca subir al otro`);
        const raisingNow = top && top.family === 'truco' && top.by !== by;
        if (c.level > 1 && this.truco.status !== 'quiero' && !raisingNow) return no(`Para ${c.label.toLowerCase()} primero tiene que haber un quiero`);
        if (raisingNow) this.pending.pop();
        this.truco = { level: c.level, status: null, by };
        this.pending.push({ family: 'truco', by });
        return ok('canto');
      }
      case 'flor':
        if (!this.flor) return no('Se juega sin flor');
        if (this.flored[by]) return no('La flor ya está cantada');
        if (new Set(this.dealt[by].map((k) => k.suit)).size !== 1) return no('No tenés flor');
        this.flored[by] = true; this.envido.closed = true; this.addPoints(by, 3);
        return ok('canto', [{ type: 'flor', by, points: 3 }]);
      case 'mazo': {
        // irse al mazo: el otro se lleva lo que vale el truco en ese momento (como un "no quiero" si estaba pendiente)
        const pts = this.truco.status === 'quiero' ? this.truco.level + 1 : Math.max(1, this.truco.level), events = [];
        if (top && top.family === 'envido' && top.by !== by) {   // con un envido sin contestar, irse al mazo es no quererlo
          const ch = this.envido.chain, ep = ch.length === 1 ? 1 : this.chainValue(ch.slice(0, -1), top.by);
          this.envido.closed = true; this.envido.status = 'no quiero'; this.envido.result = { winner: top.by, points: ep, refused: true };
          this.addPoints(top.by, ep); events.push({ type: 'envido', winner: top.by, points: ep, refused: true });
        }
        events.push(...this.endHand(OTHER[by], pts, 'mazo'));
        return ok('aviso', events);
      }
    }
    return no('');
  }
}

/* ---- Probabilidad de ganar la mano (de a 2), por simulación --------------------
   La compu reparte al azar las cartas que no vio y juega el resto muchas veces. Si ya dijiste tus tantos,
   solo prueba manos tuyas que den esos tantos (así "deduce" qué cartas te pueden quedar). */
function policy2(hand, opp, bazasDone) {
  const h = hand.slice().sort((a, b) => trucoRank(a) - trucoRank(b));
  if (opp) { const w = h.find((c) => trucoRank(c) > trucoRank(opp)); return w || h[0]; }
  return bazasDone === 0 ? h[Math.floor((h.length - 1) / 2)] : h[h.length - 1];
}
function winProb2(game, me = 'rival', n = 150, rng = Math.random) {
  const you = OTHER[me], seen = new Set();
  for (const c of game.hands[me]) seen.add(c.id);
  for (const b of game.bazas) { seen.add(b.yo.id); seen.add(b.rival.id); }
  for (const k of ['yo', 'rival']) if (game.current[k]) seen.add(game.current[k].id);
  const pool = makeDeck().filter((c) => !seen.has(c.id));
  const yourPlayed = game.bazas.map((b) => b[you]).concat(game.current[you] ? [game.current[you]] : []);
  const said = game.envido.result?.said?.[you];
  let wins = 0;
  for (let i = 0; i < n; i++) {
    let yours;
    for (let t = 0; t < 30; t++) {        // con tantos dichos, se descartan las manos que no dan ese número
      yours = shuffle(pool, rng).slice(0, game.hands[you].length);
      if (typeof said !== 'number' || envidoPoints(yourPlayed.concat(yours)) === said) break;
    }
    const hands = { [me]: game.hands[me].slice(), [you]: yours }, res = game.bazas.map((b) => b.winner);
    let cur = { ...game.current }, lead = game.turn;
    if (cur[me] || cur[you]) lead = cur[me] ? me : you;
    while (!handWinner(res, game.mano) && res.length < 3) {
      const first = cur[me] ? me : cur[you] ? you : lead, second = OTHER[first];
      if (!cur[first]) { const c = policy2(hands[first], null, res.length); hands[first] = hands[first].filter((x) => x !== c); cur[first] = c; }
      const c2 = policy2(hands[second], cur[first], res.length); hands[second] = hands[second].filter((x) => x !== c2); cur[second] = c2;
      const a = trucoRank(cur[me]), b = trucoRank(cur[you]), w = a > b ? me : b > a ? you : 'parda';
      res.push(w); if (w !== 'parda') lead = w; cur = { yo: null, rival: null };
    }
    if ((handWinner(res, game.mano) || game.mano) === me) wins++;
  }
  return wins / n;
}

/* ---- Lo que la compu aprende de vos: el modelo vive en ia.js (OpponentModel) y se guarda en este navegador ---- */
const Perfil = {
  m: null, start: null,
  get model() { if (!this.m) this.m = new (typeof IA !== 'undefined' ? IA : globalThis.IA).OpponentModel(typeof localStorage !== 'undefined' ? localStorage : null); return this.m; },
  handStart(game) { this.start = { ...game.scores }; },
  learn(game) { this.model.learn(game, 'yo', this.start); },
  rate(k) { return this.model.rate({ truco: 'trucoMentira', envido: 'envidoMentira' }[k] || k); },
  texto() {
    const c = this.model.c, pct = (x, n) => Math.round((x / Math.max(1, n)) * 100);
    if (c.trucoVisto + c.envidoVisto < 3) return '';
    return `La compu va notando cómo jugás: en los trucos que se vieron mentiste ${pct(c.trucoMentira, c.trucoVisto)}% de las veces; en los envidos, ${pct(c.envidoMentira, c.envidoVisto)}%.`;
  },
};

/* ---- Computadora rival: tres niveles, y a veces miente ------------------------
   fácil: juega casi al azar y canta poco · normal: razonable · difícil: cuenta lo que ya se vio y miente con criterio */
const Bot = {
  // nivel: principiante · intermedio · avanzado · experto · maestro. Del intermedio para arriba decide la IA (ia.js);
  // el principiante usa estas reglas simples (y a veces se equivoca).
  level: 'avanzado', personalidad: 'al azar', agent: null, model: null,
  get lv() { return this.level === 'principiante' ? 'fácil' : this.level; },
  setup(level, pers, model) { this.level = IA.levelOf(level); this.personalidad = pers || 'al azar'; this.model = model; this.agent = IA.agentFor(this.level, this.personalidad, model); },
  useIA() { return typeof IA !== 'undefined' && this.level !== 'principiante' && IA.LEVELS[this.level]; },
  ag() { if (!this.agent || this.agent.level !== this.level) this.agent = IA.agentFor(this.level, this.personalidad, this.model); return this.agent; },
  // qué tan seguido miente (canta truco o quiere sin cartas)
  bluffRate() { return { 'fácil': 0.04, normal: 0.12, 'difícil': 0.2 }[this.lv] ?? 0.12; },
  // probabilidad de ganar la mano: en fácil, a ojo; en normal y difícil, simulando
  chance(game) { return this.lv === 'fácil' ? this.strength(game) : winProb2(game, 'rival', this.lv === 'difícil' ? 260 : 130); },
  strength(game) {   // 0..1: fuerza de las cartas que le quedan + bazas ganadas
    const cards = game.hands.rival.concat(game.current.rival ? [game.current.rival] : []);
    const top = cards.length ? Math.max(...cards.map(trucoRank)) : 0;
    const avg = cards.length ? cards.reduce((a, c) => a + trucoRank(c), 0) / cards.length : 0;
    const won = game.bazas.filter((b) => b.winner === 'rival').length, lost = game.bazas.filter((b) => b.winner === 'yo').length;
    let s = top / 14 * 0.55 + avg / 14 * 0.25 + won * 0.25 - lost * 0.25;
    // en difícil, si ya ve tu carta en la mesa, sabe si le gana o no
    if (this.lv === 'difícil' && game.current.yo) {
      const r = trucoRank(game.current.yo), beats = cards.some((c) => trucoRank(c) > r);
      s += beats ? 0.12 : -0.18;
    }
    return Math.min(1, Math.max(0, s));
  },
  // Respuesta a un canto pendiente del jugador
  respond(game, rng = Math.random) {
    if (this.useIA()) return IA.respond(IA.observe(game, 'rival'), this.ag());
    const top = game.pending[game.pending.length - 1];
    if (!top || top.by === 'rival') return null;
    const easy = this.lv === 'fácil', hard = this.lv === 'difícil';
    if (top.family === 'envido') {
      const pts = envidoPoints(game.dealt.rival), ch = game.envido.chain;
      if (easy) return pts >= 26 || rng() < 0.3 ? 'quiero' : 'noquiero';
      if (pts >= 33 && !ch.includes('falta') && rng() < 0.5) return 'falta';
      if (pts >= 31 && !ch.includes('real') && !ch.includes('falta') && rng() < 0.6) return 'real';
      // envido-envido: sube con el mismo canto mientras se pueda (dos envidos como mucho, y nunca después del real)
      if (pts >= 29 && ch.filter((k) => k === 'envido').length < 2 && !ch.includes('real') && !ch.includes('falta') && rng() < 0.45) return 'envido';
      if (pts >= 27) return 'quiero';
      if (pts >= 24) return rng() < (hard ? 0.55 : 0.45) + (Perfil.rate('envido') - 0.25) * 0.8 ? 'quiero' : 'noquiero';
      return rng() < (hard ? 0.12 : 0.08) ? 'quiero' : 'noquiero';
    }
    // "el envido está primero": si le cantan truco en la primera, puede cantar envido antes de contestar
    if (!easy && game.envidoOpenFor('rival') && !game.envido.chain.length) {
      const pts = envidoPoints(game.dealt.rival);
      if (pts >= 31 && rng() < 0.5) return 'real';
      if (pts >= 27 && rng() < 0.7) return 'envido';
    }
    const s = this.chance(game), next = ['retruco', 'vale4'][game.truco.level - 1];
    if (easy) return s > 0.4 || rng() < 0.3 ? 'quiero' : 'noquiero';
    // si sabe que mentís seguido, te quiere más; si casi nunca mentís, se cuida más
    const need = 0.5 - (Perfil.rate('truco') - 0.25) * 0.7 + (game.truco.level - 1) * 0.05;
    if (next && s > 0.82 && rng() < 0.55) return next;
    if (next && s < 0.35 && rng() < this.bluffRate() * 0.6) return next;
    if (s > Math.min(0.62, Math.max(0.3, need))) return 'quiero';
    return rng() < 0.1 + this.bluffRate() * 0.4 ? 'quiero' : 'noquiero';
  },
  // Antes de tirar, a veces canta (y a veces miente)
  maybeSing(game, rng = Math.random) {
    if (game.pending.length) return null;
    if (this.useIA()) return IA.onTurn(IA.observe(game, 'rival'), this.ag());
    const easy = this.lv === 'fácil';
    if (game.envidoOpenFor('rival') && !game.envido.chain.length) {
      const pts = envidoPoints(game.dealt.rival);
      if (!easy && pts >= 31 && rng() < 0.55) return 'real';
      if (pts >= (easy ? 29 : 27) && rng() < (easy ? 0.35 : 0.6)) return 'envido';
      if (!easy && pts <= 21 && rng() < this.bluffRate() * 0.5) return 'envido';   // mentira en el envido
    }
    const s = this.chance(game);
    if (game.truco.level === 0 && s > 0.72 && rng() < (easy ? 0.2 : 0.4)) return 'truco';
    if (game.truco.level === 0 && s < 0.4 && rng() < this.bluffRate()) return 'truco';   // mentira en el truco
    if (game.truco.status === 'quiero' && game.truco.by === 'yo' && game.truco.level < 3 && s > 0.88 && rng() < 0.35) return ['retruco', 'vale4'][game.truco.level - 1];
    return null;
  },
  // Tantos del envido querido: la mano siempre los dice; el pie solo si gana (si no, "son buenas")
  // tantos: nunca los inventa ni mira los ajenos; el pie dice los suyos solo si le gana a lo que dijo la mano
  declare(game) {
    const d = game.declare; if (!d) return null;
    if (d.step === 0) return 'tantos';
    const said = d.said[d.order[0]];
    return typeof said === 'number' && d.pts.rival > said ? 'tantos' : 'buenas';
  },
  choosePlay(game, rng = Math.random) {
    if (this.useIA()) return IA.play(IA.observe(game, 'rival'), this.ag());
    const hand = game.hands.rival.slice().sort((a, b) => trucoRank(a) - trucoRank(b));
    if (this.lv === 'fácil' && rng() < 0.5) return hand[Math.floor(rng() * hand.length)].id;   // a veces tira cualquiera
    const mine = game.current.yo;
    if (mine) {
      const r = trucoRank(mine);
      const winners = hand.filter((c) => trucoRank(c) > r);
      if (winners.length) return winners[0].id;                 // gana con la más barata
      const tie = hand.find((c) => trucoRank(c) === r);
      if (tie && game.bazas.some((b) => b.winner === 'rival')) return tie.id;   // parda si ya tiene una ganada
      return hand[0].id;                                         // si no puede ganar, tira la más baja
    }
    if (game.bazas.length === 0) return hand[Math.floor((hand.length - 1) / 2)].id;   // abre con una del medio
    const last = game.bazas[game.bazas.length - 1];
    return (last.winner === 'rival' ? hand[0] : hand[hand.length - 1]).id;
  },
};

// Frases del rival: se elige una al azar; la primera palabra siempre deja claro el canto
const FRASES = {
  truco: ['¡Truco!', '¡Truco! A ver qué tenés…', '¡Truco, y no me mirés así!', '¡Truco, che!'],
  retruco: ['¡Quiero retruco!', '¡Quiero retruco, compañero!', '¡Quiero retruco! ¿Y ahora?'],
  vale4: ['¡Quiero vale cuatro!', '¡Quiero vale cuatro y que se pudra!', '¡Vale cuatro, dale!'],
  envido: ['Envido', 'Envido… ¿qué decís?', 'Envido, a ver'],
  real: ['Real envido', '¡Real envido!', 'Real envido, mirá vos'],
  falta: ['¡Falta envido!', '¡Falta envido, a todo o nada!'],
  quiero: ['¡Quiero!', 'Quiero, a ver qué traés', 'Quiero, dale', '¡Quiero, vamos!', 'Quiero. A ver esas cartas', 'Quiero, vamos a ver si es cierto', 'Quiero… te tengo poca fe'],
  noquiero: ['No quiero', 'No quiero, andá nomás', 'Ni loco, no quiero', 'No quiero… esta vez'],
  mazo: ['Me voy al mazo', 'Al mazo, esta no es mía'],
  buenas: ['Son buenas', 'Son buenas, son buenas…', 'Son buenas, qué le vamos a hacer'],
  ganaMano: ['¡Esa es mía!', '¡Adentro!', 'Así se juega, pibe', '¡Vamos todavía!'],
  pierdeMano: ['Bien jugado…', 'Me agarraste', 'La próxima es mía', 'Uh, se me escapó'],
};
const frase = (k, rng = Math.random) => { const l = FRASES[k]; return l ? l[Math.floor(rng() * l.length)] : null; };

if (typeof module !== 'undefined') module.exports = { MUESTRA_SEG, winProb2, Perfil, makeDeck, shuffle, trucoRank, envidoPoints, envidoCards, handWinner, TrucoGame, Bot, CANTO_INFO, OTHER, FRASES, frase };
