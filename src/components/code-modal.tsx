"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, LoaderCircle, ShieldCheck, X } from "lucide-react";
import type { SlipDTO } from "@/lib/types";
import {
  formatMoney,
  normalizeRegion,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";

export default function CodeModal({
  slip,
  onClose,
}: {
  slip: SlipDTO | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [activeCode, setActiveCode] = useState("");
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [activeRegion, setActiveRegion] = useState<SportyRegionCode>("ng");
  const [activeOdds, setActiveOdds] = useState(0);
  const [converting, setConverting] = useState(false);
  const { setRegion, pushToast } = useSlip();

  useEffect(() => {
    if (!slip) return;
    const reg = normalizeRegion(slip.sportyRegion);
    setActiveCode(slip.sportyCode ?? slip.code);
    setActiveUrl(slip.sportyUrl);
    setActiveRegion(reg);
    setActiveOdds(slip.combinedOdds);
    setCopied(false);
  }, [slip]);

  if (!slip) return null;

  const regionCfg = SPORTY_REGIONS[activeRegion];
  const payout = Math.round(activeOdds * slip.stake * 100) / 100;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      pushToast(`Copied ${activeCode}`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast("Copy failed — select the code manually", "err");
    }
  };

  const switchCountry = async (next: SportyRegionCode) => {
    const baseCode = (slip.sportyCode || slip.code || "").trim();
    if (!baseCode || next === activeRegion || converting) return;
    setConverting(true);
    try {
      const r = await safeFetchJson<{
        shareCode: string;
        shareURL: string;
        combinedOdds?: number;
      }>(`/api/slips/${encodeURIComponent(baseCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region: next, stake: slip.stake }),
      });
      if (!r.ok || !r.data)
        throw new Error(r.error ?? "Could not switch country");
      setActiveCode(r.data.shareCode);
      setActiveUrl(r.data.shareURL);
      setActiveRegion(next);
      if (r.data.combinedOdds) setActiveOdds(r.data.combinedOdds);
      setRegion(next);
      pushToast(
        `Created SportyBet ${SPORTY_REGIONS[next].label} code: ${r.data.shareCode}`,
      );
    } catch (e) {
      pushToast(
        e instanceof Error ? e.message : "Could not generate code for that country",
        "err",
      );
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="panel relative w-full max-w-md p-6">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-lg text-mute transition-colors hover:bg-panel2 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-volt">
          <ShieldCheck className="h-4 w-4" />
          <span>
            Verified on SportyBet {regionCfg.label} · {slip.legsCount}/{slip.legsCount}{" "}
            {slip.legsCount === 1 ? "pick" : "picks"} active
          </span>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-ink px-4 py-5 text-center">
          <div className="font-mono text-4xl font-semibold tracking-[0.22em] text-white">
            {converting ? (
              <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-volt" />
            ) : (
              activeCode
            )}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2 text-xs text-mute">
            <span>Country:</span>
            <select
              value={activeRegion}
              disabled={converting}
              onChange={(e) => switchCountry(e.target.value as SportyRegionCode)}
              aria-label="SportyBet country"
              className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs text-white outline-none focus:border-line2"
            >
              {Object.values(SPORTY_REGIONS).map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label} ({r.short})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-panel2 py-3 text-center">
          <div>
            <div className="text-sm font-semibold text-white tabular">
              {slip.legsCount}
            </div>
            <div className="text-[11px] text-mute">Picks</div>
          </div>
          <div>
            <div className="font-mono text-sm font-semibold text-white tabular">
              {activeOdds.toFixed(2)}
            </div>
            <div className="text-[11px] text-mute">Live odds</div>
          </div>
          <div className="px-2">
            <div className="truncate font-mono text-sm font-semibold text-volt tabular">
              {formatMoney(slip.currency, payout)}
            </div>
            <div className="text-[11px] text-mute">Potential win</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            onClick={copy}
            disabled={converting}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-volt py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-volt-dim"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy code"}
          </button>
          {activeUrl && (
            <a
              href={activeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line2 bg-panel2 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
            >
              Load on SportyBet
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>

        <Link
          href={`/slip/${activeCode}`}
          onClick={onClose}
          className="mt-3 block text-center text-xs text-mute transition-colors hover:text-white"
        >
          View slip details &amp; share link
        </Link>

        <p className="mt-4 border-t border-line pt-3 text-center text-xs leading-relaxed text-mute">
          In SportyBet: open <span className="text-body">Betslip</span>, paste{" "}
          <span className="font-mono text-white">{activeCode}</span> (with country
          set to <span className="text-body">{regionCfg.label}</span>), then tap{" "}
          <span className="text-body">Load</span>. Load before the first match kicks off.
        </p>
      </div>
    </div>
  );
}
