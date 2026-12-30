import { randomInt } from "node:crypto";

export function rollPercent(): number {
  return randomInt(1, 101);
}

export function rollRange(min: number, max: number): number {
  if (max <= min) return min;
  return randomInt(min, max + 1);
}

export function rollFloat(): number {
  return randomInt(0, 1_000_000) / 1_000_000;
}
