// 編集画面。3Dファイルの読み込み・自動軽量化・編集・規格チェック・書き出しが動く。共有素材は見本
import { startRain } from './rain.js';
import { SIDES, LAYOUTS, CUTS, inkOf, guessLayout, findCuts, cutSheet } from './split.js';
import { canGuide, modelSheet, joinSheet, openPicture, promptFor, PARTS } from './guide.js';
import { EFFECT_ON, EFFECT_SLOTS, SLOTS, slotOf, SET, slotName, TEMPLATES, SORTS, TYPES, typeOf, tally, SERVICES, MAKER_URL, BAG, isBag, heldAs, hold } from './data.js';
import { icon, eye, wayIcon } from './icons.js';
import { startNudge } from './nudge.js';
import { assetOf, addFile, addMade, bakeMesh, unbakeDir, bodyAxes, stretched, canFlip, loadAsset, setLive, addSkin, addShared } from './assets.js';
import { LOOK, lookOf, lookShow } from './grade.js';
import { mainColors, pairUp, isSkin, glowOf, toRgb, hex } from './match.js';
import { isWear, toRest, limbsOf, faceDir, stand, toSaved, POSES } from './wear.js';
import { wearFit, FIT, KEEP, FIT_VERSION } from './wearfit.js';
import { tuneWear, TUNE } from './refit.js';
import { dodge, DODGE_VERSION } from './dodge.js';
import { finish, unique, addImage, canopyDir, imageOf, baseAngle, follow, followAll, followArea, openEraser, freezeMold, MAX_STICKERS } from './stickers.js';
import { tidy, putDraft, allDrafts, allShared, getShared, putShared, countShared } from './store.js';
import { device, savePlace } from './device.js';
import { cleanText, makeProject } from './project.js';
import { keeper } from './keep.js';
import { onlineList, meshOf, publish, publishSet, usedSet, edit, penName, isOnline, login, folder, BOX_BYTES } from './net.js';
import { isSet, partsOf, slotNames, pickParts, startPick, latest } from './sets.js';
import { BASICS } from './basics.js';
import { GEAR, GEAR_TYPE, isGarment } from './gear.js';
import { VIEWS, SETS, speak, nounOf, newView, viewPixels, viewCanvas, templateMesh, viewPic, renameViews } from './views.js';
import { openCheck } from './check.js';
import { checkSpec } from './spec.js';
import { dressed } from './join.js';
import { accessories } from './accpanel.js';
import { guideOn, setGuide, TIPS } from './tips.js';
import { writeFBX } from './fbx-writer.js';
import { writeGLB, withWork, readOwn } from './glb-writer.js';
import { ZONES, DIRS, START, zoneNames, canPick, canMold, kindOf, pinAt, isMold, molder, blockAt } from './mold.js';
import { pickArea, weights } from './area.js';
import { portrait, createViewer, thumbnail, compare } from './viewer.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'ugc-mock';
let state = { sex: 'female', slot: 'rhand', pick: 0, items: {} };
try { state = { ...state, ...JSON.parse(sessionStorage.getItem(KEY)) }; } catch { /* 保存が無い・壊れているときは最初から */ }
renameViews(state.items);
// 背中の見本が腰マントだったころの保存は、羽に置き換える
if (state.items.back?.asset === 'back' && state.items.back.name === '読み込んだ素材（見本）') state.items.back.asset = 'wings';
const undo = [];
let viewer;
// 手順：1 形を選ぶ → 2 装備する → 3 テクスチャを仕上げる → 4 書き出す（4は小窓）
// 部位ごとに、今いる手順（step）と、そこまで進んだ手順（max）を覚える。choosing は「形を選び直している」状態
let choosing = false, picking = false; // picking：4つの選び方のうち「形を選ぶ」を開いている
let done = null; // 書き出し終わった部位（小窓を閉じると外す）
const stepOf = (it) => (!it || choosing ? 1 : it.step || 2);
const ready = () => Object.values(state.items).some((it) => (it.max || 3) >= 3);
const toWays = '<button class="btn small" id="toWays">← 作り方を選び直す</button>'; // どの手順からでも、4つの選び方へ戻る
function goStep(n) {
  if (tool) endTool();
  const it = item();
  if (n === 4) return finishDialog();
  choosing = n === 1 && !!it && !it.shape; picking = false; posing = ''; if (n === 1 && it?.shape) it.step = 1; // 画像から作る形は、手順1が画像を入れる画面
  const up = guideOn() && it && n === 3 && (it.step || 2) < 3;
  if (it && n > 1) { it.step = n; it.max = Math.max(it.max || 2, n); }
  refresh(); drawPanel(); $('#panel').scrollTop = 0; if (up) tellFinish();
}
const dlg = $('#dlg');

const PLAIN = '#bfc6d2'; // 共有ライブラリの形の、無地の色（真っ白だと凹凸が見えにくい）
const makeItem = (asset, name, slot, plain = false) => ({ asset, name, plain, tint: '#ffffff', stickers: [], t: [0, 0, 0], r: [0, 0, 0], s: 1, k: [1, 1, 1], mirror: false, visible: true, ...(BASICS.has(asset) ? { shape: { base: asset, views: {}, made: '', count: 3 } } : {}), step: BASICS.has(asset) ? 1 : 2, max: BASICS.has(asset) ? 1 : 2, weapon: asset === 'sword' && slotOf(slot).weapons ? 'Sword' : slotOf(slot).weapons?.[0][0] });
// 共有ライブラリの形を土台にする装備。はじめに「画像を入れる」画面を出し、画像に合わせて形と絵を直す。own＝選んだままの形、base＝いちばん近い種類（画面の文と、図の向きのため）
const LIKE = { head: 'bhat', shoulder: 'bcape', back: 'bpack', body: 'wshirt', leg: 'wgakupants' }, HANDS = { Sword: 'bsword', Dagger: 'bdagger', Staff: 'bstaff', Shield: 'bshield' };
const likeOf = ({ slot, weapon, kind, type }) => (slotOf(slot).weapons ? (BASICS.has(kind) && !GEAR.has(kind) ? kind : HANDS[weapon] || 'bsword') : slot === 'back' ? { 羽: 'bwing', 傘: 'bstaff', '武器・盾': 'bshield', マント: 'bcape' }[type] || 'bpack' : LIKE[slot]);
const fromShared = (asset, x) => { const it = Object.assign(makeItem(asset, x.name, x.slot, true), { weapon: x.weapon || undefined, kind: x.kind || '', type: typeOf(x), tint: PLAIN, step: 1, max: 1 }); return withShape(it, x.slot); };
// 用意してある色つきの形（剣・盾・帽子など）と、前に読み込んで続きを開いた共有の形にも、画像を入れる画面を付ける
const COLORED = { sword: 'bsword', katana: 'bsword', staff: 'bstaff', shield: 'bshield', wagasa: 'bstaff', hat: 'bhat', pauldron: 'bcape', wings: 'bwing' };
function withShape(it, slot) { if (it && !it.shape && !it.fit) { const base = COLORED[it.asset] || (it.plain && /^m\d/.test(it.asset) && likeOf({ slot, weapon: it.weapon, kind: it.kind, type: it.type })); if (base) it.shape = { own: it.asset, base, ...(it.asset === 'pauldron' || it.type === '肩当て' ? { noun: '肩当て' } : isBag(it) ? { noun: BAG } : {}), views: {}, made: '', count: 3 }; } return it; }
const nounIn = (sh) => sh.noun || nounOf(sh.base), sayIn = (t, sh) => (sh?.noun ? speak(t, sh.base).replaceAll('布だけ', `${sh.noun}だけ`).replaceAll(nounOf(sh.base), sh.noun) : speak(t, sh?.base));
// 髪の表示・非表示は、頭の装備を編集している間だけ出す
function drawHair() { $('#reset').disabled = !Object.keys(state.items).length; const b = $('#hair'), it = state.slot === 'head' && state.items.head; b.hidden = !it || !!it.noHead; const w = $('#swapHead'); w.hidden = !it; if (it) w.textContent = it.noHead ? '元の頭に戻す' : '頭を装備と入れ替える'; if (it) b.textContent = it.noHair ? '髪を表示する' : '髪をかくす'; drawHairTip(b, it); const m = $('#base'); m.hidden = !(isWear(state.slot) && item()?.visible); m.textContent = state.withBase ? '素体をはずす' : '素体を表示する'; }
// ガイドがオンのとき：頭の装備を付けたら、髪のボタンを点滅させて、すぐ上に案内を出す。ボタンか×を押すまで
let hairSeen = false; try { hairSeen = !!sessionStorage.getItem('ugc-hello-hair'); } catch { /* この画面の間だけ覚える */ }
const hairDone = (v) => { hairSeen = v; try { if (v) sessionStorage.setItem('ugc-hello-hair', '1'); else sessionStorage.removeItem('ugc-hello-hair'); } catch { /* この画面の間だけ覚える */ } };
function drawHairTip(b, it) {
  const t = $('#hairTip'), on = !!(it && it.visible && !it.noHair && !it.noHead && guideOn() && !hairSeen && !acc.on); b.classList.toggle('blink', on); t.hidden = !on; if (!on) return;
  $('span', t).textContent = TIPS.hair; t.style.left = '0px'; const x = b.offsetLeft + b.offsetWidth / 2, left = Math.max(0, Math.min(x - t.offsetWidth / 2, t.parentElement.clientWidth - t.offsetWidth)); t.style.left = `${left}px`; t.style.bottom = `${t.parentElement.clientHeight - b.offsetTop + 16}px`; $('i', t).style.left = `${x - left}px`;
}
let flashing = 0; // 光らせている途中で見た目が変わったら、すぐやめる
const refresh = () => { flashing += 1; sessionStorage.setItem(KEY, JSON.stringify(state)); $('#undo').disabled = !undo.length; drawHair(); $('#export').disabled = !ready(); viewer?.update({ ...state, items: acc.preview(state.items), ...(tool?.type === 'lay' && tool.edit >= 0 ? { items: { ...state.items, [state.slot]: { ...item(), stickers: item().stickers.filter((x, i) => i !== tool.edit) } } } : {}), pick: stepOf(item()) === 3 && tool?.type !== 'lay' && !acc.on ? state.pick : -1, look: tool?.type === 'mold' ? lookNow() : null, act: isWear(state.slot) && stepOf(item()) === 2 && !acc.on ? posing : '' }); if (tool?.type === 'rub' && !line && !eraser?.fits(item())) { clearTimeout(remake); eraser = null; remake = setTimeout(() => { if (tool?.type === 'rub' && !eraser) readyEraser(); }, 60); } };
let remake = 0, posing = ''; // posing：体を動かして見ている姿
const remember = () => { undo.push(JSON.stringify(state)); if (undo.length > 50) undo.shift(); };
function change(fn) { remember(); fn(); refresh(); drawSlots(); drawPanel(); }

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

// ---------- 部位のボタン ----------
function drawSlots() {
  $('#slots').innerHTML = SLOTS.map((s) => {
    const it = state.items[s.id];
    return `<div class="slot ${state.slot === s.id && !acc.on ? 'on' : ''} ${it ? 'has' : ''}">
      <button class="slot-main" data-slot="${s.id}" ${s.soon ? 'disabled' : ''} aria-pressed="${state.slot === s.id && !acc.on}">${icon(s.id)}<b>${s.name}</b><small>${s.soon ? '準備中' : it ? (it.acc?.length ? `小物 ${it.acc.length}` : '制作中') : '空き'}</small></button>
      ${it ? `<button class="eye" data-eye="${s.id}" aria-pressed="${it.visible}" aria-label="${s.wear && it.visible ? `${s.name}を元の白い服で見る` : `${s.name}の装備を${it.visible ? 'かくす' : '表示する'}`}" title="${it.visible ? (s.wear ? '元の白い服で見る' : 'かくす') : '表示する'}">${eye(it.visible)}</button>` : ''}
    </div>`;
  }).join('') + `<div class="slot link ${acc.on ? 'on' : ''}"><button class="slot-main" data-slot="acc" aria-pressed="${acc.on}">${icon('acc')}<b>アクセサリー</b><small>装備につなげる小物</small></button></div>`;
  const box = $('#slots'), on = $('.slot.on', box); // スマホでは横に並ぶので、選んだ部位を見える位置へ
  if (on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
}
$('#slots').onclick = (e) => {
  const v = e.target.closest('[data-eye]'), b = e.target.closest('[data-slot]');
  if (v) return change(() => { const it = state.items[v.dataset.eye]; it.visible = !it.visible; });
  if (b?.dataset.slot === 'acc') { if (tool) endTool(); posing = ''; choosing = picking = false; acc.open(); drawSlots(); refresh(); $('#panel').scrollTop = 0; if (first('acc')) helloAcc(); return; }
  if (b) { acc.close(); state.slot = b.dataset.slot; state.pick = 0; posing = ''; choosing = picking = false; if (tool) endTool(); refresh(); drawSlots(); drawPanel(); viewer?.focus(state.slot); $('#panel').scrollTop = 0; }
};

// ---------- アクセサリー（装備につなげる小物。accpanel.js） ----------
const acc = accessories({
  get state() { return state; }, get viewer() { return viewer; }, get panel() { return $('#panel'); }, change, refresh, toast, later: () => later(), openFile: () => open.file(), pics: (p) => drawPics(p), spec: (id, it) => specOf(id, it), add: (r) => addFile(r), confirm: (r, w, yes) => askLook(r, w, yes),
  redraw: () => { drawSlots(); drawPanel(); }, endTool: (stay) => { if (tool) endTool(stay); }, bar: () => { if (tool?.type === 'acc') drawTool(); },
  ask: (title, say, yes, no, go) => { show(title, `<p>${say}</p>`, `<button class="btn" data-close>${no}</button><button class="btn main" id="askYes">${yes}</button>`); $('#askYes').onclick = () => { dlg.close(); go(); }; },
  tool: (renew) => { if (renew || tool?.type !== 'acc') startTool('acc'); else drawTool(); },
});

// ---------- 編集の欄 ----------
const COLORS = ['#ffffff', '#ff8f8f', '#ffb45e', '#ffe27a', '#8fe08f', '#7cc7ff', '#b79bff', '#6b7280'];
const MOVE = [['左右', 0], ['上下', 1], ['前後', 2]];
const TURN = [['縦に回す', 0], ['横に回す', 1], ['かたむける', 2]];
const fmt = { t: (v) => (v > 0 ? '+' : '') + Number(v).toFixed(2), r: (v) => `${v}°`, s: (v) => `${Math.round(v * 100)}%`, k: (v) => `${Math.round(v * 100)}%` };
// 3方向の大きさ。[名前, 装備の軸]
const HELD = { Shield: [['横幅', 0], ['高さ', 1], ['厚み', 2]], Glove: [['長さ', 0], ['高さ', 1], ['幅', 2]] };
const sizesOf = (it) => { if (it.weapon && !isBag(it)) return HELD[it.weapon] || [['長さ', 1], ['幅', 2], ['厚み', 0]]; const a = bodyAxes(it); return [['横幅', a[0]], ['高さ', a[1]], ['奥行き', a[2]]]; };
const middle = (mesh) => { const lo = [Infinity, Infinity, Infinity], hi = lo.map((v) => -v); mesh.positions.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); return lo.map((v, k) => Number(((v + hi[k]) / 2).toFixed(3))); };
const baseOf = (mesh, it) => { if (!it.weapon) return { c: middle(mesh), tilt: false }; const P = mesh.positions, wide = (y, z) => { let a = Infinity, b = -Infinity; for (let i = 0; i < P.length; i += 3) { const v = P[i + 1] * y + P[i + 2] * z; a = Math.min(a, v); b = Math.max(b, v); } return b - a; }; return { c: [0, 0, 0], tilt: it.weapon === 'Gun' && wide(Math.SQRT1_2, Math.SQRT1_2) > wide(1, 0) }; };
let pivot = null; // のばす中心。「装備する」の画面を出したときに調べておく
const pct = (v) => `${Math.round(v * 100)}%`;

function drawPanel() {
  if (acc.on) return acc.draw();
  if (tool?.type === 'mold' && item()) return moldPanel();
  if (tool?.type === 'lay' && item()) return layPanel();
  const s = slotOf(state.slot), it = withShape(state.items[s.id], s.id), p = $('#panel');
  const step = stepOf(it), max = it ? it.max || 3 : 1;
  const bar = `<ol class="stepper">${['形を選ぶ', '装備する', 'テクスチャを<wbr>仕上げる', '書き出す'].map((n, i) => { const k = i + 1, can = k === 1 || k <= max || (k === 4 && max >= 3); return `<li><button data-step="${k}" ${can ? '' : 'disabled'} ${k === step ? 'aria-current="step"' : ''} class="${k < step ? 'past' : ''}"><i>${k}</i><span>${n}</span></button></li>`; }).join('')}</ol>`;
  if (step === 1 && it?.shape && !choosing) return shapePanel(it, s, bar);
  if (step === 1) {
    const canImg = TEMPLATES.some((t) => s.id in t.slots && BASICS.has(t.id)); // 画像から作れる形がある部位
    const list = TEMPLATES.filter((t) => s.id in t.slots), back = it ? `<div class="next"><button class="btn" data-step="${it.step || 2}">今の装備のまま戻る</button></div>` : '';
    if (!picking) { // はじめに、4つの選び方だけを見せる
      p.innerHTML = `${bar}<h2>${s.name}：どうやって作りますか？</h2><div class="choices">${[canImg ? ['tpl', '画像から作る', '3面図や5面図の形にする'] : ['tpl', '形を選ぶ', '用意してある形から作る'], ['file', '3Dファイルを<wbr>読み込む', '持っているGLBファイルを使う'], ['shared', '共有ライブラリから<wbr>読み込む', 'みんなの形から作る'], ['service', 'AIで作れる<wbr>サイトを見る', '画像や文から3Dを作るサイト']].map(([w, n, say]) => { return `<button class="choice" data-way="${w}">${wayIcon(w)}<b>${n}</b><small>${say}</small></button>`; }).join('')}</div>${canImg ? `<button class="btn cutway" data-way="split">${wayIcon('split')}<span>画像から四面図を切り取る<small>画像から作るの補助です</small></span></button>` : ''}${EFFECT_ON && EFFECT_SLOTS.includes(s.id) ? `<a class="btn cutway" href="effect.html">${wayIcon('effect')}<span>エフェクトモード<small>FBX・テクスチャ・設定ファイルを読み込んで、そのまま表示します</small></span></a>` : ''}
        ${s.wear ? '<p class="note">選ぶと、素体の服と入れ替わります。やめると、元の白い服に戻ります。</p>' : ''}${it ? '<p class="note">今の装備は、新しい形を選ぶまでそのまま残ります。選んだあとでも「元に戻す」で戻せます。</p>' : ''}${back}`; return;
    }
    p.innerHTML = `${bar}<button class="btn small" data-way="back4">← 選び方に戻る</button><h2>${s.name}：${canImg ? '画像から作る' : '形を選ぶ'}</h2><p class="note">${canImg ? `作りたい${s.id === 'body' ? '服' : s.id === 'leg' ? 'ズボンやスカート' : s.id === 'shoulder' ? 'マントやローブ' : s.id === 'back' ? '羽やリュック' : s.id === 'lhand' ? '盾や武器' : nounOf(list.find((t) => BASICS.has(t.id)).id)}に近い形を選びます。次の画面で、3面図か5面図を入れます。` : ''}${it ? '選んだ形に入れ替わります。「元に戻す」で戻せます。' : canImg ? '' : '選ぶと、すぐに装備されます。'}</p>
      ${[[canImg ? '近い形を選ぶ' : '色なしの基本の形', list.filter((t) => t.plain)], [canImg ? '色つきの形から選ぶ' : '色つきの形', list.filter((t) => !t.plain)]].map(([h, l], i, all) => (l.length ? `${all.every((x) => x[1].length) ? `<h3>${h}</h3>` : ''}<div class="cards tpl">${l.map((t) => `<button class="card" data-t="${t.id}"><span class="pic" data-pic="${t.id}"></span><span class="txt"><b>${t.name}</b></span></button>`).join('')}</div>` : '')).join('')}${back}`;
    drawPics(p); return;
  }
  it.k ||= [1, 1, 1]; if (step === 2 && !s.wear) { pivot = null; finish(it, s.id).then((r) => { if (item() === it) pivot = baseOf(r.mesh, it); }); }
  if (it.fit && it.fit.v !== FIT_VERSION) { it.fit.v = FIT_VERSION; refit().catch(() => toast('もとの3Dファイルが端末に残っていないため、合わせ直せません。手順1で読み込み直してください')); }
  if (it.dodge && it.dodge.v !== DODGE_VERSION) redodge(it.dodge.gap).catch(() => { it.dodge.v = DODGE_VERSION; toast('もとの3Dファイルが端末に残っていないため、よけた形を直せません。手順1で読み込み直してください'); }); // 前の作り方でよけた形は、作り直す
  const range = (label, key, i, min, max, step) => { const v = i === null ? it[key] : it[key][i]; return `<label class="row"><span>${label}</span><input type="range" data-k="${key}" data-i="${i ?? ''}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${fmt[key](v)}</output></label>`; };
  const bends = s.wear ? `<h3>動かして見る</h3><span class="seg wide" role="group" aria-label="体の姿">${POSES[s.id].map(([k, n]) => `<button data-bend="${k}" aria-pressed="${posing === k}">${n}</button>`).join('')}</span>` : '';
  const shape = it.fit ? `${s.id === 'leg' && it.fit.hand?.keep ? '<div id="solidTip"></div>' : ''}${bends}${fitPanel(it, s)}` : it.tune ? `${bends}${tunePanel(it, s)}` : s.wear ? `${bends}<p class="note">素体の${s.id === 'body' ? '上の服' : '下の服'}と入れ替わっています。体と一緒に動くように、大きさと位置は決まっています。</p><div class="acts"><button class="btn small" data-act="del">この服をやめて、元の白い服に戻す</button></div>` : `${s.weapons ? `<label class="row" style="grid-template-columns:5.4em 1fr"><span>武器の種類</span><select id="weapon">${[...s.weapons, ...(s.more || [])].map(([v, n]) => `<option value="${v}" ${heldAs(it) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${isBag(it) ? '<p class="note">持ち手をにぎって、下にさげます。元素メーカーでは「Shield（盾）」で登録します。</p>' : ''}` : ''}
    ${canDodge(s.id) ? `<h3>腕をよける</h3>${it.dodge ? `<label class="row"><span>下げる深さ</span><input type="range" data-dodge min="0" max="2" step="0.05" value="${it.dodge.gap}"><output>${it.dodge.gap.toFixed(2)}</output></label><button class="btn small" id="undodge">よけるのをやめる</button>` : '<button class="btn lasso" id="dodge">腕の後ろによける</button><p class="note">二の腕から拳までにかぶる所を、腕の後ろへ下げます。肩とえりは、そのまま残ります。</p>'}` : ''}
    <h3>大きさ</h3>${range('全体', 's', null, 0.3, 2.5, 0.01)}${sizesOf(it).map(([n, i]) => range(n, 'k', i, 0.3, 3, 0.01)).join('')}
    <h3>位置</h3>${MOVE.map(([n, i]) => range(n, 't', i, -15, 15, 0.05)).join('')}
    <h3>向き</h3>${TURN.map(([n, i]) => range(n, 'r', i, -180, 180, 1)).join('')}
    <div class="acts">
      ${canFlip(it.dodge?.from || it.asset) ? `<button class="btn small" data-act="flip">${s.weapons ? '持つ向きを逆にする' : '前後を逆にする'}</button>` : ''}<button class="btn small" data-act="mirror">左右を反転</button><button class="btn small" data-act="reset">形と位置を最初に戻す</button><button class="btn small" data-act="del">この装備を外す</button>
    </div>`;
  const sh = it.shape;
  const list = it.stickers || [], st = list[state.pick], one = (label, key, min, max, step, show) => `<label class="row"><span>${label}</span><input type="range" data-s="${key}" min="${min}" max="${max}" step="${step}" value="${st[key]}"><output>${show(st[key])}</output></label>`;
  const swatches = `<h3>色</h3><div class="swatches">${COLORS.map((c) => `<button class="sw" data-c="${c}" style="background:${c}" aria-pressed="${it.tint === c}" aria-label="色 ${c}"></button>`).join('')}<label class="sw-any"><input type="color" id="anyColor" value="${it.tint}">好きな色</label></div>${it.plain ? '' : `<h3>仕上げの調整</h3>${LOOK.map(([k, n, a, b]) => { const v = lookOf(it)[k]; return `<label class="row" ${k === 'shade' ? 'id="shadeRow" hidden' : ''}><span>${n}</span><input type="range" data-look="${k}" min="${a}" max="${b}" step="${k === 'hue' ? 1 : 0.01}" value="${v}"><output>${lookShow(k, v)}</output></label>`; }).join('')}<div class="acts"><button class="btn small" id="lookReset">調整を最初に戻す</button></div>`}`;
  const input = '<input type="file" id="addImg" accept="image/*">';
  const flat = `${list.length ? `<h3>貼った画像</h3><div class="stks">${list.map((x, i) => `<button class="stk" data-pick="${i}" data-img="${x.img}" aria-pressed="${i === state.pick}" aria-label="${i + 1}枚目の画像"></button>`).join('')}
      ${list.length < MAX_STICKERS ? `<label class="stk add">${input}<span>＋</span><small>画像を足す</small></label>` : ''}</div>`
    : `<label class="btn main bigpick">${input}画像を選ぶ</label><p class="note">選んだ画像を装備に重ねて、位置と大きさを自分で合わせてから貼ります。</p>`}
    ${s.id && (!sh || sh.own || sh.made) && list.length < MAX_STICKERS ? '<button class="btn lasso" id="lasso">四角で選んで、画像を入れ直す</button>' : ''}
    ${st ? `<button class="btn lasso" id="relay">画像の位置と大きさを変える</button>${st.lay ? '' : `${st.lens ? `<p class="hint">四角の中で、画像の合わせ方を直します。</p>${one('大きさ', 'size', 0.3, 4, 0.01, pct)}${one('左右', 'dx', -1, 1, 0.01, pct)}${one('上下', 'dy', -1, 1, 0.01, pct)}` : `<p class="hint">装備をタップすると、その場所に動きます。</p>${one('大きさ', 'size', 0.03, 1, 0.01, pct)}`}${one('角度', 'angle', -180, 180, 1, fmt.r)}`}
      <div class="acts" style="margin-top:8px"><button class="btn small" id="rub">はみ出した所を消す</button><button class="btn small" data-act="stFlip">画像を左右反転</button>${list.length > 1 ? `<button class="btn small" data-act="stUp" ${state.pick === list.length - 1 ? 'disabled' : ''}>上に重ねる</button><button class="btn small" data-act="stDown" ${state.pick === 0 ? 'disabled' : ''}>下に重ねる</button>` : ''}<button class="btn small" data-act="stDel">この画像を消す</button></div>` : ''}`;
  const way = wayOf(it), paint = `<div class="choices fin">${FINISH.map(([w, n, say]) => { const no = w === 'ref' && it.plain; return `<button class="choice" data-fin="${w}" aria-pressed="${way === w}" ${no ? 'disabled' : ''}>${wayIcon(w)}<b>${n}</b><small>${no ? '共有ライブラリの無地の形には使えません' : say}</small></button>`; }).join('')}</div><div id="finBody">${way === 'flat' ? flat : way === 'tone' ? swatches : way === 'ref' ? refPanel(it) : ''}</div>`;
  const nextMain = sh?.made || list.length;
  const redraw = sh ? `<div class="acts"><button class="btn small" data-step="1">${sh.made ? '画像を入れ直して、形を直す' : '画像から形を作る'}</button></div>` : '';
  p.innerHTML = `${bar}<div class="acts" style="margin-bottom:12px">${toWays}</div><h2>${s.name}：<span id="itName"></span></h2>
    <p class="note">${step === 2 && it.tune ? '画像に合わせて直しました。回したり動かしたりして見て、気になる所を直してください。' : step === 2 && it.fit?.hand?.keep ? '読み込んだ形を、そのまま置きました。回して見ながら、大きさと位置を直してください。' : step === 2 && it.fit ? '自動で体に合わせました。回したり動かしたりして見て、ずれている所を直してください。' : step === 2 && s.wear ? '回して見て、よければ次へ進んでください。' : step === 2 ? '回して見ながら、大きさと位置を直します。このままでよければ、次へ進んでください。' : '仕上げ方を選びます。組み合わせて使えます。'}</p>
    ${step === 2 ? shape : `${redraw}${canMold(it) && (!sh || sh.own || sh.made) ? '<h3>形を整える</h3>' + partButtons(it) + '<h3>仕上げ方</h3>' : ''}${sh?.made ? paint.replace('btn main bigpick', 'btn bigpick') : paint}`}
    ${step === 3 ? betterNote(true) : ''}
    <h3>公式規格</h3><ul class="spec" id="spec"></ul>
    <div class="next">${step === 2 ? '<button class="btn main" data-step="3">次へ：テクスチャを仕上げる</button>' : `<button class="btn ${nextMain ? 'main' : ''}" data-step="4">次へ：書き出す</button>`}</div>`; drawSolid();
  $$('[data-img]', p).forEach(async (el) => { const c = await imageOf(el.dataset.img).catch(() => null); if (!c) { el.textContent = '？'; return; } const v = document.createElement('canvas'), k = 112 / Math.max(c.width, c.height); v.width = Math.max(1, c.width * k); v.height = Math.max(1, c.height * k); v.getContext('2d').drawImage(c, 0, 0, v.width, v.height); el.replaceChildren(v); });
  $('#itName').textContent = it.name; if ($('#refPic')) imageOf(it.look.pal.img).then((c) => { if (!c || !$('#refPic')) return; const v = document.createElement('canvas'), k = 360 / Math.max(c.width, c.height); v.width = c.width * k; v.height = c.height * k; v.getContext('2d').drawImage(c, 0, 0, v.width, v.height); $('#refPic').replaceChildren(v); }).catch(() => {});
  $$('[data-tshow]', p).forEach(async (el) => { const c = await imageOf(el.dataset.tshow).catch(() => null); if (!c) return el.append('？'); const v = document.createElement('canvas'), k = 260 / Math.max(c.width, c.height); v.width = c.width * k; v.height = c.height * k; v.getContext('2d').drawImage(c, 0, 0, v.width, v.height); el.append(v); });
  if ($('#shadeRow')) loadAsset(it.asset).then((a) => { if (a.rich && item() === it && $('#shadeRow')) $('#shadeRow').hidden = false; }).catch(() => {}); // 陰影の絵を持っている形だけ
  drawSpec();
}
// 手順1「画像から作る」：3面図か5面図を入れて、形をその輪郭に合わせる。形を作るまでは、下に固定したボタンを「形を作る」にする
async function goalPic(it, max) { const c = it.shape?.ref && await imageOf(it.shape.ref).catch(() => null); if (!c) return null; const v = document.createElement('canvas'), k = Math.min(1, max / Math.max(c.width, c.height)); v.width = Math.max(1, c.width * k); v.height = Math.max(1, c.height * k); v.getContext('2d').drawImage(c, 0, 0, v.width, v.height); return v; }
function shapePanel(it, s, bar) {
  const p = $('#panel'), sh = it.shape, n = sh.count || (['right', 'top', 'bottom'].some((k) => sh.views[k]) ? 5 : 3), fresh = sh.made && sh.made === JSON.stringify(sh.views), ids = SETS[n], more = VIEWS.map((v) => v.id).filter((k) => !ids.includes(k) && sh.views[k]), all = [...ids, ...more], have = ids.filter((k) => sh.views[k]).length;
  p.innerHTML = `${bar}<div class="acts" style="margin-bottom:12px">${toWays}<button class="btn small" id="otherShape">別の形を選ぶ</button></div><h2>${s.name}：<span id="itName"></span>を画像から作る</h2>${sh.own && !sh.made ? '<p class="hint"><b>モデルを選びました。次は、画像を入れてください。</b><br>下のボタンを押すと、モデルの形が画像に合わせて直り、画像の絵が付きます。</p>' : ''}<p class="note">選んだ形が、図に合わせて直り、絵が表面になります。<b>図に近い形を選ぶほど、きれいにできます。</b>背景は無地か透明の図を使ってください。${s.id === 'back' ? `<b>「正面」には、背負ったときに後ろから見える面を入れます。</b>` : s.id === 'body' ? '<b>両腕を真横に伸ばした、服だけの図がいちばんきれいにできます。</b>白い服のときは、背景が白以外の図を使ってください。' : s.id === 'leg' ? '<b>左右の脚が離れた、服だけの図がいちばんきれいにできます。</b>白い服のときは、背景が白以外の図を使ってください。' : ''}</p>
    <h3>参照画像（完成イメージ）</h3>${sh.ref ? `<div class="gone goal"><div class="view"><label class="vpic has" id="goalBox"><input type="file" id="goalIn" accept="image/*" aria-label="参照画像を選び直す"></label><span class="vact"><button class="btn small" id="goalDel" aria-label="参照画像を消す">消す</button></span></div></div>` : `<label class="btn bigpick" id="goalBox">参照画像を入れる<input type="file" id="goalIn" accept="image/*"></label>`}<p class="note">完成した姿の絵を1枚入れます。なくても作れます。形は下の${n}面図から作り、参照画像は、できた形との見くらべと、色を合わせるときに使います。</p>
    <span class="seg wide" role="group" aria-label="図の種類">${[3, 5].map((k) => `<button data-count="${k}" aria-pressed="${n === k}">${k}面図</button>`).join('')}</span>
    <p class="warn" id="shErr" role="alert" hidden></p>
    <h3>入れた図（${have}／${n}）</h3><div class="views">${all.map((k) => { const { name, say } = VIEWS.find((x) => x.id === k), v = sh.views[k]; return `<div class="view"><b>${name}<small class="${k === 'front' ? 'must' : k === 'back' && sh.base === 'bcape' ? 'tip' : ''}">${k === 'front' ? '必要' : k === 'back' && sh.base === 'bcape' ? 'おすすめ' : 'あると正確'}</small></b><label class="vpic ${v ? 'has' : ''}" ${v ? `data-vpic="${k}"` : ''}><input type="file" data-view="${k}" accept="image/*" aria-label="${name}の画像を選ぶ（${sayIn(say, sh)}）">${v ? '' : `${viewPic(k, sh.base)}<span>＋</span>`}</label>${v ? `<span class="vact"><select data-swap="${k}" aria-label="${name}に入っている図の、本当の向き">${all.map((q) => `<option value="${q}" ${q === k ? 'selected' : ''}>${VIEWS.find((x) => x.id === q).name}</option>`).join('')}</select><button class="btn small" data-vfix="${k}">直す</button><button class="btn small" data-vdel="${k}" aria-label="${name}の画像を消す">消す</button></span>` : `<small>${sayIn(say, sh)}</small>`}</div>`; }).join('')}</div>
    <p class="note vkey"><i></i>図の黄色い所が、${nounIn(sh)}の正面です。${have > 1 ? '向きがちがうときは、図の下で正しい向きを選ぶと入れ替わります。' : ''}</p>
    <details class="more ask"><summary>図がないとき：AI（GPTやGemini、MuseAIなど）に描いてもらう</summary><ol class="how"><li>ボタンを押して、出てきた文をコピーする</li><li>AIに${nounIn(sh)}の絵を添付し、文を貼り付けて送る</li><li>できた図を保存して、上から入れる</li></ol><div class="links">${ids.map((k) => `<button class="btn small" data-ask="${k}">${VIEWS.find((x) => x.id === k).name}</button>`).join('')}</div><p class="note">1枚にまとまった四面図があるときは、向きごとに切り取ってから入れます。</p><button class="btn small" data-way="split">画像から四面図を切り取る</button></details>
    ${fresh && sh.rate ? `${rateBox(sh.rate, sh.fix)}<button class="btn lasso" id="recheck">画像と見くらべて、崩れた所を直す</button>` : ''}
    <div class="acts">${sh.made ? '<button class="btn small" id="unmake">基本の形に戻す</button>' : '<button class="btn small" data-step="2">画像を使わず、基本の形のまま進む</button>'}</div>
    <div class="next">${fresh ? '<button class="btn main" data-step="2">次へ：装備する</button>' : `<button class="btn ${sh.views.front ? 'main' : ''}" id="make" ${sh.views.front ? '' : 'disabled'}>${!sh.views.front ? '図を入れてください（正面は必要）' : sh.made ? 'もう一度、この画像の形にする' : 'この画像の形にする'}</button>`}</div>`;
  $('#itName').textContent = it.name;
  if (sh.ref) goalPic(it, 520).then((c) => { const b = $('#goalBox'); if (b && item() === it) b.append(c || '？'); });
  $$('[data-vpic]', p).forEach(async (el) => { try { el.append(await viewCanvas(sh.views[el.dataset.vpic], 260)); } catch { el.append('？'); } });
}
// 書き出す形。身体と足は、公式の骨組みの姿勢に戻して、骨の割り当てを付ける
async function outMesh(id, a, it = state.items[id]) { const m = bakeMesh(a.mesh, it); return isWear(id) ? toRest(m, a.mesh) : m; }
async function specOf(id, it = state.items[id]) { const a = await dressed(it, id); return checkSpec(await outMesh(id, a, it), a.canvas); }
// もっと質を上げたいときの案内。short＝手順3、長い方＝書き出したあと
const betterNote = (short) => `<div class="better"><b>もっとクオリティを上げたいとき</b><p>どの方法で作っても、仕上がりはテクスチャで大きく変わります。${short ? '書き出したあとに' : '書き出した'}<b>FBXファイル</b>と<b>PNGファイル</b>、<b>参照画像</b>を、GPT、Gemini、Museなどに送り、参照画像をもとにテクスチャ用のPNGを作り直してもらってください。</p>${short ? '' : '<ul><li>「PNGの中の絵の配置と、512×512の大きさは変えないで」と頼んでください。配置が変わると、柄がずれます。</li><li>できたPNGは、下の「テクスチャ選択」で、元の画像の代わりに選びます。FBXはそのまま使えます。</li></ul>'}</div>`;
// 仕上げ方は3つ。どれも組み合わせて使える
const FINISH = [['flat', '平面に<wbr>貼る', '傘や盾など、平らな所に画像を貼る'], ['tone', 'テクスチャを<wbr>仕上げる', '陰影・つや・色を整える'], ['ref', '参考画像に<wbr>合わせる', '色を合わせる・四面図を写し取る']], fins = {};
const wayOf = (it) => fins[state.slot] ?? (it.stickers?.length ? 'flat' : it.look?.pal || it.trace ? 'ref' : '');
let pair = 0; // 選んでいる色の組
const refWays = {}, refWay = (it) => refWays[state.slot] ?? (it.trace && !it.look?.pal ? 'trace' : 'color');
const refPanel = (it) => `<span class="seg wide" role="group" aria-label="合わせ方">${[['color', '色だけ合わせる'], ['trace', '四面図を写し取る']].map(([k, n]) => `<button data-refway="${k}" aria-pressed="${refWay(it) === k}">${n}</button>`).join('')}</span>${refWay(it) === 'trace' ? tracePanel(it) : colorPanel(it)}`;
// ---- 四面図の写し取り。it.trace = { from: 写す前の素材, pics: { front, back, left, right } }　写した絵は新しい素材にして、元の素材は残す ----
const TPICS = [['front', '正面'], ['back', '背面'], ['left', '左側面'], ['right', '右側面']], tpics = {}; let tracing = 0;
const srcOf = (it) => it.fit?.from || it.tune?.from || it.dodge?.from || it.asset, rootOf = (it) => it.trace?.from || srcOf(it), picsOf = (it) => (tpics[rootOf(it)] ||= { ...it.trace?.pics });
function tracePanel(it) {
  if (!/^f\d/.test(rootOf(it))) return '<p class="note">四面図の写し取りは、「3Dファイルを読み込む」で入れた装備に使えます。この装備には「色だけ合わせる」を使ってください。</p>';
  const g = picsOf(it);
  return `<p class="note">この3Dを作るときに使った四面図の、柄や陰影を装備に写します。形は変わりません。</p>
    <label class="btn bigpick">四面図 1枚から入れる<input type="file" id="traceOne" accept="image/*"></label><p class="note">または、向きごとに入れます。</p>
    <div class="views four">${TPICS.map(([k, n]) => `<div class="view"><b>${n}<small class="${k === 'front' ? 'must' : ''}">${k === 'front' ? '必要' : 'あると良い'}</small></b><label class="vpic ${g[k] ? 'has' : ''}" ${g[k] ? `data-tshow="${g[k]}"` : ''}><input type="file" data-tpic="${k}" accept="image/*" aria-label="${n}の画像を選ぶ">${g[k] ? '' : '<span>＋</span>'}</label>${g[k] ? `<span class="vact"><button class="btn small" data-tdel="${k}" aria-label="${n}の画像を外す">外す</button></span>` : ''}</div>`).join('')}</div>
    <p class="warn" id="refErr" role="alert" hidden></p>
    <button class="btn ${g.front ? 'main' : ''} lasso" id="traceGo" ${g.front ? '' : 'disabled'}>${g.front ? (it.trace ? 'もう一度写し取る' : '写し取る') : '正面の画像を選んでください'}</button>
    ${it.trace ? '<div class="acts"><button class="btn small" id="traceOff">写し取る前に戻す</button></div>' : ''}
    <p class="note">背景は無地の絵を使ってください。ポーズや形が3Dと違う絵は、写せません。絵に写っていない所は、近くの色に合わせます。</p>`;
}
const refBad = (m) => { const el = $('#refErr'); if (el) { el.textContent = m; el.hidden = false; el.scrollIntoView({ block: 'nearest' }); } else toast(m); };
const samePlace = (fn) => { const y = panel.scrollTop; fn(); panel.scrollTop = y; };
async function takeTrace(kind, file) {
  if (!file) return; const it = item(), slot = state.slot, g = picsOf(it), box = (kind ? $(`[data-tpic="${kind}"]`) : $('#traceOne'))?.closest('label'); box?.classList.add('busy'); let bad = '';
  try {
    if (kind) g[kind] = await addImage(file, 1024);
    else {
      const src = await openPicture(file, true), ink = inkOf(src), layout = guessLayout(ink), made = cutSheet(src, ink, layout, findCuts(ink, layout)), names = orderOf(layout); if (made.empty) throw new Error('4つの向きに分けられませんでした。向きごとの画像を、下の枠に入れてください。');
      const ids = []; for (const c of made.pics) ids.push(await addImage(new File([await new Promise((ok) => c.toBlob(ok, 'image/png'))], '四面図.png', { type: 'image/png' }), 1024)); names.forEach((n, i) => { g[TPICS.find((x) => x[1] === n)[0]] = ids[i]; });
      if (made.touch) bad = '切れ目が絵にかかっています。欠けている向きがあれば、その枠に別の画像を入れてください。';
    }
  } catch (e) { bad = e.message; }
  if (state.slot !== slot || item() !== it) return; samePlace(drawPanel); if (bad) refBad(bad);
}
// 素材を入れ替える。服と、腕をよけた装備は、同じ合わせ方で作り直す
async function swapSource(it, id) { if (it.fit) { it.fit.from = id; await refit(); } else if (it.tune) { it.tune.from = id; await retune(); } else if (it.dodge) { it.dodge.from = id; await redodge(it.dodge.gap); } else it.asset = id; refresh(); samePlace(drawPanel); }
async function runTrace() {
  const mine = ++tracing, it = item(), slot = state.slot, root = rootOf(it), pics = { ...picsOf(it) }, btn = $('#traceGo'), same = () => mine === tracing && state.items[slot] === it && state.slot === slot, say = (t) => { const b = $('#traceGo'); if (b && same()) b.textContent = t; }; btn.disabled = true; say('写し取っています…'); $('#refErr').hidden = true;
  const data = (c) => ({ width: c.width, height: c.height, data: c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data }); let worker;
  try {
    const a = await loadAsset(root), { positions, index, uvs } = a.raw, use = {}; for (const [k, id] of Object.entries(pics)) { const c = await imageOf(id); if (!c) throw new Error('画像がこの端末に残っていません。もう一度選んでください。'); use[k] = data(c); }
    const d = await new Promise((ok, ng) => { worker = new Worker(new URL('./trace-worker.js', import.meta.url), { type: 'module' }); worker.onerror = (e) => { e.preventDefault(); ng(new Error('この端末では処理できませんでした。ブラウザを新しくするか、パソコンで試してください。')); }; worker.onmessage = ({ data: m }) => (m.error ? ng(new Error(m.error)) : m.done ? ok(m.done) : say(`写し取っています… ${Math.round(m.rate * 100)}%`)); worker.postMessage({ mesh: { positions, index, uvs }, crisp: data(a.canvas), rich: a.rich && data(a.rich), pics: use }); });
    if (!same()) return; // 待っている間に、ほかの操作をした
    const id = await addFile({ mesh: a.raw, image: d.image, rich: d.rich, before: a.before }); if (!same()) return;
    remember(); const { pal, ...rest } = it.look || {}; it.look = rest; it.trace = { from: root, pics, pal: pal || it.trace?.pal }; refWays[slot] = 'trace'; await swapSource(it, id); toast('四面図の柄と陰影を写しました');
  } catch (e) { if (same()) { samePlace(drawPanel); refBad(e.message); } } finally { worker?.terminate(); }
}
async function dropTrace() { const it = item(), { from, pal, pics } = it.trace; tracing += 1; tpics[from] = { ...pics }; remember(); if (pal) it.look = { ...it.look, pal }; it.trace = undefined; refWays[state.slot] = 'trace'; fins[state.slot] = 'ref'; await swapSource(it, from); toast('写し取る前に戻しました'); }
function colorPanel(it) {
  const p = it.look?.pal, input = '<input type="file" id="refImg" accept="image/*">'; if (p && pair >= p.from.length) pair = 0;
  if (!p) return `${it.shape?.ref ? '<button class="btn main bigpick" id="useGoal">入れた参照画像の色に合わせる</button>' : ''}<label class="btn ${it.shape?.ref ? '' : 'main'} bigpick">${input}${it.shape?.ref ? '別の画像を選ぶ' : '参考画像を選ぶ'}</label><p class="note">画像の主な色を調べて、装備の近い色と入れ替えます。変わるのは色だけで、柄の形はそのままです。背景は無地の画像が向いています。</p><p class="warn" id="refErr" role="alert" hidden></p>`;
  return `<div class="ref"><div id="refPic"></div><div class="acts"><label class="btn small pickin">${input}別の参考画像にする</label><button class="btn small" id="refOff">合わせるのをやめる</button></div></div><p class="warn" id="refErr" role="alert" hidden></p>
    <label class="row"><span>効きめ</span><input type="range" data-pal min="0" max="1" step="0.01" value="${p.amt}"><output>${pct(p.amt)}</output></label>
    <h3>1. 直したい色を選ぶ</h3><p class="note">押すと、装備のその色の所が青く光ります。広く使っている色から順に並んでいます。</p><div class="pairs">${p.from.map((c, i) => `<button data-pair="${i}" aria-pressed="${i === pair}" aria-label="${i + 1}つ目の色"><i style="background:${c}"></i>→<i style="background:${p.to[i] || c}"></i></button>`).join('')}</div>
    <h3>2. どの色にするか選ぶ</h3><div class="swatches">${p.ref.map((c, i) => `<button class="sw" data-to="${c}" style="background:${c}" aria-pressed="${p.to[pair] === c}" aria-label="参考画像の色 ${i + 1}"></button>`).join('')}<label class="sw-any"><input type="color" id="palAny" value="${p.to[pair] || p.from[pair]}">好きな色</label><button class="btn small" data-to="" aria-pressed="${!p.to[pair]}">元の色のまま</button></div>`;
}
async function takeRef(file, kept) {
  if (!file && !kept) return; const it = item(), slot = state.slot, box = $('#refImg')?.closest('label'); box?.classList.add('busy');
  try {
    const img = kept || await addImage(file, 512), pic = await imageOf(img), a = await assetOf(it, slot), look = (l) => l.map((c) => hex(toRgb(c.lab))), ref = mainColors(pic, { cut: true }), from = mainColors(a.canvas, { rows: it.fit ? Math.floor((a.canvas.height * 480) / 512) : a.canvas.height });
    if (!ref.length || !from.length) throw new Error('この画像から色を取り出せませんでした。背景が無地の、別の画像で試してください。'); if (state.items[slot] !== it || state.slot !== slot) return;
    const r = look(ref); pair = 0; change(() => { it.look = { ...it.look, pal: { img, ref: r, from: look(from), to: pairUp(from, ref).map((k, i) => (isWear(slot) && isSkin(from[i]) ? null : r[k])), amt: 1 } }; }); toast('参考画像の色に合わせました');
  } catch (e) { box?.classList.remove('busy'); const el = $('#refErr'); if (el) { el.textContent = e.message; el.hidden = false; } else toast(e.message); }
}
// 選んだ色の所を、装備の上で3回光らせてから、元の見た目に戻す
async function glowPair() {
  const mine = ++flashing, slot = state.slot, it = item(), p = it?.look?.pal; if (!p || !viewer) return; if (!it.visible) return toast('かくしている装備です。目のマークを押すと、光る所が見えます');
  const now = (await finish(it, slot)).canvas, on = glowOf((await assetOf(it, slot)).canvas, now, p.from, pair, it.fit ? 496 / 512 : 1), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const [pic, ms] of still ? [[on, 2200], [now, 0]] : [[on, 550], [now, 250], [on, 550], [now, 250], [on, 900], [now, 0]]) { if (mine !== flashing) return; viewer.repaint(slot, pic); await new Promise((ok) => setTimeout(ok, ms)); }
}
const setPal = (p) => { const it = item(); it.look = { ...it.look, pal: { ...it.look.pal, ...p } }; };
const palTo = (c) => setPal({ to: item().look.pal.to.map((x, i) => (i === pair ? c : x)) });
async function drawSpec() {
  const list = await specOf(state.slot).catch(() => null), el = $('#spec');
  if (el && list) el.innerHTML = list.map((c) => `<li><span>${c.label}</span><span class="${c.ok ? 'ok' : 'ng'}">${c.value} ${c.ok ? '○' : '×'}</span></li>`).join('');
}
const panel = $('#panel');
let dragging = false, wait = 0;
const later = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(refresh); }; // 動かしている間、描き直しをためこまない
const item = () => state.items[state.slot];
panel.addEventListener('input', (e) => {
  const it = state.items[state.slot], el = e.target;
  if (acc.on) return acc.input(el);
  if ('dodge' in el.dataset) { if (!dragging) { remember(); dragging = true; } const v = Number(el.value); el.nextElementSibling.textContent = v.toFixed(2); return redodge(v, false, false); }
  if (el.dataset.fit) { if (!dragging) { remember(); dragging = true; } const v = Number(el.value), f = it.fit; f.hand = { ...f.hand, [el.dataset.fit]: v }; el.nextElementSibling.textContent = fitShow(el.dataset.fit, v); return refit(false); }
  if (el.dataset.tune) { if (!dragging) { remember(); dragging = true; } const v = Number(el.value); it.tune = { ...it.tune, hand: { ...it.tune.hand, [el.dataset.tune]: v } }; el.nextElementSibling.textContent = pct(v); return retune(false); }
  if ('pal' in el.dataset) { if (!dragging) { remember(); dragging = true; } setPal({ amt: Number(el.value) }); el.nextElementSibling.textContent = pct(Number(el.value)); return later(); }
  if (el.id === 'palAny') { if (!dragging) { remember(); dragging = true; } palTo(el.value); $$('.pairs i:last-child', panel)[pair].style.background = el.value; return later(); }
  if (el.dataset.look) { if (!dragging) { remember(); dragging = true; } const v = Number(el.value); it.look = { ...it.look, [el.dataset.look]: v }; el.nextElementSibling.textContent = lookShow(el.dataset.look, v); return later(); }
  if (el.dataset.lay) { const v = Number(el.value); if (el.dataset.lay === 'angle') { tool.angle = v; layBox(tool.box); } else sizeLay(tool.long0 * v); el.nextElementSibling.textContent = el.dataset.lay === 'angle' ? fmt.r(v) : pct(v); return; }
  if (el.type === 'range') {
    if (!dragging) { remember(); dragging = true; }
    const { k, i } = el.dataset, v = Number(el.value); if (el.dataset.m) return moldSet(el.dataset.m, v, el);
    if (el.dataset.s) { it.stickers[state.pick][el.dataset.s] = v; el.nextElementSibling.textContent = el.dataset.s === 'angle' ? fmt.r(v) : pct(v); return later(); }
    if (k === 'k' && !stretched(it)) Object.assign(it, pivot || { c: [0, 0, 0], tilt: false });
    if (i === '') it[k] = v; else it[k][i] = v;
    el.nextElementSibling.textContent = fmt[k](v);
    refresh(); drawSpec();
  } else if (el.id === 'anyColor') { if (!dragging) { remember(); dragging = true; } it.tint = el.value; refresh(); $$('.sw').forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === it.tint)); }
});
panel.addEventListener('change', (e) => {
  if (acc.on) return acc.changed(e.target);
  if (e.target.id === 'goalIn') return pickGoal(e.target.files[0]); if (e.target.dataset.swap) return swapViews(e.target.dataset.swap, e.target.value);
  if (e.target.id === 'addImg') return stick(e.target.files[0]);
  if (e.target.id === 'refImg') return takeRef(e.target.files[0]);
  if (e.target.id === 'traceOne') return takeTrace('', e.target.files[0]);
  if (e.target.dataset.tpic) return takeTrace(e.target.dataset.tpic, e.target.files[0]);
  if (e.target.dataset.m) { dragging = false; return repaint(true); }
  if (e.target.dataset.fit) { dragging = false; drawSolid(); return refit(); }
  if (e.target.dataset.tune) { dragging = false; return retune(); }
  if (e.target.dataset.view) return pickView(e.target.dataset.view, e.target.files[0]); dragging = false; if ((e.target.dataset.k || 'dodge' in e.target.dataset) && item()?.dodge) redodge('dodge' in e.target.dataset ? Number(e.target.value) : item().dodge.gap); if (e.target.dataset.k === 'r') { const now = $$('[data-k=k]', panel).map((x) => Number(x.dataset.i)); if (sizesOf(item()).some(([, i], n) => i !== now[n])) { const y = panel.scrollTop; drawPanel(); panel.scrollTop = y; } } if (e.target.id === 'weapon') replace((it) => hold(it, e.target.value)); });
// ---- 腕の後ろによける（肩・背中だけ）。it.dodge = { from: もとの形, gap: 下げる深さ } ----
const canDodge = (id) => id === 'shoulder' || id === 'back';
const undodge = (it) => { if (it.dodge) { it.asset = it.dodge.from; delete it.dodge; } };
let dodging = 0;
const pixelsOf = (src, under = '', h = 512) => { const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); if (under) { x.fillStyle = under; x.fillRect(0, 0, 512, 512); } x.drawImage(src, 0, 0, 512, h); return x.getImageData(0, 0, 512, 512).data; };
async function redodge(gap, first = false, keep = true) {
  const mine = ++dodging, slot = state.slot, it = item(), from = it.dodge?.from || it.asset, a = unique(await assetOf({ ...it, asset: from }, slot)), r = dodge(a.mesh, it, gap);
  if (mine !== dodging || state.items[slot] !== it) return;
  if (first && !r.moved) { undo.pop(); refresh(); return toast('この装備は、腕にかぶっていません'); }
  const type = typeOf({ ...it, slot });
  const id = await addMade({ mesh: r.mesh, image: pixelsOf(a.canvas), rich: a.rich && pixelsOf(a.rich), own: a.own }, keep); if (mine !== dodging || state.items[slot] !== it) return;
  if (type !== 'その他') it.type = type; it.asset = id; it.dodge = { from, gap, v: DODGE_VERSION }; refresh(); drawSpec(); if (first) { drawPanel(); toast('腕にかぶる所を、腕の後ろへ下げました'); }
}
// ---- 読み込んだ服を体に合わせる（身体・足だけ）。it.fit = { from: 読み込んだ形, hand: 手での直し, color: 下地の色, kept: 最後に決めた形 } ----
const UNDER = [['#e4e7ee', '白'], ['#8b919d', '灰'], ['#23252e', '黒'], ['#2a3560', '紺'], ['#5a3b2e', '茶'], ['#6d2430', 'えんじ'], ['#54418a', '紫']];
const FITS = { body: [['大きさ', [['横幅', 'w', 0.5, 2], ['高さ', 'h', 0.5, 2], ['奥行き', 'd', 0.5, 2]]], ['腕', [['腕の角度', 'ang', -45, 45, 1], ['腕の長さ', 'len', 0.4, 2], ['腕の太さ', 'fat', 0.4, 2.5]]], ['位置', [['上下', 'y', -2, 2], ['前後', 'z', -2, 2]]]],
  leg: [['大きさ', [['横幅', 'w', 0.5, 2], ['高さ', 'h', 0.5, 2], ['奥行き', 'd', 0.5, 2]]], ['位置', [['上下', 'y', -2, 2], ['前後', 'z', -2, 2], ['脚の間', 'gap', -0.5, 0.8]]]] };
// 形をそのまま着せたとき：大きさも位置も、手で直す
const KEEPS = [['大きさ', [['全体', 's', 0.2, 3], ['横幅', 'w', 0.3, 3], ['高さ', 'h', 0.3, 3], ['奥行き', 'd', 0.3, 3]]], ['位置', [['左右', 'x', -15, 15, 0.05], ['上下', 'y', -12, 12, 0.05], ['前後', 'z', -15, 15, 0.05]]]];
const PLACE = (keep, id) => `<h3>形の置き方</h3><span class="seg wide" role="group" aria-label="形の置き方">${[['1', '形をそのまま'], ['', '体に合わせる']].map(([k, n]) => `<button data-place="${k}" aria-pressed="${keep === !!k}">${n}</button>`).join('')}</span><p class="note">${keep ? `${id === 'body' ? '手' : '脚やくつ'}の付いていない服は、「体に合わせる」にすると、足りない所を無地でおおいます。` : '体の線に沿わせて、足りない所を無地でおおいます。もとの形の特徴は弱くなります。'}</p>`;
const MOVE_AS = { body: [['', '体と一緒に動く'], ['solid', 'かたまりで動く']], leg: [['pants', 'ズボン'], ['skirt', 'スカート'], ['solid', 'かたまりで動く']] };
function keepPanel(it, s) {
  const h = { ...KEEP, ...it.fit.hand }, kind = it.fit.kind || '', row = ([n, k, a, b, st = 0.01]) => `<label class="row"><span>${n}</span><input type="range" data-fit="${k}" min="${a}" max="${b}" step="${st}" value="${h[k]}"><output>${fitShow(k, h[k])}</output></label>`;
  return `${PLACE(true, s.id)}<h3>動き方</h3><span class="seg wide" role="group" aria-label="動き方">${MOVE_AS[s.id].map(([k, n]) => `<button data-kind="${k}" aria-pressed="${kind === k}">${n}</button>`).join('')}</span><p class="note">着ぐるみや乗り物のように、体と形がちがうものは「かたまりで動く」にします。</p>
    ${KEEPS.map(([t, l]) => `<h3>${t}</h3>${l.map(row).join('')}`).join('')}<div id="solidFar"></div><p class="note">読み込んだ形のまま置いています。下の「公式規格」に×が出たら、「全体」を小さくしてください。</p>
    ${s.id === 'body' && kind !== 'solid' ? `<h3>腕</h3>${row(['腕の角度', 'ang', -60, 60, 1])}` : ''}
    <div class="acts"><button class="btn small" id="fitTurn">向きを90°回す</button><button class="btn small" id="fitReset">最初の大きさと位置に戻す</button><button class="btn small" data-act="del">この装備をやめて、元の白い服に戻す</button></div>`;
}
// 足：ズボン・スカートではない装備の手順。体から大きく離したら、ガイドがオフでも知らせる
const solidTip = (it) => { const k = it.fit.kind === 'solid', T = TIPS.solid; return (guideOn() ? `<div class="order"><b>${T.title}</b><small>${T.what}</small><ol>${T.steps.map((x, i) => `<li class="${k && !i ? 'ok' : i === (k ? 1 : 0) ? 'now' : ''}"><span>${x}</span></li>`).join('')}</ol><p>${k ? T.after : T.before}</p></div>` : ''); };
function drawSolid() { const b = $('#solidTip'), it = item(); if (!b || !it?.fit) return; const far = it.fit.kind !== 'solid' && Math.hypot(it.fit.hand.x || 0, it.fit.hand.z || 0) > 2.5; b.innerHTML = solidTip(it); $('#solidFar').innerHTML = far ? `<p class="warn" role="alert">${TIPS.solid.far}</p>` : ''; $('[data-kind=solid]', panel)?.classList.toggle('blink', far && guideOn()); }
const fitShow = (k, v) => (k === 'ang' ? fmt.r(v) : 'xyz'.includes(k) || k === 'gap' ? (v > 0 ? '+' : '') + Number(v).toFixed(2) : pct(v));
function fitPanel(it, s) {
  if (it.fit.hand?.keep) return keepPanel(it, s);
  const h = { ...FIT, ...it.fit.hand }, row = ([n, k, a, b, st = 0.01]) => `<label class="row"><span>${n}</span><input type="range" data-fit="${k}" min="${a}" max="${b}" step="${st}" value="${h[k]}"><output>${fitShow(k, h[k])}</output></label>`;
  return `${PLACE(false, s.id)}${s.id === 'leg' ? `<h3>服の種類</h3><span class="seg wide" role="group" aria-label="服の種類">${[['pants', 'ズボン'], ['skirt', 'スカート']].map(([k, n]) => `<button data-kind="${k}" aria-pressed="${(h.kind || it.fit.kind) === k}">${n}</button>`).join('')}</span>` : ''}
    ${FITS[s.id].map(([t, l]) => `<h3>${t}</h3>${l.map(row).join('')}`).join('')}
    <h3>下地の色</h3><div class="swatches">${UNDER.map(([c, n]) => `<button class="sw" data-under="${c}" style="background:${c}" aria-pressed="${it.fit.color === c}" aria-label="下地の色 ${n}"></button>`).join('')}</div><p class="note">服に無い所（${s.id === 'body' ? '手や首など' : '脚やくつなど'}）は、この色の無地で自動的におおいます。</p>
    <div class="acts"><button class="btn small" id="fitTurn">向きを90°回す</button><button class="btn small" id="fitReset">自動で合わせた形に戻す</button><button class="btn small" data-act="del">この服をやめて、元の白い服に戻す</button></div>`;
}
async function fitted(from, slot, fit, keep = true) {
  const a = await loadAsset(from), r = wearFit(a.raw, slot, fit.hand), k = 496 / 512, uvs = []; for (let i = 0; i < r.index.length; i += 1) { const f = r.faces[Math.floor(i / 3)], j = f * 6 + (i % 3) * 2; uvs.push(...(f === undefined ? [0.5, 8 / 512] : [a.raw.uvs[j], 1 - (1 - a.raw.uvs[j + 1]) * k])); } // 画像の下のはしに、下地の色の帯を作る
  const mesh = await stand({ positions: r.positions, index: r.index, bi: r.bi, bw: r.bw }, uvs);
  return { id: await addMade({ mesh, image: pixelsOf(a.canvas, fit.color, 496), rich: a.rich && pixelsOf(a.rich, fit.color, 496), own: a.own }, keep), kind: r.kind, faces: r.faces };
}
// ---- 画像に合わせて直した服の、手での微調整。it.tune = { from: 直したままの形, hand: 手での直し, color: 図に無い手や脚の色, kept: 最後に決めた形 } ----
const TUNES = { body: [['胴の横幅', 'w', 0.75, 1.35], ['胴の厚み', 'd', 0.75, 1.35], ['丈', 'l', 0.75, 1.35], ['そでの太さ', 'a', 0.75, 1.5]], leg: [['横幅', 'w', 0.75, 1.4], ['厚み', 'd', 0.75, 1.4], ['スカートの丈', 'l', 0.7, 1.3], ['脚の太さ', 'a', 0.75, 1.35]] };
function tunePanel(it, s) {
  const h = { ...TUNE, ...it.tune.hand }, rows = TUNES[s.id].filter(([, k]) => k !== 'l' || s.id === 'body' || it.shape?.own || /skirt$/.test(it.shape?.base));
  return `<h3>微調整する</h3>${rows.map(([n, k, a, b]) => `<label class="row"><span>${n}</span><input type="range" data-tune="${k}" min="${a}" max="${b}" step="0.01" value="${h[k]}"><output>${pct(h[k])}</output></label>`).join('')}
    ${it.tune.bare ? `<h3>${s.id === 'body' ? '手の色' : '脚とくつの色'}</h3><div class="swatches">${UNDER.map(([c, n]) => `<button class="sw" data-bare="${c}" style="background:${c}" aria-pressed="${it.tune.color === c}" aria-label="${n}"></button>`).join('')}</div><p class="note">図に${s.id === 'body' ? '手' : '脚とくつ'}が無かったので、無地にしてあります。</p>` : ''}
    <div class="acts"><button class="btn small" id="tuneReset">自動で直した形に戻す</button><button class="btn small" data-act="del">この服をやめて、元の白い服に戻す</button></div>`;
}
let tuning = 0;
async function retune(keep = true) {
  const mine = ++tuning, slot = state.slot, it = item(), t = it.tune, a = await loadAsset(t.from), mesh = await tuneWear(a.mesh, slot, t.hand), dye = (cv) => { if (!cv || !t.color) return cv; const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0, 512, 512); x.fillStyle = x.strokeStyle = t.color; x.lineWidth = 1.6; for (let f = 0; f < mesh.index.length; f += 3) { if (![0, 1, 2].every((k) => mesh.bare[mesh.index[f + k]])) continue; x.beginPath(); for (let k = 0; k < 3; k += 1) x.lineTo(mesh.uvs[(f + k) * 2] * 512, (1 - mesh.uvs[(f + k) * 2 + 1]) * 512); x.closePath(); x.fill(); x.stroke(); } return c; };
  const id = await addMade({ mesh, image: pixelsOf(dye(a.canvas)), rich: a.rich && pixelsOf(dye(a.rich)), own: a.own }, keep); if (mine !== tuning || state.items[slot] !== it) return;
  if (keep) { if (it.stickers?.length && t.kept) { const A = (await loadAsset(t.kept)).mesh; if (mine !== tuning || state.items[slot] !== it) return; it.stickers = it.stickers.map((x) => followAll(x, A.positions, mesh.positions, mesh.positions.length / 3)); } t.kept = id; }
  it.asset = id; refresh(); drawSpec();
}
let fitting = 0;
async function refit(keep = true) {
  const mine = ++fitting, slot = state.slot, it = item(), f = it.fit, r = await fitted(f.from, slot, f, keep); if (mine !== fitting || state.items[slot] !== it) return;
  if (keep) { if (it.stickers?.length && f.kept) { const A = (await loadAsset(f.kept)).mesh, B = (await loadAsset(r.id)).mesh; if (mine !== fitting || state.items[slot] !== it) return; const n = (await loadAsset(f.from)).raw.positions.length / 3, was = it.stickers.some((x) => !x.lens) ? wearFit((await loadAsset(f.from)).raw, slot, f.keptHand || {}).faces : null, now = new Map(r.faces.map((v, i) => [v, i])); it.stickers = it.stickers.map((x) => followAll(x.lens || !was ? x : { ...x, f: now.get(was[x.f]) ?? x.f }, A.positions, B.positions, n)); } f.kept = r.id; f.keptHand = f.hand; f.kind = r.kind; }
  it.asset = r.id; refresh(); drawSpec();
}
const refitted = (fn) => { remember(); fn(item().fit); const y = panel.scrollTop; return refit().then(() => { drawPanel(); panel.scrollTop = y; }); };
async function putWear(from, name, slot, hand = {}, under = '') {
  // 下地の色は、服の平均の色にいちばん近いものを選んでおく
  const src = (await loadAsset(from)).canvas, D = src.getContext('2d').getImageData(0, 0, src.width, src.height).data, m = [0, 0, 0]; let n = 0; for (let i = 0; i < D.length; i += 64) if (D[i + 3] > 128) { n += 1; for (let k = 0; k < 3; k += 1) m[k] += D[i + k]; }
  const color = UNDER.map(([h]) => [h, [1, 3, 5].reduce((t, k, q) => t + (parseInt(h.slice(k, k + 2), 16) - m[q] / (n || 1)) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
  const fit = { from, hand, color: under || color }, r = await fitted(from, slot, fit); posing = ''; put(r.id, name, slot, false);
  Object.assign(item(), { fit: { ...fit, kept: r.id, kind: r.kind, v: FIT_VERSION }, type: slot === 'leg' ? { pants: 'ズボン', skirt: 'スカート' }[r.kind] : undefined }); refresh(); drawPanel();
}
// 持ち方を変えると形が置き直されるので、四角で選んだ範囲も一緒に動かす
async function replace(fn) { const slot = state.slot, it = item(), a = (await finish(it, slot)).mesh, next = { ...it }; fn(next); const b = (await finish(next, slot)).mesh, a0 = (await assetOf(it, slot)).mesh, b0 = (await assetOf(next, slot)).mesh; change(() => { fn(it); if (it.c && a !== b) Object.assign(it, baseOf(b, it)); if (a0 !== b0 && it.mold?.areas) it.mold = { ...it.mold, areas: it.mold.areas.map((x) => followArea(x, a0, b0)) }; if (a !== b) it.stickers = (it.stickers || []).map((x) => follow(x, a, b)); }); }
panel.addEventListener('click', async (e) => {
  if (acc.on) return acc.click(e);
  const way = e.target.closest('[data-way]'), c = e.target.closest('[data-c]'), act = e.target.closest('[data-act]')?.dataset.act;
  if (way?.dataset.way === 'tpl' || way?.dataset.way === 'back4') { picking = way.dataset.way === 'tpl'; drawPanel(); $('#panel').scrollTop = 0; return; }
  if (way) return open[way.dataset.way]();
  const go = e.target.closest('[data-step]'), tp = e.target.closest('[data-t]'), pk = e.target.closest('[data-pick]');
  if (go) return goStep(Number(go.dataset.step));
  const fix = e.target.closest('[data-vfix]'), vd = e.target.closest('[data-vdel]');
  const ask = e.target.closest('[data-ask]')?.dataset.ask;
  if (e.target.id === 'goalDel') return samePlace(() => change(() => { const { ref, ...rest } = item().shape; item().shape = rest; }));
  if (e.target.id === 'useGoal') return takeRef(null, item().shape.ref);
  if (ask) { const x = VIEWS.find((v) => v.id === ask); return askDialog({ ...x, ask: sayIn(x.ask, item().shape) }); }
  if (e.target.id === 'toWays') { if (tool) endTool(); choosing = true; picking = false; posing = ''; refresh(); drawPanel(); panel.scrollTop = 0; return; }
  if (e.target.id === 'otherShape' && item()?.shape?.own && !COLORED[item().shape.own]) return open.shared();
  if (e.target.id === 'otherShape') { choosing = picking = true; drawPanel(); panel.scrollTop = 0; return; }
  const count = e.target.closest('[data-count]')?.dataset.count; if (count) { item().shape = { ...item().shape, count: Number(count) }; refresh(); return samePlace(drawPanel); }
  if (fix) return fixView(fix.dataset.vfix);
  if (vd) return change(() => { const it = item(), views = { ...it.shape.views }; delete views[vd.dataset.vdel]; it.shape = { ...it.shape, views }; });
  if (e.target.id === 'make') return makeForm();
  if (e.target.id === 'lasso') return startTool('box');
  const part = e.target.closest('[data-part]')?.dataset.part; if (part) return pickPart(part);
  if (tool?.type === 'mold') return moldClick(e);
  if (e.target.id === 'rub') return startTool('rub');
  const bd = e.target.closest('[data-bend]'), kd = e.target.closest('[data-kind]'), un = e.target.closest('[data-under]');
  if (bd) { posing = bd.dataset.bend; $$('[data-bend]', panel).forEach((b) => b.setAttribute('aria-pressed', b === bd)); return refresh(); }
  const pl = e.target.closest('[data-place]'); if (pl) return !!pl.dataset.place === !!item().fit.hand?.keep ? 0 : refitted((f) => { f.hand = { ...(pl.dataset.place ? { keep: true } : {}), turn: f.hand?.turn }; }).then(() => { if (state.slot === 'leg' && item()?.fit) { item().type = { pants: 'ズボン', skirt: 'スカート' }[item().fit.kind]; refresh(); } });
  if (kd && item().fit.hand?.keep) return refitted((f) => { const { s: _s, w: _w, h: _h, d: _d, x: _x, y: _y, z: _z, ...rest } = f.hand; f.hand = { ...rest, kind: kd.dataset.kind }; }); // 動き方を変えると置き場所も変わるので、大きさと位置は最初に戻す
  if (kd) return refitted((f) => { f.hand = { ...f.hand, kind: kd.dataset.kind }; item().type = kd.dataset.kind === 'pants' ? 'ズボン' : 'スカート'; });
  if (un) return refitted((f) => { f.color = un.dataset.under; });
  if (e.target.id === 'fitTurn') return refitted((f) => { f.hand = { ...f.hand, turn: ((f.hand.turn || 0) + 1) % 4 }; });
  if (e.target.id === 'fitReset') return refitted((f) => { f.hand = f.hand?.keep ? { keep: true, kind: f.hand.kind, turn: f.hand.turn } : {}; });
  const br = e.target.closest('[data-bare]')?.dataset.bare; if (br || e.target.id === 'tuneReset') { remember(); const y = panel.scrollTop; item().tune = { ...item().tune, ...(br ? { color: br } : { hand: {} }) }; return retune().then(() => { drawPanel(); panel.scrollTop = y; }); }
  if (e.target.id === 'dodge') { remember(); return redodge(0.2, true); }
  if (e.target.id === 'lookReset') { const y = panel.scrollTop; change(() => { const { pal } = item().look || {}; if (pal) item().look = { pal }; else delete item().look; }); panel.scrollTop = y; return; }
  const fin = e.target.closest('[data-fin]')?.dataset.fin, pr = e.target.closest('[data-pair]'), to = e.target.closest('[data-to]'), keepAt = (fn) => { const y = panel.scrollTop; fn(); panel.scrollTop = y; };
  if (fin) { fins[state.slot] = fin; keepAt(drawPanel); return $('#finBody')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  const rw = e.target.closest('[data-refway]')?.dataset.refway, td = e.target.closest('[data-tdel]')?.dataset.tdel;
  if (rw) { refWays[state.slot] = rw; fins[state.slot] = 'ref'; return keepAt(drawPanel); }
  if (td) { picsOf(item())[td] = undefined; tpics[rootOf(item())] = Object.fromEntries(Object.entries(picsOf(item())).filter(([, v]) => v)); return keepAt(drawPanel); }
  if (e.target.id === 'traceGo') return runTrace();
  if (e.target.id === 'traceOff') return dropTrace();
  if (pr) { pair = Number(pr.dataset.pair); keepAt(drawPanel); return glowPair(); }
  if (to) return keepAt(() => change(() => palTo(to.dataset.to || null)));
  if (e.target.id === 'refOff') return change(() => { const { pal, ...rest } = item().look; item().look = rest; fins[state.slot] = 'ref'; });
  if (e.target.id === 'undodge') { change(() => undodge(item())); return toast('元の形に戻しました'); }
  if (e.target.id === 'recheck') return makeForm(true);
  if (e.target.id === 'unmake') return change(() => { const it = item(); it.asset = it.shape.own || it.shape.base; if (it.shape.own && !COLORED[it.shape.own]) { it.plain = true; it.tint = PLAIN; } it.stickers = []; delete it.mold; delete it.dodge; delete it.fit; delete it.tune; it.shape = { ...it.shape, made: '', rate: undefined, tune: undefined, fixed: undefined, fix: undefined, marks: undefined }; });
  if (tp) { const t = TEMPLATES.find((x) => x.id === tp.dataset.t); const sl = state.slot, it = COLORED[t.id] && withShape(Object.assign(makeItem(t.id, t.name, sl), { weapon: t.slots[sl] || undefined, step: 1, max: 1 }), sl); return put(t.id, t.name, sl, false, t.slots[sl], undefined, undefined, it); }
  if (pk) { state.pick = Number(pk.dataset.pick); refresh(); drawPanel(); return; }
  if (e.target.closest('#relay')) return startLay(item().stickers[state.pick].img, state.pick); if (e.target.closest('#laySnap')) { snapLay(); return drawPanel(); } if (e.target.closest('#layGo')) return putLay(); if (e.target.closest('#layEnd')) return endTool();
  if (act?.startsWith('st')) return change(() => {
    const l = item().stickers, i = state.pick;
    if (act === 'stFlip') l[i].flip = !l[i].flip;
    if (act === 'stDel') { l.splice(i, 1); state.pick = Math.max(0, i - 1); }
    if (act === 'stUp') { [l[i], l[i + 1]] = [l[i + 1], l[i]]; state.pick = i + 1; }
    if (act === 'stDown') { [l[i], l[i - 1]] = [l[i - 1], l[i]]; state.pick = i - 1; }
  });
  if (c) return change(() => { state.items[state.slot].tint = c.dataset.c; });
  if (act === 'mirror') { change(() => { const it = state.items[state.slot]; it.mirror = !it.mirror; }); if (item().dodge) redodge(item().dodge.gap); }
  if (act === 'flip') { const d = item().dodge; if (d) undodge(item()); await replace((it) => { it.flip = !it.flip; }); if (d) redodge(d.gap); }
  if (act === 'reset') { if (item().dodge) { remember(); undodge(item()); } if (item().flip) await replace((it) => { it.flip = false; }); change(() => { const it = state.items[state.slot]; Object.assign(it, { ...makeItem(it.asset, it.name, state.slot, it.plain), visible: it.visible, weapon: it.weapon, mold: it.mold, noHair: it.noHair, noHead: it.noHead, shape: it.shape, tint: it.tint, look: it.look, stickers: it.stickers, step: it.step, max: it.max, flip: false }); }); }
  if (act === 'del') { change(() => { delete state.items[state.slot]; }); toast('外しました。「元に戻す」で戻せます'); }
});

// ---------- 絵に合わせて形を変える ----------
const shapeError = (t) => { const m = sayIn(t, item()?.shape), el = $('#shErr'); if (el) { el.textContent = m; el.hidden = false; el.scrollIntoView({ block: 'nearest' }); } else toast(m); };
async function pickView(kind, file) {
  if (!file) return; const it = item(), box = $(`[data-view="${kind}"]`)?.closest('.vpic'); box?.classList.add('busy');
  await new Promise((r) => setTimeout(r, 30)); // 「読み込み中」を先に見せる
  try { const v = await newView(await addImage(file, 1024), it.shape.base, kind); change(() => { it.shape = { ...it.shape, views: { ...it.shape.views, [kind]: v } }; }); } catch (e) { box?.classList.remove('busy'); shapeError(e.message); }
}
// 参照画像（完成イメージ）：形の計算には使わない。見くらべと、色合わせに使う
async function pickGoal(file) {
  if (!file) return; const it = item(), box = $('#goalBox'); box?.classList.add('busy'); await new Promise((r) => setTimeout(r, 30));
  try { const img = await addImage(file, 1024); if (item() !== it) return; samePlace(() => change(() => { it.shape = { ...it.shape, ref: img }; })); } catch (e) { box?.classList.remove('busy'); shapeError(e.message); }
}
// 入った図の向きがちがうとき、2つの枠を入れ替える
async function swapViews(a, b) {
  const it = item(), old = it.shape.views, views = { ...old }; if (a === b) return;
  try { delete views[a]; views[b] = await newView(old[a].img, it.shape.base, b); if (old[b]) views[a] = await newView(old[b].img, it.shape.base, a); if (item() === it && it.shape.views === old) samePlace(() => change(() => { it.shape = { ...it.shape, views }; })); } catch (e) { samePlace(drawPanel); shapeError(e.message); }
}
// 向きや背景の消え方を直す小窓
function fixView(kind) {
  const it = item(), v = { ...it.shape.views[kind] }, { name, fix } = VIEWS.find((x) => x.id === kind);
  show(`${name}の画像を直す`, `<div class="fix"><div class="fixpic" id="fixPic"></div><div class="fixside"><p class="note">${speak(fix, it.shape.base)}市松模様の所は、消えた背景です。</p>
    <div class="links"><button class="btn small" data-f="90">90°回す</button><button class="btn small" data-f="180">上下を逆にする</button><button class="btn small" data-f="x">左右を逆にする</button></div>
    <label class="row"><span>かたむき</span><input type="range" id="fTurn" min="-20" max="20" step="0.5" value="0"><output>0°</output></label>
    <label class="row"><span>背景の消し具合</span><input type="range" id="fTol" min="5" max="120" step="1" value="${v.tol}"><output>${v.tol}</output></label><p class="warn" id="fErr" hidden></p></div></div>`, '<button class="btn" data-close>やめる</button><button class="btn main" id="fOk">これで決める</button>');
  let base = v.turn, t = 0;
  const draw = async () => { const n = ++t; try { const c = await viewCanvas(v, 520); if (n !== t) return; $('#fixPic').replaceChildren(c); $('#fErr').hidden = true; $('#fOk').disabled = false; } catch (e) { if (n !== t) return; $('#fErr').textContent = e.message; $('#fErr').hidden = false; $('#fOk').disabled = true; } };
  dlg.querySelector('.links').onclick = (e) => { const f = e.target.dataset.f; if (!f) return; if (f === 'x') v.flip = !v.flip; else { base = (base + Number(f)) % 360; v.turn = base + Number($('#fTurn').value); } draw(); };
  $('#fTurn').oninput = (e) => { e.target.nextElementSibling.textContent = `${e.target.value}°`; }; $('#fTurn').onchange = (e) => { v.turn = base + Number(e.target.value); draw(); };
  $('#fTol').oninput = (e) => { e.target.nextElementSibling.textContent = e.target.value; }; $('#fTol').onchange = (e) => { v.tol = Number(e.target.value); draw(); };
  $('#fOk').onclick = () => { dlg.close(); change(() => { it.shape = { ...it.shape, views: { ...it.shape.views, [kind]: v } }; }); };
  draw();
}
// 画像から作った服：「形はこれでいいですか？」→ はい → 元素騎士UGC用に処理して着せる
// 選んだ形と画像が離れすぎているとき：無理に直さず、別の形か、外部サービスをすすめる
const FAR = (why) => `<div class="warn" id="farBox"><b>選んだ形と、画像の形が、大きくちがいます。</b>${why?.length ? `（${why.join('・')}）` : ''}<br>直せる範囲をこえているので、きれいに仕上がらないことがあります。画像に近い形を選び直すか、外部サービスで作ってください。<div class="acts"><button class="btn small" id="farShape">別の形を選ぶ</button><button class="btn small" id="farService">外部サービスで作る</button></div></div>`;
function bindFar() { if (!$('#farShape')) return; $('#farShape').onclick = () => { if (item()?.shape?.own && !COLORED[item().shape.own]) return open.shared(); dlg.close(); choosing = picking = true; state.items[state.slot].step = 1; refresh(); drawPanel(); panel.scrollTop = 0; }; $('#farService').onclick = () => { dlg.close(); open.service(); }; }
const colored = (it) => { if (it.shape.own) { it.plain = false; it.tint = '#ffffff'; } }; // 無地の形に、画像の絵が付いた
// 作った形を、参照画像と並べて見せる。崩れた所は、囲んで直せる（check.js）
const isHandShape = (base) => !GEAR.has(base); // 武器は、+X が正面
const viewName = (swap) => (k) => VIEWS.find((v) => v.id === ((swap && { left: 'right', right: 'left' }[k]) || k)).name;
async function askForm(r, it, slot, key, worker, marks) { // 身体と足：「これでOK」→ 元素騎士UGC用に処理して着せる
  const skin = ({ bi, bw, cls, bare, positions, index, uvs }) => stand({ positions, index, bi, bw, cls, bare }, uvs);
  return openCheck({ $, dlg, show, worker, marks, goal: await goalPic(it, 1024), names: viewName(r.swap), solid: skin, from: [-0.35, 0.15, 1], head: `${r.why?.length ? FAR(r.why) : ''}${r.notes?.length ? `<p class="note">${r.notes.join('<br>')}</p>` : ''}`, rate: (rate, n) => rateBox(rate, n ? null : r.fix), no: () => toast('画像を直すか、別の形を選んで、もう一度作れます'), yes: async (d) => {
    show('元素騎士UGC用に処理します', `<ul class="steps"><li class="now">体に合わせて、一緒に動くようにする</li></ul><p class="note">自動で進みます。そのままお待ちください。</p>`, '');
    const mesh = await skin(d.mesh); await new Promise((ok) => setTimeout(ok, 700)); if (state.items[slot] !== it) return dlg.close();
    const id = await addMade({ mesh, image: d.image }); if (state.items[slot] !== it) return dlg.close(); posing = '';
    change(() => { it.asset = id; colored(it); it.stickers = []; delete it.fit; delete it.trace; it.tune = { from: id, hand: {}, kept: id, bare: mesh.bare.some((v) => v) }; it.shape = { ...it.shape, made: key, rate: d.rate, fix: d.marks.length ? null : r.fix, marks: d.marks }; it.step = 2; }); dlg.close(); drawPanel(); panel.scrollTop = 0; viewer?.focus(slot); toast('元素騎士UGC用の処理が終わりました');
  } }).then(bindFar);
}
// 武器・盾・帽子・肩・背中：「これでOK」で装着する
async function askGear(r, it, slot, key, worker, marks) {
  return openCheck({ $, dlg, show, worker, marks, goal: await goalPic(it, 1024), names: viewName(r.swap), from: slot === 'back' ? [0.35, 0.25, -1] : isHandShape(it.shape.base) ? [1, 0.12, 0.35] : it.shape.own && it.weapon === 'Shield' && !isBag(it) ? [0.47, 0.88, -0.2] : isBag(it) ? [0.97, -0.1, -0.22] : undefined, head: `${r.apart ? FAR() : ''}${r.notes?.length ? `<p class="note">${r.notes.join('<br>')}</p>` : ''}`, rate: (rate, n) => rateBox(rate, n ? null : r.fix), no: () => toast('画像を直すか、別の形を選んで、もう一度作れます'), yes: async (d) => {
    dlg.close(); const id = await (GEAR.has(it.shape.base) && !it.shape.own ? addFile : addMade)(d); // 盾と帽子は、読み込んだ3Dファイルと同じように部位へ置く
    if (state.items[slot] !== it) return; // 途中で外したり、別の形にしたとき
    change(() => { it.asset = id; colored(it); it.stickers = []; delete it.dodge; if (r.cut === 'face') it.noHair ??= true; it.shape = { ...it.shape, made: key, kept: r.kept, rate: d.rate, tune: r.tune, fixed: r.fixed, fix: d.marks.length ? null : r.fix, marks: d.marks }; if (it.mold) it.mold = { ...it.mold, cut: undefined, areas: undefined }; }); if (isMold(it.mold)) repaint(true); toast(`画像の形になりました（一致度：形 ${Math.round(d.rate.shape * 100)}%・色 ${Math.round(d.rate.color * 100)}%）`); viewer?.focus(slot);
  } }).then(bindFar);
}
// 画像から作った小物
const askLook = (r, worker, yes) => openCheck({ $, dlg, show, worker, raise: true, names: (k) => ({ front: '正面', back: '背面' })[k] || '横', rate: (rate, n) => rateBox(rate, n ? null : r.fix), no: () => toast('画像や厚みを直して、もう一度作れます'), yes: (d) => { dlg.close(); yes({ ...r, ...d }); } });
// 絵との一致度。作った形を、絵と同じ向きから写して見くらべた結果（score.js）
function rateBox({ shape, color, list }, fix) {
  const pc = (v) => `${Math.round(v * 100)}%`, say = shape >= 0.9 ? '形は、画像にとても近いです' : shape >= 0.75 ? '形は、だいたい画像に近いです' : '形に、画像とちがう所が多くあります';
  // 自動で直したとき：前の点と、まだちがう所
  const where = (x) => `${VIEWS.find((v) => v.id === x.id).name}の${['上', '中ほど', '下'][x.at]}（${x.kind === 'shape' ? '形' : '色'}）`, up = fix && (Math.round(shape * 100) > Math.round(fix.from.shape * 100) || Math.round(color * 100) > Math.round(fix.from.color * 100));
  const fixed = !fix ? '' : `<p class="note">${up ? `90%に届かなかったので、画像とちがう所を自動で直しました（直す前：形 ${pc(fix.from.shape)}・色 ${pc(fix.from.color)}）。` : '90%に届かなかったので、画像とちがう所を直してみましたが、これより良くなりませんでした。'}${fix.left.length ? `<br>まだちがう所：${fix.left.map(where).join('、')}` : ''}</p>`;
  return `<div class="rate"><p><b>画像との一致度</b>　形 <strong>${pc(shape)}</strong>　色 <strong>${pc(color)}</strong></p><p class="note">${say}。${shape < 0.75 ? '画像に近い形を選び直すと、良くなることがあります。' : ''}</p><p class="note">${list.map((x) => `${VIEWS.find((v) => v.id === x.id).name}：形 ${pc(x.shape)}${x.color === null ? '' : `・色 ${pc(x.color)}`}`).join('<br>')}<br>画像の無い向きは、くらべていません。${list.some((x) => x.color === null) ? '横は薄いので、形だけくらべています。' : ''}</p>${fixed}</div>`;
}
let making = false;
async function makeForm(again = false) { // again：前に囲んで直した所も、同じように直してから見せる
  if (making) return; making = true; const slot = state.slot, it = item(), key = JSON.stringify(it.shape.views), go = () => $(again ? '#recheck' : '#make'), b = go(), names = { shape: '形を変えています…', uv: '表面を切り開いています…', paint: '絵を貼っています…' };
  b.disabled = true; b.textContent = names.shape;
  let worker, fixing = null;
  try {
    const views = {}; for (const { id: k } of VIEWS) if (it.shape.views[k]) { const p = await viewPixels(it.shape.views[k]); views[k] = { width: p.width, height: p.height, data: p.data }; }
    let own = null; if (it.shape.own) { const { mesh: m } = await assetOf({ ...it, asset: it.shape.own, ...(isBag(it) ? { type: '' } : {}) }, slot), wear = isWear(slot) && await toRest(m, m); own = { positions: wear ? wear.positions : m.positions, index: m.index, slot, weapon: it.weapon === 'Gun' && !baseOf(m, it).tilt ? 'Staff' : heldAs(it), ...(wear ? { bi: m.bi, bw: m.bw, cls: limbsOf(m, slot) } : {}) }; }
    const r = await new Promise((ok, ng) => { worker = new Worker(new URL('./shape-worker.js', import.meta.url), { type: 'module' }); worker.onerror = (e) => { e.preventDefault(); ng(new Error('この端末では処理できませんでした。ブラウザを新しくしてください。')); }; worker.onmessage = ({ data: d }) => { if (d.error) ng(new Error(d.error)); else if (d.done) ok(d.done); else if (go()) { if (d.step === 'fix') fixing = d.fix; go().textContent = fixing ? `画像とちがう所を直しています…（${fixing.n}回目／今は 形${Math.round(fixing.shape * 100)}%・色${Math.round(fixing.color * 100)}%）` : names[d.step]; } }; worker.postMessage(own ? { own, views, base: it.shape.base } : { template: templateMesh(it.shape.base), views, base: it.shape.base }); });
    if (state.items[slot] !== it) return; drawPanel(); const w = worker; worker = null; await (isGarment(it.shape.base) ? askForm : askGear)(r, it, slot, key, w, again && it.shape.made === key ? it.shape.marks : []);
  } catch (e) { drawPanel(); shapeError(e.message); } finally { worker?.terminate(); making = false; }
}

// ---------- ブロックを選んで、形と絵を直す ----------
const DIR_NAME = { all: 'ぜんぶ', front: '正面', left: '左', right: '右', back: '背面', top: '上', bottom: '下' };
let baseMesh = null; // { asset, mesh } 直す前の形。asset は「素材・武器の種類・向き」の印
const baseKey = (it) => (it ? [it.asset, heldAs(it), !!it.flip].join('|') : '');
async function getBase() { const it = item(), asset = baseKey(it); if (baseMesh?.asset !== asset) { const { mesh } = await assetOf(it, state.slot); baseMesh = { asset, mesh }; } return baseMesh.mesh; }
const areaOf = (it) => (tool?.area && it?.mold?.areas?.find((a) => a.id === tool.area)) || null; // いま選んでいる、四点枠で囲んだ所
const partButtons = (it, now = '') => `<div class="parts">${zoneNames(kindOf(it)).map((n, i) => `<button class="part" data-part="${ZONES[i]}" aria-pressed="${now === ZONES[i]}">${n}</button>`).join('')}<button class="part wide" data-part="quad">四点枠で、好きな所を選ぶ</button></div>`;
function pickPart(p) {
  if (tool?.type !== 'mold') { startTool('mold'); if (tool?.type !== 'mold') return; $('#panel').scrollTop = 0; }
  if (p === 'quad') return startQuad(); Object.assign(tool, { zone: p, dir: 'all', area: 0 }); flash(); refresh(); drawPanel();
}
// 四点枠：4つの角を1つずつ動かして囲む。まん中の印で全体を動かす。枠の外や中は、そのまま装備を回せる
const quad = $('#quad');
function startQuad() { if (tool.mode === 'pic') tool.mode = 'shape'; tool.quad = null; tool.asking = true; drawTool(); const r = room(), s = Math.min(75, (r.y1 - r.y0) * 0.22), x = r.w / 2, y = (r.y0 + r.y1) / 2; putQuad([[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]]); }
function endQuad() { tool.asking = false; tool.quad = null; quad.hidden = true; drawTool(); }
function putQuad(pts) {
  const r = room(); tool.quad = pts.map(([x, y]) => [Math.min(Math.max(x, 10), r.w - 10), Math.min(Math.max(y, r.y0), r.y1)]); quad.hidden = false; $('polygon', quad).setAttribute('points', tool.quad.map((p) => p.join(',')).join(' '));
  const mid = [0, 1].map((k) => tool.quad.reduce((s, p) => s + p[k], 0) / 4); $$('i', quad).forEach((el) => { const p = el.dataset.q === 'all' ? mid : tool.quad[el.dataset.q]; el.style.left = `${p[0]}px`; el.style.top = `${p[1]}px`; });
}
let pull = null;
quad.onpointerdown = (e) => { const q = e.target.dataset.q; if (!q || !e.isPrimary || !tool?.quad) return; e.preventDefault(); e.target.setPointerCapture(e.pointerId); pull = { q, x: e.clientX, y: e.clientY, from: tool.quad.map((p) => [...p]) }; };
quad.onpointermove = (e) => {
  if (!pull || !e.isPrimary || !tool?.quad) return; let dx = e.clientX - pull.x, dy = e.clientY - pull.y; const r = room();
  if (pull.q === 'all') { const xs = pull.from.map((p) => p[0]), ys = pull.from.map((p) => p[1]); dx = Math.min(Math.max(dx, 10 - Math.min(...xs)), r.w - 10 - Math.max(...xs)); dy = Math.min(Math.max(dy, r.y0 - Math.min(...ys)), r.y1 - Math.max(...ys)); }
  putQuad(pull.from.map((p, i) => (pull.q === 'all' || Number(pull.q) === i ? [p[0] + dx, p[1] + dy] : p)));
};
quad.onpointerup = quad.onpointercancel = () => { pull = null; };
new ResizeObserver(() => { if (tool?.quad) putQuad(tool.quad); }).observe($('#stage'));
async function takeQuad() {
  const it = item(), slot = state.slot, W = $('#stage').clientWidth, H = $('#stage').clientHeight, lens = viewer.lens(slot, it), poly = tool.quad.map(([x, y]) => [((x / W) * 2 - 1) * lens.asp, 1 - (y / H) * 2]), base = await getBase(), now = (await finish(it, slot)).mesh; if (tool?.type !== 'mold' || !tool.quad || item() !== it) return;
  if ((it.mold?.areas?.length || 0) >= 12) return toast('囲んだ所は12か所までです。使わないものを消してください');
  const area = pickArea(base, now, lens, poly, tool.face); if (!area) return toast('枠の中に、動かせる所がありません。少し大きく囲んでください');
  change(() => { it.mold = { ...it.mold, areas: [...(it.mold?.areas || []), area] }; }); tool.area = area.id; tool.dir = 'all'; flash(); endQuad();
}
function lookNow() { // 選んでいるブロックに色を付ける
  const it = item(), m = baseMesh?.asset === baseKey(it) && baseMesh.mesh; if (!m) { getBase().then(() => { if (tool?.type === 'mold') refresh(); }); return { bare: tool.bare }; }
  if (tool.asking) return { bare: tool.bare }; const area = areaOf(it), pin = area && pinAt(m, kindOf(it), it.mold, area);
  if ((!area && tool.zone === 'all' && tool.dir === 'all') || (!tool.bare && !(tool.flash > performance.now()))) return { bare: tool.bare, pin }; // 絵つきのときは、選んだ直後だけ光らせる（絵の色が分からなくなるので）
  if (area) { const w = weights(area), k = tool.bare ? 1 : 0.75; return { bare: tool.bare, pin, glow: (v) => (k * w[v]) / 255 || 0 }; }
  const { inside } = molder(m, kindOf(it), { cut: it.mold?.cut }), P = m.positions, k = tool.bare ? 1 : 0.75; return { bare: tool.bare, glow: (v) => k * inside([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], tool.zone, tool.dir) };
}
function drawMoldBar() { bar.innerHTML = tool.asking ? `<p>角を動かして、直したい所を囲んでください</p><div><span class="seg"><button data-face="" aria-pressed="${!tool.face}">表と裏</button><button data-face="1" aria-pressed="${!!tool.face}">見える面だけ</button></span><button class="btn small main" data-take>選ぶ</button><button class="btn small" data-quit>やめる</button></div>` : `<p>直したい所を、押して選んでください</p><div><span class="seg"><button data-bare="1" aria-pressed="${tool.bare}">形だけ</button><button data-bare="" aria-pressed="${!tool.bare}">絵つき</button></span><button class="btn small main" data-end>終わる</button></div>`; }
async function pickBlock(f) { if (tool.asking) return; const it = item(), b = blockAt(await getBase(), kindOf(it), it.mold, f); if (tool?.type !== 'mold') return; Object.assign(tool, { area: 0, zone: b.zone, dir: tool.faces ? b.dir : 'all' }); flash(); refresh(); drawPanel(); }
// つまみの並び：[名前, 記号, 最小, 最大, きざみ, 表示する倍率, 単位]
const knobs = () => (areaOf(item()) ? [['角度', 'r', -90, 90, 1, 1, '°'], ['幅', 'w', 0.2, 3, 0.01, 100, '%'], ...(areaOf(item()).face ? [['出す・引く', 'o', -1.5, 2, 0.05, 10, '']] : [['厚み', 't', 0.2, 3, 0.01, 100, '%']]), ['長さ', 'l', 0.4, 2, 0.01, 100, '%'], ['ふくらみ', 'b', -0.8, 1.5, 0.01, 100, '%'], ['横にずらす', 'x', -2, 2, 0.05, 10, '']] : tool.mode === 'pic' ? [['大きさ', 'z', 0.3, 3, 0.01, 100, '%'], ['左右', 'x', -3, 3, 0.05, 10, ''], ['上下', 'y', -3, 3, 0.05, 10, ''], ['角度', 'r', -180, 180, 1, 1, '°']] : tool.dir === 'all' ? [['幅', 'w', 0.3, 2.5, 0.01, 100, '%'], ['厚み', 't', 0.3, 2.5, 0.01, 100, '%'], ['長さ', 'l', 0.4, 2, 0.01, 100, '%']] : [['出す・引く', 'o', -1.5, 2.5, 0.05, 10, ''], ['ふくらみ', 'b', -1.5, 2, 0.05, 10, '']]);
const spotKey = () => `${tool.zone}|${tool.dir}`;
function moldPanel() {
  const it = item(), names = zoneNames(kindOf(it)), p = $('#panel'), top = p.scrollTop, area = areaOf(it), areas = it.mold?.areas || [], now = area ? area.v : it.mold?.[tool.mode]?.[spotKey()] || {}, chip = (v, n, on, off, attr) => `<button class="chip" data-${attr}="${v}" aria-pressed="${on}" ${off ? 'disabled' : ''}>${n}</button>`;
  const cut = it.mold?.cut || (baseMesh?.asset === baseKey(it) ? molder(baseMesh.mesh, kindOf(it), {}).cut : null), row = ([n, k, lo, hi, st, f, u]) => { const v = now[k] ?? START[k]; return `<label class="row"><span>${n}</span><input type="range" data-m="${k}" min="${lo}" max="${hi}" step="${st}" value="${v}" data-f="${f}" data-u="${u}"></label>`; };
  const who = area ? `囲んだ所 ${areas.indexOf(area) + 1}${area.face ? '（見えた面だけ）' : ''}` : tool.zone === 'all' && tool.dir === 'all' ? '全体' : `${tool.zone === 'all' ? '全体' : names[ZONES.indexOf(tool.zone)]}${tool.dir === 'all' ? '' : `の${DIR_NAME[tool.dir]}`}`;
  p.innerHTML = `<div class="moldtop"><h2>${who}</h2><span class="seg"><button data-mode="shape" aria-pressed="${tool.mode === 'shape'}">形を直す</button>${it.shape && !it.shape.own && !area ? `<button data-mode="pic" aria-pressed="${tool.mode === 'pic'}">絵を直す</button>` : ''}</span></div>
    ${partButtons(it, area ? '' : tool.zone)}
    <div class="chips">${chip('all', '全体', !area && tool.zone === 'all', false, 'zone')}${areas.map((a, i) => chip(a.id, `囲んだ所 ${i + 1}`, a === area, false, 'area')).join('')}</div>
    ${area ? '' : `<details class="more ask faces"${tool.faces ? ' open' : ''}><summary>面を選んで直す（正面・左・右など）</summary><div class="chips">${['all', ...DIRS].map((d) => chip(d, DIR_NAME[d], tool.dir === d, d !== 'all' && !canPick(tool.zone, d), 'dir')).join('')}</div></details>`}
    ${knobs().map(row).join('')}
    ${area ? `<div class="chips"><b class="long">回し方</b>${[['', '枠ごと回す'], ['root', '付け根から傾ける'], ['fold', 'まん中で曲げる']].map(([v, n]) => chip(v, n, (area.how || '') === v, false, 'how')).join('')}</div>` : ''}
    ${tool.mode === 'pic' ? `<label class="tick"><input type="checkbox" id="fitPic" ${now.fit ? 'checked' : ''}>絵も、形に合わせてのばす</label>` : ''}
    <div class="acts"><button class="btn small" data-undo1>この場所だけ元に戻す</button>${area ? '<button class="btn small" data-droparea>この囲みを消す</button>' : ''}<button class="btn small" data-undoall>${it.shape && !it.shape.own ? '形と絵を' : '形を'}全部元に戻す</button></div>
    ${cut && !area ? `<details class="more ask cuts"${tool.cuts ? ' open' : ''}><summary>場所の境目を直す</summary>${[[0, names[0], names[1]], [1, names[1], names[2]]].map(([i, a, b]) => `<label class="row"><span>${a}と${b}</span><input type="range" data-m="cut${i}" min="-6" max="12" step="0.05" value="${cut[i]}"><output></output></label>`).join('')}</details>` : ''}
    <h3>公式規格</h3><ul class="spec" id="spec"></ul>`;
  $('.faces', p)?.addEventListener('toggle', (e) => { if (!tool || e.target.open === !!tool.faces) return; tool.faces = e.target.open; if (!tool.faces && tool.dir !== 'all') { tool.dir = 'all'; flash(); refresh(); drawPanel(); } });
  p.scrollTop = top; if (!cut) getBase().then(() => { if (tool?.type === 'mold') moldPanel(); }); drawSpec();
}
function moldSet(k, v, el) { // つまみを動かした
  const it = item(), old = it.mold || {};
  if (k.startsWith('cut')) { const cut = [...(old.cut || molder(baseMesh.mesh, kindOf(it), {}).cut)], i = Number(k[3]); cut[i] = i ? Math.min(v, cut[0] - 0.3) : Math.max(v, cut[1] + 0.3); it.mold = { ...old, cut }; tool.cuts = true; } else {
    const area = areaOf(it); it.mold = area ? { ...old, areas: old.areas.map((a) => (a === area ? { ...a, v: { ...a.v, [k]: v } } : a)) } : { ...old, [tool.mode]: { ...old[tool.mode], [spotKey()]: { ...old[tool.mode]?.[spotKey()], [k]: v } } }; el.value = v;
  }
  later(); clearTimeout(specWait); specWait = setTimeout(drawSpec, 120); repaint();
}
let specWait = 0;
function moldClick(e) {
  const d = e.target.dataset, it = item(), without = (part) => { const o = { ...it.mold?.[part] }; delete o[spotKey()]; return o; };
  const area = areaOf(it); if (d.area) { tool.area = Number(d.area); tool.mode = 'shape'; tool.dir = 'all'; flash(); refresh(); return drawPanel(); }
  if (area && 'how' in d) { change(() => { it.mold = { ...it.mold, areas: it.mold.areas.map((a) => (a === area ? { ...a, how: d.how } : a)) }; }); return repaint(true); }
  if (area && 'undo1' in d) { change(() => { it.mold = { ...it.mold, areas: it.mold.areas.map((a) => (a === area ? { ...a, v: {} } : a)) }; }); return repaint(true); }
  if (area && 'droparea' in d) { change(() => { it.mold = { ...it.mold, areas: it.mold.areas.filter((a) => a !== area) }; tool.area = 0; }); return repaint(true); }
  if (d.zone) { tool.area = 0; tool.zone = d.zone; if (tool.dir !== 'all' && !canPick(tool.zone, tool.dir)) tool.dir = 'all'; } else if (d.dir) { tool.dir = d.dir; if (WAY[d.dir]) viewer.turn(WAY[d.dir]); } else if (d.mode) { tool.mode = d.mode; if (d.mode === 'pic') tool.bare = false; drawMoldBar(); } else if ('undo1' in d) { change(() => { it.mold = { ...it.mold, [tool.mode]: without(tool.mode) }; }); return repaint(true); } else if ('undoall' in d) { change(() => { it.mold = { cut: it.mold?.cut }; }); return repaint(true); } else if (e.target.id === 'fitPic') { const fit = e.target.checked ? 1 : 0; change(() => { it.mold = { ...it.mold, pic: { ...it.mold?.pic, [spotKey()]: { ...it.mold?.pic?.[spotKey()], fit } } }; }); return repaint(true); } else return undefined;
  flash(); refresh(); return drawPanel();
}
let flashT = 0;
function flash() { tool.flash = performance.now() + 900; clearTimeout(flashT); flashT = setTimeout(() => { if (tool?.type === 'mold' && !tool.bare) refresh(); }, 920); }
const WAY = { front: 'front', left: 'left', right: 'right', back: 'back', top: 'top', bottom: 'under' };
// 形を変えたあと、元の絵から塗り直す（裏側で動かす）。最後の1回は、素材として残す
let painter = null, paintWant = null, painting = false, paintTurn = 0;
function dropPaint() { paintTurn += 1; paintWant = null; for (const it of Object.values(state.items)) setLive(it.asset, null); }
function repaint(final = false) { const it = item(); if (final) viewer?.refit(); if (!it?.shape?.made || it.shape.own || areaOf(it)) { if (final && it) refresh(); return; } paintWant = { slot: state.slot, it, final: final || !!paintWant?.final }; if (!painting) paintLoop(); }
async function openPainter(it) {
  const { mesh } = await loadAsset(it.asset), key = `${it.shape.base}|${it.shape.made}`; if (painter?.key === key && painter.pos === mesh.positions) return painter; painter?.worker.terminate(); painter = null;
  const views = {}, from = JSON.parse(it.shape.made); for (const { id: k } of VIEWS) if (from[k]) { const p = await viewPixels(from[k]); views[k] = { width: p.width, height: p.height, data: p.data }; }
  const worker = new Worker(new URL('./shape-worker.js', import.meta.url), { type: 'module' }), ask = (msg) => new Promise((ok, ng) => { worker.onerror = (e) => { e.preventDefault(); ng(new Error('この端末では処理できませんでした。')); }; worker.onmessage = ({ data: d }) => (d.error ? ng(new Error('絵を貼り直せませんでした。')) : ok(d)); worker.postMessage(msg); });
  await ask({ template: templateMesh(it.shape.base), from: it.shape.kept ?? ['btrident', 'bdrape', 'blance'].includes(it.shape.base) ? it.shape.base : '', tune: it.shape.tune, fixed: it.shape.fixed, marks: it.shape.marks || [], views, redo: { positions: mesh.positions, index: mesh.index, uvs: mesh.uvs } }); painter = { key, pos: mesh.positions, worker, ask }; return painter;
}
async function paintLoop() {
  painting = true;
  try {
    while (paintWant) {
      const { slot, it, final } = paintWant, turn = paintTurn, asset = it.asset, mold = JSON.stringify(it.mold || {}); paintWant = null;
      const p = await openPainter(it), { painted } = await p.ask({ mold: JSON.parse(mold), base: it.shape.base }); if (turn !== paintTurn || state.items[slot] !== it || it.asset !== asset) continue;
      if (final && JSON.stringify(it.mold || {}) === mold) { const id = await addSkin(asset, painted); if (turn !== paintTurn || state.items[slot] !== it || it.asset !== asset || JSON.stringify(it.mold || {}) !== mold) { if (turn === paintTurn && !paintWant) paintWant = { slot, it, final: true }; continue; } const same = baseMesh?.asset === baseKey(it); setLive(asset, null); it.asset = id; if (same) baseMesh = { asset: baseKey(it), mesh: baseMesh.mesh }; } else { setLive(asset, painted); if (final) paintWant ||= { slot, it, final }; }
      refresh();
    }
  } catch (e) { painter?.worker.terminate(); painter = null; toast(e.message); } finally { painting = false; }
}

// ---------- 四角で選んで直す・消しゴム ----------
let tool = null; // { type: 'mold' ブロックで直す | 'box' 四角で選ぶ | 'fit' 入れた画像を合わせる | 'rub' 消しゴム | 'lay' 画像を重ねて合わせる, on: 消せる状態か, size: 消しゴムの太さ, box: 四角 [左, 上, 幅, 高さ]（px） }
const ink = $('#ink'), bar = $('#mode'), frame = $('#frame');
function startTool(type) {
  if (!viewer) return toast('3D表示が使えないため、この道具は使えません');
  const it = item(); if (!it.visible) { it.visible = true; refresh(); drawSlots(); }
  tool = { type, on: true, zone: 'a', dir: 'all', mode: 'shape', bare: type === 'mold' && !!it.shape, size: matchMedia('(pointer: coarse)').matches ? 0.07 : 0.05 }; drawTool(); $('#stage').scrollIntoView({ block: 'nearest' });
}
function endTool(stay) { const was = tool?.type; tool = null; if (was === 'acc' && stay !== true) acc.close(); $('#stage').classList.remove('linking', 'aiming'); quad.hidden = true; frame.classList.remove('lay'); frame.style.transform = ''; if (was === 'mold' || was === 'lay') refresh(); bar.hidden = ink.hidden = frame.hidden = true; $('#ways').hidden = true; $('#stage').classList.remove('tooling', 'molding', 'asking'); viewer?.hold(false); viewer?.solo(null); drawPanel(); }
function drawTool() {
  const t = tool.type, rubs = t === 'rub'; bar.hidden = $('#ways').hidden = false; $('#stage').classList.add('tooling'); $('#stage').classList.toggle('molding', tool.type === 'mold'); $('#stage').classList.toggle('asking', !!tool.asking); ink.hidden = !(rubs && tool.on); frame.hidden = t !== 'box' && t !== 'lay'; frame.classList.toggle('lay', t === 'lay'); if (t !== 'lay') frame.style.transform = ''; frame.classList.toggle('through', t === 'lay' && !tool.on); viewer.hold(rubs && tool.on); if (t === 'mold') { drawMoldBar(); viewer.solo(state.slot, bar.offsetHeight + 8); refresh(); drawPanel(); return; }
  if (t === 'acc') { bar.innerHTML = `<p>${acc.stageBar()}</p>`; $('#stage').classList.add('linking'); $('#stage').classList.toggle('aiming', acc.aiming); viewer.solo(state.slot, bar.offsetHeight + 8); return; }
  if (t === 'lay') { bar.innerHTML = `<p>${tool.on ? '画像を動かして、装備に合わせてください' : '装備を回して、貼りたい面を見せてください'}</p><div><span class="seg"><button data-on="1" aria-pressed="${tool.on}">画像を動かす</button><button data-on="" aria-pressed="${!tool.on}">装備を回す</button></span></div>`; viewer.solo(state.slot, bar.offsetHeight + 8); return; }
  const say = t === 'box' ? '直したい所を押して大きくし、四角を合わせてください' : t === 'fit' ? '入れました。大きさや位置は、下のメニューで直せます' : tool.on ? 'はみ出した所を、なぞって消してください' : '回して向きを変えます。押した所は大きく映ります';
  bar.innerHTML = `<p>${say}</p><div>${t === 'box' ? '<button class="btn small main" data-pick>画像を選ぶ</button><button class="btn small" data-end>やめる</button>' : t === 'fit' ? '<button class="btn small" data-go="rub">はみ出しを消す</button><button class="btn small main" data-end>終わる</button>' : `<span class="seg"><button data-on="1" aria-pressed="${tool.on}">消す</button><button data-on="" aria-pressed="${!tool.on}">回す</button></span><label class="brush">太さ<input type="range" id="brush" data-f="100" min="0.015" max="0.15" step="0.005" value="${tool.size}"></label><button class="btn small main" data-end>終わる</button>`}</div>`;
  viewer.solo(state.slot, bar.offsetHeight + 8); ink.width = ink.clientWidth; ink.height = ink.clientHeight; if (t === 'box' && !tool.box) centerBox(); if (rubs && !eraser?.fits(item())) readyEraser(); else if (!rubs) eraser = null;
}

// 四角：中を動かすと移動、角を引くと大きさ。四角の外は、そのまま装備を回せる
const LEAST = 48; // いちばん小さい四角
const room = () => { const h = $('#stage'); return { w: h.clientWidth, y0: bar.offsetHeight + 12, y1: h.clientHeight - 58 }; }; // 上の帯と下のボタンを除いた、使える所
function putBox([x, y, w, h]) { const r = room(); w = Math.min(Math.max(w, LEAST), r.w - 16); h = Math.min(Math.max(h, LEAST), r.y1 - r.y0); x = Math.min(Math.max(x, 8), r.w - 8 - w); y = Math.min(Math.max(y, r.y0), r.y1 - h); tool.box = [x, y, w, h]; Object.assign(frame.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); }
function centerBox() { const r = room(), [, , w, h] = tool.box || [0, 0, ...Array(2).fill(Math.min(150, (r.y1 - r.y0) * 0.42))]; putBox([(r.w - w) / 2, (r.y0 + r.y1 - h) / 2, w, h]); }
new ResizeObserver(() => { if (tool?.type === 'lay') { if (tool.moved) resizeLay(); else if (tool.img) requestAnimationFrame(() => { if (tool?.type === 'lay' && !tool.moved) snapLay(); }); } else if (tool?.box) putBox(tool.box); }).observe($('#stage'));
let grab = null;
frame.onpointerdown = (e) => { if (!e.isPrimary || !tool) return; e.preventDefault(); frame.setPointerCapture(e.pointerId); grab = { c: e.target.dataset.c || '', x: e.clientX, y: e.clientY, box: [...tool.box], moved: false }; };
frame.onpointermove = (e) => {
  if (grab && e.isPrimary && tool?.type === 'lay') return dragLay(e);
  if (!grab || !e.isPrimary) return; const dx = e.clientX - grab.x, dy = e.clientY - grab.y, { c } = grab; let [x, y, w, h] = grab.box; if (!grab.moved && Math.hypot(dx, dy) < 6) return; grab.moved = true;
  if (!c) return putBox([x + dx, y + dy, w, h]);
  const r = room(), x1 = x + w, y1 = y + h; // 引いていない側の角は動かさない
  if (c[1] === 'l') { x = Math.max(8, Math.min(x + dx, x1 - LEAST)); w = x1 - x; } else w = Math.min(Math.max(LEAST, w + dx), r.w - 8 - x);
  if (c[0] === 't') { y = Math.max(r.y0, Math.min(y + dy, y1 - LEAST)); h = y1 - y; } else h = Math.min(Math.max(LEAST, h + dy), r.y1 - y);
  putBox([x, y, w, h]);
};
frame.onpointerup = (e) => { const g = grab; grab = null; if (tool?.type === 'lay' && g?.moved) drawPanel(); if (!g || g.moved || g.c || tool?.type !== 'box') return; const r = $('#stage').getBoundingClientRect(), h = viewer.touch((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, state.slot); if (h) zoomTo(h); }; // 動かさずに離したら、押した所を大きく映す
frame.onpointercancel = () => { grab = null; };
function zoomTo(h) { viewer.closer(h); if (tool.type === 'box') centerBox(); }
// ---- 画像を装備の上に透かして重ね、位置・大きさ・角度を手で合わせてから貼る ----
const layImg = $('#layImg');
async function startLay(img, edit = -1) {
  const pic = await imageOf(img); if (!pic) return toast('この画像が、端末に残っていません。選び直してください');
  startTool('lay'); if (tool?.type !== 'lay') return; const it = item(), old = it.stickers?.[edit], W = $('#stage').clientWidth, H = $('#stage').clientHeight, l = old?.lay;
  Object.assign(tool, { img, edit, ratio: pic.width / pic.height, angle: 0, flip: !!l && !!old.flip, moved: false, small: edit < 0 && !!it.stickers?.length }); layImg.width = pic.width; layImg.height = pic.height; layImg.getContext('2d').drawImage(pic, 0, 0); layImg.style.transform = tool.flip ? 'scaleX(-1)' : '';
  if (it.asset === 'wagasa' || it.type === '傘') viewer.face(state.slot, it, canopyDir((await finish(it, state.slot)).mesh));
  if (tool?.type !== 'lay') return; snapLay();
  if (l) { viewer.pose(l.pose); tool.angle = -old.angle; tool.moved = true; const w = l.w * H, h = w / tool.ratio; layBox([W / 2 + l.x * H - w / 2, H / 2 + l.y * H - h / 2, w, h]); }
  refresh(); drawPanel(); $('#panel').scrollTop = 0;
}
// 装備が見えている範囲に、画像を重ねる（最初の置き場所。2枚目からは小さく置く）
function snapLay() { const b = viewer.bounds(state.slot) || [100, 100, 100, 100], k = tool.small ? 0.35 : 1, w = Math.max(b[2], b[3] * tool.ratio) * k; tool.long0 = w / k; tool.angle = 0; layBox([b[0] + b[2] / 2 - w / 2, b[1] + b[3] / 2 - w / tool.ratio / 2, w, w / tool.ratio]); }
function layBox([x, y, w, h]) { const W = $('#stage').clientWidth, H = $('#stage').clientHeight, cx = Math.min(Math.max(x + w / 2, 10), W - 10), cy = Math.min(Math.max(y + h / 2, 10), H - 10); tool.box = [cx - w / 2, cy - h / 2, w, h]; tool.view = [W, H]; Object.assign(frame.style, { left: `${cx - w / 2}px`, top: `${cy - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${tool.angle}deg)` }); }
function sizeLay(w) { const [x, y, w0, h0] = tool.box, n = Math.min(Math.max(w, 24), tool.long0 * 4), h = n / tool.ratio; tool.moved = true; layBox([x + w0 / 2 - n / 2, y + h0 / 2 - h / 2, n, h]); }
function resizeLay() { if (!tool.box || !tool.view) return; const [W, H] = tool.view, w = $('#stage').clientWidth, h = $('#stage').clientHeight; if (w === W && h === H) return; const k = h / H, [x, y, a, b] = tool.box; tool.long0 *= k; layBox([w / 2 + (x + a / 2 - W / 2) * k - (a * k) / 2, h / 2 + (y + b / 2 - H / 2) * k - (b * k) / 2, a * k, b * k]); }
function dragLay(e) {
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y, [x, y, w, h] = grab.box; if (!grab.moved && Math.hypot(dx, dy) < 4) return; grab.moved = tool.moved = true;
  if (!grab.c) return layBox([x + dx, y + dy, w, h]);
  const r = $('#stage').getBoundingClientRect(), cx = r.left + x + w / 2, cy = r.top + y + h / 2; tool.box = grab.box; sizeLay(w * (Math.hypot(e.clientX - cx, e.clientY - cy) / (Math.hypot(grab.x - cx, grab.y - cy) || 1))); // 角は、まん中を動かさずに大きさを変える
}
function layPanel() {
  const k = tool.box ? tool.box[2] / tool.long0 : 1, a = tool.angle || 0;
  $('#panel').innerHTML = `<h2>画像の位置と大きさ</h2><p class="note">画像を引くと動き、角の丸を引くと大きさが変わります。別の面に貼るときは「装備を回す」か、下の「上」「背面」などで向きを変えます。</p>
    <label class="row"><span>大きさ</span><input type="range" data-lay="size" min="0.05" max="2.5" step="0.01" value="${k}"><output>${pct(k)}</output></label>
    <label class="row"><span>角度</span><input type="range" data-lay="angle" min="-180" max="180" step="1" value="${a}"><output>${fmt.r(a)}</output></label>
    <div class="acts" style="margin-top:8px"><button class="btn small" id="laySnap">装備の大きさにそろえる</button><button class="btn small" id="layEnd">やめる</button></div>
    <div class="next"><button class="btn main" id="layGo">ここに貼る</button></div>`;
}
function putLay() {
  const it = item(), [x, y, w, h] = tool.box, W = $('#stage').clientWidth, H = $('#stage').clientHeight, cx = x + w / 2, cy = y + h / 2, t = (tool.angle * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), at = (u, v) => [cx + u * w * cs - v * h * sn, cy + u * w * sn + v * h * cs];
  let on = false; for (let i = 0; i < 15 && !on; i += 1) for (let j = 0; j < 15 && !on; j += 1) { const [a, b] = at((i + 0.5) / 15 - 0.5, (j + 0.5) / 15 - 0.5); on = a > 0 && b > 0 && a < W && b < H && !!viewer.touch(a / W, b / H, state.slot); }
  if (!on) return toast('画像を、装備の上に重ねてください');
  const lens = viewer.lens(state.slot, it), poly = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => at(u, v)).map(([a, b]) => [Number((((a / W) * 2 - 1) * lens.asp).toFixed(4)), Number((1 - (b / H) * 2).toFixed(4))]);
  // 囲んだ範囲に対する割合に直す（傾けたときは、囲む範囲が画像より広くなるため）
  const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys), full = Math.max(bw, bh * tool.ratio), size = ((w / H) * 2) / full, { img, edit, flip } = tool;
  const st = { img, lens, poly, size, angle: -tool.angle, dx: 0, dy: 0, flip, lay: { pose: viewer.pose(), x: (cx - W / 2) / H, y: (cy - H / 2) / H, w: w / H }, ...freezeMold(it) };
  endTool(); change(() => { const l = [...(it.stickers || [])]; if (edit >= 0) l[edit] = st; else l.push(st); it.stickers = l; state.pick = edit >= 0 ? edit : l.length - 1; }); toast('貼りました');
}
function pickForBox() {
  const [x, y, w, h] = tool.box, W = $('#stage').clientWidth, H = $('#stage').clientHeight; let on = false;
  for (let i = 0; i < 9 && !on; i += 1) for (let j = 0; j < 9 && !on; j += 1) on = !!viewer.touch((x + (w * (i + 0.5)) / 9) / W, (y + (h * (j + 0.5)) / 9) / H, state.slot);
  if (!on) return toast('四角を、装備の上に合わせてください'); $('#boxImg').value = ''; $('#boxImg').click();
}
$('#boxImg').onchange = async (e) => {
  const f = e.target.files[0]; if (!f || tool?.type !== 'box') return; let img; try { img = await addImage(f, 768); } catch (x) { return toast(x.message); } if (tool?.type !== 'box') return;
  const it = item(), lens = viewer.lens(state.slot, it), [x, y, w, h] = tool.box, W = $('#stage').clientWidth, H = $('#stage').clientHeight, poly = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => [Number((((a / W) * 2 - 1) * lens.asp).toFixed(4)), Number((1 - (b / H) * 2).toFixed(4))]);
  change(() => { it.stickers = [...(it.stickers || []), { img, lens, poly, size: 1, angle: 0, dx: 0, dy: 0, flip: false, ...freezeMold(it) }]; state.pick = it.stickers.length - 1; }); tool = { type: 'fit', on: false }; drawTool(); $('#panel [data-s=size]')?.scrollIntoView({ block: 'center' }); // 大きさのつまみが見える所まで送る
};

$('#ways').onclick = (e) => { const b = e.target.closest('[data-way]'); if (b) { viewer.turn(b.dataset.way); if (acc.on) acc.way(b.dataset.way); if (tool?.type === 'lay' && !tool.moved) { snapLay(); drawPanel(); } ink.width = ink.clientWidth; } };
bar.onclick = (e) => { if (tool?.asking) { const f = e.target.closest('[data-face]'); if (f) { tool.face = !!f.dataset.face; drawMoldBar(); } if (e.target.closest('[data-take]')) takeQuad(); if (e.target.closest('[data-quit]')) endQuad(); return; } const look = e.target.closest('[data-bare]'); if (look) { tool.bare = !!look.dataset.bare; drawMoldBar(); return refresh(); } const b = e.target.closest('[data-on]'); if (b) { tool.on = !!b.dataset.on; drawTool(); } if (e.target.closest('[data-pick]')) pickForBox(); if (e.target.closest('[data-go]')) startTool('rub'); if (e.target.closest('[data-end]')) endTool(); };
bar.oninput = (e) => { if (e.target.id === 'brush') tool.size = Number(e.target.value); };
// 消しゴム：指の動きの間も埋めて、なぞった所をその場で消す
let line = null; // { x, y: 前の場所, layer: 消している画像の番号, dabs: 新しく消した点 }
let eraser = null, opening = 0;
const spot = (e) => { const r = ink.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
async function readyEraser() { const id = ++opening; eraser = null; const e = await openEraser(item(), state.slot); if (id !== opening || tool?.type !== 'rub') return; eraser = e; if (line) { const w = line.wait; line.wait = []; w.forEach(dab); flush(); } }
function ring(p) { // 押して消している間は赤、離しているときは白
  const can = !!line; const c = ink.getContext('2d'), w = ink.width, h = ink.height; c.clearRect(0, 0, w, h); if (!p) return; c.beginPath(); c.arc(p[0] * w, p[1] * h, tool.size * h, 0, 7); c.fillStyle = can ? 'rgba(255,48,48,.2)' : 'rgba(255,255,255,.12)'; c.fill(); if (can) { c.strokeStyle = '#ffffff'; c.lineWidth = 6; c.stroke(); } c.strokeStyle = can ? '#ff2a2a' : '#ffffff'; c.lineWidth = can ? 4 : 2; c.stroke(); }
ink.onpointerdown = (e) => { if (!e.isPrimary || tool?.type !== 'rub') return; ink.setPointerCapture(e.pointerId); const p = spot(e); line = { mouse: e.pointerType === 'mouse', at: p, layer: -1, dabs: [], wait: [], near: null }; rub(p); ring(p); flush(); };
ink.onpointermove = (e) => {
  if (!e.isPrimary || tool?.type !== 'rub') return; ring(spot(e)); if (!line) return;
  const list = e.getCoalescedEvents?.() || [], asp = ink.width / ink.height;
  for (const q of list.length ? list : [e]) { const b = spot(q), a = line.at, n = Math.min(60, Math.ceil(Math.hypot((b[0] - a[0]) * asp, b[1] - a[1]) / (tool.size * 0.45))); if (!n) continue; for (let k = 1; k <= n; k += 1) rub([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); line.at = b; }
  flush();
};
ink.onpointerup = ink.onpointercancel = (e) => { if (!e.isPrimary || !line) return; const l = line; if (!eraser && l.wait.length) return readyEraser().then(() => endStroke(l)); endStroke(l); };
// 丸の中にある、装備の点。まん中が装備から外れていても、丸の中に装備があれば拾う
function under([x, y]) {
  const at = (px, py, k) => viewer.touch(px, py, state.slot, tool.size * k), h = at(x, y, 1); if (h) return [h]; const asp = ink.width / ink.height;
  for (const [d, k] of [[0.4, 0.65], [0.75, 0.35]]) { const list = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(x + (Math.cos(i * 0.785) * tool.size * d) / asp, y + Math.sin(i * 0.785) * tool.size * d, k)).filter(Boolean); if (list.length) return list; }
  return [];
}
function rub(p) { for (const h of under(p)) if (eraser) dab(h); else line.wait.push(h); }
function dab(h) {
  const size = h.r / item().s; if (line.layer < 0) line.layer = eraser.top(h, size); if (line.layer < 0) return; // 足した画像に触れるまで待つ
  const e = eraser.ball(line.layer, h, size);
  const old = item().stickers[line.layer].erase?.length || 0; if (old + line.dabs.length >= 3000) { if (!line.full) toast('これ以上は消せません。画像を入れ直してください'); line.full = true; return; }
  if (eraser.rub(line.layer, e)) line.dabs.push(e); // 実際に消えた点だけを残す
}
let shown = 0;
function flush() { if (!shown) shown = requestAnimationFrame(() => { shown = 0; if (!eraser) return; eraser.show(); viewer.repaint(state.slot, eraser.canvas); }); }
function endStroke(l) {
  line = null; ring(l.mouse ? l.at : null); if (!l.dabs.length || !eraser) return; remember(); const it = item(), st = it.stickers[l.layer], moved = state.pick !== l.layer; if (!st.lens && !st.erase?.length) Object.assign(st, eraser.frozen); st.erase = [...(st.erase || []), ...l.dabs]; state.pick = l.layer; eraser.show(); eraser.keep(it); refresh(); if (moved) drawPanel(); if (it.stickers.length > 1) readyEraser();
}

// ---------- 画像を貼る ----------
async function stick(file) {
  if (!file) return;
  let img; try { img = await addImage(file, 768, true); } catch (e) { return toast(e.message); }
  if (item()) startLay(img);
}
// タップした場所へ。画面で見て、まっすぐ立つ向きにする
async function aim(st, at, it, slot) {
  const { mesh } = await finish(it, slot); let right = unbakeDir(it, at.right);
  if (it.mirror) right = right.map((x) => -x); // 左右反転した装備では、画像も反転して見えるので合わせる
  Object.assign(st, { f: at.f, b: at.b, angle: 0, flip: !!it.mirror }); st.base = baseAngle(mesh, st, right);
}
async function onTap(slot, at) {
  const it = item();
  if (tool?.type === 'mold') { if (slot === state.slot) { if (tool.asking) zoomTo(at); else pickBlock(at.f); } return; }
  if (acc.on) return acc.tap(slot, at);
  if (tool) { if (slot === state.slot) zoomTo(at); return; }
  if (slot !== state.slot || stepOf(it) !== 3 || !it?.stickers?.[state.pick] || it.stickers[state.pick].lens) return;
  const st = it.stickers[state.pick], next = { ...st }; await aim(next, at, it, slot); next.angle = st.angle; next.flip = st.flip; delete next.erase; delete next.mold;
  change(() => { it.stickers[state.pick] = next; });
}

function put(asset, name, slot, plain, weapon, kind, type, whole) {
  acc.close(); if (tool) endTool();
  choosing = picking = false;
  change(() => { state.items[slot] = makeItem(asset, name, slot, plain); if (weapon) hold(state.items[slot], weapon); if (GEAR_TYPE[asset]) state.items[slot].type = GEAR_TYPE[asset]; if (kind !== undefined) Object.assign(state.items[slot], { kind, type, tint: PLAIN }); if (whole) state.items[slot] = whole; state.slot = slot; state.pick = 0; });
  dlg.close(); $('#panel').scrollTop = 0; viewer?.focus(slot); toast(`${slotOf(slot).name}に装着しました`);
}

// ---------- 小窓 ----------
function drawPics(root) { $$('[data-pic]', root).forEach(async (el) => { try { const img = new Image(); img.alt = ''; img.src = await thumbnail(el.dataset.pic); el.replaceChildren(img); } catch { el.textContent = '画像なし'; } }); }
function show(title, body, foot = '') {
  done = null;
  if (tool && tool.type !== 'box' && tool.type !== 'acc') endTool();
  dlg.innerHTML = `<div class="dlg-head"><h2 id="dlgTitle">${title}</h2><button class="x" data-close aria-label="閉じる">×</button></div><div class="dlg-body">${body}</div>${foot ? `<div class="dlg-foot">${foot}</div>` : ''}`;
  if (!dlg.open) dlg.showModal();
  drawPics(dlg);
}
// 書き出しが終わって小窓を閉じたら、書き出した装備を外して「形を選ぶ」に戻す
function clearDone() {
  if (!done) return; const ids = done; done = null; acc.close(); if (tool) endTool(); choosing = picking = false;
  change(() => { for (const id of ids) delete state.items[id]; delete state.draft; delete state.folder; state.slot = ids[0]; state.pick = 0; });
  $('#panel').scrollTop = 0; viewer?.home(); toast('次の装備を作れます。書き出したものを直すときは「保存・開く」から開けます');
}
dlg.addEventListener('close', clearDone);
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

let sharedNow = null; // 共有ライブラリの一覧。続けて開くときは、読み込み直さない
const open = {
  file(problem = '') {
    const s = acc.picking ? { id: '', name: 'アクセサリー' } : slotOf(state.slot);
    show(`${s.name}：3Dファイルを読み込む`, `${s.weapons ? `<label class="row" style="grid-template-columns:5.4em minmax(0,1fr)"><span>武器の種類</span><select id="kind">${[...s.weapons, ...(s.more || [])].map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>` : ''}
      <p class="warn" id="bad" role="alert" hidden></p>
      <label class="drop" id="drop"><b>GLBファイルを選ぶ</b><span class="note">ポリゴン数が多くても大丈夫です。画面に出す前に、自動で軽くします。</span><span class="btn main">ファイルを選ぶ</span><input type="file" id="pick" ${device() === 'pc' ? 'accept=".glb,model/gltf-binary"' : ''}></label>
      ${s.wear ? `<p class="note">${s.id === 'body' ? '<b>両手まで付いた</b>上半身の服で、腕を横か斜め下に広げたものが、きれいに合います。手がないときは、無地の手袋が付きます。' : 'まっすぐ立った形の、ズボン・スカート・ブーツなどが、きれいに合います。'}顔や体ごとのファイルには向きません。</p>` : ''}
      <p class="note">ファイルは、この端末の中だけで処理します。どこにも送りません。</p>`);
    if (problem) { $('#bad').textContent = problem; $('#bad').hidden = false; }
    const go = (f) => f && readFile(f, s.id, $('#kind')?.value), drop = $('#drop');
    $('#pick').onchange = (e) => go(e.target.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); go(e.dataTransfer.files[0]); };
  },
  // セットを開いて、読み込む部位を選ぶ
  set(x, parts, sort) {
    show('セットを読み込む', `<div class="shotbig"><img alt="全部を付けた画像" src="${x.thumb}"></div><h3 class="setname"></h3><p class="note who"></p>${pickParts(x, parts)}<p class="note" id="swap"></p><p class="note">読み込まれるのは無地の形だけです。色と模様は入っていません。</p>`, `<button class="btn" id="setBack">一覧に戻る</button><button class="btn" id="setSome">選んだ部位を読み込む</button><button class="btn main" id="setAll">まとめて読み込む</button>`);
    $('.setname', dlg).textContent = x.name; $('.who', dlg).textContent = `${/^u\d/.test(x.id) ? 'この端末だけ' : x.author || '作者名なし'}・${slotNames(parts)}`;
    const now = parts.filter((p) => state.items[p.slot]); $('#swap').textContent = now.length ? `今ある${slotNames(now)}の装備は、読み込んだ部位だけ入れ替わります。「元に戻す」で戻せます。` : '';
    const some = $('#setSome'), list = startPick(dlg, parts, (l) => { some.disabled = !l.length; some.textContent = l.length ? `選んだ${l.length}つを読み込む` : '選んだ部位を読み込む'; }), go = async (l) => { const b = $$('.dlg-foot button', dlg); b.forEach((e) => { e.disabled = true; }); try { await useSet(x, l); } catch (e) { toast(e.message); b.forEach((v) => { v.disabled = false; }); } };
    some.onclick = () => go(list()); $('#setAll').onclick = () => go(parts); $('#setBack').onclick = () => open.shared(sort, '', true);
  },
  async shared(sort = 'date', type = '', sets = false) {
    const s = slotOf(state.slot); if (!sharedNow) { show(`${s.name}：共有ライブラリ`, '<p>読み込んでいます…</p>'); const t = $('.dlg-body', dlg), own = await allShared().catch(() => []); let net = [], bad = ''; try { net = await onlineList(); } catch (e) { bad = e.message; } if (!t.isConnected || !dlg.open) return; sharedNow = { list: [...own.filter((x) => !net.some((n) => n.id === x.pub)), ...net], own, net, bad }; setTimeout(() => { sharedNow = null; }, 60000); }
    const { list: mine, own, net, bad } = sharedNow, all = latest(mine).filter((x) => (sets ? isSet(x) && partsOf(x, own, net).length : x.slot === s.id)), list = all.filter((x) => !type || typeOf(x) === type).sort((a, b) => b[sort] - a[sort]);
    show(`${s.name}：共有ライブラリ`, `<div class="filters"><span class="seg" role="group" aria-label="出すもの"><button data-sets="" aria-pressed="${!sets}">${s.name}の装備</button><button data-sets="1" aria-pressed="${sets}">セット</button></span><span class="seg" role="group" aria-label="並び順">${SORTS.map(([k, n]) => `<button data-sort="${k}" aria-pressed="${k === sort}">${n}</button>`).join('')}</span></div>
      ${sets ? '<p class="note">まとめて書き出された装備です。部位を選んでも、まとめても読み込めます。</p>' : `<div class="chips"><b>種類</b><button class="chip" data-type="" aria-pressed="${!type}">すべて ${all.length}</button>${tally(all, typeOf, TYPES[s.id], type).map(([t, n]) => `<button class="chip" data-type="${t}" aria-pressed="${t === type}">${t} ${n}</button>`).join('')}</div>`}
      ${bad ? `<p class="warn">${bad}この端末にあるものだけを出しています。</p>` : ''}${list.length ? `<div class="cards">${list.map(sharedCard).join('')}</div>` : `<p>${sets ? 'セットは、まだありません。装備を2つ以上まとめて書き出すと、ここに並びます。' : 'この部位の形は、まだありません。'}</p>`}
      <p class="note">共有されるのは形だけです。色と模様は、自分で付けて仕上げます。</p>`);
    mine.forEach((x) => fillShared($(`[data-s="${x.id}"]`, dlg), x));
    dlg.querySelector('.dlg-body').onclick = (e) => {
      const so = e.target.closest('[data-sort]'), c = e.target.closest('[data-s]');
      const ty = e.target.closest('[data-type]'); if (ty) return open.shared(sort, ty.dataset.type);
      const sw = e.target.closest('[data-sets]'); if (sw) return open.shared(sort, '', !!sw.dataset.sets);
      if (so) return open.shared(so.dataset.sort, type, sets);
      if (c) { const x = mine.find((v) => v.id === c.dataset.s); if (x && isSet(x)) return open.set(x, partsOf(x, own, net), sort); if (x && !c.classList.contains('busy')) { c.classList.add('busy'); useShared(x).catch((er) => { c.classList.remove('busy'); toast(er.message); }); } }
    };
  },
  service() {
    const s = slotOf(state.slot);
    show('外部サービスで作る', `${canGuide(s.id) ? `<div class="guide1"><b>先に、元素騎士の体型の絵を用意すると崩れにくくなります</b><span class="note">参考の絵を入れると、体型の見本と、AI（GPTやGemini、MuseAIなど）へのお願い文ができます。</span><button class="btn lasso" id="toGuide">元素騎士の体型の四面図を、AIに描いてもらう</button></div>` : ''}<p>AIで3Dを作れるサイトです。できたファイルを <b>GLB</b> で保存して、「3Dファイルを読み込む」から入れてください。</p>
      <button class="btn" id="toSplit">四面図を、向きごとの4枚に切り分ける</button>
      <div class="ways">${SERVICES.map(([n, u]) => `<a class="btn" href="${u}" target="_blank" rel="noopener">${n} を開く</a>`).join('')}</div>
      <p class="warn">各種リンク先の利用規約・利用条件にご注意ください。</p>`, '<button class="btn main" id="toFile">作ったファイルを読み込む</button>');
    $('#toFile').onclick = () => open.file(); $('#toSplit').onclick = () => open.split(); if ($('#toGuide')) $('#toGuide').onclick = () => open.guide();
  },
  // AIが描いた四面図を、向きごとの4枚に切り分けて保存する
  split(problem = '') {
    const s = slotOf(state.slot), c = cutting?.slot === s.id ? cutting : null, pc = device() === 'pc';
    show(`${s.name}：四面図を4枚に切り分ける`, `<div class="gone"><div class="view"><b>四面図</b><label class="vpic ${c ? 'has' : ''}" id="cPic"><input type="file" id="cIn" accept="image/*" aria-label="四面図の画像を選ぶ">${c ? '' : '<span>＋</span>'}</label></div></div>
      <p class="warn" id="cBad" role="alert" ${problem ? '' : 'hidden'}></p>
      ${c ? `<div class="crow"><b>並び方</b><span class="seg" role="group" aria-label="並び方">${LAYOUTS.map(([k, n]) => `<button data-clay="${k}" aria-pressed="${c.layout === k}">${n}</button>`).join('')}</span></div>
      <p class="warn" id="cWarn" role="status" hidden></p>
      <div class="cuts">${c.names.map((n, i) => `<figure><div data-cshow="${i}"></div><figcaption><select data-cname="${i}" aria-label="${i + 1}枚目の向き">${SIDES.map((x) => `<option value="${x}" ${x === n ? 'selected' : ''}>${x}</option>`).join('')}</select><button class="btn small" data-csave="${i}">保存する</button></figcaption></figure>`).join('')}</div>
      <p class="note">左側面は「前が右を向いた絵」、右側面は「前が左を向いた絵」です。違うときは、名前を選び直してください。</p>
      <details class="more" ${c.open ? 'open' : ''}><summary>切る位置を直す</summary>${CUTS[c.layout].map((n, i) => `<label class="row cutrow"><span>${n}</span><input type="range" data-cut="${i}" data-f="100" data-u="%" min="0.05" max="0.95" step="0.002" value="${c.cuts[i]}"></label>`).join('')}<button class="btn small" id="cAuto">自動の位置に戻す</button></details>` : '<p class="note">AIが描いた、4つの向きが1枚に入った絵を選びます。切れ目は自動で見つけます。画像は、この端末の中だけで使います。</p>'}`,
    `<button class="btn" id="cBack">3Dを作れるサイトへ</button>${c && pc ? '<button class="btn main" id="cAll">4枚とも保存する</button>' : ''}`);
    if (problem) $('#cBad').textContent = problem;
    const body = $('.dlg-body', dlg), redraw = (msg) => { const top = body.scrollTop; open.split(msg); $('.dlg-body', dlg).scrollTop = top; };
    const take = async (file) => { if (!file) return; $('#cPic').classList.add('busy'); let bad = ''; try { const src = await openPicture(file, true), ink = inkOf(src), layout = guessLayout(ink); cutting = { slot: s.id, src, ink, layout, cuts: findCuts(ink, layout), names: orderOf(layout) }; } catch (e) { bad = e.message; } if (dlg.open && body.isConnected) redraw(bad); };
    $('#cIn').onchange = (e) => take(e.target.files[0]); $('#cPic').ondragover = (e) => e.preventDefault(); $('#cPic').ondrop = (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); };
    $('#cBack').onclick = () => open.service(); if (!c) return;
    let made; const paint = () => {
      made = cutSheet(c.src, c.ink, c.layout, c.cuts); const k = Math.min(1, 900 / Math.max(c.src.width, c.src.height)), v = document.createElement('canvas'), W = v.width = Math.round(c.src.width * k), H = v.height = Math.round(c.src.height * k), x = v.getContext('2d'); x.drawImage(c.src, 0, 0, W, H);
      x.strokeStyle = '#ff2d55'; x.lineWidth = Math.max(3, W / 200); const line = (a, b, d, e) => { x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke(); }; if (c.layout === 'row') c.cuts.forEach((t) => line(t * W, 0, t * W, H)); else { const [y, a, b] = c.cuts; line(0, y * H, W, y * H); line(a * W, 0, a * W, y * H); line(b * W, y * H, b * W, H); }
      $('canvas', $('#cPic'))?.remove(); $('#cPic').append(v); made.pics.forEach((p, i) => $(`[data-cshow="${i}"]`, dlg).replaceChildren(p));
      const same = new Set(c.names).size < 4, w = $('#cWarn'); w.textContent = made.empty ? '絵が入っていない所があります。並び方か、切る位置を直してください。' : made.touch ? '切れ目が絵にかかっています。下の「切る位置を直す」で動かしてください。絵どうしが重なっているときは、AIに描き直してもらってください。' : same ? '同じ向きが2つあります。名前を選び直してください。' : ''; w.hidden = !w.textContent; if ($('#cAll')) $('#cAll').disabled = same || made.empty;
    }; paint();
    const store = (i) => new Promise((ok) => made.pics[i].toBlob((b) => { save(b, window.UGCLang.t(`四面図_${s.name}_${c.names[i]}.png`)); ok(); }, 'image/png'));
    for (const el of $$('[data-cut]', dlg)) el.oninput = () => { c.cuts[el.dataset.cut] = +el.value; c.open = true; paint(); };
    for (const el of $$('[data-cname]', dlg)) el.onchange = () => { const i = +el.dataset.cname, j = c.names.indexOf(el.value); if (j >= 0) c.names[j] = c.names[i]; c.names[i] = el.value; redraw(); }; // 選んだ名前を持っていた絵とは、入れ替える
    for (const el of $$('[data-csave]', dlg)) el.onclick = () => store(+el.dataset.csave);
    for (const el of $$('[data-clay]', dlg)) el.onclick = () => { c.layout = el.dataset.clay; c.cuts = findCuts(c.ink, c.layout); c.names = orderOf(c.layout); redraw(); };
    $('#cAuto').onclick = () => { c.cuts = findCuts(c.ink, c.layout); c.open = true; redraw(); };
    if ($('#cAll')) $('#cAll').onclick = async () => { for (let i = 0; i < 4; i += 1) { await store(i); await new Promise((r) => setTimeout(r, 250)); } toast('4枚を保存しました。ブラウザが確認を出したら「許可」を押してください'); };
  },
  // 参考の絵（三面図1枚か、3枚）から、体型の見本とお願い文を用意する
  guide(problem = '') {
    const s = slotOf(state.slot), g = (guides[s.id] ||= { mode: 'one', name: '', one: null, pics: {} }), one = g.mode === 'one', ready = one ? g.one : g.pics.front;
    const box = (id, name, must) => { const c = id === 'one' ? g.one : g.pics[id]; return `<div class="view"><b>${name}${must === null ? '' : `<small class="${must ? 'must' : ''}">${must ? '必要' : 'なくてもOK'}</small>`}</b><label class="vpic ${c ? 'has' : ''}" data-gpic="${id}"><input type="file" data-gin="${id}" accept="image/*" aria-label="${name}の画像を選ぶ">${c ? '' : '<span>＋</span>'}</label>${c ? `<span class="vact"><button class="btn small" data-gdel="${id}" aria-label="${name}の画像を消す">消す</button></span>` : ''}</div>`; };
    show(`${s.name}：元素騎士の体型の四面図を、AIに描いてもらう`, `<h3>1. 参考の絵を入れる</h3>
      <span class="seg" role="group" aria-label="参考の絵の入れ方"><button data-gmode="one" aria-pressed="${one}">三面図 1枚</button><button data-gmode="three" aria-pressed="${!one}">向きごとに 3枚</button></span>
      <p class="warn" id="gBad" role="alert" ${problem ? '' : 'hidden'}></p>
      <div class="${one ? 'gone' : 'views'}">${one ? box('one', '三面図', null) : PARTS.map(([id, n]) => box(id, n, id === 'front')).join('')}</div>
      <p class="note">${one ? '正面・側面・背面が1枚に入った絵です。細部の拡大図や文字が入っていても使えます。' : '側面と背面がないときは、AIに補ってもらいます。'}画像は、この端末の中だけで使います。</p>
      <label class="row gname"><span>装備の名前</span><input type="text" id="gName" maxlength="30" placeholder="例：豹柄ワンピース（なくてもOK）"></label>
      ${ready ? `<h3>2. 渡す画像を保存する</h3><div class="gout"><figure><div data-gshow="ref"></div><figcaption><b>1枚目：参考の絵</b>${one ? '<small>入れた三面図を、そのまま使います</small>' : '<button class="btn small" data-gsave="ref">保存する</button>'}</figcaption></figure><figure><div data-gshow="model"></div><figcaption><b>2枚目：体型の見本</b><button class="btn small" data-gsave="model">保存する</button></figcaption></figure></div>
      <h3>3. お願い文をコピーする</h3><ol class="how"><li>GPTやGemini、MuseAIなどを開き、画像を<b>1枚目、2枚目の順</b>に添付する</li><li>コピーした文を貼り付けて送る</li><li>できた四面図を保存して、下のボタンから切り分ける</li></ol><textarea class="askbox gask" readonly aria-label="AIへのお願い文"></textarea>` : ''}
      <h3>${ready ? '4. ' : ''}できた四面図を切り分ける</h3><button class="btn" id="toSplit">四面図を、向きごとの4枚に切り分ける</button>`, `<button class="btn" id="gBack">3Dを作れるサイトへ</button><button class="btn main" id="askCopy" ${ready ? '' : 'disabled'}>${ready ? '文をコピーする' : one ? '三面図を選んでください' : '正面の画像を選んでください'}</button>`);
    if (problem) $('#gBad').textContent = problem;
    const text = () => { if (ready) $('.gask', dlg).value = promptFor(s.id, { mode: g.mode, pics: g.pics, name: g.name.trim() }); }, out = ready ? { ref: one ? g.one : joinSheet(g.pics), model: modelSheet(s.id) } : {}, body = $('.dlg-body', dlg);
    const small = (c, max) => { const k = Math.min(1, max / Math.max(c.width, c.height)), v = document.createElement('canvas'); v.width = Math.max(1, c.width * k); v.height = Math.max(1, c.height * k); const x = v.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, v.width, v.height); return v; };
    const redraw = (msg) => { const top = body.scrollTop; open.guide(msg); $('.dlg-body', dlg).scrollTop = top; };
    const take = async (id, file) => { if (!file) return; $(`[data-gpic="${id}"]`, dlg).classList.add('busy'); let bad = ''; try { const c = await openPicture(file); if (id === 'one') g.one = c; else g.pics[id] = c; } catch (e) { bad = e.message; } if (dlg.open && body.isConnected) redraw(bad); };
    for (const el of $$('[data-gpic]', dlg)) { const id = el.dataset.gpic, c = id === 'one' ? g.one : g.pics[id]; if (c) el.append(small(c, 420)); el.ondragover = (e) => e.preventDefault(); el.ondrop = (e) => { e.preventDefault(); take(id, e.dataTransfer.files[0]); }; }
    for (const el of $$('[data-gshow]', dlg)) el.append(small(out[el.dataset.gshow], 640));
    $('#gName').value = g.name; $('#gName').oninput = (e) => { g.name = e.target.value; text(); }; text();
    body.onchange = (e) => { const id = e.target.dataset.gin; if (id) take(id, e.target.files[0]); };
    body.onclick = (e) => {
      const m = e.target.closest('[data-gmode]'), d = e.target.closest('[data-gdel]'), v = e.target.closest('[data-gsave]');
      if (m) { g.mode = m.dataset.gmode; redraw(); } if (d) { if (d.dataset.gdel === 'one') g.one = null; else delete g.pics[d.dataset.gdel]; redraw(); }
      if (v) out[v.dataset.gsave].toBlob((b) => save(b, window.UGCLang.t(v.dataset.gsave === 'model' ? `体型の見本_${s.name}.png` : `参考の絵_${s.name}.png`)), 'image/png');
    };
    $('#toSplit').onclick = () => { body.onchange = body.onclick = null; open.split(); };
    $('#gBack').onclick = () => { body.onchange = body.onclick = null; open.service(); }; copyButton($('.gask', dlg), $('#askCopy'));
  },
};
let cutting = null; // 切り分け中の四面図
const orderOf = (layout) => (layout === 'row' ? ['正面', '左側面', '背面', '右側面'] : [...SIDES]);
const guides = {}; // 部位ごとの参考の絵。画面を開いている間だけ覚えておく
// 選んだファイルを裏側で軽くして、装着する
function readFile(file, slot, weapon) {
  const names = [['open', 'ファイルを調べる'], ['read', '形を読み取る'], ['reduce', 'ポリゴンを減らす'], ['paint', '色を1枚の画像にまとめる']];
  show('軽くしています', `<p class="note" id="fname"></p><ul class="steps">${names.map(([k, n]) => `<li data-st="${k}"><span>${n}<span class="note" data-rate></span></span></li>`).join('')}</ul><p class="note">大きなファイルは、少し時間がかかります。閉じると中止します。</p>`);
  $('#fname').textContent = file.name; $('[data-st=open]').className = 'now';
  const worker = new Worker(new URL('./lighten-worker.js', import.meta.url), { type: 'module' });
  // 「閉じた」の合図は少し遅れて届く。もう次の小窓が開いていたら、それは前の小窓の合図なので無視する
  const stop = () => { if (!dlg.open) end(); };
  const end = () => { worker.terminate(); dlg.removeEventListener('close', stop); };
  dlg.addEventListener('close', stop);
  const fail = (m) => { end(); if (slot) state.slot = slot; open.file(m); };
  worker.onerror = (e) => { e.preventDefault(); fail('この端末では処理できませんでした。ブラウザを新しくするか、別の端末で試してください。'); };
  worker.onmessage = async ({ data: d }) => {
    if (d.error) return fail(d.error);
    if (d.done) {
      end();
      const id = await addFile(d.done), name = file.name.replace(/\.glb$/i, '').slice(0, 24) || '読み込んだ素材';
      const wan = (n) => (n >= 10000 ? `約${Math.round(n / 10000)}万` : n.toLocaleString());
      show('軽くなりました', `<p><b>${wan(d.done.before)}</b> ポリゴン → <b>${(d.done.mesh.index.length / 3).toLocaleString()}</b> ポリゴン</p>
        <div class="cmp"><figure><div class="pic3" id="cmpA"></div><figcaption>軽くする前</figcaption></figure><figure><div class="pic3" id="cmpB"></div><figcaption>軽くした後</figcaption></figure></div>
        <p class="note">指やマウスで回すと、両方いっしょに動きます。</p>`, '<button class="btn" id="retry">別のファイルにする</button><button class="btn main" id="wear">この形で装着する</button>');
      let close = () => {};
      try { close = compare($('#cmpA'), $('#cmpB'), d.done); } catch (e) { console.error(e); }
      const shut = () => { if (!$('#cmpA')?.isConnected || !dlg.open) { close(); dlg.removeEventListener('close', shut); } };
      dlg.addEventListener('close', shut);
      $('#retry').onclick = () => { close(); if (slot) state.slot = slot; open.file(); };
      if (!slot) { $('#wear').textContent = 'この形を小物にする'; $('#wear').onclick = () => { dlg.close(); acc.useFile(id, name); }; return; }
      $('#wear').onclick = () => (isWear(slot) ? putWear(id, name, slot, { keep: true }).catch((e) => { console.error(e); state.slot = slot; open.file('この形は、体に合わせられませんでした。服だけのファイルか確かめて、別のファイルで試してください。'); }) : put(id, name, slot, false, weapon));
      return;
    }
    const now = names.findIndex(([k]) => k === d.step);
    names.forEach(([k], i) => { const li = $(`[data-st=${k}]`, dlg); if (li) li.className = i < now ? 'done' : i === now ? 'now' : ''; });
    const r = $(`[data-st=${d.step}] [data-rate]`, dlg); if (r && d.rate !== undefined) r.textContent = ` ${Math.round(d.rate * 100)}%`;
  };
  worker.postMessage({ file, slot });
}
function sharedCard(x) {
  return `<button class="card" data-s="${x.id}"><span class="pic"></span><span class="txt"><b></b><span class="note who"></span><span class="tags"><i>${slotName(x.slot)}</i><i>${isSet(x) ? `${x.parts.length}つの装備` : typeOf(x)}</i></span><span class="nums"><span>いいね <b>${x.likes}</b></span><span>使用 <b>${x.uses}</b></span></span></span></button>`;
}

// ---------- 完成か、仮保存か ----------
function finishDialog() {
  if (!Object.keys(state.items).length) return toast('まだ装備がありません。部位を選んで、形を選んでください');
  show('どうしますか？', '<div class="ways"><button class="way" id="wOut"><b>完成版として書き出す</b><small>元素メーカーで開けるファイルを保存します</small></button><button class="way" id="wKeep"><b>途中を保存する</b><small>ここまでを残して、あとで続きから直します</small></button></div>');
  $('#wOut').onclick = exportDialog; $('#wKeep').onclick = () => keep.open();
}
const keep = keeper({
  get state() { return state; }, dlg, show, toast, close: () => dlg.close(), shot: () => viewer?.shot() || '', save: (b, n) => save(b, n),
  remember: (v) => { delete state.draft; delete state.folder; Object.assign(state, v); refresh(); },
  glb: (id) => makeGLB(id), mark: (id, box) => { state.items[id].box = box; refresh(); },
  solid: async (b, slot, name) => makeItem(await addMade(await readOwn(b)), name, slot),
  async wear(slot, it, sex) {
    renameViews({ [slot]: it }); await assetOf(it, slot).catch(() => { throw new Error('この装備は開けませんでした。データが足りません。'); });
    choosing = picking = false; acc.close(); if (tool) endTool(); change(() => { if (sex && !Object.keys(state.items).length) state.sex = sex; state.items[slot] = { ...it, visible: true }; state.slot = slot; state.pick = 0; }); drawSex(); viewer?.focus(slot);
  },
  async load(d, mark) { // 開く前に、装備がちゃんと読めるかを確かめる
    const items = renameViews(d.items); for (const [id, it] of Object.entries(items)) await assetOf(it, id).catch(() => { throw new Error('この装備は開けませんでした。データが足りません。'); });
    choosing = picking = false; acc.close(); if (tool) endTool(); change(() => { const { draft, folder, ...rest } = state; state = { ...rest, items, sex: d.sex, slot: d.slot, pick: 0, ...mark }; }); drawSex();
  },
});
$('#keep').onclick = () => keep.open('draft'); $('#box').onclick = () => keep.open('folder');

// ---------- 書き出し ----------
const fileBase = (id) => `ugc_${slotOf(id).equip.toLowerCase().replace('-', '')}`;
let setName = ''; // 続けて直して書き出すときのために、セットの名前を覚えておく
async function exportDialog() {
  const ids = SLOTS.map((s) => s.id).filter((id) => state.items[id]);
  if (!ids.length) return toast('まだ装備がありません。部位を選んで、素材を入れてください');
  const specs = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await specOf(id)).filter((c) => !c.ok)])));
  show('書き出す装備を選ぶ', `<div class="checks"><label class="pick"><input type="checkbox" id="all"><b>すべて選ぶ</b></label>
    ${ids.map((id) => { const bad = specs[id], it = state.items[id]; return `<label class="pick"><input type="checkbox" data-x="${id}" ${bad.length ? 'disabled' : 'checked'}><span><b>${slotOf(id).name}</b>${it.visible ? '' : ' <span class="note">（かくしている装備）</span>'}</span><span class="${bad.length ? 'ng">規格を超えています' : 'ok">規格OK'}</span>${bad.length ? `<span class="bad ng">${bad.map((c) => `${c.label} ${c.value}`).join('／')}。大きさを小さくすると直ります。</span>` : ''}</label>`; }).join('')}</div>
    <p class="note">装備1つにつき、FBXと画像（PNG）の2つのファイルになります。素体は入りません。</p>
    <div class="pub" id="setBox" hidden><p><b>まとめて「セット」としても残します</b></p><p class="note">全部を付けた画像で、共有ライブラリに並びます。あとから、部位を選んでも、まとめても読み込めます。</p><div class="field"><label for="setName">セットの名前</label><input type="text" id="setName" maxlength="30" autocomplete="off" placeholder="セット装備"></div></div>
    <div class="pub"><p><b>書き出すと、共有ライブラリに公開されます</b></p><p class="note">公開されるのは、装備の形（無地）・名前・仕上がりの画像です。ほかの人が、その形を使えるようになります。</p><div class="field"><label for="pen">作者名（入れなくてもかまいません）</label><input type="text" id="pen" maxlength="20" autocomplete="off"></div><label class="pick"><input type="checkbox" id="hide"><b>公開しない</b></label></div>${login() ? '<p class="note">ログイン中なので、自分のボックスにも自動で保存します。</p>' : ''}`, '<button class="btn main" id="go">選んだ装備を書き出す</button>');
  const boxes = $$('[data-x]', dlg), free = boxes.filter((b) => !b.disabled), all = $('#all');
  const sync = () => { const n = free.filter((b) => b.checked).length; all.checked = n > 0 && n === free.length; all.indeterminate = n > 0 && n < free.length; all.disabled = !free.length; $('#go').disabled = !n; $('#setBox').hidden = n < 2; };
  all.onchange = () => { free.forEach((b) => { b.checked = all.checked; }); sync(); };
  boxes.forEach((b) => { b.onchange = sync; }); sync();
  $('#setName').value = window.UGCLang.word(setName); $('#pen').value = penName(); $('#hide').onchange = (e) => { $('#pen').disabled = e.target.checked; };
  $('#go').onclick = () => { setName = cleanText($('#setName').value).trim().slice(0, 30); penName($('#pen').value.trim()); finishAll(free.filter((b) => b.checked).map((b) => b.dataset.x), $('#hide').checked); };
}
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
export async function makeFiles(id) {
  const it = state.items[id], a = await dressed(it, id), base = fileBase(id), png = `${base}_512.png`;
  const img = document.createElement('canvas'); img.width = img.height = 512; img.getContext('2d').drawImage(a.canvas, 0, 0, 512, 512);
  return [[new Blob([await writeFBX(await outMesh(id, a), { name: base, textureFile: png })], { type: 'application/octet-stream' }), `${base}.fbx`], [await new Promise((r) => img.toBlob(r, 'image/png')), png]];
}
// 自分のボックスに残すGLB。形と画像はFBXと同じ
async function makeGLB(id) {
  const it = state.items[id], a = await dressed(it, id), [, [png]] = await makeFiles(id), pic = portrait(bakeMesh(a.mesh, it), a.canvas, id, heldAs(it), 240, isWear(id) && await faceDir(id));
  const glb = writeGLB(await outMesh(id, a), { name: fileBase(id), png: new Uint8Array(await png.arrayBuffer()) }); let data = glb;
  try { const all = withWork(glb, await makeProject({ items: { [id]: it }, sex: state.sex, slot: id, name: it.name, shot: '' })); if (all.length <= BOX_BYTES) data = all; } catch (e) { console.warn(e); } // 大きすぎるときは、完成した形だけを残す
  return { data, shot: pic && pic.length <= 80000 ? pic : '' };
}
// 書き出した装備の「形だけ」を、仕上がりの画像（装備だけ。素体は入らない）と一緒に共有ライブラリへ入れる。同じ形をもう一度書き出したときは、前のものを新しい画像に入れ替える
async function shareAll(ids) {
  const old = await allShared(), out = [];
  for (const id of ids) {
    const it = state.items[id], a = await dressed(it, id), m = bakeMesh(a.mesh, it), skin = isWear(id) ? a.mesh : null, kept = skin ? await toSaved({ ...m, bi: skin.bi, bw: skin.bw }) : m, shot = portrait(m, a.canvas, id, heldAs(it), 640, skin && await faceDir(id)), pos = Float32Array.from(kept.positions); let sig = 5381; for (const v of pos) sig = (sig * 33 + Math.round(v * 1000)) | 0; sig = `${id}|${it.weapon || ''}|${pos.length}|${sig}`;
    const same = old.find((x) => x.sig === sig), x = { likes: 0, views: 0, uses: 0, name: it.name, ...same, id: same?.id || `u${Date.now()}${id}`, sig, slot: id, weapon: it.weapon, kind: kindOf(it), type: same?.type || typeOf({ slot: id, type: it.type, weapon: it.weapon, kind: kindOf(it), asset: it.asset }), date: Date.now(), thumb: shot || same?.thumb || '', mesh: { positions: pos, index: Uint32Array.from(m.index), normals: Float32Array.from(kept.normals), uvs: Float32Array.from(m.uvs), ...(skin ? { bi: Uint8Array.from(skin.bi), bw: Float32Array.from(skin.bw) } : {}) } };
    await putShared(x); out.push(x);
  }
  return out;
}
// まとめて書き出した装備を、1つのセットとしても残す。list：いま共有ライブラリに入れた形
async function shareSet(list, ids) {
  const parts = list.map((x) => x.id), h = ids.includes('head') && state.items.head, look = h ? (h.noHead ? 'head' : h.noHair ? 'hair' : '') : '', sig = `set|${parts.join()}|${look}`, same = (await allShared()).find((x) => x.sig === sig);
  const x = { likes: 0, views: 0, uses: 0, ...same, id: same?.id || `u${Date.now()}set`, sig, slot: SET, type: 'セット', name: setName || 'セット装備', parts, look, tris: list.reduce((t, v) => t + v.mesh.index.length / 3, 0), date: Date.now(), thumb: await viewer.outfit(state, ids) };
  await putShared(x); return x;
}
function fillShared(card, x) { if (!card) return; $('b', card).textContent = x.name; $('.who', card).textContent = /^u\d/.test(x.id) ? 'この端末だけ' : x.author || '作者名なし'; if (x.thumb) { const i = new Image(); i.alt = ''; i.src = x.thumb; $('.pic', card).replaceChildren(i); } }
async function useShared(x) { const id = await addShared(x.mesh ? x : { mesh: await meshOf(x.id) }); put(id, x.name, x.slot, true, x.weapon, x.kind || '', typeOf(x), fromShared(id, x)); if (x.mesh) countShared(x.id, 'uses').catch(() => {}); }
// セットの中の、選んだ部位をまとめて付ける。1回の「元に戻す」で、読み込む前に戻る
const asItem = async (p) => fromShared(await addShared(p.mesh ? p : { mesh: await meshOf(p.id) }), { ...p, name: cleanText(p.name) });
async function wearSet(x, parts) {
  const items = await Promise.all(parts.map(async (p) => [p.slot, await asItem(p)])); for (const [s, it] of items) { if (s === 'head') Object.assign(it, { noHead: x.look === 'head', noHair: x.look === 'hair' }); state.items[s] = it; }
  state.slot = parts[0].slot; state.pick = 0; for (const p of parts) if (p.mesh) countShared(p.id, 'uses').catch(() => {}); if (isOnline(x)) usedSet(x.id); else countShared(x.id, 'uses').catch(() => {});
}
async function useSet(x, parts) {
  const was = JSON.stringify(state); acc.close(); if (tool) endTool(); choosing = picking = false; await wearSet(x, parts); undo.push(was); refresh(); drawSlots(); drawPanel();
  dlg.close(); $('#panel').scrollTop = 0; viewer?.home(); toast(`${slotNames(parts)}に装着しました`);
}
// 書き出した装備は、色や模様も付いたまま「前回書き出したもの」として1つだけ残す（次に書き出すと入れ替わる）
const keepLast = (ids) => putDraft({ id: 'last', name: `前回書き出したもの：${ids.map((id) => state.items[id].name).join('・')}`, at: Date.now(), items: JSON.parse(JSON.stringify(state.items)), sex: state.sex, slot: ids[0], shot: viewer?.shot() || '' }).then(() => true, () => false);
// 画像AIへのお願い文を小窓で見せて、コピーしてもらう
function askDialog({ id, name, ask }) {
  show(`「${name}」の絵を、AIに描いてもらう`, `<ol class="how"><li>下の「文をコピーする」を押す</li><li>GPTやGemini、MuseAIなどを開き、<b>${id === 'front' ? '元にする絵や写真' : '正面の絵'}を添付</b>する</li><li>コピーした文を貼り付けて送る</li><li>できた絵を保存して、「${name}」の枠に入れる</li></ol><textarea class="askbox" readonly aria-label="AIへのお願い文">${window.UGCLang.lines(ask)}</textarea>`, '<button class="btn" data-close>閉じる</button><button class="btn main" id="askCopy">文をコピーする</button>');
  copyButton($('.askbox', dlg), $('#askCopy'));
}
function copyButton(box, b) {
  b.onclick = async () => {
    const ask = box.value; let ok = false; try { await navigator.clipboard.writeText(ask); ok = true; } catch { box.focus(); box.select(); box.setSelectionRange(0, ask.length); try { ok = document.execCommand('copy'); } catch { /* 下の案内を出す */ } }
    b.textContent = ok ? 'コピーしました。チャットに貼り付けてください' : '上の文を長押しして、コピーしてください';
  };
}
// 形を公開する。うまくいかなくても、形はこの端末に残っていて、共有ライブラリの画面からあとで公開できる
async function publishAll(list, set) {
  const title = $('#pubTitle'), note = $('#pubNote'); let same = 0, bad = '', fresh = false; const ids = []; sharedNow = null;
  for (const x of list) try { const r = await publish(x); ids.push(r.item?.id || r.id); if (r.item) { x.pub = r.item.id; await putShared(x); if (x.type !== r.item.type) edit(x.pub, { type: x.type }).catch(() => {}); } else same += 1; } catch (e) { bad = e.message; }
  if (set && !bad) try { if (ids.some((id) => !id)) throw new Error('非表示になっている形が入っているため、セットは公開できません。'); const r = await publishSet(set, ids); if (r.item) { set.pub = r.item.id; await putShared(set); fresh = true; } } catch (e) { bad = e.message; }
  title.textContent = bad ? (ids.length === list.length && set ? 'セットを公開できませんでした' : '公開できませんでした') : fresh ? '装備とセットを公開しました' : same === list.length ? '同じ形が、もう公開されています' : '共有ライブラリに公開しました'; note.textContent = bad ? `${bad}形はこの端末に残っています。共有ライブラリの画面から、あとで公開できます。` : same === list.length && !fresh ? '新しくは増やしていません。' : '形だけを、無地の色で公開しました。直す・消すは、共有ライブラリの画面からできます。';
}
// ログイン中は、書き出した装備（GLB）を自分のボックスにも入れる。同じ装備を書き出し直したときは、前のものに上書きする
//   list：[部位, GLB, 名前, 前に入れた番号]。小窓を閉じても続くように、中身は先に作っておく
async function boxAll(list) {
  const put = {}; let bad = ''; for (const [k, g, name, old] of list) try { put[k] = (await folder.save({ kind: 'glb', id: old, name, slots: [k], shot: g.shot }, g.data)).id; } catch (e) { bad = e.message; break; }
  // 保存の間に次の装備を作り始めていたら、そちらには印を付けない（あとで上書きしてしまうため）
  const mark = (items, same) => { for (const [k, , , , it] of list) if (put[k] && items[k] && same(items[k], it)) items[k].box = put[k]; };
  mark(state.items, (x, it) => x === it); refresh(); const last = (await allDrafts().catch(() => [])).find((d) => d.id === 'last'); if (last) { mark(last.items, (x, it) => x.asset === it.asset && x.name === it.name); await putDraft(last).catch(() => {}); }
  const note = $('#boxNote'), n = Object.keys(put).length, left = list.filter(([k]) => !put[k]).map(([k]) => k), say = !bad ? '自分のボックスに保存しました' : n ? '一部は、自分のボックスに保存できませんでした' : '自分のボックスに保存できませんでした';
  if (!note || !dlg.open) { if (bad) toast(`${say}。${bad}`); return left; }
  note.className = bad ? 'warn' : 'hint'; note.innerHTML = `<b>${say}</b>${bad ? `<br><span>${bad}</span>` : ''}`; const b = $('#toFolder'); if (b) { b.textContent = bad ? '自分のボックスに保存する' : '自分のボックスを開く'; b.hidden = false; b.onclick = () => keep.open('folder', left); } return left;
}
async function finishAll(ids, hide) {
  const own = {}; for (const id of ids) own[id] = (await finish(state.items[id], id)).own;
  const weapon = (id) => slotOf(id).weapons?.find(([v]) => v === state.items[id].weapon);
  const mine = ids.filter((id) => own[id]); let kept = [], failed = ''; if (mine.length) try { kept = await shareAll(mine); } catch (e) { console.error(e); failed = '共有ライブラリに保存できませんでした。端末の空きを確かめてください。ファイルの書き出しはできます。'; }
  let set = null; if (kept.length > 1) try { set = await shareSet(kept, mine); } catch (e) { console.error(e); failed = 'セットの画像を作れませんでした。装備は、1つずつ共有ライブラリに入っています。'; }
  const safe = kept.length > 0 && await keepLast(mine);
  let box = null; if (login() && mine.length) try { box = []; for (const id of mine) box.push([id, await makeGLB(id), cleanText(window.UGCLang.word(state.items[id].name)).slice(0, 30), state.items[id].box, state.items[id]]); } catch (e) { console.error(e); box = null; }
  // スマホは続けて2つ保存できないことがあるので、ボタンを分ける
  const saveButtons = (id) => (device() === 'pc' ? `<button class="btn small" data-save="${id}">保存する</button>` : `<span class="two"><button class="btn small" data-save="${id}" data-one="0">FBXを保存</button><button class="btn small" data-save="${id}" data-one="1">画像を保存</button></span>`);
  show('書き出しました', `<ul class="files">${ids.map((id) => `<li><span><b>${slotOf(id).name}</b>　${fileBase(id)}.fbx ／ ${fileBase(id)}_512.png</span>${own[id] ? saveButtons(id) : '<span class="note">見本の形なので、保存はできません</span>'}</li>`).join('')}</ul>
    ${ids.some((id) => own[id]) ? savePlace() : ''}
    ${kept.length ? `<div class="shared"><div>${set ? `<img class="whole" alt="全部を付けた画像" src="${set.thumb}">` : ''}${kept.map((x) => `<img alt="保存した装備" src="${x.thumb}">`).join('')}</div><span><b id="pubTitle">${hide ? '公開していません' : '共有ライブラリに公開しています…'}</b><small id="pubNote">${hide ? '形は、この端末の中にだけ残しました。' : ''}</small>${set ? '<span class="tags"><i>セット</i></span><b id="setTitle"></b>' : ''}${kept.map((x) => `<label class="tagset"><i>${slotOf(x.slot).name}</i>種類 <select data-tag="${x.id}">${TYPES[x.slot].map((t) => `<option value="${t}" ${t === typeOf(x) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}<a class="btn small" id="toLib" href="library.html" ${hide && !box ? '' : 'hidden'}>共有ライブラリを見る</a></span></div>` : ''}${failed ? `<p class="warn">${failed}</p>` : ''}
    ${box ? '<p class="note" id="boxNote" role="status">自分のボックスに保存しています…</p>' : ''}${safe || box ? `<div class="links"><button class="btn" id="toFolder" ${box ? 'hidden' : ''}>自分のボックスに保存する</button></div>` : ''}${ids.some((id) => own[id]) ? betterNote(false) : ''}
    <h3>元素メーカーで確認する</h3>
    <ol class="how"><li>下のボタンで、公式のモデルプレビューを開く</li><li>「FBXファイル選択」で、FBXを選ぶ</li><li>「テクスチャ選択」で、同じ名前の画像を選ぶ</li>
      <li>装備の場所を選ぶ<br>${ids.map((id) => `<span class="note">${slotOf(id).name} → Equip Slot：<b>${slotOf(id).equip}</b>${weapon(id) ? `、Weapon Type：<b>${weapon(id)[0]}</b>` : ''}${id === 'head' ? `、「Display Option」→「髪を描画しない（Head）」を<b>${state.items.head.noHair || state.items.head.noHead ? 'オン' : 'オフ'}</b>` : ''}</span>`).join('<br>')}</li>
      <li>問題がなければ、公式の画面でzipファイルを作って申請する</li></ol>`, `${safe ? '<button class="btn" id="again">この装備を続けて直す</button><button class="btn" data-close>次の装備を作る</button>' : '<button class="btn" data-close>編集に戻る</button>'}<a class="btn main" href="${MAKER_URL}" target="_blank" rel="noopener">元素メーカーを開く</a>`);
  if (set) $('#setTitle').textContent = set.name;
  const link = $('#toLib'); Promise.all([kept.length && !hide && publishAll(kept, set), box && boxAll(box)]).then(() => { if (link) link.hidden = false; }); // どちらも終わってから、別のページへ進めるようにする
  if (safe) { $('#toFolder').onclick = () => keep.open('folder', mine); done = mine; $('#again').onclick = () => { done = null; dlg.close(); }; $('#toLib').onclick = () => { clearDone(); dlg.close(); }; }
  $$('[data-tag]', dlg).forEach((el) => { el.onchange = async () => { const x = kept.find((v) => v.id === el.dataset.tag); x.type = el.value; await putShared(x); if (x.pub) edit(x.pub, { type: x.type }).catch(() => {}); toast(`種類を「${x.type}」にしました`); }; });
  $('.files', dlg).onclick = async (e) => { const b = e.target.closest('[data-save]'); if (!b) return; const files = await makeFiles(b.dataset.save); for (const [blob, name] of b.dataset.one ? [files[b.dataset.one]] : files) save(blob, name); b.textContent = '保存しました'; };
}
$('#export').onclick = finishDialog;

// ---------- 全体 ----------
const drawSex = () => $$('[data-sex]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sex === state.sex));
$$('[data-sex]').forEach((b) => { b.onclick = () => { state.sex = b.dataset.sex; drawSex(); refresh(); }; });
// 上のメニューの「ガイド」：矢印つきの案内を、まとめて出す・消す
const drawGuide = () => { const b = $('#guide'), v = guideOn(); b.setAttribute('aria-pressed', v); $('i', b).textContent = v ? 'オン' : 'オフ'; document.body.classList.toggle('noguide', !v); };
// ガイドがオンのとき、その画面を最初に開いたら出す案内。タブごとに1回だけ
function first(key) { if (!guideOn()) return false; try { const k = key ? `ugc-hello-${key}` : 'ugc-hello', seen = sessionStorage.getItem(k); sessionStorage.setItem(k, '1'); return !seen; } catch { return true; /* 覚えられない端末では、開くたびに出す */ } }
function helloAcc() {
  const h = TIPS.acc.hello; show(h.title, `<div class="hello-say">${h.say.map((t) => `<p>${t}</p>`).join('')}</div><ul class="hello-notes">${h.notes.map((t) => `<li>${t}</li>`).join('')}</ul><p class="note">${TIPS.hello.off}</p>`, `<button class="btn main" data-close>${h.go}</button>`);
  $('.dlg-foot .btn', dlg).focus();
}
function tellFinish() {
  const h = TIPS.finish; show(h.title, `<div class="hello-say finish">${h.say.map((t) => `<p>${t}</p>`).join('')}</div><p class="note">${TIPS.hello.off}</p>`, `<button class="btn main" data-close>${h.go}</button>`);
  $('.dlg-foot .btn', dlg).focus();
}
function hello() {
  const h = TIPS.hello;
  show(h.title, `<ul class="hello">${h.ways.map(([w, n, sub]) => `<li>${wayIcon(w)}<span><b>${n}</b>${sub ? `<small>${sub}</small>` : ''}</span></li>`).join('')}</ul><p class="note">${h.off}</p>`, `<button class="btn main" data-close>${h.go}</button>`);
  $('.dlg-foot .btn', dlg).focus();
}
$('#guide').onclick = () => { setGuide(!guideOn()); if (guideOn()) hairDone(false); drawGuide(); drawHair(); drawSolid(); if (acc.on) drawPanel(); if (guideOn()) { if (acc.on) { if (!tool) helloAcc(); } else if (!tool) hello(); } };
drawGuide();
$('#home').onclick = () => viewer?.home();
// 編集中の装備を全部外して、基礎モデルだけに戻す。保存したもの（仮保存・ボックス・端末）は消えない
$('#reset').onclick = () => {
  acc.close(); if (tool) endTool(); choosing = picking = false; posing = '';
  change(() => { state.items = {}; delete state.draft; delete state.folder; state.pick = 0; }); $('#panel').scrollTop = 0; viewer?.home(); toast('全装備を外しました。「元に戻す」で戻せます');
};
$('#base').onclick = () => { state.withBase = !state.withBase; refresh(); }; // 身体・足だけ。見え方だけで、書き出しは変わらない
$('#hairTip button').onclick = () => { hairDone(true); drawHair(); }; addEventListener('resize', drawHair);
$('#swapHead').onclick = () => { hairDone(true); if (state.items.head) change(() => { state.items.head.noHead = !state.items.head.noHead; }); }; // 素体の髪と顔を出さず、装備だけにする
$('#hair').onclick = () => { hairDone(true); if (state.items.head) change(() => { state.items.head.noHair = !state.items.head.noHair; }); };
$('#undo').onclick = () => { if (!undo.length) return; acc.close(); if (tool?.type === 'acc') endTool(); const { sex, slot } = state; choosing = picking = false; dropPaint(); state = { ...JSON.parse(undo.pop()), sex }; if (tool && (tool.type === 'lay' || state.slot !== slot || (tool.type !== 'box' && tool.type !== 'mold' && !item()?.stickers?.[state.pick]) || !item() || (tool.type === 'mold' && !canMold(item())))) endTool(); refresh(); drawSlots(); drawPanel(); };

// トップや共有ライブラリのページから、素材を選んで来たとき
const q = new URLSearchParams(location.search), want = q.get('shared') || ''; let from = null;
if (/^u\d/.test(want)) from = await getShared(want).catch(() => null); else if (/^[0-9a-f-]{36}$/.test(want)) try { const x = (await onlineList()).find((v) => v.id === want && !isSet(v)); if (!x) throw new Error('この素材は、もうありません。'); from = { ...x, mesh: await meshOf(want) }; } catch (e) { toast(e.message); }
if (from) { remember(); state.items[from.slot] = fromShared(await addShared(from), { ...from, name: cleanText(from.name) }); if (!isOnline(from)) countShared(from.id, 'uses').catch(() => {}); state.slot = from.slot; }
const wantSet = q.get('set') || ''; let whole = null; // 共有ライブラリのページで、セットを選んで来たとき。parts：選んだ部位（無ければ全部）
if (wantSet) try { const own = await allShared().catch(() => []), net = /^u\d/.test(wantSet) ? [] : await onlineList(), x = [...own, ...net].find((v) => v.id === wantSet && isSet(v)); if (!x) throw new Error('このセットは、もうありません。'); const pick = (q.get('parts') || '').split(',').filter(Boolean), parts = partsOf(x, own, net).filter((p) => !pick.length || pick.includes(p.slot)); if (!parts.length) throw new Error('このセットの装備は、もうありません。'); remember(); await wearSet(x, parts); whole = x; } catch (e) { toast(e.message); }
if (q.get('template') === 'sword') { state.items.rhand = { ...makeItem('sword', '剣', 'rhand'), weapon: 'Sword' }; state.slot = 'rhand'; }
const toFolder = q.has('folder'); if (location.search) history.replaceState(null, '', location.pathname);

drawSex(); drawSlots(); drawPanel(); refresh();
if (!from && !wantSet && !toFolder && first('')) hello();
startRain($('#stage'));
try { viewer = await createViewer($('#stage'), onTap, () => acc.turned()); $('#stageMsg').hidden = true; await viewer.update(state); if (from) viewer.focus(from.slot); } catch (e) {
  $('#stageMsg').textContent = 'このブラウザでは3D表示が使えません。ChromeやFirefoxで開いてください。'; console.error(e);
}
tidy(state.items).catch(() => {}); // 使わなくなった素材を片づける
if (toFolder) keep.open('folder');
startNudge(); // すべてのスライドバーに、数字と ▽△ を付ける
window.ugc = { get state() { return state; }, makeFiles };
