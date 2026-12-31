import type { Message } from "@/i18n/message";
import type { Counts } from "@/lib/memo-counts";

/**
 * A perk is used up like a consumable. A valuable is only good for selling. A
 * keepsake works by being owned, while the event it comes from is on.
 */
export type ItemKind = "consumable" | "weapon" | "armor" | "perk" | "valuable" | "keepsake";

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";

/** What armor blocks. See `SIGNATURES`. */
export type SignatureType = "call" | "gossip" | "after-hours";

/** `bosses.signature`: what a boss may do on its turn instead of a normal hit. It never misses. */
export type Signature = {
  /** Chance per boss turn. */
  chance: number;
  /** What armor can block it. null means none can. */
  type: SignatureType | null;
  /** Share of the player's maximum Mental Health, for each hit. */
  damage: number;
  /** Several hits instead of one, each with its own chance to land. */
  hits?: { count: number; chance: number };
  /** Chance that the player loses their next turn. */
  lose_turn?: number;
  /** Part of the player's next hit comes back at them. */
  bounce?: boolean;
  /** Boss turns during which the player's DEF counts for less. */
  weaken?: number;
  /** Happy lost, once per fight. */
  happy?: number;
  /** Share of the player's cash each use takes, at most `max` at a time and `fight` in total. A win gives it back. */
  steal?: { share: number; max: number; fight: number };
  /** The player's next turn is skipped, does half damage, or is normal. */
  daze?: boolean;
  /** `damage` comes at the start of this many of the player's turns, not at once. */
  bleed?: number;
  /** A boss from Floor 1 up to this one uses its signature too. Then this boss still hits. */
  minions?: number;
};

/** `items.effects` of a perk. */
export type PerkEffects = {
  /** Share of maximum Mental Health it gives back. */
  life?: number;
  /** Share of maximum Happy it gives. */
  happy?: number;
  /** How many of the daily drinks it counts as, when that is not one. */
  drinks?: number;
  /** For this many hours, Coffee and Mental Health refill faster. */
  refill_hours?: number;
  /** One more full Audacity bar, to use within this many hours. */
  nerve_hours?: number;
};

/** `items.effects` of a keepsake. */
export type KeepsakeEffects = {
  /** Extra share of the cash from bosses and Slack Off. */
  cash?: number;
  /** One is thrown per fight. The first hit does this many times the damage. */
  throw?: number;
};

/** `items.effects` of gear. Chances and shares are from 0 to 1. */
export type GearEffects = {
  /** Chance that a hit does 1 damage. */
  jam?: number;
  /** Chance of a critical hit. */
  crit?: number;
  /** Replaces `crit` on the low floors. */
  crit_low?: number;
  /** Share of the boss's HP lost on each of its next few turns after a hit. */
  bleed?: number;
  /** Share of maximum Mental Health healed by a hit. */
  heal?: number;
  /** Extra share of damage on every hit. */
  splash?: number;
  /** Taken off the boss's chance to hit. */
  dodge?: number;
  /** Chance that the boss's first turn does nothing. */
  camo?: number;
  /** Signatures that do nothing at all. */
  block?: SignatureType[];
  /** Share of the boss's DEF that does not count. */
  pierce?: number;
  /** Floors whose boss has no DEF at all against this. */
  true_damage?: number[];
  /** Chance that a hit costs the boss its next turn. */
  stun?: number;
  /** Taken off the damage of the boss's normal hits. */
  soften?: number;
  /** Chance of HR Detention after every fight. */
  detention?: number;
  /** Share of an after-hours signature that hits the boss too, measured against its own HP. */
  reflect?: number;
  /** Bosses never hit critically. */
  no_crit?: boolean;
  /** Once per fight, the player comes back with this share of maximum Mental Health. */
  revive?: number;
  /** Cash for coming back, once per game day. */
  payout?: number;
  /** Takes its stats from the best other piece of its kind that the player has, or its effects too. */
  copy?: "stats" | "all";
  /** Extra share of its own STR on the low floors. */
  low_str?: number;
  /** Signatures that do half their damage. */
  halve?: SignatureType[];
};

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
  /** The boss that drops it, who has to be beaten to buy or wear it. */
  floor: number | null;
  rarity: Rarity | null;
  effects: GearEffects & PerkEffects & KeepsakeEffects;
  /** False for what the shop does not sell. */
  sold: boolean;
  /** Old gear only: what it turns into once that piece's floor is beaten. */
  replaced_by: number | null;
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
  /** What makes it a fair fight, without better gear. Only advice. */
  suggested_level: number;
  suggested_training: number;
  signature: Signature | null;
  /** Chance that a normal hit is critical. */
  crit: number;
};

/** What a player got from one event. The keys of `today`, `got` and `misses` are `EventDrop.slug`. */
export type EventTally = {
  /** The day the event started, so next year's starts from nothing. */
  from: string;
  /** The game day that `today` counts. */
  day: string;
  today: Record<string, number>;
  got: Record<string, number>;
  /** Wins since each drop last came. */
  misses: Record<string, number>;
};

/** What a used perk still does. */
export type Boosts = {
  /** Coffee and Mental Health refill faster between these two moments. */
  refill?: { from: string; until: string };
  /** Audacity left on top of the bar. */
  nerve?: { left: number; until: string };
};

export type Profile = {
  id: string;
  /** The display name the player chose. Before that it only fills the column: never show it. */
  username: string;
  /** What makes the name unique, or null until the player has chosen one. See `nameKey`. */
  name_key: string | null;
  /** When the player last used a New Name Card, or null. */
  renamed_at: string | null;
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
  /** Wins on each floor. */
  boss_wins: Record<string, number>;
  /** Wins since each piece of gear last dropped, by item id. */
  drop_misses: Record<string, number>;
  /** The last game day that gear paid for coming back in a fight. */
  payout_day: string | null;
  /** The last event that dropped something. Read it with `eventTally`. */
  event: Partial<EventTally>;
  boosts: Boosts;
  /** When each achievement was earned and paid, by its id. One date for each border. */
  achievements: Record<string, string[]>;
  /** What the memos add up to. null until an action has counted the old ones. */
  counts: Counts | null;
  /** The achievements on the desk, by id. */
  showcase: string[];
};

export type InventoryRow = {
  user_id: string;
  item_id: number;
  quantity: number;
  /** How many of them a boss dropped. The rest were bought or given. */
  dropped: number;
  /** How often the copy the player keeps was upgraded. */
  upgrades: number;
};

/** One change to the inventory, saved with the action that caused it. */
export type ItemChange = {
  id: number;
  delta: number;
  dropped?: boolean;
  /** The copy it takes goes into the one that is left. */
  upgraded?: boolean;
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
  upgraded?: boolean;
};

export type FighterSide = "player" | "boss";

/** Shown above the number when a turn is more than a plain hit or miss. */
export type FightWord =
  | "crit"
  | "jammed"
  | "bleed"
  | "bounced"
  | "stunned"
  | "fooled"
  | "blocked"
  | "slides"
  | "half"
  | "reflected"
  | "revived"
  | "thrown";

/** What is still active after a turn, and for how many turns. */
export type FightStatus = {
  stunned?: number;
  bounce?: number;
  dazed?: number;
  weak?: number;
  bleed?: number;
};

/** One step of the replay: a hit, a miss, or something that happens in between. */
export type FightTurn = {
  /** Who caused it. */
  actor: FighterSide;
  target: FighterSide;
  /** null when nothing was hit. */
  damage: number | null;
  word?: FightWord;
  /** A signature attack: the floor of the boss it belongs to. */
  signature?: number;
  /** Mental Health the player got back. */
  heal?: number;
  playerHp: number;
  bossHp: number;
  playerStatus: FightStatus;
  bossStatus: FightStatus;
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

/** The achievements an action earned, and the cash they paid together. */
export type Rewards = {
  /** `borders` is how many it has now. `upgraded` means it already had one. */
  earned: Array<{ id: string; borders: number; upgraded: boolean }>;
  cash: number;
  /** Credit for what the player did before achievements existed. */
  past?: boolean;
};

export type ActionResult = {
  ok: boolean;
  message: Message;
  /** False when the action ran but the player lost: caught, or beaten by a boss. */
  success?: boolean;
  effects?: ActionEffects;
  fight?: FightReport;
  /** On top of `effects`, which only has what the action itself did. */
  rewards?: Rewards;
};
