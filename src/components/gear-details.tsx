"use client";

import { useLanguage } from "@/components/language-provider";
import { describeEffects } from "@/lib/fight-rules";
import type { Item, Rarity } from "@/lib/types";

const RARITY_BADGE: Record<Rarity, string> = {
  common: "",
  uncommon: "badge-mint",
  rare: "badge-blue",
};

export function RarityBadge({ rarity }: { rarity: Rarity }) {
  const { t } = useLanguage();
  return <span className={`badge ${RARITY_BADGE[rarity]}`}>{t(`gear.rarity.${rarity}`)}</span>;
}

/** What a piece does besides its stats, one line each. */
export function GearEffectLines({ item }: { item: Item }) {
  const { render } = useLanguage();
  return describeEffects(item.effects).map((note) => (
    <p key={note.key + (note.params?.type ?? "")} className="text-sm">
      {render(note)}
    </p>
  ));
}
