// 첫 화면 '바로 찾아보기'와 여백 시험(2026-12-23): 숨김으로 시작하는 칸까지 모두 보이게 해 놓고 375·1280 폭에서 본다.
// 오늘의 추천이 날마다 바뀌는지, 적은 이유가 자료와 맞는지, 요금 내린 곳·새 일정·사진이 없어도 깨지지 않는지.
async (page) => {
  const B = 'http://127.0.0.1:8765', out = [], errs = [], day = (n) => new Date(Date.now() + 9 * 36e5 + n * 864e5).toISOString().slice(0, 10);
  const ck = (n, ok, more) => out.push((ok ? 'PASS ' : 'FAIL ') + n + (more ? ' | ' + more : ''));
  const open = async (w, h, d, opt = {}) => {
    const ctx = await page.context().browser().newContext({ viewport: { width: w, height: h }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' }), p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(d + ' ' + e.message));
    await p.clock.setFixedTime(new Date(d + 'T10:00:00+09:00'));
    await p.addInitScript(() => localStorage.setItem('cruise-recent', JSON.stringify([{ q: 'korea=1', t: '한국에서 타요' }, { q: 'nmax=5', t: '짧은 크루즈 5박 이하, 어디든 언제든 두 명' }])));
    if (opt.noImg) await p.route('**/upload.wikimedia.org/**', (r) => r.abort()).then(() => p.route('**/assets/photos/**', (r) => r.abort()));
    if (opt.data) await p.route('**/find/data.json', async (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(opt.data(JSON.parse(await (await r.fetch()).text()))) }));
    await p.goto(B + '/'); await p.waitForSelector('.qp-a'); await p.waitForTimeout(opt.wait || 200); return p;
  };
  const look = (p) => p.evaluate(() => {
    const li = [...document.querySelectorAll('.qp > li')], small = li.slice(1).map((e) => e.getBoundingClientRect()), im = (s) => [...document.querySelectorAll(s)].map((i) => i.src.split('/').pop().replace(/^\d+px-|-s\.webp$|\.webp$/g, ''));
    return { n: li.length, big: li.filter((e) => e.matches('.qp-big')).length, w: new Set(small.map((r) => Math.round(r.width))).size, tags: li.map((e) => e.querySelectorAll('.qp-tag').length), hero: li[0].querySelector('b').innerText, why: li[0].querySelector('.qp-why').innerText.trim(), href: li[0].querySelector('.qp-why').getAttribute('href'), tag: (li[0].querySelector('.qp-tag') || {}).innerText || '',
      names: li.map((e) => e.querySelector('b').innerText), x: document.documentElement.scrollWidth - document.documentElement.clientWidth, same: im('.qp img').filter((u) => im('.rc img').includes(u)), empty: [...document.querySelectorAll('.qp-ph')].filter((e) => !e.children.length).length, cut: [...document.querySelectorAll('.qp b, .qp span, .qp small')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length };
  });
  for (const [name, w, h] of [['휴대폰', 375, 812], ['컴퓨터', 1280, 900]]) {
    const p = await open(w, h, day(0), { wait: 2500 });
    const m = await p.evaluate(() => { const was = [...document.querySelectorAll('main > section')].map((s) => [s.querySelector('h2'), s]).filter((x) => x[0]); const seen = was.filter(([, s]) => s.offsetParent).length; document.querySelectorAll('main > section[hidden]').forEach((s) => { s.hidden = false; });
      return { seen, xs: was.map(([t, s]) => { const c = [...s.children].filter((e) => e.offsetWidth && e.scrollWidth <= e.clientWidth + 1), r = document.documentElement.clientWidth; return [t.innerText, Math.round(t.getBoundingClientRect().left), Math.round(r - Math.max(...c.map((e) => e.getBoundingClientRect().right)))]; }) }; });
    ck(name + ' 칸마다 좌우 여백 같음', m.xs.length >= 4 && m.xs.every((x) => x[1] >= 16 && x[2] >= 16 && x[1] === m.xs[0][1] && x[2] === m.xs[0][2]), JSON.stringify(m.xs)); ck(name + ' 최근 찾은 것·새로 들어온 칸이 실제로 보임', m.seen === m.xs.length, m.seen + '칸');
    const v = await look(p); ck(name + ' 큰 칸 하나와 같은 너비의 작은 칸', v.big === 1 && v.n === 7 && v.w === 1, v.names.join(', ')); ck(name + ' 딱지는 칸마다 하나까지', v.tags.every((n) => n < 2) && v.tags.filter(Boolean).length <= 3, v.tags.join());
    ck(name + ' 넘침·잘림·빈 사진 칸 없음', v.x <= 0 && !v.cut && !v.empty, [v.x, v.cut, v.empty].join()); ck(name + ' 다른 여행지 칸과 사진이 안 겹침', !v.same.length, v.same.join());
    ck(name + ' 다른 여행지 사진은 작고 보일 때만', await p.evaluate(() => { const a = [...document.querySelectorAll('[data-rest] img')]; return a.length > 0 && a.every((i) => i.loading === 'lazy' && !/\/(960|1280)px-/.test(i.src)); }));
    ck(name + ' 사진이 열림', await p.evaluate(() => [...document.querySelectorAll('.qp img')].every((i) => i.complete && i.naturalWidth > 0)), await p.evaluate(() => document.querySelectorAll('.qp img').length + '장')); await p.context().close();
  }
  // 이유가 자료와 맞는지: 누른 일정의 기록에서 다시 센다
  { const p = await open(1280, 900, day(0)), v = await look(p); if (/trip/.test(v.href)) { const id = v.href.split('id=')[1], r = await p.evaluate(async (id) => { const r = CF.unpack(await (await fetch('/find/data.json')).json()).rows.find((x) => x.id === id); return { ship: r.ship, cut: r.dr[1] - r.sel[0].krw, d: r.dr[0], at: r.sel[0].at }; }, id), said = +v.why.match(/([\d.]+)만원/)[1]; ck('요금 내림 이유가 자료와 같음', v.why.includes(r.ship) && Math.abs(said * 1e4 - r.cut) < 1e4 && r.at > r.d, v.why + ' ← ' + JSON.stringify(r)); } else ck('이유', !!v.why, v.why); await p.context().close(); }
  // 60일 동안 날마다: 어제·그제와 다른 곳
  const hs = [], tags = []; for (let i = 0; i < 60; i++) { const p = await open(375, 812, day(i), { noImg: true, wait: 0 }), v = await look(p); hs.push(v.hero); tags.push(v.tag || '없음'); if (!v.why || v.n !== 7) ck(day(i) + ' 모양', false, JSON.stringify(v)); await p.context().close(); }
  ck('60일 동안 전날과 같은 추천 없음', hs.every((x, i) => x !== hs[i - 1]), hs.join(' → ')); ck('추천 이유가 날에 따라 바뀜', new Set(tags).size > 1, [...new Set(tags)].join(', '));
  const no = (f) => (j) => { j.rows.forEach(f); return j; };
  for (const [name, opt] of [['요금 내린 곳 0', { data: no((r) => { delete r.dr; }) }], ['소식이 하나도 없음', { data: (j) => { const lim = day(20); j.rows = j.rows.filter((r) => r.date > lim); j.rows.forEach((r) => { delete r.dr; delete r.nw; }); return j; } }], ['사진 자료 없음', { data: (j) => { delete j.pp; return j; } }], ['사진이 안 열림', { noImg: true, wait: 800 }], ['여행지가 하나뿐', { data: (j) => { const k = j.rows[0].region; j.rows = j.rows.filter((r) => r.region === k && !r.korea); return j; } }]]) {
    const p = await open(375, 812, day(0), opt), v = await look(p); ck(name + ': 안 깨짐', v.big === 1 && v.x <= 0 && !v.empty && !!v.why && (!/요금 내린|소식/.test(name) || v.tag !== '요금 내림') && !v.cut, v.hero + ' / ' + v.tag + ' / ' + v.why); await p.context().close(); }
  ck('화면 오류 없음', !errs.length, errs.join(' ; ')); return out.join('\n');
}
