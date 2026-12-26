/* 내 조건(2026-12-23 기획안 5·6장): 단추로 타는 곳·가는 곳·예산을 고르고, 그 조건이 담긴 링크를 손님이 스스로 보관한다.
   서버로 보내는 것도, 이름·연락처도 없다. 고른 조건은 이 기기(localStorage)에만 남고, 링크에는 조건과 들어온 길의 큰 갈래만 담긴다.
   자리: 릴스 페이지의 일정 아래, 찜 목록 아래, 찾은 결과가 0개일 때. 개수와 소식은 모두 /find/data.json 에서 그때그때 센다. */
(function () {
  var KEY = 'cruise-mine', XKEY = 'cruise-mine-x', DAY = 864e5, HIDE = 30, NEWS = 7;
  var FROM = window.CAFrom || { src: '' }, IG = /^(ig-|mine-ig$)/.test(FROM.src), C = window.CF, rows = null, FX = 0;
  // 고정 허용 시작: 가는 곳을 묶는 분류표와 예산 단추 이름(기획안 5장). 지금 일정에 없는 묶음은 0개로 세어 누를 수 없다
  var TO = [
    ['jptw', '일본·대만', 'cty', ['일본', '대만']],
    ['sea', '동남아', 'region', ['동남아·아시아']],
    ['eu', '유럽', 'region', ['지중해', '북유럽', '대서양 유럽']],
    ['am', '알래스카·미주', 'region', ['알래스카', '카리브', '멕시코', '캐나다·뉴잉글랜드', '하와이', '남미']]
  ];
  var PAY = [['100', '100만원 아래'], ['200', '200만원 아래']];
  // 편 정보의 interest 칸 → 미리 고를 단추. 여기 없는 값(처음 타는 분 등)이나 빈 칸이면 아무것도 미리 고르지 않는다
  var WANT = { '부산·인천 출발': { from: 'kr' }, '일본': { to: 'jptw' }, '동남아': { to: 'sea' }, '유럽': { to: 'eu' }, '알래스카·미주': { to: 'am' }, '100만원 아래': { pay: '100' } };
  // 고정 허용 끝
  function get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function put(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장이 막힌 창에서도 고르기와 링크는 된다 */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function num(n) { return n.toLocaleString('ko-KR'); }
  function dayNo(s) { return Math.round(Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / DAY); }
  function today() { return Math.floor((Date.now() + 9 * 36e5) / DAY); }
  function toOf(k) { return TO.filter(function (t) { return t[0] === k; })[0]; }

  // ── 조건 ↔ 주소. 조건 = { from: 'kr'|'any'|항구 이름, to: 묶음|'any', pay: ''|'100'|'200' } ──
  function query(m) {
    var p = new URLSearchParams(), t = toOf(m.to);
    if (m.from !== 'kr' && m.from !== 'any') p.append('port', m.from);
    if (t) t[3].forEach(function (v) { p.append(t[2], v); });
    if (m.from === 'kr') p.set('korea', '1');
    if (m.from === 'any' && m.pay) p.set('kmax', m.pay);
    return p.toString();
  }
  function parse(s) {
    var p = new URLSearchParams(s), port = p.getAll('port'), m = { from: port.length === 1 ? port[0] : p.get('korea') ? 'kr' : 'any', to: 'any', pay: '' };
    TO.forEach(function (t) { if (p.getAll(t[2]).slice().sort().join() === t[3].slice().sort().join()) m.to = t[0]; });
    if (m.from === 'any' && PAY.some(function (x) { return x[0] === p.get('kmax'); })) m.pay = p.get('kmax');
    return norm(query(m)) === norm(s) ? m : null;      // 이 화면에서 만들 수 있는 조건일 때만
  }
  function norm(s) { var a = []; new URLSearchParams(s).forEach(function (v, k) { if (!/^(sort|src|campaign)$/.test(k)) a.push(k + '=' + v); }); return a.sort().join('&'); }
  function hit(r, m) {
    var t = toOf(m.to);
    if (m.from === 'kr' ? !r.korea : m.from !== 'any' && r.port !== m.from) return false;
    if (t && !t[3].some(function (v) { return (t[2] === 'cty' ? r.cty || [] : r.rg || []).indexOf(v) > -1; })) return false;
    return !(m.from === 'any' && m.pay) || r.lo * FX / 1e4 <= +m.pay;
  }
  function count(m) { return rows.filter(function (r) { return hit(r, m); }).length; }
  function ports() {
    var n = {}; (rows || []).forEach(function (r) { if (r.korea) n[r.port] = (n[r.port] || 0) + 1; });
    return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }).slice(0, 3);
  }
  function label(m, krs) {
    var t = toOf(m.to), p = PAY.filter(function (x) { return x[0] === m.pay; })[0];
    var a = [m.from === 'kr' ? ((krs && krs.length < 4 && krs.join('·')) || '한국') + ' 출발' : m.from === 'any' ? '' : m.from + ' 출발', t ? t[1] : '', m.from === 'any' && p ? '1인 ' + p[1] : ''].filter(Boolean);
    return a.join(' · ') || '모든 크루즈';
  }
  function link(m) { var q = query(m); return location.origin + '/find?' + (q ? q + '&' : '') + 'src=' + (IG || (m.ig && 1) ? 'mine-ig' : 'mine-etc'); }

  // ── 자료: 단추를 누른 뒤에만 받는다(릴스 페이지를 여는 속도는 그대로) ──
  function script(u) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  function ready(js) {
    if (rows) return Promise.resolve();
    return (window.CF ? Promise.resolve() : script(js || '/assets/find.js')).then(function () { C = window.CF; return C.load(); }).then(function (j) { C.unpack(j); use(j.rows, (j.fx && j.fx.usd) || 0); });
  }
  function use(rs, fx) { FX = fx; rows = rs.filter(function (r) { return r.fares && r.fares.length && r.date >= new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10); }); }

  // ── 고르는 칸 ──
  function card(box) {
    var saved = get(KEY), m = null, open = false, how = '';
    if (saved && saved.from) m = { from: saved.from, to: saved.to, pay: saved.pay, ig: saved.ig }; else saved = null;
    function hidden() { var x = get(XKEY); return !saved && x && today() - x < HIDE; }
    function store() { saved = { from: m.from, to: m.to, pay: m.pay, krs: ports(), ig: m.ig || IG ? 1 : 0 }; m.ig = saved.ig; put(KEY, saved); put(XKEY, null); }
    function tell() {      // 세기를 켠 때만(assets/count.js): 끝냈다는 것과 고른 항목의 이름만
      if (!window.CACount) return;
      window.CACount('mine-done'); window.CACount('interest', 'from-' + m.from); window.CACount('interest', 'to-' + m.to); if (m.from === 'any') window.CACount('interest', 'pay-' + (m.pay || 'any'));
    }
    function shell(h) { box.hidden = false; box.innerHTML = '<div class="mn">' + h + '</div>'; }
    function closed() {
      if (hidden()) { box.hidden = true; return; }
      if (saved) return shell('<h2>내 조건</h2><p class="mn-now">' + esc(label(m, saved.krs)) + '</p>' + acts() + '<p class="mn-sub"><button type="button" data-mn="edit">조건 바꾸기</button><button type="button" data-mn="drop">저장한 조건 지우기</button></p>');
      shell('<button type="button" class="mn-x" data-mn="close" aria-label="닫기">×</button><h2>내 조건에 맞는 크루즈만 모아 볼까요?</h2><p>단추만 누르면 돼요. 이름도 전화번호도 안 적어요.</p><button type="button" class="ep-btn" data-mn="open"><span class="ep-btn-t">내 조건 고르기</span></button>');
    }
    function chip(k, v, name, n) { return '<button type="button" data-k="' + k + '" data-v="' + esc(v) + '" aria-pressed="' + (m[k] === v) + '"' + (n ? '' : ' disabled') + '>' + esc(name) + '<small>' + num(n) + '개</small></button>'; }
    function group(t, h) { return '<fieldset><legend>' + t + '</legend><div class="mn-c">' + h + '</div></fieldset>'; }
    function fix() {      // 앞에서 고른 것 때문에 0개가 된 뒤 칸은 '상관없어요'로 돌린다
      if (m.from !== 'kr' && m.from !== 'any' && ports().indexOf(m.from) < 0) m.from = 'kr';
      if (m.from !== 'any') m.pay = '';
      if (!count({ from: m.from, to: m.to, pay: '' })) m.to = 'any';
      if (!count(m)) m.pay = '';
    }
    function picking() {
      fix(); var ps = ports(), f = function (v) { return count({ from: v, to: 'any', pay: '' }); }, t = function (v) { return count({ from: m.from, to: v, pay: '' }); }, b = function (v) { return count({ from: 'any', to: m.to, pay: v }); };
      shell('<button type="button" class="mn-x" data-mn="shut" aria-label="닫기">×</button><h2>내 조건 고르기</h2>' +
        group('타는 곳', (ps.length > 1 ? chip('from', 'kr', ps.length < 4 ? ps.join('·') + ' 모두' : '한국 모두', f('kr')) : '') + ps.map(function (p) { return chip('from', p, p, f(p)); }).join('') + chip('from', 'any', '외국도 좋아요', f('any'))) +
        group('가는 곳', TO.map(function (x) { return chip('to', x[0], x[1], t(x[0])); }).join('') + chip('to', 'any', '상관없어요', t('any'))) +
        (m.from === 'any' ? group('1인 예산', PAY.map(function (x) { return chip('pay', x[0], x[1], b(x[0])); }).join('') + chip('pay', '', '상관없어요', b(''))) : '') + acts());
    }
    // 보관 단추: 공유창이 있으면 공유, 없으면(안드로이드 인스타 창) 주소 복사, 복사도 막히면 주소를 보여 준다
    function canShare() { return !!navigator.share && matchMedia('(pointer: coarse)').matches; }
    function acts() {
      var q = query(m), n = rows ? count(m) : 0;
      return '<a class="ep-btn" data-mn="go" href="/find' + (q ? '?' + esc(q) : '') + '"><span class="ep-btn-t">맞는 크루즈 보기</span>' + (n ? '<small>' + num(n) + '개</small>' : '') + '</a>' +
        '<button type="button" class="ep-btn ghost" data-mn="keep"><span class="ep-btn-t">' + (canShare() ? '내 조건 링크 보관하기' : '내 조건 주소 복사') + '</span></button>' +
        '<p class="mn-how" aria-live="polite">' + (how || (canShare() ? '카톡 나와의 채팅에 보내 두면, 누를 때마다 내 조건으로 열려요.' : '카톡 나와의 채팅에 붙여 넣어 두세요.')) + '</p>';
    }
    function draw() { if (open) picking(); else closed(); }
    function show(u) {
      how = '길게 눌러 복사하세요.<input class="mn-u" readonly aria-label="내 조건 주소" value="' + esc(u) + '">'; draw();
      var i = box.querySelector('.mn-u'); i.addEventListener('focus', function () { i.select(); });
    }
    function copy(u) {
      var done = function () { how = '<b>주소를 복사했어요.</b> 카톡 나와의 채팅에 붙여 넣어 두세요.'; draw(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(done, function () { show(u); }); else show(u);
    }
    function keep() {
      var u; if (rows) store(); u = link(m);
      if (canShare()) navigator.share({ title: '크루즈알리미 내 조건: ' + label(m, saved && saved.krs), url: u }).catch(function (e) { if (e.name !== 'AbortError') copy(u); }); else copy(u);
    }
    function start(btn) {
      if (btn) { btn.disabled = true; btn.querySelector('.ep-btn-t,span') && (btn.querySelector('.ep-btn-t').textContent = '맞는 일정을 세고 있어요'); }
      ready(box.dataset.js).then(function () {
        if (!m) m = Object.assign({ from: 'any', to: 'any', pay: '' }, WANT[box.dataset.want]);      // 관심 칸이 없으면 조건 없이 전부에서 시작한다
        open = true; how = ''; draw(); var h = box.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true });
      }, function () { shell('<h2>일정을 불러오지 못했어요</h2><p>인터넷 연결을 보고 다시 눌러 주세요.</p><button type="button" class="ep-btn" data-mn="open"><span class="ep-btn-t">다시 불러오기</span></button>'); });
    }
    box.addEventListener('click', function (ev) {
      var c = ev.target.closest('[data-k]'), b = ev.target.closest('[data-mn]'), a = b && b.dataset.mn;
      if (c) { var k = c.dataset.k, v = c.dataset.v; m[k] = v; how = ''; draw(); var n = [].filter.call(box.querySelectorAll('[data-k="' + k + '"]'), function (x) { return x.dataset.v === v; })[0]; if (n) n.focus({ preventScroll: true }); return; }
      if (a === 'open') start(b); else if (a === 'edit') { b.textContent = '세고 있어요'; start(); }
      else if (a === 'close') { put(XKEY, today()); box.hidden = true; } else if (a === 'shut') { open = false; how = ''; draw(); }
      else if (a === 'drop') { put(KEY, null); saved = null; m = null; open = false; how = ''; closed(); }
      else if (a === 'keep') { keep(); tell(); } else if (a === 'go') { if (rows) store(); tell(); }
    });
    closed();
  }

  // ── 링크로 다시 왔을 때: 찾은 결과 맨 위에 내 조건과 최근 7일 소식. 소식은 일정 자료의 날짜로 센다(기기 기록이 없어도 맞다) ──
  function news(box) {
    var first = /^mine-/.test(FROM.src) ? norm(location.search) : null;
    document.addEventListener('cf-render', function (ev) {
      var q = norm(ev.detail.q), s = get(KEY), m = q && parse(q), mine = m && (q === first || (s && s.from && norm(query(s)) === q)); C = window.CF;
      if (!mine) { box.hidden = true; return; }
      use(ev.detail.rows, ev.detail.fx);
      var t0 = today(), xs = rows.filter(function (r) { return hit(r, m); }); if (!xs.length) { box.hidden = true; return; }
      var within = function (d) { var n = dayNo(d); return n <= t0 && t0 - n <= NEWS; };
      var nw = xs.filter(function (r) { return r.nw && within(r.nw); }), dr = xs.filter(function (r) { return r.dr && within(r.dr[0]); });
      var soon = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.lo - b.lo; }, some = nw.length || dr.length;
      var list = some ? dr.slice().sort(soon).concat(nw.filter(function (r) { return dr.indexOf(r) < 0; }).sort(soon)).slice(0, 3) : xs.slice().sort(soon).slice(0, 3);
      box.hidden = false;
      box.innerHTML = '<div class="mn mn-news"><h2>' + esc(label(m, ports())) + '</h2><p>' + (some ? '최근 7일 ' + [nw.length ? '새 일정 ' + num(nw.length) + '개' : '', dr.length ? '요금 내린 일정 ' + num(dr.length) + '개' : ''].filter(Boolean).join(' · ') : '가장 가까운 출발') + '</p><ul>' + list.map(function (r) {
        var d = r.date.split('-'), b = C.best(r), tag = dr.indexOf(r) > -1 ? '요금 내림' : nw.indexOf(r) > -1 ? '새 일정' : '', cd = r.cd || r.tl;      // 목록 카드와 같은 기준: 여러 명 방 조건, 아니면 세금 포함·별도. 자료에 없으면 빈칸
        return '<li><a href="/find/trip?id=' + r.id + '"><span class="mn-d"><b>' + (+d[1]) + '.' + (+d[2]) + '</b><small>' + d[0] + '</small></span><span class="mn-m"><b>' + esc(r.ship) + '</b><small>' + esc(C.way(r)) + ' · ' + C.ntH(r) + '</small>' + (tag ? '<i>' + tag + '</i>' : '') + '</span><span class="mn-p"><b>' + (b && b.cur === 'KRW' ? '' : '약 ') + C.man(r.lo * FX) + '원</b><small>1인' + (cd ? ' · ' + esc(cd) : '') + '</small></span></a></li>';
      }).join('') + '</ul></div>';
    });
  }
  document.querySelectorAll('[data-mine]').forEach(function (b) { if (b.dataset.mine === 'news') news(b); else card(b); });
})();
