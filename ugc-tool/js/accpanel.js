// アクセサリーの画面。小物を選ぶ → 装備と向き → 場所 → 見た目 → 保存。保存するまで、装備には入れない
//   矢印つきのガイドは、いつも「次に押す所」のすぐ上に1つだけ出す
import { SLOTS, slotOf } from './data.js';
import { ACCS, isAcc } from './acc.js';
import { MAX_ACC, MAX_FILE, anchor, accTris, roomFor, dressed } from './join.js';
import { unbakeDir } from './assets.js';
import { finish } from './stickers.js';
import { TIPS, tell } from './tips.js';

const STEPS = ['小物を選ぶ', '装備と<wbr>向き', '場所を<wbr>決める', '見た目を<wbr>整える', '保存'];
const WAYS = [['front', '正面'], ['back', '背面'], ['right', '右'], ['left', '左'], ['top', '上'], ['under', '下']];
const COLORS = ['#d8385e', '#f0508c', '#e8b23a', '#35c08a', '#2f7fe8', '#a63bea', '#2a2433', '#f3ecf4'];
const pct = (v) => `${Math.round(v * 100)}%`, cm = (v) => (v > 0 ? '+' : '') + Number(v).toFixed(2), deg = (v) => `${v}°`;
const TIP = TIPS.acc;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const clone = (x) => JSON.parse(JSON.stringify(x));

// app：編集画面の道具（state, viewer, panel, change, refresh, redraw, toast, openFile, tool, endTool, spec, pics）
export function accessories(app) {
  let a = null; // { step, src: 選んだ小物, slot: つなげる装備, way: 向き, draft: 保存前の小物, edit: 直している番号, picking: ファイルを選んでいる }
  const items = () => app.state.items, listOf = (id) => items()[id]?.acc || [], hosts = () => SLOTS.filter((s) => items()[s.id]);
  const others = () => listOf(a.slot).filter((x, i) => i !== a.edit);
  const start = () => { a = { step: 1, src: null, slot: '', way: '', draft: null, edit: -1, picking: false }; };
  const fresh = (src) => ({ asset: src.asset, name: src.name, color: src.color, mode: isAcc(src.asset) ? 'flat' : 'stand', at: null, s: isAcc(src.asset) ? 0.6 : 1, d: [0, 0, 0], r: [0, 0, 0], ...ACCS.find((x) => x.id === src.asset)?.fit, ...(isAcc(src.asset) ? {} : { tri: 800 }) });
  // 足せないときの理由
  const full = () => { const l = others(); if (l.length >= MAX_ACC) return `1つの装備に付けられる小物は、${MAX_ACC}個までです。`; if (!isAcc(a.src.asset) && l.filter((x) => !isAcc(x.asset)).length >= MAX_FILE) return `読み込んだ3Dは、1つの装備に${MAX_FILE}個までです。`; if (isAcc(a.src.asset) ? accTris({ asset: a.src.asset }) > roomFor(l) : roomFor(l) < 200) return 'ポリゴン数の上限（2,000）を超えるため、これ以上は付けられません。付けた小物を外すか、読み込んだ3Dのポリゴン数を減らしてください。'; return ''; };
  const bar = () => `<ol class="stepper five">${STEPS.map((n, i) => `<li><button data-astep="${i + 1}" ${i + 1 <= a.step ? '' : 'disabled'} ${i + 1 === a.step ? 'aria-current="step"' : ''} class="${i + 1 < a.step ? 'past' : ''}"><i>${i + 1}</i><span>${n}</span></button></li>`).join('')}</ol>`;
  const foot = (say, label, off = false) => `<div class="next">${say ? tell(say) : ''}<button class="btn ${off ? '' : 'main'}" id="accNext" ${off ? 'disabled' : ''}>${label}</button></div>`;
  const nameOf = () => esc(a.src.name), hostName = () => slotOf(a.slot).name;

  const pages = {
    1() {
      const none = !hosts().length, got = hosts().flatMap((s) => listOf(s.id).map((x, i) => `<li><span class="pic" data-pic="${x.asset}"></span><span><b>${s.name}</b>：${esc(x.name)}</span><button class="btn small" data-aedit="${s.id}|${i}">直す</button><button class="btn small" data-adel="${s.id}|${i}">外す</button></li>`)).join('');
      return `<h2>アクセサリー：小物を選ぶ</h2><p class="note">頭や足などの装備につなげる小物です。つなげると、装備と1つになります。</p>
        ${none ? '<p class="warn">つなげる装備がまだありません。先に、頭や身体などの装備を作ってください。</p>' : ''}
        ${got ? `<h3>付けた小物</h3><ul class="accs">${got}</ul><h3>新しく付ける</h3>` : ''}
        ${a.src || none ? '' : tell(TIP.pick)}
        <div class="cards tpl acc">${ACCS.map((x) => `<button class="card" data-asrc="${x.id}" aria-pressed="${a.src?.asset === x.id}"><span class="pic" data-pic="${x.id}"></span><span class="txt"><b>${x.name}</b></span></button>`).join('')}</div>
        <button class="btn lasso" id="accFile">自分の3Dファイルを使う</button><p class="note">髪型の3Dに帽子の3Dを重ねるときなどに使います。</p>${a.src && !isAcc(a.src.asset) ? `<p class="hint">選んだファイル：${nameOf()}</p>` : ''}
        ${foot(a.src && !none ? TIP.ok : '', a.src ? `「${nameOf()}」に決める` : 'この小物に決める', !a.src || none)}`;
    },
    2() {
      const why = a.slot ? full() : '';
      return `<h2>${nameOf()}：つなげる装備と向き</h2>
        ${a.slot ? '' : tell(TIP.host)}<div class="hosts" role="group" aria-label="つなげる装備">${SLOTS.filter((s) => !s.soon).map((s) => `<button data-ahost="${s.id}" ${items()[s.id] && (a.edit < 0 || a.slot === s.id) ? '' : 'disabled'} aria-pressed="${a.slot === s.id}"><b>${s.name}</b><small>${items()[s.id] ? (listOf(s.id).length ? `小物 ${listOf(s.id).length}` : '制作中') : '空き'}</small></button>`).join('')}</div>
        ${why ? `<p class="warn" role="alert">${why}</p>` : a.slot ? `<h3>装備の向き</h3><p class="note">小物を付けたい面を、手前に向けます。画面を指やマウスで回しても決められます。</p>${a.way ? '' : tell(TIP.way)}<div class="hosts six" role="group" aria-label="装備の向き">${WAYS.map(([k, n]) => `<button data-away="${k}" aria-pressed="${a.way === k}"><b>${n}</b></button>`).join('')}</div>${a.way === 'free' ? '<p class="hint">自分で回した向きを使います。</p>' : ''}` : ''}
        ${foot(a.way && !why ? TIP.ok : '', 'この装備と向きに決める', !a.way || !!why)}`;
    },
    3() {
      return `<h2>${hostName()}＋${nameOf()}：付ける場所</h2><p class="note">画面の装備を押すと、そこに小物が付きます。何度でも押し直せます。回すと、ほかの面にも付けられます。</p>
        ${a.draft?.at ? '<p class="hint">付ける場所が決まりました。</p>' : '<p class="hint">画面の装備を押して、付ける場所をきめてください。</p>'}
        ${foot(a.draft?.at ? TIP.ok : '', 'この場所に決める', !a.draft?.at)}`;
    },
    4() {
      const d = a.draft, row = (n, key, i, lo, hi, st, show) => { const v = i === '' ? d[key] : d[key][i]; return `<label class="row"><span>${n}</span><input type="range" data-acc="${key}" data-ai="${i}" min="${lo}" max="${hi}" step="${st}" value="${v}"><output>${show(v)}</output></label>`; }, max = d.tri ? Math.max(200, Math.min(1400, Math.floor((roomFor(others())) / 50) * 50)) : 0;
      return `<h2>${hostName()}＋${nameOf()}：見た目</h2><p class="note">装備に付いた状態です。まだ保存されていません。</p>
        ${isAcc(d.asset) ? `<h3>色</h3><div class="swatches">${[...new Set([ACCS.find((x) => x.id === d.asset).color, ...COLORS])].map((c) => `<button class="sw" data-acol="${c}" style="background:${c}" aria-pressed="${d.color === c}" aria-label="色 ${c}"></button>`).join('')}<label class="sw-any"><input type="color" id="accColor" value="${d.color}">好きな色</label></div>` : ''}
        <h3>大きさ</h3>${row('大きさ', 's', '', 0.2, 4, 0.01, pct)}
        <h3>位置</h3>${row('左右', 'd', 0, -4, 4, 0.05, cm)}${row('上下', 'd', 1, -4, 4, 0.05, cm)}${row('浮かせる', 'd', 2, -4, 4, 0.05, cm)}
        <h3>向き</h3><span class="seg wide" role="group" aria-label="付け方">${[['flat', '面に沿わせる'], ['stand', 'まっすぐ向ける']].map(([k, n]) => `<button data-amode="${k}" aria-pressed="${d.mode === k}">${n}</button>`).join('')}</span>${row('かたむける', 'r', 2, -180, 180, 1, deg)}${row('縦に回す', 'r', 0, -180, 180, 1, deg)}${row('横に回す', 'r', 1, -180, 180, 1, deg)}
        ${d.tri ? `<h3>ポリゴン数の分け方</h3>${row('この3D', 'tri', '', 200, max, 50, (v) => `${v}`)}<p class="note">装備と合わせて2,000までです。増やすとこの3Dが、減らすと${hostName()}の装備が細かくなります。</p>` : ''}
        ${foot(TIP.ok, 'この見た目に決める')}`;
    },
    5() {
      return `<h2>${hostName()}＋${nameOf()}：保存</h2><p class="note">「保存する」を押すと、${hostName()}の装備に小物が入ります。あとから直したり、外したりできます。</p>
        <h3>公式規格（小物まで合わせた数）</h3><ul class="spec" id="accSpec"></ul><p class="note" id="accThin" hidden></p>
        <div class="acts"><button class="btn small" id="accQuit">保存せずにやめる</button></div>
        ${foot(TIP.save, '保存する')}`;
    },
  };

  // 画面の上の帯
  function stageBar() {
    if (a.step === 2) return a.way ? TIP.bar.turned : TIP.way; if (a.step === 3) return a.draft?.at ? TIP.bar.placed : TIP.bar.place; return a.step === 4 ? TIP.bar.look : TIP.bar.save;
  }
  function draw() {
    const p = app.panel, top = p.scrollTop; if (a.slot && !items()[a.slot]) start();
    p.innerHTML = bar() + pages[a.step](); app.pics(p); p.scrollTop = a.keep ? top : 0; a.keep = true;
    if (a.step === 5) spec();
    const t = p.querySelector('.tell'), foot = p.querySelector('.next'); // ガイドが隠れているときは、見える所まで動かす
    if (t && !foot.contains(t)) { const r = t.getBoundingClientRect(), v = p.getBoundingClientRect(), low = foot.getBoundingClientRect().top - 110; if (r.top < v.top || r.bottom > low) p.scrollTop += r.top - v.top - 12; }
  }
  async function spec() {
    const it = { ...items()[a.slot], acc: merged() }, slot = a.slot, list = await app.spec(slot, it).catch(() => null), d = await dressed(it, slot).catch(() => null), el = app.panel.querySelector('#accSpec'); if (!el || !list) return;
    el.innerHTML = list.map((c) => `<li><span>${c.label}</span><span class="${c.ok ? 'ok' : 'ng'}">${c.value} ${c.ok ? '○' : '×'}</span></li>`).join('');
    const t = app.panel.querySelector('#accThin'), bad = list.some((c) => !c.ok); t.hidden = !bad && !(d?.host < d?.before); t.className = bad ? 'warn' : 'note'; t.textContent = bad ? '規格を超えています。このままだと書き出せません。小物を小さくするか、位置を直してください。' : `上限に収めるため、装備の側を ${d.before.toLocaleString()} → ${d.host.toLocaleString()} ポリゴンに減らしています。`;
  }
  const merged = () => { const l = [...listOf(a.slot)]; if (!a.draft?.at) return l; if (a.edit >= 0) l[a.edit] = a.draft; else l.push(a.draft); return l; };
  function go(n) { a.step = n; a.keep = false; if (n === 1) { app.endTool(true); app.viewer?.focus(app.state.slot); } else app.tool(); app.refresh(); app.redraw(); }
  function pickHost(id) { const same = a.slot === id; a.slot = id; if (!same) { a.way = ''; if (a.draft) a.draft = { ...a.draft, at: null }; } app.state.slot = id; app.state.pick = 0; app.tool(true); app.refresh(); app.redraw(); }

  const api = {
    get on() { return !!a; }, get picking() { return !!a?.picking; }, get solo() { return !!a && a.step > 1 && !!a.slot; }, get placed() { return !!a?.draft?.at; }, get aiming() { return a?.step === 3 && !a.draft?.at; },
    open() { start(); app.redraw(); }, close() { a = null; }, draw, stageBar,
    // 保存前の小物も付けた姿を、画面にだけ見せる
    preview(all) { return a && a.step > 2 && a.draft?.at && all[a.slot] ? { ...all, [a.slot]: { ...all[a.slot], acc: merged() } } : all; },
    useFile(asset, name) { a.picking = false; a.src = { asset, name, color: '' }; a.step = 1; app.redraw(); },
    stopPicking() { if (a) a.picking = false; },
    turned() { if (a?.step === 2 && a.slot && a.way !== 'free') { a.way = 'free'; app.redraw(); app.bar(); } },
    way(dir) { if (a?.step === 2 && a.slot && dir) { a.way = dir; app.redraw(); app.bar(); } },
    async tap(slot, at) {
      if (a?.step !== 3 || slot !== a.slot) return; const it = items()[slot], mesh = (await finish(it, slot)).mesh; if (a?.step !== 3 || a.slot !== slot || at.f * 3 >= mesh.index.length) return;
      a.draft = { ...(a.draft || fresh(a.src)), at: anchor(mesh, at.f, at.b, unbakeDir(it, at.up), unbakeDir(it, at.out)) }; app.refresh(); app.redraw(); app.bar();
    },
    input(el) {
      const d = a?.draft; if (!d) return; if (el.id === 'accColor') { d.color = el.value; return app.later(); } const k = el.dataset.acc; if (!k) return; const v = Number(el.value);
      el.nextElementSibling.textContent = k === 's' ? pct(v) : k === 'd' ? cm(v) : k === 'r' ? deg(v) : `${v}`; if (k === 'tri') return; if (el.dataset.ai === '') d[k] = v; else d[k][el.dataset.ai] = v; app.later();
    },
    changed(el) { if (el.dataset.acc === 'tri' && a?.draft) { a.draft.tri = Number(el.value); app.refresh(); } if (el.id === 'accColor') app.redraw(); },
    async click(e) {
      const q = (k) => e.target.closest(`[data-${k}]`)?.dataset[k], src = q('asrc'), host = q('ahost'), way = q('away'), col = q('acol'), mode = q('amode'), step = q('astep'), ed = q('aedit'), del = q('adel');
      if (src) { const x = ACCS.find((v) => v.id === src); if (a.src?.asset !== src) { a.src = { asset: x.id, name: x.name, color: x.color }; if (a.draft) a.draft = { ...fresh(a.src), at: a.draft.at }; } return app.redraw(); }
      if (host) return pickHost(host);
      if (way) { a.way = way; app.viewer?.turn(way); app.redraw(); return app.bar(); }
      if (step) { if (Number(step) < a.step) go(Number(step)); return; }
      if (col) { a.draft.color = col; app.refresh(); return app.redraw(); }
      if (mode) { a.draft.mode = mode; app.refresh(); return app.redraw(); }
      if (ed) { const [id, i] = ed.split('|'), x = clone(listOf(id)[i]); a = { step: 4, src: { asset: x.asset, name: x.name, color: x.color }, slot: id, way: 'front', draft: x, edit: Number(i), picking: false }; app.state.slot = id; app.state.pick = 0; return go(4); }
      if (del) { const [id, i] = del.split('|'), name = listOf(id)[i].name; start(); app.change(() => { items()[id].acc = listOf(id).filter((x, k) => k !== Number(i)); }); return app.toast(`${slotOf(id).name}から「${name}」を外しました。「元に戻す」で戻せます`); }
      const id = e.target.closest('button')?.id;
      if (id === 'accFile') { a.picking = true; return app.openFile(); }
      if (id === 'accQuit') { const s = a.slot; a = null; app.endTool(true); app.refresh(); app.redraw(); app.viewer?.focus(s); return app.toast('小物は追加していません'); }
      if (id !== 'accNext') return;
      if (a.step < 5) { if (a.step === 2 && !app.viewer) return app.toast('3D表示が使えないため、小物を付けられません'); return go(a.step + 1); }
      const slot = a.slot, l = merged(), name = a.src.name; start(); app.change(() => { items()[slot].acc = l; }); app.endTool(true); app.refresh(); app.redraw(); app.viewer?.focus(slot); app.toast(`${slotOf(slot).name}に「${name}」を付けて保存しました`);
    },
  };
  return api;
}
