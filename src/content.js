// Track Record prototype — content script.
// Finds tracked names on the page, puts a small mark strip after each one,
// and opens a card with the person's scored claims when the strip is clicked.

(() => {
  if (window.__trackRecordLoaded) return;
  window.__trackRecordLoaded = true;

  const OUTCOME_WORD = {
    correct: "Held up",
    incorrect: "Missed",
    partial: "Partly held up",
    open: "Still open",
  };
  const MIN_RESOLVED = 3; // below this, don't show a hit rate
  const FIRST_MENTION_ONLY = true; // design knob: mark every mention, or just the first per person
  const SKIP = "script,style,noscript,textarea,input,select,option,svg,code,pre,[data-rt]";

  let figuresById, aliasToId, matcher, scoredAt, isSample;
  let weights = RT_DEFAULT_WEIGHTS;
  let currentFig = null; // the figure whose card is open, so a live weight change can re-render it
  const marked = new Set();

  Promise.all([
    fetch(chrome.runtime.getURL("data/scored.json")).then((r) => r.json()),
    new Promise((resolve) => chrome.storage.local.get({ rtWeights: RT_DEFAULT_WEIGHTS }, resolve)),
  ])
    .then(([data, { rtWeights }]) => {
      weights = rtWeights;
      init(data);
    })
    .catch((e) => console.warn("[Track Record] Could not load data/scored.json. Run scripts/score.py.", e));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.rtWeights) return;
    weights = changes.rtWeights.newValue;
    if (currentFig) renderCard(currentFig); // reflect a weight change live if a card is open
  });

  // ---------- setup ----------

  function init(data) {
    scoredAt = data.scoredAt;
    isSample = data.sample;
    figuresById = new Map(data.figures.map((f) => [f.id, f]));
    aliasToId = new Map();
    for (const f of data.figures) {
      for (const a of new Set([f.name, ...(f.aliases || [])])) aliasToId.set(a.toLowerCase(), f.id);
    }
    // Longest alias first so "Devon Achterberg" wins over "Achterberg".
    const alts = [...aliasToId.keys()].sort((a, b) => b.length - a.length).map(escapeRe);
    matcher = new RegExp(`(?<![\\w-])(${alts.join("|")})(?![\\w-])`, "gi");

    scan(document.body);
    observe();
  }

  // ---------- finding names ----------

  function scan(root) {
    if (!root || (root.nodeType === 1 && root.closest(SKIP))) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.isContentEditable || parent.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        matcher.lastIndex = 0;
        return matcher.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const hits = [];
    while (walker.nextNode()) hits.push(walker.currentNode);
    hits.forEach(wrapTextNode);
  }

  function wrapTextNode(node) {
    const text = node.nodeValue;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    matcher.lastIndex = 0;
    while ((m = matcher.exec(text))) {
      const fig = figuresById.get(aliasToId.get(m[0].toLowerCase()));
      if (FIRST_MENTION_ONLY && marked.has(fig.id)) continue;
      marked.add(fig.id);
      frag.append(text.slice(last, m.index), makeMention(m[0], fig));
      last = m.index + m[0].length;
    }
    frag.append(text.slice(last));
    if (last > 0) node.replaceWith(frag);
  }

  // Keep up with pages that load content after the first paint.
  function observe() {
    const pending = new Set();
    let timer = null;
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n.nodeType === 1 && !n.closest("[data-rt]")) pending.add(n);
          else if (n.nodeType === 3 && n.parentElement && !n.parentElement.closest("[data-rt]")) pending.add(n.parentElement);
        }
      }
      if (pending.size && !timer) {
        timer = setTimeout(() => {
          obs.disconnect();
          for (const n of pending) if (n.isConnected) scan(n);
          pending.clear();
          timer = null;
          obs.observe(document.body, { childList: true, subtree: true });
        }, 300);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  // ---------- name trigger ----------

  function makeMention(label, fig) {
    const wrap = document.createElement("span");
    wrap.dataset.rt = fig.id;

    const name = document.createElement("span");
    name.textContent = label;
    name.style.cssText =
      "text-decoration: underline dotted; text-decoration-thickness: 1px; text-underline-offset: 3px;";

    const host = document.createElement("span");
    host.style.cssText =
      "display: inline-flex; align-items: center; height: 1em; margin-left: 0.15em; vertical-align: middle;";
    const root = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = RT_STYLES.dot;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dot";
    btn.title = `${fig.name}: ${summary(fig)}`;
    btn.setAttribute("aria-label", `Track record for ${fig.name}. ${summary(fig)}.`);
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", (e) => {
      e.preventDefault(); // the dot can sit inside a link
      e.stopPropagation();
      toggleCard(fig, btn);
    });

    root.append(style, btn);
    wrap.append(name, host);
    return wrap;
  }

  // ---------- card ----------

  let cardHost = null;
  let cardRoot = null;
  let openTrigger = null;

  function ensureCard() {
    if (cardHost) return;
    cardHost = document.createElement("div");
    cardHost.dataset.rt = "card";
    cardHost.style.cssText = "position: absolute; top: 0; left: 0; z-index: 2147483647;";
    cardRoot = cardHost.attachShadow({ mode: "open" });
    document.documentElement.append(cardHost);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && openTrigger) closeCard(true);
    });
    document.addEventListener("click", (e) => {
      if (openTrigger && !e.composedPath().includes(cardHost)) closeCard(false);
    });
    window.addEventListener("resize", () => openTrigger && closeCard(false));
  }

  function toggleCard(fig, trigger) {
    if (openTrigger === trigger) return closeCard(true);
    if (openTrigger) closeCard(false);
    ensureCard();
    renderCard(fig);
    position(trigger);
    openTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    cardRoot.querySelector(".card").focus({ preventScroll: true });
  }

  function closeCard(returnFocus) {
    if (!openTrigger) return;
    const t = openTrigger;
    openTrigger = null;
    currentFig = null;
    t.setAttribute("aria-expanded", "false");
    cardRoot.replaceChildren();
    if (returnFocus) t.focus();
  }

  function renderCard(fig) {
    currentFig = fig;
    const s = fig.score;
    const resolved = fig.claims
      .filter((c) => c.outcome !== "open")
      .sort((a, b) => b.resolves.localeCompare(a.resolves));
    const open = fig.claims
      .filter((c) => c.outcome === "open")
      .sort((a, b) => a.resolves.localeCompare(b.resolves));

    const composite = s.resolved >= MIN_RESOLVED ? rtComposite(s.axes, weights) : null;

    let headline;
    let sub = "";
    let comparison = "";
    if (s.resolved < MIN_RESOLVED) {
      headline =
        s.resolved === 0
          ? "None of these claims have resolved yet"
          : `Too early to judge: ${s.resolved} of ${fig.claims.length} claims ${s.resolved === 1 ? "has" : "have"} resolved`;
      sub = `A reliability score needs at least ${MIN_RESOLVED} resolved claims.`;
    } else if (composite !== null) {
      headline = `Reliability: ${Math.round(composite * 100)} / 100`;
      sub = `Weighted across the axes below, from ${s.resolved} resolved claims.`;
      comparison = comparisonLine(fig.id, composite);
    } else {
      headline = "No axes are configured with any weight";
      sub = "Give at least one axis below some weight to see a score.";
    }

    const legend = [
      ["correct", "Held up", s.held],
      ["partial", "Partly", s.partly],
      ["incorrect", "Missed", s.missed],
      ["open", "Still open", s.open],
    ]
      .filter(([, , n]) => n > 0)
      .map(([o, label, n]) => `<li><span class="m ${o}"></span>${n} ${label.toLowerCase()}</li>`)
      .join("");

    cardRoot.innerHTML = `
      <style>${RT_STYLES.card}</style>
      <div class="card" role="dialog" aria-label="Track record for ${esc(fig.name)}" tabindex="-1">
        <header>
          <div>
            <h2>${esc(fig.name)}</h2>
            ${fig.role ? `<p class="role">${esc(fig.role)}</p>` : ""}
          </div>
          <button class="close" type="button" aria-label="Close">&times;</button>
        </header>
        <div class="record">
          <div class="strip" aria-hidden="true">
            ${fig.claims.map((c) => `<span class="m ${c.outcome}" data-claim="${esc(c.id)}"></span>`).join("")}
          </div>
          <p class="headline">${esc(headline)}</p>
          ${sub ? `<p class="sub">${esc(sub)}</p>` : ""}
          ${comparison ? `<p class="sub compare">${esc(comparison)}</p>` : ""}
          <ul class="legend" aria-hidden="true">${legend}</ul>
        </div>
        ${axesBreakdown(s.axes)}
        ${resolved.length ? `<h3>Resolved</h3><ol>${resolved.map(claimItem).join("")}</ol>` : ""}
        ${open.length ? `<h3>Still open</h3><ol>${open.map(claimItem).join("")}</ol>` : ""}
        <footer>
          ${isSample ? "Sample data for the prototype. " : ""}Scored by hand on ${esc(fmtDay(scoredAt))}.
          <button class="weights-link" type="button">Adjust weights</button>
        </footer>
      </div>`;

    cardRoot.querySelector(".close").addEventListener("click", () => closeCard(true));
    cardRoot.querySelector(".weights-link").addEventListener("click", () => chrome.runtime.openOptionsPage());

    // Hovering a claim lifts its mark in the strip, so the strip teaches itself.
    for (const li of cardRoot.querySelectorAll("li.claim")) {
      const markEl = cardRoot.querySelector(`.strip .m[data-claim="${CSS.escape(li.dataset.claim)}"]`);
      li.addEventListener("mouseenter", () => markEl && markEl.classList.add("lit"));
      li.addEventListener("mouseleave", () => markEl && markEl.classList.remove("lit"));
    }
  }

  // Compares one figure's composite score against everyone else currently
  // tracked (with a score of their own), using the same live weights.
  function comparisonLine(figId, composite) {
    const others = [];
    for (const f of figuresById.values()) {
      if (f.id === figId || f.score.resolved < MIN_RESOLVED) continue;
      const c = rtComposite(f.score.axes, weights);
      if (c != null) others.push(c);
    }
    if (!others.length) return "";

    const avg = others.reduce((a, b) => a + b, 0) / others.length;
    const diff = Math.round(composite * 100) - Math.round(avg * 100);
    const all = [...others, composite].sort((a, b) => b - a);
    const rank = all.indexOf(composite) + 1;
    const sign = diff > 0 ? "+" : "";
    const noun = others.length === 1 ? "person" : "people";

    return `${sign}${diff} vs. the average of the other ${others.length} tracked ${noun} `
      + `(${Math.round(avg * 100)}/100) — ranks ${ordinal(rank)} of ${all.length} tracked. `
      + `Small group, so treat this as a rough guide, not a percentile.`;
  }

  function ordinal(n) {
    const suffixes = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return `${n}${suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]}`;
  }

  // Renormalizes weights over the axes that actually have a value here, so the
  // displayed contributions always add up to the headline composite score.
  function axesBreakdown(axesValues) {
    const available = RT_AXES.filter((a) => axesValues[a.id] != null);
    const totalWeight = available.reduce((sum, a) => sum + (weights[a.id] ?? 0), 0);

    const rows = RT_AXES.map((a) => {
      const v = axesValues[a.id];
      if (v == null) {
        return `<li class="axis excluded"><span class="axis-name">${esc(a.label)}</span><span class="axis-val">not enough data</span></li>`;
      }
      const w = weights[a.id] ?? 0;
      const usedPct = totalWeight > 0 ? w / totalWeight : 0;
      return `
        <li class="axis">
          <span class="axis-name">${esc(a.label)}</span>
          <span class="axis-val">${pct(v)}</span>
          <span class="axis-bar" aria-hidden="true"><span style="width:${Math.round(usedPct * 100)}%"></span></span>
          <span class="axis-weight">${Math.round(usedPct * 100)}% of score</span>
        </li>`;
    }).join("");

    return `
      <div class="axes-block">
        <h3>Why this score</h3>
        <ul class="axes">${rows}</ul>
      </div>`;
  }

  function claimItem(c) {
    const when =
      c.outcome === "open"
        ? `Said ${fmtMonth(c.made)}, resolves ${fmtMonth(c.resolves)}`
        : `Said ${fmtMonth(c.made)}, resolved ${fmtMonth(c.resolves)}`;
    const prob = typeof c.probability === "number" ? `, gave it ${pct(c.probability)}` : "";
    const src = c.source ? `. <a href="${esc(c.source)}" target="_blank" rel="noopener noreferrer">Source</a>` : "";
    return `
      <li class="claim" data-claim="${esc(c.id)}">
        <span class="m ${c.outcome}" aria-hidden="true"></span>
        <div>
          <p class="quote">${esc(c.text)}</p>
          <p class="meta"><span class="verdict ${c.outcome}">${OUTCOME_WORD[c.outcome]}.</span> ${esc(when + prob)}${src}</p>
          ${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}
        </div>
      </li>`;
  }

  function position(trigger) {
    const card = cardRoot.querySelector(".card");
    const r = trigger.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const gap = 8;

    let left = Math.min(Math.max(r.left - 12, 8), window.innerWidth - w - 8);
    let top = r.bottom + gap;
    if (top + h > window.innerHeight - 8) {
      // Flip above if it fits there; otherwise keep the whole card on screen.
      top = r.top - gap - h > 8 ? r.top - gap - h : Math.max(8, window.innerHeight - h - 8);
    }

    cardHost.style.left = `${left + window.scrollX}px`;
    cardHost.style.top = `${top + window.scrollY}px`;
  }

  // ---------- helpers ----------

  function summary(fig) {
    const s = fig.score;
    if (s.resolved < MIN_RESOLVED) return `${s.resolved} resolved, ${s.open} still open, too early to judge`;
    const composite = rtComposite(s.axes, weights);
    return composite !== null ? `reliability ${Math.round(composite * 100)} of 100` : `${s.resolved} resolved claims, no axes weighted`;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtMonth(ym) {
    const [y, m] = String(ym).split("-");
    return m ? `${MONTHS[+m - 1]} ${y}` : y;
  }
  function fmtDay(iso) {
    const [y, m, d] = String(iso).split("-");
    return d ? `${MONTHS[+m - 1]} ${+d}, ${y}` : iso;
  }
  const pct = (x) => `${Math.round(x * 100)}%`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
})();
