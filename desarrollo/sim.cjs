// Simulador sin interfaz: partidas completas entre IAs (node dev/sim.cjs <partidas> <puntos> <A> <B> [semilla])
// A y B: "nivel:personalidad", p. ej. "experto:calculador" o "maestro:al azar".
// Mide solo lo que realmente se juega: no inventa resultados.
const E = require('./engine.js'); Object.assign(globalThis, E);
const { IA } = require('./ia.js'); globalThis.IA = IA;
const { TrucoGame } = E;

function run(n, target, specA, specB, seed = 1) {
  let s = seed; const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const parse = (x) => { const [lv, ps] = x.split(':'); return { lv, ps: ps || 'al azar' }; };
  const A = parse(specA), B = parse(specB);
  const st = () => ({ partidas: 0, manosMano: 0, ganadasMano: 0, manosPie: 0, ganadasPie: 0, puntos: 0, manos: 0, envidos: 0, trucos: 0,
    faroles: 0, farolExito: 0, farolDescubierto: 0, farolCosto: 0, decisiones: 0, ms: 0, msMax: 0, ilegales: 0 });
  const S = { A: st(), B: st() }; let trabadas = 0; const MA = new IA.OpponentModel(), MB = new IA.OpponentModel();
  for (let k = 0; k < n; k++) {
    const g = new TrucoGame({ target, rng });
    // se alternan los lados para que nadie tenga ventaja de posición
    const sideOf = k % 2 ? { yo: 'A', rival: 'B' } : { yo: 'B', rival: 'A' };
    // cada uno aprende del otro y lo recuerda de partida en partida (como el perfil guardado en el navegador)
    const models = { yo: sideOf.yo === 'A' ? MA : MB, rival: sideOf.rival === 'A' ? MA : MB };
    const ag = { yo: IA.agentFor(sideOf.yo === 'A' ? A.lv : B.lv, sideOf.yo === 'A' ? A.ps : B.ps, models.yo, rng), rival: IA.agentFor(sideOf.rival === 'A' ? A.lv : B.lv, sideOf.rival === 'A' ? A.ps : B.ps, models.rival, rng) };
    let guard = 0, start = { ...g.scores }, bluffs = [];
    const decide = (who, f) => { const t0 = process.hrtime.bigint(); const r = f(); const ms = Number(process.hrtime.bigint() - t0) / 1e6; const X = S[sideOf[who]]; X.decisiones++; X.ms += ms; X.msMax = Math.max(X.msMax, ms); return r; };
    const endHand = () => {
      const h = g.handOver; if (!h || h.contada) return; h.contada = true;   // una sola vez por mano
      for (const p of ['yo', 'rival']) {
        const X = S[sideOf[p]]; X.manos++;
        if (g.mano === p) { X.manosMano++; if (h.winner === p) X.ganadasMano++; } else { X.manosPie++; if (h.winner === p) X.ganadasPie++; }
        X.puntos += g.scores[p] - start[p];
        // cada uno aprende del otro
        models[p].learn(g, OTHER[p], start);
      }
      for (const b of bluffs) {
        const X = S[sideOf[b.by]];
        if (b.folded) continue;
        X.farolDescubierto++;
        if (b.fam === 'truco' && h.winner !== b.by) X.farolCosto += h.points;
        if (b.fam === 'envido' && g.envido.result && g.envido.result.winner !== b.by) X.farolCosto += g.envido.result.points;
      }
      bluffs = [];
    };
    while (!g.over && guard++ < 3000) {
      if (g.muestra) g.muestraAuto();
      if (g.handOver) { endHand(); g.newHand(); start = { ...g.scores }; continue; }
      const who = g.actor(), v = IA.observe(g, who), a = ag[who];
      if (g.declare) { g.declareTantos(who, IA.declare(v)); continue; }
      const top = g.pending[g.pending.length - 1];
      if (top) {
        const ans = decide(who, () => IA.respond(v, a));
        const open = bluffs.find((b) => !b.answered && b.by !== who); if (open) { open.answered = true; open.folded = ans === 'noquiero'; if (open.folded) S[sideOf[open.by]].farolExito++; }
        const r = g.sing(ans, who); if (!r.ok) { S[sideOf[who]].ilegales++; g.sing('quiero', who); continue; }
        if (IA.last?.farol && CANTO_INFO[ans].family !== 'resp') { S[sideOf[who]].faroles++; bluffs.push({ by: who, fam: CANTO_INFO[ans].family }); }
        if (g.handOver) { g.muestraAuto(); endHand(); }
        continue;
      }
      const sng = decide(who, () => IA.onTurn(v, a));
      if (sng) {
        const r = g.sing(sng, who);
        if (r.ok) {
          const X = S[sideOf[who]]; if (CANTO_INFO[sng].family === 'envido') X.envidos++; else X.trucos++;
          if (IA.last?.farol) { X.faroles++; bluffs.push({ by: who, fam: CANTO_INFO[sng].family }); }
          continue;
        }
        S[sideOf[who]].ilegales++;
      }
      const id = decide(who, () => IA.play(IA.observe(g, who), a));
      if (!g.play(who, id).ok) { S[sideOf[who]].ilegales++; break; }
      if (g.handOver) { g.muestraAuto(); endHand(); }
    }
    if (!g.over) { trabadas++; continue; }
    S[sideOf[g.over]].partidas++;
  }
  const fmt = (X) => ({
    victorias: `${(X.partidas / n * 100).toFixed(1)}%`, ganaSiendoMano: `${(X.ganadasMano / Math.max(1, X.manosMano) * 100).toFixed(1)}%`, ganaSiendoPie: `${(X.ganadasPie / Math.max(1, X.manosPie) * 100).toFixed(1)}%`,
    puntosPorMano: +(X.puntos / Math.max(1, X.manos)).toFixed(3), envidosPorMano: +(X.envidos / Math.max(1, X.manos)).toFixed(3), trucosPorMano: +(X.trucos / Math.max(1, X.manos)).toFixed(3),
    faroles: X.faroles, farolesQueFuncionaron: `${(X.farolExito / Math.max(1, X.faroles) * 100).toFixed(1)}%`, costoPromedioFarolDescubierto: +(X.farolCosto / Math.max(1, X.farolDescubierto)).toFixed(2),
    msPorDecision: +(X.ms / Math.max(1, X.decisiones)).toFixed(2), msMax: +X.msMax.toFixed(1), decisiones: X.decisiones, ilegales: X.ilegales,
  });
  return { partidas: n, puntos: target, A: specA, B: specB, trabadas, resultadoA: fmt(S.A), resultadoB: fmt(S.B) };
}
if (require.main === module) {
  const [n = '100', t = '30', a = 'experto:calculador', b = 'avanzado:calculador', seed = '1'] = process.argv.slice(2);
  console.log(JSON.stringify(run(+n, +t, a, b, +seed), null, 1));
}
module.exports = { run };
