"use client";

import { escapeLockout } from "@/app/actions";
import { ActionButton, type ActionId } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { itemName } from "@/i18n/message";
import type { Lockout } from "@/lib/items";
import type { Item } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

/** Ends the current lockout in one click: uses an owned item, or buys and uses one. */
export function EscapeButton({
  id,
  item,
  lockout,
  game,
}: {
  id: ActionId;
  item: Item;
  lockout: Lockout;
  game: LiveSnapshot;
}) {
  const { lang, t } = useLanguage();
  const { profile, serviceRoleReady } = game;
  const owned = game.inventory.find((row) => row.item_id === item.id)?.quantity ?? 0;
  const name = itemName(lang, item);
  const until = profile[`${lockout}_until`] ?? "";

  const reason = !serviceRoleReady
    ? t("reason.serviceRole")
    : owned > 0
      ? null
      : profile.level < item.min_level
        ? t("reason.level", { n: item.min_level })
        : profile.cash < item.price
          ? t("reason.cash", { n: item.price - profile.cash })
          : null;

  return (
    <ActionButton
      id={id}
      tone={owned > 0 ? "mint" : "yellow"}
      label={
        owned > 0
          ? t("lock.useOwned", { item: name })
          : t("lock.buyAndUse", { item: name, price: item.price })
      }
      reason={reason}
      popups={false}
      action={() => escapeLockout(lockout, until)}
    />
  );
}
