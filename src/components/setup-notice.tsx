export function SetupNotice({ detail }: { detail?: string }) {
  return (
    <div className="win-desktop flex min-h-screen items-center justify-center p-4">
      <section className="win-window w-full max-w-xl">
        <header className="win-titlebar px-2 py-1">CLOCK OUT — Setup</header>
        <div className="space-y-3 p-4">
          <p className="font-bold">Supabase is not configured yet.</p>
          <p>
            Copy <code>.env.example</code> to <code>.env.local</code> and fill in
            your project URL, anon key, site URL, and the server-only service
            role key. Then apply <code>supabase/schema.sql</code> in the SQL
            editor.
          </p>
          {detail ? <p className="win-inset p-2">{detail}</p> : null}
          <p>
            The game will not invent credentials. Until those values exist, this
            notice is shown instead of crashing.
          </p>
        </div>
      </section>
    </div>
  );
}
