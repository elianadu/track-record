# Track Record (prototype v0.1)

A static Chrome extension that finds the names of tracked people on any page and puts a small dot after the first mention. Clicking the dot opens a card with their reliability score, why it came out that way, and every claim behind it — a claim can be from a professional forecaster or just something someone said publicly; vague claims are allowed too, they just count for less (see `specificity` below).

## Load it

1. Open `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and pick this folder.
3. Open `demo/article.html`. For local files, click **Details** on the extension and turn on **Allow access to file URLs** (or run `python3 -m http.server` in this folder and visit `localhost:8000/demo/article.html`).

After changing any file, hit the reload icon on the extension card and refresh the page.

## Your data workflow

1. Edit `data/claims.json`. It currently holds **sample data: fictional people, illustrative outcomes**. Replace it with your hand-picked claims and set `"sample": false`.
2. Run `python3 scripts/score.py`. It validates the file and writes `data/scored.json`, which is the only file the extension reads.
3. Reload the extension.

Claim fields: `id`, `figure`, `text`, `made` and `resolves` (`YYYY-MM`), `outcome` (`correct`, `incorrect`, `partial`, `open`), optional `probability` (0–1, their stated confidence the claim is true), optional `specificity` (0–1, how concrete/falsifiable the claim was — defaults to 1.0; a vague vibe-check claim might be 0.4, a numeric benchmark target might be 0.9), `note` (why you resolved it that way), `source`.

Aliases are matched as whole words, case-insensitively, longest first. Use surnames alone only if they're distinctive.

## Scoring

Each person gets scored on five 0–1 axes, computed by `scripts/score.py` into `data/scored.json`:

- **Accuracy** — (held + half of partial) / resolved.
- **Calibration** — how good their Brier score is (needs 3+ resolved claims with a stated `probability`).
- **Specificity-weighted accuracy** — accuracy, but each claim is weighted by its `specificity`, so vague claims count less.
- **Recency-weighted accuracy** — accuracy, but claims that resolved more recently count more (3-year half-life).
- **Evidence** — how many resolved claims back the score at all (maxes out at 10).

The card combines these into one **reliability** score, but the weighting is yours: open the extension's **options page** (right-click the extension icon → Options, or the "Adjust weights" link in any card) to drag each axis's weight up or down. Changes apply immediately, everywhere — no need to re-run the scorer. A card always shows the raw value of every axis and how much it contributed, so the number is never a black box. A reliability score only appears once a person has 3+ resolved claims; open claims are shown but never scored.

## Design knobs

- `FIRST_MENTION_ONLY` and `MIN_RESOLVED` at the top of `src/content.js`.
- `RECENCY_HALF_LIFE_YEARS` and `EVIDENCE_TARGET` at the top of `scripts/score.py`.
- The five axes themselves (labels, descriptions, and the composite formula) live in `src/axes.js`, shared by the content script and the options page.
- Colours and type are tokens at the top of `src/styles.js` (light and dark).
- The dot and the card popup live in shadow DOM, so host pages can't restyle them. The dotted-underline name itself is plain inline text, styled directly in `src/content.js`.
