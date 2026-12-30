"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon, hasSprite, type SpriteName } from "@/components/pixel-icons";
import { type ReplayFrame, replayFrame, stepMs } from "@/lib/fight-replay";
import type { ActionResult, FightReport, FightTurn } from "@/lib/types";

/** Ignores a second tap on Skip, which would otherwise close the result unread. */
const CLOSE_GUARD_MS = 500;

/** The latest fight, so its rounds can be read again from the boss card. */
export const LastFightContext = createContext<{ floor: number | null; open: () => void }>({
  floor: null,
  open: () => {},
});

export function LastFightButton({ floor }: { floor: number }) {
  const { t } = useLanguage();
  const last = useContext(LastFightContext);
  if (last.floor !== floor) return null;
  return (
    <button
      type="button"
      className="key key-slate key-wide mt-2"
      aria-haspopup="dialog"
      onClick={last.open}
    >
      {t("fight.reread")}
    </button>
  );
}

function Fighter({
  side,
  sprite,
  frame,
}: {
  side: FightTurn["actor"];
  sprite: SpriteName;
  frame: ReplayFrame;
}) {
  const { t } = useLanguage();
  const hits = frame.hits.filter((hit) => hit.target === side);
  const struck = hits.find((hit) => hit.latest && hit.damage !== null);
  return (
    <div
      className="fighter"
      data-side={side}
      data-acting={frame.acting === side}
      data-beaten={frame.beaten === side}
    >
      <div className="fighter-body">
        <div key={struck?.index} data-struck={Boolean(struck)}>
          <PixelIcon name={sprite} size={96} />
        </div>
      </div>
      {hits.map((hit) => (
        <span
          key={hit.index}
          className="hit"
          data-miss={hit.damage === null}
          data-latest={hit.latest}
          data-lane={(hit.index >> 1) % 3}
          aria-hidden="true"
        >
          {hit.damage === null ? t("fight.miss") : `-${hit.damage}`}
        </span>
      ))}
    </div>
  );
}

/** Plays back the turns the server already resolved. Nothing is decided here. */
export function FightModal({
  fight,
  result,
  bossLabel,
  review = false,
  onClose,
}: {
  fight: FightReport;
  result: ActionResult;
  bossLabel: string;
  /** Opens on the result instead of playing the fight. */
  review?: boolean;
  onClose: () => void;
}) {
  const { t, render } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const doneAt = useRef(0);
  const readFromTop = useRef(review);
  const total = fight.turns.length;
  const [step, setStep] = useState(review ? total + 1 : 0);
  const frame = replayFrame(fight, step);
  const { done } = frame;
  const sprite = `boss-${fight.floor}`;
  // The first line introduces the fight and each turn adds one more.
  const lines = done ? fight.log : fight.log.slice(0, step + 1);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Not the Skip button: the Enter that started the fight would press it too.
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (done) {
      doneAt.current = performance.now();
      return;
    }
    const timer = window.setTimeout(() => setStep((n) => n + 1), stepMs(step, total));
    return () => window.clearTimeout(timer);
  }, [done, step, total]);

  useEffect(() => {
    if (readFromTop.current) readFromTop.current = false;
    else logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [step]);

  function skip() {
    setStep(total + 1);
  }

  function close() {
    if (performance.now() - doneAt.current > CLOSE_GUARD_MS) dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal modal-fight"
      aria-labelledby="fight-title"
      onClose={onClose}
      onCancel={(event) => {
        if (done) return;
        event.preventDefault();
        skip();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && done) close();
      }}
    >
      <div className="modal-body">
        <h2
          id="fight-title"
          ref={titleRef}
          tabIndex={-1}
          className={`heading text-center text-xl ${done ? (fight.won ? "tone-mint" : "tone-pink") : "tone-yellow"}`}
        >
          {t(!done ? "fight.title" : fight.won ? "fight.won" : "fight.lost")}
        </h2>
        <div className="arena">
          <Fighter side="player" sprite="avatar" frame={frame} />
          <span className="heading tone-yellow" aria-hidden="true">
            {frame.acting === "player" ? ">>" : frame.acting === "boss" ? "<<" : "VS"}
          </span>
          <Fighter side="boss" sprite={hasSprite(sprite) ? sprite : "boss"} frame={frame} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <PixelBar
            tone="mint"
            label={t("fight.you")}
            value={frame.playerHp}
            max={fight.playerHpMax}
          />
          <PixelBar tone="pink" label={bossLabel} value={frame.bossHp} max={fight.bossHpMax} />
        </div>
        <div className="fight-result" role="status">
          {done ? (
            <p className="feedback" data-outcome={fight.won ? "success" : "caught"}>
              {render(result.message)}
            </p>
          ) : frame.acting ? (
            <p className="heading text-center" data-actor={frame.acting} aria-hidden="true">
              {frame.acting === "player"
                ? t("fight.youAttack")
                : t("fight.bossAttacks", { boss: bossLabel })}
            </p>
          ) : null}
        </div>
        <h3 className="label">{t("fight.report")}</h3>
        <ol ref={logRef} className="fight-log" tabIndex={0} aria-label={t("fight.report")}>
          {lines.map((line, index) => {
            const turn = fight.turns[index - 1];
            return (
              <li key={index} data-actor={turn?.actor}>
                <span>{render(line)}</span>
                {turn ? (
                  <b aria-hidden="true" data-miss={turn.damage === null}>
                    {turn.damage === null ? t("fight.miss") : `-${turn.damage}`}
                  </b>
                ) : null}
              </li>
            );
          })}
        </ol>
        <div className="fight-keys">
          {done ? (
            <button type="button" className="key key-slate" onClick={() => setStep(0)}>
              {t("fight.again")}
            </button>
          ) : null}
          <button
            type="button"
            className={`key ${done ? "key-yellow" : "key-slate"}`}
            onClick={done ? close : skip}
          >
            {t(done ? "fight.close" : "fight.skip")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
