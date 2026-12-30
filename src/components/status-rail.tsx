"use client";

import { formatMs } from "@/components/countdown";
import { useLanguage } from "@/components/language-provider";
import { Loadout } from "@/components/loadout";
import { MemoList } from "@/components/memo-list";
import type { AreaId } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

export function StatusRail({ game, area }: { game: LiveSnapshot; area: AreaId }) {
  const { t } = useLanguage();
  const locked = game.jailActive || game.hospitalActive;
  const timers = [
    [t("rail.nextEnergy"), game.nextEnergyMs ? formatMs(game.nextEnergyMs) : t("rail.full")],
    [t("rail.nextNerve"), game.nextNerveMs ? formatMs(game.nextNerveMs) : t("rail.full")],
    [
      t("rail.nextLife"),
      game.hospitalActive
        ? t("rail.paused")
        : game.nextLifeMs
          ? formatMs(game.nextLifeMs)
          : t("rail.full"),
    ],
    [
      t("rail.stall"),
      game.bathroomRemainingMs ? formatMs(game.bathroomRemainingMs) : t("rail.stallFree"),
    ],
  ];
  return (
    <aside className="rail" data-area={area}>
      <section className="card rail-status">
        <h2 className="label">{t("rail.status")}</h2>
        <div className="mt-3 flex items-center gap-3">
          <PixelIcon
            name={game.hospitalActive ? "hospital" : game.jailActive ? "jail" : "clock"}
            size={36}
          />
          <div>
            <p className={locked ? "tone-pink font-semibold" : "tone-mint font-semibold"}>
              {game.hospitalActive
                ? `${t("lock.hospital")} ${formatMs(game.hospitalRemainingMs)}`
                : game.jailActive
                  ? `${t("lock.jail")} ${formatMs(game.jailRemainingMs)}`
                  : t("rail.onClock")}
            </p>
            <p className="muted text-sm">{t(locked ? "rail.lockedHint" : "rail.onClockHint")}</p>
          </div>
        </div>
        <dl className="timers">
          {timers.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="digits">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="card rail-loadout">
        <h2 className="label mb-3">{t("rail.loadout")}</h2>
        <Loadout game={game} />
      </section>
      <section className="sticky-note rail-memo">
        <h2 className="label">{t("rail.memo")}</h2>
        <MemoList logs={game.logs} limit={5} />
      </section>
    </aside>
  );
}
