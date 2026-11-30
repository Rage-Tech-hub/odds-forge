"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

function isAtLeast18(dob: string) {
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return false;
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 18);
  return birth <= cutoff;
}

const inputClass =
  "w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm text-white outline-none focus:border-volt";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isAtLeast18(dateOfBirth)) {
      setError("You must be 18 or older to create an account.");
      return;
    }

    setLoading(true);
    const { error } = await authClient.signUp.email({
      name,
      email,
      password,
      dateOfBirth,
    });
    setLoading(false);

    if (error) {
      setError(error.message ?? "Could not create your account.");
      return;
    }
    router.push("/");
    router.refresh();
  }

  async function handleGoogle() {
    await authClient.signIn.social({ provider: "google", callbackURL: "/" });
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-md px-4 pt-16 pb-24">
        <p className="mb-2 text-xs font-medium text-volt">Create account</p>
        <h1 className="text-3xl font-semibold tracking-tight text-white">
          Start your free 3-day trial
        </h1>
        <p className="mt-3 text-sm text-mute">
          You must be 18 or older. Predictions are probability estimates, never
          guarantees.
        </p>

        <form onSubmit={handleSubmit} className="panel mt-8 space-y-4 p-6">
          <div>
            <label className="mb-1 block text-xs text-mute">Full name</label>
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-mute">Email</label>
            <input
              type="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-mute">Date of birth</label>
            <input
              type="date"
              className={inputClass}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-mute">Password</label>
            <input
              type="password"
              minLength={8}
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <p className="mt-1 text-xs text-mute">At least 8 characters.</p>
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-volt px-4 py-2 text-sm font-semibold text-black disabled:opacity-60"
          >
            {loading ? "Creating account..." : "Create account"}
          </button>

          <button
            type="button"
            onClick={handleGoogle}
            className="w-full rounded-lg border border-line px-4 py-2 text-sm text-white"
          >
            Continue with Google
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-mute">
          Already have an account?{" "}
          <Link href="/login" className="text-volt">
            Log in
          </Link>
        </p>
      </div>
    </main>
  );
}