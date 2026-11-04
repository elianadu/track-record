#!/usr/bin/env node
// Collects AI profiles for the people in data/profiles/ and writes them into
// each file's "ai" section. The "mine" section (your own quotes, notes, and
// hand-checked claims) is never touched. A profile being replaced is archived
// to data/profiles/archive/<id>/ first, so nothing collected is ever lost.
//
//   node scripts/collect.mjs                 collect everyone who has no AI profile yet
//   node scripts/collect.mjs trump bores     (re)collect these people, by id
//   node scripts/collect.mjs --all           re-collect everyone
//   node scripts/collect.mjs --add "Name" --hint "who they are" [--alias "Surname"]...
//                                            add a new person (then collect them)
//   node scripts/collect.mjs --index         just rebuild data/profiles/index.json
//
// When you edit someone's "mine" section by hand, update its "updatedAt" date
// and run --index so the "Everyone evaluated" page shows it.
//
// Options: --focus "extra focus for the research"   (added to each person's own "focus")
//          --lenses track-record,tone,...           (defaults: see LENSES in src/research.js)
//
// Needs ANTHROPIC_API_KEY (or an `ant auth login` profile).

import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_LENSES, LENSES, MODEL, research, systemPrompt, userPrompt } from "../src/research.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "data", "profiles");
const CONCURRENCY = 3;

const args = parseArgs(process.argv.slice(2));

if (args.add) addPerson(args.add, args.hint, args.alias);
if (!args.index) await collect();
writeIndex();

// ---------- collecting ----------

async function collect() {
  const people = loadPeople();
  let targets;
  if (args.all) targets = people;
  else if (args.ids.length) {
    const unknown = args.ids.filter((id) => !people.some((p) => p.id === id));
    if (unknown.length) die(`No profile with id: ${unknown.join(", ")}. Ids are the file names in data/profiles/.`);
    targets = people.filter((p) => args.ids.includes(p.id));
  } else if (args.add) targets = people.filter((p) => p.id === slug(args.add));
  else targets = people.filter((p) => !p.ai);

  if (!targets.length) return console.log("Everyone already has a profile. Pass ids or --all to re-collect.");

  const lenses = args.lenses || DEFAULT_LENSES;
  const badLens = lenses.filter((l) => !LENSES.some((x) => x.id === l));
  if (badLens.length) die(`Unknown lens: ${badLens.join(", ")}. Choose from: ${LENSES.map((l) => l.id).join(", ")}`);

  const client = new Anthropic();
  console.log(`Collecting ${targets.length} with ${MODEL}, ${CONCURRENCY} at a time. Each takes a minute or two.\n`);

  let failed = 0;
  const queue = [...targets];
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let p; (p = queue.shift()); ) {
        try {
          const extra = [p.focus, args.focus].filter(Boolean).join("; ");
          const ai = await research((body) => client.messages.create(body), {
            system: systemPrompt(lenses, extra),
            user: userPrompt(p.name, { hint: p.hint, claims: p.mine?.claims, quotes: p.mine?.quotes }),
          });
          save(p, { ...ai, focus: { lenses, extra } });
          report(p, ai);
        } catch (e) {
          failed++;
          console.log(`✗ ${p.name}: ${e.message}`);
        }
      }
    }),
  );
  if (failed) {
    console.log(`\n${failed} failed. Run "node scripts/collect.mjs" again to retry them (it picks up anyone still missing a profile).`);
    process.exitCode = 1;
  }
}

function report(p, ai) {
  if (!ai.found) return console.log(`– ${p.name}: not enough public material found`);
  const verified = ai.quotes.filter((q) => q.verified).length;
  console.log(
    `✓ ${p.name.padEnd(18)} ${ai.rating.padEnd(18)} ${ai.quotes.length} quotes (${verified} matched word-for-word)` +
      `, ${ai.traits.length} traits, ${ai.claims.length} claims checked${ai.dropped ? `, ${ai.dropped} dropped` : ""}`,
  );
}

// ---------- files ----------

function loadPeople() {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")));
}

// Re-reads the file right before writing so hand edits made to "mine" while
// a collection was running are kept.
function save(p, ai) {
  const file = path.join(DIR, `${p.id}.json`);
  const current = JSON.parse(fs.readFileSync(file, "utf8"));
  if (current.ai) {
    const archive = path.join(DIR, "archive", p.id);
    fs.mkdirSync(archive, { recursive: true });
    const stamp = (current.ai.collectedAt || new Date().toISOString()).replace(/[:.]/g, "-");
    fs.writeFileSync(path.join(archive, `${stamp}.json`), JSON.stringify(current.ai, null, 2) + "\n");
  }
  fs.writeFileSync(file, JSON.stringify({ ...current, ai }, null, 2) + "\n");
}

function addPerson(name, hint = "", aliases = []) {
  const id = slug(name);
  const file = path.join(DIR, `${id}.json`);
  if (fs.existsSync(file)) return console.log(`${name} is already in the collection (${id}).`);
  const person = {
    id,
    name,
    aliases: [...new Set([name, ...aliases])],
    hint,
    focus: "",
    mine: {
      identity: "",
      summary: "",
      rating: null,
      ratingReason: "",
      updatedAt: new Date().toISOString().slice(0, 10),
      note: "",
      noteSource: "",
      quotes: [],
      claims: [],
    },
    ai: null,
  };
  fs.writeFileSync(file, JSON.stringify(person, null, 2) + "\n");
  console.log(`Added ${name} as data/profiles/${id}.json`);
}

// The extension reads this to match a highlighted name without loading every
// file, and the "Everyone evaluated" page reads it to list the collection.
function writeIndex() {
  const people = loadPeople()
    .map((p) => {
      const m = p.mine || {};
      const evaluated = !!(m.summary || m.quotes?.length || m.claims?.length || p.ai?.found);
      // Last updated: the later of your own edits and the last AI collection.
      const updated = [m.updatedAt, p.ai?.collectedAt?.slice(0, 10)].filter(Boolean).sort().pop() || null;
      return {
        id: p.id,
        name: p.name,
        aliases: p.aliases || [],
        identity: m.identity || p.ai?.identity || "",
        rating: m.rating || p.ai?.rating || null,
        evaluated,
        updated,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  fs.writeFileSync(path.join(DIR, "index.json"), JSON.stringify({ people }, null, 2) + "\n");
}

// ---------- helpers ----------

function parseArgs(argv) {
  const out = { ids: [], alias: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i] ?? die(`${a} needs a value`);
    if (a === "--all") out.all = true;
    else if (a === "--index") out.index = true;
    else if (a === "--add") out.add = val();
    else if (a === "--hint") out.hint = val();
    else if (a === "--alias") out.alias.push(val());
    else if (a === "--focus") out.focus = val();
    else if (a === "--lenses") out.lenses = val().split(",").map((s) => s.trim());
    else if (a.startsWith("--")) die(`Unknown option ${a}`);
    else out.ids.push(a);
  }
  return out;
}

function slug(name) {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}
