"use client";

import { type ReactNode, useId, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import type { Tone } from "@/components/pixel-bar";
import { NAME_MAX, NAME_MIN, readName } from "@/lib/display-name";
import type { ActionResult } from "@/lib/types";

/** Runs the rules here first, so a name they refuse never makes a trip to the server. */
export async function sendName(
  name: string,
  action: (name: string) => Promise<ActionResult>,
): Promise<ActionResult> {
  const picked = readName(name);
  return "refused" in picked ? { ok: false, message: picked.refused } : action(name);
}

/** The name field with its rules. Whatever it is part of sends the name and shows the answer. */
export function NameForm({
  current = "",
  label,
  tone,
  pending,
  locked,
  autoFocus,
  children,
  onSend,
}: {
  current?: string;
  label: string;
  tone: Tone;
  pending: boolean;
  /** True while another action, or the pause after one, holds every button. */
  locked?: boolean;
  autoFocus?: boolean;
  /** What to know before sending. */
  children?: ReactNode;
  onSend: (name: string) => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(current);
  const rulesId = useId();

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(name);
      }}
    >
      <div className="field">
        <label className="field">
          {t("name.field")}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={rulesId}
          />
        </label>
        <small className="muted" id={rulesId}>
          {t("name.rules", { min: NAME_MIN, max: NAME_MAX })} {children}
        </small>
      </div>
      <button
        className={`key key-${tone} key-wide`}
        disabled={pending || name === current}
        aria-disabled={locked}
        type="submit"
      >
        {pending ? t("name.printing") : label}
      </button>
    </form>
  );
}
