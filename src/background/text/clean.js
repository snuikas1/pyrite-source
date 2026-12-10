import { stripInvisible } from '../../shared/text.js';

export function cleanControlChars(text) {
  return stripInvisible(text)
    .replace(/\r\n?|[\v\f\u0085\p{Zl}\p{Zp}]/gu, '\n')
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f]/g, ' ');
}

export function escapeMarkup(text) {
  return text.replace(/<(?=[/!?A-Za-z])/g, '&lt;');
}
