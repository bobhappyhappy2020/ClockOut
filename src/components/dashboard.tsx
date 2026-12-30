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
  { id: "desk", label: "Desk", icon: IconDesk },
  { id: "crimes", label: "Slack Off", icon: IconSlack },
  { id: "train", label: "Training", icon: IconTrain },
  { id: "boss", label: "Boss Ladder", icon: IconBoss },
  { id: "shop", label: "Pantry", icon: IconPantry },
] as const;

type AreaId = (typeof AREAS)[number]["id"];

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
      const result = await action();
      setNotice(result.message);
      setFightLog(result.fightLog ?? null);
    });
  }

  return (
    <div className="game-shell">
      <header className="status-strip">
        <div className="status-meta">
          <span className="status-brand">CLOCK OUT 打卡下班</span>
          <span className="status-chip">{profile.username}</span>
          <span className="status-chip">
            <IconCash /> ${profile.cash}
          </span>
          <span className="status-chip">
            L{profile.level} · {profile.xp} XP
          </span>
          <span className="status-chip">{profile.job_title}</span>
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
          <p className="side-nav-title">Areas</p>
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
                {entry.label}
              </button>
            );
          })}
        </nav>

        <main className="main-panel">
          <h1 className="panel-title">{area.label}</h1>
          {notice ? <p className="px-inset mb-2 p-2">{notice}</p> : null}

          {tab === "desk" ? (
            <section className="grid gap-3 md:grid-cols-[120px_1fr]">
              <div className="px-inset flex items-center justify-center p-2">
                <IconAvatar />
              </div>
              <div className="space-y-2">
                <p className="font-bold">
                  {profile.username} · {profile.job_title}
                </p>
                <p>
                  Desk Flip {profile.strength}
                  {bonus.str ? ` (+${bonus.str})` : ""} · Thick Skin {profile.defense}
                  {bonus.def ? ` (+${bonus.def})` : ""} · Alt-Tab {profile.speed}
                  {bonus.spd ? ` (+${bonus.spd})` : ""} · Excel {profile.dexterity}
                  {bonus.dex ? ` (+${bonus.dex})` : ""}
                </p>
                <p>
                  Weapon: {weapon ? `${weapon.name} (${weapon.name_zh})` : "Bare hands"} · Armor:{" "}
                  {armor ? `${armor.name} (${armor.name_zh})` : "Office tee"}
                </p>
                <p>Boss floor unlocked: {profile.floor_unlocked} / 5</p>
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
                  <ul className="px-inset max-h-56 overflow-auto p-2">
                    {logs.length === 0 ? <li>No memos yet. Go slack off.</li> : null}
                    {logs.map((log) => (
                      <li key={log.id} className="border-b border-[#d3e8ef] py-1 last:border-0">
                        {log.message}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          ) : null}

          {tab === "crimes" ? (
            <section className="space-y-2">
              <p>Spend Audacity (摸鱼值). Failed high-risk jobs can land you in HR Detention / PIP.</p>
              {CRIMES.map((crime) => (
                <article key={crime.id} className="px-inset p-2">
                  <div className="action-row">
                    <div>
                      <p className="font-bold">
                        T{crime.tier} {crime.name} · {crime.nameZh}
                      </p>
                      <p>{crime.blurb}</p>
                      <p className="text-[12px]">
                        Cost {crime.nerveCost} Audacity · ~{crime.successChance}% · $
                        {crime.cashMin}-{crime.cashMax} · {crime.xp} XP
                        {crime.jailChance ? ` · PIP risk ${crime.jailChance}%` : ""}
                      </p>
                    </div>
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
            <section className="space-y-2">
              <p>
                Each session costs 5 Coffee / Sanity. Higher Morale increases stat
                gains.
              </p>
              {(
                [
                  ["strength", "Desk Flip (STR)", profile.strength],
                  ["defense", "Thick Skin (DEF)", profile.defense],
                  ["speed", "Alt-Tab Reflex (SPD)", profile.speed],
                  ["dexterity", "Excel Mastery (DEX)", profile.dexterity],
                ] as Array<[TrainStat, string, number]>
              ).map(([stat, label, value]) => (
                <div key={stat} className="px-inset flex items-center justify-between p-2">
                  <span>
                    {label}: {value}
                  </span>
                  <button
                    className="px-btn px-btn-blue"
                    type="button"
                    disabled={pending || locked || !snapshot.serviceRoleReady}
                    onClick={() => run(() => trainStat(stat))}
                  >
                    Train
                  </button>
                </div>
              ))}
            </section>
          ) : null}

          {tab === "boss" ? (
            <section className="space-y-2">
              <p>
                Turn-based fights spend Coffee / Sanity. Losing all Mental Health
                sends you to the Burnout Ward. Winning unlocks the next floor.
              </p>
              {bosses.map((boss) => {
                const lockedFloor = boss.floor > profile.floor_unlocked;
                return (
                  <article key={boss.id} className="px-inset p-2">
                    <div className="action-row">
                      <div>
                        <p className="font-bold">
                          {boss.name} · {boss.name_zh}
                        </p>
                        <p className="text-[12px]">
                          HP {boss.hp} · STR {boss.strength} · DEF {boss.defense} · SPD{" "}
                          {boss.speed} · DEX {boss.dexterity} · Reward ${boss.cash_reward} /{" "}
                          {boss.xp_reward} XP · Cost {8 + boss.floor * 2} Coffee
                        </p>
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
                    </div>
                  </article>
                );
              })}
              {fightLog ? (
                <ol className="px-inset max-h-48 overflow-auto p-2">
                  {fightLog.map((line, index) => (
                    <li key={`${index}-${line}`}>{line}</li>
                  ))}
                </ol>
              ) : null}
            </section>
          ) : null}

          {tab === "shop" ? (
            <section className="space-y-3">
              <p>
                Buy consumables and gear. Desk Gadgets raise Morale when purchased.
                Fake MC ends Medical Leave. Efficient Pill ends HR Detention.
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                {items.map((item) => {
                  const owned = qty.get(item.id) ?? 0;
                  const equipped =
                    profile.equipped_weapon_id === item.id ||
                    profile.equipped_armor_id === item.id;
                  return (
                    <article key={item.id} className="px-inset p-2">
                      <p className="font-bold">
                        {item.name} · {item.name_zh}
                      </p>
                      <p>{item.description}</p>
                      <p className="text-[12px]">
                        ${item.price} · {item.kind}
                        {item.min_level > 1 ? ` · L${item.min_level}` : ""}
                        {owned ? ` · owned ${owned}` : ""}
                        {equipped ? " · equipped" : ""}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1">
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
              </div>
            </section>
          ) : null}
        </main>
      </div>

      <footer className="site-footer">
        打工人 · Floor {profile.floor_unlocked}
      </footer>
    </div>
  );
}
