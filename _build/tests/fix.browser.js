// 요금·표시 정확도 시험(2026-12-23 고치기): 세금 말이 안 잘리는지, 가장 싼 곳 조건, 편도·왕복, 지역 최저가, 가격 추이 문구, 그림 겹침
async (page) => {
  const BASE = 'http://127.0.0.1:8765', out = [], errs = [], E = encodeURIComponent;
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : ' | ' + String(x).slice(0, 400)));
  // 글자가 칸 밖으로 잘렸거나(말줄임), 그림과 글이 겹친 곳
  const broken = () => { const bad = [], seen = (e) => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden';
    document.querySelectorAll('.rw-tax, .rw-tax + small, .rw-p b, .rw-way, .rw-when, .tp-price small, .tp-total, .tp-line1, .tp-sel small, .cd, .fd-air').forEach((e) => { if (!seen(e)) return; const r = e.getBoundingClientRect(), box = (e.closest('.rw, .tp-buy, .tp-info, .tp-s, .rc, .qp, section') || document.body).getBoundingClientRect(); if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || r.right > box.right + 1) bad.push(e.className + ':' + e.textContent.slice(0, 40)); });
    document.querySelectorAll('.rw .cmpb, .rw .hrt').forEach((b) => { const a = b.getBoundingClientRect(), z = b.closest('.rw').getBoundingClientRect(); if (!a.width || a.top < z.top - 1 || a.bottom > z.bottom + 1 || a.right > z.right) bad.push('단추가 카드 밖:' + b.textContent); });
    document.querySelectorAll('.ep-card').forEach((c) => { const ph = c.querySelector('.eb-ph'), t = c.querySelector('.eb-main'); if (!ph || !t || !seen(ph)) return; const a = ph.getBoundingClientRect(), b = t.getBoundingClientRect(); if (a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top) bad.push('그림 겹침:' + t.textContent.slice(0, 20)); });
    if (document.documentElement.scrollWidth > innerWidth) bad.push('가로 넘침'); return bad; };
  for (const [w, m] of [[360, true], [375, true], [430, true], [1280, false]]) {
    const c = await page.context().browser().newContext({ viewport: { width: w, height: m ? 812 : 900 }, isMobile: m, hasTouch: m, timezoneId: 'Asia/Seoul' }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(w + ' ' + e.message));
    const go = async (u, s) => { await p.goto(BASE + u); await p.waitForSelector(s, { state: 'attached' }); await p.waitForTimeout(500); const b = await p.evaluate(broken); ok(w + ' ' + u.slice(0, 40), !b.length, b.join(' / ')); };
    await go('/', '.qp-a'); await go('/find/?port=' + E('부산'), '.rw .cmpb'); await go('/find/', '.rw .cmpb'); await go('/find/?pax=4&sort=best&line=' + E('카니발 크루즈'), '.rw .cmpb'); await go('/find/anywhere/', '.rc');
    if (w === 375) { const L = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()), rs = j.rows.filter((r) => r.date >= CF.today); window.J = rs; const f = (t) => (rs.find(t) || {}).id; return { sep: f((r) => r.tl === '세금 별도'), one: f((r) => !r.korea && r.end && r.end !== r.port), round: f((r) => r.korea && r.end === r.port), kone: f((r) => r.korea && r.end && r.end !== r.port), two: f((r) => r.sel.length > 1), n: rs.length }; });
      for (const id of [L.sep, L.one, L.round, L.kone, L.two].filter(Boolean)) await go('/find/trip/?id=' + id, '.tp-price');
      const air = async (id) => { if (!id) return '없음'; await p.goto(BASE + '/find/trip/?id=' + id); await p.waitForSelector('.tp-price'); return p.evaluate(() => (document.querySelector('.tp-air') || {}).textContent || ''); };
      const a = [await air(L.round), await air(L.kone), await air(L.one)]; ok('일정 화면 비행기 말', a[0] === '' && /^돌아오는|없음/.test(a[1]) && a[2] === '비행기 값 별도', a.join(' / '));
      for (const v of ['cabin-types', 'whats-included', 'carnival-firenze', 'tip-compare-lines-2026-12-16']) await go('/v/' + v + '/', '.ep');
    } else await go('/v/carnival-firenze/', '.ep');
    await c.close();
  }
  { const p = await page.context().newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE + '/find/anywhere/?style=noflight'); await p.waitForSelector('.st[aria-pressed="true"]'); await p.waitForTimeout(400);
    const r = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()), rs = j.rows.filter((r) => r.date >= CF.today), k = rs.filter((r) => r.korea), al = rs.filter((r) => r.region === '알래스카'), lo = (xs) => Math.min(...xs.map((r) => r.lo));
      const won = (v) => CF.krw(v), card = [...document.querySelectorAll('.rc')].length;
      return { sum: document.querySelector('[data-any-n]').textContent, st: document.querySelector('.st[aria-pressed="true"]').textContent, round: k.filter((r) => r.end === r.port).length, k: k.length, rx: al.filter((r) => r.rx).length, al: al.length, raw: won(lo(al)), good: won(lo(al.filter((r) => !r.rx))),
        taxes: rs.reduce((o, r) => { o[r.tl || '자료 없음'] = (o[r.tl || '자료 없음'] || 0) + 1; return o; }, {}), shift: [CF.shift(16760000, 16721700, 1), CF.shift(1000000, 960000, 1), CF.shift(200000, 192000, 1), CF.shift(1000000, 1040000, 1)].join() }; });
    ok('비행기 없이는 한국 왕복만', r.sum.includes('출발일 ' + r.round + '개'), r.st + ' ' + r.sum + ' (한국 출발 ' + r.k + '개 중)'); ok('움직임 기준 3%·1만원', r.shift === '0,1,0,-1', r.shift); ok('세금 조건 개수', true, JSON.stringify(r.taxes));
    await p.goto(BASE + '/find/?region=' + E('알래스카')); await p.waitForSelector('.rw .cmpb'); const f = await p.locator('.rw').first().innerText(), n = await p.locator('[data-fd-count]').innerText(); ok('알래스카 최저가에 안 가는 배 없음', r.rx > 0 && f.includes(r.good) && !f.includes(r.raw) && +n.replace(/\D/g, '') === r.al - r.rx, r.raw + ' → ' + r.good + ', ' + n + ', 뺀 일정 ' + r.rx);
    await p.goto(BASE + '/find/?korea=1&trip=round'); await p.waitForSelector('.rw .cmpb'); ok('한국 왕복 목록에는 비행기 말 없음', !(await p.locator('.fd-air').isVisible())); await p.goto(BASE + '/find/'); await p.waitForSelector('.rw .cmpb'); ok('전체 목록에는 비행기 말 한 번', (await p.locator('.fd-air:visible').count()) === 1);
    // 가장 싼 곳: 판매처 여러 곳인 일정 표본 60개
    const ids = await p.evaluate(async () => { const j = CF.unpack(await (await fetch('/find/data.json')).json()); return j.rows.filter((r) => r.date >= CF.today && r.sel.filter((x) => !x.pkg && x.krw).length > 1).map((r) => { const s = r.sel.filter((x) => !x.pkg && x.krw != null), t = s.map(CF.tax); return [r.id, t.every((x) => x && x === t[0])]; }); });
    const mix = ids.filter((x) => !x[1]), same = ids.filter((x) => x[1]); let wrong = 0; for (const [id, want] of mix.slice(0, 6).concat(same.slice(0, 6))) { await p.goto(BASE + '/find/trip/?id=' + id); await p.waitForSelector('.tp-sel'); if ((await p.locator('.tp-sel .is-low').count() > 0) !== want) wrong++; } ok('가장 싼 곳은 세금 조건이 같을 때만', !wrong, '조건이 같은 일정 ' + same.length + '개, 섞인 일정 ' + mix.length + '개');
    await p.close(); }
  ok('화면 오류 없음', !errs.length, errs.join(' ; ')); return out.join('\n');
}
