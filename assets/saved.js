/* 찜한 크루즈(/find/saved)와 나란히 비교(/find/compare?ids=a,b,c), 2026-12-23. 찜은 이 기기 저장(localStorage)에만 있다. */
(function () {
  var root = document.querySelector('[data-sv]'), C = window.CF; if (!root || !C) return;
  var box = root.querySelector('.container'), mode = root.dataset.sv, esc = C.esc, WEEK = '일월화수목금토', data, byId = {};
  function own(a, cur) { return cur === 'KRW' ? C.won(a) : cur === 'USD' ? '$' + Math.ceil(a).toLocaleString('en-US') : cur + ' ' + Math.ceil(a).toLocaleString('en-US'); }
  // 큰 글자는 원화, 원래 달러는 작게
  function big(b, r) { return b ? (b.cur === 'KRW' ? C.man(b.amt) + '원' : b.krw ? '약 ' + C.man(b.krw) + '원' : own(b.amt, b.cur)) : C.krw(r.fares[0].amt); }
  function cd(b) { var c = C.cdOf(b) || (C.tax(b) === '세금 별도' ? '세금 별도' : ''); return c ? '<small class="cd">' + esc(c) + '</small>' : ''; }
  function when(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + (n || 0)); return d.getUTCFullYear() + '.' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + ' ' + WEEK[d.getUTCDay()]; }
  function alive(r) { return r && r.date >= C.today; }
  function empty(h, p) { box.innerHTML = '<div class="tp-gone"><h1>' + h + '</h1><p>' + p + '</p></div><a class="ep-btn tp-all" href="/find"><span class="ep-btn-t">크루즈 찾기</span></a>'; }
  // 저장한 뒤 달라진 금액: 저장할 때와 같은 돈(통화)끼리 견준다. 3%와 1만원을 모두 넘게 움직였을 때만 내림·오름이라고 한다(가격 추이와 같은 기준)
  function moved(k, r) {
    var b = C.best(r); if (!b || k.amt == null) return '';
    var same = b.cur === k.cur, a0 = same ? k.amt : k.krw, a1 = same ? b.amt : b.krw; if (!a0 || !a1) return '';
    var df = a0 - a1, cur = same ? b.cur : 'KRW'; if (!C.shift(a0, a1, cur === 'KRW' ? 1 : b.krw / b.amt)) return '<span class="sv-mv">저장한 ' + C.kday(k.at) + ' 요금과 거의 같아요</span>';
    return '<span class="sv-mv ' + (df > 0 ? 'is-down' : 'is-up') + '">저장한 뒤 ' + own(Math.abs(df), cur) + (df > 0 ? ' 내림' : ' 오름') + '</span>';
  }
  function saved() {
    var k = C.keep(), ids = Object.keys(k).sort(function (a, b) { return k[a].date < k[b].date ? -1 : 1; });
    if (!ids.length) { empty('찜한 크루즈', '마음에 드는 일정의 하트를 누르면 여기에 모이고, 저장한 뒤 요금이 얼마나 달라졌는지 보여 드려요.'); return; }
    box.innerHTML = '<div class="sv-h"><h1>찜한 크루즈</h1><p>찜은 이 휴대폰에만 저장돼요. 오래 안 오면 브라우저가 지울 수 있어요.</p><p>두세 개를 골라 나란히 비교할 수 있어요.</p></div><ul class="sv-list">' + ids.map(function (id) {
      var r = byId[id], s = k[id], b = r && C.best(r);
      if (!alive(r)) return '<li class="is-gone"><span class="sv-a"><span class="sv-m"><b>' + esc(s.ship) + '</b><small>' + when(s.date) + ' · ' + esc(s.port) + ' 출발 · ' + esc(s.nt || s.nights + '박') + '</small><span class="sv-mv">판매가 끝났어요</span></span></span><span class="sv-act"><button type="button" class="cmpb" data-drop="' + esc(id) + '">지우기</button></span></li>';
      return '<li><a class="sv-a" href="/find/trip?id=' + id + '">' + (r.photo ? '<img src="' + esc(r.photo) + '" alt="" width="480" height="320" loading="lazy" decoding="async">' : '') +
        '<span class="sv-m"><b>' + esc(r.ship) + '</b><small>' + when(r.date) + ' · ' + esc(r.port) + ' 출발 · ' + C.ntH(r) + '</small>' + moved(s, r) + '</span>' +
        '<span class="sv-p"><b>' + big(b, r) + '</b><small>1인' + (b && b.cur !== 'KRW' ? ' · ' + own(b.amt, b.cur) : '') + (b ? ' · ' + esc(b.n) : '') + '</small>' + cd(b) + '</span></a><span class="sv-act">' + C.cmp(r) + C.heart(r) + '</span></li>';
    }).join('') + '</ul>';
  }
  function compare() {
    var ids = (new URLSearchParams(location.search).get('ids') || '').split(',').filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 3), rs = ids.map(function (i) { return byId[i]; }).filter(alive);
    if (rs.length < 2) { empty('크루즈 나란히 비교', ids.length > 1 ? '판매가 끝난 일정이 있어 비교할 일정이 모자라요. 크루즈 찾기에서 다른 일정을 담아 주세요.' : '크루즈 찾기에서 두세 개를 ‘비교하기’로 담으면 나란히 볼 수 있어요.'); return; }
    var B = rs.map(C.best), FX = (data.fx && data.fx.usd) || 0;
    var krw = rs.map(function (r, i) { return B[i] ? B[i].krw : r.fares[0].amt * FX; }), night = rs.map(function (r, i) { return krw[i] / (r.nights || 1); });
    var tours = rs.filter(function (r) { return r.ct; }).length, mixed = tours && tours < rs.length;      // 육지 관광 값이 든 상품과 배만 타는 일정은 어느 쪽이 싸다고 하지 않는다
    var fair = !mixed && B.every(function (b) { return C.cdOf(b) === C.cdOf(B[0]) && C.tax(b) && C.tax(b) === C.tax(B[0]); });      // 방이나 세금 조건이 다르거나 자료에 없으면 어느 쪽이 싸다고 칠하지 않는다
    var stops = rs.map(function (r) { return (r.route || []).slice(1, -1).filter(function (p, i, a) { return p !== r.port && p !== r.end && a.indexOf(p) === i; }); });
    function least(a) { var m = Math.min.apply(0, a), n = a.filter(function (x) { return x === m; }).length; return a.map(function (v) { return v === m && n === 1; }); }
    function most(a) { return least(a.map(function (v) { return -v; })); }
    var all = {}; stops.forEach(function (s) { s.forEach(function (p) { all[p] = (all[p] || 0) + 1; }); });
    function row(h, cells, win) { return '<tr><th scope="row" colspan="' + rs.length + '">' + h + '</th></tr><tr>' + cells.map(function (c, i) { return '<td' + (win && win[i] ? ' class="is-win"' : '') + '>' + c + '</td>'; }).join('') + '</tr>'; }
    var incN = { flight: '항공', hotel: '숙박', tip: '팁', guide: '가이드', tax: '세금', tour: '기항지 관광', visa: '비자', insurance: '보험' };
    var incs = B.map(function (b) { return b ? (b.inc || []).map(function (x) { return incN[x]; }).filter(Boolean).join(', ') : ''; });
    box.innerHTML = '<div class="sv-h"><h1>크루즈 나란히 비교</h1></div><table class="cmp cmp-' + rs.length + '"><thead><tr>' + rs.map(function (r) { return '<th scope="col">' + (r.photo ? '<img src="' + esc(r.photo) + '" alt="" width="480" height="320" decoding="async">' : '') + '<b>' + esc(r.ship) + '</b><small>' + esc(r.line) + '</small></th>'; }).join('') + '</tr></thead><tbody>' +
      row('1인 요금', rs.map(function (r, i) { return '<b class="cmp-p">' + big(B[i], r) + '</b>' + (B[i] && B[i].cur !== 'KRW' ? '<small>' + own(B[i].amt, B[i].cur) + '</small>' : '') + cd(B[i]); }), fair && least(krw)) +
      (tours ? '' : row('1박 요금', night.map(function (v) { return '약 ' + C.man(v) + '원'; }), fair && least(night))) +
      row('떠나는 날', rs.map(function (r) { return when(r.date); })) + (rs.every(function (r) { return !r.ct || r.ca; }) ? row(tours ? '배에서 내리는 날' : '돌아오는 날', rs.map(function (r) { return r.ct ? when(r.ca) : when(r.date, r.nights); })) : '') +
      row('박수', rs.map(function (r) { return C.nt(r).replace(' + ', ' +<br>'); })) + row('출발 항구', rs.map(function (r) { return esc(r.port); })) +
      (rs.every(function (r) { return r.end; }) ? row('내리는 곳', rs.map(function (r) { return r.end === r.port ? '출발 항구로 돌아옴' : esc(r.end); })) : '') +
      (stops.some(function (s) { return s.length; }) ? row('들르는 곳', stops.map(function (s) { return s.length ? '<b>' + s.length + '곳</b><ul>' + s.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' : ''; }), most(stops.map(function (s) { return s.length; }))) : '') +
      (incs.every(Boolean) ? row('요금에 포함', incs.map(esc)) : '') +
      row('판매처', rs.map(function (r, i) { var n = (r.sel || []).length; return B[i] ? esc(B[i].n) + (n > 1 ? '<small>모두 ' + n + '곳에서 판매</small>' : '') : esc(r.line); })) +
      '</tbody><tfoot><tr>' + rs.map(function (r) { return '<td><a class="ep-btn" href="/find/trip?id=' + r.id + '"><span class="ep-btn-t">자세히</span></a>' + C.heart(r, 1) + '</td>'; }).join('') + '</tr></tfoot></table>';
  }
  C.load().then(function (j) {
    data = C.unpack(j); C.know(data.rows); data.rows.forEach(function (r) { byId[r.id] = r; });
    (mode === 'saved' ? saved : compare)();
    if (mode === 'saved') {
      document.addEventListener('keep-change', saved);
      box.addEventListener('click', function (ev) { var b = ev.target.closest('[data-drop]'); if (!b) return; var k = C.keep(); delete k[b.dataset.drop]; C.keep(k); saved(); });
    }
  }).catch(function () { box.innerHTML = C.failed(); });
})();
