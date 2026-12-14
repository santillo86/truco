/* ==========================================================================
   NAIPES ESPAÑOLES — ilustraciones propias dibujadas en canvas
   Convenciones tradicionales: marco con "pintas" (oros sin corte, copas 1,
   espadas 2, bastos 3), índices en las esquinas, colores por palo.
   ========================================================================== */
const SUITS = {
  oros:    { name: 'oros',    pintas: 0, ink: '#b07a0c' },
  copas:   { name: 'copas',   pintas: 1, ink: '#b3262c' },
  espadas: { name: 'espadas', pintas: 2, ink: '#2456a6' },
  bastos:  { name: 'bastos',  pintas: 3, ink: '#2b7a3a' },
};
const OUTLINE = '#2a2118';
const CARD_PX = { w: 610, h: 950 };   // 10 px por mm

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function paperGrain(ctx, w, h, seed = 7, amount = 0.035) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const g = rnd() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${g},${g},${g},${amount * rnd()})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
}
function stroke(ctx, w = 4) { ctx.lineWidth = w; ctx.strokeStyle = OUTLINE; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }

// ---- Símbolos de los palos (centrados en 0,0; tamaño "s" = alto aproximado) ----
function drawOro(ctx, s) {
  const R = s / 2;
  const g = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#ffe58a'); g.addColorStop(0.55, '#f2bf2b'); g.addColorStop(1, '#c98a0b');
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill(); stroke(ctx, Math.max(2.5, s * 0.03));
  ctx.beginPath(); ctx.arc(0, 0, R * 0.82, 0, Math.PI * 2); stroke(ctx, Math.max(1.5, s * 0.016));
  // dentado del canto
  ctx.save(); ctx.strokeStyle = 'rgba(110,70,5,0.55)'; ctx.lineWidth = Math.max(1, s * 0.012);
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 0.84, Math.sin(a) * R * 0.84); ctx.lineTo(Math.cos(a) * R * 0.96, Math.sin(a) * R * 0.96); ctx.stroke(); }
  ctx.restore();
  // roseta central de ocho pétalos
  for (let i = 0; i < 8; i++) {
    ctx.save(); ctx.rotate((i / 8) * Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(R * 0.2, -R * 0.32, 0, -R * 0.62); ctx.quadraticCurveTo(-R * 0.2, -R * 0.32, 0, 0);
    ctx.fillStyle = i % 2 ? '#e0811d' : '#c9402a'; ctx.fill(); stroke(ctx, Math.max(1.2, s * 0.012));
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, R * 0.14, 0, Math.PI * 2); ctx.fillStyle = '#ffe27a'; ctx.fill(); stroke(ctx, Math.max(1.2, s * 0.012));
}
function drawCopa(ctx, s) {
  const w = s * 0.62, lw = Math.max(2, s * 0.026);
  const gold = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  gold.addColorStop(0, '#c98a0b'); gold.addColorStop(0.35, '#ffe07a'); gold.addColorStop(1, '#c48207');
  // pie
  ctx.beginPath(); ctx.moveTo(-w * 0.42, s * 0.5); ctx.quadraticCurveTo(-w * 0.3, s * 0.34, -w * 0.08, s * 0.3);
  ctx.lineTo(w * 0.08, s * 0.3); ctx.quadraticCurveTo(w * 0.3, s * 0.34, w * 0.42, s * 0.5); ctx.closePath();
  ctx.fillStyle = gold; ctx.fill(); stroke(ctx, lw);
  // tallo con nudo
  ctx.beginPath(); ctx.rect(-w * 0.07, s * 0.02, w * 0.14, s * 0.3); ctx.fillStyle = gold; ctx.fill(); stroke(ctx, lw);
  ctx.beginPath(); ctx.ellipse(0, s * 0.13, w * 0.17, s * 0.06, 0, 0, Math.PI * 2); ctx.fillStyle = '#c6312f'; ctx.fill(); stroke(ctx, lw);
  // cáliz
  ctx.beginPath(); ctx.moveTo(-w / 2, -s * 0.42);
  ctx.bezierCurveTo(-w * 0.5, -s * 0.08, -w * 0.25, s * 0.04, 0, s * 0.04);
  ctx.bezierCurveTo(w * 0.25, s * 0.04, w * 0.5, -s * 0.08, w / 2, -s * 0.42); ctx.closePath();
  const red = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  red.addColorStop(0, '#8f1a1f'); red.addColorStop(0.4, '#d8423c'); red.addColorStop(1, '#94191e');
  ctx.fillStyle = red; ctx.fill(); stroke(ctx, lw);
  // banda dorada
  ctx.save(); ctx.clip();
  ctx.fillStyle = gold; ctx.fillRect(-w, -s * 0.28, w * 2, s * 0.1);
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw * 0.6; ctx.strokeRect(-w, -s * 0.28, w * 2, s * 0.1);
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(-w / 2, -s * 0.42);
  ctx.bezierCurveTo(-w * 0.5, -s * 0.08, -w * 0.25, s * 0.04, 0, s * 0.04);
  ctx.bezierCurveTo(w * 0.25, s * 0.04, w * 0.5, -s * 0.08, w / 2, -s * 0.42); stroke(ctx, lw);
  // boca
  ctx.beginPath(); ctx.ellipse(0, -s * 0.42, w / 2, s * 0.06, 0, 0, Math.PI * 2); ctx.fillStyle = gold; ctx.fill(); stroke(ctx, lw);
  ctx.beginPath(); ctx.ellipse(0, -s * 0.42, w * 0.38, s * 0.035, 0, 0, Math.PI * 2); ctx.fillStyle = '#6e1216'; ctx.fill();
}
function drawEspada(ctx, s, guard = 1) {
  const lw = Math.max(2, s * 0.018), bw = s * 0.075;
  // hoja
  ctx.beginPath(); ctx.moveTo(-bw / 2, -s * 0.2); ctx.lineTo(-bw / 2, s * 0.38); ctx.lineTo(0, s * 0.5); ctx.lineTo(bw / 2, s * 0.38); ctx.lineTo(bw / 2, -s * 0.2); ctx.closePath();
  const steel = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
  steel.addColorStop(0, '#5b8fd6'); steel.addColorStop(0.45, '#d9ebff'); steel.addColorStop(0.55, '#9cc3ef'); steel.addColorStop(1, '#2f63b5');
  ctx.fillStyle = steel; ctx.fill(); stroke(ctx, lw);
  ctx.beginPath(); ctx.moveTo(0, -s * 0.18); ctx.lineTo(0, s * 0.42); ctx.strokeStyle = 'rgba(30,60,120,0.6)'; ctx.lineWidth = lw * 0.6; ctx.stroke();
  // guarnición curva
  ctx.save(); ctx.scale(guard, 1);
  ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.17); ctx.quadraticCurveTo(-s * 0.1, -s * 0.24, 0, -s * 0.22); ctx.quadraticCurveTo(s * 0.1, -s * 0.24, s * 0.2, -s * 0.17);
  ctx.quadraticCurveTo(s * 0.1, -s * 0.18, 0, -s * 0.16); ctx.quadraticCurveTo(-s * 0.1, -s * 0.18, -s * 0.2, -s * 0.17); ctx.closePath();
  ctx.fillStyle = '#e8b52a'; ctx.fill(); stroke(ctx, lw);
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * s * 0.205, -s * 0.17, s * 0.022, 0, Math.PI * 2); ctx.fillStyle = '#e8b52a'; ctx.fill(); stroke(ctx, lw * 0.8); }
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, -s * 0.2, s * 0.025, 0, Math.PI * 2); ctx.fillStyle = '#c6312f'; ctx.fill(); stroke(ctx, lw * 0.8);
  // empuñadura
  ctx.beginPath(); roundRectPath(ctx, -s * 0.03, -s * 0.42, s * 0.06, s * 0.2, s * 0.02); ctx.fillStyle = '#2456a6'; ctx.fill(); stroke(ctx, lw);
  ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = lw * 0.5;
  for (let i = 0; i < 5; i++) { const y = -s * 0.4 + i * s * 0.037; ctx.beginPath(); ctx.moveTo(-s * 0.028, y); ctx.lineTo(s * 0.028, y + s * 0.02); ctx.stroke(); }
  ctx.restore();
  // pomo
  ctx.beginPath(); ctx.arc(0, -s * 0.45, s * 0.04, 0, Math.PI * 2); ctx.fillStyle = '#e8b52a'; ctx.fill(); stroke(ctx, lw);
}
function drawBasto(ctx, s) {
  const lw = Math.max(2, s * 0.018);
  // cuerpo: grueso arriba, se afina abajo
  ctx.beginPath();
  ctx.moveTo(-s * 0.035, s * 0.48);
  ctx.bezierCurveTo(-s * 0.05, s * 0.2, -s * 0.06, -s * 0.1, -s * 0.1, -s * 0.36);
  ctx.bezierCurveTo(-s * 0.12, -s * 0.5, s * 0.12, -s * 0.52, s * 0.1, -s * 0.36);
  ctx.bezierCurveTo(s * 0.06, -s * 0.1, s * 0.05, s * 0.2, s * 0.035, s * 0.48);
  ctx.quadraticCurveTo(0, s * 0.51, -s * 0.035, s * 0.48); ctx.closePath();
  const g = ctx.createLinearGradient(-s * 0.1, 0, s * 0.1, 0);
  g.addColorStop(0, '#1f6a2e'); g.addColorStop(0.4, '#5fb35a'); g.addColorStop(1, '#1d5f2a');
  ctx.fillStyle = g; ctx.fill(); stroke(ctx, lw);
  // vetas
  ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(15,60,25,0.5)'; ctx.lineWidth = lw * 0.6;
  for (const x of [-0.03, 0.025]) { ctx.beginPath(); ctx.moveTo(x * s, -s * 0.42); ctx.quadraticCurveTo(x * s * 1.6, 0, x * s * 0.5, s * 0.48); ctx.stroke(); }
  ctx.restore();
  // nudos (muñones de ramas cortadas)
  const knots = [[-1, -0.24, 0.07], [1, -0.08, 0.06], [-1, 0.1, 0.05], [1, 0.27, 0.045]];
  for (const [side, y, r] of knots) {
    const x = side * (s * (0.075 - (y + 0.3) * 0.045));
    ctx.beginPath(); ctx.ellipse(x + side * s * r * 0.55, y * s, s * r * 0.6, s * r * 0.38, side * -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#c2552f'; ctx.fill(); stroke(ctx, lw * 0.8);
    ctx.beginPath(); ctx.ellipse(x + side * s * r * 0.75, y * s, s * r * 0.22, s * r * 0.15, side * -0.5, 0, Math.PI * 2); ctx.fillStyle = '#f2c35a'; ctx.fill();
  }
  // corte superior
  ctx.beginPath(); ctx.ellipse(0, -s * 0.44, s * 0.075, s * 0.03, 0, 0, Math.PI * 2); ctx.fillStyle = '#f2c35a'; ctx.fill(); stroke(ctx, lw * 0.8);
}
const SYMBOL_DRAW = { oros: drawOro, copas: drawCopa, espadas: drawEspada, bastos: drawBasto };

// ---- Distribución de los símbolos en el campo central (0..1) -------------------
function layoutRound(n) {
  const L = {
    1: [[0.5, 0.5]], 2: [[0.5, 0.27], [0.5, 0.73]], 3: [[0.5, 0.2], [0.5, 0.5], [0.5, 0.8]],
    4: [[0.3, 0.27], [0.7, 0.27], [0.3, 0.73], [0.7, 0.73]],
    5: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.5], [0.3, 0.8], [0.7, 0.8]],
    6: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
    7: [[0.3, 0.13], [0.7, 0.13], [0.5, 0.37], [0.3, 0.62], [0.7, 0.62], [0.3, 0.87], [0.7, 0.87]],
  }[n];
  const size = { 1: 0.72, 2: 0.52, 3: 0.44, 4: 0.44, 5: 0.4, 6: 0.4, 7: 0.34 }[n];
  return L.map(([x, y]) => ({ x, y, size, rot: 0 }));
}
function layoutLong(n) {
  if (n === 1) return [{ x: 0.5, y: 0.5, size: 0.86, rot: 0 }];
  if (n <= 3) {
    const xs = n === 2 ? [0.36, 0.64] : [0.27, 0.5, 0.73];
    return xs.map((x, i) => ({ x, y: 0.5, size: 0.8, rot: (i - (n - 1) / 2) * 0.12 }));
  }
  const top = Math.ceil(n / 2), bottom = n - top, out = [];
  const row = (k, y) => { for (let i = 0; i < k; i++) out.push({ x: k === 1 ? 0.5 : 0.16 + (0.68 * i) / (k - 1), y, size: 0.45, rot: (i - (k - 1) / 2) * 0.08 }); };
  row(top, 0.26); row(bottom, 0.74);
  return out;
}

function drawFigure(ctx, W, H, card, field) {
  // Figura simplificada (prototipo): arco con el símbolo del palo y el nombre.
  const names = { 10: 'SOTA', 11: 'CABALLO', 12: 'REY' };
  const fx = field.x + field.w * 0.12, fw = field.w * 0.76, fy = field.y + field.h * 0.05, fh = field.h * 0.9;
  ctx.beginPath(); ctx.moveTo(fx, fy + fh); ctx.lineTo(fx, fy + fw / 2); ctx.arc(fx + fw / 2, fy + fw / 2, fw / 2, Math.PI, 0); ctx.lineTo(fx + fw, fy + fh); ctx.closePath();
  ctx.fillStyle = '#f4ead2'; ctx.fill(); stroke(ctx, 4);
  const long = card.suit === 'espadas' || card.suit === 'bastos';
  ctx.save(); ctx.translate(fx + fw / 2, fy + fh * 0.44); SYMBOL_DRAW[card.suit](ctx, long ? fh * 0.62 : fw * 0.72); ctx.restore();
  ctx.fillStyle = SUITS[card.suit].ink; ctx.font = `600 ${Math.round(W * 0.06)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center'; ctx.fillText(names[card.value] || '', fx + fw / 2, fy + fh * 0.9);
}

function drawCardFace(canvas, card) {
  const W = canvas.width = CARD_PX.w, H = canvas.height = CARD_PX.h, ctx = canvas.getContext('2d');
  const suit = SUITS[card.suit];
  ctx.clearRect(0, 0, W, H);
  roundRectPath(ctx, 0, 0, W, H, 42); ctx.fillStyle = '#fbf8f0'; ctx.fill();
  ctx.save(); ctx.clip(); paperGrain(ctx, W, H, card.value * 31 + suit.pintas * 7);
  // marco interior con pintas
  const m = 46, fx = m, fy = m * 1.25, fw = W - m * 2, fh = H - m * 2.5;
  ctx.strokeStyle = '#3a3027'; ctx.lineWidth = 3; ctx.strokeRect(fx, fy, fw, fh);
  const gap = 34, cuts = suit.pintas;
  ctx.fillStyle = '#fbf8f0';
  for (let i = 0; i < cuts; i++) {
    const cx = fx + fw / 2 + (i - (cuts - 1) / 2) * gap * 1.7;
    ctx.fillRect(cx - gap / 2, fy - 4, gap, 8); ctx.fillRect(cx - gap / 2, fy + fh - 4, gap, 8);
  }
  // índices (arriba a la izquierda y abajo a la derecha, dentro del marco)
  const idx = String(card.value);
  ctx.fillStyle = suit.ink; ctx.font = `700 ${Math.round(W * 0.115)}px Georgia, "Times New Roman", serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(idx, fx + 46, fy + 78);
  ctx.save(); ctx.translate(fx + fw - 46, fy + fh - 78); ctx.rotate(Math.PI); ctx.fillText(idx, 0, 0); ctx.restore();
  // campo central
  const field = { x: fx + 70, y: fy + 60, w: fw - 140, h: fh - 120 };
  if (card.value >= 10) drawFigure(ctx, W, H, card, field);
  else {
    const long = card.suit === 'espadas' || card.suit === 'bastos';
    const items = long ? layoutLong(card.value) : layoutRound(card.value);
    const unit = long ? field.h : card.suit === 'copas' ? field.w * 1.2 : field.w;
    if (card.value === 1) drawAnchoOrnament(ctx, field, suit);
    for (const it of items) {
      ctx.save(); ctx.translate(field.x + field.w * it.x, field.y + field.h * it.y); ctx.rotate(it.rot);
      SYMBOL_DRAW[card.suit](ctx, unit * it.size, card.value >= 4 ? 0.62 : 1); ctx.restore();
    }
  }
  ctx.restore();
  // canto
  roundRectPath(ctx, 1.5, 1.5, W - 3, H - 3, 41); ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 3; ctx.stroke();
  return canvas;
}
function drawAnchoOrnament(ctx, field, suit) {
  // orla discreta detrás de los ases
  const cx = field.x + field.w / 2, cy = field.y + field.h / 2;
  ctx.save(); ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.ellipse(cx, cy, field.w * 0.47, field.h * 0.44, 0, 0, Math.PI * 2);
  ctx.strokeStyle = suit.ink; ctx.lineWidth = 2.5; ctx.setLineDash([2, 10]); ctx.stroke(); ctx.setLineDash([]);
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
    ctx.beginPath(); const x0 = cx + sx * field.w * 0.12, y0 = cy + sy * field.h * 0.4;
    ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0 + sx * 40, y0 - sy * 10, x0 + sx * 70, y0 - sy * 60, x0 + sx * 40, y0 - sy * 80);
    ctx.strokeStyle = suit.ink; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.restore();
}

function drawCardBack(canvas) {
  const W = canvas.width = CARD_PX.w, H = canvas.height = CARD_PX.h, ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  roundRectPath(ctx, 0, 0, W, H, 42); ctx.fillStyle = '#fbf8f0'; ctx.fill();
  ctx.save(); ctx.clip();
  const m = 34; roundRectPath(ctx, m, m, W - 2 * m, H - 2 * m, 16); ctx.fillStyle = '#8c1d24'; ctx.fill();
  ctx.save(); roundRectPath(ctx, m, m, W - 2 * m, H - 2 * m, 16); ctx.clip();
  ctx.strokeStyle = 'rgba(255,214,170,0.22)'; ctx.lineWidth = 2;
  for (let i = -H; i < W + H; i += 26) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, H); ctx.lineTo(i + H, 0); ctx.stroke();
  }
  ctx.restore();
  roundRectPath(ctx, m + 14, m + 14, W - 2 * m - 28, H - 2 * m - 28, 10); ctx.strokeStyle = 'rgba(243,214,150,0.7)'; ctx.lineWidth = 3; ctx.stroke();
  // medallón
  ctx.beginPath(); ctx.ellipse(W / 2, H / 2, W * 0.2, H * 0.15, 0, 0, Math.PI * 2); ctx.fillStyle = '#fbf3df'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = '#d9a640'; ctx.stroke();
  ctx.save(); ctx.translate(W / 2, H / 2);
  for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate((i * Math.PI) / 2 + Math.PI / 4); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(18, -30, 0, -70); ctx.quadraticCurveTo(-18, -30, 0, 0); ctx.fillStyle = i % 2 ? '#2456a6' : '#2b7a3a'; ctx.fill(); ctx.restore(); }
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fillStyle = '#e8b52a'; ctx.fill(); stroke(ctx, 3);
  ctx.restore();
  paperGrain(ctx, W, H, 99, 0.03);
  ctx.restore();
  return canvas;
}
