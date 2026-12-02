// src/components/profile-menu.tsx
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LifeBuoy, LogOut, Settings, Sparkles, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";

// Replace with your real support address before launch
const SUPPORT_EMAIL = "support@oddsforge.example";

type Summary = {
  name: string;
  email: string;
  planLabel: string;
  subscribed: boolean;
  accessUntil: string;
  daysLeft: number;
  totalDays: number;
};

function initialsOf(name: string, email: string) {
  const source = name.trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`;
  return letters.toUpperCase() || "?";
}

export default function ProfileMenu({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Load plan details the first time the menu opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/account/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setSummary(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setOpen(false);
    await authClient.signOut();
    router.refresh();
  }

  const pct =
    summary && summary.totalDays > 0
      ? Math.min(100, (summary.daysLeft / summary.totalDays) * 100)
      : 0;

  const endsOn = summary
    ? new Date(summary.accessUntil).toLocaleDateString("en-NG", {
        dateStyle: "medium",
      })
    : "";

  const itemClass =
    "flex w-full items-center gap-3 px-4 py-2.5 text-sm text-body transition-colors hover:bg-panel2 hover:text-white";

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-10 w-10 items-center justify-center rounded-full border border-line transition-colors hover:border-line2"
      >
        {image ? (
          // Google avatars come from an external host, so a plain img avoids extra config
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-volt text-xs font-bold text-ink">
            {initialsOf(name, email)}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
        >
          {/* identity */}
          <div className="border-b border-line px-4 py-3.5">
            <div className="truncate text-sm font-semibold text-white">
              {name || "Your account"}
            </div>
            <div className="truncate text-xs text-mute">{email}</div>
          </div>

          {/* plan and access */}
          <div className="border-b border-line bg-panel2 px-4 py-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-mute">Current plan</span>
              <span className="font-semibold text-white">
                {summary?.planLabel ?? "…"}
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between text-xs">
              <span className="text-mute">Access left</span>
              <span className="font-semibold text-white tabular">
                {summary
                  ? summary.subscribed
                    ? `${summary.daysLeft} of ${summary.totalDays} days`
                    : "Ended"
                  : "…"}
              </span>
            </div>

            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-volt transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>

            {summary?.subscribed && (
              <div className="mt-2 text-[11px] text-mute">
                Ends {endsOn}
              </div>
            )}
          </div>

          {/* links */}
          <div className="py-1.5">
            <Link href="/account" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              <User className="h-4 w-4 text-mute" />
              Profile
            </Link>
            <Link href="/pricing" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              <Sparkles className="h-4 w-4 text-mute" />
              Upgrade plan
            </Link>
            <Link href="/account" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              <Settings className="h-4 w-4 text-mute" />
              Settings
            </Link>
            <a href={`mailto:${SUPPORT_EMAIL}`} role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
              <LifeBuoy className="h-4 w-4 text-mute" />
              Help
            </a>
          </div>

          <div className="border-t border-line py-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={signOut}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-alert transition-colors hover:bg-panel2"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}