export function formatMs(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function Countdown({ remainingMs, label }: { remainingMs: number; label?: string }) {
  if (remainingMs <= 0) return null;
  return (
    <span className="badge badge-pink" role="timer">
      {label ? <span>{label}</span> : null}
      <span className="digits">{formatMs(remainingMs)}</span>
    </span>
  );
}
