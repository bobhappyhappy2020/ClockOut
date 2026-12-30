"use client";

import { commitCrime } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import { CRIMES, CRIME_TIERS, crimeChance, type Crime } from "@/lib/crimes";
import { lockReason } from "@/lib/lock-reason";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

function CrimeCard({ crime, game }: { crime: Crime; game: LiveSnapshot }) {
  const { t } = useLanguage();
  const { profile } = game;
  const open = profile.level >= crime.minLevel;
  const name = t(`crime.${crime.id}.name`);
  const blocked = lockReason(game);
  const reason = blocked
    ? t(blocked)
    : profile.nerve < crime.nerveCost
      ? t("reason.nerve", { n: crime.nerveCost - profile.nerve })
      : null;

  return (
    <article className="card action-card crime-card" data-locked={!open}>
      <header>
        <span className="sprite-tile">
          <PixelIcon name={crime.id} size={40} />
        </span>
        <div className="min-w-0 grow">
          <h3 className="card-title">{name}</h3>
          <p className="card-blurb">{t(`crime.${crime.id}.blurb`)}</p>
          {open ? null : (
            <p className="badge mt-2">
              <PixelIcon name="padlock" size={16} />
              {t("crime.unlocks", { n: crime.minLevel })}
            </p>
          )}
        </div>
      </header>
      {open ? (
        <>
          <div className="chips">
            <span className="chip chip-pink">
              <PixelIcon name="audacity" size={18} />
              {crime.nerveCost}
              <span className="sr-only"> {t("bar.nerve")}</span>
            </span>
            <span className="chip chip-mint">
              {t("crime.success", { n: crimeChance(crime, profile) })}
            </span>
            <span className="chip chip-yellow">
              {t("crime.cash", { min: crime.cashMin, max: crime.cashMax })}
            </span>
            <span className="chip chip-blue">{t("crime.xp", { n: crime.xp })}</span>
          </div>
          <div className="card-actions">
            <div className="crime-go">
              <p className="muted">
                {t("crime.risk", {
                  life: crime.failLife,
                  chance: crime.jailChance,
                  min: crime.jailMs / 60_000,
                })}
              </p>
              <ActionButton
                id={`crime:${crime.id}/go`}
                tone="pink"
                label={t("crime.doIt")}
                description={name}
                reason={reason}
                action={() => commitCrime(crime.id)}
              />
            </div>
            <ActionFeedback scope={`crime:${crime.id}`} />
          </div>
        </>
      ) : null}
    </article>
  );
}

export function AreaSlack({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  return CRIME_TIERS.map((tier) => {
    const crimes = CRIMES.filter((crime) => crime.tier === tier);
    const open = crimes.filter((crime) => game.profile.level >= crime.minLevel).length;
    return (
      <section key={tier} className="tier" data-tier={tier} aria-labelledby={`tier-${tier}`}>
        <header className="tier-header">
          <div className="min-w-0">
            <h2 id={`tier-${tier}`} className="heading">
              {t(`crime.tier.${tier}`)}
            </h2>
            <p>{t(`crime.tier.${tier}.hint`)}</p>
          </div>
          <span className="badge">{t("crime.open", { open, total: crimes.length })}</span>
        </header>
        <div className="card-grid">
          {crimes.map((crime) => (
            <CrimeCard key={crime.id} crime={crime} game={game} />
          ))}
        </div>
      </section>
    );
  });
}
