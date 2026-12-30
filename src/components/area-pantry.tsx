"use client";

import { buyItem, consumeItem, equipItem } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { EscapeButton } from "@/components/escape-button";
import { useLanguage } from "@/components/language-provider";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { itemBlurb, itemName } from "@/i18n/message";
import { formatMs } from "@/lib/format-ms";
import { nextDailyReset } from "@/lib/game-day";
import { DRINKS_PER_DAY, drinksLeft, isDrink, itemPrice } from "@/lib/items";
import type { Item } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

function ItemCard({ item, game }: { item: Item; game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { profile, serviceRoleReady } = game;
  const owned = game.inventory.find((row) => row.item_id === item.id)?.quantity ?? 0;
  const equipped =
    profile.equipped_weapon_id === item.id || profile.equipped_armor_id === item.id;
  const consumable = item.kind === "consumable";
  const name = itemName(lang, item);
  const price = itemPrice(item, profile.level);
  const drinks = isDrink(item) ? drinksLeft(profile, game.now) : null;
  const lockout =
    item.clears_hospital && game.hospitalActive
      ? "hospital"
      : item.clears_jail && game.jailActive
        ? "jail"
        : null;
  const escapeId = `item:${item.id}/escape` as const;

  const effects = [
    item.energy_delta ? t("shop.effect.energy", { n: item.energy_delta }) : null,
    item.happy_delta ? t("shop.effect.happy", { n: item.happy_delta }) : null,
    item.life_delta ? t("shop.effect.life", { n: item.life_delta }) : null,
    item.clears_hospital ? t("shop.effect.hospital") : null,
    item.clears_jail ? t("shop.effect.jail") : null,
    item.str_bonus ? `${t("stat.strength.abbr")} +${item.str_bonus}` : null,
    item.def_bonus ? `${t("stat.defense.abbr")} +${item.def_bonus}` : null,
    item.spd_bonus ? `${t("stat.speed.abbr")} +${item.spd_bonus}` : null,
    item.dex_bonus ? `${t("stat.dexterity.abbr")} +${item.dex_bonus}` : null,
  ].filter((effect) => effect !== null);

  const noKey = serviceRoleReady ? null : t("reason.serviceRole");
  const buyReason =
    noKey ??
    (!consumable && owned > 0
      ? t("reason.owned")
      : profile.level < item.min_level
        ? t("reason.level", { n: item.min_level })
        : profile.cash < price
          ? t("reason.cash", { n: price - profile.cash })
          : null);
  const useReason =
    noKey ??
    (owned < 1
      ? t("reason.none")
      : item.clears_hospital && !game.hospitalActive
        ? t("reason.notHospital")
        : item.clears_jail && !game.jailActive
          ? t("reason.notJail")
          : drinks === 0
            ? t("reason.drinks", { time: formatMs(nextDailyReset(game.now) - game.now) })
            : null);
  const equipReason =
    noKey ?? (owned < 1 ? t("reason.buyFirst") : equipped ? t("reason.equipped") : null);

  return (
    <article className="card action-card">
      <header>
        <span className="sprite-tile sprite-tile-lg">
          <PixelIcon name={hasSprite(item.slug) ? item.slug : "shop"} size={48} />
        </span>
        <div className="min-w-0 grow">
          <h3 className="card-title">{name}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <span className="muted text-sm">{t(`shop.kind.${item.kind}`)}</span>
            {item.min_level > 1 ? (
              <span className="badge">{t("shop.level", { n: item.min_level })}</span>
            ) : null}
            {equipped ? <span className="badge badge-mint">{t("shop.equipped")}</span> : null}
            {owned > 0 && !equipped ? (
              <span className="badge badge-blue">{t("shop.owned", { n: owned })}</span>
            ) : null}
          </p>
        </div>
        <span className="price digits">{t("shop.price", { n: price })}</span>
      </header>
      <p className="card-blurb">{itemBlurb(lang, item)}</p>
      <div className="chips">
        {effects.map((effect) => (
          <span key={effect} className="chip chip-mint">
            {effect}
          </span>
        ))}
        {drinks === null ? null : (
          <span className={`chip ${drinks ? "chip-blue" : "chip-pink"}`}>
            <PixelIcon name="coffee" size={18} />
            {t("shop.drinks", { left: drinks, max: DRINKS_PER_DAY })}
          </span>
        )}
      </div>
      <div className="card-actions">
        {lockout ? (
          <EscapeButton id={escapeId} item={item} lockout={lockout} game={game} />
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <ActionButton
              id={`item:${item.id}/buy`}
              tone="mint"
              label={t("shop.buy")}
              description={name}
              reason={buyReason}
              action={() => buyItem(item.id)}
            />
            {consumable ? (
              <ActionButton
                id={`item:${item.id}/use`}
                tone="yellow"
                label={t("shop.use")}
                description={name}
                reason={useReason}
                action={() => consumeItem(item.id)}
              />
            ) : (
              <ActionButton
                id={`item:${item.id}/equip`}
                tone="blue"
                label={t("shop.equip")}
                description={name}
                reason={equipReason}
                action={() => equipItem(item.id)}
              />
            )}
          </div>
        )}
        <ActionFeedback scope={`item:${item.id}`} popupsFor={escapeId} />
      </div>
    </article>
  );
}

export function AreaPantry({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  const snacks = game.items.filter((item) => item.kind === "consumable");
  const gear = game.items.filter((item) => item.kind !== "consumable");
  return (
    <div className="grid grid-cols-1 gap-5">
      <h2 className="label">{t("shop.snacks")}</h2>
      <div className="card-grid">
        {snacks.map((item) => (
          <ItemCard key={item.id} item={item} game={game} />
        ))}
      </div>
      <h2 className="label mt-2">{t("shop.gear")}</h2>
      <div className="card-grid">
        {gear.map((item) => (
          <ItemCard key={item.id} item={item} game={game} />
        ))}
      </div>
    </div>
  );
}
