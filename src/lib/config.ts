export function getSupabaseUrl(): string | undefined {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!value || value.includes("YOUR_PROJECT")) return undefined;
  return value;
}

export function getSupabaseAnonKey(): string | undefined {
  const value = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!value || value === "your-anon-key") return undefined;
  return value;
}

export function getServiceRoleKey(): string | undefined {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!value || value === "your-service-role-key") return undefined;
  return value;
}

export function getSiteUrl(): string {
  const value = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (value) return value.replace(/\/$/, "");
  return "http://localhost:3000";
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

export function isServiceRoleConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getServiceRoleKey());
}
