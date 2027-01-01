// 言語の切り替え。画面に出た日本語を、訳の表（lang/en.json など）と照らし合わせて置きかえる
//   元の画面の部品は日本語のまま。日本語のときは何もしない。作りかけは消えない（ページを読み直さない）
//   表の書き方：{} は変わる所（訳では {0} {1} と番号で置く。順番を変えてよい）、<b>…</b> は太字やリンク
//   人が付けた名前など、訳さない所は translate="no" を付ける
(() => {
  const LANGS = [['ja', '日本語'], ['en', 'English'], ['zh', '简体中文'], ['id', 'Bahasa Indonesia']], HTML = { ja: 'ja', en: 'en', zh: 'zh-CN', id: 'id' }, KEY = 'ugc-lang', root = document.documentElement;
  const JP = /[ぁ-んァ-ヶ一-龥々]/, INLINE = new Set(['B', 'A', 'BR', 'WBR', 'U', 'EM', 'STRONG']), SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS']), ATTR = ['placeholder', 'title', 'aria-label', 'alt'];
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return ''; } };
  let now = LANGS.some(([k]) => k === saved()) ? saved() : 'ja', dict = null, rules = [], memo = new Map(); const miss = new Set();

  // ---- 文を訳す
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function load(table) {
    dict = new Map(); rules = []; memo = new Map(); miss.clear();
    for (const [k, v] of Object.entries(table)) if (!k.includes('{}')) dict.set(k, v); else { const bits = k.split('{}'), own = bits.join(''); if (JP.test(own)) rules.push({ n: own.length, re: new RegExp(`^${bits.map(esc).join('([\\s\\S]*?)')}$`), v, bits }); }
    rules.sort((a, b) => b.n - a.n);
  }
  const fill = (v, got) => v.replace(/\{(\d)\}/g, (_, i) => got[i] ?? '');
  const SEP = /(<[^>]+>|[。！？!?]\s*|[・、，,／/：:；（）()「」『』→＋+×|]|\s+)/, PUNCT = { '。': '. ', '！': '! ', '？': '? ', '・': ', ', '、': ', ', '，': ', ', '／': ' / ', '：': ': ', '（': ' (', '）': ')', '「': '“', '」': '”', '『': '“', '』': '”', '→': ' → ', '＋': ' + ' };
  function find(s) { // 訳せなければ null
    if (!JP.test(s)) return now === 'zh' ? s : s.replace(/[：（）・、]/g, (c) => PUNCT[c]); if (memo.has(s)) return memo.get(s); let out = dict.get(s) ?? null;
    if (out === null) { memo.set(s, null); let spare = null;
      for (const r of rules) { if (!r.bits.every((b) => s.includes(b))) continue; const m = r.re.exec(s); if (!m) continue; const got = m.slice(1).map((g) => say(g)); if (got.every((g) => g !== null)) { out = fill(r.v, got); break; } spare ??= [r, m]; }
      if (out === null) out = bits(s);
      if (out === null && spare && spare[0].n > 2) out = fill(spare[0].v, spare[1].slice(1).map((g) => say(g) ?? g)); // 中に人の付けた名前などが入っている
    }
    memo.set(s, out); return out;
  }
  const say = (s) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), r = m[2] ? find(m[2]) : ''; return r === null ? null : m[1] + r + m[3]; };
  function bits(s) { // 「頭・左手」「〇〇。△△。」のように、つないだだけの文
    const parts = s.split(/(<[^>]+>)/); if (parts.length > 1) { const r = parts.map((p, i) => (i % 2 || !p.trim() ? p : say(p))); if (r.every((x) => x !== null)) return r.join(''); } // 太字の前後で分ける
    const list = s.split(SEP); if (list.length < 3) return null; const ends = []; let acc = '';
    for (const c of list) { acc += c; if (/^[。！？!?]/.test(c) && c) { ends.push(acc); acc = ''; } } if (acc.trim()) ends.push(acc);
    if (ends.length > 1) { const r = ends.map((e) => say(e.trim())); if (r.every((x) => x !== null)) return r.join(now === 'zh' ? '' : ' '); }
    const r = list.map((c, i) => (i % 2 ? (now === 'zh' ? c : PUNCT[c] ?? c) : c ? say(c) : '')); return r.every((x) => x !== null) ? r.join('').replace(/ {2,}/g, ' ').trimStart() : null;
  }
  const t = (s) => { if (now === 'ja' || !dict || !s) return s; const r = say(s); if (r === null) { miss.add(s); return s; } return r; };
  const word = (s) => (now === 'ja' || !dict ? s : dict.get(s) ?? s); // 名前の欄など。表にそのままある言葉だけ
  const lines = (s) => (now === 'ja' || !dict ? s : s.split('\n').map((l) => (l[0] === '・' && say(l) === null ? `・${t(l.slice(1))}` : t(l))).join('\n')); // 何行もある、コピー用の文

  // ---- 画面の文を、文のまとまりごとに取り出す
  const plain = (n) => n.nodeType === 3 || (n.nodeType === 1 && INLINE.has(n.tagName) && !n.classList.contains('btn') && n.getAttribute('translate') !== 'no' && [...n.childNodes].every(plain));
  const text = (n) => (n.nodeType === 3 ? n.data : n.tagName === 'WBR' ? '' : n.tagName === 'BR' ? '<br>' : `<${n.tagName.toLowerCase()}>${[...n.childNodes].map(text).join('')}</${n.tagName.toLowerCase()}>`);
  const tidy = (s) => s.replace(/\s+/g, ' ');
  function runs(el) { const out = []; let run = []; const end = () => { if (run.length && run.some((n) => n.nodeType === 3 ? n.data.trim() : n.textContent.trim())) out.push(run); run = []; }; for (const n of el.childNodes) { if (n.nodeType === 8) continue; if (plain(n)) run.push(n); else end(); } end();
    return out.map((r) => { let a = 0, b = r.length; const empty = (n) => (n.nodeType === 3 ? !n.data.trim() : !n.textContent.trim()); while (empty(r[a])) a++; while (empty(r[b - 1])) b--; return r.slice(a, b); }); }
  const snap = (n) => (n.nodeType === 3 ? { n, t: n.data } : { n, kids: [...n.childNodes].map(snap) });
  const back = (s) => { if (s.kids) { s.kids.forEach(back); s.n.replaceChildren(...s.kids.map((k) => k.n)); } else s.n.data = s.t; };
  const done = new WeakMap(), owner = new WeakMap(), attrs = new WeakMap(); // 元の文の控え
  const own = (s) => { if (s.kids) { owner.set(s.n, s); s.kids.forEach(own); } };

  function build(html, pool) { // 訳した文を部品にする。太字やリンクは、元の部品をそのまま使い回す
    const top = []; const stack = [top];
    for (const c of html.split(/(<\/?(?:b|a|u|em|strong|br)>)/)) { if (!c) continue; const m = /^<(\/?)(\w+)>$/.exec(c); if (!m) { stack.at(-1).push(document.createTextNode(c)); continue; } if (m[1]) { if (stack.length > 1) { const kids = stack.pop(), e = stack.at(-1).at(-1); e.replaceChildren(...kids); } continue; }
      const tag = m[2].toUpperCase(), e = (pool[tag] || []).shift() || document.createElement(m[2]); stack.at(-1).push(e); if (tag !== 'BR') stack.push([]); }
    while (stack.length > 1) { const kids = stack.pop(); stack.at(-1).at(-1).replaceChildren(...kids); } return top;
  }
  function put(el, run) {
    if (run.length === 1 && run[0].nodeType === 1 && run[0].tagName !== 'BR') return kids(run[0]); // 太字だけ、リンクだけ
    const s = tidy(run.map(text).join('')); if (!JP.test(s)) return; const r = t(s.trim()); if (r === s.trim()) return;
    const shot = run.map(snap), list = done.get(el) || [], lead = /^\s/.test(s) ? ' ' : '', tail = /\s$/.test(s) ? ' ' : ''; shot.forEach(own);
    if (run.length === 1) { run[0].data = lead + r + tail; list.push({ shot, out: [run[0]], s: run[0].data }); done.set(el, list); return; }
    const pool = {}; const gather = (n) => { if (n.nodeType === 1) { (pool[n.tagName] ||= []).push(n); [...n.childNodes].forEach(gather); } }; run.forEach(gather);
    const mark = document.createComment(''); run[0].before(mark); const out = build(lead + r + tail, pool); mark.before(...out); mark.remove(); for (const n of run) if (!out.includes(n) && !out.some((o) => o.contains(n))) n.remove();
    list.push({ shot, out, s: out.map(text).join('') }); done.set(el, list);
  }
  function kids(el) { // el のすぐ下の文
    const list = (done.get(el) || []).filter((d) => d.out.every((n) => n.parentNode === el) && d.out.map(text).join('') === d.s); if (done.has(el)) done.set(el, list);
    const kept = new Set(list.flatMap((d) => d.out)); for (const run of runs(el)) if (!run.some((n) => kept.has(n))) put(el, run);
  }
  function attr(el) { for (const a of ATTR) { const v = el.getAttribute(a); if (!v || !JP.test(v)) continue; const o = attrs.get(el) || {}; if (o[a]?.out === v) continue; const r = t(v); if (r !== v) { o[a] = { was: v, out: r }; attrs.set(el, o); el.setAttribute(a, r); } } }
  const off = (el) => !!el.closest('[translate=no], script, style, textarea');
  function walk(el) { if (el.getAttribute('translate') === 'no') return; attr(el); if (SKIP.has(el.tagName)) return; kids(el); for (const c of el.children) if (!plain(c) || c.children.length) walk(c); else attr(c); }
  function restore() { // 日本語に戻す
    for (const el of document.querySelectorAll('*')) { const a = attrs.get(el); if (a) { for (const k in a) if (el.getAttribute(k) === a[k].out) el.setAttribute(k, a[k].was); attrs.delete(el); } }
    const all = [...document.querySelectorAll('*')].filter((el) => done.has(el)); for (const el of all.reverse()) { for (const d of done.get(el)) { if (!d.out.length || d.out.some((n) => n.parentNode !== el)) continue; const mark = document.createComment(''); d.out[0].before(mark); d.out.forEach((n) => n.remove()); d.shot.forEach(back); mark.before(...d.shot.map((s) => s.n)); mark.remove(); } done.delete(el); }
  }

  // ---- 画面が変わるたびに、変わった所だけ訳す
  const seen = new MutationObserver((list) => {
    if (now === 'ja' || !dict) return; const at = new Set(), added = new Set(), at2 = new Set();
    for (const m of list) { if (m.type === 'attributes') { at2.add(m.target); continue; } const el = m.type === 'characterData' ? m.target.parentElement : m.target; if (el) at.add(el); m.addedNodes?.forEach((n) => { if (n.nodeType === 1) added.add(n); }); }
    for (const el of at2) if (el.isConnected && !off(el)) attr(el);
    for (const el of added) if (el.isConnected && !off(el)) { if (!plain(el) || el.childElementCount) walk(el); else attr(el); }
    for (const el of at) { if (!el.isConnected || off(el) || el.nodeType !== 1) continue; const o = owner.get(el); if (o) { const s = snap(el); o.kids = s.kids; kids(el); continue; } let u = el; while (u.parentElement && INLINE.has(u.tagName) && plain(u)) u = u.parentElement; kids(u); if (u !== el) kids(el); }
    title(); seen.takeRecords();
  });
  let was = ''; const title = () => { if (!was) was = document.title; document.title = now === 'ja' ? was : t(was); };
  const redo = () => { root.lang = HTML[now]; if (now !== 'ja' && dict && document.body) walk(document.body); title(); seen.takeRecords(); };
  const watch = () => seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
  const ready = new Promise((r) => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r, { once: true }); else r(); });

  const get = async (k) => { const r = await fetch(`lang/${k}.json`); if (!r.ok) throw new Error(r.status); return r.json(); };
  async function change(k) {
    const table = k === 'ja' ? null : await get(k); await ready; seen.disconnect(); if (now !== 'ja') restore(); now = k; dict = null; if (table) load(table);
    try { localStorage.setItem(KEY, k); } catch { /* 覚えられない設定のブラウザ */ } redo(); watch(); dispatchEvent(new Event('ugc-lang'));
  }

  // ---- Language ボタン（どの言語でも「Language」のまま）
  function menu(btn) {
    const old = document.querySelector('.langmenu'); if (old) return old.remove();
    const m = document.createElement('div'); m.className = 'langmenu'; m.setAttribute('role', 'menu'); m.setAttribute('translate', 'no'); m.innerHTML = LANGS.map(([k, n]) => `<button role="menuitemradio" data-lang="${k}" lang="${HTML[k]}" aria-checked="${k === now}">${n}</button>`).join('');
    document.body.append(m); const b = btn.getBoundingClientRect(); m.style.top = `${b.bottom + 6}px`; m.style.left = `${Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, b.left))}px`; btn.setAttribute('aria-expanded', 'true'); m.querySelector('[aria-checked=true]').focus();
    const shut = (e) => { if (e?.type === 'keydown' && e.key !== 'Escape') return; if (e?.type === 'pointerdown' && (m.contains(e.target) || btn.contains(e.target))) return; m.remove(); gone(); }, gone = () => { btn.setAttribute('aria-expanded', 'false'); removeEventListener('pointerdown', shut, true); removeEventListener('keydown', shut, true); };
    addEventListener('pointerdown', shut, true); addEventListener('keydown', shut, true);
    m.onclick = async (e) => { const k = e.target.closest('[data-lang]')?.dataset.lang; if (!k) return; shut(); btn.focus(); if (k === now) return; btn.disabled = true; try { await change(k); } catch { const box = document.getElementById('toast'); if (box) { box.textContent = '言語を切り替えられませんでした。電波の良い所で、もう一度お試しください。'; box.hidden = false; setTimeout(() => { box.hidden = true; }, 4000); } } btn.disabled = false; };
  }
  ready.then(() => { for (const b of document.querySelectorAll('#lang')) b.onclick = () => menu(b); });

  // 公式のモデルプレビューは、選んだ言語の画面で開く（インドネシア語は公式に無いので英語）
  document.addEventListener('click', (e) => { const a = e.target.closest?.('a[href*="equipment_webgl"]'); if (a) a.href = a.href.replace(/lang=\w+/, `lang=${{ id: 'en' }[now] || now}`); }, true);

  window.UGCLang = { t, word, lines, miss, change, runs, text, tidy, plain, load, get now() { return now; }, ATTR, SKIP };
  if (now === 'ja') ready.then(watch);
  else { // 訳が届くまで、日本語を見せない（届かなければ日本語で出す）
    const want = now; root.classList.add('langwait'); const show = () => root.classList.remove('langwait'), late = setTimeout(show, 4000);
    Promise.all([get(want), ready]).then(([table]) => { load(table); redo(); watch(); }).catch(() => { now = 'ja'; redo(); watch(); }).finally(() => { clearTimeout(late); show(); });
  }
})();
