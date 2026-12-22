/* 크루즈 찾기 (2026-12-19): 검색 상자 → 모든 선택지 옆에 가격 → 하룻밤 요금 결과 카드.
   데이터는 빌드가 만든 /find/data.json 하나(사이트에 정리한 실제 일정만). 일정이 늘어도 이 파일은 그대로 쓴다. */
(function () {
  // ── 공통: 화면에 박힌 값 없이 /find/data.json 에서 매번 다시 계산한다(2026-12-19 대표 지시) ──
  var TODAY = (function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); })();
  var NBL = [['short', '5박 이하', 0, 5], ['mid', '6~9박', 6, 9], ['long', '10박 이상', 10, 999]];
  var CAB = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트' };
  var GROUPS = ['한국 출발', '일본 출발', '중국·대만·홍콩 출발', '동남아 출발', '미국·캐나다 출발', '유럽 출발', '그 밖의 출발'];
  function cond(f) { return f.tax === null || f.tax === undefined ? (f.occ || '') : (f.occ ? f.occ + ' · ' : '') + (f.tax ? '세금 포함' : '세금 별도'); }
  function old(c) { return c && (Date.now() - new Date(c + 'T00:00:00').getTime()) > 7 * 864e5; }
  function $usd(a) { return '$' + Math.round(a).toLocaleString('en-US'); }
  // 화면 큰 값은 원화(data.json 의 자동 환율). 환율이 없을 때만 달러.
  var FX = 0;
  function $man(v) { var m = v / 10000; return (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('ko-KR') + '만'; }
  function $krw(a) { return FX ? $man(a * FX) + '원' : $usd(a); }
  function $won(v) { return '₩' + (Math.round(v / 100) * 100).toLocaleString('ko-KR'); }
  function $esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function kday(s) { if (!s) return ''; var p = s.slice(0, 10).split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일'; }
  function minAmt(rs) { var m = null; rs.forEach(function (r) { if (m === null || r.fares[0].amt < m) m = r.fares[0].amt; }); return m; }
  function uniq(rs, f) { var o = []; rs.forEach(function (r) { var v = f(r); if (v && o.indexOf(v) < 0) o.push(v); }); return o; }
  function opt(v, lb, cur) { return '<option value="' + $esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + $esc(lb) + '</option>'; }
  function SHIP() { return '<svg viewBox="0 0 48 32" width="40" height="27"><path d="M6 20h36l-5 8H11z M12 20v-6h22v6 M17 14v-4h12v4 M22 10V6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>'; }

  // 박수 구간은 자료에서: 서로 다른 박수가 6개 이하면 하나씩, 많으면 일정 수 3분위로 세 구간. 예전 주소(short·mid·long)도 계속 받는다.
  function nbLabel(lo, hi) { return lo === hi ? lo + '박' : hi >= 999 ? lo + '박 이상' : lo <= 0 ? hi + '박 이하' : lo + '~' + hi + '박'; }
  function nbObj(key) {
    var m = /^n(\d+)-(\d+)$/.exec(key || ''), old = { short: [0, 5], mid: [6, 9], long: [10, 999] }[key];
    var r = m ? [+m[1], +m[2]] : old; return r ? [key, nbLabel(r[0], r[1]), r[0], r[1]] : null;
  }
  function nbBands(rs) {
    var ns = rs.map(function (r) { return r.nights || 0; }).sort(function (a, b) { return a - b; }), u = uniq(ns, function (n) { return String(n); }).map(Number);
    if (!ns.length) return [];
    if (u.length <= 6) return u.map(function (n) { return ['n' + n + '-' + n, n + '박', n, n]; });
    var q1 = ns[Math.floor(ns.length / 3)], q2 = ns[Math.floor(ns.length * 2 / 3)], lo = ns[0], hi = ns[ns.length - 1];
    if (q2 <= q1) q2 = q1 + 1;
    return [[lo, q1], [q1 + 1, q2], [q2 + 1, hi]].filter(function (b) { return b[0] <= b[1] && ns.some(function (n) { return n >= b[0] && n <= b[1]; }); })
      .map(function (b) { return ['n' + b[0] + '-' + b[1], nbLabel(b[0], b[1]), b[0], b[1]]; });
  }
  var ALL = [];
  // 휴대폰 검색: 출발 항구 → 출발 달 → 박수를 차례로 여는 창. 칸마다 원화 최저가·일정 수, 0개는 안 보임.
  function seqMatch(r, s) {
    if (s.port && r.port !== s.port) return false;
    if (s.month && r.date.slice(0, 7) !== s.month) return false;
    if (s.nb) { var b = nbObj(s.nb); if (b && (r.nights < b[2] || r.nights > b[3])) return false; }
    return true;
  }
  function openSeq(rs, cur, done) {
    var STEPS = [['port', '출발 항구', '어디서든'], ['month', '출발 달', '언제든'], ['nb', '박수', '몇 박이든']];
    var s = { port: cur.port || '', month: cur.month || '', nb: cur.nb || '' }, i = 0;
    var box = document.createElement('div'); box.className = 'seq'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    document.body.appendChild(box); document.body.classList.add('fd-lock');
    function close() { box.classList.remove('is-open'); document.body.classList.remove('fd-lock'); setTimeout(function () { box.remove(); }, 260); document.removeEventListener('keydown', key); }
    function key(ev) { if (ev.key === 'Escape') close(); }
    document.addEventListener('keydown', key);
    function opts(k) {
      var base = rs.filter(function (r) { var o = {}; for (var x in s) o[x] = x === k ? '' : s[x]; return seqMatch(r, o); });
      var keys;
      if (k === 'port') {
        var mid = median(rs), lo = {}; base.forEach(function (r) { if (lo[r.port] === undefined || r.fares[0].amt < lo[r.port]) lo[r.port] = r.fares[0].amt; });
        var kr = function (p) { return /부산|인천|제주|속초|포항|여수/.test(p) && lo[p] <= mid ? 0 : 1; };
        var cnt = {}; base.forEach(function (r) { cnt[r.port] = (cnt[r.port] || 0) + 1; });
        keys = Object.keys(cnt).sort(function (a, b) { return kr(a) - kr(b) || cnt[b] - cnt[a]; }).map(function (p) { return [p, p + ' 출발']; });
      } else if (k === 'month') keys = uniq(base, function (r) { return r.date.slice(0, 7); }).sort().map(function (m) { return [m, m.slice(0, 4) + '년 ' + (+m.slice(5)) + '월']; });
      else keys = nbBands(rs).map(function (b) { return [b[0], b[1]]; });
      var out = [['', STEPS[i][2], base]];
      keys.forEach(function (kk) { var o = {}; o[k] = kk[0]; var xs = base.filter(function (r) { return seqMatch(r, o); }); if (xs.length) out.push([kk[0], kk[1], xs]); });
      return out;
    }
    function draw() {
      var st0 = STEPS[i], list = opts(st0[0]), total = rs.filter(function (r) { return seqMatch(r, s); }).length;
      var best = null; list.slice(1).forEach(function (o) { var v = minAmt(o[2]); if (best === null || v < best[1]) best = [o[0], v]; });
      box.innerHTML = '<div class="seq-h"><button type="button" class="seq-x" data-seq="back" aria-label="' + (i ? '앞 단계' : '닫기') + '">' +
        (i ? '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          : '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>') +
        '</button><b>' + st0[1] + '</b><span class="seq-n">' + (i + 1) + '/' + STEPS.length + '</span></div>' +
        '<ul class="seq-l">' + list.map(function (o) {
          var on = s[st0[0]] === o[0];
          return '<li><button type="button" data-v="' + $esc(o[0]) + '" aria-pressed="' + on + '"' + (best && o[0] === best[0] && list.length > 2 ? ' class="is-low"' : '') + '><span>' + $esc(o[1]) + '<small>일정 ' + o[2].length + '개</small></span><em>' + $krw(minAmt(o[2])) + '부터</em></button></li>';
        }).join('') + '</ul>' +
        '<div class="seq-f"><button type="button" class="seq-go" data-seq="go">결과 ' + total + '개 보기</button></div>';
      var first = box.querySelector('[aria-pressed="true"]') || box.querySelector('.seq-l button'); if (first) first.focus({ preventScroll: true });
    }
    box.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.seq === 'back') { if (i) { i--; draw(); } else close(); return; }
      if (b.dataset.seq === 'go') { close(); done(s); return; }
      if (b.dataset.v !== undefined) { s[STEPS[i][0]] = b.dataset.v; if (i < STEPS.length - 1) { i++; draw(); } else { close(); done(s); } }
    });
    draw(); requestAnimationFrame(function () { box.classList.add('is-open'); });
  }
  function seqQuery(s) { var p = new URLSearchParams(); ['port', 'month', 'nb'].forEach(function (k) { if (s[k]) p.set(k, s[k]); }); return p.toString(); }
  var PHONE = matchMedia('(max-width: 759px)');

  function fillSearch(rs) {
    document.querySelectorAll('form.sb').forEach(function (f) {
      var sel = function (n) { return f.querySelector('select[name="' + n + '"]'); };
      var s, cur;
      if ((s = sel('port'))) {
        cur = s.value; var html = '<option value="">어디서든</option>';
        GROUPS.forEach(function (g) {
          var ps = uniq(rs.filter(function (r) { return r.group === g; }), function (r) { return r.port; });
          if (ps.length) html += '<optgroup label="' + g + '">' + ps.map(function (p) { return opt(p, p + ' · ' + $krw(minAmt(rs.filter(function (r) { return r.port === p; }))) + '부터', cur); }).join('') + '</optgroup>';
        });
        s.innerHTML = html;
      }
      if ((s = sel('region'))) {
        cur = s.value;
        var regs = uniq(rs, function (r) { return r.region; }).sort(function (a, b) { return minAmt(rs.filter(function (r) { return r.region === a; })) - minAmt(rs.filter(function (r) { return r.region === b; })); });
        s.innerHTML = '<option value="">어디든</option>' + regs.map(function (x) { return opt(x, x + ' · ' + $krw(minAmt(rs.filter(function (r) { return r.region === x; }))) + '부터', cur); }).join('');
      }
      if ((s = sel('month'))) {
        cur = s.value;
        s.innerHTML = '<option value="">언제든</option>' + uniq(rs, function (r) { return r.date.slice(0, 7); }).sort().map(function (m) { return opt(m, m.slice(0, 4) + '년 ' + (+m.slice(5)) + '월 · ' + $krw(minAmt(rs.filter(function (r) { return r.date.slice(0, 7) === m; }))) + '부터', cur); }).join('');
      }
      if ((s = sel('nb'))) {
        cur = s.value;
        s.innerHTML = '<option value="">몇 박이든</option>' + nbBands(rs).map(function (b) { return opt(b[0], b[1] + ' · ' + $krw(minAmt(rs.filter(function (r) { return r.nights >= b[2] && r.nights <= b[3]; }))) + '부터', cur); }).join('');
      }
      if ((s = sel('cabin'))) {
        cur = s.value;
        var have = {}; rs.forEach(function (r) { r.fares.forEach(function (x) { have[x.cabin] = 1; }); });
        s.innerHTML = '<option value="">방 아무거나</option>' + Object.keys(CAB).filter(function (k) { return have[k]; }).map(function (k) { return opt(k, CAB[k], cur); }).join('');
      }
      var k = f.querySelector('.sb-chk'); if (k) k.hidden = !rs.some(function (r) { return r.korea; });
    });
  }
  // 출발 달 = 가격 막대 띠. 달 목록·막대 높이·색·가장 싼 달 모두 data.json 에서 매번 계산(0개 달은 안 보임)
  function monthCards(rs, box, asButton) {
    var ms = uniq(rs, function (r) { return r.date.slice(0, 7); }).sort();
    box.innerHTML = ms.map(function (m) {
      var inner = '<span class="mc-y"></span><b></b><i class="mc-bar"></i><span class="mc-m">' + (+m.slice(5)) + '월</span><small></small>';
      return asButton ? '<button type="button" class="mc" data-m="' + m + '" aria-pressed="false">' + inner + '</button>' : '<a class="mc" data-m="' + m + '" href="/find?month=' + m + '">' + inner + '</a>';
    }).join('');
    paintBars(box, rs);
    barNav(box);
  }
  function paintBars(box, rs, keep) {
    var lows = {}, cnt = {}, vis = [];
    rs.forEach(function (r) { var m = r.date.slice(0, 7); cnt[m] = (cnt[m] || 0) + 1; var v = r.fares[0].amt; if (r._amt !== undefined) v = r._amt; if (lows[m] === undefined || v < lows[m]) lows[m] = v; });
    var cards = [].slice.call(box.querySelectorAll('.mc'));
    cards.forEach(function (b) { var m = b.dataset.m, on = keep && keep.indexOf(m) > -1; b.hidden = !cnt[m] && !on; if (!b.hidden) vis.push(b); });
    var vals = vis.map(function (b) { return lows[b.dataset.m]; }).filter(function (v) { return v !== undefined; }).sort(function (a, b) { return a - b; });
    var lo = vals[0], hi = vals[vals.length - 1], t1 = vals[Math.floor(vals.length / 3)], t2 = vals[Math.floor(vals.length * 2 / 3)], best = null, prevY = '';
    vis.forEach(function (b) {
      var m = b.dataset.m, v = lows[m], y = m.slice(0, 4);
      b.querySelector('.mc-y').textContent = y !== prevY ? y + '년' : ''; prevY = y;
      b.querySelector('b').textContent = v === undefined ? '' : $krw(v).replace('원', '');
      b.querySelector('small').textContent = '일정 ' + (cnt[m] || 0) + '개';
      var h = v === undefined || hi === lo ? 64 : Math.round(24 + (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) * 96);
      var bar = b.querySelector('.mc-bar'); bar.style.height = h + 'px';
      bar.className = 'mc-bar ' + (vals.length < 3 || v === undefined ? 'lv0' : v <= t1 ? 'lv1' : v <= t2 ? 'lv2' : 'lv3');
      b.setAttribute('aria-label', (+m.slice(5)) + '월 ' + (v === undefined ? '' : $krw(v) + '부터, ') + '일정 ' + (cnt[m] || 0) + '개');
      if (v !== undefined && (best === null || v < lows[best.dataset.m])) best = b;
    });
    cards.forEach(function (b) { b.classList.toggle('is-best', b === best && vis.length > 1); });
    if (box._nav) { box._nav(); requestAnimationFrame(box._nav); setTimeout(box._nav, 400); }
  }
  function barNav(box) {
    if (box._nav) return;
    var wrap = document.createElement('div'); wrap.className = 'mc-wrap';
    box.parentNode.insertBefore(wrap, box); wrap.appendChild(box);
    var prev = document.createElement('button'), next = document.createElement('button');
    prev.type = next.type = 'button'; prev.className = 'mc-nav mc-prev'; next.className = 'mc-nav mc-next';
    prev.setAttribute('aria-label', '앞 달'); next.setAttribute('aria-label', '뒤 달');
    prev.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    next.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    wrap.appendChild(prev); wrap.appendChild(next);
    box._nav = function () {
      var over = box.scrollWidth > box.clientWidth + 2;
      prev.hidden = !over || box.scrollLeft < 4; next.hidden = !over || box.scrollLeft + box.clientWidth > box.scrollWidth - 4;
    };
    prev.addEventListener('click', function () { box.scrollBy({ left: -box.clientWidth * .8, behavior: 'smooth' }); });
    next.addEventListener('click', function () { box.scrollBy({ left: box.clientWidth * .8, behavior: 'smooth' }); });
    box.addEventListener('scroll', box._nav, { passive: true });
    window.addEventListener('resize', box._nav);
    window.addEventListener('load', box._nav);
    box._nav(); requestAnimationFrame(box._nav); setTimeout(box._nav, 400);
  }
  // ── 어디든지(1-3): 달·예산·박수·여행 스타일을 고르면 지역 카드가 그 조건으로 다시 계산되고, 누르면 같은 조건으로 /find 가 열린다 ──
  var ANYQ = '';
  function anywhere(rs) {
    var fm = document.querySelector('[data-any]'), box = document.querySelector('[data-live-rc]'), mb = document.querySelector('[data-live-months]'), q = new URLSearchParams(location.search);
    var F = {}, sum = document.querySelector('[data-any-n]');
    fm.querySelectorAll('select').forEach(function (s) { F[s.name] = s; });
    var ms = uniq(rs, function (r) { return r.date.slice(0, 7); }).sort();
    F.month.insertAdjacentHTML('beforeend', ms.map(function (m) { return '<option value="' + m + '">' + m.slice(2, 4) + '년 ' + (+m.slice(5)) + '월</option>'; }).join(''));
    Object.keys(F).forEach(function (k) { if (q.get(k) && [].some.call(F[k].options, function (o) { return o.value === q.get(k); })) F[k].value = q.get(k); });
    if (q.get('style')) document.querySelectorAll('.st').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.style === q.get('style')); });
    var NB = { a: [1, 3], b: [4, 6], c: [7, 9], d: [10, 0] };
    function draw() {
      var on = document.querySelector('.st[aria-pressed="true"]'), sty = on ? on.dataset.style : '', n = NB[F.nights.value], u = new URLSearchParams(), v = new URLSearchParams();
      var xs = rs.filter(function (r) {
        return (!F.month.value || r.date.slice(0, 7) === F.month.value) && (!F.kmax.value || r.fares[0].amt * FX / 1e4 <= +F.kmax.value) &&
          (!n || (r.nights >= n[0] && (!n[1] || r.nights <= n[1]))) && (!sty || (sty === 'japan' ? (r.cty || []).indexOf('일본') > -1 : (r.styles || []).indexOf(sty) > -1));
      });
      if (F.month.value) u.set('month', F.month.value); if (F.kmax.value) u.set('kmax', F.kmax.value);
      if (n) { u.set('nmin', n[0]); if (n[1]) u.set('nmax', n[1]); }
      if (sty === 'noflight') u.set('korea', '1'); if (sty === 'japan') u.set('cty', '일본'); if (sty === 'cheapnight') u.set('sort', 'night');
      if (sty === 'short') u.set('nmax', Math.min(5, +(u.get('nmax') || 5))); if (sty === 'long') u.set('nmin', Math.max(10, +(u.get('nmin') || 10)));
      ANYQ = u.toString() ? '&' + u.toString() : '';
      Object.keys(F).forEach(function (k) { if (F[k].value) v.set(k, F[k].value); }); if (sty) v.set('style', sty);
      history.replaceState(history.state, '', location.pathname + (v.toString() ? '?' + v : ''));
      regionCards(xs, box);
      if (mb) monthCards(xs, mb, false);
      sum.textContent = xs.length ? '지역 ' + uniq(xs, function (r) { return r.region; }).length + '곳 · 출발일 ' + xs.length.toLocaleString('ko-KR') + '개 · ' + $krw(minAmt(xs)) + '부터' : '이 조건에 맞는 출발일이 없어요. 예산이나 박수를 넓혀 보세요.';
    }
    fm.addEventListener('change', draw);
    document.querySelectorAll('.st').forEach(function (b) { b.addEventListener('click', function () { var on = b.getAttribute('aria-pressed') !== 'true'; document.querySelectorAll('.st').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); b.setAttribute('aria-pressed', on); draw(); }); });
    draw();
  }
  function regionCards(rs, box) {
    var by = {}; rs.forEach(function (r) { (by[r.region] = by[r.region] || []).push(r); });
    var used = {}, regs = Object.keys(by).sort(function (a, b) { return (a === '그 밖의 지역') - (b === '그 밖의 지역') || minAmt(by[a]) - minAmt(by[b]); });
    box.innerHTML = regs.map(function (reg) {
      var xs = by[reg].slice().sort(function (a, b) { return a.fares[0].amt - b.fares[0].amt; });
      var shot = xs.filter(function (x) { return x.photo && !used[x.photo]; })[0] || xs.filter(function (x) { return x.photo; })[0];
      if (shot) used[shot.photo] = 1;
      var styles = []; xs.forEach(function (x) { (x.styles || []).forEach(function (s) { if (styles.indexOf(s) < 0) styles.push(s); }); });
      var ports = uniq(xs, function (x) { return x.port; }).sort().slice(0, 3).map($esc).join(', ');
      return '<li class="rc" data-styles="' + styles.join(' ') + '"><a href="/find?region=' + encodeURIComponent(reg) + ANYQ + '"><span class="rc-ph">' +
        (shot ? '<img src="' + shot.photo.replace('-s.webp', '.webp') + '" alt="" width="1200" height="800" loading="lazy" decoding="async"><small>' + $esc(shot.ps || shot.ship) + (shot.pc ? ' · ' + $esc(shot.pc) : '') + '</small>' : '<span class="rc-none" aria-hidden="true">' + SHIP() + '</span>') +
        '</span><span class="rc-t"><b>' + $esc(reg) + '</b><span>일정 ' + xs.length + '개 · ' + ports + ' 출발</span></span><span class="rc-p"><small>최저</small><b>' + $krw(xs[0].fares[0].amt) + '부터</b></span></a></li>';
    }).join('');
  }
  function ticket(rs, a) {
    var pick = rs.filter(function (r) { return r.korea; }).sort(function (x, y) { return x.date < y.date ? -1 : 1; })[0];
    var korea = !!pick;
    if (!pick) pick = rs.slice().sort(function (x, y) { return x.date < y.date ? -1 : 1; })[0];
    if (!pick) { a.hidden = true; return; }
    var f = pick.fares[0], d = pick.date.split('-');
    a.href = pick.url || '/find?port=' + encodeURIComponent(pick.port);
    a.innerHTML = '<span class="hh-t-k">' + (korea ? '한국에서 다음에 떠나는 배' : '다음에 떠나는 배') + '</span><span class="hh-t-ship">' + $esc(pick.ship) + '</span>' +
      '<span class="hh-t-row"><b>' + (+d[1]) + '.' + (+d[2]) + '</b><span>' + $esc(pick.port) + ' 출발 · ' + pick.nights + '박</span></span><span class="hh-t-cut" aria-hidden="true"></span>' +
      '<span class="hh-t-price"><span>' + $krw(f.amt) + (f.from ? '<i>부터</i>' : '') + '</span><small>' + ['1인', cond(f)].filter(Boolean).map($esc).join(' · ') + '</small></span>';
  }
  var IC = {
    cal: '<path d="M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4"/>',
    pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    flight: '<path d="M10.5 13.5 3 11l1.5-1.5 8 .5 4-4a1.8 1.8 0 0 1 2.5 2.5l-4 4 .5 8L14 22l-2.5-7.5z"/>',
    hotel: '<path d="M3 20V6 M3 14h18v6 M21 14v-2a3 3 0 0 0-3-3h-7v5 M7 11.5a1.5 1.5 0 1 0 0-.01"/>',
    tip: '<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5 M12 6.5v1.5 M12 16v1.5"/>',
    guide: '<circle cx="12" cy="7" r="3"/><path d="M5 21a7 7 0 0 1 14 0"/>',
    tax: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"/>',
    tour: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    visa: '<path d="M6 3h12v18H6z"/><circle cx="12" cy="10" r="3"/><path d="M9 16h6"/>',
    insurance: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6 M12 7.5v.01"/>',
    go: '<path d="M9 5l7 7-7 7"/>'
  };
  function ic(k, s) { return '<svg class="ic" viewBox="0 0 24 24" width="' + (s || 16) + '" height="' + (s || 16) + '" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (IC[k] || '') + '</svg>'; }

  // ── 한국 출발 패키지(원화, 2026-12-19 대표: 모든 여행사 비교). 달러 일정과 섞지 않는다 ──
  var PKW = '월화수목금토일';
  function man(v) { var m = Math.round(v / 10000); return m >= 1 ? m.toLocaleString('ko-KR') + '만' : Math.round(v).toLocaleString('ko-KR'); }
  var PKINC = { flight: '항공', hotel: '숙박', tip: '팁', guide: '인솔', tax: '세금', tour: '관광', visa: '비자', insurance: '보험' };
  function pkCards(list, box) {
    var ps = (list || []).filter(function (p) { return p.date >= TODAY && p.sel && p.sel.length; });
    var wrap = box.closest('[data-pk-wrap]');
    if (wrap) wrap.hidden = !ps.length;
    if (!ps.length) return;
    ps.sort(function (a, b) { return a.sel[0].krw - b.sel[0].krw || (a.date < b.date ? -1 : 1); });
    var byShip = {}, grp = [];
    ps.forEach(function (p) { if (!byShip[p.ship]) { byShip[p.ship] = []; grp.push(byShip[p.ship]); } byShip[p.ship].push(p); });
    var max = +(box.dataset.pk || 0), more = max && grp.length > max, seen = {};
    // 첫 화면처럼 몇 개만 보일 때는 출발 항구가 겹치지 않는 것부터(같은 항구는 뒤로). 안의 순서는 요금 순 그대로
    if (max) { var pseen = {}, firsts = [], rest = []; grp.forEach(function (g) { (pseen[g[0].port] ? rest : firsts).push(g); pseen[g[0].port] = 1; }); grp = firsts.concat(rest); }
    box.innerHTML = grp.slice(0, max || grp.length).map(function (g) {
      var p = g[0], b = p.sel[0], d = new Date(p.date + 'T00:00:00');
      var src = p.photo && !seen[p.photo] ? p.photo : ''; if (src) seen[src] = 1;
      var photo = src ? '<img src="' + src + '" alt="" width="480" height="320" loading="lazy" decoding="async">' : '';
      var dates = g.length > 1 ? '<details class="fd-opt fd-dt"><summary>출발일 ' + g.length + '개 · ' + man(b.krw) + '원부터</summary><ul>' + g.slice().sort(function (a, c) { return a.date < c.date ? -1 : 1; }).map(function (q) {
        var dq = new Date(q.date + 'T00:00:00'), x = q.sel[0];
        return '<li' + (q === p ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + (dq.getMonth() + 1) + '.' + dq.getDate() + ' ' + PKW[(dq.getDay() + 6) % 7] + '</b><span>' + $esc(x.n) + '</span></span>' +
          '<span class="fd-opt-p"><b>' + man(x.krw) + '원' + (x.from ? '~' : '') + '</b></span>' +
          (x.u ? '<a class="fd-opt-b" href="' + $esc(x.u) + '" target="_blank" rel="noopener noreferrer">선택</a>' : '') + '</li>';
      }).join('') + '</ul></details>' : '';
      var others = p.sel.length > 1 ? '<details class="fd-opt"><summary>여행사 ' + p.sel.length + '곳</summary><ul>' + p.sel.map(function (x, i) {
        return '<li' + (i === 0 ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + $esc(x.n) + '</b>' +
          (x.st && x.st !== '예약가능' ? '<em class="fd-opt-st">' + $esc(x.st) + '</em>' : '') +
          '<span class="fd-opt-i">' + x.inc.map(function (k) { return '<i title="' + (PKINC[k] || k) + '">' + ic(k, 14) + '<span>' + (PKINC[k] || k) + '</span></i>'; }).join('') + '</span></span>' +
          '<span class="fd-opt-p"><b>' + Math.round(x.krw).toLocaleString('ko-KR') + '원' + (x.from ? '~' : '') + '</b></span>' +
          (x.u ? '<a class="fd-opt-b" href="' + $esc(x.u) + '" target="_blank" rel="noopener noreferrer">선택</a>' : '') + '</li>';
      }).join('') + '</ul></details>' : '';
      return '<li class="fd-row pk-row' + (src ? '' : ' no-ph') + '"><a class="fd-card" href="' + $esc(b.u) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="fd-ph">' + photo + '<span class="fd-tag"><b>' + man(b.krw) + '</b><small>원' + (b.from ? '~' : '') + '</small><span>1인 · 패키지</span></span>' +
        (p.sel.length > 1 ? '<span class="fd-cnt">' + p.sel.length + '곳 비교</span>' : '') + '</span>' +
        (src && p.pc ? '<small class="fd-pc">' + $esc(p.pc) + '</small>' : '') +
        '<span class="fd-m"><b class="fd-ship">' + $esc(p.ship) + '</b>' +
        '<span class="fd-when">' + ic('cal', 14) + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + PKW[(d.getDay() + 6) % 7] + '<i></i>' + (p.nights ? ic('moon', 14) + p.nights + '박<i></i>' : '') + ic('pin', 14) + $esc(p.port) + '</span>' +
        '<span class="fd-by">' + $esc(b.n) + '</span></span>' +
        '<span class="fd-go">선택하기' + ic('go', 16) + '</span></a>' + dates + others + '</li>';
    }).join('');
    var mb = box.parentNode.querySelector('[data-pk-more]');
    if (mb) { mb.hidden = !more; mb.onclick = function () { box.dataset.pk = '0'; pkCards(list, box); }; }
  }
  // 메인 바로 찾기 칩(스카이스캐너 '어디든지'처럼 한 번에 결과로): 한국 출발 항구 → 가장 많은 지역 → 패키지
  function median(rs) { var v = rs.map(function (r) { return r.fares[0].amt; }).sort(function (a, b) { return a - b; }); return v.length ? v[Math.floor(v.length / 2)] : 0; }
  function quick(rs, pk, box) {
    // 2026-12-23 대표 "왜 부산만": 한국 항구를 하나씩 늘어놓지 않고 '한국 출발' 하나로, 그다음 일정이 많은 지역(일본 먼저)
    var out = [], kr = rs.filter(function (r) { return r.korea; });
    if (kr.length) out.push(['/find?korea=1', '한국 출발', $krw(minAmt(kr))]);
    var cnt = {}; rs.forEach(function (r) { if (r.region && r.region !== '그 밖의 지역') cnt[r.region] = (cnt[r.region] || 0) + 1; });
    Object.keys(cnt).sort(function (a, b) { return (b === '일본') - (a === '일본') || cnt[b] - cnt[a]; }).slice(0, 3).forEach(function (g) { out.push(['/find?region=' + encodeURIComponent(g), g, $krw(minAmt(rs.filter(function (r) { return r.region === g; })))]); });
    var ps = (pk || []).filter(function (p) { return p.date >= TODAY && p.sel && p.sel.length; });
    if (ps.length) out.push(['/find#pk', '패키지', man(Math.min.apply(null, ps.map(function (p) { return p.sel[0].krw; }))) + '원']);
    box.innerHTML = out.map(function (x) { return '<a href="' + x[0] + '">' + $esc(x[1]) + '<em>' + x[2] + '</em></a>'; }).join('');
    box.hidden = !out.length;
  }
  function hydrate(j, rs) {
    FX = (j.fx && j.fx.usd) || 0; ALL = rs;
    fillSearch(rs);
    document.querySelectorAll('[data-live-months]').forEach(function (b) { monthCards(rs, b, false); });
    if (document.querySelector('[data-any]')) anywhere(rs); else document.querySelectorAll('[data-live-rc]').forEach(function (b) { regionCards(rs, b); });
    document.querySelectorAll('[data-live-ticket]').forEach(function (a) { ticket(rs, a); });
    document.querySelectorAll('[data-pk]').forEach(function (b) { pkCards(j.pk, b); });
    document.querySelectorAll('[data-qk]').forEach(function (b) { quick(rs, j.pk, b); });
    document.querySelectorAll('[data-fd-updated]').forEach(function (p) { p.textContent = '마지막 갱신 ' + kday(j.built || j.checked) + (j.built && j.built.length > 10 ? ' ' + j.built.slice(11, 16) : '') + (function () { var cs = rs.map(function (r) { return r.checked; }).filter(Boolean).sort(); if (!cs.length) return j.checked ? ' · 요금 확인 ' + kday(j.checked) : ''; return ' · 요금 확인 ' + kday(cs[0]) + (cs[cs.length - 1] !== cs[0] ? '~' + kday(cs[cs.length - 1]).replace(/^\d+월 /, function (s) { return cs[0].slice(5, 7) === cs[cs.length - 1].slice(5, 7) ? '' : s; }) : ''); })(); });
  }
  // data.json 압축 모양(packed)을 원래 줄 모양으로: 글자 칸의 번호 → 표 T 의 글자, 빠진 rate → 사이트 환율
  var TOPK = ['ship', 'line', 'port', 'end', 'group', 'region', 'photo', 'pc', 'ps', 'checked', 'se'], SUBK = { sel: ['n', 'k', 'cur', 'at', 'prod', 'per', 'st'], fares: ['cabin', 'seller', 'occ', 'cabin_ko'] };
  function unpack(j) {
    if (!j || !j.packed || j._unpacked) return j;
    var T = j.T || [], fx = (j.fx && j.fx.usd) || 0, s = function (v) { return typeof v === 'number' ? T[v] : v; };
    (j.rows || []).forEach(function (r) {
      TOPK.forEach(function (k) { if (k in r) r[k] = s(r[k]); });
      ['route', 'styles', 'cty'].forEach(function (k) { if (r[k]) r[k] = r[k].map(s); });
      Object.keys(SUBK).forEach(function (k) { (r[k] || []).forEach(function (x) { SUBK[k].forEach(function (kk) { if (kk in x) x[kk] = s(x[kk]); }); }); });
      if (r.rate === undefined && fx) r.rate = fx;
    });
    j._unpacked = 1; return j;
  }
  function live(j) { unpack(j); return (j.rows || []).filter(function (r) { return r.date >= TODAY && r.fares && r.fares.length; }); }

  // 첫 화면 지역 탑승권: 지역 이름을 누르면 그 탑승권으로, 넘기면 이름표가 따라온다
  document.querySelectorAll('[data-rail-box]').forEach(function (box) {
    var rail = box.querySelector('.hh-rail-in'), bs = [].slice.call(box.querySelectorAll('[data-rail]')), ts = [].slice.call(rail.children);
    bs.forEach(function (b) { b.addEventListener('click', function () { var t = ts[+b.dataset.rail]; if (t) rail.scrollTo({ left: t.offsetLeft - rail.offsetLeft, behavior: 'smooth' }); }); });
    rail.addEventListener('scroll', function () {
      var i = Math.round(rail.scrollLeft / Math.max(1, (ts[1] ? ts[1].offsetLeft - ts[0].offsetLeft : rail.clientWidth)));
      bs.forEach(function (b, k) { if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    }, { passive: true });
  });
  // 메인 첫 화면(휴대폰): 검색 상자를 조건 요약 한 줄로 접어 두고 누르면 펼친다
  var hero = document.querySelector('.home-hero');
  if (hero && hero.querySelector('form.sb')) {
    var hb = document.createElement('button');
    hb.type = 'button'; hb.className = 'sb-sum'; hb.setAttribute('aria-expanded', 'false');
    hb.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span>어디서든<i></i>언제든<i></i>몇 박이든</span>';
    hero.querySelector('form.sb').before(hb);
    hero.classList.add('is-folded');
    hb.addEventListener('click', function () {
      if (PHONE.matches && ALL.length) { openSeq(ALL, {}, function (s) { var q = seqQuery(s); location.href = '/find' + (q ? '?' + q : ''); }); return; }
      var open = hero.classList.toggle('is-folded') === false; hb.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  // 배에서 바라보기만 하는 곳(내리지 않음): 들르는 곳 수에서 뺀다
  var SCENIC = /해상 관광|경관 구간|\(통과\)|빙하|피오르|해협|사운드$|인사이드 패시지|엔디콧 암|^바다 위$/;
  // ── 찜(5-2): 이 기기에만 저장. 저장할 때의 요금을 같이 적어 두고, 다시 왔을 때 견준다 ──
  var KKEY = 'cruise-keep', RKEY = 'cruise-recent';
  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v || d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function bestOf(r) { var a = (r.sel || []).filter(function (x) { return x.krw != null; }), b = a.filter(function (x) { return !x.pkg; }); return (b.length ? b : a).slice().sort(function (x, y) { return x.krw - y.krw; })[0] || null; }
  function heart(r, big) {
    var on = !!lsGet(KKEY, {})[r.id];
    return '<button type="button" class="hrt' + (big ? ' hrt-b' : '') + '" data-heart="' + r.id + '" aria-pressed="' + on + '" aria-label="' + $esc(r.ship) + ' ' + kday(r.date) + ' 찜"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>' + (big ? '<span>' + (on ? '찜함' : '찜') + '</span>' : '') + '</button>';
  }
  var KROWS = {};
  function keepCount() { var n = Object.keys(lsGet(KKEY, {})).length; document.querySelectorAll('[data-keep-n]').forEach(function (e) { e.textContent = n; e.closest('a').hidden = !n; }); }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-heart]'); if (!b) return;
    ev.preventDefault();
    var id = b.dataset.heart, k = lsGet(KKEY, {}), r = KROWS[id], x = r && bestOf(r);
    if (k[id]) delete k[id]; else if (r) k[id] = { at: TODAY, krw: x ? Math.round(x.krw) : null, amt: x ? x.amt : null, cur: x ? x.cur : '', n: x ? x.n : '', ship: r.ship, date: r.date, port: r.port, nights: r.nights };
    if (!lsSet(KKEY, k)) return;
    document.querySelectorAll('[data-heart="' + id + '"]').forEach(function (e) { e.setAttribute('aria-pressed', !!k[id]); var s = e.querySelector('span'); if (s) s.textContent = k[id] ? '찜함' : '찜'; });
    keepCount(); document.dispatchEvent(new CustomEvent('keep-change'));
  });
  keepCount();
  // ── 나란히 비교(2-7): 2~3개를 담아 /find/compare?ids=… 로. 주소로 공유된다 ──
  var CKEY = 'cruise-cmp';
  function cmpList() { var a = lsGet(CKEY, []); return Array.isArray(a) ? a.filter(function (x) { return x && x.date >= TODAY; }).slice(0, 3) : []; }
  function cmpBtn(r) { var on = cmpList().some(function (x) { return x.id === r.id; }); return '<button type="button" class="cmpb" data-cmp="' + r.id + '" aria-pressed="' + on + '">' + (on ? '비교에 담음' : '비교하기') + '</button>'; }
  function tray() {
    var a = cmpList(), b = document.querySelector('.cmpt'); if (!document.querySelector('[data-fd-list],[data-tp],[data-sv="saved"]')) return;
    document.body.classList.toggle('has-cmpt', !!a.length);
    if (!a.length) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.className = 'cmpt'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', '비교할 일정'); document.body.appendChild(b); }
    b.innerHTML = '<div>' + a.map(function (x) { return '<span>' + $esc(x.ship) + ' ' + (+x.date.slice(5, 7)) + '.' + (+x.date.slice(8)) + '<button type="button" data-cmp="' + $esc(x.id) + '" aria-label="' + $esc(x.ship) + ' 비교에서 빼기">×</button></span>'; }).join('') + '</div>' +
      (a.length > 1 ? '<a href="/find/compare?ids=' + a.map(function (x) { return encodeURIComponent(x.id); }).join(',') + '">' + a.length + '개 비교</a>' : '<em>하나 더 담으면 비교돼요</em>');
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-cmp]'); if (!b) return; ev.preventDefault();
    var id = b.dataset.cmp, a = cmpList(), r = KROWS[id], had = a.some(function (x) { return x.id === id; });
    if (had) a = a.filter(function (x) { return x.id !== id; }); else if (r) { a.push({ id: id, ship: r.ship, date: r.date }); if (a.length > 3) a.shift(); }
    lsSet(CKEY, a);
    document.querySelectorAll('.cmpb').forEach(function (e) { var on = a.some(function (x) { return x.id === e.dataset.cmp; }); e.setAttribute('aria-pressed', on); e.textContent = on ? '비교에 담음' : '비교하기'; });
    tray();
  });
  tray();
  // 일정 상세(trip.js)가 같이 쓰는 도구
  window.CF = { unpack: function (j) { unpack(j); FX = (j.fx && j.fx.usd) || 0; return j; }, ic: ic, won: $won, krw: $krw, man: $man, esc: $esc, kday: kday, cond: cond, today: TODAY, scenic: SCENIC, best: bestOf, heart: heart, cmp: cmpBtn, know: function (rs) { rs.forEach(function (r) { KROWS[r.id] = r; }); }, keep: function (v) { return v ? (lsSet(KKEY, v), keepCount()) : lsGet(KKEY, {}); } };
  var list = document.querySelector('[data-fd-list]');
  if (!list) {
    if (!document.querySelector('[data-live-months],[data-live-rc],[data-live-ticket],[data-pk],form.sb')) return;
    fetch('/find/data.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (j) { hydrate(j, live(j)); });
    return;
  }
  var WEEK = '월화수목금토일';
  var DIMS = ['port', 'region', 'month', 'nb', 'ship', 'line', 'cabin', 'pb', 'via', 'cty', 'trip', 'ns', 'dow', 'kind', 'inc'];
  var LABEL = { port: '출발 항구', region: '가는 지역', nb: '박수', ship: '배', line: '선사', cabin: '방 종류', pb: '1인 요금', month: '출발 달',
    via: '꼭 들르는 곳', cty: '나라', trip: '내리는 곳', ns: '들르는 곳 수', dow: '출발 요일', kind: '상품', inc: '요금에 포함' };
  var TRIP = { round: '출발 항구로 돌아옴', one: '다른 항구에서 내림' }, KIND = { ship: '배만', pkg: '패키지(배+항공 등)' };
  var INCL = [['tax', '세금 포함'], ['tip', '팁 포함'], ['flight', '항공 포함'], ['hotel', '호텔 포함']];
  var KR = ['부산', '인천', '제주', '속초', '포항', '여수'];
  var NB = [], PB = [];
  function nice(v) { return v < 1000 ? Math.round(v / 50) * 50 : Math.round(v / 100) * 100; }
  function pbObj(key) {
    var m = /^p(\d*)-(\d*)$/.exec(key || ''), old = { p1: [0, 499.99], p2: [500, 999.99], p3: [1000, 1999.99], p4: [2000, 1e9] }[key];
    var r = m ? [m[1] ? +m[1] : 0, m[2] ? +m[2] - .01 : 1e9] : old; return r ? [key, '', r[0], r[1]] : null;
  }
  // 1인 요금 구간 = 자료 4분위(보기 좋게 반올림). 이름은 환율로 원화.
  function pbBands(rs) {
    var v = rs.map(function (r) { return r.fares[0].amt; }).sort(function (a, b) { return a - b; }), cuts = [];
    if (v.length < 4) return [];
    [.25, .5, .75].forEach(function (q) { var c = nice(v[Math.floor(v.length * q)]); if (c > 0 && cuts.indexOf(c) < 0 && (!cuts.length || c > cuts[cuts.length - 1])) cuts.push(c); });
    var b = [0].concat(cuts), out = [];
    b.forEach(function (lo, i) { var hi = b[i + 1]; out.push(['p' + (lo || '') + '-' + (hi || ''), '', lo, hi ? hi - .01 : 1e9]); });
    return out;
  }
  var CABIN = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트', any: '가장 싼 방' };
  var SORTS = [['best', '추천'], ['amt', '가장 싼'], ['night', '1박 싼'], ['date', '가까운 출발'], ['short', '짧은 일정']];
  var PAGE = 20;
  var rows = [], data = {};
  var st = { korea: false, pax: 2, sort: 'amt', day: '', shown: PAGE, flex: 0, near: false, wkend: false, drop: false, kmin: null, kmax: null, nmin: null, nmax: null };
  DIMS.forEach(function (k) { st[k] = []; });

  var q = new URLSearchParams(location.search);
  DIMS.forEach(function (k) { q.getAll(k).forEach(function (v) { if (v) st[k].push(v); }); });
  if (q.get('korea')) st.korea = true;
  if (q.get('pax')) st.pax = Math.max(1, Math.min(4, parseInt(q.get('pax'), 10) || 2));
  if (q.get('sort')) st.sort = q.get('sort');
  if (st.sort === 'korea') { st.korea = true; st.sort = 'amt'; }
  if (!SORTS.some(function (s) { return s[0] === st.sort; })) st.sort = 'amt';
  if (q.get('day')) st.day = q.get('day');
  // 2단계(2026-12-23): 앞뒤 날짜·가까운 항구·주말·예산 막대·박수 막대도 주소에 남는다(새로고침·공유해도 그대로)
  if (/^(3|7)$/.test(q.get('flex') || '')) st.flex = +q.get('flex');
  if (q.get('near')) st.near = true;
  if (q.get('wkend')) st.wkend = true;
  if (q.get('drop')) st.drop = true;
  ['kmin', 'kmax', 'nmin', 'nmax'].forEach(function (k) { var v = parseInt(q.get(k), 10); if (v >= 0) st[k] = v; });
  function clearAll() { DIMS.forEach(function (k) { st[k] = []; }); st.korea = false; st.day = ''; st.flex = 0; st.near = false; st.wkend = false; st.drop = false; st.kmin = st.kmax = st.nmin = st.nmax = null; }

  function usd(a) { return '$' + Math.round(a).toLocaleString('en-US'); }
  function won(a, rate) {
    if (!rate) return '';
    var w = Math.round(a * rate / 1000) * 1000, man = Math.floor(w / 10000), cheon = Math.round((w % 10000) / 1000);
    return '약 ' + (man ? man + '만' : '') + (cheon ? ' ' + cheon + '천' : '') + ' 원';
  }
  function pbName(x) { if (!FX) return x[1]; return x[2] <= 0 ? $krw(x[3] + .01) + ' 아래' : x[3] > 1e8 ? $krw(x[2]) + ' 이상' : $krw(x[2]).replace('원', '') + '~' + $krw(x[3] + .01); }
  function band(list, v) { for (var i = 0; i < list.length; i++) if (v >= list[i][2] && v <= list[i][3]) return list[i][0]; return ''; }
  function DAY(s) { return Math.round(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 864e5); }
  // 줄마다 한 번 계산해 둔다: 들르는 곳(첫 항구·마지막 항구 빼고), 들르는 곳 수(해상 관광은 빼고), 출발 요일, 토·일 낌, 판매처별 포함 표시
  function prep(rs) {
    rs.forEach(function (r) {
      var mid = (r.route || []).slice(1, -1), v = [];
      mid.forEach(function (p) { if (p && p !== r.port && v.indexOf(p) < 0) v.push(p); });
      r._via = v; r._ns = v.filter(function (p) { return !SCENIC.test(p); }).length || -1;   // 들르는 곳이 자료에 없으면 '0곳'이라 하지 않고 모름(-1)
      r._t = DAY(r.date); var dw = new Date(r._t * 864e5).getUTCDay(); r._dw = WEEK[(dw + 6) % 7];
      r._wk = false; for (var i = 0; i <= (r.nights || 0) && i < 7; i++) if ((dw + i) % 7 === 0 || (dw + i) % 7 === 6) r._wk = true;
      (r.sel || []).forEach(function (x) {
        var g = (x.inc || []).slice(); if (x.tx && g.indexOf('tax') < 0) g.push('tax');
        x._tg = g.filter(function (k) { return INCL.some(function (i) { return i[0] === k; }); });
      });
    });
    return rs;
  }
  function nsLabel(lo, hi) { return lo === hi ? lo + '곳' : hi >= 999 ? lo + '곳 이상' : lo + '~' + hi + '곳'; }
  function nsObj(key) { var m = /^s(\d+)-(\d+)$/.exec(key || ''); return m ? [key, nsLabel(+m[1], +m[2]), +m[1], +m[2]] : null; }
  function nsBands(rs) {
    var ns = rs.map(function (r) { return r._ns; }).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; }), u = uniq(ns, function (n) { return String(n); }).map(Number);
    if (!ns.length) return [];
    if (u.length <= 6) return u.map(function (n) { return ['s' + n + '-' + n, nsLabel(n, n), n, n]; });
    var q1 = ns[Math.floor(ns.length / 3)], q2 = ns[Math.floor(ns.length * 2 / 3)], lo = ns[0], hi = ns[ns.length - 1];
    if (q2 <= q1) q2 = q1 + 1;
    return [[lo, q1], [q1 + 1, q2], [q2 + 1, hi]].filter(function (b) { return b[0] <= b[1] && ns.some(function (n) { return n >= b[0] && n <= b[1]; }); })
      .map(function (b) { return ['s' + b[0] + '-' + b[1], nsLabel(b[0], b[1]), b[0], b[1]]; });
  }
  // 예산 막대: 눈금은 자료 전체 요금의 분위(촘촘한 곳은 촘촘하게), 양 끝은 자료의 최소·최대. 박수 막대: 자료에 있는 박수들
  var RG = { pr: [], nr: [] }, NSB = [];
  function niceMan(v) { return v < 100 ? Math.floor(v) : v < 500 ? Math.floor(v / 5) * 5 : Math.floor(v / 10) * 10; }
  function prepRanges() {
    var ws = rows.map(function (r) { return r.fares[0].amt * FX / 1e4; }).filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; }), s = [];
    for (var i = 0; i <= 40 && ws.length; i++) { var v = i === 40 ? Math.ceil(ws[ws.length - 1]) : niceMan(ws[Math.floor((ws.length - 1) * i / 40)]); if (!s.length || v > s[s.length - 1]) s.push(v); }
    RG.pr = s;
    RG.nr = uniq(rows, function (r) { return String(r.nights); }).map(Number).sort(function (a, b) { return a - b; });
    NSB = nsBands(rows);
  }
  function manName(v) { return v >= 10000 ? (Math.round(v / 1000) / 10) + '억' : v.toLocaleString('ko-KR') + '만'; }
  // 상품·포함 조건을 고르면 그 조건에 맞는 판매처 요금이 그 일정의 요금이 된다(모르는 값은 '포함'으로 치지 않음)
  function selOk(x, skip) {
    if (st.kind.length && skip !== 'kind' && st.kind.indexOf(x.pkg ? 'pkg' : 'ship') < 0) return false;
    if (st.inc.length && skip !== 'inc') for (var i = 0; i < st.inc.length; i++) if (x._tg.indexOf(st.inc[i]) < 0) return false;
    return x.krw != null;
  }
  function selPick(r, skip) { var b = null; (r.sel || []).forEach(function (x) { if (selOk(x, skip) && (!b || x.krw < b.krw)) b = x; }); return b; }
  function fare(r) {
    if ((st.inc.length || st.kind.length) && FX) { var x = selPick(r); if (!x) return null; if (!st.cabin.length) return { amt: x.krw / FX, from: isFrom(r, x), cabin: 'any', seller: x.n }; }
    if (!st.cabin.length) return r.fares[0];
    for (var i = 0; i < r.fares.length; i++) if (st.cabin.indexOf(r.fares[i].cabin) > -1) return r.fares[i];
    return null;
  }
  function val(r, k) {
    if (k === 'month') return [r.date.slice(0, 7)];
    if (k === 'nb') return NB.concat(st.nb.map(nbObj).filter(Boolean)).filter(function (b) { return r.nights >= b[2] && r.nights <= b[3]; }).map(function (b) { return b[0]; });
    if (k === 'pb') { var f = fare(r); return f ? PB.concat(st.pb.map(pbObj).filter(Boolean)).filter(function (b) { return f.amt >= b[2] && f.amt <= b[3]; }).map(function (b) { return b[0]; }) : []; }
    if (k === 'cabin') return r.fares.map(function (f) { return f.cabin; });
    if (k === 'via') return r._via;
    if (k === 'cty') return r.cty || [];
    if (k === 'trip') return r.end ? [r.end !== r.port ? 'one' : 'round'] : [];
    if (k === 'ns') return NSB.concat(st.ns.map(nsObj).filter(Boolean)).filter(function (b) { return r._ns >= b[2] && r._ns <= b[3]; }).map(function (b) { return b[0]; });
    if (k === 'dow') return [r._dw];
    if (k === 'kind') return uniq(r.sel || [], function (x) { return x.krw != null && selOk(x, 'kind') ? (x.pkg ? 'pkg' : 'ship') : ''; });
    if (k === 'inc') { var o = []; (r.sel || []).forEach(function (x) { if (!selOk(x)) return; x._tg.forEach(function (g) { if (o.indexOf(g) < 0) o.push(g); }); }); return o; }
    return [r[k]];
  }
  function portSet() { var s = st.port.slice(); if (st.near) st.port.forEach(function (p) { ((data.near || {})[p] || []).forEach(function (n) { if (s.indexOf(n[0]) < 0) s.push(n[0]); }); }); return s; }
  function manOf(r) { var f = fare(r); return f && FX ? f.amt * FX / 1e4 : null; }
  // 줄마다 '걸리는 조건' 목록을 render 때 한 번만 만든다. 어떤 칸의 개수를 셀 때는 그 칸만 빼고 본다(칸마다 모든 조건을 다시 보지 않게)
  var PSET = [];
  function fails(r) {
    var f = [];
    if (st.korea && !r.korea) f.push('korea');
    if (st.day && Math.abs(r._t - DAY(st.day)) > st.flex) f.push('day');
    if ((st.inc.length || st.kind.length) && !selPick(r)) f.push('sel');
    if (st.wkend && !r._wk) f.push('wkend');
    if (st.drop && !r.dr) f.push('drop');
    if (st.kmin !== null || st.kmax !== null) { var w = manOf(r); if (w === null || (st.kmin !== null && w < st.kmin) || (st.kmax !== null && w > st.kmax)) f.push('pr'); }
    if ((st.nmin !== null && r.nights < st.nmin) || (st.nmax !== null && r.nights > st.nmax)) f.push('nr');
    for (var i = 0; i < DIMS.length; i++) {
      var k = DIMS[i]; if (!st[k].length || (k === 'month' && st.day)) continue;   // 날을 고르면 달은 보지 않는다(앞뒤 7일이 달 끝에서 잘리지 않게)
      if (k === 'port') { if (PSET.indexOf(r.port) < 0) f.push(k); continue; }
      var vs = val(r, k), hit = k === 'inc' ? st.inc.every(function (g) { return vs.indexOf(g) > -1; }) : vs.some(function (v) { return st[k].indexOf(v) > -1; });
      if (!hit) f.push(k);
    }
    return f;
  }
  var ALSO = { month: 'day', inc: 'sel', kind: 'sel' };
  function ok(r, skip) {
    var f = r._f; if (!f.length) return true; if (!skip) return false;
    for (var i = 0; i < f.length; i++) if (f[i] !== skip && f[i] !== ALSO[skip]) return false;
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
  function tally(k, base) {
    var o = {};
    base.forEach(function (r) {
      if (k === 'cabin') { r.fares.forEach(function (f) { var x = o[f.cabin] || (o[f.cabin] = [0, null]); x[0]++; if (x[1] === null || f.amt < x[1]) x[1] = f.amt; }); return; }
      var f = fare(r), a = f ? f.amt : null;
      val(r, k).forEach(function (v) { var x = o[v] || (o[v] = [0, null]); x[0]++; if (a !== null && (x[1] === null || a < x[1])) x[1] = a; });
    });
    return o;
  }
  function rangeBox(key, title, steps, lo, hi, fmt, base, getv) {
    if (steps.length < 2) return '';
    var n = steps.length - 1, at = function (v, d) { if (v === null) return d; for (var i = 0; i <= n; i++) if (steps[i] >= v) return i; return n; };
    var a = at(lo, 0), b = hi === null ? n : at(hi, n), nb = Math.min(28, n + 1), bins = [], mx = 1;
    for (var i = 0; i < nb; i++) bins.push(0);
    base.forEach(function (r) { var v = getv(r); if (v === null) return; var p = at(v, n), k = Math.min(nb - 1, Math.floor(p / (n + 1) * nb)); bins[k]++; });
    bins.forEach(function (c) { if (c > mx) mx = c; });
    return '<div class="rg" data-rg="' + key + '" data-n="' + n + '"><div class="rg-h"><b>' + title + '</b><span data-rg-out>' + fmt(steps[a], steps[b], a === 0 && b === n) + '</span></div>' +
      '<div class="rg-hist" aria-hidden="true">' + bins.map(function (c, i) { var p0 = i / nb * (n + 1); return '<i style="height:' + Math.max(c ? 8 : 2, Math.round(c / mx * 100)) + '%"' + (p0 + 1e-9 >= a && p0 <= b ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' +
      '<div class="rg-in"><input type="range" min="0" max="' + n + '" step="1" value="' + a + '" data-rg-lo aria-label="' + title + ' 최소"><input type="range" min="0" max="' + n + '" step="1" value="' + b + '" data-rg-hi aria-label="' + title + ' 최대"></div>' +
      '<div class="rg-ends"><span>' + fmt(steps[0], steps[0], false, 1) + '</span><span>' + fmt(steps[n], steps[n], false, 1) + '</span></div></div>';
  }
  function fmtPr(a, b, all, one) { return one ? manName(a) + '원' : all ? '모든 요금' : manName(a) + '~' + manName(b) + '원'; }
  function fmtNr(a, b, all, one) { return one ? a + '박' : all ? '모든 박수' : a === b ? a + '박' : a + '~' + b + '박'; }
  function options(k, t) {
    if (k === 'nb') return NB.map(function (x) { return [x[0], x[1]]; });
    if (k === 'pb') return PB.map(function (x) { return [x[0], pbName(x)]; });
    if (k === 'ns') return NSB.map(function (x) { return [x[0], x[1]]; });
    if (k === 'dow') return WEEK.split('').map(function (w) { return [w, w + '요일']; });
    if (k === 'trip') return [['round', TRIP.round], ['one', TRIP.one]];
    if (k === 'kind') return [['ship', KIND.ship], ['pkg', KIND.pkg]];
    if (k === 'inc') return INCL;
    if (k === 'month') return uniq(rows, function (r) { return r.date.slice(0, 7); }).sort().map(function (m) { return [m, m.slice(2, 4) + '년 ' + (+m.slice(5)) + '월']; });
    if (k === 'cabin') {
      var seen = {};
      rows.forEach(function (r) { r.fares.forEach(function (f) { seen[f.cabin] = 1; }); });
      return Object.keys(CABIN).filter(function (c) { return seen[c]; }).map(function (c) { return [c, CABIN[c]]; });
    }
    var cnt = {};
    rows.forEach(function (r) { val(r, k).forEach(function (v) { if (v) cnt[v] = (cnt[v] || 0) + 1; }); });
    var mid = median(rows), lowp = {};
    if (k === 'port') rows.forEach(function (r) { var a = r.fares[0].amt; if (lowp[r.port] === undefined || a < lowp[r.port]) lowp[r.port] = a; });
    var kr = function (v) { return k === 'port' && KR.some(function (x) { return v.indexOf(x) > -1; }) && lowp[v] <= mid ? 0 : 1; };
    // 지금 조건에서 남는 것을 먼저(0개는 뒤로), 그다음 일정 많은 순
    var live = t || {};
    return Object.keys(cnt).sort(function (a, b) { return kr(a) - kr(b) || ((live[b] ? 1 : 0) - (live[a] ? 1 : 0)) || cnt[b] - cnt[a] || (a < b ? -1 : 1); }).map(function (v) { return [v, v]; });
  }
  function fcBox(k, onlyLive) {
    var base = rows.filter(function (r) { return ok(r, k); }), tl = tally(k, base), opts = options(k, tl);
    if (onlyLive) opts = opts.filter(function (o) { return tl[o[0]] || st[k].indexOf(o[0]) > -1; });
    if (opts.length < 2 && !st[k].length) return '';
    var long = opts.length > 8 && openSets.indexOf(k) < 0;
    var html = '<fieldset' + (long ? ' class="is-long"' : '') + ' data-set="' + k + '"><legend>' + LABEL[k] + '</legend>';
    opts.forEach(function (o) {
      var h = tl[o[0]] || [0, null], on = st[k].indexOf(o[0]) > -1;
      html += '<label class="fc' + (h[0] ? '' : ' is-off') + '"><input type="checkbox" data-k="' + k + '" value="' + esc(o[0]) + '"' + (on ? ' checked' : '') + (h[0] || on ? '' : ' disabled') + '>' +
        '<span>' + esc(o[1]) + '<small>' + h[0] + '개</small></span>' + (h[1] !== null && h[0] ? '<em>' + $krw(h[1]) + '</em>' : '') + '</label>';
    });
    if (opts.length > 8) html += '<button type="button" class="fc-more" data-fc-more>' + LABEL[k].replace('출발 ', '').replace('가는 ', '').replace('꼭 ', '') + ' ' + (opts.length - 8) + '개 더</button>';
    return html + '</fieldset>';
  }
  function chk(k, on, label, set) {
    var n = set.length;
    return '<label class="fc fc-k' + (n ? '' : ' is-off') + '"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + (n || on ? '' : ' disabled') + '><span>' + label + '<small>' + n + '개</small></span>' + (n ? '<em>' + $krw(low(set)) + '</em>' : '') + '</label>';
  }
  // 휴대폰에서 닫혀 있는 필터 창은 그리지 않는다(열 때 그림)
  function panelOn() { return panel.classList.contains('is-open') || !matchMedia('(max-width: 899px)').matches; }
  function drawPanel() {
    var html = '<div class="fd-fh"><b>필터 <span data-fd-count3></span></b><button type="button" class="fd-reset" data-fd-reset>초기화</button><button type="button" class="fd-done" data-fd-close>완료</button></div>';
    html += chk('korea', st.korea, '한국에서 타기', rows.filter(function (r) { return ok(r, 'korea') && r.korea; }));
    if (st.drop || rows.some(function (r) { return r.dr; })) html += chk('drop', st.drop, '요금 내린 것만', rows.filter(function (r) { return ok(r, 'drop') && r.dr; }));
    html += rangeBox('pr', '1인 예산', RG.pr, st.kmin, st.kmax, fmtPr, rows.filter(function (r) { return ok(r, 'pr'); }), manOf);
    html += rangeBox('nr', '박수', RG.nr, st.nmin, st.nmax, fmtNr, rows.filter(function (r) { return ok(r, 'nr'); }), function (r) { return r.nights; });
    html += fcBox('port');
    var nears = []; st.port.forEach(function (p) { ((data.near || {})[p] || []).forEach(function (n) { if (st.port.indexOf(n[0]) < 0 && !nears.some(function (x) { return x[0] === n[0]; })) nears.push(n); }); });
    if (nears.length) {
      var ns = rows.filter(function (r) { return ok(r, 'port') && nears.some(function (n) { return n[0] === r.port; }); });
      html += chk('near', st.near, '가까운 항구도 함께 · ' + nears.slice(0, 3).map(function (n) { return n[0] + ' ' + n[1] + 'km'; }).join(', '), ns);
    }
    html += fcBox('trip') + fcBox('month') + fcBox('region') + fcBox('via', true) + fcBox('ns') + fcBox('dow');
    html += chk('wkend', st.wkend, '토·일이 끼는 일정', rows.filter(function (r) { return ok(r, 'wkend') && r._wk; }));
    html += fcBox('ship', true) + fcBox('line') + fcBox('cabin') + fcBox('kind') + fcBox('inc');
    html += '<button type="button" class="ep-btn fd-apply" data-fd-close><span class="ep-btn-t">결과 <b data-fd-count2></b> 보기</span></button>';
    panel.innerHTML = html;
  }
  var openSets = [];
  function rgVals(rg) {
    var lo = rg.querySelector('[data-rg-lo]'), hi = rg.querySelector('[data-rg-hi]'), a = +lo.value, b = +hi.value;
    if (a > b) { if (document.activeElement === lo) { a = b; lo.value = a; } else { b = a; hi.value = b; } }
    return [a, b, +rg.dataset.n];
  }
  function rgCommit(rg) {
    var v = rgVals(rg), k = rg.dataset.rg, s = RG[k];
    var lo = v[0] === 0 ? null : s[v[0]], hi = v[1] === v[2] ? null : s[v[1]];
    if (k === 'pr') { st.kmin = lo; st.kmax = hi; } else { st.nmin = lo; st.nmax = hi; }
    st.shown = PAGE; render();
  }
  panel.addEventListener('input', function (ev) {
    var rg = ev.target.closest && ev.target.closest('[data-rg]'); if (!rg) return;
    var v = rgVals(rg), s = RG[rg.dataset.rg], f = rg.dataset.rg === 'pr' ? fmtPr : fmtNr;
    rg.querySelector('[data-rg-out]').textContent = f(s[v[0]], s[v[1]], v[0] === 0 && v[1] === v[2]);
    var bars = rg.querySelectorAll('.rg-hist i'), nb = bars.length;
    bars.forEach(function (b, i) { var p0 = i / nb * (v[2] + 1); b.classList.toggle('on', p0 + 1e-9 >= v[0] && p0 <= v[1]); });
  });
  panel.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-fc-more]'); if (!b) return;
    var fs = b.closest('fieldset'); openSets.push(fs.dataset.set); fs.classList.remove('is-long'); b.remove();
  });
  panel.addEventListener('change', function (ev) {
    var c = ev.target, rg = c.closest && c.closest('[data-rg]');
    if (rg) { rgCommit(rg); return; }
    if (!c.dataset.k) return;
    if (c.dataset.k === 'korea') st.korea = c.checked;
    else if (c.dataset.k === 'near' || c.dataset.k === 'wkend' || c.dataset.k === 'drop') st[c.dataset.k] = c.checked;
    else { var a = st[c.dataset.k], i = a.indexOf(c.value); if (c.checked && i < 0) a.push(c.value); if (!c.checked && i > -1) a.splice(i, 1); }
    st.shown = PAGE; render();
  });

  // ── 정렬 탭(탭마다 가격) ──
  var sortBox = document.querySelector('.fd-sort');
  function drawSort(set) {
    var html = '';
    SORTS.forEach(function (s) {
      var top = set.length ? sortRows(set.slice(), s[0])[0] : null;
      var price = top ? (s[0] === 'night' ? $krw((fare(top) || top.fares[0]).amt / (top.nights || 1)) : $krw((fare(top) || top.fares[0]).amt)) : '—';
      html += '<button type="button" role="tab" aria-selected="' + (st.sort === s[0]) + '" data-sort="' + s[0] + '"><span>' + s[1] + '</span><b>' + price + '</b></button>';
    });
    sortBox.innerHTML = html;
  }
  sortBox.addEventListener('click', function (ev) { var b = ev.target.closest('[data-sort]'); if (b) { st.sort = b.dataset.sort; st.shown = PAGE; render(); } });

  // ── 출발 달 카드 + 날짜 색 달력 ──
  function drawMonths() {
    var base = rows.filter(function (r) { return ok(r, 'month'); }).map(function (r) { var f = fare(r); return f ? { date: r.date, fares: r.fares, _amt: f.amt } : null; }).filter(Boolean);
    var box = document.querySelector('.fd-months');
    paintBars(box, base, st.month);
    box.querySelectorAll('.mc').forEach(function (b) { b.setAttribute('aria-pressed', st.month.indexOf(b.dataset.m) > -1 ? 'true' : 'false'); });
    var cal = document.querySelector('[data-fd-cal]');
    var m = st.month.length === 1 ? st.month[0] : (st.day ? st.day.slice(0, 7) : '');
    if (!m) { cal.hidden = true; return; }
    var inMonth = rows.filter(function (r) { return ok(r, 'month') && r.date.slice(0, 7) === m; });
    var nDays = uniq(inMonth, function (r) { return r.date; }).length;
    var prices = rows.map(function (r) { return r.fares[0].amt / (r.nights || 1); }).sort(function (a, b) { return a - b; });
    var t1 = prices[Math.floor(prices.length / 3)], t2 = prices[Math.floor(prices.length * 2 / 3)];
    var y = +m.slice(0, 4), mo = +m.slice(5, 7), first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
    var pad = (first.getDay() + 6) % 7, html = '<div class="cal-h"><b>' + y + '년 ' + mo + '월 출발일</b>' + (nDays < 3 ? '' : '<span class="cal-key"><i class="lv1"></i>싸다<i class="lv2"></i>보통<i class="lv3"></i>비싸다</span>') + '</div><div class="cal-g">';
    '월화수목금토일'.split('').forEach(function (w) { html += '<span class="cal-w">' + w + '</span>'; });
    for (var i = 0; i < pad; i++) html += '<span></span>';
    for (var dd = 1; dd <= days; dd++) {
      var ds = m + '-' + (dd < 10 ? '0' : '') + dd;
      var hit = inMonth.filter(function (r) { return r.date === ds; });
      if (!hit.length) { html += '<span class="cal-d">' + dd + '</span>'; continue; }
      var v = low(hit), pn = low(hit, 'night'), lv = nDays < 3 ? 'lv0' : pn <= t1 ? 'lv1' : pn <= t2 ? 'lv2' : 'lv3';
      html += '<button type="button" class="cal-d has ' + lv + '" data-day="' + ds + '" aria-pressed="' + (st.day === ds) + '"><span>' + dd + '</span><b>' + $krw(v).replace('원', '') + '</b></button>';
    }
    html += '</div>';
    if (st.day) html += '<div class="cal-flex" role="group" aria-label="앞뒤 날짜">' + [[0, '이 날만'], [3, '앞뒤 3일'], [7, '앞뒤 7일']].map(function (x) {
      var c = rows.filter(function (r) { return ok(r, 'day') && Math.abs(r._t - DAY(st.day)) <= x[0]; }).length;
      return '<button type="button" data-flex="' + x[0] + '" aria-pressed="' + (st.flex === x[0]) + '">' + x[1] + '<small>' + c + '개</small></button>';
    }).join('') + '</div>';
    cal.innerHTML = html + (st.day ? '<button type="button" class="cal-all" data-day="">' + mo + '월 전체 보기</button>' : '');
    cal.hidden = false;
  }
  document.querySelector('.fd-months').addEventListener('click', function (ev) {
    var b = ev.target.closest('.mc'); if (!b) return;
    st.month = st.month.length === 1 && st.month[0] === b.dataset.m ? [] : [b.dataset.m]; st.day = ''; st.shown = PAGE; render();
  });
  document.querySelector('[data-fd-cal]').addEventListener('click', function (ev) {
    var fx = ev.target.closest('[data-flex]'); if (fx) { st.flex = +fx.dataset.flex; st.shown = PAGE; render(); return; }
    var b = ev.target.closest('[data-day]'); if (!b) return;
    if (st.day && !b.dataset.day) st.flex = 0;
    st.day = b.dataset.day === st.day ? '' : b.dataset.day; st.shown = PAGE; render();
  });

  // ── 결과 카드 ──
  function card(r, g) {
    var f = fare(r) || r.fares[0], d = new Date(r.date + 'T00:00:00'), n = r.nights || 1;
    var li = el('li', 'fd-row');
    var best = r.sel && r.sel.length ? cheapest(r) : null, go = data.sellerLinks && best && best.u ? best.u : '';
    var href = '/find/trip?id=' + r.id + (st.pax !== 2 ? '&pax=' + st.pax : ''), ext = false, goLabel = '자세히';
    var fell = r.dr && best && !st.inc.length && !st.kind.length && !st.cabin.length ? '<span class="fd-dr">' + '지난 최저보다 ' + $won(r.dr[1] - best.krw) + ' 내림</span>' : '';
    var lineKrw = r.rate ? f.amt * r.rate : null;
    var krwBest = best && best.cur === 'KRW' && !best.pkg && !st.cabin.length && lineKrw && best.krw < lineKrw ? best : null;
    var rate = FX || r.rate || 0;
    var big = krwBest ? $won(krwBest.amt) : rate ? $won(f.amt * rate) : usd(f.amt);
    var tilde = (krwBest ? isFrom(r, krwBest) : f.from) ? '~' : '';
    var per = (krwBest ? '1박 ' + $won(krwBest.amt / n) : rate ? usd(f.amt) + ' · 1박 ' + $won(f.amt * rate / n) : '1박 ' + usd(f.amt / n));
    var more = g && g.length > 1 ? g.length - 1 : 0;
    var src = r.photo && !PHSEEN[r.photo] ? r.photo : ''; if (src) PHSEEN[src] = 1;
    var photo = src ? '<img src="' + src + '" alt="" width="480" height="320" loading="lazy" decoding="async">' : '';
    var nsel = r.sel && r.sel.length > 1 ? r.sel.length : (r.sellers > 1 ? r.sellers : 0);
    if (!src) li.classList.add('no-ph');
    li.innerHTML = '<a class="fd-card" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
      '<span class="fd-ph">' + photo + '<span class="fd-tag"><b>' + big + '</b><small>' + tilde + '</small><span>1인 · ' + per + '</span></span>' +
      (nsel ? '<span class="fd-cnt">' + nsel + '곳 비교</span>' : '') + '</span>' +
      (src && r.pc ? '<small class="fd-pc">' + esc(r.pc) + '</small>' : '') +
      '<span class="fd-m"><b class="fd-ship">' + esc(r.ship) + '</b>' +
      '<span class="fd-when">' + ic('cal', 14) + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + WEEK[(d.getDay() + 6) % 7] + '<i></i>' + ic('moon', 14) + r.nights + '박<i></i>' + ic('pin', 14) + esc(r.port) + '</span>' +
      '<span class="fd-by">' + esc(best ? best.n : r.line) + (st.pax !== 1 ? ' · ' + st.pax + '명 ' + (krwBest ? $won(krwBest.amt * st.pax) : rate ? $won(f.amt * rate * st.pax) : usd(f.amt * st.pax)) : '') + '</span>' + fell + (st.sort === 'best' ? why(r) : '') + '</span>' +
      '<span class="fd-go">' + goLabel + ic('go', 16) + '</span></a>';
    li.insertAdjacentHTML('beforeend', heart(r) + cmpBtn(r));
    if (more) li.appendChild(dateList(r, g));
    li.appendChild(sellerOptions(r, f));
    return li;
  }
  // 같은 배·같은 항로의 다른 출발일: 날짜별 1인 원화 가격 + 바로 선택
  function dateList(r0, g) {
    var box = el('details', 'fd-opt fd-dt');
    var xs = g.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }), lo = low(g);
    box.innerHTML = '<summary>출발일 ' + xs.length + '개 · ' + $krw(lo) + '부터</summary><ul>' + xs.map(function (r) {
      var f = fare(r) || r.fares[0], d = new Date(r.date + 'T00:00:00'), b = r.sel && r.sel.length ? cheapest(r) : null;
      var u = '/find/trip?id=' + r.id + (st.pax !== 2 ? '&pax=' + st.pax : '');
      var v = b && b.cur === 'KRW' && !b.pkg ? b.amt : (FX || r.rate) ? f.amt * (FX || r.rate) : null;
      return '<li' + (f.amt === lo ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + WEEK[(d.getDay() + 6) % 7] + '</b></span>' +
        '<span class="fd-opt-p"><b>' + (v !== null ? $won(v) : usd(f.amt)) + '</b></span>' +
        (u ? '<a class="fd-opt-b" href="' + esc(u) + '"' + (/^https?:/.test(u) ? ' target="_blank" rel="noopener noreferrer"' : '') + '>선택</a>' : '') + '</li>';
    }).join('') + '</ul>';
    return box;
  }
  // ── 판매처 비교(예약 옵션 N개): 배만 / 패키지를 나눠 원화 기준으로 싼 순 ──
  var INC = { flight: '항공 포함', hotel: '숙박 포함', tip: '팁 포함', guide: '가이드 포함', tax: '세금 포함', tour: '관광 포함', visa: '비자 포함', insurance: '보험 포함' };
  function money(x) { return x.cur === 'KRW' ? Math.round(x.amt).toLocaleString('ko-KR') + '원' : (x.cur === 'USD' ? usd(x.amt) : x.cur + ' ' + Math.round(x.amt).toLocaleString('en-US')); }
  function wonShort(v) { return '₩' + Math.round(v).toLocaleString('ko-KR'); }
  function isFrom(r, x) { return x.from || (/^cruise_line/.test(x.k || '') && r.fares[0] && r.fares[0].from); }
  function byKrw(a, b) { return (a.krw == null ? 9e15 : a.krw) - (b.krw == null ? 9e15 : b.krw); }
  function cheapest(r) { if ((st.inc.length || st.kind.length) && r.sel) { var p = selPick(r); if (p) return p; } var a = r.sel.filter(function (x) { return !x.pkg && x.krw != null; }); if (!a.length) a = r.sel.filter(function (x) { return x.krw != null; }); return a.sort(byKrw)[0] || r.sel[0]; }
  function selBadge(r) {
    if (!r.sel || !r.sel.length) return r.sellers > 1 ? '<span class="fd-sel">판매처 ' + r.sellers + '곳 중 최저</span>' : '';
    var c = cheapest(r), mixed = r.sel.some(function (x) { return x.pkg; }) && r.sel.some(function (x) { return !x.pkg; });
    var price = (c.cur === 'KRW' ? wonShort(c.amt) : money(c)) + (isFrom(r, c) ? '부터' : '') + (c.cur !== 'KRW' && c.krw ? ' (약 ' + wonShort(c.krw) + ')' : '');
    return '<span class="fd-sel">' + (r.sel.length > 1 ? '총 ' + r.sel.length + '건 중 최저가 ' : '') + price +
      ' · ' + esc(c.n) + (mixed ? ' · ' + (c.pkg ? '패키지 기준' : '배만 기준') : '') + '</span>';
  }
  function when(at) { if (!at) return ''; var t = at.length > 10 ? ' ' + at.slice(11, 16) : ''; return kday(at) + t + ' 확인'; }
  function sellerOptions(r, f) {
    var sel = r.sel || [], box = el('details', 'fd-opt');
    var groups = [['배만', sel.filter(function (x) { return !x.pkg; }).sort(byKrw)], ['패키지', sel.filter(function (x) { return x.pkg; }).sort(byKrw)]];
    var sig = sel.map(function (x) { return x.inc.slice().sort().join(','); }), mixed = sig.some(function (s) { return s !== sig[0]; });
    var tipTotal = r.tip ? f.amt + r.tip * (r.nights || 1) : 0;
    var html = '<summary>' + (sel.length > 1 ? '예약 옵션 ' + sel.length + '개' : '요금 조건') + '</summary>' +
      '<p class="fd-opt-c">' + [f.cabin_ko || CABIN[f.cabin] || '', cond(f), r.tip ? '팁 포함 1인 약 ' + usd(tipTotal) : '', r.rate ? '1인 ' + won(f.amt, r.rate) : '', when(r.checked)].filter(Boolean).map(esc).join(' · ') + '</p>' +
      (mixed ? '<p class="fd-opt-n">' + ic('info', 14) + '포함 내역이 달라 단순 비교 아님</p>' : '');
    if (sel.length > 1) groups.forEach(function (g) {
      if (!g[1].length) return;
      html += (groups[1][1].length ? '<p class="fd-opt-h">' + g[0] + '</p>' : '') + '<ul>' + g[1].map(function (x, i) {
        var go = data.sellerLinks && x.u ? '<a class="fd-opt-b" href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer">선택</a>'
          : (data.alert ? '<a class="fd-opt-b" href="' + esc(data.alert) + '" target="_blank" rel="noopener noreferrer">문의</a>' : '');
        return '<li' + (i === 0 ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + esc(x.n) + '</b>' +
          (x.ad && x.ad !== r.date ? '<em class="fd-opt-st">' + esc(kday(x.ad)) + ' 출발</em>' : '') +
          (x.st && x.st !== '예약가능' ? '<em class="fd-opt-st">' + esc(x.st) + '</em>' : '') +
          (x.tx && !x.pkg ? '<em class="fd-opt-st">세금 포함</em>' : '') +
          '<span class="fd-opt-i">' + x.inc.map(function (k) { return '<i title="' + (INC[k] || k) + '">' + ic(k, 14) + '<span>' + (INC[k] || k).replace(' 포함', '') + '</span></i>'; }).join('') + '</span></span>' +
          '<span class="fd-opt-p"><b>' + money(x) + (isFrom(r, x) ? '~' : '') + '</b>' + (x.cur !== 'KRW' && x.krw ? '<small>약 ' + wonShort(x.krw) + '</small>' : '') + '</span>' + go + '</li>';
      }).join('') + '</ul>';
    });
    html += '<a class="fd-opt-l" data-ship="' + esc(r.ship) + '" href="/find?ship=' + encodeURIComponent(r.ship) + '&sort=date">' + ic('cal', 14) + '이 배 다른 날짜</a>';
    if (r.url && (go0(r) || sel.length > 1)) html += '<a class="fd-opt-l" href="' + esc(r.url) + '">이 일정 정리 ' + ic('go', 14) + '</a>';
    box.innerHTML = html;
    return box;
  }
  function go0(r) { var b = r.sel && r.sel.length ? cheapest(r) : null; return data.sellerLinks && b && b.u; }
  function alertCard() {
    var li = el('li', 'fd-alert');
    li.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      '<p><b>요금이 내리면 알려 드릴까요?</b><span>마음에 드는 일정의 요금이 바뀌면 DM으로 알려 드려요</span></p>' +
      '<a class="ep-btn" href="' + esc(data.alert) + '" target="_blank" rel="noopener noreferrer"><span class="ep-btn-t">가격 알림 받기</span></a>';
    return li;
  }

  // 추천순(2-4): 자료로만 매긴 점수. 돈 받고 올리는 자리가 아니다.
  // 1박 요금이 같은 지역·비슷한 길이에서 얼마나 싼가 60 + 하루에 들르는 곳 25 + 요금을 얼마나 최근에 확인했나 15
  function lenOf(n) { return n <= 5 ? 0 : n <= 9 ? 1 : 2; }
  function scoreAll() {
    var g = {}, now = DAY(TODAY);
    rows.forEach(function (r) { var k = r.region + '|' + lenOf(r.nights); (g[k] = g[k] || []).push(r); r._pn = r.fares[0].amt / (r.nights || 1); });
    Object.keys(g).forEach(function (k) {
      var xs = g[k].map(function (r) { return r._pn; }).sort(function (a, b) { return a - b; }), n = xs.length;
      g[k].forEach(function (r) {
        var lo = 0, hi = n; while (lo < hi) { var m = (lo + hi) >> 1; if (xs[m] < r._pn) lo = m + 1; else hi = m; }
        r._pc = n >= 5 ? lo / n : null; r._gn = n;
        var b = bestOf(r), age = Math.max(0, now - DAY((b && b.at) || r.checked || TODAY)), stops = Math.max(0, r._ns) / Math.max(1, r.nights);
        r._age = age; r._sc = 60 * (1 - (r._pc === null ? .5 : r._pc)) + 25 * Math.min(1, stops / .7) + 15 * Math.max(0, 1 - age / 7);
      });
    });
  }
  function why(r) {
    var w = []; if (r._pc !== null && r._pc < .5) w.push(r.region + ' ' + ['5박 이하', '6~9박', '10박 이상'][lenOf(r.nights)] + ' ' + r._gn + '개 중 1박 요금 ' + (r._pc < .1 ? '가장 싼 10%' : '싼 쪽 ' + Math.ceil(r._pc * 10) * 10 + '%'));
    if (r._ns > 0) w.push(r._ns + '곳 들름');
    if (r._age <= 1) w.push('요금 ' + (r._age ? '어제' : '오늘') + ' 확인');
    return w.length ? '<span class="fd-why">' + w.map(function (x) { return '<i>' + esc(x) + '</i>'; }).join('') + '</span>' : '';
  }
  function sortRows(set, k) {
    var key = k || st.sort;
    return set.sort(function (a, b) {
      var fa = fare(a) || a.fares[0], fb = fare(b) || b.fares[0];
      if (key === 'best') return b._sc - a._sc || fa.amt - fb.amt;
      if (key === 'short') return (a.nights || 0) - (b.nights || 0) || fa.amt - fb.amt;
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

  var PHSEEN = {};
  // 0-1(2026-12-23): 한국 출발 패키지도 고른 조건(항구·지역·달·날·박수·배·선사·예산)으로 거른다. 맞는 게 없으면 칸을 숨기고,
  // 조건을 하나라도 걸었으면 결과 목록 뒤로 보낸다(조건과 상관없는 상품이 결과보다 먼저 나오지 않게)
  var NOW = 0;
  function counts() {
    var c2 = document.querySelector('[data-fd-count2]'); if (c2) c2.textContent = NOW + '개';
    var c3 = document.querySelector('[data-fd-count3]'); if (c3) c3.textContent = NOW + '/' + rows.length;
  }
  addEventListener('resize', function () { if (rows.length && panelOn() && !panel.querySelector('.rg')) { drawPanel(); counts(); } });
  function nFilters() {
    return DIMS.reduce(function (s, k) { return s + st[k].length; }, 0) + (st.korea ? 1 : 0) + (st.day ? 1 : 0) + (st.near && st.port.length ? 1 : 0) + (st.wkend ? 1 : 0) + (st.drop ? 1 : 0) +
      (st.kmin !== null || st.kmax !== null ? 1 : 0) + (st.nmin !== null || st.nmax !== null ? 1 : 0);
  }
  function pkOk(p) {
    var d = DAY(p.date), dw = new Date(d * 864e5).getUTCDay(), man = p.sel[0].krw / 1e4;
    if (st.day && Math.abs(d - DAY(st.day)) > st.flex) return false;
    if (st.port.length && portSet().indexOf(p.port) < 0) return false;
    // 패키지 자료에는 항로가 없다: 들르는 곳·나라·내리는 곳을 고르면 맞는지 알 수 없으니 뺀다
    if (st.via.length || st.cty.length || st.trip.length || st.ns.length) return false;
    if (st.drop) return false;
    if (st.kind.length && st.kind.indexOf('pkg') < 0) return false;
    if (st.inc.length && !p.sel.some(function (x) { return st.inc.every(function (g) { return (x.inc || []).indexOf(g) > -1 || (g === 'tax' && x.tx); }); })) return false;
    if (st.dow.length && st.dow.indexOf(WEEK[(dw + 6) % 7]) < 0) return false;
    if (st.wkend) { var wk = false; for (var i = 0; i <= p.nights && i < 7; i++) if ((dw + i) % 7 === 0 || (dw + i) % 7 === 6) wk = true; if (!wk) return false; }
    if ((st.kmin !== null && man < st.kmin) || (st.kmax !== null && man > st.kmax)) return false;
    if ((st.nmin !== null && p.nights < st.nmin) || (st.nmax !== null && p.nights > st.nmax)) return false;
    if (st.region.length && st.region.indexOf(p.region) < 0) return false;
    if (st.month.length && st.month.indexOf(p.date.slice(0, 7)) < 0) return false;
    if (st.ship.length && st.ship.indexOf(p.ship) < 0) return false;
    if (st.line.length && st.line.indexOf(p.line) < 0) return false;
    if (st.nb.length && !st.nb.map(nbObj).filter(Boolean).some(function (b) { return p.nights >= b[2] && p.nights <= b[3]; })) return false;
    if (st.pb.length) { var usd = FX ? p.sel[0].krw / FX : null; if (usd === null || !st.pb.map(pbObj).filter(Boolean).some(function (b) { return usd >= b[2] && usd <= b[3]; })) return false; }
    if (st.cabin.length) return false;           // 패키지는 방 종류 자료가 없어 방을 고르면 뺀다
    return true;
  }
  function drawPk() {
    var sec = document.querySelector('.fd-pk'), box = sec && sec.querySelector('[data-pk]');
    if (!box || !data) return;
    var ps = (data.pk || []).filter(function (p) { return p.date >= TODAY && p.sel && p.sel.length && pkOk(p); });
    pkCards(ps, box);
    sec.hidden = !ps.length;
    var any = nFilters() > 0;
    var lay = document.querySelector('.fd-layout');
    if (any && sec.nextElementSibling === lay) lay.after(sec);
    else if (!any && lay.nextElementSibling === sec) lay.before(sec);
    var h = sec.querySelector('h2'); if (h) h.textContent = any ? '이 조건의 한국 출발 패키지' : '한국 출발 패키지';
  }
  function render() {
    PHSEEN = {}; PSET = portSet();
    rows.forEach(function (r) { r._f = fails(r); });
    var set = rows.filter(function (r) { return ok(r); });
    var sorted = sortRows(set.slice());
    var groups = [], gi = {}, merge = st.sort !== 'date' && !st.ship.length && !st.day;
    sorted.forEach(function (r) {
      var k = merge ? [r.ship, r.port, r.nights, (r.route || []).join('>')].join('|') : r.id + '|' + r.date;
      if (gi[k] === undefined) { gi[k] = groups.length; groups.push([r]); } else groups[gi[k]].push(r);
    });
    list.innerHTML = '';
    groups.slice(0, st.shown).forEach(function (g, i) {
      var r = g[0];
      list.appendChild(card(r, g));
      // 0-2(2026-12-23): 'DM으로 알려 드려요' 카드는 실제로 보내는 기능(5-1)이 생길 때까지 내린다
    });
    document.querySelector('[data-fd-more]').hidden = groups.length <= st.shown;
    document.querySelector('[data-fd-count]').textContent = '일정 ' + groups.length + '개' + (sorted.length !== groups.length ? ' · 출발일 ' + sorted.length + '개' : '');
    var m = low(sorted);
    document.querySelector('[data-fd-min]').innerHTML = m !== null ? $krw(m) + '부터' : '';
    foldSum();
    document.querySelector('.fd-none').hidden = sorted.length > 0;
    drawSort(set); drawMonths(); if (panelOn()) drawPanel(); syncInputs();
    NOW = sorted.length; counts();
    drawActive(); drawStep(); drawPk();
    var n = nFilters();
    document.querySelector('[data-fd-n]').textContent = n ? n : '';
    var p = new URLSearchParams();
    DIMS.forEach(function (k) { st[k].forEach(function (v) { p.append(k, v); }); });
    if (st.korea) p.set('korea', '1');
    if (st.day) p.set('day', st.day);
    if (st.day && st.flex) p.set('flex', st.flex);
    if (st.near && st.port.length) p.set('near', '1');
    if (st.wkend) p.set('wkend', '1');
    if (st.drop) p.set('drop', '1');
    ['kmin', 'kmax', 'nmin', 'nmax'].forEach(function (k) { if (st[k] !== null) p.set(k, st[k]); });
    if (st.pax !== 2) p.set('pax', st.pax);
    if (st.sort !== 'amt') p.set('sort', st.sort);
    var s = p.toString();
    history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + location.hash);
    clearTimeout(rcT); if (nFilters()) rcT = setTimeout(function () { remember(s); }, 2500);
    drawRecent(s);
  }
  // ── 최근 찾은 조건(1-6): 이 기기에만, 6개까지. 조건을 고르고 2.5초 머물거나 일정을 열면 남는다 ──
  var rcT = 0, rcBox = null;
  function names() { return [].map.call(act.querySelectorAll('[data-x-k]'), function (b) { return b.firstChild.textContent; }).join(' · '); }
  function remember(s) {
    var nm = names(); if (!s || !nm) return;
    var a = lsGet(RKEY, []).filter(function (x) { return x.q !== s && x.t !== nm; });
    a.unshift({ q: s, t: nm }); lsSet(RKEY, a.slice(0, 6));
  }
  list.addEventListener('click', function (ev) { if (ev.target.closest('a') && nFilters()) remember(location.search.slice(1)); }, true);
  function drawRecent(s) {
    if (!rcBox) { var t = document.querySelector('.fd-ac'); if (!t) return; rcBox = el('div', 'fd-rc'); t.after(rcBox); rcBox.addEventListener('click', function (ev) { if (ev.target.closest('[data-rc-x]')) { lsSet(RKEY, []); drawRecent(''); } }); }
    var a = lsGet(RKEY, []).filter(function (x) { return x && x.q && x.q !== s; });
    rcBox.hidden = !a.length;
    rcBox.innerHTML = '<span>최근 찾은 조건</span><div>' + a.map(function (x) { return '<a href="/find?' + esc(x.q) + '">' + esc(x.t) + '</a>'; }).join('') + '<button type="button" data-rc-x>지우기</button></div>';
  }

  function chipName(k, v) {
    if (k === 'month') return (+v.slice(5)) + '월';
    if (k === 'nb') { var nb = nbObj(v); return nb ? nb[1] : v; }
    if (k === 'pb') { var x = pbObj(v); return x ? pbName(x) : v; }
    if (k === 'cabin') return CABIN[v] || v;
    if (k === 'port') return v + ' 출발';
    if (k === 'via') return v + ' 들름';
    if (k === 'cty') return v + ' 가는 배';
    if (k === 'trip') return TRIP[v] || v;
    if (k === 'ns') { var s = nsObj(v); return s ? s[1] + ' 들름' : v; }
    if (k === 'dow') return v + '요일 출발';
    if (k === 'kind') return v === 'pkg' ? '패키지' : KIND[v] || v;
    if (k === 'inc') { var g = INCL.filter(function (i) { return i[0] === v; })[0]; return g ? g[1] : v; }
    return v;
  }
  var act = el('div', 'fd-act');
  act.setAttribute('aria-label', '걸린 조건');
  list.before(act);
  var step = el('div', 'fd-step');
  act.before(step);
  function drawStep() {
    var ms = uniq(rows.filter(function (r) { return ok(r, 'month'); }), function (r) { return r.date.slice(0, 7); }).sort();
    var cur = st.month.length === 1 ? st.month[0] : '', i = ms.indexOf(cur);
    step.hidden = ms.length < 2;
    var prev = cur && i > 0 ? ms[i - 1] : '', next = cur ? ms[i + 1] || '' : ms[0];
    var nm = function (m) { return (+m.slice(5)) + '월'; };
    step.innerHTML = '<button type="button" data-step="' + prev + '"' + (prev ? '' : ' disabled') + ' aria-label="' + (prev ? nm(prev) : '앞 달 없음') + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<b>' + (cur ? cur.slice(0, 4) + '년 ' + nm(cur) : '모든 달') + '</b>' +
      '<button type="button" data-step="' + (next || '') + '"' + (next ? '' : ' disabled') + ' aria-label="' + (next ? nm(next) : '뒤 달 없음') + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
  }
  step.addEventListener('click', function (ev) { var b = ev.target.closest('[data-step]'); if (!b || !b.dataset.step) return; st.month = [b.dataset.step]; st.day = ''; st.shown = PAGE; render(); });
  function drawActive() {
    var xs = [];
    if (st.korea) xs.push(['korea', '', '한국에서 타기']);
    if (st.day) xs.push(['day', '', kday(st.day) + (st.flex ? ' 앞뒤 ' + st.flex + '일' : '')]);
    if (st.near && st.port.length) xs.push(['near', '', '가까운 항구도']);
    if (st.wkend) xs.push(['wkend', '', '토·일 끼는 일정']);
    if (st.drop) xs.push(['drop', '', '요금 내린 것만']);
    if (st.kmin !== null || st.kmax !== null) xs.push(['pr', '', st.kmin === null ? manName(st.kmax) + '원 이하' : st.kmax === null ? manName(st.kmin) + '원 이상' : fmtPr(st.kmin, st.kmax)]);
    if (st.nmin !== null || st.nmax !== null) xs.push(['nr', '', st.nmin === null ? st.nmax + '박 이하' : st.nmax === null ? st.nmin + '박 이상' : fmtNr(st.nmin, st.nmax)]);
    DIMS.forEach(function (k) { st[k].forEach(function (v) { xs.push([k, v, chipName(k, v)]); }); });
    act.hidden = !xs.length;
    act.innerHTML = xs.map(function (x) { return '<button type="button" class="fd-x" data-x-k="' + x[0] + '" data-x-v="' + esc(x[1]) + '">' + esc(x[2]) + '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><span class="sr">빼기</span></button>'; }).join('') +
      (xs.length > 1 ? '<button type="button" class="fd-x fd-x-all" data-fd-reset>모두 지우기</button>' : '');
  }
  act.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-x-k]'); if (!b) return;
    var k = b.dataset.xK, v = b.dataset.xV;
    if (k === 'korea' || k === 'near' || k === 'wkend' || k === 'drop') st[k] = false; else if (k === 'day') { st.day = ''; st.flex = 0; } else if (k === 'pr') st.kmin = st.kmax = null; else if (k === 'nr') st.nmin = st.nmax = null; else st[k] = st[k].filter(function (x) { return x !== v; });
    st.shown = PAGE; render();
  });
  document.querySelector('[data-fd-more]').addEventListener('click', function () { st.shown += PAGE; render(); });
  list.addEventListener('click', function (ev) {
    var a = ev.target.closest('[data-ship]'); if (!a) return;
    ev.preventDefault();
    clearAll();
    st.ship = [a.dataset.ship]; st.sort = 'date'; st.shown = PAGE; render();
    document.querySelector('.fd-sum').scrollIntoView({ block: 'start' });
  });
  document.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-fd-reset]')) { clearAll(); st.shown = PAGE; render(); }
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

  // ── 이름으로 찾기(1-1): 항구·들르는 곳·나라·지역·배·선사. 다른 이름은 위치 자료의 나라·지방 이름(오키나와현 → 나하, 대만 → 지룽)과 배 영어 이름 ──
  var AC = [], acBox = null, acIn, acUl, acCur = -1, acHits = [];
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·()\-_,.'’]/g, ''); }
  function buildAc() {
    var m = {}, geo = data.places || {};
    function add(k, v, sub, r, alias) {
      if (!v) return; var id = k + '|' + v, x = m[id];
      if (!x) x = m[id] = { k: k, v: v, sub: sub, n: 0, lo: null, main: norm(v), al: (alias || []).filter(Boolean).map(norm) };
      x.n++; var a = r.fares[0].amt; if (x.lo === null || a < x.lo) x.lo = a;
    }
    function place(p) { var g = geo[p] || []; return g.filter(function (x) { return x && x !== p; }); }
    rows.forEach(function (r) {
      add('port', r.port, ['출발 항구'].concat(place(r.port).slice(0, 2)).join(' · '), r, place(r.port));
      r._via.forEach(function (p) { add('via', p, ['들르는 곳'].concat(place(p).slice(0, 2)).join(' · '), r, place(p)); });
      add('region', r.region, '가는 지역', r);
      (r.cty || []).forEach(function (c) { add('cty', c, '나라 · 출발하거나 들르는 배', r); });
      add('ship', r.ship, '배 · ' + r.line, r, [r.se]);
      add('line', r.line, '선사', r);
    });
    AC = Object.keys(m).map(function (k) { return m[k]; });
  }
  function acFind(s) {
    var n = norm(s); if (!n) return [];
    var W = { port: 0, cty: 1, region: 2, via: 3, line: 4, ship: 5 };
    return AC.map(function (x) {
      var i = x.main.indexOf(n), a = x.al.reduce(function (b, y) { var j = y.indexOf(n); return j < 0 ? b : Math.min(b, j ? 3 : 2); }, 9);
      return [x, x.main === n ? 0 : i === 0 ? 1 : i > 0 ? 3 : a];
    }).filter(function (y) { return y[1] < 9; }).sort(function (a, b) { return a[1] - b[1] || W[a[0].k] - W[b[0].k] || b[0].n - a[0].n; }).slice(0, 8).map(function (y) { return y[0]; });
  }
  (function () {
    var form = document.querySelector('.fd-top form.sb'); if (!form) return;
    acBox = el('div', 'fd-ac');
    acBox.innerHTML = '<label class="fd-ac-f"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span class="sr">이름으로 찾기</span>' +
      '<input type="text" role="combobox" aria-expanded="false" aria-controls="fd-ac-l" aria-autocomplete="list" autocomplete="off" enterkeyhint="search" placeholder="항구·나라·배 이름으로 찾기"></label><ul id="fd-ac-l" role="listbox" hidden></ul>';
    form.after(acBox); acIn = acBox.querySelector('input'); acUl = acBox.querySelector('ul');
    function shutAc() { acUl.hidden = true; acIn.setAttribute('aria-expanded', 'false'); acIn.removeAttribute('aria-activedescendant'); acCur = -1; }
    function draw() {
      acHits = acFind(acIn.value); acCur = -1; acIn.removeAttribute('aria-activedescendant');
      if (!norm(acIn.value) || !AC.length) { shutAc(); return; }
      acUl.innerHTML = acHits.length ? acHits.map(function (x, i) {
        return '<li role="option" id="fd-ac-' + i + '" data-i="' + i + '" aria-selected="false"><span><b>' + esc(x.v) + '</b><small>' + esc(x.sub) + '</small></span><em>' + $krw(x.lo) + '부터<small>일정 ' + x.n + '개</small></em></li>';
      }).join('') : '<li class="is-none">\'' + esc(acIn.value.trim()) + '\'에 맞는 이름이 없어요</li>';
      acUl.hidden = false; acIn.setAttribute('aria-expanded', 'true');
    }
    function pick(x) {
      if (!x) return;
      st[x.k] = [x.v]; st.shown = PAGE; acIn.value = ''; shutAc(); acIn.blur(); render();
      document.querySelector('.fd-sum').scrollIntoView({ block: 'start' });
    }
    function move(d) {
      if (acUl.hidden || !acHits.length) return;
      acCur = (acCur + d + acHits.length) % acHits.length;
      acUl.querySelectorAll('li').forEach(function (l, i) { l.setAttribute('aria-selected', i === acCur ? 'true' : 'false'); });
      acIn.setAttribute('aria-activedescendant', 'fd-ac-' + acCur);
    }
    acIn.addEventListener('input', draw); acIn.addEventListener('focus', draw);
    acIn.addEventListener('keydown', function (ev) {
      if (ev.isComposing) return;                      // 한글 조합 중 엔터는 글자 확정
      if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); } else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
      else if (ev.key === 'Enter') { ev.preventDefault(); pick(acHits[acCur < 0 ? 0 : acCur]); } else if (ev.key === 'Escape') shutAc();
    });
    acUl.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    acUl.addEventListener('click', function (ev) { var l = ev.target.closest('[data-i]'); if (l) pick(acHits[+l.dataset.i]); });
    document.addEventListener('click', function (ev) { if (!acBox.contains(ev.target)) shutAc(); });
  })();

  // 휴대폰: 검색 상자는 조건 요약 한 줄로 접어 두고 누르면 펼친다
  var top = document.querySelector('.fd-top'), sumBtn = null;
  if (top && top.querySelector('form.sb')) {
    sumBtn = el('button', 'sb-sum');
    sumBtn.type = 'button';
    sumBtn.setAttribute('aria-expanded', 'false');
    top.querySelector('form.sb').before(sumBtn);
    top.classList.add('is-folded');
    sumBtn.addEventListener('click', function () {
      if (PHONE.matches && rows.length) {
        openSeq(rows, { port: st.port[0], month: st.month[0], nb: st.nb[0] }, function (s) {
          st.port = s.port ? [s.port] : []; st.month = s.month ? [s.month] : []; st.nb = s.nb ? [s.nb] : []; st.day = ''; st.shown = PAGE; render();
          document.querySelector('.fd-sum').scrollIntoView({ block: 'start' });
        });
        return;
      }
      var open = top.classList.toggle('is-folded') === false;
      sumBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    top.querySelector('form.sb').addEventListener('submit', function () { top.classList.add('is-folded'); sumBtn.setAttribute('aria-expanded', 'false'); });
  }
  function foldSum() {
    if (!sumBtn) return;
    var parts = [st.port[0] || '어디서든', st.region[0] || '어디든', st.month[0] ? (+st.month[0].slice(5)) + '월' : '언제든', st.pax + '명'];
    sumBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg><span>' + parts.map(esc).join('<i></i>') + '</span>';
  }

  // 휴대폰: 필터는 아래에서 올라오는 시트
  var scrim = document.querySelector('.fd-scrim'), opener = document.querySelector('[data-fd-open]');
  function shut() { panel.classList.remove('is-open'); scrim.hidden = true; document.body.classList.remove('fd-lock'); if (opener) opener.focus({ preventScroll: true }); }
  function openSheet() {
    if (rows.length) { drawPanel(); counts(); }
    panel.classList.add('is-open'); scrim.hidden = false; document.body.classList.add('fd-lock');
    if (!(history.state && history.state.fd)) history.pushState({ fd: 1 }, '', location.pathname + location.search + '#filter');
    var x = panel.querySelector('input'); if (x) x.focus({ preventScroll: true });
  }
  function closeSheet() { if (history.state && history.state.fd) history.back(); else shut(); }
  window.addEventListener('popstate', function () { if (panel.classList.contains('is-open') && !(history.state && history.state.fd)) shut(); });
  if (location.hash === '#filter') history.replaceState(null, '', location.pathname + location.search);
  opener.addEventListener('click', openSheet);
  // 아래로 내리면 필터 단추를 숨기고, 위로 올리면 다시 보인다
  var lastY = scrollY;
  addEventListener('scroll', function () { var y = scrollY; if (Math.abs(y - lastY) < 8) return; document.body.classList.toggle('fd-down', y > lastY && y > 300); lastY = y; }, { passive: true });
  document.addEventListener('click', function (ev) { if (ev.target.closest('[data-fd-close]')) closeSheet(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && panel.classList.contains('is-open')) closeSheet(); });

  fetch('/find/data.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (j) {
    data = unpack(j); rows = prep(live(j)); rows.forEach(function (r) { KROWS[r.id] = r; }); scoreAll(); NB = nbBands(rows); PB = pbBands(rows);
    hydrate(j, rows); prepRanges(); buildAc();
    monthCards(rows, document.querySelector('.fd-months'), true);
    render();
  });
})();
