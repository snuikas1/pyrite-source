async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const FACTS_INDEX_KEY = 'scan.facts';

const factsKey = (address) => `scan.facts.${address}`;

const MAX_ANSWER_CHARS = 262144;

// The scan steps whose answers are cached per coin. Each name is hashed into its cache key (stepKey), so these
// strings must not change when a function is renamed: they are the names 0.2.23 stores under.
const CACHED_STEPS = [
  'resolveCoin',
  'fetchSite',
  'checkDns',
  'checkDomainAge',
  'checkCerts',
  'classifyAccounts',
  'checkProfile',
  'checkTimeline',
  'checkStatus',
  'checkPinned',
  'checkMint',
  'checkPumpCurve',
  'checkLp',
];

const isFact = (value) =>
  typeof value === 'object' && !!value && typeof value.fact === 'string' && typeof value.source === 'object';

const isCacheable = (fact) =>
  fact.source.status === 'complete' ||
  (fact.fact === 'x_timeline' && fact.source.status === 'partial' && fact.source.reason === 'capped');

function cacheUntil(value) {
  const facts = isFact(value)
    ? [value]
    : typeof value === 'object' && value
      ? Object.values(value).filter((value) => value !== null)
      : [];
  return facts.length === 0 || !facts.every((fact) => isFact(fact) && isCacheable(fact) && fact.source.ttlMs > 0)
    ? null
    : Math.min(...facts.map((fact) => fact.source.fetchedAt + fact.source.ttlMs));
}

const jsonSize = (value) => JSON.stringify(value).length;

const parseFactsIndex = (list) =>
  Array.isArray(list)
    ? list.filter((entry) => typeof entry?.address === 'string' && typeof entry?.bytes === 'number')
    : [];

const isContext = (value) => typeof value === 'object' && !!value && typeof value.fetch === 'function';

// Functions and the scan context are left out of the key: they differ on every call.
async function stepKey(name, args) {
  return sha256Hex(JSON.stringify([name, ...args.filter((arg) => typeof arg !== 'function' && !isContext(arg))]));
}

export function withFactCache(deps, loaded, fresh, shouldKeep) {
  const wrapped = {
    ...deps,
  };
  for (const name of CACHED_STEPS) {
    const original = deps[name];
    wrapped[name] = async (...args) => {
      const key = await stepKey(name, args);
      if (loaded.has(key)) {
        return loaded.get(key);
      }
      const value = await original(...args);
      const until = cacheUntil(value);
      if (until !== null && shouldKeep()) {
        fresh.set(key, {
          until,
          value,
        });
      }
      return value;
    };
  }
  return wrapped;
}

export function createFactStore(storage, now) {
  let queue = Promise.resolve();
  const enqueue = (job) => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };
  const read = async (key) => (await storage.get(key))[key];
  const liveAnswers = (record, at) =>
    Object.entries(typeof record?.answers === 'object' && record.answers !== null ? record.answers : {}).filter(
      ([, answer]) => typeof answer?.until === 'number' && answer.until > at,
    );
  return {
    async load(address) {
      try {
        return new Map(liveAnswers(await read(factsKey(address)), now()).map(([key, answer]) => [key, answer.value]));
      } catch {
        return new Map();
      }
    },
    save(address, answers) {
      return enqueue(async () => {
        const at = now();
        try {
          const kept = liveAnswers(await read(factsKey(address)), at);
          const added = [...answers].filter(([, answer]) => jsonSize(answer) <= MAX_ANSWER_CHARS);
          const record = {
            answers: Object.fromEntries([...kept, ...added]),
          };
          if (Object.keys(record.answers).length === 0) {
            return;
          }
          const index = [
            ...parseFactsIndex(await read(FACTS_INDEX_KEY)).filter((entry) => entry.address !== address),
            {
              address,
              bytes: jsonSize(record),
            },
          ];
          const evicted = [];
          while (
            index.length > 1 &&
            (index.length > 20 || index.reduce((sum, entry) => sum + entry.bytes, 0) > 4194304)
          ) {
            evicted.push(index.shift());
          }
          if (evicted.length > 0) {
            await storage.remove(evicted.map((entry) => factsKey(entry.address)));
          }
          await storage.set({
            [factsKey(address)]: record,
            [FACTS_INDEX_KEY]: index,
          });
        } catch {
          try {
            await storage.remove([
              FACTS_INDEX_KEY,
              factsKey(address),
              ...parseFactsIndex(await read(FACTS_INDEX_KEY)).map((entry) => factsKey(entry.address)),
            ]);
          } catch {}
        }
      });
    },
  };
}

export function writeOnlyStore(store) {
  return {
    load: async () => new Map(),
    save: (address, answers) => store.save(address, answers),
  };
}
