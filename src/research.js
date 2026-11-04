// Shared by the extension (Generate button, src/background.js) and the
// collection script (scripts/collect.mjs), so a profile is researched and its
// quotes are checked the same way no matter who generates it.

export const MODEL = "claude-sonnet-5";

// What a reader can ask the research (and the card) to focus on. Every quote
// is tagged with the lenses it speaks to; the card shows quotes matching the
// reader's chosen lenses first.
export const LENSES = [
  {
    id: "track-record",
    label: "Predictions and track record",
    prompt: "predictions they made and whether those held up; forecasting results; corrections they issued",
    default: true,
  },
  {
    id: "mind-changes",
    label: "Changes of mind",
    prompt: "positions they held earlier and later revised, with when",
    default: true,
  },
  {
    id: "tone",
    label: "Tone and rhetoric",
    prompt: "how they argue: careful and hedged, or prone to inflammatory, sweeping, or misleading statements",
    default: true,
  },
  {
    id: "expertise",
    label: "Expertise and blind spots",
    prompt: "where they are credible, where they speak outside their expertise, and consistent biases",
    default: true,
  },
  {
    id: "policy",
    label: "Policy positions",
    prompt: "concrete policy positions they've taken and how consistently they've held them",
    default: false,
  },
];

export const DEFAULT_LENSES = LENSES.filter((l) => l.default).map((l) => l.id);

export const OUTCOMES = ["correct", "incorrect", "partial", "open"];

export const RATINGS = ["highly-reliable", "somewhat-reliable", "uncertain", "somewhat-unreliable", "highly-unreliable"];

const DEEP_SCOPE = `You produce three things:
1. A summary of who they are: 3-4 plain sentences. What they do, what they're known for, their worldview and style, and the range of topics they engage with.
2. Quotes that stand alone: 5-8 quotes a reader would understand with no surrounding context, each representative of a view they actually hold or of how they talk. Spread them across the different topics they're known for rather than clustering on one. Skip pleasantries, throat-clearing, and lines that only make sense mid-conversation.
3. Claims checked: 2-5 specific, falsifiable claims or predictions they made publicly, each with what actually happened. Prefer claims central to their reputation. Include ones that held up as well as ones that didn't. A claim needs a source showing they made it and a source showing the outcome (for a claim that hasn't resolved yet, use "open" and the same source for both).`;

const QUICK_SCOPE = `This is a quick take: the reader wants an answer in about twenty seconds, so search briefly (two or three searches, fetch at most a page or two) and stop.
1. A summary of who they are: ONE plain sentence.
2. Quotes that stand alone: 2-3 quotes a reader would understand with no surrounding context, representative of views they actually hold.
3. Claims checked: optional. Include one only if a source you already found clearly shows what they claimed and how it turned out.`;

// depth "deep" asks for the full profile; "quick" for a one-sentence take
// and a few quotes, with fewer searches and less thinking.
export function systemPrompt(lensIds = DEFAULT_LENSES, extraFocus = "", depth = "deep") {
  const chosen = LENSES.filter((l) => lensIds.includes(l.id));
  const lenses = (chosen.length ? chosen : LENSES.filter((l) => l.default))
    .map((l) => `- ${l.id}: ${l.prompt}`)
    .join("\n");
  const extra = extraFocus.trim() ? `\nThe reader also asked you to focus on: ${extraFocus.trim()}\n` : "";

  return `You research public figures for a browser extension. A reader highlighted someone's name mid-article and wants to know, in under a minute, what kind of person this is and how much weight to give what they say. Cover the whole person, not just one topic: what they do, what they're known for, what they write and talk about, and how they think and argue.

Research with web_search and web_fetch. Prefer the person's own words: their blog, Substack, books, papers, speeches, interviews, podcast transcripts, and posts. Fetch the pages you quote so quotes can be checked word-for-word. X/Twitter pages often can't be fetched; quote a post only if its exact text is visible in a page you read.

The reader's priorities (also the tags you put on quotes):
${lenses}
${extra}
${depth === "quick" ? QUICK_SCOPE : DEEP_SCOPE}

Fairness rules, which matter more than completeness:
- Every trait must be backed by at least one quote you include. If you can't find one, leave the trait out.
- Describe behaviour, not character. "Has repeatedly predicted X and been wrong" is fine; "is a liar" is not.
- Apply the same standard to everyone, whatever their politics or side of any debate. Choose quotes and claims that a fair-minded supporter and a fair-minded critic would both accept as representative.
- Quotes must be copied exactly, character for character, from a page you read in this session. Never paraphrase inside a quote, never stitch two passages together, and keep each one under 300 characters. Use "…" only where you actually skipped words.
- For outcomes, rely on primary data or reputable fact-checkers, and say briefly what happened. Use "partial" when it's genuinely mixed.
- If the name is ambiguous, use any hint or page context to pick the right person and say who you chose in "identity". If it seems to refer to a private individual rather than a public figure, or you find nothing substantive, set "found" to false and leave the lists empty.

Rating — pick exactly one, judged mostly on the claims you checked and their record generally:
- highly-reliable: a strong, checkable record (e.g. top forecasting results, claims that repeatedly held up, corrects themselves openly).
- somewhat-reliable: mostly sound and careful, with some misses or limited checkable record.
- uncertain: mixed record, or too little checkable evidence to say. Use this whenever evidence is thin; don't guess in either direction.
- somewhat-unreliable: a pattern of confident claims that didn't hold up, or frequent overstatement.
- highly-unreliable: repeated, well-documented false or inflammatory claims, or refusing to correct clear errors.
If the user message includes hand-checked claims, treat their outcomes as authoritative evidence and don't repeat them in your own list.

When you are done researching, reply with a single JSON object and nothing else (no prose, no code fence), in this shape:
{
  "found": true,
  "name": "Full name as commonly written",
  "identity": "One line, e.g. 'Writer and former physics teacher; ran Effective Altruism DC'",
  "summary": "3-4 sentences on who they are.",
  "rating": "highly-reliable" | "somewhat-reliable" | "uncertain" | "somewhat-unreliable" | "highly-unreliable",
  "ratingReason": "One sentence on why that rating.",
  "traits": [
    { "label": "2-4 word tag", "tone": "strength" | "caution" | "neutral", "detail": "One sentence of evidence.", "quotes": ["q1"] }
  ],
  "quotes": [
    { "id": "q1", "text": "exact words", "topic": "1-3 word topic", "url": "https://page-you-read", "source": "Publication or site + title", "date": "YYYY-MM or YYYY or empty", "lenses": ["tone"] }
  ],
  "claims": [
    { "text": "What they claimed, in one sentence", "made": "YYYY-MM", "outcome": "correct" | "incorrect" | "partial" | "open", "note": "One sentence on what actually happened.", "source": "https://where-they-said-it", "checkSource": "https://evidence-of-outcome" }
  ]
}
${depth === "quick" ? "Keep it short: 0-2 traits, 2-3 quotes, and claims only if you came across a clearly checked one." : "Aim for 3-5 traits."}`;
}

// hint: who this is, to disambiguate ("U.S. Senator from Vermont").
// context: { title, url, snippet } of the page the name was highlighted on.
// claims: the curator's hand-checked claims, treated as authoritative.
// quotes: the curator's hand-picked quotes, so the research can add to them rather than repeat them.
export function userPrompt(name, { hint, context, claims, quotes } = {}) {
  let s = `Profile this person: ${name}`;
  if (hint) s += ` (${hint})`;
  if (context?.snippet)
    s += `\n\nThe reader highlighted the name on "${context.title || context.url}" (${context.url}). Surrounding text:\n"""${context.snippet}"""`;
  if (claims?.length)
    s +=
      `\n\nHand-checked claims by this person (outcome is authoritative):\n` +
      claims
        .map((c) => `- [${c.outcome}] (said ${c.made}) ${c.text}${c.note ? ` — ${c.note}` : ""}`)
        .join("\n");
  if (quotes?.length)
    s += `\n\nAlready hand-picked quotes (don't repeat these):\n` + quotes.map((q) => `- "${q.text}"`).join("\n");
  return s;
}

const DEPTH = {
  quick: { effort: "low", searches: 3, fetches: 2, maxTokens: 4000 },
  deep: { effort: "high", searches: 8, fetches: 8, maxTokens: 16000 },
};

export function requestBody(system, messages, depth = "deep") {
  const d = DEPTH[depth] || DEPTH.deep;
  return {
    model: MODEL,
    max_tokens: d.maxTokens,
    thinking: { type: "adaptive" },
    output_config: { effort: d.effort },
    system,
    tools: [
      { type: "web_search_20260209", name: "web_search", max_uses: d.searches },
      { type: "web_fetch_20260209", name: "web_fetch", max_uses: d.fetches, citations: { enabled: true } },
    ],
    messages,
  };
}

// Runs the research loop. `send(body)` makes one Messages API call and
// returns the parsed response, so each caller can use its own transport.
export async function research(send, { system, user, depth = "deep", onProgress = () => {}, maxContinuations = 5 }) {
  const messages = [{ role: "user", content: user }];
  const turn = []; // the assistant turn so far, across pause_turn resumes
  let response;
  for (let i = 0; i <= maxContinuations; i++) {
    response = await send(requestBody(system, turn.length ? [...messages, { role: "assistant", content: turn }] : messages, depth));
    turn.push(...response.content);
    if (response.stop_reason !== "pause_turn") break;
    onProgress("Still reading sources…");
  }
  if (response.stop_reason === "refusal") throw new Error("Claude declined to profile this name.");
  if (response.stop_reason === "pause_turn") throw new Error("Research ran too long. Try again.");
  if (response.stop_reason === "max_tokens") throw new Error("The profile was cut off. Try again.");

  onProgress("Checking quotes against sources…");
  const profile = verifyQuotes(parseProfile(response.content), collectSources(turn));
  return { ...profile, depth, model: response.model || MODEL, collectedAt: new Date().toISOString() };
}

// ---------- parsing + verification ----------

export function parseProfile(content) {
  const text = content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Claude didn't return a profile.");
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("Claude's profile wasn't valid JSON.");
  }
}

// Everything Claude actually saw: fetched page text, search-result URLs, and
// the cited passages attached to its text. Keyed by URL.
export function collectSources(content) {
  const seen = new Map(); // url -> { title, text }
  const add = (url, title, text) => {
    if (!url) return;
    const k = normUrl(url);
    const cur = seen.get(k) || { title: "", text: "" };
    if (title && !cur.title) cur.title = title;
    if (text) cur.text += "\n" + text;
    seen.set(k, cur);
  };
  for (const b of content) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) add(r.url, r.title);
    } else if (b.type === "web_fetch_tool_result" && b.content?.type === "web_fetch_result") {
      const doc = b.content.content;
      const data = doc?.source?.data;
      add(b.content.url, doc?.title, typeof data === "string" && doc.source.type === "text" ? data : "");
    } else if (b.type === "text" && Array.isArray(b.citations)) {
      for (const c of b.citations) add(c.url, c.title, c.cited_text);
    }
  }
  return seen;
}

// A quote is kept only if its URL is one Claude actually visited or saw in
// search results. It's marked "verified" when its exact words were found in
// that page's text; otherwise the card says it couldn't be checked word-for-word.
export function verifyQuotes(profile, sources) {
  const allText = norm([...sources.values()].map((s) => s.text).join("\n"));
  const lensIds = new Set(LENSES.map((l) => l.id));
  const quotes = [];
  for (const q of profile.quotes || []) {
    if (!q?.text || !/^https?:\/\//i.test(q?.url || "")) continue;
    const src = sources.get(normUrl(q.url));
    if (!src) continue; // URL Claude never saw: likely invented, drop it
    const pieces = norm(q.text)
      .split("…")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    const pageText = norm(src.text);
    const verified =
      pieces.length > 0 && pieces.every((p) => pageText.includes(p) || (p.length > 40 && allText.includes(p)));
    quotes.push({ ...q, lenses: (q.lenses || []).filter((l) => lensIds.has(l)), verified });
  }
  const ids = new Set(quotes.map((q) => q.id));
  const keepBacked = (item) => ({ ...item, quotes: (item.quotes || []).filter((id) => ids.has(id)) });
  // A trait whose every quote was dropped has no evidence left.
  const traits = (profile.traits || []).map(keepBacked).filter((t) => t.quotes.length);
  // A checked claim needs both of its sources to be pages Claude actually saw.
  const seen = (u) => /^https?:\/\//i.test(u || "") && sources.has(normUrl(u));
  const claims = (profile.claims || []).filter(
    (c) => c?.text && OUTCOMES.includes(c.outcome) && seen(c.source) && seen(c.checkSource || c.source),
  );
  return {
    ...profile,
    rating: RATINGS.includes(profile.rating) ? profile.rating : "uncertain",
    traits,
    quotes,
    claims,
    dropped: (profile.quotes || []).length - quotes.length + (profile.claims || []).length - claims.length,
  };
}

function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/\.\.\./g, "…")
    .replace(/\s+/g, " ");
}

function normUrl(u) {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "")).toLowerCase();
  } catch {
    return String(u).toLowerCase();
  }
}

export function normalizeName(n) {
  return String(n)
    .trim()
    .toLowerCase()
    .replace(/['’]s$/, "")
    .replace(/\s+/g, " ");
}
