#!/usr/bin/env node
// Checks hand-picked quotes and claims that link to X posts against the posts
// themselves, using X's public embed service. Needs no API key and changes no files.
//
//   node scripts/check-x-quotes.mjs            check every profile
//   node scripts/check-x-quotes.mjs trump      check these people, by id

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkXPosts, verifyQuotes, xPostUrl } from "../src/research.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "profiles");
const ids = process.argv.slice(2);
const files = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith(".json") && f !== "index.json" && (!ids.length || ids.includes(f.slice(0, -5))));

let checked = 0;
let problems = 0;
for (const f of files) {
  const person = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
  const quotes = (person.mine?.quotes || []).filter((q) => xPostUrl(q.url));
  if (!quotes.length) continue;
  const posts = await checkXPosts(quotes);
  for (const q of quotes) {
    checked++;
    const [result] = verifyQuotes({ name: person.name, quotes: [q] }, new Map(), posts).quotes;
    const status = !result ? "NOT FOUND IN POST" : result.confirmedOnX ? "confirmed" : "NOT CONFIRMED";
    if (status !== "confirmed") problems++;
    console.log(`${person.id}: ${status}\n  ${q.url}\n  "${q.text.slice(0, 90)}"${result?.unverifiedReason ? `\n  ${result.unverifiedReason}` : ""}`);
  }
}
// Claims paraphrase, so their linked posts can't be matched word for word. Print
// each post so a person can compare it with the claim.
for (const f of files) {
  const person = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
  for (const claim of person.mine?.claims || []) {
    for (const url of new Set([claim.source, claim.checkSource].filter((u) => xPostUrl(u)))) {
      const post = (await checkXPosts([{ url }])).get(url);
      if (!post) problems++;
      console.log(`${person.id}: claim links to ${post ? `a post by @${post.handle} (${post.date})` : "A POST THAT COULDN'T BE READ"}\n  ${url}\n  Claim: ${claim.text}${post ? `\n  Post:  ${post.text}` : ""}`);
    }
  }
}
console.log(`${checked} hand-picked X quote${checked === 1 ? "" : "s"} checked, ${problems} with problems.`);
process.exit(problems ? 1 : 0);
