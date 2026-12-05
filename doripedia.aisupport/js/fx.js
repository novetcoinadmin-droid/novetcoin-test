// テキスト演出

const GLYPHS = 'アイウエオカキクケコサシスセソ01#<>/[]=+*ABCDEF';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 文字列をランダムな記号から復号するように表示する
export function decodeText(el, text, duration = 700) {
  if (reduceMotion) { el.textContent = text; return; }
  const chars = [...text];
  const t0 = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / duration);
    const done = Math.floor(chars.length * t);
    el.textContent = chars
      .map((c, i) => (i < done || c === ' ' || c === '\n' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
      .join('');
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// タイプライター表示（前回分は中断）
const typing = new WeakMap();
export function typeText(el, text, cps = 45) {
  typing.get(el)?.();
  if (reduceMotion) { el.textContent = text; return; }
  let i = 0;
  let stopped = false;
  el.classList.add('caret');
  const id = setInterval(() => {
    if (stopped) return;
    i = Math.min(text.length, i + 2);
    el.textContent = text.slice(0, i);
    if (i >= text.length) { clearInterval(id); el.classList.remove('caret'); }
  }, 2000 / cps);
  typing.set(el, () => { stopped = true; clearInterval(id); el.classList.remove('caret'); });
}
