// =============================================================
//  荒謬法庭 ‧ 後台設定套用
//  設定的優先順序（後面的蓋過前面的）：
//    1. js/config.js、js/world.js 裡寫的預設值
//    2. 專案資料夾裡的 settings.json（從後台下載，放進 VS Code、推上 GitHub，所有電腦都會生效）
//    3. 這台電腦在後台按「儲存」的內容（只在這台電腦的瀏覽器有效）
// =============================================================
import { CONFIG } from './config.js';
import { WORLD, POSE_CHARGES, TEXT_RULES, TEXT_FALLBACKS, EXTRAS, FINE_UNITS } from './world.js';

export const LOCAL_KEY = 'absurdCourt.settings.v1';
export const SETTINGS_FILE = 'settings.json';

// 後台可以改的基本設定欄位
export const CONFIG_FIELDS = ['ANALYZE_SECONDS', 'VERDICT_SECONDS', 'SOUND', 'SPEAK_VERDICT', 'SPEAK_RATE', 'SPEAK_PITCH', 'POSE_MODEL', 'MAX_POSES', 'MIN_DETECTION', 'MIN_TRACKING', 'SMOOTHING', 'MIRROR', 'CAM_LOOK', 'NAME_MAX', 'MESSAGE_MAX', 'BANNED_WORDS'];
export const WORLD_FIELDS = ['nation', 'court', 'chamber', 'era', 'year', 'chief', 'clerk', 'jury', 'motto', 'disclaimer', 'timeline', 'prompts', 'closings'];

// 把目前（預設值）存一份，讓後台可以「還原預設」
const clone = (v) => JSON.parse(JSON.stringify(v));
export const DEFAULTS = snapshot();

export function snapshot() {
  const config = {};
  CONFIG_FIELDS.forEach((k) => { config[k] = clone(CONFIG[k]); });
  const world = {};
  WORLD_FIELDS.forEach((k) => { world[k] = clone(WORLD[k]); });
  const poseCharges = {};
  Object.entries(POSE_CHARGES).forEach(([k, c]) => { poseCharges[k] = { name: c.name, sentences: [...c.sentences] }; });
  const textFallbacks = {};
  Object.entries(TEXT_FALLBACKS).forEach(([k, c]) => { textFallbacks[k] = { name: c.name, why: c.why }; });
  return {
    config,
    world,
    poseCharges,
    textRules: TEXT_RULES.map((r) => ({ words: [...r.words], name: r.name, law: r.law, why: r.why })),
    textFallbacks,
    extras: [...EXTRAS],
    fineUnits: [...FINE_UNITS],
  };
}

// 把一份設定套進遊戲（只套有寫的部分）
export function apply(s) {
  if (!s || typeof s !== 'object') return;
  if (s.config) CONFIG_FIELDS.forEach((k) => { if (s.config[k] !== undefined) CONFIG[k] = s.config[k]; });
  if (s.world) WORLD_FIELDS.forEach((k) => { if (s.world[k] !== undefined) WORLD[k] = s.world[k]; });
  if (s.poseCharges) {
    Object.entries(s.poseCharges).forEach(([k, c]) => {
      if (!POSE_CHARGES[k] || !c) return;
      if (c.name) POSE_CHARGES[k].name = c.name;
      if (Array.isArray(c.sentences) && c.sentences.length) POSE_CHARGES[k].sentences = c.sentences;
    });
  }
  if (Array.isArray(s.textRules)) {
    const rules = s.textRules.filter((r) => r && r.name && Array.isArray(r.words) && r.words.length)
      .map((r, i) => ({ words: r.words, name: r.name, law: r.law || 300 + i, why: r.why || '' }));
    TEXT_RULES.splice(0, TEXT_RULES.length, ...rules);
  }
  if (s.textFallbacks) {
    Object.entries(s.textFallbacks).forEach(([k, c]) => {
      if (!TEXT_FALLBACKS[k] || !c) return;
      if (c.name) TEXT_FALLBACKS[k].name = c.name;
      if (c.why) TEXT_FALLBACKS[k].why = c.why;
    });
  }
  if (Array.isArray(s.extras) && s.extras.length) EXTRAS.splice(0, EXTRAS.length, ...s.extras);
  if (Array.isArray(s.fineUnits) && s.fineUnits.length) FINE_UNITS.splice(0, FINE_UNITS.length, ...s.fineUnits);
}

export function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function writeLocal(s) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
}

export function clearLocal() {
  try { localStorage.removeItem(LOCAL_KEY); } catch (e) { /* 略過 */ }
}

export async function readFile() {
  try {
    const res = await fetch(new URL(SETTINGS_FILE, document.baseURI).href + `?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

// 遊戲開始前自動套用
export const SOURCES = { file: false, local: false };
const fileSettings = await readFile();
if (fileSettings) { apply(fileSettings); SOURCES.file = true; }
export const FILE_SETTINGS = fileSettings;
const localSettings = readLocal();
if (localSettings) { apply(localSettings); SOURCES.local = true; }
