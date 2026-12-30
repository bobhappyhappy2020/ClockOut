import { redirect } from "next/navigation";
import { Dashboard } from "@/components/dashboard";
import { SetupNotice } from "@/components/setup-notice";
import { isSupabaseConfigured } from "@/lib/config";
import { loadGameSnapshot } from "@/lib/game";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />;
  }

  const result = await loadGameSnapshot();
  if (!result.ok && result.reason === "unauthenticated") {
    redirect("/login");
  }
  if (!result.ok) {
    return <SetupNotice detail={result.message} />;
  }

  return <Dashboard snapshot={result.snapshot} />;
}
