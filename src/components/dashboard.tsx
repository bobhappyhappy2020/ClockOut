"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ActionContext,
  type ActionId,
  type ActionState,
  type RunAction,
} from "@/components/action-button";
import { AreaBoss } from "@/components/area-boss";
import { AreaDesk } from "@/components/area-desk";
import { AreaPantry } from "@/components/area-pantry";
import { AreaSlack } from "@/components/area-slack";
import { AreaTraining } from "@/components/area-training";
import { FightModal } from "@/components/fight-modal";
import { Hud } from "@/components/hud";
import { useLanguage } from "@/components/language-provider";
import { LockBanner } from "@/components/lock-banner";
import { OfficeNav, type AreaId } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import { StatusRail } from "@/components/status-rail";
import { toErrorMessage } from "@/i18n/errors";
import { bossName } from "@/i18n/message";
import type { ActionEffects, ActionResult, GameSnapshot } from "@/lib/types";
import { useLiveSnapshot } from "@/lib/use-live-snapshot";

const COOLDOWN_MS = 700;
const LEVEL_UP_MS = 5000;

const AREA_VIEWS = {
  desk: AreaDesk,
  crimes: AreaSlack,
  train: AreaTraining,
  boss: AreaBoss,
  shop: AreaPantry,
};

export function Dashboard({ snapshot }: { snapshot: GameSnapshot }) {
  const { lang, t } = useLanguage();
  const [tab, setTab] = useState<AreaId>("desk");
  const [state, setState] = useState<ActionState>({
    activeId: null,
    phase: "idle",
    feedback: null,
  });
  const [fight, setFight] = useState<{ id: ActionId; result: ActionResult } | null>(null);
  // Holds the bars and memos at their pre-fight values so the playback is not spoiled.
  const [held, setHeld] = useState<GameSnapshot | null>(null);
  const [levelUp, setLevelUp] = useState<ActionEffects["levelUp"] | null>(null);
  const [, startTransition] = useTransition();
  const busy = useRef(false);
  const nonce = useRef(0);
  const cooldown = useRef<number | undefined>(undefined);

  const game = useLiveSnapshot(held ?? snapshot);

  useEffect(() => () => window.clearTimeout(cooldown.current), []);

  useEffect(() => {
    if (!levelUp) return;
    const timer = window.setTimeout(() => setLevelUp(null), LEVEL_UP_MS);
    return () => window.clearTimeout(timer);
  }, [levelUp]);

  function settle(id: ActionId, result: ActionResult) {
    nonce.current += 1;
    setHeld(null);
    setFight(null);
    setState({
      activeId: id,
      phase: "cooldown",
      feedback: { id, nonce: nonce.current, result },
    });
    if (result.effects?.levelUp) setLevelUp(result.effects.levelUp);
    cooldown.current = window.setTimeout(() => {
      busy.current = false;
      setState((current) => ({ ...current, activeId: null, phase: "idle" }));
    }, COOLDOWN_MS);
  }

  const run: RunAction = (id, action) => {
    if (busy.current) return;
    busy.current = true;
    setState({ activeId: id, phase: "pending", feedback: null });
    if (id.startsWith("boss:")) setHeld(snapshot);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action();
      } catch (error) {
        result = { ok: false, message: toErrorMessage(error) };
      }
      if (result.fight) setFight({ id, result });
      else settle(id, result);
    });
  };

  const context = { state, run };
  const View = AREA_VIEWS[tab];
  const fightBoss = useMemo(
    () => snapshot.bosses.find((boss) => boss.floor === fight?.result.fight?.floor),
    [snapshot.bosses, fight],
  );

  return (
    <ActionContext.Provider value={context}>
      <div className="shell">
        <Hud profile={game.profile} />
        <div className="layout">
          <OfficeNav
            area={tab}
            profile={game.profile}
            onSelect={(area) => {
              setTab(area);
              window.scrollTo({ top: 0 });
            }}
          />
          <main className="stage">
            <header className="stage-header">
              <PixelIcon name={tab} size={36} />
              <div>
                <h1 className="heading">{t(`nav.${tab}`)}</h1>
                <p>{t(`nav.${tab}.blurb`)}</p>
              </div>
            </header>
            {game.serviceRoleReady ? null : (
              <p className="feedback" data-outcome="error">
                {t("banner.serviceRole")}
              </p>
            )}
            <LockBanner game={game} />
            <View key={tab} game={game} />
          </main>
          <StatusRail game={game} area={tab} />
        </div>
      </div>
      <div className="toast-slot" role="status">
        {levelUp ? (
          <div className="toast">
            <PixelIcon name="xp" size={36} />
            <div>
              <p className="heading">{t("level.title", { level: levelUp.level })}</p>
              <p className="text-sm">{t("level.body", levelUp)}</p>
            </div>
          </div>
        ) : null}
      </div>
      {fight?.result.fight ? (
        <FightModal
          fight={fight.result.fight}
          result={fight.result}
          bossLabel={fightBoss ? bossName(lang, fightBoss) : ""}
          onClose={() => settle(fight.id, fight.result)}
        />
      ) : null}
    </ActionContext.Provider>
  );
}
