// 0.3.12: when an X account's current profile picture was uploaded, for the deep check. fxtwitter's
// avatar_url is X's picture address, pbs.twimg.com/profile_images/<snowflake>/…; the snowflake's top 42 bits are
// milliseconds since X's epoch. On an Alpenglow coin the deep check left "Solana changed its X profile picture because
// of Alpenglow" unclear: @solana's picture (the address below, as fxtwitter gave it) went up at 03:13:56.870 UTC on Oct
// 21, 49 s before its "Alpenglow mode" post (id 2112744371733012568, 03:14:45 UTC). parseXUser keeps the time
// (pictureAt, null for the default picture or any other address); the evidence gives it as picture_set on <x_bio> and
// author_picture_set on <linked_post>.

const SOLANA_PIC = 'https://pbs.twimg.com/profile_images/2112744166631604224/mOGE4Jsq_normal.jpg';
const SOLANA_AT = Date.parse('2026-10-21T03:13:56.870Z');
const DEFAULT_PIC = 'https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png';
// an fxtwitter user (its id, join date and counts made up), with a picture address
const user = (avatar) => ({
  screen_name: 'solana',
  id: '951329744804392960',
  name: 'Solana',
  description: 'Solana is the high-performance network for the next generation of finance.',
  raw_description: { text: 'Solana is the high-performance network for the next generation of finance.', facets: [] },
  followers: 3000000,
  following: 500,
  statuses: 20000,
  joined: 'Thu Jan 11 07:43:00 +0000 2018',
  website: null,
  verification: { verified: true, type: 'business' },
  about_account: { based_in: null, username_changes: { count: 0, last_changed_at: null } },
  ...(avatar === undefined ? {} : { avatar_url: avatar }),
});
const parse = (t) => t.bundle(t.target, 'src/background/x/parse.js');

export const cases = [
  {
    name: "the picture's time from its address: @solana's Oct 21 picture went up at 2026-10-21T03:13:56.870Z; the default picture, another host, an id from before X's ids carried a time, a non-number and none give null; parseXUser keeps it as pictureAt",
    item: '0.3.12',
    run: async (t) => {
      const { pictureTime, parseXUser } = await parse(t);
      t.eq(new Date(pictureTime(SOLANA_PIC)).toISOString(), '2026-10-21T03:13:56.870Z', "@solana's picture");
      t.eq(pictureTime(SOLANA_PIC), SOLANA_AT, 'in ms');
      // the post 49 s later: the same decode on its id
      t.eq(pictureTime('https://pbs.twimg.com/profile_images/2112744371733012568/x.jpg'), Date.parse('2026-10-21T03:14:45.770Z'), 'the Alpenglow post id, decoded the same way');
      t.eq(
        [DEFAULT_PIC, 'https://example.com/profile_images/2112744166631604224/a.jpg', 'https://pbs.twimg.com/profile_images/12345/a.jpg', 'https://pbs.twimg.com/profile_images/99999999999999999999/a.jpg', 'https://pbs.twimg.com/profile_images/abc/a.jpg', '', null, undefined].map(pictureTime),
        [null, null, null, null, null, null, null, null],
        'no time',
      );
      t.eq([parseXUser(user(SOLANA_PIC)).pictureAt, parseXUser(user(DEFAULT_PIC)).pictureAt, parseXUser(user(undefined)).pictureAt], [SOLANA_AT, null, null], 'pictureAt');
    },
  },
  {
    name: 'the deep evidence: <x_bio … picture_set="2026-10-21T03:13:56Z"> for the coin\'s own account and <linked_post … author_picture_set="2026-10-21T03:13:56Z"> for the linked post\'s author; no attribute for the default picture',
    item: '0.3.12',
    run: async (t) => {
      const { parseXUser, parseFxStatus } = await parse(t);
      const { xEvidence } = await t.bundle(t.target, 'src/background/deep/evidence-x.js');
      const { storyEvidence } = await t.bundle(t.target, 'src/background/deep/story-evidence.js');
      const coin = { mint: 'AL5ENgLowAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApump', symbol: 'ALPEN', name: 'Alpenglow', launchpad: 'pump', platform: null, quote: null, links: [] };
      const bio = (avatar) => xEvidence({ coin, xHandle: 'solana', origin: null, profile: { data: parseXUser(user(avatar)) }, pinned: null, timeline: null }, 20000)?.block ?? '';
      t.ok(bio(SOLANA_PIC).includes('<x_bio handle="solana" name="Solana" joined="2018-01-11" picture_set="2026-10-21T03:13:56Z">'), `x_bio: ${bio(SOLANA_PIC).split('\n')[0]}`);
      t.ok(bio(DEFAULT_PIC).includes('<x_bio handle="solana" name="Solana" joined="2018-01-11">'), `x_bio, the default picture: ${bio(DEFAULT_PIC).split('\n')[0]}`);
      const status = { type: 'status', id: '2112744371733012568', text: 'Alpenglow mode 🏔️', created_timestamp: Date.parse('2026-10-21T03:14:45Z') / 1e3, author: user(SOLANA_PIC), raw_text: { text: 'Alpenglow mode 🏔️', facets: [] } };
      const story = (avatar) => storyEvidence({ coin, xHandle: null, linked: null, origin: { data: { post: parseFxStatus(status), author: parseXUser(user(avatar)) }, source: { status: 'complete' } } });
      const linked = (avatar) => story(avatar).split('\n').find((line) => line.startsWith('<linked_post')) ?? '';
      t.ok(linked(SOLANA_PIC).includes(' author_joined="2018-01-11" author_picture_set="2026-10-21T03:13:56Z" author_followers="3000000"'), `linked_post: ${linked(SOLANA_PIC)}`);
      t.ok(linked(SOLANA_PIC).includes(' id="2112744371733012568" date="2026-10-21"'), `the post: ${linked(SOLANA_PIC)}`);
      t.ok(linked(DEFAULT_PIC) !== '' && !linked(DEFAULT_PIC).includes('picture_set'), `linked_post, the default picture: ${linked(DEFAULT_PIC)}`);
    },
  },
];
