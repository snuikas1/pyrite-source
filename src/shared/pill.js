import { pillReasonText } from './reasons.js';

const PILL_PRIORITY = [
  'other_ca_on_site',
  'domain_not_registered',
  'parked_domain',
  'ca_coming_soon',
  'x_links_other_ca',
  'x_links_other_site',
  'x_bio_other_mint',
  'impersonates_verified',
  'x_swapped',
  'x_renamed',
  'copycat',
];

function pillSortKey(finding, row) {
  const colourRank = finding.colour === 'red' ? 0 : 1;
  if (row.block === 'claims') {
    return [colourRank, 1, 0];
  }
  const index = PILL_PRIORITY.indexOf(finding.reason.id);
  return [colourRank, 0, index === -1 ? PILL_PRIORITY.length : index];
}

export function lastRowPerKey(rows) {
  const byKey = new Map();
  for (const row of rows) {
    byKey.set(row.key, row);
  }
  return [...byKey.values()];
}

export function pillFindings(rows) {
  const list = [];
  lastRowPerKey(rows).forEach((row, i) => {
    if (row.row !== 'finding' || row.colour === 'none') {
      return;
    }
    const finding = {
      key: row.key,
      colour: row.colour,
      reason: row.reason,
      receipts: row.receipts,
    };
    list.push({
      f: finding,
      k: pillSortKey(finding, row),
      i,
    });
  });
  list.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.i - b.i);
  return list.map((entry) => entry.f);
}

export function idleSlot2(status) {
  return {
    state: status.ended ? (status.failed ? 'failed' : 'clear') : 'checking',
  };
}

export function pillModel(shortCa, rows, status) {
  const unique = lastRowPerKey(rows);
  const siteRow = unique.find((row) => row.row === 'site');
  if (!siteRow) {
    return {
      phase: 'reset',
      shortCa,
    };
  }
  const findings = pillFindings(unique);
  const worst = findings[0];
  return worst
    ? {
        phase: 'result',
        slot1: siteRow.slot1,
        slot2: {
          state: 'finding',
          colour: worst.colour,
          text: pillReasonText(worst.reason),
          more: findings.length - 1,
        },
      }
    : {
        phase: 'result',
        slot1: siteRow.slot1,
        slot2: idleSlot2(status),
      };
}
