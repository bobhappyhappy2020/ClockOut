"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import type { ActionResult, FightReport } from "@/lib/types";

const MAX_TURN_MS = 420;
const MAX_PLAYBACK_MS = 5000;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Plays back the turns the server already resolved. Nothing is decided here. */
export function FightModal({
  fight,
  result,
  bossLabel,
  onClose,
}: {
  fight: FightReport;
  result: ActionResult;
  bossLabel: string;
  onClose: () => void;
}) {
  const { t, render } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const total = fight.turns.length;
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? total : 0));
  const done = shown >= total;
  const turn = shown > 0 ? fight.turns[shown - 1] : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (done) return;
    const delay = Math.min(MAX_TURN_MS, MAX_PLAYBACK_MS / total);
    const timer = window.setTimeout(() => setShown((n) => n + 1), delay);
    return () => window.clearTimeout(timer);
  }, [done, shown, total]);

  const playerHp = turn ? turn.playerHp : fight.playerHp;
  const bossHp = turn ? turn.bossHp : fight.bossHpMax;
  const finalPlayerHp = done && !fight.won ? 0 : playerHp;
  const sprite = `boss-${fight.floor}`;

  function hitOn(side: "player" | "boss") {
    if (!turn || turn.actor === side || done) return null;
    return (
      <span key={shown} className="hit" data-miss={turn.damage === null} aria-hidden="true">
        {turn.damage === null ? t("fight.miss") : `-${turn.damage}`}
      </span>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal modal-fight"
      aria-labelledby="fight-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget && done) event.currentTarget.close();
      }}
    >
      <div className="modal-body">
        <h2
          id="fight-title"
          className={`heading text-center text-xl ${done ? (fight.won ? "tone-mint" : "tone-pink") : "tone-yellow"}`}
        >
          {t(!done ? "fight.title" : fight.won ? "fight.won" : "fight.lost")}
        </h2>
        <div className="arena">
          <div
            className="fighter"
            data-acting={!done && turn?.actor === "player"}
            data-beaten={done && !fight.won}
            data-side="left"
          >
            <PixelIcon name="avatar" size={96} />
            {hitOn("player")}
          </div>
          <span className="heading tone-yellow" aria-hidden="true">
            VS
          </span>
          <div
            className="fighter"
            data-acting={!done && turn?.actor === "boss"}
            data-beaten={done && fight.won}
            data-side="right"
          >
            <PixelIcon name={hasSprite(sprite) ? sprite : "boss"} size={96} />
            {hitOn("boss")}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <PixelBar
            tone="mint"
            label={t("fight.you")}
            value={finalPlayerHp}
            max={fight.playerHpMax}
          />
          <PixelBar tone="pink" label={bossLabel} value={bossHp} max={fight.bossHpMax} />
        </div>
        {done ? (
          <>
            <p
              className="feedback mt-4"
              data-outcome={fight.won ? "success" : "caught"}
              role="status"
            >
              {render(result.message)}
            </p>
            <h3 className="label mt-4">{t("fight.report")}</h3>
            <ol className="fight-log" tabIndex={0} aria-label={t("fight.report")}>
              {fight.log.map((line, index) => (
                <li key={index}>{render(line)}</li>
              ))}
            </ol>
          </>
        ) : null}
        <button
          type="button"
          className={`key mt-5 key-wide ${done ? "key-yellow" : "key-slate"}`}
          onClick={() => (done ? dialogRef.current?.close() : setShown(total))}
        >
          {t(done ? "fight.close" : "fight.skip")}
        </button>
      </div>
    </dialog>
  );
}
