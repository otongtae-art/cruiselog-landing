/* 크루즈 찾기: 검색 상자·필터·정렬·달별 최저가. 데이터는 페이지에 그려 둔 실제 일정 줄(li)뿐이다. */
(function () {
  var list = document.querySelector('.fd-list');
  if (!list) return;
  var rows = Array.prototype.slice.call(list.children);
  var dims = ['port', 'month', 'nb', 'line', 'pb'];
  var state = {};
  dims.forEach(function (k) { state[k] = []; });
  var sort = 'amt';

  var q = new URLSearchParams(location.search);
  dims.forEach(function (k) { q.getAll(k).forEach(function (v) { if (v) state[k].push(v); }); });
  if (q.get('sort')) sort = q.get('sort');

  function match(li, skip) {
    return dims.every(function (k) {
      if (k === skip || !state[k].length) return true;
      return state[k].indexOf(li.dataset[k === 'nb' ? 'nb' : k === 'pb' ? 'pb' : k]) > -1;
    });
  }

  function syncInputs() {
    document.querySelectorAll('select[data-fd]').forEach(function (s) {
      var v = state[s.dataset.fd];
      s.value = v.length === 1 ? v[0] : '';
    });
    document.querySelectorAll('.fd-filter input[type=checkbox]').forEach(function (c) {
      c.checked = state[c.name].indexOf(c.value) > -1;
    });
    document.querySelectorAll('.fd-day').forEach(function (b) {
      b.setAttribute('aria-pressed', state.month.indexOf(b.dataset.m) > -1 ? 'true' : 'false');
    });
    document.querySelectorAll('[data-sort]').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.sort === sort ? 'true' : 'false');
    });
  }

  function render() {
    var key = sort === 'date' ? 'date' : sort === 'night' ? 'night' : 'amt';
    rows.sort(function (a, b) {
      var x = key === 'date' ? a.dataset.date.localeCompare(b.dataset.date) : parseFloat(a.dataset[key]) - parseFloat(b.dataset[key]);
      return x || parseFloat(a.dataset.amt) - parseFloat(b.dataset.amt);
    });
    var shown = 0, best = null;
    rows.forEach(function (li) {
      list.appendChild(li);
      var ok = match(li);
      li.hidden = !ok;
      if (ok) {
        shown++;
        if (!best || parseFloat(li.dataset.amt) < parseFloat(best.dataset.amt)) best = li;
      }
    });
    document.querySelector('[data-fd-count]').textContent = shown + '개 일정';
    var min = document.querySelector('[data-fd-min]');
    min.innerHTML = best ? ' · 가장 싼 ' + best.querySelector('.fd-amt').innerHTML : '';
    document.querySelector('.fd-none').hidden = shown > 0;
    // 달별 최저가: 달 말고 나머지 조건에 맞는 일정 중 가장 싼 요금
    document.querySelectorAll('.fd-day').forEach(function (b) {
      var low = null;
      rows.forEach(function (li) {
        if (li.dataset.month === b.dataset.m && match(li, 'month') && (!low || parseFloat(li.dataset.amt) < parseFloat(low.dataset.amt))) low = li;
      });
      b.querySelector('b').innerHTML = low ? low.querySelector('.fd-amt').innerHTML : '없음';
      b.disabled = !low;
    });
    var n = dims.reduce(function (s, k) { return s + state[k].length; }, 0);
    var badge = document.querySelector('[data-fd-n]');
    if (badge) badge.textContent = n ? n : '';
    syncInputs();
    var p = new URLSearchParams();
    dims.forEach(function (k) { state[k].forEach(function (v) { p.append(k, v); }); });
    if (sort !== 'amt') p.set('sort', sort);
    var s = p.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }

  document.querySelectorAll('form.sb').forEach(function (f) {
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      f.querySelectorAll('select[data-fd]').forEach(function (s) { state[s.dataset.fd] = s.value ? [s.value] : []; });
      render();
      list.closest('.fd-res').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    f.querySelectorAll('select[data-fd]').forEach(function (s) {
      s.addEventListener('change', function () { state[s.dataset.fd] = s.value ? [s.value] : []; render(); });
    });
  });
  document.querySelectorAll('.fd-filter input[type=checkbox]').forEach(function (c) {
    c.addEventListener('change', function () {
      var a = state[c.name], i = a.indexOf(c.value);
      if (c.checked && i < 0) a.push(c.value);
      if (!c.checked && i > -1) a.splice(i, 1);
      render();
    });
  });
  document.querySelectorAll('.fd-day').forEach(function (b) {
    b.addEventListener('click', function () {
      state.month = state.month.length === 1 && state.month[0] === b.dataset.m ? [] : [b.dataset.m];
      render();
    });
  });
  document.querySelectorAll('[data-sort]').forEach(function (b) {
    b.addEventListener('click', function () { sort = b.dataset.sort; render(); });
  });
  document.querySelectorAll('[data-fd-reset]').forEach(function (b) {
    b.addEventListener('click', function () { dims.forEach(function (k) { state[k] = []; }); render(); });
  });

  // 휴대폰: 필터는 아래에서 올라오는 시트
  var sheet = document.getElementById('fd-filter');
  var scrim = document.querySelector('.fd-scrim');
  var opener = document.querySelector('[data-fd-open]');
  function openSheet() {
    sheet.classList.add('is-open'); scrim.hidden = false; document.body.classList.add('fd-lock');
    var first = sheet.querySelector('input'); if (first) first.focus({ preventScroll: true });
  }
  function closeSheet() {
    sheet.classList.remove('is-open'); scrim.hidden = true; document.body.classList.remove('fd-lock');
    if (opener) opener.focus({ preventScroll: true });
  }
  if (opener) opener.addEventListener('click', openSheet);
  document.querySelectorAll('[data-fd-close]').forEach(function (b) { b.addEventListener('click', closeSheet); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && sheet.classList.contains('is-open')) closeSheet(); });

  render();
})();
