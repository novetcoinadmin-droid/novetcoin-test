// 掲示板の画像添付：選んだ画像をブラウザ内で縮小・再エンコードしてから送る
// （再エンコードで、写真の撮影場所などのメタデータ〔EXIF〕も取り除かれる）
import { h } from './dom.js';
import { UPLOADS_BASE } from './config.js';

const MAX_SIDE = 1600;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

async function toDataUrl(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  // JPEG にする（自動チェックに使う画像モデルが WebP を読めないため）
  return canvas.toDataURL('image/jpeg', 0.9);
}

// 画像を選ぶ欄。value() で data URL の配列を返す
export function imagePicker({ max, label = '画像を添付' }) {
  const files = [];
  const err = h('p', { class: 'form-error', role: 'alert' });
  const previews = h('div', { class: 'img-previews' });
  const input = h('input', { type: 'file', accept: TYPES.join(','), multiple: max > 1 ? true : null, class: 'sr-only' });
  const btn = h('button', { type: 'button', class: 'btn-ghost2 img-pick' }, `🖼 ${label}（${max}枚まで）`);
  btn.addEventListener('click', () => input.click());

  function render() {
    previews.replaceChildren(...files.map((f, i) => h('figure', { class: 'img-preview' },
      h('img', { src: f.url, alt: `添付画像${i + 1}` }),
      h('button', { type: 'button', class: 'img-remove', 'aria-label': `添付画像${i + 1}を外す`, onclick: () => { files.splice(i, 1); render(); } }, '×'),
    )));
    btn.disabled = files.length >= max;
  }

  input.addEventListener('change', async () => {
    err.textContent = '';
    for (const file of [...input.files]) {
      if (files.length >= max) { err.textContent = `画像は${max}枚までです`; break; }
      if (!TYPES.includes(file.type)) { err.textContent = 'PNG・JPEG・WebP・GIF の画像を選んでください'; continue; }
      if (file.size > 20 * 1024 * 1024) { err.textContent = '画像が大きすぎます'; continue; }
      try {
        files.push({ url: await toDataUrl(file) });
      } catch {
        err.textContent = '画像を読み込めませんでした';
      }
    }
    input.value = '';
    render();
  });

  return {
    el: h('div', { class: 'img-picker' },
      h('div', { class: 'img-pick-row' }, btn, h('small', {}, 'キャラ名・ID・ウォレットなどが写っていたら隠してから添付してください。添付画像はAIが利用ルールに照らして確認し、問題なければ公開されます。')),
      input, previews, err),
    value: () => files.map((f) => f.url),
    clear: () => { files.length = 0; render(); },
  };
}

// 投稿・コメントの画像を表示する（チェック中・削除済みは状態だけ表示）
export function imageList(images) {
  if (!images?.length) return null;
  return h('div', { class: 'img-list' }, images.map((im, i) => {
    if (im.status === 'ok' && im.id) {
      return h('a', { href: `${UPLOADS_BASE}${im.id}`, target: '_blank', rel: 'noopener', class: 'img-thumb' },
        h('img', { src: `${UPLOADS_BASE}${im.id}`, alt: `添付画像${i + 1}`, loading: 'lazy' }));
    }
    const text = im.status === 'checking' ? '画像をAIが確認中…'
      : im.status === 'pending' ? '画像は管理者の確認待ちです'
      : im.reason || '利用ルール違反のため画像を削除しました';
    return h('div', { class: `img-state is-${im.status}` }, text);
  }));
}
