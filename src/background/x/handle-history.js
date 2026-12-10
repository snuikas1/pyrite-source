import { isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { HANDLE_PATTERN, STATUS_ID_RE } from './parse.js';

const HANDLES_KEY = 'x.handles';

const MAX_HANDLES = 1e4;

const HANDLE_MEMORY_MS = 864e5;

let handleQueue = Promise.resolve();

function queueHandles(job) {
  const run = handleQueue.then(job);
  handleQueue = run.catch(() => undefined);
  return run;
}

function parseChange(value, field) {
  if (
    isRecord(value) &&
    typeof value[field] === 'string' &&
    typeof value.changedAt === 'number' &&
    typeof value.seenAt === 'number'
  ) {
    return {
      [field]: value[field],
      changedAt: value.changedAt,
      seenAt: value.seenAt,
    };
  }
}

async function loadHandles(storage) {
  const stored = (await storage.get(HANDLES_KEY))[HANDLES_KEY];
  const out = {};
  if (!isRecord(stored)) {
    return out;
  }
  for (const [mint, byId] of Object.entries(stored)) {
    if (!isPublicKey(mint) || !isRecord(byId)) {
      continue;
    }
    const kept = {};
    for (const [id, entry] of Object.entries(byId)) {
      if (
        !STATUS_ID_RE.test(id) ||
        !isRecord(entry) ||
        typeof entry.handle !== 'string' ||
        typeof entry.seenAt !== 'number'
      ) {
        continue;
      }
      const prev = parseChange(entry.prev, 'handle');
      const prevId = parseChange(entry.prevId, 'id');
      kept[id] = {
        handle: entry.handle,
        seenAt: entry.seenAt,
        ...(prev
          ? {
              prev,
            }
          : {}),
        ...(prevId
          ? {
              prevId,
            }
          : {}),
      };
    }
    if (Object.keys(kept).length > 0) {
      out[mint] = kept;
    }
  }
  return out;
}

function pruneHandles(all) {
  const entries = Object.entries(all).flatMap(([mint, byId]) =>
    Object.entries(byId).map(([id, entry]) => ({
      mint,
      id,
      seenAt: entry.seenAt,
    })),
  );
  if (entries.length <= MAX_HANDLES) {
    return all;
  }
  entries.sort((a, b) => a.seenAt - b.seenAt);
  for (const { mint, id } of entries.slice(0, entries.length - MAX_HANDLES)) {
    delete all[mint][id];
    if (Object.keys(all[mint]).length === 0) {
      delete all[mint];
    }
  }
  return all;
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

export function checkHandlePair(id, handle, mint, ctx) {
  return !STATUS_ID_RE.test(id) || !HANDLE_PATTERN.test(handle) || !isPublicKey(mint)
    ? Promise.resolve(unavailableFact('x_handle_pair', 'bad response', ctx.now()))
    : queueHandles(async () => {
        const now = ctx.now();
        try {
          const all = await loadHandles(ctx.store);
          const byId = all[mint] ?? {};
          const stored = byId[id];
          const other = Object.entries(byId)
            .filter(
              ([otherId, entry]) =>
                otherId !== id &&
                sameName(entry.handle, handle) &&
                !(stored !== undefined && sameName(stored.handle, handle) && stored.seenAt >= entry.seenAt),
            )
            .sort((a, b) => b[1].seenAt - a[1].seenAt)[0];
          const prev =
            stored !== undefined && !sameName(stored.handle, handle)
              ? {
                  handle: stored.handle,
                  changedAt: now,
                  seenAt: stored.seenAt,
                }
              : stored?.prev;
          const prevId =
            other === undefined
              ? stored?.prevId
              : {
                  id: other[0],
                  changedAt: now,
                  seenAt: other[1].seenAt,
                };
          const recentPrev = prev !== undefined && now - prev.changedAt < HANDLE_MEMORY_MS ? prev : undefined;
          const recentPrevId = prevId !== undefined && now - prevId.changedAt < HANDLE_MEMORY_MS ? prevId : undefined;
          byId[id] = {
            handle,
            seenAt: now,
            ...(recentPrev
              ? {
                  prev: recentPrev,
                }
              : {}),
            ...(recentPrevId
              ? {
                  prevId: recentPrevId,
                }
              : {}),
          };
          all[mint] = byId;
          await ctx.store.set({
            [HANDLES_KEY]: pruneHandles(all),
          });
          return makeFact(
            'x_handle_pair',
            {
              id,
              handle,
              storedHandle: stored === undefined ? null : (recentPrev?.handle ?? handle),
              storedId:
                recentPrevId?.id ??
                (recentPrev === undefined && stored !== undefined && sameName(stored.handle, handle) ? id : null),
              storedAt: recentPrev?.seenAt ?? recentPrevId?.seenAt ?? stored?.seenAt ?? null,
            },
            now,
            {
              receipts: [
                {
                  template: 'x_profile',
                  handle,
                },
              ],
            },
          );
        } catch {
          return unavailableFact('x_handle_pair', 'storage', now);
        }
      });
}
