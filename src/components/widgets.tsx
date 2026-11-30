"use client";

import { useEffect, useState, type ReactNode } from "react";

/* ── Team badge: quiet monogram chip ─────────────────────── */
export function TeamBadge({
  short,
  color,
  size = 36,
}: {
  short: string;
  color: string;
  size?: number;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-lg border border-white/10 font-mono font-semibold text-white"
      style={{
        width: size,
        height: size,
        background: `${color}22`,
        fontSize: Math.max(10, Math.round(size * 0.3)),
      }}
    >
      <span style={{ color }}>{short}</span>
    </div>
  );
}

/* ── Form chips (W/D/L) ──────────────────────────────────── */
export function FormChips({ form, size = "md" }: { form: string; size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-4 w-4 text-[9px]" : "h-5 w-5 text-[10px]";
  return (
    <div className="flex items-center gap-1" title="Last 5 matches (oldest to latest)">
      {form.split("").map((r, i) => (
        <span
          key={i}
          className={`flex items-center justify-center rounded font-mono font-semibold ${dim} ${
            r === "W"
              ? "bg-volt/15 text-volt"
              : r === "D"
                ? "bg-white/8 text-mute"
                : "bg-alert/15 text-alert"
          }`}
        >
          {r}
        </span>
      ))}
    </div>
  );
}

/* ── 1X2 stacked probability bar ─────────────────────────── */
export function ProbTri({
  home,
  draw,
  away,
  homeShort,
  awayShort,
}: {
  home: number;
  draw: number;
  away: number;
  homeShort: string;
  awayShort: string;
}) {
  const total = home + draw + away || 1;
  const pH = (home / total) * 100;
  const pD = (draw / total) * 100;
  const pA = (away / total) * 100;
  return (
    <div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/6">
        <div className="bg-volt" style={{ width: `${pH}%` }} />
        <div className="bg-white/25" style={{ width: `${pD}%` }} />
        <div className="bg-cyanX" style={{ width: `${pA}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-mute tabular">
        <span>{homeShort} {Math.round(pH)}%</span>
        <span>Draw {Math.round(pD)}%</span>
        <span>{awayShort} {Math.round(pA)}%</span>
      </div>
    </div>
  );
}

/* ── Confidence badge (clean percentage pill) ────────────── */
export function ConfRing({ value, size = 44 }: { value: number; size?: number }) {
  const tone =
    value >= 70
      ? "bg-volt/15 text-volt"
      : value >= 55
        ? "bg-gold/15 text-gold"
        : "bg-white/8 text-mute";
  void size;
  return (
    <span className={`inline-flex shrink-0 items-center rounded-md px-2 py-1 text-xs font-semibold tabular ${tone}`}>
      {value}%
    </span>
  );
}

/* ── Kickoff status / local time (hydration safe) ────────── */
export function KickoffStamp({ iso, long = false }: { iso: string; long?: boolean }) {
  const [label, setLabel] = useState<string>("");
  const [live, setLive] = useState(false);

  useEffect(() => {
    const compute = () => {
      const t = new Date(iso).getTime();
      const now = Date.now();
      const diffMin = (now - t) / 60000;
      if (diffMin >= 0 && diffMin <= 115) {
        setLive(true);
        setLabel(
          diffMin <= 46
            ? `${Math.max(1, Math.round(diffMin))}'`
            : diffMin <= 60
              ? "Half-time"
              : `${Math.round(diffMin - 15)}'`,
        );
      } else {
        setLive(false);
        const d = new Date(iso);
        const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const today = new Date().toDateString() === d.toDateString();
        const tomorrow =
          new Date(now + 86_400_000).toDateString() === d.toDateString();
        if (long) {
          const day = today
            ? "Today"
            : tomorrow
              ? "Tomorrow"
              : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
          setLabel(`${day}, ${time}`);
        } else {
          setLabel(today ? time : tomorrow ? `Tomorrow ${time}` : time);
        }
      }
    };
    compute();
    const id = setInterval(compute, 30_000);
    return () => clearInterval(id);
  }, [iso, long]);

  if (live) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-alert">
        <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-alert" />
        Live · {label}
      </span>
    );
  }
  return <span className="text-xs text-mute tabular">{label}</span>;
}

/* ── Value tag: plain English ────────────────────────────── */
export function ValueTag() {
  return (
    <span
      title="Our model rates this higher than the bookmaker's odds suggest"
      className="rounded-md bg-gold/12 px-1.5 py-0.5 text-[11px] font-medium text-gold"
    >
      Good value
    </span>
  );
}

/* ── Section heading ─────────────────────────────────────── */
export function SectionHead({
  kicker,
  title,
  right,
}: {
  kicker?: string;
  title: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        {kicker && <div className="text-xs font-medium text-mute">{kicker}</div>}
        <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-white">{title}</h3>
      </div>
      {right}
    </div>
  );
}

/* ── Stat comparison row ─────────────────────────────────── */
export function StatRow({
  label,
  homeVal,
  awayVal,
  max,
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  max: number;
}) {
  const hPct = Math.min(100, (homeVal / max) * 100);
  const aPct = Math.min(100, (awayVal / max) * 100);
  return (
    <div className="grid grid-cols-[44px_1fr_110px_1fr_44px] items-center gap-2.5 py-1.5">
      <span className="text-right text-xs font-medium text-white tabular">{homeVal}</span>
      <div className="flex h-1.5 justify-end overflow-hidden rounded-full bg-white/6">
        <div className="h-full rounded-full bg-volt" style={{ width: `${hPct}%` }} />
      </div>
      <span className="text-center text-xs text-mute">{label}</span>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/6">
        <div className="h-full rounded-full bg-cyanX" style={{ width: `${aPct}%` }} />
      </div>
      <span className="text-xs font-medium text-white tabular">{awayVal}</span>
    </div>
  );
}
