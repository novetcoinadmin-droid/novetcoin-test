// 使っている端末を見分けて、書き出したファイルの保存先を案内する
const PLACES = {
  pc: ['PC', '「ダウンロード」フォルダに保存されます。'],
  android: ['Android', '「ダウンロード」に保存されます。「Files」や「マイファイル」などのファイル管理アプリで開けます。'],
  iphone: ['iPhone・iPad', '「ファイル」アプリの「ダウンロード」に保存されます。確認が出たら「ダウンロード」を押してください。'],
};
export function device() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 0)) return 'iphone'; // iPad は Mac と名乗るが、Mac と違ってタッチできる
  return /Android/.test(ua) ? 'android' : 'pc';
}
export function savePlace() {
  const me = device(), others = Object.keys(PLACES).filter((k) => k !== me), line = (k) => `<b>${PLACES[k][0]}：</b>${PLACES[k][1]}`;
  return `<div class="place"><p>${line(me)}</p><details><summary>ほかの端末のとき</summary>${others.map((k) => `<p>${line(k)}</p>`).join('')}<p>ブラウザの設定で保存先を変えているときは、その場所に保存されます。</p></details></div>`;
}
