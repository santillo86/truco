// Pruebas del reglamento y de la IA (node --test dev/ia.test.cjs)
const test = require('node:test');
const assert = require('node:assert');
const E = require('./engine.js');
Object.assign(globalThis, E);
const { IA } = require('./ia.js'); globalThis.IA = IA;
const { TrucoGame, makeDeck, envidoPoints, trucoRank, handWinner, shuffle } = E;

const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test('tablas: 9.880 combinaciones y las estadísticas del documento', () => {
  const t = IA.tables(), n = t.combinaciones, sum = (f) => Object.entries(t.envido).filter(([k]) => f(+k)).reduce((a, [, v]) => a + v, 0) / n * 100;
  assert.strictEqual(n, 9880);
  const r = (x) => +x.toFixed(2);
  assert.strictEqual(r(sum((e) => e <= 7)), 40.49);
  assert.strictEqual(r(sum((e) => e >= 20 && e <= 23)), 16.32);
  assert.strictEqual(r(sum((e) => e >= 24 && e <= 27)), 25.95);
  assert.strictEqual(r(sum((e) => e >= 28 && e <= 30)), 11.26);
  assert.strictEqual(r(sum((e) => e >= 31)), 5.99);
  assert.strictEqual(r(sum((e) => e >= 30)), 8.87);
  assert.strictEqual(r(sum((e) => e === 33)), 1.54);
  assert.strictEqual(r(t.brava * 100), 27.73); assert.strictEqual(r(t.bravaO3 * 100), 49.8); assert.strictEqual(r(t.bravaO3o2 * 100), 66.84);
  assert.ok(Object.keys(t.envido).every((k) => +k >= 0 && +k <= 33));
});

test('envido: las 9.880 manos contra un cálculo independiente', () => {
  const ref = (h) => {
    const v = (c) => (c.value >= 10 ? 0 : c.value); let best = 0;
    for (const a of h) best = Math.max(best, v(a));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j && h[i].suit === h[j].suit) best = Math.max(best, 20 + v(h[i]) + v(h[j]));
    return best;
  };
  for (const h of IA.ALL) assert.strictEqual(envidoPoints(h), ref(h), h.map((c) => c.id).join(' '));
});

test('jerarquía completa de las 40 cartas', () => {
  const exp = { '1-espadas': 14, '1-bastos': 13, '7-espadas': 12, '7-oros': 11, '1-copas': 8, '1-oros': 8, '7-copas': 4, '7-bastos': 4 };
  const byVal = { 3: 10, 2: 9, 12: 7, 11: 6, 10: 5, 6: 3, 5: 2, 4: 1 };
  const d = makeDeck(); assert.strictEqual(d.length, 40); assert.strictEqual(new Set(d.map((c) => c.id)).size, 40);
  for (const c of d) assert.strictEqual(trucoRank(c), exp[c.id] ?? byVal[c.value], c.id);
});

test('pardas: todos los escenarios contra las reglas del documento', () => {
  // referencia independiente, escrita a partir del texto de las reglas
  const ref = (res, mano) => {
    const [a, b, c] = res, other = (x) => (x === 'yo' ? 'rival' : 'yo');
    const w = (x) => res.filter((r) => r === x).length;
    if (w('yo') >= 2) return 'yo'; if (w('rival') >= 2) return 'rival';
    if (a === undefined || b === undefined) return a === undefined ? null : (a !== 'parda' && b === undefined ? null : null);
    if (a === 'parda' && b !== 'parda') return b;                // primera parda: define la segunda
    if (a !== 'parda' && b === 'parda') return a;                // gana la primera y empata la segunda
    if (a === 'parda' && b === 'parda') return c === undefined ? null : c === 'parda' ? mano : c;
    if (c === undefined) return null;                            // una y una: define la tercera
    return c === 'parda' ? a : c;                                // tercera parda: gana quien ganó la primera
  };
  const R = ['yo', 'rival', 'parda']; let n = 0;
  for (const mano of ['yo', 'rival']) for (const a of R) for (const b of R) for (const c of R) {
    const seq = [a, b, c];
    for (let k = 1; k <= 3; k++) { const pre = seq.slice(0, k); assert.strictEqual(handWinner(pre, mano), ref(pre, mano), `${pre} mano=${mano}`); n++; }
  }
  assert.strictEqual(n, 162);
});

test('apuestas de envido: secuencias legales y puntos (querido / no querido)', () => {
  const table = { 'envido': [2, 1], 'envido,envido': [4, 2], 'real': [3, 1], 'envido,real': [5, 2], 'envido,envido,real': [7, 4] };
  for (const [seq, [q, nq]] of Object.entries(table)) {
    for (const ans of ['quiero', 'noquiero']) {
      const g = new TrucoGame({ target: 30, rng: seeded(7) }); g.scores = { yo: 20, rival: 20 };
      const keys = seq.split(','); let by = g.mano;
      for (const k of keys) { assert.ok(g.sing(k, by).ok, `${seq}: ${k}`); by = by === 'yo' ? 'rival' : 'yo'; }
      const before = { ...g.scores }; assert.ok(g.sing(ans, by).ok);
      if (ans === 'quiero') { while (g.declare) { const w = g.actor(); g.declareTantos(w, 'tantos'); } g.settleEnvido(true); }   // se anota al mostrar
      const gained = g.scores.yo + g.scores.rival - before.yo - before.rival;
      assert.strictEqual(gained, ans === 'quiero' ? q : nq, `${seq} ${ans}`);
    }
  }
  // después del real solo la falta; la falta no admite subidas; envido como mucho dos veces
  const g = new TrucoGame({ rng: seeded(3) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
  assert.ok(g.sing('real', m).ok); assert.ok(!g.sing('envido', o).ok); assert.ok(g.sing('falta', o).ok); assert.ok(!g.sing('real', m).ok); assert.ok(!g.sing('falta', m).ok);
  const g2 = new TrucoGame({ rng: seeded(4) }); const m2 = g2.mano, o2 = m2 === 'yo' ? 'rival' : 'yo';
  assert.ok(g2.sing('envido', m2).ok); assert.ok(g2.sing('envido', o2).ok); assert.ok(!g2.sing('envido', m2).ok);
  // falta envido directa no querida: 1
  const g3 = new TrucoGame({ rng: seeded(5) }); const m3 = g3.mano, o3 = m3 === 'yo' ? 'rival' : 'yo';
  g3.sing('falta', m3); g3.sing('noquiero', o3); assert.strictEqual(g3.scores[m3], 1);
});

test('falta envido a 30: en malas gana el partido; en buenas, lo que le falta al puntero', () => {
  const g = new TrucoGame({ target: 30, rng: seeded(11) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
  g.scores = { yo: 8, rival: 12 }; g.sing('falta', m); g.sing('quiero', o); while (g.declare) g.declareTantos(g.actor(), 'tantos'); g.muestraAuto();
  assert.ok(g.over, 'en malas la falta define el partido'); assert.strictEqual(g.scores[g.over], 30);
  const g2 = new TrucoGame({ target: 30, rng: seeded(12) }); const m2 = g2.mano, o2 = m2 === 'yo' ? 'rival' : 'yo';
  g2.scores = { yo: 18, rival: 10 }; g2.sing('falta', m2); g2.sing('quiero', o2); while (g2.declare) g2.declareTantos(g2.actor(), 'tantos'); g2.muestraAuto();
  const w = g2.envido.result.winner; assert.strictEqual(g2.envido.result.points, 12); assert.ok(!g2.over || g2.scores[w] === 30);
});

test('truco: valores querido / no querido y quién puede subir', () => {
  const vals = [['truco', 2, 1], ['retruco', 3, 2], ['vale4', 4, 3]];
  for (let L = 0; L < 3; L++) {
    for (const ans of ['quiero', 'noquiero']) {
      const g = new TrucoGame({ rng: seeded(20 + L) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
      let by = m; for (let k = 0; k <= L; k++) { assert.ok(g.sing(vals[k][0], by).ok); by = by === 'yo' ? 'rival' : 'yo'; }   // cada subida acepta la anterior
      assert.ok(g.sing(ans, by).ok);
      if (ans === 'noquiero') assert.strictEqual(g.handOver.points, vals[L][2]);
      else assert.strictEqual(g.trucoValue(), vals[L][1]);
    }
  }
  const g = new TrucoGame({ rng: seeded(30) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
  g.sing('truco', m); g.sing('quiero', o);
  assert.ok(!g.sing('retruco', m).ok, 'el que cantó no puede subir su propio truco');
  assert.ok(g.sing('retruco', o).ok, 'sube el que aceptó');
});

test('el envido está primero: se resuelve y vuelve el truco pendiente', () => {
  const g = new TrucoGame({ rng: seeded(40) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
  assert.ok(g.sing('truco', m).ok);
  assert.ok(g.sing('envido', o).ok);
  assert.strictEqual(g.actor(), m, 'contesta el envido el que cantó truco');
  assert.ok(!g.play(m, g.hands[m][0].id).ok, 'con cantos pendientes no se juega');
  g.sing('quiero', m); while (g.declare) g.declareTantos(g.actor(), 'tantos'); g.muestraAuto();
  assert.strictEqual(g.pending.length, 1); assert.strictEqual(g.pending[0].family, 'truco'); assert.strictEqual(g.actor(), o);
});

test('irse al mazo con un envido sin contestar cuenta como no querido', () => {
  const g = new TrucoGame({ rng: seeded(41) }); const m = g.mano, o = m === 'yo' ? 'rival' : 'yo';
  g.sing('envido', m); g.sing('mazo', o);
  assert.strictEqual(g.scores[m], 2, '1 del envido no querido + 1 de la mano');
});

test('mano y pie se alternan, no se repiten cartas, no se juega fuera de turno, termina al llegar', () => {
  const g = new TrucoGame({ target: 15, rng: seeded(50) }); let prev = g.mano;
  for (let i = 0; i < 300; i++) {
    const ids = [...g.hands.yo, ...g.hands.rival].map((c) => c.id); assert.strictEqual(new Set(ids).size, 6);
    const not = g.turn === 'yo' ? 'rival' : 'yo'; assert.ok(!g.play(not, g.hands[not][0].id).ok);
    g.newHand(); assert.notStrictEqual(g.mano, prev); prev = g.mano;
  }
  g.scores = { yo: 14, rival: 0 }; g.sing('mazo', 'rival'); assert.strictEqual(g.over, 'yo'); assert.strictEqual(g.scores.yo, 15);
  assert.ok(!g.sing('truco', 'rival').ok, 'terminado, no hay más cantos');
});

test('la IA no accede a las cartas ocultas: mismas decisiones aunque cambien tus cartas', () => {
  const levels = ['intermedio', 'avanzado', 'experto', 'maestro'];
  for (let k = 0; k < 40; k++) {
    const g = new TrucoGame({ rng: seeded(100 + k) });
    // avanzar un poco la mano al azar
    const r = seeded(500 + k);
    if (g.turn === 'yo' && r() < 0.6) g.play('yo', g.hands.yo[0].id);
    if (r() < 0.3 && g.canPlay(g.turn)) g.sing('truco', g.turn);
    const g2 = JSON.parse(JSON.stringify(g)); Object.setPrototypeOf(g2, TrucoGame.prototype);
    // cambiar tus cartas ocultas (y las originales que no se vieron) por otras que la compu no conoce
    const seen = new Set([...g.hands.rival, ...g.dealt.rival, ...g.bazas.flatMap((b) => [b.yo, b.rival]), g.current.yo, g.current.rival].filter(Boolean).map((c) => c.id));
    const free = shuffle(makeDeck().filter((c) => !seen.has(c.id) && !g.hands.yo.some((h) => h.id === c.id)), seeded(900 + k));
    const map = new Map(g2.hands.yo.map((c, i) => [c.id, free[i]]));
    g2.hands.yo = g2.hands.yo.map((c) => map.get(c.id)); g2.dealt.yo = g2.dealt.yo.map((c) => map.get(c.id) || c);
    for (const lv of levels) {
      const a1 = IA.agentFor(lv, 'calculador', null, seeded(7 + k)), a2 = IA.agentFor(lv, 'calculador', null, seeded(7 + k));
      const v1 = IA.observe(g, 'rival'), v2 = IA.observe(g2, 'rival');
      assert.deepStrictEqual(v1, v2, 'lo que ve la compu es idéntico');
      const f = g.pending.length ? 'respond' : g.turn === 'rival' ? 'play' : null; if (!f) continue;
      assert.strictEqual(IA[f](v1, a1), IA[f](v2, a2), `${lv} ${f}`);
    }
  }
});

test('la IA solo propone acciones legales (cientos de partidas, cinco niveles)', () => {
  const lv = ['principiante', 'intermedio', 'avanzado', 'experto', 'maestro'];
  let illegal = 0, decisions = 0;
  for (let k = 0; k < 25; k++) {
    const rng = seeded(1000 + k), g = new TrucoGame({ target: 15, rng });
    const A = { yo: IA.agentFor(lv[k % 5], 'al azar', new IA.OpponentModel(), rng), rival: IA.agentFor(lv[(k + 2) % 5], 'al azar', new IA.OpponentModel(), rng) };
    let guard = 0;
    while (!g.over && guard++ < 2000) {
      if (g.muestra) { g.muestraAuto(); continue; }
      if (g.handOver) { g.newHand(); continue; }
      const who = g.actor(), v = IA.observe(g, who), ag = A[who]; decisions++;
      if (g.declare) { assert.ok(g.declareTantos(who, IA.declare(v)).ok); continue; }
      if (g.pending.length) { const a = IA.respond(v, ag); if (!g.sing(a, who).ok) { illegal++; g.sing('quiero', who); } continue; }
      const s = IA.onTurn(v, ag); if (s) { if (g.sing(s, who).ok) continue; illegal++; }
      if (!g.play(who, IA.play(v, ag)).ok) { illegal++; break; }
    }
    assert.ok(g.over, 'la partida no se traba');
  }
  assert.strictEqual(illegal, 0, `acciones ilegales: ${illegal} de ${decisions}`);
});

test('de a 4: en la primera solo cantan los pies; desde la segunda, cualquiera', () => {
  const { TrucoGame4, nextSeat } = require('./engine4.js');
  for (let i = 0; i < 200; i++) {
    const g = new TrucoGame4({ rng: seeded(700 + i) }), order = [0, 1, 2, 3].map((k) => nextSeat(g.manoSeat, k));
    assert.deepStrictEqual(g.pies(), order.slice(2));
    for (const s of order.slice(0, 2)) { assert.ok(!g.sing('truco', s).ok); assert.ok(!g.sing('envido', s).ok); }
    assert.ok(g.sing('truco', order[2 + (i % 2)]).ok);
  }
});
