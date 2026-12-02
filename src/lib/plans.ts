// src/lib/plans.ts
// Safe for client code. Contains no secrets.

export type PlanKey = "daily" | "weekly" | "monthly";

export type PlanDef = {
  label: string;
  naira: number; // price charged
  days: number; // access granted
  listNaira?: number; // original price, shown struck through when set
};

export const PLANS: Record<PlanKey, PlanDef> = {
  daily: { label: "Daily pass", naira: 1500, days: 1 },
  weekly: { label: "7-day pass", naira: 9450, days: 7, listNaira: 10500 },
  monthly: { label: "Monthly", naira: 20000, days: 30 },
};

export const PLAN_KEYS = Object.keys(PLANS) as PlanKey[];
export const TRIAL_DAYS = 3;

// Paystack and the database use kobo (1 naira = 100 kobo)
export function planKobo(key: PlanKey): number {
  return PLANS[key].naira * 100;
}

export function planForKobo(kobo: number): PlanKey | null {
  return PLAN_KEYS.find((k) => planKobo(k) === kobo) ?? null;
}

export function discountPercent(key: PlanKey): number {
  const p = PLANS[key];
  if (!p.listNaira) return 0;
  return Math.round(((p.listNaira - p.naira) / p.listNaira) * 100);
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-US")}`;
}