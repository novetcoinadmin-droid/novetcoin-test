// テンプレートの剣（書き出しテスト用の1本）。寸法は公式サンプルの剣に合わせている（単位 cm、握りが原点、刃先が +Y、刃の幅が Z）
// 画像は 512×512 の1枚。下の REGION がそれぞれの部品の置き場所（左上が0,0のピクセル座標）
export const TEX_SIZE = 512;
const REGION = {
  bladeA: [8, 8, 120, 496], bladeB: [136, 8, 120, 496], // 刃の表・裏
  guard: [272, 8, 232, 112], grip: [272, 136, 232, 200], pommel: [272, 352, 232, 144],
};

class Builder {
  constructor() { this.positions = []; this.index = []; this.normals = []; this.uvs = []; this.map = new Map(); }
  vertex(p) {
    const k = p.map((x) => Math.round(x * 1e5)).join(); // -0 と 0 を同じ点として扱う（join で両方 "0" になる）
    if (!this.map.has(k)) { this.map.set(k, this.positions.length / 3); this.positions.push(...p); }
    return this.map.get(k);
  }
  // 三角形。uv は部品の中の 0〜1（左上が0,0）。normals を省くと面の向きを使う
  tri(pts, uvs, region, normals) {
    const [a, b, c] = pts, u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (len < 1e-9) return; // つぶれた三角形は入れない
    const [rx, ry, rw, rh] = REGION[region];
    pts.forEach((p, i) => {
      this.index.push(this.vertex(p));
      this.normals.push(...(normals ? normals[i] : n.map((x) => x / len)));
      this.uvs.push((rx + uvs[i][0] * rw) / TEX_SIZE, 1 - (ry + uvs[i][1] * rh) / TEX_SIZE);
    });
  }
  quad(p, uv, region, n) {
    this.tri([p[0], p[1], p[2]], [uv[0], uv[1], uv[2]], region, n && [n[0], n[1], n[2]]);
    this.tri([p[0], p[2], p[3]], [uv[0], uv[2], uv[3]], region, n && [n[0], n[2], n[3]]);
  }
}

export function buildSword() {
  const b = new Builder();

  // 刃：断面はひし形。[高さ, 幅の半分, 厚みの半分]
  const rows = [[1.45, 0.62, 0.17], [2.2, 0.54, 0.16], [5.2, 0.56, 0.14], [7.4, 0.66, 0.12], [8.9, 0, 0]];
  const y0 = rows[0][0], y1 = rows.at(-1)[0], wmax = 0.7;
  const v = (y) => 1 - (y - y0) / (y1 - y0);
  for (const side of [1, -1]) {
    const region = side > 0 ? 'bladeA' : 'bladeB';
    for (let i = 0; i < rows.length - 1; i += 1) {
      const [ya, wa, ta] = rows[i], [yb, wb, tb] = rows[i + 1];
      for (const e of [1, -1]) {
        const p = [[side * ta, ya, 0], [0, ya, e * wa], [0, yb, e * wb], [side * tb, yb, 0]];
        const uv = p.map((q) => [0.5 - side * q[2] / wmax / 2, v(q[1])]);
        if (side * e > 0) b.quad([p[3], p[2], p[1], p[0]], [uv[3], uv[2], uv[1], uv[0]], region);
        else b.quad(p, uv, region);
      }
    }
  }

  // 丸い部品（握り・柄頭）：[高さ, 半径] を回転させる
  const lathe = (prof, seg, region) => {
    const top = prof.at(-1)[0], bottom = prof[0][0];
    for (let i = 0; i < prof.length - 1; i += 1) {
      const [ya, ra] = prof[i], [yb, rb] = prof[i + 1];
      const slope = (ra - rb) / Math.hypot(yb - ya, ra - rb), flat = (yb - ya) / Math.hypot(yb - ya, ra - rb);
      for (let s = 0; s < seg; s += 1) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
        const at = (y, r, a) => [r * Math.cos(a), y, r * Math.sin(a)];
        const nm = (a) => [Math.cos(a) * flat, slope, Math.sin(a) * flat];
        const uv = (y, k) => [k / seg, (top - y) / (top - bottom)];
        b.quad([at(ya, ra, a0), at(yb, rb, a0), at(yb, rb, a1), at(ya, ra, a1)],
          [uv(ya, s), uv(yb, s), uv(yb, s + 1), uv(ya, s + 1)], region, [nm(a0), nm(a0), nm(a1), nm(a1)]);
      }
    }
  };
  lathe([[-1.3, 0], [-1.3, 0.3], [-0.8, 0.27], [-0.1, 0.32], [0.6, 0.27], [1.12, 0.3], [1.12, 0]], 10, 'grip');
  lathe([[-2.1, 0], [-1.98, 0.3], [-1.68, 0.46], [-1.38, 0.32], [-1.25, 0]], 8, 'pommel');

  // 鍔：両端が少し刃先側へ上がった横棒。[Zの位置, 下の高さ, 上の高さ, 厚みの半分]
  const g = [[-1.45, 1.55, 1.95, 0.12], [-0.6, 1.12, 1.62, 0.26], [0, 1.0, 1.66, 0.4], [0.6, 1.12, 1.62, 0.26], [1.45, 1.55, 1.95, 0.12]];
  const ring = ([z, lo, hi, t]) => [[t, lo, z], [t, hi, z], [-t, hi, z], [-t, lo, z]];
  const uz = (z) => (z + 1.45) / 2.9;
  for (let i = 0; i < g.length - 1; i += 1) {
    const A = ring(g[i]), B = ring(g[i + 1]);
    for (let k = 0; k < 4; k += 1) {
      const m = (k + 1) % 4, va = k / 4, vb = (k + 1) / 4;
      b.quad([A[k], A[m], B[m], B[k]], [[uz(g[i][0]), va], [uz(g[i][0]), vb], [uz(g[i + 1][0]), vb], [uz(g[i + 1][0]), va]], 'guard');
    }
  }
  const cap = (r, flip) => { const uv = [[0, 0], [0, 0.25], [0.04, 0.25], [0.04, 0]]; flip ? b.quad([r[3], r[2], r[1], r[0]], uv, 'guard') : b.quad(r, uv, 'guard'); };
  cap(ring(g[0]), true); cap(ring(g.at(-1)), false);

  return { positions: b.positions, index: b.index, normals: b.normals, uvs: b.uvs };
}

export function paintSword(canvas) {
  canvas.width = canvas.height = TEX_SIZE;
  const c = canvas.getContext('2d');
  c.fillStyle = '#6d5a3a'; c.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  const grad = (x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, k]) => g.addColorStop(o, k)); return g; };
  const pad = 4; // 部品の境目の色がにじまないように、少し広めに塗る
  for (const [name, dir] of [['bladeA', 1], ['bladeB', -1]]) {
    const [x, y, w, h] = REGION[name];
    c.fillStyle = grad(x, 0, x + w, 0, [[0, '#f4fbff'], [0.12, '#ffffff'], [0.3, '#a9c4da'], [0.5, '#6f92b4'], [0.5, '#c4d9ea'], [0.72, '#dbe9f4'], [0.88, '#ffffff'], [1, '#eaf5ff']]);
    c.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
    c.fillStyle = grad(0, y, 0, y + h, [[0, 'rgba(120,220,255,.55)'], [0.45, 'rgba(120,200,255,0)'], [1, 'rgba(20,40,80,.35)']]);
    c.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
    // 中央の青い溝と、表・裏が見分けられる印（表＝ひし形3つ、裏＝線3本）
    c.fillStyle = '#2f7fc4'; c.fillRect(x + w / 2 - 5, y + h * 0.3, 10, h * 0.64);
    c.fillStyle = '#ffe08a';
    for (let i = 0; i < 3; i += 1) {
      const cy = y + h * (0.5 + i * 0.14), cx = x + w / 2;
      if (dir > 0) { c.beginPath(); c.moveTo(cx, cy - 16); c.lineTo(cx + 13, cy); c.lineTo(cx, cy + 16); c.lineTo(cx - 13, cy); c.fill(); } else c.fillRect(cx - 14, cy - 3, 28, 6);
    }
  }
  { const [x, y, w, h] = REGION.guard;
    c.fillStyle = grad(x, 0, x + w, 0, [[0, '#fff0b0'], [0.25, '#d9a52b'], [0.5, '#ffe58c'], [0.75, '#d9a52b'], [1, '#fff0b0']]); c.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
    c.fillStyle = 'rgba(110,60,0,.45)'; for (let i = 0; i <= 4; i += 1) c.fillRect(x, y + (h * i) / 4 - 2, w, 4);
    for (const k of [0.125, 0.625]) { c.fillStyle = '#c21f3a'; c.beginPath(); c.arc(x + w / 2, y + h * k, 10, 0, 7); c.fill(); c.fillStyle = '#ffb3bf'; c.beginPath(); c.arc(x + w / 2 - 3, y + h * k - 3, 3, 0, 7); c.fill(); } }
  { const [x, y, w, h] = REGION.grip;
    c.fillStyle = '#7b1f2b'; c.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
    c.save(); c.beginPath(); c.rect(x - pad, y - pad, w + pad * 2, h + pad * 2); c.clip(); c.strokeStyle = '#3d0c14'; c.lineWidth = 7;
    for (let i = -1; i < 9; i += 1) { c.beginPath(); c.moveTo(x - pad, y + i * 29); c.lineTo(x + w + pad, y + i * 29 + 29); c.stroke(); } c.restore(); }
  { const [x, y, w, h] = REGION.pommel;
    c.fillStyle = grad(0, y, 0, y + h, [[0, '#ffe58c'], [0.5, '#c8901d'], [1, '#8a5a0c']]); c.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2); }
}
