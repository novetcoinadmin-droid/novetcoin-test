// 仕上げの調整：陰影・つやの強さと、色の調整。it.look = { shade, light, vivid, crisp, hue, pal }（どれも、触っていなければ無い）
//   もとの絵は変えず、毎回ここで計算して重ねる。だから、あとで何度でも戻せる
import { recolor } from './match.js';

export const LOOK = [['shade', '陰影・つや', 0, 1, 1], ['light', '明るさ', -1, 1, 0], ['vivid', 'あざやかさ', -1, 1, 0], ['crisp', 'メリハリ', -1, 1, 0], ['hue', '色合い', -180, 180, 0]]; // [名前, 表示, 最小, 最大, はじめの値]
export const lookOf = (it) => Object.fromEntries(LOOK.map(([k, , , , d]) => [k, it.look?.[k] ?? d]));
export const lookShow = (k, v) => (k === 'hue' ? `${v > 0 ? '+' : ''}${v}°` : `${k !== 'shade' && v > 0 ? '+' : ''}${Math.round(v * 100)}${k === 'shade' ? '%' : ''}`);

export function graded(a, it) {
  const { shade, light, vivid, crisp, hue } = lookOf(it), pal = it.look?.pal, tone = light || vivid || crisp || hue; if (it.plain || ((!a.rich || !shade) && !tone && !pal)) return a.canvas;
  const out = document.createElement('canvas'), W = out.width = a.canvas.width, H = out.height = a.canvas.height, c = out.getContext('2d', { willReadFrequently: true }); c.drawImage(a.canvas, 0, 0);
  if (a.rich && shade) { c.globalAlpha = shade; c.drawImage(a.rich, 0, 0, W, H); c.globalAlpha = 1; }
  if (!tone && !pal) return out;
  const h = it.fit ? Math.round((H * 496) / 512) : H, img = c.getImageData(0, 0, W, h), d = img.data; // 服の下地の色（下のはしの帯）は変えない
  if (pal) recolor(d, pal); // 参考画像の色に合わせる（match.js）
  if (!tone) { c.putImageData(img, 0, 0); return out; }
  const s = vivid < 0 ? 1 + vivid : 1 + vivid * 1.5, t = (hue * Math.PI) / 180, C = Math.cos(t), S = Math.sin(t), L = [0.213, 0.715, 0.072];
  const turn = [[L[0] + C * (1 - L[0]) - S * L[0], L[1] - C * L[1] - S * L[1], L[2] - C * L[2] + S * (1 - L[2])], [L[0] - C * L[0] + S * 0.143, L[1] + C * (1 - L[1]) + S * 0.14, L[2] - C * L[2] - S * 0.283], [L[0] - C * L[0] - S * (1 - L[0]), L[1] - C * L[1] + S * L[1], L[2] + C * (1 - L[2]) + S * L[2]]];
  const m = turn.map((r) => r.map((v, k) => v * s + L[k] * (1 - s))); // 色合いを回してから、あざやかさを変える
  const g = 2 ** -light, q = 2 ** (crisp * 0.9), curve = Uint8ClampedArray.from({ length: 256 }, (_, i) => { const x = i / 255, y = x < 0.5 ? 0.5 * (2 * x) ** q : 1 - 0.5 * (2 - 2 * x) ** q; return Math.round(255 * y ** g); }); // 真っ白と真っ黒は、そのまま残る
  const lim = (v) => (v < 0 ? 0 : v > 255 ? 255 : v + 0.5 | 0);
  for (let i = 0; i < d.length; i += 4) { const r = d[i], e = d[i + 1], b = d[i + 2]; for (let k = 0; k < 3; k += 1) d[i + k] = curve[lim(m[k][0] * r + m[k][1] * e + m[k][2] * b)]; }
  c.putImageData(img, 0, 0); return out;
}
