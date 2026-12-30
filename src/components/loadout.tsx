"use client";

import { useLanguage } from "@/components/language-provider";
import { GearEffectLines } from "@/components/gear-details";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { formatNumber } from "@/i18n/number";
import { itemName } from "@/i18n/message";
import { equippedBonuses } from "@/lib/gear";
import type { GameSnapshot, Item } from "@/lib/types";

function Slot({ item, kind }: { item: Item | undefined; kind: "weapon" | "armor" }) {
  const { lang, t } = useLanguage();
  const empty = kind === "weapon" ? "strength" : "tee";
  const sprite = item && hasSprite(item.slug) ? item.slug : empty;
  return (
    <div className="gear-slot">
      <span className="sprite-tile">
        <PixelIcon name={sprite} size={36} />
      </span>
      <div className="min-w-0">
        <p className="muted text-sm">{t(`gear.${kind}`)}</p>
        <p className="font-semibold">
          {item ? itemName(lang, item) : t(kind === "weapon" ? "gear.noWeapon" : "gear.noArmor")}
        </p>
        {item ? <GearEffectLines item={item} /> : null}
      </div>
    </div>
  );
}

export function Loadout({ game }: { game: GameSnapshot }) {
  const { t } = useLanguage();
  const { profile, items } = game;
  const bonus = equippedBonuses(profile, items);
  const stats = [
    ["strength", bonus.str],
    ["defense", bonus.def],
    ["speed", bonus.spd],
    ["dexterity", bonus.dex],
  ] as const;
  return (
    <div className="grid gap-3">
      <Slot kind="weapon" item={items.find((row) => row.id === profile.equipped_weapon_id)} />
      <Slot kind="armor" item={items.find((row) => row.id === profile.equipped_armor_id)} />
      <div className="chips" role="group" aria-label={t("gear.bonus")}>
        {stats.map(([stat, value]) => (
          <span key={stat} className={`chip ${value ? "chip-mint" : ""}`}>
            {t(`stat.${stat}.abbr`)} +{formatNumber(value)}
          </span>
        ))}
      </div>
    </div>
  );
}
