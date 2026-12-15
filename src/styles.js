// Styles live in shadow roots so host pages can't restyle the overlay (and vice versa).
// The overall rating is one of five steps, shown as a colored tag at the
// bottom of the card, so the card never needs a number.

const RT_TOKENS = `
  :host {
    all: initial;
    --paper: #ffffff;
    --ink: #1d2433;
    --muted: #5b6475;
    --rule: #e3e6ec;
    --wash: #f4f6f9;
    --focus: #3b5bdb;
    --r1: #1f7a5c; /* highly reliable */
    --r2: #5a9e6f; /* reliable */
    --r3: #8a93a3; /* uncertain */
    --r4: #c77a2e; /* unreliable */
    --r5: #b8425a; /* highly unreliable */
    --strength: #2f7d6d;
    --caution: #b8425a;
  }
  @media (prefers-color-scheme: dark) {
    :host {
      --paper: #1b2029;
      --ink: #e8ebf1;
      --muted: #a0a8b8;
      --rule: #2e3542;
      --wash: #232a35;
      --focus: #8ca2ff;
      --r1: #4fb39c;
      --r2: #86c294;
      --r3: #7d8699;
      --r4: #e0a060;
      --r5: #e0708a;
      --strength: #4fb39c;
      --caution: #e0708a;
    }
  }
`;

const RT_STYLES = {
  pill: RT_TOKENS + `
    .pill {
      all: unset;
      box-sizing: border-box;
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px 5px 8px;
      border-radius: 999px;
      background: var(--ink); color: var(--paper);
      font: 600 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      box-shadow: 0 6px 16px -6px rgba(20, 26, 40, 0.5);
      cursor: pointer;
      animation: rt-in 100ms ease-out;
    }
    .pill::before {
      content: ""; width: 8px; height: 8px; border-radius: 50%;
      background: conic-gradient(var(--r1) 0 20%, var(--r2) 0 40%, var(--r3) 0 60%, var(--r4) 0 80%, var(--r5) 0);
    }
    .pill:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    @keyframes rt-in { from { opacity: 0; transform: translateY(-3px); } }
    @media (prefers-reduced-motion: reduce) { .pill { animation: none; } }
  `,

  card: RT_TOKENS + `
    * { box-sizing: border-box; }
    .card {
      width: min(400px, calc(100vw - 16px));
      max-height: min(620px, calc(100vh - 24px));
      overflow: auto;
      background: var(--paper);
      color: var(--ink);
      border: 1px solid var(--rule);
      border-radius: 10px;
      box-shadow: 0 16px 40px -12px rgba(20, 26, 40, 0.35), 0 2px 6px rgba(20, 26, 40, 0.08);
      font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      outline: none;
      animation: rt-in 120ms ease-out;
    }
    @keyframes rt-in { from { opacity: 0; transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .card, .spinner { animation: none; } }

    header {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
      padding: 16px 18px 4px;
    }
    h2 { margin: 0; font-size: 17px; font-weight: 650; line-height: 1.25; }
    .role { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
    .hbtns { display: flex; gap: 2px; margin: -4px -8px 0 0; flex: none; }
    .icon {
      all: unset; position: relative;
      width: 28px; height: 28px; display: grid; place-items: center;
      border-radius: 6px; color: var(--muted); cursor: pointer;
    }
    .icon:hover { background: var(--wash); color: var(--ink); }
    .icon:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .close { font-size: 20px; line-height: 1; }
    .help::before {
      content: ""; position: absolute; inset: 6px;
      border: 1.5px solid currentColor; border-radius: 50%;
    }
    .help { font-size: 11px; font-weight: 700; }
    /* "View methodology" appears on hover/focus, without waiting for the native tooltip delay. */
    .help::after {
      content: attr(data-tip);
      position: absolute; top: calc(100% + 4px); right: 0;
      padding: 4px 8px; border-radius: 5px; white-space: nowrap;
      background: var(--ink); color: var(--paper);
      font-size: 11.5px; font-weight: 500;
      opacity: 0; pointer-events: none; transition: opacity 100ms;
    }
    .help:hover::after, .help:focus-visible::after { opacity: 1; }

    /* status: loading / error / not found */
    .status { padding: 14px 18px 18px; color: var(--muted); display: flex; gap: 10px; align-items: flex-start; }
    .status p { margin: 0; }
    .spinner {
      flex: none; width: 14px; height: 14px; margin-top: 2px;
      border: 2px solid var(--rule); border-top-color: var(--muted); border-radius: 50%;
      animation: spin 800ms linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .status.error { color: var(--ink); flex-direction: column; gap: 10px; }
    .status .hint { margin-top: 6px; font-size: 12.5px; }
    .eta-left { margin-top: 6px !important; color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
    .eta-detail { margin-top: 2px !important; font-size: 12px; font-variant-numeric: tabular-nums; }
    .primary {
      all: unset; cursor: pointer;
      display: inline-block; margin-top: 12px; padding: 6px 12px; border-radius: 6px;
      background: var(--ink); color: var(--paper); font-weight: 600; font-size: 13px;
    }
    .primary:hover { opacity: 0.9; }
    .primary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .secondary {
      all: unset; cursor: pointer;
      display: inline-block; margin-top: 12px; padding: 5px 11px; border-radius: 6px;
      border: 1px solid var(--rule); color: var(--ink); font-weight: 600; font-size: 13px;
    }
    .secondary:hover { background: var(--wash); }
    .secondary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .gen { display: flex; flex-wrap: wrap; gap: 0 8px; }
    .dim { font-weight: 400; opacity: 0.7; font-size: 12px; margin-left: 2px; }

    /* overall rating, at the bottom of the card */
    .verdict-bar { padding: 12px 18px 14px; border-top: 1px solid var(--rule); }
    .rtag {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 3px 10px 3px 8px; border-radius: 999px;
      font-size: 12.5px; font-weight: 650;
      box-shadow: inset 0 0 0 1px currentColor;
    }
    .rtag .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
    .rtag.r1 { color: var(--r1); }
    .rtag.r2 { color: var(--r2); }
    .rtag.r3 { color: var(--muted); }
    .rtag.r4 { color: var(--r4); }
    .rtag.r5 { color: var(--r5); }
    .reason { margin: 6px 0 0; font-size: 12.5px; color: var(--muted); }
    .ask-title { margin: 0; font-size: 13px; font-weight: 650; }
    .ask .reason { margin-top: 2px; }
    .choices { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .choice {
      all: unset; cursor: pointer; box-sizing: border-box;
      padding: 4px 10px; border-radius: 999px;
      font-size: 12.5px; font-weight: 600; color: var(--ink);
      box-shadow: inset 0 0 0 1px var(--rule);
    }
    .choice:hover { background: var(--wash); }
    .choice:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .skip { display: inline-block; margin-top: 10px; font-size: 12px; }
    .compare { margin: 8px 0 0; font-size: 13px; }
    .evidence, .means { margin: 6px 0 0; font-size: 12.5px; color: var(--muted); }
    .evidence strong { color: var(--ink); font-weight: 600; }
    .means .link { white-space: normal; }

    /* asking about the card */
    .chat[hidden] { display: none; }
    .chat-log { list-style: none; margin: 0; padding: 0 18px; }
    .msg { padding: 4px 0 8px; }
    .msg-text { margin: 0; font-size: 13.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .msg.user .msg-text { font-weight: 600; }
    .msg.pending .msg-text { color: var(--muted); }
    .msg-sources { margin: 4px 0 0; font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
    .msg-sources a { color: inherit; }
    .chat-body { padding: 0 18px 12px; }
    .chat-suggest { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .chat-suggest .choice { font-weight: 500; font-size: 12px; }
    .chat-form textarea {
      display: block; box-sizing: border-box; width: 100%; resize: vertical;
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: var(--ink); background: var(--wash);
      border: 1px solid var(--rule); border-radius: 6px; padding: 6px 8px;
    }
    .chat-form textarea:focus-visible { outline: 2px solid var(--focus); outline-offset: 0; }
    .chat-form .primary { margin-top: 8px; }
    .chat-form .primary:disabled { opacity: 0.5; cursor: default; }
    .chat-error { margin: 8px 0 0; font-size: 12.5px; color: var(--caution); }
    .chat-hint { margin: 0 0 6px; font-size: 12.5px; color: var(--muted); }
    .chat-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; margin: 8px 0 0; font-size: 12px; color: var(--muted); }
    .chat-tools[hidden] { display: none; }
    .chat-tools .link { margin-left: 6px; }

    /* one mark per claim, so the sample size is visible */
    .tally { padding: 0 18px 6px; }
    .units { display: flex; flex-wrap: wrap; gap: 2px; }
    .unit { display: inline-block; width: 10px; height: 10px; border-radius: 2px; background: var(--r3); }
    .unit.correct { background: var(--r1); }
    /* half filled: reads as "partly" and doesn't rely on hue alone */
    .unit.partial { background: linear-gradient(135deg, var(--r4) 50%, transparent 50%); box-shadow: inset 0 0 0 1px var(--r4); }
    .unit.incorrect { background: var(--r5); }
    .unit.open { background: transparent; box-shadow: inset 0 0 0 1px var(--r3); }
    .tally-key { display: flex; flex-wrap: wrap; gap: 2px 10px; margin: 6px 0 0; font-size: 12px; color: var(--ink); }
    .key { display: inline-flex; align-items: center; gap: 4px; }
    .tally-note { margin: 3px 0 0; font-size: 12px; color: var(--muted); }
    .note { margin: 10px 0 0; padding: 8px 10px; border-radius: 6px; background: var(--wash); font-size: 12.5px; }
    .note-lbl { font-weight: 600; }
    .note a { color: inherit; }
    .who { padding: 10px 18px 14px; }
    .who .summary { margin: 0; font-size: 14px; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px 8px; list-style: none; margin: 0; padding: 0 18px 14px; }
    .tags li { display: inline-flex; align-items: center; }
    .outcome { font-weight: 600; }
    .outcome.correct { color: var(--r1); }
    .outcome.incorrect { color: var(--r5); }
    .outcome.partial { color: var(--r4); }
    .claims .cmeta a { color: inherit; }
    .more summary {
      padding: 2px 18px 10px; cursor: pointer;
      color: var(--focus); font-size: 12.5px;
    }
    .more summary:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 4px; }

    h3 {
      margin: 0; padding: 12px 18px 6px;
      border-top: 1px solid var(--rule);
      font-size: 13px; font-weight: 600; color: var(--muted);
    }
    ul.items { list-style: none; margin: 0; padding: 0 0 8px; }
    ul.items > li { padding: 6px 18px 8px; }
    .tag {
      display: inline-block; padding: 1px 8px; border-radius: 999px;
      font-size: 12px; font-weight: 600;
      background: var(--wash); color: var(--ink);
      box-shadow: inset 0 0 0 1px var(--rule);
    }
    .tag.strength { color: var(--strength); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--strength) 45%, transparent); }
    .tag.caution { color: var(--caution); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--caution) 45%, transparent); }
    .refs { white-space: nowrap; }
    .ref {
      all: unset; cursor: pointer;
      display: inline-grid; place-items: center;
      min-width: 16px; height: 16px; padding: 0 3px; margin-left: 3px;
      border-radius: 4px; background: var(--wash);
      font-size: 10.5px; font-weight: 650; color: var(--muted);
      vertical-align: 1px;
    }
    .ref:hover { color: var(--ink); background: var(--rule); }
    .ref:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

    ol.quotes { list-style: none; margin: 0; padding: 0 0 8px; counter-reset: q; }
    ol.quotes li { display: grid; grid-template-columns: 18px 1fr; gap: 6px; padding: 6px 18px 8px 14px; border-radius: 6px; }
    ol.quotes li.flash { background: var(--wash); }
    .qn { font-size: 10.5px; font-weight: 650; color: var(--muted); padding-top: 4px; text-align: right; }
    a.quote {
      color: inherit; text-decoration: none; display: block;
      font-family: "Iowan Old Style", Charter, "Palatino Linotype", Palatino, Georgia, serif;
      font-size: 15px; line-height: 1.5;
    }
    a.quote:hover { text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
    a.quote:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
    .qmeta { margin: 3px 0 0; color: var(--muted); font-size: 12px; }
    .unverified { font-style: italic; }

    .claims li { display: grid; grid-template-columns: 4px 1fr; gap: 10px; padding: 6px 18px 8px; }
    .claims .bar { border-radius: 2px; background: var(--r3); }
    .claims .bar.correct { background: var(--r1); }
    .claims .bar.partial { background: var(--r4); opacity: 0.7; }
    .claims .bar.incorrect { background: var(--r5); }
    .claims .bar.open { background: transparent; box-shadow: inset 0 0 0 1px var(--r3); }
    .claims p { margin: 0; font-size: 13px; }
    .claims .cmeta { color: var(--muted); font-size: 12px; margin-top: 2px; }
    .claims a { color: inherit; }

    footer {
      padding: 10px 18px 12px;
      border-top: 1px solid var(--rule);
      color: var(--muted); font-size: 12px;
    }
    .origin { margin: 0 0 6px; }
    .ai-banner {
      margin: 0; padding: 9px 18px;
      background: var(--wash); border-bottom: 1px solid var(--rule); border-top: 3px solid var(--caution);
      color: var(--ink); font-size: 12.5px; line-height: 1.4;
    }
    .ai-banner strong { color: var(--caution); font-weight: 650; }
    .ai-banner a { color: var(--focus); text-underline-offset: 2px; }
    .ai-banner a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
    .ai-note { margin: 0 0 6px; color: var(--muted); font-size: 12px; }
    .chat-body .ai-note { margin: 8px 0 0; }
    .ai-note a { color: var(--focus); text-underline-offset: 2px; }
    .ai-note a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
    .factions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; }
    .regen .link { margin-left: 6px; }
    .regen .dim { display: none; }
    form.report { margin-top: 10px; }
    form.report label { display: block; color: var(--ink); font-weight: 600; margin-bottom: 4px; }
    form.report label + select { margin-bottom: 8px; }
    form.report select {
      box-sizing: border-box; width: 100%; padding: 5px 6px;
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: var(--ink); background: var(--wash);
      border: 1px solid var(--rule); border-radius: 6px;
    }
    form.report select:focus-visible { outline: 2px solid var(--focus); outline-offset: 0; }
    .report-hint { margin: 8px 0 0; }
    form.report textarea {
      box-sizing: border-box; width: 100%; resize: vertical;
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: var(--ink); background: var(--wash);
      border: 1px solid var(--rule); border-radius: 6px; padding: 6px 8px;
    }
    form.report textarea:focus-visible { outline: 2px solid var(--focus); outline-offset: 0; }
    .report-actions { display: flex; gap: 12px; align-items: center; }
    .report-actions .primary { margin-top: 8px; }
    .report-actions .link { margin-top: 8px; }
    .report-done { margin: 8px 0 0; color: var(--ink); }
    .link {
      all: unset; cursor: pointer; color: var(--focus);
      text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
    }
    .link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
  `,
};
