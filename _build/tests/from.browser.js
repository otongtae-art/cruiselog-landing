// 들어온 길 이름표(assets/from.js)와 공유 주소, 가격 추이 문구. 로컬 서버(8765)에서 375 폭으로.
async (page) => {
  const BASE = 'http://127.0.0.1:8765', out = [], E = encodeURIComponent;
  const T = async (n, f) => { let r; try { r = await f(); } catch (e) { r = String(e).slice(0, 200); } out.push((r === true ? 'OK   ' : 'FAIL ') + n + (r === true ? '' : ' → ' + JSON.stringify(r))); };
  await page.setViewportSize({ width: 375, height: 812 });
  const errs = [], outs = []; page.on('pageerror', e => errs.push(e.message)); page.on('request', r => { const h = new URL(r.url()).hostname; if (h !== '127.0.0.1' && !/^(fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net|(upload|commons|thumb)\.wikimedia\.org)$/.test(h) && !/^data:/.test(r.url())) outs.push(r.url()); });
  const go = async (u, opt) => { await page.goto(BASE + u, opt); await page.waitForTimeout(300); };
  const from = () => page.evaluate(() => [CAFrom.src, CAFrom.campaign, CAFrom.by, location.pathname.replace(/\/$/, '') + location.search + location.hash]);
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b) || a;
  const cnt = async () => { await page.waitForFunction(() => document.querySelector('.rw .hrt, .fd-none h2')); return page.locator('[data-fd-count]').innerText(); };
  await page.goto(BASE + '/'); await page.evaluate(() => localStorage.clear());
  await T('편 페이지: 이름표를 읽고 지움', async () => { await go('/v/cabin-types?src=ig-dm&campaign=cabin-types'); return eq(await from(), ['ig-dm', 'cabin-types', 'label', '/v/cabin-types']); });
  await T('목록(/v): 편 이름이 남음', async () => { await go('/v?src=ig-dm&campaign=no-reel'); return eq(await from(), ['ig-dm', 'no-reel', 'label', '/v']); });
  await T('표에 없는 값은 unknown', async () => { await go('/?src=hello'); return eq((await from()).slice(0, 2), ['unknown', 'no-reel']); });
  await T('이상한 편 이름은 버림', async () => { await go('/?src=ig-bio&campaign=' + E('<b>@사람')); return eq((await from()).slice(0, 2), ['ig-bio', 'no-reel']); });
  await T('깨진 글자·빈 이름표에도 열림', async () => { await go('/?src=%E0%A4%A&campaign='); return eq(await from(), ['unknown', 'no-reel', 'label', '']); });
  await T('이름표가 없으면 주소를 건드리지 않음', async () => { await go('/v/cabin-types?a=1#x'); return eq(await from(), ['unknown', 'no-reel', 'none', '/v/cabin-types?a=1#x']); });
  await T('앞 사이트: 구글은 search', async () => { await go('/', { referer: 'https://www.google.com/' }); return eq((await from())[0], 'search'); });
  await T('앞 사이트: 그 밖은 other', async () => { await go('/', { referer: 'https://blog.example.com/a' }); return eq((await from())[0], 'other'); });
  await T('우리 사이트 안에서 옮기면 새로 센 것이 아님', async () => { await page.locator('a[href="/v"], a[href^="/find"]').first().evaluate(a => a.click()); await page.waitForTimeout(800); return eq((await from()).slice(0, 3), ['', 'no-reel', 'inside']); });
  for (const q of ['port=' + E('부산') + '&month=2027-01', 'korea=1&sort=date', 'via=' + E('나하') + '&via=' + E('이시가키'), 'nb=n3-5&pax=3', 'q=' + E('오키나와')]) await T('찾기 조건 그대로: ' + decodeURIComponent(q), async () => {
    await go('/find?' + q); const a = await cnt(), ua = page.url();
    await go('/find?src=ig-bio&' + q + '&campaign=x-1'); const b = await cnt();
    return a === b && ua === page.url() ? true : [a, b, ua, page.url()];
  });
  await T('뒤로 가기: 조건을 바꾼 뒤 한 번에 앞 조건으로', async () => {
    await go('/find?korea=1&src=ig-dm&campaign=cabin-types'); const a = await cnt(), n0 = await page.evaluate(() => history.length);
    await page.locator('.rw a').first().click(); await page.waitForSelector('.tp-buy'); await page.goBack(); const b = await cnt();
    return a === b && /korea=1/.test(page.url()) && !/src=/.test(page.url()) && n0 <= await page.evaluate(() => history.length) ? true : [a, b, page.url()];
  });
  await T('뒤로 가기: 이름표 때문에 한 번 더 누르지 않음', async () => { await go('/v'); await go('/find?korea=1&src=ig-dm'); await cnt(); await page.goBack(); return /\/v\/?$/.test(page.url()) || page.url(); });
  const H = await page.evaluate(async () => { const h = await (await fetch('/find/hist.json')).json(), j = CF_rows(await (await fetch('/find/data.json')).json()); function CF_rows(j) { return j; } return Object.keys(h).filter(k => h[k].d >= 3).map(k => ({ k, d: h[k].d, n: h[k].p.length })); });
  const say = {}; let wrapBad = [];
  for (const x of H.sort((a, b) => b.n - a.n).slice(0, 25).concat(H.slice(-6))) {
    await go('/find/trip?id=' + x.k); await page.waitForSelector('.tp-buy, .tp-gone'); if (!(await page.locator('.tp-tr-w b').count())) continue;
    const v = await page.evaluate(() => { const b = document.querySelector('.tp-tr-w b'), s = [...b.children]; return { t: s.map(y => y.textContent), a: document.querySelector('.tp-tr').getAttribute('aria-label'), one: s.every(y => y.getClientRects().length === 1 && y.getBoundingClientRect().right <= b.getBoundingClientRect().right + 19), w: document.documentElement.scrollWidth - innerWidth }; });
    if (!v.one || v.w > 0 || v.a !== v.t.join(' · ') || !/^\d+월 \d+일부터 지켜봤어요$/.test(v.t[0]) || !/(같은 요금이에요|내렸어요|올랐어요)$/.test(v.t[1])) wrapBad.push([x.k, v]);
    say[v.t[1].replace(/[\d.,]+/g, 'N')] = v.t.join(' · ') + ' (' + x.k + ')';
  }
  await T('가격 추이 문구와 그림 설명, 줄 끊김', async () => wrapBad.length ? wrapBad.slice(0, 3) : Object.keys(say).length > 1 || say);
  out.push('     ' + JSON.stringify(say));
  await T('공유 주소에 share 만 남음(DM으로 들어와도)', async () => {
    const id = H[0].k; await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__c = t; return Promise.resolve(); } }, configurable: true }); });
    await go('/find/trip?id=' + id + '&src=ig-dm&campaign=cabin-types'); await page.locator('[data-tp-share]').click(); const u = await page.evaluate(() => window.__c); if (u !== BASE + '/find/trip?id=' + id + '&src=share') return u;
    await page.goto(u); await page.waitForSelector('.tp-buy'); return eq((await from()).slice(0, 1).concat(/src=/.test(page.url())), ['share', false]);
  });
  await T('기기에 저장하지 않음', async () => { const k = await page.evaluate(() => Object.keys(sessionStorage).concat(Object.keys(localStorage))); return !k.some(x => /src|from|campaign/i.test(x)) || k; });
  await T('바깥으로 나가는 측정 신호 0개', async () => !outs.length || [...new Set(outs)].slice(0, 5));
  out.push(errs.length ? 'FAIL 화면 오류 ' + errs.slice(0, 3).join(' | ') : 'OK   화면 오류 0');
  return out.join('\n');
}
