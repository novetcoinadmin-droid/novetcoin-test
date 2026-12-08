// 掲示板ビュー：一覧（検索・カテゴリ・並び替え）／詳細（いいね・コメント）／新規投稿
import { h, svg, ago, ymd, postJson, ICON } from './dom.js';
import { RULES, rulesList, showRules, likeButton, reportButton, shareButtons, wantedTag, videoBox, detailButton, feedbackRow, commentLikeButton, onCommentLikeEvent } from './actions.js';
import { imagePicker, imageList } from './images.js';
import { apiFetch } from './config.js';

const STATUS = {
  unverified: ['未確認', 'st-unverified'],
  ai_verified: ['AI確認済み', 'st-ai'],
  multi_verified: ['複数報告一致', 'st-multi'],
  official: ['公式確認済み', 'st-official'],
};

export function initBoard({ clientId, getName, setName }) {
  const $ = (s) => document.querySelector(s);
  const listEl = $('#boardList');
  const panel = $('#postPanel');
  const searchEl = $('#boardSearch');
  const sortEl = $('#boardSort');
  const chipsEl = $('#boardChips');
  const countEl = $('#boardCount');

  const kindEl = $('#boardKind');
  const wantedEl = $('#boardWanted');
  const st = { tax: { categories: [], kinds: [] }, category: '', kind: '', wanted: false, q: '', sort: 'new', posts: [], openId: null, mode: 'empty' };

  // ---------------------------------------------------------------- 一覧
  async function loadList() {
    const qs = new URLSearchParams({ category: st.category, kind: st.kind, q: st.q, sort: st.sort, clientId });
    if (st.wanted) qs.set('wanted', '1');
    const data = await (await apiFetch(`/api/board?${qs}`)).json();
    st.posts = data.posts;
    if (!st.tax.categories.length) {
      st.tax = data.taxonomy;
      renderChips();
      kindEl.append(...st.tax.kinds.map((k) => h('option', { value: k.id }, k.name)));
    }
    renderList();
  }

  function renderChips() {
    chipsEl.replaceChildren(...[{ id: '', name: 'すべて' }, ...st.tax.categories].map((c) => h('button', {
      type: 'button',
      class: `chip-btn${st.category === c.id ? ' is-active' : ''}`,
      'aria-pressed': String(st.category === c.id),
      title: c.description || null,
      onclick: () => { st.category = c.id; renderChips(); loadList(); },
    }, c.name)));
  }

  function topicTag(p) {
    return h('span', { class: 'cat' }, p.subcategoryName ? `${p.category} › ${p.subcategoryName}` : p.category);
  }

  function badge(status) {
    const [label, cls] = STATUS[status] || STATUS.unverified;
    return h('span', { class: `st ${cls}` }, label);
  }

  function renderList() {
    countEl.textContent = st.posts.length;
    if (!st.posts.length) {
      listEl.replaceChildren(h('li', { class: 'board-empty' }, st.q || st.category || st.kind || st.wanted ? '条件に合う投稿がありません。' : 'まだ投稿がありません。最初の投稿をしてみましょう。'));
      return;
    }
    listEl.replaceChildren(...st.posts.map((p) => p.hidden ? h('li', {},
      h('a', { class: `post-row is-hidden${p.id === st.openId ? ' is-open' : ''}`, href: `#/board/${p.id}` },
        h('div', { class: 'post-tags' }, topicTag(p)),
        h('strong', { class: 'post-title' }, p.title),
        h('div', { class: 'post-meta' }, h('span', {}, ago(p.createdAt))),
      )) : h('li', {},
      h('a', { class: `post-row${p.id === st.openId ? ' is-open' : ''}`, href: `#/board/${p.id}` },
        h('div', { class: 'post-tags' },
          wantedTag(p),
          topicTag(p),
          h('span', { class: 'kind' }, p.kindName),
          p.type === 'ai' ? h('span', { class: 'kind-ai' }, 'AI回答') : null,
          badge(p.status),
          p.hasEvidence ? h('span', { class: 'ev', title: 'エビデンス付き' }, svg(ICON.clip), 'エビデンス') : null,
        ),
        h('strong', { class: 'post-title' }, p.title),
        p.excerpt ? h('span', { class: 'post-excerpt' }, p.excerpt) : null,
        h('div', { class: 'post-meta' },
          h('span', {}, p.author),
          h('span', {}, ago(p.createdAt)),
          h('span', { class: `stat${p.liked ? ' is-liked' : ''}` }, svg(ICON.heart), p.likes),
          h('span', { class: 'stat' }, svg(ICON.comment), p.comments),
          h('span', { class: 'stat' }, svg(ICON.eye), p.views),
        ),
      ),
    )));
  }

  let searchTimer;
  searchEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { st.q = searchEl.value.trim(); loadList(); }, 250);
  });
  sortEl.addEventListener('change', () => { st.sort = sortEl.value; loadList(); });
  kindEl.addEventListener('change', () => { st.kind = kindEl.value; loadList(); });
  wantedEl.addEventListener('click', () => {
    st.wanted = !st.wanted;
    wantedEl.setAttribute('aria-pressed', String(st.wanted));
    loadList();
  });
  $('#newPostBtn').addEventListener('click', () => { location.hash = '#/board/new'; });
  $('#rulesBtn').addEventListener('click', () => showRules({ force: true }));

  // ---------------------------------------------------------------- 右パネル
  function renderEmpty() {
    st.mode = 'empty';
    panel.replaceChildren(
      h('header', { class: 'panel-head' }, h('h2', {}, 'ドリペディア掲示板について')),
      h('div', { class: 'post-body' },
        h('p', { class: 'lead' }, '元素騎士の知識を蓄積するための掲示板です。雑談よりも、攻略情報・実機検証・仕様確認などの情報共有を目的としています。'),
        h('section', { class: 'box' },
          h('h3', {}, 'ご利用上の注意'),
          rulesList(),
          h('p', { class: 'rules-note' }, RULES.note),
        ),
        h('section', { class: 'box' },
          h('h3', {}, '投稿のお願い'),
          h('ul', {},
            h('li', {}, '情報提供はスクリーンショット・公式告知URLなどのリンクをいただけると、信頼度が増します。'),
            h('li', {}, 'AIサポートの正式回答は、この掲示板に自動で保存されます。'),
            h('li', {}, '役に立った投稿には「いいね」を付けてください。注目度の目安になります。'),
          ),
        ),
        h('section', { class: 'box' },
          h('h3', {}, '確認バッジ'),
          h('ul', { class: 'badge-legend' },
            Object.entries(STATUS).map(([k, [label]]) => h('li', {}, badge(k), ' ', {
              unverified: 'まだ確認されていない情報',
              ai_verified: '添付エビデンス・DB情報と内容の整合をAIが確認できたもの（絶対に正しいという意味ではありません）',
              multi_verified: '複数の報告で内容が一致したもの',
              official: '公式情報で確認できたもの',
            }[k])),
          ),
        ),
        h('button', { type: 'button', class: 'btn-primary', onclick: () => { location.hash = '#/board/new'; } }, '新規投稿する'),
      ),
    );
  }

  function nameField(id) {
    const input = h('input', { id, maxlength: '20', placeholder: '名無しユーザー', value: getName(true) });
    input.addEventListener('input', () => setName(input.value.trim()));
    return input;
  }

  // wanted=true のときは「情報求む」タグを付けた相談用の投稿として開く（チャット欄の案内から）
  function renderCompose({ wanted = false } = {}) {
    st.mode = 'compose';
    st.openId = null;
    renderList();
    const err = h('p', { class: 'form-error', role: 'alert' });
    // 話題（大項目）を選ぶと、詳細（中項目）の選択肢が切り替わる
    const catSel = h('select', { name: 'category', required: true },
      h('option', { value: '' }, '選択してください'),
      st.tax.categories.map((c) => h('option', { value: c.id }, c.name)),
    );
    const subSel = h('select', { name: 'subcategory', disabled: true }, h('option', { value: '' }, '—'));
    catSel.addEventListener('change', () => {
      const children = st.tax.categories.find((c) => c.id === catSel.value)?.children || [];
      subSel.replaceChildren(h('option', { value: '' }, children.length ? '指定しない' : '—'),
        ...children.map((s) => h('option', { value: s.id }, s.name)));
      subSel.disabled = !children.length;
    });
    const picker = imagePicker({ max: 4 });
    const form = h('form', { class: 'post-form', autocomplete: 'off' },
      h('label', {}, 'ペンネーム', nameField('postName')),
      h('div', { class: 'form-row' },
        h('label', {}, '話題', catSel),
        h('label', {}, h('span', {}, '詳細 ', h('small', {}, '（任意）')), subSel),
        h('label', {}, '投稿の種類',
          h('select', { name: 'kind', required: true },
            h('option', { value: '' }, '選択してください'),
            st.tax.kinds.map((k) => h('option', { value: k.id }, k.name)),
          ),
        ),
      ),
      h('label', { class: 'wanted-check' },
        h('input', { type: 'checkbox', name: 'infoWanted', checked: wanted || null }),
        h('span', { class: 'wanted' }, '情報求む'),
        h('span', {}, 'ほかのユーザーに情報や相談を求める投稿にする')),
      h('label', {}, 'タイトル', h('input', { name: 'title', maxlength: '60', required: true, placeholder: '例：○○の素材はどこで取れる？' })),
      h('label', {}, '本文', h('textarea', { name: 'body', maxlength: '2000', rows: '9', required: true, placeholder: '質問・攻略情報・検証結果などを書いてください' })),
      h('p', { class: 'rules-note' }, '本文には外部リンクを書けません。リンクは下の「エビデンスURL」欄に入力してください。スクリーンショット画像やWebページを添付すると、AIが投稿内容との整合を確認し、確認できれば「AI確認済み」になります。'),
      h('div', { class: 'img-field' }, h('span', { class: 'field-label' }, '画像 ', h('small', {}, '（任意・スクリーンショットなど）')), picker.el),
      h('label', {}, h('span', {}, 'エビデンスURL ', h('small', {}, '（任意・1行に1件、最大3件。スクショ・動画・公式告知など）')),
        h('textarea', { name: 'evidence', rows: '3', placeholder: 'https://...' })),
      err,
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn-ghost2', onclick: () => history.back() }, 'キャンセル'),
        h('button', { type: 'submit', class: 'btn-primary' }, '投稿する'),
      ),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = '送信中…';
      err.textContent = '';
      try {
        const { post } = await postJson('/api/board', {
          clientId, name: getName(),
          category: fd.get('category'), subcategory: fd.get('subcategory') || '', kind: fd.get('kind'), infoWanted: fd.get('infoWanted') === 'on', title: fd.get('title'), body: fd.get('body'), evidence: fd.get('evidence'),
          images: picker.value(),
        });
        location.hash = `#/board/${post.id}`;
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
        btn.textContent = '投稿する';
      }
    });
    panel.replaceChildren(
      h('header', { class: 'panel-head' }, h('h2', {}, '新規投稿')),
      h('div', { class: 'post-body' }, form),
    );
    form.querySelector('select').focus();
  }

  async function openPost(id, { refresh = false } = {}) {
    st.mode = 'detail';
    st.openId = id;
    if (!refresh) {
      renderList();
      panel.replaceChildren(h('div', { class: 'post-body' }, h('p', { class: 'lead' }, '読み込み中…')));
    }
    const qs = new URLSearchParams({ clientId });
    if (refresh) qs.set('noview', '1');
    const res = await apiFetch(`/api/board/${encodeURIComponent(id)}?${qs}`);
    if (!res.ok) {
      const msg = res.status === 410 ? 'この投稿は利用ルール違反のため削除されました。' : '投稿が見つかりませんでした。';
      panel.replaceChildren(h('div', { class: 'post-body' }, h('p', { class: 'lead' }, msg)));
      return;
    }
    renderDetail((await res.json()).post);
  }

  // 「情報求む」の切り替え（質問の投稿で、投稿した本人だけ）
  function wantedToggle(p) {
    const err = h('span', { class: 'form-error', role: 'alert' });
    const btn = h('button', { type: 'button', class: p.infoWanted ? 'btn-ghost2' : 'btn-primary' },
      p.infoWanted ? '「情報求む」を外す' : '「情報求む」にする');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      err.textContent = '';
      try {
        const r = await postJson(`/api/board/${p.id}/wanted`, { clientId });
        const i = st.posts.findIndex((x) => x.id === p.id);
        if (i >= 0) { st.posts[i] = { ...st.posts[i], infoWanted: r.infoWanted }; renderList(); }
        renderDetail(r.post);
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
      }
    });
    return h('div', { class: 'wanted-toggle' },
      btn,
      h('small', {}, p.infoWanted
        ? 'ほかのユーザーに情報を募集中です。解決したら外せます。'
        : '「情報求む」にすると、掲示板で情報を募集していることが分かりやすくなり、寄せられたコメントはAIサポートの回答にも（未確認情報として）使われます。'),
      err);
  }

  // 確認状況（公式確認・複数報告一致・AIによるエビデンス確認）
  function verificationBox(p) {
    const v = p.verification;
    if (!v) return null;
    const ai = v.ai;
    const aiText = !ai ? (p.evidence?.length ? 'まだ確認していません' : 'エビデンスが無いため対象外です')
      : ai.state === 'checking' ? 'AIがエビデンスを確認しています…'
      : ai.state === 'done' && ai.result === 'verified' ? `エビデンスとの整合を確認しました。${ai.reason}`
      : ai.state === 'done' ? `エビデンスから内容を確認できませんでした。${ai.reason}`
      : ai.reason || '確認できませんでした';

    const confirmBtn = h('button', {
      type: 'button',
      class: `confirm-btn${v.confirmed ? ' is-on' : ''}`,
      'aria-pressed': String(v.confirmed),
      disabled: p.isAuthor || null,
      title: p.isAuthor ? '自分の投稿は確認できません' : '同じ内容をゲーム内で確認できたら押してください',
    }, v.confirmed ? '✓ 確認済み（取り消す）' : '自分も確認した');
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      try {
        const r = await postJson(`/api/board/${p.id}/confirm`, { clientId });
        renderDetail(r.post);
      } catch (ex) { alert(ex.message); confirmBtn.disabled = false; }
    });

    return h('section', { class: 'box ver-box' },
      h('h3', {}, '確認状況'),
      h('dl', {},
        h('dt', {}, '公式確認'),
        h('dd', {}, v.official ? `公式情報で確認済み（${ymd(v.official.at)}）${v.official.note ? `：${v.official.note}` : ''}` : 'なし'),
        h('dt', {}, '確認した人'),
        h('dd', {}, h('span', {}, `${v.confirmations} / ${v.threshold}人`, v.confirmations >= v.threshold ? '（複数報告一致）' : ''), ' ', confirmBtn),
        h('dt', {}, 'AI確認'),
        h('dd', { class: ai?.state === 'checking' ? 'is-checking' : '' }, aiText),
      ),
      h('p', { class: 'rules-note' }, '確認済みの投稿は、AIサポートの回答にも情報源として使われます（ドリペディアDBの次の優先度）。'),
    );
  }

  function renderDetail(p) {
    if (st.openId !== p.id) return;
    // 通報でAIが判断できなかった投稿は、管理者が確認するまで内容を見せない
    if (p.hidden) {
      panel.replaceChildren(h('div', { class: 'post-body' },
        h('p', { class: 'lead hidden-note' }, p.message),
        h('button', { type: 'button', class: 'btn-ghost2', onclick: () => { location.hash = '#/board'; } }, '一覧に戻る')));
      return;
    }
    const likeBtn = likeButton(p, clientId);
    const reportBtn = reportButton(p, clientId, {
      onDone: (r) => {
        if (r.result === 'removed') { st.posts = st.posts.filter((x) => x.id !== p.id); renderList(); }
        if (r.result === 'pending') { loadList(); openPost(p.id, { refresh: true }); } // 非表示になった
      },
    });

    const content = p.type === 'ai'
      ? [
          p.answer?.hasDetail ? detailButton(p.id) : null, // スレッドの一番上に「詳細回答を見る」
          h('p', { class: 'q-line' }, `${p.author}さんの質問：`, h('b', {}, p.question)),
          h('p', { class: 'a-lead' }, p.answer.lead),
          p.answer.steps?.length ? h('ol', { class: 'a-steps static' }, p.answer.steps.map((s, i) => h('li', { class: 'a-step' },
            h('span', { class: 'a-num' }, i + 1), h('span', { class: 'a-label' }, s.label), h('span', { class: 'a-detail' }, s.detail)))) : null,
          p.answer.note ? h('p', { class: 'a-note' }, p.answer.note) : null,
          // AIサポートの回答への評価（掲示板では「イイネ・ワルイネ」）
          feedbackRow(p.id, clientId, { kinds: ['good', 'bad'] }),
          videoBox(p.answer.videos),
          h('section', { class: 'box' },
            h('h3', {}, '参照情報（ソース）'),
            p.sources?.length
              ? h('ul', {}, p.sources.map((s) => h('li', {},
                  s.tier ? h('span', { class: `tier tier-${s.tier}` }, `優先${s.tier}：${s.tierName}`) : null, ' ',
                  `${s.name || '-'}　`,
                  s.url ? h('a', s.url.startsWith('#') ? { href: s.url } : { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.url.startsWith('#') ? '投稿を見る' : s.url) : null,
                  `　公開日：${ymd(s.sourceDate)}　DB最終更新：${ymd(s.updatedAt)}`)))
              : h('ul', {}, h('li', {}, '情報元：なし（ドリペディアDB・掲示板の認証済み投稿に該当がなく、ソースで裏付けされていない回答です）')),
            h('ul', {}, h('li', {}, `AI確認日：${ymd(p.checkedAt)}　回答ID：${p.answer.answerId}`)),
          ),
        ]
      : [
          h('div', { class: 'post-text' }, p.body),
          imageList(p.images),
          p.evidence?.length ? h('section', { class: 'box' },
            h('h3', {}, 'エビデンス'),
            h('ul', {}, p.evidence.map((u) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u)))),
          ) : h('p', { class: 'no-ev' }, 'エビデンスの添付はありません。'),
          verificationBox(p),
        ];

    // コメントの表示。JES（AI）の返信は、返信先のコメントのすぐ下に並べる
    const byId = new Map(p.comments.map((c) => [c.id, c]));
    const replies = new Map();
    for (const c of p.comments) if (c.byAi && c.replyTo && byId.has(c.replyTo)) replies.set(c.replyTo, [...(replies.get(c.replyTo) || []), c]);
    const verifyBadge = (v) => {
      if (!v) return null;
      if (v.state === 'checking') return h('span', { class: 'c-verify is-checking' }, 'AIがエビデンスを確認中…');
      if (v.state === 'done' && v.result === 'verified') return h('span', { class: 'c-verify is-ok', title: v.reason }, '✓ エビデンス確認済み');
      return h('span', { class: 'c-verify', title: v.reason }, 'エビデンス未確認');
    };
    const commentItem = (c) => {
      if (c.hidden || c.removed) return h('li', { class: 'is-hidden' }, h('p', { class: 'hidden-note' }, c.text));
      if (c.byAi) {
        const target = byId.get(c.replyTo);
        return h('li', { class: 'is-ai-reply' },
          h('div', { class: 'c-head' }, h('b', {}, 'JES'), h('span', { class: 'c-reply-to' }, target ? `↳ ${target.author || ''}さんへの返信` : '↳ 返信'), h('time', { datetime: c.at }, ago(c.at))),
          h('p', {}, c.text));
      }
      return h('li', {},
        h('div', { class: 'c-head' }, h('b', {}, c.author), h('time', { datetime: c.at }, ago(c.at)), verifyBadge(c.verification),
          commentLikeButton(p.id, c, clientId),
          reportButton({ id: p.id, commentId: c.id, title: `${c.author}さんのコメント「${(c.text || '画像').slice(0, 30)}」`, reported: c.reported }, clientId, {
            compact: true,
            onDone: (r) => { if (r.result !== 'kept') openPost(p.id, { refresh: true }); },
          })),
        c.text ? h('p', {}, c.text) : null,
        imageList(c.images),
        c.evidence?.length ? h('ul', { class: 'c-evidence' }, c.evidence.map((u) => h('li', {}, 'エビデンス：', h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u)))) : null,
      );
    };
    const ordered = p.comments.filter((c) => !(c.byAi && c.replyTo && byId.has(c.replyTo)))
      .flatMap((c) => [c, ...(replies.get(c.id) || [])]);
    const commentList = h('ol', { class: 'comments' }, ordered.map(commentItem));
    const cErr = h('p', { class: 'form-error', role: 'alert' });
    const cForm = h('form', { class: 'comment-form', autocomplete: 'off' },
      h('textarea', { name: 'text', rows: '2', maxlength: '500', placeholder: 'コメントを書く（補足情報・検証結果など）', 'aria-label': 'コメント' }),
      h('button', { type: 'submit', class: 'btn-primary' }, 'コメント'),
      h('input', { name: 'evidence', type: 'url', maxlength: '500', class: 'c-evidence-input', placeholder: 'エビデンスURL（任意・根拠となるページや動画のリンク）', 'aria-label': 'エビデンスURL' }),
    );
    const cPicker = imagePicker({ max: 2, label: '画像' });
    cForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ta = cForm.querySelector('textarea');
      const evInput = cForm.querySelector('input[name=evidence]');
      const images = cPicker.value();
      if (!ta.value.trim() && !images.length) return;
      cErr.textContent = '';
      const btn = cForm.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const evidence = evInput.value.trim() ? [evInput.value.trim()] : [];
        const { post } = await postJson(`/api/board/${p.id}/comments`, { clientId, name: getName(), text: ta.value, images, evidence });
        ta.value = '';
        evInput.value = '';
        cPicker.clear();
        renderDetail(post);
      } catch (ex) { cErr.textContent = ex.message; }
      btn.disabled = false;
    });

    panel.replaceChildren(
      h('header', { class: 'panel-head' },
        h('div', { class: 'post-tags' },
          wantedTag(p),
          topicTag(p),
          h('span', { class: 'kind' }, p.kindName),
          p.type === 'ai' ? h('span', { class: 'kind-ai' }, 'AI回答') : null,
          badge(p.status),
        ),
        h('span', { class: 'post-id' }, p.id),
      ),
      h('div', { class: 'post-body' },
        h('h2', { class: 'detail-title' }, p.title),
        h('div', { class: 'post-meta' },
          h('span', {}, p.type === 'ai' ? `質問者：${p.author}` : `投稿者：${p.author}`),
          h('span', {}, ymd(p.createdAt)),
          h('span', { class: 'stat' }, svg(ICON.eye), p.views),
        ),
        content,
        p.canToggleWanted ? wantedToggle(p) : null,
        h('div', { class: 'detail-actions' }, likeBtn, reportBtn,
          h('button', { type: 'button', class: 'btn-ghost2', onclick: () => { location.hash = '#/board'; } }, '一覧に戻る')),
        shareButtons({ id: p.id, kind: p.infoWanted || (p.tags || []).includes('info_wanted') ? 'info_wanted' : p.type === 'ai' ? 'ai' : 'user', title: p.question || p.title }),
        h('section', { class: 'comments-wrap' },
          h('h3', {}, `コメント（${p.comments.length}）`),
          p.comments.length ? commentList : h('p', { class: 'no-ev' }, 'まだコメントはありません。'),
          cForm, cPicker.el, cErr,
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- 外部から
  let loaded = false;
  return {
    async show(sub) {
      showRules();
      if (!loaded) { loaded = true; await loadList(); }
      if (sub === 'new') renderCompose();
      else if (sub === 'ask') renderCompose({ wanted: true });
      else if (sub) openPost(sub);
      else { st.openId = null; renderList(); renderEmpty(); }
    },
    // SSE の board イベント
    onEvent(ev) {
      if (ev.type === 'comment_like') { onCommentLikeEvent(ev); return; } // コメントのいいねの数だけ更新
      if (!loaded) return;
      if (ev.type === 'removed') {
        st.posts = st.posts.filter((x) => x.id !== ev.post.id);
        renderList();
        if (st.openId === ev.post.id && st.mode === 'detail') {
          panel.replaceChildren(h('div', { class: 'post-body' }, h('p', { class: 'lead' }, 'この投稿は利用ルール違反のため削除されました。')));
        }
        return;
      }
      const i = st.posts.findIndex((x) => x.id === ev.post.id);
      if (ev.type === 'created' && i < 0) {
        if (!st.q && (!st.category || st.category === ev.post.categoryId) && (!st.kind || st.kind === ev.post.kind)) { loadList(); }
        return;
      }
      if (i >= 0) {
        // liked はクライアントごとなので自分の値を保持
        st.posts[i] = { ...ev.post, liked: st.posts[i].liked };
        renderList();
      }
      if ((ev.commentAdded || ev.verificationChanged) && (ev.commentAdded || ev.verificationChanged) === st.openId && st.mode === 'detail') openPost(st.openId, { refresh: true });
    },
  };
}
