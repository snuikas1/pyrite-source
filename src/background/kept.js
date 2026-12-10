// 0.3.25: storage.session held every coin's deep answer until the browser closed, and nothing ever took one out. About
// a thousand answers fill its 10 MB; after that no answer is saved, and the scan cache, which clears itself when a
// write fails (scan/fact-cache.js), empties on every scan. The session now keeps the newest KEPT_MAX coins' answers of
// a kind: the list of those coins, oldest first, sits under KEPT_KEY, and a coin pushed off the list has its answer
// removed. A coin answered again moves to the end. One queue, so two writers never lose each other's coin.
export const KEPT_KEY = 'kept';

export const KEPT_MAX = 200;

let queue = Promise.resolve();

// kind: the list's name ('deep'); keyOf(mint): the session key of that coin's answer
export function keepCoin(store, kind, keyOf, mint, max = KEPT_MAX) {
  queue = queue
    .then(async () => {
      const stored = (await store.get(KEPT_KEY))[KEPT_KEY];
      const lists = typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? stored : {};
      const list = [...(Array.isArray(lists[kind]) ? lists[kind].filter((m) => typeof m === 'string' && m !== mint) : []), mint];
      const gone = list.splice(0, Math.max(0, list.length - max));
      if (gone.length > 0) {
        await store.remove(gone.map(keyOf));
      }
      await store.set({ [KEPT_KEY]: { ...lists, [kind]: list } });
    })
    .catch(() => {});
  return queue;
}
