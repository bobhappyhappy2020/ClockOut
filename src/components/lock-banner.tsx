"use client";

import { ActionFeedback } from "@/components/action-button";
import { Countdown } from "@/components/countdown";
import { EscapeButton } from "@/components/escape-button";
import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import { escapeItem } from "@/lib/items";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

/** HR Detention or Burnout Ward: the countdown, and the item that ends it early. */
export function LockBanner({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  const kind = game.hospitalActive ? "hospital" : game.jailActive ? "jail" : null;
  const item = kind ? escapeItem(game.items, kind) : undefined;

  return (
    <>
      {kind ? (
        <section className="card lock-banner">
          <PixelIcon name={kind} size={60} />
          <div className="min-w-0 grow">
            <h2 className="card-title flex flex-wrap items-center gap-3">
              {t(`lock.${kind}`)}
              <Countdown
                remainingMs={kind === "hospital" ? game.hospitalRemainingMs : game.jailRemainingMs}
              />
            </h2>
            <p className="mt-1">{t(`lock.${kind}Hint`)}</p>
          </div>
          {item ? (
            <div className="lock-action">
              <EscapeButton id="escape/go" item={item} lockout={kind} game={game} />
            </div>
          ) : null}
        </section>
      ) : null}
      <ActionFeedback scope="escape" popupsFor={kind ? undefined : "escape/go"} />
    </>
  );
}
