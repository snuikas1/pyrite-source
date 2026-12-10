// The verdict scoreboard's lines for Copy report (0.3.0): per verdict, the share of coins up and down and the median
// change at 1 h and 24 h. A private log of Pyrite's own calls, never advice. 0.3.26: the story check's six verdicts
// (entries logged before keep their old words), and no split into first coins and later copies (that check is gone).
const VERDICT_WORDS = {
  true: 'True',
  partly_true: 'Partly true',
  false: 'False',
  no_proof: 'No proof yet',
  shady_sources: 'Shady sources only',
  no_story: 'No story to check',
  split: 'Checks disagree',
  // logged before 0.3.26
  holds_up: 'Story checks out (before 0.3.26)',
  partly_holds_up: 'Partly true (before 0.3.26)',
  could_not_confirm: "Can't confirm (before 0.3.26)",
  does_not_hold_up: 'Story is false (before 0.3.26)',
};

const price = (p) => (p !== null && typeof p === 'object' && typeof p.usd === 'number' ? p.usd : null);
const pct = (x) => `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;
const share = (n, of) => `${Math.round((100 * n) / of)}%`;

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s.length === 0 ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

function changes(entries, key) {
  return entries.filter((e) => price(e.p0) !== null && price(e[key]) !== null).map((e) => price(e[key]) / price(e.p0) - 1);
}

function windowText(label, list) {
  if (list.length === 0) {
    return `${label} no prices yet`;
  }
  const up = list.filter((c) => c > 0).length;
  const down = list.filter((c) => c < 0).length;
  return `${label} n=${list.length} up ${share(up, list.length)} down ${share(down, list.length)} median ${pct(median(list))}`;
}

// the entries with a verdict (a vamp line's own entry, before 0.3.7, has none)
export function parseScoreboard(raw) {
  return Array.isArray(raw) ? raw.filter((e) => typeof e === 'object' && e !== null && typeof e.mint === 'string' && typeof e.at === 'number' && typeof e.verdict === 'string') : [];
}

export function scoreboardLines(log) {
  if (log.length === 0) {
    return [];
  }
  const missed = log.reduce((n, e) => n + ['p0', 'p1h', 'p24h'].filter((k) => e[k]?.missed === true).length, 0);
  const history = log.reduce((n, e) => n + ['p0', 'p1h', 'p24h'].filter((k) => e[k]?.source === 'geckoterminal').length, 0);
  const lines = [
    "Verdict scoreboard (a private log of Pyrite's own calls, not advice; prices from Dexscreener, past marks from GeckoTerminal):",
    `  ${log.length} verdicts logged; ${history} marks filled from GeckoTerminal, ${missed} missed`,
  ];
  const groupText = (entries) => `${windowText('1 h', changes(entries, 'p1h'))}; ${windowText('24 h', changes(entries, 'p24h'))}`;
  for (const [verdict, words] of Object.entries(VERDICT_WORDS)) {
    const entries = log.filter((e) => e.verdict === verdict);
    if (entries.length > 0) {
      lines.push(`  ${words} (${entries.length}): ${groupText(entries)}`);
    }
  }
  return lines;
}
