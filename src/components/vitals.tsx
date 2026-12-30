"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { PixelBar, type Tone } from "@/components/pixel-bar";
import type { SpriteName } from "@/components/pixel-icons";
import type { Message } from "@/i18n/message";
import { formatDate, formatTime, formatWeekday } from "@/i18n/time";
import type { Lang } from "@/i18n/translations";
import type { BarId, BarRefill } from "@/lib/bar-refill";
import { formatMs } from "@/lib/format-ms";
import { gameDay } from "@/lib/game-day";
import { BATHROOM_COOLDOWN_MS } from "@/lib/regen";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

const BARS: Array<{ id: BarId; icon: SpriteName; tone: Tone }> = [
  { id: "energy", icon: "coffee", tone: "blue" },
  { id: "nerve", icon: "audacity", tone: "pink" },
  { id: "happy", icon: "morale", tone: "yellow" },
  { id: "life", icon: "mental", tone: "mint" },
];

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

function fullAtLine(lang: Lang, fullAt: number, now: number): Message {
  // Rounded up, so the bar really is full once the clock shows this minute.
  const at = Math.ceil(fullAt / MINUTE_MS) * MINUTE_MS;
  const time = formatTime(lang, at);
  if (gameDay(at) === gameDay(now)) return { key: "refill.fullAt", params: { time } };
  const params = { time, weekday: formatWeekday(lang, at), date: formatDate(lang, at) };
  return { key: "refill.fullAtDay", params };
}

function refillLines(lang: Lang, refill: BarRefill, now: number): [Message, Message] {
  switch (refill.state) {
    case "manual":
      return [
        { key: refill.full ? "rail.full" : "refill.manual" },
        { key: "refill.manualHint", params: { h: BATHROOM_COOLDOWN_MS / HOUR_MS } },
      ];
    case "full":
      return [
        { key: "rail.full" },
        { key: "refill.every", params: { n: refill.points, min: refill.everyMs / MINUTE_MS } },
      ];
    case "paused":
      return [fullAtLine(lang, refill.fullAt, now), { key: "refill.paused" }];
    case "filling":
      return [
        fullAtLine(lang, refill.fullAt, now),
        { key: "refill.next", params: { n: refill.points, time: formatMs(refill.nextMs) } },
      ];
  }
}

export function Vitals({ game }: { game: LiveSnapshot }) {
  const { lang, t, render } = useLanguage();
  const [open, setOpen] = useState<BarId | null>(null);
  const section = useRef<HTMLElement>(null);
  const pressedWith = useRef<string | null>(null);
  const tipId = useId();

  const close = (id: BarId) => setOpen((current) => (current === id ? null : current));

  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      const wrapper = section.current?.querySelector(`[data-bar="${open}"]`);
      if (!wrapper?.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <section ref={section} className="vitals" aria-label={t("hud.vitals")}>
      {BARS.map(({ id, icon, tone }) => {
        const [first, second] = refillLines(lang, game.refills[id], game.now);
        return (
          <div
            key={id}
            className="vital"
            data-bar={id}
            onPointerEnter={(event) => {
              if (event.pointerType !== "touch") setOpen(id);
            }}
            onPointerLeave={(event) => {
              const focused = event.currentTarget.querySelector(":focus-visible");
              if (event.pointerType !== "touch" && !focused) close(id);
            }}
          >
            <PixelBar
              icon={icon}
              tone={tone}
              label={t(`bar.${id}`)}
              shortLabel={t(`bar.${id}.short`)}
              value={game.profile[id]}
              max={game.profile[`${id}_max`]}
            />
            <button
              type="button"
              className="vital-trigger"
              aria-label={t("refill.label", { bar: t(`bar.${id}`) })}
              aria-describedby={`${tipId}-${id}`}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) setOpen(id);
              }}
              onBlur={() => close(id)}
              onPointerDown={(event) => {
                pressedWith.current = event.pointerType;
              }}
              onClick={() => {
                // A mouse is already hovering, so its click must not close the popup.
                const hovering = pressedWith.current !== null && pressedWith.current !== "touch";
                pressedWith.current = null;
                setOpen((current) => (current === id && !hovering ? null : id));
              }}
            />
            {/* On a phone it can cover the bar below, so tapping it puts it away. */}
            <div
              id={`${tipId}-${id}`}
              role="tooltip"
              className="vital-tip"
              hidden={open !== id}
              onClick={() => close(id)}
            >
              <p>{render(first)}</p>
              <p>{render(second)}</p>
            </div>
          </div>
        );
      })}
    </section>
  );
}
