// 화면 시험을 한꺼번에 돌린다(2026-12-26). 만든 사이트를 이 컴퓨터에서만 열고(시험 글의 127.0.0.1:8765 는 그때 빈 자리로 바꾼다), 실제 사이트는 부르지 않는다.
//   node _build/tests/run.cjs <만든 사이트 폴더> [시험 이름 ...]        예: node _build/tests/run.cjs C:/임시/site order find
//   GONE=<떠난 뒤 날짜로 만든 폴더>  : order 시험의 '떠난 편'(build.py --today … --out …)
//   ON=<세기·제휴를 켠 설정으로 만든 폴더> : switch 시험(build.py --config … --out …)
// 크롬과 Playwright 가 있어야 한다. Playwright 는 PLAYWRIGHT 환경값이나 파이썬 playwright 안의 것을 쓴다(따로 까는 것 없음).
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os'), { execFileSync } = require('child_process');
const [root0, ...names] = process.argv.slice(2), root = root0 && path.resolve(root0), here = __dirname, AT_ONCE = 4;
if (!root) { console.error('만든 사이트 폴더를 적어야 함'); process.exit(2); }
function tool() {
  const tries = [process.env.PLAYWRIGHT, 'playwright', 'playwright-core'].filter(Boolean);
  for (const t of tries) { try { return require(t); } catch (e) { /* 다음 */ } }
  for (const py of [process.env.PYTHON, 'python', 'python3'].filter(Boolean)) {
    try { return require(path.join(execFileSync(py, ['-c', 'import playwright,os;print(os.path.dirname(playwright.__file__))'], { encoding: 'utf8' }).trim(), 'driver', 'package')); } catch (e) { /* 다음 */ }
  }
  console.error('Playwright 를 못 찾음'); process.exit(2);
}
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', xml: 'application/xml; charset=utf-8', txt: 'text/plain; charset=utf-8' };
// Vercel 처럼 /find → find/index.html, /a → a.html. 폴더 밖으로는 나가지 않는다
function open(dir, p) {
  const base = path.resolve(dir), at = path.resolve(base, '.' + path.posix.normalize('/' + p));
  if (at !== base && !at.startsWith(base + path.sep)) return null;
  return [at, path.join(at, 'index.html'), at + '.html'].find((f) => fs.existsSync(f) && fs.statSync(f).isFile()) || null;
}
const DIRS = { _gone: process.env.GONE && path.resolve(process.env.GONE), _on: process.env.ON && path.resolve(process.env.ON) };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), m = /^\/(_gone|_on)(\/.*|$)/.exec(p);
  const f = m ? DIRS[m[1]] && open(DIRS[m[1]], m[2]) : open(root, p);
  if (!f) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TYPE[path.extname(f).slice(1)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
// 시험마다 돌려주는 모양이 둘이다: 'PASS …/FAIL …' 글, 또는 { result, bad }. 아무것도 확인하지 않은 시험은 실패로 센다
function lines(v) {
  const s = v && v.result ? [(v.result === '통과' ? 'OK   전체' : ''), ...(v.bad || []).map((x) => 'FAIL ' + x)].filter(Boolean).join('\n') : String(v);
  return /^\s*(OK|PASS|FAIL)/m.test(s) ? s : 'FAIL 확인한 것이 없음: ' + s.slice(0, 200);
}
(async () => {
  const { chromium } = tool();
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  const spot = '127.0.0.1:' + server.address().port, shots = fs.mkdtempSync(path.join(os.tmpdir(), 'cruise-tests-'));
  fs.mkdirSync(path.join(shots, '.playwright-mcp')); process.chdir(shots);      // 화면 사진은 저장소가 아니라 임시 폴더에
  const list = fs.readdirSync(here).filter((f) => f.endsWith('.browser.js')).map((f) => f.replace('.browser.js', '')).filter((n) => !names.length || names.includes(n));
  let bad = 0; const queue = list.slice();
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    while (queue.length) {
      const n = queue.shift(), t0 = Date.now(); let out;
      const b = await chromium.launch({ channel: 'chrome', headless: true });
      try {
        const page = await (await b.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul' })).newPage();
        out = lines(await (0, eval)('(' + fs.readFileSync(path.join(here, n + '.browser.js'), 'utf8').replace(/^(\s*\/\/[^\n]*\n)+/, '').replace(/127\.0\.0\.1:8765/g, spot).trim().replace(/;$/, '') + ')')(page));
      } catch (e) { out = 'FAIL 시험이 멈춤: ' + String(e && e.message).slice(0, 300); }
      await b.close(); const fails = out.split('\n').filter((l) => /^\s*FAIL/.test(l)); if (fails.length) bad++;
      console.log(`${fails.length ? '✗' : '✓'} ${n} (${((Date.now() - t0) / 1000).toFixed(0)}초) 통과 ${out.split('\n').filter((l) => /^\s*(OK|PASS)/.test(l)).length} · 실패 ${fails.length}` + (fails.length ? '\n  ' + fails.map((l) => l.slice(0, 600)).join('\n  ') : ''));
      if (process.env.VERBOSE) console.log(out);
    }
  }));
  server.close(); console.log('화면 사진: ' + shots); process.exit(bad ? 1 : 0);
})();
