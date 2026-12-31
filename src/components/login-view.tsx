"use client";

import { useLanguage } from "@/components/language-provider";
import { LoginForm } from "@/components/login-form";
import { AREAS } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton, SettingsModal } from "@/components/settings-modal";
import type { MessageKey } from "@/i18n/message";

const LINEUP = ["avatar", "boss-1", "boss-3", "boss-5", "boss-7", "boss-10"] as const;

export type LoginNotice = { key: MessageKey; outcome: "caught" | "error" };

export function LoginView({ notice }: { notice: LoginNotice | null }) {
  const { t } = useLanguage();
  return (
    <main className="gate">
      <div className="login">
        <section className="login-hero">
          <div className="flex items-center justify-between gap-3">
            <p className="brand text-2xl">CLOCK OUT</p>
            <SettingsButton />
          </div>
          <h1 className="heading">{t("login.headline")}</h1>
          <p>{t("login.intro")}</p>
          <div className="lineup">
            {LINEUP.map((name) => (
              <PixelIcon key={name} name={name} size={64} />
            ))}
          </div>
          <ul className="login-tiles">
            {AREAS.map((id) => (
              <li key={id}>
                <PixelIcon name={id} size={36} />
                <span>
                  <strong>{t(`nav.${id}`)}</strong>
                  <small>{t(`login.tile.${id}`)}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card login-card">
          <div className="flex items-center gap-3">
            <span className="sprite-tile sprite-tile-lg">
              <PixelIcon name="avatar" size={48} />
            </span>
            <h2 className="heading text-xl">{t("login.gate")}</h2>
          </div>
          {notice ? (
            <p className="feedback" data-outcome={notice.outcome} role="alert">
              {t(notice.key)}
            </p>
          ) : null}
          <LoginForm />
          <p className="muted text-sm">{t("login.gateHint")}</p>
        </section>
      </div>
      <SettingsModal />
    </main>
  );
}
