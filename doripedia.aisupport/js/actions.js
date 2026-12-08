// 掲示板・ホットトピック共通：利用ルール、いいねボタン、通報ボタン
import { h, svg, postJson, ICON } from './dom.js';
import { SITE_ROOT, postUrl, apiFetch } from './config.js';

const FALLBACK = { version: 0, title: 'ドリペディア掲示板 ご利用上の注意', rules: [], note: '' };
// ルールの正本は public/rules.json（サーバーの通報判定も同じファイルを使う）
export const RULES = await fetch(new URL('rules.json', SITE_ROOT)).then((r) => r.json()).catch(() => FALLBACK);
const RULES_KEY = `dp-board-rules-v${RULES.version}`;

export function rulesList() {
  return h('ul', { class: 'rules' }, RULES.rules.map((r) => h('li', {}, r)));
}

// 利用ルールのポップアップ。「確認しました」を押すまで、次回も表示する
export function showRules({ force = false } = {}) {
  if (!force && localStorage.getItem(RULES_KEY)) return;
  document.querySelector('#rulesDialog')?.remove();
  const ok = h('button', { type: 'button', class: 'btn-primary' }, '確認しました');
  const dlg = h('dialog', { id: 'rulesDialog', class: 'rules-dialog', 'aria-labelledby': 'rulesTitle' },
    h('h2', { id: 'rulesTitle' }, RULES.title),
    rulesList(),
    h('p', { class: 'rules-note' }, RULES.note),
    h('div', { class: 'rules-actions' }, ok),
  );
  ok.addEventListener('click', () => {
    localStorage.setItem(RULES_KEY, new Date().toISOString());
    dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  ok.focus();
}

// ---------------------------------------------------------------- いいね
export function likeButton(p, clientId, { compact = false, onChange } = {}) {
  const btn = h('button', {
    type: 'button',
    class: `like-btn${compact ? ' is-compact' : ''}${p.liked ? ' is-liked' : ''}`,
    'aria-pressed': String(Boolean(p.liked)),
    'aria-label': 'いいね',
  }, svg(ICON.heart), compact ? null : h('span', {}, 'いいね'), h('b', {}, p.likes));
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    btn.disabled = true;
    try {
      const r = await postJson(`/api/board/${p.id}/like`, { clientId });
      p.liked = r.liked;
      p.likes = r.likes;
      btn.classList.toggle('is-liked', r.liked);
      btn.setAttribute('aria-pressed', String(r.liked));
      btn.querySelector('b').textContent = r.likes;
      onChange?.(p);
    } finally { btn.disabled = false; }
  });
  return btn;
}

// ---------------------------------------------------------------- 通報
const FLAG = '<svg viewBox="0 0 24 24" class="ico-s"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>';

export function reportButton(p, clientId, { compact = false, onDone } = {}) {
  const btn = h('button', {
    type: 'button',
    class: `report-btn${compact ? ' is-compact' : ''}`,
    disabled: p.reported,
    title: p.reported ? '通報済み' : p.commentId ? 'このコメントを通報する' : 'この投稿を通報する',
    'aria-label': p.reported ? '通報済み' : '通報',
  }, svg(FLAG), compact ? null : h('span', {}, p.reported ? '通報済み' : '通報'));
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openReportDialog(p, clientId, (result) => {
      p.reported = true;
      btn.disabled = true;
      btn.title = '通報済み';
      if (!compact) btn.querySelector('span').textContent = '通報済み';
      onDone?.(result);
    });
  });
  return btn;
}

function openReportDialog(p, clientId, onReported) {
  document.querySelector('#reportDialog')?.remove();
  // 「削除されます」「DBに保存される場合」は禁止事項ではないので通報理由から外す
  const reasons = [...RULES.rules.filter((r) => !/削除されます|保存される場合/.test(r)), 'その他'];
  const err = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn-primary' }, '通報する');
  const cancel = h('button', { type: 'button', class: 'btn-ghost2' }, 'キャンセル');
  const form = h('form', { class: 'report-form' },
    h('fieldset', {},
      h('legend', {}, 'どのルールに違反していますか？'),
      reasons.map((r) => h('label', { class: 'radio' },
        h('input', { type: 'radio', name: 'reason', value: r, required: true }), h('span', {}, r))),
    ),
    h('label', { class: 'report-detail' }, '補足（任意）',
      h('textarea', { name: 'detail', rows: '3', maxlength: '300', placeholder: '気になった箇所などがあれば書いてください' })),
    err,
    h('div', { class: 'rules-actions' }, cancel, submit),
  );
  const body = h('div', {}, form);
  const dlg = h('dialog', { id: 'reportDialog', class: 'rules-dialog', 'aria-labelledby': 'reportTitle' },
    h('h2', { id: 'reportTitle' }, p.commentId ? 'コメントを通報する' : '投稿を通報する'),
    h('p', { class: 'report-target' }, `対象：${p.title}`),
    h('p', { class: 'rules-note' }, '通報された内容は、ご利用上の注意に照らしてAIが確認します。違反と判断されたものは削除され、AIが判断できないものは管理者が確認するまで非表示になります。'),
    body,
  );
  cancel.addEventListener('click', () => dlg.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (!fd.get('reason')) { err.textContent = '通報理由を選択してください'; return; }
    submit.disabled = true;
    submit.textContent = 'AIが確認中…';
    err.textContent = '';
    try {
      const r = await postJson(`/api/board/${p.id}/report`, { clientId, commentId: p.commentId || undefined, reason: fd.get('reason'), detail: fd.get('detail') });
      const close = h('button', { type: 'button', class: 'btn-primary' }, '閉じる');
      close.addEventListener('click', () => dlg.close());
      body.replaceChildren(
        h('div', { class: `report-result is-${r.result}` },
          h('p', {}, r.message),
          r.reason ? h('p', { class: 'report-reason' }, `AIの判断：${r.reason}`) : null,
        ),
        h('div', { class: 'rules-actions' }, close),
      );
      close.focus();
      onReported(r);
    } catch (ex) {
      err.textContent = ex.message;
      submit.disabled = false;
      submit.textContent = '通報する';
    }
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// ---------------------------------------------------------------- 共有（X・LINE・リンクのコピー）
// 外部のスクリプト（各SNSの埋め込みボタン）は読み込まず、共有用のURLを開くだけにする（閲覧の追跡をさせない）。
// 共有する文には、投稿者・質問者の名前を入れない（個人を特定できる情報を広めないため）。
const SITE = 'ドリペディア｜元素騎士ファンサイト';
const HASHTAGS = ['元素騎士', 'ドリペディア'];
const X_ICON = '<svg viewBox="0 0 24 24" class="ico-s ico-fill"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.3-8.3L1.8 3h6.4l4.4 5.9Zm-1.1 16.2h1.7L7.4 4.7H5.6Z"/></svg>';
const LINE_ICON = '<svg viewBox="0 0 24 24" class="ico-s ico-fill"><path d="M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.5s5.9-3.5 8.1-6C21.4 14.4 22 12.8 22 11c0-4.4-4.5-8-10-8Zm-3.9 10.6H6.2a.5.5 0 0 1-.5-.5V9.3a.5.5 0 0 1 1 0v3.3h1.4a.5.5 0 0 1 0 1Zm2-.5a.5.5 0 0 1-1 0V9.3a.5.5 0 0 1 1 0Zm4.6 0a.5.5 0 0 1-.9.3l-2-2.7v2.4a.5.5 0 0 1-1 0V9.3a.5.5 0 0 1 .9-.3l2 2.7V9.3a.5.5 0 0 1 1 0Zm3.1-2.4a.5.5 0 0 1 0 1h-1.4v.9h1.4a.5.5 0 0 1 0 1h-1.9a.5.5 0 0 1-.5-.5V9.3a.5.5 0 0 1 .5-.5h1.9a.5.5 0 0 1 0 1h-1.4v.9Z"/></svg>';
const LINK_ICON = '<svg viewBox="0 0 24 24" class="ico-s"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const SHARE_ICON = '<svg viewBox="0 0 24 24" class="ico-s"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/></svg>';

// 掲示板の投稿のURL（AIの回答も掲示板に保存された投稿のURLを共有する）
export { postUrl };

// 共有する文（長すぎるとXの文字数を超えるので短くする）
export function shareText({ kind, title }) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const short = t.length > 60 ? `${t.slice(0, 60)}…` : t;
  if (kind === 'info_wanted') return `「${short}」について情報を募集中です`;
  if (kind === 'ai') return `「${short}」をドリペディアのJESに聞いてみた`;
  return `「${short}」`;
}

function openShare(url) {
  window.open(url, '_blank', 'noopener,noreferrer,width=600,height=560');
}

// { id, kind: 'ai' | 'info_wanted' | 'user', title, compact }
export function shareButtons({ id, kind, title, compact = false }) {
  const url = postUrl(id);
  const text = shareText({ kind, title });
  const status = h('span', { class: 'share-status', role: 'status' });
  const btn = (icon, label, onclick, cls) => {
    const b = h('button', { type: 'button', class: `share-btn ${cls}`, 'aria-label': label, title: label }, svg(icon), compact ? null : h('span', {}, label.replace(/で共有$/, '')));
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onclick(); });
    return b;
  };
  const x = btn(X_ICON, 'Xで共有', () => {
    const u = new URL('https://x.com/intent/post');
    u.searchParams.set('text', `${text}\n${SITE}`);
    u.searchParams.set('url', url);
    u.searchParams.set('hashtags', HASHTAGS.join(','));
    openShare(u.toString());
  }, 'is-x');
  const line = btn(LINE_ICON, 'LINEで共有', () => {
    const u = new URL('https://social-plugins.line.me/lineit/share');
    u.searchParams.set('url', url);
    u.searchParams.set('text', `${text}｜${SITE}`);
    openShare(u.toString());
  }, 'is-line');
  const copy = btn(LINK_ICON, 'リンクをコピー', async () => {
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'コピーしました';
    } catch {
      status.textContent = 'コピーできませんでした';
    }
    setTimeout(() => { status.textContent = ''; }, 2000);
  }, 'is-copy');
  // スマホなどで使える端末の共有メニュー（Instagram・Discord など、端末に入っているアプリへ）
  const more = navigator.share ? btn(SHARE_ICON, 'その他のアプリで共有', () => {
    navigator.share({ title: SITE, text, url }).catch(() => {});
  }, 'is-more') : null;
  return h('div', { class: `share-row${compact ? ' is-compact' : ''}`, role: 'group', 'aria-label': '共有' },
    compact ? null : h('span', { class: 'share-label' }, '共有'), x, line, copy, more, status);
}

// ---------------------------------------------------------------- 「情報求む」の札
// 回答（投稿者以外からのコメント）が付いたら、「情報求む」に横線を引いて「回答あり」を並べる
export function wantedTag(p) {
  if (!p.infoWanted) return null;
  if (!p.answered) return h('span', { class: 'wanted' }, '情報求む');
  return h('span', { class: 'wanted-answered', title: '情報求む：回答あり' },
    h('s', { class: 'wanted is-answered' }, '情報求む'),
    h('span', { class: 'answered' }, '回答あり'));
}

// ---------------------------------------------------------------- 参考動画（YouTube の検索結果。公式の情報ではない）
// サムネイル画像は読み込まない（閲覧者の情報が外部に送られるのを避けるため、文字のリンクだけ）
export function videoBox(videos) {
  if (!videos?.length) return null;
  return h('section', { class: 'box video-box' },
    h('h3', {}, '参考動画（公式の情報ではありません）'),
    h('p', { class: 'video-note' }, 'YouTube で見つかった攻略動画です。内容はドリペディアで確認していません。最新の仕様と異なる場合があります。'),
    h('ul', {}, videos.map((v) => h('li', {},
      h('a', { href: v.url, target: '_blank', rel: 'noopener noreferrer' },
        svg('<svg viewBox="0 0 24 24" class="ico-s"><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3Z"/></svg>'),
        h('span', {}, v.title)),
      h('small', {}, `${v.channel}${v.publishedAt ? `・${String(v.publishedAt).slice(0, 10)}` : ''}`),
    ))));
}

// ---------------------------------------------------------------- AI回答への評価（イイネ・ワルイネ・回答が間違ってる）
// 1人1つ。同じボタンをもう一度押すと取り消し。詳しい意見は掲示板のコメントで
const FEEDBACK = [
  ['good', 'イイネ', '<svg viewBox="0 0 24 24" class="ico-s"><path d="M7 10v11H3V10Zm0 0 4-7a2.5 2.5 0 0 1 2.6 3.1L13 9h6a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/></svg>'],
  ['bad', 'ワルイネ', '<svg viewBox="0 0 24 24" class="ico-s"><path d="M7 14V3H3v11Zm0 0 4 7a2.5 2.5 0 0 0 2.6-3.1L13 15h6a2 2 0 0 0 2-2.3l-1.2-7A2 2 0 0 0 17.8 4H7"/></svg>'],
  ['wrong', '回答が間違ってる', '<svg viewBox="0 0 24 24" class="ico-s"><path d="M12 3 2 21h20Z"/><path d="M12 10v5M12 18h.01"/></svg>'],
];
const feedbackRows = new Map(); // 投稿id → 表示中の評価欄（回答ウインドウと掲示板の両方に出ることがある）

// kinds：出すボタン（回答ウインドウは3つ、掲示板のスレッドは「イイネ・ワルイネ」の2つ）
export function feedbackRow(postId, clientId, { kinds = null } = {}) {
  const buttons = new Map();
  let state = { counts: { good: 0, bad: 0, wrong: 0 }, mine: null };
  const render = () => {
    for (const [kind, btn] of buttons) {
      btn.classList.toggle('is-on', state.mine === kind);
      btn.setAttribute('aria-pressed', String(state.mine === kind));
      btn.querySelector('b').textContent = state.counts[kind] || 0;
    }
  };
  const row = h('div', { class: 'feedback-row', role: 'group', 'aria-label': 'この回答の評価' },
    h('span', { class: 'feedback-label' }, 'この回答は？'),
    FEEDBACK.filter(([kind]) => !kinds || kinds.includes(kind)).map(([kind, label, icon]) => {
      const btn = h('button', { type: 'button', class: `feedback-btn is-${kind}`, 'aria-pressed': 'false' }, svg(icon), h('span', {}, label), h('b', {}, '0'));
      btn.addEventListener('click', async () => {
        for (const b of buttons.values()) b.disabled = true;
        try {
          state = await postJson(`/api/board/${encodeURIComponent(postId)}/feedback`, { clientId, kind });
          render();
        } catch { /* 送れなかったときは何もしない */ }
        for (const b of buttons.values()) b.disabled = false;
      });
      buttons.set(kind, btn);
      return btn;
    }));
  // 今の数と自分の評価を読む
  apiFetch(`/api/board/${encodeURIComponent(postId)}/feedback?clientId=${encodeURIComponent(clientId)}`)
    .then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { state = d; render(); } }).catch(() => {});
  // ほかの人が評価したとき（サーバーからのお知らせ）に数だけ更新する
  const update = (counts) => { state = { ...state, counts }; render(); };
  update.row = row;
  feedbackRows.set(postId, [...(feedbackRows.get(postId) || []).filter((f) => f.row.isConnected), update]);
  return row;
}
export function onFeedbackEvent(ev) {
  const list = (feedbackRows.get(ev.id) || []).filter((f) => f.row.isConnected); // 画面から消えた評価欄は外す
  for (const f of list) f(ev.counts);
  if (list.length) feedbackRows.set(ev.id, list); else feedbackRows.delete(ev.id);
}

// コメントへのいいね（コメントは「いいね」だけ）。自分のコメントは数だけ表示する
export function commentLikeButton(postId, c, clientId) {
  const btn = h('button', {
    type: 'button', class: `like-btn is-compact is-comment${c.liked ? ' is-liked' : ''}`, 'data-comment-like': c.id,
    'aria-pressed': String(Boolean(c.liked)), 'aria-label': 'このコメントにいいね',
    title: c.isMine ? '自分のコメントには、いいねできません' : 'このコメントにいいね',
  }, svg(ICON.heart), h('b', {}, c.likes || 0));
  if (c.isMine) { btn.disabled = true; return btn; }
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      const r = await postJson(`/api/board/${encodeURIComponent(postId)}/comment-like`, { clientId, commentId: c.id });
      c.liked = r.liked;
      c.likes = r.likes;
      btn.classList.toggle('is-liked', r.liked);
      btn.setAttribute('aria-pressed', String(r.liked));
      btn.querySelector('b').textContent = r.likes;
    } catch { /* 送れなかったときは何もしない */ }
    btn.disabled = false;
  });
  return btn;
}
// ほかの人がいいねしたとき（サーバーからのお知らせ）に数だけ更新する
export function onCommentLikeEvent(ev) {
  document.querySelectorAll(`[data-comment-like="${CSS.escape(ev.commentId)}"] b`).forEach((b) => { b.textContent = ev.likes; });
}

// 「詳細回答を見る」：回答の材料にしたDBの情報を、テキストのページ（HTML）で開く。PDFはそのページから保存できる
export function detailButton(postId) {
  return h('a', { class: 'btn-detail', href: `${SITE_ROOT}detail/?id=${encodeURIComponent(postId)}`, target: '_blank', rel: 'noopener' },
    '詳細回答を見る');
}
