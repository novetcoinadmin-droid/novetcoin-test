// 画像と見くらべる画面。左に参照画像、右に取り込み後を同じ向きで並べ、崩れた所を囲んで直す（直す計算は touch.js）
//   openCheck({ $, dlg, show, worker, names, head, foot, no, yes, solid, marks })
//   names：向きの呼び名　solid(mesh)：立体で見せる形　marks：前に囲んだ所（作り直したとき、同じ所を直し直す）
//   goal：完成イメージの絵。あれば「回して見る」の左に出す
//   raise：「盛り上げる」も選べるようにする（画像から作った小物だけ）
//   yes({ mesh, image, rate, marks })　no()：やめたとき
import { compare } from './viewer.js';
import { EDGE } from './touch.js';
const KINDS = [['auto', 'おまかせ'], ['color', '色・模様'], ['shape', '輪郭'], ['bump', 'でこぼこ']], RAISE = ['raise', '盛り上げる'];
const toCanvas = ({ width, height, data }) => { const c = document.createElement('canvas'); c.width = width; c.height = height; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0); return c; };

export async function openCheck({ $, dlg, show, worker, names, head = '', rate: drawRate, no, yes, solid = async (m) => m, from, marks: old = [], raise = false, goal = null }) {
  let now = null, view = '', part = 0, mode = 'see', loop = [], drawing = false, busy = false, say = '', stop = () => {}, over = false; const marks = [], pics = new Map();
  const ask = (msg) => new Promise((ok, ng) => { worker.onerror = (e) => { e.preventDefault(); ng(new Error('この端末では処理できませんでした。')); }; worker.onmessage = ({ data: d }) => { if (d.error) ng(new Error(d.error)); else if (d.checked) ok(d.checked); }; worker.postMessage(msg); });
  const take = (c) => { now = c; for (const [k, s] of Object.entries(c.shots)) { if (!pics.has(k)) pics.set(k, toCanvas(s.pic)); s.canvas = toCanvas(s); } };
  const end = () => { if (over) return; over = true; stop(); worker.terminate(); dlg.removeEventListener('close', shut); }, shut = () => { if (over) return; end(); no(); };
  try { take(await ask({ check: {} })); for (const m of old) { const c = await ask({ mark: m }); take(c); if (c.ok) marks.push(m); } } catch (e) { end(); throw e; }
  view = now.ids[0];
  show('画像と見くらべる', `${head}<div class="seg wide" id="ckTabs" role="group" aria-label="見る向き"></div><div class="seg wide" id="ckPart" role="group" aria-label="大きく見る所"></div>
    <p class="hint" id="ckSay" role="status"></p><div class="cmp ck"><figure><div class="ckpic" id="ckA"><canvas></canvas></div><figcaption>参照画像</figcaption></figure><figure><div class="ckpic" id="ckB"><canvas></canvas><div class="pic3" id="ckSolid" hidden></div></div><figcaption>取り込み後</figcaption></figure></div>
    <div id="ckRate"></div>`, '<div class="acts" id="ckKinds" role="group" aria-label="どう直すか"></div><button class="btn" id="ckNo"></button><button class="btn" id="ckFix"></button><button class="btn main" id="ckYes">これでOK</button>');
  dlg.addEventListener('close', shut);
  const shot = () => now.shots[view], side = ['A', 'B'].map((k) => $(`#ck${k} > canvas`));
  // 細長い装備は、上・まん中・下（左・まん中・右）に寄って見られる。返り値：絵の中の、見せる範囲
  const long = (s) => Math.max(s.width, s.height) / Math.min(s.width, s.height) > 1.7;
  function range(s) { const { width: W, height: H } = s; if (!part || !long(s)) return [0, 0, W, H]; const L = Math.max(W, H), S = Math.min(W, H), l = Math.min(L, Math.max(S * 1.35, L * 0.4)), at = (L - l) * [0, 0, 0.5, 1][part]; return H > W ? [0, at, W, l] : [at, 0, l, H]; }
  function frame(c) { const s = shot(), [x, y, w, h] = range(s), k = Math.min(c.width / w, c.height / h); return { s, k, x: (c.width - w * k) / 2 - x * k, y: (c.height - h * k) / 2 - y * k }; }
  function paint() {
    if (view === 'solid') return; side.forEach((c, i) => {
      const r = c.parentElement.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2); c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr));
      const { s, k, x, y } = frame(c), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (i) g.drawImage(s.canvas, x, y, s.width * k, s.height * k); else { const p = pics.get(view), e = EDGE * Math.max(p.width, p.height), q = (s.width * k) / (p.width + e * 2); g.drawImage(p, x + e * q, y + e * q, p.width * q, p.height * q); }
      if (loop.length > 1) { g.beginPath(); loop.forEach(([u, v], n) => g[n ? 'lineTo' : 'moveTo'](x + u * s.width * k, y + v * s.height * k)); if (!drawing) g.closePath(); g.fillStyle = 'rgba(255, 77, 109, .16)'; if (!drawing) g.fill(); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 5 * dpr; g.stroke(); g.strokeStyle = '#ff4d6d'; g.lineWidth = 3 * dpr; g.stroke(); }
    });
  }
  async function draw() {
    const s = view === 'solid' ? null : shot(), seg = (el, list, on, key) => { el.innerHTML = list.map(([k, n]) => `<button data-${key}="${k}" aria-pressed="${on === k}" ${busy ? 'disabled' : ''}>${n}</button>`).join(''); };
    seg($('#ckTabs'), [...now.ids.map((k) => [k, names(k)]), ...(mode === 'see' ? [['solid', '回して見る']] : [])], view, 'ckview'); $('#ckPart').hidden = !s || !long(s); if (s) seg($('#ckPart'), ['全体', ...(s.height > s.width ? ['上', 'まん中', '下'] : ['左', 'まん中', '右'])].map((n, i) => [i, n]), part, 'ckpart');
    // 横長の装備は、せまい画面では上下に並べる
    const flat = (s || now.shots[now.ids[0]]), row = flat.width / flat.height > 1.2; dlg.querySelector('.ck').classList.toggle('row', row);
    dlg.querySelector('.ck').classList.toggle('draw', mode === 'fix' && !busy);
    $('#ckSay').textContent = busy ? '直しています…' : mode === 'fix' ? (loop.length > 2 ? '囲んだ所の、何を直しますか？ 囲み直すときは、もう一度なぞってください。' : `${say ? `${say} ` : ''}崩れている所を、指やマウスでぐるっと囲んでください。左右どちらの絵でも囲めます。`) : say || (view === 'solid' ? '指やマウスで回して、前・横・後ろを見てください。' : '崩れている所があれば、「修正する」を押してください。');
    $('#ckKinds').innerHTML = mode === 'fix' && loop.length > 2 && !busy ? [...KINDS, ...(raise && ['front', 'back'].includes(view) ? [RAISE] : [])].map(([k, n], i) => `<button class="btn ${i ? 'small' : 'main'}" data-ckkind="${k}">${n}</button>`).join('') : ''; $('#ckRate').innerHTML = mode === 'see' && drawRate ? drawRate(now.rate, marks.length) : '';
    $('#ckNo').textContent = mode === 'fix' ? '囲むのをやめる' : now.back ? '1つ前に戻す' : 'やめる'; $('#ckFix').textContent = marks.length ? '続けて修正する' : '修正する'; $('#ckFix').hidden = mode === 'fix'; for (const id of ['#ckNo', '#ckFix', '#ckYes']) $(id).disabled = busy; $('#ckYes').hidden = mode === 'fix';
    stop(); stop = () => {}; const box = $('#ckSolid'); box.hidden = !!s; side[1].hidden = !s; if (s) return paint();
    const g = side[0], r = g.parentElement.getBoundingClientRect(), p = goal || pics.get(now.ids[0]), k = Math.min(r.width / p.width, r.height / p.height) * 0.9; g.width = r.width * 2; g.height = r.height * 2; const x = g.getContext('2d'); x.scale(2, 2); x.drawImage(p, (r.width - p.width * k) / 2, (r.height - p.height * k) / 2, p.width * k, p.height * k);
    const mine = now, mesh = await solid(now.mesh); if (over || mine !== now || view !== 'solid') return; box.replaceChildren(); try { stop = compare(null, box, { mesh, rich: now.image, from }); } catch (e) { console.error(e); }
  }
  // 囲む。画面を離れても続くように、押した指を捕まえておく
  const at = (e, c) => { const r = c.getBoundingClientRect(), f = frame(c), d = c.width / r.width; return [((e.clientX - r.left) * d - f.x) / f.k / f.s.width, ((e.clientY - r.top) * d - f.y) / f.k / f.s.height]; };
  side.forEach((c) => {
    c.onpointerdown = (e) => { if (mode !== 'fix' || busy || !e.isPrimary) return; e.preventDefault(); c.setPointerCapture(e.pointerId); drawing = true; loop = [at(e, c)]; paint(); };
    c.onpointermove = (e) => { if (!drawing) return; const p = at(e, c), q = loop.at(-1); if (Math.hypot((p[0] - q[0]) * shot().width, (p[1] - q[1]) * shot().height) > 3) { loop.push(p); paint(); } };
    c.onpointerup = c.onpointercancel = () => { if (!drawing) return; drawing = false; const { width: W, height: H } = shot(), X = loop.map((p) => p[0] * W), Y = loop.map((p) => p[1] * H); if (loop.length < 6 || Math.max(...X) - Math.min(...X) < 8 || Math.max(...Y) - Math.min(...Y) < 8) { loop = []; say = '囲みが小さすぎます。'; } draw(); };
  });
  // 画面の割合（余白こみ）→ 絵の割合
  const poly = () => { const { pic: p } = shot(), e = EDGE * Math.max(p.width, p.height); return loop.map(([u, v]) => [(u * (p.width + e * 2) - e) / p.width, (v * (p.height + e * 2) - e) / p.height].map((n) => Math.round(n * 1000) / 1000)); };
  async function run(job) { busy = true; draw(); await new Promise((ok) => setTimeout(ok, 30)); try { await job(); } catch (e) { say = '直せませんでした。別の囲み方で試してください。'; console.error(e); } busy = false; if (!over) draw(); }
  dlg.querySelector('.dlg-body').onclick = $('#ckKinds').onclick = (e) => {
    if (busy) return; const b = e.target.closest('button'); if (!b) return; const { ckview, ckpart, ckkind } = b.dataset;
    if (ckview) { if (ckview !== view) { view = ckview; loop = []; part = 0; } return draw(); } if (ckpart) { part = Number(ckpart); return draw(); }
    if (ckkind) { const mark = { id: view, poly: poly(), kind: ckkind }; return run(async () => { const c = await ask({ mark }); if (over) return; take(c); say = c.say; loop = []; if (c.ok) { marks.push({ ...mark, kind: c.kind, ...(c.both ? { both: true } : {}), ...(c.more?.length ? { more: c.more } : {}) }); mode = 'see'; } }); }
  };
  $('#ckFix').onclick = () => { if (view === 'solid') view = now.ids[0]; mode = 'fix'; say = ''; loop = []; draw(); };
  $('#ckNo').onclick = () => { if (mode === 'fix') { mode = 'see'; say = ''; loop = []; return draw(); } if (now.back) return run(async () => { const c = await ask({ back: 1 }); if (over) return; take(c); marks.pop(); say = c.say; }); dlg.close(); };
  $('#ckYes').onclick = () => { const { mesh, image, rate } = now; end(); yes({ mesh, image, rate, marks }); };
  const ob = new ResizeObserver(() => { if (over || !side[0].isConnected) return ob.disconnect(); if (view !== 'solid') paint(); }); ob.observe($('#ckA')); draw();
}
