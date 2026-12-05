import { SITE_ROOT } from './config.js';
// ホログラムキャラクター：ポーズ切替時にデジタル（ブロック復号 + グリッチ）演出で画像を差し替える

export const POSE_LABELS = {
  welcome: 'WELCOME / 案内',
  thinking: 'THINKING / 考え中',
  searching: 'SEARCHING / DB検索中',
  solved: 'SOLVED / 分かった',
  present: 'PRESENT / 情報提示',
  ok: 'COMPLETE / 完了',
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Hologram {
  constructor(canvas, { poses, onPoseShown }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.images = {};
    this.covers = {};
    this.pose = null;
    this.pending = null;
    this.animating = false;
    this.onPoseShown = onPoseShown;
    this.ready = Promise.all(
      poses.map((p) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = `${SITE_ROOT}img/pose-${p}.jpg`;
        this.images[p] = img;
      })),
    );
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.scheduleIdleGlitch();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.covers = {};
    if (this.pose && !this.animating) this.ctx.drawImage(this.cover(this.pose), 0, 0);
  }

  // 画像を canvas サイズに object-fit: cover（上寄せ）で描いたオフスクリーンを返す
  cover(pose) {
    if (this.covers[pose]) return this.covers[pose];
    const { width: W, height: H } = this.canvas;
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const img = this.images[pose];
    if (img?.naturalWidth) {
      const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      off.getContext('2d').drawImage(img, (W - dw) / 2, Math.min(0, (H - dh) * 0.15), dw, dh);
    }
    this.covers[pose] = off;
    return off;
  }

  async setPose(pose) {
    if (!this.images[pose]) return;
    await this.ready;
    if (!this.canvas.width) this.resize();
    if (this.animating) { this.pending = pose; return; }
    if (pose === this.pose) return;
    const from = this.pose;
    this.pose = pose;
    this.onPoseShown?.(pose);
    if (!from || reduceMotion) {
      this.ctx.drawImage(this.cover(pose), 0, 0);
    } else {
      await this.transition(this.cover(from), this.cover(pose));
    }
    if (this.pending && this.pending !== this.pose) {
      const next = this.pending; this.pending = null; this.setPose(next);
    } else {
      this.pending = null;
    }
  }

  transition(A, B, duration = 950) {
    this.animating = true;
    const ctx = this.ctx;
    const { width: W, height: H } = this.canvas;
    const bs = Math.max(10, Math.round(Math.min(W, H) / 34));
    const cols = Math.ceil(W / bs);
    const rows = Math.ceil(H / bs);
    // 上から下へ走査しつつランダムに復号されるしきい値
    const thr = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) thr[y * cols + x] = Math.random() * 0.55 + (y / rows) * 0.45;
    }
    const slices = Array.from({ length: 7 }, () => ({ y: Math.random() * H, h: 4 + Math.random() * H * 0.06, dx: (Math.random() - 0.5) * W * 0.18 }));

    return new Promise((resolve) => {
      const t0 = performance.now();
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        const p = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // easeInOutQuad
        const k = Math.sin(Math.PI * t);

        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.filter = 'none';
        ctx.drawImage(A, 0, 0);

        // ブロック単位で新しい画像へ復号
        ctx.fillStyle = 'rgba(61,255,180,0.55)';
        for (let i = 0; i < thr.length; i++) {
          const v = thr[i];
          if (v > p + 0.02) continue;
          const x = (i % cols) * bs;
          const y = Math.floor(i / cols) * bs;
          ctx.drawImage(B, x, y, bs, bs, x, y, bs, bs);
          if (v > p - 0.07) ctx.fillRect(x, y, bs, bs); // 復号の最前線を発光させる
        }

        // 横スライスのズレ
        for (const s of slices) {
          if (Math.random() < 0.6) {
            const dx = s.dx * k * (0.5 + Math.random());
            ctx.drawImage(this.canvas, 0, s.y, W, s.h, dx, s.y, W, s.h);
          }
        }

        // 色収差
        if (k > 0.25) {
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.28 * k;
          ctx.filter = 'hue-rotate(120deg) saturate(2.5)';
          ctx.drawImage(this.canvas, 10 * k, 0);
          ctx.filter = 'hue-rotate(-90deg) saturate(2.5)';
          ctx.drawImage(this.canvas, -10 * k, 0);
          ctx.filter = 'none';
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }

        // ノイズライン
        ctx.fillStyle = `rgba(160,255,235,${0.35 * k})`;
        for (let i = 0; i < 5; i++) ctx.fillRect(0, Math.random() * H, W, Math.random() * 2 + 1);

        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          ctx.drawImage(B, 0, 0);
          this.animating = false;
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  }

  // 待機中もときどき小さくノイズを走らせる
  scheduleIdleGlitch() {
    if (reduceMotion) return;
    setTimeout(() => {
      if (this.pose && !this.animating && document.visibilityState === 'visible') this.microGlitch();
      this.scheduleIdleGlitch();
    }, 3500 + Math.random() * 5000);
  }

  microGlitch() {
    const ctx = this.ctx;
    const { width: W, height: H } = this.canvas;
    const base = this.cover(this.pose);
    let n = 0;
    const step = () => {
      if (this.animating) return;
      ctx.drawImage(base, 0, 0);
      if (n++ < 6) {
        for (let i = 0; i < 3; i++) {
          const y = Math.random() * H;
          const h = 3 + Math.random() * 20;
          ctx.drawImage(base, 0, y, W, h, (Math.random() - 0.5) * 30, y, W, h);
        }
        setTimeout(() => requestAnimationFrame(step), 40);
      }
    };
    step();
  }
}
