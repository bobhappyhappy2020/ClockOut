import { LoginForm } from "@/components/login-form";
import { SetupNotice } from "@/components/setup-notice";
import { IconBoss, IconDesk, IconPantry, IconSlack, IconTrain } from "@/components/pixel-icons";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/config";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />;
  }

  const params = await searchParams;
  const error =
    params.error === "oauth"
      ? "Google sign-in failed. Check the callback URL and provider settings."
      : params.error === "unconfigured"
        ? "Supabase is not configured."
        : null;

  return (
    <div className="game-shell items-center justify-center p-4">
      <div className="login-stage">
        <section className="login-hero">
          <p className="status-brand">CLOCK OUT 打卡下班</p>
          <h1>Clock in. Slack off. Survive the floor.</h1>
          <p>
            A persistent office RPG. Same email keeps one account and one save
            file.
          </p>
          <div className="login-tiles">
            <div className="login-tile">
              <IconDesk />
              <strong>Desk</strong>
              Cubicle, stats, memos
            </div>
            <div className="login-tile">
              <IconSlack />
              <strong>Slack Off</strong>
              Audacity jobs
            </div>
            <div className="login-tile">
              <IconTrain />
              <strong>Training</strong>
              Raise office stats
            </div>
            <div className="login-tile">
              <IconBoss />
              <strong>Boss Ladder</strong>
              Five floors up
            </div>
            <div className="login-tile">
              <IconPantry />
              <strong>Pantry</strong>
              Snacks and gear
            </div>
            <div className="login-tile">
              <strong>Shift bars</strong>
              Coffee, Audacity, Morale, Mental Health
            </div>
          </div>
        </section>
        <section className="login-window">
          <header className="chrome-bar flex items-center justify-between px-3 py-2">
            <span>Employee gate</span>
            <span className="bg-[#FFD166] px-1 text-[#073B4C]">×</span>
          </header>
          <div className="login-body space-y-3">
            <p>
              Sign in with email or Google. The same email keeps one account and
              one save file.
            </p>
            {error ? <p className="px-inset p-2">{error}</p> : null}
            <LoginForm siteUrl={getSiteUrl()} />
          </div>
        </section>
      </div>
    </div>
  );
}
