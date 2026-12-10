// 0.3.6 (item 15): Paper's tokens, the only direction left; the unused "Assay" direction was removed, after proving
// nothing read it (STYLE.direction was always 'tarnish')
const DIRECTIONS = {
  tarnish: {
    name: 'Paper',
    tokens: {
      font: '"Segoe UI Variable Small", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif',
      'font-size': '12px',
      weight: '600',
      'slot1-weight': '400',
      tracking: '0',
      'pill-height': '24px',
      'pill-max': '360px',
      'mark-size': '14px',
      radius: '6px',
      'panel-radius': '8px',
      'panel-width': '380px',
      lift: '0 10px 28px rgba(0, 0, 0, 0.55)',
      escalate: '150ms',
      'stamp-size': 'auto',
      'stamp-shape': 'none',
      'glyph-gap': '4px',
      'panel-stamp': '12px',
      // 0.3.17: Paper, dimmed, so it does not glare on axiom's near-black page: the
      // 2026-10-15 redesign canvas's round 4 palette, and every other colour derived from it (test/paper-dim.mjs)
      surface: '#d9d2c3',
      text: '#1f1b15',
      'text-muted': '#554d3f',
      hairline: '#bfb6a3',
      'checking-text': '#3f392e',
      'grey-text': '#353026',
      'red-surface': '#e1ccc1',
      'red-text': '#6a1a13',
      'red-edge': '#962c23',
      'red-glyph': '#962c23',
      'red-stamp': 'transparent',
      'amber-surface': '#dccfb3',
      'amber-text': '#5b3900',
      'amber-edge': '#7d4f00',
      'amber-glyph': '#7d4f00',
      'amber-stamp': 'transparent',
      'error-text': '#1f1b15',
      'error-edge': '#746958',
      'act-radius': '3px',
      'act-surface': 'rgba(0, 0, 0, 0.05)',
      'act-hover': 'rgba(0, 0, 0, 0.1)',
      'act-deep': '#3f392e',
      'act-deep-hover': '#14110c',
      'panel-surface': '#d9d2c3',
      'panel-text': '#1f1b15',
      'panel-muted': '#554d3f',
      'panel-red': '#962c23',
      'panel-amber': '#7d4f00',
      'panel-green': '#24653e',
      // 0.3.6: older news, a colour of its own (amber is the panel's caution)
      'panel-blue': '#224e79',
      'panel-grey': '#5a5245',
      'panel-red-glyph': '#962c23',
      'panel-red-stamp': 'transparent',
      'panel-amber-glyph': '#7d4f00',
      'panel-amber-stamp': 'transparent',
      'panel-green-glyph': '#24653e',
      'panel-green-stamp': 'transparent',
      'panel-grey-glyph': '#5a5245',
      'panel-grey-stamp': 'transparent',
      'chip-surface': '#d0c7b5',
      'chip-text': '#27221b',
      'mark-top': '#4c4538',
      'mark-left': '#665f4f',
      'mark-right': '#898170',
      'mark-line': 'rgba(0, 0, 0, 0.15)',
      'mark-shade': 'rgba(0, 0, 0, 0.12)',
      'mark-eye': '#d9d2c3',
    },
  },
};

export const STYLE = {
  direction: 'tarnish',
};

export const DEFAULT_TOKENS = DIRECTIONS[STYLE.direction].tokens;

const TONE_STAMPS = {
  red: {
    glyph: 'panel-red-glyph',
    stamp: 'panel-red-stamp',
  },
  amber: {
    glyph: 'panel-amber-glyph',
    stamp: 'panel-amber-stamp',
  },
  green: {
    glyph: 'panel-green-glyph',
    stamp: 'panel-green-stamp',
  },
  grey: {
    glyph: 'panel-grey-glyph',
    stamp: 'panel-grey-stamp',
  },
};

const TONE_TOKENS = {
  green: {
    text: 'panel-green',
    ...TONE_STAMPS.green,
  },
  amber: {
    text: 'panel-amber',
    ...TONE_STAMPS.amber,
  },
  red: {
    text: 'panel-red',
    ...TONE_STAMPS.red,
  },
  grey: {
    text: 'panel-grey',
    ...TONE_STAMPS.grey,
  },
};

export const cssVar = (name) => `var(--pyrite-${name})`;

export function tokenBlock(selector, tokens = DEFAULT_TOKENS) {
  return `${selector} {\n${Object.entries(tokens)
    .map(([name, value]) => `  --pyrite-${name}: ${value};`)
    .join('\n')}\n}\n`;
}

export const MARK_CSS = `
.mark { flex: none; display: block; width: ${cssVar('mark-size')}; height: ${cssVar('mark-size')}; }
.mark .top { fill: ${cssVar('mark-top')}; } .mark .left { fill: ${cssVar('mark-left')}; } .mark .right { fill: ${cssVar('mark-right')}; }
.mark .shade { fill: ${cssVar('mark-shade')}; } .mark .lines { fill: none; stroke: ${cssVar('mark-line')}; }
.mark .eye { fill: ${cssVar('mark-eye')}; }
`;

export const PILL_CSS = `
.pill {
  position: fixed; display: flex; align-items: center; gap: 6px; box-sizing: border-box;
  height: ${cssVar('pill-height')}; max-width: ${cssVar('pill-max')}; padding: 0 8px 0 6px;
  font-family: ${cssVar('font')}; font-size: ${cssVar('font-size')}; letter-spacing: ${cssVar('tracking')}; line-height: 1;
  font-variant-numeric: tabular-nums; white-space: nowrap; overflow: clip; overflow-clip-margin: 1px; cursor: pointer; user-select: none; touch-action: none;
  color: ${cssVar('text')}; background: ${cssVar('surface')}; border: 1px solid ${cssVar('hairline')};
  border-radius: ${cssVar('radius')}; box-shadow: ${cssVar('lift')};
  transition: background-color ${cssVar('escalate')} ease-out, border-color ${cssVar('escalate')} ease-out, color ${cssVar('escalate')} ease-out;
}
.pill:focus-visible { outline: 2px solid ${cssVar('text-muted')}; outline-offset: 1px; }
.pill.dragging { cursor: grabbing; }
.slot1 { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: ${cssVar('text-muted')}; font-weight: ${cssVar('slot1-weight')}; }
.slot1 .short, .pill.short .slot1 .full { display: none; }
.pill.short .slot1 .short { display: inline; }
.sep { flex: none; width: 1px; height: 12px; background: ${cssVar('hairline')}; }
.slot2 { flex: none; display: flex; align-items: center; font-weight: ${cssVar('weight')}; }
.slot2 .glyph { display: inline-flex; align-items: center; justify-content: center; min-width: ${cssVar('stamp-size')}; height: ${cssVar('stamp-size')};
  margin-right: ${cssVar('glyph-gap')}; clip-path: ${cssVar('stamp-shape')}; font-weight: 700; letter-spacing: 0; }
.pill[data-tone="checking"] .slot2 { color: ${cssVar('checking-text')}; }
.pill[data-tone="grey"] .slot2 { color: ${cssVar('grey-text')}; }
.pill[data-tone="red"] { background: ${cssVar('red-surface')}; border-color: ${cssVar('red-edge')}; }
.pill[data-tone="red"] .slot2 { color: ${cssVar('red-text')}; }
.pill[data-tone="red"] .glyph { color: ${cssVar('red-glyph')}; background: ${cssVar('red-stamp')}; }
.pill[data-tone="amber"] { background: ${cssVar('amber-surface')}; border-color: ${cssVar('amber-edge')}; }
.pill[data-tone="amber"] .slot2 { color: ${cssVar('amber-text')}; }
.pill[data-tone="amber"] .glyph { color: ${cssVar('amber-glyph')}; background: ${cssVar('amber-stamp')}; }
.pill[data-tone="error"] { border-style: dashed; border-color: ${cssVar('error-edge')}; }
.pill[data-tone="error"] .slot2 { color: ${cssVar('error-text')}; }
.pill:has(> .acts:not([hidden])) { padding-right: 0; }
/* the face, not its hit box, sits the pill's gap after the separator or slot 2 */
.pill .acts { flex: none; display: flex; align-items: center; margin-left: -4px; }
/* The hit box is 24 by 24 CSS px, WCAG 2.2's minimum target (2.5.8): the pill's full height,
   reaching over its 1px border (the pill clips 1px outside its padding box for this). */
.pill .act { all: unset; flex: none; display: flex; align-items: center; justify-content: center; box-sizing: border-box;
  width: ${cssVar('pill-height')}; height: ${cssVar('pill-height')}; cursor: pointer; }
.pill .act .face { display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: ${cssVar('act-radius')};
  color: ${cssVar('text-muted')}; background: ${cssVar('act-surface')};
  transition: background-color ${cssVar('escalate')} ease-out, color ${cssVar('escalate')} ease-out; }
.pill .act svg { display: block; width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.pill .act:hover .face { color: ${cssVar('text')}; background: ${cssVar('act-hover')}; }
.pill .act:focus-visible .face { outline: 2px solid ${cssVar('text-muted')}; }
/* the deep check's magnifier is silver, as the cube buddy (purple before) */
.pill .act-deep .face { color: ${cssVar('act-deep')}; }
.pill .act-deep:hover .face { color: ${cssVar('act-deep-hover')}; }
/* a deep check waiting or running: three dots on a raised face, in the pill's neutrals only */
.pill .act-deep[data-state="running"] .face { color: ${cssVar('text')}; background: ${cssVar('act-hover')}; }
.pill .act-deep[data-state="running"] svg { stroke-width: 2.2; }
/* the deep check's Coin score: a label after the site answer, on the panel's own
   surface, so its band colour reads 4.5:1 as it does on the panel whatever the pill's tone. A label of its
   own, never the pill's tone: the pill's words, counts and colours do not move for it. */
.pill .coin { flex: none; margin: 0 8px 0 4px; padding: 0 4px; line-height: 16px; border-radius: ${cssVar('act-radius')}; background: ${cssVar('panel-surface')}; font-weight: ${cssVar('weight')}; }
${['green', 'amber', 'red'].map((tone) => `.pill .coin[data-tone="${tone}"] { color: ${cssVar(TONE_TOKENS[tone].text)}; }`).join('\n')}
`;

export const PANEL_CSS = `
.panel {
  position: fixed; box-sizing: border-box; width: ${cssVar('panel-width')}; max-width: calc(100vw - 16px); overflow: auto;
  font-family: ${cssVar('font')}; font-size: ${cssVar('font-size')}; letter-spacing: ${cssVar('tracking')}; line-height: 1.4; font-variant-numeric: tabular-nums;
  color: ${cssVar('panel-text')}; background: ${cssVar('panel-surface')}; border: 1px solid ${cssVar('hairline')};
  border-radius: ${cssVar('panel-radius')}; box-shadow: ${cssVar('lift')};
}
.panel[hidden] { display: none; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid ${cssVar('hairline')}; }
.head .ca { font-weight: ${cssVar('weight')}; }
.head .ago { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: ${cssVar('panel-muted')}; }
button { font: inherit; letter-spacing: inherit; color: ${cssVar('chip-text')}; background: ${cssVar('chip-surface')}; border: 1px solid ${cssVar('hairline')}; border-radius: 4px; padding: 1px 7px; cursor: pointer; }
button:focus-visible, a:focus-visible { outline: 2px solid ${cssVar('panel-muted')}; outline-offset: 1px; }
button:disabled { color: ${cssVar('panel-muted')}; border-style: dashed; cursor: default; }
/* the panel's deep check: the pill's silver magnifier on a button face */
.head .deep { display: inline-flex; align-items: center; justify-content: center; padding: 3px 7px; color: ${cssVar('act-deep')}; }
.head .deep:hover:not(:disabled) { color: ${cssVar('act-deep-hover')}; }
.head .deep:disabled { color: ${cssVar('panel-muted')}; }
.head .deep svg { display: block; width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.body { padding: 4px 10px 8px; }
.status { padding: 6px 0 2px; color: ${cssVar('panel-text')}; }
.hint { padding: 0 0 4px; color: ${cssVar('panel-muted')}; }
.item { padding: 6px 0; border-bottom: 1px solid ${cssVar('hairline')}; }
.item:last-child { border-bottom: none; }
.line { display: flex; gap: 6px; align-items: baseline; }
.glyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: ${cssVar('panel-stamp')}; height: ${cssVar('panel-stamp')};
  clip-path: ${cssVar('stamp-shape')}; font-weight: 700; color: ${cssVar('panel-muted')}; }
.item[data-tone="red"] .glyph { color: ${cssVar('panel-red-glyph')}; background: ${cssVar('panel-red-stamp')}; }
.item[data-tone="amber"] .glyph { color: ${cssVar('panel-amber-glyph')}; background: ${cssVar('panel-amber-stamp')}; }
.reason { min-width: 0; color: ${cssVar('panel-text')}; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 0 18px; }
.chip { color: ${cssVar('chip-text')}; background: ${cssVar('chip-surface')}; border: 1px solid ${cssVar('hairline')}; border-radius: 4px; padding: 0 6px; text-decoration: none; }
.chip:hover { text-decoration: underline; }
.more { display: flex; justify-content: space-between; align-items: center; padding-top: 6px; }
.block h3 { margin: 10px 0 2px; font-size: inherit; font-weight: ${cssVar('weight')}; color: ${cssVar('panel-muted')}; }
.block .empty { color: ${cssVar('panel-muted')}; }
/* the deep check (2026-10-01): Claude's opinion, boxed apart at the panel's foot. Following the request for
   "as simple as possible", with colours (2026-10-01, evening): one big coloured answer, then one
   line per fact with a coloured glyph, its why and sources behind a tap; the colours are the
   panel's own and every one has a glyph or words beside it. */
.head .deep-run { flex: none; white-space: nowrap; color: ${cssVar('panel-muted')}; }
/* a running deep check's latest lookup (2026-10-02), under the header's elapsed time: one muted line */
.deep-step { padding: 4px 10px; border-bottom: 1px solid ${cssVar('hairline')}; color: ${cssVar('panel-muted')}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.deep-box { margin: 10px 0 2px; padding: 8px 10px 6px; border: 1px solid ${cssVar('hairline')}; border-radius: 6px; }
.deep-title { margin: 0 0 4px; font-size: inherit; font-weight: ${cssVar('weight')}; color: ${cssVar('panel-muted')}; }
.deep-note { margin: 2px 0 4px; color: ${cssVar('panel-muted')}; }
.deep-answer { display: flex; align-items: center; gap: 8px; margin: 6px 0 2px; font-size: 1.4em; font-weight: 700; line-height: 1.25; color: ${cssVar('panel-text')}; }
.deep-answer .glyph { width: calc(${cssVar('panel-stamp')} * 1.5); height: calc(${cssVar('panel-stamp')} * 1.5); }
/* the scores (0.1.23; news and coin since 2026-10-13): the answer's look and colours, a size down */
.deep-answer.deep-score { margin: 0 0 4px; font-size: 1.1em; }
.deep-summary { margin: 0 0 4px; color: ${cssVar('panel-muted')}; }
.deep-list { list-style: none; margin: 0; padding: 0; }
.deep-item { border-top: 1px solid ${cssVar('hairline')}; }
/* the whole line is the toggle: 24px tall at least, WCAG 2.2's minimum target (2.5.8) */
.deep-toggle { all: unset; box-sizing: border-box; display: flex; gap: 6px; align-items: baseline; width: 100%; min-height: 24px; padding: 4px 0; cursor: pointer; }
.deep-toggle:focus-visible { outline: 2px solid ${cssVar('panel-muted')}; outline-offset: 1px; }
.deep-text { flex: 1; min-width: 0; color: ${cssVar('panel-text')}; }
/* a fact about the coin, not the story, or a self-claimed one (both 2026-10-13): its word before the
   text, in a chip's colours; a fact with both has two, spaced by the row's gap */
.deep-tag { flex: none; color: ${cssVar('chip-text')}; background: ${cssVar('chip-surface')}; border: 1px solid ${cssVar('hairline')}; border-radius: 4px; padding: 0 4px; }
/* a line with nothing behind it, laid out as a toggle's; grey is "No tech claimed" */
.deep-plain { display: flex; gap: 6px; align-items: baseline; padding: 4px 0; }
.deep-item[data-tone="grey"] .deep-text { color: ${cssVar('panel-grey')}; }
/* the tech score's glyph is "7/10", wider than a one-character stamp */
.deep-tech .glyph { width: auto; min-width: ${cssVar('panel-stamp')}; padding: 0 3px; }
.deep-chev { flex: none; color: ${cssVar('panel-muted')}; }
.deep-toggle:hover .deep-chev { color: ${cssVar('panel-text')}; }
.deep-more { margin: 0 0 6px 18px; }
.deep-where { color: ${cssVar('panel-muted')}; }
/* rows 8px apart: a source chip is under 24px tall, and WCAG 2.2's target-size spacing needs this
   much between wrapped rows */
.deep-chips { display: flex; flex-wrap: wrap; gap: 8px 6px; margin-top: 4px; }
.deep-sub { margin: 8px 0 2px; font-size: inherit; font-weight: ${cssVar('weight')}; color: ${cssVar('panel-muted')}; }
.deep-flags { margin: 0; padding: 0 0 0 16px; }
/* the story link (2026-10-12): one line of words above the red flags, always the panel's yellow */
.deep-link { margin: 0; }
.deep-foot { margin: 8px 0 0; padding-top: 6px; border-top: 1px solid ${cssVar('hairline')}; color: ${cssVar('panel-muted')}; }
${Object.entries(TONE_TOKENS)
  .map(
    ([
      tone,
      tokens,
    ]) => `.deep-box [data-tone="${tone}"] .glyph { color: ${cssVar(tokens.glyph)}; background: ${cssVar(tokens.stamp)}; }
.deep-answer[data-tone="${tone}"] { color: ${cssVar(tokens.text)}; }
.deep-link[data-tone="${tone}"] { color: ${cssVar(tokens.text)}; }`,
  )
  .join('\n')}
/* heard by a screen reader, never seen: the deep check's start and end */
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
/* Pyrite 0.2.16: design D "plain" in Paper (the chosen design): one light surface, colour only on the words that carry meaning; the panel fades in so it does not flash on axiom's dark page */
.panel { border-radius: var(--pyrite-panel-radius); }
.panel:not([hidden]) { animation: pyrite-in 180ms ease-out; }
@keyframes pyrite-in { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .panel:not([hidden]) { animation: none; } }
.head { gap: 8px; padding: 10px 14px 8px; }
.head .ca { flex: none; white-space: nowrap; font-family: Consolas, "Cascadia Mono", ui-monospace, monospace; }
.head > button { flex: none; }
.head .deep-run { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.head button, .more button { color: var(--pyrite-panel-muted); background: transparent; border-color: transparent; padding: 1px 4px; }
.head button:hover:not(:disabled), .more button:hover { color: var(--pyrite-panel-text); text-decoration: underline; }
.body { padding: 0 0 12px; }
.body > .status, .body > .hint, .body > .item, .body > .more, .body > .block { margin-left: 14px; margin-right: 14px; }
.deep-box { margin: 0 0 4px; padding: 0; border: none; border-radius: 0; }
.deep-head { padding: 10px 14px 12px; border-bottom: 1px solid var(--pyrite-hairline); }
.deep-head .deep-note { margin: 0; color: var(--pyrite-panel-muted); }
.deep-head .deep-answer { display: block; margin: 0; font-family: Georgia, Cambria, "Times New Roman", serif; font-size: 1.55em; font-weight: 600; line-height: 1.2; color: var(--pyrite-panel-text); }
.deep-head .deep-answer[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.deep-head .deep-answer[data-tone="green"] { color: var(--pyrite-panel-green); }
.deep-head .deep-answer[data-tone="red"] { color: var(--pyrite-panel-red); }
.deep-head .deep-summary { margin: 4px 0 0; color: var(--pyrite-panel-text); }
.deep-scores { margin: 6px 0 0; color: var(--pyrite-panel-muted); }
.deep-score-num { font-weight: 600; color: var(--pyrite-panel-text); }
.deep-score-num[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.deep-score-num[data-tone="green"] { color: var(--pyrite-panel-green); }
.deep-score-num[data-tone="red"] { color: var(--pyrite-panel-red); }
.deep-box .deep-list { margin: 0; padding: 6px 14px; border-bottom: 1px solid var(--pyrite-hairline); }
.deep-box .deep-item { border-top: none; }
.deep-box .deep-toggle, .deep-box .deep-plain { display: grid; grid-template-columns: 66px minmax(0, 1fr); column-gap: 8px; align-items: baseline; width: 100%; min-height: 24px; padding: 3px 0; }
.deep-box .deep-toggle:hover .deep-text { text-decoration: underline; text-decoration-color: var(--pyrite-panel-muted); }
.deep-status { color: var(--pyrite-panel-muted); }
.deep-box .deep-item[data-tone="green"] .deep-status { color: var(--pyrite-panel-green); }
.deep-box .deep-item[data-tone="amber"] .deep-status { color: var(--pyrite-panel-amber); }
.deep-box .deep-item[data-tone="red"] .deep-status { color: var(--pyrite-panel-red); }
.deep-box .deep-text { color: var(--pyrite-panel-text); }
.deep-box .deep-tag { color: var(--pyrite-panel-muted); background: none; border: none; padding: 0; }
.deep-box .deep-more { margin: 0 0 6px 74px; color: var(--pyrite-panel-muted); }
.deep-why { color: var(--pyrite-panel-text); }
.deep-notes { padding: 6px 14px; border-bottom: 1px solid var(--pyrite-hairline); }
.deep-notes p { margin: 0; color: var(--pyrite-panel-muted); }
.deep-notes p[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.deep-notes p[data-tone="green"] { color: var(--pyrite-panel-green); }
.deep-notes p[data-tone="red"] { color: var(--pyrite-panel-red); }
.deep-flagbox { padding: 8px 14px 0; }
.deep-box .deep-sub { margin: 0 0 2px; font-size: inherit; font-weight: 400; color: var(--pyrite-panel-muted); }
.deep-box .deep-flags { list-style: none; margin: 0; padding: 0; }
.deep-box .deep-flags li { position: relative; padding-left: 14px; color: var(--pyrite-panel-text); }
.deep-box .deep-flags li::before { content: "–"; position: absolute; left: 0; color: var(--pyrite-panel-red); }
.deep-box .deep-foot { display: flex; justify-content: space-between; gap: 8px; margin: 10px 14px 0; padding: 0; border-top: none; color: var(--pyrite-panel-muted); font-size: 0.9em; }
.deep-step { padding: 6px 14px; }
.item { padding: 6px 0; }
.chip, .deep-chips a { border-radius: 4px; }
/* the pill's deep label: the answer as a word in its colour, after a hairline */
.pill .coin { margin: 0 8px 0 6px; padding: 0; border-left: none; border-radius: 0; background: transparent; line-height: 16px; }
.pill .coin[data-tone="grey"] { color: var(--pyrite-panel-grey); }
/* the popup on Paper: a pressed switch is ink on paper */
.popup .switch[aria-checked="true"], .popup .size[aria-pressed="true"] { color: var(--pyrite-panel-surface); background: var(--pyrite-panel-text); }
/* in the popup the scan sits on the same paper: no drop shadow */
.popup .result .pill, .popup .result .panel { box-shadow: none; }
/* minimal: icons instead of words in the header, the foot only the model and the time */
.head .check { font-size: 0; min-width: 24px; min-height: 22px; display: inline-flex; align-items: center; justify-content: center; }
.head .check::before { content: "↻"; font-size: 14px; line-height: 1; }
.head .ago { color: var(--pyrite-panel-muted); } .head button.ca { flex: none; padding: 0; color: var(--pyrite-panel-text); font-family: Consolas, "Cascadia Mono", ui-monospace, monospace; cursor: copy; } .head button.ca:hover { color: var(--pyrite-panel-text); text-decoration: underline; } .head .site { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pyrite-panel-muted); }
.deep-box .deep-foot { justify-content: flex-end; }
.deep-flagbox { padding-top: 8px; }
.deep-head .deep-summary { color: var(--pyrite-panel-muted); }
.deep-scores { margin-top: 4px; }
/* the news date (0.3.4): when the coin's news first came out, one line under the scores. In its tone (0.3.5, the
   owner: "colored so it can be seen easily"): green while the news is fresh (3 days or less), blue when older (0.3.6:
   amber was also the panel's caution colour); never red, since old news is no red flag */
.deep-news { margin: 2px 0 0; color: var(--pyrite-panel-muted); }
.deep-news[data-tone="green"] { color: var(--pyrite-panel-green); }
.deep-news[data-tone="blue"] { color: var(--pyrite-panel-blue); }
/* the vote (0.3.13): a split shows each check's answer as a block of its own, its verdict in its colour, a one-line
   summary and the scores, its facts behind its own toggle (24px tall at least, as the fact toggles) */
.deep-votes { border-bottom: 1px solid var(--pyrite-hairline); }
.deep-vote { padding: 8px 14px; }
.deep-vote + .deep-vote { border-top: 1px solid var(--pyrite-hairline); }
.deep-vote-answer { margin: 0; font-weight: 600; color: var(--pyrite-panel-text); }
.deep-vote-answer[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.deep-vote-answer[data-tone="green"] { color: var(--pyrite-panel-green); }
.deep-vote-answer[data-tone="red"] { color: var(--pyrite-panel-red); }
.deep-vote-answer[data-tone="grey"] { color: var(--pyrite-panel-grey); }
.deep-vote-lead { margin: 2px 0 0; color: var(--pyrite-panel-muted); }
.deep-vote-toggle { all: unset; box-sizing: border-box; display: inline-block; min-height: 24px; padding: 3px 0; color: var(--pyrite-panel-muted); text-decoration: underline; cursor: pointer; }
.deep-vote-toggle:hover { color: var(--pyrite-panel-text); }
.deep-vote-toggle:focus-visible { outline: 2px solid var(--pyrite-panel-muted); outline-offset: 1px; }
.deep-vote-more .deep-list { padding: 4px 0; border-bottom: none; }
.deep-vote-more .deep-flagbox { padding: 4px 0 0; }
.deep-vote-took { margin: 4px 0 0; color: var(--pyrite-panel-muted); font-size: 0.9em; }
/* the name check (0.3.18): where the coin's picture came from, a box of its own under the deep check's. Its button,
   then two lines (the label in a column as the deep check's opinions are), each with a small grey tag, confirmed or
   oldest found, and a chip to the post when the check saw its address */
.name-box { padding: 8px 14px; border-bottom: 1px solid var(--pyrite-hairline); }
.name-head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.name-box .name-check { flex: none; min-height: 22px; }
.name-run { flex: none; white-space: nowrap; color: var(--pyrite-panel-muted); }
.name-step { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pyrite-panel-muted); }
.name-lines { list-style: none; margin: 6px 0 0; padding: 0; }
.name-line { display: grid; grid-template-columns: 86px minmax(0, 1fr); column-gap: 8px; align-items: baseline; padding: 3px 0; }
.name-label { color: var(--pyrite-panel-muted); }
.name-body { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; min-width: 0; }
.name-text { min-width: 0; overflow-wrap: anywhere; color: var(--pyrite-panel-text); }
.name-name { font-weight: 600; }
.name-tag { flex: none; padding: 0 4px; border: 1px solid var(--pyrite-hairline); border-radius: 4px; font-size: 0.85em; line-height: 1.45; color: var(--pyrite-panel-muted); white-space: nowrap; }
.name-body .chip { flex: none; white-space: nowrap; }
.name-note { margin: 6px 0 0; color: var(--pyrite-panel-muted); }
.name-foot { margin: 6px 0 0; text-align: right; font-size: 0.9em; color: var(--pyrite-panel-muted); }
/* 0.3.26, narrative first: the story's answer (why, the proof links, the address line), the quick take, and the name
   check's own button and answer on the pill */
.deep-why-line { margin: 4px 0 0; color: var(--pyrite-panel-text); }
.deep-proof { display: flex; align-items: baseline; gap: 8px; margin: 6px 0 0; }
.deep-proof-label { flex: none; color: var(--pyrite-panel-muted); }
.deep-proof .deep-chips { margin-top: 0; align-items: baseline; }
.deep-proof-note { color: var(--pyrite-panel-amber); font-size: 0.9em; }
.deep-ca { margin: 6px 0 0; color: var(--pyrite-panel-muted); }
.deep-vote .deep-summary { margin: 2px 0 0; color: var(--pyrite-panel-muted); }
.deep-vote-took { margin: 4px 0 0; font-size: 0.9em; color: var(--pyrite-panel-muted); }
.pill .act-name { margin-left: 2px; }
.pill .act-name:disabled .face { opacity: 0.45; }
.pill .name-chip { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name-answer { font-weight: 600; color: var(--pyrite-panel-text); }
.name-answer[data-tone="green"] { color: var(--pyrite-panel-green); }
.name-answer[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.name-answer[data-tone="grey"] { color: var(--pyrite-panel-grey); }
.name-chips { margin-top: 6px; }
/* the launchpad check (0.3.30): its own box under the name check's. Its button (a magnifier over a rocket), the overall
   line and who can change its programs, then each claim: its glyph, verdict and kind, its words (a link to its page),
   why, and its evidence chips; then the programs, the fees seen, audits, flags, notes and the foot with Copy report */
.lp-box { padding: 8px 14px; border-bottom: 1px solid var(--pyrite-hairline); }
.lp-head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.lp-box .lp-check { flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 22px; }
.lp-box .lp-check svg { display: block; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 0.9; stroke-linecap: round; stroke-linejoin: round; }
.lp-run { flex: none; white-space: nowrap; color: var(--pyrite-panel-muted); }
.lp-step { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pyrite-panel-muted); }
.lp-target { margin: 6px 0 0; color: var(--pyrite-panel-muted); }
.lp-answer { margin: 4px 0 0; font-weight: 600; color: var(--pyrite-panel-text); }
.lp-answer[data-tone="green"], .lp-claim[data-tone="green"] .lp-glyph, .lp-claim[data-tone="green"] .lp-verdict { color: var(--pyrite-panel-green); }
.lp-answer[data-tone="amber"] { color: var(--pyrite-panel-amber); }
.lp-answer[data-tone="red"], .lp-claim[data-tone="red"] .lp-glyph, .lp-claim[data-tone="red"] .lp-verdict { color: var(--pyrite-panel-red); }
.lp-answer[data-tone="grey"], .lp-claim[data-tone="grey"] .lp-glyph, .lp-claim[data-tone="grey"] .lp-verdict { color: var(--pyrite-panel-grey); }
.lp-claims { list-style: none; margin: 6px 0 0; padding: 0; }
.lp-claim { padding: 4px 0; border-top: 1px solid var(--pyrite-hairline); }
.lp-line { display: flex; align-items: baseline; gap: 6px; }
.lp-glyph { flex: none; width: 1em; text-align: center; font-weight: 700; }
.lp-verdict { flex: none; font-weight: 600; }
.lp-kind { flex: none; padding: 0 4px; border: 1px solid var(--pyrite-hairline); border-radius: 4px; font-size: 0.85em; line-height: 1.45; color: var(--pyrite-panel-muted); white-space: nowrap; }
.lp-text { display: block; margin: 2px 0 0; overflow-wrap: anywhere; color: var(--pyrite-panel-text); }
.lp-why { margin: 2px 0 0; color: var(--pyrite-panel-muted); }
.lp-chips { margin-top: 4px; }
.lp-programs, .lp-fees { margin: 6px 0 0; }
.lp-label { margin: 0; color: var(--pyrite-panel-muted); font-size: 0.9em; }
.lp-fact { display: block; margin: 2px 0 0; overflow-wrap: anywhere; color: var(--pyrite-panel-text); }
.lp-flag { margin: 6px 0 0; color: var(--pyrite-panel-amber); }
.lp-note { margin: 6px 0 0; color: var(--pyrite-panel-muted); }
.lp-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 6px 0 0; font-size: 0.9em; color: var(--pyrite-panel-muted); }
/* the narrative-age tag (0.3.3): how long ago the first coin with this name (grey) or name and picture (amber)
   launched; a tag of its own after the pill's words, readable on the pill's surface whatever its tone */
.pill .tag { flex: none; padding: 0 4px; line-height: 14px; border: 1px solid var(--pyrite-hairline); border-radius: var(--pyrite-act-radius); color: var(--pyrite-text-muted); font-weight: 400; }
.pill .tag[data-tone="amber"] { border-color: var(--pyrite-amber-edge); color: var(--pyrite-amber-text); }
/* a pill with the tag may grow past the cap, by about the tag's width, so nothing is clipped at the larger text sizes */
.pill:has(> .tag) { max-width: calc(var(--pyrite-pill-max) + 14em); }
`;

export const REDUCED_MOTION_CSS = '\n@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }\n';

export const PAGE_CSS = `:host { all: initial; }\n[hidden] { display: none !important; }\n${tokenBlock(':host')}${MARK_CSS}${PILL_CSS}${PANEL_CSS}${REDUCED_MOTION_CSS}`;

export const POPUP_CSS = `
.popup { box-sizing: border-box; width: 380px; padding: 10px 12px 12px; font-family: ${cssVar('font')}; font-size: ${cssVar('font-size')};
  letter-spacing: ${cssVar('tracking')}; line-height: 1.4; color: ${cssVar('panel-text')}; background: ${cssVar('panel-surface')}; font-variant-numeric: tabular-nums; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: ${cssVar('weight')}; font-size: 15px; margin-bottom: 8px; }
.brand .mark { width: 20px; height: 20px; }
.row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid ${cssVar('hairline')}; }
.row .name { flex: none; width: 52px; color: ${cssVar('panel-muted')}; }
.row .value { flex: 1; min-width: 0; }
.sub { color: ${cssVar('panel-muted')}; padding: 0 0 4px 60px; }
.switch { min-width: 44px; }
.switch[aria-checked="true"], .size[aria-pressed="true"] { color: ${cssVar('panel-surface')}; background: ${cssVar('panel-text')}; }
.field { flex: 1; min-width: 0; box-sizing: border-box; font: inherit; letter-spacing: inherit; color: ${cssVar('panel-text')};
  background: ${cssVar('chip-surface')}; border: 1px solid ${cssVar('hairline')}; border-radius: 4px; padding: 2px 6px; }
.field::placeholder { color: ${cssVar('panel-muted')}; }
.field:focus-visible { outline: 2px solid ${cssVar('panel-muted')}; outline-offset: 1px; }
.text-sizes { display: flex; gap: 4px; }
.result { padding-top: 8px; }
.result .pill { position: static; max-width: 100%; margin-bottom: 6px; }
.result .panel { position: static; width: auto; max-width: none; box-shadow: none; }
/* the narrative-age tag (0.3.3): in the popup's width the tag goes under the pill's words when they do not fit */
.result .pill:has(> .tag) { flex-wrap: wrap; height: auto; min-height: ${cssVar('pill-height')}; row-gap: 2px; padding-top: 4px; padding-bottom: 4px; }
`;
