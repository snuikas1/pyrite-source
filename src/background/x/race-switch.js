// 0.3.14 (the speed round, item 4): whether the profile read and each timeline page ask fxtwitter twice at once and
// keep the first 200 (x/fetch.js fxBefore). Off: one request each, as 0.3.13. Its own module, so it is one line to
// flip and a test can flip it. On since the live race trial (docs/0.3.14-REPORT.md, proof 5): 0 fxtwitter 429s, and
// empty reads on accounts that exist fell from 33% to 19% (profile) and from 57% to 10% (timeline page 1).
export const FX_RACE = true;
