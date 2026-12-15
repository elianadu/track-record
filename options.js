import { DEFAULT_LENSES, LENSES } from "./src/research.js";

const $ = (id) => document.getElementById(id);

// ---------- focus ----------

chrome.storage.local.get({ rtLenses: DEFAULT_LENSES, rtFocus: "" }, ({ rtLenses, rtFocus }) => {
  for (const lens of LENSES) {
    const label = document.createElement("label");
    label.className = "check";
    label.innerHTML = `<input type="checkbox" value="${lens.id}"> <span><strong></strong><br><small></small></span>`;
    label.querySelector("strong").textContent = lens.label;
    label.querySelector("small").textContent = lens.prompt[0].toUpperCase() + lens.prompt.slice(1) + ".";
    label.querySelector("input").checked = rtLenses.includes(lens.id);
    label.querySelector("input").addEventListener("change", saveLenses);
    $("lenses").append(label);
  }
  $("focus").value = rtFocus;
});

function saveLenses() {
  const rtLenses = [...document.querySelectorAll("#lenses input:checked")].map((i) => i.value);
  chrome.storage.local.set({ rtLenses }, () => flash("focusStatus", "Saved."));
}

$("focus").addEventListener("change", () =>
  chrome.storage.local.set({ rtFocus: $("focus").value.trim() }, () => flash("focusStatus", "Saved.")),
);

$("resetFocus").addEventListener("click", () => {
  chrome.storage.local.set({ rtLenses: DEFAULT_LENSES, rtFocus: "" }, () => {
    for (const i of document.querySelectorAll("#lenses input")) i.checked = DEFAULT_LENSES.includes(i.value);
    $("focus").value = "";
    flash("focusStatus", "Back to defaults.");
  });
});

// ---------- the reader's own reads ----------

chrome.storage.local.get({ rtAskFirst: true }, ({ rtAskFirst }) => {
  $("askFirst").checked = rtAskFirst;
});
$("askFirst").addEventListener("change", () => {
  chrome.storage.local.set({ rtAskFirst: $("askFirst").checked }, () => flash("readsStatus", "Saved."));
});

function renderReads() {
  chrome.storage.local.get({ rtReads: {} }, ({ rtReads }) => {
    const reads = Object.values(rtReads);
    const given = reads.filter((r) => r.choice !== "skip");
    const agreed = given.filter((r) => r.choice === r.tool).length;
    $("readsInfo").textContent = given.length
      ? `You've given ${given.length} read${given.length === 1 ? "" : "s"} and matched Track Record's rating on ${agreed}.`
      : "You haven't given any reads yet.";
  });
}
renderReads();
chrome.storage.onChanged.addListener((changes) => changes.rtReads && renderReads());

$("copyReads").addEventListener("click", () => {
  chrome.storage.local.get({ rtReads: {} }, async ({ rtReads }) => {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = Object.values(rtReads).map((r) => [r.name, r.choice, r.tool, r.at].map(cell).join(","));
    await navigator.clipboard.writeText(["name,your_read,track_record,at", ...rows].join("\n"));
    flash("readsStatus", "Copied.");
  });
});

$("clearReads").addEventListener("click", () => {
  chrome.storage.local.set({ rtReads: {} }, () => flash("readsStatus", "Cleared."));
});

// ---------- API key ----------

chrome.storage.local.get({ rtApiKey: "" }, ({ rtApiKey }) => {
  $("key").value = rtApiKey;
  $("keyStatus").textContent = rtApiKey ? "A key is saved." : "No key saved.";
});

$("save").addEventListener("click", () => {
  const rtApiKey = $("key").value.trim();
  chrome.storage.local.set({ rtApiKey }, () => {
    $("keyStatus").textContent = rtApiKey ? "Saved." : "Key removed.";
  });
});

// ---------- generated profiles ----------

function countProfiles() {
  chrome.storage.local.get(null, (all) => {
    const n = Object.keys(all).filter((k) => k.startsWith("profile:")).length;
    $("cacheInfo").textContent = n
      ? `You've generated ${n} profile${n === 1 ? "" : "s"}. They're kept until you clear them, and they replace the collection's profile for that person.`
      : "You haven't generated any profiles.";
  });
}
countProfiles();

$("clear").addEventListener("click", () => {
  chrome.storage.local.get(null, (all) => {
    chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith("profile:")), countProfiles);
  });
});

function flash(id, text) {
  $(id).textContent = text;
  clearTimeout(flash[id]);
  flash[id] = setTimeout(() => ($(id).textContent = ""), 1500);
}

// ---------- conversations ----------

function getChats(cb) {
  chrome.storage.local.get(null, (all) => {
    cb(Object.entries(all).filter(([k]) => k.startsWith("chat:")));
  });
}

function renderChats() {
  getChats((chats) => {
    $("chatsInfo").textContent = chats.length
      ? `Saved: ${chats.map(([, c]) => `${c.name} (${Math.floor(c.messages.length / 2)})`).join(", ")}.`
      : "No saved conversations.";
  });
}
renderChats();
chrome.storage.onChanged.addListener((changes) => Object.keys(changes).some((k) => k.startsWith("chat:")) && renderChats());

$("copyChats").addEventListener("click", () => {
  getChats(async (chats) => {
    const text = chats.map(([, c]) =>
      [`# ${c.name}`, ...c.messages.map((m) => `${m.role === "user" ? "You" : "Claude"}: ${m.text}`)].join("\n\n"),
    );
    const note = "Claude's answers are AI-generated by Claude Sonnet 5, which may have its own biases. Learn about this model: https://anthropic.com/claude-sonnet-5-system-card";
    await navigator.clipboard.writeText([note, ...text].join("\n\n---\n\n"));
    flash("chatsStatus", "Copied.");
  });
});

$("clearChats").addEventListener("click", () => {
  getChats((chats) => {
    chrome.storage.local.remove(chats.map(([k]) => k), () => flash("chatsStatus", "Cleared."));
  });
});

// ---------- error reports ----------

function reportLine(r) {
  const when = new Date(r.at).toLocaleString();
  return `${r.name} (${r.source || "unknown source"}${r.rating ? `, rated ${r.rating}` : ""}) — ${when}\nOn: ${r.page}\n${r.kind ? `${r.kind}: ` : ""}${r.text}`;
}

function renderReports() {
  chrome.storage.local.get({ rtReports: [] }, ({ rtReports }) => {
    const list = $("reports");
    list.replaceChildren();
    if (!rtReports.length) {
      const li = document.createElement("li");
      li.className = "meta";
      li.textContent = "No reports yet.";
      list.append(li);
      return;
    }
    for (const r of rtReports) {
      const li = document.createElement("li");
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = `${r.name} · ${new Date(r.at).toLocaleString()} · ${r.page}`;
      const text = document.createElement("div");
      text.className = "text";
      text.textContent = (r.kind ? `${r.kind}: ` : "") + r.text;
      li.append(meta, text);
      list.append(li);
    }
  });
}
renderReports();
chrome.storage.onChanged.addListener((changes) => changes.rtReports && renderReports());

$("copyReports").addEventListener("click", () => {
  chrome.storage.local.get({ rtReports: [] }, async ({ rtReports }) => {
    await navigator.clipboard.writeText(rtReports.map(reportLine).join("\n\n---\n\n"));
    flash("reportStatus", "Copied.");
  });
});

$("clearReports").addEventListener("click", () => {
  chrome.storage.local.set({ rtReports: [] }, () => flash("reportStatus", "Cleared."));
});
