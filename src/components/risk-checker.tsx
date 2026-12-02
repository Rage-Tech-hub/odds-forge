// src/components/risk-checker.tsx
"use client";

import { useState, type FormEvent } from "react";
import { SPORTY_REGIONS, type SportyRegionCode } from "@/lib/format";
import type { SlipRisk } from "@/lib/risk-detector";

type Result = { code: string; totalOdds: number; risk: SlipRisk };

const LEVEL_STYLE = {
  LOW: { text: "text-volt", bar: "bg-volt", label: "Low risk" },
  MEDIUM: { text: "text-gold", bar: "bg-gold", label: "Medium risk" },
  HIGH: { text: "text-alert", bar: "bg-alert", label: "High risk" },
} as const;

const inputClass =
  "w-full rounded-lg border border-line bg-ink px-3 py-2.5 font-mono text-sm uppercase tracking-[0.18em] text-white outline-none focus:border-volt/60";

export default function RiskChecker() {
  const [code, setCode] = useState("");
  const [region, setRegion] = useState<SportyRegionCode>("ng");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function check(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    setBusy(true);
    setError("");
    setResult(null);

    try {
      const res = await fetch("/api/risk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, region }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "Could not check this code. Try again.");
        return;
      }
      setResult(data as Result);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const style = result ? LEVEL_STYLE[result.risk.level] : null;

  return (
    <div className="mt-6">
      <form onSubmit={check} className="panel space-y-4 p-5">
        <div>
          <label htmlFor="code" className="text-sm text-body">
            SportyBet booking code
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. AB12CD"
            maxLength={12}
            autoComplete="off"
            required
            className={`mt-1.5 ${inputClass}`}
          />
        </div>

        <div>
          <label htmlFor="region" className="text-sm text-body">
            SportyBet country
          </label>
          <select
            id="region"
            value={region}
            onChange={(e) => setRegion(e.target.value as SportyRegionCode)}
            className="mt-1.5 w-full rounded-lg border border-line bg-ink px-3 py-2.5 text-sm text-white outline-none focus:border-volt/60"
          >
            {Object.values(SPORTY_REGIONS).map((r) => (
              <option key={r.code} value={r.code}>
                {r.short} · {r.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-volt px-4 py-3 text-sm font-semibold text-ink hover:bg-volt-dim disabled:opacity-60"
        >
          {busy ? "Checking slip…" : "Check slip risk"}
        </button>

        {error && (
          <p role="alert" className="text-sm text-alert">
            {error}
          </p>
        )}
      </form>

      {result && style && (
        <div className="panel mt-6 overflow-hidden">
          <div className="border-b border-line p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-lg tracking-[0.18em] text-white">
                {result.code}
              </span>
              <span className={`text-sm font-semibold ${style.text}`}>
                {style.label}
              </span>
            </div>

            <p className="mt-2 text-sm text-body">{result.risk.headline}</p>

            <div className="mt-4 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                <div
                  className={`h-full rounded-full ${style.bar}`}
                  style={{ width: `${result.risk.score}%` }}
                />
              </div>
              <span className="font-mono text-sm text-white tabular">
                {result.risk.score}/100
              </span>
            </div>
          </div>

          {result.risk.slipFlags.length > 0 && (
            <ul className="space-y-2 border-b border-line p-5">
              {result.risk.slipFlags.map((f) => (
                <li key={f.code} className="text-xs text-body">
                  • {f.message}
                </li>
              ))}
            </ul>
          )}

          <ul className="divide-y divide-line">
            {result.risk.legs.map((leg, i) => (
              <li key={i} className="p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white">
                      {leg.fixture}
                    </div>
                    <div className="mt-0.5 text-xs text-body">
                      {leg.selection}{" "}
                      <span className="text-mute">· {leg.marketDesc}</span>
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-sm font-semibold text-white tabular">
                    {leg.odds.toFixed(2)}
                  </div>
                </div>

                {leg.notice && (
                  <p className="mt-2 text-xs text-gold">{leg.notice}</p>
                )}

                {leg.flags.length === 0 ? (
                  <p className="mt-2 text-xs text-volt">
                    No risk flags on this pick.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {leg.flags.map((f) => (
                      <li key={f.code} className="text-xs text-mute">
                        • {f.message}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          <p className="border-t border-line px-5 py-3 text-center text-[11px] text-mute">
            Risk scores describe risk, not outcomes. Bet responsibly. 18+ only.
          </p>
        </div>
      )}
    </div>
  );
}