"use client";

import { FormEvent, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({ siteUrl }: { siteUrl: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState<string | null>(null);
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
        setMessage("Account created. If email confirmation is on, check your inbox, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.href = "/";
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Auth failed.");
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
      setMessage(error.message);
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        <button
          type="button"
          className="win-tab"
          data-active={mode === "login"}
          onClick={() => setMode("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          className="win-tab"
          data-active={mode === "signup"}
          onClick={() => setMode("signup")}
        >
          New hire
        </button>
      </div>

      <form className="space-y-2" onSubmit={onSubmit}>
        {mode === "signup" ? (
          <label className="block">
            Username
            <input
              className="px-inset mt-1 w-full px-2 py-1"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
            />
          </label>
        ) : null}
        <label className="block">
          Email
          <input
            className="px-inset mt-1 w-full px-2 py-1"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </label>
        <label className="block">
          Password
          <input
            className="px-inset mt-1 w-full px-2 py-1"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
        </label>
        <button className="px-btn px-btn-mint px-btn-default w-full" disabled={pending} type="submit">
          {mode === "signup" ? "Create account" : "Clock in"}
        </button>
      </form>

      <button className="px-btn px-btn-blue w-full" disabled={pending} type="button" onClick={onGoogle}>
        Continue with Google
      </button>

      {message ? <p className="px-inset p-2">{message}</p> : null}
    </div>
  );
}
