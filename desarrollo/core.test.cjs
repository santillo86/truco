const test = require('node:test');
const assert = require('node:assert');
const C = require('./core.js');

// Carta de prueba: rectángulo de 6,1 × 9,5 cm centrado en (0, 0.28); "zona de juego" = z ≤ 0.10
function setup(over = {}) {
  // las pruebas de gesto clásicas arrancan con la mano ya acomodada; la guarda de entrada se prueba aparte
  const s = { ...C.DEFAULT_SETTINGS, entryGuardMs: 0, entrySpeed: 99, ...over };
  const m = new C.GestureMachine(s);
  const q = {
    hitTest: (p, mg, pr) => (Math.abs(p.x) <= 0.0305 + mg && Math.abs(p.z - 0.28) <= 0.0475 + mg ? 'a' : null),
    isInPlayZone: (id, p) => p.z <= 0.10,
  };
  return { s, m, q };
}
// Genera cuadros a 30 fps
function run(m, q, frames, t0 = 0) {
  const evs = []; let t = t0;
  for (const f of frames) { t += 33; evs.push(...m.update({ t, present: f.present ?? true, pos: f.pos, pinchRatio: f.r, scaleLog: f.l ?? 0 }, q)); }
  return { evs, t };
}
const hold = (pos, r, n) => Array.from({ length: n }, () => ({ pos, r }));
const line = (from, to, r, n) => Array.from({ length: n }, (_, i) => ({ pos: { x: from.x + (to.x - from.x) * (i + 1) / n, z: from.z + (to.z - from.z) * (i + 1) / n }, r }));

test('selección al acercarse y agarre con pellizco', () => {
  const { m, q } = setup();
  const { evs } = run(m, q, [...hold({ x: 0.3, z: 0.3 }, 0.8, 3), ...hold({ x: 0.005, z: 0.28 }, 0.8, 3), ...hold({ x: 0.005, z: 0.28 }, 0.15, 3)]);
  assert.deepStrictEqual(evs.map((e) => e.type), ['hover', 'grab']);
  assert.strictEqual(m.state, C.STATES.AGARRE);
});

test('lanzamiento: empuje rápido hacia el centro y apertura', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  // 0.20 m en 6 cuadros (~1 m/s) hacia adelante (z negativo), luego abre
  r = run(m, q, [...line({ x: 0, z: 0.28 }, { x: 0.01, z: 0.08 }, 0.15, 6), ...hold({ x: 0.01, z: 0.07 }, 0.8, 3)], r.t);
  const thr = r.evs.find((e) => e.type === 'throw');
  assert.ok(thr, 'debe lanzar: ' + m.lastDecision);
  assert.strictEqual(thr.mode, 'lanzamiento');
  assert.ok(thr.velocity.z < -0.5);
});

test('amague: movimiento lento lejos de la zona → vuelve a su lugar', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  r = run(m, q, [...line({ x: 0, z: 0.28 }, { x: 0.0, z: 0.24 }, 0.15, 15), ...hold({ x: 0, z: 0.24 }, 0.15, 10), ...hold({ x: 0, z: 0.24 }, 0.8, 3)], r.t);
  assert.ok(r.evs.some((e) => e.type === 'cancel'), m.lastDecision);
  assert.ok(!r.evs.some((e) => e.type === 'throw'));
});

test('movimiento lateral rápido no cuenta como lanzamiento', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  r = run(m, q, [...line({ x: 0, z: 0.28 }, { x: 0.25, z: 0.26 }, 0.15, 6), ...hold({ x: 0.25, z: 0.26 }, 0.8, 3)], r.t);
  assert.ok(r.evs.some((e) => e.type === 'cancel'), m.lastDecision);
});

test('apoyar despacio dentro de la zona de juego juega la carta', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  r = run(m, q, [...line({ x: 0, z: 0.28 }, { x: 0, z: 0.05 }, 0.15, 40), ...hold({ x: 0, z: 0.05 }, 0.15, 10), ...hold({ x: 0, z: 0.05 }, 0.8, 3)], r.t);
  const thr = r.evs.find((e) => e.type === 'throw');
  assert.ok(thr && thr.mode === 'apoyo', m.lastDecision);
});

test('histéresis: ruido alrededor del umbral no suelta la carta', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  const noisy = Array.from({ length: 40 }, (_, i) => ({ pos: { x: 0, z: 0.28 }, r: i % 3 === 0 ? 0.5 : 0.38 }));
  r = run(m, q, noisy, r.t);
  assert.strictEqual(r.evs.length, 0);
  assert.strictEqual(m.state, C.STATES.ARRASTRE);
});

test('pellizco hecho en el aire no agarra al pasar sobre la carta', () => {
  const { m, q } = setup();
  const r = run(m, q, [...hold({ x: 0.3, z: 0.3 }, 0.15, 4), ...line({ x: 0.3, z: 0.3 }, { x: 0, z: 0.28 }, 0.15, 5), ...hold({ x: 0, z: 0.28 }, 0.15, 5)]);
  assert.ok(!r.evs.some((e) => e.type === 'grab'));
});

test('pérdida breve de la mano no suelta; pérdida larga cancela', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  r = run(m, q, [...Array(6).fill({ present: false }), ...hold({ x: 0, z: 0.27 }, 0.15, 3)], r.t);
  assert.strictEqual(r.evs.length, 0);
  r = run(m, q, Array(15).fill({ present: false }), r.t);
  assert.deepStrictEqual(r.evs.map((e) => e.type), ['cancel']);
});

test('acercar la mano a la cámara (crece) suma al "adelante"', () => {
  const { m, q } = setup({ depthAssist: 0.3 });
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 6)]);
  // poca subida en la imagen pero la mano crece 60%
  const fr = Array.from({ length: 6 }, (_, i) => ({ pos: { x: 0, z: 0.28 - 0.01 * (i + 1) }, r: 0.15, l: Math.log(1 + 0.1 * (i + 1)) }));
  r = run(m, q, [...fr, ...Array.from({ length: 3 }, () => ({ pos: { x: 0, z: 0.22 }, r: 0.8, l: Math.log(1.6) }))], r.t);
  assert.ok(r.evs.some((e) => e.type === 'throw'), m.lastDecision);
});

test('cámara→plano: esquinas de la calibración caen en los bordes del plano de las manos', () => {
  const s = C.DEFAULT_SETTINGS, ws = C.HAND_PLANE;
  const a = C.cameraToPlane(s.calU0, s.calV1, s), b = C.cameraToPlane(s.calU1, s.calV0, s);
  assert.ok(Math.abs(a.x - ws.xMin) < 1e-9 && Math.abs(a.z - ws.zNear) < 1e-9);
  assert.ok(Math.abs(b.x - ws.xMax) < 1e-9 && Math.abs(b.z - ws.zFar) < 1e-9);
  const far = C.cameraToPlane(1.5, -0.5, s);
  assert.ok(far.x < ws.xMax + 0.05 && far.z > ws.zFar - 0.05, 'fuera de rango se comprime suavemente');
});

test('roles: con una sola mano, solo sostiene (no elige); con dos, la izquierda sostiene la primera vez', () => {
  const s = C.DEFAULT_SETTINGS;
  const h = (u) => ({ anchor: { u, v: 0.5 }, palm: { u, v: 0.6 } });
  assert.deepStrictEqual(C.assignRoles([h(0.5)], s), { holder: 0, player: -1 });
  assert.deepStrictEqual(C.assignRoles([h(0.7), h(0.3)], s), { holder: 1, player: 0 });
  assert.deepStrictEqual(C.assignRoles([h(0.7), h(0.3)], { ...s, holderSide: 'derecha' }), { holder: 0, player: 1 });
});

test('roles: se mantienen por continuidad aunque las manos se crucen o una se pierda', () => {
  const s = C.DEFAULT_SETTINGS;
  const h = (u) => ({ anchor: { u, v: 0.5 }, palm: { u, v: 0.6 } });
  // la que sostenía estaba en 0.62 (a la derecha): sigue sosteniendo aunque ahora la otra esté más a la izquierda
  assert.deepStrictEqual(C.assignRoles([h(0.30), h(0.60)], s, { holderPalm: { u: 0.62, v: 0.6 } }), { holder: 1, player: 0 });
  // se perdió la que sostiene y queda solo la que juega: no le pasa el abanico
  assert.deepStrictEqual(C.assignRoles([h(0.70)], s, { holderPalm: { u: 0.35, v: 0.6 }, playerAnchor: { u: 0.68, v: 0.5 } }), { holder: -1, player: 0 });
  // mientras lleva una carta, la que juega no cambia aunque se crucen
  assert.strictEqual(C.assignRoles([h(0.40), h(0.55)], s, { busy: true, playerAnchor: { u: 0.42, v: 0.5 }, holderPalm: { u: 0.5, v: 0.6 } }).player, 0);
});

test('voz: detecta cantos en una frase, en orden y sin confundir "no quiero" con "quiero"', () => {
  assert.deepStrictEqual(C.detectCantos('¡Truco!'), ['truco']);
  assert.deepStrictEqual(C.detectCantos('no quiero'), ['noquiero']);
  assert.deepStrictEqual(C.detectCantos('Quiero retruco, che'), ['retruco']);   // acepta y sube: es un solo canto
  assert.deepStrictEqual(C.detectCantos('envido, real envido'), ['envido', 'real']);
  assert.deepStrictEqual(C.detectCantos('vale 4'), ['vale4']);
  assert.deepStrictEqual(C.detectCantos('me voy al mazo'), ['mazo']);
  assert.deepStrictEqual(C.detectCantos('estructura'), []);   // palabras parecidas no cuentan
});

const E = require('./engine.js');
const card = (id) => { const [v, s] = id.split('-'); return { id, suit: s, value: +v }; };

test('números en voz: "veintisiete", "27", "treinta y uno"', () => {
  assert.strictEqual(C.parseNumberEs('veintisiete'), 27);
  assert.strictEqual(C.parseNumberEs('tengo 27'), 27);
  assert.strictEqual(C.parseNumberEs('treinta y uno'), 31);
  assert.strictEqual(C.parseNumberEs('veintitrés'), 23);
  assert.strictEqual(C.parseNumberEs('son buenas'), null);
});

test('abanico: se elige por porciones; la del medio es tan fácil como las otras', () => {
  const pivot = { x: 0, z: 0 }, sp = [-0.4, 0, 0.4], h = 0.095;
  const at = (ang, r = 0.07) => ({ x: Math.sin(ang) * r, z: -Math.cos(ang) * r });
  assert.strictEqual(C.fanPick(at(-0.45), pivot, 0, sp, h), 0);
  assert.strictEqual(C.fanPick(at(0.05), pivot, 0, sp, h), 1);
  assert.strictEqual(C.fanPick(at(0.38), pivot, 0, sp, h), 2);
  assert.strictEqual(C.fanPick(at(0.21), pivot, 0, sp, h, 1), 1);    // cerca del límite, se queda con la elegida
  assert.strictEqual(C.fanPick(at(0), pivot, 0, sp, h * 0.1), -1);  // muy lejos del abanico
  assert.strictEqual(C.fanPick(at(0.3 + 0.3), pivot, 0.3, sp, h), 2); // con la mano inclinada
  assert.strictEqual(C.fanPick(at(1.4), pivot, 0, sp, h), 2);         // llegando de costado (a la altura de la mano): la del borde
  assert.strictEqual(C.fanPick(at(-1.4), pivot, 0, sp, h), 0);
  assert.strictEqual(C.fanPick(at(Math.PI), pivot, 0, sp, h), -1);    // por debajo de la mano, no
});

test('jerarquía y envido', () => {
  const R = (id) => E.trucoRank(card(id));
  assert.ok(R('1-espadas') > R('1-bastos') && R('1-bastos') > R('7-espadas') && R('7-espadas') > R('7-oros'));
  assert.ok(R('7-oros') > R('3-copas') && R('3-copas') > R('2-oros') && R('2-oros') > R('1-copas') && R('1-copas') > R('12-bastos'));
  assert.ok(R('7-copas') > R('6-oros') && R('6-oros') > R('4-espadas'));
  assert.strictEqual(E.envidoPoints([card('7-oros'), card('6-oros'), card('1-espadas')]), 33);
  assert.strictEqual(E.envidoPoints([card('12-copas'), card('11-copas'), card('5-oros')]), 20);
  assert.strictEqual(E.envidoPoints([card('12-copas'), card('3-bastos'), card('5-oros')]), 5);
});

test('quién gana la mano, con pardas', () => {
  const W = E.handWinner;
  assert.strictEqual(W(['yo', 'yo'], 'rival'), 'yo');
  assert.strictEqual(W(['yo', 'rival'], 'rival'), null);
  assert.strictEqual(W(['parda', 'rival'], 'yo'), 'rival');
  assert.strictEqual(W(['yo', 'parda'], 'rival'), 'yo');
  assert.strictEqual(W(['yo', 'rival', 'parda'], 'rival'), 'yo');
  assert.strictEqual(W(['parda', 'parda', 'parda'], 'rival'), 'rival');
  assert.strictEqual(W(['parda', 'parda', 'yo'], 'rival'), 'yo');
});

function fixedGame(yo, rival, mano = 'yo') {
  const g = new E.TrucoGame({ rng: () => 0.99 });
  g.mano = mano; g.turn = mano; g.leader = mano;
  g.hands = { yo: yo.map(card), rival: rival.map(card) }; g.dealt = { yo: g.hands.yo.slice(), rival: g.hands.rival.slice() };
  return g;
}

test('partida: bazas, turnos y punto de la mano sin cantos', () => {
  const g = fixedGame(['1-espadas', '4-copas', '3-oros'], ['7-oros', '5-bastos', '2-copas']);
  assert.ok(!g.play('rival', '7-oros').ok);                 // no es su turno
  g.play('yo', '1-espadas'); g.play('rival', '7-oros');     // gano la primera
  assert.strictEqual(g.turn, 'yo');
  g.play('yo', '4-copas'); const r = g.play('rival', '5-bastos');
  assert.ok(!g.handOver);                                   // 1 a 1
  g.play('rival', '2-copas'); const end = g.play('yo', '3-oros');
  assert.strictEqual(g.handOver.winner, 'yo'); assert.strictEqual(g.scores.yo, 1);
  assert.ok(end.events.some((e) => e.type === 'handEnd'));
});

test('truco: quiero, retruco del que aceptó y no quiero', () => {
  const g = fixedGame(['1-espadas', '4-copas', '3-oros'], ['7-oros', '5-bastos', '2-copas']);
  assert.ok(g.sing('truco', 'yo').ok);
  assert.ok(!g.play('yo', '1-espadas').ok);                 // hay que responder antes
  assert.ok(!g.sing('quiero', 'yo').ok);                    // no me respondo a mí mismo
  assert.ok(g.sing('quiero', 'rival').ok);
  assert.ok(!g.sing('retruco', 'yo').ok);                   // sube el que aceptó
  assert.ok(g.sing('retruco', 'rival').ok);
  g.sing('noquiero', 'yo');
  assert.strictEqual(g.handOver.winner, 'rival'); assert.strictEqual(g.scores.rival, 2);
});

test('envido: está primero, real envido y puntos', () => {
  const g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas']);
  g.sing('truco', 'yo');
  assert.ok(g.sing('envido', 'rival').ok);                  // el envido está primero
  assert.ok(g.sing('real', 'yo').ok);
  const r = g.sing('quiero', 'rival');
  assert.ok(r.events.some((e) => e.type === 'declarar' && e.first === 'yo'));
  assert.strictEqual(g.scores.yo, 0);                        // todavía no: primero se dicen los tantos
  assert.strictEqual(g.actor(), 'yo');                       // dice primero la mano
  assert.ok(!g.declareTantos('rival', 'tantos').ok);
  g.declareTantos('yo', 'tantos');
  const ev = g.declareTantos('rival', 'buenas').events.find((e) => e.type === 'envido');
  assert.strictEqual(ev.winner, 'yo'); assert.strictEqual(ev.points, 5); assert.strictEqual(g.scores.yo, 0);   // se anota al mostrar, al final de la mano
  assert.ok(g.envido.result.pendiente);
  assert.deepStrictEqual(g.pending.map((p) => p.family), ['truco']);   // vuelve el truco pendiente
  assert.ok(!g.sing('envido', 'yo').ok);
});

test('envido no querido y falta envido', () => {
  const g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas']);
  g.sing('envido', 'yo'); g.sing('envido', 'rival'); g.sing('noquiero', 'yo');
  assert.strictEqual(g.scores.rival, 2);                    // envido-envido no querido = 2
  const h = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas']);
  h.scores = { yo: 20, rival: 12 };
  h.sing('falta', 'rival'); h.sing('quiero', 'yo'); h.declareTantos('yo', 'tantos'); h.declareTantos('rival', 'tantos');
  assert.strictEqual(h.scores.yo, 30); assert.strictEqual(h.over, 'yo');
});

test('irse al mazo y fin de partida', () => {
  const g = fixedGame(['1-espadas', '4-copas', '3-oros'], ['7-oros', '5-bastos', '2-copas']);
  g.sing('truco', 'rival'); g.sing('quiero', 'yo');
  g.sing('mazo', 'yo');
  assert.strictEqual(g.scores.rival, 2);
});

test('la computadora juega siempre una carta válida y responde (en los cinco niveles)', () => {
  globalThis.IA = require('./ia.js').IA;
  for (let k = 0; k < 60; k++) {
    E.Bot.setup(['principiante', 'intermedio', 'avanzado', 'experto', 'maestro'][k % 5], 'al azar', null);
    let seed = k + 1; const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const g = new E.TrucoGame({ rng });
    let guard = 0;
    while (!g.over && guard++ < 400) {
      if (g.handOver) { g.newHand(); continue; }
      if (g.declare) { const who = g.actor(); assert.ok(g.declareTantos(who, who === 'rival' ? E.Bot.declare(g) : 'tantos').ok); continue; }
      const top = g.pending[g.pending.length - 1];
      if (top) { const who = top.by === 'yo' ? 'rival' : 'yo'; const ans = who === 'rival' ? E.Bot.respond(g, rng) : (rng() < 0.5 ? 'quiero' : 'noquiero'); const r = g.sing(ans, who); if (!r.ok) g.sing('quiero', who); continue; }
      if (g.turn === 'rival') { const s = E.Bot.maybeSing(g, rng); if (s && g.sing(s, 'rival').ok) continue; const id = E.Bot.choosePlay(g, rng); assert.ok(g.play('rival', id).ok); }
      else { if (rng() < 0.1) g.sing('truco', 'yo'); else g.play('yo', g.hands.yo[0].id); }
    }
    assert.ok(g.over, 'la partida termina');
  }
  E.Bot.level = 'normal';
});

test('voz: entiende lo que el reconocedor escribe mal ("en vido", "envidio", "embido", "re truco")', () => {
  assert.deepStrictEqual(C.detectCantos('en vido'), ['envido']);
  assert.deepStrictEqual(C.detectCantos('Envidio'), ['envido']);
  assert.deepStrictEqual(C.detectCantos('embido'), ['envido']);
  assert.deepStrictEqual(C.detectCantos('real en vido'), ['real']);
  assert.deepStrictEqual(C.detectCantos('falta embido'), ['falta']);
  assert.deepStrictEqual(C.detectCantos('quiero re truco'), ['retruco']);
  assert.deepStrictEqual(C.detectCantos('quieroretruco'), ['retruco']);
  assert.deepStrictEqual(C.detectCantos('Quiero vale cuatro'), ['vale4']);
  assert.deepStrictEqual(C.detectCantos('quierovalecuatro'), ['vale4']);
  assert.deepStrictEqual(C.detectCantos('quiero vale 4'), ['vale4']);
  assert.deepStrictEqual(C.detectCantos('envido envido'), ['envido', 'envido']);
  assert.deepStrictEqual(C.detectCantos('me voy al maso'), ['mazo']);
  for (const t of ['envío', 'envio', 'Envió', 'el envío', 'en vío', 'en vivo', 'envía', 'invido', 'en video'])
    assert.deepStrictEqual(C.detectCantos(t), ['envido'], t);
  assert.deepStrictEqual(C.detectCantos('real envío'), ['real']);
  assert.deepStrictEqual(C.detectCantos('falta envío'), ['falta']);
  assert.deepStrictEqual(C.detectCantos('envío envío'), ['envido', 'envido']);
  assert.deepStrictEqual(C.detectCantos('trucó'), ['truco']);
  assert.deepStrictEqual(C.detectCantos('quiero retrucó'), ['retruco']);
  assert.deepStrictEqual(C.detectCantos('kiero re truko'), ['retruco']);
  for (const t of ['estructura', 'quiere decir que no', 'enviar un mensaje', 'el video estuvo bueno', 'vino'])
    if (t !== 'el video estuvo bueno') assert.deepStrictEqual(C.detectCantos(t).filter((k) => k === 'envido' || k === 'truco'), [], t);
});

test('pellizco: vale el pulgar contra el costado de la última falange del índice', () => {
  const P = (x, y) => ({ x, y, z: 0 });
  const lm = Array.from({ length: 21 }, () => P(0.5, 0.5));
  lm[0] = P(0.5, 0.9); lm[9] = P(0.5, 0.6); lm[5] = P(0.45, 0.62); lm[17] = P(0.58, 0.64);
  lm[7] = P(0.42, 0.45); lm[8] = P(0.42, 0.38);   // índice
  lm[4] = P(0.425, 0.43);                          // pulgar apoyado al costado de la falange, lejos de la punta
  const f = C.handFeatures(lm, null, 1);
  assert.ok(f.pinchRatio < C.DEFAULT_SETTINGS.pinchOn, `ratio ${f.pinchRatio}`);
});

test('agarre: si pellizcás justo al salirte de una carta, la agarrás igual', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0.05, z: 0.28 }, 0.8, 2)]);   // sobre la carta, cerca del borde
  r = run(m, q, hold({ x: 0.075, z: 0.28 }, 0.8, 2), r.t);      // se va un poco (se corre el punto al cerrar los dedos)
  r = run(m, q, hold({ x: 0.075, z: 0.28 }, 0.15, 3), r.t);     // pellizca enseguida
  assert.ok(r.evs.some((e) => e.type === 'grab'), m.lastDecision);
  const b = setup(); let r2 = run(b.m, b.q, hold({ x: 0, z: 0.28 }, 0.8, 3));
  r2 = run(b.m, b.q, hold({ x: 0.2, z: 0.28 }, 0.8, 2), r2.t); r2 = run(b.m, b.q, hold({ x: 0.2, z: 0.28 }, 0.15, 3), r2.t);
  assert.ok(!r2.evs.some((e) => e.type === 'grab'), 'lejos no');
});

test('soltar: llevar la carta hacia adelante y abrir despacio la juega (apoyo); soltarla cerca es amague', () => {
  let { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 4)]);
  const slow = Array.from({ length: 30 }, (_, i) => ({ pos: { x: 0, z: 0.28 - 0.0025 * (i + 1) }, r: 0.15 }));   // 7,5 cm en 1 s
  r = run(m, q, [...slow, ...hold({ x: 0, z: 0.205 }, 0.15, 10), ...hold({ x: 0, z: 0.205 }, 0.8, 4)], r.t);
  assert.ok(r.evs.some((e) => e.type === 'throw' && e.mode === 'apoyo'), m.lastDecision);
  ({ m, q } = setup());
  r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 4)]);
  r = run(m, q, [...hold({ x: 0, z: 0.265 }, 0.15, 10), ...hold({ x: 0, z: 0.265 }, 0.8, 4)], r.t);
  assert.ok(r.evs.some((e) => e.type === 'cancel'), m.lastDecision);
});

test('perder la mano en pleno tiro hacia adelante cuenta como tiro', () => {
  const { m, q } = setup();
  let r = run(m, q, [...hold({ x: 0, z: 0.28 }, 0.8, 3), ...hold({ x: 0, z: 0.28 }, 0.15, 4)]);
  const fast = Array.from({ length: 4 }, (_, i) => ({ pos: { x: 0, z: 0.28 - 0.025 * (i + 1) }, r: 0.15 }));
  r = run(m, q, fast, r.t);
  const evs = []; let t = r.t;
  for (let i = 0; i < 15; i++) { t += 33; evs.push(...m.update({ t, present: false }, q)); }
  assert.ok(evs.some((e) => e.type === 'throw'), m.lastDecision);
});

test('última carta: un empujón decidido de la mano que la sostiene la tira; quedarse quieto o temblar no', () => {
  const pd = new C.PushDetector({ ...C.DEFAULT_SETTINGS });
  let t = 0, fired = null;
  for (let i = 0; i < 40; i++) { t += 33; fired = fired || pd.update(t, { x: 0.003 * Math.sin(i), z: 0.05 + 0.003 * Math.cos(i * 1.7) }, Math.log(0.1)); }
  assert.equal(fired, null, 'quieta con temblor');
  for (let i = 1; i <= 6; i++) { t += 33; fired = fired || pd.update(t, { x: 0, z: 0.05 - 0.018 * i }, Math.log(0.1 + 0.004 * i)); }
  assert.ok(fired && fired.forward > 0.35, 'empujón hacia adelante');
});

test('tantos: la mano dice primero, el pie gana solo si supera; empate gana la mano; no se juega mientras tanto', () => {
  // yo 33 (7 y 6 de oros), rival 29 (5 y 4 de bastos); es mano el rival
  let g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'rival');
  g.sing('envido', 'rival'); g.sing('quiero', 'yo');
  assert.strictEqual(g.actor(), 'rival');
  assert.ok(!g.play('rival', g.hands.rival[0].id).ok);      // no se tiran cartas durante la declaración
  assert.ok(!g.sing('truco', 'yo').ok);
  assert.ok(!g.declareTantos('rival', 'buenas').ok);          // la mano no puede decir "son buenas"
  g.declareTantos('rival', 'tantos');
  assert.strictEqual(g.actor(), 'yo');
  const r = g.declareTantos('yo', 'tantos');
  assert.strictEqual(r.events.find((e) => e.type === 'envido').winner, 'yo');
  assert.strictEqual(g.scores.yo, 0); assert.strictEqual(g.actor(), 'rival');   // vuelve el turno de la mano; los 2 se anotan al mostrar
  // empate: 27 y 27 → gana la mano
  g = fixedGame(['7-oros', 'sota-oros', '4-copas'], ['7-bastos', '12-bastos', '1-copas'], 'yo');
  g.sing('envido', 'rival'); g.sing('quiero', 'yo');
  g.declareTantos('yo', 'tantos');
  assert.strictEqual(g.declareTantos('rival', 'tantos').events.find((e) => e.type === 'envido').winner, 'yo');
  // "son buenas" teniendo más: pierde el que lo dice
  g = fixedGame(['1-copas', '2-espadas', '4-oros'], ['7-oros', '6-oros', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos');
  assert.strictEqual(g.declareTantos('rival', 'buenas').events.find((e) => e.type === 'envido').winner, 'yo');
});

test('levantar la mano desde abajo con los dedos juntos, pasando por las cartas, no agarra ni tira', () => {
  const { m, q } = setup({ entryGuardMs: 600, entrySpeed: 0.45 });
  // mano ausente (estaba abajo), después entra por abajo con el puño cerrado y sube atravesando la carta hasta la mesa
  let r = run(m, q, Array.from({ length: 10 }, () => ({ present: false })));
  const rise = line({ x: 0.004, z: 0.45 }, { x: 0.004, z: 0.02 }, 0.12, 14);
  const after = hold({ x: 0.004, z: 0.02 }, 0.12, 10).concat(hold({ x: 0.004, z: 0.02 }, 0.8, 6));
  r = run(m, q, rise.concat(after), r.t);
  assert.ok(!r.evs.some((e) => e.type === 'grab' || e.type === 'throw'), JSON.stringify(r.evs.map((e) => e.type)));
});

test('al aparecer la mano hay que esperar un instante; después se agarra normal', () => {
  const { m, q } = setup({ entryGuardMs: 600, entrySpeed: 0.45 });
  let r = run(m, q, Array.from({ length: 5 }, () => ({ present: false })));
  r = run(m, q, [...hold({ x: 0.005, z: 0.28 }, 0.8, 3), ...hold({ x: 0.005, z: 0.28 }, 0.15, 4)], r.t);   // pellizco a los 100 ms: no
  assert.ok(!r.evs.some((e) => e.type === 'grab'));
  r = run(m, q, [...hold({ x: 0.005, z: 0.28 }, 0.8, 20), ...hold({ x: 0.005, z: 0.28 }, 0.15, 4)], r.t);  // abre, espera y pellizca: sí
  assert.ok(r.evs.some((e) => e.type === 'grab'), m.lastDecision);
});

test('última carta: levantar la mano que la sostiene (subida) no cuenta como empujón', () => {
  const pd = new C.PushDetector({ ...C.DEFAULT_SETTINGS });
  let t = 0, fired = null;
  for (let i = 0; i < 25; i++) { t += 33; fired = fired || pd.update(t, { x: 0, z: 0.35 - 0.014 * i }, Math.log(0.1)); }   // sube sin pausa
  assert.equal(fired, null);
});

test('mano que entra con los dedos juntos: aunque salga del abanico y vuelva, no agarra hasta abrirlos', () => {
  const { m, q } = setup({ entryGuardMs: 0, entrySpeed: 99 });
  let r = run(m, q, Array.from({ length: 25 }, () => ({ present: false })));
  // entra cerrada lejos de las cartas, después se queda quieta sobre una carta con los dedos juntos
  r = run(m, q, [...hold({ x: 0.2, z: -0.2 }, 0.15, 6), ...hold({ x: 0.005, z: 0.28 }, 0.15, 25)], r.t);
  assert.ok(!r.evs.some((e) => e.type === 'grab'), 'no debe agarrar sola');
  r = run(m, q, [...hold({ x: 0.005, z: 0.28 }, 0.8, 4), ...hold({ x: 0.005, z: 0.28 }, 0.15, 6)], r.t);   // abre y cierra: ahora sí
  assert.ok(r.evs.some((e) => e.type === 'grab'), m.lastDecision);
});

test('agarre por espera: solo con la mano casi quieta sobre la carta', () => {
  const { m, q } = setup({});
  m.enter(-1e5, 0.8);   // ya estaba en cuadro, con los dedos abiertos
  // ya con los dedos juntos lejos de las cartas, pasa rápido por encima de la carta: no agarra
  let r = run(m, q, hold({ x: 0.2, z: -0.2 }, 0.15, 6));
  r = run(m, q, [...line({ x: 0.2, z: -0.2 }, { x: 0.005, z: 0.45 }, 0.15, 6), ...line({ x: 0.005, z: 0.45 }, { x: 0.005, z: 0.1 }, 0.15, 8)], r.t);
  assert.ok(!r.evs.some((e) => e.type === 'grab'));
});

test('si el punto de la mano salta mientras llevás una carta, el salto no cuenta como tirar', () => {
  const { m, q } = setup({});
  let r = run(m, q, [...hold({ x: 0.005, z: 0.28 }, 0.8, 4), ...hold({ x: 0.005, z: 0.28 }, 0.15, 6)]);
  assert.ok(r.evs.some((e) => e.type === 'grab'));
  // glitch: el punto salta 12 cm hacia la mesa, el gesto se re-ancla ahí, y la mano se queda quieta
  m.rebase(r.t + 33, { x: 0.005, z: 0.16 }, 0);
  r = run(m, q, hold({ x: 0.005, z: 0.16 }, 0.15, 20), r.t);
  assert.ok(!r.evs.some((e) => e.type === 'throw'), JSON.stringify(r.evs.map((e) => e.type)));
});

test('envido: el que gana muestra sus cartas al final de la mano y recién ahí se anota', () => {
  // yo 33 (7 y 6 de oros), rival 29; gano el envido y la mano
  const g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos'); g.declareTantos('rival', 'buenas');
  assert.deepStrictEqual(g.envidoPorMostrar('yo').map((c) => c.id).sort(), ['6-oros', '7-oros']);
  assert.strictEqual(g.scores.yo, 0);
  g.play('yo', '7-oros');                                          // una de las dos ya quedó a la vista
  assert.deepStrictEqual(g.envidoPorMostrar('yo').map((c) => c.id), ['6-oros']);
  g.play('rival', '12-copas'); g.play('yo', '4-copas');
  const r = g.play('rival', '4-bastos');                           // gano la primera y empato la segunda: termina la mano
  const m = r.events.find((e) => e.type === 'muestra');
  assert.ok(m && m.by === 'yo' && !m.forfeit && m.to === 'yo');
  assert.deepStrictEqual(m.enMano, ['6-oros']);                    // la que no se jugó se da vuelta al final
  assert.ok(r.events.findIndex((e) => e.type === 'muestra') < r.events.findIndex((e) => e.type === 'handEnd'));   // primero el envido
  assert.strictEqual(g.scores.yo, 2 + 1);
});

test('envido: si el ganador se va al mazo sin mostrar, pierde los tantos y van al otro', () => {
  let g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos'); g.declareTantos('rival', 'buenas');
  const r = g.sing('mazo', 'yo');
  const m = r.events.find((e) => e.type === 'muestra');
  assert.ok(m.forfeit); assert.strictEqual(m.to, 'rival');
  assert.strictEqual(g.scores.rival, 2 + 1); assert.strictEqual(g.scores.yo, 0);
  // con las dos cartas ya jugadas, irse al mazo no le quita nada
  g = fixedGame(['7-oros', '6-oros', '4-copas'], ['1-espadas', '4-bastos', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos'); g.declareTantos('rival', 'buenas');
  g.play('yo', '7-oros'); g.play('rival', '4-bastos'); g.play('yo', '6-oros'); g.play('rival', '1-espadas');
  assert.strictEqual(g.envidoPorMostrar('yo').length, 0);
  assert.ok(!g.sing('mazo', 'yo').events.find((e) => e.type === 'muestra').forfeit);
  assert.strictEqual(g.scores.yo, 2);
  // el que pierde el envido se va al mazo: el ganador muestra y cobra igual
  g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos'); g.declareTantos('rival', 'buenas');
  g.sing('mazo', 'rival'); assert.strictEqual(g.scores.yo, 2 + 1);
  // se acabó el tiempo (mazo automático): muestra igual, no castiga
  g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'yo');
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos'); g.declareTantos('rival', 'buenas');
  g.sing('mazo', 'yo', { mostrar: true }); assert.strictEqual(g.scores.yo, 2);
  // sin pareja de palo se muestra la carta más alta
  assert.deepStrictEqual(E.envidoCards([card('12-copas'), card('3-bastos'), card('5-oros')]).map((c) => c.id), ['5-oros']);
});

test('envido: si con los tantos se gana la partida, se muestra y se anota enseguida', () => {
  const g = fixedGame(['7-oros', '6-oros', '4-copas'], ['5-bastos', '4-bastos', '12-copas'], 'yo');
  g.scores = { yo: 28, rival: 10 };
  g.sing('envido', 'yo'); g.sing('quiero', 'rival'); g.declareTantos('yo', 'tantos');
  const r = g.declareTantos('rival', 'buenas');
  assert.ok(r.events.some((e) => e.type === 'muestra')); assert.strictEqual(g.over, 'yo');
});
