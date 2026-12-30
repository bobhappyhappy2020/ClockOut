"use client";

import { useLanguage } from "@/components/language-provider";
import { renderLog } from "@/i18n/legacy-log";
import { formatDate, formatTime } from "@/i18n/time";
import { gameDay } from "@/lib/game-day";
import type { ActionLog } from "@/lib/types";

export function MemoList({
  logs,
  now,
  limit,
}: {
  logs: ActionLog[];
  now: number;
  limit?: number;
}) {
  const { lang, t } = useLanguage();
  if (logs.length === 0) return <p>{t("rail.noMemos")}</p>;
  return (
    <ol className="memo-list">
      {logs.slice(0, limit).map((log) => {
        const at = Date.parse(log.created_at);
        return (
          <li key={log.id}>
            <time className="digits" dateTime={log.created_at}>
              {gameDay(at) === gameDay(now) ? null : (
                <span className="block">{formatDate(lang, at)} </span>
              )}
              {formatTime(lang, at)}
            </time>
            <span>{renderLog(lang, log.message)}</span>
          </li>
        );
      })}
    </ol>
  );
}
