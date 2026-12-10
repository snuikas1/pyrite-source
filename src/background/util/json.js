export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
}

export function stringOrNull(value) {
  return typeof value === 'string' ? value : null;
}

export function parseTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}
