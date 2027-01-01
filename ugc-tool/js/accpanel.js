// アクセサリーの画面。小物を選ぶ → 装備と向き → 場所 → 見た目 → 保存。保存するまで、装備には入れない
//   矢印つきのガイドは、いつも「次に押す所」のすぐ上に1つだけ出す
import { SLOTS, slotOf, TYPES } from './data.js';
import { stock, loadStock, addStock, useStock, dropStock, mine } from './accstock.js';
import { penName, report } from './net.js';
import { ACCS, isAcc } from './acc.js';
import { MAX_ACC, MAX_FILE, anchor, accTris, roomFor, dressed, restOn } from './join.js';
import { unbakeDir } from './assets.js';
import { finish, addImage } from './stickers.js';
import { viewCanvas, viewPixels } from './views.js';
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
  const fresh = (src) => ({ asset: src.asset, name: src.name, color: src.color, mode: isAcc(src.asset) ? 'flat' : 'stand', at: null, s: isAcc(src.asset) ? 0.6 : 1, d: [0, 0, 0], r: [0, 0, 0], ...ACCS.find((x) => x.id === src.asset)?.fit, ...(isAcc(src.asset) ? {} : { tri: 800 }), ...(src.made ? { made: src.made } : {}), ...(src.flat ? { mode: 'flat', s: 0.35, sit: true, ...(src.solid ? { lift: true } : {}) } : {}) });
  // 足せないときの理由
  const full = () => { const l = others(); if (l.length >= MAX_ACC) return `1つの装備に付けられる小物は、${MAX_ACC}個までです。`; if (!isAcc(a.src.asset) && l.filter((x) => !isAcc(x.asset)).length >= MAX_FILE) return `読み込んだ3Dは、1つの装備に${MAX_FILE}個までです。`; if (isAcc(a.src.asset) ? accTris({ asset: a.src.asset }) > roomFor(l) : roomFor(l) < 200) return 'ポリゴン数の上限（2,000）を超えるため、これ以上は付けられません。付けた小物を外すか、読み込んだ3Dのポリゴン数を減らしてください。'; return ''; };
  const bar = () => `<ol class="stepper five">${STEPS.map((n, i) => `<li><button data-astep="${i + 1}" ${i + 1 <= a.step ? '' : 'disabled'} ${i + 1 === a.step ? 'aria-current="step"' : ''} class="${i + 1 < a.step ? 'past' : ''}"><i>${i + 1}</i><span>${n}</span></button></li>`).join('')}</ol>`;
  // どの手順でも、下の決定ボタンのすぐ下に「取り消す」を出す。保存した小物と装備には触らない
  let from = ''; // アクセサリーを開く前に選んでいた装備
  const quit = () => `<button class="btn small" id="accQuit" ${a.naming?.busy ? 'disabled' : ''}>アクセサリーの編集を取り消す</button>`;
  const unsaved = () => (a.naming || (a.make && (a.make.front || a.make.side || a.make.back)) ? '作りかけの小物は消えます。付けてある小物と装備は、そのまま残ります。' : a.edit >= 0 ? (JSON.stringify(a.draft) === JSON.stringify(listOf(a.slot)[a.edit]) ? '' : '今回の直しは消えて、直す前の姿に戻ります。') : a.draft?.at ? 'この小物は、まだ保存していません。取り消すと、付ける前の姿に戻ります。' : '');
  function leave(say) { const s = from || app.state.slot; a = null; app.state.slot = s; app.state.pick = 0; app.endTool(true); app.refresh(); app.redraw(); app.panel.scrollTop = 0; app.viewer?.focus(s); app.toast(say); }
  function cancel() {
    if (a.naming?.busy) return; const say = unsaved(), me = a; if (!say) return leave('装備の編集に戻りました');
    app.ask('アクセサリーの編集を取り消しますか？', say, 'はい、取り消す', 'いいえ、編集を続ける', () => { if (a === me) leave('アクセサリーの編集を取り消しました'); });
  }
  const foot = (say, label, off = false) => `<div class="next">${say ? tell(say) : ''}<button class="btn ${off ? '' : 'main'}" id="accNext" ${off ? 'disabled' : ''}>${label}</button>${quit()}</div>`;
  const nameOf = () => esc(a.src.name), hostName = () => slotOf(a.slot).name;

  // ---- 画像から小物を作る。a.make = { kind: 'flat' 平たい | 'solid' 立体, front, side, back: 絵, hollow: 中の白い所を抜く, thick・bulge: 厚み, busy } ----
  const KINDS = [['solid', '立体の小物', 'リボン、花、鈴、しっぽ、角、ぬいぐるみなど。裏にも厚みがつきます'], ['flat', '平たい飾り', 'ブローチ、バッジ、紋章など。裏は平らになります']];
  const PICS = { flat: [['front', '正面', '必要', 'must'], ['side', '真横', 'あると厚みが正確', '']], solid: [['front', '正面', '必要', 'must'], ['side', '真横', 'あると正確', 'tip'], ['back', '背面', 'あると正確', '']] };
  const SAY = { front: '見せたい面', side: '左右どちらでも', back: '無ければ、裏にも正面の絵が出ます' };
  function makePage() {
    const m = a.make, solid = m.kind === 'solid', key = solid ? 'bulge' : 'thick';
    return `<button class="btn small" id="accList">← 小物の一覧に戻る</button><h2>画像から小物を作る</h2>
      ${m.kind ? '' : tell(TIP.kind)}<span class="seg wide" role="group" aria-label="小物の種類">${KINDS.map(([k, n]) => `<button data-bkind="${k}" aria-pressed="${m.kind === k}">${n}</button>`).join('')}</span>${KINDS.filter(([k]) => !m.kind || m.kind === k).map(([, n, say]) => `<p class="note"><b>${n}</b>：${say}。</p>`).join('')}
      <p class="warn" id="accErr" role="alert" ${m.bad ? '' : 'hidden'}>${esc(m.bad || '')}</p>
      ${m.kind ? `<div class="views">${PICS[m.kind].map(([k, n, need, cls]) => `<div class="view"><b>${n}<small class="${cls}">${need}</small></b><label class="vpic ${m[k] ? 'has' : ''}" ${m[k] ? `data-bpic="${k}"` : ''}><input type="file" data-bview="${k}" accept="image/*" aria-label="${n}の画像を選ぶ">${m[k] ? '' : '<span>＋</span>'}</label>${m[k] ? `<span class="vact"><button class="btn small" data-bdel="${k}">消す</button></span>` : `<small>${SAY[k]}</small>`}</div>`).join('')}</div>
      <p class="note">小物だけが写った、背景が無地か透明の画像を使ってください。市松模様の所は、消えた背景です。</p>` : ''}
      ${m.kind === 'solid' && m.side ? `<h3>真横の絵で、正面はどちら側？</h3><span class="seg wide" role="group" aria-label="真横の絵の、正面がある側">${[['left', '← 左が正面'], ['right', '右が正面 →']].map(([k, n]) => `<button data-bface="${k}" aria-pressed="${m.face === k}">${n}</button>`).join('')}</span>` : ''}
      ${m.kind && m.front ? `<label class="tick"><input type="checkbox" id="accHollow" ${m.hollow ? 'checked' : ''}>中の真っ白な所を、すき間として抜く</label><p class="note">${solid ? '輪のように穴があいた小物で、穴がふさがるときに使います。白い小物では使わないでください。' : '白い模様まで抜けるときは、チェックを外すか、背景が白以外の画像を使ってください。'}</p>${m.side ? '' : `<label class="row"><span>厚み</span><input type="range" id="accThick" ${solid ? 'min="0.1" max="1.5"' : 'min="0.04" max="0.5"'} step="0.01" value="${m[key]}"><output>${pct(m[key])}</output></label><p class="note">${solid ? '100%で、丸い断面になります。リボンや花など、うすい物は小さくしてください。' : '厚みは、飾りの長い辺を100%としたときの、いちばん高い所です。'}</p>`}<label class="row"><span>背景の消し具合</span><input type="range" id="accTol" min="5" max="120" step="1" value="${m.front.tol}"><output>${m.front.tol}</output></label>` : ''}
      <div class="next">${m.kind ? (m.front ? tell(TIP.make) : tell(TIP.photo)) : ''}<button class="btn ${m.kind && m.front ? 'main' : ''}" id="accMake" ${m.kind && m.front && !m.busy ? '' : 'disabled'}>${m.busy ? '形を作っています…' : !m.kind ? 'どちらかを選んでください' : m.front ? 'この画像の形にする' : '画像を入れてください（正面は必要）'}</button>${quit()}</div>`;
  }
  async function pickPic(kind, file) {
    if (!file) return; const m = a.make, v = { tol: 40, turn: 0, flip: false }; m.bad = ''; app.panel.querySelector(`[data-bview="${kind}"]`)?.closest('.vpic').classList.add('busy');
    try { v.img = await addImage(file, 1024); await viewPixels(v); m[kind] = v; } catch (e) { m.bad = e.message; } if (a?.make === m) app.redraw();
  }
  async function makeIt() {
    const m = a.make, b = () => app.panel.querySelector('#accMake'); if (m.busy) return; m.busy = true; m.bad = ''; if (b()) { b().disabled = true; b().textContent = '形を作っています…'; } let worker;
    try {
      const px = async (v) => { const p = await viewPixels(v); return { width: p.width, height: p.height, data: p.data }; }, solid = m.kind === 'solid', views = { front: await px(m.front), ...(m.side ? { [m.face === 'left' ? 'right' : 'left']: await px(m.side) } : {}), ...(solid && m.back ? { back: await px(m.back) } : {}) };
      const r = await new Promise((ok, ng) => { worker = new Worker(new URL('./shape-worker.js', import.meta.url), { type: 'module' }); worker.onerror = (e) => { e.preventDefault(); ng(new Error('この端末では処理できませんでした。ブラウザを新しくしてください。')); }; worker.onmessage = ({ data: d }) => { if (d.error) ng(new Error(d.error)); else if (d.done) ok(d.done); else if (d.step === 'fix' && b()) b().textContent = `画像とちがう所を直しています…（${d.fix.n}回目）`; }; worker.postMessage({ views, brooch: { hollow: m.hollow, tris: 1400, ...(solid ? { both: true, bulge: m.bulge } : { high: m.thick }) } }); });
      m.busy = false; if (a?.make !== m) return; app.redraw(); const w = worker; worker = null; await app.confirm(r, w, async (r) => { const asset = await app.add(r); if (a?.make !== m) return; nameIt(asset, m.kind, ''); });
    } catch (e) { m.busy = false; m.bad = e.message; if (a?.make === m) app.redraw(); } finally { worker?.terminate(); }
  }

  // ---- 作った小物を、一覧に追加する。a.naming = { asset, kind, name, type, author, hide, busy, bad, save: 装備への保存の途中 } ----
  // 一覧に入っていない小物（一覧ができる前に作ったものなど）は、装備に保存するときに一覧へ追加する
  const unlisted = () => !isAcc(a.draft.asset) && !a.draft.made;
  const nameSave = () => { const d = a.draft; a.naming = { asset: d.asset, kind: d.sit ? 'solid' : 'file', name: d.name === '画像の小物' ? '' : d.name.slice(0, 30), type: '', author: penName(), hide: false, busy: false, bad: '', save: true }; a.keep = false; app.redraw(); };
  const nameIt = (asset, kind, name) => { a.make = null; a.naming = { asset, kind, name, type: '', author: penName(), hide: false, busy: false, bad: '' }; a.step = 1; a.keep = false; app.redraw(); };
  const named = () => !!a.naming.name.trim() && !!a.naming.type;
  function namePage() {
    const m = a.naming;
    return `<button class="btn small" id="accList">${m.save ? '← 保存の画面に戻る' : '← 小物の一覧に戻る'}</button><h2>小物を一覧に追加する</h2>
      ${m.save ? '<p class="hint">この小物は、まだアクセサリー一覧に入っていません。名前と種類を決めると、一覧に追加して、装備にも保存します。</p>' : ''}
      <div class="made"><span class="pic" data-pic="${m.asset}"></span><p class="note">書き出しを待たずに、みんなのアクセサリー一覧に出ます。ほかの人も、この小物を使えるようになります。共有ライブラリには出ません。</p></div>
      <p class="warn" id="accErr" role="alert" ${m.bad ? '' : 'hidden'}>${esc(m.bad)}</p>
      <div class="field"><label for="accName">名前</label><input type="text" id="accName" maxlength="30" autocomplete="off" placeholder="例：赤いリボン" value="${esc(m.name)}"></div>
      <h3>種類</h3><div class="chips" role="group" aria-label="小物の種類">${TYPES.acc.map((t) => `<button class="chip" data-ntype="${t}" aria-pressed="${m.type === t}">${t}</button>`).join('')}</div>
      <div class="field"><label for="accBy">制作者（入れなくてもかまいません）</label><input type="text" id="accBy" maxlength="20" autocomplete="off" value="${esc(m.author)}" ${m.hide ? 'disabled' : ''}></div>
      <label class="tick"><input type="checkbox" id="accHide" ${m.hide ? 'checked' : ''}>公開しない</label><p class="note">チェックすると、この端末の一覧にだけ出ます。</p>
      ${foot(named() ? TIP.ok : TIP.name, m.busy ? '追加しています…' : m.save ? '一覧に追加して保存する' : '一覧に追加して進む', !named() || m.busy)}`;
  }
  async function addIt() {
    const m = a.naming; if (m.busy || !named()) return; m.busy = true; m.bad = ''; app.redraw();
    try {
      if (!m.hide) penName(m.author.trim()); const { item, say } = await addStock({ ...m, name: m.name.trim(), author: m.author.trim() }); app.toast(say); if (a?.naming !== m) return;
      a.naming = null; if (m.save) { a.draft = { ...a.draft, name: m.name.trim(), made: item.id }; return keepIt(say); }
      take({ asset: m.asset, item: { ...item, kind: m.kind, name: m.name.trim() } }); go(hosts().length ? 2 : 1);
    } catch (e) { m.busy = false; m.bad = e.message; if (a?.naming === m) { a.keep = false; app.redraw(); } }
  }
  function keepIt(say) { const slot = a.slot, l = merged(), name = a.draft.name; start(); app.change(() => { items()[slot].acc = l; }); app.endTool(true); app.refresh(); app.redraw(); app.viewer?.focus(slot); app.toast(say || `${slotOf(slot).name}に「${name}」を付けて保存しました`); }
  const take = ({ asset, item }) => { a.src = { asset, name: item.name, color: '', made: item.id, ...(item.kind === 'file' ? {} : { flat: true, solid: item.kind === 'solid' }) }; if (a.draft) a.draft = { ...fresh(a.src), at: a.draft.at }; };
  async function pickMade(id) {
    const x = stock().list.find((v) => v.id === id); if (!x || a.src?.made === id) return; const me = a; a.wait = id; a.sure = ''; app.redraw();
    try { const asset = await useStock(x); if (a !== me || a.wait !== id) return; take({ asset, item: x }); } catch (e) { app.toast(e.message); } if (a === me && a.wait === id) { a.wait = ''; if (a.step === 1) app.redraw(); }
  }
  const fetchStock = () => loadStock().then(() => { if (a?.step === 1 && !a.make && !a.naming) app.redraw(); });
  const who = (x) => (x.id.length < 36 ? '公開していません' : x.author || '制作者名なし');
  function shelf() {
    const { list, bad, loading } = stock(), all = [...ACCS, ...list], show = all.filter((x) => !a.type || x.type === a.type), n = (t) => all.filter((x) => x.type === t).length;
    return `<div class="chips"><b>種類</b><button class="chip" data-atype="" aria-pressed="${!a.type}">すべて ${all.length}</button>${TYPES.acc.filter((t) => n(t) || t === a.type).map((t) => `<button class="chip" data-atype="${t}" aria-pressed="${t === a.type}">${t} ${n(t)}</button>`).join('')}</div>
        <div class="cards tpl acc">${show.map((x) => (isAcc(x.id) ? `<button class="card" data-asrc="${x.id}" aria-pressed="${a.src?.asset === x.id}"><span class="pic" data-pic="${x.id}"></span><span class="txt"><b>${x.name}</b><small>見本</small></span></button>` : `<button class="card ${a.wait === x.id ? 'busy' : ''}" data-amade="${esc(x.id)}" aria-pressed="${a.src?.made === x.id}"><span class="pic"><img alt="" loading="lazy" src="${esc(x.thumb)}"></span><span class="txt"><b translate="no">${esc(x.name)}</b><small ${x.author && x.id.length === 36 ? 'translate="no"' : ''}>${esc(who(x))}</small></span></button>`)).join('')}</div>
        ${loading ? '<p class="note">みんなの小物を読み込んでいます…</p>' : ''}${bad ? `<p class="warn">${esc(bad)}</p>` : ''}`;
  }

  function about() { // 選んだ小物の種類と制作者。一覧が長くても見えるように、決定ボタンのすぐ上に出す
    const x = a.src?.made && stock().list.find((v) => v.id === a.src.made); if (!x) return '';
    return `<div class="about"><p class="note">種類：<span>${x.type}</span><br>制作者：<span ${x.author ? 'translate="no"' : ''}>${esc(x.author || '制作者名なし')}</span></p>${mine(x) ? `<button class="btn small" id="accDrop">${a.sure === 'drop' ? '本当に消す' : '一覧から消す'}</button>` : `<button class="btn small" id="accReport">${a.sure === 'report' ? '本当に知らせる' : '問題を知らせる'}</button>`}</div>`;
  }

  const pages = {
    1() {
      if (a.naming) return namePage(); if (a.make) return makePage();
      const none = !hosts().length, got = hosts().flatMap((s) => listOf(s.id).map((x, i) => `<li><span class="pic" data-pic="${x.asset}"></span><span class="host"><b>${s.name}</b><span ${isAcc(x.asset) ? '' : 'translate="no"'}>${esc(x.name)}</span></span><button class="btn small" data-aedit="${s.id}|${i}">直す</button><button class="btn small" data-adel="${s.id}|${i}">外す</button></li>`)).join('');
      return `<h2>アクセサリー：小物を選ぶ</h2><p class="note">頭や足などの装備につなげる小物です。つなげると、装備と1つになります。</p>
        ${none ? '<p class="warn">つなげる装備がまだありません。先に、頭や身体などの装備を作ってください。</p>' : ''}
        ${got ? `<h3>付けた小物</h3><ul class="accs">${got}</ul><h3>新しく付ける</h3>` : ''}
        ${a.src || none ? '' : tell(TIP.pick)}
        ${shelf()}
        <button class="btn lasso" id="accPhoto">画像から小物を作る</button><p class="note">リボンや鈴、しっぽ、ブローチなど、手持ちの画像を小物にします。</p>
        <button class="btn lasso" id="accFile">自分の3Dファイルを使う</button><p class="note">髪型の3Dに帽子の3Dを重ねるときなどに使います。</p>${a.src && !a.src.made && !isAcc(a.src.asset) ? `<p class="hint">${a.src.flat ? '画像から作った小物' : '選んだファイル'}：${nameOf()}</p>` : ''}
        ${foot(a.src && !none ? TIP.ok : '', a.src ? `「${nameOf()}」に決める` : 'この小物に決める', !a.src || none).replace('<div class="next">', () => `<div class="next">${about()}`)}`;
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
      if (a.naming) return namePage();
      return `<h2>${hostName()}＋${nameOf()}：保存</h2><p class="note">「保存する」を押すと、${hostName()}の装備に小物が入ります。あとから直したり、外したりできます。</p>
        <h3>公式規格（小物まで合わせた数）</h3><ul class="spec" id="accSpec"></ul><p class="note" id="accThin" hidden></p>
        ${foot(TIP.save, '保存する')}`;
    },
  };

  // 画面の上の帯
  function stageBar() {
    if (a.step === 2) return a.way ? TIP.bar.turned : TIP.way; if (a.step === 3) return a.draft?.at ? TIP.bar.placed : TIP.bar.place; return a.step === 4 ? TIP.bar.look : TIP.bar.save;
  }
  function draw() {
    const p = app.panel, top = p.scrollTop; if (a.slot && !items()[a.slot]) start();
    p.innerHTML = bar() + pages[a.step](); app.pics(p); p.querySelectorAll('[data-bpic]').forEach(async (el) => { try { el.append(await viewCanvas(a.make[el.dataset.bpic], 260)); } catch { el.append('？'); } }); p.scrollTop = a.keep ? top : 0; a.keep = true;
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
  function go(n) { if (a.naming?.busy) return; a.naming = null; a.step = n; a.keep = false; if (n === 1) { app.endTool(true); app.viewer?.focus(app.state.slot); } else { if (!items()[app.state.slot]) app.state.slot = a.slot || hosts()[0].id; app.tool(); } app.refresh(); app.redraw(); }
  // 立体の小物は、装備の丸みに埋まらない高さに置く。「浮かせる」を自分で動かしたら、そのあとは変えない
  async function rest() { const d = a?.draft; if (!d?.lift || !d.at) return; const slot = a.slot, z = await finish(items()[slot], slot).then((r) => restOn(r.mesh, d)).catch(() => null); if (z !== null && a?.draft === d && d.lift) d.d = [d.d[0], d.d[1], z]; }
  function pickHost(id) { const same = a.slot === id; a.slot = id; if (!same) { a.way = ''; if (a.draft) a.draft = { ...a.draft, at: null }; } app.state.slot = id; app.state.pick = 0; app.tool(true); app.refresh(); app.redraw(); }

  const api = {
    get on() { return !!a; }, get picking() { return !!a?.picking; }, get solo() { return !!a && a.step > 1 && !!a.slot; }, get placed() { return !!a?.draft?.at; }, get aiming() { return a?.step === 3 && !a.draft?.at; },
    open() { if (!a) from = app.state.slot; start(); app.redraw(); fetchStock(); }, close() { a = null; }, draw, stageBar,
    // 保存前の小物も付けた姿を、画面にだけ見せる
    preview(all) { return a && a.step > 2 && a.draft?.at && all[a.slot] ? { ...all, [a.slot]: { ...all[a.slot], acc: merged() } } : all; },
    useFile(asset, name) { a.picking = false; nameIt(asset, 'file', name); },
    stopPicking() { if (a) a.picking = false; },
    turned() { if (a?.step === 2 && a.slot && a.way !== 'free') { a.way = 'free'; app.redraw(); app.bar(); } },
    way(dir) { if (a?.step === 2 && a.slot && dir) { a.way = dir; app.redraw(); app.bar(); } },
    async tap(slot, at) {
      if (a?.step !== 3 || slot !== a.slot) return; const it = items()[slot], mesh = (await finish(it, slot)).mesh; if (a?.step !== 3 || a.slot !== slot || at.f * 3 >= mesh.index.length) return;
      a.draft = { ...(a.draft || fresh(a.src)), at: anchor(mesh, at.f, at.b, unbakeDir(it, at.up), unbakeDir(it, at.out)) }; await rest(); if (a?.step !== 3) return; app.refresh(); app.redraw(); app.bar();
    },
    input(el) {
      if (a?.naming) { const m = a.naming, was = named(); if (el.id === 'accName') m.name = el.value; if (el.id === 'accBy') m.author = el.value; const b = app.panel.querySelector('#accNext'); if (b && was !== named()) { const f = b.closest('.next'); f.outerHTML = foot(named() ? TIP.ok : TIP.name, '一覧に追加して進む', !named()); } return; }
      if (a?.make) { const m = a.make, v = Number(el.value); if (el.id === 'accThick') { m[m.kind === 'solid' ? 'bulge' : 'thick'] = v; el.nextElementSibling.textContent = pct(v); } if (el.id === 'accTol') el.nextElementSibling.textContent = `${v}`; return; }
      const d = a?.draft; if (!d) return; if (el.id === 'accColor') { d.color = el.value; return app.later(); } const k = el.dataset.acc; if (!k) return; const v = Number(el.value);
      el.nextElementSibling.textContent = k === 's' ? pct(v) : k === 'd' ? cm(v) : k === 'r' ? deg(v) : `${v}`; if (k === 'tri') return; if (el.dataset.ai === '') d[k] = v; else d[k][el.dataset.ai] = v; if (k === 'd' && el.dataset.ai === '2') delete d.lift; app.later();
    },
    changed(el) { if (a?.naming) { if (el.id === 'accHide') { a.naming.hide = el.checked; app.redraw(); } return; } if (a?.make) { const m = a.make; if (el.dataset.bview) return pickPic(el.dataset.bview, el.files[0]); if (el.id === 'accHollow') m.hollow = el.checked; if (el.id === 'accTol') { m.front = { ...m.front, tol: Number(el.value) }; for (const k of ['side', 'back']) if (m[k]) m[k] = { ...m[k], tol: Number(el.value) }; app.redraw(); } return; } if (el.dataset.acc === 'tri' && a?.draft) { a.draft.tri = Number(el.value); app.refresh(); } if (a?.draft?.lift && ['s', 'd', 'r'].includes(el.dataset.acc)) rest().then(() => { app.refresh(); app.redraw(); }); if (el.id === 'accColor') app.redraw(); },
    async click(e) {
      const q = (k) => e.target.closest(`[data-${k}]`)?.dataset[k], src = q('asrc'), host = q('ahost'), way = q('away'), col = q('acol'), mode = q('amode'), step = q('astep'), ed = q('aedit'), del = q('adel');
      if (src) { const x = ACCS.find((v) => v.id === src); if (a.src?.asset !== src) { a.src = { asset: x.id, name: x.name, color: x.color }; if (a.draft) a.draft = { ...fresh(a.src), at: a.draft.at }; } return app.redraw(); }
      if (host) return pickHost(host);
      if (way) { a.way = way; app.viewer?.turn(way); app.redraw(); return app.bar(); }
      if (step) { if (Number(step) < a.step) go(Number(step)); return; }
      if (col) { a.draft.color = col; app.refresh(); return app.redraw(); }
      if (mode) { a.draft.mode = mode; app.refresh(); return app.redraw(); }
      if (ed) { const [id, i] = ed.split('|'), x = clone(listOf(id)[i]); a = { step: 4, src: { asset: x.asset, name: x.name, color: x.color, flat: !!x.sit, made: x.made }, slot: id, way: 'front', draft: x, edit: Number(i), picking: false }; app.state.slot = id; app.state.pick = 0; return go(4); }
      if (del) { const [id, i] = del.split('|'), name = listOf(id)[i].name; start(); app.change(() => { items()[id].acc = listOf(id).filter((x, k) => k !== Number(i)); }); return app.toast(`${slotOf(id).name}から「${name}」を外しました。「元に戻す」で戻せます`); }
      const id = e.target.closest('button')?.id, made = q('amade'), list = e.target.closest('[data-atype]'), nt = q('ntype');
      if (made) return pickMade(made); if (list) { a.type = list.dataset.atype; return app.redraw(); } if (nt) { if (!a.naming.busy) { a.naming.type = nt; app.redraw(); } return; }
      if (id === 'accDrop' || id === 'accReport') {
        const act = id === 'accDrop' ? 'drop' : 'report', x = stock().list.find((v) => v.id === a.src?.made); if (!x) return; if (a.sure !== act) { a.sure = act; return app.redraw(); } a.sure = ''; const me = a;
        try { if (act === 'drop') { await dropStock(x); if (a === me) a.src = null; app.toast('一覧から消しました。付けた装備には、そのまま残ります'); } else { await report(x.id); app.toast('知らせました。ありがとうございます。'); } } catch (er) { app.toast(er.message); } if (a === me) app.redraw(); return;
      }
      const kind = q('bkind'); if (kind) { const m = a.make; if (m.busy || m.kind === kind) return; m.kind = kind; m.hollow = kind === 'flat'; m.bad = ''; return app.redraw(); }
      const face = q('bface'); if (face) { a.make.face = face; return app.redraw(); }
      const bdel = q('bdel'); if (bdel) { a.make[bdel] = null; return app.redraw(); }
      if (id === 'accPhoto') { a.make = { kind: '', front: null, side: null, back: null, face: 'right', hollow: false, thick: 0.15, bulge: 0.7, bad: '', busy: false }; a.keep = false; return app.redraw(); }
      if (id === 'accList') { if (a.naming?.busy) return; a.make = a.naming = null; a.keep = false; return app.redraw(); }
      if (id === 'accMake') return makeIt();
      if (id === 'accFile') { a.picking = true; return app.openFile(); }
      if (id === 'accQuit') return cancel();
      if (id !== 'accNext') return;
      if (a.naming) return addIt();
      if (a.step < 5) { if (a.step === 2 && !app.viewer) return app.toast('3D表示が使えないため、小物を付けられません'); return go(a.step + 1); }
      if (unlisted()) return nameSave(); keepIt();
    },
  };
  return api;
}
