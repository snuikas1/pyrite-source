import { isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { getJson } from '../web/json.js';

export async function launchLabInfo(ctx, mint, deadline, perCallMs) {
  const res = await getJson(ctx, `https://launch-mint-v1.raydium.io/get/by/mints?ids=${mint}`, deadline, {
    perCallMs,
  });
  if (!res.ok) {
    return res;
  }
  if (res.value.status !== 200) {
    return {
      ok: false,
      reason: `http ${res.value.status}`,
    };
  }
  const json = res.value.json;
  const rows = isRecord(json) && isRecord(json.data) && Array.isArray(json.data.rows) ? json.data.rows : null;
  if (!rows) {
    return {
      ok: false,
      reason: 'bad response',
    };
  }
  const row = rows.find((candidate) => isRecord(candidate) && candidate.mint === mint);
  if (!isRecord(row)) {
    return {
      ok: true,
      value: null,
    };
  }
  const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const links = [];
  const add = (type, url) => {
    const clean = text(url);
    if (clean && /^https?:\/\//i.test(clean) && !links.some((link) => link.url === clean)) {
      links.push({
        url: clean,
        type,
        from: 'launchlab',
      });
    }
  };
  add('website', row.website);
  add('twitter', row.twitter);
  add('telegram', row.telegram);
  add('discord', row.discord);
  const mintB = isRecord(row.mintB) ? row.mintB : null;
  const quoteMint = mintB ? text(mintB.address) : null;
  const platform = isRecord(row.platformInfo) ? row.platformInfo : null;
  const platformName = platform ? text(platform.name) : null;
  const platformUrl = platform ? text(platform.web) : null;
  return {
    ok: true,
    value: {
      name: text(row.name),
      symbol: text(row.symbol),
      createdAt: typeof row.createAt === 'number' ? row.createAt : null,
      description: text(row.description),
      metadataUrl: text(row.metadataUrl),
      poolId: text(row.poolId),
      links,
      quote:
        mintB && quoteMint && isPublicKey(quoteMint)
          ? {
              mint: quoteMint,
              symbol: text(mintB.symbol) ?? '',
              name: text(mintB.name) ?? '',
            }
          : null,
      platform: platformName
        ? {
            name: platformName,
            url: platformUrl && /^https?:\/\//i.test(platformUrl) ? platformUrl : null,
          }
        : null,
    },
  };
}
