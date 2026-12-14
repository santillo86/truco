HAND = """
window.__mk = (u, v, pinch, roll=0, sc=1) => {
  // mano sintética: palma en (u, v) de la imagen espejada, dedos hacia arriba
  const X = (uu) => 1 - uu, lm = [];
  for (let i = 0; i < 21; i++) lm.push({x: X(u), y: v, z: 0});
  const s = 0.11*sc, q = sc;
  lm[0] = {x: X(u + Math.sin(roll)*0.0), y: v + s*0.9, z: 0};
  lm[5] = {x: X(u - 0.03*q), y: v - s*0.2, z: 0}; lm[9] = {x: X(u + Math.sin(roll)*s*0.3), y: v - s*0.25, z: 0};
  lm[13] = {x: X(u + 0.03*q), y: v - s*0.2, z: 0}; lm[17] = {x: X(u + 0.055*q), y: v - s*0.1, z: 0};
  const gap = pinch ? 0.006 : 0.07;
  lm[8] = {x: X(u - 0.02 - gap/2), y: v - s*0.75, z: 0}; lm[4] = {x: X(u - 0.02 + gap/2), y: v - s*0.75 + (pinch?0:0.02), z: 0};
  lm[6] = {x: X(u - 0.025), y: v - s*0.45, z: 0}; lm[7] = {x: X(u - 0.02 - gap/2), y: v - s*0.6, z: 0};
  lm[3] = lm[4]; return lm;
};
window.__feed = async (hands) => { window.__truco.Controller.onFrame({landmarks: hands}, performance.now(), 16/9); await new Promise(r => setTimeout(r, 33)); };
"""
HELP = """
window.__inv = (x, z) => { const s = window.__truco.settings, P = {xMin:-0.17,xMax:0.17,zNear:0.13,zFar:-0.10};
  return [s.calU0 + (x-P.xMin)/(P.xMax-P.xMin)*(s.calU1-s.calU0), s.calV0 + (z-P.zFar)/(P.zNear-P.zFar)*(s.calV1-s.calV0)]; };
window.__player = (x, z, pinch) => { const [u, v] = __inv(x, z); return __mk(u + 0.023, v + 0.064, pinch); };
window.__holder = () => __mk(0.40, 0.80, false, 0.1);
"""
