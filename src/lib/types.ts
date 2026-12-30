import type { Message } from "@/i18n/message";

export type ItemKind = "consumable" | "weapon" | "armor";

export type Item = {
  id: number;
  slug: string;
  name: string;
  name_zh: string;
  kind: ItemKind;
  price: number;
  description: string;
  energy_delta: number;
  happy_delta: number;
  life_delta: number;
  clears_hospital: boolean;
  clears_jail: boolean;
  str_bonus: number;
  def_bonus: number;
  spd_bonus: number;
  dex_bonus: number;
  min_level: number;
};

export type Boss = {
  id: number;
  floor: number;
  name: string;
  name_zh: string;
  hp: number;
  strength: number;
  defense: number;
  speed: number;
  dexterity: number;
  /** The first win pays these. Every later win pays the repeat ones. */
  cash_reward: number;
  xp_reward: number;
  job_title: string;
  repeat_cash_reward: number;
  repeat_xp_reward: number;
  /** How long the boss is away after a fight, won or lost. */
  wait_minutes: number;
};

export type Profile = {
  id: string;
  username: string;
  cash: number;
  xp: number;
  level: number;
  energy: number;
  energy_max: number;
  nerve: number;
  nerve_max: number;
  happy: number;
  happy_max: number;
  life: number;
  life_max: number;
  strength: number;
  defense: number;
  speed: number;
  dexterity: number;
  job_title: string;
  floor_unlocked: number;
  equipped_weapon_id: number | null;
  equipped_armor_id: number | null;
  energy_updated_at: string;
  nerve_updated_at: string;
  life_updated_at: string;
  jail_until: string | null;
  hospital_until: string | null;
  bathroom_ready_at: string | null;
  created_at: string;
  updated_at: string;
  /** Goes up on every change to the row. Saving needs the version that was loaded. */
  version: number;
  /** Which XP curve `xp` is on. See `toCurrentCurve`. */
  xp_curve: number;
  /** When each boss can be fought again, by floor. */
  boss_ready_at: Record<string, string>;
  /** Drinks used on `drinks_day`. Read them with `drinksLeft`. */
  drinks_today: number;
  drinks_day: string | null;
};

export type InventoryRow = {
  user_id: string;
  item_id: number;
  quantity: number;
};

export type ActionLog = {
  id: number;
  user_id: string;
  kind: string;
  message: string;
  created_at: string;
};

export type CrimeTier = "low" | "mid" | "high";

export type CrimeDef = {
  id: string;
  tier: CrimeTier;
  /** The player level that unlocks it. The server refuses anyone below it. */
  minLevel: number;
  nerveCost: number;
  /** Before the bonus from Excel Mastery and maximum Audacity. See `crimeChance`. */
  successChance: number;
  cashMin: number;
  cashMax: number;
  xp: number;
  failLife: number;
  /** Rolled only after a failure. */
  jailChance: number;
  jailMs: number;
};

export type TrainStat = "strength" | "defense" | "speed" | "dexterity";

export type GameSnapshot = {
  profile: Profile;
  items: Item[];
  inventory: InventoryRow[];
  bosses: Boss[];
  logs: ActionLog[];
  jailActive: boolean;
  hospitalActive: boolean;
  jailRemainingMs: number;
  hospitalRemainingMs: number;
  bathroomRemainingMs: number;
  serviceRoleReady: boolean;
  serverNow: number;
};

/** What an action changed, measured on the server. Only non-zero fields are set. */
export type ActionEffects = {
  cash?: number;
  xp?: number;
  energy?: number;
  nerve?: number;
  happy?: number;
  life?: number;
  stat?: { name: TrainStat; gain: number };
  levelUp?: { level: number; energy: number; nerve: number; happy: number; life: number };
  jailed?: boolean;
  hospitalized?: boolean;
  freed?: boolean;
  equipped?: boolean;
};

export type FightTurn = {
  actor: "player" | "boss";
  /** null when the attack missed. */
  damage: number | null;
  playerHp: number;
  bossHp: number;
};

export type FightReport = {
  floor: number;
  won: boolean;
  playerHp: number;
  playerHpMax: number;
  bossHpMax: number;
  turns: FightTurn[];
  log: Message[];
};

export type ActionResult = {
  ok: boolean;
  message: Message;
  /** False when the action ran but the player lost: caught, or beaten by a boss. */
  success?: boolean;
  effects?: ActionEffects;
  fight?: FightReport;
};
