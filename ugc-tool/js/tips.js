// ガイド（矢印つきの案内）。文はすべてここに置く。画面上の「ガイド」ボタンで、まとめて出す・消す
const KEY = 'ugc-guide';
let on = true; try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* 覚えられない端末では、いつもオンで始める */ }
export const guideOn = () => on;
export function setGuide(v) { on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* この画面の間だけ効く */ } }

// 工程ごとの文
export const TIPS = {
  hello: { // 編集画面を最初に開いたとき
    title: '部位を選んで<wbr>UGCを作りましょう。',
    ways: [['tpl', '画像から作る'], ['file', '3Dファイルを読み込む'], ['shared', '共有ライブラリから読み込む'], ['split', '画像から四面図を切り取る', '画像から作るの補助です']],
    off: '上の「ガイド」をオフにすると、この案内は出なくなります。', go: '部位を選ぶ',
  },
  acc: { // アクセサリー
    pick: '小物をきめてください', // 1 小物を選ぶ
    kind: 'どちらかをきめてください', photo: '正面の画像を入れてください', make: 'よければ押してください', // 1 画像から小物を作る
    host: 'つなげる装備をきめてください', way: '装備の向きをきめてください', // 2 装備と向き
    ok: 'よければ押してください', // 1〜4 の決定ボタン
    save: '保存すると、装備に追加されます', // 5 保存
    // 3D画面の上の帯（オフでも出る。オフのときは矢印と水色だけ消える）
    bar: { turned: '向きを確かめてください', place: '装備を押して、付ける場所をきめてください', placed: '押し直すと、場所を変えられます', look: '回して、付き方を確かめてください', save: 'この形で保存します' },
  },
};
// 下向きの矢印がついた案内。指したいボタンのすぐ上に置く
export const tell = (text) => (on && text ? `<p class="tell" role="status"><span>${text}</span><i aria-hidden="true"></i></p>` : '');
