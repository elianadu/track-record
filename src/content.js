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
    const what = depth === "quick" ? "Getting a quick take…" : "Searching their public writing (1–2 minutes)…";
    render(shell(esc(current.name), "", loadingHtml(what)));
    send("generate", depth);
  }

  function send(action, depth) {
    port?.disconnect();
    port = chrome.runtime.connect({ name: "rt-lookup" });
    const thisPort = port;
    const sel = current;
    port.onMessage.addListener((msg) => {
      if (thisPort !== port || current !== sel) return; // a newer lookup took over
      if (msg.type === "progress") {
        const p = cardRoot.querySelector(".status p");
        if (p) p.textContent = msg.stage;
      } else if (msg.type === "done") {
        current.result = msg.result;
        chrome.storage.local.get({ rtLenses: null }, ({ rtLenses }) => renderResult(msg.result, rtLenses));
      } else if (msg.type === "error") {
        renderError(msg.message, msg.code);
      }
    });
    port.postMessage({ action, depth, name: sel.name, context: sel.context });
  }

  const loadingHtml = (text) =>
    `<div class="status" role="status"><span class="spinner"></span><p>${esc(text)}</p></div>`;

  function closeCard() {
    current = null;
    port?.disconnect();
    port = null;
    cardRoot?.replaceChildren();
    cardHost?.remove();
  }

  function shell(title, subtitle, body, footer = "") {
    return `
      <style>${RT_STYLES.card}</style>
      <div class="card" role="dialog" aria-label="Track record for ${title}" tabindex="-1">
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
        : `<div class="gen">${generateButtons()}</div>`;
    render(shell(esc(current.name), "", `<div class="status error" role="alert"><p>${esc(message)}</p>${action}</div>`));
  }

  const generateButtons = (primary = true) => `
    <button class="${primary ? "primary" : "link"}" data-act="generate-quick" type="button">Quick take <span class="dim">~20 sec</span></button>
    <button class="${primary ? "secondary" : "link"}" data-act="generate-deep" type="button">Deep dive <span class="dim">1–2 min</span></button>`;

  // ---------- profile ----------

  // r: { name, ai, mine, source: "collection" | "generated" | "none", hasKey }
  // lenses: the reader's focus (from options); quotes matching it come first.
  // The card reads top to bottom: who they are, in their words, the specific
  // claims that were checked, and finally the overall rating.
  function renderResult(r, lenses) {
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
          ? `${r.name} is on the list but hasn't been evaluated yet.`
          : `${r.name} isn't in the collection yet.`;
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
            if (!q.verified)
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
      ? `<h3>Claims checked</h3><ul class="items claims">${shown.map(claimItem).join("")}</ul>${
          folded.length
            ? `<details class="more"><summary>Show ${folded.length} more</summary><ul class="items claims">${folded.map(claimItem).join("")}</ul></details>`
            : ""
        }`
      : "";

    const rt = rating ? RATING[rating] || RATING.uncertain : null;
    const verdict = rt
      ? `
        <div class="verdict-bar">
          <span class="rtag r${rt.step}"><span class="dot" aria-hidden="true"></span>${rt.label}</span>
          ${ratingReason ? `<p class="reason">${esc(ratingReason)}</p>` : ""}
        </div>`
      : "";

    render(
      shell(
        esc((found && ai.name) || r.name),
        esc((own ? found && ai.identity : mine.identity || (found && ai.identity)) || ""),
        `${top}${quotesHtml}${claims}${verdict}`,
        hasContent || ai ? footerHtml(r) : "",
      ),
    );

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

  function noteHtml(mine) {
    if (!mine.note) return "";
    const src = safeUrl(mine.noteSource)
      ? ` <a href="${esc(mine.noteSource)}" target="_blank" rel="noopener noreferrer">Source</a>`
      : "";
    return `<p class="note">${esc(mine.note)}${src}</p>`;
  }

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
          <label for="rt-report">How does this assessment fall short?</label>
          <textarea id="rt-report" rows="4" placeholder="e.g. this quote is out of context; this claim actually held up; the summary leaves out…" required></textarea>
          <div class="report-actions">
            <button class="primary" type="submit">Send report</button>
            <button class="link" data-act="report-cancel" type="button">Cancel</button>
          </div>
        </form>
        <p class="report-done" role="status" hidden>Thanks. Your report is saved, and you can review it on the options page.</p>
      </footer>`;
  }

  function wireActions() {
    for (const b of cardRoot.querySelectorAll("[data-act]")) {
      b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "options") chrome.runtime.sendMessage({ type: "rt-open-options" });
        else if (act === "methodology") chrome.runtime.sendMessage({ type: "rt-open-methodology" });
        else if (act === "generate-quick") generate("quick");
        else if (act === "generate-deep") generate("deep");
        else if (act === "report") toggleReport(true);
        else if (act === "report-cancel") toggleReport(false);
      });
    }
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
          text,
          page: location.href,
          at: new Date().toISOString(),
        },
      });
      form.hidden = true;
      cardRoot.querySelector(".report-done").hidden = false;
    });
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
    if (!q.verified) return q.url;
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
  const safeUrl = (u) => /^https?:\/\//i.test(u || "");
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
})();
