(function () {
  fetch("/api/public/config").then(function (r) { return r.json(); }).then(function (cfg) {
    if (!cfg || !cfg.waitlistMode) return;
    document.querySelectorAll("[data-trial-cta], a[href^='/signup.html']").forEach(function (el) {
      if (el.tagName === "A") el.textContent = "Join the waitlist";
    });
  }).catch(function () {});
})();
