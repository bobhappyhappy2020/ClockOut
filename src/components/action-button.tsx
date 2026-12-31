"use client";

import { createContext, useContext, useId, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import type { Tone } from "@/components/pixel-bar";
import type { MessageKey, Params } from "@/i18n/message";
import { formatNumber } from "@/i18n/number";
import type { ActionResult } from "@/lib/types";

/** `scope/name`, for example `item:5/buy`. The scope decides which card shows the result. */
export type ActionId = `${string}/${string}`;

export type ActionState = {
  activeId: ActionId | null;
  phase: "idle" | "pending" | "cooldown";
  feedback: { id: ActionId; nonce: number; result: ActionResult } | null;
};

export type RunAction = (id: ActionId, action: () => Promise<ActionResult>) => void;

export const ActionContext = createContext<{ state: ActionState; run: RunAction }>({
  state: { activeId: null, phase: "idle", feedback: null },
  run: () => {},
});

type Popup = { text: string; tone: Tone };

function signed(n: number): string {
  return n > 0 ? `+${formatNumber(n)}` : formatNumber(n);
}

export function popupsFor(
  result: ActionResult,
  t: (key: MessageKey, params?: Params) => string,
): Popup[] {
  if (!result.ok) return [{ text: t("pop.error"), tone: "pink" }];
  const { effects = {} } = result;
  // Getting out is the whole point of the click. The result line has the price.
  if (effects.freed) return [{ text: t("pop.released"), tone: "mint" }];
  const popups: Popup[] = [];
  const add = (tone: Tone, key: MessageKey, params?: Params) =>
    popups.push({ tone, text: t(key, params) });

  if (effects.hospitalized) add("pink", "pop.burnout");
  else if (effects.jailed) add("pink", "pop.pip");
  else if (result.success === false) add("pink", "pop.failed");
  if (effects.equipped) add("mint", "pop.equipped");
  if (effects.upgraded) add("mint", "pop.upgraded");
  if (effects.cash && effects.cash > 0) add("yellow", "pop.cash", { n: effects.cash });
  if (effects.cash && effects.cash < 0) add("yellow", "pop.spend", { n: -effects.cash });
  if (effects.xp) add("blue", "pop.xp", { n: effects.xp });
  if (effects.stat) {
    add("mint", "pop.stat", { n: effects.stat.gain, stat: t(`stat.${effects.stat.name}`) });
  }
  if (effects.life && !effects.levelUp) {
    add(effects.life > 0 ? "mint" : "pink", "pop.life", { n: signed(effects.life) });
  }
  if (effects.energy && effects.energy > 0 && !effects.levelUp) {
    add("blue", "pop.energy", { n: signed(effects.energy) });
  }
  if (effects.happy && effects.happy > 0 && !effects.levelUp) {
    add("yellow", "pop.happy", { n: signed(effects.happy) });
  }
  if (effects.nerve && !effects.levelUp) add("pink", "pop.nerve", { n: signed(effects.nerve) });
  if (effects.levelUp) add("yellow", "pop.level");
  return popups;
}

function Popups({ result }: { result: ActionResult }) {
  const { t } = useLanguage();
  return (
    <span className="popups" aria-hidden="true">
      {popupsFor(result, t).map((popup, index) => (
        <span
          key={popup.text}
          className="popup"
          data-tone={popup.tone}
          style={{ animationDelay: `${index * 110}ms` }}
        >
          {popup.text}
        </span>
      ))}
    </span>
  );
}

export function ActionButton({
  id,
  tone,
  label,
  description,
  reason,
  popups = true,
  action,
  onOpen,
}: {
  id: ActionId;
  tone: Tone;
  label: string;
  /** Read out after the label so repeated buttons can be told apart. */
  description?: string;
  /** Why the button cannot be used right now. */
  reason?: string | null;
  /** False when the button goes away on success. `ActionFeedback` shows them instead. */
  popups?: boolean;
} & (
  | { action: () => Promise<ActionResult>; onOpen?: never }
  /** Opens the next step in the page. Nothing is sent. */
  | { action?: never; onOpen: () => void }
)) {
  const { state, run } = useContext(ActionContext);
  const [refused, setRefused] = useState(false);
  const reasonId = useId();
  const active = state.activeId === id;
  const phase = active ? state.phase : "idle";
  const showReason = Boolean(reason) && phase !== "pending";
  const feedback = state.feedback?.id === id ? state.feedback : null;

  return (
    <div className="action-slot">
      <button
        type="button"
        className={`key key-${tone} key-wide`}
        data-phase={phase}
        data-refused={refused}
        aria-disabled={Boolean(reason) || state.phase !== "idle"}
        aria-busy={phase === "pending"}
        aria-describedby={showReason ? reasonId : undefined}
        data-blocked={showReason}
        onAnimationEnd={() => setRefused(false)}
        onClick={() => {
          if (reason) setRefused(true);
          else if (onOpen) onOpen();
          else run(id, action);
        }}
      >
        <span className="key-fill" aria-hidden="true" />
        <span className="key-label">
          {label}
          {description ? <span className="sr-only"> {description}</span> : null}
        </span>
        {showReason ? (
          <span className="key-reason" id={reasonId}>
            {reason}
          </span>
        ) : null}
      </button>
      {feedback && popups ? <Popups key={feedback.nonce} result={feedback.result} /> : null}
    </div>
  );
}

/** The sentence under the clicked button. Stays until the next action. */
export function ActionFeedback({
  scope,
  popupsFor,
}: {
  scope: string;
  /** The action whose button has `popups` off. */
  popupsFor?: ActionId;
}) {
  const { state } = useContext(ActionContext);
  const { render } = useLanguage();
  const feedback = state.feedback?.id.split("/")[0] === scope ? state.feedback : null;
  const result = feedback?.result;
  const detail = result && !result.ok ? result.message.params?.detail : undefined;

  return (
    <div role="status" className="feedback-slot">
      {feedback && result ? (
        <>
          <p
            key={feedback.nonce}
            className="feedback"
            data-outcome={!result.ok ? "error" : result.success === false ? "caught" : "success"}
          >
            {render(result.message)}
            {detail ? <code lang="en">{detail}</code> : null}
          </p>
          {feedback.id === popupsFor ? <Popups key={`pop-${feedback.nonce}`} result={result} /> : null}
        </>
      ) : null}
    </div>
  );
}
