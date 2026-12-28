// 背中の見本：羽（自作の形）。原点は公式の取り付け位置（腰の高さ）なので、背中の高さまで上げた座標で作る
const BACK = { y: 3.1, z: -1.25 }; // 取り付け位置から見た、背中の中心（単位 cm、Yが上、+Zが前）

export function buildWings() {
  const positions = [], index = [], normals = [], uvs = [];
  const tri = (p, uv) => {
    const [a, b, c] = p, u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    p.forEach((q, i) => { index.push(positions.length / 3); positions.push(...q); normals.push(...n.map((x) => x / l)); uvs.push(uv[i][0], 1 - uv[i][1]); });
  };
  // 羽根1枚：根元・両わき・先の4点と、少しふくらんだ中央の線。表と裏を作る
  const feather = (side, [bx, by, bz], deg, len, w, tone) => {
    const a = (deg * Math.PI) / 180, d = [Math.cos(a), Math.sin(a)], o = [-d[1], d[0]];
    const at = (t, s, z) => [side * (bx + d[0] * len * t + o[0] * w * s), BACK.y + by + d[1] * len * t + o[1] * w * s, BACK.z + bz - t * 0.5 + z];
    const root = at(0, 0, 0), tip = at(1, 0, 0), l = at(0.55, 1, 0), r = at(0.55, -1, 0), u = tone * 0.5;
    const U = { root: [u + 0.25, 0.04], tip: [u + 0.25, 0.96], l: [u + 0.04, 0.5], r: [u + 0.46, 0.5], m: [u + 0.25, 0.45] };
    for (const f of [1, -1]) {
      const m = at(0.45, 0, f * 0.1);
      for (const [p, q, x, y] of [[root, r, 'root', 'r'], [r, tip, 'r', 'tip'], [tip, l, 'tip', 'l'], [l, root, 'l', 'root']]) f * side > 0 ? tri([m, p, q], [U.m, U[x], U[y]]) : tri([m, q, p], [U.m, U[y], U[x]]);
    }
  };
  for (const side of [1, -1]) {
    const N = 7;
    for (let i = 0; i < N; i += 1) { const k = i / (N - 1); feather(side, [0.35 + k * 2.6, 0.2 + k * 1.7, -k * 0.25 - i * 0.03], -88 + k * 118, 3.3 + Math.sin(k * Math.PI) * 1.1, 0.62, 0); }
    for (let i = 0; i < 4; i += 1) { const k = i / 3; feather(side, [0.25 + k * 2, 0.35 + k * 1.4, 0.12 - k * 0.2], -70 + k * 95, 1.9, 0.5, 1); }
  }
  return { positions, index, normals, uvs };
}

export function paintWings(canvas) {
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  for (const [x, a, b, line] of [[0, '#ffffff', '#7fb8ee', '#4b86c4'], [256, '#fff6da', '#f0c35a', '#b98722']]) {
    const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(x, 0, 256, 512);
    c.strokeStyle = line; c.lineWidth = 6; c.beginPath(); c.moveTo(x + 128, 10); c.lineTo(x + 128, 490); c.stroke();
    c.lineWidth = 2; for (let y = 60; y < 480; y += 34) { c.beginPath(); c.moveTo(x + 24, y + 46); c.lineTo(x + 128, y); c.lineTo(x + 232, y + 46); c.stroke(); }
  }
}
