// Track Record — content script.
// Highlight a name, click the little "Track record" button that appears (or use
// the right-click menu), and a card opens with the person's profile from the
// bundled collection: a five-step reliability rating, tendencies, changes of
// mind, and quotes that link back to where they said them. Anyone with their
// own API key can generate a profile for a name that isn't in the collection.

(() => {
  if (window.__trackRecordLoaded) return;
  window.__trackRecordLoaded = true;

  const RATING = {
    "highly-reliable": { label: "Highly reliable", step: 1 },
    "somewhat-reliable": { label: "Somewhat reliable", step: 2 },
    uncertain: { label: "Uncertain", step: 3 },
    "somewhat-unreliable": { label: "Somewhat unreliable", step: 4 },
    "highly-unreliable": { label: "Highly unreliable", step: 5 },
  };
  RATING.reliable = RATING["somewhat-reliable"]; // ids from before the rename
  RATING.unreliable = RATING["somewhat-unreliable"];
  const OUTCOME_WORD = { correct: "Held up", incorrect: "Missed", partial: "Partly held up", open: "Still open" };
  const MAX_NAME_CHARS = 60;
  const MAX_NAME_WORDS = 5;
  const CLAIMS_SHOWN = 4; // more than this fold behind "Show N more"
  const MIN_RESOLVED = 3; // fewer resolved claims than this, with no scored record, is thin evidence
  // What each label requires; the full rule is on the methodology page.
  const RATING_MEANS = {
    1: "Means: sustained top results in an independently scored record.",
    2: "Means: mostly sound on the available evidence, without a sustained top scored record.",
    3: "Means: too little checkable evidence to say, or a genuinely mixed record.",
    4: "Means: a repeated pattern of confident claims that didn't hold up.",
    5: "Means: most of a large, independently kept record is false, or clear errors go uncorrected.",
  };

  // ---------- selection → button ----------

  let pillHost = null;
  let pending = null; // { name, rect, context } for the current selection

  document.addEventListener("mouseup", (e) => {
    if (e.composedPath().some((n) => n === pillHost || n === cardHost)) return;
    setTimeout(() => {
      const sel = readSelection();
      if (sel) showPill(sel);
      else hidePill();
    }, 0); // let the selection settle after a click
  });
  document.addEventListener("selectionchange", () => {
    if (pillHost && !readSelection()) hidePill();
  });
  window.addEventListener("scroll", hidePill, { passive: true });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== "rt-open-selection") return;
    const sel = readSelection(true);
    if (sel) openFor(sel);
  });

  // Returns the selection if it plausibly names a person. From the context
  // menu we trust the user and only cap the length.
  function readSelection(lenient = false) {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return null;
    const name = s.toString().replace(/\s+/g, " ").trim().replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, "").replace(/['’]s$/, "");
    if (!name || name.length > MAX_NAME_CHARS) return null;
    const words = name.split(" ");
    if (!lenient && (words.length > MAX_NAME_WORDS || !/^\p{Lu}/u.test(name) || !/^[\p{L}\s.'’-]+$/u.test(name)))
      return null;
    const range = s.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return { name, rect, context: pageContext(range) };
  }

  // The paragraph around the name, so Claude can tell which "John Smith" this is.
  function pageContext(range) {
    let el = range.commonAncestorContainer;
    if (el.nodeType !== 1) el = el.parentElement;
    const block = el?.closest("p,li,blockquote,article,section,div,td") || el;
    const text = (block?.innerText || "").replace(/\s+/g, " ").trim();
    return { title: document.title, url: location.href, snippet: text.slice(0, 700) };
  }

  function showPill(sel) {
    pending = sel;
    if (!pillHost) {
      pillHost = document.createElement("div");
      pillHost.dataset.rt = "pill";
      pillHost.style.cssText = "position: absolute; z-index: 2147483647;";
      const root = pillHost.attachShadow({ mode: "open" });
      root.innerHTML = `<style>${RT_STYLES.pill}</style><button class="pill" type="button">Track record</button>`;
      root.querySelector("button").addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection
      root.querySelector("button").addEventListener("click", () => pending && openFor(pending));
    }
    document.documentElement.append(pillHost);
    const left = Math.min(sel.rect.right + 6, window.innerWidth - 120);
    const top = sel.rect.top > 40 ? sel.rect.top - 34 : sel.rect.bottom + 6;
    pillHost.style.left = `${left + window.scrollX}px`;
    pillHost.style.top = `${top + window.scrollY}px`;
  }

  function hidePill() {
    pillHost?.remove();
    pending = null;
  }

  // ---------- card shell ----------

  let cardHost = null;
  let cardRoot = null;
  let port = null;
  let current = null; // { name, rect, context }
  const LOOKUP_TIMEOUT_MS = 5000; // the collection ships with the extension, so a lookup is near-instant
  let lookupTimer = null;
  let etaTimer = null;
  let chatPort = null;

  function ensureCard() {
    if (cardHost) return;
    cardHost = document.createElement("div");
    cardHost.dataset.rt = "card";
    cardHost.style.cssText = "position: absolute; top: 0; left: 0; z-index: 2147483647;";
    cardRoot = cardHost.attachShadow({ mode: "open" });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && current) closeCard();
    });
    document.addEventListener("mousedown", (e) => {
      if (current && !e.composedPath().includes(cardHost)) closeCard();
    });
  }

  function openFor(sel) {
    hidePill();
    ensureCard();
    document.documentElement.append(cardHost);
    current = sel;
    render(shell(esc(sel.name), "", loadingHtml(`Looking up ${sel.name}…`)));
    position(sel.rect);
    cardRoot.querySelector(".card").focus({ preventScroll: true });
    send("lookup");
  }

  // depth: "quick" (one sentence and a few quotes, ~20 seconds) or "deep"
  // (full profile with checked claims, 1-2 minutes).
  function generate(depth) {
    const what = depth === "quick" ? "Getting a quick take…" : "Searching their public writing…";
    render(shell(esc(current.name), "", generatingHtml(what)));
    current.eta = { depth, startedAt: Date.now(), writingAt: 0, chars: 0, searches: 0, fetches: 0, history: [], shown: undefined };
    try {
      chrome.storage.local.get({ rtTimings: {} }, ({ rtTimings }) => {
        if (current?.eta) current.eta.history = rtTimings[depth] || [];
        drawEta();
      });
    } catch {
      // The extension was reloaded; send() below reports it.
    }
    etaTimer = setInterval(drawEta, 1000);
    drawEta();
    send("generate", depth);
  }

  function drawEta() {
    const eta = current?.eta;
    const left = cardRoot?.querySelector(".eta-left");
    if (!eta || !left) return;
    const now = Date.now();
    const e = RT_ETA.estimate(
      {
        depth: eta.depth,
        elapsedMs: now - eta.startedAt,
        writingMs: eta.writingAt ? now - eta.writingAt : 0,
        chars: eta.chars,
        searches: eta.searches,
        fetches: eta.fetches,
      },
      eta.history,
    );
    if (eta.shown != null && e.seconds != null) eta.shown = Math.max(eta.shown - 1, 0);
    eta.shown = RT_ETA.smooth(eta.shown ?? null, e.seconds);
    left.textContent = RT_ETA.format(eta.shown);

    const elapsed = Math.floor((now - eta.startedAt) / 1000);
    const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")} so far`;
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const did = eta.writingAt
      ? "writing the profile"
      : eta.searches || eta.fetches
        ? `${eta.searches} ${eta.searches === 1 ? "search" : "searches"}, ${plural(eta.fetches, "page")} read`
        : "starting research";
    const basis = e.calibrated ? `based on your last ${e.runs} runs` : "rough until you've run a few";
    cardRoot.querySelector(".eta-detail").textContent = `${clock} · ${did} · ${basis}`;
  }

  function stopTimers() {
    clearTimeout(lookupTimer);
    clearInterval(etaTimer);
    lookupTimer = etaTimer = null;
  }

  function send(action, depth) {
    clearTimeout(lookupTimer);
    port?.disconnect();
    const sel = current;
    try {
      // This throws once the extension has been reloaded or updated: this page
      // still runs the old copy, which can't reach the new one.
      port = chrome.runtime.connect({ name: "rt-lookup" });
      const thisPort = port;
      let settled = false;
      const isCurrent = () => thisPort === port && current === sel;
      port.onMessage.addListener((msg) => {
        if (!isCurrent()) return; // a newer lookup took over
        if (msg.type === "progress") {
          const p = cardRoot.querySelector(".status p");
          if (p) p.textContent = msg.stage;
        } else if (msg.type === "activity") {
          const eta = current.eta;
          if (!eta) return;
          if (msg.kind === "writing") {
            eta.writingAt ||= Date.now();
            eta.chars = msg.chars;
          } else {
            eta.writingAt = 0;
            eta.chars = 0;
            if (msg.kind === "search") eta.searches++;
            if (msg.kind === "fetch") eta.fetches++;
          }
          drawEta();
        } else if (msg.type === "done") {
          settled = true;
          stopTimers();
          current.result = msg.result;
          current.eta = null;
          chrome.storage.local.get({ rtLenses: null, rtAskFirst: true, rtReads: {} }, (prefs) => {
            try {
              renderResult(msg.result, prefs);
            } catch (e) {
              console.error("Track Record:", e);
              renderError("Something went wrong showing this profile.", "retry");
            }
          });
        } else if (msg.type === "error") {
          settled = true;
          stopTimers();
          renderError(msg.message, msg.code);
        }
      });
      port.onDisconnect.addListener(() => {
        if (settled || !isCurrent()) return;
        stopTimers();
        renderError("Lost the connection to the extension.", "retry");
      });
      if (action === "lookup") {
        lookupTimer = setTimeout(() => {
          if (settled || !isCurrent()) return;
          renderError("This should take a moment, but the extension didn't respond.", "retry");
        }, LOOKUP_TIMEOUT_MS);
      }
      port.postMessage({ action, depth, name: sel.name, context: sel.context });
    } catch (e) {
      stopTimers();
      if (/context invalidated/i.test(e?.message || "") || !chrome.runtime?.id) {
        renderError("Track Record was just updated. Refresh this page to use it.", "stale");
      } else {
        console.error("Track Record:", e);
        renderError("Couldn't reach the extension.", "retry");
      }
    }
  }

  const loadingHtml = (text) =>
    `<div class="status" role="status"><span class="spinner"></span><p>${esc(text)}</p></div>`;

  const generatingHtml = (text) => `
    <div class="status generating"><span class="spinner"></span><div>
      <p>${esc(text)}</p>
      <p class="eta-left" role="timer"></p>
      <p class="eta-detail"></p>
    </div></div>`;

  function closeCard() {
    stopTimers();
    chatPort?.disconnect(); // an answer already on its way is still saved
    chatPort = null;
    current = null;
    port?.disconnect();
    port = null;
    cardRoot?.replaceChildren();
    cardHost?.remove();
  }

  function shell(title, subtitle, body, footer = "", banner = "") {
    return `
      <style>${RT_STYLES.card}</style>
      <div class="card" role="dialog" aria-label="Track record for ${title}" tabindex="-1">
        ${banner}
        <header>
          <div>
            <h2>${title}</h2>
            ${subtitle ? `<p class="role">${subtitle}</p>` : ""}
          </div>
          <div class="hbtns">
            <button class="icon help" type="button" data-act="methodology" data-tip="View methodology" aria-label="View methodology">?</button>
            <button class="icon close" type="button" aria-label="Close">&times;</button>
          </div>
        </header>
        ${body}
        ${footer}
      </div>`;
  }

  function render(html) {
    cardRoot.innerHTML = html;
    cardRoot.querySelector(".close").addEventListener("click", closeCard);
    wireActions();
  }

  function renderError(message, code) {
    const action =
      code === "no-key"
        ? `<button class="link" data-act="options" type="button">Open options</button>`
        : code === "stale"
          ? `<button class="primary" data-act="refresh" type="button">Refresh this page</button>`
          : code === "retry"
            ? `<button class="primary" data-act="retry" type="button">Try again</button>`
            : `<div class="gen">${generateButtons()}</div>`;
    render(shell(esc(current.name), "", `<div class="status error" role="alert"><p>${esc(message)}</p>${action}</div>`));
  }

  const generateButtons = (primary = true) => `
    <button class="${primary ? "primary" : "link"}" data-act="generate-quick" type="button">Quick take <span class="dim">~20 sec</span></button>
    <button class="${primary ? "secondary" : "link"}" data-act="generate-deep" type="button">Deep dive <span class="dim">1–2 min</span></button>`;

  // ---------- profile ----------

  // r: { name, ai, mine, source: "collection" | "generated" | "none", hasKey }
  // prefs: the reader's focus (quotes matching it come first), whether to ask
  // for their read first, and the reads they've already given.
  // The card reads top to bottom: who they are, in their words, the specific
  // claims that were checked, the reader's own read, and finally the rating.
  function renderResult(r, prefs = {}) {
    const lenses = prefs.rtLenses;
    const ai = r.ai;
    const mine = r.mine || {};
    const found = !!ai?.found;
    // A profile the reader generated themselves wins; otherwise the curator's
    // hand-written summary and rating take precedence over the AI's.
    const own = r.source === "generated";
    const summary = (own ? found && ai.summary : mine.summary || (found && ai.summary)) || "";
    const rating = own ? found && ai.rating : mine.rating || (found && ai.rating);
    const ratingReason = own ? found && ai.ratingReason : mine.rating ? mine.ratingReason : found && ai.ratingReason;

    // Hand-picked quotes come before the AI's, and both are numbered together.
    const quotes = [
      ...(mine.quotes || []).map((q, i) => ({ ...q, id: `m${i + 1}`, mine: true, verified: true })),
      ...(found ? ai.quotes : []),
    ];
    if (lenses?.length) {
      const hits = (q) => (q.lenses || []).filter((l) => lenses.includes(l)).length;
      quotes.sort((a, b) => (hits(b) > 0) - (hits(a) > 0)); // stable: keeps order within each group
    }
    const claimList = [...(mine.claims || []), ...((found && ai.claims) || [])];
    const hasContent = summary || quotes.length || claimList.length;

    const qIndex = new Map(quotes.map((q, i) => [q.id, i + 1]));
    const refs = (ids) =>
      `<span class="refs">${(ids || [])
        .filter((id) => qIndex.has(id))
        .map((id) => `<button class="ref" type="button" data-q="${esc(id)}" aria-label="Quote ${qIndex.get(id)}">${qIndex.get(id)}</button>`)
        .join("")}</span>`;

    let top = "";
    if (summary || mine.note) top += `<div class="who">${summary ? `<p class="summary">${esc(summary)}</p>` : ""}${noteHtml(mine)}</div>`;
    const traits = (found && ai.traits) || [];
    if (traits.length) {
      top += `<ul class="tags">${traits
        .map(
          (t) =>
            `<li><span class="tag ${t.tone === "strength" || t.tone === "caution" ? t.tone : ""}" title="${esc(t.detail)}">${esc(t.label)}</span>${refs(t.quotes)}</li>`,
        )
        .join("")}</ul>`;
    }
    if (!hasContent) {
      const why = ai
        ? "Couldn't find enough public writing by a public figure with this name to say anything fair."
        : r.source === "collection"
          ? `${r.name} hasn't been evaluated yet. That says nothing either way about how reliable they are.`
          : `${r.name} isn't in the collection yet. That says nothing either way about how reliable they are.`;
      top += `
        <div class="status"><div>
          <p>${esc(why)}</p>
          <p class="hint">Research them now with your own Anthropic API key.</p>
          <div class="gen">${generateButtons()}</div>
        </div></div>`;
    }

    const quotesHtml = quotes.length
      ? `<h3>In their words</h3><ol class="quotes">${quotes
          .map((q, i) => {
            const meta = [q.topic, q.source || host(q.url), fmtDate(q.date)].filter(Boolean).map(esc);
            if (q.confirmedOnX) meta.push(`<span title="These exact words were checked against the post on X.">confirmed on X</span>`);
            else if (q.unverifiedReason) meta.push(`<span class="unverified" title="${esc(q.unverifiedReason)}">not confirmed</span>`);
            else if (!q.verified)
              meta.push(`<span class="unverified" title="The source page was found, but these exact words couldn't be matched in it.">not matched word-for-word</span>`);
            return `
          <li data-q="${esc(q.id)}">
            <span class="qn">${i + 1}</span>
            <div>
              <a class="quote" href="${esc(quoteLink(q))}" target="_blank" rel="noopener noreferrer">“${esc(q.text)}”</a>
              <p class="qmeta">${meta.join(" · ")}</p>
              ${q.note ? `<p class="qmeta">${esc(q.note)}</p>` : ""}
            </div>
          </li>`;
          })
          .join("")}</ol>`
      : "";

    const claimItem = (c) => {
      const links = [
        safeUrl(c.source)
          ? `<a href="${esc(c.source)}" target="_blank" rel="noopener noreferrer">${c.checkSource && c.checkSource !== c.source ? "Claim" : "Source"}</a>`
          : "",
        safeUrl(c.checkSource) && c.checkSource !== c.source
          ? `<a href="${esc(c.checkSource)}" target="_blank" rel="noopener noreferrer">Evidence</a>`
          : "",
      ].filter(Boolean);
      return `
          <li>
            <span class="bar ${esc(c.outcome)}" aria-hidden="true"></span>
            <div>
              <p>${esc(c.text)}</p>
              <p class="cmeta"><span class="outcome ${esc(c.outcome)}">${OUTCOME_WORD[c.outcome] || ""}.</span> ${esc(c.note || "")}</p>
              <p class="cmeta">${[c.made ? `Said ${esc(fmtDate(c.made))}` : "", ...links].filter(Boolean).join(" · ")}</p>
            </div>
          </li>`;
    };
    // Resolved claims first (they say the most), newest first within each
    // group; long track records show the first few and fold the rest.
    const sortedClaims = claimList
      .slice()
      .sort((a, b) => (a.outcome === "open") - (b.outcome === "open") || String(b.made).localeCompare(String(a.made)));
    const shown = sortedClaims.slice(0, CLAIMS_SHOWN);
    const folded = sortedClaims.slice(CLAIMS_SHOWN);
    const claims = sortedClaims.length
      ? `<h3>Claims checked</h3>${tallyHtml(sortedClaims)}<ul class="items claims">${shown.map(claimItem).join("")}</ul>${
          folded.length
            ? `<details class="more"><summary>Show ${folded.length} more</summary><ul class="items claims">${folded.map(claimItem).join("")}</ul></details>`
            : ""
        }`
      : "";

    const rt = rating ? RATING[rating] || RATING.uncertain : null;
    const displayName = (found && ai.name) || r.name;
    const readKey = normName(displayName);
    const verdictInfo = rating && {
      rating,
      reason: ratingReason,
      evidence: evidenceLine(claimList, own ? "" : mine.ratingBasis),
      name: displayName,
      readKey,
    };
    const priorRead = prefs.rtReads?.[readKey];
    const hasRead = priorRead && priorRead.tool === rating;
    const asking = rating && prefs.rtAskFirst !== false && !hasRead;
    const verdict = !rating
      ? ""
      : asking
        ? askHtml(verdictInfo)
        : revealHtml(verdictInfo, hasRead ? priorRead.choice : null);

    render(
      shell(
        esc(displayName),
        esc((own ? found && ai.identity : mine.identity || (found && ai.identity)) || ""),
        `${top}${quotesHtml}${claims}${verdict}${hasContent ? chatHtml(r, displayName, asking) : ""}`,
        hasContent || ai ? footerHtml(r) : "",
        ai ? aiBannerHtml(ai.model) : "",
      ),
    );

    if (rating) wireRead(verdictInfo);
    if (hasContent) wireChat(r, displayName);

    // Clicking a reference number scrolls to and highlights its quote.
    for (const b of cardRoot.querySelectorAll(".ref")) {
      b.addEventListener("click", () => {
        const li = cardRoot.querySelector(`ol.quotes li[data-q="${CSS.escape(b.dataset.q)}"]`);
        if (!li) return;
        li.scrollIntoView({ block: "nearest", behavior: "smooth" });
        li.classList.add("flash");
        setTimeout(() => li.classList.remove("flash"), 1200);
        li.querySelector("a")?.focus({ preventScroll: true });
      });
    }
  }

  // ---------- the reader's own read, then the rating ----------

  const readChoices = Object.entries(RATING).filter(([id]) => id !== "reliable" && id !== "unreliable");

  function askHtml(v) {
    return `
      <div class="verdict-bar ask" data-verdict>
        <p class="ask-title">Your read first</p>
        <p class="reason">From the evidence above, how much weight would you give what ${esc(v.name)} says? You'll see Track Record's rating next.</p>
        <div class="choices" role="group" aria-label="Your read of ${esc(v.name)}">
          ${readChoices.map(([id, c]) => `<button class="choice" type="button" data-read="${id}">${c.label}</button>`).join("")}
        </div>
        <button class="link skip" type="button" data-read="skip">Skip and show the rating</button>
      </div>`;
  }

  function revealHtml(v, choice) {
    const rt = RATING[v.rating] || RATING.uncertain;
    const yours = choice && choice !== "skip" ? RATING[choice] : null;
    let compare = "";
    if (yours) {
      const differs = yours.step !== rt.step;
      compare = `
        <p class="compare">You said <strong>${yours.label}</strong>.
          ${differs
            ? `${yours.step < rt.step ? "You trust them more than this rating does." : "You trust them less than this rating does."} Your read may be the better one. <button class="link" type="button" data-act="report">Tell us why</button>`
            : "You and Track Record agree."}
        </p>`;
    }
    return `
      <div class="verdict-bar" data-verdict>
        <span class="rtag r${rt.step}"><span class="dot" aria-hidden="true"></span>${rt.label}</span>
        ${compare}
        ${v.reason ? `<p class="reason">${esc(v.reason)}</p>` : ""}
        <p class="evidence"><strong>Evidence: ${v.evidence.level}.</strong> ${esc(v.evidence.text)}</p>
        <p class="means">${RATING_MEANS[rt.step]} It judges factual claims and predictions, not values or politics. <button class="link" type="button" data-act="methodology">How ratings are decided</button></p>
      </div>`;
  }

  function wireRead(v) {
    for (const b of cardRoot.querySelectorAll("[data-read]")) {
      b.addEventListener("click", () => {
        const choice = b.dataset.read;
        chrome.storage.local.get({ rtReads: {} }, ({ rtReads }) => {
          rtReads[v.readKey] = { name: v.name, choice, tool: v.rating, at: new Date().toISOString() };
          chrome.storage.local.set({ rtReads });
        });
        const box = cardRoot.querySelector("[data-verdict]");
        const holder = document.createElement("div");
        holder.innerHTML = revealHtml(v, choice);
        const next = holder.firstElementChild;
        box.replaceWith(next);
        wireButtons(next);
        const chatBox = cardRoot.querySelector(".chat");
        if (chatBox) chatBox.hidden = false;
        next.scrollIntoView({ block: "nearest" });
      });
    }
  }

  // How much the rating has to stand on, separate from what the rating says.
  // A hand-written basis names an independently kept record (a contest, a
  // leaderboard, a fact-checker's tally); otherwise it's only the resolved claims.
  function evidenceLine(claims, basis) {
    const resolved = claims.filter((c) => c.outcome && c.outcome !== "open").length;
    const count = `${resolved} resolved claim${resolved === 1 ? "" : "s"}`;
    if (basis) return { level: "strong", text: `${basis}, plus ${count} shown here.` };
    if (resolved >= MIN_RESOLVED) return { level: "moderate", text: `${count} shown here, with no independently scored record.` };
    return { level: "thin", text: `Only ${count} and no independently scored record.` };
  }

  // One mark per claim, so a small sample looks small.
  function tallyHtml(claims) {
    const parts = [
      ["correct", "held up"],
      ["partial", "partly"],
      ["incorrect", "missed"],
      ["open", "still open"],
    ]
      .map(([id, word]) => ({ id, word, list: claims.filter((c) => c.outcome === id) }))
      .filter((p) => p.list.length);
    if (!parts.length) return "";
    const units = parts
      .flatMap((p) => p.list.map((c) => `<span class="unit ${p.id}" title="${esc(`${p.word[0].toUpperCase()}${p.word.slice(1)}: ${c.text}`)}"></span>`))
      .join("");
    const key = parts.map((p) => `<span class="key"><span class="unit ${p.id}" aria-hidden="true"></span>${p.list.length} ${p.word}</span>`).join("");
    return `
      <div class="tally">
        <div class="units" aria-hidden="true">${units}</div>
        <p class="tally-key">${key}</p>
        <p class="tally-note">Selected claims, not a random sample of what they've said.</p>
      </div>`;
  }

  // ---------- asking about the card ----------

  const CHAT_SUGGESTIONS = ["What's the strongest case against this rating?", "Which evidence here is weakest?"];

  const msgHtml = (m) => `
    <li class="msg ${m.role === "user" ? "user" : "assistant"}">
      <p class="msg-text">${esc(m.text)}</p>
      ${sourcesHtml(m.sources)}
    </li>`;

  const sourcesHtml = (sources) =>
    sources?.length
      ? `<p class="msg-sources">${sources
          .filter((s) => safeUrl(s.url))
          .map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || host(s.url))}</a>`)
          .join(" · ")}</p>`
      : "";

  // Hidden until the reader has given their read, so the conversation can't
  // hand them the rating first.
  function chatHtml(r, name, hidden) {
    const log = r.chat || [];
    const composer = r.hasKey
      ? `
        ${log.length ? "" : `<div class="chat-suggest">${CHAT_SUGGESTIONS.map((q) => `<button class="choice" type="button" data-suggest="${esc(q)}">${esc(q)}</button>`).join("")}</div>`}
        <form class="chat-form">
          <textarea rows="2" aria-label="Ask about ${esc(name)}" placeholder="Ask a question…" required></textarea>
          <button class="primary" type="submit">Ask</button>
        </form>
        <p class="chat-error" role="alert" hidden></p>`
      : `<p class="chat-hint">To ask questions here, <button class="link" data-act="options" type="button">add your Anthropic API key</button>.</p>`;
    return `
      <section class="chat"${hidden ? " hidden" : ""}>
        <h3>Ask about ${esc(name)}</h3>
        <ol class="chat-log">${log.map(msgHtml).join("")}</ol>
        <div class="chat-body">
          ${composer}
          ${(r.hasKey || log.length) && !bannerCovers(r) ? aiNoteHtml(r.chatModel) : ""}
          <p class="chat-foot">
            <span class="chat-saved">Saved in this browser, not in your Claude account.</span>
            <span class="chat-tools"${log.length ? "" : " hidden"}>
              <button class="link" data-chat="copy" type="button">Copy conversation</button>
              <button class="link" data-chat="clear" type="button">Clear</button>
            </span>
          </p>
        </div>
      </section>`;
  }

  function wireChat(r, name) {
    const box = cardRoot.querySelector(".chat");
    if (!box) return;
    const form = box.querySelector(".chat-form");
    const input = form?.querySelector("textarea");
    const log = box.querySelector(".chat-log");
    const errorEl = box.querySelector(".chat-error");
    const tools = box.querySelector(".chat-tools");
    r.chat ||= [];

    const add = (m) => {
      const holder = document.createElement("ol");
      holder.innerHTML = msgHtml(m);
      const li = holder.firstElementChild;
      log.append(li);
      li.scrollIntoView({ block: "nearest" });
      return li;
    };
    const showError = (text) => {
      errorEl.textContent = text;
      errorEl.hidden = !text;
    };

    function ask(text) {
      if (!text || form.dataset.busy) return;
      showError("");
      form.dataset.busy = "1";
      form.querySelector("button").disabled = true;
      input.value = "";
      box.querySelector(".chat-suggest")?.remove();
      add({ role: "user", text });
      const li = add({ role: "assistant", text: "Thinking…" });
      li.classList.add("pending");
      const textEl = li.querySelector(".msg-text");
      let streamed = "";

      let settled = false;
      const finish = () => {
        settled = true;
        delete form.dataset.busy;
        form.querySelector("button").disabled = false;
      };
      const fail = (message) => {
        if (settled) return;
        finish();
        li.previousElementSibling?.remove();
        li.remove();
        input.value = text; // nothing was saved, so give the question back
        showError(message);
      };

      try {
        chatPort = chrome.runtime.connect({ name: "rt-chat" });
        const thisPort = chatPort;
        thisPort.onMessage.addListener((msg) => {
          if (thisPort !== chatPort) return;
          if (msg.type === "searching") {
            streamed = "";
            li.classList.add("pending");
            textEl.textContent = "Searching the web…";
          } else if (msg.type === "delta") {
            streamed += msg.text;
            li.classList.remove("pending");
            textEl.textContent = streamed;
            li.scrollIntoView({ block: "nearest" });
          } else if (msg.type === "done") {
            finish();
            li.classList.remove("pending");
            textEl.textContent = msg.text;
            li.insertAdjacentHTML("beforeend", sourcesHtml(msg.sources));
            const at = new Date().toISOString();
            r.chat.push({ role: "user", text, at }, { role: "assistant", text: msg.text, sources: msg.sources, at });
            tools.hidden = false;
            thisPort.disconnect();
          } else if (msg.type === "error") {
            fail(msg.message);
          }
        });
        thisPort.onDisconnect.addListener(() => {
          if (thisPort === chatPort) fail("Lost the connection to the extension. Try again.");
        });
        thisPort.postMessage({ name: r.name, text });
      } catch {
        fail("Track Record was just updated. Refresh this page to keep asking.");
      }
    }

    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      ask(input.value.trim());
    });
    input?.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") e.stopPropagation(); // so the page's own shortcuts don't fire while typing
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        ask(input.value.trim());
      }
    });
    for (const type of ["keyup", "keypress"]) input?.addEventListener(type, (e) => e.stopPropagation());
    for (const b of box.querySelectorAll("[data-suggest]")) b.addEventListener("click", () => ask(b.dataset.suggest));

    box.querySelector('[data-chat="copy"]').addEventListener("click", async (e) => {
      const who = (m) => (m.role === "user" ? "You" : "Claude");
      const body = r.chat.map((m) => `${who(m)}: ${m.text}${m.sources?.length ? `\nSources: ${m.sources.map((s) => s.url).join(", ")}` : ""}`);
      const model = modelInfo(r.chatModel);
      const note = `Claude's answers are AI-generated by ${model.name}, which may have its own biases. Learn about this model: ${model.url}`;
      const copied = await copyText([`Track Record conversation about ${name}`, note, ...body].join("\n\n"));
      e.target.textContent = copied ? "Copied" : "Couldn't copy";
      setTimeout(() => (e.target.textContent = "Copy conversation"), 1500);
    });
    box.querySelector('[data-chat="clear"]').addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "rt-chat-clear", name: r.name });
      r.chat = [];
      log.replaceChildren();
      tools.hidden = true;
    });
  }

  // navigator.clipboard only exists on https pages, and the card runs on any page.
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      cardRoot.querySelector(".card").append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    }
  }

  function noteHtml(mine) {
    if (!mine.note) return "";
    const src = safeUrl(mine.noteSource)
      ? ` <a href="${esc(mine.noteSource)}" target="_blank" rel="noopener noreferrer">Source</a>`
      : "";
    return `<p class="note">${esc(mine.note)}${src}</p>`;
  }

  // Every AI-written part of the card says so, and names the model behind it.
  const MODEL_INFO = [
    { match: /^claude-sonnet-5(-\d{8})?$/, name: "Claude Sonnet 5", url: "https://anthropic.com/claude-sonnet-5-system-card" },
  ];
  const MODELS_OVERVIEW = "https://platform.claude.com/docs/en/models/overview";

  function modelInfo(id) {
    return MODEL_INFO.find((m) => m.match.test(id || "")) || { name: id || "Claude", url: MODELS_OVERVIEW };
  }

  function aiNoteText(id) {
    const { name, url } = modelInfo(id);
    return `<strong>AI-generated</strong> by ${esc(name)}, which may have its own biases. <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Learn about this model</a>`;
  }

  const aiNoteHtml = (id) => `<p class="ai-note">${aiNoteText(id)}</p>`;
  const aiBannerHtml = (id) => `<p class="ai-banner" role="note">${aiNoteText(id)}</p>`;

  // The banner above the name already labels the chat when both use the same model.
  const bannerCovers = (r) => !!r.ai && modelInfo(r.ai.model).name === modelInfo(r.chatModel).name;

  function footerHtml(r) {
    const ai = r.ai;
    let origin;
    if (r.source === "generated") origin = `${ai.depth === "quick" ? "Quick take" : "Deep dive"} generated with your API key`;
    else if (ai) origin = "From the Track Record collection, with an AI profile by Claude";
    else origin = "Hand-curated by the Track Record editor";
    // Last updated: the later of the curator's edits and the AI profile.
    const stamp = r.source === "generated" ? ai?.collectedAt : [r.mine?.updatedAt, ai?.collectedAt?.slice(0, 10)].filter(Boolean).sort().pop();
    const when = stamp
      ? `, updated ${new Date(stamp.length === 10 ? stamp + "T12:00:00" : stamp).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : "";
    const dropped = ai?.dropped > 0 ? ` ${ai.dropped} item${ai.dropped === 1 ? "" : "s"} removed for lack of a real source.` : "";
    return `
      <footer>
        <p class="origin">${esc(origin + when)}.${dropped} Can be wrong.</p>
        <div class="factions">
          <button class="link" data-act="report" type="button">Report an error</button>
          <span class="regen">${r.source === "generated" || ai ? "Regenerate" : "Add AI profile"}: ${generateButtons(false)}</span>
        </div>
        <form class="report" hidden>
          <label for="rt-report-kind">What's wrong?</label>
          <select id="rt-report-kind">
            <option>The rating doesn't fit the evidence</option>
            <option>A quote is out of context</option>
            <option>A claim's outcome is wrong</option>
            <option>It's out of date</option>
            <option>This is the wrong person</option>
            <option>Something else</option>
          </select>
          <label for="rt-report">Tell us more</label>
          <textarea id="rt-report" rows="4" placeholder="e.g. this quote is out of context; this claim actually held up; the summary leaves out…" required></textarea>
          <div class="report-actions">
            <button class="primary" type="submit">Save report</button>
            <button class="link" data-act="report-cancel" type="button">Cancel</button>
          </div>
          <p class="report-hint">Reports stay in this browser for now, so nobody else sees them yet.</p>
        </form>
        <p class="report-done" role="status" hidden>Saved in this browser. You can review or copy it on the options page.</p>
      </footer>`;
  }

  function wireActions() {
    wireButtons(cardRoot);
    const form = cardRoot.querySelector("form.report");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = form.querySelector("textarea").value.trim();
      if (!text) return;
      const r = current?.result || {};
      chrome.runtime.sendMessage({
        type: "rt-report",
        report: {
          name: r.name || current?.name,
          source: r.source,
          rating: r.mine?.rating || r.ai?.rating || null,
          kind: form.querySelector("select").value,
          text,
          page: location.href,
          at: new Date().toISOString(),
        },
      });
      form.hidden = true;
      cardRoot.querySelector(".report-done").hidden = false;
    });
  }

  function wireButtons(scope) {
    for (const b of scope.querySelectorAll("[data-act]")) {
      b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "options") chrome.runtime.sendMessage({ type: "rt-open-options" });
        else if (act === "methodology") chrome.runtime.sendMessage({ type: "rt-open-methodology" });
        else if (act === "generate-quick") generate("quick");
        else if (act === "generate-deep") generate("deep");
        else if (act === "refresh") location.reload();
        else if (act === "retry") {
          render(shell(esc(current.name), "", loadingHtml(`Looking up ${current.name}…`)));
          send("lookup");
        }
        else if (act === "report") toggleReport(true);
        else if (act === "report-cancel") toggleReport(false);
      });
    }
  }

  function toggleReport(open) {
    const form = cardRoot.querySelector("form.report");
    if (!form) return;
    form.hidden = !open;
    cardRoot.querySelector(".report-done").hidden = true;
    if (open) {
      form.querySelector("textarea").focus();
      form.scrollIntoView({ block: "nearest" });
    }
  }

  // Links straight to the quoted words on the page (Chrome text fragments)
  // when the quote was verified; otherwise just to the page.
  function quoteLink(q) {
    if (!safeUrl(q.url)) return "#";
    if (!q.verified || q.confirmedOnX) return q.url; // X pages don't support linking to words
    const first = q.text.split("…")[0].trim().split(/\s+/).slice(0, 10).join(" ");
    if (!first) return q.url;
    const frag = encodeURIComponent(first).replace(/-/g, "%2D");
    return q.url + (q.url.includes("#") ? ":~:text=" : "#:~:text=") + frag;
  }

  function position(rect) {
    const card = cardRoot.querySelector(".card");
    const w = card.offsetWidth;
    const h = card.offsetHeight || 200;
    const gap = 8;
    const left = Math.min(Math.max(rect.left - 12, 8), window.innerWidth - w - 8);
    let top = rect.bottom + gap;
    if (top + Math.max(h, 360) > window.innerHeight - 8) {
      // The card grows once loaded, so flip above when there's more room there.
      top = rect.top > window.innerHeight / 2 ? Math.max(8, rect.top - gap - Math.min(h, 620)) : top;
    }
    cardHost.style.left = `${left + window.scrollX}px`;
    cardHost.style.top = `${top + window.scrollY}px`;
  }

  // ---------- helpers ----------

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(ym) {
    if (!ym) return "";
    const [y, m] = String(ym).split("-");
    return m && MONTHS[+m - 1] ? `${MONTHS[+m - 1]} ${y}` : y;
  }
  function host(u) {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }
  const normName = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const safeUrl = (u) => /^https?:\/\//i.test(u || "");
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
})();
