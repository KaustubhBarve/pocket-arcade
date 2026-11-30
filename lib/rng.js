// Seeded RNG (mulberry32) so levels and tests are deterministic.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const range = (r, a, b) => a + r() * (b - a);
export const irange = (r, a, b) => Math.floor(range(r, a, b + 1));
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
