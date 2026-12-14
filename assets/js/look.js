/* Boyar's Grooming Room – "Every millimetre" look explorer (every-millimetre/index.html).
   Layered stills: one master photo plus cropped hair, beard and sideburn layers for each
   length (built by scripts/build_look_layers.py), so the face is the same pixels in every look.
   Vanilla JS, no dependencies. Motion follows Phase 4: transforms, opacity and masks only,
   nothing waits on the intro, reduced motion swaps instantly. booking.js opens the sheet
   for any [data-book] link and reads its data-service. */
(() => {
  "use strict";
  window.__boyarsMotion = true; // tells the head flag that this page runs its own motion

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (err) { /* pointer already gone */ } };
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const phoneMQ = window.matchMedia("(max-width: 799px)");
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const ASSETS = "../assets/look/three-quarter/";

  /* ---------- Header, mobile menu and toast (main.js is homepage-only) ---------- */
  const header = $("[data-header]");
  const menu = $("[data-menu]");
  const menuBtn = $("[data-menu-toggle]");
  const solid = () => header.classList.toggle("is-solid", window.scrollY > 24 || !menu.hidden);
  window.addEventListener("scroll", solid, { passive: true });
  solid();
  function setMenu(open) {
    menu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    root.classList.toggle("menu-open", open);
    solid();
    if (open) { const first = $("a", menu); if (first) first.focus(); }
  }
  menuBtn.addEventListener("click", () => setMenu(menu.hidden));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); menuBtn.focus(); } });
  document.addEventListener("boyars:sheet-open", () => { if (!menu.hidden) setMenu(false); });

  const toastEl = $("[data-toast]");
  let toastTimer;
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-soon]")) return;
    e.preventDefault();
    toastEl.textContent = "Privacy, cookies and booking terms pages come with the full site.";
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3600);
  });

  /* ---------- Lengths and ready-made looks ---------- */
  const HAIR = [
    { key: "skin-fade", label: "Fade", note: "0 mm", mm: 0, name: "Skin fade" },
    { key: "0.5-guard", label: "No. 0.5", note: "1.5 mm", mm: 1.5, name: "No. 0.5 guard" },
    { key: "1-guard", label: "No. 1", note: "3 mm", mm: 3, name: "No. 1 guard" },
    { key: "2-guard", label: "No. 2", note: "6 mm", mm: 6, name: "No. 2 guard" },
    { key: "3-guard", label: "No. 3", note: "10 mm", mm: 10, name: "No. 3 guard" },
    { key: "4-guard", label: "No. 4", note: "13 mm", mm: 13, name: "No. 4 guard" },
  ];
  const BEARD = [
    { key: "clean", label: "Clean", note: "shave", mm: 0, name: "Clean shave" },
    { key: "1mm", label: "1 mm", note: "shadow", mm: 1, name: "Beard shadow" },
    { key: "3mm", label: "3 mm", note: "stubble", mm: 3, name: "Short stubble" },
    { key: "5mm", label: "5 mm", note: "heavy", mm: 5, name: "Heavy stubble" },
    { key: "10mm", label: "10 mm", note: "short", mm: 10, name: "Short beard" },
    { key: "20mm", label: "20 mm", note: "full", mm: 20, name: "Full beard" },
  ];
  const LIST = { hair: HAIR, beard: BEARD };
  // Demo names: the owner renames these to the shop's own words.
  const LOOKS = [
    { name: "Clean fade", hair: 0, beard: 0 },
    { name: "Fade & stubble", hair: 0, beard: 2 },
    { name: "Short & tidy", hair: 3, beard: 1 },
    { name: "Short beard", hair: 2, beard: 4 },
    { name: "Full gent", hair: 5, beard: 5 },
  ];

  const hairWords = (h) => (h === 0 ? "Skin fade" : `${HAIR[h].label} sides`);
  const beardWords = (b) => (b === 0 ? "clean shave" : `${BEARD[b].mm} mm beard`);
  const lookText = (l) => `${hairWords(l.hair)} · ${beardWords(l.beard)}`;
  const altText = (l) => `Illustrative model with ${l.hair === 0 ? "a skin fade" : `a ${HAIR[l.hair].name} on the sides`} and ${l.beard === 0 ? "a clean shave" : `a ${BEARD[l.beard].mm} mm beard`}`;
  function service(l) {
    if (l.beard > 0) return "cut-beard";
    return l.hair === 0 ? "skin-fade" : "haircut";
  }

  /* ---------- Elements ---------- */
  const stage = $("[data-stage]");
  if (!stage) return;
  const wrap = $("[data-stage-wrap]");
  const move = $("[data-move]");
  const subject = $("[data-subject]");
  const base = $("[data-base]");
  const panel = $(".look__panel");

  const state = { hair: 0, beard: 0 };   // what is shown
  const want = { hair: 0, beard: 0 };    // the latest request (a drag can run ahead of the sweep)
  let M;                                 // manifest: crop boxes per image set
  const imgs = { hair: {}, beard: {}, sideburn: {} };

  /* ---------- Layers ---------- */
  const src = (set, group, key) => `${ASSETS}${set}/${group}-${key}.webp`;
  function place(el, set, box) {
    const [W, H] = M.sets[set].size;
    el.style.left = `${(box[0] / W) * 100}%`;
    el.style.top = `${(box[1] / H) * 100}%`;
    el.style.width = `${(box[2] / W) * 100}%`;
    el.style.height = `${(box[3] / H) * 100}%`;
  }
  function makeLayer(group, key, lazy) {
    const box = M.sets["960"][group][key];
    if (!box) return null;
    const im = new Image();
    im.alt = "";
    im.decoding = "async";
    im.draggable = false;
    im.className = "layer";
    if (lazy) im.dataset.src = src("960", group, key); else im.src = src("960", group, key);
    place(im, "960", box);
    return im;
  }
  function ensure(im) {
    if (!im) return Promise.resolve();
    if (!im.getAttribute("src") && im.dataset.src) im.src = im.dataset.src;
    return im.decode ? im.decode().catch(() => {}) : Promise.resolve();
  }
  const Z = { hair: 2, beard: 4, sideburn: 6 }; // hair, then beard (owns the overlap), then the connector

  /* A flat copy of a look (used by compare) */
  function buildStack(parent, look) {
    const els = [];
    const b = new Image();
    b.src = `${ASSETS}960/master.webp`; b.alt = ""; b.className = "stage__base"; b.draggable = false;
    els.push(b);
    const add = (group, key) => {
      const box = M.sets["960"][group][key];
      if (!box) return;
      const im = new Image();
      im.src = src("960", group, key); im.alt = ""; im.draggable = false; im.style.zIndex = Z[group];
      place(im, "960", box);
      els.push(im);
    };
    if (look.hair > 0) add("hair", HAIR[look.hair].key);
    if (look.beard > 0) add("beard", BEARD[look.beard].key);
    if (look.hair > 0 && look.beard > 0) add("sideburn", BEARD[look.beard].key);
    parent.replaceChildren(...els);
  }

  /* ---------- Clipper sweep: a soft mask edge runs across a layer ---------- */
  function sweep(el, { dir, reveal, ms = 550, glint }) {
    return new Promise((done) => {
      if (reduce) {
        el.style.transition = "opacity 150ms linear";
        el.style.opacity = reveal ? "1" : "0";
        setTimeout(() => { el.style.transition = ""; done(); }, 160);
        return;
      }
      const soft = reveal ? 22 : 8;
      const t0 = performance.now();
      el.style.opacity = "1";
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const e = 1 - Math.pow(1 - t, 3);
        const p = -soft + e * (100 + 2 * soft);
        const a = reveal ? "#000" : "transparent";
        const b = reveal ? "transparent" : "#000";
        el.style.webkitMaskImage = el.style.maskImage = `linear-gradient(${dir}, ${a} ${p - soft}%, ${b} ${p}%)`;
        if (glint) {
          glint.style.opacity = String(0.85 * Math.sin(Math.PI * t));
          if (dir === "to top") glint.style.top = `calc(${glint.dataset.top}% + ${(1 - e) * glint.dataset.h}%)`;
          else glint.style.left = `calc(${glint.dataset.left}% + ${(1 - e) * glint.dataset.w}%)`;
        }
        if (t < 1) requestAnimationFrame(frame);
        else {
          el.style.webkitMaskImage = el.style.maskImage = "";
          if (glint) glint.style.opacity = "0";
          done();
        }
      };
      requestAnimationFrame(frame);
    });
  }
  let glints = {};
  function makeGlint(group) {
    const g = document.createElement("div");
    const [W, H] = M.sets["960"].size;
    const box = M.sets["960"][group][group === "hair" ? "4-guard" : "20mm"];
    if (group === "hair") {
      g.className = "glint h";
      Object.assign(g.dataset, { top: (box[1] / H) * 100, h: (box[3] / H) * 100 });
      g.style.left = `${(box[0] / W) * 100}%`; g.style.width = `${(box[2] / W) * 100}%`;
    } else {
      g.className = "glint v";
      Object.assign(g.dataset, { left: (box[0] / W) * 100, w: (box[2] / W) * 100 });
      g.style.top = `${(box[1] / H) * 100}%`; g.style.height = `${(box[3] / H) * 100}%`;
    }
    subject.appendChild(g);
    return g;
  }

  /* ---------- Changing a length (one sweep per group at a time; the latest request wins) ---------- */
  const busy = { hair: null, beard: null };
  const pending = { hair: null, beard: null };
  async function setLength(group, idx) {
    want[group] = idx;
    if (busy[group]) { pending[group] = idx; return busy[group]; }
    busy[group] = run(group, idx);
    await busy[group];
    busy[group] = null;
    const next = pending[group];
    pending[group] = null;
    if (next !== null && next !== state[group]) return setLength(group, next);
  }
  async function run(group, idx) {
    const list = LIST[group];
    const from = state[group];
    if (idx === from) return;
    const oldEl = imgs[group][list[from].key];
    const newEl = imgs[group][list[idx].key];
    await ensure(newEl);
    state[group] = idx;
    render();
    if (idx < from) {
      // Trimming: the shorter length waits underneath while the clipper sweeps the old one away.
      updateSideburn();
      if (newEl) { newEl.style.zIndex = Z[group]; newEl.classList.add("on"); newEl.style.opacity = "1"; }
      if (oldEl) {
        oldEl.style.zIndex = Z[group] + 1;
        await sweep(oldEl, { dir: group === "hair" ? "to top" : "to left", reveal: false, glint: glints[group] });
        oldEl.classList.remove("on"); oldEl.style.opacity = "";
      }
    } else {
      // Growing: the longer length dissolves in, upwards for hair and downwards for the beard.
      if (newEl) {
        newEl.style.zIndex = Z[group] + 1; newEl.classList.add("on");
        await sweep(newEl, { dir: group === "hair" ? "to top" : "to bottom", reveal: true, ms: 700 });
      }
      if (oldEl) { oldEl.classList.remove("on"); oldEl.style.opacity = ""; }
    }
    settle(group);
    updateSideburn();
  }
  function settle(group) {
    const key = LIST[group][state[group]].key;
    Object.entries(imgs[group]).forEach(([k, el]) => {
      const on = k === key;
      el.classList.toggle("on", on); el.style.opacity = on ? "1" : "0"; el.style.zIndex = Z[group];
    });
  }
  function updateSideburn() {
    const key = BEARD[state.beard].key;
    Object.entries(imgs.sideburn).forEach(([k, el]) => {
      const on = state.hair > 0 && k === key;
      if (on) ensure(el);
      el.style.transition = reduce ? "none" : "opacity 300ms linear";
      el.classList.toggle("on", on); el.style.opacity = on ? "1" : "0";
    });
  }
  const setLook = (l) => Promise.all([setLength("hair", l.hair), setLength("beard", l.beard)]);

  /* ---------- Rendering the controls ---------- */
  function render() {
    const look = { hair: state.hair, beard: state.beard };
    ["hair", "beard"].forEach((g) => {
      const o = LIST[g][state[g]];
      $(`[data-big="${g}"]`).innerHTML = `${o.mm}<small>mm</small>`;
      $(`[data-sub="${g}"]`).textContent = o.name;
      const range = $(`[data-range="${g}"]`);
      range.value = state[g];
      range.setAttribute("aria-valuetext", `${o.name}, ${o.mm} millimetres`);
      $$(`[data-notches="${g}"] button`).forEach((b, i) => b.setAttribute("aria-pressed", String(i === state[g])));
    });
    const text = lookText(look);
    $("[data-look-summary]").textContent = text;
    $("[data-lookbar-text]").textContent = text;
    base.alt = altText(look);
    $$("[data-look-book]").forEach((b) => { b.dataset.service = service(look); });
    $$("[data-look-chip]").forEach((c) => {
      const l = LOOKS[Number(c.dataset.lookChip)];
      c.setAttribute("aria-pressed", String(l.hair === state.hair && l.beard === state.beard));
    });
    scheduleSettle();
  }

  function buildControls() {
    ["hair", "beard"].forEach((g) => {
      const wrapN = $(`[data-notches="${g}"]`);
      LIST[g].forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = `${o.label}<small>${o.note}</small>`;
        b.addEventListener("click", () => setLength(g, i));
        wrapN.appendChild(b);
      });
      $(`[data-range="${g}"]`).addEventListener("input", (e) => setLength(g, Number(e.target.value)));
    });
    const row = $("[data-looks]");
    LOOKS.forEach((l, i) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "look-chip";
      c.dataset.lookChip = String(i);
      c.innerHTML = `<span class="look-chip__name">${l.name}</span><span class="look-chip__spec">${l.hair === 0 ? "Fade" : HAIR[l.hair].label} · ${l.beard === 0 ? "clean" : `${BEARD[l.beard].mm} mm`}</span>`;
      c.addEventListener("click", () => setLook(l));
      row.appendChild(c);
    });
    $("[data-reset]").addEventListener("click", () => setLook({ hair: 0, beard: 0 }));
  }

  /* ---------- Phones: the readouts become Hair / Beard tabs ---------- */
  let tab = "hair";
  function applyTabs() {
    const on = phoneMQ.matches;
    const list = $("[data-readouts]");
    panel.classList.toggle("is-tabs", on);
    if (on) list.setAttribute("role", "tablist"); else list.removeAttribute("role");
    ["hair", "beard"].forEach((g) => {
      const btn = $(`[data-readout="${g}"]`);
      const ctl = $(`[data-ctl="${g}"]`);
      if (on) {
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(tab === g));
        btn.tabIndex = tab === g ? 0 : -1;
        ctl.setAttribute("role", "tabpanel");
        ctl.hidden = tab !== g;
      } else {
        btn.removeAttribute("role");
        btn.removeAttribute("aria-selected");
        btn.tabIndex = -1; // on wide screens it only moves focus to its slider
        ctl.removeAttribute("role");
        ctl.hidden = false;
      }
    });
  }
  function selectTab(g, focus) {
    tab = g;
    applyTabs();
    if (focus) $(`[data-readout="${g}"]`).focus();
  }
  $$("[data-readout]").forEach((btn) => {
    const g = btn.dataset.readout;
    btn.addEventListener("click", () => {
      if (phoneMQ.matches) selectTab(g, false);
      else $(`[data-range="${g}"]`).focus();
    });
    btn.addEventListener("keydown", (e) => {
      if (!phoneMQ.matches || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      selectTab(g === "hair" ? "beard" : "hair", true);
    });
  });
  phoneMQ.addEventListener("change", applyTabs);
  applyTabs();

  /* ---------- Compare: hold to see the previous look ---------- */
  const cmpBtn = $("[data-compare-btn]");
  const cmpStack = $("[data-compare-stack]");
  const cmpTag = $("[data-compare-tag]");
  let settled = { hair: 0, beard: 0 };
  let previous = null;
  let settleTimer = 0;
  function commit() {
    clearTimeout(settleTimer);
    if (state.hair === settled.hair && state.beard === settled.beard) return;
    previous = settled;
    settled = { hair: state.hair, beard: state.beard };
    cmpBtn.setAttribute("aria-disabled", "false");
  }
  function scheduleSettle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(commit, 700);
  }
  function compareOn() {
    commit();
    if (!previous) { hint("Change a length first, then hold to compare", 2200); return; }
    buildStack(cmpStack, previous);
    cmpTag.textContent = `Previous · ${lookText(previous)}`;
    stage.classList.add("is-comparing");
  }
  const compareOff = () => stage.classList.remove("is-comparing");
  cmpBtn.setAttribute("aria-label", "Hold to compare with the previous look");
  cmpBtn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    capture(cmpBtn, e.pointerId);
    compareOn();
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => cmpBtn.addEventListener(t, compareOff));
  cmpBtn.addEventListener("keydown", (e) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (!e.repeat) compareOn();
  });
  cmpBtn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") compareOff(); });
  cmpBtn.addEventListener("blur", compareOff);
  cmpBtn.addEventListener("contextmenu", (e) => e.preventDefault());

  /* ---------- Hint bubble ---------- */
  const hintEl = $("[data-hint]");
  const HINT = fine ? "Press and hold the photo to look closer" : "Touch and hold the photo to look closer";
  let hintTimer = 0;
  let loupeUsed = false;
  function hint(text, ms) {
    hintEl.textContent = text;
    hintEl.classList.add("is-shown");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hintEl.classList.remove("is-shown"), ms);
  }

  /* ---------- Drag the brass dots on the head: up for longer, down for shorter ---------- */
  $$("[data-handle]").forEach((h) => {
    const group = h.dataset.handle;
    const scale = $("[data-handle-scale]", h);
    let drag = null;
    const mark = (idx) => $$(".handle__tick", scale).forEach((t, i) => t.classList.toggle("is-on", i === idx));
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !M) return;
      e.preventDefault();
      e.stopPropagation();
      capture(h, e.pointerId);
      const step = phoneMQ.matches ? 24 : 28;
      drag = { id: e.pointerId, y: e.clientY, from: want[group], step };
      scale.replaceChildren(...LIST[group].map((o, i) => {
        const t = document.createElement("span");
        t.className = "handle__tick";
        t.textContent = o.label;
        t.style.setProperty("--y", `${(drag.from - i) * step}px`);
        return t;
      }));
      mark(drag.from);
      h.classList.add("is-dragging");
      stage.classList.add("is-known");
      if (phoneMQ.matches && tab !== group) selectTab(group, false);
    });
    h.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const last = LIST[group].length - 1;
      const dy = clamp(e.clientY - drag.y, -(last - drag.from) * drag.step, drag.from * drag.step);
      h.style.setProperty("--dy", `${dy}px`);
      const idx = clamp(drag.from - Math.round(dy / drag.step), 0, last);
      if (idx !== want[group]) { setLength(group, idx); mark(idx); }
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      h.classList.remove("is-dragging");
      h.style.setProperty("--dy", "0px");
    };
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => h.addEventListener(t, end));
    h.addEventListener("contextmenu", (e) => e.preventDefault());
  });

  /* ---------- Magnifier: press and hold on the photo ---------- */
  const loupe = $("[data-loupe]");
  const loupeInner = $("[data-loupe-inner]");
  const ZOOM = 2.6;
  const sharp = {}; // full-size images already loaded, by URL
  let loupeOn = false;
  let press = null;
  function loupeImg(group, key) {
    const im = new Image();
    im.alt = ""; im.draggable = false;
    const low = group ? src("960", group, key) : `${ASSETS}960/master.webp`;
    const high = group ? src("full", group, key) : `${ASSETS}full/master.webp`;
    im.src = sharp[high] ? high : low;
    if (!sharp[high]) {
      const pre = new Image();
      pre.src = high;
      (pre.decode ? pre.decode() : Promise.resolve()).then(() => { sharp[high] = true; im.src = high; }).catch(() => {});
    }
    if (group) { place(im, "full", M.sets.full[group][key]); im.style.zIndex = Z[group]; }
    else im.className = "loupe__base";
    return im;
  }
  function buildLoupe() {
    const els = [loupeImg(null)];
    if (state.hair > 0) els.push(loupeImg("hair", HAIR[state.hair].key));
    if (state.beard > 0) els.push(loupeImg("beard", BEARD[state.beard].key));
    if (state.hair > 0 && state.beard > 0) els.push(loupeImg("sideburn", BEARD[state.beard].key));
    loupeInner.replaceChildren(...els);
  }
  function loupeMove(p) {
    const r = subject.getBoundingClientRect(); // includes the drift and breathing transforms
    const w = wrap.getBoundingClientRect();
    const size = loupe.offsetWidth;
    const x = clamp(p.clientX - r.left, 0, r.width);
    const y = clamp(p.clientY - r.top, 0, r.height);
    // Over the pointer with a mouse; above the finger on touch, so the finger doesn't hide it
    const lift = p.pointerType === "mouse" ? 0 : size / 2 + 36;
    loupe.style.transform = `translate3d(${p.clientX - w.left - size / 2}px, ${p.clientY - w.top - size / 2 - lift}px, 0)`;
    loupeInner.style.width = `${r.width * ZOOM}px`;
    loupeInner.style.height = `${r.height * ZOOM}px`;
    loupeInner.style.transform = `translate3d(${size / 2 - x * ZOOM}px, ${size / 2 - y * ZOOM}px, 0)`;
  }
  function loupeShow(p) {
    buildLoupe();
    loupe.hidden = false;
    loupeOn = true;
    stage.classList.add("is-loupe");
    loupeMove(p);
    if (!loupeUsed) { loupeUsed = true; hintEl.classList.remove("is-shown"); }
  }
  function loupeHide() {
    clearTimeout(press && press.timer);
    press = null;
    if (!loupeOn) return;
    loupeOn = false;
    loupe.hidden = true;
    stage.classList.remove("is-loupe");
  }
  const point = (e) => ({ clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !M || e.target.closest("[data-handle], [data-compare-btn]")) return;
    loupeHide();
    if (e.pointerType === "mouse") {
      e.preventDefault();
      capture(stage, e.pointerId);
      press = { id: e.pointerId };
      loupeShow(point(e));
      return;
    }
    // Touch and pen: a long press, so a normal swipe still scrolls the page
    const p = point(e);
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, last: p };
    press.timer = setTimeout(() => { if (press && press.id === e.pointerId) loupeShow(press.last); }, 320);
  });
  stage.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id) return;
    press.last = point(e);
    if (loupeOn) loupeMove(press.last);
    else if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) loupeHide();
  });
  ["pointerup", "pointercancel"].forEach((t) => stage.addEventListener(t, (e) => { if (press && e.pointerId === press.id) loupeHide(); }));
  stage.addEventListener("lostpointercapture", loupeHide);
  // Once the magnifier is up, the finger moves it instead of scrolling the page
  stage.addEventListener("touchmove", (e) => { if (loupeOn) e.preventDefault(); }, { passive: false });
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("dragstart", (e) => e.preventDefault());

  /* ---------- Warm light that follows the pointer, and a slight drift of the photo ---------- */
  const light = $("[data-light]");
  const KEY = { x: 0.32, y: 0.3 }; // the photo's own key light: camera left, high
  const cur = { ...KEY };
  const aim = { ...KEY };
  let size = { w: stage.clientWidth, h: stage.clientHeight };
  let raf = 0;
  const drift = fine && !reduce;
  function paintLight() {
    light.style.transform = `translate3d(${(cur.x - 0.5) * size.w}px, ${(cur.y - 0.5) * size.h}px, 0)`;
    if (drift) move.style.transform = `translate3d(${-(cur.x - 0.5) * 14}px, ${-(cur.y - 0.5) * 10}px, 0) scale(1.03)`;
  }
  function tick() {
    cur.x += (aim.x - cur.x) * 0.07;
    cur.y += (aim.y - cur.y) * 0.07;
    paintLight();
    raf = Math.abs(aim.x - cur.x) + Math.abs(aim.y - cur.y) > 0.0015 ? requestAnimationFrame(tick) : 0;
  }
  function aimAt(x, y) {
    aim.x = x; aim.y = y;
    if (!raf) raf = requestAnimationFrame(tick);
  }
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => { size = { w: stage.clientWidth, h: stage.clientHeight }; paintLight(); }).observe(stage);
  }
  paintLight();
  if (drift) {
    stage.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const r = stage.getBoundingClientRect();
      aimAt(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1));
    });
    stage.addEventListener("pointerleave", () => aimAt(KEY.x, KEY.y));
  }

  /* ---------- Opening: the room is dark, then the key light comes up ---------- */
  function lightsUp() {
    const dark = $("[data-dark]");
    if (!root.classList.contains("motion")) { root.classList.add("is-lit"); return Promise.resolve(); }
    return new Promise((done) => {
      let started = false;
      const go = () => {
        if (started) return;
        started = true;
        root.classList.add("is-lit");
        const t0 = performance.now();
        const ms = 1500;
        const frame = (now) => {
          const t = Math.min(1, (now - t0) / ms);
          const e = 1 - Math.pow(1 - t, 3);
          const r = -30 + e * 132;
          dark.style.webkitMaskImage = dark.style.maskImage =
            `radial-gradient(circle at 46% 38%, transparent ${r}%, #000 ${r + 30}%)`;
          if (t < 1) requestAnimationFrame(frame);
          else { dark.remove(); done(); }
        };
        requestAnimationFrame(frame);
      };
      (base.decode ? base.decode() : Promise.resolve()).then(go, go);
      setTimeout(go, 1200); // never hold the page for a slow image
    });
  }

  /* ---------- A link can open on a look: ?hair=2-guard&beard=1mm (the homepage teaser does) ---------- */
  function linkedLook() {
    const q = new URLSearchParams(window.location.search);
    const h = HAIR.findIndex((o) => o.key === q.get("hair"));
    const b = BEARD.findIndex((o) => o.key === q.get("beard"));
    if (h < 1 && b < 1) return null;
    return { hair: Math.max(0, h), beard: Math.max(0, b) };
  }

  /* ---------- Start: the lights come up while the layers load ---------- */
  const lit = lightsUp();
  fetch(`${ASSETS}manifest.json`)
    .then((r) => r.json())
    .then((manifest) => {
      M = manifest;
      ["hair", "beard", "sideburn"].forEach((g) => {
        Object.keys(M.sets["960"][g]).forEach((k) => {
          const el = makeLayer(g, k, true);
          el.style.zIndex = Z[g];
          imgs[g][k] = el;
          subject.appendChild(el);
        });
      });
      glints = { hair: makeGlint("hair"), beard: makeGlint("beard") };
      buildControls();
      render();
      clearTimeout(settleTimer);
      // A linked look grows in once the light is up, so the first thing seen is the change itself
      const linked = linkedLook();
      lit.then(() => {
        if (linked && want.hair === 0 && want.beard === 0) setLook(linked); // unless the visitor got there first
        if (!loupeUsed) hint(HINT, 4200);
      });
      // Fetch the other lengths while the visitor looks (not with Data Saver on)
      if (!saveData) {
        const all = () => ["hair", "beard", "sideburn"].forEach((g) => Object.values(imgs[g]).forEach(ensure));
        if ("requestIdleCallback" in window) requestIdleCallback(all, { timeout: 2500 }); else setTimeout(all, 1200);
      }
    })
    .catch(() => {
      panel.hidden = true;
      hint("The length explorer could not load. The guard guide below lists every size.", 8000);
    });
})();
