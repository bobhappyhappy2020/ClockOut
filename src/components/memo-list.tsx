"use client";

import { useSyncExternalStore } from "react";
import { useLanguage } from "@/components/language-provider";
import { renderLog } from "@/i18n/legacy-log";
import type { ActionLog } from "@/lib/types";

const never = () => () => {};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function localStamp(iso: string): string {
  const date = new Date(iso);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const today = new Date().toDateString() === date.toDateString();
  return today ? time : `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${time}`;
}

/** The server does not know the player's time zone, so times appear after mount. */
function MemoTime({ iso }: { iso: string }) {
  const stamp = useSyncExternalStore(
    never,
    () => localStamp(iso),
    () => "--:--",
  );
  return (
    <time className="digits" dateTime={iso}>
      {stamp}
    </time>
  );
}

export function MemoList({ logs, limit }: { logs: ActionLog[]; limit?: number }) {
  const { lang, t } = useLanguage();
  if (logs.length === 0) return <p>{t("rail.noMemos")}</p>;
  return (
    <ol className="memo-list">
      {logs.slice(0, limit).map((log) => (
        <li key={log.id}>
          <MemoTime iso={log.created_at} />
          <span>{renderLog(lang, log.message)}</span>
        </li>
      ))}
    </ol>
  );
}
