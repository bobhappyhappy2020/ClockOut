"use client";

import { useId, useState } from "react";
import { trainStat } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { formatNumber } from "@/i18n/number";
import { lockReason } from "@/lib/lock-reason";
import type { Tone } from "@/components/pixel-bar";
import { PixelIcon } from "@/components/pixel-icons";
import { equippedBonuses } from "@/lib/gear";
import { TRAIN_COST, TRAIN_HAPPY } from "@/lib/costs";
import { maxSessions, readSessionCount } from "@/lib/training";
import type { TrainStat } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

const ONE = "1";
/** Where the stat bar is full, a little above what the last boss takes. */
const STAT_BAR_TOP = 300;

function TrainCard({
  stat,
  value,
  extra,
  tone,
  game,
}: {
  stat: TrainStat;
  value: number;
  extra: number;
  tone: Tone;
  game: LiveSnapshot;
}) {
  const { t } = useLanguage();
  const [typed, setTyped] = useState(ONE);
  const costId = useId();
  const happyId = useId();
  const { profile } = game;
  const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
  const most = maxSessions(profile.energy);
  const count = readSessionCount(typed);
  const locked = lockReason(game);
  const reason = locked
    ? t(locked)
    : count === null
      ? t("reason.trainCount")
      : count > most
        ? t("reason.energy", { need: count * TRAIN_COST, have: profile.energy })
        : null;

  async function train() {
    const result = await trainStat(stat, count ?? 0);
    // Back to one session, so a second press cannot repeat a big spend.
    if (result.ok) setTyped((current) => (current === typed ? ONE : current));
    return result;
  }

  return (
    <article className="card action-card">
      <header>
        <span className="sprite-tile sprite-tile-lg">
          <PixelIcon name={stat} size={48} />
        </span>
        <h2 className="card-title">
          {t(`stat.${stat}`)}
          <small className="muted">{t(`stat.${stat}.abbr`)}</small>
        </h2>
        <span className={`digits text-3xl tone-${tone}`}>
          {formatNumber(value)}
          {extra ? <small> +{formatNumber(extra)}</small> : null}
        </span>
      </header>
      <p className="card-blurb">{t(`stat.${stat}.blurb`)}</p>
      <div className="bar" data-tone={tone} aria-hidden="true">
        <div className="bar-track grow">
          <div className="bar-fill" style={{ width: `${Math.min(100, 100 * Math.sqrt(value / STAT_BAR_TOP))}%` }} />
        </div>
      </div>
      <div className="chips">
        <span className="chip chip-blue" id={costId}>
          <PixelIcon name="coffee" size={18} />
          {t("train.cost", { n: count === null ? "?" : count * TRAIN_COST })}
        </span>
        <span className="chip chip-pink" id={happyId}>
          <PixelIcon name="morale" size={18} />
          {t("train.happy", {
            n: count === null ? "?" : Math.min(profile.happy, count * TRAIN_HAPPY),
          })}
        </span>
        <span className="chip chip-yellow">
          <PixelIcon name="morale" size={18} />
          {t("train.morale", { x: (1 + morale).toFixed(2) })}
        </span>
      </div>
      <div className="card-actions">
        <div className="train-count">
          <label className="field">
            <span>
              {t("train.sessions")}
              <span className="sr-only"> {t(`stat.${stat}`)}</span>
            </span>
            <input
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              maxLength={5}
              value={typed}
              aria-invalid={count === null}
              aria-describedby={`${costId} ${happyId}`}
              onChange={(event) => setTyped(event.target.value)}
              onFocus={(event) => event.target.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </label>
          <button
            type="button"
            className="key key-yellow"
            disabled={most < 1}
            data-blocked={most < 1}
            onClick={() => setTyped(String(most))}
          >
            {t("train.max")}
            <span className="sr-only"> {t(`stat.${stat}`)}</span>
          </button>
        </div>
        <ActionButton
          id={`train:${stat}/go`}
          tone="blue"
          label={t("train.go")}
          description={t(`stat.${stat}`)}
          reason={reason}
          action={train}
        />
        <ActionFeedback scope={`train:${stat}`} />
      </div>
    </article>
  );
}

export function AreaTraining({ game }: { game: LiveSnapshot }) {
  const { profile } = game;
  const bonus = equippedBonuses(profile, game.items, game.inventory);
  const stats: Array<[TrainStat, number, number, Tone]> = [
    ["strength", profile.strength, bonus.str, "pink"],
    ["defense", profile.defense, bonus.def, "blue"],
    ["speed", profile.speed, bonus.spd, "yellow"],
    ["dexterity", profile.dexterity, bonus.dex, "mint"],
  ];
  return (
    <div className="card-grid">
      {stats.map(([stat, value, extra, tone]) => (
        <TrainCard key={stat} stat={stat} value={value} extra={extra} tone={tone} game={game} />
      ))}
    </div>
  );
}
