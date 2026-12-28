// 角ごとの法線。なだらかな所はつなげ、折れ目はくっきり残す
export function cornerNormals(pos, index, crease = 0.5) {
  const nf = index.length / 3, fn = new Float32Array(index.length), at = Array.from({ length: pos.length / 3 }, () => []), out = new Float32Array(index.length * 3);
  for (let f = 0; f < nf; f += 1) {
    const [a, b, c] = [0, 1, 2].map((k) => index[f * 3 + k] * 3), u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    fn[f * 3] = u[1] * v[2] - u[2] * v[1]; fn[f * 3 + 1] = u[2] * v[0] - u[0] * v[2]; fn[f * 3 + 2] = u[0] * v[1] - u[1] * v[0];
    for (let k = 0; k < 3; k += 1) at[index[f * 3 + k]].push(f);
  }
  const len = (i) => Math.hypot(fn[i * 3], fn[i * 3 + 1], fn[i * 3 + 2]) || 1e-12;
  for (let i = 0; i < index.length; i += 1) {
    const f = (i / 3) | 0, s = [0, 0, 0], lf = len(f);
    for (const g of at[index[i]]) { const d = (fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2]) / lf / len(g); if (g === f || d > crease) for (let k = 0; k < 3; k += 1) s[k] += fn[g * 3 + k]; }
    const l = Math.hypot(...s) || 1; for (let k = 0; k < 3; k += 1) out[i * 3 + k] = s[k] / l;
  }
  return out;
}
