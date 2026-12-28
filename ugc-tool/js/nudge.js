// すべてのスライドバーに、数字の入力と ▽△ を付ける。バーを作る側は何もしなくてよい（画面に出たら自動で付く）
//   値はいつもバーが持つ。数字や ▽△ は、バーを動かしたのと同じ合図（input / change）を送るだけ
//   数字の倍率と単位は、となりの output の書き方（100% や 15°）から決める。違うときは、バーに data-f（倍率）と data-u（単位）を書く
const done = new WeakMap(), send = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

function dress(range) {
  if (done.has(range)) return; const row = range.closest('label') || range.parentElement, out = range.nextElementSibling?.tagName === 'OUTPUT' ? range.nextElementSibling : null, say = out?.textContent || '';
  const f = Number(range.dataset.f) || (say.endsWith('%') || 'look' in range.dataset && !say.endsWith('°') ? 100 : 1), u = range.dataset.u ?? (say.endsWith('%') ? '%' : say.endsWith('°') ? '°' : ''), st = Number(range.step) || 1, dec = Math.min(2, (String(+(st * f).toFixed(4)).split('.')[1] || '').length), name = row.querySelector('span')?.textContent || range.getAttribute('aria-label') || row.textContent.trim();
  const box = document.createElement('span'); box.className = 'nudge'; box.innerHTML = `<input type="number" step="${+(st * f).toFixed(4)}" min="${+(range.min * f).toFixed(4)}" max="${+(range.max * f).toFixed(4)}"><i>${u}</i><button type="button" data-by="-1">▽</button><button type="button" data-by="1">△</button>`;
  const num = box.firstElementChild; num.setAttribute('aria-label', `${name}の数値`); box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-label', `${name}を少し${b.dataset.by > 0 ? '増やす' : '減らす'}`));
  const sync = (force) => { if (force || document.activeElement !== num) num.value = +(range.value * f).toFixed(dec); }; done.set(range, sync); sync(true);
  const move = (v) => { const old = range.value; range.value = +v.toFixed(5); if (range.value === old) return false; send(range, 'input'); queueMicrotask(() => sync(true)); return true; };
  range.addEventListener('input', () => queueMicrotask(sync));
  // 数字を打って、確定（Enter か、ほかを押す）したとき
  num.addEventListener('input', (e) => e.stopPropagation());
  num.addEventListener('change', (e) => { e.stopPropagation(); if (num.value.trim() !== '' && Number.isFinite(Number(num.value)) && move(Number(num.value) / f)) send(range, 'change'); sync(true); });
  num.addEventListener('focus', () => num.select());
  // ▽△：押すと1目盛り。押し続けると進み続け、離したときに決まる（「元に戻す」は、ひと押しで1回分）
  let timer = 0, moved = false; const step = (by) => { moved = move(Number(range.value) + by * st) || moved; }, end = () => { clearTimeout(timer); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('blur', end); if (moved) { moved = false; send(range, 'change'); } };
  for (const b of box.querySelectorAll('button')) {
    const by = Number(b.dataset.by);
    b.addEventListener('pointerdown', (e) => { if (e.button) return; end(); if (document.activeElement === num) num.blur(); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('blur', end); step(by); const go = () => { if (!b.isConnected) return end(); step(by); timer = setTimeout(go, 80); }; timer = setTimeout(go, 420); });
    b.addEventListener('click', (e) => { e.preventDefault(); if (!e.detail) { step(by); end(); } }); b.addEventListener('contextmenu', (e) => e.preventDefault()); // detail 0＝キーボードで押したとき
  }
  if (out) out.hidden = true; row.classList.add('nudged'); (out || range).after(box);
}
const scan = (root) => root.querySelectorAll?.('input[type=range]').forEach(dress);
export function startNudge() {
  scan(document);
  new MutationObserver((list) => { for (const m of list) { if (m.target.tagName === 'OUTPUT') { const s = done.get(m.target.previousElementSibling); if (s) s(); } for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('input[type=range]')) dress(n); scan(n); } } }).observe(document.body, { childList: true, subtree: true });
}
