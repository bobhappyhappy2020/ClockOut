"use client";

import { takeBathroomBreak } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { formatNumber } from "@/i18n/number";
import { Loadout } from "@/components/loadout";
import { MemoList } from "@/components/memo-list";
import { PlayerBadge } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import { topFloor } from "@/lib/bosses";
import { equippedBonuses } from "@/lib/gear";
import { formatMs } from "@/lib/format-ms";
import { BATHROOM_COOLDOWN_MS, BATHROOM_HAPPY } from "@/lib/regen";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

const HOUR_MS = 60 * 60 * 1000;

export function AreaDesk({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  const { profile } = game;
  const bonus = equippedBonuses(profile, game.items, game.inventory);
  const stats = [
    ["strength", profile.strength, bonus.str],
    ["defense", profile.defense, bonus.def],
    ["speed", profile.speed, bonus.spd],
    ["dexterity", profile.dexterity, bonus.dex],
  ] as const;
  const occupied = game.bathroomRemainingMs;
  const progress = Math.max(0, 100 - (occupied / BATHROOM_COOLDOWN_MS) * 100);
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="lg:hidden">
        <PlayerBadge profile={profile} />
      </div>
      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="label">{t("desk.stats")}</h2>
          <span className="badge badge-yellow">
            {t("desk.bossFloor", { floor: profile.floor_unlocked, top: topFloor(game.bosses) })}
          </span>
        </div>
        <ul className="stat-tiles">
          {stats.map(([stat, value, extra]) => (
            <li key={stat} className="stat-tile">
              <PixelIcon name={stat} size={36} />
              <span className="min-w-0">
                <span className="block text-sm">{t(`stat.${stat}`)}</span>
                <span className="digits text-2xl">
                  {formatNumber(value)}
                  {extra ? <span className="tone-mint"> +{formatNumber(extra)}</span> : null}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="card flex flex-col">
          <h2 className="label">{t("desk.breakTitle")}</h2>
          <div className="mt-3 mb-4 flex items-center gap-3">
            <span className="sprite-tile">
              <PixelIcon name="stall" size={36} />
            </span>
            <p>{t("desk.breakHint", { n: BATHROOM_HAPPY, h: BATHROOM_COOLDOWN_MS / HOUR_MS })}</p>
          </div>
          <div className="mt-auto">
            {occupied > 0 ? (
              <div className="bar mb-3" data-tone="yellow" aria-hidden="true">
                <div className="bar-track grow">
                  <div className="bar-fill" style={{ width: `${progress}%` }} />
                </div>
              </div>
            ) : null}
            <ActionButton
              id="desk/break"
              tone="yellow"
              label={t("desk.break")}
              reason={
                !game.serviceRoleReady
                  ? t("reason.serviceRole")
                  : occupied > 0
                    ? t("reason.stall", { time: formatMs(occupied) })
                    : null
              }
              action={takeBathroomBreak}
            />
            <ActionFeedback scope="desk" />
          </div>
        </section>
        <section className="card lg:hidden">
          <h2 className="label mb-3">{t("rail.loadout")}</h2>
          <Loadout game={game} />
        </section>
        <section className="sticky-note md:col-span-2 lg:col-span-1">
          <h2 className="label">{t("desk.memos")}</h2>
          <MemoList logs={game.logs} now={game.now} />
        </section>
      </div>
    </div>
  );
}
