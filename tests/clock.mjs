/**
 * Loaded into the server by `races.test.mjs` to move its clock, so an event can
 * be played on any day of the year. The game itself has no such switch.
 * `TEST_CLOCK` is a file with the milliseconds to add to the real time.
 */
import { readFileSync } from "node:fs";

const RealDate = Date;
const REREAD_MS = 20;
let shift = 0;
let readAt = -Infinity;

function now() {
  if (performance.now() - readAt > REREAD_MS) {
    shift = Number(readFileSync(process.env.TEST_CLOCK, "utf8"));
    readAt = performance.now();
  }
  return RealDate.now() + shift;
}

globalThis.Date = new Proxy(RealDate, {
  apply: () => new RealDate(now()).toString(),
  construct: (target, args, self) => Reflect.construct(target, args.length ? args : [now()], self),
  get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
});
