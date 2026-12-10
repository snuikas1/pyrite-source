// The news date's line (0.3.4): when the news a coin rests on first came out, one
// line under the deep check's scores. Its age counts calendar days in UTC, as Pyrite's other dates, from the day the
// news came out (a month alone: its 15th) to the check's own day.
//   a day, 0 days        news from today
//   a day, 1-29 days     news from Oct 15, 3 days old
//   a month, < 30 days   news from Oct 2026
//   30 days or more      news from Aug 2026, 2 mo old   (days / 30.44, at least 1)
//   12 months or more    news from Oct 2025, 1 yr old   (days / 365.25, at least 1)
// A date after the check's day (parseNewsDate keeps up to a day ahead) counts as 0 days.
// Its tone (0.3.5), by the same days: green while the news
// is fresh (a day, 0 to 3 days old), otherwise (older, or a month alone, whose day is not known) 0.3.6's blue, a colour
// of its own: 0.3.5's amber was also the panel's caution colour, and old news is no warning. Never red: old news is no
// red flag.
import { MONTHS } from './reasons.js';
import { DAY_MS } from './time.js';

const dayOf = (ms) => Math.floor(ms / DAY_MS);

// the date's parts and its age in calendar days at the check, at least 0
function newsAge(newsDate, checkedAt) {
  const [year, month, day] = newsDate.date.split('-').map(Number);
  return { year, month, day, days: Math.max(dayOf(checkedAt) - dayOf(Date.UTC(year, month - 1, day ?? 15)), 0) };
}

export const FRESH_NEWS_DAYS = 3;

export const newsDateTone = (newsDate, checkedAt) =>
  newsDate.precision === 'day' && newsAge(newsDate, checkedAt).days <= FRESH_NEWS_DAYS ? 'green' : 'blue';

export function newsDateText(newsDate, checkedAt) {
  const { year, month, day, days } = newsAge(newsDate, checkedAt);
  if (days < 30) {
    return newsDate.precision === 'month'
      ? `news from ${MONTHS[month - 1]} ${year}`
      : days === 0
        ? 'news from today'
        : `news from ${MONTHS[month - 1]} ${day}, ${days} ${days === 1 ? 'day' : 'days'} old`;
  }
  const months = Math.round(days / 30.44);
  const age = months < 12 ? `${Math.max(1, months)} mo` : `${Math.max(1, Math.round(days / 365.25))} yr`;
  return `news from ${MONTHS[month - 1]} ${year}, ${age} old`;
}

// Old news is no red flag either (0.3.4 fix round 2). A red flag that the news is old, or that a post retells it as
// fresh, judges when the news came out, which the line above already says. The prompt and the schema forbid it, yet
// Claude kept raising it ("Post retells year-old news as if breaking", in both 0.3.4 smoke runs), so code drops such a
// flag before display (deep/answer.js), as it drops fee flags and flags tied to an unclear fact.
// OLD_NEWS_RE is the exam's own guard (test/exam/coins.mjs OLD_NEWS_FLAG), so code drops every flag the exam flags.
// "not new" counts only when nothing but punctuation or "news" follows it: "Coin uses old name 索拉纳, not new 索拉拉"
// is a name flag. PASSED_OFF_RE adds the news posted or presented as new, fresh or breaking ("Story is a year-old event
// posted as new", from a 0.3.2 exam), again only when nothing but punctuation or "news" follows ("posted as new
// official mascot" is a mascot flag), and "as if breaking"; never in a flag that names a coin, token or ticker ("Old
// coin presented as new" is about the coin).
const OLD_NEWS_RE =
  /\b(old|stale|recycled|year-old|outdated|dated)\b.*\bnews\b|\bnews\b.*\b(old|stale|recycled|retold|not new|as fresh)\b|\bretell|\bretold\b|\bas fresh\b|\bnot new\b(?=\s*(?:$|news\b|[,.;:!?()\u2013\u2014-]))/i;
// 0.3.6 review: also recycled, resurfaced or revived as new ("Old 2017 post recycled as new")
const PASSED_OFF_RE =
  /\b(?:presented|posted|reposted|shared|framed|billed|pitched|sold|spun|touted|told|reported|passed off|dressed up|recycled|resurfaced|revived|repackaged|recirculated) as (?:if )?(?:brand[- ]new|new|fresh|breaking|current|recent)(?=\s*(?:$|news\b|[,.;:!?()\u2013\u2014-]))|\bas if (?:it (?:is|was|were) )?(?:breaking|fresh)\b/i;
const COIN_RE = /\b(?:coins?|memecoins?|tokens?|tickers?)\b/i;
// 0.3.5: the news's age said in time-gap words, with no "news" in it: "Name was announced a year before this post"
// (Solaneese run 1 of the 0.3.4 exam), "The rebrand dates back to 2025", "Story is from Oct 2025". Such a flag names
// the story, the news, a name, an announcement, a rename or rebrand, or an event (NEWS_SUBJECT_RE), says it lies long
// back or before the post (LONG_AGO_RE), and names nothing on the coin's side (COIN_SIDE_RE): "Copy launched a day
// before this coin", "X account made 3 days before mint", "Site registered a year before launch", "Dev wallet funded
// 2 days earlier" and "minted 8 s after the post" judge the coin, its copies, its people or its timing, not the news.
// Nor does it judge the story true or false (VERDICT_RE): "Hoax story debunked two years ago" or "Event was denied by
// the club last year" warns of a recycled hoax, and stays.
// 0.3.6 review: the story's own source post or meme said to be old was kept, though the news line already dates
// it: "Linked post is a 2017 joke about an old election" (The French Pepé's live smoke run), "Linked post is from 2017",
// "Post dates from 2017", "Reddit post is 9 years old", "Old 2017 post recycled as new", "Story is a 2017 meme". A post,
// tweet or meme is now a subject too, and the age is also said by "is a 2017 <thing>" or "an old (2017) post". A joke
// is no verdict: a narrative coin's meme post is a joke by nature, so "a 2017 joke" dates the post and goes; a flag
// that calls the story false, a hoax, fake, satire, made up or misattributed stays (VERDICT_RE). So does a flag about
// the post's author or profile (COIN_SIDE_RE) or a post deleted, removed or edited (CHANGED_RE), whose time is not the
// news's.
const NEWS_SUBJECT_RE = /\b(?:stor(?:y|ies)|news|names?|announce(?:d|ments?)?|renam(?:e|es|ed|ing)|rebrand(?:s|ed|ing)?|events?|posts?|tweets?|memes?)\b/i;
const LONG_AGO_RE =
  /\b(?:years?|months?|weeks?|days?)[- ](?:old|earlier|before)\b|\b(?:ago|last (?:year|month)|predat\w*)\b|\bdates? (?:back )?(?:to|from)\b|\b(?:is|was|are|were|comes?|came) from (?:(?:early|mid|late)[- ])?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? )?(?:19|20)\d\d\b|\b(?:before|earlier than|older than|prior to) (?:this|the) (?:post|tweet)\b|\b(?:is|was|are|were) (?:already )?(?:old|stale|dated|outdated)\b|\b(?:announced|reported|revealed|unveiled|introduced|adopted|happened|came out|broke|released|published|posted)\s+(?:back\s+|first\s+)?in\s+(?:(?:early|mid|late)[- ])?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d\d\b|\b(?:is|was|are|were)\s+(?:an?|the)\s+(?:(?:early|mid|late)[- ])?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d\d\b|\b(?:old|stale|outdated|aged)\s+(?:(?:19|20)\d\d\s+)?(?:\S+\s+)?(?:posts?|tweets?|memes?|stor(?:y|ies)|news|events?)\b/i;
const COIN_SIDE_RE =
  /\b(?:coins?|memecoins?|tokens?|tickers?|cop(?:y|ies)|copycats?|clones?|wallets?|devs?|developers?|deployers?|creators?|accounts?|followers?|handles?|sites?|websites?|domains?|repos?|repository|github|pools?|liquidity|lp|mint\w*|launch\w*|contracts?|holders?|pairs?|authors?|posters?|profiles?|joined)\b/i;
const CHANGED_RE = /\b(?:delet\w*|removed|taken down|edited|hidden|archived)\b/i;
// 0.3.6: the age also said by a month and year, or a year, after the verb ("Rename announced in Oct 2025", "Story first
// reported in 2024", left showing in 0.3.5: the last LONG_AGO_RE alternative); and never a flag about a trademark, a
// registration, a patent, a copyright or a licence, whose date is not the news's ("Name registered as a trademark years
// before" and "Name trademarked in 2024 by the zoo" stay)
const IP_RE = /\b(?:trademark\w*|registered|registration|patent\w*|copyright\w*|licen[cs]\w*)\b/i;
const VERDICT_RE =
  /\b(?:debunk\w*|hoax\w*|fakes?|faked|false|falsely|fabricat\w*|deny|denies|denied|denial|retract\w*|scam\w*|fraud\w*|satir\w*|parod\w*|disprov\w*|refut\w*|rug\w*|cancel\w*|scrapped|called off|untrue|made[- ]up|misleading|misattribut\w*|doctored|photoshop\w*|out of context|never happened|not (?:real|true|genuine)|as (?:real|true|fact|genuine))\b/i;

export const isOldNewsFlag = (flag) =>
  typeof flag === 'string' &&
  (OLD_NEWS_RE.test(flag) ||
    (PASSED_OFF_RE.test(flag) && !COIN_RE.test(flag)) ||
    (NEWS_SUBJECT_RE.test(flag) &&
      LONG_AGO_RE.test(flag) &&
      !COIN_SIDE_RE.test(flag) &&
      !VERDICT_RE.test(flag) &&
      !IP_RE.test(flag) &&
      !CHANGED_RE.test(flag)));
