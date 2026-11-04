// Live time estimate for generating a profile. Loaded before content.js.
// Starts from typical durations, then uses this browser's own past runs and
// what's happening right now: how far the research has got, and how fast the
// profile is being written. It's still an estimate, so when a run goes well
// past what's expected it says so instead of counting down to a wrong number.

const RT_ETA = (() => {
  // Starting guesses, replaced by real runs as they accumulate.
  const PRIOR = {
    quick: { researchMs: 12000, writeMs: 8000, chars: 1500, maxTools: 5 },
    deep: { researchMs: 65000, writeMs: 25000, chars: 7000, maxTools: 16 },
  };
  const CALIBRATED_AFTER = 3;

  const median = (xs) => {
    const s = xs.filter((x) => x > 0).sort((a, b) => a - b);
    return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
  };

  // live: { depth, elapsedMs, writingMs, chars, searches, fetches }
  // history: past runs for this depth, [{ researchMs, writeMs, chars }]
  function estimate(live, history = []) {
    const prior = PRIOR[live.depth] || PRIOR.deep;
    const expected = {
      researchMs: median(history.map((h) => h.researchMs)) || prior.researchMs,
      writeMs: median(history.map((h) => h.writeMs)) || prior.writeMs,
      chars: median(history.map((h) => h.chars)) || prior.chars,
    };
    const result = { runs: history.length, calibrated: history.length >= CALIBRATED_AFTER };

    if (live.writingMs > 0) {
      // Writing: use the speed measured on this run once there's enough to measure.
      const left =
        live.writingMs >= 2000 && live.chars > 100
          ? (expected.chars - live.chars) / (live.chars / live.writingMs)
          : expected.writeMs - live.writingMs;
      return { ...result, seconds: Math.max(left, 2000) / 1000 };
    }

    // Researching: done early if every allowed search and page has been used.
    const toolsSpent = live.searches + live.fetches >= prior.maxTools;
    if (!toolsSpent && live.elapsedMs > expected.researchMs * 1.5) return { ...result, seconds: null };
    const researchLeft = toolsSpent ? 0 : Math.max(expected.researchMs - live.elapsedMs, 3000);
    return { ...result, seconds: (researchLeft + expected.writeMs) / 1000 };
  }

  // Keeps small upward wobbles from making the countdown jump around.
  function smooth(previous, next) {
    if (next == null || previous == null) return next;
    return next > previous && next - previous < 15 ? previous : next;
  }

  function format(seconds) {
    if (seconds == null) return "Taking longer than usual";
    if (seconds < 10) return "A few seconds left";
    if (seconds < 60) return `About ${Math.round(seconds / 5) * 5} sec left`;
    const tens = Math.round(seconds / 10) * 10;
    const m = Math.floor(tens / 60);
    const s = tens % 60;
    return `About ${m} min${s ? ` ${s} sec` : ""} left`;
  }

  return { estimate, smooth, format, median, CALIBRATED_AFTER };
})();
