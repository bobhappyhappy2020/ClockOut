"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AchievementToast } from "@/components/achievements";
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
import { EventCard } from "@/components/event-card";
import { FightModal, LastFightContext } from "@/components/fight-modal";
import { Hud } from "@/components/hud";
import { useLanguage } from "@/components/language-provider";
import { LockBanner } from "@/components/lock-banner";
import { OfficeNav, type AreaId } from "@/components/office-nav";
import { PixelIcon } from "@/components/pixel-icons";
import { SettingsModal } from "@/components/settings-modal";
import { StatusRail } from "@/components/status-rail";
import { toErrorMessage } from "@/i18n/errors";
import { bossName } from "@/i18n/message";
import { TRAIN_COST, TRAIN_HAPPY } from "@/lib/costs";
import { DRINKS_PER_DAY } from "@/lib/items";
import type { ActionResult, GameSnapshot } from "@/lib/types";
import { useLiveSnapshot } from "@/lib/use-live-snapshot";

const COOLDOWN_MS = 700;
const TOAST_MS = 5000;

/** The game numbers the area introductions mention. */
const BLURB_PARAMS = { coffee: TRAIN_COST, happy: TRAIN_HAPPY, drinks: DRINKS_PER_DAY };

const AREA_VIEWS = {
  desk: AreaDesk,
  crimes: AreaSlack,
  train: AreaTraining,
  boss: AreaBoss,
  shop: AreaPantry,
};

export function Dashboard({ snapshot }: { snapshot: GameSnapshot }) {
  const { lang, t, render } = useLanguage();
  const [tab, setTab] = useState<AreaId>("desk");
  const [state, setState] = useState<ActionState>({
    activeId: null,
    phase: "idle",
    feedback: null,
  });
  const [fight, setFight] = useState<{ id: ActionId; result: ActionResult } | null>(null);
  const [fightOpen, setFightOpen] = useState<"live" | "review" | null>(null);
  // Holds the bars and memos at their pre-fight values so the playback is not spoiled.
  const [held, setHeld] = useState<GameSnapshot | null>(null);
  const [news, setNews] = useState<ActionResult | null>(null);
  const [, startTransition] = useTransition();
  const busy = useRef(false);
  const nonce = useRef(0);
  const cooldown = useRef<number | undefined>(undefined);

  const game = useLiveSnapshot(held ?? snapshot);

  useEffect(() => () => window.clearTimeout(cooldown.current), []);

  useEffect(() => {
    if (!news) return;
    const timer = window.setTimeout(() => setNews(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [news]);

  function settle(id: ActionId, result: ActionResult) {
    nonce.current += 1;
    setHeld(null);
    setState({
      activeId: id,
      phase: "cooldown",
      feedback: { id, nonce: nonce.current, result },
    });
    if (result.effects?.levelUp || result.rewards) setNews(result);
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
      if (result.fight) {
        setFight({ id, result });
        setFightOpen("live");
      } else settle(id, result);
    });
  };

  const context = { state, run };
  const levelUp = news?.effects?.levelUp;
  const View = AREA_VIEWS[tab];
  const fightFloor = fight?.result.fight?.floor ?? null;
  const fightBoss = useMemo(
    () => snapshot.bosses.find((boss) => boss.floor === fightFloor),
    [snapshot.bosses, fightFloor],
  );
  const lastFight = useMemo(
    () => ({ floor: fightFloor, open: () => setFightOpen("review") }),
    [fightFloor],
  );

  return (
    <ActionContext.Provider value={context}>
      <div className="shell">
        <Hud game={game} />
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
                <p>{t(`nav.${tab}.blurb`, BLURB_PARAMS)}</p>
              </div>
            </header>
            {game.serviceRoleReady ? null : (
              <p className="feedback" data-outcome="error">
                {t("banner.serviceRole")}
              </p>
            )}
            <LockBanner game={game} />
            <EventCard game={game} area={tab} />
            <LastFightContext.Provider value={lastFight}>
              <View key={tab} game={game} />
            </LastFightContext.Provider>
          </main>
          <StatusRail game={game} area={tab} />
        </div>
      </div>
      <SettingsModal name={game.profile.username} />
      <div className="toast-slot" role="status">
        {levelUp ? (
          <div className="toast">
            <PixelIcon name="xp" size={36} />
            <div>
              <p className="heading">{t("level.title", { level: levelUp.level })}</p>
              <p className="text-sm">
                {render({ key: "level.body", params: levelUp, more: [{ key: "level.refill" }] })}
              </p>
            </div>
          </div>
        ) : null}
        {news?.rewards ? <AchievementToast rewards={news.rewards} /> : null}
      </div>
      {fightOpen && fight?.result.fight ? (
        <FightModal
          key={fightOpen}
          fight={fight.result.fight}
          result={fight.result}
          bossLabel={fightBoss ? bossName(lang, fightBoss) : ""}
          review={fightOpen === "review"}
          onClose={() => {
            setFightOpen(null);
            if (fightOpen === "live") settle(fight.id, fight.result);
          }}
        />
      ) : null}
    </ActionContext.Provider>
  );
}
