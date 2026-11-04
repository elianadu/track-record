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

// ---------- error reports ----------

function reportLine(r) {
  const when = new Date(r.at).toLocaleString();
  return `${r.name} (${r.source || "unknown source"}${r.rating ? `, rated ${r.rating}` : ""}) — ${when}\nOn: ${r.page}\n${r.text}`;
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
      text.textContent = r.text;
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
