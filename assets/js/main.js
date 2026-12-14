/* Boyar's Grooming Room – page behaviour and motion.
   Motion: GSAP 3.15 + ScrollTrigger + SplitText, self-hosted (Standard "no charge" licence).
   Rules from Phase 4: animate transform/opacity only, play reveals once, one pinned section on
   desktop only, native scrolling on phones, respect prefers-reduced-motion, readable without JS. */
(() => {
  "use strict";
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const root = document.documentElement;
  const reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  const desktopMQ = window.matchMedia("(min-width: 800px)");

  /* ---------- Toast ---------- */
  const toastEl = $("[data-toast]");
  let toastTimer;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3600);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-soon]")) {
      e.preventDefault();
      toast("Privacy, cookies and booking terms pages come with the full site.");
    }
  });

  /* ---------- Open-now status (Europe/London) ---------- */
  const HOURS = (window.BOYARS && window.BOYARS.hours) || {
    0: [570, 1050], 1: [540, 1155], 2: [540, 1155], 3: [540, 1155], 4: [540, 1155], 5: [510, 1155], 6: [510, 1155],
  };
  const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const hhmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

  function londonNow() {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const get = (t) => (parts.find((p) => p.type === t) || {}).value;
    return { dow: DOW[get("weekday")], mins: Number(get("hour")) * 60 + Number(get("minute")) };
  }

  function updateStatus() {
    const { dow, mins } = londonNow();
    if (dow === undefined || Number.isNaN(mins)) return;
    const [open, close] = HOURS[dow];
    let isOpen = false, header, card;
    if (mins >= open && mins < close) {
      isOpen = true;
      header = `Open now · until ${hhmm(close)}`;
      card = `Open until ${hhmm(close)}`;
    } else if (mins < open) {
      header = `Closed · opens ${hhmm(open)}`;
      card = `Opens at ${hhmm(open)}`;
    } else {
      const next = (dow + 1) % 7;
      header = `Closed · opens ${hhmm(HOURS[next][0])} tomorrow`;
      card = `Closed · ${DAY_NAMES[next]} from ${hhmm(HOURS[next][0])}`;
    }
    const status = $("[data-status]");
    if (status) {
      $("[data-status-text]", status).textContent = header;
      status.classList.toggle("is-open", isOpen);
      status.hidden = false;
    }
    const label = $("[data-today-label]");
    const hours = $("[data-today-hours]");
    if (label && hours) { label.textContent = "Today"; hours.textContent = card; }
    $$("[data-hours] tr").forEach((tr) => {
      tr.classList.toggle("is-today", (tr.dataset.days || "").split(",").map(Number).includes(dow));
    });
  }
  updateStatus();
  setInterval(updateStatus, 60 * 1000);

  /* ---------- Header: solid after scrolling ---------- */
  const header = $("[data-header]");
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      header.classList.toggle("is-solid", window.scrollY > 24);
      ticking = false;
    });
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- Phones: Book/Call bar appears once the hero buttons are off screen ---------- */
  const actionbar = $("[data-actionbar]");
  const heroCtas = $(".hero__ctas");
  if (actionbar && heroCtas && "IntersectionObserver" in window) {
    new IntersectionObserver(([en]) => {
      actionbar.classList.toggle("is-shown", !en.isIntersecting && en.boundingClientRect.top < 0);
    }).observe(heroCtas);
  } else if (actionbar) {
    actionbar.classList.add("is-shown");
  }

  /* ---------- Mobile menu ---------- */
  const menu = $("[data-menu]");
  const menuBtn = $("[data-menu-toggle]");
  function setMenu(open) {
    menu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    root.classList.toggle("menu-open", open);
    header.classList.toggle("is-solid", open || window.scrollY > 24);
    if (open) { const first = $("a", menu); if (first) first.focus(); }
  }
  menuBtn.addEventListener("click", () => setMenu(menu.hidden));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); menuBtn.focus(); } });
  document.addEventListener("boyars:sheet-open", () => { if (!menu.hidden) setMenu(false); });

  /* ---------- Map: loads only on request (no Google cookies before that) ---------- */
  const mapBtn = $("[data-map-load]");
  if (mapBtn) {
    mapBtn.addEventListener("click", () => {
      const holder = $("[data-map]");
      const iframe = document.createElement("iframe");
      iframe.title = "Map: Boyar's Grooming Room, 264 High Street, Waltham Cross";
      iframe.loading = "lazy";
      iframe.referrerPolicy = "no-referrer-when-downgrade";
      iframe.src = "https://www.google.com/maps?q=" + encodeURIComponent("Boyar's Grooming Room, 264 High St, Waltham Cross EN8 7EA") + "&output=embed";
      holder.replaceChildren(iframe);
      iframe.focus();
    });
  }

  /* ---------- Motion clips (Higgsfield, made from real photos) ----------
     Any element with data-video-src gets a muted loop on desktop once it nears the viewport.
     Phones keep the still unless data-video-mobile-src is set (small file only).
     Every clip gets a visible pause button (WCAG 2.2.2). Clips pause when off screen. */
  const saveData = navigator.connection && navigator.connection.saveData;
  function setupClip(host) {
    const src = desktopMQ.matches ? host.dataset.videoSrc : host.dataset.videoMobileSrc;
    if (!src || reduceMQ.matches || saveData) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      io.disconnect();
      const img = $("img", host);
      const v = document.createElement("video");
      v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.preload = "auto";
      v.setAttribute("aria-hidden", "true");
      if (img && img.currentSrc) v.poster = img.currentSrc;
      v.style.opacity = "0";
      v.style.transition = "opacity .8s ease";
      v.src = src;
      (host.querySelector("picture") || host).insertAdjacentElement("afterend", v);
      v.addEventListener("playing", () => { v.style.opacity = "1"; }, { once: true });
      v.play().catch(() => {});

      let toggle = host.matches("[data-hero-media]") ? $("[data-media-toggle]") : null;
      if (!toggle) {
        toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "media-toggle";
        toggle.innerHTML = '<span class="media-toggle__icon" aria-hidden="true"></span><span class="media-toggle__text">Pause video</span>';
        toggle.classList.add("media-toggle--inset");
        host.appendChild(toggle);
      }
      toggle.hidden = false;
      let userPaused = false;
      toggle.addEventListener("click", () => {
        userPaused = !v.paused ? true : false;
        if (userPaused) v.pause(); else v.play().catch(() => {});
        toggle.setAttribute("aria-pressed", String(userPaused));
        $(".media-toggle__text", toggle).textContent = userPaused ? "Play video" : "Pause video";
      });
      new IntersectionObserver(([en]) => {
        if (userPaused) return;
        if (en.isIntersecting) v.play().catch(() => {}); else v.pause();
      }).observe(host);
    }, { rootMargin: "200px 0px" });
    io.observe(host);
  }
  $$("[data-video-src]").forEach(setupClip);

  /* ---------- Work strip: load every photo before it can be swiped in ----------
     Native lazy loading ignores images hidden sideways inside a scroller, so on phones the
     last cards stayed empty until swiped to. Switch them to eager as the strip approaches. */
  const workStrip = $("[data-work]");
  if (workStrip && "IntersectionObserver" in window) {
    const wio = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      wio.disconnect();
      $$("img[loading='lazy']", workStrip).forEach((img) => { img.loading = "eager"; });
    }, { rootMargin: "800px 0px" });
    wio.observe(workStrip);
  }

  /* ---------- GSAP motion ---------- */
  const { gsap, ScrollTrigger, SplitText } = window;
  if (!gsap || !ScrollTrigger || !SplitText) { root.classList.remove("motion"); return; }
  window.__boyarsMotion = true;
  gsap.registerPlugin(ScrollTrigger, SplitText);

  const mm = gsap.matchMedia();
  mm.add(
    {
      isDesktop: "(min-width: 800px)",
      isMobile: "(max-width: 799px)",
      // Must match the ritual's desktop media query in site.css
      canPin: "(min-width: 800px) and (min-height: 600px)",
      reduceMotion: "(prefers-reduced-motion: reduce)",
    },
    (context) => {
      const { isDesktop, canPin, reduceMotion } = context.conditions;
      if (reduceMotion) { root.classList.remove("motion"); return; }
      root.classList.add("motion");

      /* 1. The Ritual: pinned and scrubbed on desktop-sized screens that are tall enough.
            Created first so every later trigger accounts for the pin's extra scroll distance. */
      const ritual = $("[data-ritual]");
      const frames = $$("[data-frame]", ritual);
      const steps = $$("[data-step]", ritual);
      if (canPin) {
        ritual.classList.add("is-pinned");
        const n = steps.length;
        const setActive = (i) => steps.forEach((s, k) => s.classList.toggle("is-active", k === i));
        setActive(0);
        gsap.set(frames, { autoAlpha: 0 });
        gsap.set(frames[0], { autoAlpha: 1 });

        /* The active step follows the (smoothed) timeline, not raw scroll, so the label
           changes at the midpoint of each photo crossfade. */
        let current = 0;
        const tl = gsap.timeline({
          defaults: { ease: "power2.inOut" },
          onUpdate: () => {
            const i = Math.max(0, Math.min(n - 1, Math.floor(tl.time() + 0.25)));
            if (i !== current) { current = i; setActive(i); }
          },
          scrollTrigger: {
            trigger: ritual,
            start: "top top",
            end: () => "+=" + Math.round(window.innerHeight * 3.2),
            pin: true,
            scrub: 0.6,
            /* Directional, without inertia: a flick of the wheel moves on to the next step instead
               of projecting the scroll speed forward and landing on the last step. */
            snap: { snapTo: "labelsDirectional", inertia: false, duration: { min: 0.2, max: 0.6 }, delay: 0.12, ease: "power1.inOut" },
            invalidateOnRefresh: true,
          },
        });
        tl.addLabel("s0", 0);
        tl.fromTo("[data-ritual-bar]", { scaleY: 1 / n }, { scaleY: 1, ease: "none", duration: n - 1 }, 0);
        for (let i = 1; i < n; i++) {
          tl.to(frames[i - 1], { autoAlpha: 0, scale: 1.03, duration: 0.5 }, i - 0.5)
            .fromTo(frames[i], { autoAlpha: 0, scale: 1.08 }, { autoAlpha: 1, scale: 1, duration: 0.5 }, i - 0.5)
            .addLabel("s" + i, i);
        }
        context.add(() => () => {
          ritual.classList.remove("is-pinned");
          steps.forEach((s) => s.classList.remove("is-active"));
        });
      } else {
        ScrollTrigger.batch([...steps, ...frames.filter((f) => f.matches(".ritual__frame--photo"))], {
          start: "top 90%",
          once: true,
          onEnter: (batch) => gsap.fromTo(batch, { y: 24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: "power3.out", stagger: 0.08 }),
        });
      }

      /* 2. Hero: line-by-line title, staggered details, image settles; gentle parallax on scroll. */
      const heroTitle = $("[data-hero-title]");
      SplitText.create(heroTitle, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit(self) {
          gsap.set(heroTitle, { visibility: "visible" });
          return gsap.from(self.lines, { yPercent: 112, duration: 1.25, ease: "power4.out", stagger: 0.12, delay: 0.1 });
        },
      });
      gsap.fromTo("[data-hero-fade]", { y: 18, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1, ease: "power3.out", stagger: 0.09, delay: 0.5 });
      gsap.fromTo(".hero__media", { scale: 1.08 }, { scale: 1, duration: 2.6, ease: "power2.out" });
      gsap.to(".hero__media", {
        yPercent: isDesktop ? 12 : 6, ease: "none",
        scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true },
      });
      gsap.to(".hero__content", {
        yPercent: -6, autoAlpha: 0.4, ease: "none",
        scrollTrigger: { trigger: ".hero", start: "center center", end: "bottom top", scrub: true },
      });

      /* 3. Section headings: masked line reveals, once. */
      $$("[data-split]").forEach((el) => {
        SplitText.create(el, {
          type: "lines",
          mask: "lines",
          autoSplit: true,
          onSplit(self) {
            gsap.set(el, { visibility: "visible" });
            return gsap.from(self.lines, {
              yPercent: 112, duration: 1.05, ease: "power4.out", stagger: 0.09,
              scrollTrigger: { trigger: el, start: "top 88%", once: true },
            });
          },
        });
      });

      /* 4. Copy and cards: soft rise, batched so rows stagger together. */
      ScrollTrigger.batch("[data-fade]", {
        start: "top 90%",
        once: true,
        onEnter: (batch) => gsap.fromTo(batch, { y: 24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, ease: "power3.out", stagger: 0.08, overwrite: true }),
      });

      /* 5. Image reveals: the frame opens and the photo settles, once. */
      $$('[data-reveal="clip"]').forEach((fig) => {
        const pic = $("picture", fig);
        const img = $("img", fig);
        gsap.timeline({ scrollTrigger: { trigger: fig, start: "top 86%", once: true } })
          .fromTo(pic, { clipPath: "inset(12% 10% 12% 10%)", autoAlpha: 0 }, { clipPath: "inset(0% 0% 0% 0%)", autoAlpha: 1, duration: 1.3, ease: "power3.inOut" })
          .fromTo(img, { scale: 1.18 }, { scale: 1, duration: 1.7, ease: "power3.out" }, 0);
      });

      /* 6. Work strip: drifts sideways as you scroll past (desktop). Phones swipe natively. */
      if (isDesktop) {
        const vp = $("[data-work-viewport]");
        const track = $("[data-work-track]");
        vp.classList.add("is-drifting");
        const distance = () => {
          const cs = getComputedStyle(vp);
          const visible = vp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          return Math.max(0, track.scrollWidth - visible);
        };
        gsap.fromTo(track, { x: 0 }, {
          x: () => -distance(), ease: "none",
          scrollTrigger: { trigger: "[data-work]", start: "top 75%", end: "bottom 25%", scrub: 0.8, invalidateOnRefresh: true },
        });
        context.add(() => () => vp.classList.remove("is-drifting"));
      }

      /* 7. Kids photo: a little depth on desktop. (Not the story photo: its clip sits on top
            of the still, and moving only the still made a seam at the edge of the video.) */
      if (isDesktop) {
        $$(".kids__figure picture").forEach((pic) => {
          gsap.fromTo(pic, { yPercent: 4 }, {
            yPercent: -4, ease: "none",
            scrollTrigger: { trigger: pic, start: "top bottom", end: "bottom top", scrub: true },
          });
        });
      }
    }
  );

  // Fonts can change line lengths; recalculate trigger positions once they're in.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
  window.addEventListener("load", () => ScrollTrigger.refresh());
})();
