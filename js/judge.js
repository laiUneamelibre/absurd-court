// =============================================================
//  荒謬法庭 ‧ 判決產生器
//  把「肢體證據」和「供詞」變成罪名、刑期與判決理由。
// =============================================================
import { CONFIG } from './config.js';
import { WORLD, POSE_CHARGES, TEXT_RULES, TEXT_FALLBACKS, EXTRAS, FINE_UNITS, OFF_THE_CHART, NAME_EGGS } from './world.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 過濾不雅字詞
export function cleanText(s) {
  let out = String(s || '').replace(/\s+/g, ' ').trim();
  for (const w of CONFIG.BANNED_WORDS) {
    if (!w) continue;
    out = out.split(new RegExp(escapeReg(w), 'gi')).join('●'.repeat([...w].length));
  }
  return out;
}
const escapeReg = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- 肢體罪名評分 ----------
function scorePose(e) {
  if (e.presence < 0.25) return [['invisible', 3]];
  const s = [];
  s.push(['gathering', e.multi > 0.3 ? 0.9 + e.multi : 0]);
  s.push(['bothUp', e.bothUp * 1.5]);
  s.push(['oneUp', e.oneUp * 1.15]);
  s.push(['tpose', e.tpose * 1.8]);
  s.push(['crossed', e.crossed * 1.6]);
  s.push(['hips', e.hips * 1.7]);
  s.push(['face', e.face * 1.3]);
  s.push(['lean', e.leanAbs > 7 ? (e.leanAbs - 5) / 12 : 0]);
  s.push(['headTilt', e.headTiltAbs > 9 ? (e.headTiltAbs - 7) / 14 : 0]);
  s.push(['dance', e.motion > 0.7 ? (e.motion - 0.5) / 0.9 : 0]);
  s.push(['statue', e.still > 0.75 ? (e.still - 0.55) * 2.2 : 0]);
  s.push(['close', e.size > 0.36 ? (e.size - 0.3) * 6 : 0]);
  s.push(['far', e.size < 0.1 && e.size > 0 ? (0.12 - e.size) * 12 : 0]);
  s.push(['low', e.low * 1.1]);
  s.push(['offCenter', e.offCenter > 0.22 ? (e.offCenter - 0.15) * 4 : 0]);
  s.push(['normal', 0.32]);
  return s.sort((a, b) => b[1] - a[1]);
}

// ---------- 供詞分析 ----------
export function analyseText(msg) {
  const t = msg.toLowerCase();
  const hits = [];
  for (const r of TEXT_RULES) {
    const w = r.words.find((x) => t.includes(x.toLowerCase()));
    if (w) hits.push({ ...r, word: w });
  }
  const len = [...msg].length;
  let fallback;
  if (!len) fallback = TEXT_FALLBACKS.empty;
  else if (/[?？]/.test(msg)) fallback = TEXT_FALLBACKS.question;
  else if ((msg.match(/[!！]/g) || []).length >= 2) fallback = TEXT_FALLBACKS.exclaim;
  else if (/\p{Extended_Pictographic}/u.test(msg)) fallback = TEXT_FALLBACKS.emoji;
  else if ((msg.match(/[a-z]/gi) || []).length > len * 0.5) fallback = TEXT_FALLBACKS.english;
  else if (/\d/.test(msg)) fallback = TEXT_FALLBACKS.digits;
  else if (len > 30) fallback = TEXT_FALLBACKS.long;
  else if (len <= 3) fallback = TEXT_FALLBACKS.short;
  else fallback = TEXT_FALLBACKS.plain;
  return { hits, fallback, len, words: hits.map((h) => h.word) };
}

// ---------- 數字填空 ----------
function fill(tpl, sev) {
  return tpl
    .replace(/\{n\}/g, () => String(Math.max(1, Math.round(1 + sev / 9 + Math.random() * 4))))
    .replace(/\{big\}/g, () => (Math.round(sev * 40 + Math.random() * 600 + 50)).toLocaleString('zh-TW'))
    .replace(/\{year\}/g, () => String(Math.round(2 + Math.random() * 402)));
}

// ---------- 主函式 ----------
export function judge({ name, message, evidence, caseNo }) {
  const e = evidence;
  const text = analyseText(message);

  // 罪孽指數 1~99（破表另計）
  let sev = 18 + e.motion * 14 + e.bothUp * 18 + e.tpose * 20 + e.leanAbs * 0.8 + Math.min(text.len, 60) * 0.35 + text.hits.length * 8 + (e.maxPeople >= 2 ? 10 : 0) + Math.random() * 22;
  sev = Math.round(clamp(sev, 1, 120));
  const offChart = sev > 99;
  const sevShown = Math.min(sev, 99);

  // 罪名：主要肢體罪 + 供詞罪（+ 第二肢體罪或姓名彩蛋）
  const ranked = scorePose(e);
  const mainKey = ranked[0][0];
  const main = POSE_CHARGES[mainKey];
  const charges = [{ kind: '肢體', name: main.name, law: main.law, why: main.reason(e) }];
  const t1 = text.hits[0] || text.fallback;
  charges.push({ kind: '供詞', name: t1.name, law: t1.law, why: t1.word ? `${t1.why}（關鍵詞：「${t1.word}」）` : t1.why });

  const egg = NAME_EGGS.find((x) => x.match(name));
  // 第二個肢體罪：不用「雕像」「正常」，因為擺姿勢時本來就會靜止
  const second = ranked.slice(1).find(([k]) => k !== 'statue' && k !== 'normal');
  if (egg) charges.push({ kind: '姓名', name: egg.name, law: egg.law, why: egg.why });
  else if (second && second[1] > 0.6) {
    const c = POSE_CHARGES[second[0]];
    charges.push({ kind: '肢體', name: c.name, law: c.law, why: c.reason(e) });
  } else if (text.hits[1]) {
    const h = text.hits[1];
    charges.push({ kind: '供詞', name: h.name, law: h.law, why: `${h.why}（關鍵詞：「${h.word}」）` });
  }

  const sentence = fill(pick(main.sentences), sev);
  const extra = fill(pick(EXTRAS), sev);
  const fine = `${(Math.round(sev * 97 + Math.random() * 900)).toLocaleString('zh-TW')} ${pick(FINE_UNITS)}`;

  // 給判決書看的證據數字
  const p = (v) => `${Math.round(v * 100)}%`;
  const evidenceRows = [
    ['在場時間', p(e.presence)],
    ['雙手高舉', p(e.bothUp)],
    ['單手舉起', p(e.oneUp)],
    ['身體傾斜', `${e.leanAbs.toFixed(1)}°`],
    ['躁動指數', e.motion.toFixed(2)],
    ['靜止時間', p(e.still)],
    ['同框人數', `${Math.max(1, e.maxPeople)} 人`],
    ['供詞字數', `${text.len} 字`],
  ];

  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    caseNo,
    caseLabel: `${WORLD.era} ${WORLD.year} 年度荒字第 ${String(caseNo).padStart(5, '0')} 號`,
    time: Date.now(),
    name,
    message,
    charges,
    sentence,
    extra,
    fine,
    severity: sevShown,
    offChart,
    offChartNote: offChart ? OFF_THE_CHART : '',
    evidence: evidenceRows,
    keywords: text.words,
    figure: e.figure,
    demo: !!e.demo,
    motto: `依《${WORLD.nation}基本法》第 ${main.law} 條：「${WORLD.motto}」`,
    closing: pick(WORLD.closings),
  };
}

// 朗讀用的短句
export function speechOf(v) {
  const names = v.charges.map((c) => c.name).join('、');
  return `${WORLD.court}宣判。被告，${v.name}。犯${names}。${v.sentence}。${v.closing}`;
}
