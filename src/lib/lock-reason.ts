import type { MessageKey } from "@/i18n/message";
import type { GameSnapshot } from "@/lib/types";

/** Why jobs, training and fights are all unavailable, or null when they are not. */
export function lockReason(game: GameSnapshot): MessageKey | null {
  if (!game.serviceRoleReady) return "reason.serviceRole";
  if (game.hospitalActive) return "reason.hospital";
  if (game.jailActive) return "reason.jail";
  return null;
}
