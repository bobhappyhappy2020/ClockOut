import { LoginView, type LoginNotice } from "@/components/login-view";
import { SetupNotice } from "@/components/setup-notice";
import { isSupabaseConfigured } from "@/lib/config";

const NOTICES: Record<string, LoginNotice> = {
  oauth: { key: "auth.oauth", outcome: "error" },
  unconfigured: { key: "err.unconfigured", outcome: "error" },
  failed: { key: "auth.generic", outcome: "error" },
  "link-expired": { key: "auth.linkExpired", outcome: "caught" },
  "other-browser": { key: "auth.otherBrowser", outcome: "caught" },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />;
  }

  const { error } = await searchParams;
  const notice =
    typeof error === "string" && Object.hasOwn(NOTICES, error) ? NOTICES[error] : null;

  return <LoginView notice={notice} />;
}
