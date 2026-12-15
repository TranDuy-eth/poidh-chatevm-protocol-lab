const mask = (1n << 64n) - 1n;
const rotations = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const rounds = [
  0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an,
  0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n,
];
const rotate = (value, count) => ((value << count) | (value >> (64n - count))) & mask;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

// Keccak-256 uses Ethereum's 0x01 domain suffix, distinct from SHA3-256.
export function keccak256(input) {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  const rate = 136;
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
  padded.set(bytes);
  padded[bytes.length] = 1;
  padded[padded.length - 1] |= 128;
  const view = new DataView(padded.buffer);
  const state = Array(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let i = 0; i < rate / 8; i++) state[i] ^= view.getBigUint64(offset + i * 8, true);
    for (const round of rounds) {
      const parity = Array.from({ length: 5 }, (_, x) => state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]);
      const moved = Array(25);
      for (let i = 0; i < 25; i++) {
        const x = i % 5;
        const y = Math.floor(i / 5);
        const mixed = state[i] ^ parity[(x + 4) % 5] ^ rotate(parity[(x + 1) % 5], 1n);
        moved[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(mixed, BigInt(rotations[i]));
      }
      for (let i = 0; i < 25; i++) {
        const row = i - i % 5;
        state[i] = moved[i] ^ (~moved[row + (i + 1) % 5] & moved[row + (i + 2) % 5]);
      }
      state[0] ^= round;
    }
  }
  const digest = new DataView(new ArrayBuffer(32));
  for (let i = 0; i < 4; i++) digest.setBigUint64(i * 8, state[i], true);
  return '0x' + hex(new Uint8Array(digest.buffer));
}

export const selector = signature => keccak256(signature).slice(0, 10);
export const quantity = value => '0x' + BigInt(value).toString(16);

export function uintWord(value) {
  const number = BigInt(value);
  if (number < 0n || number >= 1n << 256n) throw new Error('Value must fit in a uint256.');
  return number.toString(16).padStart(64, '0');
}

function stringTail(text) {
  const bytes = encoder.encode(text);
  return uintWord(bytes.length) + hex(bytes).padEnd(Math.ceil(bytes.length / 32) * 64, '0');
}

export const encodeUints = (method, ...values) => method + values.map(uintWord).join('');
export function encodeStrings(method, first, second) {
  const tail = stringTail(first);
  return method + uintWord(64) + uintWord(64 + tail.length / 2) + tail + stringTail(second);
}

export const isHex = data => typeof data === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(data);

export function abiReader(data) {
  if (!isHex(data)) throw new Error('RPC returned invalid ABI data.');
  const body = data.slice(2);
  function byteSlice(offset, length) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 0 || length < 0 || offset + length > body.length / 2) {
      throw new Error('RPC returned incomplete ABI data.');
    }
    return body.slice(offset * 2, (offset + length) * 2);
  }
  const word = offset => byteSlice(offset, 32);
  const numberAt = offset => BigInt('0x' + word(offset));
  return {
    uint: (index = 0) => numberAt(index * 32),
    address: index => '0x' + word(index * 32).slice(24).toLowerCase(),
    string(index) {
      const offset = Number(numberAt(index * 32));
      const size = Number(numberAt(offset));
      const content = byteSlice(offset + 32, size);
      return decoder.decode(Uint8Array.from(content.match(/../g) || [], value => parseInt(value, 16)));
    },
  };
}
