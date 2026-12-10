// What the 0.3.0 popup and page may show beyond 0.2.23's, each with its step-2 item. The load check takes these out of
// the new popup's text before it compares it with the shipped one's.
export const POPUP_TEXT_ADDED = [
  // the Hotkey row: its name, the combo the browser holds ("not set" before the load test assigns it), its button
  ['Hotkeynot setchange', 10],
  // (0.3.21: the "Watch held coins" setting, item 13, is gone with the watch trial)
  // 0.3.2: the deep check's Model and Effort pickers, each its name and its buttons
  ['ModelSonnetOpusHaiku', '0.3.2'],
  ['Effortlowmedhighxhighmax', '0.3.2'],
];

// CSS rules a 0.3.0 item adds to the page's shadow-root sheets (matched by the start of the rule's text). The page
// proof takes them out of the new build's sheets before comparing: with the same background messages both builds
// must draw the same, and these rules style only what 0.3.0 adds.
export const CSS_ADDED = [
  // (0.3.7: the vamp-risk line's rules, item 9, are gone with the line)
  // (0.3.21: the watch trial's rules, item 13, are gone with the trial: the head's watch button, the pill's flash)
  // 0.3.3: the pill's narrative-age tag (drawn only for a coin with an earlier coin of its name)
  ['.pill .tag ', '0.3.3'],
  ['.pill .tag[', '0.3.3'],
  // and the wider cap of a pill with the tag
  ['.pill:has(> .tag) ', '0.3.3'],
  // 0.3.4: the deep check's news-date line (drawn only for a deep result with a news date)
  ['.deep-news ', '0.3.4'],
  // 0.3.5: its green and amber (0.3.6: green and blue)
  ['.deep-news[', '0.3.5'],
];

// Tokens a later item adds to a theme's token rule (`:host { --pyrite-…: …; }`): the page proof takes each out of the
// new build's rules, as it takes out CSS_ADDED's rules. They colour only what that item adds.
export const TOKENS_ADDED = [
  // 0.3.6: older news's own blue, for the news-date line
  ['--pyrite-panel-blue', '0.3.6'],
];

// 0.3.6 (item 14): the page writes its theme's tokens, then the text size, so the size wins in Dark too (before, the
// size rule came first and Dark's own font size overrode it). The page proof puts the two rules back in 0.2.23's order
// before comparing: with the same rules, only their order moved.
export const SIZE_AFTER_THEME = '0.3.6';

// Popup elements a 0.3.0 item adds (CSS selectors). The popup proof hides them in the new build (display: none) and
// leaves them out of its DOM copy; with them hidden, both builds must render the same pixels and DOM.
export const POPUP_HIDE = [
  ['.popup .row:has(> .hotkey)', 10],
  // (0.3.21: the Watch row, item 13, is gone with the watch trial)
  // 0.3.2: the Model and Effort rows, and the effort in the deep check's foot ("Sonnet 5.5 · high · 44 s")
  ['.popup .row:has(> .deep-picks)', '0.3.2'],
  ['.deep-foot-effort', '0.3.2'],
  // 0.3.4: the news-date line under the deep check's scores
  ['.deep-news', '0.3.4'],
];

// Page elements a later build adds inside Pyrite's shadow root (CSS selectors). The page proof hides them in the new
// build and leaves them out of its shadow DOM copy, as the popup proof does with POPUP_HIDE.
export const PAGE_HIDE = [
  // 0.3.2: the effort in the deep check's foot
  ['.deep-foot-effort', '0.3.2'],
  // 0.3.4: the news-date line under the deep check's scores
  ['.deep-news', '0.3.4'],
];
