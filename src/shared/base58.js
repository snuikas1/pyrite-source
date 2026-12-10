const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const BASE58_INDEX = new Map([...BASE58_ALPHABET].map((ch, index) => [ch, index]));

export function base58Decode(text) {
  let value = 0n;
  for (const ch of text) {
    const digit = BASE58_INDEX.get(ch);
    if (digit === undefined) {
      throw Error('not base58');
    }
    value = value * 58n + BigInt(digit);
  }
  const bytes = [];
  while (value > 0n) {
    bytes.push(Number(value & 255n));
    value >>= 8n;
  }
  for (const ch of text) {
    if (ch === '1') {
      bytes.push(0);
    } else {
      break;
    }
  }
  return Uint8Array.from(bytes.reverse());
}

export function base58Encode(bytes) {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) + BigInt(byte);
  }
  let text = '';
  while (value > 0n) {
    text = BASE58_ALPHABET[Number(value % 58n)] + text;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte === 0) {
      text = '1' + text;
    } else {
      break;
    }
  }
  return text;
}

export function isPublicKey(text) {
  if (text.length < 32 || text.length > 44) {
    return false;
  }
  const bytes = [];
  for (const ch of text) {
    let carry = BASE58_INDEX.get(ch);
    if (carry === undefined) {
      return false;
    }
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 255;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 255);
      carry >>= 8;
    }
  }
  let zeros = 0;
  while (zeros < text.length && text[zeros] === '1') {
    zeros++;
  }
  return bytes.length + zeros === 32;
}
