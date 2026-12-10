import { checkingText, slot1Text, slot2Text } from '../pill-text.js';
import { idleSlot2, lastRowPerKey, pillFindings, pillModel } from '../pill.js';
import { reasonText, shortAddress } from '../reasons.js';
import { receiptChips } from '../receipt-links.js';
import { PAIR_KEY_PREFIX } from '../rows.js';

const isPairRow = (row) => row.row === 'finding' && row.key.startsWith(PAIR_KEY_PREFIX);

// 0.3.31: the one finding the panel says outright, above "show all": the story check's own post could not be read
const POST_UNREAD_KEY = 'finding:x_post_unread';

function pairItems(rows) {
  return rows
    .filter(isPairRow)
    .filter((row) => row.colour === 'none')
    .map((row) => ({
      key: row.key,
      tone: 'grey',
      glyph: '·',
      reason: reasonText(row.reason),
      chips: rowChips(row),
    }));
}

const CHECK_FAILED = 'check failed';

function pillTone(slot2) {
  switch (slot2.state) {
    case 'finding':
      return slot2.colour;
    case 'checking':
      return 'checking';
    case 'failed':
      return 'error';
    case 'clear':
      return 'grey';
  }
}

// The pill's own text (0.3.26): only whether Pyrite is still reading the coin or the read failed. The free checks' findings (the site,
// the X account, the pairs) are in the panel under "show all"; the story's verdict and the name check sit beside it.
export function pillView(scan) {
  const shortCa = shortAddress(scan.mint ?? scan.address);
  const model = pillModel(shortCa, lastRowPerKey(scan.rows), scan);
  if (model.phase === 'reset') {
    return scan.ended
      ? scan.failed
        ? {
            tone: 'error',
            slot1: null,
            slot1Short: null,
            slot2: CHECK_FAILED,
            title: `${CHECK_FAILED}: ${shortCa}`,
          }
        : null
      : {
          tone: 'checking',
          slot1: null,
          slot1Short: null,
          slot2: checkingText(shortCa),
          title: checkingText(shortCa),
        };
  }
  const idle = idleSlot2(scan);
  const slot2 = slot2Text(idle);
  return {
    tone: pillTone(idle),
    slot1: null,
    slot1Short: null,
    slot2,
    title: slot2 === '' ? `Pyrite: ${shortCa}` : `${slot2}: ${shortCa}`,
  };
}

const RETRY_HINT = 'The check stopped. Press retry to run it again.';

export function agoText(at, now) {
  if (at === null) {
    return null;
  }
  const minutes = Math.floor(Math.max(now - at, 0) / 6e4);
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
}

const OTHER_COIN_REASONS = new Set([
  'other_ca_on_site',
  'other_token_in_code',
  'x_links_other_ca',
  'x_bio_other_mint',
]);

const chartChips = (row) =>
  OTHER_COIN_REASONS.has(row?.reason?.id) && Array.isArray(row.receipts)
    ? row.receipts
        .filter(
          (receipt) =>
            receipt?.template === 'solscan_account' &&
            typeof receipt.address === 'string' &&
            /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(receipt.address),
        )
        .map((receipt) => ({
          label: 'chart ↗',
          url: `https://dexscreener.com/solana/${encodeURIComponent(receipt.address)}`,
        }))
    : [];

// a row's chips: the chart, then its receipts; 0.3.3: a coin's Axiom page first ("axiom ↗", then chart ↗, account ↗)
const isAxiom = (receipt) => receipt?.template === 'axiom_pool';
const rowChips = (row) =>
  Array.isArray(row.receipts) && row.receipts.some(isAxiom)
    ? [...receiptChips(row.receipts.filter(isAxiom)), ...chartChips(row), ...receiptChips(row.receipts.filter((receipt) => !isAxiom(receipt)))]
    : [...chartChips(row), ...receiptChips(row.receipts)];

export function panelModel(scan, now) {
  const rows = lastRowPerKey(scan.rows);
  const items = pillFindings(rows).map((finding) => ({
    key: finding.key,
    tone: finding.colour,
    glyph: finding.colour === 'red' ? '✕' : '!',
    reason: reasonText(finding.reason),
    chips: rowChips(finding),
  }));
  items.push(...pairItems(rows));
  const idle = idleSlot2(scan);
  const postUnread = rows.find((row) => row.key === POST_UNREAD_KEY);
  const blockItems = (block) =>
    rows
      .filter(
        (row) =>
          row.row === 'finding' && row.block === block && row.colour === 'none' && !isPairRow(row) && row.key !== POST_UNREAD_KEY,
      )
      .map((row) => ({
        key: row.key,
        tone: 'grey',
        glyph: '·',
        reason: reasonText(row.reason),
        chips: rowChips(row),
      }));
  const siteRow = rows.find((row) => row.row === 'site');
  const siteItems =
    siteRow === undefined
      ? []
      : [
          {
            key: siteRow.key,
            tone: 'grey',
            glyph: '·',
            reason: slot1Text(siteRow.slot1),
            chips: receiptChips(siteRow.receipts),
          },
        ];
  return {
    shortCa: shortAddress(scan.mint ?? scan.address),
    ca: scan.mint ?? scan.address,
    site: siteRow === undefined ? null : slot1Text(siteRow.slot1),
    checked: agoText(scan.updatedAt, now),
    status: idle.state === 'clear' ? null : slot2Text(idle),
    hint: idle.state === 'failed' ? RETRY_HINT : null,
    notice: idle.state === 'clear' && postUnread !== undefined ? reasonText(postUnread.reason) : null,
    items,
    blocks: [
      {
        block: 'site',
        title: 'Site',
        items: [...siteItems, ...blockItems('site')],
      },
      {
        block: 'x',
        title: 'X',
        items: blockItems('x'),
      },
    ],
  };
}
