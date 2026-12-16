// =============================================================
//  請你站好 ‧ 設定檔
//  想改秒數、音效、模型準確度，只要改這個檔案就好。
//  改完存檔，瀏覽器重新整理（Live Server 會自動重整）。
// =============================================================

export const CONFIG = {
  // ---------- 時間（秒） ----------
  ANALYZE_SECONDS: 10, // 肢體辨識＋供詞分析的時間
  // 判決結果顯示多久後自動回到主畫面。
  // 0 = 不自動關閉，要按「結束審判」按鈕（或鍵盤 Enter）才回主畫面。
  // 想改回自動，例如 15 秒就改成 15。
  VERDICT_SECONDS: 0,

  // ---------- 聲音 ----------
  SOUND: true, // 音效（全部用瀏覽器即時合成，沒有版權問題）
  SPEAK_VERDICT: true, // 用瀏覽器內建語音朗讀判決主文
  SPEAK_RATE: 1.05, // 朗讀速度
  SPEAK_PITCH: 0.8, // 朗讀音高（低一點比較像法官）

  // ---------- 肢體辨識 ----------
  // 'full' 比較準（建議展覽用）、'lite' 比較快（舊電腦可改這個）
  POSE_MODEL: 'full',
  MODEL_PATHS: {
    lite: 'models/pose_landmarker_lite.task',
    full: 'models/pose_landmarker_full.task',
  },
  MAX_POSES: 3, // 最多同時偵測幾個人（兩人以上會觸發「非法集會罪」）
  MIN_DETECTION: 0.6, // 偵測門檻，越高越不會誤判，但太高會抓不到人
  MIN_TRACKING: 0.6,
  SMOOTHING: 0.55, // 骨架平滑度 0~1，越大越即時、越小越穩定
  MIRROR: true, // 鏡像顯示（像照鏡子）
  // 鏡頭畫面風格：
  // 'ascii' = 文字人形（人用字元組成，背景是網點紙，真實畫面只留淡淡一層）
  // 'video' = 真實畫面＋骨架線
  CAM_LOOK: 'ascii',

  // MediaPipe 程式庫：先用專案裡的檔案（離線也能用），失敗才用網路 CDN
  MEDIAPIPE_LOCAL: 'vendor/mediapipe/vision_bundle.mjs',
  MEDIAPIPE_WASM_LOCAL: 'vendor/mediapipe/wasm',
  MEDIAPIPE_CDN: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs',
  MEDIAPIPE_WASM_CDN: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',

  // ---------- 輸入 ----------
  NAME_MAX: 12,
  MESSAGE_MAX: 60,
  // 不雅字詞會被換成 ●●（可以自己加）
  BANNED_WORDS: ['幹你娘', '靠北', '機掰', '雞掰', '白癡', '智障', '去死', 'fuck', 'shit'],

  // ---------- 判決紀錄 ----------
  STORAGE_KEY: 'absurdCourt.records.v1', // 紀錄存在這台電腦的瀏覽器裡
  MAX_RECORDS: 500,

  // ---------- 其他 ----------
  // true = 不開鏡頭，用「示範被告」跑流程（網址加 ?demo 也可以）
  FORCE_DEMO: false,
};
