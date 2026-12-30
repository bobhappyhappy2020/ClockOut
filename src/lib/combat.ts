import type { Message, MessageKey } from "@/i18n/message";
import {
  BLEED_TURNS,
  BOUNCE,
  CRIT,
  DAZE_CHANCE,
  DAZE_DAMAGE,
  HALVED,
  LOW_FLOORS,
  MAX_BOUNCE,
  WEAKENED,
  percent,
} from "@/lib/fight-rules";
import { namedItem } from "@/lib/items";
import type { Boss, FightTurn, GearEffects, Item, Signature } from "@/lib/types";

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
  cash: number;
  effects: GearEffects;
  /** Goes with the first hit, which then does this many times the damage. */
  throws?: { item: Item; times: number };
};

export type FightOutcome = {
  won: boolean;
  playerHp: number;
  happyLost: number;
  /** What the boss took and kept. Nothing after a win. */
  cashLost: number;
  /** The player was at 0 and came back. */
  revived: boolean;
  /** `throws` was used up. */
  thrown: boolean;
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
 * from 0 up to but not including 1. `bosses` is only needed for one with minions.
 */
export function resolveFight(
  player: Fighter,
  boss: Boss,
  roll: () => number,
  bosses: Boss[] = [],
): FightOutcome {
  const gear = player.effects;
  const crit = (boss.floor <= LOW_FLOORS ? gear.crit_low : undefined) ?? gear.crit ?? 0;
  const playerHits = hitChance(player.dexterity, boss.speed);
  const bossHits = hitChance(boss.dexterity, player.speed) - (gear.dodge ?? 0);
  const bossDefense =
    boss.defense * (gear.true_damage?.includes(boss.floor) ? 0 : 1 - (gear.pierce ?? 0));
  const share = (part: number) => Math.round(player.hpMax * part);
  /** From 1 less to 3 more than the attack leaves after defense. */
  const damage = (strength: number, defense: number) =>
    Math.max(1, strength - Math.floor(defense / 2) + Math.floor(roll() * 5) - 1);

  let playerHp = player.hp;
  let bossHp = boss.hp;
  let round = 1;
  let happyLost = 0;
  let cashTaken = 0;
  let revived = false;
  let thrown = false;
  let stunned = false;
  let bossStunned = false;
  /** Nobody loses two turns in a row. */
  let justStunned = false;
  let bossJustStunned = false;
  let bounce = false;
  let dazed = false;
  let weak = 0;
  let bleed = 0;
  let bleedDamage = 0;
  let bossBleed = 0;
  let fooled = Boolean(gear.camo) && roll() < (gear.camo ?? 0);

  const params = { boss: boss.name };
  const refsTo = ({ floor }: Boss) => ({ boss: `boss.${floor}.name`, quote: `boss.${floor}.quote` });
  const refs = refsTo(boss);
  const turns: FightTurn[] = [];
  const log: Message[] = [{ key: "combat.start", params: { ...params, player: player.name }, refs }];

  function record(
    turn: Pick<FightTurn, "actor" | "target" | "damage" | "word" | "signature" | "heal">,
    key: MessageKey,
    more: Message[] = [],
    by: Boss = boss,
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
        ...(dazed ? { dazed: 1 } : null),
        ...(weak ? { weak } : null),
        ...(bleed ? { bleed } : null),
      },
      bossStatus: {
        ...(bossStunned ? { stunned: 1 } : null),
        ...(bossBleed ? { bleed: bossBleed } : null),
      },
    });
    const hp = turn.target === "boss" ? bossHp : playerHp;
    log.push({
      key,
      params: { boss: by.name, round, dmg: turn.damage ?? 0, hp },
      refs: refsTo(by),
      more,
    });
  }

  /** Call after anything that can bring the player to 0. */
  function mayRevive() {
    if (playerHp > 0 || revived || !gear.revive) return;
    revived = true;
    bleed = 0;
    playerHp = share(gear.revive);
    record(
      { actor: "player", target: "player", damage: null, word: "revived", heal: playerHp },
      "combat.revived",
    );
  }

  function playerTurn() {
    if (bleed) {
      bleed -= 1;
      playerHp -= bleedDamage;
      record(
        { actor: "boss", target: "player", damage: bleedDamage, word: "bleed" },
        "combat.playerBleed",
      );
      mayRevive();
      if (playerHp <= 0) return;
    }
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

    let half = false;
    if (dazed) {
      dazed = false;
      const rolled = roll();
      if (rolled < DAZE_CHANCE) {
        record(
          { actor: "boss", target: "player", damage: null, word: "stunned" },
          "combat.playerDazed",
        );
        return;
      }
      half = rolled < DAZE_CHANCE * 2;
    }

    if (roll() > playerHits) {
      record({ actor: "player", target: "boss", damage: null }, "combat.playerMiss");
      return;
    }

    let dealt = damage(player.strength, bossDefense);
    let word: "jammed" | "crit" | "thrown" | undefined;
    if (gear.jam && roll() < gear.jam) {
      dealt = 1;
      word = "jammed";
    } else if (player.throws && !thrown) {
      thrown = true;
      dealt *= player.throws.times;
      word = "thrown";
    } else if (roll() < crit) {
      dealt = Math.round(dealt * CRIT);
      word = "crit";
    }
    dealt = Math.max(1, Math.round(dealt * (half ? DAZE_DAMAGE : 1) * (1 + (gear.splash ?? 0))));
    bossHp -= dealt;

    const heal = Math.max(0, Math.min(player.hpMax - playerHp, share(gear.heal ?? 0)));
    playerHp += heal;
    if (gear.bleed) bossBleed = BLEED_TURNS;
    if (gear.stun && !bossJustStunned && roll() < gear.stun) bossStunned = bossHp > 0;
    const bounces = bounce && bossHp > 0;
    bounce = false;
    const more: Message[] = [];
    if (word === "thrown" && player.throws) {
      more.push({ key: "combat.threw", ...namedItem(player.throws.item) });
    }
    if (half) more.push({ key: "combat.half" });
    if (heal) more.push({ key: "combat.heal", params: { n: heal } });
    if (bossStunned) more.push({ key: "combat.bossWillLoseTurn", params, refs });
    record(
      {
        actor: "player",
        target: "boss",
        damage: dealt,
        word: word ?? (half ? "half" : undefined),
        heal: heal || undefined,
      },
      word === "crit"
        ? "combat.playerCrit"
        : word === "jammed"
          ? "combat.playerJam"
          : "combat.playerHit",
      more,
    );

    if (bounces) {
      const back = Math.min(Math.round(dealt * BOUNCE), share(MAX_BOUNCE));
      playerHp -= back;
      record({ actor: "boss", target: "player", damage: back, word: "bounced" }, "combat.bounce");
      mayRevive();
    }
  }

  /** One signature attack, by this boss or by one of its minions. */
  function signatureAttack(by: Boss, signature: Signature) {
    const attack = { actor: "boss", target: "player", signature: by.floor } as const;
    const more: Message[] = [];
    if (by !== boss) {
      more.push({ key: "combat.joined", params: { boss: by.name }, refs: refsTo(by) });
    }
    if (signature.type && gear.block?.includes(signature.type)) {
      record({ ...attack, damage: null, word: "blocked" }, "combat.signatureBlocked", more, by);
      return;
    }

    const halved = Boolean(signature.type && gear.halve?.includes(signature.type));
    let landed = 1;
    if (signature.hits) {
      const { count, chance } = signature.hits;
      landed = Array.from({ length: count }, roll).filter((rolled) => rolled < chance).length;
      more.push({ key: "combat.slides", params: { n: landed, count } });
    }
    if (signature.happy && !happyLost) {
      happyLost = signature.happy;
      more.push({ key: "combat.happy", params: { n: happyLost } });
    }
    if (signature.steal) {
      const { share: part, max, fight } = signature.steal;
      const before = cashTaken;
      const taken = before + Math.min(max, Math.round(player.cash * part));
      cashTaken = Math.min(player.cash, taken, fight);
      if (cashTaken > before) more.push({ key: "combat.steal", params: { n: cashTaken - before } });
    }
    const strength = signature.damage * (halved ? HALVED : 1);
    const each = share(strength);
    const dealt = signature.bleed ? 0 : each * landed;
    if (halved && (dealt || signature.bleed)) more.push({ key: "combat.halved" });
    playerHp -= dealt;

    const loses =
      signature.lose_turn === 1 || (signature.lose_turn ? roll() < signature.lose_turn : false);
    if (playerHp > 0 || (gear.revive && !revived)) {
      if (loses && !justStunned) {
        stunned = true;
        more.push({ key: "combat.loseTurn" });
      }
      if (signature.bounce) {
        bounce = true;
        more.push({ key: "combat.willBounce" });
      }
      if (signature.daze) {
        dazed = true;
        more.push({ key: "combat.willDaze" });
      }
      if (signature.weaken) {
        weak = signature.weaken;
        more.push({ key: "combat.weaken", params: { n: percent(WEAKENED), turns: weak } });
      }
      if (signature.bleed) {
        bleed = signature.bleed;
        bleedDamage = each;
        more.push({ key: "combat.willBleed", params: { n: percent(strength), turns: bleed } });
      }
    }
    const word = signature.hits ? "slides" : halved ? "half" : undefined;
    record(
      { ...attack, damage: dealt || null, word: dealt ? word : undefined },
      dealt ? "combat.signature" : "combat.signatureOnly",
      more,
      by,
    );

    if (gear.reflect && signature.type === "after-hours" && landed) {
      const back = Math.round(boss.hp * signature.damage * gear.reflect) * landed;
      bossHp -= back;
      record({ actor: "player", target: "boss", damage: back, word: "reflected" }, "combat.reflected");
    }
  }

  /** Returns true when the boss still gets its normal hit. */
  function bossSignature(signature: Signature): boolean {
    signatureAttack(boss, signature);
    if (signature.minions && bossHp > 0) {
      const floor = 1 + Math.floor(roll() * signature.minions);
      const minion = bosses.find((other) => other.floor === floor);
      if (minion?.signature && (playerHp > 0 || (gear.revive && !revived))) {
        signatureAttack(minion, minion.signature);
      }
    }
    mayRevive();
    return Boolean(signature.minions) && playerHp > 0 && bossHp > 0;
  }

  function bossTurn() {
    if (bossBleed && gear.bleed) {
      const dealt = Math.round(boss.hp * gear.bleed);
      bossBleed -= 1;
      bossHp -= dealt;
      record({ actor: "player", target: "boss", damage: dealt, word: "bleed" }, "combat.bossBleed");
      if (bossHp <= 0) return;
    }
    if (bossStunned) {
      bossStunned = false;
      bossJustStunned = true;
      record({ actor: "player", target: "boss", damage: null, word: "stunned" }, "combat.bossStunned");
      return;
    }
    bossJustStunned = false;
    const guard = player.defense * (weak ? 1 - WEAKENED : 1);
    if (weak) weak -= 1;

    if (fooled) {
      fooled = false;
      record({ actor: "player", target: "boss", damage: null, word: "fooled" }, "combat.bossFooled");
      return;
    }
    if (boss.signature && roll() < boss.signature.chance && !bossSignature(boss.signature)) return;

    if (roll() > bossHits) {
      record({ actor: "boss", target: "player", damage: null }, "combat.bossMiss");
      return;
    }
    let dealt = damage(boss.strength, guard);
    const critical = Boolean(boss.crit) && !gear.no_crit && roll() < boss.crit;
    if (critical) dealt = Math.round(dealt * CRIT);
    dealt = Math.max(
      Math.ceil(player.hpMax * MIN_BOSS_HIT),
      Math.round(dealt * (1 - (gear.soften ?? 0))),
    );
    playerHp -= dealt;
    record(
      { actor: "boss", target: "player", damage: dealt, word: critical ? "crit" : undefined },
      critical ? "combat.bossCrit" : "combat.bossHit",
    );
    mayRevive();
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

  const won = bossHp <= 0 && playerHp > 0;
  log.push(won ? { key: "combat.win", params, refs } : { key: "combat.lose" });
  return { won, playerHp, happyLost, cashLost: won ? 0 : cashTaken, revived, thrown, turns, log };
}
