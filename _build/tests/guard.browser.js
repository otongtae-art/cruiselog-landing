// 갑자기 뛴 요금(hd): 목록에는 있고 최저가·추천 자리에는 없다. 자료를 바꿔 넣어 확인한다(실제 자료 파일은 그대로).
async (page) => {
  const B = 'http://127.0.0.1:8765', out = [], ok = (n, v, x) => out.push((v ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : ' | ' + x));
  const errs = [];
  for (const [w, h] of [[375, 812], [1280, 900]]) {
    const c = await page.context().browser().newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, timezoneId: 'Asia/Seoul' });
    let mode = 'plain', bad = null;
    await c.route('**/find/data.json', async r => {
      const res = await r.fetch(), j = await res.json(), T = j.T || j.t || [], R = v => typeof v === 'number' ? T[v] : v;
      const xs = j.rows.filter(x => R(x.region) === '일본' && !x.hd && x.date > j.built.slice(0, 10)), v = xs[Math.floor(xs.length / 2)];
      bad = v.id;
      if (mode !== 'plain') { v.fares.forEach(f => { f.amt = 5; }); (v.sel || []).forEach(s => { s.krw = 7000; s.amt = s.cur === 'KRW' ? 7000 : 5; }); if (mode === 'hd') v.hd = 1; }
      await r.fulfill({ response: res, json: j });
    });
    const read = async () => {
      const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); const o = {};
      await p.goto(B + '/find/?region=%EC%9D%BC%EB%B3%B8'); await p.waitForSelector('.rw .cmpb'); await p.waitForTimeout(500);
      o.first = await p.locator('.rw .rw-p b').first().innerText(); o.n = await p.locator('[data-fd-count]').innerText();
      o.tabs = (await p.locator('.fd-sort').textContent());
      o.side = await p.evaluate(() => /(^|[^\d.,])(0\.7만|7,000)원/.test(document.querySelector('#fd-filter').textContent));
      await p.goto(B + '/find/?region=%EC%9D%BC%EB%B3%B8&sort=best'); await p.waitForSelector('.rw .cmpb'); await p.waitForTimeout(400); o.best = await p.locator('.rw a.rw-a').first().getAttribute('href');
      await p.goto(B + '/find/anywhere/'); await p.waitForSelector('.rc'); await p.waitForTimeout(500);
      o.any = await p.evaluate(() => [...document.querySelectorAll('.rc')].filter(x => x.querySelector('.rc-t b').textContent === '일본').map(x => x.querySelector('.rc-p').innerText).join());
      await p.goto(B + '/'); await p.waitForSelector('.qp b'); await p.waitForTimeout(500); o.home = await p.locator('main').innerText();
      await p.goto(B + '/find/trip/?id=' + bad); await p.waitForSelector('.tp-cta'); o.trip = await p.locator('.tp-buy').innerText();
      await p.close(); return o;
    };
    const a = await read(); mode = 'raw'; const r = await read(); mode = 'hd'; const g = await read();
    ok(w + ' 막지 않으면 틀린 값이 맨 앞(시험이 진짜로 보는지)', r.first !== a.first && r.any !== a.any, r.first + ' / ' + r.any.replace(/\n/g, ' '));
    ok(w + ' 목록 맨 앞 요금 그대로', g.first === a.first, g.first); ok(w + ' 일정 수 그대로(목록에는 있음)', g.n === a.n, g.n);
    ok(w + ' 정렬 단추 요금 그대로', g.tabs === a.tabs); ok(w + ' 거르기 칸에 틀린 최저가 없음', !g.side);
    ok(w + ' 추천순 맨 앞 아님', g.best.indexOf(bad) < 0); ok(w + ' 어디든지 일본 최저가 그대로', g.any === a.any, g.any.replace(/\n/g, ' '));
    ok(w + ' 첫 화면 그대로', g.home === a.home); ok(w + ' 일정 화면은 열림', /만원|원/.test(g.trip));
    await c.close();
  }
  ok('화면 오류 없음', !errs.length, errs.join());
  return out.join('\n');
}
