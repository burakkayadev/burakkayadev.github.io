/* Üç tıklanabilir örnek: taktik tahtası, indirme ve uygulama kurucu. Uygulamaları taklit eder; gerçek kayıtlar slaytlardadır. */
(function () {
  "use strict";

  var BK = window.BK, doc = document;
  if (!BK) return;
  var t = BK.t;
  function $(id) { return doc.getElementById(id); }
  function each(sel, fn, r) { Array.prototype.forEach.call((r || doc).querySelectorAll(sel), fn); }
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function num(n) { return Number(n).toLocaleString(BK.lang() === "tr" ? "tr-TR" : "en-US"); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function reduce() { return BK.reduce(); }

  /* ---------- TOUCHLINE 27: taktik tahtası ---------- */
  // Koordinatlar sahanın yüzdesi: x soldaki kendi kalemizden sağa, y yukarıdan aşağı.
  var FORM = {
    "4-3-3": [[6, 50], [22, 15], [20, 38], [20, 62], [22, 85], [42, 28], [39, 50], [42, 72], [66, 18], [70, 50], [66, 82]],
    "4-4-2": [[6, 50], [22, 15], [20, 38], [20, 62], [22, 85], [44, 12], [41, 37], [41, 63], [44, 88], [68, 36], [68, 64]],
    "3-5-2": [[6, 50], [21, 25], [19, 50], [21, 75], [43, 8], [39, 30], [36, 50], [39, 70], [43, 92], [67, 37], [67, 63]]
  };
  var NUM = [1, 2, 4, 5, 3, 8, 6, 10, 7, 9, 11];
  var SHIFT = { def: -8, bal: 0, att: 8 };
  var tl = { f: "4-3-3", m: "bal", custom: false, last: 0, pos: [] };
  var pitch = $("pitch"), slots = [];

  function layout() {
    tl.pos = FORM[tl.f].map(function (p, i) { return i === 0 ? [p[0], p[1]] : [clamp(p[0] + SHIFT[tl.m], 4, 96), p[1]]; });
    tl.custom = false;
  }
  function place(i) { slots[i].style.setProperty("--x", tl.pos[i][0] + "%"); slots[i].style.setProperty("--y", tl.pos[i][1] + "%"); }
  function placeAll() { for (var i = 0; i < slots.length; i++) place(i); }
  function renderTl() {
    each("[data-formation]", function (b) { b.setAttribute("aria-pressed", String(!tl.custom && b.getAttribute("data-formation") === tl.f)); });
    each("[data-mentality]", function (b) { b.setAttribute("aria-pressed", String(!tl.custom && b.getAttribute("data-mentality") === tl.m)); });
    $("tl-status").textContent = tl.custom ? t("tl_custom", { n: NUM[tl.last] }) : t("tl_status", { f: tl.f, m: t("tl_m_" + tl.m) });
    slots.forEach(function (s, i) { s.firstChild.setAttribute("aria-label", t("tl_player", { n: NUM[i] })); });
  }
  function moved(i) { tl.custom = true; tl.last = i; renderTl(); }

  NUM.forEach(function (n, i) {
    var slot = el("div", "slot"), b = el("button", i === 0 ? "pl pl--gk" : "pl", String(n));
    b.type = "button";
    slot.appendChild(b); pitch.appendChild(slot); slots.push(slot);
    var drag = null;
    b.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      e.preventDefault(); b.focus();
      b.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, moved: false };
      slot.classList.add("is-drag");
    });
    b.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var r = pitch.getBoundingClientRect();
      tl.pos[i] = [clamp((e.clientX - r.left) / r.width * 100, 3, 97), clamp((e.clientY - r.top) / r.height * 100, 4, 96)];
      drag.moved = true; place(i);
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var wasMoved = drag.moved; drag = null;
      slot.classList.remove("is-drag");
      if (wasMoved) moved(i);
    }
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    b.addEventListener("keydown", function (e) {
      var d = e.shiftKey ? 6 : 2, dx = 0, dy = 0;
      if (e.key === "ArrowLeft") dx = -d; else if (e.key === "ArrowRight") dx = d;
      else if (e.key === "ArrowUp") dy = -d; else if (e.key === "ArrowDown") dy = d;
      else return;
      e.preventDefault();
      tl.pos[i] = [clamp(tl.pos[i][0] + dx, 3, 97), clamp(tl.pos[i][1] + dy, 4, 96)];
      place(i); moved(i);
    });
  });
  each("[data-formation]", function (b) {
    b.addEventListener("click", function () { tl.f = b.getAttribute("data-formation"); layout(); placeAll(); renderTl(); });
  });
  each("[data-mentality]", function (b) {
    b.addEventListener("click", function () { tl.m = b.getAttribute("data-mentality"); layout(); placeAll(); renderTl(); });
  });
  layout(); placeAll();

  /* ---------- TekTıkla: indirme örneği ---------- */
  var SIZE = { "4K": 2140, "1080p": 840, "720p": 410, "MP3": 9 };
  var tt = { phase: "idle", k: 0, job: null, err: false }, raf = 0;
  var ttUrl = $("tt-url"), ttGo = $("tt-go"), ttCancel = $("tt-cancel"), ttFill = $("tt-fill"), ttMb = $("tt-mb"),
      ttStatus = $("tt-status"), ttFiles = $("tt-files"), ttSub = $("tt-sub"), ttAi = $("tt-ai");

  function fmt() { return doc.querySelector('input[name="tt-fmt"]:checked').value; }
  function validUrl(v) {
    try { var u = new URL(String(v).trim()); return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.indexOf(".") > 0; }
    catch (e) { return false; }
  }
  function slug(v) {
    var s = "";
    try { s = new URL(String(v).trim()).pathname.split("/").filter(Boolean).pop() || ""; } catch (e) {}
    s = s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return s || "video";
  }
  function snapshot() { return { f: fmt(), sub: ttSub.checked && fmt() !== "MP3", ai: ttAi.checked, name: slug(ttUrl.value) }; }
  function what(j) {
    var main = j.f === "MP3" ? t("tt_audio") : t("tt_video", { q: j.f }), extra = [];
    if (j.sub) extra.push(t("tt_with_sub"));
    if (j.ai) extra.push(t("tt_with_ai"));
    return extra.length ? main + " + " + extra.join(" " + t("tt_and") + " ") : main;
  }
  function setBar(k) {
    ttFill.style.transform = "scaleX(" + k + ")";
    var total = tt.job ? SIZE[tt.job.f] : SIZE[fmt()];
    ttMb.textContent = tt.phase === "idle" && k === 0 ? "" : num(Math.round(total * k)) + " / " + num(total) + " MB";
  }
  function renderFiles() {
    ttFiles.textContent = "";
    if (tt.phase !== "done") { ttFiles.hidden = true; return; }
    var j = tt.job, rows = [];
    rows.push(j.f === "MP3" ? [j.name + ".mp3", SIZE.MP3 + " MB"] : [j.name + " (" + j.f + ").mp4", num(SIZE[j.f]) + " MB"]);
    if (j.sub) rows.push([j.name + ".srt", "38 KB"]);
    if (j.ai) rows.push([j.name + "-" + t("tt_sumfile") + ".txt", "4 KB"]);
    ttFiles.setAttribute("aria-label", t("tt_files"));
    rows.forEach(function (r) { var li = el("li"); li.appendChild(el("span", null, r[0])); li.appendChild(el("span", null, r[1])); ttFiles.appendChild(li); });
    ttFiles.hidden = false;
  }
  function renderTt() {
    ttSub.disabled = fmt() === "MP3";
    ttGo.textContent = t(tt.phase === "done" ? "tt_again" : "tt_go");
    ttGo.disabled = tt.phase === "busy";
    ttCancel.hidden = tt.phase !== "busy";
    ttStatus.classList.toggle("is-err", tt.err);
    ttStatus.classList.toggle("is-ok", tt.phase === "done");
    if (tt.err) ttStatus.textContent = t("tt_bad_url");
    else if (tt.phase === "busy") ttStatus.textContent = t("tt_busy", { what: what(tt.job) });
    else if (tt.phase === "done") ttStatus.textContent = t("tt_done", { what: what(tt.job) });
    else if (tt.phase === "cancelled") ttStatus.textContent = t("tt_cancelled");
    else ttStatus.textContent = t("tt_idle");
    setBar(tt.k);
    renderFiles();
  }
  function reset() { cancelAnimationFrame(raf); tt.phase = "idle"; tt.k = 0; tt.job = null; renderTt(); }
  ttGo.addEventListener("click", function () {
    if (tt.phase === "busy") return;
    if (!validUrl(ttUrl.value)) { tt.err = true; ttUrl.setAttribute("aria-invalid", "true"); renderTt(); ttUrl.focus(); return; }
    tt.err = false; ttUrl.removeAttribute("aria-invalid");
    tt.job = snapshot(); tt.k = 0;
    if (reduce()) { tt.phase = "done"; tt.k = 1; renderTt(); return; }
    tt.phase = "busy"; renderTt();
    var start = performance.now(), dur = tt.job.f === "MP3" ? 1200 : tt.job.f === "4K" ? 3200 : 2400;
    cancelAnimationFrame(raf);
    (function step(now) {
      var p = Math.min(1, (now - start) / dur);
      tt.k = 1 - Math.pow(1 - p, 1.8);
      if (p < 1) { setBar(tt.k); raf = requestAnimationFrame(step); }
      else { tt.k = 1; tt.phase = "done"; renderTt(); ttGo.focus(); }
    })(start);
  });
  ttCancel.addEventListener("click", function () { cancelAnimationFrame(raf); tt.phase = "cancelled"; tt.k = 0; tt.job = null; renderTt(); ttGo.focus(); });
  ttUrl.addEventListener("input", function () {
    if (tt.err) { tt.err = false; ttUrl.removeAttribute("aria-invalid"); }
    if (tt.phase !== "busy") reset(); else renderTt();
  });
  each('input[name="tt-fmt"], #tt-sub, #tt-ai', function (inp) {
    inp.addEventListener("change", function () { if (tt.phase !== "busy") reset(); else renderTt(); });
  });

  /* ---------- KolayKur: arama, kurma ve kaldırma ---------- */
  var APPS = [
    { id: 1, src: "winget", mb: 112, c: "#b8862b" },
    { id: 2, src: "winget", mb: 48, c: "#d9692b" },
    { id: 3, src: "store", mb: 6, c: "#6b7d3a" },
    { id: 4, src: "winget", mb: 96, c: "#1f8a70" },
    { id: 5, src: "store", mb: 64, c: "#c2417a" }
  ];
  var kk = { src: "all", state: {}, last: null };
  var kkBox = $("demo-kk"), kkQ = $("kk-q"), kkList = $("kk-list"), kkCount = $("kk-count"), kkStatus = $("kk-status"), rows = {};

  APPS.forEach(function (a) {
    var li = el("li"), ico = el("span", "ico"), info = el("span"), name = el("span", "app-name"), meta = el("span", "app-meta"),
        bar = el("span", "app-bar"), btn = el("button", "act");
    ico.style.background = a.c; ico.setAttribute("aria-hidden", "true");
    bar.appendChild(el("i")); bar.hidden = true;
    btn.type = "button";
    info.appendChild(name); info.appendChild(meta); info.appendChild(bar);
    li.appendChild(ico); li.appendChild(info); li.appendChild(btn);
    kkList.appendChild(li);
    rows[a.id] = { li: li, ico: ico, name: name, meta: meta, bar: bar, btn: btn };
    btn.addEventListener("click", function () {
      var st = kk.state[a.id] || "idle";
      if (st === "busy" || st === "removing") return;
      var going = st === "installed" ? "removing" : "busy";
      kk.state[a.id] = going; kk.last = null; renderKk();
      var r = rows[a.id];
      r.bar.hidden = false; r.bar.classList.remove("is-run"); void r.bar.offsetWidth; r.bar.classList.add("is-run");
      setTimeout(function () {
        kk.state[a.id] = going === "busy" ? "installed" : "idle";
        kk.last = { id: a.id, key: going === "busy" ? "kk_done" : "kk_removed" };
        r.bar.hidden = true; r.bar.classList.remove("is-run");
        renderKk();
        if (kkBox.open) r.btn.focus();
      }, reduce() ? 0 : 1100);
    });
  });
  function renderKk() {
    var loc = BK.lang(), q = kkQ.value.trim().toLocaleLowerCase(loc), shown = 0, installed = 0;
    APPS.forEach(function (a) {
      var r = rows[a.id], st = kk.state[a.id] || "idle", nm = t("kk_app" + a.id);
      if (st === "installed") installed++;
      var match = (kk.src === "all" || kk.src === a.src) && (!q || nm.toLocaleLowerCase(loc).indexOf(q) !== -1);
      r.li.hidden = !match; if (match) shown++;
      r.ico.textContent = nm.charAt(0);
      r.name.textContent = nm;
      r.meta.textContent = (a.src === "store" ? "Microsoft Store" : "winget") + ", " + a.mb + " MB";
      r.btn.setAttribute("data-state", st);
      r.btn.textContent = t({ idle: "kk_install", busy: "kk_installing", installed: "kk_remove", removing: "kk_removing" }[st]);
      r.btn.disabled = st === "busy" || st === "removing";
      r.btn.setAttribute("aria-label", r.btn.textContent + ": " + nm);
    });
    each("[data-src]", function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-src") === kk.src)); }, kkBox);
    kkCount.textContent = installed ? t("kk_count", { n: installed }) : t("kk_none");
    kkStatus.classList.toggle("is-ok", !!kk.last && shown > 0);
    if (!shown) kkStatus.textContent = t("kk_empty");
    else if (kk.last) kkStatus.textContent = t(kk.last.key, { app: t("kk_app" + kk.last.id) });
    else kkStatus.textContent = "";
  }
  kkQ.addEventListener("input", renderKk);
  each("[data-src]", function (b) { b.addEventListener("click", function () { kk.src = b.getAttribute("data-src"); renderKk(); }); }, kkBox);

  BK.onLang(renderTl); BK.onLang(renderTt); BK.onLang(renderKk);
  renderTl(); renderTt(); renderKk();
})();

/* TOUCHLINE 27 kareleri: küçük resim seçilince kayıt camında o kare açılır; "Maç kaydı" kayda döner. */
(function () {
  var pane = document.querySelector('[data-pane="tl"]');
  if (!pane) return;
  var img = pane.querySelector(".pane__shot"), btns = pane.querySelectorAll(".shot");
  if (!img || !btns.length) return;
  function altFor(key) {
    var d = window.BK_I18N && window.BK_I18N[document.documentElement.lang === "en" ? "en" : "tr"];
    return (d && d["shot_alt_" + key.replace(/^tl-/, "")]) || "";
  }
  var current = "";
  function show(key) {
    current = key;
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute("aria-pressed", btns[i].getAttribute("data-shot") === key ? "true" : "false");
    if (!key) { img.hidden = true; img.removeAttribute("src"); img.removeAttribute("srcset"); return; }
    img.srcset = "media/" + key + "-960.webp 960w, media/" + key + "-1600.webp 1600w";
    img.src = "media/" + key + "-960.webp";
    img.alt = altFor(key);
    img.hidden = false;
  }
  for (var i = 0; i < btns.length; i++) btns[i].addEventListener("click", function (e) { show(e.currentTarget.getAttribute("data-shot") || ""); });
  // dil değişince açık karenin açıklaması da değişsin
  new MutationObserver(function () { if (current) img.alt = altFor(current); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
})();
