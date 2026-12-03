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

  // 측정 도구가 붙으면 여기로 클릭이 모인다. 도구가 없으면 아무 일도 하지 않는다.
  var track = function (name, detail) {
    try {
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
      from: document.body.getAttribute("data-from") || ""
    });
  });
})();
