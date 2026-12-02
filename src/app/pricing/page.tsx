// src/app/pricing/page.tsx
import type { Metadata } from "next";
import { Check } from "lucide-react";
import SiteHeader from "@/components/site-header";
import PricingActions from "@/components/pricing-actions";
import { getCurrentUser } from "@/lib/access";
import { getAccess } from "@/lib/billing";
import { TRIAL_DAYS } from "@/lib/plans";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Plans — Oddsforge",
};

const FEATURES = [
  "Today's picks and booking codes",
  "Live odds and market breakdowns",
  "Model-based prediction console",
  "Full match list and settled results",
];

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ paid?: string }>;
}) {
  const { paid } = await searchParams;
  const user = await getCurrentUser();
  const access = user ? await getAccess(user.id) : null;
  const endsOn = access?.accessUntil.toLocaleDateString("en-NG", {
    dateStyle: "medium",
  });

  const statusText = !user
    ? `Log in to start your ${TRIAL_DAYS}-day free trial.`
    : access?.subscribed
      ? access.plan === "trial"
        ? `Free trial active until ${endsOn}.`
        : `Access active until ${endsOn}.`
      : "Your access has ended. Choose a plan below to continue.";

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-xl px-4 pt-10 pb-24 sm:px-6">
        <h1 className="text-2xl font-semibold text-white">Plans</h1>

        {paid === "1" && (
          <div className="mt-4 rounded-xl border border-volt/30 bg-volt/10 p-3 text-xs text-volt">
            Payment received. Access turns on once the payment is confirmed.
            Refresh in a minute if it hasn&apos;t updated.
          </div>
        )}

        <div className="panel mt-5 p-4 text-sm text-body">{statusText}</div>

        <div className="panel mt-5 p-6">
          <p className="text-xs text-mute">
            {TRIAL_DAYS}-day free trial included. No card needed. Passes do not
            renew automatically, so you pay again when access ends.
          </p>

          <ul className="mt-5 space-y-2.5">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm text-body">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-volt" />
                {f}
              </li>
            ))}
          </ul>

          <PricingActions signedIn={!!user} />
        </div>

        <p className="mt-6 text-center text-xs text-mute">
          18+ only. Predictions are statistical estimates, not guarantees. Bet
          responsibly.
        </p>
      </div>
    </main>
  );
}