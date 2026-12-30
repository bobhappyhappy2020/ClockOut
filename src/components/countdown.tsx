import { formatMs } from "@/lib/format-ms";

export function Countdown({ remainingMs, label }: { remainingMs: number; label?: string }) {
  if (remainingMs <= 0) return null;
  return (
    <span className="badge badge-pink" role="timer">
      {label ? <span>{label}</span> : null}
      <span className="digits">{formatMs(remainingMs)}</span>
    </span>
  );
}
