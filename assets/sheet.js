/* 정리본(/v/번호): 이미지로 저장, 체크리스트 기억.
   - 인스타그램·스레드·페이스북·카카오톡·네이버·라인 앱 안 브라우저는 내려받기가 막히는 일이 많아
     이미지를 화면에 띄우고 "길게 눌러 저장" 안내를 보여 준다.
   - 체크 표시는 이 기기(localStorage)에만 남는다. 서버로 보내지 않는다. */
(function () {
  "use strict";
  var ua = navigator.userAgent || "";
  var inApp = /Instagram|FBAN|FBAV|Threads|Barcelona|KAKAOTALK|NAVER|Line\//i.test(ua);

  var save = document.querySelector("[data-save]");
  var box = document.getElementById("save-box");
  if (save && box) {
    var img = box.querySelector("img");
    var close = box.querySelector("[data-save-close]");
    var open = function () {
      if (!img.getAttribute("src")) img.setAttribute("src", save.getAttribute("href"));
      box.hidden = false;
      close.focus();
    };
    var shut = function () {
      box.hidden = true;
      save.focus();
    };
    save.addEventListener("click", function (event) {
      if (!inApp && "download" in save) return;   // 보통 브라우저는 바로 내려받는다
      event.preventDefault();
      open();
    });
    close.addEventListener("click", shut);
    box.addEventListener("click", function (event) { if (event.target === box) shut(); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !box.hidden) shut(); });
  }

  var no = document.body.getAttribute("data-no");
  var boxes = document.querySelectorAll("[data-check]");
  if (no && boxes.length) {
    var key = "cruise-allimi:sheet:" + no;
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (error) { saved = {}; }
    Array.prototype.forEach.call(boxes, function (input) {
      var id = input.getAttribute("data-check");
      input.checked = !!saved[id];
      input.addEventListener("change", function () {
        if (input.checked) saved[id] = 1; else delete saved[id];
        try { localStorage.setItem(key, JSON.stringify(saved)); } catch (error) { /* 저장 공간이 막힌 브라우저 */ }
      });
    });
  }
})();
