// Track Record — background service worker.
// Answers lookups from the bundled collection (data/profiles/) for free. When
// a name isn't there, or the reader wants a fresh take, "Generate" researches
// it with the reader's own API key and saves the result in their browser.

import { DEFAULT_LENSES, normalizeName, research, systemPrompt, userPrompt } from "./research.js";

const API_URL = "https://api.anthropic.com/v1/messages";

// ---------- entry points ----------

chrome.runtime.onInstalled.addListener(async () => {
  // Store the default focus so cards apply what the options page shows as ticked.
  const { rtLenses } = await chrome.storage.local.get("rtLenses");
  if (!rtLenses) await chrome.storage.local.set({ rtLenses: DEFAULT_LENSES });
  chrome.contextMenus.create({
    id: "rt-lookup",
    title: "Track record for “%s”",
    contexts: ["selection"],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "rt-lookup" || !tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: "rt-open-selection" });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "rt-open-options") chrome.runtime.openOptionsPage();
  if (msg.type === "rt-open-methodology") chrome.tabs.create({ url: chrome.runtime.getURL("methodology.html") });
  if (msg.type === "rt-report") saveReport(msg.report);
});

// Error reports are kept in the reader's browser and listed on the options
// page, newest first.
async function saveReport(report) {
  const { rtReports } = await chrome.storage.local.get({ rtReports: [] });
  await chrome.storage.local.set({ rtReports: [report, ...rtReports].slice(0, 500) });
}

// A port (not sendMessage) so the worker stays alive for the minute or two a
// generation can take; Chrome keeps a service worker running while a port is busy.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "rt-lookup") return;
  port.onMessage.addListener(async (msg) => {
    try {
      const result =
        msg.action === "generate"
          ? await generate(msg.name, msg.context, msg.depth, (stage) => safePost(port, { type: "progress", stage }))
          : await lookup(msg.name);
      safePost(port, { type: "done", result });
    } catch (e) {
      safePost(port, { type: "error", message: e.message || String(e), code: e.code });
    }
  });
});

function safePost(port, msg) {
  try {
    port.postMessage(msg);
  } catch {
    // The card was closed mid-generation; the result is still saved for next time.
  }
}

// ---------- the bundled collection ----------

let indexPromise;
function loadIndex() {
  indexPromise ||= fetch(chrome.runtime.getURL("data/profiles/index.json"))
    .then((r) => r.json())
    .catch(() => ({ people: [] }));
  return indexPromise;
}

async function findInCollection(name) {
  const n = normalizeName(name);
  const { people } = await loadIndex();
  const entry = people.find((p) => [p.name, ...(p.aliases || [])].some((a) => normalizeName(a) === n));
  if (!entry) return null;
  return fetch(chrome.runtime.getURL(`data/profiles/${entry.id}.json`)).then((r) => r.json());
}

// ---------- lookup + generate ----------

// The reader's own generated profile wins over the collection's (they asked
// for it explicitly); the curator's hand-picked quotes and claims always show.
async function lookup(name) {
  const person = await findInCollection(name);
  const canonical = person?.name || name;
  const [generated, { rtApiKey }] = await Promise.all([
    getGenerated(canonical),
    chrome.storage.local.get({ rtApiKey: "" }),
  ]);
  const hasKey = !!rtApiKey;
  const mine = person?.mine || null;
  if (generated) return { name: canonical, ai: generated, mine, source: "generated", hasKey };
  if (person) return { name: canonical, ai: person.ai, mine, source: "collection", hasKey };
  return { name, ai: null, mine: null, source: "none", hasKey };
}

async function generate(name, context, depth = "deep", onProgress) {
  const { rtApiKey, rtLenses, rtFocus } = await chrome.storage.local.get({
    rtApiKey: "",
    rtLenses: DEFAULT_LENSES,
    rtFocus: "",
  });
  if (!rtApiKey) {
    const err = new Error("Generating a profile uses your own Anthropic API key. Add one on the options page.");
    err.code = "no-key";
    throw err;
  }

  onProgress(depth === "quick" ? "Getting a quick take…" : "Searching their public writing (1–2 minutes)…");
  const person = await findInCollection(name);
  const canonical = person?.name || name;
  const ai = await research((body) => callClaude(rtApiKey, body), {
    system: systemPrompt(rtLenses, rtFocus, depth),
    depth,
    user: userPrompt(canonical, { hint: person?.hint, context, claims: person?.mine?.claims, quotes: person?.mine?.quotes }),
    onProgress,
  });
  await chrome.storage.local.set({ [genKey(canonical)]: { ...ai, focus: { lenses: rtLenses, extra: rtFocus } } });
  return lookup(name);
}

// Generated profiles are kept until the reader clears them on the options page.
const genKey = (name) => "profile:" + normalizeName(name);
async function getGenerated(name) {
  const k = genKey(name);
  return (await chrome.storage.local.get(k))[k] || null;
}

async function callClaude(apiKey, body) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      // Requests come from a chrome-extension:// origin, which the API treats as a browser.
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).error?.message || "";
    } catch {}
    const err = new Error(
      res.status === 401
        ? "The API key was rejected. Check it on the options page."
        : res.status === 429
          ? "Rate limited by the API. Wait a moment and try again."
          : `API error ${res.status}${detail ? `: ${detail}` : ""}`,
    );
    if (res.status === 401) err.code = "no-key";
    throw err;
  }
  return res.json();
}
