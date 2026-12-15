# 荒謬法庭 Absurd Court

碩士期末發表互動作品。觀眾輸入姓名和想對法院說的話，站在鏡頭前 10 秒，
虛構國家「鬆餅聯邦」的荒謬最高法院會用「肢體測謊儀」（瀏覽器肢體辨識）
觀察他的姿勢，再加上供詞分析，判出浮誇荒謬的罪名與刑期。
每一筆判決都會累積在右側的「判決紀錄」，其他觀眾可以點開來看。

> 本作品所有國家、法律、歷史與判決皆為虛構。

---

## 一、用 VS Code 在自己電腦上跑起來

1. 用 VS Code 打開整個 `absurd-court` 資料夾（檔案 → 開啟資料夾）。
2. 左邊「延伸模組」搜尋 **Live Server**（作者 Ritwick Dey），按安裝。
3. 在 `index.html` 上按右鍵 → **Open with Live Server**。
4. 瀏覽器會打開 `http://127.0.0.1:5500`，按「允許」使用相機就可以玩了。

> 一定要用 Live Server（或任何本機伺服器）打開，直接雙擊 `index.html` 會因為瀏覽器安全限制而無法辨識。
> 建議用 **Chrome** 或 **Edge**。

## 二、想改的東西在哪裡

| 想改什麼 | 改哪個檔案 |
|---|---|
| 分析秒數（目前 10 秒） | `js/config.js` 的 `ANALYZE_SECONDS` |
| 判決畫面怎麼關（目前 0 = 手動按「結束審判」或 Enter；改成數字就是幾秒後自動回主畫面） | `js/config.js` 的 `VERDICT_SECONDS` |
| 音效開關、語音朗讀判決 | `js/config.js` 的 `SOUND`、`SPEAK_VERDICT` |
| 辨識準確度（舊電腦太慢可改 `'lite'`） | `js/config.js` 的 `POSE_MODEL` |
| 國家歷史、罪名、刑期、判決結尾句 | `js/world.js` |
| 判刑規則（什麼動作對應什麼罪） | `js/judge.js` 的 `scorePose` |
| 顏色、字體、版面 | `css/style.css` 最上面的 `:root` |

## 三、操作說明（展場用）

- **全螢幕**：右上角「全螢幕」按鈕。
- **Esc**：審判中按 Esc 可以中斷、回到主畫面。
- **判決畫面**：按「結束審判」或鍵盤 **Enter** 回到主畫面。
- **姓名欄按 Enter** 跳到下一格，**供詞欄按 Enter** 直接開始審判。
- **沒有鏡頭**時會自動變成「示範模式」，由一個示範被告跑完整個流程；
  網址後面加 `?demo` 也能強制進入示範模式。
- **判決紀錄只存在那台電腦的瀏覽器裡**。展覽結束前請按「匯出紀錄」備份成 JSON 檔。
- 判決書上的「姿勢存證」只畫骨架線條，**不會拍照、不會存任何影像**。

## 四、辨識了哪些動作

雙手高舉、單手舉起、雙臂張開（T 字）、雙手交叉、雙手叉腰、手靠近臉、
身體傾斜、歪頭、跳舞（躁動）、靜止不動、太靠近 / 太遠離鏡頭、蹲低、
不站在中間、兩人以上同框、完全不出現。

供詞會找關鍵詞（例如：愛、錢、珍奶、貓、作業、星期一、鴿子、枕頭…），
沒有關鍵詞就看供詞的樣子（沉默、問號、驚嘆號、英文、數字、太長、太短）。

## 五、放上 GitHub Pages

1. 把整個資料夾推到 GitHub 的一個 repository。
2. repository → Settings → Pages → Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
3. 等一兩分鐘，網址會是 `https://你的帳號.github.io/repository名稱/`。

GitHub Pages 是 https，相機可以正常使用。

## 使用的技術

- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)（Apache 2.0），程式庫與模型已放在 `vendor/` 和 `models/`，展場沒網路也能跑。
- 所有音效都由 Web Audio 即時合成，沒有使用任何音檔。
- 判決朗讀使用瀏覽器內建語音。
