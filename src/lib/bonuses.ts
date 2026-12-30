import type { Item, Profile } from "@/lib/types";

export function equippedBonuses(
  profile: Profile,
  items: Item[],
): { str: number; def: number; spd: number; dex: number } {
  const weapon = items.find((item) => item.id === profile.equipped_weapon_id);
  const armor = items.find((item) => item.id === profile.equipped_armor_id);
  return {
    str: (weapon?.str_bonus ?? 0) + (armor?.str_bonus ?? 0),
    def: (weapon?.def_bonus ?? 0) + (armor?.def_bonus ?? 0),
    spd: (weapon?.spd_bonus ?? 0) + (armor?.spd_bonus ?? 0),
    dex: (weapon?.dex_bonus ?? 0) + (armor?.dex_bonus ?? 0),
  };
}
