import { parse } from 'tldts';

const MAX_BODY_BYTES = 2097152;

export function createSafeFetch(fetchImpl = (url, init) => fetch(url, init)) {
  return async (url, opts) => {
    const target = checkUrl(url);
    if (!target) {
      return {
        ok: false,
        reason: 'refused host',
        status: null,
        url,
      };
    }
    const controller = new AbortController();
    const deadline = new Promise((resolve, reject) =>
      controller.signal.addEventListener('abort', () => reject(Error('deadline')), {
        once: true,
      }),
    );
    deadline.catch(() => undefined);
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    const onAbort = () => controller.abort();
    if (opts.signal?.aborted) {
      controller.abort();
    }
    opts.signal?.addEventListener('abort', onAbort, {
      once: true,
    });
    let status = null;
    let finalUrl = target.href;
    try {
      const isPost = opts.json !== undefined;
      const res = await Promise.race([
        fetchImpl(target.href, {
          method: isPost ? 'POST' : 'GET',
          headers: isPost
            ? {
                'content-type': 'application/json',
              }
            : undefined,
          body: isPost ? JSON.stringify(opts.json) : undefined,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'follow',
          signal: controller.signal,
          // 0.3.14: a read that must not wait behind the same request in the browser's HTTP cache (x/fetch.js fxBefore)
          ...(opts.noStore
            ? {
                cache: 'no-store',
              }
            : {}),
        }),
        deadline,
      ]);
      status = res.status;
      finalUrl = res.url || target.href;
      if (!checkUrl(finalUrl)) {
        controller.abort();
        return {
          ok: false,
          reason: 'refused host',
          status,
          url: finalUrl,
        };
      }
      if (res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0) {
        return {
          ok: false,
          reason: 'unreachable',
          status: null,
          url: finalUrl,
        };
      }
      if (isChallengeHeaders(res.headers)) {
        controller.abort();
        return {
          ok: false,
          reason: 'challenge',
          status,
          url: finalUrl,
        };
      }
      // binary (0.3.0, the coin pictures): the body's bytes, not text, and no challenge-page test
      const { body, truncated } = opts.binary
        ? await readBytes(res, opts.maxBytes ?? MAX_BODY_BYTES, deadline)
        : await readBody(res, opts.maxBytes ?? MAX_BODY_BYTES, deadline);
      return !opts.binary && isHtmlType(res.headers) && isChallengePage(body)
        ? {
            ok: false,
            reason: 'challenge',
            status,
            url: finalUrl,
          }
        : isAcceptedStatus(res.status)
          ? {
              ok: true,
              status: res.status,
              url: finalUrl,
              redirected: res.redirected,
              headers: res.headers,
              body,
              truncated,
            }
          : {
              ok: false,
              reason: `http ${res.status}`,
              status,
              url: finalUrl,
              // 0.3.6: a refusal's headers too, for Jupiter's x-ratelimit-reset on a 429 (services/jupiter.js)
              headers: res.headers,
            };
    } catch {
      return {
        ok: false,
        reason: controller.signal.aborted ? 'timeout' : 'unreachable',
        status,
        url: finalUrl,
      };
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  };
}

// 404 and 410 count as answers: the checks read them as "no such page or record", not as a failure.
function isAcceptedStatus(status) {
  return (status >= 200 && status < 300) || status === 404 || status === 410;
}

const BLOCKED_HOST_RE = /(?:^|\.)(?:arpa|onion|nip\.io|sslip\.io|localtest\.me)$/;

// Only https on the default port, to a public (ICANN) registrable domain: no IP addresses, no user or password,
// no .arpa/.onion and no hosts that resolve to an address named in them (nip.io, sslip.io, localtest.me).
// Checked again on the final URL after redirects.
function checkUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    (parsed.port !== '' && parsed.port !== '443') ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return null;
  }
  const host = parsed.hostname;
  if (host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || BLOCKED_HOST_RE.test(host.replace(/\.$/, ''))) {
    return null;
  }
  const parsedHost = parse(host);
  return parsedHost.isIcann && parsedHost.domain !== null && !parsedHost.isIp ? parsed : null;
}

function isChallengeHeaders(headers) {
  return (
    (headers.get('cf-mitigated') ?? '').toLowerCase() === 'challenge' || headers.get('x-vercel-mitigated') !== null
  );
}

function isHtmlType(headers) {
  const type = headers.get('content-type');
  return type === null || /html/i.test(type);
}

const CHALLENGE_PAGE_RE =
  /<title>\s*(?:Just a moment\.\.\.|Vercel Security Checkpoint)\s*<\/title>|window\._cf_chl_opt/i;

function isChallengePage(body) {
  return CHALLENGE_PAGE_RE.test(body.slice(0, 65536));
}

async function readBytes(res, maxBytes, deadline) {
  if (!res.body) {
    return {
      body: new Uint8Array(0),
      truncated: false,
    };
  }
  const reader = res.body.getReader();
  const parts = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) {
        break;
      }
      if (bytes + value.byteLength > maxBytes) {
        reader.cancel().catch(() => undefined);
        return {
          body: new Uint8Array(0),
          truncated: true,
        };
      }
      parts.push(value);
      bytes += value.byteLength;
    }
  } catch (error) {
    reader.cancel().catch(() => undefined);
    throw error;
  }
  const body = new Uint8Array(bytes);
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.byteLength;
  }
  return {
    body,
    truncated: false,
  };
}

async function readBody(res, maxBytes, deadline) {
  if (!res.body) {
    return {
      body: '',
      truncated: false,
    };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) {
        break;
      }
      if (bytes + value.byteLength > maxBytes) {
        body +=
          decoder.decode(value.subarray(0, maxBytes - bytes), {
            stream: true,
          }) + decoder.decode();
        reader.cancel().catch(() => undefined);
        return {
          body,
          truncated: true,
        };
      }
      bytes += value.byteLength;
      body += decoder.decode(value, {
        stream: true,
      });
    }
  } catch (error) {
    reader.cancel().catch(() => undefined);
    throw error;
  }
  return {
    body: body + decoder.decode(),
    truncated: false,
  };
}
