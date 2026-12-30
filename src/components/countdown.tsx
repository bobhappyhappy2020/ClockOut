"use client";

import { useEffect, useState } from "react";

function formatMs(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function Countdown({
  remainingMs,
  label,
}: {
  remainingMs: number;
  label: string;
}) {
  const [left, setLeft] = useState(remainingMs);

  useEffect(() => {
    setLeft(remainingMs);
    if (remainingMs <= 0) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      setLeft(Math.max(0, remainingMs - (Date.now() - started)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [remainingMs]);

  if (left <= 0) return null;

  return (
    <span className="win-inset px-2 py-0.5 font-bold text-[#800000]">
      {label} {formatMs(left)}
    </span>
  );
}
