import { LoginView } from "@/components/login-view";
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
      ? "auth.oauth"
      : params.error === "unconfigured"
        ? "err.unconfigured"
        : null;

  return <LoginView siteUrl={getSiteUrl()} error={error} />;
}
