// 날짜와 요금 글(/guide/…)과 항구 이름 시험(2026-12-26). 글에 적힌 개수·요금이 찾기 화면의 자료와 같은지, 줄마다 열리는지, 넘치지 않는지.
// 항구 이름은 한 곳에 하나인지, 예전 이름으로 온 주소가 새 이름으로 열리는지 본다. 배·항구는 자료에서 고른다.
async (page) => {
  const B = 'http://127.0.0.1:8765', E = encodeURIComponent, out = [], errs = [], flat = (s) => String(s || '').replace(/\s+/g, ' ').trim(), num = (s) => +String(s || '').replace(/[^\d]/g, '');
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : ' | ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500)));
  const found = async (p) => { await p.waitForSelector('.rw'); await p.waitForFunction(() => !document.documentElement.classList.contains('fd-wait')); await p.waitForTimeout(250); return num(await p.textContent('[data-fd-count]')); };
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(B + '/guide');
  const urls = await page.$$eval('main a[href^="/guide/"]', (a) => [...new Set(a.map((x) => x.getAttribute('href')))]);
  ok('글 목록에 글이 있다', urls.length >= 5, urls.length);

  // ① 항구 이름
  await page.goto(B + '/find'); await found(page);
  const D = await page.evaluate(async () => {
    const j = CF.unpack(await (await fetch('/find/data.json')).json()), names = {}, from = {};
    j.rows.forEach((r) => { from[r.port] = (from[r.port] || 0) + 1; [r.port, r.end, ...(r.route || [])].forEach((p) => { if (p) names[p] = 1; }); });
    return { ids: j.rows.map((r) => r.id), al: j.al || {}, names: Object.keys(names), from };
  });
  const ids = new Set(D.ids), plain = D.names.filter((n) => !/[가-힣]/.test(n)), stay = Object.keys(D.al).filter((k) => D.names.includes(k)), lost = Object.values(D.al).filter((v) => !D.names.includes(v));
  ok('한글이 없는 항구 이름 0개', !plain.length, plain.slice(0, 5));
  ok('예전 이름이 일정 자료에 남지 않음', !stay.length, stay.slice(0, 5));
  ok('예전 이름은 모두 지금 있는 이름을 가리킴', !lost.length, lost.slice(0, 5));

  // ② 글마다 두 폭: 넘침 없음, 빨간 단추 하나, 줄이 여는 일정이 자료에 있음, 개수가 찾기와 맞음
  const over = [], red = [], dead = [], wrong = [], text = [], BAD = /undefined|NaN|null|\{\{|확인하세요|다를 수 있|출항/;
  for (const u of urls) {
    for (const w of [1280, 375]) {
      await page.setViewportSize({ width: w, height: 900 }); await page.goto(B + u);
      const v = await page.evaluate(() => {
        const all = (q) => [...document.querySelectorAll(q)], cell = all('.ar-f li').find((l) => /지금 나온 일정/.test(l.textContent)), go = document.querySelector('.ar-go a');
        return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, red: all('main .ep-red').length, ar: !!document.querySelector('.ar-top'),
          ids: all('main a[href*="/find/trip?id="]').map((a) => new URL(a.href).searchParams.get('id')), t: document.querySelector('main').innerText, go: go ? go.href : '', n: cell ? cell.querySelector('b').textContent : '',
          cut: all('main h1, main h2, main h3, .ep-btn-t, .rs-p b, .rw-p b, .ar-m span').filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)) };
      });
      if (v.over > 0 || v.cut.length) over.push([u, w, v.over, v.cut]);
      if (!v.ar || w !== 375) continue;
      const no = v.ids.filter((i) => !ids.has(i)), m = BAD.exec(v.t);
      if (v.red !== 1) red.push([u, v.red]);
      if (no.length || !v.ids.length) dead.push([u, no.slice(0, 3)]);
      if (m) text.push([u, flat(v.t.slice(Math.max(0, m.index - 20), m.index + 30))]);
      await page.goto(v.go);      // 빨간 단추가 여는 찾기 화면. 글은 내년 말까지만 세므로 찾기의 수가 같거나 더 많다
      const n = await found(page); if (!num(v.n) || n < num(v.n)) wrong.push([u, '글 ' + v.n, '찾기 ' + n]);
    }
  }
  ok('두 폭 모두 넘침·잘림 없음', !over.length, over);
  ok('글마다 빨간 단추 하나', !red.length, red);
  ok('줄이 여는 일정이 모두 자료에 있음', !dead.length, dead);
  ok('빈값·금지 문장 없음', !text.length, text);
  ok('글의 일정 수가 찾기 화면의 수를 넘지 않음', !wrong.length, wrong);

  // ③ 첫 화면 맨 아래 목록과 RSS
  await page.goto(B + '/');
  const h = await page.$$eval('main a[href^="/guide/"]', (a) => a.map((x) => x.getAttribute('href')));
  ok('첫 화면에서 글로 간다', h.length >= 5 && h.every((x) => urls.includes(x)), h);
  ok('첫 화면이 RSS 주소를 알려 줌', (await page.$$('link[type="application/rss+xml"][href="/feed.xml"]')).length === 1);
  const feed = await (await page.request.get(B + '/feed.xml')).text(), links = [...feed.matchAll(/<link>https?:\/\/[^/]+(\/[^<]*)<\/link>/g)].map((m) => m[1]).filter((x) => x !== '/'), shut = [];
  for (const l of links) if (!(await page.request.get(B + l)).ok()) shut.push(l);
  ok('RSS 의 주소가 모두 열림', links.length > 5 && !shut.length, shut);

  // ④ 예전 이름으로 온 주소: 지금 일정이 있는 항구 셋을 자료에서 고른다
  const pick = Object.entries(D.al).filter(([, b]) => D.from[b]).slice(0, 3), miss = [];
  for (const [a, b] of pick) {
    await page.goto(B + '/find?port=' + E(a)); const n = await found(page), s = flat(await page.textContent('.sq-sum'));
    if (n !== D.from[b] || !s.includes(b.replace(/\(.*/, ''))) miss.push([a, b, n, D.from[b], s]);
  }
  ok('예전 항구 이름 주소가 새 이름으로 열림: ' + pick.map((x) => x.join('→')).join(', '), pick.length > 0 && !miss.length, miss);

  // ⑤ 날짜가 지나면 떠난 줄은 사라진다
  let u0 = '', days = [];
  for (const u of urls) { await page.goto(B + u); days = (await page.$$eval('main [data-day]', (a) => a.map((x) => x.dataset.day))).sort(); if (days.length > 2) { u0 = u; break; } }
  if (u0) {
    const c = await page.context().browser().newContext({ viewport: { width: 375, height: 812 }, timezoneId: 'Asia/Seoul' }), p = await c.newPage();
    await p.clock.setFixedTime(new Date(new Date(days[0] + 'T12:00:00+09:00').getTime() + 864e5)); await p.goto(B + u0);
    const left = await p.$$eval('main [data-day]', (a) => a.map((x) => x.dataset.day));
    ok('떠난 날이 지난 줄은 안 보임', left.length > 0 && left.length < days.length && !left.includes(days[0]), [u0, days.length, left.length]); await c.close();
  }
  ok('화면 오류 0', !errs.length, errs.slice(0, 3));
  return out.join('\n');
}
