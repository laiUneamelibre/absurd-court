// =============================================================
//  荒謬法庭 ‧ 後台
//  用表單修改設定、罪名、刑期、關鍵詞、世界觀，並管理判決紀錄。
// =============================================================
import { DEFAULTS, SOURCES, FILE_SETTINGS, snapshot, readLocal, writeLocal, clearLocal } from './overrides.js';
import { CONFIG } from './config.js';
import { loadRecords, deleteRecord, clearRecords, exportRecords, importRecords } from './records.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (v) => JSON.parse(JSON.stringify(v));

let draft = snapshot(); // 目前生效的設定（已套用 settings.json 和這台電腦的修改）
let dirty = false;

// 每種肢體罪名是被什麼動作觸發的
const TRIGGERS = {
  invisible: '鏡頭裡幾乎看不到人',
  gathering: '兩人以上同框',
  bothUp: '雙手高舉過頭',
  oneUp: '單手舉起',
  tpose: '雙臂水平張開（T 字）',
  crossed: '雙手交叉在胸前',
  hips: '雙手叉腰',
  face: '手靠近臉',
  lean: '身體傾斜',
  headTilt: '歪頭',
  dance: '動很多、跳舞',
  statue: '幾乎不動',
  close: '太靠近鏡頭',
  far: '離鏡頭太遠',
  low: '蹲低',
  offCenter: '沒站在畫面中間',
  normal: '以上都沒有（站得很正常）',
};
const FALLBACK_LABELS = {
  empty: '什麼都沒寫', question: '有問號', exclaim: '兩個以上驚嘆號', english: '大多是英文',
  emoji: '有表情符號', digits: '有數字', long: '超過 30 字', short: '3 個字以內', plain: '以上都不是',
};

// ---------- 路徑讀寫小工具 ----------
function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
function setPath(obj, path, val) {
  const ks = path.split('.');
  const last = ks.pop();
  const parent = ks.reduce((o, k) => o[k], obj);
  parent[last] = val;
}
const lines = (s) => String(s).split('\n').map((x) => x.trim()).filter(Boolean);
const csv = (s) => String(s).split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean);

function toInput(type, v) {
  if (type === 'lines') return (v || []).join('\n');
  if (type === 'csv') return (v || []).join('、');
  if (type === 'timeline') return (v || []).map(([y, t]) => `${y}｜${t}`).join('\n');
  return v ?? '';
}
function fromInput(el) {
  const t = el.dataset.type;
  if (t === 'bool') return el.checked;
  if (t === 'num') return Number(el.value);
  if (t === 'lines') return lines(el.value);
  if (t === 'csv') return csv(el.value);
  if (t === 'timeline') return lines(el.value).map((l) => { const [y, ...rest] = l.split(/[｜|]/); return [y.trim(), rest.join('｜').trim()]; });
  return el.value;
}

// 欄位產生器
function field({ path, label, type = 'text', help = '', min, max, step, options, rows = 4 }) {
  const v = getPath(draft, path);
  const id = `f_${path.replace(/\./g, '_')}`;
  let input;
  if (type === 'bool') input = `<label class="switch"><input type="checkbox" id="${id}" data-path="${path}" data-type="bool" ${v ? 'checked' : ''}><span>${esc(label)}</span></label>`;
  else if (type === 'select') input = `<select id="${id}" data-path="${path}">${options.map(([val, txt]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
  else if (type === 'range') input = `<div class="range"><input type="range" id="${id}" data-path="${path}" data-type="num" min="${min}" max="${max}" step="${step}" value="${esc(v)}"><output>${esc(v)}</output></div>`;
  else if (type === 'num') input = `<input type="number" id="${id}" data-path="${path}" data-type="num" min="${min ?? ''}" max="${max ?? ''}" step="${step ?? 1}" value="${esc(v)}">`;
  else if (['lines', 'csv', 'timeline', 'area'].includes(type)) input = `<textarea id="${id}" data-path="${path}" data-type="${type}" rows="${rows}">${esc(toInput(type, v))}</textarea>`;
  else input = `<input type="text" id="${id}" data-path="${path}" value="${esc(v)}">`;
  if (type === 'bool') return `<div class="field">${input}${help ? `<p class="help">${esc(help)}</p>` : ''}</div>`;
  return `<div class="field"><label for="${id}">${esc(label)}</label>${input}${help ? `<p class="help">${esc(help)}</p>` : ''}</div>`;
}

// ---------- 各分頁 ----------
function renderBasic() {
  const manual = draft.config.VERDICT_SECONDS <= 0;
  $('tab-basic').innerHTML = `
    <h2>基本設定</h2>
    <div class="grid">
      <div class="card">
        <h3>時間</h3>
        ${field({ path: 'config.ANALYZE_SECONDS', label: '肢體辨識＋分析秒數', type: 'num', min: 3, max: 60, help: '按下「接受審判」後，鏡頭觀察幾秒才宣判。' })}
        <div class="field">
          <label>判決畫面怎麼關</label>
          <div class="radios">
            <label><input type="radio" name="vmode" value="manual" ${manual ? 'checked' : ''}> 手動（按「結束審判」或 Enter）</label>
            <label><input type="radio" name="vmode" value="auto" ${manual ? '' : 'checked'}> 自動，秒數：
              <input type="number" id="vsec" min="3" max="120" value="${manual ? 15 : draft.config.VERDICT_SECONDS}" ${manual ? 'disabled' : ''}></label>
          </div>
        </div>
      </div>
      <div class="card">
        <h3>聲音</h3>
        ${field({ path: 'config.SOUND', label: '播放音效', type: 'bool' })}
        ${field({ path: 'config.SPEAK_VERDICT', label: '語音朗讀判決', type: 'bool' })}
        ${field({ path: 'config.SPEAK_RATE', label: '朗讀速度', type: 'range', min: 0.5, max: 2, step: 0.05 })}
        ${field({ path: 'config.SPEAK_PITCH', label: '朗讀音高（低一點比較像法官）', type: 'range', min: 0.3, max: 2, step: 0.05 })}
      </div>
      <div class="card">
        <h3>肢體辨識</h3>
        ${field({ path: 'config.POSE_MODEL', label: '辨識模型', type: 'select', options: [['full', '準確（建議）'], ['lite', '快速（舊電腦用）']] })}
        ${field({ path: 'config.MAX_POSES', label: '最多同時偵測幾人', type: 'num', min: 1, max: 5 })}
        ${field({ path: 'config.MIN_DETECTION', label: '偵測門檻', type: 'range', min: 0.3, max: 0.9, step: 0.05, help: '越高越不會把雜物當成人，太高會抓不到人。' })}
        ${field({ path: 'config.MIN_TRACKING', label: '追蹤門檻', type: 'range', min: 0.3, max: 0.9, step: 0.05 })}
        ${field({ path: 'config.SMOOTHING', label: '骨架即時程度', type: 'range', min: 0.1, max: 1, step: 0.05, help: '越大越即時，越小越穩定不抖。' })}
        ${field({ path: 'config.MIRROR', label: '鏡像顯示（像照鏡子）', type: 'bool' })}
        ${field({ path: 'config.CAM_LOOK', label: '鏡頭畫面風格', type: 'select', options: [['ascii', '文字人形（海報風格）'], ['video', '真實畫面＋骨架線']] })}
      </div>
      <div class="card">
        <h3>輸入</h3>
        ${field({ path: 'config.NAME_MAX', label: '姓名最多幾個字', type: 'num', min: 2, max: 30 })}
        ${field({ path: 'config.MESSAGE_MAX', label: '想說的話最多幾個字', type: 'num', min: 10, max: 200 })}
        ${field({ path: 'config.BANNED_WORDS', label: '會被換成 ●● 的字詞', type: 'csv', rows: 3, help: '用頓號、逗號或換行分開。' })}
      </div>
    </div>`;
  const sync = () => {
    const auto = document.querySelector('input[name="vmode"]:checked').value === 'auto';
    $('vsec').disabled = !auto;
    draft.config.VERDICT_SECONDS = auto ? Math.max(3, Number($('vsec').value) || 15) : 0;
    markDirty();
  };
  document.querySelectorAll('input[name="vmode"]').forEach((r) => r.addEventListener('change', sync));
  $('vsec').addEventListener('input', sync);
}

function renderCharges() {
  const cards = Object.keys(draft.poseCharges).map((k) => `
    <div class="card">
      <p class="trigger">觸發動作：${esc(TRIGGERS[k] || k)}</p>
      ${field({ path: `poseCharges.${k}.name`, label: '罪名' })}
      ${field({ path: `poseCharges.${k}.sentences`, label: '刑期（一行一個，隨機抽一個）', type: 'lines', rows: 3 })}
    </div>`).join('');
  $('tab-charges').innerHTML = `
    <h2>罪名與刑期</h2>
    <p class="lead">法院會看被告 10 秒內最明顯的動作，挑出對應的罪名。刑期裡寫 <code>{n}</code> 會變成小數字（像 3、7），寫 <code>{big}</code> 會變成大數字（像 1,250），數字會隨罪孽指數變大。判決理由裡的百分比是自動算的，不能在這裡改。</p>
    <div class="grid">${cards}</div>
    <h2>附加處分與罰金</h2>
    <div class="grid">
      <div class="card">${field({ path: 'extras', label: '附加處分（一行一個，隨機抽一個）', type: 'lines', rows: 8 })}</div>
      <div class="card">${field({ path: 'fineUnits', label: '罰金單位（一行一個）', type: 'lines', rows: 5, help: '例如：枚鬆餅（可用楓糖分期）' })}</div>
    </div>`;
}

function renderWords() {
  const rows = draft.textRules.map((r, i) => `
    <tr>
      <td><input type="text" data-path="textRules.${i}.words" data-type="csv" value="${esc(toInput('csv', r.words))}" aria-label="關鍵詞"></td>
      <td><input type="text" data-path="textRules.${i}.name" value="${esc(r.name)}" aria-label="罪名"></td>
      <td><input type="text" data-path="textRules.${i}.why" value="${esc(r.why)}" aria-label="判決理由"></td>
      <td class="row-btns">
        <button type="button" class="icon" data-up="${i}" aria-label="上移" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="icon danger" data-del="${i}" aria-label="刪除">✕</button>
      </td>
    </tr>`).join('');
  const fb = Object.keys(draft.textFallbacks).map((k) => `
    <tr>
      <td class="fixed">${esc(FALLBACK_LABELS[k] || k)}</td>
      <td><input type="text" data-path="textFallbacks.${k}.name" value="${esc(draft.textFallbacks[k].name)}" aria-label="罪名"></td>
      <td colspan="2"><input type="text" data-path="textFallbacks.${k}.why" value="${esc(draft.textFallbacks[k].why)}" aria-label="判決理由"></td>
    </tr>`).join('');
  $('tab-words').innerHTML = `
    <h2>供詞關鍵詞</h2>
    <p class="lead">被告寫的話裡只要出現其中一個關鍵詞，就會判這條罪。由上往下比對，越上面越優先。關鍵詞用頓號分開。</p>
    <div class="table-wrap"><table class="rules">
      <thead><tr><th>關鍵詞</th><th>罪名</th><th>判決理由</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <button type="button" class="ghost" id="addRule">＋ 新增一條關鍵詞</button>
    <h2>沒有關鍵詞的時候</h2>
    <p class="lead">供詞裡找不到任何關鍵詞時，改看供詞的樣子判罪（由上往下比對）。</p>
    <div class="table-wrap"><table class="rules">
      <thead><tr><th>供詞的樣子</th><th>罪名</th><th colspan="2">判決理由</th></tr></thead>
      <tbody>${fb}</tbody>
    </table></div>`;
  $('addRule').addEventListener('click', () => {
    draft.textRules.push({ words: ['新關鍵詞'], name: '新的罪名罪', law: 300 + draft.textRules.length, why: '被告供詞提及此詞' });
    markDirty();
    renderWords();
    document.querySelector('#tab-words tbody tr:last-child input')?.focus();
  });
  $('tab-words').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    draft.textRules.splice(Number(b.dataset.del), 1); markDirty(); renderWords();
  }));
  $('tab-words').querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.up);
    [draft.textRules[i - 1], draft.textRules[i]] = [draft.textRules[i], draft.textRules[i - 1]];
    markDirty(); renderWords();
  }));
}

function renderWorld() {
  $('tab-world').innerHTML = `
    <h2>世界觀</h2>
    <p class="lead">這些文字會出現在主畫面、判決書和「本國簡史」裡。</p>
    <div class="grid">
      <div class="card">
        <h3>國家與法院</h3>
        ${field({ path: 'world.nation', label: '國名' })}
        ${field({ path: 'world.court', label: '法院名稱' })}
        ${field({ path: 'world.chamber', label: '審判庭名稱' })}
        ${field({ path: 'world.era', label: '紀年名稱' })}
        ${field({ path: 'world.year', label: '今年是第幾年', type: 'num', min: 1 })}
      </div>
      <div class="card">
        <h3>法庭成員</h3>
        ${field({ path: 'world.chief', label: '首席大法官' })}
        ${field({ path: 'world.clerk', label: '書記官' })}
        ${field({ path: 'world.jury', label: '陪審團' })}
        ${field({ path: 'world.motto', label: '基本法名言（判決書底部）', type: 'area', rows: 2 })}
        ${field({ path: 'world.disclaimer', label: '頁尾聲明', type: 'area', rows: 2 })}
      </div>
      <div class="card wide">
        ${field({ path: 'world.timeline', label: '本國簡史（一行一件事，寫成「年份｜內容」）', type: 'timeline', rows: 8 })}
      </div>
      <div class="card">${field({ path: 'world.prompts', label: '分析時輪流出現的提示（一行一個）', type: 'lines', rows: 7 })}</div>
      <div class="card">${field({ path: 'world.closings', label: '判決書最後一句（一行一個，隨機）', type: 'lines', rows: 7 })}</div>
    </div>`;
}

// ---------- 判決紀錄 ----------
let recQuery = '';
function renderRecords() {
  const all = loadRecords();
  const list = recQuery ? all.filter((r) => `${r.name} ${(r.charges || []).map((c) => c.name).join(' ')}`.toLowerCase().includes(recQuery)) : all;
  const rows = list.map((r) => {
    const d = new Date(r.time);
    const t = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `<tr>
      <td>${esc(r.caseNo)}</td><td>${esc(t)}</td><td><b>${esc(r.name)}</b></td>
      <td>${esc((r.charges || []).map((c) => c.name).join('、'))}</td><td>${esc(r.offChart ? '破表' : r.severity)}</td>
      <td class="row-btns"><button type="button" class="ghost small" data-view="${esc(r.id)}">看</button>
      <button type="button" class="ghost small danger" data-rm="${esc(r.id)}">刪除</button></td></tr>`;
  }).join('');
  $('tab-records').innerHTML = `
    <h2>判決紀錄 <span class="count">${all.length} 件</span></h2>
    <p class="lead">紀錄存在這台電腦的瀏覽器裡，在這裡刪除，遊戲畫面右側也會馬上消失。展覽結束前記得匯出備份。</p>
    <div class="toolbar">
      <input type="search" id="recSearch" placeholder="搜尋姓名或罪名" value="${esc(recQuery)}">
      <button type="button" class="ghost" id="recExport">匯出紀錄</button>
      <label class="ghost file-btn">匯入紀錄<input type="file" id="recImport" accept="application/json,.json"></label>
      <button type="button" class="ghost danger" id="recClear">全部清除</button>
    </div>
    <div class="table-wrap"><table class="recs">
      <thead><tr><th>案號</th><th>時間</th><th>姓名</th><th>罪名</th><th>罪孽</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6" class="empty">${all.length ? '找不到符合的判決' : '還沒有任何判決'}</td></tr>`}</tbody>
    </table></div>`;
  $('recSearch').addEventListener('input', (e) => {
    recQuery = e.target.value.trim().toLowerCase();
    renderRecords();
    const s = $('recSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length);
  });
  $('recExport').addEventListener('click', exportRecords);
  $('recImport').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const res = importRecords(JSON.parse(await f.text()));
      toast(`匯入了 ${res.added} 筆新紀錄`);
    } catch (err) { toast('這個檔案不是荒謬法庭的判決紀錄'); }
    renderRecords();
  });
  armButton($('recClear'), '再按一次，確定全部清除', () => { clearRecords(); renderRecords(); toast('紀錄已全部清除'); });
  $('tab-records').querySelectorAll('[data-rm]').forEach((b) => armButton(b, '確定刪除？', () => { deleteRecord(b.dataset.rm); renderRecords(); toast('已刪除一筆紀錄'); }));
  $('tab-records').querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    const r = all.find((x) => x.id === b.dataset.view);
    if (!r) return;
    $('recBody').innerHTML = `
      <p class="case">${esc(r.caseLabel)}</p>
      <h3>被告 ${esc(r.name)}</h3>
      <p>供詞：「${esc(r.message || '（保持沉默）')}」</p>
      <p><b>罪名：</b>${esc((r.charges || []).map((c) => c.name).join('、'))}</p>
      <p><b>刑期：</b>${esc(r.sentence)}</p>
      <p><b>附加處分：</b>${esc(r.extra)}</p>
      <p><b>罰金：</b>${esc(r.fine)}</p>
      <ol>${(r.charges || []).map((c) => `<li>${esc(c.why)}</li>`).join('')}</ol>`;
    $('recDialog').showModal();
  }));
}

// 需要按兩次的危險按鈕
function armButton(btn, armedText, action) {
  const orig = btn.textContent;
  let armed = false;
  btn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      btn.textContent = armedText;
      setTimeout(() => { armed = false; btn.textContent = orig; }, 3000);
      return;
    }
    action();
  });
}

// ---------- 存檔與發布 ----------
function renderPublish() {
  $('tab-publish').innerHTML = `
    <h2>存檔與發布</h2>
    <div class="grid">
      <div class="card">
        <h3>只改展場這台電腦</h3>
        <p>按下面的「儲存到這台電腦」就好。遊戲頁會在回到主畫面時自動套用，不用重新整理。換電腦或清除瀏覽資料，這些修改就會不見。</p>
        <button type="button" class="ghost danger" id="clearLocal">清除這台電腦的修改</button>
      </div>
      <div class="card">
        <h3>讓所有電腦、GitHub 網站都生效</h3>
        <ol>
          <li>按「下載 settings.json」。</li>
          <li>把下載的 settings.json 放進 VS Code 的 absurd-court 資料夾最外層（和 index.html 同一層），覆蓋舊的。</li>
          <li>在 VS Code 左邊的「原始碼控制」寫一句說明，按「提交」再按「同步變更」推上 GitHub。或是把檔案傳給 Claude，請它幫你更新。</li>
        </ol>
        <p class="help">${SOURCES.file ? '目前專案裡已經有 settings.json，正在生效。' : '目前專案裡還沒有 settings.json，用的是程式裡的預設值。'}</p>
        <button type="button" class="ghost" id="copyJson">複製設定內容</button>
      </div>
      <div class="card">
        <h3>匯入與還原</h3>
        <label class="ghost file-btn">匯入 settings.json<input type="file" id="importSettings" accept="application/json,.json"></label>
        <button type="button" class="ghost danger" id="resetAll">全部還原成預設值</button>
        <p class="help">匯入或還原後，記得按「儲存到這台電腦」或下載 settings.json 才會生效。</p>
      </div>
    </div>`;
  armButton($('clearLocal'), '再按一次確定清除', () => {
    clearLocal();
    toast('已清除這台電腦的修改，重新載入中…');
    dirty = false;
    setTimeout(() => location.reload(), 600);
  });
  armButton($('resetAll'), '再按一次確定還原', () => { draft = clone(DEFAULTS); renderAll(); markDirty('已還原成預設值，記得儲存'); });
  $('copyJson').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(cleanDraft(), null, 2)); toast('已複製'); } catch (e) { toast('這個瀏覽器不允許複製'); }
  });
  $('importSettings').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s.config && !s.world && !s.poseCharges) throw new Error('bad');
      draft = { ...clone(DEFAULTS), ...s };
      renderAll();
      markDirty('已匯入，記得儲存');
    } catch (err) { toast('這個檔案不是荒謬法庭的設定檔'); }
  });
}

// ---------- 共用 ----------
function renderAll() {
  renderBasic();
  renderCharges();
  renderWords();
  renderWorld();
  renderRecords();
  renderPublish();
}

function markDirty(msg) {
  dirty = true;
  $('saveMsg').textContent = msg || '有修改尚未儲存';
  $('saveBar').classList.add('dirty');
}

function toast(msg) {
  $('saveMsg').textContent = msg;
}

function cleanDraft() {
  const d = clone(draft);
  d.textRules = d.textRules.filter((r) => r.name && r.words?.length);
  return d;
}

function validate(d) {
  if (!(d.config.ANALYZE_SECONDS >= 3)) return '分析秒數至少要 3 秒';
  for (const [k, c] of Object.entries(d.poseCharges)) {
    if (!c.name) return `「${TRIGGERS[k]}」的罪名不能空白`;
    if (!c.sentences.length) return `「${TRIGGERS[k]}」至少要有一個刑期`;
  }
  if (!d.extras.length) return '附加處分至少要有一個';
  if (!d.fineUnits.length) return '罰金單位至少要有一個';
  return '';
}

// 所有輸入欄位：改了就更新草稿
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset?.path) return;
  setPath(draft, el.dataset.path, fromInput(el));
  if (el.type === 'range') el.nextElementSibling.textContent = el.value;
  markDirty();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset?.path && (el.type === 'checkbox' || el.tagName === 'SELECT')) { setPath(draft, el.dataset.path, fromInput(el)); markDirty(); }
});

$('saveBtn').addEventListener('click', () => {
  const d = cleanDraft();
  const err = validate(d);
  if (err) { toast(`沒有儲存：${err}`); return; }
  try {
    writeLocal(d);
    dirty = false;
    $('saveBar').classList.remove('dirty');
    toast('已儲存到這台電腦，遊戲回到主畫面時會自動套用');
    updateSource();
  } catch (e) { toast('儲存失敗，這個瀏覽器不允許存資料'); }
});

$('downloadBtn').addEventListener('click', () => {
  const d = cleanDraft();
  const err = validate(d);
  if (err) { toast(`沒有下載：${err}`); return; }
  const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'settings.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('已下載 settings.json，照「存檔與發布」的步驟放進專案');
});

// 分頁切換
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${b.dataset.tab}`));
  if (b.dataset.tab === 'records') renderRecords();
  location.hash = b.dataset.tab;
});
if (location.hash) document.querySelector(`#tabs button[data-tab="${location.hash.slice(1)}"]`)?.click();

window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
// 遊戲在另一個分頁產生新判決時，紀錄自動更新
window.addEventListener('storage', (e) => { if (e.key === CONFIG.STORAGE_KEY) renderRecords(); });

function updateSource() {
  const parts = [];
  parts.push(SOURCES.file || FILE_SETTINGS ? '專案的 settings.json' : '程式預設值');
  if (readLocal()) parts.push('這台電腦的修改');
  $('source').textContent = `目前生效：${parts.join(' ＋ ')}`;
}

renderAll();
updateSource();
