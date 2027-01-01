// 「保存・開く」の小窓：仮保存（このブラウザの中）・自分のボックス（サーバー）・端末（ファイル）
import { putDraft, dropDraft, allDrafts } from './store.js';
import { makeProject, openProject, cleanText, isPic } from './project.js';
import { slotOf } from './data.js';
import { savePlace, device } from './device.js';
import { login, enter, leave, folder, BOX } from './net.js';
import { splitWork } from './glb-writer.js';

const $ = (s, r = document) => r.querySelector(s), when = (t) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const TABS = [['draft', '仮保存'], ['folder', '自分のボックス'], ['file', '端末']];
const partsOf = (l) => l.map((k) => slotOf(k)?.name).filter(Boolean).join('・');

// host: { state, show, close, dlg, toast, shot(), load(内容, 覚え), remember(覚え), save(blob, 名前), glb(部位) 書き出したGLB, mark(部位, 番号), wear(部位, 装備, 体型) 1つだけ付ける, solid(GLB, 部位, 名前) 完成した形を装備にする }
export function keeper(host) {
  let tab = 'draft', name = null, out = [], turn = 0; // out：書き出したばかりで、まだボックスに入れていない部位
  const has = () => Object.keys(host.state.items).length > 0, copy = () => JSON.parse(JSON.stringify(host.state.items));
  const project = (n) => makeProject({ items: copy(), sex: host.state.sex, slot: host.state.slot, name: n, shot: host.shot() });
  const title = () => cleanText($('#dName')?.value || '').trim() || '名前なし';
  const say = (m) => { const p = $('#kBad'); if (!p) return host.toast(m); p.textContent = m; p.hidden = false; p.scrollIntoView({ block: 'nearest' }); };
  // 通信や読み込みの間は、続けて押せないようにする
  async function busy(b, label, fn) {
    const old = b.textContent, my = turn, all = [...host.dlg.querySelectorAll('.dlg-body button, .dlg-body input')].filter((x) => !x.disabled); all.forEach((x) => { x.disabled = true; }); b.textContent = label; $('#kBad').hidden = true;
    try { await fn(); } catch (e) { console.warn(e); if (my === turn && host.dlg.open) { if (e.status === 401 && tab === 'folder' && !login() && !$('#kId')) await draw(); all.forEach((x) => { x.disabled = false; }); b.textContent = old; say(e.message); } else host.toast(e.message); }
  }
  const nameBox = (v, buttons) => (has() ? `<div class="field"><label for="dName">名前</label><input type="text" id="dName" maxlength="30"></div><div class="links">${buttons}</div>` : '');
  const row = (d, open, drop, note, more = '') => `<div class="draft"><img alt="" src="${isPic(d.shot) ? d.shot : 'data:,'}"><span><b data-name="${d.id}"></b><small>${note}</small></span><div><button class="btn small" data-open="${d.id}">${open}</button>${more}<button class="btn small" data-drop="${d.id}">${drop}</button></div></div>`;

  function frame(html) {
    host.show(tab === 'folder' ? '自分のボックス' : '保存・開く', `<span class="seg tabs" role="group" aria-label="保存する場所">${TABS.map(([k, n]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${n}</button>`).join('')}</span><p class="warn" id="kBad" role="alert" hidden></p>${html}`);
    host.dlg.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { name = $('#dName')?.value ?? name; tab = b.dataset.tab; draw(); } };
  }
  async function draw() {
    const my = ++turn; if (tab === 'folder' && login()) frame('<p role="status">読み込んでいます…</p>'); // 返事を待つ間も、画面はすぐ出す
    const wait = tab === 'folder' && login() && $('.tabs', host.dlg), body = await { draft, folder: files, file }[tab](); if (my !== turn || (wait && (!host.dlg.open || !wait.isConnected))) return;
    frame(body.html);
    if ($('#dName')) $('#dName').value = name ?? body.name ?? window.UGCLang.word(Object.values(host.state.items)[0].name).slice(0, 30);
    body.wire();
  }
  const sure = (b) => { if (b.dataset.sure) return true; b.dataset.sure = '1'; b.textContent = '本当に消す'; return false; };

  // ---------- 仮保存 ----------
  async function draft() {
    let list = []; try { list = await allDrafts(); } catch (e) { host.toast(`仮保存を開けませんでした。${e.message || ''}`); }
    const now = list.find((d) => d.id === host.state.draft);
    return {
      name: now?.name,
      html: `<p class="note">このブラウザの中だけに残ります。手早く途中を残すときに使います。</p>${nameBox(0, `<button class="btn main" id="dSave">${now ? '上書き保存する' : '仮保存する'}</button>${now ? '<button class="btn" id="dNew">別に保存する</button>' : ''}`)}
        <p class="warn">ブラウザの履歴やデータを消すと、仮保存も消えます。大事なものは「端末」に保存してください。</p>
        <h3>保存した続き</h3>${list.length ? `<div class="drafts">${list.map((d) => row(d, '続きを開く', '消す', `${when(d.at)}・${partsOf(Object.keys(d.items))}`)).join('')}</div>` : '<p class="note">まだありません。</p>'}`,
      wire() {
        list.forEach((d) => { $(`[data-name="${d.id}"]`).textContent = d.name; });
        const keep = async (id) => { const s = host.state, d = { id, name: title(), at: Date.now(), items: copy(), sex: s.sex, slot: s.slot, shot: host.shot() }; try { await putDraft(d); navigator.storage?.persist?.(); host.remember({ draft: id }); host.close(); host.toast('仮保存しました'); } catch { say('保存できませんでした。端末の空きを確かめてください'); } };
        if ($('#dSave')) $('#dSave').onclick = () => keep(now?.id || `d${Date.now()}`); if ($('#dNew')) $('#dNew').onclick = () => keep(`d${Date.now()}`);
        const box = $('.drafts', host.dlg); if (box) box.onclick = async (e) => {
          const o = e.target.dataset.open, x = e.target.dataset.drop;
          if (o) { const d = list.find((v) => v.id === o); await host.load({ items: JSON.parse(JSON.stringify(d.items)), sex: d.sex, slot: d.slot }, d.id === 'last' ? {} : { draft: d.id }); host.close(); host.toast('続きを開きました。「元に戻す」で、開く前に戻せます'); }
          if (x && sure(e.target)) { await dropDraft(x); if (host.state.draft === x) host.remember({ draft: undefined }); draw(); }
        };
      },
    };
  }

  // ---------- 自分のボックス ----------
  let fresh = true;
  const signIn = () => ({
    html: `<p>IDとパスワードを決めると、作っている途中の装備と、書き出した装備（GLB）を保存できます。別の端末でも開けます。</p><span class="seg" role="group" aria-label="はじめてかどうか" id="kNew"><button data-new="1" aria-pressed="${fresh}">はじめて使う</button><button data-new="" aria-pressed="${!fresh}">IDを持っている</button></span>
      <form id="kForm" class="ways"><div class="field"><label for="kId">ID（半角の英数字と _ で4〜20文字）</label><input type="text" id="kId" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false"></div><div class="field"><label for="kPw">パスワード（8文字以上）</label><input type="password" id="kPw" maxlength="100" autocomplete="${fresh ? 'new-password' : 'current-password'}"></div><label class="pick"><input type="checkbox" id="kSee"><span>パスワードを表示する</span></label>
      ${fresh ? '<p class="warn"><b>IDとパスワードを忘れると、元に戻せません。</b>必ず控えてください。ほかのサイトと同じパスワードは使わないでください。</p>' : ''}<button class="btn main" type="submit" id="kGo">${fresh ? 'このIDで始める' : 'ボックスを開く'}</button></form>
      <p class="note">メールアドレスや名前の登録はいりません。保存できるのは、合わせて${BOX}個までです。30日間更新がない物は、1つずつ自動で消えます。</p>`,
    wire() {
      $('#kNew').onclick = (e) => { const b = e.target.closest('[data-new]'); if (b) { fresh = !!b.dataset.new; draw(); } }; $('#kSee').onchange = (e) => { $('#kPw').type = e.target.checked ? 'text' : 'password'; };
      $('#kForm').onsubmit = (e) => { e.preventDefault(); const id = $('#kId').value.trim(), pw = $('#kPw').value; if (!/^[A-Za-z0-9_]{4,20}$/.test(id)) return say('IDは、半角の英数字と「_」で4〜20文字にしてください。'); if (pw.length < 8) return say('パスワードは、8文字以上にしてください。'); busy($('#kGo'), '確かめています…', async () => { await enter(id, pw, fresh); await draw(); }); };
    },
  });
  async function files() {
    const me = login(); if (!me) return signIn();
    let list; try { list = await folder.list(); } catch (e) { if (!login()) { fresh = false; return signIn(); } return { html: '<div class="links"><button class="btn" id="kAgain">もう一度つなぐ</button></div>', wire() { say(e.message); $('#kAgain').onclick = () => draw(); } }; }
    const now = list.find((d) => d.id === host.state.folder), full = list.length >= BOX, ready = out.filter((k) => host.state.items[k]), dis = full ? 'disabled' : '';
    return {
      name: now?.name,
      html: `<div class="who"><span>ID：<b>${me.id}</b>　${list.length}／${BOX}個</span><button class="btn small" id="kOut">ボックスを閉じる</button></div>
        ${ready.length ? `<h3>書き出した装備を保存する（GLB）</h3><div class="drafts">${ready.map((k) => { const old = list.find((d) => d.kind === 'glb' && d.id === host.state.items[k].box); return `<div class="draft glb"><span><b data-glb="${k}"></b><small>${slotOf(k).name}</small></span><div>${old ? `<button class="btn small main" data-put="${k}" data-over="${old.id}">上書き保存する</button>` : ''}<button class="btn small ${old ? '' : 'main'}" data-put="${k}" ${dis}>${old ? '別に保存する' : 'GLBを保存する'}</button></div></div>`; }).join('')}</div>` : ''}
        ${has() ? '<h3>編集中の装備を保存する</h3>' : ''}${nameBox(0, `${now ? '<button class="btn main" data-keep="over">上書き保存する</button>' : ''}<button class="btn ${now ? '' : 'main'}" data-keep="new" ${dis}>${now ? '別に保存する' : '編集中のまま保存する'}</button>`)}${has() && full ? `<p class="warn">${BOX}個になっています。どれかを消すと、新しく保存できます。</p>` : ''}
        <p class="warn"><b>30日間更新がない物は、1つずつ自動で消えます。</b>上書き保存すると、また30日になります。開くだけでは延びません。大事なものは「端末」にも保存してください。</p>
        <h3>ボックスの中</h3>${list.length ? `<div class="drafts">${list.map((d) => row(d, d.kind === 'glb' ? '編集する' : '続きを開く', '消す', `<i class="mark ${d.kind === 'glb' ? 'done' : ''}">${d.kind === 'glb' ? '書き出し済み' : '編集中'}</i>${when(d.at)}・${partsOf(d.slots)}<br><span class="${d.left <= 7 ? 'soon' : ''}">あと${d.left}日</span>`, d.kind === 'glb' ? `<button class="btn small" data-take="${d.id}">端末に保存</button>` : '')).join('')}</div>` : '<p class="note">まだありません。</p>'}`,
      wire() {
        list.forEach((d) => { $(`[data-name="${d.id}"]`).textContent = d.name; });
        $('#kOut').onclick = (e) => busy(e.target, '閉じています…', async () => { await leave(); fresh = false; host.remember({ folder: undefined }); await draw(); });
        host.dlg.querySelectorAll('[data-keep]').forEach((b) => { b.onclick = () => busy(b, '保存しています…', async () => {
          const n = title(), r = await folder.save({ id: b.dataset.keep === 'over' ? now.id : undefined, name: n, slots: Object.keys(host.state.items), shot: host.shot() }, await project(n)); host.remember({ folder: r.id }); host.close(); host.toast('自分のボックスに「編集中」で保存しました');
        }); });
        ready.forEach((k) => { $(`[data-glb="${k}"]`).textContent = host.state.items[k].name; });
        host.dlg.querySelectorAll('[data-put]').forEach((b) => { b.onclick = () => busy(b, '保存しています…', async () => {
          const k = b.dataset.put, g = await host.glb(k), r = await folder.save({ kind: 'glb', id: b.dataset.over, name: cleanText(host.state.items[k].name).slice(0, 30), slots: [k], shot: g.shot }, g.data); host.mark(k, r.id); out = out.filter((v) => v !== k); await draw(); host.toast('自分のボックスに「書き出し済み」で保存しました');
        }); });
        const box = $('.drafts', host.dlg); if (box) box.onclick = (e) => {
          const b = e.target, o = b.dataset.open, x = b.dataset.drop, t = b.dataset.take, it = list.find((d) => d.id === (o || t));
          // 書き出し済み：編集用のデータがあれば、参照画像や直した記録ごと戻す。前に書き出した物など、無いときは完成した形で開く。ほかの部位はそのまま残す
          if (o && it?.kind === 'glb') return busy(b, '開いています…', async () => {
            const { glb, work } = splitWork(await folder.open(o)), k = it.slots[0]; let p = null; if (work) try { p = await openProject(work); } catch (err) { console.warn(err); }
            const own = p?.items[k]; await host.wear(k, { ...(own || await host.solid(glb, k, it.name)), box: o }, p?.sex); host.close(); host.toast(own ? '続きを開きました。「元に戻す」で、開く前に戻せます' : '完成した形で開きました。参照画像と、直した記録はありません');
          });
          if (t) return busy(b, '用意しています…', async () => { host.save(new Blob([splitWork(await folder.open(t)).glb], { type: 'model/gltf-binary' }), `${it.name.replace(/[\\/:*?"<>|.\s]+/g, '_')}.glb`); await draw(); host.toast('GLBを端末に保存しました'); });
          if (o) busy(b, '開いています…', async () => { const p = await openProject(await folder.open(o)); await host.load(p, { folder: o }); host.close(); host.toast('続きを開きました。「元に戻す」で、開く前に戻せます'); });
          if (x && sure(b)) busy(b, '消しています…', async () => { await folder.drop(x); if (host.state.folder === x) host.remember({ folder: undefined }); await draw(); });
        };
      },
    };
  }

  // ---------- 端末（ファイル） ----------
  const file = async () => ({
    html: `<p>色や模様、直した内容も付いたまま、1つのファイルにします。期限はなく、このツールで開くと続きを直せます。</p>${nameBox(0, '<button class="btn main" id="fSave">端末に保存する</button>') || '<p class="note">保存できる装備がまだありません。</p>'}${savePlace()}
      <h3>端末から開く</h3><label class="drop" id="fDrop"><span class="note">「端末に保存」で作ったファイル（.ugc）を選びます。</span><span class="btn main">ファイルを選ぶ</span><input type="file" id="fPick" ${device() === 'pc' ? 'accept=".ugc"' : ''}></label><p class="note">ファイルは、この端末の中だけで開きます。元素メーカーでは使えません。</p>`,
    wire() {
      if ($('#fSave')) $('#fSave').onclick = (e) => busy(e.target, '保存しています…', async () => { const n = title(), d = new Date(), p = (v) => String(v).padStart(2, '0'); host.save(new Blob([await project(n)], { type: 'application/octet-stream' }), `${n.replace(/[\\/:*?"<>|.\s]+/g, '_').slice(0, 30)}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.ugc`); host.close(); host.toast('端末に保存しました'); });
      const go = (f) => f && busy($('#fDrop .btn'), '開いています…', async () => { if (f.size > 40e6) throw new Error('ファイルが大きすぎます。'); const p = await openProject(new Uint8Array(await f.arrayBuffer())); await host.load(p, {}); host.close(); host.toast('ファイルを開きました。「元に戻す」で、開く前に戻せます'); });
      $('#fPick').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; go(f); }; const drop = $('#fDrop'); drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over'); drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); go(e.dataTransfer.files[0]); };
    },
  });
  return { open(to = tab, made = []) { tab = to; name = null; out = made; return draw(); } };
}
