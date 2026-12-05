// 接続先の設定。
//   local    … ローカルの Node サーバー（npm start）。/api と SSE（/api/events）を使う
//   supabase … Supabase（Edge Function「api」・Realtime・Storage）。公開時はこちら
// localhost で開いたときは local。?backend=supabase / ?backend=local を付けて開くと切り替えて試せる（ブラウザに記憶）。
// ★ ここに書いてよいのは公開用のキー（publishable key）だけ。Gemini のキーや管理用キーは絶対に書かない。
export const SUPABASE = {
  url: 'https://ztosoihyqxnwvpvytxhn.supabase.co',
  publishableKey: 'sb_publishable_ONEUvAtvAxeDbq55XOR_iA_Ly4m-vgl',
};

// サイトの一番上の場所（ローカルは /、公開時は https://novetcoin.com/doripedia.aisupport/）。js/ フォルダの1つ上
export const SITE_ROOT = new URL('../', import.meta.url).href;
// 掲示板の投稿のURL（共有・リンク用）
export const postUrl = (id) => `${SITE_ROOT}bulletin-board/#/board/${encodeURIComponent(id)}`;

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const param = new URLSearchParams(location.search).get('backend');
if (param === 'supabase' || param === 'local') localStorage.setItem('dp-backend', param);
export const BACKEND = localStorage.getItem('dp-backend') || (LOCAL_HOSTS.includes(location.hostname) ? 'local' : 'supabase');
export const IS_SUPABASE = BACKEND === 'supabase';

const API_BASE = IS_SUPABASE ? `${SUPABASE.url}/functions/v1` : '';
// 合格した添付画像の場所
export const UPLOADS_BASE = IS_SUPABASE ? `${SUPABASE.url}/storage/v1/object/public/board-public/` : '/uploads/';

// API を呼ぶ（path は /api/... の形）
export const apiUrl = (path) => (path.startsWith('/api') ? API_BASE + path : path);
export const apiFetch = (path, opts) => fetch(apiUrl(path), opts);
