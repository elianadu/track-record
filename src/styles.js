// Styles live in shadow roots so host pages can't restyle the overlay (and vice versa).
// One idea carries the design: every claim is one mark, in the order it was made.
// The same marks appear inline next to a name, large in the card, and beside each claim.

const RT_TOKENS = `
  :host {
    all: initial;
    --paper: #ffffff;
    --ink: #1d2433;
    --muted: #5b6475;
    --rule: #e3e6ec;
    --wash: #f4f6f9;
    --held: #2f7d6d;
    --missed: #b8425a;
    --partly: #c0912a;
    --open: #9aa3b2;
    --focus: #3b5bdb;
  }
  @media (prefers-color-scheme: dark) {
    :host {
      --paper: #1b2029;
      --ink: #e8ebf1;
      --muted: #a0a8b8;
      --rule: #2e3542;
      --wash: #232a35;
      --held: #4fb39c;
      --missed: #e0708a;
      --partly: #d9ae4a;
      --open: #6b7385;
      --focus: #8ca2ff;
    }
  }
  .m { display: inline-block; border-radius: 1px; flex: none; }
  .m.correct   { background: var(--held); }
  .m.incorrect { background: var(--missed); }
  .m.partial   { background: var(--partly); }
  .m.open      { background: transparent; box-shadow: inset 0 0 0 1px var(--open); }
`;

const RT_STYLES = {
  dot: RT_TOKENS + `
    .dot {
      all: unset;
      box-sizing: border-box;
      display: inline-block;
      width: 9px;
      height: 9px;
      margin: 0 2px;
      border-radius: 50%;
      background: var(--open);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--open) 30%, transparent);
      cursor: pointer;
    }
    .dot:hover { background: var(--muted); }
    .dot:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  `,

  card: RT_TOKENS + `
    * { box-sizing: border-box; }
    .card {
      width: min(380px, calc(100vw - 16px));
      max-height: min(580px, calc(100vh - 24px));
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
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }

    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding: 16px 18px 4px;
    }
    h2 { margin: 0; font-size: 17px; font-weight: 650; line-height: 1.25; }
    .role { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
    .close {
      all: unset;
      flex: none;
      width: 28px; height: 28px;
      display: grid; place-items: center;
      margin: -4px -8px 0 0;
      border-radius: 6px;
      color: var(--muted);
      font-size: 20px; line-height: 1;
      cursor: pointer;
    }
    .close:hover { background: var(--wash); color: var(--ink); }
    .close:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

    .record { padding: 12px 18px 16px; }
    .strip { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 12px; }
    .strip .m { width: 9px; height: 30px; border-radius: 2px; transition: transform 100ms; }
    .strip .m.lit { transform: scaleY(1.2); }
    .headline { margin: 0; font-size: 15px; font-weight: 600; }
    .sub { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
    .sub.compare { font-style: italic; }
    .legend {
      display: flex; flex-wrap: wrap; gap: 4px 14px;
      margin: 10px 0 0; padding: 0; list-style: none;
      color: var(--muted); font-size: 12.5px;
    }
    .legend li { display: inline-flex; align-items: center; gap: 6px; }
    .legend .m { width: 5px; height: 12px; }

    .axes-block { padding: 2px 18px 4px; border-top: 1px solid var(--rule); }
    .axes-block h3 { padding: 12px 0 6px; border-top: none; }
    .axes { list-style: none; margin: 0; padding: 0 0 6px; display: flex; flex-direction: column; gap: 8px; }
    .axis {
      display: grid;
      grid-template-columns: 1fr auto;
      grid-template-areas: "name val" "bar bar" "weight weight";
      row-gap: 3px;
      font-size: 12.5px;
    }
    .axis-name { grid-area: name; font-weight: 600; }
    .axis-val { grid-area: val; color: var(--ink); font-variant-numeric: tabular-nums; }
    .axis-bar {
      grid-area: bar;
      display: block;
      height: 5px;
      border-radius: 3px;
      background: var(--wash);
      overflow: hidden;
    }
    .axis-bar span { display: block; height: 100%; background: var(--focus); border-radius: inherit; }
    .axis-weight { grid-area: weight; justify-self: end; color: var(--muted); font-size: 11.5px; }
    .axis.excluded { grid-template-areas: "name val"; opacity: 0.6; }
    .axis.excluded .axis-val { color: var(--muted); font-style: italic; }

    .weights-link {
      all: unset;
      cursor: pointer;
      color: var(--focus);
      text-decoration: underline;
      text-underline-offset: 2px;
      float: right;
    }
    .weights-link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }

    h3 {
      margin: 0; padding: 12px 18px 6px;
      border-top: 1px solid var(--rule);
      font-size: 13px; font-weight: 600; color: var(--muted);
    }
    ol { list-style: none; margin: 0; padding: 0 0 6px; }
    li.claim {
      display: grid;
      grid-template-columns: 4px 1fr;
      gap: 12px;
      padding: 8px 18px 10px;
    }
    li.claim:hover { background: var(--wash); }
    li.claim > .m { width: 4px; height: auto; align-self: stretch; }
    .quote {
      margin: 0;
      font-family: "Iowan Old Style", Charter, "Palatino Linotype", Palatino, Georgia, serif;
      font-size: 15px; line-height: 1.5;
    }
    .meta { margin: 4px 0 0; color: var(--muted); font-size: 12.5px; }
    .meta a { color: inherit; text-underline-offset: 2px; }
    .meta a:hover { color: var(--ink); }
    .meta a:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; border-radius: 2px; }
    .verdict { font-weight: 600; }
    .verdict.correct { color: var(--held); }
    .verdict.incorrect { color: var(--missed); }
    .verdict.partial { color: var(--partly); }
    .verdict.open { color: var(--muted); }
    .note { margin: 4px 0 0; color: var(--muted); font-size: 12.5px; }

    footer {
      padding: 10px 18px 12px;
      border-top: 1px solid var(--rule);
      color: var(--muted); font-size: 12px;
      overflow: hidden;
    }
  `
};
