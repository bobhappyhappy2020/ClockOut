"use client";

import { useFormStatus } from "react-dom";
import { signOutAction } from "@/app/actions";
import { useLanguage } from "@/components/language-provider";
import { OfficeClock } from "@/components/office-clock";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton } from "@/components/settings-modal";
import { Vitals } from "@/components/vitals";
import { jobTitle } from "@/i18n/message";
import { formatNumber } from "@/i18n/number";
import { topFloor } from "@/lib/bosses";
import type { LiveSnapshot } from "@/lib/use-live-snapshot";

function ClockOutButton() {
  const { pending } = useFormStatus();
  const { t } = useLanguage();
  return (
    <button className="key key-pink key-compact" type="submit" aria-disabled={pending}>
      {t(pending ? "hud.clockingOut" : "hud.clockOut")}
    </button>
  );
}

export function ClockOut() {
  return (
    <form action={signOutAction}>
      <ClockOutButton />
    </form>
  );
}

export function Hud({ game }: { game: LiveSnapshot }) {
  const { lang, t } = useLanguage();
  const { profile } = game;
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
            <span className="digits">${formatNumber(profile.cash)}</span>
          </span>
          <span className="chip">
            {t("hud.level", { level: profile.level })} · {jobTitle(lang, profile.job_title)}
          </span>
          <span className="chip">
            {t("hud.floor", { floor: profile.floor_unlocked, top: topFloor(game.bosses) })}
          </span>
        </div>
        <OfficeClock now={game.now} />
        <div className="hud-actions">
          <div className="lg:hidden">
            <SettingsButton />
          </div>
          <ClockOut />
        </div>
      </div>
      <Vitals game={game} />
    </header>
  );
}
