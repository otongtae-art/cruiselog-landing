/* 방문 시점에 날짜를 다시 계산하는 보조 스크립트.
   - D-day 숫자를 오늘(한국 시간) 기준으로 적는다.
   - 떠나는 날이 지난 일정은 "끝났어요"로 바꾸고 예약 버튼을 숨긴다.
   생성기가 하루 한 번 같은 일을 하지만, PC가 꺼져 있던 날에도 화면이 틀리지 않게 한다. */
(function () {
  var DAY = 86400000;

  // 한국 시간 기준 오늘 날짜를 "일 번호"로 바꾼다.
  var todayNumber = Math.floor((Date.now() + 9 * 3600000) / DAY);

  var toDayNumber = function (iso) {
    var parts = String(iso || "").split("-");
    if (parts.length !== 3) return null;
    var value = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(value) ? null : Math.floor(value / DAY);
  };

  document.querySelectorAll("[data-depart]").forEach(function (box) {
    // 묶음 일정은 출항일이 쉼표로 여러 개다. 아직 안 지난 가장 가까운 날을 쓰고, 모두 지났으면 종료.
    var days = String(box.getAttribute("data-depart") || "").split(",").map(toDayNumber)
      .filter(function (n) { return n !== null; }).sort(function (a, b) { return a - b; });
    if (!days.length) return;
    var upcoming = days.filter(function (n) { return n >= todayNumber; });
    var ended = upcoming.length === 0;
    var left = ended ? -1 : upcoming[0] - todayNumber;

    box.querySelectorAll("[data-dday]").forEach(function (label) {
      label.textContent = ended ? "끝났어요" : left === 0 ? "D-DAY" : "D-" + left;
      label.classList.toggle("is-ended", ended);
    });

    if (!ended) return;
    box.classList.add("is-ended");
    box.querySelectorAll("[data-show-when-ended]").forEach(function (el) { el.hidden = false; });
    box.querySelectorAll("[data-hide-when-ended]").forEach(function (el) { el.hidden = true; });
    box.querySelectorAll("[data-status]").forEach(function (el) {
      el.textContent = "끝났어요";
      el.className = "status-badge status-ended";
    });
  });

  // 하루짜리 줄(data-day="떠나는 날"): 지난 것은 없애고, 그 때문에 빈 목록이 된 칸은 통째로 없앤다.
  var iso = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  document.querySelectorAll("[data-day]").forEach(function (el) {
    if (el.getAttribute("data-day") >= iso) return;
    if (el.closest(".ep.is-ended") && el.matches(".ps-list li, .sc")) return;   // 모두 떠난 편은 영상에서 말한 일정을 그대로 둔다
    var box = el.closest("[data-day-box]");
    el.remove();
    if (box && !box.children.length) (box.closest(".ep-sec") || box).remove();
  });

  // 올린 날: "오늘 · 어제 · N일 전"을 여는 날 기준으로 다시 적는다
  document.querySelectorAll("time[data-ago]").forEach(function (el) {
    var day = String(el.getAttribute("datetime")).slice(0, 10), n = todayNumber - toDayNumber(day);
    if (n >= 0) el.textContent = n === 0 ? "오늘" : n === 1 ? "어제" : n < 7 ? n + "일 전" : Number(day.slice(5, 7)) + "월 " + Number(day.slice(8)) + "일";
  });

  // 열어 둔 채 자정(한국 시간)이 지나면 오늘 기준으로 다시 연다. 고르는 창이 열려 있거나 글자를 치는 중이면 끝난 뒤에.
  var renew = function () {
    if (document.hidden || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) === iso) return;
    if (document.querySelector(".sq-p, .fd-filter.is-open") || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "")) return;
    location.reload();
  };
  document.addEventListener("visibilitychange", renew);
  setInterval(renew, 30000);

  // 측정 도구가 붙으면 여기로 클릭이 모인다. 도구가 없으면 아무 일도 하지 않는다.
  var track = function (name, detail) {
    try {
      if (window.CACount) window.CACount(name, detail.seller);      // assets/count.js. 세기를 켠 때만 있다
      if (window.umami && window.umami.track) window.umami.track(name, detail);
      else if (window.gtag) window.gtag("event", name, detail);
      else if (window.va) window.va("event", { name: name, data: detail });
    } catch (error) { /* 측정 실패가 화면을 막지 않게 한다 */ }
  };

  document.addEventListener("click", function (event) {
    var link = event.target.closest("[data-track]");
    if (!link) return;
    track(link.getAttribute("data-track"), {
      page: location.pathname,
      place: link.getAttribute("data-place") || "",
      seller: link.getAttribute("data-seller") || "",
      from: document.body.getAttribute("data-from") || ""
    });
  });
})();
