// 公式規格のチェック（README_UGC.md 8.1）
export const LIMIT = { triangles: 2000, longest: 0.2, sum: 0.3, texture: 512 };

export function checkSpec(mesh, tex) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 1) { const v = mesh.positions[i] / 100, a = i % 3; lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }
  const size = hi.map((v, i) => v - lo[i]), sum = size[0] + size[1] + size[2], longest = Math.max(...size), tris = mesh.index.length / 3;
  return [
    { label: 'ポリゴン数', value: `${tris.toLocaleString()} / ${LIMIT.triangles.toLocaleString()}`, ok: tris > 0 && tris <= LIMIT.triangles },
    { label: 'いちばん長い辺', value: `${longest.toFixed(3)} / ${LIMIT.longest.toFixed(3)}`, ok: longest <= LIMIT.longest },
    { label: '3辺の合計', value: `${sum.toFixed(3)} / ${LIMIT.sum.toFixed(3)}`, ok: sum <= LIMIT.sum },
    { label: '画像の大きさ', value: `${tex.width}×${tex.height} / ${LIMIT.texture}×${LIMIT.texture}`, ok: tex.width <= LIMIT.texture && tex.height <= LIMIT.texture },
  ];
}
