"use client";

import { useContext, useState } from "react";
import { orderNameCard } from "@/app/actions";
import { ActionButton, ActionContext, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { NameForm, sendName } from "@/components/name-form";
import { PixelIcon } from "@/components/pixel-icons";
import { formatDate, formatTime } from "@/i18n/time";
import { NAME_CARD_PRICE, RENAME_DAYS, renameAt } from "@/lib/display-name";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

/** The only way to change a name. It is used as it is bought, so it is not an item. */
export function NameCard({ game }: { game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { state, run } = useContext(ActionContext);
  const [open, setOpen] = useState(false);
  const { profile, serviceRoleReady } = game;
  const id = "name-card/order";
  const next = renameAt(profile);
  const reason = !serviceRoleReady
    ? t("reason.serviceRole")
    : next > game.now
      ? t("nameCard.next", { date: formatDate(lang, next), time: formatTime(lang, next) })
      : profile.cash < NAME_CARD_PRICE
        ? t("reason.cash", { n: NAME_CARD_PRICE - profile.cash })
        : null;

  return (
    <article className="card action-card">
      <header>
        <span className="sprite-tile sprite-tile-lg">
          <PixelIcon name="staff-pass" size={48} />
        </span>
        <div className="min-w-0 grow">
          <h3 className="card-title">{t("nameCard.name")}</h3>
        </div>
        <span className="price digits">{t("shop.price", { n: NAME_CARD_PRICE })}</span>
      </header>
      <p className="card-blurb">{t("nameCard.blurb")}</p>
      <p className="text-sm">{t("nameCard.terms", { days: RENAME_DAYS })}</p>
      <div className="card-actions">
        {open && !reason ? (
          <NameForm
            current={profile.username}
            label={t("nameCard.order", { price: NAME_CARD_PRICE })}
            tone="yellow"
            pending={state.activeId === id && state.phase === "pending"}
            locked={state.phase !== "idle"}
            autoFocus
            onSend={(name) => run(id, () => sendName(name, orderNameCard))}
          >
            {t("nameCard.pay")}
          </NameForm>
        ) : (
          <ActionButton
            id={id}
            tone="yellow"
            label={t("nameCard.open")}
            reason={reason}
            popups={false}
            onOpen={() => setOpen(true)}
          />
        )}
        <ActionFeedback scope="name-card" popupsFor={id} />
      </div>
    </article>
  );
}
