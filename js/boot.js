/* İlk çizimden önce çalışır: tema (kayıtlı seçim, yoksa sistem tercihi) ve "betik var" işareti.
   Sayfanın içine gömülü değil, ayrı dosya: böylece güvenlik ilkesi (CSP) gömülü betiğe izin vermek zorunda kalmaz. */
(function () {
  var r = document.documentElement, t = null;
  if (r.hasAttribute("data-deck")) r.className = "js is-booting"; // slayt sahnesi olan sayfa
  try { t = localStorage.getItem("bk_portfolio_theme"); } catch (e) {}
  if (t !== "light" && t !== "dark") t = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  r.setAttribute("data-theme", t);
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", t === "dark" ? "#0b1320" : "#eef1f5");
})();
