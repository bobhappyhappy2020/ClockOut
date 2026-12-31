"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { chooseShowcase } from "@/app/actions";
import { RarityBadge } from "@/components/gear-details";
import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon } from "@/components/pixel-icons";
import { toErrorMessage } from "@/i18n/errors";
import type { MessageKey } from "@/i18n/message";
import { formatDate, formatTime } from "@/i18n/time";
import {
  ACHIEVEMENTS,
  CASH,
  GROUPS,
  SHOWCASE_SIZE,
  TIERS,
  type Achievement,
  type Tier,
  achievementName,
  achievementSprite,
  findAchievement,
  tierOf,
} from "@/lib/achievements";
import { dayStart, gameDay } from "@/lib/game-day";
import type { ActionResult, Profile, Rewards } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

const MINUTE_MS = 60_000;

/** One, two or three blocks, so nobody has to tell the metals apart by color. */
function TierBadge({ tier }: { tier: Tier }) {
  const { t } = useLanguage();
  return (
    <span className="badge badge-tier" data-tier={tier}>
      <span className="pips" aria-hidden="true">
        {TIERS.map((known, index) => (
          <i key={known} data-on={index <= TIERS.indexOf(tier)} />
        ))}
      </span>
      {t(`ach.tier.${tier}`)}
    </span>
  );
}

/** An achievement has a rarity or a border, never both. */
function Tag({ achievement, tier }: { achievement: Achievement; tier?: Tier }) {
  if (achievement.rarity) return <RarityBadge rarity={achievement.rarity} />;
  return tier ? <TierBadge tier={tier} /> : null;
}

/** The spots on the desk, with the empty ones. */
function Showcase({ ids, earned }: { ids: string[]; earned: Profile["achievements"] }) {
  const { t } = useLanguage();
  // One the game no longer has leaves its spot empty.
  const shown = ids.flatMap((id) => findAchievement(id) ?? []);
  return (
    <ul className="showcase">
      {Array.from({ length: SHOWCASE_SIZE }, (_, spot) => {
        const achievement = shown[spot];
        if (!achievement) {
          return (
            <li key={spot} data-empty="true">
              <PixelIcon name="plus" size={24} />
              <span className="showcase-text muted">{t("ach.empty")}</span>
            </li>
          );
        }
        const tier = tierOf(achievement, earned[achievement.id]?.length ?? 0);
        return (
          <li key={achievement.id} data-tier={tier}>
            <PixelIcon name={achievementSprite(achievement, tier)} size={48} />
            <span className="showcase-text">
              <strong>{t(achievementName(achievement, tier))}</strong>
              <Tag achievement={achievement} tier={tier} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One line of the full list. */
function Row({
  achievement,
  game,
  onDesk,
  full,
  onToggle,
}: {
  achievement: Achievement;
  game: LiveSnapshot;
  onDesk: boolean;
  /** No spot is free. */
  full: boolean;
  onToggle: () => void;
}) {
  const { lang, t } = useLanguage();
  const { id, goals, rarity, says = {} } = achievement;
  const dates = game.profile.achievements[id] ?? [];
  const earned = dates.length > 0;
  const tier = tierOf(achievement, dates.length);
  const secret = achievement.group === "secret" && !earned;
  const name = t(secret ? "ach.secret" : achievementName(achievement, tier));
  const next = secret ? undefined : goals[dates.length];
  const nextTier = rarity ? undefined : TIERS[dates.length];
  const clock = (minutes = 0) =>
    formatTime(lang, dayStart(gameDay(game.now)) + minutes * MINUTE_MS);
  const how = {
    n: says.n ?? goals[dates.length] ?? goals[goals.length - 1],
    from: clock(says.from),
    until: clock(says.until),
  };
  const blocked = full && !onDesk;
  return (
    <li data-locked={!earned}>
      <span className="sprite-tile" data-tier={tier}>
        <PixelIcon name={secret ? "padlock" : achievementSprite(achievement, tier)} size={36} />
      </span>
      <div className="min-w-0">
        <p className="ach-name">{name}</p>
        <p className="muted text-sm">
          {t(`achievement.${id}.${secret ? "hint" : "how"}` as MessageKey, how)}
        </p>
        {earned || (rarity && !secret) ? (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <Tag achievement={achievement} tier={tier} />
            {earned ? (
              <span className="muted">{formatDate(lang, Date.parse(dates[dates.length - 1]))}</span>
            ) : rarity ? (
              <strong className="tone-mint">{t("ach.cash", { n: CASH[rarity] })}</strong>
            ) : null}
          </p>
        ) : null}
      </div>
      {earned ? (
        <button
          type="button"
          className={`key key-icon shrink-0 ${onDesk ? "key-yellow" : "key-slate"}`}
          aria-label={`${t("ach.show")}: ${name}`}
          aria-pressed={onDesk}
          aria-disabled={blocked}
          data-blocked={blocked}
          onClick={() => {
            if (!blocked) onToggle();
          }}
        >
          <PixelIcon name={onDesk ? "check" : "plus"} size={20} />
        </button>
      ) : null}
      {next !== undefined && (nextTier || next > 1) ? (
        <div className="ach-bar">
          <PixelBar
            label={
              nextTier
                ? t("ach.next", { tier: t(`ach.tier.${nextTier}`), n: CASH[nextTier] })
                : t("ach.progress")
            }
            value={achievement.value(game)}
            max={next}
            tone="mint"
          />
        </div>
      ) : null}
    </li>
  );
}

/** The achievements on the desk, and the popup with all of them. */
export function Achievements({ game }: { game: LiveSnapshot }) {
  const { t, render } = useLanguage();
  const { achievements, showcase } = game.profile;
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useOptimistic(showcase);
  /** The choice while the popup is open, and null while it is closed. */
  const [draft, setDraft] = useState<string[] | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [, startTransition] = useTransition();
  const picked = draft ?? shown;
  const full = picked.length >= SHOWCASE_SIZE;
  const isEarned = ({ id }: Achievement) => achievements[id]?.length > 0;
  const earned = ACHIEVEMENTS.filter(isEarned).length;

  /** However the popup is closed, what was picked in it is saved. */
  function save() {
    setDraft(null);
    if (picked.join() === shown.join()) return;
    startTransition(async () => {
      setShown(picked);
      try {
        setResult(await chooseShowcase(picked));
      } catch (error) {
        setResult({ ok: false, message: toErrorMessage(error, "err.save") });
      }
    });
  }

  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="label">{t("ach.title")}</h2>
        <span className="badge badge-yellow">
          {t("ach.count", { n: earned, max: ACHIEVEMENTS.length })}
        </span>
      </div>
      <Showcase ids={shown} earned={achievements} />
      <button
        type="button"
        className="key key-slate key-wide mt-4"
        aria-haspopup="dialog"
        onClick={() => {
          setResult(null);
          setDraft(shown.filter(findAchievement));
          dialog.current?.showModal();
        }}
      >
        <PixelIcon name="trophy" size={20} />
        <span>{t("ach.open")}</span>
      </button>
      <div role="status" className="feedback-slot">
        {result ? (
          <p className="feedback" data-outcome={result.ok ? "success" : "error"}>
            {render(result.message)}
          </p>
        ) : null}
      </div>
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="achievements-title"
        onClose={save}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <form method="dialog" className="modal-body">
          <header className="flex items-center gap-3">
            <PixelIcon name="trophy" size={24} />
            <h2 id="achievements-title" className="heading grow text-xl">
              {t("ach.title")}
            </h2>
            <button className="key key-slate key-icon shrink-0" aria-label={t("settings.close")}>
              <PixelIcon name="close" size={20} />
            </button>
          </header>
          {draft ? (
            <>
              <div className="mt-4">
                <PixelBar
                  label={t("ach.earned")}
                  value={earned}
                  max={ACHIEVEMENTS.length}
                  tone="yellow"
                />
              </div>
              {GROUPS.map((group) => {
                const list = ACHIEVEMENTS.filter((achievement) => achievement.group === group);
                return (
                  <section key={group} className="mt-5">
                    <h3 className="label flex justify-between">
                      {t(`ach.group.${group}`)}
                      <span className="digits">
                        {t("ach.count", { n: list.filter(isEarned).length, max: list.length })}
                      </span>
                    </h3>
                    <ul className="ach-list">
                      {list.map((achievement) => {
                        const { id } = achievement;
                        const onDesk = picked.includes(id);
                        return (
                          <Row
                            key={id}
                            achievement={achievement}
                            game={game}
                            onDesk={onDesk}
                            full={full}
                            onToggle={() =>
                              setDraft(
                                onDesk ? picked.filter((other) => other !== id) : [...picked, id],
                              )
                            }
                          />
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </>
          ) : null}
          <footer className="fight-keys ach-foot">
            <p className="text-sm">
              <strong className="tone-yellow">
                {t("ach.chosen", { n: picked.length, max: SHOWCASE_SIZE })}
              </strong>
              <span className="muted block">{t(full ? "ach.full" : "ach.pick")}</span>
            </p>
            <button className="key key-yellow">{t("settings.done")}</button>
          </footer>
        </form>
      </dialog>
    </section>
  );
}

/** What an action earned. Several at once share one message. */
export function AchievementToast({ rewards }: { rewards: Rewards }) {
  const { t } = useLanguage();
  const { earned, cash, past } = rewards;
  const achievement = earned.length === 1 ? findAchievement(earned[0].id) : undefined;
  const tier = achievement && tierOf(achievement, earned[0].borders);
  const sprite = achievement ? achievementSprite(achievement, tier) : "trophy";
  return (
    <div className="toast">
      {tier ? (
        <span className="sprite-tile" data-tier={tier}>
          <PixelIcon name={sprite} size={36} />
        </span>
      ) : (
        <PixelIcon name={sprite} size={36} />
      )}
      <div>
        <p className="text-sm font-semibold">
          {!achievement
            ? t(past ? "ach.manyHint" : "ach.title")
            : tier && earned[0].upgraded
              ? t("ach.up", { tier: t(`ach.tier.${tier}`) })
              : t("ach.new")}
        </p>
        <p className="heading">
          {achievement
            ? t(achievementName(achievement, tier))
            : t("ach.many", { n: earned.length })}
        </p>
        <p className="heading text-sm">{t("ach.cash", { n: cash })}</p>
      </div>
    </div>
  );
}
