// =============================================================
//  荒謬法庭 ‧ 主程式（遊戲流程）
//  首頁 → 輸入姓名與供詞 → 10 秒肢體測謊 → 判決 10 秒 → 回首頁
// =============================================================
import { LOCAL_KEY } from './overrides.js'; // 先套用後台設定
import { CONFIG } from './config.js';
import { WORLD } from './world.js';
import { listCameras, savedCamera, saveCamera, Tracker, BONES } from './pose.js';
import { judge, cleanText, analyseText, speechOf } from './judge.js';
import { sfx, unlockAudio, setSound, soundOn, stopHum, speak, stopSpeak } from './sound.js';
import { loadRecords, saveRecord, clearRecords, exportRecords, nextCaseNo } from './records.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const stage = $('stage');
let state = 'home';
let timers = [];
let records = loadRecords();
let raf = 0;

// ---------- 鏡頭與辨識 ----------
const tracker = new Tracker({
  video: $('video'),
  canvas: $('overlay'),
  onStatus: (msg) => { $('camStatus').textContent = msg; $('camStatus').hidden = !msg; },
});

tracker.start().then((mode) => {
  const tag = $('modeTag');
  if (mode === 'demo') {
    tag.textContent = '示範模式 ‧ 點我重試鏡頭';
    tag.title = tracker.demoNote || '';
    tag.classList.add('demo');
    tag.style.cursor = 'pointer';
    tag.addEventListener('click', () => { if (state === 'home') location.reload(); });
    $('camTag').textContent = `示範被告 ‧ ${tracker.demoNote || '沒有鏡頭'}`;
  } else {
    tag.textContent = '鏡頭模式';
  }
  fillCameraList();
});

// 選擇鏡頭（有兩個以上鏡頭才會出現，選完會記住）
async function fillCameraList() {
  const cams = (await listCameras()).filter((d) => d.deviceId);
  const sel = $('camSelect');
  if (cams.length < 2) return;
  const current = tracker.deviceId || savedCamera();
  sel.innerHTML = cams.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === current ? 'selected' : ''}>鏡頭：${esc(d.label || `鏡頭 ${i + 1}`)}</option>`).join('');
  sel.hidden = false;
  sel.addEventListener('change', () => {
    if (state !== 'home') return;
    saveCamera(sel.value);
    location.reload();
  });
}

// ---------- 首頁 ----------
function renderHome() {
  $('caseKicker').textContent = `${WORLD.era} ${WORLD.year} 年 ‧ 第 ${nextCaseNo()} 號案件`;
  $('msgMax').textContent = CONFIG.MESSAGE_MAX;
  $('hint').textContent = `按下後有 ${CONFIG.ANALYZE_SECONDS} 秒，請在鏡頭前自由擺姿勢，法院會依你的身體和供詞判刑。`;
}
$('name').maxLength = CONFIG.NAME_MAX;
$('msg').maxLength = CONFIG.MESSAGE_MAX;
$('timeline').innerHTML = WORLD.timeline.map(([y, t]) => `<li><b>${esc(WORLD.era)} ${esc(y)}</b><span>${esc(t)}</span></li>`).join('');
$('foot').textContent = WORLD.disclaimer;
$('courtLine').textContent = `${WORLD.nation} ${WORLD.court} ‧ ${WORLD.chamber}`;

$('msg').addEventListener('input', () => { $('msgCount').textContent = [...$('msg').value].length; });
$('msg').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); $('form').requestSubmit(); }
});
$('name').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); $('msg').focus(); }
});
$('form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const name = cleanText($('name').value).slice(0, CONFIG.NAME_MAX);
  if (!name) { $('name').focus(); $('name').classList.add('shake'); setTimeout(() => $('name').classList.remove('shake'), 500); return; }
  startTrial(name, cleanText($('msg').value).slice(0, CONFIG.MESSAGE_MAX));
});

// 首頁提示：有沒有偵測到人
setInterval(() => {
  if (state !== 'home') return;
  const l = tracker.live;
  $('camTag').textContent = tracker.mode === 'demo'
    ? `示範被告 ‧ ${tracker.demoNote || '沒有鏡頭'}`
    : l.present ? `偵測到 ${l.people} 位可能的被告` : '法庭監視器 ‧ 請站到鏡頭前';
}, 500);

// ---------- 分析（肢體測謊） ----------
const METERS = [
  { label: '舉手程度', v: (l) => l.armsUp, t: (l) => `${Math.round(l.armsUp * 100)}%` },
  { label: '身體傾斜', v: (l) => Math.abs(l.lean) / 25, t: (l) => `${Math.abs(l.lean).toFixed(0)}°` },
  { label: '躁動指數', v: (l) => l.motion / 2.5, t: (l) => l.motion.toFixed(2) },
  { label: '靜止程度', v: (l) => l.still, t: (l) => `${Math.round(l.still * 100)}%` },
  { label: '靠近鏡頭', v: (l) => l.size / 0.45, t: (l) => `${Math.round(l.size * 100)}%` },
  { label: '同框人數', v: (l) => l.people / 3, t: (l) => `${l.people} 人` },
];
$('meters').innerHTML = METERS.map((m, i) => `<li><span>${m.label}</span><b><i id="m${i}"></i></b><em id="mt${i}">0</em></li>`).join('');

function meterLoop() {
  const l = tracker.live;
  METERS.forEach((m, i) => {
    $(`m${i}`).style.width = `${Math.round(Math.max(0, Math.min(1, m.v(l))) * 100)}%`;
    $(`mt${i}`).textContent = l.present || i === 5 ? m.t(l) : '—';
  });
  raf = requestAnimationFrame(meterLoop);
}

function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); }

function setState(s) {
  state = s;
  stage.dataset.state = s;
  tracker.setStyle(s === 'analyze' ? 'scan' : 'idle');
}

function startTrial(name, message) {
  unlockAudio();
  clearTimers();
  setState('analyze');
  sfx.bell();
  sfx.startHum();
  $('aName').textContent = name;
  tracker.beginRecording();
  meterLoop();

  const total = CONFIG.ANALYZE_SECONDS;
  const prompts = WORLD.prompts;
  const t0 = performance.now();
  $('progress').style.transition = 'none';
  $('progress').style.width = '0%';
  requestAnimationFrame(() => {
    $('progress').style.transition = `width ${total}s linear`;
    $('progress').style.width = '100%';
  });
  for (let i = 0; i <= total; i++) {
    later(() => {
      const left = total - i;
      $('countBig').textContent = left > 0 ? left : '';
      if (left > 0) sfx.tick(i, total);
    }, i * 1000);
  }
  // 提示輪播
  const step = Math.max(1500, (total * 1000) / 4);
  for (let k = 0; k * step < total * 1000; k++) later(() => { $('prompt').textContent = prompts[(k + Math.floor(Math.random() * 2)) % prompts.length]; }, k * step);

  // 供詞打字機
  typeConfession(message, Math.min(total * 0.6, 6) * 1000);

  // 最後的鼓聲
  later(() => sfx.drumroll(1.5), Math.max(0, total * 1000 - 1600));

  // 宣判
  later(() => {
    stopHum();
    cancelAnimationFrame(raf);
    const evidence = tracker.stopRecording() || emptyEvidence(Math.round((performance.now() - t0) / 1000));
    const v = judge({ name, message, evidence, caseNo: nextCaseNo() });
    records = saveRecord(v);
    renderRecords();
    showVerdict(v);
  }, total * 1000);
}

function typeConfession(message, dur) {
  const el = $('typed');
  const kw = $('kw');
  kw.textContent = '';
  const chars = [...(message || '（被告保持沉默）')];
  el.textContent = '';
  const per = Math.max(30, dur / Math.max(1, chars.length));
  chars.forEach((c, i) => later(() => { el.textContent += c; if (i % 2 === 0) sfx.type(); }, i * per));
  later(() => {
    const a = analyseText(message);
    if (a.words.length) {
      let html = esc(message);
      a.words.forEach((w) => { html = html.split(esc(w)).join(`<mark>${esc(w)}</mark>`); });
      el.innerHTML = html;
      kw.textContent = `查獲關鍵詞：${a.words.join('、')}`;
    } else {
      kw.textContent = `未查獲關鍵詞，改以供詞外觀鑑定（${a.len} 字）`;
    }
  }, chars.length * per + 200);
}

function emptyEvidence(seconds) {
  return { seconds, demo: tracker.mode === 'demo', presence: 0, multi: 0, maxPeople: 0, bothUp: 0, oneUp: 0, tpose: 0, crossed: 0, hips: 0, face: 0, low: 0, lean: 0, leanAbs: 0, headTilt: 0, headTiltAbs: 0, motion: 0, motionPeak: 0, still: 0, size: 0, offCenter: 0, figure: null };
}

// ---------- 判決 ----------
function showVerdict(v) {
  setState('verdict');
  $('countBig').textContent = '';
  const box = $('verdict');
  box.innerHTML = verdictHTML(v, true);
  box.scrollTop = 0;
  sfx.gavel();
  later(() => { box.querySelector('.stamp')?.classList.add('on'); sfx.stamp(); }, 1300);
  sfx.fanfare();
  later(() => speak(speechOf(v)), 900);

  // 自動關閉（VERDICT_SECONDS 大於 0）或手動關閉（等於 0）
  const total = CONFIG.VERDICT_SECONDS;
  if (total > 0) {
    const bar = box.querySelector('.back-bar i');
    const num = box.querySelector('.back-num');
    requestAnimationFrame(() => { bar.style.transition = `width ${total}s linear`; bar.style.width = '0%'; });
    for (let i = 0; i <= total; i++) later(() => { num.textContent = total - i; }, i * 1000);
    later(goHome, total * 1000);
  }
  box.querySelectorAll('.back-now').forEach((b) => b.addEventListener('click', goHome));
  later(() => box.querySelector('.back-now')?.focus({ preventScroll: true }), 1500);
}

function goHome() {
  if (state === 'home') return;
  clearTimers();
  stopHum();
  stopSpeak();
  sfx.back();
  setState('home');
  $('form').reset();
  $('msgCount').textContent = '0';
  $('countBig').textContent = '';
  renderHome();
  setTimeout(() => $('name').focus(), 50);
}

// 判決書 HTML（大畫面與紀錄彈窗共用）
function verdictHTML(v, live) {
  const charges = v.charges.map((c) => `<li><span class="kind">${esc(c.kind)}</span>${esc(c.name)}</li>`).join('');
  const reasons = v.charges.map((c) => `<li><b>${esc(c.name)}</b>（第 ${esc(c.law)} 條）：${esc(c.why)}。</li>`).join('');
  const ev = v.evidence.map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join('');
  const d = new Date(v.time);
  const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `
  <article class="doc ${live ? 'live' : ''}">
    ${live ? backHTML() : ''}
    <header class="doc-head">
      <p>${esc(WORLD.nation)} ${esc(WORLD.court)} 刑事判決</p>
      <p class="case">${esc(v.caseLabel)} ‧ ${esc(when)}${v.demo ? ' ‧ 示範' : ''}</p>
    </header>
    <div class="doc-body">
      <div class="doc-main">
        <p class="who">被告 <strong>${esc(v.name)}</strong></p>
        ${v.message ? `<p class="said">供詞：「${esc(v.message)}」</p>` : '<p class="said">供詞：（保持沉默）</p>'}
        <p class="label">主文</p>
        <p class="lead">被告犯</p>
        <ol class="charges">${charges}</ol>
        <p class="lead">處</p>
        <p class="sentence">${esc(v.sentence)}</p>
        <dl class="extra">
          <div><dt>附加處分</dt><dd>${esc(v.extra)}</dd></div>
          <div><dt>罰金</dt><dd>${esc(v.fine)}</dd></div>
        </dl>
        ${v.offChart ? `<p class="offchart">${esc(v.offChartNote)}</p>` : ''}
      </div>
      <div class="doc-side">
        <div class="sev"><p>罪孽指數</p><b>${esc(v.offChart ? '破表' : v.severity)}</b><span><i style="width:${Math.min(100, v.severity)}%"></i></span></div>
        <figure class="fig">${figureSVG(v.figure)}<figcaption>被告姿勢存證</figcaption></figure>
        <div class="stamp" aria-hidden="true"><span>判決<br>確定</span></div>
      </div>
    </div>
    <section class="why">
      <p class="label">判決理由</p>
      <ol>${reasons}</ol>
      <dl class="ev">${ev}</dl>
    </section>
    <footer class="doc-foot">
      <p>${esc(v.motto)}</p>
      <p>${esc(v.closing)}</p>
      <p class="sign">${esc(WORLD.chief)}　${esc(WORLD.clerk)}　${esc(WORLD.jury)}</p>
    </footer>
    ${live && CONFIG.VERDICT_SECONDS <= 0 ? '<button type="button" class="go back-now end-bottom">結束審判，回到主畫面</button>' : ''}
  </article>`;
}

// 判決書上方的「回到主畫面」區
function backHTML() {
  if (CONFIG.VERDICT_SECONDS > 0) {
    return `<div class="back"><span><b class="back-num">${CONFIG.VERDICT_SECONDS}</b> 秒後回到主畫面</span><div class="back-bar"><i></i></div><button type="button" class="ghost back-now">立即返回</button></div>`;
  }
  return '<div class="back manual"><span>看完請按右邊按鈕（或鍵盤 Enter）回到主畫面</span><button type="button" class="go small back-now">結束審判</button></div>';
}

// 姿勢存證：只畫骨架，不存任何照片
function figureSVG(fig) {
  if (!fig || fig.length < 29) return '<svg viewBox="0 0 100 120"><text x="50" y="62" text-anchor="middle" class="nofig">（被告未現身）</text></svg>';
  const A = 16 / 9;
  const pts = fig.map(([x, y, v]) => ({ x: x * A, y, v }));
  const vis = pts.filter((p) => p.v > 0.5);
  if (vis.length < 4) return '<svg viewBox="0 0 100 120"><text x="50" y="62" text-anchor="middle" class="nofig">（看不清楚）</text></svg>';
  const xs = vis.map((p) => p.x), ys = vis.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys) - 0.08, maxY = Math.max(...ys);
  const s = Math.min(84 / Math.max(0.01, maxX - minX), 104 / Math.max(0.01, maxY - minY));
  const ox = 50 - ((minX + maxX) / 2) * s, oy = 8 - minY * s;
  const P = (p) => [(p.x * s + ox).toFixed(1), (p.y * s + oy).toFixed(1)];
  const lines = BONES.filter(([a, b]) => pts[a].v > 0.5 && pts[b].v > 0.5)
    .map(([a, b]) => { const [x1, y1] = P(pts[a]); const [x2, y2] = P(pts[b]); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }).join('');
  let head = '';
  if (pts[0].v > 0.5 && pts[11].v > 0.5 && pts[12].v > 0.5) {
    const [hx, hy] = P(pts[0]);
    const r = Math.max(4, Math.hypot(pts[11].x - pts[12].x, pts[11].y - pts[12].y) * s * 0.32);
    head = `<circle cx="${hx}" cy="${hy}" r="${r.toFixed(1)}"/>`;
  }
  return `<svg viewBox="0 0 100 120" role="img" aria-label="被告骨架">${lines}${head}</svg>`;
}

// ---------- 判決紀錄 ----------
function renderRecords() {
  const q = $('search').value.trim().toLowerCase();
  const list = q ? records.filter((r) => `${r.name} ${r.charges.map((c) => c.name).join(' ')}`.toLowerCase().includes(q)) : records;
  $('recCount').textContent = `${records.length} 件`;
  $('recCountBtn').textContent = records.length;
  $('recList').innerHTML = list.length
    ? list.map((r) => {
      const d = new Date(r.time);
      const t = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      return `<li><button type="button" data-id="${esc(r.id)}"><span class="no">第 ${esc(r.caseNo)} 號 ‧ ${esc(t)}</span><strong>${esc(r.name)}</strong><span class="crime">${esc(r.charges[0]?.name)}</span><span class="sev-mini">罪孽 ${esc(r.offChart ? '破表' : r.severity)}</span></button></li>`;
    }).join('')
    : `<li class="empty">${q ? '找不到符合的判決' : '目前還沒有人被判刑。<br>成為第一位被告吧。'}</li>`;
}
$('recList').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-id]');
  if (!b) return;
  const r = records.find((x) => x.id === b.dataset.id);
  if (!r) return;
  sfx.click();
  $('detailBody').innerHTML = verdictHTML(r, false);
  $('detailBody').querySelector('.stamp')?.classList.add('on');
  $('detail').showModal();
});
$('search').addEventListener('input', renderRecords);
$('exportBtn').addEventListener('click', () => exportRecords());

let clearArmed = false;
$('clearBtn').addEventListener('click', () => {
  if (!clearArmed) {
    clearArmed = true;
    $('clearBtn').textContent = '再按一次確認清除';
    setTimeout(() => { clearArmed = false; $('clearBtn').textContent = '清除紀錄'; }, 3000);
    return;
  }
  clearArmed = false;
  $('clearBtn').textContent = '清除紀錄';
  records = clearRecords();
  renderRecords();
  renderHome();
});

// 窄螢幕：紀錄改成側拉抽屜
$('recToggle').addEventListener('click', () => document.body.classList.add('rec-open'));
$('recClose').addEventListener('click', () => document.body.classList.remove('rec-open'));

// ---------- 頂部按鈕 ----------
function syncSoundBtn() {
  $('soundBtn').textContent = soundOn() ? '音效 開' : '音效 關';
  $('soundBtn').setAttribute('aria-pressed', soundOn());
}
$('soundBtn').addEventListener('click', () => { unlockAudio(); setSound(!soundOn()); syncSoundBtn(); sfx.click(); });
$('fsBtn').addEventListener('click', toggleFullscreen);
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } catch (e) { /* 不支援全螢幕 */ }
}

// 鍵盤：Esc 取消審判回首頁；判決畫面按 Enter 回首頁
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && state !== 'home' && !$('detail').open) goHome();
  // 判決畫面按 Enter 回主畫面（手動關閉用）
  if (ev.key === 'Enter' && state === 'verdict' && !$('detail').open && !ev.target.closest?.('button')) { ev.preventDefault(); goHome(); }
});
document.addEventListener('pointerdown', unlockAudio, { once: true });

// 後台：Ctrl + Shift + A 開啟後台
document.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey && ev.shiftKey && (ev.key === 'A' || ev.key === 'a')) { ev.preventDefault(); window.open('admin.html', '_blank'); }
});

// 後台在另一個分頁改了東西：紀錄馬上更新；設定在回到首頁時重新載入套用
let settingsChanged = false;
window.addEventListener('storage', (ev) => {
  if (ev.key === CONFIG.STORAGE_KEY) { records = loadRecords(); renderRecords(); if (state === 'home') renderHome(); }
  if (ev.key === LOCAL_KEY) { if (state === 'home') location.reload(); else settingsChanged = true; }
});
setInterval(() => { if (settingsChanged && state === 'home') location.reload(); }, 1000);

syncSoundBtn();
renderHome();
renderRecords();
