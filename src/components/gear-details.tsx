"use client";

import { useLanguage } from "@/components/language-provider";
import { describeEffects, percent } from "@/lib/fight-rules";
import { DROP_RATES, winsUntilSure } from "@/lib/gear";
import type { Item, Profile, Rarity } from "@/lib/types";

const RARITY_BADGE: Record<Rarity, string> = {
  common: "",
  uncommon: "badge-mint",
  rare: "badge-blue",
  epic: "badge-pink",
  legendary: "badge-yellow",
  mythic: "badge-mythic",
};

export function RarityBadge({ rarity }: { rarity: Rarity }) {
  const { t } = useLanguage();
  return <span className={`badge ${RARITY_BADGE[rarity]}`}>{t(`gear.rarity.${rarity}`)}</span>;
}

/** How often the copy the player keeps was upgraded. */
export function UpgradeBadge({ upgrades }: { upgrades: number }) {
  const { t } = useLanguage();
  if (!upgrades) return null;
  return <span className="badge badge-yellow">{t("gear.upgraded", { n: upgrades })}</span>;
}

/** How likely the next win is to drop it. */
export function DropChance({ item, profile }: { item: Item & { rarity: Rarity }; profile: Profile }) {
  const { t } = useLanguage();
  const wins = winsUntilSure(profile, item);
  if (wins === 1) return t("gear.dropSure");
  return t("gear.dropChance", { n: percent(DROP_RATES[item.rarity].chance), wins });
}

/** What an item does besides its stats, one line each. */
export function GearEffectLines({ effects }: Pick<Item, "effects">) {
  const { render } = useLanguage();
  return describeEffects(effects).map((note) => (
    <p key={note.key + (note.params?.type ?? "")} className="text-sm">
      {render(note)}
    </p>
  ));
}
