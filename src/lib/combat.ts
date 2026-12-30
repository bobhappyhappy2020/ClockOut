import { rollFloat, rollRange } from "@/lib/rng";
import type { Boss } from "@/lib/types";

export type Fighter = {
  name: string;
  hp: number;
  strength: number;
  defense: number;
  speed: number;
  dexterity: number;
};

export type FightOutcome = {
  won: boolean;
  playerHp: number;
  log: string[];
};

function hitChance(attackerDex: number, defenderSpd: number): number {
  const raw = 0.62 + (attackerDex - defenderSpd) * 0.015;
  return Math.min(0.92, Math.max(0.28, raw));
}

function damage(attackerStr: number, defenderDef: number): number {
  const spread = rollRange(-1, 3);
  return Math.max(1, attackerStr - Math.floor(defenderDef / 2) + spread);
}

export function resolveFight(player: Fighter, boss: Boss): FightOutcome {
  let playerHp = player.hp;
  let bossHp = boss.hp;
  const log: string[] = [
    `${player.name} clocks in against ${boss.name} (${boss.name_zh}).`,
  ];

  const playerActsFirst = player.speed > boss.speed || (player.speed === boss.speed && rollFloat() >= 0.5);
  const maxRounds = 24;

  for (let round = 1; round <= maxRounds && playerHp > 0 && bossHp > 0; round += 1) {
    const order: Array<"player" | "boss"> = playerActsFirst
      ? ["player", "boss"]
      : ["boss", "player"];

    for (const actor of order) {
      if (playerHp <= 0 || bossHp <= 0) break;

      if (actor === "player") {
        if (rollFloat() <= hitChance(player.dexterity, boss.speed)) {
          const dmg = damage(player.strength, boss.defense);
          bossHp -= dmg;
          log.push(`Turn ${round}: You hit for ${dmg}. ${boss.name} HP ${Math.max(0, bossHp)}.`);
        } else {
          log.push(`Turn ${round}: You whiff. Alt-Tab Reflex failed you.`);
        }
      } else if (rollFloat() <= hitChance(boss.dexterity, player.speed)) {
        const dmg = damage(boss.strength, player.defense);
        playerHp -= dmg;
        log.push(
          `Turn ${round}: ${boss.name} hits for ${dmg}. Mental Health ${Math.max(0, playerHp)}.`,
        );
      } else {
        log.push(`Turn ${round}: ${boss.name} misses. Thick Skin holds.`);
      }
    }
  }

  if (bossHp > 0 && playerHp > 0) {
    playerHp = 0;
    log.push("The meeting ran long. You blacked out from overtime.");
  }

  const won = bossHp <= 0 && playerHp > 0;
  if (won) {
    log.push(`Victory. ${boss.name} rage-quits the calendar invite.`);
  } else {
    log.push("Defeat. Mental Health hits zero. Burnout Ward is calling.");
  }

  return { won, playerHp: Math.max(0, playerHp), log };
}
