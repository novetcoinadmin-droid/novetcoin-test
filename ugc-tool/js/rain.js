// モデルの後ろに流れる、緑の文字の背景（ドリペディアの案内役ジェスの後ろと同じ雰囲気）
//   装備が見やすいように、まん中は文字を薄くする。1秒に12回だけ描き、見えていない間と、消す・直すなどの作業中は止める
const GLYPHS = [...'アイウエオカキクケコサシスセソ0101#<>/[]=+*ABCDEF'], STEP = 1000 / 12, LEVELS = 8;
const LAYERS = [{ size: 11, gap: 15, alpha: 0.42, speed: [0.25, 0.5], trail: [10, 26] }, { size: 15, gap: 34, alpha: 0.85, speed: [0.4, 0.85], trail: [8, 20] }]; // 奥、手前
const rnd = (a, b) => a + Math.random() * (b - a);

// 文字の絵を、明るさごとに先に作っておく（毎回文字を描くより軽い）
function glyphs(size) {
  const c = document.createElement('canvas'), w = size + 4, x = c.getContext('2d'); c.width = w * GLYPHS.length; c.height = w * (LEVELS + 1); x.font = `700 ${size}px ui-monospace, Menlo, monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let l = 0; l <= LEVELS; l += 1) { x.fillStyle = l === LEVELS ? '#d8fff0' : `rgba(47, 224, 154, ${((l + 1) / LEVELS) ** 1.5})`; GLYPHS.forEach((g, i) => x.fillText(g, (i + 0.5) * w, (l + 0.5) * w)); }
  return { c, w };
}

export function startRain(host) {
  const canvas = document.createElement('canvas'), x = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)'), art = LAYERS.map((l) => glyphs(l.size)); canvas.id = 'rain'; canvas.setAttribute('aria-hidden', 'true'); host.prepend(canvas);
  let W = 0, H = 0, drops = [], last = 0, seen = true, back = null;
  const drop = (l, i, fresh) => { const L = LAYERS[l], n = Math.round(rnd(...L.trail)); return { l, x: (i + 0.5) * L.gap, y: fresh ? rnd(-n, H / L.size) : -rnd(0, 14), v: rnd(...L.speed), n, g: Array.from({ length: n }, () => (Math.random() * GLYPHS.length) | 0) }; };
  // 動かない部分：地の色と、左右に浮かぶ小さな画面
  function base() {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const b = c.getContext('2d'), g = b.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.62); g.addColorStop(0, '#136350'); g.addColorStop(0.45, '#07352c'); g.addColorStop(1, '#010d0b'); b.fillStyle = g; b.fillRect(0, 0, W, H);
    if (W > 700) for (const [px, py, w, h, tilt] of [[0.02, 0.12, 0.13, 0.2, 0.12], [0.85, 0.1, 0.13, 0.17, -0.12], [0.86, 0.52, 0.12, 0.14, -0.06]]) {
      b.save(); b.translate(px * W, py * H); b.transform(1, tilt, 0, 1, 0, tilt < 0 ? -tilt * w * W : 0); b.fillStyle = 'rgba(47, 224, 154, .06)'; b.strokeStyle = 'rgba(94, 255, 200, .4)'; b.lineWidth = 1.5; b.fillRect(0, 0, w * W, h * H); b.strokeRect(0, 0, w * W, h * H);
      b.fillStyle = 'rgba(94, 255, 200, .26)'; for (let y = 14; y < h * H - 10; y += 12) b.fillRect(12, y, (w * W - 24) * rnd(0.25, 0.95), 3); b.restore();
    }
    b.fillStyle = 'rgba(0, 0, 0, .14)'; for (let y = 2; y < H; y += 3) b.fillRect(0, y, W, 1); // 画面の走査線。装備の色が変わらないように、背景だけに入れる
    return c;
  }
  function size() {
    W = canvas.width = host.clientWidth; H = canvas.height = host.clientHeight; if (!W || !H) return;
    drops = LAYERS.flatMap((L, l) => Array.from({ length: Math.ceil(W / L.gap) }, (_, i) => drop(l, i, true))); back = base(); draw(0);
  }
  function draw(move) {
    if (!back) return; x.globalAlpha = 1; x.drawImage(back, 0, 0);
    for (const d of drops) {
      const L = LAYERS[d.l], { c, w } = art[d.l], mid = 1 - 0.72 * Math.exp(-(((d.x - W / 2) / Math.max(130, W * 0.17)) ** 2)); x.globalAlpha = L.alpha * mid; d.y += d.v * move; if (move && Math.random() < 0.3) d.g[(Math.random() * d.n) | 0] = (Math.random() * GLYPHS.length) | 0;
      const top = Math.floor(d.y); for (let k = 0; k < d.n; k += 1) { const y = (top - k) * L.size; if (y < -w || y > H) continue; x.drawImage(c, d.g[(((top - k) % d.n) + d.n) % d.n] * w, (k ? Math.max(0, Math.round((1 - k / d.n) * (LEVELS - 1))) : LEVELS) * w, w, w, d.x - w / 2, y, w, w); }
      if ((top - d.n) * L.size > H) Object.assign(d, drop(d.l, (d.x / L.gap - 0.5) | 0, false));
    }
  }
  const tick = (now) => { requestAnimationFrame(tick); if (now - last < STEP || !seen || still.matches || host.classList.contains('tooling')) return; last = now; draw(1); };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(host); new ResizeObserver(() => { if (host.clientWidth !== W || host.clientHeight !== H) size(); }).observe(host);
  size(); requestAnimationFrame(tick);
}
