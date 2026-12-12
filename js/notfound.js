/* 404 sayfası: cam, imlecin (ya da parmağın) altına kayar. Hareket azaltma açıksa yerinde durur. */
(function () {
  var pane = document.getElementById("pane");
  if (!pane || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
  var box = pane.parentNode;
  box.parentNode.addEventListener("pointermove", function (e) {
    var r = box.getBoundingClientRect();
    pane.classList.add("is-held");
    pane.style.setProperty("--x", Math.max(0, Math.min(r.width - pane.offsetWidth, e.clientX - r.left - pane.offsetWidth / 2)).toFixed(1) + "px");
  });
})();
