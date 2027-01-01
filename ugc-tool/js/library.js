// 共有ライブラリのページ。公開された形（サーバー）と、公開していない自分の形（u…。この端末の中だけ）を一緒に並べる
//   最後に #admin を付けて開くと、管理者の画面（通報されたものを戻す・消す）
import { SLOTS, SET, ACC, slotName, SORTS, TYPES, typeOf, tally } from './data.js';
import { isSet, partsOf, slotNames, pickParts, startPick, openSet, versions, latest } from './sets.js';
import { allShared, putShared, dropShared, countShared } from './store.js';
import { onlineList, isOnline, canEdit, viewed, liked, like, report, edit, remove, publish, admin } from './net.js';

const $ = (s, r = document) => r.querySelector(s), dlg = $('#dlg');
let sort = 'date', slot = '', type = '';
let all = [], own = [], net = [], bad = '', pass = ''; const isMine = (x) => !isOnline(x), byOf = (x) => (isMine(x) ? 'この端末だけ（公開していません）' : `${x.author || '作者名なし'}${canEdit(x) ? '（自分）' : ''}`);
const pic = (el, x) => { const i = new Image(); i.alt = ''; i.loading = 'lazy'; i.onerror = () => { el.textContent = '画像なし'; }; i.src = x.thumb; el.replaceChildren(i); };
const nums = (x) => `<span class="nums"><span>いいね <b>${x.likes}</b></span><span>閲覧 <b>${x.views}</b></span><span>使用 <b>${x.uses}</b></span></span>`;
let toastT; const toast = (m) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2800); };

function draw() {
  $('#sort').innerHTML = SORTS.map(([k, n]) => `<button data-sort="${k}" aria-pressed="${k === sort}">${n}順</button>`).join('');
  const shown = pass ? all : latest(all), inSlot = shown.filter((x) => !slot || x.slot === slot), chip = (k, v, n, c, on) => `<button class="chip" data-${k}="${v}" aria-pressed="${on}">${n} ${c}</button>`;
  const names = slot ? TYPES[slot] || ['セット'] : [...new Set(Object.values(TYPES).flat().filter((t) => t !== 'その他')), 'セット', 'その他'];
  $('#slots').innerHTML = `<b>部位</b>${chip('slot', '', 'すべて', shown.length, !slot)}${tally(shown, (x) => x.slot, [SET, ...SLOTS.filter((s) => !s.soon).map((s) => s.id), ACC], slot).map(([v, n]) => chip('slot', v, slotName(v), n, v === slot)).join('')}`;
  $('#types').innerHTML = `<b>種類</b>${chip('type', '', 'すべて', inSlot.length, !type)}${tally(inSlot, typeOf, names, type).map(([v, n]) => chip('type', v, v, n, v === type)).join('')}`;
  const list = inSlot.filter((x) => !type || typeOf(x) === type).sort((a, b) => b[sort] - a[sort]);
  $('#none').hidden = !!list.length; $('#none').textContent = all.length ? 'この条件の素材は、まだありません。' : bad ? '' : 'まだ素材がありません。編集画面で装備を書き出すと、ここに並びます。'; $('#bad').hidden = !bad; $('#bad').textContent = bad;
  $('#list').innerHTML = list.map((x) => `<button class="card" data-id="${x.id}"><span class="pic"></span><span class="txt"><b></b><span class="note who"></span>${x.hidden ? '<span class="ng">非表示中</span>' : ''}${x.reports ? `<span class="ng">通報 ${x.reports}件</span>` : ''}<span class="tags"><i>${slotName(x.slot)}</i><i>${isSet(x) ? slotNames(partsOf(x, own, net)) : typeOf(x)}</i></span>${nums(x)}</span></button>`).join('');
  list.forEach((x) => { const c = $(`[data-id="${x.id}"]`); $('b', c).textContent = x.name; $('.who', c).textContent = byOf(x); pic($('.pic', c), x); });
}
$('#sort').onclick = (e) => { const b = e.target.closest('[data-sort]'); if (b) { sort = b.dataset.sort; draw(); } };
$('#slots').onclick = (e) => { const b = e.target.closest('[data-slot]'); if (!b) return; slot = b.dataset.slot; if (slot && !(TYPES[slot] || ['セット']).includes(type)) type = ''; draw(); };
$('#types').onclick = (e) => { const b = e.target.closest('[data-type]'); if (b) { type = b.dataset.type; draw(); } };

function show(title, body, foot) {
  dlg.innerHTML = `<div class="dlg-head"><h2 id="dlgTitle">${title}</h2><button class="x" data-close aria-label="閉じる">×</button></div><div class="dlg-body">${body}</div><div class="dlg-foot">${foot}</div>`;
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

const sure = (b, label) => { if (b.dataset.sure) return true; b.dataset.sure = '1'; b.textContent = label; return false; };
const run = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message); } b.disabled = false; };
const change = (id, v) => { all = all.map((x) => (x.id === id ? { ...x, ...v } : x)); draw(); return all.find((x) => x.id === id); };
const gone = (id, msg) => { const left = (l) => l.filter((x) => x.id !== id && x.pub !== id); own = left(own); net = left(net); all = left(all).filter((x) => pass || !isSet(x) || partsOf(x, own, net).length); dlg.close(); draw(); toast(msg); };

$('#list').onclick = (e) => { const c = e.target.closest('[data-id]'), x = c && all.find((v) => v.id === c.dataset.id); if (x) openItem(x); };
async function openItem(x) {
  const local = isMine(x), set = isSet(x), vers = pass ? [x] : versions(x, all), no = vers.findIndex((v) => v.id === x.id), parts = set ? partsOf(x, own, net) : [], can = local || canEdit(x), when = new Date(x.date).toLocaleDateString('ja-JP'), tris = x.tris || x.mesh.index.length / 3;
  if (local) { await countShared(x.id, 'views').catch(() => {}); x = change(x.id, { views: x.views + 1 }); } else if (!pass) { viewed(x.id); x = change(x.id, { views: x.views + 1 }); }
  show(set ? '共有ライブラリのセット' : '共有ライブラリの素材', `<button class="shotbig" id="zoom" aria-label="画像を大きく開く"><img alt="仕上がりの画像" src="${x.thumb}"></button>
    ${can ? `<div class="field"><label for="nm">名前</label><input type="text" id="nm" maxlength="30"></div>${local ? '' : '<div class="field"><label for="by">作者名（入れなくてもかまいません）</label><input type="text" id="by" maxlength="20"></div>'}${set ? '' : `<div class="field"><label for="ty">装備の種類（部位：${slotName(x.slot)}）</label><select id="ty">${TYPES[x.slot].map((t) => `<option value="${t}" ${t === typeOf(x) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`}` : '<h3 id="nm0"></h3><p id="by0"></p>'}
    <p>${set ? `セット・${slotNames(parts)}` : `${slotName(x.slot)}・${typeOf(x)}`}・${tris.toLocaleString()}ポリゴン・${when}</p><div id="n">${nums(x)}</div>
    ${vers.length > 1 ? `<div class="vers">${no ? '<p>これは前の版です。新しい版があります。</p>' : ''}<div class="links">${no ? '<button class="btn small" id="vNew">最新版を見る</button>' : ''}${vers[no + 1] ? `<button class="btn small" id="vOld">前の版を見る（${vers.length - no - 1}つ）</button>` : ''}</div></div>` : ''}
    ${set ? pickParts(x, parts) : ''}
    ${x.slot === ACC ? '' : '<p class="note">画像は、作者が仕上げた見た目の例です。読み込まれるのは無地の形だけで、色と模様は入っていません。</p>'}
    ${local ? '<div class="pub"><p>この形は、この端末の中だけにあります。公開すると、ほかの人もこの形を使えるようになります。</p><button class="btn" id="pub">みんなに公開する</button></div>' : ''}
    ${pass ? `<div class="links"><button class="btn" id="aBack">${x.hidden ? '表示に戻す（問題なし）' : '非表示にする'}</button><button class="btn" id="aDrop">管理者として消す</button></div>` : !local && !can ? '<button class="btn small" id="rep">問題のある素材を知らせる</button>' : ''}`,
  `${can && !pass ? '<button class="btn" id="drop">消す</button>' : ''}${local || pass ? '' : `<button class="btn" id="like" aria-pressed="${liked(x.id)}">${liked(x.id) ? 'いいね済み' : 'いいね'}</button>`}${set ? `<a class="btn" id="some"></a><a class="btn main" href="editor.html?set=${x.id}">まとめて読み込む</a>` : x.slot === ACC ? '' : `<a class="btn main" href="editor.html?shared=${x.id}">編集画面に読み込む</a>`}`);
  if ($('#vNew')) $('#vNew').onclick = () => openItem(vers[0]); if ($('#vOld')) $('#vOld').onclick = () => openItem(vers[no + 1]);
  if (set) startPick(dlg, parts, (l) => { const a = $('#some'); a.textContent = l.length ? `選んだ${l.length}つを読み込む` : '選んだ部位を読み込む'; a.setAttribute('aria-disabled', !l.length); if (l.length) a.href = `editor.html?set=${x.id}&parts=${l.map((p) => p.slot).join()}`; else a.removeAttribute('href'); });
  if (can) {
    const save = async (el, key, v, msg) => { const old = x[key]; try { if (local) { const s = all.find((y) => y.id === x.id); await putShared({ ...s, [key]: v }); x = change(x.id, { [key]: v }); } else { const r = await edit(x.id, { [key]: v }); x = change(x.id, { [key]: r[key] }); } if (el.isConnected) el.value = key === 'type' ? typeOf(x) : x[key]; toast(msg); } catch (e) { el.value = old || ''; toast(e.message); } };
    $('#nm').value = window.UGCLang.word(x.name); $('#nm').onchange = (e) => save(e.target, 'name', e.target.value.trim() || '名前なし', '名前を直しました'); if ($('#ty')) $('#ty').onchange = (e) => save(e.target, 'type', e.target.value, `種類を「${e.target.value}」にしました`);
    if ($('#by')) { $('#by').value = x.author; $('#by').onchange = (e) => save(e.target, 'author', e.target.value.trim(), '作者名を直しました'); }
  } else { $('#nm0').textContent = x.name; $('#by0').textContent = `作者：${x.author || '作者名なし'}`; }
  $('#zoom').onclick = () => { const f = document.createElement('button'); f.className = 'full'; f.setAttribute('aria-label', '閉じる'); const i = new Image(); i.alt = '仕上がりの画像'; i.src = x.thumb; f.append(i); f.onclick = (e) => { e.stopPropagation(); f.remove(); $('#zoom')?.focus(); }; dlg.append(f); f.focus(); };
  if ($('#like')) $('#like').onclick = (e) => run(e.target, async () => { const on = !liked(x.id), likes = await like(x.id, on); x = change(x.id, { likes }); e.target.textContent = on ? 'いいね済み' : 'いいね'; e.target.setAttribute('aria-pressed', on); $('#n').innerHTML = nums(x); });
  if ($('#rep')) $('#rep').onclick = (e) => { if (sure(e.target, '本当に知らせる')) run(e.target, async () => { await report(x.id); e.target.replaceWith(Object.assign(document.createElement('p'), { className: 'note', textContent: '知らせました。ありがとうございます。' })); }); };
  if ($('#pub')) $('#pub').onclick = (e) => run(e.target, async () => { const s = all.find((y) => y.id === x.id), r = set ? await openSet(s, parts, net) : await publish(s); if (!r.item) return toast(set ? '同じセットが、もう公開されています' : '同じ形が、もう公開されています'); if (!set) await putShared({ ...s, pub: r.item.id }); dlg.close(); await fill(); toast('共有ライブラリに公開しました'); });
  if ($('#drop')) $('#drop').onclick = (e) => { if (sure(e.target, '本当に消す')) run(e.target, async () => { if (local) await dropShared(x.id); else { await remove(x.id); for (const s of await allShared().catch(() => [])) if (s.pub === x.id) await dropShared(s.id); } gone(x.id, '消しました'); }); };
  if ($('#aBack')) $('#aBack').onclick = (e) => run(e.target, async () => { await admin.act(pass, x.id, x.hidden ? 'restore' : 'hide'); dlg.close(); await fill(); toast('変えました'); });
  if ($('#aDrop')) $('#aDrop').onclick = (e) => { if (sure(e.target, '本当に消す')) run(e.target, async () => { await admin.act(pass, x.id, 'delete'); gone(x.id, '消しました'); }); };
}

async function fill() {
  own = pass ? [] : await allShared().catch(() => []); net = []; bad = '';
  try { net = pass ? await admin.list(pass) : await onlineList(); } catch (e) { bad = e.message; if (pass && e.status === 401) { pass = ''; sessionStorage.removeItem(PASS); return ask(e.message); } }
  all = [...own.filter((x) => bad || !net.some((n) => n.id === x.pub)), ...net].filter((x) => pass || !isSet(x) || partsOf(x, own, net).length); draw();
}
// 管理者の画面。合言葉はドリペディアの管理者画面と同じもので、このタブの間だけ覚える
const PASS = 'dp-admin-token';
function ask(msg = '') {
  show('管理者の画面', `<p class="warn" id="aBad" ${msg ? '' : 'hidden'}></p><form id="aForm"><div class="field"><label for="aPw">管理者トークン</label><input type="password" id="aPw" autocomplete="off"></div></form>`, '<button class="btn main" id="aGo">開く</button>'); $('#aBad').textContent = msg;
  const go = (e) => { e.preventDefault(); pass = $('#aPw').value.trim(); if (!pass) return; try { sessionStorage.setItem(PASS, pass); } catch { /* このまま使う */ } dlg.close(); fill(); }; $('#aGo').onclick = go; $('#aForm').onsubmit = go;
}
if (location.hash === '#admin') { try { pass = sessionStorage.getItem(PASS) || ''; } catch { /* 入れ直してもらう */ } if (!pass) ask(); }
$('#none').textContent = '読み込んでいます…';
await fill();
