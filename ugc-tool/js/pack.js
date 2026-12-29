// 装備のデータを、1つのかたまりにまとめる・もとに戻す（端末に保存するファイル、自分用のフォルダ、共有ライブラリで同じ形を使う）
//   中身：'UGC1' ＋ gzip（JSONの長さ・JSON・数字や画像のかたまり）。画面の機能は使わないので、サーバーでもそのまま動く
const MAGIC = [0x55, 0x47, 0x43, 0x31], KINDS = { f32: Float32Array, f64: Float64Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array, i8: Int8Array, i16: Int16Array, px: Uint8ClampedArray };
export const TOO_BIG = 120e6; // 広げたあとの大きさの上限
const bad = () => new Error('このファイルは開けませんでした。このツールで保存したファイルを選んでください。');
// 絵は、すぐ左と上の点との差だけを残すと小さくなる（画質は変わらない）
const W = 512 * 4;
function squeeze(p) { const o = new Uint8Array(p.length); for (let i = 0; i < p.length; i += 1) { const a = i % W >= 4 ? p[i - 4] : 0, b = i >= W ? p[i - W] : 0; o[i] = p[i] - ((a + b) >> 1); } return o; }
function spread(o) { const p = new Uint8ClampedArray(o.length); for (let i = 0; i < o.length; i += 1) { const a = i % W >= 4 ? p[i - 4] : 0, b = i >= W ? p[i - W] : 0; p[i] = (o[i] + ((a + b) >> 1)) & 255; } return p; }

async function through(bytes, stream, limit = Infinity) {
  const r = new Blob([bytes]).stream().pipeThrough(stream).getReader(), list = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > limit) { r.cancel().catch(() => {}); throw new Error('データが大きすぎます。'); } list.push(value); }
  const out = new Uint8Array(n); let at = 0; for (const v of list) { out.set(v, at); at += v.length; } return out;
}
export async function pack(data) {
  const parts = []; let at = 0;
  const put = (kind, bytes, extra) => { const ref = { $: [kind, at, bytes.length, ...(extra ? [extra] : [])] }; parts.push(bytes); at += bytes.length; return ref; };
  const raw = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const walk = async (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Blob) return put('blob', new Uint8Array(await v.arrayBuffer()), v.type);
    if (ArrayBuffer.isView(v)) { if (v.length === 512 * W / 4 * 4 && v.BYTES_PER_ELEMENT === 1) return put('px', squeeze(v)); const k = Object.keys(KINDS).find((n) => n !== 'px' && KINDS[n] === v.constructor) || 'u8'; return put(k, raw(v)); }
    if (Array.isArray(v)) {
      if (v.length > 64 && v.every((x) => typeof x === 'number' && Number.isFinite(x))) return v.every((x) => Number.isInteger(x) && x >= 0 && x < 4294967296) ? put('u32', raw(Uint32Array.from(v)), 'list') : v.every((x) => Math.fround(x) === x) ? put('f32', raw(Float32Array.from(v)), 'list') : put('f64', raw(Float64Array.from(v)), 'list');
      const o = []; for (const x of v) o.push(await walk(x)); return o;
    }
    const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = await walk(x); return o;
  };
  const json = new TextEncoder().encode(JSON.stringify(await walk(data))), body = new Uint8Array(4 + json.length + at); new DataView(body.buffer).setUint32(0, json.length, true); body.set(json, 4);
  let p = 4 + json.length; for (const x of parts) { body.set(x, p); p += x.length; }
  const z = await through(body, new CompressionStream('gzip')), out = new Uint8Array(4 + z.length); out.set(MAGIC); out.set(z, 4); return out;
}
export const isPack = (b) => b.length > 8 && MAGIC.every((v, i) => b[i] === v);
export async function unpack(bytes, limit = TOO_BIG) {
  if (!isPack(bytes)) throw bad();
  let b; try { b = await through(bytes.subarray(4), new DecompressionStream('gzip'), limit); } catch (e) { throw /大きすぎ/.test(e.message) ? e : bad(); }
  try {
    const n = new DataView(b.buffer).getUint32(0, true), from = 4 + n; if (from > b.length) throw bad();
    const walk = (v) => {
      if (v === null || typeof v !== 'object') return v;
      if (Array.isArray(v)) return v.map(walk);
      if (Array.isArray(v.$)) {
        const [kind, at, len, extra] = v.$; if (!Number.isInteger(at) || !Number.isInteger(len) || at < 0 || len < 0 || from + at + len > b.length) throw bad();
        const part = b.slice(from + at, from + at + len); if (kind === 'blob') return new Blob([part], { type: 'image/png' }); if (kind === 'px') return spread(part);
        if (!Object.hasOwn(KINDS, kind)) throw bad(); const a = new KINDS[kind](part.buffer); return extra === 'list' ? Array.from(a) : a;
      }
      return Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__').map(([k, x]) => [k, walk(x)]));
    };
    return walk(JSON.parse(new TextDecoder().decode(b.subarray(4, from))));
  } catch { throw bad(); }
}
