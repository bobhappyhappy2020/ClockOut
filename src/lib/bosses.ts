import { oneLanguage } from "@/i18n/message";
import type { Boss, Profile } from "@/lib/types";

const MINUTE = 60 * 1000;

export function isCleared(profile: Profile, boss: Boss): boolean {
  if (boss.floor < profile.floor_unlocked) return true;
  // The top floor has no next floor to unlock; its title is the trophy.
  return oneLanguage("en", boss.job_title) === oneLanguage("en", profile.job_title);
}

/** What the next win on this boss pays. Only the first one pays in full. */
export function bossReward(profile: Profile, boss: Boss): { cash: number; xp: number } {
  return isCleared(profile, boss)
    ? { cash: boss.repeat_cash_reward, xp: boss.repeat_xp_reward }
    : { cash: boss.cash_reward, xp: boss.xp_reward };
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
