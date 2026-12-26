// 방문 세기(count.js)와 제휴 표시(affiliate.py)를 켠 사이트 시험(2026-12-26). 평소 사이트에는 둘 다 꺼져 있다.
// 켠 설정으로 만든 폴더를 run.cjs 의 ON 으로 준다. 진짜 주소 이름으로 열되 모든 요청을 이 컴퓨터 안에서 답하므로 바깥으로 나가는 것은 없다.
async (page) => {
  const BASE = 'http://127.0.0.1:8765', ON = BASE + '/_on', SITE = 'https://cruise-allimi.vercel.app', out = [], errs = [];
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : ' | ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 600)));
  const get = async (u) => (await page.request.get(u)).json();
  if (!(await page.request.get(ON + '/index.html')).ok()) return 'FAIL 켠 사이트 폴더(ON)를 주지 않음';

  // ① 켜고 끄는 것이 요금·순서를 바꾸지 않는다: 두 자료에서 주소(u)와 표시(af)만 빼면 같아야 한다
  const A = await get(BASE + '/find/data.json'), Z = await get(ON + '/find/data.json'), T = (j, v) => (typeof v === 'number' ? j.T[v] : v);
  const bare = (j) => JSON.stringify([j.rows.map((r) => [T(j, r.ship), r.date, r.nights, r.id, (r.sel || []).map((x) => [T(j, x.n), x.krw, x.amt, x.pkg])]), j.pk.map((p) => [p.ship, p.date, p.nights, p.sel.map((x) => [x.n, x.krw])])]);
  ok('켜도 요금과 순서가 그대로', bare(A) === bare(Z));
  const flat = (j) => [...j.rows.flatMap((r) => (r.sel || []).map((x) => ({ n: T(j, x.n), u: x.u, af: x.af, id: r.id, m: (r.sel || []).length }))), ...j.pk.flatMap((p) => p.sel.map((x) => ({ n: x.n, u: x.u, af: x.af })))];
  const a = flat(A), z = flat(Z), ads = [...new Set(z.filter((x) => x.af).map((x) => x.n))];
  ok('끈 사이트에는 표시가 없음', a.every((x) => !x.af)); ok('켠 판매처가 있음', ads.length > 0, ads);
  ok('켜지 않은 판매처의 주소는 그대로', z.every((x, i) => x.af || x.u === a[i].u)); ok('켠 판매처의 주소는 모두 바뀜', z.every((x, i) => !x.af || (x.u !== a[i].u && ads.includes(x.n))));

  // ② 화면. 세는 요청은 모아 두고, 판매처로 나가는 새 창은 열리기만 하고 답은 주지 않는다
  const open = async (opt = {}) => {
    const c = await page.context().browser().newContext({ viewport: { width: opt.w || 375, height: 812 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...(opt.ref ? { extraHTTPHeaders: { referer: opt.ref } } : {}) }), hits = [], bad = [], went = [];
    await c.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.origin === SITE) { const x = await page.request.get(ON + u.pathname); return r.fulfill({ status: x.status(), contentType: x.headers()['content-type'] || 'text/plain', body: await x.body() }); }
      if (/\.goatcounter\.com$/.test(u.hostname)) { hits.push(u); return opt.dead ? r.abort() : r.fulfill({ status: 200, contentType: 'image/gif', body: '' }); }
      if (!/(googleapis|gstatic|jsdelivr|wikimedia)/.test(u.hostname)) went.push(u.href);
      return r.abort();
    });
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); c.on('page', (q) => q.close().catch(() => {}));
    return { c, p, hits, went, names: () => hits.map((u) => u.searchParams.get('p')), wide: () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
  };
  const wait = (p) => p.waitForTimeout(500);
  const eps = (await (await page.request.get(ON + '/sitemap.xml')).text()).match(/\/v\/[a-z0-9-]*[a-z][a-z0-9-]*/g) || [], ep = eps[0].slice(3);
  const one = z.find((x) => x.af && x.id && x.m === 1) || z.find((x) => x.af && x.id);

  { // DM 으로 들어와 찾기 → 일정 → 판매처까지. 길과 편 이름이 끝까지 남는다
    const s = await open(), p = s.p; await p.goto(SITE + '/v/' + ep + '?src=ig-dm&campaign=' + ep); await wait(p);
    ok('DM 방문을 셈', s.names().join() === 'visit/ig-dm/' + ep, s.names()); ok('이름표가 주소창에서 지워짐', !/src=|campaign=/.test(p.url()), p.url());
    await p.reload(); await wait(p); ok('새로고침은 다시 세지 않음', s.names().length === 1, s.names());
    await p.evaluate(() => { location.href = '/find'; }); await p.waitForSelector('.rw'); await wait(p);
    await p.evaluate((id) => { location.href = '/find/trip?id=' + id; }, one.id); await p.waitForSelector('.tp-cta'); await wait(p);
    const v = await p.evaluate(() => { const c = document.querySelector('.tp-cta'), n = c.previousElementSibling, r = (e) => e.getBoundingClientRect(); return { rel: c.rel, href: c.href, note: n && n.className, say: n && n.innerText, over: r(n).bottom <= r(c).top + 1, red: getComputedStyle(n).color }; });
    ok('제휴 단추: 바로 위에 광고 안내, rel=sponsored', /ad-note/.test(v.note) && /^광고 /.test(v.say) && v.say.includes(one.n) && /수수료를 받아요/.test(v.say) && v.over && v.rel === 'sponsored noopener', v);
    ok('제휴 주소로 나감', v.href === one.u, [v.href, one.u]); ok('일정 화면 넘침 없음', (await s.wide()) <= 0);
    await p.click('.tp-cta'); await wait(p);
    ok('찾기·일정·판매처까지 같은 길로 셈', JSON.stringify(s.names().slice(1)) === JSON.stringify(['search/ig-dm/' + ep, 'trip/ig-dm/' + ep, 'seller/ig-dm/' + ep + '/' + one.n.replace(/[\/\s]+/g, '-')]), s.names());
    const keys = [...new Set(s.hits.flatMap((u) => [...u.searchParams.keys()]))].sort().join();
    ok('보내는 칸은 이름·한 일뿐', keys === 'e,p,rnd,t' && s.hits.every((u) => !/id=|port=|ship=|@/.test(u.href)), keys); await s.c.close();
  }
  { // 검색으로 글에 들어옴
    const s = await open({ ref: 'https://www.google.com/' }), g = ((await (await page.request.get(ON + '/sitemap.xml')).text()).match(/\/guide\/[a-z-]+/g) || [])[0]; await s.p.goto(SITE + g, { referer: 'https://www.google.com/' }); await wait(s.p);
    ok('검색으로 온 글의 이름이 남음', s.names()[0] === 'visit/search/guide-' + g.slice(7), s.names()); await s.c.close();
  }
  { // 내 조건을 끝냄
    const s = await open(), p = s.p; await p.goto(SITE + '/v/' + ep + '?src=ig-dm&campaign=' + ep); const box = p.locator('[data-mine]').first();
    if (await box.count()) {
      await box.scrollIntoViewIfNeeded(); await box.locator('[data-mn="open"]').click(); await p.waitForSelector('[data-k="from"]'); await box.locator('[data-k="from"][data-v="any"]').click(); await box.locator('[data-mn="go"]').click(); await p.waitForSelector('.rw'); await wait(p);
      const n = s.names(); ok('내 조건: 끝냄과 고른 항목을 셈', n.includes('mine-done/ig-dm') && n.includes('interest/ig-dm/from-any') && n.some((x) => /^interest\/ig-dm\/to-/.test(x)) && n.some((x) => /^interest\/ig-dm\/pay-/.test(x)), n);
    }
    await s.c.close();
  }
  { // 세지 않기
    const s = await open(), p = s.p, btn = '[data-nocount]'; await p.goto(SITE + '/privacy'); await wait(p); const n0 = s.names().length;
    ok('개인정보 화면에 세지 않기 단추', (await p.textContent(btn)) === '세지 않기' && (await p.isVisible(btn)) && (await s.wide()) <= 0);
    await p.click(btn); ok('누르면 다시 세기로 바뀜', (await p.textContent(btn)) === '다시 세기' && (await p.evaluate(() => sessionStorage.getItem('cruise-from'))) === null);
    await p.goto(SITE + '/find'); await p.waitForSelector('.rw'); await wait(p); ok('세지 않는 기기에서는 아무것도 안 보냄', s.names().length === n0, s.names());
    await p.goto(SITE + '/privacy'); await p.click(btn); await p.goto(SITE + '/find'); await p.waitForSelector('.rw'); await wait(p); ok('다시 켜면 셈', s.names().length > n0, s.names()); await s.c.close();
  }
  { // 세는 곳이 멈춰도 화면은 그대로
    const s = await open({ dead: 1 }); await s.p.goto(SITE + '/find'); await s.p.waitForSelector('.rw'); ok('세는 곳이 멈춰도 목록이 나옴', (await s.p.$$('.rw')).length > 5); await s.c.close();
  }
  for (const w of [375, 1280]) { // 한국 출발 패키지 목록과 판매처 여러 곳 비교
    const s = await open({ w }), p = s.p; await p.goto(SITE + '/find?korea=1'); await p.waitForSelector('.pk-row'); await wait(p);
    const v = await p.evaluate(() => { const l = document.querySelector('.pk-list'), n = l.parentNode.querySelector('[data-ad-note]'), all = [...l.querySelectorAll('a[target="_blank"]')]; return { note: n ? n.innerText : '', first: n && n.getBoundingClientRect().bottom <= l.getBoundingClientRect().top + 1, links: all.map((x) => [x.dataset.seller, x.rel, !!(x.closest('li') || x).querySelector('.ad-tag')]) }; });
    const hot = v.links.filter((x) => ads.includes(x[0]));
    if (hot.length) ok(w + ' 패키지: 목록 앞 안내, 줄마다 광고 표시', /^광고 /.test(v.note) && v.first && hot.every((x) => x[1] === 'sponsored noopener' && x[2]), v);
    ok(w + ' 패키지: 다른 여행사에는 표시 없음', v.links.filter((x) => !ads.includes(x[0])).every((x) => x[1] === 'noopener noreferrer')); ok(w + ' 패키지 화면 넘침 없음', (await s.wide()) <= 0); await s.c.close();
  }
  for (const w of [375, 1280]) { // 글의 투어·유심 자리(affiliate_extras): 안내가 글 맨 앞, 줄마다 '광고', 누르면 세기
    const s = await open({ w }), p = s.p, g = ((await (await page.request.get(ON + '/sitemap.xml')).text()).match(/\/guide\/cruise-from-[a-z-]+/g) || [])[0]; await p.goto(SITE + g + '?src=threads-post'); await wait(p);
    const v = await p.evaluate(() => {
      const box = document.querySelector('.ar-x'), n = document.querySelector('.ar-b .ad-note'), r = (e) => e.getBoundingClientRect(); if (!box || !n) return null;
      return { say: n.innerText, first: n === document.querySelector('.ar-b > .container').firstElementChild, before: r(n).bottom < r(box).top, rows: [...box.querySelectorAll('a')].map((a) => [a.rel, a.target, a.dataset.seller, !!a.querySelector('.ad-tag'), r(a).height >= 44, a.querySelector('b').getClientRects().length]) };
    });
    ok(w + ' 글: 맨 앞에 광고 안내', v && v.first && v.before && /^광고 이 글에는 광고 링크가 있어요/.test(v.say) && /수수료를 받아요/.test(v.say), v);
    ok(w + ' 글: 줄마다 광고 표시와 누를 자리', v && v.rows.length > 1 && v.rows.every((x) => x[0] === 'sponsored noopener' && x[1] === '_blank' && x[2] && x[3] && x[4]), v);
    ok(w + ' 글: 화면 넘침 없음', (await s.wide()) <= 0);
    await p.locator('.ar-x a').first().click(); await wait(p); ok(w + ' 글: 투어·유심 누름을 셈', s.names().some((x) => x.startsWith('seller/threads-post/guide-') && x.endsWith('/' + v.rows[0][2])), s.names());
    await p.locator('.ar-x').scrollIntoViewIfNeeded(); await p.screenshot({ path: 'extras-' + w + '.png' }); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: 'extras-top-' + w + '.png' }); await s.c.close();
  }
  ok('끈 사이트의 글에는 투어·유심 자리 없음', !/ar-x|ad-note/.test(await (await page.request.get(BASE + '/guide/' + ((await (await page.request.get(BASE + '/sitemap.xml')).text()).match(/\/guide\/([a-z-]+)/) || [])[1] + '/')).text()));
  { // 평소(끈) 사이트에는 흔적이 없다
    const p = page; await p.setViewportSize({ width: 375, height: 812 }); await p.goto(BASE + '/find/trip?id=' + one.id); await p.waitForSelector('.tp-cta');
    const v = await p.evaluate(() => ({ n: document.querySelectorAll('.ad-tag, .ad-note, script[src*="count.js"]').length, rel: document.querySelector('.tp-cta').rel, c: typeof window.CACount })); ok('끈 사이트: 표시·세기 흔적 0', v.n === 0 && v.rel === 'noopener noreferrer' && v.c === 'undefined', v);
  }
  ok('화면 오류 0', !errs.length, errs.slice(0, 3));
  return out.join('\n');
}
