// Small top-down course map drawn from park.json, for the Party lobby and pause.
const KIND = { flow: '#59eafa', rush: '#ffb347', secret: '#c58cff', entry: '#ffffff' };

export function drawCourse(cv, level, opt = {}) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  // holo grid
  c.strokeStyle = '#7ff6ff14'; c.lineWidth = 1;
  for (let x = 0; x < W; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = 0; y < H; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  if (!level?.edges?.length) {
    c.fillStyle = '#7ff6ff'; c.font = '700 54px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('∞', W / 2, H / 2 - 6);
    c.font = '700 12px system-ui'; c.fillStyle = '#b9cbe0'; c.fillText('NEW ZONES EVERY RUN', W / 2, H / 2 + 34);
    return;
  }
  const P = (p) => [p[0], -p[2] * 0.55 - p[1] * 0.45];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of level.edges) for (const p of e.points) { const [x, y] = P(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const pad = 14, sc = Math.min((W - pad * 2) / (x1 - x0 || 1), (H - pad * 2) / (y1 - y0 || 1));
  const ox = (W - (x1 - x0) * sc) / 2, oy = (H - (y1 - y0) * sc) / 2;
  const T = (p) => { const [x, y] = P(p); return [ox + (x - x0) * sc, oy + (y - y0) * sc]; };
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const pass of [0, 1]) for (const e of level.edges) {
    const secret = e.kind === 'secret' && !opt.secrets?.[`${level.id}-${e.id}`];
    c.strokeStyle = pass ? (secret ? '#c58cff55' : KIND[e.kind] || '#fff') : '#00000088';
    c.lineWidth = pass ? 2.4 : 5;
    c.setLineDash(secret && pass ? [3, 4] : []);
    c.beginPath();
    e.points.forEach((p, i) => { const [x, y] = T(p); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.stroke();
  }
  c.setLineDash([]);
  if (opt.me) { const [x, y] = T(opt.me); c.fillStyle = '#ffc928'; c.shadowColor = '#ffc928'; c.shadowBlur = 10; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); c.shadowBlur = 0; }
}

export function courseFacts(level, save) {
  if (!level?.edges) return '';
  const n = level.edges.length, f = level.edges.filter((e) => e.kind === 'flow').length, r = level.edges.filter((e) => e.kind === 'rush').length;
  const m = save.medals?.[level.id] || {};
  const medals = `${m.win ? '🏆' : '·'} ${m.stunt ? '✦' : '·'} ${m.route ? '★' : '·'}`;
  return `${n} slides · ${f} flow · ${r} rush · medals ${medals}`;
}
