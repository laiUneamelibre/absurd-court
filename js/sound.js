// =============================================================
//  請你站好 ‧ 音效（全部用 Web Audio 即時合成，沒有任何音檔、沒有版權問題）
// =============================================================
import { CONFIG } from './config.js';

let ctx = null;
let master = null;
let enabled = CONFIG.SOUND;
let hum = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setSound(on) {
  enabled = on;
  if (!on) { stopHum(); window.speechSynthesis?.cancel(); }
}
export const soundOn = () => enabled;

const ready = () => enabled && ctx && master;

function tone({ freq = 440, to = null, type = 'sine', dur = 0.2, vol = 0.3, at = 0, attack = 0.005, filter = null }) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (filter) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filter;
    o.connect(f);
    node = f;
  }
  node.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise({ dur = 0.1, vol = 0.3, at = 0, band = 1200, q = 1 }) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = band;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

// ---- 各種音效 ----
export const sfx = {
  click() { tone({ freq: 880, type: 'triangle', dur: 0.06, vol: 0.12 }); },
  type() { tone({ freq: 1400 + Math.random() * 500, type: 'square', dur: 0.025, vol: 0.04 }); },

  // 開庭鈴：叮咚
  bell() {
    [[784, 0], [587, 0.35]].forEach(([f, at]) => {
      tone({ freq: f, dur: 1.2, vol: 0.25, at });
      tone({ freq: f * 2.01, dur: 0.8, vol: 0.06, at });
    });
  },

  // 分析中每秒一聲，越接近結束越高
  tick(i, total) {
    const f = 500 + (i / total) * 700;
    tone({ freq: f, type: 'square', dur: 0.07, vol: 0.08, filter: 2500 });
    if (Math.random() < 0.5) tone({ freq: 2000 + Math.random() * 1500, type: 'sine', dur: 0.04, vol: 0.05, at: 0.25 });
  },

  // 掃描低頻嗡嗡聲
  startHum() {
    if (!ready() || hum) return;
    const o = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.value = 55;
    lfo.frequency.value = 3;
    lg.gain.value = 8;
    lfo.connect(lg).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 300;
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + 0.5);
    o.connect(f).connect(g).connect(master);
    o.start();
    lfo.start();
    hum = { o, lfo, g };
  },

  // 鼓聲滾奏
  drumroll(sec = 1.6) {
    const n = Math.floor(sec * 22);
    for (let i = 0; i < n; i++) noise({ dur: 0.05, vol: 0.08 + (i / n) * 0.25, at: i / 22, band: 180 + Math.random() * 60, q: 0.8 });
  },

  // 法槌：咚、咚、咚
  gavel() {
    [0, 0.28, 0.56].forEach((at, i) => {
      noise({ dur: 0.12, vol: 0.6, at, band: 900, q: 2 });
      tone({ freq: 140 - i * 10, to: 60, type: 'sine', dur: 0.25, vol: 0.55, at });
    });
  },

  // 宣判號角（故意有點走音）
  fanfare() {
    const notes = [[392, 0], [392, 0.14], [392, 0.28], [523, 0.42], [494, 0.9], [523, 1.04]];
    notes.forEach(([f, at], i) => {
      const d = i === 3 ? 0.42 : i === 5 ? 0.9 : 0.12;
      tone({ freq: f * 0.995, type: 'sawtooth', dur: d, vol: 0.12, at: at + 0.9, attack: 0.02, filter: 1800 });
      tone({ freq: f * 1.5, type: 'sawtooth', dur: d, vol: 0.05, at: at + 0.9, attack: 0.02, filter: 1600 });
    });
    // 結尾的荒謬滑音
    tone({ freq: 1200, to: 180, type: 'sine', dur: 0.7, vol: 0.18, at: 2.1 });
    tone({ freq: 220, to: 660, type: 'triangle', dur: 0.18, vol: 0.2, at: 2.85 });
  },

  // 蓋章
  stamp() {
    noise({ dur: 0.18, vol: 0.7, band: 300, q: 0.7 });
    tone({ freq: 90, to: 45, dur: 0.3, vol: 0.5 });
  },

  back() { tone({ freq: 660, to: 330, type: 'triangle', dur: 0.25, vol: 0.12 }); },
};

export function stopHum() {
  if (!hum || !ctx) return;
  const { o, lfo, g } = hum;
  hum = null;
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
  o.stop(ctx.currentTime + 0.35);
  lfo.stop(ctx.currentTime + 0.35);
}

// ---- 朗讀判決（瀏覽器內建語音） ----
export function speak(text) {
  if (!enabled || !CONFIG.SPEAK_VERDICT || !window.speechSynthesis) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-TW';
    u.rate = CONFIG.SPEAK_RATE;
    u.pitch = CONFIG.SPEAK_PITCH;
    const v = speechSynthesis.getVoices().find((x) => /zh[-_]TW/i.test(x.lang)) || speechSynthesis.getVoices().find((x) => /^zh/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) { /* 有些瀏覽器不支援，安靜略過 */ }
}
export function stopSpeak() { try { window.speechSynthesis?.cancel(); } catch (e) { /* 略過 */ } }
