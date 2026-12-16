// =============================================================
//  請你站好 ‧ 文字人形（ASCII）
//  把骨架關節點變成「身體形狀」，再用一格一格的文字填滿，
//  做出海報上那種用字元組成的人。
//  鏡頭畫面（pose.js）和判決書上的「姿勢存證」都用這裡的程式。
// =============================================================

// 字元由淡到濃（第一個是空白，代表不畫）
export const RAMP = ' .:-~=+*o#%&@';
// 隨機撒在人形裡的螢光綠小字（海報上的韓文小字，這裡換成中文）
export const SPRINKLE = '請你站好判罪刑審證據被告';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 固定的亂數：同一格每次都得到同一個值，畫面才不會亂閃
export function hash(c, r) {
  let h = (c * 374761393 + r * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// 由關節點算出身體形狀
// pts：33（或 29）個 {x, y, v}，已經換算成同一種座標（像素或格子都可以）
// 回傳 { caps: 四肢膠囊, quad: 軀幹四邊形, head: 頭, box: 外框, sw: 肩寬, center: 身體中心 }
export function bodyShape(pts, vis = 0.5) {
  const ok = (i) => pts[i] && pts[i].v > vis;
  if (!ok(11) || !ok(12)) return null;
  const L = pts[11], R = pts[12];
  const sw = Math.max(1e-6, Math.hypot(L.x - R.x, L.y - R.y));
  const caps = [];
  const cap = (a, b, r) => { if (ok(a) && ok(b)) caps.push([pts[a].x, pts[a].y, pts[b].x, pts[b].y, r * sw]); };
  // 手臂
  cap(11, 13, 0.2); cap(13, 15, 0.16);
  cap(12, 14, 0.2); cap(14, 16, 0.16);
  // 腿
  cap(23, 25, 0.28); cap(25, 27, 0.2);
  cap(24, 26, 0.28); cap(26, 28, 0.2);
  // 手掌（手腕往外延伸一點）
  [[13, 15], [14, 16]].forEach(([e, w]) => {
    if (!ok(e) || !ok(w)) return;
    const dx = pts[w].x - pts[e].x, dy = pts[w].y - pts[e].y;
    caps.push([pts[w].x, pts[w].y, pts[w].x + dx * 0.28, pts[w].y + dy * 0.28, 0.17 * sw]);
  });

  // 軀幹：有臀部用肩＋臀，沒有（站太近）就從肩膀往下延伸
  const hipsOk = ok(23) && ok(24);
  const quad = hipsOk
    ? [L, R, pts[24], pts[23]]
    : [L, R, { x: R.x, y: R.y + sw * 1.7 }, { x: L.x, y: L.y + sw * 1.7 }];
  // 軀幹邊緣加厚，看起來比較像人
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    caps.push([a.x, a.y, b.x, b.y, 0.16 * sw]);
  }

  // 頭與脖子
  const mid = { x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 };
  let head;
  if (ok(0)) {
    const hx = ok(7) && ok(8) ? (pts[7].x + pts[8].x + pts[0].x) / 3 : pts[0].x;
    head = [hx, pts[0].y - sw * 0.06, sw * 0.4];
  } else {
    head = [mid.x, mid.y - sw * 0.75, sw * 0.4];
  }
  caps.push([head[0], head[1], mid.x, mid.y, 0.17 * sw]);

  // 外框（只在這個範圍內計算，比較快）
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
  caps.forEach(([ax, ay, bx, by, r]) => { grow(ax, ay, r); grow(bx, by, r); });
  quad.forEach((p) => grow(p.x, p.y, 0));
  grow(head[0], head[1], head[2]);

  const center = hipsOk
    ? { x: (L.x + R.x + pts[23].x + pts[24].x) / 4, y: (L.y + R.y + pts[23].y + pts[24].y) / 4 }
    : { x: mid.x, y: mid.y + sw * 0.6 };
  return { caps, quad, head, box: [x0, y0, x1, y1], sw, center };
}

// 點到線段的距離
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inQuad(px, py, q) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const a = q[i], b = q[j];
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}

// 某一點在身體裡有多「深」：0 = 外面，1 = 正中央
export function coverage(shape, px, py) {
  let best = 0;
  if (inQuad(px, py, shape.quad)) best = 0.85;
  const [hx, hy, hr] = shape.head;
  const dh = Math.hypot(px - hx, py - hy);
  if (dh < hr) best = Math.max(best, 1 - (dh / hr) * 0.8);
  for (const [ax, ay, bx, by, r] of shape.caps) {
    const d = segDist(px, py, ax, ay, bx, by);
    if (d < r) best = Math.max(best, 1 - (d / r) * 0.8);
  }
  return best;
}

// 深度 + 亮暗 → 選一個字元
export function pickChar(depth) {
  return RAMP[clamp(Math.round(depth * (RAMP.length - 1)), 1, RAMP.length - 1)];
}

// ---------- 判決書上的「姿勢存證」：用文字畫出被告 ----------
// fig：存在紀錄裡的 29 個關節點 [x, y, 可見度]（0~1）
// 回傳一段 <pre> HTML
export function figureASCII(fig, { cols = 30, rows = 27 } = {}) {
  const empty = (msg) => `<pre class="ascii-fig empty" aria-label="${msg}">${'\n'.repeat(Math.floor(rows / 2))}${msg}</pre>`;
  if (!fig || fig.length < 29) return empty('（被告未現身）');
  const A = 16 / 9; // 鏡頭畫面的比例
  const CW = 0.6; // 一個字寬約 0.6 個字高
  const raw = fig.map(([x, y, v]) => ({ x: x * A, y, v }));
  const vis = raw.filter((p) => p.v > 0.5);
  if (vis.length < 4 || raw[11].v <= 0.5 || raw[12].v <= 0.5) return empty('（看不清楚）');
  const xs = vis.map((p) => p.x), ys = vis.map((p) => p.y);
  const sw = Math.hypot(raw[11].x - raw[12].x, raw[11].y - raw[12].y);
  const minX = Math.min(...xs) - sw * 0.5, maxX = Math.max(...xs) + sw * 0.5;
  const minY = Math.min(...ys) - sw * 0.9, maxY = Math.max(...ys) + sw * 0.3;
  const W = cols * CW, H = rows;
  const s = Math.min(W / Math.max(0.01, maxX - minX), H / Math.max(0.01, maxY - minY));
  const ox = (W - (maxX - minX) * s) / 2 - minX * s;
  const oy = (H - (maxY - minY) * s) / 2 - minY * s;
  const pts = raw.map((p) => ({ x: p.x * s + ox, y: p.y * s + oy, v: p.v }));
  const shape = bodyShape(pts);
  if (!shape) return empty('（看不清楚）');

  let out = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const cov = coverage(shape, (c + 0.5) * CW, r + 0.5);
      if (cov <= 0) { line += ' '; continue; }
      const h = hash(c, r);
      if (h < 0.035 && cov > 0.3) { line += `<i>${SPRINKLE[Math.floor(hash(r, c) * SPRINKLE.length)]}</i>`; continue; }
      line += pickChar(cov < 0.2 ? 0.25 + h * 0.2 : 0.5 + cov * 0.4 + (h - 0.5) * 0.25);
    }
    out += `${line.replace(/\s+$/, '')}\n`;
  }
  return `<pre class="ascii-fig" role="img" aria-label="被告姿勢（文字人形）">${out}</pre>`;
}
