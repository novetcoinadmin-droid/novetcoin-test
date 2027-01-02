// 装備の、まわりを枠で囲まれた空洞（窓）を見つける。エフェクトモードの「装備の中：完全に透ける／黒」で使う
//   うすい向きから見て、面の無い所をさがす。窓の奥の面（内側だけを向いた面。黒い窓の剣など）は、own として分けて返す
//   form：readFBX の形　skin：{ w, h, a } テクスチャの透けぐあい（行は下から上）。無ければ null
const GRID = 512;
export function findHollow(form, skin) {
  const { positions: P, uvs: U, lo, hi, triangles: T } = form, s = hi.map((v, i) => v - lo[i]), k = s.indexOf(Math.min(...s)), u = (k + 1) % 3, v = (k + 2) % 3, cell = Math.max(s[u], s[v]) / GRID; if (!(cell > 0)) return null;
  const W = Math.ceil(s[u] / cell) + 3, H = Math.ceil(s[v] / cell) + 3, N = W * H, X = (p) => (P[p * 3 + u] - lo[u]) / cell + 1.5, Y = (p) => (P[p * 3 + v] - lo[v]) / cell + 1.5;
  const face = new Int8Array(T), clear = (x, y) => { const q = (n) => n - Math.floor(n); return skin.a[Math.min(skin.h - 1, Math.floor(q(y) * skin.h)) * skin.w + Math.min(skin.w - 1, Math.floor(q(x) * skin.w))] < 128; };
  function scan(each, skip) { // 三角形ごとに、重なるマスを順に渡す
    for (let t = 0; t < T; t += 1) {
      if (skip?.[t]) continue; const a = t * 3, x0 = X(a), y0 = Y(a), x1 = X(a + 1), y1 = Y(a + 1), x2 = X(a + 2), y2 = Y(a + 2), area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(area) < 1e-6) continue; face[t] = area > 0 ? 1 : -1;
      const ya = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), yb = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2) - 0.5)), xa = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), xb = Math.min(W - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
      for (let j = ya; j <= yb; j += 1) for (let i = xa; i <= xb; i += 1) { const px = i + 0.5, py = j + 0.5, b = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / area, c = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / area, o = 1 - b - c; if (b < -1e-6 || c < -1e-6 || o < -1e-6) continue;
        if (skin && form.hasUV && clear(o * U[a * 2] + b * U[a * 2 + 2] + c * U[a * 2 + 4], o * U[a * 2 + 1] + b * U[a * 2 + 3] + c * U[a * 2 + 5])) continue; each(j * W + i, o * P[a * 3 + k] + b * P[a * 3 + 3 + k] + c * P[a * 3 + 6 + k], t); }
    }
  }
  const layers = (skip) => { const top = new Float32Array(N).fill(-Infinity), low = new Float32Array(N).fill(Infinity), tt = new Int32Array(N).fill(-1), lt = new Int32Array(N).fill(-1); scan((c, d, t) => { if (d > top[c]) { top[c] = d; tt[c] = t; } if (d < low[c]) { low[c] = d; lt[c] = t; } }, skip); return { top, low, tt, lt }; };
  // 枠の外とつながっていない、面の無い所。とても小さいすき間は数えない
  function holes(tt) {
    const mark = new Uint8Array(N), todo = []; const spread = (from, as) => { let n = 0; todo.push(from); mark[from] = as; const got = []; while (todo.length) { const c = todo.pop(), x = c % W, y = (c / W) | 0; n += 1; got.push(c); if (x && !mark[c - 1] && tt[c - 1] < 0) { mark[c - 1] = as; todo.push(c - 1); } if (x < W - 1 && !mark[c + 1] && tt[c + 1] < 0) { mark[c + 1] = as; todo.push(c + 1); } if (y && !mark[c - W] && tt[c - W] < 0) { mark[c - W] = as; todo.push(c - W); } if (y < H - 1 && !mark[c + W] && tt[c + W] < 0) { mark[c + W] = as; todo.push(c + W); } } return [n, got]; };
    spread(0, 1); let all = 0; for (let c = 0; c < N; c += 1) if (!mark[c] && tt[c] < 0) { const [n, got] = spread(c, 2); if (n < N * 0.003) for (const g of got) mark[g] = 3; else all += n; } return { mark, all };
  }
  // いちばん外側なのに、内側を向いている面＝窓の奥の面
  let first = layers(null); const seen = new Int32Array(T), inward = new Int32Array(T); scan((c, d, t) => { seen[t] += 1; if ((first.tt[c] === t && face[t] < 0) || (first.lt[c] === t && face[t] > 0)) inward[t] += 1; });
  let own = new Uint8Array(T), some = false; for (let t = 0; t < T; t += 1) if (seen[t] && inward[t] > seen[t] * 0.5) { own[t] = 1; some = true; }
  let lay = some ? layers(own) : first, { mark, all } = holes(lay.tt);
  if (some) { // 外した所が、ちゃんと窓になったときだけ、窓の奥の面とみなす（ひらひらした布の裏などを、まちがえて外さない）
    const over = new Int32Array(T); let n = 0; const hid = new Uint8Array(N); scan((c, d, t) => { if (own[t] && mark[c] === 2) { over[t] += 1; if (!hid[c]) { hid[c] = 1; n += 1; } } }); some = false; for (let t = 0; t < T; t += 1) if (own[t]) { own[t] = +(over[t] > seen[t] * 0.3); some ||= !!own[t]; }
    if (!some || n < all * 0.5) { own = new Uint8Array(T); some = false; lay = first; ({ mark, all } = holes(lay.tt)); } }
  if (!all) return null;
  // 黒い面を作る。枠の下へ少しだけもぐらせて、すき間を出さない
  const grow = Math.max(2, Math.round(0.11 / cell)), fill = new Uint8Array(N); let edge = []; for (let c = 0; c < N; c += 1) if (mark[c] === 2) { fill[c] = 1; edge.push(c); } const rim = [];
  for (let g = 0; g < grow; g += 1) { const next = []; for (const c of edge) for (const d of [c - 1, c + 1, c - W, c + W]) if (d >= 0 && d < N && !fill[d] && lay.tt[d] >= 0) { fill[d] = 1; next.push(d); rim.push(d); } edge = next; }
  const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1] || 0, at = mid(rim.map((c) => (lay.top[c] + lay.low[c]) / 2)), far = mid(rim.map((c) => (lay.top[c] - lay.low[c]) / 2)) * 0.6, out = [], put = (x, y, d) => { const p = [0, 0, 0]; p[u] = lo[u] + (x - 1.5) * cell; p[v] = lo[v] + (y - 1.5) * cell; p[k] = d; out.push(...p); };
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (fill[y * W + x]) { let e = x; while (e < W && fill[y * W + e]) e += 1; for (const [x1, y1] of [[x, y], [e, y], [e, y + 1], [x, y], [e, y + 1], [x, y + 1]]) put(x1, y1, at - far); for (const [x1, y1] of [[x, y], [e, y + 1], [e, y], [x, y], [x, y + 1], [e, y + 1]]) put(x1, y1, at + far); x = e; } // 手前の面は裏向きなので見えず、いつも奥の面だけが見える
  return { own: some ? own : null, plate: new Float32Array(out), share: all / N };
}
