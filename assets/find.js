/* 크루즈 찾기 (2026-12-19): 검색 상자 → 모든 선택지 옆에 가격 → 하룻밤 요금 결과 카드.
   데이터는 빌드가 만든 /find/data.json 하나(사이트에 정리한 실제 일정만). 일정이 늘어도 이 파일은 그대로 쓴다. */
(function () {
  var list = document.querySelector('[data-fd-list]');
  if (!list) return;
  var WEEK = '월화수목금토일';
  var DIMS = ['port', 'region', 'month', 'nb', 'line', 'cabin', 'pb'];
  var LABEL = { port: '출발 항구', region: '가는 지역', nb: '박수', line: '선사', cabin: '방 종류', pb: '1인 요금' };
  var NB = [['short', '5박 이하', 0, 5], ['mid', '6~9박', 6, 9], ['long', '10박 이상', 10, 999]];
  var PB = [['p1', '$500 아래', 0, 499.99], ['p2', '$500~$999', 500, 999.99], ['p3', '$1,000~$1,999', 1000, 1999.99], ['p4', '$2,000 이상', 2000, 1e9]];
  var CABIN = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트', any: '가장 싼 방' };
  var SORTS = [['amt', '가장 싼'], ['night', '하룻밤 가장 싼'], ['date', '가장 빨리 출발'], ['korea', '한국 출발']];
  var PAGE = 20;
  var rows = [], data = {};
  var st = { korea: false, pax: 2, sort: 'amt', day: '', shown: PAGE };
  DIMS.forEach(function (k) { st[k] = []; });

  var q = new URLSearchParams(location.search);
  DIMS.forEach(function (k) { q.getAll(k).forEach(function (v) { if (v) st[k].push(v); }); });
  if (q.get('korea')) st.korea = true;
  if (q.get('pax')) st.pax = Math.max(1, Math.min(4, parseInt(q.get('pax'), 10) || 2));
  if (q.get('sort')) st.sort = q.get('sort');
  if (q.get('day')) st.day = q.get('day');

  function usd(a) { return '$' + Math.round(a).toLocaleString('en-US'); }
  function won(a, rate) {
    if (!rate) return '';
    var w = Math.round(a * rate / 1000) * 1000, man = Math.floor(w / 10000), cheon = Math.round((w % 10000) / 1000);
    return '약 ' + (man ? man + '만' : '') + (cheon ? ' ' + cheon + '천' : '') + ' 원';
  }
  function band(list, v) { for (var i = 0; i < list.length; i++) if (v >= list[i][2] && v <= list[i][3]) return list[i][0]; return ''; }
  function fare(r) {
    if (!st.cabin.length) return r.fares[0];
    for (var i = 0; i < r.fares.length; i++) if (st.cabin.indexOf(r.fares[i].cabin) > -1) return r.fares[i];
    return null;
  }
  function val(r, k) {
    if (k === 'month') return [r.date.slice(0, 7)];
    if (k === 'nb') return [band(NB, r.nights)];
    if (k === 'pb') { var f = fare(r); return f ? [band(PB, f.amt)] : []; }
    if (k === 'cabin') return r.fares.map(function (f) { return f.cabin; });
    return [r[k]];
  }
  function ok(r, skip) {
    if (st.korea && skip !== 'korea' && !r.korea) return false;
    if (st.day && skip !== 'month' && skip !== 'day' && r.date !== st.day) return false;
    if (st.cabin.length && skip !== 'cabin' && !fare(r)) return false;
    for (var i = 0; i < DIMS.length; i++) {
      var k = DIMS[i];
      if (k === skip || !st[k].length) continue;
      var vs = val(r, k), hit = false;
      for (var j = 0; j < vs.length; j++) if (st[k].indexOf(vs[j]) > -1) hit = true;
      if (!hit) return false;
    }
    return true;
  }
  function low(set, by) {
    var best = null;
    set.forEach(function (r) { var f = fare(r) || r.fares[0], v = by === 'night' ? f.amt / (r.nights || 1) : f.amt; if (best === null || v < best) best = v; });
    return best;
  }
  function el(tag, cls, html) { var x = document.createElement(tag); if (cls) x.className = cls; if (html != null) x.innerHTML = html; return x; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ── 필터 판(항목마다 "$X부터") ──
  var panel = document.getElementById('fd-filter');
  function options(k) {
    if (k === 'nb') return NB.map(function (x) { return [x[0], x[1]]; });
    if (k === 'pb') return PB.map(function (x) { return [x[0], x[1]]; });
    if (k === 'cabin') {
      var seen = {};
      rows.forEach(function (r) { r.fares.forEach(function (f) { seen[f.cabin] = 1; }); });
      return Object.keys(CABIN).filter(function (c) { return seen[c]; }).map(function (c) { return [c, CABIN[c]]; });
    }
    var vals = [];
    rows.forEach(function (r) { if (vals.indexOf(r[k]) < 0) vals.push(r[k]); });
    return vals.sort().map(function (v) { return [v, v]; });
  }
  function drawPanel() {
    var html = '<div class="fd-fh"><b>필터</b><button type="button" class="fd-reset" data-fd-reset>모두 지우기</button></div>';
    var kset = rows.filter(function (r) { return ok(r, 'korea'); });
    html += '<label class="fc fc-k"><input type="checkbox" data-k="korea"' + (st.korea ? ' checked' : '') + '><span>비행기 없이 한국에서 타기</span>' +
      (kset.some(function (r) { return r.korea; }) ? '<em>' + usd(low(kset.filter(function (r) { return r.korea; }))) + '부터</em>' : '') + '</label>';
    ['port', 'region', 'nb', 'line', 'cabin', 'pb'].forEach(function (k) {
      var opts = options(k);
      if (opts.length < 2 && !st[k].length) return;
      var base = rows.filter(function (r) { return ok(r, k); });
      html += '<fieldset><legend>' + LABEL[k] + '</legend>';
      opts.forEach(function (o) {
        var hit = base.filter(function (r) { return val(r, k).indexOf(o[0]) > -1; });
        var on = st[k].indexOf(o[0]) > -1;
        var price = k === 'cabin' ? (function () { var m = null; hit.forEach(function (r) { r.fares.forEach(function (f) { if (f.cabin === o[0] && (m === null || f.amt < m)) m = f.amt; }); }); return m; })() : low(hit);
        html += '<label class="fc' + (hit.length ? '' : ' is-off') + '"><input type="checkbox" data-k="' + k + '" value="' + esc(o[0]) + '"' + (on ? ' checked' : '') + (hit.length || on ? '' : ' disabled') + '>' +
          '<span>' + esc(o[1]) + '<small>' + hit.length + '개</small></span>' + (price !== null && hit.length ? '<em>' + usd(price) + '부터</em>' : '') + '</label>';
      });
      html += '</fieldset>';
    });
    html += '<button type="button" class="ep-btn fd-apply" data-fd-close><span class="ep-btn-t">결과 <b data-fd-count2></b> 보기</span></button>';
    panel.innerHTML = html;
  }
  panel.addEventListener('change', function (ev) {
    var c = ev.target; if (!c.dataset.k) return;
    if (c.dataset.k === 'korea') st.korea = c.checked;
    else { var a = st[c.dataset.k], i = a.indexOf(c.value); if (c.checked && i < 0) a.push(c.value); if (!c.checked && i > -1) a.splice(i, 1); }
    st.shown = PAGE; render();
  });

  // ── 정렬 탭(탭마다 가격) ──
  var sortBox = document.querySelector('.fd-sort');
  function drawSort(set) {
    var html = '';
    SORTS.forEach(function (s) {
      var sub = s[0] === 'korea' ? set.filter(function (r) { return r.korea; }) : set;
      if (s[0] === 'korea' && !sub.length && st.sort !== 'korea') return;
      var price = '';
      if (sub.length) {
        if (s[0] === 'night') price = usd(low(sub, 'night')) + '<small>/박</small>';
        else if (s[0] === 'date') { var first = sub.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0]; price = usd((fare(first) || first.fares[0]).amt); }
        else price = usd(low(sub));
      }
      html += '<button type="button" role="tab" aria-selected="' + (st.sort === s[0]) + '" data-sort="' + s[0] + '"><span>' + s[1] + '</span><b>' + (price || '—') + '</b></button>';
    });
    sortBox.innerHTML = html;
  }
  sortBox.addEventListener('click', function (ev) { var b = ev.target.closest('[data-sort]'); if (b) { st.sort = b.dataset.sort; st.shown = PAGE; render(); } });

  // ── 출발 달 카드 + 날짜 색 달력 ──
  function drawMonths() {
    var base = rows.filter(function (r) { return ok(r, 'month'); });
    var cards = document.querySelectorAll('.fd-months .mc'), lows = {}, best = null;
    cards.forEach(function (b) {
      var m = b.dataset.m, v = low(base.filter(function (r) { return r.date.slice(0, 7) === m; }));
      lows[m] = v; if (v !== null && (best === null || v < lows[best])) best = m;
    });
    cards.forEach(function (b) {
      var m = b.dataset.m, v = lows[m];
      b.querySelector('b').textContent = v === null ? '맞는 일정 없음' : usd(v) + '부터';
      b.disabled = v === null && st.month.indexOf(m) < 0;
      var tag = b.querySelector('em');
      if (m === best && cards.length > 1) { if (!tag) b.appendChild(el('em', '', '가장 싼 달')); } else if (tag) tag.remove();
      b.setAttribute('aria-pressed', st.month.indexOf(m) > -1 ? 'true' : 'false');
    });
    var cal = document.querySelector('[data-fd-cal]');
    var m = st.month.length === 1 ? st.month[0] : (st.day ? st.day.slice(0, 7) : '');
    if (!m) { cal.hidden = true; return; }
    var inMonth = base.filter(function (r) { return r.date.slice(0, 7) === m; });
    var prices = rows.map(function (r) { return r.fares[0].amt / (r.nights || 1); }).sort(function (a, b) { return a - b; });
    var t1 = prices[Math.floor(prices.length / 3)], t2 = prices[Math.floor(prices.length * 2 / 3)];
    var y = +m.slice(0, 4), mo = +m.slice(5, 7), first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
    var pad = (first.getDay() + 6) % 7, html = '<div class="cal-h"><b>' + y + '년 ' + mo + '월 출발일</b><span class="cal-key"><i class="lv1"></i>싸다<i class="lv2"></i>보통<i class="lv3"></i>비싸다 <small>하룻밤 요금 기준</small></span></div><div class="cal-g">';
    '월화수목금토일'.split('').forEach(function (w) { html += '<span class="cal-w">' + w + '</span>'; });
    for (var i = 0; i < pad; i++) html += '<span></span>';
    for (var dd = 1; dd <= days; dd++) {
      var ds = m + '-' + (dd < 10 ? '0' : '') + dd;
      var hit = inMonth.filter(function (r) { return r.date === ds; });
      if (!hit.length) { html += '<span class="cal-d">' + dd + '</span>'; continue; }
      var v = low(hit), pn = low(hit, 'night'), lv = pn <= t1 ? 'lv1' : pn <= t2 ? 'lv2' : 'lv3';
      html += '<button type="button" class="cal-d has ' + lv + '" data-day="' + ds + '" aria-pressed="' + (st.day === ds) + '"><span>' + dd + '</span><b>' + usd(v) + '</b></button>';
    }
    cal.innerHTML = html + '</div>' + (st.day ? '<button type="button" class="cal-all" data-day="">' + mo + '월 전체 보기</button>' : '');
    cal.hidden = false;
  }
  document.querySelector('.fd-months').addEventListener('click', function (ev) {
    var b = ev.target.closest('.mc'); if (!b) return;
    st.month = st.month.length === 1 && st.month[0] === b.dataset.m ? [] : [b.dataset.m]; st.day = ''; st.shown = PAGE; render();
  });
  document.querySelector('[data-fd-cal]').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-day]'); if (!b) return;
    st.day = b.dataset.day === st.day ? '' : b.dataset.day; st.shown = PAGE; render();
  });

  // ── 결과 카드 ──
  function card(r) {
    var f = fare(r) || r.fares[0], d = new Date(r.date + 'T00:00:00'), n = r.nights || 1;
    var night = f.amt / n, total = f.amt + (r.tip || 0) * n;
    var photo = r.photo ? '<span class="fd-ph"><img src="' + r.photo + '" alt="' + esc(r.ship) + '" width="480" height="320" loading="lazy" decoding="async"></span>'
      : '<span class="fd-ph fd-ph-none" aria-hidden="true"><svg viewBox="0 0 48 32" width="40" height="27"><path d="M6 20h36l-5 8H11z M12 20v-6h22v6 M17 14v-4h12v4 M22 10V6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg></span>';
    var route = r.route.map(esc).join('<span class="fd-ar" aria-hidden="true"> → </span>');
    var li = el('li', 'fd-row');
    li.innerHTML = '<a href="' + esc(r.url) + '"' + (r.out ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + photo +
      '<span class="fd-m"><b class="fd-ship">' + esc(r.ship) + '</b><small class="fd-line">' + esc(r.line) + '</small>' +
      '<span class="fd-when"><b>' + (d.getMonth() + 1) + '.' + d.getDate() + ' (' + WEEK[(d.getDay() + 6) % 7] + ')</b> ' + esc(r.port) + ' 출발 · ' + r.nights + '박</span>' +
      '<span class="fd-route">' + route + '</span>' +
      (r.sellers > 1 ? '<span class="fd-sel">판매처 ' + r.sellers + '곳 중 최저</span>' : '') + '</span>' +
      '<span class="fd-p"><span class="fd-pn"><b>' + usd(night) + '</b><small>하룻밤</small></span>' +
      '<span class="fd-pt">1인 ' + usd(f.amt) + (f.from ? '~' : '') + ' · ' + r.nights + '박' + (r.rate ? ' <small>' + won(f.amt, r.rate) + '</small>' : '') + '</span>' +
      (st.pax !== 1 ? '<span class="fd-pt">' + st.pax + '명 ' + usd(f.amt * st.pax) + '</span>' : '') +
      (r.tip ? '<span class="fd-pt">팁 포함 1인 약 ' + usd(total) + '</span>' : '') +
      '<span class="fd-cab">' + esc(f.cabin_ko || CABIN[f.cabin] || '') + ' · ' + esc(f.occ) + (f.tax ? ' · 세금 포함' : ' · 세금 별도') + '</span>' +
      '<span class="fd-go">' + (r.out ? '예약 페이지' : '자세히') + '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span></span></a>';
    return li;
  }
  function alertCard() {
    var li = el('li', 'fd-alert');
    li.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      '<p><b>요금이 내리면 알려 드릴까요?</b><span>마음에 드는 일정의 요금이 바뀌면 DM으로 알려 드려요</span></p>' +
      '<a class="ep-btn" href="' + esc(data.alert) + '" target="_blank" rel="noopener noreferrer"><span class="ep-btn-t">가격 알림 받기</span></a>';
    return li;
  }

  function sortRows(set) {
    var key = st.sort;
    if (key === 'korea') set = set.filter(function (r) { return r.korea; });
    return set.sort(function (a, b) {
      var fa = fare(a) || a.fares[0], fb = fare(b) || b.fares[0];
      if (key === 'date') return a.date < b.date ? -1 : a.date > b.date ? 1 : fa.amt - fb.amt;
      if (key === 'night') return fa.amt / (a.nights || 1) - fb.amt / (b.nights || 1);
      return fa.amt - fb.amt;
    });
  }

  function syncInputs() {
    document.querySelectorAll('select[data-fd]').forEach(function (s) { var v = st[s.dataset.fd]; s.value = v.length === 1 ? v[0] : ''; });
    document.querySelectorAll('[data-fd-pax]').forEach(function (s) { s.value = String(st.pax); });
    document.querySelectorAll('[data-fd-korea]').forEach(function (c) { c.checked = st.korea; });
  }

  function render() {
    var set = rows.filter(function (r) { return ok(r); });
    var sorted = sortRows(set.slice());
    list.innerHTML = '';
    sorted.slice(0, st.shown).forEach(function (r, i) {
      list.appendChild(card(r));
      if (i === 2 && data.alert) list.appendChild(alertCard());
    });
    document.querySelector('[data-fd-more]').hidden = sorted.length <= st.shown;
    document.querySelector('[data-fd-count]').textContent = sorted.length + '개 일정' + (sorted.length !== rows.length ? ' / 전체 ' + rows.length + '개' : '');
    var m = low(sorted);
    document.querySelector('[data-fd-min]').innerHTML = m !== null ? '· 가장 싼 ' + usd(m) + ' · 하룻밤 ' + usd(low(sorted, 'night')) + '부터' : '';
    document.querySelector('.fd-none').hidden = sorted.length > 0;
    drawSort(set); drawMonths(); drawPanel(); syncInputs();
    var c2 = document.querySelector('[data-fd-count2]'); if (c2) c2.textContent = sorted.length + '개';
    var n = DIMS.reduce(function (s, k) { return s + st[k].length; }, 0) + (st.korea ? 1 : 0) + (st.day ? 1 : 0);
    document.querySelector('[data-fd-n]').textContent = n ? n : '';
    var p = new URLSearchParams();
    DIMS.forEach(function (k) { st[k].forEach(function (v) { p.append(k, v); }); });
    if (st.korea) p.set('korea', '1');
    if (st.day) p.set('day', st.day);
    if (st.pax !== 2) p.set('pax', st.pax);
    if (st.sort !== 'amt') p.set('sort', st.sort);
    var s = p.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }

  document.querySelector('[data-fd-more]').addEventListener('click', function () { st.shown += PAGE; render(); });
  document.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-fd-reset]')) { DIMS.forEach(function (k) { st[k] = []; }); st.korea = false; st.day = ''; st.shown = PAGE; render(); }
  });
  document.querySelectorAll('form.sb').forEach(function (f) {
    function take() {
      f.querySelectorAll('select[data-fd]').forEach(function (s) { st[s.dataset.fd] = s.value ? [s.value] : []; });
      var pax = f.querySelector('[data-fd-pax]'); if (pax) st.pax = parseInt(pax.value, 10) || 2;
      var k = f.querySelector('[data-fd-korea]'); if (k) st.korea = k.checked;
      st.day = ''; st.shown = PAGE;
    }
    f.addEventListener('submit', function (ev) {
      ev.preventDefault(); take(); render();
      document.querySelector('.fd-dates').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    f.addEventListener('change', function () { take(); render(); });
  });

  // 휴대폰: 필터는 아래에서 올라오는 시트
  var scrim = document.querySelector('.fd-scrim'), opener = document.querySelector('[data-fd-open]');
  function openSheet() { panel.classList.add('is-open'); scrim.hidden = false; document.body.classList.add('fd-lock'); var x = panel.querySelector('input'); if (x) x.focus({ preventScroll: true }); }
  function closeSheet() { panel.classList.remove('is-open'); scrim.hidden = true; document.body.classList.remove('fd-lock'); if (opener) opener.focus({ preventScroll: true }); }
  opener.addEventListener('click', openSheet);
  document.addEventListener('click', function (ev) { if (ev.target.closest('[data-fd-close]')) closeSheet(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && panel.classList.contains('is-open')) closeSheet(); });

  fetch('/find/data.json').then(function (r) { return r.json(); }).then(function (j) {
    data = j; rows = j.rows || []; render();
  });
})();
