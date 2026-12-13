/* Burak Kaya portföyü: dil, tema ve cam sürgülü slayt sahnesi. Çerçeve ve hazır kütüphane yok. */
(function () {
  "use strict";

  var win = window, doc = document, root = doc.documentElement;
  if (!root.classList.contains("js")) root.classList.add("js", "is-booting"); // boot.js yüklenemediyse sahne yine kurulsun
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var lerp = function (a, b, k) { return a + (b - a) * k; };
  var mq = function (q) { return win.matchMedia ? win.matchMedia(q) : { matches: false }; };
  var mqReduce = mq("(prefers-reduced-motion: reduce)");
  var mqAxisY = mq("(max-width: 820px), (max-aspect-ratio: 10/11)"); // telefon ve dik ekran: levha yatay durur, dikey süpürür
  var mqFine = mq("(hover: hover) and (pointer: fine)");
  var mqDark = mq("(prefers-color-scheme: dark)");
  var mqFlow = mq("(max-height: 480px)"); // çok basık ekran (yatay tutulan telefon): slayt sahnesi yerine alt alta akan sayfa

  /* ---------- Dil ---------- */
  var I18N = win.BK_I18N || { tr: {}, en: {} };
  var LKEY = "bk_portfolio_lang", TKEY = "bk_portfolio_theme"; // aynı alan adındaki başka uygulamalarla çakışmasın diye özel adlar
  var lang = "tr", langListeners = [];
  function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key]) || I18N.tr[key] || "";
    if (vars) for (var k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  // Öncelik: adres çubuğu (?lang=) > kayıtlı seçim > tarayıcı dili (Türkçe ise Türkçe, değilse İngilizce).
  function pickLang() {
    var q = null;
    try { q = new URLSearchParams(location.search).get("lang"); } catch (e) {}
    if (q === "tr" || q === "en") return q;
    var s = stored(LKEY);
    if (s === "tr" || s === "en") return s;
    return String(navigator.language || "tr").toLowerCase().indexOf("tr") === 0 ? "tr" : "en";
  }
  function applyLang(next) {
    lang = next; root.lang = lang;
    $$("[data-i18n]").forEach(function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    $$("[data-i18n-aria]").forEach(function (n) { n.setAttribute("aria-label", t(n.getAttribute("data-i18n-aria"))); });
    $$("[data-i18n-ph]").forEach(function (n) { n.setAttribute("placeholder", t(n.getAttribute("data-i18n-ph"))); });
    $$("[data-i18n-content]").forEach(function (n) { n.setAttribute("content", t(n.getAttribute("data-i18n-content"))); });
    doc.title = t("meta_title");
    $$(".lang button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-lang") === lang)); });
    langListeners.forEach(function (fn) { fn(); });
  }
  win.BK = { t: t, onLang: function (fn) { langListeners.push(fn); }, lang: function () { return lang; }, reduce: function () { return mqReduce.matches; } };

  /* Dil ve tema değişimi de sitenin geri kalanı gibi eğik bir silmeyle olur (tarayıcı destekliyorsa). */
  function wipe(fn) {
    if (!doc.startViewTransition || mqReduce.matches) { fn(); return; }
    var done = function () { root.classList.remove("vt-wipe"); };
    root.classList.add("vt-wipe");
    try { doc.startViewTransition(fn).finished.then(done, done); } catch (e) { done(); fn(); }
  }
  $$(".lang button").forEach(function (b) {
    b.addEventListener("click", function () {
      var l = b.getAttribute("data-lang");
      if (l === lang) return;
      store(LKEY, l);
      wipe(function () { applyLang(l); });
    });
  });

  /* ---------- Tema ---------- */
  var themeBtn = $("#theme"), metaTheme = $('meta[name="theme-color"]');
  function curTheme() { return root.getAttribute("data-theme") === "dark" ? "dark" : "light"; }
  function renderTheme() {
    var c = curTheme();
    themeBtn.setAttribute("aria-label", t(c === "dark" ? "theme_light" : "theme_dark"));
    if (metaTheme) metaTheme.setAttribute("content", c === "dark" ? "#121110" : "#f1eee7");
  }
  themeBtn.addEventListener("click", function () {
    var next = curTheme() === "dark" ? "light" : "dark";
    wipe(function () { root.setAttribute("data-theme", next); store(TKEY, next); renderTheme(); });
  });
  if (mqDark.addEventListener) mqDark.addEventListener("change", function (e) { // seçim yapılmadıysa sistem tercihini izle
    var s = stored(TKEY);
    if (s === "light" || s === "dark") return;
    root.setAttribute("data-theme", e.matches ? "dark" : "light"); renderTheme();
  });
  langListeners.push(renderTheme);

  /* ---------- Sahne ---------- */
  var stage = $("#main"), bar = $("#bar"), rail = $("#rail"), cover = $("#cover"), slabsBox = $("#slabs");
  var bead = $("#bead"), railNow = $("#rail-now"), railCount = $("#rail-count"), live = $("#live");
  var links = $$("a[data-go]", rail);
  var TONE = { signal: "var(--signal)", tl: "var(--tl)", tt: "var(--tt)", kk: "var(--kk)", steel: "var(--steel)", tri: "var(--steel)" };
  // Geçişte katman katman yerine oturan öğeler (okuma sırasıyla; bkz. shift)
  var DEPTH = ".intro__text > *, .intro__show, .hint, .proj__title, .proj__info > *, .pane, .about__text > *, .card, .how > .h-big, .step, .contact > *";
  var slides = $$(".slide", stage).map(function (el, i) {
    el.style.zIndex = String(i + 1);
    var dp = $$(DEPTH, el);
    dp.forEach(function (n) { n.classList.add("dp"); });
    return { el: el, id: el.id, inner: $(".slide__in", el), bg: $(".slide__bg", el), dp: dp, scroll: $(".slide__scroll", el), content: $(".slide__content", el), head: $("h1, h2", el), videos: $$("video", el), pane: !!$(".pane video", el), tone: el.getAttribute("data-tone"), on: false, clip: false, shifted: false };
  });
  var N = slides.length;
  var SVGNS = "http://www.w3.org/2000/svg";
  function grip(cls, d) { // levhanın üstündeki küçük ok
    var gEl = doc.createElement("span"), svg = doc.createElementNS(SVGNS, "svg"), path = doc.createElementNS(SVGNS, "path");
    gEl.className = "slab__grip " + cls;
    [["viewBox", "0 0 9 16"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    path.setAttribute("d", d);
    svg.appendChild(path); gEl.appendChild(svg);
    return gEl;
  }
  var slabs = [];
  for (var bj = 0; bj < N - 1; bj++) {
    var sb = doc.createElement("button"), sbBody = doc.createElement("span");
    sb.type = "button"; sb.className = "slab";
    sb.inert = true; // görevi (ileri/geri) belli olana dek yalnızca görseldir: odaklanamaz, ekran okuyucuya okunmaz
    sbBody.className = "slab__body";
    sbBody.appendChild(grip("slab__grip--next", "M2 2l5 6-5 6"));
    sbBody.appendChild(grip("slab__grip--prev", "M7 2 2 8l5 6"));
    sb.appendChild(sbBody);
    sb.style.setProperty("--tone-a", TONE[slides[bj].tone] || "#fff");
    sb.style.setProperty("--tone-b", TONE[slides[bj + 1].tone] || "#fff");
    slabsBox.appendChild(sb);
    slabs.push({ el: sb, on: false, role: "" });
  }

  /* Chromium'da levha arkasındaki görüntüyü gerçekten kırar: kenarlara doğru artan bir yer değiştirme haritası,
     üç renk kanalına biraz farklı uygulanır (kenarlarda ince renk saçılması). Diğer tarayıcılarda buzlu cam kalır. */
  /* Harita 128x2 piksellik hazır bir PNG: kırmızı kanal = 128 + 127*d, d = -/+ |k|^3,2 (k soldan sağa -1..1; ortada düz, kenarda içe bükülür),
     yeşil ve mavi = 128. Sayfada tuvalle (canvas) üretilmez: ilk tuval kullanımı taze açılan sekmede ~100 ms sürüp ilk çizimi geciktiriyordu. */
  var LENS_MAP = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAACCAIAAAAfJENPAAAAUElEQVR42u2QMQ5AIQhDqyf33Ir6B4OpKIvLX2xeGlggbZCUMjAo6gMBRIeqa91o6kxf3QOr83BcL+QdNN89TBZmZjcINcY1Fmp4dh7x9Ks+tJxbCLNNxXcAAAAASUVORK5CYII=";
  var lens = null;
  function setupLens() {
    if (lens) return;
    var ua = navigator.userAgentData;
    var chromium = !!(ua && ua.brands && ua.brands.some(function (b) { return /chromium/i.test(b.brand); }));
    if (!chromium || !mqFine.matches || mqReduce.matches) return;
    var mk = function (name, attrs, parent) { var n = doc.createElementNS(SVGNS, name); for (var a in attrs) n.setAttribute(a, attrs[a]); parent.appendChild(n); return n; };
    var svg = mk("svg", { width: "0", height: "0", "aria-hidden": "true", focusable: "false", style: "position:absolute" }, doc.body);
    var f = mk("filter", { id: "slab-lens", x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" }, svg);
    var map = mk("feImage", { href: LENS_MAP, x: "0", y: "0", width: "120", height: "1200", preserveAspectRatio: "none", result: "map" }, f);
    [["r", 78, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"], ["g", 88, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"], ["b", 98, "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"]].forEach(function (ch) {
      mk("feDisplacementMap", { "in": "SourceGraphic", in2: "map", scale: String(ch[1]), xChannelSelector: "R", yChannelSelector: "G", result: "d" + ch[0] }, f);
      mk("feColorMatrix", { "in": "d" + ch[0], type: "matrix", values: ch[2], result: ch[0] }, f);
    });
    mk("feBlend", { "in": "r", in2: "g", mode: "screen", result: "rg" }, f);
    mk("feBlend", { "in": "rg", in2: "b", mode: "screen", result: "rgb" }, f);
    mk("feGaussianBlur", { "in": "rgb", stdDeviation: "2.2" }, f);
    lens = map;
  }
  function sizeLens() { // harita levhanın ölçüsüne uymalı; dikey düzende (telefon) kullanılmaz
    if (!lens) return;
    var on = axis === "x";
    root.classList.toggle("has-lens", on);
    if (on) { lens.setAttribute("width", String(M.w)); lens.setAttribute("height", String(Math.ceil(H * 1.32) + 2)); }
  }

  var axis = "x", W = 0, H = 0, M = { w: 110, ext: 0, parkN: 0, parkP: 0, offN: 0, offP: 0 };
  var SKEW = 9; // levhanın geçerken yattığı en büyük açı (derece)
  var cur = 0, tr = null, queue = null, rafId = 0, booted = false, flow = false, liveIdx = -1, focusAfter = -1, interacted = false, banded = false;

  function measure() {
    axis = mqAxisY.matches ? "y" : "x";
    root.setAttribute("data-axis", axis);
    W = stage.clientWidth; H = stage.clientHeight;
    root.style.setProperty("--sh", H + "px");
    var peekN, peekP;
    if (axis === "x") { M.w = Math.round(clamp(W * .085, 88, 136)); M.ext = W; peekN = 22; peekP = 22; }
    else { M.w = rail.offsetHeight + 14; M.ext = H; peekN = M.w; peekP = 0; } // telefonda alt çubuğun camı levhanın kendisidir
    root.style.setProperty("--slab-w", M.w + "px");
    M.parkN = M.ext - peekN + M.w / 2; M.parkP = peekP - M.w / 2;
    M.offN = M.ext + M.w * 1.4; M.offP = -M.w * 1.4;
    sizeLens();
  }

  /* Bir levhayı yerine koy. pos: levhanın orta çizgisi (px), th: yatma açısı. */
  function putSlab(j, pos, th, u) {
    var s = slabs[j];
    var on = pos + M.w / 2 > 1 && pos - M.w / 2 < M.ext - 1;
    if (on !== s.on) { s.on = on; s.el.classList.toggle("is-on", on); }
    if (!on) return;
    var d = (pos - M.w / 2).toFixed(2);
    s.el.style.transform = axis === "x" ? "translate3d(" + d + "px,0,0) skewX(" + th.toFixed(3) + "deg)" : "translate3d(0," + d + "px,0) skewY(" + th.toFixed(3) + "deg)";
    s.el.style.setProperty("--u", u.toFixed(3));
  }
  function hideSlab(j) { var s = slabs[j]; if (s.on) { s.on = false; s.el.classList.remove("is-on"); } }

  /* Bir slaydın görünen kenarını pos çizgisine çek: dış kutu kayar ve yatar, iç kutu ters dönüşümle yerinde kalır. */
  function putEdge(i, pos, th) {
    var s = slides[i];
    if (pos <= 0) { if (s.clip) { s.clip = false; s.el.style.transform = ""; s.inner.style.transform = ""; } return; }
    s.clip = true;
    var p = pos.toFixed(2), a = th.toFixed(3), b = (-th).toFixed(3);
    if (axis === "x") { s.el.style.transform = "translate3d(" + p + "px,0,0) skewX(" + a + "deg)"; s.inner.style.transform = "skewX(" + b + "deg) translate3d(-" + p + "px,0,0)"; }
    else { s.el.style.transform = "translate3d(0," + p + "px,0) skewY(" + a + "deg)"; s.inner.style.transform = "skewY(" + b + "deg) translate3d(0,-" + p + "px,0)"; }
  }
  function show(i, on) { var s = slides[i]; if (s.on !== on) { s.on = on; s.el.classList.toggle("is-on", on); } }
  /* İçeriğin hafif paralaksı. dz: derinlik payı (px). Slaydın öğeleri (başlık, metin, eylemler, çerçeve...) okuma sırasıyla biraz daha
     derinde durur: sıradakiler dz'nin artan bir kesriyle geride kalır, böylece içerik cam süpürürken tek blok değil, katman katman yerine oturur. */
  function tx(v) { return axis === "x" ? "translate3d(" + v.toFixed(2) + "px,0,0)" : "translate3d(0," + v.toFixed(2) + "px,0)"; }
  function shift(s, d, o, dz) {
    dz = dz || 0;
    if (Math.abs(d) < .01 && o > .999 && Math.abs(dz) < .01) {
      if (s.shifted) { s.shifted = false; s.content.style.transform = ""; s.content.style.opacity = ""; s.dp.forEach(function (n) { n.style.transform = ""; }); }
      return;
    }
    s.shifted = true;
    s.content.style.transform = tx(d);
    s.content.style.opacity = o.toFixed(3);
    s.dp.forEach(function (n, i) { n.style.transform = i ? tx(dz * (1 - Math.pow(.72, i))) : ""; });
  }
  function ease3(x) { return x * x * (3 - 2 * x); }

  /* lo ile hi slaytları arasındaki geçişin u anı (0: lo tam görünür, 1: hi tam görünür).
     Aradaki levha süpürür; lo'nun geri levhası çıkar, hi'nin ileri levhası girer. */
  function layout(lo, hi, u) {
    var uc = clamp(u, 0, 1);
    var th = -SKEW * Math.sin(Math.PI * uc);
    var sweep = lerp(M.parkN, M.parkP, u);
    var exitP = lerp(M.parkP, M.offP, ease3(clamp(uc / .45, 0, 1)));
    var enterP = lerp(M.offN, M.parkN, ease3(clamp((uc - .55) / .45, 0, 1)));
    for (var j = 0; j < N - 1; j++) {
      if (j === hi - 1) putSlab(j, sweep, th, uc);
      else if (j === lo - 1) putSlab(j, exitP, 0, 1);
      else if (j === hi) putSlab(j, enterP, 0, 0);
      else hideSlab(j);
    }
    for (var i = 0; i < N; i++) {
      if (i === lo) { show(i, uc < 1); putEdge(i, -1, 0); }
      else if (i === hi) { var v = sweep < M.ext + 2; show(i, v); if (v) putEdge(i, sweep, th); }
      else if (i === hi + 1) { var v2 = enterP < M.ext; show(i, v2); if (v2) putEdge(i, enterP, 0); }
      else show(i, false);
    }
    var P = axis === "x" ? Math.min(96, W * .06) : 46;
    shift(slides[lo], -uc * P * .55, 1 - uc * .5, -P * .5 * ease3(uc));
    shift(slides[hi], (1 - uc) * P, 1, P * 1.2 * Math.pow(1 - uc, 1.6));
    railAt(lo, hi, uc);
  }
  function layoutRest() { if (cur < N - 1) layout(cur, cur + 1, 0); else layout(cur - 1, cur, 1); }

  /* ---------- Alt ray ---------- */
  var railPos = [];
  bead.addEventListener("animationend", function () { bead.classList.remove("is-land"); });
  function measureRail() {
    var r0 = rail.getBoundingClientRect();
    railPos = links.map(function (a) { var r = a.getBoundingClientRect(); return { x: r.left - r0.left, w: r.width }; });
  }
  function railAt(lo, hi, u) {
    if (axis !== "x" || !railPos[hi]) return;
    var a = railPos[lo], b = railPos[hi], k = ease3(u);
    var x = lerp(a.x, b.x, k), w = lerp(a.w, b.w, k) + Math.sin(Math.PI * u) * Math.abs(b.x - a.x) * .18;
    bead.style.transform = "translate3d(" + x.toFixed(1) + "px,0,0) scaleX(" + (w / 100).toFixed(4) + ")";
  }
  function slideName(i) { return links[i] ? links[i].textContent.replace(/\s+/g, " ").trim() : ""; }
  function markRail(k) {
    links.forEach(function (a, i) { if (i === k) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    railNow.textContent = slideName(k);
    railCount.textContent = (k + 1) + " / " + N;
  }
  function setLive(k) { // başlığı kalınlaşan (canlı) slayt
    if (liveIdx === k) return;
    liveIdx = k;
    slides.forEach(function (s, i) { s.el.classList.toggle("is-live", i === k); });
  }

  /* ---------- Videolar ---------- */
  // Kayıtlar her zaman GitHub Pages'ten gelir: orası parça isteklerini (Range) destekler, iPhone'daki Safari bunu şart koşar.
  var GH = "burakkayadev.github.io";
  var local = location.hostname === GH || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === "file:";
  var VBASE = local ? "media/" : "https://" + GH + "/media/";
  if (!local) { var pc = doc.createElement("link"); pc.rel = "preconnect"; pc.href = "https://" + GH; doc.head.appendChild(pc); }
  function arm(v) { if (!v.getAttribute("src")) v.src = v.getAttribute("data-src").replace("media/", VBASE); }
  function playV(v) { arm(v); var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  function playSlide(i) {
    if (mqReduce.matches || doc.hidden) return;
    slides[i].videos.forEach(function (v) { if (v.getAttribute("data-user") !== "paused") playV(v); });
  }
  function pauseSlide(i) { slides[i].videos.forEach(function (v) { if (!v.paused) v.pause(); }); }
  /* Çerçeve (pane) içindeki kayıtlar slayt yerine oturunca başlar (rest içinde), geçişle birlikte değil: bir kaydın ilk karesi çizilirken
     çözücü kurulur ve ekran kartı bir kez derleme yapar (50-100 ms); bu, hareketin ortasına denk gelirse geçiş takılır. Geçiş sırasında çerçevede kapak görüntüsü durur. */
  function armNear(k) { // komşu slaytların kayıtları hazır beklesin (yalnızca başlık bilgisi indirilir)
    if (mqReduce.matches) return;
    [k + 1, k - 1].forEach(function (i) { if (slides[i]) slides[i].videos.forEach(function (v) { if (!v.getAttribute("src")) { v.preload = "metadata"; arm(v); } }); });
  }
  doc.addEventListener("visibilitychange", function () {
    if (doc.hidden) slides.forEach(function (s, i) { pauseSlide(i); });
    else if (booted && !dialogOpen() && !tr) playSlide(cur); // geçiş sürüyorsa kayıtlar yerine oturunca başlar
  });
  if ("IntersectionObserver" in win) { // akış halinde (sahne kapalıyken) kayıt ekrana girince oynar
    var vio = new IntersectionObserver(function (es) {
      if (!flow) return;
      es.forEach(function (en) {
        var v = en.target;
        if (en.isIntersecting && !mqReduce.matches && v.getAttribute("data-user") !== "paused") playV(v); else if (!v.paused) v.pause();
      });
    }, { threshold: .25 });
    slides.forEach(function (s) { s.videos.forEach(function (v) { vio.observe(v); }); });
  }
  $$("[data-playpause]").forEach(function (b) {
    var s = slides[indexOfId(b.getAttribute("data-playpause"))];
    if (!s) return;
    function isPaused() { return s.videos.every(function (v) { return v.getAttribute("data-user") === "paused"; }); }
    function render() {
      var p = isPaused(), many = s.videos.length > 1;
      if (p) b.setAttribute("data-paused", ""); else b.removeAttribute("data-paused");
      b.setAttribute("aria-label", t(p ? (many ? "recs_play" : "rec_play") : (many ? "recs_pause" : "rec_pause")));
    }
    b.addEventListener("click", function () {
      var p = isPaused();
      s.videos.forEach(function (v) { v.setAttribute("data-user", p ? "" : "paused"); if (p) playV(v); else v.pause(); });
      render();
    });
    if (mqReduce.matches) s.videos.forEach(function (v) { v.setAttribute("data-user", "paused"); }); // hareket azaltma: kayıt kendiliğinden başlamaz
    langListeners.push(render); render();
  });

  /* ---------- Geçiş motoru ---------- */
  function bez(x1, y1, x2, y2) { // cubic-bezier(x1, y1, x2, y2) eğrisi
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var lo = 0, hi = 1, k = x;
      for (var i = 0; i < 22; i++) { // ikiye bölme: her eğride güvenli
        var bx = 3 * x1 * k * (1 - k) * (1 - k) + 3 * x2 * k * k * (1 - k) + k * k * k;
        if (Math.abs(bx - x) < 1e-5) break;
        if (bx < x) lo = k; else hi = k;
        k = (lo + hi) / 2;
      }
      return 3 * y1 * k * (1 - k) * (1 - k) + 3 * y2 * k * k * (1 - k) + k * k * k;
    };
  }
  var easeIO = bez(.72, 0, .18, 1), easeOut = bez(.22, .7, .2, 1);

  function indexOfId(id) { for (var i = 0; i < slides.length; i++) if (slides[i].id === id) return i; return -1; }
  function dialogOpen() { return !!doc.querySelector("dialog[open]"); }

  function begin(from, to, drag) {
    stopWarm();
    tr = { from: from, to: to, lo: Math.min(from, to), hi: Math.max(from, to), u: to > from ? 0 : 1, drag: !!drag };
    warmed[tr.hi] = true; // eğik haliyle şimdi zaten çizilecek
    stage.classList.add("is-moving");
    resetTilt();
    slabs.forEach(function (sl) { sl.el.classList.remove("is-nudge"); });
    if (!drag) setLive(to);
    markRail(to);
    // Giriş şeritlerindeki kayıtlar hareket boyunca durur, slayt yerine oturunca (rest) yeniden başlar: eğik şeritte oynayan kayıt varken
    // Chrome sahneyi ekran hızının yarısında çiziyor (ölçüldü: 165 Hz ekranda geçiş 83 kare/sn; şeritler durunca 165).
    if (!slides[from].pane) pauseSlide(from);
  }
  function settle(index) {
    var changed = index !== cur;
    cur = index; tr = null;
    stage.classList.remove("is-moving");
    rest(changed);
    if (focusAfter === cur && slides[cur].head) slides[cur].head.focus({ preventScroll: true });
    focusAfter = -1;
    if (queue !== null) { var q = queue; queue = null; if (q !== cur) go(q, { chained: true }); }
    if (!tr) warmLater(450);
  }
  function rest(announce) {
    var k = cur;
    layoutRest();
    setLive(k);
    slides.forEach(function (s, i) {
      var on = i === k;
      s.el.inert = !on;
      s.el.classList.toggle("is-current", on);
      if (on) playSlide(i); else pauseSlide(i);
    });
    slabs.forEach(function (s, j) {
      var role = j === k ? "next" : j === k - 1 ? "prev" : "";
      s.role = role;
      if (role) { s.el.setAttribute("data-role", role); s.el.setAttribute("aria-label", t(role === "next" ? "slab_next" : "slab_prev", { name: slideName(role === "next" ? k + 1 : k - 1) })); }
      else s.el.removeAttribute("data-role");
      s.el.inert = !role;
    });
    markRail(k); syncOver();
    if (announce && !mqReduce.matches) bead.classList.add("is-land"); // alt raydaki gösterge vardığı yerde bir an parlar (animationend kaldırır)
    if (announce) {
      try { history.replaceState(null, "", k === 0 ? location.pathname + location.search : "#" + slides[k].id); } catch (e) {}
      live.textContent = t("live_pos", { name: slideName(k), n: k + 1, total: N });
      setTimeout(function () { armNear(k); }, 700);
    }
  }
  function tween(target, dur, ease, done) {
    var u0 = tr.u, t0 = performance.now();
    cancelAnimationFrame(rafId);
    (function frame(now) {
      var p = clamp((now - t0) / dur, 0, 1);
      tr.u = lerp(u0, target, ease(p));
      layout(tr.lo, tr.hi, tr.u);
      if (p < 1) rafId = requestAnimationFrame(frame); else done();
    })(t0);
  }
  function spring(target, v, done) { // bırakılan levha yay gibi yerine oturur; v: u birimi / ms
    var x = tr.u, last = performance.now(), K = 190, C = 26;
    v *= 1000;
    cancelAnimationFrame(rafId);
    (function frame(now) {
      // Geçen gerçek süre küçük adımlara bölünür: yavaş cihazda kare düşse de yay gerçek zamanda oturur.
      var el = Math.min(.25, Math.max(0, (now - last) / 1000)), n = Math.max(1, Math.ceil(el / .008)), dt = el / n; last = now;
      for (var i = 0; i < n; i++) { v += (-K * (x - target) - C * v) * dt; x += v * dt; }
      if (Math.abs(x - target) < .0015 && Math.abs(v) < .03) { tr.u = target; layout(tr.lo, tr.hi, target); done(); return; }
      tr.u = x; layout(tr.lo, tr.hi, clamp(x, -.03, 1.03));
      rafId = requestAnimationFrame(frame);
    })(last);
  }
  function go(index, opts) {
    opts = opts || {};
    index = clamp(index, 0, N - 1);
    if (!booted || dialogOpen()) return;
    interacted = true;
    if (opts.focus) focusAfter = index;
    if (tr) { queue = index; return; }
    if (index === cur) { if (focusAfter === cur && slides[cur].head) slides[cur].head.focus({ preventScroll: true }); focusAfter = -1; return; }
    if (mqReduce.matches) { settle(index); return; } // hareket azaltma: geçiş anında olur
    begin(cur, index, false);
    var D = axis === "x" ? 1050 : 840, far = Math.abs(index - cur) > 1;
    tween(index > cur ? 1 : 0, opts.chained ? D * .8 : far ? D * 1.12 : D, opts.chained ? easeOut : easeIO, function () { settle(index); });
  }
  function step(d) { go((queue !== null ? queue : tr ? tr.to : cur) + d); }

  /* ---------- Isınma ----------
     Prova yalnızca açılıştaki geçişi çizer. Öbür slaytların içeriği (cam kartlar, oynamış bir kaydın karesi) eğik haliyle ilk kez
     geçişin ortasında çizilince ekran kartı yeni bir çizim türü derler ve o kare 40-100 ms takılır (ölçüldü: 3→4, 5→4, 3→2 geçişleri).
     Sahne boştayken her slayt bir kez, ekrandaki opak slaydın arkasında (görünmez) geçişteki eğik halleriyle birkaç kare çizdirilir;
     derleme o sırada olur. Dinlenirken ekranda görünen slayda (telefonda alttaki camın arkası) dokunulmaz. */
  var warmed = [], warmedVid = false, warmT = 0, warming = null;
  function warmLater(ms) { clearTimeout(warmT); warmT = setTimeout(warmNext, ms); }
  function hasFrame(s) { return s.pane && s.videos.some(function (v) { return v.readyState >= 2 && v.played && v.played.length > 0; }); }
  function stopWarm() {
    clearTimeout(warmT);
    var s = warming;
    if (!s) return;
    warming = null;
    s.el.classList.remove("is-warming");
    var i = slides.indexOf(s);
    putEdge(i, -1, 0); shift(s, 0, 1); show(i, false);
  }
  function warmNext() {
    if (warming || !booted || flow || tr || mqReduce.matches || stage.classList.contains("is-moving")) return; // geçiş bitince settle yeniden çağırır
    if (doc.hidden || dialogOpen()) { warmLater(1000); return; }
    var i = -1;
    for (var d = 1; d < N && i < 0; d++) {
      [cur + d, cur - d].forEach(function (j) {
        var s = slides[j];
        if (i < 0 && j > 0 && s && !s.on && (!warmed[j] || (!warmedVid && hasFrame(s)))) i = j;
      });
    }
    if (i < 0) return;
    var s = slides[i], n = 0, P = axis === "x" ? Math.min(96, W * .06) : 46;
    var states = [.15, .3, .45, .6, .75, .9]; // geçişin u anları: kenar ekranı süpürürken içerik farklı kırpılır, her biri ayrı çizim türü isteyebilir
    warmed[i] = true; if (hasFrame(s)) warmedVid = true;
    warming = s; s.el.classList.add("is-warming");
    (function frame() {
      if (warming !== s) return; // bu arada geçiş başladı: stopWarm temizledi
      if (n < states.length) {
        var u = states[n++];
        show(i, true); putEdge(i, lerp(M.parkN, M.parkP, u), -SKEW * Math.sin(Math.PI * u)); shift(s, (1 - u) * P, 1, P * 1.2 * Math.pow(1 - u, 1.6));
        requestAnimationFrame(frame); return;
      }
      stopWarm(); layoutRest();
      warmLater(160);
    })();
  }

  /* ---------- Sürükleme ---------- */
  function band(s, instant) { // ilk ve son slaytta lastik gibi esneme
    var c = slides[cur].content;
    if (!s) {
      if (!banded) return;
      banded = false;
      if (instant) { c.style.transition = ""; c.style.transform = ""; return; }
      c.style.transition = "transform .5s cubic-bezier(.2,.7,.2,1)"; c.style.transform = "";
      setTimeout(function () { c.style.transition = ""; }, 520);
      return;
    }
    banded = true;
    var d = (s > 0 ? -1 : 1) * 46 * (1 - 1 / (1 + Math.abs(s) * 2.2));
    c.style.transition = "none";
    c.style.transform = axis === "x" ? "translate3d(" + d.toFixed(1) + "px,0,0)" : "translate3d(0," + d.toFixed(1) + "px,0)";
  }
  function abortDrag() {
    cancelAnimationFrame(rafId);
    pauseSlide(tr.to);
    tr = null; stage.classList.remove("is-moving");
    setLive(cur); markRail(cur); layoutRest();
    playSlide(cur); // begin durdurduysa (giriş şeritleri) yeniden başlasın
  }
  function dragTo(s) { // s: ileri (+) ya da geri (-) doğru alınan yol, slayt biriminde
    if (tr && !tr.drag) return; // başka bir geçiş sürüyor
    interacted = true;
    var dir = s >= 0 ? 1 : -1, tgt = cur + dir;
    if (tgt < 0 || tgt > N - 1) { if (tr) abortDrag(); band(s); return; }
    band(0, true);
    if (!tr || tr.to !== tgt) { if (tr) abortDrag(); begin(cur, tgt, true); }
    var a = clamp(Math.abs(s), 0, 1);
    tr.u = dir > 0 ? a : 1 - a;
    setLive(a > .45 ? tgt : cur);
    layout(tr.lo, tr.hi, tr.u);
  }
  function dragEnd(v) { // v: bırakma anındaki hız (s birimi / ms)
    if (!tr) { band(0); return; }
    var tgt = tr.to, dir = tgt > cur ? 1 : -1;
    var a = dir > 0 ? tr.u : 1 - tr.u, vt = v * dir;
    var commit = vt > .0009 ? a > .04 : vt < -.0009 ? false : a > .33;
    tr.drag = false;
    setLive(commit ? tgt : cur);
    if (!commit) markRail(cur);
    spring(commit ? (dir > 0 ? 1 : 0) : (dir > 0 ? 0 : 1), v, function () { settle(commit ? tgt : cur); });
  }
  function velocity(pts, now) { // son ~70 ms'deki hız; bırakmadan önce duraklandıysa sıfır
    if (pts.length < 2) return 0;
    var b = pts[pts.length - 1], a = pts[0];
    if (now - b.t > 90) return 0;
    for (var i = pts.length - 2; i >= 0; i--) { a = pts[i]; if (b.t - a.t > 70) break; }
    return b.t - a.t > 0 ? (b.s - a.s) / (b.t - a.t) : 0;
  }

  /* İçeriği sığmayan slayt kendi içinde kayar; kenara dayanınca sıra geçişe gelir. */
  function scrollerOf(target) {
    var n = target;
    while (n && n !== stage && n.nodeType === 1) {
      if (n.scrollHeight - n.clientHeight > 1) { var oy = getComputedStyle(n).overflowY; if (oy === "auto" || oy === "scroll") return n; }
      n = n.parentNode;
    }
    return null;
  }
  function canScroll(el, dir) {
    if (!el) return false;
    var max = el.scrollHeight - el.clientHeight;
    return dir > 0 ? el.scrollTop < max - 1 : el.scrollTop > 1;
  }

  /* Tekerlek ve dokunmatik yüzey: bir hareket bir slayt. Ataletin kuyruğu yeni hareket sayılmaz. */
  var wh = { last: 0, abs: 0, acc: 0, fired: false, lock: 0, inner: false };
  win.addEventListener("wheel", function (e) {
    if (e.ctrlKey || !booted || dialogOpen()) return;
    var dy = e.deltaY, dx = e.deltaX;
    if (e.deltaMode === 1) { dy *= 32; dx *= 32; } else if (e.deltaMode === 2) { dy *= H; dx *= W; }
    var vertical = Math.abs(dy) >= Math.abs(dx), d = vertical ? dy : dx;
    if (!d) return;
    var now = e.timeStamp, abs = Math.abs(d), dir = d > 0 ? 1 : -1;
    if (now - wh.last > 160) { wh.acc = 0; wh.fired = false; wh.inner = false; } // araya duraklama girdi: yeni hareket
    var rising = abs >= 40 && abs >= wh.abs - 1;
    wh.last = now; wh.abs = abs;
    if (vertical && canScroll(scrollerOf(e.target), dir)) { wh.inner = true; return; }
    e.preventDefault();
    if (wh.inner) return;
    wh.acc += d;
    if (!wh.fired) { if (Math.abs(wh.acc) < 24) return; }
    else if (!rising || now < wh.lock) return;
    wh.fired = true; wh.lock = now + 620;
    step(wh.acc > 0 ? 1 : -1);
    wh.acc = 0;
  }, { passive: false });

  doc.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !booted || dialogOpen()) return;
    var el = e.target, tag = el && el.tagName, k = e.key, d = 0, vert = false;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el && el.isContentEditable)) return;
    if (k === "ArrowRight") d = 1;
    else if (k === "ArrowLeft") d = -1;
    else if (k === "ArrowDown" || k === "PageDown") { d = 1; vert = true; }
    else if (k === "ArrowUp" || k === "PageUp") { d = -1; vert = true; }
    else if (k === " " || k === "Spacebar") { if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return; d = e.shiftKey ? -1 : 1; vert = true; }
    else if (k === "Home") { e.preventDefault(); go(0); return; }
    else if (k === "End") { e.preventDefault(); go(N - 1); return; }
    else return;
    e.preventDefault();
    var sc = slides[cur].scroll;
    if (vert && !tr && canScroll(sc, d)) { sc.scrollBy({ top: d * sc.clientHeight * .8, behavior: mqReduce.matches ? "auto" : "smooth" }); return; }
    step(d);
  });

  /* Dokunma: dikey düzende yukarı kaydırma levhayı parmağın altında taşır. */
  var g = null;
  stage.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1 || !booted || dialogOpen() || (tr && !tr.drag)) { g = null; return; }
    var p = e.touches[0];
    g = { x0: p.clientX, y0: p.clientY, lock: false, ours: false, vert: true, base: 0, s: 0, sc: scrollerOf(e.target), pts: [] };
  }, { passive: true });
  stage.addEventListener("touchmove", function (e) {
    if (!g) return;
    if (e.touches.length !== 1) { if (g.ours && !mqReduce.matches) dragEnd(0); g = null; return; }
    var p = e.touches[0], dx = p.clientX - g.x0, dy = p.clientY - g.y0;
    if (!g.lock) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      g.lock = true; g.vert = Math.abs(dy) >= Math.abs(dx);
      if (axis === "y" && !g.vert) { g = null; return; }
      if (g.vert && canScroll(g.sc, dy < 0 ? 1 : -1)) { g = null; return; }
      g.ours = true; g.base = g.vert ? p.clientY : p.clientX;
    }
    if (e.cancelable) e.preventDefault();
    var span = (g.vert ? H : W) * (axis === "y" ? .62 : .7);
    g.s = -((g.vert ? p.clientY : p.clientX) - g.base) / span;
    if (mqReduce.matches) return;
    g.pts.push({ t: e.timeStamp, s: g.s });
    if (g.pts.length > 8) g.pts.shift();
    dragTo(g.s);
  }, { passive: false });
  function touchEnd(e) {
    if (!g) return;
    var gg = g; g = null;
    if (!gg.ours) return;
    if (mqReduce.matches) { if (Math.abs(gg.s) > .1) step(gg.s > 0 ? 1 : -1); return; }
    dragEnd(velocity(gg.pts, e.timeStamp));
  }
  stage.addEventListener("touchend", touchEnd);
  stage.addEventListener("touchcancel", touchEnd);

  /* Fare: kenardaki cam tutulup sürüklenir; tıklanırsa bir slayt ilerler. */
  slabs.forEach(function (s) {
    var el = s.el, pd = null, moved = false;
    el.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch" || e.button !== 0 || !s.role || tr) return;
      pd = { id: e.pointerId, x: e.clientX, y: e.clientY, pts: [] }; moved = false;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener("pointermove", function (e) {
      if (!pd || e.pointerId !== pd.id || mqReduce.matches) return;
      var d = axis === "x" ? e.clientX - pd.x : e.clientY - pd.y;
      if (!moved && Math.abs(d) < 4) return;
      moved = true;
      var s2 = -d / (M.ext * .86);
      pd.pts.push({ t: e.timeStamp, s: s2 });
      if (pd.pts.length > 8) pd.pts.shift();
      dragTo(s2);
    });
    function up(e) {
      if (!pd || e.pointerId !== pd.id) return;
      var pts = pd.pts; pd = null;
      if (moved) dragEnd(velocity(pts, e.timeStamp));
    }
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", function () {
      if (moved) { moved = false; return; }
      if (s.role === "next") step(1); else if (s.role === "prev") step(-1);
    });
  });

  /* Bağlantılar: ray, giriş şeritleri, "Projeleri gör" ve logo slayta götürür. */
  doc.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("[data-go]") : null;
    if (!a) return;
    var i = indexOfId(a.getAttribute("data-go"));
    if (i < 0 || flow || !root.classList.contains("js")) return; // sıradan sayfa düzeninde tarayıcının kendi çapa kaydırması çalışır
    e.preventDefault();
    if (!booted) { pendingGo = i; return; } // açılış sürerken tıklanırsa: tarayıcı çapaya atlamasın (sahne ile sayaç ayrışırdı), açılış bitince gidilir
    go(i, { focus: e.detail === 0 }); // klavyeyle gelindiyse odak slaydın başlığına taşınır
  });
  $(".skip").addEventListener("click", function (e) { if (!booted) return; e.preventDefault(); if (slides[cur].head) slides[cur].head.focus({ preventScroll: true }); });
  win.addEventListener("hashchange", function () { var i = startIndex(); if (flow) return; if (!booted) { pendingGo = i; return; } if (i !== cur) go(i); });
  var pendingGo = -1;
  function afterBoot() { if (pendingGo < 0) return; var q = pendingGo; pendingGo = -1; if (q !== cur) go(q); }
  function startIndex() {
    var h = location.hash.slice(1), i = indexOfId(h === "projects" ? "tl" : h);
    return i < 0 ? 0 : i;
  }

  /* ---------- İmleç: cam çerçeve imlece döner, ışık kayar, başlığın harfleri incelir ---------- */
  // Proje başlıkları harf harf bölünür; imleç yaklaştıkça harfin kalınlığı azalır (değişken yazı tipinin kalınlık ekseni).
  var titles = slides.map(function (s) {
    var h = $(".proj__title", s.el);
    if (!h) return null;
    var text = h.textContent;
    h.setAttribute("aria-label", text);
    h.textContent = "";
    return { el: h, lit: false, chars: Array.prototype.map.call(text, function (c) {
      var sp = doc.createElement("span");
      sp.className = "ch"; sp.setAttribute("aria-hidden", "true"); sp.textContent = c === " " ? "\u00a0" : c;
      h.appendChild(sp);
      return sp;
    }) };
  });
  /* Arka planın paralaksı ve çerçevenin eğimi imleci yumuşak izler: her karede hedefe doğru, geçen gerçek süreye göre üstel yaklaşılır
     (yüksek tazeleme hızlı ekranda da aynı his). Önceden her imleç karesinde CSS geçişi baştan başlıyordu; hareket kesik kesik akıyordu.
     Değişkenler yalnızca arka plan kutusuna ve çerçeveye yazılır (slaydın kendisine yazılınca bütün alt ağacın biçemi yeniden hesaplanıyordu). */
  var fol = { s: null, pane: null, raf: 0, last: 0, back: false, c: [0, 0, 0, 0], g: [0, 0, 0, 0] }; // c: şimdiki, g: hedef (px, py, nx, ny)
  function folWrite() {
    var s = fol.s, c = fol.c;
    if (s.bg) { s.bg.style.setProperty("--px", c[0].toFixed(4)); s.bg.style.setProperty("--py", c[1].toFixed(4)); }
    if (fol.pane) {
      var p = fol.pane.style;
      p.setProperty("--ry", (c[2] * 6).toFixed(3) + "deg"); p.setProperty("--rx", (-c[3] * 4.5).toFixed(3) + "deg");
      p.setProperty("--gx", (50 + c[2] * 46).toFixed(2) + "%"); p.setProperty("--gy", (30 + c[3] * 46).toFixed(2) + "%");
    }
  }
  function folClear() { // izleyen slaydı sıfır haline bırak
    var s = fol.s;
    if (!s) return;
    if (s.bg) { s.bg.classList.remove("is-follow"); s.bg.style.removeProperty("--px"); s.bg.style.removeProperty("--py"); }
    if (fol.pane) { fol.pane.classList.remove("is-tilting"); ["--rx", "--ry", "--gx", "--gy"].forEach(function (k) { fol.pane.style.removeProperty(k); }); }
    fol.s = fol.pane = null; fol.c = [0, 0, 0, 0]; fol.g = [0, 0, 0, 0]; fol.back = false;
  }
  function folStep(now) {
    fol.raf = 0;
    if (!fol.s) return;
    var dt = Math.min(64, Math.max(0, now - fol.last)); fol.last = now;
    // zaman sabitleri (ms): arka plan ağır, çerçeve çevik; dönüşte ikisi de biraz daha sakin
    var kb = 1 - Math.exp(-dt / (fol.back ? 300 : 260)), kp = 1 - Math.exp(-dt / (fol.back ? 150 : 75)), done = true;
    for (var i = 0; i < 4; i++) {
      var d = fol.g[i] - fol.c[i];
      fol.c[i] += d * (i < 2 ? kb : kp);
      if (Math.abs(fol.g[i] - fol.c[i]) > .004) done = false; else fol.c[i] = fol.g[i]; // .004: arka planda 0,07 px, çerçevede 0,02°
    }
    folWrite();
    if (done && fol.back) { folClear(); return; }
    if (!done) fol.raf = requestAnimationFrame(folStep);
  }
  function folRun() { if (!fol.raf && fol.s) { fol.last = performance.now(); fol.raf = requestAnimationFrame(folStep); } }
  var glint = null; // imlecin altındaki cam kart (ışığı yanık)
  function resetTilt() {
    if (fol.s) { fol.back = true; fol.g = [0, 0, 0, 0]; folRun(); }
    if (glint) { glint.classList.remove("is-glint"); glint = null; }
    titles.forEach(function (ti) {
      if (!ti || !ti.lit) return;
      ti.lit = false;
      ti.chars.forEach(function (c) { c.style.fontWeight = ""; });
      setTimeout(function () { if (!ti.lit) ti.el.classList.remove("is-lensing"); }, 360);
    });
  }
  if (mqFine.matches && !mqReduce.matches) {
    var tiltRaf = 0, mx = 0, my = 0, mt = null;
    stage.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch") return;
      mx = e.clientX; my = e.clientY; mt = e.target;
      if (tiltRaf || tr || !booted) return;
      tiltRaf = requestAnimationFrame(function () {
        tiltRaf = 0;
        if (tr || !booted) return;
        var sl = slides[cur], pane = $(".pane", sl.el), ti = titles[cur];
        if (fol.s !== sl) { folClear(); fol.s = sl; fol.pane = pane; if (sl.bg) sl.bg.classList.add("is-follow"); if (pane) pane.classList.add("is-tilting"); }
        fol.back = false;
        fol.g[0] = (mx / W) * 2 - 1; fol.g[1] = (my / H) * 2 - 1;
        if (pane) {
          var r = pane.getBoundingClientRect();
          fol.g[2] = clamp((mx - (r.left + r.width / 2)) / (W * .5), -1, 1); fol.g[3] = clamp((my - (r.top + r.height / 2)) / (H * .5), -1, 1);
        }
        folRun();
        var card = mt && mt.closest ? mt.closest(".card, .step") : null, cr = card && card.getBoundingClientRect();
        if (ti) {
          var R = Math.max(190, W * .2), rects = ti.chars.map(function (c) { return c.getBoundingClientRect(); }); // önce ölç, sonra yaz
          ti.lit = true; ti.el.classList.add("is-lensing");
          ti.chars.forEach(function (c, i) {
            var b = rects[i], dx = mx - (b.left + b.width / 2), dy = (my - (b.top + b.height / 2)) * 1.5;
            var k = clamp(1 - Math.sqrt(dx * dx + dy * dy) / R, 0, 1), w = Math.round(800 - 520 * k * k * (3 - 2 * k));
            c.style.fontWeight = w >= 796 ? "" : String(w);
          });
        }
        if (card !== glint) { if (glint) glint.classList.remove("is-glint"); glint = card; if (card) card.classList.add("is-glint"); }
        if (card) {
          card.style.setProperty("--gx", ((mx - cr.left) / cr.width * 100).toFixed(1) + "%");
          card.style.setProperty("--gy", ((my - cr.top) / cr.height * 100).toFixed(1) + "%");
        }
      });
    });
    stage.addEventListener("pointerleave", resetTilt);
  }

  /* ---------- Örnek pencereleri: cam çerçeveden büyüyerek açılır ---------- */
  function flip(a, b) { return "translate(" + (a.left - b.left).toFixed(1) + "px," + (a.top - b.top).toFixed(1) + "px) scale(" + (a.width / b.width).toFixed(4) + "," + (a.height / b.height).toFixed(4) + ")"; }
  function openDemo(id) {
    var dlg = $("#demo-" + id);
    if (!dlg || dlg.open || !dlg.showModal || tr) return;
    var from = $('[data-pane="' + id + '"] .pane__glass'), w = $(".demo__win", dlg);
    resetTilt();
    dlg.showModal();
    pauseSlide(cur);
    dlg._from = from;
    if (!mqReduce.matches && from && w.animate) {
      w.animate([{ transform: flip(from.getBoundingClientRect(), w.getBoundingClientRect()), opacity: .3 }, { transform: "none", opacity: 1 }], { duration: 560, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
  }
  function closeDemo(dlg) {
    if (!dlg.open || dlg.classList.contains("is-closing")) return;
    var w = $(".demo__win", dlg), from = dlg._from;
    if (mqReduce.matches || !w.animate || !from) { dlg.close(); return; }
    dlg.classList.add("is-closing");
    var an = w.animate([{ transform: "none", opacity: 1 }, { transform: flip(from.getBoundingClientRect(), w.getBoundingClientRect()), opacity: 0 }], { duration: 300, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" });
    var end = function () { an.cancel(); if (dlg.open) dlg.close(); };
    an.onfinish = end;
    setTimeout(end, 450);
  }
  $$("[data-demo]").forEach(function (b) { b.addEventListener("click", function () { openDemo(b.getAttribute("data-demo")); }); });
  $$("dialog.demo").forEach(function (dlg) {
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); closeDemo(dlg); }); // Esc
    dlg.addEventListener("click", function (e) { if (e.target === dlg) closeDemo(dlg); }); // pencerenin dışına tıklama
    dlg.addEventListener("close", function () { dlg.classList.remove("is-closing"); if (resizeHeld) onResize(); if (booted && !tr) playSlide(cur); });
    $$("[data-close]", dlg).forEach(function (b) { b.addEventListener("click", function () { closeDemo(dlg); }); });
  });

  /* ---------- Bildirim ve adres kopyalama ---------- */
  var toast = $("#toast"), toastT = 0;
  function notify(msg) {
    toast.textContent = msg; toast.classList.add("is-on");
    clearTimeout(toastT); toastT = setTimeout(function () { toast.classList.remove("is-on"); }, 2600);
  }
  var addr = $('a[href^="mailto:"]').getAttribute("href").slice(7);
  $$("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      var ok = function () { notify(t("copied")); }, fail = function () { notify(t("copy_fail")); };
      if (navigator.clipboard && win.isSecureContext) navigator.clipboard.writeText(addr).then(ok, fail); else fail();
    });
  });

  /* ---------- Sığdırma: dar ekranda kayıt çerçevesi kalan yüksekliğe göre kısalır ---------- */
  function fit() {
    // Okuma ve yazmalar gruplanır: yedi slayt için yedi ayrı yerleşim hesabı yerine üç hesap yeter.
    var over = function () { return slides.map(function (s) { return s.scroll.scrollHeight - s.scroll.clientHeight; }); };
    var it = slides.map(function (s) { return { sc: s.scroll, pane: $(".pane", s.el), strips: $(".strips", s.el) }; });
    it.forEach(function (x) { if (x.pane) x.pane.style.removeProperty("--pane-h"); if (x.strips) x.strips.style.removeProperty("--strips-h"); });
    var o1 = over(), ph = it.map(function (x, i) { return o1[i] > 0 && x.pane ? $("video", x.pane).offsetHeight : 0; });
    it.forEach(function (x, i) {
      var nh = Math.max(axis === "y" ? 132 : 170, ph[i] - o1[i]);
      if (ph[i] && nh < ph[i]) x.pane.style.setProperty("--pane-h", Math.floor(nh) + "px");
    });
    var o2 = over(), sh = it.map(function (x, i) { return o2[i] > 0 && x.strips && axis === "y" ? x.strips.offsetHeight : 0; });
    it.forEach(function (x, i) {
      var ns = Math.max(64, sh[i] - o2[i]);
      if (sh[i] && ns < sh[i]) x.strips.style.setProperty("--strips-h", Math.floor(ns) + "px");
    });
    var o3 = over();
    it.forEach(function (x, i) { x.sc.classList.toggle("is-overflow", o3[i] > 1); });
  }
  function syncOver() { // içerik çubukların altına kaydığında çubuklar buzlu cama döner
    var sc = slides[cur].scroll, max = sc.scrollHeight - sc.clientHeight;
    bar.classList.toggle("is-over", sc.scrollTop > 2);
    // masaüstünde içerik rayın altına kayıyorsa, telefonda ise son slaytta (altta levha yokken) ray kendi camını takar
    rail.classList.toggle("is-over", axis === "x" ? max > 1 && sc.scrollTop < max - 2 : cur === N - 1);
  }
  slides.forEach(function (s, i) { s.scroll.addEventListener("scroll", function () { if (i === cur) syncOver(); }, { passive: true }); });

  // Eski tarayıcılarda (overflow: clip yoksa) sahne ya da slayt kutusu kaydırılırsa hemen geri al.
  function unscroll(e) { var n = e.currentTarget; if (n.scrollLeft || n.scrollTop) { n.scrollLeft = 0; n.scrollTop = 0; } }
  stage.addEventListener("scroll", unscroll);
  slides.forEach(function (s) { s.el.addEventListener("scroll", unscroll); s.inner.addEventListener("scroll", unscroll); });

  var rsRaf = 0;
  function relayout() {
    if (!booted) return;
    stopWarm();
    if (tr) { cancelAnimationFrame(rafId); cur = tr.drag ? cur : tr.to; tr = null; stage.classList.remove("is-moving"); }
    band(0, true);
    slides.forEach(function (s) { s.clip = true; putEdge(slides.indexOf(s), -1, 0); }); // eksen değişmiş olabilir: dönüşümleri sıfırla
    measure(); fit(); measureRail(); rest(false);
  }
  var resizeHeld = false;
  function onResize() {
    cancelAnimationFrame(rsRaf);
    rsRaf = requestAnimationFrame(function () {
      // Örnek penceresi açıkken (telefonda klavye ekranı daraltabilir) düzen değiştirilmez; pencere kapanınca uygulanır.
      if (dialogOpen()) { resizeHeld = true; return; }
      resizeHeld = false;
      if (mqFlow.matches !== flow) { if (flow) { flow = false; root.classList.add("js"); open(); } else enterFlow(); return; }
      relayout();
    });
  }
  win.addEventListener("resize", onResize);
  if (doc.fonts && doc.fonts.addEventListener) doc.fonts.addEventListener("loadingdone", function () { cancelAnimationFrame(rsRaf); rsRaf = requestAnimationFrame(relayout); });
  langListeners.push(function () { cancelAnimationFrame(rsRaf); rsRaf = requestAnimationFrame(relayout); });

  /* ---------- Açılış: levha ekranı bir kez süpürür, sayfa arkasından çıkar ---------- */
  function enterFlow() { // sahneyi kapat: slaytlar alt alta, sıradan bir sayfa gibi akar
    stopWarm();
    flow = true; booted = false;
    cancelAnimationFrame(rafId); tr = null; queue = null;
    root.classList.remove("js", "is-booting", "has-lens"); root.removeAttribute("data-axis");
    stage.classList.remove("is-moving"); bar.classList.remove("is-over"); rail.classList.remove("is-over");
    slides.forEach(function (s, i) {
      s.el.inert = false; s.on = false; s.clip = false; s.shifted = false;
      s.el.classList.remove("is-on", "is-current"); s.el.classList.add("is-live");
      s.el.style.transform = ""; s.inner.style.transform = ""; s.content.style.transform = ""; s.content.style.opacity = ""; s.content.style.transition = "";
      s.dp.forEach(function (n) { n.style.transform = ""; });
      pauseSlide(i);
    });
    liveIdx = -1;
    $$(".pane, .strips", stage).forEach(function (n) { n.style.removeProperty("--pane-h"); n.style.removeProperty("--strips-h"); });
  }
  function failSafe() { try { enterFlow(); } catch (e) { root.classList.remove("js", "is-booting"); } } // bir şey ters giderse sıradan sayfaya dön
  function open() {
    setupLens();
    measure(); fit(); measureRail();
    cur = startIndex();
    var k = cur;
    slides.forEach(function (s, i) { s.el.inert = i !== k; });
    setLive(k); markRail(k);
    if (mqReduce.matches) { root.classList.remove("is-booting"); cover.style.display = "none"; booted = true; rest(false); afterBoot(); return; }
    stage.classList.add("is-moving");
    slides[k].videos.forEach(function (v) { v.preload = "auto"; arm(v); }); // kayıtlar inmeye başlasın; oynatma provadan sonra
    // Önce kapak (logo) ekrana gelsin, prova ondan sonra başlasın: ilk çizim provanın yükünü beklemez.
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      rehearse(k, function () {
        root.classList.remove("is-booting");
        // Kayıtlar kapak açıldıktan sonra başlar (rest içinde): bir kaydın ilk karesi derleme isteyebilir (hareketin ortasına gelmesin) ve
        // oynayan şerit kaydı varken Chrome açılışı ekran hızının yarısında çiziyordu (ölçüldü: dönen ziyaretçide 155 kare, kayıtsız 220).
        reveal(k);
      });
    }); });
  }

  /* Açılışın u anındaki görüntüsü (0: yalnızca kapak, 1: slayt tam açık, sıradaki cam kenarda bekliyor). */
  function revealAt(k, u) {
    var js = (k + 2) % (N - 1);
    var pos = lerp(M.offN, M.offP, u), th = -SKEW * Math.sin(Math.PI * u);
    show(k, true); putEdge(k, pos, th); putSlab(js, pos, th, u);
    shift(slides[k], (1 - u) * 70, 1, 84 * Math.pow(1 - u, 1.6));
    var e2 = ease3(clamp((u - .6) / .4, 0, 1));
    if (k < N - 1) { var pn = lerp(M.offN, M.parkN, e2); putSlab(k, pn, 0, 0); if (pn < M.ext) { show(k + 1, true); putEdge(k + 1, pn, 0); } }
    if (k > 0) putSlab(k - 1, lerp(M.offP, M.parkP, e2), 0, 1);
    railAt(k, k, 0);
  }
  function blank() { // sahneyi boşalt: bütün slaytlar ve camlar gizli, dönüşümler temiz
    for (var j = 0; j < N - 1; j++) hideSlab(j);
    for (var i = 0; i < N; i++) { show(i, false); putEdge(i, -1, 0); shift(slides[i], 0, 1); }
  }

  /* ---------- Prova ----------
     Ekran kartı her yeni çizim türünü ilk kullanımda derler; ilk ziyarette bu, açılışın ve ilk geçişin ortasında 100-900 ms'lik donmalar demekti.
     Kapak üstte dururken (%99 opak: arkası çizilir ama görünmez) önce bir geçişin ara halleri, sonra açılışın kendi halleri arkada çizdirilir;
     derleme o sırada olur, hareket başladığında her şey hazırdır. Tarayıcı derlenmiş hali sakladığı için sonraki ziyaretlerde prova birkaç karede biter. */
  function rehearse(k, done) {
    var lo = k < N - 1 ? k : k - 1, hi = lo + 1;
    var steps = [.2, .4, .6, .8, .95, -.5, -1]; // artı: lo-hi geçişinin u anı; eksi: açılışın u anı
    var n = 0, calm = 0, t0 = performance.now(), last = t0;
    root.classList.add("is-rehearsing");
    setLive(k === lo ? hi : lo); // öbür slaydın başlığı kalınlaşırken de çizilsin (değişken yazı tipinin ara ağırlıkları)
    function end() {
      blank();
      setLive(k); markRail(k);
      root.classList.remove("is-rehearsing");
      done(performance.now() - t0 < 500);
    }
    (function frame(now) {
      var dt = now - last; last = now;
      if (now - t0 > 1400) { end(); return; } // üst sınır: yavaş bir cihazda açılış bundan fazla beklemez
      if (n < steps.length) {
        var u = steps[n++];
        if (u > 0) layout(lo, hi, u);
        else { if (n > 1 && steps[n - 2] > 0) blank(); revealAt(k, -u); }
      } else { calm = dt < 40 ? calm + 1 : 0; if (calm >= 3) { end(); return; } } // kareler yeniden akıcıysa derleme bitmiştir
      requestAnimationFrame(frame);
    })(t0);
  }

  function reveal(k) {
    var D = axis === "x" ? 1300 : 1050, t0 = performance.now();
    (function frame(now) {
      var p = clamp((now - t0) / D, 0, 1);
      revealAt(k, easeIO(p));
      if (p < 1) { requestAnimationFrame(frame); return; }
      cover.style.display = "none"; stage.classList.remove("is-moving"); booted = true;
      fit(); measureRail(); // yazı tipi açılış sırasında yüklendiyse ölçüler değişmiştir
      rest(false);
      warmLater(500);
      afterBoot();
      setTimeout(function () { if (!tr) armNear(cur); }, 1500);
      setTimeout(function () { // ilk ziyarette kenardaki cam bir kez kıpırdar: sürüklenebildiğini gösterir
        if (interacted || tr || cur !== 0 || !slabs[0]) return;
        var el = slabs[0].el;
        el.classList.add("is-nudge");
        el.addEventListener("animationend", function () { el.classList.remove("is-nudge"); }, { once: true });
      }, 2400);
    })(t0);
  }

  win.BK.deck = { go: go, step: step, peek: function (lo, hi, u) { layout(lo, hi, u); }, state: function () { return { cur: cur, moving: !!tr, axis: axis, n: N }; } };

  try {
    applyLang(pickLang());
    var started = false, start = function () { if (started) return; started = true; try { if (mqFlow.matches) enterFlow(); else open(); } catch (e) { failSafe(); } };
    if (doc.fonts && doc.fonts.load) doc.fonts.load('760 1em "Bricolage Grotesque"').then(start, start); else start();
    setTimeout(start, 1200); // yazı tipi gecikse de açılış bekletilmez
  } catch (e) { failSafe(); }
})();
