/* 방문 횟수 세기(2026-12-26, 유입과 묶기 기획안 4장). _build/config.json 의 count_site 가 비어 있으면 이 파일은 어느 페이지에도 붙지 않는다.
   보내는 것은 '들어온 길 / 편 이름 / 한 일' 이름 하나뿐이다. 주소창의 조건, 이름, 계정은 보내지 않고 쿠키도 쓰지 않는다.
   들어온 길은 창을 닫을 때까지만 이 창(sessionStorage)에 둔다. '세지 않기'를 누른 기기에서는 두지도 보내지도 않는다.
   같은 접속이 8시간 안에 같은 일을 여러 번 해도 한 번으로 세는 것은 GoatCounter 가 한다. */
(function () {
  var me = document.currentScript, SITE = me && me.getAttribute('data-site') || '', KEY = 'cruise-from', NO = 'cruise-nocount';
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(SITE) || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  function off() { try { return localStorage.getItem(NO) === '1'; } catch (e) { return false; } }
  function kept() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { return null; } }
  function keep(v) { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch (e) { /* 저장이 막힌 창에서는 화면마다 새로 읽는다 */ } }
  // 편을 모르면 처음 연 글이나 편의 주소 이름. 그것도 아니면 no-reel
  function first() { var m = /^\/(v|guide)\/([a-z0-9-]{1,100})\/?$/.exec(location.pathname); return m ? (m[1] === 'guide' ? 'guide-' : '') + m[2] : 'no-reel'; }
  function moved() { try { return performance.getEntriesByType('navigation')[0].type === 'navigate'; } catch (e) { return true; } }     // 새로고침·뒤로 가기는 새로 들어온 것이 아니다
  var now = window.CAFrom || { src: '', campaign: 'no-reel', by: 'none' }, was = off() ? null : kept();
  var fresh = !was || now.by === 'label' || (now.by === 'site' && moved());
  var from = fresh ? { s: now.src || 'unknown', c: now.campaign && now.campaign !== 'no-reel' ? now.campaign : first() } : was;

  function send(name, title) {
    if (off()) return;
    try { new Image().src = 'https://' + SITE + '.goatcounter.com/count?e=true&p=' + encodeURIComponent(name) + '&t=' + encodeURIComponent(title) + '&rnd=' + Math.random().toString(36).slice(2, 10); } catch (e) { /* 세지 못해도 화면은 그대로 */ }
  }
  function clean(v) { return String(v || '').replace(/[\/\s]+/g, '-').slice(0, 60); }
  var tail = from.s + '/' + from.c;
  // live.js(판매처 누름)와 mine.js(내 조건)가 부른다. 여기 없는 이름은 세지 않는다
  window.CACount = function (what, item) {
    if (what === 'seller') send('seller/' + tail + '/' + (clean(item) || 'unknown'), '판매처 누름');
    else if (what === 'mine-done') send('mine-done/' + from.s, '조건 고르기 끝냄');
    else if (what === 'interest' && item) send('interest/' + from.s + '/' + clean(item), '고른 관심');
  };
  if (!off()) {
    if (fresh) { keep(from); send('visit/' + tail, '방문'); }
    var at = location.pathname.replace(/\/$/, '');
    if (at === '/find') send('search/' + tail, '찾기');
    if (at === '/find/trip') send('trip/' + tail, '일정 열기');
  }

  // 개인정보처리방침의 '세지 않기' 단추
  function draw(b) { b.textContent = off() ? '다시 세기' : '세지 않기'; var s = b.parentNode.querySelector('[data-nocount-say]'); if (s) s.textContent = off() ? '이 기기에서는 세지 않아요.' : '지금은 세고 있어요.'; }
  function wire() {
    [].forEach.call(document.querySelectorAll('[data-nocount]'), function (b) {
      draw(b); b.hidden = false;
      b.addEventListener('click', function () { try { if (off()) localStorage.removeItem(NO); else { localStorage.setItem(NO, '1'); keep(null); } } catch (e) { /* 저장이 막힌 창 */ } draw(b); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
