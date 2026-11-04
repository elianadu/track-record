# Track Record (prototype v0.4)

A Chrome extension: highlight a person's name on any page, click the **Track record** button that appears (or right-click → *Track record for "…"*), and a card opens with:

- **Who they are**: a few sentences covering everything they're known for, not just one topic.
- **Your read, then a reliability rating** on a five-step scale (highly reliable → highly unreliable). The card asks what you make of the evidence first (skippable, and can be turned off in options), then shows the rating, why, how strong the evidence is, and what the label means. The rule is on the methodology page.
- **In their words**: quotes that stand on their own and represent their views across topics. Each links to its source, opened at the exact words.
- **Claims checked**: specific, checkable claims they've made, what actually happened, and links to the claim and the evidence. Resolved claims come first.
- **Ask about them**: with your own API key, a conversation with Claude about the card, one per person, saved in this browser (`chat:<name>` in `chrome.storage.local`). It appears after you've given your read or skipped it. Claude.ai history isn't available to third-party apps, so use **Copy conversation** to take one elsewhere.

Profiles come from a **collection bundled with the extension**, so reading them is free and needs no API key. Anyone who adds their own Anthropic API key can also **Generate** a profile for a name that isn't in the collection, or a fresh one for a name that is. Generated profiles are saved in that reader's browser and take priority over the collection's for that person.

## Load it

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this folder.
2. Open `demo/article.html`, then highlight a name. For local files, turn on **Allow access to file URLs** in the extension's Details.

After changing any file, hit the reload icon on the extension card and refresh the page.

## The collection: `data/profiles/`

Each person has one file, e.g. `data/profiles/cotra.json`:

```jsonc
{
  "id": "cotra",
  "name": "Ajeya Cotra",
  "aliases": ["Ajeya Cotra", "Cotra"],   // highlighted text must match one of these (case-insensitive)
  "hint": "AI timelines researcher…",    // tells the research which person you mean
  "focus": "",                           // extra research focus just for this person
  "mine": {                              // YOURS: the collect script never touches this
    "identity": "One line under the name",
    "summary": "A few sentences on who they are",
    "note": "", "noteSource": "",        // optional callout, e.g. a fact-checker scorecard
    "ratingBasis": "",                   // optional: the independently kept record behind the rating; makes the evidence "strong"
    "quotes": [ { "text": "…", "url": "https://…", "source": "…", "date": "2024-05", "topic": "Trade", "lenses": ["tone"], "note": "" } ],
    "claims": [ { "text": "…", "made": "2024-12", "outcome": "incorrect", "note": "what actually happened", "source": "https://where-they-said-it", "checkSource": "https://evidence" } ]
  },
  "ai": { … }                            // written by scripts/collect.mjs
}
```

Your summary takes the place of the AI's. Your quotes come first, and your claims are listed alongside the AI's. Both are given to Claude when it collects a profile: your claims count as authoritative evidence for the rating, and it's told not to repeat your quotes. `outcome` is `correct`, `incorrect`, `partial`, or `open`.

### Collecting

```sh
npm install
export ANTHROPIC_API_KEY=sk-ant-…
node scripts/collect.mjs                      # everyone without an AI profile yet
node scripts/collect.mjs trump bores          # re-collect specific people (ids = file names)
node scripts/collect.mjs --all                # re-collect everyone
node scripts/collect.mjs --add "Name" --hint "who they are" --alias "Surname"
node scripts/collect.mjs --focus "AI and jobs" --lenses track-record,policy
```

This uses Claude Sonnet (`claude-sonnet-5`) with web search and web fetch, 3 people at a time, a minute or two each. Before a profile is replaced, the old one is copied to `data/profiles/archive/<id>/`, so nothing collected is lost. The script prints each person's rating and how many quotes matched their sources word-for-word. Read through new profiles before shipping them.

**Quotes and claims are checked.** A quote is dropped if its URL isn't a page Claude actually fetched or saw in search results, and any tendency left with no quotes is dropped too. Quotes linking to an X post are checked against the post through X's public embed service, which needs no key: they're labelled *confirmed on X*, labelled *not confirmed* if the account can't be tied to the person or the post can't be read, or dropped if the words don't match. Run `node scripts/check-x-quotes.mjs` to check hand-picked X quotes the same way. A claim is dropped unless both its source and its evidence are pages Claude actually saw. Quotes found word-for-word in the fetched page link straight to those words. Others are labelled *not matched word-for-word*.

## Focus ("lenses")

`LENSES` in `src/research.js` is the list of things a reader can care about:

- Predictions and track record
- Changes of mind
- Tone and rhetoric
- Expertise and blind spots
- Policy positions (off by default)

Every collected quote is tagged with the lenses it speaks to. On the options page, readers tick what matters to them; that reorders quotes on every card for free, and it steers the research when they generate a profile themselves. There's also a free-text "anything else" field.

## Code map

- `src/research.js`: the prompt, lenses, research loop, and quote checking. Shared by the extension and the collect script, so they can't drift apart.
- `src/background.js`: answers lookups from the collection, and runs Generate with the reader's key.
- `src/content.js`, `src/styles.js`: the selection button and the card.
- `src/eta.js`: the live time estimate shown while generating, calibrated from this browser's past runs.
- `options.html`, `options.js`: focus settings, API key, clearing generated profiles, and error reports.
- `methodology.html`: how cards are made and where they fall short (the card's "?" button).
- `people.html`, `people.js`: everyone in the collection, with rating and last-updated date, read from `data/profiles/index.json`.

Known limits: Claude can't browse X, so posts only appear when they're linked or quoted somewhere it can read. Checked claims still need sources Claude actually saw, so X posts can back quotes but not claims. The rating is Claude's judgement and can be wrong.
