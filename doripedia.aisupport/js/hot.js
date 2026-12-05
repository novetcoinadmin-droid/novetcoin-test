// 24時間のホットトピック：直近24時間のいいね数で上位10件
import { h, svg, ago, ICON } from './dom.js';
import { showRules, likeButton, reportButton, shareButtons } from './actions.js';
import { apiFetch } from './config.js';

export function initHot({ clientId }) {
  const listEl = document.querySelector('#hotList');
  const updatedEl = document.querySelector('#hotUpdated');
  let visible = false;
  let timer = null;

  async function load() {
    const { posts } = await (await apiFetch(`/api/board/hot?clientId=${encodeURIComponent(clientId)}`)).json();
    render(posts);
    const d = new Date();
    updatedEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 更新`;
  }

  function render(posts) {
    if (!posts.length) {
      listEl.replaceChildren(h('li', { class: 'board-empty' },
        'この24時間にいいねされた投稿はまだありません。',
        h('br'),
        h('a', { href: '#/board' }, '掲示板で投稿を見る')));
      return;
    }
    listEl.replaceChildren(...posts.map((p, i) => h('li', { class: `hot-row rank-${i + 1}` },
      h('span', { class: 'hot-rank', 'aria-label': `${i + 1}位` }, i + 1),
      h('a', { class: 'hot-main', href: `#/board/${p.id}` },
        h('div', { class: 'post-tags' },
          p.infoWanted ? h('span', { class: 'wanted' }, '情報求む') : null,
          h('span', { class: 'cat' }, p.category),
          p.type === 'ai' ? h('span', { class: 'kind-ai' }, 'AI回答') : null,
        ),
        h('strong', { class: 'post-title' }, p.title),
        p.excerpt ? h('span', { class: 'post-excerpt' }, p.excerpt) : null,
        h('div', { class: 'post-meta' },
          h('span', {}, p.author),
          h('span', {}, ago(p.createdAt)),
          h('span', { class: 'stat' }, svg(ICON.comment), p.comments),
          h('span', { class: 'stat' }, svg(ICON.eye), p.views),
        ),
      ),
      h('div', { class: 'hot-score' },
        h('span', { class: 'hot-24' }, h('b', {}, p.likes24h), h('small', {}, '24時間のいいね')),
      ),
      h('div', { class: 'hot-actions' },
        likeButton(p, clientId, { onChange: () => scheduleReload(300) }),
        reportButton(p, clientId, { onDone: (r) => { if (r.result === 'removed') scheduleReload(0); } }),
        shareButtons({ id: p.id, kind: p.infoWanted || (p.tags || []).includes('info_wanted') ? 'info_wanted' : p.type === 'ai' ? 'ai' : 'user', title: p.question || p.title, compact: true }),
      ),
    )));
  }

  function scheduleReload(ms = 400) {
    if (!visible) return;
    clearTimeout(timer);
    timer = setTimeout(load, ms);
  }

  // 24時間の枠は時間とともに動くので、表示中は1分ごとに更新する
  setInterval(() => { if (visible && !document.querySelector('dialog[open]')) load(); }, 60_000);

  return {
    show() { visible = true; showRules(); load(); },
    hide() { visible = false; },
    // 他の人のいいね・削除も反映する（ダイアログ表示中は待つ）
    onEvent() { if (!document.querySelector('dialog[open]')) scheduleReload(); },
  };
}
