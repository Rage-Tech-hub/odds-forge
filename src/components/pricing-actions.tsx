// src/components/pricing-actions.tsx
"use client";

import Link from "next/link";
import { useState } from "react";
import {
  PLANS,
  PLAN_KEYS,
  discountPercent,
  formatNaira,
  type PlanKey,
} from "@/lib/plans";

type BankDetails = {
  bankName: string;
  accountNumber: string;
  accountName: string;
};

export default function PricingActions({ signedIn }: { signedIn: boolean }) {
  const [selected, setSelected] = useState<PlanKey>("weekly");
  const [busy, setBusy] = useState<"card" | "bank" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bank, setBank] = useState<BankDetails | null>(null);

  const plan = PLANS[selected];

  async function payByCard() {
    setBusy("card");
    setError(null);
    try {
      const res = await fetch("/api/billing/paystack/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: selected }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not start payment.");
      window.location.href = data.authorizationUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start payment.");
      setBusy(null);
    }
  }

  async function showBankDetails() {
    setBusy("bank");
    setError(null);
    try {
      const res = await fetch("/api/billing/monnify/account", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load account.");
      setBank(data.account);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load account.");
    } finally {
      setBusy(null);
    }
  }

  if (!signedIn) {
    return (
      <Link
        href="/login"
        className="mt-6 block w-full rounded-xl bg-volt px-5 py-3 text-center text-sm font-semibold text-ink hover:bg-volt-dim"
      >
        Log in to subscribe
      </Link>
    );
  }

  return (
    <div className="mt-6 space-y-5">
      {/* plan picker */}
      <div className="grid gap-2">
        {PLAN_KEYS.map((key) => {
          const p = PLANS[key];
          const active = key === selected;
          const pct = discountPercent(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelected(key)}
              aria-pressed={active}
              className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition-colors ${
                active
                  ? "border-volt bg-volt/10"
                  : "border-line hover:bg-panel2"
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-white">{p.label}</div>
                <div className="text-xs text-mute">
                  {p.days} day{p.days > 1 ? "s" : ""} of access
                </div>
              </div>
              <div className="text-right">
                {p.listNaira && (
                  <div className="text-xs text-mute line-through">
                    {formatNaira(p.listNaira)}
                  </div>
                )}
                <div className="font-mono text-base font-semibold text-white tabular">
                  {formatNaira(p.naira)}
                </div>
                {pct > 0 && (
                  <div className="text-[11px] font-medium text-volt">
                    Save {pct}%
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* payment methods for the selected plan */}
      <button
        onClick={payByCard}
        disabled={busy !== null}
        className="w-full rounded-xl bg-volt px-5 py-3 text-sm font-semibold text-ink hover:bg-volt-dim disabled:opacity-60"
      >
        {busy === "card"
          ? "Opening Paystack…"
          : `Pay ${formatNaira(plan.naira)} by card`}
      </button>

      <button
        onClick={showBankDetails}
        disabled={busy !== null}
        className="w-full rounded-xl border border-line px-5 py-3 text-sm font-semibold text-white hover:bg-panel2 disabled:opacity-60"
      >
        {busy === "bank" ? "Creating account…" : "Pay by bank transfer"}
      </button>

      {bank && (
        <div className="rounded-xl border border-line bg-panel2 p-4 text-sm">
          <p className="text-mute">
            Transfer exactly{" "}
            <span className="font-semibold text-white">
              {formatNaira(plan.naira)}
            </span>{" "}
            for the {plan.label.toLowerCase()} to:
          </p>
          <p className="mt-2 font-mono text-lg text-white">{bank.accountNumber}</p>
          <p className="text-body">
            {bank.bankName} · {bank.accountName}
          </p>
          <p className="mt-2 text-xs text-mute">
            Access turns on once the transfer clears. Other amounts are not
            matched automatically, so check the amount first. This account
            number stays yours for future payments.
          </p>
        </div>
      )}

      {error && <p className="text-xs text-alert">{error}</p>}
    </div>
  );
}