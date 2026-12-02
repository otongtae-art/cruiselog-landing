const initMobileNavigation = () => {
  document.querySelectorAll(".mobile-nav").forEach((navigation) => {
    navigation.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        navigation.open = false;
      }
    });
  });
};

const initHeroVideo = () => {
  const video = document.querySelector("#hero-video");
  const control = document.querySelector("#video-control");
  const label = document.querySelector("#video-control-label");

  if (!video || !control || !label) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  let isVisible = true;
  let userPaused = false;

  const syncControl = () => {
    const isPlaying = !video.paused && !video.ended;
    control.dataset.state = isPlaying ? "playing" : "paused";
    label.textContent = isPlaying ? "영상 일시정지" : "영상 재생";
    control.setAttribute("aria-label", label.textContent);
  };

  const playWhenAllowed = () => {
    if (reducedMotion.matches || saveData || !isVisible || userPaused || document.hidden) {
      video.pause();
      syncControl();
      return;
    }

    video.play().catch(syncControl);
  };

  control.hidden = false;
  video.addEventListener("play", syncControl);
  video.addEventListener("pause", syncControl);
  video.addEventListener("ended", syncControl);

  control.addEventListener("click", () => {
    if (video.paused) {
      userPaused = false;
      video.play().catch(syncControl);
    } else {
      userPaused = true;
      video.pause();
    }
  });

  reducedMotion.addEventListener?.("change", playWhenAllowed);
  document.addEventListener("visibilitychange", playWhenAllowed);

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      playWhenAllowed();
    }, { threshold: 0.2 });

    observer.observe(video);
  }

  window.setTimeout(playWhenAllowed, 350);
};

initMobileNavigation();
initHeroVideo();
