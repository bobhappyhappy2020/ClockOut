"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  renderMessage,
  translate,
  type Lang,
  type Message,
  type MessageKey,
  type Params,
} from "@/i18n/message";

const STORAGE_KEY = "clock-out:lang";
const DEFAULT_LANG: Lang = "en";

const listeners = new Set<() => void>();
let current: Lang | null = null;

function readStored(): Lang {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "zh" ? "zh" : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

function getSnapshot(): Lang {
  current ??= readStored();
  return current;
}

/** The server and the first client render agree on English, then the saved choice applies. */
function getServerSnapshot(): Lang {
  return DEFAULT_LANG;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    current = readStored();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function storeLang(lang: Lang) {
  current = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Storage can be blocked. The choice still holds until the tab closes.
  }
  listeners.forEach((listener) => listener());
}

type LanguageContextValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, params?: Params) => string;
  render: (message: Message) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  const t = useCallback(
    (key: MessageKey, params?: Params) => translate(lang, key, params),
    [lang],
  );
  const render = useCallback((message: Message) => renderMessage(lang, message), [lang]);
  const value = useMemo(() => ({ lang, setLang: storeLang, t, render }), [lang, t, render]);

  return (
    <LanguageContext.Provider value={value}>
      <title>{t("app.title")}</title>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used inside LanguageProvider.");
  return value;
}
