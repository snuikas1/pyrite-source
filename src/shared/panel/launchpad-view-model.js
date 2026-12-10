import { CLAIM_LABELS, VERDICT_WORDS, feesLine, launchpadReport, programLine } from '../launchpad-state.js';
import { FAILURE_TEXT, elapsed, seconds } from './deep-view-model.js';

// The launchpad check (0.3.30): does a launchpad do what it says? Its button is in the panel's own box (a magnifier over
// a rocket) and in the popup, for the site in the open tab; its answer is one line for all the claims, one for who can
// change its programs, then each claim with its verdict, why and evidence, the programs, the fees seen, and Copy report.

export const LAUNCHPAD_TITLE = 'Does its launchpad do what it says?';

export const LAUNCHPAD_ELAPSED_CLASS = 'lp-elapsed';

export const LAUNCHPAD_LABEL =
  "Check launchpad: reads its pages, its site's code and its programs on chain, and checks each claim (Claude's part uses plan quota)";

// a magnifier over a rocket, in the 10 by 10 box every Pyrite icon is drawn in
export const LAUNCHPAD_ICON =
  'M2.7.6C4 1.5 4.5 3 4.5 4.6v2.2H.9V4.6C.9 3 1.4 1.5 2.7.6ZM3.3 3.4a.6.6 0 1 1-1.2 0 .6.6 0 1 1 1.2 0M.9 5.4.3 7.4.9 6.8M4.5 5.4l.6 2-.6-.6M2.1 7.4l.6 1.8.6-1.8M9.1 5a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 1 1 3.4 0M8.6 6.3l1 1.1';

const LAUNCHPAD_FAILURE_TEXT = {
  ...FAILURE_TEXT,
  'connection dropped': 'connection dropped, press Check launchpad again',
  timeout: 'no answer within its time limit (4 minutes)',
  'launchpad busy': 'another launchpad check is running; wait for it',
  'launchpad unavailable': 'the Claude helper has no launchpad check; run the installer again',
  'not a launchpad': 'this tab is not a launchpad site',
  'no site': 'this tab has no site to check',
  'no coin': 'this coin is not known yet; press again in a moment',
  'launchpad unknown': "this coin's launchpad is not known",
};

export const launchpadFailureText = (reason) => LAUNCHPAD_FAILURE_TEXT[reason] ?? reason;

const PHASE_TEXT = {
  site: 'reading its pages…',
  code: "reading its site's code…",
  chain: 'reading its programs on chain…',
  claude: 'starting Claude…',
};

const STEP_WORDS = {
  search: 'searching',
  read: 'reading',
};

const VERDICT_GLYPH = {
  holds: '✓',
  does_not_hold: '✕',
  cant_verify: '?',
};

const VERDICT_TONE = {
  holds: 'green',
  does_not_hold: 'red',
  cant_verify: 'grey',
};

const CLAUDE_NOTE = {
  off: "Claude is off: only Pyrite's own chain reads gave verdicts.",
  unavailable: "The Claude helper has no launchpad check: only Pyrite's own chain reads gave verdicts.",
  unreadable: "Claude's answer could not be read: only Pyrite's own chain reads gave verdicts.",
};

const solscan = (address) => `https://solscan.io/account/${address}`;

// The box's model: `state` is the check's state (launchpad-state.js parseLaunchpadState) or null; `canCheck` whether
// the button can be pressed (a coin's panel: the coin is known)
export function launchpadView(state, now, canCheck, hint = LAUNCHPAD_LABEL) {
  const empty = {
    running: null,
    busy: false,
    answer: null,
    chain: null,
    target: null,
    summary: null,
    claims: [],
    programs: [],
    fees: [],
    audits: [],
    flags: [],
    notes: [],
    foot: null,
    report: null,
  };
  if (state?.state === 'running') {
    return {
      ...empty,
      button: { disabled: true, hint: 'The launchpad check is running' },
      running: {
        elapsed: elapsed(state.startedAt, now),
        step: state.step === null ? PHASE_TEXT[state.phase] : `${STEP_WORDS[state.step.kind]}: ${state.step.text}`,
      },
      busy: true,
      target: state.target.name === '' ? null : `Checking ${state.target.name}`,
      foot: state.ran === undefined ? null : `running on ${state.ran}`,
      announce: 'Launchpad check started: reading its pages, its code and the chain.',
    };
  }
  const button = { disabled: !canCheck, hint };
  if (state === null) {
    return { ...empty, button, announce: '' };
  }
  if (state.state === 'failed') {
    const reason = launchpadFailureText(state.reason);
    return { ...empty, button, notes: [`Launchpad check stopped: ${reason}.`], announce: `Launchpad check stopped: ${reason}.` };
  }
  const r = state.result;
  const unread = r.pages.filter((p) => p.status !== 'read' && p.status !== 'app');
  const notes = [
    ...(CLAUDE_NOTE[r.claude] !== undefined ? [CLAUDE_NOTE[r.claude]] : r.claude !== 'answered' ? [`Claude did not answer (${launchpadFailureText(r.claude)}): only Pyrite's own chain reads gave verdicts.`] : []),
    ...(r.pages.length > 0 && unread.length === r.pages.length ? [`Its pages could not be read (${unread[0].status}).`] : []),
    ...(typeof r.chainFailed === 'string' ? [`The chain read was cut short (${r.chainFailed}).`] : []),
  ];
  const lookups = state.lookups === null ? null : `${state.lookups.allowed} web ${state.lookups.allowed === 1 ? 'lookup' : 'lookups'}`;
  return {
    ...empty,
    button,
    answer: { tone: r.overall.tone, text: r.overall.text },
    chain: r.overall.chain,
    target: `Checked ${r.target.name}`,
    summary: r.summary === '' ? null : r.summary,
    claims: r.claims.map((c) => ({
      glyph: VERDICT_GLYPH[c.verdict],
      tone: VERDICT_TONE[c.verdict],
      kind: CLAIM_LABELS[c.kind],
      text: c.text,
      page: c.url,
      verdict: VERDICT_WORDS[c.verdict],
      why: c.why === '' ? null : `${c.why}${c.by === 'code' ? ' (read on chain by Pyrite)' : ''}`,
      said: c.said === undefined ? null : `Claude said ${VERDICT_WORDS[c.said]}, with no evidence Pyrite saw.`,
      chips: c.evidence.map((e) => ({ label: `${e.label} ↗`, url: e.url })),
    })),
    programs: r.programs.map((p) => ({ text: programLine(p), url: solscan(p.address) })),
    fees: r.fees.map((f) => ({ text: feesLine(f), url: solscan(f.pool ?? f.program) })),
    audits: r.audits.map((a) => ({ label: `${a.name} ↗`, url: a.url })),
    flags: r.flags,
    notes,
    foot: [state.ran ?? null, seconds(state.ms), lookups].filter((part) => part !== null).join(' · '),
    report: (when) => launchpadReport(state, when),
    announce: `Launchpad check done: ${r.overall.text}.`,
  };
}
