"use client";

import { buyItem, consumeItem } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { Countdown } from "@/components/countdown";
import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import { itemName } from "@/i18n/message";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

/** HR Detention or Burnout Ward: the countdown, and the item that ends it early. */
export function LockBanner({ game }: { game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const kind = game.hospitalActive ? "hospital" : game.jailActive ? "jail" : null;
  const item = game.items.find((row) =>
    kind === "hospital" ? row.clears_hospital : row.clears_jail,
  );
  const owned = game.inventory.find((row) => row.item_id === item?.id)?.quantity ?? 0;
  const short = item ? item.price - game.profile.cash : 0;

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
              {owned > 0 ? (
                <ActionButton
                  id="escape/use"
                  tone="mint"
                  label={t("lock.use", { item: itemName(lang, item) })}
                  reason={game.serviceRoleReady ? null : t("reason.serviceRole")}
                  action={() => consumeItem(item.id)}
                />
              ) : (
                <ActionButton
                  id="escape/buy"
                  tone="yellow"
                  label={t("lock.buy", { item: itemName(lang, item), price: item.price })}
                  reason={
                    !game.serviceRoleReady
                      ? t("reason.serviceRole")
                      : short > 0
                        ? t("reason.cash", { n: short })
                        : null
                  }
                  action={() => buyItem(item.id)}
                />
              )}
            </div>
          ) : null}
        </section>
      ) : null}
      <ActionFeedback scope="escape" popups={!kind} />
    </>
  );
}
