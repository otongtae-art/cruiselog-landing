// 7장 "검색이 먼저다" 통과 시험(7-5). 이 PC 에서 띄운 사이트(BASE)에서 실제로 눌러 본다. Playwright browser_run_code 로 실행.
async (page) => {
  const BASE = 'http://127.0.0.1:8765', out = [], errs = [];
  const onErr = (e) => errs.push(String(e).slice(0, 200)); page.on('pageerror', onErr); await page.bringToFront();
  await page.unroute('**/*'); await page.route('**/*', (r) => r.continue());   // 브라우저에 남은 옛 화면을 쓰지 않게
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : ' | ' + x));
  const E = encodeURIComponent, wait = (ms) => page.waitForTimeout(ms);
  const text = (s) => page.locator(s).first().innerText().catch(() => '');
  const open = async (u) => { await page.goto(BASE + u); await page.waitForFunction(() => { const c = document.querySelector('[data-fd-count],.qp-a'); return c && document.querySelector('.qp-a, .rw .hrt, .fd-none h2'); }); await wait(700); };
  const go = async () => { await page.click('.sq-p .sq-go'); await wait(900); };
  const pick = async (name) => { await page.locator('.sq-p [data-o]').filter({ has: page.locator('b', { hasText: new RegExp('^' + name + '$') }) }).first().click(); await wait(250); };
  const month = async (m) => { await page.click('.sq-p [data-m="' + m + '"]'); await wait(150); };
  const rows = () => page.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.filter((r) => r.date >= CF.today).map((r) => ({ id: r.id, ship: r.ship, port: r.port, end: r.end, route: r.route, date: r.date, nights: r.nights, korea: r.korea, amt: r.fares[0].amt })); });
  const count = async () => +(await text('[data-fd-count]')).replace(/\D/g, '');
  for (const [name, w, h] of [['휴대폰', 390, 844], ['컴퓨터', 1440, 900]]) {
    const P = w < 900; await page.setViewportSize({ width: w, height: h });
    await open('/'); await page.evaluate(() => localStorage.clear());
    const y = await page.locator('form.sq .sq-go').boundingBox();
    ok(name + ' 1 첫 화면에 네 칸과 단추', (await page.locator('form.sq .sq-c').count()) === 4 && y.y + y.height <= h, Math.round(y.y + y.height) + '/' + h);
    if (!P) { const tops = await page.locator('form.sq > *').evaluateAll((a) => a.map((x) => Math.round(x.getBoundingClientRect().top))); ok(name + ' 찾는 상자 한 줄', Math.max(...tops) - Math.min(...tops) < 3); }
    const all = await rows();
    // 2) 오키나와: 칸 누름 → 글자 → 이름 누름 → 보기
    await page.click('[data-sq="to"]'); await page.fill('.sq-in input', '오키나와'); await wait(200);
    ok(name + ' 2-2 글자 칠 때 실제 일정과 요금', (await page.locator('.sq-p .is-sail').count()) >= 2 && /만원/.test(await text('.sq-p .is-sail em')));
    await pick('오키나와현'); ok(name + ' 고르면 다음 칸이 열림', /타요/.test(await text('.sq-p [aria-current="step"] small')) || !P);
    const lab = +(await text('.sq-p .sq-go')).replace(/\D/g, ''); await go();
    ok(name + ' 2 오키나와 결과(누름 3번)', (await count()) === lab && lab > 0 && /via=/.test(page.url()), lab + '개');
    const f = await page.locator('.rw').first().boundingBox(); ok(name + ' 5 첫 화면에 결과 1개 이상', f.y + f.height <= h, Math.round(f.y + f.height));
    if (P) { const n = await page.locator('.rw').evaluateAll((a, h) => a.filter((x) => x.getBoundingClientRect().bottom <= h).length, h); ok(name + ' 한 화면에 카드 2개', n >= 2, n); }
    // 3) 부산, 2월, 100만원 아래 → 3월 → 뒤로
    await open('/find/?port=' + E('부산') + '&month=2027-02&kmax=100'); const u0 = page.url(), c0 = await text('.fd-res .rw-ship, .fd-none h2');
    await page.click(P ? '.sq-sum' : '[data-sq="when"]'); if (P) await page.click('[data-tab="when"]'); await wait(200);
    const m2 = '2027-03';
    await month(m2); await go(); const u1 = page.url();
    ok(name + ' 3 달 바꿈', u1.includes('month=' + m2) && u1.includes('kmax=100') && u1.includes('port='), m2);
    ok(name + ' 3 3월에 없으면 아직 없어요', (await count()) > 0 || /3월.*아직 없어요/.test((await text('.fd-none h2')).replace(/\n/g, ' ')), await text('.fd-none h2'));
    await page.goBack(); await wait(500); ok(name + ' 3 뒤로 가면 2월', page.url() === u0 && (await text('.fd-res .rw-ship, .fd-none h2')) === c0, c0);
    // 4) 벨리시마
    await open('/find'); await page.click(P ? '.sq-sum' : '[data-sq="to"]'); await page.fill('.sq-in input', '벨리시마'); await wait(200); await pick('MSC 벨리시마'); await go();
    const ships = await page.locator('.rw-ship').allInnerTexts(); ok(name + ' 4 벨리시마만', ships.length > 0 && ships.every((s) => s === 'MSC 벨리시마') && (await count()) === all.filter((r) => r.ship === 'MSC 벨리시마').length, (await count()) + '개');
    // 6) 주소만으로 같은 결과(저장된 것 없는 새 창)
    const u6 = page.url(), c6 = await count(), first = await page.locator('.rw-a').first().getAttribute('href');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.goto('about:blank'); await page.goto(u6.replace('/find?', '/find/?')); await wait(1200);
    ok(name + ' 6 주소가 같은 결과', (await count()) === c6 && (await page.locator('.rw-a').first().getAttribute('href')) === first);
    // 7) 없는 말을 치고 바로 찾기 / 자료에 있는 말을 고르지 않고 바로 찾기
    await open('/'); await page.click('[data-sq="to"]'); await page.fill('.sq-in input', '가나다라섬'); await wait(200); await go(); await wait(800);
    ok(name + ' 7 없는 말 → 아직 없어요', (await page.locator('.fd-res > .rw-l .rw').count()) === 0 && /가나다라섬.*아직 없어요/.test((await text('.fd-none h2')).replace(/\n/g, ' ')), await text('.fd-none h2'));
    await open('/'); await page.click('[data-sq="to"]'); await page.fill('.sq-in input', '나가사키'); await page.press('.sq-in input', 'Enter'); await wait(1500);
    const want = all.filter((r) => r.route.slice(1).concat(r.end || '').includes('나가사키') && !(r.port === '나가사키')).length; ok(name + ' 7 고르지 않아도 친 말로 찾음', (await count()) === want, (await count()) + '/' + want);
    await open('/'); await page.click('[data-sq="to"]'); await page.fill('.sq-in input', '오키나아'); await wait(200); ok(name + ' 틀린 글자 도움', /오키나와/.test(await text('.sq-p .sq-l')));
    // 0개: 조건 문장 + 가까운 일정은 따로
    await open('/find/?via=' + E('나가사키') + '&port=' + E('인천') + '&month=2027-02'); const t0 = await text('.fd-none');
    ok(name + ' 7-7 아직 없어요 문장', /인천에서 타고 나가사키에 들르는 2027년 2월 크루즈는 아직 없어요/.test(t0.replace(/\n/g, ' ')) && /가장 가까운 일정은/.test(t0) && (await count()) === 0);
    const n0 = +(await page.locator('.fd-none [data-near]').first().innerText()).replace(/.*에 /, '').replace(/\D/g, ''); await page.locator('.fd-none [data-near]').first().click(); await wait(600); ok(name + ' 가까운 일정 누르면 그 개수', (await count()) === n0, n0);
    // 타는 곳: 부산만
    await open('/find/?port=' + E('부산')); const ways = await page.locator('.rw-way').allInnerTexts(); ok(name + ' 부산에서만 탐', ways.length > 0 && ways.every((x) => /^부산( 왕복| 출발| →)/.test(x)), ways[0]);
    // 예전 주소
    await open('/find/?port=' + E('부산') + '&region=' + E('일본') + '&nb=m&sort=date'); ok(name + ' 예전 /find 주소', (await count()) >= 0 && page.url().includes('region='), await count());
    await open('/find/?korea=1&sort=night'); ok(name + ' 한국 출발 주소', (await count()) === all.filter((r) => r.korea).length, await count());
    // 날짜: 달 → 날 → 앞뒤 3일
    await page.click(P ? '.sq-sum' : '[data-sq="when"]'); if (P) await page.click('[data-tab="when"]'); await page.locator('.sq-p [data-m]:not(.is-no):not([data-m=""])').first().click(); await wait(200);
    await page.locator('.sq-p [data-day]').first().click(); await wait(150); await page.click('.sq-p [data-flex="3"]'); await wait(150); const l3 = +(await text('.sq-p .sq-go')).replace(/\D/g, ''); await go(); ok(name + ' 날·앞뒤 3일', (await count()) === l3 && /flex=3/.test(page.url()), l3);
    // 뒤로 = 창만 닫기
    const ub = page.url(); await page.click(P ? '.sq-sum' : '[data-sq="to"]'); await wait(200); await page.goBack(); await wait(300); ok(name + ' 뒤로 = 창만 닫힘', !(await page.locator('.sq-p').count()) && page.url() === ub);
    // 거르기·찜·비교·추천순·묶음
    await open('/find/?cty=' + E('일본')); const c1 = await count();
    if (P) await page.click('[data-fd-open]'); await page.locator('#fd-filter label:has(input[type=checkbox]:not(:disabled))').nth(3).click(); await wait(400); const c2 = await count(); ok(name + ' 거르기', c2 > 0 && c2 < c1, c1 + '→' + c2);
    if (P) { ok(name + ' 거르기 단추 개수', (await text('[data-fd-count2]')).replace(/\D/g, '') === String(c2)); await page.locator('#fd-filter button', { hasText: '보기' }).last().click(); await wait(400); ok(name + ' 거르기 창 닫힘', !(await page.locator('#fd-filter.is-open').count())); }
    await page.goBack(); await wait(500); ok(name + ' 거르기 뒤로', (await count()) === c1, await count());
    await page.locator('.rw .hrt').first().click(); await page.locator('.rw .cmpb').nth(0).click(); await page.locator('.rw .cmpb').nth(1).click(); await wait(300);
    ok(name + ' 비교 모음', (await page.locator('.cmpt').count()) === 1);
    if (P) await page.selectOption('[data-fd-sortsel]', 'best'); else await page.locator('.fd-sort button').first().click(); await wait(400); ok(name + ' 추천순과 이유', /sort=best/.test(page.url()) && (await page.locator('.fd-why').count()) > 0, await text('.fd-why'));
    await page.locator('.rw-dt summary').first().click(); await wait(200); ok(name + ' 출발일 펼침', (await page.locator('.rw-dt[open] a').count()) > 1, await text('.rw-dt summary'));
    const big = await text('.rw-p b'); await page.locator('.rw-a').first().click(); await page.waitForSelector('.tp-price'); await wait(600);
    ok(name + ' 카드와 일정 요금 같음', (await text('.tp-price b')).replace(/[^\d.]/g, '') === big.replace(/[^\d.]/g, ''), big + ' / ' + (await text('.tp-price b'))); out.push('     ' + (await page.locator('.tp-s h2').allInnerTexts()).join(' > '));
    await page.goBack(); await wait(1200); ok(name + ' 일정에서 뒤로', /sort=best/.test(page.url()) && (await count()) === c1);
    await page.goto(BASE + '/find/saved/'); await wait(1000); ok(name + ' 찜', (await page.locator('.sv-list li').count()) === 1);
    // 사진 이용 조건: 카드에 글자 없음, 목록 아래 줄 → /credits 에 모든 배 사진
    await open('/find/?cty=' + E('일본')); ok(name + ' 카드 사진에 글자 없음', !(await page.locator('.rw-ph small').count()) && (await page.locator('.fd-res .ph-line a').count()) === 1);
    const used = await page.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return [...new Set(j.rows.filter((r) => r.pc).map((r) => r.photo))].length; });
    await page.goto(BASE + '/credits/#ships'); const lines = await page.locator('#ships li').allInnerTexts(); ok(name + ' 사진 정보에 모두 있음', lines.length >= used && lines.every((x) => /사진 .+ · (CC|Public|퍼블릭|KOGL)/.test(x)), lines.length + '/' + used);
    ok(name + ' 맨 아래 인스타그램', (await page.locator('.site-footer a[href="https://www.instagram.com/cruise_allimi/"]').count()) === 1);
    // 최근 찾은 것: 처음엔 숨김 → 조건을 찾은 뒤 첫 화면에 나옴 → 누르면 그 결과
    await open('/'); await page.evaluate(() => localStorage.clear()); await open('/');
    const rcHid = !(await page.locator('[data-rc-home]').isVisible()); await open('/find/?port=' + E('부산') + '&month=2027-02'); const rcN = await count(); await wait(3200); await open('/');
    const rcT = await text('[data-rc-home] a'); if (rcT) { await page.locator('[data-rc-home] a').first().click(); await wait(1500); }
    ok(name + ' 최근 찾은 것', rcHid && /부산/.test(rcT) && rcN > 0 && (await count()) === rcN, rcT + ' ' + rcN + '개');
    // 어디든지 카드 = 누른 결과 = 바로 찾아보기 = 창의 같은 이름(이름이 같으면 개수·최저 요금도 같다)
    await open('/'); const nums = (s) => { const m = s.replace(/약 /g, '').match(/([\d,]+)개/), p = s.match(/([\d,.]+만원)/); return m[1].replace(/,/g, '') + '|' + p[1]; };
    const rcs = await page.locator('.rc a').evaluateAll((a) => a.map((x) => ({ h: x.getAttribute('href'), n: x.querySelector('.rc-t b').textContent, s: x.querySelector('.rc-t span').textContent + ' ' + x.querySelector('.rc-p').textContent })));
    const qks = await page.locator('[data-qk] li:not(.qp-all) .qp-a').evaluateAll((a) => a.map((x) => ({ n: x.querySelector('b').textContent, s: x.querySelector('small').textContent + ' ' + x.querySelector('.qp-t > span').textContent }))), diff = [];
    await page.locator('[data-sq="to"]').first().click(); await wait(300); const sq = await page.locator('.sq-p [data-o]').evaluateAll((a) => a.map((x) => ({ n: x.querySelector('b').textContent, s: x.innerText }))); await page.keyboard.press('Escape'); await wait(300);
    for (const c of rcs) {
      for (const o of qks.concat(sq).filter((o) => o.n === c.n)) if (nums(o.s) !== nums(c.s)) diff.push(c.n + ' ' + nums(c.s) + ' ≠ ' + nums(o.s));
      await open(c.h.replace('/find?', '/find/?')); const r = (await count()) + '|' + ((await text('.rw')).match(/([\d,.]+만원)\s*부터/) || [])[1]; if (r !== nums(c.s)) diff.push(c.n + ' ' + nums(c.s) + ' ≠ 결과 ' + r);
    }
    ok(name + ' 같은 이름은 같은 개수·요금', rcs.length > 5 && !diff.length && !rcs.some((c) => qks.some((o) => o.n === c.n)), rcs.length + '곳 ' + diff.join(' ; '));
    ok(name + ' 맨 아래 메뉴 낱말 안 끊김', await page.locator('.footer-minimal nav a').evaluateAll((a) => a.every((x) => { const r = document.createRange(); r.selectNodeContents(x); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size === 1; })));
    // 넘침·작은 단추
    for (const u of ['/', '/find/?cty=' + E('일본'), '/find/?q=zzz', '/find/anywhere/', '/v/busan-msc-bellissima-2027-01-26/', '/v/pick-diamond-princess-japan-9n/', '/v/1/', '/credits/']) {
      const r = await page.goto(BASE + u); await wait(900); const x = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(name + ' 열림·넘침 없음 ' + decodeURIComponent(u), r.status() === 200 && x <= 0, x);
    }
    await page.goto(BASE + '/v/busan-msc-bellissima-2027-01-26/'); const hr = await page.locator('.ep-find a:visible').getAttribute('href'); await open(hr.replace('/find?', '/find/?')); ok(name + ' 편 → 비슷한 크루즈', (await count()) > 0, await count());
  }
  // 바로 찾아보기: 기준 날짜를 바꿔 열면 여행지가 바뀌고, 칸의 개수·최저 요금은 눌렀을 때 결과와 같다
  const seen = {};
  for (const T of ['', '2027-05-01', '2027-08-01', '2027-10-15']) {
    const p = await page.context().newPage(); await p.route('**/*', (r) => r.continue());
    if (T) await p.addInitScript((t) => { const R = Date, b = R.parse(t + 'T09:00:00'); window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(b); } static now() { return b; } }; }, T);
    await p.goto(BASE + '/'); await p.waitForSelector('.qp-a'); await p.waitForTimeout(300);
    const chips = await p.locator('[data-qk] li:not(.qp-all) .qp-a').evaluateAll((x) => x.map((a) => ({ h: a.getAttribute('href'), n: a.querySelector('b').textContent, s: a.querySelector('small').textContent.match(/[\d,]+개/)[0] + ' · ' + a.querySelector('.qp-t > span').textContent }))), bad = [];
    for (const c of chips) {
      await p.goto(BASE + c.h.replace('/find?', '/find/?')); await p.waitForFunction(() => /만원\s*부터/.test((document.querySelector('.rw') || {}).innerText || '')); await p.waitForTimeout(300);
      const n = (await p.locator('[data-fd-count]').first().innerText()).replace(/\D/g, ''), pr = ((await p.locator('.rw').first().innerText()).match(/([\d.,]+만원)\s*부터/) || [])[1], m = c.s.match(/([\d,]+)개 · (?:약 )?([\d.,]+만원)/);
      if (!m || m[1].replace(/,/g, '') !== n || m[2] !== pr) bad.push(c.n + ' ' + c.s + ' ≠ ' + n + '개 ' + pr);
    }
    seen[T || '오늘'] = chips.map((c) => c.n).join(', ');
    ok('바로 찾아보기 ' + (T || '오늘') + ' 개수·요금 같음', chips.length === 6 && new Set(chips.map((c) => c.n)).size === 6 && !bad.length, seen[T || '오늘'] + (bad.length ? ' / ' + bad.join(' ; ') : '')); await p.close();
  }
  ok('바로 찾아보기 날짜 따라 바뀜', new Set(Object.values(seen)).size > 1, new Set(Object.values(seen)).size + '가지'); await page.bringToFront(); await page.unroute('**/*');
  page.off('pageerror', onErr); ok('화면 오류 없음', !errs.length, errs.join(' ; '));
  return out.join('\n');
}
