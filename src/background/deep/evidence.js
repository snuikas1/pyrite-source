import { EVIDENCE_BYTES } from '../bridge/protocol.js';
import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { foldText } from '../text/fold.js';
import { xEvidence } from './evidence-x.js';
import { clipText, textBlock } from './pieces.js';
import { byteLength, isoDate, xmlBlock } from './xml.js';

function onchainLines(coin, mint, curve) {
  const created = isoDate(coin.createdAt);
  const lines = [
    `coin ${clipText(coin.name, 60)} ($${clipText(coin.symbol, 20)}), mint ${coin.mint}, launchpad ${coin.launchpad}${created === null ? '' : `, created ${created}`}`,
  ];
  if (mint !== null) {
    lines.push(
      `token program ${mint.program === 'spl' ? 'SPL Token' : 'Token-2022'}, supply ${mint.supply} raw (${mint.decimals} decimals), mint authority ${mint.mintAuthority === null ? 'revoked' : 'set'}, freeze authority ${mint.freezeAuthority === null ? 'revoked' : 'set'}` +
        (mint.transferFeeBps === null ? '' : `, transfer fee ${mint.transferFeeBps} bps`),
    );
  }
  if (curve !== null) {
    lines.push(`pump bonding curve ${curve.complete ? 'complete (bonded)' : 'not complete'}`);
  }
  return lines.map((line) => escapeMarkup(cleanControlChars(line).replace(/\s+/g, ' ')));
}

export function buildEvidence(input) {
  const pageData = input.page?.data ?? null;
  const page = pageData !== null && pageData.state === 'ok' ? pageData : null;
  const htmlBlock =
    page === null
      ? null
      : textBlock(
          'html',
          page.finalUrl,
          page.text.split('\n'),
          page.links.filter((link) => link.from === 'html'),
          () => false,
          EVIDENCE_BYTES.html,
          foldText(page.text),
        );
  const htmlFolded = htmlBlock === null ? '' : foldText(htmlBlock.sections.map((section) => section.text).join('\n'));
  const codeStrings = input.code?.data?.strings ?? null;
  const appLines = page?.appText ? page.appText.split('\n') : [];
  const codeBudget =
    EVIDENCE_BYTES.code +
    (appLines.length > 0 ? EVIDENCE_BYTES.html - (htmlBlock === null ? 0 : byteLength(htmlBlock.block)) : 0);
  const codeBlock =
    page === null || (codeStrings === null && appLines.length === 0)
      ? null
      : textBlock(
          'code',
          page.finalUrl,
          [...appLines, ...(codeStrings ?? [])],
          page.links.filter((link) => link.from === 'code'),
          (folded) => htmlFolded.includes(folded),
          codeBudget,
          '',
          appLines.length,
        );
  const xBlock = xEvidence(input, EVIDENCE_BYTES.x);
  const attrs = {
    coin: `solana:${input.coin.mint}`,
    collected: isoDate(input.now),
  };
  const onchainBlock = xmlBlock(
    'onchain',
    {},
    onchainLines(input.coin, input.mint?.data ?? null, input.curve?.data ?? null).join('\n'),
  );
  const descriptionBudget =
    EVIDENCE_BYTES.chain - byteLength(xmlBlock('evidence', attrs, '')) - 3 - byteLength(onchainBlock) - 1;
  const description = input.coin.description;
  const descriptionBlock =
    description === null
      ? null
      : textBlock('metadata_description', null, description.split('\n'), [], () => false, descriptionBudget, '');
  const parts = [
    htmlBlock,
    codeBlock,
    xBlock,
    {
      block: [...(descriptionBlock === null ? [] : [descriptionBlock.block]), onchainBlock].join('\n'),
      sections: descriptionBlock?.sections ?? [],
    },
  ].filter((part) => part !== null);
  const text = xmlBlock('evidence', attrs, parts.map((part) => part.block).join('\n'));
  const sizeOf = (part) => (part === null ? 0 : byteLength(part.block));
  return {
    text,
    bytes: byteLength(text),
    parts: {
      html: sizeOf(htmlBlock),
      code: sizeOf(codeBlock),
      x: sizeOf(xBlock),
      chain: byteLength(text) - sizeOf(htmlBlock) - sizeOf(codeBlock) - sizeOf(xBlock),
    },
    sections: parts.flatMap((part) => part.sections),
  };
}
