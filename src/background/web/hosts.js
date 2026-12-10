export function isHostOrSubdomain(host, domain) {
  const hostLower = host.toLowerCase().replace(/\.$/, '');
  const domainLower = domain.toLowerCase();
  return domainLower !== '' && (hostLower === domainLower || hostLower.endsWith(`.${domainLower}`));
}

export function hostOf(url) {
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
    return parsed.hostname === '' ? null : parsed.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

const LINK_HUB_HOSTS = [
  't.co',
  'bit.ly',
  'tinyurl.com',
  'linktr.ee',
  'link3.to',
  'taplink.cc',
  'beacons.ai',
  'lnk.bio',
  'bio.link',
  'solo.to',
  'allmylinks.com',
  'linkin.bio',
  'dub.sh',
  'ow.ly',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'is.gd',
  'tiny.cc',
  'shorturl.at',
];

export function isLinkHub(url) {
  const host = hostOf(url);
  return host !== null && LINK_HUB_HOSTS.some((hub) => isHostOrSubdomain(host, hub));
}
