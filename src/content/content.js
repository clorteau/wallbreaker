// Wallbreaker content script.
// Works on what the page has already delivered to the browser: it hides paywall
// overlays and backdrops, unlocks scrolling, removes blur and height truncation,
// and reveals article text that was hidden with CSS. It cannot recover text the
// server never sent.

(() => {
  if (window.__wallbreaker) return;
  window.__wallbreaker = true;

  // Firefox and Safari expose `browser` (promise-based); Chrome exposes `chrome`.
  const api = globalThis.browser ?? globalThis.chrome;

  const DEFAULTS = { enabled: true, unlockCopy: false, disabledSites: [] };
  const ATTR = "data-wallbreaker";
  const ATTR_HIDDEN_SEL = `[${ATTR}^="hidden"]`;

  // Words that paywall prompts use, in a few languages.
  const PAYWALL_RE = new RegExp(
    [
      "subscri(be|ption|ber)",
      "sign (in|up) to (continue|read|keep)",
      "log ?in to (continue|read|keep)",
      "create an? (free )?account",
      "register (for free )?to (continue|read)",
      "already an? (subscriber|member)",
      "free articles?",
      "article limit",
      "you('ve| have) (reached|read|used)",
      "unlock (this|the full|unlimited)",
      "paywall",
      "abonn(é|e|ez|ement|ieren|ent)",
      "\\babo\\b",
      "suscr(i|í)b",
      "suscripci",
      "assin(e|atura)",
      "abbona",
      "premium (content|article|access)",
      "continue reading",
    ].join("|"),
    "i"
  );
  // Names for overlays (broad) and for in-page containers (strict, so that
  // ordinary newsletter boxes are left alone).
  const NAME_RE = /paywall|pay-wall|regwall|reg-wall|metered|piano|tp-modal|tp-backdrop|subscri|poool|zephr|premium-?(wall|gate|overlay)|offer-?wall/i;
  const STRICT_NAME_RE = /paywall|pay-wall|regwall|reg-wall|metered|tp-modal|tp-backdrop|poool|zephr|premium-?(wall|gate|overlay)|offer-?wall/i;
  const FADE_RE = /fade|gradient|truncat|teaser|paywall|overlay/i;
  const LOCK_CLASS_RE = /(^|[-_ ])(no-?scroll|scroll-?lock(ed)?|modal-open|overflow-hidden|noscroll|tp-modal-open|paywall[\w-]*|has-paywall|locked)($|[-_ ])/i;
  const COOKIE_RE = /cookie|consent|gdpr|privacy settings/i;
  const ARTICLE_SEL = [
    "article",
    "[itemprop='articleBody']",
    "[class*='article-body']",
    "[class*='articleBody']",
    "[class*='article__body']",
    "[class*='story-body']",
    "[class*='post-content']",
    "[class*='entry-content']",
    "main",
  ].join(",");

  // Known widgets, hidden before they can paint.
  const EARLY_CSS = `
    .tp-modal, .tp-backdrop, .tp-iframe-wrapper.tp-active,
    iframe[src*="tinypass.com"], iframe[src*="piano.io"],
    #poool-widget, .poool-widget, [id^="poool-"],
    .pelcro-modal, #pelcro-app,
    [class*="regwall-overlay"], [class*="paywall-overlay"], [class*="paywall-modal"],
    [id*="paywall-overlay"], [id*="paywall-modal"] {
      display: none !important;
    }
    html.tp-modal-open, body.tp-modal-open { overflow: auto !important; }
  `;
  const COPY_CSS = `
    * { -webkit-user-select: text !important; user-select: text !important; }
  `;

  let settings = DEFAULTS;
  let hiddenCount = 0;
  let observer = null;
  let pendingRoots = new Set();
  let sweepTimer = null;
  let foundPaywall = false;
  const seen = new WeakSet();
  const backdrops = new Set();

  // Set an !important style only when it differs, so our own writes do not
  // wake the MutationObserver in a loop.
  function setImp(el, prop, val) {
    if (el.style.getPropertyValue(prop) === val && el.style.getPropertyPriority(prop) === "important") return;
    el.style.setProperty(prop, val, "important");
  }

  const siteKey = (h) => h.replace(/^www\./, "");
  const siteDisabled = (list) => {
    const host = siteKey(location.hostname);
    return list.some((s) => host === s || host.endsWith("." + s));
  };

  function addStyle(css, id) {
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function hide(el, reason) {
    if (el.getAttribute(ATTR)) return;
    el.setAttribute(ATTR, "hidden:" + reason);
    setImp(el, "display", "none");
    hiddenCount++;
    foundPaywall = true;
  }

  function reveal(el, reason) {
    const s = getComputedStyle(el);
    let changed = false;
    if (s.display === "none") { setImp(el, "display", "block"); changed = true; }
    if (s.visibility === "hidden") { setImp(el, "visibility", "visible"); changed = true; }
    if (parseFloat(s.opacity) < 0.5) { setImp(el, "opacity", "1"); changed = true; }
    if (s.filter && s.filter.includes("blur")) { setImp(el, "filter", "none"); changed = true; }
    if (s.maxHeight !== "none" && (s.overflow === "hidden" || s.overflowY === "hidden" || s.overflow === "clip")) {
      setImp(el, "max-height", "none");
      setImp(el, "overflow", "visible");
      changed = true;
    }
    const mask = s.webkitMaskImage || s.maskImage;
    if (mask && mask !== "none") {
      setImp(el, "-webkit-mask-image", "none");
      setImp(el, "mask-image", "none");
      changed = true;
    }
    if (changed && !el.getAttribute(ATTR)) {
      el.setAttribute(ATTR, "revealed:" + reason);
      hiddenCount++;
    }
    return changed;
  }

  const textOf = (el) => (el.innerText || el.textContent || "").trim();
  const paragraphText = (el) => {
    let n = 0;
    for (const p of el.querySelectorAll("p")) n += (p.textContent || "").length;
    return n;
  };
  const nameOf = (el) =>
    (typeof el.className === "string" ? el.className : "") + " " + (el.id || "");

  // Does this fixed/sticky/absolute element look like a paywall prompt or backdrop?
  function judgeOverlay(el, s) {
    const pos = s.position;
    if (pos !== "fixed" && pos !== "sticky" && pos !== "absolute") return null;
    if (s.display === "none" || s.visibility === "hidden") return null;

    const r = el.getBoundingClientRect();
    if (r.width < 50 || r.height < 30) return null;
    const vw = innerWidth, vh = innerHeight;
    const visW = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const visH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const coverage = (visW * visH) / (vw * vh);
    const bottomBar = pos !== "absolute" && r.bottom >= vh - 8 && visW >= vw * 0.6 && visH >= 80;
    const z = parseInt(s.zIndex, 10) || 0;

    // Never touch something that holds the article itself.
    if (paragraphText(el) > 1500) return null;

    const text = textOf(el).slice(0, 3000);
    const named = NAME_RE.test(nameOf(el));
    const wordy = PAYWALL_RE.test(text);
    if (COOKIE_RE.test(text) && !named) return null;

    if (pos !== "absolute" && (coverage >= 0.2 || bottomBar) && (wordy || named)) return "prompt";
    if (pos === "absolute" && coverage >= 0.3 && z >= 10 && (wordy || named)) return "prompt";

    // A full-screen, wordless, semi-transparent layer: a backdrop.
    if (pos === "fixed" && coverage >= 0.8 && text.length < 20 && z > 0 &&
        !el.querySelector("img, video, canvas, iframe, svg")) {
      const bg = s.backgroundColor;
      const translucent = /rgba\(.+,\s*(0?\.\d+)\)/.test(bg) || parseFloat(s.opacity) < 1 ||
        (s.backdropFilter && s.backdropFilter !== "none");
      if (translucent) return "backdrop";
    }

    // A wordless gradient laid over the end of the article.
    if (text.length < 20 && FADE_RE.test(nameOf(el)) && s.backgroundImage.includes("gradient") &&
        el.closest(ARTICLE_SEL)) return "fade";

    return null;
  }

  function sweepElement(el) {
    if (seen.has(el) || el.getAttribute(ATTR)) return;
    seen.add(el);
    const s = getComputedStyle(el);

    const verdict = judgeOverlay(el, s);
    if (verdict === "backdrop") { backdrops.add(el); return; }
    if (verdict) { hide(el, verdict); return; }

    // Containers named like paywalls: keep and reveal them if they hold the
    // article, otherwise hide them if they read like a prompt.
    if (STRICT_NAME_RE.test(nameOf(el))) {
      if (paragraphText(el) > 400) {
        reveal(el, "named-content");
      } else if (PAYWALL_RE.test(textOf(el).slice(0, 2000)) && !el.closest(ATTR_HIDDEN_SEL)) {
        hide(el, "named-prompt");
      }
      return;
    }

    // Blurred or masked text anywhere.
    if ((s.filter.includes("blur") || ((s.webkitMaskImage || s.maskImage || "none") !== "none")) &&
        textOf(el).length > 100) {
      reveal(el, "blur");
    }
  }

  // Article containers: undo truncation and show paragraphs hidden by CSS.
  function sweepArticles() {
    for (const art of document.querySelectorAll(ARTICLE_SEL)) {
      if (paragraphText(art) < 200) continue;
      reveal(art, "truncated");
      for (const child of art.querySelectorAll("div, section, p")) {
        if (child.getAttribute(ATTR)) continue;
        const s = getComputedStyle(child);
        const truncated = s.maxHeight !== "none" && (s.overflow === "hidden" || s.overflowY === "hidden") &&
          child.scrollHeight > child.clientHeight + 40;
        const hiddenP = child.tagName === "P" && (s.display === "none" || s.visibility === "hidden") &&
          (child.textContent || "").trim().length > 40;
        if (truncated || hiddenP) reveal(child, truncated ? "truncated" : "hidden-paragraph");
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Restore from embedded data.
  // Some sites (Next.js, urql/Apollo caches, JSON-LD) ship the whole article as
  // JSON in the page but draw only the first paragraphs. Find the paragraph
  // list that contains the last visible paragraph and append what follows it.
  // Nothing is fetched: only data already in the page is used.
  // ---------------------------------------------------------------------------
  const INLINE_TAGS = new Set(["A", "EM", "I", "STRONG", "B", "SPAN", "BR", "SUP", "SUB", "CODE", "MARK", "S", "U"]);
  let restoreAttempts = 0;   // successful insertions (the page may wipe them)
  let restoredNodes = [];
  let lastScanKey = "";      // skip rescanning when nothing relevant changed

  const norm = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();

  // Inline HTML or plain text → plain text, without running anything.
  const htmlToText = (s) =>
    s.includes("<") || s.includes("&")
      ? new DOMParser().parseFromString(s, "text/html").body.textContent || ""
      : s;

  const isProse = (s) => {
    if (typeof s !== "string" || s.length < 40 || s.length > 50000) return false;
    if (/^\s*[\[{]/.test(s) || /^https?:\/\//.test(s)) return false;
    const t = htmlToText(s);
    if (t.length < 30 || (t.match(/ /g) || []).length < 5) return false;
    return t.replace(/[^\p{L} ]/gu, "").length / t.length > 0.6;
  };

  // Parse JSON-in-strings lazily so nested caches (urqlState.*.data) are walked too.
  function maybeJson(v) {
    if (typeof v !== "string" || v.length < 100 || !/^\s*[\[{]/.test(v)) return null;
    try { return JSON.parse(v); } catch (_) { return null; }
  }

  // All prose strings inside a value, in document order.
  function proseIn(v, out = [], depth = 0) {
    if (depth > 12) return out;
    const parsed = maybeJson(v);
    if (parsed) return proseIn(parsed, out, depth + 1);
    if (typeof v === "string") { if (isProse(v)) out.push(v); }
    else if (Array.isArray(v)) for (const x of v) proseIn(x, out, depth + 1);
    else if (v && typeof v === "object") for (const x of Object.values(v)) proseIn(x, out, depth + 1);
    return out;
  }

  // Find the string matching `anchor` and return the chain of arrays above it.
  function findAnchor(v, anchor, chain = [], depth = 0) {
    if (depth > 40) return null;
    const parsed = maybeJson(v);
    if (parsed) return findAnchor(parsed, anchor, chain, depth + 1);
    if (typeof v === "string") {
      if (!isProse(v)) return null;
      const t = norm(htmlToText(v));
      return t.startsWith(anchor) || anchor.startsWith(t.slice(0, 60)) ? chain : null;
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const hit = findAnchor(v[i], anchor, [...chain, { arr: v, i }], depth + 1);
        if (hit) return hit;
      }
    } else if (v && typeof v === "object") {
      for (const x of Object.values(v)) {
        const hit = findAnchor(x, anchor, chain, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  // Copy only harmless inline markup into new nodes; drop everything else.
  function sanitizedInto(target, html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const copy = (src, dst) => {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) dst.appendChild(document.createTextNode(n.textContent));
        else if (n.nodeType === 1 && INLINE_TAGS.has(n.tagName)) {
          const el = document.createElement(n.tagName.toLowerCase());
          if (n.tagName === "A") {
            const href = n.getAttribute("href") || "";
            if (/^https?:\/\//i.test(href)) { el.href = href; el.rel = "noopener noreferrer"; }
          }
          copy(n, el);
          dst.appendChild(el);
        } else if (n.nodeType === 1) copy(n, dst);
      }
    };
    copy(doc.body, target);
  }

  function embeddedSources() {
    const out = [];
    for (const s of document.querySelectorAll(
      "script#__NEXT_DATA__, script[type='application/json'], script[type='application/ld+json']"
    )) {
      try { out.push(JSON.parse(s.textContent)); } catch (_) {}
    }
    return out;
  }

  function restoreFromEmbeddedData() {
    // Already restored and still on the page: nothing to do.
    if (restoredNodes.length && restoredNodes.every((n) => n.isConnected)) return;
    if (restoreAttempts >= 5) return;

    const art = [...document.querySelectorAll(ARTICLE_SEL)]
      .sort((a, b) => paragraphText(b) - paragraphText(a))[0];
    if (!art) return;
    const visible = [...art.querySelectorAll("p")].filter(
      (p) => p.offsetParent && p.getAttribute(ATTR) !== "restored" && (p.textContent || "").trim().length > 40
    );
    if (!visible.length) return;

    const sources = embeddedSources();
    if (!sources.length) return;
    const key = `${document.querySelectorAll("script").length}:${visible.length}:${norm(visible.at(-1).textContent).slice(0, 40)}`;
    if (key === lastScanKey && !restoredNodes.length) return;
    lastScanKey = key;

    // Try the last visible paragraphs first, newest backwards.
    for (const anchorP of visible.slice(-4).reverse()) {
      const anchor = norm(anchorP.textContent).slice(0, 80);
      for (const src of sources) {
        const chain = findAnchor(src, anchor);
        if (!chain) continue;
        // Use the nearest enclosing array whose remaining items carry real text.
        for (let k = chain.length - 1; k >= 0; k--) {
          const { arr, i } = chain[k];
          // Skip non-article blocks the data marks by type (related links, promos…).
          const isAside = (x) => x && typeof x === "object" &&
            /related|recirc|promo|newsletter|advert|sponsor|^ad|ad$/i.test(String(x.__typename || x.type || ""));
          const rest = arr.slice(i + 1).filter((x) => !isAside(x)).flatMap((x) => proseIn(x));
          const restText = rest.map(htmlToText);
          const total = restText.reduce((n, t) => n + t.length, 0);
          if (total < 300) continue;

          // Skip anything already on the page (the site may show some of it).
          const onPage = new Set([...art.querySelectorAll("p")]
            .filter((p) => p.getAttribute(ATTR) !== "restored")
            .map((p) => norm(p.textContent).slice(0, 80)));
          let after = anchorP;
          restoredNodes.forEach((n) => n.remove());
          restoredNodes = [];
          rest.forEach((html, idx) => {
            if (onPage.has(norm(restText[idx]).slice(0, 80))) return;
            const p = document.createElement("p");
            p.className = anchorP.className;
            p.setAttribute(ATTR, "restored");
            sanitizedInto(p, html);
            after.after(p);
            after = p;
            restoredNodes.push(p);
          });
          if (restoredNodes.length) {
            restoreAttempts++;
            hiddenCount += restoredNodes.length;
            foundPaywall = true;
          }
          return;
        }
      }
    }
  }

  // Undo the usual scroll locks.
  function unlockScroll() {
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      for (const cls of [...el.classList]) {
        if (LOCK_CLASS_RE.test(cls)) el.classList.remove(cls);
      }
      const s = getComputedStyle(el);
      const tall = document.documentElement.scrollHeight > innerHeight + 50;
      if (tall && (s.overflow === "hidden" || s.overflowY === "hidden" || s.overflowY === "clip")) {
        setImp(el, "overflow", "auto");
        setImp(el, "overflow-y", "auto");
      }
      if (foundPaywall && s.position === "fixed" && el === document.body) {
        const top = parseInt(s.top, 10) || 0;
        setImp(el, "position", "static");
        if (top < 0) scrollTo(0, -top);
      }
      if (foundPaywall && el === document.body && s.height === `${innerHeight}px`) {
        setImp(el, "height", "auto");
      }
    }
  }

  function sweep() {
    sweepTimer = null;
    if (!document.body) return;
    const roots = pendingRoots.size ? [...pendingRoots] : [document.body];
    pendingRoots = new Set();
    const before = hiddenCount;

    for (const root of roots) {
      if (!root.isConnected || root.nodeType !== 1) continue;
      sweepElement(root);
      for (const el of root.querySelectorAll("*")) sweepElement(el);
    }
    // Only take away backdrops once a paywall was seen, so ordinary
    // full-screen layers are left alone.
    if (foundPaywall) {
      for (const b of backdrops) if (b.isConnected) hide(b, "backdrop");
      backdrops.clear();
    }
    sweepArticles();
    restoreFromEmbeddedData();
    unlockScroll();

    if (hiddenCount !== before) {
      api.runtime.sendMessage({ type: "removed-count", count: hiddenCount }).catch(() => {});
    }
  }

  function schedule(root) {
    if (root) pendingRoots.add(root);
    if (!sweepTimer) sweepTimer = setTimeout(sweep, 250);
  }

  function start() {
    addStyle(EARLY_CSS, "wallbreaker-early");
    if (settings.unlockCopy) {
      addStyle(COPY_CSS, "wallbreaker-copy");
      for (const ev of ["copy", "cut", "contextmenu", "selectstart", "dragstart"]) {
        window.addEventListener(ev, (e) => e.stopImmediatePropagation(), true);
      }
    }

    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "attributes") {
          const t = m.target;
          if (t === document.body || t === document.documentElement) { schedule(); continue; }
          if (t.nodeType === 1 && !t.getAttribute(ATTR)) { seen.delete(t); schedule(t); }
        } else {
          for (const n of m.addedNodes) if (n.nodeType === 1) schedule(n);
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    const full = () => { pendingRoots = new Set(); schedule(); };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", full, { once: true });
    } else {
      full();
    }
    window.addEventListener("load", full, { once: true });
    // Paywalls often arrive a few seconds late.
    for (const ms of [1500, 4000, 8000]) setTimeout(full, ms);
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "stats") {
      sendResponse({ count: hiddenCount, active: !!observer });
    } else if (msg?.type === "clear-storage") {
      try { localStorage.clear(); } catch (_) {}
      try { sessionStorage.clear(); } catch (_) {}
      sendResponse({ ok: true });
    }
  });

  api.storage.local.get(DEFAULTS).then((s) => {
    settings = { ...DEFAULTS, ...s };
    if (!settings.enabled || siteDisabled(settings.disabledSites)) return;
    start();
  });
})();
