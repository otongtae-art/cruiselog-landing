// 내 조건(mine.js) 시험. 미리 만든 사이트를 127.0.0.1:8765 로 띄워 두고 돌린다. 화면 사진은 OUT 폴더에 남긴다
async (page) => {
  const B = 'http://127.0.0.1:8765', OUT = 'C:/Users/PC/AppData/Local/Temp/claude/s/019775361689/scratchpad/mine-', bad = [], log = [];
  const br = page.context().browser();
  const open = async (o = {}) => {
    const c = await br.newContext({ viewport: { width: o.w || 375, height: 812 }, isMobile: !o.w, hasTouch: !o.w, deviceScaleFactor: 2 });
    await c.addInitScript((k) => {
      if (k === 'share') { navigator.share = (d) => { window.__sent = d; return Promise.resolve(); }; }
      else { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); }
      Object.defineProperty(navigator, 'clipboard', { value: k === 'none' ? undefined : { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true });
    }, o.kind || 'copy');
    const p = await c.newPage(); p.on('pageerror', (e) => bad.push('오류 ' + e.message)); return p;
  };
  const wide = async (p, n) => {
    const r = await p.evaluate(() => { const o = []; if (document.documentElement.scrollWidth > innerWidth) o.push('가로 넘침'); document.querySelectorAll('.mn *').forEach((e) => { const b = e.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && e.tagName !== 'INPUT')) o.push(e.className + ' ' + e.textContent.slice(0, 20)); if (/^(BUTTON|A)$/.test(e.tagName) && b.height && b.height < 44) o.push('작은 단추 ' + e.textContent); }); return o; });
    if (r.length) bad.push(n + ': ' + r.join(' / '));
  };
  const reel = '/v/busan-msc-bellissima-2027-01-26/?src=ig-dm';
  for (const kind of ['share', 'copy', 'none']) {
    const p = await open({ kind }); await p.goto(B + reel); await p.waitForTimeout(800);
    const box = p.locator('[data-mine="reel"]'); await box.evaluate((x) => { x.dataset.want = '부산·인천 출발'; });
    if (kind === 'copy') { await box.scrollIntoViewIfNeeded(); await p.waitForTimeout(400); await wide(p, '권하는 칸'); await box.screenshot({ path: OUT + '0.png' }); }
    await box.locator('[data-mn="open"]').click(); await p.waitForSelector('[data-k="from"]', { timeout: 20000 });
    log.push(kind + ' 단추: ' + (await box.locator('[data-k]').evaluateAll((a) => a.map((x) => x.textContent + (x.disabled ? '(막힘)' : '') + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(', '))));
    if (await box.locator('[data-k]').evaluateAll((a) => a.some((x) => / 0개$|[^\d,]0개$/.test(x.textContent) !== x.disabled))) bad.push(kind + ': 0개 단추 상태가 다름');
    await wide(p, kind + ' 고르기');
    if (kind === 'copy') { await box.screenshot({ path: OUT + '1b.png' }); await box.locator('[data-v="any"][data-k="from"]').click(); await wide(p, '외국'); await box.screenshot({ path: OUT + '1c.png' }); await box.locator('[data-k="from"]').first().click(); }
    if (kind === 'share') await box.screenshot({ path: OUT + '1.png' });
    await box.locator('[data-mn="keep"]').click(); await p.waitForTimeout(300); await wide(p, kind + ' 보관');
    const u = await p.evaluate(() => window.__sent ? window.__sent.url : window.__copied || (document.querySelector('.mn-u') || {}).value); log.push(kind + ' 링크: ' + u);
    if (!/src=mine-ig$/.test(u || '')) bad.push(kind + ': 링크 이름표 ' + u);
    await box.screenshot({ path: OUT + '2-' + kind + '.png' });
    // 다른 브라우저에서 그 링크를 연다: 조건과 개수가 같아야 한다
    const go = box.locator('[data-mn="go"]'), want = (await go.locator('small').textContent()).trim();
    const q = await open(); await q.goto(u); await q.waitForFunction(() => !document.documentElement.classList.contains('fd-wait')); await q.waitForTimeout(800);
    const got = await q.locator('[data-fd-count]').textContent(), nb = q.locator('[data-mine="news"]');
    log.push(kind + ' 다시 옴: ' + got + ' / ' + (await nb.innerText()).replace(/\s+/g, ' ').slice(0, 220) + ' / ' + q.url());
    if (got !== '크루즈 ' + want) bad.push(kind + ': 개수 다름 ' + want + ' ' + got); if (!(await nb.isVisible())) bad.push('소식 칸 안 보임'); if (/src=/.test(q.url())) bad.push('이름표가 남음');
    await wide(q, '다시 옴'); if (kind === 'share') await q.screenshot({ path: OUT + '3.png' }); await q.context().close();
    if (kind === 'share') { await p.goto(B + '/find?korea=1'); await p.locator('.rw .hrt').first().click(); await p.goto(B + '/find/saved'); await p.waitForTimeout(1500); const g = await p.evaluate(() => { const a = document.querySelector('.sv-list').getBoundingClientRect(), b = document.querySelector('[data-mine="saved"] .mn').getBoundingClientRect(); return [a.left - b.left, a.right - b.right]; }); if (g.some((x) => Math.abs(x) > 1)) bad.push('찜: 칸 줄이 안 맞음 ' + g); const s = p.locator('[data-mine="saved"]'); if (!(await s.isVisible())) bad.push('찜: 칸 없음'); else { log.push('찜: ' + (await s.innerText()).replace(/\s+/g, ' ')); await wide(p, '찜'); await p.screenshot({ path: OUT + '4.png', fullPage: true }); await s.locator('[data-mn="drop"]').click(); if (await p.evaluate(() => localStorage.getItem('cruise-mine'))) bad.push('지우기 안 됨'); await s.locator('[data-mn="close"]').click(); await p.reload(); await p.waitForTimeout(1000); if (await s.isVisible()) bad.push('닫아도 다시 보임'); } }
    await p.context().close();
  }
  // 이 화면 밖의 조건에는 소식 칸이 안 뜨고, 0개일 때는 고르기 칸이 뜬다. 소식이 있는 조건도 본다
  for (const [u, news, none] of [['/find?region=%EC%95%8C%EB%9E%98%EC%8A%A4%EC%B9%B4', false, false], ['/find?q=zzzzqq', false, true], ['/find?src=mine-etc', false, false], ['/find?region=%EB%8F%99%EB%82%A8%EC%95%84%C2%B7%EC%95%84%EC%8B%9C%EC%95%84&src=mine-etc', true, false]]) {
    const p = await open(); await p.goto(B + u); await p.waitForFunction(() => !document.documentElement.classList.contains('fd-wait')); await p.waitForTimeout(600);
    const a = await p.locator('[data-mine="news"]').isVisible(), b = await p.locator('[data-mine="none"]').isVisible();
    if (a !== news || b !== none) bad.push(u + ' 소식 ' + a + ' 고르기 ' + b); if (a) { log.push((await p.locator('[data-mine="news"]').innerText()).replace(/\s+/g, ' ')); await p.screenshot({ path: OUT + '3b.png' }); } await wide(p, u); await p.context().close();
  }
  // 편 정보의 관심(interest)마다 미리 골라지는 단추
  for (const [w, want] of [['부산·인천 출발', 'kr/any/-'], ['일본', 'any/jptw/'], ['동남아', 'any/sea/'], ['유럽', 'any/eu/'], ['알래스카·미주', 'any/am/'], ['100만원 아래', 'any/any/100'], ['처음 타는 분', 'any/any/'], ['', 'any/any/'], ['모르는 값', 'any/any/']]) {
    const p = await open(); await p.goto(B + reel); const x = p.locator('[data-mine="reel"]'); await x.evaluate((e, v) => { if (v) e.dataset.want = v; else delete e.dataset.want; }, w);
    await x.locator('[data-mn="open"]').click(); await p.waitForSelector('[data-k="from"]');
    const got = await x.evaluate((e) => ['from', 'to', 'pay'].map((k) => { const b = e.querySelector('[data-k="' + k + '"][aria-pressed="true"]'); return b ? b.dataset.v : '-'; }).join('/'));
    if (got !== want) bad.push('관심 ' + w + ': ' + got); await p.context().close();
  }
  const d = await open({ w: 1280 }); await d.goto(B + reel); await d.locator('[data-mn="open"]').click(); await d.waitForSelector('[data-k="from"]'); await wide(d, '1280'); await d.locator('[data-mine="reel"]').screenshot({ path: OUT + 'pc.png' }); await d.context().close();
  return { result: bad.length ? '실패' : '통과', bad, log };
}
