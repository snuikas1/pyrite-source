import { NEW_SITE_DAYS } from '../deep-result.js';
import { newsDateText, newsDateTone } from '../news-date.js';

// The story check's view (0.3.26, narrative first): one answer, whether the coin's story is true. The situation in a
// line or two, the verdict, why (for a verdict that needs it), the pages that hold the proof as links, when the news
// came out, and the coin's address only when a page read in the search shows it.

const unescapeQuotes = (value) => (typeof value === 'string' ? value.replace(/\\(["'])/g, '$1') : value);

export const DEEP_TITLE = "Is the story true? (Claude's web research, an opinion)";

export const VERDICT_VIEW = {
  true: {
    tone: 'green',
    text: 'True',
  },
  partly_true: {
    tone: 'amber',
    text: 'Partly true',
  },
  false: {
    tone: 'red',
    text: 'False',
  },
  // nothing solid either way, maybe too fresh: never "false"
  no_proof: {
    tone: 'grey',
    text: 'No proof yet',
  },
  // only unknown or brand-new sites carry it
  shady_sources: {
    tone: 'amber',
    text: 'Shady sources only',
  },
  no_story: {
    tone: 'grey',
    text: 'No story to check',
  },
  // two checks, one says true or partly true and the other false (the pill's word; the panel shows both)
  split: {
    tone: 'amber',
    text: 'Checks disagree',
  },
};

export const FAILURE_TEXT = {
  off: 'Claude is off; turn it on in the Pyrite popup',
  'auth needed': 'log in to Claude Code with your plan',
  'limit reached': 'your Claude plan limit is reached',
  'connection dropped': 'connection dropped, press ↻',
  timeout: 'no answer within its time limit (3 minutes, 6 with thorough research)',
  'max turns': 'Claude ran out of research steps',
  'deep busy': 'another story check is running; wait for it',
  unreadable: "Claude's answer could not be read",
  disconnected: 'the Claude helper is not answering; Pyrite is reconnecting',
  'isolation failed': 'the Claude helper stopped: isolation failed',
  'no evidence': 'this coin has not been read yet',
  stopped: 'Pyrite restarted while it ran',
  // 0.3.25: the check itself stopped on an error (deep/run.js)
  error: 'Pyrite hit an error mid-check; run it again',
  'lookups refused': 'the Claude helper and this Pyrite do not match; run the installer again',
  // a model or effort the bridge doesn't offer (0.3.2)
  'settings refused': 'the Claude helper and this Pyrite do not match; run the installer again',
};

const failureText = (reason) => FAILURE_TEXT[reason] ?? reason;

// when Pyrite's rule changed Claude's verdict (deep-result.js ruledVerdict), the line that says why
function ruleText(result) {
  if (result.said === undefined) {
    return null;
  }
  if (result.said === 'false') {
    return 'Claude called it false but showed no page that proves it, so it stays unproven.';
  }
  return result.verdict === 'shady_sources'
    ? 'Only unknown or brand-new sites carry it.'
    : `Claude called it ${VERDICT_VIEW[result.said].text.toLowerCase()} but gave no proof page Pyrite saw.`;
}

const KIND_TITLE = {
  own: "the subject's own post or page",
  official: 'an official page',
  press: 'a news outlet',
  unknown: 'a source Claude could not place',
};

const ageText = (days) => (days < 1 ? 'today' : days < 60 ? `${days}d` : days < 730 ? `${Math.floor(days / 30)}mo` : `${Math.floor(days / 365)}y`);

// the proof pages as links: "reuters.com ↗"; a site registered under NEW_SITE_DAYS ago says so beside its link
const proofChips = (proof) =>
  proof.map((page) => {
    const young = typeof page.ageDays === 'number' && page.ageDays < NEW_SITE_DAYS;
    return {
      label: `${page.host} ↗`,
      url: page.url,
      title: `${KIND_TITLE[page.kind]}${typeof page.ageDays === 'number' ? `; site registered ${ageText(page.ageDays)} ago` : ''}`,
      note: young ? `new site: ${ageText(page.ageDays)} old` : page.kind === 'unknown' ? 'unknown site' : null,
    };
  });

const STEP_WORDS = {
  search: 'searching',
  read: 'reading',
  reask: 'asking again',
};

const stepText = (step) => `${STEP_WORDS[step.kind]}: ${step.text}`;

export function elapsed(startedAt, now) {
  return `${Math.max(Math.floor((now - startedAt) / 1e3), 0)} s`;
}

export const seconds = (ms) => `${Math.max(Math.round(ms / 1e3), 1)} s`;

const tokenCount = (n) => (n < 1e3 ? String(n) : `${(n / 1e3).toFixed(1)}k`);

function usageText(use) {
  if (use === null) {
    return null;
  }
  const inputs = [use.tokensIn, use.cacheRead, use.cacheWrite].filter((n) => n !== null);
  return inputs.length === 0 && use.tokensOut === null
    ? null
    : `${tokenCount(inputs.reduce((sum, n) => sum + n, 0))} tokens in, ${use.tokensOut === null ? '?' : tokenCount(use.tokensOut)} out`;
}

const limitText = (limit) => (limit === undefined ? null : `${limit} lookups allowed`);

const reaskText = (reask) => (reask === undefined ? null : reask.kept === 'first' ? 'asked again (too few lookups), first answer kept' : 'asked again (too few lookups)');

const lookupsText = (lookups) => (lookups === null ? null : `${lookups.allowed} web ${lookups.allowed === 1 ? 'lookup' : 'lookups'}`);

// what the press's checks came to, for the panel's foot (short) and Copy report's footer (long)
function checksNote(deep, long) {
  const ran = deep.checks.length;
  if (deep.mode === 'one' && ran === 1) {
    return long ? '1 check' : null;
  }
  switch (deep.outcome) {
    case 'agree':
      return '2 checks agree';
    case 'split':
      return '2 checks disagree';
    case 'lean':
      return long ? '2 checks, the more careful answer shown' : '2 checks';
    default: {
      const stopped = deep.checks.find((check) => check.state === 'failed');
      return ran === 1
        ? long
          ? '1 check (it matched the quick take, so no second)'
          : '1 check'
        : long && stopped !== undefined
          ? `1 of 2 checks (the other stopped: ${failureText(stopped.reason)})`
          : '1 of 2 checks';
    }
  }
}

// one answer's view; checkedAt is when the check ended
function answerView(result, checkedAt) {
  const why = ruleText(result) ?? (result.why === '' ? null : unescapeQuotes(result.why));
  return {
    answer: {
      ...VERDICT_VIEW[result.verdict],
    },
    summary: result.summary === '' ? null : unescapeQuotes(result.summary),
    why,
    proof: proofChips(result.proof),
    // pages under a verdict that proves nothing (no proof yet, shady sources) are what the search found, not proof
    proofLabel: result.verdict === 'true' || result.verdict === 'partly_true' || result.verdict === 'false' ? 'Proof' : 'Found',
    // the news date (0.3.4): its line, aged from the check's day, its why the tooltip; green while fresh, blue older
    newsDate:
      result.newsDate == null
        ? null
        : {
            text: newsDateText(result.newsDate, checkedAt),
            title: unescapeQuotes(result.newsDate.why),
            tone: newsDateTone(result.newsDate, checkedAt),
          },
    // the coin's address, only when Pyrite itself read it on a page the search found (deep/proof.js)
    ca:
      result.ca === undefined
        ? null
        : {
            text: "This coin's address is shown on",
            chip: {
              label: `${result.ca.host} ↗`,
              url: result.ca.url,
            },
          },
  };
}

const EMPTY = {
  busy: false,
  note: null,
  answer: null,
  summary: null,
  why: null,
  proof: [],
  proofLabel: 'Proof',
  newsDate: null,
  ca: null,
  quick: null,
  footer: null,
};

const WAITING = 'waiting…';

export function deepView(deep, now, canDeep, queued = false) {
  const hint = "Check whether this coin's story is true, on the web with Claude: an opinion, not a verdict";
  if (queued && deep?.state !== 'running') {
    return {
      control: {
        running: true,
        elapsed: WAITING,
        step: null,
        disabled: false,
        hint,
      },
      section: {
        ...EMPTY,
        busy: true,
        note: 'Starts once Pyrite has read this coin.',
      },
      announce: 'Story check queued: it starts once the coin is read.',
    };
  }
  if (deep?.state === 'running') {
    // the quick take (or, while a second check runs, the first check's answer): shown until the checked answer is in
    const early = deep.quick === undefined ? null : answerView(deep.quick.result, deep.startedAt + deep.quick.ms);
    return {
      control: {
        running: true,
        elapsed: elapsed(deep.startedAt, now),
        step: deep.step ? stepText(deep.step) : null,
        disabled: false,
        hint,
      },
      section: {
        ...EMPTY,
        busy: true,
        note: deep.second ? 'A second check is running…' : early === null ? 'Researching…' : 'Still checking…',
        quick:
          early === null
            ? null
            : {
                label: deep.second ? 'First check' : 'Quick take',
                ...early,
              },
        footer: deep.ran === undefined ? null : `running on ${deep.ran}`,
      },
      announce: 'Story check started: Claude is researching it on the web.',
    };
  }
  const control = {
    running: false,
    elapsed: null,
    step: null,
    disabled: !canDeep,
    hint: canDeep ? (deep === null ? hint : `${hint} (again)`) : 'Story check: wait until this coin has been read',
  };
  if (deep === null) {
    return {
      control,
      section: null,
      announce: '',
    };
  }
  if (deep.state === 'failed') {
    const reason = failureText(deep.reason);
    return {
      control,
      section: {
        ...EMPTY,
        note: `Story check stopped: ${reason}.`,
      },
      announce: `Story check stopped: ${reason}.`,
    };
  }
  const checkedAt = deep.startedAt + deep.ms;
  const foot = [deep.ran?.replace(/ · [a-z]+$/, '') ?? null, seconds(deep.ms), checksNote(deep, false)].filter((part) => part !== null).join(' · ');
  // the effort the check ran at (0.3.2), shown after the model's name since the popup can change it
  const footEffort = (deep.ran !== undefined && / · ([a-z]+)$/.exec(deep.ran)?.[1]) || null;
  const quickNote = deep.quick === undefined ? null : `quick take after ${seconds(deep.quick.ms)}: ${VERDICT_VIEW[deep.quick.result.verdict].text}`;
  const footer = [
    limitText(deep.limit),
    `took ${seconds(deep.ms)}`,
    lookupsText(deep.lookups),
    reaskText(deep.reask),
    usageText(deep.use),
    deep.ran ?? null,
    checksNote(deep, true),
    quickNote,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  if (deep.outcome === 'split') {
    // no one answer stands: each check's answer is shown
    const split = deep.checks
      .filter((check) => check.state === 'done')
      .map((check, i) => ({
        label: `Check ${i + 1}`,
        ...answerView(check.result, checkedAt),
        took: [`took ${seconds(check.ms)}`, lookupsText(check.lookups)].filter((text) => text !== null).join(' · '),
      }));
    return {
      control,
      section: {
        ...EMPTY,
        answer: {
          ...VERDICT_VIEW.split,
        },
        summary: 'One check found it true, the other false: read both before trusting either.',
        split,
        footer,
        foot,
        footEffort,
      },
      announce: `The story check is ready: the two checks disagree; ${split.map((part) => `${part.label.toLowerCase()}: ${part.answer.text.toLowerCase()}`).join('; ')}.`,
    };
  }
  const shown = answerView(deep.result, checkedAt);
  return {
    control,
    section: {
      ...EMPTY,
      ...shown,
      footer,
      foot,
      footEffort,
    },
    announce: `The story check is ready: ${shown.answer.text.toLowerCase()}${shown.summary === null ? '' : `. ${shown.summary}`}`,
  };
}

// The pill's part: the search button and the verdict's word. While the check runs, the quick take's word, marked.
export const PILL_DEEP_LABEL = 'Check the story on the web with Claude (uses plan quota)';

export function pillDeep(deep, waiting, failed) {
  const running = deep?.state === 'running';
  const active = waiting || running;
  let word = null;
  if (deep?.state === 'done') {
    const view = VERDICT_VIEW[deep.outcome === 'split' ? 'split' : deep.result.verdict];
    word = {
      text: view.text,
      tone: view.tone,
      title: `Story check: ${view.text}${deep.result.summary === '' || deep.outcome === 'split' ? '' : `. ${deep.result.summary}`} (Claude's opinion)`,
    };
  } else if (running && deep.quick !== undefined) {
    const view = VERDICT_VIEW[deep.quick.result.verdict];
    const label = deep.second ? '1st' : 'Quick';
    word = {
      text: `${label}: ${view.text}`,
      tone: view.tone,
      title: `${deep.second ? 'First check' : 'Quick take'}: ${view.text}. Still checking.`,
    };
  }
  return {
    show: active || (!failed && deep == null),
    running: active,
    word,
    label: active
      ? running
        ? 'Story check running: open the panel to see it or cancel'
        : 'Story check waits for the coin to be read: open the panel to see it or cancel'
      : PILL_DEEP_LABEL,
  };
}
