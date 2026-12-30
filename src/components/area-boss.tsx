"use client";

import { fightBoss } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { LastFightButton } from "@/components/fight-modal";
import { useLanguage } from "@/components/language-provider";
import { lockReason } from "@/lib/lock-reason";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { bossName, jobTitle } from "@/i18n/message";
import { formatNumber } from "@/i18n/number";
import { bossReward, bossWaitMs, isCleared } from "@/lib/bosses";
import { fightCost } from "@/lib/costs";
import { formatMs } from "@/lib/format-ms";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

export function AreaBoss({ game }: { game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { profile, bosses } = game;
  const locked = lockReason(game);

  return (
    <div className="card-grid">
      {bosses.map((boss) => {
        const cost = fightCost(boss.floor);
        const lockedFloor = boss.floor > profile.floor_unlocked;
        const cleared = isCleared(profile, boss);
        const reward = bossReward(profile, boss);
        const wait = bossWaitMs(profile, boss.floor, game.now);
        const name = bossName(lang, boss);
        const sprite = `boss-${boss.floor}`;
        const reason = lockedFloor
          ? t("reason.floor", { n: boss.floor - 1 })
          : locked
            ? t(locked)
            : wait
              ? t("reason.bossWait", { time: formatMs(wait) })
              : profile.energy < cost
                ? t("reason.energy", { need: cost, have: profile.energy })
                : null;
        const stats = [
          [t("stat.hp"), boss.hp],
          [t("stat.strength.abbr"), boss.strength],
          [t("stat.defense.abbr"), boss.defense],
          [t("stat.speed.abbr"), boss.speed],
          [t("stat.dexterity.abbr"), boss.dexterity],
        ] as const;
        return (
          <article
            key={boss.id}
            className="card action-card boss-card"
            data-locked={lockedFloor}
            data-current={!lockedFloor && !cleared}
          >
            <header>
              <span className="sprite-tile sprite-tile-xl">
                <PixelIcon name={hasSprite(sprite) ? sprite : "boss"} size={64} />
              </span>
              <div className="min-w-0 grow">
                <div className="mb-1 flex flex-wrap gap-2">
                  <span className="badge badge-yellow">{t("boss.floor", { floor: boss.floor })}</span>
                  <span
                    className={`badge ${cleared ? "badge-mint" : lockedFloor ? "" : "badge-pink"}`}
                  >
                    {t(cleared ? "boss.cleared" : lockedFloor ? "boss.locked" : "boss.current")}
                  </span>
                </div>
                <h2 className="card-title">{name}</h2>
              </div>
            </header>
            <p className="card-blurb">
              {t("boss.promotes", { job: jobTitle(lang, boss.job_title) })}
            </p>
            <dl className="boss-stats">
              {stats.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="digits">{formatNumber(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="chips">
              <span className="chip chip-blue">
                <PixelIcon name="coffee" size={18} />
                {t("boss.cost", { n: cost })}
              </span>
              <span className="chip chip-yellow">
                <PixelIcon name="cash" size={18} />
                {t(cleared ? "boss.repeatWin" : "boss.firstWin", { n: reward.cash })}
              </span>
              <span className="chip chip-blue">
                <PixelIcon name="xp" size={18} />
                {t("crime.xp", { n: reward.xp })}
              </span>
              <span className="chip">
                <PixelIcon name="clock" size={18} />
                {t("boss.wait", { n: boss.wait_minutes / 60 })}
              </span>
            </div>
            <div className="card-actions">
              <ActionButton
                id={`boss:${boss.floor}/fight`}
                tone="pink"
                label={t("boss.fight")}
                description={name}
                reason={reason}
                action={() => fightBoss(boss.floor)}
              />
              <ActionFeedback scope={`boss:${boss.floor}`} />
              <LastFightButton floor={boss.floor} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
