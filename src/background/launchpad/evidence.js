// The launchpad check's text for Claude (0.3.30): one block opening with Pyrite's own tag, as the deep and name checks'
// do. The launchpad's pages and code are strangers' words (a launchpad page can carry text aimed at the model), so
// every piece of them is cleaned, capped and escaped so none can open or close a tag of its own; the chain facts are
// Pyrite's own reads, each with an id Claude cites as evidence.
import { CLAIM_LIMITS } from '../../shared/launchpad-state.js';
import { byteLength, truncateBytes, xmlBlock } from '../deep/xml.js';
import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { cleanText } from '../../shared/text.js';

// the bridge's LIMITS.launchpadLookups is the same
export const LAUNCHPAD_LOOKUP_LIMIT = 16;

// the bridge refuses a text over 48 KB; Pyrite's stays under this
export const LAUNCHPAD_TEXT_BYTES = 40 * 1024;

const PAGE_BYTES = [6000, 3500, 2000, 1000, 400, 0];

const CODE_TEXT_BYTES = 3000;

const text = (value, max) => escapeMarkup(cleanText(value, max));

// a page's text with its line breaks kept (blank lines folded), escaped, at most `bytes`
function pageText(raw, bytes) {
  const clean = cleanControlChars(String(raw ?? ''))
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
  return escapeMarkup(truncateBytes(clean, bytes, true));
}

const yesNo = (value) => (value === true ? 'yes' : value === false ? 'no' : 'unknown');

function programBlock(p) {
  return xmlBlock(
    'program',
    {
      id: p.id,
      address: p.address,
      name: p.name ?? '',
      found_by: p.from === 'code' ? `the site's code (${p.mentions} mentions)` : p.from === 'coin' ? "the coin's launch" : 'Pyrite knows this launchpad uses it',
      loader: p.loader,
      upgradeable: yesNo(p.upgradeable),
      upgrade_key: p.authority ?? '',
      key_held_by: p.authorityKind === null ? '' : `${p.authorityKind}${p.authorityName ? ` (${p.authorityName})` : ''}`,
      source_verified_by_ottersec: p.verified,
      repo: p.repo ?? '',
    },
    '',
  );
}

function feesBlock(f) {
  return xmlBlock(
    'fees',
    {
      id: f.id,
      program: f.program,
      pool: f.pool ?? '',
      recent_trades_read: String(f.read),
      moved_sol: String(f.moved),
    },
    f.recipients.map((r) => xmlBlock('gained', { address: r.address, in_trades: String(r.trades), median_share_percent: String(r.share) }, '')).join('\n'),
  );
}

function walletBlock(w) {
  return xmlBlock('wallet', { id: w.id, address: w.address, mentions_in_code: String(w.mentions), near_a_fee_word: w.fee ? 'yes' : 'no' }, '');
}

// The links on its pages that name an audit, as leads (Claude reads them; Pyrite shows only those it cites and saw)
export function auditLinks(pages) {
  const out = [];
  for (const page of pages) {
    for (const link of page.links ?? []) {
      if (out.length < 5 && /\baudit/i.test(`${link.url} ${link.text ?? ''}`) && !out.some((l) => l.url === link.url)) {
        out.push({ url: link.url, text: cleanText(link.text, 80) });
      }
    }
  }
  return out;
}

// The text, built to fit: each page's text is cut shorter until the whole is under LAUNCHPAD_TEXT_BYTES.
//   target   { kind, name, url, coin }
//   pages    readPages' list
//   claims   findClaims' list; settled: Map id → Pyrite's own verdict
//   chain    { programs, fees, wallets }
//   codeText the code's prose when the front page is drawn by its scripts ([] otherwise)
export function launchpadInput({ target, pages, claims, settled, chain, codeText = [] }) {
  const attrs = { lookup_limit: String(LAUNCHPAD_LOOKUP_LIMIT), checks: target.kind === 'coin' ? "a coin's launchpad" : 'a launchpad site' };
  const head = xmlBlock(
    'target',
    {
      name: cleanText(target.name, CLAIM_LIMITS.name),
      site: target.url ?? '',
      coin_mint: target.coin?.mint ?? '',
      coin_ticker: cleanText(target.coin?.ticker ?? '', 20),
      coin_pool: target.coin?.pool ?? '',
    },
    '',
  );
  const claimsBlock = xmlBlock(
    'claims',
    {},
    claims
      .map((c) => {
        const own = settled.get(c.id);
        return xmlBlock('claim', { id: c.id, kind: c.kind, page: c.url ?? '', from: c.from, ...(own && { settled_by_pyrite: own.verdict, pyrite_why: own.why }) }, text(c.text, CLAIM_LIMITS.text));
      })
      .join('\n'),
  );
  const chainBlock = xmlBlock('onchain', {}, [...chain.programs.map(programBlock), ...chain.fees.map(feesBlock), ...chain.wallets.map(walletBlock)].join('\n'));
  const audits = auditLinks(pages);
  const auditBlock = audits.length === 0 ? null : xmlBlock('audit_links', {}, audits.map((l) => xmlBlock('link', { url: l.url }, text(l.text, 80))).join('\n'));
  const codeBlock =
    codeText.length === 0 ? null : xmlBlock('code_text', {}, escapeMarkup(truncateBytes(codeText.map((s) => cleanText(s, 300)).join('\n'), CODE_TEXT_BYTES, true)));
  const build = (bytes) =>
    xmlBlock(
      'launchpad_check',
      attrs,
      [
        head,
        xmlBlock(
          'pages',
          {},
          pages
            .map((p) =>
              xmlBlock('page', { url: p.url, status: p.status }, p.status === 'read' || p.status === 'app' ? [xmlBlock('title', {}, text(p.title ?? '', 200)), ...(bytes === 0 ? [] : [xmlBlock('text', {}, pageText(p.text, bytes))])].join('\n') : ''),
            )
            .join('\n'),
        ),
        ...(codeBlock === null ? [] : [codeBlock]),
        claimsBlock,
        chainBlock,
        ...(auditBlock === null ? [] : [auditBlock]),
      ].join('\n'),
    );
  // the claims and chain facts are capped small, so the last try (titles only) always fits
  for (const bytes of PAGE_BYTES) {
    const input = build(bytes);
    if (bytes === 0 || byteLength(input) <= LAUNCHPAD_TEXT_BYTES) {
      return input;
    }
  }
}
