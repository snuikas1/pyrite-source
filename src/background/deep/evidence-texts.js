import { hasData } from '../facts/fact.js';

export function evidenceTexts(input) {
  const originPost = input.origin !== null && hasData(input.origin) ? input.origin.data.post : null;
  return [
    ...input.coin.links.map((link) => link.url),
    ...(originPost === null ? [] : [originPost.text, ...originPost.urls, originPost.quoted?.text ?? '']),
    ...input.sections.map((section) => section.text),
  ];
}
