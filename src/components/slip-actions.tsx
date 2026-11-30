"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  LoaderCircle,
  Share2,
  ShieldCheck,
} from "lucide-react";
import {
  normalizeRegion,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";

export function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const { pushToast } = useSlip();
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          pushToast(`Copied ${code}`);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          pushToast("Copy failed", "err");
        }
      }}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-volt py-3 text-sm font-semibold text-ink transition-colors hover:bg-volt-dim"
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {copied ? "Copied" : "Copy code"}
    </button>
  );
}

export function MiniCopyButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const { pushToast } = useSlip();
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          pushToast(`Copied ${code}`);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          pushToast("Copy failed", "err");
        }
      }}
      aria-label="Copy code"
      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-volt px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-volt-dim"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export function ShareButton({ code }: { code: string }) {
  const { pushToast } = useSlip();
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(
            `${window.location.origin}/slip/${code}`,
          );
          pushToast("Slip link copied");
        } catch {
          pushToast("Copy failed", "err");
        }
      }}
      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-panel2 py-3 text-sm font-medium text-white transition-colors hover:border-line2"
    >
      <Share2 className="h-4 w-4" />
      Share link
    </button>
  );
}

/**
 * Live country converter + SportyBet code verifier on the slip ticket page.
 */
export function SlipCountryControls({
  initialCode,
  initialRegion,
}: {
  initialCode: string;
  initialRegion: string;
}) {
  const [selRegion, setSelRegion] = useState<SportyRegionCode>(
    normalizeRegion(initialRegion),
  );
  const [minted, setMinted] = useState<{
    code: string;
    url: string;
    region: SportyRegionCode;
  } | null>(null);
  const [checkMsg, setCheckMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const { setRegion, pushToast } = useSlip();

  const verifyLive = async () => {
    setBusy(true);
    setCheckMsg(null);
    try {
      const code = minted?.code ?? initialCode;
      const reg = minted?.region ?? selRegion;
      const r = await safeFetchJson<{
        slip?: unknown;
        verification?: {
          ok: boolean;
          regionLabel: string;
          openLegs?: number;
          totalLegs?: number;
          liveTotalOdds?: number;
          error?: string;
        };
      }>(`/api/slips/${encodeURIComponent(code)}?region=${reg}&verify=1`);
      const v = r.data?.verification;
      if (v?.ok) {
        setCheckMsg({
          ok: true,
          text: `Live check passed: ${v.openLegs}/${v.totalLegs} picks open on SportyBet ${v.regionLabel} (${Number(v.liveTotalOdds).toFixed(2)} live odds).`,
        });
      } else if (v) {
        setCheckMsg({
          ok: false,
          text:
            v.error ||
            `${v.openLegs ?? 0} of ${v.totalLegs ?? 0} picks still open — started matches can no longer be pre-match loaded.`,
        });
      } else if (r.ok && r.data?.slip) {
        setCheckMsg({
          ok: true,
          text: `Code ${code} is valid on SportyBet ${SPORTY_REGIONS[reg].label}.`,
        });
      } else {
        setCheckMsg({
          ok: false,
          text: r.error ?? "Code could not be verified on SportyBet.",
        });
      }
    } catch {
      setCheckMsg({ ok: false, text: "Could not reach SportyBet right now." });
    } finally {
      setBusy(false);
    }
  };

  const changeCountry = async (next: SportyRegionCode) => {
    setSelRegion(next);
    setCheckMsg(null);
    setBusy(true);
    try {
      const r = await safeFetchJson<{
        shareCode: string;
        shareURL: string;
      }>(`/api/slips/${encodeURIComponent(initialCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region: next }),
      });
      if (!r.ok || !r.data)
        throw new Error(r.error ?? "Could not convert code");
      setMinted({
        code: r.data.shareCode,
        url: r.data.shareURL,
        region: next,
      });
      setRegion(next);
      setCheckMsg({
        ok: true,
        text: `Generated native SportyBet ${SPORTY_REGIONS[next].label} code: ${r.data.shareCode}`,
      });
      pushToast(`${SPORTY_REGIONS[next].label} code ready: ${r.data.shareCode}`);
    } catch (e) {
      setCheckMsg({
        ok: false,
        text:
          e instanceof Error
            ? e.message
            : "Could not generate code for that country.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-line bg-ink/50 px-6 py-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-mute">SportyBet country:</span>
          <select
            value={selRegion}
            disabled={busy}
            onChange={(e) => changeCountry(e.target.value as SportyRegionCode)}
            aria-label="Convert booking code to another SportyBet country"
            className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-white outline-none focus:border-line2"
          >
            {Object.values(SPORTY_REGIONS).map((r) => (
              <option key={r.code} value={r.code}>
                {r.label} ({r.short})
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={verifyLive}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1 text-xs text-body transition-colors hover:border-line2 hover:text-white disabled:opacity-50"
        >
          {busy ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-volt" />
          )}
          Verify live on SportyBet
        </button>
      </div>

      {minted && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-volt/35 bg-volt/8 px-3.5 py-2.5">
          <div>
            <div className="text-[11px] text-volt">
              SportyBet {SPORTY_REGIONS[minted.region].label} code
            </div>
            <div className="font-mono text-lg font-semibold tracking-widest text-white">
              {minted.code}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <MiniCopyButton code={minted.code} />
            <a
              href={minted.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-line2 bg-panel px-2.5 py-1.5 text-xs text-white hover:bg-panel2"
            >
              Open <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      )}

      {checkMsg && (
        <p
          className={`mt-2.5 text-xs ${
            checkMsg.ok ? "text-volt" : "text-alert"
          }`}
        >
          {checkMsg.text}
        </p>
      )}
    </div>
  );
}
