// 元素メーカーのプリセットのエフェクトを、公式の数値どおりに動かす。計算は公式ツールの座標（1cm＝3.2、左右が逆）で行い、最後に画面の座標へ直す
import * as THREE from 'three';
import { LoadError } from './glb.js';

export const UNIT = 3.2; // 装備の1cmが、公式ツールの3.2
const FILES = './effects/';
let data = null; const images = new Map();
const load = async () => (data ??= fetch(`${FILES}data.json`).then((r) => { if (!r.ok) throw new Error('data'); return r.json(); }).catch((e) => { data = null; throw e; }));
const image = (id) => { if (!images.has(id)) images.set(id, new THREE.TextureLoader().loadAsync(`${FILES}tex/${id}.png`).catch((e) => { images.delete(id); throw e; })); return images.get(id); };

// ---- 数の決め方：数／[小, 大]／{ c: 曲線, d: もう1本, k: 倍率 }。t＝0〜1、r＝粒ごとの乱数
function curve(K, t) {
  if (t <= K[0][0]) return K[0][1]; const last = K.at(-1); if (t >= last[0]) return last[1]; let i = 1; while (K[i][0] < t) i += 1;
  const [t0, v0, , o] = K[i - 1], [t1, v1, n] = K[i], d = t1 - t0; if (Math.abs(o) > 1e8 || Math.abs(n) > 1e8) return v0; const s = (t - t0) / d, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o * d + (3 * s2 - 2 * s3) * v1 + (s3 - s2) * n * d;
}
const val = (m, t, r) => (typeof m === 'number' ? m : Array.isArray(m) ? m[0] + (m[1] - m[0]) * r : m.d ? m.k * (curve(m.d, t) + (curve(m.c, t) - curve(m.d, t)) * r) : m.k * curve(m.c, t));
function pick(list, t, n) { if (t <= list[0][0]) return list[0].slice(1); for (let i = 1; i < list.length; i += 1) if (t <= list[i][0]) { const a = list[i - 1], b = list[i], s = (t - a[0]) / (b[0] - a[0] || 1); return Array.from({ length: n }, (_, k) => a[k + 1] + (b[k + 1] - a[k + 1]) * s); } return list.at(-1).slice(1); }
const shade = (g, t) => [...pick(g.c, t, 3), ...pick(g.a, t, 1)], mix = (a, b, s) => a.map((v, i) => v + (b[i] - v) * s);
const color = (c, t, r) => (c.s === 0 ? c.b : c.s === 1 ? shade(c.g, t) : c.s === 2 ? mix(c.a, c.b, r) : c.s === 3 ? mix(shade(c.h, t), shade(c.g, t), r) : shade(c.g, r));

// なめらかなゆらぎ（-1〜1）
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
function wave(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (a) => a * a * (3 - 2 * a), u = f(x - X), v = f(y - Y), w = f(z - Z), l = (a, b, s) => a + (b - a) * s, e = (j, k) => l(hash(X, Y + j, Z + k), hash(X + 1, Y + j, Z + k), u); return l(l(e(0, 0), e(1, 0), v), l(e(0, 1), e(1, 1), v), w); }

const RAD = Math.PI / 180, turn = (x, y, z) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, 'YXZ')); // 公式ツールの回す順番：Z → X → Y
const ball = () => { const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z); return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z); };
const QUAD = { p: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], u: [0, 0, 1, 0, 1, 1, 0, 1], i: [0, 1, 2, 0, 2, 3] };
const SHADER = { vertexShader: 'attribute vec4 tone; varying vec4 c; varying vec2 w; void main(){ c = tone; w = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform sampler2D map; varying vec4 c; varying vec2 w; void main(){ vec4 o = 2.0 * c * texture2D(map, w); gl_FragColor = vec4(min(o.rgb, 1.0), clamp(o.a, 0.0, 1.0)); }' };

// 粒の集まり1つ
function system(s, tex, root, mesh) {
  const shape = mesh || QUAD, V = shape.p.length / 3, FI = shape.i || Array.from({ length: V }, (_, i) => i), cap = Math.min(s.max, 400), geo = new THREE.BufferGeometry(), P = new Float32Array(cap * V * 3), U = new Float32Array(cap * V * 2), C = new Float32Array(cap * V * 4), ix = new Uint32Array(cap * FI.length);
  for (let k = 0; k < cap; k += 1) FI.forEach((v, j) => { ix[k * FI.length + j] = k * V + v; });
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(U, 2)); geo.setAttribute('tone', new THREE.BufferAttribute(C, 4)); geo.setIndex(new THREE.BufferAttribute(ix, 1));
  const mat = new THREE.ShaderMaterial({ ...SHADER, uniforms: { map: { value: tex } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: s.add ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }), obj = new THREE.Mesh(geo, mat); obj.frustumCulled = false; obj.renderOrder = 10 + s.draw[2];
  const W = root.clone(); for (const [t, q, c] of [...(s.tr || [])].reverse()) W.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...t), new THREE.Quaternion(...q), new THREE.Vector3(...c))); // 部品 → 公式ツールの座標
  const at = new THREE.Vector3(), way = new THREE.Quaternion(), big = new THREE.Vector3(); W.decompose(at, way, big); const back = way.clone().invert(), down = new THREE.Vector3(), fall = (v) => down.copy(v).multiplyScalar(9.81).applyQuaternion(back).divide(big); fall(new THREE.Vector3(0, -1, 0));
  const S = s.shape, SM = S && new THREE.Matrix4().compose(new THREE.Vector3(...S[5]), new THREE.Quaternion().setFromRotationMatrix(turn(...S[6].map((a) => a * RAD))), new THREE.Vector3(...S[7])), SQ = S && new THREE.Quaternion().setFromRotationMatrix(turn(...S[6].map((a) => a * RAD)));
  let live = [], clock = 0, owed = 0, fired = new Set();
  function born() {
    if (live.length >= cap) return; const t = (clock % s.len) / s.len, r = Array.from({ length: 16 }, Math.random), p = new THREE.Vector3(), d = new THREE.Vector3(0, 0, 1);
    if (S) { const [type, rad, thick, ang, arc] = S, a = Math.random() * arc * RAD, inner = 1 - thick;
      if (type === 0) { d.copy(ball()); p.copy(d).multiplyScalar(rad * Math.cbrt(inner ** 3 + (1 - inner ** 3) * Math.random())); }
      else if (type === 4) { const q = Math.sqrt(inner ** 2 + (1 - inner ** 2) * Math.random()), lean = ang * RAD * q; p.set(Math.cos(a) * rad * q, Math.sin(a) * rad * q, 0); d.set(Math.cos(a) * Math.sin(lean), Math.sin(a) * Math.sin(lean), Math.cos(lean)); }
      else if (type === 10) { d.set(Math.cos(a), Math.sin(a), 0); p.copy(d).multiplyScalar(rad * Math.sqrt(inner ** 2 + (1 - inner ** 2) * Math.random())); }
      else if (type === 12) { p.set((Math.random() * 2 - 1) * rad, 0, 0); d.set(0, 1, 0); }
      p.applyMatrix4(SM); d.applyQuaternion(SQ); }
    const sign = Math.random() < s.flip ? -1 : 1, rot = s.rot.map((m, i) => val(m, t, r[i]) * sign);
    live.push({ age: 0, life: Math.max(0.01, val(s.life, t, r[3])), p, v: d.multiplyScalar(val(s.v, t, r[4])), size: val(s.size, t, r[5]), rot: rot.length === 3 ? rot : [0, 0, rot[0]], col: color(s.col, t, r[6]), r, sign, go: new THREE.Vector3() });
  }
  const X = new THREE.Vector3(), O = new THREE.Vector3();
  function step(dt) {
    dt *= s.speed; const before = clock; clock += dt; owed += val(s.rate, (clock % s.len) / s.len, 0.5) * dt; while (owed >= 1) { owed -= 1; born(); }
    for (const [when, count, times, gap] of s.burst || []) { const lap = Math.floor(before / s.len); for (const L of [lap, lap + 1]) for (let k = 0; k < (times || Math.ceil(s.len / (gap || 1))); k += 1) { const T = L * s.len + when + k * gap, key = `${when}/${L}/${k}`; if (T < L * s.len + s.len && T < clock && T >= before - 1e-9 && !fired.has(key)) { fired.add(key); for (let j = Math.round(val(count, 0, Math.random())); j > 0; j -= 1) born(); } } if (fired.size > 999) fired = new Set(); }
    live = live.filter((o) => (o.age += dt) < o.life);
    for (const o of live) {
      const t = o.age / o.life; if (s.grav) o.v.addScaledVector(down, val(s.grav, t, o.r[7]) * dt); if (s.force) { o.v.x += val(s.force[0], t, o.r[7]) * dt; o.v.y += val(s.force[1], t, o.r[8]) * dt; o.v.z += val(s.force[2], t, o.r[9]) * dt; }
      const go = o.go.copy(o.v); let rate = 1;
      if (s.vel) { const [lin, orb, off, radial, mod] = s.vel; rate = val(mod, t, o.r[10]); go.x += val(lin[0], t, o.r[7]); go.y += val(lin[1], t, o.r[8]); go.z += val(lin[2], t, o.r[9]);
        O.set(val(off[0], t, 0.5), val(off[1], t, 0.5), val(off[2], t, 0.5)); const w = orb.map((m, i) => val(m, t, o.r[11 + i])), q = val(radial, t, o.r[14]); X.copy(o.p).sub(O); if (q) go.addScaledVector(X.clone().normalize(), q);
        if (w[0] || w[1] || w[2]) { const n = Math.hypot(...w), R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...w).divideScalar(n), n * dt * rate); o.p.copy(X.applyQuaternion(R).add(O)); o.v.applyQuaternion(R); } }
      if (s.noise) { const [st, f, damp, roll] = s.noise, k = val(st, t, o.r[15]) * (damp ? Math.min(1, f * 2) : 1), z = clock * val(roll, t, 0.5), x = o.p.x * f, y = o.p.y * f, q = o.p.z * f; go.x += wave(x, y + 31, q + z) * k * 2; go.y += wave(x + 57, y, q + z + 13) * k * 2; go.z += wave(x + 91, y + 7, q + z) * k * 2; }
      if (s.limit) { const m = val(s.limit[0], t, 0.5), n = go.length(); if (n > m) { const k = (n + (m - n) * (1 - (1 - s.limit[1]) ** (dt * 30))) / n; go.multiplyScalar(k); o.v.multiplyScalar(k); } }
      o.p.addScaledVector(go, dt * rate); if (s.spin) { if (s.spin.length === 3) s.spin.forEach((m, i) => { o.rot[i] += val(m, t, o.r[i]) * dt * o.sign; }); else o.rot[2] += val(s.spin[0], t, o.r[2]) * dt * o.sign; }
    }
  }
  const A = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], pos = new THREE.Vector3(), q = new THREE.Vector3(), R = new THREE.Matrix4(), [mode, align0, , most, pivot, longer, faster] = s.draw;
  function draw(eye) { // eye：カメラの場所と向き（公式ツールの座標）
    const align = s.align ?? align0; let n = 0;
    for (const o of live) {
      const t = o.age / o.life, g = s.grow ? s.grow.map((m) => val(m, t, o.r[5])) : [1]; let sx = o.size * g[0], sy = o.size * (g[1] ?? g[0]), sz = o.size * (g[2] ?? g[0]); pos.copy(o.p).applyMatrix4(W);
      if (align === 2) { W.extractBasis(...A); } else { if (align === 1) eye.world.forEach((v, i) => A[i].copy(v)); else if (align === 3) { A[2].copy(pos).sub(eye.at).normalize(); A[0].crossVectors(eye.up, A[2]).normalize(); A[1].crossVectors(A[2], A[0]); } else { A[0].copy(eye.right); A[1].copy(eye.up); A[2].copy(eye.ahead); }
        if (!mesh) { const top = most * eye.tall * Math.max(0.01, q.copy(pos).sub(eye.at).dot(eye.ahead)), now = Math.max(Math.abs(sx * big.x), Math.abs(sy * big.y)); if (now > top) { sx *= top / now; sy *= top / now; } } A[0].multiplyScalar(big.x); A[1].multiplyScalar(big.y); A[2].multiplyScalar(big.z); }
      R.copy(turn(...o.rot));
      if (mode === 1) { q.copy(o.go).applyQuaternion(way).multiply(big); const v = q.length(); if (v > 1e-5) { const side = X.copy(pos).sub(eye.at).cross(q).normalize(), L = (sy * longer + v * faster) / (sy || 1); A[0].copy(q).divideScalar(v).multiplyScalar(-L * big.y); A[1].copy(side).multiplyScalar(big.x); R.identity(); } }
      const e = R.elements, tone = s.fade ? shade(s.fade.g, t).map((c, i) => c * o.col[i]) : o.col; let u0 = 0, v0 = 0, du = 1, dv = 1;
      if (s.uv) { const [nx, ny, over, start, laps, one, rowMode, row] = s.uv, total = one ? nx : nx * ny, f = Math.floor((((val(start, t, o.r[12]) + val(over, (t * laps) % 1, o.r[13])) * total + 1e-6) % total + total) % total), line = one ? (rowMode === 1 ? Math.floor(o.r[11] * ny) : row) : Math.floor(f / nx); du = 1 / nx; dv = 1 / ny; u0 = (f % nx) * du; v0 = 1 - (line + 1) * dv; }
      for (let k = 0; k < V; k += 1) { const x = (shape.p[k * 3] + pivot[0]) * sx, y = (shape.p[k * 3 + 1] + pivot[1]) * sy, z = (shape.p[k * 3 + 2] + pivot[2]) * sz, a = e[0] * x + e[4] * y + e[8] * z, b = e[1] * x + e[5] * y + e[9] * z, c = e[2] * x + e[6] * y + e[10] * z, i = n * V + k;
        P[i * 3] = -(pos.x + A[0].x * a + A[1].x * b + A[2].x * c) / UNIT; P[i * 3 + 1] = (pos.y + A[0].y * a + A[1].y * b + A[2].y * c) / UNIT; P[i * 3 + 2] = (pos.z + A[0].z * a + A[1].z * b + A[2].z * c) / UNIT;
        U[i * 2] = u0 + shape.u[k * 2] * du; U[i * 2 + 1] = v0 + shape.u[k * 2 + 1] * dv; for (let j = 0; j < 4; j += 1) C[i * 4 + j] = Math.min(1, Math.max(0, tone[j])) * s.tint[j]; }
      n += 1;
    }
    geo.setDrawRange(0, n * FI.length); for (const a of ['position', 'uv', 'tone']) geo.attributes[a].needsUpdate = true;
  }
  for (let t = 0; t < s.len; t += 1 / 30) step(1 / 30); // 始めから、出そろった状態で見せる
  return { obj, step, draw, fall, free() { geo.dispose(); mat.dispose(); }, count: () => live.length };
}

// 設定ファイルの色を、公式の数値に重ねる
function paint(s, opts) {
  const o = opts.find((x) => x.nodeName === s.n); if (!o) return s; s = structuredClone(s); const rgb = (c) => [c.r, c.g, c.b], put = (g, L) => { L?.slice(0, g.c.length).forEach((c, i) => { g.c[i] = [g.c[i][0], ...rgb(c)]; }); };
  if (o.IsColorOverTimeLifeKeySet && s.fade) put(s.fade.g, o.colorOverTimeLifeKey);
  if (o.IsStartColorSet && o.startColor) { const c = o.startColor, all = (x) => [...rgb(x), x.a]; if (s.col.s === 0) s.col.b = all(c.colorMax); else if (s.col.s === 2) { s.col.a = all(c.colorMin); s.col.b = all(c.colorMax); } else { if (s.col.g) put(s.col.g, c.colorGradientMaxKey); if (s.col.h) put(s.col.h, c.colorGradientMinKey); } } return s;
}

// 設定ファイル（元素メーカーで保存したJSON）を読む
export async function readEffect(file) {
  let j; try { j = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); } catch { throw new LoadError('設定ファイルを読み取れませんでした。元素メーカーで保存した、JSON形式のファイルを選んでください。'); }
  const nums = (o) => o && ['x', 'y', 'z'].every((k) => Number.isFinite(o[k])); if (!j || typeof j.name !== 'string' || !nums(j.position) || !nums(j.rotation) || !nums(j.scale)) throw new LoadError('エフェクトの設定ファイルではないようです。元素メーカーで保存したファイルを選んでください。');
  const d = await load(); if (!Object.hasOwn(d.presets, j.name)) throw new LoadError('この設定ファイルのエフェクトは、表示できません。元素メーカーに始めから入っているエフェクトだけが使えます。'); return j;
}

// 動くエフェクトを作る。group を装備と同じ所（cm、握る所が原点）に置く
export async function createEffect(j) {
  const d = await load(), v = (o) => [o.x, o.y, o.z], many = nz(j.parent_scale), root = new THREE.Matrix4().compose(new THREE.Vector3(...v(j.position)), new THREE.Quaternion().setFromRotationMatrix(turn(...v(j.rotation).map((a) => a * RAD))), new THREE.Vector3(...v(j.scale).map((x, i) => x * many[i])));
  const opt = j.particleOption || {}, align = ['View', 'World', 'Local', 'Facing'].indexOf(opt.renderAlignmentName), list = d.presets[j.name], tex = await Promise.all(list.map((s) => image(s.tex))), group = new THREE.Group();
  const parts = list.map((s, i) => { const one = { ...paint(s, opt.effectColorOptions || []), ...(align >= 0 ? { align } : {}) }; return system(one, tex[i], root, s.mesh && d.meshes[s.mesh]); }); parts.forEach((p) => group.add(p.obj));
  const eye = { at: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), ahead: new THREE.Vector3(), tall: 1, world: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, own = new THREE.Quaternion(), under = new THREE.Vector3(), inv = new THREE.Matrix4(), flip = (p) => p.set(-p.x, p.y, p.z);
  const self = { group, name: j.name, count: () => parts.reduce((n, p) => n + p.count(), 0), free() { parts.forEach((p) => p.free()); group.removeFromParent(); },
    step(dt) { for (const p of parts) p.step(dt); },
    // 手などに付けて向きが変わったとき：落ちる向きと、体の向きを合わせる
    settle() { group.getWorldQuaternion(own).invert(); [[-1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((a, i) => flip(eye.world[i].set(...a).applyQuaternion(own))); under.copy(eye.world[1]).negate(); for (const p of parts) p.fall(under); },
    draw(camera) { group.updateWorldMatrix(true, false); inv.copy(group.matrixWorld).invert().multiply(camera.matrixWorld); const e = inv.elements; eye.at.set(-e[12], e[13], e[14]).multiplyScalar(UNIT); flip(eye.right.set(e[0], e[1], e[2])).normalize(); flip(eye.up.set(e[4], e[5], e[6])).normalize(); flip(eye.ahead.set(-e[8], -e[9], -e[10])).normalize(); eye.tall = 2 * Math.tan((camera.fov * Math.PI) / 360); for (const p of parts) p.draw(eye); } };
  self.settle(); return self;
}
function nz(o) { return o && [o.x, o.y, o.z].every((x) => Number.isFinite(x) && x) ? [o.x, o.y, o.z] : [1, 1, 1]; }
