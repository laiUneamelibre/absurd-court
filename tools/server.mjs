// =============================================================
//  請你站好 ‧ 本機伺服器（不用安裝任何套件，只要有 Node.js）
//  在 VS Code 按 F5，或在終端機輸入：node tools/server.mjs
//  然後打開 http://127.0.0.1:5500
//  ※ 鏡頭只能在本機（127.0.0.1／localhost）或 https 網址下使用，所以一定要用伺服器開。
// =============================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5500;
const HOST = '127.0.0.1'; // 只給這台電腦用，別人連不進來

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const server = http.createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    res.writeHead(400).end('網址格式錯誤');
    return;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, rel);
  // 不讓網址跑到專案資料夾外面
  if (!file.startsWith(ROOT + path.sep)) {
    res.writeHead(403).end('不能讀這個位置');
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('找不到檔案');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store', // 改了檔案，重新整理就看得到
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    // 伺服器已經開著（或 Live Server 正在用同一個埠號），直接沿用
    console.log(`\n  埠號 ${PORT} 已經有伺服器開著，直接沿用。`);
    console.log('  請你站好伺服器已啟動');
    console.log(`  遊戲：http://127.0.0.1:${PORT}/\n`);
    process.exit(0);
  }
  console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  請你站好伺服器已啟動');
  console.log(`  遊戲：http://127.0.0.1:${PORT}/`);
  console.log(`  後台：http://127.0.0.1:${PORT}/admin.html`);
  console.log('  要關掉：在這個終端機按 Ctrl + C');
  console.log('');
});
