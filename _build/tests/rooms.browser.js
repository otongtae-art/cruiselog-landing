// 여러 명이 한 방을 채울 때의 요금(8인실 등) 시험: 요금이 보이는 곳마다 방 조건이 함께 나오는지, 사람 수를 잘못 곱하지 않는지,
// 한 배가 목록·패키지·새로 들어온 칸을 채우지 않는지. 배 이름은 자료에서 고른다(그런 일정이 없으면 건너뛴다).
async (page) => {
  const B = 'http://127.0.0.1:8765', out = [], errs = [], E = encodeURIComponent;
  const ck = (n, ok, more) => out.push((ok ? 'PASS ' : 'FAIL ') + n + (more ? ' | ' + more : ''));
  const ctx = await page.context().browser().newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul' }), p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(p.url() + ' ' + e.message));
  const txt = (s) => p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.innerText.replace(/\s+/g, ' ')), s);
  const find = async (q) => { await p.goto(B + '/find/' + q); await p.waitForSelector('.rw .hrt, .fd-none h2'); await p.waitForTimeout(400); };
  for (const [name, width, height] of [['휴대폰', 390, 844], ['컴퓨터', 1440, 900]]) {
    await p.setViewportSize({ width, height }); await p.goto(B + '/'); await p.waitForSelector('.qp-a');
    const X = await p.evaluate(async () => {
      const j = CF.unpack(await (await fetch('/find/data.json')).json()), rs = j.rows.filter((r) => r.date >= CF.today), c = rs.filter((r) => r.cd), k = rs.filter((r) => r.korea);
      if (!c.length) return null; const lo = k.slice().sort((a, b) => (a.hd || 0) - (b.hd || 0) || a.lo - b.lo)[0];
      return { n: c.length, ship: c[0].ship, port: c[0].port, cd: c[0].cd, koreaCd: lo.cd || '', koreaN: k.length, stop: (c.find((r) => (r.cty || []).length > 1) || { cty: [] }).cty,
        ids: c.filter((r, i) => c.findIndex((x) => x.pn === r.pn) === i).map((r) => r.id), two: c.filter((r) => CF.roomFor(r, 2)).map((r) => r.id)[0], tax: (c.find((r) => r.sel.length > 1 && r.sel.some((x) => x.tx)) || {}).id };
    });
    if (!X) { ck(name + ' 여러 명 방 요금 일정 없음(건너뜀)', true); continue; }
    const q0 = (await txt('[data-qk] li:not(.qp-all) .qp-a')).find((x) => x.includes('한국에서')) || ''; ck(name + ' 첫 화면 한국 칸에 조건', !X.koreaCd || q0.includes(X.koreaCd), q0);
    const nw = await txt('[data-nw] li'); ck(name + ' 새로 들어온 칸을 채우지 않음', nw.length <= 4 && nw.filter((t) => t.includes(X.ship)).length <= 1, nw.length + '줄');
    await p.goto(B + '/find/anywhere/'); await p.waitForFunction(() => (document.querySelector('[data-any-n]') || {}).textContent); await p.waitForTimeout(300);
    const rc = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()), by = {}; j.rows.filter((r) => r.date >= CF.today).forEach((r) => r.rg.forEach((g) => { const o = by[g]; if (!o || (r.hd || 0) < (o.hd || 0) || ((r.hd || 0) === (o.hd || 0) && r.lo < o.lo)) by[g] = r; }));
      return [...document.querySelectorAll('.rc')].map((e) => { const g = e.querySelector('.rc-t b').innerText, c = e.querySelector('.cd'); return { g, want: ((r) => r.cd || (r.tl === '세금 별도' ? r.tl : ''))(by[g] || {}), got: c && c.offsetHeight > 0 ? c.innerText : '' }; }); });
    ck(name + ' 지역 카드에 조건이 보임', rc.length > 0 && rc.every((x) => x.want === x.got), rc.filter((x) => x.want || x.got).map((x) => x.g + ' ' + x.got).join(', '));
    await find('?port=' + E(X.port)); const cards = await txt('.rw'), mine = cards.filter((t) => t.startsWith(X.ship));
    ck(name + ' 카드마다 방과 세금', mine.length > 0 && mine.every((t) => /\d+인실 · 세금 (별도|포함)/.test(t)), mine[0]);
    ck(name + ' 카드 조건이 안 잘림', await p.evaluate(() => [...document.querySelectorAll('.rw-c')].every((e) => e.scrollWidth <= e.clientWidth + 1)));
    ck(name + ' 한 배가 출발 항구 목록을 채우지 않음', mine.length <= 4 && cards.length > mine.length, mine.length + '/' + cards.length);
    ck(name + ' 여러 명 방에 사람 수를 곱하지 않음', mine.every((t) => !/\d명 [\d.,]+만원/.test(t)));
    await p.locator('.rw-dt summary').first().click(); await p.waitForTimeout(200); ck(name + ' 날짜 요금 별표 설명', (await txt('.rw .cd-note')).length > 0);
    const pk = (await txt('[data-pk] > li')).filter((t) => t.includes(X.ship)); ck(name + ' 패키지는 박수마다 한 줄', pk.length <= 3, pk.length + '줄');
    if (width < 900) { await p.click('[data-fd-open]'); await p.waitForTimeout(400); }
    ck(name + ' 거르기 별표 설명', (await txt('#fd-filter')).every((t) => !/만원\*/.test(t) || t.includes('* 여러 명이')));
    for (const c of X.stop.filter((c) => c !== '대한민국')) { await find('?cty=' + E(c)); const a = await txt('.rw'); ck(name + ' ' + c + ' 결과를 채우지 않음', a.filter((t) => t.startsWith(X.ship)).length <= 2, a.filter((t) => t.startsWith(X.ship)).length + '/' + a.length); }
    await find('?ship=' + E(X.ship) + '&sort=best'); ck(name + ' 추천 이유에 싼 순위 없음', (await txt('.fd-why')).every((t) => !t.includes('1박 요금')));
    for (const id of X.ids) { await p.goto(B + '/find/trip/?id=' + id); await p.waitForSelector('.tp-price'); const t = (await txt('.tp-price'))[0]; ck(name + ' 일정 화면 조건', /\d+인실 · 세금 별도/.test(t), t);
      ck(name + ' 일정 화면 넘침 없음', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)); }
    if (X.two) { await p.goto(B + '/find/trip/?id=' + X.two + '&pax=2'); await p.waitForSelector('.tp-total b'); const t = (await txt('.tp-total'))[0], m = t.match(/ 2인실 ([\d.,]+)만원 × 2명 ([\d.,]+)만원/); ck(name + ' 2명 합계는 2인실로', !!m && Math.abs(+m[1].replace(',', '') * 2 - +m[2].replace(',', '')) < 1, t); }
    if (X.tax) { await p.goto(B + '/find/trip/?id=' + X.tax); await p.waitForSelector('.tp-sel'); ck(name + ' 조건이 다르면 가장 싼 곳이라 하지 않음', !(await txt('.tp-sel'))[0].includes('가장 싼 곳'), (await txt('.tp-sel'))[0].slice(0, 120)); }
    await p.goto(B + '/find/compare/?ids=' + X.ids[0] + ',' + (await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.find((r) => r.date >= CF.today && !r.cd).id; }))); await p.waitForSelector('.cmp');
    ck(name + ' 비교표 조건, 승자 칠 없음', (await txt('.cmp')).join().includes(X.cd) && await p.evaluate(() => !document.querySelector('.cmp td.is-win .cmp-p')));
  }
  ck('화면 오류 없음', !errs.length, errs.join(' / ')); await ctx.close(); return out.join('\n');
}
