"use client";

import { FormEvent, useMemo, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { toAuthMessage } from "@/i18n/errors";
import type { Message } from "@/i18n/message";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({ siteUrl }: { siteUrl: string }) {
  const { t, render } = useLanguage();
  const supabase = useMemo(() => createClient(), []);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: Message } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username: username.trim() || email.split("@")[0] },
            emailRedirectTo: `${siteUrl}/auth/callback`,
          },
        });
        if (error) throw error;
        setMessage({ ok: true, text: { key: "login.created" } });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.href = "/";
      }
    } catch (error) {
      setMessage({ ok: false, text: toAuthMessage(error) });
    } finally {
      setPending(false);
    }
  }

  async function onGoogle() {
    setPending(true);
    setMessage(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${siteUrl}/auth/callback` },
    });
    if (error) {
      setMessage({ ok: false, text: toAuthMessage(error) });
      setPending(false);
    }
  }

  const detail = message?.text.params?.detail;

  return (
    <div className="grid gap-4">
      <div className="switcher">
        {(["login", "signup"] as const).map((id) => (
          <button
            key={id}
            type="button"
            data-active={mode === id}
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id);
              setMessage(null);
            }}
          >
            {t(`login.tab.${id}`)}
          </button>
        ))}
      </div>

      <form className="grid gap-4" onSubmit={onSubmit}>
        {mode === "signup" ? (
          <label className="field">
            {t("login.username")}
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
            />
          </label>
        ) : null}
        <label className="field">
          {t("login.email")}
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </label>
        <label className="field">
          {t("login.password")}
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
          {mode === "signup" ? <small className="muted">{t("login.passwordHint")}</small> : null}
        </label>
        <button className="key key-pink key-wide" disabled={pending} type="submit">
          {t(pending ? "login.pending" : `login.submit.${mode}`)}
        </button>
      </form>

      <div role="status">
        {message ? (
          <p className="feedback" data-outcome={message.ok ? "success" : "error"}>
            {render(message.text)}
            {detail ? <code lang="en">{detail}</code> : null}
          </p>
        ) : null}
      </div>

      <p className="or">{t("login.or")}</p>
      <button className="key key-blue key-wide" disabled={pending} type="button" onClick={onGoogle}>
        {t("login.google")}
      </button>
    </div>
  );
}
