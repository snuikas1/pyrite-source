import { BRIDGE_LIMITS } from '../bridge/protocol.js';
import { byteLength, isoTime, xmlBlock } from './xml.js';

// The story check's input (0.3.26, narrative first): what the coin says, and nothing about the coin itself. The
// evidence (the coin's own words), the story evidence (the post it links, whole) and the social pages Pyrite read; no
// fees, no copycat block and no empty <claims>. `mode` is 'check' or 'quick' (the first glance: one step of lookups);
// `today` is the time now, since the story is often minutes old.
export function deepCheckInput(mint, evidence, storyEvidence, extras) {
  const attrs = {
    coin: `solana:${mint}`,
    today: isoTime(extras.now) ?? '',
    lookup_limit: String(extras.lookups),
    mode: extras.mode === 'quick' ? 'quick' : 'check',
  };
  const blocks = [extras.social ?? null].filter((block) => block !== null);
  const build = (withStory) =>
    xmlBlock('deep_check', attrs, [evidence, ...(withStory && storyEvidence !== '' ? [storyEvidence] : []), ...blocks].join('\n'));
  const full = build(true);
  return storyEvidence !== '' && byteLength(full) > BRIDGE_LIMITS.evidenceBytes ? build(false) : full;
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/g;

// Every http(s) address in the input, as written: the link guard counts them as seen (the post the coin links, the
// pages its site names). The input's text is escaped, so &amp; is read back as &; trailing punctuation is dropped.
export function inputLinks(input) {
  return [...new Set((input.match(URL_RE) ?? []).map((url) => url.replace(/&amp;/g, '&').replace(/[)\].,;:!?]+$/, '')))];
}
