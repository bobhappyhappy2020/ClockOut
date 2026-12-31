"use client";

import { Fragment } from "react";
import { buyItem, consumeItem, equipItem, sellItem, upgradeGear } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { EscapeButton } from "@/components/escape-button";
import { EventStay } from "@/components/event-card";
import { DropChance, GearEffectLines, RarityBadge, UpgradeBadge } from "@/components/gear-details";
import { useLanguage } from "@/components/language-provider";
import { NameCard } from "@/components/name-card";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { itemBlurb, itemName } from "@/i18n/message";
import { activeEvent, isEventItem } from "@/lib/events";
import { formatMs } from "@/lib/format-ms";
import { nextDailyReset } from "@/lib/game-day";
import { percent } from "@/lib/fight-rules";
import {
  UPGRADE,
  floorToBeat,
  lootSource,
  salePrice,
  spareCopies,
  upgradePrice,
  wornPiece,
} from "@/lib/gear";
import {
  DRINKS_PER_DAY,
  copiesOf,
  drinkCount,
  drinksLeft,
  isDrink,
  isGear,
  itemPrice,
} from "@/lib/items";
import type { Item } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

function ItemCard({ item, game }: { item: Item; game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { profile, serviceRoleReady } = game;
  const { quantity: owned, upgrades } = copiesOf(game.inventory, item.id);
  const equipped =
    profile.equipped_weapon_id === item.id || profile.equipped_armor_id === item.id;
  const gear = isGear(item);
  const valuable = item.kind === "valuable";
  const seasonal = isEventItem(item);
  const canUpgrade = gear && item.floor !== null && item.rarity !== null && owned > 0;
  const name = itemName(lang, item);
  const price = itemPrice(item, profile.level);
  const drinks = isDrink(item) ? drinksLeft(profile, game.now) : null;
  const enoughDrinks = drinks === null || drinks >= drinkCount(item);
  const worn = wornPiece(profile, game.items, game.inventory, item);
  const { stats } = worn;
  const eventDrop = activeEvent(game.now)?.drops.find(({ slug }) => slug === item.slug);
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
    stats.str ? `${t("stat.strength.abbr")} +${stats.str}` : null,
    stats.def ? `${t("stat.defense.abbr")} +${stats.def}` : null,
    stats.spd ? `${t("stat.speed.abbr")} +${stats.spd}` : null,
    stats.dex ? `${t("stat.dexterity.abbr")} +${stats.dex}` : null,
  ].filter((effect) => effect !== null);

  const { rarity } = item;
  const beat = floorToBeat(profile, item);
  const loot = lootSource(item);
  const spares = spareCopies(item, owned);

  const noKey = serviceRoleReady ? null : t("reason.serviceRole");
  const buyReason =
    noKey ??
    (gear && owned > 0
      ? t("reason.owned")
      : !item.sold
        ? t("reason.dropOnly")
        : beat
          ? t("reason.floor", { n: beat })
          : profile.level < item.min_level
            ? t("reason.level", { n: item.min_level })
            : profile.cash < price
              ? t("reason.cash", { n: price - profile.cash })
              : null);
  const lockable = item.effects.life || item.effects.nerve_hours;
  const useReason =
    noKey ??
    (owned < 1
      ? t("reason.none")
      : item.clears_hospital && !game.hospitalActive
        ? t("reason.notHospital")
        : item.clears_jail && !game.jailActive
          ? t("reason.notJail")
          : lockable && game.hospitalActive
            ? t("reason.hospital")
            : lockable && game.jailActive
              ? t("reason.jail")
              : enoughDrinks
                ? null
                : t("reason.drinks", { time: formatMs(nextDailyReset(game.now) - game.now) }));
  const equipReason =
    noKey ??
    (owned < 1
      ? t(item.sold ? "reason.buyFirst" : "reason.dropOnly")
      : equipped
        ? t("reason.equipped")
        : beat
          ? t("reason.floor", { n: beat })
          : null);
  const upgradeReason =
    noKey ??
    (upgrades >= UPGRADE.max
      ? t("reason.upgradeMax")
      : spares < 1
        ? t("reason.noSpare")
        : profile.cash < upgradePrice(item)
          ? t("reason.cash", { n: upgradePrice(item) - profile.cash })
          : null);
  const sellReason =
    noKey ?? (spares > 0 ? null : t(owned < 1 ? "reason.none" : "reason.noSpare"));
  const sell = (
    <ActionButton
      id={`item:${item.id}/sell`}
      tone="yellow"
      label={t("shop.sell")}
      description={name}
      reason={sellReason}
      action={() => sellItem(item.id)}
    />
  );

  return (
    <article className="card action-card">
      <header>
        <span className="sprite-tile sprite-tile-lg">
          <PixelIcon name={hasSprite(item.slug) ? item.slug : "shop"} size={48} />
        </span>
        <div className="min-w-0 grow">
          <h3 className="card-title">{name}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            {rarity ? (
              <RarityBadge rarity={rarity} />
            ) : (
              <span className="muted text-sm">{t(`shop.kind.${item.kind}`)}</span>
            )}
            {item.min_level > 1 ? (
              <span className="badge">{t("shop.level", { n: item.min_level })}</span>
            ) : null}
            <UpgradeBadge upgrades={upgrades} />
            {equipped ? <span className="badge badge-mint">{t("shop.equipped")}</span> : null}
            {owned > (equipped ? 1 : 0) ? (
              <span className="badge badge-blue">{t("shop.owned", { n: owned })}</span>
            ) : null}
          </p>
        </div>
        {item.sold ? <span className="price digits">{t("shop.price", { n: price })}</span> : null}
      </header>
      <p className="card-blurb">{itemBlurb(lang, item)}</p>
      {effects.length || drinks !== null ? (
        <div className="chips">
          {effects.map((effect) => (
            <span key={effect} className="chip chip-mint">
              {effect}
            </span>
          ))}
          {drinks === null ? null : (
            <span className={`chip ${enoughDrinks ? "chip-blue" : "chip-pink"}`}>
              <PixelIcon name="coffee" size={18} />
              {t("shop.drinks", { left: drinks, max: DRINKS_PER_DAY })}
            </span>
          )}
        </div>
      ) : null}
      <GearEffectLines effects={item.effects} />
      {worn.source ? (
        <p className="text-sm">{t("gear.copies", { item: itemName(lang, worn.source) })}</p>
      ) : null}
      {eventDrop ? (
        <p className="muted text-sm">
          <EventStay drop={eventDrop} />
        </p>
      ) : null}
      {rarity && item.floor ? (
        <p className="muted text-sm">
          {t("gear.drop", { floor: item.floor })}{" "}
          <DropChance item={{ ...item, rarity }} profile={profile} />
        </p>
      ) : loot ? (
        <p className="muted text-sm">
          {t("gear.drop", { floor: loot.floor })}{" "}
          {t("loot.chance", { n: percent(loot.chance) })}
        </p>
      ) : null}
      {canUpgrade ? (
        <p className="text-sm">
          {t(upgrades < UPGRADE.max ? "gear.upgrade" : "gear.upgradeDone", {
            have: upgrades,
            max: UPGRADE.max,
            price: upgradePrice(item),
            n: percent(UPGRADE.step),
          })}
        </p>
      ) : null}
      {canUpgrade || valuable ? (
        <p className="text-sm">
          {t(valuable ? "shop.sells" : "gear.sells", { n: salePrice(item) })}
        </p>
      ) : null}
      <div className="card-actions">
        {lockout ? (
          <EscapeButton id={escapeId} item={item} lockout={lockout} game={game} />
        ) : item.kind === "keepsake" ? null : (
          <div className={`grid gap-4 ${seasonal ? "" : "grid-cols-2"}`}>
            {seasonal ? null : (
              <ActionButton
                id={`item:${item.id}/buy`}
                tone="mint"
                label={t("shop.buy")}
                description={name}
                reason={buyReason}
                action={() => buyItem(item.id)}
              />
            )}
            {valuable ? (
              sell
            ) : !gear ? (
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
            {canUpgrade ? (
              <>
                <ActionButton
                  id={`item:${item.id}/upgrade`}
                  tone="mint"
                  label={t("shop.upgrade")}
                  description={name}
                  reason={upgradeReason}
                  action={() => upgradeGear(item.id)}
                />
                {sell}
              </>
            ) : null}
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
  const owned = (item: Item) => copiesOf(game.inventory, item.id).quantity > 0;
  const loot = game.items.filter(
    (item) =>
      item.kind !== "consumable" && !isGear(item) && (!isEventItem(item) || owned(item)),
  );
  const gear = game.items
    // Gear without a floor is old, or from an event. Only the players who have it see it.
    .filter((item) => item.floor !== null || owned(item))
    .sort((a, b) => (a.floor ?? 0) - (b.floor ?? 0));
  return (
    <div className="grid grid-cols-1 gap-5">
      <h2 className="label">{t("shop.snacks")}</h2>
      <div className="card-grid">
        {snacks.map((item) => (
          <ItemCard key={item.id} item={item} game={game} />
        ))}
        <NameCard game={game} />
      </div>
      <h2 className="label">{t("shop.loot")}</h2>
      <div className="card-grid">
        {loot.map((item) => (
          <ItemCard key={item.id} item={item} game={game} />
        ))}
      </div>
      <p className="mt-2">{t("shop.gearHint")}</p>
      {(["weapon", "armor"] as const).map((kind) => (
        <Fragment key={kind}>
          <h2 className="label">{t(`shop.${kind}s`)}</h2>
          <div className="card-grid">
            {gear
              .filter((item) => item.kind === kind)
              .map((item) => (
                <ItemCard key={item.id} item={item} game={game} />
              ))}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
