"use client";

import { useLanguage } from "@/components/language-provider";
import { Loadout } from "@/components/loadout";
import { MemoList } from "@/components/memo-list";
import type { AreaId } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import type { BarId } from "@/lib/bar-refill";
import { formatMs } from "@/lib/format-ms";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

export function StatusRail({ game, area }: { game: LiveSnapshot; area: AreaId }) {
  const { t } = useLanguage();
  const locked = game.jailActive || game.hospitalActive;
  const nextPoint = (bar: BarId) => {
    const refill = game.refills[bar];
    if (refill.state === "filling") return formatMs(refill.nextMs);
    return t(refill.state === "paused" ? "rail.paused" : "rail.full");
  };
  const { refill, nerve } = game.profile.boosts;
  const left = (until = "") => Math.max(0, Date.parse(until) - game.now) || 0;
  const fast = left(refill?.until);
  const extra = nerve?.left ? left(nerve.until) : 0;
  const timers = [
    [t("rail.nextEnergy"), nextPoint("energy")],
    [t("rail.nextNerve"), nextPoint("nerve")],
    [t("rail.nextLife"), nextPoint("life")],
    [
      t("rail.stall"),
      game.bathroomRemainingMs ? formatMs(game.bathroomRemainingMs) : t("rail.stallFree"),
    ],
    ...(fast ? [[t("rail.fastRefill"), formatMs(fast)]] : []),
    ...(extra
      ? [
          [
            t("rail.extraNerve"),
            t("rail.extraNerveLeft", { n: nerve?.left ?? 0, time: formatMs(extra) }),
          ],
        ]
      : []),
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
        <MemoList logs={game.logs} now={game.now} limit={5} />
      </section>
    </aside>
  );
}
