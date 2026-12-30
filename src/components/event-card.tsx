"use client";

import { Drop } from "@/components/area-boss";
import { GearEffectLines } from "@/components/gear-details";
import { useLanguage } from "@/components/language-provider";
import type { AreaId } from "@/components/office-nav";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import type { MessageKey } from "@/i18n/message";
import { formatDate, formatTime, formatWeekday } from "@/i18n/time";
import {
  type ActiveEvent,
  type EventDrop,
  activeEvent,
  describeBox,
  dropStatus,
  eventTally,
} from "@/lib/events";
import { percent } from "@/lib/fight-rules";
import { formatMs } from "@/lib/format-ms";
import { nextDailyReset } from "@/lib/game-day";
import { copiesOf } from "@/lib/items";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

/** What happens to it when the event ends. Nothing for what stays. */
export function EventStay({ drop }: { drop: EventDrop }) {
  const { t } = useLanguage();
  if (drop.after === undefined) return null;
  return t(drop.after ? "event.keeps" : "event.goes", { n: drop.after });
}

function EventDropRow({
  drop,
  event,
  game,
}: {
  drop: EventDrop;
  event: ActiveEvent;
  game: LiveSnapshot;
}) {
  const { t, render } = useLanguage();
  const { profile, items, inventory, now } = game;
  const { slug, perDay, total, sureBy, opens } = drop;
  const item = items.find((row) => row.slug === slug);
  // A player can only get it once its row is in the database.
  if (!item && !opens) return null;

  const held = item ? copiesOf(inventory, item.id).quantity : 0;
  const { today, got, wins, closed } = dropStatus(eventTally(profile, event, now), held, drop);
  const n = percent(drop.chance);
  const sure = wins === 1 || drop.chance >= 1;
  const reset = nextDailyReset(now);

  const chance =
    closed === "held"
      ? t("event.held", { n: held })
      : closed === "today" && reset < event.ends
        ? t("event.doneToday", { time: formatMs(reset - now) })
        : closed
          ? t("event.done")
          : drop.from === "slack"
            ? t(sure ? "event.slackSure" : "event.slackChance", { n })
            : sure
              ? t("gear.dropSure")
              : t(sureBy ? "gear.dropChance" : "loot.chance", { n, wins });
  const counts = [
    perDay ? t("event.today", { have: today, max: perDay }) : null,
    total ? t("event.total", { have: got, max: total }) : null,
  ].filter((count) => count !== null);

  return (
    <Drop sprite={slug} name={t(`item.${slug}.name` as MessageKey)}>
      <span className="muted block first-letter:uppercase">{chance}</span>
      <span className="muted block">{counts.join(" · ")}</span>
      {opens ? (
        describeBox(opens).map((line, index) => <p key={index}>{render(line)}</p>)
      ) : item ? (
        <GearEffectLines effects={item.effects} />
      ) : null}
      <span className="muted block">
        <EventStay drop={drop} />
      </span>
    </Drop>
  );
}

/** Which drops each area lists. The desk only says that the event is on. */
const AREA_DROPS: Partial<Record<AreaId, NonNullable<EventDrop["from"]>>> = {
  boss: "boss",
  crimes: "slack",
};

/** The event that is on, for the areas that have something to do with it. */
export function EventCard({ game, area }: { game: LiveSnapshot; area: AreaId }) {
  const { lang, t } = useLanguage();
  const event = activeEvent(game.now);
  if (!event) return null;

  const source = AREA_DROPS[area];
  const drops = event.drops.filter(({ from = "boss" }) => from === source);
  if (area !== "desk" && !drops.length) return null;

  const [{ slug }] = event.drops;
  const last = event.ends - 1;
  return (
    <section className="card">
      <div className="flex items-center gap-3">
        <span className="sprite-tile sprite-tile-lg">
          <PixelIcon name={hasSprite(slug) ? slug : "shop"} size={48} />
        </span>
        <div className="min-w-0 grow">
          <h2 className="card-title">{t(`event.${event.id}.name` as MessageKey)}</h2>
          <p className="muted text-sm">
            {t("event.until", {
              time: formatTime(lang, last),
              day: formatWeekday(lang, last),
              date: formatDate(lang, last),
            })}
          </p>
        </div>
      </div>
      <p className="mt-3">{t(`event.${event.id}.blurb` as MessageKey)}</p>
      {drops.length ? (
        <ul className="mt-4 grid gap-4 text-sm md:grid-cols-2">
          {drops.map((drop) => (
            <EventDropRow key={drop.slug} drop={drop} event={event} game={game} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
