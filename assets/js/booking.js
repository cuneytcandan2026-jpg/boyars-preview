/* Boyar's Grooming Room – clickable booking demo.
   Nothing is sent anywhere: availability is simulated in the browser so the owner can feel
   the flow. In the real build this talks to the Apps Script booking API (Phase 4, section 4.3).
   Vanilla JS, no dependencies; works without GSAP. */
(() => {
  "use strict";

  /* Opening hours in minutes from midnight, by day (0 = Sunday).
     Source: Google Business Profile, captured 11 Dec 2026. Other listings disagree; owner to confirm. */
  const HOURS = {
    0: [570, 1050],  // Sun 9:30–17:30
    1: [540, 1155],  // Mon 9:00–19:15
    2: [540, 1155],
    3: [540, 1155],
    4: [540, 1155],
    5: [510, 1155],  // Fri 8:30–19:15
    6: [510, 1155],  // Sat 8:30–19:15
  };
  window.BOYARS = { hours: HOURS };

  const SLOT = 30;        // every booking is a 30-minute slot (Cuneyt, 11 Dec 2026)
  const LEAD = 60;        // earliest booking: one hour from now
  const DAYS = 14;        // booking window shown in the date strip

  /* Demo menu. Names come from services Boyar's already offers (Phase 1); prices are not
     confirmed, so none are shown. */
  const SERVICES = [
    { id: "haircut", name: "Haircut", desc: "Scissor or clipper cut", popular: true },
    { id: "skin-fade", name: "Skin fade", desc: "Skin, drop or burst fade", popular: true },
    { id: "cut-beard", name: "Cut & beard", desc: "Haircut with a beard trim and shape-up", popular: true },
    { id: "kids-cut", name: "Kids' cut", desc: "Patient barbers and the little car", popular: true },
    { id: "full-ritual", name: "The Full Turkish Ritual", desc: "Cut, ustura shave, wax, flame, mask, massage", popular: true, tag: "Signature" },
    { id: "beard", name: "Beard trim & shape-up", desc: "Trim, line-up and hot towel" },
    { id: "ustura-shave", name: "Hot-towel ustura shave", desc: "Hot towels and a straight razor" },
    { id: "head-shave", name: "Head shave", desc: "Clipper or razor" },
    { id: "wax", name: "Hot wax", desc: "Ears and nose" },
    { id: "threading", name: "Threading", desc: "Eyebrows and cheeks" },
    { id: "steam-facial", name: "Steam facial & mask", desc: "Steam, cleanse and a face mask" },
    { id: "colour", name: "Hair or beard colour", desc: "Colour or tint" },
  ];
  const EXTRAS = ["Hot wax", "Gold mask", "Flame", "Head massage"];

  /* Barbers: names seen in recent Google reviews and Companies House. Demo only; the real
     list, photos and working patterns come from the owner. */
  const BARBERS = [
    { id: "any", name: "First available", initial: "✦" },
    { id: "emrah", name: "Emrah", initial: "E" },
    { id: "golge", name: "Gölge", initial: "G" },
  ];
  const REAL_BARBERS = BARBERS.filter((b) => b.id !== "any");

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));

  const sheet = $("[data-sheet]");
  if (!sheet || typeof sheet.showModal !== "function") return; // very old browsers: links fall back to #book / tel:

  const ui = {
    body: $("[data-sheet-body]", sheet),
    back: $("[data-sheet-back]", sheet),
    close: $("[data-sheet-close]", sheet),
    progress: $$("[data-progress]", sheet),
    panels: $$("[data-step-panel]", sheet),
    services: $("[data-services]", sheet),
    servicesMore: $("[data-services-more]", sheet),
    moreBtn: $("[data-more-services]", sheet),
    barbers: $("[data-barbers]", sheet),
    dates: $("[data-dates]", sheet),
    times: $("[data-times]", sheet),
    summary: $("[data-summary]", sheet),
    form: $("[data-form]", sheet),
    extras: $("[data-extras]", sheet),
    confirm: $("[data-confirm]", sheet),
    timer: $("[data-timer]", sheet),
    doneSummary: $("[data-done-summary]", sheet),
    ics: $("[data-ics]", sheet),
  };

  let state = {};
  let lastTrigger = null;

  /* ---------- Dates and simulated availability ---------- */
  const fmtDow = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
  const fmtMon = new Intl.DateTimeFormat("en-GB", { month: "short" });
  const fmtLong = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (m) => `${Math.floor(m / 60)}:${pad(m % 60)}`;
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function startOfToday() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
  function nowMinutes() {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  }

  // Small deterministic hash so the same slot is always "taken" or "free" in the demo.
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 1000) / 1000;
  }
  function barberFree(key, mins, barberId, dow) {
    const busy = dow === 6 ? 0.58 : dow === 5 ? 0.45 : 0.32;
    return hash(`${key}|${mins}|${barberId}`) >= busy;
  }
  function slotsFor(date, barberId) {
    const dow = date.getDay();
    const [open, close] = HOURS[dow];
    const key = dateKey(date);
    const isToday = key === dateKey(startOfToday());
    const earliest = isToday ? nowMinutes() + LEAD : 0;
    const out = [];
    for (let m = open; m + SLOT <= close; m += SLOT) {
      if (m < earliest) continue;
      const pool = barberId === "any" ? REAL_BARBERS.map((b) => b.id) : [barberId];
      const freeWith = pool.filter((id) => barberFree(key, m, id, dow));
      if (freeWith.length) out.push({ mins: m, barber: freeWith[0] });
    }
    return out;
  }
  function dateList() {
    const today = startOfToday();
    return Array.from({ length: DAYS }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  }

  /* ---------- Rendering ---------- */
  const priceHTML = '<span class="opt__price"><span aria-hidden="true">£&thinsp;–</span><span class="sr-only">price to be confirmed</span></span>';

  function serviceButton(s) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "opt";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(state.service === s.id));
    b.dataset.id = s.id;
    b.innerHTML = `<span class="opt__name">${s.name}${s.tag ? `<span class="opt__tag">${s.tag}</span>` : ""}</span>` +
      `<span class="opt__desc">${s.desc}</span>${priceHTML}`;
    b.addEventListener("click", () => {
      state.service = s.id;
      $$(".opt", sheet).forEach((o) => o.setAttribute("aria-checked", String(o.dataset.id === s.id)));
      setTimeout(() => go(2), 140); // one tap: choose and move on
    });
    return b;
  }

  function renderServices() {
    ui.services.replaceChildren(...SERVICES.filter((s) => s.popular).map(serviceButton));
    ui.servicesMore.replaceChildren(...SERVICES.filter((s) => !s.popular).map(serviceButton));
    const chosenIsMore = SERVICES.some((s) => !s.popular && s.id === state.service);
    ui.servicesMore.hidden = !chosenIsMore;
    ui.moreBtn.setAttribute("aria-expanded", String(chosenIsMore));
    ui.moreBtn.hidden = chosenIsMore;
  }

  function renderBarbers() {
    ui.barbers.replaceChildren(...BARBERS.map((b) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "barber";
      el.setAttribute("role", "radio");
      el.setAttribute("aria-checked", String(state.barber === b.id));
      el.innerHTML = `<span class="barber__avatar" aria-hidden="true">${b.initial}</span>${b.name}`;
      el.addEventListener("click", () => {
        state.barber = b.id;
        state.time = null;
        renderBarbers();
        renderDates(true);
        renderTimes();
      });
      return el;
    }));
  }

  function renderDates(keepIfPossible) {
    const list = dateList();
    if (!state.date || !keepIfPossible || !slotsFor(state.date, state.barber).length) {
      state.date = list.find((d) => slotsFor(d, state.barber).length) || list[0];
    }
    ui.dates.replaceChildren(...list.map((d) => {
      const has = slotsFor(d, state.barber).length > 0;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "date";
      el.setAttribute("role", "radio");
      el.setAttribute("aria-checked", String(dateKey(d) === dateKey(state.date)));
      el.setAttribute("aria-label", `${fmtLong.format(d)}${has ? "" : ", fully booked"}`);
      el.disabled = !has;
      el.innerHTML = `<span class="date__dow">${dateKey(d) === dateKey(list[0]) ? "Today" : fmtDow.format(d)}</span>` +
        `<span class="date__day">${d.getDate()}</span><span class="date__mon">${fmtMon.format(d)}</span>`;
      el.addEventListener("click", () => {
        state.date = d;
        state.time = null;
        $$(".date", ui.dates).forEach((x) => x.setAttribute("aria-checked", String(x === el)));
        renderTimes();
      });
      return el;
    }));
    const sel = $('.date[aria-checked="true"]', ui.dates);
    if (sel) sel.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function renderTimes() {
    const slots = slotsFor(state.date, state.barber);
    if (!slots.length) {
      ui.times.innerHTML = '<p class="times__empty">No free times this day. Try another day or "First available".</p>';
      return;
    }
    const groups = [
      ["Morning", slots.filter((s) => s.mins < 720)],
      ["Afternoon", slots.filter((s) => s.mins >= 720 && s.mins < 1020)],
      ["Evening", slots.filter((s) => s.mins >= 1020)],
    ].filter(([, g]) => g.length);
    ui.times.replaceChildren(...groups.map(([label, g]) => {
      const wrap = document.createElement("div");
      wrap.className = "times__group";
      wrap.innerHTML = `<p class="times__label">${label}</p>`;
      const grid = document.createElement("div");
      grid.className = "times__grid";
      g.forEach((slot) => {
        const t = document.createElement("button");
        t.type = "button";
        t.className = "time";
        t.textContent = hhmm(slot.mins);
        t.setAttribute("aria-pressed", "false");
        t.setAttribute("aria-label", `${hhmm(slot.mins)}, ${fmtLong.format(state.date)}`);
        t.addEventListener("click", () => {
          t.setAttribute("aria-pressed", "true");
          state.time = slot.mins;
          state.assigned = state.barber === "any" ? slot.barber : state.barber;
          setTimeout(() => go(3), 140);
        });
        grid.appendChild(t);
      });
      wrap.appendChild(grid);
      return wrap;
    }));
  }

  function summaryHTML() {
    const s = SERVICES.find((x) => x.id === state.service);
    const b = BARBERS.find((x) => x.id === state.assigned);
    const extras = state.extras.length ? `<div class="summary__row"><dt>Extras</dt><dd>${state.extras.join(", ")}</dd></div>` : "";
    return `<dl>
      <div class="summary__row"><dt>Service</dt><dd>${s ? s.name : ""}</dd></div>
      <div class="summary__row"><dt>Barber</dt><dd>${b ? b.name : ""}${state.barber === "any" ? " (first free)" : ""}</dd></div>
      <div class="summary__row"><dt>When</dt><dd>${fmtLong.format(state.date)}, ${hhmm(state.time)}</dd></div>
      ${extras}
      <div class="summary__row"><dt>Price</dt><dd>To be confirmed · pay in the shop</dd></div>
    </dl>`;
  }

  function renderDetails() {
    ui.summary.innerHTML = summaryHTML();
    ui.extras.replaceChildren(...EXTRAS.map((name) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "extra";
      c.textContent = name;
      c.setAttribute("aria-pressed", String(state.extras.includes(name)));
      c.addEventListener("click", () => {
        const on = !state.extras.includes(name);
        state.extras = on ? [...state.extras, name] : state.extras.filter((x) => x !== name);
        c.setAttribute("aria-pressed", String(on));
        ui.summary.innerHTML = summaryHTML();
      });
      return c;
    }));
  }

  function renderDone() {
    const secs = Math.max(1, Math.round((performance.now() - state.openedAt) / 1000));
    ui.timer.textContent = `Booked in ${secs} second${secs === 1 ? "" : "s"}.`;
    ui.doneSummary.innerHTML = summaryHTML();
  }

  /* ---------- Steps ---------- */
  function go(step) {
    state.step = step;
    if (step === 1) renderServices();
    if (step === 2) { renderBarbers(); renderDates(true); renderTimes(); }
    if (step === 3) renderDetails();
    if (step === 4) renderDone();

    ui.panels.forEach((p) => { p.hidden = Number(p.dataset.stepPanel) !== step; });
    ui.progress.forEach((li) => {
      const n = Number(li.dataset.progress);
      li.classList.toggle("is-done", n < step);
      li.classList.toggle("is-current", n === step);
      if (n === step) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    ui.back.hidden = step === 1 || step === 4;
    ui.body.scrollTop = 0;

    const panel = ui.panels.find((p) => Number(p.dataset.stepPanel) === step);
    const title = panel && $(".step__title", panel);
    if (title && sheet.classList.contains("is-open")) {
      title.setAttribute("tabindex", "-1");
      title.focus({ preventScroll: true });
    }
  }

  ui.back.addEventListener("click", () => go(Math.max(1, state.step - 1)));
  ui.moreBtn.addEventListener("click", () => {
    ui.servicesMore.hidden = false;
    ui.moreBtn.setAttribute("aria-expanded", "true");
    ui.moreBtn.hidden = true;
    const first = $(".opt", ui.servicesMore);
    if (first) first.focus();
  });

  /* ---------- Form ---------- */
  function setError(name, msg) {
    const input = ui.form.elements[name];
    const err = $(`[data-error-for="${name}"]`, ui.form);
    if (!input || !err) return;
    err.id = err.id || `err-${name}`;
    if (msg) {
      err.textContent = msg;
      err.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", err.id);
    } else {
      err.hidden = true;
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  }

  ui.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = ui.form.elements;
    const name = f.name.value.trim();
    const tel = f.tel.value.replace(/[\s()-]/g, "");
    const email = f.email.value.trim();
    const errors = {
      name: name.length < 2 ? "Please add your name." : "",
      tel: /^(?:\+44|0044|0)7\d{9}$/.test(tel) ? "" : "Please add a UK mobile number, like 07700 900123.",
      email: !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "" : "That email doesn't look right. You can leave it empty.",
    };
    Object.entries(errors).forEach(([k, v]) => setError(k, v));
    const firstBad = Object.keys(errors).find((k) => errors[k]);
    if (firstBad) { f[firstBad].focus(); return; }

    ui.confirm.setAttribute("aria-busy", "true");
    ui.confirm.disabled = true;
    ui.confirm.textContent = "Booking…";
    // The live API takes about 1.5–4.5 s (Phase 4, measured on Ooh La La). The demo waits briefly.
    setTimeout(() => {
      ui.confirm.removeAttribute("aria-busy");
      ui.confirm.disabled = false;
      ui.confirm.textContent = "Confirm booking";
      go(4);
    }, 900);
  });
  ["name", "tel", "email"].forEach((n) => {
    ui.form.elements[n].addEventListener("input", () => setError(n, ""));
  });

  /* ---------- Add to calendar (.ics, generated in the browser) ---------- */
  ui.ics.addEventListener("click", () => {
    const s = SERVICES.find((x) => x.id === state.service);
    const d = state.date;
    const stamp = (dt, mins) => `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(Math.floor(mins / 60))}${pad(mins % 60)}00`;
    const now = new Date();
    const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Boyar's Grooming Room//Booking demo//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:demo-${Date.now()}@boyars-demo`,
      `DTSTAMP:${utc}`,
      `DTSTART:${stamp(d, state.time)}`,
      `DTEND:${stamp(d, state.time + SLOT)}`,
      `SUMMARY:Boyar's Grooming Room: ${s ? s.name : "Appointment"}`,
      "LOCATION:264 High Street\\, Waltham Cross EN8 7EA",
      "DESCRIPTION:Demo booking. Nothing was sent to the shop.",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    a.download = "boyars-booking.ics";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  /* ---------- Open / close ---------- */
  function open(opts = {}) {
    document.dispatchEvent(new CustomEvent("boyars:sheet-open"));
    state = {
      step: 1, service: null, barber: "any", assigned: null, date: null, time: null, extras: [],
      openedAt: performance.now(),
    };
    ui.form.reset();
    ["name", "tel", "email"].forEach((n) => setError(n, ""));
    const preset = opts.service && SERVICES.some((s) => s.id === opts.service) ? opts.service : null;
    if (preset) state.service = preset;
    sheet.showModal();
    document.documentElement.classList.add("sheet-open");
    go(preset ? 2 : 1);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      sheet.classList.add("is-open");
      const t = $(`[data-step-panel="${state.step}"] .step__title`, sheet);
      if (t) { t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); }
    }));
  }

  let closing = false;
  function close() {
    if (closing || !sheet.open) return;
    closing = true;
    sheet.classList.remove("is-open");
    const panel = $(".sheet__panel", sheet);
    const done = () => {
      panel.removeEventListener("transitionend", done);
      sheet.close();
      document.documentElement.classList.remove("sheet-open");
      closing = false;
      if (lastTrigger && document.contains(lastTrigger)) lastTrigger.focus({ preventScroll: true });
    };
    panel.addEventListener("transitionend", done);
    setTimeout(() => { if (closing) done(); }, 600);
  }

  ui.close.addEventListener("click", close);
  sheet.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  sheet.addEventListener("click", (e) => { if (e.target === sheet) close(); });

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-book]");
    if (!trigger) return;
    e.preventDefault();
    lastTrigger = trigger;
    open({ service: trigger.dataset.service });
  });

  // Deep link: /#book-now opens the sheet (handy for the Google profile, Instagram bio and Facebook button)
  if (location.hash === "#book-now") window.addEventListener("load", () => open());
})();
