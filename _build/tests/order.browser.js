// 릴스 페이지 순서(빨간 단추 하나, 떠난 편은 찾기가 위)와 판매처 이름. 떠난 편은 --today 로 만든 v 폴더를 /_gone/v 에 두고 돌린다.
async (page) => {
  const BASE = 'http://127.0.0.1:8765', out = [];
  const T = async (n, f) => { let r; try { r = await f(); } catch (e) { r = String(e).slice(0, 200); } out.push((r === true ? 'OK   ' : 'FAIL ') + n + (r === true ? '' : ' → ' + JSON.stringify(r))); };
  const errs = [], outs = []; page.on('pageerror', e => errs.push(e.message)); page.on('request', r => { if (/^data:|^blob:/.test(r.url())) return; const h = new URL(r.url()).hostname; if (h !== '127.0.0.1' && !/^(fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net|(upload|commons|thumb)\.wikimedia\.org)$/.test(h)) outs.push(r.url()); });
  const LIVE = ['auto-cheap-top3-2027-04-27', 'auto-cheap-top3-2027-07-02', 'auto-month-top3-2027-06-09', 'busan-msc-bellissima-2027-01-26', 'busan-msc-bellissima-2027-01-30', 'cabin-types', 'carnival-firenze', 'compare-firenze-bellissima', 'compare-princess-twins', 'korea-ports-2027', 'pick-diamond-princess-japan-9n', 'pick-sapphire-princess-tokyo-10n', 'sapphire-princess', 'tip-checklist-carnival-2026-12-10', 'tip-compare-lines-2026-12-16', 'whats-included'];
  const GONE = ['auto-cheap-top3-2027-04-27', 'busan-msc-bellissima-2027-01-26', 'busan-msc-bellissima-2027-01-30'];
  const see = () => page.evaluate(() => { const vis = e => e.offsetParent && e.getClientRects().length; const a = [...document.querySelectorAll('.ep a.ep-btn')].filter(vis); const red = a.filter(x => getComputedStyle(x).backgroundColor === 'rgb(185, 58, 36)');
    const g = document.querySelector('.ps-gone'), f = a.filter(x => /비슷한 크루즈 찾기/.test(x.textContent))[0]; return { red: red.map(x => x.textContent), book: a.filter(x => /예약 문의하기/.test(x.textContent)).length, find: a.filter(x => /비슷한 크루즈 찾기/.test(x.textContent)).length, gap: g && f && vis(g) ? Math.round(f.getBoundingClientRect().top - g.getBoundingClientRect().bottom) : null, first: g && f && vis(g) ? a[0] === f : null, over: document.documentElement.scrollWidth - innerWidth,
      noName: [...document.querySelectorAll('.ep a[target=_blank]')].filter(x => !x.dataset.seller).map(x => x.href) }; });
  for (const w of [375, 1280]) {
    await page.setViewportSize({ width: w, height: 900 }); const bad = [], bad2 = [];
    for (const s of LIVE) { await page.goto(BASE + '/v/' + s); const v = await see(); if (v.red.length !== 1 || v.over > 0 || v.noName.length || v.find > 1) bad.push([s, v]); }
    await T(w + ' 편마다 빨간 단추 하나, 넘침 없음, 판매처 이름', async () => !bad.length || bad);
    for (const s of GONE) { await page.goto(BASE + '/_gone/v/' + s + '/'); const v = await see(); if (v.red.length !== 1 || v.book || v.find !== 1 || !v.first || v.gap === null || v.gap < 0 || v.gap > 40 || v.over > 0) bad2.push([s, v]); }
    await T(w + ' 떠난 편: 예약 문의하기 없음, 안내 바로 아래 비슷한 크루즈 찾기', async () => !bad2.length || bad2);
  }
  await T('사이트를 만든 뒤 떠난 날이 지나도(live.js) 같음', async () => {
    const c = await page.context().browser().newContext({ viewport: { width: 375, height: 900 } }), p = await c.newPage(); await p.clock.setFixedTime(new Date('2027-01-28T03:00:00Z')); await p.goto(BASE + '/v/busan-msc-bellissima-2027-01-26');
    const v = await p.evaluate(() => { const a = [...document.querySelectorAll('.ep a.ep-btn')].filter(e => e.offsetParent); return [a[0].textContent, a.filter(x => /예약 문의/.test(x.textContent)).length, a.filter(x => /비슷한 크루즈 찾기/.test(x.textContent)).length]; }); await c.close();
    return /비슷한 크루즈 찾기/.test(v[0]) && v[1] === 0 && v[2] === 1 || v;
  });
  await page.setViewportSize({ width: 375, height: 900 });
  await T('일정 화면: 판매처 단추마다 이름', async () => {
    const j = await page.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.filter(r => (r.sel || []).length > 1).slice(0, 4).concat(j.rows.filter((r, i) => i % 900 === 0)).map(r => r.id); }).catch(async () => { await page.goto(BASE + '/find'); return page.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.filter(r => (r.sel || []).length > 1).slice(0, 4).concat(j.rows.filter((r, i) => i % 900 === 0)).map(r => r.id); }); });
    const bad = []; let n = 0; for (const id of j) { await page.goto(BASE + '/find/trip?id=' + id); await page.waitForSelector('.tp-buy'); const v = await page.evaluate(() => { const a = [...document.querySelectorAll('.tp-cta, .tp-go')]; return [a.length, a.filter(x => !x.dataset.seller || x.dataset.track !== 'seller').length, (document.querySelector('.tp-cta') || {}).textContent, (document.querySelector('.tp-cta') || { dataset: {} }).dataset.seller]; }); n += v[0]; if (v[1] || (v[2] && v[2] !== v[3] + '에서 보기')) bad.push([id, v]); }
    return !bad.length && n > 5 || [n, bad];
  });
  await T('패키지 목록: 판매처 이름', async () => { await page.goto(BASE + '/find?korea=1'); await page.waitForSelector('.pk-row'); const v = await page.evaluate(() => { const a = [...document.querySelectorAll('.fd-pk a[target=_blank]')]; return [a.length, a.filter(x => !x.dataset.seller).length, [...new Set(a.map(x => x.dataset.seller))]]; }); out.push('     ' + JSON.stringify(v)); return v[0] > 5 && !v[1] || v; });
  await T('누르면 이름이 넘어가고, 도구가 없으면 아무 데도 안 보냄', async () => {
    const got = await page.evaluate(() => { let g = null; const a = document.querySelector('.fd-pk a[target=_blank]'); a.addEventListener('click', e => e.preventDefault()); a.click(); window.umami = { track: (n, d) => { g = [n, d.seller]; } }; a.click(); delete window.umami; return [g, a.dataset.seller]; });
    return got[0] && got[0][0] === 'seller' && got[0][1] === got[1] && !outs.length || [got, outs.slice(0, 3)];
  });
  out.push(errs.length ? 'FAIL 화면 오류 ' + errs.slice(0, 3).join(' | ') : 'OK   화면 오류 0');
  return out.join('\n');
}
