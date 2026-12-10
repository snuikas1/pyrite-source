// The deep checks kept on disk (0.3.13, docs/0.3.13-BRIEF.md): a deep state lives in storage.session, and a recheck
// overwrites it, so the answer a coin got before is lost (pablo, 2026-10-21: "Story is false", three minutes later
// "Story checks out"). Every vote that finished, answered or failed, is kept here in storage.local with both checks'
// answers, a hash of the evidence they were given, when, and the picks they ran on: the last DEEP_HISTORY_MAX, and at
// most DEEP_HISTORY_BYTES of JSON in all (the oldest go first), so a future flip can be read back. A cancelled check is
// not kept. Nothing reads it in the extension; it is for reading back by hand.
import { isRecord } from '../../shared/guards.js';

export const DEEP_HISTORY_KEY = 'deepHistory';

export const DEEP_HISTORY_MAX = 50;

// one entry is 0.4 to 3.5 KB of JSON on the replay fixtures' real answers (a source URL may be 2 KB, so one can be
// more); 50 of them stay well under this, and a run of oversized ones cannot grow the store past it
export const DEEP_HISTORY_BYTES = 1024 * 1024;

export function parseHistory(raw) {
  return Array.isArray(raw)
    ? raw.filter((entry) => isRecord(entry) && typeof entry.mint === 'string' && typeof entry.at === 'number' && Array.isArray(entry.checks))
    : [];
}

const sizeOf = (entry) => new TextEncoder().encode(JSON.stringify(entry)).length;

// the last entries that fit: at most DEEP_HISTORY_MAX, and DEEP_HISTORY_BYTES of UTF-8 JSON (the newest is always
// kept)
export function capHistory(list) {
  const kept = list.slice(-DEEP_HISTORY_MAX);
  let bytes = kept.reduce((sum, entry) => sum + sizeOf(entry), 0);
  while (kept.length > 1 && bytes > DEEP_HISTORY_BYTES) {
    bytes -= sizeOf(kept.shift());
  }
  return kept;
}

let queue = Promise.resolve();

// every write goes through one queue, so two votes ending together never lose each other's entry
export function keepDeep(store, entry) {
  queue = queue
    .then(async () => {
      const list = parseHistory((await store.get(DEEP_HISTORY_KEY))[DEEP_HISTORY_KEY]);
      await store.set({ [DEEP_HISTORY_KEY]: capHistory([...list, entry]) });
    })
    .catch(() => {});
  return queue;
}

// the evidence the checks were given, as 'sha256:<hex>': the same input gives the same hash, so two entries show
// whether two checks saw the same evidence
export async function evidenceHash(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return `sha256:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
