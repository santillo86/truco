/* ==========================================================================
   IA DEL TRUCO MANO A MANO
   Módulos: Tablas · observe (lo único que la compu puede saber) · ProbabilityEngine (manos posibles del
   rival con pesos bayesianos) · Solver (cómo jugar las cartas, por muestreo) · MatchEvaluator (chances de
   ganar el partido) · OpponentModel · Personalidades · Niveles · DecisionEngine · Diagnóstico.
   Regla de oro: la compu NUNCA mira tus cartas ocultas ni el mazo. Todo sale de observe().
   ========================================================================== */
if (typeof module !== 'undefined' && typeof makeDeck === 'undefined') Object.assign(globalThis, require('./engine.js'));   // en pruebas (node)
const IA = (() => {
  const DECK = makeDeck();
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const comb = (arr, k, start = 0, pre = [], out = []) => {
    if (pre.length === k) { out.push(pre); return out; }
    for (let i = start; i <= arr.length - (k - pre.length); i++) comb(arr, k, i + 1, pre.concat([arr[i]]), out);
    return out;
  };

  /* ---- Tablas generadas por código (se verifican en las pruebas) ---------------- */
  const ALL = comb(DECK, 3);                                         // 9.880 manos posibles
  const raw = (cs) => { const r = cs.map(trucoRank).sort((a, b) => b - a); return r[0] + (r[1] || 0) * 0.55 + (r[2] || 0) * 0.25; };
  const PCT = new Map();                                             // fuerza de una mano: percentil entre las 9.880
  {
    const rs = ALL.map(raw).sort((a, b) => a - b);
    for (let i = 0; i < rs.length;) { let j = i; while (j < rs.length && rs[j] === rs[i]) j++; PCT.set(rs[i], (i + (j - i) / 2) / rs.length); i = j; }
  }
  const pct = (cs) => PCT.get(raw(cs)) ?? 0.5;
  function tables() {
    const env = {}, n = ALL.length; let brava = 0, b3 = 0, b32 = 0;
    const B = new Set(['1-espadas', '1-bastos', '7-espadas', '7-oros']);
    for (const h of ALL) {
      const e = envidoPoints(h); env[e] = (env[e] || 0) + 1;
      const hb = h.some((c) => B.has(c.id)), h3 = h.some((c) => c.value === 3), h2 = h.some((c) => c.value === 2);
      if (hb) brava++; if (hb || h3) b3++; if (hb || h3 || h2) b32++;
    }
    return { combinaciones: n, envido: env, brava: brava / n, bravaO3: b3 / n, bravaO3o2: b32 / n };
  }

  /* ---- MatchEvaluator: probabilidad de ganar el partido según lo que le falta a cada uno ----
     Se calcula una sola vez con programación dinámica: en cada mano, uno de los dos suma 1 a 5 puntos. */
  const MAXN = 31, V = [];
  {
    const P = [[1, 0.42], [2, 0.3], [3, 0.16], [4, 0.08], [5, 0.04]];
    for (let a = 0; a <= MAXN; a++) { V[a] = new Float64Array(MAXN + 1); }
    for (let a = 0; a <= MAXN; a++) for (let b = 0; b <= MAXN; b++) {
      if (a === 0) { V[a][b] = 1; continue; } if (b === 0) { V[a][b] = 0; continue; }
      let v = 0; for (const [k, p] of P) v += p * (0.5 * V[Math.max(0, a - k)][b] + 0.5 * V[a][Math.max(0, b - k)]);
      V[a][b] = v;
    }
  }
  function equity(view, myGain, opGain, pointsOnly = false) {
    if (pointsOnly) return 0.5 + (myGain - opGain) / 60;           // nivel intermedio: solo cuenta puntos
    const a = Math.max(0, view.target - view.scores[view.me] - myGain), b = Math.max(0, view.target - view.scores[view.op] - opGain);
    if (a === 0) return 1; if (b === 0) return 0;
    return V[Math.min(a, MAXN)][Math.min(b, MAXN)];
  }

  /* ---- observe: lo que la compu sabe (información pública + sus cartas) ---------- */
  function observe(game, me) {
    const op = OTHER[me], mine = [], theirs = [];
    for (const b of game.bazas) { mine.push(b[me]); theirs.push(b[op]); }
    if (game.current[me]) mine.push(game.current[me]);
    if (game.current[op]) theirs.push(game.current[op]);
    const d = game.declare;
    return {
      me, op, hand: game.hands[me].slice(), dealt: game.dealt[me].slice(), myPlayed: mine, opPlayed: theirs,
      current: { [me]: game.current[me], [op]: game.current[op] }, bazas: game.bazas.map((b) => b.winner),
      opLeft: game.hands[op].length, mano: game.mano, turn: game.turn, scores: { ...game.scores }, target: game.target,
      truco: { ...game.truco }, envido: { chain: game.envido.chain.slice(), status: game.envido.status, closed: game.envido.closed, said: game.envido.result?.said || null },
      envidoOpen: game.envidoOpenFor(me), pending: game.pending.map((p) => ({ ...p })), log: game.log.map((l) => ({ ...l })),
      declare: d ? { order: d.order.slice(), step: d.step, said: { ...d.said }, myPts: d.pts[me], points: d.points } : null,
      flor: game.flor,
    };
  }

  /* ---- ProbabilityEngine: manos posibles del rival con sus pesos ----------------
     Se parte de todas las combinaciones compatibles (7.770 al empezar) y cada acción del rival cambia los pesos:
     lo comprobado (cartas jugadas, tantos dichos) descarta manos; lo psicológico (cantos, quieros) solo las pondera. */
  const IDX = new Map(DECK.map((c, i) => [c.id, i])), ALLI = ALL.map((h) => h.map((c) => IDX.get(c.id)));
  let ENV_ALL = null, PCT_ALL = null;
  function opponentHands(view, agent) {
    if (!ENV_ALL) { ENV_ALL = ALL.map(envidoPoints); PCT_ALL = ALL.map(pct); }
    const mine = new Uint8Array(40), theirs = new Uint8Array(40);
    for (const c of view.dealt) mine[IDX.get(c.id)] = 1;
    for (const c of view.opPlayed) theirs[IDX.get(c.id)] = 1;
    const np = view.opPlayed.length;
    const M = agent.model, L = agent.L, soft = L.bayes === 'soft';
    const said = view.envido.said?.[view.op] ?? view.declare?.said?.[view.op];
    const mySaid = view.envido.said?.[view.me] ?? view.declare?.said?.[view.me];
    const bE = M ? M.rate('envidoMentira') : 0.2, bT = M ? M.rate('trucoMentira') : 0.25;
    const accE = M ? M.rate('quiereEnvido') : 0.55, accT = M ? M.rate('quiereTruco') : 0.6;
    // contexto de cada canto del rival (a qué estaba contestando)
    const acts = []; let lastMine = null;
    for (const l of view.log) {
      const fam = CANTO_INFO[l.key]?.family;
      if (l.by === view.me) { if (fam === 'envido' || fam === 'truco') lastMine = { fam, key: l.key }; continue; }
      acts.push({ key: l.key, fam, answering: fam === 'resp' ? lastMine : null, raise: !!lastMine && lastMine.fam === fam });
      if (fam === 'resp') lastMine = null;
    }
    const out = []; let total = 0;
    for (let hi = 0; hi < ALLI.length; hi++) {
      const ix = ALLI[hi];
      if (mine[ix[0]] || mine[ix[1]] || mine[ix[2]]) continue;
      if (np && (theirs[ix[0]] + theirs[ix[1]] + theirs[ix[2]]) !== np) continue;   // tiene que incluir lo que ya jugó
      const h = ALL[hi], env = ENV_ALL[hi], extra = np ? h.filter((c) => !theirs[IDX.get(c.id)]) : h;
      if (typeof said === 'number' && env !== said) continue;                       // dijo sus tantos: comprobado
      if (said === 'buenas' && typeof mySaid === 'number' && env > mySaid) continue; // "son buenas": no me supera
      let w = 1;
      if (soft) {
        const s = PCT_ALL[hi];
        for (const a of acts) {
          if (a.fam === 'envido') w *= bE + (1 - bE) * sig((env - (a.key === 'falta' ? 30 : a.key === 'real' ? 28.5 : a.raise ? 28.5 : 26.5)) / 2.2);
          else if (a.fam === 'truco') w *= bT + (1 - bT) * sig((s - (0.55 + 0.1 * (CANTO_INFO[a.key].level - 1))) / 0.12);
          else if (a.fam === 'resp' && a.answering) {
            const yes = a.key === 'quiero';
            if (a.answering.fam === 'envido') { const q = sig((env - (25.5 - (accE - 0.55) * 6)) / 2.2); w *= yes ? 0.15 + 0.85 * q : 1 - 0.8 * q; }
            else { const q = sig((s - (0.45 - (accT - 0.6) * 0.5)) / 0.12); w *= yes ? 0.2 + 0.8 * q : 1 - 0.8 * q; }
          }
        }
        // no cantó envido pudiendo (ya tiró su primera carta sin cantar): menos probable que tenga mucho
        if (L.deep && view.envido.chain.length === 0 && view.opPlayed.length >= 1 && view.bazas.length <= 1) w *= 1 - 0.45 * sig((env - 28) / 1.8);
      }
      out.push({ h, rest: extra, env, w }); total += w;
    }
    return { hands: out, total };
  }
  // muestreo sistemático según los pesos
  function sample(post, n, rng) {
    const { hands, total } = post; if (!hands.length) return [];
    const res = [], step = total / n; let u = rng() * step, acc = 0, i = 0;
    for (let k = 0; k < n; k++) { const target = u + k * step; while (i < hands.length - 1 && acc + hands[i].w < target) { acc += hands[i].w; i++; } res.push(hands[i]); }
    return res;
  }

  /* ---- Solver: con cada muestra se juega el resto de la mano de la mejor manera para los dos ---- */
  function solve(st) {
    const hw = handWinner(st.res, st.mano); if (hw) return hw === st.me ? 1 : 0;
    if (st.res.length >= 3) return st.mano === st.me ? 1 : 0;
    const mover = st.cur.me && !st.cur.op ? 'op' : st.cur.op && !st.cur.me ? 'me' : st.leader === st.me ? 'me' : 'op';
    const hand = st.H[mover]; let best = mover === 'me' ? -1 : 2;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i], H = { ...st.H, [mover]: hand.filter((_, j) => j !== i) }, cur = { ...st.cur, [mover]: c };
      let v;
      if (cur.me && cur.op) {
        const a = trucoRank(cur.me), b = trucoRank(cur.op), w = a > b ? st.me : b > a ? st.op : 'parda';
        v = solve({ ...st, H, cur: { me: null, op: null }, res: st.res.concat([w]), leader: w === 'parda' ? st.leader : w });
      } else v = solve({ ...st, H, cur });
      if (mover === 'me' ? v > best : v < best) best = v;
      if ((mover === 'me' && best === 1) || (mover === 'op' && best === 0)) break;
    }
    return best;
  }
  function baseState(view, oppRest) {
    const curMe = view.current[view.me], curOp = view.current[view.op];
    return { me: view.me, op: view.op, mano: view.mano, res: view.bazas.slice(), cur: { me: curMe, op: curOp }, leader: curOp && !curMe ? view.op : curMe && !curOp ? view.me : view.turn,
      H: { me: view.hand.slice(), op: oppRest.slice() } };
  }
  // probabilidad de ganar la mano (con la mejor jugada) y valor de cada carta propia
  function evaluateCards(view, samples) {
    const vals = {}; for (const c of view.hand) vals[c.id] = 0;
    let rep = 0; const per = [];
    for (const s of samples) {
      const st = baseState(view, s.rest);
      const v0 = solve(st); rep += v0; per.push({ h: s.h, env: s.env, v: v0 });
      if (view.turn === view.me || (view.current[view.op] && !view.current[view.me]))
        for (const c of view.hand) {
          const H = { ...st.H, me: st.H.me.filter((x) => x !== c) }, cur = { ...st.cur, me: c };
          let v;
          if (cur.op) { const a = trucoRank(c), b = trucoRank(cur.op), w = a > b ? st.me : b > a ? st.op : 'parda'; v = solve({ ...st, H, cur: { me: null, op: null }, res: st.res.concat([w]), leader: w === 'parda' ? st.leader : w }); }
          else v = solve({ ...st, H, cur });
          vals[c.id] += v;
        }
    }
    const n = Math.max(1, samples.length);
    for (const k in vals) vals[k] /= n;
    return { rep: rep / n, vals, per };
  }
  function envidoWin(view, post) {
    const mine = envidoPoints(view.dealt), iAmMano = view.mano === view.me; let w = 0;
    for (const x of post.hands) if (mine > x.env || (mine === x.env && iAmMano)) w += x.w;
    return post.total ? w / post.total : 0.5;
  }

  /* ---- Personalidades y niveles -------------------------------------------------- */
  const PERS = {
    // todos los valores en "puntos": agr = gusto por la acción, bluff = gusto por mentir, risk = cuánto arriesga al querer,
    // counter = cuánto le quiere a un mentiroso, patience = esperar con buenas cartas, temp = cuánto mezcla decisiones parecidas
    conservador: { nombre: 'Conservador', agr: 0.02, bluff: 0.05, risk: -0.18, adapt: 0.4, counter: 0.2, patience: 0.75, temp: 0.06 },
    mentiroso: { nombre: 'Mentiroso', agr: 0.12, bluff: 0.45, risk: 0.04, adapt: 0.45, counter: 0.55, patience: 0.3, temp: 0.12 },
    calculador: { nombre: 'Calculador', agr: 0.05, bluff: 0.1, risk: 0, adapt: 0.7, counter: 0.4, patience: 0.5, temp: 0.03 },
    agresivo: { nombre: 'Agresivo', agr: 0.3, bluff: 0.25, risk: 0.2, adapt: 0.3, counter: 0.75, patience: 0.15, temp: 0.1 },
    impredecible: { nombre: 'Impredecible', agr: 0.1, bluff: 0.25, risk: 0.05, adapt: 0.3, counter: 0.5, patience: 0.5, temp: 0.35 },
    maestro: { nombre: 'Maestro adaptativo', agr: 0.05, bluff: 0.12, risk: 0, adapt: 1, counter: 0.6, patience: 0.5, temp: 0.04 },
  };
  const LEVELS = {
    // principiante: no condiciona (cree que el otro quiere con cualquier cosa), juega las cartas a ojo y se equivoca seguido
    principiante: { nombre: 'Principiante', samples: 12, bayes: 'hard', model: false, pointsOnly: true, mistakes: 0.2, naive: true },
    intermedio: { nombre: 'Intermedio', samples: 50, bayes: 'hard', model: false, pointsOnly: true, mistakes: 0.05 },
    avanzado: { nombre: 'Avanzado', samples: 120, bayes: 'soft', model: true, pointsOnly: false, mistakes: 0.015 },
    experto: { nombre: 'Experto', samples: 220, bayes: 'soft', model: true, pointsOnly: false, mistakes: 0, deep: true },
    maestro: { nombre: 'Maestro', samples: 300, bayes: 'soft', model: true, pointsOnly: false, mistakes: 0, deep: true, master: true },
  };
  const LEVEL_OF = { 'fácil': 'principiante', normal: 'avanzado', 'difícil': 'experto' };
  const levelOf = (x) => LEVELS[x] ? x : LEVEL_OF[x] || 'avanzado';
  function agentFor(level, persKey, model, rng = Math.random) {
    const lv = levelOf(level), pk = PERS[persKey] ? persKey : Object.keys(PERS)[Math.floor(rng() * 6)];
    return { level: lv, L: { ...LEVELS[lv] }, persKey: pk, P: { ...PERS[pk] }, model: LEVELS[lv].model ? model : null, rng };
  }
  // El maestro no suma "bonos" por lo que aprendió (eso ya entra en las probabilidades de rechazo y en los pesos
  // de tus manos posibles): lo que ajusta es cuánto mezcla. Con un rival que se repite, juega más fino; con uno
  // impredecible, mezcla más para no ser explotado. Nunca concluye nada con pocas manos.
  function adapt(agent) {
    const M = agent.model; if (!M || !agent.L.master) return agent.P;
    const n = M.n('manos'), k = Math.min(1, n / 40), P = { ...agent.P };
    const acc = M.rate('quiereTruco'), predictable = Math.abs(acc - 0.5) * 2;   // 0 = mitad y mitad, 1 = siempre lo mismo
    P.temp = Math.max(0.02, P.temp * (1 - 0.5 * k * predictable) + 0.02 * k * (1 - predictable));
    return P;
  }

  /* ---- Probabilidad de que el rival abandone ------------------------------------
     Cada mano posible del rival tiene una chance de no querer según sus tantos o su fuerza. La curva se calibra
     para que, en promedio sobre todas las manos, coincida con lo que el rival suele rechazar (OpponentModel). */
  const ENVS = ALL.map(envidoPoints), PCTS = ALL.map(pct), CAL = new Map();
  function center(kind, rate, scale) {
    const key = kind + Math.round(rate * 100); if (CAL.has(key)) return CAL.get(key);
    const xs = kind === 'e' ? ENVS : PCTS; let lo = kind === 'e' ? -20 : -2, hi = kind === 'e' ? 60 : 3;
    for (let it = 0; it < 40; it++) {
      const c = (lo + hi) / 2; let f = 0; for (let i = 0; i < xs.length; i += 4) f += 1 - sig((xs[i] - c) / scale); f /= Math.ceil(xs.length / 4);
      if (f > 1 - rate) hi = c; else lo = c;
    }
    const c = (lo + hi) / 2; CAL.set(key, c); return c;
  }
  // chance de que una mano concreta NO quiera
  function foldE(agent, env, chain) {
    const acc = agent.model ? agent.model.rate('quiereEnvido') : 0.55, steps = chain.length - 1 + (chain.includes('real') ? 1 : 0) + (chain.includes('falta') ? 2 : 0);
    return 1 - sig((env - center('e', acc, 2) - steps * 1.4) / 2);
  }
  function foldT(agent, strength, level) {
    const acc = agent.model ? agent.model.rate('quiereTruco') : 0.6;
    return 1 - sig((strength - center('t', acc, 0.09) - (level - 1) * 0.06) / 0.09);
  }
  // probabilidad de rechazo y de ganar si acepta (lo que importa: el que quiere suele tener algo)
  function envidoBet(view, post, agent, chain) {
    const mine = envidoPoints(view.dealt), mano = view.mano === view.me; let f = 0, accW = 0, win = 0;
    for (const x of post.hands) { const fo = foldE(agent, x.env, chain); f += x.w * fo; accW += x.w * (1 - fo); if (mine > x.env || (mine === x.env && mano)) win += x.w * (1 - fo); }
    if (agent.L.naive) return { f: post.total ? f / post.total : 0.4, p: envidoWin(view, post) };
    return { f: post.total ? f / post.total : 0.4, p: accW ? win / accW : 0.5 };
  }
  function trucoBet(cx, agent, level) {
    let f = 0, accW = 0, win = 0; const per = cx.ev.per || [];
    for (const x of per) { const fo = foldT(agent, pct(x.h), level); f += fo; accW += 1 - fo; win += (1 - fo) * x.v; }
    return { f: per.length ? f / per.length : 0.4, p: agent.L.naive || !accW ? cx.ev.rep : win / accW };
  }

  /* ---- Valores de las apuestas ---------------------------------------------------- */
  function faltaFor(view, winner) {   // a 30: si los dos están en malas, la falta gana el partido
    const w = winner === 'me' ? view.me : view.op, s = view.scores;
    if (view.target === 30 && s[view.me] < 15 && s[view.op] < 15) return view.target - s[w];
    return view.target - Math.max(s[view.me], s[view.op]);
  }
  const chainAcc = (view, ch, winner) => ch.reduce((a, k) => a + (k === 'falta' ? faltaFor(view, winner) : CANTO_INFO[k].pts), 0);
  const chainDecl = (view, ch, winner) => (ch.length === 1 ? 1 : chainAcc(view, ch.slice(0, -1), winner));
  function envidoRaises(ch) {
    const out = [];
    if (ch.includes('falta')) return out;
    if (ch.filter((k) => k === 'envido').length < 2 && !ch.includes('real')) out.push('envido');
    if (!ch.includes('real')) out.push('real');
    out.push('falta');
    return out;
  }

  /* ---- DecisionEngine ------------------------------------------------------------
     Cada opción se valora en chances de ganar el partido (o en puntos, en intermedio) y se pasa a "puntos
     equivalentes" para que la personalidad sume o reste en la misma escala. Entre opciones parecidas se mezcla. */
  function choose(agent, opts, unit) {
    const rng = agent.rng, L = agent.L;
    if (L.mistakes && rng() < L.mistakes) { const o = opts[Math.floor(rng() * opts.length)]; return { ...o, motivo: 'se equivoca (nivel principiante)', error: true }; }
    const t = Math.max(0.01, agent.P.temp), sc = opts.map((o) => o.score / unit), m = Math.max(...sc);
    const ws = sc.map((x) => Math.exp((x - m) / t)), sum = ws.reduce((x, y) => x + y, 0);
    let r = rng() * sum; for (let i = 0; i < opts.length; i++) { r -= ws[i]; if (r <= 0) return opts[i]; }
    return opts[opts.length - 1];
  }
  function context(view, agent) {
    const post = opponentHands(view, agent), n = agent.L.samples;
    const smp = n ? sample(post, n, agent.rng) : [];
    const ev = n ? evaluateCards(view, smp) : { rep: 0.5, vals: {}, per: [] };
    const po = agent.L.pointsOnly, eq = (mg, og) => equity(view, mg, og, po);
    const unit = Math.max(1e-4, (eq(1, 0) - eq(0, 1)) / 2);   // cuánto vale un punto en este tanteador
    return { post, ev, pEnv: envidoWin(view, post), P: adapt(agent), eq, unit };
  }
  const worth = (v) => (v.truco.status === 'quiero' ? v.truco.level + 1 : Math.max(1, v.truco.level));
  function record(agent, kind, cx, opts, pick, extra = {}) {
    const d = {
      tipo: kind, nivel: LEVELS[agent.level].nombre, personalidad: PERS[agent.persKey].nombre,
      pReparto: cx?.ev.rep, pEnvido: cx?.pEnv, combinaciones: cx ? cx.post.hands.length : null,
      opciones: opts.map((o) => ({ accion: o.a, valor: +(o.score / (extra.unit || cx?.unit || 1)).toFixed(3), ...(o.pFold != null ? { pRechazo: +o.pFold.toFixed(3) } : {}), ...(o.pWin != null ? { pGanaSiQuiere: +o.pWin.toFixed(3) } : {}) })),
      elegida: pick.a, motivo: pick.motivo || '', farol: !!pick.farol, riesgo: extra.riesgo ?? null, ...extra,
    };
    IA.last = d; IA.history.push(d); if (IA.history.length > 60) IA.history.shift();
    return d;
  }

  // Responder a un canto del rival
  function respond(view, agent) {
    const top = view.pending[view.pending.length - 1]; if (!top || top.by === view.me) return null;
    const cx = context(view, agent), P = cx.P, eq = cx.eq, u = cx.unit, opts = [], M = agent.model;
    if (top.family === 'envido') {
      const ch = view.envido.chain, pE = cx.pEnv;
      opts.push({ a: 'noquiero', score: eq(0, chainDecl(view, ch, 'op')), motivo: 'no me conviene el envido' });
      opts.push({ a: 'quiero', score: pE * eq(chainAcc(view, ch, 'me'), 0) + (1 - pE) * eq(0, chainAcc(view, ch, 'op')) + P.risk * u, pWin: pE, motivo: `gano el envido ${Math.round(pE * 100)}% de las veces` });
      for (const k of envidoRaises(ch)) {
        const c2 = ch.concat([k]), { f, p } = envidoBet(view, cx.post, agent, c2);
        const s = f * eq(chainDecl(view, c2, 'me'), 0) + (1 - f) * (p * eq(chainAcc(view, c2, 'me'), 0) + (1 - p) * eq(0, chainAcc(view, c2, 'op')));
        const farol = pE < 0.4;
        opts.push({ a: k, score: s + P.agr * u + (farol ? P.bluff * u : 0), pFold: f, pWin: p, farol, motivo: farol ? 'farol de envido: subo para que no quiera' : 'subo: tengo buen envido' });
      }
      const pick = choose(agent, opts, u); record(agent, 'responder envido', cx, opts, pick, { riesgo: +(1 - pE).toFixed(3) });
      return pick.a;
    }
    // truco: ¿primero el envido? (el envido está primero)
    if (view.envidoOpen && !view.envido.chain.length && view.truco.level === 1) {
      const pE = cx.pEnv, b = envidoBet(view, cx.post, agent, ['envido']);
      const sEnv = b.f * eq(1, 0) + (1 - b.f) * (b.p * eq(2, 0) + (1 - b.p) * eq(0, 2));
      if (sEnv - eq(0, 0) > 0.25 * u && agent.rng() < 0.9) { const pick = { a: pE > 0.85 && view.scores[view.me] + 3 < view.target ? 'real' : 'envido', score: sEnv, motivo: 'el envido está primero' }; record(agent, 'responder truco', cx, [pick], pick); return pick.a; }
    }
    const p = cx.ev.rep, L = view.truco.level, acc = L + 1, rej = L;   // aceptado vale L+1; rechazado, L
    const oppBluff = M ? M.rate('trucoMentira') : 0.25;
    opts.push({ a: 'noquiero', score: eq(0, rej), motivo: 'no me da para querer' });
    opts.push({ a: 'quiero', score: p * eq(acc, 0) + (1 - p) * eq(0, acc) + (P.risk + P.counter * (oppBluff - 0.25)) * u, pWin: p, motivo: `gano la mano ${Math.round(p * 100)}% de las veces` });
    if (L < 3) {
      const nx = ['retruco', 'vale4'][L - 1], { f, p: pa } = trucoBet(cx, agent, L + 1);
      const s = f * eq(acc, 0) + (1 - f) * (pa * eq(acc + 1, 0) + (1 - pa) * eq(0, acc + 1));
      const farol = p < 0.4;
      opts.push({ a: nx, score: s + P.agr * u + (farol ? P.bluff * u : 0), pFold: f, pWin: pa, farol, motivo: farol ? `farol: ${CANTO_INFO[nx].label.toLowerCase()} para intimidar` : `tengo con qué: ${CANTO_INFO[nx].label.toLowerCase()}` });
    }
    if (p < 0.04 && L >= 2) opts.push({ a: 'mazo', score: eq(0, rej) - 0.01 * u, motivo: 'no hay nada que hacer' });
    const pick = choose(agent, opts, u); record(agent, 'responder truco', cx, opts, pick, { riesgo: +(1 - p).toFixed(3) });
    return pick.a;
  }

  // En mi turno: ¿canto algo antes de tirar?
  function onTurn(view, agent) {
    if (view.pending.length) return null;
    const cx = context(view, agent), P = cx.P, eq = cx.eq, u = cx.unit, rng = agent.rng;
    const base = eq(0, 0);
    // envido (solo en la primera, antes de tirar)
    if (view.envidoOpen && !view.envido.chain.length) {
      const pE = cx.pEnv, opts = [{ a: null, score: base, motivo: 'me callo el envido' }];
      for (const k of ['envido', 'real', 'falta']) {
        const ch = [k], { f, p } = envidoBet(view, cx.post, agent, ch);
        const s = f * eq(1, 0) + (1 - f) * (p * eq(chainAcc(view, ch, 'me'), 0) + (1 - p) * eq(0, chainAcc(view, ch, 'op')));
        const farol = pE < 0.35;
        opts.push({ a: k, score: s + P.agr * u + (farol ? P.bluff * u : 0), pFold: f, pWin: p, farol, motivo: farol ? 'farol de envido' : `envido bueno (${envidoPoints(view.dealt)})` });
      }
      const pick = choose(agent, opts, u);
      if (pick.a) { record(agent, 'cantar envido', cx, opts, pick, { riesgo: +(1 - pE).toFixed(3) }); return pick.a; }
    }
    // truco o subida, si me toca
    const t = view.truco;
    if (t.level < 3 && t.by !== view.me && (t.level === 0 || t.status === 'quiero')) {
      const key = ['truco', 'retruco', 'vale4'][t.level], v0 = worth(view), p = cx.ev.rep, { f, p: pa } = trucoBet(cx, agent, t.level + 1);
      const silent = p * eq(v0, 0) + (1 - p) * eq(0, v0);
      const call = f * eq(v0, 0) + (1 - f) * (pa * eq(v0 + 1, 0) + (1 - pa) * eq(0, v0 + 1));
      const farol = p < 0.4;
      const opts = [{ a: null, score: silent, motivo: 'por ahora me callo' },
        { a: key, score: call + P.agr * u + (farol ? P.bluff * u : 0), pFold: f, pWin: pa, farol, motivo: farol ? `farol de ${CANTO_INFO[key].label.toLowerCase()}` : `gano ${Math.round(p * 100)}%: canto` }];
      // falsa debilidad: con una mano muy buena a veces no canta, para que cante el otro y subirle
      if (p > 0.8 && t.level === 0 && rng() < P.patience * 0.5) { opts[0].score += 0.6 * u; opts[0].motivo = 'falsa debilidad: espero que me cante'; }
      const pick = choose(agent, opts, u);
      record(agent, 'cantar truco', cx, opts, pick, { riesgo: +(1 - p).toFixed(3) });
      if (pick.a) return pick.a;
    }
    return null;
  }

  // Qué carta tirar
  function play(view, agent) {
    if (agent.L.naive) {   // a ojo: si puede ganar, con la más baja que alcanza; si sale, con la del medio; a veces con la más alta
      const h = view.hand.slice().sort((a, b) => trucoRank(a) - trucoRank(b)), opp = view.current[view.op];
      const c = opp ? h.find((x) => trucoRank(x) > trucoRank(opp)) || h[0] : agent.rng() < 0.4 ? h[h.length - 1] : h[Math.floor((h.length - 1) / 2)];
      record(agent, 'jugar carta', null, [{ a: c.id, score: 0 }], { a: c.id, motivo: 'juega a ojo' }); return c.id;
    }
    const cx = context(view, agent), vals = cx.ev.vals;
    // a igual chance, la más baja (ganar barato / guardar la fuerte); entre cartas parecidas, mezcla
    const opts = view.hand.map((c) => ({ a: c.id, score: (vals[c.id] ?? 0) - trucoRank(c) * 0.0015, motivo: '' }));
    const pick = choose({ ...agent, P: { ...cx.P, temp: 0.02 + cx.P.temp * 0.05 } }, opts, 1);
    const best = view.hand.slice().sort((a, b) => trucoRank(b) - trucoRank(a))[0], c = view.hand.find((x) => x.id === pick.a);
    pick.motivo = pick.motivo || (view.current[view.op] ? (trucoRank(c) > trucoRank(view.current[view.op]) ? 'gano con la menor que alcanza' : 'no conviene pelearla: la sacrifico')
      : c === best ? 'salgo fuerte' : 'guardo la fuerte');
    record(agent, 'jugar carta', cx, opts, pick, { riesgo: +(1 - cx.ev.rep).toFixed(3), unit: 1 });
    return pick.a;
  }

  // Tantos: nunca se inventan. El pie dice los suyos solo si gana; si no, "son buenas".
  function declare(view) {
    const d = view.declare; if (!d) return null;
    if (d.step === 0) return 'tantos';
    const said = d.said[d.order[0]];
    return typeof said === 'number' && d.myPts > said ? 'tantos' : 'buenas';
  }

  /* ---- OpponentModel: lo que aprende de cómo jugás --------------------------------
     Cuenta y estima con priors suaves (no saca conclusiones con pocas manos). */
  class OpponentModel {
    constructor(store = null) {
      this.store = store; this.c = null; this.load();
    }
    blank() { return { v: 2, manos: 0, comoMano: 0, comoPie: 0, cantaEnvido: 0, cantaReal: 0, cantaFalta: 0, cantaTruco: 0, cantaRetruco: 0, cantaVale4: 0,
      envidoRespuestas: 0, quiereEnvido: 0, trucoRespuestas: 0, quiereTruco: 0, presionRespuestas: 0, quierePresion: 0, mazo: 0,
      trucoVisto: 0, trucoMentira: 0, envidoVisto: 0, envidoMentira: 0, primeraFuerte: 0, primeras: 0,
      ganando: { manos: 0, cantos: 0 }, perdiendo: { manos: 0, cantos: 0 }, mano: { cantos: 0 }, pie: { cantos: 0 } }; }
    load() {
      let c = null;
      if (this.store) { try { c = JSON.parse(this.store.getItem('truco-perfil-v2')); } catch {} }
      this.c = c && c.v === 2 ? { ...this.blank(), ...c } : this.blank();
    }
    save() { if (this.store) { try { this.store.setItem('truco-perfil-v2', JSON.stringify(this.c)); } catch {} } }
    n(k) { return this.c[k] || 0; }
    // estimaciones suavizadas (prior de un jugador promedio)
    rate(k) {
      const c = this.c, R = {
        quiereTruco: [c.quiereTruco, c.trucoRespuestas, 0.6], quiereEnvido: [c.quiereEnvido, c.envidoRespuestas, 0.55],
        trucoMentira: [c.trucoMentira, c.trucoVisto, 0.25], envidoMentira: [c.envidoMentira, c.envidoVisto, 0.2],
        cantaTruco: [c.cantaTruco, c.manos, 0.3], cantaEnvido: [c.cantaEnvido, c.manos, 0.3], mazo: [c.mazo, c.manos, 0.05],
        primeraFuerte: [c.primeraFuerte, c.primeras, 0.4], quierePresion: [c.quierePresion, c.presionRespuestas, 0.45],
      }[k];
      if (!R) return 0.5;
      const [x, n, prior] = R, k0 = 8;   // 8 manos "imaginarias" de prior
      return (x + prior * k0) / (n + k0);
    }
    // se llama al terminar cada mano; who = el jugador observado ('yo' para vos)
    learn(game, who = 'yo', start = null) {
      const c = this.c, op = OTHER[who]; c.manos++;
      game.mano === who ? c.comoMano++ : c.comoPie++;
      const diff = start ? start[who] - start[op] : 0, mood = diff > 3 ? c.ganando : diff < -3 ? c.perdiendo : null;
      if (mood) mood.manos++;
      let last = null;
      for (const l of game.log) {
        const fam = CANTO_INFO[l.key]?.family;
        if (l.by !== who) { if (fam === 'envido' || fam === 'truco') last = l.key; continue; }
        if (l.key === 'envido') c.cantaEnvido++; if (l.key === 'real') c.cantaReal++; if (l.key === 'falta') c.cantaFalta++;
        if (l.key === 'truco') c.cantaTruco++; if (l.key === 'retruco') c.cantaRetruco++; if (l.key === 'vale4') c.cantaVale4++;
        if (l.key === 'mazo') c.mazo++;
        if (fam === 'envido' || fam === 'truco') { if (mood) mood.cantos++; (game.mano === who ? c.mano : c.pie).cantos++; }
        if (fam === 'resp' && last) {
          const isE = CANTO_INFO[last].family === 'envido', yes = l.key === 'quiero';
          if (isE) { c.envidoRespuestas++; if (yes) c.quiereEnvido++; }
          else { c.trucoRespuestas++; if (yes) c.quiereTruco++; if (last !== 'truco') { c.presionRespuestas++; if (yes) c.quierePresion++; } }
          last = null;
        }
        if ((fam === 'envido' || fam === 'truco') && last && CANTO_INFO[last].family === fam) { c.trucoRespuestas += fam === 'truco' ? 1 : 0; c.quiereTruco += fam === 'truco' ? 1 : 0; last = null; }
      }
      // faroles comprobados: solo con cartas que se vieron
      const shown = game.bazas.map((b) => b[who]);
      if (game.log.some((l) => l.by === who && CANTO_INFO[l.key]?.family === 'truco') && shown.length === 3) { c.trucoVisto++; if (Math.max(...shown.map(trucoRank)) < 9) c.trucoMentira++; }
      const said = game.envido.result?.said?.[who];
      if (game.log.some((l) => l.by === who && CANTO_INFO[l.key]?.family === 'envido') && typeof said === 'number') { c.envidoVisto++; if (said < 25) c.envidoMentira++; }
      if (game.bazas[0]) { c.primeras++; if (trucoRank(game.bazas[0][who]) >= 9) c.primeraFuerte++; }
      this.save();
    }
    resumen() {
      const c = this.c, p = (x) => `${Math.round(x * 100)}%`;
      return { manos: c.manos, cantaEnvido: p(this.rate('cantaEnvido')), cantaTruco: p(this.rate('cantaTruco')), quiereTruco: p(this.rate('quiereTruco')),
        quiereEnvido: p(this.rate('quiereEnvido')), mentiraTruco: p(this.rate('trucoMentira')), mentiraEnvido: p(this.rate('envidoMentira')),
        abandona: p(this.rate('mazo')), primeraFuerte: p(this.rate('primeraFuerte')), presion: p(this.rate('quierePresion')),
        cantosGanando: c.ganando.manos ? `${(c.ganando.cantos / c.ganando.manos).toFixed(2)} por mano` : '—', cantosPerdiendo: c.perdiendo.manos ? `${(c.perdiendo.cantos / c.perdiendo.manos).toFixed(2)} por mano` : '—' };
    }
  }

  return { observe, opponentHands, evaluateCards, envidoWin, respond, onTurn, play, declare, agentFor, levelOf, OpponentModel, tables, equity, pct, solve, PERS, LEVELS, ALL, last: null, history: [] };
})();
if (typeof module !== 'undefined') module.exports = { IA };
