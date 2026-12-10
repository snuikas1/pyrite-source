import { base58Encode } from '../../shared/base58.js';

export function base64Bytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function byteAt(bytes, i) {
  return bytes[i] ?? 0;
}

export function readU16(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
}

export function readU32(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

export function readU64(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(offset, true);
}

export function readU128(bytes, offset) {
  return readU64(bytes, offset) + (readU64(bytes, offset + 8) << 64n);
}

export function pubkeyAt(bytes, offset) {
  return base58Encode(bytes.subarray(offset, offset + 32));
}

export function bytesAt(bytes, offset, expected) {
  return bytes.length >= offset + expected.length && expected.every((byte, i) => bytes[offset + i] === byte);
}
