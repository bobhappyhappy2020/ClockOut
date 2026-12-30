"use client";

import { trainStat } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { lockReason } from "@/lib/lock-reason";
import type { Tone } from "@/components/pixel-bar";
import { PixelIcon } from "@/components/pixel-icons";
import { equippedBonuses } from "@/lib/bonuses";
import { TRAIN_COST } from "@/lib/costs";
import type { TrainStat } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

export function AreaTraining({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  const { profile } = game;
  const bonus = equippedBonuses(profile, game.items);
  const locked = lockReason(game);
  const morale = profile.happy_max > 0 ? profile.happy / profile.happy_max : 0;
  const reason = locked
    ? t(locked)
    : profile.energy < TRAIN_COST
      ? t("reason.energy", { need: TRAIN_COST, have: profile.energy })
      : null;
  const stats: Array<[TrainStat, number, number, Tone]> = [
    ["strength", profile.strength, bonus.str, "pink"],
    ["defense", profile.defense, bonus.def, "blue"],
    ["speed", profile.speed, bonus.spd, "yellow"],
    ["dexterity", profile.dexterity, bonus.dex, "mint"],
  ];
  return (
    <div className="card-grid">
      {stats.map(([stat, value, extra, tone]) => (
        <article key={stat} className="card action-card">
          <header>
            <span className="sprite-tile sprite-tile-lg">
              <PixelIcon name={stat} size={48} />
            </span>
            <h2 className="card-title">
              {t(`stat.${stat}`)}
              <small className="muted">{t(`stat.${stat}.abbr`)}</small>
            </h2>
            <span className={`digits text-3xl tone-${tone}`}>
              {value}
              {extra ? <small> +{extra}</small> : null}
            </span>
          </header>
          <p className="card-blurb">{t(`stat.${stat}.blurb`)}</p>
          <div className="bar" data-tone={tone} aria-hidden="true">
            <div className="bar-track grow">
              <div className="bar-fill" style={{ width: `${Math.min(100, value * 6)}%` }} />
            </div>
          </div>
          <div className="chips">
            <span className="chip chip-blue">
              <PixelIcon name="coffee" size={18} />
              {t("train.cost", { n: TRAIN_COST })}
            </span>
            <span className="chip chip-yellow">
              <PixelIcon name="morale" size={18} />
              {t("train.morale", { x: (1 + morale).toFixed(2) })}
            </span>
          </div>
          <div className="card-actions">
            <ActionButton
              id={`train:${stat}/go`}
              tone="blue"
              label={t("train.go")}
              description={t(`stat.${stat}`)}
              reason={reason}
              action={() => trainStat(stat)}
            />
            <ActionFeedback scope={`train:${stat}`} />
          </div>
        </article>
      ))}
    </div>
  );
}
