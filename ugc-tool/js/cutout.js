// 絵から背景を取りのぞき、武器をまっすぐ立てる（上＝先、下＝握る側）
// 画素だけを扱うので、画面でも裏側の処理でも使える。画像は { width, height, data(RGBA) }
export class ShapeError extends Error {} // 利用者にそのまま見せる文

// 1. 背景を消す。透明な画像ならそのまま、そうでなければ、ふちの色とつながっている部分を背景とみなす
export function removeBackground({ width: W, height: H, data }, tol = 40) {
  const n = W * H, d = new Uint8ClampedArray(data); let clear = 0;
  for (let i = 0; i < n; i += 1) if (d[i * 4 + 3] < 128) clear += 1;
  if (clear < n * 0.02) {
    const edge = []; for (let x = 0; x < W; x += 1) edge.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) edge.push(y * W, y * W + W - 1);
    const mid = (k) => { const a = edge.map((i) => d[i * 4 + k]).sort((x, y) => x - y); return a[a.length >> 1]; }, bg = [mid(0), mid(1), mid(2)];
    const far = (i, r, g, b) => Math.hypot(d[i * 4] - r, d[i * 4 + 1] - g, d[i * 4 + 2] - b), seen = new Uint8Array(n), wait = [];
    for (const i of edge) if (!seen[i] && far(i, ...bg) < tol * 1.6) { seen[i] = 1; wait.push(i); }
    while (wait.length) {
      const i = wait.pop(), x = i % W, y = (i / W) | 0, r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (u < 0 || v < 0 || u >= W || v >= H) continue; const j = v * W + u; if (seen[j]) continue; if (far(j, ...bg) < tol || (far(j, r, g, b) < tol * 0.12 && far(j, ...bg) < tol * 2)) { seen[j] = 1; wait.push(j); } }
    }
    // 囲まれた背景（弓と弦の間など）も、ほぼ同じ色なら消す。ただし小さいものは、武器の白いテカリや模様なので残す
    let body = 0; for (let i = 0; i < n; i += 1) if (!seen[i]) body += 1;
    const least = Math.min(...bg) < 236 ? 0.003 : 0.03; // 背景に色が付いていれば、白い模様とまちがえないので、小さなすき間も消す
    const same = (i) => !seen[i] && far(i, ...bg) < tol * 0.35;
    for (let s = 0; s < n; s += 1) {
      if (!same(s)) continue; const part = [s]; seen[s] = 2;
      for (let q = 0; q < part.length; q += 1) { const i = part[q], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && same(j)) { seen[j] = 2; part.push(j); } }
      if (part.length <= body * least) continue;
      if (part.length <= body * 0.03) { // 小さめのすき間は、背景とほぼ同じ色で、細長い影やテカリでないときだけ
        const r = Math.max(2, Math.round(Math.max(W, H) * 0.004)), inside = part.filter((i) => [r, -r, r * W, -r * W].every((o) => seen[i + o] === 2)).length; let gap = 0; for (const i of part) gap += far(i, ...bg);
        if (inside < part.length * 0.3 || gap / part.length > tol * 0.17) continue;
      }
      for (const i of part) seen[i] = 1;
    }
    for (let i = 0; i < n; i += 1) d[i * 4 + 3] = seen[i] === 1 ? 0 : 255;
  }
  keepLarge(d, W, H);
  return { width: W, height: H, data: d };
}
// ごみのような小さな点を消す
function keepLarge(d, W, H) {
  const n = W * H, id = new Int32Array(n).fill(-1), size = [];
  for (let s = 0; s < n; s += 1) {
    if (id[s] >= 0 || d[s * 4 + 3] < 128) continue; const k = size.length, wait = [s]; id[s] = k; let c = 0;
    while (wait.length) { const i = wait.pop(), x = i % W, y = (i / W) | 0; c += 1; for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v += 1) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u += 1) { const j = v * W + u; if (id[j] < 0 && d[j * 4 + 3] >= 128) { id[j] = k; wait.push(j); } } }
    size.push(c);
  }
  const top = Math.max(0, ...size); if (top < n * 0.003) throw new ShapeError('絵の中に、武器の形を見つけられませんでした。背景が無地か、透明な画像を選んでください。');
  if (top > n * 0.93) throw new ShapeError('背景と武器を分けられませんでした。背景が無地か、透明な画像を選んでください。');
  for (let i = 0; i < n; i += 1) if (id[i] >= 0 && size[id[i]] < top * 0.02) d[i * 4 + 3] = 0;
}

// 2. いちばん長い向きの角度（度）。これだけ回すと、まっすぐ立つ
export function longAngle({ width: W, height: H, data }) {
  let n = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (data[(y * W + x) * 4 + 3] >= 128) { n += 1; mx += x; my += y; xx += x * x; yy += y * y; xy += x * y; }
  mx /= n; my /= n; xx = xx / n - mx * mx; yy = yy / n - my * my; xy = xy / n - mx * my;
  const a = (Math.atan2(2 * xy, xx - yy) / 2) * (180 / Math.PI), t = 90 - a, r = ((t + 90) % 180 + 180) % 180 - 90; // いちばん少ない回転にする
  return Math.abs(r) < 4 ? 0 : r;
}

// 3. 回して、余白を切り落とし、高さ size にそろえる
export function upright({ width: W, height: H, data }, deg, flipX, size) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), fx = flipX ? -1 : 1; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (data[(y * W + x) * 4 + 3] >= 128) { const u = fx * (x * c - y * s), v = x * s + y * c; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
  const k = (y1 - y0 + 1) / size, w = Math.max(3, Math.ceil((x1 - x0 + 1) / k)), out = new Uint8ClampedArray(w * size * 4), N = k > 1.5 ? 3 : 2;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < w; x += 1) {
    let r = 0, g = 0, b = 0, al = 0;
    for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) {
      const u = fx * (x0 + (x + (i + 0.5) / N) * k), v = y0 + (y + (j + 0.5) / N) * k, X = Math.round(u * c + v * s - 0.5), Y = Math.round(-u * s + v * c - 0.5); if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const q = (Y * W + X) * 4, m = data[q + 3] / 255; r += data[q] * m; g += data[q + 1] * m; b += data[q + 2] * m; al += m;
    }
    const q = (y * w + x) * 4; if (al) { out[q] = r / al; out[q + 1] = g / al; out[q + 2] = b / al; out[q + 3] = (al / N / N) * 255; }
  }
  return { width: w, height: size, data: out };
}

// 輪郭のすぐ内側は、背景の色が混ざっている。内側の色を外へのばして、白や黒のふちが出ないようにする
export function bleed(img, eat = 2, out = 24, rim = false) { // rim：図の端に接した所も削り、角に残った背景の色を細い線とみなさない（服）
  const { width: W, height: H } = img, d = new Uint8ClampedArray(img.data), n = W * H; let solid = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) solid[i] = d[i * 4 + 3] >= 200 ? 1 : 0;
  const full = solid.slice();
  for (let e = 0; e < eat; e += 1) { const s = solid.slice(); for (let i = 0; i < n; i += 1) { const x = i % W; if (solid[i] && ((rim && (x === 0 || x === W - 1 || i < W || i >= n - W)) || (x > 0 && !solid[i - 1]) || (x < W - 1 && !solid[i + 1]) || (i >= W && !solid[i - W]) || (i < n - W && !solid[i + W]))) s[i] = 0; } solid = s; }
  // 細い線（弦など）は、削ると消えてしまうので残す
  const near = solid.slice(); for (let e = 0; e < (rim ? eat * 3 : eat + 1); e += 1) { const s = near.slice(); for (let i = 0; i < n; i += 1) if (near[i]) { const x = i % W; if (x > 0) s[i - 1] = 1; if (x < W - 1) s[i + 1] = 1; if (i >= W) s[i - W] = 1; if (i < n - W) s[i + W] = 1; } near.set(s); }
  for (let i = 0; i < n; i += 1) if (full[i] && !near[i]) solid[i] = 1;
  let edge = []; for (let i = 0; i < n; i += 1) if (solid[i]) edge.push(i);
  for (let e = 0; e < out && edge.length; e += 1) { const next = []; for (const i of edge) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !solid[j]) { solid[j] = 1; d.copyWithin(j * 4, i * 4, i * 4 + 3); next.push(j); } } edge = next; }
  for (let i = 0; i < n; i += 1) d[i * 4 + 3] = 255;
  return { width: W, height: H, data: d };
}
