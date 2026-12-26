/* 크루즈 찾기 (2026-12-19): 검색 상자 → 모든 선택지 옆에 가격 → 하룻밤 요금 결과 카드.
   데이터는 빌드가 만든 /find/data.json 하나(사이트에 정리한 실제 일정만). 일정이 늘어도 이 파일은 그대로 쓴다. */
(function () {
  // ── 공통: 화면에 박힌 값 없이 /find/data.json 에서 매번 다시 계산한다(2026-12-19 대표 지시) ──
  // 오늘 = 한국 날짜(보는 사람의 기기가 다른 나라 시간이어도). 자정이 지나면 live.js 가 화면을 다시 연다
  var TODAY = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  var NBL = [['short', '5박 이하', 0, 5], ['mid', '6~9박', 6, 9], ['long', '10박 이상', 10, 999]];
  var CAB = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트' };
  var GROUPS = ['한국 출발', '일본 출발', '중국·대만·홍콩 출발', '동남아 출발', '미국·캐나다 출발', '유럽 출발', '그 밖의 출발'];  // 고정 허용: 출발 항구를 묶는 분류 이름(생성기와 같음). 일정이 없는 묶음은 안 나온다
  function cond(f) { return f.tax === null || f.tax === undefined ? (f.occ || '') : (f.occ ? f.occ + ' · ' : '') + (f.tax ? '세금 포함' : '세금 별도'); }
  function old(c) { return c && (Date.now() - new Date(c + 'T00:00:00').getTime()) > 7 * 864e5; }
  function $usd(a) { return '$' + Math.round(a).toLocaleString('en-US'); }
  // 화면 큰 값은 원화(data.json 의 자동 환율). 환율이 없을 때만 달러.
  var FX = 0;
  function $man(v) { var m = v / 10000; return (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('ko-KR') + '만'; }
  function $krw(a) { return FX ? $man(a * FX) + '원' : $usd(a); }
  function $won(v) { return '₩' + (Math.round(v / 100) * 100).toLocaleString('ko-KR'); }
  function $esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function sold(n) { return ' data-track="seller" data-seller="' + $esc(n) + '"'; }      // 판매처로 나가는 단추에 판매처 이름을 붙인다(live.js 가 읽는다)
  // 제휴가 켜진 판매처(x.af)만: 주소의 rel, 이름 옆 '광고', 목록 앞의 수수료 안내. 순서와 요금은 건드리지 않는다. 문장은 _build/affiliate.py 와 같다
  function rel(x) { return ' rel="' + (x && x.af ? 'sponsored noopener' : 'noopener noreferrer') + '"'; }
  function adTag(x) { return x && x.af ? '<i class="ad-tag">광고</i>' : ''; }
  function adNote(xs) {
    var ns = []; (xs || []).forEach(function (x) { if (x && x.af && ns.indexOf(x.n) < 0) ns.push(x.n); });
    return ns.length ? '<p class="affiliate-note ad-note"><b>광고</b> ' + $esc(ns.join('·')) + '에서 예약하면 크루즈알리미가 수수료를 받아요. 요금 순서는 수수료와 상관없어요.</p>' : '';
  }
  function kday(s) { if (!s) return ''; var p = s.slice(0, 10).split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일'; }
  // 여러 명이 한 방을 채울 때의 요금이면 그 조건(r.cd: '8인실·세금 별도'). 요금을 적는 곳마다 함께 적는다. 좁은 칸은 별표와 아래 설명
  // r.hd = 요금이 어제보다 갑자기 절반 아래나 두 배 위로 뛴 일정(catalog_guard.py). 목록에는 그대로 두고 최저가·추천 자리에서만 하루 뺀다
  function calm(rs) { var a = rs.filter(function (r) { return !r.hd; }); return a.length ? a : rs; }
  function byLo(a, b) { return (a.hd || 0) - (b.hd || 0) || a.lo - b.lo; }
  function minRow(rs) { var m = null; rs.forEach(function (r) { if (!m || byLo(r, m) < 0) m = r; }); return m; }
  function cdOf(x) { return x && x.on > 2 ? x.on + '인실' + (x.nt ? '·세금 별도' : '') : ''; }
  // 판매처 요금의 세금 조건. 자료에 없으면 빈 글자(지어내지 않는다)
  function taxOf(x) { return !x ? '' : (x.inc || []).indexOf('tax') > -1 || x.tx ? '세금 포함' : x.nt || x.tx === false ? '세금 별도' : ''; }
  // 요금이 정말 움직였나: 3%와 1만원을 모두 넘을 때만(1 내림, -1 오름, 0 거의 같음). 환율만으로도 1% 안팎 움직인다. price_log.py 의 '요금 내림'과 같은 기준
  function shift(a0, a1, won) { var d = a0 - a1; return Math.abs(d) >= a0 * .03 && Math.abs(d) * won >= 1e4 ? (d > 0 ? 1 : -1) : 0; }
  function roomFor(r, n) { var b = null; (r.fares || []).forEach(function (f) { if (f.won && f.on === n && (!b || f.won < b.won)) b = f; }); return b; }
  function cdLow(r) { return r && (r.cd || (r.tl === '세금 별도' ? r.tl : '')) || ''; }      // 최저 요금 옆에 적는 조건
  function cdMin(rs) { return cdLow(minRow(rs)); }
  // 휴대폰에는 작은 사진, 넓은 화면에는 큰 사진(episodes.py 의 photo_set 과 같다)
  function $set(u) { var b = $big(u); return b === u ? '' : ' srcset="' + $esc(u) + ' 480w, ' + $esc(b) + ' 960w" sizes="(max-width: 700px) 160px, 320px"'; }
  function $big(u) { return String(u || '').replace('-s.webp', '.webp').replace('/500px-', '/960px-'); }   // 작은 사진 주소 → 큰 사진 주소
  function cdTag(c) { return c ? '<small class="cd">' + $esc(c) + '</small>' : ''; }
  var STAR = '<p class="cd-note">* 여러 명이 한 방을 채울 때의 1인 요금, 세금 별도</p>';
  function starred(h) { return h.indexOf('*</') > -1 ? h + STAR : h; }
  function minAmt(rs) { var m = minRow(rs); return m ? m.lo : null; }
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
  var PHONE = matchMedia('(max-width: 759px)');

  // ── 찾는 상자(7장, 2026-12-23): 어디로 가요 → 어디서 타요 → 언제, 며칠 → 몇 명. 첫 화면과 결과 화면이 같이 쓴다 ──
  // 고른 값 D 의 칸 이름은 주소(/find?…)의 이름과 같다. '어디로'는 출발 항구가 아니라 들르는 곳·내리는 곳을 본다.
  var TO = ['via', 'cty', 'region', 'ship', 'line'], NEARM = {};
  // 고정 허용 시작: 지나가는 곳을 가리는 말, 영어·다른 표기로 친 이름을 알아듣는 사전(화면에 목록으로 나오지 않음)
  // 배에서 바라보기만 하는 곳(내리지 않음): 들르는 곳 수에서 뺀다
  var SCENIC = /해상 관광|경관 구간|통과\)|빙하|[ (]피오르|해협|사운드$|인사이드 패시지|엔디콧 암|^바다 위$/;
  // 영어로 친 이름 → 자료의 한국어 이름
  var EN = { okinawa: '오키나와', naha: '나하', ishigaki: '이시가키', tokyo: '도쿄', yokohama: '요코하마', osaka: '오사카', kobe: '고베', nagasaki: '나가사키', kagoshima: '가고시마', fukuoka: '후쿠오카', hakata: '하카타', sasebo: '사세보', hokkaido: '홋카이도', hakodate: '하코다테', otaru: '오타루',
    busan: '부산', incheon: '인천', jeju: '제주', korea: '대한민국', japan: '일본', china: '중국', taiwan: '대만', taipei: '지룽', keelung: '지룽', hongkong: '홍콩', shanghai: '상하이', singapore: '싱가포르', phuket: '푸켓', bali: '발리', vietnam: '베트남', thailand: '태국',
    alaska: '알래스카', seattle: '시애틀', vancouver: '밴쿠버', hawaii: '하와이', honolulu: '호놀룰루', miami: '마이애미', caribbean: '카리브', bahamas: '바하마', mexico: '멕시코', mediterranean: '지중해', barcelona: '바르셀로나', rome: '로마', athens: '아테네', santorini: '산토리니', venice: '베네치아', norway: '노르웨이', sydney: '시드니' };
  var KOALIAS = { 한국: '대한민국', 타이베이: '지룽', 타이페이: '지룽', 기륭: '지룽', 호주: '오스트레일리아', 터키: '튀르키예', 푸껫: '푸켓' };
  // 고정 허용 끝
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·()\-_,.'’‘"]/g, ''); }
  function goPorts(r) {
    if (r._go) return r._go;
    var o = []; (r.route || []).slice(1).concat(r.end && r.end !== r.port ? [r.end] : []).forEach(function (p) { if (p && p !== r.port && o.indexOf(p) < 0) o.push(p); });
    return (r._go = o);
  }
  // ALIAS: 예전에 쓰던 항구 이름 → 지금 이름(data.json 의 al). 옛 이름으로 쳐도, 옛 이름이 든 주소로 들어와도 찾아지게
  var IDX = [], IDXP = [], PLACES = {}, ALIAS = {};
  function buildIndex(rs, places, al) {
    var m = {}, pm = {}, stg = {}, old = {}, city = {}; PLACES = places || {}; ALIAS = al || {};
    Object.keys(ALIAS).forEach(function (a) { (old[ALIAS[a]] = old[ALIAS[a]] || []).push(a); });
    function add(M, k, v, sub, al) { if (!v) return; var id = k + '|' + v; if (!M[id]) M[id] = { k: k, v: v, vs: [v], sub: sub, main: norm(v), al: (al || []).filter(Boolean).map(norm), n: 0 }; M[id].n++; }
    function where(p) { return (PLACES[p] || []).filter(function (x) { return x && x !== p; }); }
    rs.forEach(function (r) {
      add(pm, 'port', r.port, where(r.port).join(' · '), where(r.port).concat(old[r.port]));
      goPorts(r).forEach(function (p) {
        var w = where(p); add(m, 'via', p, w.join(' · '), w.concat(old[p]));
        if (w.length > 1) { var g = stg[w[0]] = stg[w[0]] || {}; g[p] = (g[p] || 0) + 1; }
      });
      if (!r.rx) add(m, 'region', r.region, '지역'); (r.cty || []).forEach(function (c) { add(m, 'cty', c, '나라'); });
      add(m, 'ship', r.ship, '배 · ' + r.line, [r.se]); add(m, 'line', r.line, '선사', [r.line.replace('로얄', '로열')]);      // '로열캐리비안'이라고 쳐도 찾아지게
    });
    // 지방 이름 하나로 여러 항구: '오키나와현' = 나하·이시가키·미야코지마
    Object.keys(stg).forEach(function (s) {
      var ps = Object.keys(stg[s]).sort(function (a, b) { return stg[s][b] - stg[s][a]; }); if (ps.length < 2) return;
      m['set|' + s] = { k: 'via', v: s, vs: ps, set: 1, sub: ps.slice(0, 4).join(', ') + (ps.length > 4 ? ' 외 ' + (ps.length - 4) + '곳' : ''), main: norm(s), al: [], n: 0 };
    });
    // 도시 하나에 항구가 여럿: '방콕' = 방콕·램차방(방콕). 나라나 지방 이름이면 위에서 이미 묶였다
    Object.keys(m).forEach(function (k) {
      var x = m[k], t = x.k === 'via' && !x.set && !SCENIC.test(x.v) && /\(([^)]+)\)/.exec(x.v);
      if (t) t[1].split(/\s*[·,]\s*/).forEach(function (c) { if (c && !m['cty|' + c] && !m['region|' + c]) (city[c] = city[c] || []).push(x.v); });
    });
    Object.keys(city).forEach(function (c) {
      var ps = (m['via|' + c] ? [c] : []).concat(city[c]);
      if (ps.length < 2 || Object.keys(m).some(function (k) { return m[k].set && !m[k].city && m[k].main.indexOf(norm(c)) === 0; })) return;
      m['set|' + c] = { k: 'via', v: c, vs: ps, set: 1, city: 1, sub: ps.slice(0, 4).join(', ') + (ps.length > 4 ? ' 외 ' + (ps.length - 4) + '곳' : ''), main: norm(c), al: [], n: 0 };
    });
    Object.keys(m).forEach(function (k) { if (m[k].k === 'region' && m['cty|' + m[k].v]) delete m[k]; });
    IDX = Object.keys(m).map(function (k) { return m[k]; }); IDXP = Object.keys(pm).map(function (k) { return pm[k]; });
  }
  function words(s) {
    var n = norm(s), o = n ? [n] : [], add = function (x) { x = norm(x); if (x && o.indexOf(x) < 0) o.push(x); };
    if (KOALIAS[n]) add(KOALIAS[n]);
    if (/^[a-z]{3,}$/.test(n)) Object.keys(EN).forEach(function (k) { if (k.indexOf(n) === 0) add(EN[k]); });
    return o;
  }
  var KW = { cty: 0, region: 1, via: 2, ship: 3, line: 4, port: 0 };
  function lookup(list, s) {
    var ws = words(s); if (!ws.length) return [];
    return list.map(function (x) {
      var best = 9;
      ws.forEach(function (n) {
        var i = x.main.indexOf(n), k = x.main === n ? 0 : i === 0 ? 1 : i > 0 ? 3 : 9;
        x.al.forEach(function (y) { var j = y.indexOf(n); if (j === 0) k = Math.min(k, 2); else if (j > 0 && n.length > 1) k = Math.min(k, 4); });
        if (k < best) best = k;
      });
      return [x, best];
    }).filter(function (y) { return y[1] < 9; }).sort(function (a, b) { return a[1] - b[1] || (b[0].set || 0) - (a[0].set || 0) || KW[a[0].k] - KW[b[0].k] || b[0].n - a[0].n; }).map(function (y) { return y[0]; });
  }
  // 한두 글자 틀린 이름: 자모로 풀어 견준다(오키나아 → 오키나와). 찾은 결과로 치지 않고 '혹시 이 이름인가요?'로만 보여 준다
  function jamo(s) {
    var o = ''; norm(s).split('').forEach(function (c) {
      var u = c.charCodeAt(0) - 44032; if (u < 0 || u > 11171) { o += c; return; }
      o += String.fromCharCode(0x1100 + Math.floor(u / 588), 0x1161 + Math.floor(u % 588 / 28)) + (u % 28 ? String.fromCharCode(0x11a7 + u % 28) : '');
    }); return o;
  }
  function dist(a, b) {
    var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) { var d = p[0]; p[0] = i; for (j = 1; j <= b.length; j++) { var t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1)); d = t; } }
    return p[b.length];
  }
  function alike(list, s) {
    var a = jamo(s); if (a.length < 4) return [];
    return list.map(function (x) {
      var d = 99; [x.main].concat(x.set ? [x.main.replace(/(현|부|도|주)$/, '')] : [], x.al, x.k === 'ship' ? [norm(x.v.replace(/^\S+\s/, ''))] : []).forEach(function (y) { if (y) d = Math.min(d, dist(a, jamo(y))); }); return [x, d];
    }).filter(function (y) { return y[1] <= Math.max(1, Math.floor(a.length / 4)); }).sort(function (x, y) { return x[1] - y[1] || y[0].n - x[0].n; }).slice(0, 4).map(function (y) { return y[0]; });
  }
  var QC = {};
  function qSets(s) {
    if (QC[s]) return QC[s];
    var o = { via: {}, cty: {}, region: {}, ship: {}, line: {}, any: 0 }, ws = words(s), xs = lookup(IDX, s), same = xs.filter(function (x) { return (!x.set || x.city) && ws.indexOf(x.main) > -1; });
    // 똑같은 이름이 있으면 그것만(나가사키 → 나가사키현의 사세보는 넣지 않는다)
    (same.length ? same : xs).forEach(function (x) { x.vs.forEach(function (v) { o[x.k][v] = 1; }); o.any = 1; }); return (QC[s] = o);
  }
  function qHit(r, s) { var o = qSets(s); return !!(o.any && ((r.rg || [r.region]).some(function (g) { return o.region[g]; }) || o.ship[r.ship] || o.line[r.line] || goPorts(r).some(function (p) { return o.via[p]; }) || (r.cty || []).some(function (c) { return o.cty[c]; }))); }
  function toHit(r, k, v) { return k === 'via' ? goPorts(r).indexOf(v) > -1 : k === 'cty' ? (r.cty || []).indexOf(v) > -1 : k === 'region' ? r.rg.indexOf(v) > -1 : r[k] === v; }
  function dayNo(s) { return Math.round(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 864e5); }
  function fresh() { return { via: [], cty: [], region: [], ship: [], line: [], q: '', korea: false, port: [], near: false, month: [], day: '', flex: 0, nb: [], nmin: null, nmax: null, pax: 2 }; }
  function copyD(s) { var d = fresh(); Object.keys(d).forEach(function (k) { if (s[k] !== undefined) d[k] = Array.isArray(s[k]) ? s[k].slice() : s[k]; }); return d; }
  function wipe(D, part) {
    if (part === 'to') { TO.forEach(function (k) { D[k] = []; }); D.q = ''; }
    if (part === 'from') { D.port = []; D.korea = false; D.near = false; }
    if (part === 'when') { D.month = []; D.day = ''; D.flex = 0; }
    if (part === 'nights') { D.nb = []; D.nmin = D.nmax = null; }
    return D;
  }
  function hitD(r, D, skip) {
    if (skip !== 'to') {
      if (D.q && !qHit(r, D.q)) return false;
      for (var i = 0; i < TO.length; i++) { var k = TO[i]; if (D[k].length && !D[k].some(function (v) { return toHit(r, k, v); })) return false; }
    }
    if (skip !== 'from') {
      if (D.korea && !r.korea) return false;
      if (D.port.length && D.port.indexOf(r.port) < 0 && !(D.near && D.port.some(function (p) { return (NEARM[p] || []).some(function (n) { return n[0] === r.port; }); }))) return false;
    }
    if (skip !== 'when') { if (D.day) { if (Math.abs(dayNo(r.date) - dayNo(D.day)) > D.flex) return false; } else if (D.month.length && D.month.indexOf(r.date.slice(0, 7)) < 0) return false; }
    if (skip !== 'nights') {
      if (D.nb.length && !D.nb.map(nbObj).some(function (b) { return b && r.nights >= b[2] && r.nights <= b[3]; })) return false;
      if ((D.nmin !== null && r.nights < D.nmin) || (D.nmax !== null && r.nights > D.nmax)) return false;
    }
    return true;
  }
  function setName(vs) { var x = IDX.filter(function (y) { return y.set && y.vs.length === vs.length && y.vs.every(function (v) { return vs.indexOf(v) > -1; }); })[0]; return x ? x.v : ''; }
  function plus(a) { return a.length ? a[0] + (a.length > 1 ? ' 외 ' + (a.length - 1) : '') : ''; }
  function toName(D) {
    if (D.q) return '‘' + D.q + '’';
    var a = []; TO.forEach(function (k) { var s = k === 'via' && D[k].length > 1 ? setName(D[k]) : ''; a = a.concat(s ? [s] : D[k]); }); return plus(a);
  }
  function fromName(D) { return plus(D.port) || (D.korea ? '한국에서 타요' : ''); }
  function mName(m, all) { return (all || m.slice(0, 4) !== TODAY.slice(0, 4) ? m.slice(0, 4) + '년 ' : '') + (+m.slice(5)) + '월'; }
  function nName(D) {
    if (D.nb.length) return D.nb.map(function (k) { var b = nbObj(k); return b ? b[1] : ''; }).join(', ');
    if (D.nmin === null && D.nmax === null) return '';
    return D.nmin === null ? D.nmax + '박 이하' : D.nmax === null ? D.nmin + '박 이상' : D.nmin === D.nmax ? D.nmin + '박' : D.nmin + '~' + D.nmax + '박';
  }
  function whenName(D) { return [D.day ? kday(D.day) + (D.flex ? ' 앞뒤 ' + D.flex + '일' : '') : plus(D.month.map(function (m) { return mName(m); })), nName(D)].filter(Boolean).join(' · '); }
  function queryD(D) {
    var p = new URLSearchParams(); if (D.q) p.set('q', D.q);
    ['port'].concat(TO, ['month', 'nb']).forEach(function (k) { D[k].forEach(function (v) { p.append(k, v); }); });
    if (D.korea) p.set('korea', '1'); if (D.day) p.set('day', D.day); if (D.day && D.flex) p.set('flex', D.flex); if (D.near && D.port.length) p.set('near', '1');
    if (D.nmin !== null) p.set('nmin', D.nmin); if (D.nmax !== null) p.set('nmax', D.nmax); if (D.pax !== 2) p.set('pax', D.pax);
    return p.toString();
  }
  function num(n) { return n.toLocaleString('ko-KR'); }
  function goLabel(n) { return n ? '크루즈 ' + num(n) + '개 보기' : '아직 없어요 · 가까운 일정 보기'; }
  function line(d) { return '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; }
  // 받침에 맞춘 토씨: 나가사키는 / 부산은
  function bat(s) { var c = String(s).replace(/[^가-힣0-9a-zA-Z]/g, '').slice(-1), u = c.charCodeAt(0) - 44032; return u >= 0 && u <= 11171 ? u % 28 > 0 : /[013678lmnr]/i.test(c); }
  function eun(s) { return '‘' + s + '’' + (bat(s) ? '은' : '는'); }
  // 달력 한 장: 날마다 1인 최저가, 가장 싼 날만 초록
  // '가장 싼 날·달' 표시는 조건이 같은 것끼리만: 2인 1실 요금이 있으면 그 안에서, 모두 여러 명 방이면 그대로
  function fairLow(rs) { var a = rs.filter(function (r) { return !r.cd; }); return minAmt(a.length ? a : rs); }
  function calHtml(m, items, cur, link) {
    var by = {}, lo = null; items.forEach(function (r) { if (r.date.slice(0, 7) !== m) return; if (!by[r.date] || byLo(r, by[r.date].r) < 0) by[r.date] = { v: r.lo, r: r }; });
    lo = fairLow(Object.keys(by).map(function (k) { return by[k].r; }));
    var y = +m.slice(0, 4), mo = +m.slice(5), pad = (new Date(y, mo - 1, 1).getDay() + 6) % 7, n = new Date(y, mo, 0).getDate(), h = '<div class="dc">';
    '월화수목금토일'.split('').forEach(function (w) { h += '<span class="dc-w">' + w + '</span>'; });
    for (var i = 0; i < pad; i++) h += '<span></span>';
    for (var k = 1; k <= n; k++) {
      var ds = m + '-' + (k < 10 ? '0' : '') + k, x = by[ds];
      if (!x) { h += '<span class="dc-d">' + k + '</span>'; continue; }
      var inner = k + '<b>' + $krw(x.v).replace('원', '') + (x.r.cd ? '*' : '') + '</b>', c = 'dc-d has' + (x.v === lo ? ' is-low' : '');
      h += link ? '<a class="' + c + '" href="' + link(x.r) + '">' + inner + '</a>' : '<button type="button" class="' + c + '" data-day="' + ds + '" aria-pressed="' + (cur === ds) + '">' + inner + '</button>';
    }
    return starred(h + '</div>');
  }
  // 네 칸을 고르는 창: 휴대폰은 화면 전체, 컴퓨터는 칸 아래. 하나를 고르면 다음 칸이 열리고 단추의 개수가 바로 바뀐다
  var SQ = { box: null, skip: false };
  (function () {
    var D, step, base, done, typed = '', cur = -1, shown = [], NBD = [];
    var STEPS = [['to', '어디로 가요', '어디든'], ['from', '어디서 타요', '어디서든'], ['when', '언제, 며칠', '언제든'], ['pax', '몇 명', '2명']];
    function valOf(k, d) { return k === 'to' ? toName(d) : k === 'from' ? fromName(d) : k === 'when' ? whenName(d) : d.pax + '명'; }
    SQ.paint = function (d, n) {
      document.querySelectorAll('form.sq').forEach(function (f) {
        STEPS.forEach(function (s) {
          var b = f.querySelector('[data-sq="' + s[0] + '"]'), v = valOf(s[0], d); if (!b) return;
          b.querySelector('b').textContent = v || s[2]; b.classList.toggle('is-set', !!v && s[0] !== 'pax');
        });
        f.querySelector('.sq-go span').textContent = goLabel(n);
      });
      document.querySelectorAll('.sq-sum span').forEach(function (e) { e.innerHTML = STEPS.map(function (s) { return '<em>' + $esc(valOf(s[0], d) || s[2]) + '</em>'; }).join(''); });
    };
    function row(o) {
      var i = shown.push(o) - 1;
      return '<li role="option" id="sq-o' + i + '" aria-selected="false"' + (o.on ? ' class="is-on"' : '') + ' data-o="' + i + '"><span><b>' + $esc(o.t) + '</b>' + (o.s ? '<small>' + $esc(o.s) + '</small>' : '') + '</span><em>' +
        (o.n ? $krw(o.p) + '부터<small>' + (o.cd ? $esc(o.cd) + ' · ' : '') + num(o.n) + '개</small>' : '<small>아직 없어요</small>') + '</em></li>';
    }
    function rowOf(x, xs) {
      var hit = xs.filter(function (r) { return x.k === 'port' ? r.port === x.v : x.vs.some(function (v) { return toHit(r, x.k, v); }); });
      return { x: x, t: x.v + (x.city ? ' 모두' : ''), s: x.sub, n: hit.length, p: hit.length ? minAmt(hit) : 0, cd: cdMin(hit) };
    }
    function sail(r) {
      var i = shown.push({ r: r }) - 1;
      return '<li role="option" id="sq-o' + i + '" aria-selected="false" class="is-sail" data-o="' + i + '"><span><b>' + $esc(r.ship) + '</b><small>' + mName(r.date.slice(0, 7)) + ' ' + (+r.date.slice(8)) + '일 · ' + $esc(r.port) + ' 출발 · ' + ntH(r) + '</small></span><em>' + $krw(r.lo) + '<small>1인' + (r.cd ? ' · ' + r.cd : '') + '</small></em></li>';
    }
    function group(t, lis) { return lis.length ? '<li class="sq-h" role="presentation">' + t + '</li>' + lis.join('') : ''; }
    function none(t, s) { return '<li class="sq-none" role="presentation"><b>' + $esc(t) + '</b>' + (s ? '<span>' + s + '</span>' : '') + '</li>'; }
    function live(o) { return o.n; }
    function drawTo() {
      var xs = base.filter(function (r) { return hitD(r, D, 'to'); }), s = typed.trim(), h = '';
      if (!norm(s)) {
        // 바로 고르기: 첫 화면과 같은 기준으로 지금 조건에서 고른다(topPlaces)
        var top = topPlaces(xs, 7).map(function (c) { return IDX.filter(function (x) { return !x.set && x.k === c.k && x.v === c.v; })[0]; }).filter(Boolean).map(function (x) { return rowOf(x, xs); });
        var ps = IDX.filter(function (x) { return x.k === 'via' && !x.set && !SCENIC.test(x.v); }).sort(function (a, b) { return b.n - a.n; }).slice(0, 40).map(function (x) { return rowOf(x, xs); }).filter(live).sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
        return row({ all: 1, t: '어디든', s: '가는 곳을 정하지 않고 찾기', n: xs.length, p: xs.length ? minAmt(xs) : 0, cd: cdMin(xs), on: !toName(D) }) + group('바로 고르기', top.map(row)) + group('배가 많이 들르는 항구', ps.map(row));
      }
      var names = lookup(IDX, s).slice(0, 6).map(function (x) { return rowOf(x, xs); });
      if (names.length) {
        var all = xs.filter(function (r) { return qHit(r, s); }), seen = {};
        var sh = all.slice().sort(byLo).filter(function (r) { return !seen[r.ship] && (seen[r.ship] = 1); }).slice(0, 3);
        if (!all.length) h = none(eun(s) + ' 지금 고른 조건으로는 아직 없어요', '날짜나 타는 곳을 바꾸면 나올 수 있어요');
        h += group('이름', names.map(row)) + group('지금 있는 일정', sh.map(sail));
        if (all.length) h += row({ q: s, t: '‘' + s + '’ 모두 보기', n: all.length, p: minAmt(all), cd: cdMin(all) });
      } else h = none(eun(s) + ' 아직 없어요', '모아 둔 항구·나라·배·선사 이름에 없어요') + group('혹시 이 이름인가요?', alike(IDX, s).map(function (x) { return rowOf(x, xs); }).filter(live).map(row));
      // 친 이름이 타는 항구이기도 하면 따로 알려 준다(가는 곳과 섞지 않는다)
      var E = wipe(wipe(copyD(D), 'to'), 'from'), ys = base.filter(function (r) { return hitD(r, E); });
      return h + group('여기서 타는 배', lookup(IDXP, s).slice(0, 2).map(function (x) { var o = rowOf(x, ys); o.t = x.v + '에서 타요'; return o; }).filter(live).map(row));
    }
    function drawFrom() {
      var xs = base.filter(function (r) { return hitD(r, D, 'from'); }), s = typed.trim(), h, by = {};
      xs.forEach(function (r) {
        var o = by[r.port], a = r.lo;
        if (!o) o = by[r.port] = { x: { k: 'port', v: r.port, vs: [r.port] }, t: r.port, s: (PLACES[r.port] || []).filter(function (p) { return p !== r.port; }).join(' · '), n: 0, p: a, r: r, cd: r.cd, g: r.group, on: D.port.indexOf(r.port) > -1 };
        o.n++; if (byLo(r, o.r) < 0) { o.r = r; o.p = a; o.cd = r.cd; }
      });
      var mine = function (l) { return l.map(function (x) { return by[x.v]; }).filter(Boolean); };
      if (norm(s)) {
        var hit = lookup(IDXP, s), on = mine(hit);
        if (on.length) return on.slice(0, 12).map(row).join('');
        return none(s + '에서 타는 배는 ' + (hit.length ? '지금 고른 조건으로는 ' : '') + '아직 없어요') + group('혹시 이 이름인가요?', hit.length ? [] : mine(alike(IDXP, s)).map(row));
      }
      var kr = xs.filter(function (r) { return r.korea; }), ps = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; }), isKr = function (o) { return o.g === GROUPS[0]; }, krl = ps.filter(isKr);
      h = row({ all: 1, t: '어디서든', s: '타는 곳을 정하지 않고 찾기', n: xs.length, p: xs.length ? minAmt(xs) : 0, cd: cdMin(xs), on: !fromName(D) });
      if (kr.length) h += group('한국에서 타요', [row({ korea: 1, t: '한국 항구 모두', s: krl.map(function (o) { return o.t; }).join(', '), n: kr.length, p: minAmt(kr), cd: cdMin(kr), on: D.korea && !D.port.length })].concat(krl.map(row)));
      else h += none('한국에서 타는 배는 지금 고른 조건으로는 아직 없어요');
      GROUPS.slice(1).forEach(function (g) { h += group(g.replace(' 출발', ''), ps.filter(function (o) { return o.g === g; }).map(row)); });
      return h;
    }
    function chip(attr, on, label, n, off) { return '<button type="button" ' + attr + (off ? ' disabled' : '') + ' aria-pressed="' + on + '">' + label + (n === undefined ? '' : ' <small>' + num(n) + '개</small>') + '</button>'; }
    function drawWhen() {
      var xs = base.filter(function (r) { return hitD(r, D, 'when'); }), by = {}, low = {}, lo = fairLow(xs), y = '', star = {};
      xs.forEach(function (r) { var m = r.date.slice(0, 7), o = low[m]; if (!o || byLo(r, o) < 0) { low[m] = r; by[m] = r.lo; star[m] = r.cd ? '*' : ''; } });
      var m0 = D.day ? D.day.slice(0, 7) : D.month.length === 1 ? D.month[0] : '', ns = base.filter(function (r) { return hitD(r, D, 'nights'); });
      var h = '<h3>며칠</h3><div class="sq-chips">' + chip('data-n=""', !nName(D), '며칠이든', ns.length) +
        NBD.map(function (b) { var c = ns.filter(function (r) { return r.nights >= b[2] && r.nights <= b[3]; }).length; return chip('data-n="' + b[0] + '"', D.nb.indexOf(b[0]) > -1, b[1], c, !c); }).join('') + '</div>' +
        '<h3>언제</h3><div class="sq-chips">' + chip('data-m=""', !D.month.length && !D.day, '언제든', xs.length) + '</div>';
      uniq(ALL, function (r) { return r.date.slice(0, 7); }).sort().forEach(function (m) {
        if (m.slice(0, 4) !== y) { h += (y ? '</div>' : '') + '<p class="sq-y">' + m.slice(0, 4) + '년</p><div class="sq-ms">'; y = m.slice(0, 4); }
        h += '<button type="button" data-m="' + m + '"' + (by[m] ? (by[m] === lo ? ' class="is-low"' : '') : ' class="is-no"') + ' aria-pressed="' + (m0 === m) + '">' + (+m.slice(5)) + '월<b>' + (by[m] ? $krw(by[m]).replace('원', '') + star[m] : '없음') + '</b></button>';
        if (m !== m0) return;
        h += '<div class="sq-cal"><p class="sq-cap">' + (D.day ? kday(D.day) + '을 골랐어요. 다시 누르면 ' + mName(m) + ' 전체예요' : mName(m) + ' 전체를 골랐어요. 날을 누르면 좁혀져요') + '</p>' + calHtml(m, xs, D.day) +
          (D.day ? '<div class="sq-chips">' + [[0, '이 날만'], [3, '앞뒤 3일'], [7, '앞뒤 7일']].map(function (f) { return chip('data-flex="' + f[0] + '"', D.flex === f[0], f[1], xs.filter(function (r) { return Math.abs(dayNo(r.date) - dayNo(D.day)) <= f[0]; }).length); }).join('') + '</div>' : '') + '</div>';
      });
      h += '</div>'; return h.indexOf('*</') > -1 && h.indexOf(STAR) < 0 ? h + STAR : h;
    }
    function drawPax() { return '<div class="sq-chips sq-pax">' + [1, 2, 3, 4].map(function (n) { return chip('data-pax="' + n + '"', D.pax === n, n + '명'); }).join('') + '</div><p class="sq-cap">요금은 모두 1인 금액이고, 고른 사람 수만큼 합계를 함께 보여 드려요</p>'; }
    function foot() {
      var t = typed.trim(), byText = step === 'to' && norm(t);
      SQ.box.querySelector('.sq-go span').textContent = goLabel(base.filter(function (r) { return byText ? hitD(r, D, 'to') && qHit(r, t) : hitD(r, D); }).length);
      STEPS.forEach(function (s) { var b = SQ.box.querySelector('[data-tab="' + s[0] + '"]'); if (s[0] === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); b.querySelector('b').textContent = valOf(s[0], D) || s[2]; });
    }
    function body() {
      shown = []; cur = -1;
      SQ.box.querySelector('.sq-b').innerHTML = step === 'to' || step === 'from' ? '<ul class="sq-l" id="sq-l" role="listbox" aria-label="고를 수 있는 곳">' + (step === 'to' ? drawTo() : drawFrom()) + '</ul>' : step === 'when' ? drawWhen() : drawPax();
      foot();
    }
    function draw() {
      var ph = step === 'to' ? '항구·나라·배 이름을 쳐 보세요' : '타는 항구 이름을 쳐 보세요';
      typed = step === 'to' ? D.q : '';
      SQ.box.querySelector('.sq-t').innerHTML = step === 'to' || step === 'from' ? '<label class="sq-in">' + line('M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M20 20l-4.5-4.5') + '<span class="sr">' + ph + '</span><input type="text" role="combobox" aria-expanded="true" aria-controls="sq-l" aria-autocomplete="list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="' + ph + '" value="' + $esc(typed) + '"></label>' : '';
      body(); SQ.box.querySelector('.sq-b').scrollTop = 0; place();
    }
    function place() {
      var f = document.querySelector('form.sq'); if (PHONE.matches || !f || !f.offsetParent) { SQ.box.style.cssText = ''; return; }
      var a = f.querySelector('[data-sq="' + step + '"]').getBoundingClientRect(), w = step === 'when' ? 620 : 480;
      SQ.box.style.cssText = 'width:' + w + 'px;left:' + Math.max(16, Math.min(a.left, innerWidth - w - 24)) + 'px;top:' + (f.getBoundingClientRect().bottom + scrollY + 8) + 'px';
    }
    function focusIn() { var x = SQ.box.querySelector('.sq-in input') || SQ.box.querySelector('.sq-b button[aria-pressed="true"]') || SQ.box.querySelector('.sq-go'); x.focus({ preventScroll: true }); }
    // 고르고 나면 다음 칸. 휴대폰은 자판이 목록을 가리지 않게 글자 칸에 자동으로 들어가지 않는다
    function next() { step = step === 'to' ? 'from' : 'when'; draw(); if (!PHONE.matches) focusIn(); else SQ.box.querySelector('.sq-go').focus({ preventScroll: true }); }
    function choose(o) {
      if (!o) return;
      if (o.r) { location.replace('/find/trip?id=' + o.r.id + (D.pax !== 2 ? '&pax=' + D.pax : '')); return; }
      if (step === 'to') {
        wipe(D, 'to');
        if (o.x && o.x.k === 'port') { wipe(D, 'from'); D.port = [o.x.v]; step = 'from'; } else if (o.q) D.q = o.q; else if (o.x) D[o.x.k] = o.x.vs.slice();
      } else { wipe(D, 'from'); if (o.x) D.port = [o.x.v]; else if (o.korea) D.korea = true; }
      next();
    }
    function finish() { var t = typed.trim(), d = D; if (step === 'to' && norm(t) && t !== D.q) { wipe(D, 'to'); D.q = t; } SQ.hide(); done(d); }
    SQ.hide = function () { if (!SQ.box) return; SQ.box.remove(); SQ.scrim.remove(); SQ.box = null; document.body.classList.remove('fd-lock'); if (SQ.from) SQ.from.focus({ preventScroll: true }); };
    SQ.close = function () { if (!SQ.box) return; if (history.state && history.state.sq) history.back(); else SQ.hide(); };
    SQ.open = function (s, d, rs, cb, from) {
      D = copyD(d); step = s; base = rs; done = cb; SQ.from = from; if (!NBD.length) NBD = nbBands(ALL);
      SQ.scrim = document.createElement('div'); SQ.scrim.className = 'sq-scrim'; document.body.appendChild(SQ.scrim); SQ.scrim.addEventListener('click', SQ.close);
      var b = SQ.box = document.createElement('div'); b.className = 'sq-p'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.setAttribute('aria-label', '크루즈 찾기 조건');
      b.innerHTML = '<div class="sq-top"><button type="button" class="sq-x" data-x aria-label="닫기">' + line('M6 6l12 12M18 6 6 18') + '</button><div class="sq-tabs">' + STEPS.map(function (x) { return '<button type="button" data-tab="' + x[0] + '"><small>' + x[1] + '</small><b></b></button>'; }).join('') + '</div></div><div class="sq-t"></div><div class="sq-b"></div><div class="sq-f"><button type="button" class="sq-go"><span></span></button></div>';
      document.body.appendChild(b); if (PHONE.matches) document.body.classList.add('fd-lock');
      history.pushState({ sq: 1 }, '', location.href); draw(); focusIn();
      function toCal() { var c = b.querySelector('.sq-cal'); if (c) c.scrollIntoView({ block: 'nearest' }); }
      b.addEventListener('click', function (ev) {
        var x = ev.target.closest('button,[data-o]'); if (!x) return; var t = x.dataset;
        if (t.x !== undefined) SQ.close();
        else if (x.classList.contains('sq-go')) finish();
        else if (t.tab) { step = t.tab; draw(); focusIn(); }
        else if (t.o) choose(shown[+t.o]);
        else if (t.m !== undefined) { var same = !D.day && D.month[0] === t.m; wipe(D, 'when'); if (t.m && !same) D.month = [t.m]; body(); toCal(); }
        else if (t.day) { var on = D.day === t.day, m = t.day.slice(0, 7); wipe(D, 'when'); D.month = [m]; if (!on) D.day = t.day; body(); toCal(); }
        else if (t.flex) { D.flex = +t.flex; body(); toCal(); }
        else if (t.n !== undefined) { var was = D.nb[0] === t.n; wipe(D, 'nights'); if (t.n && !was) D.nb = [t.n]; body(); }
        else if (t.pax) { D.pax = +t.pax; body(); }
      });
      b.addEventListener('input', function (ev) { typed = ev.target.value; if (step === 'to' && D.q && !norm(typed)) D.q = ''; body(); b.querySelector('.sq-b').scrollTop = 0; });
      b.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') { SQ.close(); return; }
        if (ev.key === 'Tab') {
          var fs = [].filter.call(b.querySelectorAll('button:not(:disabled),input'), function (e) { return e.offsetParent; }), a = fs[0], z = fs[fs.length - 1];
          if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); } else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); } return;
        }
        if (ev.isComposing || ev.target.tagName !== 'INPUT') return;        // 한글 조합 중 엔터는 글자 확정
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault(); if (!shown.length) return;
          cur = ev.key === 'ArrowDown' ? (cur + 1) % shown.length : cur <= 0 ? shown.length - 1 : cur - 1;
          b.querySelectorAll('[data-o]').forEach(function (l) { var on = +l.dataset.o === cur; l.setAttribute('aria-selected', on); if (on) l.scrollIntoView({ block: 'nearest' }); });
          ev.target.setAttribute('aria-activedescendant', 'sq-o' + cur);
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          if (cur >= 0) choose(shown[cur]); else if (step === 'to' || !norm(typed)) finish(); else if (!b.querySelector('.sq-none')) choose(shown[0]);
        }
      });
    };
    addEventListener('resize', function () { if (SQ.box) place(); });
    // 뒤로 가기는 창만 닫는다
    addEventListener('popstate', function () { if (SQ.box) { SQ.hide(); SQ.skip = true; setTimeout(function () { SQ.skip = false; }, 0); } });
  })();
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
    var lows = {}, hs = {}, cnt = {}, vis = [];
    rs.forEach(function (r) { var m = r.date.slice(0, 7); cnt[m] = (cnt[m] || 0) + 1; var v = r.lo, h = r.hd || 0; if (r._amt !== undefined) v = r._amt; if (lows[m] === undefined || h < hs[m] || (h === hs[m] && v < lows[m])) { lows[m] = v; hs[m] = h; } });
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
    // 고르는 칸도 자료에서: 예산은 요금 분포, 박수는 일정 분포, 스타일의 나라는 지금 배가 많이 가는 나라
    var ws = rs.map(function (r) { return r.lo * FX / 1e4; }).sort(function (a, b) { return a - b; }), cuts = [];
    [.1, .25, .4, .55, .7, .85].forEach(function (p) { var v = ws[Math.floor((ws.length - 1) * p)] || 0, s = v < 100 ? 10 : v < 500 ? 50 : 100, c = Math.ceil(v / s) * s; if (c && cuts.indexOf(c) < 0) cuts.push(c); });
    var kq = parseInt(q.get('kmax'), 10); if (kq > 0 && cuts.indexOf(kq) < 0) cuts.push(kq);
    F.kmax.insertAdjacentHTML('beforeend', cuts.sort(function (a, b) { return a - b; }).map(function (c) { return '<option value="' + c + '">' + num(c) + '만원까지</option>'; }).join(''));
    var NB = nbBands(rs), nq = nbObj(q.get('nights')); if (nq && !NB.some(function (b) { return b[0] === nq[0]; })) NB.push(nq);
    F.nights.insertAdjacentHTML('beforeend', NB.map(function (b) { return '<option value="' + b[0] + '">' + b[1] + '</option>'; }).join(''));
    var nights = rs.filter(function (r) { return !r.ct; }).map(function (r) { return r.lo * FX / 1e4 / (r.nights || 1); }).sort(function (a, b) { return a - b; }), low = Math.max(1, Math.round(nights[Math.floor(nights.length / 4)] || 0));
    var land = topPlaces(rs, 9).filter(function (c) { return c.k === 'cty'; })[0], ALLB = nbBands(rs), b0 = ALLB[0], b1 = ALLB[ALLB.length - 1];
    var ST = {
      noflight: ['비행기 없이(한국 왕복)', function (r) { return r.korea && r.end === r.port; }, function (u) { u.set('korea', '1'); u.set('trip', 'round'); }],
      short: b0 && ['짧게 ' + b0[3] + '박 이하', function (r) { return r.nights <= b0[3]; }, function (u) { u.set('nmax', Math.min(b0[3], +(u.get('nmax') || b0[3]))); }],
      cty: land && [land.v + ' 들르는', function (r) { return toHit(r, 'cty', land.v); }, function (u) { u.set('cty', land.v); }],
      long: b1 && b1 !== b0 && ['길게 ' + b1[2] + '박 이상', function (r) { return r.nights >= b1[2]; }, function (u) { u.set('nmin', Math.max(b1[2], +(u.get('nmin') || b1[2]))); }],
      cheapnight: FX && ['하룻밤 ' + num(low) + '만원 아래', function (r) { return !r.ct && r.nights && r.lo * FX / 1e4 / r.nights < low; }, function (u) { u.set('sort', 'night'); }]
    };
    document.querySelector('[data-st]').innerHTML = Object.keys(ST).filter(function (k) { return ST[k] && rs.some(ST[k][1]); }).map(function (k) { return '<button type="button" class="st" data-style="' + k + '" aria-pressed="false">' + $esc(ST[k][0]) + '</button>'; }).join('');
    Object.keys(F).forEach(function (k) { if (q.get(k) && [].some.call(F[k].options, function (o) { return o.value === q.get(k); })) F[k].value = q.get(k); });
    if (q.get('style')) document.querySelectorAll('.st').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.style === (q.get('style') === 'japan' ? 'cty' : q.get('style'))); });
    function draw() {
      var on = document.querySelector('.st[aria-pressed="true"]'), sty = on ? on.dataset.style : '', n = nbObj(F.nights.value), u = new URLSearchParams(), v = new URLSearchParams();
      var xs = rs.filter(function (r) {
        return (!F.month.value || r.date.slice(0, 7) === F.month.value) && (!F.kmax.value || r.lo * FX / 1e4 <= +F.kmax.value) &&
          (!n || (r.nights >= n[2] && r.nights <= n[3])) && (!sty || ST[sty][1](r));
      });
      if (F.month.value) u.set('month', F.month.value); if (F.kmax.value) u.set('kmax', F.kmax.value);
      if (n) { u.set('nmin', n[2]); u.set('nmax', n[3]); }
      if (sty) ST[sty][2](u);
      ANYQ = u.toString() ? '&' + u.toString() : '';
      Object.keys(F).forEach(function (k) { if (F[k].value) v.set(k, F[k].value); }); if (sty) v.set('style', sty);
      history.replaceState(history.state, '', location.pathname + (v.toString() ? '?' + v : ''));
      regionCards(xs, box);
      if (mb) monthCards(xs, mb, false);
      sum.textContent = xs.length ? '지역 ' + box.children.length + '곳 · 출발일 ' + xs.length.toLocaleString('ko-KR') + '개 · ' + $krw(minAmt(xs)) + '부터' + (cdMin(xs) ? '(' + cdMin(xs) + ')' : '') : '이 조건에 맞는 출발일이 없어요. 예산이나 박수를 넓혀 보세요.';
    }
    fm.addEventListener('change', draw);
    document.querySelectorAll('.st').forEach(function (b) { b.addEventListener('click', function () { var on = b.getAttribute('aria-pressed') !== 'true'; document.querySelectorAll('.st').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); b.setAttribute('aria-pressed', on); draw(); }); });
    draw();
  }
  function regionCards(rs, box) {
    var top = 'rest' in box.dataset ? topPlaces(rs).map(function (c) { return c.v; }) : [];   // 첫 화면: 바로 찾아보기에 나온 곳은 뺀다
    var by = {}; rs.forEach(function (r) { r.rg.forEach(function (g) { (by[g] = by[g] || []).push(r); }); });
    if (top.length) delete by['그 밖의 지역'];      // 여행지 이름이 아니라서 첫 화면에는 두지 않는다
    if (Object.keys(by).length > top.length) top.forEach(function (v) { delete by[v]; });
    var used = {}, regs = Object.keys(by).sort(function (a, b) { return (a === '그 밖의 지역') - (b === '그 밖의 지역') || minAmt(by[a]) - minAmt(by[b]); });
    box.innerHTML = regs.map(function (reg) {
      var xs = by[reg].slice().sort(byLo);
      var shot = xs.filter(function (x) { return x.photo && !used[x.photo]; })[0] || xs.filter(function (x) { return x.photo; })[0];
      if (shot) used[shot.photo] = 1;
      var ports = uniq(xs, function (x) { return x.port; }).sort().slice(0, 3).map($esc).join(', ');
      return '<li class="rc"><a href="/find?region=' + encodeURIComponent(reg) + ANYQ + '"><span class="rc-ph">' +
        (shot ? '<img src="' + shot.photo + '"' + ('rest' in box.dataset ? '' : $set(shot.photo)) + ' alt="" width="1200" height="800" loading="lazy" decoding="async"><small>' + $esc(shot.ps || shot.ship) + '</small>' : '<span class="rc-none" aria-hidden="true">' + SHIP() + '</span>') +
        '</span><span class="rc-t"><b>' + $esc(reg) + '</b><span>일정 ' + xs.length + '개' + (top.length ? '' : ' · ' + ports + ' 출발') + '</span></span><span class="rc-p"><small>최저</small><b>' + $krw(xs[0].lo) + '부터</b>' + cdTag(cdLow(xs[0])) + '</span></a></li>';
    }).join('');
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
    ps.sort(function (a, b) { return (a.hd || 0) - (b.hd || 0) || a.sel[0].krw - b.sel[0].krw || (a.date < b.date ? -1 : 1); });
    var byShip = {}, grp = [];
    ps.forEach(function (p) { var k = p.ship + '|' + p.nights + '|' + (p.to || []).join(); if (!byShip[k]) { byShip[k] = []; grp.push(byShip[k]); } byShip[k].push(p); });   // 1박과 2박, 가는 곳이 다른 상품이 한 줄에 섞이지 않게
    var max = +(box.dataset.pk || 0), more = max && grp.length > max, seen = {};
    // 첫 화면처럼 몇 개만 보일 때는 출발 항구가 겹치지 않는 것부터(같은 항구는 뒤로). 안의 순서는 요금 순 그대로
    if (max) { var pseen = {}, firsts = [], rest = []; grp.forEach(function (g) { (pseen[g[0].port] ? rest : firsts).push(g); pseen[g[0].port] = 1; }); grp = firsts.concat(rest); }
    box.innerHTML = grp.slice(0, max || grp.length).map(function (g) {
      var p = g[0], b = p.sel[0], d = new Date(p.date + 'T00:00:00');
      var src = p.photo && !seen[p.photo] ? p.photo : ''; if (src) seen[src] = 1;
      var photo = src ? '<img src="' + src + '" alt="" width="480" height="320" loading="lazy" decoding="async">' : '';
      var dates = g.length > 1 ? '<details class="fd-opt fd-dt"><summary>출발일 ' + g.length + '개 · ' + $man(b.krw) + '원부터</summary><ul>' + g.slice().sort(function (a, c) { return a.date < c.date ? -1 : 1; }).map(function (q) {
        var dq = new Date(q.date + 'T00:00:00'), x = q.sel[0];
        return '<li' + (q === p ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + (dq.getMonth() + 1) + '.' + dq.getDate() + ' ' + PKW[(dq.getDay() + 6) % 7] + '</b><span>' + $esc(x.n) + adTag(x) + '</span></span>' +
          '<span class="fd-opt-p"><b>' + $man(x.krw) + '원' + (x.from ? '~' : '') + '</b></span>' +
          (x.u ? '<a class="fd-opt-b" href="' + $esc(x.u) + '" target="_blank"' + rel(x) + sold(x.n) + '>선택</a>' : '') + '</li>';
      }).join('') + '</ul></details>' : '';
      var others = p.sel.length > 1 ? '<details class="fd-opt"><summary>여행사 ' + p.sel.length + '곳</summary><ul>' + p.sel.map(function (x, i) {
        return '<li' + (i === 0 ? ' class="is-low"' : '') + '><span class="fd-opt-s"><b>' + $esc(x.n) + adTag(x) + '</b>' +
          (x.st && x.st !== '예약가능' ? '<em class="fd-opt-st">' + $esc(x.st) + '</em>' : '') +
          '<span class="fd-opt-i">' + x.inc.map(function (k) { return '<i title="' + (PKINC[k] || k) + '">' + ic(k, 14) + '<span>' + (PKINC[k] || k) + '</span></i>'; }).join('') + '</span></span>' +
          '<span class="fd-opt-p"><b>' + Math.round(x.krw).toLocaleString('ko-KR') + '원' + (x.from ? '~' : '') + '</b></span>' +
          (x.u ? '<a class="fd-opt-b" href="' + $esc(x.u) + '" target="_blank"' + rel(x) + sold(x.n) + '>선택</a>' : '') + '</li>';
      }).join('') + '</ul></details>' : '';
      return '<li class="fd-row pk-row' + (src ? '' : ' no-ph') + '"><a class="fd-card" href="' + $esc(b.u) + '" target="_blank"' + rel(b) + sold(b.n) + '>' +
        '<span class="fd-ph">' + photo + '<span class="fd-tag"><b>' + $man(b.krw) + '</b><small>원' + (b.from ? '~' : '') + '</small><span>1인 · 패키지</span></span>' +
        (p.sel.length > 1 ? '<span class="fd-cnt">' + p.sel.length + '곳 비교</span>' : '') + '</span>' +
                '<span class="fd-m"><b class="fd-ship">' + $esc(p.ship) + '</b>' +
        '<span class="fd-when">' + ic('cal', 14) + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + PKW[(d.getDay() + 6) % 7] + '<i></i>' + (p.nights ? ic('moon', 14) + p.nights + '박<i></i>' : '') + ic('pin', 14) + $esc(p.port) + '</span>' +
        '<span class="fd-by">' + [(p.to || []).slice(0, 4).map(function (x) { return x.replace(/\(.*?\)/g, '').trim(); }).join('·'), b.rn ? b.rn + '인 1실 기준' : '', b.n].filter(Boolean).map($esc).join(' · ') + adTag(b) + '</span></span>' +
        '<span class="fd-go">선택하기' + ic('go', 16) + '</span></a>' + dates + others + '</li>';
    }).join('');
    var nh = adNote([].concat.apply([], ps.map(function (p) { return p.sel; }))), nb = box.parentNode.querySelector('[data-ad-note]');
    if (nh && !nb) { nb = document.createElement('div'); nb.setAttribute('data-ad-note', ''); box.parentNode.insertBefore(nb, box); }
    if (nb) nb.innerHTML = nh;
    var mb = box.parentNode.querySelector('[data-pk-more]');
    if (mb) { mb.hidden = !more; mb.onclick = function () { box.dataset.pk = '0'; pkCards(list, box); }; }
  }
  // 메인 바로 찾기 칩(스카이스캐너 '어디든지'처럼 한 번에 결과로): 한국 출발 항구 → 가장 많은 지역 → 패키지
  function median(rs) { var v = rs.map(function (r) { return r.lo; }).sort(function (a, b) { return a - b; }); return v.length ? v[Math.floor(v.length / 2)] : 0; }
  // 바로 찾아보기: 누르면 조건이 채워진 결과. 첫 단추는 한국에서 타는 배, 나머지는 그날 자료로 고른다(이름을 적어 두지 않는다)
  // 기준: 오늘부터 120일 안에 떠나는 일정이 많은 지역부터. 다섯 칸이 안 차면 180일, 365일로 넓힌다.
  // 10개가 안 되는 곳은 빼고, 이미 고른 곳과 3분의 2 넘게 겹치면 같은 곳으로 보고 뺀다(예: 멕시코 일정은 대부분 카리브 일정).
  var QK_N = 5, QK_MIN = 10, QK_SAME = 2 / 3, QK_DAYS = [120, 180, 365], QK_NOT = /^(한국 출발|기타|그 밖의 지역)$/;
  function topPlaces(rs, max, day) {
    max = max || QK_N;
    var ctys = {}, out = [], t0 = day || dayNo(TODAY); rs.forEach(function (r) { (r.cty || []).forEach(function (c) { ctys[c] = 1; }); });
    // 지역 이름이 나라 이름이면(일본) 검색창과 똑같이 그 나라에 들르는 일정을 모두 센다
    var cand = uniq(rs, function (r) { return r.region; }).filter(function (v) { return v && !QK_NOT.test(v); }).map(function (v) { return { k: ctys[v] ? 'cty' : 'region', v: v }; });
    QK_DAYS.forEach(function (days) {
      if (out.length >= max) return;
      var near = rs.filter(function (r) { return dayNo(r.date) - t0 <= days; });
      cand.forEach(function (c) { c.xs = near.filter(function (r) { return toHit(r, c.k, c.v); }); });
      cand.slice().sort(function (a, b) { return b.xs.length - a.xs.length || (a.v < b.v ? -1 : 1); }).forEach(function (c) {
        if (out.length >= max || out.indexOf(c) > -1 || c.xs.length < QK_MIN) return;
        if (out.some(function (o) { return c.xs.filter(function (r) { return toHit(r, o.k, o.v); }).length > QK_SAME * Math.min(c.xs.length, o.xs.length); })) return;
        out.push(c);
      });
    });
    return out;
  }
  // 오늘의 추천: 여행지마다 '소식'을 자료로 세고 요금 내림 → 새로 들어옴 → 곧 출발 순서로 고른다. 소식이 없으면 가장 많이 떠나는 달.
  // 여행지를 세 조로 나눠 날마다 한 조에서만 고른다: 같은 곳이 이틀 이어지지 않고, 저장하는 것도 없다. 여행지 목록이 바뀌는 날을 위해 어제 고른 곳도 한 번 더 뺀다.
  var PAST = [], PP = {}, NEWS = 7, SOON = 14, SPAN = ['', '하루', '이틀', '사흘', '나흘', '닷새', '엿새', '이레'], TAG = { drop: '요금 내림', fresh: '새로 들어옴', soon: '곧 출발' };
  function news(xs, t0) {
    var o = {}, dr = xs.filter(function (r) {
      var x = r.sel && r.sel[0]; if (!r.dr || !x || !x.krw || cdOf(x) || dayNo(r.date) < t0 + NEWS) return false;
      var a = dayNo(r.dr[0]), z = dayNo(x.at || r.checked), cut = 1 - x.krw / r.dr[1];
      return z > a && z <= t0 && t0 - a <= NEWS && cut <= .3;      // 3분의 1 가까이 뛰면 방 종류가 바뀐 것일 수 있어 큰 글씨로 말하지 않는다
    }).sort(function (a, b) { return a.sel[0].krw / a.dr[1] - b.sel[0].krw / b.dr[1]; });
    if (dr.length) o.drop = { w: 1 - dr[0].sel[0].krw / dr[0].dr[1], r: dr[0] };
    var nw = xs.filter(function (r) { if (!r.nw) return false; var n = dayNo(r.nw); return n <= t0 && t0 - n <= NEWS && dayNo(r.date) >= n + SOON; });
    if (nw.length > 2) o.fresh = { w: nw.length, d: nw.map(function (r) { return r.nw; }).sort() };
    var go = xs.filter(function (r) { var n = dayNo(r.date) - t0; return n >= 0 && n <= SOON; }).length;
    if (go > 2) o.soon = { w: go };
    return o;
  }
  function dayPick(ps, t, not) {
    var n = Math.min(3, ps.length), one = null; ps = ps.slice().sort(function (a, b) { return a.v < b.v ? -1 : 1; });
    ps.forEach(function (p) { p.nx = news(p.xs, t); });
    var c = ps.filter(function (p, i) { return i % n === t % n && p.v !== not; }); if (!c.length) c = ps.filter(function (p) { return p.v !== not; }); if (!c.length) c = ps;
    ['drop', 'fresh'].forEach(function (k) { var x = !one && c.filter(function (p) { return p.nx[k]; }).sort(function (a, b) { return b.nx[k].w - a.nx[k].w; })[0]; if (x) one = { p: x, k: k }; });
    if (one) return one;
    var x = c[Math.floor(t / n) % c.length]; return { p: x, k: x.nx.soon ? 'soon' : '' };      // 큰 소식이 없는 날은 조 안에서 번갈아
  }
  function placesOn(rs, t) {
    if (t !== dayNo(TODAY)) rs = PAST.filter(function (r) { return dayNo(r.date) >= t; });      // 지난날은 그날 보이던 목록으로 센다
    var ko = { v: '한국 출발', t: '한국에서 타요', q: 'korea=1', xs: rs.filter(function (r) { return r.korea; }) };
    return topPlaces(rs, 0, t).map(function (c) { return { v: c.v, t: c.v, q: c.k + '=' + encodeURIComponent(c.v), xs: rs.filter(function (r) { return toHit(r, c.k, c.v); }) }; }).concat(ko.xs.length ? [ko] : []);
  }
  function whyOf(h) {
    var n = h.p.nx[h.k], q = h.p.q, r;
    if (h.k === 'drop') {
      r = n.r; var x = r.sel[0], days = dayNo(x.at || r.checked) - dayNo(r.dr[0]);
      return ['/find/trip?id=' + r.id, r.ship + ' ' + kday(r.date) + ' 출발, ' + (SPAN[days] || days + '일') + ' 사이 1인 ' + (x.cur === 'KRW' ? '' : '약 ') + $man(r.dr[1] - x.krw) + '원 내렸어요'];
    }
    if (h.k === 'fresh') return ['/find?' + q, (n.d[0] === n.d[n.d.length - 1] ? kday(n.d[0]) : kday(n.d[0]) + '부터 ' + kday(n.d[n.d.length - 1]) + '까지') + ' 새 일정 ' + num(n.w) + '개가 들어왔어요'];
    if (h.k === 'soon') return ['/find?' + q + '&sort=date', '앞으로 2주 안에 ' + num(n.w) + '개가 떠나요'];
    var by = {}; h.p.xs.forEach(function (o) { var m = o.date.slice(0, 7); by[m] = (by[m] || 0) + 1; });
    var m = Object.keys(by).sort(function (a, b) { return by[b] - by[a] || (a < b ? -1 : 1); })[0];
    return ['/find?' + q + '&month=' + m, mName(m) + '에 가장 많이 떠나요, ' + num(by[m]) + '개'];
  }
  function pickOn(rs, t, back) { return dayPick(placesOn(rs, t), t, back ? pickOn(rs, t - 1, back - 1).p.v : ''); }
  function quick(rs, box) {
    var t = dayNo(TODAY), ps = placesOn(rs, t);
    box.closest('section').hidden = !ps.length; if (!ps.length) return;
    var h = dayPick(ps, t, pickOn(rs, t - 1, 3).p.v), left = ps.filter(function (p) { return p !== h.p; }).sort(function (a, b) { return b.xs.length - a.xs.length; });
    // 딱지: 종류마다 가장 두드러진 한 곳에만, 칸마다 하나. 큰 칸의 이유와 같은 종류는 다시 붙이지 않는다
    Object.keys(TAG).forEach(function (k) { if (k === h.k) return; var c = left.filter(function (p) { return p.nx[k] && !p.tag; }).sort(function (a, b) { return b.nx[k].w - a.nx[k].w; })[0]; if (c) c.tag = k; });
    var pic = function (p, big) { var a = PP[p.v] || [], u = a.length ? a[dayNo(TODAY) % a.length] : ''; return '<span class="qp-ph">' + (u ? '<img src="' + (big ? $big(u) : u) + '" alt="" width="' + (big ? 960 : 480) + '" height="' + (big ? 640 : 320) + '" decoding="async">' : SHIP()) + '</span>'; };
    var tag = function (k) { return k ? '<em class="qp-tag t-' + k + '">' + TAG[k] + '</em>' : ''; };
    var txt = function (p) { return '<b>' + $esc(p.t) + '</b><span>' + $krw(minAmt(p.xs)) + '부터</span><small>일정 ' + num(p.xs.length) + '개' + (cdMin(p.xs) ? ' · ' + cdMin(p.xs) : '') + '</small>'; };
    var why = whyOf(h), all = uniq(rs, function (r) { return r.region; }).length;
    box.innerHTML = '<li class="qp-big"><a class="qp-a" href="/find?' + h.p.q + '">' + pic(h.p, 1) + '<span class="qp-t"><i>오늘의 추천' + tag(h.k) + '</i>' + txt(h.p) + '</span></a>' +
      '<a class="qp-why" href="' + $esc(why[0]) + '"><span>' + $esc(why[1]) + '</span>' + ic('go', 18) + '</a></li>' +
      left.map(function (p) { return '<li><a class="qp-a" href="/find?' + p.q + '">' + pic(p) + '<span class="qp-t">' + txt(p) + tag(p.tag) + '</span></a></li>'; }).join('') +
      '<li class="qp-all"><a class="qp-a" href="/find/anywhere"><b>예산으로 고르기</b><small>여행지 ' + num(all) + '곳</small>' + ic('go', 20) + '</a></li>';
  }
  // 새로 들어온 크루즈: nw(처음 본 날)가 오늘부터 7일 안. 들어온 지 2주 안에 떠나는 막판 재고는 뺀다. 출발 항구마다 한 줄, 최근에 들어온 것부터 4줄
  function newCards(rs, box) {
    var t0 = dayNo(TODAY), g = {}, sp = function (a, b) { return a === b ? kday(a) : a.slice(0, 7) === b.slice(0, 7) ? kday(a).replace('일', '') + '~' + (+b.slice(8)) + '일' : kday(a) + '~' + kday(b); };
    rs.forEach(function (r) { if (!r.nw) return; var n = dayNo(r.nw); if (n > t0 || t0 - n > 7 || dayNo(r.date) < n + 14) return; (g[r.port] = g[r.port] || []).push(r); });
    var xs = Object.keys(g).map(function (p) {
      var a = g[p], ds = a.map(function (r) { return r.nw; }).sort(), last = ds[ds.length - 1];
      return { r: a.filter(function (r) { return r.nw === last; }).sort(function (x, y) { return x.date < y.date ? -1 : 1; })[0], n: a.length, a: ds[0], z: last, one: uniq(a, function (r) { return r.ship; }).length === 1 };
    }).sort(function (a, b) { return a.z !== b.z ? (a.z < b.z ? 1 : -1) : b.n - a.n || (a.r.date < b.r.date ? -1 : 1); }).slice(0, 4);
    box.closest('section').hidden = !xs.length;
    box.innerHTML = xs.map(function (o) {
      var r = o.r, b = bestOf(r), won = b && b.cur === 'KRW', amt = b && b.krw ? b.krw : r.fares[0].amt * FX;
      return '<li><a href="/find?' + (o.one ? 'ship=' + encodeURIComponent(r.ship) + '&' : '') + 'port=' + encodeURIComponent(r.port) + '&sort=date"><span class="rs-d"><b>' + (+r.date.slice(5, 7)) + '.' + (+r.date.slice(8)) + '</b><small>' + r.date.slice(0, 4) + '</small></span>' +
        '<span class="rs-m"><b>' + $esc(r.ship) + '</b><small>' + $esc(r.port) + ' 출발 · ' + ntH(r) + (o.n > 1 ? ' 외 일정 ' + (o.n - 1) + '개' : '') + '</small><em class="nw-in">' + sp(o.a, o.z) + ' 들어옴</em></span>' +
        '<span class="rs-p"><b>' + (amt ? (won ? '' : '약 ') + $man(amt) + '원' : $usd(r.fares[0].amt)) + '</b><small>1인' + (won || !amt ? '' : ' ' + $usd(Math.ceil(b && b.cur === 'USD' ? b.amt : r.fares[0].amt))) + '</small>' + cdTag(cdOf(b)) + '</span></a></li>';
    }).join('');
  }
  function recentHome(box) {
    var a = lsGet(RKEY, []).filter(function (x) { return x && x.q; }).slice(0, 4); box.closest('section').hidden = !a.length;
    box.innerHTML = a.map(function (x) { return '<a href="/find?' + $esc(x.q) + '"><b>' + $esc(x.t) + '</b></a>'; }).join('');
  }
  function hydrate(j, rs) {
    FX = (j.fx && j.fx.usd) || 0; ALL = rs; PP = j.pp || {}; NEARM = j.near || {}; buildIndex(rs, j.places, j.al);
    document.querySelectorAll('[data-live-months]').forEach(function (b) { monthCards(rs, b, false); });
    if (document.querySelector('[data-any]')) anywhere(rs); else document.querySelectorAll('[data-live-rc]').forEach(function (b) { regionCards(rs, b); });
    document.querySelectorAll('[data-pk]').forEach(function (b) { pkCards(j.pk, b); });
    document.querySelectorAll('[data-qk]').forEach(function (b) { quick(rs, b); });
    document.querySelectorAll('[data-nw]').forEach(function (b) { newCards(rs, b); });
    document.querySelectorAll('[data-fd-updated]').forEach(function (p) { p.textContent = '마지막 갱신 ' + kday(j.built || j.checked) + (j.built && j.built.length > 10 ? ' ' + j.built.slice(11, 16) : '') + (function () { var cs = rs.map(function (r) { return r.checked; }).filter(Boolean).sort(); if (!cs.length) return j.checked ? ' · 요금 확인 ' + kday(j.checked) : ''; return ' · 요금 확인 ' + kday(cs[0]) + (cs[cs.length - 1] !== cs[0] ? '~' + kday(cs[cs.length - 1]).replace(/^\d+월 /, function (s) { return cs[0].slice(5, 7) === cs[cs.length - 1].slice(5, 7) ? '' : s; }) : ''); })(); });
  }
  // data.json 압축 모양(packed)을 원래 줄 모양으로: 글자 칸의 번호 → 표 T 의 글자, 빠진 rate → 사이트 환율
  var TOPK = ['ship', 'line', 'port', 'end', 'group', 'region', 'photo', 'pc', 'ps', 'checked', 'se', 'pn'], SUBK = { sel: ['n', 'k', 'cur', 'at', 'prod', 'per', 'st', 'rm'], fares: ['cabin', 'seller', 'occ', 'cabin_ko'] };
  function unpack(j) {
    if (!j || !j.packed || j._unpacked) return j;
    var T = j.T || [], fx = (j.fx && j.fx.usd) || 0, s = function (v) { return typeof v === 'number' ? T[v] : v; };
    (j.rows || []).forEach(function (r) {
      TOPK.forEach(function (k) { if (k in r) r[k] = s(r[k]); });
      ['route', 'cty'].forEach(function (k) { if (r[k]) r[k] = r[k].map(s); });
      Object.keys(SUBK).forEach(function (k) { (r[k] || []).forEach(function (x) { SUBK[k].forEach(function (kk) { if (kk in x) x[kk] = s(x[kk]); }); }); });
      if (r.rate === undefined && fx) r.rate = fx;
    });
    j._unpacked = 1; return j;
  }
  // 줄마다 두 가지를 미리 정해 어디서나 같은 값을 쓴다.
  // r.lo = 그 일정의 1인 최저 요금(달러로 견줌): 달러 요금과, 원화로 파는 곳(패키지 빼고) 중 싼 것
  // r.rg = 들어가는 지역들: 가는 지역 + 들르는 나라 중 지역 이름과 같은 것(일본·멕시코). 같은 이름이면 어디서 봐도 같은 개수가 된다
  // 타는 곳과 내리는 곳을 짧게: '부산 왕복', '포트 클랑 → 싱가포르 · 편도'. 내리는 곳을 모르면 타는 곳만
  // 박수 글: 육지 관광이 묶인 상품(ct)은 배 박수(cn)와 육지 박수를 나눠 적고, 배 박수를 모르면 전체 박수라고 적는다. r.nights 는 언제나 전체 박수
  function nt(r) { return !r.ct ? r.nights + '박' : r.cn ? '배 ' + r.cn + '박 + 육지 관광 ' + (r.nights - r.cn) + '박' : '육지 관광 포함 ' + r.nights + '박'; }
  // 화면에 넣을 때: 육지 관광 글은 중간에서 줄이 갈리지 않게 한 덩어리로
  function ntH(r) { return r.ct ? '<span class="rw-nt">' + nt(r) + '</span>' : nt(r); }
  function way(r) { var cut = function (p) { return String(p).replace(/\(.*?\)/g, '').trim(); }, a = cut(r.port); return !r.end ? a + ' 출발' : r.end === r.port ? a + ' 왕복' : a + ' → ' + cut(r.end) + ' · 편도'; }
  function dress(j) {
    var names = {}, fx = (j.fx && j.fx.usd) || 0; (j.rows || []).forEach(function (r) { names[r.region] = 1; });
    (j.rows || []).forEach(function (r) {
      r.rg = (r.rx ? [] : [r.region]).concat((r.cty || []).filter(function (c) { return c !== r.region && names[c]; }));
      if (!r.fares || !r.fares.length) return; r.lo = r.fares[0].amt; r.tl = r.fares[0].tax === true ? '세금 포함' : r.fares[0].tax === false ? '세금 별도' : '';
      if (fx) (r.sel || []).forEach(function (x) { if (!x.pkg && x.cur === 'KRW' && x.krw != null && x.krw / fx < r.lo + .01) { r.lo = x.krw / fx; r.cd = cdOf(x); r.tl = taxOf(x); } });
      r.fares.forEach(function (f) { f.cd = cdOf(f); });
    });
    return j;
  }
  // 일정 받기: 안 되면 1초, 3초 뒤에 두 번 더 받는다. 20초 동안 답이 없어도 실패로 본다. 그래도 안 되면 부르는 쪽이 failed() 를 보인다
  function load(n) {
    var c = window.AbortController ? new AbortController() : null, t = c && setTimeout(function () { c.abort(); }, 2e4);
    return fetch('/find/data.json', { cache: n ? 'no-cache' : 'default', signal: c ? c.signal : undefined }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) { clearTimeout(t); return j; }, function (e) {
      clearTimeout(t); n = n || 0; if (n > 1) throw e;
      return new Promise(function (ok) { setTimeout(ok, n ? 3000 : 1000); }).then(function () { return load(n + 1); });
    });
  }
  function failed(h) { h = h || 'h2'; return '<div class="tp-gone" role="alert"><' + h + '>일정을 불러오지 못했어요</' + h + '><p>인터넷 연결을 보고 다시 불러와 주세요.</p><button type="button" class="ep-btn" data-reload><span class="ep-btn-t">다시 불러오기</span></button></div>'; }
  document.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('[data-reload]')) location.reload(); });
  function live(j) {
    unpack(j); dress(j);
    if (!PAST.length) PAST = (j.rows || []).filter(function (r) { return r.fares && r.fares.length; });
    return (j.rows || []).filter(function (r) { return r.fares && r.fares.length; }).filter(function (r) { return r.date >= TODAY; });
  }

  // ── 찜(5-2): 이 기기에만 저장. 저장할 때의 요금을 같이 적어 두고, 다시 왔을 때 견준다 ──
  var KKEY = 'cruise-keep', RKEY = 'cruise-recent';
  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v || d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function bestOf(r) { var a = (r.sel || []).filter(function (x) { return x.krw != null; }), b = a.filter(function (x) { return !x.pkg; }); return (b.length ? b : a).slice().sort(function (x, y) { return x.krw - y.krw; })[0] || null; }
  function heart(r, big) {
    var on = !!lsGet(KKEY, {})[r.id];
    return '<button type="button" class="hrt' + (big ? ' hrt-b' : '') + '" data-heart="' + r.id + '" aria-pressed="' + on + '" aria-label="' + $esc(r.ship) + ' ' + kday(r.date) + ' 찜"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>' + (big ? '<span>' + (on ? '찜함' : '찜') + '</span>' : '') + '</button>';
  }
  var KROWS = {}, PHN = 0;
  function keepCount() { var n = Object.keys(lsGet(KKEY, {})).length; document.querySelectorAll('[data-keep-n]').forEach(function (e) { e.textContent = n; e.closest('a').hidden = !n; }); }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-heart]'); if (!b) return;
    ev.preventDefault();
    var id = b.dataset.heart, k = lsGet(KKEY, {}), r = KROWS[id], x = r && bestOf(r);
    if (k[id]) delete k[id]; else if (r) k[id] = { at: TODAY, krw: x ? Math.round(x.krw) : null, amt: x ? x.amt : null, cur: x ? x.cur : '', n: x ? x.n : '', ship: r.ship, date: r.date, port: r.port, nights: r.nights, nt: nt(r) };
    if (!lsSet(KKEY, k)) return;
    document.querySelectorAll('[data-heart="' + id + '"]').forEach(function (e) { e.setAttribute('aria-pressed', !!k[id]); var s = e.querySelector('span'); if (s) s.textContent = k[id] ? '찜함' : '찜'; });
    keepCount(); document.dispatchEvent(new CustomEvent('keep-change'));
  });
  document.addEventListener('error', function (ev) { var i = ev.target; if (i && i.tagName === 'IMG' && i.closest('.rw-ph, .rc-ph, .qp-ph')) { var s = document.createElement('span'); s.className = 'rw-no'; s.innerHTML = SHIP(); i.replaceWith(s); } }, true);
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
  window.CF = { load: load, sold: sold, rel: rel, adTag: adTag, adNote: adNote, failed: failed, tax: taxOf, shift: shift, way: way, nt: nt, ntH: ntH, roomFor: roomFor, cdOf: cdOf, unpack: function (j) { unpack(j); dress(j); FX = (j.fx && j.fx.usd) || 0; return j; }, ic: ic, won: $won, krw: $krw, man: $man, esc: $esc, kday: kday, cond: cond, big: $big, today: TODAY, scenic: SCENIC, best: bestOf, heart: heart, cmp: cmpBtn, know: function (rs) { rs.forEach(function (r) { KROWS[r.id] = r; }); }, keep: function (v) { return v ? (lsSet(KKEY, v), keepCount()) : lsGet(KKEY, {}); } };
  document.querySelectorAll('[data-rc-home]').forEach(recentHome);
  var list = document.querySelector('[data-fd-list]');
  if (!list) {
    if (!document.querySelector('[data-live-months],[data-live-rc],[data-pk],form.sq')) return;
    var HD = fresh(), form = document.querySelector('form.sq'), wait = null;
    var goFind = function (d) { var s = queryD(d), u = '/find' + (s ? '?' + s : ''); if (history.state && history.state.sq) location.replace(u); else location.href = u; };
    if (form) {
      if (history.state && history.state.sq) history.replaceState(null, '');
      form.addEventListener('click', function (ev) { var b = ev.target.closest('[data-sq]'); if (!b) return; if (!ALL.length) { wait = b; return; } SQ.open(b.dataset.sq, HD, ALL, goFind, b); });
      form.addEventListener('submit', function (ev) { ev.preventDefault(); goFind(HD); });
    }
    load().then(function (j) { hydrate(j, live(j)); if (form) { SQ.paint(HD, ALL.length); if (wait) wait.click(); } }, function () {
      var at = form || document.querySelector('[data-any]'); if (!at) return;
      at.insertAdjacentHTML('afterend', '<div class="sq-fail">' + failed() + '</div>');
    });
    return;
  }
  var WEEK = '월화수목금토일';
  var DIMS = ['port', 'region', 'month', 'nb', 'ship', 'line', 'cabin', 'pb', 'via', 'cty', 'trip', 'ns', 'dow', 'kind', 'inc'];
  var LABEL = { port: '출발 항구', region: '가는 지역', nb: '박수', ship: '배', line: '선사', cabin: '방 종류', pb: '1인 요금', month: '출발 달',
    via: '들르는 곳', cty: '가는 나라', trip: '내리는 곳', ns: '들르는 곳 수', dow: '출발 요일', kind: '상품', inc: '요금에 포함' };
  var TRIP = { round: '출발 항구로 돌아옴', one: '다른 항구에서 내림' }, KIND = { ship: '배만', pkg: '패키지(배+항공 등)' };
  var INCL = [['tax', '세금 포함'], ['tip', '팁 포함'], ['flight', '항공 포함'], ['hotel', '호텔 포함']];
  var NB = [], PB = [];
  function nice(v) { return v < 1000 ? Math.round(v / 50) * 50 : Math.round(v / 100) * 100; }
  function pbObj(key) {
    var m = /^p(\d*)-(\d*)$/.exec(key || ''), old = { p1: [0, 499.99], p2: [500, 999.99], p3: [1000, 1999.99], p4: [2000, 1e9] }[key];
    var r = m ? [m[1] ? +m[1] : 0, m[2] ? +m[2] - .01 : 1e9] : old; return r ? [key, '', r[0], r[1]] : null;
  }
  // 1인 요금 구간 = 자료 4분위(보기 좋게 반올림). 이름은 환율로 원화.
  function pbBands(rs) {
    var v = rs.map(function (r) { return r.lo; }).sort(function (a, b) { return a - b; }), cuts = [];
    if (v.length < 4) return [];
    [.25, .5, .75].forEach(function (q) { var c = nice(v[Math.floor(v.length * q)]); if (c > 0 && cuts.indexOf(c) < 0 && (!cuts.length || c > cuts[cuts.length - 1])) cuts.push(c); });
    var b = [0].concat(cuts), out = [];
    b.forEach(function (lo, i) { var hi = b[i + 1]; out.push(['p' + (lo || '') + '-' + (hi || ''), '', lo, hi ? hi - .01 : 1e9]); });
    return out;
  }
  var CABIN = { inside: '안쪽 방(창 없음)', ocean: '창 있는 방', balcony: '발코니', suite: '스위트', any: '가장 싼 방' };
  var SORTS = [['best', '추천'], ['amt', '가장 싼'], ['night', '하루 요금 싼'], ['date', '가까운 출발'], ['short', '짧은 일정']];
  var PAGE = 20;
  var rows = [], data = {};
  var st = { q: '', korea: false, pax: 2, sort: 'amt', day: '', shown: PAGE, flex: 0, near: false, wkend: false, drop: false, kmin: null, kmax: null, nmin: null, nmax: null };
  DIMS.forEach(function (k) { st[k] = []; });

  // 주소 ↔ 조건: 새로고침·공유·뒤로 가기 모두 주소만 읽으면 같은 화면이 된다
  function readUrl() {
    var q = new URLSearchParams(location.search); clearAll();
    DIMS.forEach(function (k) { q.getAll(k).forEach(function (v) { if (k === 'port' || k === 'via') v = ALIAS[v] || v; if (v && st[k].indexOf(v) < 0) st[k].push(v); }); });
    st.q = (q.get('q') || '').trim().slice(0, 40); st.korea = !!q.get('korea'); st.pax = Math.max(1, Math.min(4, parseInt(q.get('pax'), 10) || 2));
    st.sort = q.get('sort') || 'amt'; if (st.sort === 'korea') { st.korea = true; st.sort = 'amt'; }
    if (!SORTS.some(function (s) { return s[0] === st.sort; })) st.sort = 'amt';
    st.day = /^\d{4}-\d\d-\d\d$/.test(q.get('day') || '') ? q.get('day') : ''; st.flex = /^(3|7)$/.test(q.get('flex') || '') ? +q.get('flex') : 0;
    st.near = !!q.get('near'); st.wkend = !!q.get('wkend'); st.drop = !!q.get('drop');
    ['kmin', 'kmax', 'nmin', 'nmax'].forEach(function (k) { var v = parseInt(q.get(k), 10); st[k] = v >= 0 ? v : null; });
  }
  function clearAll() { DIMS.forEach(function (k) { st[k] = []; }); st.korea = false; st.q = ''; st.day = ''; st.flex = 0; st.near = false; st.wkend = false; st.drop = false; st.kmin = st.kmax = st.nmin = st.nmax = null; }
  readUrl();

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
      r._via = goPorts(r); r._ns = v.filter(function (p) { return !SCENIC.test(p); }).length || -1;   // 들르는 곳이 자료에 없으면 '0곳'이라 하지 않고 모름(-1)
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
    var ws = rows.map(function (r) { return r.lo * FX / 1e4; }).filter(function (v) { return v > 0; }).sort(function (a, b) { return a - b; }), s = [];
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
    if ((st.inc.length || st.kind.length) && FX) { var x = selPick(r); if (!x) return null; if (!st.cabin.length) return { amt: x.krw / FX, from: isFrom(r, x), cabin: 'any', seller: x.n, cd: cdOf(x) }; }
    if (!st.cabin.length) return Math.abs(r.lo - r.fares[0].amt) > .01 ? { amt: r.lo, from: r.fares[0].from, cabin: 'any', cd: r.cd } : r.fares[0];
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
    if (k === 'region') return r.rg;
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
    if (st.q && !qHit(r, st.q)) f.push('q');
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
  function lowCd(set) { var b = null, c = ''; calm(set).forEach(function (r) { var f = fare(r) || r.fares[0]; if (b === null || f.amt < b) { b = f.amt; c = f.cd; } }); return c; }
  function low(set, by) {
    var best = null;
    calm(set).forEach(function (r) { var f = fare(r) || r.fares[0], v = by === 'night' ? f.amt / (r.nights || 1) : f.amt; if (best === null || v < best) best = v; });
    return best;
  }
  function el(tag, cls, html) { var x = document.createElement(tag); if (cls) x.className = cls; if (html != null) x.innerHTML = html; return x; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ── 필터 판(항목마다 "$X부터") ──
  var panel = document.getElementById('fd-filter');
  function tally(k, base) {
    var o = {}, first = function (x, r, a) { var h = r.hd || 0; return x[1] === null || h < x[3] || (h === x[3] && a < x[1]); };
    base.forEach(function (r) {
      if (k === 'cabin') { r.fares.forEach(function (f) { var x = o[f.cabin] || (o[f.cabin] = [0, null]); x[0]++; if (first(x, r, f.amt)) { x[1] = f.amt; x[2] = f.cd; x[3] = r.hd || 0; } }); return; }
      var f = fare(r), a = f ? f.amt : null;
      val(r, k).forEach(function (v) { var x = o[v] || (o[v] = [0, null]); x[0]++; if (a !== null && first(x, r, a)) { x[1] = a; x[2] = f.cd; x[3] = r.hd || 0; } });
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
    if (k === 'port') calm(rows).forEach(function (r) { var a = r.lo; if (lowp[r.port] === undefined || a < lowp[r.port]) lowp[r.port] = a; });
    var kr = function (v) { return k === 'port' && rows.some(function (r) { return r.korea && r.port === v; }) && lowp[v] <= mid ? 0 : 1; };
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
        '<span>' + esc(o[1]) + '<small>' + h[0] + '개</small></span>' + (h[1] !== null && h[0] ? '<em>' + $krw(h[1]) + (h[2] ? '*' : '') + '</em>' : '') + '</label>';
    });
    if (opts.length > 8) html += '<button type="button" class="fc-more" data-fc-more>' + LABEL[k].replace('출발 ', '').replace('가는 ', '').replace('꼭 ', '') + ' ' + (opts.length - 8) + '개 더</button>';
    return html + '</fieldset>';
  }
  function chk(k, on, label, set) {
    var n = set.length;
    return '<label class="fc fc-k' + (n ? '' : ' is-off') + '"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + (n || on ? '' : ' disabled') + '><span>' + label + '<small>' + n + '개</small></span>' + (n ? '<em>' + $krw(low(set)) + (lowCd(set) ? '*' : '') + '</em>' : '') + '</label>';
  }
  // 휴대폰에서 닫혀 있는 필터 창은 그리지 않는다(열 때 그림)
  function panelOn() { return panel.classList.contains('is-open') || !matchMedia('(max-width: 899px)').matches; }
  function drawPanel() {
    var html = '<div class="fd-fh"><b>거르기 <span data-fd-count3></span></b><button type="button" class="fd-reset" data-fd-reset>초기화</button><button type="button" class="fd-done" data-fd-close>완료</button></div>';
    html += chk('korea', st.korea, '한국에서 타기', rows.filter(function (r) { return ok(r, 'korea') && r.korea; }));
    if (st.drop || rows.some(function (r) { return r.dr; })) html += chk('drop', st.drop, '요금 내린 것만', rows.filter(function (r) { return ok(r, 'drop') && r.dr; }));
    html += rangeBox('pr', '1인 예산', RG.pr, st.kmin, st.kmax, fmtPr, rows.filter(function (r) { return ok(r, 'pr'); }), manOf);
    html += rangeBox('nr', '박수', RG.nr, st.nmin, st.nmax, fmtNr, rows.filter(function (r) { return ok(r, 'nr'); }), function (r) { return r.nights; }) + (rows.some(function (r) { return r.ct && ok(r, 'nr'); }) ? '<p class="rg-note">육지 관광이 묶인 일정은 육지 박수까지 더해서 찾아요</p>' : '');
    html += fcBox('port');
    var nears = []; st.port.forEach(function (p) { ((data.near || {})[p] || []).forEach(function (n) { if (st.port.indexOf(n[0]) < 0 && !nears.some(function (x) { return x[0] === n[0]; })) nears.push(n); }); });
    if (nears.length) {
      var ns = rows.filter(function (r) { return ok(r, 'port') && nears.some(function (n) { return n[0] === r.port; }); });
      html += chk('near', st.near, '가까운 항구도 함께 · ' + nears.slice(0, 3).map(function (n) { return n[0] + ' ' + n[1] + 'km'; }).join(', '), ns);
    }
    html += fcBox('trip') + fcBox('month') + fcBox('region') + fcBox('via', true) + fcBox('ns') + fcBox('dow');
    html += chk('wkend', st.wkend, '토·일이 끼는 일정', rows.filter(function (r) { return ok(r, 'wkend') && r._wk; }));
    html += fcBox('ship', true) + fcBox('line') + fcBox('cabin') + fcBox('kind') + fcBox('inc');
    html += '<button type="button" class="ep-btn fd-apply" data-fd-close><span class="ep-btn-t">크루즈 <b data-fd-count2></b> 보기</span></button>';
    panel.innerHTML = starred(html);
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
  var sortBox = document.querySelector('.fd-sort'), sortSel = document.querySelector('[data-fd-sortsel]');
  sortSel.addEventListener('change', function () { st.sort = sortSel.value; st.shown = PAGE; render(); });
  function drawSort(set) {
    var html = '';
    SORTS.forEach(function (s) {
      var top = set.length ? sortRows(set.slice(), s[0])[0] : null;
      var price = top && !(s[0] === 'night' && top.ct) ? (s[0] === 'night' ? $krw((fare(top) || top.fares[0]).amt / (top.nights || 1)) : $krw((fare(top) || top.fares[0]).amt)) : '—';
      html += '<button type="button" role="tab" aria-selected="' + (st.sort === s[0]) + '" data-sort="' + s[0] + '"><span>' + s[1] + '</span><b>' + price + '</b></button>';
    });
    sortBox.innerHTML = html;
    sortSel.innerHTML = SORTS.map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === st.sort ? ' selected' : '') + '>' + s[1] + (s[0] === 'date' || s[0] === 'short' || s[0] === 'best' ? ' 순' : ' 순') + '</option>'; }).join('');
  }
  sortBox.addEventListener('click', function (ev) { var b = ev.target.closest('[data-sort]'); if (b) { st.sort = b.dataset.sort; st.shown = PAGE; render(); } });

  // ── 결과 카드(7-4): 배와 날짜 → 들르는 길 → 요금과 판매처 수. 사진은 왼쪽에 작게 ──
  function short(p) { return String(p).replace(/\(.*?\)/g, '').trim(); }
  function tripUrl(r) { return '/find/trip?id=' + r.id + (st.pax !== 2 ? '&pax=' + st.pax : ''); }
  // 화면에 적는 1인 요금: 원화로 파는 곳이 더 싸면 그 값 그대로, 아니면 달러를 바꿔 '약'을 붙이고 원래 달러를 작게
  function priceOf(r) {
    var f = fare(r) || r.fares[0], n = r.nights || 1, rate = FX || r.rate || 0, b = r.sel && r.sel.length ? cheapest(r) : null, picked = st.inc.length || st.kind.length;
    if (b && b.cur === 'KRW' && !st.cabin.length && (picked || (!b.pkg && b.krw <= f.amt * rate + rate * .01 + 1)))
      return { v: b.krw, big: $man(b.krw) + '원', own: '', from: isFrom(r, b), rm: b.on > 2 ? (b.rm || '') + ' ' + b.on + '인실' : '', tax: taxOf(b), night: $man(b.krw / n) + '원', b: b };
    if (f.won) return { v: f.won, big: $man(f.won) + '원', own: '', from: f.from, rm: f.on ? (f.cabin_ko || '') + ' ' + f.on + '인실' : '', on: f.on, tax: f.tax === true ? '세금 포함' : f.tax === false ? '세금 별도' : '', night: $man(f.won / n) + '원', b: b };
    return { v: f.amt * rate, big: rate ? '약 ' + $man(f.amt * rate) + '원' : usd(f.amt), own: rate ? usd(Math.ceil(f.amt)) : '', from: f.from, tax: f.tax === true ? '세금 포함' : f.tax === false ? '세금 별도' : '', night: rate ? $man(f.amt * rate / n) + '원' : usd(f.amt / n), b: b };
  }
  // 여러 명이 채우는 방 요금에 사람 수를 곱하면 틀린 합계가 된다. 고른 사람 수에 맞는 방이 있으면 그 방의 요금을 적는다
  function roomTxt(r, n) { var f = roomFor(r, n); return f ? n + '인실은 1인 ' + $man(f.won) + '원' : ''; }
  function dayName(r) { var d = new Date(r.date + 'T00:00:00'); return mName(r.date.slice(0, 7)) + ' ' + d.getDate() + '일 (' + WEEK[(d.getDay() + 6) % 7] + ')'; }
  // 조각마다 한 덩어리로 두어 좁은 화면에서는 조각 사이에서만 줄이 바뀐다(글자가 잘리지 않게)
  function bits(xs) { return xs.filter(Boolean).map(function (x, i, a) { return '<span>' + x + (i < a.length - 1 ? ' ·' : '') + '</span>'; }).join(' '); }
  function card(r, g) {
    var li = el('li', 'rw'), p = priceOf(r), mid = goPorts(r).filter(function (x) { return x !== r.end || r.end === r.port; }), nsel = r.sel ? r.sel.length : 0, who = nsel > 1 ? '판매처 ' + nsel + '곳' : p.b ? esc(p.b.n) : esc(r.line);
    var fell = r.dr && p.b && !st.inc.length && !st.kind.length && !st.cabin.length ? '<span class="rw-dr">지난 최저보다 ' + $man(r.dr[1] - p.b.krw) + '원 내림</span>' : '';
    li.innerHTML = '<a class="rw-a" href="' + tripUrl(r) + '">' +
      '<span class="rw-ph">' + (r.photo ? '<img src="' + r.photo + '" alt="" width="480" height="320"' + (PHN++ < 3 ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async">' : '<span class="rw-no">' + SHIP() + '</span>') + '</span>' +
      '<span class="rw-m"><b class="rw-ship">' + esc(r.ship) + '</b><span class="rw-when">' + dayName(r) + ' · ' + ntH(r) + '</span>' +
      '<span class="rw-way">' + esc(way(r)) + '</span>' + (mid.length ? '<span class="rw-via">' + esc(mid.slice(0, 4).map(short).join(' · ')) + (mid.length > 4 ? ' 외 ' + (mid.length - 4) + '곳' : '') + '</span>' : r.pn ? '<span class="rw-via">' + esc(r.pn) + '</span>' : '') + fell + (st.sort === 'best' ? why(r) : '') + '</span>' +
      '<span class="rw-p"><b>' + p.big + (p.from ? '<i>부터</i>' : '') + '</b><small class="rw-tax">' + bits(['1인', p.rm ? esc(p.rm.trim()) : '', p.tax, p.own]) + '</small><small>' + bits([p.rm && roomTxt(r, st.pax) || (r.ct ? '' : '1박 ' + p.night), st.pax > 1 && FX && !p.rm ? st.pax + '명 ' + $man(p.v * st.pax) + '원' + (p.tax === '세금 별도' ? ', 세금 별도' : '') : '']) + '</small></span></a>' +
      '<div class="rw-act">' + heart(r) + cmpBtn(r) + '<span class="rw-n">' + (g && g.length > 1 ? '' : who) + '</span></div>';
    if (g && g.length > 1) li.appendChild(dateList(r, g, who));
    return li;
  }
  // 같은 배·같은 길·같은 박수: 카드 하나에 '출발일 N개'. 많으면 요금 달력, 적으면 날짜 줄
  function dateList(r0, g, who) {
    var box = el('details', 'rw-dt'), xs = g.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }), ms = uniq(xs, function (r) { return r.date.slice(0, 7); });
    var lo = Math.min.apply(null, xs.map(function (r) { return priceOf(r).v; }));
    box.innerHTML = '<summary>출발일 ' + xs.length + '개<span class="rw-n">' + who + '</span></summary><div></div>';
    var out = box.lastChild;
    function draw(m) {
      if (xs.length < 8) { out.innerHTML = '<ul>' + xs.map(function (r) { var p = priceOf(r); return '<li><a href="' + tripUrl(r) + '"><span>' + dayName(r) + '</span><b' + (p.v === lo ? ' class="is-low"' : '') + '>' + p.big + '</b></a></li>'; }).join('') + '</ul>'; return; }
      out.innerHTML = '<div class="rw-ms" role="group" aria-label="달">' + ms.map(function (x) { return '<button type="button" data-dm="' + x + '" aria-pressed="' + (x === m) + '">' + mName(x) + '</button>'; }).join('') + '</div>' + calHtml(m, xs, '', tripUrl);
    }
    box.addEventListener('toggle', function () { if (box.open && !out.innerHTML) draw(r0.date.slice(0, 7)); });
    out.addEventListener('click', function (ev) { var b = ev.target.closest('[data-dm]'); if (b) draw(b.dataset.dm); });
    return box;
  }
  function isFrom(r, x) { return x.from || (/^cruise_line/.test(x.k || '') && r.fares[0] && r.fares[0].from); }
  function byKrw(a, b) { return (a.krw == null ? 9e15 : a.krw) - (b.krw == null ? 9e15 : b.krw); }
  function cheapest(r) { if ((st.inc.length || st.kind.length) && r.sel) { var p = selPick(r); if (p) return p; } var a = r.sel.filter(function (x) { return !x.pkg && x.krw != null; }); if (!a.length) a = r.sel.filter(function (x) { return x.krw != null; }); return a.sort(byKrw)[0] || r.sel[0]; }

  // ── 0개일 때(7-7): 고른 조건을 넣어 '아직 없어요'라고 말하고, 실제로 있는 가장 가까운 일정을 따로 보여 준다 ──
  var PART = { to: ['via', 'cty', 'region', 'ship', 'line', 'q'], from: ['korea', 'port'], when: ['day', 'month'], nights: ['nb', 'nr'], pr: ['pr', 'pb'] };
  function free(keys) { return rows.filter(function (r) { return r._f.every(function (x) { return keys.indexOf(x) > -1; }); }); }
  function budget() { return st.kmin === null && st.kmax === null ? st.pb.map(function (v) { var x = pbObj(v); return x ? pbName(x) : ''; }).join(', ') : st.kmin === null ? manName(st.kmax) + '원 이하' : st.kmax === null ? manName(st.kmin) + '원 이상' : fmtPr(st.kmin, st.kmax); }
  function extras() {
    var xs = []; if (st.wkend) xs.push(['wkend', '', '토·일이 끼는']); if (st.drop) xs.push(['drop', '', '요금 내린']);
    ['cabin', 'trip', 'ns', 'dow', 'kind', 'inc'].forEach(function (k) { st[k].forEach(function (v) { xs.push([k, v, chipName(k, v)]); }); }); return xs;
  }
  function sentence() {
    var go = st.q ? '‘' + st.q + '’' : st.via.length ? (st.via.length > 1 && setName(st.via) || plus(st.via)) + '에 들르는' : st.cty.length ? plus(st.cty) + '에 가는' : st.region.length ? plus(st.region) + '에 가는' : '', from = st.port.length ? plus(st.port) + '에서' : st.korea ? '한국에서' : '';
    var noun = st.ship.length ? plus(st.ship) + ' 일정은' : st.line.length ? plus(st.line) + ' 크루즈는' : '크루즈는';
    var w = [from ? from + (go && !st.q ? ' 타고' : ' 타는') : '', go, st.day ? kday(st.day) + (st.flex ? ' 앞뒤 ' + st.flex + '일' : '') : plus(st.month.map(function (m) { return mName(m); })), nName(st), budget()].concat(extras().map(function (x) { return x[2]; }));
    return w.filter(Boolean).join(' ') + ' ' + noun + ' 아직 없어요';
  }
  function nearest() {
    var out = [], has = function (k) { return PART[k].some(function (x) { return x === 'nr' ? st.nmin !== null || st.nmax !== null : x === 'pr' ? st.kmin !== null || st.kmax !== null : Array.isArray(st[x]) ? st[x].length : st[x]; }); };
    function add(t, xs, fn) { if (xs.length) out.push({ t: t, xs: xs, fn: fn }); }
    if (has('when')) {
      var xs = free(PART.when), m0 = st.day ? st.day.slice(0, 7) : st.month[0], by = {}, no = function (m) { return +m.slice(0, 4) * 12 + (+m.slice(5)); };
      xs.forEach(function (r) { var m = r.date.slice(0, 7); (by[m] = by[m] || []).push(r); });
      Object.keys(by).sort(function (a, b) { return Math.abs(no(a) - no(m0)) - Math.abs(no(b) - no(m0)) || (a < b ? -1 : 1); }).slice(0, 3).forEach(function (m) { add(m === m0 ? mName(m) + ' 다른 날에' : mName(m) + '에', by[m], function () { wipe(st, 'when'); st.month = [m]; }); });
    }
    if (has('from')) {
      var ps = {}; free(PART.from).forEach(function (r) { (ps[r.port] = ps[r.port] || []).push(r); });
      var nb = (data.near || {})[st.port[0]] || [], rank = function (p) { for (var i = 0; i < nb.length; i++) if (nb[i][0] === p) return i; return 99; };
      Object.keys(ps).sort(function (a, b) { return rank(a) - rank(b) || ps[b].length - ps[a].length; }).slice(0, 2).forEach(function (p) { add(short(p) + '에서 타면', ps[p], function () { wipe(st, 'from'); st.port = [p]; }); });
    }
    if (has('nights')) add('며칠인지 정하지 않으면', free(PART.nights), function () { wipe(st, 'nights'); });
    if (has('pr')) { var pr = free(PART.pr); if (pr.length) add($krw(low(pr)) + '부터' + (lowCd(pr) ? '(' + lowCd(pr) + ')' : ''), pr, function () { st.kmin = st.kmax = null; st.pb = []; }); }
    extras().forEach(function (x) { add('‘' + x[2] + '’ 조건을 빼면', free(x[0] === 'kind' || x[0] === 'inc' ? ['sel', x[0]] : [x[0]]), function () { if (Array.isArray(st[x[0]])) st[x[0]] = []; else st[x[0]] = false; }); });
    if (!out.length && has('to')) { var all = rows.filter(function (r) { return PART.to.every(function (k) { return r._f.indexOf(k) < 0; }); }); add('다른 조건을 모두 빼면', all, function () { var d = copyD(st); clearAll(); TO.forEach(function (k) { st[k] = d[k]; }); st.q = d.q; }); }
    return out;
  }
  var NEAR = [], noneBox = document.querySelector('.fd-none');
  function drawNone(on) {
    var mn = document.querySelector('[data-mine-wrap]'); if (mn) mn.hidden = !on;
    noneBox.hidden = !on; if (!on) { noneBox.innerHTML = ''; return; }
    var unknown = st.q && !qSets(st.q).any, al = unknown ? alike(IDX, st.q) : [];
    NEAR = unknown ? al.map(function (x) { return { t: x.v, fn: function () { wipe(st, 'to'); st[x.k] = x.vs.slice(); } }; }) : nearest();
    var h = '<h2>' + esc(sentence()) + '</h2>';
    if (unknown) h += al.length ? '<p>혹시 이 이름인가요?</p><div class="no-b">' + NEAR.map(function (x, i) { return '<button type="button" data-near="' + i + '">' + esc(x.t) + '</button>'; }).join('') + '</div>' : '<p>모아 둔 항구·나라·배·선사 이름에 없는 말이에요</p>';
    else if (NEAR.length) h += '<p>가장 가까운 일정은 ' + esc(NEAR[0].t) + ' ' + num(NEAR[0].xs.length) + '개 있어요</p><div class="no-b">' + NEAR.slice(0, 5).map(function (x, i) { return '<button type="button" data-near="' + i + '">' + esc(x.t) + ' ' + num(x.xs.length) + '개</button>'; }).join('') + '</div>';
    noneBox.innerHTML = h + '<button type="button" class="no-a" data-open="to">다른 곳 찾기</button>' + (NEAR.length && !unknown ? '<h3>' + esc(NEAR[0].t) + ' 있는 일정</h3><ol class="rw-l"></ol>' : '');
    var ol = noneBox.querySelector('ol'); if (ol) sortRows(NEAR[0].xs.slice(), 'amt').slice(0, 3).forEach(function (r) { ol.appendChild(card(r)); });
  }
  noneBox.addEventListener('click', function (ev) { var b = ev.target.closest('[data-near]'); if (b) { NEAR[+b.dataset.near].fn(); st.shown = PAGE; render(); scrollTo(0, 0); } });

  // 추천순(2-4): 자료로만 매긴 점수. 돈 받고 올리는 자리가 아니다.
  // 1박 요금이 같은 지역·비슷한 길이에서 얼마나 싼가 60 + 하루에 들르는 곳 25 + 요금을 얼마나 최근에 확인했나 15
  function lenOf(n) { return n <= 5 ? 0 : n <= 9 ? 1 : 2; }
  function scoreAll() {
    var g = {}, now = DAY(TODAY);
    rows.forEach(function (r) { var k = (r.rx ? '|' : '') + r.region + '|' + lenOf(r.nights); (g[k] = g[k] || []).push(r); r._pn = r.lo / (r.nights || 1); });   // 여러 명 방 요금(r.cd)은 2인 1실 요금과 견주지 않는다
    Object.keys(g).forEach(function (k) {
      var xs = g[k].filter(function (r) { return !r.cd && !r.hd && !r.ct; }).map(function (r) { return r._pn; }).sort(function (a, b) { return a - b; }), n = xs.length;
      g[k].forEach(function (r) {
        var lo = 0, hi = n; while (lo < hi) { var m = (lo + hi) >> 1; if (xs[m] < r._pn) lo = m + 1; else hi = m; }
        r._pc = n >= 5 && !r.cd && !r.hd && !r.ct ? lo / n : null; r._gn = n;
        var b = bestOf(r), age = Math.max(0, now - DAY((b && b.at) || r.checked || TODAY)), stops = Math.max(0, r._ns) / Math.max(1, r.cn || r.nights);
        r._age = age; r._sc = 60 * (1 - (r._pc === null ? .5 : r._pc)) + 25 * Math.min(1, stops / .7) + 15 * Math.max(0, 1 - age / 7);
      });
    });
  }
  function why(r) {
    var w = []; if (r._pc !== null && r._pc < .5 && !r.rx) w.push(r.region + ' ' + ['5박 이하', '6~9박', '10박 이상'][lenOf(r.nights)] + ' ' + r._gn + '개 중 1박 요금 ' + (r._pc < .1 ? '가장 싼 10%' : '싼 쪽 ' + Math.ceil(r._pc * 10) * 10 + '%'));
    if (r._ns > 0) w.push(r._ns + '곳 들름');
    if (r._age <= 1) w.push('요금 ' + (r._age ? '어제' : '오늘') + ' 확인');
    return w.length ? '<span class="fd-why">' + w.map(function (x) { return '<i>' + esc(x) + '</i>'; }).join('') + '</span>' : '';
  }
  function sortRows(set, k) {
    var key = k || st.sort;
    return set.sort(function (a, b) {
      var fa = fare(a) || a.fares[0], fb = fare(b) || b.fares[0], h = (a.hd || 0) - (b.hd || 0);
      if (h && key !== 'date' && key !== 'short') return h;
      if (key === 'best') return b._sc - a._sc || fa.amt - fb.amt;
      if (key === 'short') return (a.nights || 0) - (b.nights || 0) || h || fa.amt - fb.amt;
      if (key === 'date') return a.date < b.date ? -1 : a.date > b.date ? 1 : fa.amt - fb.amt;
      if (key === 'night') return (a.ct || 0) - (b.ct || 0) || fa.amt / (a.nights || 1) - fb.amt / (b.nights || 1);
      return fa.amt - fb.amt;
    });
  }

  // 0-1(2026-12-23): 한국 출발 패키지도 고른 조건(항구·지역·달·날·박수·배·선사·예산)으로 거른다. 맞는 게 없으면 칸을 숨기고,
  // 조건을 하나라도 걸었으면 결과 목록 뒤로 보낸다(조건과 상관없는 상품이 결과보다 먼저 나오지 않게)
  var NOW = 0;
  function counts() {
    var c2 = document.querySelector('[data-fd-count2]'); if (c2) c2.textContent = NOW + '개';
    var c3 = document.querySelector('[data-fd-count3]'); if (c3) c3.textContent = NOW + '/' + rows.length;
  }
  addEventListener('resize', function () { if (rows.length && panelOn() && !panel.querySelector('.rg')) { drawPanel(); counts(); } });
  function nFilters() {
    return (st.q ? 1 : 0) + DIMS.reduce(function (s, k) { return s + st[k].length; }, 0) + (st.korea ? 1 : 0) + (st.day ? 1 : 0) + (st.near && st.port.length ? 1 : 0) + (st.wkend ? 1 : 0) + (st.drop ? 1 : 0) +
      (st.kmin !== null || st.kmax !== null ? 1 : 0) + (st.nmin !== null || st.nmax !== null ? 1 : 0);
  }
  function pkOk(p) {
    if (st.q && !qHit(p, st.q)) return false;
    var d = DAY(p.date), dw = new Date(d * 864e5).getUTCDay(), man = p.sel[0].krw / 1e4;
    if (st.day && Math.abs(d - DAY(st.day)) > st.flex) return false;
    if (st.port.length && portSet().indexOf(p.port) < 0) return false;
    // 가는 곳은 목록에 적힌 것(p.to·p.cty)으로 견준다. 모르는 상품은 뺀다. 내리는 곳·들르는 곳 수는 자료에 없다
    if (st.via.length && !(p.to || []).some(function (x) { return st.via.indexOf(x) > -1; })) return false;
    if (st.cty.length && !(p.cty || []).some(function (x) { return st.cty.indexOf(x) > -1; })) return false;
    if (st.trip.length || st.ns.length) return false;
    if (st.drop) return false;
    if (st.kind.length && st.kind.indexOf('pkg') < 0) return false;
    if (st.inc.length && !p.sel.some(function (x) { return st.inc.every(function (g) { return (x.inc || []).indexOf(g) > -1 || (g === 'tax' && x.tx); }); })) return false;
    if (st.dow.length && st.dow.indexOf(WEEK[(dw + 6) % 7]) < 0) return false;
    if (st.wkend) { var wk = false; for (var i = 0; i <= p.nights && i < 7; i++) if ((dw + i) % 7 === 0 || (dw + i) % 7 === 6) wk = true; if (!wk) return false; }
    if ((st.kmin !== null && man < st.kmin) || (st.kmax !== null && man > st.kmax)) return false;
    if ((st.nmin !== null && p.nights < st.nmin) || (st.nmax !== null && p.nights > st.nmax)) return false;
    if (st.region.length && st.region.indexOf(p.region) < 0 && !(p.cty || []).some(function (c) { return st.region.indexOf(c) > -1; })) return false;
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
    var ps = (data.pk || []).filter(function (p) { p._go = p.to || []; p.rg = [p.region].concat(p.cty || []); return p.date >= TODAY && p.sel && p.sel.length && pkOk(p); });
    pkCards(ps, box);
    sec.hidden = !ps.length || !nFilters();
    // 한국에서 타는 조건이면 목록 위에 한 줄로 알린다(패키지 칸은 배 일정 아래에 있다)
    var lo = calm(ps).reduce(function (a, p) { return !a || p.sel[0].krw < a.krw ? p.sel[0] : a; }, null);
    PKL.hidden = sec.hidden || !(st.korea || st.port.length);
    if (!PKL.hidden) PKL.innerHTML = '<span>여행사 패키지도 있어요</span><b>' + $man(lo.krw) + '원부터' + (lo.rn ? '<small>' + lo.rn + '인 1실</small>' : '') + '</b>' + ic('go', 16);
  }
  // 지금 조건의 주소
  function urlOf() {
    var p = new URLSearchParams(queryD(st));
    ['cabin', 'pb', 'trip', 'ns', 'dow', 'kind', 'inc'].forEach(function (k) { st[k].forEach(function (v) { p.append(k, v); }); });
    if (st.wkend) p.set('wkend', '1'); if (st.drop) p.set('drop', '1'); if (st.kmin !== null) p.set('kmin', st.kmin); if (st.kmax !== null) p.set('kmax', st.kmax);
    if (st.sort !== 'amt') p.set('sort', st.sort); return p.toString();
  }
  function bare(s) { var p = new URLSearchParams(s); p.delete('sort'); return p.toString(); }
  // how: 'keep' 이면 주소 자리를 새로 만들지 않는다(처음 열 때·뒤로 가기). 조건이 바뀌면 자리를 만들어 뒤로 가기가 바로 앞 조건으로 간다
  function render(how) {
    PSET = portSet();
    rows.forEach(function (r) { r._f = fails(r); });
    var set = rows.filter(function (r) { return ok(r); }), sorted = sortRows(set.slice()), groups = [], gi = {};
    sorted.forEach(function (r) {
      var k = [r.ship, r.port, nt(r), (r.route || []).join('>'), r.pn || ''].join('|');
      if (gi[k] === undefined) { gi[k] = groups.length; groups.push([r]); } else groups[gi[k]].push(r);
    });
    list.innerHTML = ''; groups.slice(0, st.shown).forEach(function (g) { list.appendChild(card(g[0], g)); });
    list.hidden = !groups.length;
    document.querySelector('[data-fd-more]').hidden = groups.length <= st.shown;
    document.querySelector('[data-fd-count]').textContent = '크루즈 ' + num(sorted.length) + '개';
    document.querySelector('[data-fd-min]').textContent = groups.length && groups.length !== sorted.length ? '같은 길은 묶어 ' + num(groups.length) + '줄' : '';
    drawNone(!sorted.length);
    AIR.hidden = !sorted.length || sorted.every(function (r) { return r.korea && r.end === r.port; }) || (st.inc.indexOf('flight') > -1);
    document.querySelector('.fd-bar').classList.toggle('is-none', !sorted.length);
    drawSort(set); if (panelOn()) drawPanel(); SQ.paint(st, sorted.length);
    NOW = sorted.length; counts();
    drawActive(); drawStep(); drawPk();
    var any = document.querySelector('.fd-any'); if (any) any.hidden = nFilters() > 0;
    var n = extras().length + (budget() ? 1 : 0) + (st.near && st.port.length ? 1 : 0), s = urlOf(), u = location.pathname + (s ? '?' + s : '');
    document.querySelector('[data-fd-n]').textContent = n || '';
    if (how === 'keep' || (history.state && history.state.fd) || bare(s) === bare(location.search.slice(1))) history.replaceState(history.state && history.state.fd ? history.state : null, '', u);
    else if (history.state && history.state.sq) history.replaceState(null, '', u); else history.pushState(null, '', u);
    clearTimeout(rcT); if (nFilters() && sorted.length) rcT = setTimeout(function () { remember(s); }, 2500);
    drawRecent(s);
    document.dispatchEvent(new CustomEvent('cf-render', { detail: { q: s, rows: rows, fx: FX } }));      // 내 조건 소식(mine.js)
  }
  // ── 최근 찾은 조건(1-6): 이 기기에만, 6개까지. 조건을 고르고 2.5초 머물거나 일정을 열면 남는다 ──
  var rcT = 0, rcBox = null;
  function names() { return [toName(st), fromName(st) && !st.korea ? fromName(st) + '에서 타요' : fromName(st), whenName(st), budget()].concat(extras().map(function (x) { return x[2]; })).filter(Boolean).join(' · '); }
  function remember(s) {
    var nm = names(); if (!s || !nm) return;
    var a = lsGet(RKEY, []).filter(function (x) { return x.q !== s && x.t !== nm; });
    a.unshift({ q: s, t: nm }); lsSet(RKEY, a.slice(0, 6));
  }
  list.addEventListener('click', function (ev) { if (ev.target.closest('a') && nFilters()) remember(location.search.slice(1)); }, true);
  function drawRecent(s) {
    if (!rcBox) { rcBox = el('div', 'fd-rc'); document.querySelector('.fd-note').before(rcBox); rcBox.addEventListener('click', function (ev) { if (ev.target.closest('[data-rc-x]')) { lsSet(RKEY, []); drawRecent(''); } }); }
    var a = lsGet(RKEY, []).filter(function (x) { return x && x.q && x.q !== s; });
    rcBox.hidden = !a.length;
    rcBox.innerHTML = '<span>최근 찾은 조건</span><div>' + a.map(function (x) { return '<a href="/find?' + esc(x.q) + '">' + esc(x.t) + '</a>'; }).join('') + '<button type="button" data-rc-x>지우기</button></div>';
  }

  // 비행기 값은 목록 위에 한 번만(한국에서 타고 한국으로 돌아오는 일정만 있으면 필요 없는 말이라 숨긴다)
  var AIR = el('p', 'fd-air', '비행기 값은 요금에 들어 있지 않아요');
  AIR.hidden = true; document.querySelector('.fd-sum').after(AIR);
  var PKL = el('a', 'fd-pkl', ''); PKL.href = '#pk'; PKL.hidden = true; document.querySelector('.fd-bar').after(PKL);
  PKL.addEventListener('click', function (ev) { ev.preventDefault(); document.getElementById('pk').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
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
  document.querySelector('.fd-sum').appendChild(step);
  function drawStep() {
    var ms = uniq(rows.filter(function (r) { return ok(r, 'month'); }), function (r) { return r.date.slice(0, 7); }).sort();
    var cur = st.month.length === 1 ? st.month[0] : '', i = ms.indexOf(cur);
    step.hidden = !cur || ms.length < 2;
    var prev = cur && i > 0 ? ms[i - 1] : '', next = cur ? ms[i + 1] || '' : ms[0];
    var nm = function (m) { return (+m.slice(5)) + '월'; };
    step.innerHTML = '<button type="button" data-step="' + prev + '"' + (prev ? '' : ' disabled') + ' aria-label="' + (prev ? nm(prev) : '앞 달 없음') + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<b>' + (cur ? nm(cur) : '') + '</b>' +
      '<button type="button" data-step="' + (next || '') + '"' + (next ? '' : ' disabled') + ' aria-label="' + (next ? nm(next) : '뒤 달 없음') + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
  }
  step.addEventListener('click', function (ev) { var b = ev.target.closest('[data-step]'); if (!b || !b.dataset.step) return; st.month = [b.dataset.step]; st.day = ''; st.shown = PAGE; render(); });
  function drawActive() {
    // 찾는 상자에 보이는 조건은 여기서 되풀이하지 않는다: 거르기로 고른 것만
    var xs = extras().map(function (x) { return [x[0], x[1], x[0] === 'wkend' ? '토·일 끼는 일정' : x[0] === 'drop' ? '요금 내린 것만' : x[2]]; });
    if (st.near && st.port.length) xs.push(['near', '', '가까운 항구도']);
    if (budget()) xs.push(['pr', '', budget()]);
    act.hidden = !xs.length;
    act.innerHTML = xs.map(function (x) { return '<button type="button" class="fd-x" data-x-k="' + x[0] + '" data-x-v="' + esc(x[1]) + '">' + esc(x[2]) + '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><span class="sr">빼기</span></button>'; }).join('') +
      (xs.length > 1 ? '<button type="button" class="fd-x fd-x-all" data-fd-reset>모두 지우기</button>' : '');
  }
  act.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-x-k]'); if (!b) return;
    var k = b.dataset.xK, v = b.dataset.xV;
    if (k === 'korea' || k === 'near' || k === 'wkend' || k === 'drop') st[k] = false; else if (k === 'day') { st.day = ''; st.flex = 0; } else if (k === 'pr') { st.kmin = st.kmax = null; st.pb = []; } else if (k === 'nr') st.nmin = st.nmax = null; else st[k] = st[k].filter(function (x) { return x !== v; });
    st.shown = PAGE; render();
  });
  document.querySelector('[data-fd-more]').addEventListener('click', function () { st.shown += PAGE; render(); });
  document.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-fd-reset]')) { clearAll(); st.shown = PAGE; render(); }
  });
  // 찾는 상자: 다른 거르기 조건은 그대로 두고 네 칸만 바꾼다
  var SDIM = ['korea', 'q', 'port', 'via', 'cty', 'region', 'ship', 'line', 'day', 'month', 'nb', 'nr'];
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('form.sq [data-sq],.sq-sum,[data-open]'); if (!b || !rows.length) return;
    SQ.open(b.dataset.sq || b.dataset.open || 'to', st, rows.filter(function (r) { return r._f.every(function (x) { return SDIM.indexOf(x) > -1; }); }), function (d) {
      Object.keys(fresh()).forEach(function (k) { st[k] = d[k]; }); st.shown = PAGE; render();
      if (history.state && history.state.sq) history.replaceState(null, ''); scrollTo(0, 0);
    }, b);
  });
  document.querySelector('form.sq').addEventListener('submit', function (ev) { ev.preventDefault(); document.querySelector('.fd-res').scrollIntoView({ block: 'start' }); });

  // 휴대폰: 필터는 아래에서 올라오는 시트
  var scrim = document.querySelector('.fd-scrim'), opener = document.querySelector('[data-fd-open]');
  function shut() { panel.classList.remove('is-open'); scrim.hidden = true; document.body.classList.remove('fd-lock'); if (opener) opener.focus({ preventScroll: true }); }
  var sheetUrl = '';
  function openSheet() {
    if (rows.length) { drawPanel(); counts(); }
    panel.classList.add('is-open'); scrim.hidden = false; document.body.classList.add('fd-lock');
    sheetUrl = location.search; history.pushState({ fd: 1 }, '', location.href);
    var x = panel.querySelector('input'); if (x) x.focus({ preventScroll: true });
  }
  // 바뀐 것이 있으면 이 자리가 새 조건의 자리가 되고, 없으면 연 자리를 지운다
  function closeSheet() { if (!panel.classList.contains('is-open')) return; if (location.search === sheetUrl) history.back(); else { shut(); history.replaceState(null, ''); } }
  addEventListener('popstate', function () {
    if (SQ.skip) return;
    if (panel.classList.contains('is-open')) { shut(); var s = urlOf(); if ('?' + s !== location.search && s !== location.search.slice(1)) history.pushState(null, '', location.pathname + (s ? '?' + s : '')); return; }
    if (rows.length) { readUrl(); st.shown = PAGE; render('keep'); }
  });
  history.replaceState(null, '', location.pathname + location.search);
  opener.addEventListener('click', openSheet);
  // 아래로 내리면 필터 단추를 숨기고, 위로 올리면 다시 보인다
  var lastY = scrollY;
  addEventListener('scroll', function () { var y = scrollY; if (Math.abs(y - lastY) < 8) return; document.body.classList.toggle('fd-down', y > lastY && y > 300); lastY = y; }, { passive: true });
  document.addEventListener('click', function (ev) { if (ev.target.closest('[data-fd-close]')) closeSheet(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && panel.classList.contains('is-open')) closeSheet(); });

  load().then(function (j) {
    data = unpack(j); rows = prep(live(j)); rows.forEach(function (r) { KROWS[r.id] = r; }); scoreAll(); NB = nbBands(rows); PB = pbBands(rows);
    hydrate(j, rows); prepRanges(); if (st.port.concat(st.via).some(function (p) { return ALIAS[p]; })) readUrl();      // 옛 항구 이름이 든 주소는 자료를 받은 뒤에야 지금 이름으로 바꿀 수 있다
    render('keep');
    document.documentElement.classList.remove('fd-wait');
  }, function () {
    document.documentElement.classList.remove('fd-wait');
    list.hidden = true; document.querySelector('.fd-sum').hidden = document.querySelector('.fd-bar').hidden = true;
    noneBox.hidden = false; noneBox.innerHTML = failed();
  });
})();
