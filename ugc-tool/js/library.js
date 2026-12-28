// 共有ライブラリのページ。書き出した形（u…）は本物で、この端末の中にある。見本（s…）と、公開・認証は見た目だけで、何も送らない
import { SLOTS, slotOf, SHARED, SORTS, TYPES, typeOf, tally } from './data.js';
import { thumbnail } from './viewer.js';
import { allShared, putShared, dropShared, countShared } from './store.js';

const $ = (s, r = document) => r.querySelector(s), dlg = $('#dlg');
let sort = 'date', slot = '', type = '';
const liked = new Set();
let mine = []; const isMine = (x) => /^u\d/.test(x.id);
const pic = async (el, x) => { try { const i = new Image(); i.alt = ''; i.src = isMine(x) && /^data:image\//.test(x.thumb) ? x.thumb : await thumbnail(x.asset, 320); el.replaceChildren(i); } catch { el.textContent = '画像なし'; } };
const nums = (x) => `<span class="nums"><span>いいね <b>${x.likes + (liked.has(x.id) ? 1 : 0)}</b></span><span>閲覧 <b>${x.views}</b></span><span>使用 <b>${x.uses}</b></span></span>`;
let toastT; const toast = (m) => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2800); };

function draw() {
  $('#sort').innerHTML = SORTS.map(([k, n]) => `<button data-sort="${k}" aria-pressed="${k === sort}">${n}順</button>`).join('');
  const all = [...mine, ...SHARED], inSlot = all.filter((x) => !slot || x.slot === slot), chip = (k, v, n, c, on) => `<button class="chip" data-${k}="${v}" aria-pressed="${on}">${n} ${c}</button>`;
  const names = slot ? TYPES[slot] : [...new Set(Object.values(TYPES).flat().filter((t) => t !== 'その他')), 'その他'];
  $('#slots').innerHTML = `<b>部位</b>${chip('slot', '', 'すべて', all.length, !slot)}${tally(all, (x) => x.slot, SLOTS.filter((s) => !s.soon).map((s) => s.id), slot).map(([v, n]) => chip('slot', v, slotOf(v).name, n, v === slot)).join('')}`;
  $('#types').innerHTML = `<b>種類</b>${chip('type', '', 'すべて', inSlot.length, !type)}${tally(inSlot, typeOf, names, type).map(([v, n]) => chip('type', v, v, n, v === type)).join('')}`;
  const list = inSlot.filter((x) => !type || typeOf(x) === type).sort((a, b) => b[sort] - a[sort]);
  $('#list').innerHTML = list.map((x) => `<button class="card" data-id="${x.id}"><span class="pic"></span><span class="txt"><b></b><span class="note">${isMine(x) ? '自分が書き出したもの' : x.author}</span><span class="tags"><i>${slotOf(x.slot).name}</i><i>${typeOf(x)}</i></span>${nums(x)}</span></button>`).join('');
  list.forEach((x) => { const c = $(`[data-id="${x.id}"]`); $('b', c).textContent = x.name; pic($('.pic', c), x); });
}
$('#sort').onclick = (e) => { const b = e.target.closest('[data-sort]'); if (b) { sort = b.dataset.sort; draw(); } };
$('#slots').onclick = (e) => { const b = e.target.closest('[data-slot]'); if (!b) return; slot = b.dataset.slot; if (slot && !TYPES[slot].includes(type)) type = ''; draw(); };
$('#types').onclick = (e) => { const b = e.target.closest('[data-type]'); if (b) { type = b.dataset.type; draw(); } };

function show(title, body, foot) {
  dlg.innerHTML = `<div class="dlg-head"><h2 id="dlgTitle">${title}</h2><button class="x" data-close aria-label="閉じる">×</button></div><div class="dlg-body">${body}</div><div class="dlg-foot">${foot}</div>`;
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

$('#list').onclick = (e) => {
  const c = e.target.closest('[data-id]'); if (!c) return;
  const own = mine.find((v) => v.id === c.dataset.id); if (own) return openMine(own);
  const x = SHARED.find((v) => v.id === c.dataset.id);
  show(x.name, `<div class="card" style="cursor:default"><span class="pic" id="big" style="aspect-ratio:1.7"></span></div><p>${slotOf(x.slot).name}の素材・${x.author}</p><div id="n">${nums(x)}</div>
    <p class="note">画像は、作者が仕上げた見た目の例です。読み込まれるのは形だけで、色と模様は入っていません。</p>`,
  `<button class="btn" id="like" aria-pressed="${liked.has(x.id)}">${liked.has(x.id) ? 'いいね済み' : 'いいね'}</button><a class="btn main" href="editor.html?shared=${x.id}">編集画面に読み込む</a>`);
  pic($('#big'), x);
  $('#like').onclick = (ev) => { liked.has(x.id) ? liked.delete(x.id) : liked.add(x.id); ev.target.textContent = liked.has(x.id) ? 'いいね済み' : 'いいね'; ev.target.setAttribute('aria-pressed', liked.has(x.id)); $('#n').innerHTML = nums(x); draw(); };
};

// 自分が書き出したもの：画面を大きく開く、名前を直す、消す、編集画面に読み込む
async function openMine(x) {
  x = await countShared(x.id, 'views').catch(() => null) || x; mine = mine.map((v) => (v.id === x.id ? x : v)); draw();
  show('共有ライブラリの素材', `<button class="shotbig" id="zoom" aria-label="画像を大きく開く"><img alt="書き出した装備" src="${x.thumb}"></button><p class="note">押すと大きく開きます。</p>
    <div class="field"><label for="nm">名前</label><input type="text" id="nm" maxlength="30"></div><div class="field"><label for="ty">装備の種類（部位：${slotOf(x.slot).name}）</label><select id="ty">${TYPES[x.slot].map((t) => `<option ${t === typeOf(x) ? 'selected' : ''}>${t}</option>`).join('')}</select></div><p>${(x.mesh.index.length / 3).toLocaleString()}ポリゴン・${new Date(x.date).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p><div id="n">${nums(x)}</div>
    <p class="note">画像は、書き出したときの仕上がりです。読み込まれるのは無地の形だけで、色と模様は入っていません。</p>`,
  `<button class="btn" id="drop">消す</button><a class="btn main" href="editor.html?shared=${x.id}">編集画面に読み込む</a>`);
  $('#nm').value = x.name; $('#nm').onchange = async (e) => { x.name = e.target.value.trim() || '名前なし'; e.target.value = x.name; await putShared(x); draw(); toast('名前を直しました'); };
  $('#ty').onchange = async (e) => { x.type = e.target.value; await putShared(x); draw(); toast(`種類を「${x.type}」にしました`); };
  $('#zoom').onclick = () => { const f = document.createElement('button'); f.className = 'full'; f.setAttribute('aria-label', '閉じる'); const i = new Image(); i.alt = '書き出した装備'; i.src = x.thumb; f.append(i); f.onclick = (e) => { e.stopPropagation(); f.remove(); $('#zoom')?.focus(); }; dlg.append(f); f.focus(); };
  $('#drop').onclick = async (e) => { if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = '本当に消す'; return; } await dropShared(x.id); mine = mine.filter((v) => v.id !== x.id); dlg.close(); draw(); toast('消しました'); };
}
const auth = `<div class="field"><label for="uid">ID（英数字）</label><input type="text" id="uid" autocomplete="off" disabled placeholder="モックでは入力できません"></div>
  <div class="field"><label for="pw">パスワード</label><input type="password" id="pw" autocomplete="off" disabled placeholder="モックでは入力できません"></div>`;
$('#post').onclick = () => {
  const body = (pub) => `<span class="seg" role="group" aria-label="公開の設定"><button data-pub="1" aria-pressed="${pub}">公開する</button><button data-pub="" aria-pressed="${!pub}">非公開で保存</button></span>
    <p>${pub ? 'みんなの一覧に載り、だれでも編集画面に読み込めます。共有されるのは形と小さな画像だけで、色と模様は共有されません。' : '自分だけが、IDとパスワードで開けます。作りかけの保存に使えます。'}</p>
    <p class="warn">${pub ? '公開した素材は、自動では消えません。' : '<b>30日間、保存し直さないと自動で消えます。</b>見るだけでは延びません。'}IDとパスワードを忘れると、復旧できません。</p>
    <div class="field"><label for="ttl">作品の名前</label><input type="text" id="ttl" maxlength="30"></div>${pub ? '<div class="field"><label for="who">作者名</label><input type="text" id="who" maxlength="30"></div>' : ''}${auth}
    <p class="note">メールアドレスや名前の登録はいりません。${pub ? 'IDとパスワードは、あとで直したり消したりするときに使います。' : ''}</p>`;
  const go = (pub) => { show('素材を保存・公開する', body(pub), `<button class="btn main" id="send">${pub ? '公開する' : '非公開で保存する'}</button>`); $('.seg', dlg).onclick = (e) => { const b = e.target.closest('[data-pub]'); if (b) go(!!b.dataset.pub); }; $('#send').onclick = () => { dlg.close(); toast('モックのため、実際には保存していません'); }; };
  go(true);
};
$('#mine').onclick = () => { show('非公開の続きを開く', `<p>保存したときのIDとパスワードを入れてください。</p>${auth}<p class="note">忘れた場合の復旧はできません。</p>`, '<button class="btn main" id="openIt">開く</button>'); $('#openIt').onclick = () => { dlg.close(); toast('モックのため、開けるデータはありません'); }; };
mine = await allShared().catch(() => []);
draw();
