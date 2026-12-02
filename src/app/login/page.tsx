"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

const AFTER_LOGIN = "/";
const GOOGLE_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED === "1";

const inputClass =
  "mt-1.5 w-full rounded-lg border border-line bg-ink px-3 py-2.5 text-sm text-white outline-none focus:border-volt/60";

export default function LoginPage() {
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState("");

  async function logIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");

    setError("");
    setBusy("email");

    try {
      const result = await authClient.signIn.email({ email, password });

      if (result.error) {
        setError("Could not log in. Check your email and password and try again.");
        return;
      }

      window.location.replace(AFTER_LOGIN);
    } catch {
      setError("Could not reach the login service. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function logInWithGoogle() {
    if (busy) return;

    setError("");
    setBusy("google");

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: AFTER_LOGIN,
      });

      if (result.error) {
        setError("Google sign-in could not start. Try logging in with email.");
      }
    } catch {
      setError("Google sign-in could not start. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="min-h-screen px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-md">
        <Link href="/" className="text-sm text-mute hover:text-white">
          ← Back to Oddsforge
        </Link>

        <section className="panel mt-5 p-6 sm:p-8">
          <h1 className="text-2xl font-semibold text-white">Log in to Oddsforge</h1>

          <form onSubmit={logIn} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="text-sm text-body">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="password" className="text-sm text-body">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={busy !== null}
              className="w-full rounded-xl bg-volt px-4 py-3 text-sm font-semibold text-ink hover:bg-volt-dim disabled:opacity-60"
            >
              {busy === "email" ? "Logging in…" : "Log in"}
            </button>
          </form>

          {GOOGLE_ENABLED && (
            <button
              type="button"
              onClick={logInWithGoogle}
              disabled={busy !== null}
              className="mt-3 w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm font-semibold text-white hover:border-line2 disabled:opacity-60"
            >
              {busy === "google" ? "Opening Google…" : "Continue with Google"}
            </button>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-alert">
              {error}
            </p>
          )}

          <p className="mt-6 text-center text-sm text-mute">
            New to Oddsforge?{" "}
            <Link href="/signup" className="font-semibold text-volt hover:underline">
              Sign up
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}