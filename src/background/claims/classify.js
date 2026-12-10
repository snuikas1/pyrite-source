import { stripInvisible } from '../../shared/text.js';
import { foldText } from '../text/fold.js';

export function claimInput(segments, siteFetched, domain) {
  return {
    words: segments
      .filter(
        (segment) =>
          segment.source !== 'narrative_post' &&
          (!siteFetched || (segment.source !== 'html' && segment.source !== 'code')),
      )
      .flatMap((segment) => segment.segments),
    domain,
  };
}

const SCALE_WORDS = '(?:k|m|b|mm|bn|million|billion|thousand)';

const CLAIM_OBJECTS = {
  percent: /\d(?:[.,]?\d){0,30}\s?(?:%|per ?cent\b|pct\b)/,
  amount: RegExp(
    `\\$\\s?\\d[\\d,.]{0,30}(?:\\s?${SCALE_WORDS}\\b)?|\\b\\d[\\d,.]{0,30}\\s?(?:${SCALE_WORDS}\\s?)?(?:sol|usdc|usdt|usd|dollars?|tokens?|days?|weeks?|months?|years?|yrs?|hours?|hrs?)\\b|\\b\\d{1,30} ?(?:mo|yrs?)\\b|\\b\\d[\\d,.]{0,30}\\s?(?:${SCALE_WORDS}\\s?)?\\$[a-z][a-z0-9]{1,9}\\b`,
  ),
  handle: /(?<![\w@./])@[a-z0-9_]{1,15}(?![\w])/,
  x_url: /\b(?:x|twitter)\.com\/(?!(?:i|intent|home|search|hashtag|share)\b)[a-z0-9_]{1,15}(?![\w])/,
  url: /\bhttps?:\/\/[a-z0-9-]+\.[a-z0-9.-]/,
  artefact:
    /\b(?:apps\.apple\.com\/|testflight\.apple\.com\/|play\.google\.com\/store\/apps\/|github\.com\/[a-z0-9-]+|(?:t|telegram)\.me\/[a-z0-9_]{2,29}bot\b)|(?<![\w@./])@[a-z0-9_]{2,28}bot\b/,
};

export const ADDRESS_IN_TEXT_RE =
  /(?<![1-9A-HJ-NP-Za-km-z])(?:[1-9A-HJ-NP-Za-km-z]{87,88}|[1-9A-HJ-NP-Za-km-z]{32,44})(?![1-9A-HJ-NP-Za-km-z])/;

const CLAIM_RULES = [
  {
    type: 'money',
    re: /\b(?:burn(?:s|ed|t|ing)?|incinerat(?:e|ed|es|ing|or)|buy ?-?backs?|bought back|buying back|(?:un)?lock(?:s|ed|ing)?(?! in ?(?:[^\s\w]|$))|vest(?:s|ed|ing)?|tax(?:es)?|creator (?:fees?|rewards?)|fees? (?:share|split|sharing|go(?:es)? to)|(?:share|split) of (?:the )?(?:creator )?fees?|charit(?:y|ies|able)|donat(?:e|es|ed|ing|ions?)|holder rewards?|rewards? (?:to|for) holders|reflections?|redistribut(?:e|es|ed|ing|ion)|cash ?back)\b/,
    objects: ['percent', 'amount', 'address'],
  },
  {
    type: 'money',
    re: /(?<!\b(?:service|operating|network|platform|gas|transaction|withdrawal|deposit|listing|bridge|setup|management|performance|protocol|node) )\bfees? (?:will (?:be )?|are (?:being )?|get |is |were )?(?:used|spent|allocated|directed|reinvested) (?:for|on|to|towards?|into)\b|\bfees? (?:will )?(?:fund|go towards?|pay for)\b/,
    objects: [],
  },
  {
    type: 'partners',
    re: /\b(?:partner(?:s|ed|ing|ship|ships)?|backed by|backers?|investors?|invested by|investment from|incubat(?:ed|or|ion)|accelerat(?:ed|or)|funded by|supported by|collab(?:s|oration|orations|orating|orated)?|advis(?:ors?|ers?|ed by))\b/,
    objects: ['handle', 'x_url', 'url'],
  },
  {
    type: 'product',
    re: /\b(?:app|apps|application|dapp|bots?|repos?|repository|github|open ?-?sourced?|source code|download|install|extension|terminal|testflight|sdk)\b/,
    objects: ['artefact'],
  },
  {
    type: 'product',
    re: /\b(?:lands? (?:straight |directly )?in(?:to)? your (?:[a-z]+ )?wallet|(?:sent|sends|paid|pays|airdropped) (?:straight |directly )?(?:in)?to your (?:[a-z]+ )?wallet|(?:pays|we pay|we will pay|we'll pay) (?:the|your|all)(?: [a-z]+)? fees?|launch your (?:own )?(?:coin|token|memecoin|meme coin)s?)\b/,
    objects: [],
  },
  {
    type: 'product',
    re: /(?:\b(?:tag|mention|ping)\s+@[a-z0-9_]{1,15}|\b(?:reply|replies|post|comment)(?: or (?:reply|post))? with\W{0,4}@[a-z0-9_]{1,15})(?![a-z0-9_])[^.!?\n]{0,60}?\b(?:ca|contract(?: address)?|token address|mint)\b/,
    objects: [],
  },
  {
    type: 'links',
    re: /\b(?:(?:our|my) (?:lead )?(?:dev|devs|developers?|founders?|co-?founders?|ceo|cto)\b|the (?:lead )?(?:dev|developer|founder|co-?founder|ceo|cto)(?: is\b| ?[:=])|our team\b|(?:dev|devs|developers?|founders?|co-?founders?|ceo|cto|team) ?[:=]|doxx(?:ed)?\b|kyc(?:'d|ed)?\b|(?:built|created|founded|made|run) by\b|official (?:x|twitter|account|handle|page|channel|telegram|tg|dev|team)\b)/,
    objects: ['handle', 'x_url'],
  },
];

export function classifyClaim(text) {
  const folded = foldText(text);
  const objects = Object.keys(CLAIM_OBJECTS).filter((key) => CLAIM_OBJECTS[key].test(folded));
  if (ADDRESS_IN_TEXT_RE.test(stripInvisible(text))) {
    objects.push('address');
  }
  const rules = CLAIM_RULES.filter((rule) => rule.re.test(folded));
  return {
    keywords: [...new Set(rules.map((rule) => rule.type))],
    objects,
    types: [
      ...new Set(
        rules
          .filter((rule) => rule.objects.length === 0 || rule.objects.some((object) => objects.includes(object)))
          .map((rule) => rule.type),
      ),
    ],
  };
}
