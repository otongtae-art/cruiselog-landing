/* 일정 하나의 화면(/find/trip?id=…, 2026-12-23): 요금·인원 총액·판매처·방별 요금·항로 지도·가격 추이·같은 배 다른 날짜·공유.
   내용은 모두 /find/data.json(일정)·/find/hist.json(요금 장부)·/find/geo.json(확인한 항구 위치)에서 그린다. 화면에 박아 둔 값 없음. */
(function () {
  var box = document.querySelector('[data-tp] .container'), C = window.CF; if (!box || !C) return;
  var q = new URLSearchParams(location.search), id = q.get('id') || '', pax = Math.max(1, Math.min(4, parseInt(q.get('pax'), 10) || 2));
  var esc = C.esc, WEEK = '일월화수목금토', data, FX = 0;
  var CABIN = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트' };
  var INCN = { flight: '항공', hotel: '숙박', tip: '팁', guide: '가이드', tax: '세금', tour: '기항지 관광', visa: '비자', insurance: '보험' };
  function get(u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function day(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + (n || 0)); return d; }
  function ymd(d) { return d.getUTCFullYear() + '년 ' + (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일(' + WEEK[d.getUTCDay()] + ')'; }
  function md(d) { return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일(' + WEEK[d.getUTCDay()] + ')'; }
  function own(a, cur) { return cur === 'KRW' ? C.won(a) : cur === 'USD' ? '$' + Math.ceil(a).toLocaleString('en-US') : cur + ' ' + Math.ceil(a).toLocaleString('en-US'); }
  // 큰 글자는 원화(달러 요금은 '약'), 원래 달러는 작게. 결과 카드와 같은 규칙
  function krwOf(a, cur, krw) { return cur === 'KRW' ? a : krw || (cur === 'USD' ? a * FX : 0); }
  function big(a, cur, krw) { var k = krwOf(a, cur, krw); return !k ? own(a, cur) : (cur === 'KRW' ? '' : '약 ') + C.man(k) + '원'; }
  function small(a, cur, krw) { return cur !== 'KRW' && krwOf(a, cur, krw) ? own(a, cur) : ''; }
  function best(r) { var a = (r.sel || []).filter(function (x) { return x.krw != null; }), b = a.filter(function (x) { return !x.pkg; }); return (b.length ? b : a).slice().sort(function (x, y) { return x.krw - y.krw; })[0] || (r.sel || [])[0]; }
  function sec(title, html, cls) { return html ? '<section class="tp-s' + (cls ? ' ' + cls : '') + '"><h2>' + title + '</h2>' + html + '</section>' : ''; }
  function chev() { return C.ic('go', 18); }

  // ── 판매처 ──
  function sellers(r) {
    var xs = (r.sel || []).slice().sort(function (a, b) { return a.pkg - b.pkg || (a.krw == null) - (b.krw == null) || a.krw - b.krw; });
    // '가장 싼 곳'은 세금 조건이 같은 요금끼리만: 하나라도 다르거나 자료에 없으면 붙이지 않는다. 여러 명 방 요금도 마찬가지
    var ship = xs.filter(function (x) { return !x.pkg && x.krw != null; });
    var low = !r.hd && ship.length > 1 && !C.cdOf(ship[0]) && ship.every(function (x) { return C.tax(x) && C.tax(x) === C.tax(ship[0]); });
    return C.adNote(xs) + '<ul class="tp-sel">' + xs.map(function (x, i) {
      var inc = (x.inc || []).map(function (k) { return INCN[k]; }).filter(Boolean);
      return '<li' + (low && i === 0 ? ' class="is-low"' : '') + '><span class="tp-sel-m"><b>' + esc(x.n) + '</b>' + C.adTag(x) + (low && i === 0 ? '<i>가장 싼 곳</i>' : '') +
        '<small>' + [x.pkg ? '패키지' : '배 요금', x.on ? (x.rm + ' ' + x.on + '인실').trim() : '', C.tax(x) === '세금 별도' ? '세금 별도' : '', inc.length ? inc.join('·') + ' 포함' : '', x.at ? C.kday(x.at) + ' 확인' : ''].filter(Boolean).map(esc).join(' · ') + '</small></span>' +
        '<span class="tp-sel-p"><b>' + big(x.amt, x.cur, x.krw) + (x.from ? '<i>~</i>' : '') + '</b><small>' + small(x.amt, x.cur, x.krw) + '</small></span>' +
        (x.u && data.sellerLinks !== false ? '<a class="tp-go" href="' + esc(x.u) + '" target="_blank"' + C.rel(x) + C.sold(x.n) + ' aria-label="' + esc(x.n) + ' 예약 화면으로">선택' + C.ic('go', 14) + '</a>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  // ── 방별 요금: 방 이름이 적힌 요금이 있을 때만 ──
  function cabins(r) {
    var rooms = r.fares.filter(function (f) { return f.won && f.on; });
    if (rooms.length > 1) return '<ul class="tp-cab">' + rooms.map(function (f) { return '<li><span>' + esc(f.cabin_ko || '방') + '</span><small>' + f.on + '명이 쓸 때 1인</small><b>' + C.man(f.won) + '원</b></li>'; }).join('') + '</ul>';
    var by = {}; r.fares.forEach(function (f) { if (CABIN[f.cabin] && (!by[f.cabin] || f.amt < by[f.cabin].amt)) by[f.cabin] = f; });
    var ks = Object.keys(CABIN).filter(function (k) { return by[k]; }); if (ks.length < 2) return '';
    return '<ul class="tp-cab">' + ks.map(function (k) { var f = by[k]; return '<li><span>' + CABIN[k] + '</span><b>' + big(f.amt, 'USD') + '</b><small>' + small(f.amt, 'USD') + '</small></li>'; }).join('') + '</ul>';
  }
  // ── 항로 ──
  function route(r) {
    var rt = r.route || []; if (rt.length < 2) return '';
    return '<ol class="tp-rt">' + rt.map(function (p, i) {
      var end = i === rt.length - 1, w = i === 0 ? md(day(r.date)) + ' 출발' : end ? (r.ct ? r.ca && md(day(r.ca)) + ' 도착' : md(day(r.date, r.nights)) + ' 도착') : '';
      return '<li' + (i === 0 || end ? ' class="is-end"' : '') + '><b>' + esc(p) + '</b>' + (w ? '<small>' + w + '</small>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  // 지도는 내리는 항구의 위치를 모두 확인했을 때만(하나라도 빠지면 항로가 틀려 보인다). 바라보기만 하는 곳은 없어도 된다
  function map(r, geo, land) {
    var pts = [], rt = r.route || []; if (!land.length || rt.some(function (p) { return !geo[p] && !C.scenic.test(p); })) return ''; rt.forEach(function (p) { if (geo[p] && (!pts.length || pts[pts.length - 1].n !== p)) pts.push({ n: p, la: geo[p][0], lo: geo[p][1] }); });
    var names = pts.map(function (p) { return p.n; }).filter(function (n, i, a) { return a.indexOf(n) === i; }); if (names.length < 2) return '';
    // 이름이 같은 다른 항구(시드니: 호주·캐나다)면 그 박수에 못 가는 거리가 된다. 그런 지도는 그리지 않는다
    var far = 0; pts.forEach(function (p, i) { var o = pts[i - 1]; if (!o) return; var k = Math.PI / 180, h = Math.pow(Math.sin((p.la - o.la) * k / 2), 2) + Math.cos(p.la * k) * Math.cos(o.la * k) * Math.pow(Math.sin((p.lo - o.lo) * k / 2), 2); far += 12742 * Math.asin(Math.sqrt(h)); });
    if (far > Math.max(1, r.cn || r.nights) * 1067) return '';
    var R = Math.PI / 180, sx = 0, sy = 0; pts.forEach(function (p) { sx += Math.cos(p.lo * R); sy += Math.sin(p.lo * R); });
    var c0 = Math.atan2(sy, sx) / R, X = function (lo) { return ((lo - c0 + 540) % 360 + 360) % 360 - 180; }, Y = function (la) { la = Math.max(-80, Math.min(82, la)); return -Math.log(Math.tan(Math.PI / 4 + la * R / 2)) / R; };
    var xs = pts.map(function (p) { return p.x = X(p.lo); }), ys = pts.map(function (p) { return p.y = Y(p.la); });
    var W = 640, H = 420, x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys);
    var sc = Math.min((W - 170) / Math.max(x1 - x0, .8), (H - 110) / Math.max(y1 - y0, .8), 130), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var P = function (x, y) { return [(W / 2 + (x - cx) * sc), (H / 2 + (y - cy) * sc)]; };
    var d = ''; land.forEach(function (a) {
      var lo = a[0], la = a[1], px = X(lo / 50), prev = px, s = [], hit = false, ax = 1e9, bx = -1e9, ay = 1e9, by = -1e9;
      for (var i = 2; i <= a.length; i += 2) {
        var u = P(px, Y(la / 50)); s.push(u[0].toFixed(1) + ' ' + u[1].toFixed(1));
        if (u[0] < ax) ax = u[0]; if (u[0] > bx) bx = u[0]; if (u[1] < ay) ay = u[1]; if (u[1] > by) by = u[1];
        if (i < a.length) { lo += a[i]; la += a[i + 1]; px = X(lo / 50); while (px - prev > 180) px -= 360; while (px - prev < -180) px += 360; prev = px; }
      }
      hit = bx > 0 && ax < W && by > 0 && ay < H; if (hit) d += 'M' + s.join('L') + 'Z';
    });
    var line = pts.map(function (p) { var u = P(p.x, p.y); p.u = u; return u[0].toFixed(1) + ',' + u[1].toFixed(1); }).join(' ');
    // 이름표: 겹치면 다른 자리로, 그래도 겹치면 번호만(아래 목록에 이름이 있다)
    var used = [], marks = '', labs = '', seen = {}, k = 0;
    pts.forEach(function (p) { if (!seen[p.n]) used.push([p.u[0] - 11, p.u[1] - 11, p.u[0] + 11, p.u[1] + 11]); });
    pts.forEach(function (p) {
      if (seen[p.n]) return; seen[p.n] = 1; k++;
      var u = p.u, first = k === 1, w = p.n.replace(/\(.*?\)/, '').length * 16 + 6, nm = p.n.replace(/\(.*?\)/, '');
      marks += '<circle cx="' + u[0].toFixed(1) + '" cy="' + u[1].toFixed(1) + '" r="10" class="' + (first ? 'tp-m0' : 'tp-m1') + '"/><text x="' + u[0].toFixed(1) + '" y="' + (u[1] + 4.5).toFixed(1) + '" class="tp-mn">' + k + '</text>';
      [[15, 6, 'start'], [-15, 6, 'end'], [0, -17, 'middle'], [0, 29, 'middle']].some(function (o) {
        var x = u[0] + o[0], y = u[1] + o[1], l = o[2] === 'start' ? x : o[2] === 'end' ? x - w : x - w / 2, b = [l, y - 16, l + w, y + 5];
        if (b[0] < 4 || b[2] > W - 4 || b[1] < 4 || b[3] > H - 4 || used.some(function (z) { return b[0] < z[2] && b[2] > z[0] && b[1] < z[3] && b[3] > z[1]; })) return false;
        used.push(b); labs += '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + o[2] + '" class="tp-ml">' + esc(nm) + '</text>'; return true;
      });
    });
    return '<figure class="tp-map"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(names.join(', ')) + ' 순서로 들르는 지도"><path d="' + d + '" class="tp-land"/><polyline points="' + line + '" class="tp-line"/>' + marks + labs + '</svg><figcaption>들르는 순서대로 항구를 이은 지도예요</figcaption></figure>';
  }
  // ── 가격 추이: 같은 판매처·같은 조건, 확인한 날이 3일 이상일 때만 ──
  function trend(r, h) {
    var x = best(r); if (!h || h.d < 3 || !x) return '';
    var p = h.p, T = function (s) { return Date.parse(s + 'T00:00:00Z') / 864e5; }, t0 = T(p[0][0]), t1 = Math.max(T(h.l), t0 + 1);
    var v = p.map(function (a) { return a[1]; }), lo = Math.min.apply(0, v), hi = Math.max.apply(0, v), now = v[v.length - 1], first = v[0], won = x.cur === 'KRW' ? 1 : x.cur === 'USD' ? FX : 0;
    var mv = C.shift(first, now, won), wide = Math.max(hi - lo, hi * .1), mid = (hi + lo) / 2, flat = lo === hi;      // 세로 폭은 적어도 요금의 10%: 작은 움직임이 폭락처럼 보이지 않게
    var W = 640, H = 200, X = function (t) { return 14 + (t - t0) / (t1 - t0) * (W - 28); }, Y = function (a) { return H / 2 - (a - mid) / wide * (H - 80); };
    var d = '', y = 0; p.forEach(function (a, i) { var px = X(T(a[0])); y = Y(a[1]); d += i ? 'H' + px.toFixed(1) + 'V' + y.toFixed(1) : 'M' + px.toFixed(1) + ' ' + y.toFixed(1); }); d += 'H' + X(t1).toFixed(1);
    var diff = first - now, say = [C.kday(p[0][0]) + '부터 지켜봤어요', mv ? big(Math.abs(diff), x.cur) + (mv > 0 ? ' 내렸어요' : ' 올랐어요') : Math.abs(diff) < 1 ? '같은 요금이에요' : '거의 같은 요금이에요'];
    var over = C.shift(now, lo, won) > 0 ? '가장 쌌을 때보다 ' + own(now - lo, x.cur) + ' 비싸요' : '';
    return '<p class="tp-tr-w' + (mv > 0 ? ' is-down' : '') + '"><b><span>' + say[0] + '</span><span>' + say[1] + '</span></b>' + (over ? '<small>' + over + '</small> ' : '') + '<small>' + esc(x.n) + ' 1인 요금 · ' + h.d + '일 확인</small></p>' +
      '<svg class="tp-tr" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(say.join(' · ')) + '"><path d="' + d + '"/><circle cx="' + X(t1).toFixed(1) + '" cy="' + y.toFixed(1) + '" r="6"/></svg>' +
      '<p class="tp-tr-x"><span>' + C.kday(p[0][0]) + '<b>' + own(first, x.cur) + '</b></span>' + (flat ? '' : '<span>가장 쌌을 때<b>' + own(lo, x.cur) + '</b></span>') + '<span>' + C.kday(h.l) + '<b>' + own(now, x.cur) + '</b></span></p>';
  }
  function rows(xs, cur, ship) {
    return '<ul class="rs-list tp-rows">' + xs.map(function (r) {
      var d = day(r.date), b = best(r);
      return '<li' + (r.id === cur ? ' class="is-pin"' : '') + '><a href="/find/trip?id=' + r.id + (pax !== 2 ? '&pax=' + pax : '') + '"><span class="rs-d"><b>' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + '</b><small>' + d.getUTCFullYear() + '</small></span><span class="rs-m"><b>' + (ship ? esc(r.ship) : esc(r.port) + ' 출발 · ' + C.ntH(r)) + '</b><small>' + (ship ? esc(r.port) + ' 출발 · ' + C.ntH(r) + ' · ' : '') + esc((r.route || []).slice(1, -1).slice(0, 3).join(', ') || (r.rx ? '' : r.region)) + '</small></span><span class="rs-p"><b>' + (b ? big(b.amt, b.cur, b.krw) : big(r.fares[0].amt, 'USD')) + '</b><small>1인' + (b && small(b.amt, b.cur, b.krw) ? ' · ' + small(b.amt, b.cur, b.krw) : '') + '</small>' + (C.cdOf(b) || taxNow(r) === '세금 별도' ? '<small class="cd">' + (C.cdOf(b) || '세금 별도') + '</small>' : '') + '</span>' + chev() + '</a></li>';
    }).join('') + '</ul>';
  }
  function wayKey(r) { return [r.pn || '', r.ship, r.port, C.nt(r), (r.route || []).join('>')].join('|'); }
  function priceKrw(r) { var b = best(r); return b ? krwOf(b.amt, b.cur, b.krw) : r.fares[0].amt * FX; }
  // 같은 배·같은 길·같은 박수의 다른 날짜와 요금: 이 일정과 가까운 날짜 6개
  function sameWay(r) {
    var t = Date.parse(r.date), k = wayKey(r), all = data.rows.filter(function (x) { return x.date >= C.today && x.id !== r.id && wayKey(x) === k; });
    var xs = all.slice().sort(function (a, b) { return Math.abs(Date.parse(a.date) - t) - Math.abs(Date.parse(b.date) - t); }).slice(0, 6).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    return xs.length ? rows(xs) + '<a class="ep-btn ghost tp-all" href="/find?ship=' + encodeURIComponent(r.ship) + '&sort=date"><span class="ep-btn-t">' + esc(r.ship) + ' 모든 날짜</span></a>' : '';
  }
  // 요금에 든 것·따로 내는 것: 자료에 적힌 것만
  function guide(h) { return h && data.gd ? h + '<a class="tp-gd" href="' + esc(data.gd) + '">요금에 드는 것, 따로 내는 것 보기' + chev() + '</a>' : h; }
  function incl(r) {
    var b = best(r), f = r.fares[0], a = ((b && b.inc) || []).map(function (k) { return INCN[k]; }).filter(Boolean), out = [];
    if (a.indexOf('세금') < 0) { if (f.tax === true) a.push('세금'); else if (r.xf) { out.push(r.xf.text.replace(/\s*별도$/, '').split('·').join(' · ')); r.xf.items.forEach(function (x) { out.push(x[0] + ' ' + (x[2] === 'KRW' ? C.won(x[1]) : x[2] === 'JPY' ? x[1].toLocaleString('ko-KR') + '엔' : own(x[1], x[2]))); }); } else if (f.tax === false) out.push('세금'); }
    if (r.tip && a.indexOf('팁') < 0) out.push('팁 1박 약 ' + C.krw(r.tip));
    return a.length || out.length ? '<ul class="tp-inc">' + (a.length ? '<li><b>요금에 들어 있어요</b><span>' + a.map(esc).join(' · ') + '</span></li>' : '') + (out.length ? '<li><b>따로 내요</b><span>' + out.map(esc).join(r.xf ? '<br>' : ' · ') + '</span></li>' : '') + '</ul>' : '';
  }
  // 비슷한 일정: 같은 지역, 앞뒤 45일, 박수 차이 3박 안. 배마다 하나
  function similar(r) {
    if (r.rx) return '';
    var t = Date.parse(r.date), seen = {}, xs = data.rows.filter(function (x) { return x.date >= C.today && x.region === r.region && !x.rx && !x.hd && x.ship !== r.ship && Math.abs(Date.parse(x.date) - t) <= 45 * 864e5 && Math.abs(x.nights - r.nights) <= 3; });
    xs.sort(function (a, b) { return (b.port === r.port) - (a.port === r.port) || priceKrw(a) - priceKrw(b); });
    xs = xs.filter(function (x) { return !seen[x.ship] && (seen[x.ship] = 1); }).slice(0, 4);
    return xs.length ? rows(xs, '', 1) + '<a class="ep-btn ghost tp-all" href="/find?region=' + encodeURIComponent(r.region) + '&month=' + r.date.slice(0, 7) + '"><span class="ep-btn-t">비슷한 크루즈 찾기</span></a>' : '';
  }
  function taxNow(r) { var b = best(r); return C.tax(b) || (!b || b.cur === 'USD' ? (r.fares[0].tax === true ? '세금 포함' : r.fares[0].tax === false ? '세금 별도' : '') : ''); }
  // 비행기: 한국에서 타고 한국으로 돌아오면 필요 없고, 한국에서 타서 외국에서 내리면 돌아올 때만
  function air(r) { var b = best(r); if (b && (b.inc || []).indexOf('flight') > -1) return ''; return !r.korea ? '비행기 값 별도' : r.end && r.end !== r.port ? '돌아오는 비행기 값 별도' : ''; }
  function setPrice(r) {
    var b = best(r), n = box.querySelector('[data-tp-total]'); if (!n) return;
    var one = b ? b.amt : r.fares[0].amt, cur = b ? b.cur : 'USD';
    // 여러 명이 채우는 방 요금에 사람 수를 곱하지 않고, 그 사람 수가 쓰는 방 가운데 가장 싼 방으로 합계를 낸다
    var room = b && b.on > 2 ? C.roomFor(r, pax) : null;
    if (b && b.on > 2) n.innerHTML = room ? '<small>' + esc(room.cabin_ko + ' ' + room.on) + '인실 ' + C.man(room.won) + '원 × ' + pax + '명</small><b>' + C.man(room.won * pax) + '원</b><small>' + (room.nt ? '세금 별도' : '') + '</small>' : '';
    else n.innerHTML = '<small>1인 요금 × ' + pax + '명</small><b>' + big(one * pax, cur, b && b.krw ? b.krw * pax : 0) + '</b><small>' + [small(one * pax, cur, b && b.krw), taxNow(r) === '세금 별도' ? '세금 별도' : ''].filter(Boolean).join(' · ') + '</small>';
    // 1인 요금에 사람 수를 곱한 합계라서, 다르게 나올 수 있는 때만 기준을 적는다. 방 조건을 모르는 요금에는 1명 안내를 붙이지 않는다
    var q = box.querySelector('[data-tp-calc]'), two = b && b.on ? b.on === 2 : r.fares[0].occ === '2인 1실';
    q.textContent = pax > 2 ? '모두 어른 요금으로 계산했어요' : pax === 1 && two ? '2인 1실 요금이라 혼자 쓰면 더 낼 수 있어요' : ''; q.hidden = !q.textContent;
    box.querySelectorAll('[data-pax]').forEach(function (x) { x.setAttribute('aria-pressed', +x.dataset.pax === pax ? 'true' : 'false'); });
    var u = new URL(location.href); if (pax === 2) u.searchParams.delete('pax'); else u.searchParams.set('pax', pax); history.replaceState(history.state, '', u.pathname + u.search);
  }
  function share(r, btn) {
    var u = location.origin + '/find/trip?id=' + r.id + '&src=share', t = r.ship + ' ' + (r.port ? r.port + ' 출발 ' : '') + C.nt(r) + ', ' + md(day(r.date)), say = btn.querySelector('span');
    var done = function (m) { say.textContent = m; setTimeout(function () { say.textContent = '공유'; }, 2200); };
    var copy = function () { return navigator.clipboard.writeText(u).then(function () { done('주소 복사됨'); }, function () { window.prompt('주소를 길게 눌러 복사하세요', u); }); };
    if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: t, text: t, url: u }).catch(function (e) { if (e.name !== 'AbortError') copy(); }); else copy();
  }
  function draw(r, hist, geo, land) {
    var hasRoom = best(r) && best(r).on > 2, paxs = [1, 2, 3, 4].filter(function (n) { return !hasRoom || C.roomFor(r, n); });
    if (hasRoom && paxs.length && paxs.indexOf(pax) < 0) pax = paxs[0];
    var b = best(r), a = day(r.date), z = !r.ct ? day(r.date, r.nights) : r.ca ? day(r.ca) : null, one = b ? b.amt : r.fares[0].amt, cur = b ? b.cur : 'USD';
    document.title = r.ship + ' ' + r.port + ' 출발 ' + C.nt(r) + ', ' + md(a) + ' — 크루즈알리미';
    var go = b && b.u && data.sellerLinks !== false ? C.adNote([b]) + '<a class="ep-btn tp-cta" href="' + esc(b.u) + '" target="_blank"' + C.rel(b) + C.sold(b.n) + '><span class="ep-btn-t">' + esc(b.n) + '에서 보기</span></a><p class="tp-by">예약과 결제는 ' + esc(b.n) + '에서 해요</p>' : '';
    var m = map(r, geo, land), rt = route(r);
    box.innerHTML = '<nav class="tp-nav"><a href="/find" data-tp-back>' + '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>크루즈 찾기</a><span class="tp-acts">' + C.cmp(r) + C.heart(r, 1) + '<button type="button" data-tp-share><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4 M8 7.5 12 3.5l4 4 M5 12v8h14v-8"/></svg><span aria-live="polite">공유</span></button></span></nav>' +
      '<div class="tp-top"><div class="tp-info"><h1>' + esc(r.ship) + '</h1><p class="tp-line1">' + esc(C.way(r)) + ' · ' + C.ntH(r) + ' · ' + esc(r.line) + '</p>' + (r.pn ? '<p class="tp-line1">' + esc(r.pn) + (r.tm && r.tm[0] && r.tm[1] ? ' · ' + esc(r.tm[0]) + ' 출발, ' + esc(r.tm[1]) + ' 도착' : '') + '</p>' : '') + '<p class="tp-dates"><b>' + ymd(a) + (z ? '</b><i aria-hidden="true"></i><b>' + (a.getUTCFullYear() === z.getUTCFullYear() ? md(z) : ymd(z)) : '') + '</b></p>' + (r.ct ? '<p class="tp-line1 tp-dn">' + (z ? '배를 타고 내리는 날이에요' : '배가 떠나는 날이에요') + '</p>' : '') + (r.sd ? '<p class="tp-line1">항구에 서지 않고 바다에서 보내는 날 ' + r.sd + '일</p>' : '') +
      (r.photo ? '<figure class="tp-ph"><img src="' + esc(C.big(r.photo)) + '" alt="' + esc(r.ship) + '" width="960" height="640" decoding="async">' + (r.pc ? '<figcaption>' + esc(r.pc) + '</figcaption>' : '') + '</figure>' : '') + '</div>' +
      '<div class="tp-buy"><p class="tp-price"><small>1인' + (b && b.on > 2 ? ' · ' + esc((b.rm + ' ' + b.on + '인실').trim()) : '') + (taxNow(r) ? ' · ' + taxNow(r) : '') + '</small><b>' + big(one, cur, b && b.krw) + ((b ? b.from : r.fares[0].from) ? '<i>~</i>' : '') + '</b><small>' + [small(one, cur, b && b.krw), r.ct ? '' : '1박 ' + big(one / (r.nights || 1), cur, b && b.krw ? b.krw / (r.nights || 1) : 0), b ? b.n : '', b && b.at ? C.kday(b.at) + ' 확인' : ''].filter(Boolean).map(esc).join(' · ') + '</small>' + (air(r) ? '<small class="tp-air">' + air(r) + '</small>' : '') + '</p>' +
      '<div class="tp-pax" role="group" aria-label="인원">' + paxs.map(function (n) { return '<button type="button" data-pax="' + n + '">' + n + '명</button>'; }).join('') + '</div><p class="tp-total" data-tp-total aria-live="polite"></p><p class="tp-by tp-calc" data-tp-calc hidden></p>' + go +
      (r.url && !/^https?:/.test(r.url) ? '<a class="ep-btn ghost" href="' + esc(r.url) + '"><span class="ep-btn-t">이 일정 정리 보기</span></a>' : '') + '</div></div>' +
      '<div class="tp-cols">' + sec('같은 길 다른 날짜와 요금', sameWay(r), 'tp-wide') + sec('판매처 ' + r.sel.length + '곳 비교', r.sel.length > 1 ? sellers(r) : '') + sec('들르는 곳', m && rt ? '<div class="tp-way">' + m + rt + '</div>' : rt, 'tp-wide') + sec('방별 1인 요금', cabins(r)) + sec('요금에 든 것', guide(incl(r))) + sec('가격 추이', trend(r, hist[r.id])) + sec('비슷한 일정', similar(r), 'tp-wide') + '</div>';
    setPrice(r);
    box.querySelectorAll('[data-pax]').forEach(function (x) { x.addEventListener('click', function () { pax = +x.dataset.pax; setPrice(r); }); });
    box.querySelector('[data-tp-share]').addEventListener('click', function (e) { share(r, e.currentTarget); });
    var bk = box.querySelector('[data-tp-back]'); if (/^\/find\/?(\?|$)/.test(document.referrer.replace(location.origin, '')) && history.length > 1) bk.addEventListener('click', function (e) { e.preventDefault(); history.back(); });
  }
  function gone() {
    var xs = data.rows.filter(function (r) { return r.date >= C.today; }).sort(function (a, b) { return (a.hd || 0) - (b.hd || 0) || a.lo - b.lo; }), seen = {};
    xs = xs.filter(function (r) { return !seen[r.ship] && (seen[r.ship] = 1); }).slice(0, 6);
    box.innerHTML = '<div class="tp-gone"><h1>판매가 끝난 일정이에요</h1><p>지금 살 수 있는 크루즈 중 가장 싼 배부터 보여 드려요.</p></div>' + rows(xs, '', 1) + '<a class="ep-btn tp-all" href="/find"><span class="ep-btn-t">크루즈 찾기</span></a>';
  }
  Promise.all([C.load(), get('/find/hist.json').catch(function () { return {}; }), get('/find/geo.json').catch(function () { return {}; }), get('/assets/land.json').catch(function () { return []; })]).then(function (a) {
    data = C.unpack(a[0]); C.know(data.rows); FX = (data.fx && data.fx.usd) || 0;
    var r = data.rows.filter(function (x) { return x.id === id; })[0];
    if (r && r.date >= C.today) draw(r, a[1], a[2], a[3]); else gone();
  }).catch(function () { box.innerHTML = C.failed('h1'); });
})();
