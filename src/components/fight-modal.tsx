"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon, hasSprite, type SpriteName } from "@/components/pixel-icons";
import { type ReplayFrame, replayFrame, stepTimes } from "@/lib/fight-replay";
import type { MessageKey } from "@/i18n/message";
import { formatNumber } from "@/i18n/number";
import type { ActionResult, FightReport, FightStatus, FighterSide } from "@/lib/types";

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
  side: FighterSide;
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
          {hit.word ? <small>{t(`fight.word.${hit.word}`)}</small> : null}
          {hit.damage !== null ? `-${formatNumber(hit.damage)}` : hit.word ? null : t("fight.miss")}
        </span>
      ))}
      {frame.hits.map((hit) =>
        hit.heal && side === "player" ? (
          <span key={`heal-${hit.index}`} className="hit hit-heal" aria-hidden="true">
            +{formatNumber(hit.heal)}
          </span>
        ) : null,
      )}
    </div>
  );
}

/** What is still active on one fighter. The row keeps its height when empty. */
function StatusIcons({ status }: { status: FightStatus }) {
  const { t } = useLanguage();
  return (
    <ul className="chips fight-status">
      {(Object.keys(status) as Array<keyof FightStatus>).map((name) => (
        <li key={name} className="chip" title={t(`fight.status.${name}`, { n: status[name] ?? 0 })}>
          <PixelIcon name={`status-${name}`} size={18} />
          {name === "weak" || name === "bleed" ? status[name] : null}
          <span className="sr-only">{t(`fight.status.${name}`, { n: status[name] ?? 0 })}</span>
        </li>
      ))}
    </ul>
  );
}

const LOOT_KEYS: ReadonlySet<MessageKey> = new Set<MessageKey>([
  "log.drop.new",
  "log.drop.spare",
  "log.gear.replaced",
  "log.loot.item",
  "log.loot.cash",
  "log.box.item",
  "log.box.happy",
]);

/** The memo of the fight, with everything it brought on its own line. */
function FightResult({ result }: { result: ActionResult }) {
  const { render } = useLanguage();
  const { more = [], ...message } = result.message;
  return (
    <div className="feedback" data-outcome={result.success ? "success" : "caught"}>
      <p>{render({ ...message, more: more.filter(({ key }) => !LOOT_KEYS.has(key)) })}</p>
      {more
        .filter(({ key }) => LOOT_KEYS.has(key))
        .map((line, index) => {
          const { item, box, loot } = line.refs ?? {};
          const named = [item, box, loot].find((ref) => ref?.startsWith("item."));
          const slug = named?.split(".")[1] ?? "cash";
          return (
            <p key={index} className="tone-yellow mt-1 flex items-center gap-2 font-semibold">
              <PixelIcon name={hasSprite(slug) ? slug : "shop"} size={24} />
              {render(line)}
            </p>
          );
        })}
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
  const times = useMemo(() => stepTimes(fight), [fight]);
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
    const timer = window.setTimeout(() => setStep((n) => n + 1), times[step]);
    return () => window.clearTimeout(timer);
  }, [done, step, times]);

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
        <div className="fight-bars">
          <PixelBar
            tone="mint"
            label={t("fight.you")}
            value={frame.playerHp}
            max={fight.playerHpMax}
          />
          <PixelBar
            tone="pink"
            label={bossLabel}
            shortLabel={t("fight.boss")}
            value={frame.bossHp}
            max={fight.bossHpMax}
          />
          <StatusIcons status={frame.playerStatus} />
          <StatusIcons status={frame.bossStatus} />
        </div>
        <div className="fight-result" role="status">
          {done ? (
            <FightResult result={result} />
          ) : frame.signature ? (
            <p key={step} className="fight-quote tone-pink text-center font-bold" aria-hidden="true">
              {t(`boss.${frame.signature}.quote` as MessageKey)}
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
                    {turn.damage !== null
                      ? `-${formatNumber(turn.damage)}`
                      : t(turn.word ? `fight.word.${turn.word}` : "fight.miss")}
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
