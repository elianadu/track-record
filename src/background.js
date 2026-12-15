// Track Record — background service worker.
// Answers lookups from the bundled collection (data/profiles/) for free. When
// a name isn't there, or the reader wants a fresh take, "Generate" researches
// it with the reader's own API key and saves the result in their browser.

import {
  cardForChat,
  chatBody,
  chatReply,
  chatSystemPrompt,
  DEFAULT_LENSES,
  MODEL,
  normalizeName,
  readMessageStream,
  research,
  systemPrompt,
  userPrompt,
} from "./research.js";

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
  if (msg.type === "rt-chat-clear") chrome.storage.local.remove(chatKey(msg.name));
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
  if (port.name === "rt-chat") {
    port.onMessage.addListener(async (msg) => {
      try {
        const reply = await chat(msg.name, msg.text, (event) => safePost(port, event));
        safePost(port, { type: "done", ...reply });
      } catch (e) {
        safePost(port, { type: "error", message: e.message || String(e), code: e.code });
      }
    });
    return;
  }
  if (port.name !== "rt-lookup") return;
  port.onMessage.addListener(async (msg) => {
    try {
      const result =
        msg.action === "generate"
          ? await generate(
              msg.name,
              msg.context,
              msg.depth,
              (stage) => safePost(port, { type: "progress", stage }),
              (activity) => safePost(port, { type: "activity", ...activity }),
            )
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
  const chatLog = (await getChat(canonical)).messages;
  if (generated) return { name: canonical, ai: generated, mine, source: "generated", hasKey, chat: chatLog, chatModel: MODEL };
  if (person) return { name: canonical, ai: person.ai, mine, source: "collection", hasKey, chat: chatLog, chatModel: MODEL };
  return { name, ai: null, mine: null, source: "none", hasKey, chat: chatLog, chatModel: MODEL };
}

// ---------- chat ----------

// One conversation per person, kept in this browser until the reader clears it.
// A question and its answer are saved together when the answer finishes, so a
// failed request leaves nothing half-saved.
const chatKey = (name) => "chat:" + normalizeName(name);
async function getChat(name) {
  const k = chatKey(name);
  return (await chrome.storage.local.get(k))[k] || { name, messages: [] };
}

async function chat(name, text, onEvent) {
  const { rtApiKey } = await chrome.storage.local.get({ rtApiKey: "" });
  if (!rtApiKey) {
    const err = new Error("Asking questions uses your own Anthropic API key. Add one on the options page.");
    err.code = "no-key";
    throw err;
  }
  const r = await lookup(name);
  const system = chatSystemPrompt(cardForChat(r));
  // Past turns are replayed as plain text, which keeps saved conversations small.
  const messages = [...r.chat.map((m) => ({ role: m.role, content: m.text })), { role: "user", content: text }];

  const watch = (event) => {
    if (event.type === "content_block_start" && event.content_block?.type === "server_tool_use") {
      onEvent({ type: "searching" });
    } else if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
      onEvent({ type: "delta", text: event.delta.text });
    }
  };
  const turn = [];
  let response;
  for (let i = 0; i <= 5; i++) {
    response = await callClaude(
      rtApiKey,
      chatBody(system, turn.length ? [...messages, { role: "assistant", content: turn }] : messages),
      watch,
    );
    turn.push(...response.content);
    if (response.stop_reason !== "pause_turn") break;
  }
  if (response.stop_reason === "refusal") throw new Error("Claude declined to answer that.");
  if (response.stop_reason === "pause_turn") throw new Error("That took too long. Try again.");
  const reply = chatReply(turn);
  if (!reply.text) throw new Error("Claude didn't return an answer. Try again.");
  if (response.stop_reason === "max_tokens") reply.text += " […cut off]";

  const at = new Date().toISOString();
  const saved = [
    ...r.chat,
    { role: "user", text, at },
    { role: "assistant", text: reply.text, sources: reply.sources, at },
  ];
  await chrome.storage.local.set({ [chatKey(r.name)]: { name: r.name, updatedAt: at, messages: saved } });
  return reply;
}

// Past run lengths per depth, so the card's time estimate fits this browser.
const TIMINGS_KEPT = 10;
async function saveTiming(depth, run) {
  const { rtTimings } = await chrome.storage.local.get({ rtTimings: {} });
  rtTimings[depth] = [...(rtTimings[depth] || []), run].slice(-TIMINGS_KEPT);
  await chrome.storage.local.set({ rtTimings });
}

async function generate(name, context, depth = "deep", onProgress, onActivity = () => {}) {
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

  onProgress(depth === "quick" ? "Getting a quick take…" : "Searching their public writing…");
  const person = await findInCollection(name);
  const canonical = person?.name || name;
  // Live progress: a tool call means it's still researching, and the text after
  // the last tool call is the profile being written.
  const startedAt = Date.now();
  let writingAt = 0;
  let chars = 0;
  let lastPost = 0;
  const watch = (event) => {
    const now = Date.now();
    if (event.type === "content_block_start" && event.content_block?.type === "server_tool_use") {
      writingAt = 0;
      chars = 0;
      const kind = { web_search: "search", web_fetch: "fetch" }[event.content_block.name];
      onActivity({ kind: kind || "tool", chars: 0 });
    } else if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
      writingAt ||= now;
      chars += event.delta.text.length;
      if (now - lastPost > 250) {
        lastPost = now;
        onActivity({ kind: "writing", chars });
      }
    }
  };

  const ai = await research((body) => callClaude(rtApiKey, body, watch), {
    system: systemPrompt(rtLenses, rtFocus, depth),
    depth,
    user: userPrompt(canonical, { hint: person?.hint, context, claims: person?.mine?.claims, quotes: person?.mine?.quotes }),
    onProgress,
  });
  const endedAt = Date.now();
  await saveTiming(depth, {
    researchMs: (writingAt || endedAt) - startedAt,
    writeMs: writingAt ? endedAt - writingAt : 0,
    chars,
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

async function callClaude(apiKey, body, onEvent) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      // Requests come from a chrome-extension:// origin, which the API treats as a browser.
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({ ...body, stream: true }),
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
  return readMessageStream(res.body, onEvent);
}
