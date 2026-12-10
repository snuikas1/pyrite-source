import { DAY_MS, HOUR_MS } from './time.js';

const SLOT1_TEXT = {
  no_own_site: 'no own site',
  no_site: 'no site',
  links_unavailable: 'links unavailable',
  age_check_failed: 'age check failed',
  site_unreachable: 'site unreachable',
  site_blocks_check: 'site blocks check',
  waiting_for_index: 'waiting for index',
  not_indexed: 'coin not indexed yet',
  no_domain: 'site: no domain',
  link_not_checkable: 'link not checkable',
  // 0.3.14 (item 6): the site's age held while a later stage can still lower it (its certs, or the whole coin's)
  age_pending: 'checking site age',
};

const SLOT2_TEXT = {
  checking: 'checking…',
  failed: 'check failed',
  clear: '',
};

export function formatAge(ms) {
  const hours = Math.floor(ms / HOUR_MS);
  if (hours < 1) {
    return '<1h';
  }
  if (hours < 48) {
    return `${hours}h`;
  }
  const days = Math.floor(ms / DAY_MS);
  return days < 60
    ? `${days}d`
    : days < 365
      ? `${Math.min(Math.floor(days / 30), 11)}mo`
      : `${Math.floor(days / 365)}y`;
}

export function slot1Text(slot1) {
  switch (slot1.state) {
    case 'age':
      return `site ${formatAge(slot1.ageMs)}`;
    case 'aged_domain':
      return `site ${formatAge(slot1.siteAgeMs)} · domain ${slot1.domainYear}`;
    case 'story_site':
      return `story's site ${formatAge(slot1.ageMs)}`;
    case 'free_subdomain':
      return `${slot1.suffix} site`;
    case 'launchpad_page':
      return `${slot1.launchpad} page`;
    case 'age_unknown':
      return `domain age unknown (.${slot1.tld})`;
    default:
      return SLOT1_TEXT[slot1.state];
  }
}

export function slot2Text(slot2) {
  switch (slot2.state) {
    case 'finding':
      return `${slot2.colour === 'red' ? '✕' : '!'} ${slot2.text}${slot2.more > 0 ? ` +${slot2.more}` : ''}`;
    default:
      return SLOT2_TEXT[slot2.state];
  }
}

export function checkingText(what) {
  return `checking ${what}`;
}
