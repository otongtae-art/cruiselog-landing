// 육지 관광이 묶인 상품(12-24): 박수 나눠 적기, 내리는 날, 하루 요금 순서, 비교·찜. 자료에서 일정을 골라 보므로 고정된 일정이 없다
async (page) => {
  const BASE = 'http://127.0.0.1:8765', OUT = '.playwright-mcp/tour-', out = [], errs = [], E = encodeURIComponent, ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : ' | ' + String(x).slice(0, 260)));
  const flat = (s) => s.replace(/\s+/g, ' ').trim(), KNOWN = /배 \d+박 \+ 육지 관광 \d+박/, WHOLE = /육지 관광 포함 \d+박/;
  for (const [w, m] of [[375, true], [1280, false]]) {
    const c = await page.context().browser().newContext({ viewport: { width: w, height: m ? 812 : 900 }, isMobile: m, hasTouch: m, timezoneId: 'Asia/Seoul' }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(w + ' ' + e.message));
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await p.goto(BASE + '/find/'); await p.waitForSelector('.rw .cmpb');
    const t = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()), rs = j.rows.filter((r) => r.date >= CF.today), pick = (r) => r && { id: r.id, ship: r.ship, region: r.region, date: r.date, n: r.nights, cn: r.cn, ca: r.ca, port: r.port, month: r.date.slice(0, 7) }; const a = rs.filter((r) => r.ct && r.cn), b = rs.filter((r) => r.ct && !r.cn);
      return { all: rs.length, a: a.length, b: b.length, bad: a.filter((r) => !(r.cn > 0 && r.cn < r.nights) || Date.parse(r.ca) - Date.parse(r.date) !== r.cn * 864e5).length, bca: b.filter((r) => r.ca).length, A: pick(a[0]), B: pick(b[0]), C: pick(rs.find((r) => !r.ct && a[0] && r.region === a[0].region)) }; });
    ok(w + ' 자료: 배 박수 아는 것 / 모르는 것', t.a > 0 && t.b > 0 && !t.bad && !t.bca, JSON.stringify([t.all, t.a, t.b]));
    for (const [k, r, re] of [['아는', t.A, KNOWN], ['모르는', t.B, WHOLE]]) {
      // 목록
      await p.goto(BASE + '/find/?ship=' + E(r.ship) + '&day=' + r.date + '&nmin=' + r.n + '&nmax=' + r.n); await p.waitForSelector('.rw .cmpb');
      const cards = await p.locator('.rw').evaluateAll((els) => els.map((e) => { const n = e.querySelector('.rw-nt'); return { t: e.querySelector('.rw-when').innerText, one: !n || n.getBoundingClientRect().height < 24, over: n && n.getBoundingClientRect().right > e.getBoundingClientRect().right, p: e.querySelector('.rw-p').innerText }; }));
      const mine = cards.filter((x) => re.test(x.t)); ok(w + ' 목록 ' + k, mine.length && mine.every((x) => x.one && !x.over && !/1박/.test(x.p)) && (await wide()) <= 0, cards.map((x) => flat(x.t)).slice(0, 3).join(' / ')); await p.screenshot({ path: OUT + w + '-list-' + (r.cn ? 'a' : 'b') + '.png' });
      // 상세
      await p.goto(BASE + '/find/trip/?id=' + r.id); await p.waitForSelector('.tp-price');
      const d = await p.evaluate(() => ({ line: document.querySelector('.tp-line1').innerText, dates: document.querySelector('.tp-dates').innerText, price: document.querySelector('.tp-price').innerText, rt: [...document.querySelectorAll('.tp-rt small')].map((e) => e.innerText).join(' / '), title: document.title }));
      const last = (s) => { const x = new Date(s); return (x.getUTCMonth() + 1) + '월 ' + x.getUTCDate() + '일'; };
      const wrong = last(new Date(Date.parse(r.date) + r.n * 864e5).toISOString());
      ok(w + ' 상세 ' + k, re.test(d.line) && re.test(d.title) && !/1박/.test(d.price) && !(d.dates + d.rt).includes(wrong) && (r.ca ? d.dates.includes(last(r.ca)) && d.rt.includes(last(r.ca) ) : !/도착/.test(d.rt) && (d.dates.match(/월/g) || []).length === 1) && (await wide()) <= 0, flat(d.line + ' | ' + d.dates + ' | ' + d.rt)); await p.screenshot({ path: OUT + w + '-trip-' + (r.cn ? 'a' : 'b') + '.png' });
      await p.locator('[data-heart]').first().click();
    }
    // 찜과 비교
    await p.goto(BASE + '/find/saved/'); await p.waitForSelector('.sv-list'); const sv = await p.locator('.sv-m').allInnerTexts(); ok(w + ' 찜: 박수 글이 한 줄', (await p.locator('.rw-nt').evaluateAll((a) => a.length > 1 && a.every((e) => e.getBoundingClientRect().height < 26))) && sv.some((x) => KNOWN.test(x)) && sv.some((x) => WHOLE.test(x)) && (await wide()) <= 0, sv.map(flat).join(' / ')); await p.screenshot({ path: OUT + w + '-saved.png' });
    await p.goto(BASE + '/find/compare/?ids=' + [t.A.id, t.C.id].join()); await p.waitForSelector('.cmp'); let cm = flat(await p.locator('.cmp').innerText()); ok(w + ' 비교: 배만 타는 일정과', KNOWN.test(cm) && /배에서 내리는 날/.test(cm) && !/돌아오는 날|1박 요금/.test(cm) && (await wide()) <= 0 && !(await p.evaluate(() => [...document.querySelectorAll('.cmp tr')].some((x, i, a) => x.querySelector('.is-win') && a[i - 1] && /1인 요금/.test(a[i - 1].innerText)))), cm); await p.screenshot({ path: OUT + w + '-cmp.png', fullPage: true });
    await p.goto(BASE + '/find/compare/?ids=' + [t.A.id, t.B.id].join()); await p.waitForSelector('.cmp'); cm = flat(await p.locator('.cmp').innerText()); ok(w + ' 비교: 배 박수를 모르면 내리는 날 줄 없음', WHOLE.test(cm) && !/내리는 날|돌아오는 날/.test(cm));
    // 하루 요금 싼 순: 배만 타는 일정이 모두 앞
    const ord = await p.goto(BASE + '/find/?region=' + E(t.A.region) + '&month=' + t.A.month + '&sort=night').then(async () => { await p.waitForSelector('.rw .cmpb'); for (let i = 0; i < 60 && await p.locator('[data-fd-more]').isVisible(); i++) await p.locator('[data-fd-more]').click(); return p.locator('.rw').evaluateAll((els) => els.map((e) => +!!e.querySelector('.rw-nt'))); });
    ok(w + ' 하루 요금 싼 순: 육지 관광 상품은 뒤', ord.includes(0) && ord.includes(1) && ord.lastIndexOf(0) < ord.indexOf(1), ord.join(''));
    const note = await p.evaluate(() => { const e = document.querySelector('.rg-note'); return e && e.innerText; }); if (!m) ok(w + ' 박수 거르기 안내', /육지 박수까지/.test(note || ''), note);
    await p.goto(BASE + '/find/?region=' + E('일본')); await p.waitForSelector('.rw .cmpb'); ok(w + ' 육지 관광 없는 곳에는 안내 없음', !(await p.locator('.rg-note').count()) && /1박/.test(await p.locator('.rw-p').first().innerText()));
    // 검색 칸 추천과 첫 화면 새 일정
    await p.goto(BASE + '/'); await p.waitForTimeout(1200); const raw = await p.evaluate(() => [...document.querySelectorAll('.rs-m small, .rs-m b')].map((e) => e.innerText)); ok(w + ' 첫 화면 열림·넘침 없음', (await wide()) <= 0, raw.filter((x) => /육지/.test(x)).join(' / ') || '이번 새 일정에 육지 관광 상품 없음');
    // 내 조건 소식
    await p.goto(BASE + '/find/?region=' + E(t.A.region) + '&src=mine-etc'); await p.waitForSelector('.rw .cmpb'); const nw = await p.locator('[data-mine="news"]').innerText().catch(() => ''); ok(w + ' 내 조건 소식 열림', (await wide()) <= 0, flat(nw));
    await c.close();
  }
  ok('화면 오류 없음', !errs.length, errs.join(' ; ')); return out.join('\n');
}
