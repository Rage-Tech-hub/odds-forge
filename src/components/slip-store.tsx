"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { LegDTO, SlipDTO, SourceMeta } from "@/lib/types";
import {
  normalizeRegion,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";

export type Toast = { id: number; msg: string; tone: "ok" | "warn" | "err" };

export type SavedCode = {
  internalCode: string;
  headlineCode: string;
  sportyRegion: SportyRegionCode;
  sportyUrl: string | null;
  combinedOdds: number;
  legsCount: number;
  stake: number;
  currency: string;
  createdAt: string;
};

function sameSelection(
  a: { market: string; code: string; sourceMeta?: SourceMeta | null },
  b: { market: string; code: string; sourceMeta?: SourceMeta | null },
): boolean {
  if (a.sourceMeta?.marketId && b.sourceMeta?.marketId) {
    return (
      String(a.sourceMeta.marketId) === String(b.sourceMeta.marketId) &&
      (a.sourceMeta.specifier ?? "") === (b.sourceMeta.specifier ?? "") &&
      String(a.sourceMeta.outcomeId) === String(b.sourceMeta.outcomeId)
    );
  }
  return a.market === b.market && a.code === b.code;
}

type SlipContextValue = {
  legs: LegDTO[];
  stake: number;
  currency: string;
  region: SportyRegionCode;
  combinedOdds: number;
  potentialPayout: number;
  winChancePct: number;
  addLeg: (leg: LegDTO) => void;
  removeLeg: (matchId: string) => void;
  removeLegsByIds: (ids: string[]) => void;
  clearSlip: () => void;
  replaceLegs: (legs: LegDTO[], profile?: string | null) => void;
  setStake: (v: number) => void;
  setCurrency: (v: string) => void;
  setRegion: (r: SportyRegionCode) => void;
  hasLeg: (
    matchId: string,
    market: string,
    code: string,
    sourceMeta?: SourceMeta | null,
  ) => boolean;
  builderProfile: string | null;
  setBuilderProfile: (p: string | null) => void;
  bumpKey: number;
  openSignal: number;
  requestOpen: () => void;
  savedCodes: SavedCode[];
  rememberSlip: (slip: SlipDTO) => void;
  toasts: Toast[];
  pushToast: (msg: string, tone?: Toast["tone"]) => void;
};

const SlipContext = createContext<SlipContextValue | null>(null);

const STORAGE_KEY = "oddsforge.slip.v2";
const HISTORY_KEY = "oddsforge.codes.v2";

export function SlipProvider({ children }: { children: ReactNode }) {
  const [legs, setLegs] = useState<LegDTO[]>([]);
  const [region, setRegionState] = useState<SportyRegionCode>("ng");
  const [stake, setStake] = useState<number>(1000);
  const [currency, setCurrency] = useState<string>("NGN");
  const [builderProfile, setBuilderProfile] = useState<string | null>(null);
  const [savedCodes, setSavedCodes] = useState<SavedCode[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bumpKey, setBumpKey] = useState(0);
  const [openSignal, setOpenSignal] = useState(0);
  const toastId = useRef(0);
  const hydrated = useRef(false);

  const requestOpen = useCallback(() => setOpenSignal((k) => k + 1), []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw) as {
          legs?: LegDTO[];
          stake?: number;
          currency?: string;
          region?: string;
        };
        // Auto-prune picks whose match kicked off more than 5 minutes ago
        if (Array.isArray(data.legs)) {
          const now = Date.now();
          setLegs(
            data.legs.filter(
              (l) =>
                !!l.sourceMeta?.eventId &&
                new Date(l.kickOff).getTime() > now - 5 * 60_000,
            ),
          );
        }
        if (typeof data.region === "string") {
          setRegionState(normalizeRegion(data.region));
        }
        if (typeof data.stake === "number" && data.stake > 0) setStake(data.stake);
        if (typeof data.currency === "string") setCurrency(data.currency);
      }
      const hist = localStorage.getItem(HISTORY_KEY);
      if (hist) {
        const list = JSON.parse(hist) as SavedCode[];
        if (Array.isArray(list)) setSavedCodes(list);
      }
    } catch {
      /* ignore */
    }
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ legs, stake, currency, region }),
      );
    } catch {
      /* ignore */
    }
  }, [legs, stake, currency, region]);

  const setRegion = useCallback((next: SportyRegionCode) => {
    const clean = normalizeRegion(next);
    const cfg = SPORTY_REGIONS[clean];
    setRegionState(clean);
    setCurrency(cfg.currency);
    setStake(cfg.defaultStake);
  }, []);

  const rememberSlip = useCallback((slip: SlipDTO) => {
    if (!slip.sportyCode) return;
    const entry: SavedCode = {
      internalCode: slip.sportyCode,
      headlineCode: slip.sportyCode,
      sportyRegion: normalizeRegion(slip.sportyRegion),
      sportyUrl: slip.sportyUrl,
      combinedOdds: slip.combinedOdds,
      legsCount: slip.legsCount,
      stake: slip.stake,
      currency: slip.currency,
      createdAt: slip.createdAt,
    };
    setSavedCodes((prev) => {
      const next = [
        entry,
        ...prev.filter((x) => x.headlineCode !== entry.headlineCode),
      ].slice(0, 25);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const pushToast = useCallback((msg: string, tone: Toast["tone"] = "ok") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, tone }]);
    setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 2600);
  }, []);

  const addLeg = useCallback(
    (leg: LegDTO) => {
      if (new Date(leg.kickOff).getTime() <= Date.now() + 15_000) {
        pushToast("That match has already started", "warn");
        return;
      }
      setLegs((prev) => {
        const existingIdx = prev.findIndex(
          (l) =>
            l.matchId === leg.matchId ||
            (l.sourceMeta?.eventId &&
              leg.sourceMeta?.eventId &&
              l.sourceMeta.eventId === leg.sourceMeta.eventId),
        );
        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          if (sameSelection(existing, leg)) {
            pushToast("Removed from slip", "warn");
            return prev.filter((_, i) => i !== existingIdx);
          }
          const next = [...prev];
          next[existingIdx] = leg;
          pushToast(`Changed to ${leg.selection} (${leg.odds.toFixed(2)})`);
          setBumpKey((k) => k + 1);
          return next;
        }
        pushToast(`Added ${leg.selection} (${leg.odds.toFixed(2)})`);
        setBumpKey((k) => k + 1);
        return [...prev, leg];
      });
    },
    [pushToast],
  );

  const removeLeg = useCallback((matchId: string) => {
    setLegs((prev) =>
      prev.filter(
        (l) => l.matchId !== matchId && l.sourceMeta?.eventId !== matchId,
      ),
    );
  }, []);

  const removeLegsByIds = useCallback((ids: string[]) => {
    const set = new Set(ids);
    setLegs((prev) =>
      prev.filter(
        (l) =>
          !set.has(l.matchId) &&
          !(l.sourceMeta?.eventId && set.has(l.sourceMeta.eventId)),
      ),
    );
  }, []);

  const clearSlip = useCallback(() => {
    setLegs([]);
    setBuilderProfile(null);
  }, []);

  const replaceLegs = useCallback(
    (next: LegDTO[], profile?: string | null) => {
      setLegs(next);
      setBuilderProfile(profile ?? null);
      setBumpKey((k) => k + 1);
    },
    [],
  );

  const hasLeg = useCallback(
    (
      matchId: string,
      market: string,
      code: string,
      sourceMeta?: SourceMeta | null,
    ) =>
      legs.some(
        (l) =>
          (l.matchId === matchId ||
            (sourceMeta?.eventId &&
              l.sourceMeta?.eventId === sourceMeta.eventId)) &&
          sameSelection(l, { market, code, sourceMeta }),
      ),
    [legs],
  );

  const combinedOdds = useMemo(
    () =>
      legs.length === 0
        ? 0
        : Math.round(legs.reduce((a, l) => a * l.odds, 1) * 100) / 100,
    [legs],
  );

  const potentialPayout = useMemo(
    () => Math.round(combinedOdds * stake * 100) / 100,
    [combinedOdds, stake],
  );

  const winChancePct = useMemo(() => {
    if (legs.length === 0) return 0;
    const joint = legs.reduce((a, l) => {
      const p =
        typeof l.probability === "number" && l.probability > 0 && l.probability < 1
          ? l.probability
          : Math.min(0.95, (1 / Math.max(1.02, l.odds)) * 0.95);
      return a * p;
    }, 1);
    return Math.max(1, Math.round(joint * 100));
  }, [legs]);

  const value: SlipContextValue = {
    legs,
    stake,
    currency,
    region,
    combinedOdds,
    potentialPayout,
    winChancePct,
    addLeg,
    removeLeg,
    removeLegsByIds,
    clearSlip,
    replaceLegs,
    setStake,
    setCurrency,
    setRegion,
    hasLeg,
    builderProfile,
    setBuilderProfile,
    bumpKey,
    openSignal,
    requestOpen,
    savedCodes,
    rememberSlip,
    toasts,
    pushToast,
  };

  return <SlipContext.Provider value={value}>{children}</SlipContext.Provider>;
}

export function useSlip() {
  const ctx = useContext(SlipContext);
  if (!ctx) throw new Error("useSlip must be used inside <SlipProvider>");
  return ctx;
}
