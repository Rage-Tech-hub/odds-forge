// src/app/risk/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";
import SiteHeader from "@/components/site-header";
import RiskChecker from "@/components/risk-checker";
import { getViewer } from "@/lib/access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Risk Detector — Oddsforge",
};

export default async function RiskPage() {
  const viewer = await getViewer();

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-xl px-4 pt-10 pb-24 sm:px-6">
        <div className="flex items-center gap-2 text-volt">
          <ShieldAlert className="h-5 w-5" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            Risk Detector
          </span>
        </div>

        <h1 className="mt-2 text-2xl font-semibold text-white">
          Check your slip before you book
        </h1>
        <p className="mt-2 text-sm text-mute">
          Paste a SportyBet booking code. We read every pick and flag the risky
          ones. Scores describe risk, not outcomes.
        </p>

        {viewer.subscribed ? (
          <RiskChecker />
        ) : (
          <div className="panel mt-6 p-8 text-center">
            <Lock className="mx-auto h-6 w-6 text-gold" />
            <h2 className="mt-3 text-lg font-semibold text-white">
              {viewer.signedIn
                ? "Your access has ended"
                : "Subscribers only"}
            </h2>
            <p className="mt-2 text-sm text-mute">
              The Risk Detector is included with an Oddsforge plan.
            </p>
            <Link
              href={viewer.signedIn ? "/pricing" : "/login"}
              className="mt-5 inline-block rounded-xl bg-volt px-5 py-2.5 text-sm font-semibold text-ink hover:bg-volt-dim"
            >
              {viewer.signedIn ? "View plans" : "Log in"}
            </Link>
          </div>
        )}

        <p className="mt-6 text-center text-xs text-mute">
          18+ only. Bet responsibly.
        </p>
      </div>
    </main>
  );
}