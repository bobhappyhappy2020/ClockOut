"use client";

import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton, SettingsModal } from "@/components/settings-modal";
import { toErrorMessage } from "@/i18n/errors";

export function SetupNotice({ detail }: { detail?: string }) {
  const { t, render } = useLanguage();
  const message = detail ? toErrorMessage(detail) : null;
  return (
    <main className="gate">
      <section className="card gate-card">
        <header className="flex items-center gap-3">
          <PixelIcon name="padlock" size={36} />
          <p className="brand grow">CLOCK OUT</p>
          <SettingsButton />
        </header>
        <h1 className="heading mt-5 text-xl">
          {t(message ? "setup.loadFailed" : "setup.unconfigured")}
        </h1>
        {message ? (
          <p className="feedback mt-4" data-outcome="error">
            {render(message)}
            {message.params?.detail ? <code lang="en">{message.params.detail}</code> : null}
          </p>
        ) : (
          <>
            <ol className="setup-steps">
              <li>{t("setup.steps.env")}</li>
              <li>{t("setup.steps.sql")}</li>
            </ol>
            <p className="muted">{t("setup.note")}</p>
          </>
        )}
      </section>
      <SettingsModal />
    </main>
  );
}
