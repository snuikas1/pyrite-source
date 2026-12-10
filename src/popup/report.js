import { deepView, seconds } from '../shared/panel/deep-view-model.js';
import { shortAddress } from '../shared/reasons.js';
import { scoreboardLines } from '../shared/scoreboard-report.js';

// one answer's lines (part: its view): the verdict, the situation, why, the news date, each proof page and the page
// that shows the coin's address
function answerLines(result, part, pad) {
  const lines = [`${pad}${part.answer.text}${result.said === undefined ? '' : ` (Claude said: ${result.said})`}`];
  if (part.summary !== null) {
    lines.push(`${pad}summary: ${part.summary}`);
  }
  if (part.why !== null) {
    lines.push(`${pad}why: ${part.why}`);
  }
  if (part.newsDate !== null) {
    lines.push(`${pad}news date: ${result.newsDate.date} (${part.newsDate.text})${part.newsDate.title === '' ? '' : `: ${part.newsDate.title}`}`);
  }
  for (const page of result.proof) {
    lines.push(`${pad}proof (${page.kind}${typeof page.ageDays === 'number' ? `, site ${page.ageDays}d old` : ''}): ${page.url}`);
  }
  if (result.ca !== undefined) {
    lines.push(`${pad}coin address shown on: ${result.ca.url}`);
  }
  return lines;
}

function deepReport(deeps) {
  if (deeps.length === 0) {
    return [];
  }
  const lines = ["Story checks this session (Claude's opinion from web research, not a verdict; counted nowhere above):"];
  for (const deep of [...deeps].sort((a, b) => b.startedAt - a.startedAt)) {
    const label = `${deep.ticker ?? '?'} ${shortAddress(deep.mint)}`;
    if (deep.state === 'running') {
      lines.push(`  ${label} | running`);
      continue;
    }
    if (deep.state === 'failed') {
      lines.push(`  ${label} | stopped: ${deep.reason}, after ${seconds(deep.ms)}`);
      continue;
    }
    const section = deepView(deep, deep.startedAt + deep.ms, true).section;
    lines.push(`  ${label} | ${section.footer}`);
    // a split: both checks' answers, each under its own line
    if (section.split !== undefined) {
      lines.push(`    ${section.answer.text}`);
      const done = deep.checks.filter((check) => check.state === 'done');
      section.split.forEach((part, i) => {
        lines.push(`    check ${i + 1} of ${section.split.length} (${part.took}):`);
        lines.push(...answerLines(done[i].result, part, '      '));
      });
      continue;
    }
    lines.push(...answerLines(deep.result, section, '    '));
  }
  return lines;
}

function percentile(values, p) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(Math.max(Math.ceil(p * sorted.length) - 1, 0), sorted.length - 1)];
}

const numbersOnly = (values) => values.filter((value) => typeof value === 'number');

const secondsText = (ms) => (ms === null ? '-' : `${(ms / 1e3).toFixed(1)}`);

const p50p90 = (values, format) => `${format(percentile(values, 0.5))}/${format(percentile(values, 0.9))}`;

function countEntries(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const pad2 = (n) => String(n).padStart(2, '0');

const localTime = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

// what deep checks run on: the popup's pick (0.3.2), or else the bridge's own default
const pickText = (pick, fallback) => (pick != null ? `${pick} (picked)` : (fallback ?? '-'));

export function reportText(info) {
  const entries = info.entries;
  const lines = [
    `Pyrite report ${localTime(info.now)}`,
    `Pyrite ${info.version}, build ${info.build}`,
    info.userAgent,
    '',
    `Claude: ${info.claudeState}, model ${pickText(info.picks?.model, info.model)}, effort ${pickText(info.picks?.effort, info.effort)}, checks ${info.checks ?? 'one'}`,
    `Plan: ${info.plan}`,
    `Helius: key set ${info.keyed ? 'yes' : 'no'}`,
    '',
    `Scans: ${entries.length} total, ${entries.filter((entry) => entry.host !== null).length} with a site, ${entries.filter((entry) => entry.errors.length > 0).length} failed`,
    `Slot 1 p50/p90: ${p50p90(numbersOnly(entries.map((entry) => entry.slot1Ms)), secondsText)} s`,
    '',
    'Coins, newest first:',
    ...[...entries]
      .reverse()
      .flatMap((entry) => [
        `  ${localTime(new Date(entry.at))} ${entry.ticker ?? '?'} ${shortAddress(entry.mint)} | ${entry.pill} | slot 1 ${secondsText(entry.slot1Ms)} s`,
        ...(entry.launchpad ? [`    launchpad ${entry.launchpad}`] : []),
      ]),
    '',
    'Errors:',
    ...countEntries(entries.flatMap((entry) => entry.errors)).map(([error, count]) => `  ${error} ${count}`),
    '',
  ];
  const place = entries.at(-1)?.place ?? null;
  lines.push(
    place === null
      ? 'Pill: -'
      : `Pill: list ${place.listW ?? '?'}px, chips ${place.chips ?? '?'}, content ${place.contentW ?? '?'}px, ${place.mode === 'after' ? `dx ${place.dx}` : place.mode}`,
  );
  const deepLines = deepReport(info.deep ?? []);
  if (deepLines.length > 0) {
    lines.push('', ...deepLines);
  }
  const board = scoreboardLines(info.scoreboard ?? []);
  if (board.length > 0) {
    lines.push('', ...board);
  }
  return lines.join('\n');
}
