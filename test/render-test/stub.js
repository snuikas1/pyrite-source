// Fake extension APIs for a render test of popup.html: one finished scan and one finished deep check.
(function () {
  const MINT = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';
  const now = Date.now();
  const tone = new URLSearchParams(location.search).get('state') || 'done';
  const result = {
    story: 'partly_holds_up', news: 6, coin: 5,
    facts: [
      { fact: 'The new GTA 6 leak shows a meme coin called "Dacity Coin"', where: 'description', about: 'story', opinion: 'self_claimed',
        why: 'Only a streamer\'s X post and a blog repeat it from the CyberLeek footage; Rockstar has confirmed nothing.',
        sources: [{ url: 'https://x.com/ExampleUser4/status/2109241600002118071', title: 'RobTheMaster on X' }] },
      { fact: 'A new GTA 6 leak (the CyberLeek footage) exists', where: 'description', about: 'story', opinion: 'likely_true',
        why: 'Many outlets report new CyberLeek GTA 6 footage in October 2026.',
        sources: [{ url: 'https://www.dexerto.com/gta/rockstar-games-responds-to-massive-gta-6-gameplay-leaks-from-cyberleek-3400421/', title: 'Dexerto' }] },
    ],
    tech: null,
    summary: 'The story partly holds up: a viral post and one blog report a \\"Dacity Coin\\" in the CyberLeek leak, but the footage is unverified and no outlet or Rockstar confirms it.',
    storyLink: { status: 'named_after', why: 'The coin takes its name from the leak post; nobody in the story is shown to be tied to it.' },
    redFlags: ['Leak source CyberLeek is tied to a cash-out coin', 'Another Dacity Coin token exists on pump.fun', 'X account is new with 5 followers'],
    // 0.3.4: the news date (0.2.23 and 0.3.3 read past it; the popup proof hides its line in the new build)
    newsDate: { date: '2026-10-14', precision: 'day', why: 'Dexerto reported the CyberLeek GTA 6 footage on Oct 14, 2026.' },
  };
  const deep = tone === 'running'
    ? { mint: MINT, ticker: 'DACITY', startedAt: now - 21000, ran: 'Sonnet 5.5 · high', state: 'running',
        live: { step: { kind: 'search', text: 'GTA 6 leak "Dacity Coin" meme coin' }, facts: [result.facts[1]] } }
    : { mint: MINT, ticker: 'DACITY', startedAt: now - 50000, ran: 'Sonnet 5.5 · high', state: 'done', ms: 44099,
        use: { ms: 44099, tokensIn: 10, tokensOut: 2399, cacheRead: 55085, cacheWrite: 17764 }, lookups: { allowed: 8, refused: 0 }, limit: 24, result };
  const data = {
    local: { claudeOn: true, deepThorough: true, deepFees: true, botVolume: true, textSize: 'normal', 'scan.log': [],
      ...(new URLSearchParams(location.search).get('theme') ? { theme: new URLSearchParams(location.search).get('theme') } : {}),
      // 0.3.2: stored Model and Effort picks (test/browser/picks.mjs)
      ...(new URLSearchParams(location.search).get('deepModel') ? { deepModel: new URLSearchParams(location.search).get('deepModel') } : {}),
      ...(new URLSearchParams(location.search).get('deepEffort') ? { deepEffort: new URLSearchParams(location.search).get('deepEffort') } : {}) },
    session: {
      claudeState: { state: 'ready', detail: null, model: 'claude-sonnet-5-5', effort: 'high',
        planUsage: { status: 'allowed', fiveHour: { utilization: 0.05, resetsAt: now + 3 * 3600e3 }, sevenDay: { utilization: 0.01, resetsAt: now + 5 * 86400e3 } } },
      'popup.scan': { address: MINT, mint: MINT, scanId: 's1', ended: true, failed: false, updatedAt: now - 120000,
        rows: [{ key: 'site', row: 'site', slot1: { state: 'age', ageMs: 86400e3 }, receipts: [] },
          ...(new URLSearchParams(location.search).get('other') ? [{ key: 'other_ca_on_site', row: 'finding', block: 'site', reason: { id: 'other_ca_on_site', params: {} }, colour: 'red',
            receipts: [{ template: 'solscan_account', address: '57gpuoDBZhMbiQpgaVsmXUiparTuKQKVTekcVMArpump' }] }] : [])] },
      ['deep.' + MINT]: deep,
    },
  };
  const area = (o) => ({
    get: async (k) => {
      if (k == null) return { ...o };
      const ks = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k);
      const r = {};
      for (const x of ks) if (x in o) r[x] = o[x];
      return r;
    },
    set: async (v) => { Object.assign(o, v); },
    remove: async () => {},
  });
  const port = () => ({ postMessage() {}, onDisconnect: { addListener() {} }, onMessage: { addListener() {} } });
  globalThis.chrome = {
    runtime: { id: 'render-test', getManifest: () => ({ version: '0.2.15' }), connect: port },
    storage: { local: area(data.local), session: area(data.session), onChanged: { addListener() {} } },
  };
})();
