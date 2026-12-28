// 軽量化を裏側で動かす。画面側とはメッセージでやり取りする
import { openGLB, LoadError } from './glb.js';
import { lighten } from './lighten.js';

onmessage = async ({ data: { file, slot } }) => {
  try {
    const glb = await openGLB(file);
    postMessage({ step: 'open', triangles: glb.triangles });
    const cache = new Map();
    const pixels = (i, max = 2048) => { const k = `${i}|${max}`; if (!cache.has(k)) cache.set(k, decode(glb, i, max)); return cache.get(k); };
    const r = await lighten(glb, pixels, (step, rate) => postMessage({ step, rate }), slot);
    const look = await vertexColors(r.src, glb.materials, pixels);
    postMessage({ done: { before: r.before, mesh: r.mesh, image: r.image, rich: r.rich, src: { pos: r.src.pos, index: r.src.index, colors: look } } },
      [r.mesh.positions.buffer, r.mesh.index.buffer, r.mesh.normals.buffer, r.mesh.uvs.buffer, r.image.buffer, r.rich.buffer, r.src.pos.buffer, r.src.index.buffer, look.buffer]);
  } catch (e) {
    if (!(e instanceof LoadError)) console.error(e);
    postMessage({ error: e instanceof LoadError ? e.message : '軽くする途中で止まりました。この端末のメモリが足りないか、特別な作りのファイルかもしれません。' });
  }
};

async function decode(glb, i, max) {
  const blob = await glb.image(i);
  let bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  if (k < 1) { bmp.close(); bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', colorSpaceConversion: 'none' }); }
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(bmp, 0, 0, w, h); bmp.close();
  return c.getImageData(0, 0, w, h);
}

// 「軽くする前」を見せるための、頂点ごとの色
async function vertexColors({ pos, uv, mat }, materials, pixels) {
  const out = new Uint8Array(pos.length), img = await Promise.all(materials.map((m) => (m.image === null ? null : pixels(m.image))));
  for (let v = 0; v < pos.length / 3; v += 1) {
    const m = materials[mat[v]], p = m && img[mat[v]], x = uv[v * 2], y = uv[v * 2 + 1];
    const q = p ? (Math.min(p.height - 1, Math.floor((y - Math.floor(y)) * p.height)) * p.width + Math.min(p.width - 1, Math.floor((x - Math.floor(x)) * p.width))) * 4 : 0;
    for (let k = 0; k < 3; k += 1) out[v * 3 + k] = p ? p.data[q + k] * Math.sqrt(m.factor[k]) : m ? 255 * Math.sqrt(m.factor[k]) : 220;
  }
  return out;
}
