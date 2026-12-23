/* 들어온 길(2026-12-23 기획안 3장): 주소의 이름표(src·campaign)를 읽고 주소창에서 지운다. find.js 보다 먼저, 화면을 그리기 전에 돈다.
   지금은 읽기만 한다: 기기에 저장하지 않고 어디로도 보내지 않는다. 읽은 값은 이 화면이 열려 있는 동안 window.CAFrom 에만 있다. */
(function () {
  var KNOWN = ['ig-dm', 'ig-bio', 'ig-story', 'threads-post', 'threads-bio', 'yt-bio', 'share', 'mine-ig', 'mine-etc', 'push'];
  var src = '', campaign = '', by = 'none';
  try {
    var keep = [], tagged = false, cut = false;
    location.search.slice(1).split('&').forEach(function (kv) {
      var k = kv.split('=')[0], v = kv.slice(k.length + 1);
      if (k !== 'src' && k !== 'campaign') { if (kv) keep.push(kv); return; }      // 나머지 조건은 글자 하나 바꾸지 않고 그대로 둔다
      try { v = decodeURIComponent(v); } catch (e) { v = ''; }
      if (k === 'src' && !tagged) { tagged = true; src = KNOWN.indexOf(v) > -1 ? v : 'unknown'; by = 'label'; }
      if (k === 'campaign' && !campaign && /^[a-z0-9][a-z0-9-]{0,119}$/.test(v)) campaign = v;
      cut = true;
    });
    if (cut) history.replaceState(history.state, '', location.pathname + (keep.length ? '?' + keep.join('&') : '') + location.hash);
    if (!tagged) {
      var host = '', ua = navigator.userAgent || '';
      try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { /* 앞 주소를 못 읽으면 모름 */ }
      if (host === location.hostname) { src = ''; by = 'inside'; }                 // 우리 사이트 안에서 옮겨 다닌 것은 새로 들어온 것이 아니다
      else if (/(^|\.)(google\.[a-z.]+|naver\.com|daum\.net|bing\.com)$/.test(host)) { src = 'search'; by = 'site'; }
      else if (host) { src = 'other'; by = 'site'; }
      else if (/Instagram|FBAN|FBAV|Barcelona|KAKAOTALK|NAVER\(inapp/i.test(ua)) { src = 'app-guess'; by = 'app'; }
      else src = 'unknown';
    }
  } catch (e) { /* 이름표를 못 읽어도 화면은 그대로 열린다 */ }
  window.CAFrom = { src: src, campaign: campaign || 'no-reel', by: by };
})();
