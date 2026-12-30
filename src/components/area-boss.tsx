"use client";

import { fightBoss } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { LastFightButton } from "@/components/fight-modal";
import { useLanguage } from "@/components/language-provider";
import type { ReactNode } from "react";
import { formatNumber } from "@/i18n/number";
import { lockReason } from "@/lib/lock-reason";
import { DropChance, RarityBadge } from "@/components/gear-details";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import { type MessageKey, bossName, itemName, jobTitle } from "@/i18n/message";
import {
  bossReward,
  bossWaitMs,
  hasBeaten,
  isPromotion,
  trainedPoints,
} from "@/lib/bosses";
import { fightCost } from "@/lib/costs";
import { FLOOR_LOOT } from "@/lib/gear";
import { describeSignature, percent } from "@/lib/fight-rules";
import { formatMs } from "@/lib/format-ms";
import type { Boss, GameSnapshot, Item } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

function SignatureNote({ boss }: { boss: Boss }) {
  const { t, render } = useLanguage();
  const { signature } = boss;
  if (!signature) return null;
  return (
    <div className="callout">
      <p className="label">{t("boss.signature", { n: percent(signature.chance) })}</p>
      <p className="font-semibold">{t(`boss.${boss.floor}.quote` as MessageKey)}</p>
      <p>
        {render(describeSignature(signature))}{" "}
        <span className="muted">
          {t("boss.type", { type: t(`boss.type.${signature.type ?? "none"}`) })}
        </span>
      </p>
    </div>
  );
}

export function Drop({ sprite, name, children }: { sprite: string; name: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="sprite-tile">
        <PixelIcon name={hasSprite(sprite) ? sprite : "shop"} size={36} />
      </span>
      <span className="min-w-0">
        <span className="mb-1 block font-semibold">{name}</span>
        {children}
      </span>
    </li>
  );
}

function Drops({ boss, game }: { boss: Boss; game: GameSnapshot }) {
  const { lang, t } = useLanguage();
  const bySlug = (slug: string): Item | undefined => game.items.find((item) => item.slug === slug);
  return (
    <div>
      <h3 className="label mb-2">{t("boss.drops")}</h3>
      <ul className="grid gap-3 text-sm">
        {game.items.map((item) => {
          const { rarity } = item;
          if (item.floor !== boss.floor || !rarity) return null;
          return (
            <Drop key={item.id} sprite={item.slug} name={itemName(lang, item)}>
              <RarityBadge rarity={rarity} />{" "}
              <span className="muted">
                <DropChance item={{ ...item, rarity }} profile={game.profile} />
              </span>
            </Drop>
          );
        })}
        {(FLOOR_LOOT[boss.floor] ?? []).map((loot) => {
          const chance = <span className="muted">{t("loot.chance", { n: percent(loot.chance) })}</span>;
          if ("cash" in loot) {
            const name = t("loot.cash", { loot: t(loot.name), cash: loot.cash });
            return <Drop key={loot.name} sprite="cash" name={name}>{chance}</Drop>;
          }
          const item = bySlug(loot.item);
          return item ? (
            <Drop key={loot.item} sprite={item.slug} name={itemName(lang, item)}>{chance}</Drop>
          ) : null;
        })}
      </ul>
    </div>
  );
}

export function AreaBoss({ game }: { game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { profile, bosses } = game;
  const locked = lockReason(game);

  return (
    <div className="card-grid">
      {bosses.map((boss) => {
        const cost = fightCost(boss.floor);
        const lockedFloor = boss.floor > profile.floor_unlocked;
        const cleared = hasBeaten(profile, boss.floor);
        const reward = bossReward(profile, boss);
        const wait = bossWaitMs(profile, boss.floor, game.now);
        const name = bossName(lang, boss);
        const sprite = `boss-${boss.floor}`;
        const reason = lockedFloor
          ? t("reason.floor", { n: boss.floor - 1 })
          : locked
            ? t(locked)
            : wait
              ? t("reason.bossWait", { time: formatMs(wait) })
              : profile.energy < cost
                ? t("reason.energy", { need: cost, have: profile.energy })
                : null;
        const stats = [
          [t("stat.hp"), boss.hp],
          [t("stat.strength.abbr"), boss.strength],
          [t("stat.defense.abbr"), boss.defense],
          [t("stat.speed.abbr"), boss.speed],
          [t("stat.dexterity.abbr"), boss.dexterity],
        ] as const;
        return (
          <article
            key={boss.id}
            className="card action-card boss-card"
            data-locked={lockedFloor}
            data-current={!lockedFloor && !cleared}
          >
            <header>
              <span className="sprite-tile sprite-tile-xl">
                <PixelIcon name={hasSprite(sprite) ? sprite : "boss"} size={64} />
              </span>
              <div className="min-w-0 grow">
                <div className="mb-1 flex flex-wrap gap-2">
                  <span className="badge badge-yellow">{t("boss.floor", { floor: boss.floor })}</span>
                  <span
                    className={`badge ${cleared ? "badge-mint" : lockedFloor ? "" : "badge-pink"}`}
                  >
                    {t(cleared ? "boss.cleared" : lockedFloor ? "boss.locked" : "boss.current")}
                  </span>
                </div>
                <h2 className="card-title">{name}</h2>
              </div>
            </header>
            {cleared || isPromotion(profile, boss, bosses) ? (
              <p className="card-blurb">
                {t("boss.promotes", { job: jobTitle(lang, boss.job_title) })}
              </p>
            ) : null}
            <dl className="boss-stats">
              {stats.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="digits">{formatNumber(value)}</dd>
                </div>
              ))}
            </dl>
            {cleared ? null : (
              <p className="text-sm">
                {t("boss.suggested", {
                  level: boss.suggested_level,
                  training: boss.suggested_training,
                  have: profile.level,
                  points: trainedPoints(profile),
                })}
              </p>
            )}
            <SignatureNote boss={boss} />
            <Drops boss={boss} game={game} />
            <div className="chips">
              <span className="chip chip-blue">
                <PixelIcon name="coffee" size={18} />
                {t("boss.cost", { n: cost })}
              </span>
              <span className="chip chip-yellow">
                <PixelIcon name="cash" size={18} />
                {t(cleared ? "boss.repeatWin" : "boss.firstWin", { n: reward.cash })}
              </span>
              <span className="chip chip-blue">
                <PixelIcon name="xp" size={18} />
                {t("crime.xp", { n: reward.xp })}
              </span>
              <span className="chip">
                <PixelIcon name="clock" size={18} />
                {t("boss.wait", { n: boss.wait_minutes / 60 })}
              </span>
            </div>
            <div className="card-actions">
              <ActionButton
                id={`boss:${boss.floor}/fight`}
                tone="pink"
                label={t("boss.fight")}
                description={name}
                reason={reason}
                action={() => fightBoss(boss.floor)}
              />
              <ActionFeedback scope={`boss:${boss.floor}`} />
              <LastFightButton floor={boss.floor} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
