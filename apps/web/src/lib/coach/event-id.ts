/**
 * SHA-256 in plain code, so that an event's id is the same in the browser, on the server and in tests, and the module that holds events stays free of node-only imports (Season forms import it).
 * Pure and deterministic. Checked against `node:crypto` in event-id.test.ts.
 */
const ROOTS = (() => {
  const primes: number[] = [];
  for (let candidate = 2; primes.length < 64; candidate++) if (primes.every((prime) => candidate % prime !== 0)) primes.push(candidate);
  // The first 32 bits of the fractional part of a root.
  const bits = (value: number): number => Math.floor((value - Math.floor(value)) * 2 ** 32) >>> 0;
  return { start: primes.slice(0, 8).map((prime) => bits(Math.sqrt(prime))), round: primes.map((prime) => bits(Math.cbrt(prime))) };
})();

const rotate = (value: number, by: number): number => (value >>> by) | (value << (32 - by));

export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((bytes.length * 8) / 2 ** 32));
  view.setUint32(padded.length - 4, (bytes.length * 8) >>> 0);

  const state = [...ROOTS.start];
  const words = new Uint32Array(64);
  for (let block = 0; block < padded.length; block += 64) {
    for (let index = 0; index < 16; index++) words[index] = view.getUint32(block + index * 4);
    for (let index = 16; index < 64; index++) {
      const early = words[index - 15]!;
      const late = words[index - 2]!;
      words[index] = words[index - 16]! + (rotate(early, 7) ^ rotate(early, 18) ^ (early >>> 3)) + words[index - 7]! + (rotate(late, 17) ^ rotate(late, 19) ^ (late >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state as [number, number, number, number, number, number, number, number];
    for (let index = 0; index < 64; index++) {
      const first = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + ROOTS.round[index]! + words[index]!) >>> 0;
      const second = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + first) >>> 0; d = c; c = b; b = a; a = (first + second) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((value, index) => { state[index] = (state[index]! + value) >>> 0; });
  }
  return state.map((value) => value.toString(16).padStart(8, "0")).join("");
}

/** An event's id from the words it is derived from: `ev-` and the first 12 hex characters of their hash. */
export const eventIdFrom = (seed: string): string => `ev-${sha256Hex(seed).slice(0, 12)}`;
