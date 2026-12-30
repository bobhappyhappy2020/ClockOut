import type { Boss, Profile } from "@/lib/types";

const MINUTE = 60 * 1000;

const STARTING_STATS = 40;

/** Every point trained so far, across the four stats. */
export function trainedPoints({ strength, defense, speed, dexterity }: Profile): number {
  return strength + defense + speed + dexterity - STARTING_STATS;
}

export function hasBeaten(profile: Profile, floor: number): boolean {
  return (profile.boss_wins[floor] ?? 0) > 0;
}

export function recordWin(profile: Profile, floor: number): void {
  profile.boss_wins = { ...profile.boss_wins, [floor]: (profile.boss_wins[floor] ?? 0) + 1 };
}

/** What the next win on this boss pays. Only the first one pays in full. */
export function bossReward(profile: Profile, boss: Boss): { cash: number; xp: number } {
  return hasBeaten(profile, boss.floor)
    ? { cash: boss.repeat_cash_reward, xp: boss.repeat_xp_reward }
    : { cash: boss.cash_reward, xp: boss.xp_reward };
}

/**
 * Whether beating this boss gives a better title. Not for someone who beat the
 * CEO while he was on Floor 5: they already have his.
 */
export function isPromotion(profile: Profile, boss: Boss, bosses: Boss[]): boolean {
  const giver = bosses.find(({ job_title }) => job_title === profile.job_title);
  return boss.floor > (giver?.floor ?? 0);
}

/** The highest floor there is. */
export function topFloor(bosses: Boss[]): number {
  return Math.max(...bosses.map(({ floor }) => floor));
}

/** Time until this boss can be fought again, or 0. */
export function bossWaitMs(profile: Profile, floor: number, now: number): number {
  const ready = Date.parse(profile.boss_ready_at[floor] ?? "");
  return ready > now ? ready - now : 0;
}

/** Sends the boss away after a fight, won or lost. */
export function startBossWait(profile: Profile, boss: Boss, now: number): void {
  profile.boss_ready_at = {
    ...profile.boss_ready_at,
    [boss.floor]: new Date(now + boss.wait_minutes * MINUTE).toISOString(),
  };
}
