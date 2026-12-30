import type { FightReport, FightStatus, FightTurn, FightWord, FighterSide } from "@/lib/types";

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
/** A signature stays up long enough to read its quote, unless there are many. */
const SIGNATURE_MS = 1200;
const ALL_SIGNATURES_MS = 2400;
/** The last blow stays up long enough to read, even when it is the only one. */
const LAST_TURN_MS = 1200;
const WHOLE_FIGHT_MS = 8000;
/** How long a number floats. Matches the `hit-float` animation in globals.css. */
export const HIT_MS = 800;

/** These happen to a fighter who is standing still, so nobody lunges. */
const PASSIVE: ReadonlySet<FightWord | undefined> = new Set<FightWord>([
  "bleed",
  "bounced",
  "stunned",
  "fooled",
  "reflected",
  "revived",
]);

export type ReplayHit = Pick<FightTurn, "target" | "damage" | "word" | "heal"> & {
  /** Position in `turns`, so every number keeps one element while it floats. */
  index: number;
  latest: boolean;
};

export type ReplayFrame = {
  done: boolean;
  acting: FighterSide | null;
  /** The floor of the boss whose signature attack this step is, or null. */
  signature: number | null;
  beaten: FighterSide | null;
  hits: ReplayHit[];
  playerHp: number;
  bossHp: number;
  playerStatus: FightStatus;
  bossStatus: FightStatus;
};

/** How long each step stays on screen before the next one. The result has none. */
export function stepTimes({ turns }: FightReport): number[] {
  const signatures = turns.filter((turn) => turn.signature).length;
  const signatureMs = Math.min(SIGNATURE_MS, ALL_SIGNATURES_MS / Math.max(1, signatures));
  const left = WHOLE_FIGHT_MS - OPENING_MS - LAST_TURN_MS - signatures * signatureMs;
  const turnMs = Math.min(
    TURN_MS,
    Math.min(ALL_TURNS_MS, left) / Math.max(1, turns.length - signatures),
  );
  const times = [OPENING_MS, ...turns.map((turn) => (turn.signature ? signatureMs : turnMs))];
  times[turns.length] = LAST_TURN_MS;
  return times;
}

/** The turns whose number is still floating at this step. */
function floating(times: number[], shown: number): number {
  let first = shown;
  for (let age = 0; first > 1 && age + times[first - 1] < HIT_MS; first -= 1) {
    age += times[first - 1];
  }
  return first - 1;
}

export function replayFrame(fight: FightReport, step: number): ReplayFrame {
  const { turns } = fight;
  const total = turns.length;
  const done = step > total;
  const shown = Math.min(step, total);
  const turn = shown > 0 ? turns[shown - 1] : null;
  const first = done || !turn ? shown : floating(stepTimes(fight), shown);

  return {
    done,
    acting: done || !turn || PASSIVE.has(turn.word) ? null : turn.actor,
    signature: (!done && turn?.signature) || null,
    beaten: step >= total ? (fight.won ? "boss" : "player") : null,
    hits: turns.slice(first, done ? first : shown).map(({ target, damage, word, heal }, offset) => ({
      index: first + offset,
      target,
      damage,
      word,
      heal,
      latest: first + offset === shown - 1,
    })),
    // A fight that runs out of rounds is lost without a last blow.
    playerHp: done && !fight.won ? 0 : turn ? turn.playerHp : fight.playerHp,
    bossHp: turn ? turn.bossHp : fight.bossHpMax,
    playerStatus: (!done && turn?.playerStatus) || {},
    bossStatus: (!done && turn?.bossStatus) || {},
  };
}
