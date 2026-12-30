"use client";

import { useLanguage } from "@/components/language-provider";
import { GearEffectLines, UpgradeBadge } from "@/components/gear-details";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { formatNumber } from "@/i18n/number";
import { itemName } from "@/i18n/message";
import { equippedBonuses, wornPiece } from "@/lib/gear";
import { copiesOf } from "@/lib/items";
import type { GameSnapshot } from "@/lib/types";

function Slot({ id, kind, game }: { id: number | null; kind: "weapon" | "armor"; game: GameSnapshot }) {
  const { lang, t } = useLanguage();
  const item = game.items.find((row) => row.id === id);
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
          {item ? itemName(lang, item) : t(kind === "weapon" ? "gear.noWeapon" : "gear.noArmor")}{" "}
          {item ? <UpgradeBadge upgrades={copiesOf(game.inventory, item.id).upgrades} /> : null}
        </p>
        {item ? (
          <GearEffectLines
            effects={wornPiece(game.profile, game.items, game.inventory, item).effects}
          />
        ) : null}
      </div>
    </div>
  );
}

export function Loadout({ game }: { game: GameSnapshot }) {
  const { t } = useLanguage();
  const { profile, items, inventory } = game;
  const bonus = equippedBonuses(profile, items, inventory);
  const stats = [
    ["strength", bonus.str],
    ["defense", bonus.def],
    ["speed", bonus.spd],
    ["dexterity", bonus.dex],
  ] as const;
  return (
    <div className="grid gap-3">
      <Slot kind="weapon" id={profile.equipped_weapon_id} game={game} />
      <Slot kind="armor" id={profile.equipped_armor_id} game={game} />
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
