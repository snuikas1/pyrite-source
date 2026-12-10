export function isRecord(value) {
  return typeof value === 'object' && !!value && !Array.isArray(value);
}

export function hasExactKeys(record, keys) {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key));
}

export function isOneOf(list, value) {
  return typeof value === 'string' && list.includes(value);
}

export function matchesPattern(pattern, value) {
  return typeof value === 'string' && pattern.test(value);
}
