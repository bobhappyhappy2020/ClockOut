/** What each training session takes: Coffee, and Happy until it runs out. */
export const TRAIN_COST = 20;
export const TRAIN_HAPPY = 3;

/** Coffee / Sanity needed to start a fight on this floor. */
export function fightCost(floor: number): number {
  return 8 + floor * 2;
}
