import { DEFAULT_TOKENS } from './styles.js';
import { themeCss, themeTokens } from './themes.js';

export const TEXT_SIZES = {
  normal: 1,
  large: 1.15,
  larger: 1.3,
};

export function textSizeCss(selector, size, tokens = DEFAULT_TOKENS) {
  return `${selector} { --pyrite-font-size: calc(${tokens['font-size']} * ${TEXT_SIZES[size]}); }\n`;
}

// 0.3.6 (item 14): the theme's tokens, then the text size on that theme's own base size. Before, the size rule came
// first and Dark's theme block (which sets the font size) came after it and won, so A+ and A++ did nothing in Dark.
export const lookCss = (selector, size, theme) =>
  `${themeCss(selector, theme)}${textSizeCss(selector, size, { ...DEFAULT_TOKENS, ...themeTokens(theme) })}`;

export const TEXT_SIZE_KEY = 'textSize';

export const textSizeOf = (value) => (typeof value === 'string' && Object.hasOwn(TEXT_SIZES, value) ? value : 'normal');
