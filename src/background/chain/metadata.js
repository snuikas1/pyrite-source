import { isRecord } from '../../shared/guards.js';
import { getJson } from '../web/json.js';
import { pubkeyAt, readU32 } from './bytes.js';
import { metadataAddress } from './pda.js';
import { getAccount } from './rpc.js';

const PUBLIC_IPFS_GATEWAYS_RE = /^(?:ipfs\.io|dweb\.link|cloudflare-ipfs\.com|w3s\.link|nftstorage\.link)$/i;

const IPFS_GATEWAYS = [
  'https://pump.mypinata.cloud/ipfs/',
  'https://gateway.pinata.cloud/ipfs/',
  'https://ipfs.filebase.io/ipfs/',
];

function metadataUrls(uri) {
  const url = uri.trim().replace(/^http:\/\//i, 'https://');
  const arweave = url.match(/^ar:\/\/(\S+)$/i);
  if (arweave) {
    return [`https://arweave.net/${arweave[1]}`];
  }
  const ipfsScheme = url.match(/^ipfs:\/\/(?:ipfs\/)?(\S+)$/i);
  const gatewayPath = url.match(/^https:\/\/([^/\s]+)\/ipfs\/(\S+)$/i);
  const subdomain = url.match(/^https:\/\/([a-z0-9]+)\.ipfs\.(?:dweb\.link|w3s\.link|nftstorage\.link)(\/\S*)?$/i);
  const cid = ipfsScheme?.[1] ?? gatewayPath?.[2] ?? (subdomain ? `${subdomain[1]}${subdomain[2] ?? ''}` : null);
  if (!cid) {
    return /^https:\/\//i.test(url) ? [url] : [];
  }
  const original = gatewayPath && !PUBLIC_IPFS_GATEWAYS_RE.test(gatewayPath[1]) ? [url] : [];
  return [...new Set([...original, ...IPFS_GATEWAYS.map((gateway) => gateway + cid)])];
}

export function parseMetaplexMetadata(bytes) {
  if (bytes.length < 69) {
    return null;
  }
  const decoder = new TextDecoder();
  let offset = 65;
  const readString = () => {
    if (offset + 4 > bytes.length) {
      return null;
    }
    const length = readU32(bytes, offset);
    offset += 4;
    if (length > 2e3 || offset + length > bytes.length) {
      return null;
    }
    const text = decoder.decode(bytes.subarray(offset, offset + length)).replace(/\0+$/, '');
    offset += length;
    return text;
  };
  const name = readString();
  const symbol = readString();
  const uri = readString();
  return name === null || symbol === null || uri === null
    ? null
    : {
        name,
        symbol,
        uri,
      };
}

export function token2022Metadata(info) {
  const ext = (isRecord(info) && Array.isArray(info.extensions) ? info.extensions : []).find(
    (candidate) => isRecord(candidate) && candidate.extension === 'tokenMetadata',
  );
  const state = isRecord(ext) && isRecord(ext.state) ? ext.state : null;
  return !state || (!state.uri && !state.name)
    ? null
    : {
        name: String(state.name ?? ''),
        symbol: String(state.symbol ?? ''),
        uri: String(state.uri ?? ''),
      };
}

function metadataLinks(json, from) {
  const links = [];
  const add = (type, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url.trim()) && !links.some((link) => link.url === url.trim())) {
      links.push({
        url: url.trim(),
        type,
        from,
      });
    }
  };
  if (!isRecord(json)) {
    return links;
  }
  const props = isRecord(json.properties) ? json.properties : null;
  for (const source of [json, json.extensions, props, props?.links]) {
    if (isRecord(source)) {
      add('twitter', source.twitter);
      add('twitter', source.x);
      add('website', source.website);
      add('telegram', source.telegram);
      add('discord', source.discord);
    }
  }
  add('website', json.external_url);
  add('other', json.coin_community);
  return links;
}

export function metadataFacts(json, from) {
  return {
    description:
      isRecord(json) && typeof json.description === 'string' && json.description.trim() ? json.description : null,
    links: metadataLinks(json, from),
  };
}

export async function fetchMetadataJson(ctx, uri, deadline, perCallMs) {
  const urls = metadataUrls(uri);
  if (urls.length === 0) {
    return {
      json: null,
      reason: null,
    };
  }
  const controller = new AbortController();
  const reads = urls.map(async (url) => {
    const res = await getJson(ctx, url, deadline, {
      perCallMs,
      signal: controller.signal,
    });
    return res.ok && res.value.status === 200 && isRecord(res.value.json)
      ? {
          json: res.value.json,
        }
      : {
          reason: res.ok ? (res.value.status === 200 ? 'bad response' : `http ${res.value.status}`) : res.reason,
        };
  });
  const json = await new Promise((resolve) => {
    let left = reads.length;
    const settle = () => {
      if (--left === 0) {
        resolve(null);
      }
    };
    for (const read of reads) {
      read.then((result) => ('json' in result ? resolve(result.json) : settle()), settle);
    }
  });
  controller.abort();
  if (json !== null) {
    return {
      json,
      reason: null,
    };
  }
  const settled = await Promise.allSettled(reads);
  const rejected = settled.find((outcome) => outcome.status === 'rejected');
  if (rejected) {
    throw rejected.reason;
  }
  return {
    json: null,
    reason: settled.at(-1).value.reason,
  };
}

export async function readTokenMetadata(ctx, mint, mintAccount, deadline, perCallMs) {
  let head = token2022Metadata(mintAccount?.parsed?.info);
  if (!head) {
    const res = await getAccount(ctx, await metadataAddress(mint), 'base64', deadline, perCallMs);
    if (!res.ok) {
      return {
        head: null,
        json: null,
        reason: res.reason,
      };
    }
    const bytes = res.value?.owner === 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s' ? res.value.bytes : null;
    if (bytes && pubkeyAt(bytes, 33) === mint && ((head = parseMetaplexMetadata(bytes)), !head)) {
      return {
        head: null,
        json: null,
        reason: 'bad response',
      };
    }
  }
  if (!head || !head.uri) {
    return {
      head,
      json: null,
      reason: null,
    };
  }
  const meta = await fetchMetadataJson(ctx, head.uri, deadline, perCallMs);
  return {
    head,
    json: meta.json === null ? null : metadataFacts(meta.json, 'metadata'),
    reason: meta.reason,
  };
}
