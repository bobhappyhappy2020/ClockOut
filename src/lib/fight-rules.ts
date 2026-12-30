import type { Message } from "@/i18n/message";
import { DRINKS_PER_DAY } from "@/lib/items";
import { FAST_REFILL } from "@/lib/regen";
import type { Item, Signature } from "@/lib/types";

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
/** A dazed player's turn is skipped, or does part of its damage. Each has this chance. */
export const DAZE_CHANCE = 1 / 3;
export const DAZE_DAMAGE = 0.5;
/** What is left of a signature attack that worn gear halves. */
export const HALVED = 0.5;
export const DETENTION_MS = 10 * 60 * 1000;

export const percent = (share: number) => Math.round(share * 1000) / 10;

/** What an item does besides its stats, one sentence each. */
export function describeEffects({
  block,
  true_damage,
  no_crit,
  payout,
  drinks,
  copy,
  halve,
  throw: thrown,
  refill_hours,
  nerve_hours,
  ...effects
}: Item["effects"]): Message[] {
  const notes: Message[] = [];
  if (copy) notes.push({ key: `gear.effect.copy_${copy}` });
  for (const name of Object.keys(effects) as Array<keyof typeof effects>) {
    notes.push({
      key: name === "crit" && effects.crit_low ? "gear.effect.crit_high" : `gear.effect.${name}`,
      params: {
        n: percent(effects[name] ?? 0),
        crit: CRIT,
        floors: LOW_FLOORS,
        turns: BLEED_TURNS,
        min: DETENTION_MS / 60_000,
      },
    });
  }
  if (true_damage) {
    notes.push({ key: "gear.effect.true_damage", params: { floors: true_damage.join(" / ") } });
  }
  if (no_crit) notes.push({ key: "gear.effect.no_crit" });
  if (payout) notes.push({ key: "gear.effect.payout", params: { n: payout } });
  if (drinks) {
    notes.push({ key: "gear.effect.drinks", params: { n: drinks, max: DRINKS_PER_DAY } });
  }
  if (thrown) notes.push({ key: "gear.effect.throw", params: { n: thrown } });
  if (refill_hours) {
    notes.push({ key: "gear.effect.refill_hours", params: { x: FAST_REFILL, n: refill_hours } });
  }
  if (nerve_hours) notes.push({ key: "gear.effect.nerve_hours", params: { n: nerve_hours * 60 } });
  for (const type of halve ?? []) {
    notes.push({ key: "gear.effect.halve", params: { type }, refs: { type: `boss.type.${type}` } });
  }
  for (const type of block ?? []) {
    notes.push({ key: "gear.effect.block", params: { type }, refs: { type: `boss.type.${type}` } });
  }
  return notes;
}

/** What a boss's signature attack does, in one paragraph. */
export function describeSignature(signature: Signature): Message {
  const { damage, hits, lose_turn, bounce, weaken, happy, steal, daze, bleed, minions } = signature;
  const n = percent(damage);
  const more: Message[] = [];
  if (lose_turn === 1) more.push({ key: "boss.rule.loseTurn" });
  else if (lose_turn) more.push({ key: "boss.rule.mayLoseTurn", params: { n: percent(lose_turn) } });
  if (bounce) more.push({ key: "boss.rule.bounce", params: { n: percent(BOUNCE) } });
  if (weaken) more.push({ key: "boss.rule.weaken", params: { n: percent(WEAKENED), turns: weaken } });
  if (happy) more.push({ key: "boss.rule.happy", params: { n: happy } });
  if (steal) {
    const { share, max, fight } = steal;
    more.push({ key: "boss.rule.steal", params: { n: percent(share), max, fight } });
  }
  if (daze) more.push({ key: "boss.rule.daze", params: { n: percent(DAZE_DAMAGE) } });
  if (minions) more.push({ key: "boss.rule.minions", params: { floors: minions } });
  if (bleed) return { key: "boss.rule.bleed", params: { n, turns: bleed }, more };
  return hits
    ? { key: "boss.rule.hits", params: { n, count: hits.count, chance: percent(hits.chance) }, more }
    : { key: "boss.rule.damage", params: { n }, more };
}
