// 管理者画面（#/admin）：公式確認・通報対応・非表示の確認・削除と復元（投稿・コメント）・AI再確認・公開チャットの削除
// タブには出さない。ADMIN_TOKEN を入力した人だけが操作できる（トークンはこのタブを閉じると消える）
import { h, ago, ymd, hhmm } from './dom.js';
import { apiFetch } from './config.js';

const STATUS = { unverified: '未確認', ai_verified: 'AI確認済み', multi_verified: '複数報告一致', official: '公式確認済み' };
const AI_STATE = {
  checking: 'AIが確認中',
  done: '確認済み',
  skipped: '確認なし',
  error: 'エラー',
};
const VERDICT = { removed: '削除', kept: '違反なし', pending: '判断できず（非表示）' };
const TOKEN_KEY = 'dp-admin-token';

export function initAdmin() {
  const root = document.querySelector('#adminRoot');
  let filter = 'attention';

  const token = () => sessionStorage.getItem(TOKEN_KEY) || '';

  async function api(path, opts = {}) {
    const res = await apiFetch(path, {
      ...opts,
      headers: { 'content-type': 'application/json', 'x-admin-token': token(), ...(opts.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || '失敗しました'), { status: res.status });
    return data;
  }

  function renderLogin(message = '') {
    const input = h('input', { type: 'password', placeholder: 'ADMIN_TOKEN', autocomplete: 'off', 'aria-label': '管理者トークン' });
    const form = h('form', { class: 'admin-login' },
      h('p', {}, '管理者トークン（ADMIN_TOKEN）を入力してください。'),
      input,
      h('button', { type: 'submit', class: 'btn-primary' }, 'ログイン'),
      message ? h('p', { class: 'form-error' }, message) : null,
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      sessionStorage.setItem(TOKEN_KEY, input.value.trim());
      load();
    });
    root.replaceChildren(form);
    input.focus();
  }

  async function load() {
    if (!token()) return renderLogin();
    let data;
    try {
      data = filter === 'chat' ? await api('/api/admin/chat') : await api(`/api/admin/posts?filter=${filter}`);
    } catch (err) {
      if (err.status === 401) sessionStorage.removeItem(TOKEN_KEY);
      return renderLogin(err.message);
    }
    if (filter === 'chat') renderChat(data.chat); else render(data.posts);
  }

  // 公開チャットの発言（最近のもの）。削除すると全員の画面から消える
  function renderChat(chat) {
    const list = [...chat].reverse();
    root.replaceChildren(
      tools(list.length),
      list.length ? h('ol', { class: 'admin-chat' }, list.map((m) => h('li', {},
        h('time', { datetime: m.at }, `${ymd(m.at)} ${hhmm(m.at)}`),
        h('b', {}, m.name || ''),
        h('span', { class: 'msg-text' }, m.text),
        h('button', {
          type: 'button', class: 'report-btn',
          onclick: async () => {
            if (!confirm(`この発言を削除しますか？\n「${String(m.text).slice(0, 60)}」`)) return;
            try { await api(`/api/admin/chat/${encodeURIComponent(m.id)}`, { method: 'POST', body: '{}' }); load(); } catch (err) { alert(err.message); }
          },
        }, '削除する'),
      ))) : h('p', { class: 'board-empty' }, 'チャットの発言はありません。'),
    );
  }

  async function act(id, action, note, extra = {}) {
    try {
      await api(`/api/admin/posts/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ action, note, ...extra }) });
      setTimeout(load, action === 'recheck' ? 1500 : 0);
    } catch (err) {
      alert(err.message);
    }
  }

  function tools(count) {
    const sel = h('select', { 'aria-label': '表示する内容' },
      [['attention', '要対応（非表示中・確認待ちの通報や画像・未確認のエビデンス付き投稿）'], ['hidden', '非表示中（AIが判断できなかった通報）'], ['reported', '通報あり'], ['removed', '削除済み'], ['all', 'すべての投稿'], ['chat', '公開チャット']]
        .map(([v, l]) => h('option', { value: v, selected: v === filter ? true : null }, l)));
    sel.addEventListener('change', () => { filter = sel.value; load(); });
    return h('div', { class: 'admin-tools' },
      sel,
      h('button', { type: 'button', class: 'btn-ghost2', onclick: load }, '再読み込み'),
      h('button', {
        type: 'button', class: 'btn-ghost2',
        title: 'AIが投稿した「情報求む」へのコメントで、JES の返信がまだのものに返信します',
        onclick: async (e) => {
          e.target.disabled = true;
          e.target.textContent = '返信中…';
          try {
            const r = await api('/api/admin/backfill-replies', { method: 'POST', body: '{}' });
            alert(`JES が ${r.replied.length} 件のコメントに返信しました（対象 ${r.targets} 件）`);
          } catch (err) { alert(err.message); }
          load();
        },
      }, '既存のコメントにJESが返信'),
      h('button', {
        type: 'button', class: 'btn-ghost2',
        title: 'Gemini の音声生成で、JES の声の見本を作ります（決まった台詞だけを音声にします）',
        onclick: () => voicePanel(),
      }, 'JESの音声'),
      h('button', { type: 'button', class: 'btn-ghost2', onclick: () => { sessionStorage.removeItem(TOKEN_KEY); renderLogin(); } }, 'ログアウト'),
      h('span', { class: 'admin-count' }, `${count}件`),
    );
  }

  // JES の音声：見本を聞いて声を選ぶ → 選んだ声で全部の台詞を作る
  async function voicePanel() {
    const box = h('section', { class: 'admin-voice box' }, h('p', {}, '見本を作っています（20秒ほどかかります）…'));
    root.prepend(box);
    try {
      const r = await api('/api/admin/voice', { method: 'POST', body: JSON.stringify({ mode: 'samples' }) });
      box.replaceChildren(
        h('h3', {}, 'JESの音声：声を選んでください'),
        h('p', {}, `見本の台詞：「${r.text}」。選ぶと、決まった台詞（12種類）をその声で作り、サイトで使います（1分ほどかかります）。`),
        h('ul', {}, r.samples.map((x) => h('li', {},
          h('b', {}, x.voice), ' ',
          x.error ? h('span', {}, x.error) : [
            h('audio', { controls: true, src: x.url, preload: 'none' }), ' ',
            h('button', {
              type: 'button', class: 'btn-ghost2',
              onclick: async (e) => {
                const btn = e.target;
                btn.disabled = true;
                const call = (b) => api('/api/admin/voice', { method: 'POST', body: JSON.stringify({ voice: x.voice, run, ...b }) });
                const run = Date.now().toString(36);
                try {
                  // 台詞を1つずつ作る（まとめて作ると処理の上限を超えるため）。失敗した台詞は2回までやり直す
                  const { keys } = await call({ mode: 'keys' });
                  for (const [i, key] of keys.entries()) {
                    btn.textContent = `作成中… ${i + 1}/${keys.length}`;
                    for (let t = 0; ; t++) {
                      try { await call({ mode: 'line', key }); break; } catch (err) { if (t >= 2) throw err; }
                    }
                  }
                  const m = await call({ mode: 'finish' });
                  alert(`「${m.voice}」の声で ${Object.keys(m.lines).length} 個の台詞を作りました。サイトの音声はこの声になります。`);
                  box.remove();
                } catch (err) { alert(err.message); btn.disabled = false; btn.textContent = 'この声にする'; }
              },
            }, 'この声にする'),
          ]))),
        h('button', { type: 'button', class: 'btn-ghost2', onclick: () => box.remove() }, '閉じる'),
      );
    } catch (err) {
      box.replaceChildren(h('p', {}, err.message), h('button', { type: 'button', class: 'btn-ghost2', onclick: () => box.remove() }, '閉じる'));
    }
  }

  function render(posts) {
    root.replaceChildren(
      tools(posts.length),
      posts.length
        ? h('ol', { class: 'admin-list' }, posts.map(card))
        : h('p', { class: 'board-empty' }, '該当する投稿はありません。'),
    );
  }

  function card(p) {
    const v = p.verification;
    const isUser = p.type === 'user';
    const btn = (label, action, { danger = false, note = null } = {}) => h('button', {
      type: 'button',
      class: danger ? 'report-btn' : 'btn-ghost2',
      onclick: () => {
        let n = note;
        if (action === 'official') n = prompt('公式確認のメモ（確認した公式情報の名前やURLなど）', '');
        if (action === 'remove') n = prompt('削除の理由', '利用ルール違反');
        if ((action === 'official' || action === 'remove') && n === null) return;
        act(p.id, action, n);
      },
    }, label);

    return h('li', { class: `admin-card${p.removed ? ' is-removed' : ''}` },
      h('div', { class: 'admin-head' },
        h('span', { class: 'post-id' }, p.id),
        h('span', { class: 'cat' }, p.subcategoryName ? `${p.category} › ${p.subcategoryName}` : p.category),
        h('span', { class: 'kind' }, p.kindName),
        p.type === 'ai' ? h('span', { class: 'kind-ai' }, 'AI回答') : null,
        h('span', { class: `st st-${p.status === 'unverified' ? 'unverified' : p.status === 'ai_verified' ? 'ai' : p.status === 'multi_verified' ? 'multi' : 'official'}` }, STATUS[p.status] || p.status),
        p.removed ? h('span', { class: 'st st-unverified' }, '削除済み') : null,
        p.hidden && !p.removed ? h('span', { class: 'st st-unverified' }, '非表示中') : null,
        h('a', { href: `#/board/${p.id}`, class: 'admin-open' }, '投稿を開く'),
      ),
      h('strong', { class: 'post-title' }, p.title),
      h('div', { class: 'post-meta' }, h('span', {}, `投稿者：${p.author}`), h('span', {}, ago(p.createdAt)), h('span', {}, `いいね ${p.likes}`)),
      isUser ? h('p', { class: 'admin-body' }, p.body.slice(0, 400)) : h('p', { class: 'admin-body' }, p.answer?.lead || ''),
      p.evidence?.length ? h('ul', { class: 'admin-ev' }, p.evidence.map((u) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u)))) : null,

      isUser ? h('dl', { class: 'admin-ver' },
        h('dt', {}, 'AI確認'),
        h('dd', {}, v.ai ? `${AI_STATE[v.ai.state] || v.ai.state}${v.ai.result ? `（${v.ai.result === 'verified' ? '一致' : '確認できず'}）` : ''}：${v.ai.reason || '-'}` : '未実施'),
        h('dt', {}, '確認した人'),
        h('dd', {}, `${p.confirmationsCount} / ${v.threshold}人`),
        h('dt', {}, '公式確認'),
        h('dd', {}, v.official ? `${ymd(v.official.at)} ${v.official.note || ''}` : 'なし'),
      ) : null,

      p.feedback ? h('p', { class: p.feedback.wrong > p.feedback.reviewed ? 'admin-hidden' : 'admin-body' },
        `評価：イイネ ${p.feedback.good}・ワルイネ ${p.feedback.bad}・回答が間違ってる ${p.feedback.wrong}`,
        p.feedback.wrong > p.feedback.reviewed ? `（未確認 ${p.feedback.wrong - p.feedback.reviewed}件。回答を確認し、誤りなら投稿を削除してください）` : '') : null,
      p.hidden && !p.removed ? h('p', { class: 'admin-hidden' }, `非表示中：${ymd(p.hidden.at)} 通報をAIが判断できなかったため（${p.hidden.reason || '-'}）。内容を確認して「表示に戻す」か「削除する」を選んでください。`) : null,
      p.comments?.length ? h('div', { class: 'admin-comments' },
        h('b', {}, `コメント ${p.comments.length}件`),
        h('ul', {}, p.comments.map((c) => h('li', {},
          c.removed ? h('span', { class: 'st st-unverified' }, '削除済み') : c.hidden ? h('span', { class: 'st st-unverified' }, '非表示中') : null, ' ',
          h('b', {}, `${c.author}：`), c.text || '（画像のみ）',
          c.hidden ? h('span', { class: 'admin-hidden' }, `（AIの判断：${c.hidden.reason || '-'}）`) : null,
          h('span', { class: 'admin-actions' },
            c.removed ? h('button', { type: 'button', class: 'btn-ghost2', onclick: () => act(p.id, 'comment_restore', null, { commentId: c.id }) }, '復元する') : null,
            c.hidden ? h('button', { type: 'button', class: 'btn-ghost2', onclick: () => act(p.id, 'comment_unhide', null, { commentId: c.id }) }, '表示に戻す') : null,
            !c.removed ? h('button', {
              type: 'button', class: 'report-btn',
              onclick: () => { const n = prompt('削除の理由', '利用ルール違反'); if (n !== null) act(p.id, 'comment_remove', n, { commentId: c.id }); },
            }, '削除する') : null,
          ),
        ))),
      ) : null,
      p.reports?.length ? h('div', { class: 'admin-reports' },
        h('b', {}, `通報 ${p.reports.length}件`),
        h('ul', {}, p.reports.map((r) => h('li', { class: r.resolved ? 'is-resolved' : '' },
          `${ymd(r.at)}${r.commentId ? `［コメント ${r.commentId}］` : ''}「${r.reason}」`, r.detail ? ` 補足：${r.detail}` : '',
          ` → AI判定：${VERDICT[r.verdict?.result] || '-'}`, r.verdict?.reason ? `（${r.verdict.reason}）` : '',
          r.resolved ? ' ✓対応済み' : '',
        ))),
      ) : null,
      p.pendingImages?.length ? h('div', { class: 'admin-images' },
        h('b', {}, `確認待ちの画像 ${p.pendingImages.length}枚`),
        h('div', { class: 'admin-img-list' }, p.pendingImages.map((im) => {
          const img = h('img', { alt: '確認待ちの画像', class: 'admin-img' });
          // 確認待ちの画像は公開されていないので、管理者トークン付きで取得して表示する
          apiFetch(`/api/admin/image/${encodeURIComponent(im.id)}`, { headers: { 'x-admin-token': token() } })
            .then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) img.src = URL.createObjectURL(b); });
          return h('figure', { class: 'admin-img-item' }, img,
            h('figcaption', {}, `${im.owner === 'post' ? '投稿の画像' : `コメント ${im.owner} の画像`}：${im.reason || ''}`),
            h('div', { class: 'admin-actions' },
              h('button', { type: 'button', class: 'btn-ghost2', onclick: () => act(p.id, 'image_ok', null, { imageId: im.id }) }, '公開する'),
              h('button', { type: 'button', class: 'report-btn', onclick: () => act(p.id, 'image_reject', null, { imageId: im.id }) }, '削除する')));
        })),
      ) : null,
      p.removed ? h('p', { class: 'admin-removed' }, `削除：${ymd(p.removed.at)}（${p.removed.by === 'admin' ? '管理者' : 'AI判定'}）${p.removed.reason || ''}`) : null,

      h('div', { class: 'admin-actions' },
        isUser && !p.removed ? (v.official ? btn('公式確認を外す', 'unofficial') : btn('公式確認済みにする', 'official')) : null,
        isUser && !p.removed && p.evidence?.length ? btn('AIで再確認', 'recheck') : null,
        p.reports?.some((r) => !r.resolved) ? btn('通報を対応済みにする', 'resolve_reports') : null,
        p.hidden && !p.removed ? btn('表示に戻す（問題なし）', 'unhide') : null,
        p.feedback && p.feedback.wrong > p.feedback.reviewed ? btn('「間違ってる」を確認済みにする', 'feedback_reviewed') : null,
        p.removed ? btn('復元する', 'restore') : btn('削除する', 'remove', { danger: true }),
      ),
    );
  }

  return {
    show() { load(); },
    onEvent() { /* 管理画面は手動で再読み込み */ },
  };
}
