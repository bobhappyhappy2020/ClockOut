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
  IconCash,
  IconCoffee,
  IconHappy,
  IconLife,
  IconNerve,
  IconStart,
} from "@/components/pixel-icons";
import { CRIMES } from "@/lib/crimes";
import { equippedBonuses } from "@/lib/bonuses";
import type { ActionResult, GameSnapshot, TrainStat } from "@/lib/types";

const TABS = [
  { id: "desk", label: "Desk" },
  { id: "crimes", label: "Slack Off" },
  { id: "train", label: "Training" },
  { id: "boss", label: "Boss Ladder" },
  { id: "shop", label: "Pantry & Gear" },
] as const;

type TabId = (typeof TABS)[number]["id"];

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
    <div className="min-w-[140px] flex-1">
      <div className="mb-0.5 flex justify-between gap-2 text-[11px]">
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
  const [tab, setTab] = useState<TabId>("desk");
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

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const result = await action();
      setNotice(result.message);
      setFightLog(result.fightLog ?? null);
    });
  }

  return (
    <div className="win-desktop flex min-h-screen flex-col">
      <header className="win-window m-2 mb-0 p-2">
        <div className="win-titlebar mb-2 flex items-center justify-between px-2 py-1">
          <span>CLOCK OUT 打卡下班 — {profile.username}</span>
          <form action={signOutAction}>
            <button className="win-btn py-0 text-black" type="submit">
              Clock out
            </button>
          </form>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <IconCash /> ${profile.cash}
          </span>
          <span>
            L{profile.level} · {profile.xp} XP
          </span>
          <span>{profile.job_title}</span>
          {snapshot.jailActive ? (
            <Countdown remainingMs={snapshot.jailRemainingMs} label="HR Detention" />
          ) : null}
          {snapshot.hospitalActive ? (
            <Countdown remainingMs={snapshot.hospitalRemainingMs} label="Burnout Ward" />
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-3">
          <div className="flex min-w-[160px] flex-1 items-center gap-1">
            <IconCoffee />
            <Bar label="Coffee / Sanity 精力" value={profile.energy} max={profile.energy_max} color="#3a6ea5" />
          </div>
          <div className="flex min-w-[160px] flex-1 items-center gap-1">
            <IconNerve />
            <Bar label="Audacity 摸鱼值" value={profile.nerve} max={profile.nerve_max} color="#6b3fa0" />
          </div>
          <div className="flex min-w-[160px] flex-1 items-center gap-1">
            <IconHappy />
            <Bar label="Morale 快乐" value={profile.happy} max={profile.happy_max} color="#c0a000" />
          </div>
          <div className="flex min-w-[160px] flex-1 items-center gap-1">
            <IconLife />
            <Bar label="Mental Health 心态/血压" value={profile.life} max={profile.life_max} color="#b00000" />
          </div>
        </div>
        {!snapshot.serviceRoleReady ? (
          <p className="mt-2 win-inset p-2">
            SUPABASE_SERVICE_ROLE_KEY is missing. You can look around, but crimes,
            training, fights, and the shop stay locked until the server-only key is set.
          </p>
        ) : null}
      </header>

      <main className="win-window m-2 flex-1 p-2">
        <div className="mb-2 flex flex-wrap gap-1 border-b-2 border-[#808080] pb-0">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="win-tab"
              data-active={tab === entry.id}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>

        {notice ? <p className="win-inset mb-2 p-2">{notice}</p> : null}

        {tab === "desk" ? (
          <section className="grid gap-3 md:grid-cols-[120px_1fr]">
            <div className="win-inset flex items-center justify-center p-2">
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
                className="win-btn"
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
                <ul className="win-inset max-h-56 overflow-auto p-2">
                  {logs.length === 0 ? <li>No memos yet. Go slack off.</li> : null}
                  {logs.map((log) => (
                    <li key={log.id} className="border-b border-[#dfdfdf] py-1 last:border-0">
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
              <article key={crime.id} className="win-inset p-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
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
                    className="win-btn"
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
              <div key={stat} className="win-inset flex items-center justify-between p-2">
                <span>
                  {label}: {value}
                </span>
                <button
                  className="win-btn"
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
                <article key={boss.id} className="win-inset p-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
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
                      className="win-btn"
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
              <ol className="win-inset max-h-48 overflow-auto p-2">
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
                  <article key={item.id} className="win-inset p-2">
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
                        className="win-btn"
                        type="button"
                        disabled={pending || !snapshot.serviceRoleReady}
                        onClick={() => run(() => buyItem(item.id))}
                      >
                        Buy
                      </button>
                      {item.kind === "consumable" ? (
                        <button
                          className="win-btn"
                          type="button"
                          disabled={pending || owned < 1 || !snapshot.serviceRoleReady}
                          onClick={() => run(() => consumeItem(item.id))}
                        >
                          Use
                        </button>
                      ) : (
                        <button
                          className="win-btn"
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

      <footer className="win-taskbar mt-auto flex items-center justify-between px-2 py-1">
        <span className="win-btn inline-flex items-center gap-1 py-0.5">
          <IconStart /> Start
        </span>
        <span className="win-inset px-2 py-0.5">打工人 · Floor {profile.floor_unlocked}</span>
      </footer>
    </div>
  );
}
