import type { FightReport, FightTurn } from "@/lib/types";

/**
 * Timing and contents of the fight replay. The server has already decided and
 * saved the fight; this only works out what to draw at each step.
 *
 * Step 0 is the face-off, steps 1 to `turns.length` land one turn each, and the
 * step after that is the result.
 */

const OPENING_MS = 500;
const TURN_MS = 650;
const ALL_TURNS_MS = 5000;
/** The last blow stays up long enough to read, even when it is the only one. */
const LAST_TURN_MS = 1200;
/** How long a number floats. Matches the `hit-float` animation in globals.css. */
export const HIT_MS = 800;

export type ReplayHit = {
  /** Position in `turns`, so every number keeps one element while it floats. */
  index: number;
  target: FightTurn["actor"];
  /** null when the attack missed. */
  damage: number | null;
  latest: boolean;
};

export type ReplayFrame = {
  done: boolean;
  acting: FightTurn["actor"] | null;
  beaten: FightTurn["actor"] | null;
  hits: ReplayHit[];
  playerHp: number;
  bossHp: number;
};

function turnMs(total: number): number {
  return Math.min(TURN_MS, ALL_TURNS_MS / Math.max(1, total));
}

/** How long a step stays on screen before the next one. */
export function stepMs(step: number, total: number): number {
  if (step >= total) return LAST_TURN_MS;
  return step === 0 ? OPENING_MS : turnMs(total);
}

export function replayFrame(fight: FightReport, step: number): ReplayFrame {
  const { turns } = fight;
  const total = turns.length;
  const done = step > total;
  const shown = Math.min(step, total);
  const turn = shown > 0 ? turns[shown - 1] : null;
  const loser = fight.won ? "boss" : "player";
  const floating = Math.ceil(HIT_MS / turnMs(total));

  return {
    done,
    acting: done || !turn ? null : turn.actor,
    beaten: step >= total ? loser : null,
    hits: done
      ? []
      : turns.slice(0, shown).flatMap((past, index) =>
          index < shown - floating
            ? []
            : {
                index,
                target: past.actor === "player" ? ("boss" as const) : ("player" as const),
                damage: past.damage,
                latest: index === shown - 1,
              },
        ),
    // A fight that runs out of rounds is lost without a last blow.
    playerHp: done && !fight.won ? 0 : turn ? turn.playerHp : fight.playerHp,
    bossHp: turn ? turn.bossHp : fight.bossHpMax,
  };
}
