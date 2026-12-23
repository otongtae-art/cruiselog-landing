// 고정값 없애기 시험(2026-12-23): 다시 배포하지 않은 사이트를 오늘·1·3·6달 뒤 날짜로 연다. 지난 일정이 안 보이고, 칸이 바뀌고, 빈 칸이 없어야 한다.
async (page) => {
  const BASE = 'http://127.0.0.1:8765', out = [], errs = [], E = encodeURIComponent;
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : ' | ' + x));
  const add = (m) => { const d = new Date(Date.now() + 9 * 36e5); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
  const fake = (p, t, hh) => p.addInitScript(([t, hh]) => { const R = Date, b = R.parse(t + 'T' + hh + '+09:00'), s = R.now(); window.__skip = 0; const now = () => b + (R.now() - s) + window.__skip; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }; }, [t, hh || '09:00:00']);
  const seen = {}, cuts = {};
  for (const m of [0, 1, 3, 6]) {
    const T = add(m), p = await page.context().newPage(); p.on('pageerror', (e) => errs.push(T + ' ' + String(e).slice(0, 160)));
    await p.setViewportSize({ width: 1440, height: 900 }); await p.route('**/*', (r) => r.continue()); await fake(p, T);
    const go = async (u, w) => { await p.goto(BASE + u); await p.waitForSelector(w || 'main'); await p.waitForTimeout(700); };
    await go('/', '.qp-a'); ok(T + ' 오늘', (await p.evaluate(() => CF.today)) === T);
    const chips = await p.locator('[data-qk] li:not(.qp-all) .qp-a').allInnerTexts(); seen[m] = chips.map((x) => x.replace(/\s+/g, ' ')).join(' / ');
    ok(T + ' 바로 찾아보기', chips.length > 0 && chips.every((c) => /[1-9][\d,]*개/.test(c)), seen[m]);
    const blank = await p.evaluate(() => [...document.querySelectorAll('main section')].filter((s) => s.offsetParent && (!s.innerText.trim() || [...s.querySelectorAll('ul,ol')].some((l) => l.offsetParent && !l.children.length))).map((s) => s.className)); ok(T + ' 첫 화면 빈 칸 없음', !blank.length, blank.join());
    await go('/find/?sort=date', '.rw'); const days = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); const id = [...document.querySelectorAll('.rw-a')].map((a) => new URL(a.href).searchParams.get('id')); return id.map((i) => j.rows.find((r) => r.id === i).date); });
    ok(T + ' 결과에 지난 일정 없음', days.length > 0 && days.every((d) => d >= T), days.slice(0, 3).join(' '));
    const n = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.filter((r) => r.date >= CF.today).length; }); ok(T + ' 결과 개수', +(await p.locator('[data-fd-count]').first().innerText()).replace(/\D/g, '') === n, n);
    await p.locator('[data-sq="to"]').first().click(); await p.waitForTimeout(400); const q = await p.locator('.sq-p .sq-l [data-o] b').allInnerTexts(); ok(T + ' 창 바로 고르기', q.length > 2, q.slice(0, 7).join(', ')); await p.keyboard.press('Escape');
    await go('/find/anywhere/', '.rc'); await p.waitForTimeout(400); const sel = await p.evaluate(() => [...document.querySelectorAll('select')].map((s) => [...s.options].slice(1).map((o) => o.textContent).join(','))), st = await p.locator('.st').allInnerTexts(), rc = await p.locator('.rc:visible').count(), mon = await p.locator('.mc:visible').evaluateAll((a) => a.map((x) => x.dataset.m));
    cuts[m] = sel.join(' | ') + ' | ' + st.join(','); ok(T + ' 어디든지', rc > 0 && st.length > 1 && mon.every((x) => x >= T.slice(0, 7)), rc + '지역 ' + cuts[m]);
    for (const s of await p.locator('.st').all()) { await s.click(); await p.waitForTimeout(150); if (!(await p.locator('.rc:visible').count())) ok(T + ' 스타일 빈 칸', false, await s.innerText()); await s.click(); }
    for (const u of ['/v/', '/topic/deal/', '/topic/month/', '/v/busan-msc-bellissima-2027-01-26/', '/v/auto-cheap-top3-2027-04-27/', '/v/korea-ports-2027/', '/v/pick-diamond-princess-japan-9n/']) {
      await go(u); const r = await p.evaluate((T) => { const g = !!document.querySelector('.ep.is-ended'); return { g, line: [...document.querySelectorAll('.ps-gone')].some((x) => x.offsetParent), past: [...document.querySelectorAll('[data-day]')].filter((x) => x.dataset.day < T && !(g && x.matches('.ps-list li, .sc'))).length, empty: [...document.querySelectorAll('main ul, main ol')].filter((x) => x.offsetParent && !x.children.length).length, x: document.documentElement.scrollWidth > innerWidth }; }, T);
      ok(T + ' ' + u, !r.past && !r.empty && !r.x && r.g === r.line, r.g ? '떠난 배 안내' : ''); }
    await p.close();
  }
  ok('여행지 칸이 날짜마다 다름', new Set(Object.values(seen)).size === 4); ok('예산·박수·스타일이 날짜마다 다름', new Set(Object.values(cuts)).size > 1, new Set(Object.values(cuts)).size + '가지');
  // 한국 출발이 하나도 없으면 첫 칸을 숨긴다
  { const p = await page.context().newPage(); await p.route('**/find/data.json', async (r) => { const j = await (await r.fetch()).text(); await r.fulfill({ contentType: 'application/json', body: j.replace(/"korea":(true|1)/g, '"korea":0') }); });
    await p.goto(BASE + '/'); await p.waitForSelector('.qp-a'); await p.waitForTimeout(400); const k = await p.evaluate(async () => CF.unpack(await (await fetch('/find/data.json')).json()).rows.filter((r) => r.korea).length), t = await p.locator('[data-qk] li:not(.qp-all) .qp-a').allInnerTexts(); ok('한국 출발 0개면 그 칸 숨김', k === 0 && !t.some((x) => /한국에서/.test(x)), 'korea ' + k + ' / ' + t[0].replace(/\s+/g, ' ')); await p.close(); }
  // 새로 들어온 크루즈: 8일 뒤에는 저절로 사라진다(시험 자료)
  for (const [d, want] of [[2, true], [9, false]]) { const p = await page.context().newPage(), day = add(0); await fake(p, new Date(Date.parse(day) + d * 864e5).toISOString().slice(0, 10));
    await p.addInitScript((day) => { let cf; Object.defineProperty(window, 'CF', { configurable: true, get: () => cf, set: (v) => { cf = v; } }); const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (!/find\/data\.json/.test(String(a[0]))) return r; const j = await r.json(); window.__nw = day; const c = j.cols || j.keys; if (Array.isArray(j.rows) && !Array.isArray(j.rows[0])) j.rows.forEach((x) => { x.nw = day; }); else window.__pack = Object.keys(j).join(); return new Response(JSON.stringify(j)); }; }, day);
    await p.goto(BASE + '/'); await p.waitForSelector('.qp-a'); await p.waitForTimeout(500); const v = await p.locator('[data-nw] li:visible').count(), pk = await p.evaluate(() => window.__pack || ''); ok('새로 들어온 크루즈 ' + d + '일 뒤 ' + (want ? '보임' : '숨김'), (v > 0) === want, v + '줄 ' + pk); await p.close(); }
  // 열어 둔 채 자정이 지나면 저절로 새 날짜로
  { const p = await page.context().newPage(); await fake(p, add(0), '23:59:50'); await p.goto(BASE + '/'); await p.waitForSelector('.qp-a'); const a = await p.evaluate(() => CF.today); await p.bringToFront(); let loads = 0; p.on('load', () => loads++); await p.evaluate(() => { window.__skip = 6e4; document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(1500); ok('자정이 지나면 화면을 다시 엶', loads >= 1, a + ', 다시 연 횟수 ' + loads); await p.close(); }
  // 보는 사람이 다른 나라 시간이어도 한국 날짜
  { const c = await page.context().browser().newContext({ timezoneId: 'America/Los_Angeles' }), p = await c.newPage(); await p.goto(BASE + '/'); await p.waitForSelector('.qp-a'); ok('미국 시간 기기에서도 한국 날짜', (await p.evaluate(() => CF.today)) === add(0)); await c.close(); }
  ok('화면 오류 없음', !errs.length, errs.join(' ; ')); await page.bringToFront(); return out.join('\n');
}
