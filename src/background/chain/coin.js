import { makeFact, unavailableFact } from '../facts/fact.js';
import { coinSideOfPair, dexCommunityTakeover, dexTokens } from '../services/dexscreener.js';
import { JUPITER_RESOLVE_MS, jupiterTokenSoon } from '../services/jupiter.js';
import { launchLabInfo } from '../services/launchlab.js';
import { fetchMetadataJson, metadataFacts, readTokenMetadata } from './metadata.js';
import { bondingCurveAddress } from './pda.js';
import { TOKEN_PROGRAMS } from './programs.js';
import { curveFeeRecipient, isPumpCurveAccount, parseBondingCurve } from './pump.js';
import { RESOLVE_CALL_MS, quoteTokens } from './resolve.js';
import { getAccount } from './rpc.js';

// 0.3.10 review: Jupiter's coin read waits for its slot as 0.3.9's did, and resolve waits for it at most
// JUPITER_RESOLVE_MS: when the read is still out once the rest is in, onEarly gets the coin as 0.3.10 made it (with
// Jupiter's answer as it gave up), and the coin readCoin gives is made again once the read lands
export async function readCoin(ctx, found, deadline, onEarly) {
  const { mint } = found;
  const curveAddress = await bondingCurveAddress(mint);
  const mintRead = found.account
    ? Promise.resolve({
        ok: true,
        value: found.account,
      })
    : getAccount(ctx, mint, 'jsonParsed', deadline, RESOLVE_CALL_MS);
  const metadata = mintRead.then((res) =>
    res.ok && res.value && TOKEN_PROGRAMS.has(res.value.owner)
      ? readTokenMetadata(ctx, mint, res.value, deadline, RESOLVE_CALL_MS)
      : null,
  );
  const launchlab = launchLabInfo(ctx, mint, deadline, RESOLVE_CALL_MS);
  metadata.catch(() => {});
  launchlab.catch(() => {});
  let jupiter;
  const [mintRes, dexTokensRes, ctoRes, jupSoon, curveRes] = await Promise.all([
    mintRead,
    dexTokens(ctx, mint, deadline, RESOLVE_CALL_MS),
    dexCommunityTakeover(ctx, mint, deadline, RESOLVE_CALL_MS),
    // 0.3.10: Jupiter gets at most JUPITER_RESOLVE_MS; past it the coin reads as when Jupiter fails today (0.3.10
    // review: the read itself goes on, asked in 0.3.9's place among the reads)
    (jupiter = jupiterTokenSoon(ctx, mint, deadline, RESOLVE_CALL_MS, JUPITER_RESOLVE_MS)).soon,
    getAccount(ctx, curveAddress, 'base64', deadline, RESOLVE_CALL_MS),
  ]);
  if (!mintRes.ok) {
    return unavailableFact('coin', mintRes.reason, ctx.now());
  }
  const mintAccount = mintRes.value;
  if (!mintAccount || !TOKEN_PROGRAMS.has(mintAccount.owner)) {
    return unavailableFact('coin', 'empty answer', ctx.now());
  }
  const curveRead = curveRes.ok ? curveRes : await getAccount(ctx, curveAddress, 'base64', deadline, RESOLVE_CALL_MS);
  const isPump = curveRead.ok && isPumpCurveAccount(curveRead.value);
  const curve =
    isPump && curveRead.ok && curveRead.value?.bytes ? parseBondingCurve(curveAddress, curveRead.value.bytes) : null;
  const [meta, launchlabRes] = await Promise.all([
    metadata,
    isPump
      ? Promise.resolve({
          ok: true,
          value: null,
        })
      : launchlab,
  ]);
  const launchlabInfo = launchlabRes.ok ? launchlabRes.value : null;
  let launchlabMeta = null;
  let launchlabMetaReason = null;
  if (!meta.json && launchlabInfo?.metadataUrl) {
    const res = await fetchMetadataJson(ctx, launchlabInfo.metadataUrl, deadline, RESOLVE_CALL_MS);
    launchlabMeta = res.json === null ? null : metadataFacts(res.json, 'launchlab');
    launchlabMetaReason = res.reason;
  }
  const pairs = dexTokensRes.ok ? dexTokensRes.value : [];
  const cto = ctoRes.ok && ctoRes.value;
  const dexLinks = pairs.flatMap((pair) => pair.links);
  const metaLinks = [...(meta.json?.links ?? []), ...(launchlabInfo?.links ?? []), ...(launchlabMeta?.links ?? [])];
  // 0.3.29: the links before Jupiter's, which coinWith adds last once Jupiter's answer is known
  const orderedLinks = cto ? [...dexLinks, ...metaLinks] : [...metaLinks, ...dexLinks];
  const failures = [dexTokensRes.ok ? null : dexTokensRes.reason, meta.reason];
  if (!isPump) {
    failures.push(launchlabRes.ok ? null : launchlabRes.reason);
  }
  if (launchlabMetaReason) {
    failures.push(launchlabMetaReason);
  }
  const failed = failures.filter((failure) => failure !== null);
  const linksStatus = failed.length === 0 ? 'complete' : failed.length === failures.length ? 'unavailable' : 'partial';
  const own = pairs.map(coinSideOfPair).find((side) => side?.mint === mint) ?? null;
  const topPool = [...pairs].sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0]?.pairAddress ?? null;
  const landed = jupiter.landed();
  if (landed === null) {
    onEarly?.(coinWith(jupSoon), jupSoon.reason);
  }
  return coinWith(landed === null ? await jupiter.read : landed.res);

  // the coin with Jupiter's answer as given
  function coinWith(jupRes) {
    const jup = jupRes.ok ? jupRes.value : null;
    // 0.3.29: Jupiter's links last (services/jupiter.js jupiterLinks), through the same uniqueLinks
    const links = uniqueLinks([...orderedLinks, ...(jup?.links ?? [])]);
    const firstPoolAt = jup?.firstPool?.createdAt ? Date.parse(jup.firstPool.createdAt) : NaN;
    const times = [
      found.createdAt,
      ...pairs.map((pair) => pair.createdAt),
      firstPoolAt,
      launchlabInfo?.createdAt ?? null,
    ].filter((time) => typeof time === 'number' && Number.isFinite(time) && time > 0);
    const createdAt = times.length ? Math.min(...times) : null;
    const timeKnown =
      found.createdAt !== null ||
      Number.isFinite(firstPoolAt) ||
      pairs.some((pair) => pair.pairAddress === curveAddress && pair.createdAt !== null);
    const lateBirth = (curve?.complete === true || (!curveRead.ok && !launchlabInfo)) && !timeKnown;
    const coin = {
      mint,
      name: meta.head?.name || own?.name || jup?.name || launchlabInfo?.name || '',
      symbol: meta.head?.symbol || own?.symbol || jup?.symbol || launchlabInfo?.symbol || '',
      createdAt,
      lateBirth,
      launchpad: isPump ? 'pump' : launchlabInfo ? 'launchlab' : curveRead.ok ? 'other' : 'unknown',
      pool: found.pool ?? topPool ?? (curve && !curve.complete ? curveAddress : null) ?? launchlabInfo?.poolId ?? null,
      links,
      linksStatus,
      cto,
      description: meta.json?.description ?? launchlabMeta?.description ?? launchlabInfo?.description ?? null,
      quote: launchlabInfo?.quote ?? dexQuote(pairs, mint),
      platform:
        launchlabInfo?.platform ??
        (jup?.launchpad
          ? {
              name: jup.launchpad,
              url: null,
            }
          : null),
      pairs: quoteTokens({
        mint,
        curveQuote: isPump && curveRead.ok && curveRead.value?.bytes ? curveFeeRecipient(curveRead.value.bytes) : null,
        launchlab: launchlabInfo?.quote ?? null,
        pairs: found.pair ? [found.pair, ...pairs] : pairs,
      }),
      ...(jup?.organic
        ? {
            bots: jup.organic,
          }
        : {}),
    };
    const partials = [
      ...(curveRead.ok || launchlabInfo ? [] : [curveRead.reason]),
      ...failed,
      ...(ctoRes.ok ? [] : [ctoRes.reason]),
      ...(!jupRes.ok && (createdAt === null || lateBirth) ? [jupRes.reason] : []),
      ...(jupRes.ok && lateBirth ? ['empty answer'] : []),
    ];
    const receipts = [
      {
        template: 'solscan_account',
        address: mint,
      },
    ];
    return makeFact(
      'coin',
      coin,
      ctx.now(),
      partials.length
        ? {
            partial: partials[0],
            receipts,
          }
        : {
            receipts,
          },
    );
  }
}

function dexQuote(pairs, mint) {
  const top = [...pairs].filter((pair) => pair.baseMint === mint).sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0];
  return top === undefined
    ? null
    : {
        mint: top.quoteMint,
        symbol: top.quoteSymbol,
        name: top.quoteName,
      };
}

function uniqueLinks(links) {
  const out = [];
  for (const link of links) {
    if (!out.some((existing) => existing.url === link.url)) {
      out.push(link);
    }
  }
  return out;
}
