"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { useLanguage } from "@/components/language-provider";
import { PixelIcon } from "@/components/pixel-icons";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const { t } = useLanguage();
  const router = useRouter();

  // reset() alone re-renders the failed server payload, so fetch a new one too.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <main className="gate">
      <section className="card gate-card">
        <PixelIcon name="desk" size={60} />
        <h1 className="heading mt-4 text-xl">{t("error.title")}</h1>
        <p className="mt-3 mb-5">{t("error.body")}</p>
        <button type="button" className="key key-pink key-wide" onClick={retry}>
          {t("error.retry")}
        </button>
      </section>
    </main>
  );
}
