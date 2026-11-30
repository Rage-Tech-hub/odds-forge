export const formatOdds = (v: number) => v.toFixed(2);

export const formatPct = (v: number) => `${Math.round(v * 100)}%`;

export type SportyRegionCode =
  | "ng"
  | "gh"
  | "ke"
  | "tz"
  | "zm"
  | "za"
  | "cm"
  | "int";

export const SPORTY_REGIONS: Record<
  SportyRegionCode,
  {
    code: SportyRegionCode;
    label: string;
    short: string;
    currency: string;
    defaultStake: number;
    quickStakes: number[];
    webBase: string;
    mobileBase: string;
  }
> = {
  ng: {
    code: "ng",
    label: "Nigeria",
    short: "NG",
    currency: "NGN",
    defaultStake: 1000,
    quickStakes: [500, 1000, 2000, 5000, 10000],
    webBase: "https://www.sportybet.com/ng",
    mobileBase: "https://www.sportybet.com/ng/m",
  },
  gh: {
    code: "gh",
    label: "Ghana",
    short: "GH",
    currency: "GHS",
    defaultStake: 20,
    quickStakes: [10, 20, 50, 100, 200],
    webBase: "https://www.sportybet.com/gh",
    mobileBase: "https://www.sportybet.com/gh/m",
  },
  ke: {
    code: "ke",
    label: "Kenya",
    short: "KE",
    currency: "KES",
    defaultStake: 200,
    quickStakes: [100, 200, 500, 1000, 2500],
    webBase: "https://www.sportybet.com/ke",
    mobileBase: "https://www.sportybet.com/ke/m",
  },
  tz: {
    code: "tz",
    label: "Tanzania",
    short: "TZ",
    currency: "TZS",
    defaultStake: 2000,
    quickStakes: [1000, 2000, 5000, 10000, 25000],
    webBase: "https://www.sportybet.com/tz",
    mobileBase: "https://www.sportybet.com/tz/m",
  },
  zm: {
    code: "zm",
    label: "Zambia",
    short: "ZM",
    currency: "ZMW",
    defaultStake: 50,
    quickStakes: [20, 50, 100, 200, 500],
    webBase: "https://www.sportybet.com/zm",
    mobileBase: "https://www.sportybet.com/zm/m",
  },
  za: {
    code: "za",
    label: "South Africa",
    short: "ZA",
    currency: "ZAR",
    defaultStake: 50,
    quickStakes: [20, 50, 100, 250, 500],
    webBase: "https://www.sportybet.com/za",
    mobileBase: "https://www.sportybet.com/za/m",
  },
  cm: {
    code: "cm",
    label: "Cameroon",
    short: "CM",
    currency: "XAF",
    defaultStake: 1000,
    quickStakes: [500, 1000, 2000, 5000, 10000],
    webBase: "https://www.sportybet.com/cm",
    mobileBase: "https://www.sportybet.com/cm/m",
  },
  int: {
    code: "int",
    label: "International",
    short: "INT",
    currency: "USD",
    defaultStake: 10,
    quickStakes: [5, 10, 25, 50, 100],
    webBase: "https://www.sportybet.com/int",
    mobileBase: "https://www.sportybet.com/int/m",
  },
};

export function normalizeRegion(raw?: string | null): SportyRegionCode {
  const k = (raw ?? "").trim().toLowerCase();
  if (k in SPORTY_REGIONS) return k as SportyRegionCode;
  return "ng";
}

export function regionFromCurrency(cur?: string | null): SportyRegionCode {
  const c = (cur ?? "").trim().toUpperCase();
  for (const r of Object.values(SPORTY_REGIONS)) {
    if (r.currency === c) return r.code;
  }
  return "ng";
}

export function sportyShareUrl(region: SportyRegionCode, code: string): string {
  const cfg = SPORTY_REGIONS[region] ?? SPORTY_REGIONS.ng;
  return `${cfg.webBase}/?shareCode=${encodeURIComponent(code)}`;
}

export const CURRENCIES: Record<string, { symbol: string; label: string }> = {
  NGN: { symbol: "₦", label: "Nigerian Naira" },
  GHS: { symbol: "GH₵", label: "Ghanaian Cedi" },
  KES: { symbol: "KSh", label: "Kenyan Shilling" },
  TZS: { symbol: "TSh", label: "Tanzanian Shilling" },
  ZMW: { symbol: "ZK", label: "Zambian Kwacha" },
  ZAR: { symbol: "R", label: "South African Rand" },
  XAF: { symbol: "FCFA ", label: "Central African CFA" },
  USD: { symbol: "$", label: "US Dollar" },
  EUR: { symbol: "€", label: "Euro" },
};

export function formatMoney(currency: string, amount: number): string {
  const c = CURRENCIES[currency] ?? CURRENCIES.USD;
  const grouped = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: amount >= 100 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${c.symbol}${grouped}`;
}

export function confBand(confidence: number): {
  label: string;
  tone: "low" | "mid" | "high";
} {
  if (confidence >= 70) return { label: "Strong", tone: "high" };
  if (confidence >= 55) return { label: "Medium", tone: "mid" };
  return { label: "Speculative", tone: "low" };
}
