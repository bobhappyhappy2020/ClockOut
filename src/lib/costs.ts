export const TRAIN_COST = 5;

/** Coffee / Sanity needed to start a fight on this floor. */
export function fightCost(floor: number): number {
  return 8 + floor * 2;
}
