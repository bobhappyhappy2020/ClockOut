"use client";

import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton } from "@/components/settings-modal";
import { jobTitle } from "@/i18n/message";
import { formatNumber } from "@/i18n/number";
import { xpForLevel, xpToNextLevel } from "@/lib/regen";
import type { Profile } from "@/lib/types";

export const AREAS = ["desk", "crimes", "train", "boss", "shop"] as const;

export type AreaId = (typeof AREAS)[number];

export function PlayerBadge({ profile }: { profile: Profile }) {
  const { lang, t } = useLanguage();
  const into = profile.xp - xpForLevel(profile.level);
  const needed = xpToNextLevel(profile.level);
  return (
    <section className="card player-badge">
      <div className="portrait">
        <PixelIcon name="avatar" size={96} />
      </div>
      <div className="min-w-0 grow">
        <strong className="block wrap-anywhere">{profile.username}</strong>
        <p className="muted mb-2 text-sm">{jobTitle(lang, profile.job_title)}</p>
        <PixelBar
          tone="blue"
          label={t("hud.level", { level: profile.level })}
          value={into}
          max={needed}
          text={t("hud.xp", { xp: `${formatNumber(into)}/${formatNumber(needed)}` })}
        />
      </div>
    </section>
  );
}

export function OfficeNav({
  area,
  onSelect,
  profile,
}: {
  area: AreaId;
  onSelect: (area: AreaId) => void;
  profile: Profile;
}) {
  const { t } = useLanguage();
  return (
    <div className="side">
      <div className="hidden lg:block">
        <PlayerBadge profile={profile} />
      </div>
      <nav className="office-nav" aria-label={t("nav.title")}>
        <p className="label hidden lg:block">{t("nav.title")}</p>
        {AREAS.map((id) => (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={area === id ? "page" : undefined}
            onClick={() => onSelect(id)}
          >
            <PixelIcon name={id} size={24} />
            <span className="nav-short lg:hidden">{t(`nav.${id}.short`)}</span>
            <span className="hidden min-w-0 lg:block">
              <span className="nav-name">{t(`nav.${id}`)}</span>
              <small>{t(`nav.${id}.hint`)}</small>
            </span>
          </button>
        ))}
      </nav>
      <div className="hidden lg:block">
        <SettingsButton withLabel />
      </div>
    </div>
  );
}
