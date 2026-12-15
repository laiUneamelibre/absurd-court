// =============================================================
//  荒謬法庭 ‧ 判決紀錄
//  紀錄存在這台電腦瀏覽器的 localStorage 裡（展場那台電腦專用）。
//  換電腦、換瀏覽器、清除瀏覽資料都會看不到舊紀錄，記得用「匯出」備份。
// =============================================================
import { CONFIG } from './config.js';

let mem = []; // localStorage 不能用時的備援

export function loadRecords() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    mem = Array.isArray(list) ? list : [];
  } catch (e) {
    console.warn('讀取紀錄失敗', e);
  }
  return mem;
}

export function saveRecord(v) {
  mem = [v, ...mem].slice(0, CONFIG.MAX_RECORDS);
  persist();
  return mem;
}

export function clearRecords() {
  mem = [];
  persist();
  return mem;
}

function persist() {
  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(mem));
  } catch (e) {
    console.warn('紀錄存不進去（可能是空間滿了或瀏覽器不允許）', e);
  }
}

export function exportRecords() {
  const blob = new Blob([JSON.stringify(mem, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const d = new Date();
  a.href = URL.createObjectURL(blob);
  a.download = `荒謬法庭判決紀錄_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function nextCaseNo() {
  return mem.reduce((m, r) => Math.max(m, r.caseNo || 0), 0) + 1;
}

export function deleteRecord(id) {
  mem = mem.filter((r) => r.id !== id);
  persist();
  return mem;
}

// 匯入（和現有紀錄合併，同一筆不會重複）
export function importRecords(list) {
  if (!Array.isArray(list)) throw new Error('格式不對');
  const ok = list.filter((r) => r && r.id && r.name && Array.isArray(r.charges));
  const ids = new Set(mem.map((r) => r.id));
  mem = [...mem, ...ok.filter((r) => !ids.has(r.id))].sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, CONFIG.MAX_RECORDS);
  persist();
  return { added: ok.filter((r) => !ids.has(r.id)).length, all: mem };
}
