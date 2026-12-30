import { LoginForm } from "@/components/login-form";
import { SetupNotice } from "@/components/setup-notice";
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
      <section className="login-window max-w-md">
        <header className="chrome-bar flex items-center justify-between px-2 py-1">
          <span>CLOCK OUT 打卡下班 — Login</span>
          <span className="bg-[#FFD166] px-1 text-[#073B4C]">×</span>
        </header>
        <div className="space-y-3 p-4">
          <p>
            Sign in with email or Google. The same email keeps one account and
            one save file.
          </p>
          {error ? <p className="px-inset p-2">{error}</p> : null}
          <LoginForm siteUrl={getSiteUrl()} />
        </div>
      </section>
    </div>
  );
}
