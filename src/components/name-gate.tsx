"use client";

import { useState, useTransition } from "react";
import { chooseName } from "@/app/actions";
import { ClockOut } from "@/components/hud";
import { useLanguage } from "@/components/language-provider";
import { NameForm, sendName } from "@/components/name-form";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsButton, SettingsModal } from "@/components/settings-modal";
import { toErrorMessage } from "@/i18n/errors";
import type { Message } from "@/i18n/message";
import { NAME_CARD_PRICE, RENAME_DAYS } from "@/lib/display-name";

/** Stands in for the whole game until the player has a name. */
export function NameGate() {
  const { t, render } = useLanguage();
  const [refused, setRefused] = useState<Message | null>(null);
  const [pending, startTransition] = useTransition();
  const detail = refused?.params?.detail;

  function send(name: string) {
    setRefused(null);
    startTransition(async () => {
      try {
        const result = await sendName(name, chooseName);
        if (!result.ok) setRefused(result.message);
      } catch (error) {
        setRefused(toErrorMessage(error, "err.name"));
      }
    });
  }

  return (
    <main className="gate">
      <section className="card gate-card">
        <header className="flex items-center gap-3">
          <p className="brand grow">CLOCK OUT</p>
          <SettingsButton />
        </header>
        <div className="mt-4 mb-5 flex items-center gap-4">
          <div className="portrait">
            <PixelIcon name="avatar" size={72} />
          </div>
          <div>
            <h1 className="heading text-xl">{t("name.title")}</h1>
            <p className="mt-2">{t("name.intro")}</p>
          </div>
        </div>
        <NameForm label={t("name.print")} tone="yellow" pending={pending} onSend={send}>
          {t("name.hint", { price: NAME_CARD_PRICE, days: RENAME_DAYS })}
        </NameForm>
        <div role="status">
          {refused ? (
            <p className="feedback" data-outcome="error">
              {render(refused)}
              {detail ? <code lang="en">{detail}</code> : null}
            </p>
          ) : null}
        </div>
        <div className="mt-3 text-center">
          <ClockOut />
        </div>
      </section>
      <SettingsModal />
    </main>
  );
}
