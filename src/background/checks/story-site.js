import { DAY_MS } from '../../shared/time.js';
import { hasData, isComplete } from '../facts/fact.js';
import { mentionsAddress } from '../text/addresses.js';
import { escapeRegExp, foldText } from '../text/fold.js';

const YEAR_MS = 365 * DAY_MS;

export function isStorySite(coin, site, domainFact, pageFact) {
  const domain = domainFact !== null && hasData(domainFact) ? domainFact.data : null;
  if (
    site?.class !== 'own' ||
    coin.createdAt === null ||
    domain === null ||
    domain.outcome !== 'registered' ||
    domain.registeredAt === null ||
    coin.createdAt - domain.registeredAt < YEAR_MS
  ) {
    return false;
  }
  const page = pageFact !== null && isComplete(pageFact) && hasData(pageFact) ? pageFact.data : null;
  if (
    page === null ||
    page.state !== 'ok' ||
    page.textFrom === 'none' ||
    page.addresses.some((address) => address.address === coin.mint)
  ) {
    return false;
  }
  const text = [page.title ?? '', page.text, page.appText ?? ''].join('\n');
  if (mentionsAddress(text, coin.mint)) {
    return false;
  }
  const folded = foldText(text);
  return ![coin.symbol, coin.name]
    .map(foldText)
    .some(
      (name) => name !== '' && RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'u').test(folded),
    );
}
