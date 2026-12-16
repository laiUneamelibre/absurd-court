// =============================================================
//  請你站好 ‧ 肢體測謊儀（肢體辨識）
//  使用 Google MediaPipe Pose Landmarker，在瀏覽器裡即時辨識 33 個身體關節點。
//  沒有鏡頭或載入失敗時，會自動切換成「示範被告」模式。
// =============================================================
import { CONFIG } from './config.js';
import { bodyShape, coverage, pickChar, hash, SPRINKLE } from './ascii.js';

// 關節點編號（MediaPipe 規格）
const P = { nose: 0, lEar: 7, rEar: 8, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28 };
export const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const KEY_POINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24];
const VIS = 0.5; // 可見度門檻

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- 畫面顏色與字型（想換顏色改這裡，和 css/style.css 的 :root 一致） ----------
const INK = '#111111';
const NEON = '#39ff14'; // 螢光綠
const NEON_DARK = '#0b8a00'; // 深綠（細線用，淺底上才看得到）
const SILVER = '#8a9096'; // 銀灰
const MONO = '"Courier Prime", "Courier New", Consolas, Menlo, monospace'; // 文字人形用（要等寬）
const ZH = '"Huninn", "LXGW WenKai TC", "PingFang TC", "Microsoft JhengHei", sans-serif'; // 圓圓的粉圓體

// ---------- 選擇鏡頭 ----------
export const CAMERA_KEY = 'absurdCourt.camera.v1';
// 名稱裡有這些字的，通常是手機或虛擬鏡頭，比較容易斷線
const VIRTUAL_CAM = /virtual|phone|手機|連結|link|droidcam|camo|iriun|ivcam|epoccam|obs|snap camera|nvidia broadcast/i;

export function savedCamera() {
  try { return localStorage.getItem(CAMERA_KEY) || ''; } catch (e) { return ''; }
}
export function saveCamera(id) {
  try { if (id) localStorage.setItem(CAMERA_KEY, id); else localStorage.removeItem(CAMERA_KEY); } catch (e) { /* 略過 */ }
}
export async function listCameras() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput');
  } catch (e) { return []; }
}
async function preferRealCamera(stream) {
  const track = stream.getVideoTracks()[0];
  if (!track || !VIRTUAL_CAM.test(track.label || '')) return stream;
  const cams = await listCameras();
  const real = cams.find((d) => d.label && !VIRTUAL_CAM.test(d.label));
  if (!real) return stream;
  try {
    const better = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: real.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    stream.getTracks().forEach((t) => t.stop());
    console.info(`改用內建鏡頭：${real.label}`);
    return better;
  } catch (e) {
    console.warn('內建鏡頭打不開，繼續用原本的', e);
    return stream;
  }
}

// 把鏡頭錯誤翻成看得懂的原因（會顯示在畫面左下角）
function cameraErrorText(err) {
  const n = err?.name || '';
  if (!window.isSecureContext) return '網址不安全，請用 http://127.0.0.1:5500 打開';
  if (n === 'NotAllowedError' || n === 'SecurityError') return '相機權限被拒絕：檢查瀏覽器網址列的相機圖示，和 Windows 設定 → 隱私權 → 相機';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return '找不到鏡頭：檢查鏡頭有沒有插好';
  if (n === 'NotReadableError' || n === 'AbortError') return '鏡頭被其他程式佔用：關掉視訊會議、相機 App 或其他瀏覽器分頁後重新整理';
  if (n === 'NoMedia') return '這個瀏覽器不支援鏡頭，請用 Chrome 或 Edge';
  return `鏡頭無法使用（${n || err?.message || '未知原因'}）`;
}

export class Tracker {
  constructor({ video, canvas, onStatus }) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onStatus = onStatus || (() => {});
    this.mode = 'loading'; // 'camera' | 'demo'
    this.style = 'idle'; // 'idle' | 'scan'
    this.landmarker = null;
    this.poses = []; // 目前畫面中的所有人（已平滑、已鏡像）
    this.smooth = null;
    this.prev = null;
    this.lastT = 0;
    this.lastVideoTime = -1;
    this.rec = null;
    this.live = { present: false, people: 0, armsUp: 0, lean: 0, motion: 0, size: 0, still: 0, cx: 0.5, cy: 0.5 };
    this.demoScript = null;
    this._loop = this._loop.bind(this);
  }

  // ---------- 啟動 ----------
  async start() {
    const wantDemo = CONFIG.FORCE_DEMO || new URLSearchParams(location.search).has('demo');
    if (wantDemo) return this._useDemo('示範模式');
    try {
      this.onStatus('正在開啟鏡頭…');
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no-media'), { name: 'NoMedia' });
      let stream;
      const saved = savedCamera();
      const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: saved ? { ...size, deviceId: { exact: saved } } : { ...size, facingMode: 'user' },
          audio: false,
        });
      } catch (first) {
        // 選過的鏡頭不見了，或鏡頭不支援指定的解析度：改用最簡單的設定再試一次
        if (first.name === 'NotAllowedError' || first.name === 'SecurityError') throw first;
        console.warn('第一次開鏡頭失敗，改用簡單設定再試', first);
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      // 沒有手動選過鏡頭時，避開手機或虛擬鏡頭，優先用電腦內建／USB 鏡頭
      if (!saved) stream = await preferRealCamera(stream);
      this.deviceId = stream.getVideoTracks()[0]?.getSettings?.().deviceId || '';
      this.video.srcObject = stream;
      this.video.style.transform = CONFIG.MIRROR ? 'scaleX(-1)' : 'none';
      this.video.muted = true;
      await this.video.play();
    } catch (err) {
      console.warn('鏡頭無法使用：', err);
      return this._useDemo(cameraErrorText(err));
    }
    try {
      this.onStatus('正在載入肢體測謊儀（第一次會比較久）…');
      this.landmarker = await this._loadModel();
    } catch (err) {
      console.warn('辨識模型載入失敗：', err);
      this.video.srcObject?.getTracks().forEach((t) => t.stop());
      return this._useDemo(`鏡頭有開，但辨識模型載入失敗（${String(err?.message || err).slice(0, 60)}）`);
    }
    this.mode = 'camera';
    this.onStatus('');
    requestAnimationFrame(this._loop);
    return this.mode;
  }

  async _loadModel() {
    const abs = (p) => new URL(p, document.baseURI).href;
    let vision;
    let wasm;
    try {
      vision = await import(abs(CONFIG.MEDIAPIPE_LOCAL));
      wasm = abs(CONFIG.MEDIAPIPE_WASM_LOCAL);
    } catch (e) {
      console.warn('本機 MediaPipe 載入失敗，改用 CDN', e);
      vision = await import(CONFIG.MEDIAPIPE_CDN);
      wasm = CONFIG.MEDIAPIPE_WASM_CDN;
    }
    const { PoseLandmarker, FilesetResolver } = vision;
    const fileset = await FilesetResolver.forVisionTasks(wasm);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: abs(CONFIG.MODEL_PATHS[CONFIG.POSE_MODEL] || CONFIG.MODEL_PATHS.full), delegate },
      runningMode: 'VIDEO',
      numPoses: CONFIG.MAX_POSES,
      minPoseDetectionConfidence: CONFIG.MIN_DETECTION,
      minPosePresenceConfidence: CONFIG.MIN_DETECTION,
      minTrackingConfidence: CONFIG.MIN_TRACKING,
    });
    try {
      return await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch (e) {
      console.warn('GPU 不可用，改用 CPU', e);
      return await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
    }
  }

  _useDemo(msg) {
    this.mode = 'demo';
    this.video.style.display = 'none';
    this.onStatus('');
    this.demoNote = msg;
    requestAnimationFrame(this._loop);
    return this.mode;
  }

  setStyle(style) { this.style = style; }

  // ---------- 主迴圈 ----------
  _loop(now) {
    requestAnimationFrame(this._loop);
    let raw = null;
    if (this.mode === 'camera') {
      const v = this.video;
      if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = v.currentTime;
        try {
          const res = this.landmarker.detectForVideo(v, now);
          raw = (res.landmarks || []).map((lm) => lm.map((p) => ({ x: CONFIG.MIRROR ? 1 - p.x : p.x, y: p.y, v: p.visibility ?? 1 })));
        } catch (e) { console.warn(e); }
      }
    } else if (this.mode === 'demo') {
      raw = demoPoses(now / 1000, this.demoScript);
    }
    if (raw) this._update(raw, now);
    this._draw(now);
  }

  _aspect() {
    if (this.mode === 'camera' && this.video.videoWidth) return this.video.videoWidth / this.video.videoHeight;
    return 16 / 9;
  }

  _update(raw, now) {
    // 依肩寬排序，最大的那個人就是「主被告」
    const aspect = this._aspect();
    const sw = (lm) => Math.hypot((lm[11].x - lm[12].x) * aspect, lm[11].y - lm[12].y);
    raw.sort((a, b) => sw(b) - sw(a));
    const main = raw[0];
    // 平滑處理：讓骨架不會抖
    if (main) {
      const a = CONFIG.SMOOTHING;
      if (!this.smooth) this.smooth = main.map((p) => ({ ...p }));
      else this.smooth = this.smooth.map((s, i) => ({ x: s.x + (main[i].x - s.x) * a, y: s.y + (main[i].y - s.y) * a, v: s.v + (main[i].v - s.v) * a }));
    } else {
      this.smooth = null;
    }
    this.poses = this.smooth ? [this.smooth, ...raw.slice(1)] : [];

    const dt = this.lastT ? clamp((now - this.lastT) / 1000, 1 / 60, 0.2) : 0.033;
    this.lastT = now;
    const f = this.smooth ? frameFeatures(this.smooth, this.prev, dt, aspect) : null;
    this.prev = this.smooth ? this.smooth.map((p) => ({ ...p })) : null;

    // 給畫面上的即時數值條用
    const k = 0.15;
    const L = this.live;
    L.present = !!f;
    L.people = raw.length;
    if (f) {
      L.armsUp += ((f.bothUp ? 1 : f.oneUp ? 0.55 : 0) - L.armsUp) * k;
      L.lean += (f.lean - L.lean) * k;
      L.motion += (f.speed - L.motion) * k;
      L.size += (f.size - L.size) * k;
      L.still += ((f.speed < 0.25 ? 1 : 0) - L.still) * k;
      const m = this.smooth;
      L.cx += ((m[11].x + m[12].x) / 2 - L.cx) * 0.3;
      L.cy += ((m[11].y + m[12].y) / 2 - L.cy) * 0.3;
    }

    if (this.rec) this._accumulate(f, raw.length);
  }

  // ---------- 證據蒐集（分析的 10 秒） ----------
  beginRecording() {
    this.rec = { frames: 0, person: 0, multi: 0, maxPeople: 0, sums: {}, n: {}, motionPeak: 0, best: null, bestScore: -1, t0: performance.now() };
    if (this.mode === 'demo') this.demoScript = makeDemoScript();
  }

  _accumulate(f, people) {
    const r = this.rec;
    r.frames++;
    r.maxPeople = Math.max(r.maxPeople, people);
    if (people >= 2) r.multi++;
    if (!f) return;
    r.person++;
    const add = (k, v) => { r.sums[k] = (r.sums[k] || 0) + v; r.n[k] = (r.n[k] || 0) + 1; };
    ['bothUp', 'oneUp', 'tpose', 'crossed', 'hips', 'face', 'low'].forEach((k) => add(k, f[k] ? 1 : 0));
    add('lean', f.lean);
    add('leanAbs', Math.abs(f.lean));
    if (f.headTilt !== null) { add('headTilt', f.headTilt); add('headTiltAbs', Math.abs(f.headTilt)); }
    add('speed', f.speed);
    add('still', f.speed < 0.25 ? 1 : 0);
    add('size', f.size);
    add('offCenter', f.offCenter);
    r.motionPeak = Math.max(r.motionPeak, f.speed);
    // 最戲劇化的一幀，存成「姿勢存證」
    const drama = f.speed * 0.6 + (f.bothUp ? 1.2 : 0) + (f.oneUp ? 0.6 : 0) + (f.tpose ? 1.3 : 0) + (f.crossed ? 1 : 0) + Math.abs(f.lean) / 15;
    if (drama > r.bestScore) {
      r.bestScore = drama;
      r.best = this.smooth.slice(0, 29).map((p) => [round3(p.x), round3(p.y), round3(p.v)]);
    }
  }

  stopRecording() {
    const r = this.rec;
    this.rec = null;
    if (!r) return null;
    const avg = (k) => (r.n[k] ? r.sums[k] / r.n[k] : 0);
    const seconds = Math.round((performance.now() - r.t0) / 1000);
    return {
      seconds,
      demo: this.mode === 'demo',
      presence: r.frames ? r.person / r.frames : 0,
      multi: r.frames ? r.multi / r.frames : 0,
      maxPeople: r.maxPeople,
      bothUp: avg('bothUp'),
      oneUp: avg('oneUp'),
      tpose: avg('tpose'),
      crossed: avg('crossed'),
      hips: avg('hips'),
      face: avg('face'),
      low: avg('low'),
      lean: avg('lean'),
      leanAbs: avg('leanAbs'),
      headTilt: avg('headTilt'),
      headTiltAbs: avg('headTiltAbs'),
      motion: avg('speed'),
      motionPeak: r.motionPeak,
      still: avg('still'),
      size: avg('size'),
      offCenter: avg('offCenter'),
      figure: r.best,
    };
  }

  // ---------- 繪圖 ----------
  _draw(now) {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    // 影像以 object-fit: cover 顯示，換算關節點位置
    const vw = this.mode === 'camera' ? this.video.videoWidth || 16 : 16;
    const vh = this.mode === 'camera' ? this.video.videoHeight || 9 : 9;
    const s = Math.max(w / vw, h / vh);
    const ox = (w - vw * s) / 2;
    const oy = (h - vh * s) / 2;
    const map = (p) => ({ x: p.x * vw * s + ox, y: p.y * vh * s + oy, v: p.v });
    this.view = { vw, vh, s, ox, oy };

    const scan = this.style === 'scan';
    const people = this.poses.map((lm) => {
      const px = lm.map(map);
      return { px, shape: bodyShape(px, VIS) };
    }).filter((p) => p.shape);

    // 1. 人：文字人形（預設）或骨架線
    if (CONFIG.CAM_LOOK === 'video') this._drawBones(g, people, scan);
    else this._drawAscii(g, w, h, people, now, scan);
    // 2. 主被告的座標十字線（螢光綠光線）
    // （原本有一條發光的十字線，看起來太像科技介面，已拿掉；函式 drawCrosshair 還留在下面，想用再打開）
    // if (people[0]) drawCrosshair(g, people[0], w, h, now, scan);
    // 3. 每個人的螢光綠標籤框
    people.forEach((p, i) => drawTag(g, p, i, scan, now, w, h));
  }

  // 文字人形：身體範圍內用字元填滿，字的濃淡跟著鏡頭畫面的明暗走
  _drawAscii(g, w, h, people, now, scan) {
    if (!people.length) return;
    const fs = clamp(Math.round(Math.min(w, h * 1.6) / 92), 8, 16); // 字的大小
    const cw = fs * 0.62;
    const ch = fs * 0.98;
    const cols = Math.ceil(w / cw);
    const rows = Math.ceil(h / ch);
    const lum = this.mode === 'camera' ? this._sample(cols, rows, w, h) : null;
    const used = new Uint8Array(cols * rows); // 兩個人重疊時，一格只畫一次
    const tick = now / 1000;
    const accents = [];
    g.textBaseline = 'top';
    g.font = `700 ${fs}px ${MONO}`;
    people.forEach(({ shape }, idx) => {
      const [x0, y0, x1, y1] = shape.box;
      const c0 = Math.max(0, Math.floor(x0 / cw)), c1 = Math.min(cols - 1, Math.ceil(x1 / cw));
      const r0 = Math.max(0, Math.floor(y0 / ch)), r1 = Math.min(rows - 1, Math.ceil(y1 / ch));
      g.fillStyle = idx === 0 ? INK : 'rgba(17,17,17,.5)';
      for (let r = r0; r <= r1; r++) {
        for (let col = c0; col <= c1; col++) {
          const k = r * cols + col;
          if (used[k]) continue;
          const cov = coverage(shape, (col + 0.5) * cw, (r + 0.5) * ch);
          if (cov <= 0) continue;
          used[k] = 1;
          const hv = hash(col, r);
          if (idx === 0 && cov > 0.3 && hv < (scan ? 0.05 : 0.028)) { accents.push([col, r]); continue; }
          let d;
          if (lum) {
            const dark = 1 - lum[k * 4] / 255; // 越暗字越濃
            d = 0.3 + dark * 0.75 + (hv - 0.5) * 0.12;
          } else {
            d = 0.45 + cov * 0.4 + (hv - 0.5) * 0.25 + Math.sin(col * 0.5 + r * 0.35 + tick * 2) * 0.08;
          }
          if (cov < 0.2) d = Math.min(d, 0.35 + hv * 0.15); // 邊緣淡一點，像海報的毛邊
          g.fillText(pickChar(clamp(d)), col * cw, r * ch);
        }
      }
    });
    // 螢光綠底的中文小字（像用螢光筆標起來）
    g.font = `400 ${Math.round(fs * 0.86)}px ${ZH}`;
    const blink = Math.floor(now / 500);
    accents.forEach(([col, r]) => {
      const i = Math.floor(hash(r, col + (scan ? blink : 0)) * SPRINKLE.length);
      g.fillStyle = NEON;
      g.fillRect(col * cw - fs * 0.12, r * ch, fs * 0.92, ch);
      g.fillStyle = INK;
      g.fillText(SPRINKLE[i], col * cw - fs * 0.1, r * ch + fs * 0.05);
    });
  }

  // 把鏡頭畫面縮成和文字格子一樣大，讀出每一格的亮度
  _sample(cols, rows, w, h) {
    const v = this.video;
    if (!v.videoWidth) return null;
    if (!this.sampler) {
      this.sampler = document.createElement('canvas');
      this.sctx = this.sampler.getContext('2d', { willReadFrequently: true });
    }
    const sc = this.sctx;
    if (!sc) return null;
    if (this.sampler.width !== cols || this.sampler.height !== rows) { this.sampler.width = cols; this.sampler.height = rows; }
    const { vw, vh, s, ox, oy } = this.view;
    sc.setTransform(cols / w, 0, 0, rows / h, 0, 0);
    if (CONFIG.MIRROR) { sc.translate(w, 0); sc.scale(-1, 1); }
    sc.filter = 'grayscale(1) contrast(1.35)';
    sc.drawImage(v, ox, oy, vw * s, vh * s);
    try { return sc.getImageData(0, 0, cols, rows).data; } catch (e) { return null; }
  }

  // 原本的骨架線（後台把「鏡頭畫面風格」改成「真實畫面＋骨架」時使用）
  _drawBones(g, people, scan) {
    people.forEach(({ px: lm }, idx) => {
      const main = idx === 0;
      g.lineCap = 'round';
      g.lineWidth = scan && main ? 5 : 3;
      g.strokeStyle = main ? (scan ? NEON : '#ffffff') : 'rgba(255,255,255,.55)';
      for (const [a, b] of BONES) {
        if (lm[a].v < VIS || lm[b].v < VIS) continue;
        g.beginPath(); g.moveTo(lm[a].x, lm[a].y); g.lineTo(lm[b].x, lm[b].y); g.stroke();
      }
      if (lm[0].v > VIS && lm[11].v > VIS && lm[12].v > VIS) {
        const r = Math.max(8, dist(lm[11], lm[12]) * 0.32);
        g.beginPath(); g.arc(lm[0].x, lm[0].y, r, 0, Math.PI * 2); g.stroke();
      }
      g.fillStyle = main ? NEON : 'rgba(255,255,255,.7)';
      for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
        if (lm[i].v < VIS) continue;
        g.fillRect(lm[i].x - 4, lm[i].y - 4, 8, 8);
      }
    });
  }
}

// 座標十字線：穿過主被告身體中心的螢光綠光線，交會處有光暈（參考 THE COORDINATE 海報）
function drawCrosshair(g, person, w, h, now, scan) {
  const { x, y } = person.shape.center;
  const a = scan ? 1 : 0.55;
  const pulse = 0.85 + Math.sin(now / 260) * 0.15;
  g.save();
  // 寬的光暈
  g.globalAlpha = 0.28 * a;
  g.strokeStyle = NEON;
  g.lineWidth = 16;
  line(g, x, 0, x, h); line(g, 0, y, w, y);
  // 細的亮線
  g.globalAlpha = 0.95 * a;
  g.lineWidth = 3;
  g.shadowColor = NEON;
  g.shadowBlur = 14;
  line(g, x, 0, x, h); line(g, 0, y, w, y);
  g.shadowBlur = 0;
  g.strokeStyle = NEON_DARK; // 中間一條深綠細線，淺色底上才看得清楚
  g.lineWidth = 1;
  line(g, x, 0, x, h); line(g, 0, y, w, y);
  // 交會處的光
  const R = (scan ? 70 : 46) * pulse;
  const grad = g.createRadialGradient(x, y, 0, x, y, R);
  grad.addColorStop(0, 'rgba(240,255,230,.95)');
  grad.addColorStop(0.25, 'rgba(57,255,20,.7)');
  grad.addColorStop(1, 'rgba(57,255,20,0)');
  g.globalAlpha = a;
  g.fillStyle = grad;
  g.fillRect(x - R, y - R, R * 2, R * 2);
  // 頭頂一條細細的銀灰線
  g.globalAlpha = 0.8 * a;
  g.strokeStyle = SILVER;
  g.lineWidth = 1;
  const hy = person.shape.head[1] - person.shape.head[2];
  line(g, 0, hy, w, hy);
  g.restore();
}

function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }

// 標籤框：黑色細框＋上方歪歪的螢光綠貼紙
function drawTag(g, person, idx, scan, now, w, h) {
  const [bx0, by0, bx1, by1] = person.shape.box;
  const pad = person.shape.sw * 0.12;
  const x1 = clamp(bx0 - pad, 2, w - 2), x2 = clamp(bx1 + pad, 2, w - 2);
  const y1 = clamp(by0 - pad, 24, h - 2), y2 = clamp(by1 + pad, 2, h - 2);
  if (x2 - x1 < 10 || y2 - y1 < 10) return;
  const main = idx === 0;
  g.save();
  g.globalAlpha = main ? 1 : 0.7;
  // 一條黑色的框，像用筆隨手框起來的
  g.strokeStyle = INK;
  g.lineWidth = main ? 2.5 : 1.5;
  g.lineJoin = 'round';
  g.strokeRect(x1, y1, x2 - x1, y2 - y1);
  const label = main ? (scan ? '就是你！別動' : '被告就是你') : `路人 ${idx}（先放過你）`;
  g.font = `400 14px ${ZH}`;
  const tw = g.measureText(label).width + 14;
  // 標籤歪歪的，像隨手貼上去的貼紙
  g.save();
  g.translate(x1, y1);
  g.rotate(main ? -0.05 : 0.04);
  g.fillStyle = INK;
  g.fillRect(-2, -24, tw + 2, 24);
  g.fillStyle = NEON;
  g.fillRect(-1, -23, tw, 22);
  g.fillStyle = INK;
  g.textBaseline = 'middle';
  g.fillText(label, 7, -11);
  g.restore();
  g.restore();
}

// ---------- 單幀特徵計算 ----------
function frameFeatures(lm, prev, dt, aspect) {
  const q = lm.map((p) => ({ x: p.x * aspect, y: p.y, v: p.v })); // 換成等比例座標
  const ok = (i) => q[i].v > VIS;
  if (!ok(P.lSh) || !ok(P.rSh)) return null;
  const lSh = q[P.lSh], rSh = q[P.rSh];
  const sw = Math.max(0.02, dist(lSh, rSh));
  const sh = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 };
  const hipsOk = ok(P.lHip) && ok(P.rHip);
  const hip = hipsOk ? { x: (q[P.lHip].x + q[P.rHip].x) / 2, y: (q[P.lHip].y + q[P.rHip].y) / 2 } : null;
  const lw = ok(P.lWr) ? q[P.lWr] : null;
  const rw = ok(P.rWr) ? q[P.rWr] : null;
  const headY = ok(P.nose) ? q[P.nose].y : sh.y - sw * 0.7;

  const lUp = lw && lw.y < headY;
  const rUp = rw && rw.y < headY;
  const bothUp = !!(lUp && rUp);
  const oneUp = !!(lUp !== rUp && (lUp || rUp));

  const tpose = !!(lw && rw && Math.abs(lw.y - lSh.y) < sw * 0.4 && Math.abs(rw.y - rSh.y) < sw * 0.4 && Math.abs(lw.x - rw.x) > sw * 2.6);

  const side = (p, ref) => Math.sign(p.x - ref);
  const crossed = !!(lw && rw && side(lw, sh.x) === -side(lSh, sh.x) && side(rw, sh.x) === -side(rSh, sh.x) &&
    lw.y > sh.y && rw.y > sh.y && lw.y < sh.y + sw * 1.6 && rw.y < sh.y + sw * 1.6);

  let hips = false;
  if (hipsOk && lw && rw && ok(P.lEl) && ok(P.rEl)) {
    const nearL = Math.min(dist(lw, q[P.lHip]), dist(lw, q[P.rHip])) < sw * 0.55;
    const nearR = Math.min(dist(rw, q[P.lHip]), dist(rw, q[P.rHip])) < sw * 0.55;
    const elbowsOut = Math.abs(q[P.lEl].x - sh.x) > sw * 0.75 && Math.abs(q[P.rEl].x - sh.x) > sw * 0.75;
    hips = nearL && nearR && elbowsOut;
  }

  const face = !!(ok(P.nose) && ((lw && dist(lw, q[P.nose]) < sw * 0.6) || (rw && dist(rw, q[P.nose]) < sw * 0.6)));

  // 身體傾斜：有臀部用軀幹，沒有就用肩膀斜度
  let lean;
  if (hip) lean = (Math.atan2(sh.x - hip.x, hip.y - sh.y) * 180) / Math.PI;
  else {
    const L = lSh.x < rSh.x ? lSh : rSh, R = lSh.x < rSh.x ? rSh : lSh;
    lean = (Math.atan2(R.y - L.y, R.x - L.x) * 180) / Math.PI;
  }
  lean = -lean; // 正值 = 往畫面左邊倒

  let headTilt = null;
  if (ok(P.lEar) && ok(P.rEar)) {
    const a = q[P.lEar], b = q[P.rEar];
    const L = a.x < b.x ? a : b, R = a.x < b.x ? b : a;
    headTilt = (Math.atan2(R.y - L.y, R.x - L.x) * 180) / Math.PI;
  }

  // 躁動指數：關節每秒移動了幾個「肩寬」
  let speed = 0;
  if (prev && dt > 0) {
    let s = 0, n = 0;
    for (const i of KEY_POINTS) {
      if (q[i].v > VIS && prev[i].v > VIS) {
        s += Math.hypot(q[i].x - prev[i].x * aspect, q[i].y - prev[i].y) / sw / dt;
        n++;
      }
    }
    speed = n ? Math.min(8, s / n) : 0;
  }

  return {
    bothUp, oneUp, tpose, crossed, hips, face, lean, headTilt, speed,
    size: clamp(sw / aspect), // 肩寬佔畫面寬度的比例
    low: sh.y > 0.58,
    offCenter: Math.abs(sh.x / aspect - 0.5),
  };
}

// =============================================================
//  示範被告（沒有鏡頭時使用）
// =============================================================
const ACTIONS = ['wave', 'bothUp', 'lean', 'tpose', 'dance', 'still', 'cross', 'hips', 'squat', 'tilt'];

function makeDemoScript() {
  const pick = () => ACTIONS[Math.floor(Math.random() * ACTIONS.length)];
  const main = pick();
  return { t0: performance.now() / 1000, seq: [main, main, pick(), main], friend: Math.random() < 0.12, drift: (Math.random() - 0.5) * 0.25 };
}

function demoPoses(t, script) {
  let action = 'idle';
  let drift = 0;
  if (script) {
    const k = Math.floor((t - script.t0) / 2.6) % script.seq.length;
    action = script.seq[Math.max(0, k)];
    drift = script.drift;
  } else {
    action = Math.floor(t / 4) % 3 === 0 ? 'wave' : 'idle';
  }
  const poses = [demoFigure(t, action, 0.5 + drift, 1)];
  if (script?.friend) poses.push(demoFigure(t + 1.3, 'dance', 0.22, 0.75));
  return poses;
}

function demoFigure(t, action, cx, scale) {
  const sway = Math.sin(t * 1.3) * 0.006;
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.3, v: 0.2 }));
  const set = (i, dx, y) => { lm[i] = { x: cx + dx * scale + sway, y: 0.15 + (y - 0.15) * scale, v: 0.95 }; };
  let tilt = 0, lean = 0, dy = 0;
  if (action === 'lean') lean = Math.sin(t * 0.8) > 0 ? 0.06 : -0.05;
  if (action === 'tilt') tilt = 0.022;
  if (action === 'squat') dy = 0.22;
  if (action === 'dance') { lean = Math.sin(t * 7) * 0.03; dy = Math.abs(Math.sin(t * 7)) * 0.04; }
  set(0, lean * 1.6, 0.27 + dy);
  set(7, -0.022 + lean * 1.6, 0.27 + dy - tilt);
  set(8, 0.022 + lean * 1.6, 0.27 + dy + tilt);
  set(11, -0.072 + lean, 0.39 + dy);
  set(12, 0.072 + lean, 0.39 + dy);
  set(23, -0.045, 0.64 + dy * 0.6);
  set(24, 0.045, 0.64 + dy * 0.6);
  set(25, -0.05, 0.8 + dy * 0.2);
  set(26, 0.05, 0.8 + dy * 0.2);
  set(27, -0.05, 0.94);
  set(28, 0.05, 0.94);
  // 手臂
  const arm = (side, el, wr) => { set(side ? 14 : 13, el[0], el[1] + dy); set(side ? 16 : 15, wr[0], wr[1] + dy); };
  const w = Math.sin(t * 9);
  switch (action) {
    case 'wave': arm(0, [-0.1, 0.5], [-0.1, 0.6]); arm(1, [0.13, 0.3], [0.15 + w * 0.04, 0.17]); break;
    case 'bothUp': arm(0, [-0.11, 0.28], [-0.09 + w * 0.01, 0.14]); arm(1, [0.11, 0.28], [0.09 - w * 0.01, 0.14]); break;
    case 'tpose': arm(0, [-0.16, 0.39], [-0.25, 0.39]); arm(1, [0.16, 0.39], [0.25, 0.39]); break;
    case 'cross': arm(0, [-0.09, 0.5], [0.05, 0.46]); arm(1, [0.09, 0.5], [-0.05, 0.47]); break;
    case 'hips': arm(0, [-0.14, 0.52], [-0.05, 0.63]); arm(1, [0.14, 0.52], [0.05, 0.63]); break;
    case 'dance': arm(0, [-0.13, 0.36 + w * 0.08], [-0.15, 0.24 + w * 0.15]); arm(1, [0.13, 0.42 - w * 0.08], [0.16, 0.34 - w * 0.15]); break;
    default: arm(0, [-0.09 + lean, 0.52], [-0.09 + lean, 0.63]); arm(1, [0.09 + lean, 0.52], [0.09 + lean, 0.63]);
  }
  return lm;
}

const round3 = (v) => Math.round(v * 1000) / 1000;

// 測試用（不影響作品）
export const _test = { frameFeatures, demoPoses, makeDemoScript };
