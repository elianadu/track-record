// Shared between the content script (to compute the composite reliability
// score) and the options page (to render the weight sliders), so the two
// never drift out of sync.

const RT_AXES = [
  {
    id: "accuracy",
    label: "Accuracy",
    description: "Share of resolved claims that held up (a partial call counts as half).",
  },
  {
    id: "calibration",
    label: "Calibration",
    description: "How well their stated probabilities matched reality. Needs 3+ resolved claims with a stated probability.",
  },
  {
    id: "specificityAccuracy",
    label: "Specificity-weighted accuracy",
    description: "Same as accuracy, but concrete, falsifiable claims count more than vague ones.",
  },
  {
    id: "recencyAccuracy",
    label: "Recency-weighted accuracy",
    description: "Same as accuracy, but claims that resolved more recently count more than old ones.",
  },
  {
    id: "evidence",
    label: "Evidence",
    description: "How many resolved claims back this score at all — more claims, more confidence.",
  },
];

const RT_DEFAULT_WEIGHTS = Object.fromEntries(RT_AXES.map((a) => [a.id, 20]));

// Renormalizes weights over whichever axes actually have a value (e.g. skips
// calibration when there aren't enough probability-tagged claims yet), so a
// missing axis never silently drags the score toward zero.
function rtComposite(axesValues, weights) {
  let num = 0;
  let den = 0;
  for (const axis of RT_AXES) {
    const v = axesValues[axis.id];
    if (v == null) continue;
    const w = weights[axis.id] ?? 0;
    num += w * v;
    den += w;
  }
  return den > 0 ? num / den : null;
}
