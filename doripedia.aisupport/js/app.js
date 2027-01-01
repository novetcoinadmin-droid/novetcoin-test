import { Hologram, POSE_LABELS } from './hologram.js';
import { decodeText, typeText } from './fx.js';
import { h, svg, hhmm, ymd, postJson as post, ICON } from './dom.js';
import { initBoard } from './board.js';
import { initHot } from './hot.js';
import { LEARNING_UPDATES } from './learningUpdates.js';
import { initAdmin } from './admin.js';
import { shareButtons, wantedTag, videoBox, feedbackRow, onFeedbackEvent, detailButton } from './actions.js';
import { apiFetch } from './config.js';
import { openEvents } from './events.js';
import { initVoice, onAsked, onPhase, onAnswer, play as playVoice } from './voice.js';

const $ = (sel) => document.querySelector(sel);
const ICON_USER = ICON.user;
const ICON_BOT = ICON.bot;


// ---------------------------------------------------------------- 状態
const ui = {
  serverPose: 'welcome',
  localPreview: false,
  phase: 'idle',
  current: null,
  answer: null,
  dbConnected: false,
  waiting: 0,
  clarifying: new Map(), // 聞き返しの返事待ち：answerId -> 締め切り（ISO）
  clarifyMine: null,     // 自分の質問の聞き返し：{ answerId, options, expiresAt }（回答ウインドウに出す）
};

// このブラウザから送った質問の回答ID（聞き返しの候補ボタンを押せるのは本人だけ）
const myAsks = new Set(JSON.parse(sessionStorage.getItem('dp-my-asks') || '[]'));
function rememberAsk(r) {
  if (!r?.answerId) return;
  myAsks.add(r.answerId);
  sessionStorage.setItem('dp-my-asks', JSON.stringify([...myAsks].slice(-20)));
}

const clientId = localStorage.getItem('dp-client') || crypto.randomUUID();
localStorage.setItem('dp-client', clientId);
const nameInput = $('#nameInput');
nameInput.value = localStorage.getItem('dp-name') || '';
function setName(v) {
  localStorage.setItem('dp-name', v);
  if (document.activeElement !== nameInput) nameInput.value = v;
}
nameInput.addEventListener('input', () => setName(nameInput.value.trim()));
// raw=true は入力欄の初期値用（未設定なら空文字）
// AIサポートの名前。名前の意味（Just Enough Support）は、聞かれたときだけ答える（server/pipeline/navigator.js）
const AI_NAME = 'JES（ジェス）';
const jesIntro = () => {
  const name = myName(true);
  return `私の名前は${AI_NAME}よろしくお願いします。\n${name ? `${name}さん、` : ''}ドリペディアへようこそ。${matchMedia('(max-width: 760px)').matches ? '上の「チャットで質問する」' : '右下の入力欄'}から、元素騎士について何でも質問してください。`;
};

const myName = (raw = false) => {
  const v = localStorage.getItem('dp-name') || '';
  return raw ? v : v || '名無しユーザー';
};

// ---------------------------------------------------------------- キャラクター
const hologram = new Hologram($('#charCanvas'), {
  poses: Object.keys(POSE_LABELS),
  onPoseShown: (pose) => { $('#poseLabel').textContent = `STATE: ${POSE_LABELS[pose]}`; },
});
function applyPose() {
  hologram.setPose(ui.localPreview ? 'thinking' : ui.serverPose);
}


// ---------------------------------------------------------------- 回答ウインドウ
const answerContent = $('#answerContent');

// ---------------------------------------------------------------- 待機中の表示（自動で切り替え）
// 最新の回答は、回答から10分間（ほかの質問が来るまで）表示する。
// 10分たったら「サイトの使い方 → よくある質問 → ホットトピックス → 学習・更新情報」を順に切り替える。
const ANSWER_KEEP_MS = 10 * 60 * 1000;
const SLIDE_MS = 15_000;
const SLIDES = [
  ['howto', 'サイトの使い方'],
  ['faq', 'よくある質問'],
  ['hot', 'ホットトピックス'],
  ['learn', '学習・更新情報'],
];
let slideIndex = 0;
let slideTimer = null;
let answerExpireTimer = null;

const answerFresh = (a) => Boolean(a && Date.now() - Date.parse(a.checkedAt || 0) < ANSWER_KEEP_MS);

function stopSlides() {
  clearInterval(slideTimer);
  slideTimer = null;
}
function startSlides() {
  if (slideTimer) return;
  renderSlide();
  slideTimer = setInterval(() => { slideIndex = (slideIndex + 1) % SLIDES.length; renderSlide(); }, SLIDE_MS);
}
function goSlide(i) {
  slideIndex = i;
  stopSlides();
  startSlides(); // 押してから15秒は、その表示のまま
}

function slideTabs() {
  return h('div', { class: 'slide-tabs', role: 'tablist', 'aria-label': '表示の切り替え' }, SLIDES.map(([key, label], i) => h('button', {
    type: 'button', role: 'tab', class: `slide-tab${i === slideIndex ? ' is-active' : ''}`,
    'aria-selected': String(i === slideIndex), onclick: () => goSlide(i),
  }, label)));
}

function renderSlide() {
  $('#answerId').textContent = '回答ID : -';
  setDbBadge(ui.dbConnected, null);
  const key = SLIDES[slideIndex][0];
  if (key === 'howto') renderHowTo();
  else if (key === 'faq') renderIdle();
  else if (key === 'learn') renderLearnSlide();
  else renderHotSlide();
}

function renderHowTo() {
  const where = matchMedia('(max-width: 760px)').matches ? '上の「チャットで質問する」' : '右下の入力欄';
  const title = h('h3', { class: 'a-title' });
  const steps = [
    ['AIサポートに質問', `${where}から質問すると、AIナビゲーターのJESが、ドリペディアDB（公式情報を優先）をもとに回答します。公式リンクのご案内もできます。`],
    ['回答は掲示板に保存', '回答は掲示板に自動で保存されます。あとから見直したり、XやLINEで共有したりできます。'],
    ['分からないことは「情報求む」', 'DBに情報がない質問は、掲示板に「情報求む」として投稿されます。コメントで寄せられた情報は、次からAIの回答にも使われます（エビデンス付きは確認済みの情報として）。'],
    ['ホットトピック', '24時間でいいねが多かった話題をチェックできます。気になる投稿にはいいね・コメントで参加しましょう。'],
  ];
  answerContent.replaceChildren(
    slideTabs(),
    title,
    h('ol', { class: 'a-steps' }, steps.map(([label, detail], i) => h('li', { class: 'a-step', style: `animation-delay:${0.15 + i * 0.1}s` },
      h('span', { class: 'a-num' }, i + 1), h('span', { class: 'a-label' }, label), h('span', { class: 'a-detail' }, detail)))),
  );
  decodeText(title, 'ドリペディアの使い方');
}

// AIが新しく学習した内容（日付つき）
function renderLearnSlide() {
  const title = h('h3', { class: 'a-title' });
  answerContent.replaceChildren(
    slideTabs(), title,
    h('p', { class: 'slide-lead' }, 'ドリペディアDBに追加・更新した情報です。AIサポートの回答に使われます。'),
    h('ol', { class: 'learn-list' }, LEARNING_UPDATES.slice(0, 5).map((u) => h('li', { class: 'learn-row' },
      h('time', { class: 'learn-date', datetime: u.date }, u.date.replaceAll('-', '/')),
      h('span', { class: 'learn-body' },
        h('span', { class: 'post-tags' }, h('span', { class: 'cat' }, u.tag)),
        h('strong', {}, u.title),
        h('span', { class: 'learn-detail' }, u.detail)),
    ))),
  );
  decodeText(title, '学習・更新情報');
}

async function renderHotSlide() {
  const title = h('h3', { class: 'a-title' });
  const list = h('ol', { class: 'hot-mini' }, h('li', { class: 'hot-mini-empty' }, '読み込み中…'));
  answerContent.replaceChildren(slideTabs(), title, h('p', { class: 'slide-lead' }, '直近24時間にいいねが多かった投稿（上位5件）'), list);
  decodeText(title, 'ホットトピックス');
  try {
    const { posts } = await (await apiFetch(`/api/board/hot?clientId=${encodeURIComponent(clientId)}`)).json();
    if (SLIDES[slideIndex][0] !== 'hot') return; // 読み込み中に切り替わった
    list.replaceChildren(...(posts.length ? posts.slice(0, 5).map((p, i) => h('li', {},
      h('a', { class: 'hot-mini-row', href: `#/board/${p.id}` },
        h('span', { class: 'hot-mini-rank' }, i + 1),
        h('span', { class: 'hot-mini-body' },
          h('span', { class: 'post-tags' }, wantedTag(p), h('span', { class: 'cat' }, p.category)),
          h('strong', {}, p.title)),
        h('span', { class: 'hot-mini-likes' }, `♥ ${p.likes24h}`),
      ))) : [h('li', { class: 'hot-mini-empty' }, 'まだホットトピックはありません。掲示板の投稿にいいねしてみましょう。')]));
  } catch {
    list.replaceChildren(h('li', { class: 'hot-mini-empty' }, 'ホットトピックを読み込めませんでした。'));
  }
}

// よくある質問の系統：これまでの質問を系統別に集計（押しても質問にはせず、その系統の最近の質問を開く）
let openTopic = null;
function holdSlide() { // 押してから15秒は、その表示のまま（表示は作り直さない）
  if (!slideTimer) return;
  stopSlides();
  slideTimer = setInterval(() => { slideIndex = (slideIndex + 1) % SLIDES.length; renderSlide(); }, SLIDE_MS);
}
function topicSection() {
  const list = h('ol', { class: 'topic-list' }, h('li', { class: 'hot-mini-empty' }, '読み込み中…'));
  const draw = (topics) => {
    if (!topics.length) return list.replaceChildren(h('li', { class: 'hot-mini-empty' }, 'まだ質問がありません。'));
    const max = Math.max(...topics.map((t) => t.count));
    list.replaceChildren(...topics.slice(0, 8).map((t, i) => {
      const open = openTopic === t.id;
      return h('li', { class: `topic-row${open ? ' is-open' : ''}` },
        h('button', { type: 'button', class: 'topic-head', 'aria-expanded': String(open),
          onclick: () => { openTopic = open ? null : t.id; draw(topics); holdSlide(); } },
          h('span', { class: 'a-num' }, i + 1),
          h('span', { class: 'topic-name' }, `${t.label}系の質問`,
            h('span', { class: 'topic-bar' }, h('span', { style: `width:${Math.round((t.count / max) * 100)}%` }))),
          h('span', { class: 'topic-count' }, `${t.count}件`)),
        open ? h('ul', { class: 'topic-qs' }, t.questions.map((q) => h('li', {},
          h('a', { href: `#/board/${q.id}` }, q.text)))) : null);
    }));
  };
  apiFetch('/api/board/topics').then((r) => r.json()).then(({ topics }) => draw(topics || []))
    .catch(() => list.replaceChildren(h('li', { class: 'hot-mini-empty' }, '集計を読み込めませんでした。')));
  return h('section', { class: 'box faq' },
    h('h3', {}, 'よくある質問の系統'),
    h('p', { class: 'slide-lead' }, 'これまでにAIサポートへ寄せられた質問を、系統別にリアルタイムで集計しています。押すと、その系統の最近の質問（掲示板）を表示します。'),
    list);
}

function renderIdle() {
  $('#answerId').textContent = '回答ID : -';
  answerContent.replaceChildren(
    slideTabs(),
    h('div', { class: 'idle-hero' },
      svg('<svg viewBox="0 0 64 64"><path d="M10 14h44v28H28L16 52V42h-6Z"/><circle cx="24" cy="28" r="2.5" fill="currentColor"/><circle cx="32" cy="28" r="2.5" fill="currentColor"/><circle cx="40" cy="28" r="2.5" fill="currentColor"/></svg>'),
      h('div', {},
        h('h3', { class: 'a-title' }, '質問を入力してください'),
        h('p', {}, '元素騎士に関する疑問・攻略・アイテム・NFTなど、気になることを何でもご質問ください。ドリペディアDBと情報ソースをもとに、AIが分かりやすく回答します。'),
      ),
    ),
    topicSection(),
    h('section', { class: 'box' },
      h('h3', {}, '参照情報（ソース）'),
      h('ul', {},
        h('li', {}, '情報元：元素騎士 公式サポート／ゲーム内情報／コミュニティ情報'),
      ),
    ),
  );
}

const PHASES = [
  ['navigate', 'ナビゲーターが質問内容を解析'],
  ['research', '裏方AIがドリペディアDBを検索'],
  ['compose', '回答AIが回答を作成'],
];

function renderProcessing() {
  const cur = ui.current;
  if (!cur) return;
  $('#answerId').textContent = `回答ID : ${cur.answerId}`;
  const idx = PHASES.findIndex(([k]) => k === ui.phase);
  const title = h('h3', { class: 'a-title' });
  answerContent.replaceChildren(
    h('div', { class: 'proc' },
      title,
      h('p', { class: 'proc-q' }, `${cur.name}さんの質問：`, h('b', {}, cur.question)),
      h('div', { class: 'proc-bar' }, h('span')),
      h('ol', { class: 'proc-steps' }, PHASES.map(([, label], i) => h('li', { class: i < idx ? 'is-done' : i === idx ? 'is-active' : '' }, label))),
    ),
  );
  decodeText(title, ui.phase === 'compose' ? '回答を作成しています' : 'DBを検索しています');
}

function renderLinks(a) {
  $('#answerId').textContent = `回答ID : ${a.answerId}`;
  const title = h('h3', { class: 'a-title' });
  answerContent.replaceChildren(
    title,
    h('p', { class: 'a-lead' }, a.lead),
    h('ul', { class: 'link-list' }, a.links.map((l, i) => h('li', { class: 'link-card', style: `animation-delay:${0.2 + i * 0.06}s` },
      h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' },
        h('strong', {}, l.name),
        h('span', { class: 'link-desc' }, l.description),
        h('span', { class: 'link-url' }, l.url),
      ),
      l.kind === 'doripedia' ? h('span', { class: 'link-kind' }, 'ドリペディアのツール') : l.kind === 'official_listed' ? h('span', { class: 'link-kind' }, '公式サイト掲載の外部サイト') : h('span', { class: 'link-kind is-official' }, '公式'),
    ))),
    h('p', { class: 'rules-note' }, `リンク先は元素騎士オンライン公式（または公式サイトで紹介されているサイト）です。${a.links.some((l) => l.kind === 'doripedia') ? '「ドリペディアのツール」は公式ではありません。' : ''}`),
  );
  decodeText(title, a.title);
}

function renderAnswer() {
  const a = ui.answer;
  if (!a) return renderIdle();
  if (a.type === 'links') return renderLinks(a);
  $('#answerId').textContent = `回答ID : ${a.answerId}`;
  const title = h('h3', { class: 'a-title' });
  const src = a.sources?.[0];
  const fmt = ymd;

  answerContent.replaceChildren(
    title,
    h('p', { class: 'a-lead' }, a.lead),
    a.steps?.length ? h('ol', { class: 'a-steps' }, a.steps.map((s, i) => h('li', { class: 'a-step', style: `animation-delay:${0.25 + i * 0.12}s` },
      h('span', { class: 'a-num' }, i + 1),
      h('span', { class: 'a-label' }, s.label),
      h('span', { class: 'a-detail' }, s.detail),
    ))) : null,
    a.note ? h('p', { class: 'a-note' }, a.note) : null,
    // 詳細回答（材料にしたDBの情報を省略せずに。別のタブで開く）
    a.hasDetail && a.boardId ? detailButton(a.boardId) : null,
    // 評価（掲示板に保存されたAI回答だけ）
    a.boardKind === 'ai_answer' && a.boardId ? feedbackRow(a.boardId, clientId) : null,
    videoBox(a.videos),
    h('div', { class: 'sources' },
      h('section', { class: 'box' },
        h('h3', {}, '参照情報（ソース）'),
        src
          ? h('ul', {},
              a.sources.map((s) => h('li', {},
                h('span', { class: `tier tier-${s.tier}` }, `優先${s.tier}：${s.tierName}`), ' ',
                s.name || '-', ' ',
                s.url ? h('a', s.url.startsWith('#') ? { href: s.url } : { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.url.startsWith('#') ? '投稿を見る' : s.url) : null,
                `　公開日：${fmt(s.sourceDate)}　最終更新：${fmt(s.updatedAt)}`,
              )),
              h('li', {}, `AI確認日：${fmt(a.checkedAt)}`),
            )
          : h('ul', {},
              h('li', {}, '情報元：なし（ドリペディアDB・掲示板の認証済み投稿に該当がなく、ソースで裏付けされていない回答です）'),
              h('li', {}, `AI確認日：${fmt(a.checkedAt)}　DB最終更新：-`),
            ),
      ),
      a.boardId
        ? (a.boardKind === 'info_wanted'
          ? h('section', { class: 'box board-box is-wanted' },
              h('span', {}, h('span', { class: 'wanted' }, '情報求む'), ' この質問は掲示板で情報を募集しています'),
              h('a', { class: 'btn-board', href: `#/board/${a.boardId}` }, '掲示板で見る'),
              shareButtons({ id: a.boardId, kind: 'info_wanted', title: a.question || a.title, compact: true }),
            )
          : h('section', { class: 'box board-box' },
              h('span', {}, 'この回答を掲示板に自動保存しました'),
              h('a', { class: 'btn-board', href: `#/board/${a.boardId}` }, '掲示板で確認する'),
              shareButtons({ id: a.boardId, kind: 'ai', title: a.question || a.title, compact: true }),
              // 一部の情報がDBに無かった → 「情報求む」で募集中
              a.wantedId ? h('div', { class: 'board-box-wanted' },
                h('span', {}, h('span', { class: 'wanted' }, '情報求む'), ' 足りない情報を募集しています'),
                h('a', { class: 'btn-board', href: `#/board/${a.wantedId}` }, '募集を見る'),
              ) : null,
            ))
        : null,
    ),
  );
  decodeText(title, a.title);
}

function renderAnswerArea() {
  clearTimeout(answerExpireTimer);
  if (ui.clarifyMine && ui.clarifying.has(ui.clarifyMine.answerId)) {
    // 自分の質問への聞き返し（候補を選ぶまで、ほかの表示より優先）
    stopSlides();
    renderClarifyCard(ui.clarifyMine);
  } else if (ui.current && (ui.phase === 'navigate' || ui.phase === 'research' || ui.phase === 'compose')) {
    stopSlides();
    renderProcessing();
  } else if (answerFresh(ui.answer)) {
    // 最新の回答：10分たったら自動で切り替えに戻る
    stopSlides();
    renderAnswer();
    answerExpireTimer = setTimeout(renderAnswerArea, ANSWER_KEEP_MS - (Date.now() - Date.parse(ui.answer.checkedAt)) + 500);
  } else {
    if (!slideTimer) slideIndex = 0; // 切り替え中なら、そのまま続ける
    startSlides();
  }
}

// 回答の裏付けがあるときだけ出す（DBの接続状態などの開発者向け情報は利用者に見せない）
// eslint-disable-next-line no-unused-vars
function setDbBadge(connected, answer) {
  const badge = $('#dbBadge');
  const sources = answer?.sources || [];
  badge.hidden = sources.length === 0;
  if (!sources.length) return;
  badge.textContent = answer.officialness === 'official' ? '✓ 公式情報'
    : answer.officialness === 'partial' ? '一部公式情報' : '公式情報ではありません';
  badge.classList.toggle('is-warn', answer.officialness !== 'official');
}

// ---------------------------------------------------------------- AIナビゲーション
const navBubble = $('#navBubble');
const radar = $('#radar');
const mouth = $('#navMouth');

// 文字が表示されている間だけ口をパクパクさせる
let mouthTimer = null;
function speak(durationMs) {
  clearInterval(mouthTimer);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const end = performance.now() + durationMs;
  radar.classList.add('is-speak');
  mouthTimer = setInterval(() => {
    if (performance.now() >= end) {
      clearInterval(mouthTimer);
      mouth.style.setProperty('--open', 0);
      radar.classList.remove('is-speak');
      return;
    }
    // 開き具合をランダムに変え、ときどき閉じる
    mouth.style.setProperty('--open', Math.random() < 0.25 ? 0 : (0.35 + Math.random() * 0.65).toFixed(2));
  }, 95);
}

function showNav(msg, animate = true) {
  navBubble.classList.toggle('is-error', msg.kind === 'error');
  if (animate) {
    typeText(navBubble, msg.text);
    speak((msg.text.length / 2) * (2000 / 45) + 150); // typeText の表示速度に合わせる
  } else {
    navBubble.textContent = msg.text;
  }
}

function setWaiting(n) {
  ui.waiting = n;
  $('#waiting').textContent = n;
  radar.classList.toggle('is-busy', n > 0);
}

// ---------------------------------------------------------------- チャット
const chatLog = $('#chatLog');

// ---------------------------------------------------------------- スマホ：公開チャットルームを右から出す
const mobile = matchMedia('(max-width: 760px)');
const chatFab = $('#chatFab');
const chatBadge = $('#chatBadge');
const chatBackdrop = $('#chatBackdrop');
let unread = 0;
const chatIsOpen = () => document.body.classList.contains('chat-open');
function openChat() {
  document.body.classList.add('chat-open');
  chatFab.setAttribute('aria-expanded', 'true');
  chatBackdrop.hidden = false;
  unread = 0;
  chatBadge.hidden = true;
  chatLog.scrollTop = chatLog.scrollHeight;
  setTimeout(() => chatInput.focus(), 300);
}
function closeChat() {
  if (!chatIsOpen()) return;
  document.body.classList.remove('chat-open');
  chatFab.setAttribute('aria-expanded', 'false');
  chatBackdrop.hidden = true;
  chatFab.focus();
}
chatFab.addEventListener('click', openChat);
$('#chatClose').addEventListener('click', closeChat);
chatBackdrop.addEventListener('click', closeChat);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChat(); });
// チャットの中のリンク（掲示板など）を押したら閉じる
$('#chatPanel').addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) closeChat(); });
// 画面が広くなったら（スマホを横にした等）閉じた状態に戻す
mobile.addEventListener('change', () => { if (!mobile.matches) { document.body.classList.remove('chat-open'); chatBackdrop.hidden = true; } });
// 閉じている間に届いた発言の数をボタンに出す
function countUnread() {
  if (!mobile.matches || chatIsOpen()) return;
  unread += 1;
  chatBadge.textContent = unread > 99 ? '99+' : String(unread);
  chatBadge.hidden = false;
}

function addChat(m) {
  const isAi = m.kind === 'ai';
  const nearBottom = chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 80;
  chatLog.append(h('li', { class: `msg${isAi ? ' ai' : ''}`, 'data-id': m.id },
    h('span', { class: `avatar${isAi ? ' ai' : ''}` }, svg(isAi ? ICON_BOT : ICON_USER)),
    h('span', { class: 'msg-name' }, m.name),
    h('time', { class: 'msg-time', datetime: m.at }, hhmm(m.at)),
    h('span', { class: 'msg-text' }, m.text, m.wait ? h('span', { class: 'wait' }, `（回答待ち ${m.wait}番目）`) : null,
      m.clarify ? clarifyBox(m.clarify) : null),
  ));
  while (chatLog.children.length > 80) chatLog.firstChild.remove();
  if (nearBottom || m.name === myName()) chatLog.scrollTop = chatLog.scrollHeight;
}

// ---------------------------------------------------------------- 聞き返し（「こういう質問ですか？」）
// 候補ボタンを押せるのは質問した本人だけ（ほかの人には「確認中」とだけ見える）。時間内に選ばなければ質問は取り消される
const CLARIFY_END = { chosen: '候補が選ばれました', expired: '候補が選ばれませんでした', cancelled: '取り消されました' };
const remain = (iso) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 1000));

const TIMER_SHOW_SEC = 30; // 残り時間は、最後の30秒になってから出す
function clarifyTimer(c) {
  const sec = remain(c.expiresAt);
  return h('p', { class: 'clarify-timer', 'data-timer': c.expiresAt, hidden: sec > TIMER_SHOW_SEC ? true : null },
    '残り ', h('b', { 'data-expires': c.expiresAt }, sec), ' 秒で、この質問は取り消されます');
}
function clarifyButtons(c, cls) {
  return h('div', { class: cls },
    c.options.map((label, i) => h('button', { type: 'button', class: 'clarify-opt', onclick: () => chooseClarify(c.answerId, i) }, label)),
    clarifyTimer(c),
    h('p', { class: 'clarify-note' }, '当てはまるものが無いときは、言い方を変えてもう一度チャットに入力してください。'));
}
// ポップアップ（質問した本人の画面だけ）。閉じても、チャット・回答ウインドウの候補から選べる
const CLARIFY_LEAD = 'ご質問の回答に使うドリペディアDBの情報を、特定することができませんでした。お聞きになりたいのは、次のどれですか？';
function openClarifyPopup(c) {
  document.querySelector('#clarifyDialog')?.remove();
  const close = h('button', { type: 'button', class: 'btn-ghost2' }, '閉じる');
  const dlg = h('dialog', { id: 'clarifyDialog', class: 'rules-dialog clarify-dialog', 'aria-labelledby': 'clarifyTitle', 'data-answer': c.answerId },
    h('h2', { id: 'clarifyTitle' }, 'こういう質問ですか？'),
    h('p', { class: 'clarify-lead' }, CLARIFY_LEAD),
    h('ul', { class: 'clarify-list' }, c.options.map((label, i) => h('li', {},
      h('button', { type: 'button', class: 'clarify-opt', onclick: () => chooseClarify(c.answerId, i) }, label)))),
    clarifyTimer(c),
    h('p', { class: 'clarify-note' }, '当てはまるものが無いときは、言い方を変えてもう一度チャットに入力してください。'),
    h('div', { class: 'rules-actions' }, close),
  );
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('.clarify-opt')?.focus();
}
const closeClarifyPopup = (answerId) => {
  const dlg = document.querySelector('#clarifyDialog');
  if (dlg && (!answerId || dlg.dataset.answer === answerId)) dlg.close();
};
function clarifyBox(c) {
  const live = ui.clarifying.has(c.answerId) && remain(c.expiresAt) > 0;
  const box = h('div', { class: 'clarify-box', 'data-clarify': c.answerId });
  if (!live) box.append(h('span', { class: 'clarify-done' }, '（確認は終了しました）'));
  else if (myAsks.has(c.answerId)) box.append(clarifyButtons(c, 'clarify-opts'));
  else box.append(h('span', { class: 'clarify-done' }, '（質問した方が確認中です）'));
  return box;
}
function onClarifyStart(c) {
  ui.clarifying.set(c.answerId, c.expiresAt);
  if (!myAsks.has(c.answerId)) return;
  ui.clarifyMine = c;
  playVoice('clarify');
  renderAnswerArea();
  openClarifyPopup(c);
}
function onClarifyEnd({ answerId, result }) {
  ui.clarifying.delete(answerId);
  chatLog.querySelectorAll(`[data-clarify="${CSS.escape(answerId)}"]`).forEach((el) => {
    el.replaceChildren(h('span', { class: 'clarify-done' }, `（${CLARIFY_END[result] || '確認は終了しました'}）`));
  });
  closeClarifyPopup(answerId);
  if (ui.clarifyMine?.answerId === answerId) {
    ui.clarifyMine = null;
    if (result === 'expired') showNav({ text: '残念ですがご質問の意図を正しく理解できませんでした。再度ご質問をお願いします。', kind: 'error' });
    renderAnswerArea();
  }
}
async function chooseClarify(answerId, choice) {
  document.querySelectorAll(`[data-clarify="${CSS.escape(answerId)}"] button, .clarify-card button, #clarifyDialog .clarify-opt`).forEach((b) => { b.disabled = true; });
  try {
    const r = await post('/api/clarify', { answerId, clientId, choice });
    onAsked(r);
  } catch (err) {
    showNav({ text: err.message, kind: 'error' });
    onClarifyEnd({ answerId, result: 'expired' });
  }
}
// 回答ウインドウ：自分の質問の聞き返し
function renderClarifyCard(c) {
  $('#answerId').textContent = `回答ID : ${c.answerId}`;
  const title = h('h3', { class: 'a-title' });
  answerContent.replaceChildren(h('div', { class: 'clarify-card' },
    title,
    h('p', { class: 'slide-lead' }, CLARIFY_LEAD),
    clarifyButtons(c, 'clarify-opts is-card')));
  decodeText(title, 'こういう質問ですか？');
}
// 残り時間の表示（1秒ごと）。0になったら、本人の画面では取り消しとして扱う（サーバー側でも取り消される）
setInterval(() => {
  document.querySelectorAll('[data-expires]').forEach((el) => { el.textContent = remain(el.dataset.expires); });
  document.querySelectorAll('[data-timer]').forEach((el) => { el.hidden = remain(el.dataset.timer) > TIMER_SHOW_SEC; });
  for (const [id, exp] of ui.clarifying) if (remain(exp) <= 0) onClarifyEnd({ answerId: id, result: 'expired' });
}, 1000);

// ---------------------------------------------------------------- 送信
async function ask(text) {
  text = text.trim();
  if (!text) return;
  ui.localPreview = false;
  try {
    const r = await post('/api/ask', { clientId, name: myName(), text });
    rememberAsk(r);
    onAsked(r); // JES の音声（ON のときだけ）
  } catch (err) {
    showNav({ text: err.message, kind: 'error' });
    playVoice('error');
  }
}

const chatInput = $('#chatInput');

// チャットはすべてAIへの質問。入力中は「考え中」ポーズでこちらの入力を待つ（このブラウザだけの表示）
function updateTypingPreview() {
  const typing = chatInput.value.trim().length > 0 && !ui.current;
  if (typing !== ui.localPreview) { ui.localPreview = typing; applyPose(); }
}
chatInput.addEventListener('input', updateTypingPreview);
chatInput.addEventListener('blur', () => { if (!chatInput.value.trim()) updateTypingPreview(); });

$('#chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  await ask(text);
  // スマホ：送信したらチャットを閉じて、JES の返事（下のウインドウ）が見える位置まで動かす
  if (mobile.matches) {
    closeChat();
    document.querySelector('.nav-panel').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
});

// ---------------------------------------------------------------- サーバーイベント
function connect() {
  const es = openEvents(clientId);
  es.addEventListener('snapshot', (e) => {
    const s = JSON.parse(e.data);
    // 聞き返しの返事待ち（候補ボタンを押せるもの）。チャットを描く前に入れる
    ui.clarifying = new Map((s.clarifying || []).map((c) => [c.answerId, c.expiresAt]));
    ui.clarifyMine = null;
    for (const m of s.chat) {
      if (m.clarify && ui.clarifying.has(m.clarify.answerId) && myAsks.has(m.clarify.answerId)) ui.clarifyMine = m.clarify;
    }
    chatLog.replaceChildren();
    s.chat.forEach(addChat);
    if (ui.clarifyMine) openClarifyPopup(ui.clarifyMine);
    chatLog.scrollTop = chatLog.scrollHeight;
    // 入室したとき（ページを開いたとき）は、JES が自己紹介してから挨拶する。
    // 本人の画面にだけ表示する（全員に流すと、誰かが入るたびにナビゲーションが流れてしまうため）。
    // 接続し直したとき（通信が切れて再接続）は繰り返さない。
    if (!ui.introduced) {
      ui.introduced = true;
      showNav({ text: jesIntro() }, true);
    } else {
      const last = s.nav.at(-1);
      if (last) showNav(last, false);
    }
    setWaiting(s.waiting);
    $('#online').textContent = s.online;
    ui.current = s.current;
    ui.phase = s.current ? s.phase : 'idle';
    ui.answer = s.answer;
    ui.serverPose = s.pose;
    applyPose();
    renderAnswerArea();
    setDbBadge(ui.dbConnected, ui.answer);
  });
  es.addEventListener('chat', (e) => {
    const m = JSON.parse(e.data);
    if (m.clarify) onClarifyStart(m.clarify);
    addChat(m);
    countUnread();
  });
  es.addEventListener('clarify_end', (e) => onClarifyEnd(JSON.parse(e.data)));
  // 管理者が削除した発言
  es.addEventListener('chat_removed', (e) => {
    const { id } = JSON.parse(e.data);
    chatLog.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.remove();
  });
  es.addEventListener('nav', (e) => showNav(JSON.parse(e.data)));
  es.addEventListener('queue', (e) => setWaiting(JSON.parse(e.data).waiting));
  es.addEventListener('online', (e) => { $('#online').textContent = JSON.parse(e.data).count; });
  es.addEventListener('pose', (e) => {
    ui.serverPose = JSON.parse(e.data).pose;
    if (ui.serverPose !== 'welcome') ui.localPreview = false;
    applyPose();
  });
  es.addEventListener('phase', (e) => {
    const p = JSON.parse(e.data);
    onPhase(p);
    if (p.phase === 'error' || p.phase === 'clarify') {
      ui.current = null; ui.phase = 'idle';
    } else {
      ui.current = { answerId: p.answerId, question: p.question, name: p.name };
      ui.phase = p.phase;
    }
    renderAnswerArea();
  });
  es.addEventListener('answer', (e) => {
    $('#seeAnswer').hidden = false; // スマホ：「AI結果を見る」ボタンを出す
    ui.answer = JSON.parse(e.data);
    onAnswer(ui.answer);
    ui.current = null;
    ui.phase = 'idle';
    renderAnswerArea();
    setDbBadge(ui.dbConnected, ui.answer);
  });
  es.addEventListener('feedback', (e) => onFeedbackEvent(JSON.parse(e.data)));
  es.addEventListener('board', (e) => {
    const ev = JSON.parse(e.data);
    boardView.onEvent(ev);
    hotView.onEvent(ev);
  });
  es.onerror = () => {
    showNav({ text: 'サーバーとの接続が切れました。再接続しています…', kind: 'error' }, false);
  };
}

// ---------------------------------------------------------------- 接続状況
async function refreshStatus() {
  try {
    const s = await (await apiFetch('/api/status')).json();
    ui.dbConnected = s.dbConnected;
    // 接続状況（使っているAIなど）は利用者向けの情報ではないので画面には出さない
    setDbBadge(ui.dbConnected, ui.answer);
  } catch { /* サーバー停止中 */ }
}

// ---------------------------------------------------------------- 画面切替（#/ と #/board[/id|new]）
const boardView = initBoard({ clientId, getName: myName, setName });
const hotView = initHot({ clientId });
const adminView = initAdmin();
const VIEWS = { support: '', board: '掲示板｜', hot: '24時間のホットトピック｜', admin: '管理者｜' };

// ページごとに最初に出す画面（pages/template.html の data-view。AIサポート／掲示板／ホットトピック）
const PAGE_VIEW = document.body.dataset.view in VIEWS ? document.body.dataset.view : 'support';
const PAGE_TITLE = document.title;

function route() {
  const [, v = '', sub = ''] = location.hash.split('/');
  const view = v in VIEWS ? v : PAGE_VIEW;
  for (const name of Object.keys(VIEWS)) $(`#view-${name}`).hidden = name !== view;
  document.querySelectorAll('.tab[data-view]').forEach((t) => {
    const active = t.dataset.view === view;
    t.classList.toggle('is-active', active);
    if (active) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  // ページ本来の画面ではタイトル（検索用のタイトル）を変えない
  document.title = view === PAGE_VIEW ? PAGE_TITLE : `${VIEWS[view]}ドリペディア・元素騎士ファンサイト`;
  // スマホ：投稿の詳細・新規投稿は右から出てくる（#/board/<id>・#/board/new のとき）
  document.body.classList.toggle('board-detail-open', view === 'board' && Boolean(sub));
  if (view !== 'support') closeChat();
  if (view === 'board') boardView.show(decodeURIComponent(sub));
  if (view === 'hot') hotView.show(); else hotView.hide();
  if (view === 'admin') adminView.show();
}
addEventListener('hashchange', route);

// 攻略情報のプルダウン（押すと開く。外を押す・Escで閉じる）
{
  const btn = $('#guideMenuBtn');
  const list = $('#guideMenuList');
  if (btn && list) {
    const set = (open) => { list.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(list.hidden); });
    document.addEventListener('click', (e) => { if (!list.hidden && !$('#guideMenu').contains(e.target)) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { set(false); btn.focus(); } });
  }
}
// スマホ：「AI結果を見る」で最上部（AI回答ウインドウ）に戻る
$('#seeAnswer').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
$('#boardBack').addEventListener('click', () => { location.hash = '#/board'; });
// 「チャット入力へ」：チャットの入力欄まで動かして、すぐ打てるようにする（AIサポートの画面のとき）。
// ほかの画面からは AIサポートのページ（#chat 付き）に移り、開いたあとで同じように動かす
function jumpToChat(smooth = true) {
  $('#chatForm').scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
  setTimeout(() => chatInput.focus({ preventScroll: true }), 400);
}
$('#jumpChat').addEventListener('click', (e) => {
  if (PAGE_VIEW !== 'support') return; // 掲示板・ホットトピックのページ → AIサポートのページ（#chat）へ移る
  e.preventDefault();
  const away = $('#view-support').hidden; // 同じページで掲示板などを表示中なら、AIサポートに戻してから動かす
  if (away) location.hash = '#/';
  setTimeout(jumpToChat, away ? 150 : 0);
});
// 別のページから「チャット入力へ」で来たとき：画像や回答の表示で高さが決まってから動かす
if (location.hash === '#chat') {
  // 入力欄の場所に id="chat" を付けてあるので、ブラウザ自身もそこへ動く。念のため読み込み後にも合わせる（すぐ動かす）
  const go = () => setTimeout(() => jumpToChat(false), 300);
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
  setTimeout(() => jumpToChat(false), 1500); // 最初の状態（チャット・回答）が届いて高さが変わった後にも合わせる
}
route();

renderAnswerArea();
applyPose();
refreshStatus();
setInterval(refreshStatus, 30_000);
connect();

// JES の音声（回答ウインドウの上の「音声」ボタン。AIサポートのページだけ）
const voiceBtn = document.querySelector('#voiceToggle');
if (voiceBtn) initVoice(voiceBtn);

// スマホ：「チャットで質問する」をヘッダーのすぐ下に固定するため、ヘッダーの高さを CSS に渡す
const siteHeader = document.querySelector('.header');
if (siteHeader) {
  const setHeadH = () => document.documentElement.style.setProperty('--head-h', `${siteHeader.offsetHeight}px`);
  setHeadH();
  new ResizeObserver(setHeadH).observe(siteHeader);
}
