import { FAILURE_TEXT, elapsed, seconds } from './deep-view-model.js';

// The name check (0.3.26, remade): is the picture's subject really called what the coin says? Its button is on the
// pill, beside the search button, and in the panel's box; its answer is one word on the pill and, in the panel, the
// verdict, who or what the picture shows, why, and the pages that name it.

export const NAME_TITLE = "Is that its real name? (Claude's web research)";

export const NAME_ELAPSED_CLASS = 'name-elapsed';

export const NAME_LABEL = "Check name: is the picture's subject really called that? (uses plan quota)";

// the story check's words for the bridge's failures, and the name check's own
const NAME_FAILURE_TEXT = {
  ...FAILURE_TEXT,
  'connection dropped': 'connection dropped, press Check name again',
  timeout: 'no answer within its time limit (2.5 minutes)',
  'name busy': 'another name check is running; wait for it',
  'no picture': "this coin's picture could not be read",
  'no name': "this coin's name is not known yet; press again in a moment",
  'name unavailable': 'the Claude helper has no name check; run the installer again',
};

const failureText = (reason) => NAME_FAILURE_TEXT[reason] ?? reason;

const PHASE_TEXT = {
  picture: 'reading the picture and asking Yandex…',
  claude: 'starting Claude…',
};

const STEP_WORDS = {
  search: 'searching',
  read: 'reading',
};

const short = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

// the answer's words: the panel's line, the pill's chip and its tone
export function nameWords(result, coin) {
  const called = coin === '' ? 'the coin' : `"${coin}"`;
  switch (result.match) {
    case 'same':
      return {
        tone: 'green',
        text: 'Name is real',
        chip: 'name ✓',
        detail: result.realName === '' ? null : `It is called ${result.realName}.`,
      };
    case 'different':
      return {
        tone: 'amber',
        text: `Real name: ${result.realName}`,
        chip: `real: ${short(result.realName, 22)}`,
        detail: `Not ${called}.`,
      };
    case 'no_subject':
      return {
        tone: 'grey',
        text: 'Made for the coin',
        chip: 'made-up pic',
        detail: 'The picture shows no one that exists outside the coin.',
      };
    default:
      return {
        tone: 'grey',
        text: "Can't tell",
        chip: 'name ?',
        detail:
          result.guess === undefined
            ? null
            : result.guess.match === 'same'
              ? 'Claude thinks the name is real, but gave no page that proves it.'
              : `Claude thinks it is ${result.guess.name}, but gave no page that proves it.`,
      };
  }
}

// The pill's part: its button and, once answered, a chip with the answer's word. `canName`: the coin is known.
export function pillName(name, canName) {
  const running = name?.state === 'running';
  const words = name?.state === 'done' ? nameWords(name.result, name.coin) : null;
  return {
    show: canName || running || words !== null,
    running,
    disabled: !canName,
    label: running ? 'Name check running: open the panel to see it' : NAME_LABEL,
    chip:
      words !== null
        ? {
            text: words.chip,
            tone: words.tone,
            title: `Name check: ${words.text}${words.detail === null ? '' : ` ${words.detail}`}`,
          }
        : name?.state === 'failed'
          ? {
              text: 'name ✕',
              tone: 'grey',
              title: `Name check stopped: ${failureText(name.reason)}.`,
            }
          : null,
  };
}

// The panel box's model: `name` is the coin's state (name-state.js parseNameState) or null; `canName` whether the
// coin is known yet (the button waits for it).
export function nameView(name, now, canName) {
  const hint = canName ? NAME_LABEL : 'Check name: wait until this coin is known';
  const empty = {
    running: null,
    busy: false,
    answer: null,
    subject: null,
    detail: null,
    why: null,
    chips: [],
    notes: [],
    foot: null,
  };
  if (name?.state === 'running') {
    return {
      ...empty,
      button: {
        disabled: true,
        hint: 'The name check is running',
      },
      running: {
        elapsed: elapsed(name.startedAt, now),
        step: name.step === null ? PHASE_TEXT[name.phase] : `${STEP_WORDS[name.step.kind]}: ${name.step.text}`,
      },
      busy: true,
      foot: name.ran === undefined ? null : `running on ${name.ran}`,
      announce: "Name check started: Claude is finding the picture's real name.",
    };
  }
  const button = {
    disabled: !canName,
    hint,
  };
  if (name === null) {
    return {
      ...empty,
      button,
      announce: '',
    };
  }
  if (name.state === 'failed') {
    const reason = failureText(name.reason);
    return {
      ...empty,
      button,
      notes: [`Name check stopped: ${reason}.`],
      announce: `Name check stopped: ${reason}.`,
    };
  }
  const result = name.result;
  const words = nameWords(result, name.coin);
  const lookups = name.lookups === null ? null : `${name.lookups.allowed} web ${name.lookups.allowed === 1 ? 'lookup' : 'lookups'}`;
  return {
    ...empty,
    button,
    answer: {
      tone: words.tone,
      text: words.text,
    },
    subject: result.subject === '' ? null : result.subject,
    detail: words.detail,
    why: result.why === '' ? null : result.why,
    chips: result.proof.map((page) => ({
      label: `${page.host} ↗`,
      url: page.url,
    })),
    notes: name.yandex === 'answered' ? [] : [`Yandex didn't answer (${name.yandex}): web search only.`],
    foot: [name.ran ?? null, seconds(name.ms), lookups].filter((part) => part !== null).join(' · '),
    announce: `Name check done: ${words.text}.${words.detail === null ? '' : ` ${words.detail}`}`,
  };
}
