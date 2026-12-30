import { rollFloat, rollRange } from "@/lib/rng";
import type { Message } from "@/i18n/message";
import type { Boss, FightTurn } from "@/lib/types";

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
  turns: FightTurn[];
  log: Message[];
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
  const named = {
    params: { boss: boss.name },
    refs: { boss: `boss.${boss.floor}.name` },
  };
  const turns: FightTurn[] = [];
  const log: Message[] = [
    { key: "combat.start", params: { ...named.params, player: player.name }, refs: named.refs },
  ];

  const record = (actor: FightTurn["actor"], damage: number | null) =>
    turns.push({
      actor,
      damage,
      playerHp: Math.max(0, playerHp),
      bossHp: Math.max(0, bossHp),
    });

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
          log.push({
            key: "combat.playerHit",
            params: { ...named.params, round, dmg, hp: Math.max(0, bossHp) },
            refs: named.refs,
          });
          record(actor, dmg);
        } else {
          log.push({ key: "combat.playerMiss", params: { round } });
          record(actor, null);
        }
      } else if (rollFloat() <= hitChance(boss.dexterity, player.speed)) {
        const dmg = damage(boss.strength, player.defense);
        playerHp -= dmg;
        log.push({
          key: "combat.bossHit",
          params: { ...named.params, round, dmg, hp: Math.max(0, playerHp) },
          refs: named.refs,
        });
        record(actor, dmg);
      } else {
        log.push({
          key: "combat.bossMiss",
          params: { ...named.params, round },
          refs: named.refs,
        });
        record(actor, null);
      }
    }
  }

  if (bossHp > 0 && playerHp > 0) {
    playerHp = 0;
    log.push({ key: "combat.timeout" });
  }

  const won = bossHp <= 0 && playerHp > 0;
  if (won) {
    log.push({ key: "combat.win", ...named });
  } else {
    log.push({ key: "combat.lose" });
  }

  return { won, playerHp: Math.max(0, playerHp), turns, log };
}
