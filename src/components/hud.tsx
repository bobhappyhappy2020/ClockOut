"use client";

import { useFormStatus } from "react-dom";
import { signOutAction } from "@/app/actions";
import { useLanguage } from "@/components/language-provider";
import { PixelBar } from "@/components/pixel-bar";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton } from "@/components/settings-modal";
import { jobTitle } from "@/i18n/message";
import type { Profile } from "@/lib/types";

function ClockOutButton() {
  const { pending } = useFormStatus();
  const { t } = useLanguage();
  return (
    <button className="key key-pink key-compact" type="submit" aria-disabled={pending}>
      {t(pending ? "hud.clockingOut" : "hud.clockOut")}
    </button>
  );
}

export function Hud({ profile }: { profile: Profile }) {
  const { lang, t } = useLanguage();
  return (
    <header className="hud">
      <div className="hud-top">
        <span className="brand hidden md:inline">CLOCK OUT</span>
        <span className="hud-name">
          <PixelIcon name="avatar" size={32} />
          <strong className="truncate">{profile.username}</strong>
        </span>
        <div className="hud-chips">
          <span className="chip chip-yellow">
            <PixelIcon name="cash" size={18} />
            <span className="sr-only">{t("hud.cash")}</span>
            <span className="digits">${profile.cash}</span>
          </span>
          <span className="chip">
            {t("hud.level", { level: profile.level })} · {jobTitle(lang, profile.job_title)}
          </span>
          <span className="chip">{t("hud.floor", { floor: profile.floor_unlocked })}</span>
        </div>
        <div className="hud-actions">
          <div className="lg:hidden">
            <SettingsButton />
          </div>
          <form action={signOutAction}>
            <ClockOutButton />
          </form>
        </div>
      </div>
      <section className="vitals" aria-label={t("hud.vitals")}>
        <PixelBar
          icon="coffee"
          tone="blue"
          label={t("bar.energy")}
          shortLabel={t("bar.energy.short")}
          value={profile.energy}
          max={profile.energy_max}
        />
        <PixelBar
          icon="audacity"
          tone="pink"
          label={t("bar.nerve")}
          shortLabel={t("bar.nerve.short")}
          value={profile.nerve}
          max={profile.nerve_max}
        />
        <PixelBar
          icon="morale"
          tone="yellow"
          label={t("bar.happy")}
          shortLabel={t("bar.happy.short")}
          value={profile.happy}
          max={profile.happy_max}
        />
        <PixelBar
          icon="mental"
          tone="mint"
          label={t("bar.life")}
          shortLabel={t("bar.life.short")}
          value={profile.life}
          max={profile.life_max}
        />
      </section>
    </header>
  );
}
