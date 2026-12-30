"use client";

import { useMemo, useState, useTransition } from "react";
import {
  buyItem,
  commitCrime,
  equipItem,
  fightBoss,
  signOutAction,
  consumeItem,
  takeBathroomBreak,
  trainStat,
} from "@/app/actions";
import { Countdown } from "@/components/countdown";
import {
  IconAvatar,
  IconBoss,
  IconCash,
  IconCoffee,
  IconDesk,
  IconHappy,
  IconLife,
  IconNerve,
  IconPantry,
  IconSlack,
  IconTrain,
} from "@/components/pixel-icons";
import { CRIMES } from "@/lib/crimes";
import { equippedBonuses } from "@/lib/bonuses";
import type { ActionResult, GameSnapshot, TrainStat } from "@/lib/types";

const AREAS = [
  { id: "desk", label: "Desk", hint: "Cubicle and memos", icon: IconDesk },
  { id: "crimes", label: "Slack Off", hint: "Spend Audacity", icon: IconSlack },
  { id: "train", label: "Training", hint: "Raise office stats", icon: IconTrain },
  { id: "boss", label: "Boss Ladder", hint: "Floor fights", icon: IconBoss },
  { id: "shop", label: "Pantry", hint: "Snacks and gear", icon: IconPantry },
] as const;

type AreaId = (typeof AREAS)[number]["id"];

const AREA_BLURB: Record<AreaId, string> = {
  desk: "Your save file, loadout, and the last few office memos.",
  crimes: "Spend Audacity (摸鱼值). Failed high-risk jobs can land you in HR Detention / PIP.",
  train: "Each session costs 5 Coffee / Sanity. Higher Morale increases stat gains.",
  boss: "Turn-based fights spend Coffee / Sanity. Winning unlocks the next floor.",
  shop: "Buy consumables and gear. Desk Gadgets raise Morale. Fake MC and Efficient Pill clear timers.",
};

function Bar({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="bar-block">
      <div className="bar-label">
        <span>{label}</span>
        <span>
          {value}/{max}
        </span>
      </div>
      <div className="bar-track">
        <div className="h-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

export function Dashboard({ snapshot }: { snapshot: GameSnapshot }) {
  const { profile, items, inventory, bosses, logs } = snapshot;
  const [tab, setTab] = useState<AreaId>("desk");
  const [notice, setNotice] = useState<string | null>(null);
  const [fightLog, setFightLog] = useState<string[] | null>(null);
  const [pending, startTransition] = useTransition();

  const qty = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of inventory) map.set(row.item_id, row.quantity);
    return map;
  }, [inventory]);

  const weapon = items.find((item) => item.id === profile.equipped_weapon_id);
  const armor = items.find((item) => item.id === profile.equipped_armor_id);
  const bonus = equippedBonuses(profile, items);
  const locked = snapshot.jailActive || snapshot.hospitalActive;
  const area = AREAS.find((entry) => entry.id === tab) ?? AREAS[0];

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      try {
        const result = await action();
        setNotice(result.message);
        setFightLog(result.fightLog ?? null);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Action failed.");
        setFightLog(null);
      }
    });
  }

  return (
    <div className="game-shell">
      <header className="hud">
        <div className="hud-top">
          <span className="status-brand">CLOCK OUT 打卡下班</span>
          <span className="status-chip">{profile.username}</span>
          <span className="status-chip">
            <IconCash /> ${profile.cash}
          </span>
          <span className="status-chip">
            L{profile.level} · {profile.xp} XP
          </span>
          <span className="status-chip">{profile.job_title}</span>
          <span className="status-chip">Floor {profile.floor_unlocked}/5</span>
          {snapshot.jailActive ? (
            <Countdown remainingMs={snapshot.jailRemainingMs} label="HR Detention" />
          ) : null}
          {snapshot.hospitalActive ? (
            <Countdown remainingMs={snapshot.hospitalRemainingMs} label="Burnout Ward" />
          ) : null}
          <form action={signOutAction} className="ml-auto">
            <button className="px-btn px-btn-pink py-0" type="submit">
              Clock out
            </button>
          </form>
        </div>
        <div className="status-bars">
          <div className="flex items-center gap-1">
            <IconCoffee />
            <Bar
              label="Coffee / Sanity 精力"
              value={profile.energy}
              max={profile.energy_max}
              color="#118AB2"
            />
          </div>
          <div className="flex items-center gap-1">
            <IconNerve />
            <Bar
              label="Audacity 摸鱼值"
              value={profile.nerve}
              max={profile.nerve_max}
              color="#EF476F"
            />
          </div>
          <div className="flex items-center gap-1">
            <IconHappy />
            <Bar
              label="Morale 快乐"
              value={profile.happy}
              max={profile.happy_max}
              color="#FFD166"
            />
          </div>
          <div className="flex items-center gap-1">
            <IconLife />
            <Bar
              label="Mental Health 心态/血压"
              value={profile.life}
              max={profile.life_max}
              color="#06D6A0"
            />
          </div>
        </div>
        {!snapshot.serviceRoleReady ? (
          <p className="px-inset mt-2 p-2">
            SUPABASE_SERVICE_ROLE_KEY is missing. You can look around, but crimes,
            training, fights, and the shop stay locked until the server-only key is set.
          </p>
        ) : null}
      </header>

      <div className="game-body">
        <nav className="side-nav" aria-label="Game areas">
          <p className="side-nav-title">Office map</p>
          {AREAS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                type="button"
                data-active={tab === entry.id}
                onClick={() => setTab(entry.id)}
              >
                <Icon />
                <span>
                  {entry.label}
                  <small>{entry.hint}</small>
                </span>
              </button>
            );
          })}
        </nav>

        <main className="main-panel">
          <div className="panel-banner">
            <div>
              <h1>{area.label}</h1>
              <p>{AREA_BLURB[tab]}</p>
            </div>
            {locked ? <span className="timer-chip">Actions locked</span> : null}
          </div>
          {notice ? <p className="px-inset mb-2 p-2">{notice}</p> : null}

          {tab === "desk" ? (
            <section className="desk-grid">
              <div className="portrait-frame">
                <IconAvatar />
                <strong>{profile.username}</strong>
                <span>{profile.job_title}</span>
              </div>
              <div className="space-y-2">
                <div className="stat-grid">
                  <div className="stat-tile">
                    Desk Flip
                    <strong>
                      {profile.strength}
                      {bonus.str ? ` +${bonus.str}` : ""}
                    </strong>
                  </div>
                  <div className="stat-tile">
                    Thick Skin
                    <strong>
                      {profile.defense}
                      {bonus.def ? ` +${bonus.def}` : ""}
                    </strong>
                  </div>
                  <div className="stat-tile">
                    Alt-Tab
                    <strong>
                      {profile.speed}
                      {bonus.spd ? ` +${bonus.spd}` : ""}
                    </strong>
                  </div>
                  <div className="stat-tile">
                    Excel
                    <strong>
                      {profile.dexterity}
                      {bonus.dex ? ` +${bonus.dex}` : ""}
                    </strong>
                  </div>
                </div>
                <div className="chip-row">
                  <span className="chip chip-blue">
                    Weapon: {weapon ? `${weapon.name} (${weapon.name_zh})` : "Bare hands"}
                  </span>
                  <span className="chip chip-mint">
                    Armor: {armor ? `${armor.name} (${armor.name_zh})` : "Office tee"}
                  </span>
                  <span className="chip chip-yellow">
                    Boss floor {profile.floor_unlocked} / 5
                  </span>
                </div>
                <button
                  className="px-btn px-btn-yellow"
                  type="button"
                  disabled={pending || snapshot.bathroomRemainingMs > 0}
                  onClick={() => run(() => takeBathroomBreak())}
                >
                  Long bathroom break
                </button>
                {snapshot.bathroomRemainingMs > 0 ? (
                  <Countdown remainingMs={snapshot.bathroomRemainingMs} label="Stall occupied" />
                ) : null}
                <div>
                  <p className="mb-1 font-bold">Recent memos</p>
                  <ul className="px-inset memo-list p-2">
                    {logs.length === 0 ? <li>No memos yet. Go slack off.</li> : null}
                    {logs.map((log) => (
                      <li key={log.id}>{log.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          ) : null}

          {tab === "crimes" ? (
            <section className="card-grid">
              {CRIMES.map((crime) => (
                <article key={crime.id} className="job-card">
                  <header>
                    <div>
                      <p className="font-bold">
                        {crime.name} · {crime.nameZh}
                      </p>
                      <p>{crime.blurb}</p>
                    </div>
                    <span className="tier-badge">T{crime.tier}</span>
                  </header>
                  <div className="meter" title={`${crime.successChance}% success`}>
                    <span style={{ width: `${crime.successChance}%` }} />
                  </div>
                  <div className="chip-row">
                    <span className="chip chip-pink">{crime.nerveCost} Audacity</span>
                    <span className="chip chip-mint">~{crime.successChance}%</span>
                    <span className="chip chip-yellow">
                      ${crime.cashMin}-{crime.cashMax}
                    </span>
                    <span className="chip chip-blue">{crime.xp} XP</span>
                    {crime.jailChance ? (
                      <span className="chip chip-pink">PIP {crime.jailChance}%</span>
                    ) : null}
                  </div>
                  <div className="mt-2">
                    <button
                      className="px-btn px-btn-pink"
                      type="button"
                      disabled={pending || locked || !snapshot.serviceRoleReady}
                      onClick={() => run(() => commitCrime(crime.id))}
                    >
                      Do it
                    </button>
                  </div>
                </article>
              ))}
            </section>
          ) : null}

          {tab === "train" ? (
            <section className="card-grid">
              {(
                [
                  ["strength", "Desk Flip (STR)", profile.strength, bonus.str, "#EF476F"],
                  ["defense", "Thick Skin (DEF)", profile.defense, bonus.def, "#118AB2"],
                  ["speed", "Alt-Tab Reflex (SPD)", profile.speed, bonus.spd, "#FFD166"],
                  ["dexterity", "Excel Mastery (DEX)", profile.dexterity, bonus.dex, "#06D6A0"],
                ] as Array<[TrainStat, string, number, number, string]>
              ).map(([stat, label, value, extra, color]) => (
                <article key={stat} className="gym-card">
                  <p className="font-bold">{label}</p>
                  <p className="text-[22px] font-bold" style={{ color }}>
                    {value}
                    {extra ? ` +${extra}` : ""}
                  </p>
                  <div className="meter">
                    <span
                      style={{
                        width: `${Math.min(100, value * 6)}%`,
                        background: color,
                      }}
                    />
                  </div>
                  <div className="chip-row mb-2">
                    <span className="chip chip-blue">Cost 5 Coffee</span>
                    <span className="chip chip-yellow">Morale scales gains</span>
                  </div>
                  <button
                    className="px-btn px-btn-blue"
                    type="button"
                    disabled={pending || locked || !snapshot.serviceRoleReady}
                    onClick={() => run(() => trainStat(stat))}
                  >
                    Train
                  </button>
                </article>
              ))}
            </section>
          ) : null}

          {tab === "boss" ? (
            <section className="space-y-2">
              <div className="boss-grid">
                {bosses.map((boss) => {
                  const lockedFloor = boss.floor > profile.floor_unlocked;
                  return (
                    <article key={boss.id} className="fight-card">
                      <header>
                        <div>
                          <p className="font-bold">
                            {boss.name} · {boss.name_zh}
                          </p>
                          <p className="text-[12px]">{boss.job_title}</p>
                        </div>
                        <span className="floor-badge">F{boss.floor}</span>
                      </header>
                      <div className="chip-row my-2">
                        <span className="chip">HP {boss.hp}</span>
                        <span className="chip">STR {boss.strength}</span>
                        <span className="chip">DEF {boss.defense}</span>
                        <span className="chip">SPD {boss.speed}</span>
                        <span className="chip">DEX {boss.dexterity}</span>
                      </div>
                      <div className="chip-row mb-2">
                        <span className="chip chip-yellow">${boss.cash_reward}</span>
                        <span className="chip chip-blue">{boss.xp_reward} XP</span>
                        <span className="chip chip-mint">{8 + boss.floor * 2} Coffee</span>
                      </div>
                      <button
                        className="px-btn px-btn-pink"
                        type="button"
                        disabled={
                          pending || locked || lockedFloor || !snapshot.serviceRoleReady
                        }
                        onClick={() => run(() => fightBoss(boss.floor))}
                      >
                        {lockedFloor ? "Locked" : "Fight"}
                      </button>
                    </article>
                  );
                })}
              </div>
              {fightLog ? (
                <ol className="px-inset memo-list max-h-48 p-2">
                  {fightLog.map((line, index) => (
                    <li key={`${index}-${line}`}>{line}</li>
                  ))}
                </ol>
              ) : null}
            </section>
          ) : null}

          {tab === "shop" ? (
            <section className="item-grid">
              {items.map((item) => {
                const owned = qty.get(item.id) ?? 0;
                const equipped =
                  profile.equipped_weapon_id === item.id ||
                  profile.equipped_armor_id === item.id;
                return (
                  <article key={item.id} className="item-card">
                    <header>
                      <p className="font-bold">
                        {item.name} · {item.name_zh}
                      </p>
                      <span className="kind-badge">{item.kind}</span>
                    </header>
                    <p>{item.description}</p>
                    <div className="chip-row my-2">
                      <span className="chip chip-yellow">${item.price}</span>
                      {item.min_level > 1 ? (
                        <span className="chip chip-blue">L{item.min_level}</span>
                      ) : null}
                      {owned ? <span className="chip chip-mint">owned {owned}</span> : null}
                      {equipped ? <span className="chip chip-pink">equipped</span> : null}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button
                        className="px-btn px-btn-mint"
                        type="button"
                        disabled={pending || !snapshot.serviceRoleReady}
                        onClick={() => run(() => buyItem(item.id))}
                      >
                        Buy
                      </button>
                      {item.kind === "consumable" ? (
                        <button
                          className="px-btn px-btn-yellow"
                          type="button"
                          disabled={pending || owned < 1 || !snapshot.serviceRoleReady}
                          onClick={() => run(() => consumeItem(item.id))}
                        >
                          Use
                        </button>
                      ) : (
                        <button
                          className="px-btn px-btn-blue"
                          type="button"
                          disabled={pending || owned < 1 || equipped || !snapshot.serviceRoleReady}
                          onClick={() => run(() => equipItem(item.id))}
                        >
                          Equip
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          ) : null}
        </main>

        <aside className="status-rail">
          <div className="rail-card">
            <p className="rail-title">Shift status</p>
            <p>{locked ? "Locked out of jobs, training, and fights." : "On the clock."}</p>
            {snapshot.jailActive ? (
              <Countdown remainingMs={snapshot.jailRemainingMs} label="HR Detention" />
            ) : null}
            {snapshot.hospitalActive ? (
              <Countdown remainingMs={snapshot.hospitalRemainingMs} label="Burnout Ward" />
            ) : null}
            {snapshot.bathroomRemainingMs > 0 ? (
              <Countdown remainingMs={snapshot.bathroomRemainingMs} label="Stall occupied" />
            ) : null}
          </div>
          <div className="rail-card">
            <p className="rail-title">Loadout</p>
            <p>Weapon: {weapon ? weapon.name : "Bare hands"}</p>
            <p>Armor: {armor ? armor.name : "Office tee"}</p>
            <p>
              Bonus STR {bonus.str} · DEF {bonus.def} · SPD {bonus.spd} · DEX {bonus.dex}
            </p>
          </div>
          <div className="rail-card">
            <p className="rail-title">Latest memo</p>
            <p>{logs[0]?.message ?? "No memos yet. Go slack off."}</p>
          </div>
        </aside>
      </div>

      <footer className="site-footer">
        <span>打工人 · Floor {profile.floor_unlocked}</span>
        <span>Coffee {profile.energy}/{profile.energy_max} · Audacity {profile.nerve}/{profile.nerve_max}</span>
      </footer>
    </div>
  );
}
