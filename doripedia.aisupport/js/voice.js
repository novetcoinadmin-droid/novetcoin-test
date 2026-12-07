// JES の音声（決まった台詞だけ）。音声ファイルは管理者画面で作り、Supabase Storage の jes-voice に置いてある。
// ・最初から ON（「音声」ボタンで OFF にもできる。設定はブラウザに記憶）
// ・ブラウザは、ページで何か操作するまで音を出させないため、自己紹介は最初の操作（タップ・クリック・キー入力）のときに1回だけ流す
// ・鳴らすのは、このブラウザから送った質問の進み具合だけ（ほかの人の質問では鳴らさない）
import { SUPABASE } from './config.js';

const KEY = 'dp-voice';
const MANIFEST = `${SUPABASE.url}/storage/v1/object/public/jes-voice/manifest.json`;
let lines = null;
let on = localStorage.getItem(KEY) !== 'off';
const audio = new Audio();
audio.preload = 'auto';
const mine = new Set(); // このブラウザから送った質問の回答ID
let expectLink = false;
let button = null;

function label() {
  if (!button) return;
  button.setAttribute('aria-pressed', String(on));
  button.textContent = on ? '🔊 音声 ON' : '🔈 音声 OFF';
  button.title = on ? 'JESの音声をオフにする' : 'JESの音声をオンにする（あなたの質問のときだけ話します）';
}

export function play(key) {
  if (!on || !lines?.[key]) return;
  audio.pause();
  audio.src = lines[key];
  audio.play().catch(() => {});
}

// ボタン（回答ウインドウの上）。音声ファイルがまだ無ければ出さない
export async function initVoice(btn) {
  button = btn;
  try {
    const r = await fetch(`${MANIFEST}?t=${Math.floor(Date.now() / 600000)}`);
    if (!r.ok) throw new Error();
    lines = (await r.json()).lines || null;
  } catch { lines = null; }
  if (!lines) { btn.hidden = true; return; }
  btn.hidden = false;
  label();
  btn.addEventListener('click', () => {
    on = !on;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    label();
    if (on) play('intro'); else audio.pause();
  });
  // 自己紹介：このタブで最初に操作したときに1回だけ（音声ボタンを押したときは、そちらで流す）
  if (!sessionStorage.getItem('dp-voice-intro')) {
    const first = (e) => {
      removeEventListener('pointerdown', first, true);
      removeEventListener('keydown', first, true);
      sessionStorage.setItem('dp-voice-intro', '1');
      if (e.target !== btn) play('intro');
    };
    addEventListener('pointerdown', first, true);
    addEventListener('keydown', first, true);
  }
}

// 質問を送った結果（/api/ask の応答）
export function onAsked(r) {
  if (r?.kind === 'question' && r.answerId) {
    mine.add(r.answerId);
    play(r.position > 1 ? 'queue' : 'accepted');
  } else if (r?.kind === 'link') {
    expectLink = true;
  }
}
export function onPhase(p) {
  if (!mine.has(p.answerId)) return;
  if (p.phase === 'research') play('research');
  else if (p.phase === 'compose') play('compose');
  else if (p.phase === 'error') { mine.delete(p.answerId); play('error'); }
}
export function onAnswer(a) {
  if (a?.type === 'links') {
    if (expectLink) { expectLink = false; play('links'); }
    return;
  }
  if (!mine.has(a?.answerId)) return;
  mine.delete(a.answerId);
  play(a.boardKind === 'info_wanted' ? 'notFound' : a.broad ? 'broad' : a.wantedId ? 'partial' : 'done');
}
