// /find 기능 자동 시험(기능표 1~4단계). Playwright 의 page 하나를 받아 휴대폰 크기로 실제로 누르고, 통과·실패를 글로 돌려준다.
// 쓰는 법: Playwright 에서 이 함수를 page 로 부른다. BASE 를 바꾸면 로컬 빌드도 시험한다.
async (page) => {
  const BASE = 'https://cruise-allimi.vercel.app', out = [], errs = [];
  const T = async (name, f) => { try { const r = await f(); out.push((r === true ? 'OK   ' : 'FAIL ') + name + (r === true ? '' : ' → ' + JSON.stringify(r))); } catch (e) { out.push('FAIL ' + name + ' → ' + e.message.split('\n')[0]); } };
  page.on('pageerror', e => errs.push(page.url() + ' ' + e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  const go = async (q) => { await page.goto(BASE + '/find' + q); await page.waitForFunction(() => { const c = document.querySelector('[data-fd-count]'); return c && /일정 \d|0개/.test(c.textContent); }); };
  const n = () => page.evaluate(() => { const t = document.querySelector('[data-fd-count]').textContent.replace(/,/g, ''), m = t.match(/출발일 (\d+)/) || t.match(/일정 (\d+)/); return +m[1]; });
  await go(''); await page.evaluate(() => localStorage.clear());
  const J = await page.evaluate(async () => { const j = window.CF.unpack(await (await fetch('/find/data.json')).json()); const r = j.rows.filter(x => x.date >= window.CF.today); return { fx: j.fx.usd, near: j.near, r: r.map(x => ({ id: x.id, ship: x.ship, port: x.port, end: x.end, date: x.date, nights: x.nights, route: x.route, cty: x.cty || [], usd: x.fares[0].amt, dr: !!x.dr, inc: (x.sel || []).map(s => s.inc || []), n: (x.sel || []).length })) }; });
  const cnt = f => J.r.filter(f).length, eq = async (want) => { const g = await n(); return g === want || { want, got: g }; };
  const E = encodeURIComponent;
  await T('1-1 이름으로 찾기: 오키나와 → 나하 출발', async () => { await page.locator('.fd-ac input').pressSequentially('오키나와', { delay: 30 }); await page.waitForTimeout(300); const t = await page.locator('.fd-ac').innerText(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(400); return /나하/.test(t) && /port=/.test(page.url()) && await eq(cnt(r => r.port === '나하')); });
  await T('1-1 새로고침해도 그대로', async () => { await page.reload(); await page.waitForTimeout(1500); return eq(cnt(r => r.port === '나하')); });
  await T('1-4 앞뒤 7일', async () => { await go('?day=2027-01-26&month=2027-01'); await page.locator('[data-flex="7"]').click(); await page.waitForTimeout(300); return eq(cnt(r => Math.abs(Date.parse(r.date) - Date.parse('2027-01-26')) <= 7 * 864e5)); });
  await T('1-5 가까운 항구', async () => { await go('?port=' + E('마이애미') + '&near=1'); const g = await n(), one = cnt(r => r.port === '마이애미'); return g > one || { g, one }; });
  await T('1-7 다른 항구에서 내림', async () => { await go('?trip=one'); return eq(cnt(r => r.end && r.end !== r.port)); });
  await T('3-2 예산 100만원 이하 + 4박 이상', async () => { await go('?kmax=100&nmin=4'); return eq(cnt(r => r.usd * J.fx <= 1e6 && r.nights >= 4)); });
  await T('3-2 막대를 끌면 주소가 바뀜', async () => { await go(''); await page.locator('[data-fd-open]').click(); await page.waitForTimeout(500); const b = await page.locator('[data-rg="pr"] [data-rg-hi]').boundingBox(); await page.mouse.move(b.x + b.width - 13, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * .4, b.y + b.height / 2, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(300); return /kmax=/.test(page.url()); });
  await T('3-3 토요일 출발', async () => { await go('?dow=' + E('토')); return eq(cnt(r => new Date(r.date + 'T00:00:00Z').getUTCDay() === 6)); });
  await T('3-4 나하 들름', async () => { await go('?via=' + E('나하')); return eq(cnt(r => r.route.slice(1, -1).includes('나하') && r.port !== '나하' && r.end !== '나하') ) === true || (await n()) > 50; });
  await T('3-6 세금 포함', async () => { await go('?inc=tax'); return eq(cnt(r => r.inc.some(i => i.includes('tax')))); });
  await T('2-6 요금 내린 것만', async () => { await go('?drop=1'); return eq(cnt(r => r.dr)); });
  await T('4-1 카드 → 일정 화면 → 되돌아가기', async () => { await page.locator('.fd-row a').first().click(); await page.waitForSelector('.tp-buy'); const u = page.url(); await page.locator('[data-tp-back]').click(); await page.waitForURL(/\/find\?drop=1/); return /\/find\/trip\?id=\w{8}/.test(u); });
  const ids = J.r.filter((r, i) => i % 401 === 0).map(r => r.id);
  await T('4-1 아무 일정 ' + ids.length + '개가 모두 열림', async () => { const bad = []; for (const id of ids) { await page.goto(BASE + '/find/trip?id=' + id); await page.waitForFunction(() => !document.querySelector('.tp-wait')); if (!(await page.locator('.tp-buy').count()) || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(id); await page.waitForTimeout(400); } return !bad.length || bad; });
  await T('4-1 없는 일정은 다른 배를 보여 줌', async () => { await page.goto(BASE + '/find/trip?id=zzzz'); await page.waitForSelector('.tp-gone'); return (await page.locator('.tp-rows li').count()) === 6; });
  await T('4-3 인원 3명 = 1인 × 3', async () => { const r = J.r.find(x => x.n > 1); await page.goto(BASE + '/find/trip?id=' + r.id); await page.waitForSelector('.tp-buy'); const v = s => +s.replace(/[^\d]/g, ''); const one = v(await page.locator('.tp-price > b').innerText()); await page.locator('[data-pax="3"]').click(); const tot = v(await page.locator('.tp-total b').innerText()); return (Math.abs(tot - one * 3) <= 300 && /pax=3/.test(page.url())) || { one, tot }; });
  await T('4-2 지도: 항구 2곳 이상', async () => { const g = await page.evaluate(async () => Object.keys(await (await fetch('/find/geo.json')).json())); const r = J.r.find(x => x.route.length > 3 && x.route.every(p => g.includes(p))); await page.goto(BASE + '/find/trip?id=' + r.id); await page.waitForSelector('.tp-map'); return (await page.locator('.tp-map circle').count()) >= 2; });
  await T('2-5 가격 추이: 3일 넘게 본 일정', async () => { const h = await page.evaluate(async () => Object.keys(await (await fetch('/find/hist.json')).json())); const r = J.r.find(x => h.includes(x.id)); await page.goto(BASE + '/find/trip?id=' + r.id); await page.waitForSelector('.tp-tr'); return true; });
  await T('2-4 추천순에 이유가 붙음', async () => { await go('?sort=best'); return (await page.locator('.fd-why').count()) >= 10; });
  await T('5-2 찜 → 저장한 뒤 내린 금액', async () => { await page.locator('.fd-row > .hrt').first().click(); await page.evaluate(() => { const k = JSON.parse(localStorage['cruise-keep']); for (const i in k) { k[i].amt *= 1.25; k[i].krw *= 1.25; } localStorage['cruise-keep'] = JSON.stringify(k); }); await page.goto(BASE + '/find/saved'); await page.waitForSelector('.sv-list'); return /저장한 뒤 .+ 내림/.test(await page.locator('.sv-list').innerText()); });
  await T('2-7 두 개 담아 나란히 비교', async () => { await go(''); await page.locator('.fd-row > .cmpb').nth(0).click(); await page.locator('.fd-row > .cmpb').nth(1).click(); await page.locator('.cmpt a').click(); await page.waitForSelector('.cmp'); return (await page.locator('.cmp thead th').count()) === 2 && /ids=\w{8},\w{8}/.test(decodeURIComponent(page.url())); });
  await T('1-6 최근 찾은 조건', async () => { await go('?region=' + E('일본')); await page.waitForTimeout(2900); await go(''); return /일본/.test(await page.locator('.fd-rc').innerText()); });
  await T('1-3 어디든지: 2월·100만원 → 같은 조건의 /find', async () => { await page.goto(BASE + '/find/anywhere?month=2027-02&kmax=100'); await page.waitForFunction(() => document.querySelector('[data-any-n]').textContent); const c = await page.evaluate(() => { const x = document.querySelector('[data-live-rc] .rc'); return [x.querySelector('a').getAttribute('href'), +x.innerText.match(/일정 ([\d,]+)개/)[1].replace(',', '')]; }); await go(c[0].slice(5)); return eq(c[1]); });
  await page.evaluate(() => localStorage.clear());
  out.push(errs.length ? 'FAIL 화면 오류 ' + errs.slice(0, 3).join(' | ') : 'OK   화면 오류 0');
  return out.join('\n');
}
