import { getDomain } from 'tldts';

const PARKED_MAX_WORDS = 60;

export function neverDeployed(headers, doc, url) {
  if (!hasFewWords(doc.text)) {
    return null;
  }
  const server = (headers.get('server') ?? '').toLowerCase();
  return headers.get('x-vercel-error') === 'DEPLOYMENT_NOT_FOUND' ||
    (server === 'vercel' && /\bDEPLOYMENT_NOT_FOUND\b|This deployment cannot be found/i.test(doc.text))
    ? 'vercel DEPLOYMENT_NOT_FOUND'
    : server === 'netlify' && doc.title === 'Site not found' && /\bNetlify\b/.test(doc.text)
      ? 'netlify site not found'
      : (headers.get('x-lovable-serve-error') !== null || url.hostname.endsWith('.lovable.app')) &&
          (doc.title === 'No published build' || /No working published build found/i.test(doc.text))
        ? 'lovable no published build'
        : null;
}

function hasFewWords(text) {
  const re = /\S+/g;
  for (let i = 0; i < PARKED_MAX_WORDS; i++) {
    if (re.exec(text) === null) {
      return true;
    }
  }
  return false;
}

const DOMAIN_MARKETS = new Set([
  'expireddomains.com',
  'afternic.com',
  'sedo.com',
  'dan.com',
  'hugedomains.com',
  'atom.com',
  'buydomains.com',
]);

const FOR_SALE_RE = /\b(?:is|may be) for sale\b|\bdomain (?:name )?(?:is )?for sale\b|\bbuy (?:this|the) domain\b/i;

export function parkedSignature(headers, doc, target, final) {
  const assets = doc.assets.map((asset) => new URL(asset));
  if (
    assets.some((url) => /(?:^|\.)sedoparking\.com$/.test(url.hostname)) ||
    /(?:^|\.)sedo(?:parking)?\.com$/.test(final.hostname)
  ) {
    return 'sedo';
  }
  if (assets.some((url) => /^img\d*\.wsimg\.com$/.test(url.hostname) && url.pathname.startsWith('/parking-lander/'))) {
    return 'godaddy';
  }
  if (/^parking\//i.test(headers.get('server') ?? '')) {
    return 'parking server';
  }
  const title = doc.title ?? '';
  if (titleNamesDomain(title, target) || titleNamesDomain(title, final)) {
    if (/afternic/i.test(title)) {
      return 'afternic';
    }
    if (FOR_SALE_RE.test(title)) {
      return 'for sale';
    }
  }
  const domain = getDomain(final.hostname);
  return domain !== null && DOMAIN_MARKETS.has(domain) ? domain : null;
}

function titleNamesDomain(title, url) {
  const domain = getDomain(url.hostname, {
    allowPrivateDomains: true,
  });
  return (
    domain !== null &&
    new RegExp(String.raw`(?<![a-z0-9-])${domain.replaceAll('.', '\\.')}(?![a-z0-9-])`, 'i').test(title)
  );
}
