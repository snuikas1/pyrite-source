const CHAIN_TICKERS =
  '(?:ETH|BTC|BNB|BSC|SOL|BASE|ARB|OP|MATIC|POL|AVAX|TRX|TON|SUI|APT|SEI|NEAR|FTM|CRO|ADA|DOT|XRP|LTC|ATOM|BERA|INJ|MON)';

const CA_WORDS = String.raw`(?:CA|contract(?:\s*address)?|token\s*(?:address|contract)|mint\s*address)`;

const CA_LEAD = String.raw`^(?:(?:the|our|official|\$(?!${CHAIN_TICKERS}\b)[A-Za-z0-9]{1,15})\s+)*`;

const YET_END = String.raw`(?:\s+yet)?(?=\s*(?:[.!?…]|$))`;

const SOON_WORDS = String.raw`(?:coming\s*soon|(?:soon|pending)(?=\s*(?:[.!?…]|$))|tba|tbd|to\s*be\s*announced|not\s*(?:yet\s*)?(?:launched|live|deployed|released|published)${YET_END}|will\s*be\s*(?:posted|published|announced|revealed|shared|released|live))`;

const CA_SOON_RE = new RegExp(String.raw`${CA_LEAD}${CA_WORDS}\s*[:：\-–—]?\s*(?:is\s*)?${SOON_WORDS}\b`, 'i');

const TOKEN_NOT_LIVE_RE = new RegExp(
  String.raw`${CA_LEAD}(?:token|coin)\s*(?:is\s*|has\s*)?not\s*(?:yet\s*)?(?:been\s*)?(?:launched|live|deployed|released)${YET_END}`,
  'i',
);

const CA_LABEL_LINE_RE = new RegExp(String.raw`${CA_LEAD}${CA_WORDS}\s*[:：]?$`, 'i');

function caComingSoonText(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line =
      CA_LABEL_LINE_RE.test(lines[i]) && lines[i + 1] !== undefined ? `${lines[i]} ${lines[i + 1]}` : lines[i];
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      if (CA_SOON_RE.test(sentence) || TOKEN_NOT_LIVE_RE.test(sentence)) {
        return sentence.slice(0, 200);
      }
    }
  }
  return null;
}

export function caComingSoon(mint, addresses, text) {
  return mint !== '' && addresses.some((address) => address.address === mint) ? null : caComingSoonText(text);
}
