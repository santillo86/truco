/* ==========================================================================
   MULTIJUGADOR · dos navegadores conectados directo (WebRTC con PeerJS)
   El que crea la sala ("anfitrión") arbitra la partida con el mismo motor de siempre.
   Al invitado le llega solo lo que le corresponde ver: sus cartas y lo que está a la vista.
   ========================================================================== */
// una función que se ejecuta una sola vez: cuando la llaman o, si nadie la llama, a los ms indicados
const once = (fn, ms) => { let done = false; const run = () => { if (done) return; done = true; fn(); }; if (ms) setTimeout(run, ms); return run; };
setInterval(() => Net.heartbeat(), 1500);
const sw = (p) => (p === 'yo' ? 'rival' : p === 'rival' ? 'yo' : p);
const swapPair = (o) => (o ? { yo: o.rival, rival: o.yo } : o);
const swapKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [sw(k), v]));

const Net = {
  role: null, peer: null, conn: null, bc: null, room: null, connected: false, started: false,
  outbox: [], pendingPlay: null, pendingAt: 0, seq: 0, lastSeq: -1, remoteLm: null, remoteCards: 0, remoteHasVideo: false, lastLm: 0, mic: null, lost: false,
  remoteVideo: document.getElementById('remoteVideo'),
  PREFIX: 'truco-gestual-sala-',
  newCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)]; return s; },
  link(code) {
    const u = new URL(location.href), q = new URLSearchParams(location.search); u.hash = ''; u.search = ''; u.searchParams.set('sala', code);
    for (const k of ['transport', 'peerhost', 'peerport', 'peersecure']) if (q.get(k)) u.searchParams.set(k, q.get(k));   // opciones de prueba
    return u.toString();
  },
  // para probar en una sola computadora sin internet: dos pestañas con ?transport=bc
  useBC() { return new URLSearchParams(location.search).get('transport') === 'bc'; },
  PEERJS_URL: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
  async lib() {
    if (this.Peer) return this.Peer;
    if (!window.peerjs) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = this.PEERJS_URL; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    return (this.Peer = window.peerjs.Peer);
  },
  // servidor de salas: el público y gratuito de PeerJS (o uno propio con ?peerhost=…&peerport=…)
  peerOpts() {
    const q = new URLSearchParams(location.search), host = q.get('peerhost');
    // STUN para encontrarse y TURN público de respaldo (Open Relay) para redes que no dejan conectar directo (datos del celular, oficinas)
    const ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' },
      { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }] };
    return host ? { host, port: +(q.get('peerport') || 9000), path: '/', secure: q.get('peersecure') === '1', debug: 1, config: ice } : { debug: 1, config: ice };
  },
  async getMic() {
    if (this.mic || !navigator.mediaDevices?.getUserMedia) return this.mic;
    try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { this.mic = null; }
    return this.mic;
  },
  localStream() {
    const tracks = [...(video.srcObject?.getVideoTracks?.() || []), ...(this.mic?.getAudioTracks?.() || [])];
    return tracks.length ? new MediaStream(tracks) : null;
  },
  hello() { return { t: 'hello', hasVideo: !!video.srcObject, opts: { target: settings.target, flor: settings.flor, turnSeconds: settings.turnSeconds } }; },

  /* ---- crear la sala ---- */
  async host() {
    this.role = 'host'; this.started = false; this.lost = false; Options.render();
    await this.getMic();
    const tryOpen = async (tries = 0) => {
      this.room = this.newCode(); Lobby.show(this.link(this.room));
      if (this.useBC()) { this.openBC(); Lobby.status('Esperando a tu amigo…'); return; }
      try { await this.lib(); } catch { Lobby.status('No se pudo cargar la conexión (¿sin internet?).', true); return; }
      this.peer = new this.Peer(this.PREFIX + this.room.toLowerCase(), this.peerOpts());
      this.peer.on('open', () => Lobby.status('Esperando a tu amigo…'));
      this.peer.on('connection', (c) => { if (this.conn && this.conn.open) { c.close(); return; } this.attach(c); });
      this.peer.on('call', (call) => { call.answer(this.localStream() || undefined); this.attachCall(call); });
      this.peer.on('error', (e) => {
        if (e.type === 'unavailable-id' && tries < 3) { this.peer.destroy(); tryOpen(tries + 1); }
        else this.fail(e);
      });
    };
    await tryOpen();
  },
  /* ---- unirse por el link ---- */
  async join(code) {
    this.role = 'guest'; this.room = code; this.started = false; this.lost = false; Options.render();
    await this.getMic();
    UI.hint('Conectando con tu amigo…', 6000);
    if (this.useBC()) { this.openBC(); this.connected = true; this.send(this.hello()); return; }
    try { await this.lib(); } catch { this.fail({ type: 'network' }); return; }
    this.peer = new this.Peer(undefined, this.peerOpts());
    this.peer.on('open', () => this.attach(this.peer.connect(this.PREFIX + code.toLowerCase(), { reliable: true, serialization: 'json' })));
    this.peer.on('call', (call) => { call.answer(this.localStream() || undefined); this.attachCall(call); });
    this.peer.on('error', (e) => this.fail(e));
  },
  openBC() { this.bc = new BroadcastChannel('truco-' + this.room); this.bc.onmessage = (e) => this.onData(e.data); },
  attach(c) {
    this.conn = c;
    c.on('open', () => { this.connected = true; this.send(this.hello()); });
    c.on('data', (d) => this.onData(d));
    c.on('close', () => this.onLost());
    c.on('error', () => this.onLost());
  },
  attachCall(call) {
    this.call = call;
    call.on('stream', (s) => { this.remoteVideo.srcObject = s; this.remoteVideo.muted = false; this.remoteVideo.play().catch(() => {}); });
  },
  send(m) {
    if (!this.role) return;
    try { if (this.bc) this.bc.postMessage(m); else if (this.conn?.open) this.conn.send(m); } catch (e) { console.warn('envío', e); }
  },
  act(m) { this.send({ t: 'act', ...m }); },
  reject(m, reason) { this.send({ t: 'reject', a: m.a, id: m.id, reason }); this.flush(); },
  queue(events) { if (this.role === 'host') this.outbox.push(...events); },
  flush() { if (this.role !== 'host' || !this.started) return; const ev = this.outbox.map((e) => this.swapEvent(e)); this.outbox = []; this.send({ t: 'state', seq: ++this.seq, s: this.viewFor(), ev }); },
  sendDeal() { if (this.role !== 'host' || !this.started) return; this.outbox = []; this.send({ t: 'deal', seq: ++this.seq, s: this.viewFor() }); },
  // cada 1,5 s el anfitrión repite el estado: si algún mensaje se demoró o se perdió, el invitado se corrige solo
  heartbeat() { if (this.role === 'host' && this.started && this.connected && !this.outbox.length) this.send({ t: 'sync', seq: this.seq, s: this.viewFor() }); },

  /* ---- lo que ve el invitado: todo dado vuelta (su "yo" es nuestro "rival") y sin nuestras cartas ---- */
  viewFor() {
    const g = game, d = g.declare, r = g.envido.result;
    return {
      target: g.target, flor: g.flor, handNo: g.handNo, scores: swapPair(g.scores), over: sw(g.over), mano: sw(g.mano), turn: sw(g.turn), leader: sw(g.leader),
      hands: { yo: g.hands.rival, rival: g.hands.yo.map((_, i) => ({ id: `oculta-${i}`, suit: '', value: 0 })) },
      dealt: { yo: g.dealt.rival, rival: [] },
      current: swapPair(g.current), bazas: g.bazas.map((b) => ({ yo: b.rival, rival: b.yo, winner: sw(b.winner) })),
      truco: { ...g.truco, by: sw(g.truco.by) },
      envido: { ...g.envido, result: r ? { winner: sw(r.winner), points: r.points, refused: r.refused, said: swapKeys(r.said), pendiente: !!r.pendiente } : null },
      muestra: g.muestra ? { by: sw(g.muestra.by), need: g.muestra.by === 'rival' ? g.muestra.need : [], shown: g.muestra.shown } : null,   // qué cartas faltan, solo si las muestra él
      flored: swapPair(g.flored), pending: g.pending.map((p) => ({ ...p, by: sw(p.by) })),
      handOver: g.handOver ? { ...g.handOver, winner: sw(g.handOver.winner) } : null,
      declare: d ? { order: d.order.map(sw), step: d.step, said: swapKeys(d.said), pts: { yo: d.pts.rival }, points: d.points } : null,
      log: [],
    };
  },
  swapEvent(e) {
    const o = { ...e };
    for (const k of ['by', 'winner', 'first', 'to']) if (k in o) o[k] = sw(o[k]);
    if (o.type === 'envido') { delete o.pts; o.said = swapKeys(e.said); }
    return o;
  },

  /* ---- mensajes ---- */
  onData(m) {
    if (!m || !m.t) return;
    switch (m.t) {
      case 'hello':
        this.remoteHasVideo = m.hasVideo; this.connected = true;
        if (this.role === 'guest') {
          Object.assign(settings, { target: m.opts.target, flor: m.opts.flor, turnSeconds: m.opts.turnSeconds });   // las reglas las pone el que invita
        } else if (!this.started) {
          this.send(this.hello());
          Lobby.hide(); this.started = true;
          // el video: llama el que tiene cámara (si los dos, el anfitrión)
          if (!this.bc) { const st = this.localStream(); if (st) this.attachCall(this.peer.call(this.conn.peer, st)); else if (m.hasVideo) this.send({ t: 'callMe' }); }
          UI.hint('¡Se conectó tu amigo!', 2400); Director.start();
        }
        break;
      case 'callMe': { const st = this.localStream(); if (st && this.peer && this.conn) this.attachCall(this.peer.call(this.conn.peer, st)); break; }
      case 'newGame': Anotador.reset(); $('final').classList.remove('show'); History.startGame(); Director.overShown = null; break;
      case 'deal': if (m.seq <= this.lastSeq) break; this.lastSeq = m.seq; this.started = true; this.onDeal(m); break;
      case 'state': if (m.seq <= this.lastSeq) break; this.lastSeq = m.seq; this.started = true; this.onState(m); break;
      case 'sync': if (m.seq < this.lastSeq || !this.started) break; this.lastSeq = m.seq; this.applyState(m.s); renderCantos(); renderTantos(); Turn.sync(); break;
      case 'resync': if (this.role === 'host') this.flush(); break;
      case 'act': if (this.role === 'host') Director.remoteAct(m); break;
      case 'reject':
        UI.hint(m.reason || 'No se pudo', 2400);
        if (m.a === 'play' && this.pendingPlay) { const c = card(this.pendingPlay); if (c) { c.mode = rig.fan.visible ? 'mano' : 'mesa'; c.anim = null; } this.pendingPlay = null; }
        break;
      case 'pause': Director.pause('rival', true); break;
      case 'resume': Director.resume(true); break;
      case 'lm': this.remoteLm = m.lm; this.remoteCards = m.n; break;
      case 'bye': this.onLost(); break;
    }
  },
  onDeal(m) {
    Object.assign(game, m.s); this.pendingPlay = null;
    clearTimeout(Director.nextTimer); machine.reset(); renderCantos(); Turn.reset(); Director.overShown = null;
    Shuffle.play(game.mano, () => {
      Rig.deal(game.hands.yo); renderCantos(); Turn.reset();
      UI.hint(game.mano === 'yo' ? 'Sos mano: empezás vos. Repartió tu amigo.' : 'Es mano tu amigo: empieza él. Repartiste vos.', 3000);
      setTimeout(() => Director.afterChange(), 1700);
    });
  },
  // aplica el estado y arregla lo que no coincida (una carta que quedó en la mesa pero sigue en tu mano)
  applyState(st) {
    Object.assign(game, st);
    const inHand = new Set(game.hands.yo.map((c) => c.id));
    for (const c of rig.cards) if (inHand.has(c.id) && (c.mode === 'jugada' || c.mode === 'vuelo') && c.id !== this.pendingPlay) { c.mode = rig.fan.visible ? 'mano' : 'mesa'; c.anim = null; c.scale = 1; }
    if (this.pendingPlay && !inHand.has(this.pendingPlay)) this.pendingPlay = null;
  },
  onState(m) {
    this.applyState(m.s);
    const rest = []; let anim = null;
    for (const ev of m.ev || []) {
      if (ev.type === 'mostro') {                                // cartas del tanto que se tiran a la mesa al terminar la mano
        if (ev.by === 'rival') { RivalCard.set(`Muestra ${cardName(ev.card)}`, true, 2600); Rig.throwRival(ev.card, ev.col); }
        else { const c = card(ev.card.id); if (c && ['mano', 'mesa', 'sostenida'].includes(c.mode)) Rig.throwMine(c.id, { x: 0, z: -0.5 }, 'apoyo', ev.col); }
      } else if (ev.type === 'played') {
        if (ev.by === 'rival') anim = ev;
        else {                                                   // la mía: ya la tiré (o la tiró el tiempo)
          if (this.pendingPlay === ev.card.id) this.pendingPlay = null;
          const c = card(ev.card.id); if (c && ['mano', 'mesa', 'sostenida'].includes(c.mode)) Rig.throwMine(c.id, { x: 0, z: -0.5 }, 'apoyo', ev.col);
        }
      } else if (ev.type === 'canto') {
        if (ev.by === 'rival') {
          RivalCard.set(ev.kind === 'respuesta' ? ev.label : `¡${ev.label}!`, true, 3600); Voice.hearRemote([ev.key]); Banner.canto('rival', ev);
          ev.kind === 'respuesta' ? Sound.pick() : Sound.land(0.5);
          if (ev.kind === 'canto') UI.hint('Te toca responder: “quiero” o “no quiero”.', 3000);
        }
      } else rest.push(ev);
    }
    if (anim) {
      Director.rivalBusy = true; Turn.sync();
      RivalCard.set(`Jugó ${cardName(anim.card)}`, false); RivalCard.last = `Jugó ${cardName(anim.card)}`;
      Rig.throwRival(anim.card, anim.col, once(() => { Director.rivalBusy = false; Director.handle(rest); Director.afterChange(); }, 3000));
    } else { Director.handle(rest); Director.afterChange(); }
  },
  // la mano que sostiene las cartas, para dibujar los dorsos sobre el video del otro
  tick(now) {
    // si el anfitrión no confirmó tu carta en 4 s, se pide el estado de nuevo
    if (this.role === 'guest' && this.pendingPlay && performance.now() - this.pendingAt > 4000) { this.pendingAt = performance.now(); this.send({ t: 'resync' }); }
    if (!this.connected || now - this.lastLm < 70) return; this.lastLm = now;
    const lm = runtime.holderLm && performance.now() - (runtime.lastHolderWall || 0) < 400 ? runtime.holderLm.map((p) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3) })) : null;
    this.send({ t: 'lm', lm, n: rig.cards.filter((c) => c.mode === 'mano' || c.mode === 'mesa' || c.mode === 'sostenida').length });
  },
  onLost() {
    if (this.lost || !this.role) return; this.lost = true; this.connected = false;
    Director.pause('rival', true);
    $('pausaWho').innerHTML = 'Se cortó la conexión con tu amigo.';
    $('resumeBtn').textContent = this.role === 'host' ? 'Seguir contra la computadora' : 'Volver al inicio';
    $('resumeBtn').onclick = () => {
      if (this.role === 'host') { this.close(); $('resumeBtn').textContent = 'Reanudar'; $('resumeBtn').onclick = () => Director.resume(); Director.resume(true); Options.render(); }
      else location.href = location.pathname;
    };
  },
  fail(e) {
    const msg = { 'peer-unavailable': 'No se encontró esa sala: puede que tu amigo la haya cerrado.', network: 'No hay conexión con el servidor de salas. Revisá internet.',
      'browser-incompatible': 'Este navegador no permite jugar en línea. Probá con Chrome.' }[e?.type] || 'No se pudo conectar.';
    if (this.role === 'host' && !this.started) Lobby.status(msg, true); else { UI.hint(msg, 5000); if (this.started) this.onLost(); }
    console.warn('Net', e);
  },
  close() {
    try { this.send({ t: 'bye' }); } catch {}
    try { this.conn?.close(); this.peer?.destroy(); this.bc?.close(); } catch {}
    Object.assign(this, { role: null, peer: null, conn: null, bc: null, connected: false, started: false, remoteLm: null });
    this.remoteVideo.srcObject = null;
  },
};
window.addEventListener('beforeunload', () => { if (Net.role) Net.send({ t: 'bye' }); });

/* ---- Sala de espera del anfitrión ---- */
const Lobby = {
  show(link) { $('lobbyLink').value = link; $('lobbyStatus').className = 'lobby-status'; $('lobbyStatus').textContent = 'Preparando la sala…'; $('lobby').classList.add('show'); },
  status(t, err = false) { $('lobbyStatus').textContent = t; $('lobbyStatus').classList.toggle('err', err); },
  hide() { $('lobby').classList.remove('show'); },
};
$('lobbyCopy').onclick = async () => {
  const v = $('lobbyLink').value;
  try { await navigator.clipboard.writeText(v); $('lobbyCopy').textContent = '¡Copiado!'; } catch { $('lobbyLink').select(); document.execCommand?.('copy'); $('lobbyCopy').textContent = '¡Copiado!'; }
  setTimeout(() => ($('lobbyCopy').textContent = 'Copiar'), 1600);
};
$('lobbyCancel').onclick = () => { Net.close(); Lobby.hide(); UI.started = false; $('intro').classList.remove('hidden'); Options.render(); };

// Video del rival: en una partida con un amigo se ve su cámara (con sus cartas dibujadas en su mano)
let lastRemoteDraw = 0;
function drawRemote(now) {
  const friend = !!Net.role && !IS_PHONE;
  if (friend !== View.friend) { View.friend = friend; document.body.classList.toggle('netDesk', friend); View.layout(); }
  if (!Net.role) return false;
  if (now - lastRemoteDraw < 33) return true; lastRemoteDraw = now;
  const v = Net.remoteVideo;
  if (v.readyState >= 2 && v.videoWidth) drawRivalFrame(v, Net.remoteLm, v.videoWidth / v.videoHeight, Net.remoteCards);
  else if (!Net.drewWaiting) { drawRivalPlaceholder(); Net.drewWaiting = true; }
  return true;
}
