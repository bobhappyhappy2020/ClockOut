"use client";

import { commitCrime } from "@/app/actions";
import { ActionButton, ActionFeedback } from "@/components/action-button";
import { useLanguage } from "@/components/language-provider";
import { lockReason } from "@/lib/lock-reason";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon, hasSprite } from "@/components/pixel-icons";
import type { MessageKey } from "@/i18n/message";
import { CRIMES } from "@/lib/crimes";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

export function AreaSlack({ game }: { game: LiveSnapshot }) {
  const { t } = useLanguage();
  const locked = lockReason(game);
  const have = game.profile.nerve;
  return (
    <div className="card-grid">
      {CRIMES.map((crime) => {
        const name = t(`crime.${crime.id}.name` as MessageKey);
        const reason = locked
          ? t(locked)
          : have < crime.nerveCost
            ? t("reason.nerve", { need: crime.nerveCost, have })
            : null;
        return (
          <article key={crime.id} className="card action-card">
            <header>
              <span className="sprite-tile sprite-tile-lg">
                <PixelIcon name={hasSprite(crime.id) ? crime.id : "crimes"} size={48} />
              </span>
              <h2 className="card-title">{name}</h2>
              <span
                className="badge badge-tier"
                data-tier={crime.tier}
                title={t("crime.tierLabel", { tier: crime.tier })}
              >
                {t("crime.tier", { tier: crime.tier })}
              </span>
            </header>
            <p className="card-blurb">{t(`crime.${crime.id}.blurb` as MessageKey)}</p>
            <PixelBar
              tone="mint"
              label={t("crime.success")}
              value={crime.successChance}
              max={100}
              text={`~${crime.successChance}%`}
            />
            <div className="chips">
              <span className="chip chip-pink">
                <PixelIcon name="audacity" size={18} />
                {t("crime.cost", { n: crime.nerveCost })}
              </span>
              <span className="chip chip-yellow">
                <PixelIcon name="cash" size={18} />
                {t("crime.cash", { min: crime.cashMin, max: crime.cashMax })}
              </span>
              <span className="chip chip-blue">
                <PixelIcon name="xp" size={18} />
                {t("crime.xp", { n: crime.xp })}
              </span>
            </div>
            <p className="muted text-sm">
              {t(crime.jailChance ? "crime.failRisk" : "crime.failSafe", {
                life: crime.failLife,
                chance: crime.jailChance,
                min: crime.jailMs / 60000,
              })}
            </p>
            <div className="card-actions">
              <ActionButton
                id={`crime:${crime.id}/go`}
                tone="pink"
                label={t("crime.doIt")}
                description={name}
                reason={reason}
                action={() => commitCrime(crime.id)}
              />
              <ActionFeedback scope={`crime:${crime.id}`} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
