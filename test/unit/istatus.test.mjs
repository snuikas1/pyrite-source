// 0.3.1: a coin that links its X post as x.com/i/status/<id> (no account in the URL). 0.3.0 dropped the link ('i' is
// a reserved name), so the post was never read and the deep check got no story: 索拉纳 FeSq…aaQ6 (2026-10-17) said
// "No story to check". Now the link is a post with no handle yet; the scan reads it by ID and takes the handle from
// the post's author (run-scan.js readX; the live recording test/fixtures/istatus/istatus-solana.json checks that in
// npm test). Until it is read, nothing downstream may treat the missing handle as an account.
const ID = '2111437072020197563';
const failed = (reason) => ({ source: { status: 'unavailable', reason }, data: null });
const links = (...urls) => urls.map((url) => ({ type: 'twitter', url, from: 'metadata' }));
const refsOf = async (t, ...urls) => (await t.bundle(t.target, 'src/background/x/refs.js')).xRefs(links(...urls));

export const cases = [
  {
    name: 'x.com/i/status/<id>, x.com/i/web/status/<id> and twitter.com/i/status/<id> are posts with no handle yet',
    item: 'x-i-status',
    run: async (t) => {
      const refs = await refsOf(t, `https://x.com/i/status/${ID}`, 'x.com/i/web/status/2111437072020197564', `https://twitter.com/i/status/${ID}?s=20`);
      t.eq(refs, { handles: [], posts: [{ handle: null, id: ID }, { handle: null, id: '2111437072020197564' }] }, 'refs');
    },
  },
  {
    name: "accounts, posts with an account, and X's own pages read as before",
    item: null,
    run: async (t) => {
      const refs = await refsOf(t, 'https://x.com/Coin_X', 'https://x.com/someone/status/123', 'https://x.com/i/flow/login', 'https://x.com/home', 'https://x.com/i/communities/123', 'https://x.com/i/status/notanid');
      t.eq(refs, { handles: ['Coin_X'], posts: [{ handle: 'someone', id: '123' }] }, 'refs');
    },
  },
  {
    name: "an unread post with no handle: the evidence's read-again address uses fxtwitter's i/status, never \"null\"",
    item: 'x-i-status',
    run: async (t) => {
      const { storyEvidence } = await t.bundle(t.target, 'src/background/deep/story-evidence.js');
      const text = storyEvidence({
        coin: { mint: 'FeSqDFg1vMsB7dsWXE3UWURwUVksJArWWWynnhgiaaQ6', launchpad: 'pump', platform: null, quote: null, links: links(`https://x.com/i/status/${ID}`) },
        xHandle: null,
        linked: { handle: null, id: ID },
        origin: failed('http 404'),
      });
      t.ok(text.includes(`read_again_at="https://api.fxtwitter.com/i/status/${ID}"`), `no i/status read-again address in:\n${text}`);
      t.ok(!text.includes('null'), `"null" in:\n${text}`);
    },
  },
];
