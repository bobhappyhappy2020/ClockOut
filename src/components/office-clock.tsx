"use client";

import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import { formatDate, formatTime, formatWeekday } from "@/i18n/time";

export function OfficeClock({ now }: { now: number }) {
  const { lang, t } = useLanguage();
  return (
    <div className="office-clock">
      <PixelIcon name="clock" size={18} />
      <p>
        <time className="digits" dateTime={new Date(now).toISOString()}>
          {formatWeekday(lang, now)} {formatDate(lang, now)} <b>{formatTime(lang, now)}</b>
        </time>{" "}
        <span className="lg:block">{t("time.zone")}</span>
      </p>
    </div>
  );
}
