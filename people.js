// Lists the bundled collection (data/profiles/index.json) and any profiles
// the reader generated themselves (chrome.storage, keys "profile:<name>").

const RATING = {
  "highly-reliable": ["Highly reliable", 1],
  "somewhat-reliable": ["Somewhat reliable", 2],
  uncertain: ["Uncertain", 3],
  "somewhat-unreliable": ["Somewhat unreliable", 4],
  "highly-unreliable": ["Highly unreliable", 5],
};

function el(tag, { dataset, ...attrs } = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, attrs);
  Object.assign(e.dataset, dataset);
  e.append(...children.filter((c) => c != null));
  return e;
}

function ratingCell(rating, evaluated = true) {
  const r = RATING[rating];
  if (r) return el("td", {}, el("span", { className: `rtag r${r[1]}`, textContent: r[0] }));
  return el("td", {}, el("span", { className: "pending", textContent: evaluated ? "No rating" : "Not evaluated yet" }));
}

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function personRow(name, identity, rating, evaluated, when) {
  return el(
    "tr",
    { dataset: { search: `${name} ${identity}`.toLowerCase() } },
    el("td", {}, el("div", { className: "who", textContent: name }), identity ? el("div", { className: "id", textContent: identity }) : null),
    ratingCell(rating, evaluated),
    el("td", { className: "when", textContent: fmtDate(when) }),
  );
}

fetch(chrome.runtime.getURL("data/profiles/index.json"))
  .then((r) => r.json())
  .then(({ people }) => {
    const body = document.getElementById("people");
    // Someone with no evidence yet isn't "evaluated", so they aren't listed.
    for (const p of people.filter((x) => x.evaluated)) body.append(personRow(p.name, p.identity, p.rating, p.evaluated, p.updated));
  });

document.getElementById("filter").addEventListener("input", (e) => {
  const q = e.target.value.trim().toLowerCase();
  let shown = 0;
  for (const tr of document.querySelectorAll("#people tr")) {
    tr.hidden = q && !tr.dataset.search.includes(q);
    if (!tr.hidden) shown++;
  }
  document.getElementById("noMatch").hidden = shown > 0;
});

chrome.storage.local.get(null, (all) => {
  const body = document.getElementById("generated");
  const gen = Object.entries(all).filter(([k]) => k.startsWith("profile:"));
  if (!gen.length) {
    body.append(el("tr", {}, el("td", { className: "empty", colSpan: 3, textContent: "None yet." })));
    return;
  }
  for (const [, p] of gen.sort((a, b) => (b[1].collectedAt || "").localeCompare(a[1].collectedAt || ""))) {
    const kind = p.depth === "quick" ? "Quick take" : "Deep dive";
    body.append(personRow(p.name || "Unknown", [kind, p.identity].filter(Boolean).join(" · "), p.rating, !!p.found, p.collectedAt));
  }
});
