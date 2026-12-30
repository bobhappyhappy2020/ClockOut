import type { Message } from "@/i18n/message";
import type { GearEffects, Signature } from "@/lib/types";

/**
 * What gear effects and signature attacks do, in numbers and in words. Which
 * boss or piece has which one is data, in `bosses.signature` and `items.effects`.
 */

/** A critical hit does this many times the damage. */
export const CRIT = 1.5;
/** `crit_low` counts up to this floor. */
export const LOW_FLOORS = 5;
export const BLEED_TURNS = 3;
/** Share of a hit that bounces back, up to a share of maximum Mental Health. */
export const BOUNCE = 0.5;
export const MAX_BOUNCE = 0.12;
/** Share of DEF lost while it is weakened. */
export const WEAKENED = 0.15;

export const percent = (share: number) => Math.round(share * 1000) / 10;

/** What a piece does besides its stats, one sentence each. */
export function describeEffects({ block, ...effects }: GearEffects): Message[] {
  const notes: Message[] = [];
  for (const name of Object.keys(effects) as Array<keyof typeof effects>) {
    // Until there are floors above the low ones, the plain chance says nothing.
    if (name === "crit" && effects.crit_low) continue;
    notes.push({
      key: `gear.effect.${name}`,
      params: {
        n: percent(effects[name] ?? 0),
        crit: CRIT,
        floors: LOW_FLOORS,
        turns: BLEED_TURNS,
      },
    });
  }
  for (const type of block ?? []) {
    notes.push({ key: "gear.effect.block", params: { type }, refs: { type: `boss.type.${type}` } });
  }
  return notes;
}

/** What a boss's signature attack does, in one paragraph. */
export function describeSignature(signature: Signature): Message {
  const { damage, hits, lose_turn, bounce, weaken, happy } = signature;
  const n = percent(damage);
  const more: Message[] = [];
  if (lose_turn === 1) more.push({ key: "boss.rule.loseTurn" });
  else if (lose_turn) more.push({ key: "boss.rule.mayLoseTurn", params: { n: percent(lose_turn) } });
  if (bounce) more.push({ key: "boss.rule.bounce", params: { n: percent(BOUNCE) } });
  if (weaken) more.push({ key: "boss.rule.weaken", params: { n: percent(WEAKENED), turns: weaken } });
  if (happy) more.push({ key: "boss.rule.happy", params: { n: happy } });
  return hits
    ? { key: "boss.rule.hits", params: { n, count: hits.count, chance: percent(hits.chance) }, more }
    : { key: "boss.rule.damage", params: { n }, more };
}
