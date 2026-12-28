// 四点枠で囲んだ所だけを変形する計算
//   area = { id, face: 見えている面だけか, w: 頂点ごとの効き具合（0〜255を文字にしたもの）, v: { 数字 } }
//   pin・ax：4つの角の中心（選んだ点の平均からの差）と、囲んだときに見ていた向き。角度 r は、ここを軸に回す。how：なし＝枠ごと回す、root＝付け根から傾ける、fold＝まん中で曲げる
//   数字：r 角度（度。＋で右へ倒れる）、w 幅・t 厚み・l 長さ（倍）、b ふくらみ（割合）、x 横にずらす・o 出す（cm）
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (t) => { const s = clamp(t, 0, 1); return s * s * (3 - 2 * s); };
const REST = { r: 0, w: 1, t: 1, l: 1, b: 0, x: 0, o: 0 };
export const areaMoved = (a) => Object.entries(a.v || {}).some(([k, v]) => v !== REST[k]);
export const weights = (a) => Uint8Array.from(atob(a.w), (c) => c.charCodeAt(0));

// 頂点のつながり。同じ場所に重なっている頂点は、1つとして扱う（すき間ができないように）
const links = new WeakMap();
function linkOf(mesh) {
  if (links.has(mesh.positions)) return links.get(mesh.positions);
  const { positions: P, index: I } = mesh, n = P.length / 3, map = new Map(), same = new Int32Array(n), next = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < n; i += 1) { const k = `${P[i * 3].toFixed(4)},${P[i * 3 + 1].toFixed(4)},${P[i * 3 + 2].toFixed(4)}`; if (!map.has(k)) map.set(k, i); same[i] = map.get(k); }
  for (let f = 0; f < I.length; f += 3) for (let e = 0; e < 3; e += 1) { const a = same[I[f + e]], b = same[I[f + ((e + 1) % 3)]]; if (a !== b) { next[a].add(b); next[b].add(a); } }
  const r = { n, same, next: next.map((s) => [...s]), parts: new Map() }; links.set(mesh.positions, r); return r;
}

// 枠の中の頂点を選ぶ。base：直す前の形　now：いま見えている形（頂点の並びは同じ）　lens・poly：見ている向きと、4つの角
export function pickArea(base, now, lens, poly, face) {
  const L = linkOf(base), P = now.positions, I = now.index, { M, eye, asp } = lens, sel = new Uint8Array(L.n), at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const see = (p) => { const w = M[12] * p[0] + M[13] * p[1] + M[14] * p[2] + M[15]; return w < 0.1 ? null : [((M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[3]) / w) * asp, (M[4] * p[0] + M[5] * p[1] + M[6] * p[2] + M[7]) / w]; };
  const inside = ([x, y]) => { let on = false; for (let i = 0, j = 3; i < 4; j = i, i += 1) { const [ax, ay] = poly[i], [bx, by] = poly[j]; if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on; } return on; };
  const open = (p) => { // 手前に何も無いか
    const d = p.map((v, k) => v - eye[k]), most = 1 - 0.03 / Math.hypot(...d);
    for (let f = 0; f < I.length; f += 3) { const a = at(I[f]), e1 = at(I[f + 1]).map((v, k) => v - a[k]), e2 = at(I[f + 2]).map((v, k) => v - a[k]), h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-9) continue; const s = eye.map((v, k) => v - a[k]), u = dot(s, h) / det; if (u < 0 || u > 1) continue; const q = cross(s, e1), v = dot(d, q) / det; if (v < 0 || u + v > 1) continue; const t = dot(e2, q) / det; if (t > 0 && t < most) return false; }
    return true;
  };
  let count = 0; for (let i = 0; i < L.n; i += 1) { if (L.same[i] !== i) continue; const p = at(i), s = see(p); if (s && inside(s) && (!face || open(p))) { sel[i] = 1; count += 1; } }
  if (count < 3) return null;
  // 囲んだ外側へ、表面をたどって少しずつ弱める
  let lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; P.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  const reach = Math.max(...hi.map((v, k) => v - lo[k])) * 0.05, far = new Float64Array(L.n).fill(Infinity), line = []; for (let i = 0; i < L.n; i += 1) if (sel[i]) { far[i] = 0; line.push(i); }
  while (line.length) { const i = line.shift(), p = at(i); for (const j of L.next[i]) { const d = far[i] + Math.hypot(...at(j).map((v, k) => v - p[k])); if (d < reach && d < far[j] - 1e-9) { far[j] = d; line.push(j); } } }
  let text = ''; for (let i = 0; i < L.n; i += 1) { const k = L.same[i]; text += String.fromCharCode(sel[k] ? 255 : far[k] < reach ? Math.min(254, Math.round((1 - smooth(far[k] / reach)) * 255)) : 0); }
  // 角度を変えるときの軸：4つの角の中心を通り、見ている向きにまっすぐ
  const right = unit([M[0], M[1], M[2]]), up = unit([M[4], M[5], M[6]]), fwd = unit([M[12], M[13], M[14]]), mean = [0, 0, 0]; for (let i = 0; i < L.n; i += 1) if (sel[i]) at(i).forEach((v, k) => { mean[k] += v / count; });
  const cx = poly.reduce((s, p) => s + p[0], 0) / 4 / asp, cy = poly.reduce((s, p) => s + p[1], 0) / 4, deep = M[12] * mean[0] + M[13] * mean[1] + M[14] * mean[2] + M[15], R = [[M[0], M[1], M[2]], [M[4], M[5], M[6]], [M[12], M[13], M[14]]], q = [cx * deep - M[3], cy * deep - M[7], deep - M[15]], c12 = cross(R[1], R[2]), det = dot(R[0], c12), c20 = cross(R[2], R[0]), c01 = cross(R[0], R[1]);
  const pin = [0, 1, 2].map((k) => Number(((q[0] * c12[k] + q[1] * c20[k] + q[2] * c01[k]) / det - mean[k]).toFixed(4))); let ax = fwd.map((v) => (dot(cross(right, up), fwd) > 0 ? -v : v)); const flat = ax.findIndex((v) => Math.abs(v) > 0.985); if (flat >= 0) ax = ax.map((v, k) => (k === flat ? Math.sign(v) : 0)); // ほぼ真正面なら、ぴったり真正面とみなす（刃が手前や奥へ傾かないように）
  return { id: Date.now(), face: !!face, w: btoa(text), pin, ax: ax.map((v) => Number(v.toFixed(5))), v: {} };
}
// 囲んだ所の、いまの軸の場所
export function pinOf(mesh, P, area) {
  const L = linkOf(mesh), W = weights(area); if (W.length !== L.n) return null; const m = [0, 0, 0]; let n = 0; const add = (i) => { n += 1; for (let k = 0; k < 3; k += 1) m[k] += P[i * 3 + k]; };
  const { list, main } = partsOf(mesh, L, area, W), joint = area.how === 'root' ? (main ? main.root : list.flatMap((c) => c.root)) : []; if (joint.length) joint.forEach(add); else for (let i = 0; i < L.n; i += 1) if (L.same[i] === i && W[i] === 255) add(i);
  if (n && !joint.length && !area.pin) { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < L.n; i += 1) if (W[i] === 255) for (let k = 0; k < 3; k += 1) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); } return lo.map((v, k) => (v + hi[k]) / 2); } // 中心の記録が無い、前に囲んだもの
  return n ? m.map((v, k) => v / n + (joint.length ? 0 : area.pin[k])) : null;
}
const spin = (p, o, x, t) => { const d = p.map((v, k) => v - o[k]), c = Math.cos(t), s = Math.sin(t), e = cross(x, d), h = dot(x, d) * (1 - c); return o.map((v, k) => v + d[k] * c + e[k] * s + x[k] * h); };

// 囲んだ所とつながっている、残りの部分。握る所に近い側は動かさず、その先は一緒に動かす
function partsOf(mesh, L, area, W) {
  if (L.parts.has(area.w)) return L.parts.get(area.w);
  const P = mesh.positions, of = new Int32Array(L.n).fill(-1), list = [], near = (i) => Math.hypot(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); let own = Infinity;
  for (let i = 0; i < L.n; i += 1) {
    if (L.same[i] !== i) continue; if (W[i] === 255) { own = Math.min(own, near(i)); continue; } if (of[i] >= 0) continue;
    const c = { edge: new Set(), root: new Set(), near: Infinity }, todo = [i]; of[i] = list.length; while (todo.length) { const k = todo.pop(); c.near = Math.min(c.near, near(k)); for (const j of L.next[k]) if (W[j] === 255) { c.edge.add(j); c.root.add(k); } else if (of[j] < 0) { of[j] = list.length; todo.push(j); } } c.edge = [...c.edge]; c.root = [...c.root]; list.push(c);
  }
  const tied = list.filter((c) => c.edge.length), first = tied.reduce((a, c) => (!a || c.near < a.near ? c : a), null), main = first && (first.near < own || area.face) ? first : null, r = { of, list, main }; if (L.parts.size > 30) L.parts.clear(); L.parts.set(area.w, r); return r;
}

export function moveArea(mesh, P, area) {
  const L = linkOf(mesh), W = weights(area); if (W.length !== L.n || !areaMoved(area)) return P; // 形を作り直して点の並びが変わったものは使わない
  const v = { ...REST, ...area.v }, { of, list, main } = partsOf(mesh, L, area, W), at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], dots = [];
  for (let i = 0; i < L.n; i += 1) if (L.same[i] === i && W[i] === 255) { const a = at(i); dots.push(a); for (const j of L.next[i]) if (j > i && W[j] === 255) { const b = at(j), n = Math.min(40, Math.ceil(Math.hypot(...b.map((x, k) => x - a[k])) / 0.15)); for (let q = 1; q < n; q += 1) dots.push(a.map((x, k) => x + ((b[k] - x) * q) / n)); } }
  if (dots.length < 3) return P;
  // 向き：いちばん長い方向を「長さ」にする
  const mid = [0, 1, 2].map((k) => dots.reduce((s, d) => s + d[k], 0) / dots.length), C = [0, 1, 2].map((i) => [0, 1, 2].map((j) => dots.reduce((s, d) => s + (d[i] - mid[i]) * (d[j] - mid[j]), 0) / dots.length)), mul = (u) => C.map((r) => dot(r, u));
  let a = unit([0.3, 1, 0.2]); for (let q = 0; q < 60; q += 1) a = unit(mul(a)); const big = dot(a, mul(a)), rest = C[0][0] + C[1][1] + C[2][2] - big; if (!(big > rest * 1.8)) a = [0, 1, 0]; if (a[1] < 0) a = a.map((x) => -x);
  const side = Math.abs(a[2]) < 0.8 ? [0, 0, -1] : [0, 1, 0], b = unit(side.map((x, k) => x - a[k] * dot(side, a))), c = cross(a, b), local = (p) => { const d = p.map((x, k) => x - mid[k]); return [dot(d, a), dot(d, b), dot(d, c)]; };
  // 曲がった刃でも太さだけが変わるように、まん中の線を長さに沿って調べる
  const N = 24, loc = dots.map(local); let s0 = 9e9, s1 = -9e9; for (const l of loc) { s0 = Math.min(s0, l[0]); s1 = Math.max(s1, l[0]); } const span = s1 - s0 || 1, bin = (s) => clamp(((s - s0) / span) * N - 0.5, 0, N - 1), rows = Array.from({ length: N }, () => [9e9, -9e9, 9e9, -9e9]);
  for (const [s, x, y] of loc) { const r = rows[clamp(Math.floor(((s - s0) / span) * N), 0, N - 1)]; r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); r[2] = Math.min(r[2], y); r[3] = Math.max(r[3], y); }
  const full = rows.map((r, i) => (r[0] < 1e9 ? i : -1)).filter((i) => i >= 0); let cen = rows.map((r, i) => { const k = r[0] < 1e9 ? i : full.reduce((m, j) => (Math.abs(j - i) < Math.abs(m - i) ? j : m), full[0]), q = rows[k]; return [(q[0] + q[1]) / 2, (q[2] + q[3]) / 2, (q[1] - q[0]) / 2]; });
  for (let q = 0; q < 2; q += 1) cen = cen.map((r, i) => r.map((x, k) => (cen[Math.max(0, i - 1)][k] + 2 * x + cen[Math.min(N - 1, i + 1)][k]) / 4)); const line = (s) => { const t = bin(s), i = Math.floor(t), j = Math.min(N - 1, i + 1); return cen[i].map((x, k) => x + (cen[j][k] - x) * (t - i)); };
  const mean = (e) => e.reduce((s, i) => s + local(at(i))[0], 0) / e.length, hold = main ? mean(main.edge) : clamp(local([0, 0, 0])[0], s0, s1), carry = list.map((p) => (area.face || p === main || !p.edge.length ? null : (mean(p.edge) - hold) * (v.l - 1)));
  let out = [0, 0, 0]; if (area.face) { const I = mesh.index; for (let f = 0; f < I.length; f += 3) if (W[I[f]] === 255 && W[I[f + 1]] === 255 && W[I[f + 2]] === 255) { const p = at(I[f]), n = cross(at(I[f + 1]).map((x, k) => x - p[k]), at(I[f + 2]).map((x, k) => x - p[k])); out = out.map((x, k) => x + n[k]); } out = Math.hypot(...out) > 1e-6 ? unit(out) : c; }
  const res = Array.from(P), pin = v.r ? pinOf(mesh, P, area) : null, ax = area.ax || [-1, 0, 0], rad = (v.r * Math.PI) / 180;
  // まん中で曲げるとき（ちょうつがい）：動かない側とのつなぎ目では0、軸の所で1。それ以外は、囲んだ所の形を変えずに、まるごと回す
  const seam = pin && area.how === 'fold' ? (main ? main.root : list.flatMap((e) => e.root)) : [], foot = seam.length ? seam.reduce((s, i) => s.map((e, k) => e + P[i * 3 + k] / seam.length), [0, 0, 0]) : null, arm = foot && pin.map((e, k) => e - foot[k]), far = arm ? dot(arm, arm) : 0, bend = (p) => (far > 0.01 ? smooth(dot(p.map((e, k) => e - foot[k]), arm) / far / 0.8) : 1);
  for (let i = 0; i < L.n; i += 1) {
    const w = W[i] / 255, k = L.same[i], go = w === 1 || of[k] < 0 ? null : carry[of[k]]; if (!w && go === null) continue;
    const p = at(i), [s, x, y] = local(p), [cb, cc, half] = line(s), h = clamp(((s - s0) / span) * 2 - 1, -1, 1), hill = 1 - h * h, fat = area.face ? 1 : Math.max(0.1, 1 + v.b * hill), u = clamp((x - cb) / (half || 1), -1, 1);
    const along = go === null ? w * (s - hold) * (v.l - 1) : go, slide = (go === null ? w : 1) * v.x, over = w * (x - cb) * (v.w * fat - 1), deep = area.face ? 0 : w * (y - cc) * (v.t * fat - 1), push = area.face ? w * (v.o + v.b * half * hill * (1 - u * u)) : 0;
    let to = p.map((e, q) => e + a[q] * along + b[q] * over + c[q] * deep + out[q] * push);
    if (pin) to = spin(to, pin, ax, rad * (go === null || !main ? w * bend(p) : 1)); // つながった先は一緒に回る。握る所を囲んだときは、囲んだ所だけが回る
    for (let q = 0; q < 3; q += 1) res[i * 3 + q] = to[q] + b[q] * slide;
  }
  return res;
}
