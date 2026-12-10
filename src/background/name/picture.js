// The picture the name check is about (0.3.18): its bytes go to Claude as an image, and its public address to Yandex,
// which fetches it itself. Axiom's own copy comes first: every coin on Axiom has its picture at
// axiom-cdn/<mint>.webp (narrative.js), whatever its launchpad, so the check never waits on the scan. When that copy
// cannot be read, the scan's own picture (Dexscreener's or Jupiter's, copycats.js `ownImage`) is tried once.

// the scan's picture read's caps (narrative.js IMAGE_LIMITS: 512 KB), with a time of its own
export const PICTURE_LIMITS = {
  bytes: 512 * 1024,
  ms: 5000,
};

export const axiomPicture = (mint) => `https://axiomtrading-v2.axiom-cdn.io/${mint}.webp`;

// The picture types Claude takes (jpeg, png, gif, webp), told by their first bytes, never by a header or a name
export function pictureType(bytes) {
  const at = (i, ...values) => values.every((v, j) => bytes[i + j] === v);
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) {
    return null;
  }
  if (at(0, 0xff, 0xd8, 0xff)) {
    return 'image/jpeg';
  }
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png';
  }
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) {
    return 'image/gif';
  }
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) {
    return 'image/webp';
  }
  return null;
}

export function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

// One picture read: { url, type, data } (data in base64), or null when it is not one Claude takes, over the cap, or
// could not be read in time
export async function readPicture(ctx, url, signal) {
  const res = await ctx
    .fetch(url, {
      timeoutMs: PICTURE_LIMITS.ms,
      maxBytes: PICTURE_LIMITS.bytes,
      binary: true,
      signal,
    })
    .catch(() => null);
  if (res === null || !res.ok || res.status !== 200 || res.truncated) {
    return null;
  }
  const type = pictureType(res.body);
  return type === null
    ? null
    : {
        url: res.url,
        type,
        data: base64(res.body),
      };
}
