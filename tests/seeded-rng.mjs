/** The same ranges and chances as src/lib/rng.ts, but repeatable. */
function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let next = mulberry(1);
export const setSeed = (s) => { next = mulberry(s); };
const int = (min, maxExcl) => min + Math.floor(next() * (maxExcl - min));
export const rollPercent = () => int(1, 101);
export const rollRange = (min, max) => (max <= min ? min : int(min, max + 1));
export const rollFloat = () => int(0, 1_000_000) / 1_000_000;
