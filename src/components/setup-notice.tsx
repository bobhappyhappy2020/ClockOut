export function SetupNotice({ detail }: { detail?: string }) {
  return (
    <div className="game-shell items-center justify-center p-4">
      <section className="setup-window max-w-xl border-[3px] border-[#021820]">
        <header className="chrome-bar px-3 py-2">CLOCK OUT — Setup</header>
        <div className="setup-body space-y-3">
          <p className="font-bold">Supabase is not configured yet.</p>
          <p>
            Copy <code>.env.example</code> to <code>.env.local</code> and fill in
            your project URL, anon key, site URL, and the server-only service
            role key. Then apply <code>supabase/schema.sql</code> in the SQL
            editor.
          </p>
          {detail ? <p className="px-inset p-2">{detail}</p> : null}
          <p>
            The game will not invent credentials. Until those values exist, this
            notice is shown instead of crashing.
          </p>
        </div>
      </section>
    </div>
  );
}
