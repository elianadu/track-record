#!/usr/bin/env python3
"""Offline scorer for the Track Record prototype.

Reads data/claims.json (hand-authored), validates it, and writes
data/scored.json, which is the only file the extension reads.

Every figure gets a set of 0-1 "axes" (see AXES below) instead of one
opaque number. The extension combines these into a single reliability
score at render time, using weights you can adjust on the options page —
so re-weighting doesn't require re-running this script.

  - accuracy            = (correct + 0.5 * partial) / resolved
  - calibration         = how good the Brier score is (1 - brier / 0.25,
                           clamped at 0); needs >= MIN_BRIER_CLAIMS
                           resolved claims with a stated probability
  - specificityAccuracy = accuracy, but each claim is weighted by how
                           concrete/falsifiable it was (its `specificity`,
                           0-1, default 1.0) — vague claims count less
  - recencyAccuracy     = accuracy, but each claim is weighted by how
                           recently it resolved (exponential decay,
                           RECENCY_HALF_LIFE_YEARS)
  - evidence            = min(1, resolved / EVIDENCE_TARGET) — how much
                           evidence backs the other axes

Open claims are shown but never scored.
"""
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "claims.json"
OUT = ROOT / "data" / "scored.json"

OUTCOMES = {"correct", "incorrect", "partial", "open"}
OUTCOME_SCORE = {"correct": 1.0, "partial": 0.5, "incorrect": 0.0}
MIN_BRIER_CLAIMS = 3
RECENCY_HALF_LIFE_YEARS = 3
EVIDENCE_TARGET = 10


def validate(data):
    errors = []
    fig_ids = [f["id"] for f in data["figures"]]
    if len(fig_ids) != len(set(fig_ids)):
        errors.append("duplicate figure ids")
    claim_ids = [c.get("id") for c in data["claims"]]
    if len(claim_ids) != len(set(claim_ids)):
        errors.append("duplicate claim ids")
    for c in data["claims"]:
        cid = c.get("id", "<no id>")
        if c.get("figure") not in fig_ids:
            errors.append(f"{cid}: unknown figure {c.get('figure')!r}")
        if c.get("outcome") not in OUTCOMES:
            errors.append(f"{cid}: outcome must be one of {sorted(OUTCOMES)}")
        p = c.get("probability")
        if p is not None and not (0 <= p <= 1):
            errors.append(f"{cid}: probability must be between 0 and 1")
        s = c.get("specificity")
        if s is not None and not (0 <= s <= 1):
            errors.append(f"{cid}: specificity must be between 0 and 1")
        for key in ("text", "made", "resolves"):
            if not c.get(key):
                errors.append(f"{cid}: missing {key}")
    return errors


def parse_ym(s):
    y, _, m = str(s).partition("-")
    return date(int(y), int(m) if m else 1, 1)


def years_between(a, b):
    return (b - a).days / 365.25


def weighted_accuracy(claims, weight_fn):
    num = sum(weight_fn(c) * OUTCOME_SCORE[c["outcome"]] for c in claims)
    den = sum(weight_fn(c) for c in claims)
    return round(num / den, 3) if den > 0 else None


def score(claims, today):
    held = sum(c["outcome"] == "correct" for c in claims)
    partly = sum(c["outcome"] == "partial" for c in claims)
    missed = sum(c["outcome"] == "incorrect" for c in claims)
    open_ = sum(c["outcome"] == "open" for c in claims)
    resolved_claims = [c for c in claims if c["outcome"] in ("correct", "incorrect", "partial")]
    resolved = len(resolved_claims)

    prob = [c for c in resolved_claims if c.get("probability") is not None]
    brier = None
    if len(prob) >= MIN_BRIER_CLAIMS:
        brier = sum((c["probability"] - (c["outcome"] == "correct")) ** 2 for c in prob) / len(prob)

    accuracy = round((held + 0.5 * partly) / resolved, 3) if resolved else None
    calibration = round(max(0.0, 1 - brier / 0.25), 3) if brier is not None else None
    specificity_accuracy = weighted_accuracy(resolved_claims, lambda c: c.get("specificity", 1.0))
    recency_accuracy = weighted_accuracy(
        resolved_claims,
        lambda c: 0.5 ** (years_between(parse_ym(c["resolves"]), today) / RECENCY_HALF_LIFE_YEARS),
    )
    evidence = round(min(1.0, resolved / EVIDENCE_TARGET), 3)

    return {
        "held": held,
        "partly": partly,
        "missed": missed,
        "open": open_,
        "resolved": resolved,
        "rate": accuracy,
        "brier": round(brier, 3) if brier is not None else None,
        "brierN": len(prob),
        "axes": {
            "accuracy": accuracy,
            "calibration": calibration,
            "specificityAccuracy": specificity_accuracy,
            "recencyAccuracy": recency_accuracy,
            "evidence": evidence,
        },
    }


def main():
    data = json.loads(SRC.read_text())
    errors = validate(data)
    if errors:
        print("claims.json has problems:\n  " + "\n  ".join(errors))
        sys.exit(1)

    today = date.today()
    figures = []
    for f in data["figures"]:
        claims = sorted((c for c in data["claims"] if c["figure"] == f["id"]),
                        key=lambda c: c["made"])
        figures.append({**f, "score": score(claims, today), "claims": claims})

    out = {"scoredAt": today.isoformat(),
           "sample": data.get("sample", False),
           "figures": figures}
    OUT.write_text(json.dumps(out, indent=2))

    for f in figures:
        s = f["score"]
        rate = f"{s['rate']:.0%}" if s["rate"] is not None else "n/a"
        brier = s["brier"] if s["brier"] is not None else "n/a"
        print(f"{f['name']:<22} resolved {s['resolved']:>2}  open {s['open']:>2}  "
              f"hit rate {rate:>4}  Brier {brier}")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
