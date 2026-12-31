"use client";

import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";
import type { Lang } from "@/i18n/message";

const DIALOG_ID = "settings-dialog";

const LANGUAGES: Array<{ id: Lang; label: string; htmlLang: string }> = [
  { id: "en", label: "EN", htmlLang: "en" },
  { id: "zh", label: "中文", htmlLang: "zh-CN" },
];

export function SettingsButton({ withLabel = false }: { withLabel?: boolean }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={`key key-slate ${withLabel ? "key-wide" : "key-icon"}`}
      aria-haspopup="dialog"
      aria-label={t("settings.open")}
      onClick={() => {
        const dialog = document.getElementById(DIALOG_ID);
        if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
      }}
    >
      <PixelIcon name="settings" size={20} />
      {withLabel ? <span>{t("settings.open")}</span> : null}
    </button>
  );
}

/**
 * Every screen with a `SettingsButton` renders one, and the game passes the
 * player's name. Escape and focus return come from <dialog>.
 */
export function SettingsModal({ name }: { name?: string }) {
  const { lang, setLang, t } = useLanguage();
  return (
    <dialog
      id={DIALOG_ID}
      className="modal"
      aria-labelledby="settings-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <form method="dialog" className="modal-body">
        <header className="flex items-center gap-3">
          <PixelIcon name="settings" size={24} />
          <h2 id="settings-title" className="heading grow text-xl">
            {t("settings.title")}
          </h2>
          <button className="key key-slate key-icon" aria-label={t("settings.close")}>
            <PixelIcon name="close" size={20} />
          </button>
        </header>
        <fieldset className="mt-5">
          <legend className="label">{t("settings.language")}</legend>
          <div className="switcher mt-2">
            {LANGUAGES.map((option) => (
              <label key={option.id} data-active={lang === option.id}>
                <input
                  type="radio"
                  name="language"
                  value={option.id}
                  checked={lang === option.id}
                  onChange={() => setLang(option.id)}
                />
                <span lang={option.htmlLang}>{option.label}</span>
              </label>
            ))}
          </div>
          <p className="muted mt-4 text-sm">{t("settings.languageHint")}</p>
          <p className="muted text-sm">{t("settings.saved")}</p>
        </fieldset>
        {name ? (
          <div className="mt-5">
            <h3 className="label">{t("name.field")}</h3>
            <p className="mt-2 font-semibold wrap-anywhere">{name}</p>
            <p className="muted text-sm">{t("name.settings", { item: t("nameCard.name") })}</p>
          </div>
        ) : null}
        <button className="key key-yellow mt-6 key-wide">{t("settings.done")}</button>
      </form>
    </dialog>
  );
}
