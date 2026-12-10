import { rpcFailure } from '../chain/rpc.js';

export async function getJson(ctx, url, deadline, opts = {}) {
  const left = deadline - ctx.now();
  if (left <= 0) {
    return rpcFailure('timeout');
  }
  const res = await ctx.fetch(url, {
    timeoutMs: Math.min(left, opts.perCallMs ?? left),
    ...(opts.signal
      ? {
          signal: opts.signal,
        }
      : {}),
  });
  if (!res.ok) {
    return rpcFailure(res.reason);
  }
  if (res.status === 404 || res.status === 410) {
    return {
      ok: true,
      value: {
        status: res.status,
        json: null,
      },
    };
  }
  if (res.status < 200 || res.status > 299) {
    return rpcFailure(`http ${res.status}`);
  }
  if (res.truncated) {
    return rpcFailure('capped');
  }
  try {
    return {
      ok: true,
      value: {
        status: res.status,
        json: JSON.parse(res.body),
      },
    };
  } catch {
    return rpcFailure('bad response');
  }
}
