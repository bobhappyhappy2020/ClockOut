import type { Message, MessageKey } from "@/i18n/message";
import {
  BLEED_TURNS,
  BOUNCE,
  CRIT,
  LOW_FLOORS,
  MAX_BOUNCE,
  WEAKENED,
  percent,
} from "@/lib/fight-rules";
import type { Boss, FightTurn, GearEffects, Signature } from "@/lib/types";

const MAX_ROUNDS = 24;
/** A boss's normal hit always takes this share of maximum Mental Health. */
const MIN_BOSS_HIT = 0.03;

export type Fighter = {
  name: string;
  hp: number;
  hpMax: number;
  strength: number;
  defense: number;
  speed: number;
  dexterity: number;
  effects: GearEffects;
};

export type FightOutcome = {
  won: boolean;
  playerHp: number;
  happyLost: number;
  turns: FightTurn[];
  log: Message[];
};

function hitChance(attackerDex: number, defenderSpd: number): number {
  const raw = 0.62 + (attackerDex - defenderSpd) * 0.015;
  return Math.min(0.92, Math.max(0.28, raw));
}

/**
 * Decides the whole fight. Every entry in `turns` has one line in `log`, after
 * the opening line, so the replay can show them together. `roll` gives a number
 * from 0 up to but not including 1.
 */
export function resolveFight(player: Fighter, boss: Boss, roll: () => number): FightOutcome {
  const gear = player.effects;
  const { signature } = boss;
  const crit = (boss.floor <= LOW_FLOORS ? gear.crit_low : undefined) ?? gear.crit ?? 0;
  const playerHits = hitChance(player.dexterity, boss.speed);
  const bossHits = hitChance(boss.dexterity, player.speed) - (gear.dodge ?? 0);
  const share = (part: number) => Math.round(player.hpMax * part);
  /** From 1 less to 3 more than the attack leaves after defense. */
  const damage = (strength: number, defense: number) =>
    Math.max(1, strength - Math.floor(defense / 2) + Math.floor(roll() * 5) - 1);

  let playerHp = player.hp;
  let bossHp = boss.hp;
  let round = 1;
  let happyLost = 0;
  let stunned = false;
  /** Nobody loses two turns in a row. */
  let justStunned = false;
  let bounce = false;
  let weak = 0;
  let bossBleed = 0;
  let fooled = Boolean(gear.camo) && roll() < (gear.camo ?? 0);

  const params = { boss: boss.name };
  const refs = { boss: `boss.${boss.floor}.name`, quote: `boss.${boss.floor}.quote` };
  const turns: FightTurn[] = [];
  const log: Message[] = [{ key: "combat.start", params: { ...params, player: player.name }, refs }];

  function record(
    turn: Pick<FightTurn, "actor" | "target" | "damage" | "word" | "signature" | "heal">,
    key: MessageKey,
    more: Message[] = [],
  ) {
    playerHp = Math.max(0, playerHp);
    bossHp = Math.max(0, bossHp);
    turns.push({
      ...turn,
      playerHp,
      bossHp,
      playerStatus: {
        ...(stunned ? { stunned: 1 } : null),
        ...(bounce ? { bounce: 1 } : null),
        ...(weak ? { weak } : null),
      },
      bossStatus: bossBleed ? { bleed: bossBleed } : {},
    });
    const hp = turn.target === "boss" ? bossHp : playerHp;
    log.push({ key, params: { ...params, round, dmg: turn.damage ?? 0, hp }, refs, more });
  }

  function playerTurn() {
    if (stunned) {
      stunned = false;
      justStunned = true;
      record(
        { actor: "boss", target: "player", damage: null, word: "stunned" },
        "combat.playerStunned",
      );
      return;
    }
    justStunned = false;

    if (roll() > playerHits) {
      record({ actor: "player", target: "boss", damage: null }, "combat.playerMiss");
      return;
    }

    let dealt = damage(player.strength, boss.defense);
    let word: "jammed" | "crit" | undefined;
    if (gear.jam && roll() < gear.jam) {
      dealt = 1;
      word = "jammed";
    } else if (roll() < crit) {
      dealt = Math.round(dealt * CRIT);
      word = "crit";
    }
    dealt = Math.max(1, Math.round(dealt * (1 + (gear.splash ?? 0))));
    bossHp -= dealt;

    const heal = Math.max(0, Math.min(player.hpMax - playerHp, share(gear.heal ?? 0)));
    playerHp += heal;
    if (gear.bleed) bossBleed = BLEED_TURNS;
    const bounces = bounce && bossHp > 0;
    bounce = false;
    record(
      { actor: "player", target: "boss", damage: dealt, word, heal: heal || undefined },
      word === "crit" ? "combat.playerCrit" : word ? "combat.playerJam" : "combat.playerHit",
      heal ? [{ key: "combat.heal", params: { n: heal } }] : [],
    );

    if (bounces) {
      const back = Math.min(Math.round(dealt * BOUNCE), share(MAX_BOUNCE));
      playerHp -= back;
      record({ actor: "boss", target: "player", damage: back, word: "bounced" }, "combat.bounce");
    }
  }

  function signatureAttack(signature: Signature) {
    const attack = { actor: "boss", target: "player", signature: true } as const;
    if (signature.type && gear.block?.includes(signature.type)) {
      record({ ...attack, damage: null, word: "blocked" }, "combat.signatureBlocked");
      return;
    }

    const more: Message[] = [];
    let dealt = share(signature.damage);
    if (signature.hits) {
      const { count, chance } = signature.hits;
      const landed = Array.from({ length: count }, roll).filter((rolled) => rolled < chance).length;
      dealt *= landed;
      more.push({ key: "combat.slides", params: { n: landed, count } });
    }
    if (signature.happy && !happyLost) {
      happyLost = signature.happy;
      more.push({ key: "combat.happy", params: { n: happyLost } });
    }
    playerHp -= dealt;

    const loses =
      signature.lose_turn === 1 || (signature.lose_turn ? roll() < signature.lose_turn : false);
    if (playerHp > 0) {
      if (loses && !justStunned) {
        stunned = true;
        more.push({ key: "combat.loseTurn" });
      }
      if (signature.bounce) {
        bounce = true;
        more.push({ key: "combat.willBounce" });
      }
      if (signature.weaken) {
        weak = signature.weaken;
        more.push({ key: "combat.weaken", params: { n: percent(WEAKENED), turns: weak } });
      }
    }
    record(
      { ...attack, damage: dealt || null, word: signature.hits && dealt ? "slides" : undefined },
      "combat.signature",
      more,
    );
  }

  function bossTurn() {
    if (bossBleed && gear.bleed) {
      const dealt = Math.round(boss.hp * gear.bleed);
      bossBleed -= 1;
      bossHp -= dealt;
      record({ actor: "player", target: "boss", damage: dealt, word: "bleed" }, "combat.bossBleed");
      if (bossHp <= 0) return;
    }
    const defense = player.defense * (weak ? 1 - WEAKENED : 1);
    if (weak) weak -= 1;

    if (fooled) {
      fooled = false;
      record({ actor: "player", target: "boss", damage: null, word: "fooled" }, "combat.bossFooled");
      return;
    }
    if (signature && roll() < signature.chance) {
      signatureAttack(signature);
      return;
    }
    if (roll() > bossHits) {
      record({ actor: "boss", target: "player", damage: null }, "combat.bossMiss");
      return;
    }
    const dealt = Math.max(
      Math.ceil(player.hpMax * MIN_BOSS_HIT),
      damage(boss.strength, defense),
    );
    playerHp -= dealt;
    record({ actor: "boss", target: "player", damage: dealt }, "combat.bossHit");
  }

  const playerFirst =
    player.speed > boss.speed || (player.speed === boss.speed && roll() >= 0.5);
  const order = playerFirst ? [playerTurn, bossTurn] : [bossTurn, playerTurn];

  for (; round <= MAX_ROUNDS && playerHp > 0 && bossHp > 0; round += 1) {
    for (const turn of order) {
      if (playerHp > 0 && bossHp > 0) turn();
    }
  }

  if (bossHp > 0 && playerHp > 0) {
    playerHp = 0;
    log.push({ key: "combat.timeout" });
  }

  const won = bossHp <= 0;
  log.push(won ? { key: "combat.win", params, refs } : { key: "combat.lose" });
  return { won, playerHp, happyLost, turns, log };
}
